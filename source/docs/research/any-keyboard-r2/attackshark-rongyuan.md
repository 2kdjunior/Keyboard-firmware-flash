# Attack Shark + RongYuan RY5088: case-free install, round 2

Researcher: round-2 Attack Shark / RongYuan agent, 2026-12-16. Public sources only.
Nothing was run on hardware, no vendor binary was executed. The only firmware
file I decoded, I read with `python -I` in an empty scratch dir from a public
repo (`echtzeit-solutions/monsgeek-akko-linux` `firmwares/2949-v408/resources/x1`).

Builds on, and does not repeat, round 1:
`soul68/docs/research/{attackshark,case-free-install}.md`,
`soul68/docs/{OTHER-BRANDS,CASE-FREE}.md`, `app/ry_models.mjs`,
`research/any-keyboard-2026-12-16/{nuphy-drunkdeer-others,chip-families,universal-route}.md`.
Known going in: RY5088 = Artery AT32F405; entering RongYuan update mode (502A)
erases the app; RongYuan's cloud (`api2.rongyuan.tech:3816`) has stock images
for 34 of 291 models. This pass asked whether there is *any other* case-free way
to get a stock image, or to avoid needing one.

---

## Bottom line

The task's four "other ways" resolve as:

1. **Do the vendors' Windows driver installers bundle offline firmware?**
   **Attack Shark: no.** Akko/MonsGeek desktop: no. Epomaker: yes but only for
   mechanical boards, none HE. The one real new lever is the **`ry_upgrade.exe`
   offline package** that vendors' support teams e-mail per model.
2. **New: the `ry_upgrade` package's firmware blob is decodable offline with no
   key.** Prior notes called the `x*.dat`/`x1` payload "WinZip-AES encrypted".
   That is wrong — `echtzeit` solved it and I reproduced it: it is raw DEFLATE
   with a 203-byte junk header, decoding byte-for-byte to
   `bootloader(0x5000) + app(0x5200) + trailer`. So **any model for which an
   owner can get the offline updater from the maker** yields a byte-exact stock
   image → case-free, even when the cloud returns "Record not found".
3. **Public GitHub dumps:** a few *more* real images exist publicly, but almost
   none are Attack Shark. `echtzeit` commits MonsGeek **M1 V5 TMR 2679 and 2949**
   full images (cloud says "not found" for both). HallJoy and sharkfin ship
   **hashes/catalogs only, no images.**
4. **Read stock back over USB before update mode:** **no** for the app code.
   The 502A bootloader is upload-only; stock app firmware has no flash-read
   command (peek/poke is an `echtzeit` *patch*, custom firmware only). Config
   regions (keymaps/macros/magnetism/calibration) *can* be read with GET
   commands, but that is not the code image you need to return to stock.
5. **Update mode that does NOT erase the app:** **no.** Entry to 502A
   auto-erases 70 pages (`0x08005000-0x08027FFF`) before USB init. The only
   no-erase entry is ROM DFU via the BOOT pad — case open.

**Net effect on case-free coverage:** the clean, automatable count stays at
**34 cloud models + the handful of public community dumps** (MonsGeek M1 V5 TMR
2679/2949, plus whatever an owner has already dumped). Beyond that, the honest
new path is **"ask the maker's OEM for the offline `ry_upgrade` package, and let
Soul extract the stock image from it"** — this is bigger than the cloud (AKKO
support sent a V501 package for dev_id 4211 that the cloud does not serve) but it
is **not automatic**: it needs the user to obtain the package. No route found
makes the ~45 image-less Attack Shark models case-free without either the cloud,
a community dump, a support package, or the BOOT pad.

---

## 1. Vendor Windows installers — do they carry firmware?

