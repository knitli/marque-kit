// SPDX-FileCopyrightText: 2026 Knitli Inc.
// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyEdits, review, type EngineCalls, type EngineSettings, type TextEdit } from '../src/engine.ts';
import { parseNativeCheckJson, type NativeCheck, type NativeProposals } from '../src/native-wire.ts';
import { ReviewSession } from '../src/session.ts';
import { docView, effectiveReady, empty, newActRequestId, snapshot, writeToken } from '../src/state.ts';
import type { ActValue, FindingView } from '../src/types.ts';
import { tape } from './engine-tape.ts';

const CAB = 'Classified By: J. Doe, Analyst\nDerived From: Example Guide, dated 20200101\nDeclassify On: 20450101';
const PAGE = `SECRET//NOFORN\n\n(S//NF) One.\n\n(S//NF/REL TO USA, GBR) Two.\n\n${CAB}\n\nSECRET//NOFORN\n`;
const FIXED = PAGE.replace('(S//NF/REL TO USA, GBR)', '(S//NF)');
const NEWER = FIXED.replace('One.', 'One, and a good deal more.');
const ORCON = `SECRET//ORCON/NOFORN\n\n(S//NF) One.\n\n(C//NF) Two.\n\n${CAB}\n\nSECRET//ORCON/NOFORN\n`;

type Call = keyof EngineCalls;
/** Changes one reply before the kit reads it. `asked` counts that call from 1. */
type Meddle = (call: Call, reply: string, asked: number, earlier: string[]) => string;

async function open(name: string, text: string, { settings, meddle }: { settings?: EngineSettings; meddle?: Meddle }) {
  const said = await tape(name);
  const h = {
    text,
    writes: [] as TextEdit[][],
    /** Runs as the engine is asked, and says which settings it was asked under. */
    during: null as (() => void) | null,
    under: [] as unknown[],
    shown: [] as string[],
    error: '',
    /** What the host puts in, of what it was given. */
    take: (edits: TextEdit[]) => edits,
  };
  const seen: Record<Call, string[]> = { check: [], proposals: [] };
  const call = (which: Call) => (t: string, request: string) => {
    const reply = said[which](t, request) as string;
    seen[which].push(reply);
    if (which === 'check') {
      h.under.push(JSON.parse(request).settings);
      const now = h.during;
      h.during = null;
      now?.();
    }
    return meddle?.(which, reply, seen[which].length, seen[which]) ?? reply;
  };
  const session = new ReviewSession({
    calls: { check: call('check'), proposals: call('proposals') },
    document: { chain_id: 'review', source_id: 'memo', contribution_id: 'body', viewer_id: 'author' },
    ...(settings ? { settings } : {}),
    read: () => h.text,
    write(edits, reviewed) {
      h.writes.push(edits);
      const did = applyEdits(reviewed.text, h.take(edits));
      h.text = did.text;
      return did.written;
    },
    show(engine, _, error) {
      h.shown.push(String(engine));
      h.error = error ? (error as Error).message : '';
    },
  });
  const view = () => docView(session.review!.doc, { ...session.state, linted: session.review!.linted });
  const act = (id: string, value: ActValue): string => {
    const f = [...view().findings, ...view().document.artifacts].find((x) => x.id === id)!;
    session.append({ requestId: newActRequestId(), id, act: 'answered', value, about: snapshot(f) });
    return writeToken(session.state.log.at(-1)!);
  };
  const ready = (requiredWrites: string[] = []) => {
    const { currentBasis, confirmedWrites } = session.review!;
    return effectiveReady(view(), { currentBasis: currentBasis ?? undefined, confirmedWrites, requiredWrites });
  };
  await session.check();
  return { h, session, view, act, ready };
}

const madeFor = (what: string) => `Marque's reply was made for ${what}, so it is not shown. Check the document again.`;
const VERSION = madeFor('another version of the document');
const SETTINGS = madeFor('other settings');
const ANSWERS = madeFor('other answers');

