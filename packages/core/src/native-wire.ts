// SPDX-FileCopyrightText: 2026 Knitli Inc.
// SPDX-License-Identifier: AGPL-3.0-only

import { hasUnpairedSurrogate } from './marking.ts';
import type { Layer, Marking, Mask, Token } from './types.ts';

export type NativeProfile = {
  profile:
    | 'original_us_nsi_cab_required_field_missing_after_examination'
    | 'derivative_us_nsi_cab_required_field_missing_after_examination';
  declaration_id: string;
  declaration_version: number;
};
export type NativeScope = { contribution_id: string; scope_id: string };
export type NativeLaneReadiness =
  | { kind: 'not_requested' | 'not_applicable' | 'unsupported' | 'unavailable' }
  | { kind: 'supported'; profile: NativeProfile; status: 'ready' | 'not_ready' | 'incomplete' };

/** A read-only, permission-filtered source view. Mask runs carry no offsets or lengths. */
export type NativeSourceMarkingBinding = {
  chain_id: string;
  source_id: string;
  revision_id: string;
  contribution_id: string;
  scope_id: string;
  viewer_id: string;
};
type SourceMarkingBody = { marking: Marking };
const PROPOSAL_SUPPORT_KINDS = [
  'authored',
  'unresolved_occurrence',
  'implied_usa',
  'implied_confidential',
  'implied_secret',
  'implied_top_secret',
  'implied_unclassified',
  'rel_receive_implies_show_scope',
  'eyes_receive_implies_show_scope',
  'eyes_five_eyes_bound',
  'nato_implied_release',
  'icd710_release_default',
  'release_list_from_banner',
  'release_list_without_countries',
  'control_requires_noforn',
  'examined_absence',
  'preview_answer',
  'cab_proof',
  'sci_proof',
  'default_policy_proof',
  'group_membership',
  'joint_membership',
  'hold_answer',
] as const;
/** One support of a proposed marking: an authored claim or the rule that derived a fact, by name. */
export type NativeProposalSupport = { kind: (typeof PROPOSAL_SUPPORT_KINDS)[number]; index: string };
/**
 * The engine's projected marking for the same scope. `generated` is a proposal the host may apply, never
 * a write. `chosen_over` names the other ICD 710 era's outcome, or is `unavailable`.
 */
export type NativeSourceMarkingProposal =
  | {
      outcome: 'generated';
      text: string;
      /** The proposal as the engine wrote it: its `//` layers and the tokens a line may break between. */
      layers: Layer[];
      supports: NativeProposalSupport[];
      chosen_over: NativeChosenOver;
      /**
       * The issued result for this proposal, or `null` when the engine issued none. Its subject stays the same
       * when the host re-checks with the continuity it kept: the same revision, a host edit record above the
       * marking, or a host anchor.
       */
      proposal: NativeProposalRef | null;
      /**
       * The same proposal in every form the engine could write, each with its own layers: the portion mark,
       * the banner line (abbreviations), and the banner title (the spelled-out register titles). `null` when
       * that form can't be written for this marking. The place's own form equals `text`. The others are
       * alternatives a host may show or write; the form never changes readiness.
       */
      forms: NativeMarkingForms;
    }
  | { outcome: 'unavailable' };
/** The forms a proposed marking can be written in, in the engine's order. */
export const MARKING_FORMS = ['portion', 'banner_line', 'banner_title'] as const;
/** One written form of a proposal: its text and its layers. */
export type NativeMarkingFormText = { text: string; layers: Layer[] };
/** The ISM security attributes the engine may write, in ISM's SecurityAttributesGroup order. */
export const ISM_ATTRIBUTES = [
  'classification',
  'ownerProducer',
  'joint',
  'SCIcontrols',
  'atomicEnergyMarkings',
  'disseminationControls',
  'nonICmarkings',
  'displayOnlyTo',
  'FGIsourceOpen',
  'FGIsourceProtected',
  'releasableTo',
  'nonUSControls',
] as const;
/** One proposal as ISM attributes: each value is ISM's space-separated token list. `classification` and `ownerProducer` are always present. */
export type NativeIsmAttributes = Partial<Record<(typeof ISM_ATTRIBUTES)[number], string>> & {
  classification: string;
  ownerProducer: string;
};
/** Every form of a proposal, by name; `null` when that form can't be written. */
export type NativeMarkingForms = Record<(typeof MARKING_FORMS)[number], NativeMarkingFormText | null> & {
  ism: NativeIsmAttributes | null;
};
/** An issued result: the subject it belongs to and the result's own serial. */
export type NativeProposalRef = { subject_chain: string; subject_serial: string; serial: string };
/** The outcome a proposal was chosen over, labeled with the condition that would select it (D333). */
export type NativeChosenOver =
  | {
      status: 'available';
      dimension: 'icd710_source_era';
      items: {
        condition: 'production_date_before_icd710_change' | 'production_date_on_or_after_icd710_change';
        release: 'noforn' | 'relido';
      }[];
    }
  | { status: 'unavailable' };
/** What the projection read. Production dates appear only as the host's own references. */
export type NativeSourceMarkingBasis = {
  source_revisions: { source_id: string; revision_id: string; contribution_id: string }[];
  scope: NativeScope;
  operation: 'base';
  /** `mode` and `banner_basis` are absent when the host asked for neither; the proposed text can depend on both. */
  policy: { icd710_default: boolean } & NativeAskedPolicy;
  declarations: {
    source_id: string;
    revision_id: string;
    /** `not_found_so_far` replaces `not_found`: the engine did not search the whole text, so a date may still be there. */
    production_date: 'determined' | 'conflicting' | 'no_supported_exact_date' | 'not_found' | 'not_found_so_far';
    selected: string[];
  }[];
  completeness: 'complete' | 'partial' | 'unavailable';
};
export type NativeSourceMarkingViewV3 = SourceMarkingBody & {
  schema: 'knitli.native-source-marking.v3';
  binding: NativeSourceMarkingBinding;
  proposed: NativeSourceMarkingProposal;
  /**
   * The conflicts the engine resolved inside this portion, each with this view's own `scope_id`. Empty when the
   * portion wrote nothing in conflict. A banner over this portion repeats each one as a reason.
   */
  decisions: NativeBannerReason[];
  /** What the proposed text rests on because the host asked for Sentry mode. Absent when nothing does. */
  mode_decisions?: NativeModeDecision[];
  basis: NativeSourceMarkingBasis;
  /**
   * The person's answers the engine took for this view, in order, when the host sent any. A `hold_answer` support's
   * index names one of them. Absent when none were sent, and never empty.
   */
  answers?: NativeHoldAnswer[];
  /**
   * The person's answer to whether this portion holds unilaterally produced U.S. information, when the host sent
   * one. Absent when none was sent: the engine then takes the portion to hold it.
   */
  us_information?: NativeUsInformation;
};

/** Whether a foreign portion holds unilaterally produced U.S. information, as the person answered. */
export type NativeUsInformation = 'present' | 'absent';

/** The page or document whose banner line the engine rolled up. Pages count from 1, in source order. */
export type NativePageBannerTarget = { level: 'document' } | { level: 'page'; page: string };
export type NativePageBannerBinding = NativeSourceMarkingBinding & { target: NativePageBannerTarget };
const OPEN_STATEMENTS = ['rd-first-page-warning', 'frd-first-page-warning', 'cnwdi-first-page-statement'] as const;
/**
 * A statement the manual requires on the first page of a document holding this material (CAPCO §H.6): the Restricted
 * Data warning (p105), the Formerly Restricted Data warning (p112), or the CNWDI identifying statement (p107). The
 * engine has not checked whether the document already carries it.
 */
export type NativeOpenStatement = (typeof OPEN_STATEMENTS)[number];
/**
 * The banner line the portions of one page or document roll up to. It carries no banner as written: the engine
 * read the portions, not the line.
 */
export type NativePageBannerView = {
  schema: 'knitli.native-page-banner.v1' | 'knitli.native-page-banner.v2';
  binding: NativePageBannerBinding;
  proposed: NativeSourceMarkingProposal;
  /** Why the banner differs from what a portion wrote. Empty when nothing was set aside, or with no proposal. */
  reasons: NativeBannerReason[];
  /** What the line rests on because the host asked for Sentry mode. Absent when nothing does. */
  mode_decisions?: NativeModeDecision[];
  basis: NativeSourceMarkingBasis;
  /**
   * The first-page statements the material under this banner needs, each once. Empty when it needs none: the engine
   * leaves the field out then. Applying the banner line does not add them.
   */
  open_statements: NativeOpenStatement[];
  /**
   * v2 only: the person's answers the engine took, in order. A `hold_answer` support's index names one of them.
   * Absent on v1, which takes no answers and never rests on one.
   */
  answers?: NativeHoldAnswer[];
};
const BANNER_REASON_RULES = ['no_foreign_over_foreign_audience', 'control_supersedes_control'] as const;
/**
 * A conflict the engine resolved inside one portion on the way to the banner. `no_foreign_over_foreign_audience`:
 * the portion wrote NOFORN and a foreign audience, NOFORN was kept and the audience set aside, so the banner carries
 * NOFORN. `control_supersedes_control`: the portion wrote two dissemination controls and the manual says one takes
 * the other's place, so the one that wins is kept and the other set aside: `(U//FOUO/DSEN)` keeps DSEN and sets FOUO
 * aside. `kept` and `set_aside` name the supports of each side; `citation` is the manual's text for the rule.
 * `kept` is never empty. `set_aside` is empty when the portion wrote NOFORN beside a REL with no list, such as
 * `(S//NF/REL TO)`: there was no named audience to set aside. A superseded control always has something set aside.
 */
export type NativeBannerReason = {
  rule: (typeof BANNER_REASON_RULES)[number];
  scope_id: string;
  kept: NativeProposalSupport[];
  set_aside: NativeProposalSupport[];
  citation: string;
};
const MODE_DECISION_RULES = [
  'protective_reading',
  'banner_only_name_held',
  'unfinished_list_closed',
  'unknown_country_left_out',
  'owner_beside_fgi_concealed',
  'unread_portion_noforn',
  'unread_level_system_maximum',
] as const;
/**
 * A choice the engine made because the host asked for Sentry mode, where nobody can be asked. `protective_reading`:
 * the banner line and the portions disagree, so the more protective marking stays: `TOP SECRET` over only `(S//NF)`
 * stays TOP SECRET. `banner_only_name_held`: the banner line names a control or an owner no portion names, so it stays:
 * `SECRET//ORCON/NOFORN` over only `(S//NF)` keeps ORCON. `unread_portion_noforn`: part of a portion can't be read, so
 * the line says NOFORN.
 * `unread_level_system_maximum`: a portion's level can't be read, so the line takes the system's highest level.
 * `unfinished_list_closed`: a country list stops early, so it ends where the author stopped.
 * `unknown_country_left_out`: a country list names a country Marque doesn't know, so only the ones it knows stay.
 * `owner_beside_fgi_concealed`: FGI stands beside a country code, so the owner is treated as concealed. `kept` and
 * `set_aside` may each be empty. These are Marque's own choices, not a manual's rule, and `citation` says so.
 */
export type NativeModeDecision = {
  rule: (typeof MODE_DECISION_RULES)[number];
  scope_id: string;
  kept: NativeProposalSupport[];
  set_aside: NativeProposalSupport[];
  citation: string;
};

const READINESS_STATUS = ['ready', 'not_ready', 'incomplete'] as const;
const fail = (where: string): never => {
  throw new TypeError(`invalid native evaluation wire: ${where}`);
};
const object = (value: unknown, where: string): Record<string, unknown> => {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return fail(where);
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) return fail(`${where} prototype`);
  return value as Record<string, unknown>;
};
const keys = (value: unknown, expected: string[], where: string): Record<string, unknown> => {
  const x = object(value, where);
  const got = Object.keys(x);
  if (got.length !== expected.length || expected.some((key) => !Object.hasOwn(x, key))) fail(`${where} keys`);
  return x;
};
const str = (x: unknown, where: string): string =>
  typeof x === 'string' && !hasUnpairedSurrogate(x) ? x : fail(where);
const nullableString = (x: unknown, where: string): string | null => (x === null ? null : str(x, where));
const arr = (x: unknown, where: string): unknown[] => (Array.isArray(x) ? x : fail(where));
const filled = (x: unknown, where: string): unknown[] => {
  const a = arr(x, where);
  return a.length ? a : fail(`${where} empty`);
};
const oneOf = <T extends string>(x: unknown, choices: readonly T[], where: string): T =>
  choices.includes(x as T) ? (x as T) : fail(`${where} tag`);
const safeDecimal = (x: unknown, where: string): string => {
  if (typeof x !== 'string' || x.length > 16) return fail(`${where} decimal`);
  const n = Number(x);
  if (!Number.isSafeInteger(n) || n < 0 || String(n) !== x) return fail(`${where} decimal`);
  return x;
};
function readinessOf(x: unknown, where: string): NativeLaneReadiness {
  const r = object(x, where);
  const kind = oneOf(
    r.kind,
    ['not_requested', 'not_applicable', 'unsupported', 'unavailable', 'supported'] as const,
    where,
  );
  if (kind !== 'supported') {
    keys(r, ['kind'], where);
    return { kind };
  }
  keys(r, ['kind', 'profile', 'status'], where);
  return { kind, profile: profile(r.profile, where), status: oneOf(r.status, READINESS_STATUS, where) };
}
function scope(x: unknown, where: string): NativeScope {
  const o = keys(x, ['contribution_id', 'scope_id'], where);
  return { contribution_id: str(o.contribution_id, where), scope_id: safeDecimal(o.scope_id, where) };
}
function profile(x: unknown, where: string): NativeProfile {
  const o = keys(x, ['profile', 'declaration_id', 'declaration_version'], where);
  if (o.declaration_version !== 1) fail(`${where}.declaration_version`);
  return {
    profile: oneOf(
      o.profile,
      [
        'original_us_nsi_cab_required_field_missing_after_examination',
        'derivative_us_nsi_cab_required_field_missing_after_examination',
      ] as const,
      `${where}.profile`,
    ),
    declaration_id: str(o.declaration_id, where),
    declaration_version: 1,
  };
}
// Only bounded JSON can enter the parser. A verified frozen object can then be
// safely shared with docView without re-parsing or copying every evaluation.
function parseJson(text: string, maxBytes: number): unknown {
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 1) return fail('invalid byte limit');
  if (typeof text !== 'string' || text.length > maxBytes) return fail('wire too large or not text');
  let bytes = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c < 0x80) bytes += 1;
    else if (c < 0x800) bytes += 2;
    else if (
      c >= 0xd800 &&
      c <= 0xdbff &&
      i + 1 < text.length &&
      text.charCodeAt(i + 1) >= 0xdc00 &&
      text.charCodeAt(i + 1) <= 0xdfff
    ) {
      bytes += 4;
      i++;
    } else bytes += 3;
    if (bytes > maxBytes) return fail('wire too large');
  }
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return fail('malformed JSON');
  }
}
function freezeTree(value: unknown): void {
  if (value === null || typeof value !== 'object') return;
  for (const child of Object.values(value)) freezeTree(child);
  Object.freeze(value);
}
function sourceMarkingBinding(x: unknown): NativeSourceMarkingBinding {
  const b = keys(
    x,
    ['chain_id', 'source_id', 'revision_id', 'contribution_id', 'scope_id', 'viewer_id'],
    'source marking binding',
  );
  const binding = {
    chain_id: str(b.chain_id, 'binding.chain_id'),
    source_id: str(b.source_id, 'binding.source_id'),
    revision_id: str(b.revision_id, 'binding.revision_id'),
    contribution_id: str(b.contribution_id, 'binding.contribution_id'),
    scope_id: safeDecimal(b.scope_id, 'binding.scope_id'),
    viewer_id: str(b.viewer_id, 'binding.viewer_id'),
  };
  if (
    [binding.chain_id, binding.source_id, binding.revision_id, binding.contribution_id, binding.viewer_id].some(
      (value) => !value.trim(),
    )
  )
    fail('source marking binding values');
  return binding;
}
function sourceMarking(x: unknown): Marking {
  const m = keys(x, ['text', 'layers', 'masks'], 'source marking');
  const visibleText = str(m.text, 'source marking.text');
  const layersIn = arr(m.layers, 'source marking.layers');
  if (layersIn.length !== 1 || arr(m.masks, 'source marking.masks').length !== 0) fail('source marking shape');
  const layerIn = keys(layersIn[0], ['tokens'], 'source marking.layer');
  const tokens: Token[] = [];
  const visiblePieces: string[] = [];
  for (const [index, raw] of arr(layerIn.tokens, 'source marking.tokens').entries()) {
    const tokenObject = object(raw, `source marking.tokens[${index}]`);
    if (Object.hasOwn(tokenObject, 'mask')) {
      const token = keys(raw, ['t', 'mask'], `source marking.tokens[${index}]`);
      const letters = str(token.t, `source marking.tokens[${index}].t`);
      const maskObject = keys(token.mask, ['kind'], `source marking.tokens[${index}].mask`);
      const mask: Mask = { kind: oneOf(maskObject.kind, ['concealed', 'unidentified'] as const, 'mask.kind') };
      if (letters !== '' && mask.kind !== 'unidentified') fail('source marking mask token');
      visiblePieces.push(letters);
      tokens.push({ t: letters, mask });
    } else {
      const token = keys(raw, ['t'], `source marking.tokens[${index}]`);
      const value = str(token.t, `source marking.tokens[${index}].t`);
      if (!value) fail('source marking empty visible token');
      visiblePieces.push(value);
      tokens.push({ t: value });
    }
  }
  if (visiblePieces.join('') !== visibleText) fail('source marking visible text');
  return { text: visibleText, layers: [{ tokens } as Layer], masks: [] };
}

