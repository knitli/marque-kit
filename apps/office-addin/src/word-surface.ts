// SPDX-FileCopyrightText: 2026 Knitli Inc.
//
// SPDX-License-Identifier: AGPL-3.0-only

/// <reference types="office-js" />

import type { DrawnLine, Line as Drawn, MarkSurface, Offer } from '@knitli/marque-kit-core/cursor';
import { indexOf, made, plan, spot, textOf, type Line, type Part } from './document.ts';
import {
  canUnderline,
  clearUnderlines,
  cursorWord,
  onChosen,
  readWord,
  tracksChanges,
  underline,
  unreadWord,
  writeWord,
  type Popup,
  type Underline,
} from './word-host.ts';

const PAUSE = 400;
const MOST_CHOICES = 3;
const LOOKS: Record<Drawn, { color: Underline['color']; popup: Popup }> = {
  'must-act': { color: 'Berry', popup: 'needs_you' },
  absent: { color: 'Berry', popup: 'missing' },
  'can-act': { color: 'Blue', popup: 'can_change' },
  unsure: { color: 'Blue', popup: 'unsure' },
  changed: { color: 'Green', popup: 'changed' },
  unfinished: { color: 'Lavender', popup: 'unfinished' },
};

const says = (popup: Popup, choices: number): string => {
  if (choices > MOST_CHOICES) return 'more';
  return popup === 'needs_you' && !choices ? 'fix_in_text' : `${popup}.says`;
};

export interface WordSurface extends MarkSurface {
  readonly parts: readonly Part[];
  readonly skipped: boolean;
  readonly ownPages: boolean;
  readonly tracked: boolean;
}

export interface WordSurfaceOptions {
  settled: (line: Line | null) => void;
}

export function wordSurface(root: HTMLElement, { settled }: WordSurfaceOptions): WordSurface {
  let parts: Part[] = [];
  let told = '';
  let at: number | null = null;
  let elsewhere = false;
  let restless = false;
  let skipped = false;
  let ownPages = false;
  let tracked = false;
  let stopped = false;
  let wanted: readonly DrawnLine[] = [];
  let drawing: Promise<void> | null = null;
  let again = false;
  let looked = false;
  const drawn = new Map<string, { id: string; offers: readonly Offer[] }>();

  async function draw(): Promise<void> {
    const about = parts;
    const placesOf = new Map<string, string[]>();
    for (const [part, { paragraphs }] of about.entries())
      for (const [paragraph, text] of paragraphs.entries())
        placesOf.set(text, [...(placesOf.get(text) ?? []), `${part} ${paragraph}`]);
    const next = new Map<string, { line: Underline; offers: readonly Offer[] }>();
    for (const l of stopped ? [] : wanted) {
      const place = spot(about, l.start, l.end);
      if (!place || about[place.part]!.shared !== undefined || l.start === l.end) continue;
      const { color, popup } = LOOKS[l.line];
      const offers = l.offers ?? [];
      const line: Underline = {
        ...place,
        length: l.end - l.start,
        color,
        popup: {
          kind: popup,
          says: says(popup, offers.length),
          suggestions: offers.slice(0, MOST_CHOICES).map((o) => o.text),
        },
      };
      const { part, paragraph, ...look } = line;
      const text = about[part]!.paragraphs[paragraph]!;
      const alike = placesOf.get(text)!;
      const key = JSON.stringify([text, look, alike.length > 1 && [part, paragraph, alike]]);
      next.set(key, { line, offers });
    }
    const gone = [...drawn].filter(([key]) => !next.has(key));
    for (const [key] of gone) drawn.delete(key);
    await clearUnderlines(gone.map(([, { id }]) => id));
    for (const [key, { offers }] of next) {
      const known = drawn.get(key);
      if (known) known.offers = offers;
    }
    const added = [...next].filter(([key]) => !drawn.has(key));
    if (!added.length) return;
    const ids = await underline(
      about,
      added.map(([, { line }]) => line),
    );
    for (const [i, id] of (ids ?? []).entries()) drawn.set(added[i]![0], { id, offers: added[i]![1].offers });
  }

  function drawSoon(): void {
    if (!canUnderline()) return;
    if (drawing) return void (again = true);
    again = false;
    drawing = draw()
      .catch(() => {})
      .then(() => {
        drawing = null;
        if (again) drawSoon();
      });
  }

  return {
    root,
    popups: true,
    get parts() {
      return parts;
    },
    get skipped() {
      return skipped;
    },
    get ownPages() {
      return ownPages;
    },
    get tracked() {
      return tracked;
    },
    read: () => textOf(parts),
    async load() {
      const [now, unread, tracking] = await Promise.all([
        readWord(),
        unreadWord().catch(() => ({ ownPages: false, tracked: false })),
        tracksChanges().catch(() => false),
      ]);
      parts = now;
      if (!looked) told = textOf(parts);
      ownPages = unread.ownPages;
      tracked = unread.tracked || tracking;
      return textOf(parts);
    },
    holds: () => !looked || restless || elsewhere || tracked,
    async write(edits, reviewed) {
      const was = parts;
      if (textOf(was) !== reviewed.text) return [];
      const planned = plan(was, edits);
      const written = planned.length ? await writeWord(was, planned) : [];
      const want = made(was, planned);
      skipped = written.length < want.written.length || planned.length < edits.length;
      if (written.length) {
        const current = told === textOf(was);
        parts = await readWord();
        if (current) told = textOf(parts);
      }
      return written;
    },
    cursor: () => at,
    focus() {},
    rects: () => [],
    draw(lines) {
      wanted = lines;
      drawSoon();
    },
    watch(events) {
      let soon: ReturnType<typeof setTimeout> | undefined;
      let turn = 0;
      const look = async (): Promise<void> => {
        const mine = ++turn;
        const now = await cursorWord().catch(() => null);
        if (mine !== turn || stopped) return;
        restless = false;
        if (!now) return;
        const first = !looked;
        looked = true;
        parts = now.parts;
        const from = now.line && indexOf(parts, now.line);
        at = from === null || now.into === null ? null : from + now.into;
        elsewhere = now.line === null;
        const text = textOf(parts);
        if (text === told && !first) events.moved();
        else {
          told = text;
          events.typed();
        }
        settled(now.line);
      };
      const moved = (): void => {
        restless = true;
        turn++;
        clearTimeout(soon);
        soon = setTimeout(() => void look(), PAUSE);
      };
      Office.context.document.addHandlerAsync(Office.EventType.DocumentSelectionChanged, moved);
      void look();
      let unchosen: (() => void) | undefined;
      if (canUnderline())
        void onChosen((id, text) =>
          [...drawn.values()]
            .find((d) => d.id === id)
            ?.offers.find((o) => o.text === text)
            ?.choose(),
        ).then(
          (off) => (stopped ? off() : (unchosen = off)),
          () => {},
        );
      return () => {
        stopped = true;
        clearTimeout(soon);
        Office.context.document.removeHandlerAsync(Office.EventType.DocumentSelectionChanged, { handler: moved });
        unchosen?.();
        drawSoon();
      };
    },
  };
}
