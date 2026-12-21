<!--
SPDX-FileCopyrightText: 2026 Knitli Inc.

SPDX-License-Identifier: AGPL-3.0-only
-->


# The finding contract

All documents and markings in this repo are fictional examples.

The shape of a finding the kit consumes and the engine builds to. Each slot has a definition, a note on what the lint wire carries now, who supplies it (M = Marque, K = kit, H = host) and who reads it (U = shown to the person, (U) = on request, I = integrator only). Engine-side asks that fall out of this are tracked internally.

_Design specification for @knitli/marque-kit. Edit here._

**Adoption and migration status:** the readiness model was adopted on 14 November 2026. Coordinated contract/runtime migration across engine, kit and internal callers remains pending; this document states the target and does not claim end-to-end conformance.


---

## The finding — the shape the kit consumes, and the engine builds to
Marque emits semantics: what it saw, said, did, asks, and whether a person is needed. The kit derives the rung and keeps the host's state. Each row says where its value comes from today. Shown for the JOINT case.


### A · Identity and place
**id**
Stable across re-lints while the marking and its place survive. The key for host state, deferrals, and withdrawing a stale question.
Not yet emitted: findings are keyed by rule + span, and spans move with every keystroke above them.
_M · I_
**rule**
**severity**
**basis**
Severity describes diagnostic seriousness and does not determine attention or readiness. basis is a tone switch: system_ideal means Marque is being better than the rule that bound the author, and the card never frames it as their error.
Today: rule · severity · basis, as is.
_M · I_
**anchor**
{ kind: span | portion | page | document | bundle, span?, portion? } — the thing that owns the requirement. A missing mark anchors to its portion; a CAB to the document; a correction to its span.
Not yet emitted in this shape: span + candidate_span on findings; scope + an optional span on document artifacts. Same facts, two shapes.
_M · I_
**marking**
**.as_written**
**.shape**
(//JOINT S AUS GBR//REL TO USA, GBR)
The recognized marking, in full; a masked shape where parts are unrecognized. Marque says it, so every surface shows the same thing. Not yet emitted: today the host reads the span itself.
_M · U_

The host supplies concealment as typed masks. A span covers UTF-8 bytes in the supplied marking text. An inline mask occupies a position among already disclosed tokens. A concealed inline mask carries no source characters. An unidentified inline mask from the engine carries the letters as written in its `t`, because a marking that passes Marque's gate is carried whole (engine MD-0051); the kit shows those letters marked as not identified, and draws underscores only for an unidentified mask with no letters or one a host span covers. The renderer and action snapshots use the same disclosure projection. If inline masks cannot be bound to the supplied text, the kit displays the supplied mask types and withholds the ambiguous text.

### B · What Marque says
**says.text**
**says.template**
This marking can't be right as written: a joint marking always includes the U.S., and every joint producer must be able to receive it.
One plain sentence from a closed template; judges the text, never the person. The template is the kit's styling and grouping key. Today: message.text · message.template, as is.
_M · U_
**says.citation**
**says.caveat**
says.help[]
CAPCO-2016 §H.3 · p. 57
Typed citation → the chip. The ISM caveat, when present, must show. help[] lists which tokens in the marking have help entries — the tooltip hooks. Today: citation · caveat as is; help lives on a separate vocab endpoint.
_M · (U) · I_

### C · What Marque did, or could
Marque reports the supported semantic result, possible readings, proposed changes and unresolved requirements. A finding's `outcome.kind` is explanatory; it never grants or denies readiness by itself.

Preserve `available`, `chosen_over`, `choices`, `needs_fact`, `withheld` and `covered_by` where their meaning is clear. The engine-side `applied` label must distinguish a selected/proposed result from a host write. `generated` is Marque's proposed result: the person may apply it, the host writes it, and it is never shown as applied (MD-0004). `chosen_over` names the outcome a condition-dependent result was chosen over. Reserve `applied` and `completed` for host-confirmed actions represented in kit/host state and verified against a fresh evaluation. Update producers and consumers together.

Every offered reading carries its assertions, rendered result and changed layers/axes. Keep an authored reading distinct from a synthesized protective fallback. A fallback may be a permitted disposition for the operation while leaving author intent unresolved; it is not evidence that the author asserted it. Previews are hypothetical evaluations and do not enter the source record or clear blockers.
_M · U · I_

### D · What Marque asks, and of whom
**asks.kind**, **asks.text**, **asks.options[]**, **asks.field**
ownership — “Who collected or produced this information?” — options are the readings above; or a field to fill (a date). The kit always offers a free answer and “Not my call.” The question is semantic — the fact Marque lacks — so Marque writes it.
_M · U_

**needs_person** and **blocks** are separate engine statements. `needs_person` controls the person-facing rung together with the host's moment. `blocks` says whether an unmet semantic requirement prevents the requested operation. Neither is derived from severity or `outcome.kind`. Each blocker identifies its requirement, scope, supporting evidence or incompleteness, and an acceptable next action. A blocker may have `needs_person=none` when automatic host work can discharge it. A weak suspicion may need a person while `blocks=never`; failed or incomplete examination cannot establish readiness.
_M · I_

**depends_on[]** lists findings whose answer may change this finding's value. Artifact/field dependencies remain represented even when the banner does not change.
_M · I_

The kit never drops a blocker because an overlay changed `needs_person` to `none`. Seeing, deferring, declining, answering, keeping text or hiding a card cannot clear an engine blocker. A pending answer may change a hypothetical result, but the blocker remains until a complete current evaluation confirms the requirement is satisfied or permissibly disposed.

### E · The document, per lint
The document envelope reports readiness and blockers for one evaluated snapshot. It identifies enough context to tell whether the evaluation applies to the host's current outgoing revision, selected scope and policy, and states whether examination completed. A missing envelope, truncated/partial response, stale revision, missing required scope or absent completeness signal is **not ready**; an empty blocker list cannot stand in for an evaluation.

Engine snapshot readiness is true only when evaluation completed and no applicable mandatory requirement remains unsatisfied. A permitted fallback may satisfy a requirement without settling intent; retain that question and uncertainty separately.

Kit/host effective readiness is true only when snapshot readiness is current, required and accepted writes/placements are confirmed, no accepted change awaits application or evaluation, and named host acceptance checks pass. An unaccepted optional proposal is not a pending write. A selected result awaiting a required write is generated, not applied. A host write does not clear the blocker until a fresh evaluation confirms the current result. Partial updates may refresh displayed findings but cannot establish readiness or confirm unreturned scope.

Exact field names/layout and revision-token representation remain implementation choices under the selected Fact contract. Artifact rows and blocker reasons come from the same semantic evaluation, not from whether a row happens to be present in a projection.
_M · U · I_

The ordinary lint's bounded `document.intake` projection may carry candidate classification, scoped typed evidence and explicit coverage. The existing source-receipt view can show the recognized classification and an unresolved-owner state; it never renders source bytes or owner codes. Inventory completeness describes what was projected, not resolved ownership or document readiness. Only the current evaluation authorizes a readiness claim.
_M · U · I_

### F · Never on Marque's wire — the kit's state, keyed by id
**applied**
**completed**
**deferred_to**
**answered**
**seen**
identified
generated
**applied**
**completed**
ready
Interaction state is persisted by the host. Identified and generated come from Marque; applied, completed, deferred and seen are host state. Snapshot readiness is Marque's conclusion for a complete evaluation; effective readiness also requires current outgoing state and confirmed host work.
_K · H · I_
**attention**
**action**
action required = needs_person × blocks × the host's moment × kit interaction state. DERIVATION.md specifies the rung function.
Answer
Ask me at finalize
Actions follow semantic asks, proposal eligibility and host state. An outcome label alone never authorizes a write.
_K · U_

### F.1 · The host loop — how acts reach the document

The kit captures; the host transaction appends and writes; Marque re-lints. `packages/core/src/state.ts` and `mount()` in `packages/kit/src/render.ts` implement the interaction loop; `packages/core/test/state.test.ts` records its examples. Readiness migration is pending as stated above.

**Historical markings and answers.** History and receipts show the act and its time. An installation can supply a current display for its details through `historyDisclosure`. Each display belongs to one request, sequence and subject in the active document and chain. Its evaluation basis and viewer disclosure revision must match the host’s current values. The kit withholds the payload on missing, stale or conflicting evidence, including for withdrawn findings. The authenticated workspace keeps the original audit record.

**The state.** Plain JSON persisted by the trusted host workspace: `{ log, seen, linted, actSequence, actHistoryCoverage, pendingAppends }`. This is private interaction history. It does not go into document metadata, a seal, or a portable sidecar.
- `log` is append-only: `{ sequence, requestId, id, act, value, at, about, binding? }`. `sequence` is a checked, one-based protocol sequence; `actSequence` is the last issued sequence, not a count inferred from `log.length`. The first append after `empty()` is sequence 1. Each request has a stable `requestId`; retrying it after a lost acknowledgement returns its existing entry, while reusing the key for different request content is refused. `act` is one of `answered`, `changed`, `kept_as_written`, `deferred` or `declined`. A `changed` with a null value takes the last decision back to Marque's result. `about` snapshots what the act concerned: rule, place, marking as written, Marque's outcome and question. `binding` carries known subject/question/revision/payload/source/basis references. These store no document body text.
- `actHistoryCoverage` describes the ordered history lane independently of the issuance watermark. Before issuing a new sequence, the core verifies that a `complete` declaration matches every retained row in order; a declaration cannot hide a missing, duplicate or out-of-order row. Legacy state with no watermark or coverage remains unknown; partial/unavailable history, or coverage that stops before the watermark, cannot prove an absent request key was never committed. The kit replays an exact key it can uniquely prove from a retained valid row within the known frontier, even when other history is incomplete. For a new key, it retains the exact request in `pendingAppends`, outside `log` and outside the engine's ordered history, until the trusted store can establish complete authoritative request history.
- `pendingAppends` may contain a durably staged request (`state: staged`) or a refused unsequenced request (`state: pending_sequence`, with a reason). The host stages the exact request before attempting the append, then atomically consumes that staged row when it records a commit or refusal. The same request key may be retried after the owner repairs missing history or a malformed watermark; success removes that pending copy atomically with the new ordered entry. At `Number.MAX_SAFE_INTEGER`, the checked arithmetic refuses before history-shape checks: the request remains unsequenced, while the existing log, watermark and coverage stay unchanged; exhaustion is terminal for that chain. The pane skips terminal refusals when advancing to another staged request but keeps them visible. A new user action requires a new request key.
- The host's append transaction durably records the checked state and a separate pending physical-write intent before acknowledging a commit. The write intent is keyed to the committed request/entry and basis; it remains recoverable across reload until the host has actually acknowledged the write and a confirming current evaluation arrives. A replay does not add another log row, but notifies the host with the same request key and entry so its idempotent outbox can resume unfinished physical work.
- `seen` is `[{ id, result }]`. Seeing is tied to a result, so a new result under a stable id is unseen again.
- `linted` is how many log lines the current lint already reflects.

**The loop.**
1. The person acts. The host durably stages the immutable request and `requestId` before the kit invokes its atomic append port. A committed acknowledgement is accepted only if the returned entry exactly matches the request and the shared core validator confirms coherent ordered history; the pane never adopts malformed acknowledgement state or dispatches its write. It then calls `onChange(state, notice)` with the exact committed request key and entry; `notice.replayed` says whether this was an acknowledgement retry. The host resumes only still-pending work by that key. A refusal is retained for recovery but does not call the document-write path. `act` is null when only bookkeeping moved (seen or the checkpoint); persist the state either way.
2. The host writes what the act asks for. The kit never edits the document.
3. The host re-lints and calls `update({ doc, linted, seq })`. `linted` is `state.log.length` when that lint began, and `seq` is the host's request counter. A synchronous host can omit both. A response whose `linted` is behind the checkpoint, or whose `seq` is older than the last one shown, is stale and ignored. Updates with the same `seq` may deliver partial results followed by the rest; the checkpoint never moves back. Partial results may refresh findings but cannot establish readiness or confirm unreturned scope.

**Between steps 1 and 3**, accepted work that requires a write is generated, not applied (MD-0004).
- The card shows the answer as its headline, the marking it proposes, and “Waiting to be written” on an artifact.
- `document.pending` lists accepted writes awaiting application or confirming evaluation; effective readiness stays false while any remain. A valid answer that changes no physical text still needs engine evaluation of its assertions; a local overlay is not confirmation.
- The kit's projection merges its own outstanding work with incoming `document.pending` and `document.awaitingWrites`, preserving host-owned work. The host removes a pending item only after application and a confirming current evaluation; an awaiting-write token remains until that write is acknowledged and evaluated.
- Pending physical work includes an answer, override, artifact applied/removed, or take-back of an act already written. Taking back an act nobody wrote cancels it without a host write.
- A take-back of a written act reopens the finding from that act's snapshot: its question, readings and rung.

**After a complete current response for step 3**, engine findings and blockers are authoritative for that evaluated snapshot.
- Edits before the checkpoint no longer overlay, so a renewed question under the same id is open again.
- Overrides, deferrals and declines may continue to overlay presentation state where the engine has no corresponding act shape; they never erase a semantic blocker or count as a permitted disposition by themselves.
- An override holds only while the as-written marking and Marque's result still match its snapshot.
- Acts on ids the lint no longer lists move to `document.withdrawn` for the receipt, with their snapshots. They are never pending.

**Viewing and operative settings.** A basis field that only changes how the facts are shown is a viewing setting: today that is `targetProfile`, which carries the display form and the preservation posture (modernize or preserve). Every other field is operative: it can change what a marking must say (the ICD 710 setting, the production date or era, the deployment mode in `evaluationContextRevision`). Confirmation tokens and readiness are judged under the operative fields alone. So switching the display form to look at a document neither makes it ready nor takes readiness away, and a host's recheck made under another display form still confirms the write. Example: a 2012 memo is confirmed while shown modernized; the person switches to the preserve form to compare. The document stays ready. If the person instead turns the ICD 710 setting off, the basis changes and the confirmation must be made again. Question and finding currency still compare the whole basis.

A write-confirmation token is unavailable (`null`) when its evaluation basis contains a masked reading. In that case a required write or named acceptance check stays unconfirmed. The Word adapter also holds physical edits that would use a masked display as replacement text.

**Effective readiness** requires an affirmative complete/current engine snapshot with no mandatory blocker, the host's confirmation that required and accepted writes/placements match the outgoing document, no accepted work awaiting application or re-evaluation, and any named host acceptance check passing. An unaccepted optional proposal does not count as pending work. A preview evaluation (`basis.operation` is `preview`) never makes a document ready. The host may place a derived artifact at its finalize/send gate when the contract allows it, but it is not shown as written before success.

For a native Classification Authority Block (CAB) snapshot, the host calls `parseNativeJson(text, maxBytes)` from the core package's `native-wire` export and places the returned envelope in `document.native_evaluation`. The `native-cab` export's `readCabSnapshot` requires the requested target, profile and an independently obtained current evaluation basis. It returns the engine's scoped requirements, artifacts and host-work status, or `null` when the binding cannot be established. The caller sets a UTF-8 byte limit for each JSON input. This route covers one CAB evaluation. Whole-document finalize and send require a wider evaluation.

A v2 or v3 CAB finding carries either an issued subject or the engine’s reason that identity is unavailable. Its requirement, explanation and requested action can still be displayed. An unavailable subject cannot anchor a question, a result or a host write. The pane shows the missing identity alongside the surviving finding. A fresh evaluation of the confirmed target revision supplies the current field states. V3 identifies each target scope with either `{kind: 'typed', value: string}` or `{kind: 'text', value: {start: string, end: string}}`. A typed value must be nonempty; text offsets are canonical safe unsigned decimal integers forming a nonempty range. The tags are distinct even when their values look alike. V1 and v2 retain their string scope locators.

In Word, the installation can return a `native_cab` session for the active document. It supplies the wire JSON, document and chain, a separate scope request, and the installation’s `nativeMaxBytes` limit. The pane displays the CAB field states and source coverage read-only. An optional `readNativeCab()` refresh clears the previous scope immediately. A late reply, a document switch, or a missing current binding leaves those details unavailable.

For one portion's proposed marking, the host parses `knitli.native-source-marking.v3` with `parseNativeSourceMarkingV3Json(text, maxBytes)` and calls `readSourceMarkingProposal(view, currentBasis)` from the core package's `native-proposal` export. The view carries the marking as written, the engine's projected marking as a `generated` proposal with its supports and its `layers` (the tokens the engine wrote, which spell its text exactly; each layer after the first opens with `//`, and the finding's `result` passes them on so a line never breaks inside `REL TO`, `TOP SECRET` or `SI-G ABCD`), and the basis the projection read: source revisions, scope, operation, the ICD 710 setting, and the host's references for the production dates it selected. The date itself is not on the wire. `sourceMarkingEvaluationBasis(view)` maps that basis onto all thirteen `EvaluationBasis` fields; a field the projection did not read is `not_consumed`, never empty. A stale, partial or missing basis gives no proposal. The proposal never blocks: an unaccepted optional proposal is not a pending write, and an applied one is a write the host owes and confirms against a fresh evaluation. `chosen_over` names the other ICD 710 era's outcome, each item labeled with the production-date condition that would select it, or is `unavailable`; it covers the era only, not the ICD 710 setting. `decisions` lists the conflicts the engine resolved inside this portion, in the same shape as a banner's `reasons` (below), each on the view's own scope; it is empty when the portion wrote nothing in conflict, and present whether or not there is a proposal. For example, `(S//NF/REL TO USA, GBR)` has no proposal and one `no_foreign_over_foreign_audience` decision. This read is not a document readiness verdict.

