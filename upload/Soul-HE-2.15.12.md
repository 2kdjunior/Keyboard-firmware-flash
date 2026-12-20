# Soul HE 2.15.12
Soul HE 2.15.12 for Windows: one .exe, nothing to install. Everything in 2.15.11, plus Soul AT32 files 1.10.2:

**Works before Windows starts:** a keyboard running Soul AT32 now works in the BIOS and in the boot menu where you pick which Windows to start. Before, it kept restarting while the PC was still starting up (it was looking for the PC on its other USB port), so it only came on once Windows had loaded. Now a keyboard that has been set up stays on the USB port it was set up on and waits there for as long as the PC takes.

**BIOS key report:** when the BIOS or a boot menu asks for the simple keyboard report, it now gets exactly that, which some BIOSes need before they read any key. Nothing changes in Windows.

To get it on a RongYuan board (Attack Shark X68 HE and others): open Soul HE 2.15.12, press **Restart in update mode**, then **Install Soul AT32 again**, the same as the last update.

Tried on pretend boards and the real firmware in an emulator. Details: `source/docs/CHANGES-2.15.md`.

sha256: `d7797f285bfb3c7df1f1f7c0e68d810f0472add0213247c9635fef18cf914442`

Not code-signed yet: Windows SmartScreen shows "Windows protected your PC", choose **More info -> Run anyway**.
