// SPDX-FileCopyrightText: 2026 Knitli Inc.
// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { parseNativePageBannerJson, parseNativeSourceMarkingV3Json } from '../src/native-wire.ts';
import {
  NOT_CONSUMED,
  pageBannerEvaluationBasis,
  readPageBannerProposal,
  sourceMarkingEvaluationBasis,
} from '../src/native-proposal.ts';

type Fixture =
  | 'cnwdi'
  | 'd328'
  | '2005'
  | 'decision'
  | 'decision-none-set-aside'
  | 'decision-one-set-aside'
  | 'decision-many-set-aside'
  | 'decision-superseded';
const raw = (name: Fixture): string =>
  readFileSync(new URL(`./fixtures/native-page-banner-v1-${name}.fixture`, import.meta.url), 'utf8');
const read = (text: string) => parseNativePageBannerJson(text, 65_536);
const edited = (name: Fixture, edit: (wire: Record<string, any>) => void): string => {
  const wire = JSON.parse(raw(name));
  edit(wire);
  return JSON.stringify(wire);
};

const portionText = (name: string): string =>
  readFileSync(new URL(`./fixtures/native-source-marking-v3-${name}.fixture`, import.meta.url), 'utf8');
const portion = (name: string) => parseNativeSourceMarkingV3Json(portionText(name), 65_536);
const PORTIONS: Partial<Record<Fixture, string[]>> = {
  decision: ['decision-0'],
  'decision-none-set-aside': ['decision-none-set-aside-0'],
  'decision-one-set-aside': ['decision-one-set-aside-0'],
  'decision-many-set-aside': ['decision-many-set-aside-0', 'decision-many-set-aside-1'],
  'decision-superseded': ['decision-superseded-0'],
};
const portionsOf = (name: Fixture) => (PORTIONS[name] ?? []).map(portion);

const d328 = read(raw('d328'));
const dated2005 = read(raw('2005'));
const decision = read(raw('decision'));
const current = pageBannerEvaluationBasis(d328)!;

void test('the engine bytes for a page under a disagreeing banner carry the SECRET//NOFORN the portions roll up to', () => {
  assert.equal(d328.binding.target.level, 'document');
  assert.deepEqual(d328.proposed, {
    outcome: 'generated',
    text: 'SECRET//NOFORN',
    layers: [{ tokens: [{ t: 'SECRET' }] }, { tokens: [{ t: '//NOFORN' }] }],
    supports: [
      { kind: 'authored', index: '0' },
      { kind: 'authored', index: '1' },
      { kind: 'implied_usa', index: '0' },
    ],
    chosen_over: { status: 'available', dimension: 'icd710_source_era', items: [] },
    proposal: null,
    forms: {
      portion: { text: '(S//NF)', layers: [{ tokens: [{ t: '(S' }] }, { tokens: [{ t: '//NF)' }] }] },
      banner_line: { text: 'SECRET//NOFORN', layers: [{ tokens: [{ t: 'SECRET' }] }, { tokens: [{ t: '//NOFORN' }] }] },
      banner_title: {
        text: 'SECRET//NOT RELEASABLE TO FOREIGN NATIONALS',
        layers: [
          { tokens: [{ t: 'SECRET' }] },
          { tokens: [{ t: '//NOT ' }, { t: 'RELEASABLE ' }, { t: 'TO ' }, { t: 'FOREIGN ' }, { t: 'NATIONALS' }] },
        ],
      },
      ism: { classification: 'S', ownerProducer: 'USA', disseminationControls: 'NF' },
    },
  });
  assert.equal(dated2005.proposed.outcome === 'generated' && dated2005.proposed.text, 'SECRET//NOFORN');
  assert.ok(
    dated2005.proposed.outcome === 'generated' &&
      dated2005.proposed.supports.some((s) => s.kind === 'icd710_release_default'),
    'a dated 2005 page owes its NOFORN to the ICD 710 default',
  );
  assert.deepEqual(
    dated2005.proposed.outcome === 'generated' && dated2005.proposed.chosen_over,
    {
      status: 'available',
      dimension: 'icd710_source_era',
      items: [{ condition: 'production_date_on_or_after_icd710_change', release: 'relido' }],
    },
    'on or after the ICD 710 change the same page would be SECRET//RELIDO',
  );
  assert.ok(!raw('2005').includes('2005'), 'the production date itself is not on the wire');
});

