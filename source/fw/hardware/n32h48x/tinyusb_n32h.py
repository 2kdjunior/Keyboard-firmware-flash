# Soul's fixes for the Nations N32H48x USB_HS core, applied to TinyUSB
# 0.20.0's DWC2 driver. build.py (patch_dwc2) applies them to its per-build
# copy of dwc2_common.c for the n32h48x driver only; nothing under deps/ is
# changed.
#
# Core reset: TinyUSB picks how to wait for the end of a core soft reset
# from the core's version number and waits for ever. Which version this core
# reports is not known (no one has published its GSNPSID). open-magger60
# (Apache-2.0, port/n32h48x/usb_hs.c core_reset, proven on a Magger60 HE)
# waits for the "reset done" bit (bit 29) and then clears CSRST, with a
# bound on every wait. The fix below waits until either the reset bit has
# cleared itself (cores before 4.20a) or "reset done" is set (4.20a and
# later), with a bound, then clears CSRST and the done flag: right for both
# kinds. A wait that runs out does not hang the keyboard (the maker's
# watchdog would then reset it into Soul's rescue count).
#
# Written for Soul; replaces TinyUSB code (MIT, Copyright (c) 2024 Ha Thach,
# tinyusb.org).

FIXES = [
    ("soul-n32h-reset", "dwc2_common.c",
     """  // The software must check that bit 31 in this register is set to 1 (AHB Master is Idle) before starting any operation
  while (!(dwc2->grstctl & GRSTCTL_AHBIDL)) {
  }

  // load gsnpsid (it is not readable after reset is asserted)
  const uint32_t gsnpsid = DWC2_GSNPSID(dwc2);

  // reset core
  dwc2->grstctl |= GRSTCTL_CSRST;

  if ((gsnpsid & DWC2_CORE_REV_MASK) < (DWC2_CORE_REV_4_20a & DWC2_CORE_REV_MASK)) {
    // prior v4.20a: CSRST is self-clearing and the core clears this bit after all the necessary logic is reset in
    // the core, which can take several clocks, depending on the current state of the core. Once this bit has been
    // cleared, the software must wait at least 3 PHY clocks before accessing the PHY domain (synchronization delay).
    while (dwc2->grstctl & GRSTCTL_CSRST) {}
  } else {
    // From v4.20a: CSRST bit is write only. The application must clear this bit after checking the bit 29 of this
    // register i.e Core Soft Reset Done CSRT_DONE (w1c)
    while (!(dwc2->grstctl & GRSTCTL_CSRST_DONE)) {}
    dwc2->grstctl = (dwc2->grstctl & ~GRSTCTL_CSRST) | GRSTCTL_CSRST_DONE;
  }

  while (!(dwc2->grstctl & GRSTCTL_AHBIDL)) {} // wait for AHB master IDLE
""",
     """  // Soul N32H48x (fw/hardware/n32h48x/tinyusb_n32h.py): every wait bounded,
  // and the end of the reset taken from either kind of core
  uint32_t n32h_guard = 2000000u;
  while (!(dwc2->grstctl & GRSTCTL_AHBIDL) && --n32h_guard) {
  }
  dwc2->grstctl |= GRSTCTL_CSRST;
  n32h_guard = 2000000u;
  while ((dwc2->grstctl & (GRSTCTL_CSRST | GRSTCTL_CSRST_DONE)) == GRSTCTL_CSRST && --n32h_guard) {
  }
  dwc2->grstctl = (dwc2->grstctl & ~GRSTCTL_CSRST) | GRSTCTL_CSRST_DONE;
  n32h_guard = 2000000u;
  while (!(dwc2->grstctl & GRSTCTL_AHBIDL) && --n32h_guard) {
  }
"""),
]
