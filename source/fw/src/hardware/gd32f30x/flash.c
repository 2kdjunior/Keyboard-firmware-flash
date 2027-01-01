/*
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version.
 *
 * This program is distributed in the hope that it will be useful, but WITHOUT
 * ANY WARRANTY; without even the implied warranty of MERCHANTABILITY or FITNESS
 * FOR A PARTICULAR PURPOSE. See the GNU General Public License for more
 * details.
 *
 * You should have received a copy of the GNU General Public License along with
 * this program. If not, see <https://www.gnu.org/licenses/>.
 */

// GD32F30x settings flash (bank 0, 2 KB pages). Only the wear-leveling pages
// at the end of this driver's flash map may ever be erased or written: on the
// Wooting 60HE+ that is 0x0806C000-0x0807FFFF. Below them are the Wooting
// bootloader (0x08000000-0x08006FFF) and this firmware (which ends below
// 0x08040000); above them, bank 1 holds Wooting's serial and factory pages
// and is outside this driver's map, so no page number here can reach it.
// Option bytes are never touched: no option-byte code exists here, and the
// emulator test checks that FMC_OBKEY and the option-byte command bits are
// never written.

#include "hardware/hardware.h"

#include "gd32f30x.h"

#define GD32_FLASH_BASE 0x08000000U

_Static_assert(WL_BASE_ADDRESS >= GD32_FLASH_WRITE_FLOOR,
               "settings below the write floor");
_Static_assert(FLASH_SIZE <= GD32_FLASH_BANK0_END,
               "the flash map reaches into bank 1 (Wooting's serial pages)");

#define FMC_ERRORS (FMC_STAT0_PGERR | FMC_STAT0_WPERR)

void flash_init(void) {}

static bool flash_wait(void) {
  // A 2 KB page erase takes a few tens of ms; the CPU stalls on flash fetches
  for (uint32_t i = 0; FMC_STAT0 & FMC_STAT0_BUSY; i++)
    if (i > 0x2FFFFFFF)
      return false;
  return !(FMC_STAT0 & FMC_ERRORS);
}

static bool flash_unlock(void) {
  if (FMC_CTL0 & FMC_CTL0_LK) {
    FMC_KEY0 = UNLOCK_KEY0;
    FMC_KEY0 = UNLOCK_KEY1;
  }
  FMC_STAT0 = FMC_STAT0_ENDF | FMC_ERRORS;
  return !(FMC_CTL0 & FMC_CTL0_LK);
}

static void flash_lock(void) {
  FMC_CTL0 &= ~(FMC_CTL0_PG | FMC_CTL0_PER);
  FMC_CTL0 |= FMC_CTL0_LK;
}

static bool flash_area_ok(uint32_t offset, uint32_t len) {
  return offset >= WL_BASE_ADDRESS && offset >= GD32_FLASH_WRITE_FLOOR &&
         offset <= FLASH_SIZE && len <= FLASH_SIZE - offset &&
         offset + len <= GD32_FLASH_BANK0_END;
}

bool flash_erase(uint32_t sector) {
  if (sector >= FLASH_NUM_SECTORS)
    return false;
  const uint32_t offset = sector * FLASH_SECTOR_SIZE;
  if (!flash_area_ok(offset, FLASH_SECTOR_SIZE))
    return false;

  FWDGT_CTL = FWDGT_KEY_RELOAD;
  bool ok = flash_unlock() && flash_wait();
  if (ok) {
    FMC_CTL0 = (FMC_CTL0 & ~FMC_CTL0_PG) | FMC_CTL0_PER;
    FMC_ADDR0 = GD32_FLASH_BASE + offset;
    FMC_CTL0 |= FMC_CTL0_START;
    ok = flash_wait();
  }
  flash_lock();
  FWDGT_CTL = FWDGT_KEY_RELOAD;
  return ok;
}

bool flash_read(uint32_t addr, void *buf, uint32_t len) {
  if (addr > FLASH_SIZE || len > (FLASH_SIZE - addr) / 4)
    return false;

  memcpy(buf, (const void *)(GD32_FLASH_BASE + addr), len * 4);
  return true;
}

bool flash_write(uint32_t addr, const void *buf, uint32_t len) {
  if (addr % 4 != 0 || len > FLASH_SIZE / 4 || !flash_area_ok(addr, len * 4))
    return false;

  const uint32_t *buf32 = buf;
  bool ok = flash_unlock() && flash_wait();
  for (uint32_t i = 0; ok && i < len; i++) {
    FMC_CTL0 = (FMC_CTL0 & ~FMC_CTL0_PER) | FMC_CTL0_PG;
    *(volatile uint32_t *)(GD32_FLASH_BASE + addr + i * 4) = buf32[i];
    ok = flash_wait();
  }
  flash_lock();
  return ok;
}
