# Soul HE 2.13.0
Soul HE 2.13.0 for Windows: one .exe, nothing to install. **Soul 68 HE firmware 2.08** (install it with **Install Soul 68 HE 2.08**; your settings stay). **Not yet tried on a real keyboard.**

Made by a research swarm (latency, misclicks, a code review of 2.07, sensors, other apps, game rules, other libhmk forks) and four builders. Same goal: the lowest actuation point on every key, without misclicks.

**Fewer misclicks**
- **Neighbour guard** (on by default): a key can't fire early while the key next to it is moving much faster and deeper, like a finger rolling off a neighbour. W A S D and SOCD pairs are never held back.
- **Lowest point learning reworked:** strict keys wait a little longer to be sure (0.5 to 1.5 ms) instead of just needing more speed. In the simulator, brushes that fired fell from 45% to 16%, with no real presses dropped. A fast press waits about 1 ms longer than in 2.07.
- Keys your fingers rest on (W A S D, Shift, Ctrl, Space) start normal; keys you reach for start stricter.
- **Misclick key:** put MISCLICK on your keymap, press it after a misclick, and that key gets stricter at once.
- One odd sensor reading can no longer fire a key.

**Faster:** each column of keys is read and handled straight away (W about 0.5 ms sooner in the emulator), key reports never wait, Full press (Sprint) fires without a delay.

**Fixed:** a key held while plugging in going dead, a stuck key when Intent Trigger was turned off mid-press, a 1-2 s freeze when you held still for 2 s, settings reset by a power cut during the update, Tap-Hold picking the wrong layer, and more (see `source/docs/CHANGES-2.08.md`).

**Soul HE: new look and new tools**
- New design: cleaner pages, real switches, an "at a glance" summary on Home, a simpler first screen.
- **Travel graph** in Test keys, with "Make this key stricter".
- **Check my keys:** hands off, then press every key; it measures each key's noise and suggests a safe lowest point.
- **Game setups:** CS2, Valorant, Fortnite, Apex, Overwatch 2, Typing. Quick Stop always off.
- **Tournament mode** can keep SOCD on (Valorant allows it, CS2 doesn't). The Tournament key lights up while it's on.
- **Switch by game** (off until you turn it on): picks a profile and Tournament mode by the game in front. It reads only the program's name.
- **Share a profile** as a file or a share code.

sha256: `899d8c6c351c9901737dff19523f92fc4bc29c218810ac1ae73106db2396e27e`

Not code-signed yet: Windows SmartScreen shows "Windows protected your PC", choose **More info -> Run anyway**.
