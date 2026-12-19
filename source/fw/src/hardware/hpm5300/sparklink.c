/*
 * Soul HPM behind the SparkLink XS117 bootloader: the safety net and the way
 * back into SparkLink's updater (see fw/hardware/hpm5300/sparklink.h for the
 * flash layout and the bootloader's rules, docs/SPARKLINK.md for the whole
 * route). Built only with SOUL_SPARKLINK (keyboard soul-hpm-sparklink).
 *
 * Why this is safe without opening the case:
 *  - SparkLink's bootloader is never written (Soul writes only the 4 KB
 *    header sector of the active bank, and its own pages at the top).
 *  - The backup bank at 0x80060000 holds the stock firmware: the stock
 *    firmware copies itself there when it is asked into the updater (the way
 *    Soul goes on), and Soul never writes it. Whenever the active bank is not
 *    valid at a start, the bootloader copies that backup back and starts it.
 *  - "Armed start": the first SPARK_PROBATION starts of a new program erase
 *    the header sector before anything else, and write it back only after
 *    USB has been set up for SPARK_COMMIT_MS. A start that crashes, hangs,
 *    resets or never gets USB working leaves the bank invalid, so the next
 *    power-up lands on the stock firmware (the bootloader restores it).
 *  - Any CPU exception (startup.c) and "update mode" write the bootloader's
 *    own update marker, so the keyboard comes up in SparkLink's updater.
 *
 * What it never does: write below 0x80020000 or at/after 0x80021000 (except
 * Soul's own pages, through flash.c), write the backup bank, the stock
 * settings, OTP or anything that protects the flash.
 *
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version. See <https://www.gnu.org/licenses/>.
 */
#include "hardware/hardware.h"

#if defined(SOUL_SPARKLINK)
#include "sparklink.h"
#include "tusb.h"

#include "hpm_common.h"
#include "hpm_csr_drv.h"
#include "hpm_interrupt.h"
#include "hpm_romapi.h"
#include "hpm_soc.h"

// The program's info block at offset 0x40 (linker: .spark_info)
__attribute__((section(".spark_info"), used))
const uint32_t spark_info[8] = {SPARK_INFO_TAG0, SPARK_INFO_TAG1, SPARK_APP,
                                SOUL_VENDOR_SPARKLINK, 1, SPARK_BANK,
                                SPARK_BANK_SIZE, SPARK_BACKUP};

volatile spark_status_t spark_status;

#define HDR_SECTOR (SPARK_BANK - SPARK_FLASH)

static xpi_nor_config_t spark_cfg;
static bool spark_cfg_ok;
static uint32_t spark_hdr[5];
static uint32_t spark_good;
static uint32_t spark_mount_at;
// Source buffers for the ROM's program call: RAM, never the flash itself
static uint32_t spark_buf[2 + SPARK_SLOTS];

static inline uint32_t rd32(uint32_t a) { return *(const volatile uint32_t *)a; }

static bool spark_nor(void) {
  if (spark_cfg_ok)
    return true;
  xpi_nor_config_option_t opt;
  memcpy(&opt, (const void *)(SPARK_FLASH + 0x400), sizeof(opt));
  if (opt.header.tag != XPI_NOR_CFG_OPTION_TAG)
    return false;
  spark_cfg_ok = rom_xpi_nor_get_config(HPM_XPI0, &spark_cfg, &opt) == status_success;
  return spark_cfg_ok;
}

// The only two flash operations here, both on the header sector of the
// active bank and nowhere else. In RAM: the flash is busy meanwhile.
__attribute__((noinline)) ATTR_RAMFUNC static bool spark_erase_header(void) {
  const uint32_t mstatus = disable_global_irq(CSR_MSTATUS_MIE_MASK);
  const hpm_stat_t st =
      rom_xpi_nor_erase_sector(HPM_XPI0, xpi_xfer_channel_auto, &spark_cfg, HDR_SECTOR);
  restore_global_irq(mstatus);
  return st == status_success;
}

__attribute__((noinline)) ATTR_RAMFUNC static bool spark_program(uint32_t at, uint32_t words) {
  if (at + words * 4u > 0x1000u || (at & 3u) || words > 2u + SPARK_SLOTS)
    return false;
  const uint32_t mstatus = disable_global_irq(CSR_MSTATUS_MIE_MASK);
  const hpm_stat_t st = rom_xpi_nor_program(HPM_XPI0, xpi_xfer_channel_auto, &spark_cfg,
                                            spark_buf, HDR_SECTOR + at, words * 4u);
  restore_global_irq(mstatus);
  return st == status_success;
}

