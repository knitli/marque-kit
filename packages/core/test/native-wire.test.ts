// SPDX-FileCopyrightText: 2026 Knitli Inc.
// SPDX-License-Identifier: AGPL-3.0-only

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { parseNativeSourceMarkingV3Json } from '../src/native-wire.ts';

const text = readFileSync(new URL('./fixtures/native-source-marking-v3-2005.fixture', import.meta.url), 'utf8');
const LIMIT = 65_536;
const edited = (edit: (wire: Record<string, any>) => void): string => {
  const wire = JSON.parse(text);
  edit(wire);
  return JSON.stringify(wire);
};
const withMarking = (visible: string, tokens: object[]) =>
  edited((w) => {
    w.marking = { text: visible, layers: [{ tokens }], masks: [] };
    // The engine never proposes a marking over a part it masks.
    w.proposed = { outcome: 'unavailable' };
  });
const read = (wire: string) => parseNativeSourceMarkingV3Json(wire, LIMIT);

void test('a source marking keeps its mask kinds distinct and carries no offsets', () => {
  const tokens = [{ t: '', mask: { kind: 'concealed' } }, { t: 'S' }, { t: '', mask: { kind: 'unidentified' } }];
  const parsed = read(withMarking('S', tokens));
  assert.equal(parsed.marking.text, 'S');
  assert.deepEqual(parsed.marking.layers[0]?.tokens, tokens);
  for (const extra of [{ span: [0, 1] }, { len: 4 }]) {
    const more = structuredClone(tokens);
    Object.assign(more[0]!.mask!, extra);
    assert.throws(() => read(withMarking('S', more)), TypeError);
  }
  assert.throws(() => read(withMarking('S SECRET-CANARY', tokens)), TypeError);
  assert.throws(() => read(edited((w) => (w.binding.viewer_id = ''))), TypeError);
  assert.throws(() => read(edited((w) => (w.authorization = 'host_authorized'))), TypeError);
});

void test('an unidentified source token carries its letters as written; a concealed one never does', () => {
  const visible = '(S//REL TO USA, XYZ-CANARY)';
  const tokens = (kind: string) => [{ t: '(S//REL TO USA, ' }, { t: 'XYZ-CANARY', mask: { kind } }, { t: ')' }];
  const parsed = read(withMarking(visible, tokens('unidentified')));
  assert.equal(parsed.marking.text, visible);
  assert.deepEqual(parsed.marking.layers[0]?.tokens, tokens('unidentified'));
  assert.throws(() => read(withMarking(visible, tokens('concealed'))), TypeError);
  assert.throws(() => read(withMarking('(S//REL TO USA, )', tokens('unidentified'))), TypeError);
});

void test('the byte limit holds, and a refusal never repeats the bytes it refused', () => {
  assert.throws(() => parseNativeSourceMarkingV3Json(text, 16), TypeError);
  assert.throws(() => parseNativeSourceMarkingV3Json(' '.repeat(LIMIT + 1), LIMIT), TypeError);
  assert.throws(
    () => read('{sensitive-invalid-wire'),
    (error: Error) => !error.message.includes('sensitive-invalid-wire'),
  );
});

void test('ids are plain whole numbers written as text, and text is well-formed Unicode', () => {
  const scoped = (id: string) =>
    edited((w) => {
      w.binding.scope_id = id;
      w.basis.scope.scope_id = id;
      w.binding.viewer_id = 'viewer-🌍';
    });
  for (const id of ['0', '9007199254740991']) assert.equal(read(scoped(id)).binding.scope_id, id);
  for (const id of ['', '00', '-0', '-1', ' 1', '+1', '1e1', '1.0', '0x10', '9007199254740992', '9'.repeat(10_000)])
    assert.throws(() => read(scoped(id)), TypeError);
  assert.throws(() => read(edited((w) => (w.binding.viewer_id = '\ud800'))), TypeError);
});