/** Parse a bounded read-only source view; offsets and mask lengths are rejected. */

function proposalSupports(x: unknown, where: string, empty = false): NativeProposalSupport[] {
  const supports = arr(x, where).map((raw) => {
    const support = keys(raw, ['kind', 'index'], `${where}.support`);
    return {
      kind: oneOf(support.kind, PROPOSAL_SUPPORT_KINDS, `${where}.support.kind`),
      index: safeDecimal(support.index, `${where}.support.index`),
    };
  });
  if (supports.length === 0 && !empty) fail(where);
  return supports;
}
function bannerReason(x: unknown, where = 'page banner reason'): NativeBannerReason {
  const o = keys(x, ['rule', 'scope_id', 'kept', 'set_aside', 'citation'], where);
  const citation = str(o.citation, `${where}.citation`);
  if (!citation.trim()) fail(`${where}.citation`);
  return {
    rule: oneOf(o.rule, BANNER_REASON_RULES, `${where}.rule`),
    scope_id: safeDecimal(o.scope_id, `${where}.scope_id`),
    kept: proposalSupports(o.kept, `${where}.kept`),
    set_aside: proposalSupports(o.set_aside, `${where}.set_aside`, true),
    citation,
  };
}
function modeDecisions(x: unknown, outcome: string, mode: unknown, view: string): NativeModeDecision[] {
  const where = `${view} mode decision`;
  if (outcome !== 'generated') fail(`${where} without a proposal`);
  if (mode === undefined) fail(`${where} without a mode`);
  const decided = new Set<string>();
  return filled(x, `${where}s`).map((raw) => {
    const o = keys(raw, ['rule', 'scope_id', 'kept', 'set_aside', 'citation'], where);
    const rule = oneOf(o.rule, MODE_DECISION_RULES, `${where}.rule`);
    const scope_id = safeDecimal(o.scope_id, `${where}.scope_id`);
    const kept = proposalSupports(o.kept, `${where}.kept`, true);
    const set_aside = proposalSupports(o.set_aside, `${where}.set_aside`, true);
    const keptKeys = new Set(kept.map(supportKey));
    if (set_aside.some((s) => keptKeys.has(supportKey(s)))) fail(`${where}: a support both kept and set aside`);
    const citation = str(o.citation, `${where}.citation`);
    if (!citation.trim()) fail(`${where}.citation`);
    const same = JSON.stringify([rule, scope_id, kept, set_aside]);
    if (decided.has(same)) fail(`${where} listed twice`);
    decided.add(same);
    return { rule, scope_id, kept, set_aside, citation };
  });
}
const supportKey = (s: NativeProposalSupport): string => `${s.kind}#${s.index}`;
const reasonKey = (r: NativeBannerReason): string =>
  JSON.stringify([r.rule, r.scope_id, r.kept.map(supportKey), r.set_aside.map(supportKey), r.citation]);
/**
 * The decisions must agree with each other and with the proposal's own supports. One rule decides a portion once, so
 * a second decision for the same rule and scope is refused. An authored claim belongs to one portion, so it is kept
 * or set aside by at most one decision. No support is both kept and set aside. When there is a proposal, what a
 * decision kept supports it, and what it set aside does not. For example, a decision moved onto its sibling
 * portion's scope repeats that scope, and a winner copied from the sibling decision names one authored claim twice:
 * both are refused.
 *
 * A Sentry choice can settle the text without what a portion's decision kept, so with `mode_decisions` a kept support
 * need not appear: over `(SX//NF)` and `(S//NF/REL TO USA, GBR)` the line says NOFORN because of the unread level.
 */
function decisionsAgree(
  reasons: NativeBannerReason[],
  supports: NativeProposalSupport[] | null,
  where: string,
  picked: boolean,
): void {
  const proposal = supports && new Set(supports.map(supportKey));
  const decided = new Set<string>();
  const authored = new Set<string>();
  for (const reason of reasons) {
    const decision = `${reason.rule}@${reason.scope_id}`;
    if (decided.has(decision)) fail(`${where}: two decisions for one portion`);
    decided.add(decision);
    const sides = new Set<string>();
    for (const [side, list] of [
      ['kept', reason.kept],
      ['set_aside', reason.set_aside],
    ] as const) {
      for (const support of list) {
        const k = supportKey(support);
        if (sides.has(k)) fail(`${where}: a support named twice in one decision`);
        sides.add(k);
        if (support.kind === 'authored') {
          if (authored.has(k)) fail(`${where}: an authored claim in two decisions`);
          authored.add(k);
        }
        if (!proposal) continue;
        if (side === 'kept' && !picked && !proposal.has(k))
          fail(`${where}: a kept support the proposal does not rest on`);
        if (side === 'set_aside' && proposal.has(k)) fail(`${where}: a set-aside support the proposal rests on`);
      }
    }
  }
}
function sourceMarkingProposal(x: unknown, picked: boolean): NativeSourceMarkingProposal {
  const where = 'source marking proposal';
  const outcome = oneOf(object(x, where).outcome, ['generated', 'unavailable'] as const, `${where}.outcome`);
  if (outcome === 'unavailable') {
    keys(x, ['outcome'], where);
    return { outcome };
  }
  const o = keys(x, ['outcome', 'text', 'layers', 'supports', 'chosen_over', 'proposal', 'forms'], where);
  const text = str(o.text, `${where}.text`);
  if (!text.trim()) fail(`${where}.text`);
  const layers = proposalLayers(o.layers, text, `${where}.layers`);
  const supports = proposalSupports(o.supports, `${where}.supports`, picked);
  let proposal: NativeProposalRef | null = null;
  if (o.proposal !== null) {
    const p = keys(o.proposal, ['subject_chain', 'subject_serial', 'serial'], `${where}.proposal`);
    proposal = {
      subject_chain: str(p.subject_chain, `${where}.proposal`),
      subject_serial: safeDecimal(p.subject_serial, `${where}.proposal`),
      serial: safeDecimal(p.serial, `${where}.proposal`),
    };
  }
  return {
    outcome,
    text,
    layers,
    supports,
    chosen_over: chosenOver(o.chosen_over, `${where}.chosen_over`),
    proposal,
    forms: markingForms(o.forms, text, `${where}.forms`),
  };
}
/** Every form of a proposal: each one null or text with layers that spell it; at least one form equals the text. */
function markingForms(x: unknown, text: string, where: string): NativeMarkingForms {
  const o = keys(x, [...MARKING_FORMS, 'ism'], where);
  const read = (name: (typeof MARKING_FORMS)[number]): NativeMarkingFormText | null => {
    const raw = o[name];
    if (raw === null) return null;
    const f = keys(raw, ['text', 'layers'], `${where}.${name}`);
    const t = str(f.text, `${where}.${name}.text`);
    if (!t.trim()) fail(`${where}.${name}.text`);
    return { text: t, layers: proposalLayers(f.layers, t, `${where}.${name}.layers`) };
  };
  const forms = { portion: read('portion'), banner_line: read('banner_line'), banner_title: read('banner_title') };
  if (!MARKING_FORMS.some((name) => forms[name]?.text === text)) fail(`${where} place form`);
  return { ...forms, ism: o.ism === null ? null : ismAttributes(o.ism, `${where}.ism`) };
}
/** ISM attributes: known names only, in ISM order, each a nonempty list of single-space-separated tokens. */
function ismAttributes(x: unknown, where: string): NativeIsmAttributes {
  const o = object(x, where);
  const names = Object.keys(o);
  const known: readonly string[] = ISM_ATTRIBUTES;
  let last = -1;
  for (const name of names) {
    const at = known.indexOf(name);
    if (at <= last) fail(`${where} attribute order`);
    last = at;
    const value = str(o[name], `${where}.${name}`);
    if (!/^[A-Z0-9-]+( [A-Z0-9-]+)*$/i.test(value)) fail(`${where}.${name}`);
  }
  if (typeof o.classification !== 'string' || typeof o.ownerProducer !== 'string') fail(`${where} required`);
  return { ...o } as NativeIsmAttributes;
}
/** Engine-written layers: nonempty plain tokens that spell the text, each layer after the first opening with `//`. */
function proposalLayers(x: unknown, text: string, where: string): Layer[] {
  const layers = arr(x, where).map((raw, index) => {
    const layer = keys(raw, ['tokens'], `${where}[${index}]`);
    const tokens = arr(layer.tokens, `${where}[${index}].tokens`).map((rawToken, at) => {
      const token = keys(rawToken, ['t'], `${where}[${index}].tokens[${at}]`);
      const t = str(token.t, `${where}[${index}].tokens[${at}].t`);
      if (!t) fail(`${where} empty token`);
      return { t };
    });
    if (tokens.length === 0) fail(`${where} empty layer`);
    if (index > 0 && !tokens[0]!.t.startsWith('//')) fail(`${where} layer start`);
    return { tokens } as Layer;
  });
  if (layers.length === 0) fail(`${where} empty`);
  if (layers.map((l) => l.tokens.map((t) => t.t).join('')).join('') !== text) fail(`${where} text`);
  return layers;
}
function chosenOver(x: unknown, where: string): NativeChosenOver {
  const status = oneOf(object(x, where).status, ['available', 'unavailable'] as const, `${where}.status`);
  if (status === 'unavailable') {
    keys(x, ['status'], where);
    return { status };
  }
  const o = keys(x, ['status', 'dimension', 'items'], where);
  const items = arr(o.items, `${where}.items`).map((raw) => {
    const item = keys(raw, ['condition', 'release'], `${where}.item`);
    return {
      condition: oneOf(
        item.condition,
        ['production_date_before_icd710_change', 'production_date_on_or_after_icd710_change'] as const,
        `${where}.item.condition`,
      ),
      release: oneOf(item.release, ['noforn', 'relido'] as const, `${where}.item.release`),
    };
  });
  return { status, dimension: oneOf(o.dimension, ['icd710_source_era'] as const, `${where}.dimension`), items };
}
/** Read the policy object's fixed keys, and the mode and banner style the host asked for when it asked. */
function policyWithAsked(
  x: unknown,
  fixed: string[],
  where: string,
): { policy: Record<string, unknown>; asked: NativeAskedPolicy } {
  const given = object(x, where);
  const optional = ['mode', 'banner_basis'].filter((key) => Object.hasOwn(given, key));
  const policy = keys(given, [...fixed, ...optional], where);
  return {
    policy,
    asked: {
      ...(optional.includes('mode') ? { mode: oneOf(policy.mode, DEPLOYMENT_MODES, `${where}.mode`) } : {}),
      ...(optional.includes('banner_basis')
        ? { banner_basis: oneOf(policy.banner_basis, BANNER_BASES, `${where}.banner_basis`) }
        : {}),
    },
  };
}
function sourceMarkingBasis(x: unknown): NativeSourceMarkingBasis {
  const where = 'source marking basis';
  const o = keys(x, ['source_revisions', 'scope', 'operation', 'policy', 'declarations', 'completeness'], where);
  const nonempty = (value: unknown, at: string): string => {
    const v = str(value, at);
    return v.trim() ? v : fail(at);
  };
  const source_revisions = arr(o.source_revisions, `${where}.source_revisions`).map((raw) => {
    const r = keys(raw, ['source_id', 'revision_id', 'contribution_id'], `${where}.source_revision`);
    return {
      source_id: nonempty(r.source_id, `${where}.source_id`),
      revision_id: nonempty(r.revision_id, `${where}.revision_id`),
      contribution_id: nonempty(r.contribution_id, `${where}.contribution_id`),
    };
  });
  const { policy, asked } = policyWithAsked(o.policy, ['icd710_default'], `${where}.policy`);
  if (typeof policy.icd710_default !== 'boolean') fail(`${where}.policy.icd710_default`);
  const declarations = arr(o.declarations, `${where}.declarations`).map((raw) => {
    const d = keys(raw, ['source_id', 'revision_id', 'production_date', 'selected'], `${where}.declaration`);
    return {
      source_id: nonempty(d.source_id, `${where}.declaration.source_id`),
      revision_id: nonempty(d.revision_id, `${where}.declaration.revision_id`),
      production_date: oneOf(
        d.production_date,
        ['determined', 'conflicting', 'no_supported_exact_date', 'not_found', 'not_found_so_far'] as const,
        `${where}.declaration.production_date`,
      ),
      selected: arr(d.selected, `${where}.declaration.selected`).map((v) =>
        nonempty(v, `${where}.declaration.selected`),
      ),
    };
  });
  return {
    source_revisions,
    scope: scope(o.scope, `${where}.scope`),
    operation: oneOf(o.operation, ['base'] as const, `${where}.operation`),
    policy: { icd710_default: policy.icd710_default as boolean, ...asked },
    declarations,
    completeness: oneOf(o.completeness, ['complete', 'partial', 'unavailable'] as const, `${where}.completeness`),
  };
}

/** An answer that could not be worked out may name no source; every other answer names the one it was read from. */
const basisHoldsSource = (
  { source_revisions, completeness }: NativeSourceMarkingBasis,
  from: { source_id: string; revision_id: string; contribution_id: string },
  outcome: string,
): boolean =>
  source_revisions.length === 0
    ? outcome === 'unavailable' && completeness !== 'complete'
    : source_revisions.some(
        (r) =>
          r.source_id === from.source_id &&
          r.revision_id === from.revision_id &&
          r.contribution_id === from.contribution_id,
      );

