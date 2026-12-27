/*
 * WCH CH32V30x (CH32V303 / CH32V305 / CH32V307, QingKe V4F RISC-V core):
 * the registers Soul uses, and what TinyUSB's WCH drivers expect from a
 * header of this name (portable/wch/ch32_usbhs_reg.h and ch32_usbfs_reg.h
 * include <ch32v30x.h>: USBHSD, USBOTG_FS, USBHS_IRQn, OTG_FS_IRQn,
 * NVIC_EnableIRQ / NVIC_DisableIRQ).
 *
 * Written for Soul from the register layout WCH documents for the chip (the
 * peripheral blocks are the STM32F105/107 ones: RCC, GPIO, AFIO, ADC, FLASH,
 * IWDG, CRC; plus WCH's own USBHS / USBFS controllers, EXTEN, the PFIC
 * interrupt controller and the 64-bit SysTick). WCH's own SDK is not used:
 * its files carry a "for WCH chips only" notice that is not GPL wording.
 * Only what Soul needs is here, nothing for the option bytes beyond reading
 * them: Soul never writes option bytes, read protection or write protection.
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

//--------------------------------------------------------------------+
// Interrupt numbers (= vector table index, src/hardware/ch32v30x/startup.c)
//--------------------------------------------------------------------+
typedef enum {
  NonMaskableInt_IRQn = 2,
  HardFault_IRQn = 3,
  SysTick_IRQn = 12,
  Software_IRQn = 14,
  DMA1_Channel1_IRQn = 27,
  USBFS_IRQn = 83,
  USBHSWakeup_IRQn = 84,
  USBHS_IRQn = 85,
} IRQn_Type;
#define OTG_FS_IRQn USBFS_IRQn
#define CH32_NUM_VECTORS 104

//--------------------------------------------------------------------+
// Memory map
//--------------------------------------------------------------------+
#define FLASH_BASE 0x08000000u   // user flash (also seen at 0 when booting from it)
#define SRAM_BASE 0x20000000u
#define CH32_BOOT_ROM 0x1FFF8000u // WCH's factory ISP loader (28 KB, read only)
#define CH32_ESIG_FLACAP 0x1FFFF7E0u // flash size in KB (16 bit)
#define CH32_ESIG_UNIID 0x1FFFF7E8u  // 96-bit unique ID
#define CH32_OB_BASE 0x1FFFF800u     // option bytes (read only for Soul)
#define CH32_CHIP_ID 0x1FFFF704u     // chip ID word (CH32V307 = 0x307xx5x8 ...)

#define RCC_BASE 0x40021000u
#define FLASH_R_BASE 0x40022000u
#define CRC_BASE 0x40023000u
#define USBHS_BASE 0x40023400u
#define EXTEN_BASE 0x40023800u
#define USBFS_BASE 0x50000000u
#define AFIO_BASE 0x40010000u
#define GPIOA_BASE 0x40010800u
#define GPIO_STRIDE 0x400u // GPIOB = GPIOA + 0x400 ... GPIOE
#define ADC1_BASE 0x40012400u
#define IWDG_BASE 0x40003000u
#define PWR_BASE 0x40007000u
#define BKP_BASE 0x40006C00u
#define PFIC_BASE 0xE000E000u
#define SYSTICK_BASE 0xE000F000u

//--------------------------------------------------------------------+
// RCC
//--------------------------------------------------------------------+
typedef struct {
  __IO uint32_t CTLR;
  __IO uint32_t CFGR0;
  __IO uint32_t INTR;
  __IO uint32_t APB2PRSTR;
  __IO uint32_t APB1PRSTR;
  __IO uint32_t AHBPCENR;
  __IO uint32_t APB2PCENR;
  __IO uint32_t APB1PCENR;
  __IO uint32_t BDCTLR;
  __IO uint32_t RSTSCKR;
  __IO uint32_t AHBRSTR;
  __IO uint32_t CFGR2;
} RCC_TypeDef;
#define RCC ((RCC_TypeDef *)RCC_BASE)

// CTLR
#define RCC_HSION (1u << 0)
#define RCC_HSIRDY (1u << 1)
#define RCC_HSEON (1u << 16)
#define RCC_HSERDY (1u << 17)
#define RCC_HSEBYP (1u << 18)
#define RCC_CSSON (1u << 19)
#define RCC_PLLON (1u << 24)
#define RCC_PLLRDY (1u << 25)
// CFGR0
#define RCC_SW_MASK (3u << 0)
#define RCC_SW_HSI (0u << 0)
#define RCC_SW_PLL (2u << 0)
#define RCC_SWS_MASK (3u << 2)
#define RCC_SWS_HSI (0u << 2)
#define RCC_SWS_PLL (2u << 2)
#define RCC_HPRE_MASK (15u << 4)
#define RCC_PPRE1_MASK (7u << 8)
#define RCC_PPRE1_DIV2 (4u << 8)
#define RCC_PPRE2_MASK (7u << 11)
#define RCC_PPRE2_DIV2 (4u << 11)
#define RCC_ADCPRE_MASK (3u << 14)
#define RCC_ADCPRE_DIV6 (2u << 14)
#define RCC_PLLSRC (1u << 16)  // 0: HSI (see EXTEN_PLL_HSI_PRE), 1: HSE
#define RCC_PLLXTPRE (1u << 17)
#define RCC_PLLMUL_MASK (15u << 18)
#define RCC_PLLMUL_18 (0u << 18) // CH32V30x_D8C (V305 / V307): 0000 = x18
#define RCC_USBPRE_MASK (3u << 22)
#define RCC_USBPRE_DIV3 (2u << 22) // USBFS 48 MHz = 144 MHz / 3
#define RCC_MCO_MASK (15u << 24)
// CFGR2 (USB high speed PHY clock, D8C parts)
#define RCC_USBHS_DIV_SHIFT 24 // reference = source / (n + 1)
#define RCC_USBHS_DIV_MASK (7u << 24)
#define RCC_USBHS_SRC_HSI (1u << 27) // 0: HSE
#define RCC_USBHS_REF_SHIFT 28       // 0 3 MHz, 1 4 MHz, 2 8 MHz, 3 5 MHz
#define RCC_USBHS_REF_MASK (3u << 28)
#define RCC_USBHS_PLL_ALIVE (1u << 30)
#define RCC_USBFS_SRC_PHY (1u << 31) // 48 MHz for USBFS from the HS PHY PLL
// AHBPCENR
#define RCC_AHB_CRC (1u << 6)
#define RCC_AHB_USBHS (1u << 11)
#define RCC_AHB_USBFS (1u << 12)
// APB2PCENR
#define RCC_APB2_AFIO (1u << 0)
#define RCC_APB2_GPIOA (1u << 2) // GPIOB..E: bits 3..6
#define RCC_APB2_ADC1 (1u << 9)
// APB1PCENR
#define RCC_APB1_BKP (1u << 27)
#define RCC_APB1_PWR (1u << 28)
// BDCTLR
#define RCC_LSEON (1u << 0)
#define RCC_LSERDY (1u << 1)
// RSTSCKR
#define RCC_LSION (1u << 0)

//--------------------------------------------------------------------+
// EXTEN (WCH extension block)
//--------------------------------------------------------------------+
typedef struct {
  __IO uint32_t EXTEN_CTR;
  uint32_t RESERVED0;
  __IO uint32_t EXTEN_CTR2;
} EXTEN_TypeDef;
#define EXTEN ((EXTEN_TypeDef *)EXTEN_BASE)
#define EXTEN_PLL_HSI_PRE (1u << 4) // PLL takes HSI undivided (8 MHz)

//--------------------------------------------------------------------+
// FLASH
//--------------------------------------------------------------------+
typedef struct {
  __IO uint32_t ACTLR;
  __IO uint32_t KEYR;
  __IO uint32_t OBKEYR;
  __IO uint32_t STATR;
  __IO uint32_t CTLR;
  __IO uint32_t ADDR;
  __IO uint32_t RESERVED;
  __IO uint32_t OBR;
  __IO uint32_t WPR;
  __IO uint32_t MODEKEYR;
} FLASH_TypeDef;
#define FLASH ((FLASH_TypeDef *)FLASH_R_BASE)
#define FLASH_KEY1 0x45670123u
#define FLASH_KEY2 0xCDEF89ABu
// STATR
#define FLASH_STATR_BSY (1u << 0)
#define FLASH_STATR_WRPRTERR (1u << 4)
#define FLASH_STATR_EOP (1u << 5)
// CTLR (standard mode only: 4 KB page erase, half-word program)
#define FLASH_CTLR_PG (1u << 0)
#define FLASH_CTLR_PER (1u << 1)
#define FLASH_CTLR_STRT (1u << 6)
#define FLASH_CTLR_LOCK (1u << 7)
#define CH32_FLASH_PAGE 4096u

//--------------------------------------------------------------------+
// GPIO / AFIO
//--------------------------------------------------------------------+
typedef struct {
  __IO uint32_t CFGLR;
  __IO uint32_t CFGHR;
  __IO uint32_t INDR;
  __IO uint32_t OUTDR;
  __IO uint32_t BSHR;
  __IO uint32_t BCR;
  __IO uint32_t LCKR;
} GPIO_TypeDef;
#define GPIO_PORT(n) ((GPIO_TypeDef *)(GPIOA_BASE + (n) * GPIO_STRIDE))
#define GPIOA GPIO_PORT(0)
#define GPIOB GPIO_PORT(1)
#define CH32_GPIO_PORTS 5 // A..E

typedef struct {
  __IO uint32_t ECR;
  __IO uint32_t PCFR1;
  __IO uint32_t EXTICR[4];
  uint32_t RESERVED0;
  __IO uint32_t PCFR2;
} AFIO_TypeDef;
#define AFIO ((AFIO_TypeDef *)AFIO_BASE)

//--------------------------------------------------------------------+
// ADC1
//--------------------------------------------------------------------+
typedef struct {
  __IO uint32_t STATR;
  __IO uint32_t CTLR1;
  __IO uint32_t CTLR2;
  __IO uint32_t SAMPTR1;
  __IO uint32_t SAMPTR2;
  __IO uint32_t IOFR1;
  __IO uint32_t IOFR2;
  __IO uint32_t IOFR3;
  __IO uint32_t IOFR4;
  __IO uint32_t WDHTR;
  __IO uint32_t WDLTR;
  __IO uint32_t RSQR1;
  __IO uint32_t RSQR2;
  __IO uint32_t RSQR3;
  __IO uint32_t ISQR;
  __IO uint32_t IDATAR1;
  __IO uint32_t IDATAR2;
  __IO uint32_t IDATAR3;
  __IO uint32_t IDATAR4;
  __IO uint32_t RDATAR;
} ADC_TypeDef;
#define ADC1 ((ADC_TypeDef *)ADC1_BASE)
#define ADC2 ((ADC_TypeDef *)(ADC1_BASE + 0x400u))
#define ADC_CTLR1_SCAN (1u << 8)
// Dual mode, regular sequences of both ADCs at the same time
#define ADC_CTLR1_DUAL_REGULAR (6u << 16)
#define ADC_CTLR2_DMA (1u << 8)
#define ADC_CTLR2_EXTSEL_TIM3 (4u << 17) // TIM3 TRGO
#define ADC_STATR_EOC (1u << 1)
#define ADC_CTLR2_ADON (1u << 0)
#define ADC_CTLR2_CAL (1u << 2)
#define ADC_CTLR2_RSTCAL (1u << 3)
#define ADC_CTLR2_EXTSEL_SW (7u << 17)
#define ADC_CTLR2_EXTTRIG (1u << 20)
#define ADC_CTLR2_SWSTART (1u << 22)

//--------------------------------------------------------------------+
// DMA1, TIM3 (the scan that runs by itself, soul_ch32v_hw.c)
//--------------------------------------------------------------------+
typedef struct {
  __IO uint32_t INTFR;
  __IO uint32_t INTFCR;
  struct {
    __IO uint32_t CFGR;
    __IO uint32_t CNTR;
    __IO uint32_t PADDR;
    __IO uint32_t MADDR;
    uint32_t RESERVED;
  } CH[7];
} DMA_TypeDef;
#define DMA1 ((DMA_TypeDef *)0x40020000u)
#define RCC_AHB_DMA1 (1u << 0)

typedef struct {
  __IO uint32_t CTLR1;
  __IO uint32_t CTLR2;
  __IO uint32_t SMCFGR;
  __IO uint32_t DMAINTENR;
  __IO uint32_t INTFR;
  __IO uint32_t SWEVGR;
  __IO uint32_t CHCTLR1;
  __IO uint32_t CHCTLR2;
  __IO uint32_t CCER;
  __IO uint32_t CNT;
  __IO uint32_t PSC;
  __IO uint32_t ATRLR;
} TIM_TypeDef;
#define TIM3 ((TIM_TypeDef *)0x40000400u)
#define RCC_APB1_TIM3 (1u << 1)

//--------------------------------------------------------------------+
// IWDG, CRC
//--------------------------------------------------------------------+
typedef struct {
  __IO uint32_t CTLR;
  __IO uint32_t PSCR;
  __IO uint32_t RLDR;
  __IO uint32_t STATR;
} IWDG_TypeDef;
#define IWDG ((IWDG_TypeDef *)IWDG_BASE)
#define IWDG_RELOAD_KEY 0xAAAAu

typedef struct {
  __IO uint32_t DATAR;
  __IO uint8_t IDATAR;
  uint8_t RESERVED0;
  uint16_t RESERVED1;
  __IO uint32_t CTLR;
} CRC_TypeDef;
#define CRC ((CRC_TypeDef *)CRC_BASE)

//--------------------------------------------------------------------+
// USB high speed controller (device view), as TinyUSB's dcd_ch32_usbhs.c
// reads it
//--------------------------------------------------------------------+
typedef struct {
  __IO uint16_t TX_LEN;
  __IO uint8_t TX_CTRL;
  __IO uint8_t RX_CTRL;
} USBHS_EP_CTRL_TypeDef;

typedef struct {
  __IO uint8_t CONTROL;    // 0x00
  __IO uint8_t HOST_CTRL;  // 0x01
  __IO uint8_t INT_EN;     // 0x02
  __IO uint8_t DEV_AD;     // 0x03
  __IO uint16_t FRAME_NO;  // 0x04
  __IO uint8_t SUSPEND;    // 0x06
  __IO uint8_t RESERVED0;  // 0x07
  __IO uint8_t SPEED_TYPE; // 0x08
  __IO uint8_t MIS_ST;     // 0x09
  __IO uint8_t INT_FG;     // 0x0A
  __IO uint8_t INT_ST;     // 0x0B
  __IO uint16_t RX_LEN;    // 0x0C
  __IO uint16_t RESERVED1; // 0x0E
  __IO uint32_t ENDP_CONFIG; // 0x10
  __IO uint32_t ENDP_TYPE;   // 0x14
  __IO uint32_t BUF_MODE;    // 0x18
  __IO uint32_t UEP0_DMA;    // 0x1C
  __IO uint32_t UEP1_RX_DMA; // 0x20 .. UEP15_RX_DMA 0x58
  __IO uint32_t UEPn_RX_DMA[14];
  __IO uint32_t UEP1_TX_DMA; // 0x5C .. UEP15_TX_DMA 0x94
  __IO uint32_t UEPn_TX_DMA[14];
  __IO uint16_t UEP0_MAX_LEN; // 0x98, then one 32-bit slot per endpoint
  __IO uint16_t RESERVED2;
  __IO uint32_t UEPn_MAX_LEN[15];
  __IO uint16_t UEP0_TX_LEN; // 0xD8, then 4 bytes per endpoint
  __IO uint8_t UEP0_TX_CTRL;
  __IO uint8_t UEP0_RX_CTRL;
  USBHS_EP_CTRL_TypeDef UEPn[15];
} USBHSD_TypeDef;
#define USBHSD ((USBHSD_TypeDef *)USBHS_BASE)

//--------------------------------------------------------------------+
// USB full speed OTG controller (device view), as TinyUSB's
// dcd_ch32_usbfs.c reads it
//--------------------------------------------------------------------+
typedef struct {
  __IO uint8_t BASE_CTRL;  // 0x00
  __IO uint8_t UDEV_CTRL;  // 0x01
  __IO uint8_t INT_EN;     // 0x02
  __IO uint8_t DEV_ADDR;   // 0x03
  __IO uint8_t Reserve0;   // 0x04
  __IO uint8_t MIS_ST;     // 0x05
  __IO uint8_t INT_FG;     // 0x06
  __IO uint8_t INT_ST;     // 0x07
  __IO uint16_t RX_LEN;    // 0x08
  __IO uint16_t Reserve1;  // 0x0A
  __IO uint8_t UEP4_1_MOD; // 0x0C
  __IO uint8_t UEP2_3_MOD;
  __IO uint8_t UEP5_6_MOD;
  __IO uint8_t UEP7_MOD;
  __IO uint32_t UEP0_DMA; // 0x10 .. UEP7_DMA 0x2C
  __IO uint32_t UEP1_DMA;
  __IO uint32_t UEP2_DMA;
  __IO uint32_t UEP3_DMA;
  __IO uint32_t UEP4_DMA;
  __IO uint32_t UEP5_DMA;
  __IO uint32_t UEP6_DMA;
  __IO uint32_t UEP7_DMA;
  __IO uint16_t UEP0_TX_LEN; // 0x30, then 4 bytes per endpoint
  __IO uint8_t UEP0_TX_CTRL;
  __IO uint8_t UEP0_RX_CTRL;
  __IO uint32_t UEPn_CTRL[7];
  __IO uint32_t Reserve2; // 0x50
  __IO uint32_t OTG_CR;
  __IO uint32_t OTG_SR;
} USBFSD_TypeDef;
#define USBFSD ((USBFSD_TypeDef *)USBFS_BASE)
#define USBOTG_FS USBFSD

_Static_assert(__builtin_offsetof(USBHSD_TypeDef, UEP1_TX_DMA) == 0x5C, "USBHS layout");
_Static_assert(__builtin_offsetof(USBHSD_TypeDef, UEP0_MAX_LEN) == 0x98, "USBHS layout");
_Static_assert(__builtin_offsetof(USBHSD_TypeDef, UEP0_TX_LEN) == 0xD8, "USBHS layout");
_Static_assert(sizeof(USBHSD_TypeDef) == 0x118, "USBHS layout");
_Static_assert(__builtin_offsetof(USBFSD_TypeDef, UEP0_TX_LEN) == 0x30, "USBFS layout");
_Static_assert(__builtin_offsetof(USBFSD_TypeDef, OTG_SR) == 0x58, "USBFS layout");

//--------------------------------------------------------------------+
// PFIC (interrupt controller) and the core's 64-bit SysTick
//--------------------------------------------------------------------+
typedef struct {
  __I uint32_t ISR[8];
  __I uint32_t IPR[8];
  __IO uint32_t ITHRESDR;
  __IO uint32_t RESERVED;
  __IO uint32_t CFGR; // 0x48: system reset = KEY3 | bit 7
  __I uint32_t GISR;
  __IO uint8_t VTFIDR[4];
  uint8_t RESERVED0[12];
  __IO uint32_t VTFADDR[4];
  uint8_t RESERVED1[0x90];
  __O uint32_t IENR[8]; // 0x100
  uint8_t RESERVED2[0x60];
  __O uint32_t IRER[8]; // 0x180
  uint8_t RESERVED3[0x60];
  __O uint32_t IPSR[8];
  uint8_t RESERVED4[0x60];
  __O uint32_t IPRR[8];
  uint8_t RESERVED5[0x60];
  __IO uint32_t IACTR[8];
  uint8_t RESERVED6[0xE0];
  __IO uint8_t IPRIOR[256]; // 0x400
} PFIC_Type;
#define PFIC ((PFIC_Type *)PFIC_BASE)
#define NVIC PFIC
#define PFIC_KEY3 0xBEEF0000u
_Static_assert(__builtin_offsetof(PFIC_Type, IENR) == 0x100, "PFIC layout");
_Static_assert(__builtin_offsetof(PFIC_Type, IRER) == 0x180, "PFIC layout");
_Static_assert(__builtin_offsetof(PFIC_Type, IPRIOR) == 0x400, "PFIC layout");

typedef struct {
  __IO uint32_t CTLR;
  __IO uint32_t SR;
  __IO uint32_t CNTL; // counts up at HCLK (Soul's set-up), 64 bit
  __IO uint32_t CNTH;
  __IO uint32_t CMPL;
  __IO uint32_t CMPH;
} SysTick_Type;
#define SysTick ((SysTick_Type *)SYSTICK_BASE)
#define SYSTICK_STE (1u << 0)
#define SYSTICK_STCLK_HCLK (1u << 2)

static inline void NVIC_EnableIRQ(IRQn_Type irq) {
  NVIC->IENR[(uint32_t)irq >> 5] = 1u << ((uint32_t)irq & 31u);
}

static inline void NVIC_DisableIRQ(IRQn_Type irq) {
  NVIC->IRER[(uint32_t)irq >> 5] = 1u << ((uint32_t)irq & 31u);
}

static inline void NVIC_SetPriority(IRQn_Type irq, uint8_t prio) {
  NVIC->IPRIOR[(uint32_t)irq] = prio;
}

// Global interrupt enable (mstatus.MIE, standard RISC-V)
static inline void __enable_irq(void) {
  __asm volatile("csrsi mstatus, 8" ::: "memory");
}

static inline void __disable_irq(void) {
  __asm volatile("csrci mstatus, 8" ::: "memory");
}

// Interrupts off; returns whether they were on (for ch32_irq_restore)
static inline uint32_t ch32_irq_save(void) {
  uint32_t m;
  __asm volatile("csrrci %0, mstatus, 8" : "=r"(m)::"memory");
  return m & 8u;
}

static inline void ch32_irq_restore(uint32_t was_on) {
  if (was_on)
    __asm volatile("csrsi mstatus, 8" ::: "memory");
}

static inline void NVIC_SystemReset(void) {
  NVIC->CFGR = PFIC_KEY3 | (1u << 7);
  while (1)
    ;
}

// The core clock's cycle count: the low word of the free-running SysTick
uint32_t ch32_cycles(void);
