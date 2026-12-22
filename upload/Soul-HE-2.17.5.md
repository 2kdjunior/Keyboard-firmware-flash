Soul HE 2.17.5: start-up test for MadLions AT32 boards that go back to update mode

## What's changed

- **Start-up test (MadLions AT32 boards, made for the MAD Light 60 HE):** a new button on the keyboard's card. Use it when Soul AT32 installs fine but the keyboard comes back in update mode. It installs a test copy of Soul AT32 and times what the keyboard does next, for up to a minute. That time says why it went back: MadLions' updater never started Soul, the image check failed, it crashed, it hung, and so on.
- **The test copy also starts more like the stock firmware does:** its first stack value and its start code are where MadLions' own firmware has them. If that was the problem, Soul simply starts, and the key finder comes next.
- **The log now has times:** when the keyboard left update mode and what came back, and how long it was away. The start-up test always saves its log to Documents\Soul HE\keyboard-info.
- The stock firmware goes back the same way as before, with one button.

Not tested on a real keyboard yet: checked with a simulated chip and pretend keyboards.

The program also carries the Echo Guard panel from the main branch. It needs keyboard firmware 2.11, which this version does not include.

## Files

- `Soul-HE-2.17.5.exe` sha256: `7dd84ce86c41cf9205c5d6957a91944b2c0c0f27aea1e9f6a803745c9d5d481e`
