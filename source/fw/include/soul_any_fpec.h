/*
 * Flash of the movable Soul on chips with ST's F1-type flash controller at
 * 0x40022000 and 2 KB pages (GD32F303, Nations N32G43x). Included once, by
 * the chip's flash.c, which says first:
 *   FPEC_KB()      flash size of this chip in KB (the first bank)
 *   FPEC_ERRORS    error bits of the status register
 *   FPEC_RAM_END   end of the RAM any chip of the family can have
 *
 * Soul owns the pages between soul_any_cfg.pages and .pages_end: two for the
 * wiring blocks, the rest the settings (wear leveling). Nothing else is ever
 * erased or written, except by the maker's own way back (src/soul_any.c, which
 * has its own rules). No option byte code here at all.
 *
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version. See <https://www.gnu.org/licenses/>.
 */
#pragma once

#include "hardware/hardware.h"

#include "any_chip.h"
#include "soul_any.h"
#include "soul_any_pages.h"
#include "soul_at32_hw.h"

#define FPEC_FLASH 0x08000000u
#define FPEC_REG(o) (*(volatile uint32_t *)(0x40022000u + (o)))
#define FPEC_KEY FPEC_REG(0x04)
#define FPEC_STAT FPEC_REG(0x0C)
#define FPEC_CTL FPEC_REG(0x10)
#define FPEC_ADDR FPEC_REG(0x14)
#define FPEC_BUSY 0x01u
#define FPEC_DONE 0x20u
#define FPEC_PG 0x01u
#define FPEC_PER 0x02u
#define FPEC_START 0x40u
#define FPEC_LK 0x80u
#define FPEC_FEED() (*(volatile uint32_t *)0x40003000u = 0xAAAAu) // the watchdog

static uint32_t fpec_end(void) { return FPEC_FLASH + FPEC_KB() * 1024u; }

static bool fpec_wait(void) {
  while (FPEC_STAT & FPEC_BUSY)
    FPEC_FEED();
  return !(FPEC_STAT & FPEC_ERRORS);
}

static void fpec_unlock(void) {
  FPEC_FEED();
  if (FPEC_CTL & FPEC_LK) {
    FPEC_KEY = 0x45670123u;
    FPEC_KEY = 0xCDEF89ABu;
  }
  fpec_wait();
  FPEC_STAT = FPEC_DONE | FPEC_ERRORS;
}

static void fpec_lock(void) { FPEC_CTL = FPEC_LK; }

bool any_page_erase(uint32_t page) {
  if (page < FPEC_FLASH || page >= fpec_end() || page % ANY_PAGE)
    return false;
#if defined(SA_CHAIN)
  const uint32_t from = DWT->CYCCNT;
#endif
  fpec_unlock();
  FPEC_CTL = FPEC_PER;
  FPEC_ADDR = page;
  FPEC_CTL = FPEC_PER | FPEC_START;
  __DSB();
  const bool ok = fpec_wait();
#if defined(SA_CHAIN)
  sa_port_stood_still(DWT->CYCCNT - from);
#endif
  fpec_lock();
  return ok && *(const volatile uint32_t *)page == 0xFFFFFFFFu;
}

bool any_page_program(uint32_t addr, const uint32_t *w, uint32_t n) {
  if ((addr & 3u) || addr < FPEC_FLASH || addr >= fpec_end() || !n ||
      n > (fpec_end() - addr) / 4)
    return false;
  bool ok = true;
  fpec_unlock();
  FPEC_CTL = FPEC_PG;
  for (uint32_t i = 0; i < n && ok; i++) {
    volatile uint32_t *const d = (volatile uint32_t *)(addr + i * 4);
    if (w[i] == *d)
      continue;
    if (*d != 0xFFFFFFFFu) // the chip only writes erased words
      ok = false;
    else {
      *d = w[i];
      __DSB();
      ok = fpec_wait() && *d == w[i];
    }
  }
  fpec_lock();
  return ok;
}

