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

// Nuvoton M480 board: clocks (192 MHz), the high-speed USB device, the way
// into the chip's LDROM, IDs and read-back. Register-level, names from
// OpenNuvoton M480BSP (Apache-2.0). See docs/NUVOTON.md.
//
// NOT tried on a chip: built and checked in the emulator only.

#include "hardware/hardware.h"

#include "NuMicro.h"
#include "eeconfig.h"
#include "m480_fmc.h"
#include "soul_at32.h"
#include "tusb.h"
#include "usb_poll.h"

static bool board_hxt_ok;

static void board_spin(uint32_t n) {
  for (volatile uint32_t i = 0; i < n; i++)
    ;
}

// 192 MHz from the PLL: on the 12 MHz crystal when it starts (the
// high-speed USB PHY needs it), else on the 12 MHz internal oscillator.
// PCLK0 / PCLK1 = 96 MHz. M480BSP SYS_Init of the HSUSBD samples, by hand.
static void board_clock_init(void) {
  // Flash access cycles for 192 MHz first (system_M480.c SystemInit)
  FMC->CYCCTL = (FMC->CYCCTL & ~FMC_CYCCTL_CYCLE_Msk) | (8u << FMC_CYCCTL_CYCLE_Pos);

  // XT1_OUT (PF2) and XT1_IN (PF3) must not be quasi-bidirectional
  PF->MODE &= ~(GPIO_MODE_MODE2_Msk | GPIO_MODE_MODE3_Msk);
  CLK->PWRCTL |= CLK_PWRCTL_HIRCEN_Msk | CLK_PWRCTL_HXTEN_Msk;
  for (uint32_t g = 0; g < 1000000u && !(CLK->STATUS & CLK_STATUS_HIRCSTB_Msk); g++)
    ;
  // Run from HIRC while the PLL changes
  CLK->CLKSEL0 = (CLK->CLKSEL0 & ~CLK_CLKSEL0_HCLKSEL_Msk) | CLK_CLKSEL0_HCLKSEL_HIRC;
  CLK->CLKDIV0 &= ~CLK_CLKDIV0_HCLKDIV_Msk;
  uint32_t g = 0;
  while (g < 2000000u && !(CLK->STATUS & CLK_STATUS_HXTSTB_Msk))
    g++;
  board_hxt_ok = (CLK->STATUS & CLK_STATUS_HXTSTB_Msk) != 0;

  CLK->PLLCTL = CLK_PLLCTL_PD_Msk;
  CLK->PLLCTL = board_hxt_ok ? CLK_PLLCTL_192MHz_HXT : CLK_PLLCTL_192MHz_HIRC;
  for (g = 0; g < 2000000u && !(CLK->STATUS & CLK_STATUS_PLLSTB_Msk); g++)
    ;
  CLK->PCLKDIV = CLK_PCLKDIV_APB0DIV_DIV2 | CLK_PCLKDIV_APB1DIV_DIV2;
  if (CLK->STATUS & CLK_STATUS_PLLSTB_Msk)
    CLK->CLKSEL0 = (CLK->CLKSEL0 & ~CLK_CLKSEL0_HCLKSEL_Msk) | CLK_CLKSEL0_HCLKSEL_PLL;
}

// The HS PHY in device role, then the HSUSBD clock (M480BSP SYS_Init)
static void board_usb_init(void) {
  SYS->USBPHY = (SYS->USBPHY & ~(SYS_USBPHY_HSUSBROLE_Msk | SYS_USBPHY_HSUSBACT_Msk)) |
                SYS_USBPHY_HSUSBEN_Msk;
  board_spin(0x1000); // > 10 us
  SYS->USBPHY |= SYS_USBPHY_HSUSBACT_Msk;
  CLK->AHBCLK |= CLK_AHBCLK_HSUSBDCKEN_Msk;
}

uint8_t board_usb_rhport(void) { return 0; }

// The M480 has one USB core in use here, the high-speed one, on its own
// pins: report it as Soul AT32's "HS" (then the finder's virtual PA11/PA12
// are ordinary pins: soul_m480_hw.c)
uint8_t sa_hw_usb_port(void) { return SA_USB_HS; }

bool sa_hw_hext(void) { return board_hxt_ok; }

// Main loop passes over the last second (as the AT32 board.c)
static uint32_t board_loops, board_loops_since;
static uint16_t board_loops_rate;

static void board_count_loop(void) {
  board_loops++;
  if (timer_elapsed(board_loops_since) >= 1000) {
    board_loops_rate = board_loops > 0xFFFF ? 0xFFFF : (uint16_t)board_loops;
    board_loops = 0;
    board_loops_since = timer_read();
  }
}

void sa_hw_usb_rate(uint8_t *out) {
  const bool hs = tud_speed_get() == TUSB_SPEED_HIGH;
  out[0] = hs ? 2 : 1;
  out[1] = usb_poll_khz(hs, eeconfig->options.high_polling_rate_enabled,
                        eeconfig->options.poll_slower);
  out[2] = (uint8_t)board_loops_rate;
  out[3] = (uint8_t)(board_loops_rate >> 8);
}

