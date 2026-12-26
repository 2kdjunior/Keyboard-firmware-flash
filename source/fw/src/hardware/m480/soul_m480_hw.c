/*
 * Soul M480: what the universal key finder (src/soul_at32.c, built
 * unchanged, include/soul_at32_hw.h) needs from a Nuvoton M480: pins, single
 * EADC conversions, the wiring block pages and what happens after a commit.
 *
 * Pin numbers. src/soul_at32.c speaks in the AT32F405's pin ids (port * 16 +
 * pin) and knows the AT32's ADC inputs (channel 0..7 = PA0..PA7, 8..9 =
 * PB0..PB1, 10..15 = PC0..PC5) and the AT32 pins it must never touch. This
 * file turns each of those "finder pins" into one M480 pin with the fixed
 * table below, so that the finder's ADC inputs land on the M480's EADC0
 * inputs (channel n = PB.n) and every other finder pin on an ordinary M480
 * GPIO. Pins that are not in the table do not exist for the finder. Never in
 * the table: PF0 / PF1 (ICE_DAT / ICE_CLK, the debug pads), PF2 / PF3 (the
 * 12 MHz crystal), PF4 / PF5 (the 32 kHz crystal), PA12..PA15 (the
 * full-speed USB pins). The high-speed USB pins are not GPIOs at all.
 * app/nuvoton.mjs holds the same table to show the real pin names; its test
 * reads this file to check they agree.
 *
 * NOT tried on a chip: built and checked in the emulator only.
 *
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version. See <https://www.gnu.org/licenses/>.
 */
#include "common.h"

#if defined(SOUL_AT32_UNIVERSAL) && defined(SOUL_M480)

#include "hardware/hardware.h"

#include "NuMicro.h"
#include "commands.h"
#include "eeconfig.h"
#include "m480_fmc.h"
#include "soul.h"
#include "soul_at32.h"
#include "soul_at32_hw.h"
#include "soul_wiring.h"
#include "tusb.h"

// An M480 pin: port 'A'..'H', pin 0..15
#define M480_PIN(port, pin) ((uint8_t)(((port) - 'A') * 16 + (pin)))
#define M480_NONE 0xFF

// finder pin (AT32 numbering) -> M480 pin. M480_PIN_MAP begin
static const uint8_t m480_pin_pairs[][2] = {
    // The finder's 16 ADC inputs -> EADC0 channel n = PB.n
    {SA_PIN(0, 0), M480_PIN('B', 0)},   {SA_PIN(0, 1), M480_PIN('B', 1)},
    {SA_PIN(0, 2), M480_PIN('B', 2)},   {SA_PIN(0, 3), M480_PIN('B', 3)},
    {SA_PIN(0, 4), M480_PIN('B', 4)},   {SA_PIN(0, 5), M480_PIN('B', 5)},
    {SA_PIN(0, 6), M480_PIN('B', 6)},   {SA_PIN(0, 7), M480_PIN('B', 7)},
    {SA_PIN(1, 0), M480_PIN('B', 8)},   {SA_PIN(1, 1), M480_PIN('B', 9)},
    {SA_PIN(2, 0), M480_PIN('B', 10)},  {SA_PIN(2, 1), M480_PIN('B', 11)},
    {SA_PIN(2, 2), M480_PIN('B', 12)},  {SA_PIN(2, 3), M480_PIN('B', 13)},
    {SA_PIN(2, 4), M480_PIN('B', 14)},  {SA_PIN(2, 5), M480_PIN('B', 15)},
    // The other finder pins -> plain M480 GPIOs
    {SA_PIN(0, 8), M480_PIN('A', 0)},   {SA_PIN(0, 9), M480_PIN('A', 1)},
    {SA_PIN(0, 10), M480_PIN('A', 2)},  {SA_PIN(0, 11), M480_PIN('A', 3)},
    {SA_PIN(0, 12), M480_PIN('A', 4)},  {SA_PIN(0, 15), M480_PIN('A', 5)},
    {SA_PIN(1, 2), M480_PIN('A', 6)},   {SA_PIN(1, 3), M480_PIN('A', 7)},
    {SA_PIN(1, 4), M480_PIN('A', 8)},   {SA_PIN(1, 5), M480_PIN('A', 9)},
    {SA_PIN(1, 6), M480_PIN('A', 10)},  {SA_PIN(1, 7), M480_PIN('A', 11)},
    {SA_PIN(1, 8), M480_PIN('C', 0)},   {SA_PIN(1, 9), M480_PIN('C', 1)},
    {SA_PIN(1, 10), M480_PIN('C', 2)},  {SA_PIN(1, 11), M480_PIN('C', 3)},
    {SA_PIN(1, 12), M480_PIN('C', 4)},  {SA_PIN(1, 13), M480_PIN('C', 5)},
    {SA_PIN(2, 6), M480_PIN('C', 6)},   {SA_PIN(2, 7), M480_PIN('C', 7)},
    {SA_PIN(2, 8), M480_PIN('C', 8)},   {SA_PIN(2, 9), M480_PIN('C', 9)},
    {SA_PIN(2, 10), M480_PIN('C', 10)}, {SA_PIN(2, 11), M480_PIN('C', 11)},
    {SA_PIN(2, 12), M480_PIN('C', 12)}, {SA_PIN(2, 13), M480_PIN('C', 13)},
    {SA_PIN(2, 14), M480_PIN('C', 14)}, {SA_PIN(2, 15), M480_PIN('D', 0)},
    {SA_PIN(3, 2), M480_PIN('D', 1)},   {SA_PIN(5, 4), M480_PIN('D', 2)},
    {SA_PIN(5, 5), M480_PIN('D', 3)},   {SA_PIN(5, 6), M480_PIN('D', 15)},
    {SA_PIN(5, 7), M480_PIN('E', 0)},
};
// M480_PIN_MAP end

