/*
 * WCH CH32V30x board layer for Soul CH32V: clocks, USB port choice, serial,
 * cycle counter, the way out, reading the chip.
 *
 * Clocks. Soul CH32V does not know the board's crystal (there may be none),
 * so the core runs from the internal 8 MHz oscillator: PLL x 12 = 96 MHz.
 * Not 144 MHz: WCH's flash notes say flash reads above 120 MHz need the
 * core clock halved around them, and 96 MHz gives USB full speed its 48 MHz
 * straight from the PLL (/ 2). APB2 = 96 MHz (ADC / 8 = 12 MHz), APB1 = 48.
 *
 * A crystal is only used for the high-speed USB PHY, whose PLL needs a
 * 3 / 4 / 5 / 8 MHz reference cut from it. Its frequency is measured at
 * power-up against the internal oscillator: timer 5 captures the internal
 * 40 kHz LSI on channel 4 (the chip's own calibration path, AFIO remap),
 * once with the core on the internal oscillator and once on the crystal.
 *
 * USB. The full-speed controller (USBFS) sits on PA11 / PA12, the
 * high-speed one (USBHS, built-in PHY, 8 kHz polling) on its own pins. Which
 * one the USB-C socket reaches is not known either: as on Soul AT32, the
 * port the board answered on when the key finder ran, else a guess (the PC's
 * 15 kOhm pull-downs hold PA11 / PA12 low against our weak pull-ups when the
 * socket is wired there), then, if the PC has not talked to us within 2 s, a
 * reset onto the other one (kept in .noinit across the reset).
 *
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version. See <https://www.gnu.org/licenses/>.
 */

#include "hardware/hardware.h"

#include "ch32v30x.h"
#include "ch32v_board.h"
#include "tusb.h"

#if defined(SOUL_AT32_UNIVERSAL)
#include "eeconfig.h"
#include "soul_at32.h"
#include "usb_poll.h"
#endif

_Static_assert(F_CPU == 96000000, "board.c sets the PLL for 96 MHz");

//--------------------------------------------------------------------+
// Cycle counter: the core's 64-bit SysTick, free running at HCLK
//--------------------------------------------------------------------+

void ch32_systick_start(void) {
  if (SysTick->CTLR & SYSTICK_STE)
    return;
  SysTick->CTLR = 0;
  SysTick->CNTL = 0;
  SysTick->CNTH = 0;
  SysTick->CTLR = SYSTICK_STE | SYSTICK_STCLK_HCLK; // count up, no reload
}

uint32_t ch32_cycles(void) { return SysTick->CNTL; }

uint64_t ch32_cycles64(void) {
  uint32_t hi, lo;
  do {
    hi = SysTick->CNTH;
    lo = SysTick->CNTL;
  } while (hi != SysTick->CNTH);
  return ((uint64_t)hi << 32) | lo;
}

uint32_t board_cycle_count(void) { return ch32_cycles(); }

// Busy wait before the SysTick runs (core on the 8 MHz HSI: ~4 cycles a pass)
static void ch32_spin(uint32_t n) {
  for (volatile uint32_t i = 0; i < n; i++)
    ;
}

//--------------------------------------------------------------------+
// Clock
//--------------------------------------------------------------------+

static uint32_t board_hse_hz; // measured crystal, 0 = none or unusable

static bool ch32_wait(volatile uint32_t *reg, uint32_t mask, uint32_t want,
                      uint32_t tries) {
  while (tries--)
    if ((*reg & mask) == want)
      return true;
  return false;
}

ROOM_COLD static bool ch32_sysclk(uint32_t sw, uint32_t sws) {
  RCC->CFGR0 = (RCC->CFGR0 & ~RCC_SW_MASK) | sw;
  return ch32_wait(&RCC->CFGR0, RCC_SWS_MASK, sws, 100000);
}

// Timer 5 (general purpose, APB1) registers used for the crystal check
#define TIM5_BASE 0x40000C00u
#define TIM5_REG(off) (*(volatile uint32_t *)(TIM5_BASE + (off)))
#define TIM5_CTLR1 TIM5_REG(0x00)
#define TIM5_INTFR TIM5_REG(0x10)
#define TIM5_CHCTLR2 TIM5_REG(0x1C)
#define TIM5_CCER TIM5_REG(0x20)
#define TIM5_CNT TIM5_REG(0x24)
#define TIM5_PSC TIM5_REG(0x28)
#define TIM5_ATRLR TIM5_REG(0x2C)
#define TIM5_CH4CVR TIM5_REG(0x40)
#define RCC_APB1_TIM5 (1u << 3)
#define AFIO_PCFR1_TIM5CH4_IREMAP (1u << 16)
#define RCC_LSIRDY (1u << 1)

