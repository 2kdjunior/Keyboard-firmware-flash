# Other Hall / magnetic / TMR keyboard brands (round 2, 2026-12-16)

Research agent, round 2. **Public sources only.** Nothing was run on any keyboard, no vendor program or downloaded
binary was executed, and nobody was contacted. This round covers brands that round 1 (`any-keyboard-2026-12-16/*.md`,
`soul68/docs/OTHER-BRANDS.md`) skipped or left as "unknown". It does not repeat Wooting, MelGeek, Keychron/Lemokey,
NuPhy, DrunkDeer, Akko/MonsGeek/Epomaker/Ajazz, AULA/Sonix/Bytech, VXE/ATK, Razer, SteelSeries or Pulsar, except
where a new fact changes a round-1 row.

**Where the facts come from**
- **The RongYuan board catalogs.** Two of them, both read as data:
  - `dot-agi/ry5088-flasher` `flasher/data/ry5088_devices.json`: 446 entries, taken from the MonsGeek/RongYuan V4 driver.
  - HallJoy `docs/research/protocol-catalogs/rongyuan-oem-records.json`: 479 records, taken from the Womier 3.2.15
    driver.

  The `name` field is RongYuan's own platform tag (`ry5088_*` = Artery AT32F405 + PAN1080; `yc3121_*`/`yc500_*` =
  YiChip). This is the strongest public evidence available for chip identity across ~100 small brands.
- **HallJoy (PashOK7/HallJoy) static firmware analyses.** These are notes on official vendor images: MCHOSE,
  Corsair, ASUS, Logitech, SparkLink, Fantech, Langtu, GravaStar and others.
- **Vendor pages, reviews and teardowns**, cited per row.

`[guess]` marks inference. `[likely]` means strong indirect evidence. A blank chip cell means not public.

## Verdict key (same as round 1)

| Verdict | Meaning |
|---|---|
| **case-free** | Soul can go on through the maker's own USB updater, case shut |
| **case-free cand.** | As above, but one fact is still missing, e.g. the update-mode PID on a non-3151 VID |
| **open case once** | BOOT pad / ROM loader once, then case-free |
| **probe** | SWD/WCH-Link probe or unknown-chip reverse engineering |
| **no** | Wrong CPU for Soul (RISC-V, 8051), signed/encrypted, multi-chip, or not Hall |
| **unknown** | No chip identity found in public sources |

Soul today runs on ARM only (AT32F405, STM32F405/446, APM32F405). Any RISC-V platform is "no" until a CH32V port
exists (round-1 chip-families.md §4 estimates M effort).

---

## Headline findings

1. **RongYuan RY5088 (Artery AT32F405) is the dominant platform by a wide margin.** The two catalogs hold
   **352 distinct RY5088 model names under 107 brand labels**. 213 of them belong to brands round 1 did not cover.
   These brands are all RY5088, so Soul AT32 + key finder already reaches them through the recovery-mode route:
   - Hator (14 boards, own VID 379A)
   - VGN Neon75 / "8670" (own VID 391D)
   - Yunzii RT75 Pro
   - Womier SK75 TMR / M68 HE Pro / SK61 HE
   - GamaKay TK75 HE V2 / TK75 TMR
   - KiiBoom Cybrix29 and 68C
   - Keydous NJ-CP V3/V4
   - Skyloong, FL Esports (腹灵), VKMS/Valkyrie, Titan Nation
   - **Cherry Xtrfy MX 8.2 Pro TMR / K5 Pro TMR** (VID 046A)
   - **MSI STRIKE 700 HE** (VID 0DB0)
   - **Lenovo Legion K98**
   - Colorful, Royal Kludge A72HE, ikbc, Meetion, Havit, Savio, EvoFox and more

   Eleven of this round's boards already have a stock image on RongYuan's server (case-free today if the updater PID
   matches): Hator ×5, Cherry MX8.2, Titan Nation ×3, GVSTONE ×2, G-Tune GMK-82, Nyfter 82K, Keydous NJ81-CP,
   Skyloong GK75, Royal Axe X68, VKMS ×4.
2. **SparkLink / XSYD ("星闪悦动 PlayJoy") is the #2 platform by reach**, and it is not one chip. The official
   SparkLink keyboard list has **552 USB identities** (VID 1CA6: 487, AULA 38A6: 35; also 17EF Lenovo, 2DC8 8BitDo,
   38EE MonsGeek, 391D VGN, 3151 …). Named models include:
   - Everglide SU75 Pro/Ultra, AE68 Max
   - Weikav EG75 HE
   - IPI Flash75 Pro
   - **AULA AG75**: round 1 had it as unknown; it is SparkLink V2.
   - IROK MG75 Pro / NA87 Pro / ND63 / Mercury68 / Mars68
   - WLMOUSE Ying75
   - Chilkey Slice75 HE
   - GravaStar Mercury V75
   - EWEADN DK/ES/Gamma75

   Three sub-families:
   - **XS105**: RISC-V, CH32V30x-like (round 1).
   - **XS117 / 1CA5**: **ARM Cortex-M** (GravaStar V75 is Cortex-M + RT-Thread; IROK MG75 Pro is a Cortex-M image).
   - **XS125**: the "Gemini / 双子芯 tri-chip" boards.

   The round-1 finding that the XSYD bootloader takes any offline .bin (TEA keys public) makes the **ARM SparkLink
   boards the best new case-free target after RY5088**, once one image's chip is identified.
3. **MCHOSE has three platforms in 21 models.** HallJoy's static survey of all 33 official M HUB images found:
   - 11 **WCH RISC-V** (app at 0x5000)
   - 8 **ARM Thumb** (app at 0x08008000): Mix 87 III, Ace 68 III / Air III / Air 2 / V2 III / Turbo 8K, Ace 75 8K;
     Ace 60 is also ARM, at 0x08004000
   - 2 boards on a **newer WCH core with two images** (Ace 68 GT, Ace 68 Turbo 16K) [guess: dual-core CH32H417]

   The ARM group is a Soul candidate; the rest is "no".
