# Soul HE 3.2.0: the outside check of 3.1.1, repaired (2026-12-27)

Someone else went through 3.1.1 and wrote down what could go wrong. Each point was first played again on the code. What
was real is fixed, with a check that failed before. After that the program was walked through as an owner would.

**All of it was checked with pretend keyboards, on Linux.** Nothing here has run on a real keyboard or on Windows yet.

With one keyboard plugged in, installing goes as before, with no extra question.

## Installing and going back

| | What was wrong | What it does now | Check |
|---|---|---|---|
| I1 | Keychron: a copy saved this time could go on any chip in update mode, also another model's. Install compared the first 16 KB only | What the chip says it is decides. Install compares the whole chip. A chip that says nothing waits until it is the only one. A write that was cut off can be finished, also after a restart | `keychron_ui`, `install_swap_check` |
| I2 | Two updaters: the first in the list was written. A Soul keyboard that was plugged in all along counted as "Done" | Two that could be meant: nothing is written. Only a keyboard that comes back counts. The same for Wooting, NuPhy, Witmod and the other MadLions and RongYuan boards | `two_boards_ui`, `casefree_ui`, `nuphy_ui`, `w669_ui`, `wooting_ui` |
| I3 | MadLions V1 boards: the install went on when the stock copy could not be kept anywhere | No copy kept, nothing written | `two_boards_ui` |
| I4 | MadLions settings read from one keyboard were offered to another one of the same model. A second file on the same day replaced the first | They go only to the keyboard they came from. Every file stays | `two_boards_ui` |
| I5 | Sonix: a MINI 60 HE PRO's stock file could go on a MAX. A keyboard left in the chip's loader was not found | The keyboard's own USB ID decides. In the loader, which can't say, each kept file has a button with its name | `sonix_ui` |
| I6 | Soul AT32: a second save could push out the only stock copy. A put back or a resumed update took any chip in recovery mode | The last stock copy stays. The chip is read and compared before anything is erased | `recovery_target_check` |
| I7 | Luminkey: with two in update mode the first in the list was written | Two are refused. The copy is compared with the keyboard first. SparkLink, HPMicro and Nuvoton had the same fault and refuse two now | `nations_ui`, `sparklink_ui`, `opencase_hpm_ui`, `opencase_m480_ui` |
| I8 | Closing in the first 0.3 seconds of a write asked nothing | Closing, reloading, quitting and signing out of Windows are held up from the first moment. A page that hangs can still be closed | `writing_electron_check`, `keep_check` |
| I9 | Soul Instant 68: a wipe that was still owed to one board could hit the next one | It stays with the board it was for | `recovery_target_check` |
| I10 | A learned update began its wait again at every report, so a keyboard that kept talking could hold it for good | One deadline for each answer | `learn_refuse_check` |

| | A recording that started or stopped in the middle, or held another keyboard, could be learned from | It is refused, says why, and asks to record again | `learn_refuse_check`, `learn_random_check` |
| | A learned write that broke off was forgotten when the program closed | "The last try was not finished", with one button to finish it. Two of the same kind plugged in: nothing is written | `addkb_ui`, `learn_random_check` |

`install_swap_check` plays installs with two keyboards at random: swapped, pulled out, cut off, program closed. No chip
that says it is another model was written, and every keyboard could be finished afterwards.

## Settings, profiles and games

| | What was wrong | What it does now | Check |
|---|---|---|---|
| A1 | A backup without its keymap could empty every key. A code from another keyboard with as many keys could land on the wrong keys | The file is refused before anything is written. Files and codes compare which key is which | `backup_check`, `kept_check` |
| A2 | Quick Stop came back on the wrong keys, the depth floor at another depth | The key pairs and the depth are in backups (codes: the pairs) | `backup_check` |
| A3 | A copy that failed was not tried again. Undo let go of what it had without looking | It says so and tries again. Update, reset and restore ask first. Undo reads back before it lets go, and brings macro steps back too | `kept_check`, `kept_ui`, `backups_check`, `tune_check` |
| A4 | Nothing to repair: Tournament mode is gone since 2.26 | The warning for keyboards that had it on stays | `tournoff_ui` |
| A5 | SOCD the other way round was not in the preview. A swap on every profile changed profiles with their own keys | The preview shows it. A swap leaves such a profile alone | `backup_check`, `everyprofile_check` |
| A6 | Repaired before this version | Nothing changed | |
| A7 | Changing profile during a save split it over two profiles | Saves and profile changes take turns, and so does Undo after your MadLions settings were brought across | `saveprofile_ui`, `install_ui` |
| A8 | Switch by game showed the new profile and asked for the Windows lock before the keyboard had switched | Only once it switched. It tries again a few times, then says so | `winlock_check` |
| A9 | A read that got no answer passed for "this keyboard doesn't have it", so a backup could miss its macros | No answer: no backup. A macro key without its steps is left out and told | `backup_check` |
| C2 | Check my keys could advise a point inside a key's own movement, and gave a key that was not measured another key's range | No advice for such a key, and it is not changed. A key that was not pressed all the way is only ever set deeper. Cancel stops the measuring where the firmware can; an older Soul goes on learning how deep keys go for up to 3 minutes, and it says so | `calib_check` |