// Timer ticks (at the core clock) over 4 captures of 8 LSI periods each
// (~800 us); 0 when the capture never came
static uint32_t ch32_lsi_ticks(void) {
  TIM5_CTLR1 = 0;
  TIM5_PSC = 0;
  TIM5_ATRLR = 0xFFFF;
  TIM5_CNT = 0;
  // CC4S = 01 (input 4), IC4PSC = 11 (a capture every 8 edges)
  TIM5_CHCTLR2 = (1u << 8) | (3u << 10);
  TIM5_CCER = 1u << 12; // CC4E
  TIM5_CTLR1 = 1;       // CEN
  uint32_t prev = 0, sum = 0;
  for (int i = -1; i < 4; i++) {
    TIM5_INTFR = 0;
    if (!ch32_wait(&TIM5_INTFR, 1u << 4, 1u << 4, 400000))
      return 0;
    const uint32_t now = TIM5_CH4CVR & 0xFFFF;
    if (i >= 0)
      sum += (now - prev) & 0xFFFF;
    prev = now;
  }
  TIM5_CTLR1 = 0;
  return sum;
}

// Crystals a keyboard may carry (Hz)
static const uint32_t board_crystals[] = {8000000,  12000000, 16000000,
                                          24000000, 25000000, 20000000,
                                          10000000, 32000000};

ROOM_COLD static void board_measure_hse(void) {
  board_hse_hz = 0;
  RCC->CTLR |= RCC_HSEON;
  bool up = false;
  // ~10 ms at 8 MHz, a few tries (a crystal can take a while to start)
  for (uint32_t i = 0; i < 4 && !up; i++)
    up = ch32_wait(&RCC->CTLR, RCC_HSERDY, RCC_HSERDY, 20000);
  if (!up) {
    RCC->CTLR &= ~RCC_HSEON;
    return;
  }
  RCC->RSTSCKR |= RCC_LSION;
  if (!ch32_wait(&RCC->RSTSCKR, RCC_LSIRDY, RCC_LSIRDY, 100000))
    return;
  RCC->APB2PCENR |= RCC_APB2_AFIO;
  RCC->APB1PCENR |= RCC_APB1_TIM5;
  AFIO->PCFR1 |= AFIO_PCFR1_TIM5CH4_IREMAP;
  // APB1 undivided, so the timer counts the core clock
  RCC->CFGR0 &= ~RCC_PPRE1_MASK;
  const uint32_t on_hsi = ch32_lsi_ticks();
  uint32_t on_hse = 0;
  if (on_hsi && ch32_sysclk(1u, 1u << 2)) { // SW = HSE, SWS = HSE
    on_hse = ch32_lsi_ticks();
    ch32_sysclk(RCC_SW_HSI, RCC_SWS_HSI);
  }
  AFIO->PCFR1 &= ~AFIO_PCFR1_TIM5CH4_IREMAP;
  RCC->APB1PRSTR |= RCC_APB1_TIM5;
  RCC->APB1PRSTR &= ~RCC_APB1_TIM5;
  RCC->APB1PCENR &= ~RCC_APB1_TIM5;
  if (!on_hsi || !on_hse)
    return;
  const uint32_t hz =
      (uint32_t)(((uint64_t)CH32_HSI_HZ * on_hse + on_hsi / 2) / on_hsi);
  // Within 3 % of a known crystal (the internal oscillator is good to ~1 %)
  for (uint32_t i = 0; i < M_ARRAY_SIZE(board_crystals); i++) {
    const uint32_t c = board_crystals[i];
    if (hz > c - c / 33 && hz < c + c / 33) {
      board_hse_hz = c;
      return;
    }
  }
}

uint32_t ch32_hse_hz(void) { return board_hse_hz; }

