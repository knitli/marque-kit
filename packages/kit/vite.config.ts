// SPDX-FileCopyrightText: 2026 Knitli Inc.
//
// SPDX-License-Identifier: AGPL-3.0-only

import type { UserConfig } from 'vite';
import { defaultClientConditions } from 'vite';
import { defineConfig } from 'vite-plus';

const config: UserConfig = defineConfig({
  resolve: { conditions: ['source', ...defaultClientConditions] },
  test: {
    include: ['test/dom/**/*.test.ts'],
    environment: 'happy-dom',
  },
  pack: {
    entry: ['src/render.ts', 'src/review.ts', 'src/live.ts', 'src/marking.ts', 'src/help.ts', 'src/theme.ts'],
    format: ['esm'],
    platform: 'browser',
    target: 'es2023',
    dts: true,
    sourcemap: true,
    copy: ['src/theme.css', 'src/kit.css'],
  },
});

export default config;
