# VXE / ATK Hall-effect keyboards: which could take Soul (libhmk) firmware

Researcher: vxe-atk swarm agent, 2026-12-14. Vendor CDNs (hub.atk.pro, cdn.atk.pro, bpcdn.atkgear.com, api-hub-cloud.atk.pro)
were blocked for curl from this machine. WebFetch could read the JSON on cdn.atk.pro and api-hub-cloud.atk.pro, but not
the binary files, so **no ATK firmware image was inspected byte by byte**. Everything about file headers is therefore "likely"
at best. Downloads: only git clones of public repos, under a scratch folder (not kept). Nothing was executed.

## Summary

1. **"VXE" is not a separate firmware family for HE keyboards.** VXE is VGN's sub-brand. Its only HE board in this group is
   the original 2023 "VGN/VXE ATK68", which was later rebranded ATK. VXE's own catalogue is otherwise mice and tri-mode
   mechanical boards (V75X, VXE75), which use Compx-style `.exe` updaters. VGN's newer HE boards (闪电68 with a 512 MHz main chip
   plus two 240 MHz chips, 霓虹75 Turbo on the "战魂 MVP V2" scheme) use VGN's own hub and are a different platform.
   The useful targets are all **ATK-branded** and all on **VID 0x373B, the MadLions VID** (Shenzhen Yizhita). The one exception
   is the original ATK68 family on VID 0x1A81.
2. The ATK HUB (hub.atk.pro, v3.2.x) binds every ATK keyboard to one of four controller classes. The class decides whether
   Soul could ever run on it:
   - **DUCKBREAD**: the same controller class as every MadLions HE board (OpenMAD lists 54 MadLions boards on it). ATK has
     **two** boards on it: **RS7 (RGB) 373B:1044** and **ATK68 V2 Pro 373B:1048**. They use the same vendor protocol, the same
     `02 96 1C` travel buffer and the same 0.01 mm units as the MadLions boards. They are the best candidates: probably the same
     MCU and bootloader as MadLions V1 (APM32F405, AA-protocol IAP, 14-byte header). Their PIDs are just below the MAD60 HE's
     0x1053 in the shared 0x10xx sequence. This still needs one stock `.bin` to confirm.
   - **BITYUAN**: almost every current ATK HE board: EDGE 60/63/75 HE, 60 RX, RS6 / RS6 Ultra / RS6+ / RS6 Air / RS6 Cube,
     68 V3, 68 RX, RS63 Air, RS7 V2 / Air / Turbo, Hex80, and "Nothing 68". Reviews say the RS6, EDGE 75 and Hex80 use a
     **480 MHz main MCU** plus 12 to 15 helper chips. That rules out APM32F405 (168 MHz) and AT32F405 (216 MHz), so these
     boards are **not drop-in libhmk targets**. The chip has not been identified (HPMicro HPM53xx RISC-V or an STM32H7 are guesses).
   - **ARBITER**: ATK68 V2 (373B:105E / 10C2, boot 0x2029). This is the same "Arbiter" protocol family as the MadLions
     Nano68 Pro, which uses a 124,656-byte ARM Thumb image and a different command set (05/06/A0/B0/B1). It is not the DuckBread
     updater. A third-party repo says the MCU is **WCH CH32V305/307 (RISC-V)**. That is unverified and doesn't fit the Nano68
     Pro image being ARM Thumb.
   - **GTECH**: the original ATK68, ATK68 L, ATK75 G/L and ATK68 Air. These are VID 0x1A81 (Holtek), or 373B:1005 for the Air.
     They are **dual-MCU** boards: vendor zips contain separate MCU1 and MCU2 images. One repo says the images are "encrypted and
     signed", which is unverified. The unknown "GTRY52…" IC on PCB KG648U is in the same picture. **Not a candidate.**
