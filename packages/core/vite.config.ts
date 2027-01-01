// SPDX-FileCopyrightText: 2026 Knitli Inc.
//
// SPDX-License-Identifier: AGPL-3.0-only

import type { UserConfig } from 'vite';
import { defineConfig } from 'vite-plus';

const config: UserConfig = defineConfig({
  pack: {
    entry: [
      'src/attention.ts',
      'src/marking.ts',
      'src/state.ts',
      'src/types.ts',
      'src/native-wire.ts',
      'src/native-proposal.ts',
      'src/notices.ts',
      'src/engine.ts',
      'src/session.ts',
      'src/cursor.ts',
      'src/lookup.ts',
      'src/ink.ts',
      'src/headings.ts',
    ],
    format: ['esm'],
    platform: 'neutral',
    target: 'es2023',
    dts: true,
    sourcemap: true,
  },
});

export default config;
