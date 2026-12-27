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

#include "hardware/hardware.h"

// The scan's interrupt goes before USB's (half a microsecond, soul_at32_hw.c)
#if defined(SA_CHAIN)
#define BOARD_USB_PRIORITY 1
#else
#define BOARD_USB_PRIORITY 0
#endif

#include "at32f402_405.h"
#include "soul_lanes.h"
#include "soul_vendor.h"
#if defined(SOUL_INSTANT)
#include "soul_instant.h"
#endif
#include "tusb.h"
#include "usb_descriptors.h"
#if defined(SOUL_SETTINGS_OFFSET)
#include "soul.h"
#endif
#if defined(RGB_NUM_LEDS)
#include "rgb.h"
#endif

/**
 * @brief Initialize the clock
 *
 * @return None
 */
#if defined(SOUL_AT32_UNIVERSAL)
#include "eeconfig.h"
#include "soul_at32.h"
#include "usb_poll.h"
#if defined(SA_USB_LOCK)
#include "soul_at32_hw.h"
#endif

// Soul AT32 does not know the board's crystal (there may be none), so the
// core always runs from the internal 48 MHz oscillator: HICK 8 MHz x 108 / 4
// = 216 MHz (Artery's own HICK example). A crystal is only used for the
// high-speed USB port, whose PHY needs 12 MHz from it.
static bool board_hext_ok;

// How long the crystal may take to start, by the clock: crm_hext_stable_wait
// counts loops, and at 216 MHz four of them are over in about 2 ms, which is
// the crystal's typical start-up time and not its longest. A board whose only
// USB port needs the crystal waits longer (still well inside the watchdog).
#if defined(SOUL_AT32_USB_PORT) && SOUL_AT32_USB_PORT == 1
#define BOARD_HEXT_WAIT_MS 1000
#else
#define BOARD_HEXT_WAIT_MS 100
#endif

static void board_clock_init(void) {
  crm_reset();
  flash_psr_set(FLASH_WAIT_CYCLE_6);
  crm_periph_clock_enable(CRM_PWC_PERIPH_CLOCK, TRUE);
  pwc_ldo_output_voltage_set(PWC_LDO_OUTPUT_1V3);

  crm_clock_source_enable(CRM_CLOCK_SOURCE_HICK, TRUE);
  while (crm_flag_get(CRM_HICK_STABLE_FLAG) != SET)
    ;
  crm_pll_config(CRM_PLL_SOURCE_HICK, 108, 1, CRM_PLL_FP_4);
  crm_pllu_div_set(CRM_PLL_FU_18);
  crm_clock_source_enable(CRM_CLOCK_SOURCE_PLL, TRUE);
  while (crm_flag_get(CRM_PLL_STABLE_FLAG) != SET)
    ;
  crm_ahb_div_set(CRM_AHB_DIV_1);
  crm_apb2_div_set(CRM_APB2_DIV_1);
  crm_apb1_div_set(CRM_APB1_DIV_2);
  crm_auto_step_mode_enable(TRUE);
  crm_sysclk_switch(CRM_SCLK_PLL);
  while (crm_sysclk_switch_status_get() != CRM_SCLK_PLL)
    ;
  crm_auto_step_mode_enable(FALSE);
  // (The switch to it was waited for. Working it out again from the registers
  // takes a 64-bit division: 0.9 KB)
  system_core_clock = F_CPU;

  // Is there a crystal?
  CoreDebug->DEMCR |= CoreDebug_DEMCR_TRCENA_Msk;
  DWT->CTRL |= DWT_CTRL_CYCCNTENA_Msk;
  crm_clock_source_enable(CRM_CLOCK_SOURCE_HEXT, TRUE);
  const uint32_t start = DWT->CYCCNT;
  do {
    board_hext_ok = crm_flag_get(CRM_HEXT_STABLE_FLAG) == SET;
  } while (!board_hext_ok &&
           DWT->CYCCNT - start < (F_CPU / 1000) * BOARD_HEXT_WAIT_MS);
  if (!board_hext_ok)
    crm_clock_source_enable(CRM_CLOCK_SOURCE_HEXT, FALSE);
}
#else
static void board_clock_init(void) {
  // Reset the CRM
  crm_reset();
  // Configure flash PSR register with 6 wait states for 216MHz system clock
  flash_psr_set(FLASH_WAIT_CYCLE_6);
  // Enable PWC peripheral clock
  crm_periph_clock_enable(CRM_PWC_PERIPH_CLOCK, TRUE);
  // Set power LDO output voltage to 1.3V to support 216MHz system clock
  pwc_ldo_output_voltage_set(PWC_LDO_OUTPUT_1V3);
  // Set clock source to HSE
  crm_clock_source_enable(CRM_CLOCK_SOURCE_HEXT, TRUE);

  // Wait for HSE to stabilize
  while (crm_hext_stable_wait() == ERROR)
    ;

  // Configure PLL to 216MHz, assuming HSE is 12MHz
  crm_pll_config(CRM_PLL_SOURCE_HEXT, 72, 1, CRM_PLL_FP_4);
  // Configure PLLU to 48MHz for USB FS
  crm_pllu_div_set(CRM_PLL_FU_18);
  // Enable PLL as system clock source
  crm_clock_source_enable(CRM_CLOCK_SOURCE_PLL, TRUE);

  // Wait for PLL to stabilize
  while (crm_flag_get(CRM_PLL_STABLE_FLAG) != SET)
    ;

  // Configure AHB clock
  crm_ahb_div_set(CRM_AHB_DIV_1);
  // Configure APB2 clock
  crm_apb2_div_set(CRM_APB2_DIV_1);
  // Configure APB1 clock
  crm_apb1_div_set(CRM_APB1_DIV_2);
  // Enable auto step mode before switching system clock source to PLL
  crm_auto_step_mode_enable(TRUE);
  // Select PLL as system clock source
  crm_sysclk_switch(CRM_SCLK_PLL);

  // Wait for system clock to finish switching
  while (crm_sysclk_switch_status_get() != CRM_SCLK_PLL)
    ;

  // Disable auto step mode after switching system clock source
  crm_auto_step_mode_enable(FALSE);
  // Update system core clock variable
  // (The switch to it was waited for. Working it out again from the registers
  // takes a 64-bit division: 0.9 KB)
  system_core_clock = F_CPU;
}
#endif

