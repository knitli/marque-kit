// SPDX-FileCopyrightText: 2026 Knitli Inc.
// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { pageBannerEvaluationBasis, readPageBannerProposal } from '../src/native-proposal.ts';
import { answersFor, parseNativeMarkingFindingsJson, parseNativePageBannerJson } from '../src/native-wire.ts';

type Fixture = 'orcon' | 'orcon-answered' | 'portions';
const raw = (name: Fixture): string =>
  readFileSync(new URL(`./fixtures/native-marking-findings-v1-${name}.fixture`, import.meta.url), 'utf8');
const read = (text: string) => parseNativeMarkingFindingsJson(text, 65_536);
const edited = (name: Fixture, edit: (wire: Record<string, any>) => void): string => {
  const wire = JSON.parse(raw(name));
  edit(wire);
  return JSON.stringify(wire);
};
const bannerText = readFileSync(
  new URL('./fixtures/native-page-banner-v2-orcon-answered.fixture', import.meta.url),
  'utf8',
);

void test('an extra banner control asks the banner and each portion, and one answer settles them', () => {
  const asked = read(raw('orcon'));
  assert.equal(asked.binding.contribution_id, 'portion-2');
  assert.deepEqual(asked.lanes, { banner: 'complete', portion: 'complete' });
  const banner = asked.items.find((f) => f.template === 'controls_not_on_page')!;
  assert.equal(banner.lane, 'banner');
  assert.deepEqual(banner.asks?.items, [{ kind: 'control', value: 'ORCON' }]);
  assert.equal(banner.asks?.answer, 'drops');
  const portions = asked.items.filter((f) => f.template === 'portion_may_hold_controls');
  assert.equal(portions.length, 2);
  const first = portions[0]!;
  assert.deepEqual(first.attention, { outcome: 'needs_fact', needs_person: 'required', blocks: 'finalize' });
  assert.deepEqual(first.anchor.span, { start: '22', end: '29' });
  assert.match(first.says.text, /^This page's banner carries ORCON, but no portion on the page does\./);
  assert.deepEqual(answersFor(first), [
    { item: { kind: 'control', value: 'ORCON' }, answer: 'holds', scope_id: first.anchor.scope_id },
  ]);

  const answered = read(raw('orcon-answered'));
  assert.deepEqual(answered.answers, answersFor(first));
  assert.deepEqual(
    answered.items.map((f) => f.template),
    ['portion_holds_controls'],
  );
  assert.equal(answered.items[0]!.asks, null);
  assert.throws(() => answersFor(answered.items[0]!), /asks nothing/);
});

void test('the page banner v2 follows the answer and names it in its supports', () => {
  const banner = parseNativePageBannerJson(bannerText, 65_536);
  assert.equal(banner.schema, 'knitli.native-page-banner.v2');
  assert.equal(banner.proposed.outcome, 'generated');
  if (banner.proposed.outcome !== 'generated') return;
  assert.equal(banner.proposed.text, 'SECRET//ORCON/NOFORN');
  assert.ok(banner.proposed.supports.some((s) => s.kind === 'hold_answer' && s.index === '0'));
  assert.deepEqual(banner.answers, read(raw('orcon-answered')).answers);
  const noAnswers = JSON.parse(bannerText);
  noAnswers.answers = [];
  assert.throws(() => parseNativePageBannerJson(JSON.stringify(noAnswers), 65_536), /names no answer/);
  const asV1 = JSON.parse(bannerText);
  asV1.schema = 'knitli.native-page-banner.v1';
  assert.throws(() => parseNativePageBannerJson(JSON.stringify(asV1), 65_536), /keys/);
  delete asV1.answers;
  assert.throws(() => parseNativePageBannerJson(JSON.stringify(asV1), 65_536), /names no answer/);
});

void test('a banner built on an answer is stale once the answer changes or is withdrawn', () => {
  const banner = parseNativePageBannerJson(bannerText, 65_536);
  const current = pageBannerEvaluationBasis(banner)!;
  assert.ok(current.questionRevisions.hold_answers);
  assert.equal(readPageBannerProposal(banner, current, [])?.text, 'SECRET//ORCON/NOFORN');
  const withdrawn = JSON.parse(bannerText);
  withdrawn.answers = [];
  withdrawn.proposed.supports = withdrawn.proposed.supports.filter((s: { kind: string }) => s.kind !== 'hold_answer');
  const afterWithdrawal = pageBannerEvaluationBasis(parseNativePageBannerJson(JSON.stringify(withdrawn), 65_536));
  assert.deepEqual(afterWithdrawal?.questionRevisions, {});
  assert.equal(readPageBannerProposal(banner, afterWithdrawal, []), null, 'a withdrawn answer is stale');
  const changed = JSON.parse(bannerText);
  changed.answers[0].answer = 'drops';
  const afterChange = pageBannerEvaluationBasis(parseNativePageBannerJson(JSON.stringify(changed), 65_536));
  assert.equal(readPageBannerProposal(banner, afterChange, []), null, 'a changed answer is stale');
});

void test('the banner row records that no portion holds the item', () => {
  const banner = read(raw('orcon')).items.find((f) => f.template === 'controls_not_on_page')!;
  assert.match(banner.says.text, /Does a portion on this page hold ORCON information\?/);
  assert.deepEqual(answersFor(banner), [
    { item: { kind: 'control', value: 'ORCON' }, answer: 'drops', scope_id: banner.anchor.scope_id },
  ]);
});

void test('portion findings ride the same wire in source order and quote no source text', () => {
  const view = read(raw('portions'));
  const level = view.items.find((f) => f.template === 'portion_level_form')!;
  assert.equal(level.lane, 'portion');
  assert.equal(level.facts.short, 'S');
  assert.equal(level.says.text, 'This is how a banner line writes this classification. A portion mark writes it `S`.');
  assert.ok(view.items.some((f) => f.template === 'out_of_order'));
  assert.ok(!raw('portions').includes('(SECRET//NF)'));
});

void test('the reader refuses findings that disagree with themselves', () => {
  const refused: [string, (wire: Record<string, any>) => void, RegExp][] = [
    ['an unknown template', (w) => (w.items[0].template = 'made_up'), /template/],
    ['a banner template in the portion lane', (w) => (w.items[0].lane = 'portion'), /lane/],
    ['a question on the other side', (w) => (w.items[0].asks.answer = 'holds'), /asks/],
    ['a question at another scope', (w) => (w.items[0].asks.scope_id = '99'), /asks/],
    ['a question with its asks removed', (w) => (w.items[0].asks = null), /no asks/],
    ['rows out of order', (w) => w.items.reverse(), /source order/],
    ['a span that ends before it starts', (w) => (w.items[0].anchor.span = { start: '9', end: '1' }), /order/],
    ['an empty binding value', (w) => (w.binding.viewer_id = ' '), /binding/],
    ['an extra key', (w) => (w.items[0].extra = true), /keys/],
    ['an unknown lane state', (w) => (w.lanes.portion = 'not_carried'), /lanes/],
  ];
  for (const [what, edit, error] of refused) assert.throws(() => read(edited('orcon', edit)), error, what);
});
