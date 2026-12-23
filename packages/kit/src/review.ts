// SPDX-FileCopyrightText: 2026 Knitli Inc.
//
// SPDX-License-Identifier: AGPL-3.0-only

/**
 * The kit on a live document: core's review loop, the pane, the gate, and one button for the corrections Marque is
 * sure of. The host brings the engine and says how its document is read and written, so every host shows the same.
 */

import type { Review } from '@knitli/marque-kit-core/engine';
import { ReviewSession, type ReviewHost } from '@knitli/marque-kit-core/session';
import { newActRequestId, snapshot } from '@knitli/marque-kit-core/state';
import type { FindingView } from '@knitli/marque-kit-core/types';
import { float, tips, why } from './help.ts';
import { button, el } from './marking.ts';
import { mount, showGate, type Mounted, type MountOptions } from './render.ts';

export interface ReviewOptions extends Omit<MountOptions, 'doc' | 'state' | 'onAppend' | 'onGate'> {
  /** After each review is on screen, or after one failed. */
  onReview?: (reviewed: Review | null, error?: unknown) => void;
}

export interface MountedReview {
  pane: Mounted;
  session: ReviewSession;
  /** Read the document again and review it: call this when its text changed. */
  check(): Promise<void>;
  /** Check the document as it stands now, then show the gate. "Check before sending" does this too. */
  finalize(): Promise<void>;
  /** The corrections Marque is sure of and nobody has settled, by id. */
  sure(): string[];
  /** Apply all of those, as pressing Apply on each would. The button above the pane does this. */
  applySure(): Promise<void>;
  destroy(): void;
}

export function mountReview(
  root: HTMLElement,
  host: Omit<ReviewHost, 'show'>,
  { onReview, onChange, ...options }: ReviewOptions = {},
): MountedReview {
  const bar = el('div', 'mq-do');
  const last = el('div', 'mq-last');
  let atGate = false;
  let close: (() => void) | null = null;

  const session = new ReviewSession({
    ...host,
    show(engine, reviewed, error) {
      if (reviewed) {
        pane.host.currentBasis = reviewed.currentBasis ?? undefined;
        pane.host.confirmedWrites = reviewed.confirmedWrites;
        pane.update({ doc: reviewed.doc, engine, linted: reviewed.linted, state: session.state });
      } else pane.update({ engine });
      draw();
      onReview?.(reviewed, error);
    },
  });
  const check = () => session.check();
  const pane = mount(root, {
    engine: 'checking',
    onRetry: () => void check(),
    onHelp(req) {
      close?.();
      if (req.kind === 'why' && 'finding' in req && req.finding)
        close = float(why(req.finding as FindingView, pane.host, req.rung), req.anchor, {
          onClose: () => (close = null),
        });
    },
    ...options,
    onAppend: async (request) => session.append(request),
    onGate: () => void finalize(),
    onChange(state, act) {
      if (act && !pane.host.readOnly) void session.check();
      if (act) draw();
      onChange?.(state, act);
    },
  });

  // In the pane's own kit root, so one theme is checked and holds for all of it.
  root.prepend(bar, last);
  const untips = options.vocab ? tips(last, options.vocab, pane.host) : () => {};

  const sure = (): FindingView[] =>
    pane.view()?.findings.filter((f) => session.review?.sure.includes(f.id) && !f.person && !f.overridden) ?? [];
  async function applySure(): Promise<void> {
    for (const f of sure())
      session.append({
        requestId: newActRequestId(),
        id: f.id,
        act: 'answered',
        value: { apply: true },
        at: new Date().toISOString(),
        about: snapshot(f),
      });
    await session.check();
  }
  async function finalize(): Promise<void> {
    await check();
    // With no engine there is no last look to give: the pane says it stopped, and offers to try again.
    if (pane.host.engine !== 'ok') return;
    atGate = true;
    pane.update({ moment: 'finalize' });
    draw();
    const heading = last.querySelector<HTMLElement>('.mq-q');
    heading?.setAttribute('tabindex', '-1');
    heading?.focus();
  }
  function leave(): void {
    atGate = false;
    pane.update({ moment: options.moment ?? 'editing' });
    draw();
    root.querySelector<HTMLElement>('.mq-pane :is(.mq-row-item, button)')?.focus();
  }
  function draw(): void {
    const view = pane.host.engine === 'ok' ? pane.view() : null;
    const n = view && !pane.host.readOnly ? sure().length : 0;
    const held = bar.contains(document.activeElement);
    bar.replaceChildren(
      ...(n
        ? [
            button(
              'act',
              n === 1 ? 'Apply the correction Marque is sure of' : `Apply the ${n} corrections Marque is sure of`,
              () => void applySure(),
            ),
          ]
        : []),
    );
    // Its work done, the button goes. Focus moves to what is left rather than to nowhere.
    if (held)
      (bar.querySelector('button') ?? root.querySelector<HTMLElement>('.mq-pane :is(.mq-row-item, button)'))?.focus();
    if (atGate && view) {
      let box = last.querySelector<HTMLElement>('.mq-last-look');
      if (!box) {
        box = el('div', 'mq-last-look');
        last.replaceChildren(box, button('ghost', 'Go back to editing', leave));
      }
      showGate(box, view, pane.host);
    } else last.replaceChildren();
  }

  return {
    pane,
    session,
    check,
    finalize,
    sure: () => sure().map((f) => f.id),
    applySure,
    destroy() {
      close?.();
      untips();
      pane.destroy();
      root.replaceChildren();
    },
  };
}
