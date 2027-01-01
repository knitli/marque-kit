// SPDX-FileCopyrightText: 2026 Knitli Inc.
//
// SPDX-License-Identifier: AGPL-3.0-only

import { afterEach, expect, test } from 'vite-plus/test';
import { textBoxes } from '../src/index.ts';
import { SLOT, FILL, toBox, toText, withoutSlots } from '../src/slot.ts';

afterEach(() => document.body.replaceChildren());

const TEXT = '8. No mark here.\n9. (U) Two.';

function open(text = TEXT, banners = false) {
  const root = document.body.appendChild(document.createElement('div'));
  const box = root.appendChild(document.createElement('textarea'));
  box.value = text;
  const surface = textBoxes(root, { boxes: () => [box], spaces: true, banners });
  let changes = 0;
  const stop = surface.watch({
    typed: () => void changes++,
    moved() {},
    key() {},
    pointed() {},
    left() {},
    shifted() {},
  });
  const draw = () => surface.draw([{ start: 3, end: 10, line: 'absent', gap: 3 }]);
  const type = (data: string) => {
    for (const letter of data) {
      const event = new InputEvent('beforeinput', {
        data: letter,
        inputType: 'insertText',
        bubbles: true,
        cancelable: true,
      });
      if (!box.dispatchEvent(event)) continue;
      const { selectionStart: at } = box;
      box.setRangeText(letter, at, box.selectionEnd, 'end');
      box.setSelectionRange(at + 1, at + 1);
      box.dispatchEvent(new InputEvent('input', { data: letter, inputType: 'insertText', bubbles: true }));
    }
  };
  return { root, box, surface, draw, type, stop, changes: () => changes };
}

test('a missing mark gets a space in the box, and the document never has it', () => {
  const { box, surface, draw } = open();
  draw();
  expect(box.value).toBe(`8. ${SLOT}No mark here.\n9. (U) Two.`);
  expect(surface.read()).toBe(TEXT);
});

test('places before, in and after a space match the document without it', () => {
  const value = `8. ${SLOT}No mark.`;
  expect(withoutSlots(value)).toBe('8. No mark.');
  expect(toText(value, 2)).toBe(2);
  expect(toText(value, 6)).toBe(3);
  expect(toText(value, 3 + SLOT.length + 2)).toBe(5);
  expect(toBox(value, 5)).toBe(5 + SLOT.length);
});

test.each([
  ['in the space', 1],
  ['right in front of the space', 0],
])('letters typed %s go into it, with or without parentheses', (_, past) => {
  for (const typed of ['S//NF', '(S//NF)']) {
    const { box, surface, draw, type, stop } = open();
    draw();
    box.focus();
    box.setSelectionRange(3 + past, 3 + past + (past ? FILL.length : 0));
    type(typed);
    expect(surface.read()).toBe('8. (S//NF) No mark here.\n9. (U) Two.');
    expect(box.value).not.toContain(FILL);
    stop();
  }
});

test.each([
  ['S//NF', 1],
  ['(S//NF)', 1],
  ['(S//NF', 1],
  ['S//NF)', 1],
  ['(S//NF)', 0],
])('%s pasted into the space has one pair of parentheses', (data, past) => {
  const { box, surface, draw, stop } = open();
  draw();
  box.focus();
  box.setSelectionRange(3 + past, 3 + past + (past ? FILL.length : 0));
  const how = { data, inputType: 'insertFromPaste', bubbles: true, cancelable: true };
  expect(box.dispatchEvent(new InputEvent('beforeinput', how))).toBe(true);
  box.setRangeText(data, box.selectionStart, box.selectionEnd, 'end');
  box.dispatchEvent(new InputEvent('input', how));
  expect(surface.read()).toBe('8. (S//NF) No mark here.\n9. (U) Two.');
  expect(box.value).not.toContain(FILL);
  stop();
});

test('copied words leave the space behind', () => {
  const { box, draw } = open();
  draw();
  box.select();
  const event = new ClipboardEvent('copy', { clipboardData: new DataTransfer(), bubbles: true, cancelable: true });
  box.dispatchEvent(event);
  expect(event.clipboardData!.getData('text/plain')).toBe(TEXT);
});

test('a banner line in the text is drawn as one only when asked for, and no other letters are colored', () => {
  const text = 'SECRET//NOFORN\n(S//NF) One.';
  const marks = [
    { start: 0, end: 14, banner: true },
    { start: 15, end: 22, banner: false },
  ];
  const drawn = (banners: boolean) => {
    const { root, surface } = open(text, banners);
    surface.draw([], marks);
    return [...root.querySelectorAll('.mq-over i')].map((n) => `${n.className} ${n.textContent}`);
  };
  expect(drawn(true)).toEqual(['mq-band mq-level-s SECRET//NOFORN']);
  expect(drawn(false)).toEqual([]);
});

test('the part of a marking that changed is drawn inside its line', () => {
  const { root, surface } = open('(S//REL TO USA, GBR) One.');
  surface.draw([{ start: 0, end: 20, line: 'changed', parts: [{ start: 14, end: 15 }] }]);
  expect(root.querySelector('.mq-line-changed .mq-part')!.textContent).toBe(',');
});

test('a selection that ends inside a space copies only the document’s words, and cutting it takes the whole space', () => {
  const { box, surface, draw, stop, changes } = open();
  draw();
  const clip = (type: string) => {
    const event = new ClipboardEvent(type, { clipboardData: new DataTransfer(), bubbles: true, cancelable: true });
    box.dispatchEvent(event);
    return event.clipboardData!.getData('text/plain');
  };
  const end = box.value.indexOf('\n');
  box.setSelectionRange(4, end);
  expect(clip('copy')).toBe('No mark here.');
  box.setSelectionRange(0, 6);
  expect(clip('copy')).toBe('8. ');
  box.setSelectionRange(4, end);
  expect(clip('cut')).toBe('No mark here.');
  expect(box.value).toBe('8. \n9. (U) Two.');
  expect(surface.read()).toBe(box.value);
  expect(changes()).toBe(1);
  stop();
});

test.each([
  ['Backspace', 'deleteContentBackward', SLOT.length, '8.No mark here.'],
  ['Backspace', 'deleteContentBackward', 1, '8.No mark here.'],
  ['Delete', 'deleteContentForward', 0, '8. o mark here.'],
  ['Delete', 'deleteContentForward', 1 + FILL.length, '8. o mark here.'],
])('%s (%s) at a space works as if the space were not there, %i in', (_, inputType, past, line) => {
  const { box, surface, draw, stop } = open();
  draw();
  box.focus();
  box.setSelectionRange(3 + past, 3 + past);
  box.dispatchEvent(new InputEvent('beforeinput', { inputType, bubbles: true, cancelable: true }));
  box.setRangeText('', box.selectionStart, box.selectionEnd, 'end');
  box.dispatchEvent(new InputEvent('input', { inputType, bubbles: true }));
  expect(surface.read()).toBe(`${line}\n9. (U) Two.`);
  stop();
});
