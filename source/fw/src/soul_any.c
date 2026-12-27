/*
 * The movable images' settings block and the maker's own way back into its
 * updater (include/soul_any.h, docs/ANY-CHIP.md).
 *
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version. See <https://www.gnu.org/licenses/>.
 */
#include "common.h"

#if defined(SOUL_ANY)

#include "soul_any.h"

extern const uint32_t g_pfnVectors[];
extern const uint8_t _soul_app_end[];

// The PC side fills this in (app/anyfw.mjs)
__attribute__((section(".soul_any"), used)) const soul_any_cfg_t soul_any_cfg = {
    .magic = {SOUL_ANY_MAGIC0, SOUL_ANY_MAGIC1},
    .size = sizeof(soul_any_cfg_t),
    .chip = SOUL_ANY_CHIP,
    .app = g_pfnVectors,
};

static bool way_page_blank(uint32_t page, uint32_t size, uint32_t but) {
  for (uint32_t a = page; a < page + size; a += 4)
    if (a != but && *(const volatile uint32_t *)a != SOUL_ANY_ERASED)
      return false;
  return true;
}

static void way_store(uint32_t addr, uint32_t value, uint32_t width) {
  if (width == 1)
    *(volatile uint8_t *)addr = (uint8_t)value;
  else if (width == 2)
    *(volatile uint16_t *)addr = (uint16_t)value;
  else
    *(volatile uint32_t *)addr = value;
}

void soul_any_way_out(void) {
  const volatile soul_any_cfg_t *c = SOUL_ANY_CFG;
  for (uint32_t i = 0; i < SOUL_ANY_WAYS; i++) {
    const uint32_t kind = c->way[i].kind, addr = c->way[i].addr;
    const uint32_t value = c->way[i].value;
    const uint32_t size = any_hw_page_size(addr);
    const uint32_t page = any_hw_page_start(addr);
    // Part of this program (or not flash at all: size 0)
    const bool ours = size && page + size > (uint32_t)g_pfnVectors &&
                      page < (uint32_t)_soul_app_end;
    switch (SOUL_WAY_KIND(kind)) {
    case SOUL_WAY_RAM:
      if (any_hw_is_ram(addr))
        way_store(addr, value, SOUL_WAY_WIDTH(kind));
      break;
    case SOUL_WAY_BACKUP:
      any_hw_backup_open();
      way_store(addr, value, SOUL_WAY_WIDTH(kind));
      break;
    case SOUL_WAY_FLASH:
      // As the stock firmware does: into an erased word. A page that holds
      // nothing but that word may be erased first; one with anything else in
      // it (it may be the maker's bootloader) is left alone.
      if (!size || ours || (addr & 3u))
        break;
      if (*(const volatile uint32_t *)addr == value)
        break;
      if (*(const volatile uint32_t *)addr != SOUL_ANY_ERASED) {
        if (!way_page_blank(page, size, addr) || !any_hw_flash_erase(page))
          break;
      }
      any_hw_flash_program(addr, value);
      break;
    case SOUL_WAY_ERASE:
      // Only a page above the program's start: never the bootloader's
      if (size && !ours && page >= (uint32_t)_soul_app_end)
        any_hw_flash_erase(page);
      break;
    case SOUL_WAY_SELF:
      any_hw_erase_self(any_hw_page_start((uint32_t)g_pfnVectors));
      break;
    default:
      break;
    }
  }
}

uint32_t soul_any_way_rom(void) {
  const volatile soul_any_cfg_t *c = SOUL_ANY_CFG;
  for (uint32_t i = 0; i < SOUL_ANY_WAYS; i++)
    if (SOUL_WAY_KIND(c->way[i].kind) == SOUL_WAY_JUMP)
      return c->way[i].addr;
  return 0;
}

void soul_any_way_clear(void) {
  const volatile soul_any_cfg_t *c = SOUL_ANY_CFG;
  for (uint32_t i = 0; i < SOUL_ANY_WAYS; i++) {
    const uint32_t addr = c->way[i].addr;
    if (SOUL_WAY_KIND(c->way[i].kind) != SOUL_WAY_RAM || !any_hw_is_ram(addr))
      continue;
    const uint32_t w = SOUL_WAY_WIDTH(c->way[i].kind);
    const uint32_t mask = w == 1 ? 0xFFu : w == 2 ? 0xFFFFu : 0xFFFFFFFFu;
    if ((*(volatile uint32_t *)(addr & ~3u) >> ((addr & 3u) * 8) & mask) ==
        (c->way[i].value & mask))
      way_store(addr, 0, w);
  }
}

#endif
