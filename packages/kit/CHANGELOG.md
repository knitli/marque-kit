# Changelog

## [0.4.0](https://github.com/knitli/marque-kit/compare/kit-v0.3.0...kit-v0.4.0) (2026-12-26)


### ⚠ BREAKING CHANGES

* **core:** Mask.kind is only 'unidentified'. NATIVE_MASK, the .mq-conceal class and the masked field of a correction are removed, and a reply that has masked is refused.
* `native-cab`, `native-results`, `parseNativeJson`, `parseNativeSemanticResultsJson`, `parseNativeSourceMarkingJson`, `parseNativeBasisJson`, `installSourceMarkingSession` and `renderSourceMarkingView` are gone, with the `nativeCabRequest` and `nativeSemanticResultsRequest` host options.

### Features

* **core:** read a finding that points at another part of the document ([#113](https://github.com/knitli/marque-kit/issues/113)) ([572e15a](https://github.com/knitli/marque-kit/commit/572e15a1e59856fec65e9191cd0840357ba96efa))
* **core:** read a generated portion proposal and its basis from the engine ([#60](https://github.com/knitli/marque-kit/issues/60)) ([8370edd](https://github.com/knitli/marque-kit/commit/8370eddfd23712c0bf0d81ada2109a00196c09f4))
* **core:** read a Sentry verdict and the markings that leave something out ([#120](https://github.com/knitli/marque-kit/issues/120)) ([9975a0c](https://github.com/knitli/marque-kit/commit/9975a0c73dcf251d1380ad2bf01bf8d122988a51))
* **core:** read every answer on a native source row ([#94](https://github.com/knitli/marque-kit/issues/94)) ([881221d](https://github.com/knitli/marque-kit/commit/881221d0e45ac8adabf0cdeec4e641a1286b45a6))
* **core:** show a foreign owner the document names ([#167](https://github.com/knitli/marque-kit/issues/167)) ([765eaef](https://github.com/knitli/marque-kit/commit/765eaefe531112fb8222344b0327ebaa62710e45))
* **core:** show an unidentified part of a source marking with its letters ([#73](https://github.com/knitli/marque-kit/issues/73)) ([5709719](https://github.com/knitli/marque-kit/commit/570971964940574844cc8370ce50fd11c6ea6ee3))
* **core:** show the notices the engine now finds, with or without a printed text ([#163](https://github.com/knitli/marque-kit/issues/163)) ([9cb2341](https://github.com/knitli/marque-kit/commit/9cb2341423c980c7d5b97f4ac07f359135dca0c5))
* **kit:** show the generated source list and read a repeated Declassify On row ([#91](https://github.com/knitli/marque-kit/issues/91)) ([9a70ee9](https://github.com/knitli/marque-kit/commit/9a70ee917c76509bbc28f1a98246c1e1fd3b07b7))
* **kit:** the finalize gate names the pieces a classified document lacks ([#101](https://github.com/knitli/marque-kit/issues/101)) ([e8c18c8](https://github.com/knitli/marque-kit/commit/e8c18c8a681bde2ae5692611773fc1852a7ca746))
* run the kit on Marque's browser build ([#130](https://github.com/knitli/marque-kit/issues/130)) ([45fb677](https://github.com/knitli/marque-kit/commit/45fb677746da7dfd82e1450d8509212a5c2f415d))
* show the warnings and notices a document needs ([#103](https://github.com/knitli/marque-kit/issues/103)) ([4629b63](https://github.com/knitli/marque-kit/commit/4629b63d402db91bb170f04bd4abe28feaf59e22))


### Bug Fixes

* **fixtures:** memo paragraph 3 is an applied correction, not a question ([#53](https://github.com/knitli/marque-kit/issues/53)) ([ed1deb1](https://github.com/knitli/marque-kit/commit/ed1deb14583490fa2b2065366304395283d4fc29))
* follow the engine on missing portion marks and signed-off markings ([#138](https://github.com/knitli/marque-kit/issues/138)) ([968d363](https://github.com/knitli/marque-kit/commit/968d363eb16326fad37d8f04e6b8ec14761d66d0))
* follow the engine's verdict on missing marks and signed-off markings ([968d363](https://github.com/knitli/marque-kit/commit/968d363eb16326fad37d8f04e6b8ec14761d66d0))


### Code Refactoring

* remove the readers no host uses ([#137](https://github.com/knitli/marque-kit/issues/137)) ([bf0b069](https://github.com/knitli/marque-kit/commit/bf0b069c6d621767a89d8355b6f37eb8d4aea08d))

## [0.3.0](https://github.com/knitli/marque-kit/compare/kit-v0.2.1...kit-v0.3.0) (2026-11-23)


### ⚠ BREAKING CHANGES

* require Node 24 or later; re-baseline docs and restore the decision registry ([#51](https://github.com/knitli/marque-kit/issues/51))

### Features

* require Node 24 or later; re-baseline docs and restore the decision registry ([#51](https://github.com/knitli/marque-kit/issues/51)) ([e78029b](https://github.com/knitli/marque-kit/commit/e78029bc8a8c5edaa15d7348655da661fc962522))

## [0.2.1](https://github.com/knitli/marque-kit/compare/kit-v0.2.0...kit-v0.2.1) (2026-11-23)


### Bug Fixes

* publish adapter dist/ and version each package with release-please ([#48](https://github.com/knitli/marque-kit/issues/48)) ([bb2dff1](https://github.com/knitli/marque-kit/commit/bb2dff105044ac2e6f609c1f43db043aaec1567d))
