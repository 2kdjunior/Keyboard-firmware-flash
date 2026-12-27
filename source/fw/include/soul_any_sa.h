/*
 * The parts of the key finder's chip layer (soul_at32_hw.h) that are the same
 * on every chip of the movable Soul (docs/ANY-CHIP.md). Included once, by the
 * chip's soul_any_*_hw.c, which has sa_hw_pin_mode / _write / _read and
 * sa_hw_adc and says with any_pin_ok(pin) which pins there are.
 *
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version. See <https://www.gnu.org/licenses/>.
 */
#pragma once

static void any_spin(uint32_t us) {
  const uint32_t start = DWT->CYCCNT;
  while (DWT->CYCCNT - start < us * (F_CPU / 1000000))
    ;
}

void sa_hw_delay_us(uint32_t us) { any_spin(us); }

bool sa_hw_drive_test(uint8_t pin, bool level) {
  if (!any_pin_ok(pin))
    return false;
  // Interrupts off so the drive lasts about a microsecond, never longer
  const uint32_t primask = __get_PRIMASK();
  __disable_irq();
  sa_hw_pin_mode(pin, level ? SA_MODE_HIGH : SA_MODE_LOW);
  any_spin(1);
  const bool got = sa_hw_pin_read(pin);
  sa_hw_pin_mode(pin, SA_MODE_FLOAT);
  __set_PRIMASK(primask);
  return got == level;
}

// Same contract as the AT32 version (src/hardware/at32f405xx/soul_at32_hw.c)
uint8_t sa_hw_drive_sample(const uint8_t *pins, uint8_t npins, uint8_t levels,
                           uint32_t settle_us, const uint8_t *ch, uint8_t nch,
                           uint8_t samples, uint16_t *avg) {
  if (npins == 0 || npins > 4 || settle_us > 100 || samples == 0)
    return 0;
  for (uint8_t i = 0; i < npins; i++)
    if (!any_pin_ok(pins[i]))
      return 0;
  const uint8_t all = (uint8_t)((1u << npins) - 1);
  const uint32_t primask = __get_PRIMASK();
  __disable_irq();
  for (uint8_t i = 0; i < npins; i++)
    sa_hw_pin_mode(pins[i], (levels >> i) & 1 ? SA_MODE_HIGH : SA_MODE_LOW);
  any_spin(1);
  uint8_t ok = 0;
  for (uint8_t i = 0; i < npins; i++)
    if (sa_hw_pin_read(pins[i]) == (bool)((levels >> i) & 1))
      ok |= (uint8_t)(1u << i);
  if (ok == all) {
    any_spin(settle_us);
    for (uint8_t c = 0; c < nch; c++) {
      uint32_t sum = 0;
      for (uint8_t s = 0; s < samples; s++)
        sum += sa_hw_adc(ch[c]);
      avg[c] = (uint16_t)(sum / samples);
    }
    for (uint8_t i = 0; i < npins; i++)
      if (sa_hw_pin_read(pins[i]) != (bool)((levels >> i) & 1))
        ok &= (uint8_t)~(1u << i);
  }
  for (uint8_t i = 0; i < npins; i++)
    sa_hw_pin_mode(pins[i], SA_MODE_FLOAT);
  __set_PRIMASK(primask);
  return ok;
}

// As the AT32 version: keep USB (the finder's status command) and the
// watchdog going
void sa_hw_finder_poll(void) {
  static uint32_t last;
  any_hw_feed();
  const uint32_t now = DWT->CYCCNT;
  if (now - last < F_CPU / 1000)
    return;
  last = now;
  board_task();
  tud_task();
  command_task();
}

// As the AT32 version: defaults from the block just written
void sa_hw_after_commit(const sa_block_t *b) {
  eeconfig_reset();
  uint16_t travel = b->travel;
  if (travel < 120)
    travel = 120;
  if (travel > 3000)
    travel = 3000;
  const eeconfig_calibration_t cal = {
      .initial_rest_value = 4095,
      .initial_bottom_out_threshold = travel,
  };
  EECONFIG_WRITE(calibration, &cal);
#if defined(SOUL_SETTINGS_OFFSET)
  soul_reset();
#endif
}

#if defined(ANY_WIRE_ON_PAGES)
//--------------------------------------------------------------------+
// The wiring block and the SOULWIRE block: a page each, before the settings
//--------------------------------------------------------------------+

_Static_assert(SA_PAGE_SIZE <= ANY_PAGE, "the blocks fit");

const sa_block_t *sa_hw_page(void) { return (const sa_block_t *)SOUL_ANY_CFG->pages; }
const uint8_t *sa_hw_wire_page(void) { return (const uint8_t *)SOUL_ANY_CFG->pages + ANY_PAGE; }

static bool any_page_save(uint32_t page, const void *data, uint32_t len) {
  if (len > ANY_PAGE || !any_page_own(page) || !any_page_erase(page))
    return false;
  uint32_t w[16];
  const uint8_t *in = data;
  for (uint32_t i = 0; i < len; i += sizeof(w)) {
    const uint32_t n = M_MIN(len - i, (uint32_t)sizeof(w));
    memset(w, 0xFF, sizeof(w));
    memcpy(w, in + i, n);
    if (!any_page_program(page + i, w, (n + 3) / 4))
      return false;
  }
  return true;
}

// More keys than this build has room for: refused, so no key is silently dead
bool sa_hw_page_write(const void *data, uint32_t len) {
  if (len >= sizeof(sa_block_t) && ((const sa_block_t *)data)->num_keys > NUM_KEYS)
    return false;
  return any_page_save(SOUL_ANY_CFG->pages, data, len);
}
bool sa_hw_page_erase(void) { return any_page_save(SOUL_ANY_CFG->pages, 0, 0); }
bool sa_hw_wire_write(const void *data, uint32_t len) {
  return any_page_save(SOUL_ANY_CFG->pages + ANY_PAGE, data, len);
}
bool sa_hw_wire_erase(void) { return any_page_save(SOUL_ANY_CFG->pages + ANY_PAGE, 0, 0); }
#endif