// The header is the one SparkLink's bootloader started: right magic and
// length, and the board ID of the bootloader's own record
static bool spark_header_ok(void) {
  for (uint32_t i = 0; i < 5; i++)
    spark_hdr[i] = rd32(SPARK_BANK + 4u * i);
  return spark_hdr[0] == SPARK_MAGIC && spark_hdr[2] == SPARK_HDR_LEN &&
         spark_hdr[3] > 0 && spark_hdr[3] <= SPARK_BANK_SIZE - SPARK_HDR_LEN &&
         rd32(SPARK_CONFIG) == SPARK_MAGIC && rd32(SPARK_CONFIG + 4) == spark_hdr[1];
}

void spark_start(void) {
  spark_status.state = SPARK_STATE_OFF;
  if (!spark_header_ok())
    return;
  spark_status.board = spark_hdr[1];
  spark_status.crc = spark_hdr[4];
  // Good starts of this very program so far
  spark_good = 0;
  if (rd32(SPARK_BANK + SPARK_TAG_AT) == SPARK_TAG &&
      rd32(SPARK_BANK + SPARK_TAG_AT + 4) == spark_hdr[4])
    while (spark_good < SPARK_SLOTS &&
           rd32(SPARK_BANK + SPARK_TAG_AT + 8 + 4u * spark_good) == 0)
      spark_good++;
  spark_status.good = spark_good;
  if (spark_good >= SPARK_PROBATION) {
    spark_status.state = SPARK_STATE_TRUSTED;
    return;
  }
  if (!spark_nor() || !spark_erase_header()) {
    spark_status.state = SPARK_STATE_FAILED;
    return;
  }
  spark_mount_at = 0;
  spark_status.state = SPARK_STATE_ARMED;
}

static void spark_commit(void) {
  // The 20 header bytes exactly as the bootloader checked them
  for (uint32_t i = 0; i < 5; i++)
    spark_buf[i] = spark_hdr[i];
  bool ok = spark_program(0, 5);
  // Soul's record: tag, CRC, one more good start
  spark_buf[0] = SPARK_TAG;
  spark_buf[1] = spark_hdr[4];
  for (uint32_t i = 0; i < SPARK_SLOTS; i++)
    spark_buf[2 + i] = i <= spark_good ? 0u : 0xFFFFFFFFu;
  ok = ok && spark_program(SPARK_TAG_AT, 2 + SPARK_SLOTS);
  ok = ok && rd32(SPARK_BANK) == SPARK_MAGIC && rd32(SPARK_BANK + 16) == spark_hdr[4];
  spark_status.state = ok ? SPARK_STATE_COMMITTED : SPARK_STATE_FAILED;
}

void spark_task(void) {
  if (spark_status.state != SPARK_STATE_ARMED)
    return;
  if (!tud_mounted()) {
    spark_mount_at = 0;
    return;
  }
  if (!spark_mount_at) {
    spark_mount_at = timer_read() | 1u;
    return;
  }
  if (timer_elapsed(spark_mount_at) >= SPARK_COMMIT_MS)
    spark_commit();
}

// The bootloader's own "update me" request: erase the header sector, write
// the marker. If either step fails the header is gone anyway, and the next
// start restores the stock firmware from the backup bank.
static void spark_mark(void) {
  if (!spark_nor() || !spark_erase_header())
    return;
  spark_buf[0] = SPARK_MARKER;
  spark_buf[1] = 0;
  spark_program(0, 2);
}

__attribute__((noreturn)) static void spark_reset(void) {
  disable_global_irq(CSR_MSTATUS_MIE_MASK);
  HPM_PPOR->RESET_ENABLE |= 1u << 31; // software reset source
  HPM_PPOR->SOFTWARE_RESET = 1000;    // in 1000 / 24 MHz
  while (1)
    ;
}

void spark_enter_updater(void) {
  tud_disconnect();
  const uint32_t t = timer_read();
  while (timer_elapsed(t) < 20)
    ;
  disable_global_irq(CSR_MSTATUS_MIE_MASK);
  intc_m_disable_irq(IRQn_USB0);
  spark_mark();
  spark_reset();
}

void spark_fault(void) {
  static volatile uint32_t once;
  disable_global_irq(CSR_MSTATUS_MIE_MASK);
  if (!once) {
    once = 1;
    // Only when SparkLink's bootloader is there to catch it
    if (rd32(SPARK_CONFIG) == SPARK_MAGIC)
      spark_mark();
  }
  spark_reset();
}

#endif
