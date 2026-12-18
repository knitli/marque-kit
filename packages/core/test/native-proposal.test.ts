// SPDX-FileCopyrightText: 2026 Knitli Inc.
// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { parseNativeSourceMarkingJson, parseNativeSourceMarkingV3Json } from '../src/native-wire.ts';
import {
  NOT_CONSUMED,
  ORIGINATOR_APPROVAL,
  readSourceMarkingProposal,
  sourceMarkingEvaluationBasis,
} from '../src/native-proposal.ts';
import { docView, effectiveReady, empty, linted, record, writeConfirmationToken } from '../src/state.ts';
import type { Doc, EvaluationBasis } from '../src/types.ts';

const raw = (year: 2005 | 2011 | 'undated'): string =>
  readFileSync(new URL(`./fixtures/native-source-marking-v3-${year}.fixture`, import.meta.url), 'utf8');
const read = (text: string) => parseNativeSourceMarkingV3Json(text, 65_536);
const edited = (year: 2005 | 2011, edit: (wire: Record<string, any>) => void): string => {
  const wire = JSON.parse(raw(year));
  edit(wire);
  return JSON.stringify(wire);
};

const dated2005 = read(raw(2005));
const dated2011 = read(raw(2011));
const current = sourceMarkingEvaluationBasis(dated2005)!;

void test('the engine bytes for a 2005 (S) carry the marking as written and a generated (S//NF)', () => {
  assert.equal(dated2005.marking.text, '(S)');
  assert.deepEqual(dated2005.proposed, {
    outcome: 'generated',
    text: '(S//NF)',
    layers: [{ tokens: [{ t: '(S' }] }, { tokens: [{ t: '//NF)' }] }],
    supports: [
      { kind: 'authored', index: '0' },
      { kind: 'icd710_release_default', index: '0' },
      { kind: 'implied_usa', index: '0' },
    ],
    chosen_over: {
      status: 'available',
      dimension: 'icd710_source_era',
      items: [{ condition: 'production_date_on_or_after_icd710_change', release: 'relido' }],
    },
    proposal: { subject_chain: 'chain-1', subject_serial: '1', serial: '1' },
    cautions: [],
    forms: {
      portion: { text: '(S//NF)', layers: [{ tokens: [{ t: '(S' }] }, { tokens: [{ t: '//NF)' }] }] },
      banner_line: { text: 'SECRET//NOFORN', layers: [{ tokens: [{ t: 'SECRET' }] }, { tokens: [{ t: '//NOFORN' }] }] },
      banner_title: {
        text: 'SECRET//NOT RELEASABLE TO FOREIGN NATIONALS',
        layers: [
          { tokens: [{ t: 'SECRET' }] },
          { tokens: ['//NOT ', 'RELEASABLE ', 'TO ', 'FOREIGN ', 'NATIONALS'].map((t) => ({ t })) },
        ],
      },
      ism: { classification: 'S', ownerProducer: 'USA', disseminationControls: 'NF' },
    },
  });
  assert.equal(dated2011.proposed.outcome === 'generated' && dated2011.proposed.text, '(S//RELIDO)');
  assert.ok(!raw(2005).includes('2005'), 'the production date itself is not on the wire');
});

void test('an undated (S) is proposed under the current era, chosen over NOFORN before the change', () => {
  const undated = read(raw('undated'));
  assert.equal(undated.basis.completeness, 'complete');
  assert.deepEqual(
    undated.basis.declarations.map((d) => d.production_date),
    ['no_supported_exact_date'],
  );
  assert.equal(undated.proposed.outcome === 'generated' && undated.proposed.text, '(S//RELIDO)');
  assert.deepEqual(undated.proposed.outcome === 'generated' && undated.proposed.chosen_over, {
    status: 'available',
    dimension: 'icd710_source_era',
    items: [{ condition: 'production_date_before_icd710_change', release: 'noforn' }],
  });
  const basis = sourceMarkingEvaluationBasis(undated);
  assert.ok(basis);
  const finding = readSourceMarkingProposal(undated, basis)!;
  assert.equal(finding.outcome.kind, 'generated');
  assert.deepEqual(finding.outcome.result, {
    text: '(S//RELIDO)',
    layers: [{ tokens: [{ t: '(S' }] }, { tokens: [{ t: '//RELIDO)' }] }],
    masks: [],
  });
  assert.equal(finding.blocks, 'never');
  assert.equal(finding.id, 'proposal:chain-1:1');
});

