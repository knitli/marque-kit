// SPDX-FileCopyrightText: 2026 Knitli Inc.
//
// SPDX-License-Identifier: AGPL-3.0-only

import { drawBanner, mountLive, type MountedLive, type PageBanner } from '../packages/kit/src/live.ts';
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

const BANNER = /^(?:TOP SECRET|SECRET|CONFIDENTIAL|UNCLASSIFIED|\/\/)/;

const $ = <T extends HTMLElement>(id: string): T => document.querySelector<T>(`#${id}`)!;
const sheets = $('sheets');
const boxes = (): HTMLTextAreaElement[] => [...sheets.querySelectorAll('textarea')];
const fit = (b: HTMLTextAreaElement): void => {
  const top = scrollY;
  b.style.height = 'auto';
  b.style.height = `${b.scrollHeight + 2}px`;
  if (scrollY !== top) scrollTo({ top, behavior: 'instant' });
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
      line.hidden = BANNER.test(pages[boxes().length] ?? '');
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
const sample = $<HTMLSelectElement>('sample');
const said = $('said');
sample.append(...Object.keys(SAMPLES).map((name) => new Option(name)));
sample.selectedIndex = Math.min(Number(location.hash.slice(1)) || 0, sample.length - 1);
const [engine] = await Promise.all([openEngine(), document.fonts.ready]);
show(SAMPLES[sample.value]!);
document.body.classList.remove('loading');
addEventListener('resize', () => {
  boxes().forEach(fit);
  requestAnimationFrame(() => requestAnimationFrame(keepStrips));
});

const missing = async (): Promise<string> => {
  throw new Error('This page was served without Marque’s browser build. See tools/engine/README.md.');
};
function sayBanners(pages: readonly PageBanner[]): void {
  const text = pages
    .filter((p) => p.marking && !p.typed)
    .map((p) => `${pages.length > 1 ? `Page ${p.page} banner` : 'Banner'}: ${p.marking!.text}.`)
    .join(' ');
  if (said.textContent !== text) said.textContent = text;
}
const shown = new Map<Element, PageBanner>();
const written = new WeakSet<Element>();
let finalizing = false;
function keepStrips(): void {
  for (const [sheet, { typed, marking }] of shown) {
    const box = sheet.querySelector('textarea')!;
    const body = box.parentElement!;
    const [top, bottom] = sheet.querySelectorAll<HTMLElement>('[data-edge]');
    const bands = [...body.querySelectorAll<HTMLElement>('.mq-band')];
    const row = parseFloat(getComputedStyle(box).lineHeight);
    if (!finalizing && !BANNER.test(box.value)) written.delete(sheet);
    const { value, selectionStart: from, selectionEnd: to } = box;
    const cursor = document.activeElement === box && from === to ? from : null;
    const hides = (edge: HTMLElement, band: HTMLElement | undefined, line: string, gap: string, at: number): number => {
      const same = typed && written.has(sheet) && !!band && line === marking?.text;
      const inside = cursor !== null && at <= cursor && cursor <= at + line.length;
      const asks = band?.querySelector('[class*="mq-line-"]:not(.mq-line-changed)');
      const kept = same && !inside && !asks;
      edge.hidden = typed && !kept;
      if (kept) edge.setAttribute('aria-hidden', 'true');
      else edge.removeAttribute('aria-hidden');
      return kept ? (Number(band.style.getPropertyValue('--mq-band-rows')) + gap.length - 1) * row : 0;
    };
    const [, first = '', after = ''] = /^([^\n]*)(\n+)/.exec(value) ?? [];
    const [, before = '', last = ''] = /(\n+)([^\n]*)$/.exec(value) ?? [];
    const up = hides(top!, bands[0], first, after, 0);
    const down = hides(bottom!, bands.at(-1), last, before, value.length - last.length);
    sheet.classList.toggle('kept', up + down > 0);
    fit(box);
    const short = up + down > 0 ? Math.max(0, 322 - (box.offsetHeight - up - down)) : 0;
    body.style.margin = `${-up}px 0 ${short - down}px`;
    body.style.clipPath = up + down > 0 ? `inset(${up}px 0 ${down}px)` : '';
  }
}
document.addEventListener('selectionchange', keepStrips);
sheets.addEventListener('focusin', keepStrips);
sheets.addEventListener('focusout', () => requestAnimationFrame(keepStrips));
sheets.addEventListener('click', ({ target }) => {
  const sheet = (target as Element).closest('.sheet.kept');
  const box = sheet?.querySelector('textarea');
  if (!sheet || !box || target === box) return;
  const at = sheet.firstElementChild!.contains(target as Node) ? 0 : box.value.length;
  box.focus();
  box.setSelectionRange(at, at);
});
const open = (paused: boolean): MountedLive =>
  mountLive(
    {
      calls: engine ?? { check: missing, proposals: missing },
      document: { chain_id: 'demo', source_id: 'document', contribution_id: 'body', viewer_id: 'author' },
    },
    {
      paused,
      surface: textBoxes(sheets, { boxes, resized: fit, spaces: true, banners: true }),
      banners(pages) {
        shown.clear();
        for (const page of pages) {
          const sheet = sheets.children[page.page - 1];
          if (sheet) shown.set(sheet, page);
          for (const line of sheet?.querySelectorAll<HTMLElement>('[data-edge]') ?? []) drawBanner(line, page);
        }
        keepStrips();
        sayBanners(pages);
      },
      onReview(_, error) {
        if (error) console.error(error);
      },
    },
  );
let live = open(false);

const presenter = $<HTMLButtonElement>('pause');
presenter.addEventListener('click', () => {
  void live.pause(!live.paused);
  presenter.setAttribute('aria-pressed', String(live.paused));
  $('step').hidden = !live.paused;
});
$('step').addEventListener('click', async () => {
  if (!(await live.step())) said.textContent = 'Marque has no more corrections to make.';
});
$('next').addEventListener('click', () => live.next());
$('finalize').addEventListener('click', async () => {
  finalizing = true;
  for (const [sheet, { typed, marking }] of shown) if (marking && !typed) written.add(sheet);
  try {
    await live.finalize();
  } finally {
    finalizing = false;
    keepStrips();
  }
});
const theme = $<HTMLSelectElement>('theme');
const paint = (): void => {
  const { value } = theme;
  if (value) document.body.dataset.mqTheme = value;
  else delete document.body.dataset.mqTheme;
};
theme.addEventListener('change', paint);
paint();
sample.addEventListener('change', () => {
  const { paused } = live;
  live.destroy();
  history.replaceState(null, '', `#${sample.selectedIndex}`);
  sheets.replaceChildren();
  show(SAMPLES[sample.value]!);
  live = open(paused);
  void live.check();
});
await live.check();
