/*
 * CH584 / CH585 code flash, written through the chip's flash controller
 * (R8_FLASH_CTRL / R8_FLASH_DATA, a serial-flash style command interface).
 * The command sequence (write enable 0x06, page program 0x02, 256-byte page
 * erase 0x81, status 0x05) follows ch32fun's extralibs/ch5xx_flash.h (MIT,
 * github.com/cnlohr/ch32fun); the code is Soul's own. While the controller
 * is in command mode the core cannot fetch from flash, so everything that
 * runs then is RAM code (CH58X_RAM_CODE, copied at start-up) and interrupts
 * are off.
 *
 * Erasing: 4 KB at a time, as sixteen 256-byte page erases (the command
 * ch32fun uses on these chips). Programming: whole 32-bit words, never
 * across a 256-byte page in one go.
 *
 * What Soul may write, and nothing else (checked here, not by the callers):
 *   - its own pages: the wiring block, the SOULWIRE page and the settings,
 *     at the top of the area the RongYuan boot rewrites (linker script,
 *     _ch58x_own_flash .. 0x60000);
 *   - the RongYuan flag page 0x4000-0x4FFF, only through
 *     ch58x_enter_ry_boot (board.c): the stock firmware writes the same
 *     page the same way to enter the boot.
 * Never the boot (0x0000-0x3FFF), never Soul's own code, never the area
 * above 0x60000 the stock firmware keeps for itself, never the data flash,
 * never the flash status register (its lock bits) or the chip's
 * configuration.
 *
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version. See <https://www.gnu.org/licenses/>.
 */

#include "hardware/hardware.h"

#include "ch58x.h"
#include "ch58x_board.h"

_Static_assert(FLASH_SECTOR_SIZE == 4096, "4 KB pages");
_Static_assert(FLASH_SIZE == CH58X_RY_APP_END, "Soul's pages end where the boot's area ends");

extern const uint8_t _ch58x_own_flash[]; // first own page (linker script)
#define FLASH_FIRST_OWN ((uint32_t)_ch58x_own_flash - FLASH_BASE)

//--------------------------------------------------------------------+
// The controller (RAM code)
//--------------------------------------------------------------------+

CH58X_RAM_CODE static void fc_idle(void) {
  while ((int8_t)R8_FLASH_CTRL < 0)
    ;
}

CH58X_RAM_CODE static void fc_begin(uint8_t cmd) {
  R8_FLASH_CTRL = 0;
  R8_FLASH_CTRL = 0x05;
  __asm volatile("nop\nnop");
  R8_FLASH_DATA = cmd;
  if (cmd == 0xFF) {
    fc_idle();
    R8_FLASH_DATA = cmd;
    fc_idle();
  }
}

CH58X_RAM_CODE static void fc_end(void) {
  fc_idle();
  R8_FLASH_CTRL = 0;
}

CH58X_RAM_CODE static void fc_out(uint8_t v) {
  fc_idle();
  R8_FLASH_DATA = v;
}

CH58X_RAM_CODE static uint8_t fc_in(void) {
  fc_idle();
  return R8_FLASH_DATA;
}

CH58X_RAM_CODE static void fc_open(void) {
  R8_SAFE_ACCESS_SIG = SAFE_ACCESS_SIG1;
  R8_SAFE_ACCESS_SIG = SAFE_ACCESS_SIG2;
  __asm volatile("nop\nnop");
  R8_GLOB_ROM_CFG = RB_ROM_CTRL_EN | RB_ROM_CODE_WE;
  R8_SAFE_ACCESS_SIG = SAFE_ACCESS_SIG0;
  R8_FLASH_CTRL = 0x04;
  fc_begin(0xFF);
  fc_end();
}

CH58X_RAM_CODE static void fc_close(void) {
  fc_end();
  R8_SAFE_ACCESS_SIG = SAFE_ACCESS_SIG1;
  R8_SAFE_ACCESS_SIG = SAFE_ACCESS_SIG2;
  __asm volatile("nop\nnop");
  R8_GLOB_ROM_CFG &= RB_ROM_CTRL_EN;
  R8_SAFE_ACCESS_SIG = SAFE_ACCESS_SIG0;
}

// Write enable, then a command with a 24-bit address
CH58X_RAM_CODE static void fc_addr(uint8_t cmd, uint32_t addr) {
  fc_begin(0x06);
  fc_end();
  fc_begin(cmd);
  fc_out((uint8_t)(addr >> 16));
  fc_out((uint8_t)(addr >> 8));
  fc_out((uint8_t)addr);
}