void test('corrections made for older text are never offered, and nothing is written', async () => {
  const { h, session, act } = await open('stale-text', PAGE, {
    meddle: (call, reply, asked, all) => (call === 'proposals' && asked === 2 ? all[0]! : reply),
  });
  const shown = session.review!;
  h.text = NEWER;
  await session.check();
  assert.equal(h.error, VERSION);
  assert.equal(session.review, shown);
  // The old card is still in hand: applying it writes nothing until the engine has read this text.
  act(shown.sure[0]!, { apply: true });
  await session.check();
  assert.equal(h.text, NEWER);
  assert.deepEqual(h.writes, []);
});

void test('corrections that ran out are mentioned only when there is something to correct', async () => {
  const ranOut =
    (from: number): Meddle =>
    (call, reply, asked) =>
      call === 'proposals' && asked >= from
        ? JSON.stringify({
            ...JSON.parse(reply),
            withheld: 'processing_limit',
            repairs: [],
            portions: [],
            banners: [],
            authority: [],
            banner_edges: [],
          })
        : reply;
  const told = (findings: FindingView[]) => findings.filter((f) => f.id === 'document-corrections-withheld').length;
  const wrong = await open('take-back', PAGE, { meddle: ranOut(1) });
  assert.equal(wrong.h.error, '');
  assert.equal(told(wrong.view().findings), 1);
  const right = await open('take-back', PAGE, { meddle: ranOut(2) });
  right.act(right.session.review!.sure[0]!, { apply: true });
  await right.session.check();
  assert.equal(right.h.error, '');
  assert.equal(right.h.text, FIXED);
  assert.equal(told(right.view().findings), 0);
  // Nothing is wrong, but a marking leaves something out, so a correction is owed.
  const implied = await open('take-back', PAGE, {
    meddle(call, reply, asked, all) {
      if (call !== 'check' || asked < 2) return ranOut(2)(call, reply, asked, all);
      const o = JSON.parse(reply);
      Object.assign(o.readiness, {
        status: 'not_ready',
        marking_findings: 'not_ready',
        implied_not_written: [{ contribution_id: 'body', start: '16', end: '23', names: ['RELIDO'] }],
      });
      return JSON.stringify(o);
    },
  });
  implied.act(implied.session.review!.sure[0]!, { apply: true });
  await implied.session.check();
  assert.equal(implied.h.error, '');
  assert.equal(told(implied.view().findings), 1);
});

type Offered = { -readonly [K in keyof NativeProposals]: NativeProposals[K] };
const meddled: [string, string, (o: Offered) => void][] = [
  ['another text under the same revision', VERSION, (o) => void (o.portions[0]!.span = { start: '17', end: '24' })],
  [
    'a line past the end of the text',
    VERSION,
    (o) => void (o.banners[0]!.lines[0]!.span = { start: '0', end: '99999' }),
  ],
  [
    'corrections that nothing beside them speaks for',
    VERSION,
    (o) => {
      Object.assign(o, { portions: [], banners: [] });
      o.authority = [{ span: { start: '61', end: '91' }, change: 'sure', becomes: 'Classified By: J. Doe' }];
    },
  ],
  ['another reader', VERSION, (o) => void (o.portions[0]!.marking.binding.viewer_id = 'someone else')],
  [
    'another document',
    VERSION,
    (o) => {
      const { binding, basis } = o.banners[0]!.banner;
      binding.source_id = basis.source_revisions[0]!.source_id = basis.declarations[0]!.source_id = 'other';
    },
  ],
  ['other settings', SETTINGS, (o) => void (o.portions[0]!.marking.basis.policy.icd710_default = false)],
];
for (const [what, message, change] of meddled)
  void test(`corrections for ${what} are refused`, async () => {
    const { h, session } = await open('stale-text', PAGE, {
      meddle(call, reply) {
        if (call === 'check') return reply;
        const o = JSON.parse(reply) as Offered;
        change(o);
        return JSON.stringify(o);
      },
    });
    assert.equal(h.error, message);
    assert.equal(session.review, null);
  });

