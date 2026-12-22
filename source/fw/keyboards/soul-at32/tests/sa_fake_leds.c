/*
 * A pretend WS2812 LED chain on PA10 and a pretend light page for the Soul
 * AT32 PC tests, with the firmware's lighting code (src/soul_light.c).
 * Included by both pretend boards (sa_fake_board.c, sa_universal_board.c),
 * so every test build line that has a board has the lighting too.
 *
 * The chain decodes what the firmware sends exactly as the wire carries it
 * (one byte per WS2812 bit: 0xC0 = 0, 0xF0 = 1; zero bytes = the line held
 * low) and keeps the last frame as a GRB chain (the WS2812's own order)
 * shows it. Sent while the pin is no output, a byte that is no WS2812 bit,
 * or a low tail shorter than 280 us: counted as faults. The bit-bang sender
 * gets the same bytes; its bit times are worked out as the chip does
 * (SL_BB_CYC at 216 MHz) and a bit outside the WS2812B's times is a fault.
 *
 * The LED supply (the "rail"): powered only while its switch pin is in its
 * mode (default PB13 push-pull high, pin id 29 mode 5; pin ids are SA_PIN:
 * port * 16 + n, PA0 = 0, PB0 = 16, PC0 = 32; modes SA_MODE_*: 1 pull-up,
 * 2 pull-down, 4 push-pull low, 5 push-pull high). The environment variable
 * SA_FAKE_LIGHT_POWER=<pin>:<mode> moves it, "none" = always powered (no
 * switch), "off" = never powered; leds_rail() does the same from a test.
 * Unpowered, the LEDs' input diode clamps PA10 low (its weak pull-up reads
 * 0) and frames light nothing (led_frames does not count them, led_sent
 * does); powered, PA10's pull-up reads 1 and frames count. The rail going
 * off loses what the LEDs showed. A board without LEDs on PA10 (leds_board
 * false: the universal finder's non-RongYuan boards, where PA10 may be a key
 * wiring pin) has no rail: frames always count, PA10 reads as the board
 * makes it.
 *
 * The AW20216S beside it (sa_fake_leds.h) takes messages as the real chip
 * does: 0xA0 | page << 1 | read, the register, then data with the register
 * counting up. It answers only with its enable pin high.
 */
#include "../../../src/soul_light.c"

#include "sa_fake_leds.h"

#include <stdlib.h>

uint8_t light_page[SA_PAGE_SIZE];
bool light_page_present = true;
int led_frames, led_faults, led_starts, led_sent, led_bb_frames;
uint32_t led_sent_us[LED_SENT_LOG];
int led_n;
uint8_t led_rgb[SL_MAX_LEDS][3], led_wire[SL_MAX_LEDS][3];
uint8_t led_rail_pin = SA_PIN(1, 13), led_rail_mode = SA_MODE_HIGH;
static uint8_t led_pin = SA_NONE;
static bool led_bitbang, led_rail_was, led_chain = true;

uint8_t aw_reg[3][256];
int aw_frames, aw_resets, aw_faults;
bool aw_there = true;
static bool aw_on; // SPI3 runs for it
static uint32_t aw_reset_us;

static void aw_clear(void) { memset(aw_reg, 0, sizeof(aw_reg)); }

static bool aw_wired(void) {
  return pin_mode[AW_CS] == SA_MODE_HIGH && pin_mode[AW_SCK] == SA_MODE_LOW &&
         pin_mode[AW_MOSI] == SA_MODE_LOW;
}

uint8_t aw_level(uint8_t reg) {
  if (!aw_there || pin_mode[AW_EN] != SA_MODE_HIGH || !(aw_reg[0][0] & 1))
    return 0;
  return (uint8_t)((uint32_t)aw_reg[1][reg] * aw_reg[2][reg] / 255 *
                   aw_reg[0][1] / 255);
}

bool sl_hw_chip_supported(uint8_t mosi, uint8_t sck, uint8_t miso) {
  return mosi == AW_MOSI && sck == AW_SCK && (miso == AW_MISO || miso == SA_NONE);
}

static void aw_send(const uint8_t *b, uint32_t n) {
  now_us += 2 + n * 32 / 27; // 6.75 MHz
  if (!aw_wired() || n < 3 || (b[0] & 0xF1) != 0xA0 || (b[0] >> 1 & 7) > 2) {
    aw_faults++;
    return;
  }
  if (!aw_there || pin_mode[AW_EN] != SA_MODE_HIGH)
    return;
  const uint8_t page = b[0] >> 1 & 7;
  if (page == 0 && b[1] == 0x2F && n == 3 && b[2] == 0xAE) {
    aw_clear();
    aw_resets++;
    aw_reset_us = now_us;
    return;
  }
  if (now_us - aw_reset_us < 2000 || b[1] + n - 2 > (page ? 216u : 256u)) {
    aw_faults++;
    return;
  }
  memcpy(&aw_reg[page][b[1]], &b[2], n - 2);
  if (page == 1 && b[1] == 0 && n == 218)
    aw_frames++;
}

