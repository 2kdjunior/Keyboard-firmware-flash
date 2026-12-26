/*
 * STM32F4-class board layer of the movable Soul: nothing about the board is
 * known beforehand (docs/ANY-CHIP.md).
 *
 * The crystal. USB needs 48 MHz, so its frequency must be known. In turn:
 *   1. what the PC side filled in (soul_any_cfg.hse_hz);
 *   2. what the maker's bootloader left in PLLCFGR: it ran USB, so 48 MHz *
 *      Q * M / N is the crystal (only believed when that is a usual value);
 *   3. measured against the chip's own 16 MHz oscillator (TIM11's capture
 *      input can be the crystal divided by 31);
 *      or, where that input is not there, against the watchdog's oscillator:
 *      how long 32 of its register updates take on either clock;
 *   4. a usual value, another one at each start where both USB ports stay
 *      silent. The highest first: a guess that is too low would run the core
 *      too fast.
 * With no crystal at all the internal oscillator runs USB, trimmed to the
 * PC's 1 ms frames as soon as they are seen.
 *
 * The USB port: OTG_FS on PA11 / PA12 or OTG_HS with its full-speed PHY on
 * PB14 / PB15. A guess (the PC's pull-downs), then the other one after 2 s
 * without a PC, as Soul AT32 (src/hardware/at32f405xx/board.c).
 *
 * NOT tried on a chip: built and checked in the emulator only.
 *
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version. See <https://www.gnu.org/licenses/>.
 */
#include "hardware/hardware.h"

#include "any_f4.h"
#include "eeconfig.h"
#include "soul_at32.h"
#include "tusb.h"
#include "usb_poll.h"

#if defined(USB_OTG_HS_PERIPH_BASE)
#define F4_HS 1
#else
#define F4_HS 0
#endif

uint32_t SystemCoreClock = F_CPU; // TinyUSB's DWC2 driver asks

static uint32_t f4_left_pllcfgr; // PLLCFGR as the maker's bootloader left it
static uint32_t f4_hse;          // the crystal, 0: none
static bool f4_hse_sure;
static uint8_t f4_rhport;
static bool f4_pinned, f4_host;

uint8_t board_usb_rhport(void) { return f4_rhport; }
uint8_t sa_hw_usb_port(void) { return f4_rhport ? SA_USB_HS : SA_USB_FS; }
bool f4_crystal(void) { return f4_hse != 0; }
bool sa_hw_hext(void) { return f4_hse != 0; }
uint8_t sa_hw_vendor(void) { return SOUL_VENDOR_ANY; }

//--------------------------------------------------------------------+
// Reset state, watchdog, backup registers (src/soul_any_start.c)
//--------------------------------------------------------------------+

void any_hw_feed(void) { IWDG->KR = 0xAAAA; }

void any_hw_quiesce(void) {
  if (!f4_left_pllcfgr)
    f4_left_pllcfgr = RCC->PLLCFGR;
  SysTick->CTRL = 0;
  // Every peripheral's reset, then from the internal oscillator with the PLL
  // off, all clocks to peripherals off
  RCC->AHB1RSTR = 0xFFFFFFFFu;
  RCC->AHB1RSTR = 0;
  RCC->AHB2RSTR = 0xFFFFFFFFu;
  RCC->AHB2RSTR = 0;
  RCC->APB1RSTR = 0xFFFFFFFFu;
  RCC->APB1RSTR = 0;
  RCC->APB2RSTR = 0xFFFFFFFFu;
  RCC->APB2RSTR = 0;
  RCC->CR |= RCC_CR_HSION;
  while (!(RCC->CR & RCC_CR_HSIRDY))
    ;
  RCC->CFGR = 0;
  while (RCC->CFGR & RCC_CFGR_SWS)
    ;
  RCC->CR &= ~(RCC_CR_PLLON | RCC_CR_HSEON | RCC_CR_CSSON);
  while (RCC->CR & RCC_CR_PLLRDY)
    ;
  RCC->CIR = 0;
  FLASH->ACR = 0;
}

