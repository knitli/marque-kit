// SPDX-FileCopyrightText: 2026 Knitli Inc.
//
// SPDX-License-Identifier: AGPL-3.0-only

import { heading, undoButton } from './icons.ts';
import type {
  NativeImpliedNotWritten,
  NativeMarkingFinding,
  NativeReadinessStatus,
} from '@knitli/marque-kit-core/native-wire';
import { isParsedNativeDocumentReadiness, sourceListFor, sourceListText } from '@knitli/marque-kit-core/native-wire';
import { missingNoticeLines, openNotices, unreadSourceLines, type NoticeView } from '@knitli/marque-kit-core/notices';
import { render as mark, settle, resettle, relabel, el, say, button } from './marking.ts';
import {
  appendAcknowledgementIssue,
  disclosedReading,
  showsAll,
  hasDefinitiveSourceBasis,
  disclosedAsks,
  disclosedBasis,
  disclosedAppendRequest,
  isDisclosedState,
  isDisclosedRequest,
  empty,
  newActRequestId,
  see,
  linted,
  snapshot,
  docView,
  decision,
  answered,
  answersCountry,
  canon,
  sameBasis,
  sameOperativeBasis,
  documentReadinessEvaluationBasis,
  effectiveReady,
  writeConfirmationToken,
  acceptedReplacements,
  isArtifact,
  settledField,
  canWriteMarking,
} from '@knitli/marque-kit-core/state';
import { GATE, rung, waits, artRung, artWaits, sections, type Sections } from '@knitli/marque-kit-core/attention';
import { headingOf } from '@knitli/marque-kit-core/headings';
import { cite, describe, hasTip, tips, closeWithin } from './help.ts';
import { check, watch, release } from './theme.ts';
import type {
  Asks,
  Act,
  ActAppendBinding,
  ActAppendRefusal,
  ActAppendRequest,
  AppendActResult,
  ActValue,
  Anchor,
  ArtifactField,
  FieldChoice,
  ArtifactView,
  Doc,
  DocumentIntake,
  EngineState,
  EvaluationBasis,
  HistoryDisclosure,
  Finding,
  FindingView,
  Host,
  LogEntry,
  MarkingLike,
  Moment,
  PendingAppend,
  Rule,
  Rung,
  Snapshot,
  State,
  Subject,
  Tab,
  ThemeReport,
} from '@knitli/marque-kit-core/types';

export { rung, markClass, sections } from '@knitli/marque-kit-core/attention';
export type { Attention, Sections } from '@knitli/marque-kit-core/attention';

export const UNDO_MS = 8000;
const DONE: Record<Act, string> = {
  answered: 'Answered',
  changed: 'Changed',
  kept_as_written: 'Kept as written',
  deferred: 'Will ask at finalize',
  declined: 'Left for someone else',
};

type Stamp = [tone: string, word: string];
interface Receiptable extends Placed {
  rule?: Rule | undefined;
  marking?: Finding['marking'] | undefined;
  history?: LogEntry[] | undefined;
}
interface Draft {
  key: string;
  asked: string | undefined;
  value: string | undefined;
  radio: boolean;
  ticked?: boolean;
  focused: boolean;
}
export type { HistoryDisclosure } from '@knitli/marque-kit-core/types';
type HistoryDisclosureHost = Pick<
  Host,
  'actBinding' | 'currentBasis' | 'currentDisclosureRevision' | 'historyDisclosure'
>;
export interface Session extends HistoryDisclosureHost {
  schema?: string;
  classifier_id?: string;
  engine_version?: string;
  session_root?: string;
}
interface Placed {
  anchor?: Anchor | null | undefined;
  kind?: string | null | undefined;
  scope?: string | null | undefined;
}
export interface MountOptions extends Host {
  doc?: Doc | null;
  state?: State;
}
export interface Update {
  doc?: Doc | null;
  engine?: EngineState;
  moment?: Moment;
  readOnly?: boolean;
  state?: State;
  actBinding?: ActAppendBinding | null;
  currentDisclosureRevision?: string | null;
  historyDisclosure?: HistoryDisclosure | null;
  linted?: number | undefined;
  seq?: number | undefined;
  open?: string | null | undefined;
}
export interface Mounted {
  readonly theme: ThemeReport | null;
  destroy(): void;
  update(next: Update): void;
  view(): Doc | null;
  readonly state: State;
  host: Host;
}

let uid = 0;
const draftContext = new WeakMap<HTMLElement, { asked: string; reading?: string }>();
const picks = (x: HTMLInputElement): boolean => x.type === 'radio' || x.type === 'checkbox';
const drafts = (body: HTMLElement, acting: string | null = null): Draft[] =>
  [...body.querySelectorAll<HTMLInputElement>('[data-draft]')]
    .filter((x) => draftContext.has(x) && (!acting || !x.dataset.draft?.startsWith(`${acting}:`)))
    .filter((x) =>
      x.type === 'radio'
        ? x.checked
        : x.type === 'checkbox'
          ? x.checked !== x.defaultChecked || x.dataset.opened
          : x.dataset.opened || (x.value.trim() && x.value !== x.defaultValue),
    )
    .map((x) => ({
      key: x.dataset.draft ?? '',
      asked: draftContext.get(x)?.asked,
      value: picks(x) ? draftContext.get(x)?.reading : x.value,
      radio: x.type === 'radio',
      ...(x.type === 'checkbox' && { ticked: x.checked }),
      focused: x === document.activeElement,
    }));
function restore(body: HTMLElement, list: Draft[], reopen = true): void {
  const find = (d: Draft): HTMLInputElement | undefined => {
    const matches = [...body.querySelectorAll<HTMLInputElement>('[data-draft]')].filter(
      (x) =>
        x.dataset.draft === d.key &&
        draftContext.get(x)?.asked === d.asked &&
        (d.radio || d.ticked !== undefined ? picks(x) && draftContext.get(x)?.reading === d.value : !picks(x)),
    );
    return matches.length === 1 ? matches[0] : undefined;
  };
  for (const d of list) {
    let n = find(d);
    if (!n && !d.radio && reopen) {
      [...body.querySelectorAll<HTMLElement>('[data-change]')]
        .find((x) => x.dataset.change === d.key && draftContext.get(x)?.asked === d.asked)
        ?.click();
      n = find(d);
    }
    if (!n) continue;
    if (picks(n)) {
      n.checked = d.ticked ?? true;
      n.dispatchEvent(new Event('change'));
    } else {
      n.value = d.value ?? '';
      n.dispatchEvent(new Event('input'));
    }
    if (d.focused) n.focus();
  }
}
const placed = <T extends HTMLElement>(m: T): T => {
  queueMicrotask(() => settle(m));
  return m;
};
const SHORT: Record<string, string> = { front_marking: 'BANNER', authority_block: 'CAB' };
const NAME: Record<string, string> = { front_marking: 'Banner', authority_block: 'Authority block' };
const page = (f: Placed): number | null => (f.anchor?.kind === 'page' ? (f.anchor.page ?? null) : null);
const where = (f: Placed): string =>
  f.anchor?.portion
    ? `¶${f.anchor.portion}`
    : page(f) != null
      ? `p${page(f)}`
      : SHORT[f.kind ?? ''] || (f.scope === 'document' || f.anchor?.kind === 'document' ? 'DOC' : '—');
const spokenWhere = (f: Placed): string =>
  f.anchor?.portion
    ? `Paragraph ${f.anchor.portion}`
    : page(f) != null
      ? `Page ${page(f)}`
      : NAME[f.kind ?? ''] || 'The document';
const NAMED_PLACES = 5;
const elsewhere = (f: Placed, others: readonly Anchor[]): string => {
  const own = spokenWhere(f);
  const spoken = others.map((anchor) => spokenWhere({ anchor }));
  const named = [...new Set(spoken)].filter((name) => name !== own).slice(0, NAMED_PLACES);
  const left = spoken.filter((name) => !named.includes(name)).length;
  const more = left ? [`${left} other ${left === 1 ? 'place' : 'places'}`] : [];
  const all = [...named.map((name) => name.toLowerCase()), ...more];
  return `The same at ${[all.slice(0, -1).join(', '), all.at(-1)].filter(Boolean).join(' and ')}.`;
};
const FORMATS: Record<string, (t: string) => boolean> = {
  YYYYMMDD: (t) => {
    if (!/^\d{8}$/.test(t)) return false;
    const d = new Date(Date.UTC(+t.slice(0, 4), +t.slice(4, 6) - 1, +t.slice(6)));
    return (
      d.getUTCFullYear() === +t.slice(0, 4) && d.getUTCMonth() === +t.slice(4, 6) - 1 && d.getUTCDate() === +t.slice(6)
    );
  },
  event: (t) => /[A-Za-z]/.test(t) && /\S\s+\S/.test(t),
  '25X#/50X#/75X#': (t) => /^(25|50|75)X\d+(-[A-Z]+)?$/.test(t),
};
const fits = (format: string | null | undefined, t: string): boolean => {
  if (!format) return true;
  const alts = format.split('|').map((s) => s.trim());
  return alts.some((f) => FORMATS[f]?.(t) ?? true);
};
const isMarking = (v: unknown): v is MarkingLike =>
  typeof v === 'string' || typeof (v as { text?: unknown } | null | undefined)?.text === 'string';
const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

const changes = (list: Subject[]): number =>
  list.filter((f) => f.outcome?.result && f.marking?.as_written && f.outcome.result.text !== f.marking.as_written.text)
    .length;

const wasAsked = (f: Subject): boolean =>
  !!f.asked || !!f.history?.some((e) => e.act === 'answered' && !e.value?.apply);
const SHAPE: Record<Rung, string> = {
  quiet: '',
  noticeable: '',
  advisory: 'can-act',
  action: 'must-act',
  blocking: 'must-act',
};
const STAMP: Record<Rung, Stamp> = {
  quiet: ['quiet', 'Done'],
  noticeable: ['quiet', 'Changed'],
  advisory: ['act', 'Alternative'],
  action: ['attn', 'Needs you'],
  blocking: ['attn', 'Blocks finalize'],
};
const takesOut = (f: Subject): boolean => f.outcome?.result?.text === '';
const offered = (f: Subject): boolean =>
  (f.outcome?.kind === 'available' || f.outcome?.kind === 'generated') && !!f.outcome.result;
const advisory = (f: Subject): Stamp => [
  'act',
  'asks' in f && f.asks
    ? 'Question'
    : offered(f)
      ? 'Correction'
      : f.outcome?.kind === 'chosen_over'
        ? 'Alternative'
        : 'Note',
];
const shapeOf = (f: Subject, r: Rung, moment?: Moment): string => (waits(f, moment) ? 'absent' : SHAPE[r]);
function stampOf(f: Subject, r: Rung, moment?: Moment): Stamp {
  if (f.overridden) return ['quiet', 'Reported'];
  if (answered(f)) return ['quiet', wasAsked(f) ? 'Answered' : 'Changed'];
  if (r === 'blocking')
    return ['attn', f.blocks === 'now' ? 'Blocks now' : moment === 'send' ? 'Blocks sending' : 'Blocks finalize'];
  if ((r === 'action' || r === 'advisory') && f.deferred) return ['quiet', 'At finalize'];
  if (waits(f, moment)) return ['quiet', 'At finalize'];
  return r === 'advisory' ? advisory(f) : STAMP[r];
}

const canRecordAct = (host: Host): boolean => typeof host.onAct === 'function';
const canWriteDocument = (host: Host): boolean => canRecordAct(host) && !host.readOnly;

const ASKED_YES_OR_NO = new Set(['not_marking', 'unclassified']);

function choices(f: FindingView, a: Asks, host: Host, help: string[]): HTMLElement {
  const box = el('div', 'mq-picks-one');
  const readings = a.options === 'outcome.readings' ? (f.outcome.readings ?? []) : a.options || [];
  readings.forEach((reading, index) => {
    if (reading.result && !canWriteMarking(reading.result)) return;
    const pick = button('ghost', '', () => host.onAct?.(f, 'answered', { reading, index }));
    if (reading.result) pick.append(mark(reading.result, { size: 'sm', help }));
    else pick.append(reading.reading);
    box.append(pick);
  });
  const space = f.marking?.shape === 'absent' ? 'Type it in the gold space.' : 'Type it on the page.';
  box.append(el('p', 'mq-p', box.childElementCount ? 'Or type it on the page.' : space));
  return box;
}

