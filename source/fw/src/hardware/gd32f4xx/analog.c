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

// GD32F4xx analog front end: ADC0 converts every multiplexer input (each
// ADC_OVERSAMPLE times) in one regular sequence, DMA1 channel 0 moves the
// results, and its transfer-finished interrupt hands the column to the matrix,
// sets the next multiplexer address and starts TIMER9 for the settle delay;
// TIMER9's update interrupt starts the next sequence. The same scheme and the
// same frame and column counters as the STM32F405 driver, on GigaDevice
// registers (GD32F4: ADC0 = STM32 ADC1, DMA1 = DMA2, TIMER9 = TIM10).
//
// Wooting 80HE wiring (openwoot docs/hardware.md "Sensor scan", MIT): six
// 16:1 multiplexers share four address lines (PA8-PA11, keyboard.json
// analog.mux.select) and each has its own ADC input (analog.mux.input) and an
// active-low enable (ADC_MUX_ENABLE_*). Soul keeps all six enabled and
// converts the six inputs in one sequence per address, which is openwoot's
// "parallel" scan mode.

#include "hardware/hardware.h"

#include "gd32f4xx.h"

#if defined(SOUL_BOARD_BLOCK)
#error "gd32f4xx: the Soul board block is not supported"
#endif

// GPIO ports and pins of ADC0 channels 0-15 (as on the STM32F4)
static const uint32_t channel_ports[] = {
    GPIOA, GPIOA, GPIOA, GPIOA, GPIOA, GPIOA, GPIOA, GPIOA,
    GPIOB, GPIOB, GPIOC, GPIOC, GPIOC, GPIOC, GPIOC, GPIOC,
};
static const uint32_t channel_pins[] = {
    GPIO_PIN_0, GPIO_PIN_1, GPIO_PIN_2, GPIO_PIN_3, GPIO_PIN_4, GPIO_PIN_5,
    GPIO_PIN_6, GPIO_PIN_7, GPIO_PIN_0, GPIO_PIN_1, GPIO_PIN_0, GPIO_PIN_1,
    GPIO_PIN_2, GPIO_PIN_3, GPIO_PIN_4, GPIO_PIN_5,
};
_Static_assert(M_ARRAY_SIZE(channel_ports) == ADC_NUM_CHANNELS &&
                   M_ARRAY_SIZE(channel_pins) == ADC_NUM_CHANNELS,
               "Invalid number of ADC channels");

#if ADC_NUM_MUX_INPUTS > 0
static const uint8_t mux_input_channels[] = ADC_MUX_INPUT_CHANNELS;
_Static_assert(M_ARRAY_SIZE(mux_input_channels) == ADC_NUM_MUX_INPUTS,
               "Invalid number of ADC multiplexer inputs");

static const uint32_t mux_select_ports[] = ADC_MUX_SELECT_PORTS;
static const uint32_t mux_select_pins[] = ADC_MUX_SELECT_PINS;
_Static_assert(M_ARRAY_SIZE(mux_select_ports) == ADC_NUM_MUX_SELECT_PINS &&
                   M_ARRAY_SIZE(mux_select_pins) == ADC_NUM_MUX_SELECT_PINS,
               "Invalid number of multiplexer select pins");

// Key index + 1 for each multiplexer state and input (0: no key)
static const uint16_t mux_input_matrix[][ADC_NUM_MUX_INPUTS] = ADC_MUX_INPUT_MATRIX;

#if defined(ADC_MUX_ONE_HOT)
#error "gd32f4xx: binary multiplexer addresses only"
#endif
#define MUX_STATES (1 << ADC_NUM_MUX_SELECT_PINS)
_Static_assert(M_ARRAY_SIZE(mux_input_matrix) == MUX_STATES,
               "Invalid number of multiplexer select pins");

#if defined(ADC_MUX_ENABLE_PORTS)
// Active-low multiplexer enables, all on while scanning
static const uint32_t mux_enable_ports[] = ADC_MUX_ENABLE_PORTS;
static const uint32_t mux_enable_pins[] = ADC_MUX_ENABLE_PINS;
_Static_assert(M_ARRAY_SIZE(mux_enable_ports) == M_ARRAY_SIZE(mux_enable_pins),
               "ADC_MUX_ENABLE_PORTS and ADC_MUX_ENABLE_PINS differ in length");
#endif

/**
 * @brief Drive the address lines for a multiplexer state
 */