#if defined(BOARD_USB_FS) || defined(SOUL_AT32_UNIVERSAL)
/**
 * @brief Reduce power consumption of USB HS PHY when not initialized (FAQ0148)
 *
 * @return None
 */
static void board_reduce_power_consumption(void) {
  volatile uint32_t delay = F_CPU / 1000;

  // Wait for HSE to stabilize
  while (crm_hext_stable_wait() == ERROR)
    ;

  // Configure HS PHY clock source to HSE to support power down
  crm_usb_phy12_clock_select(CRM_USB_PHY12_CLOCK_HEXT_DIV_1);
  crm_periph_clock_enable(CRM_OTGHS_PERIPH_CLOCK, TRUE);

  // Enable power down mode
  OTG2_GLOBAL->gccfg_bit.pwrdown = TRUE;
  OTG2_GLOBAL->gccfg_bit.vbusig = TRUE;

  // Set USB mode to device
  usb_global_set_mode(OTG2_GLOBAL, OTG_DEVICE_MODE);
  usb_connect(OTG2_GLOBAL);

  // Roughly 1ms delay to enter suspend mode
  while (delay--) {
    if (usb_suspend_status_get(OTG2_GLOBAL) == SET)
      break;
  }

  // Wait for HS PHY clock source to stabilize
  OTG2_GLOBAL->gccfg_bit.wait_clk_rcv = TRUE;
  // Stop USB PHY clock to reduce power consumption
  usb_stop_phy_clk(OTG2_GLOBAL);
  // Disable power down mode
  OTG2_GLOBAL->gccfg_bit.pwrdown = FALSE;
}
#endif

#if defined(SOUL_AT32_UNIVERSAL)
static otg_global_type *otg_global = OTG1_GLOBAL;
#elif defined(BOARD_USB_FS)
static otg_global_type *otg_global = OTG1_GLOBAL;
#elif defined(BOARD_USB_HS)
static otg_global_type *otg_global = OTG2_GLOBAL;
#else
#error "USB peripheral not defined"
#endif

/**
 * @brief Initialize the USB
 *
 * @return None
 */
