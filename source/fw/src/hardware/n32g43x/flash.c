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

// Nations N32G43x flash (128 KB, 2 KB pages, 32-bit word programming),
// register-level from Nations' N32G43x SDK (n32g43x_flash.c, BSD-style
// licence): unlock keys in FLASH->KEYR, page erase = CTRL.PER + ADD +
// CTRL.START, program = CTRL.PG + one word store.
//
// Soul only ever erases and writes its own pages: the wiring block page, the
// SOULWIRE page and the settings above them, at the top of the flash. Never
// the maker's bootloader (0x08000000-0x08003FFF), never the program. The one
// exception is n32g_flash_erase_entry_page (the way back to the maker's
// update mode, board.c), which erases only the first page of this program.
// The option-byte key register (FLASH->OPTKEY) is never written: nothing
// here can touch option bytes or read protection.

#include "hardware/hardware.h"

#include "n32g43x.h"

_Static_assert(FLASH_SECTOR_SIZE == N32G_PAGE_SIZE, "N32G43x pages are 2 KB");

#define N32G_KEY1 0x45670123u
#define N32G_KEY2 0xCDEF89ABu
#define N32G_CTRL_PG 0x01u
#define N32G_CTRL_PER 0x02u
#define N32G_CTRL_START 0x40u
#define N32G_CTRL_LOCK 0x80u
#define N32G_STS_BUSY 0x01u
#define N32G_STS_ERRORS (0x04u | 0x08u | 0x10u | 0x40u) // PG, PV, WRP, EV
#define N32G_STS_CLEAR (N32G_STS_ERRORS | 0x20u)        // and EOP

// The wiring block page (linker script): the first page this firmware owns
extern const uint8_t _sa_page[];
#define FLASH_FIRST_OWN ((uint32_t)_sa_page - N32G_FLASH_BASE)

void flash_init(void) {}

static bool n32g_flash_wait(void) {
  for (uint32_t i = 0; FLASH->STS & N32G_STS_BUSY; i++) {
    IWDG->KEY = 0xAAAA;
    if (i > 0x00FFFFFFu)
      return false;
  }
  return !(FLASH->STS & N32G_STS_ERRORS);
}

static bool n32g_flash_unlock(void) {
  if (FLASH->CTRL & N32G_CTRL_LOCK) {
    FLASH->KEYR = N32G_KEY1;
    FLASH->KEYR = N32G_KEY2;
  }
  FLASH->STS = N32G_STS_CLEAR;
  return !(FLASH->CTRL & N32G_CTRL_LOCK);
}

static void n32g_flash_lock(void) {
  FLASH->CTRL &= ~(N32G_CTRL_PG | N32G_CTRL_PER);
  FLASH->CTRL |= N32G_CTRL_LOCK;
}

static bool n32g_erase_page(uint32_t offset) {
  IWDG->KEY = 0xAAAA;
  bool ok = n32g_flash_unlock() && n32g_flash_wait();
  if (ok) {
    FLASH->CTRL = (FLASH->CTRL & ~N32G_CTRL_PG) | N32G_CTRL_PER;
    FLASH->ADD = N32G_FLASH_BASE + offset;
    FLASH->CTRL |= N32G_CTRL_START;
    ok = n32g_flash_wait();
  }
  n32g_flash_lock();
  IWDG->KEY = 0xAAAA;
  return ok;
}

bool flash_erase(uint32_t sector) {
  if (sector >= FLASH_NUM_SECTORS || sector * FLASH_SECTOR_SIZE < FLASH_FIRST_OWN)
    return false;
  return n32g_erase_page(sector * FLASH_SECTOR_SIZE);
}

bool flash_read(uint32_t addr, void *buf, uint32_t len) {
  if (addr > FLASH_SIZE || len * 4 > FLASH_SIZE - addr)
    return false;
  memcpy(buf, (const void *)(N32G_FLASH_BASE + addr), len * 4);
  return true;
}

bool flash_write(uint32_t addr, const void *buf, uint32_t len) {
  if ((addr & 3) || addr < FLASH_FIRST_OWN || addr > FLASH_SIZE ||
      len > (FLASH_SIZE - addr) / 4)
    return false;
  const uint8_t *src = buf;
  bool ok = n32g_flash_unlock() && n32g_flash_wait();
  for (uint32_t i = 0; ok && i < len; i++) {
    uint32_t w;
    memcpy(&w, src + i * 4, 4);
    FLASH->CTRL = (FLASH->CTRL & ~N32G_CTRL_PER) | N32G_CTRL_PG;
    *(volatile uint32_t *)(N32G_FLASH_BASE + addr + i * 4) = w;
    ok = n32g_flash_wait();
  }
  n32g_flash_lock();
  return ok;
}

// The first page of this program (its vector table): erased only on the way
// back to the maker's update mode, so that the maker's bootloader finds no
// program to start and stays in update mode. Runs from RAM: the page it
// erases holds code of ours too. Interrupts must be off.
__attribute__((section(".ramfunc"), noinline, long_call)) bool n32g_flash_erase_entry_page(void) {
  extern const uint32_t g_pfnVectors[];
  if ((uint32_t)g_pfnVectors != N32G_FLASH_BASE + N32G_APP_OFFSET)
    return false;
  if (FLASH->CTRL & N32G_CTRL_LOCK) {
    FLASH->KEYR = N32G_KEY1;
    FLASH->KEYR = N32G_KEY2;
  }
  FLASH->STS = N32G_STS_CLEAR;
  FLASH->CTRL = (FLASH->CTRL & ~N32G_CTRL_PG) | N32G_CTRL_PER;
  FLASH->ADD = N32G_FLASH_BASE + N32G_APP_OFFSET;
  FLASH->CTRL |= N32G_CTRL_START;
  for (uint32_t i = 0; (FLASH->STS & N32G_STS_BUSY) && i < 0x00FFFFFFu; i++)
    IWDG->KEY = 0xAAAA;
  FLASH->CTRL &= ~(N32G_CTRL_PG | N32G_CTRL_PER);
  FLASH->CTRL |= N32G_CTRL_LOCK;
  return *(volatile const uint32_t *)(N32G_FLASH_BASE + N32G_APP_OFFSET) == 0xFFFFFFFFu;
}