void test('the banner basis has all thirteen fields and is not interchangeable with a portion basis', () => {
  assert.equal(Object.keys(current).length, 13);
  assert.equal(current.targetProfile, 'canonical_banner');
  assert.equal(current.scope, 'portion-2#3');
  assert.equal(current.selectionRevision, NOT_CONSUMED);
  const portion = parseNativeSourceMarkingV3Json(
    readFileSync(new URL('./fixtures/native-source-marking-v3-2005.fixture', import.meta.url), 'utf8'),
    65_536,
  );
  const portionBasis = sourceMarkingEvaluationBasis(portion)!;
  assert.equal(readPageBannerProposal(d328, { ...portionBasis, scope: current.scope }, []), null);
});

void test('a current basis gives a non-blocking banner line; a stale, partial or missing one gives none', () => {
  const proposal = readPageBannerProposal(d328, current, [])!;
  assert.equal(proposal.text, 'SECRET//NOFORN');
  assert.deepEqual(proposal.marking, {
    text: 'SECRET//NOFORN',
    layers: [{ tokens: [{ t: 'SECRET' }] }, { tokens: [{ t: '//NOFORN' }] }],
    masks: [],
  });
  assert.equal(proposal.blocks, 'never');
  assert.equal(proposal.needs_person, 'optional');
  assert.equal(proposal.id, 'banner:chain-1:doc-source-17:portion-2:document');

  assert.equal(readPageBannerProposal(d328, pageBannerEvaluationBasis(dated2005), []), null, 'another scope is stale');
  const policyOff = { ...current, policyRevision: JSON.stringify({ icd710_default: false }) };
  assert.equal(readPageBannerProposal(d328, policyOff, []), null, 'a changed ICD 710 setting is stale');
  assert.equal(readPageBannerProposal(d328, { ...current, sourceRevisions: { 'doc-source-17': 'rev-5' } }, []), null);
  assert.equal(readPageBannerProposal(d328, null, []), null);

  const partial = read(
    edited('d328', (w) => {
      w.basis.completeness = 'partial';
    }),
  );
  assert.equal(pageBannerEvaluationBasis(partial), null);
  assert.equal(readPageBannerProposal(partial, current, []), null);

  const none = read(
    edited('d328', (w) => {
      w.proposed = { outcome: 'unavailable' };
    }),
  );
  assert.equal(readPageBannerProposal(none, current, []), null, 'an unsupported roll-up proposes nothing');
});

void test('a page target names its page; the proposal id keeps pages apart', () => {
  const page2 = read(
    edited('d328', (w) => {
      w.binding.target = { level: 'page', page: '2' };
    }),
  );
  assert.deepEqual(page2.binding.target, { level: 'page', page: '2' });
  assert.equal(
    readPageBannerProposal(page2, pageBannerEvaluationBasis(page2), [])!.id,
    'banner:chain-1:doc-source-17:portion-2:page-2',
  );
});

void test('the decoder refuses a bad target, a foreign scope, a missing basis or a portion view', () => {
  const refused: ((w: Record<string, any>) => void)[] = [
    (w) => {
      w.binding.target = { level: 'page', page: '0' };
    },
    (w) => {
      w.binding.target = { level: 'page', page: 2 };
    },
    (w) => {
      w.binding.target = { level: 'page' };
    },
    (w) => {
      w.binding.target = { level: 'document', page: '1' };
    },
    (w) => {
      w.binding.target = { level: 'marking' };
    },
    (w) => {
      delete w.binding.target;
    },
    (w) => {
      w.basis.scope.scope_id = '1';
    },
    (w) => {
      w.basis.source_revisions[0].revision_id = 'rev-3';
    },
    (w) => {
      delete w.basis;
    },
    (w) => {
      w.marking = { text: 'SECRET', layers: [], masks: [] };
    },
    (w) => {
      w.schema = 'knitli.native-source-marking.v3';
    },
  ];
  for (const edit of refused) assert.throws(() => read(edited('d328', edit)));
  assert.throws(() => parseNativeSourceMarkingV3Json(raw('d328'), 65_536), 'the portion reader does not take a banner');
  assert.ok(Object.isFrozen(d328) && Object.isFrozen(d328.binding.target));
});

