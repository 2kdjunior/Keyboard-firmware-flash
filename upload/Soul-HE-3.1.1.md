# Soul HE 3.1.1: fixes keys that read as held after a firmware load

**For the Attack Shark X68 HE, the MAD Light 60 HE and other keyboards on Soul AT32.** After a start or a firmware load, every key could read about 2 mm down and stay there.

**Read this first:** the fault was reproduced and fixed on a pretend keyboard. It has not run on a real one yet.

## What's fixed

- **All keys held about 2 mm down.** The keyboard measures where your keys rest in its first half second. If all sensors moved after that, for example when the lights came on, it never noticed. Now it notices within a moment and sets every key back to 0 by itself. A key you are really holding stays held.
- **Keys slowly drifting** over hours of standing still.

Presses are as fast as before.

## Try this

1. Open Soul HE and press **Update**.
2. Leave the keys alone for half a minute with the lights on.
3. Look at the keys in Soul HE. Every key should read 0.

If some keys still don't, tell us which ones and how deep they read.

**MAD68 HE Limited and Keychron:** your firmware stays the same, so there is nothing to update.
