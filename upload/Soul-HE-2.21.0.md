Soul HE 2.21.0: see what your settings cost you, safer Auto optimise

## What's changed

- **Settings cost** on the Key Print page: press Start measuring and play. For W, A, S and D it shows, in milliseconds, how much each of your settings (actuation point, Rapid Trigger, Intent Trigger) adds every time you change direction, and suggests one change you can try with **Use this** (and **Undo**). If your settings are already good, it says so: the rest is your fingers. It only reads and never suggests SOCD. As far as we could find, no other keyboard program shows this; the numbers are estimates.
- **Auto optimise no longer slows your counter-strafes.** It used to set Intent Trigger's speed limit so high that slower presses missed it. In our model it now keeps your switches as fast as Soul's defaults (or faster than before) with no extra accidental presses.
- **Auto optimise no longer turns on SOCD by itself.** SOCD is banned in CS2 and on FACEIT, and Valve servers kick for it. There is now a box for it, off unless you tick it (Valorant only). The Movement keys quick setup says the same.
- Firmware 2.12 for the MAD68 HE Limited and Soul AT32 1.14.0 for MadLions, RongYuan and other AT32 boards carry the Auto optimise fix. Update with one press from the bar at the top.

Checked with the firmware in an emulator, a finger model and pretend keyboards. Not tested on a real keyboard yet.

## Files

- `Soul-HE-2.21.0.exe` sha256: `e5955f125521ef6686a89d277b7f36b1afb61f8775318ced4363b9c981ff47a3`