For one page's or the whole document's banner line, the host parses `knitli.native-page-banner.v1` with `parseNativePageBannerJson(text, maxBytes)` and calls `readPageBannerProposal(view, currentBasis, portions)` from the same export, where `portions` are the v3 views of every portion under the banner: those on its page, or all of them for the document. The binding names its target: `{level: 'document'}`, or `{level: 'page', page}` with the page counted from 1 in source order as a decimal string. The view carries the banner line the portions roll up to as a `generated` proposal with its supports and `layers`, which `readPageBannerProposal` returns as the proposal's `marking`, and the same basis as a source view; `pageBannerEvaluationBasis(view)` maps it with the target profile `canonical_banner`, so a portion's basis never stands in for a banner's. The view carries no banner as written: the host compares the line with the one it shows. The engine builds this line for a U.S. page with SCI, NOFORN, REL TO, RELIDO, ORCON and the other dissemination controls it rolls up (RSEN, IMCON, PROPIN, DEA SENSITIVE, FISA), naming any foreign owners after FGI; for a page with no U.S. portion, whose foreign owners stay in the title (`//DEU GBR SECRET//NOFORN`), whose concealed source takes the title as `FGI` and hides any named owner beside it (`//FGI SECRET//NOFORN`), and whose JOINT portions keep the JOINT title when they all name the same owners (`//JOINT SECRET CAN GBR USA//REL TO USA, CAN, GBR`) and take the U.S. form when they don't (`SECRET//FGI CAN GBR//NOFORN`); and for a page wholly of NATO portions, which keeps NATO's (`//NATO SECRET//REL TO USA, NATO`). With NATO beside another foreign owner, a JOINT portion beside a plain foreign one, DISPLAY ONLY or any other control it does not roll up, the proposal is `unavailable`, and an unavailable line is not a passed check. When the line rests on a conflict the engine resolved inside a portion, `reasons` says so: `no_foreign_over_foreign_audience` means the portion wrote NOFORN and a foreign audience, NOFORN was kept and the audience set aside, so `(S//NF/REL TO USA, GBR)` rolls up to `SECRET//NOFORN`. `control_supersedes_control` means the portion wrote two dissemination controls where the manual says one takes the other's place, such as DEA SENSITIVE over FOUO or NODIS over EXDIS: the winner was kept and the other set aside, so `(U//FOUO/DSEN)` rolls up to `UNCLASSIFIED//DEA SENSITIVE`. Each reason names its portion's scope, the supports kept and set aside, and the manual's text. `kept` is never empty; `set_aside` is empty when the portion wrote NOFORN beside a REL with no list, as in `(S//NF/REL TO)`, because there was no named audience to set aside. `reasons` is empty when nothing was set aside and always empty beside an unavailable proposal; `readPageBannerProposal` passes it on so the host can explain the line. The reader refuses reasons that disagree: two decisions of one rule for one portion's scope, an authored claim in two decisions, a support both kept and set aside, a kept support the banner does not rest on, or a set-aside support it does. `readPageBannerProposal` then holds the reasons to the portions' own `decisions` and throws unless they are the same rows: a dropped decision, a dropped set-aside support, a reason no portion carries, a portion left out, named twice, or from another chain, source, revision, contribution or viewer is refused (`bannerReasonsMatchPortions`). For example, over `(S//NF/REL TO USA, GBR, CAN) a.` and `(S//NF/REL TO USA, CAN) b.` the banner must give both portions' decisions; one carrying only the first is refused. A banner's `chosen_over` has the same shape as a portion's: each item names the banner's release marking (`noforn` or `relido`) under the other ICD 710 era, an empty list says no production date changes the line, and `unavailable` says the engine could not tell. The proposal never blocks and is not a document readiness verdict.

