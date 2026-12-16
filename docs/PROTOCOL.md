# Soul commands (raw HID)

The keyboard enumerates as USB 1209:0001 "Soul 68 HE" with a raw HID interface on usage
page 0xFFAB / usage 0xAB. It uses 64-byte reports with no report ID. Byte 0 is the
command. The reply echoes it, or sends 0xFF when the command was refused. Every libhmk
command (0-0xF0) works as upstream, so hmkconf can also configure the board. The Soul
commands are listed below. Travel is 0-255 (0 = up, 255 = bottomed out); time is in ms
unless noted.

| ID | Name | In | Out |
|---|---|---|---|
| C0 | Info | - | "SOUL", settings version, keys, profiles, pairs, recording, record seconds (u32), bump trips (u16), bump active, Ultra point, travel um (u16) |
| C1 | Get keys | profile, offset | up to 10 x key (6 bytes) |
| C2 | Set keys | profile, offset, len <= 10, keys | - (refused if top + bottom dead zone > 200; intent speed and point clamped, see Value checks) |
| C3 | Key Print | 0 stop / 1 start new | recording |
| C4 | Stats | offset | up to 6 x 10 bytes: strokes u16, depth, depth sd, down speed, up speed, rest wobble, hold/4, intent fires, shallow fires |
| C5 | Suggestions | offset | up to 6 x (ok, actuation, rt down, rt up, intent speed, intent point, intent lift, flags: 1 Ultra ok, 2 stricter, top dead zone, bottom dead zone) (2.04; 2.03 and before sent 7 x 8 bytes without the dead zones) |
| C6 | Apply | profile, 9-byte key bitmap, flags: bit0 also turn Intent on, bit1 also the dead zones (2.04), bit2 Ultra Click on where it suits the key and off where not (2.04) | keys changed |
| C7 | Pairs | 0 get / 1 set + 4 x (a, b) | 4 x 11 bytes: a, b, changes u16, overlaps u16, avg overlap ms u16, avg gap ms u16, SOCD advice |
| C8 | Reset Soul settings | - | - |
| C9 | Apply SOCD | profile, pair slot, mode (0 off, 1 last input, 2 deeper key, 3-5 as CC, 255 = advice) | mode written (refused on a clash) |
| CA | Live | offset | up to 31 x (travel, bits: 0 pressed, 1 by intent, 2 moving fast, 3 bump guard) |
| CB | SOCD state | profile | 4 x (a, b, SOCD on the keyboard now for each Key Print pair, mode as CC; 6 = a behaviour set elsewhere) |
| CC | Set SOCD | profile, first key, second key, mode (0 off, 1 last key pressed wins, 2 deeper key wins, 3 first key wins, 4 second key wins, 5 neither), replace (1 = take the keys out of other pairs) | result (0 ok, 1 a key is in another pair, 2 a key has another advanced key, 3 no free slot, 4 bad input), clashing pair |
| CD | List SOCD | profile, offset | total, count, then up to 20 x (first key, second key, mode) |
| CE | Board block (2.05) | offset (u16 LE) | block size (u16 LE, 0 = not a Soul V1 build), bytes sent (up to 56), then the bytes of `soul_board_t` (fw/include/soul_board.h) from that offset |

| CF | Lowest point: get (2.06) | offset | bit per profile where it is on, current profile, keys in packet, then up to 8 x (speed limit, firm point, rest = top dead zone, presses u16, misclicks u16); presses and misclicks count since power-up |
| D0 | Lowest point: set (2.06) | profile, 0 off / 1 on | bit per profile |
| D1 | Lowest point: forget (2.06) | key, or 255 = every key | - (saved at once) |
| D2 | Quick Stop (2.06) | profile, 0 get / 1 set, bit per Key Print pair slot, tap ms (1-150) | bits, tap ms, stops since power-up u16 |
| D3 | Unfired strokes (2.06) | offset | up to 15 x (count u16, deepest, average): Key Print strokes that went down and back up without a press |
| D4 | Multi-tap (2.06) | profile, 0 get / 1 set, 4 x (key 255 = unused, presses 2-8, gap ms 5-50) | the 4 entries |
| D5 | Tournament mode (2.07; flags 2.08) | [1] 0 get / 1 set, [2] flags: bit 0 on, bit 1 keep SOCD on while on (Valorant mode); any other bit refused | [1] flags. Whole keyboard, saved. With it on Full press (Dynamic Keystroke) and macro keys act as plain keys, Quick Stop and Multi-tap stop, and SOCD (Null Bind) pairs act as plain keys unless bit 1 is set; any change lets go of every held key first. The 2.07 values still mean the same: 0 off, 1 on with SOCD off. 2 = off, with "keep SOCD" remembered for the next time it goes on |
| B0 | Set profile (2.08) | [1] profile 0..3 | [1] the current profile. Switches the active profile exactly like the profile keys (every held key let go first). Refused for 4 or more, or a profile not in use. For the app's game watcher |

