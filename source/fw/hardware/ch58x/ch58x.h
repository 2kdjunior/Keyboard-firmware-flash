/*
 * WCH CH584 / CH585 (QingKe RISC-V3C core): the registers Soul uses.
 *
 * Addresses and bit names are taken from ch32fun's ch5xxhw.h (MIT licence,
 * github.com/cnlohr/ch32fun, "Copyright (c) 2023-2024 CNLohr et al." -
 * the MIT notice is kept in docs/CH58X.md) and checked against the public
 * CH585/CH584 datasheet (V1.6). WCH's own EVT SDK (openwch/ch585) carries a
 * "for WCH microcontrollers only" notice in each file, so it was read for
 * facts only; nothing of it is copied here.
 *
 * Only what Soul needs. Nothing here touches the chip's configuration words,
 * read protection, the boot pin setting or the flash status register lock:
 * Soul never writes them.
 *
 * Memory map (CH584M, as on the RongYuan "RY6602" boards; CH585 in
 * brackets): code flash 448 KB read at 0x00000000 (the same), RAM 96 KB
 * [128 KB] at 0x20000000, peripherals at 0x4000xxxx, PFIC 0xE000E000,
 * SysTick 0xE000F000.
 *
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version. See <https://www.gnu.org/licenses/>.
 */
#pragma once

#include <stdint.h>

#define __IO volatile
#define __I volatile const
#define __O volatile

#define CH58X_REG8(a) (*(volatile uint8_t *)(a))
#define CH58X_REG16(a) (*(volatile uint16_t *)(a))
#define CH58X_REG32(a) (*(volatile uint32_t *)(a))

//--------------------------------------------------------------------+
// Interrupt numbers (= vector table index, src/hardware/ch58x/startup.c)
//--------------------------------------------------------------------+
typedef enum {
  NonMaskableInt_IRQn = 2,
  HardFault_IRQn = 3,
  SysTick_IRQn = 12,
  Software_IRQn = 14,
  USB_IRQn = 22,
  USB2_IRQn = 23,
  USB2_DEVICE_IRQn = 37, // CH585 only (high-speed controller)
} IRQn_Type;
#define CH58X_NUM_VECTORS 40

//--------------------------------------------------------------------+
// Memory map
//--------------------------------------------------------------------+
#define FLASH_BASE 0x00000000u     // code flash, read through the bus
#define CH58X_CODE_FLASH 0x70000u  // 448 KB of code flash on both chips
#define SRAM_BASE 0x20000000u

//--------------------------------------------------------------------+
// System block (0x40001000)
//--------------------------------------------------------------------+
#define R32_IWDG_KR CH58X_REG32(0x40001000)  // independent watchdog key (CH584/5)
#define R32_IWDG_CFG CH58X_REG32(0x40001004) // RB_IWDG_EN 0x80000000
#define CH58X_IWDG_EN 0x80000000u
#define CH58X_IWDG_RELOAD 0xAAAAu

