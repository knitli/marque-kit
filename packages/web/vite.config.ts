// SPDX-FileCopyrightText: 2026 Knitli Inc.
//
// SPDX-License-Identifier: AGPL-3.0-only

import type { UserConfig } from 'vite';
import { defaultClientConditions } from 'vite';
import { defineConfig } from 'vite-plus';

const config: UserConfig = defineConfig({
  resolve: { conditions: ['source', ...defaultClientConditions] },
  test: {
    include: ['test/**/*.test.ts'],
    environment: 'happy-dom',
  },
});

export default config;
