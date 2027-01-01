// SPDX-FileCopyrightText: 2026 Knitli Inc.
//
// SPDX-License-Identifier: AGPL-3.0-only

import type { Span } from './engine.ts';
import { bare, layers, tokens } from './marking.ts';

export type Level = 'ts-sci' | 'ts' | 's' | 'c' | 'r' | 'u';
export type Ink = Level | 'release' | 'owner' | 'control' | 'quiet';
export interface InkSpan extends Span {
  ink: Ink;
}

const LEVELS: Readonly<Record<string, Exclude<Level, 'ts-sci'>>> = {
  'JOINT TOP SECRET': 'ts',
  'COSMIC TOP SECRET': 'ts',
  'TOP SECRET': 'ts',
  CTS: 'ts',
  TS: 'ts',
  'NATO SECRET': 's',
  SECRET: 's',
  NS: 's',
  S: 's',
  'NATO CONFIDENTIAL': 'c',
  CONFIDENTIAL: 'c',
  NC: 'c',
  C: 'c',
  'NATO RESTRICTED': 'r',
  RESTRICTED: 'r',
  NR: 'r',
  R: 'r',
  'NATO UNCLASSIFIED': 'u',
  UNCLASSIFIED: 'u',
  NU: 'u',
  U: 'u',
};
const COMPARTMENT = /^(?:HCS|SI|TK|KLM|RSV|MVL)(?:-|$)/;
const RELEASE = /^(?:REL TO|REL|RELIDO|NOFORN|NF|DISPLAY ONLY|EYES ONLY|ORCON|OC)(?:$|-)/;
const OWNER = /^(?:FGI|JOINT)$/;

const words = (layer: string): string[] => tokens(layer).map(bare);

export function levelOf(marking: string): Level | null {
  const all = layers(marking).map(words);
  const level = all
    .slice(0, 1)
    .flat()
    .map((w) => LEVELS[w])
    .find((l) => l !== undefined);
  if (
    level === 'ts' &&
    all
      .slice(1)
      .flat()
      .some((w) => COMPARTMENT.test(w))
  )
    return 'ts-sci';
  return level ?? null;
}

export function inks(marking: string): InkSpan[] {
  const out: InkSpan[] = [];
  let at = 0;
  const put = (text: string, ink: Ink): void => {
    if (!text) return;
    const last = out.at(-1);
    if (last?.ink === ink) last.end += text.length;
    else out.push({ start: at, end: at + text.length, ink });
    at += text.length;
  };
  for (const [index, layer] of layers(marking).entries()) {
    const own = words(layer);
    const list: Ink | null = own.some((w) => OWNER.test(w))
      ? 'owner'
      : own.some((w) => /^(?:REL TO|DISPLAY ONLY)$/.test(w))
        ? 'release'
        : null;
    for (const token of tokens(layer)) {
      const word = bare(token);
      const from = word ? token.indexOf(word) : token.length;
      const level = index === 0 ? LEVELS[word] : undefined;
      put(token.slice(0, from), 'quiet');
      put(word, level ?? (RELEASE.test(word) ? 'release' : (list ?? (index === 0 ? 'owner' : 'control'))));
      put(token.slice(from + word.length), 'quiet');
    }
  }
  return out;
}

const PIECE = /[\p{L}\p{N}-]+|\s|[^\p{L}\p{N}\s-]/gu;

export function changedParts(was: string, now: string): Span[] {
  const a = was.match(PIECE) ?? [];
  const b = now.match(PIECE) ?? [];
  const same = Array.from({ length: a.length + 1 }, () => new Uint16Array(b.length + 1));
  for (let i = a.length - 1; i >= 0; i--)
    for (let j = b.length - 1; j >= 0; j--)
      same[i]![j] = a[i] === b[j] ? same[i + 1]![j + 1]! + 1 : Math.max(same[i + 1]![j]!, same[i]![j + 1]!);
  const out: Span[] = [];
  const put = (start: number, end: number): void => {
    const last = out.at(-1);
    if (!last || last.end !== start) out.push({ start, end });
    else last.end = end;
  };
  let i = 0;
  let j = 0;
  let at = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) {
      at += b[j]!.length;
      i++;
      j++;
    } else if (j < b.length && (i === a.length || same[i]![j + 1]! >= same[i + 1]![j]!)) {
      put(at, at + b[j]!.length);
      at += b[j]!.length;
      j++;
    } else {
      put(at, at);
      i++;
    }
  }
  return out;
}