void test('a banner that rests on a conflict inside a portion carries the reason with it', () => {
  assert.deepEqual(d328.reasons, []);
  assert.equal(decision.proposed.outcome === 'generated' && decision.proposed.text, 'SECRET//NOFORN');
  assert.equal(decision.reasons.length, 1);
  const [reason] = decision.reasons;
  assert.equal(reason!.rule, 'no_foreign_over_foreign_audience');
  assert.equal(reason!.scope_id, '0');
  assert.deepEqual(reason!.kept, [{ kind: 'authored', index: '1' }]);
  assert.deepEqual(reason!.set_aside, [
    { kind: 'authored', index: '3' },
    { kind: 'rel_receive_implies_show_scope', index: '0' },
  ]);
  assert.ok(reason!.citation.includes('p145'));
  const basis = pageBannerEvaluationBasis(decision)!;
  assert.deepEqual(readPageBannerProposal(decision, basis, portionsOf('decision'))!.reasons, decision.reasons);
  assert.ok(Object.isFrozen(reason));

  const refused: ((w: Record<string, any>) => void)[] = [
    (w) => {
      delete w.reasons;
    },
    (w) => {
      w.reasons[0].rule = 'noforn_wins';
    },
    (w) => {
      w.reasons[0].kept = [];
    },
    (w) => {
      w.reasons[0].set_aside[0].kind = 'decision';
    },
    (w) => {
      w.reasons[0].citation = ' ';
    },
    (w) => {
      w.reasons[0].scope_id = 0;
    },
    (w) => {
      w.reasons[0].extra = true;
    },
    (w) => {
      w.proposed = { outcome: 'unavailable' };
    },
  ];
  for (const edit of refused) assert.throws(() => read(edited('decision', edit)));
});

void test('a reason may set aside no support, one or many, and each reaches the host', () => {
  const cases: [Fixture, number[]][] = [
    ['decision-none-set-aside', [0]],
    ['decision-one-set-aside', [1]],
    ['decision-many-set-aside', [3, 2]],
  ];
  for (const [name, counts] of cases) {
    const view = read(raw(name));
    assert.equal(view.proposed.outcome === 'generated' && view.proposed.text, 'SECRET//NOFORN', name);
    assert.deepEqual(
      view.reasons.map((reason) => reason.set_aside.length),
      counts,
      name,
    );
    for (const reason of view.reasons) assert.equal(reason.kept.length, 1, name);
    const proposal = readPageBannerProposal(view, pageBannerEvaluationBasis(view)!, portionsOf(name));
    assert.deepEqual(proposal!.reasons, view.reasons, name);
  }
  assert.throws(
    () =>
      read(
        edited('decision-none-set-aside', (w) => {
          w.reasons[0].kept = [];
        }),
      ),
    'kept is never empty',
  );
});

void test('decisions that disagree with each other or with the banner are refused', () => {
  const many = (edit: (w: Record<string, any>) => void) => edited('decision-many-set-aside', edit);
  const support = (kind: string, index: string) => ({ kind, index });
  const refused: [string, (w: Record<string, any>) => void][] = [
    [
      'a decision moved to its sibling portion',
      (w) => {
        w.reasons[0].scope_id = w.reasons[1].scope_id;
      },
    ],
    [
      'a winner replaced by the sibling decision’s winner',
      (w) => {
        w.reasons[0].kept = w.reasons[1].kept;
      },
    ],
    [
      'a loser copied into the sibling decision',
      (w) => {
        w.reasons[1].set_aside.push(w.reasons[0].set_aside[0]);
      },
    ],
    [
      'a support both kept and set aside',
      (w) => {
        w.reasons[0].set_aside.push(w.reasons[0].kept[0]);
      },
    ],
    [
      'a loser promoted to winner',
      (w) => {
        w.reasons[0].kept = [w.reasons[0].set_aside[0]];
      },
    ],
    [
      'a set-aside support the banner rests on',
      (w) => {
        w.reasons[0].set_aside.push(support('authored', '0'));
      },
    ],
    [
      'a kept support the banner does not rest on',
      (w) => {
        w.reasons[0].kept = [support('authored', '9')];
      },
    ],
  ];
  for (const [name, edit] of refused) {
    assert.throws(() => read(many(edit)), /invalid native evaluation wire: page banner reasons/, name);
  }
  assert.equal(read(raw('decision-many-set-aside')).reasons.length, 2, 'the engine bytes themselves agree');
});

