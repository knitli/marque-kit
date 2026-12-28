// SPDX-FileCopyrightText: 2026 Knitli Inc.
//
// SPDX-License-Identifier: AGPL-3.0-only

/// <reference types="office-js" />

import type { EngineCalls } from '@knitli/marque-kit-core/engine';
import { mountLive as mountAtCursor, type MountedLive } from '@knitli/marque-kit/live';
import { button, el } from '@knitli/marque-kit/marking';
import { find, startOf, textOf, type Line } from './document.ts';
import { selectWord } from './word-host.ts';
import { wordSurface } from './word-surface.ts';

const OWN_PAGES =
  'This document has a separate header or footer for its first page or its even pages. Marque checks the main ones only. Check the others yourself.';
const TRACKED =
  'Track Changes is on, or this document has tracked changes. Marque may read deleted words along with the new ones, so it corrects nothing by itself. Accept or reject the changes to markings and turn Track Changes off, then check again.';
const SKIPPED = 'Word could not make every change. What is left is still listed. Make it by hand, or try again.';
const SHARED =
  'Some sections share one header or footer. A banner line is written there only when every section that shares it gets the same one. If they need different lines, turn off “Link to Previous” in Word, then check again.';

export function mountLive(root: HTMLElement, calls: EngineCalls, openSample: () => Promise<void>): MountedLive {
  const top = el('div', 'mq-do');
  const notes = el('div', 'mq-do');
  notes.setAttribute('role', 'status');
  const body = el('div');
  root.replaceChildren(top, notes, body);

  const word = wordSurface(root, { settled: follow });
  const live = mountAtCursor(
    { calls, document: { chain_id: 'word', source_id: 'document', contribution_id: 'body', viewer_id: 'author' } },
    {
      surface: word,
      pane: body,
      times: { check: 0 },
      onJump(f) {
        const span = f.anchor?.span;
        const at = span && find(word.parts, { start: span[0], end: f.anchor?.kind === 'page' ? span[0] : span[1] });
        if (at) void selectWord(word.parts, at);
      },
      onReview: tell,
    },
  );

  top.append(button('ghost', 'Check again', () => void live.check()));

  function tell(): void {
    const { parts, skipped, ownPages, tracked } = word;
    const said = [
      ...(skipped ? [SKIPPED, ...(parts.some((p) => p.shared !== undefined) ? [SHARED] : [])] : []),
      ...(ownPages ? [OWN_PAGES] : []),
      ...(tracked ? [TRACKED] : []),
    ];
    const empty = !textOf(parts).trim();
    body.hidden = empty;
    const key = JSON.stringify([said, empty]);
    if (notes.dataset.said === key) return;
    notes.dataset.said = key;
    notes.replaceChildren(...said.map((text) => el('p', 'mq-p', text)));
    if (empty)
      notes.append(
        el('p', 'mq-p', 'This document is empty. To see how Marque works, open a fictional memo in a new document.'),
        button('act', 'Open the sample memo', () => {
          void openSample().catch(() =>
            notes.append(el('p', 'mq-p', 'Word could not open the sample in a new document.')),
          );
        }),
      );
  }

  function follow(line: Line | null): void {
    if (live.waiting) void live.check();
    const { pane } = live.review;
    const { parts } = word;
    const start = line && startOf(parts, line);
    if (line === null || start === null) return;
    const end = start + new TextEncoder().encode(parts[line.part]!.paragraphs[line.paragraph]).length;
    const f = pane.view()?.findings.find(({ anchor }) => {
      const at = anchor?.span?.[0];
      return at !== undefined && start <= at && at <= end;
    });
    if (f && f.id !== pane.host.open) pane.update({ open: f.id });
  }

  void live.check();
  return live;
}
