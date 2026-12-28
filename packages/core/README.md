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
| `@knitli/marque-kit-core/native-wire` | Types and bounded JSON parsers for the engine's native envelopes: source markings (v3, with a proposal in every form it can be written in (portion mark, banner line, banner title, ISM attributes), its conflict decisions, its basis and the answers it took), page and document banner lines (v1, and v2 with the answers it took), each with its banner title and ISM attributes when they can be written (ISM attributes include `joint`, `atomicEnergyMarkings` and `nonICmarkings`), banner, portion and authority block findings (a portion that leaves out the NOFORN or ORCON its controls require, a NATO control on a U.S. portion that does not name NATO, a level the engine could not read, a JOINT marking that leaves USA out of its owners, a control written in the other marking's form, a foreign or JOINT banner line on a page that holds U.S. information, a marking the system is not set up for: one above its highest level, for SCI when it holds none, or outside another limit it was set up with, such as special access programs (the three `critical` findings), a shorter Declassify On, a generated source list, a repeated Declassify On line, a Declassify On line the engine could not read (`NativeUnreadDeclassifyOnFacts`: the facts say why, and the host never quotes the value), a blank Declassify On line the source list can fill (`NativeBlankDeclassifyOnFacts`: the facts give the place of the value that belongs there), an authority block with no Declassify On line that the source list can fill (`NativeMissingDeclassifyOnFacts`), a Declassify On line that holds an old value such as `OADR` (`NativeRetiredDeclassifyOnFacts`), a plain Declassify On date more than 25 years out (`NativeTooLongDeclassifyOnFacts`: the facts say what the 25 years were counted from and give the last date allowed), the exact value the line must say instead (`NativeCurrentDeclassifyOn`), a date the engine worked out for it (`NativeCountedDate`: the date, what it was counted from and whether it has passed), lines in an authority block the engine could not read when the block also lacks a required line (`NativeUnreadAuthorityLineFacts`: the facts give the place of each line and what the block lacks, and the host never quotes the lines), a line that stands apart from its authority block (`NativeAuthorityLineApartFacts`), a short name in place of a line's full name (`NativeInformalLabelFacts`), a Reason line that names no category, a Reason and a Derived From in one block (`NativeReasonBesideDerivedFromFacts`), an SCI control such as HCS or RSV written without the compartment it needs, a name only the host's settings define, a Declassify On line that must say `N/A to RD and FRD portions.` or a like sentence naming every kind present, which is null when a person must check the marks first) with their questions and the CAPCO manual passage each one rests on (`citation`), how many findings the host's settings turned off and the processing limits reached (`parseNativeMarkingFindingsJson`, `answersFor`, `usInformationAnswerFor`), the generated source list quoted from the source text, and from another part of the document when a source is named there (`sourceListFor`, `sourceListText`), the engine's whole-document readiness verdict with its basis, the unread markings a person signed off, the required pieces a classified document lacks and the markings that leave out something they must say, such as RELIDO (`implied_not_written`), and the text a person said is not a marking (`not_markings`) (`parseNativeDocumentReadinessJson`), the browser build's whole answers to `check` and `proposals` (`parseNativeCheckJson`, `parseNativeProposalsJson`), its list of reasons for classification (`parseNativeReasonsJson`), which Marque answered `check` and for whom (`session`, absent from a build older than 25 December 2026), the deployment mode on findings and on a verdict's basis (`NativeDeploymentMode`, only `sentry` today, absent when none was asked for), evaluation bases. Each source row of a basis lists every answer that changed it as `answer_ids`, an empty list when none did; the parsers refuse a row that carries the older single `answer_id`. `parseNativeProposalsJson()` reads the browser build's corrections. A row in `repairs` (`NativeRepair`) is a marking Marque could not read as written: with `change: 'needs_person'` it may carry `choices`, one to four texts, likeliest first, for the person to pick from. In an unattended check (`mode: 'sentry'`) nobody can pick, so the engine takes the most protective text itself: the row is `sure`, `sentry_pick` is true, and `choices` still lists what a person would have been asked. Any other `sure` row with `choices`, or `sentry_pick` without them, is refused. A banner line with `change: 'needs_person'` may carry `with` (`NativeLinkedText[]`): the texts to write together with it. For example, `TOP SECRET//REL TO USA, GBR` over `(S//REL)` and `(S//NF)` becomes `SECRET//NOFORN` once a person agrees, and `with` writes `(S//REL TO USA, GBR)` on the first portion, which took its countries from that line. When two lines name the same portion, write it once. `editsFor()` gives these edits, and `applyEdits()` and `ReviewSession` write a shared one once and record it for both lines, so taking one line back leaves the portion as the other line needs it. The key is absent when nothing goes with the line, and from an engine that doesn't send it. A row for a correction a person refused before has `change: 'none'`, `offered` (`sure` or `needs_person`: what `change` would be without the refusal) and `earlier.refused`, which says how: `kept`, or `changed_back` when they put the old text back. `earlier: 'unsure'` with `change: 'needs_person'` means the engine can't tell whether this is the one they refused. The parser refuses any other mix. `decisions` is the string to send with the next call. |
| `@knitli/marque-kit-core/engine` | Marque's browser build as the kit's document. `review(calls, request)` asks the engine's `check` and `proposals` about one text and returns the `doc` to show (one card a marking, with the engine's sentences, corrections, questions and finalize verdict), what each card writes (`edits`), and which corrections the engine is `sure` of. A repair that needs a person is a question, even with one choice: one answer for each choice, one to leave the marking as it is when the engine could not read it, and the person can also type another. An unattended pick is a correction, not a question. A banner line whose only fault is a level higher than its portions need, or an overall classification line that is only too high, carries `can_keep_level`: when the person keeps it as written, `review()` tells the engine in `kept_banners`, and the finalize verdict then lists it. A correction that hides a foreign owner is never written or offered: the card asks the person to type the marking, and doesn't quote the old one. Answers go back as the engine asks for them, and an id outlives an edit. Both replies are held to the request before any card is made: a reply made for another version of the text, other settings or other answers is refused with an error, and nothing in it can be applied. Each request also carries an `ask`, a name made up for it that both replies must repeat, so a late reply to an earlier request is refused even when nothing else tells them apart. This needs a browser build from 24 December 2026 or later, which knows `ask`; an older one refuses the request. Give a new `revision_id` whenever the text or the settings change, because a finalize verdict names only some of the settings it was made under. An act stays in `confirmedWrites` while all it wrote still stands in the text; once some of that is edited away its token moves to `document.undone`, and only a new write confirms it again. `editsFor()` turns the person's acts into text edits, `applyEdits()` puts them in. When the document has no authority block and `calls` has the optional `vocabulary`, the block's card lets the person pick reasons for classification from the engine's list, in place of a source. Without it the card asks for a source only. A correction the person refused stays refused: give `review()` the `decisions` string from the last review, and its card still shows the correction, with a sentence that says it was undone or kept as written before, but its id is not in `sure`. For example, someone applies `(S//NF)` over `(S//NF/REL TO USA, GBR)` and then types the old text back. The next review offers `(S//NF)` again only if they press Apply. A person who takes back "Keep as written" gets the correction as a sure one again. This needs a browser build from 28 December 2026 or later; an older one refuses a request that carries `decisions`. `serveCalls()` and `callOver()` run the engine in a worker. |
| `@knitli/marque-kit-core/session` | `ReviewSession`: the loop a host runs on `engine`. It reads, reviews, shows, writes and reviews again, one turn at a time, and reads the document again before it writes, so an act never lands on text it was not about. A host may change `settings` at any time and then calls `check()`: the session asks again under the new ones before it writes or shows anything. The same goes for `person`, who is using Marque: `{ classifier_id: 'az123456' }` lets it offer that ID on a blank `Classified By:` line. The ID and `classification_authority` are each one line of at most 200 bytes; the engine refuses the request otherwise. Its history is in memory only. `decisions` is what the engine needs to keep a refused correction refused: see "Remember what a person refused" below. |
| `@knitli/marque-kit-core/native-proposal` | `readSourceMarkingProposal()`: the engine's proposed marking for one scope, from a v3 source view, as a finding the person may apply, whose id names the engine's issued subject so it survives a re-check; `sourceMarkingEvaluationBasis()` maps the view's basis onto `EvaluationBasis`. `readPageBannerProposal()`: the banner line a page's or the document's portions roll up to, as text and as the layered `marking` the engine wrote, with the reasons for any conflict the engine resolved on the way, held to the decisions the portions' own v3 views carry (it throws when they differ), and any first-page statements the material still needs, such as the Restricted Data warning (`open_statements`), and `pageBannerEvaluationBasis()`. In Sentry mode it also passes on `mode_decisions`: the choices the line rests on because nobody can be asked, such as a written `TOP SECRET` kept over only `(S//NF)`. Each is null when the basis is stale or missing, and when it is partial unless such a choice settles what the engine could not read. |
| `@knitli/marque-kit-core/notices` | `openNotices()`: the warnings and notices a document still needs, or might, and the ones in it that no portion mark calls for, from the engine's document verdict: a heading, why, where each goes, the official text with its blanks shown, and the manual's words. `texts` is empty when the manual does not print the wording (SIGMA, DOD UCNI) or nothing calls for the notice. `citation` is `null` when the rule comes from ISM and the manual does not state it (RAWFISA, GEOCAP). `missingNoticeLines()`: one line per required notice still missing. `noticeString()`: one official text as a person would insert it. |

