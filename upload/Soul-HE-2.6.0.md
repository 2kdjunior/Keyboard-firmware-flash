# Soul HE 2.6.0
Soul HE 2.6.0 for Windows: one .exe, nothing to install.

**New: auto-build for the other MadLions V1 keyboards** (MAD68 HE / RGB / Ultra, MAD60 HE family).
- Plug the keyboard in and press **Build Soul for this keyboard**. The program gets the keyboard's own stock firmware (from MadLions, or a file you pick), reads its wiring, lights and layout out of it, and checks every table against the others. If anything doesn't add up it says what and installs nothing.
- It then sets up the Soul firmware (2.05) for that keyboard and installs it. The stock file and the built file are kept in `Documents\Soul HE`.
- After the install, a **key test** asks you to press every key once (each turns green), and **Put the stock firmware back** restores the keyboard's own file in one press.
- A firmware file check now also says whether auto-build can use a file.

Also: Soul 68 HE firmware 2.05 for the MAD68 HE Limited (same features as 2.04, plus what the auto-build needs).

sha256: `2310b7f0f2dea55324924e709678e3be6c1b2668732762678249fd6df3f74bb5`

Not code-signed yet: Windows SmartScreen shows "Windows protected your PC", choose **More info -> Run anyway**.
Never run on Windows or a real keyboard yet. Auto-build was checked in a chip emulator with the MAD68 HE Limited's stock file and a made-up 66-key board.
