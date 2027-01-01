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

#include "wear_leveling.h"

#include "crc32.h"
#include "hardware/hardware.h"

typedef enum {
  WL_STATUS_FAILED = 0,
  WL_STATUS_OK,
  // Same as WL_STATUS_OK, but the backing store was consolidated while
  // performing the operation
  WL_STATUS_CONSOLIDATED,
} wear_leveling_status_t;

// Reserve 4 bytes of CRC32 checksum for the consolidated data
#define WL_CRC_ADDR WL_VIRTUAL_SIZE
// The write log starts after the CRC32 checksum.
#define WL_LOG_START_ADDR (WL_CRC_ADDR + 4)

// Below this much free write log, the store is consolidated (the sector
// erased and rewritten, about a second with the keyboard stopped) the next
// time the keyboard is idle instead of in the middle of a game. 2.10: from
// half full (was 4 KB left), so a full log in the middle of play needs half
// the log written with no idle moment at all.
#if !defined(WL_CONSOLIDATE_SOON_BYTES)
#define WL_CONSOLIDATE_SOON_BYTES (WL_WRITE_LOG_SIZE / 2)
#endif
_Static_assert(WL_CONSOLIDATE_SOON_BYTES < WL_WRITE_LOG_SIZE,
               "WL_CONSOLIDATE_SOON_BYTES must be below the write log size");

// Transaction marks in the write log (wear_leveling_begin / _commit). Both
// read as an invalid entry (address and length all ones) in any layout, and
// neither is FLASH_EMPTY_VAL.
#define WL_MARK_BEGIN 0x42FFFFFFu
#define WL_MARK_COMMIT 0x43FFFFFFu

uint8_t wl_cache[WL_VIRTUAL_SIZE];

static uint32_t starting_sector;
static uint32_t base_address;
static uint32_t write_address;
// The log is nearly full: clean up (consolidate) once the keyboard is idle
static bool consolidate_pending;
// `write_address` while the log takes no more: it filled up, or a write to it
// failed (its slot may be half programmed). The cache then holds writes the
// flash does not, and every write goes to the cache only until a
// consolidation has put all of it in the flash.
#define WL_LOG_CLOSED WL_BACKING_STORE_SIZE
// Between wear_leveling_begin and wear_leveling_commit
static bool wl_open;

#if !defined(SOUL_LEAN)
__attribute__((weak)) bool wear_leveling_busy(void) { return false; }
#endif

/**
 * @brief Erase the flash memory used by the wear leveling module
 *
 * @return true if the erase was successful, false otherwise
 */
__attribute__((always_inline)) static inline bool
wear_leveling_flash_erase(void) {
  for (uint32_t i = starting_sector; i < FLASH_NUM_SECTORS; i++) {
    if (!flash_erase(i))
      return false;
  }

  return true;
}

__attribute__((always_inline)) static inline bool
wear_leveling_flash_read(uint32_t addr, void *buf, uint32_t len) {
  return flash_read(base_address + addr, buf, len);
}

__attribute__((always_inline)) static inline bool
wear_leveling_flash_write(uint32_t addr, const void *buf, uint32_t len) {
  return flash_write(base_address + addr, buf, len);
}

ROOM_COLD static void wear_leveling_clear_cache(void) {
  // Fill the cache with flash empty values
  uint32_t *wl_cache32 = (uint32_t *)wl_cache;
  for (uint32_t i = 0; i < WL_VIRTUAL_SIZE / 4; i++)
    wl_cache32[i] = FLASH_EMPTY_VAL;
  // Skip the 4 bytes reserved for the CRC32 checksum of the consolidated data.
  write_address = WL_LOG_START_ADDR;
}

/**
 * @brief Update the cache with the consolidated data
 *
 * This function clears the cache if the consolidated data is corrupted.
 *
 * @return Wear leveling status
 */
