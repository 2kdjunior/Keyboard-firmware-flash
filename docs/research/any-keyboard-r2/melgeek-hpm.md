# MelGeek HE — chip settled: HPMicro RISC-V, not Nuvoton

Date: 2026-12-16. Public sources + static inspection of one firmware file only.
Nothing run on hardware, no binary executed. The encrypted part of the `.mg` was
**not** decrypted and no key was derived — only plaintext bytes were read.

## TL;DR (this round overturns round-1)

- **MelGeek's main MCU is an HPMicro RISC-V part (HPM5xxx-class, most likely the
  HPM5300 family), not Nuvoton.** Proven by static analysis of the MADE68 Pro
  1.8.4 `.mg`: the readable half is RISC-V code carrying a real USB descriptor
  `0416:0110` and HPMicro peripheral addresses. The round-1 "Nuvoton [guess]"
  was wrong — VID `0416` is just a reused Winbond/Nuvoton VID block and says
  nothing about the silicon.
- **The `.mg` application image is ~98 KB of _plaintext_ RISC-V.** Only a ~64 KB
  block is encrypted. That means HPMicro **EXIP (hardware encrypted execute-in-
  place) is NOT enabled** on MelGeek's chip (an EXIP part runs an entirely
  encrypted XIP image). The encryption in the `.mg` is MelGeek's own partial,
  application-level wrapper, not a silicon security feature.
- **Round-1's "impossible" should be downgraded to "open-case-once, plausible."**
  HPMicro parts have a ROM USB-HID ISP reachable by strapping the BOOT pins, and
  secure boot / JTAG-disable are OTP options that are **off on a blank chip**.
  Whether MelGeek fused them is the one remaining unknown.