4. **Several "unknown" rows from round 1 now have a platform:**
   - **Corsair K70 MAX = NXP LPC55xx [likely].** Plain image at 0x10000, SP 0x20030000, USB stack called from
     on-chip ROM at 0x13001100.
   - **Logitech PRO X TKL RAPID = Nordic nRF52833 + "GTRY52" + a "GTRY12" Hall sensor per key.** The inner image is
     encrypted.
   - **ASUS ROG Azoth 96 HE and Falcata = Nordic nRF54H20 + Zephyr.**
   - **Fantech ATOM HE68 = Sonix SN34F280.** Its updater is the Sonix ISP tool.
   - **Langtu BOOM68 and Red Square Alumix Yotei = Sonix SN34F280** (0C45:80B5 / 80A2 / 80AC).
   - **Meletrix Zoom65 V3 HE and BOOG75/Zoom75 HE = the "KG…_MCU1" two-MCU GTECH family** [likely], the same ODM file
     naming as the original ATK68 (KG648U/KG655U, MCU1+MCU2).
5. **Many premium Western/"enthusiast" brands publish nothing about their chip.** The list includes IQUNIX, Lamzu,
   Luminkey, Varmilo, Arbiter Polar, Endgame Gear, Higround, HyperX, Turtle Beach, Sony INZONE, Razer V3 HE,
   Wobkey Rainy, Machenike, Darmoshark, Dareu and Durgod. TechPowerUp's teardowns of Varmilo Muse65 HE and Luminkey
   Magger68 say only "a USB microcontroller I was unable to identify" + analog muxes. They stay **unknown**. One stock
   firmware file or a PCB photo each would settle them.
6. **Brands with no Hall product found:** Wooblade, Montech (MKey Pro is mechanical), Mountain, Zowie, Mad Catz,
   Scyrox (mice), Kinetic Labs (a retailer). Leobog's Hi75 line is mechanical. **Ducky One X and Rapoo's magnetic
   line are inductive, not Hall**, so Soul's Hall sensing does not apply.

---

## The big table

Columns: brand | model(s) | chip | platform | USB IDs (normal / update) | update route & signing | Soul verdict | source.
"RY srv" = stock image on RongYuan's firmware server (`soul68/app/ry_models.mjs`), which enables the 2.11.0 case-free
route. RY5088 rows without "RY srv" are open case once: BOOT pad → 2E3C:DF11, as in `AT32-KEY-FINDER.md`.

### A. RongYuan RY5088 (Artery AT32F405 + PAN1080) — brands round 1 did not list

| Brand | Model(s) (catalog dev_id) | Chip | Platform | USB IDs | Update route / signing | Verdict | Source |
|---|---|---|---|---|---|---|---|
| **Hator** | Skyfall 65 MAG Ultra/Ultima 8K (HTK1860/3860 ±UA/EU: 2876, 2917-2920), Skyfall 80 MAG Ultra/Ultima 8K (HTK1880/3880 ±UA/EU: 2800, 2853, 2856-2858, 3627-3629), GEO65HE (2791), K2405, K2506 (3125/3126) | AT32F405 | RY5088 | **379A:1803** (wireless 379A:1809) / IAP PID on 379A **unknown** | RongYuan HID IAP, unsigned | **case-free cand.** for 2800, 2917-2920 (RY srv); others open case once | ry5088_devices.json; Womier catalog; HallJoy SUPPORTED_HARDWARE |
| Hator | HTK1100-4180 (non-"HE" k2505/k2506**mx** boards) | YiChip YC3123 | RongYuan yc3123 | 379A:1805/1806, 3151:5002 | RongYuan | no (and probably mechanical, not Hall [guess]) | ry5088_devices.json |
| **Cherry Xtrfy** | MX 8.2 Pro TMR (2494), K5 Pro TMR (2626) | AT32F405 | RY5088 | **046A:012D / 046A:0141**; IAP PID unknown | RongYuan IAP (MagCrate front end) | MX 8.2: **case-free cand.** (RY srv); K5: open case once | ry5088_devices.json; HallJoy RONGYUAN_BATCH_7 |
| **MSI** | STRIKE 700 HE (3409, 3595) | AT32F405 | RY5088 (`jc_gk8631`) | **0DB0:32C0, 0DB0:EBBE** | RongYuan IAP | open case once | Womier catalog |
| **Lenovo** | Legion K98 (3427) | AT32F405 | RY5088 (`sg_sg9009`) | 3151:5030 / 502A | RongYuan IAP | open case once | Womier catalog |
| **VGN** | Neon75 / Neon HE (2781, 2859, 2904, 2905, 3237), "8670" (3376, 3421, 3566, 3694), GK8640GW PRO (3371) | AT32F405 | RY5088 (`jc_gk86xx`) | 3151:502D/502F/5030/5054, **391D:2001** (VGN own VID), 374A:A236 | RongYuan IAP | open case once (391D IAP PID unknown) | both catalogs |
| VGN | 闪电68 / Lightning 68, Neon75 Turbo | 512 MHz + 2×240 MHz chips | VGN V-HUB, not RongYuan | unknown | V-HUB | no (multi-chip; round 1 vxe-atk.md) | round 1 |
| **Yunzii** | RT75 Pro (2445, 2865, 3100, 3755), B75 Pro (2555), "Gaming Keyboard" (2834) | AT32F405 | RY5088 | 3151:5029/5030 | RongYuan IAP | open case once | catalogs; HallJoy (RT75 Pro tester log) |
| Yunzii | RT68 (1725, 2300), RT75 (1753, 2573), RT80 (2068) | YiChip YC3121 | RongYuan yc3121 | 3151:4015 / 4035 | RongYuan | **no** | Womier catalog; HallJoy YUNZII_RT80 |
| **Womier** | SK75 TMR (2518, 3804), M68 HE Pro (3719), SK61 HE (3708), KF305 (3404) | AT32F405 | RY5088 | 3151:5029/5030, **39AB:9016** (M68 HE Pro) | RongYuan IAP | open case once | catalogs; HallJoy WOMIER_M68 |
| Womier | M68 HE, M68 HE V2, WD75 HE | not in catalogs | [guess] RY5088 | ? | ? | unknown | HallJoy brand sheet |
| **GamaKay** | TK75 HE (2334, 2501), TK75 HE V2 (3138 ISO, 3167 US), TK75 TMR (3590/3591), NS68, NS75, LK75, TK75-V6 | AT32F405 | RY5088 (`jk_tk75v5`, `hf_kf810`) | 3151:5029/5030 | RongYuan IAP; GamaKay also posts .zip packages | open case once | catalogs; HallJoy GAMAKAY |
| GamaKay | TK75HE (first 2024 units) | **YiChip YC3x** (TechPowerUp teardown) | YiChip | ? | ? | no | TPU review p.4 |