ROOM_COLD static void board_clock_init(void) {
  // Whatever ran before (WCH's loader, a maker's bootloader): back to the
  // internal oscillator, PLL off
  RCC->CTLR |= RCC_HSION;
  ch32_wait(&RCC->CTLR, RCC_HSIRDY, RCC_HSIRDY, 100000);
  ch32_sysclk(RCC_SW_HSI, RCC_SWS_HSI);
  RCC->CTLR &= ~RCC_PLLON;
  ch32_wait(&RCC->CTLR, RCC_PLLRDY, 0, 100000);
  RCC->CFGR0 &= ~(RCC_HPRE_MASK | RCC_PPRE1_MASK | RCC_PPRE2_MASK |
                  RCC_ADCPRE_MASK | RCC_MCO_MASK);
  RCC->INTR = 0x00FF0000u; // clear the clock interrupt flags, none enabled

  board_measure_hse();

  // PLL: HSI undivided x 12 = 96 MHz. USBFS 48 MHz = PLL / 2.
  EXTEN->EXTEN_CTR |= EXTEN_PLL_HSI_PRE;
  RCC->CFGR0 = (RCC->CFGR0 & ~(RCC_PLLSRC | RCC_PLLXTPRE | RCC_PLLMUL_MASK |
                               RCC_USBPRE_MASK | RCC_PPRE1_MASK |
                               RCC_PPRE2_MASK | RCC_ADCPRE_MASK)) |
               CH32_PLLMUL_12 | CH32_USBPRE_DIV2 | RCC_PPRE1_DIV2 |
               CH32_ADCPRE_DIV8;
  RCC->CTLR |= RCC_PLLON;
  if (!ch32_wait(&RCC->CTLR, RCC_PLLRDY, RCC_PLLRDY, 200000) ||
      !ch32_sysclk(RCC_SW_PLL, RCC_SWS_PLL))
    board_error_handler();
  ch32_systick_start();
}

//--------------------------------------------------------------------+
// USB
//--------------------------------------------------------------------+

static uint8_t board_rhport; // 0 USBFS, 1 USBHS
#define BOARD_USB_TRY_MAGIC 0x50524F54u
// volatile: the reset that reads it back is invisible to the compiler, which
// would otherwise drop the stores just before NVIC_SystemReset as dead
__attribute__((section(".noinit"))) static volatile uint32_t board_usb_try[2];

uint8_t board_usb_rhport(void) { return board_rhport; }

// The high-speed PHY's reference from the crystal: source / (div + 1) is 3,
// 4, 5 or 8 MHz. Returns false for a crystal it cannot divide down.
bool ch32_usbhs_ref(uint32_t hse, uint32_t *div, uint32_t *ref) {
  static const uint32_t refs[4] = {3000000, 4000000, 8000000, 5000000};
  // 4 MHz first (WCH's own set-up), then the others
  static const uint8_t order[4] = {1, 3, 0, 2};
  for (uint32_t o = 0; o < 4; o++)
    for (uint32_t d = 1; d <= 8; d++)
      if (hse == refs[order[o]] * d) {
        *div = d - 1;
        *ref = order[o];
        return true;
      }
  return false;
}

// USBHS is on the CH32V305 and CH32V307 only (the V303 and chips that do
// not give a known ID get full speed), and needs a crystal it can divide
static bool board_hs_possible(void) {
  const uint32_t f = ch32_family();
  uint32_t div, ref;
  return (f == 0x305 || f == 0x307) && board_hse_hz &&
         ch32_usbhs_ref(board_hse_hz, &div, &ref);
}

// Pull-ups on PA11 / PA12: how many read low (held by the PC's pull-downs)
ROOM_COLD static uint32_t board_fs_pair_low(void) {
  RCC->APB2PCENR |= RCC_APB2_GPIOA;
  GPIOA->BSHR = (1u << 11) | (1u << 12);
  GPIOA->CFGHR = (GPIOA->CFGHR & ~((0xFu << 12) | (0xFu << 16))) |
                 (0x8u << 12) | (0x8u << 16); // input, pull (up: ODR = 1)
  ch32_spin(2000);
  const uint32_t idr = GPIOA->INDR;
  const uint32_t low = ((idr >> 11) & 1 ? 0 : 1) + ((idr >> 12) & 1 ? 0 : 1);
  GPIOA->CFGHR = (GPIOA->CFGHR & ~((0xFu << 12) | (0xFu << 16))) |
                 (0x4u << 12) | (0x4u << 16); // floating input again
  return low;
}

static uint8_t board_pick_usb(void) {
  if (!board_hs_possible())
    return 0;
  if (board_usb_try[0] == BOARD_USB_TRY_MAGIC)
    return board_usb_try[1] & 1;
#if defined(SOUL_AT32_UNIVERSAL)
  // The port the board answered on when the key finder set it up
  const sa_block_t *b = sa_block_written();
  if (b && b->usb_port != SA_USB_UNKNOWN)
    return b->usb_port == SA_USB_HS;
#endif
  // The PC's pull-downs on the full-speed pair: it is wired there
  return board_fs_pair_low() >= 2 ? 0 : 1;
}

