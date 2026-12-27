/*
 * Soul AT32 behind a keyboard maker's own updater (MadLions V2, RongYuan,
 * NuPhy, Witmod W669): start-up, safety net and the way back. See include/soul_vendor.h.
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
#if defined(SOUL_AT32_UNIVERSAL)
#include "soul_at32.h"
#endif
#include "soul_vendor.h"
#if SOUL_AT32_VENDOR == SOUL_VENDOR_ANY
#include "soul_any.h"
#endif
#include "tusb.h"
#include "wear_leveling.h"
#if SOUL_AT32_VENDOR == SOUL_VENDOR_INSTANT
#include "soul_instant.h"
#endif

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

#if SOUL_AT32_VENDOR == SOUL_VENDOR_W669
// Witmod's bootloader starts the app only with this header (include/
// soul_vendor.h). The info block here is the WIN 68 HE's (SI2828HEARGB,
// stock V3.14.30, as levifrsn63/win68he-re reads it): the Soul HE program
// replaces it with the one from the owner's own stock file before writing,
// so the boot keys are that keyboard's own.
__attribute__((section(".w669_header"), used))
const soul_w669_header_t soul_w669_header = {
    .magic = SOUL_W669_HEADER_MAGIC,
    .info = (const soul_w669_info_t *)(SOUL_W669_HEADER_ADDR +
                                       SOUL_W669_INFO_OFFSET),
    .pad = {0},
    .info_block =
        {
            .id = "SOUL,W669,01,KB,SI,SI2828HEARGB",
            .magic = SOUL_W669_INFO_MAGIC,
            .flags = 0x4A080006u,
            .threshold = 225u,
            .reserved = 0,
            .unpopulated = {0xC1, 0xD1, 0xC1, 0xE1, 0xE1, 0xC1, 0xE1, 0xE1,
                            0xC1, 0xC1, 0xC1, 0xC1, 0xD9, 0xC1, 0xC1, 0xFF},
            .boot_keys = {0x00, 0x00, 0x08, 0x00, 0x10, 0x08, 0x00, 0x00,
                          0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00},
        },
};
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

#if SOUL_AT32_VENDOR == SOUL_VENDOR_W669
// Erase the header sector (0x08010000, nothing else lives in it): Witmod's
// bootloader then stays in update mode (2E3C:2F00) at the next start. The
// sector holds no code, so this runs from flash. If the erase fails, the
// keys of the boot mask held at plug-in still get there.
static void soul_w669_invalidate(void) {
  const volatile uint32_t *h = (const volatile uint32_t *)SOUL_W669_HEADER_ADDR;
  if (h[0] == 0xFFFFFFFFu && h[1] == 0xFFFFFFFFu)
    return;
  WDT->cmd = WDT_CMD_RELOAD;
  flash_unlock();
  flash_flag_clear(FLASH_PRGMERR_FLAG | FLASH_EPPERR_FLAG | FLASH_ODF_FLAG);
  flash_sector_erase(SOUL_W669_HEADER_ADDR);
  flash_lock();
  WDT->cmd = WDT_CMD_RELOAD;
}
#endif

#if SOUL_AT32_VENDOR == SOUL_VENDOR_NUPHY
// NuPhy's bootloader reads bit 0 of the byte at 0x08020800 at every start:
// 1 (an erased sector) = stay in update mode, 0 = start the app. These two
// are the only places Soul writes outside its own pages, and only ever that
// one sector (never the identity block just below it).
static bool soul_nuphy_flag_erased(void) {
  const volatile uint32_t *w = (const volatile uint32_t *)SOUL_NUPHY_FLAG_ADDR;
  for (uint32_t i = 0; i < 16; i++) // the flag byte and the 63 bytes after it
    if (w[i] != 0xFFFFFFFFu)
      return false;
  return true;
}

bool soul_nuphy_armed(void) {
  return (*(const volatile uint8_t *)SOUL_NUPHY_FLAG_ADDR & 1u) != 0;
}

// Arm: erase the flag sector, so the next start stays in NuPhy's updater
static void soul_nuphy_arm(void) {
  if (soul_nuphy_flag_erased())
    return;
  WDT->cmd = WDT_CMD_RELOAD;
  flash_unlock();
  flash_flag_clear(FLASH_PRGMERR_FLAG | FLASH_EPPERR_FLAG | FLASH_ODF_FLAG);
  flash_sector_erase(SOUL_NUPHY_FLAG_ADDR);
  flash_lock();
  WDT->cmd = WDT_CMD_RELOAD;
}

// Disarm: the flag byte 0x50 back (bit 0 = 0: start the app). If this fails
// the flag stays set, which is the safe way round.
static void soul_nuphy_disarm(void) {
  if (!soul_nuphy_flag_erased())
    return;
  flash_unlock();
  flash_flag_clear(FLASH_PRGMERR_FLAG | FLASH_EPPERR_FLAG | FLASH_ODF_FLAG);
  flash_word_program(SOUL_NUPHY_FLAG_ADDR, 0xFFFFFF00u | SOUL_NUPHY_FLAG_APP);
  flash_lock();
}

// The two IS31FL3733 LED drivers (I2C2 on PF6 SCL / PF7 SDA, addresses 0x50
// and 0x53, from open-air75he leds.rs) keep whatever the stock firmware last
// showed until the power goes: put them in software shutdown. Every wait is
// bounded and a failure only leaves the lights as they were.
#define SOUL_NUPHY_I2C_TRIES 200000u

static bool soul_nuphy_i2c_wait(uint32_t mask) {
  for (uint32_t n = 0; n < SOUL_NUPHY_I2C_TRIES; n++)
    if (I2C2->sts & mask)
      return true;
  return false;
}

static bool soul_nuphy_i2c_write2(uint8_t addr, uint8_t reg, uint8_t val) {
  const uint32_t TDIS = 1u << 1, ACKFAIL = 1u << 4, STOPF = 1u << 5,
                 BUSYF = 1u << 15;
  uint32_t n = 0;
  while ((I2C2->sts & BUSYF) && ++n < SOUL_NUPHY_I2C_TRIES)
    ;
  if (I2C2->sts & BUSYF)
    return false;
  I2C2->clr = ACKFAIL | STOPF;
  // 7-bit address, write, 2 bytes, automatic stop, start
  I2C2->ctrl2 = ((uint32_t)addr << 1) | (2u << 16) | (1u << 25) | (1u << 13);
  const uint8_t bytes[2] = {reg, val};
  for (uint32_t i = 0; i < 2; i++) {
    if (!soul_nuphy_i2c_wait(TDIS | ACKFAIL) || (I2C2->sts & ACKFAIL)) {
      soul_nuphy_i2c_wait(STOPF);
      I2C2->clr = ACKFAIL | STOPF;
      return false;
    }
    I2C2->txdt = bytes[i];
  }
  const bool stopped = soul_nuphy_i2c_wait(STOPF);
  const bool nack = (I2C2->sts & ACKFAIL) != 0;
  I2C2->clr = ACKFAIL | STOPF;
  return stopped && !nack;
}

void soul_nuphy_leds_off(void) {
  crm_periph_clock_enable(CRM_GPIOF_PERIPH_CLOCK, TRUE);
  crm_periph_clock_enable(CRM_I2C2_PERIPH_CLOCK, TRUE);
  gpio_init_type g;
  gpio_default_para_init(&g);
  g.gpio_pins = GPIO_PINS_6 | GPIO_PINS_7;
  g.gpio_mode = GPIO_MODE_MUX;
  g.gpio_out_type = GPIO_OUTPUT_OPEN_DRAIN;
  g.gpio_pull = GPIO_PULL_UP;
  g.gpio_drive_strength = GPIO_DRIVE_STRENGTH_STRONGER;
  gpio_init(GPIOF, &g);
  gpio_pin_mux_config(GPIOF, GPIO_PINS_SOURCE6, GPIO_MUX_4);
  gpio_pin_mux_config(GPIOF, GPIO_PINS_SOURCE7, GPIO_MUX_4);
  I2C2->ctrl1 = 0;
  I2C2->clkctrl = 0x10A0101Cu; // open-air75he's timing at APB1 108 MHz
  I2C2->ctrl1 = 1;
  static const uint8_t chips[2] = {0x50, 0x53};
  for (uint32_t i = 0; i < 2; i++) {
    WDT->cmd = WDT_CMD_RELOAD;
    // Unlock the page register, page 3 (function registers), then the
    // configuration register's SSD bit to 0: software shutdown
    if (soul_nuphy_i2c_write2(chips[i], 0xFE, 0xC5) &&
        soul_nuphy_i2c_write2(chips[i], 0xFD, 0x03))
      soul_nuphy_i2c_write2(chips[i], 0x00, 0x00);
  }
  I2C2->ctrl1 = 0;
}
#endif

// Erase Soul's own pages: the wiring block and the settings (wear-leveling),
// and the light page after them.
// Used on the way back to the stock firmware, which keeps its own settings in
// that area on some boards.
static void soul_erase_own_pages(void) {
  const uint32_t first =
      ((uint32_t)_sa_page - FLASH_BASE) / FLASH_SECTOR_SIZE;
  for (uint32_t s = first; s < FLASH_NUM_SECTORS; s++) {
    soul_wdt_feed();
    flash_erase(s);
  }
#if defined(SOUL_LIGHT)
  // The light page, right after the settings
  extern const uint8_t _sl_page[];
  soul_wdt_feed();
  flash_erase(((uint32_t)_sl_page - FLASH_BASE) / FLASH_SECTOR_SIZE);
#endif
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

static void soul_quiesce(void);

#if defined(SOUL_VENDOR_DIAG)
// Start-up test build (Soul HE's "Start-up test"): before it goes back to the
// maker's updater on its own, Soul stays off USB for a time that says why.
// The PC app times the gap between the updater going and coming back.
// Seconds per reason, spaced so that even with the watchdog's own 6.5 s in
// front they never overlap.
#define SOUL_DIAG_IMAGE 4u   // the image check failed (bad or partly written)
#define SOUL_DIAG_FAULT 8u   // a fault (hard fault, bus fault, ...)
#define SOUL_DIAG_STOP 12u   // Soul stopped itself (main returned, board error)
#define SOUL_DIAG_FAILED 16u // 3 starts in a row never reached the PC
#define SOUL_DIAG_CRYSTAL 22u // the crystal never started
#define SOUL_DIAG_WDT 20u    // the watchdog reset the last start (a hang),
#define SOUL_DIAG_NOBUS 45u  // running, but the PC never talked to it (+ 20 s)
#define SOUL_DIAG_NOSETUP 53u // the PC did, but never set it up (+ 20 s)
#define SOUL_DIAG_STAGE 5u   // plus this for each SOUL_STAGE_* it had reached

static uint32_t soul_diag_hung_at; // where the last start stopped
#define SOUL_DIAG_STAGE_MAGIC 0x53544700u // "STG"

static void soul_diag_wait(uint32_t seconds) {
  // A clock this code knows: the chip's own 8 MHz HICK, whatever ran
  // before. Every peripheral reset first, so USB lets go of the PC.
  soul_quiesce();
  crm_reset();
  CoreDebug->DEMCR |= CoreDebug_DEMCR_TRCENA_Msk;
  DWT->CTRL |= DWT_CTRL_CYCCNTENA_Msk;
  for (uint32_t s = 0; s < seconds * 10u; s++) {
    const uint32_t start = DWT->CYCCNT;
    while (DWT->CYCCNT - start < 800000u) // 0.1 s at 8 MHz
      WDT->cmd = WDT_CMD_RELOAD;
  }
}
#define SOUL_DIAG(seconds) soul_diag_wait(seconds)
#else
#define SOUL_DIAG(seconds) ((void)0)
#endif

__attribute__((noreturn)) static void soul_leave_now(uint32_t request,
                                                     bool keep_settings) {
  __disable_irq();
  if (!keep_settings)
    soul_erase_own_pages();
#if SOUL_AT32_VENDOR == SOUL_VENDOR_INSTANT
  // Every way out is the chip's own USB loader. The start-up check in the
  // first 2 KB sees this word right after the reset and goes there with
  // nothing of the chip set up yet
  _board_bootloader_flag[0] = BOOTLOADER_MAGIC;
  (void)request;
  __DSB();
  NVIC_SystemReset();
#endif
#if SOUL_AT32_VENDOR == SOUL_VENDOR_NUPHY
  // NuPhy's updater instead of the chip's own recovery mode. (That one talks on
  // the high-speed pins as well when the crystal is 12 MHz: Artery's datasheet,
  // section 2.5. An older comment here said it does not. Not tried on an
  // Air75 HE, so nothing is changed)
  request = SOUL_REQUEST_UPDATER;
#elif SOUL_AT32_VENDOR == SOUL_VENDOR_W669
  // The same on the W669: Witmod's updater instead
  request = SOUL_REQUEST_UPDATER;
#endif
  if (request == SOUL_REQUEST_ROM) {
    // The next start (before the watchdog) jumps to the chip's own updater
    soul_request(SOUL_REQUEST_ROM);
  } else {
#if SOUL_AT32_VENDOR == SOUL_VENDOR_MADLIONS_V2
    _board_bootloader_flag[0] = SOUL_ML2_UPDATER_FLAG;
#elif SOUL_AT32_VENDOR == SOUL_VENDOR_RONGYUAN
    if (!soul_ry_set_mailbox() && soul_ram_ready)
      soul_ry_erase_header_and_reset();
#elif SOUL_AT32_VENDOR == SOUL_VENDOR_NUPHY
    soul_nuphy_arm();
#elif SOUL_AT32_VENDOR == SOUL_VENDOR_W669
    soul_w669_invalidate();
#elif SOUL_AT32_VENDOR == SOUL_VENDOR_ANY
    if (soul_any_way_rom())
      soul_request(SOUL_REQUEST_ROM);
    soul_any_way_out();
#endif
  }
  __DSB();
  NVIC_SystemReset();
  for (;;)
    ;
}

void soul_vendor_leave(uint32_t request, bool keep_settings) {
  // (Not before tud_init: Esc held at plug-in comes here first, and
  // tud_disconnect would then index the USB cores with an invalid port)
  if (soul_ram_ready && __get_IPSR() == 0 && tud_inited()) {
    // Settings writes waiting in the cache for an idle clean-up (a full log
    // while playing: up to 30 s after the last key) go to the flash first
    if (keep_settings)
      wear_leveling_task(true);
    // Let the PC see the keyboard go before it comes back as the updater
    tud_disconnect();
    const uint32_t start = DWT->CYCCNT;
    while (DWT->CYCCNT - start < (F_CPU / 1000) * 30)
      soul_wdt_feed();
  }
  soul_leave_now(request, keep_settings);
}

#if defined(SOUL_VENDOR_DIAG)
void soul_diag_stage(uint32_t stage) {
  // (Next to the failed-start counters. Without those registers: stage 0)
  if (soul_bpr_ok)
    ertc_bpr_data_write(ERTC_DT16, SOUL_DIAG_STAGE_MAGIC | stage);
}

static void soul_diag_stage_load(void) {
  const uint32_t w = soul_bpr_ok ? ertc_bpr_data_read(ERTC_DT16) : 0;
  soul_diag_hung_at =
      (w & 0xFFFFFF00u) == SOUL_DIAG_STAGE_MAGIC ? (w & 0xFFu) : 0;
  soul_diag_stage(0);
}
#endif

void soul_vendor_no_crystal(void) {
  SOUL_DIAG(SOUL_DIAG_CRYSTAL);
  soul_leave_now(SOUL_REQUEST_UPDATER, true);
}

void soul_vendor_error(void) {
#if defined(SOUL_VENDOR_DIAG)
  SOUL_DIAG(SOUL_DIAG_STOP);
  soul_leave_now(SOUL_REQUEST_UPDATER, true);
#else
  soul_vendor_leave(SOUL_REQUEST_UPDATER, true);
#endif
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
#if SOUL_AT32_VENDOR == SOUL_VENDOR_ANY
  soul_any_way_clear();
#endif
#if SOUL_AT32_VENDOR == SOUL_VENDOR_NUPHY
  // Armed boot: from here on any reset lands in NuPhy's updater, until USB
  // has been up for 3 s (soul_vendor_task)
  soul_nuphy_arm();
#endif

  // (On the Soul Instant the check in the first 2 KB has done this already)
  if (SOUL_AT32_VENDOR != SOUL_VENDOR_INSTANT && !soul_image_ok()) {
    SOUL_DIAG(SOUL_DIAG_IMAGE);
    soul_leave_now(SOUL_REQUEST_UPDATER, true);
  }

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
  SOUL_DIAG(SOUL_DIAG_STOP);
  soul_leave_now(SOUL_REQUEST_UPDATER, true);
}

// The maker's bootloader may not have set the stack pointer from our table.
// The start-up test build puts it in the first page, right after the image
// header, where the stock firmware's is.
#if defined(SOUL_VENDOR_DIAG)
__attribute__((section(".soul_entry")))
#endif
__attribute__((naked, noreturn)) void Reset_Handler(void) {
  __asm volatile("ldr r0, =_estack\n"
                 "mov sp, r0\n"
                 "b soul_reset_c\n");
}

static soul_rescue_t soul_rescue;
static bool soul_rescue_done;
static uint32_t soul_usb_taken;

#if defined(SOUL_AT32_UNIVERSAL) && !defined(SOUL_AT32_USB_PORT)
// The USB port picked at run time (board.c, Soul-AT32-RY)
uint32_t soul_vendor_usb_taken(void) { return soul_usb_taken; }

// board.c: no bus activity on this USB port, try the other one. Nothing is
// connected (no PC has talked to us), so no disconnect first. The request
// goes where the failed-start counter lives, which the maker's bootloader
// leaves alone on its way back to us.
void soul_vendor_usb_retry(uint32_t request) {
  __disable_irq();
  soul_request(request);
  __DSB();
  NVIC_SystemReset();
  for (;;)
    ;
}
#endif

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
#if SOUL_AT32_VENDOR == SOUL_VENDOR_INSTANT
  // One hang is no reason to stay in the loader: it counts as a failed start
  // like any other (three in a row do it)
  const bool wdt = false;
#else
  const bool wdt = crm_flag_get(CRM_WDT_RESET_FLAG) == SET;
#endif
  crm_flag_clear(CRM_ALL_RESET_FLAG);

  soul_rescue_load(&soul_rescue);
#if defined(SOUL_VENDOR_DIAG)
  soul_diag_stage_load();
#endif
  const soul_rescue_action_t action =
      soul_rescue_boot_usb(&soul_rescue, power_on, wdt, SOUL_RESCUE_MAX_FAILED,
                           &soul_usb_taken);
  soul_rescue_store(&soul_rescue);

#if SOUL_AT32_VENDOR == SOUL_VENDOR_NUPHY ||                                   \
    SOUL_AT32_VENDOR == SOUL_VENDOR_W669 ||                                    \
    SOUL_AT32_VENDOR == SOUL_VENDOR_INSTANT
  // Never asked for here (soul_leave_now), and not wired on this board
  if (action == SOUL_RESCUE_ROM)
    soul_leave_now(SOUL_REQUEST_UPDATER, true);
#else
  if (action == SOUL_RESCUE_ROM)
    board_vendor_rom_jump();
#endif
  if (action == SOUL_RESCUE_UPDATER) {
    // (A plain request for the updater, from Soul itself, is no failure)
    SOUL_DIAG(wdt ? SOUL_DIAG_WDT + SOUL_DIAG_STAGE * soul_diag_hung_at
                  : SOUL_DIAG_FAILED);
    soul_leave_now(SOUL_REQUEST_UPDATER, true);
  }

  soul_wdt_start();
}

#if SOUL_AT32_VENDOR == SOUL_VENDOR_NUPHY
static bool soul_nuphy_done, soul_nuphy_up, soul_nuphy_ever_up;
static uint32_t soul_nuphy_up_since;

// Disarm once USB has been set up for 3 s in a row. Before USB has ever been
// set up, 10 s is the limit: back to NuPhy's updater (a keyboard whose USB
// does not work could not be reached any other way). After that there is no
// limit (Windows may reset the bus while it installs drivers); a replug
// starts the count again.
static void soul_nuphy_task(void) {
  if (soul_nuphy_done)
    return;
  const uint32_t now = timer_read();
  if (tud_mounted()) {
    if (!soul_nuphy_up) {
      soul_nuphy_up = soul_nuphy_ever_up = true;
      soul_nuphy_up_since = now;
    } else if (now - soul_nuphy_up_since >= SOUL_NUPHY_DISARM_MS) {
      soul_nuphy_disarm();
      soul_nuphy_done = true;
    }
  } else {
    soul_nuphy_up = false;
    if (!soul_nuphy_ever_up && now >= SOUL_NUPHY_USB_TIMEOUT_MS)
      soul_vendor_leave(SOUL_REQUEST_UPDATER, true);
  }
}
#endif

#if SOUL_AT32_VENDOR == SOUL_VENDOR_MADLIONS_V2 && defined(SOUL_AT32_UNIVERSAL)
// Not set up yet (no wiring block, so USB has never been seen to work on this
// board) and no PC within 20 s: back to the updater. The watchdog can't catch
// a Soul that runs with a dead USB port, and with one fixed port nothing else
// could reach it with the case shut. Once the key finder has been through,
// there is no limit (a PC that is off or slow to start is no failure).
#define SOUL_ML2_USB_TIMEOUT_MS 20000u

static void soul_ml2_usb_task(void) {
  if (soul_rescue_done || timer_read() < SOUL_ML2_USB_TIMEOUT_MS ||
      sa_block_written())
    return;
  SOUL_DIAG(tud_connected() ? SOUL_DIAG_NOSETUP : SOUL_DIAG_NOBUS);
  soul_leave_now(SOUL_REQUEST_UPDATER, true);
}
#endif

void soul_vendor_task(void) {
  soul_wdt_feed();
  if (!soul_rescue_done && tud_mounted()) {
    soul_rescue_done = true;
    soul_rescue_mounted(&soul_rescue);
    soul_rescue_store(&soul_rescue);
  }
#if SOUL_AT32_VENDOR == SOUL_VENDOR_MADLIONS_V2 && defined(SOUL_AT32_UNIVERSAL)
  soul_ml2_usb_task();
#endif
#if SOUL_AT32_VENDOR == SOUL_VENDOR_NUPHY
  soul_nuphy_task();
#endif
}

#if !defined(SOUL_AT32_UNIVERSAL)
//--------------------------------------------------------------------+
// Raw HID (fixed-board builds; the key finder builds use src/soul_at32.c)
//--------------------------------------------------------------------+

#define SOUL_VENDOR_CMD_LEAVE 0xD7

bool soul_vendor_command(const uint8_t *in, uint8_t *out, bool *handled) {
  (void)out;
  *handled = true;
#if SOUL_AT32_VENDOR == SOUL_VENDOR_INSTANT
  if (in[0] == INSTANT_CMD)
    return instant_command(in, out);
#endif
  if (in[0] == SOUL_VENDOR_CMD_LEAVE) {
    // in [1] 0 = the maker's updater, keep Soul's settings; 1 = the same
    // after erasing them (going back to the stock firmware). No reply: the
    // keyboard leaves USB and comes back as the updater.
#if SOUL_AT32_VENDOR == SOUL_VENDOR_NUPHY || SOUL_AT32_VENDOR == SOUL_VENDOR_W669
    if (in[1] > 1)
      return false; // 2 (the chip's recovery mode) is not wired on this board
#else
    if (in[1] > 2)
      return false;
#endif
    soul_vendor_leave(in[1] == 2 ? SOUL_REQUEST_ROM : SOUL_REQUEST_UPDATER,
                      in[1] != 1);
  }
#if SOUL_AT32_VENDOR == SOUL_VENDOR_NUPHY
  // NuPhy's own "update mode" packet, which the stock firmware takes too
  static const uint8_t nuphy_enter[9] = {0x55, 0x06, 0x00, 0x02, 0x01,
                                         0x00, 0x00, 0x00, 0x01};
  if (memcmp(in, nuphy_enter, sizeof(nuphy_enter)) == 0)
    soul_vendor_leave(SOUL_REQUEST_UPDATER, true);
#endif
  *handled = false;
  return false;
}
#endif

//--------------------------------------------------------------------+
// Faults: back to the maker's updater
//--------------------------------------------------------------------+

static void soul_fault(void) {
#if SOUL_AT32_VENDOR == SOUL_VENDOR_INSTANT
  // Start again at once (a keyboard that works, not one in the loader); a
  // fault at every start ends in the loader by the failed-start counter
  NVIC_SystemReset();
#endif
  SOUL_DIAG(SOUL_DIAG_FAULT);
  soul_leave_now(SOUL_REQUEST_UPDATER, true);
}
void NMI_Handler(void) { soul_fault(); }
void HardFault_Handler(void) { soul_fault(); }
void MemManage_Handler(void) { soul_fault(); }
void BusFault_Handler(void) { soul_fault(); }
void UsageFault_Handler(void) { soul_fault(); }

#endif