function asks(f: FindingView, host: Host, r: Rung, help: string[]): HTMLElement | null {
  const a = f.asks;
  if (!a) return null;
  if (!canRecordAct(host)) return el('p', 'mq-p', 'This host cannot record actions.');
  if (host.readOnly) {
    const routes = el('div', 'mq-ask');
    routes.append(el('p', 'mq-p', 'This document is read-only. You can’t answer it here.'));
    const actions = el('div', 'mq-acts');
    if (r !== 'blocking' && !GATE.has(host.moment) && f.deferred !== 'deferred')
      actions.append(button('ghost', 'Ask me at finalize', () => host.onAct?.(f, 'deferred')));
    if (actions.childElementCount) routes.append(actions);
    return routes;
  }
  if (host.brief && a.field?.type === 'marking') return choices(f, a, host, help);
  const form = el('form', 'mq-ask');
  const name = `ask-${f.id}-${++uid}`;
  let chosen: ActValue | null = null;
  const err = el('div', 'err');
  err.id = `${name}-err`;
  err.setAttribute('role', 'alert');
  const shape =
    ({ portion: /^\([A-Z0-9/ ,_-]+\)$/, banner: /^[A-Z0-9/ ,_-]+$/ } as Record<string, RegExp>)[
      a.field?.format ?? ''
    ] || /^\(?[A-Z0-9/ ,_-]+\)?$/;
  const commit = () => {
    const typed = chosen?.free;
    const country = a.field?.format === 'country';
    const fits = (t: string): boolean =>
      country ? answersCountry(t, f.marking?.as_written?.text ?? '') : shape.test(t) && /[A-Z]/.test(t);
    if (typed && a.field?.type === 'marking' && !fits(typed)) {
      fld.classList.add('bad');
      err.textContent =
        a.field?.format === 'portion'
          ? 'That isn’t a portion marking. Type it in capitals, in parentheses, as it should appear.'
          : country
            ? 'Type the country’s three-letter code, such as GBR, or the whole marking.'
            : 'That isn’t a marking. Type it in capitals, as it should appear.';
      free.focus();
      return;
    }
    if (chosen) return host.onAct?.(f, 'answered', chosen);
    fld.classList.add('bad');
    err.textContent = form.querySelector('input[type=radio]')
      ? 'Pick one reading, or type an answer.'
      : 'Type an answer.';
    (form.querySelector<HTMLInputElement>('input[type=radio]') || free).focus();
  };
  const clear = () => {
    fld.classList.remove('bad');
    err.textContent = '';
  };
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    commit();
  });
  const options = a.options === 'outcome.readings' ? (f.outcome.readings ?? []) : a.options || [];

  const askedKey = canon({ asked: disclosedAsks(a), basis: f.evaluationBasis && disclosedBasis(f.evaluationBasis) });
  const maskedQuestion = !showsAll(f.marking?.as_written) || options.some((option) => !showsAll(option.result));
  const restoreDraft = !maskedQuestion || hasDefinitiveSourceBasis(f.evaluationBasis, f.evaluationBasis);
  const fs = el('fieldset', 'mq-opts');
  fs.append(el('legend', null, a.text));
  options.forEach((o, i) => {
    const lab = el('label', 'mq-opt');
    const inp = el('input');
    inp.type = 'radio';
    inp.name = name;
    inp.value = String(i);
    inp.dataset.draft = `${f.id}:reading`;
    if (restoreDraft) draftContext.set(inp, { asked: askedKey, reading: canon(disclosedReading(o)) });
    inp.addEventListener('change', () => {
      chosen = { reading: o, index: i };
      free.value = '';
      clear();
    });
    const txt = el('div', 'mq-txt');
    txt.append(el('div', 'mq-pr', o.reading));
    if (o.result) txt.append(placed(mark(o.result, { size: 'sm', help })));
    lab.append(inp, txt);
    fs.append(lab);
  });
  form.append(fs);

  const fld = el('div', 'mq-field');
  const type =
    a.field?.format === 'country'
      ? 'ype the country code'
      : a.field?.type === 'marking'
        ? 'ype the marking'
        : 'ype your answer';
  const lab = el('label', null, Array.isArray(a.options) && !a.options.length ? `T${type}` : `Or t${type}`);
  lab.htmlFor = `${name}-free`;
  const free = el('input', 'mono');
  free.id = `${name}-free`;
  free.type = 'text';
  free.dataset.draft = `${f.id}:free`;
  if (restoreDraft) draftContext.set(free, { asked: askedKey });
  free.placeholder = a.field?.hint || 'Type an answer';
  free.addEventListener('input', () => {
    const t = free.value.trim();
    chosen = t ? { free: t } : chosen?.reading ? chosen : null;
    if (t) {
      form.querySelectorAll<HTMLInputElement>('input[type=radio]').forEach((x) => {
        x.checked = false;
      });
      clear();
    }
  });
  free.setAttribute('aria-describedby', err.id);
  fld.append(lab, free, err);
  if (a.field?.waits_on) fld.append(el('div', 'hint', `Waits on ${a.field.waits_on.replace(/_/g, ' ')}.`));
  form.append(fld);

  const acts = el('div', 'mq-acts');
  acts.append(button('attn', 'Answer', commit));
  if (!host.brief && r !== 'blocking' && !GATE.has(host.moment) && f.deferred !== 'deferred')
    acts.append(button('ghost', 'Ask me at finalize', () => host.onAct?.(f, 'deferred')));
  form.append(acts);
  return form;
}

export function card(f: FindingView, host: Host = {}): HTMLElement {
  const moment = host.moment;
  const r = rung(f, moment);
  const help = host.vocab ? (f.says.help || []).filter((k) => hasTip(host.vocab, k)) : [];
  const c = el('article', `mq-card ${shapeOf(f, r, moment)}`.trim());
  c.dataset.finding = f.id;
  c.dataset.rung = r;

  const head = el('div', 'mq-card-head');
  head.append(el('span', 'mq-label', where(f)));
  const [tone, word] = stampOf(f, r, moment);
  head.append(el('span', `mq-stamp ${tone}`, word));
  c.append(head);

  if (r === 'blocking' && !host.brief) {
    c.append(
      el(
        'p',
        'mq-p',
        f.blocks === 'now'
          ? 'Marque stopped here. Nothing else is fixed until this is settled.'
          : moment === 'send'
            ? 'You tried to send. This has to be answered first.'
            : 'This has to be answered before the document can be finalized.',
      ),
    );
  }

  if (answered(f)) {
    const v: ActValue = decision(f)?.value ?? {};
    const done = takesOut(f) ? 'Taken out.' : 'Changed.';
    c.append(el('h3', 'mq-q', v.reading?.reading || (wasAsked(f) && v.free ? `You wrote ${v.free}.` : done)));
  } else if (f.overridden) {
    c.append(el('p', 'mq-p', 'Kept as written. Marque will report it.'));
  } else if (host.brief) {
    c.append(heading('mq-h', headingOf(f)));
    if (f.asks && ASKED_YES_OR_NO.has(f.asks.kind)) c.append(el('p', 'mq-p', f.asks.text));
  } else {
    if (f.asks) c.append(say('h3', 'mq-q', f.asks.text));
    c.append(say('p', 'mq-p', f.says.text));
    if (f.also_at?.length) c.append(el('p', 'mq-p', elsewhere(f, f.also_at)));
  }

  const result =
    f.outcome?.result && !takesOut(f) && (f.outcome.kind !== 'choices' || answered(f)) ? f.outcome.result : null;
  if (f.marking?.as_written && !result && !f.overridden) {
    const ctx = el('div', 'mq-was');
    if (!host.brief) ctx.append(el('span', null, 'As written'));
    ctx.append(placed(mark(f.marking.as_written, { size: 'sm', help })));
    c.append(ctx);
  } else if (f.marking?.as_written && result && !f.overridden) {
    const was = el('div', 'mq-was');
    was.append(
      el('span', null, offered(f) && !answered(f) ? 'Now' : 'Was'),
      placed(mark(f.marking.as_written, { size: 'sm', help })),
      el('span', null, '→'),
    );
    was.append(
      placed(
        mark(result, {
          size: 'sm',
          help,
          state: r === 'noticeable' || r === 'quiet' ? 'changed' : undefined,
        }),
      ),
    );
    c.append(was);
  } else if (!f.marking?.as_written && result && !answered(f) && offered(f) && !f.overridden) {
    const add = el('div', 'mq-was');
    add.append(el('span', null, 'To add'), placed(mark(result, { size: 'sm', help })));
    c.append(add);
  } else if (!f.marking?.as_written && answered(f) && f.outcome?.result) {
    const now = el('div', 'mq-was');
    now.append(el('span', null, 'Now'), placed(mark(f.outcome.result, { size: 'sm' })));
    c.append(now);
  }

  if (!host.brief && f.moves?.length && !answered(f) && !f.overridden) {
    const names = [...new Set(f.moves)].map((k) => `the ${(NAME[k] || k.replace(/_/g, ' ')).toLowerCase()}`);
    c.append(el('p', 'mq-p', `What you decide here changes ${names.join(' and ')}.`));
  }

  if (
    canWriteDocument(host) &&
    (f.outcome?.kind === 'chosen_over' || f.outcome?.kind === 'generated') &&
    f.outcome.readings?.length &&
    !f.overridden &&
    !answered(f)
  ) {
    const alt = f.outcome.readings[0]!;
    const dep = el('div', 'mq-dep');
    dep.append(el('span', null, 'Or, as you also wrote:'));
    if (alt.result) dep.append(placed(mark(alt.result, { size: 'sm', help })));
    dep.append(button('ghost', alt.reading, () => host.onAct?.(f, 'changed', { reading: alt, index: 0 })));
    c.append(dep);
  }

  const ask = asks(f, host, r, help);
  if (ask) c.append(ask);

  if (canWriteDocument(host) && f.outcome?.fallback && r === 'blocking') {
    const fb = el('div', 'mq-dep');
    fb.append(el('span', null, "If no one can answer, Marque's most restrictive form keeps every stated equity:"));
    fb.append(placed(mark(f.outcome.fallback.result, { size: 'sm' })));
    fb.append(el('span', null, 'The host decides whether to apply it or hold.'));
    c.append(fb);
  }

  const foot = el('div', 'mq-foot');
  if (
    host.brief ||
    f.says.citation ||
    f.says.caveat ||
    f.outcome?.because ||
    f.outcome?.readings?.length ||
    r === 'noticeable'
  ) {
    const why = el('a', 'mq-why', 'Why?');
    why.href = '#';
    why.addEventListener('click', (e) => {
      e.preventDefault();
      host.onHelp?.({ kind: 'why', finding: f, rung: r, anchor: why, ...(host.brief && { brief: true }) });
    });
    foot.append(why);
  }
  const ct = host.brief ? null : cite(f.says.citation, host);
  if (ct) foot.append(ct);
  if (canWriteDocument(host) && answered(f)) {
    const back = (): void => host.onAct?.(f, 'changed', null);
    foot.append(wasAsked(f) ? button('ghost', 'Change my answer', back) : undoButton(back));
  } else if (canRecordAct(host) && f.overridden)
    foot.append(button('ghost', 'Fix it after all', () => host.onAct?.(f, 'changed', null)));
  else if (
    canRecordAct(host) &&
    (f.can_keep_level ||
      (takesOut(f) && !answered(f)) ||
      ((r === 'noticeable' || r === 'advisory') &&
        (f.outcome?.kind === 'applied' || f.outcome?.kind === 'chosen_over')))
  )
    foot.append(button('ghost', 'Keep as written', () => host.onAct?.(f, 'kept_as_written')));
  if (canWriteDocument(host) && offered(f) && !answered(f) && !f.overridden) {
    const acts = el('div', 'mq-acts');
    const apply = takesOut(f) ? 'Take it out' : 'Apply';
    acts.append(button('act', apply, () => host.onAct?.(f, 'answered', { apply: true })));
    if (host.brief) foot.prepend(acts);
    else c.append(acts);
  }
  if (foot.childElementCount) c.append(foot);
  return c;
}

const artStamp = (a: ArtifactView, r: Rung, moment?: Moment): Stamp =>
  r === 'blocking'
    ? ['attn', stampOf(a, r, moment)[1]]
    : r === 'action'
      ? artWaits(a, moment)
        ? ['quiet', 'At finalize']
        : ['attn', 'Needs you']
      : a.applying
        ? ['quiet', 'To be written']
        : a.state === 'present_not_required'
          ? ['act', 'Not required']
          : a.state === 'absent_but_required' && a.derived_value
            ? ['act', 'Derived']
            : a.state === 'present_not_canonical'
              ? ['quiet', 'Changed']
              : ['quiet', 'Done'];

