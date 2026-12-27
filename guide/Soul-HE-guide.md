# Soul HE: the guide

Soul HE is a Windows program for Hall effect keyboards. It puts the **Soul firmware** on your keyboard, and then you set your keys: how early they fire, Rapid Trigger, SOCD, lights and more.

Never put firmware on anything before? That is fine. The program asks one thing at a time, and tells you how to go back before it writes anything. Many keyboards can go back to the maker's firmware. Some can't, and then it asks you first: see [Can I go back?](#can-i-go-back)

This guide is for **Soul HE 3.2**.

## Before you start

- Use the **cable**, not wireless.
- Keep a mouse at hand. The keyboard stops typing for up to a minute while it is written.
- Got two of the same keyboard? Plug in **one**.
- **Don't unplug it while a bar is moving.**

> **"Not tried on a real one yet"** is on almost every keyboard in Soul HE. It means: it works in our tests on a PC with a pretend keyboard, and nobody has done it on that real keyboard yet. It can go wrong. If you need your keyboard tonight, wait.
>
> Soul has run on three real keyboards so far: the MadLions **MAD68 HE Limited**, the MadLions **MAD Light 60 HE**, and the Attack Shark **X68 HE** (that one with its case opened once). What is new in 3.2 has only run on pretend keyboards.

## Can I go back?

"Stock firmware" is the maker's own firmware. Most keyboards can't hand it to a PC, so Soul HE gets the maker's file and keeps that.

| Your keyboard | What is kept on your PC | How you go back |
|---|---|---|
| **MadLions MAD68 HE Limited** | MadLions' file, from their server | **Put the stock firmware back**, then pick that file |
| **Other MadLions** | MadLions' file, from their server or from you | One button |
| **ATK68 V2 Pro** | The maker's file. You bring it | One button |
| **RongYuan boards** (most Attack Shark, MonsGeek, Akko, Ajazz, Epomaker) | The maker's file, from their server or from you | One button |
| **RongYuan, no file found** | Nothing | **No way back.** Soul HE asks twice first |
| **Keychron, Lemokey** | The whole chip, as it was | Plug in with the button held again, then **Back to stock** |
| **Luminkey Magger60 HE** | The whole chip, with your settings | One button |
| **AULA and other Sonix boards, Witmod boards, Everglide** | The maker's file. You bring it | One button |
| **Wooting, NuPhy** | Not the firmware | Wooting's or NuPhy's own updater |
| **You let Soul HE watch the updater** (way B) | The maker's file, out of the recording | One button. It is tried once before Soul goes on |
| **You opened the case** (way C) | The whole chip, or the maker's whole-chip file | The same way as Soul went on |
| **Settings only** (way D) | Nothing is installed | **Undo**. Older DrunkDeers can't be read, so there it gives DrunkDeer's own defaults |

- The files are in **Documents\Soul HE\stock-backup**. Keep that folder, and put a copy of it somewhere else too.
- If Soul HE has to keep a file and can't (a full disk, for example), it stops and writes nothing.
- The maker's file is their newest one, so it can be newer than what you had. What you set in the maker's app may be gone after you go back. Write it down first.

## 1. Get the program

1. Download **Soul-HE-3.2.0.exe** from [the Releases page](https://github.com/2kdjunior/Keyboard-firmware-flash/releases/latest).
2. Double-click it. It is one file, you don't have to install it.
3. Windows may say **Windows protected your PC**, because the program is not signed. Press **More info**, then **Run anyway**.

## 2. Plug in your keyboard

Soul HE finds it by itself. A keyboard it has never seen shows up too: click its name.

![Plug in your keyboard](images/01-plug-in.webp)

Only want to look? Press **Look around with a pretend keyboard**.

## 3. Put Soul on it

The program has four steps, and they are at the top: **Plug in**, **Save the way back**, **Install**, **Check your keys**. There is one big button on each screen.

First you see what was found, the best way for your keyboard, whether the case stays shut, and whether it was tried on a real one. Then press **Start**.

![What Soul HE found](images/02-found.webp)

There are four ways. Soul HE picks the best one. The rest are under **Other ways for this keyboard**.

| Way | When | Case |
|---|---|---|
| **A. The maker's own updater** | Soul HE already knows how your keyboard updates | Shut |
| **B. Watch the maker's updater once** | Soul HE doesn't know it yet | Shut |
| **C. Open the case once** | The first two don't work | Open once |
| **D. Settings only** | Soul can't go on | Shut |

### A. Soul HE knows your keyboard

1. **Save my stock firmware.** Soul HE gets the maker's firmware for your keyboard and keeps it on your PC, so you can go back. Some keyboards are asked **which model** they are first. If the maker has no file, the button says **Choose the stock firmware file**.
2. **Install Soul.** It takes about a minute. The keyboard goes dark and comes back.

![Installing](images/03-install.webp)

3. **Show Soul your keys**, if it asks. Pick your keyboard's shape, press **Start**, keep your hands off for about a minute, then press each key it asks for, all the way down. Your keyboard has no such key? Press **My keyboard has no such key**. The MAD Light 60 HE needs only 4 key presses: **Use the ready-made key map**.

![The key finder](images/04-key-finder.webp)

4. **Press every key once.** Each one turns green. A wrong or dead key? Press **Some keys are wrong**.

![Press every key](images/05-press-every-key.webp)

5. Done. Press **Set up my keys**.

![Ready](images/06-ready.webp)

Some makers' keyboards need one more thing, and the screen says so:

- **Keychron and Lemokey:** plug in with a button held. The whole chip is saved first. If Windows needs a driver for that, there is a button for it. It only touches the driver of the chip that is plugged in.
- **Wooting and NuPhy:** their firmware can't be saved. You tick that you know the way back: the maker's own updater.
- **AULA and other Sonix boards, and Witmod boards:** you bring the maker's firmware file. The screen helps you find it.
- **RongYuan boards** (most Attack Shark, MonsGeek, Akko, Ajazz, Epomaker): if no copy of your stock firmware can be found, Soul HE can still install, but **there is no way back**. You also lose wireless, the lights and the maker's app for good. It asks you twice. Not sure? Say no.

### B. Soul HE has never seen it: watch the maker's updater once

You put your maker's own firmware on once, the way your maker tells you to. Soul HE watches and learns how it is done.

![A keyboard Soul HE has not seen before](images/10-not-seen-before.webp)

1. Press **Start**, then choose **Open my keyboard's website**. Does your maker use a program (.exe) instead? Choose **I use a Windows program**. That needs a small free tool, USBPcap, and the screen links to it.

![Pick how your maker updates](images/11-watch-the-updater.webp)

2. In the window that opens, connect your keyboard and start its firmware update. If it says you are up to date, pick the same version again. Then press **Stop**.

![Watching the update](images/12-watching.webp)

3. Soul HE works out the update. It only trusts itself if it can rebuild every single message. If it can't, it says why, and nothing is changed.
4. **Put my firmware back.** Soul HE first puts your own stock firmware on, to prove the way back works on your keyboard. Type a few letters. Only then can Soul go on.

![Your own firmware first](images/13-own-firmware-first.webp)

5. **Install Soul**, show it your keys, and press every key once, as in A.

If your keyboard has a locked or scrambled update, Soul HE says so and stops. Did it work? Press **Share what I learned** at the end. The next owner of the same keyboard can open that file and skip the watching. The maker's firmware is not in it.

### C. Open the case once

Under **Other ways for this keyboard**, press **Use this way** next to **Open the case once**.

![Other ways](images/07-other-ways.webp)

- **Artery chips** (most RongYuan boards): touch one pad on the board while you plug in.
- **Other chips:** you need a small USB debug probe. A Raspberry Pi Pico works.

Soul HE reads the whole chip and saves it before it writes. If the chip is locked, it stops and changes nothing. WCH chips can't be read, so there you need the maker's whole-chip file first. No pad marked BOOT, or not sure? Stop there.

![Open the case once](images/14-open-once.webp)

### D. Settings only

Some keyboards can't take Soul. Soul HE says why in one line. On some of them (DrunkDeer, and many RongYuan and AULA boards) it can still change the maker's own settings, such as press depth and Rapid Trigger. Nothing is installed, and there is an **Undo**.

![Settings only](images/15-settings-only.webp)

## 4. Your first settings

You land on **Actuation**. Pick one under **Quick setup** and play. **Undo** takes it back.

| Quick setup | What it does |
|---|---|
| **Competitive** | Fast on every key. Resting fingers don't fire. Soul starts with this. |
| **Movement keys** | Fastest on W A S D, with SOCD. **Valorant only:** CS2 and FACEIT ban SOCD. |
| **Lowest point** | Every key fires at 0.10 mm and learns your misclicks while you play. |
| **Typing** | Every key fires at 1.50 mm. Calm. |
| **For a game** | CS2, Valorant, Fortnite, Apex or Overwatch 2. Shows the game's rules first. |

![Actuation](images/30-actuation.webp)

Had a MadLions keyboard set up in the MadLions software? Soul HE offers to **bring those settings across**.

Rules change. Check your game's and your event's rules yourself.

## 5. The pages

**At the top:** your keyboard's name (its menu has the firmware and **Add another keyboard**), and profiles **1 to 4**. Each profile has its own settings.

### Actuation

Nothing picked means every key changes. To change some keys, click them on the picture, or turn on **Pick by pressing** and press them on your keyboard.

- **Press:** *Normal* fires at one depth. *Intent Trigger* fires a fast press early, and a slow or resting finger has to go deeper. *Ultra Click* is the same with the early point at 0.10 mm.
- **Rapid Trigger:** the key lets go the moment it rises. A smaller number is quicker. Too small and it can double press.

- **Try it:** press a key. It says in words what happened, such as *fast press, fired at 0.13 mm* or *slow press, fired at 1.82 mm*, and asks for the next kind of press.

You can type any number, or use the arrow keys. Changed something? Press **Save to the keyboard** (or Ctrl+S). Until then your keyboard doesn't have it, and the top says **Not saved yet**.

The letters on the picture follow Windows, so AZERTY and QWERTZ keyboards show their own. Wrong letters? Pick your keyboard's language in Windows.

![Save bar](images/31-save.webp)

### Keys

Click a key on the picture, then what it should do. **Fn** and the other layers are at the top. **Change by pressing** is quicker: press the key you want to change, then the key it should be. **Two jobs on one key** gives a key one job for a tap and one for a hold or a double tap, or plays keys you recorded.

Turn on **On every profile** to change a key on all four profiles at once. A profile where you gave that key another job is left alone.

![Keys](images/32-keys.webp)

### Game keys

- **SOCD:** click two keys, such as A and D, and choose who wins when both are down. Hold both to try it before you save. CS2 and FACEIT ban it.

![SOCD](images/33-socd.webp)

- **Quick Stop and more:** Quick Stop, Multi-tap, and a second key on a full press. All off until you turn them on. CS2 kicks players for Quick Stop on its official servers.

![Quick Stop and more](images/34-quick-stop.webp)

- **Switch by game:** picks a profile by the game in front, and can lock the Windows key. It only reads the name of the program in front.

![Switch by game](images/35-switch-by-game.webp)

- **Controller:** the keyboard acts as an Xbox controller, and a deeper press steers further. Pick **Driving**, **Walking** or **Custom**. For racing, flying and third person games. Turn it off for CS2 and Valorant. The keyboard restarts once when you switch it. Some keyboards can't do it, and then this tab is not there.

![Controller](images/43-controller.webp)

### Key Print

The keyboard learns how you press. It never keeps what you type.

- **Record and tune:** press **Start a new recording**, play 5 to 10 minutes, press **Stop**. Then **Auto optimise** sets your keys to how you play. Open **What changes on each key, and why** to see it before you press. You can undo it.

![Record and tune](images/36-key-print.webp)

![What changes on each key](images/44-what-changes.webp)

![Your print](images/37-your-print.webp)

- **Lowest point mode:** fires at 0.10 mm and learns while you play. On the same page, **Neighbour guard** and **Echo Guard** stop a dragged finger from pressing the key next to it. After a misclick, press the **Misclick key** and the key that just fired gets stricter.

![Lowest point mode](images/38-lowest-point.webp)

- **Practice:** counter-strafe and stop-and-shoot drills. They only watch.
- **Blind test** (under Practice): which of two profiles is really better for you? Pick two that differ and press **Start**. For about 5 minutes you tap left and right, and the keyboard switches between them without telling you. Then you get the answer. It changes no setting. Often the answer is **No clear difference**: then pick the one that feels calmer. Keyboard with lights? Cover the 1 to 4 keys, they light up at a switch.

![Blind test](images/45-blind-test.webp)

### Lights

Pick an effect and watch it on the picture before you save. You can also give every key its own colour. If Soul doesn't know your keyboard's lights yet, this page helps to find them. **Status lights** sets the colours for Caps Lock and the Fn layers. On some keyboards the lights stay off with Soul.

![Lights](images/39-lights.webp)

### Test

- **Watch keys:** see how deep each key goes, live. A key fires too easily? Press **Make this key stricter** on the graph.
- **Check keys:** **Check my keys** finds how low each key can safely fire. **Recalibrate** if keys feel off. Pick your switches there, so every depth in mm is the real one.
- **A key presses by itself?** (in Check keys): hands off for 5 seconds, then slide the keyboard over your desk. It says if a key or your desk looks like the cause. Metal and magnets in a desk can move the readings.
- **What fired:** says why each press fired.

![Watch keys](images/40-watch-keys.webp)

![Check keys](images/41-check-keys.webp)

### Settings

- **Polling rate:** shows only what your keyboard can do. If your PC can't keep up with 8000 Hz, it goes back to 1000 Hz by itself.
- **Back up and share:** while Soul HE is open and your keyboard runs Soul, it keeps copies of your settings: when you plug in, a moment after a change, and before an update or a reset. **Put back** loads one. The last ones of each keyboard stay, in **Documents\Soul HE\backups**. If a copy fails, it says so and tries again. You can also save a file, or send a friend a short code. These are your settings, not the firmware.
- **Keyboard speed:** how often your keys are read.
- **Mac keyboard** swaps Alt and Windows. **Both Shifts = Caps Word** types one word in capitals.
- **Windows check:** finds Windows settings that slow a keyboard down.
- **Firmware** (second tab): a newer Soul, and the way back to stock.

![Settings](images/42-settings.webp)

A newer Soul shows up as a bar at the top. Press **Update now**. Your settings stay. If they can't, or if Soul HE can't tell, it says so first.

**Tell us how it went** (Test, Settings, and after an install): shows the exact text first, then opens it on GitHub in your browser. You press Submit there. GitHub posts are public. Soul HE itself sends nothing.

### More than one keyboard

Click your keyboard's name at the top. **Show the other Soul keyboard** goes to the second one. **Add another keyboard** puts Soul on a new one, and the first can stay plugged in. Are the two the same model? Plug in one at a time.

### Without a mouse

**Tab** goes to the next button and **Enter** presses it. On the keyboard picture, the arrow keys move and **Enter** picks a key. While the program waits for key presses, as in Pick by pressing, hold **Esc** for a second to get out.

## 6. Put the stock firmware back

Go to **Settings**, then **Firmware**, and press **Put the stock firmware back** (it has your maker's name in it). Soul comes off and your maker's firmware goes on. The table under [Can I go back?](#can-i-go-back) says what happens on your keyboard.

![Put the stock firmware back](images/16-stock-back.webp)

- **Asked for a file?** It is in **Documents\Soul HE\stock-backup**.
- **Keychron and Lemokey:** plug in with the button held, as for the install, and press **Back to stock**.
- **Wooting and NuPhy:** the maker's own updater does it.
- **Opened the case?** The Artery chips go back from this page with the case shut. The others need the same wire or probe again.
- **MAD68 HE Limited and other older MadLions boards:** you can also hold **Esc** while you plug in, and load your saved file at hub.f.gg.
- **Installed with no way back:** then there is none, unless the maker's file for your exact model turns up one day. Soul itself can always be put on again.

## 7. If something goes wrong

| What you see | What to do |
|---|---|
| Soul HE doesn't find the keyboard | Other cable, other USB port, no hub, no wireless. Close the maker's app and its web page. |
| The cable came out in the middle | Plug it back in. It waits for firmware, so it doesn't type. Press **Finish the install** or **Install Soul** again. |
| Soul did not start | Unplug, wait five seconds, plug in. Still nothing? Press **Put my stock firmware back**, if your keyboard has a way back. |
| Nothing at all happens | Unplug and plug in a few times. After failed starts Soul goes back to the maker's updater by itself on most keyboards. Then use Soul HE or the maker's updater. |
| A wrong or dead key | **Test**, **Check keys**, **Recalibrate**, hands off. Still wrong? On **Settings**, **Firmware** you can find the keys again (if it is there), or put stock back. |
| A key fires when I only brush it | **Test**, **Watch keys**, **Make this key stricter**. |
| My settings are gone | Look at the profile number at the top. Each profile has its own. |
| A key has the wrong letter on the picture | The names follow Windows. Pick your keyboard language there. |
| Wireless doesn't work | Soul works by cable. Wireless comes back with the stock firmware. |

**Soul HE stopped and says why.** That is on purpose: it would rather stop than write to the wrong keyboard. These are the most common ones.

| It says something like | What to do |
|---|---|
| Two keyboards are in update mode, or plugged in that look the same | Unplug the other one and try again. |
| Another keyboard is already in update mode | That one still waits for firmware. Unplug it, finish this one, then do that one. |
| This is not the chip you saved, or the copy is from another keyboard | Use the copy of **this** keyboard, or save it again. Never swap copies, also not between two of the same model. |
| The copy could not be kept on this PC | Your disk is full, or Documents can't be reached. Make room and save again. |
| Your settings could not be saved first | Go on only if you can set your keys again by hand. |
| Not saved | Your change is still on the page. Check the cable and press **Save to the keyboard** again. |
| Soul HE is still writing to your keyboard | You wanted to close it too early. Press **Keep going** and wait. |

**Ask for help:** press **Alt**, open the **Soul HE** menu, and choose **Save a report**. Send that file, with your keyboard's exact name. Your name, your folders and what you type are not in it.
