/*
 * Nations N32H48x: the few registers Soul uses, written for Soul from public
 * facts. Nations' own device header and drivers are not used: their licence
 * does not allow copying or changing them. Sources of the facts:
 *  - open-magger60 (Apache-2.0, github.com/oliverwang1107/open-magger60):
 *    the clock, USB PHY, GPIO, ADC, flash and watchdog sequences proven on a
 *    Luminkey Magger60 HE (the port/n32h48x sources, BOOTLOADER_ANALYSIS.md,
 *    USB_BRINGUP_NOTES.md, SENSING_BRINGUP_NOTES.md).
 *  - The address map, interrupt numbers and bit positions that every
 *    N32H47x/48x reference (and the public RT-Thread package of Nations'
 *    header) states; read for the facts only, nothing copied.
 * See docs/NATIONS.md.
 *
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version. See <https://www.gnu.org/licenses/>.
 */
#pragma once

#include <stdint.h>

// Cortex-M4F core set-up for CMSIS (core_cm4.h)
typedef enum {
  NonMaskableInt_IRQn = -14,
  HardFault_IRQn = -13,
  MemoryManagement_IRQn = -12,
  BusFault_IRQn = -11,
  UsageFault_IRQn = -10,
  SVCall_IRQn = -5,
  DebugMonitor_IRQn = -4,
  PendSV_IRQn = -2,
  SysTick_IRQn = -1,
  USB_HS_IRQn = 116, // the high-speed USB core (DWC2)
} IRQn_Type;

#define __CM4_REV 0x0001U
#define __MPU_PRESENT 1U
#define __FPU_PRESENT 1U
#define __NVIC_PRIO_BITS 4U
#define __Vendor_SysTickConfig 0U

#include "core_cm4.h"

// 0..117 device interrupts (open-magger60 app_startup.c: 134 vectors)
#define N32H_NUM_VECTORS 134u

#define N32H_REG(a) (*(volatile uint32_t *)(uintptr_t)(a))

// ---------------------------------------------------------------- memory
#define N32H_FLASH_BASE 0x08000000u
#define N32H_FLASH_SIZE 0x80000u // 512 KB, 8 KB sectors
#define N32H_FLASH_SECTOR 0x2000u
#define N32H_RAM_BASE 0x20000000u
#define N32H_RAM_SIZE 0x28000u // 160 KB
// The 96-bit unique ID as open-magger60 reads it (its value matched the
// stock firmware's USB serial on the keyboard)
#define N32H_UID_BASE 0x1FFFC740u

// ---------------------------------------------------------------- RCC
#define N32H_RCC 0x40021000u
#define N32H_RCC_CTRL N32H_REG(N32H_RCC + 0x00u)
#define N32H_RCC_CFG2 N32H_REG(N32H_RCC + 0x08u)
#define N32H_RCC_CFG3 N32H_REG(N32H_RCC + 0x0Cu)
#define N32H_RCC_CTRLSTS N32H_REG(N32H_RCC + 0x14u)
#define N32H_RCC_AHBPCLKEN N32H_REG(N32H_RCC + 0x18u)
#define N32H_RCC_APB2PCLKEN N32H_REG(N32H_RCC + 0x20u)
#define N32H_RCC_AHBPRST N32H_REG(N32H_RCC + 0x24u)
#define N32H_RCC_BDCTRL N32H_REG(N32H_RCC + 0x34u)
#define N32H_RCC_AHB1PCLKEN N32H_REG(N32H_RCC + 0x3Cu)
#define N32H_RCC_USBHSCTRL1 N32H_REG(N32H_RCC + 0x84u)
#define N32H_RCC_USBHSCTRL2 N32H_REG(N32H_RCC + 0x88u)

// CTRLSTS reset flags; writing RMRSTF clears them
#define N32H_RST_LPWR (1u << 31)
#define N32H_RST_WWDG (1u << 30)
#define N32H_RST_IWDG (1u << 29)
#define N32H_RST_SFT (1u << 28)
#define N32H_RST_POR (1u << 27)
#define N32H_RST_PIN (1u << 26)
#define N32H_RST_RMRSTF (1u << 3)

#define N32H_AHB_USBHS (1u << 11)     // AHBPCLKEN
#define N32H_AHBRST_USBHS (1u << 6)   // AHBPRST
#define N32H_AHBRST_ADC_ALL 0x3C0000u // AHBPRST, ADC1..4
#define N32H_AHB1_GPIO_AF 0x3Fu       // AHB1PCLKEN, GPIOA..F
#define N32H_AHB1_ADC_ALL 0x1E00u     // AHB1PCLKEN, ADC1..4
#define N32H_APB2_AFIO (1u << 0)
#define N32H_BDCTRL_LSERD (1u << 1) // the 32 kHz crystal runs
#define N32H_CTRL_HSERDF (1u << 5)  // RCC CTRL: the crystal runs

// ---------------------------------------------------------------- AFIO
#define N32H_AFIO_RMP_CFG N32H_REG(0x40010800u)
// SWJ field (bits 14..16) = 2: JTAG off, SWD on (frees PA15, PB3, PB4)
#define N32H_AFIO_SWJ_MASK 0xFFFE3FFFu
#define N32H_AFIO_SWJ_SWD 0x8000u
#define N32H_AFIO_TOL5V(i) N32H_REG(0x40010814u + 4u * (i))
// Set before every ADC start-up by the maker's code (meaning not known)
#define N32H_AFIO_UNK_4C N32H_REG(0x4001004Cu)

