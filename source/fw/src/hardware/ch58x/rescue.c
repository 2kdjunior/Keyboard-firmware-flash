/*
 * Soul CH58x safety net: so that a Soul that does not work on a board can be
 * replaced without opening the case. Whatever goes wrong, the keyboard ends
 * up in RongYuan's boot (3151:5057), where the PC writes Soul again or puts
 * the maker's stock program back.
 *
 *  - A start counts as failed until a PC has set the keyboard up over USB
 *    (TinyUSB "mounted"). The count lives in R8_GLOB_RESET_KEEP, which every
 *    reset but a power-on leaves alone (datasheet 4.1): high nibble 0xA0 as
 *    a mark, low nibble the count. A power-on starts from zero.
 *  - After CH58X_MAX_FAILED failed starts in a row: RongYuan's boot.
 *  - A PC that resets the bus (so it is there) but has not set the keyboard
 *    up CH58X_NO_MOUNT_MS later: a restart, which is the next failed start.
 *    With no PC at all (a charger, a PC that is off) nothing happens: Soul
 *    keeps running, it never erases itself for want of a PC.
 *  - A hang: the chip's 8-bit watchdog (131072 / F_CPU per count, about
 *    0.54 s at 62.4 MHz) restarts it, which is a failed start too. The
 *    SysTick interrupt (every 100 ms) feeds it only while the main loop has
 *    run in the last 4 s, so a long recalibration or finder scan goes
 *    through, a main loop stuck for 4 s does not, and a hang with
 *    interrupts off is caught in 0.54 s. The flash code, the ADC and the
 *    main loop feed it too.
 *  - A fault (startup.c) or Soul's error handler: RongYuan's boot at once.
 *
 * Going to the boot means: RongYuan's flag written (board.c,
 * ch58x_enter_ry_boot), then a software reset. The boot erases the program
 * as it starts, so from there a firmware has to be written.
 *
 * Not covered: a hang after the PC set the keyboard up that keeps feeding
 * the watchdog, a crash before board_init, a board whose USB pins never see
 * a bus reset. Those need the PB22 pad (WCH's ROM loader, case open).
 *
 * Unproven on a chip: whether RongYuan's boot leaves R8_GLOB_RESET_KEEP
 * alone (it runs between every reset and Soul). If it clears it, the count
 * never reaches the limit, and only faults and the leave command reach the
 * boot.
 *
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version. See <https://www.gnu.org/licenses/>.
 */

#include "hardware/hardware.h"

#include "ch58x.h"
#include "ch58x_board.h"
#include "tusb.h"

static bool rescue_mounted;
static uint32_t rescue_bus_at;
// The cycle count when the main loop last ran (0: watchdog not started)
static volatile uint32_t rescue_loop_at;
static volatile bool rescue_wdog;

void ch58x_rescue_tick(void) {
  if (rescue_wdog &&
      ch58x_cycles() - rescue_loop_at < (F_CPU / 1000u) * CH58X_LOOP_MAX_MS)
    R8_WDOG_COUNT = 0;
}

void ch58x_to_boot(void) {
  __disable_irq();
  // The count starts again with whatever gets written next
  R8_GLOB_RESET_KEEP = CH58X_KEEP_MAGIC;
  ch58x_enter_ry_boot();
  ch58x_reset();
}

void ch58x_rescue_start(void) {
  const uint8_t keep = R8_GLOB_RESET_KEEP;
  const uint8_t failed = (keep & 0xF0u) == CH58X_KEEP_MAGIC ? (keep & 0x0Fu) : 0;
  if (failed >= CH58X_MAX_FAILED)
    ch58x_to_boot();
  // This start is failed until a PC sets the keyboard up
  R8_GLOB_RESET_KEEP = (uint8_t)(CH58X_KEEP_MAGIC | (failed + 1u));
  // The watchdog resets the chip (a hang = one more failed start)
  rescue_loop_at = ch58x_cycles();
  rescue_wdog = true;
  R8_WDOG_COUNT = 0;
  CH58X_SAFE(R8_RST_WDOG_CTRL = RB_WDOG_RST_EN);
}

void ch58x_rescue_task(void) {
  rescue_loop_at = ch58x_cycles();
  if (rescue_mounted)
    return;
  if (tud_mounted()) {
    rescue_mounted = true;
    R8_GLOB_RESET_KEEP = CH58X_KEEP_MAGIC;
    return;
  }
  if (!ch58x_usb_bus_resets)
    return;
  const uint32_t now = timer_read();
  if (!rescue_bus_at)
    rescue_bus_at = now | 1u;
  else if (now - rescue_bus_at > CH58X_NO_MOUNT_MS)
    ch58x_reset();
}
