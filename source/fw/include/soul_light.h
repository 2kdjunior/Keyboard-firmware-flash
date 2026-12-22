/*
 * Soul AT32 lighting: a WS2812 LED chain whose layout comes from a saved
 * "light block", not from the build (src/soul_light.c).
 *
 * The program writes the light block on the keyboard (SCAN ops 13..19, see
 * docs/PROTOCOL.md). It says which pin carries the LED data, an optional pin
 * that switches the LED supply and how it is held, the LED count and colour
 * order, a brightness ceiling, the LED of each key and each LED's place
 * (QMK style x 0..224, y 0..64) and flags. With no light block every LED is
 * left dark and the lighting commands only store settings.
 *
 * Safety rules (enforced here, the program cannot override them):
 *  - The data pin and a push-pull power pin are driven only after they
 *    followed a ~1 us push-pull drive both ways (sw_drive_ok): a resistor may
 *    hold them, nothing stronger.
 *  - Neither may be a control or input pin of the saved key wiring (wiring
 *    block or SOULWIRE block), nor a pin the firmware never touches.
 *  - While the lights hold their pins, the key finders and the scan can't
 *    use them (sa_pin_usable, sw_hw_pin_usable).
 *  - A test frame never sends a channel above SL_TEST_MAX, nor more than
 *    SL_TEST_BUDGET over all lit LEDs; the saved block's max_brightness caps
 *    every channel of the normal lighting.
 *
 * The layout is FIXED (packed); the program writes the same bytes.
 *
 * The MadLions build (SOUL_LIGHT_CHIP) also drives an Awinic AW20216S matrix
 * LED driver on SPI3 (MAD Light 60 HE, MAD60 HE V2). Such a block has order
 * SL_ORDER_CHIP and a chip part (sl_chip_t) right behind it: the chip's other
 * pins, its current settings and the three registers of each LED. The same
 * safety rules hold for its select and clock pins.
 *
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version. See <https://www.gnu.org/licenses/>.
 */
#pragma once

#include <stdbool.h>
#include <stdint.h>

#include "soul_at32.h"

#define SL_MAGIC "SLIT"
#define SL_VERSION 1
// Most LEDs a light block can describe (also the build's RGB_NUM_LEDS)
#define SL_MAX_LEDS 128
// A test frame's channels are capped here (USB current), and the lit LEDs'
// channels together at SL_TEST_BUDGET (scaled down evenly past it): about
// 0.3 A with a WS2812 drawing ~20 mA per channel at 255
#define SL_TEST_MAX 64
#define SL_TEST_BUDGET 4000
// The matrix the matrix-walking effects (Digital Rain, Pixel Fractal) use,
// worked out from the LED points
#define SL_MATRIX_ROWS 6
#define SL_MATRIX_COLS 24

// The block's order byte: bit 0 the colour order (SL_ORDER_*), bit 1 the
// sender (SL_ORDER_BITBANG: the CPU times the bits on the pin instead of SPI2)
enum { SL_ORDER_GRB = 0, SL_ORDER_RGB = 1, SL_ORDER_BITBANG = 2 };
#define SL_ORDER_MAX 3
// Or, alone, bit 2: no WS2812 chain but an LED driver chip, whose chip part
// (sl_chip_t) follows the block (SL_CHIP builds)
#define SL_ORDER_CHIP 4
#if defined(SOUL_LIGHT_CHIP) || defined(SA_HOST_TEST)
#define SL_CHIP 1
#else
#define SL_CHIP 0
#endif

// The test (SCAN op 14) in[12] flags: bit 0 the bit-bang sender, bit 1 probe
// only (no frame: the data pin's level with its weak pull-up before and after
// the power pin)
#define SL_TF_BITBANG 1
#define SL_TF_PROBE 2
// in[13] settle: ms between the power pin and the first frame (0 = default)
#define SL_SETTLE_MS 50
#define SL_SETTLE_MAX 250
// A lit chain gets its frame again this often while a test shows and for
// SL_BOOT_RESEND_MS after the saved block lights (power-up, commit, test off),
// whose first frame waits SL_SETTLE_MS for the LED supply (without stalling)
#define SL_RESEND_MS 20
#define SL_BOOT_RESEND_MS 2000

