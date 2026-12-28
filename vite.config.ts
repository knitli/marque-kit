// SPDX-FileCopyrightText: 2026 Knitli Inc.
//
// SPDX-License-Identifier: AGPL-3.0-only

import type { UserConfig } from 'vite';
import { defaultClientConditions } from 'vite';
import { defineConfig } from 'vite-plus';
import { engine } from './tools/engine/vite.ts';

const config: UserConfig = defineConfig({
  plugins: [engine()],
  resolve: { conditions: ['source', ...defaultClientConditions] },
  test: { projects: ['packages/kit', 'packages/web', 'apps/office-addin'] },
  fmt: {
    ignorePatterns: [
      '**/dist/**',
      'pnpm-lock.yaml',
      'fixtures/memo.vocab.json',
      'fixtures/memo.manual.json',
      '**/*.md',
    ],
    singleQuote: true,
    printWidth: 120,
  },
  lint: {
    ignorePatterns: ['**/dist/**'],
    options: { typeAware: true, typeCheck: true },
    overrides: [
      {
        files: ['packages/core/**'],
        rules: {
          'no-restricted-globals': [
            'error',
            'document',
            'window',
            'navigator',
            'getComputedStyle',
            'customElements',
            'ResizeObserver',
            'MutationObserver',
          ],
        },
      },
    ],
  },
});

export default config;