### Attack Shark — NO embedded firmware
- Attack Shark HE boards use the RongYuan web driver at **`qmk.top`** (the
  "iot driver") and/or the desktop **`ATTACK_SHARK_V4_Setup_*.exe`** (Electron +
  `iot_driver.exe` Rust bridge). Both fetch firmware on demand from
  `api2.rongyuan.tech:3816`; neither bundles an image.
  - HallJoy statically 7-Zip-extracted `ATTACK_SHARK_V4_Setup_20260429.exe`
    (AppVersion 3.2.17, IOTVersion 222): "Firmware images not found inside."
    Source: `PashOK7/HallJoy` docs/research/ATTACK_SHARK_PRO_RECON_2026-09-12.md.
  - Desktop zips live at `https://download.attackshark.pro/ATTACKSHARK/<MODEL>/ATTACKSHARK<MODEL>.zip`
    (X68HE, X68PROHE, X82PROHE, R68HE, …), ~100 MB each. HallJoy acquired
    several; all contain the Electron app + model JS + `iot_driver`, no `.bin`.
    (Two `.bin` files found are Electron/V8 snapshots.) Same for the Chinese
    package `attackshark.cn/upload/202511031709021.zip` (RAR5 NSIS installer).
  - attackshark.com "Driver Download" page lists ~29 boards (R86 HE, R98 HE,
    M36 HE, R68 HE, R82 HE, X68 HE, R85 HE, X68 MAX, K86, X65 HE, X65 PRO HE,
    X68 PRO HE, X82 PRO HE, …) — names only, no file links, no firmware, no
    update tool. https://attackshark.com/pages/driver-download ,
    https://attackshark.com/collections/keyboard-support
- Attack Shark support **refuses to send firmware dumps** ("company policy").
  Deskthority X68HE-stuck-in-boot thread: official support said they can't help;
  a user ("Atom", 27 Dec 2025 edit) said Attack Shark is only the brand, got the
  manufacturer to upload X65HE firmware to the servers, and recovered via the
  `qmk.top` webdriver with the correct Device ID. No firmware file was ever
  posted in the thread. https://www.deskthority.net/viewtopic.php?p=524385

### The `ry_upgrade.exe` offline package — the real lever (NEW)
- When the cloud lacks a model, RongYuan OEMs (AKKO, MonsGeek, etc.) e-mail an
  offline **`ry_upgrade.exe`** bundle (RyUpgrade Tool 1.1.22 / 1.2.12, Rust+Slint)
  with a `resources/` folder: `tool_config.json` (targets `id` = dev_id,
  `merge_upgrade:true` → rewrites boot+app+config in one pass), `support_config.json`
  (USB table, names boot method `RY5088` for `3151:502A`), and `x1…x7` payloads.
  Source: `PlayerintheBUG/monsgeek-m1v5-recovery` docs/09; `echtzeit` 2949-v408/resources.
- **The payload is NOT encrypted.** `echtzeit` reverse-engineered the `x1` format
  and I reproduced it on the committed public `2949-v408/resources/x1`:
  - Format: raw DEFLATE where bytes 1..202 (0xCB) are junk; decode =
    `data[:1] + data[0xCB:]`, then inflate (window -15).
  - Decoded 62,884 B → 155,363 B = `bootloader (0x5000)` +
    `"AT32F405 8KMKB  "` header at 0x5000 + app + trailer.
  - The app matched the separately committed reference `firmware_2949_v408.bin`
    for its first 0x206F0 bytes; the only 16 differing bytes are a version/CRC
    tail and a 2019-byte trailer. So the extraction is byte-exact up to a
    version stamp.
  - Three distribution formats all decode to `bootloader + app + trailer`:
    **raw DEFLATE** (`EC BD …`, what the cloud serves), **x1 bundle**
    (`EC …` + 202 junk bytes, inside `ry_upgrade.exe`), **ZIP** (`PK…`,
    `firmwareFile.bin`, older devices). Source: `echtzeit` docs/… `UPGRADE_DUMMY.md`.
- **Implication for Soul:** add an importer that accepts a user-supplied
  `ry_upgrade` package (or its `x1`) and extracts the stock image with this
  decoder — no AES key, no running the vendor exe. That turns "the maker sent me
  the offline updater" into a case-free stock backup for Soul, for *any* dev_id,
  not just the 34 on the cloud. (The prior round-1 note "one-way unless the
  maker's support sends an updater" can be upgraded: the updater's image is now
  extractable.)