// The LDROM holds a program when its first two words look like a vector
// table: a stack in SRAM and a Thumb reset address inside the LDROM
bool board_ldrom_valid(void) {
  uint32_t sp = 0, pc = 0;
  if (!m480_isp(M480_ISP_READ, M480_LDROM_BASE, 0, false, &sp) ||
      !m480_isp(M480_ISP_READ, M480_LDROM_BASE + 4, 0, false, &pc))
    return false;
  return sp >= 0x20000000u && sp <= 0x20028000u && (pc & 1u) &&
         pc >= M480_LDROM_BASE && pc < M480_LDROM_BASE + M480_LDROM_SIZE;
}

void board_init(void) {
  const bool was = m480_reg_unlock();
  board_clock_init();
  board_usb_init();
  m480_reg_relock(was);

  NVIC_SetPriorityGrouping(3); // 4 bits of preemption priority, as AT32

  // Enable cycle counter
  CoreDebug->DEMCR |= CoreDebug_DEMCR_TRCENA_Msk;
  DWT->CTRL |= DWT_CTRL_CYCCNTENA_Msk;
  DWT->CYCCNT = 0;

  // Reset_Handler left interrupts off
  __enable_irq();
}

void board_error_handler(void) {
  __disable_irq();
  while (1)
    ;
}

void board_task(void) { board_count_loop(); }

void board_reset(void) { NVIC_SystemReset(); }

// The chip's own way in and out: the program in its LDROM (Nuvoton's ISP or
// the maker's loader). FMC ISPCTL.BS = 1 makes the next system reset boot
// the LDROM, once: the bit is a register, not a CONFIG word, and the
// power-up after that boots Soul again. Without a program in the LDROM this
// only restarts Soul (Soul is then updated through the debug pads).
void board_enter_bootloader(void) {
  if (board_ldrom_valid()) {
    __disable_irq();
    m480_reg_unlock();
    CLK->AHBCLK |= CLK_AHBCLK_ISPCKEN_Msk;
    FMC->ISPCTL = (FMC->ISPCTL & ~(FMC_ISPCTL_APUEN_Msk | FMC_ISPCTL_CFGUEN_Msk |
                                   FMC_ISPCTL_LDUEN_Msk)) |
                  FMC_ISPCTL_ISPEN_Msk | FMC_ISPCTL_BS_Msk;
    SYS->RSTSTS = SYS_RSTSTS_PORF_Msk | SYS_RSTSTS_PINRF_Msk;
  }
  NVIC_SystemReset();
}

uint32_t board_serial(char *buf) {
  // The 96-bit unique ID (FMC command 0x04, words 0..2)
  for (uint32_t w = 0; w < 3; w++) {
    uint32_t v = 0;
    (void)m480_isp(M480_ISP_READ_UID, w * 4, 0, false, &v);
    for (uint32_t b = 0; b < 4; b++) {
      const uint8_t x = (uint8_t)(v >> (b * 8));
      buf[(w * 4 + b) * 2] = M_HEX(x >> 4);
      buf[(w * 4 + b) * 2 + 1] = M_HEX(x & 0x0F);
    }
  }
  return 24;
}

uint32_t board_cycle_count(void) { return DWT->CYCCNT; }

#if defined(BOARD_HAS_READ_MEMORY)
// Only regions that read without a fault: the APROM (512 KB on every M48x
// with the 0x00D48xxx part number, else 256 KB), the LDROM and the four
// CONFIG words, the last two through the FMC read command (word aligned)
bool board_read_memory(uint32_t addr, uint32_t len, uint8_t *out) {
  const uint32_t aprom = (SYS->PDID & 0xFFFFF000u) == 0x00D48000u ? 0x80000u : 0x40000u;
  if (addr < aprom && len <= aprom - addr) {
    memcpy(out, (const void *)(M480_APROM_BASE + addr), len);
    return true;
  }
  const struct {
    uint32_t start, end;
  } isp[] = {
      {M480_LDROM_BASE, M480_LDROM_BASE + M480_LDROM_SIZE},
      {M480_CONFIG_BASE, M480_CONFIG_BASE + 16},
  };
  if ((addr | len) & 3)
    return false;
  for (uint32_t i = 0; i < M_ARRAY_SIZE(isp); i++) {
    if (addr < isp[i].start || addr >= isp[i].end || len > isp[i].end - addr)
      continue;
    for (uint32_t o = 0; o < len; o += 4) {
      uint32_t v = 0;
      if (!m480_isp(M480_ISP_READ, addr + o, 0, false, &v))
        return false;
      memcpy(out + o, &v, 4);
    }
    return true;
  }
  return false;
}
#endif

uint16_t sa_hw_flash_kb(void) {
  return (SYS->PDID & 0xFFFFF000u) == 0x00D48000u ? 512 : 256;
}

//--------------------------------------------------------------------+
// Interrupt Handlers
//--------------------------------------------------------------------+

void USBD20_IRQHandler(void) { tud_int_handler(0); }
