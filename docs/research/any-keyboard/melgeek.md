# MelGeek Hall-effect keyboards — Soul install research

Date: 2026-12-16. Public sources only. Nothing was run on any keyboard; no
binary was executed. One MelGeek firmware file already sitting in this
container (`/tmp/mg68/DRIVER_MADE68PRO_FW_1.8.4_HW_1.0.1_20260610101328.mg`,
176,432 bytes) was inspected only by its size, not decrypted.

## TL;DR verdict

Every current MelGeek **Hall-effect** board (MADE68 Pro/Air/Ultra and V2, Real67,
Cyber01, MADE90/84) is an **impossible** target for Soul today: the MCU is a
Nuvoton part that MelGeek never names, there is **no public firmware-file
format** (the `.mg` container is encrypted), **no documented MCU ROM bootloader
route**, no SWD/ICP pad map from any teardown, and **no community custom
firmware or QMK/VIA port** for any HE model. The config protocol is well
understood (WebHID, reversed by third parties), but that only lets you *read and
configure*, not *replace firmware*. Only the old **non-HE mechanical** MOJO
boards are open (QMK/STM32), and those are out of scope for Soul.

---

## Per-model table

| Model | USB IDs | MCU (confirmed?) | Config / update route | Encrypted / signed FW? | Recovery route | Way back to stock | Verdict for Soul |
|---|---|---|---|---|---|---|---|
| **MADE68 Pro** | `0416:0110` | Nuvoton [guess], unnamed, Cortex-M4-class | Hive Web (WebHID) + Hive Desktop; local `.mg` file update | Yes — `.mg` container, encrypted payload | None public | Hive local-file update with vendor `.mg` | **Impossible** |
| **MADE68 Pro+** | ~`0416:011x` [guess] | Nuvoton [guess] | same | Yes (`.mg`) | None public | Hive `.mg` | **Impossible** |
| **MADE68 Air** (low-profile) | `0416:0114` | **Nuvoton [guess]** (VID 0416 = Nuvoton); vendor says "multi-MCU / Nordic dual-chip" for the family | Hive Web (WebHID), vendor collection `FF60:61`, 65-byte reports | Yes — `.mg`, 139,568 B, header non-plain, payload encrypted | None public | Hive → Device settings → **Local update**, pick the `.mg` (no unzip) | **Impossible** |
| **MADE68 Ultra / Ultra+** | ~`0416:011x` [guess] | Nuvoton [guess], Cortex-M7-class [guess] | same | Yes (`.mg`) | None public | Hive `.mg` | **Impossible** |
| **MADE68 Ultra V2 / MADE84 Ultra V2** | not found | "one-master-many-slave: 1 flagship + 5 MCU" (vendor marketing, unnamed) | Hive 2.0 Web + Desktop; up to 8 kHz poll | Yes (`.mg`, `MADE68V2_Firmware_*`) | None public | Hive `.mg` | **Impossible** |
| **MADE68 / MADE68 RT** (orig., HE) | `0416:011x` [guess] | "old MCU" (vendor forum), unnamed | Hive Web; local `.mg` | Yes (`.mg`, `MADE68_Firmware_*.zip`) | None public | Hive `.mg` | **Impossible** |
| **Real67** | `0416:0112` | Nuvoton [guess] | Hive Web (WebHID); third-party light tool exists (real67-studio) | Yes (`.mg`) | None public | Hive `.mg` | **Impossible** |
| **Cyber01** | not found (Hive key family) | Nuvoton [guess] | Hive Web | Yes (`.mg`) | None public | Hive `.mg` | **Impossible** |
| **MADE90 / MADE84 Pro** (tri-mode wireless) | kbd `0416:xxxx`; **MG-Dongle `0416:e324`** | Nuvoton main [guess] + **Nordic radio** [guess] | Hive Web/Desktop + macOS Hive (MADE90 only); dongle has own FW | Yes (`.mg`, incl. `MADE_DONGLE_Firmware_*`) | None public | Hive `.mg` | **Impossible** |
| **Mojo68 / Mojo84 / Mojo60 / MJ6x / Modern97 / Pixel** (classic **mechanical**, NOT HE) | own IDs | **STM32 (QMK-supported)**, bootloader stm32-dfu [guess] | **QMK + VIA**, in-tree `keyboards/melgeek/*` | No — open QMK | QMK bootloader (reset/boot) | QMK or Hive | **Out of scope** (not Hall-effect) |