void any_hw_reset_cause(bool *power_on, bool *wdt) {
  const uint32_t csr = RCC->CSR;
  RCC->CSR |= RCC_CSR_RMVF;
  *power_on = (csr & (RCC_CSR_PORRSTF | RCC_CSR_BORRSTF)) != 0;
  *wdt = (csr & (RCC_CSR_IWDGRSTF | RCC_CSR_WWDGRSTF)) != 0;
}

void any_hw_wdt_start(void) {
  IWDG->KR = 0xCCCC;
  IWDG->KR = 0x5555;
  IWDG->PR = 4; // / 64: about 8 s at 32 kHz, never under 5 s
  IWDG->RLR = 4095;
  for (uint32_t i = 0; IWDG->SR && i < 200000; i++)
    ;
  IWDG->KR = 0xAAAA;
}

void any_hw_backup_open(void) {
  RCC->APB1ENR |= RCC_APB1ENR_PWREN;
  (void)RCC->APB1ENR;
  PWR->CR |= PWR_CR_DBP;
}

// Backup registers 15..19 (makers use the first ones)
volatile uint32_t *any_hw_keep(uint32_t i) { return &RTC->BKP0R + 15 + i; }

//--------------------------------------------------------------------+
// Clocks
//--------------------------------------------------------------------+

// Crystals keyboards have, MHz
static const uint8_t f4_usual[] = {8, 12, 16, 25, 24, 20, 26, 10, 6, 4};
// ... and the order they are guessed in (point 4 above)
static const uint8_t f4_guess[] = {25, 16, 12, 8};

// The usual value nearest to hz, 0 when none is within `permille`
static uint32_t f4_nearest(uint32_t hz, uint32_t permille) {
  uint32_t best = 0, off = 0xFFFFFFFFu;
  for (uint32_t i = 0; i < M_ARRAY_SIZE(f4_usual); i++) {
    const uint32_t f = f4_usual[i] * 1000000u;
    const uint32_t d = hz > f ? hz - f : f - hz;
    if (d <= f / 1000u * permille && d < off)
      best = f, off = d;
  }
  return best;
}

static uint32_t f4_from_pllcfgr(uint32_t p) {
  const uint32_t m = p & 63u, n = (p >> 6) & 511u, q = (p >> 24) & 15u;
  if (!(p & RCC_PLLCFGR_PLLSRC_HSE) || m < 2 || n < 50 || q < 2)
    return 0;
  return f4_nearest((uint32_t)(48000000ull * q * m / n), 3);
}

// The crystal against the internal oscillator (on now, 16 MHz, 1 %): TIM11
// channel 1 captures every 8th edge of the crystal / 31
static uint32_t f4_measure(void) {
  RCC->CFGR = (RCC->CFGR & ~RCC_CFGR_RTCPRE) | (31u << RCC_CFGR_RTCPRE_Pos);
  RCC->APB2ENR |= RCC_APB2ENR_TIM11EN;
  (void)RCC->APB2ENR;
  TIM11->OR = 2; // TI1 = HSE_RTC
  TIM11->PSC = 0;
  TIM11->ARR = 0xFFFF;
  TIM11->EGR = TIM_EGR_UG;
  TIM11->CCMR1 = TIM_CCMR1_CC1S_0 | (3u << TIM_CCMR1_IC1PSC_Pos);
  TIM11->CCER = TIM_CCER_CC1E;
  TIM11->CR1 = TIM_CR1_CEN;
  uint32_t last = 0, ticks = 0, got = 0;
  for (; got < 65; got++) {
    uint32_t guard = 20000;
    while (!(TIM11->SR & TIM_SR_CC1IF) && --guard)
      ;
    if (!guard)
      break;
    const uint32_t now = TIM11->CCR1;
    if (got)
      ticks += (now - last) & 0xFFFFu;
    last = now;
  }
  TIM11->CR1 = 0;
  TIM11->CCER = 0;
  RCC->APB2ENR &= ~RCC_APB2ENR_TIM11EN;
  if (got < 65 || !ticks)
    return 0;
  return f4_nearest((uint32_t)(16000000ull * 31u * 8u * 64u / ticks), 20);
}

