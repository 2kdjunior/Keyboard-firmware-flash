# Getting into an update mode without opening the case: every software route

Research agent "update-mode entry", round 2, 2026-12-16. Desk research only. Nothing was run on
any keyboard, chip or probe, no downloaded binary was run, and nobody was contacted.

Read first: `research/any-keyboard-2026-12-16/universal-route.md`, `chip-families.md`,
`soul68/docs/CASE-FREE.md`, `soul68/docs/research/case-free-install.md`, and the drivers
`app/flasher.mjs`, `app/casefree.mjs`, `app/dfu.mjs` plus the branch drivers
`/tmp/wt3/app-wooting/app/wooting.mjs`, `/tmp/wt3/app-nuphy/app/nuphy.mjs`,
`/tmp/wt3/app-keychron/app/dfu.mjs`.

Marks:
- **[guess]** = my inference, not checked.
- **[likely]** = strongly suggested by a source but not stated outright.
- **[Sn]** = numbered source at the end.
- **(local)** = fact from this project's own earlier research or code.

Two pages could not be read because the fetch service hit its rate limit on github.com
(it was a service limit, not a refusal by GitHub):
- `openwch/arduino_core_ch32` issue 297. Only its title is used, from a search result.
- The `svumo/DrunkDeer-Control` v2.7.1-beta.2 release notes.

---

## 0. The short answer

There are seven kinds of way into a writable state. From best to worst, judged by "can the
user always get back without a screwdriver":

| # | Kind | Who runs the entry code | Survives a broken app? | Examples |
|---|---|---|---|---|
| E1 | **Key held at plug-in, checked by a bootloader that is never rewritten** | maker's bootloader | **yes** | Wooting (Pause + Right arrow / Fn + Backspace) |
| E2 | **Auto-fallback: the bootloader or ROM stays in update mode when the app is invalid** | bootloader / ROM | **yes**, but only if "invalid" is detected | RongYuan (header gone), NuPhy (flag / marker), Wooting (upload started), Bytech (trailer tag), LPC55 ROM (no valid image), STM32F0/L0/G0 "empty check" |
| E3 | **Hardware button reachable without opening the case** | ROM | **yes** | Keychron / Lemokey HE reset button under the spacebar keycap → ST ROM DFU |
| E4 | **Command to the stock firmware over HID** | the stock app | no: needs a working app | MadLions `96 96 96 98`, RongYuan `C5 3A` + `7F 55 AA 55 AA`, NuPhy `55 06 …`, Wooting cmd 2, Bytech `7F AA 55`, ATK ARBITER `51 00 AA BB`, Sonix "reboot to bootloader", Sinowealth ISP switch, VIA `0x0B` |
| E5 | **Key held at plug-in, checked by the app** (QMK bootmagic) | the app | no | Keychron Esc, any QMK board, Corsair Esc reset [guess on what it does] |
| E6 | **Software jump into the chip's ROM loader** | the app (must cooperate) | no | STM32 / AT32 / APM32 / GD32 system memory, LPC55 `runBootloader`, HPM `rom_enter_bootloader`, CH32V003 MODE bit, Nuvoton `ISPCTL.BS` |
| E7 | BOOT pin / ISP pin / debug probe | hardware | yes | everything else: case open |

**What this means for Soul.** E6 always needs the running firmware's help. So the way to reach a
chip's ROM without the case is:

1. Get Soul on once, through an E1-E4 maker route.
2. From then on, **Soul itself provides E6** (already true for AT32: `LEAVE 2`).

Once Soul is on, every later full-chip backup or restore can go through the chip's ROM. The case
only has to come off when both of these are true:
- the maker gives no E1-E4 entry, and
- the stock firmware has no E4 command we know.

---

## 1. Chip ROM loaders that firmware can enter

### 1.1 ST STM32 (and the clones that copy it: APM32, GD32 Arm, AT32, WB32)