static uint8_t m480_map[96];
static bool m480_map_ready;

// The M480 pin behind a finder pin, M480_NONE if there is none
static uint8_t m480_pin(uint8_t pin) {
  if (!m480_map_ready) {
    memset(m480_map, M480_NONE, sizeof(m480_map));
    for (uint32_t i = 0; i < M_ARRAY_SIZE(m480_pin_pairs); i++)
      m480_map[m480_pin_pairs[i][0]] = m480_pin_pairs[i][1];
    m480_map_ready = true;
  }
  return pin < sizeof(m480_map) ? m480_map[pin] : M480_NONE;
}

#if SA_HW_TIMED
// Pin mode and level changes so far (soul_at32_hw.h)
static uint32_t sa_pin_epoch;
uint32_t sa_hw_pin_epoch(void) { return sa_pin_epoch; }
uint32_t sa_hw_cycles(void) { return DWT->CYCCNT; }
#define PIN_TOUCHED() (sa_pin_epoch++)
#else
#define PIN_TOUCHED() ((void)0)
#endif

static GPIO_T *m480_port(uint8_t p) {
  return (GPIO_T *)(GPIOA_BASE + 0x40u * (p / 16));
}

static volatile uint32_t *m480_pdio(uint8_t p) {
  return (volatile uint32_t *)(GPIO_PIN_DATA_BASE + 0x40u * (p / 16) + 4u * (p % 16));
}

// Multi-function select of an M480 pin: 0 = GPIO, 1 = EADC0 on port B
static void m480_mfp(uint8_t p, uint32_t fn) {
  volatile uint32_t *const mfp =
      &SYS->GPA_MFPL + (p / 16) * 2 + ((p % 16) >= 8 ? 1 : 0);
  const uint32_t shift = ((p % 16) & 7) * 4;
  *mfp = (*mfp & ~(0xFu << shift)) | (fn << shift);
}

void sa_hw_pin_mode(uint8_t pin, uint8_t mode) {
  const uint8_t p = m480_pin(pin);
  if (p == M480_NONE)
    return;
  PIN_TOUCHED();
  GPIO_T *const g = m480_port(p);
  const uint32_t n = p % 16;
  // Level first, so an output never starts at the wrong level
  if (mode == SA_MODE_HIGH)
    *m480_pdio(p) = 1;
  else if (mode == SA_MODE_LOW)
    *m480_pdio(p) = 0;
  uint32_t io, pull;
  switch (mode) {
  case SA_MODE_PULL_UP:
    io = 0, pull = 1;
    break;
  case SA_MODE_PULL_DOWN:
    io = 0, pull = 2;
    break;
  case SA_MODE_ANALOG:
    io = 0, pull = 0;
    break;
  case SA_MODE_LOW:
  case SA_MODE_HIGH:
    io = 1, pull = 0; // push-pull output
    break;
  default:
    io = 0, pull = 0;
    break;
  }
  const bool analog = mode == SA_MODE_ANALOG && p / 16 == 1;
  m480_mfp(p, analog ? 1u : 0u);
  if (analog)
    g->DINOFF |= 1u << (16 + n);
  else
    g->DINOFF &= ~(1u << (16 + n));
  g->PUSEL = (g->PUSEL & ~(3u << (n * 2))) | (pull << (n * 2));
  g->MODE = (g->MODE & ~(3u << (n * 2))) | (io << (n * 2));
}

