// SPDX-FileCopyrightText: 2026 Knitli Inc.
// SPDX-License-Identifier: AGPL-3.0-only
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vite-plus/test';
import { parseNativeMarkingFindingsJson } from '@knitli/marque-kit-core/native-wire';
import { sourceList } from '../../src/render.ts';

const fixture = JSON.parse(
  readFileSync(
    join(import.meta.dirname, '../../../core/test/fixtures/native-marking-findings-v1-authority.fixture'),
    'utf8',
  ),
);
const text =
  'SECRET//NOFORN\nDerived From: Source A, 20130108\nDeclassify On: 20380108\n' +
  'Derived From: Source B, 20150101\nDeclassify On: 25X1, closing of the office\n';
const bytes = (value: string) => new TextEncoder().encode(value).length;
const at = (part: string) => {
  const start = text.indexOf(part);
  return { start: String(bytes(text.slice(0, start))), end: String(bytes(text.slice(0, start + part.length))) };
};
const row = () => {
  const wire = structuredClone(fixture);
  const found = wire.items.find((item: { template: string }) => item.template === 'source_list_needed');
  found.anchor.span = at('Source A, 20130108');
  found.facts.sources = [
    { derived_from: at('Source A, 20130108'), declassify_on: at('20380108'), declassify_on_kind: 'written' },
    { derived_from: at('Source B, 20150101'), declassify_on: null, declassify_on_kind: 'event' },
  ];
  wire.items = [found];
  return parseNativeMarkingFindingsJson(JSON.stringify(wire), 65_536).items[0]!;
};

test('the source list shows each source with its own Declassify On and never quotes an event', () => {
  const list = sourceList(row(), text);
  expect(list.querySelector('h3')?.textContent).toBe('Source list');
  expect(list.textContent).toContain('This document draws on 2 sources.');
  expect([...list.querySelectorAll('li')].map((item) => item.textContent)).toEqual([
    'Source A, 20130108Declassify On: 20380108',
    'Source B, 20150101Declassify On: an event, as written in its authority block',
  ]);
  expect(list.dataset.copy).toBe(
    'Sources:\n1. Source A, 20130108 (Declassify On: 20380108)\n' +
      '2. Source B, 20150101 (Declassify On: an event, as written in its authority block)',
  );
  expect(list.textContent).not.toContain('closing');
  expect(list.textContent).not.toContain('Multiple Sources');
  expect(list.outerHTML).not.toMatch(/style=/);
  expect(list.querySelectorAll('li.mq-source-line')).toHaveLength(2);
  expect(list.querySelector('.mq-row-item'), 'not a clickable finding row').toBeNull();
});

test('a source named in another part of the document is quoted from that part', () => {
  const wire = structuredClone(fixture);
  const found = wire.items.find((item: { template: string }) => item.template === 'source_list_needed');
  found.anchor.span = at('Source A, 20130108');
  const other = 'Derived From: Source C, 20160101\n';
  const place = { contribution_id: 'part-2', start: '14', end: '32' };
  found.facts.sources = [
    { derived_from: at('Source A, 20130108'), declassify_on: at('20380108'), declassify_on_kind: 'written' },
    { derived_from: place, declassify_on: null, declassify_on_kind: 'unwritten' },
  ];
  wire.items = [found];
  const finding = parseNativeMarkingFindingsJson(JSON.stringify(wire), 65_536).items[0]!;
  const list = sourceList(finding, text, new Map([['part-2', other]]));
  expect([...list.querySelectorAll('li')].map((item) => item.textContent)).toEqual([
    'Source A, 20130108Declassify On: 20380108',
    'Source C, 20160101No Declassify On in its authority block',
  ]);
});
