// SPDX-FileCopyrightText: 2026 Knitli Inc.
// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { applyEdits, callOver, review, serveCalls, type CallPort, type EngineCalls } from '../src/engine.ts';
import { parseNativeCheckJson, parseNativeProposalsJson } from '../src/native-wire.ts';
import { ReviewSession } from '../src/session.ts';
import { documentReadinessEvaluationBasis, empty, sameBasis } from '../src/state.ts';
import { sections } from '../src/attention.ts';
import type { FindingView } from '../src/types.ts';
import { Session, tape } from './engine-tape.ts';

const memo = readFileSync(new URL('../../../fixtures/memo.txt', import.meta.url), 'utf8');
const CAB = 'Classified By: J. Doe, Analyst\nDerived From: Example Guide, dated 20200101\nDeclassify On: 20450101';
const page = (banner: string, ...paragraphs: string[]): string =>
  [banner, ...paragraphs, CAB, banner].join('\n\n') + '\n';
const DOCUMENT = {
  chain_id: 'review',
  source_id: 'memo',
  revision_id: 'r1',
  contribution_id: 'body',
  viewer_id: 'author',
};
const LEAVE_IT = 'I checked it. Leave it as it is written.';
const said = (f: FindingView): string[] => (Array.isArray(f.asks?.options) ? f.asks.options.map((o) => o.reading) : []);

void test('the memo goes from its first findings to ready, and every sentence is the engine’s', async () => {
  const s = await Session.open(await tape('memo'), memo);
  assert.deepEqual(
    s.review.doc.findings
      .filter((f) => f.outcome.result)
      .map((f) => [f.anchor?.portion, f.marking?.as_written?.text, f.outcome.result?.text]),
    [
      [2, '(S//REL TO USA FVEY)', '(S//REL TO USA, FVEY)'],
      [3, '(//JOINT S AUS GBR//REL TO USA, GBR)', '(//JOINT S AUS GBR USA//REL TO USA, AUS, GBR)'],
      [5, '(S//NF/REL TO USA, GBR)', '(S//NF)'],
      [6, '(C//REL TO USA,  GBR)', '(C//REL TO USA, GBR)'],
    ],
  );
  const third = s.review.doc.findings.find((f) => f.anchor?.portion === 3)!;
  assert.ok(third.marking?.as_written?.layers?.length, 'the engine’s own layers, not ones made from the text');
  assert.match(s.review.doc.findings.find((f) => f.anchor?.portion === 3)!.says.text, /AUS to its REL TO.*Add `USA`/);
  const waiting = sections(s.doc, 'finalize');
  assert.equal(waiting.done.length, 0);
  assert.equal(s.ready, false);

  for (const id of s.review.sure) s.act(id, { apply: true });
  const mark = s.find('missing_portion_mark');
  assert.equal(mark.anchor?.portion, 4);
  assert.equal(mark.marking?.shape, 'absent');
  s.act(mark.id, { free: '(S//NF)' });
  s.act('banner', { apply: true });
  await s.write();
  assert.match(s.text, /^SECRET\/\/FGI AUS GBR\/\/NOFORN\n\n1\. \(U\)/);
  assert.match(s.text, /\n4\. \(S\/\/NF\) Analysts/);
  assert.match(s.text, /next month\.\n\nSECRET\/\/FGI AUS GBR\/\/NOFORN\s*$/);
  assert.equal(s.ready, false);

  s.act('authority-block', { fields: { classified_by: 'J. Doe, Analyst' } });
  await s.write();
  assert.equal(s.doc.document.artifacts.find((a) => a.id === 'authority-block')?.fields?.classified_by?.state, 'known');
  assert.doesNotMatch(s.text, /Classified By/);
  s.act('authority-block', { fields: { derived_from: 'Example Guide, dated 20200101' } });
  await s.write();
  s.act('authority-block', { fields: { declassify_on: '20450101' } });
  await s.write();
  assert.match(s.text, new RegExp(`next month\\.\\n\\n${CAB}\\n\\nSECRET//FGI`));
  assert.equal(s.review.doc.document.native_document_readiness?.status, 'ready');
  assert.equal(s.ready, true);
});

void test('a correction taken back puts the text as it was, and only where it still stands', async () => {
  const s = await Session.open(
    await tape('take-back'),
    page('SECRET//NOFORN', '(S//NF) One.', '(S//NF/REL TO USA, GBR) Two.'),
  );
  const [id] = s.review.sure;
  s.act(id!, { apply: true });
  await s.write();
  assert.match(s.text, /\(S\/\/NF\) Two/);
  assert.equal(s.ready, true);
  s.act(id!, null);
  await s.write();
  assert.match(s.text, /\(S\/\/NF\/REL TO USA, GBR\) Two/);
  assert.equal(s.ready, false);
});

void test('one question a page, its answers, and an answer that lives through an edit', async () => {
  const s = await Session.open(await tape('orcon'), page('SECRET//ORCON/NOFORN', '(S//NF) One.', '(C//NF) Two.'));
  const ask = (): FindingView => s.find('controls_not_on_page');
  assert.equal(s.doc.findings.filter((f) => f.asks).length, 1);
  assert.equal(ask().asks?.text, 'Does a portion on this page hold ORCON information?');
  assert.deepEqual(said(ask()), [
    'No portion on this page holds ORCON information.',
    'Paragraph 1, (S//NF), holds it.',
    'Paragraph 2, (C//NF), holds it.',
  ]);
  const { id } = ask();
  s.pick(ask(), 2);
  assert.equal(ask().outcome.result, null);
  await s.write();
  assert.equal(ask().id, id);
  assert.equal(ask().asks, null);
  assert.deepEqual(
    s.review.sure.map((x) => s.review.edits[x]![0]!.text),
    ['(C//OC/NF)'],
  );

  await s.type(s.text.replace('(S//NF) One.', '(S//NF) One.\n\n(U) New.'));
  assert.equal(ask().id, id);
  assert.equal(ask().asks, null);
  assert.deepEqual(
    s.review.sure.map((x) => s.review.edits[x]![0]!.text),
    ['(C//OC/NF)'],
  );

  s.act(id, null);
  await s.write();
  assert.equal(said(ask()).length, 4);

  s.pick(ask(), 0);
  await s.write();
  for (const x of s.review.sure) s.act(x, { apply: true });
  await s.write();
  assert.match(s.text, /^SECRET\/\/NOFORN\n/);
  assert.match(s.text, /\nSECRET\/\/NOFORN\n$/);
  assert.equal(s.ready, true);
});

void test('a banner line higher than its portions is one card for the top and bottom, and can be kept', async () => {
  const s = await Session.open(await tape('higher-banner'), page('TOP SECRET//NOFORN', '(S//NF) One.'));
  const line = (): FindingView => s.find('above_portions');
  assert.equal(s.doc.findings.filter((f) => f.can_keep_level).length, 1);
  assert.equal(line().outcome.result?.text, 'SECRET//NOFORN');
  assert.equal(s.review.places[line().id]?.length, 2);
  assert.equal(s.ready, false);
  assert.equal(sections(s.doc, 'finalize').must.length, 1);

  s.act(line().id, null, 'kept_as_written');
  await s.write();
  assert.match(s.text, /^TOP SECRET\/\/NOFORN\n/);
  assert.match(s.text, /\nTOP SECRET\/\/NOFORN\n$/);
  assert.equal(s.review.doc.document.native_document_readiness?.kept_banners?.length, 2);
  assert.ok(line().overridden);
  assert.equal(s.ready, true);

  await s.type(s.text.replace('One.', 'One, and more.'));
  assert.equal(s.ready, true);

  const { id } = line();
  const kept = s.text;
  s.act(id, null);
  await s.write();
  assert.equal(s.ready, false);
  s.act(id, { apply: true });
  await s.write();
  assert.equal(s.text, kept.replaceAll('TOP SECRET', 'SECRET'));
  assert.equal(s.ready, true);
  s.act(id, null);
  await s.write();
  assert.equal(s.text, kept);
});