const verdicts: [string, string, (c: NativeCheck) => void][] = [
  ['another reader', VERSION, (c) => void (c.findings.binding.viewer_id = 'someone else')],
  [
    'an older revision',
    VERSION,
    ({ readiness: { basis } }) => {
      basis!.source_revisions[0]!.revision_id = basis!.declarations[0]!.revision_id = '0';
    },
  ],
  ['another ICD 710 setting', SETTINGS, (c) => void (c.readiness.basis!.policy.icd710_default = false)],
  ['an archive', SETTINGS, (c) => void (c.readiness.basis!.policy.archival = true)],
  ['an unattended check', SETTINGS, (c) => void (c.findings.mode = 'sentry')],
  ['another banner style', SETTINGS, (c) => void (c.readiness.basis!.policy.banner_basis = 'document')],
];
for (const [what, message, change] of verdicts)
  void test(`a verdict for ${what} is refused`, async () => {
    const { h } = await open('stale-text', PAGE, {
      meddle(call, reply) {
        if (call === 'proposals') return reply;
        const c = JSON.parse(reply) as NativeCheck;
        change(c);
        return JSON.stringify(c);
      },
    });
    assert.equal(h.error, message);
  });

/** The person says that the second paragraph holds ORCON. The third time the engine is asked, the answer is sent. */
async function orcon(meddle?: Meddle) {
  const s = await open('stale-answers', ORCON, meddle ? { meddle } : {});
  const f = s.view().findings.find((x) => x.rule.predicate === 'controls_not_on_page') as FindingView;
  const options = f.asks!.options as NonNullable<ActValue['reading']>[];
  const index = options.findIndex((o) => o.reading.includes('(C//NF)'));
  s.act(f.id, { reading: options[index]!, index });
  await s.session.check();
  return s;
}

void test('an answer the engine took is in the review', async () => {
  const { h, session, ready } = await orcon();
  assert.equal(h.error, '');
  assert.ok(session.review!.sure.flatMap((id) => session.review!.edits[id]!).some((e) => e.text === '(C//OC/NF)'));
  assert.equal(ready(), false);
});

const both = (c: NativeCheck, change: (answers: NativeCheck['findings']['answers']) => void): void => {
  change(c.findings.answers);
  change(c.readiness.basis!.answers);
};
const checks: [string, (c: NativeCheck) => void][] = [
  ['dropped', (c) => both(c, (a) => void a.splice(0))],
  ['dropped from the verdict only', (c) => void c.readiness.basis!.answers.splice(0)],
  ['given for the paragraph beside it', (c) => both(c, (a) => void (a[0]!.scope_id = '0'))],
  ['about another control', (c) => both(c, (a) => void (a[0]!.item.value = 'IMCON'))],
  ['the other way round', (c) => both(c, (a) => void (a[0]!.answer = 'drops'))],
  ['joined by one nobody gave', (c) => both(c, (a) => void a.push({ ...a[0]!, scope_id: '0' }))],
];
for (const [what, change] of checks)
  void test(`a verdict with an answer ${what} is refused`, async () => {
    const { h } = await orcon((call, reply, asked) => {
      if (call === 'proposals' || asked < 3) return reply;
      const c = JSON.parse(reply) as NativeCheck;
      assert.equal(c.findings.answers.length, 1);
      change(c);
      return JSON.stringify(c);
    });
    assert.equal(h.error, ANSWERS);
  });

for (const old of [['check'], ['proposals'], ['check', 'proposals']])
  void test(`the replies from before an answer are refused: ${old.join(' and ')}`, async () => {
    const { h, session } = await orcon((call, reply, asked, all) =>
      asked === 3 && old.includes(call) ? all[0]! : reply,
    );
    assert.equal(h.error, ANSWERS);
    assert.equal(h.shown.at(-1), 'failed');
    assert.equal(session.review!.confirmedWrites.length, 0);
  });

