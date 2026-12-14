# Soul HE 2.7.0
Soul HE 2.7.0 for Windows: one .exe, nothing to install. Firmware 2.06.

**New: Lowest point mode** (Key Print tab, one switch per profile)
- Every key fires at 0.10 mm when you press it on purpose. No per-key setting.
- The keyboard learns each key while you play. A press that only brushes a key makes that key a little stricter. A run of clean presses loosens it again. A finger resting on a key sets its top dead zone. What it learns is kept on the keyboard.
- The program shows each key's misclicks caught and how strict it is. Reset puts it back.

**New: Game keys tab**
- **Quick Stop**: let go of A and the keyboard taps D for a moment, so you stop dead (W/S too). Tap length 10 to 150 ms.
- **Multi-tap**: one press sends a key 2 to 8 times (loot).
- **Full press adds a key**: Sprint (Shift) or Crouch (Ctrl) when you push the key all the way down.
- **Key Priority (SOCD)** card.
- Counter-Strike 2 kicks players for this kind of automation on official servers.

**Key Print: Your print**
- A curve of how you press: rest, press speed, hold, release.
- A hand type.
- One-click suggestions: protect keys you brush from misclicks, lower the actuation on keys whose taps stop short, Ultra Click on steady movement keys, stricter Intent Trigger.

**Also**
- Keymap: Main / Fn layers, a key search, Clear key and Reset layer.
- Precision: Standard / High / Ultra for the sliders.
- Keys show their Rapid Trigger value under the press point.
- Settings from 2.05 are kept when you update.

sha256: `7f4fce3654d3ddbbe601aa13cf11d0a3aa352e7801edf19bd28a6d4fc15ed2ea`

Not code-signed yet: Windows SmartScreen shows "Windows protected your PC", choose **More info -> Run anyway**.

Never run on Windows or a real keyboard yet. Checked in a chip emulator:
- fast presses fire at 0.10 mm
- brushes stop firing after 3
- Quick Stop taps D for 40.0 ms
- Multi-tap sends 4 presses
- a full press adds Shift
