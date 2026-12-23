Soul HE 2.27.0: 273,000 key readings a second on the MAD Light 60 HE

## What's changed

**Firmware** (Soul AT32 1.16.0 for the MAD Light 60 HE and other AT32 boards, 2.14 for the MAD68 HE Limited; one press from the bar at the top)

- **MAD Light 60 HE reads its keys far more often:** about 273,000 key readings a second, up from about 146,000. Every key is read 4,486 times a second.
- **Presses and let-gos reach the PC sooner:** about 1 to 4 ms sooner for a press, depending on how fast your finger moves, and about 2.5 ms sooner for a let-go.
- **The keyboard knows better where a moving key is.** During a normal press its idea of the position was about 0.2 mm behind; now about 0.02 mm. (MAD Light 60 HE and X68 HE.)
- **Fixed: the sensor chip very likely ran about four times over its speed limit** on AT32 boards, which makes readings less exact.
- If the new way of reading keys can't start on your keyboard, it goes back to the old way by itself and the keys keep working.
- MAD68 HE Limited: Tournament mode is gone from the firmware too. Its speed is as before.

These numbers come from an emulator, not from a real keyboard yet. Rapid Trigger at 0.1 mm isn't more sensitive than before: the sensor's own noise is the limit there. It reacts sooner.

**Program**

- **Keyboard speed** on the Settings page (it was "USB link"): key readings a second, how often the PC asks, and how long a key change takes to reach the PC, counted by the keyboard itself.

**First thing to check:** update the firmware, then open Settings > Keyboard speed. The MAD Light 60 HE should show about 270,000. If it shows 210,000 or less, the keyboard went back to the old way of reading; please report that.

The packed program was started on Linux and tried with a pretend keyboard. Not tested on Windows or on a real keyboard yet.

## Files

- `Soul-HE-2.27.0.exe` sha256: `51c976275822fcb45be031b4a56e603926f6ad09bbd6349af7e538797664872e`