// ---------------------------------------------------------------- GPIO
// Ports A..H, 0x400 apart. MODE: 2 bits a pin (0 in, 1 out, 2 alternate,
// 3 analog); PUPD: 2 bits (0 none, 1 up, 2 down); AF: 5 bits a pin, 4 pins
// a register
#define N32H_GPIO(port) (0x4002C000u + 0x400u * (uint32_t)(port))
#define N32H_GPIO_PMODE(port) N32H_REG(N32H_GPIO(port) + 0x00u)
#define N32H_GPIO_PUPD(port) N32H_REG(N32H_GPIO(port) + 0x04u)
#define N32H_GPIO_POTYPE(port) N32H_REG(N32H_GPIO(port) + 0x08u)
#define N32H_GPIO_AF(port, i) N32H_REG(N32H_GPIO(port) + 0x0Cu + 4u * (i))
#define N32H_GPIO_DS(port) N32H_REG(N32H_GPIO(port) + 0x1Cu)
#define N32H_GPIO_SR(port) N32H_REG(N32H_GPIO(port) + 0x20u)
#define N32H_GPIO_PBSC(port) N32H_REG(N32H_GPIO(port) + 0x24u)
#define N32H_GPIO_PBC(port) N32H_REG(N32H_GPIO(port) + 0x28u)
#define N32H_GPIO_PID(port) N32H_REG(N32H_GPIO(port) + 0x2Cu)
#define N32H_GPIO_POD(port) N32H_REG(N32H_GPIO(port) + 0x30u)

// ---------------------------------------------------------------- ADC
#define N32H_ADC(n) (0x4002B000u + 0x400u * ((uint32_t)(n) - 1u)) // n = 1..4
#define N32H_ADC_STS(n) N32H_REG(N32H_ADC(n) + 0x00u)
#define N32H_ADC_CTRL1(n) N32H_REG(N32H_ADC(n) + 0x04u)
#define N32H_ADC_CTRL2(n) N32H_REG(N32H_ADC(n) + 0x08u)
#define N32H_ADC_CTRL3(n) N32H_REG(N32H_ADC(n) + 0x0Cu)
#define N32H_ADC_SAMPT(n, i) N32H_REG(N32H_ADC(n) + 0x10u + 4u * (i))
#define N32H_ADC_RSEQ(n, i) N32H_REG(N32H_ADC(n) + 0x64u + 4u * (i))
#define N32H_ADC_DAT(n) N32H_REG(N32H_ADC(n) + 0x84u)
#define N32H_ADC_PCTRL(n) N32H_REG(N32H_ADC(n) + 0x90u)
#define N32H_ADC_STS_EOC (1u << 0)
#define N32H_ADC_STS_RDY (1u << 6)
#define N32H_ADC_CTRL2_ADON (1u << 0)
#define N32H_ADC_CTRL2_CAL (1u << 2)
#define N32H_ADC_CTRL2_SWSTRT (1u << 28)
#define N32H_ADC_CTRL3_CALDIF (1u << 2)
#define N32H_ADC_CTRL3_CLKSEL (1u << 4)

// ---------------------------------------------------------------- FLASH
#define N32H_FLASH_CTRL N32H_REG(0x40022004u)
#define N32H_FLASH_STS N32H_REG(0x40022008u)
#define N32H_FLASH_ADD N32H_REG(0x4002200Cu)
#define N32H_FLASH_KEY N32H_REG(0x40022010u)
// (OPTKEY at 0x40022014 and the option-byte bits of CTRL: never used)
#define N32H_FLASH_CTRL_LOCK (1u << 0)
#define N32H_FLASH_CTRL_PG (1u << 1)
#define N32H_FLASH_CTRL_PER (1u << 2)
#define N32H_FLASH_CTRL_START (1u << 4)
#define N32H_FLASH_STS_BUSY (1u << 1)
#define N32H_FLASH_STS_CLEAR 0x0001003Du // write-1-to-clear flags
#define N32H_FLASH_STS_ERROR 0x0001003Cu
#define N32H_FLASH_KEY1 0x45670123u
#define N32H_FLASH_KEY2 0xCDEF89ABu

// ---------------------------------------------------------------- IWDG
#define N32H_IWDG_KEY N32H_REG(0x40001800u)
#define N32H_IWDG_FEED 0xAAAAu

static inline void n32h_wdt_feed(void) { N32H_IWDG_KEY = N32H_IWDG_FEED; }

// ---------------------------------------------------------------- USB HS
#define N32H_USBHS_BASE 0x40040000u

// ---------------------------------------------------------------- Maker
// Flash layout of the maker's bootloader (open-magger60
// BOOTLOADER_ANALYSIS.md, the same on MCHOSE's N32H boards per HallJoy's
// notes): bootloader 0x08000000-0x08007FFF, app 0x08008000-0x08027FFF,
// app-ID block 0x08028000 (PID << 16 | VID, the bootloader starts no app
// without it), maker settings 0x0802A000-0x0803FFFF. Byte 0 bit 0 of the
// sector at 0x0802C000 set: the next start stays in update mode (the
// bootloader clears it).
#define N32H_APP_BASE 0x08008000u
#define N32H_APP_END 0x08028000u
#define N32H_APPID_ADDR 0x08028000u
#define N32H_BOOTFLAG_SECTOR 0x0802C000u
#define N32H_BOOTFLAG_BIT 0x01u
// Luminkey Magger60 HE: 19F5:FB49
#define N32H_APPID_MAGGER60 0xFB4919F5u
// MCHOSE Ace 68 Turbo 8K: 3837:3028
#define N32H_APPID_TURBO8K 0x30283837u