INFO (C0) byte 5 is the settings version (3 from 2.07); byte 22 = 1 on 2.07 or newer, byte 23 = the Tournament mode flags (2.07: 1 while it is on; 2.08: bit 0 on, bit 1 SOCD kept).
The Tournament mode key is keycode 0xF8 (SP_TOURNAMENT): each press switches it on or off and keeps bit 1 as it is.
While Tournament mode is on (2.08) the Tournament mode key, or Esc when the keymap has none, lights orange over the effect (magenta with SOCD kept).

A 2.07 app reading byte 23 or D5's answer as "1 = on" sees 3 (on, SOCD kept) as not 1: test bit 0.

Settings version 2 (2.06) adds, after the version 1 table: Lowest point on per profile,
Quick Stop bits and tap ms per profile, 4 Multi-tap entries per profile, then 3 learned
bytes per key. A version 1 table (2.05 and older) is kept and these are added with
everything off. Learned values are written only after the keys have been still for 3 s,
and at most every 2 minutes.

Settings version 3 (2.07) adds one byte after the version 2 table: Tournament mode
(0 off, 1 on; from 2.08 the D5 flags, unknown bits cleared at start). A version 2 table
(2.06) is kept and Tournament mode is added off.

"Full press adds a key" in the program is a libhmk Dynamic Keystroke (advanced key type
2) written with libhmk's own command 133: the key's own keycode presses at the first
press and lets go at release; the added key presses at the bottom-out point and lets go
when the key rises from it.

INFO (C0) byte 21 is 1 on 2.06 and later (the commands above). INFO (C0) byte 20 is 1 on a Soul V1 (auto-build) firmware: the app then reads the board block
with CE and draws that keyboard instead of the MAD68 HE Limited.

SOCD is a libhmk Null Bind on layer 0 (first key = primary). A key can be in one advanced
key per layer, so a pair that shares a key with another pair clashes; with replace the
other pairs using either key are removed. Other advanced keys (tap-hold, macros) are never
touched. 32 advanced key slots per profile.

Rapid Trigger lives in libhmk's actuation map (rt down, rt up). A key can have Rapid
Trigger and Intent Trigger (or Ultra Click) at once: Intent Trigger decides the first
press, then Rapid Trigger's distances decide let-go and re-press until the key is back
near the top (Continuous is ignored for such keys).

Out of the box (first start and factory reset) every key has Rapid Trigger 11/11 (about
0.17 mm), Intent Trigger and Key Print on, actuation 116 (about 1.8 mm).

Key (6 bytes): flags (1 Intent Trigger, 2 Key Print, 4 Ultra Click), top dead zone,
bottom dead zone, intent speed (units/ms), intent point, intent lift.

Settings are stored in the wear-levelled settings block at offset 12288: magic "SOUL",
version 1, size, keys[4 profiles][68], pairs[4][2].

## Value checks (2.07)

The firmware checks what the settings commands send. A value it can bring into range is
clamped and the command succeeds (read the setting back to see what was stored); a value
it cannot is refused (0xFF reply, nothing written).

