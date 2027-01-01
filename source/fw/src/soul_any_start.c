/*
 * Start-up, image check and rescue of the movable images on chips whose port
 * was made for them (include/soul_any.h). The same rules as Soul AT32's
 * vendor builds (include/soul_vendor.h): a damaged image, three starts in a
 * row that no PC set up, a watchdog reset or a fault go back to the maker's
 * updater, the way the PC side filled in.
 *
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version. See <https://www.gnu.org/licenses/>.
 */
#include "common.h"

#if defined(SOUL_ANY_START)

#include "hardware/hardware.h"

#include "any_chip.h"
#include "soul_any.h"
#include "tusb.h"
#include "wear_leveling.h"

extern uint32_t _estack[], _sidata[], _sdata[], _edata[], _sbss[], _ebss[];
extern const uint8_t _soul_app_end[];
extern const uint32_t g_pfnVectors[];
extern int main(void);
extern void __libc_init_array(void);

__attribute__((section(".soul_image"), used)) const soul_image_t soul_image = {
    .magic = SOUL_IMAGE_MAGIC,
    .length = 0,
    .crc = 0,
    .vendor = SOUL_VENDOR_ANY,
};

//--------------------------------------------------------------------+
// What survives a reset: five backup registers, or five words at the top of
// RAM when the chip will not keep a test value there
//--------------------------------------------------------------------+

extern volatile uint32_t _any_keep[]; // linker script, above the stack
static bool any_bkp_ok, any_ram_ready, any_done;
static soul_rescue_t any_r;
static uint32_t any_usb;

#if !defined(ANY_KEEP_FN) // (a chip with 16-bit registers has its own two)
#define any_hw_keep_get(i) (*any_hw_keep(i))
#define any_hw_keep_set(i, v) (*any_hw_keep(i) = (v))
#endif

static uint32_t any_keep_read(uint32_t i) {
  return any_bkp_ok ? any_hw_keep_get(i) : _any_keep[i];
}

static void any_keep_write(uint32_t i, uint32_t v) {
  if (any_bkp_ok)
    any_hw_keep_set(i, v);
  else
    _any_keep[i] = v;
}

static void any_keep_open(void) {
  any_hw_backup_open();
  any_bkp_ok = false;
  const uint32_t was = any_hw_keep_get(4), test = was ^ 0xA5A5A5A5u;
  any_hw_keep_set(4, test);
  any_bkp_ok = any_hw_keep_get(4) == test;
  any_hw_keep_set(4, was);
}

static void any_load(soul_rescue_t *r) {
  any_keep_open();
  r->magic = any_keep_read(0);
  r->failed = any_keep_read(1);
  r->boots = any_keep_read(2);
  r->request = any_keep_read(3);
}

static void any_store(const soul_rescue_t *r) {
  any_keep_write(0, r->magic);
  any_keep_write(1, r->failed);
  any_keep_write(2, r->boots);
  any_keep_write(3, r->request);
}

static void any_request(uint32_t request) {
  soul_rescue_t r;
  any_load(&r);
  if (r.magic != SOUL_RESCUE_MAGIC) {
    r.magic = SOUL_RESCUE_MAGIC;
    r.failed = r.boots = 0;
  }
  r.request = request;
  any_store(&r);
}

__attribute__((noreturn)) static void any_restart(void) {
  __DSB();
  NVIC_SystemReset();
  for (;;)
    ;
}

__attribute__((noreturn)) static void any_leave_now(uint32_t request, bool keep) {
  __disable_irq();
  any_hw_feed();
  if (!keep)
    any_hw_erase_pages();
  if (request == SOUL_REQUEST_ROM || soul_any_way_rom())
    any_request(SOUL_REQUEST_ROM);
  if (request != SOUL_REQUEST_ROM)
    soul_any_way_out();
  any_restart();
}

void any_leave(uint32_t request, bool keep_settings) {
  if (any_ram_ready && __get_IPSR() == 0 && tud_inited()) {
    if (keep_settings)
      wear_leveling_task(true); // what waits in the cache goes to flash first
    tud_disconnect();
    const uint32_t start = DWT->CYCCNT;
    while (DWT->CYCCNT - start < (F_CPU / 1000) * 30)
      any_hw_feed();
  }
  any_leave_now(request, keep_settings);
}

uint32_t any_usb_taken(void) { return any_usb; }

void any_usb_retry(uint32_t request) {
  __disable_irq();
  any_request(request);
  any_restart();
}