static inline void analog_mux_select(uint32_t state) {
  for (uint32_t i = 0; i < ADC_NUM_MUX_SELECT_PINS; i++) {
    if ((state >> i) & 1)
      GPIO_BOP(mux_select_ports[i]) = mux_select_pins[i];
    else
      GPIO_BC(mux_select_ports[i]) = mux_select_pins[i];
  }
}
#endif

#if ADC_NUM_RAW_INPUTS > 0
static const uint8_t raw_input_channels[] = ADC_RAW_INPUT_CHANNELS;
_Static_assert(M_ARRAY_SIZE(raw_input_channels) == ADC_NUM_RAW_INPUTS,
               "Invalid number of ADC raw inputs");
static const uint16_t raw_input_vector[] = ADC_RAW_INPUT_VECTOR;
_Static_assert(M_ARRAY_SIZE(raw_input_vector) == ADC_NUM_RAW_INPUTS,
               "Invalid number of ADC raw inputs");
#endif

#define ADC_NUM_CONVERSIONS                                                    \
  (ADC_NUM_MUX_INPUTS * ADC_OVERSAMPLE + ADC_NUM_RAW_INPUTS)
_Static_assert(ADC_OVERSAMPLE >= 1 && ADC_NUM_CONVERSIONS <= 16,
               "The ADC regular sequence holds at most 16 conversions");

#if defined(ANALOG_FOLD_LEVEL)
// Hall sensors whose output is centred on ANALOG_FOLD_LEVEL with no field
// (2048 on the Wooting 80HE, openwoot's ZeroLevel<2048>): the reading moves
// away from it in either direction depending on the magnet's pole. Folding
// it (level + |reading - level|) makes every key read higher when pressed,
// whichever way its magnet sits.
static inline uint16_t analog_fold(uint32_t v) {
  const uint32_t d = v >= ANALOG_FOLD_LEVEL ? v - ANALOG_FOLD_LEVEL : ANALOG_FOLD_LEVEL - v;
  const uint32_t f = ANALOG_FOLD_LEVEL + d;
  return (uint16_t)(f > ADC_MAX_VALUE ? ADC_MAX_VALUE : f);
}
#else
#define analog_fold(v) ((uint16_t)(v))
#endif

// DMA1 channel 0 interrupt flags (INTF0 bits 0-5: FEE, -, SDE, TAE, HTF, FTF)
#define DMA_CH0_FLAGS 0x3DU
#define DMA_CH0_FTF BIT(5)
#define DMA_CH0_TAE BIT(3)

static volatile bool adc_initialized = false;
__attribute__((aligned(8))) static volatile uint16_t adc_buffer[ADC_NUM_CONVERSIONS];
static volatile uint16_t adc_values[NUM_KEYS];
static volatile uint32_t adc_frame_count = 0;
static volatile uint32_t adc_frame_cycles = 0;
#if ADC_NUM_MUX_INPUTS > 0
#define ADC_MAX_COLUMNS 16
static volatile uint32_t adc_column_seq[ADC_MAX_COLUMNS];
static volatile uint32_t adc_column_cycles[ADC_MAX_COLUMNS];
static volatile uint8_t current_mux_channel = 0;
#endif
// For the stall check in analog_task
static uint32_t analog_seen_frames, analog_seen_ms;

/**
 * @brief Convert the regular sequence once (DMA moves the results)
 */
static void analog_start_sequence(void) {
  DMA_CHCTL(DMA1, DMA_CH0) &= ~DMA_CHXCTL_CHEN;
  for (uint32_t i = 0; (DMA_CHCTL(DMA1, DMA_CH0) & DMA_CHXCTL_CHEN) && i < 1000; i++)
    ;
  DMA_INTC0(DMA1) = DMA_CH0_FLAGS;
  DMA_CHCNT(DMA1, DMA_CH0) = ADC_NUM_CONVERSIONS;
  DMA_CHCTL(DMA1, DMA_CH0) |= DMA_CHXCTL_CHEN;
  // Re-arm the ADC's DMA requests (they stop after the last transfer, DDM = 0)
  ADC_CTL1(ADC0) &= ~ADC_CTL1_DMA;
  ADC_CTL1(ADC0) |= ADC_CTL1_DMA;
  ADC_STAT(ADC0) = 0;
  ADC_CTL1(ADC0) |= ADC_CTL1_SWRCST;
}

#if ADC_NUM_MUX_INPUTS > 0
/**
 * @brief TIMER9 one pulse of ADC_SAMPLE_DELAY us (timer clock = APB2 x 2 =
 * 200 MHz = F_CPU)
 */
