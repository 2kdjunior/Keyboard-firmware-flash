# Discord posts for the Soul HE guide

Post them in this order. Each post: paste the text, then attach the pictures listed (from the `images` folder). Replace https://github.com/2kdjunior/Keyboard-firmware-flash/releases/latest in post 1 with your download link.

Updated for Soul HE 2.22.0 / firmware 2.12: page names, steps and pictures match the new simpler layout.

---

## Post 1 (1728 characters)

Attach: none

```
# Soul HE: the full guide
Soul HE is a Windows program for **MadLions, ATK and Artery-chip Hall effect keyboards**. It installs the **Soul firmware** on your keyboard and lets you set it up:
- Rapid Trigger
- Intent Trigger and Ultra Click
- Lowest point mode and Key Print
- SOCD, game keys and game setups

Your keyboard's own firmware is saved first, and one button puts it back, so nothing is permanent.

**Which keyboards work**
- **MADLIONS MAD68 HE Limited**: ready, installs in one click.
- **Other MadLions V1 boards** (MAD68 HE / RGB / Ultra, MAD60 HE family): Soul is built for your exact keyboard from its own stock firmware (see the auto-build post).
- **ATK68 V2 Pro** (ATK / VXE): built from its own stock firmware too (see the ATK and other brands post).
- **MadLions V2 boards, Attack Shark, MonsGeek, Akko and other Artery-chip boards**: new and not yet tried on a real keyboard (see posts 13 and 14).
- **Keychron, AULA, DrunkDeer, NuPhy, ...**: not yet. The program recognises them and says what each one needs.

**Before you start**
- Plug the keyboard in **with its cable**, not wireless.
- Keep a mouse or second keyboard handy: the keyboard stops typing for a few seconds while installing.
- **Never unplug it while the progress bar is moving.**

**1. Download and open**
1. Download **Soul-HE-2.22.0.exe**: https://github.com/2kdjunior/Keyboard-firmware-flash/releases/latest
2. Double-click it. Nothing gets installed: the program is the one file.
3. If Windows says **"Windows protected your PC"**, click **More info**, then **Run anyway**. The program isn't code-signed yet.
4. The first screen says **Watching for your keyboard**. Just plug it in.

Everything it saves goes in **Documents\Soul HE**.
```

---

## Post 2 (607 characters)

Attach: images/01-keyboard-found.png, images/02-stock-saved-install.png, images/03-installing.png

```
**2. Install Soul (MAD68 HE Limited)**
**Step 1.** Plug the keyboard in. The program finds it by itself and shows:
- whether Soul can go on it
- the settings the keyboard has right now

**Step 2.** Press **Save the stock firmware first**. Your keyboard's own firmware is saved in `Documents\Soul HE\stock-backup`. This file is your way back, so always do this first.

**Step 3.** Press **Install Soul 68 HE 2.12**. The keyboard switches to update mode and the bar fills up in under a minute. **Don't unplug it.**
Already on an older Soul? Just press **Update now** on the bar at the top. Your settings stay.
```

---

## Post 3 (690 characters)

Attach: images/04-bring-settings-across.png, images/05-settings-brought-across.png

```
**Step 4. Bring your settings across**
When the install is done, the program offers to copy over what you had in the MadLions software:
- actuation
- Rapid Trigger
- dead zones
- SOCD
- remapped keys

Press **Bring them across to profile 1** (or **Undo** if you change your mind).

**Step 5 (optional): Check my keys.** Takes 20 seconds and finds the lowest point each key can safely fire at (see post 16). **Later** skips it.

The menu on the left now opens every page: Home, Performance, Games, Key Print, Keymap & lights, Test, Settings. Where a page has parts, they are tabs under its title. The box at the bottom left shows your keyboard, its firmware and which profile you're editing.
```

---

## Post 4 (1073 characters)

Attach: images/06-quick-setups.png, images/07-on-the-keyboard-now.png, images/35-game-setups.png

```
**3. The fast way: Pick a setup** (on Home)
Press **Use it**: one click sets every key in the profile, and **Undo** puts it back.
- **Competitive**: Rapid Trigger and Intent Trigger on every key. Fast presses fire shallow, resting fingers don't. (Soul starts with this on.)
- **Movement keys**: Ultra Click and Rapid Trigger on W A S D. A + D and W + S set to "last key pressed wins" (SOCD). Valorant only: CS2 and FACEIT ban SOCD.
- **Lowest point**: every key fires at 0.10 mm when you press it on purpose, and learns your misclicks while you play.
- **Typing**: 1.50 mm on every key, with Rapid Trigger and Intent Trigger off.

**Or set it up for a game**: press CS2, Valorant, Fortnite, Apex, Overwatch 2 or Typing, then **Use it**. It sets how keys fire, Rapid Trigger and Tournament mode. Quick Stop stays off. Valorant: tick **Keep SOCD on** if you want it. **Undo** puts it all back. Rules change; check your event's rulebook.

**Everything that is on** (in the top card) is read back from the keyboard after every save, so if it says something is on, it really is.
```

