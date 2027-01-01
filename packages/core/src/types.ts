// SPDX-FileCopyrightText: 2026 Knitli Inc.
//
// SPDX-License-Identifier: AGPL-3.0-only

import type { NativeDocumentReadiness, NativeNotice } from './native-wire.ts';

export interface Mask {
  kind: 'unidentified';
  span?: [number, number];
  layer?: number;
  len?: number;
}

export interface Token {
  t: string;
  help?: string;
  mask?: Mask;
}

export interface Layer {
  tokens: Token[];
}

export interface Marking {
  text: string;
  layers: Layer[];
  masks: Mask[];
}

export interface MarkingInput {
  text: string;
  layers?: Layer[];
  masks?: Mask[];
}

export type MarkingLike = string | MarkingInput;

export interface Citation {
  source: string;
  section: string;
  page?: number | undefined;
  short?: string | undefined;
}

export interface Says {
  text: string;
  heading?: string | undefined;
  template?: string;
  citation?: Citation | null;
  caveat?: string | null;
  help?: string[];
}

export type Rung = 'quiet' | 'noticeable' | 'advisory' | 'action' | 'blocking';
export type NeedsPerson = 'none' | 'optional' | 'required';
export type Blocks = 'never' | 'finalize' | 'now';
export type Moment = 'editing' | 'finalize' | 'send' | (string & {});

export interface Anchor {
  kind: 'span' | 'portion' | 'page' | 'document' | 'bundle';
  span?: [number, number];
  portion?: number;
  page?: number;
}

export interface Rule {
  scheme: string;
  predicate: string;
}

export interface Reading {
  asserts?: Record<string, unknown>;
  reading: string;
  result?: MarkingInput | null;
  changes?: string[];
}

export type OutcomeKind =
  | 'applied'
  | 'available'
  | 'generated'
  | 'chosen_over'
  | 'choices'
  | 'needs_fact'
  | 'withheld'
  | 'covered_by'
  | 'kept_as_written';

export interface Outcome {
  kind: OutcomeKind;
  result?: MarkingInput | null;
  because?: string | null;
  readings?: Reading[];
  reason?: string | null;
  fallback?: { result: MarkingInput; basis?: string } | null | undefined;
  covered_by?: string | null;
}

export interface AskField {
  type: 'marking' | (string & {});
  format?: string | null;
  hint?: string | null;
  waits_on?: string | null;
}

export interface Asks {
  kind: string;
  text: string;
  options?: Reading[] | 'outcome.readings' | null;
  field?: AskField | null;
  free_answer?: boolean;
}

export interface Finding {
  id: string;
  rule: Rule;
  severity?: string;
  basis?: string;
  anchor?: Anchor;
  also_at?: readonly Anchor[];
  marking?: { as_written: MarkingInput | null; shape?: 'recognized' | 'absent' | (string & {}) };
  says: Says;
  outcome: Outcome;
  asks?: Asks | null;
  needs_person: NeedsPerson;
  blocks: Blocks;
  can_keep_level?: boolean;
  depends_on?: string[];
  evaluationBasis?: EvaluationBasis;
  scope?: string | null;
  seen?: boolean;
  kind?: undefined;
  state?: undefined;
  derived_value?: undefined;
  placement?: undefined;
  fields?: undefined;
  derivation?: undefined;
}

export type ArtifactKind = 'front_marking' | 'authority_block' | (string & {});
export type ArtifactState =
  | 'present'
  | 'absent_not_required'
  | 'absent_but_required'
  | 'present_not_required'
  | 'present_not_canonical';

export interface EvaluationBasis {
  sourceRevisions: Record<string, string>;
  selectionRevision: string;
  relationshipRevision: string;
  contextRevision: string;
  policyRevision: string;
  declarationsRevision: string;
  scope: string;
  operation: string;
  evaluationContextRevision: string;
  targetProfile: string;
  questionRevisions: Record<string, string>;
  artifactRevisions: Record<string, string>;
  replacements: Record<string, HypotheticalReplacement>;
}

export type HypotheticalReplacement =
  | { kind: 'reading'; reading: Reading }
  | { kind: 'free_answer'; value: string }
  | { kind: 'artifact_field'; field: string; value: string }
  | { kind: 'artifact'; action: 'apply' | 'remove' };

export interface RequirementStatus {
  id: string;
  status: 'unmet' | 'satisfied' | 'permitted' | 'unavailable';
  mandatory: boolean;
  scope: string;
  evidence?: string[];
  nextAction?: string;
}

