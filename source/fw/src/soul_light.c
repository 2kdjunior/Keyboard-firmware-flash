/*
 * Soul AT32 lighting: the light block, the LED driver behind src/rgb.c and
 * the light commands (SCAN ops 13..19). See include/soul_light.h and
 * docs/PROTOCOL.md.
 *
 * WS2812 bits go out as one byte each (0xC0 = 0, 0xF0 = 1, most significant
 * bit first) on the chip's SPI (src/hardware/at32f405xx/soul_at32_hw.c);
 * 256 zero bytes after the LEDs keep the line low long enough (>= 280 us)
 * for the LEDs to take the frame before the next one can start. The same
 * bytes feed the bit-bang sender (the block's order bit 1, or a test's flag),
 * which times each bit on the pin from the core's cycle counter.
 *
 * A frame goes out when an LED changed, as on the MAD60 HE (a busy data line
 * couples into the sensor lines), and again every SL_RESEND_MS while a test
 * shows and for SL_BOOT_RESEND_MS after the saved block lights: LEDs whose
 * supply came up after the first frame (or glitched) get it anyway. The first
 * frame after the supply switches on waits SL_SETTLE_MS, from the main loop
 * (rgb_driver_flush), so USB start-up never waits for it.
 *
 * An LED driver chip (order SL_ORDER_CHIP, src SL_CHIP builds) gets the same
 * colours as one message instead: AW20216S page 1, register 0, then its 216
 * PWM registers. The chip is reset when its pins are taken and set up (global
 * current, scaling, on) just before its first frame, all registers dark, as
 * MadLions' stock firmware and QMK's aw20216s.c do. Reading the global
 * current back says whether the chip answers.
 *
 * Built for Soul AT32 builds with lighting (SOUL_LIGHT) and for the PC tests
 * (SA_HOST_TEST), where the pretend boards include this file.
 *
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version. See <https://www.gnu.org/licenses/>.
 */
#if !defined(SA_HOST_TEST)
#include "common.h"
#endif

#if defined(SOUL_LIGHT) || defined(SA_HOST_TEST)

#include "soul_light.h"
#include "soul_at32_hw.h"
#include "soul_wiring.h"

#include <stddef.h>
#include <string.h>

#define SL_BIT0 0xC0
#define SL_BIT1 0xF0
// Zero bytes after the LEDs: 256 x 8 bits at 6.75 MHz = 303 us low
#define SL_TAIL 256

// The saved block in use (NULL: none, damaged, or its pins failed)
static const sl_block_t *sl_live;
// Its pins are held and its frames go out
static bool sl_lit;
static uint8_t sl_state, sl_reason;
static bool sl_test_on;

// The page the program is writing (op 16)
static sl_page_t sl_staged;
#define sl_stage sl_staged.b

// Normal lighting colours (r, g, b) as src/rgb.c last set them
static uint8_t sl_col[SL_MAX_LEDS][3];
// The bytes on the wire: count * 24 LED bytes, then SL_TAIL zeros
static uint8_t sl_buf[SL_MAX_LEDS * 24 + SL_TAIL];
static uint8_t sl_out_count;
// Bytes of the frame in sl_buf
static uint16_t sl_out_len;
static bool sl_dirty;

// Pins the lights hold now (SA_NONE: none); a probe holds its data pin as an
// input with the weak pull-up (sl_probe), never as the output
static uint8_t sl_data = SA_NONE, sl_power = SA_NONE, sl_probe = SA_NONE;
// The output in use is the bit-bang sender
static bool sl_bb;
#if SL_CHIP
// The LED driver chip in use (NULL: a WS2812 chain) and its pins; set up
// since its reset; it answered (SA_NONE: not asked yet)
static const sl_chip_t *sl_chip;
static uint8_t sl_cs = SA_NONE, sl_sck = SA_NONE, sl_miso = SA_NONE;
static bool sl_chip_ready;
static uint8_t sl_chip_answer = SA_NONE;
#define SL_AW_WRITE(page) (uint8_t)(0xA0 | (page) << 1)
#define SL_AW_READ(page) (uint8_t)(0xA1 | (page) << 1)
enum { SL_AW_FUNCTION = 0, SL_AW_PWM = 1, SL_AW_SCALING = 2 };
enum { SL_AW_GCR = 0x00, SL_AW_GCCR = 0x01, SL_AW_RESET = 0x2F, SL_AW_MIX = 0x46 };
#endif
// No frame before sl_after (ms); frames again every SL_RESEND_MS until
// sl_until (and for as long as a test shows); the last one went at sl_last
static uint32_t sl_after, sl_until, sl_last;

