// SPDX-FileCopyrightText: 2026 Knitli Inc.
// SPDX-License-Identifier: AGPL-3.0-only

import type { EvaluationBasis, Finding, Marking } from './types.ts';
import { canon, sameBasis } from './state.ts';
import {
  bannerReasonsMatchPortions,
  isParsedNativePageBannerView,
  isParsedNativeSourceMarkingViewV3,
} from './native-wire.ts';
import type {
  NativeBannerReason,
  NativePageBannerTarget,
  NativePageBannerView,
  NativeProjectionCaution,
  NativeSourceMarkingBasis,
  NativeSourceMarkingViewV3,
} from './native-wire.ts';

/** A basis field this read did not consume. It still has to match: a host cannot leave it out. */
export const NOT_CONSUMED = 'not_consumed';

/**
 * Map a v3 source view's basis onto the kit's thirteen-field `EvaluationBasis`. Fields the projection did not
 * read are `not_consumed`, never empty. A partial or unavailable projection has no basis: it cannot be current.
 */
export function sourceMarkingEvaluationBasis(view: NativeSourceMarkingViewV3): EvaluationBasis | null {
  if (!isParsedNativeSourceMarkingViewV3(view)) return null;
  return evaluationBasis(view.basis, 'canonical_portion');
}

function evaluationBasis(basis: NativeSourceMarkingBasis, targetProfile: string): EvaluationBasis | null {
  if (basis.completeness !== 'complete') return null;
  const sourceRevisions: Record<string, string> = {};
  for (const row of basis.source_revisions) {
    const known = sourceRevisions[row.source_id];
    if (known !== undefined && known !== row.revision_id) return null;
    sourceRevisions[row.source_id] = row.revision_id;
  }
  return {
    sourceRevisions,
    selectionRevision: NOT_CONSUMED,
    relationshipRevision: NOT_CONSUMED,
    contextRevision: NOT_CONSUMED,
    policyRevision: canon(basis.policy),
    declarationsRevision: canon(basis.declarations),
    scope: `${basis.scope.contribution_id}#${basis.scope.scope_id}`,
    operation: basis.operation,
    evaluationContextRevision: NOT_CONSUMED,
    targetProfile,
    questionRevisions: {},
    artifactRevisions: {},
    replacements: {},
  };
}

/**
 * The engine's proposed marking for one scope, as a finding the person may apply, when the view's basis is the
 * host's current basis. A stale, partial or missing basis, no proposal, or a proposal equal to the marking as
 * written gives `null`. The finding's id names the engine's issued subject, so it survives a re-check, an edit
 * above the marking and a host anchor; with no issued subject it falls back to the scope's position. The
 * proposal never blocks: an unaccepted optional proposal is not a pending write. This is not a document
 * readiness verdict.
 */
export function readSourceMarkingProposal(
  view: NativeSourceMarkingViewV3,
  currentBasis: EvaluationBasis | null | undefined,
): Finding | null {
  const basis = sourceMarkingEvaluationBasis(view);
  if (!basis || !sameBasis(basis, currentBasis) || view.proposed.outcome !== 'generated') return null;
  if (view.proposed.text === view.marking.text) return null;
  const { binding } = view;
  const issued = view.proposed.proposal;
  return {
    id: issued
      ? `proposal:${issued.subject_chain}:${issued.subject_serial}`
      : `proposal:${binding.chain_id}:${binding.source_id}:${binding.contribution_id}:${binding.scope_id}`,
    rule: { scheme: 'capco', predicate: 'proposed_portion_marking' },
    marking: { as_written: view.marking, shape: 'recognized' },
    says: { text: proposalSays(view.proposed.cautions) },
    outcome: { kind: 'generated', result: { text: view.proposed.text, layers: view.proposed.layers, masks: [] } },
    needs_person: 'optional',
    blocks: 'never',
    evaluationBasis: basis,
  };
}

/**
 * What a portion proposal says. A proposal converted from a retired display form in a document dated before
 * 10 December 2010, or undated, also says that the information needs the originator's approval before release.
 */
function proposalSays(cautions: readonly NativeProjectionCaution[]): string {
  const says = 'Marque proposes the complete marking for this portion.';
  if (cautions.length === 0) return says;
  return `${says} ${ORIGINATOR_APPROVAL}`;
}

/** The originator-approval caution, in the words the host shows. */
export const ORIGINATOR_APPROVAL: string =
  'The marking it replaces limited release to people the originator approved, and this document is dated before ' +
  "10 December 2010 or has no date. Do not release the information without the originator's approval.";

/**
 * Map a page banner view's basis onto `EvaluationBasis`, as for a source view, with the target profile
 * `canonical_banner`. A partial or unavailable roll-up has no basis.
 */
export function pageBannerEvaluationBasis(view: NativePageBannerView): EvaluationBasis | null {
  if (!isParsedNativePageBannerView(view)) return null;
  return evaluationBasis(view.basis, 'canonical_banner');
}

/** The banner line a page or document's portions roll up to, for the host to compare with the line it shows. */
export interface PageBannerProposal {
  id: string;
  target: NativePageBannerTarget;
  text: string;
  /** The line as the engine wrote it, in layers and tokens, for `render()` and `html()`. */
  marking: Marking;
  /** Why the line differs from what a portion wrote, for the host to explain; empty when nothing was set aside. */
  reasons: NativeBannerReason[];
  /** What the host must tell the person before it applies the line; see `NativeProjectionCaution`. */
  cautions: NativeProjectionCaution[];
  needs_person: 'optional';
  blocks: 'never';
  evaluationBasis: EvaluationBasis;
}

/**
 * The engine's banner line for one page or the whole document, when the view's basis is the host's current
 * basis. A stale, partial or missing basis, or no roll-up, gives `null`. The view carries no banner as written,
 * so the host compares this line with its own and decides whether to offer it. It never blocks and is not a
 * document readiness verdict.
 *
 * `portions` are the v3 views of every portion under the banner: those on its page, or all of them for the
 * document. Each conflict a portion resolved must come back as one of the banner's reasons, unchanged, and the
 * banner may give no other reason; a mismatch throws (`bannerReasonsMatchPortions`). For example, a banner over
 * `(S//NF/REL TO USA, GBR)` and `(S//NF/REL TO USA, CAN)` must give both portions' decisions.
 */
export function readPageBannerProposal(
  view: NativePageBannerView,
  currentBasis: EvaluationBasis | null | undefined,
  portions: readonly NativeSourceMarkingViewV3[],
): PageBannerProposal | null {
  const basis = pageBannerEvaluationBasis(view);
  if (!basis || !sameBasis(basis, currentBasis) || view.proposed.outcome !== 'generated') return null;
  bannerReasonsMatchPortions(view, portions);
  const { binding } = view;
  const where = binding.target.level === 'page' ? `page-${binding.target.page}` : 'document';
  return {
    id: `banner:${binding.chain_id}:${binding.source_id}:${binding.contribution_id}:${where}`,
    target: binding.target,
    text: view.proposed.text,
    marking: { text: view.proposed.text, layers: view.proposed.layers, masks: [] },
    reasons: view.reasons,
    cautions: view.proposed.cautions,
    needs_person: 'optional',
    blocks: 'never',
    evaluationBasis: basis,
  };
}
