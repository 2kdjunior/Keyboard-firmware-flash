/*
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version.
 *
 * This program is distributed in the hope that it will be useful, but WITHOUT
 * ANY WARRANTY; without even the implied warranty of MERCHANTABILITY or FITNESS
 * FOR A PARTICULAR PURPOSE. See the GNU General Public License for more
 * details.
 *
 * You should have received a copy of the GNU General Public License along with
 * this program. If not, see <https://www.gnu.org/licenses/>.
 */

// Nuvoton M480 flash (APROM, 4 KB pages) through the FMC ISP commands
// (hardware/m480/m480_fmc.h). Soul M480 only ever writes its own pages: the
// wiring block page, the SOULWIRE page and the settings above them, all in
// the first 256 KB. Never the program, never the LDROM, never a CONFIG word.

#include "hardware/hardware.h"

#include "m480_fmc.h"

_Static_assert(FLASH_SECTOR_SIZE == M480_PAGE_SIZE, "M480 pages are 4 KB");

// The wiring block page (linker script): the first page this firmware owns
extern const uint8_t _sa_page[];
#define FLASH_FIRST_OWN ((uint32_t)_sa_page - M480_APROM_BASE)

void flash_init(void) {}

bool flash_erase(uint32_t sector) {
  if (sector >= FLASH_NUM_SECTORS || sector * FLASH_SECTOR_SIZE < FLASH_FIRST_OWN)
    return false;
  return m480_isp(M480_ISP_PAGE_ERASE, M480_APROM_BASE + sector * FLASH_SECTOR_SIZE,
                  0, true, NULL);
}

bool flash_read(uint32_t addr, void *buf, uint32_t len) {
  if (addr > FLASH_SIZE || len > (FLASH_SIZE - addr) / 4)
    return false;

  memcpy(buf, (const void *)(M480_APROM_BASE + addr), len * 4);

  return true;
}

bool flash_write(uint32_t addr, const void *buf, uint32_t len) {
  if (addr > FLASH_SIZE || len > (FLASH_SIZE - addr) / 4 ||
      addr < FLASH_FIRST_OWN || (addr & 3))
    return false;

  const uint32_t *buf32 = buf;
  for (uint32_t i = 0; i < len; i++) {
    uint32_t w;
    memcpy(&w, &buf32[i], 4);
    if (!m480_isp(M480_ISP_PROGRAM, M480_APROM_BASE + addr + i * 4, w, true, NULL))
      return false;
  }

  return true;
}
