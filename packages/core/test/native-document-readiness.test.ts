// SPDX-FileCopyrightText: 2026 Knitli Inc.
// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { parseNativeDocumentReadinessJson } from '../src/native-wire.ts';
import {
  documentReadinessEvaluationBasis,
  canon,
  docView,
  effectiveReady,
  empty,
  writeConfirmationToken,
} from '../src/state.ts';
import { missingNoticeLines, openNotices, unreadSourceLines } from '../src/notices.ts';
import type { Doc, Evaluation } from '../src/types.ts';

type Fixture =
  | 'no-results'
  | 'not-ready'
  | 'signed-off'
  | 'missing-pieces'
  | 'notices'
  | 'notices-without-text'
  | 'notices-from-ism'
  | 'notices-from-sources'
  | 'banner-style';
const raw = (name: Fixture): string =>
  readFileSync(new URL(`./fixtures/native-document-readiness-v1-${name}.fixture`, import.meta.url), 'utf8');
const read = (text: string) => parseNativeDocumentReadinessJson(text, 65_536);
const edited = (name: Fixture, edit: (wire: Record<string, any>) => void): string => {
  const wire = JSON.parse(raw(name));
  edit(wire);
  return JSON.stringify(wire);
};
const readyText = raw('signed-off');
const doc = (verdict: ReturnType<typeof read> | undefined, extra: Partial<Doc['document']> = {}): Doc => ({
  findings: [],
  document: { blocking: [], artifacts: [], native_document_readiness: verdict, ...extra },
});
const view = (d: Doc) => docView(d, empty());

void test('the engine bytes parse, and the verdict keeps the sign-offs by place only', () => {
  assert.equal(read(raw('no-results')).status, 'incomplete');
  assert.equal(read(raw('no-results')).basis, null);
  const notReady = read(raw('not-ready'));
  assert.equal(notReady.marking_findings, 'not_ready');
  assert.deepEqual(notReady.signed_off_unread, []);
  const signed = read(raw('signed-off'));
  assert.equal(signed.marking_findings, 'ready');
  assert.equal(signed.required_pieces, 'ready');
  assert.equal(signed.status, 'ready', 'an authority block lane that was not requested counts for nothing');
  assert.deepEqual(
    signed.signed_off_unread.map((s) => [s.start, s.end]),
    [
      ['0', '30'],
      ['140', '170'],
    ],
  );
  const missing = read(raw('missing-pieces'));
  assert.equal(missing.marking_findings, 'ready');
  assert.equal(missing.required_pieces, 'not_ready');
  assert.equal(missing.status, 'not_ready');
  assert.deepEqual(missing.missing_pieces, [
    { piece: 'page_banner', contribution_id: 'c1', start: '107', end: '114' },
    { piece: 'authority_block', source_id: 'memo', lines: ['derived_from_or_reason'] },
  ]);
  const overall = { piece: 'overall_classification', contribution_id: 'c1', start: '0', end: '14' };
  const withOverall = JSON.parse(raw('missing-pieces'));
  withOverall.missing_pieces.push(overall);
  assert.deepEqual(read(JSON.stringify(withOverall)).missing_pieces.at(-1), overall);
  assert.ok(!raw('missing-pieces').includes('J. Smith'), 'the verdict never quotes the authority block');
  assert.ok(!raw('signed-off').includes('SAR-BP'), 'the verdict never quotes the unread marking');
});

