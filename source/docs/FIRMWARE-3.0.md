# The Soul firmware files in Soul HE 3.0

Made by `tools/build_all.py`; don't edit. The versions come from `tools/fwversions.py`.

- Soul 2.19: boards whose wiring is built in or read from their stock firmware.
- Soul AT32 1.22.0: the key finder learns the wiring. The same version number on every chip.
- Checksums, start addresses and the room left are checked for each file. That says the file is whole, not that a keyboard has run it: see `NOT-TESTED.md`.
- "Free" is what is left for the program in flash, and in RAM for the stack.

Compilers: arm-none-eabi-gcc (15:13.2.rel1-2) 13.2.1 20231009; riscv-none-elf-gcc (xPack GNU RISC-V Embedded GCC x86_64) 14.2.0.
The same sources and compilers give the same bytes: `python3 tools/build_all.py --deps DIR --check` compares.

| File (in app/firmware) | For | Version | Bytes | Flash free | RAM free | SHA-256 |
|---|---|---|---|---|---|---|
| `Soul68HE-v2.19.bin` | MAD68 HE Limited | 2.19 | 121958 | 664492 | 67308 | `197a9eea2e1f29b58d30f9c205de2479b273eef78c937af21d4b210dbf0c63c2` |
| `soul-v1/soul-v1-k56.bin` | MadLions V1 boards, 56 keys | 2.19 | 121262 | 665188 | 73388 | `d4ca0b08e546b0f7aa6ca6c7c482bfa9d0829575103d3fdb3e29fb7af97828ed` |
| `soul-v1/soul-v1-k57.bin` | MadLions V1 boards, 57 keys | 2.19 | 121426 | 665024 | 72812 | `4fe31160b9e3819c928ffea60559240139dd52022966f3e5781977c63c4470cb` |
| `soul-v1/soul-v1-k58.bin` | MadLions V1 boards, 58 keys | 2.19 | 121210 | 665240 | 72324 | `80783b86771aaa380c2003718fa1eade7ba0ce97c21de8c339e5e4dff7ce9e6e` |
| `soul-v1/soul-v1-k59.bin` | MadLions V1 boards, 59 keys | 2.19 | 121422 | 665028 | 71788 | `3708d1c68e3c5929b8639ffeade0056743e0886b51b367707c9579d596525191` |
| `soul-v1/soul-v1-k60.bin` | MadLions V1 boards, 60 keys | 2.19 | 121330 | 665120 | 71308 | `bbb3133bc2920dede10037230bab3292bf936a4eec69182fc960b45150bd0ab5` |
| `soul-v1/soul-v1-k61.bin` | MadLions V1 boards, 61 keys | 2.19 | 121366 | 665084 | 70748 | `6a234489b2a688745ebda851aec79266df3b569f31d287c93566da008fa576e9` |
| `soul-v1/soul-v1-k62.bin` | MadLions V1 boards, 62 keys | 2.19 | 121186 | 665264 | 70260 | `b2a5a6063be79cda977c2d6bed1416802627b7bd05d74f48d18c4f8e27efcbd7` |
| `soul-v1/soul-v1-k63.bin` | MadLions V1 boards, 63 keys | 2.19 | 121286 | 665164 | 69716 | `4b641f348e413a2f6f25452fb304b14c99487f2c87f54501a6364465b714ebb5` |
| `soul-v1/soul-v1-k64.bin` | MadLions V1 boards, 64 keys | 2.19 | 121146 | 665304 | 69244 | `2745005e81ccd03b5f87c46d18b285bcba4168438d4edc2f29d6591660b18f7d` |
| `soul-v1/soul-v1-k65.bin` | MadLions V1 boards, 65 keys | 2.19 | 121310 | 665140 | 68612 | `7474d10ce4b22bf2e316d2f1391eb3cbf1c2261c043cf50b2e61d099c4c00a5d` |
| `soul-v1/soul-v1-k66.bin` | MadLions V1 boards, 66 keys | 2.19 | 121146 | 665304 | 68124 | `e66b6e96c3fcecfd93c2e9ffa2162f1969b9a9aa6a050c273b9a1d98dc30ea88` |
| `soul-v1/soul-v1-k67.bin` | MadLions V1 boards, 67 keys | 2.19 | 121330 | 665120 | 67588 | `63b800b3559ac5b14dcf6620169ca8387c7f963c2a1dbcc8dfed218bf6f54e96` |
| `soul-v1/soul-v1-k68.bin` | MadLions V1 boards, 68 keys | 2.19 | 121298 | 665152 | 67100 | `fb55e3e931941bfc83fc48c33199a9717bc6e3e6d08029da0c81e617419254da` |
| `soul-v1/soul-v1-k69.bin` | MadLions V1 boards, 69 keys | 2.19 | 121382 | 665068 | 66540 | `fd9fee99c7da16566c85515c4cbd9d1e27d8b0c6aef8e2f49de02de8d16d912f` |
| `soul-v1/soul-v1-k70.bin` | MadLions V1 boards, 70 keys | 2.19 | 121306 | 665144 | 66060 | `477ef259c70b61f6f2442f6ce94b5bd8e5542d61cc6d9694abf55c0ad5ddfa08` |
| `soul-v1/soul-v1-k71.bin` | MadLions V1 boards, 71 keys | 2.19 | 121350 | 665100 | 65516 | `0c804bf8c545f2d5f0effc5fe85d13b916dfed2d17fb9d9048f05c3217482352` |
| `soul-v1/soul-v1-k72.bin` | MadLions V1 boards, 72 keys | 2.19 | 121282 | 665168 | 65036 | `3904c8da2b1df5debd5516075d2494791d49347fa144f0ad0c3156b0de598d75` |
| `soul-v1/soul-v1-k73.bin` | MadLions V1 boards, 73 keys | 2.19 | 121382 | 665068 | 64468 | `b5ad235b5315a5aac5e828faf3398ddb632e2eee25c87144f1945e593314e38b` |
| `soul-v1/soul-v1-k74.bin` | MadLions V1 boards, 74 keys | 2.19 | 121162 | 665288 | 63988 | `010662acd7657aeddc8ed37c82fa1ba8ff33f35c74ba0e7a2bd0e3ba1865d425` |
| `soul-v1/soul-v1-k75.bin` | MadLions V1 boards, 75 keys | 2.19 | 121362 | 665088 | 63444 | `93384b02d97dc0832012bb9a61a2fc1b47661eace423037a966c942e032c6f7b` |
| `soul-at32/Soul-AT32-v1.22.0.bin` | Any AT32F405, chip's recovery mode | 1.22.0 | 85044 | 3020 | 24884 | `8b9db6d5160aac1786cc6a1700630cf9bfdffcd1b5d2d32f33f230d03ea83007` |
| `soul-at32/Soul-AT32-setup-v1.22.0.bin` | Any AT32F405, recovery mode, with the key finder | 1.22.0 | 82788 | 5276 | 24924 | `5ba3f7e7bf9e42f853554ea7b3192e1e4315ef625d2585822ce322fb68572f36` |
| `soul-at32/Soul-AT32-ML2-v1.22.0.bin` | MadLions V2 updater | 1.22.0 | 128632 | 392 | 2952 | `7bb0b7b1e5b8451d413fc27146d7bad7e2c3f2432abed5bc60693ae33f283f3e` |
| `soul-at32/Soul-AT32-ML2-setup-v1.22.0.bin` | MadLions V2 updater, with the key finder | 1.22.0 | 124524 | 4500 | 2992 | `820bcc841d5e0f6968e55afea5bdc684aef3815ccd4601d3e7cc939bea87f100` |
| `soul-at32/Soul-AT32-ML2-test-v1.22.0.bin` | MadLions V2 updater, start-up test | 1.22.0 | 117944 | 11080 | 4632 | `c2b24331bcc930fc1446bf704c97f1beff2ebd08ea3c9c8df88adde77c8d115e` |
| `soul-at32/Soul-AT32-RY-v1.22.0.bin` | RongYuan updater | 1.22.0 | 142824 | 536 | 3520 | `7b29e2058e0b969c299f363d9874efd21f987dc376719d2481608b822b81274a` |
| `soul-at32/Soul-AT32-W669-v1.22.0.bin` | Witmod W669 updater | 1.22.0 | 119724 | 1148 | 7952 | `b3f8dd0d7c720da7c31d05c1cc2867068df9df584e62c03dd276b67b7ebaff45` |
| `soul-at32/Soul-AT32-W669-setup-v1.22.0.bin` | Witmod W669 updater, with the key finder | 1.22.0 | 116848 | 4904 | 8000 | `27d91f38fdac6b22532ae93817b9b3a6593c8d121337f02046735a83f8e33ba8` |
| `nuphy/Soul-NuPhy-Air75HE-v2.19.bin` | NuPhy Air75 HE | 2.19 | 112704 | 111840 | 33840 | `0a5db126219914ee04df5af5dee11c884c649e2a692fb6c8b11e729a996109b3` |
| `keychron/Soul-Keychron-K10-HE-ANSI-v2.19.bin` | Keychron K10 HE ANSI | 2.19 | 93024 | 38048 | 4476 | `12297ffaf24a635f1b5f918017b5b8548dadc1cf228f0577ce5ed285544e9623` |
| `keychron/Soul-Keychron-K10-HE-ISO-v2.19.bin` | Keychron K10 HE ISO | 2.19 | 93080 | 37992 | 4084 | `786083b0889d08fe29ded5b5cd94118671701dd9da095c769d63e71dd8ca56aa` |
| `keychron/Soul-Keychron-K2-HE-ANSI-v2.19.bin` | Keychron K2 HE ANSI | 2.19 | 94248 | 36824 | 11036 | `6f41c308291e6420e0f205fbbaf81dcf84058373b9d7aab4c69d0bdaf6d8a67b` |
| `keychron/Soul-Keychron-K2-HE-ISO-v2.19.bin` | Keychron K2 HE ISO | 2.19 | 94308 | 36764 | 10636 | `0e52fa676cc073d0b6862b8cb9c79226a6943588b905197b226db30a569b332c` |
| `keychron/Soul-Keychron-K2-HE-JIS-v2.19.bin` | Keychron K2 HE JIS | 2.19 | 94292 | 36780 | 9900 | `6824d944ba4baef8818ae57b2d9330d87d9ca0a3a40482d9fd262e63f00eb617` |
| `keychron/Soul-Keychron-K4-HE-ANSI-v2.19.bin` | Keychron K4 HE ANSI | 2.19 | 92936 | 38136 | 5956 | `c8e1d1a3cdd07a1d5a2f7d6e8ae5d2b422e13cf32c1c1d705f555590659bf318` |
| `keychron/Soul-Keychron-K4-HE-ISO-v2.19.bin` | Keychron K4 HE ISO | 2.19 | 92952 | 38120 | 5556 | `305691b3c9759c8c17c954d9d2d6952062fb7ad9a92e033f15d651cc8fdd7f8b` |
| `keychron/Soul-Keychron-K4-HE-JIS-v2.19.bin` | Keychron K4 HE JIS | 2.19 | 92984 | 38088 | 4844 | `e90b0f7a8ba93460329026a58957194b5edd72fb08de92f26327f473b75d9721` |
| `keychron/Soul-Keychron-K6-HE-ANSI-v2.19.bin` | Keychron K6 HE ANSI | 2.19 | 94208 | 36864 | 16876 | `3b52749a4c60eb524f6181641e530fcceb9ea4d4f9f11ddc752944422ffac63c` |
| `keychron/Soul-Keychron-K8-HE-ANSI-v2.19.bin` | Keychron K8 HE ANSI | 2.19 | 94284 | 36788 | 9900 | `9c3e5055839ab78b70944bf8c252f0784aea72525f5b6bd03a12912dd9cdef07` |
| `keychron/Soul-Keychron-K8-HE-ISO-v2.19.bin` | Keychron K8 HE ISO | 2.19 | 94304 | 36768 | 9540 | `392b2f35b41eb1a9f0512131cda02f4fe41d9d233e7af248d84f7417bf2d9622` |
| `keychron/Soul-Keychron-K8-HE-JIS-v2.19.bin` | Keychron K8 HE JIS | 2.19 | 94368 | 36704 | 8396 | `f7b5e9f5441db34c6a4198c85dc4a2d83f72c18c14bf369a842e3f6a7574d0a6` |
| `keychron/Soul-Keychron-Q0-HE-v2.19.bin` | Keychron Q0 HE | 2.19 | 86520 | 44552 | 31868 | `0dce5907444867c6ed5c3974ab3de4c850882e7337cde3bc9cab167c0a9dabb5` |
| `keychron/Soul-Keychron-Q12-HE-ANSI-v2.19.bin` | Keychron Q12 HE ANSI | 2.19 | 93120 | 37952 | 4844 | `97cacd18d4a1ab4b9c3efc38233d007c262c603732e860dbcf6c030ff229e5ea` |
| `keychron/Soul-Keychron-Q12-HE-ISO-v2.19.bin` | Keychron Q12 HE ISO | 2.19 | 93132 | 37940 | 4492 | `f5f8e54f373783e079b28e4f0fe3f94a90f77aa03e6c8d1169847fb1b325742f` |
| `keychron/Soul-Keychron-Q1-HE-ANSI-v2.19.bin` | Keychron Q1 HE ANSI | 2.19 | 94344 | 36728 | 11772 | `21661fb5a13dabebbac493ef96c6a8795d0ba9a9a082c9e59ed995bd8a4e7c7f` |
| `keychron/Soul-Keychron-Q1-HE-ISO-v2.19.bin` | Keychron Q1 HE ISO | 2.19 | 94452 | 36620 | 11388 | `0e1ab6b890c7a7fa41901f32c92df1034c0473975573bc88121c21ccac1f8eb8` |
| `keychron/Soul-Keychron-Q1-HE-JIS-v2.19.bin` | Keychron Q1 HE JIS | 2.19 | 94456 | 36616 | 10276 | `34fb3397906c743a5d08de36962fe503899f0c6600b6e4c9d48450a549af568a` |
| `keychron/Soul-Keychron-Q2-HE-ANSI-v2.19.bin` | Keychron Q2 HE ANSI | 2.19 | 94300 | 36772 | 17244 | `7e8da663fb63ddc07a37ed1b3137b45d4c3168b39cc67379ee0f7ec3cbc09ffc` |
| `keychron/Soul-Keychron-Q3-HE-ANSI-v2.19.bin` | Keychron Q3 HE ANSI | 2.19 | 94412 | 36660 | 9540 | `6a2f9a6bc6b31adc7310c55f41b435091a6a443e78fe1de8b71d3517fadd0590` |
| `keychron/Soul-Keychron-Q3-HE-ISO-v2.19.bin` | Keychron Q3 HE ISO | 2.19 | 94456 | 36616 | 9124 | `9629df6dc4a81179611adf7925896119fd62d201b14b7f37d3b33f2e58a8469b` |
| `keychron/Soul-Keychron-Q3-HE-JIS-v2.19.bin` | Keychron Q3 HE JIS | 2.19 | 94496 | 36576 | 8036 | `a6209bd3fed842b8f228fe7b152e53520c5f01f656e609f2d26c36686b25cb79` |
| `keychron/Soul-Keychron-Q4-HE-ANSI-v2.19.bin` | Keychron Q4 HE ANSI | 2.19 | 94000 | 37072 | 19524 | `27cdc233301d4155e18f78482655c4a401eaf8be4418da9d87139babbc4b6845` |
| `keychron/Soul-Keychron-Q5-HE-ANSI-v2.19.bin` | Keychron Q5 HE ANSI | 2.19 | 93124 | 37948 | 5212 | `77bc93ea9e9acdc70b6b1536ee8ebb1fabf3c14bd759f4f0e268550711381520` |
| `keychron/Soul-Keychron-Q5-HE-ISO-v2.19.bin` | Keychron Q5 HE ISO | 2.19 | 93124 | 37948 | 4844 | `c1734fff005e7ba31d9b77032f8caf99a62cd0aaf376fef001d3d0edb08791e2` |
| `keychron/Soul-Keychron-Q5-HE-JIS-v2.19.bin` | Keychron Q5 HE JIS | 2.19 | 93140 | 37932 | 3764 | `9b51062a9ab347518f3e6ce0677fe8a8a85202be7e67a05cffa02405f9563654` |
| `keychron/Soul-Keychron-Q6-HE-ANSI-v2.19.bin` | Keychron Q6 HE ANSI | 2.19 | 93300 | 37772 | 4516 | `13d3781ecc4bb72950984d5399fa7f8b0bdf76623a42284159a5cda2db3186ef` |
| `keychron/Soul-Keychron-Q6-HE-ISO-v2.19.bin` | Keychron Q6 HE ISO | 2.19 | 93296 | 37776 | 4180 | `06bb544aabec07092259ad9e7aacc63122a8491d3f34bcb37cd0de315b8b2425` |
| `keychron/Soul-Keychron-Q6-HE-JIS-v2.19.bin` | Keychron Q6 HE JIS | 2.19 | 92872 | 38200 | 3996 | `49530521206bd92015483c1e1039dfc16ed3d5d7efe51a3e8c2b9feb81aacb13` |
| `keychron/Soul-Keychron-L1-HE-ANSI-v2.19.bin` | Lemokey L1 HE ANSI | 2.19 | 94188 | 36884 | 10276 | `bc3ba025dc22668168e87ead9afa5a09fffcddb74fd4e9a73cdcd9f98874f8a3` |
| `keychron/Soul-Keychron-P1-HE-ANSI-v2.19.bin` | Lemokey P1 HE ANSI | 2.19 | 94212 | 36860 | 11772 | `8345415244e61912284afd2ac6b6ec496e647d038906cac8f3c346fa3c28e60b` |
| `keychron/Soul-Keychron-P1-HE-ISO-v2.19.bin` | Lemokey P1 HE ISO | 2.19 | 94292 | 36780 | 11388 | `c0601684a0a7d0b00c904bce2c1116d4764261ec38e887cc55f12c771e059e17` |
| `keychron/Soul-Keychron-P1-HE-JIS-v2.19.bin` | Lemokey P1 HE JIS | 2.19 | 94300 | 36772 | 10276 | `d7f071487248a6677fdcd95a850b4a20cc3469937180d3b79b2e530b14880700` |
| `keychron/Soul-Keychron-P2-HE-ANSI-v2.19.bin` | Lemokey P2 HE ANSI | 2.19 | 94068 | 37004 | 17756 | `98893ebf8afb9db940f1055eb4eda488ba2708d05ea5d31608e3d48316edfd2b` |
| `keychron/Soul-Keychron-P3-HE-ANSI-v2.19.bin` | Lemokey P3 HE ANSI | 2.19 | 94152 | 36920 | 9900 | `b38d390c3a1009e1ef7e69b8eae00d66b4a775db737fc2f8dd21080eb14a96c4` |
| `wooting/Soul-Wooting-80HE-v2.19.bin` | Wooting 80HE | 2.19 | 90368 | 401280 | 133272 | `1cca68842dd79477b370a76a296f34990d513bae83af68b93ed42e0ebc744448` |
| `wooting/Soul-Wooting-60HEplus-v2.19.bin` | Wooting 60HE+ | 2.19 | 88064 | 145592 | 12400 | `f34f90539684a50dc7681e68c4f2a6fee80455326c89fe980003585e6bdd695b` |
| `ch32v/Soul-CH32V-v1.22.0.bin` | WCH CH32V30x, 64 KB RAM | 1.22.0 | 149216 | 6432 | 3988 | `eb2cf07857e3f0e9ecfed879991089b72d300729cd06c647b9cac0d9cd5ce7e8` |
| `ch32v/Soul-CH32V-96K-v1.22.0.bin` | WCH CH32V30x, 96 KB RAM | 1.22.0 | 137588 | 9868 | 19204 | `ebe6e2d3252f15f6617c4addc8fa1be6fb53555be85da6f51b6626995483b491` |
| `hpm/Soul-HPM-v1.22.0.bin` | HPMicro HPM5300, chip's own loader | 1.22.0 | 172800 | 827320 | 9224 | `116baac60096bf7d950c8a340f8aef3fbe7eaf12d5e1423d34d4e1de8fb4ff44` |
| `hpm/Soul-HPM-SparkLink-v1.22.0.bin` | HPMicro HPM5300, SparkLink loader | 1.22.0 | 161592 | 97160 | 9224 | `0517a21000264e76a0c7d424c9caa760f5b673365d895babe0c3a3876f228c7c` |
| `m480/Soul-M480-v1.22.0.bin` | Nuvoton M480 | 1.22.0 | 109532 | 103460 | 46048 | `efaa765b1b12844ed942efd6c6964f16661d95c776272c5732330c4128ecb65d` |
| `nations/Soul-N32H-v1.22.0.bin` | Nations N32H48x | 1.22.0 | 114276 | 16796 | 61952 | `1f7572a2807985c48dc54cffd5b9565128013dd07f292c12a964400ae2cd0521` |
| `any/at32f405.bin` | Artery AT32F402 / AT32F405, any start address | 1.22.0 | 138660 | depends on the keyboard | 2816 | `fc2f61493f1c7b7f0e6c486266587f6a5160eabcbb09634a2e90aaf752bf215c` |
| `any/stm32f405.bin` | STM32F405 / F407, Geehy APM32F405 / F407, any start address | 1.22.0 | 113820 | depends on the keyboard | 44080 | `01511c006f455c721a68ed6a2fb9b94310a20541e8a2e6262710fd6b15d025c4` |
| `any/stm32f401.bin` | STM32F401 / F411, any start address | 1.22.0 | 113460 | depends on the keyboard | 11376 | `951f9496c9d3287b86a65ae9ab76478e85499e1eb82a7766497d2097a913f536` |
| `any/gd32f303.bin` | GD32F303, any start address | 1.22.0 | 104204 | depends on the keyboard | 2380 | `d6f4f67d1d4efe24e49699b7fcb746c897e7905bbaba119465347e73fe02ef63` |
| `any/n32g43x.bin` | N32G43x (N32G432 / N32G435), any start address | 1.22.0 | 95272 | depends on the keyboard | 2284 | `3a216d5784ae8bb706d9132ee30a41619e8e4defd378dad6fa9f75fcd0f574f4` |
| `any/at32f405-small.bin` | Artery AT32F402 / AT32F405, any start address | 1.22.0 | 64816 | depends on the keyboard | 29520 | `97d9488e3d5925c1b1f88a2031ed4ec9e4f853d88e0f57b5e3474b8e2ee38781` |
| `any/stm32f405-small.bin` | STM32F405 / F407, Geehy APM32F405 / F407, any start address | 1.22.0 | 64540 | depends on the keyboard | 50332 | `2b48d1ae32bfe1542d544b5aad477ac7d0e0f5308f690552f682ceef06888f68` |
| `any/stm32f401-small.bin` | STM32F401 / F411, any start address | 1.22.0 | 63988 | depends on the keyboard | 17628 | `ba1b45b7a9852bf0401415271fd1e7b81bfffef948fdd85b0cfac758b453510d` |
| `any/gd32f303-small.bin` | GD32F303, any start address | 1.22.0 | 65064 | depends on the keyboard | 4568 | `00825f0012ac2efcfca549ecd0a7b427999cb38482c0ee17e7334666aeba647a` |
| `any/n32g43x-small.bin` | N32G43x (N32G432 / N32G435), any start address | 1.22.0 | 64240 | depends on the keyboard | 3280 | `c5a8bc372889dd12efd0246166742ebb5fdb2452fa9a0fd5ab7a400957fdf06a` |
| `any/soul-ch32v.bin` | ch32v30x, starts at 0x08000000 | 1.22.0 | 149216 | 6432 | 3988 | `eb2cf07857e3f0e9ecfed879991089b72d300729cd06c647b9cac0d9cd5ce7e8` |
| `any/soul-ch32v-96k.bin` | ch32v30x, starts at 0x08000000 | 1.22.0 | 137588 | 9868 | 19204 | `ebe6e2d3252f15f6617c4addc8fa1be6fb53555be85da6f51b6626995483b491` |
| `any/soul-ch32v-xsyd.bin` | ch32v30x, starts at 0x08004000 | 1.22.0 | 137000 | 2264 | 3988 | `6c47880975a19f1d61455ed1e9394c133eaa2711581727918587c564100df7a3` |
| `any/soul-ch32v-mchose.bin` | ch32v30x, starts at 0x08005000 | 1.22.0 | 134888 | 280 | 3988 | `653511cb71fab80ad531667a778e77f5381375f6d5070fc06734c2adce93dba2` |
| `any/soul-hpm.bin` | hpm5300, starts at 0x80003000 | 1.22.0 | 172800 | 827320 | 9224 | `116baac60096bf7d950c8a340f8aef3fbe7eaf12d5e1423d34d4e1de8fb4ff44` |
| `any/soul-hpm-sparklink.bin` | hpm5300, starts at 0x80021000 | 1.22.0 | 161592 | 97160 | 9224 | `0517a21000264e76a0c7d424c9caa760f5b673365d895babe0c3a3876f228c7c` |
| `any/soul-n32h.bin` | n32h48x, starts at 0x08008000 | 1.22.0 | 114276 | 16796 | 61952 | `1f7572a2807985c48dc54cffd5b9565128013dd07f292c12a964400ae2cd0521` |
| `any/soul-m480.bin` | m480, starts at 0x00000000 | 1.22.0 | 109532 | 103460 | 46048 | `efaa765b1b12844ed942efd6c6964f16661d95c776272c5732330c4128ecb65d` |
| `any/soul-ch58x.bin` | ch584, starts at 0x00005000 | 1.22.0 | 132688 | 190896 | 4608 | `396d2e44028b4635f5a4e296cc6287846d9e29c344b1dac46761c97066c40a9e` |
| `any/soul-ch58x-hs.bin` | ch585, starts at 0x00005000 | 1.22.0 | 136760 | 186824 | 3080 | `92c75be636e32474e97fee3c01433c37e7983b3501b6dba23b7d4b1560d45c2d` |