// Bit-bang sender: WS2812 times (ns; WS2812B: T0H 0.4 / T1H 0.8 +-0.15 us,
// 1.25 us a bit) in core clock cycles, and the latch (low >= 280 us)
#define SL_BB_T0H_NS 350
#define SL_BB_T1H_NS 800
#define SL_BB_BIT_NS 1250
#define SL_BB_LATCH_US 300
#define SL_BB_CYC(ns, hz) \
  ((uint32_t)(((uint64_t)(hz) * (ns) + 500000000u) / 1000000000u))

typedef struct __attribute__((packed)) {
  char magic[4];          // "SLIT"
  uint8_t version;        // SL_VERSION
  uint8_t data_pin;       // pin id (SA_PIN); the LED data line
  uint8_t power_pin;      // pin that switches the LED supply, SA_NONE = none
  uint8_t power_mode;     // SA_MODE_PULL_UP 1, SA_MODE_PULL_DOWN 2,
                          // SA_MODE_LOW 4, SA_MODE_HIGH 5 (ignored with no
                          // power pin)
  uint8_t order;          // bit 0 SL_ORDER_RGB (else GRB), bit 1
                          // SL_ORDER_BITBANG (else SPI2)
  uint8_t count;          // LEDs on the chain, 1..SL_MAX_LEDS
  uint8_t max_brightness; // ceiling for every channel (0..255)
  uint8_t key_led[SA_MAX_KEYS];     // LED of each key (Soul key index), SA_NONE
  uint8_t point[SL_MAX_LEDS][2];    // x 0..224, y 0..64 (LEDs < count)
  uint8_t flags[SL_MAX_LEDS];       // QMK LED flags (1 = modifier)
  uint32_t check;                   // FNV-1a (sa_fnv1a) of everything above
} sl_block_t;

_Static_assert(sizeof(sl_block_t) ==
                   11 + SA_MAX_KEYS + SL_MAX_LEDS * 2 + SL_MAX_LEDS + 4,
               "sl_block_t layout changed: update the program and PROTOCOL.md");
_Static_assert(sizeof(sl_block_t) <= SA_PAGE_SIZE, "light block fits one page");

// The chip part, at offset sizeof(sl_block_t) of the light page. The block's
// data_pin is the chip's data in (MOSI), its power_pin the chip's enable.
#define SL_CHIP_MAGIC "SLCH"
#define SL_CHIP_AW20216S 1
// AW20216S: 12 switch lines x 18 current sinks, one register each
#define SL_CHIP_REGS 216
typedef struct __attribute__((packed)) {
  char magic[4];                 // "SLCH"
  uint8_t kind;                  // SL_CHIP_AW20216S
  uint8_t cs_pin;                // chip select (active low)
  uint8_t sck_pin;               // SPI clock
  uint8_t miso_pin;              // the chip's data out, SA_NONE = not wired
  uint8_t global_current;        // register GCCR: all LEDs' current
  uint8_t scaling;               // the current scaling of every LED register
  uint8_t spare[2];              // 0
  uint8_t reg[SL_MAX_LEDS][3];   // r, g, b register of each LED (< count)
  uint32_t check;                // FNV-1a (sa_fnv1a) of the part above
} sl_chip_t;
_Static_assert(sizeof(sl_chip_t) == 16 + SL_MAX_LEDS * 3,
               "sl_chip_t layout changed: update the program and PROTOCOL.md");

// What the light page holds
typedef struct __attribute__((packed)) {
  sl_block_t b;
#if SL_CHIP
  sl_chip_t c; // only read when b.order is SL_ORDER_CHIP
#endif
} sl_page_t;
_Static_assert(sizeof(sl_page_t) <= SA_PAGE_SIZE, "light page fits one page");

// Reasons (SCAN op 17 commit, op 13 info [11])
enum {
  SL_OK = 0,
  SL_E_MAGIC = 1,        // magic or version
  SL_E_FIELDS = 2,       // count, order (> 3) or power mode out of range
  SL_E_KEYS = 3,         // a key's LED is past the count
  SL_E_POINTS = 4,       // an LED's place is outside x 0..224, y 0..64
  SL_E_CHECK = 5,        // check word
  SL_E_DATA_PIN = 6,     // the data pin is not usable, or not one this build
                         // can send on (PA10, SPI2)
  SL_E_POWER_PIN = 7,    // the power pin is not usable or is the data pin
  SL_E_WIRING = 8,       // a pin belongs to the saved key wiring
  SL_E_DATA_DRIVE = 9,   // the data pin did not follow the drive check
  SL_E_POWER_DRIVE = 10, // a push-pull power pin did not follow it
  SL_E_FLASH = 11,       // erase, write or read back failed
  SL_E_BUSY = 12,        // the key finder is running
  SL_E_NO_PAGE = 13,     // this build has no light page
  SL_E_CHIP = 14,        // the chip part: magic, kind, a register or its check
  SL_E_CHIP_DRIVE = 15,  // the chip's select or clock pin did not follow the
                         // drive check
};

