// SPDX-FileCopyrightText: 2026 Knitli Inc.
// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict';
import { globSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { parseNativeDocumentReadinessJson } from '../src/native-wire.ts';
import {
  documentReadinessEvaluationBasis,
  docView,
  effectiveReady,
  empty,
  outgoingDocumentBasis,
  writeConfirmationToken,
} from '../src/state.ts';
import type { OutgoingDocument } from '../src/state.ts';
import type { EvaluationBasis } from '../src/types.ts';

const signedOff = JSON.parse(
  readFileSync(new URL('./fixtures/native-document-readiness-v1-signed-off.fixture', import.meta.url), 'utf8'),
);
const SOURCES = { A: ['memo', 'r1'], B: ['annex', 'r2'], C: ['attachment', 'r3'] } as const;
type Key = keyof typeof SOURCES;
const AS_SENT = 'AABBCC';
const declarations = Object.values(SOURCES).map(([source_id, revision_id]) => ({
  source_id,
  revision_id,
  production_date: 'not_found' as const,
  selected: [],
}));

/** The six-part document the host is about to send, written out by hand. */
const outgoing = () => ({
  parts: [
    { sourceId: 'memo', revisionId: 'r1', contributionId: 'c1' },
    { sourceId: 'memo', revisionId: 'r1', contributionId: 'c2' },
    { sourceId: 'annex', revisionId: 'r2', contributionId: 'c3' },
    { sourceId: 'annex', revisionId: 'r2', contributionId: 'c4' },
    { sourceId: 'attachment', revisionId: 'r3', contributionId: 'c5' },
    { sourceId: 'attachment', revisionId: 'r3', contributionId: 'c6' },
  ],
  policy: { icd710Default: true, archival: false },
  signedOffUnread: [
    { source_id: 'memo', revision_id: 'r1', contribution_id: 'c1', start: '0', end: '30' },
    { source_id: 'memo', revision_id: 'r1', contribution_id: 'c1', start: '140', end: '170' },
  ],
});
const current = (doc: OutgoingDocument = outgoing()): EvaluationBasis => {
  const basis = outgoingDocumentBasis(doc, declarations);
  assert.ok(basis);
  return basis;
};

/** The engine's ready answer, with part `cN` read from the source the Nth letter names. */
function answer(owners: string, edit: (basis: any) => void = () => {}) {
  const wire = structuredClone(signedOff);
  wire.basis.contributions = owners.split('').map((_, i) => `c${i + 1}`);
  wire.basis.declarations = structuredClone(declarations);
  wire.basis.source_revisions = owners.split('').map((key, i) => {
    const [source_id, revision_id] = SOURCES[key as Key];
    return { source_id, revision_id, contribution_id: `c${i + 1}` };
  });
  edit(wire.basis);
  return wire;
}
const read = (wire: unknown) => parseNativeDocumentReadinessJson(JSON.stringify(wire), 65_536);
const ready = (verdict: ReturnType<typeof read>, currentBasis: EvaluationBasis | null, host = {}) =>
  effectiveReady(
    docView({ findings: [], document: { blocking: [], artifacts: [], native_document_readiness: verdict } }, empty()),
    { currentBasis: currentBasis ?? undefined, ...host },
  );
function* orders(left: string, done = ''): Generator<string> {
  if (!left) yield done;
  for (const key of new Set(left)) yield* orders(left.replace(key, ''), done + key);
}

void test('the answer about the outgoing document is ready, and so is its confirmed work', () => {
  const basis = current();
  const verdict = read(answer(AS_SENT));
  assert.deepEqual(documentReadinessEvaluationBasis(verdict), basis);
  const write = writeConfirmationToken('install-banner@1', basis)!;
  assert.equal(ready(verdict, basis, { requiredWrites: ['install-banner@1'], confirmedWrites: [write] }), true);
});

void test('an answer that gives a part to another source is stale, with every name and count the same', () => {
  const basis = current();
  const write = writeConfirmationToken('install-banner@1', basis);
  const swapped = [...orders('ABBCC')].map((rest) => `A${rest}`).filter((owners) => owners !== AS_SENT);
  assert.equal(swapped.length, 29);
  for (const owners of swapped) {
    const verdict = read(answer(owners));
    assert.equal(ready(verdict, basis), false, owners);
    const other = documentReadinessEvaluationBasis(verdict)!;
    assert.deepEqual(other.sourceRevisions, basis.sourceRevisions, owners);
    assert.equal(other.selectionRevision, basis.selectionRevision, owners);
    assert.notEqual(writeConfirmationToken('install-banner@1', other), write, owners);
  }
});

void test('a ready answer that disagrees with itself is refused, and an incomplete one keeps its diagnostics', () => {
  const contradictions: [string, (basis: any) => void][] = [
    ['extra row', (b) => b.source_revisions.push({ ...b.source_revisions[1], contribution_id: 'c7' })],
    ['missing row', (b) => b.source_revisions.pop()],
    ['repeated row', (b) => (b.source_revisions[2] = { ...b.source_revisions[3] })],
    ['repeated selection', (b) => b.contributions.push('c2')],
    ['scope on a part not selected', (b) => b.scopes.push({ contribution_id: 'c7', scope_id: '1' })],
    ['no selection', (b) => (b.contributions = [])],
    [
      'nothing read',
      (b) => {
        b.contributions = [];
        b.source_revisions = [];
      },
    ],
  ];
  for (const [name, edit] of contradictions) {
    if (name !== 'nothing read')
      assert.throws(() => read(answer(AS_SENT, edit)), /must name each part it read once/, name);
    const incomplete = answer(AS_SENT, edit);
    incomplete.status = 'incomplete';
    incomplete.marking_findings = 'incomplete';
    if (name === 'nothing read') incomplete.signed_off_unread = [];
    assert.equal(read(incomplete).status, 'incomplete', name);
  }
  const nothing = answer(AS_SENT, contradictions.at(-1)![1]);
  nothing.signed_off_unread = [];
  assert.throws(() => read(nothing), /must name each part it read once/);
});

void test('a change to the outgoing document while the answer is on its way makes the answer stale', async () => {
  type Editable = ReturnType<typeof outgoing>;
  const changes: [string, (doc: Editable) => void][] = [
    ['an edit', (d) => (d.parts[4]!.revisionId = d.parts[5]!.revisionId = 'r4')],
    [
      'two parts change owner',
      (d) =>
        ([d.parts[1], d.parts[2]] = [
          { ...d.parts[2]!, contributionId: 'c2' },
          { ...d.parts[1]!, contributionId: 'c3' },
        ]),
    ],
    ['a page moves', (d) => d.parts.reverse()],
    ['a part is added', (d) => d.parts.push({ sourceId: 'memo', revisionId: 'r1', contributionId: 'c7' })],
    ['a part is dropped', (d) => d.parts.pop()],
    ['the ICD 710 setting', (d) => (d.policy.icd710Default = false)],
    ['the archival setting', (d) => (d.policy.archival = true)],
    ['a sign-off is withdrawn', (d) => d.signedOffUnread.pop()],
  ];
  for (const [name, change] of [['no change', () => {}] as (typeof changes)[number], ...changes]) {
    const doc = outgoing();
    const asked = current(doc);
    const write = writeConfirmationToken('install-banner@1', asked)!;
    const request = Promise.resolve(answer(AS_SENT)).then(read);
    change(doc);
    const verdict = await request;
    const host = { requiredWrites: ['install-banner@1'], confirmedWrites: [write] };
    assert.equal(ready(verdict, current(doc), host), name === 'no change', name);
    assert.deepEqual(asked, current(), `${name}: the basis taken at request time holds no live reference`);
  }
});

void test('the host cannot build a basis for a document that names a part twice, or none', () => {
  const doc = outgoing();
  assert.equal(outgoingDocumentBasis({ ...doc, parts: [] }, declarations), null);
  assert.equal(outgoingDocumentBasis({ ...doc, parts: [...doc.parts, doc.parts[0]!] }, declarations), null);
  assert.equal(outgoingDocumentBasis({ ...doc, scopes: [{ contributionId: 'c7', scopeId: '1' }] }, declarations), null);
  const twoRevisions = doc.parts.map((p, i) => (i === 1 ? { ...p, revisionId: 'r9' } : p));
  assert.equal(outgoingDocumentBasis({ ...doc, parts: twoRevisions }, declarations), null);
});

void test('no host adapter turns a verdict into its own current basis', () => {
  const root = new URL('../../../', import.meta.url).pathname;
  const files = globSync(['apps/*/src/**/*.ts', 'packages/{web,word,outlook}/src/**/*.ts', 'demo/**/*.{ts,js}'], {
    cwd: root,
    exclude: ['**/node_modules/**', '**/dist/**'],
  });
  assert.ok(files.length > 5, 'the adapters are being read');
  for (const file of files)
    assert.ok(!readFileSync(root + file, 'utf8').includes('documentReadinessEvaluationBasis'), file);
});

void test('a verdict made for Sentry matches only a request that asked for Sentry', () => {
  const sentry = read(answer(AS_SENT, (basis) => (basis.policy.mode = 'sentry')));
  const asked = outgoing();
  const withMode = { ...asked, policy: { ...asked.policy, mode: 'sentry' as const } };
  assert.equal(ready(sentry, current(withMode)), true);
  assert.equal(ready(sentry, current(asked)), false);
  assert.equal(ready(read(answer(AS_SENT)), current(withMode)), false);
});

void test('a verdict made for one banner style matches only a request that asked for it', () => {
  const byDocument = read(answer(AS_SENT, (basis) => (basis.policy.banner_basis = 'document')));
  const asked = outgoing();
  const withStyle = (bannerBasis: 'page' | 'document') => ({ ...asked, policy: { ...asked.policy, bannerBasis } });
  assert.equal(ready(byDocument, current(withStyle('document'))), true);
  assert.equal(ready(byDocument, current(withStyle('page'))), false);
  assert.equal(ready(byDocument, current(asked)), false);
  assert.equal(ready(read(answer(AS_SENT)), current(withStyle('document'))), false);
});
