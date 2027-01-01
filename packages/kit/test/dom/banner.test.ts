// SPDX-FileCopyrightText: 2026 Knitli Inc.
//
// SPDX-License-Identifier: AGPL-3.0-only

import { expect, test } from 'vite-plus/test';
import { parse } from '@knitli/marque-kit-core/marking';
import { drawBanner } from '../../src/banner.ts';

const line = () => document.body.appendChild(document.createElement('div'));

test('a banner line has its words and the color of its level, and says when it changes', () => {
  const node = line();
  drawBanner(node, { page: 1, typed: false, marking: parse('SECRET//NOFORN') });
  expect(node.textContent).toBe('SECRET//NOFORN');
  expect(node.className).toBe('mq-banner mq-level-s');
  drawBanner(node, { page: 1, typed: false, marking: parse('TOP SECRET//SI//NOFORN') });
  expect([...node.classList]).toEqual(['mq-banner', 'mq-level-ts-sci', 'mq-banner-new']);
});

test('a page with no marking yet says so, and a banner line the writer typed is not drawn twice', () => {
  const node = line();
  drawBanner(node, { page: 1, typed: false, marking: null });
  expect(node.textContent).toBe('No banner line yet');
  expect(node.hidden).toBe(false);
  drawBanner(node, { page: 1, typed: true, marking: parse('SECRET') });
  expect(node.hidden).toBe(true);
});
