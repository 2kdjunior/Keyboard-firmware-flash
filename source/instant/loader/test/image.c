/* The tests' carried program: a changeable buffer under the loader's names. GPL-3.0-or-later. */
#include <stdint.h>
uint8_t carried_image[16 * 1024] __attribute__((aligned(4)));
extern const uint8_t instant_reader_image[16 * 1024] __attribute__((alias("carried_image")));
const uint32_t instant_reader_image_size = 9104;