ROOM_COLD static wear_leveling_status_t wear_leveling_read_consolidated(void) {
  wear_leveling_status_t status = WL_STATUS_OK;

  // Read the consolidated data from flash
  if (!wear_leveling_flash_read(0, wl_cache, WL_VIRTUAL_SIZE / 4))
    status = WL_STATUS_FAILED;

  if (status != WL_STATUS_FAILED) {
    // Check the CRC32 checksum
    const uint32_t expected = crc32_compute(wl_cache, WL_VIRTUAL_SIZE, 0);
    uint32_t actual;

    if (!wear_leveling_flash_read(WL_CRC_ADDR, &actual, 1) ||
        actual != expected)
      status = WL_STATUS_FAILED;
  }

  if (status == WL_STATUS_FAILED)
    // Clear the cache if the consolidated data is corrupted
    wear_leveling_clear_cache();

  return status;
}

/**
 * @brief Consolidate the cache with the flash memory
 *
 * This function writes the cache to flash and updates the CRC32 checksum.
 * The flash memory must be erased before calling this function.
 *
 * @return Wear leveling status
 */
ROOM_COLD static wear_leveling_status_t wear_leveling_write_consolidated(void) {
  wear_leveling_status_t status = WL_STATUS_CONSOLIDATED;

  // Write the cache to flash
  if (!wear_leveling_flash_write(0, wl_cache, WL_VIRTUAL_SIZE / 4))
    status = WL_STATUS_FAILED;

  if (status != WL_STATUS_FAILED) {
    // Write the CRC32 checksum
    const uint32_t checksum = crc32_compute(wl_cache, WL_VIRTUAL_SIZE, 0);

    if (!wear_leveling_flash_write(WL_CRC_ADDR, &checksum, 1))
      status = WL_STATUS_FAILED;
  }

  return status;
}

ROOM_COLD static wear_leveling_status_t wear_leveling_consolidate_force(void) {
  // The cache holds everything, so a clean-up that was waiting is done too
  consolidate_pending = false;
  write_address = WL_LOG_CLOSED;
  if (!wear_leveling_flash_erase())
    return WL_STATUS_FAILED;

  const wear_leveling_status_t status = wear_leveling_write_consolidated();
  if (status != WL_STATUS_FAILED)
    write_address = WL_LOG_START_ADDR;

  return status;
}

/**
 * @brief The log is full, or a write to it failed: consolidate now, or while
 * the keyboard is busy put it off (the cache keeps the writes until the idle
 * clean-up). In the middle of a transaction it waits for the commit: the flash
 * never gets half of one.
 *
 * @return WL_STATUS_CONSOLIDATED either way (the cache has the bytes: stop
 * writing them to the log), or WL_STATUS_FAILED
 */
ROOM_COLD static wear_leveling_status_t wear_leveling_consolidate_full(void) {
  write_address = WL_LOG_CLOSED;
  if (wl_open)
    return WL_STATUS_CONSOLIDATED;
#if !defined(SOUL_LEAN)
  if (wear_leveling_busy()) {
    consolidate_pending = true;
    return WL_STATUS_CONSOLIDATED;
  }
#endif
  return wear_leveling_consolidate_force();
}

ROOM_COLD static wear_leveling_status_t
wear_leveling_consolidate_if_needed(void) {
  if (write_address + WL_LOG_ENTRY_SIZE > WL_BACKING_STORE_SIZE)
    // Consolidate the cache if the write log cannot take one more entry
    return wear_leveling_consolidate_full();

  if (write_address + WL_CONSOLIDATE_SOON_BYTES > WL_BACKING_STORE_SIZE)
    // Little room left: clean up the next time the keyboard is idle
    // (wear_leveling_task), small writes still go in the log until then
    consolidate_pending = true;

  return WL_STATUS_OK;
}

typedef struct {
  // Address after the last good word of the log
  uint32_t end;
  // Address of a transaction mark that was never committed, 0 = none
  uint32_t open_begin;
  // The log ends in a bad or torn entry
  bool bad;
} wear_leveling_scan_t;

