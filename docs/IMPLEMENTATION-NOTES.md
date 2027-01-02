<!--
SPDX-FileCopyrightText: 2026 Knitli Inc.

SPDX-License-Identifier: AGPL-3.0-only
-->

# Implementation notes

The reasons behind code that the design docs and the package READMEs don't cover. Each section is one file. Read its section before you change the file: each note says what breaks if you undo it.

## .github/dependabot.yml

- Every action in the workflows is pinned by commit SHA, with the version after it as `# vX.Y.Z`. Dependabot reads that version and keeps both the SHA and the version current. A pin without the version comment stops getting updates.
- Dependabot waits before it proposes a release: 14 days for a major, 7 for a minor, 3 for a patch. A release that is pulled in its first days never reaches a PR.

## .github/workflows/ci.yml

- A new push to a PR cancels that PR's older run. Each push to `main` keeps its own run, so every commit on `main` has a result.
- `voidzero-dev/setup-vp` installs vp, Node and pnpm, with vp's version taken from the `vite-plus` catalog entry. It is used in place of `pnpm/action-setup` because it is pinned to a reviewed revision.
- `reuse` is installed at an exact version, so a new release of it can't change what passes.

## .github/workflows/maintainer-decisions.yml

The PR check is paused. Every `pull_request_target` run ended in `startup_failure` from 2026-12-07, with the workflow unchanged since 2026-11-23, so it checked nothing. The likely cause is GitHub, which [blocks that event by default in public repositories](https://github.blog/changelog/2026-11-02-pull_request_target-blocked-by-default-december-2/) since 2026-12-02. The maintainer turned the check off until the reverse path work is done. To restore it, add this trigger back under `on:`:

```yaml
pull_request_target:
  types: [opened, reopened, synchronize, edited]
```

Then allow the event in a policy under Settings > Actions > Policies. Point the policy at this workflow file only, and give it an event rule for `push` and `pull_request_target`. Don't limit it by actor. A policy that did stopped every workflow on `main` on 2026-12-27, because the merge queue starts those runs as `github-merge-queue[bot]`, which wasn't on the list. The run page says "Actor is not allowed to trigger Actions workflows"; the API says only `startup_failure`.

The PR-only steps are still guarded by event name. Under `pull_request_target` the workflow definition comes from the trusted base branch, and the job runs only the base branch's checker, tests and registry, never the PR's. Keep it that way when you restore it: a PR that could run its own checker could pass itself.

Dependency bumps and release PRs carry no decision impact block, so they are exempt.

## .github/workflows/publish.yml

- Pack with `pnpm pack`, never `npm pack`: pnpm writes the real version in place of a `workspace:` range. The tarballs packed here are the ones attested, published and attached to the release. Publishing a repack of the directories would publish a different artifact from the one attested.
- No `NPM_TOKEN` exists or may be added. The publish job trades its OIDC token with npm. The `npm-publish` environment's required reviewers are the human gate on a real publish.
- `cosign verify-blob` refuses to check a keyless signature unless both `--certificate-identity` and `--certificate-oidc-issuer` are given.

RELEASING.md has the rest.

## _typos.toml

- The first two lines, `#:schema` and `#:tombi`, are read by editors and by tombi to check the file.
- The `extend-ignore-re` patterns skip lines marked `spellchecker:disable-line`, the line after `spellchecker:ignore-next-line`, and blocks between `spellchecker:off` and `spellchecker:on`. Those markers are comments in the files they mark.
- The generated git-cliff lines in `CHANGELOG.md` are ignored by a line pattern, not by excluding the file, so the hand-written release notes above them are still checked.

## hk.pkl

- The curly-quote fixer doesn't run on code or on `fixtures/`. In code, a curly apostrophe inside a `'…'` literal becomes a quote that ends the literal, and the file stops parsing. In `fixtures/`, CAPCO is quoted verbatim.
- `typos` skips `fixtures/`, where ISO country codes read as misspelled words.

## pnpm-workspace.yaml

`vite` is an alias for `@voidzero-dev/vite-plus-core` and must name exactly the version `vite-plus` does. Two copies of the core break the typecheck with duplicate `UserConfig` identities.

## tsconfig.json

- `allowImportingTsExtensions` and `erasableSyntaxOnly`: source runs as written. Node strips the types for the tests and Vite serves the source to the demo. Node can only strip types, so the checker refuses syntax that needs a compile step, such as enums and parameter properties.
- `customConditions: ["source"]`: workspace packages resolve to `src/`, not `dist/`.
- `isolatedDeclarations`: every export states its own type, so `vp pack` (Oxc) writes declarations file by file. An export whose type has to be inferred fails the build.

## fixtures/extract.py

Writes `fixtures/memo.vocab.json` (in the shape of the engine's vocab JSON) and `fixtures/memo.manual.json` (the CAPCO-2016 sections the memo cites, sliced by page) from an engine checkout:

```sh
python3 fixtures/extract.py <engine-checkout> <ism-ismcat data/ISMCAT dir>
```

It checks every citation quote the memo and the help entries use against its slice; a quote it can't find fails the run. It is not a build step. Run it by hand when the engine's data moves, and review the diff. Both outputs are written as the script writes them and are never reformatted. A three-letter group such as NSG is a tetragraph-list value there, not a country. A section's page range comes from `CAPCO-2016_citation_index.yml`, except NOFORN, whose node runs to p168, past PROPIN; its range is the pages it occupies.

## fixtures/extract-selected-audience-vocabulary.py

Pairs the selected-audience reader with an engine build's recipient register. The `values.rs` it reads must come from the same build as the engine artifact named beside it; `--check` refuses a mismatch. Its module docstring is the `--help` text (`argparse` reads `__doc__`).

## tools/decision-lint/decision-lint.py

- `--pr` resolves the PR's exact base SHA, head SHA and body through `gh`. A hand-picked `--base origin/main` drifts as soon as another PR merges after the local fetch, and the diff, and so the set of applicable decisions, no longer matches what CI used.
- Before diffing, it fetches both commits: the worktree may never have fetched the PR's head, or may hold an older `main` than the base GitHub diffed against.
- The module docstring is the `--help` text (`argparse` reads `__doc__`).

## packages/core/src/engine.ts

- **A reply is held to its request.** Both replies must be about this document and revision, these settings, these answers and these bytes, and must repeat the request's `ask`. A reply made for something else can look sound on its own; its corrections would then be written over the wrong text, or its verdict would stand for an answer the engine never took. Four of a reply's lists (`repairs`, `authority`, `banner_edges` and a banner's `lines`) don't say what they were made for. The portions and banners in the same reply vouch for them, so a reply with neither has those lists refused too.
- **Answers are rebuilt every time.** Each answer is built from the question as the engine asks it of this text, never resent from an older review, so an answer whose marking changed is asked again. Settling one question can raise or settle another, so `review()` asks again until every answer the person gave is in.
- **Answers are compared by what they answer, not where.** Text a person said is not a marking, and a repair, both change the numbers the engine gives its markings. The engine lists the answers it took under the new numbers.
- **Card ids survive edits.** A card at the same place keeps its id. After an edit, only words that occur once on both sides are known to be the same words, so a repeated marking that moved may get a new id.
- **Where a span stands after an edit.** With the edits that made the change, the answer is exact. Without them, only what stands before the first difference or after the last one is sure. Where whole lines came or went, a place holds only with its whole line after it.
- An unread marking holds the document until someone looks at it or rewrites it (MD-0012). Leaving it as written signs off every part of it the engine could not read.
- One question a page for what its banner carries and no portion does. The engine asks it of every banner line and every portion; one answer settles them all, so the person sees it once.
- **One card for a banner line that is too high.** The top and bottom lines of a page say the same thing, so one card corrects or keeps both. They stay two cards when they are written differently or need different corrections.
- **One card for a finding that repeats.** The engine says a repeated finding once and lists its other places. The review keeps it that way when there is nothing to do at a place but read it, so the same note at 50,000 places is one card and not 50,000. A place gets a card of its own when something is done there: a correction, an answer, a critical marking, or anything a person must act on. For example, `(S//NF/EYES)` three times gives one card for the retired `EYES`, and three for the corrections. `places` holds every place, so each one is still underlined.
- **A gap in a list hides nothing.** The engine marks the missing country in `(S//REL TO USA, )` as a mask with no letters. When the marking's text is the document's own, that mask gets `len: 0`. Without it the state log would treat the marking as partly hidden and drop every answer about it.
- An offer equal to what is already written is dropped: it could never be done.
- **Refused corrections.** The engine decides what counts as refused; the kit only tells it what happened. `written` lists each correction the kit put in since the last review, so text that is put back reads as undone. A correction the person took back is left out, because its text is already the old one. The authority block is left out too: it is an answer, not a correction of a marking. `kept` lists the corrections kept as written, and `offer_again` the ones where that was taken back. Both need the engine's rows first, for the place of each one, so `review()` asks once more when there is something new to say.
- A row the person refused builds the same card as before, from `offered`, so the correction and its choices are never lost. Only `sure` leaves it out.
- When the engine gives no corrections (`withheld`), its reply has no `decisions`. The review then hands back the string it was given, so nothing is forgotten.
- **Taking a block out.** An authority correction with an empty `becomes` takes text out. It has nothing to quote, so its card shows no marking, says "Take it out", and can be kept as written. A copy of the block on another page has its own row and its own card.
- **A blank Classified By line gets one card.** The engine lists the line as missing and also offers to fill it. The correction holds the document until it is written, so the authority block card leaves that line out. The place to fill is empty, as it is for a missing banner line, so the correction never claims a finding: it would take the missing banner's.
- **An overall classification line is kept the way a banner line is.** The engine says how wrong the line is: a warning means only the level is too high, and an error means more. Only a warning can be kept.
- A banner line or authority block Marque added belongs to the document once written. Only a correction goes back.
- A filled authority block is written once every line has a value. A block Marque didn't write, or that someone edited since, is left alone.
- **Reasons for classification come from the engine.** When the whole block is missing, `review()` asks `vocabulary` for `{"list":"reasons"}` once per engine and gives the Reason field its `choices`. The kit holds no copy of the list. A build without the call, or one that refuses it or answers with something else, gets the older card: no Reason field, and a sentence that says to write the block by hand.
- Derived From and Reason stand in for each other (`instead_of`). The later answer counts and clears the earlier one, so a block never gets both.

- **A document with no markings gets one question.** The engine's rows that add `UNCLASSIFIED` stand for one answer, so they never become corrections of their own. The finding has the shape `absent`, like a missing portion mark, so it waits with a dashed line until finalize. Such a reply has no portion and no banner to vouch for its `banner_edges`; the `no_markings` finding in the same reply does that.
- **The country a list lacks.** A list that ends in a comma, such as `(S//REL TO USA, )`, asks for the country alone. `GBR` goes after the comma; a whole marking typed there is written as it stands.
- **The other marking the author wrote.** The engine sends it as `instead`. It stays on the card after the correction is in, so choosing it then writes over what Marque wrote.

## packages/core/src/cursor.ts

- **Leaving a marking alone while it is typed is the kit's job.** The engine isn't told where the cursor is: the same text must always get the same answer. The kit keeps the last answers and asks again when the marking is closed or the cursor leaves it.
- A parenthesis starts a marking only at the start of a paragraph, after its number, or once it holds `//`. So `(known as the North Desk` in a sentence draws nothing.

## packages/core/src/headings.ts

The maintainer wrote these headings on 1 January 2027, row by row. Keep the wording. Three choices are ours:

- A heading that fits a portion and a banner line alike has no `Banners:` or `Portion:` in front, such as "Missing control". When a portion heading's finding is on a banner line, `headingFor()` writes `Banners:` instead.
- `likely_recipient` and `likely_owner` ask "Did you mean to include Monaco?", because the code is a real country that rarely belongs there. It isn't an unknown one.
- "can't be commingled" is for the kinds that the engine says a source list never makes acceptable (`cited_sources_allow` is false). The others say "shouldn't" and name the source list.

## packages/core/src/marking.ts

- **A run of text can arrive as one token.** When the engine can't read part of a marking, it sends the rest as one or two long pieces. `tree()` cuts such a piece at the usual places (`//`, `/` and list commas), so it can wrap. A piece with none of these stays whole, because it is one token, such as `SAR-BUTTER POPCORN`.
- **Unread letters may break anywhere.** They aren't a known token, and there is no limit on how long they are.

## packages/core/src/session.ts

`ReviewSession` keeps the turns in order so a slow answer never lands on newer text and an act never lands on text it was not about.

- Every turn writes. An act that lands during a turn is written by the next turn, whichever call starts it.
- Before writing, the session checks that the document, the settings and the person haven't moved since the review. If they have, it finds the same cards again first, and looks once more.
- Only what the person saw is written. A correction that now says something else is shown to them first.
- It reads the document again after a write even when nothing went in: a host that tried may have changed it.
- Edits written but not yet reviewed are kept while the engine is down, and are not written twice.
- New settings get a new revision, so an answer made under the old settings can't pass for one made under the new. The settings are read each time the engine is asked, because the host may change them during a review.

## packages/core/src/native-wire.ts

- Only bounded JSON enters a parser (`maxBytes`). A parsed view is frozen, so `docView` shares it without parsing or copying it again.
- `atEachPlace()` is a generator, so a finding with very many places never has to be written out in memory. A later place has no `scope_id` and no `rests_on`, because the engine gives those for the first place only.
- A counted date is `years` after a date. 29 February becomes 1 March in a year that has no 29 February.

## packages/core/src/notices.ts

`noticeString()` keeps a blank in parentheses. The engine reads a blank left in the document as missing, so the notice stays open until a person fills it.

A heading is a few words, like the ones in `headings.ts`: “Missing NATO statement”. What can hurt stays in view under it: what a reworded notice leaves out, such as who to contact, and that a FISA warning may be for the wrong agency. The background is behind Why?.

A notice that only a source brings is a statement, not a question: “may be needed”, which source, and the text to insert. Marque can't know which information the writer used, so the card never turns gold. File names can be long, so these lines wrap inside a name. They are never cut off.

## packages/kit/src/live.ts

- **What goes in by itself.** Only a sure correction that replaces text. Text that appears where the person is writing would move their words, so new lines wait for finalize. A banner line that is too high isn't among the corrections Marque is sure of, but Live lowers it too, because the banner is meant to follow the portions as the person writes (MD-0033). **Undo** keeps it high, and that is recorded (MD-0029).
- **Typed or put in.** A marking is left alone only when the change is inside it. A paste, or anything else that changes more than the marking under the cursor, is checked at once. A pasted document often leaves the cursor in its last banner line, and it must not wait for the cursor to move. A surface that doesn't know yet where the cursor is says so with `holds()`, and the first marking it reports the cursor in is left alone.
- **A line under every place.** A question about a banner is drawn at the top and bottom lines alike. A line with nothing under it looks finished.
- **Five rounds.** One correction can lead to another, such as a portion and then its banner line. After five rounds without typing Live stops, so two corrections can never chase each other.
- **A correction put back stays back.** The act is in the log and the engine is told, so it comes back as something the person can do, not as something Marque does.
- **Several findings on one marking show it once.** The first card quotes the marking, and the cards under it leave it out, so the whole stack is more likely to fit on the screen.
- **A card grows for a long token.** A token never breaks, so the card at the cursor is as wide as its longest token, even past 320px. Otherwise the end of the token would be cut off.
- **The card never traps anyone.** It closes on typing, on leaving, and on Escape. After Escape it stays away until the cursor goes to another marking. Tab from its last control goes back to the text.
- **When the space for a missing portion mark appears.** Only when the paragraph has a letter in it, has no mark, and the cursor has left it. There is no timer, because any delay is too short for someone. Once it is there it stays when the cursor comes back, so it doesn't jump away from the person who came to fill it.
- **Only a real change is tinted.** Something taken out has no letters to tint, and a marking that changed as a whole has no part to point at. Both get the underline alone.
- The gate opens in a window only when there is no pane, and typing closes it: the text changed, so its answer no longer stands.
- **`next()` goes on from the last place the cursor was.** A button takes focus out of the text, so there is no cursor when it is pressed. Without the last place it would show the first thing every time.
- **The gate takes focus on its heading.** A screen reader then reads what stands in the way before it reaches the first field, and the next Tab is that field.
- **A failed check is said out loud.** Lines go away when a check fails, and text with no lines looks finished. The pane says so where there is one; without one, the notice does.
- **Finalize writes the banner lines on show.** When the page shows them with `banners`, the person has been looking at them, so asking again would be a question with one answer.

## packages/web/src/index.ts

- **The color behind a banner line covers every row it wraps to.** The color is drawn on the copy of the text, which can't say how many rows a line took, so `lay()` counts them each time the copy is laid. Without it the second row is white words on white paper.

## packages/web/src/slot.ts

- **Backspace and Delete skip the space.** It isn't in the document, so they take the document's next character on the other side of it. Backspace at the start of a paragraph still joins it to the one above.
- A textarea can't hold a colored box, so the space for a missing mark is real text in it: parentheses around figure spaces, with a word joiner at each end so a line never breaks inside. `withoutSlots()` takes it out of everything Marque reads and everything a person copies.
- Places in the box and places in the document differ by the spaces before them. `toBox()` and `toText()` turn one into the other, and nothing else may.
- A person who types half over the space leaves stray filler behind. `strayFill()` finds it and the next keystroke removes it.

## packages/kit/src/icons.ts

The flag for banner lines and the undo arrow are Carbon's. Carbon has no parentheses, so that shape is ours. Each replaces a word that stays in the heading for a screen reader, and as a tooltip.

## packages/kit/src/render.ts

- **Where else a finding stands.** A card with `also_at` names up to five other paragraphs or pages and counts the rest: "The same at paragraph 5, paragraph 9 and 12 other places."
- **The undo window (MD-0023).** For `UNDO_MS` after an act, the card's place shows what was done and an Undo. Hovering or focusing the strip stops the clock; leaving starts it again. One strip at a time: the next act replaces it. Undo is offered only while the act is still the one in force on its finding: a re-lint may have put another question or marking under the same id, and Undo must not bring the old one back over it. An artifact's apply or removal can be undone only until the host writes it, because core has no reversal of a written one. A browser that sends no `focusout` when a focused strip is removed must not leave the clock stopped.
- **Focus after a redraw.** A redraw replaces the pane. Focus goes back to the same finding's card, or to its row when the card is closed, so a keyboard user isn't sent to the top.
- **Drafts.** What the person picked or typed and didn't send survives a redraw, keyed by the question as well as the id. While History shows, Findings drafts are held for when it comes back.
- **Announcements.** A new Action required is announced in a polite live region; findings already there at mount are not news. An old announcement is cleared so nobody finds it later.
- **Theme on mount.** The kit root carries the tokens. When a theme is set above the mount on an element that isn't a kit root, the root `mount()` makes follows it, because its own light defaults would otherwise win over what it inherits. A theme the host later sets on the root itself stops that mirroring.
- Every mount is its own container-query container, so a card's narrow rules follow its pane, not a wider ancestor.
- **Host acknowledgements.** A refusal belongs to the document and basis it was issued against; if those moved while the host worked, it is left alone for the person to retry. A committed acknowledgement that arrives after the view lost write authority stays in history but triggers no write. A concurrent acknowledgement can carry an older snapshot; the newer history is kept unless the incoming log contains it exactly.
- **Picking reasons.** The list stays closed until the person asks for it, because most documents are derived from a source. Picks are joined with `; `, and a typed reason replaces them. The full clause is tied to its checkbox with `aria-describedby` whether or not it shows, and it sits outside the label, so the checkbox's name stays short.
- A read-only host can write nothing, so a required artifact nobody can write holds the document.

## packages/kit/src/help.ts

- The tier-1 tooltip is hoverable (WCAG 1.4.13): leaving the token gives the pointer a moment to reach the tip, and the tip keeps itself open.
- The tooltip is placed inside the token's landmark, so a screen reader finds it where the token is. It opens below the marking, or above when there is no room.
- `describe()` shows a control's longer words on hover and on focus. Escape puts them away and does nothing else, so the card stays open. They go beside the control, or above it in a narrow pane, so they never cover the next choice in the list.
- `float()` measures where a fixed overlay lands. A `.mq` root is a container, and a container is the containing block for its fixed children, so their origin can't be assumed to be the viewport.
- The manual's tables carry `<b>` and `<br>`. They are built as nodes and never parsed as HTML.
- The lookup's spelling match counts an edit distance of at most 2, so a long paste never builds the full matrix.
- An override from the Why popover is recorded once: the popover closes first, so the button can't record it twice, and focus is back in the pane before it redraws.
- The manual passage scrolls, so it takes keyboard focus.

## packages/kit/src/theme.ts

- A host's own `.mq { … }` rule is not a theme block. The shipped token blocks are found by the kit's own theme selectors, so a bundled, inlined or renamed `theme.css` still counts. The first block under a selector is the shipped one; the same selector again later is a host override.
- A fallback the gate sets is `!important`, so a host rule marked `!important` gives way too.
- A fallback can break a pair that passed before it, so the pairs run again until nothing moves.
- Print has its own black-on-white palette. Screen fallbacks step aside for print and come back after.

## packages/kit/src/kit.css

The browser's own placeholder grey in a field is too faint on a dark surface, so `.mq-field input::placeholder` uses `--mq-text-muted` at full opacity.

- A control is at least `--mq-target` high. The size follows the pointer and not the width of the screen, because a tablet is wide and is still used with a finger.
- At finalize the window is its own size container. Otherwise its authority block would follow the width of the page behind it, and stay in two columns on a phone.
- In forced colors a button gets a border, because the system takes its background away.

## demo/live.html and demo/live.ts

- The page stays hidden until its fonts are in and the boxes fit their text, so nothing moves after it is first seen. It shows after three seconds in any case.
- A textarea doesn't grow with its text. Each one is fitted again when the window changes size, and a page that is scrolled stays where it was.
- Another example replaces the document in place and doesn't reload the page, so the theme and the keyboard's place are kept.
- F8 isn't on a phone's keyboard, so the strip at the bottom has a button that does the same.
- **The strip stays after finalize.** Marque then writes the banner lines into the text, and a text box cannot center one of its lines. The strip stays over the written line and the box moves up by the rows it covers, so the paragraphs stay where they were. Put the cursor in the line, or press the strip, and the line itself shows, so it can still be edited. It also shows when something in it needs the person. A banner line the person typed is never covered.
