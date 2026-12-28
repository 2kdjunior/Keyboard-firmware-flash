# The Soul firmware files in Soul HE 3.0

Made by `tools/build_all.py`; don't edit. The versions come from `tools/fwversions.py`.

- Soul 2.17: boards whose wiring is built in or read from their stock firmware.
- Soul AT32 1.20.0: the key finder learns the wiring. The same version number on every chip.
- Checksums, start addresses and the room left are checked for each file. That says the file is whole, not that a keyboard has run it: see `NOT-TESTED.md`.
- "Free" is what is left for the program in flash, and in RAM for the stack.

Compilers: arm-none-eabi-gcc (15:13.2.rel1-2) 13.2.1 20231009; riscv-none-elf-gcc (xPack GNU RISC-V Embedded GCC x86_64) 14.2.0.
The same sources and compilers give the same bytes: `python3 tools/build_all.py --deps DIR --check` compares.

| File (in app/firmware) | For | Version | Bytes | Flash free | RAM free | SHA-256 |
|---|---|---|---|---|---|---|
| `Soul68HE-v2.17.bin` | MAD68 HE Limited | 2.17 | 115142 | 671308 | 67780 | `b8f4c15609479ade3f2009d11d52ec35e85b43d0ec7fb440ff725bb2ef25f991` |
| `soul-v1/soul-v1-k56.bin` | MadLions V1 boards, 56 keys | 2.17 | 114478 | 671972 | 73852 | `79ad443d04187bce5a0a8f91b11b2f6e5407c0c9b4ab321b8624f52ee1d31adc` |
| `soul-v1/soul-v1-k57.bin` | MadLions V1 boards, 57 keys | 2.17 | 114658 | 671792 | 73284 | `1de816cc46afde329035eee0efc0b82bb5daf342fcfb7c6653b58abffc0804c0` |
| `soul-v1/soul-v1-k58.bin` | MadLions V1 boards, 58 keys | 2.17 | 114306 | 672144 | 72796 | `14ec08086c3383845860c371da7c6746115ac25ffbe22153d3b25c7a9e08656c` |
| `soul-v1/soul-v1-k59.bin` | MadLions V1 boards, 59 keys | 2.17 | 114646 | 671804 | 72252 | `a0222a48bc02290dd3bd46216d6561b4977623687cb52492e49c56857eff6d03` |
| `soul-v1/soul-v1-k60.bin` | MadLions V1 boards, 60 keys | 2.17 | 114562 | 671888 | 71780 | `0461a01558f0e0533f2c3ae78eecb1207f7a960cf2645d60bb8428590968b2d5` |
| `soul-v1/soul-v1-k61.bin` | MadLions V1 boards, 61 keys | 2.17 | 114590 | 671860 | 71212 | `a4cf1342a53954b31875804551d61da4f4831929b709860ed6a283c6358f23f1` |
| `soul-v1/soul-v1-k62.bin` | MadLions V1 boards, 62 keys | 2.17 | 114266 | 672184 | 70724 | `e684a84d288c7881c2e3a446e9e154f379e7eb5ccf24839942cd194c81ab1247` |
| `soul-v1/soul-v1-k63.bin` | MadLions V1 boards, 63 keys | 2.17 | 114494 | 671956 | 70188 | `f7d3ba2b7a0aa88c393414479203219e9be614f63ea06b250f7a01c26e561e90` |
| `soul-v1/soul-v1-k64.bin` | MadLions V1 boards, 64 keys | 2.17 | 114354 | 672096 | 69708 | `7de5f726618901b07ecf5c928646d410b0b242b7d7f880c3d33ec4f0fda4d32a` |
| `soul-v1/soul-v1-k65.bin` | MadLions V1 boards, 65 keys | 2.17 | 114526 | 671924 | 69076 | `94115212a2f84fe6f71bf8543ecaaa881fa5bd58b1658412ee0489077d7360d8` |
| `soul-v1/soul-v1-k66.bin` | MadLions V1 boards, 66 keys | 2.17 | 114242 | 672208 | 68596 | `5ba48f0e2e4057bc945d78bba3fde3aaee9dc23a5b8ad2a86d760b71b7bdb849` |
| `soul-v1/soul-v1-k67.bin` | MadLions V1 boards, 67 keys | 2.17 | 114562 | 671888 | 68052 | `8b99eb9dddb64f94f628c128f0188bfef07c8d182007bb92cd02df22e07b685c` |
| `soul-v1/soul-v1-k68.bin` | MadLions V1 boards, 68 keys | 2.17 | 114522 | 671928 | 67572 | `d4c2ea799bf695761b0a423d0bfca1bf4c611e81e10dfdc3e8b43baeed8d6651` |
| `soul-v1/soul-v1-k69.bin` | MadLions V1 boards, 69 keys | 2.17 | 114614 | 671836 | 67012 | `f4029f4d90e2ece6612d3cec52fef7c351c7d35d9718e41ad7998a000bfc6a9a` |
| `soul-v1/soul-v1-k70.bin` | MadLions V1 boards, 70 keys | 2.17 | 114370 | 672080 | 66524 | `642991e960289f345bb92a38045a6afebaf723638722c683dc25d5206ee1b462` |
| `soul-v1/soul-v1-k71.bin` | MadLions V1 boards, 71 keys | 2.17 | 114566 | 671884 | 65988 | `a80182de2b295baafd41e163566136fb73c13434a830fb8cd3a595e2d9e46093` |
| `soul-v1/soul-v1-k72.bin` | MadLions V1 boards, 72 keys | 2.17 | 114490 | 671960 | 65500 | `6079bae2bb3451eefb44ad1c639a90a69034c5eda94bb575039c135daa910890` |
| `soul-v1/soul-v1-k73.bin` | MadLions V1 boards, 73 keys | 2.17 | 114606 | 671844 | 64940 | `061a8d5c9f3cb75fe4affc9b1fdf57b8013bb6a1ec0d6b0da58b31a64aba0996` |
| `soul-v1/soul-v1-k74.bin` | MadLions V1 boards, 74 keys | 2.17 | 114258 | 672192 | 64452 | `791f625cb4e89c0bf2aa6a0463f3e04a83415ef471849357c134908bb4c55607` |
| `soul-v1/soul-v1-k75.bin` | MadLions V1 boards, 75 keys | 2.17 | 114586 | 671864 | 63908 | `00697c680ca66af829f56254b5b905d8d91be1dc1c49ba28c39c5655ead18901` |
| `soul-at32/Soul-AT32-v1.20.0.bin` | Any AT32F405, chip's recovery mode | 1.20.0 | 86832 | 1232 | 25324 | `55e846cfffe12a3090f8a958d01aadf1c82977bc8dd3edfbc1b6025c1f736586` |
| `soul-at32/Soul-AT32-ML2-v1.20.0.bin` | MadLions V2 updater | 1.20.0 | 128944 | 80 | 3392 | `36a164cf015c14ced49d4a8ea52dfd1fc482148f395785f29ff53771cf78cdf2` |
| `soul-at32/Soul-AT32-ML2-test-v1.20.0.bin` | MadLions V2 updater, start-up test | 1.20.0 | 123508 | 5516 | 5088 | `47bde79f70798cc494fcc2e08362dfc8e99ea6e125529b382fca9e14a0b81b9e` |
| `soul-at32/Soul-AT32-RY-v1.20.0.bin` | RongYuan updater | 1.20.0 | 140828 | 2532 | 3984 | `afc60923e69598aebc292b9fe736c0a994b10bc85f75d13dd1b402ca7b732c1f` |
| `soul-at32/Soul-AT32-W669-v1.20.0.bin` | Witmod W669 updater | 1.20.0 | 120308 | 840 | 8400 | `1008ba0f5f619cbab24e3938b7a8afc4f8d8f8cdbc24be760731a02e0885b572` |
| `nuphy/Soul-NuPhy-Air75HE-v2.17.bin` | NuPhy Air75 HE | 2.17 | 112704 | 118784 | 34304 | `a445a3ec89305a94acd777bcedd50f7eb27afce42ec77a03ca4147448bf7ab2d` |
| `keychron/Soul-Keychron-K10-HE-ANSI-v2.17.bin` | Keychron K10 HE ANSI | 2.17 | 86416 | 44656 | 4940 | `166fdc8b1439402bce3bc39ca9233beb764037b81afcc8ecbe2ba78ca9f08bef` |
| `keychron/Soul-Keychron-K10-HE-ISO-v2.17.bin` | Keychron K10 HE ISO | 2.17 | 86456 | 44616 | 4548 | `14161415cf876ed3d2cf772f0e04374bf7248a8bcaa829eba14a2a729b21d983` |
| `keychron/Soul-Keychron-K2-HE-ANSI-v2.17.bin` | Keychron K2 HE ANSI | 2.17 | 87584 | 43488 | 11500 | `3e34942da70a07555258ceed437ea2e386ec38f0b93d2bdc458e92e2921974a2` |
| `keychron/Soul-Keychron-K2-HE-ISO-v2.17.bin` | Keychron K2 HE ISO | 2.17 | 87644 | 43428 | 11092 | `29e3c93ebfde98d79ccf2aee0492de783bee136bacb9022a233fcafeffc8d7d3` |
| `keychron/Soul-Keychron-K2-HE-JIS-v2.17.bin` | Keychron K2 HE JIS | 2.17 | 87636 | 43436 | 10356 | `7e3fdfb4fa544cc00cf75d8cc10029a246635a117a626da2be25fc97c5fbe736` |
| `keychron/Soul-Keychron-K4-HE-ANSI-v2.17.bin` | Keychron K4 HE ANSI | 2.17 | 86296 | 44776 | 6420 | `9737b320aac54c8ea3ad472099f7742bf63319fa648847cc8812072d7ff9e8ea` |
| `keychron/Soul-Keychron-K4-HE-ISO-v2.17.bin` | Keychron K4 HE ISO | 2.17 | 86320 | 44752 | 6020 | `6cc75a3b26dcecd7a1c296601f14dbb1be912f128a76e79bf1254460c79a5872` |
| `keychron/Soul-Keychron-K4-HE-JIS-v2.17.bin` | Keychron K4 HE JIS | 2.17 | 86344 | 44728 | 5308 | `c0c50806aac2930e452db5ec5ba0ff01f088ec2907dddb25ec579b5eac4add83` |
| `keychron/Soul-Keychron-K6-HE-ANSI-v2.17.bin` | Keychron K6 HE ANSI | 2.17 | 87544 | 43528 | 17340 | `7bd122274305a42593eb98b0deb7cb10cfa87ef6868837d0d728ae48d12dff8a` |
| `keychron/Soul-Keychron-K8-HE-ANSI-v2.17.bin` | Keychron K8 HE ANSI | 2.17 | 87628 | 43444 | 10356 | `bae5ed5e954fdb6f60ba6fa429bb9bde354b5f41b51a50e56d93b2acc3376f4a` |
| `keychron/Soul-Keychron-K8-HE-ISO-v2.17.bin` | Keychron K8 HE ISO | 2.17 | 87648 | 43424 | 10004 | `99599ccc1e43309a8711142f03e4017a9f88a13089c5f1dcc82800b7e8987a6e` |
| `keychron/Soul-Keychron-K8-HE-JIS-v2.17.bin` | Keychron K8 HE JIS | 2.17 | 87704 | 43368 | 8860 | `4638b6a92d30155d6483537206e1eb424a43302ff1de299b001b6319633ff65e` |
| `keychron/Soul-Keychron-Q0-HE-v2.17.bin` | Keychron Q0 HE | 2.17 | 80192 | 50880 | 32324 | `db5ef54b5e43da4b7f068827fa05d5b19e6df1af08e3d425987027eab0d5d656` |
| `keychron/Soul-Keychron-Q12-HE-ANSI-v2.17.bin` | Keychron Q12 HE ANSI | 2.17 | 86480 | 44592 | 5308 | `ba8db8d992ac25c3ba0523ae67825d847a667f07b07f63f9b3f66e0b273faf39` |
| `keychron/Soul-Keychron-Q12-HE-ISO-v2.17.bin` | Keychron Q12 HE ISO | 2.17 | 86492 | 44580 | 4956 | `07d10775ae54a4e3d80ae6a771ae8cc9f22f796268d7cd40432cfce4bc1d69cb` |
| `keychron/Soul-Keychron-Q1-HE-ANSI-v2.17.bin` | Keychron Q1 HE ANSI | 2.17 | 87520 | 43552 | 12228 | `e802cff543270c319d46b8dd70325ebb0a2a3e8c9cfc8a8d0c572956e794c1bd` |
| `keychron/Soul-Keychron-Q1-HE-ISO-v2.17.bin` | Keychron Q1 HE ISO | 2.17 | 87788 | 43284 | 11844 | `e269dd10818e57d2d7d0f9ed957181d68285a1537c17b0d58f8f070e81e71326` |
| `keychron/Soul-Keychron-Q1-HE-JIS-v2.17.bin` | Keychron Q1 HE JIS | 2.17 | 87608 | 43464 | 10732 | `f4775d0c93de82933e1f8be655bc74200c8fa3174cd4e639b6c0653969056b8e` |
| `keychron/Soul-Keychron-Q2-HE-ANSI-v2.17.bin` | Keychron Q2 HE ANSI | 2.17 | 87468 | 43604 | 17700 | `4f7b52900d75199b70fd6163a2669760ceb02f5c40888ed4da25cd4f43c9f600` |
| `keychron/Soul-Keychron-Q3-HE-ANSI-v2.17.bin` | Keychron Q3 HE ANSI | 2.17 | 87756 | 43316 | 10004 | `a32ce2343eecb59430dc92194e09af00bf5e0bc935eb9ec2a10eff8379ce3790` |
| `keychron/Soul-Keychron-Q3-HE-ISO-v2.17.bin` | Keychron Q3 HE ISO | 2.17 | 87800 | 43272 | 9588 | `3dff3b550dcf0ae630679cf6e03396b14215d0c29447dc569d7f087b447a721f` |
| `keychron/Soul-Keychron-Q3-HE-JIS-v2.17.bin` | Keychron Q3 HE JIS | 2.17 | 87840 | 43232 | 8500 | `60a7947f3149e8e2e71b36e28c54321f94e2ee1dd5141aec5d4a0a5e9d467f93` |
| `keychron/Soul-Keychron-Q4-HE-ANSI-v2.17.bin` | Keychron Q4 HE ANSI | 2.17 | 87176 | 43896 | 19988 | `9abe3fb219ce13bc9816626b78aa8ec163399d5b3f775b0f752c9be3464825a2` |
| `keychron/Soul-Keychron-Q5-HE-ANSI-v2.17.bin` | Keychron Q5 HE ANSI | 2.17 | 86276 | 44796 | 5676 | `f3fe6bdeee741c4230d9aac462ef22f775fc6cd58d0bc07445d13ce0103d2df4` |
| `keychron/Soul-Keychron-Q5-HE-ISO-v2.17.bin` | Keychron Q5 HE ISO | 2.17 | 86484 | 44588 | 5308 | `5e1b3b8b3f9ffd07d88dd03a25dd58a604b1afa3cfba199c76012f6f0d9688f2` |
| `keychron/Soul-Keychron-Q5-HE-JIS-v2.17.bin` | Keychron Q5 HE JIS | 2.17 | 86348 | 44724 | 4228 | `ba3d4b6039327bc85f97b33f7a4ea710ab29e8c24eb58bf2b5f25b36fdef6942` |
| `keychron/Soul-Keychron-Q6-HE-ANSI-v2.17.bin` | Keychron Q6 HE ANSI | 2.17 | 86596 | 44476 | 3092 | `2dbf2ca792bfbac5e0b560c20cf2ce08da38083ec7c1807ef7720116fbd3e270` |
| `keychron/Soul-Keychron-Q6-HE-ISO-v2.17.bin` | Keychron Q6 HE ISO | 2.17 | 86472 | 44600 | 4644 | `99f6a4d4362f37cd67864b84c84411a1dd6930042b41d3b785eec698310aa8a1` |
| `keychron/Soul-Keychron-Q6-HE-JIS-v2.17.bin` | Keychron Q6 HE JIS | 2.17 | 86048 | 45024 | 4460 | `6ef57505efe2bbd4aea375a98986f792191b79de5c6997b5fb7d171d8f71cb1f` |
| `keychron/Soul-Keychron-L1-HE-ANSI-v2.17.bin` | Lemokey L1 HE ANSI | 2.17 | 87332 | 43740 | 10732 | `84ea1355833dae3af87ba3d62145a634f57b2ebd5fa3279768d270437c73034b` |
| `keychron/Soul-Keychron-P1-HE-ANSI-v2.17.bin` | Lemokey P1 HE ANSI | 2.17 | 87388 | 43684 | 12228 | `0c9e6a8bda5cb1a48108bc26306aee16daa43c87014a9fd809774e20884848bf` |
| `keychron/Soul-Keychron-P1-HE-ISO-v2.17.bin` | Lemokey P1 HE ISO | 2.17 | 87628 | 43444 | 11844 | `517b421e0fbf68132b179ca47ea45a1f2aa36ddb6871626e1c20bcb67a731613` |
| `keychron/Soul-Keychron-P1-HE-JIS-v2.17.bin` | Lemokey P1 HE JIS | 2.17 | 87452 | 43620 | 10732 | `28df9522ccbedab5201127c984011f2c2f54d084e2be017322ce81ccf4107354` |
| `keychron/Soul-Keychron-P2-HE-ANSI-v2.17.bin` | Lemokey P2 HE ANSI | 2.17 | 87244 | 43828 | 18212 | `cc6dcf86de006c08b29e6c244680d9abaf5c29bf0d08272ab81c11794f35feef` |
| `keychron/Soul-Keychron-P3-HE-ANSI-v2.17.bin` | Lemokey P3 HE ANSI | 2.17 | 87496 | 43576 | 10356 | `25bd06bfc29b77f8413009aabc93c899e4bdd67d549ac6c2840c9cd5d9f671b1` |
| `wooting/Soul-Wooting-80HE-v2.17.bin` | Wooting 80HE | 2.17 | 83456 | 408072 | 133744 | `dc7f75be46765e32396103ae5ab4b3790effbd7dfc4653b03d546920146f46c5` |
| `wooting/Soul-Wooting-60HEplus-v2.17.bin` | Wooting 60HE+ | 2.17 | 81152 | 152364 | 12864 | `81e7e4dad4125efbbdb6a5736ccd679857f248e954fa1e8a7cd8012c22e5d4c8` |
| `ch32v/Soul-CH32V-v1.20.0.bin` | WCH CH32V30x, 64 KB RAM | 1.20.0 | 140028 | 15620 | 4452 | `992276594ade7dc64ba86df0aa5acd82301b11162c552cfe31d24d5b04a36988` |
| `ch32v/Soul-CH32V-96K-v1.20.0.bin` | WCH CH32V30x, 96 KB RAM | 1.20.0 | 140716 | 6740 | 19672 | `46b6957815bfe7f9469eda848c3d8c9889202bdac0eaad43eb1f6c1f5824df6b` |
| `hpm/Soul-HPM-v1.20.0.bin` | HPMicro HPM5300, chip's own loader | 1.20.0 | 163328 | 836672 | 9224 | `50df405fa153a2ee8954d24817b86fa3be7b90ea957067e3d5487a9cc5e2606b` |
| `hpm/Soul-HPM-SparkLink-v1.20.0.bin` | HPMicro HPM5300, SparkLink loader | 1.20.0 | 152232 | 106520 | 9224 | `05771e36b95302608b8558f11ea489376ee487937664502e178312992b20500c` |
| `m480/Soul-M480-v1.20.0.bin` | Nuvoton M480 | 1.20.0 | 102584 | 110408 | 46512 | `c18ef16380ffeba4a22f21ee3d8a42ec3a32d2f2f3f958926edd8090aa0e689f` |
| `nations/Soul-N32H-v1.20.0.bin` | Nations N32H48x | 1.20.0 | 107324 | 23748 | 62416 | `17fd8ad4b5475e06b9833fba65713f37c7354630dd30db1b3d5fafe1e93b7983` |
| `any/at32f405.bin` | Artery AT32F402 / AT32F405, any start address | 1.20.0 | 131952 | depends on the keyboard | 3288 | `3659b9e4e2ab7d2603e888b8152d845dd8c201ad1efc14c3af6f46ab08ed6f06` |
| `any/stm32f405.bin` | STM32F405 / F407, Geehy APM32F405 / F407, any start address | 1.20.0 | 107020 | depends on the keyboard | 44544 | `2a41b4c4de90a6d244c7fd23054159da365191e7dc5f390aa19fcd0f4cf8f161` |
| `any/stm32f401.bin` | STM32F401 / F411, any start address | 1.20.0 | 106660 | depends on the keyboard | 11840 | `e87719c320050ef9b1944634cf97934ab6824029fae40d139d4a46db6b159eef` |
| `any/gd32f303.bin` | GD32F303, any start address | 1.20.0 | 97364 | depends on the keyboard | 2844 | `ce51aed45c360b625c142857471a846e14384b5c91c7f83509348d53af429541` |
| `any/n32g43x.bin` | N32G43x (N32G432 / N32G435), any start address | 1.20.0 | 96036 | depends on the keyboard | 2208 | `a7da1693939679241a674933fbe849c121a0fa98668143bf895684cab5ad490a` |
| `any/at32f405-small.bin` | Artery AT32F402 / AT32F405, any start address | 1.20.0 | 64764 | depends on the keyboard | 29520 | `1933274d75b2c4bc9c540756540bec77b839b314e60e14f8a6380edcb5d4ba11` |
| `any/stm32f405-small.bin` | STM32F405 / F407, Geehy APM32F405 / F407, any start address | 1.20.0 | 61844 | depends on the keyboard | 50800 | `d8898065085f2bee0b499f3cf64bcd4cf9ac02bcab1d38e9127a43e678f96ae9` |
| `any/stm32f401-small.bin` | STM32F401 / F411, any start address | 1.20.0 | 61240 | depends on the keyboard | 18092 | `594a360d86f53c4e1c9fa76f9c5d52770d961e6f437c1771c52e6adbb3ebb3bb` |
| `any/gd32f303-small.bin` | GD32F303, any start address | 1.20.0 | 62436 | depends on the keyboard | 5040 | `a4a16c9ed5f20aa12e93d7384d79eb5cd00bab59be303ab02e62250da3030651` |
| `any/n32g43x-small.bin` | N32G43x (N32G432 / N32G435), any start address | 1.20.0 | 61568 | depends on the keyboard | 3736 | `cfb15b36bb851777a0f18070a4fa5e016742f3092a49b3b4a2549b40e8386b3e` |
| `any/soul-ch32v.bin` | ch32v30x, starts at 0x08000000 | 1.20.0 | 140028 | 15620 | 4452 | `992276594ade7dc64ba86df0aa5acd82301b11162c552cfe31d24d5b04a36988` |
| `any/soul-ch32v-96k.bin` | ch32v30x, starts at 0x08000000 | 1.20.0 | 140716 | 6740 | 19672 | `46b6957815bfe7f9469eda848c3d8c9889202bdac0eaad43eb1f6c1f5824df6b` |
| `any/soul-ch32v-xsyd.bin` | ch32v30x, starts at 0x08004000 | 1.20.0 | 134492 | 4772 | 4452 | `809647e027ad4277f4becfea74dd63e510a7e9b78e24b8d35b3c2e951938a226` |
| `any/soul-ch32v-mchose.bin` | ch32v30x, starts at 0x08005000 | 1.20.0 | 134496 | 672 | 4452 | `dd1384c3e309fc6812b5b07ae01b4f44dd21179a462885c8c8841d75c402290e` |
| `any/soul-hpm.bin` | hpm5300, starts at 0x80003000 | 1.20.0 | 163328 | 836672 | 9224 | `50df405fa153a2ee8954d24817b86fa3be7b90ea957067e3d5487a9cc5e2606b` |
| `any/soul-hpm-sparklink.bin` | hpm5300, starts at 0x80021000 | 1.20.0 | 152232 | 106520 | 9224 | `05771e36b95302608b8558f11ea489376ee487937664502e178312992b20500c` |
| `any/soul-n32h.bin` | n32h48x, starts at 0x08008000 | 1.20.0 | 107324 | 23748 | 62416 | `17fd8ad4b5475e06b9833fba65713f37c7354630dd30db1b3d5fafe1e93b7983` |
| `any/soul-m480.bin` | m480, starts at 0x00000000 | 1.20.0 | 102584 | 110408 | 46512 | `c18ef16380ffeba4a22f21ee3d8a42ec3a32d2f2f3f958926edd8090aa0e689f` |
| `any/soul-ch58x.bin` | ch584, starts at 0x00005000 | 1.20.0 | 123392 | 200192 | 5076 | `34a2dc4d4cd2cdb32b64646e7fc7b63695d85079e83950f5e86f063c451c2d9a` |
| `any/soul-ch58x-hs.bin` | ch585, starts at 0x00005000 | 1.20.0 | 127488 | 196096 | 3548 | `af35a78d411ed4ed967a88ed5d970b302b4bf72a7fe616cd0b8f8685fe4ebcd3` |