The banner line can follow the person's answers. `knitli.native-page-banner.v2` is v1 plus `answers`: the answers the engine took, in order, each `{item: {kind: 'owner' | 'control', value}, answer: 'holds' | 'drops', scope_id}`. A support of kind `hold_answer` names one of them by index, so `SECRET//ORCON/NOFORN` over `(S//NF)` and `(C//NF)` rests on the answer that the first portion holds ORCON. `parseNativePageBannerJson` reads both versions and refuses a `hold_answer` support with no answer behind it, on v1, on a v2 answer index that does not exist, and on any portion view.

For the findings on one source, the host parses `knitli.native-marking-findings.v1` with `parseNativeMarkingFindingsJson(text, maxBytes)`. Each row is a banner or portion finding in source order: its `lane`, `template` (the finding's kind, the kit's styling and grouping key), `severity`, `attention` (`outcome`, `needs_person`, `blocks`, or null), `anchor` (scope and UTF-8 byte span as decimal strings), `says.text`, `proposed_level` for a banner classification finding, typed `facts`, and `asks`. `says.text` is the sentence `marque check` prints, without line numbers and without quoting the source: the host quotes the marking at the span. The rung stays the kit's, from `needs_person`, `blocks` and the host's moment. Four templates ask a hold question: `portion_may_hold_owners` and `portion_may_hold_controls` ask whether this portion holds the items (`answer: 'holds'`), and `names_extra_owners` and `controls_not_on_page` ask the banner whether no portion holds them (`answer: 'drops'`). `answersFor(row)` builds the answers that record the row's own disposition, one per item, at the row's own scope. Call it only when the person confirms that disposition: yes to a portion's question, or no to the banner's "Does a portion on this page hold ORCON information?" (no portion holds it). A yes to the banner's question names no portion, so the host asks it on the portion that holds the item and sends that row's answers; answering either side settles both, so after "the first portion holds ORCON" the other portion's question and the banner's are gone and the first portion shows `portion_holds_controls`. Send the same answers to the page banner request. The banner's basis includes the answers it took (`pageBannerEvaluationBasis` puts them in `questionRevisions`), so a banner built on an answer the person later changed or withdrew is stale, even when no source changed. `lanes.banner` and `lanes.portion` say `complete` or `partial`; on a partial lane a missing finding is not a passed check. When the engine reached a processing limit, the view lists it under `limits` (absent when none): each row's `reach` (`here`, `before_end`, `authority_block`, `banner_comparison`, `text_blocks`, `text_blocks_also`, `listing`, `banner_listing`), `severity`, `span` (where the limit names a place), `banner_lines_not_compared` (for `authority_block` only) and `says.text`, the sentence `marque check` prints. The reader refuses a limit with every lane complete. The reader refuses a question on a row that asks none, a question whose side or scope disagrees with its row, a question that does not need a person, rows out of source order, and a banner template in the portion lane. The U.S. information question (`us_information_question`) asks whether a foreign portion that carries a U.S. SCI control holds unilaterally produced U.S. information. Its row asks with no items and `answer: 'present_or_absent'` at the row's own scope, and needs a person only optionally (the engine warns and asks but does not block); `usInformationAnswerFor(row, 'present' | 'absent')` builds the answer, and `answersFor` refuses the row. Until the host sends one, the engine takes the portion to hold U.S. information and proposes the U.S. form (`(//GBR C//TK)` becomes `(S//TK//FGI GBR//NF)`); an `absent` answer proposes the foreign form (`(//GBR S//TK//NF)`). The findings view lists the U.S. information answers it took under `us_information` (absent when none), and an answered scope's question leaves `items`. A v3 source view requested with answers lists them too: `answers` (hold answers, so a `hold_answer` support resolves) and `us_information`, each absent when none was sent; `sourceMarkingEvaluationBasis` puts them in `questionRevisions`, so a proposal built on an answer the person later changed or withdrew is stale. Authority block rows (`lane: 'authority'`) sit on an authority block of the document and, unless said otherwise below, need no person (`available`, `none`, `never`). `declassify_on_shorter` says that block's Declassify On, at `facts.written`, gives less protection than the value at `facts.longest`, which it should carry; when `facts.written_is_event` is true the written value carries an event, and the host must not quote it. `source_list_needed` says the block names one source while the document draws on several: `facts.sources` lists each source in order, with the span of its Derived From value and its own Declassify On (`declassify_on_kind` is `written` with a span, or `event` or `unwritten` with none). The host shows that list, quoting each span, as the source list to keep on or with the document; it does not tell the author to write `Multiple Sources`. `sourceListFor(row, text)` quotes that list from the bound source text (each span is UTF-8 bytes; runs of white space fold to one space; an event stays `null`), `sourceListText(entries)` writes it as numbered plain text to keep with the document, and the kit's `sourceList(row, text)` shows it, with the plain text on `data-copy`. `declassify_on_repeated` says one authority block carries a second Declassify On line at `facts.repeat` after the one at `facts.first`; `facts.same_value` says both hold one value, so the repeat only has to go. When they differ, `facts.longest` is where the value with the longest protection among the document's sources is written, when the engine could settle it (null otherwise, and always null with `same_value`). `first_kind` and `repeat_kind` say what each line holds: `written`, which the host may quote; `event`; or `unread`, a value the engine could not read. The host quotes neither an event nor an unread value. A block with an unread line never has `same_value` or a `longest`. A repeated row the engine could not settle needs the person to check the source (`needs_fact`, `required`, `never`). `lanes.authority` says whether that check finished; it is absent from an engine that does not make it, and the reader refuses an authority row without it. Neither view is a readiness verdict.

