// SPDX-FileCopyrightText: 2026 Knitli Inc.
//
// SPDX-License-Identifier: AGPL-3.0-only

/**
 * The engine's answers as the kit's document. `review()` asks Marque's browser build about one text and turns what
 * it says into cards, questions, corrections and the finalize verdict. `write()` puts what the person agreed to into
 * the text. A host loops the two: review, show, act, write, review again.
 *
 * Nothing here judges a marking. Every sentence, correction, question and verdict is the engine's; this module joins
 * them into one card a marking, gives each card an id that survives an edit, and sends the person's answers back.
 * No DOM. Every offset is in UTF-8 bytes, as the engine's are.
 */

import { hasUnpairedSurrogate } from './marking.ts';
import {
  answersFor,
  NATIVE_MASK,
  parseNativeCheckJson,
  parseNativeProposalsJson,
  usInformationAnswerFor,
  type NativeAuthorityLine,
  type NativeBannerBasis,
  type NativeCheck,
  type NativeDeploymentMode,
  type NativeHoldAnswer,
  type NativeMarkingFinding,
  type NativeProposals,
  type NativeSentAnswer,
  type NativeUsInformationAnswer,
} from './native-wire.ts';
import {
  canon,
  canWriteMarking,
  outgoingDocumentBasis,
  standing,
  writeConfirmationToken,
  writeToken,
} from './state.ts';
import type {
  Anchor,
  ArtifactField,
  ArtifactView,
  AskField,
  Blocks,
  Doc,
  EvaluationBasis,
  FindingView,
  MarkingInput,
  NeedsPerson,
  Reading,
  Says,
  State,
} from './types.ts';

/** Marque's browser build, or anything that answers the same two calls, such as a worker (`callOver`). */
export interface EngineCalls {
  check(text: string, request: string): string | Promise<string>;
  proposals(text: string, request: string): string | Promise<string>;
}

/** The names the engine repeats in its verdict. Give a new `revision_id` whenever the text or the settings change. */
export interface EngineDocument {
  chain_id: string;
  source_id: string;
  revision_id: string;
  contribution_id: string;
  viewer_id: string;
}

/** The settings the engine takes. The kit reads three of them; the rest go through as given. */
export interface EngineSettings {
  icd710?: boolean;
  archival?: boolean;
  mode?: NativeDeploymentMode;
  banner_style?: NativeBannerBasis;
  [name: string]: unknown;
}

/** A text to write over `[start, end)` of the reviewed text, for the finding or artifact `id`. */
export interface TextEdit {
  id: string;
  start: number;
  end: number;
  text: string;
}

/** An edit once it is in: where its text stands now, and what stood there before, so it can be taken back. */
export interface WrittenEdit extends TextEdit {
  was: string;
}

export interface ReviewRequest {
  text: string;
  document: EngineDocument;
  settings?: EngineSettings;
  state: State;
  /** The last review of this document, so a card keeps its id and an answer its question. */
  previous?: Review | null;
  /** What `write()` put in since that review. */
  written?: readonly WrittenEdit[];
  /** The ids of which only a part went in. */
  partly?: readonly string[];
  /** How many log lines the text takes in; the rest are still to be written. All of them when left out. */
  taken?: number;
}

/** `[start, end)` in UTF-8 bytes. */
export type Span = { start: number; end: number };
/** The foot of the first page: above its banner line when it has one there, else after its last words. */
export type CabPlace = { at: number; above: boolean };

/** One marking or place a card is about, kept so the next review can find it again. */
interface Mark {
  id: string;
  key: string;
  start: number;
  end: number;
  words: string;
}

export interface Review {
  text: string;
  doc: Doc;
  /** What the host is about to send, for `host.currentBasis`. Null when the text has since changed. */
  currentBasis: EvaluationBasis | null;
  /** The tokens of the acts this review took in, for `host.confirmedWrites`. */
  confirmedWrites: string[];
  /** How many log lines this review took in, for `update({ linted })`. */
  linted: number;
  /** What applying each finding or artifact writes, by id. */
  edits: Record<string, TextEdit[]>;
  /** Where a marking the person types for a question goes, by the question's id. An empty span is a place to insert. */
  places: Record<string, Span[]>;
  /** Where an authority block goes when the person fills one in. */
  cab: CabPlace;
  /** The ids whose edits Marque is sure of: a host may offer to put them all in at once. */
  sure: string[];
  /** Kept for the next review. */
  marks: Mark[];
  next: number;
  written: WrittenEdit[];
  /** The acts whose text is in the document, each with how many edits it made. */
  done: { id: string; token: string; edits: number }[];
}

const MAX_BYTES = 64 * 1024 * 1024;
const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { ignoreBOM: true });

/** A text addressed by UTF-8 byte offsets. */
class Bytes {
  readonly all: Uint8Array;
  constructor(text: string) {
    this.all = encoder.encode(text);
  }
  slice(start: number, end: number): string {
    return decoder.decode(this.all.subarray(start, end));
  }
}

const spanOf = (s: { start: string; end: string }): Span => ({ start: Number(s.start), end: Number(s.end) });
const within = (inner: Span, outer: Span): boolean => inner.start >= outer.start && inner.end <= outer.end;
const overlaps = (a: Span, b: Span): boolean => a.start < b.end && b.start < a.end;

/** At one place, a whole line goes in above, then what goes into the line there, then a change to that text. */
const rank = (e: Span & { text: string }): number => (e.start < e.end ? 2 : e.text.endsWith('\n') ? 0 : 1);
/** The order given is kept between two alike. */
const inOrder = <T extends Span & { text: string }>(edits: readonly T[]): T[] =>
  edits.toSorted((a, b) => a.start - b.start || rank(a) - rank(b));

/** Put edits into a text. One that overlaps an earlier one is left out, so `written` says what went in. */
export function applyEdits(text: string, edits: readonly TextEdit[]): { text: string; written: WrittenEdit[] } {
  const bytes = new Bytes(text);
  const written: WrittenEdit[] = [];
  let out = '';
  let at = 0;
  let length = 0;
  const put = (s: string): void => {
    out += s;
    length += encoder.encode(s).length;
  };
  for (const e of inOrder(edits)) {
    if (e.start < at || e.end > bytes.all.length) continue;
    put(bytes.slice(at, e.start));
    const start = length;
    put(e.text);
    written.push({ id: e.id, start, end: length, text: e.text, was: bytes.slice(e.start, e.end) });
    at = e.end;
  }
  put(bytes.slice(at, bytes.all.length));
  return { text: out, written };
}

/**
 * Where a span of the last text stands in this one, or null when it was edited or can't be told. With the edits
 * that made the change the answer is exact; otherwise only what stands before the first difference or after the
 * last one is sure, and where whole lines came or went, only a place whose own line is still there.
 */
