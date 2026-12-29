// SPDX-FileCopyrightText: 2026 Knitli Inc.
//
// SPDX-License-Identifier: AGPL-3.0-only

import { textIndex, type DrawnLine, type MarkSurface, type SurfaceEvents } from '@knitli/marque-kit-core/cursor';
import { applyEdits, type Span } from '@knitli/marque-kit-core/engine';

const PAGE_BREAK = '\f';
const COPIED = [
  'border-top-width',
  'border-right-width',
  'border-bottom-width',
  'border-left-width',
  'padding-top',
  'padding-right',
  'padding-bottom',
  'padding-left',
  'font-family',
  'font-size',
  'font-weight',
  'font-style',
  'font-variant',
  'font-stretch',
  'line-height',
  'letter-spacing',
  'word-spacing',
  'text-align',
  'text-indent',
  'text-transform',
  'tab-size',
  'direction',
] as const;

interface Sheet {
  box: HTMLTextAreaElement;
  over: HTMLElement;
  drawn: string;
}

export interface TextBoxOptions {
  boxes: () => readonly HTMLTextAreaElement[];
  resized?: (box: HTMLTextAreaElement) => void;
}

export function textBoxes(root: HTMLElement, { boxes, resized }: TextBoxOptions): MarkSurface {
  const sheets = new Map<HTMLTextAreaElement, Sheet>();
  let writing = false;
  let composing = false;
  let sizes: ResizeObserver | null = null;
  let latest: HTMLTextAreaElement | null = null;

  const starts = (): { box: HTMLTextAreaElement; start: number }[] => {
    let start = 0;
    return boxes().map((box) => {
      const here = { box, start };
      start += box.value.length + PAGE_BREAK.length;
      return here;
    });
  };
  const read = (): string =>
    boxes()
      .map((b) => b.value)
      .join(PAGE_BREAK);
  const boxAt = (index: number) => starts().findLast((s) => s.start <= index) ?? starts()[0];

  function sheetOf(box: HTMLTextAreaElement): Sheet {
    const known = sheets.get(box);
    if (known?.over.isConnected) return known;
    const over = document.createElement('div');
    over.className = 'mq-over';
    over.setAttribute('aria-hidden', 'true');
    box.after(over);
    const made = { box, over, drawn: '' };
    sheets.set(box, made);
    sizes?.observe(box);
    return made;
  }

  function lay({ box, over }: Sheet): void {
    const from = getComputedStyle(box);
    for (const name of COPIED) over.style.setProperty(name, from.getPropertyValue(name));
    over.style.boxSizing = 'border-box';
    over.style.left = `${box.offsetLeft}px`;
    over.style.top = `${box.offsetTop}px`;
    over.style.width = `${box.clientWidth + parseFloat(from.borderLeftWidth) + parseFloat(from.borderRightWidth)}px`;
    over.style.height = `${box.offsetHeight}px`;
    over.scrollTop = box.scrollTop;
    over.scrollLeft = box.scrollLeft;
  }

  function draw(lines: readonly DrawnLine[]): void {
    const now = starts();
    for (const [box, { over }] of sheets)
      if (!now.some((s) => s.box === box)) {
        over.remove();
        sheets.delete(box);
        sizes?.unobserve(box);
      }
    for (const { box, start } of now) {
      const sheet = sheetOf(box);
      const { value } = box;
      const own = lines
        .map((l) => ({ ...l, start: Math.max(0, l.start - start), end: Math.min(value.length, l.end - start) }))
        .filter((l) => l.start < l.end)
        .toSorted((a, b) => a.start - b.start);
      const drawn = JSON.stringify([value, own]);
      if (drawn !== sheet.drawn) {
        sheet.drawn = drawn;
        const parts: (string | Node)[] = [];
        let at = 0;
        for (const l of own) {
          if (l.start < at) continue;
          const span = document.createElement('span');
          span.className = `mq-line-${l.line}`;
          span.textContent = value.slice(l.start, l.end);
          parts.push(value.slice(at, l.start), span);
          at = l.end;
        }
        sheet.over.replaceChildren(...parts, `${value.slice(at)}\u200b`);
      }
      lay(sheet);
    }
  }

  function rects(span: Span): DOMRect[] {
    const place = boxAt(span.start);
    if (!place) return [];
    const { over } = sheetOf(place.box);
    const range = document.createRange();
    const walk = document.createTreeWalker(over, NodeFilter.SHOW_TEXT);
    let from = span.start - place.start;
    let to = span.end - place.start;
    let started = false;
    for (let n = walk.nextNode() as Text | null; n; n = walk.nextNode() as Text | null) {
      if (!started && from <= n.length) {
        range.setStart(n, from);
        started = true;
      }
      if (to <= n.length) {
        range.setEnd(n, to);
        break;
      }
      if (!started) from -= n.length;
      to -= n.length;
    }
    const frame = place.box.getBoundingClientRect();
    return [...range.getClientRects()].filter((r) => r.bottom > frame.top && r.top < frame.bottom);
  }

  function put(box: HTMLTextAreaElement, start: number, end: number, text: string): void {
    const follow = (at: number): number =>
      at >= end ? at + text.length - (end - start) : at > start ? start + text.length : at;
    const { selectionStart, selectionEnd, selectionDirection } = box;
    const top = box.scrollTop;
    if (document.activeElement === box) {
      box.setSelectionRange(start, end);
      const done = text ? document.execCommand?.('insertText', false, text) : document.execCommand?.('delete', false);
      if (!done) box.setRangeText(text, start, end, 'end');
    } else box.setRangeText(text, start, end, 'end');
    box.setSelectionRange(follow(selectionStart), follow(selectionEnd), selectionDirection);
    box.scrollTop = top;
  }

  return {
    root,
    read,
    holds: () => composing,
    write(edits, reviewed) {
      const { written } = applyEdits(reviewed.text, edits);
      const rows = written
        .filter((w, i) => written.findIndex((o) => o.start === w.start && o.end === w.end && o.was === w.was) === i)
        .toSorted((a, b) => a.start - b.start);
      writing = true;
      try {
        for (const w of rows) {
          const at = textIndex(read())(w.start);
          const place = boxAt(at);
          if (place) put(place.box, at - place.start, at - place.start + w.was.length, w.text);
        }
      } finally {
        writing = false;
      }
      for (const box of boxes()) resized?.(box);
      return written;
    },
    cursor() {
      const here = starts().find((s) => s.box === document.activeElement);
      return here && here.box.selectionStart === here.box.selectionEnd ? here.start + here.box.selectionStart : null;
    },
    focus(at) {
      if (!at) {
        const all = boxes();
        const back = latest && all.includes(latest) ? latest : all[0];
        back?.focus({ preventScroll: true });
        return;
      }
      const place = boxAt(at.start);
      if (!place) return;
      place.box.focus({ preventScroll: true });
      place.box.setSelectionRange(at.end - place.start, at.end - place.start);
      const [first] = rects(at);
      if (first && (first.top < 80 || first.bottom > innerHeight - 200))
        scroller(place.box).scrollBy({ top: first.top - innerHeight / 3 });
    },
    draw,
    rects,
    watch(events: SurfaceEvents) {
      const mine = (e: Event): boolean => boxes().includes(e.target as HTMLTextAreaElement);
      const on: [EventTarget, string, (e: Event) => void, boolean?][] = [
        [root, 'input', (e) => mine(e) && !writing && events.typed()],
        [root, 'compositionstart', (e) => mine(e) && (composing = true)],
        [
          root,
          'compositionend',
          (e) => {
            if (!mine(e)) return;
            composing = false;
            events.typed();
          },
        ],
        [document, 'selectionchange', () => !writing && events.moved()],
        [
          root,
          'focusin',
          (e) => {
            if (!mine(e)) return;
            latest = e.target as HTMLTextAreaElement;
            events.moved();
          },
        ],
        [root, 'focusout', (e) => mine(e) && events.moved()],
        [root, 'keydown', (e) => mine(e) && events.key(e as KeyboardEvent)],
        [
          root,
          'pointermove',
          (e) => {
            const { clientX, clientY } = e as PointerEvent;
            if (mine(e)) events.pointed(clientX, clientY);
            else events.left();
          },
        ],
        [root, 'pointerleave', () => events.left()],
        [document, 'scroll', () => events.shifted(), true],
        [window, 'resize', () => events.shifted()],
      ];
      for (const [to, name, fn, capture] of on) to.addEventListener(name, fn, capture);
      sizes = new ResizeObserver(() => events.shifted());
      for (const box of sheets.keys()) sizes.observe(box);
      return () => {
        composing = false;
        sizes?.disconnect();
        sizes = null;
        for (const [to, name, fn, capture] of on) to.removeEventListener(name, fn, capture);
        for (const { over } of sheets.values()) over.remove();
        sheets.clear();
      };
    },
  };
}

function scroller(from: HTMLElement): Element {
  for (let n = from.parentElement; n; n = n.parentElement)
    if (n.scrollHeight > n.clientHeight && /auto|scroll/.test(getComputedStyle(n).overflowY)) return n;
  return document.scrollingElement ?? document.documentElement;
}
