/*
 * GD32F303 flash for the movable Soul: 2 KB pages. Soul owns the pages
 * between soul_any_cfg.pages and .pages_end: two for the wiring blocks, the
 * rest the settings (wear leveling). Nothing else is ever erased or written,
 * except by the maker's own way back (src/soul_any.c, which has its own
 * rules).
 *
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version. See <https://www.gnu.org/licenses/>.
 */
#include "hardware/hardware.h"

#include "any_gd32f303.h"

#define GD_FLASH 0x08000000u
#define GD_FLASH_KB (*(const volatile uint16_t *)0x1FFFF7E0u)
#define GD_ERRORS (FMC_STAT0_PGERR | FMC_STAT0_WPERR)

static uint32_t gd_flash_end(void) {
  uint32_t kb = GD_FLASH_KB;
  if (kb < 64 || kb == 0xFFFF)
    kb = 256;
  return GD_FLASH + (kb > 512 ? 512 : kb) * 1024; // the first bank: 2 KB pages
}

static bool gd_wait(void) {
  while (FMC_STAT0 & FMC_STAT0_BUSY)
    FWDGT_CTL = FWDGT_KEY_RELOAD;
  return !(FMC_STAT0 & GD_ERRORS);
}

static void gd_unlock(void) {
  FWDGT_CTL = FWDGT_KEY_RELOAD;
  if (FMC_CTL0 & FMC_CTL0_LK) {
    FMC_KEY0 = 0x45670123u;
    FMC_KEY0 = 0xCDEF89ABu;
  }
  gd_wait();
  FMC_STAT0 = FMC_STAT0_ENDF | GD_ERRORS;
}

static void gd_lock(void) { FMC_CTL0 = FMC_CTL0_LK; }

bool gd_flash_erase(uint32_t page) {
  if (page < GD_FLASH || page >= gd_flash_end() || page % GD_PAGE)
    return false;
  gd_unlock();
  FMC_CTL0 = FMC_CTL0_PER;
  FMC_ADDR0 = page;
  FMC_CTL0 = FMC_CTL0_PER | FMC_CTL0_START;
  __DSB();
  const bool ok = gd_wait();
  gd_lock();
  return ok && *(const volatile uint32_t *)page == 0xFFFFFFFFu;
}

bool gd_flash_program(uint32_t addr, const uint32_t *w, uint32_t n) {
  if ((addr & 3u) || addr < GD_FLASH || addr >= gd_flash_end() || !n ||
      n > (gd_flash_end() - addr) / 4)
    return false;
  bool ok = true;
  gd_unlock();
  FMC_CTL0 = FMC_CTL0_PG;
  for (uint32_t i = 0; i < n && ok; i++) {
    volatile uint32_t *const d = (volatile uint32_t *)(addr + i * 4);
    if (w[i] == *d)
      continue;
    if (*d != 0xFFFFFFFFu) // the chip only writes erased words
      ok = false;
    else {
      *d = w[i];
      __DSB();
      ok = gd_wait() && *d == w[i];
    }
  }
  gd_lock();
  return ok;
}

bool gd_own_page(uint32_t page) {
  extern const uint8_t _soul_app_end[];
  return page % GD_PAGE == 0 && page >= SOUL_ANY_CFG->pages &&
         page < SOUL_ANY_CFG->pages_end && page >= (uint32_t)_soul_app_end;
}

void any_hw_erase_pages(void) {
  for (uint32_t a = SOUL_ANY_CFG->pages; gd_own_page(a); a += GD_PAGE)
    gd_flash_erase(a);
}

//--------------------------------------------------------------------+
// The settings, as the wear leveling sees them: a flash of its own
//--------------------------------------------------------------------+

static uint32_t gd_settings(void) { return SOUL_ANY_CFG->pages + GD_WIRE_PAGES * GD_PAGE; }

void flash_init(void) {}

bool flash_erase(uint32_t sector) {
  const uint32_t a = gd_settings() + sector * GD_PAGE;
  return sector < FLASH_NUM_SECTORS && gd_own_page(a) && gd_flash_erase(a);
}

bool flash_read(uint32_t addr, void *buf, uint32_t len) {
  if (addr > FLASH_SIZE || len > (FLASH_SIZE - addr) / 4)
    return false;
  memcpy(buf, (const void *)(gd_settings() + addr), len * 4);
  return true;
}

bool flash_write(uint32_t addr, const void *buf, uint32_t len) {
  if ((addr & 3u) || addr > FLASH_SIZE || len > (FLASH_SIZE - addr) / 4 ||
      !gd_own_page(gd_settings()) || gd_settings() + FLASH_SIZE > SOUL_ANY_CFG->pages_end)
    return false;
  uint32_t w[16];
  const uint8_t *in = buf;
  for (uint32_t i = 0; i < len;) {
    const uint32_t n = M_MIN(len - i, (uint32_t)M_ARRAY_SIZE(w));
    memcpy(w, in + i * 4, n * 4);
    if (!gd_flash_program(gd_settings() + addr + i * 4, w, n))
      return false;
    i += n;
  }
  return true;
}

//--------------------------------------------------------------------+
// The maker's way back (src/soul_any.c)
//--------------------------------------------------------------------+

uint32_t any_hw_page_start(uint32_t addr) { return addr - addr % GD_PAGE; }
uint32_t any_hw_page_size(uint32_t addr) {
  return addr >= GD_FLASH && addr < gd_flash_end() ? GD_PAGE : 0;
}
bool any_hw_flash_erase(uint32_t page) { return gd_flash_erase(page); }
bool any_hw_flash_program(uint32_t addr, uint32_t value) {
  return gd_flash_program(addr, &value, 1);
}
bool any_hw_is_ram(uint32_t addr) { return addr >= 0x20000000u && addr < 0x20018000u; }

__attribute__((section(".ramfunc"), noinline, long_call, noreturn)) static void
gd_erase_self(uint32_t page) {
  FMC_CTL0 = FMC_CTL0_PER;
  FMC_ADDR0 = page;
  FMC_CTL0 = FMC_CTL0_PER | FMC_CTL0_START;
  __DSB();
  while (FMC_STAT0 & FMC_STAT0_BUSY)
    FWDGT_CTL = FWDGT_KEY_RELOAD;
  FMC_CTL0 = FMC_CTL0_LK;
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
  gd_unlock();
  __DSB();
  __ISB();
  gd_erase_self(page);
}
