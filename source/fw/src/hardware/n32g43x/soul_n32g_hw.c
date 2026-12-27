/*
 * Soul N32G: what the universal key finder (src/soul_at32.c, built
 * unchanged, include/soul_at32_hw.h) needs from a Nations N32G43x: pins,
 * single ADC conversions, the wiring block pages and what happens after a
 * commit.
 *
 * Pin numbers. src/soul_at32.c speaks in the AT32F405's pin ids (port * 16 +
 * pin). The N32G43x has the same GPIO ports A..D at the same pins, and its
 * ADC reads the same pins as the AT32's: AT32 channel n (PA0..PA7, PB0..PB1,
 * PC0..PC5) is N32G43x channel n + 1 (Nations SDK n32g43x_adc.h,
 * ADC_CH_1_PA0 .. ADC_CH_16_PC5). So ports A..C and PD2 map to themselves.
 * The finder's PF4..PF7 (RongYuan's sensor power pins on the AT32) become
 * PB14 / PB15 (free here: the USB is on PA11 / PA12) and, only when no
 * crystal runs, PD0 / PD1. Never touched: PA11 / PA12 (USB), PA13 / PA14
 * (SWD), PC14 / PC15 (32 kHz crystal), and PD0 / PD1 while the main crystal
 * runs (soul_at32.c refuses the first three groups itself). app/mchose.mjs
 * holds the same table to show the real pin names.
 *
 * NOT tried on a chip: built and checked in the emulator only.
 *
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version. See <https://www.gnu.org/licenses/>.
 */
#include "common.h"

#if defined(SOUL_AT32_UNIVERSAL) && defined(SOUL_N32G)

#include "hardware/hardware.h"

#include "commands.h"
#include "eeconfig.h"
#include "n32g43x.h"
#include "soul.h"
#include "soul_at32.h"
#include "soul_at32_hw.h"
#include "soul_wiring.h"
#include "tusb.h"

#define N32G_NONE 0xFF

// The N32G43x pin behind a finder pin, N32G_NONE if there is none.
// N32G_PIN_MAP begin
static uint8_t n32g_pin(uint8_t pin) {
  const uint8_t port = pin / 16, n = pin % 16;
  // Never PA11 / PA12 (USB), PA13 / PA14 (SWD), PC14 / PC15 (32 kHz
  // crystal pins). AT32 PB14 / PB15 have no pin here: the N32G43x's PB14 /
  // PB15 stand in for AT32 PF4 / PF5 below
  if (port == 0)
    return (n >= 11 && n <= 14) ? N32G_NONE : pin;
  if (port <= 2)
    return n >= 14 ? N32G_NONE : pin; // PB0..PB13, PC0..PC13: the same pin
  if (port == 3 && n == 2)
    return pin; // PD2
  if (port == 5) {
    if (n == 4)
      return SA_PIN(1, 14); // PF4 -> PB14
    if (n == 5)
      return SA_PIN(1, 15); // PF5 -> PB15
    if ((n == 6 || n == 7) && !sa_hw_hext())
      return SA_PIN(3, n - 6); // PF6 / PF7 -> PD0 / PD1 (no crystal)
  }
  return N32G_NONE;
}
// N32G_PIN_MAP end

#if SA_HW_TIMED
// Pin mode and level changes so far (soul_at32_hw.h)
static uint32_t sa_pin_epoch;
uint32_t sa_hw_pin_epoch(void) { return sa_pin_epoch; }
uint32_t sa_hw_cycles(void) { return DWT->CYCCNT; }
#define PIN_TOUCHED() (sa_pin_epoch++)
#else
#define PIN_TOUCHED() ((void)0)
#endif

static GPIO_Module *n32g_port(uint8_t p) {
  return (GPIO_Module *)(GPIOA_BASE + 0x400u * (p / 16));
}

