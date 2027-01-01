// SPDX-FileCopyrightText: 2026 Knitli Inc.
//
// SPDX-License-Identifier: AGPL-3.0-only

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PAIRS, rgba, over, ratio, type RGBA } from '../src/theme.ts';

const hex = (h: string): RGBA => {
  const [r = 0, g = 0, b = 0] = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  return [r, g, b, 1];
};
const parse = (v: string | undefined): RGBA => (v?.startsWith('#') ? hex(v) : rgba(v ?? ''));

assert.equal(Math.round(ratio(hex('#ffffff'), hex('#000000'))), 21);
assert.equal(Math.round(ratio(hex('#ffffff'), hex('#ffe066')) * 100) / 100, 1.3);

const css = readFileSync(new URL('../src/theme.css', import.meta.url), 'utf8');
const norm = (sel: string): string => sel.replace(/[\s"']/g, '');
const block = (sel: string): Record<string, string> => {
  const rule = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].find(
    ([, s = '']) => norm(s.replace(/\/\*[\s\S]*?\*\//g, '')) === norm(sel),
  );
  const body = rule?.[2] ?? '';
  return Object.fromEntries(
    [...body.matchAll(/--mq-([a-z-]+):\s*([^;]+);/g)].map(([, k = '', v = '']) => [k, v.trim()]),
  );
};
const light = block('.mq, [data-mq-theme="light"]');
for (const [name, t] of [
  ['light', light],
  ['dark', { ...light, ...block('[data-mq-theme="dark"]') }],
] as const) {
  for (const [fg, bg, floor] of PAIRS) {
    const surface = over(parse(t.surface), [255, 255, 255]);
    const back = bg === 'ground' ? over(parse(t.ground), [255, 255, 255]) : over(parse(t[bg]), surface);
    const m = ratio(over(parse(t[fg]), back), back);
    assert.ok(m >= floor, `${name} ${fg} / ${bg} measured ${m.toFixed(2)}, floor ${floor}`);
  }
}
{
  const sheets = ['theme.css', 'kit.css']
    .map((f) => readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8'))
    .join('\n')
    .replace(/\/\*[\s\S]*?\*\//g, '');
  const colors = new Set(
    Object.entries(light)
      .filter(([, v]) => /^(#|rgba?\()/.test(v))
      .map(([k]) => k),
  );
  const rules = [...sheets.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(([, sel = '', body = '']) => ({
    sel: sel.trim(),
    decl: [...body.matchAll(/([a-z-]+)\s*:\s*([^;]+)/g)],
  }));
  const tok = (v: string): string[] =>
    [...v.matchAll(/var\(--mq-([a-z-]+)\)/g)].map((m) => m[1] ?? '').filter((t) => colors.has(t));
  const of = (r: (typeof rules)[number], re: RegExp): string[] =>
    r.decl.filter(([, p = '']) => re.test(p)).flatMap(([, , v = '']) => tok(v));
  const uses = rules.map((r) => ({
    sel: r.sel,
    fg: of(r, /^color$/),
    bg: of(r, /^background(-color)?$/),
    line: of(r, /^(border|outline)/),
  }));
  const measured = (f: string, b: string): boolean => PAIRS.some(([x, y]) => x === f && y === b);

  const INKS = ['done-ink', 'draft-ink', 'ink-u', 'ink-r', 'ink-c', 'ink-s', 'ink-ts', 'ink-owner'];
  const TEXT = ['text', 'text-muted', 'act-ink', 'attn-ink', 'error-ink'];
  const LABELS: Record<string, string> = {
    'level-light': 'on a banner line in the color of its level',
    'level-dark': 'on a banner line in the color of its level',
    'act-on': 'on act',
    'attn-on': 'on attn',
    'error-on': 'on error',
    surface: 'the tooltip, on text',
  };
  const AREAS = ['ground', 'surface', 'surface-sunken', 'act-tint', 'attn-tint'];
  const NOT_AREAS: Record<string, string> = {
    'attn-fill': 'behind a marking that needs its writer; the letters are text, measured as text/attn-fill',
    'done-tint': 'behind the part of a marking that changed; its letters and line are done-ink, measured',
    'level-u': 'a banner line; its letters are level-light, measured',
    'level-r': 'a banner line; its letters are level-light, measured',
    'level-c': 'a banner line; its letters are level-light, measured',
    'level-s': 'a banner line; its letters are level-light, measured',
    'level-ts': 'a banner line; its letters are level-dark, measured',
    'level-ts-sci': 'a banner line; its letters are level-dark, measured',
    'act-hover': 'the action button hovered; its label is act-on, measured as act-on/act-hover',
    'act-ink': 'the arrow drawn in a derivation step, not a surface',
    rule: 'the status strip separator, a hairline',
    'draft-tint':
      'behind a marking still being typed, under the host’s own letters; its line is measured as draft-ink/draft-tint',
  };
  const LINES = ['rule-strong', 'focus'];
  const EDGES: Record<string, string> = {
    act: 'a filled button or stamp edge',
    'act-hover': 'the hovered action button edge',
    attn: 'a filled stamp or button edge',
    rule: 'hairlines between rows: decorative',
  };
  const EXCUSED: Record<string, string> = {
    'error-ink/ground': 'errors are drawn in fields and notices, on the surface',
    'error-ink/surface-sunken': 'no error is drawn in a well or an open row',
    'error-ink/act-tint': 'no error is drawn on a hovered or chosen option',
    'error-ink/attn-tint': 'no error is drawn on a highlight',
    'attn-ink/surface-sunken': 'gold text is the brand and gate numbers, on the ground and the surface',
    'attn-ink/act-tint': 'no gold text is drawn on a hovered row or option',
    'text-muted/attn-tint': 'highlights are on body text and readings, never on muted text',
    'rule-strong/act-tint':
      'a hovered option or button has the tint inside its border; the surface outside is the neighbor measured',
    'rule-strong/attn-tint': 'nothing with a strong border sits on a highlight',
  };

  for (const u of uses) {
    for (const f of u.fg)
      assert.ok(
        TEXT.includes(f) || INKS.includes(f) || f in LABELS,
        `${u.sel}: text color --mq-${f} is new; add it to TEXT, INKS or LABELS`,
      );
    for (const f of u.fg)
      if (f in LABELS)
        assert.ok(u.bg.length, `${u.sel}: --mq-${f} is a label (${LABELS[f]}) with no fill of its own here`);
    for (const b of u.bg)
      if (!u.fg.length)
        assert.ok(
          AREAS.includes(b) || b in NOT_AREAS,
          `${u.sel}: background --mq-${b} is new; add it to AREAS or NOT_AREAS`,
        );
    for (const l of u.line)
      assert.ok(
        LINES.includes(l) || TEXT.includes(l) || INKS.includes(l) || l in EDGES,
        `${u.sel}: line --mq-${l} is new; add it to LINES or EDGES`,
      );
    for (const f of u.fg)
      for (const b of u.bg) assert.ok(measured(f, b), `${u.sel}: --mq-${f} on --mq-${b} is painted but not measured`);
  }
  for (const ink of INKS)
    for (const b of ['surface', 'ground'])
      assert.ok(measured(ink, b), `--mq-${ink} is written on the page but isn't measured on --mq-${b}`);
  for (const b of AREAS) {
    for (const f of TEXT)
      assert.ok(measured(f, b) || EXCUSED[`${f}/${b}`], `--mq-${f} can sit on --mq-${b} but isn't measured or excused`);
    for (const l of LINES)
      assert.ok(measured(l, b) || EXCUSED[`${l}/${b}`], `--mq-${l} can sit on --mq-${b} but isn't measured or excused`);
  }
  for (const k of Object.keys(EXCUSED))
    assert.ok(!measured(...(k.split('/') as [string, string])), `${k} is measured now; drop its excuse`);
}

console.log('theme: ok');
