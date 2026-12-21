// SPDX-FileCopyrightText: 2026 Knitli Inc.
// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { parseNativeDocumentReadinessJson } from '../src/native-wire.ts';
import {
  documentReadinessEvaluationBasis,
  canon,
  docView,
  effectiveReady,
  empty,
  writeConfirmationToken,
} from '../src/state.ts';
import type { Doc, Evaluation } from '../src/types.ts';

type Fixture = 'no-results' | 'not-ready' | 'signed-off';
const raw = (name: Fixture): string =>
  readFileSync(new URL(`./fixtures/native-document-readiness-v1-${name}.fixture`, import.meta.url), 'utf8');
const read = (text: string) => parseNativeDocumentReadinessJson(text, 65_536);
const edited = (name: Fixture, edit: (wire: Record<string, any>) => void): string => {
  const wire = JSON.parse(raw(name));
  edit(wire);
  return JSON.stringify(wire);
};
/**
 * No real query gives a Ready authority block lane yet, so the ready verdict is the signed-off engine bytes with
 * that lane not applicable (no authority block to examine) and the status the lanes then give.
 */
const readyText = edited('signed-off', (w) => {
  w.lanes[0].readiness = { kind: 'not_applicable' };
  w.status = 'ready';
});
const doc = (verdict: ReturnType<typeof read> | undefined, extra: Partial<Doc['document']> = {}): Doc => ({
  findings: [],
  document: { blocking: [], artifacts: [], native_document_readiness: verdict, ...extra },
});
const view = (d: Doc) => docView(d, empty());

void test('the engine bytes parse, and the verdict keeps the sign-offs by place only', () => {
  assert.equal(read(raw('no-results')).status, 'incomplete');
  assert.equal(read(raw('no-results')).basis, null);
  const notReady = read(raw('not-ready'));
  assert.equal(notReady.marking_findings, 'not_ready');
  assert.deepEqual(notReady.signed_off_unread, []);
  const signed = read(raw('signed-off'));
  assert.equal(signed.marking_findings, 'ready');
  assert.equal(signed.status, 'incomplete', 'the authority block lane was not requested');
  assert.deepEqual(
    signed.signed_off_unread.map((s) => [s.start, s.end]),
    [
      ['0', '30'],
      ['61', '91'],
    ],
  );
  assert.ok(!raw('signed-off').includes('SAR-BP'), 'the verdict never quotes the unread marking');
});

void test('the reader refuses a verdict that disagrees with itself', () => {
  const refused = (why: string, edit: (wire: Record<string, any>) => void, name: Fixture = 'signed-off') =>
    assert.throws(() => read(edited(name, edit)), TypeError, why);
  refused('a status better than its lanes', (w) => (w.status = 'ready'));
  refused('a lane both given and omitted', (w) => w.omitted_lanes.push('authority_block'));
  refused('a basis on a verdict that is not one snapshot', (w) => (w.one_snapshot = false));
  refused('no basis on one snapshot', (w) => (w.basis = null));
  refused('a sign-off with no marking lane', (w) => {
    w.marking_findings = null;
    w.omitted_lanes.push('marking_findings');
  });
  refused('a sign-off on a source it did not read', (w) => (w.signed_off_unread[0].revision_id = 'r0'));
  refused('half a span', (w) => (w.signed_off_unread[0].end = null));
  refused('a span backwards', (w) => (w.signed_off_unread[0].start = '99'));
  refused('a numeric span', (w) => (w.signed_off_unread[0].start = 0));
  refused('another schema', (w) => (w.schema = 'knitli.native-document-readiness.v2'));
  refused('an unknown field', (w) => (w.extra = true));
  refused('a policy without archival mode', (w) => delete w.basis.policy.archival);
  assert.doesNotThrow(() => read(readyText));
});

void test('effectiveReady reads the engine verdict and keeps its own currentness and write checks', () => {
  const verdict = read(readyText);
  const basis = documentReadinessEvaluationBasis(verdict)!;
  assert.ok(basis);
  assert.equal(basis.scope, 'document');
  assert.deepEqual(basis.sourceRevisions, { memo: 'r1' });
  assert.equal(
    effectiveReady(view(doc(verdict)), {
      currentBasis: { ...basis, policyRevision: canon({ icd710_default: true, archival: true }) },
    }),
    false,
    'a verdict from ordinary mode is not current in archival mode',
  );
  assert.ok(basis.questionRevisions.sign_offs, 'the sign-offs are part of what the verdict is about');
  assert.equal(effectiveReady(view(doc(verdict)), { currentBasis: basis }), true);
  assert.equal(effectiveReady(view(doc(verdict)), {}), false, 'no current basis');
  assert.equal(
    effectiveReady(view(doc(verdict)), { currentBasis: { ...basis, sourceRevisions: { memo: 'r2' } } }),
    false,
    'the document changed since the verdict',
  );
  const { sign_offs: _withdrawn, ...unsigned } = basis.questionRevisions;
  assert.equal(
    effectiveReady(view(doc(verdict)), { currentBasis: { ...basis, questionRevisions: unsigned } }),
    false,
    'a withdrawn sign-off makes the verdict stale',
  );
  const waiting = doc(verdict, { awaitingWrites: ['para1@0'] });
  assert.equal(effectiveReady(view(waiting), { currentBasis: basis }), false, 'a write is owed');
  const confirmed = writeConfirmationToken('para1@0', basis)!;
  assert.equal(effectiveReady(view(waiting), { currentBasis: basis, confirmedWrites: [confirmed] }), true);
  assert.equal(effectiveReady(view(doc(verdict, { pending: ['p'] })), { currentBasis: basis }), false);
});

void test('a verdict that is not ready, or incomplete, never makes the document ready', () => {
  for (const name of ['not-ready', 'signed-off', 'no-results'] as const) {
    const verdict = read(raw(name));
    const currentBasis = documentReadinessEvaluationBasis(verdict) ?? undefined;
    assert.equal(effectiveReady(view(doc(verdict)), { currentBasis }), false, name);
  }
});

void test('the engine verdict, when given, stands in for the kit-shaped evaluation', () => {
  const verdict = read(raw('not-ready'));
  const basis = documentReadinessEvaluationBasis(verdict)!;
  const evaluation: Evaluation = { basis, completion: 'complete', requirements: [], snapshotReady: true };
  assert.equal(effectiveReady(view(doc(undefined, { evaluation })), { currentBasis: basis }), true);
  assert.equal(
    effectiveReady(view(doc(verdict, { evaluation })), { currentBasis: basis }),
    false,
    'the engine says not ready, so a kit-shaped ready evaluation does not count',
  );
  const forged = JSON.parse(readyText);
  assert.equal(effectiveReady(view(doc(forged)), { currentBasis: basis }), false, 'only a parsed verdict counts');
});
