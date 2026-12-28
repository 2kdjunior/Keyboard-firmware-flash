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
| `Soul68HE-v2.17.bin` | MAD68 HE Limited | 2.17 | 115126 | 671324 | 67780 | `ae25da60c8ca8b7d9c74aba2429eb6f59c760aae4aa12b89d429a3b6f16ba432` |
| `soul-v1/soul-v1-k56.bin` | MadLions V1 boards, 56 keys | 2.17 | 114454 | 671996 | 73852 | `0d3b11c136e8115cfc57c4f543eb31ea02ad5d135464383af5caf84197b666d5` |
| `soul-v1/soul-v1-k57.bin` | MadLions V1 boards, 57 keys | 2.17 | 114634 | 671816 | 73284 | `8cb066d289cd897a70d2abc77a8fc7648bb1fc29216e50abb6301e2ce03f61e6` |
| `soul-v1/soul-v1-k58.bin` | MadLions V1 boards, 58 keys | 2.17 | 114290 | 672160 | 72796 | `485af61168f868c741c8adb095bf465da39bde23ba59fa7fd81c4b06fab35929` |
| `soul-v1/soul-v1-k59.bin` | MadLions V1 boards, 59 keys | 2.17 | 114630 | 671820 | 72252 | `9b8248ecef7771c60de00734b7e43314699dd6afdac9d614f1d59f71ed54d669` |
| `soul-v1/soul-v1-k60.bin` | MadLions V1 boards, 60 keys | 2.17 | 114546 | 671904 | 71780 | `3769d52042defc22e2481564fb7836a645ba08e36d0431e7d7c88778f9cbd881` |
| `soul-v1/soul-v1-k61.bin` | MadLions V1 boards, 61 keys | 2.17 | 114574 | 671876 | 71212 | `72a96165db62910cb440ce7576e5a71e7010564ff8775d19af8017313e961bc6` |
| `soul-v1/soul-v1-k62.bin` | MadLions V1 boards, 62 keys | 2.17 | 114250 | 672200 | 70724 | `da7935b44a216f0c6d80f50bdd73de5aa65e772090327d89d51576e6dab84f83` |
| `soul-v1/soul-v1-k63.bin` | MadLions V1 boards, 63 keys | 2.17 | 114478 | 671972 | 70188 | `6a6e515da6c6684428a732e01b5d1c2a1f49f452b290e50a20ab6951fa3bd793` |
| `soul-v1/soul-v1-k64.bin` | MadLions V1 boards, 64 keys | 2.17 | 114346 | 672104 | 69708 | `c2f4416810ccfe619963023d7cd9a9ead0eb1277f3d09a7840980703451678d8` |
| `soul-v1/soul-v1-k65.bin` | MadLions V1 boards, 65 keys | 2.17 | 114510 | 671940 | 69076 | `b4433bc27d25b1a206d359bc6521c3954a377f22ac504627a8ac452c22fe4464` |
| `soul-v1/soul-v1-k66.bin` | MadLions V1 boards, 66 keys | 2.17 | 114226 | 672224 | 68596 | `013252d8dcdb35616a1ab9376d46e9e08dfcc8c24675026d53afce7f6fb1189e` |
| `soul-v1/soul-v1-k67.bin` | MadLions V1 boards, 67 keys | 2.17 | 114546 | 671904 | 68052 | `6bcb1a3f985d006be452f03b86247c0a576dcc9dc971bd4ae05ecadddeddb02d` |
| `soul-v1/soul-v1-k68.bin` | MadLions V1 boards, 68 keys | 2.17 | 114506 | 671944 | 67572 | `cb7b03cda151c110a7e0f33fe7f1009a4167411318584ed1165505d6c14bece8` |
| `soul-v1/soul-v1-k69.bin` | MadLions V1 boards, 69 keys | 2.17 | 114598 | 671852 | 67012 | `13d6a119ad2603c0f2e589f57f4d3169aed232e4ba00c4bce428f175f02b9574` |
| `soul-v1/soul-v1-k70.bin` | MadLions V1 boards, 70 keys | 2.17 | 114362 | 672088 | 66524 | `011dbe6ae7542af10525f9825d8e7dc19347bd9aa5a78ab2c13291509392a0a7` |
| `soul-v1/soul-v1-k71.bin` | MadLions V1 boards, 71 keys | 2.17 | 114542 | 671908 | 65988 | `1dd42bf20af7e6468136f5ec31f7875a184db4bf0d7b5b723ea2a131d68bbfe7` |
| `soul-v1/soul-v1-k72.bin` | MadLions V1 boards, 72 keys | 2.17 | 114474 | 671976 | 65500 | `5986cb8a09eb8557ebb31e2643d36c41c4c2a99a22e9c85936eb55c2d3ec4232` |
| `soul-v1/soul-v1-k73.bin` | MadLions V1 boards, 73 keys | 2.17 | 114590 | 671860 | 64940 | `bc654701167c25f46bd8433a30f226ae1fbd6395873abe5b6bb8d58b44d076d7` |
| `soul-v1/soul-v1-k74.bin` | MadLions V1 boards, 74 keys | 2.17 | 114250 | 672200 | 64452 | `ddc4f7a8944b16512a3100f1efb8b6ffb2f65cc34e70731096ed11529efe4c11` |
| `soul-v1/soul-v1-k75.bin` | MadLions V1 boards, 75 keys | 2.17 | 114570 | 671880 | 63908 | `6dc7bb7e02ff831156436b247c40942f72020e09221cabc1189e4254383c43f5` |
| `soul-at32/Soul-AT32-v1.20.0.bin` | Any AT32F405, chip's recovery mode | 1.20.0 | 86820 | 1244 | 25324 | `c8ff8372947bd9d6bac601cb7c193e2866b8113136dd8de6b08d993dbf6ffaad` |
| `soul-at32/Soul-AT32-ML2-v1.20.0.bin` | MadLions V2 updater | 1.20.0 | 128952 | 72 | 3392 | `508838fa527c25dc2fce34c3bed98887765f3a8204b0bda0b2851656f71bc2e7` |
| `soul-at32/Soul-AT32-ML2-test-v1.20.0.bin` | MadLions V2 updater, start-up test | 1.20.0 | 123508 | 5516 | 5088 | `47bde79f70798cc494fcc2e08362dfc8e99ea6e125529b382fca9e14a0b81b9e` |
| `soul-at32/Soul-AT32-RY-v1.20.0.bin` | RongYuan updater | 1.20.0 | 140820 | 2540 | 3984 | `a17d1e17e114106cedc1ab2f4ba1ad92a7db7e4cd4f73d6a03344dabc7f3fa14` |
| `soul-at32/Soul-AT32-W669-v1.20.0.bin` | Witmod W669 updater | 1.20.0 | 120308 | 852 | 8400 | `00d0064b58ea3b869ea57cd187fc682bfacdeb10fdf231e00454d7348d7f8970` |
| `nuphy/Soul-NuPhy-Air75HE-v2.17.bin` | NuPhy Air75 HE | 2.17 | 112704 | 118800 | 34304 | `39391ae2f0eefdf6657016afdbb3ca105f40c2e27a72f6fd55a2cb7613020b75` |
| `keychron/Soul-Keychron-K10-HE-ANSI-v2.17.bin` | Keychron K10 HE ANSI | 2.17 | 86400 | 44672 | 4940 | `ba6f601464908e2e8cb600efbe1b4c2e7cc2c03dbdb23251f0caac7dca2f0b33` |
| `keychron/Soul-Keychron-K10-HE-ISO-v2.17.bin` | Keychron K10 HE ISO | 2.17 | 86448 | 44624 | 4548 | `036e0409d38827f877a08fbd10690e8c9f3878043f0b2e569120cea32edad128` |
| `keychron/Soul-Keychron-K2-HE-ANSI-v2.17.bin` | Keychron K2 HE ANSI | 2.17 | 87568 | 43504 | 11500 | `5105dda9ebcfbe20428eb2116e375c9ab18858219eae91bffb062acead1235d3` |
| `keychron/Soul-Keychron-K2-HE-ISO-v2.17.bin` | Keychron K2 HE ISO | 2.17 | 87628 | 43444 | 11092 | `00a4508dc49d78c12e0fb8f5cc8c4d536c528c93857c29678efa709ffa592f05` |
| `keychron/Soul-Keychron-K2-HE-JIS-v2.17.bin` | Keychron K2 HE JIS | 2.17 | 87628 | 43444 | 10356 | `737773a36c3f4de3264050eadbe7105c5533bd3dff23e62eb60100fb2a8a40b6` |
| `keychron/Soul-Keychron-K4-HE-ANSI-v2.17.bin` | Keychron K4 HE ANSI | 2.17 | 86288 | 44784 | 6420 | `f017c6366f2218a86b9fe62d671777a0f78281854485c34c5ff383aa3c4d61ef` |
| `keychron/Soul-Keychron-K4-HE-ISO-v2.17.bin` | Keychron K4 HE ISO | 2.17 | 86312 | 44760 | 6020 | `685a427af6e08a19255f1a9f6366af904b73d163511ae7a75575407d06a0850b` |
| `keychron/Soul-Keychron-K4-HE-JIS-v2.17.bin` | Keychron K4 HE JIS | 2.17 | 86336 | 44736 | 5308 | `6b111b55bdcd7fd1b9c992417c5e3d71f3f8996fc628598a0ea8778c4db45c19` |
| `keychron/Soul-Keychron-K6-HE-ANSI-v2.17.bin` | Keychron K6 HE ANSI | 2.17 | 87536 | 43536 | 17340 | `990eb0eac53cf43e9c912dd0a0fe7f676c2ceceecf4517066bc554a5b1ccdc6d` |
| `keychron/Soul-Keychron-K8-HE-ANSI-v2.17.bin` | Keychron K8 HE ANSI | 2.17 | 87620 | 43452 | 10356 | `499936f519ac3d7c4a945eeed7d3dff255efeba884223fe4517100e1f1e5e714` |
| `keychron/Soul-Keychron-K8-HE-ISO-v2.17.bin` | Keychron K8 HE ISO | 2.17 | 87632 | 43440 | 10004 | `2d78d6b2d50fe1e4bb6ea322964f26daf0fe138d7cd4c7a12df79a8878eb4d60` |
| `keychron/Soul-Keychron-K8-HE-JIS-v2.17.bin` | Keychron K8 HE JIS | 2.17 | 87696 | 43376 | 8860 | `b1f912f89a89c1997d3ed9a3e7b5d3086fe2f4ee37971df6a68fec3e78d6683d` |
| `keychron/Soul-Keychron-Q0-HE-v2.17.bin` | Keychron Q0 HE | 2.17 | 80192 | 50880 | 32324 | `db5ef54b5e43da4b7f068827fa05d5b19e6df1af08e3d425987027eab0d5d656` |
| `keychron/Soul-Keychron-Q12-HE-ANSI-v2.17.bin` | Keychron Q12 HE ANSI | 2.17 | 86472 | 44600 | 5308 | `ba9015eeebc1f256c36d70b6b126d4aa8b3f786b81cff185ea21a836bbe3cb8d` |
| `keychron/Soul-Keychron-Q12-HE-ISO-v2.17.bin` | Keychron Q12 HE ISO | 2.17 | 86484 | 44588 | 4956 | `1d428b5fcfa65eecdac85c55a546e2e45307b6cbc489d7dc013c82b5a6645299` |
| `keychron/Soul-Keychron-Q1-HE-ANSI-v2.17.bin` | Keychron Q1 HE ANSI | 2.17 | 87512 | 43560 | 12228 | `967c3a36f907db5473ad594e5ff04b6506956994a6e7dbee2e6fa5392901b5ab` |
| `keychron/Soul-Keychron-Q1-HE-ISO-v2.17.bin` | Keychron Q1 HE ISO | 2.17 | 87780 | 43292 | 11844 | `a3e46acf8fd6f9e6534322faad9c35bd00dac62966210300309b359c7eb7291d` |
| `keychron/Soul-Keychron-Q1-HE-JIS-v2.17.bin` | Keychron Q1 HE JIS | 2.17 | 87600 | 43472 | 10732 | `f1901fd0fc575eee31d40253ea352ee07f008c67e04b9f1553e1885573c611f0` |
| `keychron/Soul-Keychron-Q2-HE-ANSI-v2.17.bin` | Keychron Q2 HE ANSI | 2.17 | 87460 | 43612 | 17700 | `3e89d52ced4a68c2123877de1b9037e1a54da58c53d23743d28524fd8e0be48f` |
| `keychron/Soul-Keychron-Q3-HE-ANSI-v2.17.bin` | Keychron Q3 HE ANSI | 2.17 | 87740 | 43332 | 10004 | `35c91006aabaf8b79bf3c2105f94aa1f2d845fc0c8d185ff888bad0f6b56c291` |
| `keychron/Soul-Keychron-Q3-HE-ISO-v2.17.bin` | Keychron Q3 HE ISO | 2.17 | 87792 | 43280 | 9588 | `97daf28b137221e0bcc7a2bfaad42aa4b0b3e72a7e5b8fde45514d5ebec4b9f3` |
| `keychron/Soul-Keychron-Q3-HE-JIS-v2.17.bin` | Keychron Q3 HE JIS | 2.17 | 87832 | 43240 | 8500 | `1b83b0fd243395117fd6f128de131335f281115833b66f229866419ac9f352b5` |
| `keychron/Soul-Keychron-Q4-HE-ANSI-v2.17.bin` | Keychron Q4 HE ANSI | 2.17 | 87168 | 43904 | 19988 | `0ddabd373e863f2cd7cd4edee0c3855c4d1ee02276743f7a09fec05a07935065` |
| `keychron/Soul-Keychron-Q5-HE-ANSI-v2.17.bin` | Keychron Q5 HE ANSI | 2.17 | 86268 | 44804 | 5676 | `5a02194a2c2d12e09249c64d312baa3d7c77868c40f172acc4126d29a82cdd39` |
| `keychron/Soul-Keychron-Q5-HE-ISO-v2.17.bin` | Keychron Q5 HE ISO | 2.17 | 86476 | 44596 | 5308 | `b1952f5ce110d84535eaa417e24516e1e6f44ba16bf36f7af09143b0d367b330` |
| `keychron/Soul-Keychron-Q5-HE-JIS-v2.17.bin` | Keychron Q5 HE JIS | 2.17 | 86332 | 44740 | 4228 | `1047d8bb7f2dc4d58dc13f23f24a96fa96974e9fafc739e3383a7f0a715d13fd` |
| `keychron/Soul-Keychron-Q6-HE-ANSI-v2.17.bin` | Keychron Q6 HE ANSI | 2.17 | 86588 | 44484 | 3092 | `a265050f858027bd03be3c4318434ec00ff62ebc6436e92a6c22e54a7917a1e8` |
| `keychron/Soul-Keychron-Q6-HE-ISO-v2.17.bin` | Keychron Q6 HE ISO | 2.17 | 86464 | 44608 | 4644 | `047b9eeaed9f88f46565f9ca7fa7a0a1da6fa9db595d5453b22e94a0d2c2e18d` |
| `keychron/Soul-Keychron-Q6-HE-JIS-v2.17.bin` | Keychron Q6 HE JIS | 2.17 | 86032 | 45040 | 4460 | `4d9d6172161a0ebf57ed228a629eef10e1460ed4f1f82b7c0281af172acee41d` |
| `keychron/Soul-Keychron-L1-HE-ANSI-v2.17.bin` | Lemokey L1 HE ANSI | 2.17 | 87324 | 43748 | 10732 | `fe0b47643b5b526a2bdae03dacc055d680684c00eafe9e282bd473bd07123e57` |
| `keychron/Soul-Keychron-P1-HE-ANSI-v2.17.bin` | Lemokey P1 HE ANSI | 2.17 | 87380 | 43692 | 12228 | `46399a276b1df3a21956d08f096db6b0546b2d78b7525ea444184a7ca32cf4a6` |
| `keychron/Soul-Keychron-P1-HE-ISO-v2.17.bin` | Lemokey P1 HE ISO | 2.17 | 87620 | 43452 | 11844 | `fe733e40bb65414631f5e379d4ff30af244ecbe4ab3348f7822118c072ec97f8` |
| `keychron/Soul-Keychron-P1-HE-JIS-v2.17.bin` | Lemokey P1 HE JIS | 2.17 | 87444 | 43628 | 10732 | `c7cf360a6030319b95ac53f81450fe49e4c07e2d6a2211eab3c877625e3d8236` |
| `keychron/Soul-Keychron-P2-HE-ANSI-v2.17.bin` | Lemokey P2 HE ANSI | 2.17 | 87236 | 43836 | 18212 | `8adb76a83e59f19082489cbd0620fe0aba0b4264fd731a62e4286fbdfc266d06` |
| `keychron/Soul-Keychron-P3-HE-ANSI-v2.17.bin` | Lemokey P3 HE ANSI | 2.17 | 87488 | 43584 | 10356 | `18c09627dded71693066ed4d46c2d8967d755fbc738b354e0e9bf15b15dd591f` |
| `wooting/Soul-Wooting-80HE-v2.17.bin` | Wooting 80HE | 2.17 | 83456 | 408088 | 133744 | `399f82f34fc02aea710d89f6936b596116b81d6c99de80d2ddabddd1c9f7be61` |
| `wooting/Soul-Wooting-60HEplus-v2.17.bin` | Wooting 60HE+ | 2.17 | 81152 | 152384 | 12864 | `3895a03c868fbe72a7fe3ff2c2aaa56c205ffc60987033d4c7fde1dba2aa5948` |
| `ch32v/Soul-CH32V-v1.20.0.bin` | WCH CH32V30x, 64 KB RAM | 1.20.0 | 140012 | 15636 | 4452 | `f4b62236b23f985e514e7eadc8fae8ae0e45a116091de3dbb8e73ad1abce3f3f` |
| `ch32v/Soul-CH32V-96K-v1.20.0.bin` | WCH CH32V30x, 96 KB RAM | 1.20.0 | 140708 | 6748 | 19672 | `be804a32a8e1defe6cfe06a0aee6c9ed64c70824b866deaa6551f980c6628a1b` |
| `hpm/Soul-HPM-v1.20.0.bin` | HPMicro HPM5300, chip's own loader | 1.20.0 | 163328 | 836688 | 9224 | `8291ece95dceb94b7194e1d84fc6ae1d7ce986203216048dc548cc8dc140912b` |
| `hpm/Soul-HPM-SparkLink-v1.20.0.bin` | HPMicro HPM5300, SparkLink loader | 1.20.0 | 152224 | 106528 | 9224 | `2749d7ec49b9036a93c0c2f948f7a31b83068ac92bf5dc6529ee9916a2c4b76f` |
| `m480/Soul-M480-v1.20.0.bin` | Nuvoton M480 | 1.20.0 | 102572 | 110420 | 46512 | `f190a56c6dab2c0ebd422fe98061cc4ec4c96f32488c1ab8a86c328db8d0bc5a` |
| `nations/Soul-N32H-v1.20.0.bin` | Nations N32H48x | 1.20.0 | 107316 | 23756 | 62416 | `70caf2992bd72be814904e43423ad17e8f576f36de723a9537e7f6966a7e548e` |
| `any/at32f405.bin` | Artery AT32F402 / AT32F405, any start address | 1.20.0 | 131944 | depends on the keyboard | 3288 | `ee05d4fadf6cdf4affa7a745d0ab9fc1540e4b62acc752a3bb7fe560789166f7` |
| `any/stm32f405.bin` | STM32F405 / F407, Geehy APM32F405 / F407, any start address | 1.20.0 | 106996 | depends on the keyboard | 44544 | `f2ed42d0ca9d6ee4388e173e6c9f01a2a8d149464eab631310f9827cfd19cb2f` |
| `any/stm32f401.bin` | STM32F401 / F411, any start address | 1.20.0 | 106644 | depends on the keyboard | 11840 | `690fef3afeab9d8cfff7d5136271a5b7ef4c6e41dc013234fe304fe3c17d08ec` |
| `any/gd32f303.bin` | GD32F303, any start address | 1.20.0 | 97352 | depends on the keyboard | 2844 | `25596d9019b59f65250d7856bd36e6f3b0f7dd6f19ae2f08878348ca534e800a` |
| `any/n32g43x.bin` | N32G43x (N32G432 / N32G435), any start address | 1.20.0 | 96024 | depends on the keyboard | 2208 | `a63b6886d7f61dcb3d886ea1bc372b18dd1d2ef2e681469036405b8e51c22678` |
| `any/at32f405-small.bin` | Artery AT32F402 / AT32F405, any start address | 1.20.0 | 64764 | depends on the keyboard | 29520 | `1933274d75b2c4bc9c540756540bec77b839b314e60e14f8a6380edcb5d4ba11` |
| `any/stm32f405-small.bin` | STM32F405 / F407, Geehy APM32F405 / F407, any start address | 1.20.0 | 61844 | depends on the keyboard | 50800 | `d8898065085f2bee0b499f3cf64bcd4cf9ac02bcab1d38e9127a43e678f96ae9` |
| `any/stm32f401-small.bin` | STM32F401 / F411, any start address | 1.20.0 | 61240 | depends on the keyboard | 18092 | `594a360d86f53c4e1c9fa76f9c5d52770d961e6f437c1771c52e6adbb3ebb3bb` |
| `any/gd32f303-small.bin` | GD32F303, any start address | 1.20.0 | 62436 | depends on the keyboard | 5040 | `a4a16c9ed5f20aa12e93d7384d79eb5cd00bab59be303ab02e62250da3030651` |
| `any/n32g43x-small.bin` | N32G43x (N32G432 / N32G435), any start address | 1.20.0 | 61568 | depends on the keyboard | 3736 | `cfb15b36bb851777a0f18070a4fa5e016742f3092a49b3b4a2549b40e8386b3e` |
| `any/soul-ch32v.bin` | ch32v30x, starts at 0x08000000 | 1.20.0 | 140012 | 15636 | 4452 | `f4b62236b23f985e514e7eadc8fae8ae0e45a116091de3dbb8e73ad1abce3f3f` |
| `any/soul-ch32v-96k.bin` | ch32v30x, starts at 0x08000000 | 1.20.0 | 140708 | 6748 | 19672 | `be804a32a8e1defe6cfe06a0aee6c9ed64c70824b866deaa6551f980c6628a1b` |
| `any/soul-ch32v-xsyd.bin` | ch32v30x, starts at 0x08004000 | 1.20.0 | 134472 | 4792 | 4452 | `5d698e42eac9dcc1fbe21401dc69b3a2b4277a35fa50abd0888a4ad90c6c630e` |
| `any/soul-ch32v-mchose.bin` | ch32v30x, starts at 0x08005000 | 1.20.0 | 134476 | 692 | 4452 | `94f63536705677e1ffeda06fe42e5fb24504a80cab9eefbc0140f565b6b23040` |
| `any/soul-hpm.bin` | hpm5300, starts at 0x80003000 | 1.20.0 | 163328 | 836688 | 9224 | `8291ece95dceb94b7194e1d84fc6ae1d7ce986203216048dc548cc8dc140912b` |
| `any/soul-hpm-sparklink.bin` | hpm5300, starts at 0x80021000 | 1.20.0 | 152224 | 106528 | 9224 | `2749d7ec49b9036a93c0c2f948f7a31b83068ac92bf5dc6529ee9916a2c4b76f` |
| `any/soul-n32h.bin` | n32h48x, starts at 0x08008000 | 1.20.0 | 107316 | 23756 | 62416 | `70caf2992bd72be814904e43423ad17e8f576f36de723a9537e7f6966a7e548e` |
| `any/soul-m480.bin` | m480, starts at 0x00000000 | 1.20.0 | 102572 | 110420 | 46512 | `f190a56c6dab2c0ebd422fe98061cc4ec4c96f32488c1ab8a86c328db8d0bc5a` |
| `any/soul-ch58x.bin` | ch584, starts at 0x00005000 | 1.20.0 | 123380 | 200204 | 5076 | `9a65cc89116e862e51f86c4afda4e4a15b464abcd5664ec5f3dff144c55898a5` |
| `any/soul-ch58x-hs.bin` | ch585, starts at 0x00005000 | 1.20.0 | 127476 | 196108 | 3548 | `2751e1d9d4e36052a1c55bcbaa0310aa1eb049472f1eaf3e7caac1a375bec3c1` |
