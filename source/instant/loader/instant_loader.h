/*
 * Soul Instant 68: the talker writes the readers' program over their debug wires.
 * GPL-3.0-or-later.
 *
 * Call instant_loader_run() with the readers that are silent or run the wrong build. It halts each one under reset,
 * compares its flash with the program carried here, writes only what differs, checks it and lets all readers start again.
 * The start-up table is rubbed out first and written last, so a reader whose writing was cut short never
 * starts half a program: it stays silent and is written again next time.
 *
 * It blocks: about 0.1 s of clocking for every KB of program, so about 0.6 s for each reader that has to be written (5 KB). Nothing in it can wait for ever.
 * RRST is one wire to all three readers, so readers outside the mask restart too; their flash is not touched.
 */
#pragma once
#include <stdbool.h>
#include <stdint.h>

#define INSTANT_LOADER_READERS 3
#define INSTANT_LOADER_ATTEMPTS 3 /* tries per reader and run, each with a slower clock */

typedef enum {
  INSTANT_LOADER_IDLE = 0,  /* not asked for since power-up */
  INSTANT_LOADER_BUSY = 1,
  INSTANT_LOADER_SAME = 2,  /* already held this program: nothing written */
  INSTANT_LOADER_WRITTEN = 3,
  INSTANT_LOADER_FAILED = 4,
} instant_loader_status_t;

typedef enum {
  INSTANT_LOADER_OK = 0,
  INSTANT_LOADER_ERR_NO_ANSWER = 1,  /* nothing on the debug wires: no power, open joint, short on RSWDIO */
  INSTANT_LOADER_ERR_LINK = 2,       /* answers, but the wires are unreliable */
  INSTANT_LOADER_ERR_POWERUP = 3,    /* debug part would not switch on */
  INSTANT_LOADER_ERR_NOT_HALTED = 4, /* did not stop at the reset vector (RRST wire?) */
  INSTANT_LOADER_ERR_WRONG_CHIP = 5, /* not an STM32G431; detail = the ID word */
  INSTANT_LOADER_ERR_FLASH_SIZE = 6, /* program bigger than the chip; detail = KB */
  INSTANT_LOADER_ERR_LOCKED = 7,     /* locked for good (level 2); detail = FLASH_OPTR */
  INSTANT_LOADER_ERR_UNLOCK = 8,     /* flash would not unlock */
  INSTANT_LOADER_ERR_FLASH = 9,      /* flash reported an error; detail = FLASH_SR */
  INSTANT_LOADER_ERR_TIMEOUT = 10,   /* flash stayed busy */
  INSTANT_LOADER_ERR_VERIFY = 11,    /* read back different; detail = address */
  INSTANT_LOADER_ERR_OPTION = 12,    /* boot setting wrong and would not change; detail = FLASH_OPTR */
  INSTANT_LOADER_ERR_IMAGE = 13,     /* no usable program is carried */
} instant_loader_error_t;

/* bit 0 = reader 1, bit 1 = reader 2, bit 2 = reader 3. true: every reader in the mask now holds the program.
 * Readers are powered (S_EN) by this call if they were not, and all are running again when it returns. */
bool instant_loader_run(uint8_t reader_mask);

/* reader = 1..3 */
instant_loader_status_t instant_loader_status(uint8_t reader);
instant_loader_error_t instant_loader_error(uint8_t reader);
uint32_t instant_loader_detail(uint8_t reader);  /* see the error list */
uint8_t instant_loader_attempts(uint8_t reader); /* tries used in the last run */
uint8_t instant_loader_progress(uint8_t reader); /* 0..100 */
const char *instant_loader_error_text(instant_loader_error_t e);

/* Called at least every millisecond or so while the loader works: feed the watchdog here (and run USB if it is up).
 * Weak and empty by default. */
void instant_loader_idle_hook(void);

/* The readers' program and its build number, as sent in frame slot 23 (instant_image.c) */
extern const uint8_t instant_reader_image[];
extern const uint32_t instant_reader_image_size;
extern const uint32_t instant_reader_image_build;