const acceptedSourceViewsV3 = new WeakSet<object>();
export function isParsedNativeSourceMarkingViewV3(value: unknown): value is NativeSourceMarkingViewV3 {
  return value !== null && typeof value === 'object' && acceptedSourceViewsV3.has(value);
}
/** Parse a v3 source view: the marking as written, the engine's proposal for its scope, and the basis read. */
export function parseNativeSourceMarkingV3Json(text: string, maxBytes: number): NativeSourceMarkingViewV3 {
  const parsed = object(parseJson(text, maxBytes), 'source marking envelope');
  const optional = ['mode_decisions', 'answers', 'us_information'].filter((key) => Object.hasOwn(parsed, key));
  const o = keys(
    parsed,
    ['schema', 'binding', 'marking', 'proposed', 'decisions', 'basis', ...optional],
    'source marking envelope',
  );
  if (o.schema !== 'knitli.native-source-marking.v3') fail('source marking scope');
  const binding = sourceMarkingBinding(o.binding);
  const marking = sourceMarking(o.marking);
  const proposed = sourceMarkingProposal(o.proposed, 'mode_decisions' in o);
  const answers = Object.hasOwn(o, 'answers')
    ? filled(o.answers, 'source marking answers').map((a, i) => holdAnswer(a, `source marking answer ${i}`))
    : undefined;
  const usInformation = Object.hasOwn(o, 'us_information')
    ? oneOf(o.us_information, US_INFORMATION, 'source marking us_information')
    : undefined;
  holdAnswerSupports(proposed, answers?.length ?? 0, 'source marking');
  const decisions = arr(o.decisions, 'source marking decisions').map((d) => bannerReason(d, 'source marking decision'));
  if (decisions.some((d) => d.scope_id !== binding.scope_id)) fail('source marking decision on another scope');
  const supports = proposed.outcome === 'generated' ? proposed.supports : null;
  decisionsAgree(decisions, supports, 'source marking decisions', 'mode_decisions' in o);
  const basis = sourceMarkingBasis(o.basis);
  if (basis.scope.contribution_id !== binding.contribution_id || basis.scope.scope_id !== binding.scope_id)
    fail('source marking basis scope');
  if (!basisHoldsSource(basis, binding, proposed.outcome)) fail('source marking basis source');
  const picks =
    'mode_decisions' in o
      ? modeDecisions(o.mode_decisions, proposed.outcome, basis.policy.mode, 'source marking')
      : undefined;
  if (proposed.outcome === 'generated' && marking.layers.some((l) => l.tokens.some((t) => t.mask)))
    fail('source marking proposal over a mask');
  const result: NativeSourceMarkingViewV3 = {
    schema: 'knitli.native-source-marking.v3',
    binding,
    marking,
    proposed,
    decisions,
    ...(picks ? { mode_decisions: picks } : {}),
    basis,
    ...(answers ? { answers } : {}),
    ...(usInformation ? { us_information: usInformation } : {}),
  };
  freezeTree(result);
  acceptedSourceViewsV3.add(result);
  return result;
}
function pageBannerTarget(x: unknown): NativePageBannerTarget {
  const where = 'page banner target';
  const level = oneOf(object(x, where).level, ['document', 'page'] as const, `${where}.level`);
  if (level === 'document') {
    keys(x, ['level'], where);
    return { level };
  }
  const o = keys(x, ['level', 'page'], where);
  const page = safeDecimal(o.page, `${where}.page`);
  if (page === '0') fail(`${where}.page`);
  return { level, page };
}
const acceptedPageBannerViews = new WeakSet<object>();
export function isParsedNativePageBannerView(value: unknown): value is NativePageBannerView {
  return value !== null && typeof value === 'object' && acceptedPageBannerViews.has(value);
}
/** Parse a page or document banner view: the banner line the engine rolled up, and the basis it read. */
export function parseNativePageBannerJson(text: string, maxBytes: number): NativePageBannerView {
  const parsed = object(parseJson(text, maxBytes), 'page banner envelope');
  const v2 = parsed.schema === 'knitli.native-page-banner.v2';
  if (!v2 && parsed.schema !== 'knitli.native-page-banner.v1') fail('page banner scope');
  const o = keys(
    parsed,
    [
      'schema',
      'binding',
      'proposed',
      'reasons',
      'basis',
      ...(v2 ? ['answers'] : []),
      ...('mode_decisions' in parsed ? ['mode_decisions'] : []),
      ...('open_statements' in parsed ? ['open_statements'] : []),
    ],
    'page banner envelope',
  );
  const open_statements =
    'open_statements' in o
      ? arr(o.open_statements, 'page banner statements').map((s) => oneOf(s, OPEN_STATEMENTS, 'page banner statement'))
      : [];
  if ('open_statements' in o && open_statements.length === 0) fail('page banner statements are empty');
  if (new Set(open_statements).size !== open_statements.length) fail('page banner statement named twice');
  const b = keys(
    o.binding,
    ['chain_id', 'source_id', 'revision_id', 'contribution_id', 'scope_id', 'viewer_id', 'target'],
    'page banner binding',
  );
  const { target: rawTarget, ...rest } = b;
  const binding: NativePageBannerBinding = { ...sourceMarkingBinding(rest), target: pageBannerTarget(rawTarget) };
  const proposed = sourceMarkingProposal(o.proposed, 'mode_decisions' in o);
  const answers = v2
    ? arr(o.answers, 'page banner answers').map((a, i) => holdAnswer(a, `page banner answer ${i}`))
    : [];
  holdAnswerSupports(proposed, answers.length, 'page banner');
  const reasons = arr(o.reasons, 'page banner reasons').map((r) => bannerReason(r));
  if (proposed.outcome === 'unavailable' && reasons.length > 0) fail('page banner reasons without a proposal');
  if (proposed.outcome === 'generated')
    decisionsAgree(reasons, proposed.supports, 'page banner reasons', 'mode_decisions' in o);
  const basis = sourceMarkingBasis(o.basis);
  if (basis.scope.contribution_id !== binding.contribution_id || basis.scope.scope_id !== binding.scope_id)
    fail('page banner basis scope');
  if (!basisHoldsSource(basis, binding, proposed.outcome)) fail('page banner basis source');
  const picks =
    'mode_decisions' in o
      ? { mode_decisions: modeDecisions(o.mode_decisions, proposed.outcome, basis.policy.mode, 'page banner') }
      : {};
  const body = { binding, proposed, reasons, ...picks, basis, open_statements };
  const result: NativePageBannerView = v2
    ? { schema: 'knitli.native-page-banner.v2', ...body, answers }
    : { schema: 'knitli.native-page-banner.v1', ...body };
  freezeTree(result);
  acceptedPageBannerViews.add(result);
  return result;
}
/**
 * A banner's reasons must be exactly the decisions its portions carry: the host passes the v3 views of every portion
 * on the banner's page, or in the document for a document banner. Each portion must be parsed, from the banner's own
 * chain, source, revision, contribution and viewer, and named once. A reason no portion carries, a portion decision
 * the banner leaves out, or a reason whose kept or set-aside list differs from its portion's decision is refused.
 * For example, a banner that drops one of two portions' decisions, or drops one set-aside support from a decision,
 * no longer matches what the portions sent.
 */
export function bannerReasonsMatchPortions(
  banner: NativePageBannerView,
  portions: readonly NativeSourceMarkingViewV3[],
): void {
  const where = 'page banner portions';
  if (!isParsedNativePageBannerView(banner)) fail(`${where}: banner not parsed`);
  const b = banner.binding;
  const scopes = new Set<string>();
  const carried = new Map<string, number>();
  for (const portion of portions) {
    if (!isParsedNativeSourceMarkingViewV3(portion)) fail(`${where}: portion not parsed`);
    const p = portion.binding;
    if (
      p.chain_id !== b.chain_id ||
      p.source_id !== b.source_id ||
      p.revision_id !== b.revision_id ||
      p.contribution_id !== b.contribution_id ||
      p.viewer_id !== b.viewer_id
    )
      fail(`${where}: a portion from another source`);
    if (scopes.has(p.scope_id)) fail(`${where}: one portion named twice`);
    scopes.add(p.scope_id);
    for (const decision of portion.decisions) {
      const k = reasonKey(decision);
      carried.set(k, (carried.get(k) ?? 0) + 1);
    }
  }
  for (const reason of banner.reasons) {
    const k = reasonKey(reason);
    const left = carried.get(k) ?? 0;
    if (left === 0) fail(`${where}: a reason no portion carries`);
    carried.set(k, left - 1);
  }
  for (const left of carried.values()) if (left > 0) fail(`${where}: a portion decision the banner leaves out`);
}
/** What a question asks about: a foreign owner's code, or a control as the banner line writes it. */
export type NativeHeldItem = { kind: 'owner' | 'control'; value: string };
/**
 * One answer the person gave to a question in `knitli.native-marking-findings.v1`. `holds` says the portion at
 * `scope_id` holds the item; `drops` says no portion under the banner at `scope_id` holds it. The host sends
 * answers back to the engine with the next findings and page banner request; answering either side of a paired
 * question settles both.
 */
export type NativeHoldAnswer = { item: NativeHeldItem; answer: 'holds' | 'drops'; scope_id: string };
/**
 * An answer as the host sends it. `start` is where the finding that asked starts, so the answer still goes to that
 * marking when text said not to be a marking renumbers the scopes after it. The engine lists the answer without it.
 */
export type NativeSentAnswer<T> = T & { start: string };
/**
 * One answer the person gave to a `us_information_question` row: whether the portion at `scope_id` holds
 * unilaterally produced U.S. information. Build it with `usInformationAnswerFor`.
 */
export type NativeUsInformationAnswer = { scope_id: string; answer: NativeUsInformation };
const US_INFORMATION = ['present', 'absent'] as const;
/** UTF-8 byte offsets into the bound source text, as decimal strings. */
export type NativeFindingSpan = { start: string; end: string };
/**
 * A place an authority block finding points at. The engine checks an authority block against its whole document, so
 * the place may be in another part of it: a separately submitted contribution of the same source and revision. Then
 * `contribution_id` names that part, and `start` and `end` are offsets into that part's text, never into the bound
 * source text. Without `contribution_id` the place is in the bound source text.
 */
export type NativeDocumentPlace = NativeFindingSpan & { contribution_id?: string };
const MARKING_FINDING_TEMPLATES = [
  'below_page',
  'above_portions',
  'above_page_below_file',
  'top_and_bottom_differ',
  'in_middle_of_page',
  'no_portions',
  'no_banner',
  'releases_wider_than_page',
  'displays_wider_than_page',
  'missing_noforn',
  'relido_wider_than_page',
  'releases_narrower_than_page',
  'displays_narrower_than_page',
  'leaves_out_relido',
  'missing_owner',
  'missing_fgi',
  'names_concealed_owners',
  'names_extra_owners',
  'portion_may_hold_owners',
  'portion_holds_owners',
  'drops_extra_owners',
  'nato_control_not_on_page',
  'missing_nato_control',
  'controls_not_on_page',
  'portion_may_hold_controls',
  'portion_holds_controls',
  'drops_extra_controls',
  'missing_controls',
  'controls_kept_out_of_banner',
  'no_banner_at_edge',
  'fgi_banner_over_joint_page',
  'foreign_banner_over_us_page',
  'joint_banner_over_foreign_page',
  'release_not_compared',
  'missing_opening_parenthesis',
  'joint_owner_without_release',
  'implied_unclassified',
  'unread',
  'not_treated_as_marking',
  'not_nato_control',
  'retired_marking',
  'repeated_token',
  'us_information_question',
  'missing_portion_mark',
  'country_name',
  'house_list_name',
  'likely_recipient',
  'likely_owner',
  'unusual_release',
  'level_below_control',
  'level_unread',
  'damaged_marking',
  'above_system_maximum',
  'sci_not_supported',
  'outside_system_limits',
  'relido_conflict',
  'portion_level_form',
  'control_form',
  'out_of_order',
  'leading_slashes_missing',
  'release_list_without_usa',
  'required_control_missing',
  'sci_compartment_missing',
  'nato_owner_missing',
  'wrong_separator',
  'list_separator',
  'control_in_release_list',
  'release_conflict',
  'release_lists_differ',
  'release_list_missing',
  'usa_as_foreign_owner',
  'owner_beside_fgi',
  'joint_without_usa',
  'joint_without_co_owner',
  'unknown_control',
  'unlisted_compartment',
  'waived_without_program',
  'programs_not_named',
  'control_set_aside',
  'unclassified_only_control',
  'country_in_both_lists',
  'us_control_on_foreign',
  'relido_on_foreign',
  'declassify_on_shorter',
  'source_list_needed',
  'declassify_on_repeated',
  'declassify_on_not_applicable',
  'declassify_on_unread',
  'declassify_on_blank',
  'declassify_on_missing',
  'declassify_on_retired',
  'authority_line_unread',
  'authority_line_apart',
  'authority_label_informal',
  'reason_unrecognized',
  'reason_beside_derived_from',
] as const;
const AUTHORITY_TEMPLATES: readonly NativeMarkingFindingTemplate[] = [
  'declassify_on_shorter',
  'source_list_needed',
  'declassify_on_repeated',
  'declassify_on_not_applicable',
  'declassify_on_unread',
  'declassify_on_blank',
  'declassify_on_missing',
  'declassify_on_retired',
  'authority_line_unread',
  'authority_line_apart',
  'authority_label_informal',
  'reason_unrecognized',
  'reason_beside_derived_from',
];
const FIRST_PORTION_TEMPLATE = MARKING_FINDING_TEMPLATES.indexOf('missing_opening_parenthesis');
const findingLane = (template: NativeMarkingFindingTemplate): NativeMarkingFinding['lane'] =>
  AUTHORITY_TEMPLATES.includes(template)
    ? 'authority'
    : MARKING_FINDING_TEMPLATES.indexOf(template) < FIRST_PORTION_TEMPLATE
      ? 'banner'
      : 'portion';
export type NativeMarkingFindingTemplate = (typeof MARKING_FINDING_TEMPLATES)[number];
const ASKING_TEMPLATES: Readonly<Partial<Record<NativeMarkingFindingTemplate, NativeFindingAsk['answer']>>> = {
  names_extra_owners: 'drops',
  portion_may_hold_owners: 'holds',
  controls_not_on_page: 'drops',
  portion_may_hold_controls: 'holds',
  us_information_question: 'present_or_absent',
};
/** The facts a finding rests on, by name: spans, levels, codes, flags. The template says which names appear. */
export type NativeFindingFact =
  | string
  | boolean
  | null
  | readonly NativeFindingFact[]
  | { readonly [name: string]: NativeFindingFact };
/**
 * A question a finding asks the person: does the portion hold these items (`holds`), or does no portion under this
 * banner hold them (`drops`)? `scope_id` is the scope the answer names; it is the finding's own scope. The U.S.
 * information question names no items and takes `present` or `absent` (`present_or_absent`); answer it with
 * `usInformationAnswerFor`.
 */
export type NativeFindingAsk =
  | { items: NativeHeldItem[]; answer: NativeHoldAnswer['answer']; scope_id: string }
  | { items: []; answer: 'present_or_absent'; scope_id: string };
