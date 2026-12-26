/*
 * GD32F303 board layer of the movable Soul: nothing about the board is known
 * beforehand (docs/ANY-CHIP.md).
 *
 * The clock. USB needs 48 MHz within 0.25 %. A crystal does that, but which
 * one is it? The maker's bootloader ran USB before us, so its clock settings
 * say it (48 MHz * divider / multiplier); the PC side can also fill it in
 * (soul_any_cfg.hse_hz). Without that answer the chip's own 48 MHz oscillator
 * runs the PLL and USB, trimmed to the PC's 1 ms frames (0.12 % a step) from
 * the first frames on. A PC that stays silent for 2 s: the next start takes
 * another source.
 *
 * The D+ pull-up. This chip has none inside: the board pulls D+ up, always or
 * through some pin. At every start each pin is driven for a few microseconds
 * (as the key finder does) to see which one lifts D+; far too short for a PC
 * to notice. The PC side can fill the pin in as well (soul_any_cfg.reserved,
 * 0x100 + pin, + 0x200 when low switches it on).
 *
 * NOT tried on a chip: built and checked in the emulator only.
 *
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version. See <https://www.gnu.org/licenses/>.
 */
#include "hardware/hardware.h"

#include "any_chip.h"
#include "eeconfig.h"
#include "gd32f30x_ctc.h"
#include "soul_at32.h"
#include "soul_any.h"
#include "soul_at32_hw.h"
#include "tusb.h"

uint32_t SystemCoreClock = F_CPU;

static uint32_t gd_left_cfg0, gd_left_cfg1, gd_left_addctl; // the bootloader's
static uint32_t gd_hxtal;                                   // the crystal, 0: none used
static bool gd_irc48m;                                      // clocks come from IRC48M
static uint8_t gd_pull = 0xFF, gd_pull_low;

uint8_t sa_hw_usb_port(void) { return SA_USB_FS; }
bool sa_hw_hext(void) { return gd_hxtal != 0; }
uint8_t sa_hw_vendor(void) { return SOUL_VENDOR_ANY; }

//--------------------------------------------------------------------+
// Reset state, watchdog, backup registers (src/soul_any_start.c)
//--------------------------------------------------------------------+

void any_hw_feed(void) { FWDGT_CTL = FWDGT_KEY_RELOAD; }

void any_hw_quiesce(void) {
  if (!gd_left_cfg0) {
    gd_left_cfg0 = RCU_CFG0;
    gd_left_cfg1 = RCU_CFG1;
    gd_left_addctl = RCU_ADDCTL;
  }
  SysTick->CTRL = 0;
  RCU_CTL |= RCU_CTL_IRC8MEN;
  while (!(RCU_CTL & RCU_CTL_IRC8MSTB))
    ;
  RCU_CFG0 &= ~RCU_CFG0_SCS;
  while (RCU_CFG0 & RCU_CFG0_SCSS)
    ;
  RCU_CTL &= ~(RCU_CTL_PLLEN | RCU_CTL_HXTALEN | RCU_CTL_CKMEN);
  while (RCU_CTL & RCU_CTL_PLLSTB)
    ;
  RCU_CFG0 = 0;
  RCU_CFG1 = 0;
  RCU_ADDCTL &= ~(RCU_ADDCTL_CK48MSEL | RCU_ADDCTL_IRC48MEN);
  RCU_INT = 0x009F0000u;
  RCU_APB1RST = 0xFFFFFFFFu;
  RCU_APB1RST = 0;
  RCU_APB2RST = 0xFFFFFFFFu;
  RCU_APB2RST = 0;
  FMC_WS = 0x30; // as after a reset
}

void any_hw_reset_cause(bool *power_on, bool *wdt) {
  const uint32_t f = RCU_RSTSCK;
  RCU_RSTSCK |= RCU_RSTSCK_RSTFC;
  *power_on = (f & RCU_RSTSCK_PORRSTF) != 0;
  *wdt = (f & (RCU_RSTSCK_FWDGTRSTF | RCU_RSTSCK_WWDGTRSTF)) != 0;
}

void any_hw_wdt_start(void) {
  FWDGT_CTL = 0xCCCC;
  FWDGT_CTL = 0x5555;
  FWDGT_PSC = 4; // / 64: 6.5 s at 40 kHz
  FWDGT_RLD = 4095;
  for (uint32_t i = 0; FWDGT_STAT && i < 200000; i++)
    ;
  FWDGT_CTL = FWDGT_KEY_RELOAD;
}

void any_hw_backup_open(void) {
  RCU_APB1EN |= RCU_APB1EN_PMUEN | RCU_APB1EN_BKPIEN;
  (void)RCU_APB1EN;
  PMU_CTL |= PMU_CTL_BKPWEN;
}

