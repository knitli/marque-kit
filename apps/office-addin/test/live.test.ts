// SPDX-FileCopyrightText: 2026 Knitli Inc.
// SPDX-License-Identifier: AGPL-3.0-only

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { ReviewSession } from '@knitli/marque-kit-core/session';
import { newActRequestId } from '@knitli/marque-kit-core/state';
import type { ActValue } from '@knitli/marque-kit-core/types';
import { tape } from '../../../packages/core/test/engine-tape.ts';
import { find, made, plan, textOf, type Part } from '../src/document.ts';
import { readWord, writeWord } from '../src/word-host.ts';
import { FakeWord, type FakeSection } from './fake-word.ts';

const CAB = [
  'Classified By: J. Doe, Analyst',
  'Derived From: Example Guide, dated 20200101',
  'Declassify On: 20450101',
];
type Edit = Parameters<typeof plan>[1][number];
const size = (s: string): number => new TextEncoder().encode(s).length;

/** A review of a fake Word document, on the engine's recorded answers. */
async function open(name: string, sections: FakeSection[]) {
  const word = new FakeWord(sections);
  word.install(globalThis as unknown as Record<string, unknown>);
  let parts: Part[] = [];
  let failed: unknown = null;
  const session = new ReviewSession({
    calls: await tape(name),
    document: { chain_id: 'word', source_id: 'document', contribution_id: 'body', viewer_id: 'author' },
    async read() {
      parts = await readWord();
      return textOf(parts);
    },
    write: (edits) => writeWord(parts, plan(parts, edits)),
    show: (_, __, error) => (failed = error),
  });
  const act = (id: string, value: ActValue | null): void => {
    const did = session.append({ requestId: newActRequestId(), id, act: value ? 'answered' : 'changed', value });
    assert.equal(did.status, 'committed');
  };
  await session.check();
  assert.equal(failed ?? null, null);
  return { word, session, act, failed: () => failed };
}

void test('the memo in Word goes from its first findings to ready', async () => {
  const memo = readFileSync(new URL('../../../fixtures/memo.txt', import.meta.url), 'utf8')
    .trimEnd()
    .split('\n');
  const { word, session, act } = await open('word-memo', [{ body: memo }]);
  for (const id of session.review!.sure) act(id, { apply: true });
  act(session.review!.doc.findings.find((f) => f.rule?.predicate === 'missing_portion_mark')!.id, { free: '(S//NF)' });
  act('banner', { apply: true });
  await session.check();
  // The banner line repeats on every page from the header and footer. The body holds the paragraphs.
  assert.deepEqual(word.text('header'), ['SECRET//FGI AUS GBR//NOFORN']);
  assert.deepEqual(word.text('footer'), ['SECRET//FGI AUS GBR//NOFORN']);
  assert.ok(word.text('body').some((p) => p.startsWith('4. (S//NF) Analysts')));
  assert.ok(word.text('body').some((p) => p.includes('(S//REL TO USA, FVEY)')));

  act('authority-block', {
    fields: {
      classified_by: 'J. Doe, Analyst',
      derived_from: 'Example Guide, dated 20200101',
      declassify_on: '20450101',
    },
  });
  await session.check();
  assert.deepEqual(word.text('body').slice(0, 3), CAB);
  assert.equal(session.review!.doc.document.native_document_readiness?.status, 'ready');

  // Taken back: the header and footer are empty again, and the banner is asked for again.
  act('banner', null);
  await session.check();
  assert.deepEqual([word.text('header'), word.text('footer')], [[''], ['']]);
  assert.equal(session.review!.doc.document.native_document_readiness?.status, 'not_ready');
});

void test('nothing is written when the document changed since it was read', async () => {
  const word = new FakeWord([{ header: ['SECRET//NOFORN'], body: ['(S//NF) One.'], footer: ['SECRET//NOFORN'] }]);
  word.install(globalThis as unknown as Record<string, unknown>);
  const parts = await readWord();
  const planned = plan(parts, [{ id: 'a', start: 15, end: 22, text: '(S)' }]);
  word.sections[0]!.body[0]!.text = '(S//NF) Two.';
  assert.deepEqual(await writeWord(parts, planned), []);
  assert.equal(word.writes, 0);
});