Restricted viewers use a separate `native_semantic_results` session. The session snapshot carries only the source-free `knitli.native-semantic-results.v1` bytes and document binding; the independently read current `NativeSemanticResultsRequest` supplies the authoritative context, opaque grant token, row permissions, and coverage permission. The kit uses that request with the bytes and rejects stale tokens or permission masks even when document, revision, viewer, principal, and evaluation context are unchanged. The provider issues a fresh opaque 128-bit token for each current evaluation grant; the token is a match key, never authority or a source-derived identifier. The selected row list discloses its count and order, so each emitted row must be explicitly in the grant. Coverage, meaning, support kinds, and dependency shape are separately gated; dependency counts are visible only when that row's permission authorizes the complete edge list, and links use compact output-local ordinals or `unavailable`. This read is not a readiness verdict and cannot authorize writes or finalization. No concrete production Office provider is installed in this repository; the installation must keep legacy evaluation and source-marking data within its trusted side for restricted viewers and return only this sanitized session.

Who supplies each slot
M — Marque emits it
K — the kit derives or keeps it
H — the host supplies it
Who needs it
U — the person, by default
(U) — the person, on request
I — the host, always
The line this draws
Marque says what it saw, what it means, what it did or could do, what it asks, whether a person is needed, and what blocks. The kit turns that into a rung and remembers what the person did. The host says when it is, and where things go.
Nothing presentational crosses into Marque. Nothing semantic is left for a host to guess.
This contract is the target for the coordinated pre-release rewrite. This document update does not establish runtime conformance; the complete readiness envelope, completeness propagation and host-confirmed effective readiness still require end-to-end evidence.
