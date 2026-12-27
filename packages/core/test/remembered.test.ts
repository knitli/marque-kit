// SPDX-FileCopyrightText: 2026 Knitli Inc.
// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyEdits, type EngineCalls } from '../src/engine.ts';
import { parseNativeProposalsJson } from '../src/native-wire.ts';
import { ReviewSession } from '../src/session.ts';
import type { FindingView } from '../src/types.ts';
import { Session, tape } from './engine-tape.ts';

const CAB = 'Classified By: J. Doe, Analyst\nDerived From: Example Guide, dated 20200101\nDeclassify On: 20450101';
const page = (banner: string, ...paragraphs: string[]): string =>
  [banner, ...paragraphs, CAB, banner].join('\n\n') + '\n';
const PAGE = page('SECRET//NOFORN', '(S//NF) One.', '(S//NF/REL TO USA, GBR) Two.');
const UNDONE = /undone before/;
const KEPT = /kept as written before/;
const UNSURE = /can't tell whether it was this one/;

const sure = (s: Session): FindingView[] => s.doc.findings.filter((f) => s.review.sure.includes(f.id));
const offered = (s: Session): FindingView[] =>
  s.doc.findings.filter((f) => f.outcome.kind === 'generated' && !f.person && !f.overridden);
const applySure = async (s: Session): Promise<void> => {
  for (const f of sure(s)) s.act(f.id, { apply: true });
  await s.write();
};

void test('a correction changed back by hand is no longer sure, and can still be applied', async () => {
  const calls = await tape('remembered');
  const s = await Session.open(calls, PAGE);
  assert.equal(s.review.decisions, null);
  await applySure(s);
  const corrected = s.text;
  await s.type(PAGE);
  assert.deepEqual(sure(s), []);
  const [again] = offered(s);
  assert.match(again!.says.text, UNDONE);
  assert.equal(again!.outcome.result?.text, '(S//NF)');

  const later = await Session.open(calls, PAGE, undefined, s.review.decisions);
  assert.deepEqual(sure(later), []);
  const [offer] = offered(later);
  assert.match(offer!.says.text, UNDONE);
  later.act(offer!.id, { apply: true });
  await later.write();
  assert.equal(later.text, corrected);

  const forgotten = await Session.open(calls, PAGE);
  assert.equal(sure(forgotten).length, 1);
});

void test('a correction taken back in the pane is not sure again', async () => {
  const s = await Session.open(await tape('remembered'), PAGE);
  const [f] = sure(s);
  await applySure(s);
  s.act(f!.id, null);
  await s.write();
  assert.equal(s.text, PAGE);
  assert.deepEqual(sure(s), []);
  assert.match(s.find(f!.rule.predicate).says.text, UNDONE);
});

void test('a marking kept as written stays kept in the next session, until the person takes that back', async () => {
  const calls = await tape('remembered-kept');
  const s = await Session.open(calls, PAGE);
  const [f] = sure(s);
  s.act(f!.id, null, 'kept_as_written');
  await s.write();
  assert.equal(s.text, PAGE);
  assert.deepEqual(sure(s), []);
  assert.equal(s.doc.findings.find((x) => x.id === f!.id)?.overridden, true);

  const later = await Session.open(calls, PAGE, undefined, s.review.decisions);
  assert.deepEqual(sure(later), []);
  assert.match(offered(later)[0]!.says.text, KEPT);

  s.act(f!.id, null, 'changed');
  await s.write();
  assert.deepEqual(
    sure(s).map((x) => x.id),
    [f!.id],
  );
  const after = await Session.open(calls, PAGE, undefined, s.review.decisions);
  assert.equal(sure(after).length, 1);
});

void test('a second marking kept later keeps the first one kept', async () => {
  const two = page('SECRET//NOFORN', '(S//NF/REL TO USA, GBR) One.', '(S//REL TO USA GBR) Two.');
  const s = await Session.open(await tape('remembered-two'), two);
  const [one, other] = sure(s);
  for (const f of [one!, other!]) {
    s.act(f.id, null, 'kept_as_written');
    await s.write();
  }
  assert.deepEqual(sure(s), []);
  s.act(one!.id, null, 'changed');
  await s.write();
  assert.deepEqual(
    sure(s).map((f) => f.id),
    [one!.id],
  );
  assert.equal(s.doc.findings.find((f) => f.id === other!.id)?.overridden, true);
});

