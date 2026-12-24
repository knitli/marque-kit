// SPDX-FileCopyrightText: 2026 Knitli Inc.
//
// SPDX-License-Identifier: AGPL-3.0-only

// Marque's browser build in a worker of its own, so a long document never holds up the page.
import { serveCalls, type CallPort, type EngineCalls } from '../../packages/core/src/engine.ts';

const from = new URL('/engine/marque_wasm.js', self.location.href).href;
const engine: Promise<EngineCalls> = import(/* @vite-ignore */ from).then(async (built) => {
  await built.default();
  return built;
});
// Listening before it has loaded, so a call made meanwhile waits rather than getting lost.
serveCalls(self as unknown as CallPort, {
  check: async (text, request) => (await engine).check(text, request),
  proposals: async (text, request) => (await engine).proposals(text, request),
});