export function row(f: Subject, host: Host = {}, doc?: Doc | null): HTMLDivElement {
  const r = isArtifact(f) ? artRung(f, host.moment) : rung(f, host.moment);
  const li = el('div', 'mq-row-item');
  li.dataset.finding = f.id;
  li.tabIndex = 0;
  li.setAttribute('role', 'button');
  if (!host.narrow) li.setAttribute('aria-expanded', 'false');
  li.append(el('span', 'where', where(f)));
  const what = el('div', 'what');
  what.append(say('div', 'say', f.asks ? f.asks.text : f.says.text));
  const m = (takesOut(f) ? null : f.outcome?.result) || f.marking?.as_written;
  if (m) what.append(mark(m, { form: 'folded', size: 'xs' }));
  li.append(what);
  const end = el('div', 'end');
  const [tone, word] = isArtifact(f) ? artStamp(f, r, host.moment) : stampOf(f, r, host.moment);
  end.append(el('span', `mq-stamp sm ${tone}`, word));
  li.append(end);
  const toggle = (open: boolean): void => {
    const next = li.nextElementSibling;
    if (next?.classList.contains('mq-row-detail')) next.remove();
    li.classList.toggle('open', open);
    li.setAttribute('aria-expanded', String(open));
    if (!open) return;
    li.closest('.mq-pane')
      ?.querySelectorAll('.mq-row-item.open')
      .forEach((o) => {
        if (o !== li) {
          o.nextElementSibling?.remove();
          o.classList.remove('open');
          o.setAttribute('aria-expanded', 'false');
        }
      });
    const d = el('div', 'mq-row-detail');
    d.append(isArtifact(f) ? artifact(f, host, doc) : card(f, host));
    if (host.vocab) relabel(d, host.vocab);
    d.addEventListener('keydown', (e) => {
      if (
        e.key !== 'Escape' ||
        e.defaultPrevented ||
        (e.target instanceof Element && e.target.getAttribute('aria-describedby')?.startsWith('mq-tip'))
      )
        return;
      e.preventDefault();
      toggle(false);
      host.onOpen?.(null);
      li.focus();
    });
    li.after(d);
  };
  const click = () => {
    if (host.narrow) {
      host.onOpen?.(f);
      host.onJump?.(f);
      return;
    }
    const open = !li.classList.contains('open');
    toggle(open);
    host.onOpen?.(open ? f : null);
    if (open) host.onJump?.(f);
  };
  li.addEventListener('click', click);
  li.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    e.preventDefault();
    click();
    const d = li.classList.contains('open') ? li.nextElementSibling : null;
    (
      d?.querySelector<HTMLElement>('input[type=radio]:checked') || d?.querySelector<HTMLElement>('input, button')
    )?.focus();
  });
  if (host.open === f.id && !host.narrow) queueMicrotask(() => toggle(true));
  return li;
}

const due = (a: ArtifactView): boolean =>
  a.state === 'absent_but_required' && !!a.derived_value && a.fixability === 'fixable';
const unwritable = (doc: Doc, host: Host): number => (host.readOnly ? doc.document.artifacts.filter(due).length : 0);
const confirmedAgainst = (doc: Doc): EvaluationBasis | null | undefined => {
  const verdict = doc.document.native_document_readiness;
  return isParsedNativeDocumentReadiness(verdict)
    ? documentReadinessEvaluationBasis(verdict)
    : doc.document.evaluation?.basis;
};
const unconfirmedWrites = (doc: Doc, host: Host): string[] =>
  [
    ...new Set([
      ...(doc.document.awaitingWrites ?? []),
      ...(host.requiredWrites ?? []),
      ...doc.document.artifacts.filter(due).map((a) => a.id),
    ]),
  ].filter((token) => {
    const basis = confirmedAgainst(doc);
    const confirmation = basis && writeConfirmationToken(token, basis);
    return !confirmation || !(host.confirmedWrites ?? []).includes(confirmation);
  });
const ready = (doc: Doc, host: Host): boolean =>
  effectiveReady(doc, {
    ...host,
    requiredWrites: [...(host.requiredWrites ?? []), ...doc.document.artifacts.filter(due).map((a) => a.id)],
  });
const holding = (doc: Doc, host: Host = {}): string[] => [
  ...new Set([
    ...doc.document.blocking,
    ...(doc.document.pending || []),
    ...unconfirmedWrites(doc, host),
    ...(host.requiredAcceptanceChecks ?? [])
      .filter((id) => {
        const basis = confirmedAgainst(doc);
        const confirmation = basis && writeConfirmationToken(id, basis);
        return !confirmation || host.acceptanceChecks?.[id] !== confirmation;
      })
      .map((id) => `check:${id}`),
  ]),
];
const held = (doc: Doc, host: Host): number => holding(doc, host).length;

export function status(doc: Doc | null, host: Host = {}): HTMLDivElement {
  const s = el('div', 'mq-status');
  s.setAttribute('role', 'status');
  s.append(el('span', 'mq-label', 'This document'));
  s.append(el('span', 'sep'));
  if (!doc || (host.engine && host.engine !== 'ok')) {
    s.append(el('span', 'mq-ui', '—'), el('span', 'mq-stamp quiet', ENGINE[host.engine ?? ''] || 'Not checked'));
    return s;
  }
  const banners = doc.document.artifacts.flatMap((a) =>
    a.kind === 'front_marking' && isMarking(a.derived_value) ? [a.derived_value] : [],
  );
  const text = (m: MarkingLike): string => (typeof m === 'string' ? m : m.text);
  if (banners[0] && banners.every((b) => text(b) === text(banners[0]!)))
    s.append(placed(mark(banners[0], { size: 'lg' })));

  const g = sections(doc, host.moment);
  const overrides = doc.findings.filter((f) => f.overridden).length;
  const words = (t: string): HTMLSpanElement => el('span', 'mq-small', t);
  const stuck = unwritable(doc, host);
  if (ready(doc, host) && !g.must.length) {
    s.append(el('span', 'mq-stamp', 'Ready'));
    if (overrides)
      s.append(
        el('span', 'mq-stamp', `${overrides} reported`),
        words(overrides === 1 ? 'one marking kept as written' : `${overrides} markings kept as written`),
      );
    else if (changes(g.done)) s.append(words(`${plural(changes(g.done), 'change', 'changes')} made quietly`));
  } else if (!g.must.length && doc.document.pending?.length) {
    s.append(
      el('span', 'mq-stamp', 'Not ready'),
      words(`${plural(doc.document.pending.length, 'answer', 'answers')} waiting to be written into the document`),
    );
  } else if (!g.must.length && stuck) {
    s.append(
      el('span', 'mq-stamp', 'Not ready'),
      words(`${plural(stuck, 'thing', 'things')} can't be written while the document is read-only`),
    );
  } else if (GATE.has(host.moment) && held(doc, host)) {
    s.classList.add('must');
    const n = held(doc, host);
    s.append(
      el('span', 'mq-stamp attn', 'Blocked'),
      words(`${plural(n, 'thing has', 'things have')} to be settled before it can go out`),
    );
  } else {
    if (g.must.length) {
      s.classList.add('must');
      s.append(el('span', 'mq-stamp attn', `${g.must.length} ${g.must.length === 1 ? 'needs' : 'need'} you`));
    } else s.append(el('span', 'mq-stamp', 'Not ready'));
    if (g.later.length) s.append(words(`${g.must.length ? 'and ' : ''}${g.later.length} before you finalize`));
  }
  return s;
}

const TRANSFORMATION_NAMES: Readonly<Record<string, string>> = {
  normalized_ascii_case: 'Normalized ASCII case',
  missing_opening_delimiter_at_boundary: 'Missing opening delimiter at the boundary',
  missing_list_separator: 'Read a list entry as separate codes where a separator was missing',
};
const RESOURCE_NAMES: Readonly<Record<string, string>> = {
  input_bytes: 'input bytes',
  input_records: 'input records',
  input_members: 'input members',
  items: 'items',
  support_edges: 'support edges',
  work: 'work',
  retained_bytes: 'retained bytes',
  output_bytes: 'output bytes',
};
const MAX_SOURCE_BYTES = 262_144;
const MAX_INTAKE_INDEX_ITEMS = 8_192;
const MAX_INTAKE_DISPLAY_CANDIDATES = 64;
const safeIndex = (value: unknown, max = Number.MAX_SAFE_INTEGER): value is number =>
  Number.isSafeInteger(value) && (value as number) >= 0 && (value as number) <= max;
const ownName = (names: Readonly<Record<string, string>>, key: string): string | undefined =>
  Object.prototype.hasOwnProperty.call(names, key) ? names[key] : undefined;

type SafeSpan = { start: number; end: number };
function safeSpan(value: unknown): SafeSpan | null {
  if (!Array.isArray(value) || value.length !== 2) return null;
  const [start, end] = value;
  if (!safeIndex(start, MAX_SOURCE_BYTES) || !safeIndex(end, MAX_SOURCE_BYTES) || start > end) return null;
  return { start, end };
}

type SafeTransformation = { name: string; start: number; end: number; observation: number };
function safeTransformation(row: unknown): SafeTransformation | null {
  if (!row || typeof row !== 'object') return null;
  const value = row as Record<string, unknown>;
  const name = typeof value.kind === 'string' ? ownName(TRANSFORMATION_NAMES, value.kind) : undefined;
  const span = safeSpan(value.span);
  if (!name || !span || !safeIndex(value.observation)) return null;
  return { name, ...span, observation: value.observation };
}

type SafeIntakeCandidate = {
  observation: number;
  span: SafeSpan;
  classification?: string;
  system?: 'FGI' | 'JOINT';
  ownerUnresolved: boolean;
};
const CLASSIFICATION_NAMES: Readonly<Record<string, string>> = {
  u: 'Unclassified',
  c: 'Confidential',
  s: 'Secret',
  ts: 'Top Secret',
  r: 'Restricted',
};
const FOREIGN_LEVEL_CODES: Readonly<Record<string, string>> = {
  unclassified: 'u',
  confidential: 'c',
  secret: 's',
  top_secret: 'ts',
  restricted: 'r',
};

function safeIntakeCandidate(row: unknown): SafeIntakeCandidate | null {
  if (!row || typeof row !== 'object') return null;
  const value = row as Record<string, unknown>;
  const span = safeSpan(value.span);
  if (!safeIndex(value.observation) || !span) return null;
  const hypothesis = value.hypothesis;
  const classificationCode =
    hypothesis && typeof hypothesis === 'object' && (hypothesis as Record<string, unknown>).kind === 'classification'
      ? String((hypothesis as Record<string, unknown>).classification)
      : undefined;
  const classification =
    classificationCode === undefined ? undefined : ownName(CLASSIFICATION_NAMES, classificationCode);
  const evidence = Array.isArray(value.evidence) ? value.evidence : [];
  let system: SafeIntakeCandidate['system'];
  let ownerUnresolved = false;
  for (const raw of evidence) {
    if (!raw || typeof raw !== 'object') continue;
    const item = raw as Record<string, unknown>;
    if (item.kind === 'known_lexical_token' && item.category === 'classification') {
      const levelCode = typeof item.level === 'string' ? ownName(FOREIGN_LEVEL_CODES, item.level) : undefined;
      if (levelCode === classificationCode && item.system === 'fgi') system = 'FGI';
      else if (levelCode === classificationCode && item.system === 'joint') system = 'JOINT';
    }
    if (item.kind === 'unresolved_owner') ownerUnresolved = true;
  }
  return {
    observation: value.observation,
    span,
    ...(classification && { classification }),
    ...(system && { system }),
    ownerUnresolved,
  };
}

function candidateProjection(intake: DocumentIntake): HTMLElement | null {
  if (intake.status === 'refused' || intake.status === 'unavailable') return null;
  const supplied = Array.isArray(intake.candidates) ? intake.candidates : null;
  const emitted = safeIndex(intake.candidate_count_emitted) ? intake.candidate_count_emitted : undefined;
  const total = safeIndex(intake.candidate_count) ? intake.candidate_count : undefined;
  if (supplied === null && emitted === undefined && total === undefined) return null;

  const bounded = supplied !== null && supplied.length <= MAX_INTAKE_INDEX_ITEMS && emitted === supplied.length;
  const candidates = bounded && supplied ? supplied.map(safeIntakeCandidate) : [];
  const retained = candidates.filter((candidate): candidate is SafeIntakeCandidate => candidate !== null);
  const full =
    intake.candidate_inventory_status === 'complete' &&
    bounded &&
    total !== undefined &&
    emitted === total &&
    retained.length === supplied?.length;
  const summary = el(
    'p',
    'mq-p',
    full
      ? `Source candidate details · ${plural(retained.length, 'candidate', 'candidates')} retained`
      : `Partial source evidence · ${retained.length} of ${total ?? emitted ?? '?'} candidates retained`,
  );
  const body = el('div', 'mq-source-evidence');
  body.append(summary);
  if (!full) {
    const resource = intake.projection_cutoff?.resource;
    const cutoff = typeof resource === 'string' ? ownName(RESOURCE_NAMES, resource) : undefined;
    body.append(
      el('p', 'mq-p', `Candidate evidence is incomplete${cutoff ? `; projection stopped at ${cutoff}` : ''}.`),
    );
  }
  if (retained.length) {
    const list = el('ul', 'mq-transforms');
    for (const candidate of retained.slice(0, MAX_INTAKE_DISPLAY_CANDIDATES)) {
      const parts: string[] = [];
      if (candidate.classification) {
        parts.push(`${candidate.system ? `${candidate.system} ` : ''}classification: ${candidate.classification}`);
      }
      if (candidate.ownerUnresolved) parts.push('Foreign ownership unresolved.');
      if (!parts.length) continue;
      list.append(el('li', 'mq-transform', parts.join(' · ')));
    }
    if (list.childElementCount) body.append(list);
    if (retained.length > MAX_INTAKE_DISPLAY_CANDIDATES) {
      body.append(el('p', 'mq-p', `Showing the first ${MAX_INTAKE_DISPLAY_CANDIDATES} candidate summaries.`));
    }
  }
  return body;
}

function candidateOwners(candidates: readonly unknown[]): Map<number, SafeSpan | null> {
  const owners = new Map<number, SafeSpan | null>();
  for (const candidate of candidates) {
    if (!candidate || typeof candidate !== 'object') continue;
    const value = candidate as Record<string, unknown>;
    const observation = value.observation;
    if (!safeIndex(observation)) continue;
    const span = safeSpan(value.span);
    if (owners.has(observation)) {
      owners.set(observation, null);
    } else {
      owners.set(observation, span);
    }
  }
  return owners;
}

