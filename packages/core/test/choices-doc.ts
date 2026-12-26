// SPDX-FileCopyrightText: 2026 Knitli Inc.
//
// SPDX-License-Identifier: AGPL-3.0-only

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Doc, FindingView } from '../src/types.ts';

export const CHOICES_ID = 'f-p3-ownership';

export const choicesFinding = (): FindingView =>
  JSON.parse(readFileSync(join(import.meta.dirname, 'choices-finding.json'), 'utf8')) as FindingView;

export const withChoices = (doc: Doc): Doc => ({
  ...doc,
  document: { ...doc.document, blocking: [CHOICES_ID, ...doc.document.blocking] },
  findings: doc.findings.map((x) => (x.id === CHOICES_ID ? choicesFinding() : x)),
});
