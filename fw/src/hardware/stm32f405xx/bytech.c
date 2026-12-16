/*
 * Soul on Bytech "BY" boards (include/soul_bytech.h): the image header, the
 * start-up checks, the way back to the BY updater, the HS PHY switch and,
 * for a build without a pin map, an analog driver that never reads a pin.
 *
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version. See <https://www.gnu.org/licenses/>.
 */
#include "common.h"

#if defined(SOUL_BYTECH)

#include "hardware/hardware.h"
#include "soul_bytech.h"
#include "soul_vendor.h"

#include "stm32f4xx_hal.h"
#include "tusb.h"

extern const uint32_t g_pfnVectors[];
extern const uint8_t _soul_app_end[];

// build.py fills in length and crc after linking (same rules as the AT32
// vendor builds, include/soul_vendor.h)
__attribute__((section(".soul_image"), used)) const soul_image_t soul_image = {
    .magic = SOUL_IMAGE_MAGIC,
    .length = 0,
    .crc = 0,
    .vendor = SOUL_VENDOR_BYTECH,
};

#if defined(SOUL_NO_BOARD)
#define SOUL_BY_BOARD_FLAG 0u
#else
#define SOUL_BY_BOARD_FLAG SOUL_BY_FLAG_BOARD
#endif
#if defined(SOUL_BYTECH_HS_PHY)
#define SOUL_BY_PHY_FLAG SOUL_BY_FLAG_HS_PHY
#else
#define SOUL_BY_PHY_FLAG 0u
#endif

// SOUL_BY_FLAG_OFFER is never set here: the way back to the BY updater has
// not been seen working on a board yet (docs/BYTECH.md)
__attribute__((section(".soul_by_info"), used)) const soul_by_info_t
    soul_by_info = {
        .magic = SOUL_BY_INFO_MAGIC,
        .flags = SOUL_BY_BOARD_FLAG | SOUL_BY_PHY_FLAG,
        .window_end = SOUL_BY_WINDOW_END,
};

// F4 flash size register (KB), the same address on Geehy's APM32F4
#define SOUL_BY_FLASH_SIZE_REG 0x1FFF7A22u

bool soul_by_start_ok(void) {
  const volatile soul_image_t *img = (const volatile soul_image_t *)&soul_image;
  const uint32_t base = (uint32_t)g_pfnVectors;
  const uint32_t len = img->length;
  const uint32_t min = (uint32_t)_soul_app_end - base;
  if (base != SOUL_BY_APP_ADDR || img->magic != SOUL_IMAGE_MAGIC ||
      img->vendor != SOUL_VENDOR_BYTECH || (len & 3) != 0 || len < min ||
      len > SOUL_BY_WINDOW_END - base)
    return false;
  const uint32_t at = ((uint32_t)&soul_image - base) / 4;
  if (soul_image_crc_sw(g_pfnVectors, len / 4, at + 1, at + 2) != img->crc)
    return false;
  // The settings sector must exist (a 256 KB part ends at 0x08040000)
  const uint32_t kb = *(const volatile uint16_t *)SOUL_BY_FLASH_SIZE_REG;
  return kb >= FLASH_SIZE / 1024;
}

uint32_t soul_by_trailer(void) {
  const uint32_t from = ((uint32_t)_soul_app_end + 3u) & ~3u;
  return soul_by_find_trailer((const uint8_t *)SOUL_BY_HEADER_ADDR,
                              (const uint8_t *)SOUL_BY_HEADER_ADDR,
                              SOUL_BY_HEADER_ADDR, from, SOUL_BY_WINDOW_END);
}

static void soul_by_feed(void) { IWDG->KR = 0xAAAA; }

static void soul_by_flash_wait(void) {
  while (FLASH->SR & FLASH_SR_BSY)
    soul_by_feed();
}

// Program the trailer tag to 0x00, one byte at a time (the tag need not be
// word aligned, and byte programming works at any supply voltage). Only
// clears bits: nothing is erased, and no other byte is written.
static void soul_by_zero_trailer(uint32_t at) {
  if (at < (uint32_t)_soul_app_end || at < SOUL_BY_APP_ADDR ||
      at + SOUL_BY_TAG_LEN > SOUL_BY_WINDOW_END)
    return;
  if (FLASH->CR & FLASH_CR_LOCK) {
    FLASH->KEYR = FLASH_KEY1;
    FLASH->KEYR = FLASH_KEY2;
  }
  soul_by_flash_wait();
  FLASH->SR = FLASH_SR_EOP | FLASH_SR_SOP | FLASH_SR_WRPERR |
              FLASH_SR_PGAERR | FLASH_SR_PGPERR | FLASH_SR_PGSERR;
  FLASH->CR = FLASH_CR_PG; // PSIZE 0: byte
  for (uint32_t i = 0; i < SOUL_BY_TAG_LEN; i++) {
    *(volatile uint8_t *)(at + i) = 0x00;
    __DSB();
    soul_by_flash_wait();
  }
  FLASH->CR = 0;
  FLASH->CR = FLASH_CR_LOCK;
}