> [!warning] Contradiction
> TechPowerUp's 2024 TK75HE teardown shows a YiChip "YC3x-series" MCU. The RongYuan catalogs list TK75-HE boards
> 2334/2501 as `ry5088_*`. Both can be true: early units were YiChip, later revisions RY5088 [likely]. The dev_id
> (GET_INFOR 0x8F) tells them apart. Soul HE must check it and never assume by name.

| Brand | Model(s) | Chip | Platform | USB IDs | Update route / signing | Verdict | Source |
|---|---|---|---|---|---|---|---|
| **KiiBoom** | Cybrix29 (2886), Kiiboom 68C (2586, under Epomaker label) | AT32F405 | RY5088 | 3151:5029 / 502D | RongYuan IAP | open case once | catalogs |
| **Keydous** | NJ81-CP / V3 (2454, 3459), NJ80-CP V3 (3466), NJ98-CP V4 (3496, 2576), NJ68 Pro-CP | AT32F405 | RY5088 | 3151:5030/502F | RongYuan IAP | NJ81-CP 2454: **case-free** (RY srv); rest open case once | catalogs; HallJoy |
| **Skyloong** | GK61, GK68, GK75 (2450) | AT32F405 | RY5088 | 3151:5029/502D/5030 | RongYuan IAP | GK75: **case-free** (RY srv) | catalogs |
| **FL Esports (腹灵)** | GP75HE, MK870 HE, Blend HE, X80HE, NX68 Pro, NX108, K268, Q75HE, T80HE, APEX75, CMK75, D75 HE, D98 HE, Flame65S | AT32F405 | RY5088 | 3151:5029/5030 | RongYuan IAP | open case once | catalogs; HallJoy |
| FL Esports | GP87HE, FL750 (older), GP75HE UK (2869) | YC3121 | YiChip | 3151:502C/502E | RongYuan | no | ry5088_devices.json |
| **VKMS / Valkyrie** | VK MAG75 / Lite / Pro / Max, MAG68 / Max, NB68 / Max, VK99, Cyber 68 / Pro | AT32F405 | RY5088 | **374A:A213/A216/A219/A225/A228/A236**, 3151:5030 | RongYuan IAP | MAG75 / Lite / Pro (374A) **case-free cand.**, MAG75 Max (3151:5030) **case-free** (RY srv); rest open case once | catalogs |
| **Titan Nation** | TITAN68HE, TITAN60, Storm68 | AT32F405 | RY5088 | 3151:5029 | RongYuan IAP | **case-free** (all 3 RY srv) | ry_models.mjs |
| **Royal Kludge** | A72HE (3332, 3333) | AT32F405 | RY5088 | 3151:5030 | RongYuan IAP | open case once | Womier catalog |
| Royal Kludge | C68/C84/C87/C96/C98 HE (8 kHz) | unknown | own web driver (drive.rkgaming.com) | ? | ? | unknown | round 1; HallJoy sheet |
| **EWEADN** | ZAP68 / Ultra, ZAP87, DEEP68, DEEP80 / Pro, SEEK75, SMART 875, K68 | AT32F405 | RY5088 | 3151:502D/5030 | RongYuan IAP | open case once | catalogs |
| **Colorful** | QY98 Ultra (3257) | AT32F405 | RY5088 | 3151:5030 | RongYuan | open case once | Womier catalog |
| **ikbc** | MK25069 (3201), CZ-206 (`ry5008_*`, 2314/2534) | AT32F405 | RY5088 (`ry5008` tag [guess]: typo or sibling) | 3151:502D/502F/5030 | RongYuan | open case once | Womier catalog |
| **Long tail on RY5088** (~80 labels) | Meetion Magic A68/A75; Havit KB900L/KB904L; Savio Astral; EvoFox Ronin HS65; GamePower Tirus HE80; Kysona KM82 HE; Ousaid HG68 HE; Ardor Radiant; Astromeda AMGK80; Fuego GKB904; DSPIXEL DS KEY / Magic 80; Nyfter HE 61K/82K; GVSTONE GV8M/GV10M; G-Tune GMK-82; Royal Axe X68; Mambasnake M82HE/X60HE; MageGee AIR68/Captain87; XinMeng Beat65/68/75, X87, X98 V3, Zero 68; AIM1 Matataki; Syntech Chronos 68; Freewolf F68 / Pro; Delux RTS1 V2; Micropack K-68M; Lomz 75S; PIIFOX Defender 68/75, ER75 Pro; Rampage Kaisel / Zenith Pro; Blackstorm Renegade; URX Core 68HE / 75HE; IDEEZ Swift X85; SARU KX69HE/KX78HE; Koda A68; Funbey; E7; Jingsu; Ninjadog Varna Atlas; PSYCommu P1; NOS C800; Hawk Gaming HK610S; ATWO GK7 MX; Acrox; Edra; Sunsonny; Winstar; Darkforce; Gamebooster; Oniverse; LinkerFoo; Strayfe; Super68; Spyself; IDJ; BOYI; Veekos; MC68MAX; Hammerwolf; Gamepro; AntGamer (蚂蚁电竞); 蝴蝶 B75/B87/B98; 咪星人; 凯酷; DNS GP87HE | AT32F405 | RY5088 | mostly 3151:5029/502D/502F/5030/5033, some 39AB:9016 / 38EE:0001 (newer) | RongYuan IAP | RY srv for GVSTONE ×2, G-Tune GMK-82, Nyfter 82K, Royal Axe X68, AntGamer AGK75 U2; rest open case once | catalogs; HallJoy batch 6/7 |

### B. YiChip (YC3121 / yc500) — "no"

| Brand | Model(s) | Chip | Platform | USB IDs | Verdict | Source |
|---|---|---|---|---|---|---|
| Glorious | GMMK 3 HE / Pro HE / Pro HE Wireless (65/75/100) | YiChip YC3121-L + nRF52820 | YiChip (RongYuan-family OEM [guess]) | 342D:E3D7-E3F4, 3794:B300-B33B | **no** | round 1 big-brands.md |
| Yunzii, AIM1, MageGee MK-BOX, Jedel KL166, Salpido SHOT209, GKX68 (old), Hawk HK550, GamePower Nexa HE60, Keyceo MK221, PIIFOX ER75/Walker 75, EWEADN ZAP68 SE, NOPPOO, AntGamer AGK75 (2516) | various `yc3121_*hall*` | YC3121 | YiChip | 3151:4015/4035/502C/502E | **no** | catalogs |