#if defined(SOUL_AT32_UNIVERSAL)
// Which USB port is wired to the USB-C socket is not known either. The
// FS core sits on PA11/PA12, the HS core on PB14/PB15. A guess first (the
// PC's 15 kOhm pull-downs hold the wired pair low against our weak pull-ups),
// then, if the PC has not talked to us within 2 s, a reset onto the other
// port. The try survives the reset in .noinit.
//
// Behind a maker's updater (Soul-AT32-RY: RongYuan wires some boards to the
// FS core, its 8 kHz boards to the HS core) the same, except that the try is
// kept with the failed-start counter (the maker's bootloader runs in between
// and may use any RAM) and that the swap is not a failed start: see
// soul_usb_next. A build that sets SOUL_AT32_USB_PORT (Soul-AT32-ML2) never
// guesses or swaps.
//
// Once the key finder has set the board up, its wiring block names the port
// the board answered on: that port is the one wired to the USB-C socket, so
// it is taken and kept, with no 2 s swap. A PC can stay silent for much
// longer than 2 s at power-on (memory training, POST), and a swap then is a
// reset: the keyboard was off (or on the unwired port) right when the BIOS
// and its boot menu looked for a keyboard, and only came back once Windows
// asked again.
#if defined(SOUL_AT32_VENDOR) && !defined(SOUL_AT32_USB_PORT)
#define BOARD_USB_RETRY_VENDOR 1
static bool board_usb_host; // a PC's pull-downs on either pair at this start
#endif
#define BOARD_USB_TRY_MAGIC 0x50524F54u
#if !defined(BOARD_USB_RETRY_VENDOR) && !defined(SOUL_AT32_USB_PORT)
__attribute__((section(".noinit"))) static uint32_t board_usb_try[2];
#endif
static uint8_t board_rhport;
#if !defined(SOUL_AT32_USB_PORT)
// The port came from the wiring block: never swapped (see above)
static bool board_usb_pinned;
#endif

uint8_t board_usb_rhport(void) { return board_rhport; }

uint8_t sa_hw_usb_port(void) {
  return board_rhport ? SA_USB_HS : SA_USB_FS;
}

bool sa_hw_hext(void) { return board_hext_ok; }

// Main loop passes over the last second: each pass reads every key once
// (analog_task), so this is how often key states can change, whatever the
// polling rate
static uint32_t board_loops, board_loops_since;
static uint16_t board_loops_rate;

static void board_count_loop(void) {
  board_loops++;
  if (timer_elapsed(board_loops_since) >= 1000) {
    board_loops_rate = board_loops > 0xFFFF ? 0xFFFF : (uint16_t)board_loops;
    board_loops = 0;
    board_loops_since = timer_read();
  }
}

void sa_hw_usb_rate(uint8_t *out) {
  const bool hs = tud_speed_get() == TUSB_SPEED_HIGH;
  out[0] = hs ? 2 : 1;
  out[1] = usb_poll_khz(hs, eeconfig->options.high_polling_rate_enabled,
                        eeconfig->options.poll_slower);
  out[2] = (uint8_t)board_loops_rate;
  out[3] = (uint8_t)(board_loops_rate >> 8);
}

#if !defined(SOUL_AT32_USB_PORT)
static uint32_t board_pair_low(gpio_type *gpio, uint16_t a, uint16_t b) {
  gpio_init_type init;
  gpio_default_para_init(&init);
  init.gpio_pins = a | b;
  init.gpio_mode = GPIO_MODE_INPUT;
  init.gpio_pull = GPIO_PULL_UP;
  gpio_init(gpio, &init);
  for (volatile uint32_t d = 0; d < 2000; d++)
    ;
  const uint32_t idt = gpio->idt;
  const uint32_t low = ((idt & a) ? 0 : 1) + ((idt & b) ? 0 : 1);
  init.gpio_pull = GPIO_PULL_NONE;
  gpio_init(gpio, &init);
  return low;
}
#endif

