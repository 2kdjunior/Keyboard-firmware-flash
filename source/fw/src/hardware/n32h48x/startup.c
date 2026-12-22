/*
 * Soul N32H48x start-up, behind the maker's own bootloader (Luminkey
 * Magger60 HE; MCHOSE's N32H boards use the same one): vector table at
 * 0x08008000, the image check, and the rescue that sends the keyboard back
 * to the maker's updater when Soul cannot run (docs/NATIONS.md "Safety
 * net"):
 *
 *  1. The maker's bootloader starts a watchdog (about 2 s) at every start
 *     and it cannot be stopped: Soul feeds it from its first instruction.
 *     A hang therefore resets the keyboard.
 *  2. Image check: a CRC over the whole image (include/soul_vendor.h,
 *     soul_image_t; build.py fills it in) at every start. A damaged image
 *     goes to the updater.
 *  3. Failed-start counter (src/soul_rescue.c, kept in RAM the bootloader
 *     leaves alone, with a check word): a start counts as failed until a PC
 *     has set the keyboard up over USB. After SOUL_RESCUE_MAX_FAILED failed
 *     starts in a row, or one watchdog reset, the next start goes to the
 *     updater. A power-on clears the count.
 *  4. Every fault handler, and main() returning, go to the updater.
 *  5. Esc held at plug-in (BOOTMAGIC_KEY) and the program's "update mode"
 *     button do the same. The maker's own way in stays too (Magger60: Esc +
 *     left Ctrl held at plug-in, read by the bootloader itself).
 *
 * "Go to the updater" = what the stock firmware does: set bit 0 of byte 0
 * of the sector at 0x0802C000 (the rest of that sector written back as it
 * was) and reset. If that will not take, the app-ID sector (0x08028000,
 * written with Soul's own image) is erased: the bootloader then starts no
 * app at all and waits for a new image.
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
#include "soul_vendor.h"
#include "tusb.h"

#if !defined(SOUL_RESCUE_MAX_FAILED)
#define SOUL_RESCUE_MAX_FAILED 3
#endif

extern uint32_t _estack[], _sidata[], _sdata[], _edata[], _sbss[], _ebss[];
extern const uint8_t _soul_app_end[];
extern int main(void);
extern void __libc_init_array(void);

void Reset_Handler(void);
void Default_Handler(void);
void n32h_reset_c(void);

#define WEAK __attribute__((weak, alias("Default_Handler")))
void SVC_Handler(void) WEAK;
void DebugMon_Handler(void) WEAK;
void PendSV_Handler(void) WEAK;
void SysTick_Handler(void) WEAK;
void USB_HS_IRQHandler(void) WEAK;
void NMI_Handler(void);
void HardFault_Handler(void);
void MemManage_Handler(void);
void BusFault_Handler(void);
void UsageFault_Handler(void);

// Named like ST's start-up files: build.py and the emulator check look for it
#pragma GCC diagnostic push
#pragma GCC diagnostic ignored "-Woverride-init"
__attribute__((section(".isr_vector"), used)) void (*const g_pfnVectors[N32H_NUM_VECTORS])(void) = {
    (void (*)(void))(uintptr_t)_estack,
    Reset_Handler,
    NMI_Handler,
    HardFault_Handler,
    MemManage_Handler,
    BusFault_Handler,
    UsageFault_Handler,
    0,
    0,
    0,
    0,
    SVC_Handler,
    DebugMon_Handler,
    0,
    PendSV_Handler,
    SysTick_Handler,
    [16 ... N32H_NUM_VECTORS - 1] = Default_Handler,
    [16 + USB_HS_IRQn] = USB_HS_IRQHandler,
};
#pragma GCC diagnostic pop

// Right after the vector table; build.py fills in length and crc
__attribute__((section(".soul_image"), used)) const soul_image_t soul_image = {
    .magic = SOUL_IMAGE_MAGIC,
    .length = 0,
    .crc = 0,
    .vendor = SOUL_VENDOR_N32H,
};

//--------------------------------------------------------------------+
// Rescue state: in a RAM block of its own (linker script, .n32h_rescue at
// 0x20025F00, the address open-magger60 found the maker's bootloader leaves
// alone across a reset), with a check word, since the reset flags may have
// been cleared by the bootloader already
//--------------------------------------------------------------------+

typedef struct {
  soul_rescue_t r;
  uint32_t check;
} n32h_rescue_t;

__attribute__((section(".n32h_rescue"), used)) static volatile n32h_rescue_t n32h_rescue_ram;
static soul_rescue_t n32h_rescue;
static bool n32h_rescue_done;
static volatile bool n32h_ram_ready;

static uint32_t n32h_rescue_check(const soul_rescue_t *r) {
  return r->magic ^ (r->failed * 0x9E3779B1u) ^ (r->boots * 0x85EBCA77u) ^ r->request ^
         0x5A5AA5A5u;
}

static void n32h_rescue_load(soul_rescue_t *r, bool *ok) {
  r->magic = n32h_rescue_ram.r.magic;
  r->failed = n32h_rescue_ram.r.failed;
  r->boots = n32h_rescue_ram.r.boots;
  r->request = n32h_rescue_ram.r.request;
  *ok = n32h_rescue_ram.check == n32h_rescue_check(r);
}

static void n32h_rescue_store(const soul_rescue_t *r) {
  n32h_rescue_ram.r.magic = r->magic;
  n32h_rescue_ram.r.failed = r->failed;
  n32h_rescue_ram.r.boots = r->boots;
  n32h_rescue_ram.r.request = r->request;
  n32h_rescue_ram.check = n32h_rescue_check(r);
}

static void n32h_erase_own(void) {
  for (uint32_t a = N32H_OWN_FIRST; a < N32H_OWN_END; a += N32H_FLASH_SECTOR)
    n32h_flash_erase_sector(a);
}

__attribute__((noreturn)) static void n32h_leave_now(bool keep_settings) {
  __disable_irq();
  n32h_wdt_feed();
  if (n32h_ram_ready) {
    if (!keep_settings)
      n32h_erase_own();
    if (!n32h_flash_set_boot_flag())
      n32h_flash_erase_app_id();
  }
  // (Without RAM set up the 8-byte flash writes cannot run: the watchdog
  // or the start counter then takes the keyboard to the updater)
  n32h_wdt_feed();
  __DSB();
  NVIC_SystemReset();
  for (;;)
    ;
}

void n32h_leave(bool keep_settings) {
  if (n32h_ram_ready && __get_IPSR() == 0 && tud_inited()) {
    // Let the PC see the keyboard go before it comes back as the updater
    tud_disconnect();
    const uint32_t start = DWT->CYCCNT;
    while (DWT->CYCCNT - start < (F_CPU / 1000) * 30)
      n32h_wdt_feed();
  }
  n32h_leave_now(keep_settings);
}

void n32h_rescue_start(void) {
  const uint32_t sts = N32H_RCC_CTRLSTS;
  N32H_RCC_CTRLSTS |= N32H_RST_RMRSTF;
  bool ok;
  n32h_rescue_load(&n32h_rescue, &ok);
  const bool power_on = (sts & N32H_RST_POR) != 0 || !ok;
  const bool wdt = (sts & N32H_RST_IWDG) != 0;
  const soul_rescue_action_t action =
      soul_rescue_boot(&n32h_rescue, power_on, wdt, SOUL_RESCUE_MAX_FAILED);
  n32h_rescue_store(&n32h_rescue);
  if (action != SOUL_RESCUE_RUN)
    n32h_leave_now(true);
}

void n32h_rescue_task(void) {
  n32h_wdt_feed();
  if (!n32h_rescue_done && tud_mounted()) {
    n32h_rescue_done = true;
    soul_rescue_mounted(&n32h_rescue);
    n32h_rescue_store(&n32h_rescue);
  }
}

//--------------------------------------------------------------------+
// Image check and reset
//--------------------------------------------------------------------+

static bool n32h_image_ok(void) {
  const volatile soul_image_t *img = (const volatile soul_image_t *)&soul_image;
  const uint32_t base = (uint32_t)g_pfnVectors;
  const uint32_t len = img->length;
  const uint32_t min = (uint32_t)_soul_app_end - base;
  const uint32_t max = N32H_APP_END - base;
  if (img->magic != SOUL_IMAGE_MAGIC || img->vendor != SOUL_VENDOR_N32H || (len & 3) != 0 ||
      len < min || len > max)
    return false;
  const uint32_t at = ((uint32_t)&soul_image - base) / 4;
  return soul_image_crc_sw((const uint32_t *)g_pfnVectors, len / 4, at + 1, at + 2) == img->crc;
}

// What the bootloader may leave running: SysTick and its interrupts
static void n32h_quiesce(void) {
  SysTick->CTRL = 0;
  SysTick->LOAD = 0;
  SysTick->VAL = 0;
  for (uint32_t i = 0; i < 8; i++) {
    NVIC->ICER[i] = 0xFFFFFFFFu;
    NVIC->ICPR[i] = 0xFFFFFFFFu;
  }
}

void Default_Handler(void) { n32h_leave_now(true); }
void NMI_Handler(void) { n32h_leave_now(true); }
void HardFault_Handler(void) { n32h_leave_now(true); }
void MemManage_Handler(void) { n32h_leave_now(true); }
void BusFault_Handler(void) { n32h_leave_now(true); }
void UsageFault_Handler(void) { n32h_leave_now(true); }

__attribute__((noreturn, used)) void n32h_reset_c(void) {
  n32h_wdt_feed();
  SCB->VTOR = (uint32_t)g_pfnVectors;
  SCB->CPACR |= 0xFu << 20; // CP10 / CP11: the FPU
  __DSB();
  __ISB();
  n32h_quiesce();

  // RAM first: the flash writes of the way out run from RAM
  uint32_t *src = _sidata, *dst = _sdata;
  while (dst < _edata)
    *dst++ = *src++;
  for (dst = _sbss; dst < _ebss;)
    *dst++ = 0;
  n32h_ram_ready = true;
  n32h_wdt_feed();

  if (!n32h_image_ok())
    n32h_leave_now(true);

  __libc_init_array();
  main();
  n32h_leave_now(true);
}

// First instruction: feed the maker's watchdog. Interrupts stay off until
// board_init has set things up.
__attribute__((naked, noreturn)) void Reset_Handler(void) {
  __asm volatile("cpsid i\n"
                 "ldr r0, =0x40001800\n"
                 "ldr r1, =0xAAAA\n"
                 "str r1, [r0]\n"
                 "ldr r0, =_estack\n"
                 "mov sp, r0\n"
                 "b n32h_reset_c\n");
}
