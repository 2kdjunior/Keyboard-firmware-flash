/*
 * The pretend LED chain and light page of the Soul AT32 PC tests
 * (sa_fake_leds.c, included by the pretend boards).
 */
#pragma once
#include "soul_light.h"

extern uint8_t light_page[SA_PAGE_SIZE];
extern bool light_page_present; // false: a build without a light page
// Frames the chain took, faults (sent with the pin not an output, a byte
// that is no WS2812 bit, a tail shorter than the latch), output starts
extern int led_frames, led_faults, led_starts;
// The last frame: LEDs in it, each as a GRB chain shows it (r, g, b) and
// the three bytes as they came on the wire
extern int led_n;
extern uint8_t led_rgb[SL_MAX_LEDS][3], led_wire[SL_MAX_LEDS][3];

void leds_reset(void);
// Power off and on: SPI and the firmware's lighting RAM start over (the
// light page and the counts stay)
void leds_power_cycle(void);
// The pin the LED output drives now (SA_NONE: none)
uint8_t leds_pin(void);