const TK = `SECRET//TK//FGI GBR//NOFORN\n\n(//GBR S//TK) One.\n\n${CAB}\n\nSECRET//TK//FGI GBR//NOFORN\n`;
for (const old of ['check', 'proposals'])
  void test(`an answer about U.S. information is not lost to an older reply: ${old}`, async () => {
    const { h, view, act, session } = await open('us-answer', TK, {
      meddle: (call, reply, asked, all) => (asked === 3 && call === old ? all[0]! : reply),
    });
    const f = view().findings.find((x) => x.asks?.kind === 'us_information')!;
    const options = f.asks!.options as NonNullable<ActValue['reading']>[];
    const index = options.findIndex((o) => (o.asserts as { says: string }).says === 'absent');
    act(f.id, { reading: options[index]!, index });
    await session.check();
    assert.equal(h.error, ANSWERS);
  });

void test('a correction is confirmed only while its text stands', async () => {
  const { h, session, view, act, ready } = await open('stands', PAGE, {});
  const id = session.review!.sure[0]!;
  const token = act(id, { apply: true });
  await session.check();
  assert.equal(h.text, FIXED);
  assert.equal(ready([token]), true);

  // An edit elsewhere leaves it be.
  h.text = NEWER;
  await session.check();
  assert.equal(ready([token]), true);

  // The marking it wrote is changed. The document is sound as it now reads, but it no longer has that correction.
  h.text = NEWER.replace('(S//NF) Two.', '(C//NF) Two.');
  await session.check();
  assert.equal(ready(), true);
  assert.equal(ready([token]), false);
  assert.deepEqual(view().document.undone, [token]);

  // The same letters typed by hand are not that write either, now or later.
  h.text = NEWER;
  await session.check();
  assert.equal(ready([token]), false);
  await session.check();
  assert.equal(ready([token]), false);
});

const BARE = PAGE.replaceAll('SECRET//NOFORN\n', '').replace('(S//NF/REL TO USA, GBR)', '(S//NF)').trim() + '\n';
void test('a banner Marque wrote and the person then rewrote holds nothing up', async () => {
  const { h, session, view, act, ready } = await open('banner-rewritten', BARE, {});
  const id = session.review!.doc.document.artifacts.find((a) => a.kind === 'front_marking')!.id;
  const token = act(id, { apply: true });
  await session.check();
  assert.equal(ready([token]), true);
  h.text = h.text.replaceAll('SECRET//NOFORN', 'SECRET//NF').replaceAll('SECRET//NF', 'SECRET//NOFORN ');
  await session.check();
  assert.deepEqual(view().document.awaitingWrites, []);
  assert.equal(ready([token]), false);
  await session.check();
  assert.deepEqual(view().document.awaitingWrites, []);
});

void test('a correction the host put in only in part is not confirmed', async () => {
  const { h, session, act, ready } = await open('banner-in-part', BARE, {});
  h.take = (edits) => edits.slice(0, 1);
  const id = session.review!.doc.document.artifacts.find((a) => a.kind === 'front_marking')!.id;
  const token = act(id, { apply: true });
  await session.check();
  assert.equal(h.writes[0]!.length, 2);
  assert.equal(ready([token]), false);
  assert.ok(!session.review!.done.some((d) => d.token === token));
});

const LIMITS: EngineSettings = { system: { highest_level: 'SECRET' } };

void test('a review made under settings that changed meanwhile is made again before it is shown', async () => {
  const { h, session } = await open('settings', FIXED, {});
  h.under = [];
  h.shown = [];
  const was = session.review!.currentBasis!;
  h.during = () => void (session.settings = LIMITS);
  await session.check();
  assert.deepEqual(h.under, [undefined, LIMITS]);
  assert.deepEqual(h.shown, ['ok']);
  // Even a setting the verdict doesn't repeat gives it a new revision, so the old one can't stand for it.
  assert.notDeepEqual(session.review!.currentBasis!.sourceRevisions, was.sourceRevisions);
});

