/*
 * The pretend LED chain and light page of the Soul AT32 PC tests
 * (sa_fake_leds.c, included by the pretend boards).
 */
#pragma once
#include "soul_light.h"

extern uint8_t light_page[SA_PAGE_SIZE];
extern bool light_page_present; // false: a build without a light page
// Frames the chain took (its supply on), faults (sent with the pin not an
// output, a byte that is no WS2812 bit, a tail shorter than the latch, a
// bit-bang bit outside the WS2812B times), output starts, frames sent at all
// (supply on or not), of them by the bit-bang sender, and when the last
// LED_SENT_LOG went (now_us, the frame numbered k at [k % LED_SENT_LOG])
#define LED_SENT_LOG 256
extern int led_frames, led_faults, led_starts, led_sent, led_bb_frames;
extern uint32_t led_sent_us[LED_SENT_LOG];
// The last frame: LEDs in it, each as a GRB chain shows it (r, g, b) and
// the three bytes as they came on the wire
extern int led_n;
extern uint8_t led_rgb[SL_MAX_LEDS][3], led_wire[SL_MAX_LEDS][3];

void leds_reset(void);
// Power off and on: SPI and the firmware's lighting RAM start over (the
// light page and the counts stay)
void leds_power_cycle(void);
// The pin the LED output drives now (SA_NONE: none), by the bit-bang sender
uint8_t leds_pin(void);
bool leds_bitbang(void);
// Milliseconds until the lighting's first frame may go (its supply settling
// after the power pin went on), 0 = none pending
uint32_t leds_settle_left_ms(void);

// The LED supply's switch: on while pin led_rail_pin is in mode
// led_rail_mode (default PB13 push-pull high: 29, 5; the environment's
// SA_FAKE_LIGHT_POWER=<pin>:<mode> | none | off at leds_reset)
#define LED_RAIL_ALWAYS 254 // "none": no switch, always powered
#define LED_RAIL_NEVER 253  // "off": never powered
extern uint8_t led_rail_pin, led_rail_mode;
void leds_rail(uint8_t pin, uint8_t mode);
// A pretend AW20216S on SPI3 (PC10 clock, PC11 out, PC12 in, select PC8,
// enable PC9 high), as the MAD Light 60 HE has it: its registers (page 0
// function, 1 PWM, 2 scaling), whole PWM messages, resets, and faults (a
// message with the pins or the select wrong, before the 2 ms its reset takes,
// past the registers, or to a page it has not). aw_there false: no chip.
#define AW_CS SA_PIN(2, 8)
#define AW_EN SA_PIN(2, 9)
#define AW_SCK SA_PIN(2, 10)
#define AW_MISO SA_PIN(2, 11)
#define AW_MOSI SA_PIN(2, 12)
extern uint8_t aw_reg[3][256];
extern int aw_frames, aw_resets, aw_faults;
extern bool aw_there;
// What a register's LED line gets: PWM x scaling x global current (0..255),
// 0 while the chip is off
uint8_t aw_level(uint8_t reg);
// The board has the LED chain on PA10 (default; false: no rail, no clamp)
void leds_board(bool chain);
bool leds_rail_on(void);
// The boards call these: a pin's mode changed; PA10's level as the LED
// input makes it (-1: no say; with its pull-up 1 powered, 0 not)
void leds_pins_changed(void);
int leds_pin_level(uint8_t pin);