void test('the reader refuses a verdict that disagrees with itself', () => {
  const refused = (why: string, edit: (wire: Record<string, any>) => void, name: Fixture = 'signed-off') =>
    assert.throws(() => read(edited(name, edit)), TypeError, why);
  refused('a status better than its lanes', (w) => (w.status = 'ready'), 'not-ready');
  refused('a lane both given and omitted', (w) => w.omitted_lanes.push('authority_block'));
  refused('a basis on a verdict that is not one snapshot', (w) => (w.one_snapshot = false));
  refused('no basis on one snapshot', (w) => (w.basis = null));
  refused('a sign-off with no marking lane', (w) => {
    w.marking_findings = null;
    w.omitted_lanes.push('marking_findings');
  });
  refused('a sign-off on a source it did not read', (w) => (w.signed_off_unread[0].revision_id = 'r0'));
  refused('half a span', (w) => (w.signed_off_unread[0].end = null));
  refused('a span backwards', (w) => (w.signed_off_unread[0].start = '99'));
  refused('a numeric span', (w) => (w.signed_off_unread[0].start = 0));
  const kept = { ...JSON.parse(raw('signed-off')).signed_off_unread[0] };
  refused('an empty list of kept banner lines', (w) => (w.kept_banners = []));
  refused('a kept banner line with no place', (w) => (w.kept_banners = [{ ...kept, start: null, end: null }]));
  refused('a kept banner line in a source it did not read', (w) => (w.kept_banners = [{ ...kept, revision_id: 'r0' }]));
  refused('another schema', (w) => (w.schema = 'knitli.native-document-readiness.v2'));
  refused('an unknown field', (w) => (w.extra = true));
  refused('a policy without archival mode', (w) => delete w.basis.policy.archival);
  refused('a required pieces lane without the marking lane', (w) => {
    w.marking_findings = null;
    w.signed_off_unread = [];
    w.omitted_lanes.push('marking_findings');
  });
  refused('a lane not requested that counts once the pieces lane is gone', (w) => {
    w.required_pieces = null;
    w.omitted_lanes.push('required_pieces');
  });
  refused('missing pieces on a ready pieces lane', (w) =>
    w.missing_pieces.push({ piece: 'authority_block', source_id: 'memo', lines: ['declassify_on'] }),
  );
  refused('a not-ready pieces lane with nothing missing', (w) => (w.missing_pieces = []), 'missing-pieces');
  refused(
    'an authority block line repeated',
    (w) => w.missing_pieces[1].lines.push('derived_from_or_reason'),
    'missing-pieces',
  );
  refused('an unknown authority block line', (w) => (w.missing_pieces[1].lines = ['reason']), 'missing-pieces');
  refused(
    'a missing piece on a source it did not read',
    (w) => (w.missing_pieces[1].source_id = 'other'),
    'missing-pieces',
  );
  refused(
    'an overall classification on a source it did not read',
    (w) => w.missing_pieces.push({ piece: 'overall_classification', contribution_id: 'other', start: '0', end: '1' }),
    'missing-pieces',
  );
  refused(
    'an overall classification span backwards',
    (w) => w.missing_pieces.push({ piece: 'overall_classification', contribution_id: 'c1', start: '2', end: '1' }),
    'missing-pieces',
  );
  refused('a page banner span backwards', (w) => (w.missing_pieces[0].start = '999'), 'missing-pieces');
  refused('a status better than its pieces', (w) => (w.status = 'ready'), 'missing-pieces');
  assert.doesNotThrow(() => read(edited('signed-off', (w) => (w.kept_banners = [kept]))));
  assert.doesNotThrow(() => read(readyText));
  assert.doesNotThrow(() =>
    read(
      edited('signed-off', (w) => {
        w.required_pieces = 'not_applicable';
      }),
    ),
  );
});

void test('the notices row says what each marking brings, with the official text', () => {
  const verdict = read(raw('notices'));
  assert.equal(verdict.required_pieces, 'not_ready');
  const views = openNotices(verdict);
  assert.deepEqual(
    views.map((v) => [v.notice.notice, v.must, v.heading]),
    [
      ['restricted_data', false, 'Restricted Data warning reworded'],
      ['les', true, 'Missing LES warning'],
      ['imcon', true, 'Missing IMCON notice'],
      ['rsen', false, 'Did your source have an RSEN warning?'],
    ],
  );
  assert.deepEqual(missingNoticeLines(verdict), ['Missing LES warning', 'Missing IMCON notice']);
  assert.match(views[0]!.texts[0]!.text, /^\(U\) RESTRICTED DATA: This document contains Restricted Data/);
  assert.equal(views[1]!.texts[0]!.text.split('(insert agency name here)').length, 3, 'both blanks are shown');
  assert.ok(views[3]!.explain.includes('This version also covers the IMCON notice.'));
  assert.deepEqual(openNotices(JSON.parse(raw('notices'))), [], 'only a parsed verdict is read');
});

