// SPDX-FileCopyrightText: 2026 Knitli Inc.
//
// SPDX-License-Identifier: AGPL-3.0-only

// The kit on Marque's browser build: a plain-text document, one box a page, checked as it is typed.
// All documents and markings in this repo are fictional examples.
import { applyEdits } from '../packages/core/src/engine.ts';
import type { Subject } from '../packages/core/src/types.ts';
import { mountReview } from '../packages/kit/src/review.ts';
import memo from '../fixtures/memo.txt?raw';
import { openEngine } from '../tools/engine/open.ts';

// Every sample is the memo. One that needs another case adds to it.
const MEMO = memo.trimEnd();
const CAB = 'Classified By: J. Doe, Analyst\nDerived From: Example Guide, dated 20200101\nDeclassify On: 20450101';
const marked = (banner: string, ...more: string[]): string =>
  [banner, 'Date: 4 May 2026', MEMO, ...more, CAB, banner].join('\n\n');
const SAMPLES: Record<string, string> = {
  'The memo': MEMO,
  'A control no portion carries': marked('SECRET//FGI AUS GBR//ORCON/NOFORN'),
  'Foreign information': marked('SECRET//TK//FGI AUS GBR//NOFORN', '7. (//GBR S//TK) British reporting adds detail.'),
  'A marking Marque can’t read': marked(
    'SECRET//FGI AUS GBR//NOFORN',
    '7. (SX//NF) A source is available for further questions.',
  ),
  'A mistyped country': marked(
    'SECRET//FGI AUS GBR//NOFORN',
    '7. (S//REL TO USA, CAN, GBB) A partner asked for a copy of this summary.',
  ),
  'Two pages': `${marked('SECRET//FGI AUS GBR//NOFORN')}\f7. (C//NF) This second page has no banner.`,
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