bool any_page_own(uint32_t page) {
  extern const uint8_t _soul_app_end[];
  return page % ANY_PAGE == 0 && page >= SOUL_ANY_CFG->pages &&
         page < SOUL_ANY_CFG->pages_end && page >= (uint32_t)_soul_app_end;
}

void any_hw_erase_pages(void) {
  for (uint32_t a = SOUL_ANY_CFG->pages; any_page_own(a); a += ANY_PAGE)
    any_page_erase(a);
}

//--------------------------------------------------------------------+
// The settings, as the wear leveling sees them: a flash of its own
//--------------------------------------------------------------------+

static uint32_t fpec_settings(void) { return SOUL_ANY_CFG->pages + ANY_WIRE_PAGES * ANY_PAGE; }

void flash_init(void) {}

bool flash_erase(uint32_t sector) {
  const uint32_t a = fpec_settings() + sector * ANY_PAGE;
  return sector < FLASH_NUM_SECTORS && any_page_own(a) && any_page_erase(a);
}

bool flash_read(uint32_t addr, void *buf, uint32_t len) {
  if (addr > FLASH_SIZE || len > (FLASH_SIZE - addr) / 4)
    return false;
  memcpy(buf, (const void *)(fpec_settings() + addr), len * 4);
  return true;
}

bool flash_write(uint32_t addr, const void *buf, uint32_t len) {
  if ((addr & 3u) || addr > FLASH_SIZE || len > (FLASH_SIZE - addr) / 4 ||
      !any_page_own(fpec_settings()) || fpec_settings() + FLASH_SIZE > SOUL_ANY_CFG->pages_end)
    return false;
  uint32_t w[16];
  const uint8_t *in = buf;
  for (uint32_t i = 0; i < len;) {
    const uint32_t n = M_MIN(len - i, (uint32_t)M_ARRAY_SIZE(w));
    memcpy(w, in + i * 4, n * 4);
    if (!any_page_program(fpec_settings() + addr + i * 4, w, n))
      return false;
    i += n;
  }
  return true;
}

//--------------------------------------------------------------------+
// The maker's way back (src/soul_any.c)
//--------------------------------------------------------------------+

uint32_t any_hw_page_start(uint32_t addr) { return addr - addr % ANY_PAGE; }
uint32_t any_hw_page_size(uint32_t addr) {
  return addr >= FPEC_FLASH && addr < fpec_end() ? ANY_PAGE : 0;
}
bool any_hw_flash_erase(uint32_t page) { return any_page_erase(page); }
bool any_hw_flash_program(uint32_t addr, uint32_t value) {
  return any_page_program(addr, &value, 1);
}
bool any_hw_is_ram(uint32_t addr) { return addr >= 0x20000000u && addr < FPEC_RAM_END; }

__attribute__((section(".ramfunc"), noinline, long_call, noreturn)) static void
fpec_erase_self(uint32_t page) {
  FPEC_CTL = FPEC_PER;
  FPEC_ADDR = page;
  FPEC_CTL = FPEC_PER | FPEC_START;
  __DSB();
  while (FPEC_STAT & FPEC_BUSY)
    FPEC_FEED();
  FPEC_CTL = FPEC_LK;
  __DSB();
  SCB->AIRCR = (0x5FAUL << SCB_AIRCR_VECTKEY_Pos) | SCB_AIRCR_SYSRESETREQ_Msk;
  for (;;)
    ;
}

void any_hw_erase_self(uint32_t page) {
  // Its RAM copy, also when RAM was not set up yet (the image check failed)
  extern uint32_t _sidata[], _sdata[], _sramfunc_end[];
  const uint32_t *src = _sidata;
  for (uint32_t *dst = _sdata; dst < _sramfunc_end;)
    *dst++ = *src++;
  fpec_unlock();
  __DSB();
  __ISB();
  fpec_erase_self(page);
}
