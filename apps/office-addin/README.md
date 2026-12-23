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
- **Writes** only what the person agreed to: a correction they applied, a marking they typed, a banner line, an authority block. `(S//REL TO USA FVEY)` becomes `(S//REL TO USA, FVEY)` in place, with its formatting. A banner line goes in the header and the footer. An authority block goes at the start of the text, because Word doesn't say where the first page ends.
- **Never writes over newer text.** The document is read again just before each write. If it changed, nothing is written and the card is offered again. After each write it is read once more, to see that it says what it should.
- **Checks again** when the person stops typing, and when they press **Check again**. **Check before sending** looks once more and shows what still stands in the way.
- **Jump.** A row selects its marking in Word.
- **Cursor-follow** (MD-0008). The cursor landing in a paragraph with a finding opens that finding's card.

The person's answers and the history last as long as the pane is open. Nothing is stored in the document.

Not read: text boxes, footnotes, comments, and a separate header or footer for the first page or the even pages. The pane says so when a document has separate headers. It also says so when a document has tracked changes, because Word may give deleted words along with the new ones.

`src/document.ts` turns the document into the text Marque reads, and Marque's edits into changes to paragraphs. `src/word-host.ts` does the reading and writing. `src/live.ts` puts the pane on them. `test/live.test.ts` drives all but the last against `test/fake-word.ts`, a stand-in that says nothing about how Word itself behaves.

Without the browser build, the pane shows the fictional memo's findings, read-only, and never writes to the open document.

### Try by hand in Word

No test here runs Word. After a change to `word-host.ts`, check these in the desktop app:

1. Open the pane on an empty document. **Open the sample memo** opens the memo in a new document and leaves the first one alone.
2. In the memo, press the button that applies every correction. The four markings change and keep their font.
3. Apply the banner. It appears in the header and the footer, centered. Take it back from History. Both are empty again.
4. Type a paragraph above a marking, then apply that marking's correction. The right marking changes.
5. Click a row, and the marking is selected. Click in paragraph 5, and its card opens.
6. In a document with two sections whose headers are linked, apply a missing banner. The line appears once in each header, not twice. Then make the second section unclassified, so the two need different lines: nothing is written, and the pane says the sections share a header.
7. Turn on Track Changes and apply a correction. The pane says there are tracked changes.
8. Turn on "Different first page". The pane says the first page's header isn't checked once that header has text in it.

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
