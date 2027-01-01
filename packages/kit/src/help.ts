// SPDX-FileCopyrightText: 2026 Knitli Inc.
//
// SPDX-License-Identifier: AGPL-3.0-only

import { render as mark, el, say, button } from './marking.ts';
import { answered } from '@knitli/marque-kit-core/state';
import type {
  Citation,
  FindingView,
  HelpEntry,
  Host,
  Manual,
  Rung,
  Tetragraph,
  Trigraph,
  Vocab,
} from '@knitli/marque-kit-core/types';

export type Entry =
  | { kind: 'marking'; code: string; help: HelpEntry }
  | ({ kind: 'tetragraph' } & Tetragraph)
  | ({ kind: 'trigraph' } & Trigraph);

export interface Named {
  code: string;
  name?: string | undefined;
}

export type Answer =
  | { kind: 'marking'; code: string; help: HelpEntry }
  | ({ kind: 'tetragraph' } & Omit<Tetragraph, 'members'> & { members: Named[] })
  | ({ kind: 'trigraph' } & Trigraph & { member_of: Named[] })
  | { kind: 'miss'; query: string; nearest: string[]; by: 'name' | 'spelling' };

const byCode =
  (code: string) =>
  (x: { code: string }): boolean =>
    x.code === code;
const alpha = (a: string, b: string): number => a.localeCompare(b);

export function entry(vocab: Vocab | null | undefined, code: string | null | undefined): Entry | null {
  if (!vocab || !code) return null;
  const c = code.trim().toUpperCase();
  if (vocab.help?.[c]) return { kind: 'marking', code: c, help: vocab.help[c] };
  const t = vocab.tetragraphs?.find(byCode(c));
  if (t) return { kind: 'tetragraph', ...t };
  const g = vocab.trigraphs?.find(byCode(c));
  if (g) return { kind: 'trigraph', ...g };
  return null;
}

export function citation(c: string | Citation | null | undefined, short?: string | null): Citation | null {
  if (typeof c !== 'string') return c ?? null;
  const m = c.match(/§(\S+)\s+p\.?\s*(\d+)/);
  return m ? { source: 'capco_2016', section: m[1] ?? '', page: Number(m[2]), short: short ?? undefined } : null;
}

const SOURCES: Readonly<Record<string, { name: string; title: string; says: string }>> = {
  capco_2016: { name: 'CAPCO', title: 'CAPCO-2016', says: 'The manual says' },
  eo_13526: { name: 'EO 13526', title: 'Executive Order 13526', says: 'The executive order says' },
};
const source = (c: Citation) => SOURCES[c.source] ?? { name: c.source, title: c.source, says: 'The source says' };
const onPage = (c: Citation, before: string): string => (c.page === undefined ? '' : `${before}p${c.page}`);

export function cite(c: Citation | null | undefined, host: Host = {}): HTMLAnchorElement | null {
  if (!c) return null;
  const a = el('a', 'mq-cite', `${source(c).name} §${c.section}${onPage(c, ' ')}`);
  a.href = '#';
  a.title = c.short || '';
  a.addEventListener('click', (e) => {
    e.preventDefault();
    host.onHelp?.({ kind: 'citation', citation: c, anchor: a });
  });
  return a;
}

function quote(c: Citation, host: Host): HTMLDivElement {
  const q = el('div', 'mq-txt');
  const src = el('div', 'mq-src');
  src.append(`${source(c).says} · `, cite(c, host) ?? '');
  q.append(src);
  if (c.short) q.append(el('blockquote', 'mq-quote', `“${c.short}”`));
  return q;
}

export const hasTip = (vocab: Vocab | null | undefined, code: string): boolean => {
  const e = entry(vocab, code);
  return !!e && (e.kind !== 'marking' || !!e.help.plain);
};