void sl_hw_chip_start(uint8_t mosi, uint8_t sck, uint8_t miso, uint8_t cs) {
  if (!sl_hw_chip_supported(mosi, sck, miso) || cs != AW_CS || aw_on ||
      led_pin != SA_NONE)
    aw_faults++;
  sa_hw_pin_mode(cs, SA_MODE_HIGH);
  sa_hw_pin_mode(sck, SA_MODE_LOW);
  sa_hw_pin_mode(mosi, SA_MODE_LOW);
  led_pin = mosi;
  aw_on = true;
}

uint8_t sl_hw_chip_read(const uint8_t *b, uint32_t n) {
  now_us += 5;
  if (!aw_on || !aw_wired() || n != 2 || (b[0] & 0xF1) != 0xA1 || (b[0] >> 1 & 7) > 2) {
    aw_faults++;
    return 0xFF;
  }
  return aw_there && pin_mode[AW_EN] == SA_MODE_HIGH ? aw_reg[b[0] >> 1 & 7][b[1]] : 0;
}

uint32_t sl_hw_ms(void) { return now_us / 1000; }

// The rail's switch from SA_FAKE_LIGHT_POWER (default PB13 push-pull high)
static void leds_rail_env(void) {
  const char *e = getenv("SA_FAKE_LIGHT_POWER");
  led_rail_pin = SA_PIN(1, 13);
  led_rail_mode = SA_MODE_HIGH;
  if (e && *e) {
    unsigned p = 0, m = 0;
    if (strcmp(e, "none") == 0)
      led_rail_pin = LED_RAIL_ALWAYS;
    else if (strcmp(e, "off") == 0)
      led_rail_pin = LED_RAIL_NEVER;
    else if (sscanf(e, "%u:%u", &p, &m) == 2 && p < 96)
      led_rail_pin = (uint8_t)p, led_rail_mode = (uint8_t)m;
  }
}

void leds_board(bool chain) {
  led_chain = chain;
  if (!chain)
    led_rail_pin = LED_RAIL_ALWAYS;
  else
    leds_rail_env();
  led_rail_was = leds_rail_on();
}

void leds_rail(uint8_t pin, uint8_t mode) {
  led_rail_pin = pin;
  led_rail_mode = mode;
  leds_pins_changed();
}

bool leds_rail_on(void) {
  if (led_rail_pin == LED_RAIL_ALWAYS)
    return true;
  if (led_rail_pin == LED_RAIL_NEVER)
    return false;
  return pin_mode[led_rail_pin] == led_rail_mode;
}

// A pin's mode changed: the rail going off loses what the LEDs showed, the
// chip's enable going off its registers
void leds_pins_changed(void) {
  if (pin_mode[AW_EN] != SA_MODE_HIGH)
    aw_clear();
  const bool on = leds_rail_on();
  if (led_rail_was && !on) {
    led_n = 0;
    memset(led_rgb, 0, sizeof(led_rgb));
    memset(led_wire, 0, sizeof(led_wire));
  }
  led_rail_was = on;
}

int leds_pin_level(uint8_t pin) {
  if (!led_chain || pin != SA_PIN(0, 10) || pin_mode[pin] != SA_MODE_PULL_UP)
    return -1;
  return leds_rail_on() ? 1 : 0;
}

void leds_reset(void) {
  memset(light_page, 0xFF, sizeof(light_page));
  light_page_present = true;
  led_frames = led_faults = led_starts = led_n = led_sent = led_bb_frames = 0;
  memset(led_rgb, 0, sizeof(led_rgb));
  memset(led_wire, 0, sizeof(led_wire));
  memset(led_sent_us, 0, sizeof(led_sent_us));
  led_pin = SA_NONE;
  led_bitbang = false;
  led_chain = true;
  aw_clear();
  aw_on = false;
  aw_there = true;
  aw_frames = aw_resets = aw_faults = 0;
  leds_rail_env();
  led_rail_was = leds_rail_on();
}

// Power off and on: the chip's SPI and the firmware's RAM start over; the
// light page and the counts since leds_reset stay
void leds_power_cycle(void) {
  led_pin = SA_NONE;
  led_bitbang = false;
  aw_on = false;
  aw_clear();
  sl_test_reset();
}

uint8_t leds_pin(void) { return led_pin; }

uint32_t leds_settle_left_ms(void) {
  if (sl_data == SA_NONE || !sl_out_count)
    return 0;
  const int32_t left = (int32_t)(sl_after - sl_hw_ms());
  return left > 0 ? (uint32_t)left : 0;
}
bool leds_bitbang(void) { return led_bitbang; }

bool sl_hw_pin_supported(uint8_t pin) { return pin == SA_PIN(0, 10); }