function transformationReceipts(intake: DocumentIntake): HTMLDetailsElement {
  const status = ['complete', 'partial', 'refused', 'unavailable'].includes(intake.status)
    ? intake.status
    : 'unavailable';
  const refused = status === 'refused' || status === 'unavailable';
  let suppliedRows: unknown[] | null = null;
  let rows: SafeTransformation[] = [];
  let counted = false;
  let total: number | undefined;
  let ownerReferencesComplete = false;
  if (!refused) {
    const inputRows = intake.transformations;
    const inputCandidates = intake.candidates;
    const emittedCandidateCount = intake.candidate_count_emitted;
    suppliedRows = Array.isArray(inputRows) ? inputRows : null;
    const candidates = Array.isArray(inputCandidates) ? inputCandidates : null;
    counted = safeIndex(intake.transformation_count);
    total = counted ? intake.transformation_count : undefined;
    const bounded =
      suppliedRows !== null &&
      candidates !== null &&
      safeIndex(emittedCandidateCount) &&
      emittedCandidateCount === candidates.length &&
      suppliedRows.length + candidates.length <= MAX_INTAKE_INDEX_ITEMS;
    if (bounded && suppliedRows !== null && candidates !== null) {
      const owners = candidateOwners(candidates);
      for (const raw of suppliedRows) {
        const row = safeTransformation(raw);
        if (!row) continue;
        const owner = owners.get(row.observation);
        if (owner && owner.start <= row.start && row.end <= owner.end) rows.push(row);
      }
      ownerReferencesComplete = true;
    }
  }
  const complete =
    status === 'complete' &&
    counted &&
    suppliedRows !== null &&
    ownerReferencesComplete &&
    rows.length === suppliedRows.length &&
    rows.length === total;
  const partial = !complete && !refused;
  const summary = refused
    ? `Source transformations · ${status}`
    : complete && total === 0
      ? 'Source transformations · none recorded'
      : complete
        ? `Source transformations · ${total} recorded`
        : `Source transformations · ${status === 'partial' ? 'partial' : 'incomplete'} · ${rows.length} of ${counted ? total : '?'} retained`;
  const details = el('details', 'mq-engine mq-transform-receipt') as HTMLDetailsElement;
  details.append(el('summary', 'mq-h', summary));

  const body = el('div', 'mq-txt');
  body.append(el('p', 'mq-p', 'Read-only records from this lint. They do not change the source or affect readiness.'));
  if (partial) {
    const resource = intake.projection_cutoff?.resource;
    const cutoff = typeof resource === 'string' ? ownName(RESOURCE_NAMES, resource) : undefined;
    body.append(
      el(
        'p',
        'mq-p',
        `Partial receipt: ${rows.length} of ${counted ? total : 'an unknown number of'} transformations are retained${cutoff ? `; the projection stopped at ${cutoff}` : ''}.`,
      ),
    );
  } else if (refused) {
    body.append(el('p', 'mq-p', 'A complete transformation receipt was not available.'));
  }
  if (rows.length) {
    const list = el('ul', 'mq-transforms');
    for (const row of rows) {
      const item = el('li', 'mq-transform');
      item.append(
        el('span', 'mq-h', row.name),
        el('span', 'mq-p', `Original byte span ${row.start}–${row.end}`),
        el('span', 'mq-p', `Owning observation ${row.observation}`),
      );
      list.append(item);
    }
    body.append(list);
  }
  const candidateDetails = candidateProjection(intake);
  if (candidateDetails) body.append(candidateDetails);
  details.append(body);
  return details;
}

const ENGINE: Record<string, string> = { checking: 'Checking', failed: 'Stopped' };
const TITLES: Record<keyof Sections, string> = {
  must: 'Needs you',
  can: 'Worth a look',
  later: 'Before you finalize',
  done: 'Done quietly',
};

function engineState(host: Host): HTMLDivElement {
  const box = el('div', `mq-engine ${host.engine === 'failed' ? 'err' : ''}`.trim());
  const body = el('div', 'mq-txt');
  if (host.engine === 'checking') {
    body.append(
      el('div', 'mq-h', 'Checking the document…'),
      el('p', 'mq-p', 'Usually under a second. The pane fills in as results arrive.'),
    );
  } else if (host.engine === 'failed') {
    body.append(
      el('div', 'mq-h', 'Marque stopped before checking anything.'),
      el(
        'p',
        'mq-p',
        'A component failed its integrity check, so nothing was read or changed. The document is as you left it.',
      ),
    );
    const acts = el('div', 'mq-acts');
    acts.append(
      button('ghost', 'Try again', () => host.onRetry?.()),
      button('ghost', 'Copy the report for your administrator', () => host.onReport?.()),
    );
    body.append(acts);
  } else {
    body.append(
      el('div', 'mq-h', "The document hasn't been checked."),
      el('p', 'mq-p', "Marque isn't reachable from this pane. Markings on the page are as written."),
    );
    const acts = el('div', 'mq-acts');
    acts.append(button('ghost', 'Retry', () => host.onRetry?.()));
    body.append(acts);
  }
  box.append(body);
  return box;
}

function tabbed(p: HTMLElement, host: Host): HTMLElement {
  const on: Tab = host.tab === 'history' ? 'history' : 'findings';
  const bar = el('div', 'mq-tabs');
  bar.setAttribute('role', 'tablist');
  const panel = el('div', 'mq-panel');
  panel.setAttribute('role', 'tabpanel');
  panel.id = `mq-panel-${++uid}`;
  for (const [k, text] of [
    ['findings', 'Findings'],
    ['history', 'History'],
  ] as const) {
    const t = el('button', 'mq-tab', text);
    t.type = 'button';
    t.id = `${panel.id}-${k}`;
    t.dataset.tab = k;
    t.setAttribute('role', 'tab');
    t.setAttribute('aria-selected', String(k === on));
    t.tabIndex = k === on ? 0 : -1;
    if (k === on) {
      t.setAttribute('aria-controls', panel.id);
      panel.setAttribute('aria-labelledby', t.id);
    }
    t.addEventListener('click', () => host.onTab?.(k));
    t.addEventListener('keydown', (e) => {
      const to: Tab | null =
        e.key === 'Home'
          ? 'findings'
          : e.key === 'End'
            ? 'history'
            : e.key === 'ArrowLeft' || e.key === 'ArrowRight'
              ? k === 'findings'
                ? 'history'
                : 'findings'
              : null;
      if (!to) return;
      e.preventDefault();
      host.onTab?.(to);
    });
    bar.append(t);
  }
  p.append(bar, panel);
  return panel;
}

const did = (e: LogEntry): string =>
  e.act === 'changed' && e.value == null
    ? 'Taken back'
    : e.value?.apply
      ? 'Asked to apply'
      : e.value?.remove
        ? 'Asked to remove'
        : e.value?.fields
          ? 'Filled in'
          : DONE[e.act];

type DisclosedHistoryEntry = Extract<HistoryDisclosure['entries'][number], { status: 'available' }>;

function historyDisplay(doc: Doc, context: HistoryDisclosureHost): (entry: LogEntry) => DisclosedHistoryEntry | null {
  const p = context.historyDisclosure;
  const binding = context.actBinding;
  if (
    !p ||
    !binding?.documentId ||
    !binding.chain ||
    !context.currentDisclosureRevision?.trim() ||
    p.disclosureRevision !== context.currentDisclosureRevision ||
    p.documentId !== binding.documentId ||
    p.chain !== binding.chain ||
    !Array.isArray(p.entries) ||
    !sameBasis(p.basis, context.currentBasis) ||
    !sameBasis(binding.basis, context.currentBasis) ||
    !sameBasis(doc.document.evaluation?.basis, context.currentBasis)
  )
    return () => null;
  const requests = new Set<string>();
  const repeated = new Set<string>();
  const rows = new Map<number, HistoryDisclosure['entries'][number] | null>();
  for (const row of p.entries) {
    if (requests.has(row.requestId)) repeated.add(row.requestId);
    requests.add(row.requestId);
    rows.set(row.sequence, rows.has(row.sequence) ? null : row);
  }
  return (entry) => {
    const row = rows.get(entry.sequence);
    if (
      !entry.requestId ||
      !Number.isSafeInteger(entry.sequence) ||
      entry.sequence < 1 ||
      entry.binding?.documentId !== p.documentId ||
      entry.binding.chain !== p.chain ||
      row?.status !== 'available' ||
      row.requestId !== entry.requestId ||
      row.subjectId !== entry.id ||
      repeated.has(entry.requestId)
    )
      return null;
    return row;
  };
}
function history(doc: Doc, log: readonly LogEntry[], host: Host): HTMLElement {
  const display = historyDisplay(doc, host);
  const rows = el('div', 'mq-rows mq-history');
  const all: Subject[] = [...doc.findings, ...doc.document.artifacts];
  [...log].reverse().forEach((e, i, newest) => {
    const x = all.find((y) => y.id === e.id);
    const li = el('div', 'mq-row-item');
    li.dataset.act = e.act;
    li.append(el('span', 'where', x ? where(x) : e.about?.anchor ? where({ anchor: e.about.anchor }) : '—'));
    const what = el('div', 'what', did(e));
    const last = newest.findIndex((y) => y.id === e.id) === i;
    const force = last && !!x && [x.person, isArtifact(x) ? null : decision(x)].some((d) => d && canon(d) === canon(e));
    if (force && !isArtifact(x) && e.act === 'kept_as_written' && x.marking?.as_written)
      what.append(placed(mark(x.marking.as_written, { form: 'folded' })));
    const disclosed = display(e);
    if (disclosed?.text) what.append(el('span', 'mq-p', disclosed.text));
    if (disclosed?.marking) what.append(placed(mark(disclosed.marking, { form: 'folded' })));
    li.append(what);
    const back =
      force &&
      !e.value?.fields &&
      (e.act === 'kept_as_written' || ((e.act === 'answered' || e.act === 'changed') && e.value != null));
    if (back) {
      const end = el('div', 'end');
      if (canWriteDocument(host)) end.append(button('ghost', 'Take back', () => host.onAct?.(x, 'changed', null)));
      li.append(end);
    }
    const gone = x ? undefined : doc.document.withdrawn?.find((w) => w.id === e.id && w.written);
    if (last && gone && host.onTakeBack && canWriteDocument(host) && !e.value?.fields && e.value != null) {
      const end = el('div', 'end');
      end.append(button('ghost', 'Take back', () => host.onTakeBack?.(gone)));
      li.append(end);
    }
    rows.append(li);
  });
  return rows;
}

export function pane(doc: Doc | null, host: Host = {}): HTMLDivElement {
  const p = el('div', 'mq-pane');
  const head = el('div', 'mq-pane-head');
  const brand = el('div', 'mq-brand');
  brand.append('MAR', el('b', null, 'QUE'));
  head.append(brand);
  p.append(head);

  const down = host.engine && host.engine !== 'ok';
  const partial = host.engine === 'checking' && !!doc;
  if (!doc || (!partial && down)) {
    head.append(
      el(
        'span',
        `mq-stamp ${host.engine === 'failed' ? '' : 'quiet'}`.trim(),
        ENGINE[host.engine ?? ''] || 'Not checked',
      ),
    );
    p.append(status(null, host), engineState(host));
    return p;
  }

  const g = sections(doc, host.moment);
  const atGate = GATE.has(host.moment);
  head.append(
    partial
      ? el('span', 'mq-stamp quiet', 'Checking')
      : g.must.length
        ? el(
            'span',
            'mq-stamp attn',
            atGate && held(doc, host) ? 'Blocked' : `${g.must.length} ${g.must.length === 1 ? 'needs' : 'need'} you`,
          )
        : el('span', 'mq-stamp', ready(doc, host) ? 'Ready' : 'Not ready'),
  );
  p.append(status(doc, host));
  if (partial) p.append(engineState(host));
  if (doc.document.intake) p.append(transformationReceipts(doc.document.intake));

  if (host.readOnly) {
    const waiting = doc.document.pending?.length || 0;
    const ro = el('div', 'mq-engine');
    const body = el('div', 'mq-txt');
    body.append(
      el('div', 'mq-h', 'This document is read-only.'),
      el(
        'p',
        'mq-p',
        `Marque can show what it found but can't change the document. ${waiting ? `${plural(waiting, 'answer is', 'answers are')} waiting; answers` : 'Answers'} you give are kept for when it can be edited.`,
      ),
    );
    ro.append(body);
    p.append(ro);
  }

  const out = host.log?.length ? tabbed(p, host) : p;
  const findings = !host.log?.length || host.tab !== 'history';
  const notices = currentNotices(doc, host);
  if (!findings) out.append(history(doc, host.log!, host));
  else if (!g.must.length && !g.can.length && !g.later.length && !notices.length) {
    out.append(el('div', 'mq-empty', 'Nothing needs you.'));
  }

  for (const k of ['must', 'can', 'later', 'done'] as const) {
    const list = g[k];
    if (!list.length || !findings) continue;
    const sec = el('section', `mq-section ${k}`);
    const sh = el('div', 'mq-section-head');
    const id = `mq-sec-${k}-${++uid}`;
    const title = el('span', 'mq-label', TITLES[k]);
    title.id = id;
    sh.append(title, el('span', 'mq-count-pill', String(list.length)));
    sec.setAttribute('aria-labelledby', id);
    sec.append(sh);
    const rows = el('div', 'mq-rows');
    if (k === 'done') {
      const det = el('details', 'mq-quiet');
      if (list.some((f) => f.id === host.open)) det.open = true;
      const sum = el('summary', 'mq-row-item');
      const n = changes(list);
      sum.append(
        el('span', 'where', ''),
        el(
          'div',
          'what',
          `${n === list.length ? plural(n, 'change', 'changes') : `${list.length} done${n ? `, ${n} changed` : ''}`} · show`,
        ),
      );
      const end = el('div', 'end');
      end.append(el('span', 'mq-stamp sm quiet', n ? 'Changed' : 'Done'));
      sum.append(end);
      det.append(sum);
      list.forEach((f) => det.append(row(f, host, doc)));
      rows.append(det);
    } else list.forEach((f) => rows.append(row(f, host, doc)));
    sec.append(rows);
    out.append(sec);
  }
  if (notices.length && findings) out.append(noticeSection(notices, host));

  const foot = el('div', 'mq-pane-foot');
  const { onGate, onLookup, onReceipt } = host;
  foot.append(
    ...(onGate ? [button('ghost', 'Check before sending', () => onGate())] : []),
    ...(onLookup ? [button('ghost', 'Look up a code', (e) => onLookup(e.currentTarget as HTMLElement))] : []),
    ...(onReceipt ? [button('ghost', 'Receipt', () => onReceipt())] : []),
  );
  p.append(foot);
  return p;
}

