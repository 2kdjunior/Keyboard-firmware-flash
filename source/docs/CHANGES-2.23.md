# Soul HE 2.23 (2026-12-22)

## Back up everything, copy a profile, and two jobs on one key (program only)

Round 6 gaps 3 and 5 (research/round6-2026-12-22, SYNTHESIS-A section 3). No firmware
change: everything uses commands every Soul build already answers.

### Back up and share (Settings)

Before, "Save as a file" said "everything on this profile" but kept only the key settings,
SOCD, Quick Stop, Multi-tap and full press. Tap-hold, toggle, tap dance, macros, gamepad and
lighting were silently left out.

The card is now **Back up and share**: one line, then

- **Back up the whole keyboard**: every profile plus what all profiles share (lighting:
  effect, colour, per-key colours, Caps Lock and layer light colours, lights-off time; the
  Tournament mode switch; the keyboard options such as Windows key lock and Mac mode).
- **Save profile N**: one profile, everything the keyboard keeps for it.
- **Load a file…**: a profile file goes onto the profile shown; a whole-keyboard file onto
  every profile. A preview lists what will change (grouped by profile), then one button;
  **Undo** puts it all back.
- **Copy profile N onto profile M**: the same preview, button and Undo.
- The share code moved into a fold ("Send a friend a short code"). It is unchanged (format
  1 content, short on purpose) and the fold says what it doesn't carry.

What a profile holds in the file (format 2, `"soulhe": 2`): actuation and Rapid Trigger, Soul
key settings, every layer of the keymap, all 32 advanced key slots exactly as the keyboard
stores them (SOCD pairs, full press, tap-hold, toggle, macro keys, tap dance), the 128 macro
steps, Quick Stop, Multi-tap, Lowest point mode, neighbour guard, Echo Guard, depth floor,
live-learning lock and trim, Tournament mode for that profile (2.10), gamepad buttons and
options, tick rate. Never in a file: calibration (it belongs to one keyboard's switches) and
the polling rate (a restore keeps the keyboard's own, so it never drops off USB mid-way).

Restore order per profile: actuation, Soul keys, keymap; advanced key slots that change are
cleared first, then the macro steps, then the new advanced keys (a macro key never points at
steps that are not there yet); then game keys and the per-profile switches. Only what
differs is written.

Refused in plain words, nothing written: another key count, another key order (as before),
more profiles than the keyboard has, layers it doesn't have (unless they are empty), more
than 32 advanced keys or 128 macro steps, a file from a newer program, damaged data.

Older files (format 1, 2.08 to 2.22) still load as before; the preview says tap-hold,
toggle, macros and lighting on the keyboard stay as they are.

### Two jobs on one key (Keymap & lights > Keymap)

The note sending people to hmkconf is gone. A new card under the key picker:

- Pick one key (and the layer above), **Set up <key>**, then **Tap / hold** (tap sends, hold
  sends, hold time 100 to 1000 ms, default 200, "another key pressed while it is down counts
  as hold") or **Toggle** (a tap keeps the key down until the next tap; held longer than the
  hold time it is a normal key). **Save to the keyboard**.
- The list shows every tap-hold and toggle on the profile with **Change** and **Remove**,
  and names macros or tap dance set in another app (left as they are).
- A key in a SOCD pair or with a full press is refused with the same words as the full
  press card; W A S D get a warning that the tap would only go out on release.
- Both stay on in Tournament mode (one key per press; checked in the emulator, below).
- The SOCD and full press messages that said "set in hmkconf" now say which feature the key
  already has and where to remove it.

Bytes: libhmk SET_ADVANCED_KEYS 133, 12 per slot: `[layer, key, 3, tap, hold, term u16 LE,
hold-on-other-key]` and `[layer, key, 4, keycode, term u16 LE]` (fw/include/common.h).

### Switch picker (gap 6)

Not done: lowest priority, and it needs travel values from maker data sheets with links,
which this round did not collect.

### For the code

- `app/protocol.mjs`: DUPLICATE_PROFILE 12, tick rate 134/135, gamepad 136-139, macros
  140/141, lighting 0xE2/0xE3 (key colours), 0xE7/0xE8 (Caps), 0xEB/0xEC (layer), 0xEF/0xF0
  (idle); `encodeTapHold`, `encodeToggle`, `decodeAk`.
- `app/share.mjs`: `collect`, `collectKeyboard`, `normalise`, `toJson` / `fromJson` (format
  1 and 2), `fitProblem`, `describeChanges`, `describeKeyboard`, `applyProfile`,
  `applyKeyboard`; the card.
- `app/keyjobs.mjs` (new): the card; `slotFor`, `jobsOf`.
- `app/index.html`: the two cards' places, `paintHooks`, ctx `numProfiles` and
  `afterRestore` (lighting sliders and Tournament state after a restore).
- `app/fake.mjs`: the pretend keyboard keeps SOCD pairs as Null Binds in the advanced key
  slots, as the firmware does (so SOCD on a tap-hold key is refused, IN_OTHER_AK), checks
  advanced keys like the firmware, and answers macros, tick rate, gamepad, profile copy and
  the lighting extras.

### Checked

- `app/tests/backup_check.mjs` (new, node): 59 ok. Round trip of a profile with tap-hold,
  toggle, macro key and steps, SOCD, full press, gamepad, tick rate and the per-profile
  switches; Undo; copy; whole keyboard with lighting, options (polling rate kept) and
  Tournament switch, and its Undo; format 1 file; share code; every refusal.
- `app/tests/backup_ui.cjs` (new, pretend keyboard): tap-hold and toggle add, change,
  remove, refusals, W A S D warning, Tournament mode; whole backup file contents; profile
  file; copy with preview and Undo; restore with preview and Undo; refused files; format 1
  file.
- `app/tests/protocol_vs_firmware.mjs` against the MAD68 build in the emulator: 105 ok,
  with a new block (tap-hold / toggle bytes read back, SOCD on a tap-hold key refused, bad
  layer refused, macros, tick rate, gamepad, duplicate and reset profile).
- `fw/keyboards/mad68he-limited/tests/check_223_keyjobs_emu.py` (new, real MAD68 build):
  the app's tap-hold on Caps and toggle on E with Tournament mode on: tap / hold / toggle /
  plain-key behaviour, nothing else sent.
- Page tests still passing: features_208_ui (updated: share code in a fold, format 2),
  kb_identity_ui, game_keys_ui, auto_optimise_ui, friendly_ui, at32_ui, tools_210_ui,
  live_210_ui, settingscost_ui, shotdrill_ui, strafe_ui, ghostcheck_ui, at32_map_ui,
  at32_lights_ui, at32_wire_ui, install_ui, at32_chip_lights_ui. soul_update_ui fails the
  same way without these changes (a file path missing in this tree).
- Not run on Windows or a real keyboard.