uint8_t sl_rt_count, sl_rt_max;
const uint8_t (*sl_rt_point)[2] = sl_stage.point;
const uint8_t *sl_rt_flag = sl_stage.flags;
static uint8_t sl_no_keys[SA_MAX_KEYS];
const uint8_t *sl_rt_key_led = sl_no_keys;
uint8_t sl_rt_matrix[SL_MATRIX_ROWS][SL_MATRIX_COLS];
uint8_t sl_rt_gen;

static void put16(uint8_t *p, uint16_t v) {
  p[0] = (uint8_t)v;
  p[1] = (uint8_t)(v >> 8);
}

static uint16_t get16(const uint8_t *p) {
  return (uint16_t)(p[0] | (p[1] << 8));
}

static uint8_t sl_min(uint8_t a, uint8_t b) { return a < b ? a : b; }

bool sl_pin_owned(uint8_t pin) {
#if SL_CHIP
  if (pin != SA_NONE && (pin == sl_cs || pin == sl_sck || pin == sl_miso))
    return true;
#endif
  return pin != SA_NONE && (pin == sl_data || pin == sl_power || pin == sl_probe);
}

// Time t has come by now (counts wrap)
static bool sl_due(uint32_t now, uint32_t t) { return (int32_t)(now - t) >= 0; }

//--------------------------------------------------------------------+
// Block
//--------------------------------------------------------------------+

static bool sl_mode_ok(uint8_t mode) {
  return mode == SA_MODE_PULL_UP || mode == SA_MODE_PULL_DOWN ||
         mode == SA_MODE_LOW || mode == SA_MODE_HIGH;
}

static bool sl_is_chip(const sl_block_t *b) {
  return SL_CHIP && b->order == SL_ORDER_CHIP;
}

ROOM_COLD uint8_t sl_block_validate(const sl_block_t *b) {
  if (memcmp(b->magic, SL_MAGIC, 4) != 0 || b->version != SL_VERSION)
    return SL_E_MAGIC;
  if (b->count == 0 || b->count > SL_MAX_LEDS ||
      (b->order > SL_ORDER_MAX && !sl_is_chip(b)) ||
      (b->power_pin != SA_NONE && !sl_mode_ok(b->power_mode)))
    return SL_E_FIELDS;
  for (uint32_t k = 0; k < SA_MAX_KEYS; k++)
    if (b->key_led[k] != SA_NONE && b->key_led[k] >= b->count)
      return SL_E_KEYS;
  for (uint32_t i = 0; i < b->count; i++)
    if (b->point[i][0] > 224 || b->point[i][1] > 64)
      return SL_E_POINTS;
  if (sa_fnv1a(b, offsetof(sl_block_t, check)) != b->check)
    return SL_E_CHECK;
  return SL_OK;
}

// A whole light page: the block, and the chip part when the block asks for it
ROOM_COLD uint8_t sl_page_validate(const sl_page_t *p) {
  const uint8_t r = sl_block_validate(&p->b);
#if SL_CHIP
  if (r == SL_OK && sl_is_chip(&p->b)) {
    const sl_chip_t *c = &p->c;
    if (memcmp(c->magic, SL_CHIP_MAGIC, 4) != 0 || c->kind != SL_CHIP_AW20216S ||
        sa_fnv1a(c, offsetof(sl_chip_t, check)) != c->check)
      return SL_E_CHIP;
    for (uint32_t i = 0; i < p->b.count; i++)
      for (uint32_t j = 0; j < 3; j++)
        if (c->reg[i][j] >= SL_CHIP_REGS)
          return SL_E_CHIP;
  }
#endif
  return r;
}

ROOM_COLD static bool sl_page_blank(void) {
  const uint8_t *p = sl_hw_page();
  for (uint32_t i = 0; i < sizeof(sl_block_t); i++)
    if (p[i] != 0xFF)
      return false;
  return true;
}

