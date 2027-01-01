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
| `Soul68HE-v2.19.bin` | MAD68 HE Limited | 2.19 | 123982 | 662468 | 66892 | `a0c6eedb61d840e2b6bfbb727639e1f9693006c457668ed91932ddf8f4c4f5ae` |
| `soul-v1/soul-v1-k56.bin` | MadLions V1 boards, 56 keys | 2.19 | 123266 | 663184 | 72972 | `b55f58418fc8914073f08bc7a4881ca5543e02be7d9f82ec08a5b1b64bf94175` |
| `soul-v1/soul-v1-k57.bin` | MadLions V1 boards, 57 keys | 2.19 | 123434 | 663016 | 72396 | `86184c6d5e1e67c47b316cad68bc7dc53549eceab6d8c31b3c785decfb19a34c` |
| `soul-v1/soul-v1-k58.bin` | MadLions V1 boards, 58 keys | 2.19 | 123190 | 663260 | 71908 | `905346700517608492bbe910d813868274c55a5271899a45253eedcdee34c26c` |
| `soul-v1/soul-v1-k59.bin` | MadLions V1 boards, 59 keys | 2.19 | 123422 | 663028 | 71364 | `3d0ca1700f4aaa73f9d39e859c1094bec974f7689fd710609528773a60f7b6e0` |
| `soul-v1/soul-v1-k60.bin` | MadLions V1 boards, 60 keys | 2.19 | 123342 | 663108 | 70892 | `071f1bb0666bd9703ad0c869345123b8e80fc5409904e31c600a7ac5f767571c` |
| `soul-v1/soul-v1-k61.bin` | MadLions V1 boards, 61 keys | 2.19 | 123362 | 663088 | 70332 | `e6ce1d6bf0da2b2afce993831298c5b7fbafa247845b38857c7073aa81f97a97` |
| `soul-v1/soul-v1-k62.bin` | MadLions V1 boards, 62 keys | 2.19 | 123186 | 663264 | 69844 | `f800ec85d5a298e1a9a5d69cb4411824937d6b7f42c5a64884992e2b91e7286f` |
| `soul-v1/soul-v1-k63.bin` | MadLions V1 boards, 63 keys | 2.19 | 123290 | 663160 | 69300 | `f0a2124613d13942dd1d02003e9b06befab2796cfb362b2a4359acd96874c4f0` |
| `soul-v1/soul-v1-k64.bin` | MadLions V1 boards, 64 keys | 2.19 | 123154 | 663296 | 68820 | `72893f59fd923f38ed7e850d1aeef901fe5fe1b8c2df6c2f792a80aa1ce769ad` |
| `soul-v1/soul-v1-k65.bin` | MadLions V1 boards, 65 keys | 2.19 | 123314 | 663136 | 68188 | `635cb378fa1f346b7ce0d033180f84e944a17ab43523fccdad0f2c7866769f20` |
| `soul-v1/soul-v1-k66.bin` | MadLions V1 boards, 66 keys | 2.19 | 123146 | 663304 | 67708 | `adc71c09b73c1f65d950a41d87d8f46d894609e758ec468d83e0a0dc6c3dbc24` |
| `soul-v1/soul-v1-k67.bin` | MadLions V1 boards, 67 keys | 2.19 | 123346 | 663104 | 67172 | `7044651422467c565f899893fefb00ac3a88acd82cc330956d2522b2556d0d82` |
| `soul-v1/soul-v1-k68.bin` | MadLions V1 boards, 68 keys | 2.19 | 123314 | 663136 | 66684 | `841b679df31bab1d070dcfdd4009e75b1a61f3bd40877ed9f0d2698bf90a6f2f` |
| `soul-v1/soul-v1-k69.bin` | MadLions V1 boards, 69 keys | 2.19 | 123394 | 663056 | 66124 | `00db7952bc12240bee53c39173d96e2035e822b5b0112b824bb75f767c792101` |
| `soul-v1/soul-v1-k70.bin` | MadLions V1 boards, 70 keys | 2.19 | 123306 | 663144 | 65636 | `15e0d993e350b5f65d12a8646f657ca9fc564e7eaf502ac965d28b13567f9d31` |
| `soul-v1/soul-v1-k71.bin` | MadLions V1 boards, 71 keys | 2.19 | 123362 | 663088 | 65100 | `2f81f195b28c9daaf14cf8355c47972657be528c3d989ddb7c73675e7d7aff01` |
| `soul-v1/soul-v1-k72.bin` | MadLions V1 boards, 72 keys | 2.19 | 123294 | 663156 | 64620 | `9d64a81894bfd0e040f3f6377bb5db701afc6e62b65fc720c6b3ac550d4c0df0` |
| `soul-v1/soul-v1-k73.bin` | MadLions V1 boards, 73 keys | 2.19 | 123394 | 663056 | 64052 | `d593b91ea1d4ad454aafa8167e3973cbcca375f821be935710499d726b764f4c` |
| `soul-v1/soul-v1-k74.bin` | MadLions V1 boards, 74 keys | 2.19 | 123170 | 663280 | 63564 | `70d10504bb2143000b6303d270a3cfe30d51b1164f9847b3a6af9ae2f3c60be3` |
| `soul-v1/soul-v1-k75.bin` | MadLions V1 boards, 75 keys | 2.19 | 123378 | 663072 | 63028 | `7a4596f337d7de544f72864bbfe031aac8fc0d9374de42ec2085c441b37f94a9` |
| `soul-at32/Soul-AT32-v1.22.0.bin` | Any AT32F405, chip's recovery mode | 1.22.0 | 85244 | 2820 | 24884 | `6139c65c5e7f44f375902750f33202f65fd43e91a466b18ae3d5a3bdbea6edec` |
| `soul-at32/Soul-AT32-setup-v1.22.0.bin` | Any AT32F405, recovery mode, with the key finder | 1.22.0 | 82984 | 5080 | 24924 | `631f1ed24f8cf75e87a049e230f69604054c7f7454043d97c26453b6f3c93bfc` |
| `soul-at32/Soul-AT32-ML2-v1.22.0.bin` | MadLions V2 updater | 1.22.0 | 128600 | 424 | 2536 | `a54c7fe924e668f142d21b96689838cf8686db3a7ac9af3ceab9cd7297f5fda4` |
| `soul-at32/Soul-AT32-ML2-setup-v1.22.0.bin` | MadLions V2 updater, with the key finder | 1.22.0 | 126488 | 2536 | 2576 | `6852e927d40c8d96b60af5941d24d9886d1e20434abd964e995e56aad5c7d44e` |
| `soul-at32/Soul-AT32-ML2-test-v1.22.0.bin` | MadLions V2 updater, start-up test | 1.22.0 | 119904 | 9120 | 4216 | `427705040885525b6b98f8434e865c72c15401761b42426aee7ce148d4529583` |
| `soul-at32/Soul-AT32-RY-v1.22.0.bin` | RongYuan updater | 1.22.0 | 136736 | 6624 | 3120 | `e4f057697ce084ebf0e1605ae0e1ab44fe879434ba19dac0af1071fb9272965e` |
| `soul-at32/Soul-AT32-W669-v1.22.0.bin` | Witmod W669 updater | 1.22.0 | 119624 | 1212 | 7956 | `b1229a405dff741230da4b5b9f3332102376696ccefc8534ff30ba95d0732395` |
| `soul-at32/Soul-AT32-W669-setup-v1.22.0.bin` | Witmod W669 updater, with the key finder | 1.22.0 | 118824 | 2808 | 7584 | `c3222778961f8ebceb9477f74f2f2021003eeac8dcd9353086edffe4204e3dca` |
| `nuphy/Soul-NuPhy-Air75HE-v2.19.bin` | NuPhy Air75 HE | 2.19 | 112704 | 110240 | 33424 | `01e27329eba9487de4341038589ce968a77b2911d04dd94e8cd9f45ac8265308` |
| `keychron/Soul-Keychron-K10-HE-ANSI-v2.19.bin` | Keychron K10 HE ANSI | 2.19 | 94640 | 36432 | 4060 | `e574c38bab3faad2ad56e19f3513cbb0c492b86c1c1f9df35326d45892d6b0d5` |
| `keychron/Soul-Keychron-K10-HE-ISO-v2.19.bin` | Keychron K10 HE ISO | 2.19 | 94696 | 36376 | 3668 | `996d7689f45db7a6673baca1caaf4b526f800023546ac66158f88389924e1bcd` |
| `keychron/Soul-Keychron-K2-HE-ANSI-v2.19.bin` | Keychron K2 HE ANSI | 2.19 | 95856 | 35216 | 10620 | `882c3b22e4737c9ae25e9e15df23b5984dc1677d66a0a7a876fda1069e6393ea` |
| `keychron/Soul-Keychron-K2-HE-ISO-v2.19.bin` | Keychron K2 HE ISO | 2.19 | 95916 | 35156 | 10220 | `c110327ba27cf928d617453b015f4d31c95944f06d3bde6b9c5bfcb998b910b2` |
| `keychron/Soul-Keychron-K2-HE-JIS-v2.19.bin` | Keychron K2 HE JIS | 2.19 | 95900 | 35172 | 9476 | `836f04b940265619d93e6110098d796c2dd236155a49adbede53a34e2265cc14` |
| `keychron/Soul-Keychron-K4-HE-ANSI-v2.19.bin` | Keychron K4 HE ANSI | 2.19 | 94544 | 36528 | 5532 | `a5e11b5ea87af6c3300486aaca17ab0e667967450cfdeda9a870a0053d187eae` |
| `keychron/Soul-Keychron-K4-HE-ISO-v2.19.bin` | Keychron K4 HE ISO | 2.19 | 94568 | 36504 | 5140 | `cb0a9cab1e817fedeaab5a6a41bfa867649be006935216566d012a45fee77c18` |
| `keychron/Soul-Keychron-K4-HE-JIS-v2.19.bin` | Keychron K4 HE JIS | 2.19 | 94600 | 36472 | 4428 | `be2ef08e931c187b0a753bc82859a4b1b975441065fa94a5c427acf32517f3d3` |
| `keychron/Soul-Keychron-K6-HE-ANSI-v2.19.bin` | Keychron K6 HE ANSI | 2.19 | 95824 | 35248 | 16460 | `2011756921ca72727950bc94b96760cec231ff6fc5c7b54ee2daa73e94c89b5f` |
| `keychron/Soul-Keychron-K8-HE-ANSI-v2.19.bin` | Keychron K8 HE ANSI | 2.19 | 95900 | 35172 | 9476 | `459bbb4dd38ace537a314e034bc8f4eb73ae0daa9d3f16d9cbac920164034073` |
| `keychron/Soul-Keychron-K8-HE-ISO-v2.19.bin` | Keychron K8 HE ISO | 2.19 | 95912 | 35160 | 9124 | `408bc3d315364e8f3c86311f39d7ab0069bfaed31248c0a7f8b80e80fe417e3b` |
| `keychron/Soul-Keychron-K8-HE-JIS-v2.19.bin` | Keychron K8 HE JIS | 2.19 | 95976 | 35096 | 7980 | `b36c581302ddf160f539f86a62b3675cf49f5928fdad931bd1c7197fea8edf86` |
| `keychron/Soul-Keychron-Q0-HE-v2.19.bin` | Keychron Q0 HE | 2.19 | 88136 | 42936 | 31452 | `6c9e02b30147338780ae1345ef3af8e02a14f7e5a19c16e2dd28784bc26faf1b` |
| `keychron/Soul-Keychron-Q12-HE-ANSI-v2.19.bin` | Keychron Q12 HE ANSI | 2.19 | 94736 | 36336 | 4428 | `bf2897b16e0af95732baa3052e8ae13dac433f90a1f5b3eeb744ac46f1c30056` |
| `keychron/Soul-Keychron-Q12-HE-ISO-v2.19.bin` | Keychron Q12 HE ISO | 2.19 | 94740 | 36332 | 4076 | `a31e5afcc3949f1a93de4455d27811cfbfe3c5d827ba71e1d639f6bd5d33d12b` |
| `keychron/Soul-Keychron-Q1-HE-ANSI-v2.19.bin` | Keychron Q1 HE ANSI | 2.19 | 95952 | 35120 | 11356 | `c4ac7829628f37141f0c8138096541fcb9ac257655c45839290b1145da3be1e4` |
| `keychron/Soul-Keychron-Q1-HE-ISO-v2.19.bin` | Keychron Q1 HE ISO | 2.19 | 96060 | 35012 | 10964 | `26f2cd17051109a41bc76b686b0089c98dedc752d5c5d54cc5b0501e3711ec58` |
| `keychron/Soul-Keychron-Q1-HE-JIS-v2.19.bin` | Keychron Q1 HE JIS | 2.19 | 96056 | 35016 | 9860 | `017a4277d13034b2701a50164b827a9ef102dbb27b65c0c36c1710be35d79eca` |
| `keychron/Soul-Keychron-Q2-HE-ANSI-v2.19.bin` | Keychron Q2 HE ANSI | 2.19 | 95908 | 35164 | 16820 | `4903dbb1124625df50ef9878f259a729accc3657c57761e40e503ba1b7bdeea0` |
| `keychron/Soul-Keychron-Q3-HE-ANSI-v2.19.bin` | Keychron Q3 HE ANSI | 2.19 | 96028 | 35044 | 9124 | `28d43f3ecc3b87a50ca6cfc5080df64cd75b353e97aae2202bda798b2b475500` |
| `keychron/Soul-Keychron-Q3-HE-ISO-v2.19.bin` | Keychron Q3 HE ISO | 2.19 | 96072 | 35000 | 8708 | `4cf2c49430a86c247d0e33edc384e16b48c324c26419c7b51f84da8325316ab2` |
| `keychron/Soul-Keychron-Q3-HE-JIS-v2.19.bin` | Keychron Q3 HE JIS | 2.19 | 96112 | 34960 | 7620 | `54555596da46a6ddc3fbf40f123071cab45c1f3fa9804e56b8ce70463eb502cf` |
| `keychron/Soul-Keychron-Q4-HE-ANSI-v2.19.bin` | Keychron Q4 HE ANSI | 2.19 | 95608 | 35464 | 19108 | `309bdc4a2f7a2366742c7a079c0bed3d3de07b10cb06a8a05f698676b2d704b4` |
| `keychron/Soul-Keychron-Q5-HE-ANSI-v2.19.bin` | Keychron Q5 HE ANSI | 2.19 | 94732 | 36340 | 4796 | `923b2e2c7c3b60de0e51c1a110bf54234dac2be95a26bc148f421296e1c37ed2` |
| `keychron/Soul-Keychron-Q5-HE-ISO-v2.19.bin` | Keychron Q5 HE ISO | 2.19 | 94740 | 36332 | 4428 | `3dd52cb06ae122b9be99241554065de7fd98df8261231f5394347b8e116089fa` |
| `keychron/Soul-Keychron-Q5-HE-JIS-v2.19.bin` | Keychron Q5 HE JIS | 2.19 | 94748 | 36324 | 3348 | `f06c91054c9a200bd3d585ff130becf3831a57ec243acb9f373c280f6e58fec7` |
| `keychron/Soul-Keychron-Q6-HE-ANSI-v2.19.bin` | Keychron Q6 HE ANSI | 2.19 | 94916 | 36156 | 4100 | `d7b5fc92fffe204dc7b540fed75c70b1a77622c760d802c90975e4bdc1502e31` |
| `keychron/Soul-Keychron-Q6-HE-ISO-v2.19.bin` | Keychron Q6 HE ISO | 2.19 | 94904 | 36168 | 3764 | `c3b6c0504a1d9a24f7c9ae51dc68632cb44c53306354539fa088d086b0ab6378` |
| `keychron/Soul-Keychron-Q6-HE-JIS-v2.19.bin` | Keychron Q6 HE JIS | 2.19 | 94488 | 36584 | 3580 | `643417bb16509130b74b06c04993b5f47fa7853d43d4e8df07e618e923d1cce7` |
| `keychron/Soul-Keychron-L1-HE-ANSI-v2.19.bin` | Lemokey L1 HE ANSI | 2.19 | 95788 | 35284 | 9860 | `fe52d31ebc0efd490d1ee08884870267b9dd7d5b4a9061132930ee1b3939c808` |
| `keychron/Soul-Keychron-P1-HE-ANSI-v2.19.bin` | Lemokey P1 HE ANSI | 2.19 | 95812 | 35260 | 11356 | `12a786441fba0ce1459b5bfc68b4d35f30c0056cc0a21313eb446de5684b62a6` |
| `keychron/Soul-Keychron-P1-HE-ISO-v2.19.bin` | Lemokey P1 HE ISO | 2.19 | 95900 | 35172 | 10964 | `fe9f9743b6303bb6e4a8196bbe719e2c54f8708fb926da22c6c06668c366c1f9` |
| `keychron/Soul-Keychron-P1-HE-JIS-v2.19.bin` | Lemokey P1 HE JIS | 2.19 | 95900 | 35172 | 9860 | `9032cc75f41785c6ce99f5cf6ef38c31e214295d67493dc429427a94806c2c58` |
| `keychron/Soul-Keychron-P2-HE-ANSI-v2.19.bin` | Lemokey P2 HE ANSI | 2.19 | 95676 | 35396 | 17340 | `0354124ea337019fa521afd54c9b9ed2b158604bd4fdd19b05254992961e69a2` |
| `keychron/Soul-Keychron-P3-HE-ANSI-v2.19.bin` | Lemokey P3 HE ANSI | 2.19 | 95760 | 35312 | 9476 | `7350b4b8ce0c01a62e58f94ba969e5cdc20974c2972a42ebc2ed760d4f810e2e` |
| `wooting/Soul-Wooting-80HE-v2.19.bin` | Wooting 80HE | 2.19 | 91904 | 399692 | 132856 | `43519ec1714c3efc932c154ac4feecdda2f66e7f74180b7926be9aeea74b491d` |
| `wooting/Soul-Wooting-60HEplus-v2.19.bin` | Wooting 60HE+ | 2.19 | 89600 | 143988 | 11984 | `ef65952b2fa5b3298ad3c61dece159a95c3c0cd6c324237a295bf166c58533ac` |
| `ch32v/Soul-CH32V-v1.22.0.bin` | WCH CH32V30x, 64 KB RAM | 1.22.0 | 149376 | 6272 | 3988 | `ed177c25e9396840bb192919c1d07ddf8ce97406f156767c0a4210cff923b8c7` |
| `ch32v/Soul-CH32V-96K-v1.22.0.bin` | WCH CH32V30x, 96 KB RAM | 1.22.0 | 137748 | 9708 | 19204 | `36744d137dc6e4e2f9db274e1c2a800764e7546f762c639d1d9a6fa175a24aa5` |
| `hpm/Soul-HPM-v1.22.0.bin` | HPMicro HPM5300, chip's own loader | 1.22.0 | 175104 | 825104 | 9224 | `6d6c60ec8e36b2a705ced208f9fe114564d27ce85db09e02e151db42a84f51ff` |
| `hpm/Soul-HPM-SparkLink-v1.22.0.bin` | HPMicro HPM5300, SparkLink loader | 1.22.0 | 163800 | 94952 | 9224 | `9e2577c81df8a399554bd0f42cc5b5dfe29c1201f87ee62534ab71ff8b384824` |
| `m480/Soul-M480-v1.22.0.bin` | Nuvoton M480 | 1.22.0 | 111136 | 101856 | 45628 | `7178c876ab5180c6cbf7ec5d88232c2f78fe0269318d3194b1af7a1b9229e6b1` |
| `nations/Soul-N32H-v1.22.0.bin` | Nations N32H48x | 1.22.0 | 116608 | 14464 | 61536 | `217a5d413ca54f2342dabedd81bdeac5d98e3fd6003362986766d1fb91c0bf5e` |
| `any/at32f405.bin` | Artery AT32F402 / AT32F405, any start address | 1.22.0 | 137460 | depends on the keyboard | 2408 | `530f9eac2808fa903b4997be3cb5c3cbfb154f3a2cbe9a63f47a705668108190` |
| `any/stm32f405.bin` | STM32F405 / F407, Geehy APM32F405 / F407, any start address | 1.22.0 | 115468 | depends on the keyboard | 43664 | `58ee8f7e73bdc127dd4283f28f5eb5524365272d88360754bb86d81d5830b890` |
| `any/stm32f401.bin` | STM32F401 / F411, any start address | 1.22.0 | 115108 | depends on the keyboard | 10960 | `729462e6cb6994904ade9f111918912a0434e0d9fe2e231459056c562438f001` |
| `any/gd32f303.bin` | GD32F303, any start address | 1.22.0 | 104336 | depends on the keyboard | 2380 | `b8d46f7a4f1df66e7661cca46e958dc248baf3d8902ffe7e533b42481957a8d3` |
| `any/n32g43x.bin` | N32G43x (N32G432 / N32G435), any start address | 1.22.0 | 95364 | depends on the keyboard | 2284 | `67df7c8dc8303aaf38f500ed465530dec33abf9ceb1387ba00acb6d8cb78d9eb` |
| `any/at32f405-small.bin` | Artery AT32F402 / AT32F405, any start address | 1.22.0 | 64840 | depends on the keyboard | 29520 | `d965813566be900f59cc4fd62f47f290112e6df73f335c10d5696dbfa93966a5` |
| `any/stm32f405-small.bin` | STM32F405 / F407, Geehy APM32F405 / F407, any start address | 1.22.0 | 64732 | depends on the keyboard | 50332 | `48744bae1d6c40c42d705f50f31ec5a18a8014f25d929e44617b600696a03cdf` |
| `any/stm32f401-small.bin` | STM32F401 / F411, any start address | 1.22.0 | 64164 | depends on the keyboard | 17628 | `7ecc1f0930db4d5c3f22160b44a6f4e03e90ff6daff6f7a2df423ac210dd0c29` |
| `any/gd32f303-small.bin` | GD32F303, any start address | 1.22.0 | 65248 | depends on the keyboard | 4568 | `ef17cbdf9e2212b384092948aa83a672b55a49cdc13ecc453447df3495797278` |
| `any/n32g43x-small.bin` | N32G43x (N32G432 / N32G435), any start address | 1.22.0 | 64384 | depends on the keyboard | 3280 | `a8587e9c1cc671963f415fc4cbdeba53c94c5cb5c29903d5346517f17740d641` |
| `any/soul-ch32v.bin` | ch32v30x, starts at 0x08000000 | 1.22.0 | 149376 | 6272 | 3988 | `ed177c25e9396840bb192919c1d07ddf8ce97406f156767c0a4210cff923b8c7` |
| `any/soul-ch32v-96k.bin` | ch32v30x, starts at 0x08000000 | 1.22.0 | 137748 | 9708 | 19204 | `36744d137dc6e4e2f9db274e1c2a800764e7546f762c639d1d9a6fa175a24aa5` |
| `any/soul-ch32v-xsyd.bin` | ch32v30x, starts at 0x08004000 | 1.22.0 | 137160 | 2104 | 3988 | `c8ce7f9e3b086eddbb0f8ee165ac008fe87460f6cd288c30c4b1c1b7787b8c58` |
| `any/soul-ch32v-mchose.bin` | ch32v30x, starts at 0x08005000 | 1.22.0 | 132848 | 2320 | 3988 | `964b7b0cab632f6cf99c3df2aa651d6dab9d254105eb1f6b9e374fb3d18ed200` |
| `any/soul-hpm.bin` | hpm5300, starts at 0x80003000 | 1.22.0 | 175104 | 825104 | 9224 | `6d6c60ec8e36b2a705ced208f9fe114564d27ce85db09e02e151db42a84f51ff` |
| `any/soul-hpm-sparklink.bin` | hpm5300, starts at 0x80021000 | 1.22.0 | 163800 | 94952 | 9224 | `9e2577c81df8a399554bd0f42cc5b5dfe29c1201f87ee62534ab71ff8b384824` |
| `any/soul-n32h.bin` | n32h48x, starts at 0x08008000 | 1.22.0 | 116608 | 14464 | 61536 | `217a5d413ca54f2342dabedd81bdeac5d98e3fd6003362986766d1fb91c0bf5e` |
| `any/soul-m480.bin` | m480, starts at 0x00000000 | 1.22.0 | 111136 | 101856 | 45628 | `7178c876ab5180c6cbf7ec5d88232c2f78fe0269318d3194b1af7a1b9229e6b1` |
| `any/soul-ch58x.bin` | ch584, starts at 0x00005000 | 1.22.0 | 134896 | 188688 | 4192 | `9f875a7e6d5af3fc8690d95b51a68dcbf5b71e21b1d3c08a92b08465da2e48e5` |
| `any/soul-ch58x-hs.bin` | ch585, starts at 0x00005000 | 1.22.0 | 136880 | 186704 | 3080 | `6835555d04fc1660e15fbbe8a8df5601d4bf050b6474b6f9dc609bacd3d8a085` |
