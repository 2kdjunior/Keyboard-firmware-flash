/*
 * Key scan for boards whose Hall sensors sit behind two external SPI ADCs
 * (12-bit, 16 channels, TI ADS795x type, "manual mode") and 8:1 analog
 * multiplexers: the NuPhy Air75 HE (keyboards/soul-at32-nuphy).
 *
 *  - ADC 0 on SPI1 (PA5 SCK, PA6 MISO, PA7 MOSI), ADC 1 on SPI3 (PB3 SCK,
 *    PB4 MISO, PB5 MOSI), one chip-select for both (PC4, active low).
 *  - Multiplexer select bits 0, 1, 2 on PA0, PA1, PA3. PA2 is held low and
 *    PA11 / PA12 high the whole time.
 *  - Command word 0x1800 | channel << 7: manual mode, program the channel,
 *    2.5 V range, normal power, the channel number in reply bits 15..12. A
 *    reply carries the conversion asked for two frames earlier.
 *  - SPI: master, 16-bit frames, mode 0, 13.5 MHz (SPI1 = APB2 216 MHz / 16,
 *    SPI3 = APB1 108 MHz / 8; the ADC allows 20 MHz).
 *
 * These facts, the pin set-up and the wiring table (keyboard folder,
 * SPI_ADC_KEYS) come from androettop/open-air75he (GPL-3.0-or-later),
 * firmware/src/sensors.rs and firmware/keymap.json. This file is Soul's own
 * C version of that scan.
 *
 * One frame = every multiplexer position with a key: switch the multiplexers,
 * wait SPI_ADC_SETTLE_US, then clock both ADCs together through the channels
 * that have a key at that position (plus 2 frames for the latency). The scan
 * is blocking and runs in analog_task (about 0.1 ms a frame); every call
 * finishes one frame, counted for the matrix (ANALOG_HAS_FRAME_COUNT).
 *
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version. See <https://www.gnu.org/licenses/>.
 */
#include "hardware/hardware.h"

#if defined(SOUL_SPI_ADC_SCAN)

#include "at32f402_405.h"

#define SPI_ADC_NUM_ADCS 2
#define SPI_ADC_NUM_CHANNELS 16
#define SPI_ADC_MAX_POSITIONS 8
#define SPI_ADC_LATENCY 2
#define SPI_ADC_NONE 0xFF

#if !defined(SPI_ADC_SETTLE_US)
#define SPI_ADC_SETTLE_US 3
#endif
#if !defined(SPI_ADC_NUM_POSITIONS)
#define SPI_ADC_NUM_POSITIONS SPI_ADC_MAX_POSITIONS
#endif
// Polls of the SPI status before a frame is given up (a frame takes ~1.2 us)
#define SPI_ADC_WAIT_TRIES 10000u

_Static_assert(SPI_ADC_NUM_POSITIONS <= SPI_ADC_MAX_POSITIONS,
               "8:1 multiplexers");

typedef struct {
  uint8_t adc, pos, ch;
} spi_adc_site_t;

static const spi_adc_site_t spi_adc_keys[] = SPI_ADC_KEYS;
_Static_assert(sizeof(spi_adc_keys) / sizeof(spi_adc_keys[0]) == NUM_KEYS,
               "SPI_ADC_KEYS needs one entry per key");

// Channels with a key, per ADC and position, in channel order. A position
// where one ADC has fewer channels repeats its last one.
static uint8_t spi_adc_list[SPI_ADC_NUM_ADCS][SPI_ADC_MAX_POSITIONS]
                           [SPI_ADC_NUM_CHANNELS];
static uint8_t spi_adc_len[SPI_ADC_NUM_ADCS][SPI_ADC_MAX_POSITIONS];
// Key at each site (SPI_ADC_NONE = none)
static uint8_t spi_adc_key_at[SPI_ADC_NUM_ADCS][SPI_ADC_MAX_POSITIONS]
                             [SPI_ADC_NUM_CHANNELS];

static uint16_t spi_adc_values[NUM_KEYS];
static uint32_t spi_adc_frames;
static uint32_t spi_adc_frame_cycles;
// Replies whose channel bits named no key of the position (wiring or SPI
// trouble), and frames the SPI never finished
uint32_t spi_adc_bad_replies;
uint32_t spi_adc_timeouts;

//--------------------------------------------------------------------+
// Pins and SPI
//--------------------------------------------------------------------+

