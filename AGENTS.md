<!--
SPDX-FileCopyrightText: 2026 Knitli Inc.

SPDX-License-Identifier: AGPL-3.0-only
-->

# AGENTS.md

Guidance for anyone working in this repo, person or coding agent. `CLAUDE.md` is a symlink to this file; edit this one. The kit is the human-facing half of Marque; the engine is a separate Knitli project. The kit contract in docs/CONTRACT.md is the public boundary.

## What this is

A UI kit for hosts that show Marque findings to a person: a web page, a Word or Outlook task pane, Marque's own surfaces. TypeScript and plain CSS, no framework, no runtime dependencies; `vp pack` builds each package's `dist/`. A pnpm workspace:

| Path | Package | What it is |
|---|---|---|
| `packages/core` | `@knitli/marque-kit-core` | The logic with no DOM: the contract as types (`types.ts`), the state log (`state.ts`), the rungs and sections (`attention.ts`), the marking's structure and HTML string (`marking.ts`), and readers for the engine's native wire (`native-wire.ts`, `native-proposal.ts`). |
| `packages/kit` | `@knitli/marque-kit` | The DOM and the CSS: `live.ts` (Marque while a person types), `render.ts` (card, pane, gate, receipt, `mount()`), `marking.ts`, `help.ts`, `theme.ts`, `theme.css`, `kit.css`. |
| `packages/web` | `@knitli/marque-kit-web` | Marque's lines on a web page's own text boxes, for the kit's `mountLive()`. |
| `packages/word`, `packages/outlook` | `@knitli/marque-kit-{word,outlook}` | Host adapters for inline marks. Placeholders: published, but export nothing yet. |
| `apps/office-addin` | private | The Word task pane: it checks the open document with Marque's browser build, and shows the sample memo without one. See its README. |

Each package has a README; keep it current when its exports change. `docs/` is the design the code implements. `fixtures/` is the memo every example uses. `demo/` renders it. `evidence/` holds the verification notes for engine-paired runs (local inputs, hashes, commands); they record a past run and are not rerun by CI.

## Fixed, by decision

These are not style preferences. Each is a binding maintainer decision, recorded in [docs/maintainer-decisions/](docs/maintainer-decisions/decision-index.md) as `MD-NNNN`. Docs and test names cite those IDs. If a change conflicts with an active record, stop and get a new ruling from the maintainer; don't change the code first. Engine behavior is decided in the Marque engine project; this repo doesn't cite its records.

- **Five rungs, computed in the kit.** `rung()` in `packages/core/src/attention.ts` is the published derivation ([docs/DERIVATION.md](docs/DERIVATION.md)): `needs_person` × `blocks` × host moment. The engine never emits a rung; severity never sets one.
- **Gold = must act. Blue = can act.** Nothing else is gold. Gold appears on Action required and Blocking only.
- **Shape carries meaning, color rides along.** Thin green underline = changed, with the part that changed tinted (MD-0030); 2px dotted act-ink = can act; 3px double attn-ink = must act; dashed = absent. While a marking is still being typed: lavender dashed, "not final", which is not an attention color. On cards: `.mq-card.can-act / .must-act / .absent`. A greyscale print and forced-colors mode still read.
- **Question first.** In the pane, when a finding asks, the question is the card's heading; the marking is context; `says.text` explains; `Why?` and the citation sit in the footer. At the cursor a card is a few words and the choices, and everything else is behind `Why?` (MD-0033).
- **A free answer is always possible.** Every prompt in the pane has the typed field, whatever the options. At the cursor the person types on the page. There is no "not my call": it is their call (MD-0031).
- **No Undo on a fix the person must own. An override is recorded.** "Keep as written" exists on Noticeable and Advisory, and on any rung for a banner line whose only fault is a level higher than its portions need (MD-0029). The audit reports the finding as-is.
- **Advisory when the safe reading is one the author wrote; Action required when the safe form is one nobody wrote.** The NF/REL TO portion is Advisory (REL TO offered back). A fallback Marque made up is not a reading. A joint marking that leaves out the U.S. is completed without asking (MD-0027).
- **Light is the default theme.** No attribute, or `data-mq-theme="light"`, on the kit root (`.mq`). `dark` and `auto` are opt-in. The theme attribute goes on the root, not on `<html>`.
- **Theme is free; behavior is fixed.** Hosts may set `--mq-*` tokens. They may not change the rungs, the shapes' meanings, the fit rules, the free answer, or the override record.
- **Judge the text, never the person.** Messages say what the marking is and what Marque did. Never "you forgot".

