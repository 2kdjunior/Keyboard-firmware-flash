/*
 * STM32F4-class flash for the movable Soul: sectors of 16, 64 and 128 KB (the
 * same table on every F4 with 128 KB..1 MB and on Geehy's APM32F405 / F407).
 *
 * Soul owns the whole sectors between soul_any_cfg.pages and .pages_end: the
 * first is the settings (wear leveling), the next the wiring blocks. Nothing
 * else is ever erased or written, except by the maker's own way back
 * (src/soul_any.c, which has its own rules).
 *
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version. See <https://www.gnu.org/licenses/>.
 */
#include "hardware/hardware.h"

#include "any_f4.h"
#include "soul_at32_hw.h"

#define F4_FLASH 0x08000000u
#define F4_FLASH_KB (*(const volatile uint16_t *)0x1FFF7A22u)

static uint32_t f4_flash_end(void) {
  uint32_t kb = F4_FLASH_KB;
  if (kb < 64 || kb > 1024) // not there, or a two-bank part: the first bank
    kb = kb > 1024 && kb != 0xFFFF ? 1024 : 256;
  return F4_FLASH + kb * 1024;
}

static uint32_t f4_sector(uint32_t addr) {
  const uint32_t o = addr - F4_FLASH;
  return o < 0x10000 ? o >> 14 : o < 0x20000 ? 4 : 4 + (o >> 17);
}

uint32_t f4_sector_start(uint32_t addr) {
  const uint32_t o = addr - F4_FLASH;
  return F4_FLASH + (o < 0x10000   ? o & ~0x3FFFu
                     : o < 0x20000 ? 0x10000u
                                   : o & ~0x1FFFFu);
}

uint32_t f4_sector_size(uint32_t addr) {
  if (addr < F4_FLASH || addr >= f4_flash_end())
    return 0;
  const uint32_t o = addr - F4_FLASH;
  return o < 0x10000 ? 0x4000u : o < 0x20000 ? 0x10000u : 0x20000u;
}

static bool f4_wait(void) {
  while (FLASH->SR & FLASH_SR_BSY)
    IWDG->KR = 0xAAAA;
  return (FLASH->SR & (FLASH_SR_WRPERR | FLASH_SR_PGAERR | FLASH_SR_PGPERR |
                       FLASH_SR_PGSERR)) == 0;
}

static void f4_unlock(void) {
  IWDG->KR = 0xAAAA;
  if (FLASH->CR & FLASH_CR_LOCK) {
    FLASH->KEYR = 0x45670123u;
    FLASH->KEYR = 0xCDEF89ABu;
  }
  f4_wait();
  FLASH->SR = FLASH_SR_EOP | FLASH_SR_SOP | FLASH_SR_WRPERR | FLASH_SR_PGAERR |
              FLASH_SR_PGPERR | FLASH_SR_PGSERR;
}

static void f4_lock(void) {
  FLASH->CR = FLASH_CR_LOCK;
  // The data cache may still hold what was there before
  const uint32_t acr = FLASH->ACR;
  FLASH->ACR = acr & ~(FLASH_ACR_DCEN | FLASH_ACR_ICEN);
  FLASH->ACR = (acr & ~(FLASH_ACR_DCEN | FLASH_ACR_ICEN)) | FLASH_ACR_DCRST |
               FLASH_ACR_ICRST;
  FLASH->ACR = acr & ~(FLASH_ACR_DCRST | FLASH_ACR_ICRST);
}

// (The watchdog is set to at least 5 s: a 128 KB sector takes 1 to 2 s, in
// which nothing runs from this flash)
bool f4_flash_erase(uint32_t start) {
  if (!f4_sector_size(start) || start != f4_sector_start(start))
    return false;
#if defined(SA_CHAIN)
  const uint32_t from = DWT->CYCCNT;
#endif
  f4_unlock();
  FLASH->CR = FLASH_CR_PSIZE_1 | FLASH_CR_SER | (f4_sector(start) << FLASH_CR_SNB_Pos);
  FLASH->CR |= FLASH_CR_STRT;
  __DSB();
  const bool ok = f4_wait();
#if defined(SA_CHAIN)
  sa_port_stood_still(DWT->CYCCNT - from);
#endif
  f4_lock();
  IWDG->KR = 0xAAAA;
  return ok;
}