export function sourceList(
  finding: NativeMarkingFinding,
  text: string,
  otherParts?: ReadonlyMap<string, string>,
): HTMLElement {
  const entries = sourceListFor(finding, text, otherParts);
  const section = el('section', 'mq-section');
  section.dataset.sourceList = '';
  section.dataset.copy = sourceListText(entries);
  section.append(el('h3', 'mq-label', 'Source list'));
  section.append(
    el(
      'p',
      'mq-p',
      `This document draws on ${plural(entries.length, 'source', 'sources')}. Keep this list on or with the document; each source keeps its own Declassify On.`,
    ),
  );
  const list = el('ol', 'mq-rows');
  for (const entry of entries) {
    const item = el('li', 'mq-source-line');
    item.append(el('span', 'mq-p', entry.source));
    item.append(
      el(
        'span',
        'mq-p',
        entry.declassify_on_kind === 'written'
          ? `Declassify On: ${entry.declassify_on}`
          : entry.declassify_on_kind === 'event'
            ? 'Declassify On: an event, as written in its authority block'
            : 'No Declassify On in its authority block',
      ),
    );
    list.append(item);
  }
  section.append(list);
  return section;
}

const CHOICE_JOIN = '; ';
function pickedIn(fld: ArtifactField): FieldChoice[] {
  const among = `${CHOICE_JOIN}${fld.value ?? ''}${CHOICE_JOIN}`;
  const found = (fld.choices ?? []).filter((c) => among.includes(`${CHOICE_JOIN}${c.write}${CHOICE_JOIN}`));
  return found.map((c) => c.write).join(CHOICE_JOIN) === fld.value ? found : [];
}
const named = (field: string): string => field.replace(/_/g, ' ').replace(/^\w/, (ch) => ch.toUpperCase());

export function artifact(a: ArtifactView, host: Host = {}, doc?: Doc | null): HTMLElement {
  const r = artRung(a, host.moment);
  const must = r === 'blocking' || r === 'action';
  const atGate = must && !artWaits(a, host.moment);
  const c = el('article', `mq-card ${atGate ? 'must-act' : a.state === 'absent_but_required' ? 'absent' : ''}`.trim());
  c.dataset.artifact = a.id;
  const head = el('div', 'mq-card-head');
  head.append(el('span', 'mq-label', NAME[a.kind] || a.kind));
  const [tone, word] = artStamp(a, r, host.moment);
  head.append(el('span', `mq-stamp ${tone}`, word));
  c.append(head);
  c.append(say('p', 'mq-p', a.says.text));
  if (a.derived_value) {
    c.append(
      isMarking(a.derived_value)
        ? placed(mark(a.derived_value, { size: 'lg', state: 'derived' }))
        : el('p', 'mq-p', 'Marque has a notice to add here.'),
    );
    if (a.placement) c.append(el('span', 'mq-place', `Placed: ${a.placement.replace(/_/g, ' ')}`));
    const fixes = a.state === 'absent_but_required' || a.state === 'present_not_canonical';
    if (a.applying && fixes) c.append(el('p', 'mq-p', 'Waiting to be written into the document.'));
    else if (a.fixability === 'fixable' && fixes && canWriteDocument(host)) {
      const acts = el('div', 'mq-acts');
      acts.append(button('act', 'Apply', () => host.onAct?.(a, 'answered', { apply: true })));
      c.append(acts);
    }
  }
  if (a.state === 'present_not_required' && !a.applying && canWriteDocument(host)) {
    const acts = el('div', 'mq-acts');
    acts.append(button('act', 'Remove it', () => host.onAct?.(a, 'answered', { remove: true })));
    c.append(acts);
  } else if (a.state === 'present_not_required' && a.applying)
    c.append(el('p', 'mq-p', 'Waiting to be removed from the document.'));
  if (a.fields) {
    const dl = el('div', 'mq-cab');
    const entry = (k: string, fld: ArtifactField, key: HTMLElement): HTMLSpanElement => {
      if (!canWriteDocument(host)) {
        const value = el('span', `v ${fld.state === 'blank' ? 'blank' : ''}`.trim(), fld.value || 'Not provided');
        value.setAttribute('aria-label', `${k.replace(/_/g, ' ')}: ${fld.value || 'not provided'}`);
        return value;
      }
      const v = el(fld.choices ? 'div' : 'span', 'v blank mq-field');
      const inp = el('input', 'mono');
      inp.type = 'text';
      inp.id = `${a.id}-${k}-${++uid}`;
      inp.dataset.draft = `${a.id}:${k}`;
      draftContext.set(inp, {
        asked: canon({ ...fld, evaluationBasis: fld.evaluationBasis && disclosedBasis(fld.evaluationBasis) }),
      });
      key.id = `${inp.id}-k`;
      inp.setAttribute('aria-labelledby', key.id);
      inp.placeholder = fld.format || '';
      inp.defaultValue = fld.value || '';
      const err = el('span', 'err');
      err.id = `${inp.id}-err`;
      err.setAttribute('role', 'alert');
      inp.setAttribute('aria-describedby', err.id);
      const boxes = (fld.choices ?? []).map((choice): [FieldChoice, HTMLInputElement] => {
        const box = el('input');
        box.type = 'checkbox';
        box.defaultChecked = pickedIn(fld).includes(choice);
        box.dataset.draft = inp.dataset.draft;
        draftContext.set(box, { asked: draftContext.get(inp)!.asked, reading: choice.write });
        box.addEventListener('change', () => {
          if (box.checked) inp.value = '';
        });
        return [choice, box];
      });
      if (boxes.length) {
        const set = el('fieldset', 'mq-opts mq-picks');
        set.append(el('legend', null, 'Pick each reason that applies'));
        for (const [choice, box] of boxes) {
          const holder = el('div', 'mq-pick');
          const lab = el('label', 'mq-opt');
          const txt = el('span', 'mq-txt');
          txt.append(el('span', 'mq-pick-cite', choice.label), el('span', 'mq-pr', choice.summary));
          lab.append(box, txt);
          holder.append(lab);
          describe(box, holder, choice.full_text, choice.source);
          set.append(holder);
        }
        v.append(set);
        inp.removeAttribute('aria-labelledby');
        if (pickedIn(fld).length) inp.defaultValue = '';
        inp.addEventListener('input', () => {
          if (inp.value.trim()) for (const [, box] of boxes) box.checked = false;
        });
        const typed = el('label', null, 'Or type the reason');
        typed.htmlFor = inp.id;
        v.append(typed);
      }
      const fill = () => {
        const t =
          inp.value.trim() ||
          boxes
            .filter(([, box]) => box.checked)
            .map(([choice]) => choice.write)
            .join(CHOICE_JOIN);
        if (!t || t === fld.value) return;
        if (!fits(fld.format, t)) {
          v.classList.add('bad');
          err.textContent = `That doesn’t fit this field. Use: ${(fld.format ?? '')
            .split('|')
            .map((s) => s.trim())
            .join(', or ')}.`;
          inp.focus();
          return;
        }
        host.onAct?.(a, 'answered', { fields: { [k]: t } });
      };
      inp.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          fill();
        }
      });
      v.append(inp);
      if (fld.hint) v.append(el('span', 'hint', fld.hint));
      v.append(button('ghost', 'Fill in', fill));
      v.append(err);
      return v;
    };
    const fields = a.fields;
    const opener = (label: string, k: string, fld: ArtifactField, key: HTMLElement, v: HTMLElement) => {
      const open = button('ghost', label, () => {
        const n = entry(k, fld, key);
        v.replaceWith(n);
        const i = n.querySelector('input')!;
        i.dataset.opened = '1';
        i.focus();
      });
      open.dataset.change = `${a.id}:${k}`;
      draftContext.set(open, {
        asked: canon({ ...fld, evaluationBasis: fld.evaluationBasis && disclosedBasis(fld.evaluationBasis) }),
      });
      return open;
    };
    for (const [k, fld] of Object.entries(fields)) {
      const key = el('span', 'k', named(k));
      dl.append(key);
      const settled = settledField(fields, k);
      if (fld.state === 'blank' && fld.instead_of && (settled || fld.choices)) {
        const v = el(
          'span',
          'v mq-ui-input',
          settled
            ? `Not needed: ${named(fld.instead_of)} is filled in.`
            : `Only in place of ${named(fld.instead_of)}, if you classified this yourself.`,
        );
        if (canWriteDocument(host))
          v.append(' ', opener(fld.choices ? 'Pick a reason' : 'Use this instead', k, fld, key, v));
        dl.append(v);
        continue;
      }
      if (fld.state === 'blank') {
        dl.append(entry(k, fld, key));
        continue;
      }
      const has = fld.state === 'known' || fld.state === 'derived';
      const v = el(
        'span',
        `v ${has ? 'derived' : ''}`.trim(),
        has
          ? (fld.value ?? '')
          : fld.state === 'waiting'
            ? `Waits on ${[fld.waits_on, fields[fld.waits_on ?? '']?.instead_of]
                .filter((x) => x != null)
                .map(named)
                .join(' or ')}`
            : fld.format || '',
      );
      if (fld.hint) v.title = fld.hint;
      if (has) v.append(' ', opener('Change', k, fld, key, v));
      dl.append(v);
    }
    c.append(dl);
    if (a.applying && !a.derived_value && a.state !== 'present_not_required')
      c.append(el('p', 'mq-p', 'Waiting to be written into the document.'));
  }
  const joint = a.jointPreview;
  const evaluation = doc?.document.evaluation;
  const baseOnly = (basis: Host['currentBasis']) => basis && { ...basis, replacements: {} };
  const jointIsCurrent =
    joint &&
    joint.status === 'complete' &&
    evaluation?.completion === 'complete' &&
    evaluation.jointPreview?.status === 'complete' &&
    sameBasis(evaluation.basis, host.currentBasis) &&
    sameBasis(baseOnly(joint.basis), baseOnly(evaluation.basis)) &&
    sameBasis(joint.basis, evaluation.jointPreview.basis) &&
    canon(joint.basis.replacements) === canon(doc ? acceptedReplacements(doc) : {});
  if (joint?.status === 'unavailable') {
    c.append(el('p', 'mq-p', 'Combined preview unavailable. Marque will check the accepted answers together.'));
  } else if (jointIsCurrent && joint?.result) {
    const dep = el('div', 'mq-dep');
    dep.append(el('span', null, 'If the accepted answers are taken together:'));
    if (isMarking(joint.result)) dep.append(placed(mark(joint.result, { size: 'sm' })));
    else dep.append(el('span', null, 'A combined artifact value is available.'));
    c.append(dep);
  }
  const foot = el('div', 'mq-foot');
  if (a.derivation || a.says.citation || a.says.caveat) {
    const why = el('a', 'mq-why', a.derivation ? 'How Marque got here' : 'Why?');
    why.href = '#';
    why.addEventListener('click', (e) => {
      e.preventDefault();
      host.onHelp?.({ kind: a.derivation ? 'derivation' : 'why', artifact: a, anchor: why });
    });
    foot.append(why);
  }
  const ct = cite(a.says.citation, host);
  if (ct) foot.append(ct);
  if (foot.childElementCount) c.append(foot);
  return c;
}

function currentNotices(doc: Doc, host: Host): NoticeView[] {
  const verdict = doc.document.native_document_readiness;
  if (!isParsedNativeDocumentReadiness(verdict)) return [];
  const basis = documentReadinessEvaluationBasis(verdict);
  return basis !== null && sameOperativeBasis(basis, host.currentBasis) ? openNotices(verdict) : [];
}