ROOM_COLD const sl_block_t *sl_block_written(void) {
  const sl_page_t *p = (const sl_page_t *)sl_hw_page();
  return p && sl_page_validate(p) == SL_OK ? &p->b : NULL;
}

// Pins a light block (or a test) may use: the data pin one this build can
// send on, the power pin any usable pin but the data pin, neither in the
// saved key wiring nor one the firmware never touches
ROOM_COLD static uint8_t sl_pins_ok(uint8_t data, uint8_t power, uint8_t mode) {
  if (!sl_hw_pin_supported(data) || !sa_pin_free(data))
    return SL_E_DATA_PIN;
  if (power != SA_NONE && (power == data || !sa_pin_free(power) ||
                           !sl_mode_ok(mode)))
    return SL_E_POWER_PIN;
  if (sa_wiring_has_pin(data) || (power != SA_NONE && sa_wiring_has_pin(power)))
    return SL_E_WIRING;
  return SL_OK;
}

// A page's pins: a WS2812 chain's as above, a chip's all four or five
ROOM_COLD static uint8_t sl_page_pins_ok(const sl_page_t *p) {
  const sl_block_t *b = &p->b;
#if SL_CHIP
  if (sl_is_chip(b)) {
    const sl_chip_t *c = &p->c;
    const uint8_t pin[5] = {b->data_pin, c->cs_pin, c->sck_pin, b->power_pin,
                            c->miso_pin};
    if (!sl_hw_chip_supported(b->data_pin, c->sck_pin, c->miso_pin))
      return SL_E_DATA_PIN;
    for (uint32_t i = 0; i < 5; i++) {
      // Only the enable and the data out may be missing
      if (pin[i] == SA_NONE && i >= 3)
        continue;
      if (!sa_pin_free(pin[i]))
        return i == 3 ? SL_E_POWER_PIN : SL_E_DATA_PIN;
      for (uint32_t j = 0; j < i; j++)
        if (pin[j] == pin[i])
          return i == 3 ? SL_E_POWER_PIN : SL_E_DATA_PIN;
      if (sa_wiring_has_pin(pin[i]))
        return SL_E_WIRING;
    }
    return SL_OK;
  }
#endif
  return sl_pins_ok(b->data_pin, b->power_pin, b->power_mode);
}

//--------------------------------------------------------------------+
// The wire
//--------------------------------------------------------------------+

ROOM_COLD static void sl_wait(void) {
  // A full frame is about 4 ms; give up after 20 ms
  for (uint32_t i = 0; i < 2000 && sl_hw_busy(); i++)
    sa_hw_delay_us(10);
}

// One LED's 24 bytes, in the chain's colour order (order bit 0); on a chip
// its three PWM registers, behind the message's two address bytes
static void sl_encode(uint8_t led, const uint8_t rgb[3], uint8_t order) {
#if SL_CHIP
  if (sl_chip) {
    for (uint32_t j = 0; j < 3; j++)
      sl_buf[2 + sl_chip->reg[led][j]] = rgb[j];
    return;
  }
#endif
  const bool rgb_order = order & SL_ORDER_RGB;
  const uint8_t c[3] = {rgb_order ? rgb[0] : rgb[1], rgb_order ? rgb[1] : rgb[0],
                        rgb[2]};
  uint8_t *p = &sl_buf[led * 24];
  for (uint32_t j = 0; j < 3; j++)
    for (uint32_t bit = 0; bit < 8; bit++)
      *p++ = (uint8_t)((c[j] << bit) & 0x80 ? SL_BIT1 : SL_BIT0);
}

// count LEDs from cols (NULL: all off), then the zero tail
ROOM_COLD static void sl_frame(uint8_t count, uint8_t order,
                               const uint8_t (*cols)[3]) {
  static const uint8_t off[3] = {0, 0, 0};
  sl_out_len = (uint16_t)(count * 24 + SL_TAIL);
#if SL_CHIP
  if (sl_chip) {
    memset(sl_buf, 0, 2 + SL_CHIP_REGS);
    sl_buf[0] = SL_AW_WRITE(SL_AW_PWM);
    sl_out_len = 2 + SL_CHIP_REGS;
  } else
#endif
    memset(&sl_buf[count * 24], 0, SL_TAIL);
  for (uint8_t i = 0; i < count; i++)
    sl_encode(i, cols ? cols[i] : off, order);
  sl_out_count = count;
  sl_dirty = true;
}

