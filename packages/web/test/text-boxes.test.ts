// SPDX-FileCopyrightText: 2026 Knitli Inc.
//
// SPDX-License-Identifier: AGPL-3.0-only

import { afterEach, expect, test, vi } from 'vite-plus/test';
import type { SurfaceEvents } from '@knitli/marque-kit-core/cursor';
import type { Review } from '@knitli/marque-kit-core/engine';
import { textBoxes } from '../src/index.ts';

afterEach(() => document.body.replaceChildren());

function pages(...texts: string[]) {
  const root = document.body.appendChild(document.createElement('div'));
  for (const text of texts) {
    const box = document.createElement('textarea');
    box.value = text;
    root.append(box);
  }
  const boxes = () => [...root.querySelectorAll('textarea')];
  const surface = textBoxes(root, { boxes });
  const lines = () =>
    [...root.querySelectorAll('.mq-over span')].map((n) => [n.className.replace('mq-line-', ''), n.textContent]);
  return { root, boxes, surface, lines };
}
const about = (text: string): Review => ({ text }) as Review;

test('several boxes read as the pages of one document', () => {
  const { surface } = pages('One.', 'Two.');
  expect(surface.read()).toBe('One.\fTwo.');
});

test('a line is drawn over its own words and nothing goes into the text', () => {
  const { surface, lines, boxes } = pages('(S) One.', '(U) Two.');
  surface.draw([
    { start: 0, end: 3, line: 'changed' },
    { start: 9, end: 12, line: 'must-act' },
  ]);
  expect(lines()).toEqual([
    ['changed', '(S)'],
    ['must-act', '(U)'],
  ]);
  expect(boxes().map((b) => b.value)).toEqual(['(S) One.', '(U) Two.']);
  expect(document.querySelector('.mq-over')?.getAttribute('aria-hidden')).toBe('true');
  surface.draw([]);
  expect(lines()).toEqual([]);
});

test('the lines are laid by the box’s outer size, however the page sizes its boxes', () => {
  const { surface, boxes, root } = pages('(S) One.');
  boxes()[0]!.style.boxSizing = 'content-box';
  surface.draw([]);
  expect(root.querySelector<HTMLElement>('.mq-over')!.style.boxSizing).toBe('border-box');
});

test('a correction lands on its page, after letters that take more than one byte', async () => {
  const { surface, boxes } = pages('Café (S) One.', 'é (S//NF/REL TO USA, GBR) Two.');
  const text = surface.read();
  const start = new TextEncoder().encode(text.slice(0, text.indexOf('(S//NF'))).length;
  const written = await surface.write(
    [{ id: 'a', start, end: start + '(S//NF/REL TO USA, GBR)'.length, text: '(S//NF)' }],
    about(text),
  );
  expect(boxes().map((b) => b.value)).toEqual(['Café (S) One.', 'é (S//NF) Two.']);
  expect(written.map((w) => w.was)).toEqual(['(S//NF/REL TO USA, GBR)']);
});

test('the cursor stays with the words it was in when a correction changes the length', () => {
  const { surface, boxes } = pages('(S//NF/REL TO USA, GBR) Two.');
  const [box] = boxes();
  box!.focus();
  box!.setSelectionRange(26, 26);
  surface.write([{ id: 'a', start: 0, end: 23, text: '(S//NF)' }], about(surface.read()));
  expect(surface.cursor()).toBe(10);
  expect(box!.value.slice(10)).toBe('o.');
});

test('selected words are not a cursor, and neither is a box without focus', () => {
  const { surface, boxes } = pages('(S) One.', '(U) Two.');
  expect(surface.cursor()).toBe(null);
  const box = boxes()[1]!;
  box.focus();
  box.setSelectionRange(3, 3);
  expect(surface.cursor()).toBe(12);
  box.setSelectionRange(0, 3);
  expect(surface.cursor()).toBe(null);
});

test('a wrapped banner line is colored once for each row it takes', () => {
  const rows = [new DOMRect(0, 10, 90, 20), new DOMRect(90, 10, 5, 20), new DOMRect(0, 30, 60, 20), new DOMRect(0, 50)];
  const measured = vi.spyOn(Element.prototype, 'getClientRects').mockReturnValue(rows as unknown as DOMRectList);
  const root = document.body.appendChild(document.createElement('div'));
  const box = root.appendChild(document.createElement('textarea'));
  box.value = 'SECRET//NOFORN\n\n(S//NF) One.';
  textBoxes(root, { boxes: () => [box], banners: true }).draw([], [{ start: 0, end: 14, banner: true }]);
  measured.mockRestore();
  expect(root.querySelector<HTMLElement>('.mq-band')!.style.getPropertyValue('--mq-band-rows')).toBe('2');
});

const silent: SurfaceEvents = {
  typed: () => {},
  moved: () => {},
  key: () => {},
  pointed: () => {},
  left: () => {},
  shifted: () => {},
};

test('focus goes back to the box the person was in, not the first one', () => {
  const { surface, boxes, root } = pages('(S) One.', '(U) Two.');
  const stop = surface.watch(silent);
  boxes()[1]!.focus();
  const card = root.appendChild(document.createElement('button'));
  card.focus();
  surface.focus();
  expect(document.activeElement).toBe(boxes()[1]);
  stop();
});

test('a box the person resizes has its lines laid again', () => {
  const watched = new Set<Element>();
  let resized = (): void => {};
  const real = globalThis.ResizeObserver;
  globalThis.ResizeObserver = class {
    constructor(done: () => void) {
      resized = done;
    }
    observe = (e: Element): unknown => watched.add(e);
    unobserve = (e: Element): unknown => watched.delete(e);
    disconnect = (): void => watched.clear();
  } as unknown as typeof ResizeObserver;
  try {
    const { surface, boxes } = pages('(S) One.');
    let shifted = 0;
    const stop = surface.watch({ ...silent, shifted: () => shifted++ });
    surface.draw([]);
    expect([...watched]).toEqual(boxes());
    resized();
    expect(shifted).toBe(1);
    stop();
    expect(watched.size).toBe(0);
  } finally {
    globalThis.ResizeObserver = real;
  }
});

test('typing is told apart from a write, and stopping leaves nothing behind', () => {
  const { surface, boxes, root } = pages('(S) One.');
  const said: string[] = [];
  const events: SurfaceEvents = {
    typed: () => said.push('typed'),
    moved: () => {},
    key: (e) => said.push(e.key),
    pointed: () => {},
    left: () => {},
    shifted: () => {},
  };
  const stop = surface.watch(events);
  const [box] = boxes();
  box!.dispatchEvent(new InputEvent('input', { bubbles: true }));
  surface.write([{ id: 'a', start: 0, end: 3, text: '(U)' }], about(surface.read()));
  box!.dispatchEvent(new KeyboardEvent('keydown', { key: 'F8', bubbles: true }));
  expect(said).toEqual(['typed', 'F8']);
  surface.draw([{ start: 0, end: 3, line: 'changed' }]);
  stop();
  box!.dispatchEvent(new InputEvent('input', { bubbles: true }));
  expect(said).toHaveLength(2);
  expect(root.querySelector('.mq-over')).toBe(null);
});

test('nothing is corrected while an accented letter is being composed', () => {
  const { surface, boxes } = pages('(S) One.');
  const [box] = boxes();
  let typed = 0;
  const stop = surface.watch({ ...silent, typed: () => typed++ });
  expect(surface.holds!()).toBe(false);
  box!.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
  expect(surface.holds!()).toBe(true);
  box!.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }));
  expect(surface.holds!()).toBe(false);
  expect(typed).toBe(1);
  stop();
});