export interface Evaluation {
  basis: EvaluationBasis;
  completion: 'complete' | 'incomplete' | 'unavailable';
  requirements: RequirementStatus[];
  snapshotReady: boolean;
  jointPreview?: { status: 'complete' | 'unavailable'; basis: EvaluationBasis };
}

export interface ArtifactField {
  state: 'known' | 'derived' | 'blank' | 'waiting';
  value?: string | null;
  source?: string | null;
  hint?: string | null;
  format?: string | null;
  waits_on?: string | null;
  from?: string;
  instead_of?: string;
  choices?: FieldChoice[];
  evaluationBasis?: EvaluationBasis;
}

export interface FieldChoice {
  write: string;
  label: string;
  summary: string;
  full_text: string;
  source: string;
}

export interface DerivationStep {
  axis: string;
  inputs: string[];
  output: string;
  citation?: Citation | null;
}

export type Content = Record<string, unknown>;
export type DerivedValue = MarkingLike | Content;

export interface Artifact {
  id: string;
  kind: ArtifactKind;
  scope?: string | null;
  state: ArtifactState;
  fixability?: 'fixable' | 'flag_only' | (string & {});
  placement?: string | null;
  derived_value?: DerivedValue | null;
  says: Says;
  derivation?: DerivationStep[];
  needs_person: NeedsPerson;
  blocks: Blocks;
  depends_on?: string[];
  evaluationBasis?: EvaluationBasis;
  jointPreview?: { status: 'complete' | 'unavailable'; basis: EvaluationBasis; result?: DerivedValue };
  fields?: Record<string, ArtifactField>;
  seen?: boolean;
  rule?: undefined;
  marking?: undefined;
  outcome?: undefined;
  asks?: undefined;
  anchor?: undefined;
}

export type Act = 'answered' | 'changed' | 'kept_as_written' | 'deferred' | 'declined';

export interface ActValue {
  reading?: Reading;
  index?: number;
  free?: string;
  apply?: boolean;
  remove?: boolean;
  fields?: Record<string, string>;
}

export interface ActHandle {
  chain: string;
  serial: number;
}

export interface ActAppendBinding {
  documentId?: string;
  chain?: string;
  subject?: ActHandle;
  question?: ActHandle;
  questionRevision?: number;
  resultRevision?: number;
  payloadRef?: string;
  sourceRevisions?: string[];
  basis?: EvaluationBasis;
  basisRef?: string;
  supersedes?: string | null;
  takesBack?: string | null;
}

export interface ActAppendRequest {
  requestId: string;
  id?: string;
  act: Act;
  value: ActValue | null;
  at?: string;
  about?: Snapshot;
  binding?: ActAppendBinding;
}

export type ActAppendRefusal =
  | 'sequence-exhausted'
  | 'missing-frontier'
  | 'missing-coverage'
  | 'history-incomplete'
  | 'invalid-frontier'
  | 'missing-target'
  | 'request-id-conflict'
  | 'undisclosed-marking';

export interface PendingAct extends ActAppendRequest {
  sequence: null;
  state: 'pending_sequence';
  reason: ActAppendRefusal;
}

export interface StagedAct extends ActAppendRequest {
  sequence: null;
  state: 'staged';
}

export type PendingAppend = PendingAct | StagedAct;

export interface ActHistoryCoverage {
  state: 'complete' | 'partial' | 'unavailable';
  sequenceRange: [number, number] | null;
}

export type AppendActResult =
  | { status: 'committed'; state: State; entry: LogEntry; replayed: boolean }
  | { status: 'refused'; reason: ActAppendRefusal; state: State; pending?: PendingAct };

export interface ActChangeNotice {
  id: string;
  act: Act;
  value: ActValue | null;
  requestId: string;
  entry: LogEntry;
  replayed: boolean;
}

export interface Snapshot {
  rule: string | null;
  anchor?: Anchor | undefined;
  kind?: string | undefined;
  as_written: string | null;
  result: string | null;
  marking?: MarkingInput;
  result_marking?: MarkingLike;
  content?: string;
  placement?: string | null;
  scope?: string | null;
  outcome?: Outcome;
  asks?: Asks | null;
  needs_person: NeedsPerson;
  blocks: Blocks;
  state?: ArtifactState;
  fields?: Record<string, ArtifactField>;
  evaluationBasis?: EvaluationBasis;
}

export interface LogEntry {
  sequence: number;
  requestId?: string;
  id: string;
  act: Act;
  value: ActValue | null;
  at: string;
  about?: Snapshot;
  binding?: ActAppendBinding;
}

export interface State {
  log: LogEntry[];
  seen: { id: string; result: string | null }[];
  linted?: number;
  actSequence?: number;
  actHistoryCoverage?: ActHistoryCoverage;
  pendingAppends?: PendingAppend[];
}

