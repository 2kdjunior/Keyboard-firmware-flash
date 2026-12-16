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
 * or a low tail shorter than 280 us: counted as faults.
 */
#include "../../../src/soul_light.c"

#include "sa_fake_leds.h"

uint8_t light_page[SA_PAGE_SIZE];
bool light_page_present = true;
int led_frames, led_faults, led_starts;
int led_n;
uint8_t led_rgb[SL_MAX_LEDS][3], led_wire[SL_MAX_LEDS][3];
static uint8_t led_pin = SA_NONE;

void leds_reset(void) {
  memset(light_page, 0xFF, sizeof(light_page));
  light_page_present = true;
  led_frames = led_faults = led_starts = led_n = 0;
  memset(led_rgb, 0, sizeof(led_rgb));
  memset(led_wire, 0, sizeof(led_wire));
  led_pin = SA_NONE;
}

// Power off and on: the chip's SPI and the firmware's RAM start over; the
// light page and the counts since leds_reset stay
void leds_power_cycle(void) {
  led_pin = SA_NONE;
  sl_test_reset();
}

uint8_t leds_pin(void) { return led_pin; }

bool sl_hw_pin_supported(uint8_t pin) { return pin == SA_PIN(0, 10); }

void sl_hw_start(uint8_t pin) {
  if (pin != SA_PIN(0, 10))
    led_faults++;
  sa_hw_pin_mode(pin, SA_MODE_LOW); // the SPI's output, idle low
  led_pin = pin;
  led_starts++;
}

void sl_hw_stop(uint8_t pin) {
  if (pin != led_pin)
    led_faults++;
  sa_hw_pin_mode(pin, SA_MODE_PULL_DOWN);
  led_pin = SA_NONE;
}

bool sl_hw_busy(void) { return false; }

void sl_hw_send(const uint8_t *b, uint32_t n) {
  if (led_pin == SA_NONE ||
      (pin_mode[led_pin] != SA_MODE_LOW && pin_mode[led_pin] != SA_MODE_HIGH))
    led_faults++;
  uint32_t leds = 0;
  while ((leds + 1) * 24 <= n && b[leds * 24] != 0 && leds < SL_MAX_LEDS) {
    uint8_t c[3] = {0, 0, 0};
    for (uint32_t i = 0; i < 24; i++) {
      const uint8_t x = b[leds * 24 + i];
      if (x != 0xC0 && x != 0xF0)
        led_faults++;
      c[i / 8] = (uint8_t)(c[i / 8] << 1 | (x == 0xF0));
    }
    memcpy(led_wire[leds], c, 3);
    // A GRB chain: green, red, blue on the wire
    led_rgb[leds][0] = c[1];
    led_rgb[leds][1] = c[0];
    led_rgb[leds][2] = c[2];
    leds++;
  }
  uint32_t tail = 0;
  for (uint32_t i = leds * 24; i < n; i++, tail++)
    if (b[i] != 0)
      led_faults++;
  // 8 bits at 6.75 MHz a byte: 280 us is 237 bytes
  if (tail < 237)
    led_faults++;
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
