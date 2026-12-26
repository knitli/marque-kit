# Changelog

## [0.4.0](https://github.com/knitli/marque-kit/compare/core-v0.3.0...core-v0.4.0) (2026-12-26)


### ⚠ BREAKING CHANGES

* **core:** Mask.kind is only 'unidentified'. NATIVE_MASK, the .mq-conceal class and the masked field of a correction are removed, and a reply that has masked is refused.
* `native-cab`, `native-results`, `parseNativeJson`, `parseNativeSemanticResultsJson`, `parseNativeSourceMarkingJson`, `parseNativeBasisJson`, `installSourceMarkingSession` and `renderSourceMarkingView` are gone, with the `nativeCabRequest` and `nativeSemanticResultsRequest` host options.
* **core:** drop the originator-approval caution from native proposals ([#80](https://github.com/knitli/marque-kit/issues/80))
* **core:** carry the originator-approval caution on native proposals ([#78](https://github.com/knitli/marque-kit/issues/78))
* **core:** read the engine's renamed release default rules ([#77](https://github.com/knitli/marque-kit/issues/77))

### Features

* ask which marking a damaged one was meant to be ([#135](https://github.com/knitli/marque-kit/issues/135)) ([3116f29](https://github.com/knitli/marque-kit/commit/3116f294a9fad39529e324b1f3fb8c8c52b186dd))
* check the open Word document with Marque's browser build ([#134](https://github.com/knitli/marque-kit/issues/134)) ([4e10e2c](https://github.com/knitli/marque-kit/commit/4e10e2cc18b6a5b033f0c5ebab75bdf434447bff))
* **core:** a proposal finding is named by the engine's issued subject ([#67](https://github.com/knitli/marque-kit/issues/67)) ([3ec69ed](https://github.com/knitli/marque-kit/commit/3ec69edc4d1fa0d18cd8c3ddbcd5190c09b84dcc))
* **core:** accept a production date that was not found so far ([#158](https://github.com/knitli/marque-kit/issues/158)) ([17759c9](https://github.com/knitli/marque-kit/commit/17759c9803e538733fd259f7aea68c8cbc69b5a3))
* **core:** ask the person to type a correction that hides a foreign owner ([#150](https://github.com/knitli/marque-kit/issues/150)) ([cf2966b](https://github.com/knitli/marque-kit/commit/cf2966b9a58df334f8be334fe74a66b071c8ddf7))
* **core:** carry the originator-approval caution on native proposals ([#78](https://github.com/knitli/marque-kit/issues/78)) ([835fb82](https://github.com/knitli/marque-kit/commit/835fb825cd6f35904f5aa5264db7144f9f4a367b))
* **core:** decode a native proposal's ISM attributes ([#81](https://github.com/knitli/marque-kit/issues/81)) ([553dece](https://github.com/knitli/marque-kit/commit/553decee54fb66a87608f44c84a5a4f0dc4cd0a3))
* **core:** decode every form of a native proposal ([#79](https://github.com/knitli/marque-kit/issues/79)) ([409e2fd](https://github.com/knitli/marque-kit/commit/409e2fd1ef48a9b1f57ca90c2e33f83e1873176f))
* **core:** decode the engine's chosen_over outcomes ([#62](https://github.com/knitli/marque-kit/issues/62)) ([8238393](https://github.com/knitli/marque-kit/commit/8238393403edf9d8083da18917c890219a0d680b))
* **core:** drop the originator-approval caution from native proposals ([#80](https://github.com/knitli/marque-kit/issues/80)) ([3ba9a81](https://github.com/knitli/marque-kit/commit/3ba9a81e91af6807c8a31e7461cac6055f5303d6))
* **core:** effectiveReady reads the engine's document readiness verdict ([#99](https://github.com/knitli/marque-kit/issues/99)) ([2698df2](https://github.com/knitli/marque-kit/commit/2698df21930a4ed8025a5a579b3f4cf89315d8c9))
* **core:** hold a banner's reasons to its portions' own decisions ([#75](https://github.com/knitli/marque-kit/issues/75)) ([d9c10f0](https://github.com/knitli/marque-kit/commit/d9c10f07beaf8c9baec51422844134eac36ed2c4))
* **core:** read a banner line that wraps onto the next line ([#173](https://github.com/knitli/marque-kit/issues/173)) ([92918d3](https://github.com/knitli/marque-kit/commit/92918d3de6e09e43ecdf63df888ca99a9a12f27d))
* **core:** read a blank Declassify On line the source list can fill ([#155](https://github.com/knitli/marque-kit/issues/155)) ([4a1a675](https://github.com/knitli/marque-kit/commit/4a1a67595173ae9e1c78813e908d941a7ac7e24b))
* **core:** read a Declassify On date more than 25 years out ([#169](https://github.com/knitli/marque-kit/issues/169)) ([3d96c42](https://github.com/knitli/marque-kit/commit/3d96c4258516eaa3fb4e6e994654f4b9ea61b7a5))
* **core:** read a Declassify On statement that names every kind of portion ([#111](https://github.com/knitli/marque-kit/issues/111)) ([10f174f](https://github.com/knitli/marque-kit/commit/10f174f120fec65128f228d87caac1f318ba6211))
* **core:** read a finding about a name that is a marking word ([#175](https://github.com/knitli/marque-kit/issues/175)) ([dcf46f9](https://github.com/knitli/marque-kit/commit/dcf46f91b22be8d65520d75716479ac00dfe649c))
* **core:** read a finding that points at another part of the document ([#113](https://github.com/knitli/marque-kit/issues/113)) ([572e15a](https://github.com/knitli/marque-kit/commit/572e15a1e59856fec65e9191cd0840357ba96efa))
* **core:** read a generated portion proposal and its basis from the engine ([#60](https://github.com/knitli/marque-kit/issues/60)) ([8370edd](https://github.com/knitli/marque-kit/commit/8370eddfd23712c0bf0d81ada2109a00196c09f4))
* **core:** read a house's settings in the engine's results ([#122](https://github.com/knitli/marque-kit/issues/122)) ([84e53b3](https://github.com/knitli/marque-kit/commit/84e53b36ef0b0359b74c6faeb7e06a0179c1ae1a))
* **core:** read a note about program names the engine can't match ([#176](https://github.com/knitli/marque-kit/issues/176)) ([22d1859](https://github.com/knitli/marque-kit/commit/22d18598718413ac0566a8a2adfbbad5f0e13593))
* **core:** read a proposal support taken from the page banner list ([#65](https://github.com/knitli/marque-kit/issues/65)) ([e1eb122](https://github.com/knitli/marque-kit/commit/e1eb1229dcd1db92eaba0c218cb257bf143fc9fa))
* **core:** read a second portion mark, NOFORN written twice and a U.S. control on NATO information ([#168](https://github.com/knitli/marque-kit/issues/168)) ([82347c1](https://github.com/knitli/marque-kit/commit/82347c1292eb63f4428e255d797ec0634a811820))
* **core:** read a Sentry verdict and the markings that leave something out ([#120](https://github.com/knitli/marque-kit/issues/120)) ([9975a0c](https://github.com/knitli/marque-kit/commit/9975a0c73dcf251d1380ad2bf01bf8d122988a51))
* **core:** read a superseded-control decision ([#84](https://github.com/knitli/marque-kit/issues/84)) ([c187021](https://github.com/knitli/marque-kit/commit/c1870218bb97acfb8524b25c08da9a2a1c83c126))
* **core:** read a superseded-control decision on portion and banner views ([c187021](https://github.com/knitli/marque-kit/commit/c1870218bb97acfb8524b25c08da9a2a1c83c126))
* **core:** read a worked-out Declassify On date ([#162](https://github.com/knitli/marque-kit/issues/162)) ([19e1fac](https://github.com/knitli/marque-kit/commit/19e1fac896d3335af250be36a0e4d6f71c28a220))
* **core:** read an unreadable level and the critical finding ([#123](https://github.com/knitli/marque-kit/issues/123)) ([5e8f789](https://github.com/knitli/marque-kit/commit/5e8f7890d7c368764aab4f59ff213a855f23069f))
* **core:** read banner and portion findings with their questions, and page banner v2 ([#85](https://github.com/knitli/marque-kit/issues/85)) ([e543160](https://github.com/knitli/marque-kit/commit/e543160a6732761ac482049fa4926874feb1da9a))
* **core:** read every answer on a native source row ([#94](https://github.com/knitli/marque-kit/issues/94)) ([881221d](https://github.com/knitli/marque-kit/commit/881221d0e45ac8adabf0cdeec4e641a1286b45a6))
* **core:** read findings for a missing SCI compartment and an unread Declassify On line ([#116](https://github.com/knitli/marque-kit/issues/116)) ([565f637](https://github.com/knitli/marque-kit/commit/565f6373b0a4f286144062f8c6409a64734c3d3a))
* **core:** read four new authority block findings ([#154](https://github.com/knitli/marque-kit/issues/154)) ([5a54225](https://github.com/knitli/marque-kit/commit/5a54225c65cb832df4563dd8e09ed5f9668cfc7d))
* **core:** read page banner ISM attributes and the joint, AEA and non-IC ISM attributes ([#95](https://github.com/knitli/marque-kit/issues/95)) ([16f0653](https://github.com/knitli/marque-kit/commit/16f06533f2f82c84c8da5f2ead3f552e6340813f))
* **core:** read the authority lane and its findings ([#90](https://github.com/knitli/marque-kit/issues/90)) ([d103254](https://github.com/knitli/marque-kit/commit/d1032549c800d44b1f1d5e6014a5237045068b1e))
* **core:** read the banner line a page or document rolls up to ([#64](https://github.com/knitli/marque-kit/issues/64)) ([41cb556](https://github.com/knitli/marque-kit/commit/41cb5562724d10751c0b6824d4098e0da25970a1))
* **core:** read the banner line a page or document rolls up to (knitli.native-page-banner.v1) ([41cb556](https://github.com/knitli/marque-kit/commit/41cb5562724d10751c0b6824d4098e0da25970a1))
* **core:** read the engine's renamed release default rules ([#77](https://github.com/knitli/marque-kit/issues/77)) ([2aa4b93](https://github.com/knitli/marque-kit/commit/2aa4b9335f9e7d40bfd45a565d8666392c134207))
* **core:** read the finding for a banner release that can't be compared ([#141](https://github.com/knitli/marque-kit/issues/141)) ([da1f6f9](https://github.com/knitli/marque-kit/commit/da1f6f924e1be86e7fc2e4a979b441afde1c53f9))
* **core:** read the finding for a control written in the other marking's form ([#128](https://github.com/knitli/marque-kit/issues/128)) ([45c2f11](https://github.com/knitli/marque-kit/commit/45c2f11d6983d4fb10023cabd04637ba95904a30))
* **core:** read the finding for a date over RD or NATO portions ([#108](https://github.com/knitli/marque-kit/issues/108)) ([48e7b28](https://github.com/knitli/marque-kit/commit/48e7b28401b38ee1c0bee9d017cb2f62669b7873))
* **core:** read the finding for a foreign banner line over U.S. information ([#127](https://github.com/knitli/marque-kit/issues/127)) ([4eef8a6](https://github.com/knitli/marque-kit/commit/4eef8a6fe5ae2be8f72d833dc675b7c599ebbe5f))
* **core:** read the finding for a JOINT banner on a page the U.S. does not own ([#160](https://github.com/knitli/marque-kit/issues/160)) ([512569d](https://github.com/knitli/marque-kit/commit/512569d21a3b3a82789365714198e32988d7582c))
* **core:** read the finding for a JOINT marking that leaves out USA ([#124](https://github.com/knitli/marque-kit/issues/124)) ([05f9ab4](https://github.com/knitli/marque-kit/commit/05f9ab4bc1a703b456f26bfb3fc3f8c04b1ad70f))
* **core:** read the finding for a JOINT marking that names only USA ([#147](https://github.com/knitli/marque-kit/issues/147)) ([12683fd](https://github.com/knitli/marque-kit/commit/12683fd459b9874623e1a48504477f568b30b887))
* **core:** read the finding for a marking outside what the system may hold ([#131](https://github.com/knitli/marque-kit/issues/131)) ([2bcfd02](https://github.com/knitli/marque-kit/commit/2bcfd02a1a0e1106531860d6a445f5e5e92511d9))
* **core:** read the finding for a portion below its control's level ([#107](https://github.com/knitli/marque-kit/issues/107)) ([d8c1e89](https://github.com/knitli/marque-kit/commit/d8c1e89e8a35abaef32934784d58d5cb17fab743))
* **core:** read the finding for an authority block line the engine could not read ([#142](https://github.com/knitli/marque-kit/issues/142)) ([892a730](https://github.com/knitli/marque-kit/commit/892a730ecc30a146d3f292c367c6f46e927598c5))
* **core:** read the finding for an SCI marking on a system without SCI ([#125](https://github.com/knitli/marque-kit/issues/125)) ([cf72284](https://github.com/knitli/marque-kit/commit/cf72284010a9d268295304886f00ca00dd7165e2))
* **core:** read the finding for RELIDO beside a control that rules it out ([#110](https://github.com/knitli/marque-kit/issues/110)) ([50b14bf](https://github.com/knitli/marque-kit/commit/50b14bf15cf20efb24408574d0f317ea4d012e17))
* **core:** read the findings for a banner that leaves out RELIDO or DISPLAY ONLY ([#145](https://github.com/knitli/marque-kit/issues/145)) ([f41c65d](https://github.com/knitli/marque-kit/commit/f41c65dd90c1487c053b285b557fb9ba3e200c84))
* **core:** read the findings for controls out of place and a country in two lists ([#129](https://github.com/knitli/marque-kit/issues/129)) ([ac0dcc3](https://github.com/knitli/marque-kit/commit/ac0dcc3a24ee0cf53553043a86a4ff3ee7164ef5))
* **core:** read the findings for U.S. controls and RELIDO on foreign portions ([#132](https://github.com/knitli/marque-kit/issues/132)) ([a38a4f1](https://github.com/knitli/marque-kit/commit/a38a4f18d2dcb74cec6ab9e8336d1f4e40681df3))
* **core:** read the layers the engine writes for a proposed marking and banner line ([#76](https://github.com/knitli/marque-kit/issues/76)) ([148a584](https://github.com/knitli/marque-kit/commit/148a5846519a0139ccdd3f606ed347cc341c0a8e))
* **core:** read the missing leading slashes finding ([#119](https://github.com/knitli/marque-kit/issues/119)) ([520fb91](https://github.com/knitli/marque-kit/commit/520fb91f93fb2a24bacfa90996b63f0a580d00a5))
* **core:** read the missing-USA and banner display findings ([#104](https://github.com/knitli/marque-kit/issues/104)) ([9f1204e](https://github.com/knitli/marque-kit/commit/9f1204e706ed14f7186dc0f1ede627e96eb0aa15))
* **core:** read the processing limits on the findings view ([#87](https://github.com/knitli/marque-kit/issues/87)) ([5a7868c](https://github.com/knitli/marque-kit/commit/5a7868c918ae73f2e15da7f79d54893b8216c010))
* **core:** read the required pieces lane of the document readiness verdict ([#100](https://github.com/knitli/marque-kit/issues/100)) ([6d0251f](https://github.com/knitli/marque-kit/commit/6d0251f985ef4d111b985eba7337226d6de576cd))
* **core:** read the required-control and NATO-owner portion findings ([#92](https://github.com/knitli/marque-kit/issues/92)) ([201969e](https://github.com/knitli/marque-kit/commit/201969e827429c2222b0c5256ce18869c344c1b1))
* **core:** read the settings and Sentry choices behind a proposal ([#126](https://github.com/knitli/marque-kit/issues/126)) ([332840c](https://github.com/knitli/marque-kit/commit/332840cd64f2f036a30bb7e714d1940292750cd6))
* **core:** read the U.S. information answer and hold answers on the findings and v3 source views ([#86](https://github.com/knitli/marque-kit/issues/86)) ([57f61b0](https://github.com/knitli/marque-kit/commit/57f61b034504b4263ce8ddc5a318027d9a65f336))
* **core:** read the U.S. information question's asks ([#88](https://github.com/knitli/marque-kit/issues/88)) ([4606f5f](https://github.com/knitli/marque-kit/commit/4606f5f7b6970aebeb252b35f278d91a0f6770dc))
* **core:** read the unusual release warning ([#106](https://github.com/knitli/marque-kit/issues/106)) ([af98c32](https://github.com/knitli/marque-kit/commit/af98c3273937c1a24ee3f23ecd2d98066ca11d20))
* **core:** read the wrong-marking findings ([#114](https://github.com/knitli/marque-kit/issues/114)) ([cf10fda](https://github.com/knitli/marque-kit/commit/cf10fda9742c6ede91b3ec3074fc41b418b85601))
* **core:** read three new portion findings ([#157](https://github.com/knitli/marque-kit/issues/157)) ([ff0b683](https://github.com/knitli/marque-kit/commit/ff0b6830ba943396f4c74a3625322e94e665ccfb))
* **core:** read why a page banner differs from what a portion wrote ([#69](https://github.com/knitli/marque-kit/issues/69)) ([c5c442c](https://github.com/knitli/marque-kit/commit/c5c442ce3e493f76f05857404191d2c78d5cd41e))
* **core:** refuse a reply that does not name the request it answers ([#153](https://github.com/knitli/marque-kit/issues/153)) ([77036ec](https://github.com/knitli/marque-kit/commit/77036ecef300c1f75a7ef066b79c5ea85b53db08))
* **core:** show a foreign owner the document names ([#167](https://github.com/knitli/marque-kit/issues/167)) ([765eaef](https://github.com/knitli/marque-kit/commit/765eaefe531112fb8222344b0327ebaa62710e45))
* **core:** show an unidentified part of a source marking with its letters ([#73](https://github.com/knitli/marque-kit/issues/73)) ([5709719](https://github.com/knitli/marque-kit/commit/570971964940574844cc8370ce50fd11c6ea6ee3))
* **core:** show the manual passage a finding rests on ([#133](https://github.com/knitli/marque-kit/issues/133)) ([8cc8361](https://github.com/knitli/marque-kit/commit/8cc8361fec2bf08f2388bd56be3905521282242d))
* **core:** show the notices the engine now finds, with or without a printed text ([#163](https://github.com/knitli/marque-kit/issues/163)) ([9cb2341](https://github.com/knitli/marque-kit/commit/9cb2341423c980c7d5b97f4ac07f359135dca0c5))
* **core:** the page banner view lists the first-page statements still needed ([#102](https://github.com/knitli/marque-kit/issues/102)) ([1596dcc](https://github.com/knitli/marque-kit/commit/1596dcc090b0d129d27bc2ef300524332ba97b95))
* **core:** tie a document verdict to the exact document being sent ([#117](https://github.com/knitli/marque-kit/issues/117)) ([8cd818d](https://github.com/knitli/marque-kit/commit/8cd818dc655ee64d2f0a5ed3a324b1b0618f7f7c))
* **core:** viewing settings never grant or revoke readiness ([#72](https://github.com/knitli/marque-kit/issues/72)) ([07f6d8d](https://github.com/knitli/marque-kit/commit/07f6d8dec9b269679a55633bb72efc0d24783316))
* **kit:** read the line kinds of a repeated Declassify On row ([#93](https://github.com/knitli/marque-kit/issues/93)) ([1db3198](https://github.com/knitli/marque-kit/commit/1db3198a7e7cd27c0e592a1f6fe3ed256392ab65))
* **kit:** show the generated source list and read a repeated Declassify On row ([#91](https://github.com/knitli/marque-kit/issues/91)) ([9a70ee9](https://github.com/knitli/marque-kit/commit/9a70ee917c76509bbc28f1a98246c1e1fd3b07b7))
* run the kit on Marque's browser build ([#130](https://github.com/knitli/marque-kit/issues/130)) ([45fb677](https://github.com/knitli/marque-kit/commit/45fb677746da7dfd82e1450d8509212a5c2f415d))
* show the warnings and notices a document needs ([#103](https://github.com/knitli/marque-kit/issues/103)) ([4629b63](https://github.com/knitli/marque-kit/commit/4629b63d402db91bb170f04bd4abe28feaf59e22))


### Bug Fixes

* **core:** accept a banner reason that sets nothing aside ([#70](https://github.com/knitli/marque-kit/issues/70)) ([73a6507](https://github.com/knitli/marque-kit/commit/73a65071439924324a431d001955280d16ee3c44))
* **core:** ask about an unreadable marking even when Marque has one guess ([#144](https://github.com/knitli/marque-kit/issues/144)) ([21f7889](https://github.com/knitli/marque-kit/commit/21f788944d8ea92eaea6407a429a9b4842a54545))
* **core:** keep spaced banner words and spelled AEA titles whole in the fallback split ([#82](https://github.com/knitli/marque-kit/issues/82)) ([aab5d74](https://github.com/knitli/marque-kit/commit/aab5d74f4b050c8dfa4e2b18be4c93c94ee9036c))
* **core:** read an unattended check's pick for a damaged marking ([#140](https://github.com/knitli/marque-kit/issues/140)) ([90fdd86](https://github.com/knitli/marque-kit/commit/90fdd86b05abce7ba376b74d32850d19f6fa509b))
* **core:** read the answers today's engine gives to `check` ([#165](https://github.com/knitli/marque-kit/issues/165)) ([b0d10a1](https://github.com/knitli/marque-kit/commit/b0d10a165eb599cfffb74b28a9cd310998e1647b))
* **core:** read the replies Marque gives in Sentry mode ([#152](https://github.com/knitli/marque-kit/issues/152)) ([a1a93f9](https://github.com/knitli/marque-kit/commit/a1a93f90c7353b52f37d90448cf6922b6b88e8d3))
* **core:** read two support kinds the engine sends with a proposal ([#121](https://github.com/knitli/marque-kit/issues/121)) ([9189a59](https://github.com/knitli/marque-kit/commit/9189a5978a19fd5181fff071900258c74a40cbe5))
* **core:** refuse a reply made for other text, settings or answers ([#151](https://github.com/knitli/marque-kit/issues/151)) ([35b029e](https://github.com/knitli/marque-kit/commit/35b029e35c101d062bc1bf6d353dad0b1d41aeb3))
* **core:** refuse banner decisions that disagree with each other or the banner ([#74](https://github.com/knitli/marque-kit/issues/74)) ([a0b7c3c](https://github.com/knitli/marque-kit/commit/a0b7c3c5a31850a34081e4ec426580dc938afc88))
* **fixtures:** memo paragraph 3 is an applied correction, not a question ([#53](https://github.com/knitli/marque-kit/issues/53)) ([ed1deb1](https://github.com/knitli/marque-kit/commit/ed1deb14583490fa2b2065366304395283d4fc29))
* follow the engine on missing portion marks and signed-off markings ([#138](https://github.com/knitli/marque-kit/issues/138)) ([968d363](https://github.com/knitli/marque-kit/commit/968d363eb16326fad37d8f04e6b8ec14761d66d0))
* follow the engine's verdict on missing marks and signed-off markings ([968d363](https://github.com/knitli/marque-kit/commit/968d363eb16326fad37d8f04e6b8ec14761d66d0))


### Code Refactoring

* remove the readers no host uses ([#137](https://github.com/knitli/marque-kit/issues/137)) ([bf0b069](https://github.com/knitli/marque-kit/commit/bf0b069c6d621767a89d8355b6f37eb8d4aea08d))

## [0.3.0](https://github.com/knitli/marque-kit/compare/core-v0.2.0...core-v0.3.0) (2026-11-23)


### ⚠ BREAKING CHANGES

* require Node 24 or later; re-baseline docs and restore the decision registry ([#51](https://github.com/knitli/marque-kit/issues/51))

### Features

* require Node 24 or later; re-baseline docs and restore the decision registry ([#51](https://github.com/knitli/marque-kit/issues/51)) ([e78029b](https://github.com/knitli/marque-kit/commit/e78029bc8a8c5edaa15d7348655da661fc962522))
