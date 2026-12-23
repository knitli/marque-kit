// SPDX-FileCopyrightText: 2026 Knitli Inc.
// SPDX-License-Identifier: AGPL-3.0-only

import type { Citation, EvaluationBasis, Finding, Marking } from './types.ts';
import { canon, sameBasis } from './state.ts';
import {
  bannerReasonsMatchPortions,
  isParsedNativePageBannerView,
  isParsedNativeSourceMarkingViewV3,
} from './native-wire.ts';
import type {
  NativeBannerReason,
  NativeModeDecision,
  NativeOpenStatement,
  NativePageBannerTarget,
  NativePageBannerView,
  NativeSourceMarkingBasis,
  NativeSourceMarkingViewV3,
} from './native-wire.ts';

/** A basis field this read did not consume. It still has to match: a host cannot leave it out. */
export const NOT_CONSUMED = 'not_consumed';

/**
 * Map a v3 source view's basis onto the kit's thirteen-field `EvaluationBasis`. Fields the projection did not
 * read are `not_consumed`, never empty. A partial or unavailable projection has no basis: it cannot be current,
 * unless a Sentry `mode_decisions` row settles what the engine could not read.
 * The answers the view took are question revisions (`hold_answers`, in order, and `us_information`), so a
 * proposal that rests on an answer the person changed or withdrew is not current.
 */
export function sourceMarkingEvaluationBasis(view: NativeSourceMarkingViewV3): EvaluationBasis | null {
  if (!isParsedNativeSourceMarkingViewV3(view)) return null;
  const basis = evaluationBasis(view, 'canonical_portion');
  if (!basis || (!view.answers && !view.us_information)) return basis;
  return {
    ...basis,
    questionRevisions: {
      ...(view.answers ? { hold_answers: canon(view.answers) } : {}),
      ...(view.us_information ? { us_information: view.us_information } : {}),
    },
  };
}

/** In Sentry mode a decision settles what the engine couldn't read, so the proposal stands on a partial basis. */
function evaluationBasis(
  { basis, mode_decisions }: { basis: NativeSourceMarkingBasis; mode_decisions?: NativeModeDecision[] },
  targetProfile: string,
): EvaluationBasis | null {
  const settled = basis.completeness === 'partial' && mode_decisions !== undefined;
  if (basis.completeness !== 'complete' && !settled) return null;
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
    says: { text: 'Marque proposes the complete marking for this portion.' },
    outcome: { kind: 'generated', result: { text: view.proposed.text, layers: view.proposed.layers, masks: [] } },
    needs_person: 'optional',
    blocks: 'never',
    evaluationBasis: basis,
  };
}

/**
 * Map a page banner view's basis onto `EvaluationBasis`, as for a source view, with the target profile
 * `canonical_banner`, and the same rule for a partial roll-up. A v2 view's answers, in order, are the
 * `hold_answers` question revision, so a banner that rests on an answer the person changed or withdrew is not
 * current, even when every source revision is the same.
 */
export function pageBannerEvaluationBasis(view: NativePageBannerView): EvaluationBasis | null {
  if (!isParsedNativePageBannerView(view)) return null;
  const basis = evaluationBasis(view, 'canonical_banner');
  if (!basis || !view.answers?.length) return basis;
  return { ...basis, questionRevisions: { hold_answers: canon(view.answers) } };
}

/** A first-page statement still to check, in words for the person, with where the manual requires it. */
export interface OpenStatement {
  statement: NativeOpenStatement;
  text: string;
  citation: Citation;
}
const OPEN_STATEMENT_TEXT: Record<NativeOpenStatement, Omit<OpenStatement, 'statement'>> = {
  'rd-first-page-warning': {
    text: 'This document holds Restricted Data. Its first page needs the Restricted Data warning statement.',
    citation: {
      source: 'capco_2016',
      section: 'H.6',
      page: 105,
      short:
        'All documents containing RD information must include the following RD warning statement on the first page',
    },
  },
  'frd-first-page-warning': {
    text: 'This document holds Formerly Restricted Data. Its first page needs the Formerly Restricted Data warning statement.',
    citation: {
      source: 'capco_2016',
      section: 'H.6',
      page: 112,
      short:
        'All documents containing FRD information (but no RD information) are required to include the following FRD warning statement on the first page',
    },
  },
  'cnwdi-first-page-statement': {
    text: 'This document holds Critical Nuclear Weapon Design Information. Its first page needs the CNWDI identifying statement, separate from the Restricted Data warning.',
    citation: {
      source: 'capco_2016',
      section: 'H.6',
      page: 107,
      short:
        'All documents containing CNWDI information are required to include the following identifying statement placed on the first page',
    },
  },
};

/** The banner line a page or document's portions roll up to, for the host to compare with the line it shows. */
export interface PageBannerProposal {
  id: string;
  target: NativePageBannerTarget;
  text: string;
  /** The line as the engine wrote it, in layers and tokens, for `render()` and `html()`. */
  marking: Marking;
  /** Why the line differs from what a portion wrote, for the host to explain; empty when nothing was set aside. */
  reasons: NativeBannerReason[];
  /** What the line rests on because the host asked for Sentry mode, for the host to explain; empty otherwise. */
  mode_decisions: NativeModeDecision[];
  /**
   * First-page statements the material under this line needs and the line does not supply, for the host to show
   * beside it. Empty when it needs none.
   */
  open_statements: OpenStatement[];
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
    mode_decisions: view.mode_decisions ?? [],
    open_statements: view.open_statements.map((statement) => ({ statement, ...OPEN_STATEMENT_TEXT[statement] })),
    needs_person: 'optional',
    blocks: 'never',
    evaluationBasis: basis,
  };
}
