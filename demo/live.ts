// SPDX-FileCopyrightText: 2026 Knitli Inc.
//
// SPDX-License-Identifier: AGPL-3.0-only

import { drawBanner, mountLive } from '../packages/kit/src/live.ts';
import { textBoxes } from '../packages/web/src/index.ts';
import memo from '../fixtures/memo.txt?raw';
import { openEngine } from '../tools/engine/open.ts';

const MEMO = memo.trimEnd();
const CAB = 'Classified By: J. Doe, Analyst\nDerived From: Example Guide, dated 20200101\nDeclassify On: 20450101';
const body = (...more: string[]): string => ['Date: 4 May 2026', MEMO, ...more, CAB].join('\n\n');
const marked = (banner: string, ...more: string[]): string =>
  [banner, 'Date: 4 May 2026', MEMO, ...more, CAB, banner].join('\n\n');
const SAMPLES: Record<string, string> = {
  'The memo': MEMO,
  'A typed banner with a control no portion carries': marked('SECRET//FGI AUS GBR//ORCON/NOFORN'),
  'Foreign information': body('7. (//GBR S//TK) British reporting adds detail.'),
  'A marking Marque can’t read': body('7. (SX//NF) A source is available for further questions.'),
  'A mistyped country': body('7. (S//REL TO USA, CAN, GBB) A partner asked for a copy of this summary.'),
  'Two pages': `${body()}\f7. (C//NF) This second page is lower than the first.`,
};

const $ = <T extends HTMLElement>(id: string): T => document.querySelector<T>(`#${id}`)!;
const sheets = $('sheets');
const boxes = (): HTMLTextAreaElement[] => [...sheets.querySelectorAll('textarea')];
const fit = (b: HTMLTextAreaElement): void => {
  b.style.height = 'auto';
  b.style.height = `${b.scrollHeight + 2}px`;
};
function show(next: string): void {
  const pages = next.split('\f');
  while (boxes().length > pages.length) sheets.lastElementChild?.remove();
  while (boxes().length < pages.length) {
    const box = document.createElement('textarea');
    box.id = `page-${boxes().length + 1}`;
    box.spellcheck = false;
    box.setAttribute('aria-label', `Page ${boxes().length + 1}`);
    box.addEventListener('input', () => fit(box));
    const sheet = document.createElement('div');
    sheet.className = 'sheet';
    const body = document.createElement('div');
    body.append(box);
    const edge = (): HTMLElement => {
      const line = document.createElement('div');
      line.dataset.edge = '';
      return line;
    };
    sheet.append(edge(), body, edge());
    sheets.append(sheet);
  }
  boxes().forEach((b, i) => {
    if (b.value !== pages[i]) b.value = pages[i]!;
    fit(b);
  });
}
const colors = $<HTMLInputElement>('colors');
await document.fonts.ready;
const engine = await openEngine();
const missing = async (): Promise<string> => {
  throw new Error('This page was served without Marque’s browser build. See tools/engine/README.md.');
};
const live = mountLive(
  {
    calls: engine ?? { check: missing, proposals: missing },
    document: { chain_id: 'demo', source_id: 'document', contribution_id: 'body', viewer_id: 'author' },
  },
  {
    surface: textBoxes(sheets, { boxes, resized: fit, spaces: true, colors: () => colors.checked }),
    banners(pages) {
      for (const page of pages)
        for (const line of sheets.children[page.page - 1]?.querySelectorAll<HTMLElement>('[data-edge]') ?? [])
          drawBanner(line, page);
    },
    onReview(_, error) {
      if (error) console.error(error);
    },
  },
);

const presenter = $<HTMLButtonElement>('pause');
presenter.addEventListener('click', () => {
  void live.pause(!live.paused);
  presenter.setAttribute('aria-pressed', String(live.paused));
  $('step').hidden = !live.paused;
});
colors.addEventListener('change', () => live.redraw());
$('step').addEventListener('click', () => void live.step());
$('finalize').addEventListener('click', () => void live.finalize());
$('theme').addEventListener('change', ({ target }) => {
  const { value } = target as HTMLSelectElement;
  if (value) document.body.dataset.mqTheme = value;
  else delete document.body.dataset.mqTheme;
});
const sample = $<HTMLSelectElement>('sample');
sample.append(...Object.keys(SAMPLES).map((name) => new Option(name)));
sample.addEventListener('change', () => {
  location.hash = String(sample.selectedIndex);
  location.reload();
});
sample.selectedIndex = Math.min(Number(location.hash.slice(1)) || 0, sample.length - 1);
show(SAMPLES[sample.value]!);
await live.check();