IDs marked [guess] follow the pattern `0416:011x` that the two confirmed HE
boards (Pro `0110`, Air `0114`, Real67 `0112`) sit in; they were not individually
confirmed from a capture.

---

## What is actually known (and from where)

### Chip / MCU
- **VID `0416` is Nuvoton** (historically Winbond; Nuvoton inherited the block).
  Every MelGeek HE board enumerates under `0416`, so the main MCU is almost
  certainly a Nuvoton NuMicro part. **No teardown names the chip.** The MADE68
  teardown video on bilibili (`BV1rp421D7g1`) shows the PCB but the uploader
  names no chip; sina/qq/zhihu articles only say "flagship master chip + 5 MCUs"
  / "Cortex-M4 then M7 class" with no model number.
- A Neowin review repeats MelGeek's **"Nordic dual-chip"** spec line for the
  MADE68. This most plausibly describes the **wireless** members of the family
  (MADE90/84 tri-mode, which have an FCC radio filing) using a **Nordic nRF**
  for 2.4G/BLE alongside the Nuvoton scanner — not that the wired MADE68 Pro/Air
  use Nordic for the matrix. **[guess]**
- A Nuvoton M4-class part with USB **high-speed** and enough ADC for 8 kHz-class
  HE scanning would be the **NuMicro M480 family (M48x)**; that is a reasoned
  guess from the class + poll rate, **not confirmed**. **[guess]**
- Hall sensors: analog magnetic switches (MelGeek "KOM/万磁王", TTC co-dev); keys
  are read as per-key ADC. Confirmed by the reversed stream (below): idle ADC
  baseline ~3069–3530 per key, ~900 counts of swing full-travel.

### Config protocol (well reversed — PashOK7/HallJoy, 2026-10-12; letmedrive.cn)
- **WebHID**, Chrome/Edge only, via `https://hive.melgeek.com/`. Hive's device
  picker filters VIDs `0x0416, 0x3854, 0x05AC, 0x303A` (0x05AC Apple / 0x303A
  Espressif likely for the O2-Mac low-profile board, not the HE line).
- Vendor HID collection **`FF60:61`**, input+output **65 bytes** (report id 0,
  one 64-byte value array), usages `0x62`/`0x63`. (MADE68 Air, confirmed on
  hardware by a HallJoy tester.)
- **Frame**: 8-byte header `[module, op, data_len, b3, b4, b5, crc_lo, crc_hi]`
  then data. **CRC16/CCITT, init 0xFFFF, over the data bytes.** Empty frame CRC =
  `FF FF`; Hive's receiver skips the check when CRC bytes are `00 00`. Reply op =
  request op with bit 7 cleared (`0x87`→`0x07`).
- Known commands: `01 87` get version (reply carries fw version + 8-byte device
  id + `hid_ver`), `01 8B` hardware info, `01 8E` sleep, `0A 81` triggers,
  `0A 93/94` set/get report (live-ADC) mode, `0A 97` trigger accuracy, `0A 99`
  deadzone/RT, `0A A3` switch info, `DE 86` ADC log.
- **Live per-key travel**: writing `set_report` mode 2 makes the board stream
  frames `08 09 <len> …` of 4-byte entries `[key_id u8][position u8][ADC u16 LE]`
  for all 68 keys at ~20 Hz (50 ms scan tick), key ids 0–67. This is how HallJoy
  reads analog travel without opening the case — useful precedent for *reading*,
  not flashing.
- **The entire device protocol lives in a Rust→WASM core** (`mghive_core`,
  ~2.8 MB, function-name section retained). The JS only passes high-level calls.
  battery-hub independently read the same WASM core (2026-12-14) for the
  wireless battery path (256 protocol, `10 60` query / `F0 B0` push, MG-Dongle
  `0416:e324`).