- **Method (ST's own article):** an app reaches system memory by:
  1. turning off interrupts, SysTick and the clocks, and setting every peripheral back to reset state;
  2. loading MSP from the system-memory vector table;
  3. jumping to the reset vector at +4.

  [S1](https://community.st.com/t5/stm32-mcus/how-to-jump-to-system-bootloader-from-application-code-on-stm32/ta-p/49424)
- **Per-family catches:**
  - **STM32F4** also needs `SYSCFG->MEMRMP = 1`; G0 needs `SYSCFG->CFGR1 = 1`; L4 needs USB reset by hand.
  - **F0 and some L0** parts have an *empty check* that this method doesn't cover.
  - The watchdog should be set to its longest period first.

  [S1](https://community.st.com/t5/stm32-mcus/how-to-jump-to-system-bootloader-from-application-code-on-stm32/ta-p/49424)
- **Robust form used by QMK on STM32, AT32 and WB32:**
  - write `0xDEADBEEF` to the last RAM word;
  - `NVIC_SystemReset()`;
  - early in startup, before clocks or peripherals are set up, `enter_bootloader_mode_if_requested()` sees the magic, clears it, sets MSP and jumps to `*_BOOTLOADER_ADDRESS`.

  The reset leaves every peripheral clean, so there's nothing to tear down.
  [S2](https://hacktivis.me/git/qmk_firmware/file/platforms/chibios/bootloaders/stm32_dfu.c.html)
  [S3](https://hacktivis.me/git/qmk_firmware/file/platforms/chibios/bootloaders/at32_dfu.c.html)
  [S4](https://hacktivis.me/git/qmk_firmware/file/platforms/chibios/bootloaders/wb32_dfu.c.html)
- **Boards wired for dual-bank / BOOT0:** QMK instead drives a GPIO that charges an RC on BOOT0,
  then resets ("`STM32_BOOTLOADER_DUAL_BANK`").
  [S2](https://hacktivis.me/git/qmk_firmware/file/platforms/chibios/bootloaders/stm32_dfu.c.html)
- **Erase on entry:** none. The ROM DFU erases only what it's asked to (AN3156).
  [S53](https://www.st.com/resource/en/application_note/an3156-how-to-use-the-usb-dfu-protocol-in-the-bootloader-on-stm32-mcus-stmicroelectronics.pdf)
- **Image checks:** none. Readout is allowed at RDP level 0. Leaving RDP1 is a mass erase.
  (local: universal-route §2.3 and §4)
- **Way back:** the ROM can't be erased. The BOOT0 pin always works, but on most boards that
  means opening the case.

  > [!warning] Bricking trap
  > Erasing flash sector 0 to "fall into the ROM" works only on empty-check parts (F0/L0/G0).
  > On F1/F4 an empty sector 0 just hard-faults, and the only way out is BOOT0.

### 1.2 Artery AT32

- **Artery AN0008** gives the same two methods as ST:
  1. a direct jump after clocks, PLL, interrupts and SysTick are turned off;
  2. a flag (`0x5AA5`) in backup register `BPR_DATA1`, a system reset, then a check at the top
     of `SystemInit` that jumps before anything is set up.

  The note was tested with USB DFU.
  [S6](https://www.arterychip.com/download/APNOTE/AN0008_Jump_To_Boot_Memory_EN_V2.0.0.pdf)
- **AT32F405 ROM address:** `0x1FFFA400`, as a literal in MadLions V2 stock (`96 96 96 96`
  jumps there). (local: case-free-install.md, from Leiifa60-HE static analysis)
- **QMK and Soul:** QMK `at32_dfu.c` does the RAM-magic version
  [S3](https://hacktivis.me/git/qmk_firmware/file/platforms/chibios/bootloaders/at32_dfu.c.html).
  Soul AT32 already does this as `LEAVE 2`. (local: CASE-FREE.md)
- Erase on entry, image checks and way back: same as ST. The FAP lock replaces RDP.
  USB is 2E3C:DF11.

### 1.3 Geehy APM32, GigaDevice GD32 (Arm)

- **Software jump [likely]:** same method. They copy the STM32 system-memory design:
  - APM32F4 ROM DFU 314B:0106 [S49](https://www.hackster.io/davidlauwei/apm32-uses-opensource-dfu-03384a)
  - GD32 ROM DFU 28E9:0189 [S50](https://wiki.kewl.org/dokuwiki/boards:longan)

  No public jump example was found for either.
  - [guess] The RAM-magic + reset form is the safe one.
  - [guess] The F4 clones need the memory remap like STM32F4.
- **APM32E103:** its system bootloader may be UART-only (chip-families §1, [guess]), so a jump
  gives nothing over USB.
- **GD32 SPC high (`0xCC`):** debug is off for good; unlocking low SPC is a mass erase.
  [S51](https://kb.segger.com/GigaDevice_GD32)

### 1.4 GigaDevice GD32VF103 (RISC-V)

- **QMK says this can't be done:** "Jumping to bootloader is not possible from user code". Its
  `bootloader_jump()` only resets through undocumented DBGMCU registers
  (key `0x4B5A6978`, cmd 1).
  [S5](https://cgit.krebsco.de/qmk_firmware/tree/platforms/chibios/bootloaders/gd32v_dfu.c)
- **Software route:** none known. BOOT0 only.

### 1.5 WCH CH32V / CH32F (ROM "system flash" ISP, USB 4348:55E0 / 1A86:55E0)

- **CH32V003 (documented):** user code can boot the factory loader:
  1. unlock `FLASH->BOOT_MODEKEYR` with KEY1/KEY2;
  2. set `FLASH->STATR = 0x4000` (MODE);
  3. clear reset flags (`RCC->RSTSCKR.RMVF`);
  4. software-reset through `PFIC->CFGR` (`0xBEEF` | RESETSYS).

  Conditions:
  - The `START_MODE` option byte must already be 1. That is a one-time SWIO write.
  - The loader stays only if the software-reset flag is the *only* flag set.
  - It goes back to the app after 60 s with no command.

  [S7](https://github.com/basilhussain/ch32v003-bootloader-docs)
- **CH32V00x:** also switches boot source in software. **CH32V103** needs an external circuit on
  BOOT0.
  [S8](https://openservocore.github.io/tinyboot/print.html)
- **CH32V20x / V30x (the keyboard parts):** not confirmed.
  - The system loader sits at `0x1FFF8000` (about 8 KB on V303/V307) and can be read by user code
    or a debug probe.
    [S9](https://www.eevblog.com/forum/microcontrollers/ch32v20x30x-bootloader-dump/)
  - Someone asked WCH's Arduino core for "enter the ROM USB bootloader from a running sketch".
    That suggests it isn't offered out of the box (title only, page not read).
    [S10](https://github.com/openwch/arduino_core_ch32/issues/297)
  - [guess] The same MODE-bit mechanism as V003 exists on V20x/V30x. If not, a direct jump to
    `0x1FFF8000` after tearing down USB and the clocks may work.

  **Both need a test on a real chip before Soul relies on them.**
- **Erase on entry:** none.
- **Image checks:** none, but the ISP **can't read flash back** (write and verify only), so no
  backup through it.
  [S11](https://github.com/ch32-rs/wchisp)
- **Way back:** the ROM can't be erased; BOOT0 pin.

### 1.6 HPMicro HPM5300 / HPM6xxx (RISC-V)

- **ROM API (documented in hpm_sdk):** `rom_enter_bootloader(void *ctx)` calls
  `ROM_API_TABLE_ROOT->run_bootloader(ctx)`.
  - The table root is at `0x2001FF00` on HPM5300.
  - The argument is `api_boot_arg_t`: `index:8, peripheral:8, src:8, tag:8`, with
    `tag = API_BOOT_TAG = 0xEB`.
  - `src` values: `API_BOOT_SRC_ISP = 3` (also OTP 0, PRIMARY 1, SERIAL_BOOT 2).
  - `peripheral` values: `API_BOOT_PERIPH_USBHID = 2` (AUTO 0, UART 1).

  So firmware can go straight into the USB-HID ISP **with no pin**.
  [S12](https://hpm-sdk.readthedocs.io/en/latest/api_doc/HPM5300_2HPM5361_2hpm__romapi_8h.html)
  [S12b](https://hpm-sdk.readthedocs.io/en/latest/api_doc/HPM6300_2HPM6360_2hpm__romapi_8h_source.html)
- **Image checks:** OTP can hold a public-key hash (signed boot), EXIP AES keys and debug-disable
  bits. If the maker burned them, the ISP takes only signed images.
  [S13](https://hpm-sdk.readthedocs.io/en/latest/api_doc/HPM5300_2HPM5361_2hpm__otp__table_8h_source.html)
  (chip-families §5)
- **Erase on entry:** [guess] none.
- **Way back:** the ROM can't be erased; the BOOT_MODE pins.
- **Relevance:** ATK BITYUAN is a multi-chip design (chip-families §5), so this is for later.

### 1.7 NXP LPC55xx (DrunkDeer A75 Ultra / Master: ROM ISP 1FC9:0021)

- **Two software routes**
  [S14](https://community.nxp.com/t5/LPC-Microcontrollers/Configure-LPC55-to-enter-re-invoke-ROM-Bootloader-from/td-p/966990):
  - **ROM API `runBootloader`:**
    - It's reached through the bootloader API tree pointer.
    - An argument like `0xEB110000` means "ISP, USB" (tag 0xEB in the top byte).
    - One reply says it works on an LPC55S16 with tree `0x1301FE00` and `&arg`.
    - Others report it only resets back into the app on LPC55S28 / LPC55S69-EVK.
    - NXP staff say it enters the bootloader without a reboot; the app comes back through the
      ISP `reset` or `execute` command.

    [S15](https://community.nxp.com/t5/LPC-Microcontrollers/Entering-ISP-mode-from-application-code-in-LPC55/m-p/1012409)
    [S16](https://community.nxp.com/t5/LPC-Microcontrollers/LPC55S69-runBootloader-API/m-p/1029579)
    [S20](https://mcuxpresso.nxp.com/mcuxsdk/latest/html/examples/driver_examples/lpc553x_romapi/runbootloader/readme.html)
  - **Register route:** `PMC->AOREG1 |= 0x0A << 16` (boot from ROM), then `NVIC_SystemReset()`.
    This was the accepted answer in 2019; a 2024 reply says it no longer worked for them.
    [S14](https://community.nxp.com/t5/LPC-Microcontrollers/Configure-LPC55-to-enter-re-invoke-ROM-Bootloader-from/td-p/966990)
- **Auto-fallback (E2):** with no valid image in flash, "the MCU will enter into ISP mode
  automatically".
  [S17](https://community.nxp.com/t5/LPC-Microcontrollers/LCP55S69-enter-isp-mode-after-power-on/m-p/1683846)

  > [!warning] Errata ROM.5
  > If a flash operation is cut off (a half-erased or corrupt image), the ROM can hang. It then
  > enters neither ISP nor recovery until the **ISP pin** is pulled low. NXP has no plan to fix
  > it. An interrupted flash on an LPC55 keyboard can therefore need the case opened.
  > [S18](https://community.nxp.com/t5/LPC-Microcontrollers/LPC55S69-ROM-bootloader-hangs-if-Flash-operations-are/m-p/1217240)
- **Image checks:**
  - None by default.
  - With secure boot or a closed life cycle, ISP shrinks to GetProperty / Reset /
    KeyProvisioning / SetProperty / ReceiveSbFile (only signed SB2 files).
  - The CMPA `CC_SOCU` `ISP_CMD_EN` bits can turn ISP commands off altogether.

  [S19](https://community.nxp.com/t5/LPC-Microcontrollers/LPC55S69-limited-ISP-comands-are-allowed/m-p/1032270)
- **How DrunkDeer's "fix mode" gets there: unknown.**
  - (local) DrunkDeer's package does `blhost -u 0x1FC9,0x0021`: erase-all, then write
    `DualBankBoot.bin` at 0x0 and the app at 0x10000.
  - The A75 Ultra and A75 Master folders hold the same 8,496-byte `DualBankBoot.bin` next to
    `blhost.exe`.
    [S22](https://github.com/svumo/DrunkDeer-Control/issues/10)
  - [guess] The stock firmware calls `runBootloader` (E4 + E6), and/or the ROM fallback (E2)
    catches a board whose image was erased. Erase-all before the writes points to the second
    case.
  - A USB capture of one DrunkDeer "fix" run would settle it.
- **Older DrunkDeer boards are a different platform.** A75 / A75 Pro / G60 / G65 / G75 use
  RongYuan's `Ry_Online_Update` [S21](https://drunkdeer.com/pages/drunkdeer-firmware-for-a75),
  and their `.enc` images use a two-pass AES-128-ECB "Nova" profile with per-file keys.
  [S22](https://github.com/svumo/DrunkDeer-Control/issues/10)

### 1.8 Nuvoton NuMicro (LDROM ISP)

- **Software entry:** `FMC_SET_LDROM_BOOT()` sets `FMC->ISPCTL.BS`, then a reset boots LDROM
  (LDROM at `0x00100000`, 4 KB on M480).
  [S23](https://os.mbed.com/teams/Arrow/code/DAPLink-Reset/docs/tip/m480__fmc_8h_source.html)
- **Config:** CONFIG0 `CBS` picks among LDROM/APROM "with or without IAP".
  [S25](https://danchouzhou.github.io/2022/08/24/flash-programming-of-nuvoton-mcus.html)
  [guess] The BS switch only takes effect on a CPU or system reset and needs the IAP-capable CBS
  settings.
- **LDROM is flash, not ROM.** The maker may have put its own loader there instead of
  Nuvoton's ISP. So:
  - the "way back" is only as good as that loader;
  - USB 0416:3F00 for Nuvoton's ISP_HID is [guess] (universal-route §1.4).
- **Image checks:** none in Nuvoton's sample ISP. An LDROM ISP can still read a LOCKed chip
  (AN0001).
  [S24](https://www.nuvoton.com/export/resource-files/AN0001_NuMicro_Cortex-M_Code_Protection_EN_V1.00.pdf)

### 1.9 Sonix SN32F2 / SN34F280

- **Entry from stock firmware (E4):** Sonix Flasher's "Reboot to Bootloader" sends a
  vendor-specific command. Success shows as the board not typing and the lights off. The case-open
  route is the BOOT pin to GND (pin 3 on SN32F248B, 25 on SN32F268).
  [S26](https://sonixqmk.github.io/SonixDocs/install)
  [S27](https://github.com/SonixQMK/sonix-flasher)
- **AULA SN34F280:** the ISP runs in place on HID interface 3, and the ROM ISP is 0C45:7210.
  No signature. Code security blocks reads. (chip-families §2)
  [S29](https://github.com/cvanelteren/OpenAula)
- **Safety:**
  - SN32F248B keeps its "original bootloader" at `0x1FFF0000`.
    [S28](https://github.com/humanplayer2/sonix-keyboard-bootloader)
  - SN32F260 parts can be **bricked if the bootloader area is overwritten**, so Sonix Flasher
    insists on a "jumploader" and a `0x200` offset there.
    [S27](https://github.com/SonixQMK/sonix-flasher)
  - [guess] On F26x the loader is in user flash, so a driver must never write below its end.

### 1.10 Sinowealth 8051 (SH68F90 / BYK; VID 258A)

- **Entry from stock firmware (E4):** `sinowealth-kb-tool` switches a running keyboard into its
  ISP over HID (Windows needs `isp_index=1`; it retries 10 times).
  [S31](https://adg.csdn.net/69532dc35b9f5f31781bb20b.html)
  [guess on the exact report bytes]
- **The ISP:**
  - It is a flash-resident "bootloader section" the tool can dump on its own (`-b`, `--full`).
  - Writes never touch it.
  - Reads patch in an `LJMP` at `firmware_size-5` if one is missing.
  - The bootloader redirects addresses 0x0001-0x0002.
  - A udev rule names 0603:1020 [likely the ISP ID].

  [S30](https://lib.rs/crates/sinowealth-kb-tool)
- **Way back:** the ISP survives an app write. A damaged ISP section is a brick.
  [S31](https://adg.csdn.net/69532dc35b9f5f31781bb20b.html)
- **Soul:** not a target (8051).

---

## 2. Maker bootloaders and their "update mode" commands

| Maker / family | Entry from stock firmware (E4) | Entry that survives a dead app | Erases app on entry? | Image checks |
|---|---|---|---|---|
| **MadLions V1** (APM32F405; updater 0x08000000-0x0801FFFF) | `96 96 96 98`, 32-byte raw HID on 0xFF60; also resets stock settings (`app/flasher.mjs`) | none known [guess] | no: erase is the explicit `AA 02` | byte-sum trailer (`0x55555555 - sum`), header VID/PID; **no signature** |
| **MadLions V2** (AT32F405; IAP 0x08000000-0x08007FFF) | `96 96 96 98` → updater 373B:210x (**erases the EasyFlash calibration keys before the jump**); `96 96 96 96` → **AT32 ROM DFU** at 0x1FFFA400 (static analysis only) | RAM flag 0x96969696 at 0x20017FFC, set by Soul's rescue code (CASE-FREE.md) | no (erase counts 2 KB pages) | same file format; no signature. (local; [S45](https://github.com/Leiifa/Leiifa60-HE)) |
| **RongYuan RY5088** (AT32F405; updater 3151:502A) | ISP_PREPARE `C5 3A`, then ENTER `7F 55 AA 55 AA` (`app/casefree.mjs`) | mailbox `0x55AA55AA` at 0x08004800, or a missing "AT32F405 8KMKB" header → stays in the updater | **yes: entering DFU erases 0x08005000-0x08027FFF** | 512-byte header + byte sum; **no signature**. (local; [S46](https://github.com/dot-agi/ry5088-flasher)) |
| **NuPhy Air75 HE** (AT32F405; 19F5:6F10) | `55 06 00 02 01 00 00 00 01` on interface 1 (`nuphy.mjs`) | flag bit 0 at 0x08020800 = 1, or the `BC FA` marker at 0x0803F802 missing → stays in update mode (open-air75he's armed-boot dead-man flag) | no (explicit `81 07 … 00`; `… 02` would also wipe settings) | identity block `f5 19 20 61 10 01 f5 08` at 0x08020000 + marker; **no signature** [S42](https://github.com/androettop/open-air75he) |
| **Wooting 80HE / 60HE+** (GD32F425 / F303) | stock feature command 2 (arg 0) on usage page 0xFF55 (`wooting.mjs`) | **E1: Pause + Right arrow (80HE) / Fn + Backspace (60HE+) at plug-in, checked by the bootloader**; the bootloader is never rewritten | no; from StartUpload the app counts as invalid until marked complete (E2) | unlock key `0xFFAAFFBB` + CRC-24 + last-block check; **"the bootloader verifies nothing"**; no read-back. [S41](https://github.com/Mewski/openwoot) |
| **Keychron / Lemokey HE** (STM32F401) | none: the stock jump command is commented out (`factory_test.c:448`). Bootmagic **Esc** at plug-in is in the app and wipes EEPROM [S32](https://develop-docs.qmk.fm/features/bootmagic) | **E3: reset button under the spacebar (Q0: under 0) keycap, held at plug-in** → ST ROM DFU 0483:DF11 | no | none (ROM DFU). (local: keychron_models.mjs; [S47](https://github.com/Keychron/qmk_firmware)) |
| **Keychron 8K / C-Pro 8K** (AT32F405) | QMK `at32-dfu` jump (QK_BOOT / VIA) | same reset button [likely] | no | none (2E3C:DF11) |
| **Bytech / Geehy** (AULA HERO HE, FURYCUBE, IPI, GravaStar; 314B:03EC) | `7F AA 55` (enterBootloader) | failed or wrong update stays in 314B:03EC (E2) | password checked **before** erase; erase then write | UUID tags in header + trailer copy; trailer must match the password; **no crypto signature** [S43](https://github.com/M4vericksm/furycube-m68he-v2-firmware-fix) |
| **XSYD / SiGma** (AULA WIN HE PRO/MAX; 1C4F:EE88) | WebHID BL_SIGN (TEA; **keys in the public JS**) | [guess] stays in the loader after a broken write | **yes: entering boot erases the app** | CRC-16/0x8408 per block; TEA handshake only; offline mode takes any `.bin` [S44](https://github.com/shizunavn/OpenAula) |
| **ATK ARBITER** (ATK68 V2, MadLions NANO68; boot 373B:2029 / 204x) | `51 00 AA BB` jump; B0/B1 commands | unknown | unknown | unknown [S48](https://github.com/rcryan-hniht/atk68v2-mod) |
| **Sonix-based** (AULA MINI 60 / F75, AJAZZ, Epomaker HE80) | ISP on interface 3 in place (OpenAula-cv) or "reboot to bootloader" | ROM ISP 0C45:7210 stays after an interrupted flash | page erase per command | 16-bit word sum; no signature [S29](https://github.com/cvanelteren/OpenAula) |
| **DrunkDeer A75/G65/G60/G75** (RongYuan "RY72xx") | Ry_Online_Update | unknown | unknown | **AES-128-ECB encrypted** images, per-file keys [S22](https://github.com/svumo/DrunkDeer-Control/issues/10) |
| **DrunkDeer A75 Ultra / Master** (LPC55-class) | normal path: HID via `DualBankBoot`; "fix" path: blhost 1FC9:0021 | LPC55 ROM ISP on an invalid image (E2), except after errata ROM.5 | fix path = erase-all | plain Cortex-M images [likely]; secure boot unknown |
| **Generic QMK + VIA** | **raw HID `0x0B` (`id_bootloader_jump`), unguarded**: QMK replies, waits 100 ms, calls `bootloader_jump()` [S33](https://hacktivis.me/git/qmk_firmware/file/quantum/via.h.html) [S34](https://git.rekahsoft.ca/rekahsoft/qmk-firmware/src/branch/master/quantum/via.c); keycode `QK_BOOT` | bootmagic (app) | depends on the chip loader (ROM DFU: no) | depends |
| **Vial** | `id_bootloader_jump` refused while **locked** (boots locked); unlock = hold the keyboard's unlock keys for several seconds after a host request [S35](https://get.vial.today/docs/security.html) | bootmagic | as QMK | as QMK |
| **Logitech (HID++)** | detach → re-enumerates on a bootloader PID (Unifying `046D:AAAA`), Bolt different hidraw IDs | [guess] bootloader stays after a failed write | [guess] | **signed** (`com.logitech.unifyingsigned`, `is-signed` = "requires signed firmware") [S36](https://fwupd.github.io/libfwupdplugin/logitech-hidpp-README.html) |
| **Corsair** | switched to a bootloader mode for flashing, reset to new firmware after (wired mice in fwupd) [S37](https://fwupd.github.io/libfwupdplugin/corsair-README.html) | "hold ESC while plugging in" reset; K55 RGB PRO ELITE: Fn + F4, then "update the firmware in iCUE" [S38](https://www.corsair.com/explorer/gamer/keyboards/how-to-reset-corsair-gaming-keyboard/) | unknown | unknown |
| **SteelSeries** (Apex Pro Mini STM32L412) | GG only; the public failed-update help names no bootloader mode [S39](https://support.steelseries.com/hc/en-us/articles/115000030751) | none public | unknown | unknown; the Zephyr port needs SWD + an RDP wipe, so the stock firmware is lost (local) |
| **Razer** (Huntsman V3 Pro / HE) | Synapse / firmware-updater exe | users ask support for a "Bootloader Recovery Tool"; no public answer [S40](https://insider.razer.com/razer-support-45/huntsman-v3-pro-mini-no-keys-register-requesting-bootloader-recovery-tool-92908) | unknown | unknown |

---

## 3. The master table: chip/vendor → entry → erase → checks → way back

"Way back" = how the user gets to a known-good state **without opening the case** if the install
goes wrong.

| Chip / vendor | Entry method(s) without the case | Erase on entry? | Image checks | Way back without the case | Can it brick (case needed)? | Sources |
|---|---|---|---|---|---|---|
| STM32F4 / F401 (Keychron) | E3 spacebar button → ROM DFU; E6 jump from our app (magic + reset + `MEMRMP`); E4/E5 QMK `QK_BOOT`, VIA `0x0B`, bootmagic | no | none; RDP0 readable | E3 button (Keychron); otherwise E6 only while our app runs | only boards with no button: an app that hangs early → BOOT0 | S1, S2, S32-S34, S53 |
| STM32F0/L0/G0 (empty-check parts) | E6; E2 (empty flash boots ROM) | no | none | E2: erase sector 0 → ROM | low | S1 |
| AT32F405 (MadLions V2, RongYuan, NuPhy, Keychron 8K, W669 [likely]) | maker E4 (see §2); E6 to 0x1FFFA400 (BPR flag + reset, AN0008); MadLions `96 96 96 96` | ROM: no. RongYuan updater: yes | ROM: none. FAP blocks reads | maker updater + Soul's rescue chain (CASE-FREE.md); ROM through Soul `LEAVE 2` | a crash before the CRC check, or a hang after USB is up while the watchdog is still fed (CASE-FREE.md) | S3, S6, local |
| APM32F405 (MadLions V1, Bytech F4 [guess]) | maker E4 (`96 96 96 98` / `7F AA 55`); E6 to ROM DFU 314B:0106 [likely] | updater: no | trailer / UUID tags | maker updater; Bytech stays in 314B:03EC after a failure | V1: a broken app with no updater flag → BOOT0 [guess] | S43, S49, local |
| GD32F4 / F3 (Wooting) | **E1 key combo in the bootloader**; E4 cmd 2; E6 to 28E9:0189 [likely] | no | CRC-24 only, no signature | E1 always | **none known**: the bootloader is never rewritten | S41, S50 |
| GD32VF103 (RISC-V) | **none from software** | - | - | - | BOOT0 only | S5 |
| WCH CH32V003 / V00x | E6 by MODE bit + software reset (needs `START_MODE` = 1) | no | none; no readout | E6 only while our app runs | yes, if the app dies (BOOT0 / SWIO) | S7, S8 |
| WCH CH32V20x / V30x (XSYD [guess], ATK68 V2 [guess]) | maker E4 (XSYD BL_SIGN, ARBITER `51 00 AA BB`); E6 **unconfirmed** [guess: MODE bit or jump to 0x1FFF8000] | XSYD: **yes** | ROM: none, can't read; XSYD: TEA + CRC | maker loader while it lives | yes, if the maker loader is lost or the app dies early | S9, S10, S11, S44, S48 |
| HPMicro HPM5300 / 6xxx | E6 `rom_enter_bootloader` {0xEB, ISP, USBHID} | [guess] no | **can enforce signatures** (OTP key hash), EXIP encryption | E6 only while our app runs | yes, if the app dies (BOOT_MODE pins) | S12, S13 |
| NXP LPC55xx (DrunkDeer Ultra / Master) | E6 `runBootloader` (`0xEB11xxxx`) or AOREG1 + reset; **E2 auto-ISP on an invalid image** | no (blhost erases explicitly) | none, unless secure boot (SB2 only) or ISP turned off in CMPA | E2: an invalid image → ISP 1FC9:0021 | **yes: errata ROM.5**, an interrupted flash op can hang the ROM until the ISP pin | S14-S20, S22 |
| Nuvoton M480 / M031 / NUC12x | E6: `ISPCTL.BS` + reset → LDROM | depends on the LDROM loader | depends; LDROM ISP reads even when locked | whatever LDROM holds | yes if LDROM isn't an ISP; ICP over SWD otherwise | S23-S25 |
| Sonix SN32F24x / SN34F280 | E4 "reboot to bootloader" / ISP interface 3 | page-wise | word sum; no signature | ROM ISP stays after an interrupted flash (F24x/F28x) | **SN32F26x: yes, if the loader area is overwritten** | S26-S29 |
| Sinowealth 8051 | E4 ISP switch over HID | page-wise [guess] | none known | ISP section (never written by the tool) | yes, if the ISP section is damaged | S30, S31 |
| Logitech HID++ | E4 detach | [guess] | **signed** | bootloader [guess] | n/a: no custom image goes on | S36 |
| Corsair / SteelSeries / Razer | vendor tools only | unknown | unknown | vendor tool | n/a: no public protocol | S37-S40 |

---

## 4. Safety rules that fall out of this

1. **Only offer the case-free route where the way back is E1, E2 or E3,** or where Soul's own
   rescue chain covers the gap. This is the rule CASE-FREE.md already applies.
   - A route that is only E4 (stock-command) is **one-way** once the stock firmware is gone.
   - It is safe only if Soul re-implements the entry. Soul must answer the same command the
     maker's tool sends: MadLions `96 96 96 98`, Bytech `7F AA 55`, NuPhy `55 06 …`, Wooting
     cmd 2, RongYuan `C5 3A` / `7F 55 AA 55 AA`. That way the **stock updater can always take the
     board back**.
2. **Always give Soul an E6 path to the chip ROM:**
   - RAM or backup-register magic → reset → jump before clock setup, as in AN0008 method 2 and
     QMK.
   - Never a direct jump from a running USB stack.

   This turns every "ROM DFU needs the BOOT pad" chip into "ROM DFU from the Soul card" for full
   backups and restores.
3. **Never write a vendor loader's own area.** That covers the RongYuan mailbox page, NuPhy's
   marker sector, the Sonix F26x loader, the Sinowealth ISP section, the Nuvoton LDROM and
   LPC55 `DualBankBoot`.
4. **Never use "erase sector 0 to fall into the ROM"** except on empty-check parts (STM32F0/L0/G0)
   and LPC55 (E2). On LPC55, only erase whole pages, with errata ROM.5 in mind: if the program
   must erase there, it erases and writes in one session and warns the user not to unplug.
5. **Signed or encrypted platforms are out:** Logitech, HPM with OTP signing, LPC55 secure boot,
   DrunkDeer RY72xx AES.
6. **VIA `0x0B` is unguarded in QMK.** Soul HE must never send it to a board it hasn't identified.
   This is already the "never send to an unknown board" rule. Vial boards need the user to unlock
   first.

---

## 5. Recommendation: one "updater driver" interface in Soul HE

### 5.1 What the four existing drivers already share (and duplicate)

| Concern | flasher.mjs (MadLions) | casefree.mjs (RongYuan) | nuphy.mjs | wooting.mjs | dfu.mjs (ROM) |
|---|---|---|---|---|---|
| Device match | `UPDATER_USAGE`, `STOCK_RAW` | `RY_VID`, `RY_BOOT_PID`, usages | `nuphyKind()` | `isUpdateMode`, `bootPidOf` | `romDfuOf()` |
| Image check | `parseFirmware` | `checkSoulVendorImage`, `rySlice` | `checkImage` | `checkImage` (Intel HEX, CRC-24) | `identifyChip`, `describeDump` |
| Packet plan | `flashPackets` | `ryChunks`, `ryStart` / `ryComplete` | `plan` + `guardPacket` | blocks in `install` | DfuSe set-address / erase-page |
| Enter update mode | `stockToUpdaterPacket` | `ryIspPrepare`, `ryEnterUpdater` | `enterUpdateMode` | `stockToUpdate` | user / E3 / Soul `LEAVE 2` |
| HID I/O | `hidExchange` | `send` / `recv` callbacks | `hidIo` (chain + timeout) | `WootingBootloader` queue | WebUSB control |
| Guard (never write X) | `parseFirmware` bounds | `checkSoulVendorImage` | `guardPacket` (best) | `blockAddress`, `maxBlocks` | alt 0 only |
| Read-back / backup | none | none | none | none | **yes** (UPLOAD) |

Each has rebuilt the same four things:
- the HID request/reply queue with timeouts;
- "wait for the device to come back with a new PID";
- progress reporting;
- the guard.

Pull those out, and a new maker protocol is just its constants, frames, image check and guard:
about 150-250 lines, like `nuphy.mjs`.

### 5.2 The interface (`app/updaters/<id>.mjs`, default export)

```js
// One maker protocol. Pure data + pure functions + a thin I/O part.
export default {
  id: "nuphy-air75he",                  // stable key (settings, logs, tests)
  maker: "NuPhy", chip: "at32f405",     // chip id from app/chips/*.json (universal-route §5)

  // --- matching (pure data; desktop/main.js builds its WebHID/WebUSB allow-lists from it) ---
  match: {
    normal: [{ vendorId: 0x19f5, productId: 0x6120, usagePage: 0x0001, iface: 1 }],
    update: [{ vendorId: 0x19f5, productId: 0x6f10, usagePage: 0xff00 }],
    soul:   [{ vendorId: 0x1209, productId: 0x0001, usagePage: 0xffab }],
  },

  // --- facts (drive the UI and the "is case-free allowed" verdict; each needs a source) ---
  facts: {
    entry: ["E4"], rescue: ["E2"],      // kinds from section 0 of the research
    eraseOnEntry: false,                // RongYuan / XSYD: true -> stock must be saved first
    readBack: false, signed: false,
    wayBack: "stock-file",              // "stock-file" | "chip-backup" | "maker-tool" | "none"
    combo: null,                        // E1 text, e.g. "Pause + Right arrow"
    sources: ["open-air75he docs/BOOTLOADER.md @53a5af8"],
  },

  // --- flash map; the runner rejects any plan step that leaves `app` or enters `never` ---
  layout: { app: [0x08005000, 0x0803f800], never: [[0x08000000, 0x08005000], [0x0803f800, 0x08040000]] },

  // --- pure, unit-tested in node ---
  checkImage(bytes, ctx) {},            // -> { ok, kind: "soul"|"stock", image, why }
  enterFrames(ctx) {},                  // -> [{ report: "output"|"feature", id, bytes }]
  plan(image, ctx) {},                  // -> Step[]; Step = { frame, expect(reply) -> bool, timeoutMs, addr?, len?, label }
  guard(step, ctx) {},                  // throws "Refused before sending: …"

  // --- optional extra I/O, only when the protocol needs more than plan() ---
  async identify(io) {},                // version, serial, why it is in update mode
  async backup(io, progress) {},        // only drivers with readBack
  async finish(io) {},                  // e.g. Wooting: last-block + CRC, then mark complete
};
```

**Shared code (written once):**

| Module | Job | Size [guess] |
|---|---|---|
| `updaters/io.mjs` | one `HidIo` with output and feature reports, a reply queue, per-request timeout, "drain the whole multi-report reply" (from WootingBootloader), serial chain (from `nuphy.hidIo`); one `UsbIo` for DFU | 150 |
| `updaters/runner.mjs` | the flow: preflight → `enterFrames` → `waitFor(match.update)` (re-enumeration with a timeout and a clear "plug back in" fallback) → `plan` → `guard` on **every** step → send/expect → `finish` → `waitFor(match.soul or normal)` → trial-boot confirm (CASE-FREE's 60 s rule) | 250 |
| `updaters/registry.mjs` | lists every driver; `driverFor(device)`; generates `RECOVERY` / `VENDORS` for `desktop/main.js` so the allow-list and the drivers can't drift | 60 |
| `updaters/verdict.mjs` | pure: facts → "case-free allowed?" plus the plain-language worst case ("if Soul hangs before USB, hold Pause + Right arrow" / "needs the BOOT pad") | 80 |
| `updaters/fake.mjs` | a generic pretend bootloader built from a driver's own `plan` + `layout` (flash array, erase / program, replies, "pull the plug at step N") | 200 |
| `tests/updater_conformance.mjs` | runs **every** registered driver against its fake. Checks: no byte outside `layout.app`; `guard` refuses a hand-made out-of-range step; an unplug mid-write leaves the fake in update mode (if `facts.rescue` says E2); stock → Soul → stock is byte-for-byte; `eraseOnEntry` drivers refuse to start without a saved stock image | 250 |

**What a new maker costs:** a driver file (~200 lines) plus, if the bootloader is unusual, a
`fake_<id>.mjs` override. Nothing else changes:
- the UI reads `facts`;
- `main.js` reads `match`;
- the tests pick the driver up automatically.

**Migration plan (low risk, one per release):**
1. `nuphy.mjs` already has this shape (`plan` + `guardPacket` + `hidIo`). Move it first.
2. Next, `flasher.mjs` (MadLions V1/V2) and `casefree.mjs` (RongYuan).
3. Then `wooting.mjs`. It needs `finish()` for last-block + CRC-24 + mark-complete.
4. `dfu.mjs` stays a transport. A thin `rom-dfu` driver wraps it with `readBack: true` and
   `wayBack: "chip-backup"`, and the four ROM IDs become four `match.update` entries.

### 5.3 The firmware half: one "hand-back" descriptor per maker

Every driver needs Soul's firmware to support:
- **leave to the maker loader:** RAM flag, backup register, flash mailbox, or deliberately
  invalidating its own header;
- **answer the maker's stock enter command.**

Today this is hand-written per vendor in `fw/src/hardware/at32f405xx/soul_vendor_hw.c`.

Recommended: a small table per target (`fw/keyboards/<target>/handback.h`, generated from the
same `facts`/`layout`):

| Field | MadLions V2 | RongYuan | NuPhy | Wooting 80HE |
|---|---|---|---|---|
| leave-to-loader | RAM `0x96969696` at 0x20017FFC | mailbox `0x55AA55AA` at 0x08004800, else erase own header page | set flag bit 0 at 0x08020800 [per open-air75he] | RTC backup reg 0 = 0x504 (local) |
| stock enter command Soul must answer | `96 96 96 98` on 0xFF60 | `C5 3A` then `7F 55 AA 55 AA` | `55 06 00 02 01 00 00 00 01` | feature cmd 2 on 0xFF55 |
| ROM jump (E6) | BPR flag → 0x1FFFA400 | same | same | GD32F4 system memory [guess: address to be confirmed] |

Then a single `soul_rescue.c` serves every vendor: CRC check, failed-start counter, watchdog, the
fault handlers, and `LEAVE` 0/1/2.

---

## 6. Open questions worth one capture or one test each

1. **DrunkDeer A75 Ultra / Master:** how the keyboard reaches 1FC9:0021: a stock command
   (`runBootloader`), a key combo, or erase → E2. One USBPcap of DrunkDeer's "fix" tool settles
   it. Also check the CMPA for secure boot (`blhost get-property`).
2. **CH32V20x / V30x:** does the MODE-bit software switch exist, as on V003? One test on a CH32V307
   dev board (not a keyboard).
3. **GD32F4 and APM32F4 system-memory addresses** and whether the jump works with USB HS / ULPI
   active. Use the reset-first form.
4. **Corsair, SteelSeries, Razer:** no public bootloader protocol. Leave them as "no".
5. **Sinowealth:** the exact ISP-switch report bytes. Read the `sinowealth-kb-tool` source; it's
   not a Soul target anyway.

---

## Sources

- S1 ST, "How to jump to system bootloader from application code on STM32": https://community.st.com/t5/stm32-mcus/how-to-jump-to-system-bootloader-from-application-code-on-stm32/ta-p/49424
- S2 QMK `platforms/chibios/bootloaders/stm32_dfu.c`: https://hacktivis.me/git/qmk_firmware/file/platforms/chibios/bootloaders/stm32_dfu.c.html
- S3 QMK `at32_dfu.c`: https://hacktivis.me/git/qmk_firmware/file/platforms/chibios/bootloaders/at32_dfu.c.html
- S4 QMK `wb32_dfu.c`: https://hacktivis.me/git/qmk_firmware/file/platforms/chibios/bootloaders/wb32_dfu.c.html
- S5 QMK `gd32v_dfu.c` ("Jumping to bootloader is not possible from user code"): https://cgit.krebsco.de/qmk_firmware/tree/platforms/chibios/bootloaders/gd32v_dfu.c
- S6 Artery AN0008 "Jump to Boot Memory": https://www.arterychip.com/download/APNOTE/AN0008_Jump_To_Boot_Memory_EN_V2.0.0.pdf
- S7 CH32V003 factory bootloader "missing manual": https://github.com/basilhussain/ch32v003-bootloader-docs
- S8 tinyboot (CH32 boot-source switching): https://openservocore.github.io/tinyboot/print.html
- S9 EEVblog, CH32V20x/30x bootloader dump (0x1FFF8000): https://www.eevblog.com/forum/microcontrollers/ch32v20x30x-bootloader-dump/
- S10 openwch/arduino_core_ch32 issue 297 (title only; page not read, fetch limit): https://github.com/openwch/arduino_core_ch32/issues/297
- S11 wchisp: https://github.com/ch32-rs/wchisp
- S12 hpm_sdk `hpm_romapi.h` (HPM5300): https://hpm-sdk.readthedocs.io/en/latest/api_doc/HPM5300_2HPM5301_2hpm__romapi_8h.html ; S12b source: https://hpm-sdk.readthedocs.io/en/latest/api_doc/HPM6300_2HPM6360_2hpm__romapi_8h_source.html
- S13 hpm_sdk OTP table: https://hpm-sdk.readthedocs.io/en/latest/api_doc/HPM5300_2HPM5361_2hpm__otp__table_8h_source.html
- S14 NXP community, LPC55 re-invoke ROM bootloader: https://community.nxp.com/t5/LPC-Microcontrollers/Configure-LPC55-to-enter-re-invoke-ROM-Bootloader-from/td-p/966990
- S15 NXP community, entering ISP from application (0xEB110000): https://community.nxp.com/t5/LPC-Microcontrollers/Entering-ISP-mode-from-application-code-in-LPC55/m-p/1012409
- S16 NXP community, LPC55S69 runBootloader API: https://community.nxp.com/t5/LPC-Microcontrollers/LPC55S69-runBootloader-API/m-p/1029579
- S17 NXP community, LPC55S69 enters ISP with no valid image: https://community.nxp.com/t5/LPC-Microcontrollers/LCP55S69-enter-isp-mode-after-power-on/m-p/1683846
- S18 NXP community, ROM hangs after an interrupted flash (errata ROM.5): https://community.nxp.com/t5/LPC-Microcontrollers/LPC55S69-ROM-bootloader-hangs-if-Flash-operations-are/m-p/1217240
- S19 NXP community, limited ISP commands under secure boot; CC_SOCU ISP_CMD_EN: https://community.nxp.com/t5/LPC-Microcontrollers/LPC55S69-limited-ISP-comands-are-allowed/m-p/1032270
- S20 MCUXpresso SDK runbootloader example: https://mcuxpresso.nxp.com/mcuxsdk/latest/html/examples/driver_examples/lpc553x_romapi/runbootloader/readme.html
- S21 DrunkDeer A75 firmware page (Ry_Online_Update): https://drunkdeer.com/pages/drunkdeer-firmware-for-a75
- S22 svumo/DrunkDeer-Control issue 10 (Nova AES profile; DualBankBoot.bin + blhost.exe in the A75 Ultra / Master folders): https://github.com/svumo/DrunkDeer-Control/issues/10
- S23 Nuvoton M480 FMC header (FMC_SET_LDROM_BOOT, ISP commands, LDROM base): https://os.mbed.com/teams/Arrow/code/DAPLink-Reset/docs/tip/m480__fmc_8h_source.html
- S24 Nuvoton AN0001 code protection: https://www.nuvoton.com/export/resource-files/AN0001_NuMicro_Cortex-M_Code_Protection_EN_V1.00.pdf
- S25 Flash programming of Nuvoton MCUs (CBS modes): https://danchouzhou.github.io/2022/08/24/flash-programming-of-nuvoton-mcus.html
- S26 SonixQMK install docs: https://sonixqmk.github.io/SonixDocs/install
- S27 SonixQMK sonix-flasher README: https://github.com/SonixQMK/sonix-flasher
- S28 sonix-keyboard-bootloader: https://github.com/humanplayer2/sonix-keyboard-bootloader
- S29 OpenAula (cvanelteren), Sonix ISP interface 3: https://github.com/cvanelteren/OpenAula
- S30 sinowealth-kb-tool: https://lib.rs/crates/sinowealth-kb-tool
- S31 sinowealth-kb-tool guide (CSDN): https://adg.csdn.net/69532dc35b9f5f31781bb20b.html
- S32 QMK Bootmagic: https://develop-docs.qmk.fm/features/bootmagic
- S33 QMK `via.h` (`id_bootloader_jump = 0x0B`): https://hacktivis.me/git/qmk_firmware/file/quantum/via.h.html
- S34 QMK `via.c` (handler, unguarded): https://git.rekahsoft.ca/rekahsoft/qmk-firmware/src/branch/master/quantum/via.c
- S35 Vial security: https://get.vial.today/docs/security.html
- S36 fwupd Logitech HID++ plugin: https://fwupd.github.io/libfwupdplugin/logitech-hidpp-README.html
- S37 fwupd Corsair plugin: https://fwupd.github.io/libfwupdplugin/corsair-README.html
- S38 Corsair keyboard reset: https://www.corsair.com/explorer/gamer/keyboards/how-to-reset-corsair-gaming-keyboard/
- S39 SteelSeries failed update help: https://support.steelseries.com/hc/en-us/articles/115000030751
- S40 Razer Insider, Bootloader Recovery Tool request: https://insider.razer.com/razer-support-45/huntsman-v3-pro-mini-no-keys-register-requesting-bootloader-recovery-tool-92908
- S41 Mewski/openwoot (as cited in `wooting.mjs` and `wooting.md`): https://github.com/Mewski/openwoot
- S42 androettop/open-air75he (as cited in `nuphy.mjs`): https://github.com/androettop/open-air75he
- S43 FURYCUBE M68HE v2 firmware fix (Bytech): https://github.com/M4vericksm/furycube-m68he-v2-firmware-fix
- S44 shizunavn/OpenAula (XSYD): https://github.com/shizunavn/OpenAula
- S45 Leiifa60-HE (MadLions V2): https://github.com/Leiifa/Leiifa60-HE
- S46 dot-agi/ry5088-flasher (RongYuan): https://github.com/dot-agi/ry5088-flasher
- S47 Keychron QMK: https://github.com/Keychron/qmk_firmware
- S48 atk68v2-mod: https://github.com/rcryan-hniht/atk68v2-mod
- S49 APM32 ROM DFU 314B:0106: https://www.hackster.io/davidlauwei/apm32-uses-opensource-dfu-03384a
- S50 GD32 ROM DFU 28E9:0189: https://wiki.kewl.org/dokuwiki/boards:longan
- S51 SEGGER KB, GigaDevice GD32 (SPC): https://kb.segger.com/GigaDevice_GD32
- S53 ST AN3156 (USB DFU in the STM32 bootloader): https://www.st.com/resource/en/application_note/an3156-how-to-use-the-usb-dfu-protocol-in-the-bootloader-on-stm32-mcus-stmicroelectronics.pdf
- Local: `soul68/docs/CASE-FREE.md`, `soul68/docs/research/case-free-install.md`, `research/any-keyboard-2026-12-16/{universal-route,chip-families}.md`, `soul68/app/{flasher,casefree,dfu}.mjs`, `/tmp/wt3/app-{wooting,nuphy,keychron}/app/*.mjs`
