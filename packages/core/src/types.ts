// SPDX-FileCopyrightText: 2026 Knitli Inc.
//
// SPDX-License-Identifier: AGPL-3.0-only

import type {
  NativeDocumentReadiness,
  NativeEnvelope,
  NativeNotice,
  NativeSemanticResultsEnvelope,
} from './native-wire.ts';
import type { NativeCabRequest } from './native-cab.ts';
import type { NativeSemanticResultsRequest } from './native-results.ts';

/**
 * The shapes the kit reads and keeps (docs/CONTRACT.md): what Marque emits,
 * the person's acts on it (src/state.ts), and what a host hands the kit.
 * Types only; nothing here runs.
 */

/* ── markings ────────────────────────────────────────────────────────── */
/** A typed region the engine couldn't identify, or a source concealed. A concealed region never
 *  carries characters. An unidentified token from the engine carries the letters as written in its
 *  `t` (MD-0051 in the engine: a marking that passes the gate is carried whole). */
export interface Mask {
  kind: 'concealed' | 'unidentified';
  /** [start, end) in UTF-8 bytes of the marking's text, as every span is. */
  span?: [number, number];
  /** A mask with no span is drawn at the end of this layer. */
  layer?: number;
  /** How many characters it stands for. */
  len?: number;
}

export interface Token {
  t: string;
  /** The vocabulary entry this token opens. */
  help?: string;
  /** A token that is only a mask: `{ t: '', mask }`. */
  mask?: Mask;
}

export interface Layer {
  tokens: Token[];
}

/** A marking as the engine emits it: layers and masks apply whole. */
export interface Marking {
  text: string;
  layers: Layer[];
  masks: Mask[];
}

/** What a caller may pass for a marking: the text, with or without the engine's layers and masks. */
export interface MarkingInput {
  text: string;
  layers?: Layer[];
  masks?: Mask[];
}

export type MarkingLike = string | MarkingInput;

/* ── what Marque says ────────────────────────────────────────────────── */
export interface Citation {
  source: string;
  section: string;
  page: number;
  /** The manual's words, verbatim. */
  short?: string | undefined;
}

export interface Says {
  text: string;
  template?: string;
  citation?: Citation | null;
  caveat?: string | null;
  /** Tokens in the marking with a help entry. */
  help?: string[];
}

export type Rung = 'quiet' | 'noticeable' | 'advisory' | 'action' | 'blocking';
export type NeedsPerson = 'none' | 'optional' | 'required';
export type Blocks = 'never' | 'finalize' | 'now';
/** The host's moment. Marque never knows it; 'finalize' and 'send' are the gate. */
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

/** One lawful reading of what the author meant, with the marking it produces. */
export interface Reading {
  asserts?: Record<string, unknown>;
  reading: string;
  result?: MarkingInput | null;
  changes?: string[];
}

export type OutcomeKind =
  | 'applied'
  | 'available'
  /** Marque's proposed result; the host writes it only when the person applies it. Never shown as applied. */
  | 'generated'
  | 'chosen_over'
  | 'choices'
  | 'needs_fact'
  | 'withheld'
  | 'covered_by'
  /** Only on a view: the person kept the marking as written. */
  | 'kept_as_written';

export interface Outcome {
  kind: OutcomeKind;
  result?: MarkingInput | null;
  because?: string | null;
  readings?: Reading[];
  reason?: string | null;
  /** The most restrictive form that keeps every stated equity: what happens if nobody answers. */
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
  /** The readings themselves, or 'outcome.readings' to take the finding's own. */
  options?: Reading[] | 'outcome.readings' | null;
  field?: AskField | null;
  free_answer?: boolean;
}

/* ── findings and artifacts ──────────────────────────────────────────── */
export interface Finding {
  id: string;
  rule: Rule;
  severity?: string;
  basis?: string;
  anchor?: Anchor;
  marking?: { as_written: MarkingInput | null; shape?: 'recognized' | 'absent' | (string & {}) };
  says: Says;
  outcome: Outcome;
  asks?: Asks | null;
  needs_person: NeedsPerson;
  blocks: Blocks;
  depends_on?: string[];
  evaluationBasis?: EvaluationBasis;
  scope?: string | null;
  seen?: boolean;
  // An artifact's own slots: never on a finding, so a finding and an artifact can be told apart by `kind`.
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

/** Exact inputs an evaluation and any act/preview are about (Fact contract §8). */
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
  /** Dependencies for fields/artifacts remain distinct even when the banner is unchanged. */
  artifactRevisions: Record<string, string>;
  /** The complete accepted hypothetical replacement set, keyed by its stable target. */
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
  /** The engine's semantic conclusion, independent of diagnostics and kit attention. */
  snapshotReady: boolean;
  /** A hypothetical joint evaluation; unavailable optional previews do not invalidate the base result. */
  jointPreview?: { status: 'complete' | 'unavailable'; basis: EvaluationBasis };
}