### Firmware update path & encryption
- Hive asks `POST /api/device/library/check_firmware_update` (JSON-RPC) and
  downloads from `hive.melgeek.com/official/Firmware/<MODEL>/`. Direct paths
  return **403**; the check needs the connected device's real identity, so images
  can only be pulled with the keyboard attached (or via an owner-supplied signed
  link). `download.melgeek.cn` lists versions per model but not the raw files for
  the HE boards.
- Firmware file = **`.mg` container**. Observed:
  - MADE68 Air 1.6.0: 139,568 B; header **not plain** (constant filler bytes),
    only a few cleartext strings (`cali_thread`, profile names); payload
    encrypted. A safety classifier halted HallJoy's deeper decode; **container
    scheme not broken.**
  - MADE68 Pro 1.8.4 (the file in this container): **176,432 B = 0x450 header +
    175,328 B payload**, matching the brief's note exactly. Not decrypted here.
- **Hive "Local update"** accepts a `.mg` directly (no unzip) — so the way back
  to stock is simply re-flashing the vendor `.mg` through Hive. But because the
  payload is encrypted/obfuscated and the device-side loader almost certainly
  validates it, **this same path will not accept an arbitrary custom image.**
- **Encryption key / scheme: NOT known.** No public tool decrypts `.mg`. No ROM
  bootloader, ISP (Nuvoton LDROM via USB/UART), SWD/ICP pad map, or readout-lock
  state is documented in any teardown or review for any HE model.

### Community firmware
- **No QMK/VIA/custom HE firmware** for any MelGeek HE board. The only community
  work is *read/light* tooling over the stock HID protocol:
  PashOK7/HallJoy (analog read, MADE68 Air), Bobboom0921/MelGeek-Reactive-RGB,
  FUNSKII55/MelGeek-made68-light-control, Yaolo86/made90-lighting-studio,
  Cenfugh/dsh-aura, mstfemre/real67-studio.
- **QMK does cover the classic mechanical MOJO line** (`keyboards/melgeek/mojo68`,
  mojo75, mj6xy, z70ultra, modern…, STM32, maintainer `melgeek001365`) — but
  those are standard switches, not Hall-effect, so irrelevant to Soul.

### FCC
- Grantee **2BOOO = "Shenzhen Zero Point Zero One Tech Co., Ltd"** (= MelGeek /
  深圳零一科技). Only four filings: `MELGEEK-O2`, `O2MAC` (low-profile mech),
  `MADE90` (tri-mode kbd), `HORUS` (mouse). The wired **MADE68 Pro/Air/Ultra
  have no FCC filing** (USB-only, no intentional radiator → no radio cert), so
  FCC internal photos won't reveal the MADE68 MCU. MADE90's filing (has a radio)
  is the one place an internal photo might show the Nordic radio + Nuvoton main
  chip; not yet pulled.

---

## What Soul would need (to ever support a MelGeek HE board)

1. **The MCU, confirmed.** A clear internal photo (MADE90 FCC internal photos,
   or a high-res teardown) reading the main chip marking — expected Nuvoton
   NuMicro (M48x?). Soul is ARM-only, so a Nuvoton Cortex-M4/M7 is in principle
   portable; a RISC-V or pure-Nordic matrix MCU would not be.
2. **A code-entry path.** Either (a) a documented Nuvoton **ISP** route (USB/UART
   LDROM, entered by an ICP pin or a magic command — OpenNuvoton ISPTool /
   `nvtispflash` exist generically but need the chip + entry pins), or (b) SWD/ICP
   pads on the PCB (open case + debug probe). Neither is documented today.
3. **A libhmk Nuvoton M48x target** (new MCU family for Soul — USB stack, flash
   driver, ADC/mux for the HE matrix). This is a from-scratch port; Soul has no
   Nuvoton code yet.
4. **The flash map** (loader size, app offset, calibration region) so Soul can be
   linked above the stock loader — unknown; the `.mg` layout is encrypted.
5. **A way back to stock that survives** — the vendor `.mg` via Hive Local Update
   works *if* the stock loader is left intact and still trusts MelGeek's signed
   image. If Soul overwrites the loader, the only recovery is ISP/SWD.

