# Soul HE: the full guide

Soul HE is a Windows program for MadLions (and ATK) Hall effect keyboards. It installs the **Soul firmware** on your keyboard and lets you set it up: Rapid Trigger, Intent Trigger, Ultra Click, Lowest point mode, Key Print, SOCD and game keys.

Your keyboard's own MadLions firmware is saved first, and one button puts it back, so nothing is permanent.

**Which keyboards work**

| Keyboard | What happens |
|---|---|
| MADLIONS MAD68 HE Limited | Ready: Soul installs in one click. |
| Other MadLions V1 boards (MAD68 HE / RGB / Ultra, MAD60 HE family) | Soul is built for your exact keyboard from its own stock firmware, then installed (part 6). |
| ATK68 V2 Pro (ATK / VXE) | Same as other MadLions V1 boards: built from its own stock firmware (part 7). |
| MadLions V2 boards (newer chip), ATK RS7 RGB | Not yet. |
| Other brands (Attack Shark, MonsGeek, Akko, Keychron, AULA, DrunkDeer, NuPhy, ...) | Not yet. The program recognises them and tells you what each one needs (part 7). |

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

**Step 3. Press "Install Soul 68 HE 2.06".**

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
- A press that only brushes a key makes that key a little stricter.
- A run of clean presses loosens it again.
- A finger resting on a key sets its top dead zone.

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

**Other brands.** Plug the keyboard in and press **Check again**. Each known keyboard gets a card that says what it is, which chip it has, and what would be needed for Soul. Nothing is sent to these keyboards.

![Other brands' keyboards on Home](images/22-other-brands.png)

| Keyboards | Verdict |
|---|---|
| Most Attack Shark HE, MonsGeek FUN60 / M1-M3 V5 HE, Akko, Ajazz, Epomaker, Gamakay, VKMS (RongYuan boards) | Possible later. Soul has to be ported to this board. Going into update mode erases these keyboards, so the stock file has to be saved first. |
| Keychron Q / K HE, Lemokey HE | Possible later. This is the safest next brand: its update mode is built into the chip. |
| AULA HERO HE, DrunkDeer, NuPhy Air75 HE | Needs a closer look: how they update or how they are wired isn't known yet. |
| AULA MINI 60 HE / F75 HE, AULA WIN HE PRO / MAX, ATK EDGE / RS6 / RS7 V2, Wooting | Not possible (a chip Soul can't run on, or a locked updater). |

Want your keyboard added? Press **Save keyboard info** on its card and send the file, together with its stock firmware file (**Get any keyboard's firmware file**) and a photo of the chip on its board.

## Part 8: Going back to the stock MadLions firmware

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
