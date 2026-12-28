// SPDX-FileCopyrightText: 2026 Knitli Inc.
// SPDX-License-Identifier: AGPL-3.0-only

import { readFileSync } from 'node:fs';
import { afterEach, expect, test, vi } from 'vite-plus/test';
import type { MountedLive } from '@knitli/marque-kit/live';
import { tape } from '../../../../packages/core/test/engine-tape.ts';
import { mountLive } from '../../src/live.ts';
import { FakeWord, type FakeSection } from '../fake-word.ts';

const CAB = [
  'Classified By: J. Doe, Analyst',
  'Derived From: Example Guide, dated 20200101',
  'Declassify On: 20450101',
];
const page = (banner: string, ...paragraphs: string[]): FakeSection => ({
  header: [banner],
  body: [...paragraphs, ...CAB],
  footer: [banner],
});
const TWO = page('SECRET//NOFORN', '(S//NF) One.', '(S//NF/REL TO USA, GBR) Two.');
const PAUSE = 450;

let up: MountedLive | null = null;
afterEach(async () => {
  up?.destroy();
  up = null;
  await rest(20);
  document.body.replaceChildren();
});
const rest = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

async function open(section: FakeSection, set: Partial<FakeWord> = {}) {
  const word = Object.assign(new FakeWord([section]), set);
  word.install(globalThis as unknown as Record<string, unknown>);
  const root = document.body.appendChild(document.createElement('div'));
  const live = mountLive(root, await tape('word-live'), () => Promise.resolve());
  up = live;
  const quiet = async (): Promise<void> => {
    await rest(30);
    await live.review.session.check();
    await live.review.session.check();
    await rest(30);
    expect(live.review.pane.host.engine).toBe('ok');
  };
  await quiet();
  return { word, live, quiet, root };
}

test('a sure correction goes into Word by itself, and its underline offers what was there', async () => {
  const { word } = await open(TWO);
  expect(word.text('body')[1]).toBe('(S//NF) Two.');
  expect(word.underlined()).toEqual([['Green', '(S//NF)', ['(S//REL TO USA, GBR)', '(S//NF/REL TO USA, GBR)']]]);
});

test('picking what was there in Word’s pop-up puts it back, and it stays back', async () => {
  const { word, quiet } = await open(TWO);
  word.choose('(S//NF/REL TO USA, GBR)');
  await quiet();
  expect(word.text('body')[1]).toBe('(S//NF/REL TO USA, GBR) Two.');
  expect(word.underlined()).toEqual([['Blue', '(S//NF/REL TO USA, GBR)', ['(S//NF)', '(S//REL TO USA, GBR)']]]);
  word.choose('(S//REL TO USA, GBR)');
  await quiet();
  expect(word.text('body')[1]).toBe('(S//REL TO USA, GBR) Two.');
});

test('dismissing the pop-up changes nothing', async () => {
  const { word, quiet } = await open(TWO);
  word.choose('(S//NF/REL TO USA, GBR)', 'Reject');
  await quiet();
  expect(word.text('body')[1]).toBe('(S//NF) Two.');
});

test('a marking still being typed is lavender and left alone, then corrected when it is closed', async () => {
  const { word, quiet } = await open(page('SECRET//NOFORN', '(S//NF) One.', ''));
  word.move(1);
  word.type('(S//NF/REL TO USA, GBR');
  await rest(PAUSE);
  await quiet();
  expect(word.text('body')[1]).toBe('(S//NF/REL TO USA, GBR');
  expect(word.underlined()).toEqual([['Lavender', '(S//NF/REL TO USA, GBR', []]]);
  word.type(') Two.');
  await rest(PAUSE);
  await quiet();
  expect(word.text('body')[1]).toBe('(S//NF) Two.');
});

test('a list with no country after its comma needs the person, and they type it in the text', async () => {
  const { word, quiet } = await open(
    page('SECRET//REL TO USA, GBR', '(S//REL TO USA, GBR) One.', '(S//REL TO USA, ) Two.'),
  );
  expect(word.underlined()).toContainEqual(['Berry', '(S//REL TO USA, )', []]);
  const portion = [...word.annotations.values()].find((a) => a.on.text.startsWith('(S'));
  expect(portion?.critique.popupOptions).toMatchObject({
    titleResourceId: 'Marque.Popup.needs_you',
    subtitleResourceId: 'Marque.Popup.fix_in_text',
  });
  word.move(1, '(S//REL TO USA, '.length);
  word.type('GBR');
  await rest(PAUSE);
  word.move(0);
  await rest(PAUSE);
  await quiet();
  expect(word.underlined()).toEqual([]);
});

