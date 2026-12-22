# Wooting's TinyUSB fixes for the GD32F4 USBHS core, re-applied to TinyUSB
# 0.20.0's DWC2 device driver. build.py (patch_dwc2) applies them to its
# per-build copy of dcd_dwc2.c for the gd32f4xx driver only; no other target
# and nothing under deps/ is changed.
#
# Source: https://github.com/WootingKb/tinyusb, branch feature/gd32f4-improved,
# at c66f00e3c5ed90498ff16b60879f94bd0aa64782 (Wooting's fork of TinyUSB; it
# forked from upstream d23c9b7cd681, between TinyUSB 0.13.0 and 0.14.0, so
# its files cannot be copied over 0.20.0: each fix below is the same change
# rewritten for 0.20.0's code, with the Wooting commit it comes from).
# One more fix comes from the same repository's branch
# fix/80he-debugging-deadlock (commit 9e908e6519607d5e, not merged into
# feature/gd32f4-improved; same licence).
#
# Checked again 2026-12-19 against every Wooting GD32F4 fix named for the
# 80HE (docs/WOOTING.md "TinyUSB fixes"):
#   out-of-order receive  7c2565e42  ported below
#   wrong STALL           058624043  ported below
#   IN/OUT livelock       173b3f87d  already in 0.20.0: handle_ep_irq writes
#                                    back every DIEPINTn/DOEPINTn flag it read
#                                    (handled or not) before it acts, and the
#                                    RXFLVL loop tests GINTSTS. Wooting's
#                                    "write back after handling" would also
#                                    wipe a flag that arrived meanwhile, so it
#                                    is not copied. Checked in the emulator.
#   80HE MMIS deadlock    9e908e651  ported below
#   fallback SOF          a7c8b8c91  ported below (with db2002e4b)
#   HID OUT re-arm        106d433ac  already in 0.20.0: hidd_xfer_cb re-arms
#                                    the OUT endpoint after a failed transfer
#                                    too. Checked in the emulator.
#                         6a2de82ae  (OUT re-arm on demand) not ported: it
#                                    changes tud_hid_set_report_cb's return
#                                    type for every target, and Soul handles
#                                    each OUT report at once.
#
# Checked again 2026-12-22 against the rest of feature/gd32f4-improved; none
# needs a port:
#   SOF flag clear        c66f00e3c  already in 0.20.0 (it clears GINTSTS)
#   HID instance bounds   e90a40975  Soul only passes valid instances
#   TX FIFO flushes       0bd4978c2, c2ca503ed, 4e5b66f67  already in 0.20.0:
#                                    every TX FIFO is flushed at bus reset and
#                                    in dcd_edpt_close_all before re-opening
#   ULPI turnaround       83bc77074  already in 0.20.0 (TRDT 9 for an 8-bit
#                                    PHY). Checked in the emulator.
#   configuration reset   bff9440d9, 05a34347e, 60560925f  (usbd.c) covered
#                                    by 0.20.0 closing all endpoints before a
#                                    new configuration
# GCCFG: the fork touches only PWRON for the ULPI PHY and leaves VBUSIG
# (bit 21) clear; dwc2_gd32f4.h now does the same (Soul 2.12).
# The branch's LICENSE is TinyUSB's MIT licence, identical to 0.20.0's:
#
#   The MIT License (MIT)
#
#   Copyright (c) 2018, hathach (tinyusb.org)
#
#   Permission is hereby granted, free of charge, to any person obtaining a copy
#   of this software and associated documentation files (the "Software"), to deal
#   in the Software without restriction, including without limitation the rights
#   to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
#   copies of the Software, and to permit persons to whom the Software is
#   furnished to do so, subject to the following conditions:
#
#   The above copyright notice and this permission notice shall be included in
#   all copies or substantial portions of the Software.
#
#   THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
#   IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
#   FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
#   AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
#   LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
#   OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
#   THE SOFTWARE.
#
# The text that replaces TinyUSB's below is under that same MIT licence (it is
# TinyUSB code, changed the way Wooting changed it). This file as a whole is
# part of Soul (GPL-3, see fw/LICENSE).
#
# Each entry: (Wooting commit, file, old text, new text). build.py requires
# every old text to occur exactly once, so a TinyUSB update that moves the
# code stops the build instead of silently dropping a fix. The list of
# Wooting's commits and why the others are not here: docs/research/any-keyboard/wooting.md
# ("TinyUSB fixes from Wooting").