export function tip(code: string | undefined, vocab: Vocab): HTMLDivElement | null {
  const e = entry(vocab, code);
  if (!e) return null;
  const t = el('div', 'mq-tip');
  t.setAttribute('role', 'tooltip');
  const line = el('div');
  line.append(el('span', 't', e.code), ' ');
  if (e.kind === 'marking') {
    if (!e.help.plain) return null;
    line.append(`— ${e.help.plain}`);
    t.append(line);
    if (e.help.examples?.length)
      t.append(el('div', null, `Written ${e.help.examples.map((x) => `${x.form} in a ${x.kind}`).join(', ')}.`));
    t.append(el('div', 'mq-src', 'Enter: the manual’s words'));
  } else if (e.kind === 'tetragraph') {
    line.append(`— ${e.name}${e.members?.length ? `: ${[...e.members].sort(alpha).join(', ')}` : ''}.`);
    t.append(line, el('div', 'mq-src', `ISMCAT ${vocab.version?.ismcat ?? ''}`.trim()));
  } else {
    line.append(`— ${e.name}.`);
    t.append(line, el('div', 'mq-src', `ISMCAT ${vocab.version?.ismcat ?? ''}`.trim()));
  }
  return t;
}

export function explain(code: string, vocab: Vocab, host: Host = {}): HTMLDivElement | null {
  const e = entry(vocab, code);
  if (e?.kind !== 'marking') return null;
  const h = e.help,
    c = citation(h.citation, h.short);
  const p = el('div', 'mq-pop');
  p.setAttribute('role', 'dialog');
  p.setAttribute('aria-label', `What ${e.code} means`);
  p.append(el('div', 'mq-h', e.code));
  if (h.plain) p.append(el('p', 'mq-p', h.plain));
  for (const tp of h.tips || []) {
    const d = el('div', 'mq-txt');
    d.append(el('div', 'mq-src', 'Tip'), el('p', 'mq-p', tp));
    p.append(d);
  }
  if (c) p.append(quote(c, host));
  if (h.long) {
    const more = el('details');
    more.append(el('summary', 'mq-src', 'More of the manual’s words'), el('blockquote', 'mq-quote', `“${h.long}”`));
    p.append(more);
  }
  if (h.sponsor)
    p.append(el('p', 'mq-keep', `Sponsor and basis: ${h.sponsor}${h.policy_basis ? ` / ${h.policy_basis}` : ''}`));
  if (c)
    p.append(
      button('ghost', 'Read the full passage', () => host.onHelp?.({ kind: 'section', citation: c, plain: h.plain })),
    );
  return p;
}

export function why(f: FindingView, host: Host = {}, rung: Rung | null = null): HTMLDivElement {
  const p = el('div', 'mq-pop');
  p.setAttribute('role', 'dialog');
  p.setAttribute('aria-label', 'Why');
  p.append(el('div', 'mq-h', 'Why'));
  if (host.brief && f.asks && f.asks.text !== f.says.text) p.append(say('p', 'mq-p', f.asks.text));
  p.append(say('p', 'mq-p', f.says.text));
  if (f.outcome?.because === 'most_restrictive')
    p.append(el('p', 'mq-p', 'Marque took the safe reading because it can’t know which you meant.'));
  const c = f.says.citation;
  if (c) {
    p.append(quote(c, host));
    p.append(button('ghost', 'Read the section', () => host.onHelp?.({ kind: 'section', citation: c })));
  }
  if (f.says.caveat) p.append(el('p', 'mq-p', f.says.caveat));
  if (rung === 'advisory' && f.outcome?.kind === 'chosen_over' && f.outcome.readings?.length) {
    p.append(
      el(
        'p',
        'mq-keep',
        'Both readings are ones you wrote. Choosing between them is yours, and neither is recorded as an override. Keeping the marking as written, with neither, is an override and is reported.',
      ),
    );
  } else if (
    (rung === 'noticeable' || rung === 'quiet') &&
    f.outcome?.kind === 'applied' &&
    f.marking?.as_written &&
    !answered(f) &&
    !f.overridden
  ) {
    const k = el('div', 'mq-keep');
    k.append(
      button('ghost', 'Keep it as written', () => {
        p.dispatchEvent(new Event('mq-close', { bubbles: true }));
        host.onAct?.(f, 'kept_as_written');
      }),
      ' Marque still reports it in the audit.',
    );
    p.append(k);
  }
  return p;
}

const flat = (t: string): string => t.replace(/\s+/g, ' ').trim();