// Registers 32..41, two for a word (makers use the first ones)
unsigned long any_hw_keep_get(unsigned long i) {
  return BKP_DATA10_41(32 + i * 2) | (uint32_t)BKP_DATA10_41(33 + i * 2) << 16;
}
void any_hw_keep_set(unsigned long i, unsigned long v) {
  BKP_DATA10_41(32 + i * 2) = (uint16_t)v;
  BKP_DATA10_41(33 + i * 2) = (uint16_t)(v >> 16);
}

//--------------------------------------------------------------------+
// Clocks
//--------------------------------------------------------------------+

// Multiplier for 120 MHz from f (after the optional / 2), 0: does not work out
static uint32_t gd_mul(uint32_t hz, uint32_t *half) {
  for (*half = 0; *half < 2; ++*half) {
    const uint32_t in = hz >> *half;
    if (in >= 1000000u && F_CPU % in == 0 && F_CPU / in >= 2 && F_CPU / in <= 63)
      return F_CPU / in;
  }
  return 0;
}

static uint32_t gd_mul_bits(uint32_t mul) {
  const uint32_t c = mul - (mul <= 16 ? 2u : 1u);
  return (c & 15u) << 18 | (c & 16u ? RCU_CFG0_PLLMF_4 : 0) | (c & 32u ? RCU_CFG0_PLLMF_5 : 0);
}

// The crystal behind the clocks the maker's bootloader ran USB from
static uint32_t gd_from_left(void) {
  static const uint8_t usual[] = {8, 12, 16, 24, 6, 4, 20, 10};
  static const uint8_t div10[] = {15, 10, 25, 20, 30, 35, 40, 40};
  const uint32_t c = gd_left_cfg0;
  if ((c & RCU_CFG0_SCSS) != (2u << 2) || !(c & RCU_CFG0_PLLSEL) ||
      (gd_left_cfg1 & RCU_CFG1_PLLPRESEL) || (gd_left_addctl & RCU_ADDCTL_CK48MSEL))
    return 0;
  uint32_t mul = (c >> 18 & 15u) | (c & RCU_CFG0_PLLMF_4 ? 16u : 0) | (c & RCU_CFG0_PLLMF_5 ? 32u : 0);
  mul += mul <= 14 ? 2 : 1;
  const uint32_t div = div10[(c >> 22 & 3u) | (c & RCU_CFG0_USBDPSC_2 ? 4u : 0)];
  const uint32_t hz = 4800000u * div / mul * (c & RCU_CFG0_PREDV0 ? 2u : 1u);
  for (uint32_t i = 0; i < M_ARRAY_SIZE(usual); i++) {
    const uint32_t f = usual[i] * 1000000u, d = hz > f ? hz - f : f - hz;
    if (d < f / 300u)
      return f;
  }
  return 0;
}

static bool gd_on(volatile uint32_t *r, uint32_t en, uint32_t ready) {
  *r |= en;
  for (uint32_t i = 0; i < 200000; i++) { // over 100 ms at 8 MHz
    if (*r & ready)
      return true;
    if ((i & 0xFFFu) == 0)
      any_hw_feed();
  }
  *r &= ~en;
  return false;
}

static bool gd_pll(uint32_t cfg0) {
  RCU_CFG0 = cfg0 | (4u << 8) /* APB1 / 2 */ | (2u << 22) /* USB: / 2.5 */;
  return gd_on(&RCU_CTL, RCU_CTL_PLLEN, RCU_CTL_PLLSTB);
}

static void gd_clocks(void) {
  RCU_APB1EN |= RCU_APB1EN_PMUEN;
  (void)RCU_APB1EN;
  PMU_CTL |= PMU_CTL_LDOVS;
  const uint32_t told = SOUL_ANY_CFG->hse_hz, known = told ? told : gd_from_left();
  bool ok = false;
  uint32_t half, mul;
  // In turn, a step further after every start no PC answered
  for (uint32_t i = 0, first = any_tries() % 4u; i < 4 && !ok; i++) {
    const uint32_t way = (first + i) % 4u;
    const uint32_t hz = way == 0 ? known : way == 2 ? 8000000u : 0;
    if (way == 1) {
      if (!gd_on(&RCU_ADDCTL, RCU_ADDCTL_IRC48MEN, RCU_ADDCTL_IRC48MSTB))
        continue;
      RCU_CFG1 = RCU_CFG1_PLLPRESEL;
      mul = gd_mul(48000000u, &half);
      ok = gd_pll(RCU_CFG0_PLLSEL | (half ? RCU_CFG0_PREDV0 : 0) | gd_mul_bits(mul));
      gd_irc48m = ok;
    } else if (hz) {
      mul = gd_mul(hz, &half);
      if (!mul || !gd_on(&RCU_CTL, RCU_CTL_HXTALEN, RCU_CTL_HXTALSTB))
        continue;
      RCU_CFG1 = 0;
      ok = gd_pll(RCU_CFG0_PLLSEL | (half ? RCU_CFG0_PREDV0 : 0) | gd_mul_bits(mul));
      gd_hxtal = ok ? hz : 0;
    } else if (way == 3) { // the 8 MHz oscillator: 1 % at room temperature
      RCU_CFG1 = 0;
      ok = gd_pll(gd_mul_bits(30));
    }
  }
  if (!ok)
    any_leave(SOUL_REQUEST_UPDATER, true);
  PMU_CTL |= PMU_CTL_HDEN; // high-drive mode, for 120 MHz
  for (uint32_t i = 0; !(PMU_CS & PMU_CS_HDRF) && i < 100000; i++)
    ;
  PMU_CTL |= PMU_CTL_HDS;
  for (uint32_t i = 0; !(PMU_CS & PMU_CS_HDSRF) && i < 100000; i++)
    ;
  RCU_CFG0 = (RCU_CFG0 & ~RCU_CFG0_SCS) | 2u;
  while ((RCU_CFG0 & RCU_CFG0_SCSS) != (2u << 2))
    ;
}