void test('a top and bottom line that differ stay two cards', async () => {
  const text = page('TOP SECRET//NOFORN', '(S//NF) One.').replace(/TOP SECRET(?=\/\/NOFORN\n$)/, 'TS');
  const s = await Session.open(await tape('higher-banner-differs'), text);
  for (const f of s.doc.findings) assert.ok((s.review.edits[f.id]?.length ?? 1) === 1, f.id);
});

void test('a list that lacks a country can be left as it is written', async () => {
  const s = await Session.open(
    await tape('missing-country-left'),
    page('SECRET//NOFORN', '(S//REL TO USA, ) One.', '(S//NF) Two.'),
  );
  const q = s.find('unread');
  assert.equal(q.asks?.text, 'Which country is missing?');
  s.pick(q, said(q).indexOf(LEAVE_IT));
  await s.write();
  assert.equal(s.find('unread').blocks, 'never');
  assert.equal(s.ready, true);
  assert.match(s.text, /\(S\/\/REL TO USA, \) One/);
});

void test('a kept banner line is asked about again when its text or its portions change', async () => {
  const s = await Session.open(await tape('higher-banner-moved'), page('TOP SECRET//NOFORN', '(S//NF) One.'));
  for (const f of s.doc.findings) s.act(f.id, null, 'kept_as_written');
  await s.write();
  assert.equal(s.ready, true);
  await s.type(s.text.replace('(S//NF)', '(C//NF)'));
  assert.equal(s.ready, false);
  assert.ok(s.doc.findings.filter((f) => f.can_keep_level).every((f) => !f.overridden));
});

void test('only a level that is too high can be kept', async () => {
  const s = await Session.open(
    await tape('higher-banner-release'),
    page('TOP SECRET//REL TO USA, GBR', '(S//NF) One.'),
  );
  assert.ok(s.doc.findings.some((f) => f.rule.predicate === 'above_portions'));
  assert.ok(s.doc.findings.every((f) => !f.can_keep_level));
});

const overall = (line: string): string => `Overall Classification: ${line}\n${page('SECRET//NOFORN', '(S//NF) One.')}`;

void test('an overall line higher than the document can be kept, and the document can then go', async () => {
  const s = await Session.open(await tape('higher-overall'), overall('TOP SECRET//NOFORN'));
  const line = (): FindingView => s.find('overall_differs_from_file');
  assert.equal(line().can_keep_level, true);
  assert.match(line().marking?.as_written?.text ?? '', /TOP SECRET\/\/NOFORN$/);
  assert.equal(s.ready, false);

  s.act(line().id, null, 'kept_as_written');
  await s.write();
  assert.equal(line().overridden, true);
  assert.equal(s.review.doc.document.native_document_readiness?.kept_banners?.length, 1);
  assert.equal(s.ready, true);

  await s.type(s.text.replace('Classification: TOP SECRET//NOFORN', 'Classification: TOP SECRET//SI//NOFORN'));
  assert.ok(!line().overridden);
  assert.equal(s.ready, false);
});

void test('an overall line that is too low, or wrong in more than its level, cannot be kept', async () => {
  const calls = await tape('higher-overall-refused');
  for (const line of ['CONFIDENTIAL//NOFORN', 'TOP SECRET//REL TO USA, GBR']) {
    const s = await Session.open(calls, overall(line));
    assert.ok(!s.find('overall_differs_from_file').can_keep_level, line);
  }
});

const BLANK = page('SECRET//NOFORN', '(S//NF) One.').replace('Classified By: J. Doe, Analyst', 'Classified By:');
const ME = { classifier_id: 'az123456' };

void test('a blank Classified By line is filled with the ID the host gives', async () => {
  const s = await Session.open(await tape('classified-by'), BLANK, undefined, null, ME);
  const line = s.find('authority');
  assert.deepEqual(s.review.sure, [line.id]);
  assert.equal(line.outcome.result?.text, 'az123456');
  assert.equal(line.says.text, 'The Classified By line is blank. This is the ID Marque was given for you.');
  assert.deepEqual([line.needs_person, line.blocks], ['optional', 'finalize']);
  assert.deepEqual(
    s.doc.document.artifacts.filter((a) => a.kind === 'authority_block'),
    [],
  );
  assert.equal(s.ready, false);
  assert.match(applyEdits(BLANK, s.review.edits[line.id]!).text, /\nClassified By: az123456\nDerived From: /);
});

void test('an ID that begins like Declassify is still an ID', async () => {
  const s = await Session.open(await tape('classified-by-declan'), BLANK, undefined, null, { classifier_id: 'Declan' });
  assert.match(s.find('authority').says.text, /^The Classified By line is blank\./);
  assert.ok(!s.doc.document.artifacts.some((a) => a.kind === 'authority_block'));
});

void test('with no ID, a blank Classified By line is still asked for', async () => {
  const s = await Session.open(await tape('classified-by-unknown'), BLANK);
  assert.deepEqual(s.review.sure, []);
  assert.match(
    s.doc.document.artifacts.find((a) => a.kind === 'authority_block')?.says.text ?? '',
    /has no Classified By line/,
  );
});

void test('a blank Classified By line does not take the finding of a missing banner line', async () => {
  const s = await Session.open(
    await tape('classified-by-edge'),
    BLANK.replace(/\n\nSECRET\/\/NOFORN\n$/, '\n'),
    undefined,
    null,
    ME,
  );
  assert.equal(s.find('authority').outcome.result?.text, 'az123456');
  assert.equal(s.find('no_banner_at_edge').outcome.result?.text, 'SECRET//NOFORN');
});

const ORIGINAL = BLANK.replace('SECRET//NOFORN\n', 'SECRET//NOFORN\n\nDate: 5 January 2026\n').replace(
  /Classified By:[^]*20450101/,
  'Classified By: J. Doe, Director\nReason: 1.4(c)\nDeclassify On:',
);

void test('a blank Declassify On line has one card, which says why the date is offered', async () => {
  const s = await Session.open(await tape('declassify-on-blank'), ORIGINAL);
  assert.equal(s.doc.findings.length, 1);
  const line = s.find('declassify_on_blank');
  assert.equal(line.outcome.result?.text, '20360105');
  assert.match(line.says.text, /^This Declassify On line is blank\..* write `20360105`, 10 years after/);
  assert.doesNotMatch(line.says.text, /Classified By|source list/);
  assert.equal(line.says.citation?.source, 'eo_13526');
  assert.deepEqual([line.needs_person, line.blocks], ['optional', 'finalize']);
  assert.deepEqual(s.review.sure, []);
  assert.ok(!s.doc.document.artifacts.some((a) => a.kind === 'authority_block'));
  assert.equal(s.ready, false);
  s.act(line.id, { apply: true });
  await s.write();
  assert.equal(s.text, ORIGINAL.replace('Declassify On:', 'Declassify On: 20360105'));
  assert.deepEqual(s.doc.findings, []);
});

void test('a missing Declassify On line is offered on one card too', async () => {
  const text = ORIGINAL.replace('\nDeclassify On:', '');
  const s = await Session.open(await tape('declassify-on-missing'), text);
  assert.equal(s.doc.findings.length, 1);
  const line = s.find('declassify_on_missing');
  assert.match(line.says.text, /has no Declassify On line/);
  assert.ok(!s.doc.document.artifacts.some((a) => a.kind === 'authority_block'));
  s.act(line.id, { apply: true });
  await s.write();
  assert.equal(s.text, ORIGINAL.replace('Declassify On:', 'Declassify On: 20360105'));
});

