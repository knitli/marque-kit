<!--
SPDX-FileCopyrightText: 2026 Knitli Inc.

SPDX-License-Identifier: AGPL-3.0-only
-->

# @knitli/marque-kit-core

The Marque UI kit's logic with no DOM: the finding contract as types, the state log, the five rungs, markings as structure and as HTML strings, and readers for the engine's native wire. It runs where a page can't: on a server, or in Outlook's send handler. It never touches `document` or `window`.

Most hosts use it through [`@knitli/marque-kit`](https://www.npmjs.com/package/@knitli/marque-kit). Use it directly to render markings on a server, to decide what blocks without a DOM, or to type a host against the contract. No runtime dependencies. Needs Node 24 or later.

```sh
pnpm add @knitli/marque-kit-core
```

## Exports

| Import | What it gives you |
|---|---|
| `@knitli/marque-kit-core/types` | The contract as types: `Finding`, `Artifact`, `Doc`, `State`, `LogEntry`, `Vocab`, `Host`, and the rest. A slot the engine emits is named here first. |
| `@knitli/marque-kit-core/attention` | `rung()`: which of the five rungs a finding sits on, from `needs_person` × `blocks` × the host's moment. `sections()` sorts a document into the pane's four sections; `markClass()` gives a finding's inline-mark shape. |
| `@knitli/marque-kit-core/state` | The kit's state: an append-only log of what the person did, keyed by finding id. `appendAct()` checks a request before it is ordered; `view()` and `docView()` overlay the log on Marque's findings. The host persists it; it never goes on Marque's wire. `effectiveReady()` and `writeConfirmationToken()` judge readiness under the operative basis: `operativeBasis()` leaves out the viewing fields (`VIEWING_BASIS_FIELDS`, today `targetProfile`), so a display-form switch never changes readiness. With the engine's document verdict in `document.native_document_readiness`, `effectiveReady()` reads its status in place of `document.evaluation` and checks currentness against its basis (`documentReadinessEvaluationBasis()`). `outgoingDocumentBasis()` builds the host's `currentBasis` for that check from the document it is about to send, never from the verdict. If the request asked for Sentry, set `policy.mode` to `'sentry'` there too, or the verdict will not match. Do the same with `policy.bannerBasis` when the request named a banner style. `standing()` finds the answer still in force on a question when it is asked again. |
| `@knitli/marque-kit-core/marking` | `parse()`, `tree()` (the marking's structure), `html()` (the same as an escaped HTML string), `spoken()` (what a screen reader says), `masked()`. |
| `@knitli/marque-kit-core/native-wire` | Types and bounded JSON parsers for the engine's native envelopes: source markings (v3, with a proposal in every form it can be written in (portion mark, banner line, banner title, ISM attributes), its conflict decisions, its basis and the answers it took), page and document banner lines (v1, and v2 with the answers it took), each with its banner title and ISM attributes when they can be written (ISM attributes include `joint`, `atomicEnergyMarkings` and `nonICmarkings`), banner, portion and authority block findings (a portion that leaves out the NOFORN or ORCON its controls require, a NATO control on a U.S. portion that does not name NATO, a level the engine could not read, a JOINT marking that leaves USA out of its owners, a control written in the other marking's form, a foreign or JOINT banner line on a page that holds U.S. information, a marking the system is not set up for: one above its highest level, for SCI when it holds none, or outside another limit it was set up with, such as special access programs (the three `critical` findings), a shorter Declassify On, a generated source list, a repeated Declassify On line, a Declassify On line the engine could not read (`NativeUnreadDeclassifyOnFacts`: the facts say why, and the host never quotes the value), lines in an authority block the engine could not read when the block also lacks a required line (`NativeUnreadAuthorityLineFacts`: the facts give the place of each line and what the block lacks, and the host never quotes the lines), an SCI control such as HCS or RSV written without the compartment it needs, a name only the host's settings define, a Declassify On line that must say `N/A to RD and FRD portions.` or a like sentence naming every kind present, which is null when a person must check the marks first) with their questions and the CAPCO manual passage each one rests on (`citation`), how many findings the host's settings turned off and the processing limits reached (`parseNativeMarkingFindingsJson`, `answersFor`, `usInformationAnswerFor`), the generated source list quoted from the source text, and from another part of the document when a source is named there (`sourceListFor`, `sourceListText`), the engine's whole-document readiness verdict with its basis, the unread markings a person signed off, the required pieces a classified document lacks and the markings that leave out something they must say, such as RELIDO (`implied_not_written`), and the text a person said is not a marking (`not_markings`) (`parseNativeDocumentReadinessJson`), the browser build's whole answers to `check` and `proposals` (`parseNativeCheckJson`, `parseNativeProposalsJson`), the deployment mode on findings and on a verdict's basis (`NativeDeploymentMode`, only `sentry` today, absent when none was asked for), evaluation bases. Each source row of a basis lists every answer that changed it as `answer_ids`, an empty list when none did; the parsers refuse a row that carries the older single `answer_id`. `parseNativeProposalsJson()` reads the browser build's corrections. A row in `repairs` (`NativeRepair`) is a marking Marque could not read as written: with `change: 'needs_person'` it may carry `choices`, one to four texts, likeliest first, for the person to pick from. In an unattended check (`mode: 'sentry'`) nobody can pick, so the engine takes the most protective text itself: the row is `sure`, `sentry_pick` is true, and `choices` still lists what a person would have been asked. Any other `sure` row with `choices`, or `sentry_pick` without them, is refused. A correction with `masked` hides a foreign owner that its page conceals: its `becomes` has `█` (`NATIVE_MASK`) in it, it always needs a person, and a host never writes it. |
| `@knitli/marque-kit-core/engine` | Marque's browser build as the kit's document. `review(calls, request)` asks the engine's `check` and `proposals` about one text and returns the `doc` to show (one card a marking, with the engine's sentences, corrections, questions and finalize verdict), what each card writes (`edits`), and which corrections the engine is `sure` of. A repair that needs a person is a question, even with one choice: one answer for each choice, one to leave the marking as it is when the engine could not read it, and the person can also type another. An unattended pick is a correction, not a question. A correction that hides a foreign owner is never written or offered: the card asks the person to type the marking, and doesn't quote the old one. Answers go back as the engine asks for them, and an id outlives an edit. Both replies are held to the request before any card is made: a reply made for another version of the text, other settings or other answers is refused with an error, and nothing in it can be applied. Give a new `revision_id` whenever the text or the settings change, because the engine repeats that and only some of the settings. An act stays in `confirmedWrites` while all it wrote still stands in the text; once some of that is edited away its token moves to `document.undone`, and only a new write confirms it again. `editsFor()` turns the person's acts into text edits, `applyEdits()` puts them in. `serveCalls()` and `callOver()` run the engine in a worker. |
| `@knitli/marque-kit-core/session` | `ReviewSession`: the loop a host runs on `engine`. It reads, reviews, shows, writes and reviews again, one turn at a time, and reads the document again before it writes, so an act never lands on text it was not about. A host may change `settings` at any time and then calls `check()`: the session asks again under the new ones before it writes or shows anything. Its history is in memory only. |
| `@knitli/marque-kit-core/native-proposal` | `readSourceMarkingProposal()`: the engine's proposed marking for one scope, from a v3 source view, as a finding the person may apply, whose id names the engine's issued subject so it survives a re-check; `sourceMarkingEvaluationBasis()` maps the view's basis onto `EvaluationBasis`. `readPageBannerProposal()`: the banner line a page's or the document's portions roll up to, as text and as the layered `marking` the engine wrote, with the reasons for any conflict the engine resolved on the way, held to the decisions the portions' own v3 views carry (it throws when they differ), and any first-page statements the material still needs, such as the Restricted Data warning (`open_statements`), and `pageBannerEvaluationBasis()`. In Sentry mode it also passes on `mode_decisions`: the choices the line rests on because nobody can be asked, such as a written `TOP SECRET` kept over only `(S//NF)`. Each is null when the basis is stale or missing, and when it is partial unless such a choice settles what the engine could not read. |
| `@knitli/marque-kit-core/notices` | `openNotices()`: the warnings and notices a document still needs, or might, from the engine's document verdict: a heading, why, where each goes, the official text with its blanks shown, and the manual's words. `missingNoticeLines()`: one line per required notice still missing. `noticeString()`: one official text as a person would insert it. |

The native readers check scope and currentness that the host supplies; they do not authenticate the host or the engine.

## A marking from a server

`html()` writes the structure the kit's `render()` builds, as a string with classes and attributes only. It needs no script and no inline style, so it works under a strict Content Security Policy:

```js
// on the server (Node 24 or later; no DOM)
import { html } from '@knitli/marque-kit-core/marking';
const cell = `<td>${html('(S//REL TO USA, GBR)', { help: ['REL TO', 'GBR'] })}</td>`;
```

Serve the kit's `theme.css` and `kit.css` from your own origin, and put the markings inside `.mq` or an element with `data-mq-theme="light"`. Without script, a marking still never breaks inside a token. Where script runs, the kit's `enhance()` stacks markings that wrap; see [`@knitli/marque-kit`](https://www.npmjs.com/package/@knitli/marque-kit).

## The rung

```js
import { rung } from '@knitli/marque-kit-core/attention';
rung({ needs_person: 'required', blocks: 'finalize' }, 'editing');  // 'action'
rung({ needs_person: 'required', blocks: 'finalize' }, 'finalize'); // 'blocking'
```

The engine never emits a rung, and severity never sets one. The full table is [docs/DERIVATION.md](https://github.com/knitli/marque-kit/blob/main/docs/DERIVATION.md); the contract is [docs/CONTRACT.md](https://github.com/knitli/marque-kit/blob/main/docs/CONTRACT.md).

## License

AGPL-3.0-only, or a Knitli commercial license. See [LICENSE.md](https://github.com/knitli/marque-kit/blob/main/LICENSE.md).