#if SL_CHIP
// One chip register written; waits for it
static void sl_chip_write(uint8_t page, uint8_t reg, uint8_t v) {
  // Static: the DMA reads it after sl_hw_send returns
  static uint8_t m[3];
  sl_wait();
  m[0] = SL_AW_WRITE(page);
  m[1] = reg;
  m[2] = v;
  sl_hw_send(m, sizeof(m));
  sl_wait();
}

// The chip as its reset leaves it (all dark), then its currents, then on:
// the order and values of MadLions' stock firmware (the global current is the
// program's). About 0.6 ms, once, from the main loop.
static void sl_chip_setup(void) {
  // The frame waiting to go sits before it in the same buffer
  uint8_t *scaling = &sl_buf[2 + SL_CHIP_REGS];
  sl_chip_ready = true;
  sl_chip_write(SL_AW_FUNCTION, SL_AW_GCCR, sl_chip->global_current);
  scaling[0] = SL_AW_WRITE(SL_AW_SCALING);
  scaling[1] = 0;
  memset(&scaling[2], sl_chip->scaling, SL_CHIP_REGS);
  sl_hw_send(scaling, 2 + SL_CHIP_REGS);
  sl_wait();
  // 12 switch lines, chip on; low power while all LEDs are dark
  sl_chip_write(SL_AW_FUNCTION, SL_AW_GCR, 0xB1);
  sl_chip_write(SL_AW_FUNCTION, SL_AW_MIX, 0x02);
  if (sl_miso != SA_NONE) {
    const uint8_t ask[2] = {SL_AW_READ(SL_AW_FUNCTION), SL_AW_GCCR};
    sl_chip_answer = sl_hw_chip_read(ask, 2) == sl_chip->global_current;
  }
}
#endif

static void sl_send(void) {
#if SL_CHIP
  if (sl_chip && !sl_chip_ready)
    sl_chip_setup();
#endif
  sl_dirty = false;
  sl_last = sl_hw_ms();
  sl_hw_send(sl_buf, sl_out_len);
}

// The data pin's level with its weak pull-up after `us`: an LED input whose
// supply is off clamps it low through its protection diode, a powered one
// lets it rise
ROOM_COLD static uint8_t sl_level(uint8_t pin, uint32_t us) {
  sa_hw_pin_mode(pin, SA_MODE_PULL_UP);
  sa_hw_delay_us(us);
  return sa_hw_pin_read(pin);
}

// The LED supply on: a push-pull level only after the drive check
ROOM_COLD static uint8_t sl_power_on(uint8_t power, uint8_t mode) {
  if (power == SA_NONE)
    return SL_OK;
  if ((mode == SA_MODE_LOW || mode == SA_MODE_HIGH) && !sw_drive_ok(power))
    return SL_E_POWER_DRIVE;
  sa_hw_pin_mode(power, mode);
  sl_power = power;
  return SL_OK;
}

// The data pin becomes the output (after the drive check). On failure
// nothing is held: the power pin floats again.
ROOM_COLD static uint8_t sl_take_data(uint8_t data, bool bb) {
  if (!sw_drive_ok(data)) {
    if (sl_power != SA_NONE)
      sa_hw_pin_mode(sl_power, SA_MODE_FLOAT);
    sl_power = SA_NONE;
    return SL_E_DATA_DRIVE;
  }
  sl_hw_start(data, bb);
  sl_data = data;
  sl_bb = bb;
  // The drive check's microsecond high is forgotten after a low this long
  sa_hw_delay_us(300);
  return SL_OK;
}

// Take the pins: the LED supply first (the LEDs' input is not driven while
// they have no supply), then the data pin, each push-pull only after the
// drive check. On failure nothing is held. The first frame waits
// SL_SETTLE_MS (rgb_driver_flush), then frames repeat for SL_BOOT_RESEND_MS.
ROOM_COLD static uint8_t sl_claim(uint8_t data, uint8_t power, uint8_t mode,
                                  bool bb) {
  uint8_t r = sl_power_on(power, mode);
  if (r != SL_OK)
    return r;
  if (power != SA_NONE)
    sa_hw_delay_us(1000);
  r = sl_take_data(data, bb);
  const uint32_t now = sl_hw_ms();
  sl_after = now + SL_SETTLE_MS;
  sl_until = now + SL_SETTLE_MS + SL_BOOT_RESEND_MS;
  return r;
}