/** A field a person fills on an artifact (the authority block). */
export interface ArtifactField {
  state: 'known' | 'derived' | 'blank' | 'waiting';
  value?: string | null;
  source?: string | null;
  hint?: string | null;
  format?: string | null;
  waits_on?: string | null;
  /** On a view: the field as the lint gave it, so a later act is checked against that. */
  from?: string;
  /** Basis of this field result, independently staleable from a banner result. */
  evaluationBasis?: EvaluationBasis;
}

export interface DerivationStep {
  axis: string;
  inputs: string[];
  output: string;
  citation?: Citation | null;
}

/** A notice's typed content: not a marking. */
export type Content = Record<string, unknown>;
/** What Marque derived for an artifact: a marking, or typed content. */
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
  /** The value if a finding's alternative is taken, by finding id. */
  jointPreview?: { status: 'complete' | 'unavailable'; basis: EvaluationBasis; result?: DerivedValue };
  fields?: Record<string, ArtifactField>;
  seen?: boolean;
  // A finding's own slots: never on an artifact.
  rule?: undefined;
  marking?: undefined;
  outcome?: undefined;
  asks?: undefined;
  anchor?: undefined;
}

/* ── the kit's state (docs/CONTRACT.md §F.1) ─────────────────────────── */
export type Act = 'answered' | 'changed' | 'kept_as_written' | 'deferred' | 'declined';

/** What an act says: a reading picked, a value typed, an apply or removal, fields filled. */
export interface ActValue {
  reading?: Reading;
  index?: number;
  free?: string;
  apply?: boolean;
  remove?: boolean;
  fields?: Record<string, string>;
}

/** A protocol handle carried by an act when the caller actually knows it. */
export interface ActHandle {
  chain: string;
  serial: number;
}

/** Typed context retained with a caller-owned append. Missing fields stay unknown. */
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

/** An immutable request to append one act. `requestId` is its retry/idempotency key. */
export interface ActAppendRequest {
  requestId: string;
  /** The kit's finding/artifact id; absent only when the caller has no such mapping. */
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

/** A rejected append remains outside the ordered log, with the original request intact. */
export interface PendingAct extends ActAppendRequest {
  sequence: null;
  state: 'pending_sequence';
  reason: ActAppendRefusal;
}

/** A durably captured request whose host append has not yet returned a disposition. */
export interface StagedAct extends ActAppendRequest {
  sequence: null;
  state: 'staged';
}

export type PendingAppend = PendingAct | StagedAct;

export interface ActHistoryCoverage {
  state: 'complete' | 'partial' | 'unavailable';
  /** The declared sequence interval covered by this history lane; null means known empty. */
  sequenceRange: [number, number] | null;
}

export type AppendActResult =
  | { status: 'committed'; state: State; entry: LogEntry; replayed: boolean }
  | { status: 'refused'; reason: ActAppendRefusal; state: State; pending?: PendingAct };

/** A committed act notification; retries identify the same durable entry and host write intent. */
export interface ActChangeNotice {
  id: string;
  act: Act;
  value: ActValue | null;
  requestId: string;
  entry: LogEntry;
  replayed: boolean;
}

/** What an act was about when it was taken: markings, rule and place, never body text. */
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
  /** One-based protocol sequence. Legacy JSON may omit the separate sequence frontier. */
  sequence: number;
  /** Present on entries created by the checked append transition; absent on legacy rows. */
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
  /** How many log lines the current lint already reflects. */
  linted?: number;
  /** Last issued protocol sequence, independent of retained log length. Missing in legacy JSON. */
  actSequence?: number;
  /** Coverage is separate from the issuance frontier and must not be inferred from `log.length`. */
  actHistoryCoverage?: ActHistoryCoverage;
  /** Durably staged or refused requests; never included in `log` or engine history. */
  pendingAppends?: PendingAppend[];
}

