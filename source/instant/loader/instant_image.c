/* Puts the readers' program (reader/reader_image.h, made by "make" in reader/) under the loader's names. GPL-3.0-or-later. */
#define instant_reader_image reader_program
#include "../reader/reader_image.h"
#undef instant_reader_image
#include "instant_loader.h"
extern const uint8_t instant_reader_image[INSTANT_READER_IMAGE_BYTES] __attribute__((alias("reader_program")));
const uint32_t instant_reader_image_size = INSTANT_READER_IMAGE_BYTES;
const uint32_t instant_reader_image_build = INSTANT_READER_IMAGE_BUILD;
