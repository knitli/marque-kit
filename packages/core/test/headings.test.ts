// SPDX-FileCopyrightText: 2026 Knitli Inc.
//
// SPDX-License-Identifier: AGPL-3.0-only

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { changeHeading, headingOf, HEADINGS } from '../src/headings.ts';
import type { FindingView } from '../src/types.ts';

const WORDS = 7;
const finding = (rest: object): FindingView =>
  ({
    rule: { predicate: 'some_new_rule' },
    says: {},
    asks: null,
    marking: null,
    outcome: {},
    ...rest,
  }) as unknown as FindingView;

void test('every heading is a few words, with no full stop and no rule name', () => {
  for (const [template, heading] of Object.entries(HEADINGS)) {
    assert.ok(heading.split(' ').length <= WORDS, `${template}: ${heading}`);
    assert.doesNotMatch(heading, /_|\.$/, template);
  }
});

void test('a correction’s heading says what changed in it', () => {
  assert.equal(changeHeading('(S//REL TO USA GBR)', '(S//REL TO USA, GBR)'), 'Missing comma');
  assert.equal(changeHeading('(C//REL TO USA,  GBR)', '(C//REL TO USA, GBR)'), 'Extra space');
  assert.equal(changeHeading('(S//REL TO USA)', '(S//REL TO USA, GBR)'), 'Added GBR');
  assert.equal(changeHeading('(S//NF//RELIDO)', '(S//NF)'), 'Took out RELIDO');
  assert.equal(changeHeading('(C)', '(S)'), 'Corrected');
});

void test('a short question is its own heading, and a long one waits behind Why', () => {
  assert.equal(headingOf(finding({ asks: { text: 'Which country is missing?' } })), 'Which country is missing?');
  assert.equal(
    headingOf(
      finding({
        says: { template: 'missing_portion_mark' },
        asks: { text: 'How is the information in this paragraph classified?' },
      }),
    ),
    'Missing portion mark',
  );
});

void test('a rule with no heading yet still says something a person can read', () => {
  assert.equal(headingOf(finding({})), 'Check this');
});
