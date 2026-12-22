# Smaller Hall effect brands (round 5)

Plain notes on DrunkDeer, Pulsar, WLMouse/Ying75, Slice75 and the other small
brands. Nothing here has been tried on a real keyboard. The program offers
none of these boards an install yet; they show up as "research" or "no" so
people know what they have.

## DrunkDeer

DrunkDeer sells two kinds of board under the same name.

- **A75, A75 Pro, A75 ISO, G60, G65, G75, G75 JP** (USB 352D:2382, 2383, 2384,
  2386, 2391; Mac mode 05AC:024F). These use a RongYuan RY7203 chip. Its
  flash-writing code (sent from the PC during an update) only uses the
  oldest ARM instruction set, so it is a Cortex-M0 class part; who makes the
  silicon is not known. Updates go through RongYuan's update tool: the
  keyboard restarts as "RY USB Adapter" (352D:1101) and takes an encrypted
  `.enc` file that the chip decrypts itself. Each file has its own key, so a
  Soul file can't be turned into something the chip will accept. Verdict:
  **no**. The only way back to stock is DrunkDeer's own updater.
- **A75 Ultra / A75 Master** (352D:2387) and **X60**. These use an NXP LPC55
  chip (the X60 file names the LPC55S28). DrunkDeer's updater calls NXP's
  `blhost` tool on the chip's built-in loader (1FC9:0021), writes a small
  `DualBankBoot.bin` at 0x0 and the app at 0x10000. The files are plain and
  not signed, and the stock files are public, so this route could be undone.
  Verdict: **later**. Soul has no LPC55 port yet; it also needs the key
  wiring and one USB recording of the command the app sends to drop into
  NXP's loader.
- Newer IDs from DrunkDeer's web driver (352D:238F, 2390, 2394, 23B3 to
  23B6 and 1A81:2094) are listed as research: the ID alone does not tell
  which chip is inside.
- "Keyboard 2.0" boards on VID 19F5 are a different maker's platform; chip not
  known.

## Pulsar PCMK HE

- **PCMK 2 HE TKL** (3710:2402) updates by showing a USB drive called
  `PULSARUF2` and taking a `.uf2` file. The chip and the UF2 family number
  are not known; Pulsar's download site was blocked here. One stock `.uf2`
  file would answer both. Research.
- **PCMK 3 HE 60** (3710:2404) and **PCMK 3 HE TKL** (3710:2502/2504) use
  SayoDevice firmware. SayoDevice boards elsewhere use WCH CH32V307, but this
  is not confirmed for Pulsar, and the TKL is sold as "Multi-MCU" (more than
  one chip). Research.

## Ying75 and Slice75

Both use the XS117 chip (HPMicro HPM5300 inside). Their web app speaks the
same "KB2" commands as the SparkLink loader Soul already knows. The stock file
runs at 0x80020000 with a 92-byte head; bytes 5A 5A A5 A5 sit at offset 4 and
a CRC-32 of the rest is stored in the head (0x1C by our reading; another note
says 0x18, so this needs checking). Not offered yet: we still need one USB
recording of a stock update.

## RongYuan boards from Akko, MonsGeek, Epomaker, Yunzii, Ajazz

Most of these are RY5088 boards and are already covered by the case-free
route. Round 5 added about fifty more dev_id numbers to
`app/ry_platforms.mjs` from two public catalogues. Boards built on YiChip
(yc3121, yc3123, yc500) are refused: Soul doesn't build for them.

## Sonix (AULA and others)

No new public stock files were found this round. Still wanted: AULA MINI60HE
MAX V1.53, F75 HE, AK820/AK980 Sonix, HE80, BOOM68, Alumix and Fantech ATOM
HE68 stock updaters.

## Others

IQUNIX, Lamzu, Higround, Varmilo, Machenike, Kzzi and Dareu: chip not found
in public sources. Meletrix Zoom65 V3 HE and BOOG75 use GTECH's two-chip
design (no). No Hall effect board found from Mountain or Leobog.
