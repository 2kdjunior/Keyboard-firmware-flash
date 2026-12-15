/*
 * Soul AT32 behind a keyboard maker's own updater (MadLions V2, RongYuan):
 * start-up, safety net and the way back. See include/soul_vendor.h.
 *
 * Order at every start:
 *  1. Reset_Handler (ours, replaces the startup file's): interrupts off, the
 *     NVIC cleared, the vector table moved to ours, the maker's peripherals
 *     reset, then the image CRC. A bad image never runs: straight back to the
 *     maker's updater.
 *  2. board_init -> soul_vendor_start: the failed-start counter decides
 *     (run / maker's updater / chip's recovery mode), then the watchdog.
 *  3. board_task feeds the watchdog; once the PC has set the keyboard up, the
 *     start counts as good.
 *
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version. See <https://www.gnu.org/licenses/>.
 */
#include "common.h"

#if defined(SOUL_AT32_VENDOR)

#include "hardware/hardware.h"

#include "at32f402_405.h"
#include "soul_vendor.h"
#include "tusb.h"

#if !defined(SOUL_RESCUE_MAX_FAILED)
#define SOUL_RESCUE_MAX_FAILED 3
#endif

#define SOUL_ML2_UPDATER_FLAG 0x96969696u
#define SOUL_RY_MAILBOX_ADDR 0x08004800u
#define SOUL_RY_MAILBOX 0x55AA55AAu
#define SOUL_RY_HEADER_ADDR 0x08005000u

extern const uint32_t g_pfnVectors[];
extern uint32_t _board_rescue[];          // 4 words of RAM no one else uses
extern volatile uint32_t _board_bootloader_flag[];
extern const uint8_t _sa_page[];
extern const uint8_t _soul_app_end[];
extern uint32_t _estack[];
extern uint32_t _sidata[], _sdata[], _edata[], _sbss[], _ebss[];
extern void SystemInit(void);
extern void __libc_init_array(void);
extern int main(void);

// build.py fills in length and crc after linking
__attribute__((section(".soul_image"), used)) const soul_image_t soul_image = {
    .magic = SOUL_IMAGE_MAGIC,
    .length = 0,
    .crc = 0,
    .vendor = SOUL_AT32_VENDOR,
};

#if SOUL_AT32_VENDOR == SOUL_VENDOR_RONGYUAN
// RongYuan's bootloader starts the app only when these 14 bytes are there
__attribute__((section(".vendor_header"), used)) const char soul_ry_header[17] =
    "AT32F405 8KMKB  ";
#endif

//--------------------------------------------------------------------+
// Leaving
//--------------------------------------------------------------------+

static volatile bool soul_ram_ready; // .data/.bss set up (Reset_Handler)

static void soul_wdt_feed(void) { WDT->cmd = WDT_CMD_RELOAD; }

#if SOUL_AT32_VENDOR == SOUL_VENDOR_RONGYUAN
// Last resort when the mailbox page cannot be written: erase the page with
// RongYuan's header (and our own vectors), so the bootloader stays in the
// updater. Runs from RAM, since the page it erases holds our own code.
__attribute__((section(".ramfunc"), noinline, long_call, noreturn))
static void soul_ry_erase_header_and_reset(void) {
  FLASH->unlock = FLASH_UNLOCK_KEY1;
  FLASH->unlock = FLASH_UNLOCK_KEY2;
  while (FLASH->sts_bit.obf)
    ;
  FLASH->sts = FLASH_PRGMERR_FLAG | FLASH_EPPERR_FLAG | FLASH_ODF_FLAG;
  FLASH->ctrl_bit.secers = TRUE;
  FLASH->addr = SOUL_RY_HEADER_ADDR;
  FLASH->ctrl_bit.erstr = TRUE;
  while (FLASH->sts_bit.obf)
    WDT->cmd = WDT_CMD_RELOAD;
  FLASH->ctrl_bit.secers = FALSE;
  __DSB();
  SCB->AIRCR = (0x5FAUL << SCB_AIRCR_VECTKEY_Pos) |
               (SCB->AIRCR & SCB_AIRCR_PRIGROUP_Msk) | SCB_AIRCR_SYSRESETREQ_Msk;
  __DSB();
  for (;;)
    ;
}

// The bootloader stays in the updater when this word holds 0x55AA55AA
static bool soul_ry_set_mailbox(void) {
  volatile const uint32_t *box = (volatile const uint32_t *)SOUL_RY_MAILBOX_ADDR;
  if (*box == SOUL_RY_MAILBOX)
    return true;
  flash_unlock();
  flash_flag_clear(FLASH_PRGMERR_FLAG | FLASH_EPPERR_FLAG | FLASH_ODF_FLAG);
  if (*box != 0xFFFFFFFFu)
    // The page holds nothing but the mailbox
    flash_sector_erase(SOUL_RY_MAILBOX_ADDR);
  if (*box == 0xFFFFFFFFu)
    flash_word_program(SOUL_RY_MAILBOX_ADDR, SOUL_RY_MAILBOX);
  flash_lock();
  return *box == SOUL_RY_MAILBOX;
}
#endif