void sa_hw_pin_write(uint8_t pin, bool level) {
  const uint8_t p = m480_pin(pin);
  if (p == M480_NONE)
    return;
  PIN_TOUCHED();
  *m480_pdio(p) = level;
}

bool sa_hw_pin_read(uint8_t pin) {
  const uint8_t p = m480_pin(pin);
  return p != M480_NONE && (*m480_pdio(p) & 1u);
}

bool sa_hw_drive_test(uint8_t pin, bool level) {
  // Interrupts off so the drive lasts about a microsecond, never longer
  const uint32_t primask = __get_PRIMASK();
  __disable_irq();
  sa_hw_pin_mode(pin, level ? SA_MODE_HIGH : SA_MODE_LOW);
  const uint32_t start = DWT->CYCCNT;
  while (DWT->CYCCNT - start < F_CPU / 1000000)
    ;
  const bool got = sa_hw_pin_read(pin);
  sa_hw_pin_mode(pin, SA_MODE_FLOAT);
  __set_PRIMASK(primask);
  return got == level;
}

// Same contract as the AT32 version (src/hardware/at32f405xx/soul_at32_hw.c)
uint8_t sa_hw_drive_sample(const uint8_t *pins, uint8_t npins, uint8_t levels,
                           uint32_t settle_us, const uint8_t *ch, uint8_t nch,
                           uint8_t samples, uint16_t *avg) {
  if (npins == 0 || npins > 4 || settle_us > 100 || samples == 0)
    return 0;
  const uint8_t all = (uint8_t)((1u << npins) - 1);
  const uint32_t primask = __get_PRIMASK();
  __disable_irq();
  for (uint8_t i = 0; i < npins; i++)
    sa_hw_pin_mode(pins[i], (levels >> i) & 1 ? SA_MODE_HIGH : SA_MODE_LOW);
  uint32_t start = DWT->CYCCNT;
  while (DWT->CYCCNT - start < F_CPU / 1000000)
    ;
  uint8_t ok = 0;
  for (uint8_t i = 0; i < npins; i++)
    if (sa_hw_pin_read(pins[i]) == (bool)((levels >> i) & 1))
      ok |= (uint8_t)(1u << i);
  if (ok == all) {
    start = DWT->CYCCNT;
    while (DWT->CYCCNT - start < settle_us * (F_CPU / 1000000))
      ;
    for (uint8_t c = 0; c < nch; c++) {
      uint32_t sum = 0;
      for (uint8_t s = 0; s < samples; s++)
        sum += sa_hw_adc(ch[c]);
      avg[c] = (uint16_t)(sum / samples);
    }
    for (uint8_t i = 0; i < npins; i++)
      if (sa_hw_pin_read(pins[i]) != (bool)((levels >> i) & 1))
        ok &= (uint8_t)~(1u << i);
  }
  for (uint8_t i = 0; i < npins; i++)
    sa_hw_pin_mode(pins[i], SA_MODE_FLOAT);
  __set_PRIMASK(primask);
  return ok;
}

void sa_hw_delay_us(uint32_t us) {
  const uint32_t start = DWT->CYCCNT;
  const uint32_t cycles = us * (F_CPU / 1000000);
  while (DWT->CYCCNT - start < cycles)
    ;
}

// EADC0, sample module 0, software trigger, one conversion at a time.
// EADC clock = PCLK1 (96 MHz) / 8 = 12 MHz; 12-bit, single-ended, unsigned.
static bool m480_adc_ready;

