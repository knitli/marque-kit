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

export const NOT_CONSUMED = 'not_consumed';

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

export function pageBannerEvaluationBasis(view: NativePageBannerView): EvaluationBasis | null {
  if (!isParsedNativePageBannerView(view)) return null;
  const basis = evaluationBasis(view, 'canonical_banner');
  if (!basis || !view.answers?.length) return basis;
  return { ...basis, questionRevisions: { hold_answers: canon(view.answers) } };
}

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

export interface PageBannerProposal {
  id: string;
  target: NativePageBannerTarget;
  text: string;
  marking: Marking;
  reasons: NativeBannerReason[];
  mode_decisions: NativeModeDecision[];
  open_statements: OpenStatement[];
  needs_person: 'optional';
  blocks: 'never';
  evaluationBasis: EvaluationBasis;
}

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