// Erase Soul's own pages: the wiring block and the settings (wear-leveling).
// Used on the way back to the stock firmware, which keeps its own settings in
// that area on some boards.
static void soul_erase_own_pages(void) {
  const uint32_t first =
      ((uint32_t)_sa_page - FLASH_BASE) / FLASH_SECTOR_SIZE;
  for (uint32_t s = first; s < FLASH_NUM_SECTORS; s++) {
    soul_wdt_feed();
    flash_erase(s);
  }
}

static bool soul_bpr_ok;

static void soul_rescue_store(const soul_rescue_t *r) {
  const uint32_t *w = (const uint32_t *)r;
  if (soul_bpr_ok) {
    for (uint32_t i = 0; i < 4; i++)
      ertc_bpr_data_write((ertc_dt_type)(ERTC_DT17 + i), w[i]);
  } else {
    for (uint32_t i = 0; i < 4; i++)
      _board_rescue[i] = w[i];
  }
}

static void soul_rescue_load(soul_rescue_t *r) {
  // The battery-domain registers survive a reset (not a power cut). If this
  // chip will not keep a test value there, 4 words at the top of RAM do.
  crm_periph_clock_enable(CRM_PWC_PERIPH_CLOCK, TRUE);
  pwc_battery_powered_domain_access(TRUE);
  const uint32_t keep = ertc_bpr_data_read(ERTC_DT20);
  ertc_bpr_data_write(ERTC_DT20, keep ^ 0xA5A5A5A5u);
  soul_bpr_ok = ertc_bpr_data_read(ERTC_DT20) == (keep ^ 0xA5A5A5A5u);
  ertc_bpr_data_write(ERTC_DT20, keep);
  uint32_t *w = (uint32_t *)r;
  for (uint32_t i = 0; i < 4; i++)
    w[i] = soul_bpr_ok ? ertc_bpr_data_read((ertc_dt_type)(ERTC_DT17 + i))
                       : _board_rescue[i];
}

static void soul_request(uint32_t request) {
  soul_rescue_t r;
  soul_rescue_load(&r);
  if (r.magic != SOUL_RESCUE_MAGIC) {
    r.magic = SOUL_RESCUE_MAGIC;
    r.failed = 0;
    r.boots = 0;
  }
  r.request = request;
  soul_rescue_store(&r);
}

__attribute__((noreturn)) static void soul_leave_now(uint32_t request,
                                                     bool keep_settings) {
  __disable_irq();
  if (!keep_settings)
    soul_erase_own_pages();
  if (request == SOUL_REQUEST_ROM) {
    // The next start (before the watchdog) jumps to the chip's own updater
    soul_request(SOUL_REQUEST_ROM);
  } else {
#if SOUL_AT32_VENDOR == SOUL_VENDOR_MADLIONS_V2
    _board_bootloader_flag[0] = SOUL_ML2_UPDATER_FLAG;
#elif SOUL_AT32_VENDOR == SOUL_VENDOR_RONGYUAN
    if (!soul_ry_set_mailbox() && soul_ram_ready)
      soul_ry_erase_header_and_reset();
#endif
  }
  __DSB();
  NVIC_SystemReset();
  for (;;)
    ;
}

void soul_vendor_leave(uint32_t request, bool keep_settings) {
  if (soul_ram_ready && __get_IPSR() == 0) {
    // Let the PC see the keyboard go before it comes back as the updater
    tud_disconnect();
    const uint32_t start = DWT->CYCCNT;
    while (DWT->CYCCNT - start < (F_CPU / 1000) * 30)
      soul_wdt_feed();
  }
  soul_leave_now(request, keep_settings);
}

//--------------------------------------------------------------------+
// Start-up
//--------------------------------------------------------------------+

static bool soul_image_ok(void) {
  const volatile soul_image_t *img = (const volatile soul_image_t *)&soul_image;
  const uint32_t base = (uint32_t)g_pfnVectors;
  const uint32_t len = img->length;
  const uint32_t min = (uint32_t)_soul_app_end - base;
  const uint32_t max = (uint32_t)_sa_page - base;
  if (img->magic != SOUL_IMAGE_MAGIC || img->vendor != SOUL_AT32_VENDOR ||
      (len & 3) != 0 || len < min || len > max)
    return false;
  const uint32_t at = ((uint32_t)&soul_image - base) / 4;
  return soul_image_crc_sw(g_pfnVectors, len / 4, at + 1, at + 2) == img->crc;
}