export interface Overlay {
  seen?: boolean;
  person?: LogEntry | null;
  history?: LogEntry[];
  stale?: boolean;
  overridden?: boolean;
  asked?: Asks | null | undefined;
  deferred?: 'deferred' | 'declined';
  moves?: ArtifactKind[];
  applying?: boolean;
}

export type FindingView = Finding & Overlay;
export type ArtifactView = Artifact & Overlay;
export type Subject = FindingView | ArtifactView;

export interface Withdrawn {
  id: string;
  about: Snapshot | undefined;
  history: LogEntry[];
  written?: true;
}

export interface DocumentState {
  blocking: string[];
  evaluation?: Evaluation;
  native_document_readiness?: NativeDocumentReadiness | undefined;
  artifacts: ArtifactView[];
  pending?: string[];
  awaitingWrites?: string[];
  undone?: string[];
  withdrawn?: Withdrawn[];
  written?: string[];
  intake?: DocumentIntake;
}

export type TransformationKind =
  | 'normalized_ascii_case'
  | 'missing_opening_delimiter_at_boundary'
  | 'missing_list_separator';

export interface PerformedTransformation {
  kind: TransformationKind;
  span: [number, number];
  observation: number;
}

export type IntakeStatus = 'complete' | 'partial' | 'refused' | 'unavailable';
export type IntakeResource =
  | 'input_bytes'
  | 'input_records'
  | 'input_members'
  | 'items'
  | 'support_edges'
  | 'work'
  | 'retained_bytes'
  | 'output_bytes';

export interface IntakeCandidateReference {
  observation: number;
  span: [number, number];
  kind?: string;
  outcome?: string;
  hypothesis?: { kind: 'classification'; classification: string } | null;
  reason?: string | null;
  evidence?: IntakeCandidateEvidence[];
  source_group?: number | null;
}

export type IntakeForeignSystem = 'fgi' | 'joint';
export type IntakeForeignClassificationLevel = 'unclassified' | 'confidential' | 'secret' | 'top_secret' | 'restricted';
export type IntakeForeignOwnerCategory =
  | 'fgi_ownership'
  | 'fgi_unregistered_ownership'
  | 'joint_ownership'
  | 'joint_unregistered_ownership';

export type IntakeCandidateEvidence =
  | {
      kind: 'known_lexical_token';
      span: [number, number];
      polarity: 'supports';
      category: 'classification';
      system: IntakeForeignSystem;
      level: IntakeForeignClassificationLevel;
    }
  | {
      kind: 'known_lexical_token';
      span: [number, number];
      polarity: 'supports';
      category: IntakeForeignOwnerCategory;
    }
  | {
      kind: 'unresolved_owner' | 'unexamined_control_token';
      span: [number, number];
      polarity: 'opposes_well_formedness';
    }
  | { kind: 'known_classification_lexeme' | 'known_no_foreign_control'; span: [number, number]; polarity: 'supports' };

export type IntakeSemanticValue =
  | { kind: 'classification'; classification: string }
  | { kind: 'receive' | 'show' | 'unknown_audience_member' | 'known_empty_foreign_receive' }
  | { kind: 'no_foreign' }
  | { kind: 'originator_controlled' };

export interface IntakeSourceOccurrence {
  index: number;
  source_group: number;
  span: [number, number];
  outcome: string;
  value: IntakeSemanticValue | null;
  reason?: string;
}

export interface IntakeSemanticClaim {
  occurrence: number;
  value: IntakeSemanticValue;
}

export type IntakeAudienceClaim = {
  claim: number;
  source_group: number;
} & (
  | { kind: 'receive' | 'show'; member: string }
  | { kind: 'unknown_member' | 'known_empty_foreign_receive'; member: null }
) &
  (
    | { support: 'authored' | 'rel_receive_implies_show' | 'eyes_receive_implies_show'; occurrence: number }
    | { support: 'implied_usa' | 'examined_absence'; occurrence: null }
  );

export interface IntakeAudienceEvidence {
  status: 'complete' | 'partial' | 'unavailable' | (string & {});
  assertion_count?: number;
  assertion_count_emitted?: number;
  claim_count?: number;
  claim_count_emitted?: number;
  assertions?: unknown[];
  claims?: IntakeAudienceClaim[];
}