function manualBlocks(text: string): HTMLElement[] {
  const out: HTMLElement[] = [];
  let para: HTMLParagraphElement | null = null,
    list: HTMLUListElement | null = null;
  const inline = (node: HTMLElement, s: string): void => {
    for (const part of flat(s).split(/(<b>.*?<\/b>|<br\s*\/?>|\*\*[^*]+\*\*|\*[^*]+\*)/)) {
      if (!part) continue;
      if (part.startsWith('<br')) node.append(el('br'));
      else if (part.startsWith('<b>')) node.append(el('b', null, part.slice(3, -4)));
      else if (part.startsWith('**')) node.append(el('b', null, part.slice(2, -2)));
      else if (part.startsWith('*')) node.append(el('i', null, part.slice(1, -1)));
      else node.append(part);
    }
  };
  let table: HTMLTableElement | null = null;
  const close = () => {
    para = null;
    list = null;
    table = null;
  };
  for (const line of text.split('\n')) {
    let m;
    if ((m = line.match(/^\s*begin page (\d+)/))) {
      close();
      out.push(el('div', 'pg', `page ${m[1] ?? ''}`));
      continue;
    }
    if (/^\s*end page \d+/.test(line) || /^\s*---\s*$/.test(line)) {
      close();
      continue;
    }
    if (!line.trim()) {
      close();
      continue;
    }
    if (/^\s*\|/.test(line)) {
      para = null;
      list = null;
      const cells = line
        .trim()
        .replace(/^\||\|$/g, '')
        .split('|')
        .map((c) => c.trim());
      if (cells.every((c) => /^[-:]*$/.test(c))) continue;
      if (!table) {
        table = el('table');
        out.push(table);
      }
      const tr = el('tr');
      for (const c of cells) {
        const td = el('td');
        inline(td, c);
        tr.append(td);
      }
      table.append(tr);
      continue;
    }
    table = null;
    if ((m = line.match(/^#{1,6}\s+(.*)/))) {
      close();
      const h = el('h4');
      inline(h, m[1] ?? '');
      out.push(h);
      continue;
    }
    if ((m = line.match(/^\s*[-*]\s+(.*)/))) {
      para = null;
      if (!list) {
        list = el('ul');
        out.push(list);
      }
      const li = el('li');
      inline(li, m[1] ?? '');
      list.append(li);
      continue;
    }
    list = null;
    if (!para) {
      para = el('p');
      out.push(para);
    } else para.append(' ');
    inline(para, line);
  }
  return out;
}

function highlight(block: Node, start: number, end: number): void {
  const walk = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
  const texts: Text[] = [];
  for (let n; (n = walk.nextNode());) texts.push(n as Text);
  let at = 0;
  for (const t of texts) {
    const len = t.length;
    const a = Math.max(start, at),
      b = Math.min(end, at + len);
    if (a < b) {
      const piece = t.splitText(a - at);
      piece.splitText(b - a);
      const m = el('mark');
      piece.replaceWith(m);
      m.append(piece);
    }
    at += len;
  }
}

export function passage(
  c: Citation,
  manual: Manual | null | undefined,
  host: Host = {},
  { plain }: { plain?: string | null } = {},
): HTMLDivElement {
  const { page } = c;
  const s =
    page === undefined
      ? undefined
      : manual?.sections?.find((x) => x.section === c.section && x.pages[0] <= page && page <= x.pages[1]);
  const w = el('div', 'mq-window');
  w.setAttribute('role', 'dialog');
  w.setAttribute('aria-label', `${source(c).title} §${c.section}`);
  const head = el('div', 'mq-window-head');
  const pages = s
    ? ` · ${s.pages[0] === s.pages[1] ? `p${s.pages[0]}` : `p${s.pages[0]}–${s.pages[1]}`}`
    : onPage(c, ' · ');
  head.append(el('h3', 'mq-src', `${source(c).title} · §${c.section}${s?.title ? ` · ${s.title}` : ''}${pages}`));
  head.append(button('ghost', 'Close', () => host.onClose?.()));
  const body = el('div', 'mq-window-body');
  body.tabIndex = 0;
  w.append(head, body);
  if (plain) {
    const r = el('div', 'mq-txt');
    r.append(el('div', 'mq-src', 'Marque’s reading'), el('p', 'mq-p', plain));
    body.append(r);
  }
  if (page === undefined && c.short) {
    body.append(el('blockquote', 'mq-quote', `“${c.short}”`));
    return w;
  }
  if (!s) {
    body.append(el('p', 'mq-p', `This view doesn’t carry §${c.section}. The citation and its quote are on the card.`));
    return w;
  }
  const doc = el('div', 'mq-manual');
  doc.append(...manualBlocks(s.text));
  body.append(doc);
  const bare = (t: string): string =>
    flat(t.replace(/<br\s*\/?>|<\/?b>/g, '').replace(/\*\*([^*]+)\*\*|\*([^*]+)\*/g, '$1$2'));
  const frags = (c.short || '').split('…').map(bare).filter(Boolean);
  const blocks = [...doc.querySelectorAll<HTMLElement>('p, li, h4, td, th')];
  for (const fr of frags) {
    for (const b of blocks) {
      const t = b.textContent ?? '',
        i = t.indexOf(fr);
      if (i >= 0) {
        highlight(b, i, i + fr.length);
        break;
      }
      if (t.length > 20 && fr.includes(flat(t))) highlight(b, 0, t.length);
    }
  }
  queueMicrotask(() => doc.querySelector('mark')?.scrollIntoView({ block: 'center' }));
  return w;
}

function distance(a: string, b: string): number {
  if (Math.abs(a.length - b.length) > 2) return 3;
  const d: number[][] = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array<number>(b.length).fill(0)]);
  const at = (i: number, j: number): number => d[i]![j]!;
  for (let j = 1; j <= b.length; j++) d[0]![j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++) {
      d[i]![j] = Math.min(at(i - 1, j) + 1, at(i, j - 1) + 1, at(i - 1, j - 1) + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1])
        d[i]![j] = Math.min(at(i, j), at(i - 2, j - 2) + 1);
    }
  return at(a.length, b.length);
}