// Whatever the maker's bootloader left running is stopped and reset
static void soul_quiesce(void) {
  SysTick->CTRL = 0;
  SysTick->LOAD = 0;
  SysTick->VAL = 0;
  for (uint32_t i = 0; i < 8; i++) {
    NVIC->ICER[i] = 0xFFFFFFFFu;
    NVIC->ICPR[i] = 0xFFFFFFFFu;
  }
  // Only peripherals this chip has (reserved bits left alone); not the PWC
  static const uint32_t ahb1 = (1u << 0) | (1u << 1) | (1u << 2) | (1u << 3) |
                               (1u << 5) | (1u << 12) | (1u << 22) |
                               (1u << 24) | (1u << 29);
  static const uint32_t ahb2 = 1u << 7;
  static const uint32_t apb1 =
      (1u << 0) | (1u << 1) | (1u << 2) | (1u << 4) | (1u << 5) | (1u << 7) |
      (1u << 8) | (1u << 11) | (1u << 14) | (1u << 15) | (1u << 17) |
      (1u << 18) | (1u << 19) | (1u << 20) | (1u << 21) | (1u << 22) |
      (1u << 23) | (1u << 25) | (1u << 30) | (1u << 31);
  static const uint32_t apb2 = (1u << 0) | (1u << 4) | (1u << 5) | (1u << 8) |
                               (1u << 12) | (1u << 14) | (1u << 16) |
                               (1u << 17) | (1u << 18) | (1u << 20) |
                               (1u << 29) | (1u << 31);
  CRM->ahbrst1 |= ahb1;
  CRM->ahbrst2 |= ahb2;
  CRM->apb1rst |= apb1;
  CRM->apb2rst |= apb2;
  __DSB();
  CRM->ahbrst1 &= ~ahb1;
  CRM->ahbrst2 &= ~ahb2;
  CRM->apb1rst &= ~apb1;
  CRM->apb2rst &= ~apb2;
  __DSB();
}

__attribute__((noreturn, used)) void soul_reset_c(void) {
  __disable_irq();
  SCB->VTOR = (uint32_t)g_pfnVectors;
  __DSB();
  __ISB();
  soul_quiesce();

  if (!soul_image_ok())
    soul_leave_now(SOUL_REQUEST_UPDATER, true);

  uint32_t *src = _sidata, *dst = _sdata;
  while (dst < _edata)
    *dst++ = *src++;
  for (dst = _sbss; dst < _ebss;)
    *dst++ = 0;
  soul_ram_ready = true;

  SystemInit(); // build.py points its VTOR at our table too
  SCB->VTOR = (uint32_t)g_pfnVectors;
  __DSB();
  __ISB();
  __libc_init_array();
  main();
  soul_leave_now(SOUL_REQUEST_UPDATER, true);
}

// The maker's bootloader may not have set the stack pointer from our table
__attribute__((naked, noreturn)) void Reset_Handler(void) {
  __asm volatile("ldr r0, =_estack\n"
                 "mov sp, r0\n"
                 "b soul_reset_c\n");
}

static soul_rescue_t soul_rescue;
static bool soul_rescue_done;

static void soul_wdt_start(void) {
  // ~6.5 s at the typical 40 kHz LICK. A reset stops it again, so neither
  // updater is ever bitten.
  wdt_enable();
  wdt_register_write_enable(TRUE);
  wdt_divider_set(WDT_CLK_DIV_64);
  wdt_reload_value_set(4095);
  while (wdt_flag_get(WDT_DIVF_UPDATE_FLAG) != RESET ||
         wdt_flag_get(WDT_RLDF_UPDATE_FLAG) != RESET)
    ;
  wdt_register_write_enable(FALSE);
  wdt_counter_reload();
}

void soul_vendor_start(void) {
#if SOUL_AT32_VENDOR == SOUL_VENDOR_MADLIONS_V2
  // A request for the updater that the updater has not used up
  if (_board_bootloader_flag[0] == SOUL_ML2_UPDATER_FLAG)
    _board_bootloader_flag[0] = 0;
#endif
  const bool power_on = crm_flag_get(CRM_POR_RESET_FLAG) == SET;
  const bool wdt = crm_flag_get(CRM_WDT_RESET_FLAG) == SET;
  crm_flag_clear(CRM_ALL_RESET_FLAG);

  soul_rescue_load(&soul_rescue);
  const soul_rescue_action_t action =
      soul_rescue_boot(&soul_rescue, power_on, wdt, SOUL_RESCUE_MAX_FAILED);
  soul_rescue_store(&soul_rescue);

  if (action == SOUL_RESCUE_ROM)
    board_vendor_rom_jump();
  if (action == SOUL_RESCUE_UPDATER)
    soul_leave_now(SOUL_REQUEST_UPDATER, true);

  soul_wdt_start();
}

void soul_vendor_task(void) {
  soul_wdt_feed();
  if (!soul_rescue_done && tud_mounted()) {
    soul_rescue_done = true;
    soul_rescue_mounted(&soul_rescue);
    soul_rescue_store(&soul_rescue);
  }
}

//--------------------------------------------------------------------+
// Faults: back to the maker's updater
//--------------------------------------------------------------------+

void NMI_Handler(void) { soul_leave_now(SOUL_REQUEST_UPDATER, true); }
void HardFault_Handler(void) { soul_leave_now(SOUL_REQUEST_UPDATER, true); }
void MemManage_Handler(void) { soul_leave_now(SOUL_REQUEST_UPDATER, true); }
void BusFault_Handler(void) { soul_leave_now(SOUL_REQUEST_UPDATER, true); }
void UsageFault_Handler(void) { soul_leave_now(SOUL_REQUEST_UPDATER, true); }

#endif
