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
| `Soul68HE-v2.17.bin` | MAD68 HE Limited | 2.17 | 114782 | 671668 | 67796 | `6fd8ee5ea2e9fba39c6726866dd2ad9fdf0baaa91727b11a7798f8b65dec7d70` |
| `soul-v1/soul-v1-k56.bin` | MadLions V1 boards, 56 keys | 2.17 | 114102 | 672348 | 73868 | `ecd16efbdd78e14a953dcd55e9c0d4d452073b079936273b4dbb625d7d194769` |
| `soul-v1/soul-v1-k57.bin` | MadLions V1 boards, 57 keys | 2.17 | 114282 | 672168 | 73300 | `4bd990ab6bf051372a5f27de101f855d34ae9f8093394641a8d260dfb2508b44` |
| `soul-v1/soul-v1-k58.bin` | MadLions V1 boards, 58 keys | 2.17 | 113946 | 672504 | 72804 | `8c4a823a9d92f9f8ca4bc7044eecbabb36be4cf55869d4710e8237c8c5da35d4` |
| `soul-v1/soul-v1-k59.bin` | MadLions V1 boards, 59 keys | 2.17 | 114278 | 672172 | 72268 | `4f9db826e3ad80dcd2d873e346518de648bcf26ff5b6ad97630559f0a3c76863` |
| `soul-v1/soul-v1-k60.bin` | MadLions V1 boards, 60 keys | 2.17 | 114194 | 672256 | 71796 | `7c4c284a4f5e01707b536ffc1f0af4d11b8162af6722a2f9cdb6918297927988` |
| `soul-v1/soul-v1-k61.bin` | MadLions V1 boards, 61 keys | 2.17 | 114222 | 672228 | 71228 | `4f3806f8bbe9e686b136969861b841f7909ef703e25c59321db1d7fd22eb1bfb` |
| `soul-v1/soul-v1-k62.bin` | MadLions V1 boards, 62 keys | 2.17 | 113906 | 672544 | 70732 | `1b72dfcd95d59ba6c445e0b2a5d821491a61b29290d64a1ee5e49253b4fad9bd` |
| `soul-v1/soul-v1-k63.bin` | MadLions V1 boards, 63 keys | 2.17 | 114126 | 672324 | 70204 | `b2e84647fa0cd95b6bf4c95f917eb73e7f2f619807ebfecdbe09234c1d517cd2` |
| `soul-v1/soul-v1-k64.bin` | MadLions V1 boards, 64 keys | 2.17 | 113994 | 672456 | 69724 | `c9077d5d1641c0afa31fa9e2d892bdafcb63ab277898e97faf59fd5d2de3cc13` |
| `soul-v1/soul-v1-k65.bin` | MadLions V1 boards, 65 keys | 2.17 | 114158 | 672292 | 69092 | `feaf21261b4c6755c01856038fbe8a3956f085bb18e32e0a9b368dc0c23de829` |
| `soul-v1/soul-v1-k66.bin` | MadLions V1 boards, 66 keys | 2.17 | 113882 | 672568 | 68604 | `77dbc8845570c2d9c1db08c8389335a0acb088cf3ff1eee5852171c74739a43d` |
| `soul-v1/soul-v1-k67.bin` | MadLions V1 boards, 67 keys | 2.17 | 114194 | 672256 | 68068 | `7ed60ed89dd076491625a4fec4eadc9a830d4b6cdc8d89189ef3917f3afd7fbd` |
| `soul-v1/soul-v1-k68.bin` | MadLions V1 boards, 68 keys | 2.17 | 114154 | 672296 | 67588 | `e3ebb670593e7f14ed23b170e4a43f61e9bcdaa8d4f6ba5efd69ebf1cb92c042` |
| `soul-v1/soul-v1-k69.bin` | MadLions V1 boards, 69 keys | 2.17 | 114246 | 672204 | 67028 | `293fe0709469f2cea52eeef80e7b181c2612d58bed29d7546f0ea1572f833843` |
| `soul-v1/soul-v1-k70.bin` | MadLions V1 boards, 70 keys | 2.17 | 114010 | 672440 | 66532 | `9e861c44b0837d534e822be0b94aaef6b6e8a88676338aaa308ad31ed283871c` |
| `soul-v1/soul-v1-k71.bin` | MadLions V1 boards, 71 keys | 2.17 | 114190 | 672260 | 66004 | `56796b4cfc3b755da37efad3d5e8f2478cb6f40a4b425421097703b8d50a61f5` |
| `soul-v1/soul-v1-k72.bin` | MadLions V1 boards, 72 keys | 2.17 | 114122 | 672328 | 65516 | `5dba0326e244659c9360f141d50da2dbaa804da12629db653d276d926d69dfcb` |
| `soul-v1/soul-v1-k73.bin` | MadLions V1 boards, 73 keys | 2.17 | 114238 | 672212 | 64956 | `83abd270d7cfd627b431e510bf1b4b6da041ec9a57ef77e68aaff13c69a5fe0a` |
| `soul-v1/soul-v1-k74.bin` | MadLions V1 boards, 74 keys | 2.17 | 113898 | 672552 | 64460 | `113e7456f3c224dcde8dd483735dc5c50bc3b3a90b19016b1e156bd91d43c3ba` |
| `soul-v1/soul-v1-k75.bin` | MadLions V1 boards, 75 keys | 2.17 | 114218 | 672232 | 63924 | `a68d6f99525eba99277d74d8c51acab1135c69c8bf1cea7dde77e97fe5f1b52d` |
| `soul-at32/Soul-AT32-v1.20.0.bin` | Any AT32F405, chip's recovery mode | 1.20.0 | 86508 | 1556 | 25336 | `e7e780fa790ec9502c42b536a622bb42b7f86b14f16bed15d0b7b440abd3a362` |
| `soul-at32/Soul-AT32-ML2-v1.20.0.bin` | MadLions V2 updater | 1.20.0 | 128768 | 256 | 3400 | `8f624b4fa5f9d0d1e2f9515305b9d7f99032d0dfc37a8b810ef370e1daa6c103` |
| `soul-at32/Soul-AT32-ML2-test-v1.20.0.bin` | MadLions V2 updater, start-up test | 1.20.0 | 123508 | 5516 | 5088 | `47bde79f70798cc494fcc2e08362dfc8e99ea6e125529b382fca9e14a0b81b9e` |
| `soul-at32/Soul-AT32-RY-v1.20.0.bin` | RongYuan updater | 1.20.0 | 140764 | 2596 | 3992 | `42440b7f18f85d8e91cf0cd9bc9156025fa9fc61dd70002ce12dfe347d27840c` |
| `soul-at32/Soul-AT32-W669-v1.20.0.bin` | Witmod W669 updater | 1.20.0 | 120588 | 844 | 8416 | `0238a3e4d072b62cff7cd690b07a8194fb7bcdd9fd9ea051df22d21d6b4059f5` |
| `nuphy/Soul-NuPhy-Air75HE-v2.17.bin` | NuPhy Air75 HE | 2.17 | 112704 | 119120 | 34320 | `0ee8689d084f8f5163d3034d65a9ebbbdcd401cbec1933aa61fd70b64af74ae0` |
| `keychron/Soul-Keychron-K10-HE-ANSI-v2.17.bin` | Keychron K10 HE ANSI | 2.17 | 86088 | 44984 | 4956 | `8f427f996b65558081c9ebea73ed94da716fe054072cad51481378685ba22694` |
| `keychron/Soul-Keychron-K10-HE-ISO-v2.17.bin` | Keychron K10 HE ISO | 2.17 | 86136 | 44936 | 4564 | `f01eccef270783bd4e4a691686e43c27071f5fbb1b662130f9763fcebf73e98e` |
| `keychron/Soul-Keychron-K2-HE-ANSI-v2.17.bin` | Keychron K2 HE ANSI | 2.17 | 87240 | 43832 | 11516 | `a8acfce9fba9be32c81524068d3d723493990795c1c8bc1eacc3e4f36b8afec7` |
| `keychron/Soul-Keychron-K2-HE-ISO-v2.17.bin` | Keychron K2 HE ISO | 2.17 | 87300 | 43772 | 11108 | `3a49ff82775b534eea1d6e211bb7e8fe93a428f5a84fd77ba494f0ea3789b508` |
| `keychron/Soul-Keychron-K2-HE-JIS-v2.17.bin` | Keychron K2 HE JIS | 2.17 | 87284 | 43788 | 10372 | `a00e4f66dd186fc86210624f309035b3efdcd8561daae2c695cbcde9bd324494` |
| `keychron/Soul-Keychron-K4-HE-ANSI-v2.17.bin` | Keychron K4 HE ANSI | 2.17 | 85960 | 45112 | 6436 | `d3c6b00bedd88a4ac5a928180da27be07bbc27055acbc777e93a8ccdbde1f888` |
| `keychron/Soul-Keychron-K4-HE-ISO-v2.17.bin` | Keychron K4 HE ISO | 2.17 | 85976 | 45096 | 6036 | `d5d1a334baeba6bb375b28e1e82dcbfc0d34436c448d8eea62b7ce4340ae0714` |
| `keychron/Soul-Keychron-K4-HE-JIS-v2.17.bin` | Keychron K4 HE JIS | 2.17 | 86008 | 45064 | 5324 | `1e8eb5634ded8af106c558e3a2308d64cae11655e6e1b29a39a48cf0d5df620f` |
| `keychron/Soul-Keychron-K6-HE-ANSI-v2.17.bin` | Keychron K6 HE ANSI | 2.17 | 87192 | 43880 | 17356 | `7689bf2f366a9f447cbd1a45f8c8ce9a4e7bcc5a2679119aef889cdb0701facc` |
| `keychron/Soul-Keychron-K8-HE-ANSI-v2.17.bin` | Keychron K8 HE ANSI | 2.17 | 87276 | 43796 | 10372 | `4e4d88f3410ad6c26e5732c39614ef5ee1049c7fe1efaa27b963f4f0a902d933` |
| `keychron/Soul-Keychron-K8-HE-ISO-v2.17.bin` | Keychron K8 HE ISO | 2.17 | 87304 | 43768 | 10020 | `b05e6f3b47a30653dfe322bbe5b6536c2c1ab529b21c0c0520543cb553aefd65` |
| `keychron/Soul-Keychron-K8-HE-JIS-v2.17.bin` | Keychron K8 HE JIS | 2.17 | 87352 | 43720 | 8876 | `815e396025c04088d7af78ef0afaf9730c205ef65ffbf9b681c5181b82390b8e` |
| `keychron/Soul-Keychron-Q0-HE-v2.17.bin` | Keychron Q0 HE | 2.17 | 80192 | 50880 | 32324 | `db5ef54b5e43da4b7f068827fa05d5b19e6df1af08e3d425987027eab0d5d656` |
| `keychron/Soul-Keychron-Q12-HE-ANSI-v2.17.bin` | Keychron Q12 HE ANSI | 2.17 | 86144 | 44928 | 5324 | `a9ae92bf638ef48055c2c2a8b1d002d9d681b547fbb44b5054257778b5531cab` |
| `keychron/Soul-Keychron-Q12-HE-ISO-v2.17.bin` | Keychron Q12 HE ISO | 2.17 | 86156 | 44916 | 4972 | `d436f59997da33d736bb63a46ff6de85ba54c714f9267e511e2ac64f3ca2913f` |
| `keychron/Soul-Keychron-Q1-HE-ANSI-v2.17.bin` | Keychron Q1 HE ANSI | 2.17 | 87200 | 43872 | 12244 | `749c8d4fbf0aa243346901b950ee373d3c4255be62004889bbb096e9b8133f76` |
| `keychron/Soul-Keychron-Q1-HE-ISO-v2.17.bin` | Keychron Q1 HE ISO | 2.17 | 87436 | 43636 | 11860 | `83a68999bb6e2b704016974624d8babffe6e220b6f5d3c66668d6376d22a5c00` |
| `keychron/Soul-Keychron-Q1-HE-JIS-v2.17.bin` | Keychron Q1 HE JIS | 2.17 | 87288 | 43784 | 10748 | `14ec78875bb8e373b7cd18f38a8191f94cfd7d27a1adfe3557c0e90b75cb85bd` |
| `keychron/Soul-Keychron-Q2-HE-ANSI-v2.17.bin` | Keychron Q2 HE ANSI | 2.17 | 87148 | 43924 | 17716 | `9eb259cea43c8a06c372aad5aab1555b98c9eb75f7cc809feb0531ffed6424e9` |
| `keychron/Soul-Keychron-Q3-HE-ANSI-v2.17.bin` | Keychron Q3 HE ANSI | 2.17 | 87412 | 43660 | 10020 | `63d3c1af6076438f6e29e0a5647c46640ac301d4f5f3732cd69fb84340271360` |
| `keychron/Soul-Keychron-Q3-HE-ISO-v2.17.bin` | Keychron Q3 HE ISO | 2.17 | 87440 | 43632 | 9604 | `53c47dfc89dd336540e933ced4f9cb03752dca89a95fab0ac86f74c708580d38` |
| `keychron/Soul-Keychron-Q3-HE-JIS-v2.17.bin` | Keychron Q3 HE JIS | 2.17 | 87480 | 43592 | 8516 | `91bc9259f8c2c1a5495f7d989a6091e3922d40c5026e7d229de095be25a01e3c` |
| `keychron/Soul-Keychron-Q4-HE-ANSI-v2.17.bin` | Keychron Q4 HE ANSI | 2.17 | 86856 | 44216 | 20004 | `019063498ba4ce07ccfcf6cd879804bd5df844fc122a0d983669f402d4078b11` |
| `keychron/Soul-Keychron-Q5-HE-ANSI-v2.17.bin` | Keychron Q5 HE ANSI | 2.17 | 85932 | 45140 | 5692 | `57835a4b53f3535d1ed431cf7fc461a8b2d543cac4317effd5266f0afdcd8c68` |
| `keychron/Soul-Keychron-Q5-HE-ISO-v2.17.bin` | Keychron Q5 HE ISO | 2.17 | 86148 | 44924 | 5324 | `3bd904ea2eb067af1beb545c66fc7d24eff86fa2f908ec37950c68ec7ee93d8f` |
| `keychron/Soul-Keychron-Q5-HE-JIS-v2.17.bin` | Keychron Q5 HE JIS | 2.17 | 86004 | 45068 | 4244 | `8e588adea2e0d1f4d2eb4d2bac9d9d76b1049632fef4e35d1c2c178ad7d03080` |
| `keychron/Soul-Keychron-Q6-HE-ANSI-v2.17.bin` | Keychron Q6 HE ANSI | 2.17 | 86276 | 44796 | 3108 | `2660bb8634a9a346d20249a635910f2b91cf82918fcd7b4fe07850442fedf56d` |
| `keychron/Soul-Keychron-Q6-HE-ISO-v2.17.bin` | Keychron Q6 HE ISO | 2.17 | 86152 | 44920 | 4660 | `12ace262eff5e0f1519addb144786bdf24b220644bd7caa4335cdbcd62acf94e` |
| `keychron/Soul-Keychron-Q6-HE-JIS-v2.17.bin` | Keychron Q6 HE JIS | 2.17 | 85720 | 45352 | 4476 | `453bdefc534b31e4861c586ae239688cdbe29b34eb1d0fb8126e10528dc65e4a` |
| `keychron/Soul-Keychron-L1-HE-ANSI-v2.17.bin` | Lemokey L1 HE ANSI | 2.17 | 87020 | 44052 | 10748 | `edf8fd13161a2b1bd5c61446ab2e24e7fa259f577d3396124e137f614b5d7334` |
| `keychron/Soul-Keychron-P1-HE-ANSI-v2.17.bin` | Lemokey P1 HE ANSI | 2.17 | 87068 | 44004 | 12244 | `7be536ce1d50ffd71e9301a8a46e2ae806c1db0e701ff5c5a2b5eee1aa6804bf` |
| `keychron/Soul-Keychron-P1-HE-ISO-v2.17.bin` | Lemokey P1 HE ISO | 2.17 | 87276 | 43796 | 11860 | `9330840ce4d35eed31a5455bcf053061caf8c361a5ed3ef5085ef07298ffd3b8` |
| `keychron/Soul-Keychron-P1-HE-JIS-v2.17.bin` | Lemokey P1 HE JIS | 2.17 | 87132 | 43940 | 10748 | `3e72731974ebd63c84780908a3b2b7745d6f1c88ff3489152ebc22460767c29d` |
| `keychron/Soul-Keychron-P2-HE-ANSI-v2.17.bin` | Lemokey P2 HE ANSI | 2.17 | 86924 | 44148 | 18228 | `7c926ebbe3c7fba1edfa5f32b968971af1f7917c87e13490bbd7bc3bbed58760` |
| `keychron/Soul-Keychron-P3-HE-ANSI-v2.17.bin` | Lemokey P3 HE ANSI | 2.17 | 87144 | 43928 | 10372 | `82695adf39388f0c7ffd3e059a084a482cbbaf17f5155cfb0b6b1e04379c6f37` |
| `wooting/Soul-Wooting-80HE-v2.17.bin` | Wooting 80HE | 2.17 | 83200 | 408440 | 133760 | `1185473e9bfc616e0beae33f5fba3c11912da439d6dc3deeba04e9f67bd00cdd` |
| `wooting/Soul-Wooting-60HEplus-v2.17.bin` | Wooting 60HE+ | 2.17 | 80896 | 152736 | 12880 | `f6204debcf75499ffcb74d898c48141132f07f0cc3a817b925166719d874cf85` |
| `ch32v/Soul-CH32V-v1.20.0.bin` | WCH CH32V30x, 64 KB RAM | 1.20.0 | 139744 | 15904 | 4468 | `a96b01d091337a420c06b2f683150eb679e01e2b0ecc55dcce5dab097e087d91` |
| `ch32v/Soul-CH32V-96K-v1.20.0.bin` | WCH CH32V30x, 96 KB RAM | 1.20.0 | 140436 | 7020 | 19688 | `4648610388d2105891a12d281331ffcae1761658dd2883ca9b765f41fe59d966` |
| `hpm/Soul-HPM-v1.20.0.bin` | HPMicro HPM5300, chip's own loader | 1.20.0 | 163072 | 836976 | 9224 | `1dc47726d9a4bfa49cbcb69e81e9f54a4db2228bfaccedd097e0c98ccddc48db` |
| `hpm/Soul-HPM-SparkLink-v1.20.0.bin` | HPMicro HPM5300, SparkLink loader | 1.20.0 | 151936 | 106816 | 9224 | `5d62ab6994690bdc165589a64ece8258f2e4d510bd30012d959c9229fd20460d` |
| `m480/Soul-M480-v1.20.0.bin` | Nuvoton M480 | 1.20.0 | 102392 | 110600 | 46528 | `db3e9d726de1c3574f593a315d45dc37ed1458bf0de0728a711923b24cf959ec` |
| `nations/Soul-N32H-v1.20.0.bin` | Nations N32H48x | 1.20.0 | 107132 | 23940 | 62432 | `85085a8a2b53afbb268b4e527d8e3725ef5764a6f585402c17a34d876bbf300b` |
| `any/at32f405.bin` | Artery AT32F402 / AT32F405, any start address | 1.20.0 | 131912 | depends on the keyboard | 3296 | `fbcd96861e59f6f37c15292ed919e604cc44e071d0f066d9ea98503dd9bb951e` |
| `any/stm32f405.bin` | STM32F405 / F407, Geehy APM32F405 / F407, any start address | 1.20.0 | 106884 | depends on the keyboard | 44560 | `cf5c87d5c387385cb08883450e4636a8f2d4c0040b74ec9532df735bbb60fd2f` |
| `any/stm32f401.bin` | STM32F401 / F411, any start address | 1.20.0 | 106532 | depends on the keyboard | 11856 | `8dc78a576ed0f83de53aa1ee944784321508ae636966be155017f2f390cda21d` |
| `any/gd32f303.bin` | GD32F303, any start address | 1.20.0 | 97228 | depends on the keyboard | 2860 | `ebc882b7ff6ecfa7e195146c29064d4daf1fa5d254259d68b97d21ffe54db146` |
| `any/n32g43x.bin` | N32G43x (N32G432 / N32G435), any start address | 1.20.0 | 95892 | depends on the keyboard | 2224 | `5626a71a71bda9cbe534b5bb578c864167a63a2734f9f7b50b572bda04ebc62a` |
| `any/at32f405-small.bin` | Artery AT32F402 / AT32F405, any start address | 1.20.0 | 64764 | depends on the keyboard | 29520 | `1933274d75b2c4bc9c540756540bec77b839b314e60e14f8a6380edcb5d4ba11` |
| `any/stm32f405-small.bin` | STM32F405 / F407, Geehy APM32F405 / F407, any start address | 1.20.0 | 61844 | depends on the keyboard | 50800 | `d8898065085f2bee0b499f3cf64bcd4cf9ac02bcab1d38e9127a43e678f96ae9` |
| `any/stm32f401-small.bin` | STM32F401 / F411, any start address | 1.20.0 | 61240 | depends on the keyboard | 18092 | `594a360d86f53c4e1c9fa76f9c5d52770d961e6f437c1771c52e6adbb3ebb3bb` |
| `any/gd32f303-small.bin` | GD32F303, any start address | 1.20.0 | 62436 | depends on the keyboard | 5040 | `a4a16c9ed5f20aa12e93d7384d79eb5cd00bab59be303ab02e62250da3030651` |
| `any/n32g43x-small.bin` | N32G43x (N32G432 / N32G435), any start address | 1.20.0 | 61568 | depends on the keyboard | 3736 | `cfb15b36bb851777a0f18070a4fa5e016742f3092a49b3b4a2549b40e8386b3e` |
| `any/soul-ch32v.bin` | ch32v30x, starts at 0x08000000 | 1.20.0 | 139744 | 15904 | 4468 | `a96b01d091337a420c06b2f683150eb679e01e2b0ecc55dcce5dab097e087d91` |
| `any/soul-ch32v-96k.bin` | ch32v30x, starts at 0x08000000 | 1.20.0 | 140436 | 7020 | 19688 | `4648610388d2105891a12d281331ffcae1761658dd2883ca9b765f41fe59d966` |
| `any/soul-ch32v-xsyd.bin` | ch32v30x, starts at 0x08004000 | 1.20.0 | 134208 | 5056 | 4468 | `79b5d4aa6f378e63fcce2918f709f9588a6afdfcdda8a8df916560d129e3ba9f` |
| `any/soul-ch32v-mchose.bin` | ch32v30x, starts at 0x08005000 | 1.20.0 | 134212 | 956 | 4468 | `cdbb8391a68efdf4294d4955641866de52abd513fa8b7a28b137730d51856739` |
| `any/soul-hpm.bin` | hpm5300, starts at 0x80003000 | 1.20.0 | 163072 | 836976 | 9224 | `1dc47726d9a4bfa49cbcb69e81e9f54a4db2228bfaccedd097e0c98ccddc48db` |
| `any/soul-hpm-sparklink.bin` | hpm5300, starts at 0x80021000 | 1.20.0 | 151936 | 106816 | 9224 | `5d62ab6994690bdc165589a64ece8258f2e4d510bd30012d959c9229fd20460d` |
| `any/soul-n32h.bin` | n32h48x, starts at 0x08008000 | 1.20.0 | 107132 | 23940 | 62432 | `85085a8a2b53afbb268b4e527d8e3725ef5764a6f585402c17a34d876bbf300b` |
| `any/soul-m480.bin` | m480, starts at 0x00000000 | 1.20.0 | 102392 | 110600 | 46528 | `db3e9d726de1c3574f593a315d45dc37ed1458bf0de0728a711923b24cf959ec` |
| `any/soul-ch58x.bin` | ch584, starts at 0x00005000 | 1.20.0 | 123092 | 200492 | 5092 | `1caf6ea4b7c8821500e50d98b99fc174a28e4e5b60b919ef0342349d4c31d99b` |
| `any/soul-ch58x-hs.bin` | ch585, starts at 0x00005000 | 1.20.0 | 127188 | 196396 | 3564 | `3f39b5b54d2db38296a4abb3f2e90fcde6cc7974ed8dd467c0b1089061ab566e` |