bool f4_flash_program(uint32_t addr, const uint32_t *w, uint32_t n) {
  if ((addr & 3u) || !n || n > (UINT32_MAX - addr) / 4 || !f4_sector_size(addr) ||
      !f4_sector_size(addr + n * 4 - 1))
    return false;
  bool ok = true;
  f4_unlock();
  FLASH->CR = FLASH_CR_PSIZE_1 | FLASH_CR_PG; // 32 bits at a time
  for (uint32_t i = 0; i < n && ok; i++) {
    if (w[i] == 0xFFFFFFFFu)
      continue;
    volatile uint32_t *const d = (volatile uint32_t *)(addr + i * 4);
    if (*d != w[i] && *d != 0xFFFFFFFFu && (*d & w[i]) != w[i])
      ok = false;
    else {
      *d = w[i];
      __DSB();
      ok = f4_wait();
    }
  }
  f4_lock();
  for (uint32_t i = 0; i < n && ok; i++)
    ok = ((const volatile uint32_t *)addr)[i] == w[i];
  return ok;
}

static bool f4_own(uint32_t sector) {
  const uint32_t a = SOUL_ANY_CFG->pages, e = SOUL_ANY_CFG->pages_end;
  extern const uint8_t _soul_app_end[];
  return sector >= a && sector < e && sector >= (uint32_t)_soul_app_end &&
         f4_sector_size(sector) && sector == f4_sector_start(sector);
}

uint32_t f4_wire_sector(void) {
  const uint32_t a = SOUL_ANY_CFG->pages;
  return a + f4_sector_size(a);
}

void any_hw_erase_pages(void) {
  for (uint32_t a = SOUL_ANY_CFG->pages; f4_own(a); a += f4_sector_size(a))
    f4_flash_erase(a);
}

//--------------------------------------------------------------------+
// The settings, as the wear leveling sees them: a flash of its own
//--------------------------------------------------------------------+

void flash_init(void) {}

bool flash_erase(uint32_t sector) {
  const uint32_t a = SOUL_ANY_CFG->pages;
  return sector == 0 && f4_own(a) && f4_flash_erase(a);
}

bool flash_read(uint32_t addr, void *buf, uint32_t len) {
  if (addr > FLASH_SIZE || len > (FLASH_SIZE - addr) / 4)
    return false;
  memcpy(buf, (const void *)(SOUL_ANY_CFG->pages + addr), len * 4);
  return true;
}

bool flash_write(uint32_t addr, const void *buf, uint32_t len) {
  if ((addr & 3u) || addr > FLASH_SIZE || len > (FLASH_SIZE - addr) / 4 ||
      !f4_own(SOUL_ANY_CFG->pages))
    return false;
  uint32_t w[16];
  const uint8_t *in = buf;
  for (uint32_t i = 0; i < len;) {
    const uint32_t n = M_MIN(len - i, (uint32_t)M_ARRAY_SIZE(w));
    memcpy(w, in + i * 4, n * 4);
    if (!f4_flash_program(SOUL_ANY_CFG->pages + addr + i * 4, w, n))
      return false;
    i += n;
  }
  return true;
}

//--------------------------------------------------------------------+
// The maker's way back (src/soul_any.c)
//--------------------------------------------------------------------+

uint32_t any_hw_page_start(uint32_t addr) { return f4_sector_start(addr); }
uint32_t any_hw_page_size(uint32_t addr) { return f4_sector_size(addr); }
bool any_hw_flash_erase(uint32_t page) { return f4_flash_erase(page); }
bool any_hw_flash_program(uint32_t addr, uint32_t value) {
  return f4_flash_program(addr, &value, 1);
}
bool any_hw_is_ram(uint32_t addr) {
  return (addr >= 0x20000000u && addr < 0x20020000u) ||
         (addr >= 0x10000000u && addr < 0x10010000u);
}

__attribute__((section(".ramfunc"), noinline, long_call, noreturn)) static void
f4_erase_self(uint32_t n) {
  FLASH->CR = FLASH_CR_PSIZE_1 | FLASH_CR_SER | (n << FLASH_CR_SNB_Pos);
  FLASH->CR |= FLASH_CR_STRT;
  __DSB();
  while (FLASH->SR & FLASH_SR_BSY)
    IWDG->KR = 0xAAAA;
  FLASH->CR = FLASH_CR_LOCK;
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
  f4_unlock();
  __DSB();
  __ISB();
  f4_erase_self(f4_sector(page));
}
