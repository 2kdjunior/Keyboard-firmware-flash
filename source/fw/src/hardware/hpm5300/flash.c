/*
 * HPM5300 flash: the 1 MB in the package, written through the chip ROM's
 * own XPI NOR driver (hpm_romapi.h). The flash is set up from the option
 * block the ROM booted with (0x80000400), so it is driven exactly as at
 * boot.
 *
 * While the flash is erased or written the program can't run from it: the
 * functions that do it live in RAM (.fast) and keep interrupts off (the
 * USB interrupt path runs from flash).
 *
 * Soul only ever writes its own sectors: the wiring and SOULWIRE pages and
 * the settings above them (linker script). Never the option block, the
 * boot header or the program.
 *
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version. See <https://www.gnu.org/licenses/>.
 */
#include "hardware/hardware.h"

#include "hpm_common.h"
#include "hpm_csr_drv.h"
#include "hpm_interrupt.h"
#include "hpm_romapi.h"
#include "hpm_soc.h"

#define FLASH_BASE 0x80000000u

extern const uint8_t _sa_page[];
#define FLASH_FIRST_OWN ((uint32_t)_sa_page - FLASH_BASE)

static xpi_nor_config_t flash_cfg;
static bool flash_ready;

void flash_init(void) {
  xpi_nor_config_option_t opt;
  memcpy(&opt, (const void *)(FLASH_BASE + 0x400), sizeof(opt));
  if (opt.header.tag != XPI_NOR_CFG_OPTION_TAG)
    return;
  const uint32_t mstatus = disable_global_irq(CSR_MSTATUS_MIE_MASK);
  flash_ready = rom_xpi_nor_get_config(HPM_XPI0, &flash_cfg, &opt) == status_success;
  restore_global_irq(mstatus);
}

__attribute__((noinline)) ATTR_RAMFUNC static bool flash_erase_raw(uint32_t offset) {
  const uint32_t mstatus = disable_global_irq(CSR_MSTATUS_MIE_MASK);
  const hpm_stat_t st =
      rom_xpi_nor_erase_sector(HPM_XPI0, xpi_xfer_channel_auto, &flash_cfg, offset);
  restore_global_irq(mstatus);
  return st == status_success;
}

__attribute__((noinline)) ATTR_RAMFUNC static bool flash_program_raw(uint32_t offset, const uint32_t *src,
                                           uint32_t bytes) {
  const uint32_t mstatus = disable_global_irq(CSR_MSTATUS_MIE_MASK);
  const hpm_stat_t st = rom_xpi_nor_program(HPM_XPI0, xpi_xfer_channel_auto,
                                            &flash_cfg, src, offset, bytes);
  restore_global_irq(mstatus);
  return st == status_success;
}

bool flash_erase(uint32_t sector) {
  if (!flash_ready || sector >= FLASH_NUM_SECTORS ||
      sector * FLASH_SECTOR_SIZE < FLASH_FIRST_OWN)
    return false;
  return flash_erase_raw(sector * FLASH_SECTOR_SIZE);
}

bool flash_read(uint32_t addr, void *buf, uint32_t len) {
  if (addr > FLASH_SIZE || len > (FLASH_SIZE - addr) / 4)
    return false;
  memcpy(buf, (const void *)(FLASH_BASE + addr), len * 4);
  return true;
}

bool flash_write(uint32_t addr, const void *buf, uint32_t len) {
  if (!flash_ready || addr > FLASH_SIZE || len > (FLASH_SIZE - addr) / 4 ||
      addr < FLASH_FIRST_OWN || (addr & 3))
    return false;
  // The ROM reads the source while the flash is busy: it must be in RAM.
  // Copied through a RAM buffer in chunks, never across a 256-byte page.
  static uint32_t chunk[64];
  const uint8_t *src = buf;
  uint32_t bytes = len * 4;
  while (bytes) {
    uint32_t n = 256u - (addr & 255u);
    if (n > bytes)
      n = bytes;
    memcpy(chunk, src, n);
    if (!flash_program_raw(addr, chunk, n))
      return false;
    addr += n;
    src += n;
    bytes -= n;
  }
  return true;
}
