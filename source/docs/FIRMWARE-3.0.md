# The Soul firmware files in Soul HE 3.0

Made by `tools/build_all.py`; don't edit. The versions come from `tools/fwversions.py`.

- Soul 2.15: boards whose wiring is built in or read from their stock firmware.
- Soul AT32 1.18.0: the key finder learns the wiring. The same version number on every chip.
- Checksums, start addresses and the room left are checked for each file. That says the file is whole, not that a keyboard has run it: see `NOT-TESTED.md`.
- "Free" is what is left for the program in flash, and in RAM for the stack.

Compilers: arm-none-eabi-gcc (15:13.2.rel1-2) 13.2.1 20231009; riscv-none-elf-gcc (xPack GNU RISC-V Embedded GCC x86_64) 14.2.0.
The same sources and compilers give the same bytes: `python3 tools/build_all.py --deps DIR --check` compares.

| File (in app/firmware) | For | Version | Bytes | Flash free | RAM free | SHA-256 |
|---|---|---|---|---|---|---|
| `Soul68HE-v2.15.bin` | MAD68 HE Limited | 2.15 | 109742 | 676708 | 68404 | `8ee882230c40425e253974883418cddba13758c712cc8c34bab252f1d8e8ca41` |
| `soul-v1/soul-v1-k56.bin` | MadLions V1 boards, 56 keys | 2.15 | 109014 | 677436 | 74612 | `dd42ff56a995087271fe34df425156ccb599350bd6effeaf7e5f9beafcc011f4` |
| `soul-v1/soul-v1-k57.bin` | MadLions V1 boards, 57 keys | 2.15 | 109202 | 677248 | 74044 | `ee27b9debaef27ae81be240c49235b86ecdda995835109807765dd8e3df11c5b` |
| `soul-v1/soul-v1-k58.bin` | MadLions V1 boards, 58 keys | 2.15 | 108922 | 677528 | 73548 | `13145c6eba36684f1eb6078e42567cb22b90944bcce51a04ea4fc22da608d19c` |
| `soul-v1/soul-v1-k59.bin` | MadLions V1 boards, 59 keys | 2.15 | 109190 | 677260 | 73012 | `3ed69fa2ba03cddf6bf4d2a4860e6abc5c994a2c6dd753a8f5ce0b371bf15093` |
| `soul-v1/soul-v1-k60.bin` | MadLions V1 boards, 60 keys | 2.15 | 109106 | 677344 | 72540 | `b60492fb9bab030fc4f65536d66d1531e50127c2b067a7d80a42eb3a2f885ab6` |
| `soul-v1/soul-v1-k61.bin` | MadLions V1 boards, 61 keys | 2.15 | 109118 | 677332 | 71988 | `4a0170fa112e69c725d1ef837f751ad9d08d3aaab7fda8b3c28cb933f997ac29` |
| `soul-v1/soul-v1-k62.bin` | MadLions V1 boards, 62 keys | 2.15 | 108890 | 677560 | 71492 | `0e4697128bdc2accb37bde96f13d0b30a7a70cb79347c332d367f60fa87f9814` |
| `soul-v1/soul-v1-k63.bin` | MadLions V1 boards, 63 keys | 2.15 | 109038 | 677412 | 70956 | `f72af90d1aba82906f3dc971d4584d4e2577fc15ab8d38b04031c0a188854b55` |
| `soul-v1/soul-v1-k64.bin` | MadLions V1 boards, 64 keys | 2.15 | 108882 | 677568 | 70468 | `fc398874d742533a0d9ed0da360f31306978420c1b2f83fca77dfdc1e267366b` |
| `soul-v1/soul-v1-k65.bin` | MadLions V1 boards, 65 keys | 2.15 | 109046 | 677404 | 69852 | `daf06873632c432402efb90beecf76c90fd2277f15e88fd36db86caf8c250f67` |
| `soul-v1/soul-v1-k66.bin` | MadLions V1 boards, 66 keys | 2.15 | 108834 | 677616 | 69356 | `94b96582b6c6481b23850757f0295fb5594fc7c7a40391bce4914108d46d478a` |
| `soul-v1/soul-v1-k67.bin` | MadLions V1 boards, 67 keys | 2.15 | 109098 | 677352 | 68820 | `66db9c058796fa11e85093289abcb28659fe5a836e194903885218379ba8537d` |
| `soul-v1/soul-v1-k68.bin` | MadLions V1 boards, 68 keys | 2.15 | 109090 | 677360 | 68332 | `24d17c17aaf086bcd7a2e2fccca7bf544eecd7d4adb6f36305acb5cd889a93ac` |
| `soul-v1/soul-v1-k69.bin` | MadLions V1 boards, 69 keys | 2.15 | 109174 | 677276 | 67780 | `85b251896b71fa506f4587c14ca9dacdf62ebbd59d6bf77b6d4cde54ced73c43` |
| `soul-v1/soul-v1-k70.bin` | MadLions V1 boards, 70 keys | 2.15 | 109010 | 677440 | 67292 | `d886cc03131abcb51f6288c89f1b135b300fe736e6e20cbb76f55571e96a8ffe` |
| `soul-v1/soul-v1-k71.bin` | MadLions V1 boards, 71 keys | 2.15 | 109142 | 677308 | 66756 | `159a8909d9dbab08d136feb5bc9bd59124eb82b14d192624283ec0866747f586` |
| `soul-v1/soul-v1-k72.bin` | MadLions V1 boards, 72 keys | 2.15 | 109066 | 677384 | 66268 | `f8cd9d5aaa96f2b6e9d90bb976c1fe1a7ca59d05ec5531b9e04438addd115640` |
| `soul-v1/soul-v1-k73.bin` | MadLions V1 boards, 73 keys | 2.15 | 109158 | 677292 | 65716 | `7f1c00b35f81e2ba4092dae5d4a789ed1744da9d48db7414ac78e4999127621a` |
| `soul-v1/soul-v1-k74.bin` | MadLions V1 boards, 74 keys | 2.15 | 108882 | 677568 | 65228 | `dbd676a93bdef12bf65ca4e95737284627c86827ac1b95ab110ad9c9d17e6df5` |
| `soul-v1/soul-v1-k75.bin` | MadLions V1 boards, 75 keys | 2.15 | 109154 | 677296 | 64684 | `591a2d8959f7a921338533253a1699e17ed18325c1a29470b1e28e9faa97141c` |
| `soul-at32/Soul-AT32-v1.18.0.bin` | Any AT32F405, chip's recovery mode | 1.18.0 | 87800 | 264 | 26312 | `0d855ff67013de5f7afdc307065281a93cebdc9b53caf7f2ee4d967ff8b8ef25` |
| `soul-at32/Soul-AT32-ML2-v1.18.0.bin` | MadLions V2 updater | 1.18.0 | 128152 | 872 | 3912 | `37f1b5fcc20f97a59502177a6c835b7648ca047bad0dac81d19d3c63c7ffb479` |
| `soul-at32/Soul-AT32-ML2-test-v1.18.0.bin` | MadLions V2 updater, start-up test | 1.18.0 | 123364 | 5660 | 5176 | `a8483c2e013a8f9f126411fc43593ea9946adeb12451b23740ee11f6445499fb` |
| `soul-at32/Soul-AT32-RY-v1.18.0.bin` | RongYuan updater | 1.18.0 | 136128 | 7232 | 4608 | `a10c3eb4d4251f6fe27f5e73efad3aaba34ca910f09956bc35e3a7941225349d` |
| `soul-at32/Soul-AT32-W669-v1.18.0.bin` | Witmod W669 updater | 1.18.0 | 119492 | 1580 | 9416 | `ba930fbd7dcd5b98fc451e0c63deb567ae8ecb24edfd25c01f935b9940dc40a4` |
| `nuphy/Soul-NuPhy-Air75HE-v2.15.bin` | NuPhy Air75 HE | 2.15 | 112704 | 126256 | 35856 | `584c7859cc4f414c97c9429657538175b585647a12b02b0abdff9591d67ec925` |
| `keychron/Soul-Keychron-K10-HE-ANSI-v2.15.bin` | Keychron K10 HE ANSI | 2.15 | 79952 | 51120 | 5548 | `d72478662f5b57746833577b3e386f32ff8a00dbb63b3b0b8b65020c6b63a4f1` |
| `keychron/Soul-Keychron-K10-HE-ISO-v2.15.bin` | Keychron K10 HE ISO | 2.15 | 79992 | 51080 | 5164 | `6cf92d3d4deefe064295e8ed064e64a606a349a4d550a9d3a3b3037b636a8b11` |
| `keychron/Soul-Keychron-K2-HE-ANSI-v2.15.bin` | Keychron K2 HE ANSI | 2.15 | 81216 | 49856 | 12100 | `3ea52bfbd6a91c18d961deb6d0f1c7fc55583388aac86fc455cf5b4ddd6aca04` |
| `keychron/Soul-Keychron-K2-HE-ISO-v2.15.bin` | Keychron K2 HE ISO | 2.15 | 81268 | 49804 | 11700 | `b86f9c684b5b34d7710d6cfb0d40fc2bad385a178334fdc96f482761643f8a86` |
| `keychron/Soul-Keychron-K2-HE-JIS-v2.15.bin` | Keychron K2 HE JIS | 2.15 | 81268 | 49804 | 10964 | `755981bacc8d563b62e340080cbd8f0be5015cac6bc2c4cbc778f58b7380a6ea` |
| `keychron/Soul-Keychron-K4-HE-ANSI-v2.15.bin` | Keychron K4 HE ANSI | 2.15 | 79880 | 51192 | 7036 | `3e89de49a49d1932e2eb6f77aa043018df70430ad37b2eec480dfa27abd9fdc2` |
| `keychron/Soul-Keychron-K4-HE-ISO-v2.15.bin` | Keychron K4 HE ISO | 2.15 | 79896 | 51176 | 6644 | `f937fa1bbbb5961433a9fc5ae1b1439708eaa41f0de5743c366e936adc08daaa` |
| `keychron/Soul-Keychron-K4-HE-JIS-v2.15.bin` | Keychron K4 HE JIS | 2.15 | 79920 | 51152 | 5924 | `aa2f24696b4f2c56b0b4a72a7675dd793338454a0e5a4550a8fc6e9f8f0c8ec8` |
| `keychron/Soul-Keychron-K6-HE-ANSI-v2.15.bin` | Keychron K6 HE ANSI | 2.15 | 81152 | 49920 | 17932 | `a676df3e3d3c57b135fbd7d12614f71f5d6d447108a111d074a51bbe24427c20` |
| `keychron/Soul-Keychron-K8-HE-ANSI-v2.15.bin` | Keychron K8 HE ANSI | 2.15 | 81260 | 49812 | 10964 | `3493fa0c1b22f4bbf9016dc2312ed87077c2a79613cb1209e103ce0a518e3a56` |
| `keychron/Soul-Keychron-K8-HE-ISO-v2.15.bin` | Keychron K8 HE ISO | 2.15 | 81272 | 49800 | 10612 | `495f0bb79c101769a822a07a2c9508adb801d10ea71aa4cd7f3a6c69d1f54a4c` |
| `keychron/Soul-Keychron-K8-HE-JIS-v2.15.bin` | Keychron K8 HE JIS | 2.15 | 81328 | 49744 | 9468 | `68ee5022b784874e48a5758067808a5f97b6ca491463c45a72fc1662802f808d` |
| `keychron/Soul-Keychron-Q0-HE-v2.15.bin` | Keychron Q0 HE | 2.15 | 80120 | 50952 | 32348 | `9be107c8a55c0d917421d92d6978aadb61d073e08e94fbbcab27d22cec656419` |
| `keychron/Soul-Keychron-Q12-HE-ANSI-v2.15.bin` | Keychron Q12 HE ANSI | 2.15 | 80096 | 50976 | 5924 | `54d74b8b712a19a2605032578d8c1d1668141588c16ccf4f09cceffe5826759d` |
| `keychron/Soul-Keychron-Q12-HE-ISO-v2.15.bin` | Keychron Q12 HE ISO | 2.15 | 80108 | 50964 | 5580 | `d1461f95b8416a08836abb2082fbd9098b66b205b4ab21d9afd68e5b0c31ce25` |
| `keychron/Soul-Keychron-Q1-HE-ANSI-v2.15.bin` | Keychron Q1 HE ANSI | 2.15 | 81216 | 49856 | 12828 | `b76661170bef9974d03daeb60c6c4228b9c5d0764b0d3ffefcfa1fabdc20a640` |
| `keychron/Soul-Keychron-Q1-HE-ISO-v2.15.bin` | Keychron Q1 HE ISO | 2.15 | 81420 | 49652 | 12452 | `dd55bcb08d18397c674b5bf3eecd0ca83a2f67c577288ba9e711c9705f31059b` |
| `keychron/Soul-Keychron-Q1-HE-JIS-v2.15.bin` | Keychron Q1 HE JIS | 2.15 | 81296 | 49776 | 11340 | `bc6428456b2ac482fe24aeb1fdc87e645a6598e0e6cfbc7e4e2fd8150cb5cfb9` |
| `keychron/Soul-Keychron-Q2-HE-ANSI-v2.15.bin` | Keychron Q2 HE ANSI | 2.15 | 81172 | 49900 | 18292 | `2b545fd90adc982733ae63328fd5b8038771eb184b74600571708505a6d84f95` |
| `keychron/Soul-Keychron-Q3-HE-ANSI-v2.15.bin` | Keychron Q3 HE ANSI | 2.15 | 81412 | 49660 | 10612 | `ff8d922d92e58d36d1b3144e641e946e69db545f4fea6c7603469270e05985c1` |
| `keychron/Soul-Keychron-Q3-HE-ISO-v2.15.bin` | Keychron Q3 HE ISO | 2.15 | 81440 | 49632 | 10204 | `577f9c9322484f34a6355d3635bbcd45d9011bb50c27c137ff7f44f09fe06708` |
| `keychron/Soul-Keychron-Q3-HE-JIS-v2.15.bin` | Keychron Q3 HE JIS | 2.15 | 81488 | 49584 | 9116 | `ba164e35e51ff9a9b1c071e145fbe8f826ff0ca987adc63d274f5b4e4be86f5d` |
| `keychron/Soul-Keychron-Q4-HE-ANSI-v2.15.bin` | Keychron Q4 HE ANSI | 2.15 | 80864 | 50208 | 20580 | `3f3cde9bd20c0140ac0f0bdb35069f66e46e86f64bac31c27356e932621b4206` |
| `keychron/Soul-Keychron-Q5-HE-ANSI-v2.15.bin` | Keychron Q5 HE ANSI | 2.15 | 79948 | 51124 | 6300 | `d9e06720742a4f24311993d3a0a5dbe616239340a4957fdd0d3f19e4ca8c36f3` |
| `keychron/Soul-Keychron-Q5-HE-ISO-v2.15.bin` | Keychron Q5 HE ISO | 2.15 | 80092 | 50980 | 5924 | `ed196522b2c7ebbfbf2330d76902fcbeaa70bc770db13b6c3077e562787badf7` |
| `keychron/Soul-Keychron-Q5-HE-JIS-v2.15.bin` | Keychron Q5 HE JIS | 2.15 | 80012 | 51060 | 4852 | `0dda580dfc0b8b09a580c4cbc887e6cadd9f4a8ce05d6c16987872670580b1f9` |
| `keychron/Soul-Keychron-Q6-HE-ANSI-v2.15.bin` | Keychron Q6 HE ANSI | 2.15 | 80172 | 50900 | 3708 | `d322494f01bdb43028d0918961e0af3edef23e82a868e8fef88a3b144defa28d` |
| `keychron/Soul-Keychron-Q6-HE-ISO-v2.15.bin` | Keychron Q6 HE ISO | 2.15 | 80032 | 51040 | 3364 | `c01ba4c2fe552e2dc716fe6312c7c43a21016fdfa9681130f8a24ff45e4bad27` |
| `keychron/Soul-Keychron-Q6-HE-JIS-v2.15.bin` | Keychron Q6 HE JIS | 2.15 | 79488 | 51584 | 3156 | `caea33664dea231257e9b2316b8b40efa4e9157b4c1ae9da79779c4d4abdbd7f` |
| `keychron/Soul-Keychron-L1-HE-ANSI-v2.15.bin` | Lemokey L1 HE ANSI | 2.15 | 81012 | 50060 | 11340 | `0a8422df321f1205bd9152fa1a7e502edd632fe19d0006242b0712b496eeae1c` |
| `keychron/Soul-Keychron-P1-HE-ANSI-v2.15.bin` | Lemokey P1 HE ANSI | 2.15 | 81084 | 49988 | 12828 | `9ba98c30e4a84f86bff91bb470e91ccfa40888475f75c4ed560ee5cbbc1c7588` |
| `keychron/Soul-Keychron-P1-HE-ISO-v2.15.bin` | Lemokey P1 HE ISO | 2.15 | 81260 | 49812 | 12452 | `297c2f9bd9f742ae558129354a94f67c0bb992b69e765ec65c22ad720ed32333` |
| `keychron/Soul-Keychron-P1-HE-JIS-v2.15.bin` | Lemokey P1 HE JIS | 2.15 | 81132 | 49940 | 11340 | `471c03d7ce3ba68d5e5d7e6c0fae37f210735038857fecc8d1b05e2ab8708bc0` |
| `keychron/Soul-Keychron-P2-HE-ANSI-v2.15.bin` | Lemokey P2 HE ANSI | 2.15 | 80948 | 50124 | 18804 | `baf4d79df790f4ffb89ec01dd110dde883f8d2fa820347215eaea33731c1d98b` |
| `keychron/Soul-Keychron-P3-HE-ANSI-v2.15.bin` | Lemokey P3 HE ANSI | 2.15 | 81128 | 49944 | 10964 | `7635fee72815e2a0f00d0d8c47290c24be425bcaf22262d06598662ff8ff4871` |
| `wooting/Soul-Wooting-80HE-v2.15.bin` | Wooting 80HE | 2.15 | 78080 | 413564 | 134272 | `5e4b140cab74e27e341ba94db9af3afad20dc525192270a362442ead8dc9cd25` |
| `wooting/Soul-Wooting-60HEplus-v2.15.bin` | Wooting 60HE+ | 2.15 | 75776 | 157944 | 13376 | `a33bd7e92a94a8dfa7f86da410d54d2fcf274c1ed17fc5b4371016f745933711` |
| `ch32v/Soul-CH32V-v1.18.0.bin` | WCH CH32V30x, 64 KB RAM | 1.18.0 | 130188 | 25460 | 3120 | `71e2a379d84357026f0e3f6b550f4df618f41064bd9db72e9e09c471370691a0` |
| `ch32v/Soul-CH32V-96K-v1.18.0.bin` | WCH CH32V30x, 96 KB RAM | 1.18.0 | 130996 | 16460 | 18656 | `002ffc15c2d6726e2ecf2055b9b9e001ff5956e8ccaf37b5189f3cb4431e7719` |
| `hpm/Soul-HPM-v1.18.0.bin` | HPMicro HPM5300, chip's own loader | 1.18.0 | 154624 | 845552 | 9224 | `4812bb78a2364452271ec1e639b69e9ebdf5769866da9cd5ad1967582471ae9f` |
| `hpm/Soul-HPM-SparkLink-v1.18.0.bin` | HPMicro HPM5300, SparkLink loader | 1.18.0 | 143336 | 115400 | 9224 | `1a4602b9dbb80f73270567887bd0dfa82c43a9ae451c54865e3748c478461152` |
| `m480/Soul-M480-v1.18.0.bin` | Nuvoton M480 | 1.18.0 | 98608 | 114384 | 46968 | `72d15d88ef78bb49a050233a577d2bbfd43b99432892ba62a14e3cbc8e2d7331` |
| `nations/Soul-N32H-v1.18.0.bin` | Nations N32H48x | 1.18.0 | 103356 | 27716 | 62872 | `f383c8c0df119f17c2507392f5cc02e0296de9f8ae335554fe5805ca477faa51` |
| `any/at32f405.bin` | Artery AT32F402 / AT32F405, any start address | 1.18.0 | 129316 | depends on the keyboard | 3808 | `02691ea93eb8a0122e445624ed2b8b3fd8f646f04aac7ae16457346693be075e` |
| `any/stm32f405.bin` | STM32F405 / F407, Geehy APM32F405 / F407, any start address | 1.18.0 | 98476 | depends on the keyboard | 46424 | `3085e29738490f9b7eeb5f6c438c46b7f220c0ff1b29bb459bc5c7a1939b0140` |
| `any/stm32f401.bin` | STM32F401 / F411, any start address | 1.18.0 | 97876 | depends on the keyboard | 13720 | `a4fbed072f44889a85a8240ffecd0614784fff5bc0e58b77a4044510d6110e61` |
| `any/gd32f303.bin` | GD32F303, any start address | 1.18.0 | 87340 | depends on the keyboard | 2680 | `1619fcc399617ea9db637d6fb385f6fba7dbe55799755548afdb2281fb3b8502` |
| `any/n32g43x.bin` | N32G43x (N32G432 / N32G435), any start address | 1.18.0 | 86616 | depends on the keyboard | 2252 | `8d384cfa11a90992618dd501a3a0d08a5603cd47a6c3ebb884580458bcbae259` |
| `any/at32f405-small.bin` | Artery AT32F402 / AT32F405, any start address | 1.18.0 | 65408 | depends on the keyboard | 29368 | `5fbc5a2ac15fce476d39d69d5133246d649998d73baa8b79ad38f6e51ed1ab88` |
| `any/stm32f405-small.bin` | STM32F405 / F407, Geehy APM32F405 / F407, any start address | 1.18.0 | 60628 | depends on the keyboard | 51448 | `f0964202fb898b8d4a32078b1c0b45f50b236615d00bc67164c75df85369b9c7` |
| `any/stm32f401-small.bin` | STM32F401 / F411, any start address | 1.18.0 | 60048 | depends on the keyboard | 18744 | `0a2f54c209d45176d97162fc7ae4866d22f30ef94ef36f5744f0c16358834989` |
| `any/gd32f303-small.bin` | GD32F303, any start address | 1.18.0 | 54972 | depends on the keyboard | 4096 | `f6642307f517126eba469cd8d892714c5e1649bf1b7478158229abc5af6dfdbe` |
| `any/n32g43x-small.bin` | N32G43x (N32G432 / N32G435), any start address | 1.18.0 | 54020 | depends on the keyboard | 3236 | `a8f9e9382cd0aa718cb17c49498146eb881e96f24dcd11c66f02f71912139712` |
| `any/soul-ch32v.bin` | ch32v30x, starts at 0x08000000 | 1.18.0 | 130188 | 25460 | 3120 | `71e2a379d84357026f0e3f6b550f4df618f41064bd9db72e9e09c471370691a0` |
| `any/soul-ch32v-96k.bin` | ch32v30x, starts at 0x08000000 | 1.18.0 | 130996 | 16460 | 18656 | `002ffc15c2d6726e2ecf2055b9b9e001ff5956e8ccaf37b5189f3cb4431e7719` |
| `any/soul-ch32v-xsyd.bin` | ch32v30x, starts at 0x08004000 | 1.18.0 | 130236 | 9028 | 3120 | `1883f7b7ce174515d0fc7029f4395f915f33d9ec78f756147cdfd829b7f8fc49` |
| `any/soul-ch32v-mchose.bin` | ch32v30x, starts at 0x08005000 | 1.18.0 | 130240 | 4928 | 3120 | `9f4f28f7ed7b5aa79c4ad1b0aace9fbcf860bddeda521aef27df28b94aac118d` |
| `any/soul-hpm.bin` | hpm5300, starts at 0x80003000 | 1.18.0 | 154624 | 845552 | 9224 | `4812bb78a2364452271ec1e639b69e9ebdf5769866da9cd5ad1967582471ae9f` |
| `any/soul-hpm-sparklink.bin` | hpm5300, starts at 0x80021000 | 1.18.0 | 143336 | 115400 | 9224 | `1a4602b9dbb80f73270567887bd0dfa82c43a9ae451c54865e3748c478461152` |
| `any/soul-n32h.bin` | n32h48x, starts at 0x08008000 | 1.18.0 | 103356 | 27716 | 62872 | `f383c8c0df119f17c2507392f5cc02e0296de9f8ae335554fe5805ca477faa51` |
| `any/soul-m480.bin` | m480, starts at 0x00000000 | 1.18.0 | 98608 | 114384 | 46968 | `72d15d88ef78bb49a050233a577d2bbfd43b99432892ba62a14e3cbc8e2d7331` |
| `any/soul-ch58x.bin` | ch584, starts at 0x00005000 | 1.18.0 | 114164 | 209420 | 5552 | `f51ca12af76dc86c6ff1a28f69bba03e300ae510728a081b4c865e1f4ff42eaa` |
| `any/soul-ch58x-hs.bin` | ch585, starts at 0x00005000 | 1.18.0 | 118352 | 205232 | 4024 | `231ad0f3436d34ec8f82ea3e54d9b64a1f1f6369a2a0fdcbd449a4e10660ffe2` |