/**
 * @brief Walk the write log
 *
 * Entries are applied to the cache (when `apply`) up to `stop`. A torn entry
 * (power lost between its payload word and its header word: an empty header
 * slot with a programmed word after it) or an invalid one ends the walk and
 * marks the log bad. Transaction marks are not data: `open_begin` is the first
 * WL_MARK_BEGIN with no WL_MARK_COMMIT after it.
 *
 * @return What was found
 */
ROOM_COLD static wear_leveling_scan_t wear_leveling_scan(uint32_t stop,
                                                         bool apply) {
  wear_leveling_scan_t scan = {.end = WL_LOG_START_ADDR};
  uint32_t addr = WL_LOG_START_ADDR;

  while (addr < WL_BACKING_STORE_SIZE && addr < stop) {
    uint32_t value;

    if (!wear_leveling_flash_read(addr, &value, 1)) {
      scan.bad = true;
      break;
    }
    if (value == FLASH_EMPTY_VAL) {
      // A header is never all ones, so this is the end of the log, unless a
      // payload word was programmed after it and the header never was
      uint32_t next = FLASH_EMPTY_VAL;
      if (addr + 4 < WL_BACKING_STORE_SIZE &&
          (!wear_leveling_flash_read(addr + 4, &next, 1) ||
           next != FLASH_EMPTY_VAL))
        scan.bad = true;
      break;
    }
    if (value == WL_MARK_BEGIN || value == WL_MARK_COMMIT) {
      if (value == WL_MARK_COMMIT)
        scan.open_begin = 0;
      else if (scan.open_begin == 0)
        scan.open_begin = addr;
      addr += 4;
      continue;
    }

    wl_log_entry_t entry;
    entry.raw[0] = value;

    if (entry.fields.len == 0 || entry.fields.len > WL_MAX_BYTES_PER_ENTRY ||
        (uint32_t)entry.fields.addr + entry.fields.len > WL_VIRTUAL_SIZE) {
      // The entry is invalid
      scan.bad = true;
      break;
    }

    if (entry.fields.len > 2) {
      // More data in the second word
      if (addr + 8 > WL_BACKING_STORE_SIZE ||
          !wear_leveling_flash_read(addr + 4, &entry.raw[1], 1)) {
        scan.bad = true;
        break;
      }
      addr += 4;
    }
    addr += 4;

    // Update the cache with the entry
    if (apply)
      memcpy(wl_cache + entry.fields.addr, entry.fields.data,
             WL_FIRST_WORD_BYTES == 1 && entry.fields.len == 2
                 ? 1
                 : entry.fields.len);
  }

  scan.end = addr;
  return scan;
}

/**
 * @brief Replay the write log
 *
 * This function replays the write log to update the cache with the latest
 * changes. The cache must be consolidated before calling this function. A
 * transaction that was never committed is left out (the cache keeps what was
 * there before it), and a log that ends in a bad or torn entry is replayed up
 * to it; either way the store is then consolidated, which clears the log.
 *
 * @return Wear leveling status
 */
ROOM_COLD static wear_leveling_status_t wear_leveling_replay_log(void) {
  const wear_leveling_scan_t scan =
      wear_leveling_scan(WL_BACKING_STORE_SIZE, false);
  wear_leveling_scan(scan.open_begin ? scan.open_begin : scan.end, true);

  write_address = scan.end;
  if (scan.bad || scan.open_begin)
    // Stick with the cache as replayed
    return wear_leveling_consolidate_force();
  // Otherwise, we consolidate the cache if needed
  return wear_leveling_consolidate_if_needed();
}

/**
 * @brief Append one entry (one or two words) to the write log
 *
 * The payload word goes in before the header word, so a power loss in
 * between leaves an empty header slot (seen as torn at the next start)
 * instead of a valid header in front of an empty payload.
 *
 * @return Wear leveling status
 */
ROOM_COLD static wear_leveling_status_t
wear_leveling_append(const wl_log_entry_t *entry, uint32_t words) {
  if (write_address + words * 4 > WL_BACKING_STORE_SIZE ||
      (words == 2 &&
       !wear_leveling_flash_write(write_address + 4, &entry->raw[1], 1)) ||
      !wear_leveling_flash_write(write_address, &entry->raw[0], 1))
    // The log is full or failed: the cache already holds the new bytes
    return wear_leveling_consolidate_full();
  write_address += words * 4;

  return wear_leveling_consolidate_if_needed();
}

