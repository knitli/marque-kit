// SPDX-FileCopyrightText: 2026 Knitli Inc.
// SPDX-License-Identifier: AGPL-3.0-only

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { followed } from '../src/engine.ts';
import { Session, tape } from './engine-tape.ts';

const CAB = 'Classified By: J. Doe, Analyst\nDerived From: Example Guide, dated 20200101\nDeclassify On: 20450101';
const page = (banner: string, ...paragraphs: string[]): string =>
  [banner, ...paragraphs, CAB, banner].join('\n\n') + '\n';
const TWO = page('SECRET//NOFORN', '(S//NF) One.', '(S//NF/REL TO USA, GBR) Two.');

void test('the other marking the author wrote is offered, before and after the correction goes in', async () => {
  const s = await Session.open(await tape('at-the-cursor'), TWO);
  const [id] = s.review.sure;
  const f = s.doc.findings.find((x) => x.id === id)!;
  assert.equal(f.outcome.kind, 'generated');
  const readings = f.outcome.kind === 'generated' ? f.outcome.readings : [];
  assert.deepEqual(readings, [{ reading: 'Use this instead', result: { text: '(S//REL TO USA, GBR)' } }]);
  s.act(f.id, { apply: true });
  await s.write();
  assert.match(s.text, /\(S\/\/NF\) Two/);
  s.act(f.id, { reading: readings![0]!, index: 0 }, 'changed');
  await s.write();
  assert.match(s.text, /\(S\/\/REL TO USA, GBR\) Two/);
  assert.match(s.text, /\(S\/\/NF\) One/);
});

void test('a list that ends in a comma asks for the country, and the code goes after the comma', async () => {
  const start = page('SECRET//REL TO USA, GBR', '(S//REL TO USA, GBR) One.', '(S//REL TO USA, ) Two.');
  const s = await Session.open(await tape('at-the-cursor'), start);
  const f = s.doc.findings.find((x) => x.asks?.field?.format === 'country')!;
  assert.equal(f.asks!.text, 'Which country is missing?');
  s.act(f.id, { free: 'gbr' });
  await s.write();
  assert.match(s.text, /\(S\/\/REL TO USA, GBR\) Two/);
  assert.equal(
    s.doc.findings.some((x) => x.asks?.field?.format === 'country'),
    false,
  );
});

void test('a whole marking typed as the answer is written as it stands', async () => {
  const start = page('SECRET//NOFORN', '(S//NF) One.', '(S//REL TO USA, ) Two.');
  const s = await Session.open(await tape('at-the-cursor'), start);
  const f = s.doc.findings.find((x) => x.asks?.field?.format === 'country')!;
  s.act(f.id, { free: '(S//NF)' });
  await s.write();
  assert.match(s.text, /\(S\/\/NF\) Two/);
});

void test('a country answer that is not a code writes nothing', async () => {
  const start = page('SECRET//NOFORN', '(S//NF) One.', '(S//REL TO USA, ) Two.');
  for (const free of ['UK', 'GBR,', 'SECRET', 'the British']) {
    const s = await Session.open(await tape('at-the-cursor'), start);
    s.act(s.doc.findings.find((x) => x.asks?.field?.format === 'country')!.id, { free });
    await s.write();
    assert.match(s.text, /\(S\/\/REL TO USA, \) Two/, free);
  }
});

void test('the review lists every marking it read, in order', async () => {
  const s = await Session.open(await tape('at-the-cursor'), TWO);
  const { markings, text } = s.review;
  assert.deepEqual(
    markings.map((m) => text.slice(m.start, m.end)).filter((t) => t.startsWith('(')),
    ['(S//NF)', '(S//NF/REL TO USA, GBR)'],
  );
});

void test('a marking is followed through typing elsewhere, and lost when it changes', () => {
  const span = { start: 5, end: 12 };
  assert.deepEqual(followed('One. (S//NF) Two.', 'More. (S//NF) Two.')(span), { start: 6, end: 13 });
  assert.equal(followed('One. (S//NF) Two.', 'One. (S//N) Two.')(span), null);
});
