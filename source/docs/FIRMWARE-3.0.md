# The Soul firmware files in Soul HE 3.0

Made by `tools/build_all.py`; don't edit. The versions come from `tools/fwversions.py`.

- Soul 2.18: boards whose wiring is built in or read from their stock firmware.
- Soul AT32 1.21.0: the key finder learns the wiring. The same version number on every chip, except a build that moved on alone (soul-n32h: 1.21.1).
- Checksums, start addresses and the room left are checked for each file. That says the file is whole, not that a keyboard has run it: see `NOT-TESTED.md`.
- "Free" is what is left for the program in flash, and in RAM for the stack.

Compilers: arm-none-eabi-gcc (15:13.2.rel1-2) 13.2.1 20231009; riscv-none-elf-gcc (xPack GNU RISC-V Embedded GCC x86_64) 14.2.0.
The same sources and compilers give the same bytes: `python3 tools/build_all.py --deps DIR --check` compares.

| File (in app/firmware) | For | Version | Bytes | Flash free | RAM free | SHA-256 |
|---|---|---|---|---|---|---|
| `Soul68HE-v2.18.bin` | MAD68 HE Limited | 2.18 | 121558 | 664892 | 67308 | `34f5e416e12e6158a34a777295050c3224400157e3ed072cf1a5a289526f109a` |
| `soul-v1/soul-v1-k56.bin` | MadLions V1 boards, 56 keys | 2.18 | 120862 | 665588 | 73388 | `37345a8260fab76328fd8bb44e4f9bcf7c8db3bef477951027a592694b0c0848` |
| `soul-v1/soul-v1-k57.bin` | MadLions V1 boards, 57 keys | 2.18 | 121026 | 665424 | 72812 | `2b7cefa4816ec4758cc78cec37d61c49c50aa8e4791f4c930a89e580373dd524` |
| `soul-v1/soul-v1-k58.bin` | MadLions V1 boards, 58 keys | 2.18 | 120810 | 665640 | 72324 | `b5323297e206f09eb9d396f041199d8877ad217f6e4303a87ff8d81844265ee8` |
| `soul-v1/soul-v1-k59.bin` | MadLions V1 boards, 59 keys | 2.18 | 121030 | 665420 | 71788 | `84ffe7a0df23f378278e65df0a6b0c775c1bd36674da636350511dcc3455c578` |
| `soul-v1/soul-v1-k60.bin` | MadLions V1 boards, 60 keys | 2.18 | 120938 | 665512 | 71308 | `7f3e90fc0f86dfed58002b38d68242f83e0086e891ff700db06048ea97a5995c` |
| `soul-v1/soul-v1-k61.bin` | MadLions V1 boards, 61 keys | 2.18 | 120966 | 665484 | 70748 | `79ce9037476f869aceaeb02c881ff6f638e2ffdf650491bb49ec346a1b4066bf` |
| `soul-v1/soul-v1-k62.bin` | MadLions V1 boards, 62 keys | 2.18 | 120786 | 665664 | 70260 | `b6a90371e96e3187f8ec5a188987cc737ee0899962f488cf965724fed2b3117c` |
| `soul-v1/soul-v1-k63.bin` | MadLions V1 boards, 63 keys | 2.18 | 120886 | 665564 | 69716 | `aa1d623d72a11fb45639dcaee8ee92da9f7237cf75a037fefd17c71989656d86` |
| `soul-v1/soul-v1-k64.bin` | MadLions V1 boards, 64 keys | 2.18 | 120754 | 665696 | 69244 | `9601961bed7e9f99a7538f62d7a0a4695365e0bf0b09f6bda57c27d1036a87a8` |
| `soul-v1/soul-v1-k65.bin` | MadLions V1 boards, 65 keys | 2.18 | 120910 | 665540 | 68612 | `06d15564fba2c8ee64b0df6d21dd4c084c445375927cfaf5e23556f027e3e952` |
| `soul-v1/soul-v1-k66.bin` | MadLions V1 boards, 66 keys | 2.18 | 120746 | 665704 | 68124 | `9e5b30d6d7350886f21775c4ee8e3d221e838329eb393f012d01b625b11c5dd7` |
| `soul-v1/soul-v1-k67.bin` | MadLions V1 boards, 67 keys | 2.18 | 120938 | 665512 | 67588 | `41e453f35a1a37814185fec2719936c7b1ef9a1b5a6c263fa50075554219bc38` |
| `soul-v1/soul-v1-k68.bin` | MadLions V1 boards, 68 keys | 2.18 | 120906 | 665544 | 67100 | `274046980d653dc0a7e92dcbd0862d5f91531a2bf2bf8842114ded6cfc1350c4` |
| `soul-v1/soul-v1-k69.bin` | MadLions V1 boards, 69 keys | 2.18 | 120990 | 665460 | 66540 | `fc97796cc0a22941c39cd5f44da3d66b9d0a1fbfdbbf6aa6c6f4002a91d77c98` |
| `soul-v1/soul-v1-k70.bin` | MadLions V1 boards, 70 keys | 2.18 | 120906 | 665544 | 66060 | `22348217d3b2c0254891999ee75f98a4e8620f7dbbbdcf36ba79adbe780c2f30` |
| `soul-v1/soul-v1-k71.bin` | MadLions V1 boards, 71 keys | 2.18 | 120950 | 665500 | 65516 | `6e88fbc8abae05469867e7bb82c703bc1c2531b80880cf179253891c2dc5c583` |
| `soul-v1/soul-v1-k72.bin` | MadLions V1 boards, 72 keys | 2.18 | 120890 | 665560 | 65036 | `a7c30749bc7aa24311c0b7d59472d9cef7e8ca1ac74e3befb007211f2af53f5c` |
| `soul-v1/soul-v1-k73.bin` | MadLions V1 boards, 73 keys | 2.18 | 120990 | 665460 | 64468 | `fde6947c80a73f0e8aafe7ce08ad998335d1fd9190a25a57f41dbd1417cef74f` |
| `soul-v1/soul-v1-k74.bin` | MadLions V1 boards, 74 keys | 2.18 | 120770 | 665680 | 63988 | `b627f390c55c737bf91df0de770a0ce8a7bf0da748b1cd84f279f1dfb128986f` |
| `soul-v1/soul-v1-k75.bin` | MadLions V1 boards, 75 keys | 2.18 | 120962 | 665488 | 63444 | `3e50214b8c08f108be44242fbf45e033260591d1655ea6b257b6272918e50f91` |
| `soul-at32/Soul-AT32-v1.21.0.bin` | Any AT32F405, chip's recovery mode | 1.21.0 | 84648 | 3416 | 24884 | `0d36d88a26df12445efb6b174ddba634ec63c094e5eb46d0a8cb0b31a45389bb` |
| `soul-at32/Soul-AT32-setup-v1.21.0.bin` | Any AT32F405, recovery mode, with the key finder | 1.21.0 | 82392 | 5672 | 24924 | `cdfdf0324f1229ece92e9039973a582a78f39d25695ea276029b1e0988ab37cf` |
| `soul-at32/Soul-AT32-ML2-v1.21.0.bin` | MadLions V2 updater | 1.21.0 | 128368 | 656 | 2952 | `44234a7fdc361ae31845cd90fcdc1fea9f0258e001b1ce38f3769337ca0e159f` |
| `soul-at32/Soul-AT32-ML2-setup-v1.21.0.bin` | MadLions V2 updater, with the key finder | 1.21.0 | 124260 | 4764 | 2992 | `1fcc318bc7f72e2b06306deef46d72e4bcf65a907023c805d15d13e8e353d53b` |
| `soul-at32/Soul-AT32-ML2-test-v1.21.0.bin` | MadLions V2 updater, start-up test | 1.21.0 | 117544 | 11480 | 4632 | `57b506768a9181b7ce1813b9318f393fe97369a7abccd858f2764404cd9b076b` |
| `soul-at32/Soul-AT32-RY-v1.21.0.bin` | RongYuan updater | 1.21.0 | 142504 | 856 | 3520 | `37e2034f0b87d8fa880d918b23bfe6f4db77dfa8741eb8b28bcda6e49b9f6163` |
| `soul-at32/Soul-AT32-W669-v1.21.0.bin` | Witmod W669 updater | 1.21.0 | 119388 | 1484 | 7952 | `495035e813ca49dc815388f8acc64c6c0a9fe90fd67c27bebf6c7fc734a88fe0` |
| `soul-at32/Soul-AT32-W669-setup-v1.21.0.bin` | Witmod W669 updater, with the key finder | 1.21.0 | 116512 | 5240 | 8000 | `a456fa77be7b0292c1d967de36b5466d6b14b5f37c6ff03fc756d33e6ed0df06` |
| `nuphy/Soul-NuPhy-Air75HE-v2.18.bin` | NuPhy Air75 HE | 2.18 | 112704 | 112240 | 33840 | `b0c9f085843f4a849fd64d1d4aee177b083eb51fab11182e03edb6f7dd941a5f` |
| `keychron/Soul-Keychron-K10-HE-ANSI-v2.18.bin` | Keychron K10 HE ANSI | 2.18 | 92632 | 38440 | 4476 | `2785e45118aedffa1bf51ca94ed0a54cd890c8ef7546dea722de7476f8cc038b` |
| `keychron/Soul-Keychron-K10-HE-ISO-v2.18.bin` | Keychron K10 HE ISO | 2.18 | 92680 | 38392 | 4084 | `8abc622562f2bc4753ea44211158dd0cb4f8ee52dfe93105198d425017f735d4` |
| `keychron/Soul-Keychron-K2-HE-ANSI-v2.18.bin` | Keychron K2 HE ANSI | 2.18 | 93848 | 37224 | 11036 | `316bec3affba35fea11835df0b36864e60fcad66bccb227fcd0321bf553fea01` |
| `keychron/Soul-Keychron-K2-HE-ISO-v2.18.bin` | Keychron K2 HE ISO | 2.18 | 93908 | 37164 | 10636 | `a68f933dfa06d0fe326128886f8ce4ec143ebd02927ad3045b866d46817ead3b` |
| `keychron/Soul-Keychron-K2-HE-JIS-v2.18.bin` | Keychron K2 HE JIS | 2.18 | 93892 | 37180 | 9900 | `0fda14c780820608599485c64789fa3e2700ca6be08d6670614b3f07ba02b318` |
| `keychron/Soul-Keychron-K4-HE-ANSI-v2.18.bin` | Keychron K4 HE ANSI | 2.18 | 92536 | 38536 | 5956 | `a6d9e9b8f02a2b41bce0a95ffa4aa6b8d4da78180d4e45b2ca25c758eb33924a` |
| `keychron/Soul-Keychron-K4-HE-ISO-v2.18.bin` | Keychron K4 HE ISO | 2.18 | 92560 | 38512 | 5556 | `3753d000c55653a7f78992f10fa05b3d5f5bbf99797403a8d48b2dc13a9ff5e0` |
| `keychron/Soul-Keychron-K4-HE-JIS-v2.18.bin` | Keychron K4 HE JIS | 2.18 | 92584 | 38488 | 4844 | `c38533e23e006750de2d0754feb2aadb915271f0c1c22e2c81e46b804b27e467` |
| `keychron/Soul-Keychron-K6-HE-ANSI-v2.18.bin` | Keychron K6 HE ANSI | 2.18 | 93808 | 37264 | 16876 | `9ffc6777db1455b92c8d049d10157b6c1725cf6bd95bce6f7a4d3dd59c460108` |
| `keychron/Soul-Keychron-K8-HE-ANSI-v2.18.bin` | Keychron K8 HE ANSI | 2.18 | 93892 | 37180 | 9900 | `4e4f38249f98a2023b99bfa5ba2e821b17d2ecda95023fa5c3d990b7e3add917` |
| `keychron/Soul-Keychron-K8-HE-ISO-v2.18.bin` | Keychron K8 HE ISO | 2.18 | 93904 | 37168 | 9540 | `d6e8012cf4ecf59d26124c0b2be340ed31d9abd7f2dccc167cd1a849027bc7ce` |
| `keychron/Soul-Keychron-K8-HE-JIS-v2.18.bin` | Keychron K8 HE JIS | 2.18 | 93968 | 37104 | 8396 | `8ddfb08ed1bd8404d071df71ca684b397d41a34ef7aec4518cadd58899a80bef` |
| `keychron/Soul-Keychron-Q0-HE-v2.18.bin` | Keychron Q0 HE | 2.18 | 86120 | 44952 | 31868 | `c7a615523677e942e2843dbbedebf8788e4a88cea57bae9b34ade0fe504cf530` |
| `keychron/Soul-Keychron-Q12-HE-ANSI-v2.18.bin` | Keychron Q12 HE ANSI | 2.18 | 92728 | 38344 | 4844 | `944497fe39ea2d0e539f4e7dda25087c1c1d425c309431011175228f2070f233` |
| `keychron/Soul-Keychron-Q12-HE-ISO-v2.18.bin` | Keychron Q12 HE ISO | 2.18 | 92732 | 38340 | 4492 | `53604b0e3512c8680ea10683bc5df3eef221000efe3fa6765c0fb2acbd4ceb47` |
| `keychron/Soul-Keychron-Q1-HE-ANSI-v2.18.bin` | Keychron Q1 HE ANSI | 2.18 | 93952 | 37120 | 11772 | `5df8082478d3a188818ede657c05797938ca99e46c6971eaed6d4d2a512423dc` |
| `keychron/Soul-Keychron-Q1-HE-ISO-v2.18.bin` | Keychron Q1 HE ISO | 2.18 | 94052 | 37020 | 11388 | `839d17bd012621404243243e0446c25690ff538c63ab517412e03c63524f0bc4` |
| `keychron/Soul-Keychron-Q1-HE-JIS-v2.18.bin` | Keychron Q1 HE JIS | 2.18 | 94064 | 37008 | 10276 | `42dc8e95b6a106e2aef6cd8ce1e6e4f836cec6787396e93e396c5ddc9425ffe3` |
| `keychron/Soul-Keychron-Q2-HE-ANSI-v2.18.bin` | Keychron Q2 HE ANSI | 2.18 | 93908 | 37164 | 17244 | `05db616b5682ce4d76296056a7c0b641e3111c2b0f7054b9ee137a4df228162e` |
| `keychron/Soul-Keychron-Q3-HE-ANSI-v2.18.bin` | Keychron Q3 HE ANSI | 2.18 | 94020 | 37052 | 9540 | `3fb865a1bd9a57bf26d0c728705e47d18eb2ab477613b3cae9dcbe4e8b5f2536` |
| `keychron/Soul-Keychron-Q3-HE-ISO-v2.18.bin` | Keychron Q3 HE ISO | 2.18 | 94064 | 37008 | 9124 | `1ed016fe31b28cce12a16ec47087118db4df5bf595af18deb636c6dc511c45bc` |
| `keychron/Soul-Keychron-Q3-HE-JIS-v2.18.bin` | Keychron Q3 HE JIS | 2.18 | 94104 | 36968 | 8036 | `9273a88054a01968999f8e327ad10d1aa77ecd94f87f2dcd1c863c88e031b656` |
| `keychron/Soul-Keychron-Q4-HE-ANSI-v2.18.bin` | Keychron Q4 HE ANSI | 2.18 | 93608 | 37464 | 19524 | `aa4aab8e2ae72d0a20f17546b8d36e547895b6c4707ea1a3b1e6d73bc8542834` |
| `keychron/Soul-Keychron-Q5-HE-ANSI-v2.18.bin` | Keychron Q5 HE ANSI | 2.18 | 92732 | 38340 | 5212 | `3d46ace0b527ec94215267de641b77bd7be57b7a3b3ae98c34ed50c6cf8c55b8` |
| `keychron/Soul-Keychron-Q5-HE-ISO-v2.18.bin` | Keychron Q5 HE ISO | 2.18 | 92732 | 38340 | 4844 | `ee9233fd86a945615735f59fdc88a920c5f6761846173e849af6024b01b2d71e` |
| `keychron/Soul-Keychron-Q5-HE-JIS-v2.18.bin` | Keychron Q5 HE JIS | 2.18 | 92740 | 38332 | 3764 | `e83c0c7038e588da1e58d7a3cf28f4e795a7d3e6911c930d855464997bf802ba` |
| `keychron/Soul-Keychron-Q6-HE-ANSI-v2.18.bin` | Keychron Q6 HE ANSI | 2.18 | 92908 | 38164 | 4516 | `7250a624d0f4995047d4cde8bcde3f2f90bdd7e65fc5063e5e7f12c562b0c678` |
| `keychron/Soul-Keychron-Q6-HE-ISO-v2.18.bin` | Keychron Q6 HE ISO | 2.18 | 92904 | 38168 | 4180 | `a538ddf9b918b829f16c2ebe9b9bba5d0fa2bfa51705230dc7231595e60f5998` |
| `keychron/Soul-Keychron-Q6-HE-JIS-v2.18.bin` | Keychron Q6 HE JIS | 2.18 | 92472 | 38600 | 3996 | `eac2fe0159a2fe5c858779d06b93406fa6cbd01b1af015e53df7c4db7095714d` |
| `keychron/Soul-Keychron-L1-HE-ANSI-v2.18.bin` | Lemokey L1 HE ANSI | 2.18 | 93788 | 37284 | 10276 | `948bb33a3b6e72be52a50266f5c92c5dafaee6e46dfa4c048ab958c99a100dc4` |
| `keychron/Soul-Keychron-P1-HE-ANSI-v2.18.bin` | Lemokey P1 HE ANSI | 2.18 | 93812 | 37260 | 11772 | `31ed8dfd3989a863414a7a122c75032d4e3e9f1a5c7f9cba17c065b33c3d112a` |
| `keychron/Soul-Keychron-P1-HE-ISO-v2.18.bin` | Lemokey P1 HE ISO | 2.18 | 93892 | 37180 | 11388 | `bb50d5cb1c4600ac8e163f14277cd6c51975a9ab9492f422326d4ee7f50c3923` |
| `keychron/Soul-Keychron-P1-HE-JIS-v2.18.bin` | Lemokey P1 HE JIS | 2.18 | 93908 | 37164 | 10276 | `fab1441512a04538490cc4cf2f23c4e8806f13442be10989e15df8acd7f6afc1` |
| `keychron/Soul-Keychron-P2-HE-ANSI-v2.18.bin` | Lemokey P2 HE ANSI | 2.18 | 93676 | 37396 | 17756 | `36e917af9a6d6cfc21abce04c8e75f5d017c567eba673e9f4299388914ddf47a` |
| `keychron/Soul-Keychron-P3-HE-ANSI-v2.18.bin` | Lemokey P3 HE ANSI | 2.18 | 93752 | 37320 | 9900 | `0b0f61f3945c5d9058794f7130fab8434740ea520aba35951fca53a88d604233` |
| `wooting/Soul-Wooting-80HE-v2.18.bin` | Wooting 80HE | 2.18 | 89856 | 401680 | 133272 | `1c4b956e3ad9b95ba96d1553bc30fe2678f16096a578276bf67a520489c0c575` |
| `wooting/Soul-Wooting-60HEplus-v2.18.bin` | Wooting 60HE+ | 2.18 | 87552 | 145988 | 12400 | `a68419099dc54572b48825e0a56a74d311c891977e82ca15157c8ea1ef751451` |
| `ch32v/Soul-CH32V-v1.21.0.bin` | WCH CH32V30x, 64 KB RAM | 1.21.0 | 148768 | 6880 | 3988 | `5bf254799b1c603375635ed9336ff7b4efad14182c94cb33350fc39fbe3af5bf` |
| `ch32v/Soul-CH32V-96K-v1.21.0.bin` | WCH CH32V30x, 96 KB RAM | 1.21.0 | 137756 | 9700 | 19204 | `285fbdcbd71d5b8ca745ab69cb1918acbc6c17e9294eb26cc368bfcd06930ef9` |
| `hpm/Soul-HPM-v1.21.0.bin` | HPMicro HPM5300, chip's own loader | 1.21.0 | 172288 | 827768 | 9224 | `b009dd0de100f3b5bad1d5807fdcce8223d35ac1830923a4e9cc6a142b5f5a6d` |
| `hpm/Soul-HPM-SparkLink-v1.21.0.bin` | HPMicro HPM5300, SparkLink loader | 1.21.0 | 161144 | 97608 | 9224 | `ffbbbb6ef00fa0ffa3924325161cce37c87ed79f332d28b3b8309e9a46bd6b9f` |
| `m480/Soul-M480-v1.21.0.bin` | Nuvoton M480 | 1.21.0 | 109136 | 103856 | 46048 | `c5b3e693a6eedb7ee9a7a42e22f97c7198891679621159f9297418686e401bbb` |
| `nations/Soul-N32H-v1.21.1.bin` | Nations N32H48x | 1.21.1 | 114608 | 16464 | 61952 | `8d0a880afdff376c58659c19905d69c8d1b145774aa3887bd38ffc1789450faf` |
| `any/at32f405.bin` | Artery AT32F402 / AT32F405, any start address | 1.21.0 | 138740 | depends on the keyboard | 2816 | `1889d0adf641d581ecf0a507173fc340541b0cd7efe9b7e4998456a26e1d4ff3` |
| `any/stm32f405.bin` | STM32F405 / F407, Geehy APM32F405 / F407, any start address | 1.21.0 | 113420 | depends on the keyboard | 44080 | `3c62e23758c6a9a2f49b5d328f6b3284c4a12cade112a55a61843feec5f432fc` |
| `any/stm32f401.bin` | STM32F401 / F411, any start address | 1.21.0 | 113068 | depends on the keyboard | 11376 | `e87cc8c228827b1e56e02b7c09393e7a3490f081fcb13ee4850edb2f414dd1bc` |
| `any/gd32f303.bin` | GD32F303, any start address | 1.21.0 | 103808 | depends on the keyboard | 2380 | `1569ceec087f4d862b2b56070fd1da9a68633a49c2c0b6b6e34bd522f075d24b` |
| `any/n32g43x.bin` | N32G43x (N32G432 / N32G435), any start address | 1.21.0 | 95276 | depends on the keyboard | 2284 | `44c11b41116dc71d7d3ce043fba639339472bb2d8964f37abebc4401ca2431df` |
| `any/at32f405-small.bin` | Artery AT32F402 / AT32F405, any start address | 1.21.0 | 64816 | depends on the keyboard | 29520 | `7a676cf0b5bb5f0ffbc4ded1e169783510c47078831b4f65e1847f7fc55163c1` |
| `any/stm32f405-small.bin` | STM32F405 / F407, Geehy APM32F405 / F407, any start address | 1.21.0 | 64144 | depends on the keyboard | 50332 | `3decc1b5e7d5b749d832091008e1305dabdbe6be4c139d105f28691cc85ed92f` |
| `any/stm32f401-small.bin` | STM32F401 / F411, any start address | 1.21.0 | 63592 | depends on the keyboard | 17628 | `0adbf65cbb73adf7cc3dac52e5040988a2fa83fa6a0115da2bf318c20f9bd19b` |
| `any/gd32f303-small.bin` | GD32F303, any start address | 1.21.0 | 64668 | depends on the keyboard | 4568 | `dbe38665d593bdea23fe20350101a5291fbbb16e1939e59c383f66e787f57495` |
| `any/n32g43x-small.bin` | N32G43x (N32G432 / N32G435), any start address | 1.21.0 | 63844 | depends on the keyboard | 3280 | `39dc40eb9fbe660b49b0939f96da9855da92d8ed70f6467c20df3b4bd8f3f858` |
| `any/soul-ch32v.bin` | ch32v30x, starts at 0x08000000 | 1.21.0 | 148768 | 6880 | 3988 | `5bf254799b1c603375635ed9336ff7b4efad14182c94cb33350fc39fbe3af5bf` |
| `any/soul-ch32v-96k.bin` | ch32v30x, starts at 0x08000000 | 1.21.0 | 137756 | 9700 | 19204 | `285fbdcbd71d5b8ca745ab69cb1918acbc6c17e9294eb26cc368bfcd06930ef9` |
| `any/soul-ch32v-xsyd.bin` | ch32v30x, starts at 0x08004000 | 1.21.0 | 137180 | 2084 | 3988 | `3ff6e7c87aa12fd41269a6786e0b48cf3d689d47391e8630c49dcb613e067381` |
| `any/soul-ch32v-mchose.bin` | ch32v30x, starts at 0x08005000 | 1.21.0 | 135068 | 100 | 3988 | `8decf0d414c621cf80e759fece8d492fca816c41ef30f49e73ba1506be74daf6` |
| `any/soul-hpm.bin` | hpm5300, starts at 0x80003000 | 1.21.0 | 172288 | 827768 | 9224 | `b009dd0de100f3b5bad1d5807fdcce8223d35ac1830923a4e9cc6a142b5f5a6d` |
| `any/soul-hpm-sparklink.bin` | hpm5300, starts at 0x80021000 | 1.21.0 | 161144 | 97608 | 9224 | `ffbbbb6ef00fa0ffa3924325161cce37c87ed79f332d28b3b8309e9a46bd6b9f` |
| `any/soul-n32h.bin` | n32h48x, starts at 0x08008000 | 1.21.1 | 114608 | 16464 | 61952 | `8d0a880afdff376c58659c19905d69c8d1b145774aa3887bd38ffc1789450faf` |
| `any/soul-m480.bin` | m480, starts at 0x00000000 | 1.21.0 | 109136 | 103856 | 46048 | `c5b3e693a6eedb7ee9a7a42e22f97c7198891679621159f9297418686e401bbb` |
| `any/soul-ch58x.bin` | ch584, starts at 0x00005000 | 1.21.0 | 132240 | 191344 | 4608 | `2377e2f7d2f317fc73a6897f95e5f1456a95bbb0a1a4dcf84071b382915b15c9` |
| `any/soul-ch58x-hs.bin` | ch585, starts at 0x00005000 | 1.21.0 | 136312 | 187272 | 3080 | `16e658e275ff0f59a52bd4edafe7ae30add83f250e7ac103e3874c9b7d4078a5` |