// Light state (SCAN op 13 info [10])
enum {
  SL_ST_NONE = 0,    // no light block saved: dark
  SL_ST_LIT = 1,     // lit from the saved block
  SL_ST_TEST = 2,    // a test frame is showing (normal lighting paused)
  SL_ST_UNUSED = 3,  // the saved block is fine but its pins failed ([11])
  SL_ST_DAMAGED = 4, // the light page holds something that is not a block
};

// The SCAN ops: in[1] = SL_SCAN_OP + light op (0 info .. 6 forget)
#define SL_SCAN_OP 13
#define SL_NUM_OPS 7

// Light command: op 0..6 (in[1] - SL_SCAN_OP); false = refused (0xFF)
bool sl_command(uint8_t op, const uint8_t *in, uint8_t *out);
// The lights hold this pin (data or power), so nothing else may use it
bool sl_pin_owned(uint8_t pin);
// Load the saved block and light it (also from rgb_driver_init)
void sl_init(void);
#if defined(SA_HOST_TEST)
void sl_test_reset(void);
#endif
// The block in the light page if it is complete and undamaged
const sl_block_t *sl_block_written(void);
uint8_t sl_block_validate(const sl_block_t *b);
// The whole light page: the block, and its chip part when it asks for one
uint8_t sl_page_validate(const sl_page_t *p);

// Runtime layout for src/rgb.c (RGB_RUNTIME_LAYOUT): LEDs the effects draw
// (0 = none), the brightness ceiling, LED places / flags / key LEDs, the
// matrix, and a number that changes whenever the layout does
extern uint8_t sl_rt_count, sl_rt_max;
extern const uint8_t (*sl_rt_point)[2];
extern const uint8_t *sl_rt_flag, *sl_rt_key_led;
extern uint8_t sl_rt_matrix[SL_MATRIX_ROWS][SL_MATRIX_COLS];
extern uint8_t sl_rt_gen;

// The LED driver (include/rgb.h), on the light block's chain
void rgb_driver_init(void);
void rgb_driver_set(uint8_t led, uint8_t r, uint8_t g, uint8_t b);
void rgb_driver_flush(void);

//--------------------------------------------------------------------+
// What the chip provides (src/hardware/at32f405xx/soul_at32_hw.c; the PC
// tests have a pretend LED chain)
//--------------------------------------------------------------------+

// The LED output can run on this pin (AT32F405: PA10 only, SPI2 MOSI)
bool sl_hw_pin_supported(uint8_t pin);
// The pin becomes the LED output, idle low: SPI2 + DMA (mux 5), or with
// bitbang a plain push-pull output the CPU times (mux off)
void sl_hw_start(uint8_t pin, bool bitbang);
// Stop the output; the pin gets its weak pull-down (idle low)
void sl_hw_stop(uint8_t pin);
// A frame is still going out
bool sl_hw_busy(void);
// Send n bytes, each one WS2812 bit (0xC0 = 0, 0xF0 = 1, 0x00 = low). The
// bit-bang sender sends the bits up to the first 0x00 with interrupts off,
// then holds the line low SL_BB_LATCH_US (returns when done).
void sl_hw_send(const uint8_t *bytes, uint32_t n);
#if SL_CHIP
// The LED driver chip's SPI can run on these pins (AT32F405: SPI3 on PC10
// clock, PC12 out, PC11 in or none; any select pin)
bool sl_hw_chip_supported(uint8_t mosi, uint8_t sck, uint8_t miso);
// SPI3 + DMA take the pins, the select pin high. sl_hw_send then sends one
// message (select low for its whole length); sl_hw_stop lets all go.
void sl_hw_chip_start(uint8_t mosi, uint8_t sck, uint8_t miso, uint8_t cs);
// Send n bytes and read one back, waiting for it (0xFF without a data out)
uint8_t sl_hw_chip_read(const uint8_t *bytes, uint32_t n);
#endif
// Milliseconds since power-up
uint32_t sl_hw_ms(void);
// The light page (NULL: none in this build)
const uint8_t *sl_hw_page(void);
bool sl_hw_page_erase(void);
bool sl_hw_page_write(const void *data, uint32_t len);
