# Bytech/Geehy ("BY") and W669 (2E3C:C365) platforms: can Soul go on without opening the case?

Research agent, round 2, 2026-12-16. Public sources only. Read-only clones of public repos went into
`/tmp/r2bw/clones`:
- M4vericksm/furycube-m68he-v2-firmware-fix
- shizunavn/OpenAula
- PashOK7/HallJoy

Nothing was run on hardware. No vendor program or downloaded binary was executed. Nobody was
contacted. The only firmware bytes read here are a public **105,392-byte excerpt of AULA HERO 68 HE
stock firmware 0x0320**, starting at 0x08010000. It ships base64-encoded in OpenAula's
`src/keyboard/rgbFirmware0320.json` (field `rom`, `romBase` 0x08010000). It was decoded and read with
`python3 -I` and `arm-none-eabi-objdump` (static reading only).

Blocked from this sandbox (proxy 403), so these were not read directly: hubx.pro, keebforce.com,
cdn.shopify.com, *.aulacn.com. The FURYCUBE, HallJoy and OpenAula notes and JSON copies stand in for them.

Tags: **[confirmed]** = a public source states it or shows it in bytes. **[guess]** = my inference.
**[new]** = found in this round.

---

## Short answer

1. **The BY platform chip is an APM32F4 (F405/F407 class) with Geehy's embedded high-speed USB PHY.
   It is not an APM32E103.** [new, strong]
   - The stock HERO 68 HE image has an 85-IRQ vector table with handlers on IRQ 67 (OTG_FS) and
     IRQ 77 (OTG_HS). That is the STM32F4/APM32F4 numbering.
   - It uses F4 register bases:
     - RCC 0x40023800 (it writes AHB1ENR, AHB2ENR, APB1ENR, APB2ENR and LPENR)
     - FLASH 0x40023C00
     - DMA1 and DMA2 at 0x40026000 and 0x40026400
     - ADC1/2/3 plus the common data register 0x40012308
     - the F4 unique-ID address 0x1FFF7A10
   - The USB init sets bit 0 of OTG_HS+0x200, +0x204 and +0x210, and ORs 7 into +0x224. That is
     Geehy's `USB_OTG_HS2` embedded-PHY block: USB_SWITCH, POWERON_CORE, OTG_SUSPENDM and the
     PLL/RREF trim registers.
   - The vsf HAL places that block at `USB_OTG_HS_BASE + 0x200` on the APM32F407, with `utmi_en = true`.
     Geehy's own HID example calls this "HS2 … embedded high-speed PHY … pins PB14 and PB15".
   - This is how these boards reach 8 kHz on a wire.
   - **Soul's existing APM32F405 HAL (MadLions V1) already runs the OTG_HS core on PB14/PB15.** The port is
     effort **S**: a new linker origin, the KB header and trailer, and four PHY register writes for
     high speed. Full speed works without them.
2. **Case-free install is realistic. The one missing piece is the GEEHY_USB_V2 bootloader wire protocol.**
   No public repo documents it. Known so far:
   - The app enters update mode via `09 7F AA 55 …` with a sum-to-0xFF checksum.
   - The bootloader enumerates as 314B:03EC "APM32 HID".
   - BY_UpgradeTool sends the 12-digit UUID as a password **before any erase**.
   - The bootloader replies with `22 01 'K' 'B' 11 00 00 00 00 XX …` (the UUID tag).
   - It refuses a mismatch harmlessly.
   - It accepts an image with an edited header.
   - It **won't start an app whose trailer tag does not match its UUID**.
   - Images are not signed.

   One USBPcap capture of BY_UpgradeTool on the owner's PC, or a static read of BY_UpgradeTool.exe,
   closes this gap.
3. **Way back to stock is strong.**
   - Every BY model's stock updater is a public download: hubx.pro firmware API, AULA HUB API,
     FURYCUBE/IPI/RK sites.
   - The bootloader stays resident, and it stays in update mode across power cycles until a good image
     goes in.
   - Soul must answer `7F AA 55` so the stock updater can find it.