static inline void analog_settle_then_start(void) {
  TIMER_CNT(TIMER9) = 0;
  TIMER_CTL0(TIMER9) |= TIMER_CTL0_CEN;
}
#endif

void analog_init(void) {
  rcu_periph_clock_enable(RCU_ADC0);
  rcu_periph_clock_enable(RCU_DMA1);
  rcu_periph_clock_enable(RCU_GPIOA);
  rcu_periph_clock_enable(RCU_GPIOB);
  rcu_periph_clock_enable(RCU_GPIOC);
  rcu_periph_clock_enable(RCU_GPIOD);

  // ADC: HCLK / 5 = 40 MHz (the GD32F4's limit, openwoot's setting)
  adc_deinit();
  adc_clock_config(ADC_ADCCK_HCLK_DIV5);
  adc_resolution_config(ADC0, ADC_RESOLUTION_GD);
  adc_data_alignment_config(ADC0, ADC_DATAALIGN_RIGHT);
  adc_special_function_config(ADC0, ADC_SCAN_MODE, ENABLE);
  adc_special_function_config(ADC0, ADC_CONTINUOUS_MODE, DISABLE);
  adc_external_trigger_config(ADC0, ADC_REGULAR_CHANNEL, EXTERNAL_TRIGGER_DISABLE);
  adc_end_of_conversion_config(ADC0, ADC_EOC_SET_CONVERSION);
  adc_channel_length_config(ADC0, ADC_REGULAR_CHANNEL, ADC_NUM_CONVERSIONS);

#if ADC_NUM_MUX_INPUTS > 0
  for (uint32_t i = 0; i < ADC_NUM_MUX_INPUTS; i++) {
    const uint8_t ch = mux_input_channels[i];
    for (uint32_t s = 0; s < ADC_OVERSAMPLE; s++)
      adc_regular_channel_config(ADC0, (uint8_t)(s * ADC_NUM_MUX_INPUTS + i), ch,
                                 ADC_NUM_SAMPLE_CYCLES);
    gpio_mode_set(channel_ports[ch], GPIO_MODE_ANALOG, GPIO_PUPD_NONE, channel_pins[ch]);
  }

  // Address lines: level first, then output
  for (uint32_t i = 0; i < ADC_NUM_MUX_SELECT_PINS; i++) {
    GPIO_BC(mux_select_ports[i]) = mux_select_pins[i];
    gpio_output_options_set(mux_select_ports[i], GPIO_OTYPE_PP, GPIO_OSPEED_50MHZ,
                            mux_select_pins[i]);
    gpio_mode_set(mux_select_ports[i], GPIO_MODE_OUTPUT, GPIO_PUPD_NONE,
                  mux_select_pins[i]);
  }
  analog_mux_select(0);

#if defined(ADC_MUX_ENABLE_PORTS)
  // Enables: off (high) as outputs first, then all on together
  for (uint32_t i = 0; i < M_ARRAY_SIZE(mux_enable_ports); i++) {
    GPIO_BOP(mux_enable_ports[i]) = mux_enable_pins[i];
    gpio_output_options_set(mux_enable_ports[i], GPIO_OTYPE_PP, GPIO_OSPEED_50MHZ,
                            mux_enable_pins[i]);
    gpio_mode_set(mux_enable_ports[i], GPIO_MODE_OUTPUT, GPIO_PUPD_NONE,
                  mux_enable_pins[i]);
  }
  for (uint32_t i = 0; i < M_ARRAY_SIZE(mux_enable_ports); i++)
    GPIO_BC(mux_enable_ports[i]) = mux_enable_pins[i];
#endif
#endif

#if ADC_NUM_RAW_INPUTS > 0
  for (uint32_t i = 0; i < ADC_NUM_RAW_INPUTS; i++) {
    const uint8_t ch = raw_input_channels[i];
    adc_regular_channel_config(ADC0, (uint8_t)(ADC_NUM_MUX_INPUTS * ADC_OVERSAMPLE + i),
                               ch, ADC_NUM_SAMPLE_CYCLES);
    gpio_mode_set(channel_ports[ch], GPIO_MODE_ANALOG, GPIO_PUPD_NONE, channel_pins[ch]);
  }
#endif

  // DMA1 channel 0, sub-peripheral 0 = ADC0; one sequence per start
  dma_deinit(DMA1, DMA_CH0);
  dma_single_data_parameter_struct dma_init;
  dma_single_data_para_struct_init(&dma_init);
  dma_init.periph_addr = (uint32_t)&ADC_RDATA(ADC0);
  dma_init.periph_inc = DMA_PERIPH_INCREASE_DISABLE;
  dma_init.memory0_addr = (uint32_t)adc_buffer;
  dma_init.memory_inc = DMA_MEMORY_INCREASE_ENABLE;
  dma_init.periph_memory_width = DMA_PERIPH_WIDTH_16BIT;
  dma_init.circular_mode = DMA_CIRCULAR_MODE_DISABLE;
  dma_init.direction = DMA_PERIPH_TO_MEMORY;
  dma_init.number = ADC_NUM_CONVERSIONS;
  dma_init.priority = DMA_PRIORITY_ULTRA_HIGH;
  dma_single_data_mode_init(DMA1, DMA_CH0, &dma_init);
  dma_channel_subperipheral_select(DMA1, DMA_CH0, DMA_SUBPERI0);
  dma_interrupt_enable(DMA1, DMA_CH0, DMA_CHXCTL_FTFIE);

  adc_dma_request_after_last_disable(ADC0);
  adc_dma_mode_enable(ADC0);
  adc_enable(ADC0);
  timer_delay(1);
  // Offset calibration (GigaDevice's examples do this after enabling)
  ADC_CTL1(ADC0) |= ADC_CTL1_RSTCLB;
  for (uint32_t i = 0; (ADC_CTL1(ADC0) & ADC_CTL1_RSTCLB) && i < 1000000; i++)
    ;
  ADC_CTL1(ADC0) |= ADC_CTL1_CLB;
  for (uint32_t i = 0; (ADC_CTL1(ADC0) & ADC_CTL1_CLB) && i < 1000000; i++)
    ;

#if ADC_NUM_MUX_INPUTS > 0
  // TIMER9: one pulse of the settle delay, interrupt on its end
  rcu_periph_clock_enable(RCU_TIMER9);
  TIMER_CTL0(TIMER9) = 0;
  TIMER_PSC(TIMER9) = 0;
  TIMER_CAR(TIMER9) = (F_CPU / 1000000) * ADC_SAMPLE_DELAY - 1;
  // Update source: overflow only, so the UPG that loads the prescaler raises
  // no interrupt; single pulse: the counter stops at the update
  TIMER_CTL0(TIMER9) = TIMER_CTL0_UPS | TIMER_CTL0_SPM;
  TIMER_SWEVG(TIMER9) = TIMER_SWEVG_UPG;
  TIMER_INTF(TIMER9) = 0;
  TIMER_DMAINTEN(TIMER9) = TIMER_DMAINTEN_UPIE;
  NVIC_EnableIRQ(TIMER0_UP_TIMER9_IRQn);
#endif
  NVIC_EnableIRQ(DMA1_Channel0_IRQn);

#if ADC_NUM_MUX_INPUTS > 0
  // The first sequence waits for the settle delay like every later one
  analog_settle_then_start();
#else
  analog_start_sequence();
#endif

  // Wait for every key to have a value (the watchdog catches a stalled scan)
  while (!adc_initialized)
    ;
  analog_seen_frames = adc_frame_count;
  analog_seen_ms = timer_read();
}

