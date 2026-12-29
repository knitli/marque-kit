// SPDX-FileCopyrightText: 2026 Knitli Inc.
// SPDX-License-Identifier: AGPL-3.0-only

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { lookUpTerm, manualFor, searchHelp } from '../src/lookup.ts';
import { tape } from './engine-tape.ts';

void test('a code explains itself, with the page it comes from', async () => {
  const calls = await tape('lookup');
  const row = await lookUpTerm(calls, 'NF');
  assert.equal(row?.name, 'NF (NOFORN)');
  assert.equal(row?.citation?.source, 'capco_2016');
  assert.ok(row?.says && row.citation?.short);
  const country = await lookUpTerm(calls, 'GBR');
  assert.equal(country?.name, 'GBR');
  assert.equal(country?.citation, undefined);
  const group = await lookUpTerm(calls, 'FVEY');
  assert.match(group!.says, /^A group: .*AUS.*USA/);
  assert.equal(await lookUpTerm(calls, 'QQQQ'), null);
});

void test('a word finds the help that mentions it', async () => {
  const calls = await tape('lookup');
  const { rows } = await searchHelp(calls, 'foreign');
  assert.ok(rows.some((r) => r.name.includes('NOFORN')));
  assert.deepEqual(await searchHelp(calls, 'zzzzzz'), { rows: [], more: 0 });
});

void test('a citation opens the page of the manual that holds its quote', async () => {
  const calls = await tape('lookup');
  const { citation } = (await lookUpTerm(calls, 'NF'))!;
  assert.deepEqual(await manualFor(calls, { source: 'eo_13526', section: '1.5(b)' }), { sections: [] });
  const { sections } = await manualFor(calls, citation!);
  assert.deepEqual(sections[0]!.pages, [citation!.page, citation!.page]);
  const plain = (s: string): string => s.replace(/<[^>]+>|\s+/g, ' ').replace(/\s+/g, ' ');
  assert.ok(plain(sections[0]!.text).includes(plain(citation!.short!).slice(0, 40)));
});

void test('a Marque build without the call says so instead of answering', async () => {
  const { check, proposals } = await tape('lookup');
  await assert.rejects(lookUpTerm({ check, proposals }, 'NF'), /cannot look anything up/);
  await assert.rejects(
    searchHelp({ check, proposals, vocabulary: () => '{"type":"error"}' }, 'foreign'),
    /cannot look this up/,
  );
});