export function answer(q: string | null | undefined, vocab: Vocab): Answer | null {
  const query = (q || '').trim();
  if (!query) return null;
  const e = entry(vocab, query);
  if (e?.kind === 'tetragraph')
    return { ...e, members: (e.members || []).map((c) => ({ code: c, name: nameOf(entry(vocab, c)) })) };
  if (e?.kind === 'trigraph') {
    const of = (vocab.tetragraphs || [])
      .filter((t) => t.members?.includes(e.code))
      .map((t) => ({ code: t.code, name: t.name }));
    return { ...e, member_of: of };
  }
  if (e) return e;
  const lower = query.toLowerCase();
  const named = (vocab.trigraphs || []).filter((t) => t.name.toLowerCase().includes(lower)).slice(0, 3);
  if (named.length) return { kind: 'miss', query, nearest: named.map((t) => t.code), by: 'name' };
  const codes = [...(vocab.trigraphs || []), ...(vocab.tetragraphs || [])]
    .map((t) => t.code)
    .concat(Object.keys(vocab.help || {}));
  const up = query.toUpperCase();
  const scored = codes.map((c): [string, number] => [c, distance(up, c)]);
  const best = Math.min(...scored.map((x) => x[1]));
  const nearest =
    best <= 2
      ? scored
          .filter((x) => x[1] === best)
          .map((x) => x[0])
          .sort()
          .slice(0, 3)
      : [];
  return { kind: 'miss', query, nearest, by: 'spelling' };
}

const nameOf = (e: Entry | null): string | undefined => (e && e.kind !== 'marking' ? e.name : undefined);

const KIND: Record<Answer['kind'], string> = {
  tetragraph: 'Tetragraph — stands for its members in a list',
  trigraph: 'Trigraph — a country code',
  marking: 'Marking',
  miss: '',
};

function chips(list: Named[], host: Host): HTMLDivElement {
  const c = el('div', 'mq-chips');
  for (const x of list) {
    const ch = el('button', 'mq-chip', x.code);
    ch.type = 'button';
    if (x.code === 'USA') ch.classList.add('us');
    if (x.name) ch.append(el('span', 'n', x.name));
    ch.addEventListener('click', () => host.onLookup?.(x.code));
    c.append(ch);
  }
  return c;
}