void test('each portion view carries its own decisions, and the reader refuses one on another scope', () => {
  const [a, b] = portionsOf('decision-many-set-aside');
  assert.deepEqual(
    [a, b].map((view) => view!.proposed.outcome === 'generated' && view!.proposed.text),
    ['(S//NF)', '(S//NF)'],
    'NOFORN outranks each written list, so each portion is proposed without it',
  );
  assert.deepEqual(
    [...a!.decisions, ...b!.decisions],
    read(raw('decision-many-set-aside')).reasons,
    'the banner repeats its portions’ decisions',
  );
  assert.deepEqual(portion('undated').decisions, [], 'a portion with no conflict has none');
  const edit = (change: (w: Record<string, any>) => void) => {
    const wire = JSON.parse(portionText('decision-many-set-aside-0'));
    change(wire);
    return () => parseNativeSourceMarkingV3Json(JSON.stringify(wire), 65_536);
  };
  for (const [name, change] of [
    ['no decisions list', (w) => delete w.decisions],
    ['a decision on another scope', (w) => (w.decisions[0].scope_id = '1')],
    ['a decision with no winner', (w) => (w.decisions[0].kept = [])],
    ['one decision twice', (w) => w.decisions.push(w.decisions[0])],
  ] as [string, (w: Record<string, any>) => void][])
    assert.throws(edit(change), /invalid native evaluation wire: source marking (envelope|decision)/, name);
});

void test('a banner whose reasons differ from its portions’ decisions is refused', () => {
  const many = (edit?: (w: Record<string, any>) => void) =>
    read(edit ? edited('decision-many-set-aside', edit) : raw('decision-many-set-aside'));
  const portions = portionsOf('decision-many-set-aside');
  const propose = (view: ReturnType<typeof many>, given = portions) =>
    readPageBannerProposal(view, pageBannerEvaluationBasis(view), given);
  assert.equal(propose(many())!.reasons.length, 2, 'the engine bytes match');
  const refused: [string, () => unknown][] = [
    ['an omitted decision', () => propose(many((w) => w.reasons.shift()))],
    ['an omitted loser', () => propose(many((w) => w.reasons[0].set_aside.shift()))],
    ['a portion the host left out', () => propose(many(), portions.slice(1))],
    ['a portion named twice', () => propose(many(), [...portions, portions[0]!])],
    ['an unparsed portion', () => propose(many(), [JSON.parse(portionText('decision-many-set-aside-0'))])],
    [
      'a portion from another revision',
      () =>
        propose(many(), [
          portions[0]!,
          parseNativeSourceMarkingV3Json(
            portionText('decision-many-set-aside-1').replaceAll('"rev-4"', '"rev-5"'),
            65_536,
          ),
        ]),
    ],
  ];
  for (const [name, run] of refused) {
    assert.throws(run, /invalid native evaluation wire: page banner portions/, name);
  }
  assert.equal(
    readPageBannerProposal(many(), null, []),
    null,
    'a stale banner proposes nothing before its portions are compared',
  );
});

void test('a banner over a control another control supersedes names the one kept and the one set aside', () => {
  const superseded = read(raw('decision-superseded'));
  assert.equal(superseded.proposed.outcome === 'generated' && superseded.proposed.text, 'UNCLASSIFIED//DEA SENSITIVE');
  assert.equal(superseded.reasons.length, 1);
  const [reason] = superseded.reasons;
  assert.equal(reason!.rule, 'control_supersedes_control');
  assert.equal(reason!.scope_id, '0');
  assert.deepEqual(reason!.kept, [{ kind: 'authored', index: '2' }]);
  assert.deepEqual(reason!.set_aside, [{ kind: 'authored', index: '1' }]);
  assert.ok(reason!.citation.includes('DSEN supersedes FOUO'));
  const basis = pageBannerEvaluationBasis(superseded)!;
  const portions = portionsOf('decision-superseded');
  assert.deepEqual(portions[0]!.decisions, superseded.reasons);
  assert.deepEqual(readPageBannerProposal(superseded, basis, portions)!.reasons, superseded.reasons);
  assert.throws(
    () =>
      read(
        edited('decision-superseded', (w) => {
          w.proposed.supports.push({ kind: 'authored', index: '1' });
        }),
      ),
    'a banner may not rest on the control set aside',
  );
});

