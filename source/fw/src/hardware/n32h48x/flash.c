/*
 * Nations N32H48x flash: 8 KB sectors, programmed 8 bytes at a time.
 *
 * What the controller wants, from open-magger60 (Apache-2.0,
 * port/n32h48x/store_flash.c and flash_boot.c, proven on a Magger60 HE):
 * unlock with the two keys, clear the status flags, page erase with
 * PER + address + START; an 8-byte unit with PG set and both words stored
 * by ONE `strd` from code in RAM with interrupts off (with two stores from
 * flash the controller refused the second unit of a line in some builds);
 * each unit once per erase (the flash keeps an error-correcting code for
 * each 8 bytes).
 *
 * What Soul may write: only its own sectors (n32h_board.h: the wiring
 * block, SOULWIRE and the settings, at the top of the flash), and two maker
 * sectors in exactly one way each: the update flag sector 0x0802C000 (one
 * bit set, every other byte written back as it was) and the app-ID sector
 * 0x08028000 (erased, only as the last way into the updater). Never the
 * bootloader, never the maker's other settings, never the option bytes.
 *
 * Soul's settings (wear leveling) write 4-byte words. Each such word is
 * kept in an 8-byte unit of its own (board_def.h): flash_read/flash_write
 * below speak the "logical" settings addresses the rest of Soul uses.
 *
 * NOT tried on a chip: built and checked in the emulator only.
 *
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version. See <https://www.gnu.org/licenses/>.
 */

#include "hardware/hardware.h"

#include "n32h48x.h"
#include "n32h_board.h"

_Static_assert(FLASH_SECTOR_SIZE == N32H_FLASH_SECTOR, "8 KB sectors");
_Static_assert(FLASH_SIZE == N32H_FLASH_SIZE, "512 KB flash");
_Static_assert(N32H_WL_LOGICAL_SIZE % FLASH_SECTOR_SIZE == 0, "whole sectors");

#define N32H_ERASE_SPINS 0x400000u
#define N32H_PROGRAM_SPINS 0x20000u

void flash_init(void) {}

static bool n32h_own(uint32_t addr, uint32_t len) {
  return addr >= N32H_OWN_FIRST && addr <= N32H_OWN_END && len <= N32H_OWN_END - addr;
}

static void n32h_unlock(void) {
  if (N32H_FLASH_CTRL & N32H_FLASH_CTRL_LOCK) {
    N32H_FLASH_KEY = N32H_FLASH_KEY1;
    N32H_FLASH_KEY = N32H_FLASH_KEY2;
  }
  N32H_FLASH_STS = N32H_FLASH_STS_CLEAR;
}

static void n32h_lock(void) { N32H_FLASH_CTRL |= N32H_FLASH_CTRL_LOCK; }

static bool n32h_wait(uint32_t spins) {
  while (N32H_FLASH_STS & N32H_FLASH_STS_BUSY) {
    if (--spins == 0)
      return false;
    if ((spins & 0xFFFu) == 0)
      n32h_wdt_feed();
  }
  return (N32H_FLASH_STS & N32H_FLASH_STS_ERROR) == 0;
}

// One 8-byte unit, from RAM (.ramfunc goes with .data, linker script):
// returns the status once the controller is idle, bit 31 = it never was
__attribute__((section(".ramfunc"), noinline, long_call)) static uint32_t
n32h_ram_program(uint32_t addr, uint32_t lo, uint32_t hi) {
  N32H_FLASH_CTRL |= N32H_FLASH_CTRL_PG;
  __asm volatile("strd %1, %2, [%0]" : : "r"(addr), "r"(lo), "r"(hi) : "memory");
  uint32_t spins = N32H_PROGRAM_SPINS;
  while ((N32H_FLASH_STS & N32H_FLASH_STS_BUSY) && --spins)
    ;
  const uint32_t sts = N32H_FLASH_STS;
  N32H_FLASH_CTRL &= ~N32H_FLASH_CTRL_PG;
  return spins ? sts : (sts | 0x80000000u);
}

static bool n32h_erase_any(uint32_t addr) {
  if (addr & (N32H_FLASH_SECTOR - 1u))
    return false;
  n32h_wdt_feed();
  n32h_unlock();
  bool ok = n32h_wait(N32H_ERASE_SPINS);
  if (ok) {
    N32H_FLASH_CTRL |= N32H_FLASH_CTRL_PER;
    N32H_FLASH_ADD = addr;
    N32H_FLASH_CTRL |= N32H_FLASH_CTRL_START;
    ok = n32h_wait(N32H_ERASE_SPINS);
    N32H_FLASH_CTRL &= ~N32H_FLASH_CTRL_PER;
  }
  n32h_lock();
  n32h_wdt_feed();
  // Blank check
  const volatile uint32_t *w = (const volatile uint32_t *)addr;
  for (uint32_t i = 0; ok && i < N32H_FLASH_SECTOR / 4; i++)
    ok = w[i] == 0xFFFFFFFFu;
  return ok;
}