| Command | Value | Rule |
|---|---|---|
| C2 Set keys | top + bottom dead zone | over 200 refused |
| C2 Set keys | flags | unknown bits dropped |
| C2 Set keys | intent speed | at least 3 units/ms (1 and 2 are raised to 3: at 1, sensor noise at rest fired 2,878 presses in 10 s) |
| C2 Set keys | intent point | at least 4, and at least top dead zone + 2 (raised to that) |
| C6 Apply | actuation, intent speed, intent point | the same clamps as 83 and C2; dead zones that would cover over 200 keep the key's old ones |
| 83 Set actuation map | actuation point | 4-250 (0-3 raised to 4, 251-255 lowered to 250) |
| 83 Set actuation map | Rapid Trigger down / up | kept as sent: 0 = off (rt up 0 = same as rt down) |
| 83 Set actuation map | Continuous | anything but 0 stored as 1 |
| 07 Set calibration | rest value | over 4095 (12 bits) refused |
| 07 Set calibration | bottom-out threshold (counts from rest to bottom-out) | under 100 or over 4095 refused |
| 8B Set gamepad options | analog curve | points not in left-to-right order refused |
| 85 Set advanced keys | advanced key | unknown type refused; a key or layer that does not exist refused (type 0, none, always accepted). 2.08: an advanced key of an unknown type already in the settings is left out when they load |
| 89 Set gamepad buttons | button | over 25 (past the right trigger, GP_BUTTON_RT) refused (2.08) |

Profile, layer, key and offset indices were already checked on every command (out of
range = refused), as were the pairs (C7), Quick Stop (D2), Multi-tap (D4), Lowest point
(D0) and SOCD (C9, CC) values.

At start the firmware also checks what is stored, so settings damaged by a power loss
during a write on an older build (or written by an older configurator) cannot leave a
dead key. Only what is wrong is rewritten, each value on its own:

- Soul key that reads all 0xFF, or whose dead zones cover over 200: the default key
  settings; otherwise the C2 clamps above.
- Actuation whose Continuous byte is neither 0 nor 1 (as when its last bytes read 0xFF):
  the key's default actuation; otherwise the 83 clamps above.
- Calibration outside the 07 rules: the board's default calibration. A key's saved
  bottom-out threshold over 4095: 0 (learned again).
- Profiles / layers in use outside 1..max: all; current profile not in use: 0.
- Pairs with a missing key or a key twice: unused. Lowest point not 0/1: off. Quick
  Stop bits for missing pairs dropped, tap length outside 1-150 ms: 40. Multi-tap
  entries outside their ranges: unused. Learned Lowest point values outside their
  ranges: the defaults.

## Settings store (2.07)

The settings live in a wear-levelled store (16 KB of settings, then a 64 KB write log, in
the last 128 KB flash sector). Each change is appended to the log; when the log is full
the sector is erased and the settings written again in one piece (a consolidation, about
a second with the keyboard stopped).

- A log entry's payload word is programmed before its header word, so a power loss
  between them leaves an empty header (seen at the next start: the store is
  consolidated without it) instead of a header pointing at 0xFF.
- With under 4 KB of log left, writes still go in the log and the consolidation waits
  until the keyboard is idle: no key pressed for 30 s with USB up (2 s before 2.08), or
  USB suspended. Only a full log consolidates at once. The settings in use are in RAM
  either way.
- The watchdog is stretched to its longest (about 30 s) for the sector erase and set
  back afterwards, so a consolidation never resets the board into the updater.
- The settings migration after an update and a factory reset are written as one
  transaction (begin and commit marks in the log): if the power goes before the
  commit, the next start leaves the whole of it out, finds the old settings and runs
  it again.

## Reading the stock MadLions firmware (Soul HE 2.5.0)

`app/stock.mjs`, read-only, 32-byte reports on usage page 0xFF60 (report id 0). Layouts from
OpenMAD (github.com/acciaw/OpenMAD, GPL-3), protocol version 9. Travel values are u16
big-endian in 0.01 mm. Key slot = row * 15 + col (`BOARD.stockSlot` maps Soul keys to slots).

| Read | Request | Reply |
|---|---|---|
| Protocol version | `01` | u16 at [1] |
| Actuation, 12 keys | `02 96 0D 00 00 off_hi off_lo n` | n x u16 from [8] |
| Rapid Trigger, 4 keys | `02 96 0E 00 00 off_hi off_lo n` | n x (on, release u16, press u16) from [8] |
| Dead band | `02 96 0B` | top u16 at [3], bottom u16 at [5] |
| Advanced key i (16) | `02 96 20 00 00 01 i i` | mode [7] (1 Rappy Snappy, 2 SOCD last, 3 key 1, 4 key 2, 5 neutral, 6 OKS), key 1 row/col [13] [14], key 2 [15] [16], layer [17] |
| Keymap, 28 bytes | `12 off_hi off_lo n` | n bytes from [4]: 4 layers x 75 slots x u16 BE (QMK codes; 0x409 = Fn) |