// How long 32 updates of the watchdog's reload register take, in core cycles:
// each waits for the watchdog's own 32 kHz clock, so the sum is the same time
// whatever clock the core runs from
static uint32_t f4_iwdg_time(void) {
  uint32_t start = 0;
  for (uint32_t i = 0; i < 34; i++) {
    if (i == 2) // in step with it now
      start = DWT->CYCCNT;
    IWDG->KR = 0x5555;
    IWDG->RLR = 4095;
    uint32_t guard = 100000;
    while (IWDG->SR && --guard)
      ;
    IWDG->KR = 0xAAAA;
    if (!guard)
      return 0;
  }
  return DWT->CYCCNT - start;
}

static uint32_t f4_measure_iwdg(void) {
  const uint32_t hsi = f4_iwdg_time();
  RCC->CFGR = (RCC->CFGR & ~RCC_CFGR_SW) | RCC_CFGR_SW_HSE;
  while ((RCC->CFGR & RCC_CFGR_SWS) != RCC_CFGR_SWS_HSE)
    ;
  const uint32_t hse = f4_iwdg_time();
  RCC->CFGR &= ~RCC_CFGR_SW;
  while (RCC->CFGR & RCC_CFGR_SWS)
    ;
  // (under 2 cycles an update: nothing was waited for)
  if (hsi < 3200 || !hse)
    return 0;
  return f4_nearest((uint32_t)(16000000ull * hse / hsi), 40);
}

static bool f4_hse_start(void) {
  // A crystal is ready in a few ms; an oscillator module needs none of this
  RCC->CR |= RCC_CR_HSEON;
  for (uint32_t i = 0; i < 400000; i++) { // over 100 ms at 16 MHz
    if (RCC->CR & RCC_CR_HSERDY)
      return true;
    if ((i & 0xFFFu) == 0)
      any_hw_feed();
  }
  RCC->CR &= ~RCC_CR_HSEON;
  return false;
}

static bool f4_pll(uint32_t src, uint32_t m) {
  // 1 MHz in, 336 MHz, USB 48 MHz, the core at F_CPU
  RCC->CR &= ~RCC_CR_PLLON;
  while (RCC->CR & RCC_CR_PLLRDY)
    ;
  RCC->PLLCFGR = m | (336u << RCC_PLLCFGR_PLLN_Pos) |
                 ((336000000u / F_CPU / 2u - 1u) << RCC_PLLCFGR_PLLP_Pos) | src |
                 (7u << RCC_PLLCFGR_PLLQ_Pos);
  RCC->CR |= RCC_CR_PLLON;
  for (uint32_t i = 0; i < 40000; i++) // 10 ms and more; it takes 0.3 ms
    if (RCC->CR & RCC_CR_PLLRDY)
      return true;
  return false;
}

