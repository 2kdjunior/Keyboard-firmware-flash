Soul HE 2.17.6: Soul AT32 waits for slow USB crystals (MAD Light 60 HE going back to update mode)

## What's changed

- **Soul AT32 1.11.1 for MadLions AT32 boards.** On the MAD Light 60 HE the start-up test showed that MadLions' updater does start Soul, and that Soul then freezes until its own watchdog sends it back to update mode. The likely cause: Soul gave the crystal that clocks USB only about 2 milliseconds to start, which some crystals need more than, and then waited for USB forever. It now waits up to a second.
- **If the crystal never starts, Soul goes back to update mode straight away** instead of freezing.
- **A way back if Soul runs but USB doesn't work:** on a MadLions board that hasn't been through the key finder yet, Soul goes back to update mode if no PC sets it up within 20 seconds.
- **The start-up test now says where Soul froze** (clocks, settings, key sensors, USB, main loop), or that it's running and the PC never saw it. It can take up to a minute and a half.

Checked with a simulated chip and pretend keyboards. Not tested on a real keyboard yet.

## Files

- `Soul-HE-2.17.6.exe` sha256: `8ebb8aa6b0b8d032bdbd15f2b845db8b6cccd15268879303a8aab3e880f3709c`
