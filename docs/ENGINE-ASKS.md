<!--
SPDX-FileCopyrightText: 2026 Knitli Inc.

SPDX-License-Identifier: AGPL-3.0-only
-->

# Engine requirements (tracked internally)

All documents and markings in this repo are fictional examples.

The kit is built to the finding contract in [CONTRACT.md](CONTRACT.md). Where the engine differs today, the gap is tracked internally. This page is the checklist; the detail lives with the engine. Listed 17 Oct 2026 from the design session; docs/ is the source of truth. Suggested order: stable ids → layered markings → `asks` → readings → `depends_on` → person's acts → trace shape → artifacts → fallback → Live mode.

The readiness profile is adopted in the kit contract, but coordinated producer/kit/caller migration remains pending. The producer target is a complete `document.evaluation`; the kit computes `effectiveReady(doc, host)` using the current host basis and confirmed writes/checks. `effectiveReady` is not an engine field, and an empty `document.blocking[]` is not proof of readiness. The engine now gives one verdict for the whole document (`knitli.native-document-readiness.v1`), which `effectiveReady` reads in place of `document.evaluation` when the host supplies it; its lanes are the authority block, the marking findings and the required pieces of a classified document (every page banner, a complete authority block, every required warning or notice), so the Live finalize examples are still owed engine-side.

Until these land, the kit renders from a hand-written oracle in the contract's shape (`fixtures/memo.findings.json`). The oracle is what the engine should emit for `fixtures/memo.txt`; the day the engine emits it, the fixture becomes a parity test.

| Need | Why the kit needs it |
|---|---|
| Markings as layered tokens with typed mask regions | So a marking never breaks inside a token and the unidentified parts are regions, not characters. A proposed portion marking and a proposed banner line now come with the layers and tokens the engine wrote (`knitli.native-source-marking.v3`, `knitli.native-page-banner.v1` and v2). Findings and readings still send a string, and `packages/kit/src/marking.ts` derives their layers from it. |
| One `asks` field for everything that needs a person | The decision prompt renders one shape. A free answer is always allowed. The owner and control questions now come with `knitli.native-marking-findings.v1`, which says what to answer and where, and the engine takes the answers back. The U.S. information question is answered with `usInformationAnswerFor` and the engine takes the answer back, but its row's `asks` is still null. Other questions (readings, CAB fields) do not use that shape yet. |
| Readings carry their rendered marking and the layer they change | The diff form tints the layer that differs; the kit can't compute that from a string. |
| Finding and artifact/field dependencies, plus `document.evaluation` | `depends_on[]` connects a finding to values its readings can change. Track artifact and field dependencies separately, even when every reading leaves the banner unchanged. A complete evaluation carries its basis, completeness, requirements and snapshot readiness; the kit/host then establishes effective readiness from currentness and confirmed work. |
| Conservative fallback | An unattended deployment with nobody to ask gets the most restrictive form that keeps every stated equity. |
| Stable finding identity across re-lints | A Word content control tagged `mq:<id>` has to survive the next keystroke. |
| `DeploymentMode::Live` | Rung depends on the host moment (editing vs finalize); the engine should know it is being asked repeatedly. |
| CAB per-field state; Classified By from identity; dates discovered; OCA reasons from EO 13526 §1.4 | The authority-block card shows known / blank / waiting per field, not one blank block. The reasons now come with the engine's `vocabulary` call (`{"list":"reasons"}`): the eight section 1.4 categories and the Atomic Energy Act, each with a summary, the full text and what to write. A blank Classified By still does not come filled in from identity. |
| Decision-trace event shape for a derivation panel | "How Marque got here" lists axis → inputs → output → rule → citation. |
| Closed vocabulary for what a person did | answered · changed · kept as written · deferred · declined — on the wire in and in the audit out. A kept-as-written override is recorded, never hidden. |
| PlacementGuidance, fixability and derived value on every artifact | The banner card says "every page"; the CAB card says "first page"; both say whether Marque can write it. |
| Document completion for a source view, and `chosen_over` beyond the era | `knitli.native-source-marking.v3` carries no whole-document completion or snapshot verdict, so it cannot stand in for `document.evaluation`. Its `chosen_over` names the other ICD 710 era's outcome only; the ICD 710 setting's other outcome is not sent. |
| Help entries for REL TO, JOINT, FGI; `plain` on TS, S, C, U and six others | Tier 1 shows only authored text. Without an entry the token gets no tooltip; the kit doesn't write one. |
| `member_of` on the engine's vocab trigraph lookup | The lookup shows which groups a country is in; today `answer()` inverts every tetragraph's members itself. |
| Repeat a request's own mark on both replies | Each reply repeats the document, the answers and four of the settings, but not the system limits, corrections or turned-off findings, and the rows for repairs, the authority block and missing banner lines say nothing about what they were made for. Both replies now repeat `ask`, a name the kit makes up for each request, and `review()` refuses a pair that doesn't. For example, a late reply from before the host limited release to GBR is refused, even under the same `revision_id`. Still open: the finalize verdict's basis doesn't name those settings, so a host that calls `review()` itself still gives new settings a new revision, as `ReviewSession` does. |
| Serve the cited CAPCO-2016 section, not only its page | `vocabulary` with `policy` serves the cited page with the quote's place, and tier 3 lands on the sentence. A section that runs over several pages still shows one page. |

Listed 21 Oct 2026 from the kit build (help tiers and lookup).

Decisions that bound these, already taken ([maintainer-decisions](maintainer-decisions/decision-index.md)): attention is computed kit-side from `needs_person` and `blocks`; no requirement asks the engine to emit a rung. Markings are not document content; nothing here touches document text.
