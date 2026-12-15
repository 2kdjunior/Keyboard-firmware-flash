# Soul HE: the full guide

Soul HE is a Windows program for MadLions, ATK and Artery-chip (Attack Shark, MonsGeek, Akko, ...) Hall effect keyboards. It installs the **Soul firmware** on your keyboard and lets you set it up: Rapid Trigger, Intent Trigger, Ultra Click, Lowest point mode, Key Print, SOCD and game keys.

Your keyboard's own firmware is saved first, and one button puts it back, so nothing is permanent.

**Which keyboards work**

| Keyboard | What happens |
|---|---|
| MADLIONS MAD68 HE Limited | Ready: Soul installs in one click. |
| Other MadLions V1 boards (MAD68 HE / RGB / Ultra, MAD60 HE family) | Soul is built for your exact keyboard from its own stock firmware, then installed (part 6). |
| ATK68 V2 Pro (ATK / VXE) | Same as other MadLions V1 boards: built from its own stock firmware (part 7). |
| MadLions V2 boards (MAD68 HE V2, MAD60 HE V2) and 34 RongYuan-made models (MonsGeek FUN60, Attack Shark X65HE / X68 MAX, VKMS MAG75, ...) | New and not yet tried on a real keyboard: **no case opening**. Soul AT32 goes on through the maker's own updater, then the key finder learns your keys (part 8A). |
| Other Artery-chip boards: Attack Shark HE, MonsGeek M1-M3 V5 HE, Akko, Ajazz, Epomaker, Gamakay, VKMS, ... | New and not yet tried on a real keyboard: through the chip's own recovery mode (open the case once), then the key finder (part 8B). |
| ATK RS7 RGB, Keychron, AULA, DrunkDeer, NuPhy, ... | Not yet. The program recognises them and tells you what each one needs (part 7). |

**Before you start**

- Plug the keyboard in **with its cable**, not wireless.
- Use a second keyboard or your mouse while installing: the keyboard stops typing for a few seconds.
- Never unplug the keyboard while the progress bar is moving.

---

## Part 1: Download and open

1. Download **Soul-HE-2.9.0.exe** from https://github.com/2kdjunior/Keyboard-firmware-flash/releases/latest (the newest version is always there).
2. Double-click it. Nothing gets installed on your PC: the program is the one file.
3. Windows may say **"Windows protected your PC"**, because the program isn't code-signed yet. Click **More info**, then **Run anyway**.

The program keeps everything it saves in **Documents\Soul HE**:

- your stock firmware backup
- your old MadLions settings
- keyboard info files

## Part 2: Install Soul (MAD68 HE Limited)

**Step 1. Plug the keyboard in.** The program finds it by itself. The card shows:

- the keyboard's name
- whether Soul can go on it
- the settings it has **right now**, read from the keyboard

![The program found the keyboard](images/01-keyboard-found.png)

**Step 2. Press "Save the stock firmware first".** This downloads your keyboard's own MadLions firmware and keeps it in `Documents\Soul HE\stock-backup`. This file is your way back, so always do this first.

**Step 3. Press "Install Soul 68 HE 2.07".**

![Stock firmware saved, now install](images/02-stock-saved-install.png)

The keyboard switches to update mode and the bar fills up. It takes under a minute. **Don't unplug it.**

![Installing](images/03-installing.png)

**Step 4. Bring your settings across.** When it's done, the program offers to copy over what you had in the MadLions software, so you don't have to set it all again:

- actuation
- Rapid Trigger
- dead zones
- SOCD
- remapped keys

Press **Bring them across**. You can press **Undo** if you change your mind.

![Bring your MadLions settings across](images/04-bring-settings-across.png)

![Settings brought across](images/05-settings-brought-across.png)

The sidebar on the left now opens every page. The box at the bottom left shows your keyboard, its firmware and which profile you're editing.

## Part 3: The fast way: Quick setups

On **Home**, pick one setup. Each one sets the whole profile in one click, and each has an **Undo** button.