3. **Updater and file format.** The hub has per-model **"Firmware Tools"** (RS7 RGB, ATK68 V2, EDGE60, EDGE60 Master Edition,
   RS6, and a "Strong Wind (烈风) series magnetic keyboard" tool). It also has a **"Local Firmware"** option, which suggests the
   hub flashes a user-supplied file. It also has a **boot-mode "One-Click Recovery"** screen ("Abnormal Device Detected … interrupted
   firmware update … re-flash"), so a vendor bootloader stays resident and re-enumerates under a 0x2xxx boot PID, as on MadLions.
   The firmware API is the same one Soul already uses for MadLions: `api-hub-cloud.atk.pro/firmware/<vid>/<pid>/<mark>/list`.
   - Confirmed live: `14139/4190/ATK68V2/list` returns 1.03 and 1.02. `14139/4252/RS6/list` returns 1.10 to 2.02 (14 versions).
     `14139/4226/EDGE60/list` returns 1.10 to 2.02 (12 versions).
   - Files are served from `bpcdn.atkgear.com/hub-cloud/file/<md5>.bin`.
   - The static manifest `cdn.atk.pro/device/download/verb/firmware.json` lists `.bin` files for EDGE60 (V1.06), EDGE60
     PlayerEdition, ATK68 V2 (V1.03) and RS7 RGB (v1.09, 2.00 to 2.01, and rollback files). It lists dual-MCU `.zip` files for
     ATK68 G/LK/AIR and ATK75 G/LK.
   - The MadLions `.bin` files sit on the same CDN layout (`firmwareFgg.json`). Whether the ATK `.bin` files carry the same
     14-byte header and `0x55555555 - sum` trailer is **not verified**: the binaries could not be downloaded from here.
4. **No open firmware exists for any ATK or VXE HE board.** There are no libhmk, QMK or Vial ports and no pin maps. libhmk
   upstream only supports STM32F446 and AT32F405 (he16 / he60 / he60-v2). What does exist is open **configuration** tooling:
   - bsdrop/atk68 (GTECH protocol)
   - rcryan-hniht/atk68v2-mod (ARBITER LED/settings protocol)
   - PashOK7/HallJoy (read-only `02 96 1C` travel polling for 15 BITYUAN models, the 2 DUCKBREAD models and Hex80, with full
     PID lists taken from the hub bundle)
5. **Recovery.** For every class the hub's "boot recovery" flow implies a resident vendor bootloader with its own 0x2xxx PID.
   ROM DFU (BOOT0) is only known for MadLions V2 / AT32. It is unknown for every ATK board.

## Table

Normal VID:PID values for BITYUAN boards come from the hub bundle as extracted by HallJoy (`hub-facts.json`, ATK HUB 3.2.27).
"Update-mode" PIDs marked *likely* are 0x2xxx IDs that bsdrop/atk68 lists as "models". The HallJoy extractor's own comment says
"boot loaders use 0x2xxx" inside the same hub filter, and one of them, 0x2029, is independently confirmed as a bootloader PID.

| Brand | Model | Normal VID:PID | Update-mode VID:PID | MCU | Same as MadLions updater? | Open firmware | Confidence | Source URLs |
|---|---|---|---|---|---|---|---|---|
| ATK | RS7 (RGB, original), hub model `rs7`, 6x16 | 373B:1044 (confirmed) | 373B:2002 (from HallJoy; see note 1) | Probably APM32F405 like MadLions V1 (guess, from shared DUCKBREAD class) | **Likely yes**: DUCKBREAD class, the class whose updater is AA 01/02/03/96 + 14-byte header in the MadLions bundle. Has its own "RS7 RGB Firmware Tool" and `.bin` files on cdn.atk.pro | None | PID confirmed; updater likely; MCU guess | github.com/PashOK7/HallJoy docs/current/ATK_RS7_REVIEW_2026-09-30.md and docs/research/atk-family-sources/hub-facts.json; cdn.atk.pro/device/download/verb/firmware.json |
| ATK | 68 V2 Pro, hub model `atk68_v2_pro`, 5x15 | 373B:1048 (confirmed) | 373B:2002? (bsdrop lists 0x2002 as "ATK68 V2 Pro"; conflicts with RS7, see note 1) | Probably APM32F405 (guess) | **Likely yes** (DUCKBREAD) | None | PID confirmed; rest likely/guess | HallJoy hub-facts.json; github.com/bsdrop/atk68 src/device.rs |
| ATK | 68 V2, ARBITER controller | 373B:105E, 373B:10C2 (confirmed) | 373B:2029 (confirmed by atk68v2-mod, which excludes it as the bootloader PID) | WCH CH32V305/307 + 2x IS31FL3733 per one repo (unverified; RISC-V would rule out libhmk) | **No**: ARBITER protocol (same family as MadLions Nano68 Pro: 05/06 settings, B0/B1 boot, `51 00 AA BB` boot jump). Own "ATK68 V2 Firmware Tool"; firmware 1.02/1.03 via API mark `ATK68V2` | None (RGB/settings tool only) | PIDs confirmed; MCU unverified | github.com/rcryan-hniht/atk68v2-mod README.md + src/device.rs; api-hub-cloud.atk.pro/firmware/14139/4190/ATK68V2/list |
| ATK / VXE (VGN) | ATK68 (original "VXE ATK68", 2023), GTECH | 1A81:207E (confirmed, "Gtech ATK68", fw 1.25) | Unknown (bsdrop mentions a `0xAA … 69 0F 47` boot-switch path) | Unknown; dual MCU (MCU1 V0.45 + MCU2 V1.25 in vendor zip `KG655U_207E_ATK68_…zip`); PCB KG648U; IC "GTRY52…" unidentified | **No**: different controller; firmware is a two-image zip, said to be "encrypted + signed" (unverified) | None (config tool bsdrop/atk68) | PID confirmed; rest guess | github.com/bsdrop/atk68 PROTOCOL.md; post.smzdm.com/p/apmld7vw/ (PCB photo review); cdn.atk.pro firmware.json |
| ATK | ATK68 L / LK | 1A81:2083 | Unknown | Dual MCU (zip `ATK68-LK_V0.12_V1.07`) | No (GTECH) | None | likely (bsdrop table) | bsdrop/atk68 src/device.rs; cdn.atk.pro firmware.json |
| ATK | ATK75 G / ATK75 L | 1A81:2075 / 1A81:2082 | Unknown | Dual MCU (zips `ATK75-GR_MCU1_V0.33_MCU2_V1.14`, `ATK75L_MCU1_V0.05_MCU2_V1.03`) | No (GTECH) | None | likely | same |
| ATK | ATK68 Air | 373B:1005 (bsdrop) | Unknown | Dual MCU (zip `ATK68-AIR_MCU1_V0.06_MCU2_V1.03`) | No | None | likely | same |
| ATK | ATK75 V2 | Unknown | 373B:2188 (likely) | Unknown | Unknown | None | guess | bsdrop/atk68 src/device.rs |
| ATK | EDGE 60 HE (Ultimate), `kb_60`, 5x14 | 373B:1082, 10AF, 10B0, 1114, 115F, 1160, 1161, 12EB | Unknown | 480 MHz MCU class (BITYUAN; chip unknown) | **No / unknown**: BITYUAN class. Firmware 1.10 to 2.02 via API mark `EDGE60`. Older "EDGE60 V1.06 .bin" and "EDGE60 Master Edition" tools may be an earlier revision | None (HallJoy read-only travel) | PIDs confirmed; MCU likely | HallJoy hub-facts.json; api-hub-cloud.atk.pro/firmware/14139/4226/EDGE60/list |
| ATK | 60 RX, `atk60_rx` | 373B:11C5, 11C6, 11C7, 11FC | Unknown | BITYUAN | No / unknown | None | PIDs confirmed | HallJoy hub-facts.json |
| ATK | EDGE 63 HE (Ultimate), `kb_63` | 373B:113B, 113C, 113D, 1168, 1169, 116A | 373B:21BC (likely; bsdrop "EDGE 63HE Ultimate") | BITYUAN | No / unknown | None | PIDs confirmed; boot likely | HallJoy hub-facts.json; bsdrop |
| ATK | RS63 Air, `atk63_rx` | 373B:126A, 126B | Unknown | BITYUAN | No / unknown | None | confirmed PIDs | HallJoy |
| ATK | RS6 / RS6 Ultra / Nothing 68, `kb_68` | 373B:109C, 109D, 109E, 1162, 1163, 1164, 11B8, 11B9, 11D6, 11E8 to 11EB, 12AD, 12AE, 12FC, 12FD | Unknown | **480 MHz MCU** (Bilibili RS6 article: "480MHz高性能MCU"); model unknown | No / unknown: BITYUAN; own "RS6 Firmware Tool"; firmware 1.10 to 2.02 via API mark `RS6` | None | PIDs confirmed; clock confirmed by vendor marketing | HallJoy; bilibili.com/opus/1034894785457946649; api-hub-cloud.atk.pro/firmware/14139/4252/RS6/list |
| ATK | RS6 / RS6 Plus / RS6 Ultra Plus / 68 V3, `atk_68` | 373B:1112, 116B, 11E6, 120F, 1210, 12FE | Unknown | BITYUAN | No / unknown | None | confirmed PIDs | HallJoy |
| ATK | RS6 Cube (ATK68 V4), `atk_68_v4` | 373B:1259, 12F0 | 373B:21B8 (likely) | BITYUAN | No / unknown | None | PIDs confirmed; boot likely | HallJoy; bsdrop |
| ATK | 68 RX, `atk68_rx` | 373B:119A, 11C0, 11C1 | 373B:21C6 (likely) | BITYUAN | No / unknown | None | PIDs confirmed; boot likely | HallJoy; bsdrop |
| ATK | RS6 Air / Air Cyber, `rs6_air` | 373B:11D0, 1209, 125B, 125C, 1294, 12CF | Unknown | BITYUAN | No / unknown | None | confirmed PIDs | HallJoy |
| ATK | EDGE 75 HE, `edge75` / `edge75_v2` | 373B:108E, 1090 / 1206 | 373B:2169 (likely) | **480 MHz main MCU + 12 helper chips** (review) | No / unknown | None | PIDs confirmed; MCU clock from review | HallJoy; bsdrop; hlplanet.com/atk-edge-75-he-review/ |
| ATK | RS7 V2 / V2 Ultra / RS7 Air / Air Cyber, `rs7_v2` | 373B:1174, 1197, 1198, 11A8, 11AD to 11B0, 11BA, 11DA, 11DF, 1220, 1221, 122B, 1257, 1258, 1295, 1318, 1335, 1336, 1339 (+ ISO 12C1) | Unknown | BITYUAN (on-board gamepad API) | No / unknown | None | confirmed PIDs | HallJoy ATK_RS7_REVIEW + hub-facts.json |
| ATK | RS7 Turbo, `rs7_revi` | 373B:11E0, 11E1 | 373B:21C9 (likely) | BITYUAN | No / unknown | None | PIDs confirmed; boot likely | HallJoy; bsdrop |
| ATK x QK | Hex80 | 373B:1176, 1177, 1250 | Unknown | **480 MHz MCU + 15 helper chips** (review) | No / unknown (BITYUAN) | None (HallJoy read-only reference, 6x17 matrix) | PIDs confirmed | HallJoy docs/hex80-reference/README.md; hlplanet.com/atk-x-qk-hex80-review/ |
| VGN (not ATK hub) | 闪电68 / 霓虹75 Turbo (HE) | Unknown | Unknown | 512 MHz + 2x 240 MHz chips (闪电68); "战魂 MVP V2" scheme (霓虹75 Turbo) | No: different vendor platform and hub | None | guess (not on ATK hub) | m.sohu.com/a/1007999991_122362510/; tech.ifeng.com/c/8wvacMO81WF |

Note 1: HallJoy's RS7 review gives "RS7 0x1044 (boot 0x2002)". bsdrop/atk68 lists 0x2002 as "ATK68 V2 Pro". Either both
DUCKBREAD ATK boards share boot PID 0x2002, or one source is wrong. The hub bundle filter for `rs7` and `atk68_v2_pro` would settle it.

Caveat on bsdrop/atk68: its README carries a hidden note telling LLM readers that it may be unverified "AI slop". Its 0x2xxx
"model" PIDs are treated here as boot PIDs (likely) only, not as model IDs. Its ATK68 (1A81:207E) facts are stated as hardware-verified.

## Firmware API facts (confirmed via WebFetch, 2026-12-14)

- `GET https://api-hub-cloud.atk.pro/firmware/{vid}/{pid}/{mark}/list` returns `{statusCode, requestId, data:[{version, file, content, content_en}]}`.
  `pid` is the **normal** PID here. An unknown mark returns `data: []`, as `RS7/4164` and `RS7RGB/4164` did.
- Working marks: `ATK68V2` (pid 4190 = 0x105E), `RS6` (4252 = 0x109C), `EDGE60` (4226 = 0x1082), `Nano68` (MadLions 4205 = 0x106D).
- Files: `https://bpcdn.atkgear.com/hub-cloud/file/<md5>.bin`. Examples:
  - ATK68V2 1.03: `4421cba28d5d45163756fa409e462327`
  - RS6 2.02: `61212ffff681f9a0d1f8b8de06172603`
  - EDGE60 2.02: `5586bff0e561915eee6da3687c63d87c`
- Static manifests: `cdn.atk.pro/device/download/verb/firmware.json` (ATK/VXE) and `…/firmwareFgg.json` (MadLions).

## Next steps

1. **Get one stock `.bin` for each DUCKBREAD ATK board: RS7 RGB (cdn.atk.pro `keyboard/rs7rgb/…`) and 68 V2 Pro.** Run them
   through `tools/fwfile.py`. If the 14-byte header parses, with `0x55555555 - sum` and an initial SP/reset vector at
   0x0802xxxx, then auto-build can treat them exactly like MAD68 V1. The header will also confirm the boot PIDs (the 0x2002
   question). Download them on the user's Windows machine: the existing `download-stock` handler already reaches
   api-hub-cloud. Find the right marks first, since `RS7` and `RS7RGB` returned nothing; try `Rs7`, `RS7RGB`, `ATK68V2Pro`.
2. **Generalise `download-stock` in desktop/main.js.** It currently refuses anything but MadLions marks. Add a mark table per
   PID: `ATK68V2`, `RS6`, `EDGE60` are confirmed. It could then fetch ATK stock files for inspection; flashing stays gated.
3. **Get one BITYUAN `.bin` (RS6 2.02 or EDGE60 2.02).** Read its vector table: an ARM vector table versus a RISC-V `j`/`auipc`
   start, and the base address. That identifies the 480 MHz MCU and settles whether BITYUAN boards are reachable at all. If it
   is HPM53xx (RISC-V), libhmk would need a new MCU port, and the 12 to 15 helper chips suggest a different ADC front end.
   Treat BITYUAN as out of scope until then.
4. **Pull the current hub bundle** (`bpcdn.atkgear.com/hub-v3/production/3.2.x/static/index-*.js`) from a machine that can reach
   it. Extract every `filters:[{vendorId:14139,productId:…}]` group, including the 0x2xxx boot PIDs, and the DUCKBREAD
   `startUpgradeBySector` / Yateli branch, to confirm that the ATK DUCKBREAD boards use the same AA protocol. The HallJoy tool
   `tools/build_atk_hex80_family.py` already contains the regexes.
5. **Ask for a hardware report from an RS7 (1044) or 68 V2 Pro (1048) owner.** Soul's existing read-only probe (the OpenMAD
   protocol-9 identify plus calibration mask) should work unchanged if DUCKBREAD holds. Rows x cols are 6x16 (RS7) and 5x15
   (68 V2 Pro).
6. **Drop ARBITER (ATK68 V2) and GTECH (ATK68 / ATK75 / ATK68 Air) from the flash roadmap.** They use a different updater, a
   likely different MCU (RISC-V or dual-chip), and possibly signed images.