/** Where the manual states a finding's rule: `H.8`, page 145, and the manual's words, verbatim. */
export type NativeFindingCitation = { source: 'capco_2016'; section: string; page: number; short: string };
/**
 * One banner, portion or authority block finding. `says.text` is the sentence `marque check` prints, without line
 * numbers and without quoting the source: the host quotes the marking at `anchor.span`. The rung is the kit's to
 * derive from `attention`, which is null for a finding that needs no attention row. An authority block row
 * (`declassify_on_shorter`, `source_list_needed`) sits on the document's first authority block; its `facts` are
 * `NativeAuthorityFacts`.
 */
export type NativeMarkingFinding = {
  lane: 'banner' | 'portion' | 'authority';
  template: NativeMarkingFindingTemplate;
  /** `critical`: the marking is above the highest level the system is set up for. It says nothing about the rung. */
  severity: 'critical' | 'error' | 'warning' | 'info';
  attention: {
    outcome: 'available' | 'choices' | 'needs_fact' | 'withheld' | 'generated' | 'covered_by';
    needs_person: 'none' | 'optional' | 'required';
    blocks: 'never' | 'finalize' | 'now';
  } | null;
  anchor: { scope_id: string | null; span: NativeFindingSpan };
  says: { text: string };
  /**
   * The passage of the CAPCO manual the finding rests on, in the manual's own words. Null when no passage states the
   * rule; an engine from before citations leaves it out.
   */
  citation?: NativeFindingCitation | null;
  /** For a banner classification finding, the level the banner line should say. */
  proposed_level: string | null;
  facts: { readonly [name: string]: NativeFindingFact };
  asks: NativeFindingAsk | null;
};
/**
 * How a source list line's Declassify On is written: `written` at `declassify_on`, an `event` (the span is not
 * sent and the host never quotes it: its words are content), or `unwritten` when the source's block has none.
 */
export type NativeListedInstruction = 'written' | 'event' | 'unwritten';
/** One source of a generated source list: where its Derived From is written, and its own Declassify On. */
export type NativeSourceListLine = {
  derived_from: NativeDocumentPlace;
  declassify_on: NativeDocumentPlace | null;
  declassify_on_kind: NativeListedInstruction;
};
/**
 * The facts of an authority block row. `declassify_on_shorter`: the first block's Declassify On at `written` gives
 * less protection than the value at `longest`, which it should carry; `written_is_event` says the written value
 * carries an event, which the host must not quote. `human_source` is where a `50X1-HUM` value is written when a longer
 * value replaces it, or null: it stays in the source list, because it protects a human source. An engine from before
 * that check leaves it out. `source_list_needed`: the first block names one source but the
 * document draws on every source in `sources`, in order; the host shows the list, quoting each span, and does not
 * ask the author to write `Multiple Sources`.
 */
export type NativeAuthorityFacts =
  | ({
      written: NativeFindingSpan;
      written_is_event: boolean;
      longest: NativeDocumentPlace;
      human_source?: NativeDocumentPlace | null;
    } & Partial<NativeCurrentDeclassifyOn>)
  | { sources: NativeSourceListLine[] }
  | NativeRepeatedDeclassifyOnFacts
  | NativeNotApplicableFacts
  | NativeUnreadDeclassifyOnFacts
  | NativeBlankDeclassifyOnFacts
  | NativeMissingDeclassifyOnFacts
  | NativeRetiredDeclassifyOnFacts
  | NativeUnreadAuthorityLineFacts
  | NativeAuthorityLineApartFacts
  | NativeInformalLabelFacts
  | NativeReasonBesideDerivedFromFacts;
/**
 * The facts of a `declassify_on_unread` row: the engine could not read the Declassify On value at `written`, so it
 * did not check it. `reason` says why: `blank`, the line holds nothing; `not_a_date`, it holds eight digits that are
 * not a calendar date; `undated_code`, it holds a code such as OADR and the engine found no date to count from; or
 * `unrecognized`, it holds something else, which can be an event. The host never quotes the value: its words are
 * content.
 */
export type NativeUnreadDeclassifyOnFacts = {
  written: NativeFindingSpan;
  reason: 'blank' | 'not_a_date' | 'undated_code' | 'unrecognized';
};
/**
 * The facts of a `declassify_on_blank` row: the first block's Declassify On holds nothing at `written`, and the engine
 * read the whole source list, so it can say what belongs there: the value at `longest`. When the engine can't say, the
 * row is `declassify_on_unread` with the reason `blank`.
 */
export type NativeBlankDeclassifyOnFacts = {
  written: NativeFindingSpan;
  longest: NativeDocumentPlace;
} & Partial<NativeCurrentDeclassifyOn>;
/**
 * The value that takes the place of an old one on a Declassify On line. `write` is that value, exactly: `20490101`,
 * `25X1, 20740101` or `50X1-HUM`. `counted` is there when the engine worked out the date in it, and says how.
 *
 * Where a row has `write`, `longest` is the place of the old value, and the value for the line is `write`, not the words
 * at `longest`. A row with no `write` takes the words at `longest`. The host must not offer or apply `write` when
 * `counted.standing` is `passed`, or when the check was asked to keep old markings.
 */
export type NativeCurrentDeclassifyOn = {
  write: string;
  counted?: NativeCountedDate;
};
/**
 * A date the engine worked out: 25 years after `since` for an old code such as OADR, MR or X1, and 50 years after it
 * for `25X1` to `25X9` with no date. `date` and `since` are `YYYYMMDD`.
 * `from` says what `since` is: the date of the source, of the document, or the day of the check (`today`). `standing`
 * says whether `date` lies `ahead` or has `passed`, or that the engine can't tell or has another value to check first
 * (`unknown`). The document's own date can show that `date` has passed. The information is not
 * declassified because the date has passed: the person asks the originating agency which value to use.
 */
export type NativeCountedDate = {
  date: string;
  from: 'source_date' | 'document_date' | 'today';
  since: string;
  standing: 'ahead' | 'passed' | 'unknown';
};
/**
 * The facts of a `declassify_on_missing` row: the document's first authority block, at `block`, has no Declassify On
 * line, and the engine read the whole source list, so it can say what belongs there: the value at `longest`.
 */
export type NativeMissingDeclassifyOnFacts = {
  block: NativeFindingSpan;
  longest: NativeDocumentPlace;
} & Partial<NativeCurrentDeclassifyOn>;
/**
 * The facts of a `declassify_on_retired` row: the first block's Declassify On holds an old value at `written`, and
 * `write` is the value that takes its place. `archival` says the check was asked to keep old markings, so the engine
 * suggests no change and the host must not offer `write`.
 */
export type NativeRetiredDeclassifyOnFacts = {
  written: NativeFindingSpan;
  archival: boolean;
} & NativeCurrentDeclassifyOn;
/**
 * The facts of an `authority_line_unread` row: the engine could not read the `lines` of an authority block as any of
 * its fields, and the block lacks the lines in `missing`. The row sits on the first of `lines`. The host never quotes
 * them: their words are content.
 */
export type NativeUnreadAuthorityLineFacts = {
  lines: NativeFindingSpan[];
  missing: ('classified_by' | 'derived_from_or_reason' | 'declassify_on')[];
};
const AUTHORITY_LINE_NAMES = ['classified_by', 'derived_from', 'reason', 'declassify_on', 'agency'] as const;
/** A line of the classification authority block, by name. */
export type NativeAuthorityLineName = (typeof AUTHORITY_LINE_NAMES)[number];
/**
 * The facts of an `authority_line_apart` row: the authority block line at `written` stands apart from the block, so
 * the engine did not use it. `line` names it. `shares_a_line` says it stands beside another field on one line of
 * text, rather than away from the block. `block_has_one` says the block has a line of that name, so this one may
 * belong to a source.
 */
export type NativeAuthorityLineApartFacts = {
  written: NativeFindingSpan;
  line: NativeAuthorityLineName;
  shares_a_line: boolean;
  block_has_one: boolean;
};
const AUTHORITY_LABELS = [
  'Classified By',
  'Classification Reason',
  'Derived From',
  'Derived By',
  'Declassify On',
  'Agency and Office of Origin',
] as const;
/**
 * The facts of an `authority_label_informal` row: the label at `written` is a short name, such as `DECL ON`. `write`
 * lists the full names it can stand for. With one name the marking is certain; with two, a person says which.
 */
export type NativeInformalLabelFacts = { written: NativeFindingSpan; write: (typeof AUTHORITY_LABELS)[number][] };
/** The facts of a `reason_beside_derived_from` row: one block has a Reason and a Derived From, and it keeps one. */
export type NativeReasonBesideDerivedFromFacts = { reason: NativeFindingSpan; derived_from: NativeFindingSpan };
/**
 * The facts of a `declassify_on_not_applicable` row: the first block's Declassify On at `written` must be the `N/A to
 * … portions` sentence, because the document draws on RD, FRD, TFNI or NATO information, which has no
 * declassification date. The sentence names every kind in `holds`, and ends with `See source list for NSI portions.`
 * only when the document also draws on other classified information.
 * `written_kind` says what the line holds now: `value`, a date or exemption; `event`, which the host must not quote;
 * `not_applicable`, an N/A sentence that names the wrong portions; or `unread`, a value the engine could not read,
 * which the host must not quote either. `holds` names each kind of information once,
 * with the first place that shows it: a portion mark, or an N/A value in another authority block. `must_say` is the
 * sentence to write. It is null when the engine could not read every portion mark and every Declassify On value, so a
 * person checks the rest.
 */
export type NativeNotApplicableFacts = {
  written: NativeFindingSpan;
  written_kind: 'value' | 'event' | 'not_applicable' | 'unread';
  holds: { portions: 'RD' | 'FRD' | 'TFNI' | 'NATO'; at: NativeDocumentPlace }[];
  must_say: string | null;
};
/**
 * The facts of a `declassify_on_repeated` row: one authority block carries a second Declassify On line at `repeat`
 * after the one at `first`. `same_value` says both hold the same value, so the repeat only has to go. When they
 * differ, `longest` is where the value with the longest protection among the document's sources is written, when
 * the engine could settle it; the block keeps that one. `first_kind` and `repeat_kind` say what each line holds:
 * `written`, a value the host may quote; `event`, an event, which the host must not quote; or `unread`, a value the
 * engine could not read, which the host must not quote either. A block with an unread line never has the same value
 * or a value to keep: the person checks the source.
 */
/** What one Declassify On line of a `declassify_on_repeated` row holds. */
export type NativeInstructionLine = 'written' | 'event' | 'unread';
export type NativeRepeatedDeclassifyOnFacts = {
  first: NativeFindingSpan;
  repeat: NativeFindingSpan;
  first_kind: NativeInstructionLine;
  repeat_kind: NativeInstructionLine;
  same_value: boolean;
  longest: NativeDocumentPlace | null;
} & Partial<NativeCurrentDeclassifyOn>;
const DEPLOYMENT_MODES = ['sentry'] as const;
/** `sentry`: nobody is there to answer, so the engine takes the most protective reading and records it. */
export type NativeDeploymentMode = (typeof DEPLOYMENT_MODES)[number];

const BANNER_BASES = ['page', 'document'] as const;
/** The banner style a host asked for: each page's banner covers its own page, or every page carries the document's. */
export type NativeBannerBasis = (typeof BANNER_BASES)[number];
/** The settings the host asked for that change an answer. Each is absent when the host asked for none. */
export type NativeAskedPolicy = { mode?: NativeDeploymentMode; banner_basis?: NativeBannerBasis };
export type NativeMarkingFindingsBinding = Omit<NativeSourceMarkingBinding, 'scope_id'>;
/**
 * The banner, portion and authority block findings of one bound source, in source order. A lane is `partial` when
 * the engine stopped or did not read the source in full, so a missing finding there is not a passed check.
 * `lanes.authority` is absent from an engine that does not check the authority block.
 */
export type NativeMarkingFindingsView = {
  schema: 'knitli.native-marking-findings.v1';
  binding: NativeMarkingFindingsBinding;
  lanes: {
    banner: 'complete' | 'partial';
    portion: 'complete' | 'partial';
    authority?: 'complete' | 'partial';
  };
  answers: NativeHoldAnswer[];
  /**
   * The U.S. information answers the engine took, in order. Absent when the host sent none, and never empty. An
   * answered scope's `us_information_question` row leaves `items`.
   */
  us_information?: NativeUsInformationAnswer[];
  /** The deployment mode the findings were made for. Absent when the host asked for none. */
  mode?: NativeDeploymentMode;
  /** How many findings the host's settings turned off, which `items` leaves out. Absent when none, and never 0. */
  turned_off?: number;
  items: NativeMarkingFinding[];
  /**
   * The processing limits the engine reached, when it reached any. Absent otherwise, and never empty. A lane a
   * limit cut short also says `partial`.
   */
  limits?: NativeLimitFinding[];
};
const LIMIT_REACHES = [
  'here',
  'before_end',
  'authority_block',
  'banner_comparison',
  'text_blocks',
  'text_blocks_also',
  'listing',
  'banner_listing',
] as const;
/**
 * A processing limit the engine reached. `reach` says where: `here` at `span`, `before_end` of the file,
 * `authority_block` while checking for one (`banner_lines_not_compared` says whether banner lines were compared),
 * `banner_comparison`, `text_blocks` or `text_blocks_also` (text with no portion marking not looked for), and
 * `listing` or `banner_listing` while listing problems, at `span` when it names a place. `says.text` is the
 * sentence `marque check` prints, without line numbers.
 */
export type NativeLimitFinding = {
  reach: (typeof LIMIT_REACHES)[number];
  severity: 'error';
  span: NativeFindingSpan | null;
  banner_lines_not_compared: boolean | null;
  says: { text: string };
};
function limitFinding(x: unknown, where: string): NativeLimitFinding {
  const o = keys(x, ['reach', 'severity', 'span', 'banner_lines_not_compared', 'says'], where);
  const reach = oneOf(o.reach, LIMIT_REACHES, `${where}.reach`);
  const compared = o.banner_lines_not_compared;
  if (
    (reach === 'authority_block') !== (typeof compared === 'boolean') ||
    (compared !== null && typeof compared !== 'boolean')
  )
    fail(`${where}.banner_lines_not_compared`);
  const span = o.span === null ? null : findingSpan(o.span, `${where}.span`);
  if (span && !['here', 'listing', 'banner_listing'].includes(reach)) fail(`${where}.span`);
  if (reach === 'here' && !span) fail(`${where}.span`);
  const says = keys(o.says, ['text'], `${where}.says`);
  const text = str(says.text, `${where}.says.text`);
  if (!text.trim()) fail(`${where}.says.text`);
  return {
    reach,
    severity: oneOf(o.severity, ['error'] as const, `${where}.severity`),
    span,
    banner_lines_not_compared: compared as boolean | null,
    says: { text },
  };
}

const turnedOff = (x: unknown): number =>
  typeof x === 'number' && Number.isSafeInteger(x) && x > 0 ? x : fail('marking findings turned_off');