ROOM_COLD static wear_leveling_status_t
wear_leveling_write_raw(uint32_t addr, const void *buf, uint32_t len) {
  const uint8_t *buf8 = buf;

  while (len > 0) {
    uint32_t write_len = M_MIN(len, WL_MAX_BYTES_PER_ENTRY);
    if (WL_FIRST_WORD_BYTES == 1 && write_len == 2)
      // See WL_FIRST_WORD_BYTES: 1 + 1 instead
      write_len = 1;
    wl_log_entry_t entry = {0};

    entry.fields.addr = addr;
    entry.fields.len = write_len;
    memcpy(entry.fields.data, buf8, write_len);

    const wear_leveling_status_t status =
        wear_leveling_append(&entry, write_len > 2 ? 2 : 1);
    if (status != WL_STATUS_OK)
      // If we consolidate the cache, the changes have been applied to the
      // consolidated data so no need to continue the write operation.
      return status;

    addr += write_len;
    buf8 += write_len;
    len -= write_len;
  }

  return WL_STATUS_OK;
}

#if defined(WL_LEGACY_VIRTUAL_SIZE)
_Static_assert(WL_LEGACY_VIRTUAL_SIZE <= 8192 && WL_VIRTUAL_SIZE > 8192,
               "The legacy layout is the one up to 8 KB, with 6-byte entries");

/**
 * @brief Read the store an older build left with a smaller virtual size
 *
 * Its CRC sits right after its data and its log entries hold up to 6 bytes
 * (13-bit address, 3-bit length), so the current layout sees a bad CRC. The
 * caller writes what this reads back in the current layout, once.
 *
 * @return Whether the legacy store was there (CRC good)
 */
ROOM_COLD static bool wear_leveling_read_legacy(void) {
  wear_leveling_clear_cache();
  uint32_t crc;
  if (!wear_leveling_flash_read(0, wl_cache, WL_LEGACY_VIRTUAL_SIZE / 4) ||
      !wear_leveling_flash_read(WL_LEGACY_VIRTUAL_SIZE, &crc, 1) ||
      crc != crc32_compute(wl_cache, WL_LEGACY_VIRTUAL_SIZE, 0)) {
    wear_leveling_clear_cache();
    return false;
  }

  // Replay its log; a bad entry ends it (as the current replay does)
  uint32_t addr = WL_LEGACY_VIRTUAL_SIZE + 4;
  while (addr < WL_LEGACY_VIRTUAL_SIZE + WL_WRITE_LOG_SIZE) {
    uint32_t raw[2];
    if (!wear_leveling_flash_read(addr, &raw[0], 1) ||
        raw[0] == FLASH_EMPTY_VAL)
      break;
    addr += 4;
    const uint32_t entry_addr = raw[0] & 0x1FFF;
    const uint32_t entry_len = (raw[0] >> 13) & 0x7;
    if (entry_len == 0 || entry_len > 6 ||
        entry_addr + entry_len > WL_LEGACY_VIRTUAL_SIZE)
      break;
    if (entry_len > 2) {
      if (!wear_leveling_flash_read(addr, &raw[1], 1))
        break;
      addr += 4;
    }
    memcpy(wl_cache + entry_addr, (const uint8_t *)raw + 2, entry_len);
  }
  return true;
}
#endif

