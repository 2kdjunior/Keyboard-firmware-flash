# MadLions (and ATK/VXE on the same controllers): every Hall-effect model, round 2

Research agent, 2026-12-16. Public sources only. Nothing was run on a keyboard, nobody was contacted, no downloaded
binary was executed. The two MadLions web-driver bundles below were **statically** deobfuscated with a Python
script that only decodes the string table. No JS was run. `[guess]` marks an inference. The vendor hosts
(`hub.f.gg`, `hub.fgg.com.cn`, `v2-hub.fgg.com.cn`, `api-hub-cloud.atk.pro`, `cdn.atk.pro`, `cdn.vgn.cn`) are
blocked for curl from this machine, so **no stock image was read byte by byte in this round**. Image facts come
from the projects that did read them (HallJoy, Leiifa60-HE, unmad), with their links.

## 1. Short answer

1. **Most "unknown" MadLions boards turn out to be Artery AT32, on the same updater as MAD60/68 HE V2.** A
   May-2026 copy of MadLions' own web driver is in a public GitHub repo
   ([Ahaha0214/mad68-backup](https://github.com/Ahaha0214/mad68-backup), commit `aa724a1c`, 2026-05-09). It has
   these parts:
   - A hard-coded list of **"Yateli" (雅特力 = Artery) update-mode PIDs**, export `Wl` in
     `site/assets/index-bMg6fBH7.js`, sha256 `46ca31a1…`.
   - The DuckBread upgrade class (`_DuckBreadUpgrade` in `site/assets/index-Phm5uQXX.js`, sha256 `b806a979…`).
     It uses `checkYateliMcu(bootDevice)` to choose:
     - `startUpgradeByPage`: app at **0x08010000**, **0x800 (2 KB) pages**. This is the AT32 path, the same one
       Soul-AT32-ML2 uses for V2.
     - `startUpgradeBySector`: app at **0x08020000**, **0x20000 sectors**. This is the APM32/STM32F4 path that
       Soul V1 uses.

   The Yateli list holds 40 update-mode PIDs (§3). Besides the V2 boards it covers the **MAD68 R (10A7), the MAD60
   Pro / MAD68 Pro, MAD Light 60/68 HE, MAG68, Z60/Z68, MAD63 HE, the DuckBread FIRE68 / NANO68 / NANO68 Pro
   revisions, and the MAD60 HE RGB ISO (1202)**. Every one of them uses the same 14-byte header file, the same
   `96 96 96 98` entry and the same page protocol as the V2 boards that Soul HE 2.11 already installs case-free.
   They are not "chip not checked" any more. They are **AT32 boards on the ML2 route [strong inference]**, pending
   only which AT32 part each uses (§5).
2. **Soul catalogue bug:** `0x1202` "MAD60 HE RGB (ISO)" (update 0x2195) is listed as V1/APM32 in
   `app/devices.mjs`. MadLions' own driver lists 0x2195 as Yateli, so it is AT32 with an app at 0x08010000.
3. **"Fire" class (the vendor's `_Fire` controller, called "Arbiter" by ATK/LibreLions) is WCH RISC-V.** It covers
   FIRE68 / Pro / Ultra / V2, NANO68 / Pro / Plus / Ultra on 1064-11A1, MAD68 R revisions 106E / 10A8, MAD68 Pro R,
   and ATK68 V2.
   - Two stock images were disassembled by HallJoy as RV32 with WCH "XW" instructions, load base 0x5000:
     - MAD68 Pro R 1109: "RV32/WCH", USB at 0x40023xxx (= CH32V30x USBHS).
     - Nano68 Pro 106D v1.08: Unicorn RISC-V replay.
   - This settles round 1's contradiction ("Nano68 Pro image is ARM Thumb" was wrong).
   - Soul is ARM-only, so this class needs a **new RISC-V (CH32V30x) port**.
4. **The newest 2026 boards are a third platform: FGG "V2 hub" (`v2-hub.fgg.com.cn`, API `api.i-game.tech`).**
   - Models: MAD 68 V2 Dual (28E9:3265), TITAN68 Turbo (28E9:31FD), and by the vendor's menu also the rest of the
     "MAD V2 / Light / TITAN series": MAD60 V2 (0.001 mm), MAD 75 HE, MAD63 GT, TITAN75 Turbo.
   - They use **GigaDevice's USB VID 28E9**, with an ARM Cortex-M app at **0x08008000** (SP 0x20017068, so 92 KB or
     more of RAM).
   - The updater is a Windows `.exe` built on Panchip's "PAN108xDfu". It carries the app **XOR-obfuscated
     ((0xAA+i)&0xFF), not signed** as far as anyone has seen.
   - MadLions calls the Titan's chip an "in-house dual 288 MHz processor". **The chip is not identified.** The
     PAN1080 has only 64 KB of SRAM, so it is probably not the main MCU [inference]. 288 MHz fits Artery
     AT32F435/437 [guess].
   - Verdict: research. Case-free install looks possible in principle, but needs the chip, the update protocol
     (B0-B7 command family) and probably a new port.
5. **"Kg / `_BitKeyboard`" class = BITYUAN** (FGG MIX 68 HE and ATK EDGE 63 HE PIDs 113B-113D). Round 1's verdict
   stands: impossible for now.
6. **ATK DuckBread (ATK68 V2 Pro 1048, RS7 1044):** whether they are APM32 or AT32 is still unknown, because ATK's
   own Yateli list was not seen. Their stock file settles it from the reset vector: 0x0801xxxx means AT32/ML2,
   0x0802xxxx means V1. Soul's ATK auto-build currently accepts V1 only.

## 2. Per-model table

"Update ID" is the update-mode VID:PID from the vendor registry. "Way in" is the software command that sends stock
firmware into update mode.

| Model (vendor name) | Normal ID | Update ID | Hub class | Chip, how we know | Updater / file | Signed / encrypted | Way in (software) | Stock image | Soul verdict (no case opening) |
|---|---|---|---|---|---|---|---|---|---|
| MAD60 HE (Lightless / RGB / Ultra / Limit) | 373B:1053 / 1054 / 1055 / 1056, 105D | 201F / 2020 / 2021 / 2022, 2028 | DuckBread (sector path) | **Geehy APM32F405**: unmad (SWD IDCODE 0x0009A413, ROM "Geehy"), zhek (pyOCD APM32F407 on 1054) | hub.f.gg DuckBread `startUpgradeBySector`, app 0x08020000, 128 KB sectors. File = 14-byte BE header (VID, PID, boot VID, boot PID, major, minor, len) + raw ARM + `0x55555555-sum` | No / no | `96 96 96 98` on usage FF60 → RAM flag 0x96969696 at 0x2001FFFC | Yes: firmwareFgg.json → cdn.vgn.cn `mad60/MAD60HE_*_V105.bin` (also API). No readback from stock | **Already supported** (V1 auto-build; 105D also has open firmware) |
| MAD68 HE (Lightless / RGB / Ultra / Limit ×2) | 1057 / 1058 / 1059 / 105A, 105C | 2023 / 2024 / 2025 / 2026, 2027 | DuckBread (sector) | APM32F405 (same family; Soul's own read of the 105C file) | same | No / no | same | Yes (`mad68/MAD68HE_*_V105.bin`) | **Already supported** (105C ships; others auto-build) |
| MAD Smart (macropad 5×6) | 107D / 107E | 2035 / 2036 | DuckBread (sector) | Not on the Yateli list, so sector path, APM32/STM32F4-class [inference] | same | No / no | same | API only (no entry in firmwareFgg.json) | Buildable now *if* a 30-key V1 build is added (not an HE keyboard priority) |
| MAD60 Light 10BA / MAD68 Light 10B9 | 10BA / 10B9 | 205E / 2062 | DuckBread (sector) | **Not** on the Yateli list, so sector path, APM32-class [inference] | same | No / no | same | API only | V1 auto-build should already fit [guess]; verify with the stock file |
| **MAD60 HE V2 / RGB / Ultra; MAD60 RGB V2** | 1120 / 1121 / 1122; 11C2 | 210B (JS), 210C, 210D (file header); 2179 | DuckBread (page path) | **AT32F405** (Leiifa: OTGHS 0x40040000, flash-size reg 0x1FFFF7E0, 96 KB SRAM, ROM DFU 0x1FFFA400) | `startUpgradeByPage`: app 0x08010000, 2 KB pages, same 14-byte header | No / no (Leiifa ran custom → stock → custom on a real 1122) | `96 96 96 98` (**wipes calibration and settings first**). `96 96 96 96` jumps to AT32 ROM DFU | Yes (`MAD60HEV2_旗舰版_V101.bin`) | **Already supported (case-free, Soul-AT32-ML2)** |
| **MAD68 HE V2 / RGB / Ultra** | 1123 / 1124 / 1125 | 210E / 210F / 2110 | DuckBread (page) | AT32F405 (Leiifa: same silicon markers in `MAD68HEV2_旗舰版_V103.bin`) | same | No / no | same | Yes (`MAD68HEV2_旗舰版_V103.bin`) | **Already supported (case-free)** |
| **MAD60 HE RGB (ISO)** | 1202 | 2195 | DuckBread (page) | **AT32 [strong inference]**: 2195 is on the vendor's Yateli list | page path, 0x08010000 | No / no | `96 96 96 98` | API (mark `Mad60`) | **Buildable now** via ML2. **Fix the catalogue**: Soul has it as V1 |
| **MAD68 R** (DuckBread revision, "M68 R") | 10A7 | 204E | DuckBread (page) | **AT32 [strong inference]**: 204E is Yateli. OpenMAD confirmed the DuckBread protocol on a real board | page path | No / no | `96 96 96 98` | Yes: `mad68/MAD68R_V105.bin` … `MAD68R_V0101_CS119BF9C0_20240921.bin`, mark `mad68r` | **Buildable now (ML2 route)** once the AT32 part is confirmed from the stock file (§5) |
| MAD68 R(LL) | not sure which PID [guess 10A7 or a Fire revision] | — | — | — | — | — | — | `MAD68R_LL_V101.bin` | Read the file header first |
| **MAD60 Pro** ×6 | 10AD, 1103, 1104, 1105, 110A, 10BC | 2053, 208E, 208F, 2090, 2101, 2063 | DuckBread (page) | AT32 [strong inference, Yateli list] | page path | No / no | same | API only (no public manifest entry) | **Buildable now (ML2)** after the file check; HE status of "Pro" not confirmed [guess HE] |
| **MAD68 Pro** (DuckBread) ×5 | 10D6, 10D7, 10AE, 10BD, 1108 | 2075, 2076, 2054, 2064, 2091 | DuckBread (page) | AT32 [Yateli list] | page path | No / no | same | API (mark `mad68pro`); firmwareFgg.json lists "MAD68 PRO" with no file | **Buildable now (ML2)** after the file check |
| MAD60 Light 10BB / MAD68 Light 10B8 | 10BB / 10B8 | 2060 / 2061 | DuckBread (page) | AT32 [Yateli list] | page | No / no | same | API | **Buildable now (ML2)** |
| **MAD LIGHT 60 HE / MAD LIGHT 68 HE** | 10F6 / 1144 | 2085 / 212D | DuckBread (page) | AT32 [Yateli list] | page | No / no | same | API (mark `mad60-light` for 10F6) | **Buildable now (ML2)**. Note: the vendor menu now puts "Light" on the V2 hub, so newer Light revisions may be 28E9; check the VID |
| MAG68 | 1139 | 2124 | DuckBread (page) | AT32 [Yateli list] | page | No / no | same | API | **Buildable now (ML2)** |
| Z60 Ultra ×3 / Z68 Ultra ×3 | 112A-112C / 1136-1138 | 2115-2117 / 2121-2123 | DuckBread (page) | AT32 [Yateli list] | page | No / no | same | API | **Buildable now (ML2)** |
| MAD63 HE | 110B | 2102 | DuckBread (page) | AT32 [Yateli list] | page | No / no | same | API | **Buildable now (ML2)** |
| FIRE68 / Pro / Ultra / Ultra Limit (**DuckBread revisions**) | 10A9 / 10AA / 10AB / 1077 | 2050 / 2051 / 2052 / 2031 | DuckBread (page) | AT32 [Yateli list] | page | No / no | same | API | **Buildable now (ML2)** |
| NANO68 / NANO68 Pro (**DuckBread revisions**) | 10A3, 10C5 / 10A4, 10A5 | 204A, 206A / 204B, 204C | DuckBread (page) | AT32 [Yateli list] | page | No / no | same | API (mark `nano68`) | **Buildable now (ML2)** |
| **FIRE68** (Fire class) | 1038, 1047, 104E, 1052; LL 1050 | 200F, 2017, 201A, 201E; 201C | Fire (`_Fire`) | WCH CH32V30x RISC-V [likely: same class and protocol as the two RV32 images below; fire68-configurator says the family shares one protocol] | FGG hub Fire upgrade (protocol not read in this round). Files: `fire68/Fire68_V109.bin` etc. | Raw image, no visible signature [unverified] | `SetFunc 0x06` payload `51 00 AA BB` = `enterBootMode` (from atk68v2-mod, ATK hub) [likely the same for MadLions Fire] | Yes: firmwareFgg.json lists 1.00-1.09 | **Needs a new chip port (RISC-V)** |
| FIRE68 Pro (Fire) | 103B; LL 1051 | 2014; 201D | Fire | as above | `Fire68Pro_上灯位_V109.bin`, `FIRE68PRO_LL_V109.bin` | same | same | Yes | **New RISC-V port** |
| FIRE68 Ultra / Ultra V2 / Ultra Limit (Fire) | 1061 / 10C1, 10EB / 10D5 | 202A / 2066, 207A / 2074 | Fire | as above | `Fire68Ultra_V113.bin`, `Fire68UltraLimited_V102.bin` | same | same | Yes | **New RISC-V port** |
| FIRE68 V2 / FIRE68 PRO V2 (Fire) | 10F2, 10F3 / 10F4, 10F5 | 2081, 2082 / 2083, 2084 | Fire | as above | mark `fire68-v2` | same | same | API | **New RISC-V port** |
| **NANO68** (Fire, "Arbiter" in LibreLions) | 1064 | 202B | Fire | WCH RISC-V [likely] | `nano68/Nano68_V108.bin` (LibreLions board runs 1.10) | same | `51 00 AA BB` [likely] | Yes | **New RISC-V port** |
| **NANO68 Pro** (Fire) | 106B, 106D, 10FF, 1100, 110C, 113A, 1143 | 202C, 202E, 208B, 208C, 2103, 2125, 212C | Fire | **WCH RISC-V, confirmed for 106D v1.08** (HallJoy: RV32 replay; 124,656-byte image; settings page at flash 0x08020100) | `Nano68Pro_{磁皇轴, 天王轴, 磁玉电竞Pro}_V108.bin` | Raw image [unverified signing] | same | Yes | **New RISC-V port** |
| NANO68 Plus / Ultra | 1101 / 11A1 | 208C / 2165 | Fire | RISC-V [likely] | `Nano68Plus_V100.bin` | same | same | Yes (Plus) | **New RISC-V port** |
| MAD68 R (Fire revisions) | 106E / 10A8 | 202F / 204F | Fire | RISC-V [likely] | mark `Mad68R` | same | same | API | **New RISC-V port**. Same name as the AT32 10A7: the user must check the PID |
| **MAD 68 Pro R** | 10D3, 10D4, 1102, 1109, 1131 | 2072, 2073, 208D, 2100, 211C | Fire | **WCH RISC-V, confirmed** (HallJoy: "RV32/WCH", load base 0x5000, USB regs 0x40023xxx, `+xwchc` disassembly) | `mad68-pro/MAD68ProR_{天王轴, 磁玉轴}_V101.bin` | Raw image, 124,656 B [signing unverified] | same | Yes | **New RISC-V port** |
| FGG MIX 68 HE | 1132-1134, 1153, 116C-116F, 1180, 1181 | 211E-2120, 2134, 2143-2146, 2159, 215A | Kg (`_BitKeyboard`, BITYUAN-like) | Unknown. Same class as ATK BITYUAN (480 MHz + helper chips) [inference] | mark `mix68` | ? | ? | API | **Impossible for now** |
| **MAD 68 V2 Dual** (MK655 hardware) | **28E9:3265** | not published | V2 hub (`v2-hub.fgg.com.cn`, API `api.i-game.tech`) | ARM Cortex-M (Thumb-2), app base **0x08008000**, reset 0x080081B5. Chip **unknown** [guess: GD32-SDK VID] | Windows updater `.exe` (overlay: 128-byte target name + app XOR (0xAA+i)). API `POST api.i-game.tech/api/device/upgrade {"pid":"12901"…}` returns a raw app (v1.06 / 1.07 / 1.09, 86,472 B) | XOR only, no signature seen | Opcodes B0-B1 are "bootloader/reset-related" (HallJoy did not send them). The full packet is not known | Yes (API, raw) | **Research** (chip + IAP RE; probably a new port) |
| **TITAN68 Turbo** (standard / carbon) | **28E9:31FD** | not published | V2 hub | ARM, app 0x08008000, SP 0x20017068. Vendor: "in-house dual 288 MHz processor". **Chip unknown**. Updater says "PAN108xDfu", but a PAN108x has only 64 KB SRAM, so probably not the main MCU [inference] | `Titan68Turbo-V0121-{standard, carbon}-20260203.exe`, overlay at 0x391E80, 0x1FE50 B | XOR / plain, no signature seen | B0-B7 = the vendor's update command family (not sent) | Yes (updater exe) | **Research** |
| MAD60 V2 (2026, 0.001 mm, single or dual light), MAD68 V2 (white-horse, 128K scan), MAD 75 HE, MAD63 GT, TITAN75 Turbo, "MAD LIGHT 60 quattro" | probably 28E9:xxxx [guess] | ? | V2 hub (vendor menu: "MAD V2/Light/TITAN series") | Unknown (same platform as above [guess]) | V2 hub updater | ? | ? | API [guess] | **Research**. Check VID first: 373B means the DuckBread V2 route, 28E9 means this platform |
| ATK68 V2 Pro / ATK RS7 (RGB) | 373B:1048 / 1044 | 2002? (one source each) | ATK DuckBread | **APM32 or AT32: unknown** (ATK hub's Yateli list not seen) | ATK hub, same DuckBread protocol | No [likely] | `96 96 96 98` [likely] | API marks not found yet (round 1) | **Buildable now if** the stock file shows V1 (already) **or** the ML2 layout (add the page path); RS7 needs 6 rows |
| ATK68 V2 (ARBITER) | 105E, 10C2 | 2029 | ATK ARBITER (= Fire family) | WCH CH32V305/307 (atk68v2-mod), consistent with the RV32 images above | ATK hub `ATK68V2` mark, 1.02/1.03 | ? | `SetFunc 06`, payload `51 00 AA BB` (atk68v2-mod) | Yes | **New RISC-V port** |
| ATK EDGE / RS6 / RS7 V2 / 68 RX / Hex80 … | see round 1 | | BITYUAN | 480 MHz + 12-15 helper chips | | | | | **Impossible for now** |
| ATK68 / ATK75 / ATK68 Air (GTECH) | 1A81:207E…, 373B:1005 | | GTECH | two MCUs | | | | | **Impossible** |

## 3. The vendor's own lists (May 2026 snapshot of hub.f.gg)

Source: [Ahaha0214/mad68-backup](https://github.com/Ahaha0214/mad68-backup) `site/assets/index-bMg6fBH7.js`
(registry, `Wl`) and `site/assets/index-Phm5uQXX.js` (`_DuckBreadUpgrade`).

- **Yateli (AT32) update-mode PIDs**, all VID 373B (`Wl`): 2031, 204A, 204B, 204C, 204E, 2050, 2051, 2052, 2053,
  2054, 2060, 2061, 2063, 2064, 206A, 2075, 2076, 2085, 208E, 208F, 2090, 2091, 2101, 2102, 210B-2110, 2115-2117,
  2121-2124, 212D, 2179, 2195.
- **Sector (APM32/STM32F4) DuckBread PIDs**, by elimination: 201F-2028 (MAD60/68 HE V1), 2035/2036 (MAD Smart),
  205E (MAD60 Light 10BA), 2062 (MAD68 Light 10B9).
- **Upgrade constants:** `a = 0x8010000, r = 0x800` (page path) and `s = 0x8020000, n = 0x20000` (sector path).
- **Packets:**
  - `AA 01 <count BE32> <base BE32>`
  - `AA 02 <count> <base>`
  - wait 20 ms × pages (page path) or 300 ms × sectors (sector path)
  - `AA 03 <addr BE32> <idx> <len> <last> <≤54 data>`
  - `AA 96`
  - Update mode is entered with `IapMode` = `96 96 96 98`.
  - The file checksum is `0x55555555 - Σbytes`.

  This is exactly what `app/flasher.mjs` does for V1/V2.
- **Firmware marks** (for `api-hub-cloud.atk.pro/firmware/373b/<boot>/<mark>/list`):
  - DuckBread: `Mad60`, `Mad68`, `mad60` (1122), `mad68` (1125), `mad68pro`, `mad68r`, `mad60-light`, `nano68`.
  - Fire: `Fire68`, `Fire68Pro`, `Fire68Ultra`, `fire68`, `fire68-v2`, `Mad68R`, `mad68pro`, `Nano68`.
  - BitKeyboard: `mix68`.
  - Soul's `download-stock` tries only `Mad68` / `Mad60`. **[check]** whether the API is case-sensitive. If it is,
    the V2 Ultra marks `mad60` / `mad68` are being missed today.
- This snapshot predates the 2026-H2 boards. Later bundles: `index-CfSMCN5O.js` (HallJoy, 2026-09) and
  `index-D9yt26aK.js` (Leiifa / HallJoy, 2026-11) exist but were not reachable from here.

Public firmware manifest: [cdn.atk.pro/device/download/verb/firmwareFgg.json](https://cdn.atk.pro/device/download/verb/firmwareFgg.json)
(read through WebFetch on 2026-12-16). The files are on `cdn.vgn.cn/device/download/keyboard/{mad60, mad68, mad68-pro, fire68, nano68}/…`.
Entries:
- MAD60/68 HE V1: 1.01-1.05
- MAD60 HE V2 旗舰版: 1.01
- MAD68 HE V2 旗舰版: 1.03
- MAD68 R: 1.01-1.05
- MAD68 R(LL): 1.01
- MAD68 PRO R: 1.01 (×2 switch variants)
- NANO68 / Pro: 1.08
- NANO68 Plus: 1.00
- FIRE68 / Pro / 无光版: 1.00-1.09
- FIRE68 Ultra: 1.06-1.13
- FIRE68 Ultra Limited: 1.02
- No file for "MAD68 PRO" or "NANO68 (LL)".

## 4. What Soul would need, ranked by owners reached

Owner numbers are not public. The ranking uses price tier, how long each was sold, and how prominent it is in
Chinese shops and reviews [guess].

1. **AT32 DuckBread boards beyond V2: extend the existing ML2 case-free route (small, buildable now).**
   - Who it reaches: MAD68 R 10A7 (a 2024 best-seller tier), the DuckBread NANO68 / NANO68 Pro / FIRE68 revisions,
     MAD60/68 Pro, Light, MAD Light 60/68 HE, MAG68, Z60/Z68, MAD63 HE, 1202.
   - Steps:
     - (a) Add their normal→update PIDs from §3 to `ML2_BOOT`. Move 1202 from V1 to ML2.
     - (b) Add a per-PID firmware-mark table to `download-stock` (`mad68r`, `mad68pro`, `mad60-light`, `nano68`,
       plus case variants).
     - (c) Before offering the install, **fingerprint the downloaded stock image as AT32F405**: reset vector in
       0x0801xxxx; literals 0x40040000 (OTGHS), 0x1FFFF7E0, 0x20017FFC. If it shows another AT32 (for example
       an F403A/F415 with full-speed USB only), keep it at "research". Soul-AT32-ML2 assumes F405 high-speed USB
       on PB14/PB15. A wrong chip would probably not enumerate; the 3-failed-starts rescue should then return the
       board to the updater, but no installer should rely on that.
     - (d) The key finder already learns the wiring. The mux / ADC layout of the older AT32 boards may differ from
       V2's 9-channel scheme [guess].
   - Risk: same as V2 today. Settings and calibration are wiped on entry, and a way back exists through the same
     updater with the stock file.
2. **Fix the catalogue now (zero risk):** 1202 → AT32 / ML2. Re-label the "not checked" MadLions list in
   `app/devices.mjs` by class:
   - Yateli → ML2 candidates.
   - Fire → "RISC-V".
   - Kg → "BITYUAN, no".
   - Add the 28E9:3265 and 28E9:31FD entries as "research". **Don't treat all of VID 28E9 as MadLions**: it is
     GigaDevice's default.
3. **Fire / Arbiter class: CH32V30x RISC-V port (large).**
   - Who it reaches: FIRE68 family (the 2023-24 "most competitive" HE board), NANO68 (199 yuan) / Pro / Plus /
     Ultra, MAD68 R 106E/10A8, MAD68 Pro R, plus ATK68 V2. Probably the **largest single owner group** of MadLions
     HE boards after V1 [guess].
   - Needs:
     - A libhmk HAL for CH32V30x: QingKe V4 RISC-V, USBHS with built-in PHY, ADC + mux, 256-byte fast-page flash
       (settings live at 0x08020100 on the Nano68 Pro).
     - A RISC-V toolchain in `build.py`.
     - TinyUSB `ch32v307` (exists).
     - A RE of the Fire bootloader's IAP from the hub bundle (not done in this round). Enter with
       `SetFunc 51 00 AA BB` [likely]. App at 0x5000, so the bootloader is about 20 KB [inference].
     - Proof that the bootloader accepts an arbitrary raw image (no signature seen, not proven).
   - Way back: stock images are public for most models.
   - Case-free in principle. The fallback is the CH32 ROM ISP (BOOT0 → 4348:55E0), which needs the case opened.
4. **28E9 "V2 hub" platform (MAD 68 V2 Dual, TITAN68/75 Turbo, the 2026 MAD60/68 V2, MAD 75 HE, MAD63 GT).**
   - Newest and selling now, so a growing owner base.
   - First identify the chip. One static read of the app from the API or the updater overlay is enough: vector
     table plus peripheral bases. 0x40040000 OTG HS would point to AT32F4/GD32F4. Read the flash-size register
     address too.
   - Then read the B0-B7 update family in the V2 hub JS or the updater exe.
   - Then a port, unless the chip turns out to be AT32F405 (unlikely with "288 MHz" [guess]).
   - Stock images are downloadable and only XOR-obfuscated. A case-free route is plausible but unproven.
5. **ATK DuckBread (68 V2 Pro, RS7):** one stock file each decides V1 vs ML2. RS7 also needs a 6-row build.
6. **BITYUAN / Kg (FGG MIX 68 HE, ATK EDGE / RS / Hex80) and GTECH: no.**

## 5. Open questions (cheapest first)

- **Which AT32 part are the non-V2 Yateli boards?** Fetch one image, for example `MAD68R_V105.bin` from cdn.vgn.cn
  through Soul HE's `download-stock` on a user PC, or have the round-3 agent use a host that can reach it.
  - Check the reset vector and the 14-byte header boot PID (should be 0x204E).
  - Look for OTGHS 0x40040000 versus OTGFS 0x50000000.
  - Look at the 0x20017FFC flag address.
- Does the AT32 bootloader on the older boards behave like V2's (0x96969696 at 0x20017FFC, 32 KB + 32 KB EasyFlash
  below 0x08010000)? The hub uses the same 0x08010000 base, so most likely yes [inference].
- Fire IAP: the packet format and any image check. The 124,656-byte size shared by the Nano68 Pro and Pro R images
  suggests fixed-size padded images [guess].
- V2-hub chip ID and update protocol.
- Whether the API marks are case-sensitive (`Mad60` vs `mad60`).

## 6. Sources

- MadLions web driver snapshot (DuckBread / Fire / Kg registry, Yateli list, upgrade code):
  https://github.com/Ahaha0214/mad68-backup (`site/assets/index-bMg6fBH7.js`, `site/assets/index-Phm5uQXX.js`)
- MadLions firmware manifest: https://cdn.atk.pro/device/download/verb/firmwareFgg.json
- OpenMAD DuckBread board table (hardware-verified 1053 / 1054 / 1202 / 105C / 10A7 / 1058):
  https://github.com/acciaw/OpenMAD/blob/HEAD/src/mad68/devices.py
- MAD60 HE V2 / MAD68 HE V2 AT32F405, header, `96 96 96 xx` commands:
  - https://github.com/Leiifa/Leiifa60-HE/blob/HEAD/research/hardware/hardware-and-gpl-findings.md
  - https://github.com/Leiifa/Leiifa60-HE/blob/HEAD/research/firmware/binary-analysis.md
- MAD60 HE V1 APM32 and the vendor bootloader protocol: https://github.com/thienanbeou/unmad-bootloader (README) and
  https://github.com/thienanbeou/unmad-firmware/blob/unmad/keyboards/mad60he/NOTES.md
- HallJoy (PashOK7):
  - MAD68 Pro R RV32/WCH image, base 0x5000:
    - https://github.com/PashOK7/HallJoy/blob/HEAD/docs/protocols/MAD68_PRO_R_FIRMWARE_FINAL_AUDIT.md
    - https://github.com/PashOK7/HallJoy/blob/HEAD/docs/archive/historical-notes/ANALYSIS_LOGS_FIRMWARE_PID1109.txt
  - Nano68 Pro 106D RISC-V replay, boot 202E:
    - https://github.com/PashOK7/HallJoy/blob/HEAD/docs/current/MADLIONS_NANO68_PRO_2026-11-25.md
    - https://github.com/PashOK7/HallJoy/blob/HEAD/tools/review_madlions_nano68pro_firmware.py
  - MAD 68 V2 Dual 28E9:3265, XOR overlay, base 0x08008000, api.i-game.tech:
    - https://github.com/PashOK7/HallJoy/blob/HEAD/docs/current/MAD68_V2_DUAL_REVIEW_2026-09-27.md
    - https://github.com/PashOK7/HallJoy/blob/HEAD/tools/mad68_v2_dual_firmware_audit.py
  - TITAN68 Turbo 28E9:31FD, PAN108xDfu updater, 0x391E80 overlay:
    - https://github.com/PashOK7/HallJoy/blob/HEAD/docs/research/MADLIONS_TITAN68_TURBO_REVERSE_ROADMAP.md
    - https://github.com/PashOK7/HallJoy/blob/HEAD/docs/firmware/madlions-titan68-turbo/STATIC_AUDIT.md
  - MAD68R 10A7 = DuckBread vs 106E/10A8 = Fire: https://github.com/PashOK7/HallJoy/blob/HEAD/docs/current/MADLIONS_LAYOUTS.md
- NANO68 1064 (Arbiter, boot 0x202B), Pro / Plus PIDs:
  - https://github.com/wmrasw/LibreLions/blob/HEAD/n68.py
  - https://github.com/wmrasw/LibreLions/blob/HEAD/docs/REPORT.md
  - https://github.com/wmrasw/LibreLions/blob/HEAD/README.en.md
- FIRE68 family PIDs and marks: https://github.com/safzanpirani/fire68-configurator/blob/HEAD/docs/REVERSE-ENGINEERING.md
- ATK68 V2 CH32V305/307 and `51 00 AA BB` enterBootMode: https://github.com/rcryan-hniht/atk68v2-mod/blob/HEAD/src/protocol/arbiter.rs
  and README
- Nano68 Pro A0 path on hardware: https://github.com/nisayera/AnalogKeys
- MadLions product pages:
  - TITAN 68 Turbo, "in-house dual 288MHz processor", 8 kHz; and the "Online drive" menu (hub.fgg.com.cn for
    Mad/Fire, v2-hub.fgg.com.cn for MAD V2/Light/TITAN): https://madlionskeyboard.com/product/titan-68-turbo/
  - Current lineup: https://madlionskeyboard.com/product-category/keyboard/
  - https://madlionskeyboard.com/product/mad60v2-hall-effect-keyboard/
  - https://madlionskeyboard.com/product/mad-75-hall-effect-keyboard/
  - https://madlionskeyboard.com/product/titan75-turbo-hall-effect-keyboard/
  - https://madlionskeyboard.com/product/mad63-gt/
- MAD68 V2 launch (Aug 2026, about 200 yuan) and 2026 lineup tiers:
  - https://post.smzdm.com/p/a6z5pz3n/
  - https://post.smzdm.com/p/ae6ooo3k/
  - https://detail.zol.com.cn/series/33/10930010_1.html
- PAN108x: 64 KB SRAM, full-speed USB: https://en.sekorm.com/doc/3876354.html
