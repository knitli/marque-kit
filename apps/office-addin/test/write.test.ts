// SPDX-FileCopyrightText: 2026 Knitli Inc.
//
// SPDX-License-Identifier: AGPL-3.0-only

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { docView, empty, linted, record, snapshot } from '@knitli/marque-kit-core/state';
import { withChoices } from '../../../packages/core/test/choices-doc.ts';
import type { Act, ActValue, Doc, State } from '@knitli/marque-kit-core/types';
import { written } from '../src/locate.ts';
import { banner, edits, held, made, relint } from '../src/write.ts';

const read = (f: string): string => readFileSync(new URL(`../../../fixtures/${f}`, import.meta.url), 'utf8');
const memo = read('memo.txt');
const doc = withChoices(JSON.parse(read('memo.findings.json')) as Doc);
const P3 = 'f-p3-ownership',
  P4 = 'f-p4-portion-mark-absent',
  P5 = 'f-p5-noforn-rel-conflict',
  P2 = 'f-p2-rel-to-separator';

const text = (s: State): string => written(memo, edits(made(doc, s), memo)).text;
const top = (s: State): string | null => banner(relint(doc, s));
const act = (shown: Doc, s: State, id: string, a: Act, value: ActValue | null): State => {
  const v = docView(shown, s);
  const f = [...v.findings, ...v.document.artifacts].find((x) => x.id === id)!;
  return record(s, id, a, value, undefined, snapshot(f));
};
const lint = (s: State): [Doc, State] => [relint(doc, s), linted(s)];
const asks = (shown: Doc, s: State, id: string): boolean => !!docView(shown, s).findings.find((f) => f.id === id)!.asks;

let s = empty(),
  shown = doc;
assert.equal(edits(made(doc, s), memo).length, 3);
assert.ok(text(s).includes('2. (S//REL TO USA, FVEY)') && text(s).includes('5. (S//NF) British'));
assert.equal(top(s), null, 'no banner until it is applied');

const r0 = doc.findings.find((f) => f.id === P3)!.outcome!.readings![0]!;
s = act(shown, s, P3, 'answered', { reading: r0 });
assert.ok(text(s).includes(`3. ${r0.result!.text} A joint`), '¶3 says what was chosen');

s = act(shown, s, P4, 'answered', { free: '(U)' });
assert.ok(text(s).includes('4. (U) Analysts'), '¶4 has its mark');

[shown, s] = lint(s);
assert.ok(text(s).includes(`3. ${r0.result!.text} A joint`));
assert.ok(!asks(shown, s, P3), 'answered after the re-lint');
s = act(shown, s, P3, 'changed', null);
assert.ok(text(s).includes('3. (//JOINT S AUS GBR//REL TO USA, GBR) A joint'), '¶3 back as written');
assert.ok(asks(shown, s, P3), 'and asked again');
assert.ok(text(s).includes('4. (U) Analysts'), '¶4 untouched');
[shown, s] = lint(s);
assert.ok(asks(shown, s, P3), 'still asked after the re-lint');

s = act(shown, s, 'a-banner', 'answered', { apply: true });
assert.equal(top(s), 'SECRET//FGI AUS GBR//NOFORN');
[shown, s] = lint(s);
assert.equal(top(s), 'SECRET//FGI AUS GBR//NOFORN', 'still there after the re-lint');
const alt = doc.findings.find((f) => f.id === P5)!.outcome!.readings!.find((r) => r.result?.text.includes('REL TO'))!;
s = act(shown, s, P5, 'answered', { reading: alt });
assert.ok(held(doc, s).has(P5), 'the requested change remains pending');
assert.ok(relint(doc, s).document.pending?.includes(P5), 'the simulated re-lint preserves the held change');
assert.deepEqual(relint(doc, s).document.blocking, doc.document.blocking, 'only the engine can discharge its blockers');
assert.ok(text(s).includes('5. (S//NF) British'), 'the existing portion remains in Word');
assert.equal(top(s), 'SECRET//FGI AUS GBR//NOFORN', 'the existing banner remains in Word');
[shown, s] = lint(s);
s = act(shown, s, P5, 'changed', null);
assert.ok(text(s).includes('5. (S//NF) British'), '¶5 NOFORN again');
assert.equal(top(s), 'SECRET//FGI AUS GBR//NOFORN', 'and so is the banner');
[shown, s] = lint(s);
assert.equal(top(s), 'SECRET//FGI AUS GBR//NOFORN', 'after the re-lint too');

s = act(shown, s, P2, 'kept_as_written', null);
assert.ok(text(s).includes('2. (S//REL TO USA FVEY)'), '¶2 as written');
[shown, s] = lint(s);
assert.ok(docView(shown, s).findings.find((f) => f.id === P2)!.overridden, 'the override shows after the re-lint');
s = act(shown, s, P2, 'changed', null);
assert.ok(text(s).includes('2. (S//REL TO USA, FVEY)'), '¶2 fixed after all');

s = act(shown, s, P4, 'changed', null);
[shown, s] = lint(s);
const first = act(shown, s, P4, 'answered', { free: '(C)' });
const second = act(shown, first, P4, 'changed', null);
shown = relint(doc, first);
s = linted(second, first.log.length);
assert.ok(asks(shown, s, P4), '¶4 asked again while the second write is under way');
[shown, s] = lint(s);
assert.ok(asks(shown, s, P4), 'and after it');
assert.ok(text(s).includes('4. Analysts'), '¶4 unmarked again');
s = act(shown, s, P3, 'answered', { free: 'The UK alone' });
s = act(shown, s, P4, 'answered', { free: '(TS)' });
s = act(shown, s, 'a-cab', 'answered', { fields: { derived_from: 'Memo 12' } });
assert.deepEqual([...held(doc, s)].sort(), [P3, P4, 'a-cab'].sort());
assert.ok(
  text(s).includes('3. (//JOINT S AUS GBR//REL TO USA, GBR) A joint') && text(s).includes('4. Analysts'),
  'nothing written',
);
[shown, s] = lint(s);
assert.ok(asks(shown, s, P3) && asks(shown, s, P4), 'both asked again');
assert.ok(docView(shown, s).document.blocking.includes('a-cab'), 'the authority block still holds finalize');
s = act(shown, s, P4, 'answered', { free: '(TS)' });
s = act(shown, s, P3, 'answered', { free: 'The UK alone' });
assert.ok(text(s).includes('4. Analysts') && text(s).includes('3. (//JOINT S AUS GBR//REL TO USA, GBR) A joint'));
[shown, s] = lint(s);
assert.ok(asks(shown, s, P3) && asks(shown, s, P4), 'still asked');
s = act(shown, s, P4, 'answered', { free: '(//JOINT TS AUS GBR USA//REL TO USA, AUS, GBR)' });
assert.ok(held(doc, s).has(P4) && text(s).includes('4. Analysts'), 'TS after JOINT held');
[shown, s] = lint(s);
s = act(shown, s, P4, 'answered', { free: '(S//NF)' });
assert.ok(held(doc, s).has(P4) && text(s).includes('4. Analysts'), 'NOFORN typed held');
[shown, s] = lint(s);
s = act(shown, s, P4, 'answered', { free: '(S)' });
assert.ok(!held(doc, s).has(P4) && text(s).includes('4. (S) Analysts'), 'a bare level written');
console.log('write: ok');