static uint8_t board_pick_usb(void) {
#if defined(SOUL_AT32_USB_PORT)
  // Behind a maker's updater the board is known: no guessing, no swapping
  return SOUL_AT32_USB_PORT;
#else
#if defined(BOARD_USB_RETRY_VENDOR)
  crm_periph_clock_enable(CRM_GPIOA_PERIPH_CLOCK, TRUE);
  crm_periph_clock_enable(CRM_GPIOB_PERIPH_CLOCK, TRUE);
  const uint32_t fs = board_pair_low(GPIOA, GPIO_PINS_11, GPIO_PINS_12);
  const uint32_t hs = board_pair_low(GPIOB, GPIO_PINS_14, GPIO_PINS_15);
  board_usb_host = fs + hs > 0;
  // The HS port needs a 12 MHz crystal
  if (!board_hext_ok)
    return 0;
#else
  // The HS port needs a 12 MHz crystal
  if (!board_hext_ok)
    return 0;
#endif
  // The port the board answered on when the key finder set it up: known
  // good, kept however long the PC takes to talk (before any swap request a
  // start may still carry from an older Soul)
  const sa_block_t *b = sa_block_written();
  if (b && b->usb_port != SA_USB_UNKNOWN) {
    board_usb_pinned = true;
    return b->usb_port == SA_USB_HS;
  }
#if defined(BOARD_USB_RETRY_VENDOR)
  const uint32_t taken = soul_vendor_usb_taken();
  if (taken)
    return taken & SOUL_USB_PORT;
#else
  if (board_usb_try[0] == BOARD_USB_TRY_MAGIC)
    return board_usb_try[1] & 1;
#endif
#if !defined(BOARD_USB_RETRY_VENDOR)
  crm_periph_clock_enable(CRM_GPIOA_PERIPH_CLOCK, TRUE);
  crm_periph_clock_enable(CRM_GPIOB_PERIPH_CLOCK, TRUE);
  const uint32_t fs = board_pair_low(GPIOA, GPIO_PINS_11, GPIO_PINS_12);
  const uint32_t hs = board_pair_low(GPIOB, GPIO_PINS_14, GPIO_PINS_15);
#endif
  return hs > fs;
#endif
}

static void board_usb_init(void) {
  board_rhport = board_pick_usb();
  if (board_rhport == 0) {
    if (board_hext_ok)
      board_reduce_power_consumption();
    crm_periph_clock_enable(CRM_GPIOA_PERIPH_CLOCK, TRUE);
    crm_periph_clock_enable(CRM_OTGFS1_PERIPH_CLOCK, TRUE);
    // 48 MHz straight from HICK, kept on the PC's 1 ms frames by ACC
    // (Artery's ACC calibration example)
    crm_usb_clock_source_select(CRM_USB_CLOCK_SOURCE_HICK);
    crm_periph_clock_enable(CRM_ACC_PERIPH_CLOCK, TRUE);
    acc_write_c1(8000 - 10);
    acc_write_c2(8000);
    acc_write_c3(8000 + 10);
    acc_calibration_mode_enable(ACC_CAL_HICKTRIM, TRUE);
    otg_global = OTG1_GLOBAL;
    otg_global->gccfg_bit.vbusig = TRUE;
    NVIC_SetPriority(OTGFS1_IRQn, BOARD_USB_PRIORITY);
  } else {
#if defined(SOUL_AT32_VENDOR)
    // Without its 12 MHz the USB core never finishes its reset (TinyUSB waits
    // for it with no limit)
    if (!board_hext_ok)
      soul_vendor_no_crystal();
#endif
    crm_periph_clock_enable(CRM_GPIOB_PERIPH_CLOCK, TRUE);
    crm_periph_clock_enable(CRM_OTGHS_PERIPH_CLOCK, TRUE);
    crm_usb_phy12_clock_select(CRM_USB_PHY12_CLOCK_HEXT_DIV_1);
    crm_pllu_output_set(TRUE);
    while (crm_flag_get(CRM_PLLU_STABLE_FLAG) != SET)
      ;
    crm_usb_clock_source_select(CRM_USB_CLOCK_SOURCE_PLLU);
    otg_global = OTG2_GLOBAL;
    otg_global->gccfg_bit.vbusig = TRUE;
    NVIC_SetPriority(OTGHS_IRQn, BOARD_USB_PRIORITY);
  }
}

// No bus activity this long after the main loop starts: the other port.
// Well inside the vendor builds' ~6.5 s watchdog, which the main loop feeds
// all the while.
#define BOARD_USB_WAIT_MS 2000

