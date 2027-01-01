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

#include "hardware/hardware.h"

#include "stm32f4xx_hal.h"

// Only the wear leveling sectors at the end of flash may ever be erased or
// written. Below them are this firmware, the stock firmware's settings
// (sectors 1-3) and the vendor bootloader (sector 0), which has no backup.

void flash_init(void) {}

/**
 * @brief Get the offset of a sector from the start of flash
 *
 * @param sector Sector index
 *
 * @return Offset in bytes
 */
static uint32_t flash_sector_offset(uint32_t sector) {
  uint32_t offset = 0;
  for (uint32_t i = 0; i < sector; i++)
    offset += flash_sector_size(i);
  return offset;
}

// Longest IWDG timeout: LSI / 256, 4095 counts (about 32 s at 32 kHz, 22 s at
// the fastest LSI the datasheet allows)
#define FLASH_IWDG_PR_LONGEST 6
#define FLASH_IWDG_RLR_LONGEST 0xFFF

/**
 * @brief Set the watchdog's prescaler and reload value, and refresh it
 *
 * The values cross into the LSI clock domain (IWDG_SR busy for up to 5 LSI
 * periods, about 0.2 ms). The wait is bounded, so a watchdog that is not
 * running (LSI off, SR never clears) cannot hang the firmware.
 *
 * @return None
 */
static void flash_watchdog_set(uint32_t pr, uint32_t rlr) {
  IWDG->KR = 0xAAAA;
  for (uint32_t i = 0; IWDG->SR && i < 200000; i++)
    ;
  IWDG->KR = 0x5555;
  IWDG->PR = pr;
  IWDG->RLR = rlr;
  for (uint32_t i = 0; IWDG->SR && i < 200000; i++)
    ;
  IWDG->KR = 0xAAAA;
}

bool flash_erase(uint32_t sector) {
  if (sector >= FLASH_NUM_SECTORS || flash_sector_offset(sector) < WL_BASE_ADDRESS)
    return false;

  FLASH_EraseInitTypeDef erase = {0};
  uint32_t error = 0;
  bool success = true;

  // Erasing a 128 KB sector takes 1-2 s (4 s at most), longer than the
  // rescue watchdog (BOARD_RESCUE_WATCHDOG_MS, about 2 s), and the code runs
  // from this flash bank, so nothing can refresh the watchdog until the
  // erase is over. A watchdog reset here would land in the MadLions updater
  // (BOARD_RESCUE_ON_WATCHDOG). Stretch it to its longest for the erase.
  flash_watchdog_set(FLASH_IWDG_PR_LONGEST, FLASH_IWDG_RLR_LONGEST);

  HAL_FLASH_Unlock();
  erase.TypeErase = FLASH_TYPEERASE_SECTORS;
  erase.Banks = FLASH_BANK_1;
  erase.Sector = sector;
  erase.NbSectors = 1;
  erase.VoltageRange = FLASH_VOLTAGE_RANGE_3;
  success = (HAL_FLASHEx_Erase(&erase, &error) == HAL_OK);
  HAL_FLASH_Lock();

  // Back to the rescue timeout (LSI / 32, about 1 ms per count, as
  // board_rescue_init sets it)
  flash_watchdog_set(3, BOARD_RESCUE_WATCHDOG_MS);

  return success;
}

bool flash_read(uint32_t addr, void *buf, uint32_t len) {
  if (addr > FLASH_SIZE || len > (FLASH_SIZE - addr) / 4)
    return false;

  memcpy(buf, (void *)(FLASH_BASE + addr), len * 4);

  return true;
}

bool flash_write(uint32_t addr, const void *buf, uint32_t len) {
  if (addr < WL_BASE_ADDRESS || addr > FLASH_SIZE ||
      len > (FLASH_SIZE - addr) / 4)
    return false;

  const uint32_t *buf32 = buf;

  HAL_FLASH_Unlock();
  for (uint32_t i = 0; i < len; i++) {
    if (HAL_FLASH_Program(FLASH_TYPEPROGRAM_WORD, FLASH_BASE + addr + i * 4,
                          buf32[i]) != HAL_OK) {
      HAL_FLASH_Lock();
      return false;
    }
  }
  HAL_FLASH_Lock();

  return true;
}
