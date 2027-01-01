# The Soul firmware files in Soul HE 4.1

Made by `tools/build_all.py`; don't edit. The versions come from `tools/fwversions.py`.

- Soul 2.19: boards whose wiring is built in or read from their stock firmware.
- Soul AT32 1.22.0: the key finder learns the wiring. The same version number on every chip.
- Checksums, start addresses and the room left are checked for each file. That says the file is whole, not that a keyboard has run it: see `NOT-TESTED.md`.
- "Free" is what is left for the program in flash, and in RAM for the stack.

Compilers: arm-none-eabi-gcc (15:13.2.rel1-2) 13.2.1 20231009; riscv-none-elf-gcc (xPack GNU RISC-V Embedded GCC x86_64) 14.2.0.
The same sources and compilers give the same bytes: `python3 tools/build_all.py --deps DIR --check` compares.

| File (in app/firmware) | For | Version | Bytes | Flash free | RAM free | SHA-256 |
|---|---|---|---|---|---|---|
| `Soul68HE-v2.19.bin` | MAD68 HE Limited | 2.19 | 122038 | 664412 | 67308 | `f7de6e3f38b6e9b229c8498af4ed3ca96df15d7c4eea9a5313d9e83fe5ef52f0` |
| `soul-v1/soul-v1-k56.bin` | MadLions V1 boards, 56 keys | 2.19 | 121342 | 665108 | 73388 | `b0359f0226edfa4ab093e91883ebf240b3b51f0f9eaa086aaa59d1c8fe63271f` |
| `soul-v1/soul-v1-k57.bin` | MadLions V1 boards, 57 keys | 2.19 | 121506 | 664944 | 72812 | `91b1ada15dba9f3e4f89028aab04215e62f11e5ec653165ded28373e02dd0e99` |
| `soul-v1/soul-v1-k58.bin` | MadLions V1 boards, 58 keys | 2.19 | 121290 | 665160 | 72324 | `af74803a32e8fba6124ced4fff68b8da5c7ca3fb6a31cdae22c34dd3a6bde8de` |
| `soul-v1/soul-v1-k59.bin` | MadLions V1 boards, 59 keys | 2.19 | 121502 | 664948 | 71788 | `abcac38ade25a51d4d9e26912527e1f252739e864b39eb9a8a9beb8e9d2268a3` |
| `soul-v1/soul-v1-k60.bin` | MadLions V1 boards, 60 keys | 2.19 | 121410 | 665040 | 71308 | `53e72614835766511b87b41f01113eb6020b4bd480ca76a9b9a31d51e73e1eef` |
| `soul-v1/soul-v1-k61.bin` | MadLions V1 boards, 61 keys | 2.19 | 121446 | 665004 | 70748 | `1d0d750d29a760a5c55e5cc72dcf1ed268cf5c7ca56837de3be7653d718006f9` |
| `soul-v1/soul-v1-k62.bin` | MadLions V1 boards, 62 keys | 2.19 | 121266 | 665184 | 70260 | `d0105434df6eb335c019e7720a780270f2ab1846a687b460e735ea59b1f38d53` |
| `soul-v1/soul-v1-k63.bin` | MadLions V1 boards, 63 keys | 2.19 | 121366 | 665084 | 69716 | `ef49af74b747c26713b20ac31c066ea81c81c90a62bcddfc882f8c535aaf2cb8` |
| `soul-v1/soul-v1-k64.bin` | MadLions V1 boards, 64 keys | 2.19 | 121226 | 665224 | 69244 | `fce4b037e071b6b60fbeaada410a9669ff7dfc1694b8067bd1b6c85825e3ed2d` |
| `soul-v1/soul-v1-k65.bin` | MadLions V1 boards, 65 keys | 2.19 | 121390 | 665060 | 68612 | `acae610e1e736a1036cc0fa3eee7fd4f379abe5f380eff32b48bd9c58a72801e` |
| `soul-v1/soul-v1-k66.bin` | MadLions V1 boards, 66 keys | 2.19 | 121226 | 665224 | 68124 | `7b5c61975429c83dd4c2fdb2741302a463a92d71f79d992a31c782a35aa2fc34` |
| `soul-v1/soul-v1-k67.bin` | MadLions V1 boards, 67 keys | 2.19 | 121410 | 665040 | 67588 | `60498b827534357aab2c35dbadbac14fa4e35504ab26666f9ad98d4f3414fd77` |
| `soul-v1/soul-v1-k68.bin` | MadLions V1 boards, 68 keys | 2.19 | 121378 | 665072 | 67100 | `812bd5ab53213eca55a0dd4232f6a7027e4bae0cae9447482a173945a8945f7c` |
| `soul-v1/soul-v1-k69.bin` | MadLions V1 boards, 69 keys | 2.19 | 121462 | 664988 | 66540 | `7b6c01d20f960b63cf09cec8d24a08338a73f2d9e445d3d20d97d07974e996f2` |
| `soul-v1/soul-v1-k70.bin` | MadLions V1 boards, 70 keys | 2.19 | 121386 | 665064 | 66060 | `a1e4e860b5f718069dd2da8e25df20e7c36c78a3c7f892a5ceb4615602535301` |
| `soul-v1/soul-v1-k71.bin` | MadLions V1 boards, 71 keys | 2.19 | 121430 | 665020 | 65516 | `a716d2fd4f8d4de146ae9d720f9ca6503ee923075c27faf8dc56dd8ad77dc04d` |
| `soul-v1/soul-v1-k72.bin` | MadLions V1 boards, 72 keys | 2.19 | 121362 | 665088 | 65036 | `0bd0a7d52df9d45f1cb21143a477f4ea9f2e4d6aaec05e4ab4351543bd2997b6` |
| `soul-v1/soul-v1-k73.bin` | MadLions V1 boards, 73 keys | 2.19 | 121462 | 664988 | 64468 | `8c49274f835d7e1cfa22546a583a8195f40cb4823a879fd77479f07e684c1c56` |
| `soul-v1/soul-v1-k74.bin` | MadLions V1 boards, 74 keys | 2.19 | 121242 | 665208 | 63988 | `fa3d2a41095b5db8af0c33c89d88f8e460fa4ffcf27c6aca459f772d9aee9dc2` |
| `soul-v1/soul-v1-k75.bin` | MadLions V1 boards, 75 keys | 2.19 | 121442 | 665008 | 63444 | `192d60fa2be67065176575ed4081acf03563ce4af8f66bd140e8c937a2b0dcec` |
| `soul-at32/Soul-AT32-v1.22.0.bin` | Any AT32F405, chip's recovery mode | 1.22.0 | 85132 | 2932 | 24884 | `6a03f857aeb6aa1493b1ad9c6f87ce99a4074a6d2e8b4ba8de07e2501e28ba4a` |
| `soul-at32/Soul-AT32-setup-v1.22.0.bin` | Any AT32F405, recovery mode, with the key finder | 1.22.0 | 82876 | 5188 | 24924 | `11fd9d226256ee04ed2cbc0df2b98022e6019aacf26da468e14dbdbb838a9230` |
| `soul-at32/Soul-AT32-ML2-v1.22.0.bin` | MadLions V2 updater | 1.22.0 | 128712 | 312 | 2952 | `6d49698393a887a39560845783323041a87da5116e10a728a4f21d0b1d24dbf4` |
| `soul-at32/Soul-AT32-ML2-setup-v1.22.0.bin` | MadLions V2 updater, with the key finder | 1.22.0 | 124604 | 4420 | 2992 | `a62602bcb67df9ba2e69972ead3168cabea60b98440d395b729f4635bf8e47e9` |
| `soul-at32/Soul-AT32-ML2-test-v1.22.0.bin` | MadLions V2 updater, start-up test | 1.22.0 | 118024 | 11000 | 4632 | `0ac52f4e1b00a3aa04ffb8c6236b8a7b1dcdd73b346a03e05ce56e285f85c24a` |
| `soul-at32/Soul-AT32-RY-v1.22.0.bin` | RongYuan updater | 1.22.0 | 142904 | 456 | 3520 | `cccaec35aa32236527596c30a72a97e8b3697c011a47283a28552937152eace2` |
| `soul-at32/Soul-AT32-W669-v1.22.0.bin` | Witmod W669 updater | 1.22.0 | 119804 | 1068 | 7952 | `ba8a93737dd198bceb377eb565d1684f2af0d02d1260894de8f4c59c9376207a` |
| `soul-at32/Soul-AT32-W669-setup-v1.22.0.bin` | Witmod W669 updater, with the key finder | 1.22.0 | 116928 | 4824 | 8000 | `a446ad8db4271b941803542a81f030a5e22ac253329f665cb08e6e89895d8584` |
| `nuphy/Soul-NuPhy-Air75HE-v2.19.bin` | NuPhy Air75 HE | 2.19 | 112704 | 111760 | 33840 | `850b971ee08af40af9f2eac4ebad3373ff6c53821c9951e40dd46c951c248019` |
| `keychron/Soul-Keychron-K10-HE-ANSI-v2.19.bin` | Keychron K10 HE ANSI | 2.19 | 93104 | 37968 | 4476 | `94c49d42089624691fe78bba4d58f41c468f8da1b88aa393ca6305e3d408e495` |
| `keychron/Soul-Keychron-K10-HE-ISO-v2.19.bin` | Keychron K10 HE ISO | 2.19 | 93160 | 37912 | 4084 | `61da0d14af387bf3824e3fcb22b1c29e75a0c41c033668f84e745c8e5fff7631` |
| `keychron/Soul-Keychron-K2-HE-ANSI-v2.19.bin` | Keychron K2 HE ANSI | 2.19 | 94328 | 36744 | 11036 | `fa7a9732ed19662c6f9f5185b0e9fac3b9d68f4c77144db42aefeec733ae8e1e` |
| `keychron/Soul-Keychron-K2-HE-ISO-v2.19.bin` | Keychron K2 HE ISO | 2.19 | 94388 | 36684 | 10636 | `c9f49aa3d9005d3e4e651f26f89e310faf8904f08b60db04ecd391f64e4565eb` |
| `keychron/Soul-Keychron-K2-HE-JIS-v2.19.bin` | Keychron K2 HE JIS | 2.19 | 94372 | 36700 | 9900 | `44636a83eea54ed83ca98a6c059f5e019d0eae8142c4817f5760784436a85d8a` |
| `keychron/Soul-Keychron-K4-HE-ANSI-v2.19.bin` | Keychron K4 HE ANSI | 2.19 | 93016 | 38056 | 5956 | `6a3970790d216af835291aeab64e5d7b12ace91fb368005d7d10fb7f0bac6c5a` |
| `keychron/Soul-Keychron-K4-HE-ISO-v2.19.bin` | Keychron K4 HE ISO | 2.19 | 93032 | 38040 | 5556 | `a653bf7273baf81eee4c2c55a06eae61f81d2bf798d285631683a09f29a7e21d` |
| `keychron/Soul-Keychron-K4-HE-JIS-v2.19.bin` | Keychron K4 HE JIS | 2.19 | 93064 | 38008 | 4844 | `86bfe93558607249c39b481688a6a4e5f89e4514c55f469d3c9e56429d51b992` |
| `keychron/Soul-Keychron-K6-HE-ANSI-v2.19.bin` | Keychron K6 HE ANSI | 2.19 | 94288 | 36784 | 16876 | `d26d169b6aeda3104c4c5049c58b0c630f1a14f55e47bad4335a9a4802f3f078` |
| `keychron/Soul-Keychron-K8-HE-ANSI-v2.19.bin` | Keychron K8 HE ANSI | 2.19 | 94364 | 36708 | 9900 | `2afc5a11f33d4db6ac52fe06ab0ccc07a71de191c4e07eab07b625e66b4cb52d` |
| `keychron/Soul-Keychron-K8-HE-ISO-v2.19.bin` | Keychron K8 HE ISO | 2.19 | 94384 | 36688 | 9540 | `834df7b09035a84ded81896cf21f94233d851ba38a58bd050fbfe4cb07bb357e` |
| `keychron/Soul-Keychron-K8-HE-JIS-v2.19.bin` | Keychron K8 HE JIS | 2.19 | 94448 | 36624 | 8396 | `d9a7dce99d002bf9123f83833239730984436fee716aed3e12b723ef490efe1b` |
| `keychron/Soul-Keychron-Q0-HE-v2.19.bin` | Keychron Q0 HE | 2.19 | 86600 | 44472 | 31868 | `0e76f121952068dafbf2d1f2987d6d5d241493d1b381be8839e0e60d0ead5d8d` |
| `keychron/Soul-Keychron-Q12-HE-ANSI-v2.19.bin` | Keychron Q12 HE ANSI | 2.19 | 93200 | 37872 | 4844 | `e81aed7aca6abd02ce6e772b7cec6849537a82601506d0e9fada278741ea16d2` |
| `keychron/Soul-Keychron-Q12-HE-ISO-v2.19.bin` | Keychron Q12 HE ISO | 2.19 | 93212 | 37860 | 4492 | `93919faa619fa51105974787b6f8dd88e277ba696efea7007a3cf77aeb9d7fe3` |
| `keychron/Soul-Keychron-Q1-HE-ANSI-v2.19.bin` | Keychron Q1 HE ANSI | 2.19 | 94424 | 36648 | 11772 | `b5abc6d286ca51fe87b926263a64f57170656c8946a967c85475886c2beb93bc` |
| `keychron/Soul-Keychron-Q1-HE-ISO-v2.19.bin` | Keychron Q1 HE ISO | 2.19 | 94532 | 36540 | 11388 | `b32b09781b04f08bad747c33aadb9a4e91140ccd81f61f564d6c05ad5a53c90f` |
| `keychron/Soul-Keychron-Q1-HE-JIS-v2.19.bin` | Keychron Q1 HE JIS | 2.19 | 94536 | 36536 | 10276 | `60e5a3e24ae108406560a9cb4586aef0beccd54a162755305563e93905f2a817` |
| `keychron/Soul-Keychron-Q2-HE-ANSI-v2.19.bin` | Keychron Q2 HE ANSI | 2.19 | 94380 | 36692 | 17244 | `2bc0872c9fdb8d26a975fe64145ec67604b59f52c57c53f12b9e08de6a038572` |
| `keychron/Soul-Keychron-Q3-HE-ANSI-v2.19.bin` | Keychron Q3 HE ANSI | 2.19 | 94492 | 36580 | 9540 | `998ab93d095ce5205d6f4e3d7b98d4ca721786688aa231b6f25acabce42d0f24` |
| `keychron/Soul-Keychron-Q3-HE-ISO-v2.19.bin` | Keychron Q3 HE ISO | 2.19 | 94536 | 36536 | 9124 | `762de798d6b26b726dd8d97b813ce2a75051fb305eaaefb418925b3af2d2f63e` |
| `keychron/Soul-Keychron-Q3-HE-JIS-v2.19.bin` | Keychron Q3 HE JIS | 2.19 | 94576 | 36496 | 8036 | `548e19df5659e602576423a6a5ffc77d5223fcef52148979d4b901222578179c` |
| `keychron/Soul-Keychron-Q4-HE-ANSI-v2.19.bin` | Keychron Q4 HE ANSI | 2.19 | 94080 | 36992 | 19524 | `738252bb1ca2c95db9f758a3b0212109b359bbfffd28d4144424c9b0c797ca8e` |
| `keychron/Soul-Keychron-Q5-HE-ANSI-v2.19.bin` | Keychron Q5 HE ANSI | 2.19 | 93204 | 37868 | 5212 | `34e549b02e8ee7e26e5605e0a48234e4fc950e2a606a751b4088d13d88d85d1e` |
| `keychron/Soul-Keychron-Q5-HE-ISO-v2.19.bin` | Keychron Q5 HE ISO | 2.19 | 93204 | 37868 | 4844 | `fc6bd01c71ca407fe0b032210f119906ba97620116f4972fda38eee50f2b9298` |
| `keychron/Soul-Keychron-Q5-HE-JIS-v2.19.bin` | Keychron Q5 HE JIS | 2.19 | 93220 | 37852 | 3764 | `7a65c0e0429af875a01f1caae569533704f689d9ff91cc3d48ecebf8129cb116` |
| `keychron/Soul-Keychron-Q6-HE-ANSI-v2.19.bin` | Keychron Q6 HE ANSI | 2.19 | 93380 | 37692 | 4516 | `d076a03c8dbfe8243de15f371bdcf8d4d18af4724bd0c5751d5b76ac67426fca` |
| `keychron/Soul-Keychron-Q6-HE-ISO-v2.19.bin` | Keychron Q6 HE ISO | 2.19 | 93376 | 37696 | 4180 | `5079a6381cba5e501aa640093c0176a4a2008f4e86252ad3fa9cd4d6b6b96170` |
| `keychron/Soul-Keychron-Q6-HE-JIS-v2.19.bin` | Keychron Q6 HE JIS | 2.19 | 92952 | 38120 | 3996 | `84e77b0091010b901976dff431503c787ef7809d327e15e9475d1c95b67e339f` |
| `keychron/Soul-Keychron-L1-HE-ANSI-v2.19.bin` | Lemokey L1 HE ANSI | 2.19 | 94268 | 36804 | 10276 | `9c9c2224790c6d86b7075a6442105814996d02275e555c7cd8e9899664cddf20` |
| `keychron/Soul-Keychron-P1-HE-ANSI-v2.19.bin` | Lemokey P1 HE ANSI | 2.19 | 94292 | 36780 | 11772 | `4205146f47a2cd6bb1b956a9231677749b23b9f534fe431eb6209504f71d4193` |
| `keychron/Soul-Keychron-P1-HE-ISO-v2.19.bin` | Lemokey P1 HE ISO | 2.19 | 94372 | 36700 | 11388 | `e4ee5799e9e40fb7bff6e6f0c444389778adff263c40ca01a47d25feb592e721` |
| `keychron/Soul-Keychron-P1-HE-JIS-v2.19.bin` | Lemokey P1 HE JIS | 2.19 | 94380 | 36692 | 10276 | `f9985f540aebc30df8b86c682b1b91f071719810456beaa93e1425d0e8645e5b` |
| `keychron/Soul-Keychron-P2-HE-ANSI-v2.19.bin` | Lemokey P2 HE ANSI | 2.19 | 94148 | 36924 | 17756 | `9279c3eaf173e5b9287e98b869b4921d5706cc3f7e115134209d75d94b7ed6ef` |
| `keychron/Soul-Keychron-P3-HE-ANSI-v2.19.bin` | Lemokey P3 HE ANSI | 2.19 | 94232 | 36840 | 9900 | `5985ae47b863f77fbb1b7882133e944f7f00f62c292543c2073efb741de04b12` |
| `wooting/Soul-Wooting-80HE-v2.19.bin` | Wooting 80HE | 2.19 | 90368 | 401200 | 133272 | `5232776b4fd5198ddaebd58d369181ad435569429d8139d31111c7ea6880cba0` |
| `wooting/Soul-Wooting-60HEplus-v2.19.bin` | Wooting 60HE+ | 2.19 | 88064 | 145512 | 12400 | `e997dc1941dc290c8277f1c5b292ca34664bce495a6e18ee8e8ad2076313bd08` |
| `ch32v/Soul-CH32V-v1.22.0.bin` | WCH CH32V30x, 64 KB RAM | 1.22.0 | 149288 | 6360 | 3988 | `92e1618e3d373bbe98629d60b6fa904845cf8f979ddf4a6572457c081bad630d` |
| `ch32v/Soul-CH32V-96K-v1.22.0.bin` | WCH CH32V30x, 96 KB RAM | 1.22.0 | 137660 | 9796 | 19204 | `091253f362f18326f58c3c4a14f61efd823cb30cb769ba24313bee4be72d4b4f` |
| `hpm/Soul-HPM-v1.22.0.bin` | HPMicro HPM5300, chip's own loader | 1.22.0 | 172800 | 827248 | 9224 | `18c6c274284ee61be56368809e14a02f891ebfb1d40d527911e731c7ff7ff99d` |
| `hpm/Soul-HPM-SparkLink-v1.22.0.bin` | HPMicro HPM5300, SparkLink loader | 1.22.0 | 161664 | 97088 | 9224 | `171ba0b6c61fc657a5b1d823926c77911780c576976040106eb2d051ea845222` |
| `m480/Soul-M480-v1.22.0.bin` | Nuvoton M480 | 1.22.0 | 109612 | 103380 | 46048 | `efa1acbfe3fa244f317a930bae0b8716d19c2f1d18f135af05137df1a9982409` |
| `nations/Soul-N32H-v1.22.0.bin` | Nations N32H48x | 1.22.0 | 115088 | 15984 | 61952 | `c5d58c0cf817fd3660be3aba33e39b793cd755248bfb7a5f7db65edf3d51cb97` |
| `any/at32f405.bin` | Artery AT32F402 / AT32F405, any start address | 1.22.0 | 138740 | depends on the keyboard | 2816 | `fcc1ca599683ef6518dd597cd7b41ae896f1422dad69d7eab0fbe8ff6e6fa4d0` |
| `any/stm32f405.bin` | STM32F405 / F407, Geehy APM32F405 / F407, any start address | 1.22.0 | 113900 | depends on the keyboard | 44080 | `e37ef301f82b134bf7edbb6df285d9bbe5aade51dce9520e6020e34196cd60c6` |
| `any/stm32f401.bin` | STM32F401 / F411, any start address | 1.22.0 | 113540 | depends on the keyboard | 11376 | `98afce7731412bef95ffe25c4fd2d95ef8ac379517743aa5b322b106c9f1f8ce` |
| `any/gd32f303.bin` | GD32F303, any start address | 1.22.0 | 104284 | depends on the keyboard | 2380 | `3e932a17e8a6c44ec91ed20a2f1957b4e9025a911749ea1d4296352effb585e8` |
| `any/n32g43x.bin` | N32G43x (N32G432 / N32G435), any start address | 1.22.0 | 95272 | depends on the keyboard | 2284 | `3a216d5784ae8bb706d9132ee30a41619e8e4defd378dad6fa9f75fcd0f574f4` |
| `any/at32f405-small.bin` | Artery AT32F402 / AT32F405, any start address | 1.22.0 | 64816 | depends on the keyboard | 29520 | `97d9488e3d5925c1b1f88a2031ed4ec9e4f853d88e0f57b5e3474b8e2ee38781` |
| `any/stm32f405-small.bin` | STM32F405 / F407, Geehy APM32F405 / F407, any start address | 1.22.0 | 64628 | depends on the keyboard | 50332 | `08143ac7f0375eac13a0685029085da4dd94f05e15d5dcf8bba25bc2fc174e67` |
| `any/stm32f401-small.bin` | STM32F401 / F411, any start address | 1.22.0 | 64076 | depends on the keyboard | 17628 | `52cc52a25b2661c9170a13e95cde1c9d215bcbedece32b4e640bef2592bb4cf0` |
| `any/gd32f303-small.bin` | GD32F303, any start address | 1.22.0 | 65152 | depends on the keyboard | 4568 | `7630b3fbd05cd7c2ee891b56b0cdfbdadb49ec53a3fef98ac6fead8698dd4582` |
| `any/n32g43x-small.bin` | N32G43x (N32G432 / N32G435), any start address | 1.22.0 | 64328 | depends on the keyboard | 3280 | `b247ee64a8ea2109616e75385b2fdb3a76dea62a97fe61f82b40f13d2c2df9fd` |
| `any/soul-ch32v.bin` | ch32v30x, starts at 0x08000000 | 1.22.0 | 149288 | 6360 | 3988 | `92e1618e3d373bbe98629d60b6fa904845cf8f979ddf4a6572457c081bad630d` |
| `any/soul-ch32v-96k.bin` | ch32v30x, starts at 0x08000000 | 1.22.0 | 137660 | 9796 | 19204 | `091253f362f18326f58c3c4a14f61efd823cb30cb769ba24313bee4be72d4b4f` |
| `any/soul-ch32v-xsyd.bin` | ch32v30x, starts at 0x08004000 | 1.22.0 | 137072 | 2192 | 3988 | `12b9356d7fde332db11a3bf202886fb5b74d1f5e6a858ae1e78fa2dfd3b3c131` |
| `any/soul-ch32v-mchose.bin` | ch32v30x, starts at 0x08005000 | 1.22.0 | 134960 | 208 | 3988 | `d8d24e86b6ab6419da448f8f371cba1b9f37e6d4a7c0ae486d1dc47b79675dfc` |
| `any/soul-hpm.bin` | hpm5300, starts at 0x80003000 | 1.22.0 | 172800 | 827248 | 9224 | `18c6c274284ee61be56368809e14a02f891ebfb1d40d527911e731c7ff7ff99d` |
| `any/soul-hpm-sparklink.bin` | hpm5300, starts at 0x80021000 | 1.22.0 | 161664 | 97088 | 9224 | `171ba0b6c61fc657a5b1d823926c77911780c576976040106eb2d051ea845222` |
| `any/soul-n32h.bin` | n32h48x, starts at 0x08008000 | 1.22.0 | 115088 | 15984 | 61952 | `c5d58c0cf817fd3660be3aba33e39b793cd755248bfb7a5f7db65edf3d51cb97` |
| `any/soul-m480.bin` | m480, starts at 0x00000000 | 1.22.0 | 109612 | 103380 | 46048 | `efa1acbfe3fa244f317a930bae0b8716d19c2f1d18f135af05137df1a9982409` |
| `any/soul-ch58x.bin` | ch584, starts at 0x00005000 | 1.22.0 | 132760 | 190824 | 4608 | `f2cc04b20b99ed04ce618efc0f10070721595e4356300c09dd17a18fe4c63ca3` |
| `any/soul-ch58x-hs.bin` | ch585, starts at 0x00005000 | 1.22.0 | 136832 | 186752 | 3080 | `f27c182a32f9910e8c3981747931fbfa2a7008dbbae18e9c11e71f84078c53db` |
