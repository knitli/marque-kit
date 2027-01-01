// SPDX-FileCopyrightText: 2026 Knitli Inc.
//
// SPDX-License-Identifier: AGPL-3.0-only

import type { Rejected, ThemeReport } from '@knitli/marque-kit-core/types';

export type RGBA = [number, number, number, number];

export const PAIRS: readonly (readonly [fg: string, bg: string, floor: number])[] = [
  ['text', 'surface', 4.5],
  ['text-muted', 'surface', 4.5],
  ['surface', 'text', 4.5],
  ['act-ink', 'surface', 4.5],
  ['act-on', 'act', 4.5],
  ['act-on', 'act-hover', 4.5],
  ['act-ink', 'act-tint', 4.5],
  ['text', 'act-tint', 4.5],
  ['text-muted', 'act-tint', 4.5],
  ['attn-on', 'attn', 4.5],
  ['attn-ink', 'surface', 4.5],
  ['attn-ink', 'attn-tint', 4.5],
  ['text', 'attn-tint', 4.5],
  ['error-ink', 'surface', 4.5],
  ['focus', 'surface', 3.0],
  ['focus', 'ground', 3.0],
  ['attn-ink', 'ground', 4.5],
  ['text', 'ground', 4.5],
  ['text-muted', 'ground', 4.5],
  ['act-ink', 'ground', 4.5],
  ['text', 'surface-sunken', 4.5],
  ['text-muted', 'surface-sunken', 4.5],
  ['act-ink', 'surface-sunken', 4.5],
  ['rule-strong', 'surface', 3.0],
  ['rule-strong', 'ground', 3.0],
  ['rule-strong', 'surface-sunken', 3.0],
  ['focus', 'surface-sunken', 3.0],
  ['focus', 'act-tint', 3.0],
  ['focus', 'attn-tint', 3.0],
  ['act-ink', 'attn-tint', 4.5],
  ['draft-ink', 'draft-tint', 3.0],
  ['text', 'attn-fill', 4.5],
  ['text', 'draft-tint', 4.5],
  ['done-ink', 'surface', 4.5],
  ['done-ink', 'ground', 4.5],
  ['done-ink', 'done-tint', 4.5],
  ['ink-u', 'surface', 4.5],
  ['ink-u', 'ground', 4.5],
  ['ink-r', 'surface', 4.5],
  ['ink-r', 'ground', 4.5],
  ['ink-c', 'surface', 4.5],
  ['ink-c', 'ground', 4.5],
  ['ink-s', 'surface', 4.5],
  ['ink-s', 'ground', 4.5],
  ['ink-ts', 'surface', 4.5],
  ['ink-ts', 'ground', 4.5],
  ['ink-owner', 'surface', 4.5],
  ['ink-owner', 'ground', 4.5],
  ['draft-ink', 'surface', 4.5],
  ['draft-ink', 'ground', 4.5],
  ['level-light', 'level-u', 4.5],
  ['level-light', 'level-r', 4.5],
  ['level-light', 'level-c', 4.5],
  ['level-light', 'level-s', 4.5],
  ['level-dark', 'level-ts', 4.5],
  ['level-dark', 'level-ts-sci', 4.5],
];
export const SIZES: readonly (readonly [token: string, floor: number])[] = [
  ['size-xs', 12],
  ['size-sm', 13],
  ['size-md', 13],
];
const TOKENS = [...new Set([...PAIRS.flatMap(([f, b]) => [f, b]), ...SIZES.map(([t]) => t), 'font-mark'])];
export const FLOOR = 240;

