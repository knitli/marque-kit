<!--
SPDX-FileCopyrightText: 2026 Knitli Inc.

SPDX-License-Identifier: AGPL-3.0-only
-->

# Office add-in

The add-in a Word or Outlook user installs. It is an app, not a library: it ships the manifest and the task pane, and glues three things together in the user's own Office:

- **Office.js** reads the document or the message (text, selection, headers, the Purview label) and writes what the person decided. The host applies; the kit never does.
- **Marque's engine** runs in the pane and lints the text there. Spans are UTF-8 byte offsets into that text; mapping them to Word ranges is this app's job.
- **The kit** (`@knitli/marque-kit` in the pane, `@knitli/marque-kit-word` and `@knitli/marque-kit-outlook` in the document, `@knitli/marque-kit-core` in Outlook's send handler) shows the findings and records what the person did.

## What works

With Marque's browser build beside it (see [tools/engine](../../tools/engine/README.md)), the pane checks the document that is open. Everything runs inside the pane; no text leaves Word.

- **Reads** each section as one page: its main header, its body, its main footer. Word repeats a header on every page, so one banner line in the header is a banner line on each of them. When sections share a header, a change to it is written once, and only if it is right for every one of them.
- **Corrects as the person types.** A marking Marque is sure of is corrected by itself once it is closed: `(S//REL TO USA GBR)` becomes `(S//REL TO USA, GBR)`. Nothing is corrected while a marking is half typed, while the cursor is in a header, a footer or anywhere else Marque can't follow it, or while Track Changes is on. A new banner line, a lower banner and an authority block wait for the person.
- **Underlines the marking, with Word's own pop-up.** See [At the marking](#at-the-marking).
- **Writes** nothing else without the person: a correction they applied, a marking they typed, a banner line, an authority block. `(S//REL TO USA FVEY)` becomes `(S//REL TO USA, FVEY)` in place, with its formatting. A banner line goes in the header and the footer. An authority block goes at the start of the text, because Word doesn't say where the first page ends.
- **Never writes over newer text.** The document is read again just before each write. If it changed, nothing is written and the card is offered again. After each write it is read once more, to see that it says what it should.
- **Checks again** when the person stops typing, and when they press **Check again**. **Check before sending** looks once more and shows what still stands in the way.
- **Jump.** A row selects its marking in Word.
- **Cursor-follow** (MD-0008). The cursor landing in a paragraph with a finding opens that finding's card.

### At the marking

Word lets an add-in underline part of a paragraph and show a pop-up there with up to three choices. The pop-up needs WordApi 1.8, which needs Microsoft 365. An older Word gets the corrections and the pane, without underlines. That includes WordApi 1.7, which has underlines and no pop-up: there, only the color would say what an underline means.

| Underline | It means | The pop-up offers |
|---|---|---|
| Berry | Marque needs you, or a portion mark is missing | The readings to pick from, if there are any |
| Blue | You can change this, or this may be a marking | The other readings |
| Green | Marque changed this | What it said before, which puts it back, and any other reading |
| Lavender | Still being typed, not final | Nothing to pick. It says the marking isn't final yet |

Word has five colors, and no gold and no neutral one. So berry stands in for gold. Green means changed, as it does everywhere in the kit (MD-0030). The pop-up's title says the same thing in words. Dismissing a pop-up decides nothing: the finding stays in the pane, and the underline comes back when the paragraph changes.

Most answers that have to be typed can be typed in the text itself: a marking, a portion mark, a missing country. These still need the pane:

- The reason in full, the citation and its manual page, what each part means, and the help search. A pop-up's words are fixed in `manifest.xml`, so they can't name the marking or the rule.
- The fourth choice and any after it.
- "Keep as written" and "Ask me at finalize".
- A banner line or an authority block that isn't there yet.
- The last look before the document goes out.
- Anything about a finished marking that has no underline.

This extends MD-0008, which says that in Office the pane follows the cursor. It is a choice made while building, not a new ruling, and it is easy to change: the colors are `LOOKS` in `src/word-surface.ts`.

The person's answers, the history and which corrections they refused last as long as the pane is open. Until then, a correction someone undid is not among the ones the button applies at once. Nothing is stored in the document, so a pane opened again starts fresh.

Not read: text boxes, footnotes, comments, and a separate header or footer for the first page or the even pages. The pane says so when a document has separate headers. It also says so when a document has tracked changes, because Word may give deleted words along with the new ones.

`src/document.ts` turns the document into the text Marque reads, and Marque's edits into changes to paragraphs. `src/word-host.ts` does the reading and writing. `src/word-surface.ts` is Word as a surface for the kit's `mountLive()`: it reads, writes, follows the cursor and draws the underlines. `src/live.ts` puts the pane on it. `test/live.test.ts` and `test/dom/word-live.test.ts` drive them against `test/fake-word.ts`, a stand-in that says nothing about how Word itself behaves.

Without the browser build, the pane shows the fictional memo's findings, read-only, and never writes to the open document.

### What Word does that the code works around

Each of these broke, or would break, a read or a write. Keep them when you change `document.ts`, `word-host.ts`, `locate.ts` or `taskpane.ts`.

- Word can't make a range from an offset. It finds text by search, so a span goes to Word as its paragraph, the text it covers, and which occurrence of that text in the paragraph it is (`locate.ts`). Offsets are UTF-8 bytes into the paragraphs joined by `\n`; a span across a `\n`, or through the middle of a character, is not a place.
- Word's search takes at most 255 characters. A longer marking selects its whole paragraph instead.
- In Word's search, `^` starts a special code, so a literal `^` is written `^^`. Without that, a marking with `^` in it is never found.
- Word keeps a found range correct while the text around it moves. So every place is found before anything is written; finding a place after an earlier write in the same paragraph gets it wrong.
- Word won't delete a header's or footer's only paragraph. It empties it instead.
- A new section's header and footer are the ones before it until the person unlinks them, and Word reports them as equal. Such a header is read and written once, for every section that shares it.
- Word gives a page break inside a section as a break character. The pane reads one section as one page, so that break reads as a space. Empty paragraphs in a header or footer are left out of the text Marque reads.
- Word drops the empty paragraphs it is given when text is inserted, such as the memo's blank lines. The sample memo and the open document are matched on their non-empty paragraphs.
- Word can't compare ranges in different parts of the document, so cursor-follow works in the body only. A cursor in a header or footer opens no card.
- Word says the selection moved on every keystroke. The pane waits for a pause before it looks, and corrects nothing until it has. The same goes for the moment the pane opens, before it knows where the cursor is. It speaks a status line again only when it changes, so a screen reader isn't told the same thing after every check.
- `manifest.xml` asks for WordApi 1.3: cursor-follow and jump use `Range.compareLocationWith` and `getRange('Start')`. Office.js loads from Microsoft's CDN, as every add-in loads it; it isn't bundled.
- Office loads a task pane over HTTPS only, and only from the origin `manifest.xml` names (`https://localhost:3000` in development).

Shortcuts that hold today, each with what replaces it:

- Cursor-follow compares the selection with every body paragraph on each selection change. That is fine for the memo and slow for a long document. The Word adapter's content controls (`packages/word`) will say which finding the cursor is in.
- In the sample mode, `write.ts` stands in for the engine's re-lint. It can't write a prose answer, a portion marking above the banner, a typed marking with controls (NOFORN, FGI, REL TO would move the banner), or the authority block, so those questions stay open. A missing portion mark goes after the memo's `4. ` numbering, and the banner follows only the memo's one NOFORN or REL TO choice. All of this goes when the engine lints the document.

### Try by hand in Word

No test here runs Word. After a change to `word-host.ts`, check these in the desktop app:

1. Open the pane on an empty document. **Open the sample memo** opens the memo in a new document and leaves the first one alone.
2. In the memo, press the button that applies every correction. The four markings change and keep their font.
3. Apply the banner. It appears in the header and the footer, centered. Take it back from History. Both are empty again.
4. Type a paragraph above a marking, then apply that marking's correction. The right marking changes.
5. Click a row, and the marking is selected. Click in paragraph 5, and its card opens.
6. In a document with two sections whose headers are linked, apply a missing banner. The line appears once in each header, not twice. Then make the second section unclassified, so the two need different lines: nothing is written, and the pane says the sections share a header.
7. Turn on Track Changes and apply a correction. The pane says there are tracked changes.
8. Turn Track Changes off. Type `(S//NF/REL TO USA, GBR) Test.` in a new paragraph, slowly. The marking gets a lavender underline while it is open, and its pop-up says it isn't final yet. After the `)` it becomes `(S//NF)`, the underline turns green, and the cursor stays where you were typing.
9. Point at that marking. Word's pop-up says Marque changed it. Pick `(S//NF/REL TO USA, GBR)`: the text goes back once, not twice, and stays back. Microsoft's documents don't say whether Word writes the picked text itself. The code writes it, and checks the document again first in case Word already has.
10. Type `(S//REL TO USA, ) Test.` and move away. The underline is berry. See whether the pop-up opens when it has no choices to offer.
11. Close the pane, then save and open the document again. No underline is left.
12. Turn on "Different first page". The pane says the first page's header isn't checked once that header has text in it.

## Run it in Word

1. Trust a localhost certificate, once. This adds a certificate to your keychain, so it's yours to run:
   `npx office-addin-dev-certs install`
2. Put the browser build in `engine/` at the root of the repo, or name its folder in `MARQUE_ENGINE`. Then `pnpm dev` in this directory serves the pane at https://localhost:3000.
3. Sideload `manifest.xml`. On a Mac, copy it into `~/Library/Containers/com.microsoft.Word/Data/Documents/wef/` (make the folder if it isn't there) and restart Word. On Windows or Word on the web, upload it from Home → Add-ins → My Add-ins → Upload My Add-in.
4. In Word: Home → **Markings**.

In dev, the pane's errors, and a note when the document isn't the memo, go to `apps/office-addin/.dev.log` (git-ignored): inside Word there's no console to read them from.

`pnpm build` writes `dist/` for hosting; the manifest's URLs point at localhost until there is somewhere to host it.

Known limitations / Help wanted:

- Whether classic Outlook's send runtime runs WebAssembly. If not, the gate works from the pane's last lint.
- The hosting page's Content Security Policy must allow WebAssembly to compile (`'wasm-unsafe-eval'`).