static void m480_adc_init(void) {
  const bool was = m480_reg_unlock();
  CLK->CLKDIV0 = (CLK->CLKDIV0 & ~CLK_CLKDIV0_EADCDIV_Msk) | (7u << CLK_CLKDIV0_EADCDIV_Pos);
  CLK->APBCLK0 |= CLK_APBCLK0_EADCCKEN_Msk;
  m480_reg_relock(was);
  EADC->CTL = EADC_CTL_ADCEN_Msk;
  sa_hw_delay_us(20);
  m480_adc_ready = true;
}

uint16_t sa_hw_adc(uint8_t channel) {
  if (!m480_adc_ready)
    m480_adc_init();
  // A longer sampling time (EXTSMPT) for the sensors' source resistance
  EADC->SCTL[0] = ((uint32_t)(channel & 15u) << EADC_SCTL_CHSEL_Pos) |
                  (8u << EADC_SCTL_EXTSMPT_Pos);
  (void)EADC->DAT[0]; // reading clears VALID
  EADC->SWTRG = 1u;
  uint32_t guard = 100000, v;
  do
    v = EADC->DAT[0];
  while (!(v & EADC_DAT_VALID_Msk) && --guard);
  return (uint16_t)(v & 0xFFFu);
}

#if defined(SA_CHAIN)
//--------------------------------------------------------------------+
// The chain (soul_chain_port.h, src/soul_at32.c "The chain")
//
// SysTick starts EADC0's sample modules 0, 1, 2 .. together once the selects
// have settled: they convert one after the other, each into a register of its
// own, and the interrupt of the last one puts the next address out. The EADC
// runs at 24 MHz here (at most 72), 1.2 us a key; the chain's first readings
// are compared with the single ones at 12 MHz.
//--------------------------------------------------------------------+

// The outputs of a port are one register (written in the interrupt, or with
// it held; a single pin elsewhere goes through its own PDIO word)
#define SA_PORT_OP(h, o) (*(o)->reg = (*(o)->reg & ~(o)->clr) | (o)->set)
#define SA_PORT_MAPPED 1
#define SA_PORT_SYSTICK 1
#include "soul_chain_port.h"

static uint8_t mc_n;
static uint16_t mc_val[16];

static uint32_t sa_port_pin(uint8_t pin) {
  const uint8_t p = m480_pin(pin);
  return p == M480_NONE ? 0xFFFFu : p / 16u * 32u + p % 16u;
}
static volatile uint32_t *sa_port_reg(uint32_t port, bool weak) {
  GPIO_T *const g = (GPIO_T *)(GPIOA_BASE + 0x40u * port);
  return weak ? &g->PUSEL : &g->DOUT;
}

static uint32_t sa_port_now(void) { return DWT->CYCCNT; }

static void sa_port_irq_hold(void) {
  sa_tick_go(false);
  NVIC_DisableIRQ(EADC00_IRQn);
  __DSB();
  __ISB();
}
static void sa_port_irq_go(void) {
  NVIC_EnableIRQ(EADC00_IRQn);
  sa_tick_go(true);
}

static void sa_port_convert(void) { EADC->SWTRG = (1u << mc_n) - 1u; }

static bool sa_port_in(void) {
  if (sa_tick_due()) {
    sa_tick_armed = false;
    sa_port_convert();
  }
  if (!(EADC->STATUS2 & EADC_STATUS2_ADIF0_Msk))
    return false;
  EADC->STATUS2 = EADC_STATUS2_ADIF0_Msk;
  // Before the modules are used again
  for (uint32_t i = 0; i < mc_n; i++)
    mc_val[i] = (uint16_t)(EADC->DAT[i] & 0xFFFu);
  return true;
}

static void sa_port_take(uint16_t *to, uint32_t n, bool sent) {
  (void)sent;
  for (uint32_t i = 0; i < n; i++)
    to[i] = mc_val[i];
}

static void sa_port_send(const sa_visit_t *v, uint16_t *to, uint32_t settle,
                         uint32_t at) {
  (void)to;
  const uint32_t n = v->n;
  mc_n = (uint8_t)n;
  for (uint32_t i = 0; i < n; i++)
    EADC->SCTL[i] = (sa_visit_ch(v, i) << EADC_SCTL_CHSEL_Pos) |
                    (16u << EADC_SCTL_EXTSMPT_Pos);
  EADC->INTSRC[0] = 1u << (n - 1u); // the last module's end
  sa_tick_arm(settle, at);
}