#define R16_CLK_SYS_CFG CH58X_REG16(0x40001008)
#define RB_CLK_SYS_MOD 0xC0u
#define RB_XROM_SCLK_SEL 0x0100u // PLL path
#define RB_OSC32M_SEL 0x0200u    // PLL from the external 32 MHz crystal
#define R8_HFCK_PWR_CTRL CH58X_REG8(0x4000100A)
#define RB_CLK_RC16M_PON 0x02u
#define RB_CLK_XT32M_PON 0x04u
#define RB_CLK_PLL_PON 0x10u
#define R8_SLP_CLK_OFF1 CH58X_REG8(0x4000100D)
#define RB_SLP_CLK_USB 0x10u
#define R8_SAFE_MODE_CTRL CH58X_REG8(0x40001010)
#define R32_SAFE_MODE_CTRL CH58X_REG32(0x40001010)
#define RB_SAFE_AUTO_EN 0x01u
#define RB_XROM_312M_SEL 0x10u
#define R16_PIN_ALTERNATE CH58X_REG16(0x40001018)
#define R16_PIN_CONFIG CH58X_REG16(0x4000101A)
#define RB_PIN_USB2_EN 0x20u // CH585: PB12 / PB13 to the high-speed USB
#define RB_UDP_PU_EN 0x40u
#define RB_PIN_USB_EN 0x80u // PB10 / PB11 to the full-speed USB
#define R32_PIN_IN_DIS CH58X_REG32(0x4000101C) // bit n: PA0..15, 16+n: PB0..15
#define R8_CK32K_CONFIG CH58X_REG8(0x4000102F)
#define RB_CLK_XT32K_PON 0x01u
#define R8_SAFE_ACCESS_SIG CH58X_REG8(0x40001040)
#define SAFE_ACCESS_SIG1 0x57u
#define SAFE_ACCESS_SIG2 0xA8u
#define SAFE_ACCESS_SIG0 0x00u
#define R8_CHIP_ID CH58X_REG8(0x40001041) // 0x84 CH584, 0x85 CH585
#define R8_WDOG_COUNT CH58X_REG8(0x40001043)
#define R8_RESET_STATUS CH58X_REG8(0x40001044) // read side: the last reset
#define RB_RESET_FLAG 0x07u
#define RST_FLAG_WTR 0x02u // watchdog timeout
// Kept through every reset but a power-on (datasheet 4.1, R8_GLOB_RESET_KEEP)
#define R8_GLOB_RESET_KEEP CH58X_REG8(0x40001047)
#define R8_GLOB_ROM_CFG CH58X_REG8(0x40001044) // write side, safe access
#define RB_ROM_CTRL_EN 0x20u
#define RB_ROM_CODE_WE 0xC0u
#define R8_GLOB_CFG_INFO CH58X_REG8(0x40001045)
#define RB_CFG_ROM_READ 0x01u
#define RB_CFG_BOOT_EN 0x08u
#define RB_CFG_DEBUG_EN 0x10u
#define R8_RST_WDOG_CTRL CH58X_REG8(0x40001046)
#define RB_SOFTWARE_RESET 0x01u
#define RB_WDOG_RST_EN 0x02u
#define R8_PLL_CONFIG CH58X_REG8(0x4000104B)
#define R8_XT32M_TUNE CH58X_REG8(0x4000104E)

// ADC
#define R8_ADC_CHANNEL CH58X_REG8(0x40001058)
#define R8_ADC_CFG CH58X_REG8(0x40001059)
#define RB_ADC_POWER_ON 0x01u
#define RB_ADC_BUF_EN 0x02u
#define RB_ADC_DIFF_EN 0x04u
#define RB_ADC_OFS_TEST 0x08u
#define RB_ADC_PGA_GAIN 0x30u // 00 -12 dB, 01 -6 dB, 10 0 dB, 11 +6 dB
#define RB_ADC_CLK_DIV 0xC0u
#define R8_ADC_CONVERT CH58X_REG8(0x4000105A)
#define RB_ADC_START 0x01u
#define RB_ADC_PGA_GAIN2 0x02u
#define RB_ADC_EOC_X 0x80u
#define R16_ADC_DATA CH58X_REG16(0x4000105C)
#define RB_ADC_DATA 0x0FFFu
#define R8_TKEY_CFG CH58X_REG8(0x40001057)
#define RB_TKEY_PWR_ON 0x01u
#define R8_ADC_CTRL_DMA CH58X_REG8(0x40001061)

// GPIO: PA = pins 0..15, PB = pins 0..23
typedef struct {
  __IO uint32_t DIR;    // 1 = output
  __I uint32_t PIN;     // input level
  __IO uint32_t OUT;    // output latch
  __O uint32_t CLR;     // write 1: output low
  __IO uint32_t PU;     // pull-up
  __IO uint32_t PD_DRV; // input: pull-down; output: 20 mA drive
  __O uint32_t SET;     // write 1: output high
  uint32_t reserved;
} CH58X_GPIO_TypeDef;
#define CH58X_GPIOA ((CH58X_GPIO_TypeDef *)0x400010A0u)
#define CH58X_GPIOB ((CH58X_GPIO_TypeDef *)0x400010C0u)
_Static_assert(sizeof(CH58X_GPIO_TypeDef) == 0x20, "GPIO layout");

// Flash controller
#define R32_FLASH_DATA CH58X_REG32(0x40001800)
#define R8_FLASH_DATA CH58X_REG8(0x40001804)
#define R8_FLASH_SCK CH58X_REG8(0x40001805)
#define R8_FLASH_CTRL CH58X_REG8(0x40001806)
#define R8_FLASH_CFG CH58X_REG8(0x40001807)