| Quick setup | What it does |
|---|---|
| **Competitive** | Rapid Trigger and Intent Trigger on every key. Fast presses fire shallow, resting fingers don't. (Soul starts with this on.) |
| **Movement keys** | Ultra Click and Rapid Trigger on W A S D. A + D and W + S set to "last key pressed wins". |
| **Lowest point** | Every key fires at 0.10 mm when you press it on purpose, and learns your misclicks while you play. |
| **Typing** | Every key presses at 1.50 mm, with Rapid Trigger and Intent Trigger off. |

![Quick setups](images/06-quick-setups.png)

**On the keyboard now** shows what the keyboard is really doing. It's read back from the keyboard after every save, so if it says something is on, it's on.

![On the keyboard now](images/07-on-the-keyboard-now.png)

## Part 4: Fine-tune keys (Performance)

**Step 1. Pick keys** on the picture:

- Click a key to pick it.
- Shift-click to pick a run of keys.
- Use the **W A S D**, **All keys** and **None** buttons.

Each key shows two numbers. The top one is where it fires, and the blue one is its Rapid Trigger distance.

![Pick keys](images/08-performance-pick-keys.png)

**Step 2. Choose how a press fires** (pick one):

- **Actuation point**: every press fires at one depth.
- **Intent Trigger**: a fast, deliberate press fires shallow. A finger resting or sinking slowly has to reach the actuation point. This stops misclicks.
- **Ultra Click**: Intent Trigger with the shallow point locked at 0.10 mm.

**Step 3. Rapid Trigger** decides when the key lets go and presses again. It works with all three.

**Step 4. Press "Save to the keyboard"** in the bar at the bottom, or press **Ctrl+S**. The bar lights up when something isn't saved yet, and **Discard changes** throws your edits away.

![Key settings and the save bar](images/09-performance-settings.png)

**Tips**

- **Pick by pressing**: turn it on and press keys on your real keyboard to pick them on the screen. While it's on, your key presses don't type into the program.
- **Precision** (Standard / High / Ultra) makes the sliders move in finer steps.
- Hover a key to see every setting it has.

![Pick by pressing](images/10-pick-by-pressing.png)

## Part 5: Let the keyboard learn you (Key Print)

### Lowest point mode

Lowest point mode lets you play on the lowest actuation point without setting keys one by one. Turn on the **Lowest point mode** switch.

- Every key fires at 0.10 mm when you press it on purpose.
- Two brushes on a key within 20 presses make that key one step stricter. One brush alone changes nothing.
- 8 clean presses in a row loosen it one step again, and it slowly drifts back towards the start, so a key never stays stuck strict.
- A finger resting on a key (or a key that sits still for a second) sets its top dead zone.

There's nothing to record or apply: it learns while you play and keeps what it learned. **Forget what it learned** starts again.

![Lowest point mode](images/11-lowest-point-mode.png)

### Recordings, Your print and Auto optimise

1. Press **Start a new recording**. Your settings stay exactly as they are while it records.
2. Play normally for 5 to 10 minutes.
3. Press **Stop**.

**Your print** then shows how you press:

- your hand type
- a curve of your presses
- suggestions, each with an **Apply** button (for example "Protect Q, E from misclicks")

![Your print](images/12-your-print.png)

**Auto optimise** tunes your movement keys in one press. It sets actuation, Rapid Trigger, Intent Trigger, dead zones, Ultra Click and SOCD from how you actually strafe. **Undo auto optimise** puts everything back.

![Auto optimise](images/13-auto-optimise.png)

Key Print keeps no record of what you type, only numbers about how keys move, and they're gone when you unplug the keyboard.

### Game keys

Each game key is off until you turn it on.

- **Key Priority**: which key wins when both of a pair are down.
- **Quick Stop**: let go of A and the keyboard taps D for a moment, so you stop dead instead of sliding.
- **Multi-tap**: one press sends a key several times, for loot or a use key.
- **Full press adds a key**: push W all the way down and Shift joins in to sprint (or Ctrl to crouch).

> **Check your game's rules first.** Counter-Strike 2 kicks players for Quick Stop and SOCD-style tricks on official servers (Valve, August 2024). Other games may have their own rules.