export function result(a: Answer, vocab: Vocab, host: Host = {}): HTMLDivElement {
  const r = el('div', 'mq-result');
  const row = (k: string, v: Node | string): void => {
    r.append(el('span', 'k', k));
    const cell = el('div');
    cell.append(v);
    r.append(cell);
  };
  if (a.kind === 'miss') {
    const p = el('p', 'mq-p');
    p.append(`Nothing in the vocabulary is spelled “${a.query}”. `);
    if (a.nearest.length) {
      p.append(
        a.by === 'name'
          ? a.nearest.length > 1
            ? 'Country codes with that name: '
            : 'The country code is '
          : a.nearest.length > 1
            ? 'The nearest codes are '
            : 'The nearest code is ',
      );
      a.nearest.forEach((c, i) =>
        p.append(
          i ? ', ' : '',
          button('ghost', c, () => host.onLookup?.(c)),
        ),
      );
      p.append('.');
    } else p.append('Try a trigraph like GBR, a tetragraph like FVEY, or a marking like NF.');
    r.append(p);
    return r;
  }
  row('marking', mark(a.code, { size: 'sm' }));
  row('kind', KIND[a.kind]);
  if (a.kind === 'marking') {
    if (a.help.plain) row('means', el('span', 'mq-p', a.help.plain));
    for (const tp of a.help.tips || []) row('note', el('span', 'mq-p', tp));
    const c = citation(a.help.citation, a.help.short);
    const ct = cite(c, host);
    if (ct) row('source', ct);
    return r;
  }
  row('name', a.name);
  if (a.kind === 'tetragraph') {
    if (a.members.length)
      row(
        'members',
        chips(
          [...a.members].sort((x, y) => alpha(x.code, y.code)),
          host,
        ),
      );
    else row('members', el('span', 'mq-p', 'Not listed: this group isn’t broken out into countries.'));
  } else if (a.member_of.length) row('member of', chips(a.member_of, host));
  row('source', el('span', 'mq-src', `ISMCAT ${vocab.version?.ismcat ?? ''}`.trim()));
  return r;
}

export function lookup(vocab: Vocab, host: Host = {}, initial = ''): HTMLDivElement {
  const v = el('div', 'mq-vocab');
  const f = el('div', 'mq-field');
  const id = `mq-lookup-${Math.random().toString(36).slice(2, 8)}`;
  const lab = el('label', null, 'Look up a country, tetragraph or marking');
  lab.htmlFor = id;
  const inp = el('input', 'mono');
  inp.id = id;
  inp.type = 'search';
  inp.autocomplete = 'off';
  inp.spellcheck = false;
  f.append(lab, inp, el('div', 'hint', 'A trigraph (GBR), a tetragraph (FVEY), a marking (NF), or a country’s name.'));
  const out = el('div');
  out.setAttribute('aria-live', 'polite');
  const show = (q: string): void => {
    const a = answer(q, vocab);
    out.replaceChildren(...(a ? [result(a, vocab, { ...host, onLookup: go })] : []));
  };
  const go = (q: HTMLElement | string): void => {
    if (typeof q !== 'string') return;
    inp.value = q;
    show(q);
    inp.focus();
  };
  inp.addEventListener('input', () => show(inp.value));
  v.append(f, out);
  const foot = el(
    'div',
    'mq-src',
    `Vocabulary: ISMCAT ${vocab.version?.ismcat ?? '—'} · help ${vocab.version?.help ?? '—'}`,
  );
  v.append(foot);
  if (initial) go(initial);
  return v;
}

interface Open {
  close: () => void;
  content: HTMLElement;
  kind: FloatKind;
}
export type FloatKind = 'pop' | 'window';
const stack: Open[] = [];
let escBound = false;
function onEsc(e: KeyboardEvent): void {
  if (e.key !== 'Escape' || !stack.length) return;
  e.stopPropagation();
  stack[stack.length - 1]?.close();
}

export function place(n: HTMLElement, x: number, y: number): void {
  n.style.left = n.style.top = '0px';
  const o = n.getBoundingClientRect();
  n.style.left = `${x - o.left}px`;
  n.style.top = `${y - o.top}px`;
}