//--------------------------------------------------------------------+
// Full-speed USB controller "USB" (0x40008000, PB10 D- / PB11 D+)
//--------------------------------------------------------------------+
#define CH58X_USB_BASE 0x40008000u
#define R8_USB_CTRL CH58X_REG8(0x40008000)
#define RB_UC_HOST_MODE 0x80u
#define RB_UC_LOW_SPEED 0x40u
#define RB_UC_DEV_PU_EN 0x20u
#define RB_UC_SYS_CTRL0 0x10u
#define RB_UC_INT_BUSY 0x08u
#define RB_UC_RESET_SIE 0x04u
#define RB_UC_CLR_ALL 0x02u
#define RB_UC_DMA_EN 0x01u
#define R8_UDEV_CTRL CH58X_REG8(0x40008001)
#define RB_UD_PD_DIS 0x80u
#define RB_UD_LOW_SPEED 0x04u
#define RB_UD_PORT_EN 0x01u
#define R8_USB_INT_EN CH58X_REG8(0x40008002)
#define RB_UIE_SUSPEND 0x04u
#define RB_UIE_TRANSFER 0x02u
#define RB_UIE_BUS_RST 0x01u
#define R8_USB_DEV_AD CH58X_REG8(0x40008003)
#define R8_USB_MIS_ST CH58X_REG8(0x40008005)
#define RB_UMS_SUSPEND 0x04u
#define R8_USB_INT_FG CH58X_REG8(0x40008006)
#define RB_UIF_SUSPEND 0x04u
#define RB_UIF_TRANSFER 0x02u
#define RB_UIF_BUS_RST 0x01u
#define R8_USB_INT_ST CH58X_REG8(0x40008007)
#define RB_UIS_SETUP_ACT 0x80u
#define RB_UIS_TOG_OK 0x40u
#define MASK_UIS_TOKEN 0x30u
#define MASK_UIS_ENDP 0x0Fu
#define UIS_TOKEN_OUT 0x00u
#define UIS_TOKEN_SOF 0x10u
#define UIS_TOKEN_IN 0x20u
#define UIS_TOKEN_SETUP 0x30u
#define R8_USB_RX_LEN CH58X_REG8(0x40008008)
#define R8_UEP4_1_MOD CH58X_REG8(0x4000800C)
#define R8_UEP2_3_MOD CH58X_REG8(0x4000800D)
#define R8_UEP567_MOD CH58X_REG8(0x4000800E)
// Endpoint DMA addresses (32 bit on CH584 / CH585: the whole RAM)
#define CH58X_UEP_DMA(n)                                                       \
  CH58X_REG32((n) < 4 ? 0x40008010u + 4u * (n) : 0x40008054u + 4u * ((n)-5u))
// Endpoint transmit length and control (one control byte per endpoint)
#define CH58X_UEP_T_LEN(n)                                                     \
  CH58X_REG8((n) < 5 ? 0x40008020u + 4u * (n) : 0x40008064u + 4u * ((n)-5u))
#define CH58X_UEP_CTRL(n)                                                      \
  CH58X_REG8((n) < 5 ? 0x40008022u + 4u * (n) : 0x40008066u + 4u * ((n)-5u))
#define RB_UEP_R_TOG 0x80u
#define RB_UEP_T_TOG 0x40u
#define RB_UEP_AUTO_TOG 0x10u
#define MASK_UEP_R_RES 0x0Cu
#define UEP_R_RES_ACK 0x00u
#define UEP_R_RES_NAK 0x08u
#define UEP_R_RES_STALL 0x0Cu
#define MASK_UEP_T_RES 0x03u
#define UEP_T_RES_ACK 0x00u
#define UEP_T_RES_NAK 0x02u
#define UEP_T_RES_STALL 0x03u

