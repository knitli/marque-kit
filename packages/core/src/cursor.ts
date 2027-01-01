// SPDX-FileCopyrightText: 2026 Knitli Inc.
//
// SPDX-License-Identifier: AGPL-3.0-only

import type { Review, Span, TextEdit, WrittenEdit } from './engine.ts';

export interface TypedMark extends Span {
  closed: boolean;
}

const PLACE = /^[ \t]*(?:(?:\(?\d{1,3}[.)]|[-*•])[ \t]+)?/;
const LEAD = /^[ \t]*(?:(?:\(?\d{1,3}[.)]|[-*•])[ \t]+)?$/;
const PORTION_SO_FAR = /^[A-Z0-9 /,-]*$/;
const SMALL_LETTERS_SO_FAR = /^(?=.*\/\/)[a-z0-9 /,-]{1,60}$/i;
const BANNER_SO_FAR = /^(?=.*[A-Z])[A-Z0-9 /,()-]+$/;
const AUTHORITY_LINE = /^[ \t]*(?:Classified By|Derived From|Reason|Declassify On)[ \t]*:/i;
const BREAK = /[\n\f\r]/;

export function paragraphAt(text: string, at: number): Span {
  let start = at;
  while (start > 0 && !BREAK.test(text[start - 1]!)) start--;
  let end = at;
  while (end < text.length && !BREAK.test(text[end]!)) end++;
  return { start, end };
}

export function markPlace(text: string, at: number): number {
  const line = paragraphAt(text, at);
  return line.start + PLACE.exec(text.slice(line.start, line.end))![0].length;
}

export function markBeingTyped(text: string, cursor: number): TypedMark | null {
  const line = paragraphAt(text, cursor);
  const before = text.slice(line.start, cursor);
  const open = before.lastIndexOf('(');
  if (open > before.lastIndexOf(')')) {
    const inside = before.slice(open + 1);
    const leads = LEAD.test(before.slice(0, open));
    if (!((leads && PORTION_SO_FAR.test(inside)) || SMALL_LETTERS_SO_FAR.test(inside))) return null;
    const after = text.slice(cursor, line.end);
    const close = after.indexOf(')');
    const closed = close >= 0 && PORTION_SO_FAR.test(after.slice(0, close).toUpperCase());
    return { start: line.start + open, end: closed ? cursor + close + 1 : cursor, closed };
  }
  const whole = text.slice(line.start, line.end);
  if (whole.startsWith('(') || !(BANNER_SO_FAR.test(whole) || AUTHORITY_LINE.test(whole))) return null;
  return { ...line, closed: false };
}

const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { ignoreBOM: true });

export function textIndex(text: string): (byte: number) => number {
  const bytes = encoder.encode(text);
  if (bytes.length === text.length) return (byte) => byte;
  return (byte) => decoder.decode(bytes.subarray(0, byte)).length;
}

export type Line = 'unfinished' | 'must-act' | 'can-act' | 'changed' | 'absent' | 'unsure';
export interface Offer {
  text: string;
  choose(): void;
}
export interface DrawnLine extends Span {
  line: Line;
  offers?: readonly Offer[];
  parts?: readonly Span[];
  gap?: number;
}
export interface DrawnMark extends Span {
  banner: boolean;
}

export interface SurfaceEvents {
  typed(): void;
  moved(): void;
  key(event: KeyboardEvent): void;
  pointed(x: number, y: number): void;
  left(): void;
  shifted(): void;
}

export interface MarkSurface {
  readonly root: HTMLElement;
  readonly popups?: boolean;
  read(): string;
  load?(): Promise<string>;
  holds?(): boolean;
  write(edits: TextEdit[], reviewed: Review): WrittenEdit[] | Promise<WrittenEdit[]>;
  cursor(): number | null;
  focus(at?: Span): void;
  draw(lines: readonly DrawnLine[], marks?: readonly DrawnMark[]): void;
  rects(span: Span): DOMRect[];
  watch(events: SurfaceEvents): () => void;
}
