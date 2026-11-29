// SPDX-FileCopyrightText: 2026 Knitli Inc.
//
// SPDX-License-Identifier: AGPL-3.0-only

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Doc } from '../src/types.ts';

const root = fileURLToPath(new URL('../../..', import.meta.url));
const tsc = join(dirname(createRequire(import.meta.url).resolve('typescript/package.json')), 'bin/tsc');
const FIXTURES = { 'memo.findings.json': 'Doc', 'memo.vocab.json': 'Vocab', 'memo.manual.json': 'Manual' } as const;

const check = (sources: Record<string, string>): string => {
  const dir = mkdtempSync(join(tmpdir(), 'mq-fixtures-'));
  try {
    for (const [name, text] of Object.entries(sources)) writeFileSync(join(dir, name), text);
    writeFileSync(
      join(dir, 'tsconfig.json'),
      JSON.stringify({
        extends: join(root, 'tsconfig.json'),
        compilerOptions: { types: [], isolatedDeclarations: false },
        include: ['*.mts'],
      }),
    );
    execFileSync(process.execPath, [tsc, '-p', dir], { encoding: 'utf8' });
    return '';
  } catch (e) {
    return String((e as { stdout?: string }).stdout ?? e);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

const source = (type: string, json: string): string =>
  `import type { ${type} } from ${JSON.stringify(join(root, 'packages/core/src/types.ts'))};\n` +
  `export const fixture = (${json}) satisfies ${type};\n`;

const sources = Object.fromEntries(
  Object.entries(FIXTURES).map(([file, type]) => [
    file.replace('.json', '.mts'),
    source(type, readFileSync(join(root, 'fixtures', file), 'utf8')),
  ]),
);
assert.equal(check(sources), '', "every fixture is in the contract's shape");

const memo = readFileSync(join(root, 'fixtures/memo.findings.json'), 'utf8');
const outside = check({ 'bad.mts': source('Doc', memo.replace('"kind": "span"', '"kind": "spam"')) });
assert.match(outside, /"spam"/);
const unnamed = check({ 'bad.mts': source('Doc', memo.replace('"needs_person"', '"unlisted": 1, "needs_person"')) });
assert.match(unnamed, /unlisted/);

const audienceFixture = JSON.parse(
  readFileSync(join(root, 'packages/kit/test/fixtures/rust-ordinary-audience-variants.fixture'), 'utf8'),
);
const audience = audienceFixture.document.intake.audience_evidence;
const intake = audienceFixture.document.intake;
assert.equal(
  check({ 'audience.mts': source('IntakeAudienceEvidence', JSON.stringify(audience)) }),
  '',
  'every audience claim emitted by the engine fits the kit contract',
);
assert.equal(
  check({
    ...Object.fromEntries(
      intake.candidates.map((row: unknown, index: number) => [
        `candidate-${index}.mts`,
        source('IntakeCandidateReference', JSON.stringify(row)),
      ]),
    ),
    ...Object.fromEntries(
      intake.source_occurrences.map((row: unknown, index: number) => [
        `occurrence-${index}.mts`,
        source('IntakeSourceOccurrence', JSON.stringify(row)),
      ]),
    ),
    ...Object.fromEntries(
      intake.claims.map((row: unknown, index: number) => [
        `claim-${index}.mts`,
        source('IntakeSemanticClaim', JSON.stringify(row)),
      ]),
    ),
    'empty-value.mts': source('IntakeSemanticValue', '{"kind":"known_empty_foreign_receive"}'),
  }),
  '',
  'producer candidates, occurrences and claims fit without adding audience members',
);
assert.notEqual(
  check({ 'bad-occurrence.mts': source('IntakeSemanticValue', '{"kind":"receive","member":"GBR"}') }),
  '',
);
const show = audience.claims.find((claim: { kind: string }) => claim.kind === 'show');
const empty = audience.claims.find((claim: { kind: string }) => claim.kind === 'known_empty_foreign_receive');
const authored = audience.claims.find((claim: { support: string }) => claim.support === 'authored');
const implied = audience.claims.find((claim: { support: string }) => claim.support === 'implied_usa');
assert.ok(show && empty && authored && implied, 'fixture contains each needed audience example');
assert.equal(
  check({
    'eyes.mts': source('IntakeAudienceClaim', JSON.stringify({ ...show, support: 'eyes_receive_implies_show' })),
  }),
  '',
);
for (const invalid of [
  { ...show, member: null },
  { ...empty, member: 'USA' },
  { ...authored, occurrence: null },
  { ...implied, occurrence: 0 },
  { ...show, support: 'future_support' },
  { ...show, kind: 'future_kind' },
]) {
  assert.notEqual(check({ 'bad-audience.mts': source('IntakeAudienceClaim', JSON.stringify(invalid)) }), '');
}

assert.equal(
  check({
    'choices.mts': source('Finding', readFileSync(join(root, 'packages/core/test/choices-finding.json'), 'utf8')),
  }),
  '',
  'the choices finding used by the flow tests fits the contract',
);
{
  const doc = JSON.parse(memo) as Doc;
  const p3 = doc.findings.find((f) => f.id === 'f-p3-ownership')!;
  assert.equal(p3.outcome.kind, 'applied', 'a joint marking missing the U.S. is corrected, not asked about');
  assert.equal(p3.outcome.result?.text, '(//JOINT S AUS GBR USA//REL TO USA, AUS, GBR)');
  assert.deepEqual([p3.asks, p3.needs_person, p3.blocks], [null, 'none', 'never']);
  assert.ok(!doc.document.blocking.includes('f-p3-ownership'));
}
// The answer's session record: optional, and only the two strings the engine writes.
const withSession = (session: string): string => memo.replace(/^\{/, `{"session": ${session},`);
assert.equal(
  check({
    'session.mts': source(
      'Doc',
      withSession('{"classifier_id": "demo-classifier-01", "engine_version": "1.0.0-rc.1"}'),
    ),
    'session-version-only.mts': source('Doc', withSession('{"engine_version": "1.0.0-rc.1"}')),
  }),
  '',
  'an answer with a session record fits the contract',
);
assert.match(
  check({ 'bad-session.mts': source('Doc', withSession('{"engine_version": "1.0.0-rc.1", "session_root": "x"}')) }),
  /session_root/,
);
