Soul HE 2.17.3: MAD Light 60 HE (and other older MadLions AT32 boards) no longer stuck in update mode

## What's fixed

- **Install without opening the case, MadLions AT32 boards:** Soul HE checked the updater's answers more strictly than MadLions' own updater does. It wanted every answer to repeat the command, which the MAD60 / MAD68 HE V2 updaters do but older ones (MAD Light 60 HE, 373B:2085, and likely the other pre-V2 boards) need not. So the install could stop right after the old firmware was erased, leaving the keyboard in update mode. Now Soul HE accepts exactly what MadLions' own updater accepts (the check byte at the end of every answer), and still stops on a wrong check byte, or when an updater that repeats the command stops doing so.
- If a write ever stops now, the message shows the updater's answer, so the cause can be read off it.

## Keyboard stuck in update mode?

Open Soul HE 2.17.3. The keyboard shows as "in MadLions' update mode". Press **Install a stock firmware file…** and choose the keyboard's stock file (or **Put the stock firmware back** if Soul HE saved it before). Then try Install Soul AT32 again.

## Files

- `Soul-HE-2.17.3.exe` sha256: `45ed1288f957f57bdbeeb624aaeba016c67e4c997ff670dfcd92bee6b26b3e14`
