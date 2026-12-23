// SPDX-FileCopyrightText: 2026 Knitli Inc.
//
// SPDX-License-Identifier: AGPL-3.0-only

/**
 * A Word document as the text Marque reads, and Marque's edits as changes to Word's paragraphs. Pure: word-host.ts
 * does the reading and writing.
 *
 * Marque reads pages, each with a banner line at its top and bottom. Word keeps those lines in the header and footer,
 * which repeat on every page of a section. So each section is read as one page: its header, its body, its footer,
 * with a form feed between sections.
 */

import type { TextEdit, WrittenEdit } from '@knitli/marque-kit-core/engine';
import { locate, paragraphAt } from './locate.ts';

export interface Part {
  section: number;
  kind: 'header' | 'body' | 'footer';
  /** Each paragraph's text as Word gives it. */
  paragraphs: string[];
  /** The first part with the very same content, when Word links this header or footer to an earlier section's. */
  shared?: number;
}

/** One paragraph: which part it is in, and which of that part's paragraphs it is. */
export interface Line {
  part: number;
  paragraph: number;
}

/** What one edit does in Word. */
export type Change =
  /** Write over the `nth` place in a paragraph that says `find`. */
  | (Line & { do: 'replace'; find: string; nth: number; text: string })
  /** Write after a paragraph's first `after` characters. */
  | (Line & { do: 'insert'; after: string; text: string })
  /** Add whole paragraphs beside one, or in a part that is empty. */
  | (Line & { do: 'add'; where: 'Before' | 'After' | 'Into'; texts: string[] })
  /** Write over whole paragraphs, one text each. */
  | (Line & { do: 'rewrite'; texts: string[] })
  /** Take whole paragraphs out. */
  | (Line & { do: 'remove'; count: number });

export interface Planned {
  edit: TextEdit;
  change: Change;
}

const encoder = new TextEncoder();
const bytes = (s: string): number => encoder.encode(s).length;
const blank = (p: Part): boolean => p.paragraphs.every((t) => !t.trim());

/** Word's own break characters, each as one byte Marque can read, so offsets still match. Marque's page is a section
 *  here, so a page break inside one is only a space. */
const plain = (s: string): string => s.replaceAll('\f', ' ').replaceAll('\v', '\n');

/** The paragraphs Marque reads, in order. Empty ones in a header or footer are left out. */
const lines = (parts: readonly Part[]): Line[] =>
  parts.flatMap((p, part) =>
    blank(p)
      ? []
      : p.paragraphs.flatMap((t, paragraph) => (p.kind === 'body' || t.trim() ? [{ part, paragraph }] : [])),
  );
const words = (parts: readonly Part[], l: Line): string => parts[l.part]!.paragraphs[l.paragraph]!;

/** The text Marque reads. */
export function textOf(parts: readonly Part[]): string {
  let out = '';
  let section: number | null = null;
  for (const l of lines(parts)) {
    const now = parts[l.part]!.section;
    out += (section === null ? '' : now === section ? '\n' : '\f') + plain(words(parts, l));
    section = now;
  }
  return out;
}

/** Where a span of that text is in Word, or null when it isn't inside one paragraph. */
export function find(
  parts: readonly Part[],
  { start, end }: { start: number; end: number },
): (Line & { text: string; nth: number }) | null {
  const all = lines(parts);
  const at = locate(
    all.map((l) => words(parts, l)),
    [start, end],
  );
  return at && { ...all[at.paragraph]!, text: at.text, nth: at.nth };
}

/** Where a paragraph starts in that text, or null when Marque doesn't read it. */
export function startOf(parts: readonly Part[], line: Line): number | null {
  let at = 0;
  for (const l of lines(parts)) {
    if (l.part === line.part && l.paragraph === line.paragraph) return at;
    at += bytes(words(parts, l)) + 1;
  }
  return null;
}
/** The paragraph an offset of that text is in. */
export const lineAt = (parts: readonly Part[], offset: number): Line | null => {
  const all = lines(parts);
  return (
    all[
      paragraphAt(
        all.map((l) => words(parts, l)),
        offset,
      )
    ] ?? null
  );
};

