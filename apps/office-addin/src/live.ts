// SPDX-FileCopyrightText: 2026 Knitli Inc.
//
// SPDX-License-Identifier: AGPL-3.0-only

/// <reference types="office-js" />

/**
 * The pane on the open Word document: Marque reads it, the person decides, and only what they agreed to is written.
 * The pane follows the cursor (MD-0008). Nothing leaves Word, and the person's answers last as long as the pane does.
 */

import type { EngineCalls } from '@knitli/marque-kit-core/engine';
import { button, el } from '@knitli/marque-kit/marking';
import { mountReview, type MountedReview } from '@knitli/marque-kit/review';
import { find, made, plan, startOf, textOf, type Part } from './document.ts';
import { cursorWord, readWord, selectWord, unreadWord, writeWord } from './word-host.ts';

const OWN_PAGES =
  'This document has a separate header or footer for its first page or its even pages. Marque checks the main ones only. Check the others yourself.';
const TRACKED =
  'This document has tracked changes. Marque may read deleted words along with the new ones. Accept or reject the changes to markings, then check again.';
const SKIPPED = 'Word could not make every change. What is left is still listed. Make it by hand, or try again.';
const SHARED =
  'Some sections share one header or footer. A banner line is written there only when every section that shares it gets the same one. If they need different lines, turn off “Link to Previous” in Word, then check again.';

export function mountLive(root: HTMLElement, calls: EngineCalls, openSample: () => Promise<void>): MountedReview {
  const top = el('div', 'mq-do');
  const notes = el('div', 'mq-do');
  notes.setAttribute('role', 'status');
  const body = el('div');
  root.replaceChildren(top, notes, body);

  let parts: Part[] = [];
  let skipped = false;
  const live = mountReview(
    body,
    {
      calls,
      document: { chain_id: 'word', source_id: 'document', contribution_id: 'body', viewer_id: 'author' },
      async read() {
        parts = await readWord();
        return textOf(parts);
      },
      async write(edits) {
        const planned = plan(parts, edits);
        const written = planned.length ? await writeWord(parts, planned) : [];
        skipped = written.length < made(parts, planned).written.length || planned.length < edits.length;
        return written;
      },
    },
    {
      onJump(f) {
        const span = f.anchor?.span;
        const at = span && find(parts, { start: span[0], end: f.anchor?.kind === 'page' ? span[0] : span[1] });
        if (at) void selectWord(parts, at);
      },
      onReview: () => void tell(),
    },
  );

  const again = button('ghost', 'Check again', () => {
    skipped = false;
    void live.check();
  });
  top.append(again);

  async function tell(): Promise<void> {
    const { ownPages, tracked } = await unreadWord().catch(() => ({ ownPages: false, tracked: false }));
    const said = [
      ...(skipped ? [SKIPPED, ...(parts.some((p) => p.shared !== undefined) ? [SHARED] : [])] : []),
      ...(ownPages ? [OWN_PAGES] : []),
      ...(tracked ? [TRACKED] : []),
    ];
    const empty = !textOf(parts).trim();
    body.hidden = empty;
    // Said again only when it changes, so a screen reader isn't told the same thing after every check.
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

  // Word says when the cursor moves, which it does as a person types. Wait for a pause, then look.
  let soon: ReturnType<typeof setTimeout> | undefined;
  const moved = (): void => {
    clearTimeout(soon);
    soon = setTimeout(() => void follow().catch(() => {}), 400);
  };
  async function follow(): Promise<void> {
    const { parts: now, line } = await cursorWord();
    if (textOf(now) !== live.session.review?.text) return void live.check();
    const start = line && startOf(now, line);
    if (line === null || start === null) return;
    const end = start + new TextEncoder().encode(now[line.part]!.paragraphs[line.paragraph]).length;
    const f = live.pane.view()?.findings.find(({ anchor }) => {
      const at = anchor?.span?.[0];
      return at !== undefined && start <= at && at <= end;
    });
    if (f && f.id !== live.pane.host.open) live.pane.update({ open: f.id });
  }
  Office.context.document.addHandlerAsync(Office.EventType.DocumentSelectionChanged, moved);

  void live.check();
  return {
    ...live,
    destroy() {
      clearTimeout(soon);
      Office.context.document.removeHandlerAsync(Office.EventType.DocumentSelectionChanged, { handler: moved });
      live.destroy();
    },
  };
}
