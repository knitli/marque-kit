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

## Ordinary authority-block questions

A trusted `native_cab` provider may opt into the read-only ordinary question route with `ordinaryCab`. The host must independently supply `readOrdinaryCabGrant` for the exact document, revision, contribution, viewer, current evaluation basis and layout. The grant must authorize both the complete evaluator input and its raw result; it separately lists the fields that may be shown. The evaluator is the engine's ordinary CAB questions operation. The pane validates the native result against the host's current basis and shows only static labels for granted fields; it does not write, answer questions, or report document readiness.

`watchOrdinaryCabInvalidation` must revoke the view before a document, viewer, permission, provider, layout or formatting change, including reflow with unchanged text. Stale or missing grants, face readbacks, or layout bindings leave the view unavailable. The host must provide new readbacks after reflow. This route does not change the selected-audience artifact pairing. No live Word provider or host grant is supplied here; the included tests use a synthetic host and the separately built engine artifact.

For the optional read-only preview, `readOrdinaryCabPreviewGrant` independently authorizes the exact answer group, target-scoped examination, raw input and output, expected receipt and fingerprint, and visible fields. If that grant selects `sourceLinkGrantId`, the host must also provide `readOrdinaryCabSourceLinkGrant` for that viewer and target. It independently identifies the separate current source document, revision, contribution, byte scope, exact text, owner role and intrinsic-classification locator, face and layout, and authorizes the source bytes and raw output. The link includes the source-scoped examination and the target's use of that source. A receipt or fingerprint can confirm guesses about its inputs, so its recipients need access to those inputs too. A preview without a source-link selector keeps the target-only route.

The host must invalidate the ordinary view before the selected source, source owner, revision, grant, permission, text, face or layout changes, even if the new source has identical text. The pane rechecks both grants and the active document around prepare and apply, ignores delayed results after invalidation, and shows only permitted field-presence labels. It never displays the source text or applies the preview. An installation that cannot independently supply and invalidate these grants must not enable the linked preview.

An optional `ordinaryCab.confirm` operation compares an exact accepted preview group with independently observed current successor fields. It requires a separate `readOrdinaryCabConfirmationGrant` for the viewer, even when the host has write or preview permission. The grant independently binds the original and successor document, revision, contribution, owner, scope, text, face and layout; the exact accepted preview and value identities; the successor's field occurrences and value identities; and the correspondence between the two targets. The host must obtain those observations independently, including each observed value identity: equal-looking text or a returned provider result is not evidence of identity. A linked preview also needs the current `readOrdinaryCabSourceLinkGrant` and a separately located direct use in the successor.

The confirmation grant authorizes raw request and result access, the outcome for the whole accepted group, and separately which confirmed field labels may be shown. The host must independently qualify `expectedConfirmationReceipt` for the exact request it permits. It is `blake3:` followed by the lowercase BLAKE3 hash of the UTF-8 domain `marque.ordinary-cab-confirmation.receipt.v1` plus a NUL byte, followed by the request's UTF-8 byte length as an unsigned 64-bit little-endian integer, then the exact UTF-8 JSON request bytes. The receipt binds bytes, not authority or confidentiality, and can confirm guesses about its input; its recipients need access to those inputs. The trusted provider must actually execute the evaluator: the receipt does not authenticate the result. A host must preserve request serialization and not take its expected receipt from an untrusted result.

The pane constructs those bytes with JavaScript `JSON.stringify` on an object whose keys, in order, are `preview`, `accepted_value_identities`, `successor`, and `correspondence`. It parses each corresponding grant JSON part first. The `successor` keys, in order, are `member`, `source_examination`, `value_identities`, and, only when granted, `direct_use`. The host's independent calculation must use these same bytes, including JSON property order.

The host must invalidate before any accepted group, value observation, successor, revision, owner, text, face, layout, linked source, viewer, provider or permission changes, including reflow with unchanged text. The pane rechecks the grants and active document before and after the read and discards late or mismatched results. It displays only permitted confirmed field labels, reports a difference or unavailable comparison without claiming a match, and never writes to Word or verifies authority or readiness. This is a provider-neutral contract; the repository does not supply a live Word host that establishes these observations or invalidation guarantees.

