# Keyboard firmware flasher (Soul HE)

Soul HE is a Windows program for Hall effect keyboards. It says whether the Soul firmware can go on
yours, tells you how to go back, installs it, and then sets your keys: Rapid Trigger, actuation, SOCD, lights.

## Download

**New here? Read the [step-by-step guide with pictures](guide/Soul-HE-guide.md)** (also as a [PDF](guide/Soul-HE-guide.pdf)).

The program is on the [Releases](https://github.com/2kdjunior/Keyboard-firmware-flash/releases/latest) page. Today that is `Soul-HE-4.1.0.exe`.
It is one file: double-click it, nothing is installed. It is too big (110 MB) to keep in
the repository itself, because GitHub only takes files up to 100 MB there.

The `.exe` is not code-signed yet, so Windows SmartScreen shows "Windows protected your PC"
the first time: **More info -> Run anyway**.

## What it works on

Any Hall effect keyboard can be plugged in: Soul HE says what is possible and picks the best way.
The list has **704 models from 182 brands** ([`source/docs/COVERAGE.md`](source/docs/COVERAGE.md)).

| Way | What happens | Case | Models |
|---|---|---|---|
| Known | Soul HE speaks this maker's updater and installs by itself | shut | 359 |
| Learn | you run the maker's own updater once, Soul HE watches, learns it, and proves the way back first | shut | 193 can be tried |
| Open once | the chip's own loader, or a small USB probe; the whole chip is saved first (WCH chips can't be read: you bring the maker's file) | opened once | 69 |
| Settings only | the maker's firmware stays, Soul HE changes its settings | shut | 31 |
| Can't | locked or scrambled updates, or no Soul for the chip | | 52 |

Soul has run on **three real keyboards**: MadLions MAD68 HE Limited, MadLions MAD Light 60 HE and
Attack Shark X68 HE (case opened once). All others were tested with pretend keyboards and emulators,
and the program marks them **Not tried on a real one yet**.

| Known way, case shut | Way back to stock |
|---|---|
| MadLions MAD68 HE Limited, MAD68 HE / RGB / Ultra, MAD60 HE family | MadLions' file, from their server, kept first |
| MadLions MAD Light 60 HE, V2 boards and the other Artery MadLions boards | MadLions' file, from their server, kept first |
| ATK68 V2 Pro | the maker's file, kept by Soul HE |
| RongYuan boards: most Attack Shark, MonsGeek, Akko, Ajazz, Epomaker and about 100 more labels | the maker's file, from their server or from you, kept first. No file: **no way back**, and Soul HE asks twice |
| Keychron Q0-Q6, Q12, K2-K10 HE; Lemokey L1, P1-P3 HE | the whole chip is saved first |
| Wooting 80HE, 60HE+ | nothing is saved; Wootility puts it back |
| NuPhy Air75 HE | nothing is saved; NuPhy's updater puts it back |
| Sonix boards: AULA F75 HE and MINI 60 HE, Epomaker HE80, Fantech ATOM HE68, ... | the maker's file, kept by Soul HE |
| Witmod W669 boards: AULA WIN 60 / 68 HE, Redragon K617 / K673 HE, ... | the maker's file, kept by Soul HE |
| Luminkey Magger60 HE | the whole chip is saved first |
| MCHOSE Ace 68 Turbo 8K | the whole chip is saved first; not the 16K version, which has another chip |
| Everglide AE64 Pro, SU75 Pro (V1) | the maker's file, kept by Soul HE |

What is kept and how to go back, for every kind of keyboard: [Can I go back?](guide/Soul-HE-guide.md#can-i-go-back)

What 4.1.0 changed: [`source/docs/CHANGES-4.1.md`](source/docs/CHANGES-4.1.md), and the release notes [`upload/Soul-HE-4.1.0.md`](upload/Soul-HE-4.1.0.md). What 4.0.0 changed: [`source/docs/CHANGES-4.0.md`](source/docs/CHANGES-4.0.md). How learning works and which chips Soul runs on: [`source/docs/CHANGES-3.0.md`](source/docs/CHANGES-3.0.md),
[`source/docs/ANY-CHIP.md`](source/docs/ANY-CHIP.md). Getting a stock file by hand:
[`source/docs/GET-STOCK-FIRMWARE.md`](source/docs/GET-STOCK-FIRMWARE.md).

## What's in this repository

- `source/`: the whole source code. [`source/README.md`](source/README.md) says how to build and check it.
  - `source/app`: the program's pages (`addkb` the wizard, `learn` the updates learned from a
    recording, `ui` the look, `firmware` the built files it carries)
  - `source/desktop`: the Windows program (Electron)
  - `source/fw`: the Soul firmware, a libhmk fork (GPL-3.0-or-later); `source/core`: its press logic, with tests
  - `source/tools`: helpers, `test_all.py` (every check), the guide's pictures and PDF
  - `source/docs`: one page per chip, brand and version
- `guide/`: the guide with pictures, the same as a PDF, and short Discord posts.
- `firmware/`: the Soul 68 HE file on its own, for the MadLions web updater, with its `.sha256`.
- `upload/`: each program version in parts under 100 MB, its sha256 and its release notes. On every
  push to main, `.github/workflows/release.yml` joins the parts, checks the sha256 and, once
  the quick checks passed on that commit, publishes the `.exe` on the Releases page. You never need the parts yourself.

MadLions' and other makers' stock firmware is not in here. The program keeps what your keyboard needs on
your PC (`Documents\Soul HE\stock-backup`).

## Releases

| Version | sha256 of the .exe |
|---|---|
| 4.1.0 | `57d241ca16c2e9cc8cb2563dff9e959bce95f779d99ef73b48ed7f45473fba96` |
| 4.0.0 | `d7bcf3dba0d1a76b91d5c3c4cd40ffb55f4e74b94885b36f01f8b65bf69963b7` |
| 3.3.0 | `0525a8b57705463fdc31c120de724818db1e11226d689b776adf483067875878` |
| 3.1.1 | `c45a7429ae83cacd39eac8cb1f375d855085cd34b27ea32b9f16fff8d259a486` |
| 3.1.0 | `15f490837ecafee3e5d2b97fc2891d6fab8b5328541d4050f05028089b9289e1` |
| 3.0.0 | `bb79f7b734cdc13e1f72bfac783d94b6353f7423668be16a6bf8b1ca68627fd8` |
| 2.28.0 | `ef07080cf401cc54f539eb356f414f540eebbe5ac6c17639b738d128a3991b2f` |
| 2.27.0 | `51c976275822fcb45be031b4a56e603926f6ad09bbd6349af7e538797664872e` |
| 2.26.0 | `0cd284d91a07e1e87dae5033781dca5428d8ac5ff5a1e7e997c93dbd4ac15268` |
| 2.25.1 | `17ce2d4c52adc84dd54331d4e2f1a9ced0a0424241d027237f1fc286cf1ba1e0` |
| 2.25.0 (doesn't find keyboards) | `dfb89b6961e815652d81868ca9e6e427ee22f54fe11d56a45f8e0590fe9257c7` |
| 2.24.0 (doesn't find keyboards) | `c6c51ead69034cc9186030291ba2bb6a9d51db8c18660a3674b6061c0feeab46` |
| 2.22.0 | `eeaf6cb71213fb18e1a16cfa4fa161808c226e202853f2dbb2eade3f1947fa24` |
| 2.21.0 | `e5955f125521ef6686a89d277b7f36b1afb61f8775318ced4363b9c981ff47a3` |
| 2.20.0 | `c7a8fbf21673b107ffe8ae40ec79bff9ff0c716cd68b790fb66edf2898c0a313` |
| 2.19.0 | `48a5d25d1c47178645886b24c910f8801692590a2ca18700dc8a17e64c3dcc59` |
| 2.18.1 | `f8126f85f012d4845fec693bbba0b4b13f16ff0bac2ba0ee080d801e1c6feaa7` |
| 2.18.0 | `98194ae9a8c76b993413c5c81b4b62f1d61535521464492de17b542c19f026d6` |
| 2.17.7 | `063d3092575ca3d67036381a460e946c4bfee62ad928e8f3d2c210a6de41eec7` |
| 2.17.6 | `8ebb8aa6b0b8d032bdbd15f2b845db8b6cccd15268879303a8aab3e880f3709c` |
| 2.17.5 | `7dd84ce86c41cf9205c5d6957a91944b2c0c0f27aea1e9f6a803745c9d5d481e` |
| 2.17.4 | `c01be4fc3756bf26ea6e361686ef66917359049e0e2f90ab3fb83eebe632438d` |
| 2.17.3 | `45ed1288f957f57bdbeeb624aaeba016c67e4c997ff670dfcd92bee6b26b3e14` |
| 2.17.2 | `42a9b5d1f3668a87c5d445155e2d99efae142326a64bcb02472c24ef96591774` |
| 2.17.1 | `43b9bb98e3e3121c576a126652462c663402f9e0f6bb2a152bcfa03093d3295c` |
| 2.17.0 | `5dc13c604662afbbaac315036ac45959e82c7486f00e2c18040ef253c7995652` |
| 2.15.12 | `d7797f285bfb3c7df1f1f7c0e68d810f0472add0213247c9635fef18cf914442` |
| 2.15.11 | `87af30efabd8646ecb8f838dbf864fe52e56756e1daa9a74339c2fec8f85a3da` |
| 2.15.10 | `955ef701d08ae3b739ab7fe4300665c50b7ddfa458a7facd18c0ee17275e8b4f` |
| 2.15.9 | `014941e5ba2074ccc419a89d392ebedf44398f2aa8236c40fef03b4b802ac3ba` |
| 2.15.8 | `bda855eafceceb746a9250d1a46dee0a3a31334f11e9188e2ed268b4a3ae452a` |
| 2.15.7 | `293d27fc7048cd3f00966983b0cfc65afbd6b1a1955f0973fdb8a8fbc3b193e7` |
| 2.15.6 | `ca73e74c79798c9abc5d47a196a3a59ab70037c84dd2c8d488e3be9722bc5040` |
| 2.15.5 | `c782f30e66ece0544bf2d03357e79b887571505a8d47242075515c6b7ed834e7` |
| 2.15.4 | `0d2a9c5e2bd2185bdac0b33727ad4367dca5e28478bbf54d090d9ff9e9d7bcb4` |
| 2.15.3 | `0fae7c86bf2f701dd23b4b18502b7d12edb1d7a63e9dd1888301e02e1a4110ad` |
| 2.15.2 | `69030f305f84deb0e20a35cbf5795c23665f0aa5a047638d053275650f4fa7d3` |
| 2.15.1 | `1e2b7ef034ed05f6a1914dd2ffae0c1c96d2ac861866bc560f8cd522cebf9be1` |
| 2.15.0 | `b7f8ea7683ff30358ca7b5f09d5c6961f6bd0b4626ebc6d1c8dc110f3c01dc9c` |
| 2.14.0 | `9ef56e647378114d5f13d31ace42353f8bc5aca4a2120be540630fe4f8c8d8a5` |
| 2.13.1 | `d25eabafe76dc3ea56365512e62372be1548ffa93a089c4ee7357ef1f4847af0` |
| 2.13.0 | `899d8c6c351c9901737dff19523f92fc4bc29c218810ac1ae73106db2396e27e` |
| 2.12.0 | `bb7ea489dab7a6901fee70de0746c3a57123db1c19b8c67d46c9ed93e30dbaa4` |
| 2.11.0 | `c712a0db1ff25e375ee2854a14bbeebdc0ed64029ae488d5c6f4e09ac5357f03` |
| 2.10.0 | `213a11684b0e97058d1366f231b48c726f68625913395898de7212160619e03c` |
| 2.9.0 | `9810272f73600deeadc61a43208256801359d8dea331feaa349b575bfe8a87c1` |
| 2.8.1 | `dc64d674a53657e273a765595fd1333a15b5602f560917d3501c40f27fb067ea` |
| 2.8.0 | `3ece82d63b610097fd77105b462d8e38f1ff93e0f9a52e5b8ec60878e7af4682` |
| 2.7.0 | `7f4fce3654d3ddbbe601aa13cf11d0a3aa352e7801edf19bd28a6d4fc15ed2ea` |
| 2.6.0 | `2310b7f0f2dea55324924e709678e3be6c1b2668732762678249fd6df3f74bb5` |
| 2.5.0 | `b901589dc184ad2e91949cda08db959328c04f18cc3d7578c225bf951874e383` |

## Not checked

Apart from the three keyboards above, nothing was run on a real keyboard. The checks run on Linux,
with pretend USB devices and emulators of the keyboards' chips. More in
[`source/docs/NOT-TESTED.md`](source/docs/NOT-TESTED.md).