for (const [how, change] of [
  ['replaced', (s: ReviewSession) => void (s.settings = { ...LIMITS })],
  ['changed in place', (s: ReviewSession) => void (s.settings!.system = LIMITS.system)],
] as const)
  void test(`nothing is written under settings ${how} until the document is checked under them`, async () => {
    const { h, session, act } = await open('settings', PAGE, { settings: { icd710: true } });
    act(session.review!.sure[0]!, { apply: true });
    change(session);
    h.under = [];
    let before = -1;
    h.take = (edits) => ((before = h.under.length), edits);
    await session.check();
    assert.equal(before, 1);
    assert.ok(h.under.every((s) => 'system' in (s as object)));
    assert.equal(h.text, FIXED);
  });

void test('a correction agreed to under other settings is shown again when they change what it means', async () => {
  const { h, session, act } = await open('settings', PAGE, { settings: { icd710: true } });
  act(session.review!.sure[0]!, { apply: true });
  // Nothing marked NOFORN belongs on a system that a British reader uses.
  session.settings = { system: { release_to: ['GBR'] } };
  await session.check();
  assert.deepEqual(h.writes, []);
  assert.equal(h.text, PAGE);
});

void test('one review is made under one set of settings, however many times it asks', async () => {
  const { h, session, view, act } = await open('settings-orcon', ORCON, { settings: { icd710: true } });
  const f = view().findings.find((x) => x.rule.predicate === 'controls_not_on_page')!;
  const options = f.asks!.options as NonNullable<ActValue['reading']>[];
  act(f.id, { reading: options[0]!, index: 0 });
  h.under = [];
  h.during = () => void (session.settings!.icd710 = false);
  await session.check();
  assert.deepEqual(h.under, [{ icd710: true }, { icd710: true }, ...h.under.slice(2).map(() => ({ icd710: false }))]);
  assert.ok(h.under.length > 2);
});

// The host calls `review()` itself and keeps one revision while it changes a setting that no reply repeats.
const once = {
  text: PAGE,
  document: { chain_id: 'review', source_id: 'memo', revision_id: '1', contribution_id: 'body', viewer_id: 'author' },
  state: empty(),
};
for (const old of [['check'], ['proposals'], ['check', 'proposals']])
  void test(`replies to an earlier request with nothing else to tell them apart are refused: ${old.join(' and ')}`, async () => {
    const said = await tape('same-revision');
    const names: string[] = [];
    const kept: Partial<Record<Call, string>> = {};
    const call = (which: Call) => (t: string, request: string) => {
      names.push(JSON.parse(request).ask);
      const reply = said[which](t, request) as string;
      const first = kept[which];
      kept[which] ??= reply;
      return first && old.includes(which) ? first : reply;
    };
    const calls: EngineCalls = { check: call('check'), proposals: call('proposals') };
    await review(calls, once);
    await assert.rejects(review(calls, { ...once, settings: { system: { release_to: ['GBR'] } } }), {
      message: madeFor('another check'),
    });
    assert.deepEqual([names.length, new Set(names).size], [4, 2], 'one name for each request, shared by its two calls');
  });

void test('a reply that names no request is refused, and so is a name that is not one', async () => {
  const { h } = await open('stale-text', PAGE, { meddle: (_, reply) => reply.replace(/,"ask":"[^"]*"}$/, '}') });
  assert.equal(h.error, madeFor('another check'));
  const said = await tape('same-revision');
  const reply = (await said.check(PAGE, JSON.stringify({ ask: 'x', document: once.document }))) as string;
  assert.equal(parseNativeCheckJson(reply, 1 << 20).ask, 'x');
  for (const ask of ['""', '"a b"', '7', 'null', `"${'x'.repeat(65)}"`])
    assert.throws(() => parseNativeCheckJson(reply.replace('"ask":"x"', `"ask":${ask}`), 1 << 20), TypeError, ask);
});