void test('a repeated block with the same blank line is not taken for a blank Classified By', async () => {
  const s = await Session.open(
    await tape('declassify-on-copies'),
    `${ORIGINAL}\f${ORIGINAL.replace('Date: 5 January 2026\n', '')}`,
  );
  const cards = s.doc.findings.filter((f) => f.outcome.result?.text === '20360105');
  assert.ok(cards.length > 0);
  for (const card of cards) assert.match(card.says.text, /^This Declassify On line is blank\./);
});

void test('a blank Classified By beside a blank Declassify On is still asked for', async () => {
  const text = ORIGINAL.replace('Classified By: J. Doe, Director', 'Classified By:');
  const s = await Session.open(await tape('declassify-on-beside-classified-by'), text);
  const block = s.doc.document.artifacts.find((a) => a.kind === 'authority_block');
  assert.match(block?.says.text ?? '', /has no Classified By line\./);
});

void test('a new ID checks the document again', async () => {
  const calls = await tape('classified-by-new');
  const session = new ReviewSession({
    calls,
    document: { chain_id: 'review', source_id: 'memo', contribution_id: 'body', viewer_id: 'author' },
    read: () => BLANK,
    write: () => [],
    show: () => {},
  });
  await session.check();
  assert.deepEqual(session.review?.sure, []);
  session.person = ME;
  await session.check();
  assert.equal(session.review?.sure.length, 1);
});

void test('an answer is asked again when the marking it was about changes', async () => {
  const s = await Session.open(await tape('asked-again'), page('SECRET//ORCON/NOFORN', '(S//NF) One.', '(C//NF) Two.'));
  s.pick(s.find('controls_not_on_page'), 0);
  await s.type(s.text.replaceAll('SECRET//ORCON/NOFORN', 'SECRET//ORCON/PROPIN/NOFORN'));
  assert.ok(s.find('controls_not_on_page').asks);
});

void test('the U.S. information question changes the correction beside it', async () => {
  const s = await Session.open(await tape('us-information'), page('SECRET//TK//FGI GBR//NOFORN', '(//GBR S//TK) One.'));
  assert.deepEqual(
    s.review.sure.map((x) => s.review.edits[x]![0]!.text),
    ['(S//TK//FGI GBR//NF)'],
  );
  const q = s.find('us_information_question');
  assert.equal(q.needs_person, 'optional');
  s.pick(q, 1);
  await s.write();
  assert.equal(s.find('us_information_question').asks, null);
  assert.ok(s.review.sure.some((x) => s.review.edits[x]![0]!.text === '(//GBR S//TK//NF)'));
});

void test('a marking Marque could not read holds the document until a person looks (MD-0012)', async () => {
  const s = await Session.open(await tape('unread'), page('SECRET//NOFORN', '(SX//NF) One.', '(S//NF) Two.'));
  const q = s.find('unread');
  assert.deepEqual([q.needs_person, q.blocks], ['required', 'finalize']);
  assert.equal(q.anchor?.portion, 1);
  assert.deepEqual(said(q), ['Write it this way.', LEAVE_IT]);
  assert.equal((q.asks!.options as { result?: { text: string } }[])[0]!.result?.text, '(S//NF)');
  assert.equal(s.review.sure.length, 0);
  s.pick(q, 1);
  await s.write();
  assert.equal(s.ready, true);
  assert.equal(s.review.doc.document.native_document_readiness?.signed_off_unread.length, 1);
  s.act(q.id, null);
  await s.write();
  assert.equal(s.ready, false);
  s.act(q.id, { free: '(S//NF)' });
  await s.write();
  assert.match(s.text, /\(S\/\/NF\) One/);
  assert.equal(s.ready, true);
});

void test('the one guess at an unread marking is written when the person picks it', async () => {
  const s = await Session.open(await tape('unread'), page('SECRET//NOFORN', '(SX//NF) One.', '(S//NF) Two.'));
  s.pick(s.find('unread'), 0);
  await s.write();
  assert.match(s.text, /\(S\/\/NF\) One/);
  assert.equal(s.ready, true);
});

void test('text above the system’s level can be said not to be a marking', async () => {
  const text = page('SECRET//NOFORN', '(S//NF) One.', '| (TS//NF) | exceptionally grave damage |');
  const s = await Session.open(await tape('not-a-marking', 'secret'), text);
  const q = s.find('above_system_maximum');
  assert.equal(q.marking?.as_written?.text, '(TS//NF)');
  assert.deepEqual(said(q), ['No. This text only describes a marking.']);
  assert.equal(s.ready, false);
  assert.equal(s.review.sure.length, 0);
  s.pick(q, 0);
  await s.write();
  assert.equal(s.doc.findings.filter((f) => f.marking?.as_written?.text === '(TS//NF)').length, 1);
  const verdict = s.review.doc.document.native_document_readiness!;
  assert.equal(verdict.not_markings?.length, 1);
  assert.ok(sameBasis(documentReadinessEvaluationBasis(verdict), s.review.currentBasis));
  s.act(s.find('missing_portion_mark').id, { free: '(U)' });
  await s.write();
  assert.match(s.text, /^\(U\) \| \(TS\/\/NF\) \|/m);
  assert.equal(s.ready, true);
  const sentry = await Session.open(await tape('not-a-marking-sentry', 'secret'), text, { mode: 'sentry' });
  assert.deepEqual(said(sentry.find('above_system_maximum')), []);
});

void test('each page’s missing banner is its own card, written on that page', async () => {
  const s = await Session.open(
    await tape('pages'),
    `SECRET//NOFORN\n\n(S//NF) One.\n\n${CAB}\n\nSECRET//NOFORN\n\f(C//NF) Second page.\n`,
  );
  const missing = s.doc.document.artifacts.filter((a) => a.state === 'absent_but_required');
  assert.deepEqual(
    missing.map((a) => a.id),
    ['banner-page-2'],
  );
  s.act('banner-page-2', { apply: true });
  await s.write();
  assert.equal(s.text.split('\f')[1], 'CONFIDENTIAL//NOFORN\n\n(C//NF) Second page.\n\nCONFIDENTIAL//NOFORN\n');
  assert.equal(s.ready, true);
});

void test('a Declassify On value that would be lost says to write it down first', async () => {
  const s = await Session.open(await tape('rd'), page('SECRET//RD//NOFORN', '(S//RD//NF) One.', '(S//NF) Two.'));
  const f = s.find('declassify_on_not_applicable');
  assert.equal(f.marking?.as_written?.text, '20450101');
  assert.equal(f.outcome.result?.text, 'N/A to RD portions. See source list for NSI portions.');
  assert.match(f.says.text, /in the source list first/);
  assert.ok(!s.review.sure.includes(f.id));
});

void test('a banner at one edge is corrected and repeated at the other', async () => {
  const s = await Session.open(await tape('edge'), `SECRET\n\n(S//NF) One.\n\n${CAB}\n`);
  assert.equal(s.review.sure.length, 2);
  for (const x of s.review.sure) s.act(x, { apply: true });
  await s.write();
  assert.equal(s.text, `SECRET//NOFORN\n\n(S//NF) One.\n\n${CAB}\n\nSECRET//NOFORN\n`);
  assert.equal(s.ready, true);
});

void test('an unclassified document with no banner is ready, with a note', async () => {
  const s = await Session.open(await tape('unclassified'), '(U) One.\n\n(U) Two.\n');
  assert.equal(s.find('no_banner').marking, undefined);
  assert.equal(s.ready, true);
});

const UNMARKED = 'Meeting notes for Tuesday.\n\nWe met at noon.\n';

