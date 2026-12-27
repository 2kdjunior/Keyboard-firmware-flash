# The Soul firmware files in Soul HE 3.0

Made by `tools/build_all.py`; don't edit. The versions come from `tools/fwversions.py`.

- Soul 2.16: boards whose wiring is built in or read from their stock firmware.
- Soul AT32 1.19.0: the key finder learns the wiring. The same version number on every chip.
- Checksums, start addresses and the room left are checked for each file. That says the file is whole, not that a keyboard has run it: see `NOT-TESTED.md`.
- "Free" is what is left for the program in flash, and in RAM for the stack.

Compilers: arm-none-eabi-gcc (15:13.2.rel1-2) 13.2.1 20231009; riscv-none-elf-gcc (xPack GNU RISC-V Embedded GCC x86_64) 14.2.0.
The same sources and compilers give the same bytes: `python3 tools/build_all.py --deps DIR --check` compares.

| File (in app/firmware) | For | Version | Bytes | Flash free | RAM free | SHA-256 |
|---|---|---|---|---|---|---|
| `Soul68HE-v2.16.bin` | MAD68 HE Limited | 2.16 | 114718 | 671732 | 67804 | `00c48c0230e450aaf9eb615ec79e6028d0cbd93fc69ffd9f8b5d5c2cf949327b` |
| `soul-v1/soul-v1-k56.bin` | MadLions V1 boards, 56 keys | 2.16 | 114038 | 672412 | 73876 | `82df723e7cbb81fbc0747c96080d60deb8bb9aa8ec7f81b89ac8d1b100873219` |
| `soul-v1/soul-v1-k57.bin` | MadLions V1 boards, 57 keys | 2.16 | 114218 | 672232 | 73308 | `4dcbed8ecdb5d3acb2141c51d944d198548e1763d1f43aac3ae9dd4c1ede02ac` |
| `soul-v1/soul-v1-k58.bin` | MadLions V1 boards, 58 keys | 2.16 | 113858 | 672592 | 72812 | `937d0af948920c2ad88bb7399aa6a62f4a945dc849edf56ea1dd805a501805fc` |
| `soul-v1/soul-v1-k59.bin` | MadLions V1 boards, 59 keys | 2.16 | 114206 | 672244 | 72276 | `df4962b064b3b76b2b1d252c423b18e3f3ceec71a58af888501aa8043dd0d027` |
| `soul-v1/soul-v1-k60.bin` | MadLions V1 boards, 60 keys | 2.16 | 114122 | 672328 | 71804 | `97a7181b99c3d86d12d0b756b21907b090286cbb215a658f3133140cfdf5b3f4` |
| `soul-v1/soul-v1-k61.bin` | MadLions V1 boards, 61 keys | 2.16 | 114150 | 672300 | 71236 | `b246f9af3d9644701cac04dd366e4027f0b219eaaac44a3e7b40f302ee65a190` |
| `soul-v1/soul-v1-k62.bin` | MadLions V1 boards, 62 keys | 2.16 | 113818 | 672632 | 70740 | `192fe4594f1eda00b002e0d2389c83e1e9fcf9725923f81bac71d7e2b17f45aa` |
| `soul-v1/soul-v1-k63.bin` | MadLions V1 boards, 63 keys | 2.16 | 114054 | 672396 | 70212 | `077b9345d70c020a5cd24e2c14a6b2556faafb20defe6ff45f7102ff6362d415` |
| `soul-v1/soul-v1-k64.bin` | MadLions V1 boards, 64 keys | 2.16 | 113930 | 672520 | 69732 | `6e5bbe61a9b227ed5dc3de30feec432f6b8ce7059fc67afe8f812ec4e618745e` |
| `soul-v1/soul-v1-k65.bin` | MadLions V1 boards, 65 keys | 2.16 | 114086 | 672364 | 69100 | `2934bd51751b18a2c038381f193502f1eb620ea96df1d9fa27bfee8f10329cc5` |
| `soul-v1/soul-v1-k66.bin` | MadLions V1 boards, 66 keys | 2.16 | 113794 | 672656 | 68612 | `09d6bf2ecdc6eb296b7880749c22501939322070b15063dfc45f03e89559bca9` |
| `soul-v1/soul-v1-k67.bin` | MadLions V1 boards, 67 keys | 2.16 | 114122 | 672328 | 68076 | `f281a521295360c0cabf0369b3fc1fd5840a466934713a1bc07efc4a8bf57467` |
| `soul-v1/soul-v1-k68.bin` | MadLions V1 boards, 68 keys | 2.16 | 114082 | 672368 | 67596 | `56c97a82e366f2b1ce5344df91b405b4064a0f46663b97c94ca82815dae66d13` |
| `soul-v1/soul-v1-k69.bin` | MadLions V1 boards, 69 keys | 2.16 | 114174 | 672276 | 67036 | `c2569fad2f811c0ff5f85fb0d3c9ecd154c5f8d10bfa7747eac66889b9367d63` |
| `soul-v1/soul-v1-k70.bin` | MadLions V1 boards, 70 keys | 2.16 | 113922 | 672528 | 66540 | `786913ed6e0d34225d4efcdb2f6e5c2bfaff74dfba9cdb9995323be98641295f` |
| `soul-v1/soul-v1-k71.bin` | MadLions V1 boards, 71 keys | 2.16 | 114126 | 672324 | 66012 | `2ef2848f3abb3152cd59e8fb7533a177e4f1d8ba502778bf3ae4e23ce9426e80` |
| `soul-v1/soul-v1-k72.bin` | MadLions V1 boards, 72 keys | 2.16 | 114050 | 672400 | 65524 | `c6fdd5beb0f2fa63f7c6ef88b4713dc8f2daefc83c48420b4f2a5dc1469bbe2f` |
| `soul-v1/soul-v1-k73.bin` | MadLions V1 boards, 73 keys | 2.16 | 114166 | 672284 | 64964 | `81786f3348a044cd8ac22090d1ab3cb35332c19ebc080115ebdb5420c9b8ce2f` |
| `soul-v1/soul-v1-k74.bin` | MadLions V1 boards, 74 keys | 2.16 | 113810 | 672640 | 64468 | `724385024d86b86d4ffb0fea3171081d2c0503499cf2aeeb225a1bd4fd6deac0` |
| `soul-v1/soul-v1-k75.bin` | MadLions V1 boards, 75 keys | 2.16 | 114146 | 672304 | 63932 | `f96fb8b36834fb6deac8424788679434c28c08e6a6aa0da354a8304f1de56c90` |
| `soul-at32/Soul-AT32-v1.19.0.bin` | Any AT32F405, chip's recovery mode | 1.19.0 | 86572 | 1492 | 25336 | `e866c063872dc46b08e4791dd24903dc27717108f770364abd23087445fc4559` |
| `soul-at32/Soul-AT32-ML2-v1.19.0.bin` | MadLions V2 updater | 1.19.0 | 128680 | 344 | 3408 | `60725e7249f11299ac05802d5b367380d589fe11353115b4c790c7065fc7250f` |
| `soul-at32/Soul-AT32-ML2-test-v1.19.0.bin` | MadLions V2 updater, start-up test | 1.19.0 | 123468 | 5556 | 5088 | `72cda758e204d6f2a652e58162a89a723cf75457b5e6770ba6b430cc65ffa23a` |
| `soul-at32/Soul-AT32-RY-v1.19.0.bin` | RongYuan updater | 1.19.0 | 140748 | 2612 | 3992 | `d493ffedf0e8214c09bea55dce3e039acc37b63ff7d1c88f9f49328336efae74` |
| `soul-at32/Soul-AT32-W669-v1.19.0.bin` | Witmod W669 updater | 1.19.0 | 120588 | 880 | 8416 | `f32e8e3d01b71db570b278fb8282b15d5f0df307136620eee3d87489da65bcfa` |
| `nuphy/Soul-NuPhy-Air75HE-v2.16.bin` | NuPhy Air75 HE | 2.16 | 112704 | 119160 | 34328 | `811243dc2bf38c3b635d46003a12361a63db3a7e636339382ee3d0f10748b383` |
| `keychron/Soul-Keychron-K10-HE-ANSI-v2.16.bin` | Keychron K10 HE ANSI | 2.16 | 86096 | 44976 | 4956 | `ae4568f9400972b85749ef156ea42fd481e2ac3e9881b917a25c48eaaca82703` |
| `keychron/Soul-Keychron-K10-HE-ISO-v2.16.bin` | Keychron K10 HE ISO | 2.16 | 86144 | 44928 | 4564 | `35cd6c4972f8b7d6b6069cf81677cc4a729747bfe754c9a5712549bf6a308423` |
| `keychron/Soul-Keychron-K2-HE-ANSI-v2.16.bin` | Keychron K2 HE ANSI | 2.16 | 87160 | 43912 | 11524 | `f7ec0036899f0edf1af2ad1323465cef18b7cdb915af6e42435745b302703af9` |
| `keychron/Soul-Keychron-K2-HE-ISO-v2.16.bin` | Keychron K2 HE ISO | 2.16 | 87220 | 43852 | 11116 | `b989057886a1cb103d5e7c7f9677b408f81657eb3bf6fb19a8b04219a879a4e1` |
| `keychron/Soul-Keychron-K2-HE-JIS-v2.16.bin` | Keychron K2 HE JIS | 2.16 | 87212 | 43860 | 10380 | `06ae49d9e0983194a82e6663dfce8d99a208472cbbfe3b395a261a431368f816` |
| `keychron/Soul-Keychron-K4-HE-ANSI-v2.16.bin` | Keychron K4 HE ANSI | 2.16 | 85904 | 45168 | 6444 | `a164dd8fe353e86012f4ffbf8ce3171b88a76fc0cf11ca56d543f0be19318314` |
| `keychron/Soul-Keychron-K4-HE-ISO-v2.16.bin` | Keychron K4 HE ISO | 2.16 | 85920 | 45152 | 6044 | `6ad7ad13eb5354fbc6ce883356416e0181790f3bed2a132150523ca8c62fb48d` |
| `keychron/Soul-Keychron-K4-HE-JIS-v2.16.bin` | Keychron K4 HE JIS | 2.16 | 85944 | 45128 | 5332 | `b40b0c73f99501442e30ab3f1ff9f73c7e46132004cc75a39c3eb73dd5fd551b` |
| `keychron/Soul-Keychron-K6-HE-ANSI-v2.16.bin` | Keychron K6 HE ANSI | 2.16 | 87120 | 43952 | 17364 | `d944973eab09d2ffd6acc88ff2f26a25d7cf12fd046ec800d98e687b035bb233` |
| `keychron/Soul-Keychron-K8-HE-ANSI-v2.16.bin` | Keychron K8 HE ANSI | 2.16 | 87204 | 43868 | 10380 | `f6cba866d1b389da00f2b8dd7c39863a31a6eabbddee45b9d10b4e464ea59184` |
| `keychron/Soul-Keychron-K8-HE-ISO-v2.16.bin` | Keychron K8 HE ISO | 2.16 | 87224 | 43848 | 10028 | `c66fd6b0f36eaafc106650e6adfa4a8bf0b507c8a3453536c6ac3188132fd400` |
| `keychron/Soul-Keychron-K8-HE-JIS-v2.16.bin` | Keychron K8 HE JIS | 2.16 | 87280 | 43792 | 8884 | `4a7e1d5fe572c4d3965938e0b4f08e083ed6a386bd8c260b0d531cb3a0c38b9a` |
| `keychron/Soul-Keychron-Q0-HE-v2.16.bin` | Keychron Q0 HE | 2.16 | 80232 | 50840 | 32324 | `705552db0e41fb2ed3d760032b3dba37e935ea25d84b551eb5241e8ef9e8296a` |
| `keychron/Soul-Keychron-Q12-HE-ANSI-v2.16.bin` | Keychron Q12 HE ANSI | 2.16 | 86088 | 44984 | 5332 | `c06905d7ed2bb8a6e9e5ebdb57cb92529c451bc1ef0b065f6874bd2e3b9e2bf2` |
| `keychron/Soul-Keychron-Q12-HE-ISO-v2.16.bin` | Keychron Q12 HE ISO | 2.16 | 86100 | 44972 | 4980 | `d394efed26ee0ded558271da534a4cc1ab3fa2951400a84e93130bb673d74d37` |
| `keychron/Soul-Keychron-Q1-HE-ANSI-v2.16.bin` | Keychron Q1 HE ANSI | 2.16 | 87136 | 43936 | 12252 | `42eaff11c12dc93ffa866a90c10972fc596375b9802daa50e7e88fdbb1ce5969` |
| `keychron/Soul-Keychron-Q1-HE-ISO-v2.16.bin` | Keychron Q1 HE ISO | 2.16 | 87364 | 43708 | 11868 | `66b510730f683ca74fd68301bff0d440c6e8e00201c229ee2e3a7f9ee55e4117` |
| `keychron/Soul-Keychron-Q1-HE-JIS-v2.16.bin` | Keychron Q1 HE JIS | 2.16 | 87200 | 43872 | 10756 | `6dd54e901d5cb4efcc8ac4853501e71b7b8342f55e8de4d2d5477aeb5196c4a9` |
| `keychron/Soul-Keychron-Q2-HE-ANSI-v2.16.bin` | Keychron Q2 HE ANSI | 2.16 | 87084 | 43988 | 17724 | `9cc3dbb1187e7c1a87c2ff42acc5ec5187e90f52d077b0f10b0569c8dd359878` |
| `keychron/Soul-Keychron-Q3-HE-ANSI-v2.16.bin` | Keychron Q3 HE ANSI | 2.16 | 87332 | 43740 | 10028 | `7b3f7538b17995d8a86d4aa4e1203c70ba09f53ed8348c33c9afe25b95a1501a` |
| `keychron/Soul-Keychron-Q3-HE-ISO-v2.16.bin` | Keychron Q3 HE ISO | 2.16 | 87376 | 43696 | 9612 | `44d3e5e0b72a5227f08d07de4310903a66408a2deff57c53086e1cdf0b392a62` |
| `keychron/Soul-Keychron-Q3-HE-JIS-v2.16.bin` | Keychron Q3 HE JIS | 2.16 | 87416 | 43656 | 8524 | `803ef6a1f5ce13334ca7ea2246457137f36308710494d56f60b6ded1526e6028` |
| `keychron/Soul-Keychron-Q4-HE-ANSI-v2.16.bin` | Keychron Q4 HE ANSI | 2.16 | 86792 | 44280 | 20012 | `69331807a792283380ba67e1a0df3579c926bccab549b0403878c850bab9a254` |
| `keychron/Soul-Keychron-Q5-HE-ANSI-v2.16.bin` | Keychron Q5 HE ANSI | 2.16 | 85900 | 45172 | 5700 | `6479c585cb1f45ac1033e9e71fd81e8e2cc5aaf9c3eb6192ab0291a04f6a4ddb` |
| `keychron/Soul-Keychron-Q5-HE-ISO-v2.16.bin` | Keychron Q5 HE ISO | 2.16 | 86092 | 44980 | 5332 | `4c3279f02588db5f09ced68500128b54e494d0cf2507a1a2d3af60dc6e96cdeb` |
| `keychron/Soul-Keychron-Q5-HE-JIS-v2.16.bin` | Keychron Q5 HE JIS | 2.16 | 85956 | 45116 | 4252 | `94dd8690e4524fb73d47b11c48b5c8463562e7246938b5e0a6109bd3716b17e8` |
| `keychron/Soul-Keychron-Q6-HE-ANSI-v2.16.bin` | Keychron Q6 HE ANSI | 2.16 | 86284 | 44788 | 3108 | `9fb55697adc15ffc3fd3194850b2fe3b018107ce852dbe60ddf388b253c63f08` |
| `keychron/Soul-Keychron-Q6-HE-ISO-v2.16.bin` | Keychron Q6 HE ISO | 2.16 | 86184 | 44888 | 4660 | `50f0ca5a2d62a5cf1b750e2e1bb2efd1626a297af530f7ecf651e8f5a91c86ba` |
| `keychron/Soul-Keychron-Q6-HE-JIS-v2.16.bin` | Keychron Q6 HE JIS | 2.16 | 85744 | 45328 | 4476 | `1c422bcda1e183033d30bdc572db86b736abbbeb45feb00b487c17f1ed6901f5` |
| `keychron/Soul-Keychron-L1-HE-ANSI-v2.16.bin` | Lemokey L1 HE ANSI | 2.16 | 86932 | 44140 | 10756 | `6ad04ad2d72e22e5ff5f82020b7b4ec7bb7c8ab6e96f476b64b6498b612103a3` |
| `keychron/Soul-Keychron-P1-HE-ANSI-v2.16.bin` | Lemokey P1 HE ANSI | 2.16 | 86996 | 44076 | 12252 | `2f59a024f3fdc6d8378b700a2de8b2782bc84b80995ece9919deb74204a7e0f3` |
| `keychron/Soul-Keychron-P1-HE-ISO-v2.16.bin` | Lemokey P1 HE ISO | 2.16 | 87204 | 43868 | 11868 | `53042ba4d656cda2d650326a10967dcc7fd7307d6b72f2b8e32690d1b88cf01b` |
| `keychron/Soul-Keychron-P1-HE-JIS-v2.16.bin` | Lemokey P1 HE JIS | 2.16 | 87044 | 44028 | 10756 | `ca399c7f9fd0739706f25fa78cb7bf303dfc9e25f37f2737d1e2bf9506100a92` |
| `keychron/Soul-Keychron-P2-HE-ANSI-v2.16.bin` | Lemokey P2 HE ANSI | 2.16 | 86860 | 44212 | 18236 | `0a4aa0b86e0c97de460411ef238879213585b0fd1ccc78c267e834c04bb50d39` |
| `keychron/Soul-Keychron-P3-HE-ANSI-v2.16.bin` | Lemokey P3 HE ANSI | 2.16 | 87072 | 44000 | 10380 | `12ac41881141f590c50cef3f4d339eb66f689f606cd14da4f98d45ed4b0a50ee` |
| `wooting/Soul-Wooting-80HE-v2.16.bin` | Wooting 80HE | 2.16 | 83200 | 408504 | 133768 | `ac63b5e5dee09afbef5ab3746608b8094eb1bcc840b1cdb754b877dc7d327686` |
| `wooting/Soul-Wooting-60HEplus-v2.16.bin` | Wooting 60HE+ | 2.16 | 80896 | 152800 | 12888 | `3e712849964c9e4299b77a30012c7c65824ed7ecad3b4223a081136822f4ea11` |
| `ch32v/Soul-CH32V-v1.19.0.bin` | WCH CH32V30x, 64 KB RAM | 1.19.0 | 139680 | 15968 | 4468 | `c0ceb3e8b848ef6059feabc6f660b27ef57eee5189c54336f114c8c468165bd3` |
| `ch32v/Soul-CH32V-96K-v1.19.0.bin` | WCH CH32V30x, 96 KB RAM | 1.19.0 | 140348 | 7108 | 19688 | `a36a17542b8312e51bfd30d8f085435ef442d60ea302fcb96d87f571c1df7c5b` |
| `hpm/Soul-HPM-v1.19.0.bin` | HPMicro HPM5300, chip's own loader | 1.19.0 | 163072 | 837088 | 9224 | `365efc6a0173366b9f4118de1a20ea98eef56171e062016e037443f9fcc325a2` |
| `hpm/Soul-HPM-SparkLink-v1.19.0.bin` | HPMicro HPM5300, SparkLink loader | 1.19.0 | 151816 | 106936 | 9224 | `32d51d51769603ca087680c47238facdadfeb82a49a68700d08060c5d8d4a68e` |
| `m480/Soul-M480-v1.19.0.bin` | Nuvoton M480 | 1.19.0 | 102424 | 110568 | 46528 | `66bfdad45fd312ebcdeb9716c327ee337ecd0349ee7119df232145b05fd56bc4` |
| `nations/Soul-N32H-v1.19.0.bin` | Nations N32H48x | 1.19.0 | 107164 | 23908 | 62432 | `749bce0d6cd83202df14c1fb0c8864914970722d55d4941240035ac1651755e9` |
| `any/at32f405.bin` | Artery AT32F402 / AT32F405, any start address | 1.19.0 | 131856 | depends on the keyboard | 3296 | `f4c78edd5cce72d9844e2680cfc1dd759ee95d996ea3930a9b050613750aee1a` |
| `any/stm32f405.bin` | STM32F405 / F407, Geehy APM32F405 / F407, any start address | 1.19.0 | 106916 | depends on the keyboard | 44560 | `7a0c56a59159e33631190e1c0de57b509f1bdbb2684fb1f220dc13ddd874ad1b` |
| `any/stm32f401.bin` | STM32F401 / F411, any start address | 1.19.0 | 106556 | depends on the keyboard | 11856 | `43414441a7c169155e3eea6b5678019247c257fce1d7b9847a23d9124aaef009` |
| `any/gd32f303.bin` | GD32F303, any start address | 1.19.0 | 97236 | depends on the keyboard | 2860 | `50ed30c7312fab907041f3ef5c4dfcf555dee8e35f596d9dd549d0ed558f7a46` |
| `any/n32g43x.bin` | N32G43x (N32G432 / N32G435), any start address | 1.19.0 | 95892 | depends on the keyboard | 2224 | `4de868949fccb816062e8706786c17e32c585e6826fb5d098cd5654a535ffdf9` |
| `any/at32f405-small.bin` | Artery AT32F402 / AT32F405, any start address | 1.19.0 | 64856 | depends on the keyboard | 29520 | `6ba9d7c7af897333f3a5621268015ceee2cdc841f10a90bce41c613cd5d8427c` |
| `any/stm32f405-small.bin` | STM32F405 / F407, Geehy APM32F405 / F407, any start address | 1.19.0 | 61864 | depends on the keyboard | 50800 | `8f02d1c6f24454b0b02f027289b8db0cb301fb5372898b6ad5903b215e475476` |
| `any/stm32f401-small.bin` | STM32F401 / F411, any start address | 1.19.0 | 61260 | depends on the keyboard | 18092 | `a20d15010beb161ed018bfcb8f8c61ba80f475f199a04c2bc89b3918a71eacc4` |
| `any/gd32f303-small.bin` | GD32F303, any start address | 1.19.0 | 62576 | depends on the keyboard | 5040 | `24366c19a0894908bba7f888ce3a9fbd545b083606c859f4ef86fddaabebb13c` |
| `any/n32g43x-small.bin` | N32G43x (N32G432 / N32G435), any start address | 1.19.0 | 61692 | depends on the keyboard | 3736 | `5daf35738d91fd8eb8accac01db1bbf30179476779c4307672761a12ea7638aa` |
| `any/soul-ch32v.bin` | ch32v30x, starts at 0x08000000 | 1.19.0 | 139680 | 15968 | 4468 | `c0ceb3e8b848ef6059feabc6f660b27ef57eee5189c54336f114c8c468165bd3` |
| `any/soul-ch32v-96k.bin` | ch32v30x, starts at 0x08000000 | 1.19.0 | 140348 | 7108 | 19688 | `a36a17542b8312e51bfd30d8f085435ef442d60ea302fcb96d87f571c1df7c5b` |
| `any/soul-ch32v-xsyd.bin` | ch32v30x, starts at 0x08004000 | 1.19.0 | 134140 | 5124 | 4468 | `0f460540c9ef214fce29ae0aeba3b4e0eee92014e2dbfb650a858de7e4719fff` |
| `any/soul-ch32v-mchose.bin` | ch32v30x, starts at 0x08005000 | 1.19.0 | 134144 | 1024 | 4468 | `0aef9c7c4e76c78aacbd0f60c8dce7f2b492b5ca726b86eb50aa919c8a5aa8ef` |
| `any/soul-hpm.bin` | hpm5300, starts at 0x80003000 | 1.19.0 | 163072 | 837088 | 9224 | `365efc6a0173366b9f4118de1a20ea98eef56171e062016e037443f9fcc325a2` |
| `any/soul-hpm-sparklink.bin` | hpm5300, starts at 0x80021000 | 1.19.0 | 151816 | 106936 | 9224 | `32d51d51769603ca087680c47238facdadfeb82a49a68700d08060c5d8d4a68e` |
| `any/soul-n32h.bin` | n32h48x, starts at 0x08008000 | 1.19.0 | 107164 | 23908 | 62432 | `749bce0d6cd83202df14c1fb0c8864914970722d55d4941240035ac1651755e9` |
| `any/soul-m480.bin` | m480, starts at 0x00000000 | 1.19.0 | 102424 | 110568 | 46528 | `66bfdad45fd312ebcdeb9716c327ee337ecd0349ee7119df232145b05fd56bc4` |
| `any/soul-ch58x.bin` | ch584, starts at 0x00005000 | 1.19.0 | 123020 | 200564 | 5092 | `fc2be5280c78c3767c4d6b23a323273c6b03d655894d15d7457f3746392aefcd` |
| `any/soul-ch58x-hs.bin` | ch585, starts at 0x00005000 | 1.19.0 | 127116 | 196468 | 3564 | `6d545f4b9a82f46f2bf1b38e70b8af64176f6795038b8a361ca6a86048b140ae` |
