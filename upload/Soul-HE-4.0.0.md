# Soul HE 4.0.0: every setting adjusts itself while you play

**Read this first:** the new firmware was measured with made-up players on a PC and with the real firmware files in an emulator. Soul has run on three real keyboards: MadLions MAD68 HE Limited, MadLions MAD Light 60 HE and Attack Shark X68 HE (case opened once). The new work in this version has not run on a real keyboard yet, and not on Windows. If you need your keyboard tonight, wait.

## Keys that tune themselves

- **Let every key adjust itself.** One new switch per profile, on **Key Print**, **Lowest point mode**. It is off until you turn it on. With it on, every key keeps tuning the numbers of the features you switched on for it, while you play. It never switches a feature on or off for you.
  - A key with Intent Trigger or Ultra Click learns how fast a press must be and where a slow press fires.
  - A key with Rapid Trigger learns how far it must rise before it lets go.
  - Any other key learns where it fires. It starts at 0.6 mm and never fires deeper than the point you set.
- **Lowest point mode learns three things per key now, not one.** Each one goes a step lower after 32 clean presses and steps back the moment it costs you a misclick. A slow press can now fire at 0.2 mm (was 0.4).
- **It remembers what went wrong.** The fastest brush, the deepest resting finger and the biggest bounce of each key are kept on the keyboard, so the same misclick is not learned twice.
- **See why.** The table of keys says for each key why it is not lower yet.

With made-up players the new learner fires a press after 4.7 ms on average (was 5.5), lets go after 0.9 ms (was 1.5), and loses or doubles far fewer presses.

## Rapid Trigger +

A held key lets go when your finger starts to ease off it, before the key has risen. It is a switch per key on **Actuation**, under Rapid Trigger, for up to 8 keys of a profile. It is never later than Rapid Trigger alone. Each key learns by itself in about 13 let-gos.

It only gains time where the floor under the key gives a little. The new **Pressure check** (**Test**, **Check keys**) tells you in about two minutes whether your keyboard's does.

## Always reading got better

- **Each key learns how surely you press it** and stops waiting before a press near the top. A first press with the normal settings counts sooner: MAD68 HE 0.95 to 0.35 ms, MAD Light 60 HE 0.75 to 0.48 ms, Attack Shark X68 HE 1.69 to 1.51 ms.
- **Held keys leave the readings to the key that moves.** With two other keys held, a key on the X68 HE lets go after 0.2 ms (was 1.0).

## Two files on three kinds of keyboard

On the MAD Light 60 HE and the other MadLions V2 boards, RongYuan keyboards without opening the case, and the W669, Soul now comes as a setup file and an everyday file. Soul HE does this by itself: a new keyboard gets the setup file, finds its keys, and then gets the everyday file. An update takes one press as before and keeps your keys.

## What's fixed

- A locked profile now changes nothing at all.
- The misclick key on the keyboard also reaches keys without an early press.

## What you give up

- With "Let every key adjust itself" on, a key you set deeper than 0.6 mm fires at 0.6 mm from the start. Leave the switch off in a profile where you want your own points kept.
- Keyboards with an N32G43x chip that run the full Soul lose the gamepad. There was no room for both.
- Rapid Trigger + is not on two files with no room left: the full Soul for the N32G43x chip and the small Soul for the AT32F405. The switch is not shown there.

## Try this

1. Press **Update** when Soul HE offers it. Your settings stay.
2. **Key Print**, **Lowest point mode**: turn on **Let every key adjust itself**, play for an evening, and open **Show what each key learned**.
3. **Test**, **Check keys**, **Pressure check**. If it says your floor gives enough, turn on **Rapid Trigger +** for the keys you strafe with.
4. If a key ever misclicks more than before, or lets go by itself, turn the switch off for that profile and tell us with **Tell us how it went**.
