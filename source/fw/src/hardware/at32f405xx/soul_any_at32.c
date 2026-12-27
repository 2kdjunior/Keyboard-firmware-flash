/*
 * The movable Soul AT32 (include/soul_any.h): what the way back to the
 * maker's updater needs from an AT32F402 / AT32F405.
 *
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version. See <https://www.gnu.org/licenses/>.
 */
#include "common.h"

#if defined(SOUL_ANY)

#include "at32f402_405.h"
#include "soul_any.h"

// 2 KB pages everywhere (128 KB and 256 KB parts)
uint32_t any_hw_page_start(uint32_t addr) { return addr & ~2047u; }

uint32_t any_hw_page_size(uint32_t addr) {
  uint32_t kb = *(const volatile uint16_t *)0x1FFFF7E0;
  if (kb == 0 || kb == 0xFFFF)
    kb = 128;
  return addr >= FLASH_BASE && addr < FLASH_BASE + kb * 1024 ? 2048 : 0;
}

bool any_hw_is_ram(uint32_t addr) {
  return addr >= 0x20000000u && addr < 0x20019800u; // 102 KB
}

static void any_flash_open(void) {
  WDT->cmd = WDT_CMD_RELOAD;
  flash_unlock();
  flash_flag_clear(FLASH_PRGMERR_FLAG | FLASH_EPPERR_FLAG | FLASH_ODF_FLAG);
}

bool any_hw_flash_erase(uint32_t page) {
  any_flash_open();
  const bool ok = flash_sector_erase(page) == FLASH_OPERATE_DONE;
  flash_lock();
  return ok;
}

bool any_hw_flash_program(uint32_t addr, uint32_t value) {
  any_flash_open();
  flash_word_program(addr, value);
  flash_lock();
  return *(const volatile uint32_t *)addr == value;
}

void any_hw_backup_open(void) {
  crm_periph_clock_enable(CRM_PWC_PERIPH_CLOCK, TRUE);
  pwc_battery_powered_domain_access(TRUE);
}

__attribute__((section(".ramfunc"), noinline, long_call, noreturn)) static void
any_erase_self(uint32_t page) {
  FLASH->unlock = FLASH_UNLOCK_KEY1;
  FLASH->unlock = FLASH_UNLOCK_KEY2;
  while (FLASH->sts_bit.obf)
    ;
  FLASH->sts = FLASH_PRGMERR_FLAG | FLASH_EPPERR_FLAG | FLASH_ODF_FLAG;
  FLASH->ctrl_bit.secers = TRUE;
  FLASH->addr = page;
  FLASH->ctrl_bit.erstr = TRUE;
  while (FLASH->sts_bit.obf)
    WDT->cmd = WDT_CMD_RELOAD;
  FLASH->ctrl_bit.secers = FALSE;
  __DSB();
  SCB->AIRCR = (0x5FAUL << SCB_AIRCR_VECTKEY_Pos) | SCB_AIRCR_SYSRESETREQ_Msk;
  __DSB();
  for (;;)
    ;
}

void any_hw_erase_self(uint32_t page) {
  // The function's RAM copy, also when this start has not set RAM up yet
  // (the image check failed)
  extern uint32_t _sidata[], _sdata[], _sramfunc_end[];
  const uint32_t *src = _sidata;
  for (uint32_t *dst = _sdata; dst < _sramfunc_end;)
    *dst++ = *src++;
  __DSB();
  __ISB();
  any_erase_self(page);
}

#endif
