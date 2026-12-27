/*
 * Soul Instant 68 reader: STM32G431RBT6. Reads 23 key sensors without a pause and streams them to the talkers.
 * GPL-3.0-or-later.
 *
 * No interrupts and no settings. ADC1 and ADC2 run side by side for ever (12 steps of 25 clocks at 42.5 MHz = 7.06 us a
 * lap), DMA stores the readings, and one loop turns every finished lap into one SPI frame (common/instant_frame.h).
 * Anything that goes wrong ends in a restart of the ADCs or of the whole chip; the watchdog is fed only by laps that
 * were read and sent.
 */
#include "reader_pick.h"
#include "stm32g4xx.h"

#define CCM __attribute__((section(".ccm"), noinline))

#define LAP_CYCLES 1200u      /* 12 steps x 25 ADC clocks x 4 */
#define CS_SETUP_CYCLES 20u   /* CS low to first clock: 0.12 us or more */
#define CS_GAP_CYCLES 43u     /* CS high between frames: 0.25 us or more */
#define FEED_LAPS 128u        /* about 0.9 ms; the watchdog bites after about 10 ms */
#define CS_PIN 15u            /* PA15, leg 51 */

/* 8 bit, a receive request per byte, receive by DMA; TXDMAEN on top of it starts a frame */
#define SPI_CR2_IDLE ((7u << SPI_CR2_DS_Pos) | SPI_CR2_FRXTH | SPI_CR2_RXDMAEN)

static uint32_t laps[2][READER_STEPS]; /* DMA target: low half ADC1, high half ADC2 */
static uint32_t frame[2][INSTANT_FRAME_BYTES / 4];
static uint8_t spi_sink;

__attribute__((noreturn)) void reset_chip(void) {
  NVIC_SystemReset();
}

/* Gives up and restarts the chip. The slowest thing waited for here (PLL lock) takes about 40 us. */
#define WAIT_FOR(cond)                     \
  do {                                     \
    uint32_t left = 200000;                \
    while (!(cond))                        \
      if (--left == 0) reset_chip();       \
  } while (0)

static void delay_cycles(uint32_t n) {
  uint32_t t = DWT->CYCCNT;
  while (DWT->CYCCNT - t < n) {}
}

/*
 * A restart of this chip also pulls the reset wire, which all three readers share, so a reader that cannot be saved must
 * not go on restarting. The count of restarts in a row lives in a backup register. Power-up, or a reset by the talker,
 * starts it afresh.
 */
#define MAX_RESTARTS 8u
static void count_restarts(void) {
  const uint32_t why = RCC->CSR;
  RCC->CSR |= RCC_CSR_RMVF;
  RCC->APB1ENR1 |= RCC_APB1ENR1_PWREN | RCC_APB1ENR1_RTCAPBEN;
  (void)RCC->APB1ENR1;
  PWR->CR1 |= PWR_CR1_DBP;
  const uint32_t n = why & (RCC_CSR_SFTRSTF | RCC_CSR_IWDGRSTF) ? TAMP->BKP0R + 1 : 0;
  TAMP->BKP0R = n;
  while (n > MAX_RESTARTS) __WFI(); /* silent for good, with the watchdog still off; the other two carry on */
}

static void watchdog_start(void) {
  IWDG->KR = 0xCCCC;
  IWDG->KR = 0x5555;
  IWDG->PR = 0;   /* 32 kHz / 4 */
  IWDG->RLR = 79; /* 80 / 8 kHz = 10 ms */
  WAIT_FOR(IWDG->SR == 0);
  IWDG->KR = 0xAAAA;
}

