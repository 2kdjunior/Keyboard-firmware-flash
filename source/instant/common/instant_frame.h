/*
 * Soul Instant 68: the frame every reader processor streams to the talkers.
 * GPL-3.0-or-later. Plain C, no hardware: the readers, the talkers and the PC tests all use this file.
 *
 * One frame per reading lap (about 7.1 us): 16 bytes, SPI mode 0, MSB first, 21.25 MHz (6.0 us), CS low for the frame.
 *   byte 0      0xA0 | changed << 2 | reader number (1..3). changed: how many of the moving entries, from the first, are
 *               real movement (beyond the key's noise): 0, 1, 2 or 3, where 3 means three or four. The rest only repeat
 *               what was sent before. 0 = nothing moved: the talker need not look any further into this frame
 *   byte 1      counter, +1 per frame
 *   bytes 2-10  72 bits: four "moving" entries of 17 bits (5 bit input index, 12 bit reading), then the 4 bit slot pair p (0..11)
 *   bytes 11-13 24 bits: the readings of slots 2p and 2p+1
 *   bytes 14-15 CRC-16/CCITT-FALSE of bytes 0-13, high byte first
 * Moving entries are the four inputs whose reading differs most from what was last sent, largest first, so a moving key always goes
 * out in the very next frame; the slots walk through every input, so all of them are refreshed every 12 frames.
 * Slot 23 is not a key: it carries the reader's firmware build number (1..4095).
 * Input index = position in INSTANT_INPUTS (the ADC legs in this order on every reader):
 *   leg  5  6  8  9 10 11 12 13 14 17 18 19 20 21 22 23 24 25 26 33 34 36 37   ->  0..22
 * Reader 3 has no key on leg 17 (index 9) and sends 0 for it.
 * Readings: 12 bit, the raw way round (whatever the sensor's pin does), averaged over the last two laps.
 */
#pragma once
#include <stdbool.h>
#include <stdint.h>
#include <string.h>

#define INSTANT_READERS 3
#define INSTANT_INPUTS 23
#define INSTANT_SLOTS 24
#define INSTANT_FRAME_BYTES 16
#define INSTANT_MOVING 4
#define INSTANT_SLOT_BUILD 23

typedef struct {
  uint8_t reader;                       /* 1..3 */
  uint8_t changed;                      /* 0..3 (3 = three or four) */
  uint8_t counter;
  uint8_t moving_input[INSTANT_MOVING]; /* 0..22 */
  uint16_t moving_value[INSTANT_MOVING];
  uint8_t slot_pair;                    /* 0..11 */
  uint16_t slot_value[2];
} instant_frame_t;

static inline uint16_t instant_crc16(const uint8_t *p, uint32_t n) {
  uint16_t crc = 0xFFFF;
  while (n--) {
    uint8_t x = (uint8_t)(crc >> 8) ^ *p++;
    x ^= x >> 4;
    crc = (uint16_t)((crc << 8) ^ ((uint16_t)x << 12) ^ ((uint16_t)x << 5) ^ x);
  }
  return crc;
}

static inline void instant_frame_encode(const instant_frame_t *f, uint8_t out[INSTANT_FRAME_BYTES]) {
  uint64_t hi = 0; /* 68 bits of moving entries: hi holds the first 64 */
  uint32_t e[INSTANT_MOVING];
  for (int i = 0; i < INSTANT_MOVING; i++) e[i] = ((uint32_t)(f->moving_input[i] & 31u) << 12) | (f->moving_value[i] & 0xFFFu);
  hi = ((uint64_t)e[0] << 47) | ((uint64_t)e[1] << 30) | ((uint64_t)e[2] << 13) | (e[3] >> 4);
  out[0] = (uint8_t)(0xA0u | (f->changed & 3u) << 2 | (f->reader & 3u));
  out[1] = f->counter;
  for (int i = 0; i < 8; i++) out[2 + i] = (uint8_t)(hi >> (56 - 8 * i));
  out[10] = (uint8_t)((e[3] & 15u) << 4) | (f->slot_pair & 15u);
  out[11] = (uint8_t)(f->slot_value[0] >> 4);
  out[12] = (uint8_t)(((f->slot_value[0] & 15u) << 4) | ((f->slot_value[1] >> 8) & 15u));
  out[13] = (uint8_t)f->slot_value[1];
  uint16_t crc = instant_crc16(out, 14);
  out[14] = (uint8_t)(crc >> 8);
  out[15] = (uint8_t)crc;
}

/* false: not a good frame (wrong marker, reader, index or CRC); *f is then not to be used */
static inline bool instant_frame_decode(const uint8_t in[INSTANT_FRAME_BYTES], instant_frame_t *f) {
  if ((in[0] & 0xF0u) != 0xA0u || (in[0] & 3u) == 0) return false;
  if (instant_crc16(in, 14) != (uint16_t)((in[14] << 8) | in[15])) return false;
  uint64_t hi = 0;
  for (int i = 0; i < 8; i++) hi = (hi << 8) | in[2 + i];
  uint32_t e[INSTANT_MOVING] = {(uint32_t)(hi >> 47) & 0x1FFFFu, (uint32_t)(hi >> 30) & 0x1FFFFu, (uint32_t)(hi >> 13) & 0x1FFFFu,
                                (uint32_t)((hi & 0x1FFFu) << 4) | (in[10] >> 4)};
  f->reader = in[0] & 3u;
  f->changed = in[0] >> 2 & 3u;
  f->counter = in[1];
  for (int i = 0; i < INSTANT_MOVING; i++) {
    f->moving_input[i] = (uint8_t)(e[i] >> 12);
    f->moving_value[i] = e[i] & 0xFFFu;
    if (f->moving_input[i] >= INSTANT_INPUTS) return false;
  }
  f->slot_pair = in[10] & 15u;
  if (f->slot_pair >= INSTANT_SLOTS / 2) return false;
  f->slot_value[0] = (uint16_t)((in[11] << 4) | (in[12] >> 4));
  f->slot_value[1] = (uint16_t)(((in[12] & 15u) << 8) | in[13]);
  return true;
}
