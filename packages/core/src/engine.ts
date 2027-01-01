// SPDX-FileCopyrightText: 2026 Knitli Inc.
//
// SPDX-License-Identifier: AGPL-3.0-only

import { headingFor } from './headings.ts';
import { hasUnpairedSurrogate } from './marking.ts';
import {
  answersFor,
  atEachPlace,
  parseNativeCheckJson,
  parseNativeProposalsJson,
  parseNativeReasonsJson,
  usInformationAnswerFor,
  type NativeAuthorityLine,
  type NativeBannerBasis,
  type NativeChange,
  type NativeCheck,
  type NativeClassificationReason,
  type NativeDeploymentMode,
  type NativeHoldAnswer,
  type NativeFindingFact,
  type NativeMarkingFinding,
  type NativeLinkedText,
  type NativeOffer,
  type NativeProposals,
  type NativeRefusal,
  type NativeRepair,
  type NativeSentAnswer,
  type NativeUsInformationAnswer,
} from './native-wire.ts';
import {
  answersCountry,
  canon,
  canWriteMarking,
  latestFields,
  outgoingDocumentBasis,
  standing,
  view,
  writeConfirmationToken,
  writeToken,
  isCountryList,
  keptHigherBanner,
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
  LogEntry,
  MarkingInput,
  NeedsPerson,
  Reading,
  Says,
  State,
} from './types.ts';

export interface EngineCalls {
  check(text: string, request: string): string | Promise<string>;
  proposals(text: string, request: string): string | Promise<string>;
  vocabulary?(request: string): string | Promise<string>;
}

export interface EngineDocument {
  chain_id: string;
  source_id: string;
  revision_id: string;
  contribution_id: string;
  viewer_id: string;
}

export interface EngineSettings {
  icd710?: boolean;
  archival?: boolean;
  mode?: NativeDeploymentMode;
  banner_style?: NativeBannerBasis;
  [name: string]: unknown;
}

export interface TextEdit {
  id: string;
  start: number;
  end: number;
  text: string;
}

export interface WrittenEdit extends TextEdit {
  was: string;
}

export interface EnginePerson {
  classifier_id?: string | null;
  classification_authority?: string | null;
}

export interface ReviewRequest {
  text: string;
  document: EngineDocument;
  settings?: EngineSettings;
  person?: EnginePerson;
  state: State;
  previous?: Review | null;
  written?: readonly WrittenEdit[];
  partly?: readonly string[];
  taken?: number;
  decisions?: string | null;
}

export type Span = { start: number; end: number };
export type CabPlace = { at: number; above: boolean };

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
  currentBasis: EvaluationBasis | null;
  confirmedWrites: string[];
  linted: number;
  edits: Record<string, TextEdit[]>;
  places: Record<string, Span[]>;
  markings: Span[];
  cab: CabPlace;
  sure: string[];
  lowers: string[];
  marks: Mark[];
  next: number;
  written: WrittenEdit[];
  done: { id: string; token: string; edits: number }[];
  decisions: string | null;
}

const MAX_BYTES = 64 * 1024 * 1024;
const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { ignoreBOM: true });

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

const rank = (e: Span & { text: string }): number => (e.start < e.end ? 2 : e.text.endsWith('\n') ? 0 : 1);
const inOrder = <T extends Span & { text: string }>(edits: readonly T[]): T[] =>
  edits.toSorted((a, b) => a.start - b.start || rank(a) - rank(b));

const joinedUp = (spans: readonly Span[]): Span[] => {
  const joined: Span[] = [];
  for (const { start, end } of spans.toSorted((a, b) => a.start - b.start)) {
    const last = joined.at(-1);
    if (last && start <= last.end) last.end = Math.max(last.end, end);
    else joined.push({ start, end });
  }
  return joined;
};
const touchesAny = (s: Span, joined: readonly Span[]): boolean => {
  let [low, high] = [0, joined.length];
  while (low < high) {
    const middle = (low + high) >> 1;
    if (joined[middle]!.end < s.start) low = middle + 1;
    else high = middle;
  }
  return low < joined.length && joined[low]!.start <= s.end;
};

const samePlace = (a: Span, b: Span): boolean => a.start === b.start && a.end === b.end;
const sameEdit = (a: TextEdit, b: TextEdit): boolean => a.start < a.end && samePlace(a, b) && a.text === b.text;

export function shareEdits(edits: readonly TextEdit[]): {
  once: TextEdit[];
  record: (written: readonly WrittenEdit[]) => WrittenEdit[];
} {
  const once = edits.filter((e, i) => edits.findIndex((o) => sameEdit(o, e)) === i || e.start === e.end);
  const again = edits.filter((e) => !once.includes(e));
  const inPlace = (all: readonly WrittenEdit[], id: string): WrittenEdit[] =>
    all.filter((w) => w.id === id).toSorted((a, b) => a.start - b.start);
  return {
    once,
    record: (written) => [
      ...written,
      ...again.flatMap((e) => {
        const first = once.find((o) => sameEdit(o, e))!;
        const own = once.filter((o) => o.id === first.id).toSorted((a, b) => a.start - b.start);
        const put = inPlace(written, first.id);
        const row = put.length === own.length ? put[own.indexOf(first)] : undefined;
        return row ? [{ ...row, id: e.id }] : [];
      }),
    ],
  };
}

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
  const { once, record } = shareEdits(edits);
  for (const e of inOrder(once)) {
    if (e.start < at || e.end > bytes.all.length) continue;
    put(bytes.slice(at, e.start));
    const start = length;
    put(e.text);
    written.push({ id: e.id, start, end: length, text: e.text, was: bytes.slice(e.start, e.end) });
    at = e.end;
  }
  put(bytes.slice(at, bytes.all.length));
  return { text: out, written: record(written) };
}

function moves(from: Bytes, to: Bytes, written: readonly WrittenEdit[]): (s: Span) => Span | null {
  const edits = written
    .filter((w, i) => written.findIndex((o) => sameEdit(o, w)) === i || w.start === w.end)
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
    const rest = a.subarray(s.end).findIndex(breaks);
    const same = (rest < 0 ? a.length : s.end + rest) <= head ? s : null;
    return same && later && shift ? null : (same ?? later);
  };
}

export function followed(from: string, to: string): (s: Span) => Span | null {
  return from === to ? (s) => s : moves(new Bytes(from), new Bytes(to), []);
}

const breaks = (byte: number): boolean => byte === 0x0a || byte === 0x0c || byte === 0x0d;