function heldItem(x: unknown, where: string): NativeHeldItem {
  const o = keys(x, ['kind', 'value'], where);
  const value = str(o.value, `${where}.value`);
  if (!value.trim()) fail(`${where}.value`);
  return { kind: oneOf(o.kind, ['owner', 'control'] as const, `${where}.kind`), value };
}
function holdAnswer(x: unknown, where: string): NativeHoldAnswer {
  const o = keys(x, ['item', 'answer', 'scope_id'], where);
  return {
    item: heldItem(o.item, `${where}.item`),
    answer: oneOf(o.answer, ['holds', 'drops'] as const, `${where}.answer`),
    scope_id: safeDecimal(o.scope_id, `${where}.scope_id`),
  };
}
function holdAnswerSupports(proposed: NativeSourceMarkingProposal, answers: number, where: string): void {
  if (proposed.outcome !== 'generated') return;
  for (const support of proposed.supports)
    if (support.kind === 'hold_answer' && BigInt(support.index) >= BigInt(answers))
      fail(`${where}: a hold_answer support names no answer`);
}
function findingSpan(x: unknown, where: string): NativeFindingSpan {
  const o = keys(x, ['start', 'end'], where);
  const start = safeDecimal(o.start, `${where}.start`);
  const end = safeDecimal(o.end, `${where}.end`);
  if (BigInt(start) > BigInt(end)) fail(`${where} order`);
  return { start, end };
}
function documentPlace(x: unknown, where: string, bound: string): NativeDocumentPlace {
  if (!Object.hasOwn(object(x, where), 'contribution_id')) return findingSpan(x, where);
  const { contribution_id: part, ...span } = keys(x, ['contribution_id', 'start', 'end'], where);
  const contribution = str(part, `${where}.contribution_id`);
  if (contribution.trim() === '') fail(`${where}.contribution_id`);
  if (contribution === bound) fail(`${where}.contribution_id names the bound part`);
  return { contribution_id: contribution, ...findingSpan(span, where) };
}
function findingFact(x: unknown, where: string, depth = 0): NativeFindingFact {
  if (depth > 4) fail(`${where} depth`);
  if (x === null || typeof x === 'boolean') return x;
  if (typeof x === 'string') return str(x, where);
  if (Array.isArray(x)) return x.map((item, i) => findingFact(item, `${where}[${i}]`, depth + 1));
  const o = object(x, where);
  const out: Record<string, NativeFindingFact> = {};
  for (const name of Object.keys(o)) out[name] = findingFact(o[name], `${where}.${name}`, depth + 1);
  return out;
}
const NOT_APPLICABLE_KINDS = ['RD', 'FRD', 'TFNI', 'NATO'] as const;
/** The sentences that name exactly the kinds in `holds`: alone, and with the pointer to the source list. */
function notApplicableSentences(holds: readonly (typeof NOT_APPLICABLE_KINDS)[number][]): string[] {
  const names = NOT_APPLICABLE_KINDS.filter((kind) => holds.includes(kind));
  const last = names.at(-1);
  const joined = names.length < 3 ? names.join(' and ') : `${names.slice(0, -1).join(', ')}, and ${last}`;
  const alone = `N/A to ${joined} portions.`;
  return [alone, `${alone} See source list for NSI portions.`];
}
function compactDate(x: unknown, where: string): string {
  const date = str(x, where);
  const [, year, month, day] = /^(\d{4})(\d{2})(\d{2})$/.exec(date) ?? fail(where);
  const read = new Date(`${year}-${month}-${day}T00:00:00Z`);
  if (Number.isNaN(read.getTime()) || read.getUTCDate() !== Number(day)) fail(where);
  return date;
}
/** The day `years` after `date`. 29 February becomes 1 March when that year has no such day. */
function yearsLater(date: string, years: number): string {
  const day = new Date(`${date.slice(0, 4)}-${date.slice(4, 6)}-${date.slice(6)}T00:00:00Z`);
  day.setUTCFullYear(day.getUTCFullYear() + years);
  return day.toISOString().slice(0, 10).replaceAll('-', '');
}
function countedDate(x: unknown, years: 25 | 50, where: string): string {
  const o = keys(x, ['date', 'from', 'since', 'standing'], where);
  const date = compactDate(o.date, `${where}.date`);
  if (yearsLater(compactDate(o.since, `${where}.since`), years) !== date) fail(`${where}.since`);
  const from = oneOf(o.from, ['source_date', 'document_date', 'today'] as const, `${where}.from`);
  const standing = oneOf(o.standing, ['ahead', 'passed', 'unknown'] as const, `${where}.standing`);
  if (from === 'today' && standing === 'passed') fail(`${where}.standing`);
  return date;
}
/** `names`, with `write` and `counted` when the row has them. The engine sends them only in place of an old value. */
function withCurrentValue(names: string[], x: unknown, where: string): string[] {
  const row = object(x, where);
  const counts = Object.hasOwn(row, 'counted');
  if (!Object.hasOwn(row, 'write')) {
    if (counts) fail(`${where}.counted`);
    return names;
  }
  const write = str(row.write, `${where}.write`);
  if (!counts) {
    if (write !== '50X1-HUM') fail(`${where}.write`);
    return [...names, 'write'];
  }
  const written = write.replace(/^25X[1-9], /, '');
  if (!/^\d{8}$/.test(written)) fail(`${where}.write`);
  const date = countedDate(row.counted, written === write ? 25 : 50, `${where}.counted`);
  if (written !== date) fail(`${where}.write`);
  return [...names, 'write', 'counted'];
}
function authorityFacts(template: NativeMarkingFindingTemplate, x: unknown, where: string, bound: string): void {
  if (template === 'declassify_on_repeated') {
    const names = ['first', 'repeat', 'first_kind', 'repeat_kind', 'same_value', 'longest'];
    const o = keys(x, withCurrentValue(names, x, where), where);
    if (o.write !== undefined && o.longest === null) fail(`${where}.write`);
    const first = findingSpan(o.first, `${where}.first`);
    const repeat = findingSpan(o.repeat, `${where}.repeat`);
    if (BigInt(first.end) > BigInt(repeat.start)) fail(`${where}.repeat`);
    const lines = ['written', 'event', 'unread'] as const;
    const kinds = [
      oneOf(o.first_kind, lines, `${where}.first_kind`),
      oneOf(o.repeat_kind, lines, `${where}.repeat_kind`),
    ];
    if (typeof o.same_value !== 'boolean') fail(`${where}.same_value`);
    if (kinds.includes('unread') && (o.same_value === true || o.longest !== null)) fail(`${where}.same_value`);
    if (o.longest !== null) {
      if (o.same_value === true) fail(`${where}.longest`);
      documentPlace(o.longest, `${where}.longest`, bound);
    }
    return;
  }
  if (template === 'declassify_on_unread') {
    const o = keys(x, ['written', 'reason'], where);
    const written = findingSpan(o.written, `${where}.written`);
    const reason = oneOf(o.reason, ['blank', 'not_a_date', 'undated_code', 'unrecognized'] as const, `${where}.reason`);
    if ((written.start === written.end) !== (reason === 'blank')) fail(`${where}.reason`);
    return;
  }
  if (template === 'authority_line_unread') {
    const o = keys(x, ['lines', 'missing'], where);
    const lines = arr(o.lines, `${where}.lines`).map((line, i) => findingSpan(line, `${where}.lines[${i}]`));
    if (lines.length === 0) fail(`${where}.lines`);
    if (lines.some((line, i) => i > 0 && BigInt(lines[i - 1]!.end) > BigInt(line.start))) fail(`${where}.lines`);
    const missing = arr(o.missing, `${where}.missing`).map((line, i) =>
      oneOf(line, ['classified_by', 'derived_from_or_reason', 'declassify_on'] as const, `${where}.missing[${i}]`),
    );
    if (missing.length === 0 || new Set(missing).size !== missing.length) fail(`${where}.missing`);
    return;
  }
  if (template === 'authority_line_apart') {
    const o = keys(x, ['written', 'line', 'shares_a_line', 'block_has_one'], where);
    findingSpan(o.written, `${where}.written`);
    oneOf(o.line, AUTHORITY_LINE_NAMES, `${where}.line`);
    if (typeof o.shares_a_line !== 'boolean') fail(`${where}.shares_a_line`);
    if (typeof o.block_has_one !== 'boolean') fail(`${where}.block_has_one`);
    return;
  }
  if (template === 'authority_label_informal') {
    const o = keys(x, ['written', 'write'], where);
    findingSpan(o.written, `${where}.written`);
    const write = arr(o.write, `${where}.write`).map((name, i) =>
      oneOf(name, AUTHORITY_LABELS, `${where}.write[${i}]`),
    );
    if (write.length === 0 || new Set(write).size !== write.length) fail(`${where}.write`);
    return;
  }
  if (template === 'reason_unrecognized') {
    findingSpan(keys(x, ['written'], where).written, `${where}.written`);
    return;
  }
  if (template === 'reason_beside_derived_from') {
    const o = keys(x, ['reason', 'derived_from'], where);
    findingSpan(o.reason, `${where}.reason`);
    findingSpan(o.derived_from, `${where}.derived_from`);
    return;
  }
  if (template === 'declassify_on_not_applicable') {
    const o = keys(x, ['written', 'written_kind', 'holds', 'must_say'], where);
    findingSpan(o.written, `${where}.written`);
    oneOf(o.written_kind, ['value', 'event', 'not_applicable', 'unread'] as const, `${where}.written_kind`);
    const holds = arr(o.holds, `${where}.holds`).map((held, i) => {
      const at = `${where}.holds[${i}]`;
      const h = keys(held, ['portions', 'at'], at);
      documentPlace(h.at, `${at}.at`, bound);
      return oneOf(h.portions, NOT_APPLICABLE_KINDS, `${at}.portions`);
    });
    if (holds.length === 0 || new Set(holds).size !== holds.length) fail(`${where}.holds`);
    if (o.must_say !== null) oneOf(o.must_say, notApplicableSentences(holds), `${where}.must_say`);
    return;
  }
  if (template === 'declassify_on_blank') {
    const o = keys(x, withCurrentValue(['written', 'longest'], x, where), where);
    const at = findingSpan(o.written, `${where}.written`);
    if (at.start !== at.end) fail(`${where}.written`);
    documentPlace(o.longest, `${where}.longest`, bound);
    return;
  }
  if (template === 'declassify_on_missing') {
    const o = keys(x, withCurrentValue(['block', 'longest'], x, where), where);
    const block = findingSpan(o.block, `${where}.block`);
    if (block.start === block.end) fail(`${where}.block`);
    documentPlace(o.longest, `${where}.longest`, bound);
    return;
  }
  if (template === 'declassify_on_retired') {
    const o = keys(x, withCurrentValue(['written', 'archival'], x, where), where);
    if (o.write === undefined) fail(`${where}.write`);
    const written = findingSpan(o.written, `${where}.written`);
    if (written.start === written.end) fail(`${where}.written`);
    if (typeof o.archival !== 'boolean') fail(`${where}.archival`);
    return;
  }
  if (template === 'declassify_on_shorter') {
    const names = withCurrentValue(['written', 'written_is_event', 'longest'], x, where);
    if (Object.hasOwn(object(x, where), 'human_source')) names.push('human_source');
    const o = keys(x, names, where);
    if (o.human_source !== undefined && o.human_source !== null)
      documentPlace(o.human_source, `${where}.human_source`, bound);
    findingSpan(o.written, `${where}.written`);
    documentPlace(o.longest, `${where}.longest`, bound);
    if (typeof o.written_is_event !== 'boolean') fail(`${where}.written_is_event`);
    return;
  }
  const o = keys(x, ['sources'], where);
  const sources = arr(o.sources, `${where}.sources`);
  if (sources.length < 2) fail(`${where}.sources`);
  sources.forEach((line, i) => {
    const at = `${where}.sources[${i}]`;
    const l = keys(line, ['derived_from', 'declassify_on', 'declassify_on_kind'], at);
    documentPlace(l.derived_from, `${at}.derived_from`, bound);
    const kind = oneOf(l.declassify_on_kind, ['written', 'event', 'unwritten'] as const, `${at}.declassify_on_kind`);
    if ((kind === 'written') !== (l.declassify_on !== null)) fail(`${at}.declassify_on`);
    if (l.declassify_on !== null) documentPlace(l.declassify_on, `${at}.declassify_on`, bound);
  });
}
function findingCitation(x: unknown, where: string): NativeFindingCitation {
  const o = keys(x, ['source', 'section', 'page', 'short'], where);
  const section = str(o.section, `${where}.section`);
  if (!/^[A-H](\.[1-9]\d?)?$/.test(section)) fail(`${where}.section`);
  const { page } = o;
  if (typeof page !== 'number' || !Number.isSafeInteger(page) || page < 1) return fail(`${where}.page`);
  const short = str(o.short, `${where}.short`);
  if (!short.trim()) fail(`${where}.short`);
  return { source: oneOf(o.source, ['capco_2016'] as const, `${where}.source`), section, page, short };
}
/** A question about owners the page conceals can't name them, so it has no `asks`: the person edits the text instead. */
const ownersConcealed = (facts: unknown): boolean => {
  const { owners } = facts as { owners?: unknown };
  return Array.isArray(owners) && owners.length > 0 && owners.every((owner) => owner === '█');
};
function markingFinding(x: unknown, where: string, bound: string, mode?: NativeDeploymentMode): NativeMarkingFinding {
  const names = ['lane', 'template', 'severity', 'attention', 'anchor', 'says', 'proposed_level', 'facts', 'asks'];
  if (Object.hasOwn(object(x, where), 'citation')) names.push('citation');
  const o = keys(x, names, where);
  const template = oneOf(o.template, MARKING_FINDING_TEMPLATES, `${where}.template`);
  const lane = oneOf(o.lane, ['banner', 'portion', 'authority'] as const, `${where}.lane`);
  if (findingLane(template) !== lane) fail(`${where}.lane`);
  let attention: NativeMarkingFinding['attention'] = null;
  if (o.attention !== null) {
    const a = keys(o.attention, ['outcome', 'needs_person', 'blocks'], `${where}.attention`);
    attention = {
      outcome: oneOf(
        a.outcome,
        ['available', 'choices', 'needs_fact', 'withheld', 'generated', 'covered_by'] as const,
        `${where}.attention.outcome`,
      ),
      needs_person: oneOf(a.needs_person, ['none', 'optional', 'required'] as const, `${where}.attention.needs_person`),
      blocks: oneOf(a.blocks, ['never', 'finalize', 'now'] as const, `${where}.attention.blocks`),
    };
  }
  const anchor = keys(o.anchor, ['scope_id', 'span'], `${where}.anchor`);
  const scopeId = anchor.scope_id === null ? null : safeDecimal(anchor.scope_id, `${where}.anchor.scope_id`);
  const says = keys(o.says, ['text'], `${where}.says`);
  const text = str(says.text, `${where}.says.text`);
  if (!text.trim()) fail(`${where}.says.text`);
  const facts = findingFact(o.facts, `${where}.facts`);
  if (facts === null || typeof facts !== 'object' || Array.isArray(facts)) fail(`${where}.facts`);
  if (lane === 'authority') {
    authorityFacts(template, o.facts, `${where}.facts`, bound);
    const { counted } = facts as Partial<NativeCurrentDeclassifyOn>;
    if (counted?.standing === 'passed' && mode !== 'sentry' && attention?.needs_person !== 'required')
      fail(`${where}.attention: a passed date with nobody to ask`);
  }
  let asks: NativeFindingAsk | null = null;
  const expected = ASKING_TEMPLATES[template];
  if (o.asks !== null) {
    const q = keys(o.asks, ['items', 'answer', 'scope_id'], `${where}.asks`);
    const items = arr(q.items, `${where}.asks.items`).map((item, i) => heldItem(item, `${where}.asks.items[${i}]`));
    const answer = oneOf(q.answer, ['holds', 'drops', 'present_or_absent'] as const, `${where}.asks.answer`);
    const scope = safeDecimal(q.scope_id, `${where}.asks.scope_id`);
    if (answer === 'present_or_absent') {
      if (items.length !== 0) fail(`${where}.asks.items`);
      asks = { items: [], answer, scope_id: scope };
    } else {
      if (items.length === 0) fail(`${where}.asks.items`);
      asks = { items, answer, scope_id: scope };
    }
    if (asks.answer !== expected || asks.scope_id !== scopeId) fail(`${where}.asks`);
    const person = attention?.needs_person;
    // In Sentry mode the row keeps the question a person would have been asked, and nobody has to answer it.
    if (mode === 'sentry') {
      if (person !== 'none') fail(`${where}.asks a person in Sentry mode`);
    } else if (answer === 'present_or_absent' ? person !== 'optional' && person !== 'required' : person !== 'required')
      fail(`${where}.asks without a person`);
  } else if (expected && scopeId !== null) {
    if (!ownersConcealed(o.facts)) fail(`${where}: a question with no asks`);
    if (attention?.needs_person !== (mode === 'sentry' ? 'none' : 'required'))
      fail(`${where}: a question without a person`);
  }
  return {
    lane,
    template,
    severity: oneOf(o.severity, ['critical', 'error', 'warning', 'info'] as const, `${where}.severity`),
    attention,
    anchor: { scope_id: scopeId, span: findingSpan(anchor.span, `${where}.anchor.span`) },
    says: { text },
    ...(o.citation === undefined
      ? {}
      : { citation: o.citation === null ? null : findingCitation(o.citation, `${where}.citation`) }),
    proposed_level: nullableString(o.proposed_level, `${where}.proposed_level`),
    facts: facts as { readonly [name: string]: NativeFindingFact },
    asks,
  };
}
const acceptedFindingViews = new WeakSet<object>();
export function isParsedNativeMarkingFindingsView(value: unknown): value is NativeMarkingFindingsView {
  return value !== null && typeof value === 'object' && acceptedFindingViews.has(value);
}
/**
 * Parse the banner and portion findings of one source. The view refuses a question on a finding that asks none, a
 * question whose answer side or scope disagrees with its finding, rows out of source order, and a binding value
 * left empty.
 */