test('nothing is corrected while the cursor is somewhere Marque can’t follow, and it is once it is back', async () => {
  const { word, quiet } = await open(page('SECRET//NOFORN', '(S//NF) One.', ''));
  word.sections[0]!.body[1]!.text = '(S//NF/REL TO USA, GBR) Two.';
  word.move(-1);
  await rest(PAUSE);
  await quiet();
  expect(word.text('body')[1]).toBe('(S//NF/REL TO USA, GBR) Two.');
  word.move(0);
  await rest(PAUSE);
  await quiet();
  expect(word.text('body')[1]).toBe('(S//NF) Two.');
});

test('with Track Changes on nothing is corrected by itself, and the pane says why', async () => {
  const { word, root } = await open(TWO, { trackingMode: 'TrackAll' });
  expect(word.writes).toBe(0);
  expect(root.textContent).toContain('it corrects nothing by itself');
  expect(word.underlined().map(([color]) => color)).toEqual(['Blue']);
});

test('a Word without pop-ups gets the corrections and no underline, since only its color could say what it means', async () => {
  const { word } = await open(TWO, { versions: 7 });
  expect(word.text('body')[1]).toBe('(S//NF) Two.');
  expect(word.underlined()).toEqual([]);
});

test('opened with the cursor where Marque can’t follow, it corrects nothing until the cursor is back', async () => {
  const { word, quiet } = await open(TWO, { cursor: -1 });
  expect(word.text('body')[1]).toBe('(S//NF/REL TO USA, GBR) Two.');
  word.move(0);
  await rest(PAUSE);
  await quiet();
  expect(word.text('body')[1]).toBe('(S//NF) Two.');
});

test('opened with the cursor inside a marking, it leaves that marking alone until the cursor moves away', async () => {
  const { word, quiet } = await open(TWO, { cursor: 1, into: 8 });
  expect(word.text('body')[1]).toBe('(S//NF/REL TO USA, GBR) Two.');
  expect(word.underlined()).toEqual([['Lavender', '(S//NF/REL TO USA, GBR)', []]]);
  word.move(0);
  await rest(PAUSE);
  await quiet();
  expect(word.text('body')[1]).toBe('(S//NF) Two.');
});

test('a copy of a paragraph put above it gets its own underline, and each one acts on its own paragraph', async () => {
  const { word, quiet } = await open(TWO, { trackingMode: 'TrackAll' });
  const [, two] = word.sections[0]!.body;
  const copy = { text: two!.text };
  word.sections[0]!.body.splice(1, 0, copy);
  await quiet();
  expect([...word.annotations.values()].map((a) => a.on)).toEqual(expect.arrayContaining([copy, two]));
  expect(new Set([...word.annotations.values()].map((a) => a.on)).size).toBe(2);
  const [id] = [...word.annotations].find(([, a]) => a.on === two)!;
  word.choose('(S//NF)', 'Accept', id);
  await quiet();
  expect(word.text('body').slice(1, 3)).toEqual(['(S//NF/REL TO USA, GBR) Two.', '(S//NF) Two.']);
});

test('closing the pane takes the underlines out', async () => {
  const { word, live } = await open(TWO);
  expect(word.annotations.size).toBe(1);
  live.destroy();
  await vi.waitFor(() => expect(word.annotations.size).toBe(0));
});

test('every text a pop-up names is in the manifest, within Office’s limits', () => {
  const manifest = readFileSync('manifest.xml', 'utf8');
  const texts = new Map(
    [...manifest.matchAll(/<bt:String id="([^"]+)" DefaultValue="([^"]+)"/g)].map((m) => [m[1]!, m[2]!]),
  );
  for (const kind of ['needs_you', 'missing', 'can_change', 'changed', 'unsure', 'unfinished']) {
    expect(texts.get(`Marque.Popup.${kind}`)?.length).toBeLessThanOrEqual(125);
    expect(texts.get(`Marque.Popup.${kind}.says`)?.length).toBeLessThanOrEqual(250);
  }
  for (const id of ['more', 'fix_in_text']) expect(texts.has(`Marque.Popup.${id}`)).toBe(true);
  for (const id of texts.keys()) expect(id.length).toBeLessThanOrEqual(32);
});