static void f4_clocks(void) {
  RCC->APB1ENR |= RCC_APB1ENR_PWREN;
  (void)RCC->APB1ENR;
  PWR->CR |= PWR_CR_VOS;
  bool ok = false;
  if (f4_hse_start()) {
    const uint32_t told = SOUL_ANY_CFG->hse_hz, tries = any_tries();
    f4_hse = told >= 4000000u && told <= 26000000u ? told : 0;
    if (!f4_hse)
      f4_hse = f4_from_pllcfgr(f4_left_pllcfgr);
    if (!f4_hse)
      f4_hse = f4_measure();
    f4_hse_sure = f4_hse != 0;
    if (!f4_hse && tries == 0)
      f4_hse = f4_measure_iwdg();
    if (f4_hse)
      ok = f4_pll(RCC_PLLCFGR_PLLSRC_HSE, f4_hse / 1000000u);
    for (uint32_t i = 0; !ok && i < M_ARRAY_SIZE(f4_guess); i++) {
      f4_hse_sure = false;
      f4_hse = f4_guess[(tries + i) % M_ARRAY_SIZE(f4_guess)] * 1000000u;
      ok = f4_pll(RCC_PLLCFGR_PLLSRC_HSE, f4_hse / 1000000u);
    }
  }
  if (!ok) {
    f4_hse = 0;
    if (!f4_pll(0, 16)) // the 16 MHz internal oscillator
      any_leave(SOUL_REQUEST_UPDATER, true);
  }
  FLASH->ACR = FLASH_ACR_ICRST | FLASH_ACR_DCRST;
  const uint32_t wait = (F_CPU - 1u) / 30000000u;
  FLASH->ACR = FLASH_ACR_ICEN | FLASH_ACR_DCEN | FLASH_ACR_PRFTEN | wait;
  while ((FLASH->ACR & FLASH_ACR_LATENCY) != wait)
    ;
#if F_CPU > 84000000
  RCC->CFGR = RCC_CFGR_PPRE1_DIV4 | RCC_CFGR_PPRE2_DIV2;
#else
  RCC->CFGR = RCC_CFGR_PPRE1_DIV2 | RCC_CFGR_PPRE2_DIV1;
#endif
  RCC->CFGR |= RCC_CFGR_SW_PLL;
  while ((RCC->CFGR & RCC_CFGR_SWS) != RCC_CFGR_SWS_PLL)
    ;
}

//--------------------------------------------------------------------+
// USB
//--------------------------------------------------------------------+

static void f4_pin(GPIO_TypeDef *g, uint32_t n, uint32_t mode, uint32_t pull, uint32_t af) {
  g->OTYPER &= ~(1u << n);
  g->OSPEEDR |= 3u << (n * 2);
  g->PUPDR = (g->PUPDR & ~(3u << (n * 2))) | (pull << (n * 2));
  g->AFR[n / 8] = (g->AFR[n / 8] & ~(15u << (n % 8 * 4))) | (af << (n % 8 * 4));
  g->MODER = (g->MODER & ~(3u << (n * 2))) | (mode << (n * 2));
}

#if F4_HS
static uint32_t f4_pair_low(GPIO_TypeDef *g, uint32_t a) {
  f4_pin(g, a, 0, 1, 0);
  f4_pin(g, a + 1, 0, 1, 0);
  for (volatile uint32_t d = 0; d < 2000; d++)
    ;
  const uint32_t idr = g->IDR;
  f4_pin(g, a, 0, 0, 0);
  f4_pin(g, a + 1, 0, 0, 0);
  return !((idr >> a) & 1u) + !((idr >> (a + 1)) & 1u);
}
#endif

static uint8_t f4_pick_port(void) {
#if F4_HS
  const uint32_t told = SOUL_ANY_CFG->usb_port;
  if (told == SA_USB_FS || told == SA_USB_HS) {
    f4_pinned = true;
    return told == SA_USB_HS;
  }
  // The board was set up: the port the key finder answered on
  const sa_block_t *b = sa_block_written();
  if (b && b->usb_port != SA_USB_UNKNOWN) {
    f4_pinned = true;
    return b->usb_port == SA_USB_HS;
  }
  const uint32_t fs = f4_pair_low(GPIOA, 11), hs = f4_pair_low(GPIOB, 14);
  f4_host = fs + hs > 0;
  const uint32_t taken = any_usb_taken();
  if (taken)
    return taken & SOUL_USB_PORT;
  return hs > fs;
#else
  f4_host = true;
  return 0;
#endif
}