![Game keys](images/14-game-keys.png)

### Tournament mode (firmware 2.07)

For official servers and tournaments. Turn on the **Tournament mode** switch at the top of the Game keys page (or put the **TOURNAMENT** key on your keymap and press it).

- Every key sends only its own press: SOCD, Quick Stop, Multi-tap, Full press and macros pause, and their keys act as normal keys.
- Rapid Trigger, Intent Trigger, Ultra Click and Lowest point mode stay on, because each one only decides when that one key presses. No game rule we found names them, but check your game's own rules.
- Your settings are kept. Turn it off and everything comes back.
- Switching lets go of any key you're holding, so nothing gets stuck.

![Tournament mode](images/34-tournament-mode.png)

### SOCD

1. Click two keys on the picture (for example A and D).
2. Choose who wins when both are down: last key pressed, deeper key, one key always, or neither.
3. Press **Save this pair**.

![SOCD](images/15-socd.png)

### Test keys

Press **Start live view** and press keys: they fill as they move. Blue means travelling, green means pressed, and purple means Intent Trigger fired the press. If a key never fills, use **Recalibrate the keys** on the Keyboard page, with your hands off the keyboard.

![Test keys](images/16-test-keys.png)

## Part 6: Other MadLions keyboards (auto-build)

For a MAD68 HE / RGB / Ultra or a MAD60 HE board:

1. Plug it in.
2. Press **Save its stock firmware**.
3. Press **Build Soul for this keyboard**.

![Build Soul for this keyboard](images/19-other-madlions-build.png)

The program reads your keyboard's wiring, lights and layout out of its own stock firmware and checks every table against the others. If anything doesn't add up, it says what and **installs nothing**. When everything agrees, press **Install Soul on it**.

![The checks](images/20-build-checks.png)

After the install, **press every key once**. Each one turns green on the picture.

- If every key lit up where you pressed it, press **All keys work**.
- If a key stays grey or the wrong key lights up, press **Put the stock firmware back**.

![Key test](images/21-key-test.png)

## Part 7: ATK and other brands

**ATK68 V2 Pro.** It uses the same controller as the MadLions boards, so it works like part 6, with one difference: its stock firmware comes from the ATK hub, not MadLions.

1. Plug it in. Its card offers **Build Soul for this keyboard** and **Get its stock firmware file (ATK hub)**.
2. Press **Get its stock firmware file (ATK hub)**. The ATK hub opens inside Soul HE. Start its firmware update screen, and Soul HE keeps a copy of the file it downloads.
3. Press **Build Soul for this keyboard** and pick that file.

Soul HE reads the keyboard's update-mode ID from the file itself and installs nothing unless every check passes. Then press every key once, as in part 6.

**Other brands.** Plug the keyboard in and press **Check again**. Each known keyboard gets a card that says what it is, which chip it has, and what would be needed for Soul. Nothing is sent to these keyboards until you press a button on their card.

