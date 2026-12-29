# Soul commands (raw HID)

The keyboard enumerates as USB 1209:0001 "Soul 68 HE" with a raw HID interface on usage
page 0xFFAB / usage 0xAB. It uses 64-byte reports with no report ID. Byte 0 is the
command. The reply echoes it, or sends 0xFF when the command was refused. Bytes a reply does
not name are 0 (2.17; up to 3.1.1 they, and every byte of a refused reply, could be what the reply
before had there). Every libhmk
command (0-0xF0) works as upstream, so hmkconf can also configure the board. The program
uses libhmk's GET_SERIAL (14, reply: the chip's 96-bit unique ID as 24 hex characters,
the same text as the USB serial string) to tell keyboards apart, since every Soul
keyboard has the same USB IDs (app/kbid.mjs). The Soul
commands are listed below. Travel is 0-255 (0 = up, 255 = bottomed out); time is in ms
unless noted.

| ID | Name | In | Out |
|---|---|---|---|
| C0 | Info | - | "SOUL", settings version, keys, profiles, pairs, recording, record seconds (u32), bump trips (u16), bump active, Ultra point, travel um (u16). 3.0, small images: [58] 0x53 "S" [59] 0x4C "L" [60] what this build leaves out, a bit each: 1 gamepad, 2 Dynamic Keystroke, macros and Tap Dance, 4 Lowest point mode, 8 neighbour shadow, 16 Quick Stop, Multi-tap, the misclick key and D3, 32 the first key finder (D9 to DD, DE ops 10 and 11), 64 (2.18, Soul AT32) the universal finder (DE op 5): the everyday file of a keyboard that has a setup file too. Their commands are refused. A setup file is one with 1, 2 and 4 set and 64 clear. Without the two letters [60] means nothing (before 2.17 it could be an old byte) |
| C1 | Get keys | profile, offset | up to 10 x key (6 bytes) |
| C2 | Set keys | profile, offset, len <= 10, keys | - (refused if top + bottom dead zone > 200; intent speed and point clamped, see Value checks) |
| C3 | Key Print | 0 stop / 1 start new | recording |
| C4 | Stats | offset | up to 6 x 10 bytes: strokes u16, depth, depth sd, down speed, up speed, rest wobble, hold/4, intent fires, shallow fires |
| C5 | Suggestions | offset | up to 6 x (ok, actuation, rt down, rt up, intent speed, intent point, intent lift, flags: 1 Ultra ok, 2 stricter, top dead zone, bottom dead zone) (2.04; 2.03 and before sent 7 x 8 bytes without the dead zones) |
| C6 | Apply | profile, 9-byte key bitmap, flags: bit0 also turn Intent on, bit1 also the dead zones (2.04), bit2 Ultra Click on where it suits the key and off where not (2.04) | keys changed |
| C7 | Pairs | 0 get / 1 set + 4 x (a, b) | [1..44] 4 x 11 bytes: a, b, changes u16, overlaps u16, avg overlap ms u16, avg gap ms u16, SOCD advice. Counter-strafe practice (bytes older readers never looked at): [45..52] 4 x the last change of direction in ms (s16 LE: > 0 the gap from letting go of the old key to pressing the new one, < 0 how long both were held, clamped to -32767; 0 = none yet or same reading), [53..56] 4 x the key that change went to (255 = none yet), [57] 1 = these fields are here, [58] 0xC7. Builds without them leave [45..63] as the previous reply had them (before 2.17), so a reader needs both [57] = 1 and [58] = 0xC7. One rise of `changes` is one change; it wraps at 65536. A rise of more than 1 between two reads means changes were missed |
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
| D5 | Was Tournament mode (2.07 to 2.13; removed) | [1] 0..3 as before | [1..3] 0 (off), whatever was asked; nothing is stored. Kept so older programs see it as off. Firmware 2.07 to 2.13 answered its flags (bit 0 on, bit 1 SOCD kept) |
| B0 | Set profile (2.08) | [1] profile 0..3, [2] 1 = quietly (2.17): the new profile's number key does not light up for its second. Older firmware takes the byte and lights it | [1] the current profile, [2] 1 = it waits (2.10): a key is down, and the switch comes when every key is up, after 2 s at the latest ([1] is still the old profile). Switches the active profile exactly like the profile keys (every held key let go first). Refused for 4 or more, or a profile not in use. For the app's game watcher and its Blind test, which sends the quiet byte |
| D6 | Per-key noise (2.08) | 0 read + key offset, 1 = start a new measurement, 2 = stop "Check my keys" (2.17; refused before) | read: keys in packet (up to 7), then per key 8 bytes: rest ADC (u16 LE), bottom-out ADC (u16 LE), idle peak-to-peak in ADC counts (cap 255), idle standard deviation x10 (cap 255), deepest travel of a movement that went back up without pressing, 0. Start and stop: out[1] = 0. See "Check my keys" below |
| B1 | Misclick (2.08) | key, or 255 = the last key that fired early (Intent Trigger, Ultra Click, Lowest point) in the last 2 s; 4.0, in a profile where every key adjusts itself: or the last key without an early press that fired after it | key changed (255 = none), what (0 nothing, 1 Lowest point ladder step, 2 the key's own Intent speed), its new value |
| B2 | Neighbour shadow (2.08) | profile, 0 get / 1 set, 0 off / 1 on | bit per profile where it is on, early fires held back since power-up (u16 LE), 1 = this build knows its key positions (0 = the shadow never acts) |
| B3 | Stats (2.10), read only | - | the last whole 1 s window (all 0 until the first ends), little-endian: [1..4] main-loop passes per second (u32), [5..8] full matrix scans per second (u32), [9..10] columns worked on per pass, average x10 (u16; a whole frame counts all its columns, 1 on a driver without columns), [11..12] host wait, average us (keyboard report in the endpoint until the host took it; u16: timed in the USB interrupt when [23] bit 0 is set, else when the main loop sees it, up to one main-loop pass late), [13..14] host wait, most us (u16), [15..16] reports that waited more than 1.5 poll intervals of the rate in effect ([22]; before r6 125 us on any high-speed link) (u16), [17..18] scan to report, average us (the column read that saw a key change until its report went into the endpoint; u16), [19] 1 = high-speed USB (r6: Soul AT32 too; before, 0 on Soul AT32 at any speed), [20..21] times the key scan stopped and was started again since power-up (u16; 0 on boards without the check), [22] r6: the polling rate in effect, in thousands of reports a second (1, 2, 4 or 8; 0 on older firmware: then 8 on a high-speed link, 1 on full speed, and on Soul AT32 the INFO 0xD8 bytes [40] link and [41] rate), [23] r6 flags: bit 0 = the host wait is timed in the USB interrupt (Soul AT32; older Soul AT32 timed it a whole blocking key scan late, so [11..16] read as the scan time and every report as late: the app shows no wait or verdict for it), bit 1 (r7) = [24..27] are there, [24..25] scan to report, most us (u16), [26..27] key changes [17..18] and [24..25] are from (u16; 0 = no key changed in that second, and every time is 0), bit 2 (Soul AT32 1.17; 2.17: every build with the live read, SCAN 22) = [28..31] are there, [28..29] live read: time between two readings of a key that moves or is held, average us (u16; 0 = none was), [30..31] such readings in that second (u16), bit 3 (3.0: the MAD68 HE Limited, soul-v1 and Keychron / Lemokey builds; 2.17: `soul-at32-nuphy`) = [32..39] are there, how the keys are read: [32] now, [33] the fastest way this build has (1 = one reading after the other, 2 = three ADCs at once, 3 = the scan runs by itself, 4 = one ADC with shorter times than the maker's), [34] why it is not the fastest (0 it is, 1 the check at the start said no, 2 it stopped or failed while playing, 3 the check while playing said no, 4 the start before did not get through it, 5 not possible with this board's wiring), [35] times the check while playing has gone all the way round without a fault, [36] the largest difference it saw, quarter counts, [37] settle time in use, us, [38] ADCs in use, [39] 2.17: 3 = the live readings (SCAN 22) differed from the normal ones and are off until the keyboard is plugged in again, else 0. Key readings a second = [5..8] x the board's keys |
| B5 | Live learning (2.10) | [1] 0 read, 1 set: [2] profile [3] flags (bit 0 locked; other bits refused) [4] trim, signed -4 (looser) .. +4 (stricter), 2 missed it (as SP_MISSED) | read and set: [1] bit per profile where Lowest point mode is on [2] bit per profile where it is locked [3] current profile [4] 1 = nothing is learned now (locked) [5] 1 = this build has the keyboard-only keys (SOUL_LIVE_MENU) [6] profiles [7] bit 0: this build has the actuation and Rapid Trigger keys 0xE2-0xE5 (2.25, SOUL_ONBOARD; 0 before 2.25) [8..] trim per profile (signed). Missed it: [1] the key made looser (255 = none) [2] its new ladder step. Lock and trim are the settings v5 byte learn[p] (bit 0, bits 4-7); saved at once. Locked: the keys keep what they learned (Lowest point mode stays on); the misclick key, missed it and B1 change nothing. Trim moves every key's ladder step (0-8, past 8 = firm only) by that much on top of what it learned, clamped 4.0 (firmware 2.18): in [1] 3 = set "every setting adjusts itself" for profile [2] to [3] (0 / 1), answers as a read; a set with [1] 1 leaves that switch as it is. Out [7] bit 1: this build can do it, [20] bit per profile where it is on (settings `learn[p]` bit 1). |
| B8 | Echo Guard (2.11) | [1] profile 0..3, [2] 0 get / 1 set / 2 forget learned depths, [3] (set) 0 off / 1 on | [1] bit per profile where it is on (settings v5 byte `echo_off` holds the off bits, 0 = on everywhere), [2..5] echoes held back since power-up (u32 LE), [6..9] of those, strokes that pressed on and fired (u32 LE), [10..11] held strokes that went back up and were pressed again within 250 ms (u16 LE), [12] 1 = this build knows its key positions (0 = Echo Guard never acts), [13] the starting echo depth (64 = 1.0 mm), [14] keys whose depth the misclick or missed-it keys changed, [15] window ms, [16] lag ms. Refused for profile 4 or more, sub-op 3 or more, or on/off above 1. Learned depths are in RAM only |
| B9 | Proof Recorder (2.11) | [1] 0 get, 1 set the trial floor [2] (units, 0 = no trial, at most 128; also starts the counts again), 2 start the counts again, 3 the depth floor switch: [2] profile [3] 0 off / 1 on [4] units (0 = the default, at most 128; saved) | [1] trial floor [2..5] fires [6..9] of those, refused by the trial [10..13] fires marked with the misclick key [14..17] of those, refused by the trial (u32 LE, since power-up or the last start again) [18] depth floor units in the settings (0 = default) [19] bit per profile where the depth floor is on [20] the default floor (26 = 0.41 mm). The trial never changes what the keyboard sends: a press is refused when it fired early and never got to the floor while still moving fast (and never reached the firm point). The depth floor raises Lowest point mode's early point to the floor (never past the firm point) in the profiles where it is on. Builds with the event log only (INFO byte 28) |
| BB | What else the keys learned (4.0, firmware 2.18; refused by builds without Lowest point mode) | offset | [1] 1 (this layout) [2] bit per profile: every setting adjusts itself [3] keys in this packet, then up to 6 x 9 bytes: let-go distance learned (signed: travel units added to the key's own Rapid Trigger distances, or to its Intent lift), let-go distance in use in the current profile (Rapid Trigger's, or the lift; 0 = none), the point a slow press fires at in the current profile (firm point, or a plain key's actuation point; 0 = the key does not learn in this profile), usual depth of a clean press (0 = not known yet), how careful (2 bits each: speed step, firm point, let-go distance; 0-3 = a step lower after 32 / 128 / 512 / 2048 clean presses), fastest movement that did not fire (units/ms), deepest (travel), most a pressed key rose and came back (travel), flags (bit 0-2: that kind is on trial after a step lower; bit 3: learns as a plain key, no early press; bit 4: the let-go distance in use is the lift, the key has no Rapid Trigger; bit 5: the speed step is over where the key starts; bit 6: the firm point is over where it starts). [58] the current profile, which the values in use and bits 3-4 are for [59] 1: the let-go distance, the depth, how careful and what the key has seen are kept when the keyboard is unplugged (the trial bits never are: a key is off trial after power-up), 0: this keyboard has no room for them |
| BC | Two keyboard lanes, "16,000 Hz" (`soul-at32-ml2` only, fw/include/soul_lanes.h; refused elsewhere) | [1] 0 read; 1 set: [2] 0 / 1 two lanes, [3] halvings below 8000 Hz 0..3 (0 with two lanes); 2 start the 2 s try-out (not while USB is not set up). Anything else is refused | see "Soul AT32: two keyboard lanes" below |
| BD | Switch type (3.0; INFO byte 29 = 1) | [1] 0 read; 1 set: [2] curve, k in eighths (8..255, 0 = the standard curve) [3] full travel in 20 um (100..250, 0 = 4.0 mm) [4] 1 = keep every key firing at the same place (its numbers change), 0 = keep the numbers. Anything else is refused | [1] curve [2] full travel [3] 1. See "Travel curve" below |
| BF | Rapid Trigger + (4.0; INFO byte 30 = 1, refused elsewhere) | [1] 0 read: [2] the first slot wanted; 1 forget: [2] key, 255 = every key; 2 set: [2] the options byte (bit 0 = off the floor only; any other bit is refused), saved. Anything else is refused | [1] slots: the keys of a profile that can have it at once (as INFO byte 31) [2] the options byte; from 4.1 with bit 7 set when the pressure part works on a stiff floor too (in the reply only, never sent) [3] the length of a row (18), then from [4] up to 3 rows, one per slot, from the slot asked for (after a forget or a set: from slot 0). See "Rapid Trigger +" below |

INFO (C0) byte 5 is the settings version (3 from 2.07, 4 from 2.08); byte 22 = 1 on 2.07 or newer, byte 23 = 0 (was the Tournament mode flags up to 2.13); byte 24 = 1 on 2.08 (B1, B2, D6, the speed ladder in CF), 2 on 2.09 (the hold guard; no new commands), 3 on 2.10 (B3, B4, B5, B6, B7), 4 on 2.11 or newer (B8), 5 on 2.12 or newer (PAIRS bytes 45-58, Auto optimise keeps the Intent speed at the default or stricter), 6 on 2.13 or newer (B5 reply byte [7], B3 bytes [22] and [23]), 7 on 2.14 or newer (no Tournament mode), 8 on 2.15, 9 on 2.16, 10 on 2.17 (D6 with 2, B0 with 1 in [2]), 11 on 2.18 (BB, BF), 12 on 2.19 (BF: bit 7 of the options byte in the reply, row byte 15, bit 5 of a row's bits; no new commands): always the version's last part minus 7, set by `build.py` from `tools/fwversions.py`. Byte 27 = 1 when the build has Echo Guard (2.11; 0 on lean builds). Byte 28 = 1 when it has the Proof Recorder and the depth floor (B9; builds with the event log). Bytes 18-19 = the full travel in um (4000 until a switch is picked with BD). Byte 29 = 1 on 3.0 or newer: BD works. Byte 30 = 1 when the build has Rapid Trigger + (4.0): BF works and bit 3 of a key's flags is kept; byte 31 = the keys of a profile that can have it at once (8, or 2 on a chip with little memory). Both are 0 on older firmware and on builds without it. 0xB4 events, 2.11: byte [2] bit 7 = the Proof Recorder's trial would have refused this fire. B1 reply kind 3 = an Echo Guard depth changed, 4 = a firm-point fire marked in the event log only (nothing learned).
Keycode 0xF8 was the Tournament mode key (2.07 to 2.13). It is reserved (SP_RESERVED_F8): it may still be on a saved keymap, and sends and does nothing.

The misclick key is keycode 0xF9 (SP_MISCLICK, 2.08; 4.0: in a profile where every key adjusts itself it also
reaches the last key without an early press, and its own press and Fn's no longer take that key's place): it marks the last key that fired early
in the last 2 s (never itself) one step stricter, like B1 with 255, and sends nothing.

"Check my keys" (D6; MAD68 HE Limited, Soul Instant 68, `soul-at32-ml2`, `soul-at32-ry`, `w669-at32`,
`soul-any-at32f405`; elsewhere D6 only measures, and 2 is OK and does nothing). For 3 minutes from a start (1) each key's bottom-out value is its deepest settled
reading, lower than before or higher (60 to 200 % of its travel at the start). Since 2.17 that is only a
try. The program sends:
1. `D6 1`, waits with the hands off, and reads the idle numbers once (`D6 0` from key 0 to the last);
2. while the keys are pressed, LIVE as it likes;
3. at the end `D6 0` from key 0 to the last again: the result. That second read is what keeps it: the
   keys it changed have their new travel from then on, the check is over, and they are saved once no key
   has been pressed for 30 s. (Programs before 2.17 do just this, so their checks are kept too. Read twice
   before any key changed, it goes on.)
4. or `D6 2` instead: Cancel, a page that closes, an error, and after a start that was only for the noise
   (the lights page). Every key it changed has the travel it had before at once, and nothing is saved.
   OK also when no check runs or it was kept already.
Without 3 or 4 the check ends as with 2: after its 3 minutes, when USB is unplugged or asleep, at a new
start and before SAVE CALIBRATION THRESHOLD (15); Recalibrate ends it too. Nothing is saved while it
runs. A Cancel in a program from before 2.17 sends nothing: its travels go back after the 3 minutes, or
are kept if the program reads D6 from key 0 before that. Firmware before 2.17 refuses 2 and kept whatever
was pressed in the 3 minutes.

Live learning keys (2.10; none of them sends anything):
0xFA SP_LEARN (tap: Lowest point mode on / off in this profile; hold 1 s: lock / unlock; while
held, every key shows its ladder step: green loose to red strict, purple firm only),
0xFB SP_LEARN_RESET (tap, then the key to forget, which is not sent; Esc or 5 s cancels; hold 3 s:
every key, saved at once), 0xFC SP_STRICTER / 0xFD SP_LOOSER (the profile's trim one step; the
number keys show it, 5 = none), 0xFE SP_NOISE_CHECK (while held: each key's sensor noise, green
to red), 0xE1 SP_MISSED (the last stroke in the last 2 s that went past the rest zone, or was held
back, without firing goes one step looser; Lowest point mode only). Keys whose base-layer or current
keycode is a layer, profile or one of these keys never fire early: they use plain
actuation at 1.0 mm or deeper. The MAD68 default Fn layer has them on Fn+L, Fn+K, Fn+], Fn+[,
Fn+J, Fn+Enter (Fn+M stays Mac mode), with the misclick key on Fn+Backspace.

Actuation and Rapid Trigger keys (2.25, src/soul_live.c; builds with SOUL_ONBOARD, 0xB5 [7]
bit 0; not the generic Soul AT32 build): 0xE2 SP_ACTUATION_DEEPER / 0xE3 SP_ACTUATION_HIGHER
move the actuation point of every key in the current profile one step (about 0.1 mm: 255 x 100 /
travel um units, 6 on a 4 mm switch) deeper / higher; 0xE4 SP_RAPID_TRIGGER_LESS / 0xE5
SP_RAPID_TRIGGER_MORE move both Rapid Trigger distances (rt_down, and rt_up where it is not 0)
one step (about 0.05 mm, 3 units) wider / finer, only on keys with Rapid Trigger on. Each key
keeps its own difference; values stay inside 4-250 (actuation) and 1-60 (Rapid Trigger), and a
value already past a range is not pulled back the other way. Held 0.4 s: a step every 0.1 s.
They send nothing. The steps are kept in RAM and written once (the actuation map, as one
transaction through the settings log, which still waits for 30 s without a key before any
clean-up) 2 s after the last press with no key down, or at once when a press comes in another
profile; GET_ACTUATION_MAP (130) shows them after that. Refused (the key flashes red, nothing
changes) while live learning is locked in the profile, and (the Rapid Trigger
keys) when no key of the profile has Rapid Trigger on. Lights: the number row shows the W key's
value (else the first key's; with the steps waiting) as two digits, the first white, the second
blue, purple when both are the same digit: actuation in tenths of a mm (1.8 mm: 1 and 8), Rapid
Trigger in hundredths (0.15 mm: 1 and 5). The MAD68 default Fn layer has them on Fn+. (deeper),
Fn+, (higher), Fn+' (Rapid Trigger less) and Fn+; (more); the AT32 key finder puts them on the
same Fn keys.

Settings version 2 (2.06) adds, after the version 1 table: Lowest point on per profile,
Quick Stop bits and tap ms per profile, 4 Multi-tap entries per profile, then 3 learned
bytes per key. A version 1 table (2.05 and older) is kept and these are added with
everything off. Learned values are written only after the keys that learn have been still for 3 s (other keys, such as Fn, do not hold the save back),
and at most every 2 minutes.

Settings version 3 (2.07) adds one byte after the version 2 table: it was Tournament
mode (removed). It is not used and is cleared to 0 at start, as is the byte of settings
version 5 after `learn` that marked profiles for it.

Settings version 4 (2.08) adds 4 bytes after the version 3 table: the neighbour shadow
per profile (0 off, 1 on, default on). The learned speed byte of each key is now a step
on the speed ladder (0-8) instead of a speed in units/ms. A version 3 table (2.07) is
kept, and so is a version 2 table (2.06, or a 2.07 update cut short: version 2 with the
version 3 size); a version 1 table gets the
Lowest point defaults. Learned speeds become the nearest step (4 -> 0, 5 -> 1, 6 -> 2,
7 -> 3, 8 -> 4, 9 -> 5, 10 -> 6, 11 -> 7, 12 and up -> 8). The whole update is one
wear-levelling transaction (wear_leveling_begin / commit): if the power goes half way the
next start finds the old table and updates it again. Factory reset is a transaction too.

Speed ladder (2.08, Lowest point mode), per step: speed limit in units/ms and how long a
fast press must stay fast before it fires (time, so the same at any scan rate):

| Step | 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 |
|---|---|---|---|---|---|---|---|---|---|
| Limit | 4 | 5 | 6 | 7 | 8 | 8 | 10 | 10 | 12 |
| Confirm us | 480 | 480 | 480 | 480 | 480 | 980 | 980 | 1480 | 1480 |

Home keys (W A S D, the SOCD / Key Print move pairs, and keys whose layer-0 keycode is
W, A, S, D, Left Shift, Left Ctrl or Space) start on step 2; reach keys start 2 steps
stricter (step 4) and step back to their own start, not the home one. A key tightens one
step after 2 misclicks of a kind in 20 presses (the misclick key: one step at once), steps
back after 256 presses with no misclick, and loosens 2 steps when a fast stroke reached
the firm point without firing (a dropped press). Intent Trigger keys outside Lowest point
mode also confirm for 480 us (2.07: 2 scans).

Every setting adjusts itself (4.0, firmware 2.18). The learner of Lowest point mode tends
lower: every 32 clean presses take the speed step, the firm point (down to 0.2 mm) and the
let-go distance (down to 3 units) one step lower each, unless something the key did that was
no press is in the way: the fastest movement that did not fire, the deepest one, and how far
a pressed key rose and came back (kept on the keyboard, read with BB; they fade a unit every
512 presses, the deepest one every 4096). The firm point in use stays 8 units clear of the
deepest one (up to 0.6 mm), the let-go distance a third of the rise over it (1 to 3 units),
before any of it fires the key. A
misclick under the value a key started with, or within 32 presses of a step lower, takes the
step back at once and makes the next one take four times as long (32, 128, 512, 2048); over
the start it takes two within 20 presses, and the key comes back a step after 256 clean
presses, as before. The let-go distance is the key's own Rapid Trigger distance, or without
Rapid Trigger its Intent lift, plus what was learned; a let-go and re-press within 15 ms
(the finger's bounce) widens it past the bounce, unless the key rose more than 0.45 mm
before it (then it was one more press: no distance the learner may pick would have held it). In a profile with `learn[p]` bit 1 (B5),
a key with Intent Trigger or Ultra Click plays and learns as in Lowest point mode, and any
other key (not a layer or menu key) learns its actuation point (from 0.6 mm) and its Rapid
Trigger distances. Such a key never fires deeper than its own actuation point: it plays at
the lower of the two, a key set under 0.2 mm plays at its own point, its step lower starts
from the point it plays at, and misclicks never take what it learned past its own point.
Rapid Trigger, SOCD and the other switches are never
turned on or off by it. A locked profile (B5 bit 0) changes nothing: presses are counted,
but no value moves, nothing is noted about what the key did, and no run of clean presses or
trial is carried out of the lock. The learned values are
one set per key for all profiles; what BB adds is kept in a block of its own at the end of
the settings space (2 bytes 0x4D 0x34, then 7 bytes a key: let-go, depth, how careful,
3 x seen, and always reading's "how surely the key is pressed", 0-160), so the settings
keep version 5. Where the settings space has no room for that block (2 KB: soul-n32g and the
movable N32G43x file) it is not kept, BB byte 59 is 0, and the keys learn it again after
every power-up.

CF (2.08): the speed byte of each key is the step's limit in units/ms (as before); out[60]
bit per key in the packet whose step confirms for 1 ms or more, out[61] for 1.5 ms,
out[62] bit per reach key.

Neighbour shadow (2.08): while a neighbour N moves at least 3 times as fast as a key K
(K's speed counted as at least 1 unit/ms) and is at least 3 times as deep plus 4 units
(speed[N] >= 3 x max(speed[K], 1 unit/ms) and travel[N] >= 3 x travel[K] + 4), K fires
only at its firm point and does not count for the bump guard. Never between a Key Print pair, a
layer-0 SOCD pair, or the W A S D keys. Neighbours: the MAD68 HE Limited has a table
generated from keyboard.json (tools/gen_neighbours.py -> soul_neighbours.h); Soul V1 and
Soul AT32 builds compute it at start from the key positions in their board block; with no
positions (B2 out[4] = 0) the shadow is off.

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

Key (6 bytes): flags (1 Intent Trigger, 2 Key Print, 4 Ultra Click, 8 Rapid Trigger + (4.0;
firmware without it drops the bit)), top dead zone,
bottom dead zone, intent speed (units/ms), intent point, intent lift.

Settings are stored in the wear-levelled settings block at offset 12288: magic "SOUL",
version 1, size, keys[4 profiles][68], pairs[4][2].

## Travel curve (0xBD, 3.0)

A key's reading runs from rest (n = 0) to bottom (n = 1023); its travel is
255 log(1 + k n / 1023) / log(1 + k), with one k a switch type (`fw/include/distance.h`).
0 is k = 8.49, the table every build had before (libhmk's fit to GEON Raw HE), number for number.
Kept in the settings as `switch_curve` and `switch_travel`, both 0 after an update: nothing changes until
a switch is picked. The curve and travel are for the whole keyboard, not per key or profile.

Set with [4] = 1 moves, in all profiles, the actuation point, the Intent point and speed, the top dead zone
and Lowest point mode's learned points onto the new curve. The two fixed depths (Ultra Click's point, INFO byte 17, and the 0.3 mm a
bounce at the top must pass) sit at the same readings too. Not moved: Rapid Trigger distances, the Intent
lift, full-press depths, the bottom dead zone and the depth floor. The program always sends 1.

Why the keyboard doesn't find k by itself: it knows a key's reading at rest and at the bottom and nothing
in between. The same readings fit any k, because the sensor's zero is not known (30 counts of zero error
move the middle by up to 0.66 mm) and neither is the finger's speed on the way. A slow press shows only the two ends again.
The values in `app/switchpick.mjs` come from published magnet strengths (`core/bench/switch_curves.py`);
none was measured on a keyboard.

Backups carry the curve they were made on (`sw`); the program moves their points when the keyboard is on
another one (`onCurve`). Share codes are always on the standard curve.

## Rapid Trigger + (0xBF, 4.0; a stiff floor: 4.1)

A held key lets go when the finger starts to ease off it, before the key has risen
(`core/soul_rtp.h`, `fw/include/soul_plus.h`; for people: `RAPID-TRIGGER-PLUS.md`). INFO byte 30 = 1
says the build has it, byte 31 how many keys of a profile can have it at once.
From 4.1 (Soul 2.19) the pressure part also works on a key whose floor gives little
(`CHANGES-4.1.md`). That added no command and no settings byte: one bit in the reply, one byte and
one bit in a row. All three are 0 on 4.0.

- **Per key:** bit 3 (8) of the key's flags (C1 / C2). The keys of the current profile with the bit
  get a slot each, at most INFO byte 31 of them. A key keeps its slot while it has the bit. The rule
  acts only on a key with Rapid Trigger on that is not a layer or menu key.
- **Options byte** (BF with 2 in [1]; saved, for the whole keyboard): bit 0 = off the floor only,
  the pressure part never lets go. A byte with another bit set is refused.
- **Bit 7 of the options byte in a reply** (0x80, `SOUL_RTP_HAS_STIFF`, 4.1): set when this build
  has the pressure part on a stiff floor too. It is read only: it is not saved, and a set with it
  is refused like any other bit than bit 0. So a program takes it off before it keeps or sends the
  byte (`rtpReply` in `app/protocol.mjs` gives it as `hasStiff` and leaves it out of `options`).
  Clear on 4.0, and on a 4.1 build made with `"SOUL_RTP_STIFF": "0"` in its `keyboard.json`, which
  behaves as 4.0 but for 4.1's two mends (`CHANGES-4.1.md`, "Mended").
- **A row** (BF reply from [4], 18 bytes per slot, the start of `rtp_slot_t`): [0..1] seat (u16 LE,
  a level: 16 x counts, 0 = not known) [2] spread, half counts [3] squash, counts [4] noise,
  sixteenths of a count [5] lead, quarter ms [6] score, 0..24, the pressure part switches on at 12
  [7] step 0..5 [8] seats [9] flags, bit 0 = the pressure part is on [10] clean [11] odd
  [12] let-gos taken back (stops at 255) [13] trim, signed -2..+2 [14] key + 1, 0 = the slot is free
  [15] sway (4.1): how far the mean of the last few levels wanders under the held level in a hold
  on a stiff floor, a long mean (up over about 128 levels, down over about 256), 1/64 of a count; 64 after a forget;
  always 0 on 4.0 [16] state and [17] bits of
  this press (bit 0 pressed, bit 3 the pressure part called this press's let-go, bit 4 let go by
  Rapid Trigger +, bit 5 (4.1) that call was made the stiff floor's way, bit 6 (4.1) a call of
  this press was taken back and the hold is settling again).
- **A floor that gives little** (`rtp_stiff()`): seats >= 16 and squash x 16 < 6 x q + spread x 16,
  q = noise kept inside 8 to 32. On 4.0 the pressure part never lets such a key go. On 4.1 it does,
  by fixed sizes instead of a share of the squash: `RAPID-TRIGGER-PLUS.md`, "How a stiff floor is
  read".
- What a key has learned is in RAM only: it is gone when the power goes, and with BF 1.
- A read past the last slot answers with no rows. A program steps through the rows by [3].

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

## Soul AT32: the universal finder (SCAN 5-12, BOARD 4-5)

Soul AT32's own commands sit at 0xD7-0xDF (LEAVE, INFO, PROBE, SET, ADC, PULSE, PLAN,
SCAN, BOARD; see `AT32-KEY-FINDER.md`). Every ID in the range was taken, so the finder
that runs inside the keyboard (`src/soul_finder.c`, `src/soul_wiring.c`) is added as
sub-ops of SCAN (0xDE) and BOARD (0xDF). `in[1]` is the op. A refused command answers
0xFF in byte 0 with the reason in `out[1]`. `app/at32finder.mjs` and `app/at32wire.mjs`
speak this.

| Cmd | Op | In | Out |
|---|---|---|---|
| DE | 5 start | [2] flags (0), [3..16] pins the board keeps off limits (bit per pin id = port * 16 + pin, PA0 = 0) | [1] reason: 0 started, 17 a block is scanning, 21 already running |
| DE | 6 status | - | [1] job (0 none, 1 waiting, 2 running, 3 done, 4 failed) [2] phase (1 every pin, 2 each free pin, 3 again the other way round, 4 SPI sensor chip, 5 checking the scan, 6 done) [3] pin [4] done [5] of [6] SOULWIRE reason [7..10] snapshots [11] idle high [12] SPI chip [13] inputs seen [14] floating pins [15..61] why it failed (text) |
| DE | 7 read | [2..3] offset | the working SOULWIRE block (703 B): [1..2] size [3] n [4..59] bytes |
| DE | 8 stage | [2..3] offset [4] len <= 56 [5..] bytes | changes the working block (keys, timing, name) |
| DE | 9 use | [2] 1 weak pulls, 0 push-pull | [1] reason [2..3] places [4] SOULWIRE reason; SCAN ops 1-4 then walk the working block (until the next PLAN) |
| DE | 10 drive and sample | [2] 1 = the owner allows driving [3] settle us 1..100 [4] samples 1..8 [5] npins 1..4 [6..9] pins [10] levels (bit i = pin i high) [11] repeat 1..64 (driven and let go that many times; read on the last) [12] nch 0..15 [13..27] channels | [1] 0 ok, 1 refused (bad request, no leave, finder busy, unusable / repeated pin, a pin whose own channel is in the list), 2 a pin did not follow (all let go; [2] the pins that did), 3 a pin's own ADC input moves by itself ([2] its index [3..4] lowest u16 [5..6] highest u16 [7..22] the 8 readings, u16 each) [2] pins that followed [3..] u16 average per channel. The finder report's drive survey |
| DE | 11 raw ADC | [2] channel 0..15 [3] pin mode first: 0 keep as it is, 1 analog, 2 floating, 3 weak pull-up, 4 weak pull-down [4] n 1..28 [5] wait in us before the first reading 0..200 | [1] 0 ok, 1 refused (finder busy or a block scanning, bad request, unusable pin) [2] n [3..] n readings back to back, u16 each, nothing thrown away. The pin floats afterwards unless mode 0. Never drives a pin |
| DE | 12 finder notes | - | [1] n (0..10) [2..] n x 6 bytes: pin, code, a u16, b u16. Why the last finder run left pins and inputs out (below); refused while the finder runs |
| DF | 4 commit | (wiring block staged with op 1, scan flags = 0x80) | [1] reason [2] SOULWIRE reason. Both checked, each control pin proved, SOULWIRE page written first, then the wiring block, both read back |
| DF | 5 read | [2..3] offset | the SOULWIRE page, as op 0 |
| DF | 3 erase | - | erases the wiring block page and, if not blank, the SOULWIRE page |

- 2.18: a build with INFO (C0) [60] bit 64 set has no finder. Op 5 answers 0xFF and op 6 job 0; ops 7 to 12,
  BOARD and the rest work as before. The program puts the setup file on first (`AT32-KEY-FINDER.md`, "Two files").
- The finder runs from the main loop. While it runs, USB is served from its poll
  (about every 1 ms) and only INFO and SCAN op 6 are answered; everything else in
  0xD7-0xDF is refused with reason 21 (busy).
- It drives pins with the weak pulls only. Push-pull (op 9 with 0, op 4) only on pins that
  passed the proof (followed both weak pulls) at that moment.
- Pins it never touches: SWD (PA13, PA14); the USB pair in use (PA11/12 on the full-speed
  core, PB14/15 on the high-speed one); PC14/PC15 while the 32 kHz crystal is on; ports
  other than A, B, C and PD2; plus the start mask.
- A wiring block with scan flags 0x80 (`SA_FLAG_WIRE`) has its scan bytes all 0xFF and its
  key sites are SOULWIRE places; BOARD op 2 refuses it (reason 5), op 4 takes it.
- SCAN op 10 drives push-pull pins the weak pulls can't move, only with in[2] = 1 (the
  program asks the owner first): all pins at once with interrupts off, each read back
  about 1 us later (all let go at once if one did not follow), then settle, read, let go.
- SCAN op 10's busy check (each pin with an ADC channel, before anything is driven): the
  pin in analog mode, 25 us, two conversions thrown away (the ADC's sampling capacitor
  still holds part of the last channel's charge), then 8 readings; busy when they spread
  over 300 with the single highest and lowest left out (builds with INFO out[27] = 1;
  before, the plain spread of 8 readings taken at once, which refused the X68 HE's PA1
  PA4 PA5 right after the sensors were read).
- Finder note codes (op 12; a and b u16): 1 step 1a left an input unwatched: it rests
  within 300 of a rail and jumps (median, spread), seen twice 20 ms apart; 2 / 3 / 4 the
  quiet check failed floating / with the pull-up / with the pull-down (median, spread);
  5 the ~1 us drive test failed (level tried, 0); 6 its own ADC while driven was not near
  that rail (level, reading; 65535 = did not follow); 7 a held pin with an ADC channel was
  accepted for driving (median at rest, 0); 8 an input never read between 300 and 3795
  (lowest, highest). At most 10 (one 64-byte answer); the same pin and code again
  updates its note; when full, a code 5 note makes room for another code.
- INFO (0xD8): out[26] 1 = SCAN op 10 is there. out[27] 1 = SCAN ops 11 and 12 are there
  (and op 10's status 3 carries the readings).
- INFO (0xD8): out[22] SOULWIRE version (0 on builds without the universal finder),
  out[23] 1 = scanning from the SOULWIRE page. Block state 4 = a column counter without a
  reset line could not line itself up with the keys at start.
- New reasons: 19 the SOULWIRE block is bad or does not match the wiring block (detail
  in the SOULWIRE reason: 0 ok, 1 magic, 2 counts, 3 stage, 4 pins, 5 inputs, 6 sites,
  7 keys, 8 proof, 9 sync, 10 check, 11 timing), 20 could not line up, 21 busy.

## Soul AT32: polling rate (INFO out[40..43], libhmk 09 / 0A)

- INFO (0xD8): out[40] the USB link (1 full speed, 2 high speed; 0 on older builds: no
  rate choice), out[41] the polling rate in effect in thousands a second (1, 2, 4, 8),
  out[42..43] key reads a second over the last second (u16 LE: main loop passes, each
  reads every key once; while the scan runs by itself, "Settle self-test" below, the
  true scan rate). Kept apart from the finder's bytes (out[30..39] stay 0).
- The rate is in libhmk's options (09 get / 0A set, 16 bits LE): bit 2
  `high_polling_rate_enabled`, bits 12..13 `poll_slower`. On a high-speed link the HID
  endpoints' bInterval is 1 + poll_slower with the bit on (8000 / 4000 / 2000 / 1000 Hz),
  4 (1000 Hz) with it off; on a full-speed link 1 (1000 Hz) whatever is saved
  (`include/usb_poll.h`). Older settings read poll_slower 0: 8000 Hz, as before.
- On a high-speed build (`BOARD_USB_HS`) a 0A that changes those bits answers, then the
  keyboard leaves USB 30 ms later and comes back 100 ms after that (soft disconnect, no
  restart, nothing counts as a failed start), so the PC reads the new descriptors. The
  program waits for it to go and connects again (`app/polling.mjs`).

## Soul AT32: two keyboard lanes (0xBC, `soul-at32-ml2` only)

A second keyboard interface (number 4, endpoint 0x85, bInterval 1, 40-byte NKRO report) next to
the first, so a PC can take two reports every 125 us. Off by default; off, the descriptors are
those of before, byte for byte. Each key belongs to one lane for ever, by its HID code; W and S,
A and D, and the arrow pairs are on different lanes, the modifiers on lane 1. Everything goes out on lane 1 in the boot
protocol, below 8000 Hz, on a full-speed link, suspended, and until the PC has taken a first
report from lane 2. Lane 2 with a report nobody takes for 5 ms gives its keys back to lane 1;
after 8 of those it is left alone until the next set-up.

The set writes the rate (the options' bits of command 0A) and the switch together, replies, and
reconnects USB once. If a PC talks to the keyboard but has not set it up within 3 s with two
lanes, the keyboard reconnects with one; if that is set up within 2 s it saves the setting as 2.

Reply (all three forms):
- [1] setting: 0 off, 1 on, 2 off because the PC would not set it up. It is the last byte of the
  settings (`two_lanes`)
- [2] lane 2 now: 0 not there, 1 there but not in use, 2 in use
- [3] times lane 2 gave its keys back since the last set-up (stops at 8)
- [4] try-out: 0 none yet, 1 running, 2 done; [5] cycles in a microsecond (216)
- [8..55] with [4] = 2, 12 x u32 LE: ms it ran; reports taken from lane 1; from lane 2;
  microframes in which lane 2 was taken first; then min, max, sum and count, in cycles, of the
  time between the two in one microframe; and the same four for lane 1 after the start of its
  microframe

During the try-out both lanes send their unchanged report again at every poll, so nothing is typed
and no key has to be pressed. The times are those of the USB interrupt, a few us coarse.

STATS (B3) keeps its layout: reading to report counts both lanes, the wait for the PC and the
missed polls are lane 1's.

## Soul AT32: learnt settle and the owner's settle (SCAN 20-21)

INFO (0xD8) out[29] = 2: the build scans by itself ("The chain", `src/soul_at32.c`: timer, ADC
sequence, DMA, interrupt) and has these two ops: `soul-at32`, `soul-at32-ry`, `soul-at32-ml2` and
`w669-at32` from 3.0. (1 = Soul AT32 1.15 to 1.17, MadLions V2 only: op 20 was then a test with keys
held down, and its reply had another layout. 0: neither op, refused with 0xFF.)

**Learnt settle.** After the select lines change, the keyboard waits before it reads. How long is
enough depends on the board, so the keyboard measures it: between scans, while no key moves (none
for 0.5 s), it reads one key a short time after another key of the same multiplexer, and once more
much later. The difference is what was left of the other key. Over many pairs it works out which share
of the step between two keys stays, for every multiplexer (on boards with a counter: with and
without a counter step in between), and how sure that is.

- It starts with the default and tries shorter waits as long as no multiplexer keeps more than
  0.6 % of a step (2 deviations sure) or is more than 4 counts off by itself.
- It then uses the shortest proved time + a quarter + 1 us (+ 10 us with row power switches), at
  least 8 us (60 us with row power switches), at most the default. Below that 0.13 % of a step was
  left at most in the PC test (`tests/sa_learn_run.sh`).
- Is the default itself clearly too short, half as much again and twice as much are tried and used.
- It is saved and used at once at the next power-up, checked then, and again every 30 minutes. If a
  check clearly fails, the default is back at once and it learns afresh; after the third time the
  default stays (state 4) until the owner has it forget (op 20, 2).
- The first time takes about 10 seconds to some minutes without a key moving (calculated).

| ID | op | in | out |
| --- | --- | --- | --- |
| DE | 20 learnt settle | [2] 0 read; 1 switch: [3] 1 on, 0 off (the default again); 2 forget and learn again | [1] reason, then the state |
| DE | 21 the owner's settle | [2] 0 read; 1 set: [3] us (6..60; 0 = the keyboard's own again) | [1] reason, then the state |

- Reasons: 0 ok, 1 the scan does not run by itself now (no wiring, or the old walk), 2 out of range,
  3 shorter than the default and not proved, 4 not saved. The owner's settle goes before the learnt
  one.
- State: [2] 0 off (or nothing to learn on this wiring), 1 learning, the default in use, 2 a saved one in
  use, being checked, 3 done, 4 no clean result, the default stays [3] step of the learning (2 = the
  default, 0 and 1 longer, 3 and on shorter) [4..5] wait in use, us [6..7] the default, us [8] the
  owner's, us (0 = none) [9] failed starts of the scan (3 = it stays on the old walk until the next
  power-up) [10..11] the shortest time proved, us (0 = none) [12] the largest share of a step left at it,
  1/100 % (255 = more) [13] learnt settle on [14] failed checks so far [16..17] time under test, us
  [18..21] pairs read at it [22..23] wait in use after a change of an outer select stage, us [24] select
  addresses a scan [25] 1 = a counter or shift register is in front. With reason 1 only [8], [9], [13]
  and [14] count. All numbers of two or more bytes are little endian.
- In the settings: `scan_settle` (the owner's), `learn_off`, `learn_settle`, `learn_info`; 0 in older
  settings means on, nothing learnt. A settings reset or a new wiring forgets them.

## Soul AT32: live read (SCAN 22, every build whose scan runs by itself)

"Always reading" in the program. A key that moves, is pressed or was just let go is read again
between the select addresses of the scan ("Live read" in `src/matrix.c`; the visits are in the
chain's interrupt, `src/hardware/at32f405xx/soul_at32_hw.c`): after every address while one
moves, after every second one while keys are only held (boards with more than 16 addresses: that
many times as rarely as they have 16 of them; up to 6 addresses, not 3). Behind a counter or shift
register, which only goes forward, the scan is made in 2 to 8 sweeps, each reading some of the steps
and every live key on its way. At most 6 keys, 3 of an address; each reading is the average of 4
conversions. Every address keeps its whole
settle time, so a scan of the other keys takes longer meanwhile. `soul-at32`, `w669-at32`, `soul-n32h`
and `soul-m480` (2.17) read held keys less often, once in 8 addresses and half a scan away from the key's
own turn, and the last two a moving one after every second address: no other key waits more than
about 15 % longer while keys are only held.

**Early live reading** (`soul-at32-ry` with row power switches, X68 HE). A row there needs most of
0.2 ms. The keyboard measures by itself, while nobody types (none moves for 0.5 s; under a minute in
the PC test), what share of the row before and of the key itself is there after 3/8 of the wait in
use (else after 1/2, else 3/4), for each input and place in the visit, and then reads a live key that
early and takes the rest of the row before off. The scan's own readings keep their whole wait. Nothing
is saved: it is measured anew after each power-up, and live readings take the whole wait until then. An
input that is not measured surely enough keeps the whole wait. A live reading of a key that stands
still is compared with the scan's own: when 16 of them are more than 4 counts apart on average there is
no early one until the next power-up, and when whole-wait ones are more than 8 apart, no live read.

**The CH32V, HPM and CH58x builds** (`soul-ch32v`, `soul-hpm`, `soul-ch58x` and their variants; none has
run on a keyboard): one live reading a scan while keys are held, two while one moves or keys on more than two
addresses are down, none with more than 12 keys down, as far as it goes from the key's own turn. On CH58x, whose
scan does not run by itself, they are made in the scan's own loop (`include/soul_walk_live.h`), not behind a
counter or shift register of more than 16 steps. HPM boards with row power switches use the plain scan and have
none. A live reading must lie between the scan's own before and after it: more than 8 counts off on average over
16, twice in a row (or 40 once), and there are none until the next power-up ([6] = 2,
`include/soul_live_check.h`).

`DE 16 set on`: [2] 0 read, 1 set; [3] 1 on, 0 off. Reply: [1] 0 ok, 4 not saved (up to 3.1.1 an ok
left the byte of the reply before there: go by [2]); [2] on now;
[3] 1 = the scan runs by itself (without that there is no live read either). Saved in the
settings as `live_off` (0 = on, as older settings read). [4] early live reading: the wait, us (0 = none
now); [5] the wait being measured (0 = none); [6] 0 fine, 1 early readings did not agree, 2 live readings
did not agree at all (both until the next power-up); [4] to [6] are 0 on builds without early ones. STATS (B3) [23] bit 2 says a build has
it. The MAD68 HE Limited, soul-v1 and most Keychron / Lemokey builds answer it too (2.17; the visits
are in `src/hardware/stm32f405xx/analog_live.h`, after every 2nd or 3rd column while a key moves,
every 6th or 8th while keys are only held, and only while the faster scan runs, STATS [32] = 2 or
4). So does `soul-at32-nuphy` (2.17, `src/hardware/at32f405xx/spi_adc_scan.c`: between the four positions
of its multiplexers, after every 2nd while a key moves, once a scan while keys are only held). Elsewhere
the op is refused (0xFF).

## Soul AT32: lighting (SCAN 13-19)

The RongYuan (`soul-at32-ry`) and MadLions V2 (`soul-at32-ml2`) builds drive a WS2812 LED
chain whose layout is not built in: the program saves a **light block** on the keyboard
(`src/soul_light.c`, `include/soul_light.h`). From Soul AT32 1.12.0 the MadLions build can
instead drive an LED driver chip (INFO out[28] = 3, see "An LED driver chip" below).
INFO (0xD8) out[28] = 2 on these builds from
Soul AT32 1.10.1 (op 14's flags, settle and out[2..3], the bit-bang sender, order bit 1, the
settle wait and resends below), 1 on Soul AT32 1.10 (none of those: in[12..13] ignored,
out[2..3] not set, order > 1 refused); 0 on the generic `soul-at32` build (no room in its 88 KB:
no driver, SCAN 13-19 refused). With no
light block every LED stays dark and the lighting commands (COMMAND_*_RGB, 0xE0..) only
store settings. Light op k is SCAN (0xDE) op 13 + k. A refused command answers 0xFF.

| Cmd | Op | In | Out |
|---|---|---|---|
| DE | 13 info | - | [1] 1 = this build has a light page [2] most LEDs (128) [3] 1 = a valid block is saved [4] data pin [5] power pin [6] power mode [7] count [8] order (bit 1 = bit-bang) [9] max brightness. Without a valid block [4..9] = 255 255 0 0 0 0 (1.10 left [4..9] as they were: junk). [10] state [11] reason [12..13] bytes op 16 takes and op 18 gives u16 (509; 909 when out[28] = 3) [14] (1.12.0) the LED driver chip answered: 1 yes, 0 no, 255 no chip lit or not asked yet |
| DE | 14 test | [2] data pin [3] power pin (255 none) [4] power mode [5] count 1..128 (any with the probe flag) [6] first [7] n [8] r [9] g [10] b [11] order 0 GRB / 1 RGB [12] flags: bit 0 the bit-bang sender, bit 1 probe only (other bits ignored) [13] settle ms (0 = 50, at most 250) | [1] 0 ok, 1 refused (no light page, bad count / order, finder running, pin not allowed: see reasons 6-8), 2 the data pin did not follow the drive check, 3 a push-pull power pin did not. [2] the data pin's level with its weak pull-up AFTER the power pin and the settle (0 / 1; 255 not read: refused, or status 3) [3] its level BEFORE the power pin (0 / 1; 255 refused). See "Test and probe" below |
| DE | 15 off | - | [1] 0. The test frame goes dark (a probe sends nothing), its pins are let go, the saved block (if any) lights again |
| DE | 16 stage | [2..3] offset u16 [4] len <= 56 [5..] bytes | into the staged light block (refused past op 13's [12..13] bytes) |
| DE | 17 commit | - | [1] reason. The staged block is checked, its pins checked and drive-checked, the light page erased and written, read back, then lit |
| DE | 18 read | [2..3] offset u16 | [1..2] block size u16 [3] n (<= 56) [4..] the light page's bytes (0xFF on a build without one) |
| DE | 19 forget | - | [1] 0, 11 flash, 13 no light page. All LEDs dark, pins let go, the light page erased |

u16 values are little endian. Pins are ids: port * 16 + pin (PA0 = 0, PA10 = 10).

**Light block** (509 bytes, packed, little endian; the program writes exactly these bytes):

| Offset | Size | Field |
|---|---|---|
| 0 | 4 | magic `SLIT` |
| 4 | 1 | version 1 |
| 5 | 1 | data pin (only PA10 = 10 on these builds: SPI2's data out) |
| 6 | 1 | power pin, 255 = none |
| 7 | 1 | power mode: 1 weak pull-up, 2 weak pull-down, 5 push-pull high, 4 push-pull low (ignored with no power pin) |
| 8 | 1 | order: bit 0 the colour order (0 GRB as WS2812, 1 RGB), bit 1 the sender (0 SPI2 + DMA, 1 bit-bang: the CPU times each bit on the pin); 0..3 (1.10: 0..1). 4, alone (out[28] = 3): an LED driver chip, its part follows the block |
| 9 | 1 | count 1..128 |
| 10 | 1 | max brightness: every channel of the normal lighting is capped here |
| 11 | 110 | LED of each key (Soul key index 0..109), 255 = none; must be < count |
| 121 | 256 | 128 x (x 0..224, y 0..64): each LED's place (checked for LEDs < count) |
| 377 | 128 | 128 x QMK LED flags (1 = modifier) |
| 505 | 4 | check: FNV-1a 32 (offset 2166136261, prime 16777619) of bytes 0..504 |

**Reasons** (op 17 [1], op 13 [11]): 0 ok, 1 magic or version, 2 count, order (> 3) or
power mode out of range, 3 a key's LED is past the count, 4 an LED's place is outside x 0..224 / y
0..64, 5 check word, 6 the data pin is not usable or not one this build can send on, 7 the
power pin is not usable or is the data pin, 8 a pin belongs to the saved key wiring (wiring
block or SOULWIRE block), 9 the data pin did not follow the drive check, 10 a push-pull power
pin did not, 11 flash erase / write / read back failed, 12 the key finder is running, 13 no
light page in this build, 14 the chip part is bad (magic, kind, a register, its check word),
15 the chip's select or clock pin did not follow the drive check.

**State** (op 13 [10]): 0 no block (dark), 1 lit from the saved block, 2 a test frame is
showing, 3 the saved block is fine but its pins failed at start (reason in [11]; nothing
driven), 4 the light page holds something that is not a valid block (dark).

- Pins: the data pin, and a push-pull power pin, are driven only after they followed a ~1 us
  push-pull drive both ways (a resistor may hold them, nothing stronger). The power pin is
  set first and 1 ms passes before the data pin starts; the data pin is low at least 300 us
  before the first frame. Pins of the saved key wiring, and pins the firmware never touches
  (USB pair in use, SWD, crystal), are refused. While the lights hold a pin the key finders
  and the scan treat it as not usable. When let go the data pin rests with the weak
  pull-down and the power pin floats.
- At start-up the saved block is loaded at the first lighting update (after the keys are
  set up) and goes through the same pin checks; if they fail the lights stay dark (state 3).
  The power pin is set, then the first frame waits 50 ms for the LED supply (the main loop
  goes on meanwhile: USB start-up never waits for it), then the frame goes out again every
  20 ms for 2 s (LEDs whose supply came up late, or glitched, get it anyway). The same
  happens whenever the saved block lights again (after a commit, op 15).
- After that, frames are sent only when an LED changed, and never while the key finder
  runs. LEDs at or past the count are never sent.
- The bit-bang sender (order bit 1, or test flag bit 0): the data pin is a plain push-pull
  output (its alternate function off), each WS2812 bit timed from the core's cycle counter
  at 216 MHz (high 0.35 us for a 0, 0.8 us for a 1, 1.25 us a bit) with interrupts off for
  the frame's bits (about 2.1 ms for 70 LEDs), then at least 300 us low. It takes the same
  bytes and the same brightness caps as SPI2. Switching sender re-muxes the pin: SPI2 puts
  PA10 on mux 5, the bit-bang sender back on mux 0.

**An LED driver chip** (out[28] = 3: `soul-at32-ml2` from 1.12.0; order 4). An Awinic
AW20216S on SPI3, as on the MAD Light 60 HE: the block's data pin is the chip's data in (PC12
= 44, the only one), its power pin the chip's enable (PC9 = 41, push-pull high there). The
chip part follows the block at offset 509 (400 bytes, 909 together):

| Offset | Size | Field |
|---|---|---|
| 0 | 4 | magic `SLCH` |
| 4 | 1 | kind: 1 = AW20216S |
| 5 | 1 | select pin (PC8 = 40 on the MAD Light 60 HE) |
| 6 | 1 | clock pin (only PC10 = 42) |
| 7 | 1 | the chip's data out (PC11 = 43), 255 = none |
| 8 | 1 | global current (register GCCR), all LEDs |
| 9 | 1 | current scaling, written to all 216 scaling registers |
| 10 | 2 | 0 |
| 12 | 384 | 128 x (red, green, blue PWM register 0..215) of each LED (checked for LEDs < count) |
| 396 | 4 | check: FNV-1a 32 of the part's bytes 0..395 |

- Enable, select, clock and data are each driven only after the drive check; none may belong
  to the key wiring. The chip is reset when its pins are taken. After the 50 ms settle it gets
  its global current, scalings, configuration 0xB1 (12 switch lines, on), 0x46 = 2 (low power
  while dark), then frames: `A2 00` and all 216 PWM registers (0.26 ms at 6.75 MHz, DMA), sent
  when an LED changed and every 20 ms for the first 2 s.
- The chip answered ([14]): its global current read back equals what was written.
- Op 14 (test and probe) is for WS2812 chains only.
- MadLions' stock firmware for this board writes scaling 200 and global current 200. On the
  MAD60 HE V2 its brightness stops at 200 of 255 on QMK's curve (about 54% on time), and
  MadLions' page warns of missed key presses at high brightness. The program's map asks for
  global current 80 with no curve, so Soul's full brightness stays below that.

**Test and probe** (op 14). Whatever was lit or tested is let go first. Then:

1. BEFORE: the data pin gets its weak pull-up, 1 ms, read -> out[3].
2. The power pin (if any) is set to its mode; push-pull only after the drive check
   (fails: status 3, out[2] = 255).
3. The settle time passes (in[13] ms, 0 = 50, at most 250; also with no power pin), then
   AFTER: the data pin read again, still with its pull-up -> out[2].
4. Probe (flags bit 1): nothing is sent; the power pin stays as set and the data pin keeps
   its pull-up (both held: the key finders can't use them) until op 15 or the next test.
   Otherwise the data pin is drive-checked (fails: status 2, the pin floats, the power pin
   is let go), becomes the output (SPI2, or bit-bang with flags bit 0), the frame goes out
   at once and again every 20 ms from the main loop until op 15 / 17 / 19 or the next test.
   Each channel at most 64, the lit LEDs' channels together at most 4000 (scaled down
   evenly past it), with either sender. The normal lighting pauses meanwhile.

Why the levels: a WS2812's data input has a protection diode to its own supply. With the LED
supply off it clamps the line low, so the data pin's weak pull-up reads 0; with the supply on
it reads 1. Probing each candidate power pin and mode and looking for AFTER = 1 (with BEFORE
= 0) finds the LED power switch without anyone watching the keyboard. A data pin something
else holds high reads 1 both times.
- The light page survives reinstalling the firmware with the maker's updater (it is past
  the area the updater erases). LEAVE 1 (back to stock) erases it with Soul's other pages.
- Settings: on these builds the lighting settings sit after Soul's own settings in the
  store (same store version), filled with defaults (Rainbow Pinwheels, brightness 210) the
  first time.

### Key Print direction changes (C7)

A release into neutral opens one gap for that pair. The next press on either
side consumes it. Only the opposite side within 250 ms counts as a change.
Tapping that side again no longer reuses the original release. Pair slots
track this independently even when they share a key. The report layout and
saved settings are unchanged. Existing recordings cannot be corrected.

Host regression from source/core, with no keyboard attached

    cc -Os -I. bench/pair_replay.c soul_core.c -o /tmp/pairs && /tmp/pairs

For 1,000 groups of A followed by four D taps, a7b5148 counted 4,000
changes and 280,000 total gap ms. The corrected result is 1,000 and 10,000.
This validates the counters, with no claim of reduced input latency.

## Keys and Game keys (3.0, 0xBE)

- 0xBE, no arguments. Reply [1] = 1. Older firmware refuses it (0xFF): the program then says a
  macro key has to be held until the macro is done. What 1 means, no other command changes:
  - A macro (advanced key type 5) plays to its end after a tap. What it still holds then goes up,
    or, with the key still down, when the key is let go. Pressing the key again starts it over. A
    profile change stops it. Before 3.0 letting go stopped it at once.
  - A key that is transparent (keycode 1) on the layer in use has the advanced key of the layer
    below, as it has its keycode: a SOCD pair on Main also works with Fn held.
  - SOCD "deeper key wins": the last pressed key wins once it is as deep as the other, and keeps
    winning until the other is more than 4 units (0.06 mm of 4 mm) deeper. Before, two keys held at
    one depth swapped with the sensors' noise.
- The program writes a double tap as a Tap Dance (type 6) with one press step per action, and a
  recorded macro as press and release steps with the time to the next step in ms (13 bits). It uses
  only the 128 steps of the profile that no other macro or Tap Dance reaches.

## Soul Instant 68: the three readers (0xBA, `soul-instant` only)

INFO (C0) byte [25] is 5 on this keyboard. Numbers are little endian. Request [1] picks the answer:

[1] = 0, summary: [1] 1 = version of this answer, [2] readers (3), [3] readers heard now (bit 0 =
reader 1), [4..5] build of the readers' program carried in the talker, [6] readers the loader was
asked for at this start, [7] bit 0 this is talker B, bit 1 the other talker's socket has 5 V,
bit 2 this one's has, [8..9] us between two turns of a key at rest.

[1] = 1, 2 or 3, one reader: [1] the same, [2] bit 0 heard now, bit 1 it says it is another reader
(its legs 40/41, or crossed wires), [3..4] the build it runs (0 = not told yet), then since power-up
[5..8] frames with its number in the first byte, [9..12] bad ones (another first byte, or a wrong CRC in a frame
that was used), [13..16] missed ones, [17..20] times its stream was lined up
again, [21..22] times it fell silent for 1 ms. [23] status, [24] error, [25] tries and [26..29]
detail of the loader (`instant/loader/instant_loader.h`). [30..32] inputs whose reading falls when
the key goes down, [33..35] inputs that have shown it themselves (bit = input of the reader).