### C. Sonix SN34F280 — "case-free flash, Soul = L / overlay only"

| Brand | Model | Chip | USB IDs | Update route | Verdict | Source |
|---|---|---|---|---|---|---|
| **Fantech** | ATOM HE68 (MK811), ATOM HE68 Pro (MK922) | **Sonix SN34F280**: updater is the "SONiX USB MCU ISP Tool", image `SN34F280_User.hex` 0x0000-0x7DFFF; ISP IDs 0C45:8802/8037/809E, 38A6:2712 | runtime **30FA:1440** [likely] | Sonix ISP (unsigned, round 1) | as AULA Sonix: flash case-free, Soul port L, overlay M | HallJoy FIRMWARE_TRIAGE_2026-09-30 |
| **Langtu** | BOOM68 (and Sonix ISP updaters for S75, M75, X98, MC68, T87; HE status of each unconfirmed) | SN34F280 (image in package) | **0C45:80B5** | Sonix ISP | as above | HallJoy BOOM68_USB_2026-11-14 |
| **Red Square** | Alumix 68 Yotei (Magnetite Ice), Alumix 104 Yotei | Sonix (VID 0C45; same FF68:61 vendor interface as AULA MINI 60 HE PRO) [likely SN34F280] | **0C45:80A2** (68; same PID as AULA MINI 60 HE PRO), **0C45:80AC** (104) | Sonix ISP [guess] | as above | HallJoy SUPPORTED_HARDWARE (Alumix) |

### D. Witmod: Nuvoton M484 (0416:7372) and W669 (2E3C:C365, Artery [likely])

| Brand | Model | Chip | USB IDs | Verdict | Source |
|---|---|---|---|---|---|
| E-YOOSO | HZ-94 (fw `7187_AUSXHERGB`, V1_13_05) | **Nuvoton M484** (Witmod "M484" class) | 0416:7372 | probe / L (no TinyUSB HSUSBD port) | HallJoy KEYBOARD_FEEDBACK_LOG39_41 |
| AJAZZ | AK820 MAX HE **wired 8K RGB** (fw `SG8994HERGB`) | Nuvoton M484 [likely] | 0416:7372 | probe / L | HallJoy SUPPORTED_HARDWARE |

> [!warning] Contradiction
> Round 1 lists AJAZZ AK820 MAX HE as Sonix SN34F280 (0C45:80B1). HallJoy shows a **wired-only 8K RGB AK820 MAX HE**
> on Witmod 0416:7372. They are different versions under one name. The VID tells them apart: 0C45 = Sonix,
> 0416 = Witmod/Nuvoton.

The W669 (2E3C:C365) members (AULA WIN 60/68 HE Standard, KP-TE153, Redragon K673/K686/K617/K552-M) are unchanged
from round 1: open case once if AT32F405. Fantech ATOM HE68 is **not** W669. A tester log showed 2E3C:C365 next to it,
but its own firmware is Sonix.

### E. Bytech / Geehy APM32 (VID 372E, updater 314B:03EC): additions

| Brand | Model | USB IDs | Verdict | Source |
|---|---|---|---|---|
| IPI | "+" revisions: AURORA65+, AURORA 75 PRO+, QBZ65+, flash68+ (372E:10E0); Flash75 "Deep Ocean / Thunder V2" (372E:10F8/10F9) | 372E | case-free after the GEEHY_USB_V2 capture (round 1 chip-families §1) | HallJoy IPI_FLASH75_AULA_AG75_CORSAIR_K70MAX |
| FuryCube | M35HE (on the 372E path), M68HE v2 (round 1) | 372E | as above | HallJoy FURYCUBE_M30HE |

### F. SparkLink / XSYD "星闪悦动 PlayJoy" family

Vendor update: KB2 bootloader (BL_SIGN is TEA with **keys in the public JS**; offline mode takes any local .bin). Round 1
showed this on the XS105 boards. Bootloader ID 1C4F:EE88 (also the JingTai reference board).

| Brand | Model | Chip | Sub-platform | USB IDs | Verdict | Source |
|---|---|---|---|---|---|---|
| **AULA** | AG75 (SparkLink V2) | not identified | SparkLink V2 | 38A6:28DE-28E1, 28F0-28F2 | unknown chip; case-free route exists (KB2) | HallJoy AULA_AG75; IPI_FLASH75…K70MAX |
| **Everglide** | SU75 Pro (V1 PCB) | **XS117** platform | SparkLink V2 | 1CA6:3002 | ARM [guess, same XS117 as Ying75]; research | HallJoy EVERGLIDE_SU75 |
| Everglide | SU75 Ultra / V2 PCB | **XS125** | SparkLink V2 | 1CA6:3007 | unknown | same |
| Everglide | AE68 Max, other 30xx PIDs (3001-300F) | ? | SparkLink V2 | 1CA6:30xx | unknown | HallJoy SPARKLINK_V2_PLATFORM_SURVEY |
| **Weikav** | EG75 HE | ? | SparkLink V2 | 1CA6:5A01 | unknown | HallJoy WEIKAV_EG75HE |
| **IPI** | Flash75 Pro "Gemini tri-chip" (Kailh Seven-Star) | **XS125**, "双子芯" multi-chip | SparkLink V2 | 1CA6:1A08/1A0F/1A10/1A11 | **no** for now (multi-chip [guess]) | HallJoy IPI_FLASH75PRO_TESTER_FEEDBACK |
| **IROK** | MG75 Pro | **ARM Cortex-M** (vector table at file 0x1000, image base 0x08040000) | SparkLink V1 / JingTai | 1CA5/1C4F family | ARM, part unknown; research | HallJoy MG75_PRO_V2_REVIEW |
| IROK | MG75 V2 (fw 1.21, `IAP_Demo` loader at 0x08006000) | ARM [likely] | own IAP | ? | research | same |
| IROK | NA87 Pro, ND63, IYX MU68 Pro / Mercury68 / Pro / Mars68 / Mars75 | ? | JingTai V1 / SparkLink | 1C4F:EE88, 1CA2:0401/0402/0406, 1CA5:0806, 1CA6:05xx | unknown | HallJoy JINGTAI_V1_EXPANSION |
| IROK | ND75 HE | Nuvoton M484 | Witmod | 0416:7372 | probe | round 1 |
| **WLMOUSE** | Ying75 (fw `XS117_YING75_App_v1.0.2`) | XS117 | JingTai / SparkLink | 36A7:F887 | unknown chip; research | HallJoy WLMOUSE_YING75 |
| **Chilkey** | Slice75 HE (also ND65 CS HE, SF60 HE, Slice68 HE) | XS117 (same matrix offset as Ying75) | SparkLink | 1CA3:0701 | unknown chip; research | HallJoy SUPPORTED_HARDWARE |
| **GravaStar** | Mercury V75, V75 Pro | **Cortex-M + RT-Thread** | SparkLink (1CA5) | 1CA5:2201 / 2202 | ARM, part unknown → **best SparkLink lead** | HallJoy GRAVASTAR_MERCURY_V75_FIRMWARE_STATIC_ANALYSIS |
| GravaStar | Mercury V75 Lite | **RV32 RISC-V** | SparkLink (1CA2) | 1CA2:2201 | no (RISC-V) | same |
| **EWEADN** | DK63/DK68/DK75/DK80 HE, ES68 / EVO / Lite, Gamma75 HE, X87HE, DEEP80 Max, DEEP68 Pro | ? | SparkLink V2 | 1CA6:1Cxx, 27xx, 5E01 | unknown | HallJoy EWEADN_SPARKLINK_BATCH |
| AULA | WIN 60/68 HE PRO/MAX, HERO 68 HE PRO/ULTRA | XS105 RV32 (CH32V30x-like [guess]) | SparkLink (1CA2/1CA5) | 1CA2:1901/1902, 1CA5:0407/0409 | no until a CH32V port (round 1) | round 1 |
| Others on the SparkLink list | Lenovo (17EF), 8BitDo (2DC8), MonsGeek (38EE), VGN (391D), 371C, 3233, 3973, 36B5, 39A5 … | ? | SparkLink V2 | 552 identities | unknown | HallJoy SPARKLINK_V2_PLATFORM_SURVEY |