function moves(from: Bytes, to: Bytes, written: readonly WrittenEdit[]): (s: Span) => Span | null {
  const edits = written
    .map((w) => ({ ...w, length: encoder.encode(w.was).length }))
    .toSorted((a, b) => a.start - b.start);
  const grown = edits.reduce((n, e) => n + (e.end - e.start) - e.length, 0);
  if (edits.length && from.all.length + grown === to.all.length)
    return (s) => {
      let shift = 0;
      for (const e of edits) {
        const start = e.start - shift;
        const end = start + e.length;
        if (end <= s.start && !(start === end && start === s.end)) shift += e.end - e.start - e.length;
        else if (start < s.end) return start === s.start && end === s.end ? { start: e.start, end: e.end } : null;
      }
      return { start: s.start + shift, end: s.end + shift };
    };
  const [a, b] = [from.all, to.all];
  const max = Math.min(a.length, b.length);
  let head = 0;
  while (head < max && a[head] === b[head]) head++;
  let tail = 0;
  while (tail < max && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail++;
  const shift = b.length - a.length;
  const kept = Math.min(tail, max - head);
  const inLine = !a.subarray(head, a.length - kept).some(breaks) && !b.subarray(head, b.length - kept).some(breaks);
  return (s) => {
    const later = s.start >= a.length - tail ? { start: s.start + shift, end: s.end + shift } : null;
    if (inLine) return s.end <= head ? s : later;
    // Lines came or went, and two can start alike. A place holds only with the whole line after it.
    const rest = a.subarray(s.end).findIndex(breaks);
    const same = (rest < 0 ? a.length : s.end + rest) <= head ? s : null;
    return same && later && shift ? null : (same ?? later);
  };
}
const breaks = (byte: number): boolean => byte === 0x0a || byte === 0x0c || byte === 0x0d;

const NEEDS: readonly NeedsPerson[] = ['none', 'optional', 'required'];
const BLOCKS: readonly Blocks[] = ['never', 'finalize', 'now'];
const most = <T>(order: readonly T[], values: readonly T[]): T =>
  values.reduce((a, b) => (order.indexOf(b) > order.indexOf(a) ? b : a), order[0]!);

/** What a row asks for once it joins a card. A row the engine gives no attention is still open until it is fixed. */
const attention = (rows: readonly NativeMarkingFinding[]): { needs_person: NeedsPerson; blocks: Blocks } => ({
  needs_person: most(NEEDS, ['optional', ...rows.map((r) => r.attention?.needs_person ?? 'optional')]),
  blocks: most(BLOCKS, ['never', ...rows.map((r) => r.attention?.blocks ?? 'never')]),
});

const sentences = (rows: readonly NativeMarkingFinding[]): string =>
  [...new Set(rows.map((r) => r.says.text))].join(' ');
/** What a card made from these rows says, with the first passage of the manual that any of them rests on. */
const said = (rows: readonly NativeMarkingFinding[], text = sentences(rows)): Says => {
  const citation = rows.find((r) => r.citation)?.citation;
  return { text, ...(citation ? { citation } : {}) };
};
const held = (rows: NativeMarkingFinding['asks']): string => {
  const items = rows?.items ?? [];
  const list = items.map((i) => i.value).join(', ');
  return items.every((i) => i.kind === 'owner') ? `information from ${list}` : `${list} information`;
};

/** What an answer means to the engine, carried on the reading the person picks. */
type Asserts =
  | { says: 'holds' | 'drops'; at: string }
  | { says: 'present' | 'absent' }
  | { says: 'sign_off' }
  | { says: 'not_marking' };

/** A question on its way to a card: the readings, and the row each one answers. */
interface Question {
  finding: FindingView;
  /** Where a typed marking goes. */
  places: Span[];
  rows: Map<string, NativeMarkingFinding>;
}

const LIST_LEAD = /^(?:\(?\d{1,3}[.)]|[-*•])[ \t]+/;
const PORTION: AskField = { type: 'marking', format: 'portion', hint: '(S//NF)' };
const BANNER: AskField = { type: 'marking', format: 'banner', hint: 'SECRET//NOFORN' };
const reading = (text: string, asserts: Asserts): Reading => ({ reading: text, asserts: { ...asserts } });
/** A text that hides a foreign owner is not one to write: a person types it. */
const hides = (text: string): boolean => text.includes(NATIVE_MASK);
/** Whether the findings speak of an owner the page conceals. Their card doesn't quote the marking, which may name it. */
const namesConcealed = (rows: readonly NativeMarkingFinding[]): boolean => rows.some((r) => hides(r.says.text));
const LEAVE_IT = reading('I checked it. Leave it as it is written.', { says: 'sign_off' });

const CAB_LABEL: Record<NativeAuthorityLine, string> = {
  classified_by: 'Classified By',
  derived_from_or_reason: 'Derived From',
  declassify_on: 'Declassify On',
};
const CAB_FIELD: Record<NativeAuthorityLine, string> = {
  classified_by: 'classified_by',
  derived_from_or_reason: 'derived_from',
  declassify_on: 'declassify_on',
};
const CAB = 'authority-block';

const WITHHELD: Record<NonNullable<NativeProposals['withheld']>, string> = {
  processing_limit:
    'Marque offers no corrections, because this text takes too much work to check whole. Check it in smaller pieces.',
  hides_a_marking:
    'Marque offers no corrections here. With them in place, it could no longer read another marking. Correct the text by hand, then check again.',
};

type AnyAnswer = NativeHoldAnswer | NativeUsInformationAnswer;
/**
 * Whether the engine took exactly the answers it was sent, or with `some`, none but those. `placed` compares the
 * marking each is about too. An owner the page conceals comes back masked.
 */
function sameAnswers(took: readonly AnyAnswer[], sent: readonly AnyAnswer[], placed: boolean, some = false): boolean {
  const left = [...sent];
  const masked = (a: AnyAnswer): boolean => 'item' in a && a.item.value === NATIVE_MASK;
  const same = (a: AnyAnswer, b: AnyAnswer): boolean =>
    a.answer === b.answer &&
    (!placed || a.scope_id === b.scope_id) &&
    (!('item' in a) || ('item' in b && a.item.kind === b.item.kind && (masked(a) || a.item.value === b.item.value)));
  // Those that name their item are matched first, so a masked one takes only what is left.
  for (const a of [...took].sort((x, y) => Number(masked(x)) - Number(masked(y)))) {
    const at = left.findIndex((b) => same(a, b));
    if (at < 0) return false;
    left.splice(at, 1);
  }
  return some || left.length === 0;
}

/** Whether a marking as the engine quotes it is this text. A hidden part has no letters, and stands for any. */
function reads(quoted: NativeProposals['portions'][number]['marking']['marking'], text: string): boolean {
  const parts = quoted.layers.flatMap((l) => l.tokens.map((t) => (t.mask && !t.t ? null : t.t)));
  if (!parts.includes(null)) return parts.join('') === text;
  const known = parts.map((t) => (t === null ? '[^]*' : t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  return new RegExp(`^${known.join('')}$`).test(text);
}

/**
 * Refuse a pair of replies unless both are about this request: this document and revision, these settings, these
 * answers and these bytes. A reply made for something else can look sound on its own, and its corrections would then be
 * written over the wrong text, or its verdict stand for an answer the engine never took.
 *
 * Four of the reply's lists (`repairs`, `authority`, `banner_edges` and a banner's `lines`) say nothing about what they
 * were made for. The portions and banners that came with them speak for the whole reply, so with none of those the
 * lists are refused too.
 *
 * Last, both must repeat the name this one request was given (`ask`). That covers what a reply does not say it was
 * made for, such as the system's highest level.
 */
function answersThis(
  request: ReviewRequest,
  { sent, ask }: Sent,
  checked: NativeCheck,
  offered: NativeProposals,
): void {
  const { document, settings } = request;
  const bytes = new Bytes(request.text);
  const refuse = (what: string): never => {
    throw new Error(`Marque's reply was made for ${what}, so it is not shown. Check the document again.`);
  };
  const ours = (b: EngineDocument): boolean =>
    (['chain_id', 'source_id', 'revision_id', 'contribution_id', 'viewer_id'] as const).every(
      (k) => b[k] === document[k],
    );
  const { source_id, revision_id, contribution_id } = document;
  const from = canon([{ source_id, revision_id, contribution_id }]);
  const under = (p: { icd710_default: boolean; mode?: string; banner_basis?: string }): boolean =>
    p.icd710_default === (settings?.icd710 ?? true) &&
    p.mode === settings?.mode &&
    p.banner_basis === settings?.banner_style;
  const { findings, readiness } = checked;
  const views = [...offered.portions.map((p) => p.marking), ...offered.banners.map((b) => b.banner)];

  if (!ours(findings.binding) || !views.every((v) => ours(v.binding))) refuse('another version of the document');
  if (readiness.basis && canon(readiness.basis.source_revisions) !== from) refuse('another version of the document');
  if (
    findings.mode !== settings?.mode ||
    (readiness.basis &&
      (!under(readiness.basis.policy) || readiness.basis.policy.archival !== (settings?.archival ?? false))) ||
    !views.every((v) => under(v.basis.policy))
  )
    refuse('other settings');

  // Text that is not a marking, and a repair, each change the numbers the engine gives its markings. Then only what
  // was answered can be compared, not where.
  const placed = sent.not_markings.length === 0;
  const repaired = offered.repairs.length > 0;
  const took = findings.answers;
  const us = sent.us_information;
  if (
    !sameAnswers(took, sent.answers, placed) ||
    (readiness.basis && canon(readiness.basis.answers) !== canon(took)) ||
    !sameAnswers(findings.us_information ?? [], us, placed)
  )
    refuse('other answers');
  for (const { answers = [] } of views)
    // The corrections leave out an answer about a marking that has to be put right first.
    if (!sameAnswers(answers, sent.answers, placed && !repaired, repaired)) refuse('other answers');
  for (const { marking } of offered.portions) {
    const given = us.filter((a) => !placed || repaired || a.scope_id === marking.binding.scope_id);
    const said = marking.us_information;
    if (said ? !given.some((a) => a.answer === said) : placed && !repaired && given.length) refuse('other answers');
  }

  const loose = [...offered.repairs, ...offered.authority, ...offered.banner_edges];
  if (loose.length && !views.length) refuse('another version of the document');
  const spans = [...loose, ...offered.portions, ...offered.banners.flatMap((b) => b.lines)].map((x) => spanOf(x.span));
  if (spans.some((s) => s.start > s.end || s.end > bytes.all.length)) refuse('another version of the document');
  for (const { span, marking } of offered.portions) {
    const { start, end } = spanOf(span);
    if (!reads(marking.marking, bytes.slice(start, end))) refuse('another version of the document');
  }

  if (checked.ask !== ask || offered.ask !== ask) refuse('another check');
}

/** Read one answer from the engine into places, ids and cards. */
class Reader {
  readonly request: ReviewRequest;
  readonly checked: NativeCheck;
  readonly offered: NativeProposals;
  private readonly earlier: readonly Mark[];
  readonly bytes: Bytes;
  readonly marks: Mark[] = [];
  readonly findings: FindingView[] = [];
  readonly questions = new Map<string, Question>();
  readonly edits: Record<string, TextEdit[]> = {};
  readonly sure: string[] = [];
  next: number;
  private readonly taken = new Set<string>();
  private readonly grouped = new Set<NativeMarkingFinding>();
  private readonly pages: number[] = [];
  private places: Span[] = [];
  private readonly moved: ((s: Span) => Span | null) | null;

  constructor(
    request: ReviewRequest,
    sent: Sent,
    checked: NativeCheck,
    offered: NativeProposals,
    earlier: readonly Mark[],
  ) {
    // Here, so that no card and no edit can come from a reply that wasn't held to its request.
    answersThis(request, sent, checked, offered);
    this.request = request;
    this.checked = checked;
    this.offered = offered;
    this.earlier = earlier;
    this.bytes = new Bytes(request.text);
    this.bytes.all.forEach((b, i) => b === 0x0c && this.pages.push(i));
    this.next = request.previous?.next ?? 1;
    this.moved = request.previous ? moves(new Bytes(request.previous.text), this.bytes, request.written ?? []) : null;
  }

  /** The page a place is on, counted from 1. */
  page(at: number): number {
    return this.pages.filter((p) => p < at).length + 1;
  }
  pageSpan(page: number): Span {
    return { start: page === 1 ? 0 : this.pages[page - 2]! + 1, end: this.pages[page - 1] ?? this.bytes.all.length };
  }

  /** The id of the card at a place: the one it had, or a new one. */
  id(key: string, s: Span): string {
    const words = this.bytes.slice(s.start, s.end);
    // An earlier ask of this same text already gave the place its id.
    const here = this.earlier.find((m) => m.key === key && m.start === s.start && m.end === s.end);
    const free = (this.request.previous?.marks ?? []).filter((m) => m.key === key && !this.taken.has(m.id));
    const same = free.find((m) => this.moved?.(m)?.start === s.start);
    // Lost in an edit: only words that stand once on both sides are known to be the same ones.
    const lost = free.filter((m) => m.words === words && !this.moved?.(m));
    const mark = same ?? (words && lost.length === 1 && this.once(words) ? lost[0] : undefined);
    const id = here?.id ?? mark?.id ?? `${key.split(' ')[0]}-${this.next++}`;
    this.taken.add(id);
    this.marks.push({ id, key, ...s, words });
    return id;
  }
  private once(words: string): boolean {
    const { text } = this.request;
    return text.indexOf(words) === text.lastIndexOf(words);
  }

  /** The whole marking a finding is in: its portion or banner line, else the parentheses or line around it. */
  whole(s: Span): Span {
    const known = [
      ...this.offered.portions.map((p) => spanOf(p.span)),
      ...this.offered.repairs.map((r) => spanOf(r.span)),
      ...this.offered.banners.flatMap((b) => b.lines.map((l) => spanOf(l.span))),
    ].find((p) => within(s, p));
    if (known) return known;
    const { all } = this.bytes;
    let start = s.start;
    while (start > 0 && all[start] !== 0x28 && all[start - 1] !== 0x0a && all[start - 1] !== 0x0c) start--;
    let end = s.end;
    while (end < all.length && all[end - 1] !== 0x29 && all[end] !== 0x0a && all[end] !== 0x0d && all[end] !== 0x0c)
      end++;
    return all[start] === 0x28 && all[end - 1] === 0x29 ? { start, end } : s;
  }

  anchor(s: Span): Anchor {
    const n = this.places.findIndex((p) => p.start <= s.start && s.start < Math.max(p.end, p.start + 1));
    const span: [number, number] = [s.start, s.end];
    return n < 0 ? { kind: 'page', page: this.page(s.start), span } : { kind: 'span', portion: n + 1, span };
  }

  /** The marking as written: the engine's own reading of it, or the bare text where it gave none. */
  written(s: Span): MarkingInput {
    const portion = this.offered.portions.find((p) => spanOf(p.span).start === s.start && spanOf(p.span).end === s.end);
    return portion?.marking.marking ?? { text: this.bytes.slice(s.start, s.end) };
  }

  read(): void {
    const rows = this.checked.findings.items;
    const missing = rows.filter((r) => r.template === 'missing_portion_mark');
    const critical = rows.filter((r) => r.severity === 'critical');
    const unread = rows.filter((r) => r.template === 'unread' && r.lane === 'portion');
    const seen = new Map<number, Span>();
    for (const s of [
      ...this.offered.portions.map((p) => spanOf(p.span)),
      ...this.offered.repairs.map((r) => spanOf(r.span)).filter((s) => !this.fillsLine(s)),
      ...[...critical, ...unread].map((r) => this.whole(spanOf(r.anchor.span))),
      ...missing.map((r) => ({ start: Number(r.anchor.span.start), end: Number(r.anchor.span.start) })),
    ])
      seen.set(s.start, s);
    this.places = [...seen.values()].toSorted((a, b) => a.start - b.start);

    const left = new Set(rows);
    const take = (test: (r: NativeMarkingFinding) => boolean): NativeMarkingFinding[] => {
      const got = [...left].filter(test);
      got.forEach((r) => left.delete(r));
      return got;
    };
    // A page that must have a banner line and has none is the banner's own card.
    const bare = this.checked.readiness.missing_pieces.flatMap((m) =>
      m.piece === 'page_banner' ? [this.page(Number(m.start ?? 0))] : [],
    );
    take((r) => r.template === 'no_banner' && bare.includes(this.page(Number(r.anchor.span.start))));
    this.pageQuestions(take);
    for (const r of take((x) => x.asks !== null)) this.rowQuestion(r);
    // The engine asks about an owner the page conceals without naming it. Where it offers a line to write instead, that
    // line's own card says so; anywhere else the person types the marking.
    const offers = this.offered.banners.flatMap((b) => b.lines).filter((l) => l.becomes && !hides(l.becomes));
    for (const r of take(
      (x) =>
        (x.template === 'names_extra_owners' || x.template === 'portion_may_hold_owners') &&
        hides(x.says.text) &&
        !offers.some((l) => overlaps(spanOf(l.span), spanOf(x.anchor.span))),
    ))
      this.concealed(this.whole(spanOf(r.anchor.span)), [r]);
    for (const r of take((x) => x.severity === 'critical')) this.critical(r);
    const asked = [...this.questions.values()].flatMap((q) => q.places);
    const masked = [...this.offered.repairs, ...this.offered.banners.flatMap((b) => b.lines)].filter((x) =>
      hides(x.becomes ?? ''),
    );
    for (const x of masked) {
      const at = spanOf(x.span);
      if (!asked.some((p) => overlaps(p, at)))
        this.concealed(
          at,
          take((r) => overlaps(at, spanOf(r.anchor.span))),
        );
    }
    for (const x of this.offered.repairs) {
      const at = spanOf(x.span);
      if (x.change === 'needs_person' && !masked.includes(x) && !asked.some((p) => overlaps(p, at)))
        this.damaged(
          at,
          (x.choices ?? [x.becomes]).filter((text) => !hides(text)),
          take((r) => r.lane === 'portion' && overlaps(at, spanOf(r.anchor.span))),
        );
    }
    const repaired = this.offered.repairs.map((r) => spanOf(r.span));
    for (const r of take((x) => x.template === 'unread' && !repaired.some((s) => overlaps(s, spanOf(x.anchor.span)))))
      this.unread(r);
    for (const r of take(
      (x) => x.lane === 'portion' && x.template !== 'unread' && x.attention?.needs_person === 'required',
    ))
      this.typed(r);
    this.corrections(take);
    // The card the person answered already says what this text is.
    const settled = (this.checked.readiness.not_markings ?? []).map(spanOf);
    for (const r of left) if (!settled.some((s) => overlaps(s, spanOf(r.anchor.span)))) this.plain(r);
    this.notes();
    this.findings.sort((a, b) => (a.anchor?.span?.[0] ?? -1) - (b.anchor?.span?.[0] ?? -1));
  }

  private question(
    template: string,
    s: Span,
    q: { kind: string; text: string; says: Says; options: Reading[]; field: AskField },
    at: { needs_person: NeedsPerson; blocks: Blocks },
    places: Span[] = [s],
    as_written: MarkingInput | null = hides(q.says.text) ? null : this.written(s),
  ): Question {
    const finding: FindingView = {
      id: this.id(`${template} ${q.kind}`, s),
      rule: { scheme: 'capco', predicate: template },
      anchor: this.anchor(s),
      marking: { as_written, shape: s.start === s.end ? 'absent' : 'recognized' },
      says: { ...q.says, template },
      outcome: { kind: 'needs_fact', result: null },
      asks: { kind: q.kind, text: q.text, options: q.options, field: q.field, free_answer: true },
      ...at,
    };
    const made: Question = { finding, places, rows: new Map() };
    this.questions.set(finding.id, made);
    this.findings.push(finding);
    return made;
  }

  /**
   * One question a page for what its banner carries and no portion does. The engine asks it of every banner line and
   * every portion, and one answer settles them all, so the person sees it once, with every answer there is.
   */
  private pageQuestions(take: (test: (r: NativeMarkingFinding) => boolean) => NativeMarkingFinding[]): void {
    for (;;) {
      const first = this.checked.findings.items.find(
        (r) => r.asks?.answer === 'drops' && !this.grouped.has(r) && this.grouped.add(r),
      );
      if (!first) return;
      const items = (r: NativeMarkingFinding): string => JSON.stringify(r.asks?.items);
      const page = this.page(Number(first.anchor.span.start));
      const same = take(
        (r) => r.asks !== null && items(r) === items(first) && this.page(Number(r.anchor.span.start)) === page,
      );
      same.forEach((r) => this.grouped.add(r));
      const lines = same.filter((r) => r.asks?.answer === 'drops').map((r) => spanOf(r.anchor.span));
      const what = held(first.asks);
      const rows = new Map<string, NativeMarkingFinding>();
      const options = [reading(`No portion on this page holds ${what}.`, { says: 'drops', at: 'page' })];
      rows.set('page', first);
      for (const r of same.filter((x) => x.asks?.answer === 'holds')) {
        const s = this.whole(spanOf(r.anchor.span));
        const at = this.id('holds', s);
        rows.set(at, r);
        options.push(
          reading(`Paragraph ${this.anchor(s).portion ?? '?'}, ${this.bytes.slice(s.start, s.end)}, holds it.`, {
            says: 'holds',
            at,
          }),
        );
      }
      const made = this.question(
        first.template,
        lines[0]!,
        {
          kind: `holds ${items(first)}`,
          text: `Does a portion on this page hold ${what}?`,
          says: said(same, first.says.text),
          options,
          field: BANNER,
        },
        attention([first]),
        lines,
      );
      rows.forEach((r, at) => made.rows.set(at, r));
    }
  }
  private rowQuestion(r: NativeMarkingFinding): void {
    const s = this.whole(spanOf(r.anchor.span));
    const field = r.asks?.answer === 'drops' ? BANNER : PORTION;
    const q =
      r.asks?.answer === 'present_or_absent'
        ? {
            kind: 'us_information',
            text: 'Does this portion hold information the United States produced on its own?',
            options: [
              reading('Yes. It holds U.S. information.', { says: 'present' }),
              reading('No. It holds only foreign information.', { says: 'absent' }),
            ],
          }
        : {
            kind: `holds ${JSON.stringify(r.asks?.items)}`,
            text: `Does this portion hold ${held(r.asks)}?`,
            options: [reading(`Yes. This portion holds ${held(r.asks)}.`, { says: 'holds', at: 'row' })],
          };
    this.question(r.template, s, { ...q, says: said([r]), field }, attention([r])).rows.set('row', r);
  }

  private critical(r: NativeMarkingFinding): void {
    const s = this.whole(spanOf(r.anchor.span));
    // In Sentry mode nobody is there to say so, and the engine refuses it.
    const options =
      this.request.settings?.mode === 'sentry'
        ? []
        : [reading('No. This text only describes a marking.', { says: 'not_marking' })];
    this.question(
      r.template,
      s,
      { kind: 'not_marking', text: 'Is this a marking?', says: said([r]), options, field: PORTION },
      attention([r]),
    ).rows.set('row', r);
  }

  /** A marking Marque could not read holds the document (MD-0012) until someone looks at it or rewrites it. */
  private unread(r: NativeMarkingFinding): void {
    const s = spanOf(r.anchor.span);
    const whole = this.whole(s);
    this.question(
      r.template,
      whole,
      {
        kind: 'sign_off',
        text: 'What should this marking say?',
        says: said([r]),
        options: [LEAVE_IT],
        field: PORTION,
      },
      this.unreadAttention(),
    ).rows.set('row', r);
  }
  private unreadAttention(): { needs_person: NeedsPerson; blocks: Blocks } {
    return { needs_person: 'required', blocks: this.checked.readiness.status === 'ready' ? 'never' : 'finalize' };
  }

  /**
   * A marking Marque can only guess at, even when it has one guess: the person picks one, or types it. Where the engine
   * could not read the marking as it stands, it holds the document like any other unread one, and can be left as it is.
   */
  private damaged(s: Span, choices: readonly string[], rows: readonly NativeMarkingFinding[]): void {
    const unread = rows.filter((r) => r.template === 'unread');
    const made = this.question(
      rows.find((r) => r.template === 'damaged_marking')?.template ?? rows[0]?.template ?? 'repair',
      s,
      {
        kind: 'portion_marking',
        text: 'What should this marking say?',
        says: said(
          rows,
          sentences(rows) || 'This marking is not written correctly, and Marque can only guess what it should say.',
        ),
        options: [
          ...choices.map((text) => ({ reading: 'Write it this way.', result: { text } })),
          ...(unread.length ? [LEAVE_IT] : []),
        ],
        field: this.fieldAt(s),
      },
      unread.length ? this.unreadAttention() : { ...attention(rows), needs_person: 'required' },
    );
    // Leaving it signs off every part of it the engine could not read.
    unread.forEach((r, i) => made.rows.set(i ? `row ${i}` : 'row', r));
  }

  /**
   * A marking whose correction would name an owner that its page conceals. The engine sends `█` in place of the owner,
   * so there is no text to offer: the person types the marking. The card doesn't quote the old one, which names it.
   */
  private concealed(s: Span, rows: readonly NativeMarkingFinding[]): void {
    const unread = rows.filter((r) => r.template === 'unread');
    const made = this.question(
      rows[0]?.template ?? 'concealed_owner',
      s,
      {
        kind: 'portion_marking',
        text: 'What should this marking say?',
        says: said(
          rows,
          [
            sentences(rows),
            "Marque can't write this marking for you without naming an owner that this page conceals. Type the whole marking.",
          ]
            .filter(Boolean)
            .join(' '),
        ),
        options: unread.length ? [LEAVE_IT] : [],
        field: this.fieldAt(s),
      },
      unread.length ? this.unreadAttention() : { ...attention(rows), needs_person: 'required' },
      [s],
      null,
    );
    unread.forEach((r, i) => made.rows.set(i ? `row ${i}` : 'row', r));
  }
  /** A banner line has its line to itself and no parentheses around it; a portion marking starts a paragraph. */
  private fillsLine(s: Span): boolean {
    const { all } = this.bytes;
    const edge = (b: number | undefined): boolean => b === undefined || b === 0x0a || b === 0x0d || b === 0x0c;
    return all[s.start] !== 0x28 && edge(all[s.start - 1]) && edge(all[s.end]);
  }
  private fieldAt(s: Span): AskField {
    return this.fillsLine(s) ? BANNER : PORTION;
  }

  /** Only the author knows the answer: they type the marking. */
  private typed(r: NativeMarkingFinding): void {
    const span = spanOf(r.anchor.span);
    if (r.template === 'missing_portion_mark') {
      // The mark goes after a list number or a bullet, as `4. (S) …` does.
      const lead = LIST_LEAD.exec(this.bytes.slice(span.start, span.end))?.[0] ?? '';
      const at = span.start + encoder.encode(lead).length;
      const place = { start: at, end: at };
      this.question(
        r.template,
        { start: span.start, end: span.start },
        {
          kind: 'portion_marking',
          text: 'What portion marking does this text need?',
          says: said([r]),
          options: [],
          field: PORTION,
        },
        attention([r]),
        [place],
        null,
      );
      return;
    }
    const s = this.whole(span);
    const fix = this.offered.portions.find((p) => spanOf(p.span).start === s.start && p.change !== 'none');
    const result = fix && this.proposal(fix.marking.proposed);
    this.question(
      r.template,
      s,
      {
        kind: 'portion_marking',
        text: 'What should this portion marking say?',
        says: said([r]),
        options: result ? [{ reading: 'Write it as Marque corrected it.', result }] : [],
        field: PORTION,
      },
      attention([r]),
    );
  }

  private proposal(p: NativeProposals['portions'][number]['marking']['proposed']): MarkingInput | null {
    // A masked owner has no text to write.
    return p.outcome === 'generated' && !hides(p.text) ? { text: p.text, layers: p.layers, masks: [] } : null;
  }

  private corrections(take: (test: (r: NativeMarkingFinding) => boolean) => NativeMarkingFinding[]): void {
    const asked = [...this.questions.values()].filter((q) => q.finding.asks?.kind !== 'us_information');
    const busy = (s: Span): boolean => asked.some((q) => q.places.some((p) => overlaps(p, s)));
    const add = (key: string, s: Span, becomes: MarkingInput, sure: boolean, fallback: string): void => {
      // An offer of what is already written would never be done.
      if (busy(s) || hides(becomes.text) || becomes.text === this.bytes.slice(s.start, s.end)) return;
      const rows = take((r) => {
        const at = spanOf(r.anchor.span);
        return s.start === s.end
          ? r.template === 'no_banner_at_edge' && this.page(at.start) === this.page(s.start)
          : overlaps(at, s) || within(at, s);
      });
      const id = this.id(key, s);
      const lost = key === 'authority' && !sure;
      this.findings.push({
        id,
        rule: { scheme: 'capco', predicate: rows[0]?.template ?? key },
        anchor: this.anchor(s),
        marking: {
          as_written: s.start === s.end || namesConcealed(rows) ? null : this.written(s),
          shape: 'recognized',
        },
        says: {
          ...said(rows),
          text: [
            sentences(rows) || fallback,
            ...(lost
              ? [
                  'Write the value here now in the source list first, beside its source. Applying this removes it from the line.',
                ]
              : []),
          ].join(' '),
          template: rows[0]?.template ?? key,
        },
        outcome: { kind: 'generated', result: { ...becomes, text: becomes.text.trim() } },
        asks: null,
        ...attention(rows),
      });
      this.edits[id] = [{ id, ...s, text: becomes.text }];
      if (sure) this.sure.push(id);
    };
    for (const r of this.offered.repairs)
      add(
        'repair',
        spanOf(r.span),
        { text: r.becomes },
        r.change === 'sure',
        'Marque could not read this marking as written. This is how it should be written.',
      );
    for (const p of this.offered.portions) {
      const result = this.proposal(p.marking.proposed);
      if ((p.change === 'sure' || p.change === 'needs_person') && result)
        add(
          'portion',
          spanOf(p.span),
          result,
          p.change === 'sure',
          'This is how this portion marking should be written.',
        );
    }
    // The lines to add come first: a line and its missing copy each keep their own sentence.
    for (const e of this.offered.banner_edges)
      add(
        'edge',
        spanOf(e.span),
        { text: e.becomes },
        e.change === 'sure',
        'A page needs the same banner line at its top and bottom.',
      );
    for (const b of this.offered.banners)
      for (const l of b.lines)
        if (l.becomes !== undefined)
          add(
            'banner',
            spanOf(l.span),
            { text: l.becomes },
            l.change === 'sure',
            'This is how this banner line should be written.',
          );
    for (const e of this.offered.authority)
      add(
        'authority',
        spanOf(e.span),
        { text: e.becomes },
        e.change === 'sure',
        'This is how this line should be written.',
      );
  }

  /** A finding with nothing to press: the person reads it and edits the document. */
  private plain(r: NativeMarkingFinding): void {
    const span = spanOf(r.anchor.span);
    const s = this.whole(span);
    // A banner finding that stands on no banner line is about its page, not the portion it starts at.
    const quoted =
      r.lane === 'portion' ||
      (r.lane === 'banner' && this.offered.banners.some((b) => b.lines.some((l) => within(s, spanOf(l.span)))));
    this.findings.push({
      id: this.id(r.template, span),
      rule: { scheme: 'capco', predicate: r.template },
      anchor: quoted ? this.anchor(span) : { kind: 'page', page: this.page(span.start), span: [span.start, span.end] },
      ...(quoted && s.end - s.start <= 200
        ? { marking: { as_written: namesConcealed([r]) ? null : this.written(s), shape: 'recognized' } }
        : {}),
      says: { ...said([r]), template: r.template },
      outcome: { kind: r.attention?.outcome === 'covered_by' ? 'covered_by' : 'withheld', result: null },
      asks: null,
      ...attention([r]),
    });
  }

  /** What is true of the whole document. */
  private notes(): void {
    const { items, limits, turned_off } = this.checked.findings;
    const note = (id: string, text: string, blocks: Blocks = 'never', at?: Span): void => {
      this.findings.push({
        id: `document-${id}`,
        rule: { scheme: 'capco', predicate: id },
        anchor: at ? this.anchor(at) : { kind: 'document' },
        says: { text, template: id },
        outcome: { kind: 'withheld', result: null },
        asks: null,
        needs_person: 'optional',
        blocks,
      });
    };
    limits?.forEach((l, i) => note(`limit-${i + 1}`, l.says.text, 'finalize', l.span ? spanOf(l.span) : undefined));
    const { withheld } = this.offered;
    // A person is told that the corrections ran out only when there is something to correct.
    const { implied_not_written, missing_pieces } = this.checked.readiness;
    const nothingFound = !items.length && !limits && !turned_off;
    const unneeded =
      withheld === 'processing_limit' &&
      nothingFound &&
      !implied_not_written?.length &&
      !missing_pieces.some((m) => m.piece === 'page_banner');
    if (withheld && !unneeded) note('corrections-withheld', WITHHELD[withheld]);
    if (this.checked.document_date) note('date', this.checked.document_date.says.text);
    if (turned_off)
      note(
        'turned-off',
        turned_off === 1
          ? 'Your settings turn off one finding in this document. It is not shown here.'
          : `Your settings turn off ${turned_off} findings in this document. They are not shown here.`,
      );
  }

  artifacts(): ArtifactView[] {
    const missing = this.checked.readiness.missing_pieces;
    const many = this.offered.banners.length > 1;
    const out: ArtifactView[] = this.offered.banners.map(({ lines, banner }) => {
      const { target } = banner.binding;
      const page = target.level === 'page' ? Number(target.page) : 1;
      const absent =
        !lines.length &&
        missing.some(
          (m) => m.piece === 'page_banner' && (target.level === 'document' || this.page(Number(m.start ?? 0)) === page),
        );
      const { proposed } = banner;
      const line =
        proposed.outcome === 'generated' ? { text: proposed.text, layers: proposed.layers, masks: [] } : null;
      const id = target.level === 'page' ? `banner-page-${page}` : 'banner';
      const writes = absent && line && !hides(line.text);
      if (writes && target.level === 'page') this.edits[id] = this.bannerEdits(id, page, line.text);
      else if (writes && this.pages.length === 0) this.edits[id] = this.bannerEdits(id, 1, line.text);
      const where = many ? `Page ${page}` : 'This page';
      return {
        id,
        kind: 'front_marking',
        scope: target.level,
        state: absent ? 'absent_but_required' : 'present',
        fixability: this.edits[id] ? 'fixable' : 'flag_only',
        placement: absent ? 'the top and bottom of the page' : null,
        derived_value: line,
        says: {
          text: !absent
            ? `${where} leads to this banner line.`
            : line
              ? `${where} has no banner line. A page needs one at its top and bottom. This is the line its portions lead to.`
              : `${where} has no banner line, and Marque can't work one out until every portion marking on it can be read.`,
        },
        needs_person: absent && !line ? 'required' : 'none',
        blocks: absent ? 'finalize' : 'never',
      };
    });
    const cab = missing.find((m) => m.piece === 'authority_block');
    if (cab?.piece === 'authority_block') out.push(this.authorityBlock(cab.lines));
    return out;
  }

  private bannerEdits(id: string, page: number, text: string): TextEdit[] {
    const at = this.pageSpan(page);
    return [
      { id, start: at.start, end: at.start, text: `${text}\n\n` },
      { id, start: this.foot(at), end: this.foot(at), text: `\n\n${text}` },
    ];
  }
  /** Where a page's text ends, before the blank lines that close it. */
  private foot({ start, end }: Span): number {
    while (end > start && this.bytes.all[end - 1]! <= 0x20) end--;
    return end;
  }

  private authorityBlock(lines: readonly NativeAuthorityLine[]): ArtifactView {
    const whole = lines.length === 3;
    const known = typedFields(this.request.state);
    const fields: Record<string, ArtifactField> = {};
    if (whole)
      for (const line of lines) {
        const key = CAB_FIELD[line];
        const value = known[key];
        fields[key] = value
          ? { state: 'known', value, source: 'person' }
          : line === 'declassify_on' && !known.derived_from
            ? { state: 'waiting', waits_on: 'derived_from' }
            : { state: 'blank' };
        if (line === 'declassify_on') fields[key].format = 'YYYYMMDD | event | 25X#/50X#/75X#';
      }
    const names = lines.map((l) => CAB_LABEL[l]);
    return {
      id: CAB,
      kind: 'authority_block',
      scope: 'document',
      state: 'absent_but_required',
      fixability: 'flag_only',
      says: {
        text: whole
          ? 'A classified document needs an authority block. Fill in the lines and Marque writes it on the first page. If you classified this yourself, write the block in the document with a Reason line instead.'
          : `The authority block has no ${names.join(' line and no ')} line. Write ${names.length === 1 ? 'it' : 'them'} in the document.`,
      },
      needs_person: 'required',
      blocks: 'finalize',
      ...(whole ? { fields } : {}),
    };
  }

  /** Where an authority block goes. */
  cab(): CabPlace {
    const page = this.pageSpan(1);
    const foot = this.foot(page);
    const line = this.offered.banners
      .flatMap((b) => b.lines.map((l) => spanOf(l.span)))
      .find((l) => l.end === foot && l.start > page.start);
    return line ? { at: line.start, above: true } : { at: foot, above: false };
  }
}

/**
 * The block the person filled in, once every line has a value. A line changed after the block went in replaces that
 * block. A block Marque didn't write, or that someone has edited since, is left alone.
 */
function cabEdit(reviewed: Review, state: State): TextEdit[] {
  const fields = typedFields(state);
  const lines = Object.entries(CAB_LABEL).map(([line, label]) => [
    label,
    fields[CAB_FIELD[line as NativeAuthorityLine]],
  ]);
  if (lines.some(([, value]) => !value)) return [];
  const text = lines.map(([label, value]) => `${label}: ${value}`).join('\n');
  const put = reviewed.written.findLast((w) => w.id === CAB);
  if (!put && !reviewed.doc.document.artifacts?.some((a) => a.id === CAB)) return [];
  const { start, end, above } = put
    ? { ...put, above: !put.text.startsWith('\n') }
    : { start: reviewed.cab.at, end: reviewed.cab.at, above: reviewed.cab.above };
  return [{ id: CAB, start, end, text: above ? `${text}\n\n` : `\n\n${text}` }];
}

/** The authority block fields the person has typed and not taken back. */
function typedFields(state: State): Record<string, string> {
  const typed: Record<string, string> = {};
  for (const e of state.log)
    if (e.id === CAB)
      for (const [k, v] of Object.entries(e.value?.fields ?? {})) typed[k] = v.replace(/\s+/g, ' ').trim();
  return typed;
}

type Place = { source_id: string; revision_id: string; contribution_id: string; start: string; end: string };
interface Answers {
  answers: NativeSentAnswer<NativeHoldAnswer>[];
  us_information: NativeSentAnswer<NativeUsInformationAnswer>[];
  sign_offs: Place[];
  not_markings: Place[];
}
/** One request: the answers it sent, and the name made up for it. */
interface Sent {
  sent: Answers;
  ask: string;
}

/**
 * Ask the engine about a text and answer for the person whatever they have already answered. Each answer is built
 * from the question as it is asked of this text, never sent back from an older one, so an answer whose marking has
 * changed is asked again.
 */
export async function review(calls: EngineCalls, request: ReviewRequest): Promise<Review> {
  const { text, document, settings, state } = request;
  if (hasUnpairedSurrogate(text)) throw new Error('This text is not valid Unicode, so it was not checked.');
  const sent: Answers = { answers: [], us_information: [], sign_offs: [], not_markings: [] };
  const answered = new Map<string, FindingView>();
  const ask = async (): Promise<Reader> => {
    const name = globalThis.crypto.randomUUID();
    const body = JSON.stringify({
      ask: name,
      document,
      ...(settings ? { settings } : {}),
      ...Object.fromEntries(Object.entries(sent).filter(([, rows]) => rows.length)),
    });
    const [checked, offered] = await Promise.all([calls.check(text, body), calls.proposals(text, body)]);
    const r = new Reader(
      request,
      { sent, ask: name },
      parseNativeCheckJson(checked, MAX_BYTES),
      parseNativeProposalsJson(offered, MAX_BYTES),
      [...marks.values()],
    );
    r.next = Math.max(r.next, next);
    r.read();
    next = r.next;
    r.marks.forEach((m) => marks.set(m.id, m));
    return r;
  };
  const marks = new Map<string, Mark>();
  let next = 0;
  let reader = await ask();
  const taken = request.taken ?? state.log.length;
  // Each answer the engine took in this review. One it no longer asks for is not confirmed again.
  const took = new Set<string>();
  // Settling one question can raise or settle another, so ask again until every answer the person gave is in.
  for (;;) {
    let more = false;
    for (const [id, q] of reader.questions) {
      const e = answered.has(id) ? null : standing(state, q.finding);
      if (!e || !answer(sent, q, e.value?.reading?.asserts as Asserts | undefined, document)) continue;
      answered.set(id, { ...q.finding, asks: null, needs_person: 'none', blocks: 'never' });
      took.add(writeToken(e));
      more = true;
    }
    if (!more) break;
    reader = await ask();
  }
  const artifacts = reader.artifacts();
  const { findings: checked, readiness } = reader.checked;
  const findings = [...answered.values(), ...reader.findings.filter((f) => !answered.has(f.id))].toSorted(
    (a, b) => (a.anchor?.span?.[0] ?? -1) - (b.anchor?.span?.[0] ?? -1),
  );
  const open = [...findings, ...artifacts].filter(
    (x) => x.blocks !== 'never' && (x.needs_person !== 'none' || x.kind === 'front_marking'),
  );
  const { source_id: sourceId, revision_id: revisionId, contribution_id: contributionId } = document;
  const whole = (p: Place): Place | undefined => readiness.not_markings?.find((n) => within(spanOf(p), spanOf(n)));
  const left = sent.not_markings.map(whole);
  const currentBasis =
    readiness.basis && left.every((n) => n !== undefined)
      ? outgoingDocumentBasis(
          {
            parts: [{ sourceId, revisionId, contributionId }],
            policy: {
              icd710Default: settings?.icd710 ?? true,
              archival: settings?.archival ?? false,
              mode: settings?.mode,
              bannerBasis: settings?.banner_style,
            },
            // The engine lists the answers it took under this text's own numbers.
            answers: checked.answers,
            signedOffUnread: sent.sign_offs,
            notMarkings: left,
          },
          readiness.basis.declarations,
        )
      : null;
  const moved = request.previous
    ? moves(new Bytes(request.previous.text), reader.bytes, request.written ?? [])
    : () => null;
  const written = [
    ...(request.previous?.written ?? []).flatMap((w) => {
      const at = moved(w);
      return at && !request.written?.some((n) => n.id === w.id) ? [{ ...w, ...at }] : [];
    }),
    ...(request.written ?? []),
  ];
  // An act is confirmed while everything it wrote still stands. Once some of that is gone, only a new write confirms it.
  const stands = (id: string, edits: number): boolean => {
    const own = written.filter((w) => w.id === id);
    return own.length === edits && own.every((w) => reader.bytes.slice(w.start, w.end) === w.text);
  };
  const put = [...new Set((request.written ?? []).map((w) => w.id))].flatMap((id) => {
    const e = state.log.findLast((x, i) => x.id === id && i < taken);
    const edits = (request.written ?? []).filter((w) => w.id === id).length;
    return e ? [{ id, token: writeToken(e), edits: request.partly?.includes(id) ? Infinity : edits }] : [];
  });
  const acts = [...(request.previous?.done ?? []).filter((d) => !put.some((p) => p.id === d.id)), ...put];
  const done = acts.filter((d) => stands(d.id, d.edits));
  const undone = [
    ...new Set([
      ...(request.previous?.doc.document.undone ?? []),
      ...acts.filter((d) => !done.includes(d)).map((d) => d.token),
    ]),
  ];
  // A block line changed since the block went in: there is no card left to say that it waits.
  const block =
    written.some((w) => w.id === CAB) &&
    !artifacts.some((a) => a.id === CAB) &&
    state.log.some((e, i) => e.id === CAB && i >= taken);
  return {
    text,
    doc: {
      findings,
      document: {
        blocking: open.map((x) => x.id),
        ...(block ? { pending: [CAB] } : {}),
        // A banner line or authority block Marque added is the document's own once it is in: only a correction goes back.
        written: [...new Set(written.map((w) => w.id))].filter(
          (id) =>
            id !== CAB &&
            !artifacts.some((a) => a.id === id) &&
            written.every((w) => w.id !== id || reader.bytes.slice(w.start, w.end) === w.text),
        ),
        ...(undone.length ? { undone } : {}),
        native_document_readiness: readiness,
        artifacts,
      },
    },
    currentBasis,
    confirmedWrites: currentBasis
      ? [...new Set([...took, ...done.map((d) => d.token)])]
          .map((t) => writeConfirmationToken(t, currentBasis))
          .filter((t) => t !== null)
      : [],
    linted: taken,
    edits: reader.edits,
    places: Object.fromEntries([...reader.questions].map(([id, q]) => [id, q.places])),
    cab: reader.cab(),
    sure: reader.sure,
    marks: [...marks.values()],
    next,
    written,
    done,
  };
}

/** Add one answer to what is sent. False when the question no longer offers it. */
function answer(sent: Answers, q: Question, asserts: Asserts | undefined, document: EngineDocument): boolean {
  if (!asserts) return false;
  const row = q.rows.get('at' in asserts ? asserts.at : 'row');
  if (!row) return false;
  const place = (r = row): Place => ({
    source_id: document.source_id,
    revision_id: document.revision_id,
    contribution_id: document.contribution_id,
    ...r.anchor.span,
  });
  switch (asserts.says) {
    case 'holds':
    case 'drops':
      if (row.asks?.answer !== asserts.says) return false;
      sent.answers.push(...answersFor(row));
      return true;
    case 'present':
    case 'absent':
      sent.us_information.push(usInformationAnswerFor(row, asserts.says));
      return true;
    case 'sign_off':
      sent.sign_offs.push(...[...q.rows.values()].map((r) => place(r)));
      return true;
    case 'not_marking':
      sent.not_markings.push(place());
      return true;
    default:
      return false;
  }
}

/**
 * What the person's acts since this review ask the host to write, as edits to the reviewed text: a correction they
 * applied, a marking they typed, a block they filled in, or one of those taken back. An answer that changes no text
 * gives no edit; the next review sends it to the engine.
 */
export function editsFor(reviewed: Review, state: State): TextEdit[] {
  const out: TextEdit[] = [];
  const since = state.log.slice(reviewed.linted);
  const ids = [...new Set(since.map((e) => e.id))];
  for (const id of ids) {
    const e = since.findLast((x) => x.id === id && x.act !== 'deferred' && x.act !== 'declined');
    if (!e || e.act === 'kept_as_written') continue;
    if (e.value === null) {
      const back = reviewed.written.filter((w) => w.id === id);
      const bytes = new Bytes(reviewed.text);
      // Taken back only where the text still says what was written.
      if (back.every((w) => bytes.slice(w.start, w.end) === w.text))
        out.push(...back.map((w) => ({ id, start: w.start, end: w.end, text: w.was })));
      continue;
    }
    if (id === CAB) {
      out.unshift(...cabEdit(reviewed, state));
      continue;
    }
    if (e.value.apply) {
      out.push(...(reviewed.edits[id] ?? []));
      continue;
    }
    const f = reviewed.doc.findings.find((x) => x.id === id);
    const typed =
      e.value.free ?? (canWriteMarking(e.value.reading?.result) ? e.value.reading?.result?.text : undefined);
    if (f && typed)
      out.push(
        ...(reviewed.places[id] ?? []).map((s) => ({
          id,
          ...s,
          text: s.start === s.end ? `${typed} ` : typed,
        })),
      );
  }
  return out;
}

/** The part of a `Worker` or a `MessagePort` the two sides use. */
export interface CallPort {
  postMessage(message: unknown): void;
  addEventListener(type: 'message', listener: (event: { data: unknown }) => void): void;
}
type Call = { id: number; name: 'check' | 'proposals'; text: string; request: string };
type Reply = { id: number; value: string } | { id: number; error: string };

/** The engine's side, inside a worker: `serveCalls(self, engine)`. A slow text then never holds up the page. */
export function serveCalls(port: CallPort, calls: EngineCalls): void {
  port.addEventListener('message', async ({ data }) => {
    const { id, name, text, request } = data as Call;
    try {
      port.postMessage({
        id,
        value: await (name === 'check' ? calls.check(text, request) : calls.proposals(text, request)),
      });
    } catch (e) {
      port.postMessage({ id, error: e instanceof Error ? e.message : String(e) });
    }
  });
}

/** The page's side: the same two calls, answered by the worker. `fail` ends every open call when the worker dies. */
export function callOver(port: CallPort): EngineCalls & { fail(reason: string): void } {
  const open = new Map<number, { resolve: (value: string) => void; reject: (reason: Error) => void }>();
  let last = 0;
  let dead: string | null = null;
  port.addEventListener('message', ({ data }) => {
    const reply = data as Reply;
    const call = open.get(reply.id);
    open.delete(reply.id);
    if ('error' in reply) call?.reject(new Error(reply.error));
    else call?.resolve(reply.value);
  });
  const send = (name: Call['name'], text: string, request: string): Promise<string> =>
    new Promise((resolve, reject) => {
      if (dead !== null) return reject(new Error(dead));
      const id = ++last;
      open.set(id, { resolve, reject });
      port.postMessage({ id, name, text, request } satisfies Call);
    });
  return {
    check: (text, request) => send('check', text, request),
    proposals: (text, request) => send('proposals', text, request),
    fail(reason) {
      dead = reason;
      open.forEach((call) => call.reject(new Error(reason)));
      open.clear();
    },
  };
}