void analog_task(void) {
  // A scan that stops (a DMA transfer error, a missed interrupt) is started
  // again instead of leaving every key frozen
  const uint32_t frames = adc_frame_count;
  if (frames != analog_seen_frames) {
    analog_seen_frames = frames;
    analog_seen_ms = timer_read();
  } else if (timer_elapsed(analog_seen_ms) >= 20) {
    analog_seen_ms = timer_read();
    __disable_irq();
#if ADC_NUM_MUX_INPUTS > 0
    analog_settle_then_start();
#else
    analog_start_sequence();
#endif
    __enable_irq();
  }
}

uint16_t analog_read(uint8_t key) { return adc_values[key]; }

uint32_t analog_num_keys(void) { return NUM_KEYS; }

uint32_t analog_frame_count(void) { return adc_frame_count; }

uint32_t analog_frame_cycles(void) { return adc_frame_cycles; }

uint32_t analog_num_columns(void) {
#if ADC_NUM_MUX_INPUTS > 0 && ADC_NUM_RAW_INPUTS == 0
  return MUX_STATES <= ADC_MAX_COLUMNS ? MUX_STATES : 0;
#else
  return 0;
#endif
}

uint32_t analog_column_keys(uint32_t column, uint8_t *keys) {
  uint32_t n = 0;
#if ADC_NUM_MUX_INPUTS > 0
  if (column >= MUX_STATES)
    return 0;
  for (uint32_t i = 0; i < ADC_NUM_MUX_INPUTS; i++) {
    const uint16_t key = mux_input_matrix[column][i];
    if (key && key <= NUM_KEYS && n < NUM_KEYS)
      keys[n++] = (uint8_t)(key - 1);
  }
#else
  (void)column;
  (void)keys;
#endif
  return n;
}

