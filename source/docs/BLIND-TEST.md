# Blind test

Key Print, Practice. Which of two profiles is better **for you**, found out without telling you which one is on.
Program only (`app/blindtest.mjs`). Needs Soul firmware 2.08 (select profile, 0xB0) and two profiles that differ.
Nothing happens until Start is pressed.

**Never tried by a person on a real keyboard yet.** Everything below comes from made-up players and the pretend keyboard.

## Try it without a keyboard

Open Soul HE (or `app/run.bat` / `python3 app/run.py`), press **Look around with a pretend keyboard**, then Key Print, Practice. **See an example** shows a
result from a made-up player and says so. For a whole test, change something on profile 2 first: two profiles with the
same settings are refused.

## What happens

1. Pick two profiles, press Start, press your keys for left and right (any layout, any two keys).
2. Two rounds to warm up, one on each profile, not counted.
3. 16 pairs of rounds, about 5 minutes. Each pair has both profiles once, in an order tossed by chance. A round: rest the
   fingers 1.5 s, 16 presses back and forth as fast as you can, hold the last one 1.2 s. After each pair: which felt better?
4. The answer: speed per switch, slips, your pick, and one line on top. **Use profile N** puts it on. One more set can be added.

Counted per round: the time for 15 switches, and slips (a press while resting, the same key twice in a row, any other key,
a hold that drops). A press the profile missed shows as the same key twice, or as time lost. It cannot tell your mistake
from the keyboard's: both profiles get the same treatment, so only the difference between them means something.

## What it does to the keyboard

Only selects profiles. The keyboard notes the selected profile in its flash each time, as it does for the profile key: at
most 34 small notes a set. It goes back to the profile that was on after a test, on Stop, during a pause, and at the next
connect if the cable came out or the program was closed. It refuses to start with unsaved changes or with Switch by
game on. Saves and profile changes on the page wait until the window closes.

It hears keys only while its window is open, keeps a time and slip counts per round, and stores no result anywhere.

## How sure it is

- If two profiles are the same to you, each pair's difference is as likely + as -, because a coin chose the order. The
  sign-flip test needs nothing else: no bell curve, and getting better or tired along the way favours neither.
- Three questions and at most two looks share a 5% chance of a false "clear" (0.83% each).
- "Most likely under N ms" is the 99.2% range from the same test.
- "Clear" on one thing while leaning the other way (p < 0.05) on another is called a trade, not a win.

Made-up players, 12 ms from round to round (a guess, a real person may differ), getting 25 ms better during the test
(`tests/blindtest_check.mjs`):

| | Result |
|---|---|
| Same profile twice, two sets | "clear" in 3.1% of 1,000 tests (promise: under 5%) |
| Playing one profile, then the other, as people do now | second looks over 5 ms quicker in 90%, though they are the same |
| 10 ms per switch better | found in 33% after one set, 68% after two |
| 15 ms | 69%, 98% |
| 20 ms | 92%, 100% |
| The wrong way round | never in 250 tests at each size |

The first version had 12 pairs and longer rounds. It found 20 ms in only 71% of tests and missed its own target of 80%,
so it became 16 shorter pairs.

**What it can't find:** a few milliseconds. Changes such as 0.10 mm against 0.15 mm will usually read "No clear difference",
with how much could still be hiding. That is an answer too: the safer one costs you nothing this test could see.

## Limits

- **Key lights gave the profile away.** Soul lights the number of the new profile for a second after a change. From Soul 2.17
  and Soul AT32 1.20.0 it stays dark in this test (`in[2] = 1` with 0xB0). On older firmware with lights the program says to
  cover the 1 to 4 keys.
- Very different profiles can be felt, so the last question asks if you could tell. If so, the result says the pick was not blind.
- Both profiles must send the same two keys for left and right.
- It measures this drill, not a match. Lowest point mode goes on learning during the test, as in any other use.

## Has this been done?

Searched 2026-12-27, mostly search summaries, few pages could be opened. No blind test of actuation or Rapid Trigger was
found from a keyboard maker, reviewer or paper, and no keyboard program that compares two of your own profiles blind.
That is not proof that none exists. Closest:

| What | Same | Different |
|---|---|---|
| [Latency Split Test](https://www.xbitlabs.com/?p=23941) | you judge two conditions yourself | screen latency, no keyboard |
| [Sensitivity Randomizer](https://github.com/Whisperrr/SensitivityRandomizer) | changes a setting behind your back | mouse, for training; says nothing about which is better |
| [Dell, US 9,690,389](https://patents.google.com/patent/US9690389) | sets key force from how you type | no comparison, not blind (claims not read) |
| Settings cost and Key Print (in Soul HE) | advice from your own presses | they work out what a setting should cost; this measures what it did |

## Checks

`node app/tests/blindtest_check.mjs` (30 s) and `node app/tests/blindtest_ui.cjs` (about 3 minutes, whole tests on a fast clock).

## Before it is called done

1. A person does a test on a real keyboard: do the instructions make sense, and is 5 minutes too long?
2. The same profile twice (change one key you don't use): it should say "No clear difference".
3. 0.1 mm against 2.0 mm: it should find something.
4. Read the real round-to-round spread; the table above rests on a guess of 12 ms.
5. With the 1 to 4 keys covered, can you still tell when it switches?