void test('a document with no markings waits quietly, then blocks until a person says what it is', async () => {
  const s = await Session.open(await tape('unmarked'), UNMARKED);
  assert.deepEqual(
    s.doc.findings.map((f) => f.rule.predicate),
    ['no_markings'],
  );
  assert.deepEqual(s.review.sure, []);
  const ask = s.find('no_markings');
  assert.equal(ask.asks?.text, 'Is this document unclassified?');
  assert.match(ask.says.text, /Documents must have a banner line/);
  assert.deepEqual(said(ask), ['Yes. Apply UNCLASSIFIED.']);
  assert.equal(sections(s.doc, 'editing').must.length, 0);
  assert.deepEqual(
    sections(s.doc, 'finalize').must.map((x) => x.id),
    [ask.id],
  );
  assert.equal(s.ready, false);
  s.pick(ask, 0);
  await s.write();
  assert.equal(s.text, 'UNCLASSIFIED\n\nMeeting notes for Tuesday.\n\nWe met at noon.\n\nUNCLASSIFIED\n');
  assert.equal(s.ready, true);
});

void test('a level typed as the answer becomes the banner line at both ends', async () => {
  const s = await Session.open(await tape('unmarked-typed'), UNMARKED);
  s.act(s.find('no_markings').id, { free: 'SECRET//NOFORN' });
  await s.write();
  assert.ok(s.text.startsWith('SECRET//NOFORN\n\nMeeting'));
  assert.ok(s.text.endsWith('noon.\n\nSECRET//NOFORN\n'));
  assert.equal(s.ready, false);
});

void test('UNCLASSIFIED is not offered beside a sign that the document is classified', async () => {
  const s = await Session.open(await tape('unmarked-clue'), `Meeting notes.\n\n${CAB}\n`);
  const found = s.find('no_markings');
  assert.equal(found.asks, null);
  assert.match(found.says.text, /classification authority block/);
  assert.deepEqual(s.review.sure, []);
  assert.equal(
    sections(s.doc, 'finalize').must.some((x) => x.id === found.id),
    true,
  );
  assert.equal(s.ready, false);
});

void test('an edit made while the pane waits is read before anything is written over it', async () => {
  const s = await Session.open(
    await tape('moved-on'),
    page('SECRET//NOFORN', '(S//NF) One.', '(S//NF/REL TO USA, GBR) Two.'),
  );
  const [id] = s.review.sure;
  s.act(id!, { apply: true });
  s.text = s.text.replace('(S//NF) One.', '(S//NF) One, and more.\n\n(U) New.');
  await s.write();
  assert.match(s.text, /\(S\/\/NF\) One, and more\.\n\n\(U\) New\.\n\n\(S\/\/NF\) Two\./);
  assert.equal(s.ready, true);
});

void test('an answer stays with its paragraph when a new one is typed right above it', async () => {
  const calls = await tape('typed-above');
  for (const above of ['(U) The group met twice.\n\n4. ', 'Analysts met twice.\n\n4. ']) {
    const s = await Session.open(calls, memo);
    s.act(s.find('missing_portion_mark').id, { free: '(S//NF)' });
    s.text = s.text.replace('4. Analysts assess', `4. ${above}Analysts assess`);
    await s.write();
    assert.ok(s.text.includes(`4. ${above}(S//NF) Analysts assess`), s.text);
  }
});

void test('a correction that says something else by now is shown again, not written', async () => {
  const s = await Session.open(
    await tape('says-else'),
    page('SECRET//NOFORN', '(S//NF) One.', '(S//REL TO USA,GBR) Two.'),
  );
  const f = s.find('list_separator');
  s.act(f.id, { apply: true });
  s.text = s.text.replace('(S//REL TO USA,GBR)', '(S//REL TO USA,CAN,GBR)');
  await s.write();
  assert.match(s.text, /\(S\/\/REL TO USA,CAN,GBR\) Two/);
  assert.equal(s.find('list_separator').outcome.result?.text, '(S//REL TO USA, CAN, GBR)');
});

void test('edits go in by byte offset, insertions first, and never on top of each other', () => {
  const { text, written } = applyEdits('é(S) x', [
    { id: 'b', start: 2, end: 5, text: '(S//NF)' },
    { id: 'a', start: 2, end: 2, text: '→' },
    { id: 'c', start: 4, end: 6, text: 'lost' },
  ]);
  assert.equal(text, 'é→(S//NF) x');
  assert.deepEqual(
    written.map((w) => [w.id, w.start, w.end, w.was]),
    [
      ['a', 2, 5, ''],
      ['b', 5, 12, '(S)'],
    ],
  );
});

void test('a worker answers the same calls, and one that dies ends them', async () => {
  const ends = [new Set<(e: { data: unknown }) => void>(), new Set<(e: { data: unknown }) => void>()] as const;
  const port = (mine: 0 | 1): CallPort => ({
    postMessage: (data) =>
      queueMicrotask(() => ends[mine === 0 ? 1 : 0].forEach((f) => f({ data: structuredClone(data) }))),
    addEventListener: (_, f) => ends[mine].add(f),
  });
  const engine: EngineCalls = {
    check: (text, request) => `${text} ${request}`,
    proposals: () => {
      throw new Error('This text is too long.');
    },
  };
  serveCalls(port(1), engine);
  const calls = callOver(port(0));
  assert.deepEqual(await Promise.all([calls.check('a', '1'), calls.check('b', '2')]), ['a 1', 'b 2']);
  await assert.rejects(async () => calls.proposals('a', ''), /too long/);
  const open = calls.check('c', '3');
  calls.fail('The engine stopped.');
  await assert.rejects(async () => open, /stopped/);
  await assert.rejects(async () => calls.check('d', '4'), /stopped/);
});

void test('an answer the kit does not know the shape of is refused, not shown', async () => {
  const known = await tape('odd-shape');
  const odd: EngineCalls = { ...known, check: (t, r) => `{"extra":1,${(known.check(t, r) as string).slice(1)}` };
  await assert.rejects(
    review(odd, {
      text: '(U) One.\n\n(U) Two.\n',
      document: {
        chain_id: 'review',
        source_id: 'memo',
        revision_id: '1',
        contribution_id: 'body',
        viewer_id: 'author',
      },
      state: empty(),
    }),
  );
});

void test('a correction that changes nothing is not offered', async () => {
  const said = await tape('take-back');
  const text = page('SECRET//NOFORN', '(S//NF) One.', '(S//NF/REL TO USA, GBR) Two.');
  const same: EngineCalls = {
    check: said.check,
    proposals: (t, request) => {
      const offered = JSON.parse(said.proposals(t, request) as string);
      for (const b of offered.banners)
        for (const l of b.lines) Object.assign(l, { becomes: 'SECRET//NOFORN', change: 'sure' });
      return JSON.stringify(offered);
    },
  };
  const s = await Session.open(same, text);
  assert.deepEqual(
    s.review.sure.map((id) => s.review.edits[id]![0]!.text),
    ['(S//NF)'],
  );
});

void test('a banner line goes in above a portion mark at the same place, whichever was agreed first', () => {
  const mark = { id: 'm', start: 0, end: 0, text: '(S//NF) ' };
  const banner = { id: 'b', start: 0, end: 0, text: 'SECRET//NOFORN\n\n' };
  for (const edits of [
    [mark, banner],
    [banner, mark],
  ])
    assert.equal(applyEdits('First.', edits).text, 'SECRET//NOFORN\n\n(S//NF) First.');
});

void test('a card shows the manual passage its finding rests on', async () => {
  const passage = { source: 'capco_2016', section: 'H.8', page: 145, short: 'Cannot be used with REL TO.' };
  const engine = await tape('memo');
  const citing: EngineCalls = {
    ...engine,
    check: (text, request) => {
      const answer = JSON.parse(engine.check(text, request) as string);
      for (const item of answer.findings.items)
        item.citation =
          item.template === 'missing_portion_mark' || item.template === 'release_conflict' ? passage : null;
      return JSON.stringify(answer);
    },
  };
  const s = await Session.open(citing, memo);
  assert.deepEqual(s.find('missing_portion_mark').says.citation, passage);
  const fifth = s.review.doc.findings.find((f) => f.anchor?.portion === 5)!;
  assert.deepEqual(fifth.says.citation, passage);
  const second = s.review.doc.findings.find((f) => f.anchor?.portion === 2)!;
  assert.ok(!('citation' in second.says));
});