function srgb(css: string): RGBA {
  if (/^rgba?\(/.test(css)) return rgba(css);
  const c = document.createElement('canvas');
  c.width = c.height = 1;
  const ctx = c.getContext('2d', { colorSpace: 'srgb' });
  if (!ctx) return rgba(css);
  ctx.fillStyle = css;
  ctx.fillRect(0, 0, 1, 1);
  const [r = 0, g = 0, b = 0, a = 0] = ctx.getImageData(0, 0, 1, 1).data;
  return [r, g, b, a / 255];
}
export const rgba = (s: string): RGBA => {
  const [r = NaN, g = NaN, b = NaN, a = 1] = (s.match(/[\d.]+/g) || []).map(Number);
  return [r, g, b, a];
};
export const over = ([r, g, b, a]: RGBA, [R, G, B]: Readonly<RGBA> | readonly [number, number, number]): RGBA => [
  r * a + R * (1 - a),
  g * a + G * (1 - a),
  b * a + B * (1 - a),
  1,
];
const lum = (c: RGBA): number => {
  const [r = 0, g = 0, b = 0] = c.slice(0, 3).map((v) => {
    v /= 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
export const ratio = (a: RGBA, b: RGBA): number => {
  const [x, y] = [lum(a), lum(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
};

const norm = (sel: string): string => sel.replace(/[\s"']/g, '');
const THEMES = new Set(['.mq,[data-mq-theme=light]', '[data-mq-theme=dark]', '[data-mq-theme=auto]'].map(norm));
const applies = (n: Element, sel: string): boolean => {
  try {
    return n.matches(sel);
  } catch {
    return false;
  }
};
const same = (a: string, b: string): boolean => a.replace(/\s+/g, '') === b.replace(/\s+/g, '');

function shipped(root: Element): Record<string, string> {
  const blocks: CSSStyleRule[] = [],
    first = new Set<string>();
  const walk = (rules: CSSRuleList, at = ''): void => {
    for (const r of rules) {
      if (r instanceof CSSStyleRule) {
        const key = `${at}|${norm(r.selectorText)}`;
        if (THEMES.has(norm(r.selectorText)) && !first.has(key)) {
          first.add(key);
          blocks.push(r);
        }
      } else if (
        r instanceof CSSGroupingRule &&
        (!(r instanceof CSSMediaRule) || matchMedia(r.media.mediaText).matches)
      )
        walk(r.cssRules, `${at}@${r instanceof CSSMediaRule ? r.media.mediaText : ''}`);
    }
  };
  for (const sheet of document.styleSheets) {
    try {
      walk(sheet.cssRules);
    } catch {}
  }
  const out: Record<string, string> = {};
  for (let n: Element | null = root; n; n = n.parentElement) {
    const own = Object.fromEntries(
      blocks
        .filter((r) => applies(n, r.selectorText))
        .flatMap((r) =>
          [...r.style].filter((p) => p.startsWith('--mq-')).map((p) => [p, r.style.getPropertyValue(p).trim()]),
        ),
    );
    for (const [p, v] of Object.entries(own)) if (!(p in out)) out[p] = v;
  }
  return out;
}

function room(root: HTMLElement): number {
  const [v, pr] = [root.style.getPropertyValue('min-width'), root.style.getPropertyPriority('min-width')];
  root.style.setProperty('min-width', '0px', 'important');
  const w = Math.min(root.clientWidth, (root.parentElement || root).clientWidth);
  if (v) root.style.setProperty('min-width', v, pr);
  else root.style.removeProperty('min-width');
  return w;
}

function backdrop(root: Element): RGBA {
  const layers: RGBA[] = [];
  for (let n = root.parentElement; n; n = n.parentElement) layers.push(srgb(getComputedStyle(n).backgroundColor));
  return layers.reduceRight<RGBA>((under, c) => over(c, under), [255, 255, 255, 1]);
}

const PRINT = norm('.mq, [data-mq-theme]');
function printPalette(): Record<string, string> {
  let block: CSSStyleRule | null = null;
  const walk = (rules: CSSRuleList, inPrint: boolean): void => {
    for (const r of rules) {
      if (block) return;
      if (r instanceof CSSStyleRule) {
        if (inPrint && norm(r.selectorText) === PRINT) block = r;
      } else if (r instanceof CSSGroupingRule)
        walk(r.cssRules, inPrint || /\bprint\b/.test(r instanceof CSSMediaRule ? r.media.mediaText : ''));
    }
  };
  for (const sheet of document.styleSheets) {
    try {
      walk(sheet.cssRules, false);
    } catch {}
  }
  const b = block as CSSStyleRule | null;
  return Object.fromEntries(
    b ? [...b.style].filter((p) => p.startsWith('--mq-')).map((p) => [p, b.style.getPropertyValue(p).trim()]) : [],
  );
}

interface Pin {
  t: string;
  ship: string;
  put?: string;
  value: string;
  priority: string;
}
const pinned = new WeakMap<HTMLElement, Pin[]>();

export function release(root: HTMLElement): void {
  for (const { t, ship, put = ship, value, priority } of pinned.get(root) || []) {
    const now = root.style.getPropertyValue(t);
    if (!same(now, put)) continue;
    if (value) root.style.setProperty(t, value, priority);
    else root.style.removeProperty(t);
  }
  pinned.delete(root);
}

export function check(root: HTMLElement | null | undefined): ThemeReport | null {
  if (!root?.isConnected) return null;
  release(root);
  pinned.set(root, []);
  const probe = document.createElement('span');
  probe.hidden = true;
  root.append(probe);
  const read = (t: string): RGBA => {
    probe.style.color = `var(--mq-${t})`;
    return srgb(getComputedStyle(probe).color);
  };
  const px = (t: string): number => {
    probe.style.fontSize = `var(--mq-${t})`;
    return parseFloat(getComputedStyle(probe).fontSize);
  };
  const ship = shipped(root),
    cs = getComputedStyle(root);
  const host = (t: string): boolean => {
    const v = ship[`--mq-${t}`];
    return !!v && !same(cs.getPropertyValue(`--mq-${t}`), v);
  };
  const rejected: Rejected[] = [];
  const fall = (t: string, measured: number, floor: number): boolean => {
    const token = `--mq-${t}`;
    let fallback = host(t);
    if (fallback) {
      pinned.get(root)?.push({
        t: token,
        ship: ship[token] ?? '',
        value: root.style.getPropertyValue(token),
        priority: root.style.getPropertyPriority(token),
      });
      root.style.setProperty(token, ship[token] ?? '', 'important');
      fallback = !host(t);
    }
    if (!rejected.some((r) => r.token === token))
      rejected.push({ token, measured: Math.round(measured * 100) / 100, floor, fallback });
    return fallback;
  };
  const forced = matchMedia('(forced-colors: active)').matches;
  const base = (under: RGBA = backdrop(root)) => {
    const page = over(read('ground'), under);
    return { under, page, surface: over(read('surface'), page) };
  };
  let lay = base();
  for (let pass = 0, moved = !forced; moved && pass < PAIRS.length; pass++) {
    moved = false;
    for (const [fg, bg, floor] of PAIRS) {
      const { page, surface } = lay;
      const back = bg === 'ground' ? page : bg === 'surface' ? surface : over(read(bg), surface);
      const m = ratio(over(read(fg), back), back);
      if (m >= floor) continue;
      const own = [fg, bg].filter(host);
      let fell = false;
      for (const t of own.length ? own : [fg]) if (fall(t, m, floor)) fell = true;
      if (!fell) continue;
      moved = true;
      lay = base(lay.under);
    }
  }
  for (const [t, floor] of SIZES) {
    const m = px(t);
    if (m < floor) fall(t, m, floor);
  }
  probe.className = 'mq-mark';
  const ctx = document.createElement('canvas').getContext('2d');
  if (ctx) {
    ctx.font = `16px ${getComputedStyle(probe).fontFamily}`;
    const m = ctx.measureText('iiiiii').width / ctx.measureText('MMMMMM').width;
    if (Math.abs(1 - m) > 0.02) fall('font-mark', m, 1);
  }
  probe.remove();
  for (const r of rejected)
    console.warn(
      `Marque theme: ${r.token} measured ${r.measured}, floor ${r.floor}; ${r.fallback ? 'shipped value used' : 'no shipped value could be read to fall back to'}`,
    );
  const width = room(root);
  const narrow = width < FLOOR;
  if (narrow)
    console.warn(
      `Marque theme: the pane is ${width}px wide, under ${FLOOR}px; cards can't be laid out, so only rows are shown`,
    );
  return { checked: (forced ? 0 : PAIRS.length) + SIZES.length + 2, rejected, width, narrow };
}

export function watch(root: HTMLElement, onTheme: (report: ThemeReport | null) => void): () => void {
  let done = root.isConnected;
  const chain = (): HTMLElement[] => {
    const ns: HTMLElement[] = [];
    for (let n: HTMLElement | null = root; n; n = n.parentElement) ns.push(n);
    return ns;
  };
  const sig = () =>
    chain()
      .map((n) => `${n.className}|${n.style.cssText}`)
      .join('\n');
  let last = sig();
  const values = () => {
    const cs = getComputedStyle(root);
    return TOKENS.map((t) => cs.getPropertyValue(`--mq-${t}`).trim()).join('|');
  };
  let seen = root.isConnected ? values() : '';
  const run = () => {
    onTheme(check(root));
    last = sig();
    seen = values();
  };
  let parent = root.parentElement;
  const LINKED = ['href', 'media', 'rel', 'disabled'];
  const links = new Set<Node>();
  const sheet = (n: Node): boolean =>
    n.nodeName === 'STYLE' || (n instanceof HTMLLinkElement && /\bstylesheet\b/i.test(n.rel));
  const mo = new MutationObserver((ms) => {
    if (!root.isConnected) return;
    const moved =
      root.parentElement !== parent || ms.some((m) => [...m.addedNodes].some((n) => n === root || n.contains(root)));
    if (moved) {
      narrow = under();
      if (ro) {
        ro.disconnect();
        ro.observe(root);
        if (root.parentElement) ro.observe(root.parentElement);
      }
    }
    parent = root.parentElement;
    const themed = ms.some((m) => m.type === 'attributes' && m.attributeName === 'data-mq-theme');
    for (const m of ms)
      for (const n of m.addedNodes)
        if (n.nodeName === 'LINK') {
          links.add(n);
          n.addEventListener('load', loaded, { once: true });
        }
    for (const m of ms)
      if (m.type === 'attributes' && m.target.nodeName === 'LINK' && LINKED.includes(m.attributeName ?? '')) {
        links.add(m.target);
        m.target.addEventListener('load', loaded, { once: true });
      }
    const styled = ms.some(
      (m) =>
        (m.type === 'attributes' && m.target.nodeName === 'LINK' && LINKED.includes(m.attributeName ?? '')) ||
        (m.type === 'childList' &&
          ([...m.addedNodes, ...m.removedNodes].some(sheet) || m.target.nodeName === 'STYLE')) ||
        (m.type === 'characterData' && m.target.parentNode?.nodeName === 'STYLE'),
    );
    if (themed || styled || moved || !done || sig() !== last) {
      done = true;
      run();
    }
  });
  const mqs = ['(prefers-color-scheme: dark)', '(forced-colors: active)'].map((q) => matchMedia(q));
  mo.observe(document.documentElement, {
    attributes: true,
    subtree: true,
    attributeFilter: ['data-mq-theme', 'class', 'style', ...LINKED],
    childList: true,
    characterData: true,
  });
  mqs.forEach((q) => q.addEventListener('change', run));
  const printing = () => {
    const pal = printPalette();
    for (const p of pinned.get(root) || []) root.style.setProperty(p.t, (p.put = pal[p.t] ?? p.ship), 'important');
    last = sig();
  };
  const printed = () => {
    for (const p of pinned.get(root) || []) root.style.setProperty(p.t, (p.put = p.ship), 'important');
    run();
  };
  addEventListener('beforeprint', printing);
  addEventListener('afterprint', printed);
  const fonts = document.fonts,
    loaded = () => {
      if (root.isConnected) run();
    };
  let live = true;
  if (fonts) {
    fonts.addEventListener('loadingdone', loaded);
    void fonts.ready.then(() => {
      if (live) loaded();
    });
  }
  const under = () => room(root) < FLOOR;
  let narrow = under();
  const resized = () => {
    if (!root.isConnected) return;
    if (under() === narrow && values() === seen) return;
    narrow = under();
    run();
  };
  const ro = typeof ResizeObserver !== 'undefined' && new ResizeObserver(resized);
  if (ro) {
    ro.observe(root);
    if (root.parentElement) ro.observe(root.parentElement);
  }
  addEventListener('resize', resized);
  return () => {
    mo.disconnect();
    mqs.forEach((q) => q.removeEventListener('change', run));
    if (ro) ro.disconnect();
    removeEventListener('beforeprint', printing);
    removeEventListener('afterprint', printed);
    removeEventListener('resize', resized);
    live = false;
    if (fonts) fonts.removeEventListener('loadingdone', loaded);
    for (const n of links) n.removeEventListener('load', loaded);
    links.clear();
  };
}