export function parseNativeMarkingFindingsJson(text: string, maxBytes: number): NativeMarkingFindingsView {
  const parsed = object(parseJson(text, maxBytes), 'marking findings envelope');
  const optional = ['us_information', 'mode', 'turned_off', 'limits'].filter((key) => Object.hasOwn(parsed, key));
  const o = keys(parsed, ['schema', 'binding', 'lanes', 'answers', 'items', ...optional], 'marking findings envelope');
  if (o.schema !== 'knitli.native-marking-findings.v1') fail('marking findings scope');
  const b = keys(
    o.binding,
    ['chain_id', 'source_id', 'revision_id', 'contribution_id', 'viewer_id'],
    'marking findings binding',
  );
  const { scope_id: _scope, ...binding } = sourceMarkingBinding({ ...b, scope_id: '0' });
  const laneNames = [
    'banner',
    'portion',
    ...(Object.hasOwn(object(o.lanes, 'marking findings lanes'), 'authority') ? ['authority'] : []),
  ];
  const lanes = keys(o.lanes, laneNames, 'marking findings lanes');
  const lane = (x: unknown, where: string) => oneOf(x, ['complete', 'partial'] as const, where);
  const answers = arr(o.answers, 'marking findings answers').map((a, i) =>
    holdAnswer(a, `marking findings answer ${i}`),
  );
  const usInformation = Object.hasOwn(o, 'us_information')
    ? filled(o.us_information, 'marking findings us_information').map((a, i) => {
        const where = `marking findings us_information ${i}`;
        const x = keys(a, ['scope_id', 'answer'], where);
        return {
          scope_id: safeDecimal(x.scope_id, `${where}.scope_id`),
          answer: oneOf(x.answer, US_INFORMATION, `${where}.answer`),
        };
      })
    : undefined;
  const mode = Object.hasOwn(o, 'mode') ? oneOf(o.mode, DEPLOYMENT_MODES, 'marking findings mode') : undefined;
  const items = arr(o.items, 'marking findings items').map((item, i) =>
    markingFinding(item, `marking finding ${i}`, binding.contribution_id, mode),
  );
  const limits = Object.hasOwn(o, 'limits')
    ? filled(o.limits, 'marking findings limits').map((l, i) => limitFinding(l, `marking findings limit ${i}`))
    : undefined;
  const answered = new Set(usInformation?.map((a) => a.scope_id));
  if (items.some((item) => item.template === 'us_information_question' && answered.has(item.anchor.scope_id ?? '')))
    fail('marking findings ask a U.S. information question already answered');
  items.reduce((before, item) => {
    const start = BigInt(item.anchor.span.start);
    if (start < before) fail('marking findings out of source order');
    return start;
  }, 0n);
  const result: NativeMarkingFindingsView = {
    schema: 'knitli.native-marking-findings.v1',
    binding,
    lanes: {
      banner: lane(lanes.banner, 'lanes.banner'),
      portion: lane(lanes.portion, 'lanes.portion'),
      ...(Object.hasOwn(lanes, 'authority') ? { authority: lane(lanes.authority, 'lanes.authority') } : {}),
    },
    answers,
    ...(usInformation ? { us_information: usInformation } : {}),
    ...(mode ? { mode } : {}),
    ...(Object.hasOwn(o, 'turned_off') ? { turned_off: turnedOff(o.turned_off) } : {}),
    items,
    ...(limits ? { limits } : {}),
  };
  if (limits && Object.values(result.lanes).every((state) => state === 'complete'))
    fail('marking findings reached a limit with every lane complete');
  if (!result.lanes.authority && items.some((item) => item.lane === 'authority'))
    fail('marking findings carry an authority block row with no authority lane');
  freezeTree(result);
  acceptedFindingViews.add(result);
  return result;
}
/** One line of a generated source list, quoted from the source text the host holds. */
export type SourceListEntry = {
  /** The source's Derived From value as written, with runs of white space folded to one space. */
  source: string;
  /** Its own Declassify On as written, or null for an event (never quoted) or a block with none. */
  declassify_on: string | null;
  declassify_on_kind: NativeListedInstruction;
};
const sourceBytes = new TextEncoder();
const sourceText = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
function quotedSpan(bytes: Uint8Array, span: NativeFindingSpan, where: string): string {
  const start = Number(span.start);
  const end = Number(span.end);
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || end > bytes.length) fail(`${where} outside text`);
  let value: string;
  try {
    value = sourceText.decode(bytes.subarray(start, end));
  } catch {
    return fail(`${where} splits a character`);
  }
  const folded = value.split(/\s+/u).filter(Boolean).join(' ');
  if (!folded) fail(`${where} empty`);
  return folded;
}
/**
 * The source list a `source_list_needed` row generated, quoted from `text`, the source the host bound the findings
 * to. Spans are UTF-8 byte offsets into that text. A source named in another part of the document is quoted from
 * `otherParts`, that part's text by its `contribution_id`. An event is never quoted: its words are content, so its
 * line carries `declassify_on: null` with `declassify_on_kind: 'event'`. Throws on another template, on a place in a
 * part `otherParts` does not hold, or on a span that falls outside its text or inside a character.
 */
export function sourceListFor(
  finding: NativeMarkingFinding,
  text: string,
  otherParts: ReadonlyMap<string, string> = new Map(),
): SourceListEntry[] {
  if (finding.template !== 'source_list_needed') fail('source list: not a source_list_needed row');
  const bound = sourceBytes.encode(text);
  const parts = new Map<string, Uint8Array>();
  const quoted = (place: NativeDocumentPlace, where: string): string => {
    const id = place.contribution_id;
    if (id === undefined) return quotedSpan(bound, place, where);
    const part = otherParts.get(id);
    if (part === undefined) return fail(`${where} is in another part of the document, whose text was not given`);
    const bytes = parts.get(id) ?? sourceBytes.encode(part);
    parts.set(id, bytes);
    return quotedSpan(bytes, place, where);
  };
  const { sources } = finding.facts as unknown as { sources: NativeSourceListLine[] };
  return sources.map((line, i) => ({
    source: quoted(line.derived_from, `source list[${i}].derived_from`),
    declassify_on:
      line.declassify_on_kind === 'written' && line.declassify_on
        ? quoted(line.declassify_on, `source list[${i}].declassify_on`)
        : null,
    declassify_on_kind: line.declassify_on_kind,
  }));
}
/**
 * The source list as plain text to keep on or with the document, one numbered line per source with its own
 * Declassify On. An event or a missing value is described, never quoted.
 */
export function sourceListText(entries: readonly SourceListEntry[]): string {
  const lines = entries.map((entry, i) => {
    const declassify =
      entry.declassify_on_kind === 'written'
        ? `Declassify On: ${entry.declassify_on}`
        : entry.declassify_on_kind === 'event'
          ? 'Declassify On: an event, as written in its authority block'
          : 'no Declassify On in its authority block';
    return `${i + 1}. ${entry.source} (${declassify})`;
  });
  return ['Sources:', ...lines].join('\n');
}
/**
 * The answers that record the disposition a finding's question names in `asks.answer`, one per item, at the
 * row's own scope. Call it only when the person confirms that disposition, never as a plain yes to `says.text`.
 * On a portion row (`holds`), yes to "Does this portion hold ORCON information?" is `answersFor(row)`. On a
 * banner row (`drops`), the sentence asks "Does a portion on this page hold ORCON information?": `answersFor(row)`
 * records the person's no, that no portion holds it. A yes there names no portion, so ask it on the portion that
 * holds the item and send that row's answers instead.
 */
export function answersFor(finding: NativeMarkingFinding): NativeSentAnswer<NativeHoldAnswer>[] {
  const asks = finding.asks;
  if (!asks) return fail('marking finding asks nothing');
  if (asks.answer === 'present_or_absent') return fail('a U.S. information question: use usInformationAnswerFor');
  return asks.items.map((item) => ({
    item: { ...item },
    answer: asks.answer,
    scope_id: asks.scope_id,
    start: finding.anchor.span.start,
  }));
}
/**
 * The answer to a `us_information_question` row, at the row's own scope: `present` when the person says the
 * portion holds unilaterally produced U.S. information, `absent` when it does not. The host sends it back with the
 * next findings and source marking requests. Until it does, the engine takes the portion to hold U.S. information.
 */
export function usInformationAnswerFor(
  finding: NativeMarkingFinding,
  answer: NativeUsInformation,
): NativeSentAnswer<NativeUsInformationAnswer> {
  const asks = finding.asks;
  if (finding.template !== 'us_information_question' || asks?.answer !== 'present_or_absent')
    return fail('marking finding asks no U.S. information question');
  return {
    scope_id: asks.scope_id,
    answer: oneOf(answer, US_INFORMATION, 'us_information answer'),
    start: finding.anchor.span.start,
  };
}

/** One snapshot verdict: `ready`, `not_ready` or `incomplete` (the worst wins, in that order). */
export type NativeReadinessStatus = (typeof READINESS_STATUS)[number];
/** A lane of the document verdict the engine reduces on its own. */
export type NativeReadinessLane = 'authority_block' | 'marking_findings' | 'required_pieces';
/** An authority block line a classified document must carry: Classified By, Derived From or Reason, Declassify On. */
export type NativeAuthorityLine = 'classified_by' | 'derived_from_or_reason' | 'declassify_on';
/**
 * A required piece a classified document lacks (MD-0056): a page with no banner, at its first portion or, on a page
 * with none, over the whole page (UTF-8 byte offsets as decimal strings); or the authority block lines a document
 * leaves out or leaves blank.
 */
export type NativeMissingPiece =
  | { piece: 'page_banner'; contribution_id: string; start: string | null; end: string | null }
  | { piece: 'authority_block'; source_id: string; lines: NativeAuthorityLine[] }
  | { piece: 'notice'; source_id: string; notice: NativeNoticeKind };
const NOTICE_KINDS = [
  'restricted_data',
  'formerly_restricted_data',
  'cnwdi',
  'ssi',
  'les',
  'les_noforn',
  'imcon',
  'limdis',
  'rsen',
  'dea_sensitive',
  'display_only',
  'fisa',
  'rawfisa',
  'nato',
  'geocap',
  'sigma',
  'dod_ucni',
] as const;
export type NativeNoticeKind = (typeof NOTICE_KINDS)[number];
const NOTICE_REASONS = [
  'source_may_carry_it',
  'sent_to_another_agency',
  'derivative_use_not_authorized',
  'agency_chooses_warning',
  'some_categories_need_one',
  'ism_rules_ask_for_it',
] as const;
const NOTICE_PLACEMENTS = [
  'first_page',
  'first_page_set_apart',
  'top_of_document',
  'bottom_of_every_page',
  'on_the_document',
  'beside_information',
] as const;
const NOTICE_STATES = ['missing', 'reworded', 'present', 'unchecked', 'not_called_for'] as const;
const NOTICE_BLANKS = ['agency_name', 'contact_details'] as const;
const NOTICE_WORDINGS = ['exact', 'unfilled', 'reworded'] as const;
/** Where a notice, or the marking that needs it, sits: a contribution and its UTF-8 byte span, never text. */
export type NativeNoticePlace = { contribution_id: string; start: string | null; end: string | null };
/** One official text. Its parts join with one space; a blank is a gap a person fills in. */
export type NativeNoticeText = {
  text: string;
  portion_mark: string | null;
  parts: ({ words: string } | { blank: (typeof NOTICE_BLANKS)[number] })[];
};
/**
 * A warning or notice the document's markings bring with them. `required` holds finalization while it is
 * missing; `offered` never does, and `reason` says what Marque can't see; `not_called_for` never does either: the
 * document carries the notice, and no marking in it calls for one. `texts` are the texts that satisfy it, the
 * recommended one first, and empty where the manual asks for a statement and does not print it. A `reworded` place ends where Marque recognized the statement, not where it ends.
 */
export type NativeNotice = {
  source_id: string;
  notice: NativeNoticeKind;
  need: 'required' | 'offered' | 'not_called_for';
  reason: (typeof NOTICE_REASONS)[number] | null;
  placement: (typeof NOTICE_PLACEMENTS)[number];
  state: (typeof NOTICE_STATES)[number];
  citation: string;
  texts: NativeNoticeText[];
  causes: NativeNoticePlace[];
  missing_from: NativeNoticePlace[];
  found: (NativeNoticePlace & { wording: (typeof NOTICE_WORDINGS)[number]; text: string | null })[];
};
/**
 * The basis a document verdict was computed on: the sources read, the selection, the ICD 710 setting, the
 * production-date declarations and the answers the engine took. It holds identifiers and answers, never source text.
 */
export type NativeDocumentReadinessBasis = {
  source_revisions: { source_id: string; revision_id: string; contribution_id: string }[];
  contributions: string[];
  scopes: NativeScope[];
  operation: 'base';
  /**
   * The ICD 710 setting, the archival mode, which changes which retired markings block, and the deployment mode.
   * `mode` is absent when the host asked for none, and so is `banner_basis`, the banner style it asked for.
   */
  policy: { icd710_default: boolean; archival: boolean } & NativeAskedPolicy;
  declarations: NativeSourceMarkingBasis['declarations'];
  answers: NativeHoldAnswer[];
  us_information: NativeUsInformation | null;
};
/**
 * An unread marking a person signed off, which the verdict counted as examined for readiness only. The span is
 * UTF-8 byte offsets into the bound source text as decimal strings, or `null` when the marking has no text place.
 */