static void f4_usb_init(void) {
  f4_rhport = f4_pick_port();
#if F4_HS
  if (f4_rhport) {
    f4_pin(GPIOB, 14, 2, 0, 12);
    f4_pin(GPIOB, 15, 2, 0, 12);
    RCC->AHB1ENR |= RCC_AHB1ENR_OTGHSEN;
    // Without this the core stops with the CPU (its ULPI clock is not there)
    RCC->AHB1LPENR &= ~RCC_AHB1LPENR_OTGHSULPILPEN;
    USB_OTG_HS->GCCFG |= USB_OTG_GCCFG_NOVBUSSENS;
    USB_OTG_HS->GCCFG &= ~(USB_OTG_GCCFG_VBUSBSEN | USB_OTG_GCCFG_VBUSASEN);
    NVIC_SetPriority(OTG_HS_IRQn, 0);
    return;
  }
#endif
  f4_pin(GPIOA, 11, 2, 0, 10);
  f4_pin(GPIOA, 12, 2, 0, 10);
  RCC->AHB2ENR |= RCC_AHB2ENR_OTGFSEN;
  USB_OTG_FS->GCCFG |= USB_OTG_GCCFG_NOVBUSSENS;
  USB_OTG_FS->GCCFG &= ~(USB_OTG_GCCFG_VBUSBSEN | USB_OTG_GCCFG_VBUSASEN);
  NVIC_SetPriority(OTG_FS_IRQn, 0);
}

#define F4_USB_WAIT_MS 2000

static void f4_usb_watch(void) {
  static uint32_t since;
  static uint8_t state; // 0 not started, 1 waiting, 2 done
  if (state == 2)
    return;
  if ((f4_pinned || !F4_HS) && (f4_hse_sure || !f4_hse)) {
    state = 2; // nothing else to try
    return;
  }
  if (state == 0) {
    since = timer_read();
    state = 1;
  } else if (tud_connected()) {
    state = 2;
  } else if (timer_elapsed(since) > F4_USB_WAIT_MS) {
    const uint32_t taken = any_usb_taken();
    // Both ports silent (or the only one): another crystal, when it is a guess
    if (!f4_hse_sure && (!F4_HS || f4_pinned || (taken & SOUL_USB_SECOND)))
      any_set_tries((any_tries() + 1u) & 0xFFu);
    any_usb_retry(soul_usb_next(taken, f4_rhport, f4_host));
  }
}

// No crystal: the internal oscillator (0.5 % a step) follows the PC's frames
static void f4_trim(void) {
  static uint32_t frame, at;
  if (f4_hse || !tud_connected() || tud_suspended())
    return;
  const uint32_t base =
#if F4_HS
      f4_rhport ? USB_OTG_HS_PERIPH_BASE :
#endif
                USB_OTG_FS_PERIPH_BASE;
  const uint32_t f =
      (((USB_OTG_DeviceTypeDef *)(base + USB_OTG_DEVICE_BASE))->DSTS >> 8) & 0x7FFu;
  const uint32_t now = DWT->CYCCNT;
  if (f == frame)
    return;
  static uint32_t n;
  static uint32_t first;
  if (((f - frame) & 0x7FFu) != 1 || now - at > F_CPU / 500) {
    n = 0;
  }
  frame = f;
  at = now;
  if (n++ == 0) {
    first = now;
    return;
  }
  if (n <= 64)
    return;
  const int32_t off = (int32_t)(now - first) - (int32_t)(F_CPU / 1000 * 64);
  const int32_t step = (int32_t)(F_CPU / 1000 * 64) / 250; // 0.4 %
  const uint32_t trim = (RCC->CR & RCC_CR_HSITRIM) >> RCC_CR_HSITRIM_Pos;
  if (off > step && trim > 0)
    RCC->CR = (RCC->CR & ~RCC_CR_HSITRIM) | ((trim - 1) << RCC_CR_HSITRIM_Pos);
  else if (off < -step && trim < 31)
    RCC->CR = (RCC->CR & ~RCC_CR_HSITRIM) | ((trim + 1) << RCC_CR_HSITRIM_Pos);
  n = 0;
}

