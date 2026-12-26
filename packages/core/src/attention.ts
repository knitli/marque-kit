// SPDX-FileCopyrightText: 2026 Knitli Inc.
//
// SPDX-License-Identifier: AGPL-3.0-only

import type {
  ArtifactView,
  Blocks,
  Doc,
  Finding,
  FindingView,
  MarkingInput,
  Moment,
  NeedsPerson,
  Rung,
  Subject,
} from './types.ts';

export interface Attention {
  needs_person: NeedsPerson;
  blocks: Blocks;
  seen?: boolean | undefined;
  marking?: Finding['marking'] | undefined;
  outcome?: { result?: MarkingInput | null | undefined } | undefined;
}
export interface Sections {
  must: Subject[];
  can: Subject[];
  later: Subject[];
  done: Subject[];
}

export const GATE: ReadonlySet<Moment | undefined> = new Set(['finalize', 'send']);

export function rung(f: Attention, moment: Moment = 'editing'): Rung {
  const atGate = GATE.has(moment);
  if (f.needs_person !== 'none' && f.blocks === 'now') return 'blocking';
  if (f.needs_person === 'required') return atGate && f.blocks !== 'never' ? 'blocking' : 'action';
  if (f.needs_person === 'optional') return atGate && f.blocks === 'finalize' ? 'blocking' : 'advisory';
  return visiblyChanged(f) && !f.seen ? 'noticeable' : 'quiet';
}

function visiblyChanged(f: Attention): boolean {
  const was = f.marking?.as_written?.text,
    now = f.outcome?.result?.text;
  if (!was || !now) return false;
  const norm = (t: string): string => t.replace(/\s+/g, ' ').trim();
  return norm(was) !== norm(now);
}

export const waits = (f: Subject, moment?: Moment): boolean =>
  f.marking?.shape === 'absent' && f.needs_person !== 'none' && f.blocks !== 'now' && !GATE.has(moment);

export const artRung = (a: ArtifactView, moment?: Moment): Rung =>
  a.needs_person !== 'none'
    ? rung(a, moment)
    : a.applying
      ? 'quiet'
      : a.state === 'present_not_canonical'
        ? a.seen
          ? 'quiet'
          : 'noticeable'
        : a.state === 'present_not_required' || (a.state === 'absent_but_required' && a.derived_value)
          ? 'advisory'
          : 'quiet';
export const artWaits = (a: ArtifactView, moment?: Moment): boolean => a.blocks === 'finalize' && !GATE.has(moment);

export function markClass(f: FindingView, moment: Moment = 'editing'): string {
  if (waits(f, moment)) return 'mq-absent';
  const r = rung(f, moment);
  return r === 'action' || r === 'blocking'
    ? 'mq-must-act'
    : r === 'advisory'
      ? 'mq-can-act'
      : r === 'noticeable'
        ? 'mq-changed'
        : '';
}

export function sections(doc: Doc, moment: Moment = 'editing'): Sections {
  const g: Sections = { must: [], can: [], later: [], done: [] };
  for (const f of doc.findings) {
    if (f.outcome?.kind === 'covered_by') continue;
    const r = rung(f, moment);
    if (r === 'blocking') g.must.push(f);
    else if (
      waits(f, moment) ||
      ((r === 'action' || r === 'advisory') && f.deferred === 'deferred' && !GATE.has(moment))
    )
      g.later.push(f);
    else if (r === 'action') g.must.push(f);
    else if (r === 'advisory') g.can.push(f);
    else g.done.push(f);
  }
  for (const a of doc.document.artifacts) {
    if (a.state === 'present' || a.state === 'absent_not_required') continue;
    const r = artRung(a, moment);
    (r === 'blocking'
      ? g.must
      : r === 'action'
        ? artWaits(a, moment)
          ? g.later
          : g.must
        : r === 'advisory'
          ? g.can
          : g.done
    ).push(a);
  }
  return g;
}
