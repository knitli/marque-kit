// SPDX-FileCopyrightText: 2026 Knitli Inc.
//
// SPDX-License-Identifier: AGPL-3.0-only

import type { Layer, Marking, MarkingInput, MarkingLike, Mask, Token, Vocab } from './types.ts';

export interface MarkOptions {
  form?: 'full' | 'folded' | 'summary' | 'diff';
  state?: string | undefined;
  size?: 'xs' | 'sm' | 'lg';
  stacked?: boolean;
  fold?: number;
  differs?: number[];
  foldLabel?: string;
  help?: string[];
  vocab?: SpokenVocab;
}
export type SpokenVocab = Vocab | Record<string, string>;

const MULTI = [
  'JOINT TOP SECRET',
  'COSMIC TOP SECRET',
  'TOP SECRET',
  'NATO SECRET',
  'NATO CONFIDENTIAL',
  'NATO RESTRICTED',
  'NATO UNCLASSIFIED',
  'REL TO',
  'DISPLAY ONLY',
  'DEA SENSITIVE',
  'LES NOFORN',
  'SBU NOFORN',
  'DOD UCNI',
  'DOE UCNI',
  'FORMERLY RESTRICTED DATA',
  'RESTRICTED DATA',
  'TRANSCLASSIFIED FOREIGN NUCLEAR INFORMATION',
  'DOD UNCLASSIFIED CONTROLLED NUCLEAR INFORMATION',
  'DOE UNCLASSIFIED CONTROLLED NUCLEAR INFORMATION',
];
const GLUE = '\u0001';

const protect = (s: string): string => MULTI.reduce((t, m) => t.split(m).join(m.replace(/ /g, GLUE)), s);
const unprotect = (s: string): string => s.split(GLUE).join(' ');