---

## Post 5 (1088 characters)

Attach: images/08-performance-pick-keys.png, images/09-performance-settings.png, images/10-pick-by-pressing.png

```
**4. Fine-tune keys (Performance)**
**1. Pick keys** on the picture:
- Click a key to pick it, or shift-click to pick a run of keys.
- Use the **W A S D / All keys / None** buttons.
- Turn on **Pick by pressing** and press keys on your real keyboard.

Each key shows where it fires (top number) and its Rapid Trigger distance (blue number).

**2. Press** (pick one way a press fires):
- **Actuation point**: one depth for every press.
- **Intent Trigger**: a fast, deliberate press fires shallow, while a resting or slowly sinking finger has to reach the actuation point. No more misclicks.
- **Ultra Click**: Intent Trigger with the shallow point locked at 0.10 mm.

**3. Letting go: Rapid Trigger** decides when the key lets go and presses again. It works with all three.

**4. Save:** press **Save to the keyboard** or **Ctrl+S**. The bar at the bottom lights up when something isn't saved, and **Discard changes** throws edits away.

Tip: **More** at the bottom has the dead zones and **Slider steps** (Standard / High / Ultra) for finer sliders. Hover a key to see everything it has.
```

---

## Post 6 (1076 characters)

Attach: images/11-lowest-point-mode.png, images/36-neighbour-guard-misclick.png

```
**5. Let the keyboard learn you: Lowest point mode** (Key Print > Lowest point mode)
Play on the lowest actuation point without setting keys one by one. Turn on the **Lowest point mode** switch.
- Every key fires at **0.10 mm** when you press it on purpose.
- Keys your fingers rest on (W A S D, Shift, Ctrl, Space) start normal. Keys you reach for start stricter.
- Two brushes within 20 presses make a key a little stricter. 8 clean presses loosen it again.
- A finger resting on a key sets its top dead zone.

Nothing to record or apply: it learns while you play. **Forget what it learned** starts over.

On the same page, under **Misclick protection**:
**Neighbour guard** (on out of the box): while a key goes down hard, the keys next to it can't fire early. A finger rolling off E no longer fires R. W A S D and SOCD pairs are never held back.
**Echo Guard** (on out of the box): a finger dragged along by its neighbour can't press a key.
**Misclick key**: press **Put it on Fn + Backspace**. After a misclick, press it and the key that just fired gets stricter at once.
```

---

## Post 7 (896 characters)

Attach: images/12-your-print.png, images/13-auto-optimise.png

```
**Recordings, Your print and Auto optimise** (Key Print > Record and tune)
1. Press **Start a new recording**. Your settings stay exactly as they are while it records.
2. Play normally for 5 to 10 minutes.
3. Press **Stop**.

**Your print** then shows:
- your hand type
- a curve of how you press
- suggestions, each with an **Apply** button (for example "Protect Q, E from misclicks")

**Auto optimise** tunes your movement keys in one press. It sets actuation, Rapid Trigger, Intent Trigger, dead zones and Ultra Click from how you actually play. **Undo auto optimise** puts everything back. SOCD is left alone unless you tick it under **Options** (Valorant only).

**Practice** (next tab): counter-strafe and stop-and-shoot drills, and how many ms your settings cost.

Key Print keeps no record of what you type, only numbers about how keys move, and they're gone when you unplug the keyboard.
```

---

## Post 8 (1231 characters)

Attach: images/14-game-keys.png, images/15-socd.png, images/16-test-keys.png, images/38-travel-graph.png

```
**Extra keys, SOCD and Test**
**Games > Extra keys** (each is off until you turn it on):
- **Quick Stop**: let go of A and the keyboard taps D for a moment, so you stop dead instead of sliding.
- **Multi-tap**: one press sends a key several times, for loot or a use key.
- **Full press adds a key**: push W all the way down and Shift joins in to sprint (or Ctrl to crouch).
:warning: **Check your game's rules first.** Counter-Strike 2 kicks players for Quick Stop and SOCD-style tricks on official servers (Valve, August 2024). Rules change; check your event's rulebook.

**Games > SOCD:**
1. Click two keys (for example A and D).
2. Choose who wins when both are down: last key pressed, deeper key, one key always, or neither.
3. Press **Save this pair**.

**Test > Watch keys:** live view starts by itself. Keys fill grey while travelling, blue when pressed, purple when Intent Trigger fired. If a key never fills, press **Recalibrate the keys** under **Check keys**, with your hands off the keyboard.
**Travel graph** (under it): pick up to 4 keys and see brushes, near misses and light presses that fired. **Make this key stricter** fixes a key that fires too easily.
**Test > What fired** says why each press fired or didn't.
```