function noticeAnswer(view: NoticeView, host: Host): HTMLElement {
  const { notice } = view;
  const acts = el('div', 'mq-acts');
  if (host.readOnly) return acts;
  const form = el('form', 'mq-ask');
  const id = `notice-${++uid}`;
  const free = el('input');
  free.id = `${id}-free`;
  free.type = 'text';
  free.placeholder = 'Type an answer';
  free.dataset.draft = `notice:${notice.source_id}:${notice.notice}`;
  draftContext.set(free, { asked: canon({ heading: view.heading, texts: view.texts }) });
  const err = el('div', 'err');
  err.id = `${id}-err`;
  err.setAttribute('role', 'alert');
  free.setAttribute('aria-describedby', err.id);
  const label = el('label', null, view.texts.length ? 'Or type your answer' : 'Type your answer');
  label.htmlFor = free.id;
  const field = el('div', 'mq-field');
  field.append(label, free, err);
  const ways = view.texts.length ? 'Insert a text, or type an answer.' : 'Type an answer.';
  const commit = () => {
    const text = free.value.trim();
    field.classList.toggle('bad', !text);
    err.textContent = text ? '' : ways;
    if (text) host.onNotice?.({ act: 'answered', notice, text });
    else free.focus();
  };
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    commit();
  });
  acts.append(button('ghost', 'Answer', commit));
  form.append(field, acts);
  return form;
}

export function noticeCard(view: NoticeView, host: Host = {}): HTMLDivElement {
  const must = view.must && GATE.has(host.moment);
  const c = el('div', `mq-card ${must ? 'must-act' : 'can-act'}`);
  c.append(el('h3', 'mq-q', view.heading));
  view.explain.forEach((line) => c.append(el('p', 'mq-p mq-notice-line', line)));
  view.texts.forEach((t) => {
    c.append(el('blockquote', 'mq-notice-text', t.text));
    if (t.blank) c.append(el('p', 'mq-p', t.blank));
    if (!host.readOnly)
      c.append(
        button('ghost', view.texts.length > 1 ? 'Insert this one' : 'Insert this text', () =>
          host.onNotice?.({ act: 'insert', notice: view.notice, text: t.text }),
        ),
      );
  });
  if (view.asks) c.append(noticeAnswer(view, host));
  if (view.more.length) {
    const why = el('details', 'mq-notice-why');
    why.append(el('summary', 'mq-why', 'Why?'), ...view.more.map((line) => el('p', 'mq-p mq-notice-line', line)));
    c.append(why);
  }
  const ct = cite(view.citation, host);
  if (ct) {
    const foot = el('div', 'mq-foot');
    foot.append(ct);
    c.append(foot);
  }
  return c;
}

function noticeSection(views: NoticeView[], host: Host): HTMLElement {
  const sec = el('section', `mq-section ${views.some((v) => v.must) && GATE.has(host.moment) ? 'must' : 'can'}`);
  const head = el('div', 'mq-section-head');
  const title = el('span', 'mq-label', 'Warnings and notices');
  title.id = `mq-sec-notices-${++uid}`;
  head.append(title, el('span', 'mq-count-pill', String(views.length)));
  sec.setAttribute('aria-labelledby', title.id);
  sec.append(head);
  views.forEach((v) => sec.append(noticeCard(v, host)));
  return sec;
}

function openSection(open: FindingView[], host: Host): HTMLElement {
  const sec = el('section', 'mq-section must');
  const head = el('div', 'mq-section-head');
  const title = el('span', 'mq-label', 'Still open');
  title.id = `mq-sec-open-${++uid}`;
  head.append(title, el('span', 'mq-count-pill', String(open.length)));
  sec.setAttribute('aria-labelledby', title.id);
  sec.append(head, el('p', 'mq-p', 'The document can go out without this.'));
  open.forEach((f) => sec.append(card(f, host)));
  return sec;
}
const AUTHORITY_LINE = {
  classified_by: 'The authority block needs a Classified By line.',
  derived_from_or_reason: 'The authority block needs a Derived From line, or a Reason line.',
  declassify_on: 'The authority block needs a Declassify On line.',
} as const;
function leftOut(rows: readonly NativeImpliedNotWritten[]): string[] {
  const counts = new Map<string, number>();
  for (const row of rows) {
    const what = row.names?.join(' and ') ?? 'something it must say';
    counts.set(what, (counts.get(what) ?? 0) + 1);
  }
  return [...counts].map(([what, n]) =>
    n === 1
      ? `A marking leaves out ${what}.`
      : `${n} markings leave out ${what === 'something it must say' ? 'something they must say' : what}.`,
  );
}
function markingLines(doc: Doc, status: NativeReadinessStatus | null): string[] {
  if (status === 'incomplete')
    return [
      'Marque could not finish checking the markings. Rewrite any marking it can’t read, or ask your security office.',
    ];
  return status === 'not_ready' && doc.findings.some((f) => offered(f) && !answered(f))
    ? ['Some markings are still wrong. Apply the corrections Marque offers, or fix them by hand.']
    : [];
}
function missingPieces(
  doc: Doc,
  host: Host,
): { markings: string[]; pieces: string[]; left: string[]; unread: string[] } {
  const none = { markings: [], pieces: [], left: [], unread: [] };
  const verdict = doc.document.native_document_readiness;
  if (!isParsedNativeDocumentReadiness(verdict)) return none;
  const implied = verdict.implied_not_written ?? [];
  const markings = markingLines(doc, verdict.marking_findings);
  const unread = unreadSourceLines(verdict);
  if (!verdict.missing_pieces.length && !implied.length && !markings.length && !unread.length) return none;
  const basis = documentReadinessEvaluationBasis(verdict);
  if (basis === null || !sameOperativeBasis(basis, host.currentBasis)) return none;
  const pages = verdict.missing_pieces.filter((p) => p.piece === 'page_banner').length;
  const lines = verdict.missing_pieces.flatMap((p) => (p.piece === 'authority_block' ? p.lines : []));
  const pieces = [
    ...(pages ? [pages === 1 ? 'A page has no banner.' : `${plural(pages, 'page has', 'pages have')} no banner.`] : []),
    ...(verdict.missing_pieces.some((p) => p.piece === 'overall_classification')
      ? ['The first page does not give the overall classification of the document.']
      : []),
    ...[...new Set(lines)].map((line) => AUTHORITY_LINE[line]),
    ...missingNoticeLines(verdict),
  ];
  return { markings, pieces, left: leftOut(implied), unread };
}

function lacksHeading(markings: number, missing: number, notices: number, left: number): string {
  if (markings)
    return missing || left
      ? 'Not ready. The markings need work, and the document is missing pieces.'
      : 'Not ready. The markings need work.';
  if (left) {
    return missing
      ? 'Not ready. The document is missing pieces it has to have.'
      : 'Not ready. The document has a marking that leaves out something it must say.';
  }
  if (!missing) return 'Not ready. Marque could not finish checking a source.';
  if (!notices) return 'Not ready. A classified document needs a banner on every page and a complete authority block.';
  if (missing > notices) return 'Not ready. The document is missing pieces it has to have.';
  return notices === 1
    ? 'Not ready. The document needs a warning or notice.'
    : `Not ready. The document needs ${notices} warnings or notices.`;
}

export function gate(doc: Doc, host: Host = {}): HTMLDivElement {
  const h: Host = GATE.has(host.moment) ? host : { ...host, moment: 'finalize' };
  const ids = doc.document.blocking;
  const g = el('div', 'mq-gate');
  g.setAttribute('role', 'region');
  g.setAttribute('aria-label', 'Before this can go out');
  const vocab = host.vocab;
  if (vocab) queueMicrotask(() => relabel(g, vocab));
  const notices = currentNotices(doc, h);
  const listed = new Set(holding(doc, host));
  const open = doc.findings.filter(
    (f) => f.outcome?.kind !== 'covered_by' && rung(f, h.moment) === 'action' && !listed.has(f.id) && !answered(f),
  );
  if (!ids.length) {
    const n = doc.document.pending?.length;
    const pend = new Set(doc.document.pending || []);
    const will = doc.document.artifacts.filter((a) => pend.has(a.id) || due(a));
    const decided = doc.findings.filter((f) => pend.has(f.id) || answered(f) || f.overridden);
    const stuck = unwritable(doc, host);
    const isReady = ready(doc, h);
    const outstanding = holding(doc, host).length;
    const { markings, pieces, left, unread } = isReady
      ? { markings: [], pieces: [], left: [], unread: [] }
      : missingPieces(doc, h);
    const missing = [...markings, ...pieces, ...left, ...unread];
    g.append(
      el(
        'h3',
        'mq-q',
        n
          ? `Waiting for ${plural(n, 'answer', 'answers')} to be written into the document.`
          : stuck
            ? `Not ready. The document is read-only, so ${plural(stuck, 'thing', 'things')} can't be written into it.`
            : isReady
              ? 'Ready to finalize.'
              : outstanding
                ? `Not ready. ${plural(outstanding, 'write or check is', 'writes or checks are')} waiting for confirmation.`
                : missing.length
                  ? lacksHeading(markings.length, pieces.length, notices.filter((v) => v.must).length, left.length)
                  : 'Not ready. Marque needs to check the current document and confirm that changes were saved.',
      ),
    );
    if (!n && !stuck && !isReady && !outstanding && missing.length) {
      const list = el('ul', 'mq-missing');
      missing.forEach((line) => list.append(el('li', 'mq-missing-item', line)));
      g.append(list);
    }
    if (notices.length) g.append(noticeSection(notices, h));
    will.forEach((a) => g.append(artifact(a, h, doc)));
    decided.forEach((f) => g.append(card(f, h)));
    if (open.length) g.append(openSection(open, h));
    return g;
  }
  const all = holding(doc, host);
  g.append(
    el(
      'h3',
      'mq-q',
      all.length === 1 ? 'One thing before this can go out.' : `${all.length} things before this can go out.`,
    ),
  );
  for (const id of all) {
    const f = doc.findings.find((x) => x.id === id);
    const a = f ? null : doc.document.artifacts.find((x) => x.id === id);
    if (f) g.append(card(f, h));
    else if (a) g.append(artifact(a, h, doc));
  }
  if (notices.length) g.append(noticeSection(notices, h));
  if (open.length) g.append(openSection(open, h));
  return g;
}

export function showGate(root: HTMLElement, doc: Doc, host: Host = {}): void {
  const within = root.contains(document.activeElement);
  const key = (c: HTMLElement | null | undefined) => c?.dataset.finding ?? c?.dataset.artifact;
  const CARD = '[data-finding], [data-artifact]';
  const on = key(document.activeElement?.closest<HTMLElement>(CARD));
  const kept = drafts(root);
  const next = gate(doc, host);
  root.replaceChildren(next);
  restore(root, kept, false);
  if (!within || root.contains(document.activeElement)) return;
  const heading = next.querySelector<HTMLElement>('.mq-q');
  heading?.setAttribute('tabindex', '-1');
  const card = on ? [...next.querySelectorAll<HTMLElement>(CARD)].find((c) => key(c) === on) : null;
  (card?.querySelector<HTMLElement>('input') ?? card?.querySelector<HTMLElement>('button') ?? heading)?.focus();
}

export function derivation(a: ArtifactView, doc: Doc, host: Host = {}): HTMLDivElement {
  const d = el('div', 'mq-deriv');
  (a.derivation || []).forEach((step, i) => {
    const s = el('div', 'mq-step');
    s.append(el('span', 'n', String(i + 1)));
    const body = el('div', 'body');
    const rule = el('div', 'rule');
    rule.append(el('span', 'mq-label', step.axis), el('span', 'mq-ui', step.output));
    body.append(rule);
    const from = step.inputs.map((id) => where(doc.findings.find((f) => f.id === id) || {})).join(', ');
    body.append(el('p', 'mq-p', `From ${from}.`));
    const ct = cite(step.citation, host);
    if (ct) body.append(ct);
    s.append(body);
    d.append(s);
  });
  return d;
}

