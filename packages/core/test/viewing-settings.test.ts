// SPDX-FileCopyrightText: 2026 Knitli Inc.
// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict';
import test from 'node:test';
import { effectiveReady, operativeBasis, sameOperativeBasis, writeConfirmationToken } from '../src/state.ts';
import type { Doc, EvaluationBasis } from '../src/types.ts';

const written: EvaluationBasis = {
  sourceRevisions: { memo: 'r2' },
  selectionRevision: 's',
  relationshipRevision: 'r',
  contextRevision: 'c',
  policyRevision: 'icd710-on',
  declarationsRevision: 'produced-2012',
  scope: 'memo#5',
  operation: 'base',
  evaluationContextRevision: 'e',
  targetProfile: 'modernize',
  questionRevisions: {},
  artifactRevisions: {},
  replacements: {},
};
const preserved: EvaluationBasis = { ...written, targetProfile: 'preserve' };

const doc = (basis: EvaluationBasis): Doc => ({
  findings: [],
  document: {
    blocking: [],
    artifacts: [],
    awaitingWrites: ['para5@3'],
    evaluation: { basis, completion: 'complete', snapshotReady: true, requirements: [] },
  },
});

void test('a viewing setting is left out of the operative basis', () => {
  assert.equal('targetProfile' in (operativeBasis(written) as object), false);
  assert.ok(sameOperativeBasis(written, preserved));
  assert.ok(!sameOperativeBasis(written, { ...written, policyRevision: 'icd710-off' }));
  assert.equal(operativeBasis(null), null);
});

void test('a confirmation does not depend on the viewing setting', () => {
  assert.equal(writeConfirmationToken('para5@3', written), writeConfirmationToken('para5@3', preserved));
  assert.notEqual(
    writeConfirmationToken('para5@3', written),
    writeConfirmationToken('para5@3', { ...written, declarationsRevision: 'produced-2005' }),
    'the date is operative: a confirmation under another production date is another confirmation',
  );
});

void test('switching the display form leaves readiness unchanged', () => {
  const confirmed = writeConfirmationToken('para5@3', written)!;
  const host = { currentBasis: written, confirmedWrites: [confirmed] };
  assert.equal(effectiveReady(doc(written), host), true);
  assert.equal(effectiveReady(doc(written), { ...host, currentBasis: preserved }), true, 'looking does not unready');
  const unconfirmed = { currentBasis: preserved, confirmedWrites: [] };
  assert.equal(effectiveReady(doc(written), unconfirmed), false, 'looking does not make ready');
});

void test('a recheck made under a non-default display form still makes the document ready', () => {
  const recheck = writeConfirmationToken('para5@3', preserved)!;
  assert.equal(effectiveReady(doc(written), { currentBasis: written, confirmedWrites: [recheck] }), true);
  const checked = writeConfirmationToken('host-check', preserved)!;
  assert.equal(
    effectiveReady(
      { ...doc(written), document: { ...doc(written).document, awaitingWrites: [] } },
      { currentBasis: written, requiredAcceptanceChecks: ['host-check'], acceptanceChecks: { 'host-check': checked } },
    ),
    true,
  );
});

void test('an operative change still takes readiness away', () => {
  const confirmed = writeConfirmationToken('para5@3', written)!;
  const off = { ...written, policyRevision: 'icd710-off' };
  assert.equal(effectiveReady(doc(written), { currentBasis: off, confirmedWrites: [confirmed] }), false);
});

void test('a preview never makes a document ready', () => {
  const preview = { ...written, operation: 'preview' };
  const confirmed = writeConfirmationToken('para5@3', preview)!;
  assert.equal(effectiveReady(doc(preview), { currentBasis: preview, confirmedWrites: [confirmed] }), false);
});