/** What each edit does in Word. One that Word can't make is left out. */
export function plan(parts: readonly Part[], edits: readonly TextEdit[]): Planned[] {
  let from = 0;
  const planned = edits
    .toSorted((a, b) => a.start - b.start || a.end - b.end)
    .flatMap((edit) => {
      if (edit.start < from) return [];
      const change = changeFor(parts, edit);
      if (!change) return [];
      from = edit.end;
      return [{ edit, change }];
    });
  // One header can serve several sections. A change to it has to be right for all of them, or it isn't made.
  const root = (part: number): number => parts[part]!.shared ?? part;
  const wants = (part: number): string =>
    JSON.stringify(planned.filter((p) => p.change.part === part).map((p) => ({ ...p.change, part: root(part) })));
  return planned.filter(({ change: { part } }) =>
    parts.every((_, other) => root(other) !== root(part) || wants(other) === wants(part)),
  );
}

function changeFor(parts: readonly Part[], edit: TextEdit): Change | null {
  const { start, end, text } = edit;
  if (start === end && text.includes('\n')) return addition(parts, edit);
  const at = find(parts, edit);
  if (!at) return whole(parts, edit);
  if (text.includes('\n') || /[\v\f]/.test(at.text)) return null;
  if (start < end) return { do: 'replace', part: at.part, paragraph: at.paragraph, find: at.text, nth: at.nth, text };
  const line = lineAt(parts, start)!;
  const into = encoder.encode(words(parts, line)).subarray(0, start - startOf(parts, line)!);
  return { do: 'insert', ...line, after: new TextDecoder().decode(into), text };
}

/** New paragraphs: a banner line goes in the header or footer, and anything else in the body. */
function addition(parts: readonly Part[], { id, start, text }: TextEdit): Change | null {
  const near = lineAt(parts, start);
  if (!near) return null;
  const texts = text.split('\n').filter((t) => t.trim());
  const foot = text.startsWith('\n');
  const { section } = parts[near.part]!;
  const at = (kind: Part['kind']): number => parts.findIndex((p) => p.section === section && p.kind === kind);
  if (/^(banner|edge)/.test(id)) {
    const part = at(foot ? 'footer' : 'header');
    if (part < 0) return null;
    if (blank(parts[part]!)) return { do: 'add', part, paragraph: 0, where: 'Into', texts };
    const paragraph = foot ? parts[part]!.paragraphs.findLastIndex((t) => t.trim()) : 0;
    return { do: 'add', part, paragraph, where: foot ? 'After' : 'Before', texts };
  }
  // The authority block goes on the first page. Word doesn't say where that page ends, so it goes at its start.
  const part = at('body');
  return part < 0 || blank(parts[part]!) ? null : { do: 'add', part, paragraph: 0, where: 'Before', texts };
}

/** Whole paragraphs and the break beside them: added lines taken back, or written again with newer words. */
function whole(parts: readonly Part[], { start, end, text }: TextEdit): Change | null {
  // The break is before the lines or after them. An empty paragraph on its far side is not part of the edit.
  const read = encoder.encode(textOf(parts));
  const breaks = (at: number): boolean => read[at] === 0x0a || read[at] === 0x0c;
  const from = breaks(start) ? start + 1 : start;
  const to = from === start ? end - 1 : end;
  if (from === start && !breaks(to)) return null;
  const spans = lines(parts).map((l) => {
    const at = startOf(parts, l)!;
    return { l, at, end: at + bytes(words(parts, l)) };
  });
  const own = spans.filter((x) => x.at >= from && x.end <= to);
  if (own[0]?.at !== from || own.at(-1)!.end !== to) return null;
  const all = own.map((x) => x.l);
  const first = all[0]!;
  // One run of paragraphs in one part, so a count says which.
  if (all.some((l, i) => l.part !== first.part || l.paragraph !== first.paragraph + i)) return null;
  const texts = text.split('\n').filter((t) => t.trim());
  if (!texts.length) return { do: 'remove', ...first, count: all.length };
  return texts.length === all.length ? { do: 'rewrite', ...first, texts } : null;
}