/* 16 MHz internal oscillator / 4 x 85 / 2 = 170 MHz, core supply in boost, 4 wait states */
static void clock_start(void) {
  RCC->APB1ENR1 |= RCC_APB1ENR1_PWREN;
  (void)RCC->APB1ENR1;
  PWR->CR5 &= ~PWR_CR5_R1MODE;
  WAIT_FOR(!(PWR->SR2 & PWR_SR2_VOSF));
  PWR->CR3 |= PWR_CR3_UCPD_DBDIS; /* no USB-C pull-downs on PB4 and PB6 */

  WAIT_FOR(RCC->CR & RCC_CR_HSIRDY);
  /* DBG_SWEN: with it off the talker could not reach this chip over the debug wires. It is on after a reset, except in a chip
   * whose settings were lost in a power cut: such a one can only be repaired because its program switches it on here */
  FLASH->ACR = (FLASH->ACR & ~FLASH_ACR_LATENCY) | FLASH_ACR_DBG_SWEN | FLASH_ACR_ICEN | FLASH_ACR_DCEN | FLASH_ACR_PRFTEN | FLASH_ACR_LATENCY_4WS;
  WAIT_FOR((FLASH->ACR & FLASH_ACR_LATENCY) == FLASH_ACR_LATENCY_4WS);

  RCC->CR &= ~RCC_CR_PLLON;
  WAIT_FOR(!(RCC->CR & RCC_CR_PLLRDY));
  RCC->PLLCFGR = RCC_PLLCFGR_PLLSRC_HSI | (3u << RCC_PLLCFGR_PLLM_Pos) | (85u << RCC_PLLCFGR_PLLN_Pos) | RCC_PLLCFGR_PLLREN;
  RCC->CR |= RCC_CR_PLLON;
  WAIT_FOR(RCC->CR & RCC_CR_PLLRDY);

  /* go through 85 MHz: the supply needs a microsecond between the two steps */
  RCC->CFGR = RCC_CFGR_HPRE_DIV2 | RCC_CFGR_SW_PLL;
  WAIT_FOR((RCC->CFGR & RCC_CFGR_SWS) == RCC_CFGR_SWS_PLL);
  delay_cycles(170);
  RCC->CFGR = RCC_CFGR_SW_PLL;
  WAIT_FOR((RCC->CFGR & RCC_CFGR_HPRE) == 0);
}

/* The sensor legs, the unused legs and PC10 (the shared serial wire) stay as they are after reset: analogue, no pull. */
static uint32_t pins_start(void) {
  RCC->AHB2ENR |= RCC_AHB2ENR_GPIOAEN | RCC_AHB2ENR_GPIOBEN | RCC_AHB2ENR_GPIOCEN;
  (void)RCC->AHB2ENR;

  /* which reader: legs 40 and 41 (PC8, PC9) with pull-ups. low low = 1, high low = 2, low high = 3 */
  GPIOC->PUPDR = (GPIOC->PUPDR & ~(0xFu << 16)) | (0x5u << 16);
  GPIOC->MODER &= ~(0xFu << 16);
  delay_cycles(3400);
  uint32_t id = (GPIOC->IDR >> 8) & 3u;
  GPIOC->PUPDR &= ~(0xFu << 16);
  GPIOC->MODER |= 0xFu << 16;

  /* CS: a plain output, high. PA13 and PA14 stay the debug wires. */
  GPIOA->BSRR = 1u << CS_PIN;
  GPIOA->OSPEEDR = (GPIOA->OSPEEDR & ~(3u << 30)) | (2u << 30);
  GPIOA->MODER = (GPIOA->MODER & ~(3u << 30)) | (1u << 30);

  /* PB3 = SPI1_SCK, PB5 = SPI1_MOSI (function 5); PB3 and PB4 lose their power-up settings */
  GPIOB->AFR[0] = (GPIOB->AFR[0] & ~((0xFu << 12) | (0xFu << 20))) | (5u << 12) | (5u << 20);
  GPIOB->OSPEEDR = (GPIOB->OSPEEDR & ~((3u << 6) | (3u << 10))) | (2u << 6) | (2u << 10);
  GPIOB->PUPDR &= ~(0x3Fu << 6);
  return id;
}

static void spi_start(void) {
  RCC->APB2ENR |= RCC_APB2ENR_SPI1EN;
  (void)RCC->APB2ENR;
  SPI1->CR1 = SPI_CR1_MSTR | SPI_CR1_SSM | SPI_CR1_SSI | SPI_CR1_BR_1; /* mode 0, MSB first, 170 / 8 = 21.25 MHz */
  SPI1->CR2 = SPI_CR2_IDLE;
  SPI1->CR1 |= SPI_CR1_SPE; /* the clock leg now rests low, so the pins can be handed over without a glitch */
  GPIOB->MODER = (GPIOB->MODER & ~((3u << 6) | (3u << 8) | (3u << 10))) | (2u << 6) | (3u << 8) | (2u << 10);

  DMA1_Channel2->CPAR = (uint32_t)&SPI1->DR;
  DMA1_Channel3->CPAR = (uint32_t)&SPI1->DR;
  DMA1_Channel3->CMAR = (uint32_t)&spi_sink;
  DMAMUX1_Channel1->CCR = 11; /* SPI1_TX */
  DMAMUX1_Channel2->CCR = 10; /* SPI1_RX: tells when the last bit is out */
}

/* Sequence register r holds places 5r .. 5r+4 of 6 bits; place 0 is the length, places 1..12 are the steps. */
#define ADC1_SQR(s, c1, i1, c2, i2) \
  if ((s + 1) / 5 == r) sq[0][r] |= (uint32_t)(c1) << (6 * ((s + 1) % 5));