const NEEDS: readonly NeedsPerson[] = ['none', 'optional', 'required'];
const BLOCKS: readonly Blocks[] = ['never', 'finalize', 'now'];
const most = <T>(order: readonly T[], values: readonly T[]): T =>
  values.reduce((a, b) => (order.indexOf(b) > order.indexOf(a) ? b : a), order[0]!);

const attention = (rows: readonly NativeMarkingFinding[]): { needs_person: NeedsPerson; blocks: Blocks } => ({
  needs_person: most(NEEDS, ['optional', ...rows.map((r) => r.attention?.needs_person ?? 'optional')]),
  blocks: most(BLOCKS, ['never', ...rows.map((r) => r.attention?.blocks ?? 'never')]),
});

const nothingHidden = (m: MarkingInput): MarkingInput => ({
  ...m,
  ...(m.layers && {
    layers: m.layers.map((l) => ({
      ...l,
      tokens: l.tokens.map((k) => (k.mask && !k.t ? { ...k, mask: { ...k.mask, len: 0 } } : k)),
    })),
  }),
});

const onlyTooHigh = (rows: readonly NativeMarkingFinding[]): boolean =>
  rows.length > 0 && rows.every((r) => r.template === 'above_portions');
const overallOnlyTooHigh = (r: NativeMarkingFinding): boolean =>
  r.template === 'overall_differs_from_file' && r.severity === 'warning';

const sentences = (rows: readonly NativeMarkingFinding[]): string =>
  [...new Set(rows.map((r) => r.says.text))].join(' ');
const said = (rows: readonly NativeMarkingFinding[], text = sentences(rows)): Says => {
  const citation = rows.find((r) => r.citation)?.citation;
  return { text, ...(citation ? { citation } : {}) };
};
const held = (rows: NativeMarkingFinding['asks']): string => {
  const items = rows?.items ?? [];
  const list = items.map((i) => i.value).join(', ');
  return items.every((i) => i.kind === 'owner') ? `information from ${list}` : `${list} information`;
};

type Asserts =
  | { says: 'holds' | 'drops'; at: string }
  | { says: 'present' | 'absent' }
  | { says: 'sign_off' }
  | { says: 'not_marking' };

interface Offer {
  starts: number[];
  adds_line: boolean;
  refused: boolean;
}
interface Question {
  finding: FindingView;
  places: Span[];
  rows: Map<string, NativeMarkingFinding>;
}

const LIST_LEAD = /^(?:\(?\d{1,3}[.)]|[-*•])[ \t]+/;
const PORTION: AskField = { type: 'marking', format: 'portion', hint: '(S//NF)' };
const BANNER: AskField = { type: 'marking', format: 'banner', hint: 'SECRET//NOFORN' };
const reading = (text: string, asserts: Asserts): Reading => ({ reading: text, asserts: { ...asserts } });
const insteadOf = (rows: readonly NativeMarkingFinding[], label: string): Reading[] => {
  const text = rows.map((r) => r.facts.instead).find((t) => typeof t === 'string');
  return text === undefined ? [] : [{ reading: label, result: { text } }];
};
const lacksCountry = (rows: readonly NativeMarkingFinding[]): boolean =>
  rows.some((r) => r.facts.missing === 'country');
const COUNTRY: AskField = { type: 'marking', format: 'country', hint: 'GBR' };
const MISSING_COUNTRY = {
  text: 'Which country is missing?',
  says: 'This list ends with a comma, so a country code may be missing after it. Type the code, or take the comma out.',
};
const MAY_ADD_MORE = 'In a document this long, Marque may still add to this marking after you choose.';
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
const BLANK_LINE: Record<NativeAuthorityLine, string> = {
  classified_by: 'The Classified By line is blank. This is the ID Marque was given for you.',
  derived_from_or_reason: 'This line is blank.',
  declassify_on:
    'This Declassify On line is blank. Marque offers the same value here as for the block this one repeats.',
};
const CAB = 'authority-block';
const BLOCK_AGAIN = 'This is the same authority block again. If you take one out, take this one out too.';
const KEEPS_THE_LIST =
  'Portions on this page say REL and take their countries from this line. Applying this also writes the countries on them, so they keep their list.';
const REFUSED = {
  kept: 'This was kept as written before, so Marque leaves it alone. The correction is still here if you want it.',
  changed_back:
    'This correction was undone before, so Marque leaves the text alone. The correction is still here if you want it.',
  unsure:
    "A correction like this was turned down before, and Marque can't tell whether it was this one. Apply it only if this text should change.",
};
const refusedBefore = ({ earlier }: NativeRefusal): string[] =>
  earlier ? [REFUSED[earlier === 'unsure' ? 'unsure' : earlier.refused.how]] : [];
const asOffered = <T extends string>(row: { change: T; offered?: NativeOffer }): T | NativeOffer =>
  row.offered ?? row.change;
const INSTEAD_OF: Record<string, string> = { derived_from: 'reason', reason: 'derived_from' };

const WITHHELD: Record<NonNullable<NativeProposals['withheld']>, string> = {
  processing_limit:
    'Marque offers no corrections, because this text takes too much work to check whole. Check it in smaller pieces.',
  hides_a_marking:
    'Marque offers no corrections here. With them in place, it could no longer read another marking. Correct the text by hand, then check again.',
  changes_do_not_settle:
    'Marque offers no corrections here. Each one it made led to another, and they never came to an end. Correct the text by hand, then check again.',
};

type AnyAnswer = NativeHoldAnswer | NativeUsInformationAnswer;
function sameAnswers(took: readonly AnyAnswer[], sent: readonly AnyAnswer[], placed: boolean, some = false): boolean {
  const left = [...sent];
  const same = (a: AnyAnswer, b: AnyAnswer): boolean =>
    a.answer === b.answer &&
    (!placed || a.scope_id === b.scope_id) &&
    (!('item' in a) || ('item' in b && a.item.kind === b.item.kind && a.item.value === b.item.value));
  for (const a of took) {
    const at = left.findIndex((b) => same(a, b));
    if (at < 0) return false;
    left.splice(at, 1);
  }
  return some || left.length === 0;
}

