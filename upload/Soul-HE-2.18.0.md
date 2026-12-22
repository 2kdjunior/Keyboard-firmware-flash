Soul HE 2.18.0: lights on the MAD Light 60 HE

## What's changed

- **The MAD Light 60 HE's lights work through Soul.** This keyboard's lights are run by their own chip, which Soul couldn't talk to before. Soul AT32 1.12.0 can, and the program already knows where all 65 lights are, so there is nothing to find. Pick effects and colours on the Lighting page.
- **You need to install Soul AT32 again for this.** On the Home page press **Restart in MadLions' update mode**, then **Install Soul AT32** on the card that comes up. When the keyboard is back, press **Turn on the lights**. The keys you set up stay set up.
- If the lights stay dark or a key shows the wrong light, press **Save a lights report** and send the file in.
- **Turn the lights off for good** on the Home page switches them off again.
- Soul AT32 1.12.0 for MadLions boards also has Echo Guard: dragging a neighbouring key down a little no longer fires a key next to it.

The light chip's pins, the lights' places and its start-up values were read from MadLions' own stock firmware. Full brightness is kept below the stock firmware's, because the lights share their power with the key sensors.

Checked with a pretend light chip and with the real firmware in an emulator. Not tested on a real keyboard yet.

## Files

- `Soul-HE-2.18.0.exe` sha256: `98194ae9a8c76b993413c5c81b4b62f1d61535521464492de17b542c19f026d6`
