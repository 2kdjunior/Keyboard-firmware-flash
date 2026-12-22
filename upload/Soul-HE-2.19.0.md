Soul HE 2.19.0: faster, cleaner key readings on AT32 keyboards, ghost check, counter-strafe and stop-and-shoot practice

## What's changed

- **Keys on AT32 keyboards react sooner** (MAD Light 60 HE, Attack Shark / RongYuan and other Artery boards, Soul AT32 1.13.0). Soul smoothed every reading so much that a slow press reached your actuation point up to 11 scans late, and Intent Trigger fired later than it should. It now catches up within about 1 scan.
- **Clean Read** (Soul AT32 1.13.0): each sensor is read for longer, and Soul waits a little before reading the next group of keys, so a key you hold down can't leak into the key read after it.
- **Ghost check** on the Test keys page: hold a few keys when it asks, and it tells you if any other key moves with them and how low each key can safely go. It only reads. Run it before and after installing Soul AT32 1.13.0.
- **Counter-strafe practice** on the Key Print page: every A/D and W/S switch is timed by the keyboard and shown as a gap or an overlap in milliseconds, with a target. It only reads, so it is allowed in every game.
- **Stop-and-Shoot practice** on the Key Print page: strafe with A/D, stop, click the pad, and see if you shot too early, on time, over-tapped, or waited too long (CS2 speed model; Valorant shows times only). It only reads.
- Fixes: an Intent Trigger key with Rapid Trigger off could stay pressed after a very slow let-go; Key Print counted Rapid Trigger re-presses as early fires; the settings clean-up could pause the keyboard after only 3 seconds without typing (now 30); keyboards coming from 2.08/2.09 had their learned speeds loosened by the settings update; the PC's misclick button changed keys while learning was locked or Tournament mode was on.
- Includes 2.18.1's install fix and 2.11's Proof Recorder.

**To get it:** on the Home page press **Restart in MadLions' update mode** (or your maker's), then **Install Soul AT32**. MAD68 HE Limited: install Soul 68 HE 2.11.

Checked with the firmware in an emulator and with pretend keyboards. Not tested on a real keyboard yet.

## Files

- `Soul-HE-2.19.0.exe` sha256: `48a5d25d1c47178645886b24c910f8801692590a2ca18700dc8a17e64c3dcc59`