ROOM_COLD static void board_usb_init(void) {
  board_rhport = board_pick_usb();
  uint32_t div = 0, ref = 0;
  const bool hs_clock = board_hs_possible() && ch32_usbhs_ref(board_hse_hz, &div, &ref);
  if (hs_clock) {
    // The PHY PLL from the crystal (it also feeds USBFS a clean 48 MHz)
    RCC->CFGR2 = (RCC->CFGR2 & ~(RCC_USBHS_DIV_MASK | RCC_USBHS_SRC_HSI |
                                 RCC_USBHS_REF_MASK)) |
                 (div << RCC_USBHS_DIV_SHIFT) | (ref << RCC_USBHS_REF_SHIFT) |
                 RCC_USBHS_PLL_ALIVE;
  }
  if (board_rhport == 0) {
    // 48 MHz from the PHY PLL when there is a crystal, else PLL / 2 (from
    // the internal oscillator)
    if (hs_clock)
      RCC->CFGR2 |= RCC_USBFS_SRC_PHY;
    else
      RCC->CFGR2 &= ~RCC_USBFS_SRC_PHY;
    RCC->AHBPCENR |= RCC_AHB_USBFS;
  } else {
    RCC->AHBPCENR |= RCC_AHB_USBHS;
  }
}

// No bus activity this long after the main loop starts: the other port
#define BOARD_USB_WAIT_MS 2000

static void board_usb_watch(void) {
  static uint32_t since;
  static uint8_t state; // 0 not started, 1 waiting, 2 done
  if (state == 2 || !board_hs_possible())
    return;
  if (state == 0) {
    since = timer_read();
    state = 1;
    return;
  }
  if (tud_connected()) {
    board_usb_try[0] = 0;
    state = 2;
  } else if (timer_elapsed(since) > BOARD_USB_WAIT_MS) {
    board_usb_try[0] = BOARD_USB_TRY_MAGIC;
    board_usb_try[1] = board_rhport ^ 1u;
    NVIC_SystemReset();
  }
}

#if defined(SOUL_AT32_UNIVERSAL)
uint8_t sa_hw_usb_port(void) { return board_rhport ? SA_USB_HS : SA_USB_FS; }

bool sa_hw_hext(void) { return board_hse_hz != 0; }

// Main loop passes over the last second (see the AT32 board.c)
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
#endif

//--------------------------------------------------------------------+
// Board API
//--------------------------------------------------------------------+

void ch32_watchdog_feed(void) { IWDG->CTLR = IWDG_RELOAD_KEY; }

ROOM_COLD void board_init(void) {
  // A watchdog the maker turned on in the option bytes keeps running: fed
  // here, in board_task and around flash erases
  ch32_watchdog_feed();
  // WCH's start-up values for the QingKe V4 core's pipelining and
  // interrupt set-up (no hardware stacking: the handlers save their own
  // registers), done in one place the emulator check can step over
  ch32_core_setup();
  board_clock_init();
  board_usb_init();
  // Interrupts on: start-up turned them off and nothing else turns them back
  // on (ch32_irq_restore only puts back the state it found), so without this
  // the tick and USB interrupts would never run on a real chip
  __enable_irq();
}

void board_error_handler(void) {
  __disable_irq();
  while (1)
    ;
}

void board_task(void) {
  ch32_watchdog_feed();
  board_usb_watch();
#if defined(SOUL_AT32_UNIVERSAL)
  board_count_loop();
#endif
}

void board_reset(void) { NVIC_SystemReset(); }

// The WCH ISP loader in ROM is reached only with the BOOT0 pin high at
// power-up: WCH documents no way into it from a running program on these
// chips (newer WCH parts have one; these do not). So "update mode" here is
// a plain restart, and the way back to the stock firmware is BOOT0 (see
// docs/CH32V.md). Behind a maker's bootloader the same, until its entry is
// known.
void board_enter_bootloader(void) { NVIC_SystemReset(); }

uint32_t board_serial(char *buf) {
  const volatile uint8_t *uid = (const volatile uint8_t *)CH32_ESIG_UNIID;
  for (uint32_t i = 0; i < 12; i++) {
    buf[i * 2] = M_HEX(uid[i] >> 4);
    buf[i * 2 + 1] = M_HEX(uid[i] & 0x0F);
  }
  return 24;
}

#if defined(BOARD_HAS_READ_MEMORY)
bool board_read_memory(uint32_t addr, uint32_t len, uint8_t *out) {
  // Only regions that read without a fault: the flash (to the size the
  // chip reports), the ID / size words and the option bytes
  uint32_t kb = *(const volatile uint16_t *)CH32_ESIG_FLACAP;
  if (kb == 0 || kb == 0xFFFF || kb > 480)
    kb = 256;
  const struct {
    uint32_t start, end;
  } regions[] = {
      {FLASH_BASE, FLASH_BASE + kb * 1024},
      {CH32_ESIG_FLACAP, CH32_OB_BASE},
      {CH32_OB_BASE, CH32_OB_BASE + 16},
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

__attribute__((interrupt)) void USBFS_IRQHandler(void) { tud_int_handler(0); }

__attribute__((interrupt)) void USBHS_IRQHandler(void) { tud_int_handler(1); }
