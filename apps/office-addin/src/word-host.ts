// SPDX-FileCopyrightText: 2026 Knitli Inc.
//
// SPDX-License-Identifier: AGPL-3.0-only

/// <reference types="office-js" />

import type { WrittenEdit } from '@knitli/marque-kit-core/engine';
import { made, same, textOf, type Line, type Part, type Planned } from './document.ts';

const LONGEST = 255;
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
  const parts = found.map(({ section, kind }, i): Part => ({
    section,
    kind,
    paragraphs: lists[i]!.items.map((p) => p.text),
  }));
  const linked = found.flatMap(({ section, kind, body }, i) =>
    section > 0 && kind !== 'body' && same([{ ...parts[i]!, section: 0 }], [{ ...parts[i - 3]!, section: 0 }])
      ? [{ i, is: body.getRange('Whole').compareLocationWith(found[i - 3]!.body.getRange('Whole')) }]
      : [],
  );
  if (linked.length) await ctx.sync();
  for (const { i, is } of linked) if (is.value === 'Equal') parts[i]!.shared = parts[i - 3]!.shared ?? i - 3;
  return {
    parts,
    bodies: found.map((f) => f.body),
    paragraphs: lists.map((l) => l.items),
  };
}

export const readWord = (): Promise<Part[]> => Word.run(async (ctx) => (await open(ctx)).parts);

export const writeWord = (was: readonly Part[], planned: readonly Planned[]): Promise<WrittenEdit[]> =>
  Word.run(async (ctx) => {
    const now = await open(ctx);
    if (!same(now.parts, was)) return [];
    const at = (l: Line): Word.Paragraph => now.paragraphs[l.part]![l.paragraph]!;
    const ready = planned.map(({ change: c }) => {
      const text = c.do === 'replace' ? c.find : c.do === 'insert' ? c.after : '';
      return text && text.length <= LONGEST
        ? (at(c).search(literal(text), { matchCase: true }).load('items') as Word.RangeCollection)
        : null;
    });
    await ctx.sync();
    const did = planned.filter(({ change: c }, i) => {
      if (now.parts[c.part]!.shared !== undefined) return c.do !== 'replace' || !!ready[i]?.items[c.nth];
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
        case 'rewrite':
          for (const [k, text] of c.texts.entries())
            at({ part: c.part, paragraph: c.paragraph + k }).insertText(text, 'Replace');
          return true;
        case 'remove':
          for (let k = 0; k < c.count; k++) {
            const p = at({ part: c.part, paragraph: c.paragraph + k });
            if (now.paragraphs[c.part]!.length === 1) p.insertText('', 'Replace');
            else p.delete();
          }
          return true;
      }
    });
    await ctx.sync();
    const want = made(was, did);
    return textOf((await open(ctx)).parts) === textOf(want.parts) ? want.written : [];
  });

export const selectWord = (was: readonly Part[], place: Line & { text: string; nth: number }): Promise<void> =>
  Word.run(async (ctx) => {
    const now = await open(ctx);
    const p = now.paragraphs[place.part]?.[place.paragraph];
    if (!p || !same(now.parts, was)) return;
    const hits =
      place.text && place.text.length <= LONGEST
        ? p.search(literal(place.text), { matchCase: true }).load('items')
        : null;
    if (hits) await ctx.sync();
    if (place.text) (hits?.items[place.nth] ?? p).select();
    else p.getRange('Start').select();
    await ctx.sync();
  });

export interface Cursor {
  parts: Part[];
  line: Line | null;
  into: number | null;
}

export const cursorWord = (): Promise<Cursor> =>
  Word.run(async (ctx) => {
    const { parts, paragraphs } = await open(ctx);
    const selection = ctx.document.getSelection();
    const where = parts.flatMap((p, part) =>
      p.kind === 'body'
        ? paragraphs[part]!.map((x, paragraph) => ({
            line: { part, paragraph },
            is: x.getRange('Whole').compareLocationWith(selection),
          }))
        : [],
    );
    let line: Line | null = null;
    let into: number | null = null;
    try {
      await ctx.sync();
      line = where.find(({ is }) => ['Contains', 'Equal', 'ContainsStart'].includes(is.value))?.line ?? null;
      if (line) {
        const before = paragraphs[line.part]![line.paragraph]!.getRange('Start')
          .expandTo(selection.getRange('Start'))
          .load('text');
        selection.load('isEmpty');
        await ctx.sync();
        if (selection.isEmpty) into = before.text.length;
      }
    } catch {}
    return { parts, line, into };
  });

export type Popup = 'needs_you' | 'missing' | 'can_change' | 'changed' | 'unsure';
export interface Underline extends Line {
  start: number;
  length: number;
  color: 'Berry' | 'Blue' | 'Green' | 'Lavender';
  popup?: { kind: Popup; says: string; suggestions: string[] };
}

export const canUnderline = (): boolean => Office.context.requirements.isSetSupported('WordApi', '1.7');
export const canPopUp = (): boolean => Office.context.requirements.isSetSupported('WordApi', '1.8');

export const underline = (was: readonly Part[], lines: readonly Underline[]): Promise<string[] | null> =>
  Word.run(async (ctx) => {
    const now = await open(ctx);
    if (!same(now.parts, was)) return null;
    const made = lines.map(({ part, paragraph, start, length, color, popup }) =>
      now.paragraphs[part]![paragraph]!.insertAnnotations({
        critiques: [
          {
            colorScheme: color,
            start,
            length,
            ...(popup && {
              popupOptions: {
                brandingTextResourceId: 'Marque.Group.Label',
                titleResourceId: `Marque.Popup.${popup.kind}`,
                subtitleResourceId: `Marque.Popup.${popup.says}`,
                suggestions: popup.suggestions,
              },
            }),
          },
        ],
      }),
    );
    await ctx.sync();
    return made.map((ids) => ids.value[0]!);
  });

export async function clearUnderlines(ids: readonly string[]): Promise<void> {
  const clear = (some: readonly string[]): Promise<void> =>
    Word.run(async (ctx) => {
      for (const id of some) ctx.document.getAnnotationById(id).delete();
      await ctx.sync();
    });
  if (!ids.length) return;
  await clear(ids).catch(() => Promise.allSettled(ids.map((id) => clear([id]))));
}

export async function onChosen(chosen: (id: string, text: string) => void): Promise<() => void> {
  const handler = await Word.run(async (ctx) => {
    const added = ctx.document.onAnnotationPopupAction.add(async ({ id, action, critiqueSuggestion }) => {
      if (action === 'Accept') chosen(id, critiqueSuggestion);
    });
    await ctx.sync();
    return added;
  });
  return () =>
    void (async () => {
      handler.remove();
      await handler.context.sync();
    })().catch(() => {});
}

export const tracksChanges = (): Promise<boolean> =>
  Office.context.requirements.isSetSupported('WordApi', '1.4')
    ? Word.run(async (ctx) => {
        const doc = ctx.document.load('changeTrackingMode');
        await ctx.sync();
        return doc.changeTrackingMode !== 'Off';
      })
    : Promise.resolve(false);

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