## Markings (packages/core/src/marking.ts, packages/kit/src/marking.ts, docs/THEME.md "Fit" and "Long markings")

- One structure, two outputs: core's `tree()` is the marking; the kit's `render()` builds it as DOM and core's `html()` writes it as an escaped string for server-rendered, no-JS pages under a strict CSP. Change the structure in `tree()`, never in one renderer. `test/dom/marking.test.ts` holds them equal. Classes and attributes only; never an inline style.

- A marking is `.mq-mark > .mq-l (layer) > .mq-i (token)`; all three `nowrap`; `<wbr>` between layers and between tokens. Break order: between layers (`//`) → after a list comma → between tokens → before `/`. **Never inside a token**: `REL TO`, `TOP SECRET`, `SI-G`, `DISPLAY ONLY`.
- If it had to wrap, `settle()` adds `.stacked`: one layer per line, hanging indent .65em. CSS alone wraps greedily and orphans `GBR)`.
- Never truncate, scroll or shrink below 13px (`--mq-size-sm`). `.xs` is 12px for the receipt only.
- Four forms: **full** (reference; copy, audit, print; the only one that may scroll, inside a popover), **folded** (`.mq-fold`: heading + first three codes + "+N more", act-ink), **summary** (`.mq-count` first…last · n), **diff** (`.differs` gold tint on the layer that differs between readings).
- A marking over 4096 bytes is never inline, and anything past ~1000 bytes goes to the full form in a popover.
- A mask is a typed region: `.mq-mask` (unidentified: the letters as written when the engine sends them, else `_`).
- A foreign owner the document names is always shown, in markings and in messages, also when another portion on the page conceals its source (MD-0028). `FGI` with no code names no owner, so there is nothing to hide.
- Until the engine emits `layers`, `parse()` derives layers from the string. That is a fallback; don't extend it into a grammar. When the engine emits `layers`, they are used as-is.

## Copy rules

- Plain language, for the classifier reading it. No rule ids, type names or spec numbers in user-facing text.
- A recognized marking is quoted exactly, in the mark font, never paraphrased.
- Stamps are words ("Needs you", "Changed", "Done"), never icons alone.
- Citations: `CAPCO §H.8 p151` with the verbatim `short` quote. **Verify every citation against the cited manual before it lands.** A citation that can't be traced to a real passage is removed, not left pending. The maintainer's note on §H.3 p57: JOINT can be a banner, but not on a U.S. document, because like non-U.S. classification it yields to unilateral U.S. classification; the banner carries FGI with the co-owner codes.
- EO 13526 §1.4 has eight categories, (a)–(h).

## The memo (fixtures/)

Every example in the docs and the demo uses the same six paragraphs. Keep it that way; a new example that needs a different case extends the memo rather than inventing a second document.

All documents and markings in this repo are fictional examples.

| ¶ | As written | Finding | Rung |
|---|---|---|---|
| 1 | `(U)` | — | — |
| 2 | `(S//REL TO USA FVEY)` | comma added (§H.8 p151) | Noticeable |
| 3 | `(//JOINT S AUS GBR//REL TO USA, GBR)` | U.S. added to the joint owners, Australia to the release list (§H.3 p55) | Noticeable |
| 4 | none | portion mark absent (§C p25); only the author knows | Action required / Blocking |
| 5 | `(S//NF/REL TO USA, GBR)` | NOFORN kept, REL TO offered back (§H.8 p145); banner becomes NOFORN (§H.3 p57) | Advisory |
| 6 | `(C//REL TO USA,  GBR)` | extra space removed | Quiet |

Row 3 is completed without asking, as `(//JOINT S AUS GBR USA//REL TO USA, AUS, GBR)` (MD-0027); the engine does the same. Tests that need a question with several readings use `packages/core/test/choices-finding.json`, the question this row used to ask.

Row 4 is the hand-written oracle. The engine's finding needs a person but never holds the document, so at finalize the gate lists it as still open and the document can go out.

Banner derived: `SECRET//FGI AUS GBR//NOFORN`, or `…//REL TO USA, GBR` if ¶5's alternative is taken. CAB: Classified By known from identity; Derived From blank; Declassify On waits on Derived From.