### Epomaker / Akko / MonsGeek self-hosted — HE not covered
- Epomaker self-hosts per-model **`…_upgrade_tool.zip`** on its own CDN (e.g.
  `TH80SE_tri_V502_ID_886_upgrade_tool.zip` at `cdn.shopify.com/s/files/1/0280/3931/5529/files/…`).
  These are standalone RyUpgrade bundles (same extractable format). **But the
  32-post Epomaker firmware blog has zero HE/magnetic entries** — all mechanical
  (TH80, P75, Shadow, NIZ, Feker). So no HE image via Epomaker's site.
  https://epomaker.com/blogs/firmware (pages 1-5)
- Akko download centers list firmware zips only for old mechanical boards
  (3068/3087/3108). No HE/magnetic (MOD007 HE, 5075B/5087B HE, MOD68 HE, TAC75,
  FUN60, M1 V5) firmware file — those are "online upgrade" via the Cloud Driver
  only. https://akkogear.eu/pages/download-center
- So: the self-hosted-package pattern exists, but no vendor publicly self-hosts
  an HE RY5088 image today.

---

## 2. Public GitHub dumps — what real images exist

| Repo | Pinned | Ships actual images? | Which |
|---|---|---|---|
| `dot-agi/ry5088-flasher` (MIT) | 2a7db6a | **No** — SHA-256 manifest + dev table only; fetches from cloud | — (manifest has 55 entries incl. RF/mouse) |
| `echtzeit-solutions/monsgeek-akko-linux` | 2ad20dc | **Yes** | MonsGeek **M1 V5 TMR 2679 v402, 2949 v407/v408** (full 256 KB + app), RY6108 dongle, PAN108 dump, one `x1` package. README also lists images it *downloaded from cloud* (not committed): 2116 Storm68, 2450 Skyloong GK75, 2454 Keydous NJ81, 2626 Cherry K5 TMR, 2816, 3098 |
| `PlayerintheBUG/monsgeek-m1v5-recovery` | 53ee67e | **No** (references donor dumps, does not commit them) | — |
| `PashOK7/HallJoy` | 2cb2671 | **No** — hashes, matrices, protocol only; explicitly does not redistribute images | — |
| `dniminenn/sharkfin` | 5402ec2 | **No** — device/keymap/matrix catalog only | — |
| `Krodity/fun60-custom-firmware` | — | its own open FW; reference only | — |

Key points:
- **No Attack Shark image exists in any public dump** beyond the 3 already on the
  cloud (X65HE 2268 v309, X68 MAX 2755 v504, X82 Pro HE 2935 v503).
- The echtzeit **M1 V5 TMR 2679/2949** images are genuinely new: the cloud returns
  "Record not found" for both (and for most M1/M2/M3 V5). Soul could bundle or
  accept these for exactly those dev_ids to make M1 V5 TMR case-free.
- Caveat echtzeit stresses: a donor **app** image from another dev_id boots (the
  header string is identical), but the keymap/matrix/Hall-table may be wrong.
  Never flash another unit's **calibration** or **bootloader**. So a donor image
  is a bring-it-back-to-life measure, not a true "stock" for a different model.

---

## 3. Read stock back over USB before update mode? — NO (app code)

- RY bootloader (`3151:502A`): **upload-only, no read command.**
  (`echtzeit` HARDWARE.md:162; m1v5-recovery docs/02.)
- Stock **app** firmware: no documented flash-read of the code region. The
  `peek`/`poke` commands (0xEB/0xEC, cap bit 7, read ≤48 B) exist **only in
  echtzeit's patched custom firmware**, never in stock. (`echtzeit`
  PROTOCOL.md §PEEK, FIRMWARE_PATCH.md §7.)
- What stock GET commands *can* read back over USB (useful for Soul's
  config backup, not for the code image): `0x8A` GET_KEYMATRIX, `0x8B` GET_MACRO
  (has a known 512-vs-256 stride bug — odd indices read wrong),
  `0xE5` GET_MULTI_MAGNETISM, `0xFE` GET_CALIBRATION, `0x87/0x8C` LED.
- `0x8F` **GET_INFOR / GET_USB_VERSION returns the 16-bit dev_id directly**
  (verified: ry5088-flasher `infor_id = [low,high]`, LE16 = dev_id; 2268 →
  [220,8]). So Soul must pick the image by the `0x8F` dev_id, never by PID.