void test('a banner line that was not wanted at the other end of the page is not sure again', async () => {
  const top = `SECRET//NOFORN\n\n(S//NF) One.\n\n${CAB}\n`;
  const calls = await tape('remembered-edge');
  const s = await Session.open(calls, top);
  const [edge] = sure(s);
  s.act(edge!.id, null, 'kept_as_written');
  await s.write();
  const later = await Session.open(calls, top, undefined, s.review.decisions);
  assert.deepEqual(sure(later), []);
  assert.match(offered(later)[0]!.says.text, KEPT);
});

void test('Marque says so when it cannot tell which marking was turned down', async () => {
  const wrong = '(S//NF/REL TO USA, GBR)';
  const calls = await tape('remembered-unsure');
  const s = await Session.open(calls, page('SECRET//NOFORN', `${wrong} One.`, `${wrong} Two.`));
  const [first] = sure(s);
  s.act(first!.id, null, 'kept_as_written');
  await s.write();
  const one = page('SECRET//NOFORN', `${wrong} Three.`);
  const later = await Session.open(calls, one, undefined, s.review.decisions);
  assert.deepEqual(sure(later), []);
  assert.match(offered(later)[0]!.says.text, UNSURE);
});

void test('a damaged marking whose answer is taken back asks its question again', async () => {
  const text = page('SECRET//NOFORN', '(S//EODIS) One.', '(S//NF) Two.');
  const s = await Session.open(await tape('remembered-question'), text);
  const asked = s.doc.findings.find((f) => f.asks)!;
  s.pick(asked, 0);
  await s.write();
  assert.notEqual(s.text, text);
  s.act(asked.id, null);
  await s.write();
  assert.equal(s.text, text);
  const again = s.doc.findings.find((f) => f.asks)!;
  assert.deepEqual(again.asks?.options, asked.asks?.options);
  assert.match(again.says.text, UNDONE);
});

void test('nothing is sent to remember until there is something, and a host can start again', async () => {
  const said = await tape('remembered');
  const sent: unknown[] = [];
  const calls: EngineCalls = {
    check: (text, request) => said.check(text, request),
    proposals(text, request) {
      const { decisions } = JSON.parse(request) as { decisions?: { earlier?: string } };
      sent.push(decisions);
      if (decisions?.earlier === 'damaged') throw new Error("The earlier decisions can't be read.");
      return said.proposals(text, request);
    },
  };
  let text = PAGE;
  let failed: unknown;
  const session = new ReviewSession({
    calls,
    document: { chain_id: 'review', source_id: 'memo', contribution_id: 'body', viewer_id: 'author' },
    decisions: 'damaged',
    read: () => text,
    write(edits, reviewed) {
      const did = applyEdits(reviewed.text, edits);
      text = did.text;
      return did.written;
    },
    show: (_, __, error) => (failed = error),
  });
  await session.check();
  assert.match(String(failed), /can't be read/);
  session.decisions = null;
  await session.check();
  assert.equal(failed, undefined);
  assert.equal(sent.at(-1), undefined);
  assert.equal(session.review!.sure.length, 1);
});

void test('what a refused row says is held to its shape', () => {
  const reply = (row: object): string =>
    JSON.stringify({
      withheld: null,
      repairs: [{ span: { start: '0', end: '1' }, becomes: '(S//NF)', ...row }],
      portions: [],
      banners: [],
      authority: [],
      banner_edges: [],
    });
  const parse = (row: object) => parseNativeProposalsJson(reply(row), 1 << 20).repairs[0];
  const refused = { how: 'kept', on: '2026-12-27T00:00:00Z' };
  const good = { change: 'none', offered: 'sure', earlier: { refused: { ...refused, by: '1234' } } };
  assert.deepEqual(parse(good)?.earlier, good.earlier);
  assert.equal(parse({ change: 'none', offered: 'needs_person', choices: ['(S//NF)'] })?.offered, 'needs_person');
  assert.equal(parse({ change: 'needs_person', earlier: 'unsure' })?.earlier, 'unsure');
  for (const wrong of [
    { change: 'none' },
    { change: 'sure', offered: 'sure' },
    { change: 'none', offered: 'none' },
    { change: 'none', offered: 'sure', choices: ['(S//NF)'] },
    { change: 'none', offered: 'sure', earlier: 'unsure' },
    { change: 'sure', earlier: 'unsure' },
    { change: 'needs_person', earlier: { refused } },
    { change: 'none', offered: 'sure', earlier: { refused: { ...refused, how: 'lost' } } },
    { change: 'none', offered: 'sure', earlier: { refused: { how: 'kept' } } },
    { change: 'none', offered: 'sure', earlier: { refused, more: true } },
  ])
    assert.throws(() => parse(wrong), JSON.stringify(wrong));
});