void test('a damaged marking Marque can put right is a correction, not a question', async () => {
  const s = await Session.open(
    await tape('damaged-sure'),
    page('SECRET//NOFORN', '(S/NF) One.', '(S//NF Two.', '(SECERT//NF) Three.', '(S//NOFRON) Four.'),
  );
  const cards = s.review.doc.findings.filter((f) => f.anchor?.portion);
  assert.deepEqual(
    cards.map((f) => [f.marking?.as_written?.text, f.outcome.result?.text, f.asks]),
    [
      ['(S/NF)', '(S//NF)', null],
      ['(S//NF', '(S//NF)', null],
      ['(SECERT//NF)', '(S//NF)', null],
      ['(S//NOFRON)', '(S//NF)', null],
    ],
  );
  assert.equal(s.review.sure.length, 4);
  assert.equal(s.ready, false);
  for (const id of s.review.sure) s.act(id, { apply: true });
  await s.write();
  assert.match(s.text, /\(S\/\/NF\) One\.\n\n\(S\/\/NF\) Two\.\n\n\(S\/\/NF\) Three\.\n\n\(S\/\/NF\) Four\./);
  assert.equal(s.ready, true);
});

void test('a damaged marking that could mean several things is asked about, and the pick is written', async () => {
  const s = await Session.open(
    await tape('damaged-choices'),
    page('SECRET//NOFORN', '(S//EODIS) One.', '(S//NF) Two.'),
  );
  const [q, ...more] = s.review.doc.findings.filter((f) => f.asks);
  assert.equal(more.length, 0);
  assert.equal(q?.needs_person, 'required');
  assert.equal(q?.anchor?.portion, 1);
  assert.equal(q?.blocks, 'finalize');
  const options = q!.asks!.options as { result?: { text: string }; asserts?: unknown }[];
  assert.deepEqual(
    options.map((o) => [o.result?.text, o.asserts]),
    [
      ['(S//NF//XD)', undefined],
      ['(S//NF//ND)', undefined],
      [undefined, { says: 'sign_off' }],
    ],
  );
  assert.equal(q!.asks!.free_answer, true);
  assert.equal(s.review.sure.length, 0);
  assert.equal(s.ready, false);
  s.pick(q!, 1);
  await s.write();
  assert.match(s.text, /\(S\/\/NF\/\/ND\) One/);
});

void test('a marking with several guesses can be left as it is written too', async () => {
  const s = await Session.open(await tape('damaged-left'), page('SECRET//NOFORN', '(S//EODIS) One.', '(S//NF) Two.'));
  const q = s.find('unread');
  s.pick(q, said(q).indexOf(LEAVE_IT));
  await s.write();
  assert.equal(s.ready, true);
  assert.match(s.text, /\(S\/\/EODIS\) One/);
  assert.equal(s.review.doc.document.native_document_readiness?.signed_off_unread.length, 1);
});

void test('a mistyped country offers each country it is close to', async () => {
  const s = await Session.open(await tape('damaged-choices'), page('SECRET', '(S//REL TO USA, CAN, GBB) One.'));
  const q = s.review.doc.findings.find((f) => f.anchor?.portion === 1 && f.asks);
  assert.deepEqual(
    (q!.asks!.options as { result?: { text: string } }[]).map((o) => o.result?.text),
    [...['GBR', 'GAB', 'GMB', 'GNB'].map((c) => `(S//REL TO USA, CAN, ${c})`), undefined],
  );
  assert.equal(q!.marking?.as_written?.text, '(S//REL TO USA, CAN, GBB)');
});

void test('an unattended check picks for itself, so the kit shows a correction and asks nothing', async () => {
  const text = page('SECRET', '(S//REL TO USA, CAN, GBB) One.');
  const { review: r } = await Session.open(await tape('damaged-choices'), text, { mode: 'sentry' });
  const f = r.doc.findings.find((x) => x.anchor?.portion === 1);
  assert.deepEqual([f?.asks, f?.outcome.result?.text], [null, '(S//REL TO USA, CAN)']);
  assert.ok(r.sure.includes(f!.id));
});

void test('an unattended check reads a question nobody has to answer, and it holds nothing', async () => {
  const open = async (...at: Parameters<typeof page>): Promise<Session> =>
    Session.open(await tape('unattended'), page(...at), { mode: 'sentry' });
  const held = await open('SECRET//ORCON/PROPIN/NOFORN', '(S//NF) One.', '(C//NF) Two.');
  const q = held.find('controls_not_on_page');
  assert.deepEqual([q.needs_person, q.blocks], ['optional', 'never']);
  assert.equal(q.asks?.text, 'Does a portion on this page hold ORCON, PROPIN information?');
  const line = await open('CONFIDENTIAL//ORCON/NOFORN', '(S//NF) One.');
  const banner = line.doc.document.artifacts.find((a) => a.id === 'banner');
  assert.equal((banner!.derived_value as { text: string }).text, 'SECRET//ORCON/NOFORN');
  const foreign = await open('SECRET//TK//FGI GBR//NOFORN', '(//GBR SX//TK) One.');
  assert.ok(foreign.review.doc.findings.length);
});

void test('a damaged marking with one likely meaning is a correction to put in', async () => {
  const s = await Session.open(await tape('damaged-choices'), page('SECRET', '(S NF) One.'));
  const f = s.find('damaged_marking');
  assert.deepEqual([f.asks, f.outcome.result?.text, s.review.sure.includes(f.id)], [null, '(S//NF)', true]);
});

void test('the choices of a repair are held to their shape', async () => {
  const text = page('SECRET', '(S NF) One.');
  const calls = await tape('damaged-choices');
  const base = { change: 'needs_person', becomes: '(S//NF)' };
  const with_ = (repair: Record<string, unknown>): Promise<unknown> =>
    Session.open(
      {
        ...calls,
        proposals: async (t, body) => {
          const said = JSON.parse(await calls.proposals(t, body));
          said.repairs = [{ span: said.repairs[0].span, ...repair }];
          return JSON.stringify(said);
        },
      },
      text,
    );
  await with_({ ...base, choices: ['(S//NF)'] });
  for (const bad of [
    { ...base, choices: [] },
    { ...base, choices: ['(S//NF)', '(S//NF)'] },
    { ...base, choices: ['(U)', '(C)', '(S)', '(TS)', '(R)'] },
    { ...base, change: 'sure', choices: ['(S//NF)'] },
    { ...base, change: 'sure', sentry_pick: true },
    { ...base, choices: ['(S//NF)'], sentry_pick: true },
    { ...base, sentry_pick: false },
    { ...base, picked: true },
    { ...base, choices: ['(S//NF)'], worked_out: true },
    { ...base, worked_out: false },
  ])
    await assert.rejects(with_(bad), JSON.stringify(bad));
});

void test('a repair that Marque has not worked out says that the marking may grow', async () => {
  const text = page('SECRET', '(S//REL TO USA, CAN, GBB) One.');
  const calls = await tape('damaged-choices');
  const says = async (more: Record<string, unknown>): Promise<string> => {
    const s = await Session.open(
      {
        ...calls,
        proposals: async (t, body) => {
          const said = JSON.parse(await calls.proposals(t, body));
          Object.assign(said.repairs[0], more);
          return JSON.stringify(said);
        },
      },
      text,
    );
    const q = s.review.doc.findings.find((f) => f.anchor?.portion === 1 && f.asks);
    return q!.says.text;
  };
  const before = await says({});
  assert.equal(
    await says({ worked_out: false }),
    `${before} In a document this long, Marque may still add to this marking after you choose.`,
  );
});

const CONCEALED = page('TOP SECRET/FGI GBR/NOFORN', '(//FGI S//NF) One.');