type Piece = { text: string; by?: Planned };

/** The document with the changes in, and where each one's text now stands. */
export function made(parts: readonly Part[], planned: readonly Planned[]): { parts: Part[]; written: WrittenEdit[] } {
  // Each paragraph as it was read, with what is added beside it, so one change never moves another's place.
  const slots = parts.map((p) =>
    p.paragraphs.map((text) => ({
      before: [] as Piece[][],
      self: [{ text }] as Piece[] | null,
      after: [] as Piece[][],
    })),
  );
  const read = textOf(parts);
  const slice = (s: number, e: number): string => new TextDecoder().decode(encoder.encode(read).subarray(s, e));
  // From the end, so a place inside a paragraph holds until its own change is in.
  for (const by of planned.toReversed()) {
    const { change: c } = by;
    const list = slots[c.part]!;
    const slot = list[c.paragraph]!;
    if (c.do === 'remove') {
      for (const gone of list.slice(c.paragraph, c.paragraph + c.count)) gone.self = null;
    } else if (c.do === 'rewrite') {
      for (const [i, text] of c.texts.entries()) list[c.paragraph + i]!.self = [{ text, by }];
    } else if (c.do === 'add') {
      const added = c.texts.map((text): Piece[] => [{ text, by }]);
      if (c.where === 'Before') slot.before.unshift(...added);
      else if (c.where === 'After') slot.after.push(...added);
      else [slot.self, ...slot.after] = added as [Piece[], ...Piece[][]];
    } else {
      const was = c.do === 'replace' ? c.find : '';
      const old = words(parts, c);
      let at = c.do === 'insert' ? c.after.length : old.indexOf(was);
      if (c.do === 'replace') for (let n = 0; n < c.nth; n++) at = old.indexOf(was, at + 1);
      const [first, ...rest] = slot.self!;
      slot.self = [
        { text: first!.text.slice(0, at) },
        { text: c.text, by },
        { text: first!.text.slice(at + was.length) },
        ...rest,
      ];
    }
  }
  const next = slots.map((list) => {
    const kept = list.flatMap(({ before, self, after }) => [...before, ...(self ? [self] : []), ...after]);
    return kept.length ? kept : [[{ text: '' }]];
  });
  const after = parts.map((p, i) => ({ ...p, paragraphs: next[i]!.map((l) => l.map((x) => x.text).join('')) }));
  const written: WrittenEdit[] = [];
  const added = new Map<Planned, WrittenEdit>();
  for (const l of lines(after)) {
    let at = startOf(after, l)!;
    for (const { text, by } of next[l.part]![l.paragraph]!) {
      if (by) {
        const { edit, change } = by;
        const row = { id: edit.id, start: at, end: at + bytes(text), text, was: slice(edit.start, edit.end) };
        const group = added.get(by);
        if (change.do !== 'add' && change.do !== 'rewrite') written.push(row);
        else if (group) {
          // Paragraphs added together are one piece of text, with the break that sets them apart.
          const before = group.text.endsWith('\n');
          group.end = row.end + (before ? 1 : 0);
          group.text += before ? `${text}\n` : `\n${text}`;
        } else {
          const after =
            change.do === 'rewrite'
              ? edit.text.startsWith('\n')
              : parts[l.part]!.kind === 'footer' || change.where === 'After';
          Object.assign(row, after ? { start: at - 1, text: `\n${text}` } : { end: row.end + 1, text: `${text}\n` });
          written.push(row);
          added.set(by, row);
        }
      }
      at += bytes(text);
    }
  }
  return { parts: after, written };
}

/** Is this the very same document, down to its empty paragraphs? Then a place planned on one is right on the other. */
export const same = (a: readonly Part[], b: readonly Part[]): boolean => JSON.stringify(a) === JSON.stringify(b);
