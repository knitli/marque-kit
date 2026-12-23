// SPDX-FileCopyrightText: 2026 Knitli Inc.
//
// SPDX-License-Identifier: AGPL-3.0-only

/// <reference types="office-js" />

/** Reads and writes the open Word document. What to write is decided in document.ts; this only does it. */

import type { WrittenEdit } from '@knitli/marque-kit-core/engine';
import { made, says, type Line, type Part, type Planned } from './document.ts';

/** Word's search takes at most 255 characters. */
const LONGEST = 255;
/** In Word's search, "^" starts a code. */
const literal = (s: string): string => s.replaceAll('^', '^^');

interface Opened {
  parts: Part[];
  bodies: Word.Body[];
  paragraphs: Word.Paragraph[][];
}

async function open(ctx: Word.RequestContext): Promise<Opened> {
  const sections = ctx.document.sections.load('items');
  await ctx.sync();
  const found = sections.items.flatMap((s, section) => [
    { section, kind: 'header' as const, body: s.getHeader('Primary') },
    { section, kind: 'body' as const, body: s.body },
    { section, kind: 'footer' as const, body: s.getFooter('Primary') },
  ]);
  const lists = found.map(({ body }) => body.paragraphs.load('items/text'));
  await ctx.sync();
  return {
    parts: found.map(({ section, kind }, i) => ({ section, kind, paragraphs: lists[i]!.items.map((p) => p.text) })),
    bodies: found.map((f) => f.body),
    paragraphs: lists.map((l) => l.items),
  };
}

export const readWord = (): Promise<Part[]> => Word.run(async (ctx) => (await open(ctx)).parts);

/**
 * Make the changes, if the document still says what they were planned on. Gives back what went in: nothing when the
 * document has changed, or when it does not say afterwards what it should.
 */
export const writeWord = (was: readonly Part[], planned: readonly Planned[]): Promise<WrittenEdit[]> =>
  Word.run(async (ctx) => {
    const now = await open(ctx);
    if (!says(now.parts, was)) return [];
    const at = (l: Line): Word.Paragraph => now.paragraphs[l.part]![l.paragraph]!;
    // Every place is found before anything is written, because Word keeps a found place right while the text moves.
    const ready = planned.map(({ change: c }) => {
      const text = c.do === 'replace' ? c.find : c.do === 'insert' ? c.after : '';
      return text && text.length <= LONGEST
        ? (at(c as Line)
            .search(literal(text), { matchCase: true })
            .load('items') as Word.RangeCollection)
        : null;
    });
    await ctx.sync();
    const did = planned.filter(({ change: c }, i) => {
      const place = ready[i]?.items[c.do === 'replace' ? c.nth : 0];
      switch (c.do) {
        case 'replace':
          place?.insertText(c.text, 'Replace');
          return !!place;
        case 'insert':
          if (!c.after) at(c).insertText(c.text, 'Start');
          else place?.insertText(c.text, 'End');
          return !c.after || !!place;
        case 'add': {
          const [first = '', ...rest] = c.texts;
          let last: Word.Paragraph;
          if (c.where === 'Into') {
            last = now.bodies[c.part]!.paragraphs.getFirst();
            last.insertText(first, 'Replace');
          } else last = at(c).insertParagraph(first, c.where);
          if (now.parts[c.part]!.kind !== 'body') last.alignment = 'Centered';
          for (const text of rest) last = last.insertParagraph(text, 'After');
          return true;
        }
        case 'remove':
          for (const l of c.lines)
            // Word won't take out a header's only paragraph, but it will empty it.
            if (now.paragraphs[l.part]!.length === 1) at(l).insertText('', 'Replace');
            else at(l).delete();
          return true;
      }
    });
    await ctx.sync();
    const want = made(was, did);
    return says((await open(ctx)).parts, want.parts) ? want.written : [];
  });

/** Select a place, or put the cursor at the start of its paragraph when nothing is written there. */
export const selectWord = (was: readonly Part[], place: Line & { text: string; nth: number }): Promise<void> =>
  Word.run(async (ctx) => {
    const now = await open(ctx);
    const p = now.paragraphs[place.part]?.[place.paragraph];
    if (!p || !says(now.parts, was)) return;
    const hits =
      place.text && place.text.length <= LONGEST
        ? p.search(literal(place.text), { matchCase: true }).load('items')
        : null;
    if (hits) await ctx.sync();
    if (place.text) (hits?.items[place.nth] ?? p).select();
    else p.getRange('Start').select();
    await ctx.sync();
  });

/** The document, and the body paragraph the cursor is in. */
export const cursorWord = (): Promise<{ parts: Part[]; line: Line | null }> =>
  Word.run(async (ctx) => {
    const { parts, paragraphs } = await open(ctx);
    const selection = ctx.document.getSelection();
    // shortcut: one comparison a paragraph. Word can't compare places in different parts, so only the body follows.
    const where = parts.flatMap((p, part) =>
      p.kind === 'body'
        ? paragraphs[part]!.map((x, paragraph) => ({
            line: { part, paragraph },
            is: x.getRange('Whole').compareLocationWith(selection),
          }))
        : [],
    );
    let line: Line | null = null;
    try {
      await ctx.sync();
      line = where.find(({ is }) => ['Contains', 'Equal', 'ContainsStart'].includes(is.value))?.line ?? null;
    } catch {
      // The cursor is in a header or a footer.
    }
    return { parts, line };
  });

/** What the text Marque reads leaves out or may double, for the person to know. */
export const unreadWord = (): Promise<{ ownPages: boolean; tracked: boolean }> =>
  Word.run(async (ctx) => {
    const sections = ctx.document.sections.load('items');
    await ctx.sync();
    const own = sections.items.flatMap((s) =>
      (['FirstPage', 'EvenPages'] as const).flatMap((t) => [s.getHeader(t).load('text'), s.getFooter(t).load('text')]),
    );
    await ctx.sync();
    const ownPages = own.some((b) => b.text.trim());
    if (!Office.context.requirements.isSetSupported('WordApi', '1.6')) return { ownPages, tracked: false };
    const changes = ctx.document.body.getTrackedChanges().load('items');
    await ctx.sync();
    return { ownPages, tracked: changes.items.length > 0 };
  });
