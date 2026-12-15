# Soul HE 2.12.0
Soul HE 2.12.0 for Windows: one .exe, nothing to install. **Soul 68 HE firmware 2.07** (install it with **Install Soul 68 HE 2.07**; your settings stay). **Not yet tried on a real keyboard.**

Built for one goal: play on the lowest actuation point on every key without misclicks, with every feature working together.

**Fixed**
- Lowest point stopped working about 36 minutes after plugging in, for about 36 minutes (the knock guard switched itself on). Fixed.
- Lowest point learning is even both ways: two brushes within 20 presses make a key one step stricter, 8 clean presses in a row loosen it, and it drifts back towards the start, so keys no longer get stuck strict. A finger resting on a key now saves.
- Full press (Sprint on W) no longer switches off Intent Trigger / Lowest point on that key, and can't leave a key stuck.
- Switching profile while holding keys no longer leaves them stuck. SOCD "deeper key" tie goes to the last key pressed. Quick Stop / Multi-tap send the right key with the WASD swap.
- Settings saving: protected against power cuts and the watchdog during the flash clean-up.
- Intent speed below 3 (sensor noise alone fired keys) and point below 4 are no longer allowed.

**Feel**: smoother, slightly faster sensor reading (about 0.5 ms less delay in the emulator), rest follows warm-up drift, each key's bottom is remembered.

**New: Tournament mode** (Game keys page, or a TOURNAMENT key on your keymap): every key sends only its own press. SOCD, Quick Stop, Multi-tap, Full press and macros pause; Rapid Trigger, Intent Trigger, Ultra Click and Lowest point stay on. Turn it off and everything comes back.

Soul V1 (other MadLions V1 boards) and Soul AT32 1.2 (MadLions V2, RongYuan) carry the same fixes. Details: `source/docs/CHANGES-2.07.md`. Guide part 5 + Discord post 15.

sha256: `bb7ea489dab7a6901fee70de0746c3a57123db1c19b8c67d46c9ed93e30dbaa4`

Not code-signed yet: Windows SmartScreen shows "Windows protected your PC", choose **More info -> Run anyway**.
