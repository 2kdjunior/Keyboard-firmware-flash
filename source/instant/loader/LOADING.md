# Loading the Soul Instant 68 over USB

**One cable, one button in Soul HE.** The PC only ever loads one processor, the talker. The talker carries the readers' program inside it and writes it into the three readers by itself. You never pick a processor or a file.

None of this has run on the real board yet. It was tested on a computer model of the board.

## First load: on the desk, before the case

Do this with the bare board. Everything is within reach, and a bad joint is easy to fix. Keep it out of the case until every key works.

1. Put the board on something that does not conduct, such as cardboard. Use a USB socket on the back of the PC, not a hub without its own power.
2. **Hold BOOT, plug the cable into the keyboard, wait two seconds, let go.** There are two ways to hold BOOT:
   - the BOOT button on the underside, or
   - from above: the two bare pads under the **4** key. With that switch out, bridge them with metal tweezers.
3. Open Soul HE (2.29.0 or newer; older ones do not know this keyboard). It shows "Keyboard in recovery mode (Artery chip)".
4. Windows only, once per PC: press **Install the recovery driver** (the last button on that card). Then unplug, and do step 2 again.
5. **Keep your hands off the keys, with nothing lying on them.** The keyboard learns where each key rests when it starts.
6. Press **Load Soul Instant 68**. Soul HE checks that the chip is empty, writes it and reads it back. It takes about a minute. Ignore the two other buttons, "Save the whole chip" and "Install Soul AT32": they are for keyboards somebody bought.
7. **The keyboard now starts by itself for the first time. Do not unplug it for 10 seconds.** The talker is writing the three readers, which takes about 3 to 5 seconds. This is the one moment in which a power cut could do harm (see the table at the end). Later starts skip it.
8. If it has not come back when Soul HE says so, unplug it, wait five seconds, and plug it in without touching BOOT.
9. Soul HE says whether all four processors work. Press every key once in the key test. Then put the board in the case.

If the load stops half way, plug the keyboard in again and press **Finish loading Soul Instant 68**.

## Later updates: case closed

Soul HE offers the new version on the running keyboard. One press, no BOOT button, and your settings stay. If the readers have a new program too, the next start takes about 3 to 5 seconds longer. Leave it plugged in for 10 seconds after an update.

## If the keyboard runs but the PC does not see it

Try these in order. The first needs nothing opened.

1. **Hold Esc while you plug in.** The keyboard goes to its USB loader. This needs reader 1, which reads Esc.
2. Three starts in a row that crash also end in the USB loader, without any key.
3. **BOOT at plug-in**, as in step 2 above. With the case closed, pull the **4** keycap and switch and use the two pads. This always works, whatever program is in the chip.

## Three other ways in

For when the USB loader itself does not answer, for example because the crystal beside the talker is badly soldered. All pads are marked on the board.

| Way | Connect | Needs |
| --- | --- | --- |
| Debug probe (a Raspberry Pi Pico is enough) | `A-DIO`, `A-CLK`, `GND` | Works even with an empty chip and no crystal |
| USB-serial adapter, 3.3 V | its RX to `R-TX`, its TX to `R-RX`, `GND` | BOOT held at plug-in. Artery's ISP program. No crystal needed |
| A cut USB cable | white to `FS-DM`, green to `FS-DP`, black to `GND` | BOOT held at plug-in. The chip's second USB port, no crystal needed. Then Soul HE as usual |

For all three, power the board through its own USB socket, from a charger or the same PC. **Connect no other power wire:** not the probe's or adapter's 3.3 V to `3V3A`, and not the cut cable's red wire. Two supplies would work against each other.

## Without Soul HE

`dfu-util` is a free command line tool. The BOOT step is the same. On Windows the driver from step 4 is needed too.

    dfu-util -d 2e3c:df11 -a 0 -s 0x08000000:leave -D Soul-Instant-68-v0.1.0.bin

That is the only file you ever load, and it goes into the talker. **Never load `reader.bin` by hand.** It is the readers' program, the talker's file already holds it, and in the talker it does not run.

Never use `-a 1` or any other number after `-a`: that part of the chip holds its lock settings.

## When something goes wrong

The talker's USB loader is burnt into the chip and cannot be wiped, so a bad load can always be done again.

| What you see | What it means | What to do |
| --- | --- | --- |
| Nothing appears on the PC in step 3 | BOOT was not held while the power came on, or the cable only charges | Unplug, try again, then another cable and another USB port |
| Windows says "unknown device" | The driver is missing, or the crystal beside the talker is not running | Install the driver. If it stays, check the crystal's soldering, or use one of the three other ways |
| Soul HE says the check failed | The write was disturbed | Plug in again and press **Finish loading** |
| You unplugged during the load | The talker has half a program. Its first 2 KB check the rest before starting it, and go back to the USB loader when it is not whole | Plug in and press **Finish loading**. Only if nothing appears: hold BOOT and plug in |
| You unplugged during the first start | A reader has half a program. It cannot start like that | Plug in again and leave it. The talker writes it again. In a very unlucky moment (a few hundredths of a second for each reader) the cut hits the reader's own settings. The program is always in before they are written, so the talker should still get in and repair it. That part cannot be tried without the real chip |
| One key stays down, or feels dead, after plugging in | It was held, or something lay on it, while the keyboard started | Let everything go, wait two seconds. If it stays, unplug and plug in with nothing on the keys |
| About a third of the keys are dead | One reader did not answer. Left, middle and right third are readers 1, 2 and 3 | Unplug and plug in: it tries again. If it stays, Soul HE gives the reason (table below) |
| A third of the keys stop for a moment, then work again | A reader went silent and the talker restarted it | Nothing, if it is rare. Soul HE counts these |
| No keys work, but the keyboard shows on the PC | No reader answers | Unplug and plug in. If it stays, look at the shared wires `R-DIO` and `R-RST` |

What the talker reports for a reader:

| Report | Look at |
| --- | --- |
| no answer on the debug wires | That reader's supply, its soldering, `R-DIO` and its `CLK` pad |
| the debug wires are unreliable | A bad joint, or a solder bridge on those pads |
| did not stop at reset | `R-RST` |
| not an STM32G431 | The factory fitted another chip |
| chip is locked | A used chip, locked for good. Nothing can clear that: it has to be replaced. (An ordinary lock is cleared by the talker) |
| flash error, or read back different | Try again once. If it stays, that chip is faulty |

## Can the processors get mixed up?

No.

- **The PC sees one device.** Only a talker has USB. The readers cannot be reached from the PC at all.
- **All three readers get the same program.** Each learns its number from how its own legs 40 and 41 are wired. There is no wrong one to load.
- **Each reader has its own clock wire.** The other two ignore everything that is said to one of them.
- **Both talkers take the same file.** If the second one is ever fitted, load it through its own USB socket, with one cable plugged in at a time. Swapping them does no harm.
- **The talker writes a reader only when it is silent or has the wrong version.** A normal start writes nothing.
