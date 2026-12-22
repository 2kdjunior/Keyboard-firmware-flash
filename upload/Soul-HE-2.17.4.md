Soul HE 2.17.4: MadLions update mode, answers matched like MadLions' own updater, plus an updater log

## What's changed

- **MadLions AT32 boards (MAD Light 60 HE and others):** answers from the keyboard's updater are now matched exactly as MadLions' own web updater does: only a report starting with AA counts, so a stray report can no longer throw every later answer off by one. It also waits 2 seconds after opening the updater and waits for the updater's answer to the last packet, like MadLions' page.
- **After every write, Soul HE checks what the keyboard came back as.** If it comes back in update mode instead of starting, Soul HE says so straight away, rather than waiting for something that won't come.
- **Updater log:** if a write fails or the keyboard comes back in update mode, Soul HE saves a log of every packet and answer to Documents\Soul HE\keyboard-info (updater-log-....txt) and opens it. Send that file to Soul.

## Files

- `Soul-HE-2.17.4.exe` sha256: `c01be4fc3756bf26ea6e361686ef66917359049e0e2f90ab3fb83eebe632438d`