function reads(quoted: NativeProposals['portions'][number]['marking']['marking'], text: string): boolean {
  const parts = quoted.layers.flatMap((l) => l.tokens.map((t) => (t.mask && !t.t ? null : t.t)));
  if (!parts.includes(null)) return parts.join('') === text;
  const known = parts.map((t) => (t === null ? '[^]*' : t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  return new RegExp(`^${known.join('')}$`).test(text);
}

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
    if (!sameAnswers(answers, sent.answers, placed && !repaired, repaired)) refuse('other answers');
  for (const { marking } of offered.portions) {
    const given = us.filter((a) => !placed || repaired || a.scope_id === marking.binding.scope_id);
    const said = marking.us_information;
    if (said ? !given.some((a) => a.answer === said) : placed && !repaired && given.length) refuse('other answers');
  }

  const loose = [...offered.repairs, ...offered.authority, ...offered.banner_edges];
  const unmarked = findings.items.some((r) => r.template === 'no_markings');
  if (loose.length && !views.length && !unmarked) refuse('another version of the document');
  const lines = offered.banners.flatMap((b) => b.lines);
  const linked = lines.flatMap((l) => l.with ?? []);
  const doubtful = checked.doubtful_text?.places ?? [];
  const answerNotes = checked.answer_notes ?? [];
  if ([...doubtful, ...answerNotes].some((place) => place.contribution_id !== contribution_id))
    refuse('another version of the document');
  const spans = [
    ...[...loose, ...offered.portions, ...lines, ...linked, ...answerNotes].map((x) => x.span),
    ...doubtful,
  ].map(spanOf);
  if (spans.some((s) => s.start > s.end || s.end > bytes.all.length)) refuse('another version of the document');
  for (const { span, marking } of offered.portions) {
    const { start, end } = spanOf(span);
    if (!reads(marking.marking, bytes.slice(start, end))) refuse('another version of the document');
  }

  if (checked.ask !== ask || offered.ask !== ask) refuse('another check');
}

const PLACE_BY_PLACE: ReadonlySet<string> = new Set([
  'damaged_marking',
  'missing_portion_mark',
  'no_banner',
  'no_banner_at_edge',
  'no_markings',
  'overall_differs_from_file',
  'unread',
]);

class Reader {
  readonly request: ReviewRequest;
  readonly checked: NativeCheck;
  readonly offered: NativeProposals;
  private readonly earlier: readonly Mark[];
  readonly bytes: Bytes;
  readonly marks: Mark[] = [];
  private readonly filled = new Set<NativeAuthorityLine>();
  readonly findings: FindingView[] = [];
  readonly questions = new Map<string, Question>();
  readonly edits: Record<string, TextEdit[]> = {};
  readonly sure: string[] = [];
  readonly lowers: string[] = [];
  readonly offers = new Map<string, Offer>();
  readonly others: Record<string, Span[]> = {};
  next: number;
  private readonly taken = new Set<string>();
  private readonly grouped = new Set<NativeMarkingFinding>();
  private readonly together = new Map<NativeMarkingFinding, Span[]>();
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

  page(at: number): number {
    return this.pages.filter((p) => p < at).length + 1;
  }
  pageSpan(page: number): Span {
    return { start: page === 1 ? 0 : this.pages[page - 2]! + 1, end: this.pages[page - 1] ?? this.bytes.all.length };
  }

  id(key: string, s: Span): string {
    const words = this.bytes.slice(s.start, s.end);
    const here = this.earlier.find((m) => m.key === key && m.start === s.start && m.end === s.end);
    const free = (this.request.previous?.marks ?? []).filter((m) => m.key === key && !this.taken.has(m.id));
    const same = free.find((m) => this.moved?.(m)?.start === s.start);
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

  written(s: Span): MarkingInput {
    const portion = this.offered.portions.find((p) => spanOf(p.span).start === s.start && spanOf(p.span).end === s.end);
    const text = this.bytes.slice(s.start, s.end);
    const marking = portion?.marking.marking ?? { text };
    return marking.text === text ? nothingHidden(marking) : marking;
  }

  private whereACardActs(): Span[] {
    const { repairs, portions, banners, authority } = this.offered;
    return joinedUp(
      [
        ...repairs,
        ...portions.filter((p) => asOffered(p) !== 'none'),
        ...banners.flatMap((b) => b.lines.filter((l) => l.becomes !== undefined)),
        ...authority,
        ...(this.checked.readiness.not_markings ?? []).map((span) => ({ span })),
      ].map(({ span }) => spanOf(span)),
    );
  }

  private apartWhereACardActs(r: NativeMarkingFinding, acts: readonly Span[]): NativeMarkingFinding[] {
    if (!r.also_at) return [r];
    if (r.severity === 'critical' || r.attention?.needs_person === 'required' || PLACE_BY_PLACE.has(r.template))
      return [...atEachPlace(r)];
    const rows: NativeMarkingFinding[] = [];
    let first: NativeMarkingFinding | undefined;
    const others: Span[] = [];
    for (const each of atEachPlace(r)) {
      const s = spanOf(each.anchor.span);
      if (first && !touchesAny(s, acts)) others.push(s);
      else rows.push(each);
      if (!first && !touchesAny(s, acts)) first = each;
    }
    if (first && others.length) this.together.set(first, others);
    return rows;
  }

  read(): void {
    const acts = this.whereACardActs();
    const rows = this.checked.findings.items
      .flatMap((r) => this.apartWhereACardActs(r, acts))
      .toSorted((a, b) => Number(a.anchor.span.start) - Number(b.anchor.span.start));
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
    const bare = this.checked.readiness.missing_pieces.flatMap((m) =>
      m.piece === 'page_banner' ? [this.page(Number(m.start ?? 0))] : [],
    );
    take((r) => r.template === 'no_banner' && bare.includes(this.page(Number(r.anchor.span.start))));
    this.pageQuestions(take);
    for (const r of take((x) => x.asks !== null)) this.rowQuestion(r);
    for (const r of take((x) => x.template === 'no_markings')) this.unmarked(r);
    for (const r of take((x) => x.severity === 'critical')) this.critical(r);
    const asked = [...this.questions.values()].flatMap((q) => q.places);
    for (const x of this.offered.repairs) {
      const at = spanOf(x.span);
      if (asOffered(x) === 'needs_person' && !asked.some((p) => overlaps(p, at)))
        this.damaged(
          at,
          x,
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
    const settled = (this.checked.readiness.not_markings ?? []).map(spanOf);
    for (const r of left) if (!settled.some((s) => overlaps(s, spanOf(r.anchor.span)))) this.plain(r);
    this.notes();
    this.findings.sort((a, b) => (a.anchor?.span?.[0] ?? -1) - (b.anchor?.span?.[0] ?? -1));
  }

  private heading(row: NativeMarkingFinding | undefined, change?: { was: string; now: string }): { heading?: string } {
    if (!row) return {};
    const at = spanOf(row.anchor.span);
    const heading = headingFor(row, {
      words: (fact) => {
        if (!fact || typeof fact !== 'object' || Array.isArray(fact)) return null;
        const { start, end } = fact as { readonly [name: string]: NativeFindingFact };
        return typeof start === 'string' && typeof end === 'string'
          ? this.bytes.slice(Number(start), Number(end)).replace(/\s+/g, ' ').trim() || null
          : null;
      },
      onBanner:
        row.facts.banner === true ||
        row.facts.place === 'banner' ||
        this.offered.banners.some((b) => b.lines.some((l) => within(at, spanOf(l.span)))),
      ...(change ? { change } : {}),
    });
    return heading ? { heading } : {};
  }

  private question(
    template: string,
    s: Span,
    q: {
      kind: string;
      text: string;
      says: Says;
      options: Reading[];
      field: AskField;
      row?: NativeMarkingFinding | undefined;
    },
    at: { needs_person: NeedsPerson; blocks: Blocks },
    places: Span[] = [s],
    as_written: MarkingInput | null = this.written(s),
  ): Question {
    const finding: FindingView = {
      id: this.id(`${template} ${q.kind}`, s),
      rule: { scheme: 'capco', predicate: template },
      anchor: this.anchor(s),
      marking: { as_written, shape: s.start === s.end ? 'absent' : 'recognized' },
      says: { ...q.says, ...this.heading(q.row), template },
      outcome: { kind: 'needs_fact', result: null },
      asks: { kind: q.kind, text: q.text, options: q.options, field: q.field, free_answer: true },
      ...at,
    };
    const made: Question = { finding, places, rows: new Map() };
    this.questions.set(finding.id, made);
    this.findings.push(finding);
    return made;
  }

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
          row: first,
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
    this.question(r.template, s, { ...q, says: said([r]), row: r, field }, attention([r])).rows.set('row', r);
  }

  private critical(r: NativeMarkingFinding): void {
    const s = this.whole(spanOf(r.anchor.span));
    const options =
      this.request.settings?.mode === 'sentry'
        ? []
        : [reading('No. This text only describes a marking.', { says: 'not_marking' })];
    this.question(
      r.template,
      s,
      { kind: 'not_marking', text: 'Is this a marking?', says: said([r]), row: r, options, field: PORTION },
      attention([r]),
    ).rows.set('row', r);
  }

  private unmarked(r: NativeMarkingFinding): void {
    const s = spanOf(r.anchor.span);
    const start = { start: s.start, end: s.start };
    const lines = this.offered.banner_edges;
    const [first] = lines;
    if (!first) {
      this.findings.push({
        id: this.id(r.template, start),
        rule: { scheme: 'capco', predicate: r.template },
        anchor: this.anchor(start),
        marking: { as_written: null, shape: 'absent' },
        says: { ...said([r]), ...this.heading(r), template: r.template },
        outcome: { kind: 'withheld', result: null },
        asks: null,
        ...attention([r]),
      });
      return;
    }
    const { id } = this.question(
      r.template,
      start,
      {
        kind: 'unclassified',
        text: 'Is this document unclassified?',
        says: said([r], [r.says.text, ...refusedBefore(first)].join(' ')),
        row: r,
        options: [{ reading: `Yes. Apply ${first.becomes.trim()}.`, result: { text: first.becomes.trim() } }],
        field: BANNER,
      },
      attention([r]),
      lines.map((l) => spanOf(l.span)),
      null,
    ).finding;
    this.edits[id] = lines.map((l) => ({ id, ...spanOf(l.span), text: l.becomes }));
    this.offers.set(id, {
      starts: lines.map((l) => Number(l.span.start)),
      adds_line: true,
      refused: lines.some((l) => l.change === 'none'),
    });
  }

  private unread(r: NativeMarkingFinding): void {
    const s = spanOf(r.anchor.span);
    const whole = this.whole(s);
    this.question(
      r.template,
      whole,
      {
        kind: 'sign_off',
        text: lacksCountry([r]) ? MISSING_COUNTRY.text : 'What should this marking say?',
        says: lacksCountry([r]) ? said([r], MISSING_COUNTRY.says) : said([r]),
        row: r,
        options: [...insteadOf([r], lacksCountry([r]) ? 'Take the comma out.' : 'Write it this way.'), LEAVE_IT],
        field: lacksCountry([r]) ? COUNTRY : PORTION,
      },
      this.unreadAttention(),
    ).rows.set('row', r);
  }
  private unreadAttention(): { needs_person: NeedsPerson; blocks: Blocks } {
    return { needs_person: 'required', blocks: this.checked.readiness.status === 'ready' ? 'never' : 'finalize' };
  }

  private damaged(s: Span, repair: NativeRepair, rows: readonly NativeMarkingFinding[]): void {
    const choices = repair.choices ?? [repair.becomes];
    const unread = rows.filter((r) => r.template === 'unread');
    const row = rows.find((r) => r.template === 'damaged_marking') ?? rows[0];
    const made = this.question(
      row?.template ?? 'repair',
      s,
      {
        kind: 'portion_marking',
        row,
        text: lacksCountry(rows) ? MISSING_COUNTRY.text : 'What should this marking say?',
        says: said(
          rows,
          [
            (lacksCountry(rows) ? MISSING_COUNTRY.says : sentences(rows)) ||
              'This marking is not written correctly, and Marque can only guess what it should say.',
            ...(repair.worked_out === false ? [MAY_ADD_MORE] : []),
            ...refusedBefore(repair),
          ].join(' '),
        ),
        options: [
          ...choices.map((text) => ({ reading: 'Write it this way.', result: { text } })),
          ...(unread.length ? [LEAVE_IT] : []),
        ],
        field: lacksCountry(rows) ? COUNTRY : this.fieldAt(s),
      },
      unread.length ? this.unreadAttention() : { ...attention(rows), needs_person: 'required' },
    );
    unread.forEach((r, i) => made.rows.set(i ? `row ${i}` : 'row', r));
    this.offers.set(made.finding.id, { starts: [s.start], adds_line: false, refused: repair.change === 'none' });
  }

  private fillsLine(s: Span): boolean {
    const { all } = this.bytes;
    const edge = (b: number | undefined): boolean => b === undefined || b === 0x0a || b === 0x0d || b === 0x0c;
    return all[s.start] !== 0x28 && edge(all[s.start - 1]) && edge(all[s.end]);
  }
  private fieldAt(s: Span): AskField {
    return this.fillsLine(s) ? BANNER : PORTION;
  }

  private typed(r: NativeMarkingFinding): void {
    const span = spanOf(r.anchor.span);
    if (r.template === 'missing_portion_mark') {
      const lead = LIST_LEAD.exec(this.bytes.slice(span.start, span.end))?.[0] ?? '';
      const at = span.start + encoder.encode(lead).length;
      const place = { start: at, end: at };
      this.question(
        r.template,
        { start: span.start, end: span.start },
        {
          kind: 'portion_marking',
          row: r,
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
    const fix = this.offered.portions.find((p) => spanOf(p.span).start === s.start && asOffered(p) !== 'none');
    const result = fix && this.proposal(fix.marking.proposed);
    this.question(
      r.template,
      s,
      {
        kind: 'portion_marking',
        row: r,
        text: 'What should this portion marking say?',
        says: said([r]),
        options: result ? [{ reading: 'Write it as Marque corrected it.', result }] : [],
        field: PORTION,
      },
      attention([r]),
    );
  }

  private proposal(p: NativeProposals['portions'][number]['marking']['proposed']): MarkingInput | null {
    return p.outcome === 'generated' ? { text: p.text, layers: p.layers, masks: [] } : null;
  }

  private corrections(take: (test: (r: NativeMarkingFinding) => boolean) => NativeMarkingFinding[]): void {
    const asked = [...this.questions.values()].filter((q) => q.finding.asks?.kind !== 'us_information');
    const busy = (s: Span): boolean => asked.some((q) => q.places.some((p) => overlaps(p, s)));
    const add = (
      key: string,
      s: Span,
      becomes: MarkingInput,
      row: NativeRefusal & { change: NativeChange },
      fallback: string,
      linked: readonly NativeLinkedText[] = [],
    ): void => {
      if (busy(s) || becomes.text === this.bytes.slice(s.start, s.end)) return;
      const fillsBlank = key === 'authority' && s.start === s.end;
      const rows = take((r) => {
        const at = spanOf(r.anchor.span);
        if (fillsBlank) return r.lane === 'authority' && this.fillsFor(r, s, becomes.text);
        return s.start === s.end
          ? r.template === 'no_banner_at_edge' && this.page(at.start) === this.page(s.start)
          : overlaps(at, s) || within(at, s);
      });
      const id = this.id(key, s);
      const takesOut = key === 'authority' && !fillsBlank && becomes.text === '';
      const lost = key === 'authority' && !fillsBlank && !takesOut && asOffered(row) !== 'sure';
      if (fillsBlank) this.filled.add(this.filledLine(s, becomes.text));
      const other = insteadOf(rows, 'Use this instead');
      this.findings.push({
        id,
        rule: { scheme: 'capco', predicate: rows[0]?.template ?? key },
        anchor: this.anchor(s),
        marking: { as_written: s.start === s.end || takesOut ? null : this.written(s), shape: 'recognized' },
        says: {
          ...said(rows),
          text: [
            sentences(rows) || fallback,
            ...(lost
              ? [
                  'Write the value here now in the source list first, beside its source. Applying this removes it from the line.',
                ]
              : []),
            ...(linked.length ? [KEEPS_THE_LIST] : []),
            ...refusedBefore(row),
          ].join(' '),
          ...this.heading(
            rows[0],
            rows.length === 1 && s.start !== s.end
              ? { was: this.bytes.slice(s.start, s.end), now: becomes.text }
              : undefined,
          ),
          template: rows[0]?.template ?? key,
        },
        outcome: {
          kind: 'generated',
          result: { ...becomes, text: becomes.text.trim() },
          ...(other.length ? { readings: other } : {}),
        },
        asks: null,
        ...(fillsBlank
          ? { needs_person: 'optional', blocks: 'finalize' }
          : takesOut
            ? { needs_person: 'optional', blocks: 'never' }
            : attention(rows)),
        ...(onlyTooHigh(rows) ? { can_keep_level: true } : {}),
      });
      this.edits[id] = [
        { id, ...s, text: becomes.text },
        ...linked.map((w) => ({ id, ...spanOf(w.span), text: w.becomes })),
      ];
      if (other.length) this.others[id] = [s];
      this.offers.set(id, { starts: [s.start], adds_line: key === 'edge', refused: row.change === 'none' });
      if (row.change === 'needs_person' && onlyTooHigh(rows)) this.lowers.push(id);
      if (row.change === 'sure') this.sure.push(id);
      else if (key === 'banner') this.joinSameLine(this.findings.at(-1)!, s);
    };
    for (const r of this.offered.repairs)
      add(
        'repair',
        spanOf(r.span),
        { text: r.becomes },
        r,
        'Marque could not read this marking as written. This is how it should be written.',
      );
    for (const p of this.offered.portions) {
      const result = this.proposal(p.marking.proposed);
      const offer = asOffered(p);
      if ((offer === 'sure' || offer === 'needs_person') && result)
        add('portion', spanOf(p.span), result, p, 'This is how this portion marking should be written.');
    }
    const unmarked = [...this.questions.values()].some((q) => q.finding.rule.predicate === 'no_markings');
    for (const e of unmarked ? [] : this.offered.banner_edges)
      add('edge', spanOf(e.span), { text: e.becomes }, e, 'A page needs the same banner line at its top and bottom.');
    for (const b of this.offered.banners)
      for (const l of b.lines)
        if (l.becomes !== undefined)
          add(
            'banner',
            spanOf(l.span),
            { text: l.becomes },
            l,
            'This is how this banner line should be written.',
            l.with,
          );
    for (const e of this.offered.authority)
      add(
        'authority',
        spanOf(e.span),
        { text: e.becomes },
        e,
        e.span.start === e.span.end
          ? BLANK_LINE[this.filledLine(spanOf(e.span), e.becomes)]
          : e.becomes === ''
            ? BLOCK_AGAIN
            : 'This is how this line should be written.',
      );
  }

  private joinSameLine(line: FindingView, s: Span): void {
    const same = (f: FindingView): boolean =>
      f !== line &&
      !!f.can_keep_level &&
      f.anchor?.page === line.anchor?.page &&
      f.marking?.as_written?.text === line.marking?.as_written?.text &&
      f.outcome.result?.text === line.outcome.result?.text;
    const first = line.can_keep_level && this.findings.find(same);
    if (!first) return;
    const [offer, own] = [this.offers.get(first.id)!, this.offers.get(line.id)!];
    const [edits, more] = [this.edits[first.id]!, this.edits[line.id]!];
    const all = this.others[first.id] ?? [{ start: edits[0]!.start, end: edits[0]!.end }];
    if (offer.refused !== own.refused || edits.length !== all.length || more.length !== 1) return;
    this.findings.splice(this.findings.indexOf(line), 1);
    this.others[first.id] = [...all, s];
    edits.push({ ...more[0]!, id: first.id });
    offer.starts.push(s.start);
    delete this.edits[line.id];
    this.offers.delete(line.id);
  }

  private plain(r: NativeMarkingFinding): void {
    const span = spanOf(r.anchor.span);
    const s = this.whole(span);
    const quoted =
      r.lane === 'portion' ||
      r.template === 'overall_differs_from_file' ||
      (r.lane === 'banner' && this.offered.banners.some((b) => b.lines.some((l) => within(s, spanOf(l.span)))));
    const anchor = (at: Span): Anchor =>
      quoted ? this.anchor(at) : { kind: 'page', page: this.page(at.start), span: [at.start, at.end] };
    const others = this.together.get(r) ?? [];
    const id = this.id(r.template, span);
    if (others.length) this.others[id] = [span, ...others];
    this.findings.push({
      id,
      rule: { scheme: 'capco', predicate: r.template },
      anchor: anchor(span),
      ...(others.length ? { also_at: others.map(anchor) } : {}),
      ...(quoted && s.end - s.start <= 200 ? { marking: { as_written: this.written(s), shape: 'recognized' } } : {}),
      says: { ...said([r]), ...this.heading(r), template: r.template },
      outcome: { kind: r.attention?.outcome === 'covered_by' ? 'covered_by' : 'withheld', result: null },
      asks: null,
      ...attention([r]),
      ...(overallOnlyTooHigh(r) ? { can_keep_level: true } : {}),
    });
  }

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
    const { implied_not_written, missing_pieces } = this.checked.readiness;
    const nothingFound = !items.length && !limits && !turned_off;
    const unneeded =
      withheld === 'processing_limit' &&
      nothingFound &&
      !implied_not_written?.length &&
      !missing_pieces.some((m) => m.piece === 'page_banner');
    if (withheld && !unneeded) note('corrections-withheld', WITHHELD[withheld]);
    this.doubtfulText();
    this.answerNotes();
    if (this.checked.document_date) note('date', this.checked.document_date.says.text);
    if (turned_off)
      note(
        'turned-off',
        turned_off === 1
          ? 'Your settings turn off one finding in this document. It is not shown here.'
          : `Your settings turn off ${turned_off} findings in this document. They are not shown here.`,
      );
  }

  markings(): Span[] {
    const all = [
      ...this.offered.portions,
      ...this.offered.repairs,
      ...this.offered.banners.flatMap((b) => b.lines),
      ...this.offered.authority,
    ].map((x) => spanOf(x.span));
    return all
      .filter((s, i) => s.start < s.end && all.findIndex((o) => samePlace(o, s)) === i)
      .toSorted((a, b) => a.start - b.start);
  }

  private doubtfulText(): void {
    const found = this.checked.doubtful_text;
    for (const place of found?.places ?? []) {
      const { start, end } = spanOf(place);
      this.findings.push({
        id: this.id('doubtful_text', { start, end }),
        rule: { scheme: 'capco', predicate: 'doubtful_text' },
        severity: 'info',
        anchor: { kind: 'page', page: this.page(start), span: [start, end] },
        says: { text: found!.says.text, template: 'doubtful_text' },
        outcome: { kind: 'withheld', result: null },
        asks: null,
        needs_person: 'optional',
        blocks: 'never',
      });
    }
  }

  private answerNotes(): void {
    for (const { template, severity, span, says } of this.checked.answer_notes ?? []) {
      const at = spanOf(span);
      this.findings.push({
        id: this.id(`${template} ${says.text}`, at),
        rule: { scheme: 'capco', predicate: template },
        severity,
        anchor: this.anchor(at),
        says: { text: says.text, template },
        outcome: { kind: 'withheld', result: null },
        asks: null,
        needs_person: 'optional',
        blocks: 'never',
      });
    }
  }

  lacksAuthorityBlock(): boolean {
    return this.checked.readiness.missing_pieces.some((m) => m.piece === 'authority_block' && m.lines.length === 3);
  }

  artifacts(reasons: readonly NativeClassificationReason[]): ArtifactView[] {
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
      const writes = absent && line;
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
    if (cab?.piece === 'authority_block') {
      const lines = cab.lines.filter((l) => !this.filled.has(l));
      if (lines.length) out.push(this.authorityBlock(lines, reasons));
    }
    return out;
  }

  private fillsFor(r: NativeMarkingFinding, place: Span, text: string): boolean {
    const at = spanOf(r.anchor.span);
    return r.template === 'declassify_on_missing'
      ? text.trimStart().startsWith('Declassify On:') && at.start <= place.start && place.start <= at.end
      : at.start === place.start && at.end === place.end;
  }
  private filledLine(place: Span, text: string): NativeAuthorityLine {
    const line = /^[\n\r]/.test(text) ? text : this.bytes.slice(Math.max(0, place.start - 80), place.start);
    return /\bdecl/i.test(
      line
        .trimEnd()
        .split(/[\n\r\f]/)
        .at(-1) ?? '',
    )
      ? 'declassify_on'
      : 'classified_by';
  }

  private bannerEdits(id: string, page: number, text: string): TextEdit[] {
    const at = this.pageSpan(page);
    return [
      { id, start: at.start, end: at.start, text: `${text}\n\n` },
      { id, start: this.foot(at), end: this.foot(at), text: `\n\n${text}` },
    ];
  }
  private foot({ start, end }: Span): number {
    while (end > start && this.bytes.all[end - 1]! <= 0x20) end--;
    return end;
  }

  private authorityBlock(
    lines: readonly NativeAuthorityLine[],
    reasons: readonly NativeClassificationReason[],
  ): ArtifactView {
    const whole = lines.length === 3;
    const known = typedFields(this.request.state);
    const pick = reasons.length > 0;
    const fields: Record<string, ArtifactField> = {};
    const field = (key: string, blank: ArtifactField = { state: 'blank' }): ArtifactField =>
      (fields[key] = known[key] ? { state: 'known', value: known[key], source: 'person' } : blank);
    if (whole)
      for (const line of lines) {
        const waits = line === 'declassify_on' && !known.derived_from && !known.reason;
        const made = field(CAB_FIELD[line], waits ? { state: 'waiting', waits_on: 'derived_from' } : undefined);
        if (line === 'declassify_on') made.format = 'YYYYMMDD | event | 25X#/50X#/75X#';
        if (line === 'derived_from_or_reason' && pick) {
          made.instead_of = INSTEAD_OF.derived_from;
          Object.assign(field('reason'), {
            instead_of: INSTEAD_OF.reason,
            choices: reasons.map(({ write, cite, summary, full_text, source }) => ({
              write,
              label: cite,
              summary,
              full_text,
              source,
            })),
          });
        }
      }
    const names = lines.map((l) => CAB_LABEL[l]);
    return {
      id: CAB,
      kind: 'authority_block',
      scope: 'document',
      state: 'absent_but_required',
      fixability: 'flag_only',
      says: {
        text:
          whole && pick
            ? 'A classified document needs an authority block. Fill in the lines and Marque writes it on the first page. Name the source you derived it from, or give the reason if you classified it yourself.'
            : whole
              ? 'A classified document needs an authority block. Fill in the lines and Marque writes it on the first page. If you classified this yourself, write the block in the document with a Reason line instead.'
              : `The authority block has no ${names.join(' line and no ')} line. Write ${names.length === 1 ? 'it' : 'them'} in the document.`,
      },
      needs_person: 'required',
      blocks: 'finalize',
      ...(whole ? { fields } : {}),
    };
  }

  cab(): CabPlace {
    const page = this.pageSpan(1);
    const foot = this.foot(page);
    const line = this.offered.banners
      .flatMap((b) => b.lines.map((l) => spanOf(l.span)))
      .find((l) => l.end === foot && l.start > page.start);
    return line ? { at: line.start, above: true } : { at: foot, above: false };
  }
}

function cabEdit(reviewed: Review, state: State): TextEdit[] {
  const fields = typedFields(state);
  const lines = [
    ['Classified By', fields.classified_by],
    fields.reason ? ['Reason', fields.reason] : ['Derived From', fields.derived_from],
    ['Declassify On', fields.declassify_on],
  ];
  if (lines.some(([, value]) => !value)) return [];
  const text = lines.map(([label, value]) => `${label}: ${value}`).join('\n');
  const put = reviewed.written.findLast((w) => w.id === CAB);
  if (!put && !reviewed.doc.document.artifacts?.some((a) => a.id === CAB)) return [];
  const { start, end, above } = put
    ? { ...put, above: !put.text.startsWith('\n') }
    : { start: reviewed.cab.at, end: reviewed.cab.at, above: reviewed.cab.above };
  return [{ id: CAB, start, end, text: above ? `${text}\n\n` : `\n\n${text}` }];
}

function typedFields(state: State): Record<string, string> {
  const typed = latestFields(
    state.log.filter((e) => e.id === CAB),
    (key) => INSTEAD_OF[key],
  );
  return Object.fromEntries(Object.entries(typed).map(([k, v]) => [k, v.replace(/\s+/g, ' ').trim()]));
}

const reasonLists = new WeakMap<EngineCalls, readonly NativeClassificationReason[]>();
async function reasonsFrom(calls: EngineCalls): Promise<readonly NativeClassificationReason[]> {
  const known = reasonLists.get(calls);
  if (known) return known;
  if (!calls.vocabulary) return [];
  try {
    const reasons = parseNativeReasonsJson(await calls.vocabulary('{"list":"reasons"}'), MAX_BYTES);
    reasonLists.set(calls, reasons);
    return reasons;
  } catch {
    return [];
  }
}

type Place = { source_id: string; revision_id: string; contribution_id: string; start: string; end: string };
interface Answers {
  answers: NativeSentAnswer<NativeHoldAnswer>[];
  us_information: NativeSentAnswer<NativeUsInformationAnswer>[];
  sign_offs: Place[];
  kept_banners: Place[];
  not_markings: Place[];
}
interface Sent {
  sent: Answers;
  ask: string;
}
interface Remembered {
  earlier: string;
  written: { start: string; was: string; becomes: string }[];
  kept: { start: string; adds_line: boolean }[];
  offer_again: { start: string }[];
}

const lastDecided = (log: readonly LogEntry[], id: string): LogEntry | undefined =>
  log.findLast((e) => e.id === id && e.act !== 'deferred' && e.act !== 'declined');
const takesBack = (e: LogEntry | undefined): boolean =>
  e !== undefined && e.act !== 'kept_as_written' && e.value === null;

function correctionsWritten(request: ReviewRequest, taken: number): Remembered['written'] {
  const log = request.state.log.slice(0, taken);
  const rows = new Map<number, WrittenEdit>();
  for (const w of request.written ?? [])
    if (w.id !== CAB && w.text && !rows.has(w.start) && !takesBack(lastDecided(log, w.id))) rows.set(w.start, w);
  return [...rows.values()]
    .toSorted((a, b) => a.start - b.start)
    .map((w) => ({ start: String(w.start), was: w.was, becomes: w.text }));
}

function noteChoices({ findings, offers }: Reader, state: State, { kept, offer_again }: Remembered): boolean {
  let more = false;
  const note = <T extends { start: string; adds_line?: boolean }>(all: T[], row: T): void => {
    if (all.some((r) => r.start === row.start && r.adds_line === row.adds_line)) return;
    all.push(row);
    more = true;
  };
  for (const f of findings) {
    const offer = offers.get(f.id);
    const e = lastDecided(state.log, f.id);
    if (!offer || !e) continue;
    const before = lastDecided(state.log.slice(0, state.log.lastIndexOf(e)), f.id);
    for (const start of offer.starts.map(String)) {
      if (!offer.refused && e.act === 'kept_as_written' && view(f, state).overridden)
        note(kept, { start, adds_line: offer.adds_line });
      if (offer.refused && takesBack(e) && before?.act === 'kept_as_written') note(offer_again, { start });
    }
  }
  return more;
}

export async function review(calls: EngineCalls, request: ReviewRequest): Promise<Review> {
  const { text, document, settings, person, state } = request;
  if (hasUnpairedSurrogate(text)) throw new Error('This text is not valid Unicode, so it was not checked.');
  const sent: Answers = { answers: [], us_information: [], sign_offs: [], kept_banners: [], not_markings: [] };
  const answered = new Map<string, FindingView>();
  const taken = request.taken ?? state.log.length;
  const remembered: Remembered = {
    earlier: request.decisions ?? '',
    written: correctionsWritten(request, taken),
    kept: [],
    offer_again: [],
  };
  const ask = async (): Promise<Reader> => {
    const name = globalThis.crypto.randomUUID();
    const decisions = Object.fromEntries(Object.entries(remembered).filter(([, said]) => said.length));
    const body = JSON.stringify({
      ask: name,
      document,
      ...(settings ? { settings } : {}),
      ...(person ? { person } : {}),
      ...Object.fromEntries(Object.entries(sent).filter(([, rows]) => rows.length)),
      ...(Object.keys(decisions).length ? { decisions } : {}),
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
  const took = new Set<string>();
  const kept = new Set<string>();
  for (;;) {
    let more = false;
    for (const [id, q] of reader.questions) {
      const e = answered.has(id) ? null : standing(state, q.finding);
      if (!e || !answer(sent, q, e.value?.reading?.asserts as Asserts | undefined, document)) continue;
      answered.set(id, { ...q.finding, asks: null, needs_person: 'none', blocks: 'never' });
      took.add(writeToken(e));
      more = true;
    }
    if (more) Object.assign(remembered, { kept: [], offer_again: [] });
    else if (!noteChoices(reader, state, remembered)) break;
    reader = await ask();
  }
  for (const f of reader.findings) {
    const [from, to] = f.anchor?.span ?? [];
    if (from === undefined || to === undefined || !keptHigherBanner(state, f)) continue;
    const { source_id, revision_id, contribution_id } = document;
    for (const { start, end } of reader.others[f.id] ?? [{ start: from, end: to }])
      sent.kept_banners.push({ source_id, revision_id, contribution_id, start: `${start}`, end: `${end}` });
    kept.add(f.id);
  }
  if (kept.size) reader = await ask();
  const artifacts = reader.artifacts(reader.lacksAuthorityBlock() ? await reasonsFrom(calls) : []);
  const { findings: checked, readiness } = reader.checked;
  const findings = [
    ...answered.values(),
    ...reader.findings
      .filter((f) => !answered.has(f.id))
      .map((f) => (kept.has(f.id) ? { ...f, blocks: 'never' as const } : f)),
  ].toSorted((a, b) => (a.anchor?.span?.[0] ?? -1) - (b.anchor?.span?.[0] ?? -1));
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
            answers: checked.answers,
            signedOffUnread: sent.sign_offs,
            keptBanners: sent.kept_banners,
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
    places: { ...Object.fromEntries([...reader.questions].map(([id, q]) => [id, q.places])), ...reader.others },
    markings: reader.markings(),
    cab: reader.cab(),
    sure: reader.sure,
    lowers: reader.lowers,
    marks: [...marks.values()],
    next,
    written,
    done,
    decisions: reader.offered.decisions ?? request.decisions ?? null,
  };
}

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

function withCountry(f: FindingView | undefined, free: string): string | undefined {
  const written = f?.marking?.as_written?.text;
  if (f?.asks?.field?.format !== 'country' || !written) return free;
  if (!answersCountry(free, written)) return undefined;
  if (!isCountryList(free)) return free;
  const codes = free.toUpperCase().split(/[ ,]+/).join(', ');
  return written.replace(/,\s*(?=\)|\/\/|$)/, `, ${codes}`);
}

export function editsFor(reviewed: Review, state: State): TextEdit[] {
  const out: TextEdit[] = [];
  const since = state.log.slice(reviewed.linted);
  const ids = [...new Set(since.map((e) => e.id))];
  const latest = (id: string): (typeof since)[number] | undefined =>
    since.findLast((x) => x.id === id && x.act !== 'deferred' && x.act !== 'declined');
  const takenBack = (id: string): boolean => {
    const e = latest(id);
    return e !== undefined && e.act !== 'kept_as_written' && e.value === null;
  };
  for (const id of ids) {
    const e = latest(id);
    if (!e || e.act === 'kept_as_written') continue;
    if (e.value === null) {
      const back = reviewed.written.filter((w) => w.id === id);
      const bytes = new Bytes(reviewed.text);
      if (back.every((w) => bytes.slice(w.start, w.end) === w.text))
        out.push(
          ...back
            .filter((w) => !reviewed.written.some((o) => o.id !== id && !takenBack(o.id) && sameEdit(o, w)))
            .map((w) => ({ id, start: w.start, end: w.end, text: w.was })),
        );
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
      (e.value.free ? withCountry(f, e.value.free) : undefined) ??
      (canWriteMarking(e.value.reading?.result) ? e.value.reading?.result?.text : undefined);
    const lines = f?.rule.predicate === 'no_markings' ? reviewed.edits[id] : undefined;
    if (typed && lines) {
      out.push(...lines.map((l) => ({ ...l, text: l.text.replace(l.text.trim(), () => typed) })));
      continue;
    }
    const put = f ? undefined : reviewed.written.filter((w) => w.id === id);
    if (typed && (f || put?.length === 1))
      out.push(
        ...(reviewed.places[id] ?? put ?? []).map((s) => ({
          id,
          ...s,
          text: s.start === s.end ? `${typed} ` : typed,
        })),
      );
  }
  return out;
}

export interface CallPort {
  postMessage(message: unknown): void;
  addEventListener(type: 'message', listener: (event: { data: unknown }) => void): void;
}
type Call = { id: number; name: 'check' | 'proposals' | 'vocabulary'; text: string; request: string };
type Reply = { id: number; value: string } | { id: number; error: string };

export function serveCalls(port: CallPort, calls: EngineCalls): void {
  port.addEventListener('message', async ({ data }) => {
    const { id, name, text, request } = data as Call;
    try {
      if (name === 'vocabulary' && !calls.vocabulary) throw new Error('This Marque build cannot look anything up.');
      port.postMessage({
        id,
        value: await (name === 'vocabulary' ? calls.vocabulary!(request) : calls[name](text, request)),
      });
    } catch (e) {
      port.postMessage({ id, error: e instanceof Error ? e.message : String(e) });
    }
  });
}

export function callOver(port: CallPort): Required<EngineCalls> & { fail(reason: string): void } {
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
    vocabulary: (request) => send('vocabulary', '', request),
    fail(reason) {
      dead = reason;
      open.forEach((call) => call.reject(new Error(reason)));
      open.clear();
    },
  };
}