const parts: Part[] = [
  { section: 0, kind: 'header', paragraphs: ['SECRET//NOFORN'] },
  { section: 0, kind: 'body', paragraphs: ['Café (S//NF) and\v(S//NF) one.\fMore', ''] },
  { section: 0, kind: 'footer', paragraphs: [''] },
  { section: 1, kind: 'header', paragraphs: ['', ''] },
  { section: 1, kind: 'body', paragraphs: ['2. Two.'] },
  { section: 1, kind: 'footer', paragraphs: ['Draft', 'SECRET//NOFORN', ''] },
];

void test('Word’s sections are Marque’s pages, and its breaks keep every offset', () => {
  const text = textOf(parts);
  assert.equal(text, 'SECRET//NOFORN\nCafé (S//NF) and\n(S//NF) one. More\n\f2. Two.\nDraft\nSECRET//NOFORN');
  const start = size(text.slice(0, text.lastIndexOf('(S//NF)')));
  assert.deepEqual(find(parts, { start, end: start + 7 }), { part: 1, paragraph: 0, text: '(S//NF)', nth: 1 });
});

void test('each kind of edit lands where it belongs, and says where it went', () => {
  const text = textOf(parts);
  const second = size(text.slice(0, text.indexOf('2. Two')));
  const one = size(text.slice(0, text.lastIndexOf('(S//NF)')));
  const foot = size(text.slice(0, text.indexOf('\n\f')));
  const planned = plan(parts, [
    { id: 'portion-1', start: one, end: one + 7, text: '(S//OC/NF)' },
    { id: 'edge-1', start: foot, end: foot, text: '\n\nSECRET//NOFORN' },
    { id: 'banner-page-2', start: second, end: second, text: 'SECRET//NOFORN\n\n' },
    { id: 'missing-1', start: second + 3, end: second + 3, text: '(U) ' },
  ]);
  const { parts: after, written } = made(parts, planned);
  assert.deepEqual(
    after.map((p) => p.paragraphs),
    [
      ['SECRET//NOFORN'],
      ['Café (S//NF) and\v(S//OC/NF) one.\fMore', ''],
      ['SECRET//NOFORN'],
      ['SECRET//NOFORN', ''],
      ['2. (U) Two.'],
      ['Draft', 'SECRET//NOFORN', ''],
    ],
  );
  const bytes = new TextEncoder().encode(textOf(after));
  assert.equal(written.length, 4);
  for (const w of written) assert.equal(new TextDecoder().decode(bytes.subarray(w.start, w.end)), w.text);
  // Exact, so the next review can tell where every other card moved.
  const grown = written.reduce((n, w) => n + (w.end - w.start) - size(w.was), 0);
  assert.equal(bytes.length, size(text) + grown);
});

void test('a block of lines comes out as it went in', () => {
  const start = size('SECRET//NOFORN\n');
  const { parts: after, written } = made(
    parts,
    plan(parts, [{ id: 'authority-block', start, end: start, text: `\n\n${CAB.join('\n')}` }]),
  );
  assert.deepEqual(after[1]!.paragraphs.slice(0, 3), CAB);
  const [w] = written;
  assert.equal(w!.text, `${CAB.join('\n')}\n`);
  const back = made(after, plan(after, [{ id: 'authority-block', start: w!.start, end: w!.end, text: '' }]));
  assert.deepEqual(back.parts, parts);
});

void test('an edit Word can’t make is left out', () => {
  // Across two paragraphs, and across a line break inside one.
  assert.deepEqual(plan(parts, [{ id: 'a', start: 5, end: 20, text: 'x' }]), []);
  const at = size('SECRET//NOFORN\nCafé (S//NF) ');
  assert.deepEqual(plan(parts, [{ id: 'a', start: at, end: at + 6, text: 'x' }]), []);
});

void test('nothing is written when a blank paragraph came or went, because every place after it moved', async () => {
  const word = new FakeWord([{ body: ['(S) One.', 'Unmarked.'] }]);
  word.install(globalThis as unknown as Record<string, unknown>);
  const parts = await readWord();
  const planned = plan(parts, [{ id: 'missing-1', start: 9, end: 9, text: '(U) ' }]);
  assert.equal(planned.length, 1);
  word.sections[0]!.body.splice(1, 0, { text: '' });
  assert.deepEqual(await writeWord(parts, planned), []);
  assert.deepEqual(word.text('body'), ['(S) One.', '', 'Unmarked.']);
});