export function closeWithin(node: Node, { windows = true }: { windows?: boolean } = {}): void {
  for (const e of [...stack].reverse()) if (node.contains(e.content) && (windows || e.kind !== 'window')) e.close();
}

export function float(
  content: HTMLElement,
  anchor: Element | null | undefined,
  { kind = 'pop', onClose }: { kind?: FloatKind; onClose?: () => void } = {},
): () => void {
  const root = anchor?.closest('.mq-mount, .mq') || document.querySelector('.mq') || document.body;
  content.classList.add('mq-float', kind);
  if (!content.hasAttribute('role')) content.setAttribute('role', 'dialog');
  root.append(content);
  const r = anchor?.getBoundingClientRect();
  const vw = document.documentElement.clientWidth;
  if (kind === 'pop' && r) {
    place(
      content,
      Math.max(8, Math.min(r.left, vw - content.offsetWidth - 8)),
      Math.min(r.bottom + 6, innerHeight - content.offsetHeight - 8),
    );
  } else {
    const pane = (anchor?.closest('.mq-pane') || root.querySelector('.mq-pane'))?.getBoundingClientRect();
    const need = content.offsetWidth + 32;
    const x =
      pane && pane.left >= need
        ? pane.left - 16 - content.offsetWidth
        : pane && vw - pane.right >= need
          ? pane.right + 16
          : anchor?.closest('.mq-live')
            ? Math.max(16, vw - need + 16)
            : 16;
    place(content, x, 24);
  }
  const back = document.activeElement;
  const outside = (e: Event): void => {
    if (!content.contains(e.target as Node | null) && e.target !== anchor) close();
  };
  const entry: Open = { close, content, kind };
  content.addEventListener('mq-close', close);
  function close(): void {
    const i = stack.indexOf(entry);
    if (i < 0) return;
    stack.splice(i, 1);
    document.removeEventListener('pointerdown', outside, true);
    content.remove();
    if (back instanceof HTMLElement && back.isConnected) back.focus();
    else if (anchor instanceof HTMLElement && anchor.isConnected) anchor.focus();
    onClose?.();
  }
  stack.push(entry);
  if (!escBound) {
    document.addEventListener('keydown', onEsc, true);
    escBound = true;
  }
  if (kind === 'pop')
    setTimeout(() => {
      if (stack.includes(entry)) document.addEventListener('pointerdown', outside, true);
    });
  const first = content.querySelector<HTMLElement>('button, a[href], input, summary, [tabindex]');
  content.tabIndex = -1;
  (kind === 'window' ? content.querySelector('input') || content : first || content).focus({ preventScroll: true });
  return close;
}

let described: (() => void) | null = null;
export function describe(control: HTMLElement, holder: HTMLElement, words: string, source: string): void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const t = el('div', 'mq-tip mq-float');
  t.id = `mq-tip-${Math.random().toString(36).slice(2, 8)}`;
  t.setAttribute('role', 'tooltip');
  t.hidden = true;
  t.append(el('div', null, words), el('div', 'mq-src', source));
  control.setAttribute('aria-describedby', t.id);
  holder.append(t);
  const escape = (e: KeyboardEvent): void => {
    if (e.key !== 'Escape' || !t.isConnected) return;
    e.preventDefault();
    e.stopPropagation();
    hide();
  };
  const hide = (): void => {
    clearTimeout(timer);
    t.hidden = true;
    if (described === hide) described = null;
    document.removeEventListener('keydown', escape, true);
  };
  const show = (): void => {
    clearTimeout(timer);
    if (!t.hidden || !holder.isConnected) return;
    described?.();
    described = hide;
    t.hidden = false;
    document.addEventListener('keydown', escape, true);
    const r = holder.getBoundingClientRect();
    const { clientWidth: vw, clientHeight: vh } = document.documentElement;
    t.style.left = t.style.top = '0px';
    const { offsetWidth: w, offsetHeight: h } = t;
    const side = [r.left - w, r.right].find((x) => x >= 8 && x + w <= vw - 8);
    const above = r.top - h >= 8 ? r.top - h : Math.min(r.bottom, vh - h - 8);
    place(
      t,
      side ?? Math.max(8, Math.min(r.left, vw - w - 8)),
      side === undefined ? above : Math.max(8, Math.min(r.top, vh - h - 8)),
    );
  };
  const later = (then: () => void): void => {
    clearTimeout(timer);
    timer = setTimeout(then, 300);
  };
  holder.addEventListener('pointerenter', () => later(show));
  holder.addEventListener('pointerleave', () => later(() => holder.contains(document.activeElement) || hide()));
  holder.addEventListener('focusin', show);
  holder.addEventListener('focusout', hide);
}