Bottom line: MelGeek is a **debug-probe / deep-reverse** target at best, and more
realistically **impossible** until someone (a) identifies the Nuvoton part from a
photo and (b) finds an ISP or SWD entry. The config protocol being open does
**not** help flashing. Recommend MelGeek stay "listed as not possible", with the
MADE90 FCC internal photos flagged as the one cheap next step to ID the chip.

---

## Sources
- Nuvoton VID 0416 / shared-VID note, full WebHID protocol, FF60:61, CRC16, `08 09` ADC stream, `.mg` 1.6.0 (139,568 B) encrypted container, Hive firmware API, WASM core, no firmware obtained: PashOK7/HallJoy `docs/current/MELGEEK_MADE68_AIR_2026-10-12.md` (GitHub).
- MG-Dongle `0416:e324`, Hive 256 protocol `10 60`/`F0 B0`, WASM read 2026-12-14: battery-hub/battery-hub `src/main/hid/drivers/table.js`, README, CHANGELOG (GitHub).
- MADE68 Air `0416:0114` udev / interface 01: ehmvi/nixos-config `modules/programs/gaming.nix`; Real67 `0416:0112`: mstfemre/real67-studio `linux/70-real67.rules`; Made68 Ultra `1f3a:efe8` (alt node): codebam/nixos.
- MADE68 Pro `0416:0110`, WebHID: https://letmedrive.cn/k/68pro-melgeek-made68-pro
- "Nordic dual-chip", 1000 Hz, Hive: https://www.neowin.net/reviews/review-melgeek-made68-gaming-keyboard-featuring-exclusive-magnetic-hall-effect-switches/
- MADE68 Air 8000 Hz poll / 16000 Hz scan, Hive web: https://damiancooper.medium.com/made68air-review-low-profile-magnetic-dark-horse-758ef3ac058a
- "Cortex-M4/M7 class", "old MCU": https://www.melgeek.cn/forum/bang-zhu-1/bei-ren-shuo-shi-mai-ge-wai-guan-ke-zi-made68-ni-xing-xing-tong-jie-wei-can-shu-bei-an-zai-di-shang-mo-ca-698
- "1 master + 5 MCU / 源点星链": https://news.qq.com/rain/a/20260422A07Y9700 ; https://www.sina.cn/news/detail/5288287337977685.html ; multi-MCU + 8K: https://www.tweaktown.com/reviews/11642/melgeek-made68-ultra-v2-gaming-keyboard/index.html
- Hive routes / Local update / reset (FN+Backspace), Web vs Desktop: https://www.melgeek.com/pages/hive-driver-guide ; firmware list + Hive downloads: https://download.melgeek.cn/
- `.mg` zip + "may brick" changelog: https://www.melgeek.cn/forum/bang-zhu-1/made68-ci-zhou-jian-pan-gu-jian-v1-6-0-ban-ben-geng-xin-132
- FCC grantee 2BOOO "Shenzhen Zero Point Zero One Tech", filings (O2/O2MAC/MADE90/HORUS), MELGEEK-O2 internal photos: https://fccid.io/2BOOO and https://fccid.io/2BOOO-MELGEEK-O2
- MADE68 teardown video (no chip named): https://www.bilibili.com/video/BV1rp421D7g1/
- QMK classic MOJO (non-HE), STM32: https://gitea.yarmo.eu/yarmo/qmk_firmware/src/branch/master/keyboards/melgeek/mojo68 ; https://git.tfcconnection.org/chris/qmk/src/commit/37f205ec1a0c5cc359fda442ca9e591b65e0900a/keyboards/melgeek/mojo68
- Nuvoton generic ISP/ICP tooling: https://github.com/OpenNuvoton/ISPTool ; https://github.com/frank-zago/nvtispflash ; https://www.nuvoton.com/resource-files/PB_M480_Series_EN_Rev1.00.pdf
- Community light/read tools: FUNSKII55/MelGeek-made68-light-control, Bobboom0921/MelGeek-Reactive-RGB, Yaolo86/made90-lighting-studio, Cenfugh/dsh-aura (GitHub).