void test('a header two sections share is written once, and only when it is right for both', async () => {
  const start = (two: string): [FakeWord, (id: string, at: string, text: string) => Edit, Promise<Part[]>] => {
    const word = new FakeWord([
      { header: ['Draft'], body: ['(S) One.'] },
      { body: [two], linked: true },
    ]);
    word.install(globalThis as unknown as Record<string, unknown>);
    const text = `Draft\n(S) One.\fDraft\n${two}`;
    const put = (id: string, at: string, line: string): Edit => {
      const from = text.indexOf(at);
      return { id, start: from, end: from, text: `${line}\n\n` };
    };
    return [word, put, readWord()];
  };
  const [word, put, read] = start('(S) Two.');
  const parts = await read;
  const both = plan(parts, [put('banner-1', '(S) One', 'SECRET'), put('banner-2', '(S) Two', 'SECRET')]);
  assert.equal((await writeWord(parts, both)).length, 2, 'each section’s card is settled');
  assert.deepEqual(word.text('header'), ['SECRET', 'Draft']);

  const [other, line, again] = start('(U) Two.');
  const apart = await again;
  assert.deepEqual(
    plan(apart, [line('banner-1', '(S) One', 'SECRET'), line('banner-2', '(U) Two', 'UNCLASSIFIED')]),
    [],
    'one header can’t say both',
  );
  assert.deepEqual(plan(apart, [line('banner-1', '(S) One', 'SECRET')]), [], 'or change for one section alone');
  assert.equal(other.writes, 0);
});

void test('an authority block and a correction written together are both accounted for', async () => {
  const word = new FakeWord([{ body: ['(S//REL TO USA FVEY) One.', 'Two.'] }]);
  word.install(globalThis as unknown as Record<string, unknown>);
  const parts = await readWord();
  const end = size(textOf(parts));
  const written = await writeWord(
    parts,
    plan(parts, [
      { id: 'authority-block', start: end, end, text: `\n\n${CAB.join('\n')}` },
      { id: 'portion-1', start: 0, end: 20, text: '(S//REL TO USA, FVEY)' },
    ]),
  );
  assert.deepEqual(word.text('body'), [...CAB, '(S//REL TO USA, FVEY) One.', 'Two.']);
  assert.deepEqual(written.map((w) => w.id).toSorted(), ['authority-block', 'portion-1']);
  const bytes = new TextEncoder().encode(textOf(await readWord()));
  for (const w of written) assert.equal(new TextDecoder().decode(bytes.subarray(w.start, w.end)), w.text);
});

void test('an authority block already written takes newer values in place', async () => {
  const word = new FakeWord([{ body: ['(S) One.'] }]);
  word.install(globalThis as unknown as Record<string, unknown>);
  let parts = await readWord();
  const [put] = await writeWord(
    parts,
    plan(parts, [{ id: 'authority-block', start: 0, end: 0, text: `${CAB.join('\n')}\n\n` }]),
  );
  parts = await readWord();
  const newer = [CAB[0]!, 'Derived From: Other Guide, dated 20210101', CAB[2]!];
  const [again] = await writeWord(
    parts,
    plan(parts, [{ id: 'authority-block', start: put!.start, end: put!.end, text: `${newer.join('\n')}\n\n` }]),
  );
  assert.deepEqual(word.text('body'), [...newer, '(S) One.']);
  assert.deepEqual([again!.text, again!.was], [`${newer.join('\n')}\n`, `${CAB.join('\n')}\n`]);
});

void test('a banner is taken back whole when the body ends with an empty paragraph', async () => {
  const word = new FakeWord([{ body: ['', '(S) One.', ''] }]);
  word.install(globalThis as unknown as Record<string, unknown>);
  let parts = await readWord();
  const text = textOf(parts);
  const put = await writeWord(
    parts,
    plan(parts, [
      { id: 'banner', start: 0, end: 0, text: 'SECRET\n\n' },
      { id: 'banner', start: size(text), end: size(text), text: '\n\nSECRET' },
    ]),
  );
  assert.deepEqual([word.text('header'), word.text('footer'), put.length], [['SECRET'], ['SECRET'], 2]);
  parts = await readWord();
  await writeWord(
    parts,
    plan(
      parts,
      put.map(({ id, start, end }) => ({ id, start, end, text: '' })),
    ),
  );
  assert.deepEqual([word.text('header'), word.text('footer')], [[''], ['']]);
  assert.deepEqual(word.text('body'), ['', '(S) One.', '']);
});