/** What view() adds: the person's acts overlaid. Every slot is optional, so Marque's own finding is a view too. */
export interface Overlay {
  seen?: boolean;
  /** The act still in force. */
  person?: LogEntry | null;
  /** Every act on this id, for the audit. */
  history?: LogEntry[];
  /** The lint dropped the person's last act: it was taken on another finding. */
  stale?: boolean;
  overridden?: boolean;
  /** The question an answer settled. */
  asked?: Asks | null | undefined;
  deferred?: 'deferred' | 'declined';
  /** The artifacts a decision here moves, by kind. */
  moves?: ArtifactKind[];
  /** An artifact act waiting for the host to write it. */
  applying?: boolean;
}

export type FindingView = Finding & Overlay;
export type ArtifactView = Artifact & Overlay;
/** Either thing a person can act on. */
export type Subject = FindingView | ArtifactView;

/** Acts on an id the latest lint no longer lists: kept for the receipt. */
export interface Withdrawn {
  id: string;
  about: Snapshot | undefined;
  history: LogEntry[];
  /** What the last act wrote still stands in the text, so it can be taken back. */
  written?: true;
}

export interface DocumentState {
  /** Legacy presentation ids are retained for cards; never used as readiness authority. */
  blocking: string[];
  evaluation?: Evaluation;
  /** A CAB-only native evaluation cannot authorize whole-document readiness. */
  native_evaluation?: NativeEnvelope | undefined;
  /** Source-free native result rows disclosed for one host grant only. */
  native_semantic_results?: NativeSemanticResultsEnvelope | undefined;
  /**
   * The engine's verdict for the whole document (`parseNativeDocumentReadinessJson`). When present,
   * `effectiveReady` reads its status in place of `evaluation` and checks currentness against its basis.
   */
  native_document_readiness?: NativeDocumentReadiness | undefined;
  artifacts: ArtifactView[];
  pending?: string[];
  /** Accepted physical changes remain host-confirmation obligations after a re-lint. */
  awaitingWrites?: string[];
  withdrawn?: Withdrawn[];
  /** Ids of findings settled by a correction whose text still stands: the host can put back what it replaced. */
  written?: string[];
  /** Read-only, content-free evidence retained by the ordinary lint projection. */
  intake?: DocumentIntake;
}

/** A transformation the engine recorded while inspecting source bytes. */
export type TransformationKind = 'normalized_ascii_case' | 'missing_opening_delimiter_at_boundary';

export interface PerformedTransformation {
  kind: TransformationKind;
  /** Original UTF-8 byte range, including zero-width insertion points. */
  span: [number, number];
  /** Index of the source candidate that owns the operation. */
  observation: number;
}

/** The ordinary lint projection's bounded transformation receipt fields. */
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

