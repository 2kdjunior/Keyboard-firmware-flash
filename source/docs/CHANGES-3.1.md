# Soul HE 3.1.0: five things people asked keyboards for (2026-12-27)

Program only. The firmware is the one of 3.0 (Soul 2.15, Soul AT32 1.18.0), so no keyboard needs an update.

Soul has run on three real keyboards: the MadLions MAD68 HE Limited, the MadLions MAD Light 60 HE, and the Attack Shark X68 HE (case opened once). All checks for 3.1 use the pretend keyboard.

| New | Where | Files |
|---|---|---|
| Change a key on every profile | Keys, "On every profile" | `app/everyprofile.mjs` |
| Status lights: Caps Lock, Fn layers | Lights, "Status lights" | `app/statuslights.mjs` |
| Mac keyboard, Both Shifts = Caps Word | Settings | `app/statuslights.mjs` |
| Controller | Game keys, "Controller" | `app/padui.mjs` |
| A key presses by itself? | Test, Check keys | `app/deskcheck.mjs` |
| Tell us how it went | Test, Settings, after an install | `app/feedback.mjs` |

## How each one behaves

- **On every profile** is off until you turn it on. A profile where the key already does something else is left
  alone and named. One Undo puts all profiles back.
- **Status lights** save as you change them. Only their own bits of the options word change.
- **Mac keyboard** swaps Alt and Windows, nothing else. With the Windows key lock on, the Alt keys do nothing.
- **Controller** is off until you turn it on. It is one switch for the whole keyboard, which restarts once.
  Driving, Walking and Custom are saved per profile. The curve on the page is checked against the firmware's own C code
  (6,000 cases). The page is hidden on small builds, on stock keyboards, and on STM32F401 boards: that chip has too few USB
  endpoints for the controller and the firmware does not guard against it. A backup can't switch it on there either.
- **A key presses by itself?** uses the raw readings (command 5), because the rest tracking hides slow changes.
  Its limits (`LIMITS` in `deskcheck.mjs`) are guesses until measured on real desks, so it says "looks like". A finger
  resting on a key can read as a bad key. Soul AT32 takes out shifts that most keys share, so those don't show.
- **Tell us how it went** opens a GitHub issue filled in, in the person's own browser. They read it and press Submit.
  The program sends nothing itself. Folders, names and serial numbers are taken out. The program opens only this
  repository's new-issue page.

## "Worked for N people"

`app/tried.json` is empty and filled in by hand after reading a report (its format is in the file). The list
"Which keyboards work?" and the wizard show a count only where there is an entry.

## Waiting for a test

Typing settings while CS2 chat is open: built only if CS2 reports it. `tools/cs2chat/CS2-chat-test.bat` finds out.

## Fixed

- GitHub's check: the workflow kept TinyUSB's version in a variable that `fw/tests/keys/run.sh` reads as a folder.

## For later (firmware)

- STM32F401: refuse the controller option when the chip has no endpoint for it.