export function receipt(doc: Doc, session: Session = {}): HTMLDivElement {
  const r = el('div', 'mq-receipt');
  const hd = el('div', 'hd');
  const told = (key: 'classifier_id' | 'engine_version'): string | undefined => {
    for (const from of [session, doc.session]) {
      const value = from && Object.hasOwn(from, key) ? from[key] : undefined;
      if (typeof value === 'string' && value) return value;
    }
    return undefined;
  };
  const engineVersion = told('engine_version');
  hd.append(
    el('span', null, `MARQUE · ${session.schema || 'audit'}`),
    el('span', 'who', told('classifier_id') || 'classifier id not set'),
  );
  r.append(hd);
  const display = historyDisplay(doc, session);
  const acts = (x: Receiptable): HTMLElement => {
    const out = el('span');
    (x.history || []).forEach((e, i) => {
      if (i) out.append(document.createTextNode(' → '));
      out.append(document.createTextNode([e.act.replace(/_/g, ' '), e.at].filter(Boolean).join(' ')));
      const safe = display(e);
      if (safe?.text) out.append(document.createTextNode(` ${safe.text}`));
      if (safe?.marking) out.append(document.createTextNode(' '), placed(mark(safe.marking, { size: 'xs' })));
    });
    return out;
  };
  for (const f of doc.findings) {
    const ln = el('div', 'ln');
    ln.append(el('span', 't', where(f)));
    const b = el('div', 'b');
    const did = acts(f);
    b.append(el('span', null, `${f.rule.scheme}:${f.rule.predicate} · ${f.outcome.kind.replace(/_/g, ' ')}`));
    if (did.hasChildNodes()) b.append(document.createTextNode(' · '), did);
    if (f.marking?.as_written) b.append(placed(mark(f.marking.as_written, { size: 'xs' })));
    if (!f.person && f.outcome?.result && !takesOut(f))
      b.append(placed(mark(f.outcome.result, { size: 'xs', state: 'changed' })));
    ln.append(b);
    r.append(ln);
  }
  for (const a of doc.document.artifacts) {
    const ln = el('div', 'ln');
    const did = acts(a);
    const b = el('div', 'b');
    b.append(el('span', null, `${a.kind} · ${a.state.replace(/_/g, ' ')}`));
    if (did.hasChildNodes()) b.append(document.createTextNode(' · '), did);
    if (isMarking(a.derived_value)) b.append(placed(mark(a.derived_value, { size: 'xs', state: 'changed' })));
    ln.append(el('span', 't', where(a)), b);
    r.append(ln);
  }
  for (const x of doc.document.withdrawn || []) {
    const ln = el('div', 'ln');
    const a: Partial<Snapshot> = x.about || {};
    ln.append(el('span', 't', a.anchor || a.kind ? where(a) : '—'));
    const b = el('div', 'b');
    b.append(el('span', null, `${a.rule ? `${a.rule} · ` : ''}no longer reported`));
    const did = acts(x);
    if (did.hasChildNodes()) b.append(document.createTextNode(' · '), did);
    ln.append(b);
    r.append(ln);
  }
  const ft = el('div', 'ft');
  ft.append(
    el(
      'span',
      null,
      `${plural(doc.findings.length, 'finding', 'findings')} · ${doc.document.blocking.length} open${doc.document.pending?.length ? ` · ${doc.document.pending.length} waiting to be written` : ''}`,
    ),
  );
  if (session.session_root) ft.append(el('span', 'mq-hash', session.session_root));
  if (engineVersion) ft.append(el('span', 'mq-hash', `Marque engine ${engineVersion}`));
  r.append(ft);
  return r;
}

