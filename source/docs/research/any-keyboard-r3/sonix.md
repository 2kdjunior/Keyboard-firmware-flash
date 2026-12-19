# Sonix SN34F280 boards: route chosen, what was built (r3, task "sonix", 2026-12-19)

Boards: AULA MINI 60 HE / PRO / MAX (0C45:8032/80A2/80B2/80A1), AULA F75 HE (38A6:2729/2742),
AJAZZ AK820 / AK980 MAX HE Sonix version (0C45:80B1/8043), Epomaker HE80 (0C45:8092), Fantech ATOM
HE68 (30FA:1440 [likely]), Langtu BOOM68 (0C45:80B5), Red Square Alumix 68 / 104 Yotei (0C45:80A2 /
80AC). Public sources only; nothing run on hardware; no vendor binary executed; aulacn.com not used.

## 1. Verdict

| Board | Route | Why |
|---|---|---|
| AULA MINI 60 HE PRO, stock V1.53 | **case-free, Soul overlay (beta)** | In-place Sonix ISP on interface 3 is unsigned and proven (OpenAula round trip + modified images on this board). Way back = the user's kept stock file through the same channel. Overlay recipe exists for this exact image. |
| Every other SN34F280 board | **case-free flash + way back; Soul features after one stock file** | Same chip and same ISP tool, so the same channel is expected; overlay addresses are per firmware version. One stock file per board/version is enough to write a recipe (no hardware needed for that). |
| Full Soul port on SN34F280 | **no (for now)** | Hall front end, USB block and ROM flash routine are undocumented (NDA datasheet); a port would also lose the stock firmware's interface-3 ISP, which is the case-free way back. 32 KB RAM. |

## 2. Facts (with sources)

Chip / memory (OpenAula FIRMWARE.md, QMK_SHIM.md, HE_ALGORITHM.md):
- 512 KB flash: user image 0x00000-0x7DFFF (504 x 1 KB pages), Sonix ISP loader in the top 8 KB.
- RAM 0x20000000-0x20008000 (initial SP 0x20007570 in V1.53).
- Core: FIRMWARE.md says Cortex-M0; QMK_SHIM.md (later, after disassembly) says ARMv7-M (udiv, cbz,
  wide stmdb). The later note is more credible. **The overlay is compiled for ARMv6-M so it runs on
  either.**
- Image end mark 55 55 AA AA at 0x7DFFC (constant, not a checksum). No signature, no CRC.

ISP protocol (OpenAula FIRMWARE.md sessions 2026-06-18/19, tools/flash_iface3.py; SonixFlasherC 3.1.0):
- Running keyboard has 4 HID interfaces; **interface 3** (EP 0x05) is the ISP. All traffic: SET_REPORT
  (0x21/0x09, wValue 0x0300 = feature report 0, wIndex 3, 64 bytes); replies GET_REPORT (0xA1/0x01).
  No re-enumeration in the normal flow. On Linux interface 3 has no hidraw node (no driver) so libusb /
  WebUSB is needed; on Windows the maker's tool uses HidD_SetFeature (so it is an HID collection there).
- Magic AA 55 A5 5A FF 00 33 CC ("sonix" reboot pair 0x5AA555AA, 0xCC3300FF), then [cmd] AA 55 00 ...
  01 GET_FW_VERSION (reply 01 AA 55 00 FA FA FA FA 20 08 00 00 FF FF FF FF: 0x20 SN32 family, 8 =
  SN34F280, code security 0xFFFF), 02 COMPARE_CODE_OPTION (send-only), 04 ENABLE_ERASE(start 0, 504)
  -> reply with blank checksum 0x0000, 05 ENABLE_PROGRAM(offset 0, 8064) -> 8064 raw 64-byte chunks ->
  reply 05 ... ACK with 16-bit LE word-sum at [8..9] (and last 4 bytes at [60..63] per SonixFlasherC),
  07 RETURN_USER_MODE.
- **Contradiction:** SonixFlasherC 3.1.0 lists SN34F280 with ROM_PAGES 1008 (it sends erase end = 1008);
  the official tool's capture sends 504. 504 (1 KB pages) is what ran on hardware; Soul HE uses 504
  and its guard refuses any other erase frame.
- OpenAula's own notes disagree whether command 03 is sent (capture summary yes, normal-flow
  sequence no). Soul HE never sends 03 / 08 (code security = read-out protection, hard rule) nor 06.
- Interrupted flash: device re-enumerates as **0C45:7210** (bcdDevice 0x0203), one interface,
  same protocol on interface 0 (magic re-sent). The "ISP IDs" 8802/8037/809E/38A6:2712 in the updater's
  UISettings.ini [SpecialPID] map are customer app-mode IDs the tool recognises, not loader IDs
  (OpenAula correction; HallJoy: "not admission proof").