---

## Post 9 (686 characters)

Attach: images/19-other-madlions-build.png, images/20-build-checks.png, images/21-key-test.png

```
**6. Other MadLions keyboards (auto-build)**
For a MAD68 HE / RGB / Ultra or a MAD60 HE board:
1. Plug it in.
2. Press **Save its stock firmware**.
3. Press **Build Soul for this keyboard**.

The program reads your keyboard's wiring, lights and layout out of its own stock firmware and checks every table against the others. If anything doesn't add up, it says what and **installs nothing**. When everything agrees, press **Install Soul on it**.

After the install, **press every key once**. Each one turns green on the picture.
- If every key lit up where you pressed it, press **All keys work**.
- If a key stays grey or the wrong key lights up, press **Put the stock firmware back**.
```

---

## Post 10 (504 characters)

Attach: images/18-put-stock-back.png, images/17-keyboard-page.png

```
**7. Going back to the stock MadLions firmware**
**Easy way:** on **Home**, press **Put the stock MadLions firmware back** and pick your backup from `Documents\Soul HE\stock-backup`.

**By hand:**
1. Press **Open the MadLions updater** on the **Settings** page, or **hold Esc while you plug the keyboard in**.
2. Load your stock backup file in the MadLions web updater (hub.f.gg).

The keyboard also goes to the updater by itself if the Soul firmware ever crashes, hangs or fails to start twice in a row.
```

---

## Post 11 (897 characters)

Attach: none

```
**Questions**
**Does it do 8000 Hz?** On the MAD68 HE Limited, yes: **Settings** > **Polling rate** > 8,000 Hz > **Use this rate**. If your PC can't keep up, it goes back to 1000 Hz by itself.

**I changed profile and my settings are gone.** Each profile has its own settings. The profile box at the bottom left picks which one you're editing. Switch the active profile on the keyboard with your profile key (or let **Switch by game** do it).

**A key feels wrong.** Open **Test** > **Check keys**, press **Recalibrate the keys** with your hands off the keyboard, then run **Check my keys** and look at it under **Watch keys**.

**A page says "needs Soul firmware ...".** Install the newest one from Home. Your settings stay.

**Something went wrong during the install.** Unplug the keyboard, hold **Esc** and plug it back in. That opens the MadLions updater, where you can load your stock backup.
```

---

## Post 12 (1293 characters)

Attach: images/22-other-brands.png

```
**12. ATK and other brands**
**ATK68 V2 Pro:** it uses the same controller as the MadLions boards.
1. Plug it in and press **Get its stock firmware file (ATK hub)**. The ATK hub opens inside Soul HE: start its firmware update screen and Soul HE keeps a copy of the file.
2. Press **Build Soul for this keyboard** and pick that file. Soul HE reads the keyboard's update-mode ID from the file and installs nothing unless every check passes.
3. Press every key once on the key test.

**Other brands:** plug the keyboard in (no card? **Other keyboards and other ways in** > **Other ways in** > **Check again**). Each known keyboard gets a card saying what it is, its chip, and what Soul would need. Nothing is sent until you press a button on its card.
- **Most Attack Shark HE, MonsGeek, Akko, Ajazz, Epomaker** (RongYuan boards): 34 models with no case opening (post 14), the rest through the chip's recovery mode (post 13).
- **Keychron / Lemokey HE**: possible later, the safest next brand.
- **AULA HERO HE, DrunkDeer, NuPhy Air75 HE**: need a closer look.
- **AULA MINI 60 HE / F75 HE, AULA WIN HE PRO / MAX, ATK EDGE / RS6 / RS7 V2, Wooting**: not possible.

Want yours added? Press **Save keyboard info** on its card and send the file, with its stock firmware file and a photo of the chip.
```

---

## Post 13 (1227 characters)

Attach: images/23-recovery-mode.png, images/26-key-finder-keys.png, images/28-soul-at32-on.png

```
**13. Attack Shark, MonsGeek and other Artery-chip keyboards (new, not yet tried on a real keyboard)**
Most Attack Shark HE, MonsGeek FUN60 / M1-M3 V5 HE, Akko, Ajazz, Epomaker, Gamakay, VKMS and MadLions V2 boards use an Artery AT32F405 chip with a recovery mode built in, so you can always go back. Soul AT32 works by cable only, lights off; both come back with your saved copy.
1. Unplug, open the case, find the **BOOT** (or B0) pad and a **3V3** pad near the chip. Hold them together with tweezers while plugging in. No BOOT pad? Stop and send a photo of the board.
2. The **Keyboard in recovery mode** card shows up (if not: **Other keyboards and other ways in** > **Other ways in** > **Check again**). On Windows, first time only: **Install the recovery driver**, then replug with the pads held.
3. **1. Save the whole chip** (read twice, kept in Documents\Soul HE\stock-backup). A locked chip stops here and nothing changes.
4. **2. Install Soul AT32**. The key finder opens.
5. Pick your shape, press **Start**, hands off for a minute, then press each key it asks for all the way down. **Finish and save**.
Going back: Home > **Restart in recovery mode (to put the stock firmware back)** > **Put the saved copy back**.
```