- Therefore: to obtain the stock app code image without the cloud/package, you
  must use **ROM DFU** (BOOT pad, case open; FAP=0xA5 on MonsGeek keyboards =
  readable, **unverified on Attack Shark**) or **SWD**. Once *Soul* is running it
  can itself read all 256 KB and jump to ROM DFU in software — but that is after
  the first flash, too late to recover a stock you never saved.

---

## 4. Update mode that doesn't erase the app? — NO

- Entry to `502A` (mailbox `0x08004800 == 0x55AA55AA`, or a bad chip-ID at
  `0x08005000`) **auto-erases 70 pages `0x08005000-0x08027FFF` before USB init**,
  every time. Unavoidable. (`m1v5-recovery` docs/02; round-1 notes.)
- The vendor's own `merge_upgrade` package still enters `502A` first (app erased),
  then rewrites boot+app+config in one session from the package. There is no
  "peek then revert" through the bootloader.
- Only ROM DFU (`2e3c:df11`, BOOT pad) never erases by itself (per-page erase on
  demand), so it allows dump-then-write — but it is case-open.
- No key-held / GPIO / boot-timeout entry into 502A exists (disassembly: only the
  two conditions above). So no case-free, non-erasing entry.
- Stock app firmware has **no bounds checking** on chunked SET commands and on
  `profile_id`/`macro_id`/`slot_id` (echtzeit `bugs/oob_hazards.txt`): a crafted
  `SET_MACRO macro_id>=56` or `SET_USERPIC slot_id>=6` can write arbitrary flash
  pages or overwrite the stack return address → code execution on the MCU over
  unauthenticated USB HID. **Not a safe or reliable case-free install route**
  (model-/version-specific RAM/flash layout, high brick risk), but noted as a
  theoretical no-DFU code-exec primitive. I do **not** recommend building on it.

---

## 5. Per-model table (chip / USB IDs / dev_id / stock image / verdict)

USB VID `0x3151` unless noted. Update mode for every RY5088 row = `3151:502A`
(confirmed platform-wide on MonsGeek/Akko; "USB Keyboard Boot" seen on a stuck
Attack Shark X68HE but never captured with its PID). dev_id = `0x8F` reply.
"Image" = public stock image source. Platforms: **RY5088 = AT32F405 (Soul AT32
target)**; **yc3121 / yc3123 = YiChip (not a Soul target)**; **ry6602 / ry6609 =
RongYuan SoC lines, not AT32 (not a Soul target)**; **pan1086 = Panchip SoC**.

Sources: [SF] `dniminenn/sharkfin` devices.json/extra.json; [RYF]
`dot-agi/ry5088-flasher` ry5088_devices.json; [HJ] `PashOK7/HallJoy`;
[EZ] `echtzeit-solutions/monsgeek-akko-linux`; [HAG] `adapt-to-it/he-analog-gamepad`.

### Attack Shark — the models the task named + key siblings

