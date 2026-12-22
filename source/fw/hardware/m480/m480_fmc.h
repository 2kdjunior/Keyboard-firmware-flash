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

// Nuvoton M480 flash controller (FMC) In-System-Programming commands,
// shared by the chip layer (src/hardware/m480). Register names and command
// codes from OpenNuvoton M480BSP (fmc_reg.h, StdDriver fmc.h, Apache-2.0).
//
// Only these commands are ever issued: read word (0x00), read unique ID
// (0x04), program word (0x21), page erase (0x22). Only APUEN (APROM update)
// is ever switched on: never CFGUEN (the CONFIG words: boot source, lock,
// data flash) and never LDUEN (the LDROM). So nothing here can lock the chip,
// move its boot source or touch its loader.

#pragma once

#include <stdbool.h>
#include <stdint.h>

#include "NuMicro.h"

#define M480_ISP_READ 0x00u
#define M480_ISP_READ_UID 0x04u
#define M480_ISP_PROGRAM 0x21u
#define M480_ISP_PAGE_ERASE 0x22u
#define M480_PAGE_SIZE 4096u

// Protected registers (FMC ISPCTL / ISPTRG, CLK, SYS USBPHY): the
// unlock sequence; returns whether they were locked before
static inline bool m480_reg_unlock(void) {
  const bool was_locked = (SYS->REGLCTL & 1u) == 0;
  for (uint32_t i = 0; i < 4 && (SYS->REGLCTL & 1u) == 0; i++) {
    SYS->REGLCTL = 0x59;
    SYS->REGLCTL = 0x16;
    SYS->REGLCTL = 0x88;
  }
  return was_locked;
}

static inline void m480_reg_relock(bool was_locked) {
  if (was_locked)
    SYS->REGLCTL = 0;
}

// One ISP command. `update` switches APROM update on for it (program and
// erase). Returns false when the controller flags a failure (ISPFF), e.g. a
// read of the CONFIG area or a write the chip refuses.
static inline bool m480_isp(uint32_t cmd, uint32_t addr, uint32_t data,
                            bool update, uint32_t *out) {
  const bool was = m480_reg_unlock();
  CLK->AHBCLK |= CLK_AHBCLK_ISPCKEN_Msk;
  uint32_t ctl = FMC->ISPCTL | FMC_ISPCTL_ISPEN_Msk | FMC_ISPCTL_ISPFF_Msk;
  ctl &= ~(FMC_ISPCTL_CFGUEN_Msk | FMC_ISPCTL_LDUEN_Msk);
  if (update)
    ctl |= FMC_ISPCTL_APUEN_Msk;
  else
    ctl &= ~FMC_ISPCTL_APUEN_Msk;
  FMC->ISPCTL = ctl; // ISPFF is cleared by writing 1
  FMC->ISPCMD = cmd;
  FMC->ISPADDR = addr;
  FMC->ISPDAT = data;
  FMC->ISPTRG = FMC_ISPTRG_ISPGO_Msk;
  __ISB();
  uint32_t guard = 50000000u;
  while ((FMC->ISPTRG & FMC_ISPTRG_ISPGO_Msk) && --guard)
    ;
  const bool ok = guard != 0 && (FMC->ISPCTL & FMC_ISPCTL_ISPFF_Msk) == 0;
  if (out)
    *out = FMC->ISPDAT;
  // APROM update off again, the failure flag cleared
  FMC->ISPCTL = (FMC->ISPCTL & ~(FMC_ISPCTL_APUEN_Msk | FMC_ISPCTL_CFGUEN_Msk |
                                 FMC_ISPCTL_LDUEN_Msk)) |
                FMC_ISPCTL_ISPFF_Msk;
  m480_reg_relock(was);
  return ok;
}