export function layers(text: string): string[] {
  const idx: number[] = [];
  for (let m = /\/\//g, r; (r = m.exec(text));) idx.push(r.index);
  if (idx.length === 0) return [text];
  const first = text.slice(0, idx[0]);
  const segs = idx.map((p, k) => text.slice(p, k + 1 < idx.length ? idx[k + 1] : text.length));
  if (first.trim() === '' || first.trim() === '(') segs[0] = first + segs[0];
  else segs.unshift(first);
  return segs;
}

export function tokens(layer: string): string[] {
  const L = protect(layer);
  const out: string[] = [];
  let buf = '';
  for (let i = 0; i < L.length;) {
    if (L.startsWith('//', i)) {
      buf += '//';
      i += 2;
      continue;
    }
    const c = L[i];
    if (c === '/') {
      if (buf) out.push(buf);
      buf = '/';
      i += 1;
      continue;
    }
    if (L.startsWith(', ', i)) {
      buf += ', ';
      out.push(buf);
      buf = '';
      i += 2;
      continue;
    }
    if (c === ' ') {
      buf += ' ';
      out.push(buf);
      buf = '';
      i += 1;
      continue;
    }
    buf += c;
    i += 1;
  }
  if (buf) out.push(buf);
  return out.map(unprotect);
}

function pieces(text: string): string[] {
  const holdsSeveral = /[^/(\s]\/|, \S/.test(text);
  return holdsSeveral ? layers(text).flatMap(tokens) : [text];
}

const isCode = (t: string): boolean => /^\/?[A-Z]{3,4},? ?\)?$/.test(t);
export const bare = (t: string): string => t.replace(/^[(/]+|[),\s]+$/g, '');

export function parse(text: string): Marking {
  return { text, layers: layers(text).map((l) => ({ tokens: tokens(l).map((t) => ({ t })) })), masks: [] };
}

const utf8 = new TextEncoder();
const decode = new TextDecoder('utf-8', { ignoreBOM: true });
export function hasUnpairedSurrogate(text: string): boolean {
  for (const character of text) {
    const unit = character.charCodeAt(0);
    if (character.length === 1 && unit >= 0xd800 && unit <= 0xdfff) return true;
  }
  return false;
}

function matchesText(layers: Layer[], text: string): boolean {
  let at = 0;
  for (const layer of layers) {
    for (const token of layer.tokens) {
      if (hasUnpairedSurrogate(token.t) || !text.startsWith(token.t, at)) return false;
      at += token.t.length;
    }
  }
  return at === text.length;
}

export const lettered = (token: Token): boolean => token.mask !== undefined && token.t !== '';

function placeholder(mask: Mask, length = mask.len): Token {
  const len = length !== undefined && Number.isSafeInteger(length) && length >= 0 ? length : undefined;
  return { t: '', mask: { kind: mask.kind, ...(len !== undefined && { len }) } };
}

export function disclosedMarking(m: MarkingInput): MarkingInput {
  const masks = m.masks ?? [];
  const supplied = m.layers?.map((layer): Layer => {
    if (!layer.tokens.some((token) => hasUnpairedSurrogate(token.t))) return layer;
    const tokens: Token[] = [];
    let run = '';
    for (const token of layer.tokens) {
      if (token.mask) {
        if (run) tokens.push({ t: run });
        run = '';
        tokens.push(token);
      } else run += token.t;
    }
    if (run) tokens.push({ t: run });
    return { tokens };
  });
  const inline = supplied?.flatMap((layer) => layer.tokens.flatMap((token) => (token.mask ? [token.mask] : []))) ?? [];
  const matches = supplied && matchesText(supplied, m.text);
  if (!masks.length && !inline.length) {
    if (!supplied) return m;
    if (!matches) return { text: m.text };
    return supplied.some((l, i) => l !== m.layers![i]) ? { ...m, layers: supplied } : m;
  }
  const withheld = (): Marking => ({
    text: '',
    masks: [],
    layers: [{ tokens: [...inline, ...masks].map((k) => placeholder(k)) }],
  });
  if ((inline.length && !matches) || hasUnpairedSurrogate(m.text)) return withheld();

  let layers = matches ? supplied! : parse(m.text).layers;
  if (!matches && !matchesText(layers, m.text)) layers = [{ tokens: [{ t: m.text }] }];
  if (!layers.length) layers = [{ tokens: [] }];
  const bytes = utf8.encode(m.text);
  const boundary = (at: number): boolean =>
    Number.isSafeInteger(at) && at >= 0 && at <= bytes.length && (at === bytes.length || (bytes[at]! & 0xc0) !== 0x80);
  const spans: Array<{ start: number; end: number; mask: Mask }> = [];
  const endMasks = new Map<number, Token[]>();
  for (const mask of masks) {
    if (mask.span !== undefined) {
      if (!Array.isArray(mask.span) || mask.span.length !== 2) return withheld();
      const [start, end] = mask.span;
      if (!boundary(start) || !boundary(end) || start >= end) return withheld();
      spans.push({ start, end, mask });
    } else {
      const layer = mask.layer ?? layers.length - 1;
      if (!Number.isSafeInteger(layer) || layer < 0 || layer >= layers.length) return withheld();
      const tokens = endMasks.get(layer) ?? [];
      tokens.push(placeholder(mask));
      endMasks.set(layer, tokens);
    }
  }
  spans.sort((a, b) => a.start - b.start);
  if (spans.some((span, i) => i > 0 && spans[i - 1]!.end > span.start)) return withheld();

  let offset = 0;
  let next = 0;
  const visible = layers.map((layer, index): Layer => {
    const tokens: Token[] = [];
    for (const token of layer.tokens) {
      if (token.mask && !lettered(token)) {
        tokens.push(placeholder(token.mask));
        continue;
      }
      const kind = token.mask && placeholder(token.mask).mask!;
      const piece = (t: string): Token => (kind ? { t, mask: kind } : { t });
      const end = offset + utf8.encode(token.t).length;
      while (next < spans.length && spans[next]!.start < end) {
        const span = spans[next]!;
        if (offset <= span.start) {
          if (offset < span.start) tokens.push(piece(decode.decode(bytes.subarray(offset, span.start))));
          const length = span.mask.len ?? Array.from(decode.decode(bytes.subarray(span.start, span.end))).length;
          tokens.push(placeholder(span.mask, length));
        }
        offset = Math.min(end, span.end);
        if (offset < span.end) break;
        next++;
      }
      if (offset < end) tokens.push(piece(decode.decode(bytes.subarray(offset, end))));
      offset = end;
    }
    for (const mask of endMasks.get(index) ?? []) tokens.push(mask);
    return { tokens };
  });
  return { text: visible.map((l) => l.tokens.map((t) => t.t).join('')).join(''), layers: visible, masks: [] };
}

export function normalize(marking: MarkingLike): Marking {
  if (typeof marking === 'string') return parse(marking);
  const safe = disclosedMarking(marking);
  return { text: safe.text, layers: safe.layers ?? parse(safe.text).layers, masks: safe.masks ?? [] };
}

const chars = (n: number): string => `${n} character${n === 1 ? '' : 's'}`;
export function masked(marking: MarkingLike): string {
  const m = normalize(marking);
  return m.layers
    .map(
      (l, i) =>
        l.tokens.map(shown).join('') +
        m.masks
          .filter((k) => layerOf(m, k) === i)
          .map(glyphs)
          .join(''),
    )
    .join('');
}
const layerOf = (m: Marking, mask: Mask): number => mask.layer ?? m.layers.length - 1;
const shown = (t: Token): string => (t.mask && !lettered(t) ? glyphs(t.mask) : t.t);
const glyphs = (mask: Mask): string =>
  mask.len === undefined || mask.len > 4096 ? '_' : '_'.repeat(Math.max(1, mask.len));

export interface MarkNode {
  tag: 'span' | 'wbr';
  attrs: [name: string, value: string][];
  kids: (MarkNode | string)[];
}

const node = (tag: MarkNode['tag'], cls?: string | null, text?: string | null): MarkNode => ({
  tag,
  attrs: cls ? [['class', cls]] : [],
  kids: text ? [text] : [],
});
const wbr = (): MarkNode => node('wbr');
const addClass = (n: MarkNode, cls: string): void => {
  const c = n.attrs.find(([k]) => k === 'class');
  if (c) c[1] += ` ${cls}`;
  else n.attrs.unshift(['class', cls]);
};
const maskNode = (mask: Mask, letters = ''): MarkNode => {
  const s = node('span', 'mq-mask', letters || glyphs(mask));
  s.attrs.push(
    ['tabindex', '0'],
    [
      'title',
      letters
        ? 'Marque could not identify this part of the marking.'
        : mask.len === undefined
          ? 'Marque could not identify this marking token.'
          : mask.len === 0
            ? 'Part of this marking may be missing here.'
            : `${chars(mask.len)} Marque could not identify.`,
    ],
  );
  return s;
};

export function tree(marking: MarkingLike, o: MarkOptions = {}): MarkNode {
  const m = normalize(marking);
  const root = node('span', 'mq-mark');
  if (o.state) addClass(root, o.state);
  if (o.size && o.size !== 'sm') addClass(root, o.size);
  if (o.stacked) {
    addClass(root, 'stacked');
    root.attrs.push(['data-stack', 'fixed']);
  }
  root.attrs.push(['dir', 'ltr'], ['data-text', m.text]);
  root.attrs.push(['role', 'group'], ['aria-label', spoken(m, o.vocab)]);
  if (o.form === 'summary') return summary(m, root);
  const helpOf = (t: Token): string | null => t.help || (o.help?.includes(bare(t.t)) ? bare(t.t) : null);
  const drawn: MarkNode[] = [];
  let folded = false;
  m.layers.forEach((layer, li) => {
    if (li > 0) root.kids.push(wbr());
    const differs = (o.differs || []).includes(li);
    const line = (): MarkNode => node('span', differs ? 'mq-l differs' : 'mq-l');
    let L = line();
    const add = (n: MarkNode): void => {
      const before = L.kids.at(-1);
      const opens =
        typeof before === 'object' && before.kids.length === 1 && /^(\(\/*|\/+)$/.test(String(before.kids[0]));
      if (before && !opens) L.kids.push(wbr());
      L.kids.push(n);
    };
    const toks = layer.tokens;
    const codes = toks.map((t, i) => (isCode(t.t) ? i : -1)).filter((i) => i >= 0);
    const fold = o.form === 'folded' || o.form === 'diff' ? (o.fold ?? 3) : null;
    let shown = toks,
      hidden: Token[] = [];
    if (fold != null && !differs && codes.length > fold + 1) {
      const cut = codes[fold]!;
      shown = toks.slice(0, cut);
      hidden = toks.slice(cut);
    }
    shown.forEach((t, i) => {
      if (t.mask) {
        add(maskNode(t.mask, lettered(t) ? t.t : ''));
        return;
      }
      const text = hidden.length && i === shown.length - 1 ? t.t.replace(/[, ]+$/, '') : t.t;
      const help = helpOf(t);
      if (help) {
        const span = node('span', 'mq-i mq-tok', text);
        span.attrs.push(['tabindex', '0'], ['data-help', help], ['role', 'button']);
        add(span);
        return;
      }
      for (const piece of pieces(text)) {
        if (piece.startsWith('//') && L.kids.length) {
          root.kids.push(L, wbr());
          L = line();
        }
        add(node('span', 'mq-i', piece));
      }
    });
    if (hidden.length) {
      folded = true;
      const n = hidden.filter((t) => isCode(t.t)).length;
      L.kids.push(' ');
      const f = node('span', 'mq-fold', '+' + (o.foldLabel || `${n} more`));
      f.attrs.push(['role', 'button'], ['tabindex', '0']);
      L.kids.push(f);
      const closing = hidden[hidden.length - 1]!.t.trim().endsWith(')') ? ')' : '';
      if (closing) L.kids.push(node('span', 'mq-i', closing));
    }
    drawn.push(L);
    root.kids.push(L);
  });
  for (const mask of m.masks) drawn[layerOf(m, mask)]?.kids.push(maskNode(mask));
  if (folded) {
    const layers = m.layers.map((l) => ({
      tokens: l.tokens.map((t): Token => {
        const help = t.mask ? null : helpOf(t);
        return { t: t.t, ...(help ? { help } : {}), ...(t.mask ? { mask: t.mask } : {}) };
      }),
    }));
    root.attrs.push(['data-model', JSON.stringify({ layers, masks: m.masks })]);
  }
  return root;
}

function summary(m: Marking, root: MarkNode): MarkNode {
  addClass(root, 'summary');
  m.layers.forEach((layer, li) => {
    if (li > 0) root.kids.push(wbr());
    const toks = layer.tokens.map((t) => (t.mask ? glyphs(t.mask) : t.t));
    const codes = toks.filter(isCode);
    const L = node('span', 'mq-l');
    if (codes.length > 5) {
      const lead = toks
        .filter((t) => !isCode(t))
        .join('')
        .replace(/[, ]+$/, '');
      const closing = toks[toks.length - 1]!.trim().endsWith(')') ? ')' : '';
      const strip = (t: string): string => t.trim().replace(/[,)]+$/, '');
      L.kids.push(lead + ' ');
      L.kids.push(node('span', 'mq-count', `${strip(codes[0]!)}…${strip(codes[codes.length - 1]!)} · ${codes.length}`));
      if (closing) L.kids.push(closing);
    } else {
      let run = '';
      for (const t of layer.tokens) {
        if (!t.mask) {
          run += t.t;
          continue;
        }
        if (run) L.kids.push(run);
        run = '';
        L.kids.push(maskNode(t.mask, lettered(t) ? t.t : ''));
      }
      if (run) L.kids.push(run);
    }
    root.kids.push(L);
  });
  return root;
}

const ENTITY: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const escape = (s: string): string => s.replace(/[&<>"']/g, (c) => ENTITY[c]!);

export function serialize(n: MarkNode | string): string {
  if (typeof n === 'string') return escape(n);
  const a = n.attrs.map(([k, v]) => ` ${k}="${escape(v)}"`).join('');
  if (n.tag === 'wbr') return `<wbr${a}>`;
  return `<${n.tag}${a}>${n.kids.map(serialize).join('')}</${n.tag}>`;
}

export function html(marking: MarkingLike, o: MarkOptions = {}): string {
  return serialize(tree(marking, o));
}

const word = (vocab: SpokenVocab | undefined, tok: string): string | null => {
  if (!vocab) return null;
  const plain: unknown = (vocab as Record<string, unknown>)[tok];
  if (typeof plain === 'string') return plain;
  const v = vocab as Vocab;
  const named = [...(v.trigraphs || []), ...(v.tetragraphs || [])].find((x) => x.code === tok)?.name;
  const banner = v.help?.[tok]?.examples?.find((x) => x.kind === 'banner')?.form;
  return named || (banner && banner !== tok ? banner : null);
};

export function spoken(marking: MarkingLike, vocab: SpokenVocab = {}): string {
  const m = normalize(marking);
  const words: string[] = [];
  const said = (mask: Mask): string =>
    mask.len === undefined ? 'not identified' : `${chars(mask.len)} not identified`;
  for (const layer of m.layers)
    for (const token of layer.tokens) {
      const { t, mask } = token;
      if (mask && lettered(token)) {
        words.push(`${t.trim()}, not identified`);
        continue;
      }
      if (mask) {
        words.push(said(mask));
        continue;
      }
      const tok = bare(t);
      if (!tok) continue;
      words.push(word(vocab, tok) || (/^[A-Z]{3,4}$/.test(tok) ? tok.split('').join('-') : tok));
    }
  for (const mask of m.masks) words.push(said(mask));
  return words.join(', ');
}