void test('a proposal the engine issued no subject for is named by its scope', () => {
  const wire = JSON.parse(raw('undated')) as { proposed: { proposal: unknown } };
  wire.proposed.proposal = null;
  const view = read(JSON.stringify(wire));
  const finding = readSourceMarkingProposal(view, sourceMarkingEvaluationBasis(view))!;
  assert.equal(
    finding.id,
    `proposal:chain-1:${view.binding.source_id}:${view.binding.contribution_id}:${view.binding.scope_id}`,
  );
});

void test('the native basis maps onto all thirteen EvaluationBasis fields, unread ones named', () => {
  assert.deepEqual(Object.keys(current).sort(), [
    'artifactRevisions',
    'contextRevision',
    'declarationsRevision',
    'evaluationContextRevision',
    'operation',
    'policyRevision',
    'questionRevisions',
    'relationshipRevision',
    'replacements',
    'scope',
    'selectionRevision',
    'sourceRevisions',
    'targetProfile',
  ]);
  assert.deepEqual(current.sourceRevisions, { 'doc-source-17': 'rev-4' });
  assert.equal(current.scope, 'portion-2#0');
  assert.equal(current.operation, 'base');
  assert.equal(current.targetProfile, 'canonical_portion');
  assert.equal(current.selectionRevision, NOT_CONSUMED);
  assert.notEqual(current.declarationsRevision, sourceMarkingEvaluationBasis(dated2011)!.declarationsRevision);
});

void test('a current basis gives a non-blocking generated finding; stale, partial or missing ones give none', () => {
  const finding = readSourceMarkingProposal(dated2005, current)!;
  assert.equal(finding.outcome.kind, 'generated');
  assert.deepEqual(finding.outcome.result, {
    text: '(S//NF)',
    layers: [{ tokens: [{ t: '(S' }] }, { tokens: [{ t: '//NF)' }] }],
    masks: [],
  });
  assert.equal(finding.blocks, 'never');

  const otherDate = sourceMarkingEvaluationBasis(dated2011)!;
  assert.equal(readSourceMarkingProposal(dated2005, otherDate), null, 'a changed declared date is stale');
  const policyOff = { ...current, policyRevision: JSON.stringify({ icd710_default: false }) };
  assert.equal(readSourceMarkingProposal(dated2005, policyOff), null, 'a changed ICD 710 setting is stale');
  const newRevision = { ...current, sourceRevisions: { 'doc-source-17': 'rev-5' } };
  assert.equal(readSourceMarkingProposal(dated2005, newRevision), null, 'a new source revision is stale');
  const { selectionRevision: _dropped, ...withoutSelection } = current;
  assert.equal(
    readSourceMarkingProposal(dated2005, withoutSelection as unknown as EvaluationBasis),
    null,
    'a basis missing a field is not current',
  );
  assert.equal(readSourceMarkingProposal(dated2005, null), null, 'no current basis, no proposal');

  const partial = read(
    edited(2005, (w) => {
      w.basis.completeness = 'partial';
    }),
  );
  assert.equal(sourceMarkingEvaluationBasis(partial), null, 'a partial projection has no basis');
  assert.equal(readSourceMarkingProposal(partial, current), null);
});

void test('the decoder refuses a v3 view without its basis, with a foreign scope or with a proposal over a mask', () => {
  assert.throws(() =>
    read(
      edited(2005, (w) => {
        delete w.basis;
      }),
    ),
  );
  assert.throws(() =>
    read(
      edited(2005, (w) => {
        w.basis.scope.scope_id = '1';
      }),
    ),
  );
  assert.throws(() =>
    read(
      edited(2005, (w) => {
        w.basis.source_revisions[0].revision_id = 'rev-3';
      }),
    ),
  );
  assert.throws(() =>
    read(
      edited(2005, (w) => {
        w.marking = { text: '', layers: [{ tokens: [{ t: '', mask: { kind: 'unidentified' } }] }], masks: [] };
      }),
    ),
  );
  assert.throws(() =>
    read(
      edited(2005, (w) => {
        w.proposed.chosen_over.items[0].release = 'rel_to';
      }),
    ),
  );
  assert.throws(() => parseNativeSourceMarkingJson(raw(2005), 65_536), 'the v2 reader does not take v3');
});