### G. MCHOSE (M HUB, VIDs 41E4 / 3837)

| Group | Models | Chip | USB IDs | Verdict | Source |
|---|---|---|---|---|---|
| A (11) | Jet 75 I, Jet 75 II, Zero75X, Ace 68 I, Ace 68 Pro (Ace68-II), Ace 68 Air II, Ace 60 Pro, Ace 60 Pro Nordic, Ace 60X I, Ace 60X II, Mix 87 I | **WCH RISC-V**, app at 0x5000 | 41E4:2103/2112/2114/2116/2118/211A/211C/2120/2122/2126, 3837:3002 | **no** (RISC-V) | HallJoy MCHOSE_FAMILY_SURVEY_2026-10-02 |
| B (8) | Mix 87 III, Ace 68 III, Ace 68 Air III, Ace 68 Air 2, Ace 68 V2 III, Ace 68 Turbo 8K, Ace 75 8K; Ace 60 (separate build at 0x08004000) | **ARM Cortex-M (Thumb), part not identified**; app at 0x08008000, settings pages 0x0802A000/0x0802C000 | 3837:3003/300A/3024/3028/303C, 41E4:2132, 41E4:2101 | **research**: ARM, so Soul could run; chip, update protocol and signing unknown | same |
| C (2) | Ace 68 GT, Ace 68 Turbo 16K | **new WCH core** (Zba/Zbb + WCH XW extension), two linked images, 432 KiB [guess: dual-core CH32H417] | 3837:3007, 3837:3026 | no | same |
| no image | Ace 60 Pro ISO FR, Ace 75 16K, GOD 60, Jet 75 III, GT75 | ? | 3837:3040/301D/3020/3008/302D | unknown | same; HallJoy MCHOSE_GT75 |

### H. The "19F5" ODM's WCH RISC-V boards

| Brand | Model | Chip | USB IDs | Verdict | Source |
|---|---|---|---|---|---|
| FuryCube | M30HE (29-key pad) | **RISC-V app at 0x5000, unencrypted** (like NuPhy Halo65/Field75, CH32V30x-class [guess]) | 19F5:FB28 / updater 19F5:FF8B | no | HallJoy FURYCUBE_M30HE_LOG |
| MCHOSE | catalog records 19F5:FC30/FC31 (no model) | ? | 19F5:FC30/FC31 | unknown | HallJoy MCHOSE survey |

### I. Big brands: new facts