## Trusted Word workspace integration

The Office route accepts an installation-injected `window.marqueOfficeWorkspace` with a `provider` and the actual Word host adapter. The provider opens a document-scoped session with an authoritative document/chain binding, state, current snapshot and basis. Before any append attempt, `stageAppend(request)` must durably capture that exact immutable intent; `append(request)` then atomically commits or returns its refusal, and retries use the same key. Staged intents are returned with session state for the pane's normal recovery path. The provider keeps committed writes recoverable through both Word acknowledgement and fresh evaluation, so a restart after a saved write acknowledgement resumes evaluation without applying the edit twice. The host adapter must revalidate the exact active document while applying a committed entry and return a typed acknowledgement. The pane checks the same document before and after each asynchronous boundary.

This repository contains the provider-neutral contract only. It has no authenticated workspace service or production Word adapter, so it cannot create a real session on its own. Do not use browser storage, document metadata, sidecars or a local file as a replacement workspace. `test/workspace.test.ts` uses an atomic filesystem-backed **LOCAL TEST** store across independent opens to exercise staged-intent recovery, append replay, concurrent appends, ordered write recovery, switched-document refusal and stale acknowledgements; it is not deployed storage and its fake host does not validate live Word behavior.

On every open, the provider includes the exact outstanding staged and refused requests in `session.state.pendingAppends` for the bound document and chain. The pane resumes those requests with their original keys.

The provider and Word host must be installed by the trusted host integration before the task pane starts. Without them, the pane uses Marque's browser build as described above, or the read-only sample when there is none. The Word manifest still targets localhost until a hosting destination is selected.

### Ordinary authority-block placement

A trusted installation can open an `OfficeNativeCabPlacementSession` (`kind: 'native_cab_placement'`) for an ordinary Word document without supplying a CAB policy evaluation. Its read-only `inspectCabPlacement(text, requestJson)` calls the engine's `inspect_cab_placement` native or WASM entry point. The session and the host must be bound to the active document; a provider session alone does not grant placement access.

The host's `readNativeCabPlacementScope` independently supplies the current document, revision, contribution, exclusively owned target byte scope, designated owner face, layout revision and source text. The source text is exactly Word body paragraphs joined by `\n`; offsets are half-open UTF-8 bytes into those exact bytes. The pane discovers retained candidate, label and value spans from the engine and binds a field only when its entire candidate lies inside that exclusive grant. Shared or uncertain ownership remains unavailable. Face pages are physical, 1-based Word page indexes, not printed page numbers. Sibling documents and attachments need their own explicit owner and scope; candidate proximity and matching text do not choose one.

The pane maps the entire label-through-value range back to Word and gives the engine the pages Word observes. It reads the independent scope again around the Word read and engine comparison. The host's `watchNativeCabInvalidation` must revoke the view before any document, revision, authorization, provider, pagination or formatting change can be displayed, including reflow with unchanged text. An integration that cannot guarantee this must not expose the capability. Placement is a read-only observation, not a policy verdict, a write confirmation, or document readiness.

Word's page API requires `WordApiDesktop 1.2`; unsupported hosts and unresolved, stale or incomplete evidence stay unavailable. The Word reader bounds source text to 1 MiB, bindings to 256, paragraphs to 16,384, matches to 256 per anchor and pages to 512 per field. The native inspector separately bounds its source and request to 256 KiB each. Empty-value fields and Word ranges it cannot map exactly are unknown. These bounds and the requirement to observe the complete page range avoid turning partial evidence into placement confirmation.

On macOS, after building the Node-targeted engine WASM package, run the saved-file Word probe with `node --conditions=source apps/office-addin/test/cab-word-readback/run.mjs /absolute/path/to/marque_wasm.js`; see [the probe](test/cab-word-readback/run.mjs). It uses an isolated fictional document and Apple Events. It does not qualify Office.js event delivery or an installed trusted host provider.

### Selected audience