4. **W669 (2E3C:C365) is still "chip probably Artery AT32, update path closed".**
   - The vendor tools are Witmod (`witmodSdk.dll` with a `FirmwareUpgrade(local file)` routine, and
     `UpgradeAppTool.exe`).
   - The updater is an Authenticode-signed exe holding a raw 256 KiB image.
   - No public source describes the IAP protocol, the bootloader entry or any image check. The W669
     stock image is not public.
   - Witmod uses the MCU maker's USB VID on its other family: "M484" boards are on Nuvoton's 0416. That
     strengthens "W669 = Artery" (0x2E3C is Artery's VID) [guess, strengthened].
   - **Verdict today: open case once** (AT32 ROM DFU via BOOT0, which Soul HE already supports). Case-free
     needs RE of `witmodSdk.dll FirmwareUpgrade` plus one capture.

---

## Platform A: Bytech / "BY" (BeiYing) on Geehy APM32F4

### Who makes it

The vendor tooling calls itself `BeiYing_PixArt_8K 0.3.5` (`app_title` in config.json) and `kb_by_v3_wired`
in the web drivers. "BY" is BeiYing, and PixArt makes the 8K 2.4 GHz radio in the wireless versions.
Sources:
- HallJoy `docs/research/ipi-firmware-20260914/extracted-images.json`:
  https://github.com/PashOK7/HallJoy/blob/main/docs/research/ipi-firmware-20260914/extracted-images.json
- HallJoy `docs/current/RK68HE_HUBX_2026-10-02.md` ("BY ("BeiYing") MagneticSwitch platform"):
  https://github.com/PashOK7/HallJoy/blob/main/docs/current/RK68HE_HUBX_2026-10-02.md

> [!warning] Name clash
> chip-families.md (round 1) separates "Bytech BY (VID 372E, Geehy)" from "Sinowealth/BYK 贝盈 8051".
> BeiYing (贝盈) is in fact the name in the 372E tooling. The 372E boards are ARM (APM32F4, below). Whether
> the 8051 "BY Tech" Redragon boards (VID 258A) come from the same company doesn't matter for Soul: the 372E
> HE boards are ARM. [confirmed for 372E = ARM; company identity = guess]

### Chip: APM32F405/F407 class with the embedded HS PHY [new]

Evidence, all from static reading of the HERO 68 HE 0x0320 excerpt
(https://github.com/shizunavn/OpenAula/blob/main/src/keyboard/rgbFirmware0320.json):

| Check | Result | Meaning |
|---|---|---|
| Vector table at 0x08010000 | SP 0x20017240, reset 0x080101A9, **85 IRQ slots**. Non-default handlers: IRQ 1, 6–9, 18, 25, 40, 50, **67, 77** | STM32F4/APM32F4 vector layout: 18 = ADC, 25 = TIM1_UP, 50 = TIM5, 67 = OTG_FS, **77 = OTG_HS**. An APM32E103/F103 has about 60 IRQs, with USB at 19/20 |
| 32-bit literal pools | RCC 0x40023800 (+0x08/0x20/0x24/0x30/0x34/0x40/0x44/0x50/0x70/0x74), FLASH 0x40023C00 (+0x0C, +0x14), DMA1 0x40026000/10/88, DMA2 0x40026410/28, ADC 0x40012000/100/200/**308**, SPI3 0x40003C00/0C, GPIOA–E 0x40020000–0x40021000, TIM1/TIM8 0x40010000/0x40010400, OTG_HS 0x40040000/0800/0E00/1000, OTG_FS 0x50000800/0E00/1000, UID **0x1FFF7A10** | F4 map. 0x40012308 is ADC_CDR (multi-ADC mode). UID 0x1FFF7A10 is STM32F4/APM32F4. An AT32F405 has its UID at 0x1FFFF7E8 |
| USB init at 0x0801A600–0x0801A786 | Writes 0x3E6791FF to RCC+0x50 (AHB1LPENR). Takes the HS path when a mode byte ≥ 4. On the HS path: `[0x40040200] \|= 1`, `[0x40040204] \|= 1`, `[0x40040210] \|= 1`, `[0x40040224] \|= 7`, then NVIC IRQ 77. Otherwise the OTG_FS core at 0x50000000, IRQ 67 | Matches Geehy's HS2 PHY register block: USB_SWITCH@0, POWERON_CORE@4, OTG_SUSPENDM@0x10, then trim at 0x18–0x24. vsf: `phy_reg = USB_OTG_HS_BASE + 0x200`, `utmi_en = true` on APM32F407 |
| Flash sectors | Literals 0x0800C000 and 0x08020000. The image layout fits the F4 sector map: 0x08000000–0x08007FFF = sectors 0–1 (bootloader), 0x08008000 = sector 2 (KB header), 0x0800C000 = sector 3 (identity block the app reads), 0x08010000 = sector 4 (app), 0x08020000 = sector 5 | F4 16/64/128 KB sectors, not 2 KB pages |
| Settings | The `0x7C000 / 0x7E000` settings areas (HallJoy) are reached through an async read/write routine (0x08019050 + busy-poll 0x08012204) that uses SPI3 + DMA1 | Settings very likely sit in an **external SPI flash**, not at 0x0807C000 [guess]. This corrects round 1, which read them as internal-flash addresses |

Sources for the HS2 PHY identification:
- vsf `APM32F407/device.h` (`.phy_reg = (void *)(USB_OTG_HS_BASE + 0x200)`, `.utmi_en = true`):
  https://github.com/vsfteam/vsf/blob/master/source/hal/driver/Geehy/APM32F4/APM32F407/device.h
- vsf `common/usb/usb_common.c` (register order USB_SWITCH, POWERON_CORE, USB_PLL_EN, SHORT_5V_ENABLE,
  OTG_SUSPENDM, …, and the init sequence `USB_SWITCH=1; POWERON_CORE=1; OTG_SUSPENDM=1; … PLLICP_SEL=5`):
  https://github.com/vsfteam/vsf/blob/master/source/hal/driver/Geehy/APM32F4/common/usb/usb_common.c
- Geehy HID example for APM32F407 ("USBD_HID_HS2 for high-speed, because the embedded high-speed PHY,
  so the communication pins are mainly PB14 and PB15"):
  https://www.hackster.io/geehysemiconductor/apm32-chip-ep-01-hid-device-routines-for-usb-otg-sdk-7ce4f6
- 8K wired marketing (HERO 68 HE): https://www.funkykit.com/reviews/aula-hero-68-he-65-percent-gaming-keyboard-review/

F405 or F407: the vector table and peripherals are the same, so this can't be settled from code
[guess: APM32F405RG/VG, 1 MB; the F407 adds only Ethernet/DCMI]. RAM use reaches 0x20017240 (≥ 93 KB),
which fits both.

**Not an APM32F403.** An IPI package lists objects `DEVICE_GEEHY_403LCD` / `DEVICE_GEEHY_403Rec`
(`package0-FW_File_Confing.ini`). Keil lists the APM32F403 as a 120 MHz Cortex-M4, xB = 128 KB, which is too
small and has no HS PHY [guess]. "403" there is more likely a board/product code [guess]. Sources:
- https://github.com/PashOK7/HallJoy/blob/main/docs/research/ipi-firmware-20260914/package0-FW_File_Confing.ini
- https://www.keil.arm.com/devices/geehy-apm32f403rb/

### Hall front end (partial) [new, guess-level]

- **ADC:** ADC1/ADC2/ADC3 plus ADC_CDR (0x40012308) and DMA2 → multi-ADC simultaneous conversion. GPIO
  lines select the analog mux channels [likely]. Raw values come from a moving accumulator divided by 128
  or 192, depending on the build. Source: HallJoy `IPI_FIRMWARE_REVERSE_2026-09-14.md`, `firmware-audit.json`.
- **Matrix:** the firmware has 108 matrix slots.
- **Key index → channel:** the scan uses `(idx % 6 + 1) | (idx / 6) << 3` (seen at 0x0801D47A and 0x0801D572
  in 0x0320). That suggests 18 groups of 6 sensors, e.g. 6 ADC inputs × 18 mux states, or 18 muxes × 6
  [guess]. The exact pins need Ghidra on a full image (Soul HE can fetch one on the user's PC) or the key finder.
- **RGB:** WS2812-style, LED effects RE in OpenAula `docs/re-notes/RGB_V320_RE.md`. Not needed for a first port.

### Image format (`firmware.bin` inside each updater) [confirmed]

| Item | Value | Source |
|---|---|---|
| Container | SFX .exe (FURYCUBE: .zip → .exe) with an embedded ZIP holding `BY_UpgradeTool.exe`, `config.json`, `firmware.bin` | FURYCUBE README + `tools/Inspect-FurycubePackage.ps1`; HallJoy HERO84 note (ZIP at exe offset 1,218,153) |
| config.json | `upgrade_method: GEEHY_USB_V2`, `vid`/`pid` (normal-mode IDs), `pass` = 12-hex-digit UUID, `version` (BCD-ish, e.g. 0222), `packet_time`, `retry_cnt`, `test_mode`, `device_type` (`device_usb24g` for 2.4G models) plus a `dongles` list | HallJoy `ipi-firmware-20260914/package0-config.json` |
| File base | file offset 0 = **0x08008000** | OpenAula FIRMWARE_RE_0320_DISASM_NOTES.md; HallJoy firmware-audit.json (`base 0x8008000`, vector at file 0x8000) |
| Header tag | file 0x0000: `4B 42` "KB" + UUID (6 bytes, big-endian) + VID (LE) + PID (LE). Example `4b42 110000000006 2e37 5c10` | HallJoy extracted-images.json `bin_header` |
| More tags | variant byte of the `KB 11 00 00 00 00 XX` tag sits at file offsets **7, 16383, 16391 and 163832**. So the tags start at 0x0000, 0x3FF8, 0x4000 and ~0x27FF1, i.e. 0x08008000, 0x0800BFF8, **0x0800C000** (the identity block the app reads) and ~0x0802FFF1 (the **trailer**, at the end of a 160 KB window 0x08008000–0x0802FFFF) | FURYCUBE README "Pitfalls"; script logic; offsets → addresses are my arithmetic |
| App | vector table at 0x08010000 (file 0x8000). Code fills to about file 0x27FF0 | HallJoy, OpenAula |
| Size | 164,380–169,040 bytes. The last 540–5,200 bytes lie past 0x08030000 (resources) [guess] | HallJoy firmware-audit.json |
| Encryption / signature | **None.** Plain Thumb, readable vectors. Editing the header UUIDs (061 → 064) **booted and typed** on hardware | FURYCUBE README |
| Integrity checks known | (1) the UUID password must match the bootloader's UUID before erase; (2) at boot the bootloader checks the **trailer** tag: an edited trailer "didn't leave bootloader mode". No evidence of a CRC or signature over the code; one may exist [unknown] | FURYCUBE README |

URLs:
- https://github.com/M4vericksm/furycube-m68he-v2-firmware-fix (README.md, tools/Inspect-FurycubePackage.ps1)
- https://github.com/PashOK7/HallJoy/blob/main/docs/research/AULA_HERO84HE_FIRMWARE_2026-08-31.md
- https://github.com/shizunavn/OpenAula/blob/main/docs/re-notes/FIRMWARE_RE_0320_DISASM_NOTES.md

### Update protocol, as far as it is public

| Step | What is known | Source |
|---|---|---|
| Normal app | Vendor HID interface usage FF60:0061 (FF00:0001 on some IPI and 2.4G parts), report ID 09, 63-byte payload. Checksum: report ID + all 63 bytes sum to 0xFF | HallJoy HERO84 note; RK68 note |
| Enter update mode from software | Command **`7F AA 55`** (`enterBootloader`): `byte[0]=0x7F, byte[1]=0xAA, byte[2]=0x55`, checksum in byte 62. The app then resets (main loop resets when bit 24 of RAM word 0x20000050 is set; the USB-OUT handler also resets immediately on an OUT report whose first byte is 0x11) | OpenAula `docs/hub-aulacn-protocol.md` §3.1; reset paths from my disassembly of 0x0320 (0x0802024C, 0x0801A2DC) [new] |
| How the bootloader knows to stay | **Unknown.** Evidence: after a refused password the board stayed in 314B:03EC across unplugging, and an edited trailer also left it in the bootloader. So "stay" is persistent. Either a flash flag set before reset, or the app-valid trailer gets invalidated on entry [guess]. The RAM handoff mechanism isn't visible in the app excerpt | FURYCUBE README |
| Bootloader USB | **314B:03EC**, product "APM32 HID", manufacturer Geehy. Web driver and hub don't see it | FURYCUBE README |
| Host tool | `BY_UpgradeTool.exe` reads config.json, finds `vid:pid` (or the bootloader), sends the password, then writes. Log at `%USERPROFILE%\Documents\by_tool\up_tool_log_*.txt`. Log strings: `upgrade_send_verify_password failed/done`, `Task 1 failed`, `res.receive_data:` | FURYCUBE README, `tools/Get-VariantFromLog.ps1` |
| Password reply | `res.receive_data` holds `22 01 4B 42 11 00 00 00 00 XX …`: probably command 0x22, status 0x01, then the bootloader's stored "KB"+UUID [guess on field names] | FURYCUBE README |
| Password check | **Before erase.** A wrong UUID stops at 0% and erases nothing | FURYCUBE README |
| Erase / write / verify frames | **Not public.** No GitHub code search hit for GEEHY_USB_V2 beyond these notes (searched 2026-12-16) | gh code search |
| App area erased on entering update mode? | **No evidence it is.** The refused-password board was recovered by flashing, which proves nothing either way. The persistent stay-in-bootloader behaviour suggests at least the valid marker is cleared [guess] | — |
| Key combo / forced entry | None known ("holding Esc while plugging in … does not help") | FURYCUBE README |
| Downgrade | The tool asks "版本降级有风险，是否版本降级?" and allows it | FURYCUBE README |

### ROM fallback (open case)

APM32F4 system-memory **USB DFU 314B:0106** with BOOT0 high works with dfu-util. Readout protection uses the
RPROT option byte. These are round-1 facts:
- https://www.hackster.io/davidlauwei/apm32-uses-opensource-dfu-03384a
- https://kb.segger.com/Geehy_APM32F4xx

With the embedded PHY on PB14/PB15, ROM DFU probably comes up on the same USB connector [guess: Geehy
documents ROM DFU on the OTG_FS pins PA11/PA12 for STM32-like parts; check which pins these boards wire].
**If PA11/PA12 aren't wired, ROM DFU isn't reachable even with the case open, and SWD is the fallback.**

### Stock images: where they are

| Source | What | Source URL |
|---|---|---|
| `https://hubx.pro/api/v1/firmware/fetch?device_uuid=0x<UUID>&type=EXE&current_version=0x0000` | JSON list `{version, filename, path, hash_sum (MD5)}`. `path` = `https://hubx.pro/api/v1/file/fetch?object=<md5>`. The `0x` prefix is required. Downloads sometimes drop midway (check the MD5) | FURYCUBE README; HallJoy `ipi-firmware-20260914/*-official-request.json` |
| HallJoy's UUID sweep | 27 of the UUIDs 0x110000000000–7F and 0x120000000000–0F have images (24 packages fetched) | HallJoy RK68HE_HUBX note |
| AULA HUB | `https://hubapi.aulacn.com/user/EXE/getFile/<uuid or product>` → `https://app.aulacn.com/commonAssets/<file>.exe` (HERO_84_HE_V2.22.exe) | HallJoy HERO84 note |
| Vendor sites | FURYCUBE (cdn.shopify.com M35HE_V1.6…exe), IPI (keebforce.com zips), RK (rk.hubx.pro). AULA HERO web driver: the "online upgrade" button only downloads the EXE through `/api/v1/firmware/fetch` | HallJoy FURYCUBE_M35HE note; HallJoy `ipi-firmware-20260914/downloads.json`; OpenAula `public/vendor-tap/vendor/chunk-XspVCFTb.js`, `chunk-BYpESAhD.js` |
| Not published | RK68 HE (…02/…3C), RK-C60, R75 Pro, Akko TAC75 HE BY, IPI Flash75 (10F8/10F9): the API returns empty lists | HallJoy RK68HE_HUBX, AKKO_TAC75_HE_BY, IPI_FLASH75 notes |

### Per-model table: BY/Geehy platform

UUIDs are the 48-bit `82 01` identity, which equals the bootloader password. "Image public" means the hubx or
vendor updater is downloadable.

| Brand / model | Normal VID:PID | UUID(s) | Update VID:PID | Image public | Source |
|---|---|---|---|---|---|
| AULA HERO 68 HE | 372E:103E | 0x110000000003 | 314B:03EC [likely] | yes (V3.20, V3.23) | OpenAula; HallJoy HERO84 note |
| AULA HERO 84 HE | 372E:103E | 0x110000000005 (= decimal 18691697672197) | 314B:03EC [likely] | yes (V2.16, V2.22) | HallJoy HERO84 + FIRMWARE_TRIAGE notes |
| AULA HERO 99 HE | 372E:103E | 0x110000000012 / …3F | [likely] | yes (V1.4) | HallJoy |
| AULA HERO 68 MINI / Air / XS / JIS / MINI Air, HERO 75 HE / Air, HERO 87 HE, HERO 108 HE, WIN68HE Ultra | 372E:103E (8K receiver 372E:106C, 2.4G 372E:1000) | MINI …0F, Air …14 / 0x12000000000A, WIN68HE Ultra …15 | [likely] | some (HERO 68 Air, AULA 2827/2829SE/2836/2819/2837 in the hubx sweep) | aula.md; HallJoy RK68HE_HUBX |
| FURYCUBE M68HE v2 (ANSI / ISO-UK) | 372E:10A3 | …61 / …64 | **314B:03EC [confirmed]** | yes | FURYCUBE README |
| FURYCUBE M35HE | 372E:10A3 | …65 (PCB RX194) | 314B:03EC [likely] | yes (V1.6 on cdn.shopify.com) | HallJoy FURYCUBE_M35HE |
| "XPERT K850" (RX195 rebrand on …64) | 372E:10A3 | …64 | [likely] | yes (V1.6) | FURYCUBE README |
| IPI QBZ65 / AURORA65 / AURORA65W / RAIN65 | 372E:105C (+ dongle 372E:1000) | …10, …1F, …23, 0x120000000003 | [likely] | yes | HallJoy ipi_models.h, request JSONs |
| IPI QBZ75 / Aurora 75, Aurora75 PRO, G67, G75, G75 PRO, flash68 (KG18), TK52Y | 372E:105C / 106C | …13, …2C, …40, …06 … | [likely] | yes | same |
| IPI "+" revisions (AURORA65+, AURORA 75 PRO+, QBZ65+) | 372E:10E0 | …6A, …5D, …5B | [likely] | ? | HallJoy IPI_FLASH75 note |
| IPI Flash75 (Deep Ocean / Thunder V2) | 372E:10F8 / 10F9 | ? | [likely] | no | same |
| Royal Kludge RK68 HE / RK68 HE UK | 372E:10BF / 10C0 | …02 / …3C | [likely] | **no** | HallJoy RK68HE_HUBX |
| Royal Kludge RK-C60 / R75 Pro magnetic / RK_858 | 372E:1058, 1042 (also 093A:522C) / 1042 / 1043 | …01, …08 / …30 / ? | [likely] | RK_858 yes; others no | same |
| Redragon K709PLB, plus "M68Pro", "FR_7446", "KB901", "KG18+" (OEM names in the hubx sweep) | 372E:… | …24, …21, …0D … | [likely] | yes | same |
| Akko TAC75 HE (BY revision) | **38EE:0016** (Akko VID, not 372E) | ? | ? | no | HallJoy AKKO_TAC75_HE_BY |
| GravaStar K98 Pro | 372E:… | ? | [likely] | ? | round-1 aula.md (FURYCUBE repo lineage) |
| FURYCUBE M30HE | **19F5:FB28** | — | — | — | **not BY** (NuPhy-VID ODM). HallJoy FURYCUBE_M30HE_LOG |
| FURYCUBE M68HE v1 / M30HE v1 | — | — | — | — | "another chip" (FURYCUBE README) |

Source URLs (HallJoy files under https://github.com/PashOK7/HallJoy/blob/main/):
- `docs/current/RK68HE_HUBX_2026-10-02.md`
- `docs/current/FURYCUBE_M35HE_2026-10-07.md`
- `docs/current/AKKO_TAC75_HE_BY_2026-11-24.md`
- `docs/current/IPI_FLASH75_AULA_AG75_CORSAIR_K70MAX_2026-10-12.md`
- `docs/current/FURYCUBE_M30HE_LOG_2026-11-25.md`
- `src/HallJoyProject/HallJoy/generated/ipi_models.h`
- `src/HallJoyProject/HallJoy/addressed_analog_backend.cpp` (lines ~694–704: 105C/106C/10BF/10C0, and "any other 372E PID is asked for its BY UUID")

**Rule for any other brand** (Ajazz non-RY, Leobog, Darmoshark, Dareu, Machenike, GravaStar…): a vendor HID on
FF60:0061 or FF00:0001 that answers `82 01 00 01 00 06` with a `0x11…`/`0x12…` UUID is BY [confirmed rule,
HallJoy]. No public evidence ties Ajazz (non-RY), Leobog, Darmoshark, Dareu or Machenike to BY or W669. **Their
platform is unknown.** MCHOSE is its own "M HUB" platform (41E4/3837 VIDs, ARM and RISC-V boards; HallJoy
SUPPORTED_HARDWARE.md).

### Verdict for BY: case-free, effort S once the protocol is captured

What Soul needs:
1. **Target `soul-apm32-by`.** Reuse `fw/src/hardware/stm32f405xx` (HAL + TinyUSB dwc2 on OTG_HS, PB14/PB15).
   - Linker: vector table at **0x08010000**, code ≤ 0x0802FFF0 (128 KB; Soul V1 is 88 KB today).
   - The image file starts at 0x08008000 and carries:
     - the KB header (UUID + VID/PID) at 0x08008000;
     - the tags at 0x0800BFF8 and 0x0800C000;
     - the **trailer tag at ~0x0802FFF1**.

     All copied from the board's own stock file (UUID-specific). The cleanest route is to take sector 2–3
     bytes (file 0x0000–0x7FFF) and the trailer verbatim from the stock image for that UUID.
   - Settings: put libhmk's wear-levelled store in internal sectors **outside 0x08008000–0x0803FFFF**, e.g.
     the last 128 KB sector, after confirming the flash size. The bootloader's erase range is unknown
     [guess: 0x08008000 up to the image length]. Stock settings live in external SPI flash [guess], so
     going back to stock leaves Soul's settings untouched.
   - 8 kHz: add the HS2 PHY bring-up (`+0x200/+0x204/+0x210 = 1`, trim `+0x224 |= 7`, as the stock firmware
     does) and run dwc2 in high speed with the UTMI PHY. Ship full-speed 1 kHz first.
   - Must answer `09 7F AA 55` and reproduce the stock bootloader handoff, so BY_UpgradeTool and the
     vendor web driver can always take the board back. Copy it from a full stock image's 0x7F handler:
     find where the dispatcher at ~0x0801C42A routes 0x7F, and what it writes before the reset.
   - Dead-man rescue, as in MadLions V1 `board_rescue`: no USB within N s, or a fault → the same vendor
     bootloader handoff.
2. **Pin/ADC/mux map**: Ghidra a full stock image (scan init writes GPIO MODER/AFR, the ADC SQR registers
   and the mux-select GPIOs), or run Soul's key finder over the ADC1/2/3 inputs. The board is one design
   per UUID family, so each UUID needs its own map.
3. **Flasher in Soul HE (GEEHY_USB_V2)**: needs the frames. Cheapest way: the owner runs USBPcap while
   BY_UpgradeTool flashes the **same stock version** (safe: same image, password checked first). The
   alternative is a static read of BY_UpgradeTool.exe (a .NET or Qt binary? unknown). Until then Soul HE
   could wrap the vendor's own BY_UpgradeTool: write `config.json` (`pass` = UUID, `vid/pid`) next to a
   Soul `firmware.bin` and let the stock tool flash it. That works **only if** BY_UpgradeTool has no hidden
   checks beyond the UUID [guess, plausible given the header-edit test]. It also means shipping or running
   a vendor exe, which the owner must decide on.
4. **Way back to stock:** the board's UUID image from hubx (or the vendor page), flashed by BY_UpgradeTool
   or by Soul HE's own GEEHY flasher. The bootloader is never touched.
5. **Wireless BY boards** (device_usb24g, PixArt 8K dongle) would lose 2.4G under Soul. Wired only.

Risks:
- An image that passes the trailer check but hangs before USB has no known software way back. The only
  fallbacks are BOOT0 → ROM DFU or SWD with the case open. The dead-man switch is the mitigation.
- The first test must be on the owner's own board with its own UUID.

---

## Platform B: W669 / Witmod on 2E3C:C365

### Identity [confirmed]

- **Firmware string:** `W669,34,KB,<region>,<product>,V3.xx.xx`, e.g.
  `W669,34,KB,SI,SI2825KZHEARGB,V3.17.07`, `…,FR,7272BRHEXYXK673JCARGB,V3.18.01`.
- **USB / HID:** USB 2E3C:C365, vendor HID FF1B:0091, report ID 1 plus a 63-byte payload, IN endpoint 0x83.
- **Matrix:** logical 6 × 22 (132 positions).
- **Opcode dispatcher:** 39 entries covering 00..26. `0D` = identity CSV, `18` = key map, `21` = analog.
- **Image:** the updater holds a "raw 256 KiB Cortex-M image". Handlers at 0x080118C2 and 0x080180E2; RAM
  in use up to at least 0x2000E878.

Sources:
- https://github.com/PashOK7/HallJoy/blob/main/docs/protocols/AULA_WIN60HE_STANDARD_PROTOCOL.md
- https://github.com/PashOK7/HallJoy/blob/main/docs/research/REDRAGON_K673_SOFTWARE_STATIC_ANALYSIS_2026-08-10.md

### Vendor tooling [confirmed]

- **Redragon K673 installer.** Inno Setup, Authenticode-signed by **Ruilian Micro Technology (Shenzhen)**.
  Ships a Qt app plus:
  - `witmodSdk.dll`
  - `jl_firmware_upgrade_x86.dll` (JieLi: most likely for 2.4G/BT parts [guess])
  - `UpgradeAppTool.exe`

  Its Qt resources hold eight firmware images for other products and no K673 image. The vendor upload
  history lists several M484 products and **one W669 product**.
  Source: https://github.com/PashOK7/HallJoy/blob/main/docs/research/REDRAGON_K673_SOFTWARE_STATIC_ANALYSIS_2026-08-10.md
- **AULA (WIN 60/68 HE Standard, KP-TE153).** An Authenticode-signed updater exe holding the raw image. The
  web driver hed.aulacn.com sends **no** flash commands (round 1, aula.md).
- **Witmod SDK.** `FirmwareUpgrade` (0x10006d40 in the IROK copy of witmodSdk.dll) reads a **local file**
  via fopen/fread. There is no download endpoint. "Bootloader and application have different layouts; the
  app vector sits at 0x2000" (that is the M484 build).
  Source: https://github.com/PashOK7/HallJoy/blob/main/docs/research/IROK_WITMOD_OFFLINE_CLOSURE_2026-09-13.md
- **iLLumiPC WebHID** (https://www.illumipc.com/). It publishes `device.json` and `firmware.json`, but has
  no K673 image. Whether it can flash over WebHID: **unknown** (HallJoy recorded only catalog and protocol
  facts).
  Source: Redragon download page https://redragonshop.com/blogs/product-download/fizz-k617-he-magnetic-hall-effect-keyboard

### Chip [likely Artery AT32, part guessed]

- **0x2E3C is Artery's USB VID.** The AT32 ROM DFU enumerates as 2E3C:DF11 (round 1).
- **Witmod uses the MCU maker's VID on its other family:** "M484" boards enumerate on Nuvoton's 0416:7372,
  and their SDK `nucNum` field is "M484 XXX". By the same convention, W669 on Artery's VID points to an
  AT32 part [guess, strengthened]. Source: HallJoy IROK_WITMOD_OFFLINE_CLOSURE (table nucNum/hidName).
- **Image size:** a 256 KiB image plus 8K wired marketing (K673 HE "8K") fit an **AT32F405 (256 KB, OTG_HS
  with on-chip HS PHY)** [guess]. Sources:
  - https://www.buildcores.com/products/Keyboard/2yb1o70j5/Redragon-K673-HE-Rapid-Trigger-Gaming-Keyboard%2C-81-Keys-8K-Wired-Mechanical-Keyboard-w%2FNext-Gen-UltraMag-100%25-POM-Silky-Magnetic-Switch%2C-Dual-Module-Floating-Structure-Design%2C-5-Layer-Noise-Dampening
  - round-1 chip-families.md
- **"256 KiB raw" with code at 0x0801xxxx** suggests the file is a **full-chip image from 0x08000000**
  (bootloader + app), or an app at 0x08010000 padded to 256 KiB [unknown]. If it is the full chip and the
  updater writes all of it, the vendor IAP may itself be in RAM or ROM [guess].
- **Hall front end.** Gadgetoid opened a Redragon K617M Fizz (black): "The hall-effect sensors seem to be
  driven by a row/col scanning setup … not an ADC multiplexer in sight". That is a column-powered,
  row-ADC design like MadLions V1. Which K617 revision that is (W669 `7153…` or another) is not confirmed.
  Source: https://gadgetoid.com/2025/11/03/redragon-fizz-black-k617m-60-hall-effect-mechanical-keyboard

**How to settle the chip with no hardware:** run Soul HE's planned "fingerprint" over the 256 KiB image
extracted from the AULA WIN 60 HE updater, or from a Redragon installer's Qt resources, on the user's PC.

| Result | Meaning |
|---|---|
| UID literal 0x1FFFF7E8, CRM 0x40023800 + OTGHS 0x40040000, and no `+0x200` HS2 writes | AT32F405 |
| 0x1FFF7A10 + HS2 writes | Geehy |
| Vector count 85 + OTGHS IRQ 77 | fits both, so it doesn't decide |

### Update protocol: not public

- **Entry, frames, checks:** no public source documents the IAP entry opcode (not among the documented
  0D/18/21), the bootloader VID:PID, the frame format, CRCs or signature checks.
- **App erase on entry:** unknown.
- **Image signing:** the Authenticode signature covers only the exe. The image inside is described as
  "raw", i.e. plain [confirmed plain; device-side checks unknown].

### Per-model table: W669 platform (all 2E3C:C365, FF1B:0091)

| Brand / model | Firmware product string(s) | Image public | Source |
|---|---|---|---|
| AULA WIN 60 HE Standard | SI2825HEARGB, SI2825KZHEARGB, SI2825KRT12HEARGB, SI2825KR-AHEARGB | AULA signed updater (via hubapi/app.aulacn.com, not mirrored) | HallJoy identities.h, protocol doc |
| AULA WIN 68 HE Standard | SI2828HEARGB, SI2828KZHEARGB | same | same |
| AULA KP-TE153 (ISO) | SI2851UKKZHEARGB | same | same |
| Redragon K673 HE (K673RGB-M, K673WB-RGB-M) | 7272USHEXYXK673JCARGB, 7272UKHEXYXBJCARGB, 7272BRHEXYXK673JCARGB | **no** | HallJoy K673 note |
| Redragon K686 HE (K686BG-RGB-M, K686RGB-M) | 7431USHEXYXK686JCARGB, 7431BRHEXYXJCARGB, 7431UKHEXYXBJCARGB | ? | HallJoy SUPPORTED_HARDWARE.md |
| Redragon K617 HE | 7153USHEXYXCPARGB | ? | HallJoy identities.h |
| Redragon K552-M Kumara RT Magnetic | 7295USHEXYXJCARGB, 7295UKHEXYXK552JCARGB, 7295UKHEXYXXK552JCARGB, 7295BRHEXYXK552JCARGB | ? | same |
| Redragon VATA K580 HE, Dharma K556 HE, K683WB FIDD, K745 Antonium HE, K753 Venom HE | not checked | ? | redragonshop download pages exist |
| IROK ND75 / MU68 / NA87 (Witmod "M484", **0416:7372**) | M484,01,KB,ABT,X86HERGB … | IROK `ND75_Firmware_Upgrade_V12.exe` (s.joyway.net) | **same firmware house, different chip (Nuvoton)**: HallJoy IROK notes |

HallJoy identities: https://github.com/PashOK7/HallJoy/blob/main/src/HallJoyProject/HallJoy/generated/layout_pipeline/identities.h

### Verdict for W669: open case once today. Case-free needs one more RE step

- **Open case once.**
  - If the chip is an AT32F405: BOOT0 → **2E3C:DF11** ROM DFU → the existing `soul-at32` build plus the key
    finder (round-1 chip-families §7; Soul HE already has this route for RongYuan).
  - First make a **full-chip read-back** (ROM DFU upload), unless FAP read protection is set. If FAP is set,
    lifting it mass-erases the chip and the way back is only the vendor's raw image. Check whether the
    vendor 256 KiB file is full-chip. If it is, it restores the board, bootloader included.
- **Case-free (later).** Statically RE `witmodSdk.dll!FirmwareUpgrade` and `UpgradeAppTool.exe` from the
  user's own AULA or Redragon install (read, don't run), then do one USBPcap of a same-version reflash. If
  the device side checks only a CRC and not a signature, Soul HE can send a Soul image through the Witmod
  IAP, keeping the Witmod bootloader and linking Soul at the app vector.
- **Way back to stock.**
  - AULA models: the signed updater (public via AULA HUB).
  - Redragon models: no public image found, so a W669 Redragon owner must read back the stock flash
    (ROM DFU) before installing Soul, or must not install.

---

## What to build, in order

1. **BY first:**
   - Capture GEEHY_USB_V2 once (owner PC, same-version stock reflash).
   - Write the Soul HE flasher.
   - Add the `soul-apm32-by` target (Soul V1 HAL, origin 0x08010000, KB header and trailer taken from the
     board's stock file, 0x7F handoff, dead-man).
   - Start with **AULA HERO 68 HE (…03)** or **FURYCUBE M68HE v2 (…61)**: the most public images and the
     best-documented recovery.
2. **BY coverage:** profiles per UUID (pin map per PCB). RK68 HE, IPI, FURYCUBE M35HE, AULA HERO line,
   Redragon K709PLB.
3. **Fingerprint step in Soul HE.** Settles the W669 chip from the AULA WIN 60 HE updater image on the
   user's PC (AT32F405 vs other).
4. **W669 open-case-once route** via AT32 ROM DFU, only if the fingerprint says AT32. Do the read-back first.
5. **W669 case-free:** a static RE of witmodSdk.dll FirmwareUpgrade. Lower priority.

## Corrections to round 1

- chip-families.md §1 guessed "APM32E103xE (Cortex-M3)" from the settings addresses. **Wrong.**
  - The image is APM32F4 (F405/F407 class) with the embedded HS PHY.
  - The 0x7C000/0x7E000 settings are reached through SPI3 + DMA, so they are very likely external flash
    [guess], not internal 0x0807C000.
  - Effort is **S**, not M.
- The FURYCUBE "offsets 7, 16383, 16391, 163832" are offsets of the **variant byte**, not the starts of the
  tags. The tag starts are 0, 0x3FF8, 0x4000 and about 0x27FF1. The header tag also carries VID/PID (LE)
  after the UUID.

## Not reachable from this sandbox (proxy 403)

hubx.pro, keebforce.com, cdn.shopify.com, *.aulacn.com. Downloading these on the user's PC (Soul HE already
reaches vendor CDNs) gives:
- full BY images, which settle the 0x7F handoff and the pin maps;
- the W669 256 KiB image, which settles the chip;
- BY_UpgradeTool.exe, which can be read statically for the GEEHY_USB_V2 frames.