void sa_hw_pin_mode(uint8_t pin, uint8_t mode) {
  const uint8_t p = n32g_pin(pin);
  if (p == N32G_NONE)
    return;
  PIN_TOUCHED();
  GPIO_Module *const g = n32g_port(p);
  const uint32_t n = p % 16;
  // Level first, so an output never starts at the wrong level
  if (mode == SA_MODE_HIGH)
    g->PBSC = 1u << n;
  else if (mode == SA_MODE_LOW)
    g->PBC = 1u << n;
  uint32_t io, pull;
  switch (mode) {
  case SA_MODE_PULL_UP:
    io = 0, pull = 1;
    break;
  case SA_MODE_PULL_DOWN:
    io = 0, pull = 2;
    break;
  case SA_MODE_ANALOG:
    io = 3, pull = 0;
    break;
  case SA_MODE_LOW:
  case SA_MODE_HIGH:
    io = 1, pull = 0; // push-pull output
    break;
  default:
    io = 0, pull = 0;
    break;
  }
  g->POTYPE &= ~(1u << n);
  g->PUPD = (g->PUPD & ~(3u << (n * 2))) | (pull << (n * 2));
  g->PMODE = (g->PMODE & ~(3u << (n * 2))) | (io << (n * 2));
}

void sa_hw_pin_write(uint8_t pin, bool level) {
  const uint8_t p = n32g_pin(pin);
  if (p == N32G_NONE)
    return;
  PIN_TOUCHED();
  if (level)
    n32g_port(p)->PBSC = 1u << (p % 16);
  else
    n32g_port(p)->PBC = 1u << (p % 16);
}

