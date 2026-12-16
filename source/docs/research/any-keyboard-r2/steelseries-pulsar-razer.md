# Round 2: verifying the SteelSeries / Pulsar / Razer "maybe" routes (2026-12-16)

Goal: can Soul be installed **without opening the case** on these boards? Public sources only. Nothing was
run on hardware; no vendor binary was executed. `[guess]` marks inference. "Not public" = no source found,
not proof of impossibility. This round deepens the three "maybe" rows and Corsair from
`any-keyboard-2026-12-16/big-brands.md`.

Verdict scale per model: **case-free** / **open case once** / **impossible** (through the updater today).

---

## 1. SteelSeries Apex Pro TKL 2023 / Gen 3 / 2024 family

### Verdict: best big-brand candidate — case-free install is *plausible but still unverified*. A Soul port needs an STM32-class port + a hardware-confirmed capture of the GG firmware-update (bootloader) sequence.

**MCU (exact part still not in any public PCB photo / FCC I could find).** No teardown, FCC internal-photo set,
or review names the chip for the TKL 2023/Gen 3. What is derivable from the stock image that ships inside GG
(`firmware-apex-pro-tkl-1.19.7.bin`, static analysis in steelseriesgg-rs):
- Raw **ARM Cortex-M Thumb** image, **unencrypted, no container, no header** (0x17000 = ~94 KB).
- Load base **0x08009000**; ~36 KB reserved below it for the bootloader + a 336-byte CRC-protected settings
  page at flash offset 0x08008800. App occupies 0x08009000–0x08020000, i.e. total flash use = 128 KB.
- Reset vector SP = **0x2000a000** → ~40 KB RAM top.
- `[guess]` STM32L4-class (128 KB flash / 40 KB RAM) — exactly the profile of the **Apex Pro Mini (wired),
  which is a confirmed STM32L412RB** [big-brands R12], so the TKL 2023 is very likely the same STM32L4 family.
- Source: https://github.com/Ven0m0/steelseriesgg-rs `docs/development/firmware-notes.md` (load base, SP,
  image sizes, 46 vector entries).