/** Minimal candidate ownership reference used to validate read-only receipts. */
export interface IntakeCandidateReference {
  observation: number;
  span: [number, number];
  kind?: string;
  outcome?: string;
  /** The admitted common level; `r` is foreign Restricted, not a US ladder level. */
  hypothesis?: { kind: 'classification'; classification: string } | null;
  /** A typed reason or lexical fact. Source bytes and owner-code values are not part of this projection. */
  reason?: string | null;
  evidence?: IntakeCandidateEvidence[];
  /** Candidate's source contribution group; not a source identity or owner value. */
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

/** The engine's document, or a view of it (docView). */
export interface Doc {
  schema?: string;
  note?: string;
  source?: unknown;
  findings: FindingView[];
  document: DocumentState;
}

/* ── vocabulary and manual ───────────────────────────────────────────── */
export interface HelpEntry {
  code?: string;
  short?: string | null;
  long?: string | null;
  /** "§H.8 p145" */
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

/** The engine's vocab JSON. */
export interface Vocab {
  schema?: string;
  note?: string;
  version?: { ismcat?: string; help?: string };
  trigraphs?: Trigraph[];
  tetragraphs?: Tetragraph[];
  help?: Record<string, HelpEntry>;
}

/** The cited sections of the manual, sliced at build. */
export interface Manual {
  schema?: string;
  note?: string;
  source?: string;
  sections: { section: string; title: string; pages: [number, number]; text: string }[];
}

/* ── the host ────────────────────────────────────────────────────────── */
export type HelpRequest =
  | { kind: 'why'; finding: FindingView; rung: Rung; anchor: HTMLElement }
  | { kind: 'why' | 'derivation'; artifact: ArtifactView; anchor: HTMLElement }
  | { kind: 'citation'; citation: Citation; anchor: HTMLElement }
  | { kind: 'token'; code: string; anchor: HTMLElement }
  | { kind: 'section'; citation: Citation; plain?: string | null };

/** A token the theme gate rejected. */
export interface Rejected {
  token: string;
  measured: number;
  floor: number;
  /** Whether the shipped value could be put back. */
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

/** The thing the kit never decides. Every callback is optional; a missing one makes its control inert, not absent. */
/** Host-issued display for one act at a particular current disclosure revision. */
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
/** `insert` an official text, an answer the person typed (`answered`), or `declined`: "Not my call". An answer
 *  or a decline changes nothing in the document, so the engine still asks until the text is there. */
export type NoticeRequest =
  | { act: 'insert' | 'answered'; notice: NativeNotice; text: string }
  | { act: 'declined'; notice: NativeNotice };

export interface Host {
  /** Independently supplied current scope for the read-only native CAB result. */
  nativeCabRequest?: NativeCabRequest | undefined;
  /** Independently supplied current host context and result-specific disclosure grant. */
  nativeSemanticResultsRequest?: NativeSemanticResultsRequest | undefined;
  /** The host's current viewer/disclosure revision, independently of any historical payload. */
  currentDisclosureRevision?: string | undefined;
  historyDisclosure?: HistoryDisclosure | undefined;
  moment?: Moment | undefined;
  engine?: EngineState | undefined;
  readOnly?: boolean | undefined;
  /** Host-measured current outgoing source/context/policy basis. It cannot repair an incomplete evaluation. */
  currentBasis?: EvaluationBasis | undefined;
  /** Required writes/placements for this operation, supplied by the host. */
  requiredWrites?: string[] | undefined;
  requiredAcceptanceChecks?: string[] | undefined;
  /** Host-confirmed writes and named acceptance checks for this exact current basis. */
  confirmedWrites?: string[] | undefined;
  /** Each check value is its host acknowledgement token bound to this current basis. */
  acceptanceChecks?: Record<string, string> | undefined;
  /** Known caller binding captured with an append request; unknown fields are omitted. */
  actBinding?: ActAppendBinding | undefined;
  vocab?: Vocab | undefined;
  /** Under the width floor: rows only. */
  narrow?: boolean | undefined;
  /** The id whose card is open. */
  open?: string | null | undefined;
  /** What the pane shows once anything is done: the findings, or the History of acts (MD-0024). */
  tab?: Tab | undefined;
  /** The person's acts, oldest first. History lists them; without any, there are no tabs. */
  log?: readonly LogEntry[] | undefined;
  onAct?: (f: Subject, act: Act, value?: ActValue | null) => void;
  /** Put back what a correction replaced, once its finding is gone (`Withdrawn.written`). `mount()` sets it. */
  onTakeBack?: ((x: Withdrawn) => void) | undefined;
  onHelp?: (req: HelpRequest) => void;
  onJump?: (f: Subject) => void;
  onOpen?: (f: Subject | null) => void;
  onTab?: (tab: Tab) => void;
  onGate?: () => void;
  /** From the pane's button (its element), or a code picked in the lookup. */
  onLookup?: (target: HTMLElement | string) => void;
  onReceipt?: () => void;
  /** What the person did about a warning or notice. On `insert` the host places the text and gets a fresh verdict. */
  onNotice?: (request: NoticeRequest) => void;
  onRetry?: () => void;
  onReport?: () => void;
  onClose?: () => void;
  /** The committed entry and retry key let the host resume its durable pending write, including after replay. */
  onChange?: (state: State, act: ActChangeNotice | null) => void;
  /**
   * The host must durably stage this exact request before attempting append. Persist the checked result;
   * commits also persist a recoverable host-write intent before acknowledgement.
   */
  onAppend?: (request: ActAppendRequest) => Promise<AppendActResult>;
  onTheme?: (report: ThemeReport | null) => void;
}