void test('a statement the manual does not print, and a notice nothing calls for, are shown without a text', () => {
  const verdict = read(raw('notices-without-text'));
  const views = openNotices(verdict);
  assert.deepEqual(
    views.map((v) => [v.notice.notice, v.must, v.asks, v.texts.length, v.heading, v.citation?.page]),
    [
      ['restricted_data', true, false, 1, 'Missing Restricted Data warning', 105],
      ['sigma', false, true, 0, 'Does this SIGMA category need a statement?', 109],
      ['dod_ucni', false, true, 0, 'Did your source have a DOD UCNI warning?', 117],
      ['cnwdi', false, true, 0, 'Should the CNWDI statement be here?', 107],
    ],
  );
  const limdis = read(
    edited('notices-without-text', (w) => {
      w.notices[3].notice = 'limdis';
      w.notices[3].causes = w.notices[2].causes;
    }),
  );
  const beside = openNotices(limdis)[3]!;
  assert.equal(beside.heading, 'Should the LIMDIS warning be here?');
  assert.match(beside.citation?.short ?? '', /^Do not apply the LIMDIS warning/);
  const refused = (why: string, edit: (wire: Record<string, any>) => void) =>
    assert.throws(() => read(edited('notices-without-text', edit)), TypeError, why);
  refused('a notice nothing calls for that was not found', (w) => (w.notices[3].found = []));
  refused('a need and a state that disagree', (w) => (w.notices[3].state = 'present'));
  refused('a required notice with no text', (w) => (w.notices[0].texts = []));
});

void test('a notice whose rule comes from ISM says so and cites no manual page', () => {
  const views = openNotices(read(raw('notices-from-ism')));
  assert.deepEqual(
    views.map((v) => [v.notice.notice, v.must, v.asks, v.texts.length, v.heading, v.citation?.page]),
    [
      ['rawfisa', true, false, 1, 'Missing RAWFISA warning', undefined],
      ['nato', true, false, 1, 'Missing NATO statement', 127],
      ['geocap', false, true, 1, 'GEOCAP notice needed?', undefined],
    ],
  );
  assert.equal(views[1]!.texts[0]!.text, '(U) This document contains NATO SECRET information.');
  const fromIsm = 'This comes from the ISM rules. Marque could not verify it against the CAPCO manual.';
  assert.deepEqual(
    views.map((v) => [...v.explain, ...v.more].includes(fromIsm)),
    [true, false, true],
  );
});

void test('a NATO statement for another level, or for a level nobody can tell, says so', () => {
  const nato = (edit: (row: Record<string, any>) => void) =>
    openNotices(read(edited('notices-from-ism', (w) => edit(w.notices[1])))).find((v) => v.notice.notice === 'nato')!;
  const place = { contribution_id: 'c1', start: '0', end: '10' };
  const wrong = nato((row) => (row.found = [{ ...place, wording: 'exact', text: 'nato_confidential' }]));
  assert.equal(wrong.heading, 'NATO statement names the wrong level');
  const mixed = nato((row) => row.texts.push({ ...row.texts[0], text: 'nato_confidential' }));
  assert.equal(mixed.explain[0], 'Pick the one that names the level of the NATO information.');
  const wrongAndMixed = nato((row) => {
    row.texts.push({ ...row.texts[0], text: 'nato_confidential' });
    row.found = [{ ...place, wording: 'exact', text: 'nato_cosmic_top_secret' }];
  });
  assert.deepEqual(wrongAndMixed.explain.slice(0, 2), [
    'Its markings call for one of these.',
    'Pick the one that names the level of the NATO information.',
  ]);
});

void test('a statement that only a banner names, or none does, is asked about without a false reason', () => {
  const stray = (notice: string) =>
    openNotices(read(edited('notices-without-text', (w) => Object.assign(w.notices[3], { notice, causes: [] })))).find(
      (v) => v.notice.notice === notice,
    )!;
  assert.match(stray('limdis').explain[0]!, /^No portion mark that Marque could read calls for it/);
  assert.match(stray('limdis').more[1]!, /not to use it in a document that holds classified information/);
  assert.equal(stray('rawfisa').explain.length, 1);
  assert.equal(stray('rawfisa').more.length, 1);
});