void soul_by_leave(void) {
  __disable_irq();
  soul_by_feed();
  const uint32_t at = soul_by_trailer();
  if (at)
    soul_by_zero_trailer(at);
  // Installed some other way (no header or trailer): a plain reset, as the
  // stock firmware does for its report 0x11
  __DSB();
  NVIC_SystemReset();
  for (;;)
    ;
}

//--------------------------------------------------------------------+
// Start-up: replaces the startup file's (weak) Reset_Handler
//--------------------------------------------------------------------+

extern uint32_t _sidata[], _sdata[], _edata[], _sbss[], _ebss[];
extern void SystemInit(void);
extern void __libc_init_array(void);
extern int main(void);

// The BY bootloader may jump here with its USB interrupt enabled and
// pending. Before anything of ours can take an interrupt: interrupts off,
// every NVIC line disabled and cleared, SysTick stopped, our vector table.
// board_init (board_quiesce) resets the peripherals and turns interrupts
// back on.
__attribute__((noreturn, used)) void soul_by_reset_c(void) {
  __disable_irq();
  SysTick->CTRL = 0;
  SysTick->LOAD = 0;
  SysTick->VAL = 0;
  for (uint32_t i = 0; i < 8; i++) {
    NVIC->ICER[i] = 0xFFFFFFFFu;
    NVIC->ICPR[i] = 0xFFFFFFFFu;
  }
  SCB->VTOR = (uint32_t)g_pfnVectors;
  __DSB();
  __ISB();

  uint32_t *src = _sidata, *dst = _sdata;
  while (dst < _edata)
    *dst++ = *src++;
  for (dst = _sbss; dst < _ebss;)
    *dst++ = 0;

  SystemInit(); // build.py points its VTOR at our table too
  __libc_init_array();
  main();
  soul_by_leave();
}

// The bootloader may not have set the stack pointer from our table
__attribute__((naked, noreturn)) void Reset_Handler(void) {
  __asm volatile("ldr r0, =_estack\n"
                 "mov sp, r0\n"
                 "b soul_by_reset_c\n");
}

// Faults: back to the BY updater (HardFault_Handler is in board.c)
void NMI_Handler(void) { soul_by_leave(); }
void MemManage_Handler(void) { soul_by_leave(); }
void BusFault_Handler(void) { soul_by_leave(); }
void UsageFault_Handler(void) { soul_by_leave(); }

#if defined(SOUL_BYTECH_HS_PHY)
void soul_by_hs_phy_init(void) {
  // The stock HERO 68 HE 0x0320 firmware at 0x0801A744-0x0801A770, on its
  // high-speed path (after PB14/PB15 are set to AF12): OTG_HS + 0x200, 0x204
  // and 0x210 |= 1 (Geehy's USB_SWITCH, POWERON_CORE, OTG_SUSPENDM in vsf's
  // usb_common.c), 0x224 |= 7 (PHY trim)
  volatile uint32_t *phy = (volatile uint32_t *)(USB_OTG_HS_PERIPH_BASE + 0x200u);
  phy[0x00 / 4] |= 1u;
  phy[0x04 / 4] |= 1u;
  phy[0x10 / 4] |= 1u;
  phy[0x24 / 4] |= 7u;
}
#endif

#if defined(SOUL_NO_BOARD)
//--------------------------------------------------------------------+
// No pin map: an analog driver that never touches a pin. Every key reads
// as resting, so nothing is ever pressed. The frame count still steps, so
// the matrix calibration and scan run as usual.
//--------------------------------------------------------------------+

static uint32_t soul_by_frames;

void analog_init(void) {}

void analog_task(void) { soul_by_frames++; }

uint16_t analog_read(uint8_t key) {
  (void)key;
  return ADC_MAX_VALUE;
}

uint32_t analog_frame_count(void) { return soul_by_frames; }

uint32_t analog_frame_cycles(void) { return board_cycle_count(); }

uint32_t analog_num_columns(void) { return 0; }

uint32_t analog_column_keys(uint32_t column, uint8_t *keys) {
  (void)column;
  (void)keys;
  return 0;
}

uint32_t analog_column_seq(uint32_t column) {
  (void)column;
  return 0;
}

uint32_t analog_column_cycles(uint32_t column) {
  (void)column;
  return 0;
}
#endif

#endif