#define ADC2_SQR(s, c1, i1, c2, i2) \
  if ((s + 1) / 5 == r) sq[1][r] |= (uint32_t)(c2) << (6 * ((s + 1) % 5));

static void adc_calibrate(ADC_TypeDef *a) {
  a->CR = 0; /* leave deep power-down */
  a->CR = ADC_CR_ADVREGEN;
  delay_cycles(6800); /* the ADC's own supply: 20 us at most, take 40 */
  a->CR = ADC_CR_ADVREGEN | ADC_CR_ADCAL;
  WAIT_FOR(!(a->CR & ADC_CR_ADCAL));
  delay_cycles(100); /* at least 4 ADC clocks before switching on */
}

static void adc_start(void) {
  DMA1_Channel1->CCR = 0;
  RCC->AHB2ENR |= RCC_AHB2ENR_ADC12EN;
  RCC->AHB2RSTR |= RCC_AHB2RSTR_ADC12RST;
  (void)RCC->AHB2RSTR;
  RCC->AHB2RSTR &= ~RCC_AHB2RSTR_ADC12RST;
  (void)RCC->AHB2RSTR;

  ADC12_COMMON->CCR = 3u << ADC_CCR_CKMODE_Pos; /* 170 / 4 = 42.5 MHz, locked to the core clock */
  adc_calibrate(ADC1);
  adc_calibrate(ADC2);

  uint32_t sq[2][3] = {{READER_STEPS - 1}, {READER_STEPS - 1}};
  for (int r = 0; r < 3; r++) {
    READER_SCAN(ADC1_SQR)
    READER_SCAN(ADC2_SQR)
  }
  ADC_TypeDef *const adc[2] = {ADC1, ADC2};
  for (int n = 0; n < 2; n++) {
    ADC_TypeDef *a = adc[n];
    a->CFGR = ADC_CFGR_CONT | ADC_CFGR_JQDIS;
    a->SMPR1 = 0x12492492u; /* 12.5 clocks (0.29 us) on every channel */
    a->SMPR2 = 0x02492492u;
    a->SQR1 = sq[n][0];
    a->SQR2 = sq[n][1];
    a->SQR3 = sq[n][2];
  }
  /* both together, readings of both in one word, DMA for ever */
  ADC12_COMMON->CCR = (3u << ADC_CCR_CKMODE_Pos) | (6u << ADC_CCR_DUAL_Pos) | (2u << ADC_CCR_MDMA_Pos) | ADC_CCR_DMACFG;

  for (int n = 0; n < 2; n++) {
    adc[n]->ISR = 0x7FF;
    adc[n]->CR = ADC_CR_ADVREGEN | ADC_CR_ADEN;
    WAIT_FOR(adc[n]->ISR & ADC_ISR_ADRDY);
  }

  DMAMUX1_Channel0->CCR = 5; /* ADC1, which speaks for both */
  DMA1_Channel1->CPAR = (uint32_t)&ADC12_COMMON->CDR;
  DMA1_Channel1->CMAR = (uint32_t)laps;
  DMA1_Channel1->CNDTR = 2 * READER_STEPS;
  DMA1->IFCR = 0xF;
  DMA1_Channel1->CCR = DMA_CCR_MINC | DMA_CCR_CIRC | DMA_CCR_PSIZE_1 | DMA_CCR_MSIZE_1 | DMA_CCR_PL | DMA_CCR_EN;
  ADC1->CR = ADC_CR_ADVREGEN | ADC_CR_ADSTART;
}

typedef struct {
  uint32_t busy;    /* a frame is on the wire */
  uint32_t cs_high; /* when CS last went high */
} link_t;

/* dma = a fresh DMA1->ISR */
static inline __attribute__((always_inline)) void link_poll(link_t *l, uint32_t dma) {
  if ((dma & DMA_ISR_TCIF3) && l->busy && !(SPI1->SR & SPI_SR_BSY)) {
    GPIOA->BSRR = 1u << CS_PIN;
    l->cs_high = DWT->CYCCNT;
    l->busy = 0;
  }
}

/*
 * The loop. Runs from the core-coupled memory, where every fetch takes one clock. Comes back only when the ADCs stall or
 * lose a reading, with the number of good laps.
 */
