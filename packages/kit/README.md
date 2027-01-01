<!--
SPDX-FileCopyrightText: 2026 Knitli Inc.

SPDX-License-Identifier: AGPL-3.0-only
-->

# @knitli/marque-kit

The Marque UI kit: the finding card, the decision prompt, the pane, the finalize gate, the derivation panel, the audit receipt, help in three tiers, and the theme layer. It turns Marque's findings into one of five rungs of attention and shows each with a shape, not just a color.

TypeScript and plain CSS. No framework. Its only dependency is [`@knitli/marque-kit-core`](https://www.npmjs.com/package/@knitli/marque-kit-core), the same project's DOM-free half. Needs Node 24 or later where it is installed and a DOM where it runs.

```sh
pnpm add @knitli/marque-kit
```

## Exports

| Import | What it gives you |
|---|---|
| `@knitli/marque-kit` | `mount()`: the pane wired to the kit's state, the one call most hosts need. Also each component on its own: `card`, `row`, `pane`, `status`, `artifact`, `gate`, `showGate` (the gate drawn in place, keeping focus and what was typed), `derivation`, `receipt`, `noticeCard` (a warning or notice the document needs, or might), and `sourceList(finding, text, otherParts?)` (the source list a native authority block finding generated; when a source is named in another part of the document, `otherParts` maps that part's `contribution_id` to its text, and the call throws if that text is missing); and `rung`, `markClass`, `sections` from core. |
| `@knitli/marque-kit/review` | `mountReview()`: the pane, the gate and one button for the corrections Marque is sure of, on a live document. You bring the engine and say how the document is read and written. |
| `@knitli/marque-kit/live` | `mountLive()`: Marque while a person types. Sure corrections go in by themselves, thin lines show what needs a look, and a card at the marking explains it. The pane is optional. |
| `@knitli/marque-kit/marking` | `render()` a marking as DOM, `settle()` to stack one that wraps, `enhance()` for markings a server wrote with core's `html()`, `unfold()`, `relabel()`; core's pure marking functions, re-exported. |
| `@knitli/marque-kit/help` | Help in three tiers (`tip`, `explain`, `why`, `passage`), the vocabulary `lookup`, `tips()` for tier-1 help on server markup, and `float()` for popovers. Renders the engine's help text; writes none of its own. |
| `@knitli/marque-kit/theme` | The theme gate: `check()` measures a root's `--mq-*` tokens against the contrast and size floors (`PAIRS`, `SIZES`); `watch()` re-checks. |
| `@knitli/marque-kit/theme.css` | The tokens (light default, `dark`, `auto`), the fit rules, the four shapes, print and forced colors. |
| `@knitli/marque-kit/kit.css` | The components, built only on `theme.css`. |

## Mount the pane

Load both stylesheets, then mount into an element:

```js
import '@knitli/marque-kit/theme.css';
import '@knitli/marque-kit/kit.css';
```

A host connects the pane to its trusted workspace. `trustedWorkspace` below is the host's own storage adapter, not an API supplied by this kit:

```js
import { mount } from '@knitli/marque-kit';
const state = await trustedWorkspace.loadState(documentId);
const p = mount(el, {
  doc,
  state,
  actBinding: await trustedWorkspace.currentActBinding(documentId),
  vocab,
  moment: 'editing',
  onAppend: async (request) => {
    // Persist the exact request before attempting its ordered append, so an uncertain outcome
    // can be retried after a pane restart with the same requestId.
    await trustedWorkspace.stageAppend(documentId, request);
    // The workspace atomically consumes the staged row with the checked result.
    // On commit it also persists a recoverable write-outbox item before returning;
    // on refusal it retains the unsequenced request and returns the refusal without writing.
    const result = await trustedWorkspace.append(documentId, request);
    return result; // { status: 'committed', state, entry, replayed } or { status: 'refused', state, reason, pending? }
  },
  onChange: (state, notice) => {
    if (notice) {
      // Run/recover only this request's still-pending write. The host deduplicates
      // by requestId, acknowledges the real write, then evaluates the document.
      void trustedWorkspace.resumePendingWrite(documentId, notice.requestId, notice.entry);
    } else {
      // Bookkeeping such as `seen`; committed state was already persisted by append.
      void trustedWorkspace.saveState(documentId, state);
    }
  },
  onHelp,
  onJump,
});
p.update({ doc });              // after a re-lint; async hosts add { linted: n, seq }
p.update({ moment: 'finalize' }); // the host's moment; the kit never guesses it
p.update({ open: id });         // an Office host's cursor in a marking: its card opens, focus stays put
p.destroy();                    // when the pane goes away
```