//--------------------------------------------------------------------+
// The board API
//--------------------------------------------------------------------+

static uint32_t board_loops, board_loops_since;
static uint16_t board_loops_rate;

void sa_hw_usb_rate(uint8_t *out) {
  out[0] = 1;
  out[1] = 1; // full speed: 1000 Hz
  out[2] = (uint8_t)board_loops_rate;
  out[3] = (uint8_t)(board_loops_rate >> 8);
}

void board_init(void) {
  any_hw_quiesce();
  any_rescue_start(); // may leave for the updater
  RCC->AHB1ENR |= RCC_AHB1ENR_GPIOAEN | RCC_AHB1ENR_GPIOBEN | RCC_AHB1ENR_GPIOCEN;
  (void)RCC->AHB1ENR;
  CoreDebug->DEMCR |= CoreDebug_DEMCR_TRCENA_Msk;
  DWT->CTRL |= DWT_CTRL_CYCCNTENA_Msk;
  DWT->CYCCNT = 0;
  f4_clocks();
  NVIC_SetPriorityGrouping(3);
  f4_usb_init();
  __enable_irq();
}

void board_task(void) {
  any_rescue_task();
  f4_usb_watch();
  f4_trim();
  // The full-speed core has 4 endpoints: no room for the game controller. With
  // it on, no PC could set the keyboard up any more
  if (!f4_rhport && eeconfig->options.xinput_enabled) {
    eeconfig_options_t o = eeconfig->options;
    o.xinput_enabled = false;
    EECONFIG_WRITE(options, &o);
  }
  board_loops++;
  if (timer_elapsed(board_loops_since) >= 1000) {
    board_loops_rate = board_loops > 0xFFFF ? 0xFFFF : (uint16_t)board_loops;
    board_loops = 0;
    board_loops_since = timer_read();
  }
}

void board_error_handler(void) { any_leave(SOUL_REQUEST_UPDATER, true); }

void board_reset(void) { NVIC_SystemReset(); }

void board_enter_bootloader(void) { any_leave(SOUL_REQUEST_UPDATER, true); }

void sa_hw_leave(uint8_t mode) {
  // 1 = going back to stock: Soul's own settings go first; 2 = the chip's own
  // recovery mode
  any_leave(mode == 2 ? SOUL_REQUEST_ROM : SOUL_REQUEST_UPDATER, mode != 1);
}

uint32_t board_serial(char *buf) {
  for (uint32_t i = 0; i < 12; i++) {
    const uint8_t x = *(const volatile uint8_t *)(0x1FFF7A10u + i);
    buf[i * 2] = M_HEX(x >> 4);
    buf[i * 2 + 1] = M_HEX(x & 0x0F);
  }
  return 24;
}

uint32_t board_cycle_count(void) { return DWT->CYCCNT; }

uint16_t sa_hw_flash_kb(void) { return *(const volatile uint16_t *)0x1FFF7A22u; }

bool board_read_memory(uint32_t addr, uint32_t len, uint8_t *out) {
  const uint32_t kb = sa_hw_flash_kb();
  const struct {
    uint32_t start, end;
  } r[] = {
      {0x08000000u, 0x08000000u + (kb && kb <= 1024 ? kb : 256) * 1024},
      {0x1FFF7A10u, 0x1FFF7A24u}, // unique ID, flash size
  };
  for (uint32_t i = 0; i < M_ARRAY_SIZE(r); i++) {
    if (addr < r[i].start || addr >= r[i].end || len > r[i].end - addr)
      continue;
    memcpy(out, (const void *)addr, len);
    return true;
  }
  return false;
}

void OTG_FS_IRQHandler(void) { tud_int_handler(0); }
#if F4_HS
void OTG_HS_IRQHandler(void) { tud_int_handler(1); }
#endif
