// SPDX-FileCopyrightText: 2026 Knitli Inc.
// SPDX-License-Identifier: AGPL-3.0-only

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { markBeingTyped, markPlace, paragraphAt, textIndex } from '../src/cursor.ts';

const typed = (text: string): string | null => {
  const at = text.indexOf('|');
  const whole = text.replace('|', '');
  const mark = markBeingTyped(whole, at);
  return mark && `${whole.slice(mark.start, mark.end)}${mark.closed ? ' closed' : ''}`;
};

void test('a marking is being typed from its first parenthesis to its last', () => {
  assert.equal(typed('(S//REL TO USA, |'), '(S//REL TO USA, ');
  assert.equal(typed('3. (S//N|'), '(S//N');
  assert.equal(typed('(S//N|) One.'), '(S//N) closed');
  assert.equal(typed('(S//NF)| One.'), null);
  assert.equal(typed('First.\n(S|'), '(S');
});

void test('small letters count once the two slashes are there', () => {
  assert.equal(typed('(s//n|'), '(s//n');
  assert.equal(typed('(see|'), null);
});

void test('ordinary words in parentheses are not a marking', () => {
  assert.equal(typed('The office (known as the North Desk|'), null);
  assert.equal(typed('It was built (in 1998, |'), null);
  assert.equal(typed('Mostly NATO (US|'), null);
});

void test('a banner line and an authority line are being typed while the cursor is on them', () => {
  assert.equal(typed('SECRET//NOF|\n\nText.'), 'SECRET//NOF');
  assert.equal(typed('Derived From: Exam|'), 'Derived From: Exam');
  assert.equal(typed('Secretly, th|'), null);
  assert.equal(typed('|'), null);
});

void test('a paragraph ends at a line or page break', () => {
  assert.deepEqual(paragraphAt('One.\nTwo.\fThree.', 6), { start: 5, end: 9 });
  assert.deepEqual(paragraphAt('One.\nTwo.\fThree.', 10), { start: 10, end: 16 });
});

void test('a byte place becomes a place in the text', () => {
  assert.equal(textIndex('plain')(3), 3);
  assert.equal(textIndex('é (S)')(3), 2);
  assert.equal(textIndex('😀 (S)')(5), 3);
  assert.equal(textIndex('\ufeff(S)')(3), 1);
});

void test('a portion mark belongs after the paragraph’s number or bullet', () => {
  const text = 'One.\n  8. Two.\n- Three.\n(a) Four.';
  const rest = (word: string): string => text.slice(markPlace(text, text.indexOf(word))).split('\n')[0]!;
  assert.equal(rest('One'), 'One.');
  assert.equal(rest('Two'), 'Two.');
  assert.equal(rest('Three'), 'Three.');
  assert.equal(rest('Four'), '(a) Four.');
});
