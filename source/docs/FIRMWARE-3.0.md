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
| `Soul68HE-v2.19.bin` | MAD68 HE Limited | 2.19 | 124102 | 662348 | 66892 | `7ded62a9bb1ab3ad837abb001de517b63fb188a2730db3033d4704e88e70a5f7` |
| `soul-v1/soul-v1-k56.bin` | MadLions V1 boards, 56 keys | 2.19 | 123394 | 663056 | 72972 | `c67433cd0d86b3447b5f409e4743565f849232e42dd387962810ad1bb575fcd3` |
| `soul-v1/soul-v1-k57.bin` | MadLions V1 boards, 57 keys | 2.19 | 123562 | 662888 | 72396 | `46f3a6d11c8f552068ed629dc32b65b29d7a4f5d5f4282c0f4de04d604273211` |
| `soul-v1/soul-v1-k58.bin` | MadLions V1 boards, 58 keys | 2.19 | 123326 | 663124 | 71908 | `05b6b5219713077435f2e18801f9bcb1d04619aac994b3ebfbf8e142a2f746f6` |
| `soul-v1/soul-v1-k59.bin` | MadLions V1 boards, 59 keys | 2.19 | 123550 | 662900 | 71372 | `4ee0a8f6cfe936de7c4e17ad1f9bfd914a40ad7bfc0529fa6d704684d42b2927` |
| `soul-v1/soul-v1-k60.bin` | MadLions V1 boards, 60 keys | 2.19 | 123470 | 662980 | 70892 | `aa5cd26d74c7bf5c65413be370949300be96a699effc2128ac038a6c72a43976` |
| `soul-v1/soul-v1-k61.bin` | MadLions V1 boards, 61 keys | 2.19 | 123490 | 662960 | 70332 | `c471c005f2b0e2f641f1e9f9148096b5ac59268551b39869e7e1e22f78a9dd1a` |
| `soul-v1/soul-v1-k62.bin` | MadLions V1 boards, 62 keys | 2.19 | 123314 | 663136 | 69844 | `b57abee02f2015c7e4b24d34d0b7e3eb65534c9f26669635170c793788890b96` |
| `soul-v1/soul-v1-k63.bin` | MadLions V1 boards, 63 keys | 2.19 | 123418 | 663032 | 69300 | `e9690f56314214bca19ca12212d201e9a1dcf3d2b26c59c73d30ec5059b0872d` |
| `soul-v1/soul-v1-k64.bin` | MadLions V1 boards, 64 keys | 2.19 | 123274 | 663176 | 68828 | `09b0a78a443ee1f6aa0801f885f23df087f7de6186958e09c96953e1e5ffc4e0` |
| `soul-v1/soul-v1-k65.bin` | MadLions V1 boards, 65 keys | 2.19 | 123442 | 663008 | 68196 | `475c331acce37333756b99866ca3b270edb332965b98f58093a6da0cb9560354` |
| `soul-v1/soul-v1-k66.bin` | MadLions V1 boards, 66 keys | 2.19 | 123282 | 663168 | 67708 | `200aa27bc7a4208fee6572c6e56b6984590d1653ef50bc35a894652fb27f2b4e` |
| `soul-v1/soul-v1-k67.bin` | MadLions V1 boards, 67 keys | 2.19 | 123474 | 662976 | 67172 | `67a157e9a556e0a2e6883c9b17f61397760ecf555f786603496330727774e487` |
| `soul-v1/soul-v1-k68.bin` | MadLions V1 boards, 68 keys | 2.19 | 123434 | 663016 | 66684 | `5b05df716626fa974f371a7366c19d6f95654257c8132489f913d72dee728561` |
| `soul-v1/soul-v1-k69.bin` | MadLions V1 boards, 69 keys | 2.19 | 123522 | 662928 | 66124 | `e985445b696f6e1689751d58b12f8d50a48115274d7637f436b6edb867960c3b` |
| `soul-v1/soul-v1-k70.bin` | MadLions V1 boards, 70 keys | 2.19 | 123442 | 663008 | 65644 | `54975050be2e15eebff7e99887bf164f8b8104eb2f140cb312476eb90411c907` |
| `soul-v1/soul-v1-k71.bin` | MadLions V1 boards, 71 keys | 2.19 | 123482 | 662968 | 65100 | `6be723f3c5f99c94413771562974be0881e2d8a88fa047a44936d0ff8f34a040` |
| `soul-v1/soul-v1-k72.bin` | MadLions V1 boards, 72 keys | 2.19 | 123414 | 663036 | 64620 | `b9cd993dd52c630285a56ce6af9baf2e8ea019b189ea54070c79874be74a112a` |
| `soul-v1/soul-v1-k73.bin` | MadLions V1 boards, 73 keys | 2.19 | 123514 | 662936 | 64052 | `b298ef39513b214a86f66c14695b399f9a85c4c4600dc8e35a170de79a888ccd` |
| `soul-v1/soul-v1-k74.bin` | MadLions V1 boards, 74 keys | 2.19 | 123298 | 663152 | 63572 | `9f37bc6a0ffab481efaad28fe13bf6650bf02e572e9fda738b64c518d170f2f8` |
| `soul-v1/soul-v1-k75.bin` | MadLions V1 boards, 75 keys | 2.19 | 123498 | 662952 | 63028 | `80c62c14160ff7f5de94de3605f2ed7bbbbece6530a62d9a23126c66cffc4f69` |
| `soul-at32/Soul-AT32-v1.22.0.bin` | Any AT32F405, chip's recovery mode | 1.22.0 | 85244 | 2820 | 24884 | `6139c65c5e7f44f375902750f33202f65fd43e91a466b18ae3d5a3bdbea6edec` |
| `soul-at32/Soul-AT32-setup-v1.22.0.bin` | Any AT32F405, recovery mode, with the key finder | 1.22.0 | 82984 | 5080 | 24924 | `631f1ed24f8cf75e87a049e230f69604054c7f7454043d97c26453b6f3c93bfc` |
| `soul-at32/Soul-AT32-ML2-v1.22.0.bin` | MadLions V2 updater | 1.22.0 | 128712 | 312 | 2536 | `eb037a5ddc13693c106de30b5284835267236001bad6d88d8f08449a3524214c` |
| `soul-at32/Soul-AT32-ML2-setup-v1.22.0.bin` | MadLions V2 updater, with the key finder | 1.22.0 | 126616 | 2408 | 2576 | `35144bcbd0872ea469a25ada59e96bdd0a3937677bc9045f965ef9700e199a5c` |
| `soul-at32/Soul-AT32-ML2-test-v1.22.0.bin` | MadLions V2 updater, start-up test | 1.22.0 | 120040 | 8984 | 4216 | `97c09baff4828f8a95914a8d12b3dad97a84c0ff87e522c176afbd457b8114a6` |
| `soul-at32/Soul-AT32-RY-v1.22.0.bin` | RongYuan updater | 1.22.0 | 136848 | 6512 | 3120 | `11b425b83afbbba36e97ea7c5210ed1b3b762f8c9843ff8f2d3fe1239cb4bbca` |
| `soul-at32/Soul-AT32-W669-v1.22.0.bin` | Witmod W669 updater | 1.22.0 | 119636 | 1200 | 7956 | `438760361dad4eb6513a289e14b0355192091a8d4c5a887f05dc3dde28c5a5db` |
| `soul-at32/Soul-AT32-W669-setup-v1.22.0.bin` | Witmod W669 updater, with the key finder | 1.22.0 | 118960 | 2672 | 7584 | `b04414ce1f71383e572784b9786fe1900314735207e35fce147e65e0707946d0` |
| `nuphy/Soul-NuPhy-Air75HE-v2.19.bin` | NuPhy Air75 HE | 2.19 | 112704 | 110120 | 33424 | `9e668e75b8567b67bd1bb499771e02ecd788f557e209ebf47790e393aaaee046` |
| `keychron/Soul-Keychron-K10-HE-ANSI-v2.19.bin` | Keychron K10 HE ANSI | 2.19 | 94768 | 36304 | 4060 | `f701b9897b3704ae2c350841eed0715c63548bfa1dbad180de7b86d629e2601b` |
| `keychron/Soul-Keychron-K10-HE-ISO-v2.19.bin` | Keychron K10 HE ISO | 2.19 | 94824 | 36248 | 3668 | `bceaff56a8c67f86ecc9423abce05a02d066471122b10bc89858c9ea3173da9f` |
| `keychron/Soul-Keychron-K2-HE-ANSI-v2.19.bin` | Keychron K2 HE ANSI | 2.19 | 95976 | 35096 | 10620 | `c40fd59ad788064cdaa14204c3ac57b9b51a62efeaddcd0ef16cfce57387da1f` |
| `keychron/Soul-Keychron-K2-HE-ISO-v2.19.bin` | Keychron K2 HE ISO | 2.19 | 96036 | 35036 | 10220 | `edba8c90f0b950cc5f47ca26db138e8b054d3a1f025fa9cfab06dbb8ab6de324` |
| `keychron/Soul-Keychron-K2-HE-JIS-v2.19.bin` | Keychron K2 HE JIS | 2.19 | 96028 | 35044 | 9484 | `b863410fc1b92e7334cf772dd4a00c09cb86060ac16352e2e0b49e11ed39a6cf` |
| `keychron/Soul-Keychron-K4-HE-ANSI-v2.19.bin` | Keychron K4 HE ANSI | 2.19 | 94672 | 36400 | 5540 | `c3d287a53ac7f6ab36f25cb9dc1f295a3852b9941a8756cb9d70283442ca2388` |
| `keychron/Soul-Keychron-K4-HE-ISO-v2.19.bin` | Keychron K4 HE ISO | 2.19 | 94696 | 36376 | 5140 | `f06439f93b29847572cac8b29376c0a868d1a76d95355b71ac07449a093bcc8f` |
| `keychron/Soul-Keychron-K4-HE-JIS-v2.19.bin` | Keychron K4 HE JIS | 2.19 | 94728 | 36344 | 4428 | `d89d405a992d3a5280f9db6b966f95d93f3ede8254d637efc8a4db22620f828e` |
| `keychron/Soul-Keychron-K6-HE-ANSI-v2.19.bin` | Keychron K6 HE ANSI | 2.19 | 95952 | 35120 | 16460 | `d78d6dc90774ac6d6247ff37a150a685ded44e2064d3de825922082a07f2dd4c` |
| `keychron/Soul-Keychron-K8-HE-ANSI-v2.19.bin` | Keychron K8 HE ANSI | 2.19 | 96028 | 35044 | 9484 | `d8779098ad1ea3fef253fc41395b99f365ee507afa874b45f78518f077efa04a` |
| `keychron/Soul-Keychron-K8-HE-ISO-v2.19.bin` | Keychron K8 HE ISO | 2.19 | 96032 | 35040 | 9124 | `0d57ab01bdd8074cf5c94a395365b89c63e7878a30d95426cffb146d46062398` |
| `keychron/Soul-Keychron-K8-HE-JIS-v2.19.bin` | Keychron K8 HE JIS | 2.19 | 96104 | 34968 | 7980 | `383f529ca83967b55669228c4207db19ee56edbe15a4ef8584ceeb40059595d6` |
| `keychron/Soul-Keychron-Q0-HE-v2.19.bin` | Keychron Q0 HE | 2.19 | 88272 | 42800 | 31452 | `f307d140821d84a749b4d38cdbc08d532567ae57324de8e6dff29950200c22f0` |
| `keychron/Soul-Keychron-Q12-HE-ANSI-v2.19.bin` | Keychron Q12 HE ANSI | 2.19 | 94864 | 36208 | 4428 | `dd245e2f5ebc0e6b60e86a4b68f7fa085f047fdb27b8106723be17acf8febef6` |
| `keychron/Soul-Keychron-Q12-HE-ISO-v2.19.bin` | Keychron Q12 HE ISO | 2.19 | 94868 | 36204 | 4076 | `5c0617a00b972271a25b28e9d117dc0b23f1c9053acb25cee2a177384ef74d37` |
| `keychron/Soul-Keychron-Q1-HE-ANSI-v2.19.bin` | Keychron Q1 HE ANSI | 2.19 | 96080 | 34992 | 11356 | `57e36f4ac7316b5eca1765ff7f2d890f9688f01fa045b0f4cafdceb67a454897` |
| `keychron/Soul-Keychron-Q1-HE-ISO-v2.19.bin` | Keychron Q1 HE ISO | 2.19 | 96188 | 34884 | 10972 | `85d6f9b4d895b72d2b71ea7b962911739d7da9f0cf8241b257caf42de671e2f3` |
| `keychron/Soul-Keychron-Q1-HE-JIS-v2.19.bin` | Keychron Q1 HE JIS | 2.19 | 96184 | 34888 | 9860 | `f41bab3911f9229b1de59449bb7bec3467178e99800378c572e02484c00f23b0` |
| `keychron/Soul-Keychron-Q2-HE-ANSI-v2.19.bin` | Keychron Q2 HE ANSI | 2.19 | 96044 | 35028 | 16828 | `295cc8ba52f4be4b4ad74c07edb99129daefbdae028b1791340c3dfe14e43077` |
| `keychron/Soul-Keychron-Q3-HE-ANSI-v2.19.bin` | Keychron Q3 HE ANSI | 2.19 | 96148 | 34924 | 9124 | `5da87d3aacc749e1efb4e8f973942e421061d8fb8f6f11c7969b1fb343fdd92f` |
| `keychron/Soul-Keychron-Q3-HE-ISO-v2.19.bin` | Keychron Q3 HE ISO | 2.19 | 96200 | 34872 | 8708 | `8d0f322dab6d51ec48773eaee901cdf7a7363044f4145be08ad142383d34a713` |
| `keychron/Soul-Keychron-Q3-HE-JIS-v2.19.bin` | Keychron Q3 HE JIS | 2.19 | 96240 | 34832 | 7620 | `5ab8fd6b3a80a961541a482c1069c5161aa94678660cc5b1b049c02d225597e1` |
| `keychron/Soul-Keychron-Q4-HE-ANSI-v2.19.bin` | Keychron Q4 HE ANSI | 2.19 | 95744 | 35328 | 19108 | `ab54f64148156a0d0e0f1fda97a3837ad99bdc1715fad9b285e85ec2241dab68` |
| `keychron/Soul-Keychron-Q5-HE-ANSI-v2.19.bin` | Keychron Q5 HE ANSI | 2.19 | 94860 | 36212 | 4796 | `32c3344f3e9cf8f87b2bebbeb7b53c8e944a79ab2fe0bc84885db6f4f3272c10` |
| `keychron/Soul-Keychron-Q5-HE-ISO-v2.19.bin` | Keychron Q5 HE ISO | 2.19 | 94868 | 36204 | 4428 | `06c792a9b935face03d291aae9ab3842c5dcd9add4fedd6f6df2ff5fc09a40e3` |
| `keychron/Soul-Keychron-Q5-HE-JIS-v2.19.bin` | Keychron Q5 HE JIS | 2.19 | 94876 | 36196 | 3348 | `1f641433e4c6de6efd8db7dd953c01ad137d63d4edf43287a371fb177b5b725a` |
| `keychron/Soul-Keychron-Q6-HE-ANSI-v2.19.bin` | Keychron Q6 HE ANSI | 2.19 | 95044 | 36028 | 4100 | `0174d7b01ef209d21d7fdf680c17ba050e7260ee35c7785c568d96f9393b39d1` |
| `keychron/Soul-Keychron-Q6-HE-ISO-v2.19.bin` | Keychron Q6 HE ISO | 2.19 | 95040 | 36032 | 3764 | `3b172053b0ca94eeafe076fb4af0db3b4ffe6e368f5663de0728a466f0e1ac09` |
| `keychron/Soul-Keychron-Q6-HE-JIS-v2.19.bin` | Keychron Q6 HE JIS | 2.19 | 94616 | 36456 | 3580 | `66875b4e35b910dc574583f54d5d0cd29b4952045212234b71e4c4fcc8ddf466` |
| `keychron/Soul-Keychron-L1-HE-ANSI-v2.19.bin` | Lemokey L1 HE ANSI | 2.19 | 95916 | 35156 | 9860 | `4167c5a4fe0df857c0fac3dabb94ac3bc7162ed0b8b721afdb3540dcc66b4982` |
| `keychron/Soul-Keychron-P1-HE-ANSI-v2.19.bin` | Lemokey P1 HE ANSI | 2.19 | 95948 | 35124 | 11356 | `f14f0a60531302e32c3514d5d14d645ef70be3e43e016c27ad9a9ab9d34f922e` |
| `keychron/Soul-Keychron-P1-HE-ISO-v2.19.bin` | Lemokey P1 HE ISO | 2.19 | 96028 | 35044 | 10972 | `6bfc86082e9726dcc6d6c40c16ebdab340bc7dcdd9d00740e0fd08d2aa00e6cc` |
| `keychron/Soul-Keychron-P1-HE-JIS-v2.19.bin` | Lemokey P1 HE JIS | 2.19 | 96028 | 35044 | 9860 | `6bafc8fea3918723f8c0d30625fb7b9e29d44ab99ca5cb3a1132f215278e3ff0` |
| `keychron/Soul-Keychron-P2-HE-ANSI-v2.19.bin` | Lemokey P2 HE ANSI | 2.19 | 95812 | 35260 | 17340 | `6d295e955da859333dda7bcf08f28b187b8e38d8200ae215d2525718420aa065` |
| `keychron/Soul-Keychron-P3-HE-ANSI-v2.19.bin` | Lemokey P3 HE ANSI | 2.19 | 95888 | 35184 | 9484 | `fdd748ea7975c227441667deadd4acfa898486b4b4ba09c60cbdb0a2cadac885` |
| `wooting/Soul-Wooting-80HE-v2.19.bin` | Wooting 80HE | 2.19 | 92160 | 399572 | 132856 | `fbe6001ede0dd26a6dc9e0057400c0c5314ebf9803d697fd24b6c652f13cc675` |
| `wooting/Soul-Wooting-60HEplus-v2.19.bin` | Wooting 60HE+ | 2.19 | 89856 | 143860 | 11984 | `6c357b8fbac09e250c4d630640bb0e0b1f6ef68da7bdc03d27a4bb9adf7ede3b` |
| `ch32v/Soul-CH32V-v1.22.0.bin` | WCH CH32V30x, 64 KB RAM | 1.22.0 | 149372 | 6276 | 3988 | `5088d9868fc76152697cfba2c4fa83494acdde7a75ff14cf3aa7eb70a7551d7a` |
| `ch32v/Soul-CH32V-96K-v1.22.0.bin` | WCH CH32V30x, 96 KB RAM | 1.22.0 | 137764 | 9692 | 19204 | `fdfcd8c3ecf812fc11d98ec8e4d1c5cb718659d99d30b3c6b8cee8401067ad77` |
| `hpm/Soul-HPM-v1.22.0.bin` | HPMicro HPM5300, chip's own loader | 1.22.0 | 175104 | 824936 | 9224 | `5c07607818738204d376733d73d5117dcf9c0febdbc23fb98d3dc80986ca3ca4` |
| `hpm/Soul-HPM-SparkLink-v1.22.0.bin` | HPMicro HPM5300, SparkLink loader | 1.22.0 | 163976 | 94776 | 9224 | `81d03446a37f5b8b9cb3563b95507c64f989f3c8f407ec8e39eb5f991338d6d4` |
| `m480/Soul-M480-v1.22.0.bin` | Nuvoton M480 | 1.22.0 | 111268 | 101724 | 45632 | `7b6d77cf4fc480bff455ca58e2607d4f60407ea1d7f30127920597f14cb69f0e` |
| `nations/Soul-N32H-v1.22.0.bin` | Nations N32H48x | 1.22.0 | 116736 | 14336 | 61536 | `4a0efd52167b84fb3f0da94aa877178dbbbc6877b730f6ee4677de946cf53f2b` |
| `any/at32f405.bin` | Artery AT32F402 / AT32F405, any start address | 1.22.0 | 137572 | depends on the keyboard | 2408 | `12befbb1a479adb666c7bfc926cad214213f1fd8db2fbb906bbb97ce41236831` |
| `any/stm32f405.bin` | STM32F405 / F407, Geehy APM32F405 / F407, any start address | 1.22.0 | 115596 | depends on the keyboard | 43664 | `d25f0b8bf15bb4f528bdcf22503e7ec0df7fe199ca847bc9a4b5c642b96ccd73` |
| `any/stm32f401.bin` | STM32F401 / F411, any start address | 1.22.0 | 115244 | depends on the keyboard | 10960 | `e4ef0aae82aa03d83578b6ed88a58a3a8d4c59a08efe441d62dfa50ea8aeaa5a` |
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
| `any/soul-hpm.bin` | hpm5300, starts at 0x80003000 | 1.22.0 | 175104 | 824936 | 9224 | `5c07607818738204d376733d73d5117dcf9c0febdbc23fb98d3dc80986ca3ca4` |
| `any/soul-hpm-sparklink.bin` | hpm5300, starts at 0x80021000 | 1.22.0 | 163976 | 94776 | 9224 | `81d03446a37f5b8b9cb3563b95507c64f989f3c8f407ec8e39eb5f991338d6d4` |
| `any/soul-n32h.bin` | n32h48x, starts at 0x08008000 | 1.22.0 | 116736 | 14336 | 61536 | `4a0efd52167b84fb3f0da94aa877178dbbbc6877b730f6ee4677de946cf53f2b` |
| `any/soul-m480.bin` | m480, starts at 0x00000000 | 1.22.0 | 111268 | 101724 | 45632 | `7b6d77cf4fc480bff455ca58e2607d4f60407ea1d7f30127920597f14cb69f0e` |
| `any/soul-ch58x.bin` | ch584, starts at 0x00005000 | 1.22.0 | 135060 | 188524 | 4192 | `48efaedd6b1bd79c9b01a4f54764634a04bd7bf0d693eacf84026caffb5ee06a` |
| `any/soul-ch58x-hs.bin` | ch585, starts at 0x00005000 | 1.22.0 | 136884 | 186700 | 3080 | `30ca7709bc33bda37915a02a0f9cabc65f0f78460f97a30ad02748b13742884c` |