export type NativeSignedOffUnread = {
  source_id: string;
  revision_id: string;
  contribution_id: string;
  start: string | null;
  end: string | null;
};
/**
 * Text a person said is not a marking, though it reads as one the system is not set up for. The verdict's row covers
 * the whole text read as a marking, such as `(TS//NF)`; the request named the place of the `critical` finding in it.
 */
export type NativeNotMarking = NativeSignedOffUnread & { start: string; end: string };
/**
 * A marking that leaves out something it must say before the document is final, such as RELIDO on `(S)`: a place by
 * UTF-8 byte span, and `names`, what it leaves out as a marking writes it, or `null` when the engine has no name.
 */
export type NativeImpliedNotWritten = NativeNoticePlace & { names: string[] | null };
/** `knitli.native-document-readiness.v1`: the engine's one verdict for the whole document (MD-0056). */
export type NativeDocumentReadiness = {
  schema: 'knitli.native-document-readiness.v1';
  version: 1;
  status: NativeReadinessStatus;
  one_snapshot: boolean;
  basis: NativeDocumentReadinessBasis | null;
  lanes: { lane: 'authority_block'; readiness: NativeLaneReadiness }[];
  marking_findings: NativeReadinessStatus | null;
  /**
   * Whether a classified document carries its required pieces (every page banner, a complete authority block):
   * `not_applicable` on an unclassified document, `null` when the marking lane was not given. When it is given, an
   * authority block lane that was not requested counts for nothing: the engine read the block from the text.
   */
  required_pieces: NativeReadinessStatus | 'not_applicable' | null;
  missing_pieces: NativeMissingPiece[];
  notices: NativeNotice[];
  /**
   * The markings that hold the marking findings lane because they leave something out. Absent when there are none,
   * and from an engine that does not list them.
   */
  implied_not_written?: NativeImpliedNotWritten[];
  signed_off_unread: NativeSignedOffUnread[];
  /** The text left out because a person said it is not a marking. Absent when there is none, and never empty. */
  not_markings?: NativeNotMarking[];
  omitted_lanes: NativeReadinessLane[];
};
const AUTHORITY_LINES = ['classified_by', 'derived_from_or_reason', 'declassify_on'] as const;
function missingPiece(x: unknown, where: string, basis: NativeDocumentReadinessBasis | null): NativeMissingPiece {
  const kind = oneOf(object(x, where).piece, ['page_banner', 'authority_block', 'notice'] as const, `${where}.piece`);
  if (kind === 'page_banner') {
    const o = keys(x, ['piece', 'contribution_id', 'start', 'end'], where);
    const row = {
      piece: kind,
      contribution_id: str(o.contribution_id, `${where}.contribution_id`),
      start: o.start === null ? null : safeDecimal(o.start, `${where}.start`),
      end: o.end === null ? null : safeDecimal(o.end, `${where}.end`),
    };
    if ((row.start === null) !== (row.end === null)) fail(`${where} span`);
    if (row.start !== null && row.end !== null && BigInt(row.start) > BigInt(row.end)) fail(`${where} order`);
    if (basis && !basis.source_revisions.some((s) => s.contribution_id === row.contribution_id))
      fail(`${where}: a page banner on a source the verdict did not read`);
    return row;
  }
  if (kind === 'notice') {
    const o = keys(x, ['piece', 'source_id', 'notice'], where);
    return {
      piece: kind,
      source_id: str(o.source_id, `${where}.source_id`),
      notice: oneOf(o.notice, NOTICE_KINDS, `${where}.notice`),
    };
  }
  const o = keys(x, ['piece', 'source_id', 'lines'], where);
  const lines = arr(o.lines, `${where}.lines`).map((l) => oneOf(l, AUTHORITY_LINES, `${where}.lines`));
  if (lines.length === 0 || new Set(lines).size !== lines.length) fail(`${where}.lines`);
  const source_id = str(o.source_id, `${where}.source_id`);
  if (basis && !basis.source_revisions.some((s) => s.source_id === source_id))
    fail(`${where}: an authority block on a source the verdict did not read`);
  return { piece: kind, source_id, lines };
}
function noticePlace(
  o: Record<string, unknown>,
  where: string,
  basis: NativeDocumentReadinessBasis | null,
): NativeNoticePlace {
  const place = {
    contribution_id: str(o.contribution_id, `${where}.contribution_id`),
    start: o.start === null ? null : safeDecimal(o.start, `${where}.start`),
    end: o.end === null ? null : safeDecimal(o.end, `${where}.end`),
  };
  if ((place.start === null) !== (place.end === null)) fail(`${where} span`);
  if (place.start !== null && place.end !== null && BigInt(place.start) > BigInt(place.end)) fail(`${where} order`);
  if (basis && !basis.source_revisions.some((s) => s.contribution_id === place.contribution_id))
    fail(`${where}: a notice on a source the verdict did not read`);
  return place;
}
function noticeText(x: unknown, where: string): NativeNoticeText {
  const o = keys(x, ['text', 'portion_mark', 'parts'], where);
  const parts = arr(o.parts, `${where}.parts`).map((raw, i) => {
    const at = `${where}.parts ${i}`;
    return 'blank' in object(raw, at)
      ? { blank: oneOf(keys(raw, ['blank'], at).blank, NOTICE_BLANKS, `${at}.blank`) }
      : { words: str(keys(raw, ['words'], at).words, `${at}.words`) };
  });
  if (parts.length === 0) fail(`${where}.parts`);
  return {
    text: str(o.text, `${where}.text`),
    portion_mark: o.portion_mark === null ? null : str(o.portion_mark, `${where}.portion_mark`),
    parts,
  };
}
/** Why each notice that is only offered is offered. Every other kind is required. */
const OFFERED_FOR: Partial<Record<NativeNoticeKind, NonNullable<NativeNotice['reason']>>> = {
  rsen: 'source_may_carry_it',
  dod_ucni: 'source_may_carry_it',
  sigma: 'some_categories_need_one',
  dea_sensitive: 'sent_to_another_agency',
  display_only: 'derivative_use_not_authorized',
  fisa: 'agency_chooses_warning',
  rawfisa: 'agency_chooses_warning',
  geocap: 'ism_rules_ask_for_it',
};
/** Notices the manual asks for and does not print. */
const UNPRINTED: readonly NativeNoticeKind[] = ['sigma', 'dod_ucni'];
function notice(x: unknown, where: string, basis: NativeDocumentReadinessBasis | null): NativeNotice {
  const o = keys(
    x,
    [
      'source_id',
      'notice',
      'need',
      'reason',
      'placement',
      'state',
      'citation',
      'texts',
      'causes',
      'missing_from',
      'found',
    ],
    where,
  );
  const places = (rows: unknown, at: string) =>
    arr(rows, at).map((r, i) => noticePlace(keys(r, ['contribution_id', 'start', 'end'], `${at} ${i}`), at, basis));
  const row: NativeNotice = {
    source_id: str(o.source_id, `${where}.source_id`),
    notice: oneOf(o.notice, NOTICE_KINDS, `${where}.notice`),
    need: oneOf(o.need, ['required', 'offered', 'not_called_for'] as const, `${where}.need`),
    reason: o.reason === null ? null : oneOf(o.reason, NOTICE_REASONS, `${where}.reason`),
    placement: oneOf(o.placement, NOTICE_PLACEMENTS, `${where}.placement`),
    state: oneOf(o.state, NOTICE_STATES, `${where}.state`),
    citation: str(o.citation, `${where}.citation`),
    texts: arr(o.texts, `${where}.texts`).map((t, i) => noticeText(t, `${where}.texts ${i}`)),
    causes: places(o.causes, `${where}.causes`),
    missing_from: places(o.missing_from, `${where}.missing_from`),
    found: arr(o.found, `${where}.found`).map((r, i) => {
      const at = `${where}.found ${i}`;
      const f = keys(r, ['contribution_id', 'start', 'end', 'wording', 'text'], at);
      const wording = oneOf(f.wording, NOTICE_WORDINGS, `${at}.wording`);
      const text = f.text === null ? null : str(f.text, `${at}.text`);
      if ((wording === 'reworded') !== (text === null)) fail(`${at}: a wording and its text disagree`);
      return { ...noticePlace(f, at, basis), wording, text };
    }),
  };
  const stray = row.need === 'not_called_for';
  if ((row.texts.length === 0) !== (stray || UNPRINTED.includes(row.notice))) fail(`${where}.texts`);
  if (stray !== (row.state === 'not_called_for')) fail(`${where}: a notice nothing calls for and its state disagree`);
  if (stray && (row.found.length === 0 || row.missing_from.length > 0)) fail(`${where}: not called for and not there`);
  if (stray && row.causes.length > 0 && row.notice !== 'limdis') fail(`${where}: not called for and called for`);
  const reason = stray ? null : (OFFERED_FOR[row.notice] ?? null);
  if (row.reason !== reason || (!stray && (row.need === 'offered') !== (reason !== null)))
    fail(`${where}: an offer gives its reason`);
  if (row.state === 'missing' && row.missing_from.length === 0) fail(`${where}: missing from nowhere`);
  if ((row.state === 'present' || row.state === 'reworded') && row.missing_from.length > 0)
    fail(`${where}: present and missing`);
  if (basis && !basis.source_revisions.some((s) => s.source_id === row.source_id))
    fail(`${where}: a notice on a source the verdict did not read`);
  return row;
}
const READINESS_ORDER: Record<NativeReadinessStatus, number> = { ready: 0, not_ready: 1, incomplete: 2 };
const laneStatus = (readiness: NativeLaneReadiness): NativeReadinessStatus | null =>
  readiness.kind === 'supported' ? readiness.status : readiness.kind === 'not_applicable' ? null : 'incomplete';
function documentReadinessBasis(x: unknown): NativeDocumentReadinessBasis {
  const where = 'document readiness basis';
  const o = keys(
    x,
    ['source_revisions', 'contributions', 'scopes', 'operation', 'policy', 'declarations', 'answers', 'us_information'],
    where,
  );
  const { policy: rawPolicy, asked } = policyWithAsked(o.policy, ['icd710_default', 'archival'], `${where}.policy`);
  if (typeof rawPolicy.icd710_default !== 'boolean') fail(`${where}.policy.icd710_default`);
  if (typeof rawPolicy.archival !== 'boolean') fail(`${where}.policy.archival`);
  const policy = {
    icd710_default: rawPolicy.icd710_default as boolean,
    archival: rawPolicy.archival as boolean,
    ...asked,
  };
  const { source_revisions, declarations } = sourceMarkingBasis({
    source_revisions: o.source_revisions,
    scope: { contribution_id: '', scope_id: '0' },
    operation: o.operation,
    policy: { icd710_default: policy.icd710_default },
    declarations: o.declarations,
    completeness: 'complete',
  });
  return {
    source_revisions,
    contributions: arr(o.contributions, `${where}.contributions`).map((c) => {
      const v = str(c, `${where}.contributions`);
      return v.trim() ? v : fail(`${where}.contributions`);
    }),
    scopes: arr(o.scopes, `${where}.scopes`).map((s) => scope(s, `${where}.scopes`)),
    operation: 'base',
    policy,
    declarations,
    answers: arr(o.answers, `${where}.answers`).map((a, i) => holdAnswer(a, `${where}.answer ${i}`)),
    us_information:
      o.us_information === null ? null : oneOf(o.us_information, US_INFORMATION, `${where}.us_information`),
  };
}
/**
 * Whether a verdict's basis agrees with itself: it selects at least one part, each once, reads exactly one source
 * row for each selected part and none for any other, and scopes only selected parts.
 */
function namesEachPartOnce(basis: NativeDocumentReadinessBasis): boolean {
  const selected = new Set(basis.contributions);
  if (selected.size === 0 || selected.size !== basis.contributions.length) return false;
  if (basis.source_revisions.length !== selected.size) return false;
  const read = new Set(basis.source_revisions.map((row) => row.contribution_id));
  return (
    read.size === selected.size &&
    [...read].every((id) => selected.has(id)) &&
    basis.scopes.every((s) => selected.has(s.contribution_id))
  );
}
function signedOffUnread(x: unknown, where: string, basis: NativeDocumentReadinessBasis): NativeSignedOffUnread {
  const o = keys(x, ['source_id', 'revision_id', 'contribution_id', 'start', 'end'], where);
  const row = {
    source_id: str(o.source_id, `${where}.source_id`),
    revision_id: str(o.revision_id, `${where}.revision_id`),
    contribution_id: str(o.contribution_id, `${where}.contribution_id`),
    start: o.start === null ? null : safeDecimal(o.start, `${where}.start`),
    end: o.end === null ? null : safeDecimal(o.end, `${where}.end`),
  };
  if ((row.start === null) !== (row.end === null)) fail(`${where} span`);
  if (row.start !== null && row.end !== null && BigInt(row.start) > BigInt(row.end)) fail(`${where} order`);
  if (
    !basis.source_revisions.some(
      (s) =>
        s.source_id === row.source_id && s.revision_id === row.revision_id && s.contribution_id === row.contribution_id,
    )
  )
    fail(`${where}: a sign-off names a source the verdict did not read`);
  return row;
}
function impliedNotWritten(
  x: unknown,
  where: string,
  basis: NativeDocumentReadinessBasis | null,
): NativeImpliedNotWritten {
  const o = keys(x, ['contribution_id', 'start', 'end', 'names'], where);
  const names = o.names === null ? null : filled(o.names, `${where}.names`).map((n) => str(n, `${where}.names`));
  if (names?.some((n) => !n.trim())) fail(`${where}.names`);
  return { ...noticePlace(o, where, basis), names };
}
const acceptedDocumentReadiness = new WeakSet<object>();
export function isParsedNativeDocumentReadiness(value: unknown): value is NativeDocumentReadiness {
  return value !== null && typeof value === 'object' && acceptedDocumentReadiness.has(value);
}
/**
 * Parse the engine's whole-document verdict. The reader refuses a verdict whose status is not the worst of its
 * lanes, a lane both given and omitted, a basis on a verdict that is not one snapshot (or none on one that is),
 * a sign-off or text said not to be a marking without a marking lane or on a source the verdict did not read, a required pieces lane given without
 * the marking lane (or the reverse), missing pieces that disagree with that lane, and a missing notice piece
 * without its required, missing row in `notices` (or the reverse), and a marking that leaves something out beside a
 * `ready` marking lane or none. It also refuses a `ready` verdict whose basis
 * selects no part, repeats one, or does not match its source rows and scopes to the selected parts.
 */
