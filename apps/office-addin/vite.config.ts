// SPDX-FileCopyrightText: 2026 Knitli Inc.
//
// SPDX-License-Identifier: AGPL-3.0-only

import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import type { Plugin, UserConfig } from 'vite';
import { defaultClientConditions } from 'vite';
import { defineConfig } from 'vite-plus';
import { engine } from '../../tools/engine/vite.ts';

const certs = join(homedir(), '.office-addin-dev-certs');
const https = existsSync(join(certs, 'localhost.crt'))
  ? { cert: readFileSync(join(certs, 'localhost.crt')), key: readFileSync(join(certs, 'localhost.key')) }
  : undefined;

const devLog: Plugin = {
  name: 'kit-dev-log',
  apply: 'serve',
  configureServer(server) {
    server.middlewares.use('/__log', (req, res) => {
      let body = '';
      req.on('data', (c: Buffer) => (body += c.toString()));
      req.on('end', () => {
        appendFileSync(join(import.meta.dirname, '.dev.log'), `${new Date().toISOString()} ${body}\n`);
        res.end();
      });
    });
  },
};

const config: UserConfig = defineConfig({
  plugins: [devLog, engine()],
  resolve: { conditions: ['source', ...defaultClientConditions] },
  server: { port: 3000, strictPort: true, ...(https && { https }) },
  test: { environment: 'happy-dom', include: ['test/dom/*.test.ts'] },
  build: { rollupOptions: { input: 'taskpane.html' } },
});

export default config;