`settings_storm_check` plays restore, undo, codes, every profile and Switch by game at random, with lost answers.

## Windows, releases and checks

| | What was wrong | What it does now | Check |
|---|---|---|---|
| R1 | A Soul AT32 whose version could not be read still promised that your settings stay | No promise then: it says to check your settings after the update. Still open: the MAD68 HE's Soul only tells its feature level, not its exact build | `at32version_check`, `soul_update_ui` |
| R3 | The guide and the front page promised a saved copy of your own firmware on every route | The guide has one table: what is kept, how you go back, and when you can't | read against the code |
| R4 | The driver button changed the drivers of six chips | Only the chip that is plugged in. It says what it replaces | `driver_electron_check` |
| R5 | Every missing release was made again, on whatever was pushed last. A release without its .exe passed for done | Only the newest version, on its own commit. A missing .exe is added. The newest version goes out only after the quick checks passed on that same commit. An older version typed in by hand is a repair and is not checked | `test_release.py` (the scripts, with a pretend GitHub; the real one has not run yet) |
| R6 | Two checks failed on a slow PC or on Node 24 | They wait for the pretend keyboard, not for the clock | `addkb_whole_check`, `at32_finder_check` |

## New, and nicer

- **Blind test** (Key Print, Practice): which of two profiles is better for you. `BLIND-TEST.md`.
- **What changes on each key, and why**, under Auto optimise, before anything is written. It also says why a key you
  press deep needs more movement to press again: that distance is an eighth of how deep you press, on purpose
  (`kp_suggest`), at least the resting wobble plus 0.03 mm. Not a fault (`tune_check`, `auto_optimise_ui`).
- **Key finder**: a choice of **Enter key** (US, tall, tall Japanese), **Skip this key**, a click on the picture to do one
  key again, and **Carry on** after a stop or a pulled cable (`finder_shapes_ui`).
- **Some keys are wrong** offers **Find my keys again** where the key finder found the keys, and starts from the ones it
  had. A keyboard whose Soul knows its keys by itself is told to Recalibrate (`addkb_ui`).
- **Try it** says in words what a fast press, a slow one and a second press do.
- **Every page works without a mouse**, and fits a small or scaled window (`a11y_ui`).
- **Letters on the picture follow Windows**: AZERTY, QWERTZ, JIS. A keyboard Soul HE has no picture of gets plain rows
  (`key_picture_ui`).
- **First use**: one thing at a time, with the keyboard's name on each step. With two Soul keyboards plugged in, the menu
  under the name shows the other one (`firstuse_ui`).
- **Saving**: a failure is always said, and a change you did not save is never shown as saved (`saveprofile_ui`,
  `keys30_ui`).
- **Keyboard list**: 704 models, each one with a USB ID checked against what the program offers. No install for boards
  that only look like a known one, such as RongYuan boards without Hall sensors (`near_miss_check`, `he_coverage_check`).

## Firmware: Soul 2.16 and Soul AT32 1.19.0

Every keyboard gets new files (sizes, room left and checksums: `FIRMWARE-3.0.md`). They are built from this source. Run in
emulators and PC models only. What makes keys react sooner is in `CHANGES-3.2.md`.

| | What was wrong | What it does now | Check |
|---|---|---|---|
| S1 | A key held perfectly still, not deep, in the first minute after plugging in let go by itself after 25 to 33 seconds | A key a finger pressed keeps its own rest until it is let go. One held down while you plug in stays pressed for 25 s | `soul-at32/tests/sa_shift_test.c`, `fw/tests/keys` |
| S2 | When every sensor shifted at once, keys went on and off until it settled | Every key is held as it is until the readings stand still, then the common part is taken out. Not while hands lie on the keys | `soul-at32/tests/sa_shift_run.sh` |
| C1 | Cancel in Check my keys left the keyboard learning how deep keys go for 3 minutes | It stops at once, and every key's travel is as it was (0xD6 with 2). The program sends it on Cancel and when you leave | `fw/tests/keys`, `calib_check` |
| C3 | A knock while the keyboard starts made a key deaf to light presses | It no longer does | `soul-at32/tests` |
| F1 | A save that failed said "saved" at the next try | It is saved, or it says no again | `fw/tests/keys` |
| F2 | Two keys with the same job: letting go of one let go of both | The job goes on until the last one is let go | `fw/tests/keys` |
| F4 | Profile Swap did nothing after a time with one profile | It works again | `fw/tests/keys` |
| F5 | A One Shot modifier went along to the next profile | It ends with the profile change | `fw/tests/keys` |
| F6 | A factory reset that failed could leave half old, half new settings | Never half | `fw/tests/keys` |
| F7 | A very short tap could be missed in the BIOS or boot menu | It is in the list the BIOS reads too | `fw/tests/keys` |
| R2 | Some firmware checks were passed over without saying so | Those guards run again, and new ones count every edge in a shift | `test_all.py` |

F3 was repaired before this version. Also new: an answer starts empty (no bytes of the answer before), and a profile change by the
program can leave the number light off (0xB0 with 1), which the Blind test needs.
