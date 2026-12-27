// SPDX-FileCopyrightText: 2026 Knitli Inc.
//
// SPDX-License-Identifier: AGPL-3.0-only

import { callOver, type EngineCalls } from '../../packages/core/src/engine.ts';

export async function openEngine(): Promise<EngineCalls | null> {
  const found = await fetch('/engine/marque_wasm.js', { method: 'HEAD' });
  if (!found.ok || !found.headers.get('Content-Type')?.includes('javascript')) return null;
  let live: ReturnType<typeof callOver> | null = null;
  const engine = () => {
    if (live) return live;
    const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
    const calls = callOver(worker);
    worker.addEventListener('error', () => {
      calls.fail('Marque stopped before it finished checking.');
      worker.terminate();
      live = null;
    });
    return (live = calls);
  };
  return {
    check: (text, request) => engine().check(text, request),
    proposals: (text, request) => engine().proposals(text, request),
    vocabulary: (request) => engine().vocabulary(request),
  };
}
