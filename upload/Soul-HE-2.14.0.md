# Soul HE 2.14.0
Soul HE 2.14.0 for Windows: one .exe, nothing to install. **Soul now has builds for keyboards from other brands. None of them has been tried on a real keyboard yet.** The MAD68 HE Limited firmware is unchanged (2.09).

**New, no case opening (beta):**
- **Wooting 80HE**: through Wooting's own bootloader. Wootility puts the stock firmware back.
- **NuPhy Air75 HE**: through NuPhy's own update mode. NuPhy's updater puts the stock firmware back.
- **Keychron Q0-Q6, Q12, K2-K10 HE and Lemokey L1, P1-P3 HE** (35 layouts): through the chip's own update mode. The whole chip is saved twice first.
- **33 more MadLions boards** on the same route as the V2 boards: MAD68 R, MAD60/68 Pro, Light, MAG68, Z60/Z68, MAD63 HE, MAD60 HE RGB ISO and the Artery FIRE68 / NANO68 revisions. The stock file is checked first.
- **Any RongYuan Artery board** (Attack Shark, MonsGeek, Akko, ...) when you have the maker's update file. The program reads the stock firmware out of it and runs nothing in it.

**Universal key finder (Soul AT32 1.5):** it now also learns boards with shift-register or one-hot columns, a counter with no reset pin, and external converters.

**Safer:** RongYuan boards are now checked by their model number, so boards on other chips are refused. The program never sends anything to Razer keyboards. About 160 boards from other brands are listed, each with what it needs.

With Soul, the Wooting, NuPhy and Keychron boards work by cable only, with the lights off. Details: `source/docs/CHANGES-2.14.md`.

sha256: `9ef56e647378114d5f13d31ace42353f8bc5aca4a2120be540630fe4f8c8d8a5`

Not code-signed yet: Windows SmartScreen shows "Windows protected your PC", choose **More info -> Run anyway**.
