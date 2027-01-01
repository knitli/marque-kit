// SPDX-FileCopyrightText: 2026 Knitli Inc.
//
// SPDX-License-Identifier: AGPL-3.0-only

import type { Review } from '@knitli/marque-kit-core/engine';
import { ReviewSession, type ReviewHost } from '@knitli/marque-kit-core/session';
import { newActRequestId, snapshot } from '@knitli/marque-kit-core/state';
import { manualFor } from '@knitli/marque-kit-core/lookup';
import type { ArtifactView, Citation, FindingView } from '@knitli/marque-kit-core/types';
import { float, passage, tips, why } from './help.ts';
import { button, el } from './marking.ts';
import { mount, showGate, type Mounted, type MountOptions } from './render.ts';

export interface ReviewOptions extends Omit<MountOptions, 'doc' | 'state' | 'onAppend' | 'onGate'> {
  live?: boolean;
  overlays?: HTMLElement;
  onLeave?: () => void;
  onReview?: (reviewed: Review | null, error?: unknown) => void;
}

export interface MountedReview {
  pane: Mounted;
  session: ReviewSession;
  check(): Promise<void>;
  finalize(): Promise<void>;
  sure(): string[];
  lowers(): string[];
  applySure(ids?: readonly string[]): Promise<void>;
  applyBanners(): Promise<void>;
  edit(): void;
  destroy(): void;
}

export function mountReview(
  root: HTMLElement,
  host: Omit<ReviewHost, 'show'>,
  { onReview, onChange, onLeave, live = false, overlays, ...options }: ReviewOptions = {},
): MountedReview {
  const bar = el('div', 'mq-do');
  const last = el('div', 'mq-last');
  let atGate = false;
  let close: (() => void) | null = null;
  let asked: HTMLElement | null = null;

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
      if (req.kind === 'why' && 'finding' in req && req.finding) {
        asked = req.anchor;
        close = float(why(req.finding as FindingView, { ...pane.host, brief: req.brief }, req.rung), req.anchor, {
          onClose: () => (close = null),
        });
      }
      if ((req.kind === 'citation' || req.kind === 'section') && host.calls.vocabulary)
        void read(req.citation, 'anchor' in req ? req.anchor : null);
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

  async function read(citation: Citation, from: HTMLElement | null): Promise<void> {
    const manual = await manualFor(host.calls, citation).catch(() => null);
    const anchor = [from, asked, root, overlays].find((n) => n?.isConnected);
    if (!anchor) return;
    close?.();
    close = float(passage(citation, manual, { onClose: () => close?.() }), anchor, {
      kind: 'window',
      onClose: () => (close = null),
    });
  }

  root.prepend(bar, last);
  const untips = options.vocab ? tips(last, options.vocab, pane.host) : () => {};

  const open = (ids: readonly string[] = []): FindingView[] =>
    pane.view()?.findings.filter((f) => ids.includes(f.id) && !f.person && !f.overridden) ?? [];
  const sure = (): FindingView[] => open(session.review?.sure);
  const lowers = (): FindingView[] => open(session.review?.lowers);
  async function apply(all: readonly (FindingView | ArtifactView)[]): Promise<void> {
    for (const one of all)
      session.append({
        requestId: newActRequestId(),
        id: one.id,
        act: 'answered',
        value: { apply: true },
        at: new Date().toISOString(),
        about: snapshot(one),
      });
    await session.check();
  }
  const applySure = (ids?: readonly string[]): Promise<void> =>
    apply(ids ? [...sure(), ...lowers()].filter((f) => ids.includes(f.id)) : sure());
  async function applyBanners(): Promise<void> {
    const missing = (pane.view()?.document.artifacts ?? []).filter(
      (a) => a.kind === 'front_marking' && a.state === 'absent_but_required' && a.derived_value && !a.applying,
    );
    if (missing.length) await apply(missing);
  }
  async function finalize(): Promise<void> {
    await check();
    if (pane.host.engine !== 'ok') return;
    atGate = true;
    pane.update({ moment: 'finalize' });
    draw();
    const heading = last.querySelector<HTMLElement>('.mq-q');
    heading?.setAttribute('tabindex', '-1');
    heading?.focus();
  }
  function edit(): void {
    atGate = false;
    pane.update({ moment: options.moment ?? 'editing' });
    draw();
  }
  function leave(): void {
    edit();
    if (onLeave) return onLeave();
    root.querySelector<HTMLElement>('.mq-pane :is(.mq-row-item, button)')?.focus();
  }
  function draw(): void {
    const view = pane.host.engine === 'ok' ? pane.view() : null;
    const n = view && !live && !pane.host.readOnly ? sure().length : 0;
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
    lowers: () => lowers().map((f) => f.id),
    applySure,
    applyBanners,
    edit,
    destroy() {
      close?.();
      untips();
      pane.destroy();
      root.replaceChildren();
    },
  };
}