void test('a support taken from the page banner list is read by name; an unknown support kind is refused', () => {
  const taken = read(
    edited(2011, (w) => {
      w.proposed.supports.push({ kind: 'release_list_from_banner', index: '0' });
    }),
  );
  assert.ok(
    taken.proposed.outcome === 'generated' &&
      taken.proposed.supports.some((s) => s.kind === 'release_list_from_banner'),
  );
  assert.throws(() =>
    read(
      edited(2011, (w) => {
        w.proposed.supports.push({ kind: 'release_list_from_footer', index: '0' });
      }),
    ),
  );
});

void test('an unaccepted proposal does not block readiness; an applied one waits for a confirmed write', () => {
  const finding = readSourceMarkingProposal(dated2005, current)!;
  // The engine does not yet send whole-document completion or a snapshot verdict for this population: supplied here.
  const doc: Doc = {
    findings: [finding],
    document: {
      blocking: [],
      artifacts: [],
      evaluation: { basis: current, completion: 'complete', requirements: [], snapshotReady: true },
    },
  };
  const host = { currentBasis: current };
  assert.ok(effectiveReady(docView(doc, empty()), host), 'an optional generated proposal is not a pending write');

  const applied = record(empty(), finding.id, 'answered', { apply: true });
  const view = docView(doc, applied);
  const [token] = view.document.awaitingWrites ?? [];
  assert.ok(token, 'applying the proposal is a write the host owes');
  assert.ok(!effectiveReady(view, host), 'an applied proposal blocks until the host confirms the write');
  assert.ok(!effectiveReady(view, { ...host, confirmedWrites: [token!] }), 'a bare token is not a confirmation');
  const confirmed = writeConfirmationToken(token!, current)!;
  assert.ok(
    !effectiveReady(view, { ...host, confirmedWrites: [confirmed] }),
    'a confirmed write still waits for a fresh evaluation of the written text',
  );

  // The host wrote (S//NF) and re-linted: a new source revision, and the engine proposes nothing more.
  const written = { ...current, sourceRevisions: { 'doc-source-17': 'rev-5' } };
  const fresh: Doc = {
    findings: [],
    document: {
      blocking: [],
      artifacts: [],
      evaluation: { basis: written, completion: 'complete', requirements: [], snapshotReady: true },
    },
  };
  const relinted = docView(fresh, linted(applied));
  const after = { currentBasis: written, requiredWrites: [token!] };
  assert.ok(!effectiveReady(relinted, after), 'the applied write stays owed until the host confirms it');
  assert.ok(effectiveReady(relinted, { ...after, confirmedWrites: [writeConfirmationToken(token!, written)!] }));
  assert.ok(
    !effectiveReady(relinted, { ...after, confirmedWrites: [confirmed] }),
    'a confirmation bound to the earlier basis does not count',
  );
});

void test('a proposal equal to the marking as written is no finding', () => {
  const same = read(
    edited(2005, (w) => {
      w.proposed.text = '(S)';
      w.proposed.layers = [{ tokens: [{ t: '(S)' }] }];
      w.proposed.forms.portion = { text: '(S)', layers: [{ tokens: [{ t: '(S)' }] }] };
    }),
  );
  assert.equal(readSourceMarkingProposal(same, sourceMarkingEvaluationBasis(same)), null);
});