The trusted workspace must keep committed history, pending refusals, and the write outbox private to that host. A refused request stays outside ordered history; the same request key can be retried after the host repairs unknown history, while sequence exhaustion is terminal for that chain. A replay reports the original entry with `replayed: true`; the host resumes only its still-pending write by `requestId`, and does not create a second log row. A physical write is not confirmed until the host acknowledges it and a fresh evaluation reflects it. Do not store this interaction log in document metadata, a seal or a portable sidecar.

The repo's demo uses the same checked append helper over an in-memory variable so a normal answer can be demonstrated. Its state resets on reload and is not a trusted durable workspace. `@knitli/marque-kit/help` has what a host needs to answer `onHelp` and `onLookup`. The contract's types and state log are `@knitli/marque-kit-core/types` and `@knitli/marque-kit-core/state`. At mount the kit measures the host's `--mq-*` tokens against the contrast and size floors (`@knitli/marque-kit/theme`); a failing token falls back to the shipped value, and the report is `p.theme` and `onTheme(report)`. Under forced colors the system palette stands and only sizes and the mark font are measured. When the room the host gives the pane is under 240px, the report says `narrow: true` and the kit shows rows only: opening one calls `onOpen(f)` for the host to show it its own way.

### The host object

`host` is everything the kit never decides: `moment`, `engine`, `readOnly`, `vocab`, and the callbacks `onAct`, `onHelp`, `onJump`, `onGate`, `onLookup`, `onReceipt`, `onNotice`, `onRetry` and `onReport`. Every callback is optional. A missing one leaves its control in place but inert, so the layout is the same in every host and the person can still see what is possible. Leaving a callback out never removes the control, so it can't be used to hide the free answer or "Not my call".

## Check a live document

With Marque's browser build, `mountReview()` runs the whole loop. Here the document is a string:

```js
import { applyEdits } from '@knitli/marque-kit-core/engine';
import { mountReview } from '@knitli/marque-kit/review';
const live = mountReview(el, {
  calls,                          // { check, proposals, vocabulary }: the browser build, or a worker that runs it
  document: { chain_id, source_id, contribution_id, viewer_id },
  person: { classifier_id: 'az123456' },  // optional: offered on a blank Classified By line
  read: () => text,
  write: (edits, reviewed) => {
    const did = applyEdits(reviewed.text, edits);
    text = did.text;
    return did.written;           // an edit left out is offered again
  },
});
await live.check();               // and again whenever the text changes
await live.finalize();            // checks once more, then shows the gate
```

