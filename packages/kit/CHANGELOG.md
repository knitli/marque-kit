# Changelog

## [0.4.0](https://github.com/knitli/marque-kit/compare/kit-v0.3.0...kit-v0.4.0) (2026-12-27)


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
* **kit:** let a person keep a banner line higher than its portions ([c7b6c74](https://github.com/knitli/marque-kit/commit/c7b6c74c744eef6103742fd17994577580e4de3d))
* **kit:** let a person keep a banner line higher than its portions ([#186](https://github.com/knitli/marque-kit/issues/186)) ([cbf3fbf](https://github.com/knitli/marque-kit/commit/cbf3fbf13e50469bd31c2528846b6a8969508545))
* **kit:** let a person say the reason is not their call ([d06eddc](https://github.com/knitli/marque-kit/commit/d06eddc41ba9d0ae1f73bcd98977efad2620059d))
* **kit:** name the list-separator transformation in the source receipt ([f8c3a17](https://github.com/knitli/marque-kit/commit/f8c3a17b36d67b5660c04cda52ade141401d7e58))
* **kit:** name the list-separator transformation in the source receipt ([#54](https://github.com/knitli/marque-kit/issues/54)) ([cdf098e](https://github.com/knitli/marque-kit/commit/cdf098efe7c0bf4e3cc1add0ced6ee3fbdd12d2a))
* **kit:** show the generated source list and read a repeated Declassify On row ([#91](https://github.com/knitli/marque-kit/issues/91)) ([9a70ee9](https://github.com/knitli/marque-kit/commit/9a70ee917c76509bbc28f1a98246c1e1fd3b07b7))
* **kit:** the answer may carry a session record; the receipt shows it and prints no root it was not given ([b906365](https://github.com/knitli/marque-kit/commit/b906365c8bc0dc95355b2440dfb6e40d40c8304c))
* **kit:** the answer may carry a session record; the receipt shows it and prints no root it was not given ([#55](https://github.com/knitli/marque-kit/issues/55)) ([b1384f0](https://github.com/knitli/marque-kit/commit/b1384f02192141991b23bf8194f8884b9d015add))
* **kit:** the finalize gate names the pieces a classified document lacks ([#101](https://github.com/knitli/marque-kit/issues/101)) ([e8c18c8](https://github.com/knitli/marque-kit/commit/e8c18c8a681bde2ae5692611773fc1852a7ca746))
* pick the reasons for classification from the engine's list ([41a84b1](https://github.com/knitli/marque-kit/commit/41a84b1821206e32ae8510d51b1ef01691539935))
* pick the reasons for classification from the engine's list ([#181](https://github.com/knitli/marque-kit/issues/181)) ([037fa82](https://github.com/knitli/marque-kit/commit/037fa829eb0332c3a420b1cb8bb34c7e0ca161fb))
* run the kit on Marque's browser build ([#130](https://github.com/knitli/marque-kit/issues/130)) ([45fb677](https://github.com/knitli/marque-kit/commit/45fb677746da7dfd82e1450d8509212a5c2f415d))
* show the warnings and notices a document needs ([#103](https://github.com/knitli/marque-kit/issues/103)) ([4629b63](https://github.com/knitli/marque-kit/commit/4629b63d402db91bb170f04bd4abe28feaf59e22))


### Bug Fixes

* **core,kit:** Remove stray comments ([076d49c](https://github.com/knitli/marque-kit/commit/076d49c4cc994cfb0cfbb3974aafab2f6fa15cfe))
* **fixtures:** memo paragraph 3 is an applied correction, not a question ([#53](https://github.com/knitli/marque-kit/issues/53)) ([ed1deb1](https://github.com/knitli/marque-kit/commit/ed1deb14583490fa2b2065366304395283d4fc29))
* follow the engine on missing portion marks and signed-off markings ([#138](https://github.com/knitli/marque-kit/issues/138)) ([968d363](https://github.com/knitli/marque-kit/commit/968d363eb16326fad37d8f04e6b8ec14761d66d0))
* follow the engine's verdict on missing marks and signed-off markings ([968d363](https://github.com/knitli/marque-kit/commit/968d363eb16326fad37d8f04e6b8ec14761d66d0))
* **kit:** the count of findings that need the person agrees in number ([148e29d](https://github.com/knitli/marque-kit/commit/148e29d443bffcb2f0027234569f43708c28d22c))
* **kit:** the receipt keeps a marking's written spaces ([df9b895](https://github.com/knitli/marque-kit/commit/df9b8959fa21f6ac89c77b44ad712c9ed517ec7f))
* **kit:** the receipt keeps a marking's written spaces ([#56](https://github.com/knitli/marque-kit/issues/56)) ([96bc2e5](https://github.com/knitli/marque-kit/commit/96bc2e507c5265bc346c762a2d30d1259cd45abb))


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
