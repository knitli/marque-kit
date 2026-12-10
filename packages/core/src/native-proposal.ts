// SPDX-FileCopyrightText: 2026 Knitli Inc.
// SPDX-License-Identifier: AGPL-3.0-only

import type { EvaluationBasis, Finding } from './types.ts';
import { canon, sameBasis } from './state.ts';
import { isParsedNativeSourceMarkingViewV3 } from './native-wire.ts';
import type { NativeSourceMarkingViewV3 } from './native-wire.ts';

/** A basis field this read did not consume. It still has to match: a host cannot leave it out. */
export const NOT_CONSUMED = 'not_consumed';

/**
 * Map a v3 source view's basis onto the kit's thirteen-field `EvaluationBasis`. Fields the projection did not
 * read are `not_consumed`, never empty. A partial or unavailable projection has no basis: it cannot be current.
 */
export function sourceMarkingEvaluationBasis(view: NativeSourceMarkingViewV3): EvaluationBasis | null {
  if (!isParsedNativeSourceMarkingViewV3(view) || view.basis.completeness !== 'complete') return null;
  const sourceRevisions: Record<string, string> = {};
  for (const row of view.basis.source_revisions) {
    const known = sourceRevisions[row.source_id];
    if (known !== undefined && known !== row.revision_id) return null;
    sourceRevisions[row.source_id] = row.revision_id;
  }
  return {
    sourceRevisions,
    selectionRevision: NOT_CONSUMED,
    relationshipRevision: NOT_CONSUMED,
    contextRevision: NOT_CONSUMED,
    policyRevision: canon(view.basis.policy),
    declarationsRevision: canon(view.basis.declarations),
    scope: `${view.basis.scope.contribution_id}#${view.basis.scope.scope_id}`,
    operation: view.basis.operation,
    evaluationContextRevision: NOT_CONSUMED,
    targetProfile: 'canonical_portion',
    questionRevisions: {},
    artifactRevisions: {},
    replacements: {},
  };
}

/**
 * The engine's proposed marking for one scope, as a finding the person may apply, when the view's basis is the
 * host's current basis. A stale, partial or missing basis, no proposal, or a proposal equal to the marking as
 * written gives `null`. The proposal never
 * blocks: an unaccepted optional proposal is not a pending write. This is not a document readiness verdict.
 */
export function readSourceMarkingProposal(
  view: NativeSourceMarkingViewV3,
  currentBasis: EvaluationBasis | null | undefined,
): Finding | null {
  const basis = sourceMarkingEvaluationBasis(view);
  if (!basis || !sameBasis(basis, currentBasis) || view.proposed.outcome !== 'generated') return null;
  if (view.proposed.text === view.marking.text) return null;
  const { binding } = view;
  return {
    id: `proposal:${binding.chain_id}:${binding.source_id}:${binding.contribution_id}:${binding.scope_id}`,
    rule: { scheme: 'capco', predicate: 'proposed_portion_marking' },
    marking: { as_written: view.marking, shape: 'recognized' },
    says: { text: 'Marque proposes the complete marking for this portion.' },
    outcome: { kind: 'generated', result: { text: view.proposed.text } },
    needs_person: 'optional',
    blocks: 'never',
    evaluationBasis: basis,
  };
}