- **Case-free Soul install: still NO** for every model (the only no-open path is
  Hive Local Update, which takes only MelGeek's own `.mg`).
- A Soul **HPM53xx RISC-V port is feasible but L–XL effort** (new architecture),
  and would be reusable across other HPMicro-based HE boards.

---

## 1. Chip identity — the evidence from the `.mg`

File: `/tmp/mg68/DRIVER_MADE68PRO_FW_1.8.4_HW_1.0.1_20260610101328.mg`,
176,432 B = `0x2B130`. Layout found by entropy + byte inspection:

| File range | Size | Entropy | What it is |
|---|---|---|---|
| `0x0`–~`0x450` | ~1 KB | low | **XOR-0x44** metadata: decodes to `MADE68PRO`, fw `1.8.4`, hw `1.0.1`, plus a small LE table at `0x450` (`02 00 … / 00 10 00 00`) |
| ~`0x450`–`0x3000` | ~11 KB | ~0 | padding (`0x00`→`D`, `0xFF`→`.` under XOR) |
| `0x3000`–`0x13000` | 64 KB | **7.96** | **encrypted** block. 16-byte blocks repeat at the `0x13000` boundary → block cipher (AES-ECB-like over constant plaintext) |
| `0x13000`–`0x2B130` | ~98 KB | ~7.0 | **plaintext RISC-V application** (code + data) |

Confirmations in the plaintext region (reading bytes only):

- **Genuine USB 2.0 device descriptor** at file offset `0x22DD6`:
  `12 01 00 02 00 00 00 40 16 04 10 01 01 01 01 02 03 01`
  = bLength 18, DEVICE, bcdUSB 0x0200, EP0 64 B, **idVendor 0x0416, idProduct
  0x0110**, 1 config — immediately followed by a config descriptor
  `09 02 49 00 02 01 00 A0 C8` (2 interfaces, 400 mA). This is the MADE68 Pro's
  own USB identity (`0416:0110`, matching round-1).
- **RISC-V, with compression**: `c.ret` (`0x8082`) appears **554×**; halfword
  low-2-bit mix (32-bit `11` dominant alongside RVC `00/01/10`) is a textbook
  RISC-V + RVC instruction stream. ARM (Thumb/`0x4770 bx lr`) does not produce
  this.
- **Word-aligned pointer literals match the HPMicro HPM5300 peripheral map
  exactly** (phase-0/2 literals; the odd-phase `0xF1/F2/F5…` hits are straddle
  noise — they have higher totals at odd byte phases):
  GPTMR0 `0xF0000000`, UART0 `0xF0040000`, SPI0 `0xF0070000`, SPI2 `0xF0078000`,
  SYSCTL `0xF4000000`, PLLCTLV2 `0xF40C0000`, PPOR `0xF4100000`.
  (HPM5300 bases from the hpm_sdk SoC header.)
- **XIP flash pointers** `0x8000_xxxx` (e.g. `0x80003xxx`, `0x80008xxx`) — XPI0
  flash base is `0x80000000`, and HPM's default "firmware start" is offset
  `0x3000` → `0x80003000`. Consistent with code linked for XIP.

**Verdict on silicon: HPMicro RISC-V (Andes core), HPM5300 family best fit**
(480 MHz, 2× 16-bit 2 MSPS ADC and in-package flash suit per-key HE scanning;
Chinese pricing favors it) **[family = guess; HPMicro RISC-V = confirmed from
the image]**. Cannot fully rule out a 6-series (dual-core) part from the map
alone because HPMicro shares the low peripheral bases across families.

Sources: `.mg` static analysis (this file);
HPM5300 SoC map https://hpm-sdk.readthedocs.io/en/latest/api_doc/HPM5300_2HPM5361_2hpm__soc__ip_8h.html ;
HPM5300 product https://www.hpmicro.com/en/product-center/microcontroller/hpm5300 ;
HPM5300 datasheet (ADC/flash) https://www.zlgmcu.com/data/upload/file/Carmcu/HPM5300FSV05.pdf ;
round-1 `0416:0110`, VID-0416 note, Hive/.mg: `../any-keyboard-2026-12-16/melgeek.md`.

---

## 2. HPM ROM bootloader (the open-case-once route)

- Boot modes: **main** (XPI NOR), **serial**, and **ISP** — ISP runs over
  **UART0 or USB0 as USB-HID**.
- Selection: **OTP `BOOT_MODE[1:0]` defaults to `00` = "use the BOOT pins."**
  With pins, value `10` = **ISP**. So on a chip whose OTP boot field is blank
  (the default), strapping the BOOT pins to the ISP combination drops the part
  into **USB-HID ROM ISP** — a code-entry path that needs no cooperation from
  MelGeek's firmware.
- Pin locations are documented for HPM63xx (`PA20/PA21`) and HPM67xx/64xx
  (`PZ06/PZ07`); HPM5300's pins differ and need the HPM5300 reference manual, but
  the mechanism is identical **[HPM5300 pin names = guess]**.
- Open host tool: **`hpm_isp`** (Rust, MIT, speaks the HID ISP protocol).
  hpm_sdk also ships OpenOCD configs, so **SWD/JTAG** is a second entry (unless
  fused off).

Sources: HPM6000 boot-mode guide
https://doc.hpmicro.com/Public/Uploads/uploadfile/files/20240620/HPM6000BOOTMODEzhinanV10.pdf ;
hpm_isp https://docs.rs/hpm_isp/0.5.0/hpm_isp/ .

---

## 3. Security: secure boot / EXIP / signing — what is and isn't on

- **EXIP (encrypted XIP):** needs OTP KEK + AES key programmed. Rule: *a plaintext
  image won't boot with EXIP enabled, and an encrypted image won't boot without
  it.* Because MelGeek's `.mg` has **~98 KB of plaintext RISC-V that must be what
  runs**, **EXIP is OFF** on their chip. (The 64 KB encrypted block is MelGeek's
  own partial wrapper — likely proprietary/calibration code — not silicon EXIP.)
- **Signed boot:** the HPMicro manufacturing/OTA tool *offers* an optional
  firmware-signature hash and recommends it for OTA; the BootROM enforces it only
  if the corresponding OTP is burned. OTP also holds `JTAG_DISABLE` /
  `DEBUG_DISABLE` bits and `SEC_IMG_OFFSET` (dual-image OTA). **All of these are
  blank/off from the factory; OTP writes are irreversible.**
- **The one open unknown:** whether MelGeek burned `JTAG_DISABLE` and/or
  signed-boot OTP. For a mass-market keyboard, most vendors leave these blank to
  keep RMA/reflash cheap **[guess — not confirmed for MelGeek]**. If blank: ROM
  ISP + SWD both work and will accept an unsigned Soul image. If signed-boot is
  fused: the ROM ISP still runs but would only accept signed images, and SWD
  (if not also disabled) becomes the route.

Sources: HPM BootROM OTA guide
https://hpm-apps.readthedocs.io/en/latest/_downloads/51af743c7528a833b98970a99d84e2ea/HPM_BootROM_OTA%E6%93%8D%E4%BD%9C%E8%AF%B4%E6%98%8E_V2.0.pdf ;
OTP fields table
https://hpm-sdk.readthedocs.io/en/latest/api_doc/HPM5300_2HPM5361_2hpm__otp__table_8h_source.html .

---

## 4. Hive updater — is the image signed per device?

No. From round-1: Hive pulls a **per-model, per-version** `.mg` from
`hive.melgeek.com/official/Firmware/<MODEL>/` (same file for every unit of that
model); `check_firmware_update` needs the connected device's identity only to
choose the file, and **Hive "Local update" accepts a `.mg` directly**. The `.mg`
is XOR-0x44 header + partial AES block, **not** a per-device signed blob. So the
container is a model-wide artifact; there is no evidence of per-unit signing.
This means **"way back to stock = Hive Local Update with the vendor `.mg`"** is
reliable as long as the stock boot header / loader is left intact (else recover
via ISP/SWD).

Source: round-1 `../any-keyboard-2026-12-16/melgeek.md` (Hive firmware API,
Local update, `.mg` container).

---

## 5. Other brands on HPMicro (why a port pays off)

- No HPMicro press release publicly names a keyboard customer; the LCSC HPMicro
  profile lists families and markets (industrial, automotive, **consumer**) but
  no keyboard brand.
  https://www.lcsc.com/blog/hpmicro-powering-the-future-of-embedded-intelligence/
- A Zhihu piece titled "dual-core RISC-V chip + 16K report rate — pro all-
  aluminum magnetic keyboard main controller" points at an HPMicro dual-core
  (HPM6200-class) in an HE keyboard, but the body is JS-gated and unverified
  **[guess]**. https://www.zhihu.com/tardis/jm/art/2000579339650102292
- Round-1 `chip-families.md` already flagged other 480 MHz HE boards (e.g. ATK
  EDGE 60 HE) as "HPM5300? [guess]." **Any Soul HPM53xx target is reusable across
  all HPMicro HE boards**, so the port serves MelGeek + those at once.

No public teardown photo yet names the MelGeek chip (bilibili `BV1rp421D7g1`
shows the PCB but names nothing; MADE68 Pro/Air/Ultra have no FCC filing). **The
`.mg` binary is now the strongest chip evidence** and beats a photo.

---

## 6. Per-model verdicts

"HPM?" = strongly expected HPMicro from the shared Hive/`.mg`/VID-0416 ecosystem,
but only **MADE68 Pro is binary-confirmed** here. Each other model's `.mg` should
be checked the same way before acting.

| Model | USB ID | Chip | Case-free Soul? | Open-case-once? | Way back to stock |
|---|---|---|---|---|---|
| **MADE68 Pro** | `0416:0110` | **HPMicro RISC-V, HPM53xx [guess on exact part] — CONFIRMED HPMicro** | **No** | **Plausible** — BOOT-pin USB-HID ROM ISP (or SWD) if OTP not fused | Hive Local Update (vendor `.mg`) or re-flash via ISP/SWD |
| MADE68 Air | `0416:0114` | HPM? | No | Plausible, same route [guess] | Hive `.mg` |
| MADE68 Ultra / V2 | `0416:011x` | HPM? (V2 marketed multi-MCU) | No | Plausible for main MCU; slave MCUs unknown [guess] | Hive `.mg` |
| Real67 | `0416:0112` | HPM? | No | Plausible [guess] | Hive `.mg` |
| Cyber01 | n/a | HPM? | No | Plausible [guess] | Hive `.mg` |
| MADE90 / 84 (wireless) | kbd `0416:xxxx`, dongle `0416:e324` | HPM main [guess] + Nordic radio | No | Plausible for main MCU; radio is a separate target | Hive `.mg` |

Case-free is **No** everywhere: the only no-open path is Hive Local Update, and
that takes only MelGeek's own `.mg`. We don't yet know the stock loader's accept
test (CRC vs signature); until that's known, no custom image can be smuggled
through Hive.

---

## 7. Soul HPM53xx port — effort

- Soul/libhmk is **ARM-only today; HPMicro is RISC-V (Andes D25)** → this is a
  **new CPU architecture** for the firmware: riscv32 GCC toolchain, startup/trap
  vectors, linker script (XIP app at `0x80003000` above the HPM boot header),
  RVC. Bigger than an ARM-MCU port.
- Enablers are strong and open:
  - **hpm_sdk** — BSD-3, GCC + OpenOCD, HPM5300 drivers for USB-HS PHY, ADC
    (2× 16-bit 2 MSPS, ideal for per-key HE), flash (XPI).
  - **TinyUSB has HPM support since 0.21.0**; hpm_sdk ships TinyUSB + CherryUSB
    device samples.
    https://hpm-sdk.readthedocs.io/en/latest/samples/tinyusb/index_en.html
- Scope: USB-HS HID stack, ADC/mux matrix scan, XPI flash driver, link above the
  boot header, keep a stock `.mg` for recovery. **Effort: L–XL** (from-scratch
  RISC-V + new HPM family bring-up), but **not impossible** — this corrects
  round-1's "RISC-V ⇒ not portable." Once done it covers every HPMicro HE board.

---

## Recommended next steps (cheap → expensive)

1. **Run the same static check on the MADE68 Air / Real67 `.mg`** to confirm they
   are the same HPMicro part and find the exact HPM5300 sub-model (look for a
   `0x...` PDID read or a model string in the plaintext half).
2. **One teardown / clear chip photo** to read the HPMicro part marking
   (HPM5301/5321/5331/5361) and locate the BOOT pins and SWD pads.
3. **Probe one unit's OTP state** (JTAG alive? ISP reachable?) — decides whether
   open-case-once is a 15-minute reflash or needs a signed image.
4. Only then: scope the Soul HPM53xx target against hpm_sdk + TinyUSB.

---

## Sources
- `.mg` static analysis (USB descriptor `0416:0110`, RISC-V `c.ret`×554, HPM5300
  peripheral literals, 0x8000xxxx XIP, plaintext app, 64 KB encrypted block):
  `/tmp/mg68/DRIVER_MADE68PRO_FW_1.8.4_HW_1.0.1_20260610101328.mg`.
- HPM5300 SoC peripheral map: https://hpm-sdk.readthedocs.io/en/latest/api_doc/HPM5300_2HPM5361_2hpm__soc__ip_8h.html
- HPM5300 product / datasheet: https://www.hpmicro.com/en/product-center/microcontroller/hpm5300 ; https://www.zlgmcu.com/data/upload/file/Carmcu/HPM5300FSV05.pdf
- HPM ROM boot modes / BOOT pins / ISP: https://doc.hpmicro.com/Public/Uploads/uploadfile/files/20240620/HPM6000BOOTMODEzhinanV10.pdf
- hpm_isp host tool: https://docs.rs/hpm_isp/0.5.0/hpm_isp/
- HPM BootROM OTA (EXIP, signing, dual-image, OTP): https://hpm-apps.readthedocs.io/en/latest/_downloads/51af743c7528a833b98970a99d84e2ea/HPM_BootROM_OTA%E6%93%8D%E4%BD%9C%E8%AF%B4%E6%98%8E_V2.0.pdf
- HPM OTP fields table (JTAG_DISABLE, EXIP KEK, SEC_IMG_OFFSET): https://hpm-sdk.readthedocs.io/en/latest/api_doc/HPM5300_2HPM5361_2hpm__otp__table_8h_source.html
- TinyUSB on HPM (0.21.0+), SDK samples: https://hpm-sdk.readthedocs.io/en/latest/samples/tinyusb/index_en.html
- HPMicro families / markets (no keyboard customer named): https://www.lcsc.com/blog/hpmicro-powering-the-future-of-embedded-intelligence/
- Dual-core RISC-V magnetic-keyboard controller (title only, body gated) [guess]: https://www.zhihu.com/tardis/jm/art/2000579339650102292
- Round-1 MelGeek notes (VID 0416, Hive API, `.mg` container, teardown video, FCC): `../any-keyboard-2026-12-16/melgeek.md`
- Round-1 chip-families / universal-route (HPM map guesses, other HE boards): `../any-keyboard-2026-12-16/chip-families.md`, `../any-keyboard-2026-12-16/universal-route.md`
