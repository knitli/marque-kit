// SPDX-FileCopyrightText: 2026 Knitli Inc.
//
// SPDX-License-Identifier: AGPL-3.0-only

import { heading, undoButton } from './icons.ts';
import { GATE, markClass } from '@knitli/marque-kit-core/attention';
import {
  markBeingTyped,
  markPlace,
  paragraphAt,
  textIndex,
  type DrawnLine,
  type DrawnMark,
  type Line,
  type MarkSurface,
  type Offer,
  type TypedMark,
} from '@knitli/marque-kit-core/cursor';
import { followed, type Review, type Span } from '@knitli/marque-kit-core/engine';
import { headingOf } from '@knitli/marque-kit-core/headings';
import { changedParts } from '@knitli/marque-kit-core/ink';
import { lookUpTerm, searchHelp, type HelpRow } from '@knitli/marque-kit-core/lookup';
import { bare, normalize, parse } from '@knitli/marque-kit-core/marking';
import type { ReviewHost } from '@knitli/marque-kit-core/session';
import { answered, canWriteMarking } from '@knitli/marque-kit-core/state';
import type { FindingView, Host, MarkingLike, Reading } from '@knitli/marque-kit-core/types';
import type { PageBanner } from './banner.ts';
import { cite, float, place } from './help.ts';
import { button, el, render as mark, settle } from './marking.ts';
import { card } from './render.ts';
import { mountReview, type MountedReview, type ReviewOptions } from './review.ts';

export { drawBanner, type PageBanner } from './banner.ts';

export interface LiveTimes {
  check: number;
  mark: number;
  paragraph: number;
  rest: number;
  leave: number;
}
export const LIVE_TIMES: Readonly<LiveTimes> = { check: 400, mark: 350, paragraph: 800, rest: 2000, leave: 300 };
const ROUNDS = 5;

export interface LiveOptions extends Omit<ReviewOptions, 'moment'> {
  surface: MarkSurface;
  pane?: HTMLElement | null;
  times?: Partial<LiveTimes>;
  paused?: boolean;
  banners?: (pages: readonly PageBanner[]) => void;
}

export interface MountedLive {
  readonly review: MountedReview;
  readonly paused: boolean;
  readonly waiting: number;
  check(): Promise<void>;
  finalize(): Promise<void>;
  next(): boolean;
  pause(on: boolean): Promise<void>;
  step(): Promise<boolean>;
  destroy(): void;
}

interface Changed {
  before: FindingView;
  was: string;
  now: string;
}
interface Item {
  key: string;
  span: Span;
  findings: FindingView[];
  changed: Changed | null;
  line: Line | null;
  gap?: number;
}

const ORDER: readonly (Line | null)[] = [null, 'changed', 'unsure', 'can-act', 'absent', 'must-act'];
const strongest = (lines: readonly (Line | null)[]): Line | null =>
  lines.reduce((a, b) => (ORDER.indexOf(b) > ORDER.indexOf(a) ? b : a), null);
const meets = (a: Span, b: Span): boolean => a.start < b.end && b.start < a.end;
const holds = (s: Span, at: number): boolean => s.start <= at && at <= s.end;
function changedPart(was: string, now: string): Span {
  const most = Math.min(was.length, now.length);
  let start = 0;
  while (start < most && was[start] === now[start]) start++;
  let same = 0;
  while (same < most - start && was[was.length - 1 - same] === now[now.length - 1 - same]) same++;
  return { start, end: now.length - same };
}

