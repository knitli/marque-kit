# Changelog

## [0.4.0](https://github.com/knitli/marque-kit/compare/core-v0.3.0...core-v0.4.0) (2026-12-19)


### ⚠ BREAKING CHANGES

* **core:** drop the originator-approval caution from native proposals ([#80](https://github.com/knitli/marque-kit/issues/80))
* **core:** carry the originator-approval caution on native proposals ([#78](https://github.com/knitli/marque-kit/issues/78))
* **core:** read the engine's renamed release default rules ([#77](https://github.com/knitli/marque-kit/issues/77))

### Features

* **core:** a proposal finding is named by the engine's issued subject ([#67](https://github.com/knitli/marque-kit/issues/67)) ([3ec69ed](https://github.com/knitli/marque-kit/commit/3ec69edc4d1fa0d18cd8c3ddbcd5190c09b84dcc))
* **core:** carry the originator-approval caution on native proposals ([#78](https://github.com/knitli/marque-kit/issues/78)) ([835fb82](https://github.com/knitli/marque-kit/commit/835fb825cd6f35904f5aa5264db7144f9f4a367b))
* **core:** decode a native proposal's ISM attributes ([#81](https://github.com/knitli/marque-kit/issues/81)) ([553dece](https://github.com/knitli/marque-kit/commit/553decee54fb66a87608f44c84a5a4f0dc4cd0a3))
* **core:** decode every form of a native proposal ([#79](https://github.com/knitli/marque-kit/issues/79)) ([409e2fd](https://github.com/knitli/marque-kit/commit/409e2fd1ef48a9b1f57ca90c2e33f83e1873176f))
* **core:** decode the engine's chosen_over outcomes ([#62](https://github.com/knitli/marque-kit/issues/62)) ([8238393](https://github.com/knitli/marque-kit/commit/8238393403edf9d8083da18917c890219a0d680b))
* **core:** drop the originator-approval caution from native proposals ([#80](https://github.com/knitli/marque-kit/issues/80)) ([3ba9a81](https://github.com/knitli/marque-kit/commit/3ba9a81e91af6807c8a31e7461cac6055f5303d6))
* **core:** hold a banner's reasons to its portions' own decisions ([#75](https://github.com/knitli/marque-kit/issues/75)) ([d9c10f0](https://github.com/knitli/marque-kit/commit/d9c10f07beaf8c9baec51422844134eac36ed2c4))
* **core:** read a generated portion proposal and its basis from the engine ([#60](https://github.com/knitli/marque-kit/issues/60)) ([8370edd](https://github.com/knitli/marque-kit/commit/8370eddfd23712c0bf0d81ada2109a00196c09f4))
* **core:** read a proposal support taken from the page banner list ([#65](https://github.com/knitli/marque-kit/issues/65)) ([e1eb122](https://github.com/knitli/marque-kit/commit/e1eb1229dcd1db92eaba0c218cb257bf143fc9fa))
* **core:** read a superseded-control decision ([#84](https://github.com/knitli/marque-kit/issues/84)) ([c187021](https://github.com/knitli/marque-kit/commit/c1870218bb97acfb8524b25c08da9a2a1c83c126))
* **core:** read a superseded-control decision on portion and banner views ([c187021](https://github.com/knitli/marque-kit/commit/c1870218bb97acfb8524b25c08da9a2a1c83c126))
* **core:** read the banner line a page or document rolls up to ([#64](https://github.com/knitli/marque-kit/issues/64)) ([41cb556](https://github.com/knitli/marque-kit/commit/41cb5562724d10751c0b6824d4098e0da25970a1))
* **core:** read the banner line a page or document rolls up to (knitli.native-page-banner.v1) ([41cb556](https://github.com/knitli/marque-kit/commit/41cb5562724d10751c0b6824d4098e0da25970a1))
* **core:** read the engine's renamed release default rules ([#77](https://github.com/knitli/marque-kit/issues/77)) ([2aa4b93](https://github.com/knitli/marque-kit/commit/2aa4b9335f9e7d40bfd45a565d8666392c134207))
* **core:** read the layers the engine writes for a proposed marking and banner line ([#76](https://github.com/knitli/marque-kit/issues/76)) ([148a584](https://github.com/knitli/marque-kit/commit/148a5846519a0139ccdd3f606ed347cc341c0a8e))
* **core:** read why a page banner differs from what a portion wrote ([#69](https://github.com/knitli/marque-kit/issues/69)) ([c5c442c](https://github.com/knitli/marque-kit/commit/c5c442ce3e493f76f05857404191d2c78d5cd41e))
* **core:** show an unidentified part of a source marking with its letters ([#73](https://github.com/knitli/marque-kit/issues/73)) ([5709719](https://github.com/knitli/marque-kit/commit/570971964940574844cc8370ce50fd11c6ea6ee3))
* **core:** viewing settings never grant or revoke readiness ([#72](https://github.com/knitli/marque-kit/issues/72)) ([07f6d8d](https://github.com/knitli/marque-kit/commit/07f6d8dec9b269679a55633bb72efc0d24783316))


### Bug Fixes

* **core:** accept a banner reason that sets nothing aside ([#70](https://github.com/knitli/marque-kit/issues/70)) ([73a6507](https://github.com/knitli/marque-kit/commit/73a65071439924324a431d001955280d16ee3c44))
* **core:** keep spaced banner words and spelled AEA titles whole in the fallback split ([#82](https://github.com/knitli/marque-kit/issues/82)) ([aab5d74](https://github.com/knitli/marque-kit/commit/aab5d74f4b050c8dfa4e2b18be4c93c94ee9036c))
* **core:** refuse banner decisions that disagree with each other or the banner ([#74](https://github.com/knitli/marque-kit/issues/74)) ([a0b7c3c](https://github.com/knitli/marque-kit/commit/a0b7c3c5a31850a34081e4ec426580dc938afc88))

## [0.3.0](https://github.com/knitli/marque-kit/compare/core-v0.2.0...core-v0.3.0) (2026-11-23)


### ⚠ BREAKING CHANGES

* require Node 24 or later; re-baseline docs and restore the decision registry ([#51](https://github.com/knitli/marque-kit/issues/51))

### Features

* require Node 24 or later; re-baseline docs and restore the decision registry ([#51](https://github.com/knitli/marque-kit/issues/51)) ([e78029b](https://github.com/knitli/marque-kit/commit/e78029bc8a8c5edaa15d7348655da661fc962522))