void test('an owner the document names is shown and offered beside a portion that conceals its source', async () => {
  const s = await Session.open(await tape('concealed'), CONCEALED);
  const lines = s.review.doc.findings.filter((f) => f.outcome.result);
  assert.equal(lines.length, 2, 'the banner line at the top and at the bottom');
  for (const f of lines) {
    assert.equal(f.asks, null, 'nothing is left for the person to type');
    assert.equal(f.marking?.as_written?.text, 'TOP SECRET/FGI GBR/NOFORN');
    assert.match(f.says.text, /"TOP SECRET\/\/FGI GBR\/\/NOFORN"/);
    assert.equal(f.outcome.result?.text, 'TOP SECRET//FGI GBR//NOFORN');
  }
  for (let turn = 0; turn < 2; turn++) {
    for (const id of s.review.sure) s.act(id, { apply: true });
    for (const f of s.review.doc.findings.filter((x) => x.outcome.result)) s.act(f.id, { apply: true });
    await s.write();
  }
  assert.equal(s.text, page('//FGI SECRET//NOFORN', '(//FGI S//NF) One.'));
  assert.equal(s.ready, true);
});

void test('a German portion that holds British information is valid, and is left as written', async () => {
  const portions = ['(//DEU S//FGI GBR//NF) One.', '(//FGI S//NF) Two.'];
  const s = await Session.open(await tape('concealed'), page('//FGI SECRET//NOFORN', ...portions));
  assert.deepEqual(
    s.review.doc.findings.filter((f) => f.marking),
    [],
  );
  assert.deepEqual([s.review.sure, s.review.edits, s.ready], [[], {}, true]);
});

void test('a reply that still hides an owner is refused', async () => {
  const calls = await tape('concealed');
  const hiding: EngineCalls = {
    ...calls,
    proposals: async (t, body) => {
      const all = JSON.parse(await calls.proposals(t, body));
      Object.assign(all.repairs[0], { change: 'needs_person', becomes: 'TOP SECRET//FGI █//NOFORN', masked: true });
      return JSON.stringify(all);
    },
  };
  await assert.rejects(Session.open(hiding, CONCEALED), TypeError);
});

void test('a marking with a hidden or look-alike character holds the document until it is typed again', async () => {
  const s = await Session.open(await tape('look-alike'), page('SECRET//NOFORN', '(\u0405//NF) One.', '(S//NF) Two.'));
  const q = s.find('unread');
  assert.match(q.says.text, /at least one of its characters is invisible, or only looks like a letter/);
  assert.deepEqual([q.blocks, said(q).at(-1)], ['finalize', LEAVE_IT]);
  assert.equal(s.ready, false);
  s.act(q.id, { free: '(S//NF)' });
  await s.write();
  assert.equal(s.text, page('SECRET//NOFORN', '(S//NF) One.', '(S//NF) Two.'));
  assert.equal(s.ready, true);
});

void test('a build that says who answered is read, and so is a warning about an unlikely owner', async () => {
  const calls = await tape('unlikely-owner');
  const text = 'SECRET//NOFORN\n\n(//ABW S//NF) The survey starts on the third.\n\nSECRET//NOFORN\n';
  const document = DOCUMENT;
  const request = JSON.stringify({ ask: 'one', document });
  const checked = parseNativeCheckJson(calls.check(text, request) as string, 1 << 20);
  const { marque, commit, classifier_id, classification_authority } = checked.session!;
  assert.ok(marque && commit);
  assert.deepEqual([classifier_id, classification_authority], [null, null]);
  const owner = checked.findings.items.find((f) => f.template === 'likely_owner')!;
  assert.equal(owner.lane, 'portion');
  assert.match(owner.says.text, /check this owner/);
  const said = JSON.parse(calls.check(text, request) as string);
  const withSession = (session: unknown) => parseNativeCheckJson(JSON.stringify({ ...said, session }), 1 << 20).session;
  const person = { ...said.session, classifier_id: 'example-7', classification_authority: 'Example Guide 3' };
  assert.deepEqual(withSession(person), person);
  assert.equal(withSession({ ...person, commit: null })!.commit, null);
  for (const wrong of [null, {}, { ...person, time: 'now' }, { ...person, classifier_id: 7 }, { ...person, commit: 7 }])
    assert.throws(() => withSession(wrong), TypeError, JSON.stringify(wrong));
  const { session: _, ...older } = said;
  assert.ok(!('session' in parseNativeCheckJson(JSON.stringify(older), 1 << 20)));
  const { doc } = await review(calls, { text, document, state: empty() });
  assert.ok(doc.findings.some((f) => /check this owner/.test(f.says.text)));
});

const BESIDE_CONCEALED =
  'SECRET//FGI//NOFORN\n(S//FGI//NF) a.\nSECRET//FGI//NOFORN\n\fSECRET//FGI GBR//NOFORN\n(S//NF) b.\nSECRET//FGI GBR//NOFORN\n';

void test('a question about an owner names it, also in a document that conceals a source', async () => {
  const calls = await tape('concealed-owner-question');
  const { doc } = await Session.open(calls, BESIDE_CONCEALED, { banner_style: 'document' });
  const asked = doc.findings.filter((f) => f.asks);
  assert.deepEqual(
    asked.map((f) => [f.asks!.text, f.needs_person]),
    [['Does a portion on this page hold information from GBR?', 'required']],
  );
  assert.match(asked[0]!.says.text, /This banner line names GBR/);
});

void test('a question with no asks is refused', async () => {
  const calls = await tape('concealed-owner-question');
  const said = JSON.parse(
    calls.check(
      BESIDE_CONCEALED,
      JSON.stringify({ ask: 'one', document: DOCUMENT, settings: { banner_style: 'document' } }),
    ) as string,
  );
  parseNativeCheckJson(JSON.stringify(said), 1 << 20);
  const item = said.findings.items.find((f: { template: string }) => f.template === 'names_extra_owners');
  item.asks = null;
  assert.throws(() => parseNativeCheckJson(JSON.stringify(said), 1 << 20), /a question with no asks/);
});

void test('a proposal that could not be worked out may name no source', async () => {
  const calls = await tape('unavailable-proposal');
  const text = '(S//FGI//X1) a.';
  const said = JSON.parse(calls.proposals(text, JSON.stringify({ ask: 'one', document: DOCUMENT })) as string);
  const read = (reply: unknown) => parseNativeProposalsJson(JSON.stringify(reply), 1 << 20);
  assert.deepEqual(read(said).portions[0]!.marking.basis.source_revisions, []);
  await Session.open(calls, text);
  said.portions[0].marking.basis.completeness = 'complete';
  assert.throws(() => read(said), /source marking basis source/);
});

void test('a note that the date was not looked for in full is read', async () => {
  const calls = await tape('unlikely-owner');
  const document = DOCUMENT;
  const text = 'SECRET//NOFORN\n\n(//ABW S//NF) The survey starts on the third.\n\nSECRET//NOFORN\n';
  const said = JSON.parse(calls.check(text, JSON.stringify({ ask: 'one', document })) as string);
  said.document_date = {
    template: 'document_date_not_checked',
    severity: 'info',
    says: { text: 'A limit stopped it.' },
  };
  assert.equal(
    parseNativeCheckJson(JSON.stringify(said), 1 << 20).document_date!.template,
    'document_date_not_checked',
  );
});

const DOUBTFUL = {
  template: 'doubtful_text',
  severity: 'info',
  says: { text: 'This text looks like it could be a marking.' },
};

async function withDoubtfulText(places: unknown): Promise<{ text: string; calls: EngineCalls }> {
  const calls = await tape('higher-banner');
  const text = page('TOP SECRET//NOFORN', '(S//NF) One.');
  const check = (...sent: [string, string]): string => {
    const said = JSON.parse(calls.check(...sent) as string);
    return JSON.stringify({ ...said, doubtful_text: places && { ...DOUBTFUL, places } });
  };
  return { text, calls: { ...calls, check } };
}