| Model | dev_id | Normal VID:PID | Chip / platform | Stock image | Case-free verdict |
|---|---|---|---|---|---|
| **X65 HE** | 2268 | 3151:502D | RY5088 / AT32F405 | **cloud v309** (sha `503940…`) [HJ][RYF] | **YES (cloud)** |
| X65 HE (old) | 1025 | 3151:4010 | YiChip yc500 [SF] | none | No (not AT32) |
| **X68 HE** | 2270, 2472, 2902 | 3151:502D | RY5088 [SF][RYF] | none (API: not found) | Recovery only (BOOT pad) or support `ry_upgrade` pkg → extract |
| X68 HE BR | 3957 | 3151:5029 | RY5088 [SF] | none | Recovery / support pkg |
| X68 HE V2 | 4298 | **39AB:9016** | RY5088 [SF] | none | Recovery / support pkg; 39AB IAP PID unconfirmed |
| **X68 MAX** | 2755; 3796(39AB:9016) | 3151:502D | RY5088 | **cloud v504** (sha `d90446…`) [HJ][RYF] | **YES (cloud)** for 2755 |
| X68 Pro HE | 2370, 2901 | 3151:502F | RY5088 [SF][RYF] | none | Recovery / support pkg |
| X68 Ultra | 2650, 2833 | 3151:5030/5028 | RY5088 [SF][RYF] | none | Recovery / support pkg |
| X65 Pro HE | 2308, 2938 | 3151:502F/5030 | RY5088 [SF][RYF] | none | Recovery / support pkg |
| X65 / X65 Ultra | 2942; 4328 | 3151:5029/502F | RY5088 [SF] | none | Recovery / support pkg |
| X60 / X63 HE | 2929; 4436 | 3151:5029/502D | RY5088 [SF] | none | Recovery / support pkg |
| **X82 Pro HE** | 2356; 2935 | 3151:502F/5030 | RY5088 | **cloud v503** (2935, sha `0ce46d…`) [HJ] | **YES (cloud)** for 2935 |
| X82 HE | 3086, 4327 | 3151:5030/502D | RY5088 [SF] | none | Recovery / support pkg |
| **X85 Ultra** | 2769, 2852 | 3151:5030 | RY5088 [SF] | none | Recovery / support pkg |
| **"X85 HE" (X85 Pro / Max)** | 1724; 2864, 2952, 3451, 3504 | 3151:4015/5002 | **YiChip yc3121 / yc3123** [SF][RYF] | none | **No (not AT32)** — the X85 line is mostly YiChip; only "X85 Ultra" revs are RY5088 |
| X85 (ry6602 rev) | 4039 | 3151:502D | **ry6602** [SF] | none | No (not AT32) |
| **K86 HE** | 1168; 2730; 4094 | 3151:4015/5002/5056 | **YiChip yc3121 (1168), yc3123 (2730), ry6602 (4094)** [SF][RYF] | none | **No (not AT32)** — no RY5088 K86 revision found |
| **R75 Pro HE** | 2756 | 3151:502F | RY5088 [RYF] | none | Recovery / support pkg |
| **R65 HE** | — | — | not in any catalog [guess: not a real/current SKU, or very new] | — | Unknown — identify by `0x8F` first |
| R68 HE | 3650 | 3151:502D (field 5029) | RY5088 [HJ][SF] | none | Recovery / support pkg |
| R82 HE / R82 Pro HE | 2844; 2798 | 3151:502D/502F | RY5088 [HJ][SF] | none | Recovery / support pkg |
| R85 HE / Ultra | 3123; 2968 | 3151:5029/5030 | RY5088 [HJ][SF] | none | Recovery / support pkg |
| R86 HE / Pro / Pro HE | 3909,3973,3910,2982,2793 | 3151:5029/5030 | RY5088 [SF] | none | Recovery / support pkg |
| R86 Ultra | 3477 | 3151:504C | **ry6609** [SF] | none | No (not AT32) |
| R96 Pro / Ultra | 3774, 3788 | 3151:504C | **ry6609** [SF] | none | No (not AT32) |
| R98 HE / Pro / GT / Ultra / Pro HE | 3743,3754,3748,3737,3903,4068 | 3151:5029/5030 | RY5088 [SF][RYF] | none | Recovery / support pkg |
| X87 Ultra | 2660, 2852 | 3151:502D/5030 | RY5088 [SF] | none | Recovery / support pkg |
| X87 Ultra (ry6609 rev) | 3438 | 3151:504C | **ry6609** [SF] | none | No (not AT32) |
| X96 / X98 HE | 2792, 2964 | 3151:5030 | RY5088 [SF] | none | Recovery / support pkg |
| X98 Pro / X820 (YiChip/ry6602 revs) | 1996,2804,2864,2934,3461,3865,3922,4109 | 3151:4015/5002/5056 | **yc3121 / yc3123 / ry6602** [SF][RYF] | none | No (not AT32) |
| X83 HE | 4456 | **39AB:9016** | RY5088 [SF] | none | Recovery / support pkg |
| X83 Pro / Air / X83 Ultra | 3870,3886,3908,3920,3991,4412 | 3151:5056/504C, 39AB:9007/9008/9016 | mixed: 3886 **RY5088**(39AB); others **ry6602/ry6609** [SF] | none | 3886 recovery/pkg; rest No (not AT32) |
| K85 (RY revs) | 2552, 2978, 3334 | 3151:502D/5030 | RY5088 [SF][RYF] | none | Recovery / support pkg |
| K85 (YiChip rev) | 1466 | 3151:502D | **YiChip yc3121** [SF][RYF] | none | No (not AT32) |
| Beat75 | 2633 | 3151:5030 | RY5088 [SF][RYF] | none | Recovery / support pkg |
| X86 | 2408; 1967 | 3151:5025/4015 | **Panchip pan1086 (2408) / YiChip (1967)** [RYF][SF] | none | No (not AT32) |
| M86 | 4012 | 3151:5056 | **ry6602** [SF] | none | No (not AT32) |
| **M36 HE** (likely = AttackShark "K13", 36-pos) | 3733 [guess] | 3151:502C | **YiChip yc3123** [SF][HJ] | none | **No (not AT32)** [guess — "K13↔M36 HE retail relation unresolved" per HJ] |
| **AK029 V2** (Attack Shark × AJAZZ) | 4106, 4110; 4244 | 3151:5030; 5029 | **RY5088 (4106/4110); ry6602 (4244)** [SF] | none | 4106/4110 recovery/pkg (AT32); 4244 No (not AT32). Identify by `0x8F` |
| K86 RGB / K75 RGB / K13 (non-HE) | 922,1343,1679,… | 3151:4015 | YiChip yc500/yc3121 | none | No (not AT32) |

