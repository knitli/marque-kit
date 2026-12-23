// SPDX-FileCopyrightText: 2026 Knitli Inc.
//
// SPDX-License-Identifier: AGPL-3.0-only

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Plugin } from 'vite';

/** The two files of Marque's browser build a page loads. They come from the engine's repo and are never committed here. */
const FILES = { 'marque_wasm.js': 'text/javascript', 'marque_wasm_bg.wasm': 'application/wasm' };

/** Serve the browser build at `/engine/`, and put it in the build's output. With none, the page says so and goes on. */
export function engine(
  folder: string = process.env.MARQUE_ENGINE ?? join(import.meta.dirname, '../../engine'),
): Plugin {
  return {
    name: 'marque-engine',
    configureServer(server) {
      server.middlewares.use('/engine/', (req, res) => {
        const name = (req.url ?? '').replace(/^\/|\?.*$/g, '');
        const file = join(folder, name);
        if (!Object.hasOwn(FILES, name) || !existsSync(file)) {
          res.statusCode = 404;
          res.end();
          return;
        }
        res.setHeader('Content-Type', FILES[name as keyof typeof FILES]);
        res.setHeader('Cache-Control', 'no-cache');
        res.end(readFileSync(file));
      });
    },
    generateBundle() {
      for (const name of Object.keys(FILES)) {
        const file = join(folder, name);
        if (existsSync(file)) this.emitFile({ type: 'asset', fileName: `engine/${name}`, source: readFileSync(file) });
      }
    },
  };
}
