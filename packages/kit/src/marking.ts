// SPDX-FileCopyrightText: 2026 Knitli Inc.
//
// SPDX-License-Identifier: AGPL-3.0-only

import {
  normalize,
  spoken,
  tree,
  type MarkNode,
  type MarkOptions,
  type SpokenVocab,
} from '@knitli/marque-kit-core/marking';
import type { Layer, Marking, MarkingLike, Mask } from '@knitli/marque-kit-core/types';

export {
  bare,
  escape,
  html,
  layers,
  masked,
  normalize,
  parse,
  serialize,
  spoken,
  tokens,
  tree,
} from '@knitli/marque-kit-core/marking';
export type { MarkNode, MarkOptions, SpokenVocab } from '@knitli/marque-kit-core/marking';
export type RenderOptions = MarkOptions;

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  cls?: string | null,
  text?: string | null,
): HTMLElementTagNameMap[K] {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
}
export function say<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  cls: string | null,
  text: string,
): HTMLElementTagNameMap[K] {
  const n = el(tag, cls);
  const parts = text.split('`');
  if (parts.length % 2 === 0) n.textContent = text;
  else n.append(...parts.map((part, i) => (i % 2 ? el('q', 'mq-quoted', part) : part)));
  return n;
}
export function button(cls: string, text: string, onClick: (e: MouseEvent) => void): HTMLButtonElement {
  const b = el('button', `mq-btn ${cls}`, text);
  b.type = 'button';
  b.addEventListener('click', onClick);
  return b;
}

function build(n: MarkNode | string): Node {
  if (typeof n === 'string') return document.createTextNode(n);
  const e = document.createElement(n.tag);
  for (const [k, v] of n.attrs) e.setAttribute(k, v);
  for (const k of n.kids) e.appendChild(build(k));
  return e;
}

export function render(marking: MarkingLike, o: RenderOptions = {}): HTMLSpanElement {
  const m = normalize(marking);
  const root = build(tree(m, o)) as HTMLSpanElement;
  models.set(root, m);
  for (const f of root.querySelectorAll('.mq-fold'))
    f.addEventListener('click', () => {
      root.replaceWith(render(marking, { ...o, form: 'full', stacked: true }));
    });
  return root;
}

export function resettle(root: HTMLElement): HTMLElement {
  if (root.dataset.stack !== 'fixed') root.classList.remove('stacked');
  return settle(root);
}

export function settle(root: HTMLElement): HTMLElement {
  if (root.classList.contains('stacked') || root.classList.contains('summary')) return root;
  const one = root.getBoundingClientRect().height;
  const line = parseFloat(getComputedStyle(root).lineHeight) || 20;
  if (one > line * 1.5) root.classList.add('stacked');
  return root;
}

const models = new WeakMap<Element, Marking>();
function carried(n: HTMLElement): Marking | null {
  const json = n.dataset.model;
  if (!json) return null;
  try {
    const v = JSON.parse(json) as { layers?: unknown; masks?: unknown };
    if (!Array.isArray(v.layers)) return null;
    return normalize({
      text: n.dataset.text ?? '',
      layers: v.layers as Layer[],
      masks: Array.isArray(v.masks) ? (v.masks as Mask[]) : [],
    });
  } catch {
    return null;
  }
}
export function relabel(node: ParentNode, vocab: SpokenVocab): void {
  for (const n of node.querySelectorAll<HTMLElement>('.mq-mark')) {
    const m = models.get(n) ?? carried(n);
    if (m) n.setAttribute('aria-label', spoken(m, vocab));
  }
}

const FORM = new Set(['mq-mark', 'stacked', 'summary']);
export function unfold(mark: HTMLElement): HTMLSpanElement | null {
  const m = carried(mark);
  if (!m) return null;
  const cls = [...mark.classList].filter((c) => !FORM.has(c));
  const size = cls.find((c): c is 'xs' | 'lg' => c === 'xs' || c === 'lg');
  const state = cls.filter((c) => c !== size).join(' ') || undefined;
  const differs = [...mark.querySelectorAll(':scope > .mq-l')].flatMap((l, i) =>
    l.classList.contains('differs') ? [i] : [],
  );
  const full = render(m, { form: 'full', stacked: true, state, differs, ...(size ? { size } : {}) });
  const label = mark.getAttribute('aria-label');
  if (label) full.setAttribute('aria-label', label);
  mark.replaceWith(full);
  return full;
}

export function enhance(root: HTMLElement): () => void {
  const marks = (): HTMLElement[] =>
    root.matches('.mq-mark') ? [root] : [...root.querySelectorAll<HTMLElement>('.mq-mark')];
  for (const m of marks()) settle(m);
  const open = (e: Event): void => {
    const f = e.target instanceof Element ? e.target.closest<HTMLElement>('.mq-fold') : null;
    const mark = f?.closest<HTMLElement>('.mq-mark');
    if (!f || !mark || !root.contains(f) || models.has(mark)) return;
    if (e instanceof KeyboardEvent && e.key !== 'Enter' && e.key !== ' ') return;
    e.preventDefault();
    unfold(mark);
  };
  root.addEventListener('click', open);
  root.addEventListener('keydown', open);
  let width = root.clientWidth;
  const ro =
    typeof ResizeObserver === 'undefined'
      ? null
      : new ResizeObserver(() => {
          if (root.clientWidth === width) return;
          width = root.clientWidth;
          for (const m of marks()) resettle(m);
        });
  ro?.observe(root);
  return () => {
    root.removeEventListener('click', open);
    root.removeEventListener('keydown', open);
    ro?.disconnect();
  };
}
