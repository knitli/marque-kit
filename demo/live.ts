// SPDX-FileCopyrightText: 2026 Knitli Inc.
//
// SPDX-License-Identifier: AGPL-3.0-only

// The kit on Marque's browser build: a plain-text document, one box a page, checked as it is typed.
// All documents and markings in this repo are fictional examples.
import { applyEdits } from '../packages/core/src/engine.ts';
import type { FindingView, HelpRequest, Subject } from '../packages/core/src/types.ts';
import { float, why } from '../packages/kit/src/help.ts';
import { mountReview } from '../packages/kit/src/review.ts';
import memo from '../fixtures/memo.txt?raw';
import { openEngine } from '../tools/engine/open.ts';

const CAB = 'Classified By: J. Doe, Analyst\nDerived From: Example Guide, dated 20200101\nDeclassify On: 20450101';
const page = (banner: string, ...paragraphs: string[]): string => [banner, ...paragraphs, banner].join('\n\n');
const SAMPLES: Record<string, string> = {
  'The memo': memo.trimEnd(),
  'A control no portion carries': page(
    'SECRET//ORCON/NOFORN',
    'Date: 4 May 2026',
    '(S//NF) The first paragraph.',
    '(C//NF) The second paragraph.',
    CAB,
  ),
  'Foreign information': page(
    'SECRET//TK//FGI GBR//NOFORN',
    'Date: 4 May 2026',
    '(//GBR S//TK) A partner report.',
    CAB,
  ),
  'A marking Marque can’t read': page(
    'SECRET//NOFORN',
    'Date: 4 May 2026',
    '(SX//NF) The first paragraph.',
    '(S//NF) The second paragraph.',
    CAB,
  ),
  'Two pages': `${page('SECRET//NOFORN', 'Date: 4 May 2026', '(S//NF) The first page.', CAB)}\f(C//NF) The second page has no banner.`,
};

const $ = <T extends HTMLElement>(id: string): T => document.querySelector<T>(`#${id}`)!;
const sheets = $('sheets');
const boxes = (): HTMLTextAreaElement[] => [...sheets.querySelectorAll('textarea')];
const text = (): string =>
  boxes()
    .map((b) => b.value)
    .join('\f');
const fit = (b: HTMLTextAreaElement): void => {
  b.style.height = 'auto';
  b.style.height = `${b.scrollHeight + 2}px`;
};
/** Show a text, one box a page. A box that is already there keeps its cursor. */
function show(next: string): void {
  const pages = next.split('\f');
  while (boxes().length > pages.length) sheets.lastElementChild?.remove();
  while (boxes().length < pages.length) {
    const label = document.createElement('label');
    const box = document.createElement('textarea');
    box.id = `page-${boxes().length + 1}`;
    box.spellcheck = false;
    label.htmlFor = box.id;
    label.textContent = `Page ${boxes().length + 1}`;
    box.addEventListener('input', () => {
      fit(box);
      clearTimeout(soon);
      soon = window.setTimeout(() => void live.check(), 400);
    });
    const sheet = document.createElement('div');
    sheet.append(label, box);
    sheets.append(sheet);
  }
  boxes().forEach((b, i) => {
    if (b.value !== pages[i]) b.value = pages[i]!;
    fit(b);
  });
}
let soon = 0;

/** Select a finding's marking in the document. Its place is in bytes, and a page break is one of them. */
function jump(f: Subject): void {
  const span = f.anchor?.span;
  if (!span) return;
  const before = new TextDecoder().decode(new TextEncoder().encode(text()).subarray(0, span[0]));
  const words = new TextDecoder().decode(new TextEncoder().encode(text()).subarray(...span));
  const box = boxes()[before.split('\f').length - 1];
  const at = before.length - (before.lastIndexOf('\f') + 1);
  box?.setSelectionRange(at, at + words.length);
  box?.scrollIntoView({ block: 'nearest' });
}

let close: (() => void) | null = null;
function help(req: HelpRequest): void {
  close?.();
  if (req.kind === 'why' && 'finding' in req && req.finding)
    close = float(why(req.finding as FindingView, live.pane.host, req.rung), req.anchor, {
      onClose: () => (close = null),
    });
}

const engine = await openEngine();
const missing = async (): Promise<string> => {
  throw new Error('This page was served without Marque’s browser build. See tools/engine/README.md.');
};
const live = mountReview(
  $('pane'),
  {
    calls: engine ?? { check: missing, proposals: missing },
    document: { chain_id: 'demo', source_id: 'document', contribution_id: 'body', viewer_id: 'author' },
    read: text,
    write(edits, reviewed) {
      const did = applyEdits(reviewed.text, edits);
      show(did.text);
      return did.written;
    },
  },
  {
    onHelp: help,
    onJump: jump,
    onReview(_, error) {
      if (error) console.error(error);
    },
  },
);

$('finalize').addEventListener('click', () => void live.finalize());
$('theme').addEventListener('change', ({ target }) => {
  const { value } = target as HTMLSelectElement;
  if (value) document.body.dataset.mqTheme = value;
  else delete document.body.dataset.mqTheme;
});
const sample = $<HTMLSelectElement>('sample');
sample.append(...Object.keys(SAMPLES).map((name) => new Option(name)));
sample.addEventListener('change', () => {
  // Another document: its history starts empty, so the page starts over.
  location.hash = String(sample.selectedIndex);
  location.reload();
});
sample.selectedIndex = Math.min(Number(location.hash.slice(1)) || 0, sample.length - 1);
show(SAMPLES[sample.value]!);
await live.check();
