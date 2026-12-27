/*
 * The travel curve (fw/include/distance.h): with no switch picked it gives the
 * numbers of the old table for every rest and span; every curve only rises,
 * starts at 0, ends at 255, and is within 1 unit of the logarithm.
 *   make -C source/core test-travel
 */
#include <math.h>
#include <stdbool.h>
#include <stdint.h>
#include <stdio.h>
#include "../fw/include/distance.h"
#include "bench/distance_lut.h"

int main(void) {
  int bad = 0;
  const distance_curve_t d = distance_curve(0);
  for (uint32_t n = 0; n < 1024; n++)
    if (distance_at(d, n) != distance_lut[n])
      bad++, printf("n %u: %u, the table %u\n", n, distance_at(d, n), distance_lut[n]);
  double worst = 0;
  for (uint32_t k8 = 8; k8 < 256; k8++) {
    const distance_curve_t c = distance_curve(k8);
    int last = 0;
    for (uint32_t n = 0; n < 1024; n++) {
      const int u = distance_at(c, n);
      const double e = fabs(u - 255 * log1p(k8 / 8.0 * n / 1023) / log1p(k8 / 8.0));
      worst = e > worst ? e : worst;
      bad += u < last || (n == 0 && u) || (n == 1023 && u != 255);
      last = u;
    }
  }
  bad += worst > 0.6;
  // Whole readings
  for (uint32_t span = 30; span < 3000; span += 7)
    for (uint32_t a = 0; a <= span + 5; a++) {
      const int u = adc_to_distance((uint16_t)(1000 + a), 1000, (uint16_t)(1000 + span), d);
      const int w = a == 0 ? 0 : a >= span ? 255 : distance_lut[a * 1023 / span];
      bad += u != w;
    }
  printf("travel curve: %d wrong, at most %.2f units off the logarithm\n", bad, worst);
  return bad != 0;
}
