// SPDX-FileCopyrightText: 2026 Knitli Inc.
// SPDX-License-Identifier: AGPL-3.0-only

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test, vi } from 'vite-plus/test';
import type { Doc } from '@knitli/marque-kit-core/types';
import { mount } from '../../src/render.ts';

const root = () => {
  const el = document.createElement('div');
  Object.defineProperty(el, 'clientWidth', { value: 360 });
  document.body.append(el);
  return el;
};

describe('recording an act', () => {
  test('a switch to read-only prevents a newly started append', () => {
    const n = root();
    const legacy = JSON.parse(
      readFileSync(join(import.meta.dirname, '../../../../fixtures/memo.findings.json'), 'utf8'),
    ) as Doc;
    const onAppend = vi.fn();
    const p = mount(n, { doc: legacy, onAppend });
    const subject = p.view()!.findings.find((f) => f.id === 'f-p2-rel-to-separator')!;
    p.update({ readOnly: true });
    p.host.onAct!(subject, 'kept_as_written', null);
    expect(onAppend).not.toHaveBeenCalled();
    p.destroy();
    n.remove();
  });
});