### Sibling brands (same RY5088 platform, wider Soul coverage)

| Brand / model | dev_id | VID:PID | Platform | Image | Verdict |
|---|---|---|---|---|---|
| MonsGeek FUN60 / FUN60 Pro/Max/Ultra, FUN68 | 2299,2304,2305,2306,2307,2352,2381,2387,2464,3091 | 3151:502x | RY5088 | **several on cloud** (2299,2304,2305,2306,2307,2352,2381,2387) [RYF][HJ] | **YES (cloud)** for the listed ones |
| MonsGeek M1 V5 TMR / M3 V5 | 2247,2536,2679,2949,4211; 2585 | 3151:5030/5028, 38EE | RY5088 | **cloud: no**; **public dump (echtzeit): 2679, 2949**; AKKO support pkg: 4211 V501 | **YES** for 2679/2949 via public dump; others recovery/pkg |
| Akko MOD007 V5 HE, MOD68 HE, 5075B/5087B HE, TAC75 | 2453, 3163, 3091, … | 3151:5029/5028 | RY5088 | cloud: mostly "not found" (3163, 3162, 3341, 3378 all not found) [HJ] | Recovery / support pkg |
| Ajazz AK680 MAX, ALUX, NS6x/8x | 2255,2336,2343,2371,… | 3151:5025/5027 | RY5088 | cloud: 0/17 [round-1] | Recovery / support pkg |
| Epomaker HE75 Mag, M65, HE108, KIIBOOM-68C | 2520,2550,2586,… | 3151:502x | RY5088 | cloud: ~0/9; site has none | Recovery / support pkg |
| Keydous NJ81-CP / NJ98-CP | 2454; 2576, 3793 | 3151:5028/5030 | RY5088 | **cloud: 2454 v408 yes** (sha `52a8fe…`); 3793/3496 "not found" [HJ] | 2454 **YES (cloud)**; others recovery/pkg |
| Skyloong GK75, Gamakay TK75 HE, Cherry MX8.2/K5 TMR, VKMS, Hator, TITAN68HE, ROYALAXE X68 | 2450,2334,2494,2626,2227…,2116,2485 | 3151:502x, 14154, 1130 | RY5088 | **several on cloud** (2450,2494,2116,2485,VKMS set) [RYF] | **YES (cloud)** for listed |
| Yunzii, Womier SK/M68 HE, DrunkDeer | various | 3151:502x; 352D | RY5088 (Womier/Keydous checked are RY5088); DrunkDeer A75/G65 = **RongYuan RY7203 encrypted, chip unconfirmed** | mostly none | RY5088 ones recovery/pkg; DrunkDeer encrypted = No |

Notes:
- **39AB:9016 / 39AB:9007 / 39AB:9008** are newer RongYuan VIDs on some 2025-26
  Attack Shark boards (X68 HE V2, X68 MAX 3796, X83 HE/Pro). The IAP PID behind
  them is **not confirmed** to be `502A` — verify per unit before any flash.