void sl_hw_start(uint8_t pin, bool bitbang) {
  if (pin != SA_PIN(0, 10) || led_pin != SA_NONE)
    led_faults++;
  // The SPI's output or the plain output, idle low either way
  sa_hw_pin_mode(pin, SA_MODE_LOW);
  led_pin = pin;
  led_bitbang = bitbang;
  led_starts++;
}

void sl_hw_stop(uint8_t pin) {
  if (pin != led_pin)
    led_faults++;
  if (aw_on) {
    sa_hw_pin_mode(AW_CS, SA_MODE_PULL_UP);
    sa_hw_pin_mode(AW_SCK, SA_MODE_PULL_DOWN);
    aw_on = false;
  }
  sa_hw_pin_mode(pin, SA_MODE_PULL_DOWN);
  led_pin = SA_NONE;
  led_bitbang = false;
}

bool sl_hw_busy(void) { return false; }

// One bit-bang bit as the chip times it at 216 MHz: inside the WS2812B's
// T0H 0.25..0.55 / T1H 0.65..0.95 us, low at least 0.3 us, 1.25 +- 0.6 us
static bool leds_bb_bit_ok(bool one) {
  const double ns = 1e9 / 216e6;
  const double hi = SL_BB_CYC(one ? SL_BB_T1H_NS : SL_BB_T0H_NS, 216000000) * ns;
  const double bit = SL_BB_CYC(SL_BB_BIT_NS, 216000000) * ns;
  const bool hi_ok = one ? hi >= 650 && hi <= 950 : hi >= 250 && hi <= 550;
  return hi_ok && bit - hi >= 300 && bit >= 650 && bit <= 1850;
}

void sl_hw_send(const uint8_t *b, uint32_t n) {
  if (aw_on) {
    aw_send(b, n);
    return;
  }
  if (led_pin == SA_NONE ||
      (pin_mode[led_pin] != SA_MODE_LOW && pin_mode[led_pin] != SA_MODE_HIGH))
    led_faults++;
  led_sent_us[led_sent % LED_SENT_LOG] = now_us;
  led_sent++;
  if (led_bitbang) {
    // The bits, then the latch the sender holds itself
    uint32_t bits = 0;
    while (bits < n && b[bits]) {
      if (!leds_bb_bit_ok(b[bits] == 0xF0))
        led_faults++;
      bits++;
    }
    now_us += (bits * SL_BB_BIT_NS + 999) / 1000 + SL_BB_LATCH_US;
    led_bb_frames++;
    if (!leds_rail_on())
      return;
    uint32_t leds = 0;
    while ((leds + 1) * 24 <= bits && leds < SL_MAX_LEDS) {
      uint8_t c[3] = {0, 0, 0};
      for (uint32_t i = 0; i < 24; i++) {
        const uint8_t x = b[leds * 24 + i];
        if (x != 0xC0 && x != 0xF0)
          led_faults++;
        c[i / 8] = (uint8_t)(c[i / 8] << 1 | (x == 0xF0));
      }
      memcpy(led_wire[leds], c, 3);
      led_rgb[leds][0] = c[1];
      led_rgb[leds][1] = c[0];
      led_rgb[leds][2] = c[2];
      leds++;
    }
    if (bits % 24)
      led_faults++;
    led_n = (int)leds;
    led_frames++;
    return;
  }
  // Unpowered LEDs take nothing (the bytes are still checked)
  const bool on = leds_rail_on();
  uint32_t leds = 0;
  while ((leds + 1) * 24 <= n && b[leds * 24] != 0 && leds < SL_MAX_LEDS) {
    uint8_t c[3] = {0, 0, 0};
    for (uint32_t i = 0; i < 24; i++) {
      const uint8_t x = b[leds * 24 + i];
      if (x != 0xC0 && x != 0xF0)
        led_faults++;
      c[i / 8] = (uint8_t)(c[i / 8] << 1 | (x == 0xF0));
    }
    if (on) {
      memcpy(led_wire[leds], c, 3);
      // A GRB chain: green, red, blue on the wire
      led_rgb[leds][0] = c[1];
      led_rgb[leds][1] = c[0];
      led_rgb[leds][2] = c[2];
    }
    leds++;
  }
  uint32_t tail = 0;
  for (uint32_t i = leds * 24; i < n; i++, tail++)
    if (b[i] != 0)
      led_faults++;
  // 8 bits at 6.75 MHz a byte: 280 us is 237 bytes
  if (tail < 237)
    led_faults++;
  if (!on)
    return;
  led_n = (int)leds;
  led_frames++;
}

const uint8_t *sl_hw_page(void) {
  return light_page_present ? light_page : NULL;
}
bool sl_hw_page_erase(void) {
  memset(light_page, 0xFF, sizeof(light_page));
  return true;
}
bool sl_hw_page_write(const void *d, uint32_t len) {
  memset(light_page, 0xFF, sizeof(light_page));
  memcpy(light_page, d, len);
  return true;
}
