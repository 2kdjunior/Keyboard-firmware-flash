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

// GD32F4xx settings flash. Only the wear-leveling sector(s) at the end of this
// driver's flash map may ever be erased or written: on the Wooting 80HE that
// is sector 10 (0x080C0000-0x080DFFFF). Below it are the Wooting bootloader
// (sectors 0-1) and this firmware; above it, sector 11 holds Wooting's serial
// page (0x080FE000) and the bootloader's completion marker (0x080FF000) and
// is outside the map (drivers.py), so no sector number here can reach it.
// Option bytes are never touched: this file has no option-byte code, and
// build.py checks that the option-byte unlock keys are not in the image.

#include "hardware/hardware.h"

#include "gd32f4xx.h"

#define GD32_FLASH_BASE 0x08000000U

_Static_assert(WL_BASE_ADDRESS >= GD32_FLASH_WRITE_FLOOR,
               "settings below the write floor");
_Static_assert(FLASH_NUM_SECTORS - 1 <= GD32_FLASH_LAST_SECTOR,
               "the flash map reaches past the last erasable sector");
_Static_assert(FLASH_SIZE <= 0xE0000, "the flash map reaches sector 11");

#define FMC_ERRORS                                                             \
  (FMC_STAT_OPERR | FMC_STAT_WPERR | FMC_STAT_PGMERR | FMC_STAT_PGSERR |       \
   FMC_STAT_RDDERR)

void flash_init(void) {}

static uint32_t flash_sector_offset(uint32_t sector) {
  uint32_t offset = 0;
  for (uint32_t i = 0; i < sector; i++)
    offset += flash_sector_size(i);
  return offset;
}

static bool flash_wait(void) {
  // A 128 KB sector erase takes about a second; the CPU stalls on flash
  // fetches meanwhile, so this loop mostly runs before and after
  for (uint32_t i = 0; FMC_STAT & FMC_STAT_BUSY; i++)
    if (i > 0x2FFFFFFF)
      return false;
  return !(FMC_STAT & FMC_ERRORS);
}

static bool flash_unlock(void) {
  if (FMC_CTL & FMC_CTL_LK) {
    FMC_KEY = UNLOCK_KEY0;
    FMC_KEY = UNLOCK_KEY1;
  }
  // Clear stale status flags (write 1 to clear)
  FMC_STAT = FMC_STAT_END | FMC_ERRORS;
  return !(FMC_CTL & FMC_CTL_LK);
}

static void flash_lock(void) {
  FMC_CTL &= ~(FMC_CTL_PG | FMC_CTL_SER | FMC_CTL_SN);
  FMC_CTL |= FMC_CTL_LK;
}

/**
 * @brief Make sure a sector erase erases the sector and not a page
 *
 * On the GD32F425 a sector erase with FMC_PECFG.PE_EN set erases the 4 KB
 * page at FMC_PECFG's address instead. The Wooting bootloader erases 4 KB
 * pages, and nothing between it and this firmware resets the FMC, so the
 * bit is switched off here and checked.
 *
 * @return true if page erase is off
 */
static bool flash_page_erase_off(void) {
  if (FMC_PECFG & FMC_PE_EN) {
    FMC_PEKEY = UNLOCK_PE_KEY;
    FMC_PECFG = 0;
  }
  return !(FMC_PECFG & FMC_PE_EN);
}

// Longest FWDGT timeout: IRC32K / 256, 4095 counts (about 32 s)
#define FLASH_FWDGT_PSC_LONGEST 6
#define FLASH_FWDGT_RLD_LONGEST 0xFFF

static void flash_watchdog_set(uint32_t psc, uint32_t rld) {
  FWDGT_CTL = FWDGT_KEY_RELOAD;
  for (uint32_t i = 0; FWDGT_STAT && i < 200000; i++)
    ;
  FWDGT_CTL = FWDGT_WRITEACCESS_ENABLE;
  FWDGT_PSC = psc;
  FWDGT_RLD = rld;
  for (uint32_t i = 0; FWDGT_STAT && i < 200000; i++)
    ;
  FWDGT_CTL = FWDGT_KEY_RELOAD;
}

bool flash_erase(uint32_t sector) {
  if (sector >= FLASH_NUM_SECTORS || sector > GD32_FLASH_LAST_SECTOR)
    return false;
  const uint32_t offset = flash_sector_offset(sector);
  if (offset < WL_BASE_ADDRESS || offset < GD32_FLASH_WRITE_FLOOR ||
      offset + flash_sector_size(sector) > FLASH_SIZE)
    return false;

  // The erase stalls the CPU for about a second, longer than the rescue
  // watchdog: stretch it for the erase (as the STM32F405 driver does)
  flash_watchdog_set(FLASH_FWDGT_PSC_LONGEST, FLASH_FWDGT_RLD_LONGEST);

  bool ok = flash_unlock() && flash_page_erase_off() && flash_wait();
  if (ok) {
    FMC_CTL = (FMC_CTL & ~(FMC_CTL_SN | FMC_CTL_PSZ | FMC_CTL_PG)) | CTL_PSZ_WORD |
              FMC_CTL_SER | CTL_SN(sector);
    FMC_CTL |= FMC_CTL_START;
    ok = flash_wait();
  }
  flash_lock();

  flash_watchdog_set(FWDGT_PSC_DIV32, BOARD_RESCUE_WATCHDOG_MS);

  return ok;
}

bool flash_read(uint32_t addr, void *buf, uint32_t len) {
  if (addr > FLASH_SIZE || len > (FLASH_SIZE - addr) / 4)
    return false;

  memcpy(buf, (const void *)(GD32_FLASH_BASE + addr), len * 4);
  return true;
}

bool flash_write(uint32_t addr, const void *buf, uint32_t len) {
  if (addr < WL_BASE_ADDRESS || addr < GD32_FLASH_WRITE_FLOOR ||
      addr > FLASH_SIZE || len > (FLASH_SIZE - addr) / 4 || addr % 4 != 0)
    return false;

  const uint32_t *buf32 = buf;
  bool ok = flash_unlock() && flash_wait();
  for (uint32_t i = 0; ok && i < len; i++) {
    FMC_CTL = (FMC_CTL & ~(FMC_CTL_SER | FMC_CTL_SN | FMC_CTL_PSZ)) | CTL_PSZ_WORD |
              FMC_CTL_PG;
    *(volatile uint32_t *)(GD32_FLASH_BASE + addr + i * 4) = buf32[i];
    ok = flash_wait();
  }
  flash_lock();
  return ok;
}
