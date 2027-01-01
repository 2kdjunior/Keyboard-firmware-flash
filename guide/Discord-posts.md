# Discord posts for the Soul HE guide

Post them in this order: paste the text, then add the pictures (from the `images` folder). Discord takes 2,000 characters a post, and every post fits.

For Soul HE 4.1.0.

---

## Post 1 (1161 characters)

Pictures: none

```
# Soul HE 4.1: the guide
Soul HE is a Windows program for **Hall effect keyboards**. It puts the **Soul firmware** on, and then you set your keys: Rapid Trigger, how early they fire, SOCD, lights and more.

**New in 4.1:** Rapid Trigger + also works on a key whose floor gives little, for a smaller gain.
**New in 4.0:** every switched-on setting can adjust itself while you play. Lowest point learns more. Rapid Trigger +.

**Read this first**
- Almost every keyboard says **Not tried on a real one yet**. It works in our tests on a PC with a pretend keyboard. It can still go wrong. Need your keyboard tonight? Wait.
- Tried for real so far: MadLions **MAD68 HE Limited**, MadLions **MAD Light 60 HE**, Attack Shark **X68 HE** (case opened once).
- Use the **cable**. Plug in one keyboard. Keep a mouse at hand. **Never unplug while a bar is moving.**

**1. Get it**
1. Download **Soul-HE-4.1.0.exe**: https://github.com/2kdjunior/Keyboard-firmware-flash/releases/latest
2. Double-click it. Nothing is installed.
3. **Windows protected your PC**? Press **More info**, then **Run anyway**. The program is not signed.
4. Plug in your keyboard. Soul HE finds it.
```

---

## Post 2 (705 characters)

Pictures: images/02-found.webp, images/03-install.webp, images/05-press-every-key.webp

```
**2. Put Soul on a keyboard Soul HE knows**
Press **Start**. One big button on each screen:
1. **Save my stock firmware**: the maker's file, your way back, kept on your PC.
2. **Install Soul**: about a minute. Leave the cable in.
3. **Show Soul your keys**, if it asks: pick the shape, hands off for a minute, then press each key it asks for.
4. **Press every key once**: they turn green.
5. **Set up my keys**: pick a quick setup and play.

Keychron: plug in with a button held. Wooting and NuPhy: the maker's own updater is your way back.
:warning: Some RongYuan boards (Attack Shark, Akko, Ajazz, ...) have no stock file to save. Then there is **no way back**, and Soul HE asks first. Not sure? Say no.
```

---

## Post 3 (590 characters)

Pictures: images/10-not-seen-before.webp, images/11-watch-the-updater.webp, images/12-watching.webp, images/13-own-firmware-first.webp

```
**3. A keyboard Soul HE has never seen**
Choose **Watch the maker's updater once**. The case stays shut.
1. Open your maker's website (or its Windows program) from Soul HE.
2. Put your maker's own firmware on once, the normal way. Soul HE watches.
3. Soul HE works out how it is done. If it can't rebuild every single message, it says why and changes nothing.
4. It puts **your own firmware back on first**, to prove the way back works.
5. Then Soul goes on, and you show it your keys.

Did it work? Press **Share what I learned**. The next owner of the same keyboard can skip the watching.
```

---

## Post 4 (590 characters)

Pictures: images/07-other-ways.webp, images/14-open-once.webp, images/15-settings-only.webp

```
**4. The other ways**
- **Open the case once**: for when the first two don't work. The whole chip is saved first (on WCH chips you bring the maker's file). Some keyboards need one pad touched while you plug in, others a small USB probe (a Raspberry Pi Pico works). A locked chip is left alone.
- **Settings only**: some keyboards can't take Soul, like DrunkDeer. Soul HE can still change press depth and Rapid Trigger in the maker's own firmware.
- **Can't**: Razer, Logitech G, most SteelSeries and others with locked updates or a chip Soul has no version for. Soul HE says so in one line.
```

---

## Post 5 (573 characters)

Pictures: images/30-actuation.webp, images/31-save.webp

```
**5. First settings (Actuation page)**
Press a **Quick setup**. **Undo** takes it back.
- **Competitive**: fast on every key, resting fingers don't fire.
- **Movement keys**: fastest W A S D with SOCD. **Valorant only**: CS2 and FACEIT ban SOCD.
- **Lowest point**: fires at 0.10 mm and learns your misclicks.
- **Typing**: 1.50 mm, calm.
- **For a game**: CS2, Valorant, Fortnite, Apex, Overwatch 2.

By hand: nothing picked means every key. Click keys to change only those, move the sliders, press **Save to the keyboard**.
Rules change. Check your game's rules yourself.
```

---

## Post 6 (817 characters)

Pictures: images/33-socd.webp, images/38-lowest-point.webp, images/40-watch-keys.webp, images/42-settings.webp

```
**6. The other pages**
- **Keys**: what each key does, Fn layer, two jobs on one key.
- **Game keys**: SOCD, Quick Stop, Multi-tap, switch profile by game. CS2 kicks for SOCD and Quick Stop.
- **Actuation**: Rapid Trigger + (Soul 4.0; Soul 4.1 also on a stiff floor). A held key lets go when the finger eases off.
- **Key Print**: record 5 to 10 minutes of play, then **Auto optimise**. Also Lowest point mode and **Let every key adjust itself**. **Blind test** (Practice) says which of two profiles is better for you. It never keeps what you type.
- **Lights**: effect, colour, brightness.
- **Test**: watch keys live, check them, and see why a key fired.
- **Settings**: polling rate (8000 Hz if your keyboard can), backup and share, keyboard speed with **Always reading**, firmware.
Profiles 1 to 4 are at the top.
```

---

## Post 7 (979 characters)

Pictures: images/16-stock-back.webp

```
**7. Going back, and when something goes wrong**
**Stock firmware back:** Settings > Firmware > **Put the stock firmware back**. Keychron: plug in with the button held, then **Back to stock**. Wooting, NuPhy: the maker's updater. Your files are in `Documents\Soul HE\stock-backup`. Keep that folder.
- **Not found?** Other cable, other USB port, no hub. Close the maker's app and web page.
- **Cable came out?** Plug it back in and press **Finish the install** or **Install Soul** again.
- **Two keyboards, it says?** Unplug the other one and try again.
- **Soul did not start?** Unplug, wait five seconds, plug in. Then **Put my stock firmware back**.
- **A key fires when you brush it?** Test > Watch keys > **Make this key stricter**.
- **Settings gone?** Look at the profile number at the top.
- **Wireless?** Soul works by cable. Wireless comes back with stock.

**Need help?** Press **Alt**, **Soul HE** menu, **Save a report**, and send it with your keyboard's exact name.
```