![Other brands' keyboards on Home](images/22-other-brands.png)

| Keyboards | Verdict |
|---|---|
| Most Attack Shark HE, MonsGeek FUN60 / M1-M3 V5 HE, Akko, Ajazz, Epomaker, Gamakay, VKMS (RongYuan boards) | With no case opening for 34 models whose stock firmware RongYuan's server has (part 8A); the rest through the chip's recovery mode (part 8B). Then the key finder. |
| Keychron Q / K HE, Lemokey HE | Possible later. This is the safest next brand: its update mode is built into the chip. |
| AULA HERO HE, DrunkDeer, NuPhy Air75 HE | Needs a closer look: how they update or how they are wired isn't known yet. |
| AULA MINI 60 HE / F75 HE, AULA WIN HE PRO / MAX, ATK EDGE / RS6 / RS7 V2, Wooting | Not possible (a chip Soul can't run on, or a locked updater). |

Want your keyboard added? Press **Save keyboard info** on its card and send the file, together with its stock firmware file (**Get any keyboard's firmware file**) and a photo of the chip on its board.

## Part 8: Attack Shark, MonsGeek and other Artery-chip keyboards

> **Read this first.** Both routes below are new and have **not been tried on a real keyboard yet**. They were tested on pretend keyboards only. If anything looks different from these steps, stop and put the stock firmware back.

These keyboards use an **Artery AT32F405** chip: most Attack Shark HE, MonsGeek FUN60 / M1-M3 V5 HE, Akko, Ajazz, Epomaker, Gamakay and VKMS boards (all made on RongYuan's board), and the MadLions V2 boards. Soul for them is called **Soul AT32**.

What changes with Soul AT32:

- Soul HE does not know your keyboard's wiring in advance, so the **key finder** learns it while you press each key once.
- It works **by cable only, with the lights off**. Wireless and lighting come back when you put the stock firmware back.

There are two ways on. Soul HE picks the right one for your keyboard and shows it on the card.

### 8A: No case opening (MadLions V2 and 34 RongYuan-made models)

Soul AT32 goes on through **your keyboard maker's own updater**, the same way their own firmware updates do. The case stays shut. This route is only offered when your keyboard's stock firmware can be downloaded first, because that is your way back.

**MadLions V2 (MAD68 HE V2, MAD60 HE V2, ...)**

1. Plug the keyboard in with its cable and open Soul HE. The card says **Soul AT32 goes on through MadLions' own updater, no case opening**.
2. Press **1. Save the stock firmware**. Soul HE downloads your keyboard's own firmware from MadLions and keeps it (also in `Documents\Soul HE\stock-backup`). If you already have the file, use **Choose the stock firmware file...** instead.

![MadLions V2: save the stock firmware first](images/29-no-case-madlions.png)

3. **Install Soul AT32 (no case opening)** unlocks. Press it. The keyboard switches to MadLions' updater (this clears the stock firmware's own settings, the same as a MadLions update does), Soul AT32 is written, and the keyboard restarts.

![Install unlocks after the save](images/30-no-case-saved.png)

4. The key finder opens: do step 4 of part 8B below (pick the shape, hands off for a minute, press each key).

**RongYuan-made keyboards (MonsGeek, Attack Shark, VKMS, Hator, ...)**

1. The card asks you to press **Check which model it is**. Only then does Soul HE ask the keyboard its model number (nothing is sent before you press it).
2. If RongYuan's server has the stock firmware for your model, the card shows your keyboard's name and **1. Get the stock firmware (RongYuan's server)**. Press it. The download is checked and kept.

![RongYuan: model found, get the stock firmware](images/32-no-case-rongyuan.png)

3. Press **Install Soul AT32 (no case opening)**. The keyboard goes to RongYuan's updater, Soul AT32 is written, and the keyboard restarts with the key finder (step 4 of part 8B). Your stock key maps are reset; the key calibration is never touched.

If RongYuan's server has **no** stock firmware for your model, the card says so and points you to part 8B instead: without a download there would be no way back with the case shut.

![No stock firmware on the server: recovery mode instead](images/33-no-case-not-listed.png)

**Going back (both makers)**

On **Home**, press **Put the stock MadLions firmware back** (or **Put the stock RongYuan firmware back**). Soul AT32 clears its own settings, switches to the maker's updater, and the saved stock firmware goes back on.

![Soul AT32 on: one button back](images/31-no-case-soul-on.png)

**If Soul AT32 ever fails to start,** the keyboard sends itself back to the maker's updater after three failed starts (or straight away if Soul is damaged). Soul HE then shows the updater card with **Put the stock firmware back**. In the rare case it does not come back at all, part 8B's recovery mode still works.

### 8B: Through the chip's recovery mode (open the case once)

For every other Artery-chip keyboard. The chip has its own **recovery mode** built in, so nothing Soul HE writes can lock you out: you can always put your keyboard's own firmware back.

**1. Put the keyboard in recovery mode**

1. Unplug the keyboard and open the case (keycaps and screws as your keyboard's maker shows).
2. Near the chip, find a pad marked **BOOT** (or **B0**) and a **3V3** pad. If your board has no marked BOOT pad, stop here and send a photo of the board (see below).
3. Touch the two pads together with metal tweezers, and **while holding them**, plug the cable in. Let go after two seconds.
4. In Soul HE, press **Check again**. A card **Keyboard in recovery mode (Artery chip)** shows up.

On Windows, the first time only, press **Install the recovery driver** on that card and say yes. Then unplug and do step 3 again.

![The recovery-mode card](images/23-recovery-mode.png)

**2. Save the whole chip**

Press **1. Save the whole chip**. Soul HE reads the chip twice and checks both reads match: the stock firmware, its settings and its key calibration. The copy goes to `Documents\Soul HE\stock-backup`. If the chip is locked, Soul HE says so and stops: nothing changes, and Soul can't go on that keyboard.

**3. Install Soul AT32**

The **2. Install Soul AT32** button only unlocks after the save. Press it. The keyboard restarts with Soul and the key finder opens.

![After the save: Install unlocks](images/24-chip-saved.png)

**4. The key finder**

1. Pick your keyboard's **shape** (60%, 65%, 75%, TKL or full size) and give it a name.
2. Press **Start** and keep your hands off for about a minute while it watches the board.
3. Press each key it asks for **all the way down, then let go**. The picture shows which key is next.
   - Your keyboard has no such key: press **My keyboard has no such key**.
   - Pressed the wrong one: press **Back one key**.
   - Extra keys (knob button, macro keys): press them after the list, they are added at the end.
4. Press **Finish and save**. The keyboard restarts with every key working, and all of Soul's pages open.

![The key finder](images/25-key-finder-start.png)

![Pressing each key](images/26-key-finder-keys.png)

![All keys found](images/27-key-finder-done.png)

The finder stops and writes nothing if it can't work out the wiring (some boards are wired in a way it doesn't know yet). Put the saved copy back in that case and send your keyboard info.

**5. Going back**

On **Home**, press **Restart in recovery mode**, then **Put the saved copy back**. (Or use the BOOT pad again, as in step 1.) **Forget the wiring and find the keys again** reruns the key finder.

![Soul AT32 on Home](images/28-soul-at32-on.png)

## Part 9: Going back to the stock MadLions firmware

**The easy way:** on **Home**, press **Put the stock MadLions firmware back** and pick your backup from `Documents\Soul HE\stock-backup`.

![Put the stock firmware back](images/18-put-stock-back.png)

**By hand:**

1. Press **Open the MadLions updater** on the Keyboard page, or **hold Esc while you plug the keyboard in**.
2. Load your stock backup file in the MadLions web updater (hub.f.gg).

The keyboard also goes to the updater by itself if the Soul firmware ever crashes, hangs or fails to start twice in a row.

![Keyboard page](images/17-keyboard-page.png)

## Questions

**Does it work at 8000 Hz?** No. These boards' USB connection is limited to 1000 Hz by the chip itself.

**I changed profile and my settings are gone.** Each profile has its own settings. The profile box at the bottom left picks which one you're editing. Switch the active profile on the keyboard with your profile key.

**A key feels wrong.** Go to **Keyboard** and press **Recalibrate the keys** with your hands off the keyboard. Then check it on **Test keys**.

**Something went wrong during the install.** Unplug the keyboard, hold **Esc** and plug it back in. It opens the MadLions updater, where you can load your stock backup.

**Do I have to open my keyboard?** Not for a MAD68 HE Limited, other MadLions V1 boards, the ATK68 V2 Pro, MadLions V2 boards, or the 34 RongYuan-made models whose stock firmware RongYuan's server has (part 8A). Other Artery-chip keyboards need the case opened once (part 8B), because without a stock firmware download there would be no safe way back.

**Soul AT32 went on without opening the case, and now the keyboard does nothing.** Unplug it and plug it back in. If Soul still doesn't start, the keyboard goes back to the maker's updater by itself after a few tries, and Soul HE shows **Put the stock firmware back**. If even that doesn't happen, use the recovery mode in part 8B.
