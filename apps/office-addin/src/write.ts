// SPDX-FileCopyrightText: 2026 Knitli Inc.
//
// SPDX-License-Identifier: AGPL-3.0-only

import { canWriteAct, canWriteMarking, docView, last } from '@knitli/marque-kit-core/state';
import type { ArtifactView, Doc, MarkingLike, FindingView, State, Subject } from '@knitli/marque-kit-core/types';

export interface Edit {
  span: [number, number];
  result: string;
}

const enc = new TextEncoder(),
  dec = new TextDecoder();
const textOf = (m: unknown): string | null => {
  const t = typeof m === 'string' ? m : (m as { text?: unknown } | null | undefined)?.text;
  return typeof t === 'string' ? t : null;
};

const markAt = (memo: Uint8Array, [start, end]: [number, number]): number =>
  start + enc.encode(/^\d+\.\s+/.exec(dec.decode(memo.subarray(start, end)))?.[0] ?? '').length;

const shown = (f: FindingView): string => textOf(f.outcome?.result) ?? textOf(f.marking?.as_written) ?? '';

export function edits(view: Doc, memo: string): Edit[] {
  const bytes = enc.encode(memo);
  return view.findings.flatMap((f): Edit[] => {
    if (!canWriteMarking(f.outcome?.result) || !canWriteMarking(f.marking?.as_written)) return [];
    const span = f.anchor?.span;
    if (!span) return [];
    if (f.anchor?.kind === 'portion') {
      const mark = textOf(f.outcome?.result);
      const at = markAt(bytes, span);
      return mark ? [{ span: [at, at], result: `${mark} ` }] : [];
    }
    const was = dec.decode(bytes.subarray(span[0], span[1]));
    const now = shown(f);
    return now === was ? [] : [{ span, result: now }];
  });
}

export function banner(linted: Doc): string | null {
  const a = linted.document.artifacts.find((x: ArtifactView) => x.kind === 'front_marking');
  return a?.state === 'present' && (textOf(a.derived_value) == null || canWriteMarking(a.derived_value as MarkingLike))
    ? textOf(a.derived_value)
    : null;
}

const level = (t: string | null): number => {
  const body = (t ?? '').replace(/^\(\s*/, '');
  const first = (body.startsWith('//') ? body.slice(2) : body).split('//')[0]!.replace(/[)\s]+$/, '');
  const names: Record<string, string> = { UNCLASSIFIED: 'U', CONFIDENTIAL: 'C', SECRET: 'S' };
  for (const w of first.replace('TOP SECRET', 'TS').split(/\s+/)) {
    const i = ['U', 'C', 'S', 'TS'].indexOf(names[w] ?? w);
    if (i >= 0) return i;
  }
  return -1;
};

export function held(doc: Doc, state: State): Set<string> {
  const v = docView(doc, { ...state, linted: 0 });
  const top = level(textOf(v.document.artifacts.find((a) => a.kind === 'front_marking')?.derived_value));
  const out = new Set<string>();
  for (const f of v.findings) {
    const e = last(state, f.id);
    if ((e?.act === 'answered' || e?.act === 'changed') && e.value != null && !canWriteAct(e.value)) {
      out.add(f.id);
      continue;
    }
    if (f.stale || (e?.act !== 'answered' && e?.act !== 'changed') || e.value == null) continue;
    const t = textOf(f.outcome?.result);
    const bare = !e.value.free || /^\(\s*(TOP SECRET|TS|SECRET|S|CONFIDENTIAL|C|UNCLASSIFIED|U)\s*\)$/.test(t ?? '');
    if (
      !canWriteMarking(f.outcome?.result) ||
      !canWriteMarking(f.marking?.as_written) ||
      f.moves?.length ||
      !t ||
      !bare ||
      level(t) < 0 ||
      level(t) > top
    )
      out.add(f.id);
  }
  for (const a of v.document.artifacts)
    if (a.kind !== 'front_marking' && last(state, a.id)?.act === 'answered') out.add(a.id);
  return out;
}

const writable = (state: State, h: Set<string>): State => {
  return h.size ? { ...state, log: state.log.filter((e) => !h.has(e.id)) } : state;
};

export const made = (doc: Doc, state: State): Doc => docView(doc, { ...writable(state, held(doc, state)), linted: 0 });

export function undoneSubject(
  state: State,
  subjects: readonly Subject[],
  matches: (hypothesis: State) => boolean,
): Subject | null {
  let match: Subject | null = null;
  for (const id of new Set(state.log.map((entry) => entry.id))) {
    const subject = subjects.find((item) => item.id === id);
    if (!subject || !matches({ ...state, log: state.log.filter((entry) => entry.id !== id) })) continue;
    if (match) return null;
    match = subject;
  }
  return match;
}

export function relint(doc: Doc, all: State): Doc {
  const pending = held(doc, all);
  const state = writable(all, pending);
  const v = docView(doc, { ...state, linted: 0 });
  const strip = <T extends Subject>({ person: _p, history: _h, applying: _a, stale: _s, ...x }: T): T => x as T;
  const put = (a: ArtifactView): ArtifactView => {
    const e = last(state, a.id),
      x = strip(a);
    if (e?.act !== 'answered') return x;
    return e.value?.apply ? { ...x, state: 'present' } : e.value?.remove ? { ...x, state: 'absent_not_required' } : x;
  };
  const answer = (f: FindingView): boolean => {
    const e = last(state, f.id);
    return !f.stale && (e?.act === 'answered' || e?.act === 'changed') && e.value != null;
  };
  const findings = doc.findings.map((f, i) => {
    const x = v.findings[i]!;
    return answer(x) ? { ...strip(x), outcome: { ...x.outcome, ...(x.asked && { kind: 'applied' as const }) } } : f;
  });
  const nf = findings.some((f) => /\/\/(NF|NOFORN)\b/.test(shown(f as FindingView)));
  const rebanner = (a: ArtifactView): ArtifactView => {
    const was = textOf(a.derived_value);
    if (a.kind !== 'front_marking' || nf || !was?.includes('//NOFORN')) return a;
    const rel = findings
      .filter((f) => a.depends_on?.includes(f.id) && answer(v.findings.find((x) => x.id === f.id)!))
      .map((f) => /\/\/REL TO [^/)]+/.exec(shown(f as FindingView))?.[0])
      .findLast(Boolean);
    return rel ? { ...a, derived_value: { text: was.replace('//NOFORN', rel), masks: [] } } : a;
  };

  const artifacts = v.document.artifacts.map(put);
  return {
    ...doc,
    findings,
    document: {
      ...v.document,
      artifacts,
      blocking: doc.document.blocking,
      evaluation: undefined,
      pending: [...new Set([...(doc.document.pending ?? []), ...pending])],
    },
  };
}