export interface DocumentIntake {
  status: IntakeStatus | (string & {});
  transformation_count?: number;
  transformations?: PerformedTransformation[];
  candidate_inventory_status?: IntakeStatus | (string & {});
  scope_inventory_status?: IntakeStatus | 'incomplete' | (string & {});
  policy_facet_status?: string;
  candidate_count?: number;
  candidate_count_emitted?: number;
  candidate_count_examined?: number;
  candidate_count_unexamined?: number;
  source_group_count?: number;
  source_group_count_total?: number;
  source_occurrence_count?: number;
  source_occurrence_count_emitted?: number;
  source_occurrences?: IntakeSourceOccurrence[];
  claim_count?: number;
  claim_count_emitted?: number;
  claims?: IntakeSemanticClaim[];
  audience_evidence?: IntakeAudienceEvidence;
  candidates?: IntakeCandidateReference[];
  projection_cutoff?: { phase?: string | null; resource?: IntakeResource | (string & {}) | null } | null;
}

export interface AnswerSession {
  classifier_id?: string;
  engine_version?: string;
}

export interface Doc {
  schema?: string;
  note?: string;
  source?: unknown;
  session?: AnswerSession;
  findings: FindingView[];
  document: DocumentState;
}

export interface HelpEntry {
  code?: string;
  short?: string | null;
  long?: string | null;
  citation?: string | null;
  examples?: { form: string; kind: string }[];
  plain?: string | null;
  tips?: string[];
  sponsor?: string | null;
  policy_basis?: string | null;
}

export interface Trigraph {
  code: string;
  name: string;
}

export interface Tetragraph {
  code: string;
  name: string;
  decomposable?: boolean;
  members?: string[];
}

export interface Vocab {
  schema?: string;
  note?: string;
  version?: { ismcat?: string; help?: string };
  trigraphs?: Trigraph[];
  tetragraphs?: Tetragraph[];
  help?: Record<string, HelpEntry>;
}

export interface Manual {
  schema?: string;
  note?: string;
  source?: string;
  sections: { section: string; title: string; pages: [number, number]; text: string }[];
}

export type HelpRequest =
  | { kind: 'why'; finding: FindingView; rung: Rung; anchor: HTMLElement; brief?: boolean }
  | { kind: 'why' | 'derivation'; artifact: ArtifactView; anchor: HTMLElement }
  | { kind: 'citation'; citation: Citation; anchor: HTMLElement }
  | { kind: 'token'; code: string; anchor: HTMLElement }
  | { kind: 'section'; citation: Citation; plain?: string | null };

export interface Rejected {
  token: string;
  measured: number;
  floor: number;
  fallback: boolean;
}

export interface ThemeReport {
  checked: number;
  rejected: Rejected[];
  width: number;
  narrow: boolean;
}

export type Tab = 'findings' | 'history';

export type EngineState = 'ok' | 'checking' | 'failed' | (string & {});

export interface HistoryDisclosure {
  documentId: string;
  chain: string;
  basis: EvaluationBasis;
  disclosureRevision: string;
  entries: Array<
    { requestId: string; sequence: number; subjectId: string } & (
      | { status: 'unavailable' }
      | { status: 'available'; text?: string; marking?: MarkingLike }
    )
  >;
}
export type NoticeRequest =
  | { act: 'insert' | 'answered'; notice: NativeNotice; text: string }
  | { act: 'declined'; notice: NativeNotice };

export interface Host {
  currentDisclosureRevision?: string | undefined;
  historyDisclosure?: HistoryDisclosure | undefined;
  moment?: Moment | undefined;
  engine?: EngineState | undefined;
  readOnly?: boolean | undefined;
  currentBasis?: EvaluationBasis | undefined;
  requiredWrites?: string[] | undefined;
  requiredAcceptanceChecks?: string[] | undefined;
  confirmedWrites?: string[] | undefined;
  acceptanceChecks?: Record<string, string> | undefined;
  actBinding?: ActAppendBinding | undefined;
  vocab?: Vocab | undefined;
  narrow?: boolean | undefined;
  brief?: boolean | undefined;
  open?: string | null | undefined;
  tab?: Tab | undefined;
  log?: readonly LogEntry[] | undefined;
  onAct?: (f: Subject, act: Act, value?: ActValue | null) => void;
  onTakeBack?: ((x: Withdrawn) => void) | undefined;
  onHelp?: (req: HelpRequest) => void;
  onJump?: (f: Subject) => void;
  onOpen?: (f: Subject | null) => void;
  onTab?: (tab: Tab) => void;
  onGate?: () => void;
  onLookup?: (target: HTMLElement | string) => void;
  onReceipt?: () => void;
  onNotice?: (request: NoticeRequest) => void;
  onRetry?: () => void;
  onReport?: () => void;
  onClose?: () => void;
  onChange?: (state: State, act: ActChangeNotice | null) => void;
  onAppend?: (request: ActAppendRequest) => Promise<AppendActResult>;
  onTheme?: (report: ThemeReport | null) => void;
}