- **No read-back:** no read command; code security blocks SWD reads. => stock-file-first.
- Mode entry without opening the case: just the magic on interface 3 of the running keyboard (proven).
  No key combo works (key-hold on plug-in made no difference on the PRO). BOOT pad not located.

Stock image source: AULA updater .exe = "SONiX USB MCU ISP Tool"; firmware = PE RT_RCDATA id 4000,
0x7E000 bytes (OpenAula). HallJoy (F75 HE): the Settings/FWFiles/SN34F280_User.hex inside the skin
ZIP is a different generic image, never use it. Langtu BOOM68 package contains a SN34F280 image whose
USB descriptor matches 0C45:80B5 (HallJoy). Fantech: descriptor compressed (not in plain text).
Settings blocks (keymap 0x9600, DKS 0xB200, RT 0xB600, calibration 0x8400/0x8500) are inside the image,
so any full flash resets the maker's settings to the file's defaults (OpenAula backs up / restores via
the HFD protocol).

Hall front end (HE_ALGORITHM.md): ADC extension windows 0x40027000/0x40027100 (16 result regs, start
+0x100 |= 0x10, ready +0x10C), AFE 0x4001F000 / 0x4001FBF0 / 0x4001B110 / 0x4001B220, HEMUX 0x40050000,
mux drive banks 0x40037000-0x4003A000; ADC IRQ vector 34; adaptive IIR filter; step-table travel
integrator per axis type; actuation default 1.50 mm; RT minimum 0.10 / 0.06 mm. Register *behaviour*
is mapped, official names and init order not; USB base unknown (0x4002A000/B000 candidates were later
traced to a UART). Not enough for a safe full port.

Overlay primitives (QMK_SHIM.md, layer_overlay.c; Space Cadet + nav layer run on hardware 2026-06-20):
main loop 0x13FEC `bl 0x6090; bl 0x1020; b`; ms counter u32 0x20000480; held bitmap 0x20003512 (type-0
keys only); event builder 0x11CEC with keycode 0x20000080, down 0x20000084, under PRIMASK; default
keycode table 0x14AAC (idx 4 = E1, 11 = 04, 53 = 2C, 108 = E5); cave 0x17200 (zero in the stock file);
free RAM 0x20007580+. All for V1.53 SHA-256 5180465c...96d4 only.

## 3. What was built (branch swarm/sonix)

- `fw/overlay/sonix/` (GPL-3.0): `sonix_overlay.c` (Soul Quick Stop and Multi-tap, ported from
  fw/src/soul.c semantics; Esc-at-plug-in bypass; restart handling), `sonix_hook.S` (main-loop entry:
  saves r0-r3, 8-byte aligned, re-issues the original call), `sonix_overlay.ld` (64-byte settings block
  first, no .data/.bss). 1320 bytes, ARMv6-M.
- `tools/sonix_overlay.py`: build (-> `app/firmware/sonix/soul-sonix-overlay.json`, blob + recipes),
  patch (user's own stock file only, SHA-256 recipe, hook bytes = encoded `bl 0x6090`, cave all zero,
  key-table sanity, settings via key names), check (only hook + cave differ, vectors + end mark intact,
  hook decodes to entry, code == built blob), extract (RCDATA 4000 from an updater .exe, read only).
- `app/sonix.mjs`: ISP frames + guard, WebHID and WebUSB transports, interface-3 picker, install with
  stock-file-first and model checks (descriptor IDs in the image, or user confirmation), failure policy
  (before erase: send 07, nothing changed; after erase: never start, offer stock), overlay apply (same
  bytes as Python), PE extraction. `app/fake_sonix.mjs` pretend chip (512 KB flash with loader, captures
  every frame, fault injection). `app/sonixui.mjs` home-page box. `app/routes_sonix.mjs` catalogue rows.
- Checks: Python/Unicorn 15/15, Node 54/54, Playwright UI 11/11, nuphy_ui and brands_check unchanged.

## 4. Still owed

- One test on a real MINI 60 HE PRO (V1.53): WebHID sees interface 3 on Windows? install, Quick Stop
  feel, way back.
- One stock file (updater .exe is enough) per other model / version to write its recipe.
- Location of the SN34F280 BOOT pad (insurance against an overlay that crashes at start).
- Optional next features on the same seams: Soul's Lowest point / Intent ideas need the per-key hook
  (0x2E38) and travel tables (0x20002BB2 / 0x20002EB2); deliberately left out of v1.
- Zero-flash alternative worth noting: the stock HFD protocol (OpenAula PROTOCOL.md) already sets
  per-key actuation / RT / SOCD / mod-tap over the vendor interface; Soul HE could drive it without any
  flashing.
