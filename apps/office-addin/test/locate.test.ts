// SPDX-FileCopyrightText: 2026 Knitli Inc.
//
// SPDX-License-Identifier: AGPL-3.0-only

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { Doc } from '@knitli/marque-kit-core/types';
import { locate, paragraphAt, written } from '../src/locate.ts';

const read = (f: string): string => readFileSync(new URL(`../../../fixtures/${f}`, import.meta.url), 'utf8');
const doc = JSON.parse(read('memo.findings.json')) as Doc;
const paragraphs = read('memo.txt').replace(/\n$/, '').split('\n');

for (const f of doc.findings) {
  const a = f.anchor;
  if (!a?.span) continue;
  const at = locate(paragraphs, a.span);
  assert.ok(at, `${f.id}: lands in one paragraph`);
  assert.equal(paragraphAt(paragraphs, a.span[0]), at.paragraph, `${f.id}: the same paragraph either way`);
  if (f.marking?.as_written) assert.equal(at.text, f.marking.as_written.text, `${f.id}: the marking as written`);
  assert.equal(at.nth, 0, `${f.id}: the first of its text in the paragraph`);
}

assert.deepEqual(locate(['(S) a (S) b'], [6, 9]), { paragraph: 0, text: '(S)', nth: 1 });
assert.deepEqual(locate(['café (S)'], [6, 9]), { paragraph: 0, text: '(S)', nth: 0 });
assert.equal(locate(['ab', 'cd'], [1, 4]), null);
assert.equal(locate(['é'], [1, 2]), null);
assert.deepEqual(locate(['ab', 'cd'], [3, 3]), { paragraph: 1, text: '', nth: 0 });
const fixes = doc.findings.flatMap((f) =>
  f.anchor?.span && f.outcome?.result && (f.outcome.kind === 'applied' || f.outcome.kind === 'chosen_over')
    ? [{ span: f.anchor.span, result: f.outcome.result.text }]
    : [],
);
assert.equal(fixes.length, 4, '¶2, ¶3 and ¶6 fixed, ¶5 the safe reading');
const after = written(read('memo.txt'), fixes);
const ps = after.text.replace(/\n$/, '').split('\n');
for (const f of doc.findings) {
  if (!f.anchor?.span) continue;
  const at = locate(ps, after.at(f.anchor.span));
  assert.ok(at, `${f.id}: still lands after the fixes`);
  const want = fixes.some((x) => x.span === f.anchor?.span) ? f.outcome?.result?.text : f.marking?.as_written?.text;
  if (want) assert.equal(at.text, want, `${f.id}: what the document now says there`);
}
assert.ok(after.text.includes('(S//REL TO USA, FVEY)') && !after.text.includes('USA,  GBR'), 'the fixes are in');
assert.ok(after.text.includes('(//JOINT S AUS GBR USA//REL TO USA, AUS, GBR)'), '¶3 has the U.S. added');
console.log('locate: ok');