static void board_usb_watch(void) {
#if defined(SOUL_AT32_USB_PORT)
  return;
#else
  static uint32_t since;
  static uint8_t state; // 0 not started, 1 waiting, 2 done
  if (state == 2 || !board_hext_ok || board_usb_pinned)
    return;
  if (state == 0) {
    since = timer_read();
    state = 1;
    return;
  }
  if (tud_connected()) {
#if !defined(BOARD_USB_RETRY_VENDOR)
    board_usb_try[0] = 0;
#endif
    state = 2;
  } else if (timer_elapsed(since) > BOARD_USB_WAIT_MS) {
#if defined(BOARD_USB_RETRY_VENDOR)
    soul_vendor_usb_retry(
        soul_usb_next(soul_vendor_usb_taken(), board_rhport, board_usb_host));
#else
    board_usb_try[0] = BOARD_USB_TRY_MAGIC;
    board_usb_try[1] = board_rhport ^ 1u;
    NVIC_SystemReset();
#endif
  }
#endif
}
#else
static void board_usb_init(void) {
#if defined(BOARD_USB_FS)
  board_reduce_power_consumption();

  // Configure USB FS clock
  crm_periph_clock_enable(CRM_GPIOA_PERIPH_CLOCK, TRUE);
  crm_periph_clock_enable(CRM_OTGFS1_PERIPH_CLOCK, TRUE);
#elif defined(BOARD_USB_HS)
  // Configure USB HS clock
  crm_periph_clock_enable(CRM_GPIOB_PERIPH_CLOCK, TRUE);
  crm_periph_clock_enable(CRM_OTGHS_PERIPH_CLOCK, TRUE);
#if defined(SOUL_AT32_VENDOR)
  // The PHY's 12 MHz from the crystal, whatever the maker's bootloader set
  crm_usb_phy12_clock_select(CRM_USB_PHY12_CLOCK_HEXT_DIV_1);
#endif
#endif

  // Configure PLLU for USB
  crm_pllu_output_set(TRUE);

  // Wait for PLLU output to stabilize
  while (crm_flag_get(CRM_PLLU_STABLE_FLAG) != SET)
    ;

  // Configure USB clock source to PLLU
  crm_usb_clock_source_select(CRM_USB_CLOCK_SOURCE_PLLU);

  // Ignore USB FS VBUS sensing
  otg_global->gccfg_bit.vbusig = TRUE;
#if defined(BOARD_USB_FS)
  // Set NVIC priority for USB FS interrupt
  NVIC_SetPriority(OTGFS1_IRQn, BOARD_USB_PRIORITY);
#elif defined(BOARD_USB_HS)
  // Set NVIC priority for USB HS interrupt
  NVIC_SetPriority(OTGHS_IRQn, BOARD_USB_PRIORITY);
#endif
}
#endif

static void board_bootloader_jump(void) {
  volatile const uint32_t *bootloader_vector =
      (volatile const uint32_t *)BOOTLOADER_ADDR;
  uint32_t sp = bootloader_vector[0];
  uint32_t bootloader_entry = bootloader_vector[1];

  SysTick->CTRL = 0;
  SysTick->LOAD = 0;
  SysTick->VAL = 0;

  // Disable all interrupts
  NVIC->ICER[0] = 0xFFFFFFFF;
  NVIC->ICER[1] = 0xFFFFFFFF;
  NVIC->ICER[2] = 0xFFFFFFFF;
  NVIC->ICER[3] = 0xFFFFFFFF;

  SCB->VTOR = (uint32_t)BOOTLOADER_ADDR;

  // Set stack pointer
  __set_MSP(sp);
  __set_PSP(sp);

  ((void (*)(void))bootloader_entry)();
  while (1)
    ;
}

extern uint32_t _board_bootloader_flag[];
#define BOARD_BOOTLOADER_FLAG _board_bootloader_flag[0]

#if defined(SOUL_AT32_VENDOR)
#include "soul_vendor.h"

void board_vendor_rom_jump(void) {
  board_bootloader_jump();
  while (1)
    ;
}
#endif