A trusted installation may open a `native_selected_audience` session for an active Word document and viewer. Its `evaluateSelectedAudience(requestJson)` must call the paired engine's `evaluate_selected_audience` operation, built with `absence-detection`. The separate host callback `readNativeSelectedAudienceScope(documentId, viewerId)` supplies a current grant, permission and selection revisions, individually authorized source snapshots, exact UTF-8 byte selections, and explicit disclosure flags for each result axis and coverage. Each snapshot has its own source, revision and contribution identity; a second document requires its own independently current authorization. The host must authorize this pane to read every supplied source and the entire engine response. Because the engine operation returns every axis, all disclosure flags must be true before it is called. The pane does not infer selections or permissions from text.

The host's `watchNativeSelectedAudienceInvalidation` must revoke the view before any source, revision, selection, viewer, permission, grant or provider change can be displayed. The pane reads the independent scope and checks the active document before and after evaluation, clears results on invalidation, and discards late replies. Missing capabilities, any denied result field, stale grants, malformed or oversized requests and invalid responses leave the view unavailable. A restricted viewer needs a separately sanitized provider response, rather than hiding fields after the full response enters the pane. The selected-query, source-evidence and document-scan coverage are separate; a selected query can be complete when whole-source evidence is partial. These results do not grant release authority or establish readiness.

The reader accepts only recipient identifiers in the paired engine's generated register, bounds the response and lists, and withholds the view for unknown identifiers. This checks the wire vocabulary; it does not decide audience policy or authenticate a response. The trusted provider remains responsible for returning the actual engine response.

The session and independently read scope must each provide `engineArtifactSha256` and `recipientVocabularySha256`. Both must match the generated kit constants before and after evaluation. The installation must derive the artifact hash from the actual deployed engine bytes and the vocabulary hash from that same build's target-side `values.rs`, including any configured `country_extensions.toml`. The vocabulary hash is SHA-256 over the sorted register identifiers, each followed by LF. Hashes are lowercase hex. A host must invalidate an open view before the engine or its pairing changes. These attestations rely on the trusted installation; they are not proof against a provider that lies about its own binary.

Build the engine first, then generate the paired reader using the target-side `marque-ism-*/out/values.rs` actually listed in that build's dependency file, the exact engine artifact to deploy (for a Node WASM package, `marque_wasm_bg.wasm`), and the full engine commit:

```sh
python3 fixtures/extract-selected-audience-vocabulary.py /path/to/values.rs /path/to/marque_wasm_bg.wasm ENGINE_COMMIT
python3 fixtures/extract-selected-audience-vocabulary.py /path/to/values.rs /path/to/marque_wasm_bg.wasm ENGINE_COMMIT --check
```

The generated module records the engine commit, generated-file hash, register hash and artifact hash. Packaging must run the check on the actual artifact and preserve the pairing metadata with it. A differently configured or rebuilt engine requires a newly generated and reviewed kit pair; missing or mismatched hashes leave this view unavailable. The checked-in pair is the integrated engine build recorded in the generated module. No host provider or live Word installation is included here.

This is a provider-neutral interface, not a live Word or workspace integration. The repository does not install a provider, authenticate a viewer, obtain cross-document access, or establish that an Office host delivers invalidation events. An installation that cannot guarantee the stated binding and invalidation must not expose this session.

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
- A trusted authenticated Word workspace provider and live Word adapter, including their identity, retention, deletion and concurrency guarantees.

## Read-only source marking

A separate trusted installation may provide `window.marqueOfficeSourceMarking` before the pane starts. Its session binds the active Word document, chain, source and revision, contribution, scope, and viewer to a permission-filtered native source view. The installation must supply the current binding independently, revoke it on any document, revision, selection, viewer or permission change before further results are shown, and read only that current source. The pane checks the active document and all binding fields around asynchronous reads, revokes old views on invalidation and ignores late replies. It displays only the disclosed marking; this capability does not authorize a document edit or establish CAB readiness.

This repository does not install that provider or authenticate a Word document or viewer. Without the separately supplied capability, no source marking is shown. The browser controls under `test/source-marking-browser/` use synthetic doubles and do not qualify a live Word or provider installation.

After the workspace build, run `node apps/office-addin/test/source-marking-browser/run.mjs` from the workspace root to check the built pane in headless Chrome. Set `CHROME_BIN` if Chrome is installed elsewhere. The runner starts its own local server and test-only Office capability; it needs loopback ports 46881 and 46882.