#if SL_CHIP
// Take a chip's pins, each push-pull only after the drive check: its enable
// first, then select, clock and data; then reset it. On failure nothing is
// held. The first frame waits SL_SETTLE_MS, with the chip's setup before it.
static uint8_t sl_claim_chip(const sl_page_t *p) {
  const sl_chip_t *c = &p->c;
  const uint8_t pin[3] = {c->cs_pin, c->sck_pin, p->b.data_pin};
  uint8_t r = sl_power_on(p->b.power_pin, p->b.power_mode);
  if (r != SL_OK)
    return r;
  for (uint32_t i = 0; i < 3; i++)
    if (!sw_drive_ok(pin[i])) {
      if (sl_power != SA_NONE)
        sa_hw_pin_mode(sl_power, SA_MODE_FLOAT);
      sl_power = SA_NONE;
      return i < 2 ? SL_E_CHIP_DRIVE : SL_E_DATA_DRIVE;
    }
  sa_hw_delay_us(1000);
  sl_data = p->b.data_pin;
  sl_cs = c->cs_pin;
  sl_sck = c->sck_pin;
  sl_miso = c->miso_pin;
  sl_bb = false;
  sl_chip = c;
  sl_chip_ready = false;
  sl_chip_answer = SA_NONE;
  sl_hw_chip_start(sl_data, sl_sck, sl_miso, sl_cs);
  sl_chip_write(SL_AW_FUNCTION, SL_AW_RESET, 0xAE);
  const uint32_t now = sl_hw_ms();
  sl_after = now + SL_SETTLE_MS;
  sl_until = now + SL_SETTLE_MS + SL_BOOT_RESEND_MS;
  return SL_OK;
}
#endif

ROOM_COLD static uint8_t sl_claim_page(const sl_page_t *p) {
#if SL_CHIP
  if (sl_is_chip(&p->b))
    return sl_claim_chip(p);
#endif
  return sl_claim(p->b.data_pin, p->b.power_pin, p->b.power_mode,
                  p->b.order & SL_ORDER_BITBANG);
}

// Every LED on the wire off (waits for it), then the pins let go: the data
// pin weak pull-down (idle low), the power pin floating
ROOM_COLD static void sl_let_go(void) {
  if (sl_data != SA_NONE) {
    sl_wait();
#if SL_CHIP
    // A chip not set up yet is dark from its reset
    if (sl_chip && !sl_chip_ready)
      sl_out_count = 0;
#endif
    if (sl_out_count) {
      sl_frame(sl_out_count, SL_ORDER_GRB, NULL);
      sl_send();
      sl_wait();
    }
    sl_hw_stop(sl_data);
  }
#if SL_CHIP
  sl_chip = NULL;
  sl_cs = sl_sck = sl_miso = SA_NONE;
  sl_chip_ready = false;
  sl_chip_answer = SA_NONE;
#endif
  if (sl_probe != SA_NONE)
    sa_hw_pin_mode(sl_probe, SA_MODE_PULL_DOWN);
  if (sl_power != SA_NONE)
    sa_hw_pin_mode(sl_power, SA_MODE_FLOAT);
  sl_data = sl_power = sl_probe = SA_NONE;
  sl_dirty = false;
  sl_lit = false;
  sl_until = sl_after = sl_hw_ms();
}

//--------------------------------------------------------------------+
// The saved block
//--------------------------------------------------------------------+

// The matrix effects walk: each LED in the cell nearest its place
ROOM_COLD static void sl_build_matrix(const sl_block_t *b) {
  memset(sl_rt_matrix, SA_NONE, sizeof(sl_rt_matrix));
  for (uint8_t i = 0; b && i < b->count; i++) {
    const uint32_t r = (b->point[i][1] * (SL_MATRIX_ROWS - 1u) + 32u) / 64u;
    const uint32_t c = (b->point[i][0] * (SL_MATRIX_COLS - 1u) + 112u) / 224u;
    if (r < SL_MATRIX_ROWS && c < SL_MATRIX_COLS && sl_rt_matrix[r][c] == SA_NONE)
      sl_rt_matrix[r][c] = i;
  }
}