ROOM_COLD void wear_leveling_init(void) {
  // Find the first sector from the end of the flash that is large enough to
  // hold the backing store
  uint32_t reserved_size = 0;
  for (uint32_t i = FLASH_NUM_SECTORS; i-- > 0;) {
    reserved_size += flash_sector_size(i);
    if (reserved_size >= WL_BACKING_STORE_SIZE) {
      starting_sector = i;
      break;
    }
  }
  base_address = FLASH_SIZE - reserved_size;
  wear_leveling_clear_cache();

  wear_leveling_status_t status = wear_leveling_read_consolidated();
  if (status != WL_STATUS_FAILED)
    status = wear_leveling_replay_log();
#if defined(WL_LEGACY_VIRTUAL_SIZE)
  else if (wear_leveling_read_legacy())
    // Settings from an older build: rewritten in the current layout
    status = wear_leveling_consolidate_force();
#endif
  else
    // If the consolidated data is corrupted, we clear the virtual storage
    status = wear_leveling_erase();
  if (status != WL_STATUS_FAILED && consolidate_pending)
    // A clean-up was waiting when the keyboard went off: do it now, while it
    // starts up, where a second is not noticed (2.10)
    status = wear_leveling_consolidate_force();

  if (status == WL_STATUS_FAILED)
    board_error_handler();
}

ROOM_COLD bool wear_leveling_erase(void) {
  wear_leveling_clear_cache();

  return wear_leveling_consolidate_force() != WL_STATUS_FAILED;
}

bool wear_leveling_read(uint32_t addr, void *buf, uint32_t len) {
  if (addr > WL_VIRTUAL_SIZE || len > WL_VIRTUAL_SIZE - addr)
    return false;

  memcpy(buf, wl_cache + addr, len);

  return true;
}

ROOM_COLD bool wear_leveling_write(uint32_t addr, const void *buf,
                                   uint32_t len) {
  if (addr > WL_VIRTUAL_SIZE || len > WL_VIRTUAL_SIZE - addr)
    return false;

  const uint8_t *buf8 = buf;

  // Trim the start and end of the buffer
  while (len > 0 && *buf8 == wl_cache[addr]) {
    buf8++;
    addr++;
    len--;
  }
  while (len > 0 && buf8[len - 1] == wl_cache[addr + len - 1])
    len--;

  // Update the cache first so if the cache is consolidated, we don't need to
  // continue the write operation
  memcpy(wl_cache + addr, buf8, len);

  wear_leveling_status_t status = wear_leveling_write_raw(addr, buf8, len);
  // (Also with nothing new to write: the retry of a write that failed finds
  // its bytes in the cache, not in the flash, and has to save them)
  if (status == WL_STATUS_OK)
    status = wear_leveling_consolidate_if_needed();

  return status != WL_STATUS_FAILED;
}

void wear_leveling_task(bool idle) {
  // Failed: the settings in the cache stay in use, and the next write tries
  // again (a keyboard that stops here would lose them for sure)
  if (consolidate_pending && idle)
    wear_leveling_consolidate_force();
}

// Put a transaction mark in the log, or close the log if it does not go in
ROOM_COLD static void wear_leveling_mark(uint32_t mark) {
  if (write_address != WL_LOG_CLOSED &&
      wear_leveling_flash_write(write_address, &mark, 1))
    write_address += 4;
  else
    write_address = WL_LOG_CLOSED;
}

ROOM_COLD bool wear_leveling_begin(uint32_t len) {
  // Room for the whole transaction, so that it is never cut by a
  // consolidation (which would keep only the part written so far)
  const uint32_t words =
      (len + WL_MAX_BYTES_PER_ENTRY - 1) / WL_MAX_BYTES_PER_ENTRY * 2 + 2;
  if (words * 4 > WL_WRITE_LOG_SIZE - 4 - WL_LOG_ENTRY_SIZE)
    return false;
  if (write_address + words * 4 + WL_LOG_ENTRY_SIZE > WL_BACKING_STORE_SIZE)
    wear_leveling_consolidate_full();

  // (Log closed: the whole transaction stays in the cache, and the commit or
  // the next consolidation puts it in the flash at once)
  wear_leveling_mark(WL_MARK_BEGIN);
  wl_open = true;
  return true;
}

ROOM_COLD bool wear_leveling_commit(void) {
  wl_open = false;
  wear_leveling_mark(WL_MARK_COMMIT);
  return wear_leveling_consolidate_if_needed() != WL_STATUS_FAILED;
}