void board_init(void) {
#if defined(SOUL_AT32_VENDOR)
  // Rescue decision, then the watchdog (soul_vendor_hw.c). The flag word
  // belongs to the maker's updater here.
  soul_vendor_start();
#else
  // We need to enter the bootloader before the clock peripheral is initialized
  // since it is initialized differently in the bootloader.
  if (BOARD_BOOTLOADER_FLAG == BOOTLOADER_MAGIC) {
    // Clear the bootloader flag before jumping to the bootloader
    BOARD_BOOTLOADER_FLAG = 0;
    board_bootloader_jump();
  }
#endif

  // Configure NVIC priority group
  nvic_priority_group_config(NVIC_PRIORITY_GROUP_4);

  SOUL_STAGE(SOUL_STAGE_CLOCKS);
  board_clock_init();
  SOUL_STAGE(SOUL_STAGE_USBCLK);
  board_usb_init();
#if defined(SOUL_AT32_VENDOR) && SOUL_AT32_VENDOR == SOUL_VENDOR_NUPHY
  soul_nuphy_leds_off();
#endif

  // Enable cycle counter
  CoreDebug->DEMCR |= CoreDebug_DEMCR_TRCENA_Msk;
  DWT->CTRL |= DWT_CTRL_CYCCNTENA_Msk;
  DWT->CYCCNT = 0;
#if defined(SOUL_AT32_VENDOR)
  // Reset_Handler left interrupts off while the maker's state was cleared
  __enable_irq();
#endif
}

void board_error_handler(void) {
#if defined(SOUL_AT32_VENDOR)
  soul_vendor_error();
#endif
  __disable_irq();
  while (1)
    ;
}

void board_task(void) {
#if defined(SOUL_AT32_UNIVERSAL)
  board_usb_watch();
  board_count_loop();
#endif
#if defined(RGB_NUM_LEDS)
  // Lighting (Soul AT32 with a light block, src/soul_light.c)
  rgb_task();
#endif
#if defined(SOUL_INSTANT)
  instant_task();
#endif
#if defined(SOUL_AT32_VENDOR)
  soul_vendor_task();
#endif
}

void board_reset(void) { NVIC_SystemReset(); }

void board_enter_bootloader(void) {
#if defined(SOUL_AT32_VENDOR)
  // Esc at plug-in and the program's update button: the maker's updater,
  // which needs no case opening
  soul_vendor_leave(SOUL_REQUEST_UPDATER, true);
#endif
  // Set the bootloader flag
  BOARD_BOOTLOADER_FLAG = BOOTLOADER_MAGIC;

  // Reset the board to enter the bootloader
  NVIC_SystemReset();
}

uint32_t board_serial(char *buf) {
  const volatile uint8_t *uid = (const volatile uint8_t *)(0x1FFFF7E8);
  // Use the 96-bit unique ID as the serial number
  for (uint32_t i = 0; i < 12; i++) {
    buf[i * 2] = M_HEX(uid[i] >> 4);
    buf[i * 2 + 1] = M_HEX(uid[i] & 0x0F);
  }

  return 24;
}

uint32_t board_cycle_count(void) { return DWT->CYCCNT; }

#if defined(BOARD_HAS_READ_MEMORY)
bool board_read_memory(uint32_t addr, uint32_t len, uint8_t *out) {
  // Only regions that read without a fault: the whole flash (to the size the
  // chip reports), the user system data (option bytes) and the ID words.
  uint32_t kb = *(const volatile uint16_t *)0x1FFFF7E0;
  if (kb == 0 || kb == 0xFFFF || kb > 256)
    kb = 128;
  const struct {
    uint32_t start, end;
  } regions[] = {
      {0x08000000, 0x08000000 + kb * 1024},
      {0x1FFFC000, 0x1FFFC200},
      {0x1FFFF7E0, 0x1FFFF800},
  };
  for (uint32_t i = 0; i < M_ARRAY_SIZE(regions); i++) {
    if (addr < regions[i].start || addr >= regions[i].end ||
        len > regions[i].end - addr)
      continue;
    memcpy(out, (const void *)addr, len);
    return true;
  }
  return false;
}
#endif

//--------------------------------------------------------------------+
// Interrupt Handlers
//--------------------------------------------------------------------+

// AT32F405 has a weird behavior, where if it has an unstable D+/D- during
// startup, there will be a pending suspend interrupt before enumeration is
// complete. This caused TinyUSB internal state to get stuck in a suspend state.
// The issue was fixed in https://github.com/hathach/tinyusb/pull/3319.