---

## Post 14 (1162 characters)

Attach: images/29-no-case-madlions.png, images/32-no-case-rongyuan.png, images/31-no-case-soul-on.png

```
**14. Artery-chip keyboards with NO case opening (new, not yet tried on a real keyboard)**
MadLions V2 boards (MAD68 HE V2, MAD60 HE V2) and 34 RongYuan-made models (MonsGeek FUN60, Attack Shark X65HE / X68 MAX, VKMS MAG75, Hator, ...) can now get Soul AT32 through the maker's own updater. The case stays shut. It's only offered when the stock firmware can be downloaded first, because that's your way back.
**MadLions V2**
1. Plug in with the cable, open Soul HE.
2. **1. Save the stock firmware** (downloaded from MadLions, kept in Documents\Soul HE\stock-backup).
3. **Install Soul AT32 (no case opening)**. The stock settings are cleared, like any MadLions update.
4. The key finder opens: pick your shape, hands off for a minute, press each key.
**RongYuan-made (MonsGeek, Attack Shark, ...)**
1. Press **Check which model it is**.
2. Model on the list? **1. Get the stock firmware (RongYuan's server)**, then **Install Soul AT32 (no case opening)**. Not on the list? The card sends you to post 13 (recovery mode).
Going back: Home > **Put the stock ... firmware back**.
If Soul ever fails to start, the keyboard goes back to the maker's updater by itself.
```

---

## Post 15 (1086 characters)

Attach: images/34-tournament-mode.png

```
**15. Firmware 2.07: fixes + Tournament mode (Soul HE 2.12.0, not yet tried on a real keyboard)**
Install the newest firmware the same way as post 2 (now **Install Soul 68 HE 2.12**). Your settings stay.
**Fixed**
- Lowest point stopped working about 36 minutes after plugging in (the knock guard switched itself on). Fixed.
- Lowest point learning: two brushes within 20 presses make a key stricter, 8 clean presses loosen it, so keys no longer get stuck strict.
- Keys could stick when switching profile while holding them, or with Full press on W. Fixed.
- Smoother, slightly faster sensor reading; each key's bottom is now remembered.
**New: Tournament mode** (Games page, or a TOURNAMENT key on your keymap)
Every key sends only its own press: SOCD, Quick Stop, Multi-tap, Full press and macros pause. Rapid Trigger, Intent Trigger, Ultra Click and Lowest point stay on. Turn it off and everything comes back.
Since 2.08: **Keep SOCD on**, for Valorant only.
Check your game's rules: CS2 kicks for SOCD and Quick Stop on official servers. Rules change; check your event's rulebook.
```

---

## Post 16 (1367 characters)

Attach: images/38-travel-graph.png, images/41-check-my-keys-result.png, images/37-switch-by-game.png, images/42-share-code.png, images/35-game-setups.png, images/36-neighbour-guard-misclick.png

```
**16. Soul HE 2.13.0 + firmware 2.08 (not yet tried on a real keyboard)**
New look and new tools. Install with **Install Soul 68 HE 2.12** (post 2). Your settings stay.
**Fewer misclicks**
- **Neighbour guard** (on by default): a key can't fire early while the key next to it goes down hard. W A S D and SOCD pairs are never held back.
- **Lowest point** reworked: brushes that fired fell from 45% to 16% in the simulator, no real presses dropped. Keys you reach for start stricter. A fast press waits about 1 ms longer.
- **Misclick key**: press it after a misclick and that key gets stricter at once.
**Faster:** keys are handled as soon as their column is read, key reports never wait, Full press fires at once.
**New in the program**
- **Game setups** (Home): CS2, Valorant, Fortnite, Apex, Overwatch 2, Typing. Quick Stop always off.
- **Tournament mode** can keep SOCD on, for Valorant only.
- **Travel graph** (Test > Watch keys) with **Make this key stricter**.
- **Check my keys** (Test > Check keys): hands off, press every key, get each key's noise and a safe lowest point.
- **Switch by game** (Games page, Windows program only, off until you turn it on): picks a profile and Tournament mode by the game in front. It reads only the program's name.
- **Share a profile** as a file or a share code (Settings page).
Rules change; check your event's rulebook.
```
