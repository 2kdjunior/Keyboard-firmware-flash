# Soul HE 3.2.0: safer installs, safer saves, and a blind test

**Read this first:** everything new here was tested with pretend keyboards, not with a real one, and not on Windows. If you need your keyboard tonight, wait.

Someone went through 3.1.1 looking for faults and found real ones. They are fixed.

## What's fixed

- **Two keyboards plugged in.** Soul HE could write to the wrong one. Now it stops and asks you to unplug the other. With one keyboard nothing changes for you.
- **Going back.** A saved copy of one model could go on another one. Now Soul HE checks the keyboard first. If it can't keep the copy your way back needs, it doesn't install.
- **Closing too early.** Soul HE asks from the first moment of an update, also when Windows signs out.
- **Settings.** Changing profile while saving could mix up two profiles. A backup could miss your macros and not say so. Undo now checks that everything is back.
- **Switch by game** shows the new profile only when your keyboard really switched.
- **Check my keys** no longer gives a number for a key it couldn't measure. **Cancel** changes none of your settings, and says so if an older Soul goes on learning how deep your keys go for up to 3 minutes.
- **Keyboards Soul HE learns from the maker's updater.** A recording that isn't whole, or is of another keyboard, is refused and you record again. Did the last try stop half way? It says so and finishes it. Two of the same kind plugged in? Unplug the other one.

## What's new

- **Blind test.** Which of your two profiles is really better for you? The keyboard switches between them without telling you while you do a 5 minute drill. Then you get the answer. It is on **Key Print**, **Practice**.
- **See it before you press.** Auto optimise lists what changes on each key, and why.
- **Easier key finder.** Pick your **Enter key** (US, tall or Japanese). No such key? **Skip this key**. Cable came out? **Carry on** where you were. One key wrong afterwards? **Find my keys again**, and do only that one.
- **Try it** tells you in words what a fast press and a slow press do.
- **AZERTY and QWERTZ.** The picture shows your own letters.
- **No mouse needed**, and it fits small screens.
- **704 keyboards** in the list, checked one by one against the program.
- **Can I go back?** The guide now has one table that says it for every kind of keyboard. On some, you can't.

## Firmware

Every keyboard gets a new firmware (Soul 2.16, Soul AT32 1.19.0). Press **Update** when Soul HE offers it. Your settings stay.

- Two keys with the same job: letting go of one no longer lets go of both.
- **Profile Swap** works again after you used one profile for a while.
- A One Shot key no longer goes along to the next profile.
- A save or a factory reset that fails says so, and leaves your old settings whole.

**Known, not fixed yet:** in the first minute after you plug in, some keyboards (Soul AT32) can let go of a key you hold perfectly still and not deep.

## Try this

1. Make two profiles that differ, for example Rapid Trigger at 0.1 mm and at 0.3 mm. Do the **Blind test**. "No clear difference" is a good answer too.
2. Press **Tell us how it went** after an install, also when it went well. That is how we learn which real keyboards work.
