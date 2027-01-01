// SPDX-FileCopyrightText: 2026 Knitli Inc.
//
// SPDX-License-Identifier: AGPL-3.0-only

import type { Span } from '@knitli/marque-kit-core/engine';

export const FILL = '\u2060\u2007\u2007\u2007\u2007\u2007\u2007\u2060';
export const SLOT: string = `(${FILL}) `;
const PIECES = /\u2060[\u2007\u2060]*|\u2007+\u2060/g;

export interface Slot {
  start: number;
  at: number;
}

export function slots(value: string): Slot[] {
  const out: Slot[] = [];
  for (let from = value.indexOf(SLOT); from >= 0; from = value.indexOf(SLOT, from + SLOT.length))
    out.push({ start: from, at: from - out.length * SLOT.length });
  return out;
}

export const withoutSlots = (value: string): string => value.replaceAll(SLOT, '');

export function toText(value: string, index: number): number {
  let cut = 0;
  for (const { start, at } of slots(value)) {
    if (index <= start) break;
    if (index < start + SLOT.length) return at;
    cut += SLOT.length;
  }
  return index - cut;
}

export function toBox(value: string, index: number, past = false): number {
  const before = slots(value).filter(({ at }) => at < index || (past && at === index)).length;
  return index + before * SLOT.length;
}

export function wholeSlots(value: string, from: number, to: number): Span {
  const cut = from < to ? slots(value).filter((s) => from < s.start + SLOT.length && s.start < to) : [];
  return {
    start: Math.min(from, ...cut.map((s) => s.start)),
    end: Math.max(to, ...cut.map((s) => s.start + SLOT.length)),
  };
}

export function deletedWith(value: string, at: number, to: number, how: string): Span | null {
  if (at !== to || !how.startsWith('delete')) return null;
  const back = how.endsWith('Backward');
  const slot = slots(value).find(({ start }) =>
    back ? start < at && at <= start + SLOT.length : start <= at && at < start + SLOT.length,
  );
  if (!slot) return null;
  const end = slot.start + SLOT.length;
  return back
    ? { start: Math.max(0, slot.start - 1), end }
    : { start: slot.start, end: Math.min(value.length, end + 1) };
}

export function strayFill(value: string): Span[] {
  const whole = slots(value);
  return [...value.matchAll(PIECES)]
    .map((m) => ({ start: m.index, end: m.index + m[0].length }))
    .filter((s) => !whole.some((w) => w.start < s.start && s.end < w.start + SLOT.length));
}

export function slotAt({ value, selectionStart, selectionEnd }: HTMLTextAreaElement): Slot | null {
  return slots(value).find(({ start }) => start < selectionStart && selectionEnd <= start + 1 + FILL.length) ?? null;
}

export function putIn(box: HTMLTextAreaElement, start: number): void {
  box.setSelectionRange(start + 1, start + 1 + FILL.length);
}

export const empty = ({ value, selectionStart: at }: HTMLTextAreaElement): boolean =>
  value[at - 1] === '(' && value[at] === ')';