static void spi_adc_pin(gpio_type *port, uint16_t pins, gpio_mode_type mode,
                        gpio_pull_type pull) {
  gpio_init_type g;
  gpio_default_para_init(&g);
  g.gpio_pins = pins;
  g.gpio_mode = mode;
  g.gpio_out_type = GPIO_OUTPUT_PUSH_PULL;
  g.gpio_pull = pull;
  g.gpio_drive_strength = GPIO_DRIVE_STRENGTH_STRONGER;
  gpio_init(port, &g);
}

static void spi_adc_pins_init(void) {
  crm_periph_clock_enable(CRM_GPIOA_PERIPH_CLOCK, TRUE);
  crm_periph_clock_enable(CRM_GPIOB_PERIPH_CLOCK, TRUE);
  crm_periph_clock_enable(CRM_GPIOC_PERIPH_CLOCK, TRUE);
  crm_periph_clock_enable(CRM_SPI1_PERIPH_CLOCK, TRUE);
  crm_periph_clock_enable(CRM_SPI3_PERIPH_CLOCK, TRUE);

  // Levels first, so the outputs come up at them: PA0..PA3 low (select 0,
  // PA2 held low), PA11 / PA12 high, chip-select high (idle)
  GPIOA->clr = GPIO_PINS_0 | GPIO_PINS_1 | GPIO_PINS_2 | GPIO_PINS_3;
  GPIOA->scr = GPIO_PINS_11 | GPIO_PINS_12;
  GPIOC->scr = GPIO_PINS_4;
  spi_adc_pin(GPIOA,
              GPIO_PINS_0 | GPIO_PINS_1 | GPIO_PINS_2 | GPIO_PINS_3 |
                  GPIO_PINS_11 | GPIO_PINS_12,
              GPIO_MODE_OUTPUT, GPIO_PULL_NONE);
  spi_adc_pin(GPIOC, GPIO_PINS_4, GPIO_MODE_OUTPUT, GPIO_PULL_NONE);

  // SPI1 on PA5..PA7 (mux 5), SPI3 on PB3..PB5 (mux 6), with pull-ups
  spi_adc_pin(GPIOA, GPIO_PINS_5 | GPIO_PINS_6 | GPIO_PINS_7, GPIO_MODE_MUX,
              GPIO_PULL_UP);
  gpio_pin_mux_config(GPIOA, GPIO_PINS_SOURCE5, GPIO_MUX_5);
  gpio_pin_mux_config(GPIOA, GPIO_PINS_SOURCE6, GPIO_MUX_5);
  gpio_pin_mux_config(GPIOA, GPIO_PINS_SOURCE7, GPIO_MUX_5);
  spi_adc_pin(GPIOB, GPIO_PINS_3 | GPIO_PINS_4 | GPIO_PINS_5, GPIO_MODE_MUX,
              GPIO_PULL_UP);
  gpio_pin_mux_config(GPIOB, GPIO_PINS_SOURCE3, GPIO_MUX_6);
  gpio_pin_mux_config(GPIOB, GPIO_PINS_SOURCE4, GPIO_MUX_6);
  gpio_pin_mux_config(GPIOB, GPIO_PINS_SOURCE5, GPIO_MUX_6);

  // Master, mode 0, MSB first, software chip-select (held high inside),
  // 16-bit frames; divider /16 on SPI1 (APB2) and /8 on SPI3 (APB1)
  const uint32_t ctrl1 = (1u << 2) | (1u << 8) | (1u << 9) | (1u << 11);
  SPI1->ctrl1 = ctrl1 | (3u << 3);
  SPI1->ctrl2 = 0;
  SPI1->ctrl1 = ctrl1 | (3u << 3) | (1u << 6);
  SPI3->ctrl1 = ctrl1 | (2u << 3);
  SPI3->ctrl2 = 0;
  SPI3->ctrl1 = ctrl1 | (2u << 3) | (1u << 6);
  // Drop anything left in the receive buffers
  (void)SPI1->dt;
  (void)SPI3->dt;
}

static void spi_adc_delay_us(uint32_t us) {
  const uint32_t start = board_cycle_count();
  const uint32_t cycles = (F_CPU / 1000000u) * us;
  while (board_cycle_count() - start < cycles)
    ;
}

static inline void spi_adc_select(uint32_t pos) {
  // PA0 = bit 0, PA1 = bit 1, PA3 = bit 2; set and clear in one write
  const uint32_t set = (pos & 1u) | (pos & 2u) | ((pos & 4u) << 1);
  const uint32_t clear = ~set & 0x0Bu;
  GPIOA->scr = set | (clear << 16);
}

static inline uint16_t spi_adc_command(uint8_t ch) {
  return (uint16_t)(0x1800u | ((uint32_t)(ch & 0x0Fu) << 7));
}