export function tips(root: HTMLElement, vocab: Vocab, host: Host = {}): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined,
    shown: { tok: HTMLElement; t: HTMLElement } | null = null;
  const id = `mq-tip-${Math.random().toString(36).slice(2, 8)}`;
  let leaving: ReturnType<typeof setTimeout> | undefined;
  const stay = () => clearTimeout(leaving);
  const leave = () => {
    clearTimeout(leaving);
    leaving = setTimeout(hide, 300);
  };
  const hide = () => {
    clearTimeout(timer);
    clearTimeout(leaving);
    if (shown) {
      shown.tok.removeAttribute('aria-describedby');
      shown.t.remove();
      shown = null;
    }
  };
  const show = (tok: HTMLElement): void => {
    hide();
    if (!root.contains(tok)) return;
    const t = tip(tok.dataset.help, vocab);
    if (!t) return;
    t.id = id;
    t.classList.add('mq-float');
    (tok.closest('[role=dialog], main, aside, section') || tok.closest('.mq') || document.body).append(t);
    const r = tok.closest('.mq-mark')?.getBoundingClientRect() || tok.getBoundingClientRect();
    const vw = document.documentElement.clientWidth;
    const vh = document.documentElement.clientHeight;
    place(
      t,
      Math.max(8, Math.min(tok.getBoundingClientRect().left, vw - t.offsetWidth - 8)),
      r.bottom + 6 + t.offsetHeight > vh - 8 ? Math.max(8, r.top - 6 - t.offsetHeight) : r.bottom + 6,
    );
    t.addEventListener('pointerenter', stay);
    t.addEventListener('pointerleave', leave);
    tok.setAttribute('aria-describedby', id);
    shown = { tok, t };
  };
  const popup = (t: HTMLElement | null): HTMLElement | null => {
    if (t && entry(vocab, t.dataset.help)?.kind === 'marking') t.setAttribute('aria-haspopup', 'dialog');
    return t;
  };
  const tokOf = (e: Event): HTMLElement | null =>
    popup(e.target instanceof Element ? e.target.closest<HTMLElement>('.mq-tok') : null);
  const over = (e: Event): void => {
    const t = tokOf(e);
    if (!t) return;
    if (shown?.tok === t) return stay();
    clearTimeout(timer);
    timer = setTimeout(() => show(t), 300);
  };
  const out = (e: Event): void => {
    if (!tokOf(e)) return;
    clearTimeout(timer);
    if (shown) leave();
  };
  const blur = (e: Event): void => {
    if (tokOf(e)) hide();
  };
  const focus = (e: Event): void => {
    const t = tokOf(e);
    if (t) show(t);
  };
  const key = (e: KeyboardEvent): void => {
    const t = tokOf(e);
    if (!t) return;
    if (e.key === 'Escape' && shown) {
      e.stopPropagation();
      hide();
    }
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      deeper(t);
    }
  };
  const deeper = (t: HTMLElement): void => {
    if (entry(vocab, t.dataset.help)?.kind !== 'marking') return show(t);
    hide();
    host.onHelp?.({ kind: 'token', code: t.dataset.help ?? '', anchor: t });
  };
  const click = (e: Event): void => {
    const t = tokOf(e);
    if (t) {
      e.preventDefault();
      e.stopPropagation();
      deeper(t);
    }
  };
  const on: [string, EventListener][] = [
    ['pointerover', over],
    ['pointerout', out],
    ['focusin', focus],
    ['focusout', blur],
    ['keydown', key as EventListener],
    ['click', click],
  ];
  on.forEach(([k, fn]) => root.addEventListener(k, fn));
  return () => {
    hide();
    on.forEach(([k, fn]) => root.removeEventListener(k, fn));
  };
}
