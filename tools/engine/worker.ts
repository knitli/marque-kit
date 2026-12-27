// SPDX-FileCopyrightText: 2026 Knitli Inc.
//
// SPDX-License-Identifier: AGPL-3.0-only

import { serveCalls, type CallPort, type EngineCalls } from '../../packages/core/src/engine.ts';

const from = new URL('/engine/marque_wasm.js', self.location.href).href;
const engine: Promise<EngineCalls> = import(/* @vite-ignore */ from).then(async (built) => {
  await built.default();
  return built;
});
serveCalls(self as unknown as CallPort, {
  check: async (text, request) => (await engine).check(text, request),
  proposals: async (text, request) => (await engine).proposals(text, request),
  vocabulary: async (request) => {
    const built = await engine;
    if (!built.vocabulary) throw new Error('This Marque build cannot look anything up.');
    return built.vocabulary(request);
  },
});