export function parseNativeDocumentReadinessJson(text: string, maxBytes: number): NativeDocumentReadiness {
  const where = 'document readiness';
  const parsed = object(parseJson(text, maxBytes), where);
  const listsImplied = Object.hasOwn(parsed, 'implied_not_written');
  const listsNotMarkings = Object.hasOwn(parsed, 'not_markings');
  const o = keys(
    parsed,
    [
      'schema',
      'version',
      'status',
      'one_snapshot',
      'basis',
      'lanes',
      'marking_findings',
      'required_pieces',
      'missing_pieces',
      'notices',
      ...(listsImplied ? ['implied_not_written'] : []),
      'signed_off_unread',
      ...(listsNotMarkings ? ['not_markings'] : []),
      'omitted_lanes',
    ],
    where,
  );
  if (o.schema !== 'knitli.native-document-readiness.v1' || o.version !== 1) fail(`${where} scope`);
  if (typeof o.one_snapshot !== 'boolean') fail(`${where}.one_snapshot`);
  const one_snapshot = o.one_snapshot as boolean;
  const status = oneOf(o.status, READINESS_STATUS, `${where}.status`);
  if (one_snapshot === (o.basis === null)) fail(`${where}.basis`);
  const basis = o.basis === null ? null : documentReadinessBasis(o.basis);
  const lanes = arr(o.lanes, `${where}.lanes`).map((raw, i) => {
    const l = keys(raw, ['lane', 'readiness'], `${where}.lane ${i}`);
    return {
      lane: oneOf(l.lane, ['authority_block'] as const, `${where}.lane ${i}`),
      readiness: readinessOf(l.readiness, `${where}.lane ${i}.readiness`),
    };
  });
  if (lanes.length > 1) fail(`${where}.lanes repeated`);
  const marking_findings =
    o.marking_findings === null ? null : oneOf(o.marking_findings, READINESS_STATUS, `${where}.marking_findings`);
  const required_pieces =
    o.required_pieces === null
      ? null
      : oneOf(o.required_pieces, [...READINESS_STATUS, 'not_applicable'] as const, `${where}.required_pieces`);
  if ((required_pieces === null) !== (marking_findings === null)) fail(`${where}: required pieces lane`);
  const missing_pieces = arr(o.missing_pieces, `${where}.missing_pieces`).map((r, i) =>
    missingPiece(r, `${where}.missing_pieces ${i}`, basis),
  );
  // A lane the engine could not finish still names what it did find missing.
  if (required_pieces !== 'incomplete' && missing_pieces.length > 0 !== (required_pieces === 'not_ready'))
    fail(`${where}: missing pieces disagree with the required pieces lane`);
  const notices = arr(o.notices, `${where}.notices`).map((r, i) => notice(r, `${where}.notices ${i}`, basis));
  const named = (rows: { source_id: string; notice: string }[]) =>
    rows.map((r) => `${r.notice} ${r.source_id}`).toSorted();
  const owed = named(notices.filter((n) => n.need === 'required' && n.state === 'missing'));
  const pieces = named(missing_pieces.filter((m) => m.piece === 'notice'));
  if (owed.length !== pieces.length || owed.some((key, i) => key !== pieces[i]))
    fail(`${where}: missing notices disagree with the missing pieces`);
  if (new Set(named(notices)).size !== notices.length) fail(`${where}.notices repeated`);
  if (notices.length > 0 && marking_findings === null) fail(`${where}: notices without a marking lane`);
  const implied = listsImplied
    ? filled(o.implied_not_written, `${where}.implied_not_written`).map((r, i) =>
        impliedNotWritten(r, `${where}.implied_not_written ${i}`, basis),
      )
    : undefined;
  if (implied && (marking_findings === null || marking_findings === 'ready'))
    fail(`${where}: a marking leaves something out beside a marking lane that holds nothing`);
  const signed = arr(o.signed_off_unread, `${where}.signed_off_unread`);
  if (signed.length > 0 && (marking_findings === null || basis === null))
    fail(`${where}: sign-offs without a marking lane`);
  const signed_off_unread = basis
    ? signed.map((r, i) => signedOffUnread(r, `${where}.signed_off_unread ${i}`, basis))
    : [];
  const notMarkings = listsNotMarkings
    ? filled(o.not_markings, `${where}.not_markings`).map((r, i) => {
        const at = `${where}.not_markings ${i}`;
        if (basis === null || marking_findings === null) return fail(`${at}: without a marking lane`);
        const { start, end, ...place } = signedOffUnread(r, at, basis);
        return start !== null && end !== null ? { ...place, start, end } : fail(`${at} span`);
      })
    : undefined;
  const omitted_lanes = arr(o.omitted_lanes, `${where}.omitted_lanes`).map((l) =>
    oneOf(l, ['authority_block', 'marking_findings', 'required_pieces'] as const, `${where}.omitted_lanes`),
  );
  if (new Set(omitted_lanes).size !== omitted_lanes.length) fail(`${where}.omitted_lanes repeated`);
  if (omitted_lanes.includes('authority_block') === (lanes.length === 1)) fail(`${where}: authority block lane`);
  if (omitted_lanes.includes('marking_findings') !== (marking_findings === null)) fail(`${where}: marking lane`);
  if (omitted_lanes.includes('required_pieces') !== (required_pieces === null)) fail(`${where}: required pieces lane`);
  const worst = [
    ...lanes.map((l) =>
      required_pieces !== null && l.readiness.kind === 'not_requested' ? null : laneStatus(l.readiness),
    ),
    marking_findings,
    required_pieces === 'not_applicable' ? null : required_pieces,
    ...(omitted_lanes.length > 0 || !one_snapshot ? ['incomplete' as const] : []),
  ]
    .filter((v): v is NativeReadinessStatus => v !== null)
    .reduce<NativeReadinessStatus>((a, b) => (READINESS_ORDER[b] > READINESS_ORDER[a] ? b : a), 'ready');
  if (worst !== status) fail(`${where}.status disagrees with its lanes`);
  // A verdict that is not ready keeps its diagnostics; only a ready one can let a document go.
  if (status === 'ready' && (basis === null || !namesEachPartOnce(basis)))
    fail(`${where}: a ready verdict must name each part it read once`);
  const view: NativeDocumentReadiness = {
    schema: 'knitli.native-document-readiness.v1',
    version: 1,
    status,
    one_snapshot,
    basis,
    lanes,
    marking_findings,
    required_pieces,
    missing_pieces,
    notices,
    ...(implied ? { implied_not_written: implied } : {}),
    signed_off_unread,
    ...(notMarkings ? { not_markings: notMarkings } : {}),
    omitted_lanes,
  };
  freezeTree(view);
  acceptedDocumentReadiness.add(view);
  return view;
}

/** A note about the date of origin a document writes, or lacks. It never changes the verdict. */
export type NativeDocumentDateNote = {
  template: (typeof DATE_NOTES)[number];
  severity: 'info';
  says: { text: string };
};
const DATE_NOTES = ['missing_document_date', 'document_dates_differ', 'document_date_not_checked'] as const;
/** Which Marque answered, and for whom. The last two repeat the request's `person`: Marque can't check them. */
export type NativeSession = {
  marque: string;
  /** The source the build was made from, or null when the build doesn't know. */
  commit: string | null;
  classifier_id: string | null;
  classification_authority: string | null;
};
const session = (x: unknown): NativeSession => {
  const s = keys(x, ['marque', 'commit', 'classifier_id', 'classification_authority'], 'session');
  const named = (v: unknown, at: string): string | null => (v === null ? null : str(v, at));
  return {
    marque: str(s.marque, 'session.marque'),
    commit: named(s.commit, 'session.commit'),
    classifier_id: named(s.classifier_id, 'session.classifier_id'),
    classification_authority: named(s.classification_authority, 'session.classification_authority'),
  };
};
/** What the browser build's `check` returns. */
export type NativeCheck = {
  findings: NativeMarkingFindingsView;
  readiness: NativeDocumentReadiness;
  document_date: NativeDocumentDateNote | null;
  /** Absent from a browser build older than 25 December 2026. */
  session?: NativeSession;
  /** The request's own `ask`, repeated. Absent when the request had none. */
  ask?: string;
};
/** The key a reply has only when its request named one, and the name it repeats. */
const askKey = (reply: Record<string, unknown>): string[] => ('ask' in reply ? ['ask'] : []);
const asked = (reply: Record<string, unknown>, where: string): { ask?: string } => {
  if (!('ask' in reply)) return {};
  const ask = str(reply.ask, `${where}.ask`);
  return /^[A-Za-z0-9-]{1,64}$/.test(ask) ? { ask } : fail(`${where}.ask`);
};
/** Parse the browser build's `check` answer, each part by its own reader. */
export function parseNativeCheckJson(text: string, maxBytes: number): NativeCheck {
  const reply = object(parseJson(text, maxBytes), 'check');
  const more = [...askKey(reply), ...('session' in reply ? ['session'] : [])];
  const o = keys(reply, ['findings', 'readiness', 'document_date', ...more], 'check');
  const part = (x: unknown): string => JSON.stringify(object(x, 'check part'));
  let document_date: NativeDocumentDateNote | null = null;
  if (o.document_date !== null) {
    const d = keys(o.document_date, ['template', 'severity', 'says'], 'document date');
    document_date = {
      template: oneOf(d.template, DATE_NOTES, 'document date.template'),
      severity: oneOf(d.severity, ['info'] as const, 'document date.severity'),
      says: { text: str(keys(d.says, ['text'], 'document date.says').text, 'document date.says.text') },
    };
  }
  return {
    findings: parseNativeMarkingFindingsJson(part(o.findings), maxBytes),
    readiness: parseNativeDocumentReadinessJson(part(o.readiness), maxBytes),
    document_date,
    ...('session' in reply ? { session: session(reply.session) } : {}),
    ...asked(reply, 'check'),
  };
}

const CHANGES = ['sure', 'needs_person', 'none', 'after_portions'] as const;
/**
 * What to do with a proposed text: `sure`, put it in; `needs_person`, only once a person agrees; `none`, leave the
 * line; `after_portions`, put the portions in first, then ask again.
 */
export type NativeChange = (typeof CHANGES)[number];
/** What the engine writes in place of a foreign owner the page conceals. */
export const NATIVE_MASK = '█';
/**
 * One text to write over a span of the document. An empty span is a place to insert at. With `masked`, `becomes` shows
 * `█` where the page conceals a foreign owner: it is never written, and a person types the marking instead.
 */
export type NativeEdit = {
  span: NativeFindingSpan;
  change: 'sure' | 'needs_person';
  becomes: string;
  masked?: true;
};
/**
 * A marking written so Marque could not read it as it stands. With `needs_person`, `choices` lists what it may have
 * been meant to say, likeliest first. In an unattended check nobody can pick, so the engine takes the most protective
 * text itself: the row is then `sure`, `sentry_pick` is true, and `choices` still lists what a person would have seen.
 */
export type NativeRepair = NativeEdit & { choices?: string[]; sentry_pick?: true };
const MAX_CHOICES = 4;
/** What the browser build's `proposals` returns: every marking as Marque would write it. */
export type NativeProposals = {
  /** Why Marque offers nothing. The lists are then empty. */
  withheld: 'processing_limit' | 'hides_a_marking' | null;
  repairs: NativeRepair[];
  portions: { span: NativeFindingSpan; change: NativeChange; marking: NativeSourceMarkingViewV3 }[];
  banners: {
    lines: { span: NativeFindingSpan; change: NativeChange; becomes?: string; masked?: true }[];
    banner: NativePageBannerView;
  }[];
  authority: NativeEdit[];
  banner_edges: NativeEdit[];
  /** The request's own `ask`, repeated. Absent when the request had none. */
  ask?: string;
};
/** Parse the browser build's `proposals` answer, each envelope by its own reader. */
export function parseNativeProposalsJson(text: string, maxBytes: number): NativeProposals {
  const where = 'proposals';
  const reply = object(parseJson(text, maxBytes), where);
  const o = keys(
    reply,
    ['withheld', 'repairs', 'portions', 'banners', 'authority', 'banner_edges', ...askKey(reply)],
    where,
  );
  // `masked` says that the text can't be written, so it stands only on one that hides an owner and waits for a person.
  const masked = (row: Record<string, unknown>, at: string): { masked?: true } => {
    if (!('masked' in row)) return {};
    const holds = row.masked === true && row.change === 'needs_person' && String(row.becomes).includes(NATIVE_MASK);
    if (!holds) fail(`${at}.masked`);
    return { masked: true };
  };
  const edit = (raw: unknown, at: string, more: string[] = []): NativeEdit => {
    const row = object(raw, at);
    const e = keys(raw, ['span', 'change', 'becomes', ...('masked' in row ? ['masked'] : []), ...more], at);
    return {
      span: findingSpan(e.span, `${at}.span`),
      change: oneOf(e.change, ['sure', 'needs_person'] as const, `${at}.change`),
      becomes: str(e.becomes, `${at}.becomes`),
      ...masked(row, at),
    };
  };
  const edits = (x: unknown, at: string): NativeEdit[] => arr(x, at).map((raw, i) => edit(raw, `${at} ${i}`));
  const repair = (raw: unknown, at: string): NativeRepair => {
    const row = object(raw, at);
    const more = ['choices', 'sentry_pick'].filter((k) => k in row);
    const e: NativeRepair = edit(raw, at, more);
    if ('choices' in row) {
      const choices = arr(row.choices, `${at}.choices`).map((c) => str(c, `${at}.choices`));
      // Two choices that differ only in the owner they hide read the same.
      const open = choices.filter((c) => !c.includes(NATIVE_MASK));
      const several = new Set(open).size === open.length && choices.length >= 1 && choices.length <= MAX_CHOICES;
      if (!several) fail(`${at}.choices`);
      e.choices = choices;
    }
    if ('sentry_pick' in row) {
      if (row.sentry_pick !== true) fail(`${at}.sentry_pick`);
      e.sentry_pick = true;
    }
    // Only an unattended pick settles several choices, and a pick always says what it chose among.
    if (e.sentry_pick ? !e.choices || e.change !== 'sure' : e.choices && e.change === 'sure') fail(`${at}.sentry_pick`);
    return e;
  };
  const view: NativeProposals = {
    withheld:
      o.withheld === null
        ? null
        : oneOf(o.withheld, ['processing_limit', 'hides_a_marking'] as const, `${where}.withheld`),
    repairs: arr(o.repairs, `${where}.repairs`).map((raw, i) => repair(raw, `${where}.repairs ${i}`)),
    portions: arr(o.portions, `${where}.portions`).map((raw, i) => {
      const at = `${where}.portion ${i}`;
      const p = keys(raw, ['span', 'change', 'marking'], at);
      return {
        span: findingSpan(p.span, `${at}.span`),
        change: oneOf(p.change, CHANGES, `${at}.change`),
        marking: parseNativeSourceMarkingV3Json(JSON.stringify(object(p.marking, at)), maxBytes),
      };
    }),
    banners: arr(o.banners, `${where}.banners`).map((raw, i) => {
      const at = `${where}.banner ${i}`;
      const b = keys(raw, ['lines', 'banner'], at);
      return {
        lines: arr(b.lines, `${at}.lines`).map((r, n) => {
          const row = object(r, `${at}.line ${n}`);
          const change = oneOf(row.change, CHANGES, `${at}.line ${n}.change`);
          const writes = change === 'sure' || change === 'needs_person';
          const hides = 'masked' in row ? ['masked'] : [];
          const l = keys(r, ['span', 'change', ...(writes ? ['becomes', ...hides] : [])], `${at}.line ${n}`);
          return {
            span: findingSpan(l.span, `${at}.line ${n}.span`),
            change,
            ...(writes
              ? { becomes: str(l.becomes, `${at}.line ${n}.becomes`), ...masked(row, `${at}.line ${n}`) }
              : {}),
          };
        }),
        banner: parseNativePageBannerJson(JSON.stringify(object(b.banner, at)), maxBytes),
      };
    }),
    authority: edits(o.authority, `${where}.authority`),
    banner_edges: edits(o.banner_edges, `${where}.banner_edges`),
    ...asked(o, where),
  };
  if (view.withheld && Object.values(view).some((v) => Array.isArray(v) && v.length))
    fail(`${where}: withheld beside a correction`);
  return view;
}