const requiredFisa = (w: Record<string, any>, texts: string[], likely: string | null, found: unknown[]) => {
  const row = w.notices[0];
  w.missing_pieces = w.missing_pieces.filter((piece: Record<string, any>) => piece.notice !== row.notice);
  const { portion_mark, parts } = row.texts[0];
  Object.assign(row, {
    notice: 'fisa',
    need: 'required',
    reason: null,
    state: 'reworded',
    placement: 'beside_information',
    missing_from: [],
    texts: texts.map((text) => ({ text, portion_mark, parts })),
    found,
    likely_text: likely,
  });
};

void test('a FISA warning is required, and the authority block says which one fits', () => {
  const place = { contribution_id: 'c1', start: '0', end: '10' };
  const all = ['fisa_nctc', 'fisa_cia', 'fisa_fbi_minimized'];
  const fisa = (likely: string | null, found: unknown[], state = 'reworded') =>
    openNotices(
      read(
        edited('notices-from-ism', (w) => {
          requiredFisa(w, all, likely, found);
          w.notices[0].state = state;
        }),
      ),
    ).find((v) => v.notice.notice === 'fisa');
  const unchecked = fisa(null, [], 'unchecked')!;
  assert.equal(unchecked.must, true);
  const reworded = fisa(null, [
    { ...place, wording: 'reworded', text: 'fisa_cia', leaves_out: ['law', 'approval', 'contact'] },
  ])!;
  assert.equal(reworded.must, false, 'a reworded notice is a suggestion');
  assert.deepEqual(
    reworded.texts.map((t) => t.id),
    ['fisa_cia'],
  );
  assert.equal(
    reworded.explain[0],
    'It leaves out or changes the law or instruction it rests on, whose approval is needed, and who to contact.',
  );
  const wrong = fisa('fisa_nctc', [{ ...place, wording: 'exact', text: 'fisa_cia', leaves_out: [] }], 'present')!;
  assert.equal(wrong.heading, 'FISA warning for the wrong agency?');
  assert.equal(wrong.must, false);
  assert.match(wrong.explain[0]!, /is for the CIA, but the classification authority block names NCTC/);
  assert.equal(
    fisa('fisa_cia', [{ ...place, wording: 'exact', text: 'fisa_cia', leaves_out: [] }], 'present'),
    undefined,
    'the right one is not an open item',
  );
  const both = fisa('fisa_nctc', [{ ...place, wording: 'reworded', text: 'fisa_cia', leaves_out: ['contact'] }])!;
  assert.equal(both.heading, 'FISA warning reworded, and for the wrong agency?');
  assert.deepEqual(both.explain.slice(0, 2), [
    'It leaves out or changes who to contact.',
    'The one in the document is for the CIA, but the classification authority block names NCTC.',
  ]);
});

void test('the reader refuses a notice that says something impossible about what it leaves out', () => {
  const place = { contribution_id: 'c1', start: '0', end: '10' };
  const refused = (why: string, found: unknown, likely: string | null = null) =>
    assert.throws(
      () => read(edited('notices-from-ism', (w) => requiredFisa(w, ['fisa_cia'], likely, [found]))),
      TypeError,
      why,
    );
  refused('an unknown point', { ...place, wording: 'reworded', text: null, leaves_out: ['tone'] });
  refused('a point twice', { ...place, wording: 'reworded', text: null, leaves_out: ['law', 'law'] });
  refused('an official text with a gap', { ...place, wording: 'exact', text: 'fisa_cia', leaves_out: ['law'] });
  refused('an official text nobody names', { ...place, wording: 'exact', text: null, leaves_out: [] });
  refused(
    'a likely text that is not one of the texts',
    { ...place, wording: 'reworded', text: null, leaves_out: [] },
    'fisa_nctc',
  );
});