//--------------------------------------------------------------------+
// High-speed USB device controller "USBHS" / "USB2" (CH585 only; the CH584
// has none): 0x40009000, PB12 U2D- / PB13 U2D+, interrupt 37. From the
// CH585/CH584 datasheet V1.6 chapter 18 (names as there and in ch32fun's
// ch5xxhw.h). Endpoint 0 has one DMA buffer for both directions; endpoints
// 1..7 have their own receive and transmit buffers (4-byte aligned, 17-bit
// RAM offsets) and per-direction control bytes. The transfer flag in
// R8_USB2_INT_FG is read-only: it drops when the endpoint's DONE bit (RW0,
// written 0) is cleared.
//--------------------------------------------------------------------+
#define CH58X_USBHS_BASE 0x40009000u
#define R8_USB2_CTRL CH58X_REG8(0x40009000)
#define USBHS_UD_LPM_EN 0x80u
#define USBHS_UD_DEV_EN 0x20u // device on (the D+ pull-up with it)
#define USBHS_UD_DMA_EN 0x10u
#define USBHS_UD_PHY_SUSPENDM 0x08u // 1: PHY working
#define USBHS_UD_CLR_ALL 0x04u
#define USBHS_UD_RST_SIE 0x02u
#define USBHS_UD_RST_LINK 0x01u
#define R8_USB2_BASE_MODE CH58X_REG8(0x40009001)
#define USBHS_UD_SPEED_FULL 0x00u
#define USBHS_UD_SPEED_HIGH 0x01u
#define R8_USB2_INT_EN CH58X_REG8(0x40009002)
#define R8_USB2_DEV_AD CH58X_REG8(0x40009003)
#define R8_USB2_WAKE_CTRL CH58X_REG8(0x40009004)
#define USBHS_UD_REMOTE_WKUP 0x01u
#define R8_USB2_INT_FG CH58X_REG8(0x40009008)
// R8_USB2_INT_EN / R8_USB2_INT_FG bits
#define USBHS_UDIF_LINK_RDY 0x40u
#define USBHS_UDIF_RX_SOF 0x20u
#define USBHS_UDIF_TRANSFER 0x10u // flag: read-only (the DONE bits)
#define USBHS_UDIF_LPM_ACT 0x08u
#define USBHS_UDIF_BUS_SLEEP 0x04u
#define USBHS_UDIF_SUSPEND 0x02u
#define USBHS_UDIF_BUS_RST 0x01u
#define R8_USB2_INT_ST CH58X_REG8(0x40009009)
#define USBHS_UDIS_EP_DIR 0x10u // 1: IN
#define USBHS_UDIS_EP_ID_MASK 0x07u
#define R8_USB2_MIS_ST CH58X_REG8(0x4000900A)
#define USBHS_UDMS_HS_MOD 0x80u // the link runs at high speed
#define USBHS_UDMS_SUSPEND 0x02u
#define R16_U2EP_TX_EN CH58X_REG16(0x40009010)
#define R16_U2EP_RX_EN CH58X_REG16(0x40009012)
#define R16_U2EP_T_TOG_AUTO CH58X_REG16(0x40009014)
#define R16_U2EP_R_TOG_AUTO CH58X_REG16(0x40009016)
#define R8_U2EP_T_BURST CH58X_REG8(0x40009018)
#define R8_U2EP_T_BURST_MODE CH58X_REG8(0x40009019)
#define R8_U2EP_R_BURST CH58X_REG8(0x4000901A)
#define R8_U2EP_R_RES_MODE CH58X_REG8(0x4000901B)
#define R32_U2EP_AF_MODE CH58X_REG32(0x4000901C)
#define R32_U2EP0_DMA CH58X_REG32(0x40009020)
#define CH58X_U2EP_RX_DMA(n) CH58X_REG32(0x40009020u + 4u * (n)) // n = 1..7
#define CH58X_U2EP_TX_DMA(n) CH58X_REG32(0x4000903Cu + 4u * (n)) // n = 1..7
#define CH58X_U2EP_MAX_LEN(n) CH58X_REG32(0x4000905Cu + 4u * (n))
#define R16_U2EP0_RX_LEN CH58X_REG16(0x4000907C)
#define CH58X_U2EP_RX_LEN(n) CH58X_REG16(0x4000907Cu + 4u * (n)) // n = 1..7
#define CH58X_U2EP_T_LEN(n) CH58X_REG16(0x4000909Cu + 4u * (n))
#define CH58X_U2EP_TX_CTRL(n) CH58X_REG8(0x4000909Eu + 4u * (n))
#define CH58X_U2EP_RX_CTRL(n) CH58X_REG8(0x4000909Fu + 4u * (n))
#define R16_U2EP_T_ISO CH58X_REG16(0x400090BC)
#define R16_U2EP_R_ISO CH58X_REG16(0x400090BE)
// TX_CTRL / RX_CTRL: DONE and NAK_ACT are RW0 (a 1 written keeps them)
#define USBHS_UEP_DONE 0x80u
#define USBHS_UEP_NAK_ACT 0x40u
#define USBHS_UEP_R_TOG_MATCH 0x10u // read-only
#define USBHS_UEP_R_SETUP_IS 0x08u  // read-only, endpoint 0
#define USBHS_UEP_TOG_MASK 0x0Cu    // endpoint 0: bit 2 only
#define USBHS_UEP_TOG_DATA1 0x04u
#define USBHS_UEP_RES_MASK 0x03u
#define USBHS_UEP_RES_NAK 0x00u
#define USBHS_UEP_RES_STALL 0x01u
#define USBHS_UEP_RES_ACK 0x02u
#define R8_USBHS_PLL_CTRL CH58X_REG8(0x40009200)
#define USBHS_PLL_EN 0x04u // the 480 MHz PLL from the 32 MHz crystal / 2
#define RB_SLP_CLK_USB2 0x20u // R8_SLP_CLK_OFF1: high-speed USB clock off