| Brand | Model | Chip | Platform | USB IDs | Update route / signing | Verdict | Source |
|---|---|---|---|---|---|---|---|
| **Corsair** | K70 MAX (MGX) | **NXP LPC55xx [likely]**: image `Aldaris_App_v1.17.96.bin` 220,672 B, base 0x10000, SP 0x20030000, USB stack in on-chip ROM via table at 0x13001100 | Corsair Bragi | 1B1C:1BC0 | iCUE / Corsair firmware storage; **image not encrypted**; signature unknown | research (LPC55 port + unknown bootloader). LPC55 ROM ISP (1FC9:0021) may be reachable [guess] | HallJoy IPI_FLASH75_AULA_AG75_CORSAIR_K70MAX |
| Corsair | K70 PRO TKL (MGX) | ARM Thumb ("Marshall" images 1.6.37/1.8.42/1.12.54), part unknown | Bragi | 1B1C:2B14 | plain images on Corsair storage | unknown chip | HallJoy CORSAIR_K70_PRO_TKL |
| Corsair | VANGUARD PRO 96 (Hall) | ARM Thumb, base 0x08020000, RAM used up to ≥0x20051EA0 (≥330 KB SRAM) → large-SRAM Cortex-M (STM32F7/H5/U5, AT32F435/437 or GD32F4 class [guess]) | Bragi | 1B1C:2B0E | Web Hub / iCUE; plain image | research | HallJoy CORSAIR_VANGUARD_PRO96 |
| Corsair | MAKR 75 / MAKR PRO 75 (magnetic) | ? | Bragi (Web Hub) | ? | ? | unknown | same |
| **Logitech G** | PRO X TKL RAPID (and G515 RAPID, PRO X2 RAPID [guess same]) | **Nordic nRF52833** (marking `N52833 QIAAB0`) + **GTRY52** (U5) + **GTRY12 under each switch** | Logitech HID++ | 046D:C35B (G515: C363) | G HUB DFU; **inner image encrypted** (entropy 7.9994), signed DFU feature 0x00C2 | **no** | HallJoy LOGITECH_RAPID_2026-10-05 (citing weistang.com teardown); round 1 |
| **ASUS ROG** | Azoth 96 HE (M901) | **Nordic nRF54H20** (app + radio cores), Zephyr / nRF Connect SDK | ASUS Gear Link | 0B05:1C10 / boot **0B05:1C11**; RF 1C12; receiver 1AD0/1AD1 | Gear Link `peripheral_fwu_pro.exe`; 628 KiB image at flash 0 | **no** (Zephyr/nRF54H, signing likely [guess]) | HallJoy ROG_AZOTH_96_HE_M901_FIRMWARE_RECON |
| ASUS ROG | Falcata (M703, split 75%) | nRF54H-generation [likely]; image `M703_V08_00_24.bin` ships with an nRF54H receiver image | Gear Link | 0B05:1C2F / boot 1C30; RF 1C31 | Gear Link updater | no [likely] | HallJoy ROG_FALCATA_M703 |
| ASUS ROG | Falchion Ace HFX, Falchion Ace 75 HE | not public (TPU did not take it apart) | Armoury Crate / Gear Link | 0B05:1B7E (HFX) | ? | unknown | TPU review p.3; round 1 |
| **HyperX** | Origins 2 Pro 65 (analog magnetic, 8 kHz) | not public | NGENUITY | 03F0:xxxx (HP VID) | ? | unknown | HP product page; Notebookcheck |
| **Turtle Beach** | Vulcan II TKL Pro | "32-bit ARM Cortex-M3" (spec sheet only) | Swarm II | ? | ? | unknown (ARM) | round 1 |
| **Sony** | INZONE KBD-H75 | not public | INZONE Hub | ? | ? | unknown | reviews |
| **Razer** | Huntsman V3 HE Magnetic (Mini 65 / TKL 8K) | not public | Synapse | 1532:02E4 / 02EA | Razer updater | unknown (round 1) | round 1 |
| **Endgame Gear** | KB65HE, KB65HE 8K | not public | EGG software | ? | ? | unknown | reviews |
| **Pwnage** | Zenblade 65 / Zenblade 65 V2 | not public; host protocol is **VIA/QMK-like with Hall extensions** (QMK-derived firmware [guess]) | Pwnage | V1 3662:1001 / boot 3662:1002; V2 runtime 3662:1002 (same number as V1's bootloader) | V0022 updater (V1 only) | unknown; ask for GPL source if QMK [guess] | HallJoy Pwnage recon (2026-08-20) |

### J. Meletrix and the GTECH "KG…_MCU1" two-MCU family

| Brand | Model | Evidence | Platform | Verdict | Source |
|---|---|---|---|---|---|
| **Meletrix** | Zoom65 V3 HE (HE module) | firmware `KG685_MCU1_US_67_20241205_V27.zip`, `65V3HE_V0026.zip` | **GTECH two-MCU [likely]**: same "KG…" PCB codes and "MCU1" file names as ATK68 GTECH (PCB KG648U, vendor zip `KG655U_207E_ATK68`, `ATK75-GR_MCU1_V0.33_MCU2_V1.14`) | **no** (two unknown chips; round 1 GTECH = impossible) | meletrix.com/pages/firmwares; round 1 vxe-atk.md |
| Meletrix | BOOG75 / Zoom75 HE | firmware `BOOG75_MCU1_V0030_*.7z` | same [likely] | no | same |
| (link) | Logitech PRO X TKL RAPID carries a **GTRY52** chip, the marking also seen on the ATK68 GTECH PCB | GTRY52 = a Hall-scanning companion chip made for this ODM [guess] | — | — | HallJoy LOGITECH_RAPID; smzdm teardown (round 1) |

### K. Unknown: no chip identity in public sources

| Brand | Model(s) | What is known | Source |
|---|---|---|---|
| **IQUNIX** | EZ60, EZ63, EV63, EZ75, EZ80 | WebHID driver ev.iqunix.com (Fn+M); updates take several reconnects; "flagship MCU", single MCU on EV63 ("HyperCore V3"); EZ80 "new high-performance MCU"; a large-pin-count QFP + analog muxes; unpopulated 0.1" UART header (EV63) | iqunix.com blog "Meet HyperCore V3"; gadgetoid.com EV63 review |
| **Lamzu** | Atlantis Pro (HE, Raesha magnetic) | desktop software (no web driver), 1 kHz polling (full-speed USB [guess]) | prosettings.net; medium.com review |
| **Luminkey** | Magger60/68 HE (Performance/Professional/Plus/Ultra), Luminkey65 HE Ultra, Luminkey75 V2 HE, Titan75 HE | TPU: "USB microcontroller I was unable to identify" + analog muxes | TPU Magger68 Pro HE review p.4 |
| **Varmilo** | Muse65 HE, Muse75 HE, Minilo75 HE | TPU: unidentified USB MCU + analog muxes | TPU Muse65 HE review p.4 |
| **Arbiter Studio** | Polar 65 HE / Pro, Polar 75 Pro, Polar 65+/75+ HE, ARC 65 HE | TPU teardown names no chip (Arbiter-branded PCB, sensors on underside). Not the ATK "ARBITER" firmware family | TPU Polar 65 review p.4 |
| **Wobkey** | Rainy 75 HE / RT | web driver wobwxe.com, 8 kHz | green-keys.info review |
| **Higround** | Basecamp 65HE (collab editions), Default 65HE | none | higround.co |
| **Machenike** | K500-M61, K500-M81 | 8 kHz, own driver | minixpc.com |
| **Darmoshark** | K7 MAX, KT68 MAX, TOP75 (magnetic) | Raesha / Kailh magnetic switches | HallJoy brand sheet |
| **Dareu** | A75 HE, EK75 RT / RT 8K, EK60 HE, GT87 TMR, Ultra 68 (magnetic-inductive), Cool68 / Pro | none | dareu.com; HallJoy brand sheet |
| **Durgod** | K100 HE / Magnetic | none | keeb-finder |
| **Monka** | K75 (HE status unconfirmed) | none | keeb-finder compare pages |
| Others in HallJoy's brand sheet | CIDOO C60 HE, Sikakeyb (FNP75 HE, Castle HM80 HE), VARO VM65/75/87 HE, Waizowl Lightning 60 HE, CyberLynx M68HE, Dark Project, DarkBeacon, VTER, Neo65 Sonic HE+, Shortcut Studio Bridge75 HE, Rakka Edge80, Thunderobot VIC68, ABKO AM61, Monstargear GUTS, Acer Predator Aethon 750 TKL (announced), NZXT Function Elite MiniTKL, IO Type 68/84 Magnetic, ELECOM V custom, ZENAIM, Lofree Hyzen | none | HallJoy keyboard-sheet-*.json |

### L. Not Hall, or no Hall product (out of scope for Soul's sensing)

| Brand | Finding | Source |
|---|---|---|
| Ducky | One X / One X Mini: **Cherry inductive** switches, chip not named in teardowns | TPU One X review p.3; PC Gamer |
| Rapoo | A67, A83, ESK900-83RT/75RT: **inductive** | HallJoy brand sheet |
| Realforce GX1, COX CMF104 | capacitive | HallJoy brand sheet |
| Wooblade, Montech (MKey Pro = mechanical), Mountain, Zowie, Mad Catz, Scyrox, Kinetic Labs, Leobog (Hi75 = mechanical) | no Hall keyboard found in 2024-2026 sources | searches below |
| Keychron 8K / Akko 8K | covered by round 1: Keychron 8K = AT32F405 [guess]; Akko 8K = RY5088 / newer 38EE:0001 | round 1 keychron.md, nuphy-drunkdeer-others.md |

---

## Platforms ranked by number of models

Counts are **distinct model names**, not SKUs or colourways. Catalog counts include regional duplicates, so they are
approximate.

| Rank | Platform (chip) | Models (all rounds) | of which new in this round | Soul status |
|---|---|---|---|---|
| 1 | **RongYuan RY5088: Artery AT32F405 (+PAN1080)** | **≈352 names / 107 brand labels** in the two RongYuan catalogs (+ round-1 extras) | ≈213 (Hator, VGN, Yunzii, Womier, GamaKay, KiiBoom, Keydous, Skyloong, FL Esports, VKMS, Cherry, MSI, Lenovo, Colorful, ikbc, ~80 long-tail labels) | **Covered**: Soul AT32 (BOOT pad); case-free for RY srv models (34 total, 11+ of them in this round) |
| 2 | **SparkLink / XSYD (XS105 RISC-V, XS117 + 1CA5 ARM, XS125 multi-chip)** | **552 USB identities** in the official list; ≈45 named models found | ≈35 (AULA AG75, Everglide, Weikav, IPI Flash75 Pro, IROK ×10+, WLMOUSE, Chilkey ×4, GravaStar ×3, EWEADN ×12) | ARM part unknown → research; RISC-V part → needs CH32V port; KB2 bootloader is case-free-friendly |
| 3 | **YiChip YC3121 / yc500 / YC3x** | ≈35 HE boards in catalogs + Glorious GMMK 3 HE family (9 SKUs) + early GamaKay TK75HE | ≈20 | **no** |
| 4 | **MCHOSE M HUB (WCH RISC-V ×13, ARM ×8)** | 21 imaged + 5 without image | 26 | ARM group: research; RISC-V: no |
| 5 | **Bytech / Geehy APM32** | ≈20 (AULA HERO, IPI incl. "+" revisions, FuryCube, RK68 HE, Akko TAC75 HE BY, GravaStar K98 Pro) | ≈6 | case-free after one update capture (round 1) |
| 6 | **Sonix SN34F280** | ≈13 (AULA MINI 60/F75, AJAZZ AK820/AK980 MAX, Epomaker HE80, Fantech ATOM HE68 ×2, Langtu BOOM68, Red Square Alumix ×2) | 5 | flash case-free; Soul L; overlay M |
| 7 | **Witmod (W669 = Artery [likely]; M484 = Nuvoton)** | W669 ≈7 (AULA WIN Std, KP-TE153, Redragon ×4); M484 ≈3 (IROK ND75, E-YOOSO HZ-94, AJAZZ AK820 MAX HE wired RGB) | 2 | W669: open case once; M484: probe |
| 8 | **GTECH "KG…_MCU1" two-MCU** | ≈6 (ATK68 / L / 75 G / L / Air, Meletrix Zoom65 V3 HE, BOOG75 / Zoom75 HE) | 2 | no |
| 9 | **Nordic (nRF52833 / nRF54H20)** | ≈6 (Logitech RAPID ×3, ASUS Azoth 96 HE, Falcata, SteelSeries Mini Wireless) | 4 | no (encrypted / signed) |
| 10 | **NXP LPC55** | ≈4 (Corsair K70 MAX [likely], DrunkDeer A75 Ultra / Master, Razer V3 Pro family) | 1 | research (new port) |
| 11 | **WCH RISC-V on the 19F5 ODM** | ≈4 (NuPhy Halo65 HE, Field75 HE V1/V2, FuryCube M30HE) | 1 | no |
| — | **Unknown chip** | ≈60 models from ≈35 brands (§K, plus HyperX, Sony, Endgame Gear, Razer V3 HE, Corsair Vanguard / K70 PRO TKL / MAKR, Turtle Beach, Pwnage, RK C-series) | — | need one firmware file or PCB photo each |

**For Soul this means:** one platform, RY5088 / AT32F405, already covers more Hall keyboards than every other known
platform put together. The next best ARM targets, in order:
1. **Bytech/Geehy**: same chip family as Soul V1; case-free.
2. **SparkLink ARM (XS117 / 1CA5)**: the KB2 bootloader takes any .bin; the chip still has to be identified.
3. **MCHOSE ARM group**: one image's peripheral fingerprint would name the chip.
4. **Corsair LPC55**.

---

## Cheapest next steps (no hardware, no running vendor code)

1. **Fingerprint one stock image per unknown ARM family** with the round-1 static check (peripheral-base literals;
   AT32/STM32F4 0x40023800 + OTG 0x40040000; LPC55 0x13001100 ROM API; RT-Thread strings):
   - GravaStar V75 1.0.8 (1CA5:2201)
   - WLMOUSE `XS117_YING75_App_v1.0.2.bin` (public download)
   - MCHOSE Mix 87 III 1.22
   - Corsair Vanguard Pro 96 2.8.171 (Corsair public firmware storage)
   - Meletrix `KG685_MCU1…`

   Each one answers "which chip", and so "can Soul run".
2. **Hator / Cherry / VKMS / VGN / MSI on their own VIDs:** confirm that the RongYuan update-mode PID is still
   3151:502A, or find its own-VID equivalent, in the RongYuan driver JS (`iot_driver`) or the Womier 3.2.15 package.
   That would make 10 more boards case-free with no new firmware.
3. **Keep the dev_id gate.** GamaKay, Yunzii and FL Esports each have YiChip and RY5088 boards under the same
   marketing name.
4. Unverified pointer for the Keychron researcher: a TechPowerUp headline of 2026-11-12 reads "Keychron launches
   open-source magnetic keyboard firmware". The page was blocked from this sandbox and was not read.

---

## Sources

Local copies of public repos (read as data only):
- RongYuan catalog: https://github.com/dot-agi/ry5088-flasher (`flasher/data/ry5088_devices.json`, MIT); `soul68/app/ry_models.mjs` (RY srv list)
- HallJoy (https://github.com/PashOK7/HallJoy), `docs/`:
  - Catalogs and lists: `research/protocol-catalogs/rongyuan-oem-records.json` (Womier 3.2.15 catalog); `SUPPORTED_HARDWARE.md`; `research/keyboard-sheet-*.json` (brand lists)
  - MCHOSE: `current/MCHOSE_FAMILY_SURVEY_2026-10-02.md`, `MCHOSE_RISCV_FAMILY_2026-10-02.md`, `MCHOSE_ARM_FAMILY_2026-10-02.md`, `MCHOSE_GT75_2026-11-14.md`
  - SparkLink: `current/SPARKLINK_V2_PLATFORM_SURVEY_2026-10-12.md`, `IPI_FLASH75_AULA_AG75_CORSAIR_K70MAX_2026-10-12.md`, `IPI_FLASH75PRO_TESTER_FEEDBACK_2026-11-03.md`, `EVERGLIDE_SU75_*.md`, `WEIKAV_EG75HE_2026-10-26.md`, `WLMOUSE_YING75_2026-10-05.md`, `JINGTAI_V1_EXPANSION_2026-09-24.md`, `MG75_PRO_V2_REVIEW_2026-09-19.md`, `EWEADN_SPARKLINK_BATCH_2026-09-24.md`, `research/GRAVASTAR_MERCURY_V75_FIRMWARE_STATIC_ANALYSIS_2026-08-22.md`
  - Big brands: `current/CORSAIR_K70_PRO_TKL_2026-11-07.md`, `CORSAIR_VANGUARD_PRO96_2026-11-02.md`, `LOGITECH_RAPID_2026-10-05.md`, `ROG_FALCATA_M703_2026-11-24.md`, `research/ROG_AZOTH_96_HE_M901_FIRMWARE_RECON_2026-09-06.md`
  - Sonix and Witmod boards: `current/FIRMWARE_TRIAGE_2026-09-30.md` (Fantech), `BOOM68_USB_2026-11-14.md` (Langtu), Alumix notes in `SUPPORTED_HARDWARE.md`, `KEYBOARD_FEEDBACK_LOG39_41_2026-11-08.md` (E-YOOSO)
  - Other single-brand notes: `current/FURYCUBE_M30HE_LOG_2026-11-25.md`, `YUNZII_RT80_2026-10-15.md`, Pwnage Zenblade recon (2026-08-20)

Web:
- Meletrix firmware page: https://meletrix.com/pages/firmwares
- GamaKay TK75HE teardown (YiChip YC3x): https://techpowerup.com/review/gamakay-tk75he-hall-effect-wireless-mechanical-keyboard/4.html
- Varmilo Muse65 HE teardown: https://techpowerup.com/review/varmilo-muse65-he-hall-effect-keyboard/4.html
- Luminkey Magger68 Pro HE teardown: https://techpowerup.com/review/luminkey-magger-68-pro-he-gaming-keyboard/4.html
- Arbiter Polar 65 teardown: https://techpowerup.com/review/arbiter-studio-polar-65-hall-effect-keyboard/4.html
- ROG Falchion Ace HFX (no teardown): https://techpowerup.com/review/asus-rog-falchion-ace-hfx-hall-effect-keyboard/3.html
- Ducky One X: https://techpowerup.com/review/ducky-one-x-inductive-keyboard/3.html ; https://pcgamer.com/hardware/gaming-keyboards/duckys-worlds-first-inductive-keyboard-offers-cherry-analog-switches-and-wirelessbut-is-it-better-than-hall-effect
- IQUNIX HyperCore V3: https://iqunix.com/blogs/news/meet-hypercore-v3-faster-predictable-more-stable ; EV63 review: https://gadgetoid.com/2026/05/29/iqunix-ev63-he-hall-effect-keyboard-reviewed/
- Lamzu Atlantis Pro: https://prosettings.net/reviews/lamzu-atlantis-pro-keyboard/ ; https://medium.com/@damiancooper/i-researched-magnetic-keyboards-so-you-dont-have-to-and-i-found-lamzu-c5618f37b2bf
- Wobkey Rainy75 HE/RT: https://green-keys.info/en/wobkey-rainy75-he-rt-review%ef%bd%9cmagnetic-keyboard-with-superb-key-feel-as-well-as-performance/
- Fantech ATOM HE68: https://fantechworld.com/products/atom-he68
- VGN Neon (V-HUB): https://vgnlab.com/products/vgn-neon-esports-wireless-magnetic-switch-keyboard
- HyperX Origins 2 Pro 65 (magnetic): https://www.hp.com/us-en/shop/pdp/hyperx-origins-2-65-pro ; https://www.notebookcheck.net/HP-launches-HyperX-Origins-2-gaming-keyboards-with-8kHz-polling-rate-and-modular-design.1196159.0.html
- Machenike K500-M81: https://minixpc.com/blogs/news/machenike-unveils-k500-m81-gaming-mechanical-keyboard-with-magnetic-switch-technology
- Montech MKey Pro (mechanical): https://techpowerup.com/review/montech-mkey-pro-mechanical-keyboard/7.html
- Lamzu Atlantis (mouse, CompX CX52850, not a keyboard): https://techpowerup.com/review/lamzu-atlantis/4.html
- Round 1: `../any-keyboard-2026-12-16/{chip-families,big-brands,nuphy-drunkdeer-others,keychron}.md`, `soul68/docs/OTHER-BRANDS.md`, `soul68/docs/CASE-FREE.md`