// One 16-bit frame to both ADCs at once
static inline void spi_adc_frame(uint16_t cmd0, uint16_t cmd1, uint16_t *rx0,
                                 uint16_t *rx1) {
  GPIOC->clr = GPIO_PINS_4;
  SPI1->dt = cmd0;
  SPI3->dt = cmd1;
  uint32_t n = 0;
  while (!(SPI1->sts & SPI_I2S_RDBF_FLAG && SPI3->sts & SPI_I2S_RDBF_FLAG) &&
         ++n < SPI_ADC_WAIT_TRIES)
    ;
  if (n >= SPI_ADC_WAIT_TRIES)
    spi_adc_timeouts++;
  *rx0 = (uint16_t)SPI1->dt;
  *rx1 = (uint16_t)SPI3->dt;
  GPIOC->scr = GPIO_PINS_4;
}

static inline void spi_adc_take(uint32_t adc, uint32_t pos, uint16_t reply) {
  const uint8_t key = spi_adc_key_at[adc][pos][reply >> 12];
  if (key == SPI_ADC_NONE) {
    spi_adc_bad_replies++;
    return;
  }
  spi_adc_values[key] = reply & 0x0FFFu;
}

static void spi_adc_scan(void) {
  for (uint32_t pos = 0; pos < SPI_ADC_NUM_POSITIONS; pos++) {
    const uint32_t n0 = spi_adc_len[0][pos], n1 = spi_adc_len[1][pos];
    if (n0 == 0 && n1 == 0)
      continue;
    spi_adc_select(pos);
    spi_adc_delay_us(SPI_ADC_SETTLE_US);
    const uint32_t n = (n0 > n1 ? n0 : n1) + SPI_ADC_LATENCY;
    for (uint32_t i = 0; i < n; i++) {
      // Past the end of a list: repeat its last channel (or channel 0 for an
      // ADC with nothing here, whose replies are thrown away)
      const uint8_t c0 = n0 ? spi_adc_list[0][pos][i < n0 ? i : n0 - 1] : 0;
      const uint8_t c1 = n1 ? spi_adc_list[1][pos][i < n1 ? i : n1 - 1] : 0;
      uint16_t r0, r1;
      spi_adc_frame(spi_adc_command(c0), spi_adc_command(c1), &r0, &r1);
      // The first two replies are the last position's padding
      if (i < SPI_ADC_LATENCY)
        continue;
      if (i - SPI_ADC_LATENCY < n0)
        spi_adc_take(0, pos, r0);
      if (i - SPI_ADC_LATENCY < n1)
        spi_adc_take(1, pos, r1);
    }
  }
  spi_adc_select(0);
  spi_adc_frame_cycles = board_cycle_count();
  spi_adc_frames++;
}

//--------------------------------------------------------------------+
// Analog API
//--------------------------------------------------------------------+

void analog_init(void) {
  for (uint32_t a = 0; a < SPI_ADC_NUM_ADCS; a++)
    for (uint32_t p = 0; p < SPI_ADC_MAX_POSITIONS; p++) {
      spi_adc_len[a][p] = 0;
      for (uint32_t c = 0; c < SPI_ADC_NUM_CHANNELS; c++)
        spi_adc_key_at[a][p][c] = SPI_ADC_NONE;
    }
  for (uint32_t k = 0; k < NUM_KEYS; k++) {
    const spi_adc_site_t *s = &spi_adc_keys[k];
    if (s->adc < SPI_ADC_NUM_ADCS && s->pos < SPI_ADC_NUM_POSITIONS &&
        s->ch < SPI_ADC_NUM_CHANNELS &&
        spi_adc_key_at[s->adc][s->pos][s->ch] == SPI_ADC_NONE)
      spi_adc_key_at[s->adc][s->pos][s->ch] = (uint8_t)k;
  }
  for (uint32_t a = 0; a < SPI_ADC_NUM_ADCS; a++)
    for (uint32_t p = 0; p < SPI_ADC_NUM_POSITIONS; p++)
      for (uint32_t c = 0; c < SPI_ADC_NUM_CHANNELS; c++)
        if (spi_adc_key_at[a][p][c] != SPI_ADC_NONE)
          spi_adc_list[a][p][spi_adc_len[a][p]++] = (uint8_t)c;

  spi_adc_pins_init();
  // Two frames, so every value is a real reading before the matrix starts
  spi_adc_scan();
  spi_adc_scan();
}

void analog_task(void) { spi_adc_scan(); }

uint16_t analog_read(uint8_t key) { return spi_adc_values[key]; }

uint32_t analog_frame_count(void) { return spi_adc_frames; }

uint32_t analog_frame_cycles(void) { return spi_adc_frame_cycles; }

#endif