export function mountLive(host: Omit<ReviewHost, 'show' | 'read' | 'write'>, options: LiveOptions): MountedLive {
  const { surface, pane: paneRoot, times, paused: startPaused, banners, onReview, onChange, ...rest } = options;
  const wait: LiveTimes = { ...LIVE_TIMES, ...times };
  const themed = surface.root.closest<HTMLElement>('.mq');
  if (!themed) surface.root.classList.add('mq');
  const layer = (themed ?? surface.root).appendChild(el('div', 'mq-live mq-mount'));
  const aloud = layer.appendChild(el('div', 'mq-sr'));
  aloud.setAttribute('aria-live', 'polite');
  const down = layer.appendChild(el('div'));
  down.setAttribute('role', 'alert');

  let paused = !!startPaused;
  let typing: TypedMark | null = null;
  let known = surface.holds?.() ? null : surface.read();
  let last: number | null = null;
  let left = -1;
  let reviewed: Review | null = null;
  let items: Item[] = [];
  let rounds = 0;
  let dead = false;
  let dismissed: string | null = null;
  let checkSoon: ReturnType<typeof setTimeout> | undefined;
  let restSoon: ReturnType<typeof setTimeout> | undefined;
  let pointSoon: ReturnType<typeof setTimeout> | undefined;
  let leaveSoon: ReturnType<typeof setTimeout> | undefined;
  let pointed: string | null = null;
  let over = false;
  let open: { key: string; node: HTMLElement; span: Span; by: 'pointer' | 'cursor' } | null = null;
  let closeGate: (() => void) | null = null;
  const before = new Map<string, FindingView>();
  const words = new Map<string, Promise<HelpRow | null>>();

  const root = paneRoot ?? el('div');
  const review = mountReview(
    root,
    {
      ...host,
      read: () => surface.load?.() ?? surface.read(),
      write: (edits, r) => (dead ? [] : surface.write(edits, r)),
    },
    {
      brief: !paneRoot,
      ...rest,
      live: true,
      overlays: layer,
      onLeave: paneRoot ? undefined : () => closeGate?.(),
      onReview(r, error) {
        reviewed = r;
        if (!dead) void settled();
        onReview?.(r, error);
      },
      onChange(state, act) {
        if (act?.id) {
          remember([act.id]);
          close(true);
        }
        onChange?.(state, act);
      },
    },
  );

  const atCursor = Object.create(review.pane.host, { brief: { value: true } }) as Host;
  const lastLook = root.querySelector<HTMLElement>('.mq-last')!;
  const view = (): FindingView[] => (reviewed ? (review.pane.view()?.findings ?? []) : []);
  function remember(ids: readonly string[]): void {
    for (const f of view()) if (ids.includes(f.id) && !answered(f)) before.set(f.id, f);
  }

  const replaces = (id: string): boolean => !!reviewed?.edits[id]?.every((e) => e.start < e.end);
  const mayCorrect = (): string[] =>
    review.pane.host.readOnly || surface.holds?.() ? [] : [...review.sure(), ...review.lowers()];
  const waiting = (): string[] => mayCorrect().filter(replaces);

  async function correct(ids: string[]): Promise<void> {
    remember(ids);
    const said = view().filter((f) => ids.includes(f.id));
    await review.applySure(ids);
    known = surface.read();
    const text = said
      .filter((f) => reviewed?.written.some((w) => w.id === f.id))
      .map((f) => `Marque changed ${f.marking?.as_written?.text ?? 'a line'} to ${f.outcome.result?.text ?? ''}.`)
      .join(' ');
    aloud.textContent = text;
  }

  function showDown(): void {
    const failed = !paneRoot && review.pane.host.engine === 'failed';
    if (!failed) return down.replaceChildren();
    if (down.childElementCount) return;
    const card = el('article', 'mq-card mq-live-down');
    card.append(
      el('p', 'mq-q', 'Marque couldn’t check this text.'),
      el('p', 'mq-p', 'Text without a line may still need a fix.'),
      button('ghost', 'Try again', () => void review.check()),
    );
    down.append(card);
  }

  async function settled(): Promise<void> {
    showDown();
    if (last === null && !surface.holds?.()) known = surface.read();
    redraw();
    const sure = paused || typing ? [] : waiting();
    if (!sure.length || rounds >= ROUNDS) return;
    rounds++;
    await correct(sure);
  }

  function find(): Item[] {
    if (!reviewed) return [];
    const text = surface.read();
    const move = followed(reviewed.text, text);
    const index = textIndex(text);
    const here = (s: Span): Span | null => {
      const at = move(s);
      return at && { start: index(at.start), end: index(at.end) };
    };
    const moment = review.pane.host.moment;
    const made: Item[] = reviewed.markings.flatMap((s) => {
      const span = here(s);
      return span ? [{ key: `${span.start}`, span, findings: [], changed: null, line: null }] : [];
    });
    const at = (span: Span): Item => {
      const known = made.find((i) => meets(i.span, span));
      if (known) return known;
      const item: Item = { key: `${span.start}`, span, findings: [], changed: null, line: null };
      made.push(item);
      return item;
    };
    const isDoubtful = (f: FindingView): boolean => f.rule.predicate === 'doubtful_text';
    for (const f of view().toSorted((a, b) => +isDoubtful(b) - +isDoubtful(a))) {
      const s = f.anchor?.span;
      const doubtful = isDoubtful(f);
      if (!s || (!f.marking && !doubtful)) continue;
      const absent = f.marking?.shape === 'absent';
      const start = here({ start: s[0], end: s[1] });
      let gap: number | undefined;
      if (!start) continue;
      if (absent) {
        const line = paragraphAt(text, start.start);
        const first = /^\s*\S+(?:\s+\S+)?/.exec(text.slice(line.start, line.end))?.[0].length ?? 0;
        const at = markPlace(text, line.start);
        gap = at;
        const inside = last !== null && !GATE.has(moment) && holds(line, last);
        const shown = items.some((i) => i.gap === at) && text[at] !== '(';
        if (!/\p{L}/u.test(text.slice(at, line.end)) || (inside && !shown)) continue;
        start.start = line.start;
        start.end = line.start + first;
      }
      const shape = markClass(f, moment).replace('mq-', '') as Line | '';
      const offer = shape === 'changed' && f.outcome.kind === 'generated' && !answered(f);
      const line = doubtful ? 'unsure' : offer ? 'can-act' : shape || null;
      const also = absent ? [] : (reviewed.places[f.id] ?? []).filter((p) => p.start !== s[0]);
      for (const place of [start, ...also.map(here)]) {
        if (!place) continue;
        const item = at(place);
        if (item.findings.includes(f)) continue;
        item.findings.push(f);
        item.line = strongest([item.line, line]);
        if (gap !== undefined) item.gap = gap;
      }
    }
    for (const w of reviewed.written) {
      const f = before.get(w.id);
      const act = review.session.state.log.findLast((e) => e.id === w.id);
      const span = here(w);
      if (!f || !act?.value || act.value.fields || !span || text.slice(span.start, span.end) !== w.text) continue;
      const item = at(span);
      if (item.changed) continue;
      item.changed = { before: f, was: w.was.trim(), now: w.text.trim() };
      if (markClass(f, moment)) item.line = strongest([item.line, 'changed']);
    }
    return made.filter((i) => !typing || !meets(i.span, typing)).toSorted((a, b) => a.span.start - b.span.start);
  }

  function offers({ findings, changed }: Item): Offer[] {
    const { host } = review.pane;
    if (host.readOnly) return [];
    const made: Offer[] = [];
    const add = (text: string | undefined, choose: () => void): void => {
      if (text && !made.some((o) => o.text === text)) made.push({ text, choose });
    };
    const read = (f: FindingView, act: 'answered' | 'changed', readings: readonly Reading[]): void => {
      for (const [index, reading] of readings.entries())
        if (canWriteMarking(reading.result)) add(reading.result?.text, () => host.onAct?.(f, act, { reading, index }));
    };
    const readings = (f: FindingView): readonly Reading[] =>
      'readings' in f.outcome ? (f.outcome.readings ?? []) : [];
    for (const f of findings) {
      if (answered(f)) continue;
      if (f.outcome.kind === 'generated' && reviewed?.edits[f.id])
        add(f.outcome.result?.text, () => host.onAct?.(f, 'answered', { apply: true }));
      read(f, 'answered', Array.isArray(f.asks?.options) ? f.asks.options : readings(f));
    }
    if (changed) {
      read(changed.before, 'changed', readings(changed.before));
      add(changed.was, () => host.onAct?.(changed.before, 'changed', null));
    }
    return made;
  }

  function partsOf({ span }: Item, { was, now }: Changed): Span[] {
    const from = surface.read().indexOf(now, span.start);
    const parts = changedParts(was, now).filter((p) => p.start < p.end);
    const kept = parts.reduceRight((left, p) => left.slice(0, p.start) + left.slice(p.end), now);
    return /\w/.test(kept) ? parts.map((p) => ({ start: from + p.start, end: from + p.end })) : [];
  }
  const bannerLine = (text: string, span: Span): boolean => {
    const row = paragraphAt(text, span.start);
    const line = text.slice(row.start, row.end).trim();
    return (
      /^(?:TOP SECRET|SECRET|CONFIDENTIAL|UNCLASSIFIED|\/\/)/.test(line) &&
      line === text.slice(span.start, span.end).trim()
    );
  };
  function pageBanners(text: string, marks: readonly DrawnMark[]): PageBanner[] {
    const fronts = review.pane.view()?.document.artifacts.filter((a) => a.kind === 'front_marking') ?? [];
    let start = 0;
    return text.split('\f').map((words, i) => {
      const end = start + words.length;
      const typed = marks.some((m) => m.banner && start <= m.start && m.end <= end);
      start = end + 1;
      const front = fronts.find((a) => a.id === `banner-page-${i + 1}`) ?? fronts.find((a) => a.id === 'banner');
      const line = front?.derived_value;
      return { page: i + 1, typed, marking: line ? normalize(line as MarkingLike) : null };
    });
  }

  function redraw(): void {
    if (dead) return;
    items = find();
    const lines: DrawnLine[] = items.flatMap((i) =>
      i.line
        ? [
            {
              ...i.span,
              line: i.line,
              ...(surface.popups ? { offers: offers(i) } : {}),
              ...(i.changed ? { parts: partsOf(i, i.changed) } : {}),
              ...(i.gap === undefined ? {} : { gap: i.gap }),
            },
          ]
        : [],
    );
    if (typing && typing.end > typing.start) lines.push({ start: typing.start, end: typing.end, line: 'unfinished' });
    const text = surface.read();
    const marks = items
      .filter((i) => i.gap === undefined && !i.findings.some((f) => !f.marking))
      .map((i): DrawnMark => ({ ...i.span, banner: bannerLine(text, i.span) }));
    if (typing && typing.end > typing.start)
      marks.push({ start: typing.start, end: typing.end, banner: bannerLine(text, typing) });
    surface.draw(lines, marks);
    banners?.(pageBanners(text, marks));
    if (open && open.by === 'pointer' && !items.some((i) => i.key === open?.key)) close();
    else reposition();
  }

  const checkIn = (ms: number): void => {
    clearTimeout(checkSoon);
    checkSoon = setTimeout(() => void review.check(), ms);
  };

  function typed(): void {
    close();
    closeGate?.();
    clearTimeout(checkSoon);
    clearTimeout(pointSoon);
    rounds = 0;
    dismissed = null;
    pointed = null;
    last = surface.cursor();
    const text = surface.read();
    if (text !== known) {
      const mark = last === null ? null : markBeingTyped(text, last);
      const put = known === null ? null : changedPart(known, text);
      typing = mark && (!put || (mark.start <= put.start && put.end <= mark.end)) ? mark : null;
      known = text;
    }
    if (GATE.has(review.pane.host.moment)) review.edit();
    redraw();
    if (!typing) checkIn(wait.check);
    restAt();
  }

  function moved(): void {
    const now = surface.cursor();
    if (now === last) return;
    if (now === null && layer.contains(document.activeElement)) return;
    const paragraph = (at: number | null): number => (at === null ? -1 : paragraphAt(surface.read(), at).start);
    const moving = paragraph(now) !== paragraph(last);
    if (now === null && last !== null) left = last;
    last = now;
    if (typing) {
      const still = now === null ? null : markBeingTyped(surface.read(), now);
      typing = still && still.start === typing.start ? still : null;
      redraw();
      if (!typing) checkIn(0);
    } else if (moving) redraw();
    if (open?.by === 'cursor' && now !== null && !holds(open.span, now)) close();
    if (now !== null && dismissed !== null && here(now)?.key !== dismissed) dismissed = null;
    restAt();
  }

  const unfinished = (): Item | null =>
    typing && { key: 'typing', span: typing, findings: [], changed: null, line: 'unfinished' };
  function here(at: number): Item | null {
    if (typing && holds(typing, at)) return unfinished();
    return items.find((i) => i.span.start < at && at <= i.span.end) ?? items.find((i) => i.span.start === at) ?? null;
  }
  function restAt(): void {
    clearTimeout(restSoon);
    if (last === null || surface.popups) return;
    restSoon = setTimeout(() => {
      const item = last === null ? null : here(last);
      if (item && item.key !== dismissed && !open) show(item, 'cursor');
    }, wait.rest);
  }

  function pointAt(x: number, y: number): { item: Item; on: 'mark' | 'paragraph' } | null {
    const inside = (rects: DOMRect[]): boolean =>
      rects.some((r) => r.left <= x && x <= r.right && r.top <= y && y <= r.bottom);
    const all = typing ? [unfinished()!, ...items] : items;
    const text = surface.read();
    for (const item of all) if (inside(surface.rects(item.span))) return { item, on: 'mark' };
    for (const item of all) {
      const rows = surface.rects(paragraphAt(text, item.span.start));
      const [top, bottom] = [Math.min(...rows.map((r) => r.top)), Math.max(...rows.map((r) => r.bottom))];
      if (top <= y && y <= bottom) return { item, on: 'paragraph' };
    }
    return null;
  }
  function point(x: number, y: number): void {
    const at = pointAt(x, y);
    if (!at) return leave();
    if (open?.key === at.item.key) return clearTimeout(leaveSoon);
    if (pointed === `${at.item.key} ${at.on}`) return;
    leave();
    pointed = `${at.item.key} ${at.on}`;
    pointSoon = setTimeout(
      () => {
        if (!open || (open.by === 'pointer' && !open.node.contains(document.activeElement))) show(at.item, 'pointer');
      },
      at.on === 'mark' ? wait.mark : wait.paragraph,
    );
  }
  function leave(): void {
    clearTimeout(pointSoon);
    pointed = null;
    if (open?.by !== 'pointer' || over || layer.contains(document.activeElement)) return;
    clearTimeout(leaveSoon);
    leaveSoon = setTimeout(() => {
      if (!over && !layer.contains(document.activeElement)) close();
    }, wait.leave);
  }

  function close(back = false): void {
    clearTimeout(leaveSoon);
    over = false;
    if (!open) return;
    const held = layer.contains(document.activeElement);
    open.node.remove();
    open = null;
    if (back || held) surface.focus();
  }
  function dismiss(): void {
    dismissed = open?.key ?? null;
    close();
  }

  function reposition(): void {
    if (!open) return;
    const [first] = surface.rects(open.span);
    if (!first) return;
    const { node } = open;
    const { clientWidth: vw, clientHeight: vh } = document.documentElement;
    const under = vh - first.bottom - 16;
    const above = first.top - 16;
    const { scrollTop } = node;
    node.style.maxHeight = '';
    const below = node.offsetHeight <= under || under >= above;
    if (node.offsetHeight > Math.max(under, above)) node.style.maxHeight = `${Math.max(120, below ? under : above)}px`;
    place(
      node,
      Math.max(8, Math.min(first.left, vw - node.offsetWidth - 8)),
      Math.max(8, Math.min(below ? first.bottom + 8 : first.top - 8 - node.offsetHeight, vh - node.offsetHeight - 8)),
    );
    node.scrollTop = scrollTop;
  }

  const meaning = (term: string): Promise<HelpRow | null> => {
    const known = words.get(term);
    if (known) return known;
    const asked = lookUpTerm(host.calls, term).catch(() => null);
    words.set(term, asked);
    return asked;
  };

  function helpRow(row: HelpRow): HTMLElement {
    const line = el('div', 'mq-at-row');
    const title = row.name.includes(row.title) ? '' : ` ${row.title}.`;
    line.append(el('b', 'mq-at-code', row.name), `${title} ${row.says} `);
    if (row.watch_for) line.append(el('span', 'mq-at-more', `${row.watch_for} `));
    const link = cite(row.citation, review.pane.host);
    if (link) line.append(link);
    return line;
  }

  function parts(text: string): HTMLElement {
    const box = el('div', 'mq-at-parts');
    const terms = [...new Set(parse(text).layers.flatMap((l) => l.tokens.map((t) => bare(t.t).trim())))].filter(
      Boolean,
    );
    void Promise.all(terms.map(meaning)).then((found) => {
      box.append(...found.filter((r) => r !== null).map(helpRow));
      reposition();
    });
    return box;
  }

  function opens(shown: HTMLElement, node: HTMLElement): void {
    const text = shown.textContent ?? '';
    const more = el('button', 'mq-at-mark');
    more.type = 'button';
    more.title = 'What each part means';
    more.setAttribute('aria-expanded', 'false');
    shown.replaceWith(more);
    more.append(shown);
    let help: HTMLElement | null = null;
    more.addEventListener('click', () => {
      if (help) help.remove();
      else {
        help = el('div', 'mq-at-help');
        help.append(parts(text), search());
        node.append(help);
      }
      if (!help?.isConnected) help = null;
      more.setAttribute('aria-expanded', String(!!help));
      reposition();
    });
  }

  function search(): HTMLElement {
    const box = el('div', 'mq-at-search');
    const start = button('ghost', 'Search the help', () => {
      const id = `mq-find-${Math.random().toString(36).slice(2, 8)}`;
      const label = el('label', null, 'Search the help');
      label.htmlFor = id;
      const input = el('input');
      input.id = id;
      input.type = 'search';
      input.autocomplete = 'off';
      input.placeholder = 'a code or a word, such as foreign';
      const out = el('div', 'mq-at-found');
      out.setAttribute('role', 'status');
      let turn = 0;
      input.addEventListener('input', async () => {
        const asked = input.value.trim();
        const mine = ++turn;
        if (!asked) return out.replaceChildren();
        const found = await searchHelp(host.calls, asked).catch(() => null);
        if (mine !== turn) return;
        out.replaceChildren(
          ...(found?.rows.map(helpRow) ?? []),
          ...(!found
            ? [el('p', 'mq-p', 'The help can’t be searched in this version of Marque.')]
            : !found.rows.length
              ? [el('p', 'mq-p', 'Nothing found. Try a code such as NF, or a word such as release.')]
              : found.more
                ? [el('p', 'mq-p', `${found.more} more. Add a word to narrow it down.`)]
                : []),
        );
        reposition();
      });
      box.replaceChildren(label, input, out);
      reposition();
      input.focus();
    });
    box.append(start);
    return box;
  }

  function changedCard({ before: f, was, now }: Changed): HTMLElement {
    const c = el('article', 'mq-card');
    const { host } = review.pane;
    const act = (value: { reading: Reading; index: number } | null): void => host.onAct?.(f, 'changed', value);
    c.append(heading('mq-h', headingOf(f)));
    if (was) {
      const row = el('div', 'mq-was');
      row.append(el('span', null, 'Was'), mark(was, { size: 'sm' }));
      c.append(row);
    }
    const foot = el('div', 'mq-foot');
    const [other] = f.outcome.kind === 'generated' ? (f.outcome.readings ?? []) : [];
    if (!host.readOnly && other?.result && mark(other.result).textContent !== mark(now).textContent) {
      const instead = button('ghost', 'Use ', () => act({ reading: other, index: 0 }));
      instead.append(mark(other.result, { size: 'sm' }));
      foot.append(instead);
    }
    if (!host.readOnly) foot.append(undoButton(() => act(null)));
    const why = el('a', 'mq-why', 'Why?');
    why.href = '#';
    why.addEventListener('click', (e) => {
      e.preventDefault();
      host.onHelp?.({ kind: 'why', finding: f, rung: 'noticeable', anchor: why });
    });
    foot.append(why);
    c.append(foot);
    return c;
  }

  const small = (...inside: Node[]): HTMLElement => {
    const c = el('article', 'mq-card');
    c.append(...inside);
    return c;
  };
  const outOfSight = ({ span }: Item): boolean => {
    const rows = surface.rects(span);
    const { clientHeight } = document.documentElement;
    return rows.length > 0 && rows.every((r) => r.bottom <= 0 || r.top >= clientHeight);
  };
  const clean = (item: Item): boolean => !item.findings.length && !item.changed && item.line !== 'unfinished';

  function show(item: Item, by: 'pointer' | 'cursor'): void {
    if (by === 'pointer' && clean(item) && !outOfSight(item)) return;
    close();
    const node = el('div', 'mq-at');
    node.setAttribute('role', 'dialog');
    const text = surface.read().slice(item.span.start, item.span.end);
    if (item.line === 'unfinished') node.append(small(el('p', 'mq-h', 'Not finished yet')));
    else {
      node.append(...item.findings.map((f) => card(f, atCursor)));
      if (item.changed) node.append(changedCard(item.changed));
      const absent = item.findings.some((f) => !f.marking || f.marking.shape === 'absent');
      if (!absent && (clean(item) || outOfSight(item))) {
        node.prepend(small(mark(text, { size: 'sm' })));
        if (clean(item)) node.classList.add('mq-at-tiny');
      }
      const shown = [...node.querySelectorAll<HTMLElement>('.mq-mark')].filter((m) => !m.closest('button, summary'));
      const first = shown.filter((m, i) => shown.findIndex((n) => n.dataset.text === m.dataset.text) === i);
      for (const m of shown) {
        if (first.includes(m)) opens(m, node);
        else (m.parentElement!.childNodes.length === 1 ? m.parentElement! : m).remove();
      }
    }
    const title = node.querySelector('.mq-h')?.textContent ?? text;
    node.setAttribute('aria-label', title);
    node.addEventListener('pointerenter', () => ((over = true), clearTimeout(leaveSoon)));
    node.addEventListener('pointerleave', () => ((over = false), leave()));
    node.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        dismiss();
      } else if (e.key === 'Tab') {
        const all = stops(node);
        if (document.activeElement === (e.shiftKey ? all[0] : all.at(-1))) {
          e.preventDefault();
          surface.focus();
        }
      }
    });
    layer.append(node);
    node.querySelectorAll<HTMLElement>('.mq-mark').forEach((m) => settle(m));
    open = { key: item.key, node, span: item.span, by };
    reposition();
    if (by === 'cursor') aloud.textContent = `${title}. Press Tab for more, or Escape to close.`;
  }
  const stops = (node: HTMLElement): HTMLElement[] =>
    [...node.querySelectorAll<HTMLElement>('button, a[href], input, summary, [tabindex="0"]')].filter(
      (n) => n.closest('details:not([open])') === null || n.tagName === 'SUMMARY',
    );

  function next(): boolean {
    const open = ['must-act', 'absent'];
    const must = items.filter((i) => i.line && open.includes(i.line));
    const asks = must.filter((i) => i.findings.some((f) => f.asks));
    const all = [asks, must, items.filter((i) => i.line === 'can-act')].find((x) => x.length) ?? [];
    const from = last ?? left;
    const item = all.find((i) => i.span.end > from && !holds(i.span, from)) ?? all[0];
    if (!item) {
      aloud.textContent = 'Nothing here needs you.';
      return false;
    }
    surface.focus(item.span);
    last = surface.cursor();
    show(item, 'cursor');
    return true;
  }

  function key(e: KeyboardEvent): void {
    const only = !e.ctrlKey && !e.metaKey && !e.shiftKey;
    if (e.key === 'Escape' && open) {
      e.preventDefault();
      dismiss();
    } else if (e.key === 'Tab' && open && only && !e.altKey) {
      const [first] = stops(open.node);
      if (!first) return;
      e.preventDefault();
      first.focus();
    } else if (e.key === 'ArrowDown' && e.altKey && only) {
      const at = surface.cursor();
      const item = at === null ? null : here(at);
      if (!item) return;
      e.preventDefault();
      show(item, 'cursor');
    } else if (e.key === 'F8' && only && !e.altKey) {
      e.preventDefault();
      next();
    }
  }

  const outside = (e: Event): void => {
    const to = e.target as Node | null;
    if (layer.contains(to)) return;
    close();
    closeGate?.();
  };
  document.addEventListener('pointerdown', outside, true);
  const unwatch = surface.watch({
    typed,
    moved,
    key,
    pointed: point,
    left: leave,
    shifted: () => (redraw(), reposition()),
  });

  async function finalize(): Promise<void> {
    typing = null;
    rounds = 0;
    close();
    closeGate?.();
    clearTimeout(checkSoon);
    await review.check();
    const sure = mayCorrect();
    if (sure.length && !paused) await correct(sure);
    if (banners && !review.pane.host.readOnly && !surface.holds?.()) await review.applyBanners();
    await review.finalize();
    redraw();
    if (dead || paneRoot || review.pane.host.engine !== 'ok') return;
    closeGate?.();
    const gate = el('div', 'mq-window mq-live-gate');
    gate.setAttribute('aria-label', 'Before this goes out');
    gate.append(lastLook);
    layer.append(gate);
    closeGate = float(gate, layer, {
      kind: 'window',
      onClose: () => {
        closeGate = null;
        review.edit();
        redraw();
      },
    });
    gate.querySelector<HTMLElement>('.mq-q')?.focus({ preventScroll: true });
  }

  return {
    review,
    get paused() {
      return paused;
    },
    get waiting() {
      return waiting().length;
    },
    check: () => review.check(),
    finalize,
    next,
    async pause(on) {
      paused = on;
      rounds = 0;
      if (!on) await settled();
    },
    async step() {
      const [id] = waiting();
      if (!id) return false;
      const f = view().find((x) => x.id === id);
      await correct([id]);
      const item = items.find((i) => i.changed?.before.id === f?.id);
      if (item) {
        surface.focus(item.span);
        last = surface.cursor();
        show(item, 'cursor');
      }
      return true;
    },
    destroy() {
      dead = true;
      for (const t of [checkSoon, restSoon, pointSoon, leaveSoon]) clearTimeout(t);
      closeGate?.();
      close();
      document.removeEventListener('pointerdown', outside, true);
      unwatch();
      review.destroy();
      layer.remove();
      if (!themed) surface.root.classList.remove('mq');
    },
  };
}