ROOM_COLD static void sl_set_layout(const sl_block_t *b) {
  sl_live = b;
  sl_rt_count = b ? b->count : 0;
  sl_rt_max = b ? b->max_brightness : 0;
  sl_rt_point = b ? b->point : sl_stage.point;
  sl_rt_flag = b ? b->flags : sl_stage.flags;
  sl_rt_key_led = b ? b->key_led : sl_no_keys;
  sl_build_matrix(b);
  memset(sl_col, 0, sizeof(sl_col));
  sl_rt_gen++;
}

// Light the saved block's chain again with the colours src/rgb.c set
ROOM_COLD static void sl_relight(void) {
  if (!sl_live)
    return;
  const uint8_t r = sl_claim_page((const sl_page_t *)sl_live);
  if (r != SL_OK) {
    sl_state = SL_ST_UNUSED;
    sl_reason = r;
    sl_set_layout(NULL);
    return;
  }
  sl_lit = true;
  sl_state = SL_ST_LIT;
  sl_reason = SL_OK;
  // Goes out from the main loop once the supply settled (sl_after)
  sl_frame(sl_live->count, sl_live->order, (const uint8_t (*)[3])sl_col);
}

// Read the light page and light it (whatever was lit or tested goes dark)
ROOM_COLD static void sl_load(void) {
  sl_test_on = false;
  sl_let_go();
  sl_set_layout(NULL);
  sl_reason = SL_OK;
  const sl_block_t *b = (const sl_block_t *)sl_hw_page();
  if (!b || sl_page_blank()) {
    sl_state = SL_ST_NONE;
    return;
  }
  const sl_page_t *p = (const sl_page_t *)b;
  uint8_t r = sl_page_validate(p);
  if (r != SL_OK) {
    sl_state = SL_ST_DAMAGED;
    sl_reason = r;
    return;
  }
  r = sl_page_pins_ok(p);
  if (r != SL_OK) {
    sl_state = SL_ST_UNUSED;
    sl_reason = r;
    return;
  }
  sl_set_layout(b);
  sl_relight();
}

ROOM_COLD void sl_init(void) {
  memset(sl_no_keys, SA_NONE, sizeof(sl_no_keys));
  sl_load();
}

#if defined(SA_HOST_TEST)
// A new pretend chip: nothing held, nothing loaded, the hardware untouched
void sl_test_reset(void) {
  sl_data = sl_power = sl_probe = SA_NONE;
  sl_test_on = sl_lit = sl_dirty = sl_bb = false;
  sl_after = sl_until = sl_last = sl_hw_ms();
  sl_state = sl_reason = 0;
  sl_out_count = 0;
  sl_chip = NULL;
  sl_cs = sl_sck = sl_miso = SA_NONE;
  sl_chip_ready = false;
  sl_chip_answer = SA_NONE;
  memset(sl_no_keys, SA_NONE, sizeof(sl_no_keys));
  sl_set_layout(NULL);
}
#endif

//--------------------------------------------------------------------+
// LED driver (include/rgb.h) for src/rgb.c
//--------------------------------------------------------------------+

void rgb_driver_init(void) { sl_init(); }

void rgb_driver_set(uint8_t led, uint8_t r, uint8_t g, uint8_t b) {
  if (!sl_live || led >= sl_live->count)
    return;
  // The saved ceiling holds whatever the effect asks for
  const uint8_t m = sl_live->max_brightness;
  const uint8_t c[3] = {sl_min(r, m), sl_min(g, m), sl_min(b, m)};
  if (memcmp(sl_col[led], c, 3) == 0)
    return;
  memcpy(sl_col[led], c, 3);
  if (!sl_lit || sl_test_on)
    return;
  sl_encode(led, c, sl_live->order);
  sl_dirty = true;
}

