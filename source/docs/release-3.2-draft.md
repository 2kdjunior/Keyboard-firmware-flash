# Soul HE 3.2.0: less delay on every key

**Read this first:** all numbers come from a simulation on a PC. This firmware has not run on a real keyboard yet. If you play a match tonight, wait.

## What's new

- **Keys let go and press again sooner.** Rapid Trigger 0.1 mm, average delay in the simulation, before the wait for your PC:

| | Let-go | Press again |
|---|---|---|
| MAD Light 60 HE | 0.07 -> about 0 ms | 0.14 -> 0.03 ms |
| MAD68 HE Limited | 0.21 -> 0.02 ms | 0.52 -> 0.02 ms |
| Attack Shark X68 HE | 0.45 -> 0.17 ms | 0.91 -> 0.19 ms |
| Keychron Q1 HE | 0.33 -> 0.03 ms | 0.73 -> 0.02 ms |

(TODO-LEAD: final numbers.)

- **Always reading on more keyboards.** A key you press is read again and again. New on the MAD68 HE Limited, the other older MadLions boards, and most Keychron and Lemokey boards.
- **Intent Trigger decides sooner** on a fast press, and fires less on touches you didn't mean. (TODO-LEAD: check against the final numbers.)
- **8000 Hz in one press.** The MAD68 HE Limited starts at 1000 Hz. Soul HE now offers 8000 Hz. It goes back by itself if your PC can't keep up.

## Try this

1. Open Soul HE and press **Update now**. Your settings stay.
2. MAD68 HE Limited: press **Use 8000 Hz**. Keep your hands off the keys until it is back.
3. **Settings**, **Keyboard speed**: press **Measure** and type for 4 seconds.

**A key presses by itself?** Turn **Always reading** off in Settings, Keyboard speed, and see if it stops. Then tell us, with your keyboard's name.
