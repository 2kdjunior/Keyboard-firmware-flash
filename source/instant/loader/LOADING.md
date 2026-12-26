# Loading the Soul Instant 68 over USB

**You only ever load one file, over one cable, into one processor: the talker.** The talker carries the readers' program inside it and writes it into the three readers by itself. You never pick a processor.

None of this has run on the real board yet. It was tested on a computer model of the board.

## First load (new board, before it goes in the case)

The BOOT button is on the underside, so do this with the board on the desk.

1. Get the file `soul-instant-first-load.bin`. It is exactly 256 KB.
2. Plug the USB cable into the PC only. Put the board on something that does not conduct, such as cardboard.
3. **Hold BOOT, plug the cable into the keyboard, wait two seconds, let go.** Use only the main USB socket, even if two are fitted.
4. Open Soul HE. It shows "Keyboard in recovery mode (Artery chip)".
5. Windows only, once per PC: press **Install the recovery driver**. Then unplug, and do step 3 again.
6. Press **Put a saved copy back…** and pick the file. Do not press "Save the whole chip": a new chip is empty, and Soul HE stops there.
7. Soul HE writes the file and reads it back to check it.
8. Unplug, wait five seconds, and plug in again **without** touching BOOT.
9. The first start takes about 2 seconds longer, because the talker is writing the three readers. Leave it plugged in. Later starts skip this.
10. Press every key once in Soul HE's key test. Then put the board in the case.

## Later updates (case closed)

1. In Soul HE, choose **Restart in recovery mode**. If the keyboard has stopped talking to Soul HE, use the key hold in the firmware notes.
2. Load the new file the same way. The 256 KB file also wipes your settings. To keep them, use the command line below with the small file.
3. If the new file has a new reader program, the next start takes about 2 seconds longer while the readers are written.

## Without Soul HE

`dfu-util` is a free command line tool. The BOOT step is the same. On Windows the driver from step 5 is needed too.

    dfu-util -d 2e3c:df11 -a 0 -s 0x08000000:leave -D soul-instant.bin

Never use `-a 1` or any other number after `-a`: that part of the chip holds its lock settings.

## When something goes wrong

Nothing here can lock you out. The talker's USB loader is burnt into the chip and cannot be wiped.

| What you see | What it means | What to do |
| --- | --- | --- |
| Nothing appears on the PC in step 4 | BOOT was not held while the power came on, or the cable only charges | Unplug, try again, then another cable and another USB port |
| Windows says "unknown device" | The driver is missing, or the crystal beside the talker is not running | Install the driver. If it stays, check the crystal's soldering |
| Soul HE says the check failed | The write was disturbed | Hold BOOT, plug in, load again |
| You unplugged during the load | The talker has half a program. Its first 2 KB check the rest before starting it, and go back to the USB loader when it is not whole | Plug in and load again, without BOOT. Only if nothing appears (the cable went in the first instant of the load, while those 2 KB were being written): hold BOOT, plug in, load again |
| You unplugged during the first start | A reader has half a program. It is built so that it cannot start like that | Plug in again. The talker writes it again |
| About a third of the keys are dead | One reader did not answer. Left, middle and right third are readers 1, 2 and 3 | Unplug and plug in: it tries again. If it stays, Soul HE's report gives the reason (table below) |
| No keys work, but the keyboard shows on the PC | No reader answers | The same. Look first at the shared wires `R-DIO` and `R-RST` |

What the talker reports for a reader:

| Report | Look at |
| --- | --- |
| no answer on the debug wires | That reader's supply, its soldering, `R-DIO` and its `CLK` pad |
| the debug wires are unreliable | A bad joint, or a solder bridge on those pads |
| did not stop at reset | `R-RST` |
| not an STM32G431 | The factory fitted another chip |
| chip is read protected | A used chip. It needs a debug probe to clear it |
| flash error, or read back different | Try again once. If it stays, that chip is faulty |

Last resort: every processor also has bare pads for a debug probe (a Raspberry Pi Pico is enough). See `docs/FIRMWARE.md`.

## Can five processors get mixed up?

No.

- **The PC sees one device.** Only a talker has USB. The readers cannot be reached from the PC at all.
- **All three readers get the same program.** Each learns its number from how its own legs 40 and 41 are wired. There is no wrong one to load.
- **Each reader has its own clock wire.** The other two ignore everything that is said to one of them.
- **Both talkers take the same file.** If the second one is ever fitted, load it through its own USB socket, with one cable plugged in at a time. Swapping them does no harm.
- **The talker writes a reader only when it is silent or has the wrong version.** A normal start writes nothing.