export function mount(
  root: HTMLElement,
  { doc = null, state = empty(), moment = 'editing', engine = 'ok', readOnly = false, ...host }: MountOptions = {},
): Mounted {
  if (!isDisclosedState(state))
    throw new TypeError('The workspace must supply disclosed action history to open the pane.');
  const cur: {
    doc: Doc | null;
    state: State;
    moment: Moment;
    engine: EngineState;
    readOnly: boolean;
    actBinding: ActAppendBinding | null;
    currentDisclosureRevision: string | null;
    historyDisclosure: HistoryDisclosure | null;
    open: string | null;
    tab: Tab;
    seq: number | null;
  } = {
    doc,
    state,
    moment,
    engine,
    readOnly,
    actBinding: host.actBinding ?? null,
    currentDisclosureRevision: host.currentDisclosureRevision ?? null,
    historyDisclosure: host.historyDisclosure ?? null,
    open: null,
    tab: 'findings',
    seq: null,
  };
  let said: Set<string> | null = doc ? null : new Set(),
    unseen = false;
  const live = el('div', 'mq-sr');
  live.setAttribute('aria-live', 'polite');
  const body = el('div');
  const added = !root.closest('.mq');
  if (added) root.classList.add('mq');
  let mirrors = added && !root.hasAttribute('data-mq-theme'),
    mine: string | null = null;
  const follow = () => {
    if (!mirrors) return;
    if (root.getAttribute('data-mq-theme') !== mine) {
      mirrors = false;
      return;
    }
    const t = root.parentElement?.closest('[data-mq-theme]')?.getAttribute('data-mq-theme') ?? null;
    if (t === mine) return;
    if (t) root.setAttribute('data-mq-theme', t);
    else root.removeAttribute('data-mq-theme');
    mine = t;
  };
  follow();
  root.classList.add('mq-mount');
  root.replaceChildren(body, live);
  let theme = check(root);
  const narrowed = () => root.classList.toggle('mq-narrow', !!theme?.narrow);
  narrowed();
  host.onTheme?.(theme);
  let width = 0;
  const sized =
    typeof ResizeObserver !== 'undefined' &&
    new ResizeObserver(() => {
      if (root.clientWidth === width) return;
      width = root.clientWidth;
      root.querySelectorAll<HTMLElement>('.mq-mark').forEach((m) => resettle(m));
    });
  if (sized) sized.observe(root);
  const unwatch =
    typeof MutationObserver !== 'undefined'
      ? watch(root, (r) => {
          follow();
          const was = !!theme?.narrow;
          theme = r;
          narrowed();
          host.onTheme?.(r);
          if (!!r?.narrow !== was) draw();
        })
      : () => {};
  const untips = host.vocab ? tips(body, host.vocab, host) : () => {};

  const h: Host = {
    ...host,
    get moment() {
      return cur.moment;
    },
    get engine() {
      return cur.engine;
    },
    get readOnly() {
      return cur.readOnly;
    },
    get actBinding() {
      return cur.actBinding ?? undefined;
    },
    get currentDisclosureRevision() {
      return cur.currentDisclosureRevision ?? undefined;
    },
    get historyDisclosure() {
      return cur.historyDisclosure ?? undefined;
    },
    get open() {
      return cur.open;
    },
    get tab() {
      return cur.tab;
    },
    get log() {
      return cur.state.log;
    },
    onTab(t: Tab) {
      recent?.end();
      cur.tab = t;
      draw();
      body.querySelector<HTMLElement>(`.mq-tab[data-tab="${t}"]`)?.focus();
    },
    get narrow() {
      return !!theme?.narrow;
    },
    onOpen(f: Subject | null) {
      cur.open = f?.id ?? null;
      if (f) {
        const s = see(cur.state, f);
        if (s !== cur.state) {
          cur.state = s;
          host.onChange?.(s, null);
          if (theme?.narrow) queueMicrotask(() => draw());
          else unseen = true;
        }
      } else if (unseen) {
        unseen = false;
        queueMicrotask(() => draw());
      }
      host.onOpen?.(f);
    },
    onAct: host.onAppend
      ? (f: Subject, act: Act, value: ActValue | null = null) => void submitAct(f, act, value)
      : undefined,
    onTakeBack: host.onAppend ? (x) => void submit(x.id, 'changed', null, x.about) : undefined,
  };

  let recent: {
    id: string;
    section: string | null;
    next: string | null;
    strip: HTMLElement;
    say: string;
    end: () => void;
    holds: () => boolean;
    paint: () => void;
    focused: boolean;
    left: () => void;
  } | null = null;
  function undoable(f: Subject, act: Act, value: ActValue | null, appended?: LogEntry): void {
    recent?.end();
    const li = body.querySelector<HTMLElement>(`.mq-row-item[data-finding="${CSS.escape(f.id)}"]`);
    const sec = li?.closest('.mq-section');
    const after = [...(sec?.querySelectorAll<HTMLElement>('.mq-row-item[data-finding]') ?? [])];
    const word = value?.apply ? 'Will be applied' : value?.remove ? 'Will be removed' : DONE[act];
    const strip = el('div', 'mq-row-item mq-undo');
    strip.dataset.undo = f.id;
    strip.append(el('span', 'where', where(f)));
    const what = el('div', 'what');
    strip.append(what);
    const end = el('div', 'end');
    end.append(
      undoButton(() => {
        const ok = holds();
        if (ok) void submitAct(target() ?? f, 'changed', null);
        else stop();
      }),
    );
    strip.append(end);
    const entry = canon(appended ?? cur.state.log[cur.state.log.length - 1]);
    const target = (): Subject | undefined => {
      const v = cur.doc && docView(cur.doc, cur.state);
      return [...(v?.findings ?? []), ...(v?.document.artifacts ?? [])].find((y) => y.id === f.id);
    };
    const holds = (): boolean => {
      const x = target();
      return !x || [x.person, isArtifact(x) ? null : decision(x)].some((d) => d && canon(d) === entry);
    };
    let seen: Subject | undefined;
    const paint = (): void => {
      const x = target() ?? seen;
      seen = x;
      const m = x && (act === 'answered' || act === 'changed') && !isArtifact(x) ? x.outcome?.result : null;
      what.replaceChildren(word);
      if (m && isMarking(m) && !(x && takesOut(x))) what.append(placed(mark(m, { form: 'folded' })));
    };
    paint();
    let left = UNDO_MS,
      since = 0,
      timer: ReturnType<typeof setTimeout> | undefined,
      over = false,
      within = false;
    const run = () => {
      if (over || within || timer !== undefined) return;
      since = Date.now();
      timer = setTimeout(stop, left);
    };
    const hold = () => {
      if (timer === undefined) return;
      clearTimeout(timer);
      timer = undefined;
      left -= Date.now() - since;
    };
    const stop = () => {
      clearTimeout(timer);
      if (recent?.strip !== strip) return;
      recent = null;
      strip.remove();
    };
    strip.addEventListener('mouseenter', () => ((over = true), hold()));
    strip.addEventListener('mouseleave', () => ((over = false), run()));
    strip.addEventListener('focusin', () => ((within = true), hold()));
    strip.addEventListener('focusout', (e) => {
      if (strip.contains(e.relatedTarget as Node | null)) return;
      within = false;
      run();
    });
    recent = {
      id: f.id,
      section: sec ? (['must', 'can', 'later', 'done'].find((k) => sec.classList.contains(k)) ?? null) : null,
      next: (li && after[after.indexOf(li) + 1]?.dataset.finding) ?? null,
      strip,
      say: `${spokenWhere(f)}: ${word.toLowerCase()}. Undo is in its place.`,
      end: stop,
      holds,
      paint,
      focused: false,
      left: () => {
        if (!within || strip.contains(document.activeElement)) return;
        within = false;
        run();
      },
    };
    run();
  }
  function replace(): void {
    if (!recent) return;
    if (!recent.holds()) return recent.end();
    recent.paint();
    const { section, next, strip } = recent;
    const sec = section && body.querySelector(`.mq-section.${section}`);
    const before = sec && next ? sec.querySelector(`.mq-row-item[data-finding="${CSS.escape(next)}"]`) : null;
    const into = sec && (sec.querySelector('details') ?? sec.querySelector('.mq-rows'));
    if (before) before.before(strip);
    else if (into) into.append(strip);
    else {
      const rows = el('div', 'mq-rows');
      rows.append(strip);
      const at = body.querySelector('.mq-section, .mq-pane-foot');
      if (at) at.before(rows);
      else body.querySelector('.mq-pane')?.append(rows);
    }
    const det = strip.closest('details');
    if (det) det.open = true;
    if (recent.focused) strip.querySelector('button')?.focus();
    else recent.left();
  }

  function refocus(id: string | null | undefined): void {
    if (!id) return;
    queueMicrotask(() => {
      const sel = `[data-finding="${CSS.escape(id)}"], [data-artifact="${CSS.escape(id)}"]`;
      const target =
        body.querySelector<HTMLElement>(`.mq-row-detail :is(${sel})`) ||
        body.querySelector<HTMLElement>(`.mq-row-item:is(${sel})`);
      if (!target) return;
      if (!target.hasAttribute('tabindex')) target.tabIndex = -1;
      target.focus();
    });
  }

  const focusedId = (): string | null => {
    const a = document.activeElement;
    const n = a && body.contains(a) ? a.closest<HTMLElement>('[data-finding], [data-artifact]') : null;
    return n ? (n.dataset.finding ?? n.dataset.artifact ?? null) : null;
  };

  let acting: string | null = null,
    gen = 0;
  const canRetryPending = (item: PendingAppend): boolean =>
    item.state === 'staged' || item.reason !== 'sequence-exhausted';
  const nextPendingRequest = (state: State): PendingAppend | undefined => state.pendingAppends?.find(canRetryPending);
  const terminalPendingRequest = (state: State): PendingAppend | undefined =>
    state.pendingAppends?.find((item) => item.state === 'pending_sequence' && item.reason === 'sequence-exhausted');
  const initialTerminalPending = terminalPendingRequest(cur.state);
  let pendingRequest: ActAppendRequest | null = nextPendingRequest(cur.state) ?? null;
  let appendStatus = pendingRequest
    ? initialTerminalPending
      ? 'A prior action remains outside history because the chain sequence limit was reached. Another saved action is ready to retry.'
      : host.onAppend
        ? 'A saved action is waiting to be recorded. It has not been applied.'
        : 'A saved action remains outside the ordered history. This host cannot retry it; it has not been applied.'
    : initialTerminalPending
      ? 'A saved action remains outside history because the chain sequence limit was reached. It has not been applied.'
      : '';
  let appendRetryable = !!pendingRequest;
  let appendInFlight: string | null = null;
  let parked: Draft[] = [];
  let writeAuthorityRevoked = false;
  let dead = false;
  function draw(focusId?: string | null, { fresh = false }: { fresh?: boolean } = {}): void {
    if (dead) return;
    const got = fresh ? [] : body.querySelector('.mq-history') ? parked : drafts(body, acting);
    const kept = cur.tab === 'history' ? [] : got;
    parked = cur.tab === 'history' ? got : [];
    const v = cur.doc && docView(cur.doc, cur.state);
    let say = '';
    const ok = cur.engine === 'ok';
    if (v && (ok || cur.engine === 'checking')) {
      const now = sections(v, cur.moment).must;
      const key = (f: Subject): string => `${f.id} ${canon(f.asks ? disclosedAsks(f.asks) : null)}`;
      const before = said;
      if (before && ok)
        say = now
          .filter((f) => !before.has(key(f)))
          .map((f) => `${spokenWhere(f)} needs you.`)
          .join(' ');
      if (ok || !said) said = new Set(now.map(key));
    }
    live.textContent = say;
    closeWithin(root, { windows: false });
    if (focusId === undefined) focusId = focusedId();
    if (recent) recent.focused = recent.strip.contains(document.activeElement);
    const onTab = body.contains(document.activeElement) && document.activeElement?.closest<HTMLElement>('.mq-tab');
    const view = pane(v, h);
    if (appendStatus && !writeAuthorityRevoked) {
      const notice = el('div', 'mq-pane-foot');
      notice.setAttribute('role', 'status');
      notice.append(el('p', 'mq-p', appendStatus));
      if (pendingRequest && appendRetryable && !appendInFlight && host.onAppend) {
        notice.append(button('ghost', 'Retry pending action', () => void submitPending()));
      }
      view.insertBefore(notice, view.children[1] ?? null);
    }
    body.replaceChildren(view);
    replace();
    if (onTab) body.querySelector<HTMLElement>(`.mq-tab[data-tab="${onTab.dataset.tab}"]`)?.focus();
    if (host.vocab) relabel(body, host.vocab);
    refocus(focusId);
    const mine = ++gen;
    if (kept.length)
      queueMicrotask(() =>
        queueMicrotask(() => {
          if (gen === mine) restore(body, kept);
        }),
      );
  }
  const actOwnerKey = (binding: ActAppendBinding | null): string =>
    canon({ documentId: binding?.documentId ?? null, chain: binding?.chain ?? null });
  const adoptHostState = (next: State, resolvedRequestId?: string): void => {
    const incomingContainsCurrent = cur.state.log.every((entry) =>
      next.log.some((candidate) => candidate.sequence === entry.sequence && canon(candidate) === canon(entry)),
    );
    const incomingFrontier = next.actSequence;
    const currentFrontier = cur.state.actSequence;
    const incomingIsAtLeastAsNew =
      currentFrontier === undefined ||
      (incomingFrontier !== undefined && Number.isSafeInteger(incomingFrontier) && incomingFrontier >= currentFrontier);
    const base = incomingContainsCurrent && incomingIsAtLeastAsNew ? next : cur.state;
    const seen = [...base.seen];
    for (const item of cur.state.seen) {
      if (!seen.some((known) => canon(known) === canon(item))) seen.push(item);
    }
    const pending = new Map<string, PendingAppend>();
    for (const item of [...(cur.state.pendingAppends ?? []), ...(next.pendingAppends ?? [])])
      pending.set(item.requestId, item);
    if (resolvedRequestId) pending.delete(resolvedRequestId);
    const linted = Math.min(Math.max(cur.state.linted ?? 0, next.linted ?? 0), base.log.length);
    cur.state = {
      ...base,
      seen,
      pendingAppends: [...pending.values()],
      ...(linted > 0 && { linted }),
    };
  };
  const currentAppendBinding = (): ActAppendBinding | null => {
    let binding = cur.actBinding ? structuredClone(cur.actBinding) : null;
    if (host.currentBasis && !binding?.basis) {
      binding = { ...binding, basis: structuredClone(host.currentBasis) };
    }
    return binding;
  };
  const appendRefusalMessage = (reason: ActAppendRefusal): string => {
    switch (reason) {
      case 'sequence-exhausted':
        return 'The history reached its sequence limit. This action remains pending outside history and has not been applied.';
      case 'missing-frontier':
        return 'The host has no trusted history position. This action remains pending outside history and has not been applied.';
      case 'missing-coverage':
        return 'The host has no history coverage to check this request. It remains pending; restore coverage before retrying.';
      case 'history-incomplete':
        return 'The host history is incomplete or inconsistent. This action remains pending; repair history before retrying.';
      case 'invalid-frontier':
        return 'The host history position or ordered rows are invalid. This action remains pending outside history.';
      case 'missing-target':
        return 'The host could not bind this action to a finding. It remains pending and has not been applied.';
      case 'undisclosed-marking':
        return 'This action or its history contains undisclosed marking content. It was not recorded or applied.';
      case 'request-id-conflict':
        return 'This request key conflicts with a stored request. Resolve the conflict before retrying; no write was dispatched.';
    }
  };

  async function submitPending(): Promise<void> {
    if (!pendingRequest || appendInFlight) return;
    if (!host.onAppend) {
      appendRetryable = false;
      appendStatus = 'The host cannot retry this pending action. It remains unapplied outside history.';
      draw();
      return;
    }
    const current = cur.doc && docView(cur.doc, cur.state);
    const target = pendingRequest.id
      ? [...(current?.findings ?? []), ...(current?.document.artifacts ?? [])].find(
          (item) => item.id === pendingRequest!.id,
        )
      : undefined;
    await submitAppend(pendingRequest, target);
  }

  const submitAct = (f: Subject, act: Act, value: ActValue | null): Promise<void> =>
    submit(f.id, act, value, snapshot(f), f);
  async function submit(
    id: string,
    act: Act,
    value: ActValue | null,
    about: Snapshot | undefined,
    original?: Subject,
  ): Promise<void> {
    if (writeAuthorityRevoked) return;
    if (appendInFlight) return;
    if (!host.onAppend) {
      appendStatus = 'The host cannot record this action. It has not been applied or added to history.';
      draw();
      return;
    }
    if (pendingRequest) {
      appendStatus = 'An earlier action is still pending. Retry it before starting another action.';
      draw();
      return;
    }
    const binding = currentAppendBinding() ?? undefined;
    const request = disclosedAppendRequest({
      requestId: newActRequestId(),
      id,
      act,
      value: value == null ? value : structuredClone(value),
      at: new Date().toISOString(),
      about,
      ...(binding && { binding }),
    });
    await submitAppend(request, original);
  }

  async function submitAppend(request: ActAppendRequest, original?: Subject): Promise<void> {
    if (writeAuthorityRevoked) return;
    const append = host.onAppend;
    if (!append || appendInFlight) return;
    const ownerBinding = currentAppendBinding();
    const ownerKey = actOwnerKey(ownerBinding);
    const ownerKnown = !!(ownerBinding?.documentId || ownerBinding?.chain);
    const documentAtRequest = cur.doc;
    const documentBasisKey = canon(documentAtRequest?.document.evaluation?.basis ?? null);
    const bindingKey = canon(ownerBinding);
    if (canon(request.binding ?? null) !== bindingKey) {
      pendingRequest = request;
      appendRetryable = false;
      appendStatus =
        'This pending action belongs to a different document or chain. Restore its original context before retrying.';
      draw();
      return;
    }
    const contextIsCurrent = (): boolean =>
      !writeAuthorityRevoked &&
      cur.doc === documentAtRequest &&
      canon(currentAppendBinding()) === bindingKey &&
      canon(cur.doc?.document.evaluation?.basis ?? null) === documentBasisKey;
    const sameOwner = (): boolean =>
      actOwnerKey(cur.actBinding ?? null) === ownerKey && (ownerKnown || cur.doc === documentAtRequest);
    const focusId = focusedId();
    appendInFlight = request.requestId;
    pendingRequest = request;
    appendRetryable = false;
    appendStatus = 'Sending this action to the host for recording.';
    draw(focusId);

    let result: AppendActResult;
    try {
      result = await append(structuredClone(request));
    } catch {
      if (dead) return;
      appendInFlight = null;
      appendRetryable = true;
      appendStatus = 'The host did not acknowledge this action. It remains pending; retry will use the same request.';
      draw(focusId);
      return;
    }
    if (dead) return;
    appendInFlight = null;
    if (result.status === 'refused') {
      if (!isDisclosedState(result.state) || (result.pending && !isDisclosedRequest(result.pending))) {
        appendRetryable = true;
        appendStatus = 'The workspace must return disclosed action history before this request can continue.';
        draw(focusId);
        return;
      }
      if (sameOwner() && contextIsCurrent()) adoptHostState(result.state);
      const storedRequest = nextPendingRequest(cur.state);
      pendingRequest = storedRequest ?? (result.reason === 'sequence-exhausted' ? null : (result.pending ?? request));
      appendRetryable = !sameOwner() || !contextIsCurrent();
      appendStatus =
        !sameOwner() || !contextIsCurrent()
          ? 'The document or chain changed before the host response. No state was adopted; this action remains pending with the same request for retry.'
          : appendRefusalMessage(result.reason);
      if (pendingRequest && pendingRequest.requestId !== request.requestId)
        appendStatus += ' Another saved action is ready to retry.';
      appendRetryable = appendRetryable || !!pendingRequest;
      draw(focusId);
      return;
    }

    const acknowledgementIssue = appendAcknowledgementIssue(request, result, cur.state);
    if (acknowledgementIssue) {
      appendRetryable = true;
      appendStatus = `${appendRefusalMessage(acknowledgementIssue)} No host state was adopted.`;
      draw(focusId);
      return;
    }

    const { entry, replayed } = result;
    if (!sameOwner() || !contextIsCurrent()) {
      if (sameOwner()) adoptHostState(result.state, request.requestId);
      appendStatus =
        'The action was recorded, but the document or chain changed before it could be applied. The same request remains pending; retry it after restoring its document.';
      appendRetryable = true;
      draw(focusId);
      return;
    }

    adoptHostState(result.state, request.requestId);
    pendingRequest = nextPendingRequest(cur.state) ?? null;
    appendRetryable = !!pendingRequest;

    appendStatus = pendingRequest
      ? terminalPendingRequest(cur.state)
        ? 'This action was recorded. A prior action remains outside history at the chain sequence limit; another saved action is ready to retry.'
        : 'This action was recorded. Another saved action is ready to retry.'
      : terminalPendingRequest(cur.state)
        ? appendRefusalMessage('sequence-exhausted')
        : '';
    const current = cur.doc && docView(cur.doc, cur.state);
    const target = request.id
      ? [...(current?.findings ?? []), ...(current?.document.artifacts ?? [])].find((item) => item.id === request.id)
      : undefined;
    const subject = target ?? original;
    const back = (entry.act === 'changed' && entry.value == null) || !cur.doc || !!entry.value?.fields;
    const inPane = body.contains(document.activeElement);
    recent?.end();
    if (back) {
      if (inPane || !entry.value?.fields) cur.open = entry.id;
      cur.tab = 'findings';
    } else {
      cur.open = null;
      if (subject) undoable(subject, entry.act, entry.value, entry);
    }
    acting = entry.id;
    try {
      host.onChange?.(cur.state, {
        id: entry.id,
        act: entry.act,
        value: entry.value,
        requestId: request.requestId,
        entry,
        replayed,
      });
    } finally {
      acting = null;
    }
    draw(back && inPane ? entry.id : null, { fresh: true });
    if (!back && recent) {
      if (inPane) recent.strip.querySelector('button')?.focus();
      live.textContent = `${live.textContent} ${recent.say}`.trim();
    }
  }

  draw();

  return {
    get theme() {
      return theme;
    },
    destroy() {
      dead = true;
      recent?.end();
      closeWithin(root);
      unwatch();
      if (sized) sized.disconnect();
      untips();
      release(root);
      root.replaceChildren();
      root.classList.remove('mq-narrow', 'mq-mount');
      if (added) root.classList.remove('mq');
      if (mirrors && mine) root.removeAttribute('data-mq-theme');
    },
    update({ linted: upTo, seq, open, actBinding, state: recorded, ...next }: Update) {
      if (recorded) adoptHostState(recorded);
      const lint = 'doc' in next || 'engine' in next;
      if (
        lint &&
        ((upTo != null && upTo < (cur.state.linted ?? 0)) || (seq != null && cur.seq != null && seq < cur.seq))
      ) {
        delete next.doc;
        delete next.engine;
        delete next.currentDisclosureRevision;
        delete next.historyDisclosure;
        actBinding = undefined;
      } else {
        if (lint && seq != null) cur.seq = seq;
      }
      if (next.readOnly === true && !cur.readOnly) writeAuthorityRevoked = true;
      if (next.readOnly === false) writeAuthorityRevoked = false;
      Object.assign(cur, next);
      if (actBinding !== undefined) cur.actBinding = actBinding;
      if (open !== undefined) {
        const v = cur.doc && docView(cur.doc, cur.state);
        h.onOpen?.((open && v && [...v.findings, ...v.document.artifacts].find((x) => x.id === open)) || null);
      }
      if (next.doc) {
        const s = linted(cur.state, upTo);
        if (s.linted !== cur.state.linted) {
          cur.state = s;
          host.onChange?.(s, null);
        }
      }
      draw();
    },
    view: () => cur.doc && docView(cur.doc, cur.state),
    get state() {
      return cur.state;
    },
    host: h,
  };
}
