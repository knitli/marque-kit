<!--
SPDX-FileCopyrightText: 2026 Knitli Inc.
SPDX-License-Identifier: AGPL-3.0-only
-->

# Ordinary source projection fixtures

The following two fixtures are `document` values emitted by the compiled WASM package from Marque source commit `1edd1ff2951841227555d723402d37c62e03baee` (`/private/tmp/marque-113-wasm-node/marque_wasm.js`). Inputs are fictional synthetic marking text. `rust-ordinary-restricted-owner-unresolved.fixture` exercises a foreign Restricted candidate with an unresolved owner and C22 implied-USA audience evidence. The public projection contains only typed evidence and byte spans; it contains neither raw `GBR` nor `XYZK` source bytes. `rust-ordinary-partial-foreign-projection.fixture` comes from a 1,501-candidate input whose bounded projection stopped at the work limit; it records zero candidate rows emitted and a `projection_cutoff` for `work`. These are Rust-produced projections, not hand-authored expectations.

`rust-ordinary-audience-variants.fixture` is the exact document record from the Node WASM build of Marque commit `38e3ef83f1955f25430c05dbfb5eaee2b5ec2de2`, using `(S)\n(S//REL TO USA, GBR, FVEY//DISPLAY ONLY CAN)\n(S//REL TO USA, XYZ)\n` as fictional input. Its SHA-256 is `e210185d2f7589b4672f920489ee25f32adacd1789e4793d181a4552394dc1d3`. The matched CLI `check --format json -` emitted identical audience evidence. The example preserves the distinction between an examined-empty foreign receive set, an unknown member, individual countries, and a group; their claim support and occurrence bindings remain separate.