void test('every form of the proposal spells its own text, and one of them is the proposal itself', () => {
  const refused: [string, (w: Record<string, any>) => void][] = [
    ['no forms', (w) => delete w.proposed.forms],
    ['a missing form', (w) => delete w.proposed.forms.banner_title],
    ['an unknown form', (w) => (w.proposed.forms.iso = null)],
    ['no ISM slot', (w) => delete w.proposed.forms.ism],
    ['an unknown ISM attribute', (w) => (w.proposed.forms.ism.joint = 'true')],
    ['an ISM attribute out of order', (w) => (w.proposed.forms.ism = { ownerProducer: 'USA', classification: 'S' })],
    ['an ISM form with no owner', (w) => (w.proposed.forms.ism = { classification: 'S' })],
    ['an ISM value that is not a token list', (w) => (w.proposed.forms.ism.disseminationControls = 'NF  OC')],
    ['a form whose tokens spell other text', (w) => (w.proposed.forms.banner_line.layers[1].tokens[0].t = '//NF')],
    ['an empty form', (w) => (w.proposed.forms.banner_line = { text: ' ', layers: [{ tokens: [{ t: ' ' }] }] })],
    ['no form that is the proposal', (w) => (w.proposed.forms.portion = null)],
  ];
  for (const [name, edit] of refused) {
    assert.throws(() => read(edited(2005, edit)), /invalid native evaluation wire: source marking proposal/, name);
  }
  const withheld = read(edited(2005, (w) => (w.proposed.forms.banner_title = null)));
  assert.equal(withheld.proposed.outcome === 'generated' && withheld.proposed.forms.banner_title, null);
});

void test('the proposal comes in the layers and tokens the engine wrote, and the decoder holds them to its text', () => {
  const refused: [string, (w: Record<string, any>) => void][] = [
    ['missing', (w) => delete w.proposed.layers],
    ['empty', (w) => (w.proposed.layers = [])],
    ['an empty layer', (w) => w.proposed.layers.push({ tokens: [] })],
    ['an empty token', (w) => w.proposed.layers[1].tokens.push({ t: '' })],
    ['a masked token', (w) => (w.proposed.layers[1].tokens[0].mask = { kind: 'unidentified' })],
    ['tokens that spell other text', (w) => (w.proposed.layers[1].tokens[0].t = '//RELIDO)')],
    [
      'a layer that opens without //',
      (w) => (w.proposed.layers = [{ tokens: [{ t: '(S' }] }, { tokens: [{ t: '/NF)' }] }]),
    ],
  ];
  for (const [name, edit] of refused) {
    assert.throws(() => read(edited(2005, edit)), /invalid native evaluation wire: source marking proposal/, name);
  }
});

const cautioned = (): string =>
  readFileSync(new URL('./fixtures/native-source-marking-v3-caution.fixture', import.meta.url), 'utf8');

void test('a proposal converted from FDOA in a 2009 document carries the originator-approval caution', () => {
  const view = read(cautioned());
  assert.equal(view.marking.text, '(S//FDOA)');
  assert.ok(view.proposed.outcome === 'generated');
  assert.equal(view.proposed.text, '(S//NF)');
  assert.deepEqual(view.proposed.cautions, [
    {
      caution: 'originator_approval_before_release',
      written: 'retired_display_without_list',
      locator: { kind: 'text', value: { start: '4', end: '8' } },
    },
  ]);
  const finding = readSourceMarkingProposal(view, sourceMarkingEvaluationBasis(view));
  assert.ok(finding?.says.text.endsWith(ORIGINATOR_APPROVAL));
  const plain = readSourceMarkingProposal(dated2005, current);
  assert.equal(plain?.says.text, 'Marque proposes the complete marking for this portion.');
});

void test('a caution the kit does not know, or one without its keys, is refused', () => {
  const wire = JSON.parse(cautioned());
  const refuse = (edit: (caution: Record<string, unknown>) => void) => {
    const copy = structuredClone(wire);
    edit(copy.proposed.cautions[0]);
    assert.throws(() => read(JSON.stringify(copy)));
  };
  refuse((c) => (c.caution = 'something_else'));
  refuse((c) => (c.written = 'retired_sami'));
  refuse((c) => delete c.locator);
  const missing = structuredClone(wire);
  delete missing.proposed.cautions;
  assert.throws(() => read(JSON.stringify(missing)));
});
