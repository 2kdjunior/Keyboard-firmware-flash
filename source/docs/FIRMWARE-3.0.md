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
| `Soul68HE-v2.19.bin` | MAD68 HE Limited | 2.19 | 124142 | 662308 | 66892 | `31986ce18aa3e9b3296c5e04e05a306df72c042ae70990b143edb54e879ab1c0` |
| `soul-v1/soul-v1-k56.bin` | MadLions V1 boards, 56 keys | 2.19 | 123434 | 663016 | 72972 | `1514bbddaf97ad8783ffd54e83e898f821eab51da301d4b7600c8da8d30206f8` |
| `soul-v1/soul-v1-k57.bin` | MadLions V1 boards, 57 keys | 2.19 | 123602 | 662848 | 72396 | `d9890ad28608bee294f0f21ea94b7cfee185bd238c4ba30b351c71a48d7089f9` |
| `soul-v1/soul-v1-k58.bin` | MadLions V1 boards, 58 keys | 2.19 | 123366 | 663084 | 71908 | `fc3260d25161186a17f5427345df9257c65373bbeae5e19ed01d0baac5ca152f` |
| `soul-v1/soul-v1-k59.bin` | MadLions V1 boards, 59 keys | 2.19 | 123590 | 662860 | 71372 | `78e6b04513989465f06683c90926e2e6362b3efafb3dd1cf47f6a32bd53c0051` |
| `soul-v1/soul-v1-k60.bin` | MadLions V1 boards, 60 keys | 2.19 | 123510 | 662940 | 70892 | `031629d8fdd511bb3e01764257faa3e0a1bb69124aba610298ae27f0c91d556a` |
| `soul-v1/soul-v1-k61.bin` | MadLions V1 boards, 61 keys | 2.19 | 123530 | 662920 | 70332 | `6d5d47bb87c20847e04450a0ab40a313063b99468c6f2cd28813aeea0f1e0c80` |
| `soul-v1/soul-v1-k62.bin` | MadLions V1 boards, 62 keys | 2.19 | 123354 | 663096 | 69844 | `926483ba1fdbbb9dab25be946ea2811f1cbae6f2ee0de9e115919cf5aa71de49` |
| `soul-v1/soul-v1-k63.bin` | MadLions V1 boards, 63 keys | 2.19 | 123458 | 662992 | 69300 | `c1b0fc66b44ff85feb3c2bbee12e2140bd8375a32cb1f96fe55e6cc5614fed06` |
| `soul-v1/soul-v1-k64.bin` | MadLions V1 boards, 64 keys | 2.19 | 123314 | 663136 | 68828 | `49325cc500691756e6673695af36a3868c8e44ec50e90d232309aabaa440b325` |
| `soul-v1/soul-v1-k65.bin` | MadLions V1 boards, 65 keys | 2.19 | 123482 | 662968 | 68196 | `78fc0b4c3e14dd5bb961a27f38f643d5c8fc1aa386e4ab3ce2f4de029781d620` |
| `soul-v1/soul-v1-k66.bin` | MadLions V1 boards, 66 keys | 2.19 | 123322 | 663128 | 67708 | `b780e8d1c945b3cc0b6ae748cc26b7fc4b587a446124ac7b46f02c9449d706da` |
| `soul-v1/soul-v1-k67.bin` | MadLions V1 boards, 67 keys | 2.19 | 123514 | 662936 | 67172 | `6300be2b3623cb5c9d5f2afe8338ae30f0fabf962b8c49b3b7ee8fbf6c65ab85` |
| `soul-v1/soul-v1-k68.bin` | MadLions V1 boards, 68 keys | 2.19 | 123474 | 662976 | 66684 | `5a128e5b9f9c335c3d8cf95e2ba003f6237f198d192b7b30f530998930cc276b` |
| `soul-v1/soul-v1-k69.bin` | MadLions V1 boards, 69 keys | 2.19 | 123562 | 662888 | 66124 | `8592e041094e9c0b37e6c53acabebacaca7770a4718408fa891605ed4c5bc008` |
| `soul-v1/soul-v1-k70.bin` | MadLions V1 boards, 70 keys | 2.19 | 123482 | 662968 | 65644 | `9b32c26acade1e35a3766af765b87e0bdc56efb1da3c05002281dfaab7a5cf6a` |
| `soul-v1/soul-v1-k71.bin` | MadLions V1 boards, 71 keys | 2.19 | 123522 | 662928 | 65100 | `896f13155c44c8f860b1cbc5c3ff7af452e83c61a3500885ff9b27239b71c733` |
| `soul-v1/soul-v1-k72.bin` | MadLions V1 boards, 72 keys | 2.19 | 123454 | 662996 | 64620 | `307cc805abcf71421c43e7356f7f3f4d917bad4bfe8153fbf24fe1c532851bae` |
| `soul-v1/soul-v1-k73.bin` | MadLions V1 boards, 73 keys | 2.19 | 123554 | 662896 | 64052 | `b88c4cf3da89313a3f0e2df6066fde7c227a05b1a0a036184706dcd0825ed7ce` |
| `soul-v1/soul-v1-k74.bin` | MadLions V1 boards, 74 keys | 2.19 | 123338 | 663112 | 63572 | `c4c3922b811707312f00cf7965c03e1f994e5f2542d049238a09bd798c07fb10` |
| `soul-v1/soul-v1-k75.bin` | MadLions V1 boards, 75 keys | 2.19 | 123538 | 662912 | 63028 | `890a22f51de1ea4da99b190eb008b3a29d12dfe04e427f9be7c514bfb9f9e275` |
| `soul-at32/Soul-AT32-v1.22.0.bin` | Any AT32F405, chip's recovery mode | 1.22.0 | 85244 | 2820 | 24884 | `6139c65c5e7f44f375902750f33202f65fd43e91a466b18ae3d5a3bdbea6edec` |
| `soul-at32/Soul-AT32-setup-v1.22.0.bin` | Any AT32F405, recovery mode, with the key finder | 1.22.0 | 82984 | 5080 | 24924 | `631f1ed24f8cf75e87a049e230f69604054c7f7454043d97c26453b6f3c93bfc` |
| `soul-at32/Soul-AT32-ML2-v1.22.0.bin` | MadLions V2 updater | 1.22.0 | 128752 | 272 | 2536 | `c6dc3a036d77d93ecaf37146a7212e49722abf5c202298f049c965bedb216cd4` |
| `soul-at32/Soul-AT32-ML2-setup-v1.22.0.bin` | MadLions V2 updater, with the key finder | 1.22.0 | 126656 | 2368 | 2576 | `e0dfefc30e1148367817614b8f8690b53795769393658c87fb103d26850f1669` |
| `soul-at32/Soul-AT32-ML2-test-v1.22.0.bin` | MadLions V2 updater, start-up test | 1.22.0 | 120080 | 8944 | 4216 | `be5ea4baaa27158febc6b979e68f0df82389cbc54addd69bfd48c210256c34fe` |
| `soul-at32/Soul-AT32-RY-v1.22.0.bin` | RongYuan updater | 1.22.0 | 136896 | 6464 | 3120 | `951a1ee90f59cb83ddc6aaa667e49c484b311a30fe6316edbd84d94a329dce06` |
| `soul-at32/Soul-AT32-W669-v1.22.0.bin` | Witmod W669 updater | 1.22.0 | 119636 | 1200 | 7956 | `438760361dad4eb6513a289e14b0355192091a8d4c5a887f05dc3dde28c5a5db` |
| `soul-at32/Soul-AT32-W669-setup-v1.22.0.bin` | Witmod W669 updater, with the key finder | 1.22.0 | 119000 | 2632 | 7584 | `304ca3ce803749d889495a169bad2115131e971a59af8f2d9a28afbfb770b986` |
| `nuphy/Soul-NuPhy-Air75HE-v2.19.bin` | NuPhy Air75 HE | 2.19 | 112704 | 110080 | 33424 | `ecea2db1a73d983605ca8f079ed6c0b5ddd5e6afb50f853dc81754b9fc56b461` |
| `keychron/Soul-Keychron-K10-HE-ANSI-v2.19.bin` | Keychron K10 HE ANSI | 2.19 | 94808 | 36264 | 4060 | `81049533296e297578aaf08081db5ed105fcfb787094c8ba5b8a7ab128000c2d` |
| `keychron/Soul-Keychron-K10-HE-ISO-v2.19.bin` | Keychron K10 HE ISO | 2.19 | 94864 | 36208 | 3668 | `1c7fb6c420c9767c613430ab38e7ae41f59b5b13d9bf6b4b7529c761e95149f1` |
| `keychron/Soul-Keychron-K2-HE-ANSI-v2.19.bin` | Keychron K2 HE ANSI | 2.19 | 96016 | 35056 | 10620 | `edd1abadd43f2b9d0cb6eca3dde39af0b8fc135cde0b16e7dcdeb1702ce85cb7` |
| `keychron/Soul-Keychron-K2-HE-ISO-v2.19.bin` | Keychron K2 HE ISO | 2.19 | 96076 | 34996 | 10220 | `e74571f4696d843bad6be47db29b788efad861e5e6a8908ddd482561eafbf2ad` |
| `keychron/Soul-Keychron-K2-HE-JIS-v2.19.bin` | Keychron K2 HE JIS | 2.19 | 96068 | 35004 | 9484 | `aeea91a4017501c1ba354c53bbda67980b51683de2daa820445fdcce4c198cca` |
| `keychron/Soul-Keychron-K4-HE-ANSI-v2.19.bin` | Keychron K4 HE ANSI | 2.19 | 94712 | 36360 | 5540 | `f76f5edb8130502c344e1141f89fe7f2aa11e3be1bb26959eaaf30312ec59474` |
| `keychron/Soul-Keychron-K4-HE-ISO-v2.19.bin` | Keychron K4 HE ISO | 2.19 | 94736 | 36336 | 5140 | `50ce25143331d8643f4223fd5aeb7575526886fc9cba99278fe0d38f3c40d342` |
| `keychron/Soul-Keychron-K4-HE-JIS-v2.19.bin` | Keychron K4 HE JIS | 2.19 | 94768 | 36304 | 4428 | `e5477fb8454488ee927727f91093dd82ef5083bd4e9aa4d1ea5e55c9926457bd` |
| `keychron/Soul-Keychron-K6-HE-ANSI-v2.19.bin` | Keychron K6 HE ANSI | 2.19 | 95992 | 35080 | 16460 | `d9d25e7d31e8ef8483e296ba1b64caf578c5930134c36a631cf907f1f7fb81e6` |
| `keychron/Soul-Keychron-K8-HE-ANSI-v2.19.bin` | Keychron K8 HE ANSI | 2.19 | 96068 | 35004 | 9484 | `3ffde65a5d3cb26d4165084a350b4ae236b39735b8f0cf9d8f2443d64a627efc` |
| `keychron/Soul-Keychron-K8-HE-ISO-v2.19.bin` | Keychron K8 HE ISO | 2.19 | 96072 | 35000 | 9124 | `17164ae0a0f3832e3506b4c63a86db3f96c78e201fe6c43157b33cec62c7c924` |
| `keychron/Soul-Keychron-K8-HE-JIS-v2.19.bin` | Keychron K8 HE JIS | 2.19 | 96144 | 34928 | 7980 | `edb9a81a56090ae0d347c61112a36486045fbd4367e922653000684c60716c60` |
| `keychron/Soul-Keychron-Q0-HE-v2.19.bin` | Keychron Q0 HE | 2.19 | 88312 | 42760 | 31452 | `45744b2a612640eed4343dd322510d9f9f7760bbcc39e85be7a93cd508502d3f` |
| `keychron/Soul-Keychron-Q12-HE-ANSI-v2.19.bin` | Keychron Q12 HE ANSI | 2.19 | 94904 | 36168 | 4428 | `e2279b5adf5201170d3397e157c5d0dc93fff5b17f53525bb15aeebc0d662834` |
| `keychron/Soul-Keychron-Q12-HE-ISO-v2.19.bin` | Keychron Q12 HE ISO | 2.19 | 94908 | 36164 | 4076 | `5ac9c05045ee2b1851f7a0e5aa800b72f5187fd79a1ed76706d688f7e3fb9d39` |
| `keychron/Soul-Keychron-Q1-HE-ANSI-v2.19.bin` | Keychron Q1 HE ANSI | 2.19 | 96120 | 34952 | 11356 | `af33253b8d2facad5914cda02303ec9644936e8d5aa16c5a4b361a8f8657e528` |
| `keychron/Soul-Keychron-Q1-HE-ISO-v2.19.bin` | Keychron Q1 HE ISO | 2.19 | 96228 | 34844 | 10972 | `fa134be9567910e726714dc90a2c20f4df159ff37353701434b445789f4c91c8` |
| `keychron/Soul-Keychron-Q1-HE-JIS-v2.19.bin` | Keychron Q1 HE JIS | 2.19 | 96224 | 34848 | 9860 | `99693b33f939a2f5fb3e731b8733b47b40a7db7c799d72f92ccfddb7c0466bd1` |
| `keychron/Soul-Keychron-Q2-HE-ANSI-v2.19.bin` | Keychron Q2 HE ANSI | 2.19 | 96084 | 34988 | 16828 | `08eadd044ce97f88980261effae543e9e03757f7aea65f62f579b9fad0a48336` |
| `keychron/Soul-Keychron-Q3-HE-ANSI-v2.19.bin` | Keychron Q3 HE ANSI | 2.19 | 96188 | 34884 | 9124 | `5720f653766c855422204a1d3000e6b0a13640dd374b4d7a9120a21789dd3c89` |
| `keychron/Soul-Keychron-Q3-HE-ISO-v2.19.bin` | Keychron Q3 HE ISO | 2.19 | 96240 | 34832 | 8708 | `2a67fbc39f3229bf4a0731bb8c9c1adaa7b90afbf41fbf6eb57e2364365eba98` |
| `keychron/Soul-Keychron-Q3-HE-JIS-v2.19.bin` | Keychron Q3 HE JIS | 2.19 | 96280 | 34792 | 7620 | `866b658ef7bddc65c41d932ed7ea6855e6dd3e2938cb1c018c48de6dbb043c89` |
| `keychron/Soul-Keychron-Q4-HE-ANSI-v2.19.bin` | Keychron Q4 HE ANSI | 2.19 | 95784 | 35288 | 19108 | `1b972e6b0433bce44e99de36fcdd06f0bd6efa2135b5e77caff4601b3d1ab27b` |
| `keychron/Soul-Keychron-Q5-HE-ANSI-v2.19.bin` | Keychron Q5 HE ANSI | 2.19 | 94900 | 36172 | 4796 | `b90100054c6032893d9a0a19789c10dedbe02921cb191b8025c6b2fdaab2764c` |
| `keychron/Soul-Keychron-Q5-HE-ISO-v2.19.bin` | Keychron Q5 HE ISO | 2.19 | 94908 | 36164 | 4428 | `fbf52f26cddee823a60a62e68ab787e8fe0505a38cced8dc592a1dfdca97dea9` |
| `keychron/Soul-Keychron-Q5-HE-JIS-v2.19.bin` | Keychron Q5 HE JIS | 2.19 | 94916 | 36156 | 3348 | `6c4482e0055249edd394218043be6ce64fa2c2f6a315c0610965f65deba4ed5a` |
| `keychron/Soul-Keychron-Q6-HE-ANSI-v2.19.bin` | Keychron Q6 HE ANSI | 2.19 | 95084 | 35988 | 4100 | `3ee511fb01b79b1f79455baf9cd34b7b3c7fcef0d4ef5b98f09a4ed24c6e0dab` |
| `keychron/Soul-Keychron-Q6-HE-ISO-v2.19.bin` | Keychron Q6 HE ISO | 2.19 | 95080 | 35992 | 3764 | `3d226e7996a56ee801cdecc388a0db32395f2ae09fbdfba0673a66a125b3359c` |
| `keychron/Soul-Keychron-Q6-HE-JIS-v2.19.bin` | Keychron Q6 HE JIS | 2.19 | 94656 | 36416 | 3580 | `e3506e2132b8d8d79348dcea04823bab945ebcef3caa7fc0fc9c647f15a383ba` |
| `keychron/Soul-Keychron-L1-HE-ANSI-v2.19.bin` | Lemokey L1 HE ANSI | 2.19 | 95956 | 35116 | 9860 | `cb23c0d438ba744e2597924b3b022893d5e9f815b875c7e3cec5654abe2ad367` |
| `keychron/Soul-Keychron-P1-HE-ANSI-v2.19.bin` | Lemokey P1 HE ANSI | 2.19 | 95988 | 35084 | 11356 | `2f5ef7a363029a06a6979b5c9c3652ba982945062b8102fcffffb8d6aae54b18` |
| `keychron/Soul-Keychron-P1-HE-ISO-v2.19.bin` | Lemokey P1 HE ISO | 2.19 | 96068 | 35004 | 10972 | `9a50637f0cd348b67feea99f82ea4968047f014e338bf3481ba5b37093fb3297` |
| `keychron/Soul-Keychron-P1-HE-JIS-v2.19.bin` | Lemokey P1 HE JIS | 2.19 | 96068 | 35004 | 9860 | `8c3094abae8e3a072539eaa100eb6d2883eb605819c968c775933f3ce8036b8d` |
| `keychron/Soul-Keychron-P2-HE-ANSI-v2.19.bin` | Lemokey P2 HE ANSI | 2.19 | 95852 | 35220 | 17340 | `8aaa2bd13b58a4668b85ccf62c2fa115dd757c8edb5933ced07a66c06e8093cb` |
| `keychron/Soul-Keychron-P3-HE-ANSI-v2.19.bin` | Lemokey P3 HE ANSI | 2.19 | 95928 | 35144 | 9484 | `033df7862f8ddf71d4ea746fe1fd833d792be68cd314334a171f226eb5a48b63` |
| `wooting/Soul-Wooting-80HE-v2.19.bin` | Wooting 80HE | 2.19 | 92160 | 399532 | 132856 | `3afd8cc60a6a409107642707fa8c0852b52a9679b6f2ce5569bd57ffb42e7c99` |
| `wooting/Soul-Wooting-60HEplus-v2.19.bin` | Wooting 60HE+ | 2.19 | 89856 | 143820 | 11984 | `91f0b1d1d80a833ebafab2ff442b58599ddb8ce79787c7f8426ddc5669aad153` |
| `ch32v/Soul-CH32V-v1.22.0.bin` | WCH CH32V30x, 64 KB RAM | 1.22.0 | 149372 | 6276 | 3988 | `5088d9868fc76152697cfba2c4fa83494acdde7a75ff14cf3aa7eb70a7551d7a` |
| `ch32v/Soul-CH32V-96K-v1.22.0.bin` | WCH CH32V30x, 96 KB RAM | 1.22.0 | 137764 | 9692 | 19204 | `fdfcd8c3ecf812fc11d98ec8e4d1c5cb718659d99d30b3c6b8cee8401067ad77` |
| `hpm/Soul-HPM-v1.22.0.bin` | HPMicro HPM5300, chip's own loader | 1.22.0 | 175360 | 824872 | 9224 | `20b60e9b4596cea3336556ebb63f05d48573c89267db358309488db2cb5bc1ad` |
| `hpm/Soul-HPM-SparkLink-v1.22.0.bin` | HPMicro HPM5300, SparkLink loader | 1.22.0 | 164032 | 94720 | 9224 | `0683d836bbf932f15b8681c25207e2a7ba60a6f4c3ba161e2075990be44750af` |
| `m480/Soul-M480-v1.22.0.bin` | Nuvoton M480 | 1.22.0 | 111308 | 101684 | 45632 | `7ce370f81a939693787983af1f88b7764f125e3e066e74ed9f1cf073b59cffb2` |
| `nations/Soul-N32H-v1.22.0.bin` | Nations N32H48x | 1.22.0 | 116776 | 14296 | 61536 | `cb0640c64eb1c5e60727024db4119c5ab5083857a69e3b40217f6d8a69004caf` |
| `any/at32f405.bin` | Artery AT32F402 / AT32F405, any start address | 1.22.0 | 137620 | depends on the keyboard | 2408 | `15c8097d8331a9461b32e7882f40afa0af5009cc4a68f0491e1293409ff9483c` |
| `any/stm32f405.bin` | STM32F405 / F407, Geehy APM32F405 / F407, any start address | 1.22.0 | 115636 | depends on the keyboard | 43664 | `4c98a34c3b75e1764dd327759c59f3e1634c56f0f0ec131f925b77cf2d0ae10d` |
| `any/stm32f401.bin` | STM32F401 / F411, any start address | 1.22.0 | 115284 | depends on the keyboard | 10960 | `2652f5192dcbe93be143c6b23ab49ab8e420a421f1a95b2aa422f86b5a0d49e9` |
| `any/gd32f303.bin` | GD32F303, any start address | 1.22.0 | 104348 | depends on the keyboard | 2380 | `9a6e6df7cb7678f38e1dba751a5a8ba91a020fa89c28c6e45b2c72a6127ee9ec` |
| `any/n32g43x.bin` | N32G43x (N32G432 / N32G435), any start address | 1.22.0 | 95376 | depends on the keyboard | 2284 | `bf240b9eac7ac153c308ccd373b76042f2e144eabe51ffb51dcff1a74cd7ef06` |
| `any/at32f405-small.bin` | Artery AT32F402 / AT32F405, any start address | 1.22.0 | 64840 | depends on the keyboard | 29520 | `d965813566be900f59cc4fd62f47f290112e6df73f335c10d5696dbfa93966a5` |
| `any/stm32f405-small.bin` | STM32F405 / F407, Geehy APM32F405 / F407, any start address | 1.22.0 | 64732 | depends on the keyboard | 50332 | `48744bae1d6c40c42d705f50f31ec5a18a8014f25d929e44617b600696a03cdf` |
| `any/stm32f401-small.bin` | STM32F401 / F411, any start address | 1.22.0 | 64164 | depends on the keyboard | 17628 | `7ecc1f0930db4d5c3f22160b44a6f4e03e90ff6daff6f7a2df423ac210dd0c29` |
| `any/gd32f303-small.bin` | GD32F303, any start address | 1.22.0 | 65248 | depends on the keyboard | 4568 | `ef17cbdf9e2212b384092948aa83a672b55a49cdc13ecc453447df3495797278` |
| `any/n32g43x-small.bin` | N32G43x (N32G432 / N32G435), any start address | 1.22.0 | 64384 | depends on the keyboard | 3280 | `a8587e9c1cc671963f415fc4cbdeba53c94c5cb5c29903d5346517f17740d641` |
| `any/soul-ch32v.bin` | ch32v30x, starts at 0x08000000 | 1.22.0 | 149372 | 6276 | 3988 | `5088d9868fc76152697cfba2c4fa83494acdde7a75ff14cf3aa7eb70a7551d7a` |
| `any/soul-ch32v-96k.bin` | ch32v30x, starts at 0x08000000 | 1.22.0 | 137764 | 9692 | 19204 | `fdfcd8c3ecf812fc11d98ec8e4d1c5cb718659d99d30b3c6b8cee8401067ad77` |
| `any/soul-ch32v-xsyd.bin` | ch32v30x, starts at 0x08004000 | 1.22.0 | 137176 | 2088 | 3988 | `d7dcb9438daae3cd345d6d1f9eb78aee8cbc17be1ec3c6b56ff38895b41e4a3b` |
| `any/soul-ch32v-mchose.bin` | ch32v30x, starts at 0x08005000 | 1.22.0 | 132864 | 2304 | 3988 | `2c7bfc1a8e1a21f99ea8852b601ac650bbe800de8540fde617913782e21f2432` |
| `any/soul-hpm.bin` | hpm5300, starts at 0x80003000 | 1.22.0 | 175360 | 824872 | 9224 | `20b60e9b4596cea3336556ebb63f05d48573c89267db358309488db2cb5bc1ad` |
| `any/soul-hpm-sparklink.bin` | hpm5300, starts at 0x80021000 | 1.22.0 | 164032 | 94720 | 9224 | `0683d836bbf932f15b8681c25207e2a7ba60a6f4c3ba161e2075990be44750af` |
| `any/soul-n32h.bin` | n32h48x, starts at 0x08008000 | 1.22.0 | 116776 | 14296 | 61536 | `cb0640c64eb1c5e60727024db4119c5ab5083857a69e3b40217f6d8a69004caf` |
| `any/soul-m480.bin` | m480, starts at 0x00000000 | 1.22.0 | 111308 | 101684 | 45632 | `7ce370f81a939693787983af1f88b7764f125e3e066e74ed9f1cf073b59cffb2` |
| `any/soul-ch58x.bin` | ch584, starts at 0x00005000 | 1.22.0 | 135120 | 188464 | 4192 | `d31aadd6d348950da9704f6a621b7a52004d9dd71797fac150c43ed9ec4aae29` |
| `any/soul-ch58x-hs.bin` | ch585, starts at 0x00005000 | 1.22.0 | 136884 | 186700 | 3080 | `30ca7709bc33bda37915a02a0f9cabc65f0f78460f97a30ad02748b13742884c` |
