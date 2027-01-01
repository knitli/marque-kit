// SPDX-FileCopyrightText: 2026 Knitli Inc.
// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  pageBannerEvaluationBasis,
  readPageBannerProposal,
  readSourceMarkingProposal,
  sourceMarkingEvaluationBasis,
} from '../src/native-proposal.ts';
import {
  atEachPlace,
  type NativeNotApplicableFacts,
  type NativeTooLongDeclassifyOnFacts,
  type NativeUnreadAuthorityLineFacts,
  answersFor,
  parseNativeMarkingFindingsJson,
  parseNativePageBannerJson,
  parseNativeSourceMarkingV3Json,
  sourceListFor,
  sourceListText,
  usInformationAnswerFor,
} from '../src/native-wire.ts';

type Fixture =
  | 'orcon'
  | 'orcon-answered'
  | 'portions'
  | 'us-information'
  | 'us-information-answered'
  | 'limit'
  | 'authority'
  | 'repeated'
  | 'not-applicable'
  | 'not-applicable-alone'
  | 'human-source'
  | 'other-part-portions'
  | 'other-part-sources'
  | 'release-lists'
  | 'release-not-compared'
  | 'required'
  | 'unusual-release'
  | 'level-below-control'
  | 'relido-conflict'
  | 'nato-owner'
  | 'control-use'
  | 'authority-line-unread'
  | 'wrong-markings'
  | 'leading-slashes'
  | 'house-settings'
  | 'foreign-controls'
  | 'counted-shorter'
  | 'missing-declassify-on'
  | 'retired-code'
  | 'undated-exemption'
  | 'old-human-source';
const raw = (name: Fixture): string =>
  readFileSync(new URL(`./fixtures/native-marking-findings-v1-${name}.fixture`, import.meta.url), 'utf8');
const read = (text: string) => parseNativeMarkingFindingsJson(text, 65_536);
const edited = (name: Fixture, edit: (wire: Record<string, any>) => void): string => {
  const wire = JSON.parse(raw(name));
  edit(wire);
  return JSON.stringify(wire);
};
const bannerText = readFileSync(
  new URL('./fixtures/native-page-banner-v2-orcon-answered.fixture', import.meta.url),
  'utf8',
);

