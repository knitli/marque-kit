// SPDX-FileCopyrightText: 2026 Knitli Inc.
//
// SPDX-License-Identifier: AGPL-3.0-only

import {
  markBeingTyped,
  paragraphAt,
  textIndex,
  type DrawnLine,
  type DrawnMark,
  type MarkSurface,
  type SurfaceEvents,
} from '@knitli/marque-kit-core/cursor';
import { applyEdits, type Span } from '@knitli/marque-kit-core/engine';
import { inks, levelOf } from '@knitli/marque-kit-core/ink';
import {
  empty,
  putIn,
  slotAt,
  slots,
  toBox,
  toText,
  strayFill,
  wholeSlots,
  deletedWith,
  withoutSlots,
  FILL,
  SLOT,
} from './slot.ts';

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
  spaces?: boolean;
  colors?: () => boolean;
}

export function textBoxes(root: HTMLElement, { boxes, resized, spaces = false, colors }: TextBoxOptions): MarkSurface {
  const sheets = new Map<HTMLTextAreaElement, Sheet>();
  let writing = false;
  let composing = false;
  let undoing = false;
  let emptied = false;
  let closed = false;
  let sizes: ResizeObserver | null = null;
  let latest: HTMLTextAreaElement | null = null;

  const starts = (): { box: HTMLTextAreaElement; start: number }[] => {
    let start = 0;
    return boxes().map((box) => {
      const here = { box, start };
      start += withoutSlots(box.value).length + PAGE_BREAK.length;
      return here;
    });
  };
  const read = (): string =>
    boxes()
      .map((b) => withoutSlots(b.value))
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

  function keepSpaces(box: HTMLTextAreaElement, start: number, lines: readonly DrawnLine[]): void {
    if (!spaces || composing || undoing || box.readOnly || box.disabled) return;
    const text = withoutSlots(box.value);
    const wanted = new Set(
      lines.flatMap((l) => (l.gap === undefined ? [] : [l.gap - start])).filter((g) => g >= 0 && g <= text.length),
    );
    const active = document.activeElement === box;
    const held = active ? paragraphAt(text, toText(box.value, box.selectionStart)) : null;
    const known = slots(box.value);
    const gone = known.filter(({ at }) => !wanted.has(at) && !(held && held.start <= at && at <= held.end));
    const busy = active && box.selectionStart !== box.selectionEnd && !slotAt(box);
    const missing = busy ? [] : [...wanted].filter((at) => !known.some((s) => s.at === at));
    if (!gone.length && !missing.length) return;
    const was = writing;
    writing = true;
    for (const { start: from } of gone.toReversed()) put(box, from, from + SLOT.length, '');
    for (const at of missing.toSorted((a, b) => b - a)) {
      const to = toBox(box.value, at);
      put(box, to, to, SLOT);
    }
    writing = was;
    resized?.(box);
  }

  function piece(text: string, name: string): HTMLElement {
    const node = document.createElement('i');
    node.className = name;
    node.textContent = text;
    return node;
  }

  function words(value: string, from: number, to: number, parts: readonly Span[], marks: readonly Span[]): Node[] {
    const colored = colors?.()
      ? marks
          .filter((m) => m.start < to && from < m.end)
          .flatMap((m) =>
            inks(value.slice(m.start, m.end)).map((i) => ({ ...i, start: m.start + i.start, end: m.start + i.end })),
          )
      : [];
    const cuts = [from, to, ...[...parts, ...colored].flatMap((s) => [s.start, s.end])]
      .filter((at) => from <= at && at <= to)
      .toSorted((a, b) => a - b);
    const out: Node[] = [];
    for (const [k, at] of cuts.entries()) {
      if (k && cuts[k - 1] === at) continue;
      const end = cuts.find((c) => c > at);
      if (end === undefined) break;
      const ink = colored.find((c) => c.start <= at && end <= c.end);
      const part = parts.some((p) => p.start <= at && end <= p.end);
      const name = [ink && `mq-ink-${ink.ink}`, part && 'mq-part'].filter(Boolean).join(' ');
      const text = value.slice(at, end);
      out.push(name ? piece(text, name) : document.createTextNode(text));
    }
    return out;
  }

  function draw(lines: readonly DrawnLine[], marks: readonly DrawnMark[] = []): void {
    const now = starts();
    for (const [box, { over }] of sheets)
      if (!now.some((s) => s.box === box)) {
        over.remove();
        box.classList.remove('mq-under');
        sheets.delete(box);
        sizes?.unobserve(box);
      }
    for (const { box, start } of now) {
      const sheet = sheetOf(box);
      keepSpaces(box, start, lines);
      const { value } = box;
      const length = withoutSlots(value).length;
      const place = <T extends Span>(s: T): T => ({
        ...s,
        start: toBox(value, Math.max(0, s.start - start), true),
        end: toBox(value, Math.min(length, s.end - start)),
      });
      const mine = (s: Span): boolean => s.start - start < length && s.end > start;
      const blanks = slots(value).map((s) => ({
        start: s.start,
        end: s.start + SLOT.length - 1,
        line: 'absent' as const,
        slot: true,
      }));
      const open = new Set(slots(value).map((s) => s.at + start));
      const own = lines
        .filter((l) => mine(l) && !(l.gap !== undefined && open.has(l.gap)))
        .map((l) => ({ ...place(l), slot: false, parts: l.parts?.map(place) ?? [] }))
        .concat(blanks.map((b) => ({ ...b, parts: [] })))
        .filter((l) => l.start < l.end)
        .toSorted((a, b) => a.start - b.start);
      const shown = marks.filter(mine).map(place);
      const painted = !!colors;
      const drawn = JSON.stringify([value, own, shown, colors?.()]);
      box.classList.toggle('mq-under', painted);
      sheet.over.classList.toggle('mq-paint', painted);
      if (drawn !== sheet.drawn) {
        sheet.drawn = drawn;
        const bands = colors?.() ? shown.filter((m) => m.banner) : [];
        const row = (from: number, to: number): Node[] => {
          const out: Node[] = [];
          let at = from;
          for (const l of own) {
            if (l.start < at || l.end > to) continue;
            const span = document.createElement('span');
            span.className = `mq-line-${l.line}${l.slot ? ' mq-slot' : ''}`;
            span.append(...words(value, l.start, l.end, l.parts, bands.some((b) => holds(b, l)) ? [] : shown));
            out.push(...words(value, at, l.start, [], shown), span);
            at = l.end;
          }
          return [...out, ...words(value, at, to, [], shown)];
        };
        const nodes: Node[] = [];
        let at = 0;
        for (const b of bands) {
          if (b.start < at || own.some((l) => l.start < b.start && b.start < l.end)) continue;
          const band = piece('', `mq-band mq-level-${levelOf(value.slice(b.start, b.end)) ?? 'none'}`);
          const inside = row(b.start, b.end);
          band.append(...(own.some((l) => holds(b, l)) ? inside : [value.slice(b.start, b.end)]));
          nodes.push(...row(at, b.start), band);
          at = b.end;
        }
        sheet.over.replaceChildren(...nodes, ...row(at, value.length), '\u200b');
      }
      lay(sheet);
    }
  }

  function rects(span: Span): DOMRect[] {
    const place = boxAt(span.start);
    if (!place) return [];
    const { box } = place;
    const { over } = sheetOf(box);
    const range = document.createRange();
    const walk = document.createTreeWalker(over, NodeFilter.SHOW_TEXT);
    let from = toBox(box.value, span.start - place.start);
    let to = toBox(box.value, span.end - place.start, span.start === span.end);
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
    const frame = box.getBoundingClientRect();
    return [...range.getClientRects()].filter((r) => r.bottom > frame.top && r.top < frame.bottom);
  }

  function put(box: HTMLTextAreaElement, start: number, end: number, text: string): boolean {
    const follow = (at: number): number =>
      at >= end ? at + text.length - (end - start) : at > start ? start + text.length : at;
    const { selectionStart, selectionEnd, selectionDirection } = box;
    const top = box.scrollTop;
    let done = false;
    if (document.activeElement === box) {
      box.setSelectionRange(start, end);
      done = !!(text ? document.execCommand?.('insertText', false, text) : document.execCommand?.('delete', false));
    }
    if (!done) box.setRangeText(text, start, end, 'end');
    box.setSelectionRange(follow(selectionStart), follow(selectionEnd), selectionDirection);
    box.scrollTop = top;
    return done;
  }

  function enter(box: HTMLTextAreaElement, edges: boolean): void {
    const { selectionStart: at, selectionEnd } = box;
    if (at !== selectionEnd) return;
    const space = slots(box.value).find(({ start }) =>
      edges ? start <= at && at <= start + FILL.length + 2 : start + 1 < at && at < start + 1 + FILL.length,
    );
    if (space) putIn(box, space.start);
  }

  function instead(e: InputEvent): void {
    const box = e.target as HTMLTextAreaElement;
    const { value } = box;
    const reach = deletedWith(value, box.selectionStart, box.selectionEnd, e.inputType);
    if (reach) box.setSelectionRange(reach.start, reach.end);
    if (!slotAt(box)) {
      const whole = wholeSlots(value, box.selectionStart, box.selectionEnd);
      if (whole.start !== box.selectionStart || whole.end !== box.selectionEnd)
        box.setSelectionRange(whole.start, whole.end);
    }
    const pasted = e.inputType.startsWith('insertFrom') && (e.data ?? e.dataTransfer?.getData('text/plain'))?.trim();
    const inFront = ({ start }: { start: number }): boolean =>
      start === box.selectionStart && start === box.selectionEnd;
    const space = slotAt(box) ?? (pasted && pasted.startsWith('(') && slots(value).find(inFront));
    if (space && pasted) {
      const inside = space.start + 1;
      box.setSelectionRange(
        pasted.startsWith('(') ? space.start : inside,
        inside + FILL.length + (pasted.includes(')') ? 1 : 0),
      );
      return;
    }
    const { selectionStart, selectionEnd } = box;
    emptied = e.inputType.startsWith('delete') && !!slotAt(box);
    const spaced = e.data === ' ' && closed && value.startsWith(') ', selectionStart - 1);
    closed = false;
    if (spaced) {
      e.preventDefault();
      return box.setSelectionRange(selectionStart + 1, selectionStart + 1);
    }
    const before = selectionStart === selectionEnd && slots(value).find(({ start }) => start === selectionStart);
    if (before && e.inputType === 'insertText' && e.data?.trim()) {
      putIn(box, before.start);
      if (e.data !== '(') return;
    }
    if (e.data === '(' && slotAt(box)) return e.preventDefault();
    if (e.data !== ')' || value[selectionEnd] !== ')') return;
    const at = toText(value, selectionStart);
    const mark = markBeingTyped(withoutSlots(value), at);
    if (!slotAt(box) && !(mark?.closed && mark.end === at + 1)) return;
    e.preventDefault();
    closed = true;
    box.setSelectionRange(selectionEnd + 1, selectionEnd + 1);
  }

  function tidy(box: HTMLTextAreaElement): void {
    writing = true;
    try {
      for (const { start, end } of strayFill(box.value).toReversed()) put(box, start, end, '');
      const at = box.selectionStart;
      const beside = slots(box.value).find(
        ({ start }) =>
          (at === start && box.value[at - 1] === '(') || (start + SLOT.length === at - 1 && box.value[at - 1] === '('),
      );
      if (beside) put(box, beside.start, beside.start + SLOT.length, '');
      else if (emptied && empty(box)) put(box, at - 1, at + (box.value[at + 1] === ' ' ? 2 : 1), '');
    } finally {
      writing = emptied = false;
    }
  }

  function copied(e: ClipboardEvent): void {
    const box = e.target as HTMLTextAreaElement;
    const { selectionStart: from, selectionEnd: to, value } = box;
    if (!slots(value).some((s) => from < s.start + SLOT.length && s.start < to)) return;
    e.preventDefault();
    e.clipboardData?.setData('text/plain', withoutSlots(value).slice(toText(value, from), toText(value, to)));
    if (e.type !== 'cut') return;
    const whole = wholeSlots(value, from, to);
    if (!put(box, whole.start, whole.end, ''))
      box.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'deleteByCut' }));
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
          if (!place) continue;
          const { box } = place;
          const from = at - place.start;
          const to = from + w.was.length;
          for (const s of slots(box.value).toReversed())
            if (from <= s.at && s.at <= to) put(box, s.start, s.start + SLOT.length, '');
          put(box, toBox(box.value, from, true), toBox(box.value, to, true), w.text);
        }
      } finally {
        writing = false;
      }
      for (const box of boxes()) resized?.(box);
      return written;
    },
    cursor() {
      const here = starts().find((s) => s.box === document.activeElement);
      if (!here || (here.box.selectionStart !== here.box.selectionEnd && !slotAt(here.box))) return null;
      return here.start + toText(here.box.value, here.box.selectionStart);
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
      const space = slots(place.box.value).find((s) => at.start <= s.at + place.start && s.at + place.start <= at.end);
      if (space) putIn(place.box, space.start);
      else {
        const end = toBox(place.box.value, at.end - place.start);
        place.box.setSelectionRange(end, end);
      }
      const [first] = rects(at);
      if (first && (first.top < 80 || first.bottom > innerHeight - 200))
        scroller(place.box).scrollBy({ top: first.top - innerHeight / 3 });
    },
    draw,
    rects,
    watch(events: SurfaceEvents) {
      const mine = (e: Event): boolean => boxes().includes(e.target as HTMLTextAreaElement);
      const on: [EventTarget, string, (e: Event) => void, boolean?][] = [
        [root, 'beforeinput', (e) => mine(e) && !writing && spaces && instead(e as InputEvent)],
        [
          root,
          'input',
          (e) => {
            if (!mine(e) || writing) return;
            undoing = /^history/.test((e as InputEvent).inputType ?? '');
            if (spaces && !composing) tidy(e.target as HTMLTextAreaElement);
            events.typed();
          },
        ],
        [root, 'copy', (e) => mine(e) && spaces && copied(e as ClipboardEvent)],
        [root, 'cut', (e) => mine(e) && spaces && copied(e as ClipboardEvent)],
        [root, 'click', (e) => mine(e) && spaces && enter(e.target as HTMLTextAreaElement, true)],
        [root, 'compositionstart', (e) => mine(e) && (composing = true)],
        [
          root,
          'compositionend',
          (e) => {
            if (!mine(e)) return;
            composing = false;
            if (spaces) tidy(e.target as HTMLTextAreaElement);
            events.typed();
          },
        ],
        [
          document,
          'selectionchange',
          () => {
            if (writing) return;
            const box = boxes().find((b) => b === document.activeElement);
            if (box && spaces && !composing) enter(box, false);
            events.moved();
          },
        ],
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
        writing = true;
        for (const { box, over } of sheets.values()) {
          over.remove();
          box.classList.remove('mq-under');
          for (const { start } of slots(box.value).toReversed()) put(box, start, start + SLOT.length, '');
        }
        writing = false;
        sheets.clear();
      };
    },
  };
}

const holds = (a: Span, b: Span): boolean => a.start <= b.start && b.end <= a.end;

function scroller(from: HTMLElement): Element {
  for (let n = from.parentElement; n; n = n.parentElement)
    if (n.scrollHeight > n.clientHeight && /auto|scroll/.test(getComputedStyle(n).overflowY)) return n;
  return document.scrollingElement ?? document.documentElement;
}