The native readers check scope and currentness that the host supplies; they do not authenticate the host or the engine.

## Marking options

`tree()` and `html()` take these options, and so does the kit's `render()`:

| Option | Meaning |
|---|---|
| `form` | `'full'` (the default), `'folded'`, `'summary'` or `'diff'`. |
| `state` | `'derived'`, `'review'` or `'unverified'`. Plain when left out. |
| `size` | `'xs'` (the receipt only), `'sm'` (the default) or `'lg'`. |
| `stacked` | One layer per line, always. The kit measures and stacks by itself; a server can't measure, so it sets this. |
| `fold` | How many codes a folded list shows before its count. Default 3. |
| `differs` | Layer indexes that differ between readings, for the diff form. |
| `foldLabel` | The fold's words, such as `9 more · same in every reading`. |
| `help` | The tokens with a help entry (`says.help[]`). Each becomes a tier-1 target. |
| `vocab` | The words for the spoken form: the vocabulary, or a plain `{ code: words }` map. |

Engine layers are used only when they spell the marking's text exactly. If they don't, the layers are dropped and `parse()` splits the text instead. If they don't and the marking also carries masks, the whole marking is drawn as masks, so text the layers disagree with is never shown.

## Writing edits and running the engine in a worker

- `applyEdits(text, edits)` puts edits into a text by UTF-8 byte offsets and returns `{ text, written }`. Edits run in offset order. At one offset, a whole line (text ending in `\n` over an empty span) goes in first, then an insertion, then a replacement. Edits of the same kind keep their given order. An edit that overlaps an earlier one, or ends past the text, is left out. Read `written` to see what went in; a host that writes what it was asked without checking `written` can lose an act.
- `editsFor(review, state)` gives the edits the person's acts since that review ask for. An answer that changes no text gives no edit: the next review sends it to the engine.
- `parseNativeProposalsJson(text, maxBytes)` reads the engine's `proposals` reply. `withheld` is `null`, or the reason Marque offers no corrections. Every list is then empty, and the parser refuses a reply that names a reason and still holds a correction. The reasons are `processing_limit` (the text takes too much work, so split it), `hides_a_marking` (with the corrections in place, Marque could no longer read another marking) and `changes_do_not_settle` (each correction led to another without end). For the last two, a person corrects the text by hand.
- `serveCalls(port, calls)` runs inside a worker (`serveCalls(self, engine)`). `callOver(port)` is the page's side: the same `check`, `proposals` and `vocabulary`, plus `fail(reason)`, which rejects every open call and every later one. Call `fail` when the worker dies, or those calls never settle.
- `ReviewSession`'s host gives `calls`, `document` (without `revision_id`; the session numbers revisions), `read()`, `write(edits, reviewed)` and `show(engine, review, error?)`. `write` returns what went in, as `applyEdits` does. An edit it leaves out is offered to the person again.

## Remember what a person refused

`ReviewSession` remembers refused corrections for as long as it lives, and the host does nothing. To remember them after the pane closes, the host keeps one string:

```js
const session = new ReviewSession({ ...host, decisions: await workspace.load(documentId) }); // null the first time
// in the host's show():
await workspace.save(documentId, session.decisions);
```

- The string is the engine's. Keep it as it is; don't read or change it. It holds markings, the time of each decision, and nothing else from the text.
- Keep it in the host's own private storage for that document. Don't put it in the document, its metadata or a file beside it (docs/CONTRACT.md, F.1).
- It is about one version of the text. A few edits made elsewhere in between are fine: the engine follows each marking to its new place, and when it can't tell which marking was refused, it asks.
- If the string is damaged, the check fails and `show` gets the error. Set `session.decisions = null` and check again to start with nothing remembered.
- Without a saved string, a new session offers every correction as if for the first time.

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