For example, `(S//REL TO USA FVEY)` comes back as a card marked "Correction". Nothing is written until the person presses Apply; then `write` gets one edit, `(S//REL TO USA, FVEY)`, and the document is checked again. History is in memory only: a host that has to keep it uses `mount()` and its own workspace. A correction the person undid or kept as written is not applied by `applySure()` again while the pane is open. To remember that longer, save `live.session.decisions` and give it back as `decisions` ([core's README](../core/README.md), "Remember what a person refused").

`mountReview()` returns `{ pane, session, check(), finalize(), sure(), lowers(), applySure(ids?), applyBanners(), edit(), destroy() }`. `sure()` lists the ids of corrections Marque is sure of that nobody has settled; `applySure()` applies them as pressing Apply on each would, or only the ones you name. `lowers()` lists banner lines whose only fault is a level higher than the portions need: `applySure()` lowers one only when you name it. `applyBanners()` writes every banner line that is missing and that Marque has worked out. `edit()` goes back from the gate to writing. A citation opens the page of the manual it names when the engine has the `vocabulary` call. `overlays` names an element to open it in when the pane is not on the page. `onReview(review, error?)` runs after each review is on screen, or after one failed.

## Check while a person types

`mountLive()` puts everything at the cursor. It needs a surface: an adapter that reads, writes and draws on the host's own text. For text boxes on a web page, use [`@knitli/marque-kit-web`](../web/README.md):

```js
import { mountLive } from '@knitli/marque-kit/live';
import { textBoxes } from '@knitli/marque-kit-web';

const live = mountLive(
  { calls: engine, document: { chain_id, source_id, contribution_id, viewer_id } },
  { surface: textBoxes(el, { boxes: () => [...el.querySelectorAll('textarea')] }) },
);
await live.check();
```

What a person sees:

| They do this | This happens |
|---|---|
| Type `(S//REL TO USA GBR` | A lavender dashed line: not final. Marque changes nothing yet. |
| Type `)` | The text becomes `(S//REL TO USA, GBR)`, with a green line under it and the new comma tinted. |
| Type `(S//REL TO USA, ` and move on | A gold double line on a gold highlight. The card asks which country is missing, and the answer is typed on the page. |
| Write a paragraph with no portion mark and move on | A gold space where the mark belongs. They type `S//NF` in it, with or without the parentheses. Nothing appears while they are still in the paragraph, or when it has no words yet. |
| Mark a paragraph `(S)` under a `TOP SECRET` banner line | The banner line becomes `SECRET`. Its card has **Undo**. |
| Type `(//DEU please S)` | A thin dotted line, quieter than the others: this looks like a marking, but Marque didn't read it as one. It never holds the document. |
| Point at a marking or its paragraph, or rest the cursor in the marking for 2 seconds | A small card says what it is in a few words, such as "Missing comma". **Why?** opens the rule, and pressing the marking opens what each part means and the help search. |
| Point at a paragraph whose marking is fine | Nothing, if the marking can be seen. If it has scrolled away, a small box with only the marking. |
| Keep typing, or move away | The card goes away by itself. |

From the keyboard, Alt and the down arrow opens the card, Tab goes into it, Escape puts it away, and F8 goes to the next thing that needs an answer. Opening a card from the cursor is announced, and so is every correction.

- Only a correction that replaces text goes in while the person writes. A new banner line and an authority block wait for `finalize()`. A banner line that is too high is lowered as they write, unless they put it back.
- `pane` takes an element for the pane. Its cards have the whole question, the explanation and a field to type in; only the cards at the cursor are short. Without one, `finalize()` opens the gate in a window. If a check fails and there is no pane, a small notice on the page says so, with **Try again**. It goes away after the next check that works.
- `banners` is called with `{ page, typed, marking }` for every page each time Marque has checked, so the page can show each banner line as it stands. `typed` says the writer typed one themselves. `drawBanner(node, banner)` from `@knitli/marque-kit/live` draws one in the color of its level. With `banners` set, `finalize()` writes the lines that are shown and doesn't ask about them.
- `redraw()` draws the lines again, for a page that turned colors on or off.
- `readOnly: true` checks and explains, and never writes, not even at finalize.
- `pause(true)` holds every correction, and `step()` makes the next one. They are for demonstrations.
- A surface that shows its own pop-ups, as Word does, sets `popups`. Live then opens no card, and each line it draws carries `offers`: the markings a person can pick there. `load()` lets a surface read its text without blocking, and `holds()` says when corrections must wait.
- `times` changes how long each wait is, in milliseconds; `LIVE_TIMES` has the shipped ones.
- `mountLive()` returns `{ review, paused, waiting, check(), finalize(), next(), redraw(), pause(on), step(), destroy() }`. `review` is what `mountReview()` returns.
- An engine that says `(S//NF/REL TO USA, GBR)` has another possible reading gets it on the card, as "Use this instead". An older engine doesn't send it, and the card leaves it out.

`demo/live.html` in the repo is a working example.

## Reference

### `@knitli/marque-kit/marking`

| Export | Behavior |
|---|---|
| `render(marking, options)` | The marking as DOM, from core's `tree()`. Options are listed in core's README, "Marking options". |
| `settle(el)` | Call after the marking is in the page. If it had to wrap, it adds `.stacked`, so it always wraps one layer per line. Call it again when the container resizes; `resettle(root)` measures again after the room changed. |
| `enhance(root)` | For markings a server wrote with `html()`: settles each, measures again when the width changes, and opens folds on click, Enter or Space. Returns a function that stops it. Tier-1 help needs `tips()` as well. |
| `unfold(mark)` | Opens a folded marking the kit didn't draw, from its `data-model`. A layer marked `.differs` stays marked. |
| `relabel(node, vocab)` | Says every marking under `node` again in `vocab`'s words. A server marking keeps its own label unless it carries its model. |
| `el`, `say`, `button` | The kit's element helpers. `say()` sets text between backticks in the mark font; `button()` is never a form submit. |

### `@knitli/marque-kit/help`

| Export | Behavior |
|---|---|
| `tip(code, vocab)` | Tier 1: the authored plain line, or a group's members. Never a quote. `null` when the vocabulary has nothing authored. `hasTip()` says whether there is one. |
| `explain(code, vocab, host)` | Tier 2 for a token: Marque's words, then the manual's line, quoted and cited. `null` for a country or group, which have tier 1 only. |
| `why(finding, host, rung)` | Tier 2 for a finding: the rule in plain words, the quote, the citation, and what overriding costs when it can be overridden. Only Marque's own fix can be overridden. |
| `passage(citation, manual, host)` | Tier 3: the cited section, scrolled to the quoted sentence and highlighted, with Marque's plain reading first. A citation with no page, such as EO 13526 §1.5(b), shows its quoted words. A citation with no section says so. |
| `lookup(vocab, host)`, `answer(q, vocab)`, `result()` | The code lookup. `answer()` is its pure half. A miss is an answer that points at real codes: by name first, then by spelling, where a swap of two letters counts as one slip. |
| `tips(root, vocab, host)` | Tooltips on every `.mq-tok` under `root`. Hover opens after 300ms, focus at once. Escape or moving away closes. Enter on a marking code calls `host.onHelp({ kind: 'token', code, anchor })`; a country or group keeps its tooltip. Delegated, so it survives redraws. Returns a function that detaches it. |
| `float(content, anchor, { kind, onClose })` | Shows an overlay. `'pop'` sits below its anchor and closes on a click outside; `'window'` sits beside the pane and stays open. Neither is modal. Escape closes the innermost and returns focus. Returns `close()`. `closeWithin(node, { windows })` closes the overlays inside `node`; `windows: false` keeps windows open. |
| `entry`, `citation`, `cite` | A code's vocabulary entry; a help citation such as `§H.8 p145` as a typed citation; the citation chip. |

### `@knitli/marque-kit/theme`

`check(root)` returns `{ checked, rejected, width, narrow }`. Each rejected entry is `{ token, measured, floor, fallback }`. `fallback` is `false` when the kit couldn't read `theme.css` (served from another origin without CORS): the failure is reported, not fixed. Run `check()` again after the theme changes; it lifts its own earlier fallbacks first. `release(root)` puts back what the host had before the fallbacks.

`watch(root, onTheme)` checks again when `data-mq-theme` changes on the root or above it, when the scheme `auto` follows changes, when forced colors switch, when a stylesheet is added, removed or loads, when a web font loads, when print starts and ends, and when the pane crosses the 240px floor (`FLOOR`). Two things it doesn't see: background images and gradients behind the pane, and rules changed through the CSSOM (`insertRule`, `adoptedStyleSheets`). A host that changes rules that way calls `check()` again or mounts again, or a failing token goes unreported.

`ratio(a, b)` is the WCAG contrast of two opaque colors; `over(top, under)` lays a translucent color over an opaque one; `rgba(s)` reads `rgb()` and `rgba()` strings.

## Upgrading from 0.3

These are gone. Use `mountReview()` instead: Marque's browser build now sends the findings, the corrections and one verdict for the whole document.

- `installSourceMarkingSession()` and `renderSourceMarkingView()`, from `@knitli/marque-kit/marking`.
- The `nativeCabRequest` option of `mount()`, which showed one authority block's evaluation.
- The `nativeSemanticResultsRequest` option of `mount()`, which showed one viewer only the results cleared for them. Nothing replaces it.

## Theme

Hosts may set any `--mq-*` token on the kit root (`.mq`). Light is the default; put `data-mq-theme="dark"` or `"auto"` on the root, not on `<html>`, to opt in. Hosts may not change the rungs, the shapes' meanings, the fit rules, the free answer, "Not my call", or the override record. The tokens and floors are in [docs/THEME.md](https://github.com/knitli/marque-kit/blob/main/docs/THEME.md).

## Markings from a server

Core's `html()` writes a marking as an escaped string with no DOM (see [`@knitli/marque-kit-core`](https://www.npmjs.com/package/@knitli/marque-kit-core)). Serve `theme.css` and `kit.css` from your own origin, and put the markings inside `.mq` or an element with `data-mq-theme="light"`. With script off, the marking never breaks inside a token. Where script runs, enhance it:

```js
// in the browser, from a script file ('self')
import { enhance } from '@knitli/marque-kit/marking';
import { tips } from '@knitli/marque-kit/help';
const table = document.querySelector('#entries');
enhance(table);      // stack markings that wrap, re-measure on resize, open folds
tips(table, vocab);  // tier-1 help on each token
```

## Hosting offline

The kit fetches nothing. `theme.css` names Archivo, Literata, OCR-B and Fira Code but ships no `@font-face`, so an offline or air-gapped host serves the fonts itself: font files and a stylesheet with the `@font-face` rules, both from its own origin, which satisfies `font-src 'self'` and `style-src 'self'`. A font that isn't there falls back (system sans, Georgia, a monospace for markings); nothing breaks. [docs/THEME.md, "Hosting offline"](https://github.com/knitli/marque-kit/blob/main/docs/THEME.md) has the steps, the `--mq-font-*` tokens and the fallbacks. Which OCR-B to use is still an open question.

## The design

- [docs/CONTRACT.md](https://github.com/knitli/marque-kit/blob/main/docs/CONTRACT.md): the finding shape the kit renders, and the host loop.
- [docs/DERIVATION.md](https://github.com/knitli/marque-kit/blob/main/docs/DERIVATION.md): how a finding gets its rung.
- [docs/COMPONENTS.md](https://github.com/knitli/marque-kit/blob/main/docs/COMPONENTS.md): every component with its states.

## License

AGPL-3.0-only, or a Knitli commercial license. See [LICENSE.md](https://github.com/knitli/marque-kit/blob/main/LICENSE.md).

The undo arrow in `src/icons.ts` is from IBM's Carbon icons, under Apache-2.0. Its license text is in `LICENSE-Apache-2.0.txt`.
