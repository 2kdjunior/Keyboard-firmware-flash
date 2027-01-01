/*
 * CH32V30x flash: 4 KB pages erased and written in the standard mode
 * (page erase, half-word programming), the core's interrupts off for each
 * step (the flash stalls the core meanwhile). Erased flash reads 0xE339
 * per half-word on these chips, not 0xFFFF (FLASH_EMPTY_VAL, drivers.py).
 *
 * Soul CH32V only ever writes its own pages: the wiring block and SOULWIRE
 * pages and the settings above them (linker script). Never the code, a
 * maker's bootloader or the maker's data, never the option bytes.
 *
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version. See <https://www.gnu.org/licenses/>.
 */

#include "hardware/hardware.h"

#include "ch32v30x.h"
#include "ch32v_board.h"

_Static_assert(FLASH_SECTOR_SIZE == CH32_FLASH_PAGE, "4 KB pages");

extern const uint8_t _ch32_own_flash[]; // first own page (linker script)
#define FLASH_FIRST_OWN ((uint32_t)_ch32_own_flash - FLASH_BASE)

void flash_init(void) {}

static bool flash_wait(void) {
  // Erase ~ tens of ms, half-word ~ tens of us: generous bound
  for (uint32_t i = 0; i < 20000000; i++)
    if (!(FLASH->STATR & FLASH_STATR_BSY))
      return !(FLASH->STATR & FLASH_STATR_WRPRTERR);
  return false;
}

static void flash_unlock(void) {
  if (FLASH->CTLR & FLASH_CTLR_LOCK) {
    FLASH->KEYR = FLASH_KEY1;
    FLASH->KEYR = FLASH_KEY2;
  }
  FLASH->STATR = FLASH_STATR_EOP | FLASH_STATR_WRPRTERR;
}

static void flash_lock(void) { FLASH->CTLR |= FLASH_CTLR_LOCK; }

static bool flash_own(uint32_t addr, uint32_t bytes) {
  return addr >= FLASH_FIRST_OWN && addr <= FLASH_SIZE &&
         bytes <= FLASH_SIZE - addr;
}

bool flash_erase(uint32_t sector) {
  if (sector >= FLASH_NUM_SECTORS ||
      !flash_own(sector * FLASH_SECTOR_SIZE, FLASH_SECTOR_SIZE))
    return false;
  ch32_watchdog_feed();
  const uint32_t irq = ch32_irq_save();
  flash_unlock();
  bool ok = flash_wait();
  if (ok) {
    FLASH->CTLR |= FLASH_CTLR_PER;
    FLASH->ADDR = FLASH_BASE + sector * FLASH_SECTOR_SIZE;
    FLASH->CTLR |= FLASH_CTLR_STRT;
    ok = flash_wait();
    FLASH->CTLR &= ~FLASH_CTLR_PER;
  }
  flash_lock();
  ch32_irq_restore(irq);
  ch32_watchdog_feed();
  return ok;
}

bool flash_read(uint32_t addr, void *buf, uint32_t len) {
  if (addr > FLASH_SIZE || len > (FLASH_SIZE - addr) / 4)
    return false;
  memcpy(buf, (const void *)(FLASH_BASE + addr), len * 4);
  return true;
}

bool flash_write(uint32_t addr, const void *buf, uint32_t len) {
  if ((addr & 1) || addr > FLASH_SIZE || len > (FLASH_SIZE - addr) / 4 ||
      !flash_own(addr, len * 4))
    return false;
  const uint8_t *src = buf;
  bool ok = true;
  flash_unlock();
  for (uint32_t i = 0; i < len * 2 && ok; i++) {
    uint16_t v;
    memcpy(&v, src + i * 2, 2);
    volatile uint16_t *dst = (volatile uint16_t *)(FLASH_BASE + addr + i * 2);
    const uint32_t irq = ch32_irq_save();
    ok = flash_wait();
    if (ok) {
      FLASH->CTLR |= FLASH_CTLR_PG;
      *dst = v;
      ok = flash_wait();
      FLASH->CTLR &= ~FLASH_CTLR_PG;
    }
    ch32_irq_restore(irq);
    ok = ok && *dst == v;
  }
  flash_lock();
  return ok;
}