void test('an extra banner control asks the banner and each portion, and one answer settles them', () => {
  const asked = read(raw('orcon'));
  assert.equal(asked.binding.contribution_id, 'portion-2');
  assert.deepEqual(asked.lanes, { banner: 'complete', portion: 'complete', authority: 'complete' });
  const banner = asked.items.find((f) => f.template === 'controls_not_on_page')!;
  assert.equal(banner.lane, 'banner');
  assert.deepEqual(banner.asks?.items, [{ kind: 'control', value: 'ORCON' }]);
  assert.equal(banner.asks?.answer, 'drops');
  const portions = asked.items.filter((f) => f.template === 'portion_may_hold_controls');
  assert.equal(portions.length, 2);
  const first = portions[0]!;
  assert.deepEqual(first.attention, { outcome: 'needs_fact', needs_person: 'required', blocks: 'finalize' });
  assert.deepEqual(first.anchor.span, { start: '22', end: '29' });
  assert.match(first.says.text, /^This page's banner carries ORCON, but no portion on the page does\./);
  assert.deepEqual(answersFor(first), [
    { item: { kind: 'control', value: 'ORCON' }, answer: 'holds', scope_id: first.anchor.scope_id, start: '22' },
  ]);

  const answered = read(raw('orcon-answered'));
  assert.deepEqual(
    answered.answers,
    answersFor(first).map(({ start: _, ...answer }) => answer),
  );
  assert.deepEqual(
    answered.items.map((f) => f.template),
    ['portion_holds_controls'],
  );
  assert.equal(answered.items[0]!.asks, null);
  assert.throws(() => answersFor(answered.items[0]!), /asks nothing/);
});

void test('the page banner v2 follows the answer and names it in its supports', () => {
  const banner = parseNativePageBannerJson(bannerText, 65_536);
  assert.equal(banner.schema, 'knitli.native-page-banner.v2');
  assert.equal(banner.proposed.outcome, 'generated');
  if (banner.proposed.outcome !== 'generated') return;
  assert.equal(banner.proposed.text, 'SECRET//ORCON/NOFORN');
  assert.ok(banner.proposed.supports.some((s) => s.kind === 'hold_answer' && s.index === '0'));
  assert.deepEqual(banner.answers, read(raw('orcon-answered')).answers);
  const noAnswers = JSON.parse(bannerText);
  noAnswers.answers = [];
  assert.throws(() => parseNativePageBannerJson(JSON.stringify(noAnswers), 65_536), /names no answer/);
  const asV1 = JSON.parse(bannerText);
  asV1.schema = 'knitli.native-page-banner.v1';
  assert.throws(() => parseNativePageBannerJson(JSON.stringify(asV1), 65_536), /keys/);
  delete asV1.answers;
  assert.throws(() => parseNativePageBannerJson(JSON.stringify(asV1), 65_536), /names no answer/);
});

void test('a banner built on an answer is stale once the answer changes or is withdrawn', () => {
  const banner = parseNativePageBannerJson(bannerText, 65_536);
  const current = pageBannerEvaluationBasis(banner)!;
  assert.ok(current.questionRevisions.hold_answers);
  assert.equal(readPageBannerProposal(banner, current, [])?.text, 'SECRET//ORCON/NOFORN');
  const withdrawn = JSON.parse(bannerText);
  withdrawn.answers = [];
  withdrawn.proposed.supports = withdrawn.proposed.supports.filter((s: { kind: string }) => s.kind !== 'hold_answer');
  const afterWithdrawal = pageBannerEvaluationBasis(parseNativePageBannerJson(JSON.stringify(withdrawn), 65_536));
  assert.deepEqual(afterWithdrawal?.questionRevisions, {});
  assert.equal(readPageBannerProposal(banner, afterWithdrawal, []), null, 'a withdrawn answer is stale');
  const changed = JSON.parse(bannerText);
  changed.answers[0].answer = 'drops';
  const afterChange = pageBannerEvaluationBasis(parseNativePageBannerJson(JSON.stringify(changed), 65_536));
  assert.equal(readPageBannerProposal(banner, afterChange, []), null, 'a changed answer is stale');
});

void test('the banner row records that no portion holds the item', () => {
  const banner = read(raw('orcon')).items.find((f) => f.template === 'controls_not_on_page')!;
  assert.match(banner.says.text, /Does a portion on this page hold ORCON information\?/);
  assert.deepEqual(answersFor(banner), [
    { item: { kind: 'control', value: 'ORCON' }, answer: 'drops', scope_id: banner.anchor.scope_id, start: '0' },
  ]);
});

void test('portion findings ride the same wire in source order and quote no source text', () => {
  const view = read(raw('portions'));
  const level = view.items.find((f) => f.template === 'portion_level_form')!;
  assert.equal(level.lane, 'portion');
  assert.equal(level.facts.short, 'S');
  assert.equal(level.says.text, 'This is how a banner line writes this classification. A portion mark writes it `S`.');
  assert.ok(view.items.some((f) => f.template === 'out_of_order'));
  assert.ok(!raw('portions').includes('(SECRET//NF)'));
});

void test('a marking with no leading slashes is a portion-lane row at its classification', () => {
  const found = read(raw('leading-slashes'))
    .items.flatMap((f) => [...atEachPlace(f)])
    .filter((f) => f.template === 'leading_slashes_missing');
  assert.equal(found.length, 3);
  for (const row of found) {
    assert.equal(row.lane, 'portion');
    assert.equal(row.severity, 'error');
    assert.equal(row.attention, null);
    assert.deepEqual(row.facts.written, row.anchor.span);
  }
});

void test('a control a portion needs and leaves out is a portion row naming the control', () => {
  const row = read(raw('required')).items.find((f) => f.template === 'required_control_missing')!;
  assert.equal(row.lane, 'portion');
  assert.equal(row.severity, 'error');
  assert.equal(row.attention, null);
  assert.equal(row.facts.control, 'NOFORN');
  assert.deepEqual(row.facts.cause, row.anchor.span);
});

void test('a NATO control on a U.S. portion that does not name NATO is a portion row at the control', () => {
  const row = read(raw('nato-owner')).items.find((f) => f.template === 'nato_owner_missing')!;
  assert.equal(row.lane, 'portion');
  assert.equal(row.severity, 'error');
  assert.equal(row.attention, null);
  assert.deepEqual(row.facts.control, row.anchor.span);
  assert.match(row.says.text, /must also carry FGI NATO\.$/);
});

void test('a REL TO list with no USA is a portion row at the country USA goes before', () => {
  const row = read(raw('release-lists')).items.find((f) => f.template === 'release_list_without_usa')!;
  assert.equal(row.lane, 'portion');
  assert.equal(row.severity, 'error');
  assert.equal(row.attention, null);
  assert.deepEqual(row.facts.before, row.anchor.span);
  assert.equal(row.says.text, 'A REL TO list must name USA first, and this one does not name USA.');
});

void test('a banner that allows display its portions do not support is a banner row naming the countries', () => {
  const row = read(raw('release-lists')).items.find((f) => f.template === 'displays_wider_than_page')!;
  assert.equal(row.lane, 'banner');
  assert.equal(row.severity, 'error');
  assert.equal(row.attention?.needs_person, 'none');
  assert.deepEqual(row.facts.countries, ['GBR']);
  assert.deepEqual(row.facts.banner, row.anchor.span);
});

void test('each wrong marking the engine now names is a portion row at the place it is wrong', () => {
  const view = read(raw('wrong-markings'));
  const row = (template: string) => view.items.find((f) => f.template === template)!;
  for (const [template, severity, fact] of [
    ['wrong_separator', 'error', 'separator'],
    ['list_separator', 'warning', 'written'],
    ['control_in_release_list', 'error', 'control'],
    ['release_conflict', 'error', 'release'],
    ['release_lists_differ', 'error', 'second'],
    ['release_list_missing', 'error', 'written'],
    ['usa_as_foreign_owner', 'error', 'owner'],
    ['unknown_control', 'warning', 'control'],
  ] as const) {
    assert.equal(row(template).lane, 'portion', template);
    assert.equal(row(template).severity, severity, template);
    assert.ok(row(template).facts[fact], template);
  }
  assert.equal(row('wrong_separator').facts.write, '//');
  assert.equal(row('release_conflict').facts.keep, 'NOFORN');
  assert.equal(row('release_lists_differ').attention?.needs_person, 'required');
});

void test('an owner beside FGI, a compartment off the published list and WAIVED with no program are portion rows', () => {
  for (const template of ['owner_beside_fgi', 'unlisted_compartment', 'waived_without_program', 'programs_not_named']) {
    const text = edited('wrong-markings', (w) => {
      w.items.find((f: { template: string }) => f.template === 'unknown_control').template = template;
    });
    const row = read(text).items.find((f) => f.template === template)!;
    assert.equal(row.lane, 'portion', template);
    assert.ok(row.facts.control, template);
  }
});

void test('HVSACO beside a special access program needs a person and holds the document', () => {
  const says =
    '`HVSACO` is for information that is not special access, and this portion names a special access program.';
  const text = edited('wrong-markings', (w) => {
    const row = w.items.find((f: { template: string }) => f.template === 'release_lists_differ');
    Object.assign(row, {
      template: 'hvsaco_beside_program',
      facts: { control: row.anchor.span },
      says: { text: says },
    });
  });
  const row = read(text).items.find((f) => f.template === 'hvsaco_beside_program')!;
  assert.equal(row.lane, 'portion');
  assert.equal(row.severity, 'error');
  assert.deepEqual(row.attention, { outcome: 'needs_fact', needs_person: 'required', blocks: 'finalize' });
  assert.deepEqual(row.facts, { control: row.anchor.span });
  assert.equal(row.says.text, says);
});

void test('a release marking beside UCNI is a question, and holds the document only in a classified portion', () => {
  const says =
    '`DCNI` information is NOFORN until its originator approves its release, and this marking also has `REL TO USA, GBR`. If the originator approved that, keep `REL TO USA, GBR`. If not, write NOFORN instead.';
  for (const [classified, severity, attention] of [
    [true, 'error', { outcome: 'needs_fact', needs_person: 'required', blocks: 'finalize' }],
    [false, 'warning', { outcome: 'withheld', needs_person: 'optional', blocks: 'never' }],
  ] as const) {
    const text = edited('wrong-markings', (w) => {
      const row = w.items.find((f: { template: string }) => f.template === 'release_lists_differ');
      Object.assign(row, {
        template: 'ucni_release_unconfirmed',
        severity,
        attention,
        facts: { control: row.anchor.span, release: row.anchor.span, classified },
        says: { text: says },
      });
    });
    const row = read(text).items.find((f) => f.template === 'ucni_release_unconfirmed')!;
    assert.equal(row.lane, 'portion');
    assert.equal(row.severity, severity);
    assert.deepEqual(row.attention, attention);
    assert.equal(row.facts.classified, classified);
    assert.deepEqual(row.facts.release, row.anchor.span);
    assert.equal(row.says.text, says);
  }
});

void test('a name that is itself a marking word needs a person and holds the document', () => {
  const says = '`GBR` is a country code, so it cannot also be the name of a program, compartment or subcompartment.';
  const text = edited('wrong-markings', (w) => {
    const row = w.items.find((f: { template: string }) => f.template === 'release_lists_differ');
    Object.assign(row, {
      template: 'name_not_allowed',
      facts: { name: row.anchor.span, cause: 'country' },
      says: { text: says },
    });
  });
  const row = read(text).items.find((f) => f.template === 'name_not_allowed')!;
  assert.equal(row.lane, 'portion');
  assert.equal(row.severity, 'error');
  assert.deepEqual(row.attention, { outcome: 'needs_fact', needs_person: 'required', blocks: 'finalize' });
  assert.deepEqual(row.facts.name, row.anchor.span);
  assert.equal(row.facts.cause, 'country');
  assert.equal(row.says.text, says);
});

void test('a special access program the engine cannot confirm is a warning, and an impossible abbreviation holds the document', () => {
  for (const [severity, fits, attention] of [
    ['warning', true, { outcome: 'withheld', needs_person: 'optional', blocks: 'never' }],
    ['error', false, { outcome: 'needs_fact', needs_person: 'required', blocks: 'finalize' }],
  ] as const) {
    const text = edited('wrong-markings', (w) => {
      const row = w.items.find((f: { template: string }) => f.template === 'unknown_control');
      Object.assign(row, {
        template: 'unknown_program',
        severity,
        attention,
        facts: { name: row.anchor.span, fits_abbreviation: fits },
      });
    });
    const row = read(text).items.find((f) => f.template === 'unknown_program')!;
    assert.equal(row.lane, 'portion');
    assert.equal(row.severity, severity);
    assert.deepEqual(row.attention, attention);
    assert.deepEqual(row.facts.name, row.anchor.span);
    assert.equal(row.facts.fits_abbreviation, fits);
  }
});

void test('findings about a page and its banner line are read in the banner lane', () => {
  for (const template of [
    'no_banner_at_edge',
    'fgi_banner_over_joint_page',
    'foreign_banner_over_us_page',
    'joint_banner_over_foreign_page',
    'displays_narrower_than_page',
    'leaves_out_relido',
    'overall_differs_from_file',
  ]) {
    const text = edited('release-lists', (w) => {
      w.items.find((f: { lane: string }) => f.lane === 'banner').template = template;
    });
    assert.equal(read(text).items.find((f) => f.template === template)?.lane, 'banner');
  }
});

void test('program names the engine cannot match are a note on the banner line that holds nothing', () => {
  const says =
    'the portions on this page carry SAR-XY, and this banner line carries SAR-BUTTER POPCORN. marque cannot tell whether they are the same program.';
  const text = edited('release-lists', (w) => {
    const row = w.items.find((f: { lane: string }) => f.lane === 'banner');
    Object.assign(row, {
      template: 'programs_not_matched',
      severity: 'info',
      attention: { outcome: 'needs_fact', needs_person: 'optional', blocks: 'never' },
      facts: { banner: row.anchor.span, written: ['SAR-BUTTER POPCORN'], held: ['SAR-XY'] },
      says: { text: says },
      asks: null,
    });
  });
  const row = read(text).items.find((f) => f.template === 'programs_not_matched')!;
  assert.equal(row.lane, 'banner');
  assert.equal(row.severity, 'info');
  assert.deepEqual(row.attention, { outcome: 'needs_fact', needs_person: 'optional', blocks: 'never' });
  assert.deepEqual(row.facts.written, ['SAR-BUTTER POPCORN']);
  assert.deepEqual(row.facts.held, ['SAR-XY']);
  assert.equal(row.says.text, says);
});

void test('a REL TO line where the portions keep EYES ONLY is a warning on the banner line that needs nobody', () => {
  const says =
    'the portions on this page use EYES ONLY, which was still in use on the date of this document. This banner line should list the same countries that way: USA/GBR EYES ONLY.';
  const text = edited('release-lists', (w) => {
    const row = w.items.find((f: { lane: string }) => f.lane === 'banner');
    Object.assign(row, {
      template: 'rel_to_in_place_of_eyes',
      severity: 'warning',
      attention: { outcome: 'available', needs_person: 'none', blocks: 'never' },
      facts: { banner: row.anchor.span, countries: ['USA', 'GBR'] },
      says: { text: says },
      asks: null,
    });
  });
  const row = read(text).items.find((f) => f.template === 'rel_to_in_place_of_eyes')!;
  assert.equal(row.lane, 'banner');
  assert.equal(row.severity, 'warning');
  assert.deepEqual(row.attention, { outcome: 'available', needs_person: 'none', blocks: 'never' });
  assert.deepEqual(row.facts.countries, ['USA', 'GBR']);
  assert.equal(row.says.text, says);
});

void test('a banner line whose release could not be checked is a warning that holds the document', () => {
  const rows = read(raw('release-not-compared'))
    .items.flatMap((f) => [...atEachPlace(f)])
    .filter((f) => f.template === 'release_not_compared');
  assert.equal(rows.length, 2, 'one for the line at the top of the page and one for the line at the bottom');
  for (const row of rows) {
    assert.equal(row.lane, 'banner');
    assert.equal(row.severity, 'warning');
    assert.deepEqual(row.attention, { outcome: 'needs_fact', needs_person: 'required', blocks: 'finalize' });
    assert.deepEqual(row.facts.banner, row.anchor.span);
    assert.match(row.says.text, /release marking could not be checked/);
  }
});

void test('a release marking on a control that is rarely released is an optional warning at the control', () => {
  const row = read(raw('unusual-release')).items.find((f) => f.template === 'unusual_release')!;
  assert.equal(row.lane, 'portion');
  assert.equal(row.severity, 'warning');
  assert.deepEqual(row.attention, { outcome: 'withheld', needs_person: 'optional', blocks: 'never' });
  assert.deepEqual(row.facts.control, { start: '34', end: '37' });
  assert.match(row.says.text, /is cleared for release\./);
});

void test('a portion that mixes sources is an optional warning that never holds the document', () => {
  const row = read(
    edited('unusual-release', (w) => {
      Object.assign(w.items[0], {
        template: 'mixed_portion',
        facts: { mixed: 'us_and_foreign', others: '2' },
        says: { text: 'This portion mixes U.S. and foreign information.' },
      });
    }),
  ).items[0]!;
  assert.equal(row.template, 'mixed_portion');
  assert.equal(row.lane, 'portion');
  assert.deepEqual(row.attention, { outcome: 'withheld', needs_person: 'optional', blocks: 'never' });
  assert.deepEqual(row.facts, { mixed: 'us_and_foreign', others: '2' });
});

void test('a reminder to keep information apart is a note that never holds the document', () => {
  const row = read(
    edited('unusual-release', (w) => {
      Object.assign(w.items[0], {
        template: 'keep_apart',
        severity: 'info',
        facts: { held: 'exdis' },
        says: { text: 'A reminder: keep EXDIS information in a portion of its own.' },
      });
    }),
  ).items[0]!;
  assert.equal(row.template, 'keep_apart');
  assert.equal(row.severity, 'info');
  assert.equal(row.lane, 'portion');
  assert.deepEqual(row.attention, { outcome: 'withheld', needs_person: 'optional', blocks: 'never' });
  assert.deepEqual(row.facts, { held: 'exdis' });
});

void test('a banner line read across a line break is an optional warning over the lines it joined', () => {
  const says = 'This banner line runs over more than one line, and marque read it as one line.';
  const row = read(
    edited('unusual-release', (w) => {
      Object.assign(w.items[0], {
        template: 'banner_line_wrapped',
        facts: { written: w.items[0].anchor.span },
        says: { text: says },
      });
    }),
  ).items[0]!;
  assert.equal(row.template, 'banner_line_wrapped');
  assert.equal(row.lane, 'portion');
  assert.equal(row.severity, 'warning');
  assert.deepEqual(row.attention, { outcome: 'withheld', needs_person: 'optional', blocks: 'never' });
  assert.deepEqual(row.facts.written, row.anchor.span);
  assert.equal(row.says.text, says);
});

void test('a portion below the level its control requires is an error that names both levels', () => {
  const row = read(raw('level-below-control')).items.find((f) => f.template === 'level_below_control')!;
  assert.equal(row.lane, 'portion');
  assert.equal(row.severity, 'error');
  assert.equal(row.facts.written, 'SECRET');
  assert.equal(row.facts.required, 'TOP SECRET');
  assert.deepEqual(row.facts.cause, { start: '31', end: '36' });
  assert.match(row.says.text, /requires at least TOP SECRET/);
});

void test('a marking above the highest level the system supports is critical and holds the document', () => {
  const text = edited('level-below-control', (w) => {
    Object.assign(w.items[0], {
      template: 'above_system_maximum',
      severity: 'critical',
      attention: { outcome: 'needs_fact', needs_person: 'required', blocks: 'finalize' },
      facts: { level: 'TOP SECRET', maximum: 'SECRET' },
    });
  });
  const row = read(text).items[0]!;
  assert.equal(row.lane, 'portion');
  assert.equal(row.severity, 'critical');
  assert.equal(row.attention?.blocks, 'finalize');
  assert.deepEqual(row.facts, { level: 'TOP SECRET', maximum: 'SECRET' });
});

void test('an SCI marking on a system without SCI is critical at the control', () => {
  const text = edited('level-below-control', (w) => {
    Object.assign(w.items[0], {
      template: 'sci_not_supported',
      severity: 'critical',
      attention: { outcome: 'needs_fact', needs_person: 'required', blocks: 'finalize' },
      facts: { control: { start: '31', end: '33' } },
    });
  });
  const row = read(text).items[0]!;
  assert.equal(row.lane, 'portion');
  assert.equal(row.severity, 'critical');
  assert.equal(row.attention?.blocks, 'finalize');
  assert.deepEqual(row.facts, { control: { start: '31', end: '33' } });
});

void test('a marking outside what the system may hold is critical and names the limit', () => {
  const read_as = (facts: object) =>
    read(
      edited('level-below-control', (w) => {
        Object.assign(w.items[0], {
          template: 'outside_system_limits',
          severity: 'critical',
          attention: { outcome: 'needs_fact', needs_person: 'required', blocks: 'finalize' },
          facts,
        });
      }),
    ).items[0]!;
  const control = { start: '31', end: '33' };
  const program = read_as({ limit: 'sar', missing: [], control });
  assert.equal(program.lane, 'portion');
  assert.equal(program.severity, 'critical');
  assert.equal(program.attention?.blocks, 'finalize');
  assert.deepEqual(program.facts, { limit: 'sar', missing: [], control });
  const release = read_as({ limit: 'release', missing: ['CAN', 'NZL'], control: null });
  assert.deepEqual(release.facts.missing, ['CAN', 'NZL']);
});

void test('a level the engine could not read is a portion finding at the level', () => {
  const text = edited('level-below-control', (w) => {
    Object.assign(w.items[0], {
      template: 'level_unread',
      attention: { outcome: 'needs_fact', needs_person: 'required', blocks: 'finalize' },
      facts: { written: { start: '31', end: '33' }, level: 'SECRET', cause: { start: '35', end: '37' } },
    });
  });
  const row = read(text).items[0]!;
  assert.equal(row.lane, 'portion');
  assert.equal(row.severity, 'error');
  assert.equal(row.facts.level, 'SECRET');
});

void test('a control written in the other form names the form that belongs there', () => {
  const text = edited('level-below-control', (w) => {
    Object.assign(w.items[0], {
      template: 'control_form',
      attention: null,
      facts: { written: { start: '35', end: '41' }, form: 'NF', banner: false },
    });
  });
  const row = read(text).items[0]!;
  assert.equal(row.lane, 'portion');
  assert.equal(row.severity, 'error');
  assert.deepEqual(row.facts, { written: { start: '35', end: '41' }, form: 'NF', banner: false });
});

void test('a JOINT marking that leaves out USA is a portion finding at an owner it names', () => {
  const text = edited('level-below-control', (w) => {
    Object.assign(w.items[0], {
      template: 'joint_without_usa',
      attention: null,
      facts: { owner: { start: '39', end: '42' } },
    });
  });
  const row = read(text).items[0]!;
  assert.equal(row.lane, 'portion');
  assert.equal(row.severity, 'error');
  assert.deepEqual(row.facts, { owner: { start: '39', end: '42' } });
});

void test('a JOINT marking that names only USA is a portion error at that owner', () => {
  const text = edited('level-below-control', (w) => {
    Object.assign(w.items[0], {
      template: 'joint_without_co_owner',
      attention: null,
      facts: { owner: { start: '39', end: '42' } },
    });
  });
  const row = read(text).items[0]!;
  assert.equal(row.lane, 'portion');
  assert.equal(row.severity, 'error');
  assert.deepEqual(row.facts, { owner: { start: '39', end: '42' } });
});

void test('a control out of place says what to remove or write, and a country in two lists needs a person', () => {
  const items = read(raw('control-use')).items;
  const rows = (template: string) => items.filter((f) => f.template === template);
  const aside = rows('control_set_aside');
  assert.deepEqual(
    aside.map((f) => [f.lane, f.severity, f.facts.sigma]),
    [
      ['portion', 'error', false],
      ['portion', 'error', true],
    ],
  );
  assert.deepEqual(
    rows('unclassified_only_control').map((f) => f.facts.write),
    ['NF and LES', null],
  );
  const [both] = rows('country_in_both_lists');
  assert.equal(both?.attention?.needs_person, 'required');
  assert.equal(both?.attention?.blocks, 'finalize');
});

void test('a U.S. control on a foreign portion is an error, a warning or a question', () => {
  const items = read(raw('foreign-controls')).items;
  const rows = (template: string) => items.filter((f) => f.template === template);
  assert.deepEqual(
    rows('us_control_on_foreign').map((f) => [f.lane, f.severity]),
    [['portion', 'error']],
  );
  assert.deepEqual(
    rows('relido_on_foreign').map((f) => [f.lane, f.severity, f.facts.write_noforn]),
    [
      ['portion', 'error', true],
      ['portion', 'warning', false],
    ],
  );
  const asked = rows('us_information_question');
  assert.deepEqual(
    asked.map((f) => [f.facts.sci === null, f.facts.proposal, f.attention?.blocks]),
    [
      [true, false, 'never'],
      [false, true, 'never'],
    ],
  );
  const row = asked[0]!;
  assert.deepEqual(usInformationAnswerFor(row, 'present'), {
    scope_id: row.anchor.scope_id,
    answer: 'present',
    start: row.anchor.span.start,
  });
});

void test('RELIDO beside a control that rules it out is an error that says what to write', () => {
  const row = read(raw('relido-conflict')).items.find((f) => f.template === 'relido_conflict')!;
  assert.equal(row.lane, 'portion');
  assert.equal(row.severity, 'error');
  assert.equal(row.facts.control, 'ORCON');
  assert.deepEqual(row.facts.cause, { start: '26', end: '28' });
  assert.equal(row.facts.write_noforn, true);
  assert.match(row.says.text, /Replace RELIDO with NOFORN/);
});

void test('the reader refuses findings that disagree with themselves', () => {
  const refused: [string, (wire: Record<string, any>) => void, RegExp][] = [
    ['an unknown template', (w) => (w.items[0].template = 'made_up'), /template/],
    ['a banner template in the portion lane', (w) => (w.items[0].lane = 'portion'), /lane/],
    ['a question on the other side', (w) => (w.items[0].asks.answer = 'holds'), /asks/],
    ['a question at another scope', (w) => (w.items[0].asks.scope_id = '99'), /asks/],
    ['a question with its asks removed', (w) => (w.items[0].asks = null), /no asks/],
    ['a question for nobody', (w) => (w.items[0].attention.needs_person = 'none'), /without a person/],
    ['a question for a person in Sentry mode', (w) => (w.mode = 'sentry'), /a person in Sentry mode/],
    ['rows out of order', (w) => w.items.reverse(), /source order/],
    ['a span that ends before it starts', (w) => (w.items[0].anchor.span = { start: '9', end: '1' }), /order/],
    ['an empty binding value', (w) => (w.binding.viewer_id = ' '), /binding/],
    ['an extra key', (w) => (w.items[0].extra = true), /keys/],
    ['an unknown lane state', (w) => (w.lanes.portion = 'not_carried'), /lanes/],
  ];
  for (const [what, edit, error] of refused) assert.throws(() => read(edited('orcon', edit)), error, what);
});

const sourceText = (name: 'orcon-answered' | 'us-information-absent'): string =>
  readFileSync(new URL(`./fixtures/native-source-marking-v3-${name}.fixture`, import.meta.url), 'utf8');
const source = (text: string) => parseNativeSourceMarkingV3Json(text, 65_536);

void test('an answered U.S. information question leaves the findings and is echoed', () => {
  const asked = read(raw('us-information'));
  assert.equal(asked.us_information, undefined);
  const row = asked.items.find((f) => f.template === 'us_information_question')!;
  assert.deepEqual(row.asks, { items: [], answer: 'present_or_absent', scope_id: row.anchor.scope_id });
  assert.equal(row.attention?.needs_person, 'optional');
  assert.throws(() => answersFor(row), /usInformationAnswerFor/);
  assert.match(row.says.text, /Does it contain unilaterally produced U\.S\. information\?$/);
  const answer = usInformationAnswerFor(row, 'absent');
  assert.deepEqual(answer, { scope_id: row.anchor.scope_id, answer: 'absent', start: '0' });

  const answered = read(raw('us-information-answered'));
  assert.deepEqual(answered.us_information, [{ scope_id: answer.scope_id, answer: 'absent' }]);
  assert.ok(!answered.items.some((f) => f.template === 'us_information_question'));
  assert.throws(() => usInformationAnswerFor(answered.items[0]!, 'present'), /no U\.S\. information question/);
  assert.throws(() => usInformationAnswerFor(row, 'maybe' as never), /answer/);
});

void test('the reader refuses a U.S. information question in the wrong shape', () => {
  const question = (w: Record<string, any>) => w.items.find((r: any) => r.template === 'us_information_question');
  const refused: [string, (wire: Record<string, any>) => void, RegExp][] = [
    ['its asks removed', (w) => (question(w).asks = null), /no asks/],
    ['an item named', (w) => question(w).asks.items.push({ kind: 'owner', value: 'GBR' }), /asks\.items/],
    ['a hold answer', (w) => (question(w).asks.answer = 'holds'), /asks/],
    ['another scope', (w) => (question(w).asks.scope_id = '99'), /asks/],
    ['no person needed', (w) => (question(w).attention.needs_person = 'none'), /without a person/],
  ];
  for (const [what, edit, error] of refused) assert.throws(() => read(edited('us-information', edit)), error, what);
});

void test('the reader refuses U.S. information answers that disagree with the findings', () => {
  const refused: [string, (wire: Record<string, any>) => void, RegExp][] = [
    ['an empty answer list', (w) => (w.us_information = []), /empty/],
    ['an unknown answer', (w) => (w.us_information[0].answer = 'unknown'), /answer/],
    ['an extra key on an answer', (w) => (w.us_information[0].extra = true), /keys/],
    [
      'a question already answered',
      (w) =>
        w.items.push(
          JSON.parse(raw('us-information')).items.find((r: any) => r.template === 'us_information_question'),
        ),
      /already answered/,
    ],
  ];
  for (const [what, edit, error] of refused)
    assert.throws(() => read(edited('us-information-answered', edit)), error, what);
});

void test('a portion view follows a hold answer, names it, and is stale once it changes', () => {
  const view = source(sourceText('orcon-answered'));
  assert.equal(view.proposed.outcome, 'generated');
  if (view.proposed.outcome !== 'generated') return;
  assert.equal(view.proposed.text, '(S//OC/NF)');
  assert.ok(view.proposed.supports.some((s) => s.kind === 'hold_answer' && s.index === '0'));
  assert.equal(view.answers?.length, 1);
  assert.equal(view.answers?.[0]?.answer, 'holds');
  assert.equal(view.us_information, undefined);
  const current = sourceMarkingEvaluationBasis(view)!;
  assert.ok(current.questionRevisions.hold_answers);
  assert.equal(readSourceMarkingProposal(view, current)?.outcome.kind, 'generated');
  const changed = JSON.parse(sourceText('orcon-answered'));
  changed.answers[0].answer = 'drops';
  const afterChange = sourceMarkingEvaluationBasis(source(JSON.stringify(changed)));
  assert.equal(readSourceMarkingProposal(view, afterChange), null, 'a changed answer is stale');

  const noAnswers = JSON.parse(sourceText('orcon-answered'));
  delete noAnswers.answers;
  assert.throws(() => source(JSON.stringify(noAnswers)), /names no answer/);
  noAnswers.answers = [];
  assert.throws(() => source(JSON.stringify(noAnswers)), /empty/);
});

void test('a portion view follows the U.S. information answer and is stale once it changes', () => {
  const view = source(sourceText('us-information-absent'));
  assert.equal(view.us_information, 'absent');
  assert.equal(view.answers, undefined);
  assert.equal(view.proposed.outcome === 'generated' && view.proposed.text, '(//GBR S//TK//NF)');
  const current = sourceMarkingEvaluationBasis(view)!;
  assert.equal(current.questionRevisions.us_information, 'absent');
  const unanswered = JSON.parse(sourceText('us-information-absent'));
  delete unanswered.us_information;
  const before = sourceMarkingEvaluationBasis(source(JSON.stringify(unanswered)));
  assert.deepEqual(before?.questionRevisions, {});
  assert.equal(readSourceMarkingProposal(view, before), null, 'a withdrawn answer is stale');
  const wrong = JSON.parse(sourceText('us-information-absent'));
  wrong.us_information = 'unknown';
  assert.throws(() => source(JSON.stringify(wrong)), /us_information/);
});

void test('a processing limit rides the findings wire with the sentence marque check prints', () => {
  const view = read(raw('limit'));
  assert.equal(view.lanes.portion, 'partial');
  const here = view.limits?.find((l) => l.reach === 'here');
  assert.ok(here?.span);
  assert.equal(
    here.says.text,
    'marque reached a processing limit here, so markings from this point on were not checked.',
  );
  assert.equal(here.banner_lines_not_compared, null);
  assert.equal(read(raw('orcon')).limits, undefined);
});

void test('the reader refuses limits that disagree with themselves', () => {
  const refused: [string, (wire: Record<string, any>) => void, RegExp][] = [
    ['an empty limit list', (w) => (w.limits = []), /empty/],
    ['an unknown reach', (w) => (w.limits[0].reach = 'made_up'), /reach/],
    ['a limit here with no place', (w) => (w.limits[0].span = null), /span/],
    ['a place on a limit with none', (w) => (w.limits[1].span = { start: '0', end: '1' }), /span/],
    ['a comparison flag off the authority block', (w) => (w.limits[0].banner_lines_not_compared = true), /compared/],
    ['every lane complete', (w) => (w.lanes = { banner: 'complete', portion: 'complete' }), /every lane complete/],
    [
      'every lane complete with the authority lane',
      (w) => (w.lanes = { banner: 'complete', portion: 'complete', authority: 'complete' }),
      /every lane complete/,
    ],
    ['an extra key', (w) => (w.limits[0].extra = true), /keys/],
  ];
  for (const [what, edit, error] of refused) assert.throws(() => read(edited('limit', edit)), error, what);
});

const sourceListRow = () => ({
  lane: 'authority',
  template: 'source_list_needed',
  severity: 'error',
  attention: { outcome: 'available', needs_person: 'none', blocks: 'never' },
  anchor: { scope_id: null, span: { start: '900', end: '918' } },
  says: {
    text: 'This Derived From line names one source, but the document draws on 2. Every source must be listed on or with the document, each with its own Declassify On.',
  },
  proposed_level: null,
  facts: {
    sources: [
      {
        derived_from: { start: '900', end: '918' },
        declassify_on: { start: '933', end: '941' },
        declassify_on_kind: 'written',
      },
      { derived_from: { start: '990', end: '1008' }, declassify_on: null, declassify_on_kind: 'event' },
    ],
  },
  asks: null,
});
const withAuthority = (edit: (wire: Record<string, any>) => void = () => {}) =>
  edited('orcon', (w) => {
    w.lanes.authority = 'complete';
    w.items.push(sourceListRow());
    edit(w);
  });

void test('an authority block row carries the generated source list and never an event span', () => {
  const view = read(withAuthority());
  assert.equal(view.lanes.authority, 'complete');
  const row = view.items.at(-1)!;
  assert.equal(row.lane, 'authority');
  assert.equal(row.template, 'source_list_needed');
  assert.deepEqual(row.attention, { outcome: 'available', needs_person: 'none', blocks: 'never' });
  const facts = row.facts as { sources: { declassify_on_kind: string; declassify_on: unknown }[] };
  assert.deepEqual(
    facts.sources.map((line) => [line.declassify_on_kind, line.declassify_on === null]),
    [
      ['written', false],
      ['event', true],
    ],
  );
  const older = read(edited('orcon', (w) => delete w.lanes.authority));
  assert.equal(older.lanes.authority, undefined, 'an engine without the lane still reads');
});

void test('the reader refuses authority block rows that disagree with themselves', () => {
  const last = (w: Record<string, any>) => w.items[w.items.length - 1];
  const refused: [string, (wire: Record<string, any>) => void, RegExp][] = [
    ['an authority template in the portion lane', (w) => (last(w).lane = 'portion'), /lane/],
    ['an authority row with no authority lane', (w) => delete w.lanes.authority, /no authority lane/],
    [
      'an event that sends its span',
      (w) => (last(w).facts.sources[1].declassify_on = { start: '1', end: '2' }),
      /declassify_on/,
    ],
    ['a written value with no span', (w) => (last(w).facts.sources[0].declassify_on = null), /declassify_on/],
    ['a list of one source', (w) => last(w).facts.sources.pop(), /sources/],
    [
      'an unknown instruction kind',
      (w) => (last(w).facts.sources[0].declassify_on_kind = 'guessed'),
      /declassify_on_kind/,
    ],
    [
      'a shorter value with no event flag',
      (w) => {
        last(w).template = 'declassify_on_shorter';
        last(w).facts = { written: { start: '1', end: '2' }, longest: { start: '3', end: '4' } };
      },
      /keys/,
    ],
    ['an unknown authority lane state', (w) => (w.lanes.authority = 'skipped'), /lanes/],
  ];
  for (const [what, edit, error] of refused) assert.throws(() => read(withAuthority(edit)), error, what);
  const shorter = read(
    withAuthority((w) => {
      last(w).template = 'declassify_on_shorter';
      last(w).facts = {
        written: { start: '933', end: '941' },
        written_is_event: false,
        longest: { start: '1023', end: '1031' },
      };
    }),
  );
  assert.equal(shorter.items.at(-1)!.template, 'declassify_on_shorter');
});

void test('the engine sends the source list as spans, with an event left unquoted', () => {
  const view = read(raw('authority'));
  assert.equal(view.lanes.authority, 'complete');
  const [row] = view.items;
  assert.equal(row?.template, 'source_list_needed');
  assert.equal(row?.lane, 'authority');
  assert.match(row!.says.text, /^This Derived From line names one source, but the document draws on 2\./);
  assert.doesNotMatch(row!.says.text, /Multiple Sources/);
  const facts = row!.facts as { sources: { declassify_on_kind: string; declassify_on: unknown }[] };
  assert.deepEqual(
    facts.sources.map((line) => line.declassify_on_kind),
    ['written', 'event'],
  );
  assert.equal(facts.sources[1]!.declassify_on, null);
  assert.ok(!raw('authority').includes('closing'), 'no event words on the wire');
});

const repeatedRow = (facts: Record<string, unknown>) => ({
  ...sourceListRow(),
  template: 'declassify_on_repeated',
  says: { text: 'This authority block has two Declassify On lines.' },
  facts,
});
const span = (start: number, end: number) => ({ start: String(start), end: String(end) });

void test('a repeated Declassify On row says where both lines are and whether they agree', () => {
  const same = { first: span(10, 18), repeat: span(30, 38), first_kind: 'written', repeat_kind: 'written' };
  const row = (facts: Record<string, unknown>) =>
    withAuthority((w) => (w.items[w.items.length - 1] = repeatedRow(facts)));
  assert.equal(
    read(row({ ...same, same_value: true, longest: null })).items.at(-1)!.template,
    'declassify_on_repeated',
  );
  assert.deepEqual(
    read(row({ ...same, same_value: false, longest: span(30, 38) })).items.at(-1)!.facts.longest,
    span(30, 38),
  );
  assert.deepEqual(
    read(row({ ...same, repeat_kind: 'unread', same_value: false, longest: null })).items.at(-1)!.facts,
    { ...same, repeat_kind: 'unread', same_value: false, longest: null },
  );
  const refused: [string, Record<string, unknown>, RegExp][] = [
    ['a longest value beside the same value', { ...same, same_value: true, longest: span(30, 38) }, /longest/],
    ['a repeat before the first line', { ...same, repeat: span(0, 4), same_value: true, longest: null }, /repeat/],
    ['no same_value flag', { ...same, longest: null }, /keys/],
    [
      'a line kind the kit does not know',
      { ...same, first_kind: 'date', same_value: true, longest: null },
      /first_kind/,
    ],
    [
      'an unread line that has the same value',
      { ...same, repeat_kind: 'unread', same_value: true, longest: null },
      /same_value/,
    ],
    [
      'an unread line with a value to keep',
      { ...same, first_kind: 'unread', same_value: false, longest: span(30, 38) },
      /same_value/,
    ],
  ];
  for (const [what, facts, error] of refused) assert.throws(() => read(row(facts)), error, what);
});

const byteSpan = (text: string, part: string, from = 0) => {
  const at = text.indexOf(part, from);
  assert.ok(at >= 0, part);
  const bytes = (value: string) => new TextEncoder().encode(value).length;
  return span(bytes(text.slice(0, at)), bytes(text.slice(0, at + part.length)));
};

void test('the source list is quoted from the source text by byte span, and an event stays unquoted', () => {
  const text =
    'SECRET//NOFORN\nCafé note — Derived From: Source A,\n   20130108\nDeclassify On: 20380108\n' +
    'Derived From: Source B, 20150101\nDeclassify On: 25X1, closing of the office\n' +
    'Derived From: Source E, 20160101\n';
  const row = read(
    withAuthority((w) => {
      w.items[w.items.length - 1].facts.sources = [
        {
          derived_from: byteSpan(text, 'Source A,\n   20130108'),
          declassify_on: byteSpan(text, '20380108'),
          declassify_on_kind: 'written',
        },
        { derived_from: byteSpan(text, 'Source B, 20150101'), declassify_on: null, declassify_on_kind: 'event' },
        { derived_from: byteSpan(text, 'Source E, 20160101'), declassify_on: null, declassify_on_kind: 'unwritten' },
      ];
    }),
  ).items.at(-1)!;
  const entries = sourceListFor(row, text);
  assert.deepEqual(entries, [
    { source: 'Source A, 20130108', declassify_on: '20380108', declassify_on_kind: 'written' },
    { source: 'Source B, 20150101', declassify_on: null, declassify_on_kind: 'event' },
    { source: 'Source E, 20160101', declassify_on: null, declassify_on_kind: 'unwritten' },
  ]);
  assert.equal(
    sourceListText(entries),
    'Sources:\n' +
      '1. Source A, 20130108 (Declassify On: 20380108)\n' +
      '2. Source B, 20150101 (Declassify On: an event, as written in its authority block)\n' +
      '3. Source E, 20160101 (no Declassify On in its authority block)',
  );
  assert.ok(!sourceListText(entries).includes('closing'), 'no event words in the list');
  assert.throws(() => sourceListFor(row, 'short'), /outside text/);
  const cafe = new TextEncoder().encode(text.slice(0, text.indexOf('é'))).length;
  const split = {
    ...row,
    facts: {
      sources: [{ derived_from: span(cafe, cafe + 1), declassify_on: null, declassify_on_kind: 'unwritten' }],
    },
  };
  assert.throws(() => sourceListFor(split as typeof row, text), /splits a character/);
  assert.throws(() => sourceListFor({ ...row, template: 'declassify_on_shorter' }, text), /source_list_needed/);
});

void test('a place in another part of the document names that part', () => {
  const row = read(raw('other-part-portions')).items.find((f) => f.template === 'declassify_on_not_applicable')!;
  const facts = row.facts as any;
  assert.equal(facts.holds[0].portions, 'RD');
  assert.equal(facts.holds[0].at.contribution_id, 'portion-3');
  assert.equal('contribution_id' in facts.written, false);
  const edit = (change: (at: any, facts: any) => void) =>
    edited('other-part-portions', (w) => {
      const found = w.items.find((f: any) => f.template === 'declassify_on_not_applicable');
      change(found.facts.holds[0].at, found.facts);
    });
  assert.throws(() => read(edit((at) => (at.contribution_id = 'portion-2'))), /names the bound part/);
  assert.throws(() => read(edit((at) => (at.contribution_id = ''))), /contribution_id/);
  assert.throws(() => read(edit((at) => (at.contribution_id = null))), /contribution_id/);
  assert.throws(() => read(edit((_, f) => (f.written.contribution_id = 'portion-3'))), /written/);
});

void test('a source named in another part is quoted from that part, never from the bound text', () => {
  const page = (source: string, declassify: string) =>
    `SECRET//NOFORN\n(S//NF) First portion.\n\nClassified By: J. Doe, Analyst\nDerived From: ${source}\nDeclassify On: ${declassify}\n`;
  const text = page('Source A, 20130108', '20380108');
  const other = page('Source B, 20150101', '20400108');
  const row = read(raw('other-part-sources')).items.find((f) => f.template === 'source_list_needed')!;
  assert.deepEqual(sourceListFor(row, text, new Map([['portion-3', other]])), [
    { source: 'Source A, 20130108', declassify_on: '20380108', declassify_on_kind: 'written' },
    { source: 'Source B, 20150101', declassify_on: '20400108', declassify_on_kind: 'written' },
  ]);
  assert.throws(() => sourceListFor(row, text), /another part of the document, whose text was not given/);
});

void test('the engine sends a repeated Declassify On line with the value to keep, or asks when it cannot settle it', () => {
  const view = read(raw('repeated'));
  assert.equal(view.lanes.authority, 'complete');
  const rows = view.items.filter((row) => row.template === 'declassify_on_repeated');
  assert.equal(rows.length, 2);
  assert.deepEqual(
    rows.map((row) => [row.attention, row.facts.same_value, row.facts.longest === null]),
    [
      [{ outcome: 'available', needs_person: 'none', blocks: 'never' }, false, false],
      [{ outcome: 'needs_fact', needs_person: 'required', blocks: 'never' }, false, true],
    ],
  );
  assert.match(rows[0]!.says.text, /longest protection/);
  assert.match(rows[1]!.says.text, /check this source/);
});

const authorityRow = <T extends { lane: string }>(items: readonly T[]) => items.find((row) => row.lane === 'authority');

void test('a Declassify On that must say N/A names the information and the sentence to write', () => {
  const row = authorityRow(read(raw('not-applicable')).items)!;
  assert.equal(row.template, 'declassify_on_not_applicable');
  assert.equal(row.lane, 'authority');
  const facts = row.facts as NativeNotApplicableFacts;
  assert.equal(facts.must_say, 'N/A to RD and NATO portions. See source list for NSI portions.');
  assert.equal(facts.written_kind, 'value');
  assert.deepEqual(
    facts.holds.map((held) => held.portions),
    ['RD', 'NATO'],
  );
  const edit = (change: (facts: any) => void) =>
    edited('not-applicable', (w) => change(authorityRow<any>(w.items)!.facts));
  assert.equal(authorityRow(read(edit((f) => (f.must_say = null))).items)!.facts.must_say, null);
  const at = facts.holds[0]!.at;
  const accepted: [string[], string][] = [
    [['TFNI'], 'N/A to TFNI portions.'],
    [['NATO'], 'N/A to NATO portions.'],
    [['RD', 'FRD'], 'N/A to RD and FRD portions. See source list for NSI portions.'],
    [['NATO', 'FRD', 'RD'], 'N/A to RD, FRD, and NATO portions. See source list for NSI portions.'],
  ];
  for (const [kinds, sentence] of accepted) {
    const row = edit((f) => {
      f.holds = kinds.map((portions) => ({ portions, at }));
      f.must_say = sentence;
    });
    assert.equal(authorityRow(read(row).items)!.facts.must_say, sentence);
  }
  const refused: [string, (facts: any) => void, RegExp][] = [
    ['a sentence that leaves out a kind it holds', (f) => (f.must_say = 'N/A to RD portions.'), /must_say/],
    ['a sentence with other words', (f) => (f.must_say = 'Not applicable.'), /must_say/],
    ['no information named', (f) => (f.holds = []), /holds/],
    ['one kind of information named twice', (f) => f.holds.push(f.holds[0]), /holds/],
    ['information the kit does not know', (f) => (f.holds[0].portions = 'CUI'), /portions/],
    ['a line kind the kit does not know', (f) => (f.written_kind = 'date'), /written_kind/],
  ];
  for (const [what, change, error] of refused) assert.throws(() => read(edit(change)), error, what);
});

void test('a line the engine could not read in an authority block names what the block lacks, and quotes nothing', () => {
  const row = authorityRow(read(raw('authority-line-unread')).items)!;
  assert.equal(row.template, 'authority_line_unread');
  assert.equal(row.severity, 'warning');
  assert.equal(row.attention?.needs_person, 'optional');
  const facts = row.facts as NativeUnreadAuthorityLineFacts;
  assert.equal(facts.lines.length, 2);
  assert.deepEqual(facts.lines[0], row.anchor.span);
  assert.deepEqual(facts.missing, ['derived_from_or_reason']);
  const edit = (change: (facts: any) => void) =>
    edited('authority-line-unread', (w) => change(authorityRow<any>(w.items)!.facts));
  const refused: [string, (facts: any) => void, RegExp][] = [
    ['no line', (f) => (f.lines = []), /lines/],
    ['lines out of order', (f) => f.lines.reverse(), /lines/],
    ['nothing missing', (f) => (f.missing = []), /missing/],
    ['a line the block does not have', (f) => (f.missing = ['agency']), /missing/],
    ['one line named twice', (f) => f.missing.push(f.missing[0]), /missing/],
    ['the words of a line', (f) => (f.text = 'x'), /facts/],
  ];
  for (const [what, change, error] of refused) assert.throws(() => read(edit(change)), error, what);
});

void test('a Declassify On line the engine could not read says why, and an SCI control with no compartment names it', () => {
  const unread = (facts: unknown) =>
    edited('not-applicable', (w) => {
      const row = authorityRow<any>(w.items)!;
      row.template = 'declassify_on_unread';
      row.facts = facts;
    });
  const { written } = authorityRow(read(raw('not-applicable')).items)!.facts as NativeNotApplicableFacts;
  const blank = { start: written.start, end: written.start };
  for (const [at, reason] of [
    [blank, 'blank'],
    [written, 'not_a_date'],
    [written, 'undated_code'],
    [written, 'unrecognized'],
  ]) {
    const row = authorityRow(read(unread({ written: at, reason })).items)!;
    assert.equal(row.lane, 'authority');
    assert.equal(row.facts.reason, reason);
  }
  assert.throws(() => read(unread({ written, reason: 'blank' })), /reason/);
  assert.throws(() => read(unread({ written: blank, reason: 'unrecognized' })), /reason/);
  assert.throws(() => read(unread({ written, reason: 'odd' })), /reason/);
  assert.throws(() => read(unread({ written, reason: 'unrecognized', value: 'x' })), /facts/);

  const bare = edited('required', (w) => {
    const row = w.items.find((item: any) => item.template === 'required_control_missing');
    row.template = 'sci_compartment_missing';
    row.facts = { control: row.facts.cause, system: 'HCS' };
  });
  const row = read(bare).items.find((item) => item.template === 'sci_compartment_missing')!;
  assert.equal(row.lane, 'portion');
  assert.equal(row.facts.system, 'HCS');
});

void test('a blank Declassify On line the source list can fill says where the value is', () => {
  const { written } = authorityRow(read(raw('not-applicable')).items)!.facts as NativeNotApplicableFacts;
  const blank = { ...written, end: written.start };
  const made = (facts: unknown) =>
    edited('not-applicable', (w) =>
      Object.assign(authorityRow<any>(w.items)!, { template: 'declassify_on_blank', facts }),
    );
  const row = authorityRow(read(made({ written: blank, longest: written })).items)!;
  assert.equal(row.lane, 'authority');
  assert.deepEqual(row.facts, { written: blank, longest: written });
  assert.throws(() => read(made({ written, longest: written })), /written/);
  assert.throws(() => read(made({ written: blank })), /facts/);
  assert.throws(() => read(made({ written: blank, longest: null })), /longest/);
});

void test('a blank line in an original classification is offered 10 years after the document date, beside its Reason', () => {
  const { written } = authorityRow(read(raw('not-applicable')).items)!.facts as NativeNotApplicableFacts;
  const counted = { date: '20360105', from: 'document_date', since: '20260105', standing: 'ahead' };
  const facts = { written: { ...written, end: written.start }, reason: written, write: '20360105', counted };
  const made = (template: string, value: unknown) =>
    edited('not-applicable', (w) => Object.assign(authorityRow<any>(w.items)!, { template, facts: value }));
  assert.deepEqual(authorityRow(read(made('declassify_on_blank', facts)).items)!.facts, facts);
  const { written: _, ...rest } = facts;
  const missing = { ...rest, block: written };
  assert.deepEqual(authorityRow(read(made('declassify_on_missing', missing)).items)!.facts, missing);
  const leap = { ...counted, since: '20280229', date: '20380301' };
  assert.doesNotThrow(() => read(made('declassify_on_blank', { ...facts, write: '20380301', counted: leap })));
  assert.doesNotThrow(() =>
    read(made('declassify_on_blank', { ...facts, counted: { ...counted, standing: 'unknown' } })),
  );
  for (const wrong of [
    { ...facts, longest: written },
    { ...facts, reason: facts.written },
    { ...facts, write: '20510105', counted: { ...counted, date: '20510105' } },
    { ...facts, write: '20360106' },
    { ...facts, counted: { ...counted, from: 'today' } },
    { ...facts, counted: { ...counted, from: 'source_date' } },
    { ...facts, counted: { ...counted, standing: 'passed' } },
    { written: facts.written, reason: written },
  ])
    assert.throws(() => read(made('declassify_on_blank', wrong)), TypeError);
});

void test('a finding can rest on the executive order, which has a section and no page', () => {
  const order = { source: 'eo_13526', section: '1.5(b)', short: 'marked for declassification 10 years from' };
  const cited = (citation: unknown) => read(edited('portions', (w) => (w.items[0].citation = citation))).items[0]!;
  assert.deepEqual(cited(order).citation, order);
  for (const wrong of [
    { ...order, page: 1 },
    { ...order, section: 'H.8' },
    { ...order, short: '' },
  ])
    assert.throws(() => cited(wrong), TypeError);
});

void test('a date worked out from an old code says what it was counted from and whether it has passed', () => {
  const counted = { date: '20490101', from: 'source_date', since: '20240101', standing: 'unknown' };
  const facts = (name: Fixture): any => authorityRow(read(raw(name)).items)!.facts;
  assert.deepEqual(facts('counted-shorter').counted, counted);
  assert.deepEqual(facts('missing-declassify-on').counted, counted);
  assert.deepEqual(facts('retired-code').counted, counted);

  const recounted = (value: unknown) =>
    edited('counted-shorter', (w) => (authorityRow<any>(w.items)!.facts.counted = value));
  assert.doesNotThrow(() => read(recounted({ ...counted, standing: 'ahead' })));
  const passed = { ...counted, standing: 'passed' };
  const asked = edited('counted-shorter', (w) => {
    const row = authorityRow<any>(w.items)!;
    row.facts.counted = passed;
    row.attention = { outcome: 'needs_fact', needs_person: 'required', blocks: 'never' };
  });
  assert.doesNotThrow(() => read(asked));
  assert.throws(() => read(recounted(passed)), /attention/);
  assert.throws(() => read(recounted({ ...passed, from: 'today' })), /standing/);
  assert.throws(() => read(recounted({ ...counted, since: '20240102' })), /since/);
  assert.throws(() => read(recounted({ ...counted, since: '19990101' })), /since/);
  const leap = (since: string, date: string) =>
    edited('counted-shorter', (w) =>
      Object.assign(authorityRow<any>(w.items)!.facts, { write: date, counted: { ...counted, since, date } }),
    );
  assert.doesNotThrow(() => read(leap('20240229', '20490301')));
  assert.throws(() => read(leap('20240229', '20490228')), /since/);
  assert.throws(() => read(recounted(null)), /counted/);
  assert.throws(() => read(recounted({ ...counted, date: '20490230' })), /date/);
  assert.throws(() => read(recounted({ ...counted, date: '2049-01-01' })), /date/);
  assert.throws(() => read(recounted({ ...counted, since: '20490101' })), /since/);
  assert.throws(() => read(recounted({ ...counted, from: 'guess' })), /from/);
  assert.throws(() => read(recounted({ ...counted, standing: 'maybe' })), /standing/);
  assert.throws(() => read(recounted({ ...counted, code: 'OADR' })), /counted/);
});

void test('a block with no Declassify On line, and one that holds an old code, are read', () => {
  const made = (name: Fixture, change: Record<string, unknown>) =>
    edited(name, (w) => Object.assign(authorityRow<any>(w.items)!.facts, change));
  const missing = authorityRow(read(raw('missing-declassify-on')).items)!;
  assert.equal(missing.template, 'declassify_on_missing');
  assert.doesNotThrow(() =>
    read(
      edited('missing-declassify-on', (w) => {
        const row = authorityRow<any>(w.items)!.facts;
        delete row.write;
        delete row.counted;
      }),
    ),
  );
  assert.throws(() => read(made('missing-declassify-on', { block: { start: '39', end: '39' } })), /block/);
  assert.throws(() => read(made('missing-declassify-on', { longest: null })), /longest/);

  const retired = authorityRow(read(raw('retired-code')).items)!;
  assert.equal(retired.template, 'declassify_on_retired');
  assert.doesNotThrow(() => read(made('retired-code', { archival: true })));
  assert.throws(() => read(made('retired-code', { archival: null })), /archival/);
  assert.throws(() => read(made('retired-code', { written: { start: '116', end: '116' } })), /written/);
  assert.throws(() => read(edited('retired-code', (w) => delete authorityRow<any>(w.items)!.facts.counted)), /write/);
});

void test('a plain date more than 25 years out is read with the last date allowed', () => {
  const tooLong = (name: Fixture, change: Record<string, unknown> = {}) =>
    edited(name, (w) => {
      const row = authorityRow<any>(w.items)!;
      row.template = 'declassify_on_too_long';
      Object.assign(row.facts, change);
    });
  const row = authorityRow(read(tooLong('retired-code')).items)!;
  assert.equal(row.template, 'declassify_on_too_long');
  assert.equal(row.lane, 'authority');
  const facts = row.facts as NativeTooLongDeclassifyOnFacts;
  assert.equal(facts.write, '20490101');
  assert.equal(facts.counted.since, '20240101');
  assert.doesNotThrow(() => read(tooLong('retired-code', { archival: true })));
  assert.throws(() => read(tooLong('retired-code', { archival: null })), /archival/);
  assert.throws(() => read(tooLong('retired-code', { write: '20500101' })), /write/);
  assert.throws(() => read(tooLong('undated-exemption')), /write/, 'an exemption is not a plain date');
  assert.throws(() => read(tooLong('old-human-source')), /write/);
});

void test('a row that replaces an old value gives the exact value to write', () => {
  const facts = (name: Fixture): any => authorityRow(read(raw(name)).items)!.facts;
  assert.equal(facts('counted-shorter').write, '20490101');
  assert.equal(facts('retired-code').write, '20490101');
  assert.equal(facts('undated-exemption').write, '25X1, 20740101');
  assert.equal(facts('undated-exemption').counted.date, '20740101');
  assert.equal(facts('old-human-source').write, '50X1-HUM');
  assert.equal(facts('old-human-source').counted, undefined);

  const writes = (name: Fixture, write: unknown) =>
    edited(name, (w) => (authorityRow<any>(w.items)!.facts.write = write));
  for (const write of ['OADR', '20740102', '25X1 20740101', '25X0, 20740101', '50X1, 20740101', '50X1-HUM', '', null])
    assert.throws(() => read(writes('undated-exemption', write)), /write|since/, String(write));
  assert.throws(() => read(writes('old-human-source', '20490101')), /write/);
  const without = (name: Fixture, slot: string) => edited(name, (w) => delete authorityRow<any>(w.items)!.facts[slot]);
  assert.throws(() => read(without('counted-shorter', 'write')), /counted/);
  assert.throws(() => read(without('old-human-source', 'write')), /write/);
  assert.doesNotThrow(() =>
    read(
      edited('counted-shorter', (w) => {
        const row = authorityRow<any>(w.items)!.facts;
        delete row.write;
        delete row.counted;
      }),
    ),
  );
});

void test('a line apart, a short label, a Reason with no category and a Reason beside Derived From are read', () => {
  const { written } = authorityRow(read(raw('not-applicable')).items)!.facts as NativeNotApplicableFacts;
  const made = (template: string, facts: unknown) =>
    edited('not-applicable', (w) => Object.assign(authorityRow<any>(w.items)!, { template, facts }));
  const apart = { written, line: 'declassify_on', shares_a_line: false, block_has_one: true };
  const informal = { written, write: ['Classified By', 'Classification Reason'] };
  const both = { reason: written, derived_from: written };
  for (const [template, facts] of [
    ['authority_line_apart', apart],
    ['authority_label_informal', informal],
    ['reason_unrecognized', { written }],
    ['source_list_not_read', { written }],
    ['authority_block_on_unclassified', { written, stands_alone: false }],
    ['authority_block_on_unclassified', { written, stands_alone: true }],
    ['reason_beside_derived_from', both],
  ] as const) {
    const row = authorityRow(read(made(template, facts)).items)!;
    assert.equal(row.template, template);
    assert.equal(row.lane, 'authority');
    assert.deepEqual(row.facts, facts);
    assert.throws(() => read(made(template, { ...facts, text: 'x' })), /facts/, `${template} quotes nothing`);
  }
  const refused: [string, unknown, RegExp][] = [
    ['authority_line_apart', { ...apart, line: 'office' }, /line/],
    ['authority_line_apart', { ...apart, shares_a_line: null }, /shares_a_line/],
    ['authority_label_informal', { written, write: [] }, /write/],
    ['authority_label_informal', { written, write: ['Declassify On', 'Declassify On'] }, /write/],
    ['authority_label_informal', { written, write: ['DECL ON'] }, /write/],
    ['authority_block_on_unclassified', { written }, /facts/],
    ['authority_block_on_unclassified', { written, stands_alone: 'no' }, /stands_alone/],
  ];
  for (const [template, facts, error] of refused) assert.throws(() => read(made(template, facts)), error);
});

void test('a document of only RD and FRD portions gets the sentence with no source list', () => {
  const row = authorityRow(read(raw('not-applicable-alone')).items)!;
  const facts = row.facts as NativeNotApplicableFacts;
  assert.equal(facts.must_say, 'N/A to RD and FRD portions.');
  assert.equal(facts.written_kind, 'unread');
  assert.deepEqual(row.attention, { outcome: 'available', needs_person: 'none', blocks: 'finalize' });
});

void test('a 50X1-HUM value that a longer one replaces keeps its place in the text', () => {
  const at = (w: any) => w.items.findIndex((item: any) => item.template === 'declassify_on_shorter');
  const row = (text: string) => read(text).items.find((item) => item.template === 'declassify_on_shorter')!;
  const edit = (change: (facts: any) => void) => edited('human-source', (w) => change(w.items[at(w)].facts));
  const { facts } = row(raw('human-source'));
  assert.deepEqual(facts.human_source, facts.written);
  assert.equal(row(edit((f) => (f.human_source = null))).facts.human_source, null);
  assert.equal('human_source' in row(edit((f) => delete f.human_source)).facts, false);
  assert.throws(() => read(edit((f) => (f.human_source = '50X1-HUM'))), /human_source/);
});

void test('findings under a house’s settings say how many are turned off, and flag a house list name', () => {
  const view = read(raw('house-settings'));
  assert.equal(view.turned_off, 1);
  const [row] = view.items;
  assert.equal(row!.template, 'house_list_name');
  assert.equal(row!.lane, 'portion');
  assert.equal(row!.attention, null);
  assert.ok(!('turned_off' in read(raw('portions'))));
  for (const count of [0, -1, 1.5, '1', null, true])
    assert.throws(() => read(edited('house-settings', (w) => (w.turned_off = count))), TypeError, String(count));
  assert.throws(() => read(edited('house-settings', (w) => (w.items[0].lane = 'banner'))), TypeError);
});

void test('a separator newer than the document is a warning, and a document older than the rules waits for a person', () => {
  const place = (w: any) => w.items.find((f: { lane: string }) => f.lane === 'portion');
  const newer = edited('portions', (w) =>
    Object.assign(place(w), {
      template: 'separator_newer_than_document',
      severity: 'warning',
      attention: null,
      facts: { written: place(w).anchor.span, date: '2004-05-03' },
      asks: null,
    }),
  );
  const separator = read(newer).items.find((f) => f.template === 'separator_newer_than_document')!;
  assert.equal(separator.lane, 'portion');
  assert.equal(separator.facts.date, '2004-05-03');
  const older = edited('portions', (w) =>
    Object.assign(place(w), {
      template: 'document_before_sources',
      severity: 'error',
      attention: { outcome: 'withheld', needs_person: 'required', blocks: 'finalize' },
      facts: { date: '1985-05-03', oldest: '1998-06-30' },
      asks: null,
    }),
  );
  const document = read(older).items.find((f) => f.template === 'document_before_sources')!;
  assert.equal(document.lane, 'portion');
  assert.deepEqual(document.facts, { date: '1985-05-03', oldest: '1998-06-30' });
  assert.equal(document.attention!.blocks, 'finalize');
});

void test('findings made for Sentry say so, and an unknown mode is refused', () => {
  assert.equal(read(edited('portions', (w) => (w.mode = 'sentry'))).mode, 'sentry');
  assert.ok(!('mode' in read(raw('portions'))));
  assert.throws(() => read(edited('portions', (w) => (w.mode = 'live'))), TypeError);
});

void test('a finding carries the manual passage it rests on, or says there is none', () => {
  const passage = { source: 'capco_2016', section: 'H.8', page: 145, short: 'Cannot be used with REL TO.' };
  const cited = (citation: unknown) => read(edited('portions', (w) => (w.items[0].citation = citation))).items[0]!;
  assert.deepEqual(cited(passage).citation, passage);
  assert.deepEqual(cited({ ...passage, section: 'C' }).citation?.section, 'C');
  assert.equal(cited(null).citation, null);
  assert.ok(!('citation' in read(edited('portions', (w) => delete w.items[0].citation)).items[0]!));
  for (const wrong of [
    'H.8 p145',
    { ...passage, source: 'ism' },
    { ...passage, section: '§H.8' },
    { ...passage, page: '145' },
    { ...passage, page: 0 },
    { ...passage, short: ' ' },
    { ...passage, rule: 'x' },
  ])
    assert.throws(() => cited(wrong), TypeError, JSON.stringify(wrong));
});

void test('a finding can name the rows of the trace it rests on, and an engine that names none is still read', () => {
  const resting = (rests_on: unknown) => read(edited('portions', (w) => (w.items[0].rests_on = rests_on))).items[0]!;
  const claims = { claims: [1, 3, 6], decision: 0 };
  const block = { cab_source_occurrence: [3, 2], cab_text_field: [0] };
  const owner = { origin_equity: [0] };
  const dated = { observations: [2], date_evidence: [0] };
  assert.deepEqual(resting(claims).rests_on, claims);
  assert.deepEqual(resting(block).rests_on, block);
  assert.deepEqual(resting(owner).rests_on, owner);
  assert.deepEqual(resting(dated).rests_on, dated);
  assert.ok(!('rests_on' in read(edited('portions', (w) => delete w.items[0].rests_on)).items[0]!));
  for (const wrong of [
    null,
    {},
    { decision: 0 },
    { claims: [] },
    { claims: [1, 1] },
    { claims: ['1'] },
    { claims: [-1] },
    { claims: [1.5] },
    { claims: 1 },
    { claims: [1], decision: null },
    { claims: [1], text: ['S//NF'] },
  ])
    assert.throws(() => resting(wrong), TypeError);
});

const REPEATED = {
  lane: 'portion',
  template: 'portion_level_form',
  severity: 'error',
  attention: null,
  anchor: { scope_id: '0', span: { start: '20', end: '28' } },
  says: { text: 'This is how a banner line writes this classification. A portion mark writes it `S`.' },
  citation: null,
  proposed_level: null,
  facts: {
    short: 'S',
    written: { start: '20', end: '28' },
    slash: { start: '22', end: '23' },
    banner: { start: '0', end: '14' },
  },
  asks: null,
};
const said = (...items: object[]): string =>
  edited('portions', (wire) => {
    wire.items = items;
  });

void test('a finding said once for many places stays one finding, and each place can be read from it', () => {
  const between = { ...REPEATED, anchor: { scope_id: '1', span: { start: '45', end: '47' } }, facts: { short: 'C' } };
  const grouped = {
    ...REPEATED,
    also_at: [
      ['40', '48'],
      ['60', '68'],
    ],
  };
  const items = read(said(grouped, between)).items;
  assert.equal(items.length, 2);
  assert.deepEqual(items[0]!.also_at, grouped.also_at);
  assert.ok(!('also_at' in items[1]!));
  const places = [...atEachPlace(items[0]!)];
  assert.deepEqual(
    places.map((f) => f.anchor),
    [
      { scope_id: '0', span: { start: '20', end: '28' } },
      { scope_id: null, span: { start: '40', end: '48' } },
      { scope_id: null, span: { start: '60', end: '68' } },
    ],
  );
  assert.deepEqual(places[2]!.facts, {
    short: 'S',
    written: { start: '60', end: '68' },
    slash: { start: '62', end: '63' },
    banner: { start: '0', end: '14' },
  });
  assert.ok(places.every((f) => !('also_at' in f)));
  assert.equal(places[1]!.says.text, REPEATED.says.text);
  assert.deepEqual([...atEachPlace(items[1]!)], [items[1]]);
});

void test('a list of other places the engine would not send is refused', () => {
  const at = (also_at: unknown, more: object = {}): string => said({ ...REPEATED, ...more, also_at });
  assert.throws(() => read(at([])), /also_at empty/);
  assert.throws(() => read(at([['10', '18']])), /also_at out of source order/);
  assert.throws(
    () =>
      read(
        at([
          ['60', '68'],
          ['40', '48'],
        ]),
      ),
    /also_at out of source order/,
  );
  assert.throws(() => read(at([['48', '40']])), /also_at\[0\] order/);
  assert.throws(() => read(at([['40', '48', '50']])), /also_at\[0\]/);
  assert.throws(() => read(at([['40']])), /also_at\[0\]/);
  const asks = JSON.parse(raw('orcon')).items.find((f: { asks: unknown }) => f.asks);
  assert.throws(() => read(said({ ...asks, also_at: [['400', '408']] })), /also_at on a question/);
});