//--------------------------------------------------------------------+
// Core: PFIC and SysTick
//--------------------------------------------------------------------+
typedef struct {
  __I uint32_t ISR[8];
  __I uint32_t IPR[8];
  __IO uint32_t ITHRESDR;
  __IO uint32_t FIBADDRR;
  __O uint32_t CFGR;
  __I uint32_t GISR;
  __IO uint8_t VTFIDR[4];
  uint8_t reserved0[0x0C];
  __IO uint32_t VTFADDR[4];
  uint8_t reserved1[0x90];
  __O uint32_t IENR[8];
  uint8_t reserved2[0x60];
  __O uint32_t IRER[8];
  uint8_t reserved3[0x60];
  __O uint32_t IPSR[8];
  uint8_t reserved4[0x60];
  __O uint32_t IPRR[8];
  uint8_t reserved5[0x60];
  __IO uint32_t IACTR[8];
  uint8_t reserved6[0xE0];
  __IO uint8_t IPRIOR[256];
} PFIC_Type;
#define PFIC ((PFIC_Type *)0xE000E000u)
_Static_assert(__builtin_offsetof(PFIC_Type, IENR) == 0x100, "PFIC layout");
_Static_assert(__builtin_offsetof(PFIC_Type, IRER) == 0x180, "PFIC layout");
_Static_assert(__builtin_offsetof(PFIC_Type, IPRIOR) == 0x400, "PFIC layout");

// CH584 / CH585 SysTick: 32-bit, counts up at HCLK with CTLR = 5
typedef struct {
  __IO uint32_t CTLR;
  __IO uint32_t SR;
  __IO uint32_t CNT;
  uint32_t reserved0;
  __IO uint32_t CMP;
  uint32_t reserved1;
} SysTick_Type;
#define SysTick ((SysTick_Type *)0xE000F000u)
#define SYSTICK_STE (1u << 0)
#define SYSTICK_STIE (1u << 1) // interrupt when the count reaches CMP
#define SYSTICK_STCLK_HCLK (1u << 2)

static inline void NVIC_EnableIRQ(IRQn_Type irq) {
  PFIC->IENR[(uint32_t)irq >> 5] = 1u << ((uint32_t)irq & 31u);
}

static inline void NVIC_DisableIRQ(IRQn_Type irq) {
  PFIC->IRER[(uint32_t)irq >> 5] = 1u << ((uint32_t)irq & 31u);
}

static inline void __enable_irq(void) {
  __asm volatile("csrsi mstatus, 8" ::: "memory");
}

static inline void __disable_irq(void) {
  __asm volatile("csrci mstatus, 8" ::: "memory");
}

// Interrupts off; returns whether they were on (for ch58x_irq_restore)
static inline uint32_t ch58x_irq_save(void) {
  uint32_t m;
  __asm volatile("csrrci %0, mstatus, 8" : "=r"(m)::"memory");
  return m & 8u;
}

static inline void ch58x_irq_restore(uint32_t was_on) {
  if (was_on)
    __asm volatile("csrsi mstatus, 8" ::: "memory");
}

// Safe-access window for the "RWA" system registers: two signature writes,
// then a few cycles in which those registers take writes
#define CH58X_SAFE(stmts)                                                      \
  do {                                                                         \
    R8_SAFE_ACCESS_SIG = SAFE_ACCESS_SIG1;                                     \
    R8_SAFE_ACCESS_SIG = SAFE_ACCESS_SIG2;                                     \
    __asm volatile("nop\nnop");                                                \
    stmts;                                                                     \
    R8_SAFE_ACCESS_SIG = SAFE_ACCESS_SIG0;                                     \
    __asm volatile("nop\nnop");                                                \
  } while (0)

// The core clock's cycle count (SysTick, free running)
static inline uint32_t ch58x_cycles(void) { return SysTick->CNT; }
