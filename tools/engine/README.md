<!--
SPDX-FileCopyrightText: 2026 Knitli Inc.

SPDX-License-Identifier: AGPL-3.0-only
-->

# Marque's browser build, for the demo and the Word pane

The kit shows what Marque's engine says. The engine is a separate Knitli project under its own license, so its build is never committed here. Two pages load it:

- `demo/live.html`, a plain-text document you can type in. Run `pnpm demo` and open `/demo/live.html`.
- the Word pane in `apps/office-addin`.

Build it in the engine's repo with `crates/wasm/build.sh <folder>`. It must be from 28 December 2026 or later, which knows `decisions`. The same day's build knows how to fill a blank `Classified By:` line; an older one leaves it to the person. One from 24 December or later knows `ask` and works until a correction is written or refused; an older one refuses every request. Then do one of these:

- put `marque_wasm.js` and `marque_wasm_bg.wasm` in `engine/` at the root of this repo (git ignores it), or
- set `MARQUE_ENGINE` to the folder that has them.

`vite.ts` serves the two files at `/engine/`, and copies them into a build's output. `worker.ts` runs the engine in a worker, so a long document never holds up the page. `open.ts` starts that worker, and starts another if it stops. With no engine, the pages still open and say that Marque isn't running. `open.ts` decides that from a `HEAD` request for `/engine/marque_wasm.js`: the engine is there only when the reply is OK and its `Content-Type` is JavaScript. A server that answers every address with its own page would otherwise pass for an engine. `worker.ts` listens for calls before the build has loaded, so a call made meanwhile waits instead of being lost. Its dynamic `import()` carries a `/* @vite-ignore */` comment that Vite reads: it tells Vite to leave the import of the engine, which is never in this repo, to the browser. Without it Vite warns that it cannot analyze the import.

The highest classification a system may hold is set when the engine is built, not here: `MARQUE_SYSTEM_MAXIMUM=SECRET` builds one that flags anything above SECRET.