// 8-byte units from `data`, each only onto erased flash; a unit that holds
// the value already is left as it is
static bool n32h_program_any(uint32_t addr, const void *data, uint32_t len) {
  if ((addr & 7u) || (len & 7u))
    return false;
  const uint8_t *src = data;
  bool ok = true;
  n32h_unlock();
  for (uint32_t o = 0; o < len && ok; o += 8) {
    uint32_t lo, hi;
    memcpy(&lo, src + o, 4);
    memcpy(&hi, src + o + 4, 4);
    volatile uint32_t *dst = (volatile uint32_t *)(addr + o);
    if (dst[0] == lo && dst[1] == hi)
      continue;
    if (dst[0] != 0xFFFFFFFFu || dst[1] != 0xFFFFFFFFu) {
      ok = false;
      break;
    }
    if ((o & 0x3FFu) == 0)
      n32h_wdt_feed();
    N32H_FLASH_STS = N32H_FLASH_STS_CLEAR;
    ok = n32h_wait(N32H_PROGRAM_SPINS);
    if (!ok)
      break;
    const uint32_t primask = __get_PRIMASK();
    __disable_irq();
    const uint32_t sts = n32h_ram_program(addr + o, lo, hi);
    __set_PRIMASK(primask);
    ok = (sts & (0x80000000u | N32H_FLASH_STS_BUSY | N32H_FLASH_STS_ERROR)) == 0 &&
         dst[0] == lo && dst[1] == hi;
  }
  n32h_lock();
  return ok;
}

bool n32h_flash_erase_sector(uint32_t addr) {
  return n32h_own(addr, N32H_FLASH_SECTOR) && n32h_erase_any(addr);
}

bool n32h_flash_program(uint32_t addr, const void *data, uint32_t len) {
  return n32h_own(addr, len) && n32h_program_any(addr, data, len);
}

static uint8_t n32h_sector_copy[N32H_FLASH_SECTOR] __attribute__((aligned(8)));

bool n32h_flash_set_boot_flag(void) {
  const uint8_t *flag = (const uint8_t *)N32H_BOOTFLAG_SECTOR;
  if (flag[0] & N32H_BOOTFLAG_BIT)
    return true; // set already (or the sector is erased: also update mode)
  memcpy(n32h_sector_copy, flag, sizeof(n32h_sector_copy));
  n32h_sector_copy[0] |= N32H_BOOTFLAG_BIT;
  for (uint32_t attempt = 0; attempt < 2; attempt++) {
    // Erased first: if the power goes now, the bootloader finds the sector
    // erased, which also means "stay in update mode"
    if (n32h_erase_any(N32H_BOOTFLAG_SECTOR) &&
        n32h_program_any(N32H_BOOTFLAG_SECTOR, n32h_sector_copy, sizeof(n32h_sector_copy)) &&
        memcmp(flag, n32h_sector_copy, sizeof(n32h_sector_copy)) == 0)
      return true;
  }
  return (flag[0] & N32H_BOOTFLAG_BIT) != 0;
}

bool n32h_flash_erase_app_id(void) { return n32h_erase_any(N32H_APPID_ADDR); }

//--------------------------------------------------------------------+
// libhmk's flash API: the settings area, one 4-byte word per 8-byte unit
//--------------------------------------------------------------------+

static bool n32h_logical(uint32_t addr, uint32_t len_words) {
  return addr >= WL_BASE_ADDRESS && addr <= FLASH_SIZE && !(addr & 3u) &&
         len_words <= (FLASH_SIZE - addr) / 4;
}

static uint32_t n32h_phys(uint32_t addr) {
  return N32H_FLASH_BASE + N32H_WL_PHYS_BASE + 2u * (addr - WL_BASE_ADDRESS);
}

bool flash_erase(uint32_t sector) {
  if (sector >= FLASH_NUM_SECTORS || sector * FLASH_SECTOR_SIZE < WL_BASE_ADDRESS)
    return false;
  const uint32_t phys = n32h_phys(sector * FLASH_SECTOR_SIZE);
  return n32h_flash_erase_sector(phys) && n32h_flash_erase_sector(phys + FLASH_SECTOR_SIZE);
}

bool flash_read(uint32_t addr, void *buf, uint32_t len) {
  if (!n32h_logical(addr, len))
    return false;
  uint8_t *out = buf;
  for (uint32_t i = 0; i < len; i++) {
    const uint32_t w = *(const volatile uint32_t *)n32h_phys(addr + i * 4);
    memcpy(out + i * 4, &w, 4);
  }
  return true;
}

bool flash_write(uint32_t addr, const void *buf, uint32_t len) {
  if (!n32h_logical(addr, len))
    return false;
  const uint8_t *in = buf;
  for (uint32_t i = 0; i < len; i++) {
    uint32_t w[2];
    memcpy(&w[0], in + i * 4, 4);
    if (w[0] == 0xFFFFFFFFu)
      continue; // what erased flash reads already
    w[1] = w[0];
    if (!n32h_flash_program(n32h_phys(addr + i * 4), w, 8))
      return false;
  }
  return true;
}