void rgb_driver_flush(void) {
  // Nothing goes out while the key finder watches the board, nor before the
  // LED supply settled; then what changed, and the same frame again every
  // SL_RESEND_MS while a test shows or the lights just came on
  if (sl_data == SA_NONE || !sl_out_count || sa_finder_busy() || sl_hw_busy())
    return;
  const uint32_t now = sl_hw_ms();
  if (!sl_due(now, sl_after))
    return;
  if (!sl_dirty && !((sl_test_on || !sl_due(now, sl_until)) &&
                     sl_due(now, sl_last + SL_RESEND_MS)))
    return;
  sl_send();
}

//--------------------------------------------------------------------+
// Commands: SCAN ops 13..19 (in[1] = 13 + op)
//--------------------------------------------------------------------+

ROOM_COLD static void sl_test_end(void) {
  if (!sl_test_on)
    return;
  sl_test_on = false;
  sl_let_go();
  sl_relight();
}

ROOM_COLD bool sl_command(uint8_t op, const uint8_t *in, uint8_t *out) {
  const uint32_t size = sizeof(sl_page_t);
  switch (op) {
  case 0: {
    // Info -> [1] 1 = driver present [2] max LEDs [3] saved block valid [4]
    // data pin [5] power pin [6] power mode [7] count [8] order [9] max
    // brightness (no valid block: 255 255 0 0 0 0) [10] state (SL_ST_*) [11]
    // reason (SL_E_*) [12..13] bytes op 16 takes and op 18 gives [14] the LED
    // driver chip answered: 1 yes, 0 no, 255 no chip or not asked yet
    const sl_block_t *b = sl_block_written();
    out[1] = sl_hw_page() != NULL;
    out[2] = SL_MAX_LEDS;
    out[3] = b != NULL;
    out[4] = out[5] = SA_NONE;
    memset(&out[6], 0, 4);
    if (b) {
      out[4] = b->data_pin;
      out[5] = b->power_pin;
      out[6] = b->power_mode;
      out[7] = b->count;
      out[8] = b->order;
      out[9] = b->max_brightness;
    }
    out[10] = sl_test_on ? SL_ST_TEST : sl_state;
    out[11] = sl_reason;
    put16(&out[12], (uint16_t)size);
#if SL_CHIP
    out[14] = sl_chip_answer;
#else
    out[14] = SA_NONE;
#endif
    return true;
  }
  case 1: {
    // Test: in [2] data pin [3] power pin (255 none) [4] power mode [5]
    // count [6] first [7] n [8] r [9] g [10] b [11] order (0 GRB, 1 RGB)
    // [12] flags (SL_TF_*: bit 0 bit-bang sender, bit 1 probe only) [13]
    // settle ms (0 = SL_SETTLE_MS, at most SL_SETTLE_MAX) -> [1] 0 ok, 1
    // refused, 2 the data pin did not follow the drive check, 3 a push-pull
    // power pin did not; [2] the data pin with its weak pull-up after the
    // power pin and the settle, [3] before the power pin (0 / 1, 255 not
    // read). Then (not a probe) LEDs first..first+n-1 lit (each channel at
    // most SL_TEST_MAX), the rest of the count off, sent again every
    // SL_RESEND_MS; a probe sends nothing and keeps the power pin as it is.
    // Normal lighting paused until op 2 (or a commit / forget, or the next
    // test).
    const uint8_t data = in[2], power = in[3], mode = in[4], count = in[5];
    const uint8_t first = in[6], n = in[7], order = in[11], flags = in[12];
    const bool probe = flags & SL_TF_PROBE;
    const uint32_t settle =
        in[13] == 0 ? SL_SETTLE_MS : sl_min(in[13], SL_SETTLE_MAX);
    out[1] = 1;
    out[2] = out[3] = SA_NONE;
    if (!sl_hw_page() || (!probe && (count == 0 || count > SL_MAX_LEDS)) ||
        order > SL_ORDER_RGB || sa_finder_busy() ||
        sl_pins_ok(data, power, mode) != SL_OK)
      return true;
    sl_test_on = false;
    sl_let_go();
    // The data pin's level before and after the supply (the probe)
    out[3] = sl_level(data, 1000);
    uint8_t r = sl_power_on(power, mode);
    if (r == SL_OK) {
      sa_hw_delay_us(settle * 1000);
      out[2] = sa_hw_pin_read(data);
      if (probe) {
        sl_probe = data;
        sl_test_on = true;
        out[1] = 0;
        return true;
      }
      r = sl_take_data(data, flags & SL_TF_BITBANG);
    }
    if (r != SL_OK) {
      // The data pin as the drive check leaves a pin: floating
      sa_hw_pin_mode(data, SA_MODE_FLOAT);
      out[1] = r == SL_E_POWER_DRIVE ? 3 : 2;
      sl_relight();
      return true;
    }
    sl_test_on = true;
    uint8_t lit[3] = {sl_min(in[8], SL_TEST_MAX), sl_min(in[9], SL_TEST_MAX),
                      sl_min(in[10], SL_TEST_MAX)};
    // And all lit LEDs together within SL_TEST_BUDGET
    const uint32_t nlit = first >= count ? 0
                          : (uint32_t)(count - first) < n ? (uint32_t)(count - first)
                                                          : n;
    const uint32_t sum = nlit * (uint32_t)(lit[0] + lit[1] + lit[2]);
    if (sum > SL_TEST_BUDGET)
      for (uint32_t j = 0; j < 3; j++)
        lit[j] = (uint8_t)(lit[j] * SL_TEST_BUDGET / sum);
    static const uint8_t off[3] = {0, 0, 0};
    sl_frame(count, order, NULL);
    for (uint32_t i = 0; i < count; i++)
      sl_encode((uint8_t)i, i >= first && i - first < n ? lit : off, order);
    sl_after = sl_hw_ms();
    sl_send();
    out[1] = 0;
    return true;
  }
  case 2:
    // Off: the test frame goes dark, its pins let go, normal lighting back
    sl_test_end();
    out[1] = SL_OK;
    return true;
  case 3: {
    // Stage: in [2..3] offset [4] len (<= 56) [5..] bytes of a light block
    const uint32_t off = get16(&in[2]), len = in[4];
    if (len > 56 || off + len > size)
      return false;
    memcpy((uint8_t *)&sl_staged + off, &in[5], len);
    return true;
  }
  case 4: {
    // Commit the staged block: checked, pins checked and drive-checked,
    // written, read back, lit -> [1] reason (SL_E_*)
    uint8_t r = sl_hw_page() ? sl_page_validate(&sl_staged) : SL_E_NO_PAGE;
    // A WS2812 block alone; a chip's with its part
    const uint32_t len = sl_is_chip(&sl_stage) ? size : sizeof(sl_block_t);
    if (r == SL_OK && sa_finder_busy())
      r = SL_E_BUSY;
    if (r == SL_OK)
      r = sl_page_pins_ok(&sl_staged);
    if (r == SL_OK) {
      sl_test_on = false;
      sl_let_go();
      r = sl_claim_page(&sl_staged);
      sl_out_count = 0;
      sl_let_go();
      if (r == SL_OK && (!sl_hw_page_write(&sl_staged, len) ||
                         memcmp(sl_hw_page(), &sl_staged, len) != 0))
        r = SL_E_FLASH;
      // The page as it is now: the new block, or what was there
      sl_load();
      if (r == SL_OK && sl_state != SL_ST_LIT)
        r = sl_reason != SL_OK ? sl_reason : SL_E_FLASH;
    }
    out[1] = r;
    return true;
  }
  case 5: {
    // Read the light page: in [2..3] offset -> [1..2] size [3] n [4..] bytes
    const uint32_t off = get16(&in[2]);
    const uint32_t n = off >= size ? 0 : (size - off < 56 ? size - off : 56);
    put16(&out[1], (uint16_t)size);
    out[3] = (uint8_t)n;
    if (sl_hw_page())
      memcpy(&out[4], sl_hw_page() + off, n);
    else
      memset(&out[4], 0xFF, n);
    return true;
  }
  case 6: {
    // Forget: lights off, pins let go, the light page erased -> [1] reason
    sl_test_on = false;
    sl_let_go();
    sl_set_layout(NULL);
    sl_state = SL_ST_NONE;
    sl_reason = SL_OK;
    out[1] = !sl_hw_page() ? SL_E_NO_PAGE
             : sl_hw_page_erase() && sl_page_blank() ? SL_OK
                                                     : SL_E_FLASH;
    return true;
  }
  default:
    return false;
  }
}

#endif
