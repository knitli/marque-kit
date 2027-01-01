// SPDX-FileCopyrightText: 2026 Knitli Inc.
//
// SPDX-License-Identifier: AGPL-3.0-only

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { changeHeading, headingFor, headingOf, HEADINGS, type HeadingPlace } from '../src/headings.ts';
import type { FindingView } from '../src/types.ts';

const WORDS = 17;
const finding = (rest: object): FindingView =>
  ({
    rule: { predicate: 'some_new_rule' },
    says: {},
    asks: null,
    marking: null,
    outcome: {},
    ...rest,
  }) as unknown as FindingView;

void test('every heading is one or two short lines, with no rule name', () => {
  for (const [template, heading] of Object.entries(HEADINGS)) {
    assert.ok(heading.split(' ').length <= WORDS, `${template}: ${heading}`);
    assert.doesNotMatch(heading, /_|\[|\]/, template);
  }
});

void test('a correction’s heading says what changed in it', () => {
  assert.equal(changeHeading('(S//REL TO USA GBR)', '(S//REL TO USA, GBR)'), 'Missing comma');
  assert.equal(changeHeading('(C//REL TO USA,  GBR)', '(C//REL TO USA, GBR)'), 'Extra space');
  assert.equal(changeHeading('(S//REL TO USA)', '(S//REL TO USA, GBR)'), 'Added GBR');
  assert.equal(changeHeading('(S//NF//RELIDO)', '(S//NF)'), 'Took out RELIDO');
  assert.equal(changeHeading('(C)', '(S)'), 'Corrected');
});

void test('a finding’s own heading comes before its question, and a missing country asks for it', () => {
  assert.equal(
    headingOf(
      finding({
        says: { template: 'missing_portion_mark' },
        asks: { text: 'What portion marking does this text need?' },
      }),
    ),
    'Portion: Missing',
  );
  assert.equal(
    headingOf(
      finding({
        says: { template: 'unread' },
        asks: { text: 'Which country is missing?', field: { type: 'marking', format: 'country' } },
      }),
    ),
    'Which country is missing?',
  );
});

const at = (start: number, end: number) => ({ start: String(start), end: String(end) });
const place = (written: string, rest: Partial<HeadingPlace> = {}): HeadingPlace => ({
  words: (span) => {
    const { start, end } = span as { start: string; end: string };
    return written.slice(Number(start), Number(end));
  },
  onBanner: false,
  ...rest,
});

void test('a heading names the parts of the marking it is about', () => {
  const says = (template: string, facts: object, where: HeadingPlace = place('')): string | undefined =>
    headingFor({ template, facts: facts as never }, where);
  assert.equal(says('portion_may_hold_controls', { controls: ['ORCON'] }), 'Should ORCON be here?');
  assert.equal(says('portion_may_hold_owners', { owners: ['DEU', 'GBR'] }), 'Should DEU or GBR be here?');
  assert.equal(says('no_banner_at_edge', { missing: 'top' }), 'Banners: Top banner missing');
  assert.equal(says('level_below_control', { required: 'SECRET' }), 'Control requires at least SECRET');
  assert.equal(says('level_below_control', { required: 'TOP SECRET' }), 'Control requires TOP SECRET');
  assert.equal(
    says('control_form', { written: at(3, 9), form: 'NF' }, place('(S//NOFORN)'.slice(1))),
    'Portion: Wrong form of NOFORN, should be NF',
  );
  assert.equal(
    says('control_form', { written: at(8, 10), form: 'NOFORN' }, place('SECRET//NF', { onBanner: true })),
    'Banners: Wrong form of NF, should be NOFORN',
  );
  assert.equal(
    says('release_conflict', { release: at(7, 22) }, place('(S//NF/REL TO USA, GBR)')),
    'REL TO can’t be in a marking with NOFORN',
  );
  assert.equal(says('relido_conflict', { control: 'ORCON' }), 'RELIDO can’t be in a marking with ORCON');
  assert.equal(
    says('outside_system_limits', { limit: 'sar', control: null }, { ...place(''), words: () => null }),
    'System not approved for special access program information',
  );
  assert.equal(
    says('declassify_on_retired', { written: at(0, 4), write: '20490101' }, place('25X1')),
    'Declassification: Code 25X1 no longer used. Replace with 20490101',
  );
  assert.equal(
    says('declassify_on_not_applicable', { holds: [{ portions: 'RD' }, { portions: 'NATO' }] }),
    'Declassification: Wrong type of declassification for marking RD and NATO',
  );
  assert.equal(
    says('overall_differs_from_file', { written: 'SECRET', file: 'SECRET', differs: ['controls', 'release'] }),
    'Banners: Controls and release do not match portions',
  );
});

void test('information that can never share a portion is not told to add a source list', () => {
  const held = (kind: string): string | undefined =>
    headingFor({ template: 'keep_apart', facts: { held: kind } }, place(''));
  assert.equal(held('cnwdi'), 'Portion: CNWDI information can’t be commingled with other information');
  assert.equal(
    held('les'),
    'Portion: LES information shouldn’t be commingled with other information (requires source list)',
  );
});

void test('a country name that Marque turned into a code is a change, not an error', () => {
  const row = { template: 'country_name', facts: { code: 'DEU' } };
  const change = { was: '(S//REL TO USA, Germany)', now: '(S//REL TO USA, DEU)' };
  assert.equal(headingFor(row, place('', { change })), 'Country code: DEU');
  assert.equal(headingFor(row, place('')), 'Country not coded');
});

void test('a country that is rarely meant is named in full when the engine names it', () => {
  const says = (facts: object): string | undefined =>
    headingFor({ template: 'likely_recipient', facts: facts as never }, place(''));
  assert.equal(says({ code: 'MCO', name: 'Monaco' }), 'Did you mean to include Monaco? That’s what this is.');
  assert.equal(says({ code: 'MCO' }), 'Did you mean to include MCO?');
});

void test('a part that is missing from a fact leaves the plain heading', () => {
  for (const template of Object.keys(HEADINGS))
    assert.equal(
      headingFor({ template, facts: {} }, { words: () => null, onBanner: false }),
      HEADINGS[template as keyof typeof HEADINGS],
    );
});

void test('a rule with no heading yet still says something a person can read', () => {
  assert.equal(headingOf(finding({})), 'Check this');
});
