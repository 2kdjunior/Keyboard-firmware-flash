# Firmware 2.08 (Soul HE 2.13.0)

Made by a research swarm (8 reports, in the project files under
`madlions-68he/research/swarm-2026-12-16/`) and four builders. Same goal as 2.07: play
on the lowest actuation point on every key without misclicks. Soul has run on three real
keyboards: the MadLions MAD68 HE Limited, the MadLions MAD Light 60 HE, and the Attack Shark
X68 HE (case opened once). See `NOT-TESTED.md`.

## Fewer misclicks

- **Neighbour guard** (new, on by default, per profile): a key can't fire early while a
  key next to it is moving much faster and deeper (a finger rolling off a neighbour).
  The key still fires at its firm point. W A S D, Key Print pairs and SOCD pairs are
  never held back. Command B2; the MAD68 uses a table made from its layout, other Soul
  V1 / AT32 boards build it at start from their key positions.
- **Lowest point learning, reworked:** a press now has to stay fast for a set time
  (0.5 ms) instead of "two readings", and strict keys confirm for 1 or 1.5 ms, which
  stops far more brushes for the same delay than a higher speed limit. Keys your fingers
  rest on (W A S D, Shift, Ctrl, Space) start on the normal step; keys you reach for
  start two steps stricter. Quick taps held 40 ms or more always count as meant.
  Simulator, 10 % brushes: brushes that fired 45 % -> 16 %; quick taps dropped 75 -> 41 of
  1009; no real presses dropped. Cost: about 1 ms more on a fast press (1.6 -> 2.6 ms in
  the simulator), and once a key has learned brushes a slow real press fires deeper.
- **Misclick key** (new keycode 0xF9, command B1): press it right after a misclick and
  the key that just fired early gets one step stricter at once.
- **Spike filter:** a single wild sensor reading can no longer fire an Ultra Click or
  Lowest point key.

## Faster

- Each sensor column is handled the moment it is read instead of after the whole board:
  W at a plain point 1.44 -> 0.92 ms after the threshold in the emulator.
- Key reports never wait: a press and a release inside one USB frame both reach the PC,
  and scanning never stops to wait for USB.
- Full press (Sprint on W) fires on the same pass as a plain key (was about 30 passes).

## Fixed (from the 2.07 code review and other forks)

- A key held still while plugging in went almost dead until the next plug-in.
- A press made by Intent Trigger could stay stuck when Intent Trigger was turned off
  under it.
- The settings clean-up could freeze the keyboard for 1-2 s while you held still for
  2 s mid-game: now only after 30 s with no key moving.
- A power cut during the settings update could reset every Soul setting.
- A Full press that switched profile could leave a key stuck.
- One odd deep press no longer moves a key's bottom for good.
- Tap-Hold picked the wrong layer on a fast roll; Rapid Trigger fired one unit late;
  a desk knock could wake a sleeping PC; unknown advanced keys are skipped.

## New

- **Tournament mode per game:** keep SOCD on while it is on (Valorant allows SOCD; CS2
  does not). The Tournament key lights orange (magenta with SOCD kept).
- **Set profile from the PC** (command B0), for the program's game watcher.
- **Per-key noise** (command D6) for the program's "Check my keys".

## Soul HE 2.13.0

- New look: one accent colour, real switches, bundled Geist fonts, an "at a glance"
  strip on Home, a first-run screen with one Connect button, regrouped pages.
- Travel graph in Test keys, with "Make this key stricter".
- Check my keys: hands off, then press every key; noise per key and a safe lowest point.
- Game setups: CS2, Valorant, Fortnite, Apex, Overwatch 2, Typing (Quick Stop always off).
- Switch by game (Windows program only, off until you turn it on): picks a profile and
  Tournament mode by the game in front. It reads only the program's name.
- Share or back up a profile as a file or a share code.

## Checks

core 20,307; emulator: check_soul, 206, mad68, 207 keys / matrix / store / tournament,
208 keys / matrix / misclick; Soul AT32 199 + 42 + 45; auto-build; protocol 54 against
the real firmware; 10 app page tests; game watcher check.

## Not done

Switch-type picker (needs measured curves for the MAD68's switches), multi-ADC scanning,
A/B settings copies, a lights-quiet mode while playing.