bool sa_hw_pin_read(uint8_t pin) {
  const uint8_t p = n32g_pin(pin);
  return p != N32G_NONE && (n32g_port(p)->PID >> (p % 16) & 1u);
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

//--------------------------------------------------------------------+
// ADC: one software-started conversion at a time, the steps of Nations'
// SDK (n32g43x_adc.c ADC_Init / ADC_Enable / ADC_StartCalibration /
// ADC_ConfigRegularChannel, ADC_SingleRead example), by hand. ADC clock =
// HCLK (96 MHz) / 8 = 12 MHz; the ADC's 1 MHz timing clock from the crystal
// (8 MHz / 8) or the internal oscillator (16 MHz / 16).
//--------------------------------------------------------------------+

#define N32G_ADC_LDO (*(volatile uint32_t *)(ADC_BASE + 0x60u)) // SDK ADC_LDO_CTR
#define N32G_ADC_ON 0x1u
#define N32G_ADC_CAL 0x4u
#define N32G_ADC_SWSTART 0x00500000u // software trigger, external trigger on
#define N32G_ADC_TRIG_NONE 0x000E0000u
#define N32G_ADC_RDY 0x20u     // CTRL3
#define N32G_ADC_ENDCA 0x20u   // STS: any channel done
#define N32G_ADC_STR 0x10u     // STS: started
#define N32G_ADC_SAMPLE 3u     // 28.5 cycles (the sensors' source resistance)

static bool n32g_adc_ready;

static void n32g_adc_init(void) {
  RCC->AHBPCLKEN |= RCC_AHBPCLKEN_ADCEN;
  __DSB();
  uint32_t cfg2 = RCC->CFG2;
  cfg2 &= ~(0x1F0u | 0xFu | 0x20000u | 0x1F000u); // ADC PLL clock off, prescalers
  cfg2 |= 4u;                                       // HCLK / 8
  cfg2 |= sa_hw_hext() ? (0x20000u | 0x7000u) : 0xF000u; // HSE / 8 or HSI / 16
  RCC->CFG2 = cfg2;
  ADC->CTRL3 &= ~(1u << 4); // clock from AHB
  N32G_ADC_LDO |= 0x28u;
  ADC->CTRL1 &= 0xFFF0FEFFu;                                        // one channel
  ADC->CTRL2 = (ADC->CTRL2 & 0xFFF1F7FDu) | N32G_ADC_TRIG_NONE;     // right aligned, single
  ADC->RSEQ1 &= ~(0xFu << 20);                                      // one conversion
  ADC->CTRL2 |= N32G_ADC_ON;
  sa_hw_delay_us(20);
  for (uint32_t i = 0; !(ADC->CTRL3 & N32G_ADC_RDY) && i < 100000u; i++)
    ;
  ADC->CTRL2 |= N32G_ADC_CAL;
  for (uint32_t i = 0; (ADC->CTRL2 & N32G_ADC_CAL) && i < 100000u; i++)
    ;
  n32g_adc_ready = true;
}

uint16_t sa_hw_adc(uint8_t channel) {
  if (!n32g_adc_ready)
    n32g_adc_init();
  const uint32_t ch = (channel & 15u) + 1u; // AT32 channel n = N32G43x channel n + 1
  if (ch > 9)
    ADC->SAMPT1 = (ADC->SAMPT1 & ~(7u << (3 * (ch - 10)))) | (N32G_ADC_SAMPLE << (3 * (ch - 10)));
  else
    ADC->SAMPT2 = (ADC->SAMPT2 & ~(7u << (3 * ch))) | (N32G_ADC_SAMPLE << (3 * ch));
  ADC->RSEQ3 = (ADC->RSEQ3 & ~0x1Fu) | ch;
  ADC->STS = 0;
  ADC->CTRL2 |= N32G_ADC_SWSTART;
  for (uint32_t i = 0; !(ADC->STS & N32G_ADC_ENDCA) && i < 100000u; i++)
    ;
  ADC->STS = ~(uint32_t)(N32G_ADC_ENDCA | N32G_ADC_STR) & 0x7Fu;
  return (uint16_t)(ADC->DAT & 0xFFFu);
}

#if defined(SA_CHAIN)
//--------------------------------------------------------------------+
// The chain (soul_chain_dma.h, src/soul_at32.c "The chain"): the ADC's
// regular sequence, DMA channel 1
//--------------------------------------------------------------------+

#define SD_IRQ DMA_Channel1_IRQn
#define SA_PORT_MAPPED 1
#include "soul_chain_dma.h"

#define N32G_DMA_FLAGS 0xFu // channel 1's
// All-in interrupt, memory counts up, halfwords, highest priority
#define N32G_DMA_CFG                                                           \
  (DMA_CHCFG1_TXCIE | DMA_CHCFG1_MINC | DMA_CHCFG1_PSIZE_0 |                   \
   DMA_CHCFG1_MSIZE_0 | DMA_CHCFG1_PRIOLVL)
#define N32G_ADC_ENDMA 0x100u // CTRL2
#define N32G_ADC_SCAN 0x100u  // CTRL1

static uint32_t sa_port_pin(uint8_t pin) {
  const uint8_t p = n32g_pin(pin);
  return p == N32G_NONE ? 0xFFFFu : p / 16u * 32u + p % 16u;
}
static volatile uint32_t *sa_port_reg(uint32_t port, bool weak) {
  GPIO_Module *const g = n32g_port((uint8_t)(port * 16u));
  return weak ? &g->PUPD : &g->PBSC;
}

static void sd_load(const sa_visit_t *v, uint16_t *to) {
  DMA_CH1->CHCFG = N32G_DMA_CFG;
  DMA->INTCLR = N32G_DMA_FLAGS;
  // (AT32 channel n = N32G43x channel n + 1, in every place)
  ADC->RSEQ3 = v->osq3 + 0x02108421u;
  ADC->RSEQ2 = v->osq2 + 0x02108421u;
  ADC->RSEQ1 = v->osq1 + 0x00008421u;
  DMA_CH1->TXNUM = v->n;
  DMA_CH1->MADDR = (uint32_t)to;
  DMA_CH1->CHCFG = N32G_DMA_CFG | DMA_CHCFG1_CHEN;
}

static void sd_go(void) {
  ADC->STS = 0;
  ADC->CTRL2 |= N32G_ADC_SWSTART;
}

static bool sd_in(void) {
  if (!(DMA->INTSTS & 2u))
    return false;
  DMA->INTCLR = N32G_DMA_FLAGS;
  return true;
}

static void sa_port_off(void) {
  sa_tick_off();
  DMA_CH1->CHCFG = 0;
  // (Off, so that a conversion under way ends; the next sa_hw_adc sets it up)
  ADC->CTRL2 = 0;
  ADC->CTRL1 &= ~N32G_ADC_SCAN;
  n32g_adc_ready = false;
}

static bool sa_port_setup(sa_chain_t *h) {
  if (!sa_port_map(h))
    return false;
  // Outputs: one set / clear word (PBSC), pulls stay read, change, write
  for (uint32_t i = sa_chain_ops(h); i-- > 0;) {
    sa_op_t *const o = &h->op[i];
    if (((uint32_t)o->reg & 0x3FFu) == offsetof(GPIO_Module, PBSC)) {
      o->set |= o->clr << 16;
      o->clr = 0;
    }
  }
  (void)sa_hw_adc(0);
  // 13.5 cycles at 12 MHz, 1.1 us (the plain scan takes 28.5), those for keys
  // behind row power switches
  const uint32_t spt = h->spt >= SA_SPT_71_5 ? 3u : 2u;
  ADC->SAMPT1 = (ADC->SAMPT1 & ~0x00FFFFFFu) | spt * 0x00249249u;
  ADC->SAMPT2 = spt * 0x09249249u;
  ADC->CTRL1 |= N32G_ADC_SCAN;
  ADC->CTRL2 |= N32G_ADC_ENDMA;
  RCC->AHBPCLKEN |= RCC_AHBPCLKEN_DMAEN;
  (void)RCC->AHBPCLKEN;
  DMA_CH1->CHCFG = 0;
  DMA_CH1->PADDR = (uint32_t)&ADC->DAT;
  DMA_CH1->CHSEL = 0; // the ADC
  // Before USB, whose interrupt runs for longer
  NVIC_SetPriority(SysTick_IRQn, 0);
  NVIC_SetPriority(SD_IRQ, 0);
  NVIC_SetPriority(USB_HP_IRQn, 8);
  NVIC_SetPriority(USB_LP_IRQn, 8);
  NVIC_SetPriority(USBWakeUp_IRQn, 8);
  return true;
}

void DMA_Channel1_IRQHandler(void) { sa_chain_isr(); }
#endif

//--------------------------------------------------------------------+
// The wiring block page and the SOULWIRE page: 2 KB each (one page each),
// below the settings (linker/n32g43x-mchose.ld)
//--------------------------------------------------------------------+

extern const uint8_t _sa_page[];
extern const uint8_t _sw_page[];

const sa_block_t *sa_hw_page(void) { return (const sa_block_t *)_sa_page; }
const uint8_t *sa_hw_wire_page(void) { return _sw_page; }

static uint32_t sa_page_sector(const uint8_t *page) {
  return ((uint32_t)page - N32G_FLASH_BASE) / FLASH_SECTOR_SIZE;
}

// Word by word from the caller's buffer (no 2 KB copy: 32 KB of RAM), the
// last word padded with 0xFF
static bool sa_write_page(const uint8_t *page, const void *data, uint32_t len) {
  if (len > SA_PAGE_SIZE || !flash_erase(sa_page_sector(page)))
    return false;
  const uint8_t *src = data;
  const uint32_t whole = len / 4;
  if (whole && !flash_write((uint32_t)page - N32G_FLASH_BASE, src, whole))
    return false;
  if (len % 4) {
    uint8_t last[4] = {0xFF, 0xFF, 0xFF, 0xFF};
    memcpy(last, src + whole * 4, len % 4);
    return flash_write((uint32_t)page - N32G_FLASH_BASE + whole * 4, last, 1);
  }
  return true;
}

bool sa_hw_page_erase(void) { return flash_erase(sa_page_sector(_sa_page)); }

// A wiring block with more keys than this build has room for (NUM_KEYS: 32
// KB of RAM) is refused, so no key is silently dead
bool sa_hw_page_write(const void *data, uint32_t len) {
  if (len >= sizeof(sa_block_t) && ((const sa_block_t *)data)->num_keys > NUM_KEYS)
    return false;
  return sa_write_page(_sa_page, data, len);
}

bool sa_hw_wire_erase(void) { return flash_erase(sa_page_sector(_sw_page)); }

bool sa_hw_wire_write(const void *data, uint32_t len) {
  return sa_write_page(_sw_page, data, len);
}

// PC14 / PC15 are never finder pins here (soul_at32.c), crystal or not
bool sa_hw_lext(void) { return false; }

// As the AT32 version: keep USB (the finder's status command) and the
// watchdog going
void sa_hw_finder_poll(void) {
  static uint32_t last;
  IWDG->KEY = 0xAAAA;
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

// Behind the maker's bootloader (installed through its update mode)
uint8_t sa_hw_vendor(void) { return 0; }

void n32g_leave_to_stock(void);

void sa_hw_leave(uint8_t mode) {
  // 1 = going back to stock: the whole program and all of Soul's pages are
  // erased (from RAM, the vector table first), so the maker's firmware finds
  // its settings pages blank. 2 (the chip's ROM recovery mode) has no
  // software way in on this chip: the maker's update mode instead.
  if (mode == 1)
    n32g_leave_to_stock();
  board_enter_bootloader();
}

#endif
