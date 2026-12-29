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
| `Soul68HE-v2.19.bin` | MAD68 HE Limited | 2.19 | 122038 | 664412 | 67308 | `a3d645f8b91a1d81f86f59fc039c86718b5c73b604a6dd56b9b9b65022ef6a7f` |
| `soul-v1/soul-v1-k56.bin` | MadLions V1 boards, 56 keys | 2.19 | 121342 | 665108 | 73388 | `07381f5d790a0c1e924de125ff9690812268fc99e4e90caf9b00c324d6a1fda7` |
| `soul-v1/soul-v1-k57.bin` | MadLions V1 boards, 57 keys | 2.19 | 121506 | 664944 | 72812 | `c1a0a8c64725b936279d9d27b62b7b810809d1596d10ab409f3b933990b20946` |
| `soul-v1/soul-v1-k58.bin` | MadLions V1 boards, 58 keys | 2.19 | 121290 | 665160 | 72324 | `0abfaa3fd7b8beed1b10424f4e6b00b91d3a6b33a4ae4a8120fff23e5864b166` |
| `soul-v1/soul-v1-k59.bin` | MadLions V1 boards, 59 keys | 2.19 | 121502 | 664948 | 71788 | `99f0b6cfab51ea0af489884fccb691995301142d9b1c451ad7d9c5ed96731fb7` |
| `soul-v1/soul-v1-k60.bin` | MadLions V1 boards, 60 keys | 2.19 | 121410 | 665040 | 71308 | `407a84cb01b288a8bf3fa1e9bc97f5ac986bbe3fb9593fcd7b804165baa9a674` |
| `soul-v1/soul-v1-k61.bin` | MadLions V1 boards, 61 keys | 2.19 | 121446 | 665004 | 70748 | `5c03a6322024f44e74722a02863c87f7ce21b3a5179af1228d9fa48a0b54c5fa` |
| `soul-v1/soul-v1-k62.bin` | MadLions V1 boards, 62 keys | 2.19 | 121266 | 665184 | 70260 | `bc19c3fd9910f08c54063e6b18f414b68e6a1fbd302ac41a17470556bbd75201` |
| `soul-v1/soul-v1-k63.bin` | MadLions V1 boards, 63 keys | 2.19 | 121366 | 665084 | 69716 | `ccc831fb7136322fb281e9741a910544559a1b106c00f15cbb1f1bf30e6794fc` |
| `soul-v1/soul-v1-k64.bin` | MadLions V1 boards, 64 keys | 2.19 | 121226 | 665224 | 69244 | `002dd76089038529fd9f67adedeec2a5f8da154a1eb4594232a7374b53e7e69b` |
| `soul-v1/soul-v1-k65.bin` | MadLions V1 boards, 65 keys | 2.19 | 121390 | 665060 | 68612 | `07f3d21c3f4d50a4beea153c59b295d53d296bcdca3e1241510dd93feb1edd7c` |
| `soul-v1/soul-v1-k66.bin` | MadLions V1 boards, 66 keys | 2.19 | 121226 | 665224 | 68124 | `1c62b3cb7a89aeead5059e31d37bb5f5b1c6f8e7d83454fdf5d819e9b7223f6e` |
| `soul-v1/soul-v1-k67.bin` | MadLions V1 boards, 67 keys | 2.19 | 121410 | 665040 | 67588 | `45de8d935b5bffb46aad63fb295e5a137a2c808c6deebfc1b38477d8efdf5b21` |
| `soul-v1/soul-v1-k68.bin` | MadLions V1 boards, 68 keys | 2.19 | 121378 | 665072 | 67100 | `c6f7d4ff08d9e4773407abbda1bb9caf8bdb26e1f44f3bab91fd5c915e79a674` |
| `soul-v1/soul-v1-k69.bin` | MadLions V1 boards, 69 keys | 2.19 | 121462 | 664988 | 66540 | `adf405aa985294b8391b0229cad142d67a40309f122b4b3cc0fe13507e9b16a1` |
| `soul-v1/soul-v1-k70.bin` | MadLions V1 boards, 70 keys | 2.19 | 121386 | 665064 | 66060 | `9615fa3c23797ac2819505de7dfe131576b0b3c1ef9e7fce4442e1f3780e9c54` |
| `soul-v1/soul-v1-k71.bin` | MadLions V1 boards, 71 keys | 2.19 | 121430 | 665020 | 65516 | `1e179a12e454fce6fd6ba19cee7d4db206c39cb6f380d6b08b00d42a3fc76872` |
| `soul-v1/soul-v1-k72.bin` | MadLions V1 boards, 72 keys | 2.19 | 121362 | 665088 | 65036 | `6f52f07d080a8070a62874334a93a9cf2b896e50af7bdfe0208b8f01e5d81072` |
| `soul-v1/soul-v1-k73.bin` | MadLions V1 boards, 73 keys | 2.19 | 121462 | 664988 | 64468 | `1fb9052e5110068789cfa5e211e005f1d68201338c264e722f50f7bc1b06a46b` |
| `soul-v1/soul-v1-k74.bin` | MadLions V1 boards, 74 keys | 2.19 | 121242 | 665208 | 63988 | `0c46df49ca385d91ac5f87b1a8be3cb5ba6a4ec24bcab8538a5a8a5bfd703639` |
| `soul-v1/soul-v1-k75.bin` | MadLions V1 boards, 75 keys | 2.19 | 121442 | 665008 | 63444 | `659df20d5c009cb749a9b1ae068a04b8395e48b4e8827d3d2b0c214ddc353a71` |
| `soul-at32/Soul-AT32-v1.22.0.bin` | Any AT32F405, chip's recovery mode | 1.22.0 | 85132 | 2932 | 24884 | `d3790484a24bcdaf6ac866fb3858d03665ef2fe576390807d2a5235d336c81bd` |
| `soul-at32/Soul-AT32-setup-v1.22.0.bin` | Any AT32F405, recovery mode, with the key finder | 1.22.0 | 82876 | 5188 | 24924 | `01823b5837efc90eacea4a1d4f38c996780e1bb14dec497b4962120932d3f452` |
| `soul-at32/Soul-AT32-ML2-v1.22.0.bin` | MadLions V2 updater | 1.22.0 | 128712 | 312 | 2952 | `7e09bb7ccfbc801313f8c80b380b942471a47999b48cc7bc4b204c8ee9f17787` |
| `soul-at32/Soul-AT32-ML2-setup-v1.22.0.bin` | MadLions V2 updater, with the key finder | 1.22.0 | 124604 | 4420 | 2992 | `9cb297784ed4cd980e4f0a66b1c55cc926bf67da4c15fd37fea76aaa301917d2` |
| `soul-at32/Soul-AT32-ML2-test-v1.22.0.bin` | MadLions V2 updater, start-up test | 1.22.0 | 118024 | 11000 | 4632 | `9ce0b55e73d4127f62f1e12679fd27ed7903c7b602d2fb021f8b347f3a8890cd` |
| `soul-at32/Soul-AT32-RY-v1.22.0.bin` | RongYuan updater | 1.22.0 | 142904 | 456 | 3520 | `bee6bbae72b8522ebc9986fdc8a644770c59bc92417f1957a31d7e4d5a380a08` |
| `soul-at32/Soul-AT32-W669-v1.22.0.bin` | Witmod W669 updater | 1.22.0 | 119804 | 1068 | 7952 | `39b9ce4f38d63e0145e115cd0b3e3699e4f1d0a575176be13e2e3fb517bbea19` |
| `soul-at32/Soul-AT32-W669-setup-v1.22.0.bin` | Witmod W669 updater, with the key finder | 1.22.0 | 116928 | 4824 | 8000 | `a73067d1b75e807a3159058a963f31f23e0039b44da1fbe583ae4909857784fe` |
| `nuphy/Soul-NuPhy-Air75HE-v2.19.bin` | NuPhy Air75 HE | 2.19 | 112704 | 111760 | 33840 | `6c8addc056faabf6991dec2f116f2c1ada5ff4eeecb1eb0b90782676170541e2` |
| `keychron/Soul-Keychron-K10-HE-ANSI-v2.19.bin` | Keychron K10 HE ANSI | 2.19 | 93104 | 37968 | 4476 | `395e00d655fd111d6514cb3f772bb30a925ee88a88363b9fe1a07d731c1cd8aa` |
| `keychron/Soul-Keychron-K10-HE-ISO-v2.19.bin` | Keychron K10 HE ISO | 2.19 | 93160 | 37912 | 4084 | `cd791da57b5e5594825704c8421075be5819f83b0f2af8537dcf0ca3081bc948` |
| `keychron/Soul-Keychron-K2-HE-ANSI-v2.19.bin` | Keychron K2 HE ANSI | 2.19 | 94328 | 36744 | 11036 | `0d8b93cc11b13d00b4024e266d047b5941e053188f06f794e04d8c34b3a0de3c` |
| `keychron/Soul-Keychron-K2-HE-ISO-v2.19.bin` | Keychron K2 HE ISO | 2.19 | 94388 | 36684 | 10636 | `2e452290f05b793843bfdf96659b48e36f5f6ee3b1a8e70c0971a11bf7fb35d9` |
| `keychron/Soul-Keychron-K2-HE-JIS-v2.19.bin` | Keychron K2 HE JIS | 2.19 | 94372 | 36700 | 9900 | `816a731d262a9c488b37f83023a0a61e586b2a9d4de9b1063b16fde1ad352288` |
| `keychron/Soul-Keychron-K4-HE-ANSI-v2.19.bin` | Keychron K4 HE ANSI | 2.19 | 93016 | 38056 | 5956 | `48b7977409e3dd1c5f974b6fa078a8590d2ac34692d65a6ee06a476f1f791b99` |
| `keychron/Soul-Keychron-K4-HE-ISO-v2.19.bin` | Keychron K4 HE ISO | 2.19 | 93032 | 38040 | 5556 | `3fd03f6740f42e7ad2b82f48007eb87686411787cb85e8f7e3473c1e45fbbb9b` |
| `keychron/Soul-Keychron-K4-HE-JIS-v2.19.bin` | Keychron K4 HE JIS | 2.19 | 93064 | 38008 | 4844 | `3f408b1de9e6772991a25f376b6d1e49f21997047673eff0ef84d51b672460a1` |
| `keychron/Soul-Keychron-K6-HE-ANSI-v2.19.bin` | Keychron K6 HE ANSI | 2.19 | 94288 | 36784 | 16876 | `042be52354f43f4dd06c7e528c3168dd4dc260f4781b3926d646779e9a0274a8` |
| `keychron/Soul-Keychron-K8-HE-ANSI-v2.19.bin` | Keychron K8 HE ANSI | 2.19 | 94364 | 36708 | 9900 | `495ad9ec4b62a48bd0662f933e8b8f68c4eb6ceabc1a6f8fb66dbb83a5f217a7` |
| `keychron/Soul-Keychron-K8-HE-ISO-v2.19.bin` | Keychron K8 HE ISO | 2.19 | 94384 | 36688 | 9540 | `68cfade715ff6ce4df3176cfbf611d057b4993e51589ad7fc473a74504eede0a` |
| `keychron/Soul-Keychron-K8-HE-JIS-v2.19.bin` | Keychron K8 HE JIS | 2.19 | 94448 | 36624 | 8396 | `20f9ec0183d46f887d65e9323370723c2a96ed41d257326329491cb2e43ab85f` |
| `keychron/Soul-Keychron-Q0-HE-v2.19.bin` | Keychron Q0 HE | 2.19 | 86600 | 44472 | 31868 | `44db3471e07d4a8a6253e1f088a76ceaabd4acb3c07082dc0e6be66f37eebac9` |
| `keychron/Soul-Keychron-Q12-HE-ANSI-v2.19.bin` | Keychron Q12 HE ANSI | 2.19 | 93200 | 37872 | 4844 | `7b10d724fd2c45195f4cb63b14293935d77162ff222cd68888045a48402ff72a` |
| `keychron/Soul-Keychron-Q12-HE-ISO-v2.19.bin` | Keychron Q12 HE ISO | 2.19 | 93212 | 37860 | 4492 | `5a37dc700b73d6d8b09414e3cf163b3793a607bbbec77aad0ac9cc5e43c9f49b` |
| `keychron/Soul-Keychron-Q1-HE-ANSI-v2.19.bin` | Keychron Q1 HE ANSI | 2.19 | 94424 | 36648 | 11772 | `7eda5b58b058c93781b1db9447f4bdfa70fde0aa24a0dc92b25b228625b34687` |
| `keychron/Soul-Keychron-Q1-HE-ISO-v2.19.bin` | Keychron Q1 HE ISO | 2.19 | 94532 | 36540 | 11388 | `fbf3bf1e0116ec14c274ebdbdcfd7c77b0183484b0602c7992b2adbe2d413bfb` |
| `keychron/Soul-Keychron-Q1-HE-JIS-v2.19.bin` | Keychron Q1 HE JIS | 2.19 | 94536 | 36536 | 10276 | `17d2f998824cb1f1bb879cf4a325e7b812877356b1539ffefa76d734843cb1fe` |
| `keychron/Soul-Keychron-Q2-HE-ANSI-v2.19.bin` | Keychron Q2 HE ANSI | 2.19 | 94380 | 36692 | 17244 | `c45c6588ae73e9d3efc9183a5ef824e6a906e5cfcbc9338a1b3c9c6ec6dbfed2` |
| `keychron/Soul-Keychron-Q3-HE-ANSI-v2.19.bin` | Keychron Q3 HE ANSI | 2.19 | 94492 | 36580 | 9540 | `a0304af16851e9dbcf95bd78afd0507300e02b9b795d17ad65d785ced7640ff1` |
| `keychron/Soul-Keychron-Q3-HE-ISO-v2.19.bin` | Keychron Q3 HE ISO | 2.19 | 94536 | 36536 | 9124 | `d707ee96bac194a79048f875337fa33a5fa2cb0b77371d4435bc8b8bf7760cd8` |
| `keychron/Soul-Keychron-Q3-HE-JIS-v2.19.bin` | Keychron Q3 HE JIS | 2.19 | 94576 | 36496 | 8036 | `9fb3bed435f742a5f4260432fab8e4c888b14e1dff318ebcbcf71688de32d9d1` |
| `keychron/Soul-Keychron-Q4-HE-ANSI-v2.19.bin` | Keychron Q4 HE ANSI | 2.19 | 94080 | 36992 | 19524 | `f1be12b327c371a490c783ca73ae9155737e64b37bf8ce131353419422521e98` |
| `keychron/Soul-Keychron-Q5-HE-ANSI-v2.19.bin` | Keychron Q5 HE ANSI | 2.19 | 93204 | 37868 | 5212 | `ad878d52c7c055b2a6150427a59a14b7812aa443f5e0012817b492001d3534b4` |
| `keychron/Soul-Keychron-Q5-HE-ISO-v2.19.bin` | Keychron Q5 HE ISO | 2.19 | 93204 | 37868 | 4844 | `e21c5236a4280818f8325b13c1f68a465dfa3b2fddc666d82c6675fb27a3e475` |
| `keychron/Soul-Keychron-Q5-HE-JIS-v2.19.bin` | Keychron Q5 HE JIS | 2.19 | 93220 | 37852 | 3764 | `ae58131459048ed5b57c73917392091bf093ccda5f4cf3ae15db2fc92053a134` |
| `keychron/Soul-Keychron-Q6-HE-ANSI-v2.19.bin` | Keychron Q6 HE ANSI | 2.19 | 93380 | 37692 | 4516 | `2d14ca97f6d8c463ce961fef9468abdc07339116c07af25cba0d381d87f655b2` |
| `keychron/Soul-Keychron-Q6-HE-ISO-v2.19.bin` | Keychron Q6 HE ISO | 2.19 | 93376 | 37696 | 4180 | `c760824509f122bb389f5cc07ea35e54eb32cfd48952a5769ca99f1727e0a641` |
| `keychron/Soul-Keychron-Q6-HE-JIS-v2.19.bin` | Keychron Q6 HE JIS | 2.19 | 92952 | 38120 | 3996 | `537e8ac5c1e29e1c2fb928c4a4a96f672687c829c69bc774aad838c4320eb6e4` |
| `keychron/Soul-Keychron-L1-HE-ANSI-v2.19.bin` | Lemokey L1 HE ANSI | 2.19 | 94268 | 36804 | 10276 | `196adfe2149817b9b0746377aba2cf9aa07f85666232cb52a31cf97b2674338e` |
| `keychron/Soul-Keychron-P1-HE-ANSI-v2.19.bin` | Lemokey P1 HE ANSI | 2.19 | 94292 | 36780 | 11772 | `cbaac2e242f4818f8adfa99e7742d0fe7c52db543bcf6ad0cb133fc2085d8431` |
| `keychron/Soul-Keychron-P1-HE-ISO-v2.19.bin` | Lemokey P1 HE ISO | 2.19 | 94372 | 36700 | 11388 | `3d1b7013de7f3d6e4462a2818a0abb43435ee20d4b02f49a5b1a594203a78947` |
| `keychron/Soul-Keychron-P1-HE-JIS-v2.19.bin` | Lemokey P1 HE JIS | 2.19 | 94380 | 36692 | 10276 | `25d885ce2f878e230d70370697491071edad21b594a807496652890e4881ee66` |
| `keychron/Soul-Keychron-P2-HE-ANSI-v2.19.bin` | Lemokey P2 HE ANSI | 2.19 | 94148 | 36924 | 17756 | `ed54688ed7e53f86a048bb2133c8f0b0ef3fc82c371eab3a8e5c18af63cfb9aa` |
| `keychron/Soul-Keychron-P3-HE-ANSI-v2.19.bin` | Lemokey P3 HE ANSI | 2.19 | 94232 | 36840 | 9900 | `2cca2133e9a43a6456cacfda062990d101bdc1da0292c118dfa921dd987bbd9c` |
| `wooting/Soul-Wooting-80HE-v2.19.bin` | Wooting 80HE | 2.19 | 90368 | 401200 | 133272 | `97fcfd02b8dfae546d08e03449c5b64aef79f199ab9b30a74619567f0affba04` |
| `wooting/Soul-Wooting-60HEplus-v2.19.bin` | Wooting 60HE+ | 2.19 | 88064 | 145512 | 12400 | `ae6f7963d573ea809c35f3eb4e2660bfa43e59799a6d150df036de3e14300de4` |
| `ch32v/Soul-CH32V-v1.22.0.bin` | WCH CH32V30x, 64 KB RAM | 1.22.0 | 149272 | 6376 | 3988 | `f7b0403c879b03fe473b52e3b4591e7d0cdcfe668669fe209958751bcdde6946` |
| `ch32v/Soul-CH32V-96K-v1.22.0.bin` | WCH CH32V30x, 96 KB RAM | 1.22.0 | 137644 | 9812 | 19204 | `7aa32a077b20c4a1939d90f9e140f5fd3abf3d4fefe054e15a288c0ffcd1faf1` |
| `hpm/Soul-HPM-v1.22.0.bin` | HPMicro HPM5300, chip's own loader | 1.22.0 | 172800 | 827256 | 9224 | `ec6ab17b864b8e11aabfb8744424903a2a4c2bd6a357d862d8373d96325bcd98` |
| `hpm/Soul-HPM-SparkLink-v1.22.0.bin` | HPMicro HPM5300, SparkLink loader | 1.22.0 | 161648 | 97104 | 9224 | `9b0375e46cfe91b1e688785b658f0a81f8d7011e21d3e0d06306e1502e0db9b0` |
| `m480/Soul-M480-v1.22.0.bin` | Nuvoton M480 | 1.22.0 | 109612 | 103380 | 46048 | `a13cf8616516f35a13fcc679fbe55538635d3b8ebf20fa232b4ee36d335e2ccb` |
| `nations/Soul-N32H-v1.22.0.bin` | Nations N32H48x | 1.22.0 | 115088 | 15984 | 61952 | `acf9bad66132e49bf5a0ef7a3888bc721da92c2970e42de22f56da30a52a2e60` |
| `any/at32f405.bin` | Artery AT32F402 / AT32F405, any start address | 1.22.0 | 138740 | depends on the keyboard | 2816 | `d877779f5942580176ceb38b9c7013c8f95f4a48c89c78b918d93cd1fc34f14a` |
| `any/stm32f405.bin` | STM32F405 / F407, Geehy APM32F405 / F407, any start address | 1.22.0 | 113900 | depends on the keyboard | 44080 | `1e35c14b1736ece436321641e04425ff1b590907d834aca91d3ca90edbc2482d` |
| `any/stm32f401.bin` | STM32F401 / F411, any start address | 1.22.0 | 113540 | depends on the keyboard | 11376 | `42f993a4f938ed212a5081a2d0f1a3ca5733fa593759acb82733efd389a3eabf` |
| `any/gd32f303.bin` | GD32F303, any start address | 1.22.0 | 104284 | depends on the keyboard | 2380 | `3e933b6de79a18d76479b46e9ce1c4022f7f8b9a0dc24fb7c25a8756e0452bdc` |
| `any/n32g43x.bin` | N32G43x (N32G432 / N32G435), any start address | 1.22.0 | 95272 | depends on the keyboard | 2284 | `3a216d5784ae8bb706d9132ee30a41619e8e4defd378dad6fa9f75fcd0f574f4` |
| `any/at32f405-small.bin` | Artery AT32F402 / AT32F405, any start address | 1.22.0 | 64816 | depends on the keyboard | 29520 | `97d9488e3d5925c1b1f88a2031ed4ec9e4f853d88e0f57b5e3474b8e2ee38781` |
| `any/stm32f405-small.bin` | STM32F405 / F407, Geehy APM32F405 / F407, any start address | 1.22.0 | 64628 | depends on the keyboard | 50332 | `524e0aae4dbf339377e83d23edd01ec2b7a3417fa1295f6b721199b47deed8cc` |
| `any/stm32f401-small.bin` | STM32F401 / F411, any start address | 1.22.0 | 64076 | depends on the keyboard | 17628 | `60383b74ed7d40df50162143eca93c9a527f04fe6a69ac5eb55f9585b819b6f5` |
| `any/gd32f303-small.bin` | GD32F303, any start address | 1.22.0 | 65152 | depends on the keyboard | 4568 | `365282111b548c7b348ef00c39ec7b1116ec248bb304d6e2fcb12ea0a7eb049b` |
| `any/n32g43x-small.bin` | N32G43x (N32G432 / N32G435), any start address | 1.22.0 | 64328 | depends on the keyboard | 3280 | `a5e7957f46accafc3952f5a655a3d206104f95ef4deeaa8bee9c04cfbd76fe6a` |
| `any/soul-ch32v.bin` | ch32v30x, starts at 0x08000000 | 1.22.0 | 149272 | 6376 | 3988 | `f7b0403c879b03fe473b52e3b4591e7d0cdcfe668669fe209958751bcdde6946` |
| `any/soul-ch32v-96k.bin` | ch32v30x, starts at 0x08000000 | 1.22.0 | 137644 | 9812 | 19204 | `7aa32a077b20c4a1939d90f9e140f5fd3abf3d4fefe054e15a288c0ffcd1faf1` |
| `any/soul-ch32v-xsyd.bin` | ch32v30x, starts at 0x08004000 | 1.22.0 | 137060 | 2204 | 3988 | `721d233e28986b8a543d36f8c1ba871612c08a74cbc8e67a45773dbcdee35cfb` |
| `any/soul-ch32v-mchose.bin` | ch32v30x, starts at 0x08005000 | 1.22.0 | 134948 | 220 | 3988 | `afd89ce606ca3a6d02317be3e9f1da7cc85fbc3356a04d7252ccd3926dbd919e` |
| `any/soul-hpm.bin` | hpm5300, starts at 0x80003000 | 1.22.0 | 172800 | 827256 | 9224 | `ec6ab17b864b8e11aabfb8744424903a2a4c2bd6a357d862d8373d96325bcd98` |
| `any/soul-hpm-sparklink.bin` | hpm5300, starts at 0x80021000 | 1.22.0 | 161648 | 97104 | 9224 | `9b0375e46cfe91b1e688785b658f0a81f8d7011e21d3e0d06306e1502e0db9b0` |
| `any/soul-n32h.bin` | n32h48x, starts at 0x08008000 | 1.22.0 | 115088 | 15984 | 61952 | `acf9bad66132e49bf5a0ef7a3888bc721da92c2970e42de22f56da30a52a2e60` |
| `any/soul-m480.bin` | m480, starts at 0x00000000 | 1.22.0 | 109612 | 103380 | 46048 | `a13cf8616516f35a13fcc679fbe55538635d3b8ebf20fa232b4ee36d335e2ccb` |
| `any/soul-ch58x.bin` | ch584, starts at 0x00005000 | 1.22.0 | 132748 | 190836 | 4608 | `87ed3e8e89e401c995f1c515a91ccccacc9fee633fcdc60b3a3587df16e4e38d` |
| `any/soul-ch58x-hs.bin` | ch585, starts at 0x00005000 | 1.22.0 | 136816 | 186768 | 3080 | `d043687e6cd6eedb8cdc3768764d5c1c14ae7147391f5df461d9ad0885d16110` |