static void m480_adc_clock(uint32_t div) {
  const bool was = m480_reg_unlock();
  CLK->CLKDIV0 = (CLK->CLKDIV0 & ~CLK_CLKDIV0_EADCDIV_Msk) |
                 ((div - 1u) << CLK_CLKDIV0_EADCDIV_Pos);
  m480_reg_relock(was);
}

static void sa_port_off(void) {
  sa_tick_off();
  EADC->INTSRC[0] = 0;
  EADC->CTL &= ~EADC_CTL_ADCIEN0_Msk;
  // (The next sa_hw_adc sets the clock and the module again)
  m480_adc_ready = false;
}

static bool sa_port_setup(sa_chain_t *h) {
  if (!sa_port_map(h))
    return false;
  if (!m480_adc_ready)
    m480_adc_init();
  EADC->CTL = 0;
  m480_adc_clock(4); // 96 / 4 = 24 MHz
  EADC->CTL = EADC_CTL_ADCEN_Msk | EADC_CTL_ADCIEN0_Msk;
  sa_hw_delay_us(20);
  EADC->STATUS2 = EADC_STATUS2_ADIF0_Msk;
  // Before USB, whose interrupt runs for longer
  NVIC_SetPriority(SysTick_IRQn, 0);
  NVIC_SetPriority(EADC00_IRQn, 0);
  NVIC_SetPriority(USBD20_IRQn, 8);
  return true;
}

void EADC00_IRQHandler(void) { sa_chain_isr(); }
#endif

// The wiring block page and the SOULWIRE page: 4 KB each (one M480 page
// each, so erasing one never takes the other), below the settings
extern const uint8_t _sa_page[];
extern const uint8_t _sw_page[];

const sa_block_t *sa_hw_page(void) { return (const sa_block_t *)_sa_page; }
const uint8_t *sa_hw_wire_page(void) { return _sw_page; }

static uint32_t sa_page_sector(const uint8_t *page) {
  return ((uint32_t)page - M480_APROM_BASE) / FLASH_SECTOR_SIZE;
}

static bool sa_write_page(const uint8_t *page, const void *data, uint32_t len) {
  static uint32_t words[SA_PAGE_SIZE / 4];
  if (len > SA_PAGE_SIZE)
    return false;
  memset(words, 0xFF, sizeof(words));
  memcpy(words, data, len);
  return flash_erase(sa_page_sector(page)) &&
         flash_write((uint32_t)page - M480_APROM_BASE, words, (len + 3) / 4);
}

bool sa_hw_page_erase(void) { return flash_erase(sa_page_sector(_sa_page)); }

bool sa_hw_page_write(const void *data, uint32_t len) {
  return sa_write_page(_sa_page, data, len);
}

bool sa_hw_wire_erase(void) { return flash_erase(sa_page_sector(_sw_page)); }

bool sa_hw_wire_write(const void *data, uint32_t len) {
  return sa_write_page(_sw_page, data, len);
}

// No finder pin is on the M480's 32 kHz crystal (PF4 / PF5 are not mapped)
bool sa_hw_lext(void) { return false; }

// As the AT32 version: keep USB (the finder's status command) going
void sa_hw_finder_poll(void) {
  static uint32_t last;
  const uint32_t now = DWT->CYCCNT;
  if (now - last < F_CPU / 1000)
    return;
  last = now;
  board_task();
  tud_task();
  command_task();
}

// As the AT32 version: defaults from the block just written
void sa_hw_after_commit(const sa_block_t *b) {
  eeconfig_reset();
  uint16_t travel = b->travel;
  if (travel < 120)
    travel = 120;
  if (travel > 3000)
    travel = 3000;
  const eeconfig_calibration_t cal = {
      .initial_rest_value = 4095,
      .initial_bottom_out_threshold = travel,
  };
  EECONFIG_WRITE(calibration, &cal);
#if defined(SOUL_SETTINGS_OFFSET)
  soul_reset();
#endif
}

// Installed through the chip's own ways in (debug pads or LDROM), not
// behind a maker's updater
uint8_t sa_hw_vendor(void) { return 0; }

void sa_hw_leave(uint8_t mode) {
  // 1 = going back to stock: the wiring block goes first
  if (mode == 1)
    sa_hw_page_erase();
  board_enter_bootloader();
}

#endif
