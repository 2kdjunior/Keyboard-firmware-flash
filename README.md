# Keyboard firmware flasher (Soul HE)

Soul HE is a Windows program that checks which keyboard is plugged in, says whether the
Soul firmware can go on it, and installs it (or puts the stock firmware back) by itself.

## Download

**New here? Read the [step-by-step guide with pictures](guide/Soul-HE-guide.md)** (also as a [PDF](guide/Soul-HE-guide.pdf)).

The program is on the [Releases](../../releases) page: `Soul-HE-<version>.exe`.
It is one file: double-click it, nothing is installed. It is too big (110 MB) to keep in
the repository itself, because GitHub only takes files up to 100 MB there.

The `.exe` is not code-signed yet, so Windows SmartScreen shows "Windows protected your PC"
the first time: **More info -> Run anyway**.

## What it works on

| Keyboard | USB ID | Status |
|---|---|---|
| MADLIONS MAD68 HE Limited | 373B:105C | Soul 68 HE firmware included (2.10 from 2.17.0: live learning from Fn keys, 8000 Hz opt-in, per-key noise gate; 2.09: hold guard; 2.08: neighbour guard, new learner) |
| Other MadLions V1 boards (MAD68 HE / RGB / Ultra, MAD60 HE family) | 373B:1053-105D, 1202 | Auto-build (2.6.0): Soul is set up from the keyboard's own stock firmware (Soul V1 2.10 from 2.17.0) |
| ATK68 V2 Pro (ATK / VXE, MadLions controller) | 373B:1048 | Auto-build (2.9.0); update-mode ID read from its own stock file |
| MadLions V2 and 33 more Artery MadLions boards (MAD68 R, MAD60/68 Pro, Light, MAG68, Z60/Z68, MAD63 HE, MAD60 HE RGB ISO, ...) | 373B:1120-1125, 11C2, 10A7, ... | Soul AT32 with **no case opening** (2.11.0, more boards in 2.14.0): through MadLions' own updater after the stock firmware is saved and checked; the key finder learns the wiring. Not yet tried on a real keyboard |
| RongYuan boards (most Attack Shark HE, MonsGeek, Akko, Ajazz, Epomaker, ...) | 3151:* | **No case opening** for the models whose stock firmware RongYuan's server has, or (2.14.0) any Artery model when you have the maker's update file (2.15.0: the program can also ask RongYuan's server for models not on its list (2.15.1), search your PC, the maker's updater or a USB recording for it; RongYuan boards pick their own USB port, 8000 Hz on the high-speed one; 2.15.2: with no stock copy anywhere, a one-way install if you accept losing the stock firmware; 2.17.0: Soul AT32 1.11.0 with all of firmware 2.10, live learning from Fn keys included); the rest through the chip's own recovery mode (open the case once). Boards on other chips are refused by model number. Not yet tried on a real keyboard |
| Wooting 80HE | 31E3:1400 | **No case opening, beta** (2.14.0): through Wooting's own bootloader; way back = Wootility. Not yet tried on a real keyboard |
| NuPhy Air75 HE | 19F5:6120 | **No case opening, beta** (2.14.0): through NuPhy's own update mode; way back = NuPhy's updater. Not yet tried on a real keyboard |
| Keychron Q0-Q6, Q12, K2-K10 HE; Lemokey L1, P1-P3 HE | 3434:*, 362D:* | **No case opening, beta** (2.14.0): through the chip's own update mode, whole chip saved first. Not yet tried on a real keyboard |
| Other Artery AT32F405 boards | 39AB:*, ... | Soul AT32 through the chip's own recovery mode (open the case once); the key finder (2.14.0: also shift-register and one-hot boards; 2.17.0: Soul AT32 1.11.0 with the 2.10 fixes, no live learning on this build). Not yet tried on a real keyboard |
| ATK RS7 RGB, MelGeek, Bytech (AULA HERO, RK68 HE), SteelSeries, ... | various | Recognised: the program says what each one needs or why it can't (about 160 entries) |

Getting a keyboard's stock firmware when the maker doesn't post it (2.15.0): [`source/docs/GET-STOCK-FIRMWARE.md`](source/docs/GET-STOCK-FIRMWARE.md).

Details and sources: [`source/docs/OTHER-BRANDS.md`](source/docs/OTHER-BRANDS.md), for Soul AT32 [`source/docs/AT32-KEY-FINDER.md`](source/docs/AT32-KEY-FINDER.md), and for the no-case-opening route [`source/docs/CASE-FREE.md`](source/docs/CASE-FREE.md).

## What's in this repository

- `source/`: the whole source code, with its history: the Soul firmware (`source/fw`, a
  libhmk fork, GPL-3), the shared key logic and its tests (`source/core`), the program's
  pages (`source/app`) and the Windows program (`source/desktop`). `source/README.md`
  explains how to build and check each part. MadLions' own stock firmware files are not in
  here; the program saves those on your PC (`Documents\Soul HE`).

- `firmware/Soul68HE-v2.14.bin`: the Soul 68 HE firmware file on its own, for the MadLions
  web updater (`.sha256` next to it). Older versions are kept next to it.
- `upload/`: each program version in parts under 100 MB (`.part1`, `.part2`), its sha256 and
  its release notes. On every push, `.github/workflows/release.yml` joins the parts, checks
  the sha256 and publishes the whole `.exe` on the Releases page. You never need the parts
  yourself; if you ever do, `copy /b Soul-HE-2.28.0.exe.part1 + Soul-HE-2.28.0.exe.part2 Soul-HE-2.28.0.exe`
  on Windows joins them.

## Releases

| Version | sha256 of the .exe |
|---|---|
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

Never run on Windows or on a real keyboard yet. Checked in a Linux container with pretend
USB devices and an emulator of the keyboard's chip.