uint32_t analog_column_seq(uint32_t column) {
#if ADC_NUM_MUX_INPUTS > 0
  return column < ADC_MAX_COLUMNS ? adc_column_seq[column] : 0;
#else
  (void)column;
  return 0;
#endif
}

uint32_t analog_column_cycles(uint32_t column) {
#if ADC_NUM_MUX_INPUTS > 0
  return column < ADC_MAX_COLUMNS ? adc_column_cycles[column] : 0;
#else
  (void)column;
  return 0;
#endif
}

#if ADC_NUM_MUX_INPUTS > 0
static inline uint32_t analog_input_value(uint32_t i) {
  uint32_t sum = 0;
  for (uint32_t s = 0; s < ADC_OVERSAMPLE; s++)
    sum += adc_buffer[s * ADC_NUM_MUX_INPUTS + i];
  return analog_fold((sum + ADC_OVERSAMPLE / 2) / ADC_OVERSAMPLE);
}
#if defined(ANALOG_HAS_LIVE)
#include "../gd32f30x/analog_live_gd.h"
#endif
#endif

static inline void analog_frame_done(void) {
  adc_frame_cycles = board_cycle_count();
  adc_frame_count = adc_frame_count + 1;
}

//--------------------------------------------------------------------+
// Interrupt Handlers
//--------------------------------------------------------------------+

void DMA1_Channel0_IRQHandler(void) {
  const uint32_t flags = DMA_INTF0(DMA1);
  DMA_INTC0(DMA1) = DMA_CH0_FLAGS;
  if (!(flags & DMA_CH0_FTF))
    // Only a transfer error can get here; analog_task restarts the scan
    return;

#if defined(ANALOG_HAS_LIVE)
  if (adc_live_now) {
    // (The column that waited for it goes on)
    analog_mux_select(current_mux_channel);
    analog_settle_then_start();
    analog_live_done();
    return;
  }
#endif
#if ADC_NUM_MUX_INPUTS > 0
  const uint32_t column = current_mux_channel;
  for (uint32_t i = 0; i < ADC_NUM_MUX_INPUTS; i++) {
    const uint16_t key = mux_input_matrix[column][i];
    if (key && key <= NUM_KEYS) {
      adc_values[key - 1] = (uint16_t)analog_input_value(i);
    }
  }
#endif

#if ADC_NUM_RAW_INPUTS > 0
  for (uint32_t i = 0; i < ADC_NUM_RAW_INPUTS; i++) {
    const uint16_t key = raw_input_vector[i];
    if (key && key <= NUM_KEYS)
      adc_values[key - 1] = analog_fold(adc_buffer[ADC_NUM_MUX_INPUTS * ADC_OVERSAMPLE + i]);
  }
#endif

#if ADC_NUM_MUX_INPUTS > 0
  if (column < ADC_MAX_COLUMNS) {
    adc_column_cycles[column] = board_cycle_count();
    adc_column_seq[column] = adc_column_seq[column] + 1;
  }
#if defined(ANALOG_HAS_LIVE)
  if (column == adc_live_own_column)
    analog_live_own(column);
#endif
  const uint8_t next = (uint8_t)((column + 1) % MUX_STATES);
  current_mux_channel = next;
  adc_initialized |= (next == 0);
  if (next == 0)
    analog_frame_done();
#if defined(ANALOG_HAS_LIVE)
  if (adc_live_n && analog_live_due(column, next)) {
    adc_live_now = true;
    analog_mux_select(adc_live_run.column);
  } else
#endif
    analog_mux_select(next);
  analog_settle_then_start();
#else
  adc_initialized = true;
  analog_frame_done();
  analog_start_sequence();
#endif
}

#if ADC_NUM_MUX_INPUTS > 0
void TIMER0_UP_TIMER9_IRQHandler(void) {
  TIMER_INTF(TIMER9) = ~TIMER_INTF_UPIF;
  analog_start_sequence();
}
#endif