void test('the reader refuses notices that contradict themselves', () => {
  const refused = (why: string, name: Parameters<typeof edited>[0], edit: (wire: Record<string, any>) => void) =>
    assert.throws(() => read(edited(name, edit)), TypeError, why);
  refused('another notice\u2019s reason', 'notices-from-ism', (w) => (w.notices[0].reason = 'ism_rules_ask_for_it'));
  refused('an offer that lost its text', 'notices-from-ism', (w) => (w.notices[2].texts = []));
  refused('a left-over statement that something calls for', 'notices-without-text', (w) =>
    w.notices[3].causes.push(w.notices[0].causes[0]),
  );
  refused('a left-over statement with a text to insert', 'notices-without-text', (w) =>
    w.notices[3].texts.push(w.notices[0].texts[0]),
  );
  refused('a left-over statement that is missing', 'notices-without-text', (w) =>
    w.notices[3].missing_from.push(w.notices[0].missing_from[0]),
  );
});

void test('every notice heading is short, names no reader and ends without a full stop', () => {
  for (const name of ['notices', 'notices-without-text', 'notices-from-ism', 'notices-from-sources'] as const)
    for (const { heading } of openNotices(read(raw(name)))) {
      assert.ok(heading.split(' ').length <= 9, heading);
      assert.doesNotMatch(heading, /\.$|\byou\b/i);
    }
});

void test('a notice that only a source brings names the source and never holds the document', () => {
  const verdict = read(raw('notices-from-sources'));
  const views = openNotices(verdict);
  assert.deepEqual(
    views.map((v) => [v.must, v.asks, v.heading, v.explain]),
    [
      [false, false, 'Restricted Data warning may be needed', ['From cable.txt and 2 more.']],
      [false, false, 'IMCON notice may be needed', ['From imagery.txt.']],
      [false, false, 'RSEN warning may be needed', ['From imagery.txt.']],
    ],
  );
  assert.deepEqual(views[0]!.more, [
    'cable.txt has a marking that needs it.',
    'annex.txt has a marking that needs it.',
    'site-visit.txt has a marking that needs it.',
    'If you used that information, this document needs its marking and this notice.',
    'It goes on the first page.',
  ]);
  assert.equal(views[2]!.more[0], 'imagery.txt has this notice.');
  assert.deepEqual(missingNoticeLines(verdict), []);
  assert.deepEqual(unreadSourceLines(verdict), [
    'Marque found no markings it can read in notes.txt. Mark it, or check it for notices yourself.',
  ]);
  const inPart = read(
    edited('notices-from-sources', (w) => Object.assign(w.sources[3], { read: 'in_part', says: 'Read in part.' })),
  );
  assert.deepEqual(unreadSourceLines(inPart), [
    'Marque could not read every marking in notes.txt. Correct it, or check it for notices yourself.',
  ]);
});

void test('a source notice says when its wording is not printed, and when the document has the marking already', () => {
  const first = (edit: (row: Record<string, any>) => void) =>
    openNotices(read(edited('notices-from-sources', (w) => edit(w.notices[0]))))[0]!;
  const sigma = first((row) => Object.assign(row, { notice: 'sigma', texts: [] }));
  assert.equal(sigma.heading, 'SIGMA statement may be needed');
  assert.ok(sigma.more.includes('The manual does not print the wording, so copy it from the source.'));
  const geocap = first((row) => (row.notice = 'geocap'));
  assert.ok(geocap.more.at(-1)!.startsWith('This comes from the ISM rules.'));
  const marked = openNotices(
    read(
      edited('notices-from-sources', (w) => {
        w.notices[2].causes = [{ contribution_id: 'c1', start: '0', end: '6' }];
      }),
    ),
  ).find((v) => v.notice.notice === 'rsen')!;
  assert.ok(marked.more.includes('If you used the information it covers, this document needs the notice too.'));
});