CCM static uint32_t stream(uint32_t reader, reader_state_t *s, link_t *l) {
  uint32_t half = 0, buffer = 0, good = 0;
  for (;;) {
    const uint32_t flag = half ? DMA_ISR_TCIF1 : DMA_ISR_HTIF1;
    uint32_t t = DWT->CYCCNT;
    for (;;) {
      uint32_t dma = DMA1->ISR;
      if (dma & flag) break;
      link_poll(l, dma);
      if (DWT->CYCCNT - t > 3 * LAP_CYCLES) return good;
    }
    DMA1->IFCR = flag;
    /* a lost reading would shift every key by one place: throw the lap away and start again */
    if (((ADC1->ISR | ADC2->ISR) & ADC_ISR_OVR) || (DMA1->ISR & DMA_ISR_TEIF1)) return good;

    reader_lap(s, reader, laps[half]);
    link_poll(l, DMA1->ISR);
    half ^= 1;
    if (++good < 3) continue; /* the first laps after a start are not averages yet */

    uint32_t w[4];
    reader_fill(s, reader, w);
    link_poll(l, DMA1->ISR);
    CRC->CR = CRC_CR_POLYSIZE_0 | CRC_CR_RESET;
    CRC->DR = w[0];
    CRC->DR = w[1];
    CRC->DR = w[2];
    *(volatile uint16_t *)&CRC->DR = (uint16_t)(w[3] >> 16);
    uint32_t *out = frame[buffer];
    buffer ^= 1;
    out[0] = swap_bytes(w[0]);
    out[1] = swap_bytes(w[1]);
    out[2] = swap_bytes(w[2]);
    out[3] = swap_bytes(w[3] | (CRC->DR & 0xFFFFu));

    /* the frame before is long done, unless something is broken */
    t = DWT->CYCCNT;
    while (l->busy) {
      link_poll(l, DMA1->ISR);
      if (DWT->CYCCNT - t > 3 * LAP_CYCLES) reset_chip();
    }
    while (DWT->CYCCNT - l->cs_high < CS_GAP_CYCLES) {}
    GPIOA->BSRR = 1u << (CS_PIN + 16);
    t = DWT->CYCCNT;
    /* set up the next 16 bytes while the talkers notice CS */
    SPI1->CR2 = SPI_CR2_IDLE;
    DMA1_Channel2->CCR = 0;
    DMA1_Channel3->CCR = 0;
    DMA1->IFCR = 0xFF0;
    DMA1_Channel3->CNDTR = INSTANT_FRAME_BYTES;
    DMA1_Channel3->CCR = DMA_CCR_PL_1 | DMA_CCR_EN;
    DMA1_Channel2->CNDTR = INSTANT_FRAME_BYTES;
    DMA1_Channel2->CMAR = (uint32_t)out;
    __DMB(); /* the frame is in memory before the DMA reads it */
    DMA1_Channel2->CCR = DMA_CCR_PL_0 | DMA_CCR_MINC | DMA_CCR_DIR | DMA_CCR_EN;
    while (DWT->CYCCNT - t < CS_SETUP_CYCLES) {}
    SPI1->CR2 = SPI_CR2_IDLE | SPI_CR2_TXDMAEN;
    l->busy = 1;

    if (good % FEED_LAPS == 0) IWDG->KR = 0xAAAA;
    if (good == 16384) TAMP->BKP0R = 0; /* a tenth of a second without trouble */
  }
}

int main(void) {
  CoreDebug->DEMCR |= CoreDebug_DEMCR_TRCENA_Msk;
  DWT->CYCCNT = 0;
  DWT->CTRL |= DWT_CTRL_CYCCNTENA_Msk;
  count_restarts();
  watchdog_start();
  clock_start();
  DBGMCU->APB1FZR1 |= DBGMCU_APB1FZR1_DBG_IWDG_STOP; /* a debugger may stop the chip and look */

  const uint32_t id = pins_start();
  if (id == 3) reset_chip(); /* neither leg joined to ground: a bad solder joint */
  const uint32_t reader = id == 0 ? 1 : id == 1 ? 2 : 3;

  RCC->AHB1ENR |= RCC_AHB1ENR_DMA1EN | RCC_AHB1ENR_DMAMUX1EN | RCC_AHB1ENR_CRCEN;
  RCC->APB2ENR |= RCC_APB2ENR_SYSCFGEN;
  (void)RCC->APB2ENR;
  VREFBUF->CSR = VREFBUF_CSR_HIZ; /* measure against the VREF+ leg, not the chip's own reference */
  spi_start();
  CRC->POL = 0x1021; /* the frame's CRC-16, worked out by the chip */
  CRC->INIT = 0xFFFF;

  static reader_state_t state;
  reader_state_init(&state);
  link_t link = {0, DWT->CYCCNT};
  uint32_t stalls = 0;
  for (;;) {
    adc_start();
    uint32_t good = stream(reader, &state, &link);
    stalls = good > 1000 ? 1 : stalls + 1;
    if (stalls > 8) reset_chip();
  }
}