// Until the write-in-progress bit clears (bounded); false on a timeout
CH58X_RAM_CODE static bool fc_wait(void) {
  fc_end();
  for (uint32_t i = 0; i < 524288u; i++) {
    R8_WDOG_COUNT = 0; // a page erase can take 30 ms
    fc_begin(0x05);
    (void)fc_in();
    const uint8_t status = fc_in();
    fc_end();
    if (!(status & 0x01))
      return true;
  }
  return false;
}

CH58X_RAM_CODE static bool fc_erase4k(uint32_t addr) {
  fc_open();
  bool ok = true;
  for (uint32_t p = 0; p < 16 && ok; p++) {
    fc_addr(0x81, addr + p * 256u);
    ok = fc_wait();
  }
  fc_close();
  return ok;
}

// `words` words from `src` (RAM) to `addr`, one 256-byte page at most
CH58X_RAM_CODE static bool fc_program(uint32_t addr, const uint32_t *src,
                                      uint32_t words) {
  fc_open();
  fc_addr(0x02, addr);
  for (uint32_t i = 0; i < words; i++) {
    R32_FLASH_DATA = src[i];
    for (uint32_t b = 0; b < 4; b++) {
      fc_idle();
      R8_FLASH_CTRL = 0x15;
    }
  }
  const bool ok = fc_wait();
  fc_close();
  return ok;
}

//--------------------------------------------------------------------+
// What may be written
//--------------------------------------------------------------------+

static bool flash_allowed(uint32_t addr, uint32_t bytes) {
  if (addr + bytes < addr)
    return false;
  if (addr >= FLASH_FIRST_OWN && addr + bytes <= CH58X_RY_APP_END)
    return true;
  return addr >= CH58X_RY_FLAG_PAGE && addr + bytes <= CH58X_RY_APP;
}

bool ch58x_flash_erase4k(uint32_t addr) {
  if ((addr & 0xFFFu) || !flash_allowed(addr, 4096))
    return false;
  ch58x_watchdog_feed();
  const uint32_t irq = ch58x_irq_save();
  const bool ok = fc_erase4k(addr);
  ch58x_irq_restore(irq);
  ch58x_watchdog_feed();
  if (!ok)
    return false;
  const volatile uint32_t *p = (const volatile uint32_t *)(FLASH_BASE + addr);
  for (uint32_t i = 0; i < 1024; i++)
    if (p[i] != 0xFFFFFFFFu)
      return false;
  return true;
}

bool ch58x_flash_program(uint32_t addr, const void *data, uint32_t len) {
  if ((addr & 3u) || (len & 3u) || !flash_allowed(addr, len))
    return false;
  // A RAM copy one page at a time: the source may be in flash, which the
  // RAM code cannot read while the controller is busy
  static uint32_t page[64];
  const uint8_t *src = data;
  uint32_t done = 0;
  while (done < len) {
    uint32_t n = 256u - ((addr + done) & 255u);
    if (n > len - done)
      n = len - done;
    memcpy(page, src + done, n);
    ch58x_watchdog_feed();
    const uint32_t irq = ch58x_irq_save();
    const bool ok = fc_program(addr + done, page, n / 4);
    ch58x_irq_restore(irq);
    if (!ok || memcmp((const void *)(FLASH_BASE + addr + done), page, n))
      return false;
    done += n;
  }
  return true;
}

//--------------------------------------------------------------------+
// Flash API (src/flash.c, the wear-levelling store): offsets from 0
//--------------------------------------------------------------------+

void flash_init(void) {}

bool flash_erase(uint32_t sector) {
  if (sector >= FLASH_NUM_SECTORS)
    return false;
  const uint32_t addr = sector * FLASH_SECTOR_SIZE;
  return addr >= FLASH_FIRST_OWN && ch58x_flash_erase4k(addr);
}

bool flash_read(uint32_t addr, void *buf, uint32_t len) {
  if (addr > FLASH_SIZE || len > (FLASH_SIZE - addr) / 4)
    return false;
  memcpy(buf, (const void *)(FLASH_BASE + addr), len * 4);
  return true;
}

bool flash_write(uint32_t addr, const void *buf, uint32_t len) {
  return addr <= FLASH_SIZE && len <= (FLASH_SIZE - addr) / 4 &&
         addr >= FLASH_FIRST_OWN && ch58x_flash_program(addr, buf, len * 4);
}