uint32_t any_tries(void) {
  const uint32_t w = any_keep_read(4);
  return (w & 0xFFFFFF00u) == 0x54525900u ? w & 0xFFu : 0; // "TRY"
}

void any_set_tries(uint32_t n) { any_keep_write(4, 0x54525900u | (n & 0xFFu)); }

void any_rescue_start(void) {
  bool power_on, wdt;
  any_hw_reset_cause(&power_on, &wdt);
  any_load(&any_r);
  const soul_rescue_action_t action =
      soul_rescue_boot_usb(&any_r, power_on, wdt, SOUL_RESCUE_MAX_FAILED, &any_usb);
  any_store(&any_r);
  if (power_on)
    any_set_tries(0);
  if (action == SOUL_RESCUE_ROM) {
    // The chip is as after a reset: its own loader starts from here
    const uint32_t at = soul_any_way_rom() ? soul_any_way_rom() : ANY_ROM_BASE;
    if (at) {
      any_hw_quiesce();
      SCB->VTOR = at;
      const uint32_t sp = ((const volatile uint32_t *)at)[0];
      const uint32_t pc = ((const volatile uint32_t *)at)[1];
      __DSB();
      __ISB();
      __asm volatile("msr msp, %0\n"
                     "cpsie i\n"
                     "bx %1\n"
                     :
                     : "r"(sp), "r"(pc));
      __builtin_unreachable();
    }
  }
  if (action == SOUL_RESCUE_UPDATER)
    any_leave_now(SOUL_REQUEST_UPDATER, true);
  any_hw_wdt_start();
}

void any_rescue_task(void) {
  any_hw_feed();
  if (!any_done && tud_mounted()) {
    any_done = true;
    soul_rescue_mounted(&any_r);
    any_store(&any_r);
  }
}

//--------------------------------------------------------------------+
// Reset
//--------------------------------------------------------------------+

static bool any_image_ok(void) {
  const volatile soul_image_t *img = (const volatile soul_image_t *)&soul_image;
  const uint32_t base = (uint32_t)g_pfnVectors, len = img->length;
  const uint32_t min = (uint32_t)_soul_app_end - base;
  if (img->magic != SOUL_IMAGE_MAGIC || img->vendor != SOUL_VENDOR_ANY || (len & 3) ||
      len < min || base >= SOUL_ANY_CFG->pages ||
      len > SOUL_ANY_CFG->pages - base)
    return false;
  const uint32_t at = ((uint32_t)&soul_image - base) / 4;
  return soul_image_crc_sw(g_pfnVectors, len / 4, at + 1, at + 2) == img->crc;
}

void Default_Handler(void) { any_leave_now(SOUL_REQUEST_UPDATER, true); }
#define ANY_FAULT(name)                                                        \
  void name(void) { any_leave_now(SOUL_REQUEST_UPDATER, true); }
ANY_FAULT(NMI_Handler)
ANY_FAULT(HardFault_Handler)
ANY_FAULT(MemManage_Handler)
ANY_FAULT(BusFault_Handler)
ANY_FAULT(UsageFault_Handler)

__attribute__((noreturn, used)) void any_reset_c(void) {
  __disable_irq();
  any_hw_feed();
  SCB->VTOR = (uint32_t)g_pfnVectors;
  SCB->CPACR |= 0xFu << 20; // the FPU
  __DSB();
  __ISB();
  SysTick->CTRL = 0;
  SysTick->LOAD = 0;
  SysTick->VAL = 0;
  for (uint32_t i = 0; i < 8; i++) {
    NVIC->ICER[i] = 0xFFFFFFFFu;
    NVIC->ICPR[i] = 0xFFFFFFFFu;
  }
  // Before RAM is cleared: what the maker's bootloader left there
  soul_any_way_clear();
  if (!any_image_ok())
    any_leave_now(SOUL_REQUEST_UPDATER, true);

  uint32_t *src = _sidata, *dst = _sdata;
  while (dst < _edata)
    *dst++ = *src++;
  for (dst = _sbss; dst < _ebss;)
    *dst++ = 0;
  any_ram_ready = true;
  __libc_init_array();
  main();
  any_leave_now(SOUL_REQUEST_UPDATER, true);
}

// The maker's bootloader may not have set the stack from our table
__attribute__((naked, noreturn)) void Reset_Handler(void) {
  __asm volatile("cpsid i\n"
                 "ldr r0, =_estack\n"
                 "mov sp, r0\n"
                 "b any_reset_c\n");
}

#endif