void test('text that may be a marking is an info note at its place that never blocks and is never quoted', async () => {
  const place = { contribution_id: DOCUMENT.contribution_id, start: '30', end: '40' };
  const { text, calls } = await withDoubtfulText([place, { ...place, start: '45', end: '50' }]);
  const s = await Session.open(calls, text);
  const notes = s.doc.findings.filter((f) => f.rule.predicate === 'doubtful_text');
  assert.deepEqual(
    notes.map((f) => [f.severity, f.anchor?.span, f.needs_person, f.blocks, f.marking, f.says.text]),
    [
      ['info', [30, 40], 'optional', 'never', undefined, DOUBTFUL.says.text],
      ['info', [45, 50], 'optional', 'never', undefined, DOUBTFUL.says.text],
    ],
  );
  const none = await withDoubtfulText(null);
  const without = await Session.open(none.calls, none.text);
  assert.equal(without.doc.findings.length, s.doc.findings.length - 2);
  assert.equal(without.ready, s.ready);
});

void test('a note on doubtful text with no place, or a place in another text, is refused', async () => {
  const place = { contribution_id: DOCUMENT.contribution_id, start: '30', end: '40' };
  for (const [places, why] of [
    [[], /doubtful text.places empty/],
    [[{ ...place, end: '30' }], /doubtful text.places\[0\] empty/],
    [[{ ...place, contribution_id: 'another' }], /another version/],
    [[{ ...place, end: '4000' }], /another version/],
  ] as const) {
    const { text, calls } = await withDoubtfulText(places);
    await assert.rejects(Session.open(calls, text), why);
  }
});

const DISAGREE = {
  template: 'answers_disagree',
  severity: 'warning',
  contribution_id: DOCUMENT.contribution_id,
  span: { start: '0', end: '18' },
  says: { text: 'Two of your answers about DEU disagree.' },
};

async function withAnswerNotes(answer_notes: unknown): Promise<{ text: string; calls: EngineCalls }> {
  const calls = await tape('higher-banner');
  const text = page('TOP SECRET//NOFORN', '(S//NF) One.');
  const check = (...sent: [string, string]): string =>
    JSON.stringify({ ...JSON.parse(calls.check(...sent) as string), answer_notes });
  return { text, calls: { ...calls, check } };
}

void test('an answer the engine did not use is a finding at its place that never holds the document', async () => {
  const concealed = { ...DISAGREE, template: 'owner_stays_concealed', severity: 'info' };
  const gbr = { ...concealed, says: { text: 'GBR was not added.' } };
  const { text, calls } = await withAnswerNotes([DISAGREE, concealed, gbr]);
  const s = await Session.open(calls, text);
  const ids = s.doc.findings.map((f) => f.id);
  assert.equal(new Set(ids).size, ids.length);
  const notes = s.doc.findings.filter((f) => f.says.text === DISAGREE.says.text);
  assert.deepEqual(
    notes.map((f) => [f.rule.predicate, f.severity, f.anchor?.span, f.needs_person, f.blocks]),
    [
      ['answers_disagree', 'warning', [0, 18], 'optional', 'never'],
      ['owner_stays_concealed', 'info', [0, 18], 'optional', 'never'],
    ],
  );
  const none = await withAnswerNotes(undefined);
  const without = await Session.open(none.calls, none.text);
  assert.equal(without.doc.findings.length, s.doc.findings.length - 3);
  assert.equal(without.ready, s.ready);
});

void test('a note on an answer that is empty, unknown or about another text is refused', async () => {
  for (const [notes, why] of [
    [[], /answer notes empty/],
    [[{ ...DISAGREE, template: 'another' }], /answer note\[0\].template/],
    [[{ ...DISAGREE, contribution_id: 'another' }], /another version/],
    [[{ ...DISAGREE, span: { start: '0', end: '4000' } }], /another version/],
  ] as const) {
    const { text, calls } = await withAnswerNotes(notes);
    await assert.rejects(Session.open(calls, text), why);
  }
});

void test('a second portion mark, NOFORN written twice and a U.S. control on NATO information are all read', async () => {
  const calls = await tape('newer-findings');
  const twice = await Session.open(calls, page('SECRET//NOFORN', '(S//NF) (C//NF) One.'));
  const second = twice.find('second_mark');
  assert.deepEqual([second.needs_person, second.blocks], ['required', 'finalize']);
  assert.match(second.says.text, /A portion carries one portion marking/);
  assert.equal(twice.ready, false);

  const spelled = await Session.open(calls, page('UNCLASSIFIED//NOFORN//LES', '(U//NF//LES-NF) One.'));
  const extra = spelled.find('noforn_spelled_twice');
  assert.equal(extra.outcome.result?.text, '(U//NF//LES)');
  spelled.act(extra.id, { apply: true });
  await spelled.write();
  assert.match(spelled.text, /\(U\/\/NF\/\/LES\) One/);

  const nato = await Session.open(calls, page('//COSMIC TOP SECRET', '(//CTS//SI) One.'));
  assert.match(nato.find('not_nato_control').says.text, /one of its controls is a U\.S\. SCI control/);
  const { portions } = parseNativeProposalsJson(
    calls.proposals(page('', '(//CTS//SI) One.'), JSON.stringify({ ask: 'one', document: DOCUMENT })) as string,
    1 << 20,
  );
  assert.deepEqual(
    portions[0]!.marking.decisions.map((d) => [d.rule, d.set_aside.map((s) => s.kind)]),
    [['nato_owner_sets_aside_sci_requirement', ['implied_confidential']]],
  );
});

const BORROWED = page('TOP SECRET//REL TO USA, GBR', '(S//REL) One.', '(S//NF) Two.');

void test('a banner line a person agrees to change leaves its countries on the portions that took them', async () => {
  const s = await Session.open(await tape('borrowed-list'), BORROWED);
  const lines = s.review.doc.findings.filter((f) => f.outcome.result?.text === 'SECRET//NOFORN');
  assert.equal(lines.length, 2, 'the banner line at the top and at the bottom');
  for (const f of lines) {
    assert.ok(!s.review.sure.includes(f.id));
    assert.match(f.says.text, /also writes the countries on them/);
    assert.deepEqual(
      s.review.edits[f.id]?.map((e) => e.text),
      ['SECRET//NOFORN', '(S//REL TO USA, GBR)'],
    );
  }
  for (const f of lines) s.act(f.id, { apply: true });
  await s.write();
  assert.equal(s.text, page('SECRET//NOFORN', '(S//REL TO USA, GBR) One.', '(S//NF) Two.'));
  assert.equal(s.ready, true);
  const [top, bottom] = lines.map((f) => f.id);
  const written = (id?: string): string[] => s.review.written.filter((w) => w.id === id).map((w) => w.text);
  assert.deepEqual(written(top), ['SECRET//NOFORN', '(S//REL TO USA, GBR)']);
  assert.deepEqual(new Set(written(bottom)), new Set(written(top)));
  s.act(top!, null);
  await s.write();
  assert.ok(s.text.startsWith('TOP SECRET//REL TO USA, GBR\n\n(S//REL TO USA, GBR) One.'), s.text);
  s.act(bottom!, null);
  await s.write();
  assert.equal(s.text, BORROWED);
});

void test('two banner lines both depend on the countries written for them', async () => {
  const s = await Session.open(await tape('borrowed-list'), BORROWED);
  for (const f of s.review.doc.findings.filter((x) => x.outcome.result)) s.act(f.id, { apply: true });
  await s.write();
  const before = s.review.doc.document.undone?.length ?? 0;
  await s.type(s.text.replace('(S//REL TO USA, GBR)', '(S//REL)'));
  assert.equal((s.review.doc.document.undone?.length ?? 0) - before, 2);
});