#if defined(SOUL_SETTINGS_OFFSET) && SOUL_STATS
// STATS (0xB3): the link speed (r6: only the MAD68 had this, so byte 19 was
// 0 on every Soul AT32 at 8000 Hz)
bool soul_usb_high_speed(void) { return tud_speed_get() == TUSB_SPEED_HIGH; }

// The keyboard endpoint's transfer is complete (the host took the report):
// timed here, before TinyUSB queues it for the main loop, which runs it only
// after the next whole scan (r6: the host wait read as the scan time). The
// core's own registers, read only; TinyUSB clears them next.
static void board_usb_kb_irq(otg_global_type *g) {
  const uint32_t ep = EP_IN_ADDR_KEYBOARD & 0x7Fu;
#if SOUL_TWO_LANES
  // The try-out (soul_lanes.c): which lane, and the start of each microframe.
  // Its interrupt is only on meanwhile: the first one after the try-out goes
  // to TinyUSB, which switches it off.
  if (soul_lanes_trying) {
    const uint32_t ep2 = EP_IN_ADDR_LANE2 & 0x7Fu;
    const uint32_t daint = OTG_DEVICE(g)->daint;
    uint32_t what = 0;
    g->gintmsk |= USB_OTG_SOF_INT;
    if (g->gintsts & USB_OTG_SOF_FLAG) {
      g->gintsts = USB_OTG_SOF_FLAG;
      what = SOUL_LANES_IRQ_SOF;
    }
    if ((daint & (1u << ep)) && (USB_INEPT(g, ep)->diepint & 1u))
      what |= SOUL_LANES_IRQ_1;
    if ((daint & (1u << ep2)) && (USB_INEPT(g, ep2)->diepint & 1u))
      what |= SOUL_LANES_IRQ_2;
    soul_lanes_irq(what, board_cycle_count());
  }
#endif
#if defined(SA_USB_LOCK)
  // (TinyUSB clears the flag and takes the interrupt off again)
  if (g->gintmsk & g->gintsts & USB_OTG_SOF_INT)
    sa_lock_sof(DWT->CYCCNT, OTG_DEVICE(g)->dsts >> 8);
#endif
  if ((OTG_DEVICE(g)->daint & (1u << ep)) && (USB_INEPT(g, ep)->diepint & 1u)) {
#if defined(SA_USB_LOCK)
    sa_lock_taken(DWT->CYCCNT);
#endif
    soul_stats_kb_taken_irq();
  }
}
#if defined(SA_USB_LOCK)
void sa_lock_ask(void) {
  // (At full speed a report is 25 us on its way before "taken": not worth it
  // at one question a millisecond)
  if (tud_suspended() || !soul_usb_high_speed()) {
    sa_lock.on = sa_lock.known = false;
    return;
  }
  const uint32_t khz = soul_usb_poll_khz();
  sa_lock.poll = F_CPU / 1000u / khz;
  sa_lock.frames = 8u / khz - 1u;
  otg_global_type *const g = otg_global;
  // (One read-modify-write with the USB interrupt out of the way)
  __disable_irq();
  g->gintsts = USB_OTG_SOF_FLAG;
  g->gintmsk |= USB_OTG_SOF_INT;
  __enable_irq();
}
#endif
#define BOARD_USB_KB_IRQ(g) board_usb_kb_irq(g)
#else
#define BOARD_USB_KB_IRQ(g)
#endif

void OTGFS1_IRQHandler(void) {
  BOARD_USB_KB_IRQ(OTG1_GLOBAL);
  tud_int_handler(0);
}

void OTGHS_IRQHandler(void) {
  BOARD_USB_KB_IRQ(OTG2_GLOBAL);
  tud_int_handler(1);
}

//--------------------------------------------------------------------+
// TinyUSB Callbacks
//--------------------------------------------------------------------+

#if !defined(SOUL_INSTANT)
void tud_suspend_cb(bool remote_wakeup_en) {
  // Stop PHY clock on suspend to save power
  usb_stop_phy_clk(otg_global);
}

void tud_resume_cb(void) { usb_open_phy_clk(otg_global); }
#endif
// (Soul Instant 68: the PHY's clock keeps running. With it stopped, a bus reset
// straight out of suspend - a PC that is switched on, or comes back from deep
// sleep - would find a deaf keyboard until it is plugged in again, and a key
// could not wake the PC: the wake signal needs that clock. The sensors, which
// go off, are what counts: about 0.3 A against a few mA)
