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
| `Soul68HE-v2.19.bin` | MAD68 HE Limited | 2.19 | 124638 | 661812 | 66884 | `bc8435cee002586ad7fa8c5a5212d84dc03423a57528e2e74319adfecb75c4fa` |
| `soul-v1/soul-v1-k56.bin` | MadLions V1 boards, 56 keys | 2.19 | 123946 | 662504 | 72964 | `585c25fa684b04309d4a2ae2a6ea716e9fda67ec40aea91a86b7a83a0bbb4ae7` |
| `soul-v1/soul-v1-k57.bin` | MadLions V1 boards, 57 keys | 2.19 | 124114 | 662336 | 72388 | `20455ebbb15b2d707f288351e23a702fb4f2ee0b80ac61422473016825bbc01f` |
| `soul-v1/soul-v1-k58.bin` | MadLions V1 boards, 58 keys | 2.19 | 123862 | 662588 | 71900 | `f910e95e3588869304046976195e4054eb9a6a997cfbd7e78d92482e302bf97a` |
| `soul-v1/soul-v1-k59.bin` | MadLions V1 boards, 59 keys | 2.19 | 124102 | 662348 | 71356 | `aa97eea89deeb31886d5e725b80fa4ae19bb82c40e12bd05e421c8c1df3b4bc1` |
| `soul-v1/soul-v1-k60.bin` | MadLions V1 boards, 60 keys | 2.19 | 124014 | 662436 | 70884 | `4b409c41e06e3544583756044f9fea2ceb70362657eb2054958d0149c2e11045` |
| `soul-v1/soul-v1-k61.bin` | MadLions V1 boards, 61 keys | 2.19 | 124042 | 662408 | 70316 | `44f2324067afeca268fa2bc4530546e5c8445b4dfb511390b0c07dc8c6e4c8fd` |
| `soul-v1/soul-v1-k62.bin` | MadLions V1 boards, 62 keys | 2.19 | 123842 | 662608 | 69828 | `9697f3ebda362dc4c53c0ce98b4bafd4185327b870864841e0eb6074e9fa7974` |
| `soul-v1/soul-v1-k63.bin` | MadLions V1 boards, 63 keys | 2.19 | 123970 | 662480 | 69292 | `6e6845126f88ad65c305c10c384c202c4361a42e3d71552b6538088e622baf13` |
| `soul-v1/soul-v1-k64.bin` | MadLions V1 boards, 64 keys | 2.19 | 123834 | 662616 | 68812 | `1b78468c4c6c1acb4b2d4e79df2a8d00ec12768a2436f79c9ba0913109c8de40` |
| `soul-v1/soul-v1-k65.bin` | MadLions V1 boards, 65 keys | 2.19 | 123986 | 662464 | 68188 | `dbcd252b3299c1e3a3890490ed293eb2f4049cbc84313c7f8eb8d41a5ee9de50` |
| `soul-v1/soul-v1-k66.bin` | MadLions V1 boards, 66 keys | 2.19 | 123810 | 662640 | 67700 | `5c88fbb85ea61cf367a3f64643d13a02d51fa347bcab6e3cfb6cddfac5fda911` |
| `soul-v1/soul-v1-k67.bin` | MadLions V1 boards, 67 keys | 2.19 | 124018 | 662432 | 67164 | `03d7faf0940a18d4dd71fc8135ec64e281cabf3a893baa94d755d051e3b22020` |
| `soul-v1/soul-v1-k68.bin` | MadLions V1 boards, 68 keys | 2.19 | 123978 | 662472 | 66676 | `7d89b5d63c1d8f042d7ed7a2939c1d94c8f60f696be31c4b4e233deca37180fe` |
| `soul-v1/soul-v1-k69.bin` | MadLions V1 boards, 69 keys | 2.19 | 124066 | 662384 | 66116 | `fc8db03148401b403c219644260ef25499a32e4e1b3f8346950e382bcf663ae2` |
| `soul-v1/soul-v1-k70.bin` | MadLions V1 boards, 70 keys | 2.19 | 123954 | 662496 | 65636 | `0a506178363b49688f49b3849e1f4921e70596ca5182953fcafe3f9c92dc5dd7` |
| `soul-v1/soul-v1-k71.bin` | MadLions V1 boards, 71 keys | 2.19 | 124034 | 662416 | 65092 | `7c4b06f9ff75363cfc294a3319a1ce03b704b0473a3586367df2ad8c04de700e` |
| `soul-v1/soul-v1-k72.bin` | MadLions V1 boards, 72 keys | 2.19 | 123966 | 662484 | 64612 | `b3e99a56d391ddc7968f6c68ca28779998b7301a70b4c46c9f403fdabeffe7f9` |
| `soul-v1/soul-v1-k73.bin` | MadLions V1 boards, 73 keys | 2.19 | 124066 | 662384 | 64044 | `93b38fee8061f41b085247bfeb40f1f24d95ced5711945160ec0dce4d7027f63` |
| `soul-v1/soul-v1-k74.bin` | MadLions V1 boards, 74 keys | 2.19 | 123834 | 662616 | 63564 | `77505b9c8b28015d21016742ca867578659f5a832bab0efed916b4370a7ea394` |
| `soul-v1/soul-v1-k75.bin` | MadLions V1 boards, 75 keys | 2.19 | 124050 | 662400 | 63020 | `6ef9f94d078eae9f6ffb0921693dff5eeba49a2472ff81583988c325f4bd13a5` |
| `soul-at32/Soul-AT32-v1.22.0.bin` | Any AT32F405, chip's recovery mode | 1.22.0 | 85244 | 2820 | 24884 | `6139c65c5e7f44f375902750f33202f65fd43e91a466b18ae3d5a3bdbea6edec` |
| `soul-at32/Soul-AT32-setup-v1.22.0.bin` | Any AT32F405, recovery mode, with the key finder | 1.22.0 | 82984 | 5080 | 24924 | `631f1ed24f8cf75e87a049e230f69604054c7f7454043d97c26453b6f3c93bfc` |
| `soul-at32/Soul-AT32-ML2-v1.22.0.bin` | MadLions V2 updater | 1.22.0 | 128792 | 232 | 2536 | `c95b28911dcfe5d6c2efed022883011334f6ddc04ac7080b905d6345e9476cd4` |
| `soul-at32/Soul-AT32-ML2-setup-v1.22.0.bin` | MadLions V2 updater, with the key finder | 1.22.0 | 126664 | 2360 | 2576 | `1bd466983a19681933b97664edc378e491dcd7b7a5a5c8a7c2af26923fe9b1e2` |
| `soul-at32/Soul-AT32-ML2-test-v1.22.0.bin` | MadLions V2 updater, start-up test | 1.22.0 | 120552 | 8472 | 4208 | `b74a6fbf3c349893904b414adf781fd43dfa455a0a5e5892602da21b8c8124d0` |
| `soul-at32/Soul-AT32-RY-v1.22.0.bin` | RongYuan updater | 1.22.0 | 137376 | 5984 | 3112 | `d4da5ce2b65e82cad95176f51c44fff85785a2b4fcf499f4adf774277883c2db` |
| `soul-at32/Soul-AT32-W669-v1.22.0.bin` | Witmod W669 updater | 1.22.0 | 119640 | 1196 | 7956 | `efc3c2b3e0488bdfe4868b153ca57b2afd7a8069d99422cc28b2c7aa65072bd0` |
| `soul-at32/Soul-AT32-W669-setup-v1.22.0.bin` | Witmod W669 updater, with the key finder | 1.22.0 | 119000 | 2632 | 7584 | `b8e25d568232dab17c5c3aad94034aab0f6bd102f4d57da3e547d9c98c77b1fa` |
| `nuphy/Soul-NuPhy-Air75HE-v2.19.bin` | NuPhy Air75 HE | 2.19 | 112704 | 110040 | 33424 | `ca6ecf98c56ade8fb526132c7eeea118597a745dd7479a1309ad6a4be688337a` |
| `keychron/Soul-Keychron-K10-HE-ANSI-v2.19.bin` | Keychron K10 HE ANSI | 2.19 | 94848 | 36224 | 4060 | `27d5f3566564739d47c97066fbf9c9dbd7c29ae486c722b45b3dc7c60e28f634` |
| `keychron/Soul-Keychron-K10-HE-ISO-v2.19.bin` | Keychron K10 HE ISO | 2.19 | 94904 | 36168 | 3668 | `1416f15cbddc0aeba34baf3d92a1d8784e66665ccaaba6143d29ed9191c3dd27` |
| `keychron/Soul-Keychron-K2-HE-ANSI-v2.19.bin` | Keychron K2 HE ANSI | 2.19 | 96056 | 35016 | 10620 | `62fa69746ad5281cc885f01e2ae21bc4cbf107d2cadb1c6d9c55c6bfe44729ab` |
| `keychron/Soul-Keychron-K2-HE-ISO-v2.19.bin` | Keychron K2 HE ISO | 2.19 | 96116 | 34956 | 10220 | `03d0822deed77dfabde629b83602139d0c90b0c9aafa2c2778b5347d7fc14ca8` |
| `keychron/Soul-Keychron-K2-HE-JIS-v2.19.bin` | Keychron K2 HE JIS | 2.19 | 96108 | 34964 | 9484 | `cde4f3e4314b73e37566d9f1ef2e403c5aa2b0c1f23a8b44bc97ec774e2e840d` |
| `keychron/Soul-Keychron-K4-HE-ANSI-v2.19.bin` | Keychron K4 HE ANSI | 2.19 | 94752 | 36320 | 5540 | `e6fa294ea46d4b163c519dca932b61f604fb2e55100710018f663673e9882a46` |
| `keychron/Soul-Keychron-K4-HE-ISO-v2.19.bin` | Keychron K4 HE ISO | 2.19 | 94776 | 36296 | 5140 | `f2cb783b536749d224943791cef76d94d6b8c5d94dcd4c734433fc67ce61788e` |
| `keychron/Soul-Keychron-K4-HE-JIS-v2.19.bin` | Keychron K4 HE JIS | 2.19 | 94808 | 36264 | 4428 | `386a7f8ceb619ece37e435c1b69d8a4388c0f892a4b02c98c39e780a8134211b` |
| `keychron/Soul-Keychron-K6-HE-ANSI-v2.19.bin` | Keychron K6 HE ANSI | 2.19 | 96032 | 35040 | 16460 | `34d057a95eddff2f4f33416c73ea3c0d6fc45388b93debd2adfb7bc856d299b6` |
| `keychron/Soul-Keychron-K8-HE-ANSI-v2.19.bin` | Keychron K8 HE ANSI | 2.19 | 96108 | 34964 | 9484 | `45b3758309c05d545003608d36e048bd74dcaf743b9ea2af7192d4450bf116b6` |
| `keychron/Soul-Keychron-K8-HE-ISO-v2.19.bin` | Keychron K8 HE ISO | 2.19 | 96112 | 34960 | 9124 | `41e2bbce43056981663b1b0b7e952ba4ae4bad934b4fe1d9796ae4e98eaee354` |
| `keychron/Soul-Keychron-K8-HE-JIS-v2.19.bin` | Keychron K8 HE JIS | 2.19 | 96184 | 34888 | 7980 | `ebbf2ba5d6907ac7005e13cf2fba2014b0d592b5e00b152e746735da460970cb` |
| `keychron/Soul-Keychron-Q0-HE-v2.19.bin` | Keychron Q0 HE | 2.19 | 88352 | 42720 | 31452 | `4f8032a54ae2af09b55382042d7b09b8ca831f4c9a26b8b513203c143708baae` |
| `keychron/Soul-Keychron-Q12-HE-ANSI-v2.19.bin` | Keychron Q12 HE ANSI | 2.19 | 94944 | 36128 | 4428 | `4d1e6784c541ad680516492e39834de74f4e7d88ce4033f2d787799f9d13d9ae` |
| `keychron/Soul-Keychron-Q12-HE-ISO-v2.19.bin` | Keychron Q12 HE ISO | 2.19 | 94948 | 36124 | 4076 | `53890731e9d0474246f8e82e06ac36adda17b926dea4142dfd97f36166e26cde` |
| `keychron/Soul-Keychron-Q1-HE-ANSI-v2.19.bin` | Keychron Q1 HE ANSI | 2.19 | 96160 | 34912 | 11356 | `c7ed53b590517179e66f0fdf5e046aa04d669825260a991399c4e4740855e763` |
| `keychron/Soul-Keychron-Q1-HE-ISO-v2.19.bin` | Keychron Q1 HE ISO | 2.19 | 96268 | 34804 | 10972 | `e95cea0270bbc228a08622cce4acc08fdf6ab1735d57d1adec0191f41563229c` |
| `keychron/Soul-Keychron-Q1-HE-JIS-v2.19.bin` | Keychron Q1 HE JIS | 2.19 | 96248 | 34824 | 9860 | `2d53109a162541ab7ecfecdb2d125084e7c66a2617a2096fec8a1f3678e9fcaf` |
| `keychron/Soul-Keychron-Q2-HE-ANSI-v2.19.bin` | Keychron Q2 HE ANSI | 2.19 | 96124 | 34948 | 16828 | `1816523550097c85aa428af82d2ff879a18770173429586e903a19e3ad2dff29` |
| `keychron/Soul-Keychron-Q3-HE-ANSI-v2.19.bin` | Keychron Q3 HE ANSI | 2.19 | 96228 | 34844 | 9124 | `4fe73c9602028cd8c5cc64b68e8b919384071fe06aaad435e65b8a888f446f44` |
| `keychron/Soul-Keychron-Q3-HE-ISO-v2.19.bin` | Keychron Q3 HE ISO | 2.19 | 96280 | 34792 | 8708 | `072b0e8843cfe3112ec14e7d5749e15b42b6012c34c952a1cbc9b06a17d66984` |
| `keychron/Soul-Keychron-Q3-HE-JIS-v2.19.bin` | Keychron Q3 HE JIS | 2.19 | 96320 | 34752 | 7620 | `86cf8221cc5e5ced709622a36b12045d925350ed2a09858d4171d0599e1da17a` |
| `keychron/Soul-Keychron-Q4-HE-ANSI-v2.19.bin` | Keychron Q4 HE ANSI | 2.19 | 95824 | 35248 | 19108 | `301089568c27087551dd360ba528a05ecd170e1ba636cf33c67053e79cc34620` |
| `keychron/Soul-Keychron-Q5-HE-ANSI-v2.19.bin` | Keychron Q5 HE ANSI | 2.19 | 94940 | 36132 | 4796 | `2708e3e7660a90df1e7f63a4a36b9b8c96aa9f5527e4139bf0851462e006ec45` |
| `keychron/Soul-Keychron-Q5-HE-ISO-v2.19.bin` | Keychron Q5 HE ISO | 2.19 | 94948 | 36124 | 4428 | `8c06dab17aa988e78506503d46f27d5c31378395a861b18240842a4989ea729a` |
| `keychron/Soul-Keychron-Q5-HE-JIS-v2.19.bin` | Keychron Q5 HE JIS | 2.19 | 94956 | 36116 | 3348 | `711d8049568dd555b3693a7d98c76037a0f53628b944259481a83d9022a84a2b` |
| `keychron/Soul-Keychron-Q6-HE-ANSI-v2.19.bin` | Keychron Q6 HE ANSI | 2.19 | 95124 | 35948 | 4100 | `3a2d2780861c3736a07280dd26c0c639e088a1b98af1d5c599ea4edd0a00044c` |
| `keychron/Soul-Keychron-Q6-HE-ISO-v2.19.bin` | Keychron Q6 HE ISO | 2.19 | 95120 | 35952 | 3764 | `dd1a3659644d007ef1b39a5e8a5923430112aaaff0436366bcb8c458198a9507` |
| `keychron/Soul-Keychron-Q6-HE-JIS-v2.19.bin` | Keychron Q6 HE JIS | 2.19 | 94696 | 36376 | 3580 | `0837519f3c46ba22941f4fb4a071e960095d121a65581a8d3438f4fd974ac6f1` |
| `keychron/Soul-Keychron-L1-HE-ANSI-v2.19.bin` | Lemokey L1 HE ANSI | 2.19 | 95972 | 35100 | 9860 | `97728c5289c804d17a73f990ae8f00d1bc5b27a3a69a4f9dc6cac8583b0d53f5` |
| `keychron/Soul-Keychron-P1-HE-ANSI-v2.19.bin` | Lemokey P1 HE ANSI | 2.19 | 96028 | 35044 | 11356 | `e5113fc45dd1660ee57ac3411a209ddf298875cb085e75b02aaaa6f2bcc12a36` |
| `keychron/Soul-Keychron-P1-HE-ISO-v2.19.bin` | Lemokey P1 HE ISO | 2.19 | 96108 | 34964 | 10972 | `55275d4d3f6139722a336e44ca258d622f84820000e9104352eaccefc2d1dfb1` |
| `keychron/Soul-Keychron-P1-HE-JIS-v2.19.bin` | Lemokey P1 HE JIS | 2.19 | 96092 | 34980 | 9860 | `ae403d69af89e2a9adda0fb4a015122c028ebb8d8103cbcdec405adb89edf0a6` |
| `keychron/Soul-Keychron-P2-HE-ANSI-v2.19.bin` | Lemokey P2 HE ANSI | 2.19 | 95892 | 35180 | 17340 | `5e729b1d08f19a5c498650e3a35ca9bfe981ad81b7be8d78d63fa41940aac469` |
| `keychron/Soul-Keychron-P3-HE-ANSI-v2.19.bin` | Lemokey P3 HE ANSI | 2.19 | 95968 | 35104 | 9484 | `afb408a223253af6e5fd80ec1f0242702f9509a791b53cab7073b3c0b9c58653` |
| `wooting/Soul-Wooting-80HE-v2.19.bin` | Wooting 80HE | 2.19 | 92160 | 399492 | 132856 | `4c1f565beab9fb0d1e97021577351de9ec39ebf06b2387bf3a969e574a8fec87` |
| `wooting/Soul-Wooting-60HEplus-v2.19.bin` | Wooting 60HE+ | 2.19 | 89856 | 143780 | 11984 | `3653ba720ef093ab1ee7c15a4ef6beeebbcee26c8fe37360cea10593e690eb51` |
| `ch32v/Soul-CH32V-v1.22.0.bin` | WCH CH32V30x, 64 KB RAM | 1.22.0 | 149392 | 6256 | 3988 | `367ec3e3e54547166eb16be6d10f03073863eb9e9091f062dcc454e8b7ac03f9` |
| `ch32v/Soul-CH32V-96K-v1.22.0.bin` | WCH CH32V30x, 96 KB RAM | 1.22.0 | 137792 | 9664 | 19204 | `986f97ad3ab54debbb2d0ac010d6d32b00c6aa79f9bbb4c9b04cc6f9c3f4bfc2` |
| `hpm/Soul-HPM-v1.22.0.bin` | HPMicro HPM5300, chip's own loader | 1.22.0 | 175360 | 824832 | 9224 | `b88e8c0cda1854671bcbd96bd260a860f3c193294297ea710b9005c65ea3fd28` |
| `hpm/Soul-HPM-SparkLink-v1.22.0.bin` | HPMicro HPM5300, SparkLink loader | 1.22.0 | 164072 | 94680 | 9224 | `e6fe1da4deb9c011811c6a6926802b0ff566cfd079af00bc3f8e5936ffbc0a27` |
| `m480/Soul-M480-v1.22.0.bin` | Nuvoton M480 | 1.22.0 | 111348 | 101644 | 45632 | `9a5fe4ae85fa2c1e5de540450225b746d819d357e9367d4e964c3dddfee73781` |
| `nations/Soul-N32H-v1.22.0.bin` | Nations N32H48x | 1.22.0 | 116816 | 14256 | 61536 | `18aa4fcdfaea9e7ad9f98f9e261c275d9f36ab0274c0c4d398fb93189fe3c219` |
| `any/at32f405.bin` | Artery AT32F402 / AT32F405, any start address | 1.22.0 | 138156 | depends on the keyboard | 2400 | `9aa181729576a755e4a3433c148be1bf20033f897ae83b92c3724ce2bad0fd57` |
| `any/stm32f405.bin` | STM32F405 / F407, Geehy APM32F405 / F407, any start address | 1.22.0 | 115676 | depends on the keyboard | 43664 | `8886b2ff6cb32ae0c172141f00864d8a9e54ddddf2f2311d7e2f107bc45c0f8f` |
| `any/stm32f401.bin` | STM32F401 / F411, any start address | 1.22.0 | 115324 | depends on the keyboard | 10960 | `d8159ebd8e3c691b500ec796cacf90cefc63849880e2d4a4fa4825ab55914888` |
| `any/gd32f303.bin` | GD32F303, any start address | 1.22.0 | 104388 | depends on the keyboard | 2380 | `4f83cf8613d84b5efaff09abbb7268e83ff5d67e76458d6d654c45f85f28d626` |
| `any/n32g43x.bin` | N32G43x (N32G432 / N32G435), any start address | 1.22.0 | 95380 | depends on the keyboard | 2284 | `db98c1eb917270de0b2c0b4acddd2a165818f3d7bb88ffd718cb7c2162c4dade` |
| `any/at32f405-small.bin` | Artery AT32F402 / AT32F405, any start address | 1.22.0 | 64840 | depends on the keyboard | 29520 | `d965813566be900f59cc4fd62f47f290112e6df73f335c10d5696dbfa93966a5` |
| `any/stm32f405-small.bin` | STM32F405 / F407, Geehy APM32F405 / F407, any start address | 1.22.0 | 64732 | depends on the keyboard | 50332 | `48744bae1d6c40c42d705f50f31ec5a18a8014f25d929e44617b600696a03cdf` |
| `any/stm32f401-small.bin` | STM32F401 / F411, any start address | 1.22.0 | 64164 | depends on the keyboard | 17628 | `7ecc1f0930db4d5c3f22160b44a6f4e03e90ff6daff6f7a2df423ac210dd0c29` |
| `any/gd32f303-small.bin` | GD32F303, any start address | 1.22.0 | 65248 | depends on the keyboard | 4568 | `ef17cbdf9e2212b384092948aa83a672b55a49cdc13ecc453447df3495797278` |
| `any/n32g43x-small.bin` | N32G43x (N32G432 / N32G435), any start address | 1.22.0 | 64384 | depends on the keyboard | 3280 | `a8587e9c1cc671963f415fc4cbdeba53c94c5cb5c29903d5346517f17740d641` |
| `any/soul-ch32v.bin` | ch32v30x, starts at 0x08000000 | 1.22.0 | 149392 | 6256 | 3988 | `367ec3e3e54547166eb16be6d10f03073863eb9e9091f062dcc454e8b7ac03f9` |
| `any/soul-ch32v-96k.bin` | ch32v30x, starts at 0x08000000 | 1.22.0 | 137792 | 9664 | 19204 | `986f97ad3ab54debbb2d0ac010d6d32b00c6aa79f9bbb4c9b04cc6f9c3f4bfc2` |
| `any/soul-ch32v-xsyd.bin` | ch32v30x, starts at 0x08004000 | 1.22.0 | 137200 | 2064 | 3988 | `eacfb1986684eec4896a74cf18afc01bd1aef227aed9528e1dc531ec61355b12` |
| `any/soul-ch32v-mchose.bin` | ch32v30x, starts at 0x08005000 | 1.22.0 | 132888 | 2280 | 3988 | `6424bef9d430d4c8e1f95cadfa129a559ad9bf22797c40cc42dfaa377e29006e` |
| `any/soul-hpm.bin` | hpm5300, starts at 0x80003000 | 1.22.0 | 175360 | 824832 | 9224 | `b88e8c0cda1854671bcbd96bd260a860f3c193294297ea710b9005c65ea3fd28` |
| `any/soul-hpm-sparklink.bin` | hpm5300, starts at 0x80021000 | 1.22.0 | 164072 | 94680 | 9224 | `e6fe1da4deb9c011811c6a6926802b0ff566cfd079af00bc3f8e5936ffbc0a27` |
| `any/soul-n32h.bin` | n32h48x, starts at 0x08008000 | 1.22.0 | 116816 | 14256 | 61536 | `18aa4fcdfaea9e7ad9f98f9e261c275d9f36ab0274c0c4d398fb93189fe3c219` |
| `any/soul-m480.bin` | m480, starts at 0x00000000 | 1.22.0 | 111348 | 101644 | 45632 | `9a5fe4ae85fa2c1e5de540450225b746d819d357e9367d4e964c3dddfee73781` |
| `any/soul-ch58x.bin` | ch584, starts at 0x00005000 | 1.22.0 | 135144 | 188440 | 4192 | `a9425156eb2d851f8222aa8eaf0525fe241c72697bb05d42ba904c90b5e80cce` |
| `any/soul-ch58x-hs.bin` | ch585, starts at 0x00005000 | 1.22.0 | 136916 | 186668 | 3080 | `a6465a3cf7b8167376611cb23c4055b88efa65c545b3a6d263ffbb1fe6def08d` |
