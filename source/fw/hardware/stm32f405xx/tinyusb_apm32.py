# Soul's one change to its copy of TinyUSB 0.20.0's DWC2 device driver for
# the APM32F405 high-speed build (keyboard.json "_soul": {"usb_hs_phy": true},
# port header dwc2_apm32f4.h). build.py (patch_dwc2) applies it to the
# per-build copy only; nothing under deps/ changes. Each entry: (tag, file,
# old text, new text); every old text must occur exactly once, so a TinyUSB
# update that moves the code stops the build.
#
# The replaced line is TinyUSB's (MIT, Copyright (c) 2018, hathach
# (tinyusb.org)); this file is part of Soul (GPL-3, see fw/LICENSE).

FIXES = [
    # The turnaround time after the bus reset, by the speed the PC picked
    # (dwc2_enum_done in dwc2_apm32f4.h; TinyUSB leaves it as a TODO)
    ("soul-trdt", "dcd_dwc2.c",
     "  // TODO must update GUSBCFG_TRDT according to link speed\n",
     "  dwc2_enum_done(dwc2, speed); // Soul: turnaround time for the link speed\n"),
]