SOURCE = "WootingKb/tinyusb feature/gd32f4-improved @ c66f00e3c5ed + fix/80he-debugging-deadlock @ 9e908e651"

# Largest packet the shared RX FIFO is sized for at bus reset (bytes).
# Wooting's driver sizes it for a 512-byte high-speed packet whatever the
# endpoints are (calc_rx_ff_size(512) = 283 words); 0.20.0 starts from EP0's
# 64 bytes (60 words) and grows it per OUT endpoint. Soul's OUT endpoints are
# 64 bytes, so both work; this keeps the layout Wooting runs on the 80HE:
# GRXFSIZ 284 words (0.20.0's formula), then EP0 IN 16 words at 1008, the
# other IN FIFOs 16 words each below it, of 1024 words (4 KB) in all.
RX_FIFO_PACKET = 512

FIXES = [
    # 058624043 "Fixes a bug where non-control endpoint might get incorrectly
    # STALLed": with DCFG.NZLSOHSK set, a GD32F4 that NAKed the status OUT of
    # a control transfer once can take the next OUT on another endpoint for
    # EP0's status stage and STALL it (a stuck raw-HID / XInput endpoint, or
    # keys that stop until replug). Wooting leaves the bit clear on GD32F4.
    ("058624043", "dcd_dwc2.c",
     "  dcfg |= DCFG_NZLSOHSK; // send STALL back and discard if host send non-zlp during control status\n",
     "  // Wooting 058624043: DCFG_NZLSOHSK stays clear on GD32F4. Its USBHS can\n"
     "  // mistake an OUT on a non-control endpoint for EP0's status stage and\n"
     "  // STALL it (hardware bug).\n"),

    # 7c2565e42 "Fix receiving out of order bug": an OUT completion (XFRC) and
    # a SETUP (STUP) on EP0 seen in the same interrupt were handled SETUP
    # first. An OUT cannot follow a SETUP that closely, so the OUT is the
    # older one: report it first. (0.20.0 returned after the SETUP and lost
    # the OUT completion instead.)
    ("7c2565e42", "dcd_dwc2.c",
     """static void handle_epout_slave(uint8_t rhport, uint8_t epnum, dwc2_doepint_t doepint_bm) {
  if (doepint_bm.setup_phase_done) {
    // Cleanup previous pending EP0 IN transfer if any
    dwc2_dep_t* epin0 = &DWC2_REG(rhport)->epin[0];
    if (edpt_is_enabled(epin0)) {
      edpt_disable(rhport, 0x80, false);
    }
    dcd_event_setup_received(rhport, _dcd_usbbuf.setup_packet, true);
    return;
  }

  // Normal OUT transfer complete
  if (doepint_bm.xfer_complete) {""",
     """static void handle_epout_slave(uint8_t rhport, uint8_t epnum, dwc2_doepint_t doepint_bm) {
  // Wooting 7c2565e42: the OUT completion first, then the SETUP (below)
  if (doepint_bm.xfer_complete) {"""),
    ("7c2565e42", "dcd_dwc2.c",
     """        dcd_event_xfer_complete(rhport, epnum, xfer->total_len, XFER_RESULT_SUCCESS, true);
      }
    }
  }
}

static void handle_epin_slave(""",
     """        dcd_event_xfer_complete(rhport, epnum, xfer->total_len, XFER_RESULT_SUCCESS, true);
      }
    }
  }

  if (doepint_bm.setup_phase_done) {
    // Cleanup previous pending EP0 IN transfer if any
    dwc2_dep_t* epin0 = &DWC2_REG(rhport)->epin[0];
    if (edpt_is_enabled(epin0)) {
      edpt_disable(rhport, 0x80, false);
    }
    dcd_event_setup_received(rhport, _dcd_usbbuf.setup_packet, true);
  }
}

static void handle_epin_slave("""),

    # 3bf09cc8c "Fix missing start of USB reset": tell the stack at the start
    # of a bus reset (USBRST), not only at its end (ENUMDNE). A reset held
    # long otherwise leaves the stack thinking it is still configured while
    # the core has dropped every endpoint, and reports queue up on them.
    ("3bf09cc8c", "dcd_dwc2.c",
     """    usbd_spin_lock(true);
    handle_bus_reset(rhport);
    usbd_spin_unlock(true);
  }
""",
     """    usbd_spin_lock(true);
    handle_bus_reset(rhport);
    usbd_spin_unlock(true);

    // Wooting 3bf09cc8c: the stack drops the configuration now; the speed
    // follows at ENUMDNE
    dcd_event_bus_reset(rhport, TUSB_SPEED_INVALID, true);
  }
"""),

    # db2002e4b "Fix bad wakeup event" + a7c8b8c91 "Enable fallback SOF on
    # DWC2": a wake-up interrupt no longer reports RESUME by itself; it turns
    # on the start-of-frame interrupt, and the first SOF (the bus really
    # running again) ends the suspend (usbd does that on any SOF while
    # suspended, and the SOF interrupt switches itself off again). A wake-up
    # signal the port does not lift, or a suspend racing it, can no longer
    # leave the keyboard "awake" on a sleeping bus (no remote wake-up) or
    # asleep on a running one (no reports).
    ("db2002e4b+a7c8b8c91", "dcd_dwc2.c",
     """    dwc2->gintsts = GINTSTS_WKUINT;
    dwc2->gintmsk |= GINTMSK_USBSUSPM;
    dcd_event_bus_signal(rhport, DCD_EVENT_RESUME, true);
""",
     """    dwc2->gintsts = GINTSTS_WKUINT;
    dwc2->gintmsk |= GINTMSK_USBSUSPM;
    // Wooting db2002e4b + a7c8b8c91: resume on the first SOF, not here
    dwc2->gintsts = GINTSTS_SOF;
    dwc2->gintmsk |= GINTMSK_SOFM;
"""),

    # 9e908e651 "Fix deadlock due to MMIS interrupt while debugging 80HE"
    # (branch fix/80he-debugging-deadlock, 2024-10-28): a mode mismatch
    # (GINTSTS.MMIS, set when anything touches the host-mode registers while
    # the core is a device, e.g. a debugger's register view) was never
    # cleared, so the USBHS interrupt fired again and again and the 80HE
    # hung. Wooting clears it first thing in the handler. 0.20.0 does not
    # unmask MMIS (dcd_init starts GINTMSK from 0), so it cannot fire here
    # as it did in Wooting's fork; Soul clears the raw flag anyway, masked
    # or not, so a mismatch can never be left pending (one register write).
    ("9e908e651", "dcd_dwc2.c",
     """  const uint32_t gintmask = dwc2->gintmsk;
  const uint32_t gintsts = dwc2->gintsts & gintmask;
""",
     """  // Wooting 9e908e651: a mode mismatch is cleared at once, never left pending
  if (dwc2->gintsts & GINTSTS_MMIS) {
    dwc2->gintsts = GINTSTS_MMIS;
  }
  const uint32_t gintmask = dwc2->gintmsk;
  const uint32_t gintsts = dwc2->gintsts & gintmask;
"""),

    # FIFO layout (see RX_FIFO_PACKET)
    ("fifo", "dcd_dwc2.c",
     "  dwc2->grxfsiz = calc_device_grxfsiz(CFG_TUD_ENDPOINT0_SIZE, dwc2_controller->ep_count);\n",
     f"  // Wooting's RX FIFO depth: room for {RX_FIFO_PACKET}-byte packets from the start\n"
     f"  dwc2->grxfsiz = calc_device_grxfsiz({RX_FIFO_PACKET}, dwc2_controller->ep_count);\n"),
]