- **Growing share of 2025-26 Attack Shark HE SKUs are NOT AT32** — they are on
  RongYuan's own **ry6602 / ry6609** SoCs or **YiChip yc3123** (K86, M86, X85
  Pro/Max, X98 Pro, X820, X83 Pro, R86/R96 Ultra, X87 Ultra ry6609 rev). Soul's
  AT32 route cannot touch these. The dev_id/`0x8F` check must gate on platform,
  not just VID:PID.

---

## 6. Concrete recommendations for Soul

1. **Add a `ry_upgrade`-package / `x1` importer** (no vendor exe, no AES):
   decode = `data[:1] + data[0xCB:]` → inflate(-15) → slice `[0x5000:]` for the
   app, `[0:0x5000]` for the bootloader. Also accept raw-DEFLATE (`EC BD…`) and
   ZIP (`firmwareFile.bin`). Verify `"AT32F405 8KMKB"` at 0x5000 and the `0x8F`
   dev_id. This makes **any** model case-free once an owner gets the offline
   updater from the maker — the single biggest reach beyond the 34 cloud models.
2. **Bundle/accept the public community dumps** keyed strictly by `0x8F` dev_id:
   MonsGeek **M1 V5 TMR 2679 and 2949** (echtzeit, cloud has neither). Refuse to
   apply a dump to any other dev_id (donor images boot but mis-map).
3. **Pick the image and the Soul target by `0x8F` dev_id + platform**, never by
   VID:PID. Maintain a platform map so the app refuses non-AT32 boards
   (yc3121/yc3123/ry6602/ry6609/pan1086) with a clear "not an AT32 board" message
   rather than attempting a flash.
4. **Keep the honest UI rule:** case-free only where a stock image is in hand
   (cloud, decoded package, or community dump). Everything else → recovery mode
   (BOOT pad), where Soul dumps the whole chip first.
5. **Do not pursue** the stock-firmware OOB-write code-exec primitive as an
   install route (model-specific, high brick risk, no stock-restore benefit).
6. Open questions still needing one physical board: 502A PID + "USB KEYBOARD
   BOOT" string actually captured from an Attack Shark unit; Attack Shark FAP
   status (MonsGeek is 0xA5/readable, Attack Shark unverified); the 39AB-VID IAP
   PID; HS-vs-FS USB per model.

### Source URLs
- https://github.com/dot-agi/ry5088-flasher (MIT; cloud API, dev table, sha manifest)
- https://github.com/echtzeit-solutions/monsgeek-akko-linux (x1 decode, M1 V5 dumps, OOB bugs, peek/poke patch)
- https://github.com/PlayerintheBUG/monsgeek-m1v5-recovery (ry_upgrade package layout, boot process, ROM DFU)
- https://github.com/PashOK7/HallJoy (Attack Shark family dev_ids, cloud results, matrices)
- https://github.com/dniminenn/sharkfin (device/platform catalog incl. ry6602/ry6609/yc3123)
- https://github.com/Krodity/fun60-custom-firmware ; https://github.com/adapt-to-it/he-analog-gamepad
- https://www.deskthority.net/viewtopic.php?p=524385 (X68HE stuck in boot; support refuses dumps)
- https://attackshark.com/pages/driver-download ; https://attackshark.com/collections/keyboard-support
- https://epomaker.com/blogs/firmware (upgrade_tool.zip pattern; no HE images) ; https://akkogear.eu/pages/download-center
- https://attackshark.com/products/attack-shark-x-ajazz-ak029-wired-one-handed-gaming-keyboard ; https://manuals.plus/asin/B0FRB23FGJ (AK029: magnetic, 8K, AJAZZ driver)
- https://attackshark.com/products/attack-shark-m36he-one-handed-hall-effect-magnetic-switch-keyboard-5-layer-noise-reducing-8khz-polling-rate-for-pc-mac (M36 HE: "custom high-frequency chip", 8K)
- api2.rongyuan.tech:3816/api/v2/get_fw_version (cloud; blocked from this sandbox — results cited from HJ/RYF/EZ)
