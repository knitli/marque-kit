// SPDX-FileCopyrightText: 2026 Knitli Inc.
//
// SPDX-License-Identifier: AGPL-3.0-only

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { changedParts, levelOf } from '../src/ink.ts';

const parts = (was: string, now: string): string[] => changedParts(was, now).map((p) => now.slice(p.start, p.end));

void test('the level of a marking is its first classification, and SCI sets TOP SECRET apart', () => {
  assert.equal(levelOf('SECRET//FGI AUS GBR//NOFORN'), 's');
  assert.equal(levelOf('(TS//SI//NF)'), 'ts-sci');
  assert.equal(levelOf('TOP SECRET//NOFORN'), 'ts');
  assert.equal(levelOf('(//GBR C//REL TO USA, GBR)'), 'c');
  assert.equal(levelOf('UNCLASSIFIED'), 'u');
  assert.equal(levelOf('(//DEU please)'), null);
});

void test('only what was added or changed is a changed part, and something taken out has no letters', () => {
  assert.deepEqual(parts('(S//REL TO USA GBR)', '(S//REL TO USA, GBR)'), [',']);
  assert.deepEqual(parts('(S//REL TO GBR)', '(S//REL TO USA, GBR)'), ['USA, ']);
  assert.deepEqual(parts('(C//REL TO USA,  GBR)', '(C//REL TO USA, GBR)'), ['']);
  assert.deepEqual(parts('(S)', '(S)'), []);
});