void test('open first-page statements reach the proposal in words, and a field left out means none', () => {
  assert.deepEqual(d328.open_statements, []);
  assert.deepEqual(readPageBannerProposal(d328, current, [])!.open_statements, []);
  const view = read(raw('cnwdi'));
  const proposal = readPageBannerProposal(view, pageBannerEvaluationBasis(view), [])!;
  assert.deepEqual(
    proposal.open_statements.map((s) => [s.statement, s.citation.section, s.citation.page]),
    [
      ['rd-first-page-warning', 'H.6', 105],
      ['cnwdi-first-page-statement', 'H.6', 107],
    ],
  );
  assert.match(proposal.open_statements[0]!.text, /first page needs the Restricted Data warning statement/);
  assert.match(
    proposal.open_statements[1]!.citation.short!,
    /^All documents containing CNWDI information are required/,
  );
  assert.equal(proposal.blocks, 'never');
});

void test('an unknown, repeated, empty or malformed open statement is refused', () => {
  for (const statements of [
    ['sigma-warning'],
    ['rd-first-page-warning', 'rd-first-page-warning'],
    [],
    null,
    'rd-first-page-warning',
  ]) {
    assert.throws(() =>
      read(
        edited('d328', (wire) => {
          wire.open_statements = statements;
        }),
      ),
    );
  }
});

void test('the mode and the banner style a proposal was asked with are read, and bind it to them', () => {
  const asked = (policy: Record<string, unknown>) =>
    edited('d328', (wire) => {
      Object.assign(wire.basis.policy, policy);
    });
  const sentry = read(asked({ mode: 'sentry', banner_basis: 'document' }));
  assert.deepEqual(sentry.basis.policy, { icd710_default: true, mode: 'sentry', banner_basis: 'document' });
  assert.deepEqual(d328.basis.policy, { icd710_default: true });
  assert.notEqual(pageBannerEvaluationBasis(sentry)?.policyRevision, current.policyRevision);
  for (const policy of [{ mode: 'live' }, { mode: null }, { banner_basis: 'file' }, { archival: true }])
    assert.throws(() => read(asked(policy)), JSON.stringify(policy));
});

void test('what a banner rests on in Sentry mode is read, and refused without a mode or a proposal', () => {
  const pick = {
    rule: 'protective_reading',
    scope_id: '3',
    kept: [{ kind: 'authored', index: '2' }],
    set_aside: [{ kind: 'authored', index: '0' }],
    citation: "Marque's own choice.",
  };
  const picked = (mode: string | null, decisions: unknown, change: (wire: Record<string, any>) => void = () => {}) =>
    edited('d328', (wire) => {
      if (mode) wire.basis.policy.mode = mode;
      wire.mode_decisions = decisions;
      change(wire);
    });
  assert.deepEqual(read(picked('sentry', [pick])).mode_decisions, [pick]);
  assert.equal('mode_decisions' in d328, false);
  const control = { ...pick, kept: [{ kind: 'authored', index: '3' }], set_aside: [] };
  assert.deepEqual(read(picked('sentry', [pick, control])).mode_decisions, [pick, control], 'a level, then a control');
  const unread = { ...pick, rule: 'unread_level_system_maximum', kept: [], set_aside: [] };
  const alone = read(
    picked('sentry', [unread], (wire) => {
      wire.proposed.supports = [];
    }),
  );
  assert.deepEqual(alone.mode_decisions, [unread]);
  const list = { ...pick, rule: 'unknown_country_left_out', set_aside: [] };
  assert.deepEqual(read(picked('sentry', [list])).mode_decisions, [list]);
  const basis = (completeness: string, decisions: unknown) =>
    edited('d328', (wire) => {
      wire.basis.policy.mode = 'sentry';
      wire.basis.completeness = completeness;
      if (decisions) wire.mode_decisions = decisions;
    });
  assert.notEqual(pageBannerEvaluationBasis(read(basis('partial', [unread]))), null);
  assert.equal(pageBannerEvaluationBasis(read(basis('partial', null))), null);
  assert.equal(pageBannerEvaluationBasis(read(basis('unavailable', [unread]))), null);
  const refused: [string | null, unknown][] = [
    [null, [pick]],
    ['sentry', []],
    ['sentry', [pick, pick]],
    ['sentry', [{ ...pick, rule: 'other' }]],
    ['sentry', [{ ...pick, set_aside: pick.kept }]],
    ['sentry', [{ ...pick, citation: ' ' }]],
  ];
  for (const [mode, decisions] of refused)
    assert.throws(() => read(picked(mode, decisions)), JSON.stringify(decisions));
  assert.throws(() =>
    read(
      picked('sentry', [pick], (wire) => {
        wire.proposed = { outcome: 'unavailable' };
        wire.reasons = [];
      }),
    ),
  );
});