`fixtures/memo.findings.json` is a hand-written oracle in the contract's shape. Rule predicate ids in it are illustrative until wired to the engine's catalog; spans are byte offsets into `memo.txt`. When the engine emits this shape, the file becomes a parity test. `packages/core/test/fixtures.test.ts` holds it, and the vocab and manual fixtures, to `packages/core/src/types.ts`: a slot the types don't name fails, so a new field goes in the types first.

## Never

- Never introduce a color, size or shape outside `theme.css`. `kit.css` and `render.ts` read tokens and class names only.
- Never put a color-only signal anywhere; every state has a shape or a word.
- Never render a template label or an internal id to a person.
- Never let a marking break inside a token, truncate, or shrink below 13px.
- Never show a generated value as applied; the host applies.
- Never hide an override.
- Never fabricate or copy a citation without re-verifying it at the new site.
- Never add a framework, a second build step, or a runtime dependency without a maintainer decision (MD-0020, MD-0022).
- Never touch the DOM at runtime in `packages/core`: Outlook's send handler may run it without one. DOM types are fine; `document`, `window` and element constructors are not.
- Never type a contract slot as `any`, or widen one to quiet the checker. A shape the engine emits goes in `packages/core/src/types.ts` first.

## Working here

- Before changing code, run `python3 tools/decision-lint/decision-lint.py applicable --paths <files>` and read every record it returns. Every PR body carries the `[maintainer_decision_impact]` TOML block that `decision-lint.py changed` prints; the `Maintainer decisions` workflow checked it on PRs (bot PRs from dependabot, github-actions and release-please are exempt). That PR check is paused until the reverse path work is done, so run `decision-lint.py changed` yourself; the workflow still validates the registry on pushes to `main`. See [docs/maintainer-decisions/decisions/README.md](docs/maintainer-decisions/decisions/README.md).
- Read the package's README before changing its public surface, and update it in the same change.
- `pnpm check` (format, lint, typecheck) and `pnpm test` (in each package, node runs `test/*.test.ts` as written; in the kit, `vp test` runs `test/dom/` under happy-dom) before a commit. A rule that shows in the DOM gets a test in `packages/kit/test/dom/render.test.ts`. `pnpm fix` formats. `pnpm build` writes each package's `dist/`. Workspace packages import each other by name; the `source` export condition points them at `src/`, so tests, typecheck and the demo run on source. `pnpm demo` to look. Every package needs Node 24 or later (`engines: >=24`); Node 20 and 22 are end of life. The repo's own tooling and CI run Node 26. Markdown and the two extracted fixtures aren't formatted: a renumbered list changes what a doc says. CI (`.github/workflows/ci.yml`) runs check, test and build on every PR and push to `main`; `.github/workflows/maintainer-decisions.yml` runs `decision-lint` (Python 3.11 or later, stdlib only).
- Commits on `main` (squash-merge PR titles) are Conventional Commits: release-please versions each package under `packages/` from the commits that touch its path and writes its `CHANGELOG.md`. See RELEASING.md.
- Check contrast when a token changes: the pairs and floors are `PAIRS` and `SIZES` in `packages/kit/src/theme.ts`, explained in [docs/THEME.md](docs/THEME.md) (`mq.theme.check`). AA 4.5 on text pairs, 3.0 on lines and focus. `packages/kit/test/theme.test.ts` fails when `kit.css` or `theme.css` paints a pairing that isn't measured there or excused in the test with a reason; a new color use means deciding which.
- The docs under `docs/` are the source of truth. Design specification for `@knitli/marque-kit`. Edit here.
- Engine gaps are tracked as issues and get a row in `docs/ENGINE-ASKS.md`.
- No comments in code, scripts, tests, workflows or settings files, in any language. JSDoc and Python docstrings count. A reason worth keeping goes in a name, a type, a test, or a doc: `docs/IMPLEMENTATION-NOTES.md` has a section per file, and a package's README covers what its users need. Only a comment that a program reads stays: a license header, a shebang, `/// <reference>`, a linter directive, the version after a pinned action. `python3 tools/no-comments-lint/no-comments-lint.py` checks every file git tracks, CI runs it, and `--fix` deletes what it finds. `scope.toml` beside it lists what it leaves alone, each with a reason. The engine repository keeps the same tool; change both together.
- SPDX header on every file: `SPDX-FileCopyrightText: 2026 Knitli Inc.` / `SPDX-License-Identifier: AGPL-3.0-only`. A file that can't carry a comment (JSON, lockfiles, `memo.txt`) goes in `REUSE.toml`. CI runs `reuse lint`.
