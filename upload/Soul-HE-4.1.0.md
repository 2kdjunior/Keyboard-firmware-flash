# Soul HE 4.1.0: Rapid Trigger + on stiff keys

**Read this first:** the new firmware was measured with made-up fingers on a PC and with the real firmware files in an emulator. Soul has run on three real keyboards: MadLions MAD68 HE Limited, MadLions MAD Light 60 HE and Attack Shark X68 HE (case opened once). The new work in this version has not run on a real keyboard yet. If you need your keyboard tonight, wait.

## Rapid Trigger + on a key whose floor gives little

In 4.0 some keys said "This key's floor gives too little for the pressure part. The off-the-floor part still works." On such a key the reading hardly moves when you push harder, so the pressure part had nothing to read.

- **Those keys have the pressure part now.** It reads the last moment before the key rises: the reading must fall clearly under where your hold kept it.
- **Each key measures how far its own reading sways** while you hold it, and a let-go must be several times that. A calm key answers to a smaller drop than a restless one.
- **The gain is smaller than on a soft floor.** With made-up fingers on a PC the pressure part adds about 0.6 to 2.3 ms to what the off-the-floor part gives by itself, and less on a key whose reading drifts. With the firmware files in the emulators it adds 1.1 to 4.5 ms. A floor that gives enough still gains 4 to 8 ms, as in 4.0.
- **Nothing to switch on.** It is the same switch per key. The line under the switch says what the key found: "on, about N ms sooner", or that it has found nothing to gain on that key so far.
- **The Pressure check has new words for a stiff floor.** It is yellow now, not red: "The pressure part can still read the last moment before the key rises, but the gain will be small."
- **It is still never later than Rapid Trigger alone.**

## What it cannot do

- A reading that does not move with your push at all cannot be read for pressure, by any firmware. All that is left to gain there is that the key's rise is seen a little sooner.
- Very quick let-gos on a rigid floor gain the least: about 1 ms in the finger model.
- Something else that shakes a key's reading (a neighbouring key pressed hard, a finger rolling on the cap) can let such a key go for a moment: 6 to 17 ms in the emulators. The key puts itself down again, counts it as "taken back", gets stricter and learns that sway, so it stops after the first one or two.
- If a key's reading jumps a long way by itself, far more than its usual noise, the key reads as leaving the floor and is up until the reading comes back. That is the off-the-floor part. 4.0 does the same; it was not written down for 4.0.
- On a very soft key, about one slow let-go in several thousand can read as up, down for a few milliseconds, and up again. 4.0 did not do that; it let go later there.

## What's fixed

- "Forget what this key learned" pressed while Rapid Trigger + was checking a let-go left that key up until you let it go. It is down again at once now.
- For 10 ms after a let-go that was taken back, a key that really rose was let go by Rapid Trigger alone. The off-the-floor part is there in that time too now.

## New keyboard (beta)

- **MCHOSE Ace 68 Turbo 8K** (USB 3837:3028), with the case shut. Soul HE saves the whole chip first, installs through MCHOSE's own update mode, and puts the stock firmware back the same way. The key map is ready-made: five key presses confirm it. **It has never run on a real one.** The 16K version has another chip and is still refused.

## Try this

1. Press **Update** when Soul HE offers it. Your settings stay. Each key learns again for Rapid Trigger +, in about 13 to 35 let-gos.
2. On a key that showed "floor gives too little": leave **Rapid Trigger +** on, play for a few minutes, and read the line under the switch.
3. **Test**, **Check keys**, **Pressure check** shows which keys are stiff (yellow).
4. If a held key ever lets go by itself, the line shows it as "taken back". **Off the floor only, on every key** switches the pressure part off for the whole keyboard. Tell us with **Tell us how it went**.