//--------------------------------------------------------------------+
// USB
//--------------------------------------------------------------------+

static uint32_t gd_g(uint32_t pin) { return GPIOA + 0x400u * (pin / 16); }

static void gd_pin(uint32_t pin, uint32_t bits) {
  volatile uint32_t *const c = pin % 16 < 8 ? &GPIO_CTL0(gd_g(pin)) : &GPIO_CTL1(gd_g(pin));
  *c = (*c & ~(15u << (pin % 8 * 4))) | (bits << (pin % 8 * 4));
}

static void gd_us(uint32_t us) {
  const uint32_t start = DWT->CYCCNT;
  while (DWT->CYCCNT - start < us * (F_CPU / 1000000u))
    ;
}

#define GD_DP 12u // PA12

static bool gd_dp(void) { return (GPIO_ISTAT(GPIOA) >> GD_DP) & 1u; }

static void gd_out(uint32_t pin, bool high) {
  GPIO_BOP(gd_g(pin)) = 1u << (pin % 16 + (high ? 0 : 16));
  gd_pin(pin, 2u); // push-pull, slow edges
}

// D+ follows this pin at this level, three times in a row?
static bool gd_lifts(uint32_t pin, bool level) {
  bool yes = true;
  for (uint32_t i = 0; i < 3 && yes; i++) {
    __disable_irq();
    gd_out(pin, level);
    gd_us(4);
    yes = gd_dp();
    gd_pin(pin, 4u);
    __enable_irq();
    gd_us(20); // back down through the PC's 15 kOhm or our 40 kOhm
    yes = yes && !gd_dp();
  }
  return yes;
}

static void gd_find_pull(void) {
  const uint32_t told = SOUL_ANY_CFG->reserved;
  if (told & 0x100u) {
    gd_pull = told & 0xFFu;
    gd_pull_low = (told >> 9) & 1u;
    return;
  }
  // D+ with a weak pull-down: high now means a pull-up that is always there
  GPIO_BC(GPIOA) = 1u << GD_DP;
  gd_pin(GD_DP, 8u);
  gd_us(50);
  if (!gd_dp()) {
    // PA15 first (Wooting), then every other one but USB, SWD, crystals
    for (uint32_t k = 0; k < 64 && gd_pull == 0xFF; k++) {
      const uint32_t pin = (k + 15u) % 64u;
      if ((pin >= 11 && pin <= 14) || pin == 46 || pin == 47 || pin == 48 || pin == 49)
        continue;
      for (uint32_t level = 1; level < 2 && gd_pull == 0xFF; level--)
        if (gd_lifts(pin, level)) {
          gd_pull = (uint8_t)pin;
          gd_pull_low = (uint8_t)!level;
        }
    }
  }
  gd_pin(GD_DP, 4u);
}

bool gd_usb_pull_pin(uint8_t pin) { return pin == gd_pull; }

void gd_usb_pull(bool on) {
  if (gd_pull != 0xFF)
    gd_out(gd_pull, on != (gd_pull_low != 0));
}

static void gd_usb_init(void) {
  gd_find_pull();
  gd_usb_pull(false);
  RCU_APB1EN |= RCU_APB1EN_USBDEN;
  (void)RCU_APB1EN;
}

#define GD_USB_WAIT_MS 2000

static void gd_usb_watch(void) {
  static uint32_t since;
  static uint8_t state; // 0 not started, 1 waiting, 2 done
  if (state == 0) {
    since = timer_read();
    state = 1;
  } else if (state == 1 && tud_connected()) {
    state = 2;
  } else if (state == 1 && timer_elapsed(since) > GD_USB_WAIT_MS) {
    // Free of charge as long as there may be no PC at all (a charger): the
    // rounds with one count (soul_usb_next)
    any_set_tries((any_tries() + 1u) & 0xFFu);
    any_usb_retry(soul_usb_next(any_usb_taken() | SOUL_USB_SECOND, 1, true));
  }
}