**OmniPoint Hall front end.** SteelSeries calls OmniPoint "magnetic sensors to detect the position of a
keystroke at all times" (they avoid the words "Hall effect", but that is what a magnetic linear switch is).
Crucially, the TKL 2023 stock image is a **single MCU firmware** — there is **no separate analog/sensor chip**
in it (unlike Razer's two-chip design, and unlike the Apex Pro Mini *Wireless* which has a separate STM32G0
scanner). So the Hall sensors are read directly by the main MCU's ADC `[guess, strongly supported: one image,
one MCU]`. This makes a Soul port **cleaner than Razer's** — no encrypted helper chip to reverse-engineer.
Sources: https://steelseries.com/blog/omnipoint-2-next-step-adjustable-switches-847 ;
steelseriesgg-rs firmware-notes (single image).

**Where GG gets firmware + file format.** GG ships 313 `.bin` files under
`C:\Program Files\SteelSeries\GG\apps\engine\firmware\<id>\`. The Apex Pro TKL 2023 (id 272111144) image is
"not a compressed or encrypted format" — a flat raw Thumb image. Gen 1 boards use a `a5 a5 01 00` flat
container of `keyboard-app.bin` + `lighting-app.bin` (also plaintext). Source: steelseriesgg-rs
`firmware-notes.md`.

**Bootloader & update transport.** Each keyboard has **bootloader PID = app PID + 1** (TKL 2023 app 0x1628 /
boot **0x1629**; 2024 0x1642/0x1643; Cyber/Steel 0x1660,0x1662 / 0x1661,0x1663). The transport is **`SSFWFIZZ`**,
parameters `pid 0x1628, bootloader pid 0x1629, fs id 0x01, fs file 0x02`. Source: steelseriesgg-rs
`docs/development/gg-keyboard-apis.md`.

**CRC vs signature — the decisive finding.** The `SSFWFIZZ` transport is the same **`com.steelseries.fizz`**
protocol implemented in the **fwupd SteelSeries plugin** (open source). I read the fwupd source directly:
- `plugins/steelseries/fu-steelseries-fizz-hid.c` and `fu-steelseries-fizz.c` set
  **`FWUPD_DEVICE_FLAG_UNSIGNED_PAYLOAD`** on the device — fwupd explicitly declares the firmware payload is
  **not signed**.
- Firmware integrity is a plain **CRC32** (`fu_input_stream_compute_crc32`, `FU_CRC_KIND_B32_STANDARD`) over
  the image minus a trailing 4-byte checksum (`fu-steelseries-firmware.c`); it can even be bypassed with
  `FU_FIRMWARE_PARSE_FLAG_IGNORE_CHECKSUM`.
- The write flow (`fu_steelseries_fizz_write_firmware_fs`) is: **erase file (cmd `ERASE_FILE`) → write chunks
  → ask the device for its CRC32 (`FILE_CRC32`, calculated vs stored) → on mismatch only `g_warning(...)`,
  which is non-fatal.** There is **no signature step anywhere** in the plugin.
- Source (read via raw.githubusercontent, API blocked):
  https://raw.githubusercontent.com/fwupd/fwupd/main/plugins/steelseries/fu-steelseries-fizz.c ,
  `.../fu-steelseries-fizz-hid.c` , `.../fu-steelseries-firmware.c` ;
  plugin overview: https://fwupd.github.io/libfwupdplugin/steelseries-README.html

**Important caveat (do not overstate).** The fwupd fizz plugin targets SteelSeries **mice / headsets /
dongles**, writing a file into a running device's filesystem — **not keyboards, and not the separate
bootloader PID**. The *keyboard* firmware-update sequence (through boot PID 0x1629) has **never been
hardware-confirmed or reverse-engineered**: steelseriesgg-rs states plainly "A firmware update is out of scope
for ssgg and stays that way until a hardware-confirmed sequence exists." So:
- Proven: the fizz **protocol family** that SteelSeries keyboards use has **no cryptographic signature**, only
  CRC32, and CRC failure is treated as a warning on the mouse path.
- Unproven: whether the keyboard's **0x1629 bootloader** itself verifies a signature / model tag before it
  accepts or jumps to an app image. This is the single open question that decides case-free viability.

**Was edited firmware ever flashed to a SteelSeries *keyboard*?** No public evidence. All community custom
firmware on SteelSeries keyboards **replaces the MCU over SWD** (opens/keycap-off), not the GG bootloader:
- Zephyr board port for the Apex Pro Mini (wired, STM32L412RB) — SWD header under the space bar.
  https://docs.zephyrproject.org/latest/boards/steelseries/apex_pro_mini/doc/index.html
- `Ripthulhu/steelseries-apex-pro-mini-wl-zmk` — ZMK on the Apex Pro Mini **Wireless**, replaces only the
  nRF52833, keeps the STM32G0 scanner on stock firmware + calibration; first install via Nordic SWD pads.
  (big-brands R13). This "keep the scanner, replace the main chip" pattern is the model for any 2-chip board.
- `steelpatcher` (CRC32-only, no signature) is a **mouse** patcher, not a keyboard one.
  https://github.com/hurryman2212/steelpatcher

**What Soul would need (TKL 2023 / Gen 3):**
1. A USB capture of one real GG firmware update on boot PID 0x1629 (the `SSFWFIZZ` erase/write/CRC sequence) —
   the one missing hardware-confirmed piece.
2. Confirm the exact MCU from a PCB photo/FCC (`[guess]` STM32L4).
3. An STM32 chip port of libhmk/Soul for that part; Hall read on the MCU ADC (no helper chip to RE).
4. Reuse GG as the restore path — but only while the 0x1629 bootloader is left intact. If the bootloader turns
   out to verify a signature, case-free is dead and it becomes an SWD (open-case) job like the Mini.
- Losses until drivers exist: OLED screen, wireless variants (Nordic + STM32G0 two-chip), 8 kHz on wireless.

---

## 2. Pulsar PCMK 2 HE (and Pulsar/Lamzu/ATK UF2 boards)

### Verdict: most promising *case-free* route by mechanism, but under-documented. Chip not public; stock `.uf2` could not be retrieved; UF2 loader is almost certainly in protected flash and almost certainly checks only the UF2 magic + family id `[guess, grounded in how UF2 works]`.

**Update flow (confirmed from Pulsar's own support article).** Bibimbap WebDRV → **Settings > Update** makes the
board mount a USB mass-storage drive named **`PULSARUF2`**; the user downloads a **`.uf2`** from the Pulsar
Download Center and copies it to the drive; it "will automatically boot, and the update will complete."
Warnings: do not rename the file, do not delete files on the drive. This is a textbook **UF2 drag-and-drop**
bootloader. Source: https://support.pulsar.gg/hc/en-us/articles/58620396369177

**Chip / UF2 family id.** **Not public.** No teardown (LTT Labs, TechPowerUp) names the MCU; the spec sheet
and product pages list only "Magnetic (Gateron x Pulsar)" switches and 8000 Hz wired. I could not retrieve a
stock `.uf2` — Pulsar's download page is a JS app that exposes no direct file URLs, and the files appear to be
served inside the WebDRV app / behind a CDN. So I could **not** read the UF2 family id (which would name the
chip family) or its base address. Sources: https://www.lttlabs.com/products/keyboards/pulsar-pcmk-2-he-tkl ;
https://us.pulsar.gg/cdn/shop/files/Specification_Pulsar_PCMK_2HE_TKL_JIS.pdf ; https://pulsar.gg/pages/download
- `[guess]` An ARM part with native USB + a UF2 ROM/second-stage loader. Common hosts for a renamed UF2 drive
  are RP2040/RP2350 (family 0xe48bff56 / 0xe48bff59, drive normally `RPI-RP2`), or any chip running TinyUF2
  (SAMD, nRF, STM32, etc.). The custom `PULSARUF2` label means they renamed it, which both RP2040's bootrom and
  TinyUF2 support. Not confirmed.

**Does the UF2 loader check anything / is it in protected flash?** No Pulsar-specific source. Generically and
reliably true of UF2 loaders `[guess]`:
- A UF2 block is validated on **two magic words (0x0A324655, 0x9E5D5157)** and the **32-bit family id**; blocks
  whose family id does not match are **ignored** (not flashed), which is the loader's only "check." There is
  **no signature check** in reference UF2 (Microsoft/Adafruit) or in the RP2040 bootrom.
- The loader lives in **boot ROM (RP2040/RP2350)** or in a **write-protected flash region** that a normal
  `.uf2` cannot address, so dragging a foreign `.uf2` cannot overwrite the loader — the board always comes back
  by copying Pulsar's `.uf2`. Sources: https://github.com/microsoft/uf2 (format + family-id table);
  https://formats.kaitai.io/uf2/ ; https://www.raspberrypi.com/documentation/microcontrollers/silicon.html
  (RP2040 bootrom USB mass-storage UF2).

**What Soul would need:** one board + the stock `.uf2` (to read its family id → chip family, and its target
base address), then a chip port for that family and a Soul build packaged as a `.uf2` with the matching family
id. If the chip is RP2040/RP2350 this is the easiest of all three brands (RP2 is well supported). Restore =
copy Pulsar's `.uf2`. **Case-free, no case opening at all, if the loader behaves like standard UF2 (expected).**
Blocker to a firm verdict: get the stock `.uf2`.

---

## 3. Razer Huntsman V3 Pro family

### Verdict: impossible as a clean case-free product today. In theory case-free through Razer's own bootloader, but it needs an LPC55 port that does not exist, RE of an encrypted analog chip, carries a confirmed brick-on-wrong-command hazard, and the bootloader's signature check is unverified. Research project; SWD (open case) for development.

**Main chip + analog front end.** Confirmed from Razer's own updater (static analysis, qmk-razer):
- Main MCU: **NXP LPC55xx (Cortex-M33), most likely LPC5528-class** — MCUXpresso SDK 2.8.2 strings, LPC55-only
  peripherals (ANACTRL 0x40013000, PMC 0x40020000, FLASH ctrl 0x40034000, **USB HS PHY 0x40038000**, USB1 HS
  device 0x40094000 → the 8 kHz polling), 60 IRQs. The app is linked to **run from SRAM at 0x20000000**
  (128 KB image), copied there from flash by Razer's bootloader. (TKL full-size: Quasarzone review names
  **LPC5528JBD64** — big-brands R3.) Source:
  https://github.com/Almo7aya/qmk-razer `huntsman-v3-pro-mini/NOTES.md`.
- Analog switches read by a **separate chip** running **encrypted** firmware:
  `Talia_T1_60%_7203_App_FW_v2.1.0_*.enc` (37 KB, entropy 6.07 b/byte, AES-ECB-like padding), updated through
  the keyboard by `Ry_Online_Update_Dll_ouput_v1.0.1.dll` (vendor "TaliaT1SeriesFirmwareUpdater",
  `encryption_en`). `[guess]` RongYuan RY7203-class (the family DrunkDeer uses). The NXP firmware drives it over
  FLEXCOMM SPI/I2C + DMA; that link is **not reverse-engineered**. Same NOTES.md.

**Razer's updater (Synapse firmware updater .exe) format + signing.** Fully documented from the Huntsman Mini
updater, same `CustomerFWU2Point5` framework the V3 Pro family uses:
- `*_FirmwareUpdater_*.exe` = a .NET front-end (`CustomerFWU2Point5.exe`) + native back-end (`FWUpdaterDLL.dll`);
  the V3 Pro Mini one is Authenticode-signed "Razer USA Ltd." (that signs the *installer*, not the payload).
- Main firmware payload: **plaintext Intel HEX**, no encryption, **no signature, no CRC command** — the updater
  verifies by **byte-for-byte read-back**. "whether the bootloader checks anything is unknown."
- Source: https://github.com/Almo7aya/qmk-razer `huntsman-mini/docs/razer_bootloader_protocol.md`,
  `huntsman-v3-pro-mini/NOTES.md`.

**Bootloader protocol (= PID+... no; a fixed bootloader PID).** App-mode `1532:02B0` (V3 Pro Mini) / TKL 02A7
etc.; the bootloader is a shared **`1532:110E`, HID, BLVER 2.0** (filtered by bcdDevice = the app PID). Transport
= HID feature reports, 91-byte buffer, byte 88 = XOR of bytes 2..87. Commands:
- enter bootloader (app): class `0x00` cmd `0x04` args `01 00` (app writes magic `0xAAAAAAAA` to `0x20007FFC`
  then `NVIC_SystemReset`).
- `0x10/0x80` identify · `0x10/0x01` erase (start,end BE32) · `0x10/0x02` write (len,addr,data; 64-byte chunks)
  · `0x10/0x83` read · `0x10/0x05` exit/run app.
- Recovery: if the app is erased/broken the device stays in `110E` and the official updater re-flashes
  directly — so **Razer's own updater is a recovery path while the bootloader is intact**.

**The brick command — avoid.** Confirmed on hardware (Huntsman Mini): sending the **`0x10/0x83` read command
without a preceding erase/write in the same session** made the bootloader drop off USB and **zero its own
vector table + the last 11 pages of its 16 KB region** — board dead, recoverable only by SWD. The V3 Pro Mini's
`110E` BLVER 2.0 is the same family, "so assume the same dangerous read command." The safe order is
erase → write → (read only to verify, after writing) → exit, which is exactly what the official updater does.

**Is there any safe route?** Only in theory, and not clean:
- A case-free path would drive Razer's `110E` bootloader directly (erase/write/exit, never a bare `0x10/0x83`)
  with a plaintext image — *if* the bootloader accepts a foreign image (signature check **unverified**; the
  updater doesn't sign, but the bootloader binary was never obtained).
- Even then Soul needs (a) an **LPC55 chip port that does not exist** in libhmk/QMK/ChibiOS (new HAL: PMC/clocks,
  IOCON/GPIO, USB1 HS IP3511 device, FLEXCOMM, DMA); (b) **RE of the encrypted Talia analog chip link** (keep it
  on Razer firmware, speak its SPI/I2C protocol); (c) the case open at least once to check **LPC55 CMPA/CFPA**,
  which can permanently disable SWD + ISP.
- Losses: 8 kHz until USB HS works, Razer analog/gamepad modes.

---

## 4. Corsair K70 MAX / K65 Plus (the "also")

### Verdict: no data → treat as impossible today. Chips obscured on purpose; no public RE of the update format or signing.

- **K70 MAX (MGX):** MCU **not public**. Tom's Hardware only says the AXON engine uses "a special
  microcontroller with 8MB of storage." Updates via iCUE or Corsair's browser Firmware Update Utility; no public
  RE of format or signing. https://www.tomshardware.com/reviews/corsair-k70-max-rgb ;
  https://corsair.com/explorer/gamer/accessories/corsair-firmware-update-utility-everything-you-need-to-know
- **K65 Plus Wireless:** TechPowerUp says Corsair "has decided to make it hard to identify the primary
  microcontroller"; the reviewer only recognised a **Nordic nRF52810** (BT 5.4 / 2.4 GHz SoC) — i.e. the radio,
  main MCU still unidentified. https://techpowerup.com/review/corsair-k65-plus-wireless-mechanical-keyboard/4.html
- No public teardown or update-capture → cannot assess case-free viability. Needs a PCB photo + an iCUE update
  capture before it moves off "impossible/unknown."

---

## Cross-model summary

| Model | Case-free verdict | Signature/encryption on the firmware? | Key blocker |
|---|---|---|---|
| **SteelSeries Apex Pro TKL 2023 / Gen 3 / 2024** | **plausible, unverified** (best candidate) | Payload: **none** (fwupd flags fizz `UNSIGNED_PAYLOAD`, CRC32 only). Bootloader 0x1629 check **unverified** | Hardware-confirm the 0x1629 `SSFWFIZZ` update sequence; confirm MCU (`[guess]` STM32L4); build STM32 port. Single MCU reads Hall on ADC — no helper chip |
| **Pulsar PCMK 2 HE** | **case-free (expected)** by UF2 mechanism | UF2: family-id check only, **no signature** `[guess, standard UF2]`; loader in protected ROM/flash | Chip + stock `.uf2` not public — get the `.uf2` to read family id/base |
| **Razer Huntsman V3 Pro (TKL/full/Mini)** | **impossible as a product** (case-free only in theory) | Main fw: plaintext HEX, no sig/CRC in updater; **bootloader check unverified**. Analog chip fw: **encrypted** | No LPC55 port exists; encrypted Talia analog chip; brick-on-`0x10/0x83` hazard; CMPA lock unknown until opened |
| **Corsair K70 MAX / K65 Plus** | **impossible / unknown** | Not public | MCU obscured; no public RE of iCUE update or signing |

## Sources (this round, read directly)
- fwupd SteelSeries plugin source (CRC32-only, `UNSIGNED_PAYLOAD`): raw.githubusercontent.com/fwupd/fwupd/main/plugins/steelseries/fu-steelseries-fizz.c, .../fu-steelseries-fizz-hid.c, .../fu-steelseries-firmware.c ; overview https://fwupd.github.io/libfwupdplugin/steelseries-README.html
- steelseriesgg-rs `docs/development/firmware-notes.md` and `docs/development/gg-keyboard-apis.md` — https://github.com/Ven0m0/steelseriesgg-rs
- Zephyr Apex Pro Mini board — https://docs.zephyrproject.org/latest/boards/steelseries/apex_pro_mini/doc/index.html ; ZMK Apex Pro Mini WL — https://github.com/Ripthulhu/steelseries-apex-pro-mini-wl-zmk ; steelpatcher (mouse) — https://github.com/hurryman2212/steelpatcher
- SteelSeries OmniPoint 2.0 — https://steelseries.com/blog/omnipoint-2-next-step-adjustable-switches-847
- Pulsar PCMK 2 HE firmware update — https://support.pulsar.gg/hc/en-us/articles/58620396369177 ; download page https://pulsar.gg/pages/download ; spec https://us.pulsar.gg/cdn/shop/files/Specification_Pulsar_PCMK_2HE_TKL_JIS.pdf ; LTT Labs https://www.lttlabs.com/products/keyboards/pulsar-pcmk-2-he-tkl
- UF2 format + family ids — https://github.com/microsoft/uf2 ; https://formats.kaitai.io/uf2/ ; RP2040 bootrom — https://www.raspberrypi.com/documentation/microcontrollers/silicon.html
- qmk-razer bootloader protocol + V3 Pro Mini notes — https://github.com/Almo7aya/qmk-razer (`huntsman-mini/docs/razer_bootloader_protocol.md`, `huntsman-v3-pro-mini/NOTES.md`)
- Corsair — https://www.tomshardware.com/reviews/corsair-k70-max-rgb ; https://techpowerup.com/review/corsair-k65-plus-wireless-mechanical-keyboard/4.html ; https://corsair.com/explorer/gamer/accessories/corsair-firmware-update-utility-everything-you-need-to-know

### Could not obtain (limits)
- A stock Pulsar `.uf2` (download page is a JS app, no direct URLs) → UF2 family id / target base unconfirmed.
- Exact SteelSeries Apex Pro TKL 2023 MCU part (no FCC internal photos / teardown found) → derived flash/RAM only.
- GitHub API is blocked in this session; all repo files were read via raw.githubusercontent.com over curl.
