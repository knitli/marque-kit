// SPDX-FileCopyrightText: 2026 Knitli Inc.
//
// SPDX-License-Identifier: AGPL-3.0-only

import { levelOf } from '@knitli/marque-kit-core/ink';
import type { Marking } from '@knitli/marque-kit-core/types';
import { el, render as mark, settle } from './marking.ts';

export interface PageBanner {
  page: number;
  typed: boolean;
  marking: Marking | null;
}

export function drawBanner(node: HTMLElement, { marking, typed }: PageBanner): void {
  node.hidden = typed;
  const text = marking?.text ?? '';
  if (node.dataset.mqBanner === text && node.childElementCount) return;
  const first = node.dataset.mqBanner === undefined;
  node.dataset.mqBanner = text;
  const level = marking ? levelOf(text) : null;
  node.className = `mq-banner ${level ? `mq-level-${level}` : 'mq-level-none'}`;
  const words = marking ? mark(marking) : el('span', null, 'No banner line yet');
  node.replaceChildren(words);
  if (marking) settle(words);
  if (!first) void node.offsetWidth;
  if (!first) node.classList.add('mq-banner-new');
}