void test('the reader refuses sources that contradict the verdict', () => {
  const refused = (why: string, edit: (w: Record<string, any>) => void) =>
    assert.throws(() => read(edited('notices-from-sources', edit)), TypeError, why);
  refused('a source the verdict did not read', (w) => (w.notices[0].sources[0].name = 'other.txt'));
  refused('a source row with no sources read', (w) => delete w.sources);
  refused('a source notice with no source', (w) => delete w.notices[0].sources);
  refused('an empty list of sources', (w) => (w.notices[0].sources = []));
  refused('a source named twice', (w) => w.sources.push(w.sources[0]));
  refused('a source named twice on a notice', (w) => w.notices[0].sources.push(w.notices[0].sources[0]));
  refused('a source with no name', (w) => (w.sources[4].name = ' '));
  refused('a source notice held as required', (w) => (w.notices[0].need = 'required'));
  refused('another reason', (w) => (w.notices[2].reason = 'source_may_carry_it'));
  refused('a source not read that says nothing', (w) => (w.sources[3].says = null));
  refused('a source read in full with something to say', (w) => (w.sources[0].says = 'Read.'));
  refused('a finished check beside a source not read', (w) =>
    Object.assign(w, { status: 'not_ready', required_pieces: 'not_ready' }),
  );
});

void test('the reader refuses notices that disagree with the verdict', () => {
  const refused = (why: string, edit: (wire: Record<string, any>) => void) =>
    assert.throws(() => read(edited('notices', edit)), TypeError, why);
  refused('a missing required notice with no missing piece', (w) => w.missing_pieces.pop());
  refused('a missing piece whose notice is present', (w) => {
    w.notices[1].state = 'present';
    w.notices[1].missing_from = [];
  });
  refused('an offered notice held as a missing piece', (w) =>
    w.missing_pieces.push({ piece: 'notice', source_id: 'memo', notice: 'rsen' }),
  );
  refused('an offer with no reason', (w) => (w.notices[3].reason = null));
  refused('a missing notice missing from nowhere', (w) => (w.notices[1].missing_from = []));
  refused('a notice with no text', (w) => (w.notices[1].texts = []));
  refused('an unknown blank', (w) => (w.notices[1].texts[0].parts[1] = { blank: 'name' }));
  refused('a notice twice', (w) => w.notices.push(w.notices[0]));
  refused('a place on a source it did not read', (w) => (w.notices[0].causes[0].contribution_id = 'c9'));
  assert.doesNotThrow(
    () =>
      read(
        edited('notices', (w) => {
          w.required_pieces = 'incomplete';
          w.status = 'incomplete';
        }),
      ),
    'a lane the engine could not finish still names what is missing',
  );
});

void test('effectiveReady reads the engine verdict and keeps its own currentness and write checks', () => {
  const verdict = read(readyText);
  const basis = documentReadinessEvaluationBasis(verdict)!;
  assert.ok(basis);
  assert.equal(basis.scope, 'document');
  assert.deepEqual(basis.sourceRevisions, { memo: 'r1' });
  assert.equal(
    effectiveReady(view(doc(verdict)), {
      currentBasis: { ...basis, policyRevision: canon({ icd710_default: true, archival: true }) },
    }),
    false,
    'a verdict from ordinary mode is not current in archival mode',
  );
  assert.ok(basis.questionRevisions.sign_offs, 'the sign-offs are part of what the verdict is about');
  assert.equal(effectiveReady(view(doc(verdict)), { currentBasis: basis }), true);
  assert.equal(effectiveReady(view(doc(verdict)), {}), false, 'no current basis');
  assert.equal(
    effectiveReady(view(doc(verdict)), { currentBasis: { ...basis, sourceRevisions: { memo: 'r2' } } }),
    false,
    'the document changed since the verdict',
  );
  const { sign_offs: _withdrawn, ...unsigned } = basis.questionRevisions;
  assert.equal(
    effectiveReady(view(doc(verdict)), { currentBasis: { ...basis, questionRevisions: unsigned } }),
    false,
    'a withdrawn sign-off makes the verdict stale',
  );
  const waiting = doc(verdict, { awaitingWrites: ['para1@0'] });
  assert.equal(effectiveReady(view(waiting), { currentBasis: basis }), false, 'a write is owed');
  const confirmed = writeConfirmationToken('para1@0', basis)!;
  assert.equal(effectiveReady(view(waiting), { currentBasis: basis, confirmedWrites: [confirmed] }), true);
  assert.equal(effectiveReady(view(doc(verdict, { pending: ['p'] })), { currentBasis: basis }), false);
});