void test('a banner line kept as written leaves the portions that take its countries alone', async () => {
  const s = await Session.open(await tape('borrowed-list'), BORROWED);
  for (const f of s.review.doc.findings.filter((x) => x.outcome.result)) s.act(f.id, null, 'kept_as_written');
  await s.write();
  assert.equal(s.text, BORROWED);
});

void test('the texts that go with a banner line are held to their shape', async () => {
  const calls = await tape('borrowed-list');
  const request = JSON.stringify({ ask: 'one', document: DOCUMENT });
  const reply = (change: (line: Record<string, unknown>) => void): string => {
    const said = JSON.parse(calls.proposals(BORROWED, request) as string);
    change(said.banners[0].lines[0]);
    return JSON.stringify(said);
  };
  const text = { span: { start: '29', end: '37' }, becomes: '(S//REL TO USA, GBR)' };
  assert.deepEqual(
    parseNativeProposalsJson(
      reply(() => {}),
      1 << 20,
    ).banners[0]?.lines[0]?.with,
    [text],
  );
  for (const wrong of [
    { with: [] },
    { with: [{ ...text, change: 'sure' }] },
    { with: [{ span: text.span }] },
    { with: text },
    { change: 'sure' },
  ])
    assert.throws(
      () =>
        parseNativeProposalsJson(
          reply((line) => Object.assign(line, wrong)),
          1 << 20,
        ),
      TypeError,
      JSON.stringify(wrong),
    );
});

const REASON_C = '1.4(c), intelligence activities, sources or methods, or cryptology';
const REASON_D = '1.4(d), foreign relations or foreign activities of the United States';
const cabFields = (s: Session) => s.doc.document.artifacts.find((a) => a.id === 'authority-block')?.fields ?? {};

void test('the reasons for classification come from the engine, and one written block passes its checks', async () => {
  const s = await Session.open(await tape('reasons'), 'SECRET//NOFORN\n\n(S//NF) One.\n\nSECRET//NOFORN\n');
  const { choices, instead_of } = cabFields(s).reason!;
  assert.equal(instead_of, 'derived_from');
  assert.deepEqual(
    choices?.map((c) => c.label),
    [...'abcdefgh'].map((x) => `1.4(${x})`).concat('Atomic Energy Act of 1954, as amended'),
  );
  assert.equal(choices?.[2]?.write, REASON_C);
  assert.match(choices![2]!.full_text, /including covert action/);

  s.act('authority-block', { fields: { classified_by: 'J. Doe, Director' } });
  await s.write();
  assert.equal(cabFields(s).declassify_on?.state, 'waiting');
  s.act('authority-block', { fields: { reason: `${REASON_C}; ${REASON_D}` } });
  assert.equal(cabFields(s).declassify_on?.state, 'blank');
  await s.write();
  assert.equal(cabFields(s).declassify_on?.state, 'blank');
  s.act('authority-block', { fields: { declassify_on: '20490101' } });
  await s.write();
  assert.match(
    s.text,
    /\n\nClassified By: J\. Doe, Director\nReason: 1\.4\(c\), .*; 1\.4\(d\), .*\nDeclassify On: 20490101\n\n/,
  );
  assert.doesNotMatch(s.text, /Derived From/);
  assert.deepEqual(
    s.doc.findings.map((f) => f.rule.predicate),
    ['date'],
  );
  assert.equal(s.ready, true);
});

void test('a source and a reason stand in for each other, and the later answer counts', async () => {
  const s = await Session.open(await tape('reasons'), 'SECRET//NOFORN\n\n(S//NF) One.\n\nSECRET//NOFORN\n');
  const states = () => [cabFields(s).derived_from, cabFields(s).reason].map((f) => [f?.state, f?.value ?? null]);
  s.act('authority-block', { fields: { derived_from: 'Example Guide, dated 20200101' } });
  await s.write();
  s.act('authority-block', { fields: { reason: REASON_C } });
  const onlyReason = [
    ['blank', null],
    ['known', REASON_C],
  ];
  assert.deepEqual(states(), onlyReason);
  await s.write();
  assert.deepEqual(states(), onlyReason);
  s.act('authority-block', { fields: { derived_from: 'Example Guide, dated 20200101' } });
  await s.write();
  s.act('authority-block', { fields: { classified_by: 'J. Doe, Analyst' } });
  await s.write();
  s.act('authority-block', { fields: { declassify_on: '20450101' } });
  await s.write();
  assert.ok(s.text.includes(CAB));
  assert.doesNotMatch(s.text, /Reason:/);
});

void test('an engine that serves no list of reasons leaves the block as it was', async () => {
  const said = await tape('reasons');
  const text = 'SECRET//NOFORN\n\n(S//NF) One.\n\nSECRET//NOFORN\n';
  const refuses = (vocabulary?: EngineCalls['vocabulary']): EngineCalls => ({
    check: (t, r) => said.check(t, r),
    proposals: (t, r) => said.proposals(t, r),
    ...(vocabulary && { vocabulary }),
  });
  for (const calls of [
    refuses(),
    refuses(() => Promise.reject(new Error('unknown list'))),
    refuses(() => '{"entries":[]}'),
    refuses(() => '{"entries":[{"type":"reason","cite":"1.4(c)"}]}'),
  ]) {
    const s = await Session.open(calls, text);
    assert.deepEqual(Object.keys(cabFields(s)), ['classified_by', 'derived_from', 'declassify_on']);
    assert.match(s.doc.document.artifacts.find((a) => a.id === 'authority-block')!.says.text, /with a Reason line/);
  }
});

const spansOf = (f: FindingView): unknown[] =>
  [f.anchor, ...(f.also_at ?? [])].map((a) => (a && 'span' in a ? a.span : null));

void test('a note that is the same at many places is one finding with all its places', async () => {
  const text = page('SECRET//NOFORN', ...['One', 'Two', 'Three'].map((n) => `(S//NF) ${n} is done.(U) x`));
  const s = await Session.open(await tape('same-note'), text);
  const notes = s.doc.findings.filter((f) => f.rule.predicate === 'not_treated_as_marking');
  assert.deepEqual(notes.map(spansOf), [
    [
      [36, 39],
      [63, 66],
      [92, 95],
    ],
  ]);
  assert.deepEqual(s.review.places[notes[0]!.id], [
    { start: 36, end: 39 },
    { start: 63, end: 66 },
    { start: 92, end: 95 },
  ]);
});

void test('a marking a person corrects keeps a card of its own at each place', async () => {
  const text = page('SECRET//NOFORN', '(S NF) One.', '(S//NF) Two.', '(S NF) Three.', '(S NF) Four.');
  const s = await Session.open(await tape('same-damage'), text);
  const damaged = s.doc.findings.filter((f) => f.rule.predicate === 'damaged_marking');
  assert.deepEqual(damaged.map(spansOf), [[[16, 22]], [[43, 49]], [[58, 64]]]);
});

void test('a note at 50,000 places is one finding, and the review keeps every place', async () => {
  const calls = await tape('same-note');
  const text = page('SECRET//NOFORN', ...['One', 'Two', 'Three'].map((n) => `(S//NF) ${n} is done.(U) x`));
  const crowd = 50_000;
  const check = (_: string, request: string): string => {
    const reply = JSON.parse(calls.check(text, request) as string);
    const note = reply.findings.items.find((f: { also_at?: unknown }) => f.also_at);
    note.also_at = Array.from({ length: crowd }, (__, i) => [text.length + i, text.length + i + 1].map(String));
    return JSON.stringify(reply);
  };
  const proposals = (_: string, request: string) => calls.proposals(text, request);
  const s = await Session.open({ ...calls, check, proposals }, text + ' '.repeat(crowd));
  const notes = s.doc.findings.filter((f) => f.rule.predicate === 'not_treated_as_marking');
  assert.equal(notes.length, 1);
  assert.equal(notes[0]!.also_at?.length, crowd);
  assert.equal(s.review.places[notes[0]!.id]?.length, crowd + 1);
});