#define GD_FRAME (*(const volatile uint32_t *)0x40005C48u & 0x7FFu)

// When the PC's frame number changes (within about 1 ms), 0: it does not
static uint32_t gd_frame_edge(uint32_t *frame) {
  const uint32_t f = GD_FRAME, start = DWT->CYCCNT;
  uint32_t now = start;
  do {
    *frame = GD_FRAME;
    now = DWT->CYCCNT;
    if (*frame != f)
      return now | 1u;
  } while (now - start < F_CPU / 1000u * 6u / 5u);
  return 0;
}

static void gd_trim(void) {
  static uint32_t frame0, at0, last, waits = 8;
  static int32_t dir = 1, before;
  if (!gd_irc48m || !tud_connected() || tud_suspended())
    return;
  if (at0 && ((GD_FRAME - frame0) & 0x7FFu) < waits &&
      timer_elapsed(last) < waits + 4)
    return;
  uint32_t frame;
  const uint32_t at = gd_frame_edge(&frame), n = (frame - frame0) & 0x7FFu;
  if (at && at0 && n >= waits && n < waits + 32) {
    // How far off, in 1/100 % of the time
    const int32_t want = (int32_t)(F_CPU / 1000u * n), got = (int32_t)(at - at0);
    const int32_t off = (got - want) / (want / 10000);
    // The first step shows which way the trim goes
    if (before && (off > 0 ? off : -off) > (before > 0 ? before : -before) + 6)
      dir = -dir;
    int32_t steps = off / 12;
    if (steps) {
      if (steps > 8)
        steps = 8;
      if (steps < -8)
        steps = -8;
      int32_t t = (int32_t)(CTC_CTL0 >> 8 & 63u) - steps * dir;
      t = t < 0 ? 0 : t > 63 ? 63 : t;
      CTC_CTL0 = (uint32_t)t << 8;
      before = off;
    } else {
      waits = 64;
      before = 0;
    }
  }
  at0 = at;
  frame0 = frame;
  last = timer_read();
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
  RCU_APB2EN |= RCU_APB2EN_AFEN | RCU_APB2EN_PAEN | RCU_APB2EN_PBEN | RCU_APB2EN_PCEN |
                RCU_APB2EN_PDEN;
  (void)RCU_APB2EN;
  AFIO_PCF0 = (AFIO_PCF0 & ~(7u << 24)) | (2u << 24); // PA15, PB3, PB4 free; SWD stays
  CoreDebug->DEMCR |= CoreDebug_DEMCR_TRCENA_Msk;
  DWT->CTRL |= DWT_CTRL_CYCCNTENA_Msk;
  DWT->CYCCNT = 0;
  gd_clocks();
  if (gd_irc48m) {
    RCU_ADDAPB1EN |= RCU_ADDAPB1EN_CTCEN;
    (void)RCU_ADDAPB1EN;
  }
  NVIC_SetPriorityGrouping(3);
  gd_usb_init();
  __enable_irq();
}

void board_task(void) {
  any_rescue_task();
  gd_usb_watch();
  gd_trim();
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
    const uint8_t x = *(const volatile uint8_t *)(0x1FFFF7E8u + i);
    buf[i * 2] = M_HEX(x >> 4);
    buf[i * 2 + 1] = M_HEX(x & 0x0F);
  }
  return 24;
}

uint32_t board_cycle_count(void) { return DWT->CYCCNT; }

uint16_t sa_hw_flash_kb(void) { return *(const volatile uint16_t *)0x1FFFF7E0u; }

bool board_read_memory(uint32_t addr, uint32_t len, uint8_t *out) {
  const uint32_t kb = sa_hw_flash_kb();
  const struct {
    uint32_t start, end;
  } r[] = {
      {0x08000000u, 0x08000000u + (kb && kb <= 1024 ? kb : 256) * 1024},
      {0x1FFFF7E0u, 0x1FFFF7F4u}, // flash size, unique ID
  };
  for (uint32_t i = 0; i < M_ARRAY_SIZE(r); i++) {
    if (addr < r[i].start || addr >= r[i].end || len > r[i].end - addr)
      continue;
    memcpy(out, (const void *)addr, len);
    return true;
  }
  return false;
}

void USBD_HP_CAN0_TX_IRQHandler(void) { tud_int_handler(0); }
void USBD_LP_CAN0_RX0_IRQHandler(void) { tud_int_handler(0); }
void USBD_WKUP_IRQHandler(void) { tud_int_handler(0); }