void test('a verdict that is not ready, or incomplete, never makes the document ready', () => {
  for (const name of ['not-ready', 'missing-pieces', 'no-results'] as const) {
    const verdict = read(raw(name));
    const currentBasis = documentReadinessEvaluationBasis(verdict) ?? undefined;
    assert.equal(effectiveReady(view(doc(verdict)), { currentBasis }), false, name);
  }
});

void test('the engine verdict, when given, stands in for the kit-shaped evaluation', () => {
  const verdict = read(raw('not-ready'));
  const basis = documentReadinessEvaluationBasis(verdict)!;
  const evaluation: Evaluation = { basis, completion: 'complete', requirements: [], snapshotReady: true };
  assert.equal(effectiveReady(view(doc(undefined, { evaluation })), { currentBasis: basis }), true);
  assert.equal(
    effectiveReady(view(doc(verdict, { evaluation })), { currentBasis: basis }),
    false,
    'the engine says not ready, so a kit-shaped ready evaluation does not count',
  );
  const forged = JSON.parse(readyText);
  assert.equal(effectiveReady(view(doc(forged)), { currentBasis: basis }), false, 'only a parsed verdict counts');
});

void test('a verdict made for Sentry keeps its mode, and one made without it is another basis', () => {
  const sentry = read(edited('signed-off', (w) => (w.basis.policy.mode = 'sentry')));
  assert.equal(sentry.status, 'ready');
  assert.deepEqual(sentry.basis?.policy, { icd710_default: true, archival: false, mode: 'sentry' });
  const plain = read(raw('signed-off'));
  assert.ok(!('mode' in plain.basis!.policy));
  assert.notDeepEqual(documentReadinessEvaluationBasis(sentry), documentReadinessEvaluationBasis(plain));
  for (const mode of ['live', '', null, true])
    assert.throws(() => read(edited('signed-off', (w) => (w.basis.policy.mode = mode))), TypeError, String(mode));
});

void test('a verdict keeps the banner style it was asked for, and one made without it is another basis', () => {
  const styled = read(raw('banner-style'));
  assert.equal(styled.basis?.policy.banner_basis, 'document');
  const plain = read(edited('banner-style', (w) => delete w.basis.policy.banner_basis));
  assert.ok(!('banner_basis' in plain.basis!.policy));
  assert.notDeepEqual(documentReadinessEvaluationBasis(styled), documentReadinessEvaluationBasis(plain));
  for (const style of ['by-page', '', null, true])
    assert.throws(
      () => read(edited('banner-style', (w) => (w.basis.policy.banner_basis = style))),
      TypeError,
      String(style),
    );
});

void test('a verdict names the markings that leave something out', () => {
  const left = { contribution_id: 'c1', start: '0', end: '3', names: ['RELIDO'] };
  const named = read(edited('not-ready', (w) => (w.implied_not_written = [left, { ...left, names: null }])));
  assert.deepEqual(named.implied_not_written, [left, { ...left, names: null }]);
  assert.ok(!('implied_not_written' in read(raw('not-ready'))), 'an engine that lists none leaves the key out');
  const refused = (why: string, edit: (wire: Record<string, any>) => void, name: Fixture = 'not-ready') =>
    assert.throws(() => read(edited(name, edit)), TypeError, why);
  refused('an empty list', (w) => (w.implied_not_written = []));
  refused('no names', (w) => (w.implied_not_written = [{ ...left, names: [] }]));
  refused('a blank name', (w) => (w.implied_not_written = [{ ...left, names: [' '] }]));
  refused('a place it did not read', (w) => (w.implied_not_written = [{ ...left, contribution_id: 'c9' }]));
  refused('an unknown field', (w) => (w.implied_not_written = [{ ...left, says: 'x' }]));
  refused('a ready marking lane', (w) => (w.implied_not_written = [left]), 'signed-off');
});
