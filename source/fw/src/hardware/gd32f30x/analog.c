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

// GD32F30x analog front end, the same scheme as the gd32f4xx driver: ADC0
// converts every multiplexer input in one regular sequence (each conversion
// oversampled 8 times by the ADC itself), DMA0 channel 0 moves the results,
// and its transfer-finished interrupt hands the column to the matrix, sets
// the next multiplexer address and starts TIMER6 for the settle delay;
// TIMER6's update interrupt starts the next sequence.
//
// Wooting 60HE+ wiring (openwoot boards/wooting-60he-plus/src/scan.rs, MIT,
// taken by openwoot from the stock firmware, not tried on a keyboard by
// anyone): four 16:1 multiplexers share the address lines PB0, PB1, PB10,
// PB11 and each has its own ADC input (PA0-PA3) and an active-low enable
// (PB8, PB9, PC13, PC14). A reference voltage on PA4 (channel 4) is
// converted with every address (ADC_REFERENCE_CHANNEL); a sensor reads that
// level with no magnet and moves away from it either way, so readings are
// folded around it (openwoot's MeasuredReference<2482>: 2482 when the
// reference reads 0).

#include "hardware/hardware.h"

#include "gd32f30x.h"

#if defined(SOUL_BOARD_BLOCK)
#error "gd32f30x: the Soul board block is not supported"
#endif

// GPIO ports and pins of ADC0 channels 0-15 (as on the STM32F1/F4)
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
#error "gd32f30x: binary multiplexer addresses only"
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

// One rank per multiplexer input and raw input (the ADC oversamples each
// conversion itself), then the reference channel if the board has one
#if defined(ADC_REFERENCE_CHANNEL)
#define ADC_NUM_REFERENCE 1
#else
#define ADC_NUM_REFERENCE 0
#endif
#define ADC_REFERENCE_RANK (ADC_NUM_MUX_INPUTS + ADC_NUM_RAW_INPUTS)
#define ADC_NUM_CONVERSIONS (ADC_REFERENCE_RANK + ADC_NUM_REFERENCE)
_Static_assert(ADC_NUM_CONVERSIONS <= 16,
               "The ADC regular sequence holds at most 16 conversions");

#if defined(ADC_REFERENCE_CHANNEL)
// Hall sensors centred on a measured reference level with no field (the
// Wooting 60HE+'s PA4): the reading moves away from it in either direction
// depending on the magnet's pole. Folding it (ANALOG_FOLD_BASE + |reading -
// reference|) makes every key read higher when pressed, whichever way its
// magnet sits, on the same scale as the gd32f4xx driver's fold.
#if !defined(ANALOG_FOLD_BASE)
#define ANALOG_FOLD_BASE 2048
#endif
#if !defined(ANALOG_REFERENCE_FALLBACK)
#define ANALOG_REFERENCE_FALLBACK 2482
#endif
static inline uint16_t analog_fold_at(uint32_t v, uint32_t level) {
  const uint32_t d = v >= level ? v - level : level - v;
  const uint32_t f = ANALOG_FOLD_BASE + d;
  return (uint16_t)(f > ADC_MAX_VALUE ? ADC_MAX_VALUE : f);
}
#elif defined(ANALOG_FOLD_LEVEL)
static inline uint16_t analog_fold_at(uint32_t v, uint32_t level) {
  const uint32_t d = v >= level ? v - level : level - v;
  const uint32_t f = level + d;
  return (uint16_t)(f > ADC_MAX_VALUE ? ADC_MAX_VALUE : f);
}
#else
#define analog_fold_at(v, level) ((uint16_t)(v))
#endif

// DMA0 channel 0 interrupt flags (INTF bits 0-3: GIF, FTFIF, HTFIF, ERRIF)
#define DMA_CH0_FLAGS 0xFU
#define DMA_CH0_FTF BIT(1)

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
  DMA_CHCTL(DMA0, DMA_CH0) &= ~DMA_CHXCTL_CHEN;
  DMA_INTC(DMA0) = DMA_CH0_FLAGS;
  DMA_CHCNT(DMA0, DMA_CH0) = ADC_NUM_CONVERSIONS;
  DMA_CHCTL(DMA0, DMA_CH0) |= DMA_CHXCTL_CHEN;
  ADC_STAT(ADC0) = 0;
  ADC_CTL1(ADC0) |= ADC_CTL1_SWRCST;
}

#if ADC_NUM_MUX_INPUTS > 0
/**
 * @brief TIMER6 one pulse of ADC_SAMPLE_DELAY us (timer clock = APB1 x 2 =
 * 120 MHz = F_CPU)
 */
static inline void analog_settle_then_start(void) {
  TIMER_CNT(TIMER6) = 0;
  TIMER_CTL0(TIMER6) |= TIMER_CTL0_CEN;
}
#endif

void analog_init(void) {
  rcu_periph_clock_enable(RCU_ADC0);
  rcu_periph_clock_enable(RCU_DMA0);
  rcu_periph_clock_enable(RCU_GPIOA);
  rcu_periph_clock_enable(RCU_GPIOB);
  rcu_periph_clock_enable(RCU_GPIOC);

  // ADC: APB2 / 4 = 30 MHz (limit 40 MHz; openwoot's setting)
  adc_deinit(ADC0);
  rcu_adc_clock_config(RCU_CKADC_CKAPB2_DIV4);
  adc_mode_config(ADC_MODE_FREE);
  adc_data_alignment_config(ADC0, ADC_DATAALIGN_RIGHT);
  adc_special_function_config(ADC0, ADC_SCAN_MODE, ENABLE);
  adc_special_function_config(ADC0, ADC_CONTINUOUS_MODE, DISABLE);
  adc_external_trigger_source_config(ADC0, ADC_REGULAR_CHANNEL, ADC0_1_2_EXTTRIG_REGULAR_NONE);
  adc_external_trigger_config(ADC0, ADC_REGULAR_CHANNEL, ENABLE);
  adc_channel_length_config(ADC0, ADC_REGULAR_CHANNEL, ADC_NUM_CONVERSIONS);
  // 12 bits; every conversion oversampled by the ADC, all at once per trigger
  adc_resolution_config(ADC0, ADC_RESOLUTION_12B);
  adc_oversample_mode_config(ADC0, ADC_OVERSAMPLING_ALL_CONVERT, ADC_HW_OVERSAMPLE_SHIFT,
                             ADC_HW_OVERSAMPLE_RATIO);
  adc_oversample_mode_enable(ADC0);

#if ADC_NUM_MUX_INPUTS > 0
  for (uint32_t i = 0; i < ADC_NUM_MUX_INPUTS; i++) {
    const uint8_t ch = mux_input_channels[i];
    adc_regular_channel_config(ADC0, (uint8_t)i, ch, ADC_NUM_SAMPLE_CYCLES);
    gpio_init(channel_ports[ch], GPIO_MODE_AIN, GPIO_OSPEED_2MHZ, channel_pins[ch]);
  }

  // Address lines: level first, then output
  for (uint32_t i = 0; i < ADC_NUM_MUX_SELECT_PINS; i++) {
    GPIO_BC(mux_select_ports[i]) = mux_select_pins[i];
    gpio_init(mux_select_ports[i], GPIO_MODE_OUT_PP, GPIO_OSPEED_50MHZ, mux_select_pins[i]);
  }
  analog_mux_select(0);

#if defined(ADC_MUX_ENABLE_PORTS)
  // Enables: off (high) as outputs first, then all on together. PC13-PC15
  // may only drive 2 MHz outputs (GigaDevice manual), so all enables do.
  for (uint32_t i = 0; i < M_ARRAY_SIZE(mux_enable_ports); i++) {
    GPIO_BOP(mux_enable_ports[i]) = mux_enable_pins[i];
    gpio_init(mux_enable_ports[i], GPIO_MODE_OUT_PP, GPIO_OSPEED_2MHZ, mux_enable_pins[i]);
  }
  for (uint32_t i = 0; i < M_ARRAY_SIZE(mux_enable_ports); i++)
    GPIO_BC(mux_enable_ports[i]) = mux_enable_pins[i];
#endif
#endif

#if ADC_NUM_RAW_INPUTS > 0
  for (uint32_t i = 0; i < ADC_NUM_RAW_INPUTS; i++) {
    const uint8_t ch = raw_input_channels[i];
    adc_regular_channel_config(ADC0, (uint8_t)(ADC_NUM_MUX_INPUTS + i), ch, ADC_NUM_SAMPLE_CYCLES);
    gpio_init(channel_ports[ch], GPIO_MODE_AIN, GPIO_OSPEED_2MHZ, channel_pins[ch]);
  }
#endif

#if defined(ADC_REFERENCE_CHANNEL)
  adc_regular_channel_config(ADC0, (uint8_t)ADC_REFERENCE_RANK, ADC_REFERENCE_CHANNEL,
                             ADC_NUM_SAMPLE_CYCLES);
  gpio_init(channel_ports[ADC_REFERENCE_CHANNEL], GPIO_MODE_AIN, GPIO_OSPEED_2MHZ,
            channel_pins[ADC_REFERENCE_CHANNEL]);
#endif

  // DMA0 channel 0 (ADC0's request line); one sequence per start
  dma_deinit(DMA0, DMA_CH0);
  dma_parameter_struct dma_init_s;
  dma_struct_para_init(&dma_init_s);
  dma_init_s.periph_addr = (uint32_t)&ADC_RDATA(ADC0);
  dma_init_s.periph_width = DMA_PERIPHERAL_WIDTH_16BIT;
  dma_init_s.periph_inc = DMA_PERIPH_INCREASE_DISABLE;
  dma_init_s.memory_addr = (uint32_t)adc_buffer;
  dma_init_s.memory_width = DMA_MEMORY_WIDTH_16BIT;
  dma_init_s.memory_inc = DMA_MEMORY_INCREASE_ENABLE;
  dma_init_s.direction = DMA_PERIPHERAL_TO_MEMORY;
  dma_init_s.number = ADC_NUM_CONVERSIONS;
  dma_init_s.priority = DMA_PRIORITY_ULTRA_HIGH;
  dma_init(DMA0, DMA_CH0, &dma_init_s);
  dma_circulation_disable(DMA0, DMA_CH0);
  DMA_CHCTL(DMA0, DMA_CH0) |= DMA_CHXCTL_FTFIE;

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
  // TIMER6: one pulse of the settle delay, interrupt on its end
  rcu_periph_clock_enable(RCU_TIMER6);
  TIMER_CTL0(TIMER6) = 0;
  TIMER_PSC(TIMER6) = 0;
  TIMER_CAR(TIMER6) = (F_CPU / 1000000) * ADC_SAMPLE_DELAY - 1;
  TIMER_CTL0(TIMER6) = TIMER_CTL0_UPS | TIMER_CTL0_SPM;
  TIMER_SWEVG(TIMER6) = TIMER_SWEVG_UPG;
  TIMER_INTF(TIMER6) = 0;
  TIMER_DMAINTEN(TIMER6) = TIMER_DMAINTEN_UPIE;
  NVIC_EnableIRQ(TIMER6_IRQn);
#endif
  NVIC_EnableIRQ(DMA0_Channel0_IRQn);

#if ADC_NUM_MUX_INPUTS > 0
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

/**
 * @brief The level with no magnet, from the sequence that is in
 */
static inline uint32_t analog_level(void) {
#if defined(ADC_REFERENCE_CHANNEL)
  const uint32_t ref = adc_buffer[ADC_REFERENCE_RANK];
  return ref ? ref : ANALOG_REFERENCE_FALLBACK;
#elif defined(ANALOG_FOLD_LEVEL)
  return ANALOG_FOLD_LEVEL;
#else
  return 0;
#endif
}

#if defined(ANALOG_HAS_LIVE)
static inline uint32_t analog_input_value(uint32_t i) {
  return analog_fold_at(adc_buffer[i], analog_level());
}
#include "analog_live_gd.h"
#endif

static inline void analog_frame_done(void) {
  adc_frame_cycles = board_cycle_count();
  adc_frame_count = adc_frame_count + 1;
}

//--------------------------------------------------------------------+
// Interrupt Handlers
//--------------------------------------------------------------------+

void DMA0_Channel0_IRQHandler(void) {
  const uint32_t flags = DMA_INTF(DMA0);
  DMA_INTC(DMA0) = DMA_CH0_FLAGS;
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
  const uint32_t level = analog_level();
  (void)level;

#if ADC_NUM_MUX_INPUTS > 0
  const uint32_t column = current_mux_channel;
  for (uint32_t i = 0; i < ADC_NUM_MUX_INPUTS; i++) {
    const uint16_t key = mux_input_matrix[column][i];
    if (key && key <= NUM_KEYS)
      adc_values[key - 1] = analog_fold_at(adc_buffer[i], level);
  }
#endif

#if ADC_NUM_RAW_INPUTS > 0
  for (uint32_t i = 0; i < ADC_NUM_RAW_INPUTS; i++) {
    const uint16_t key = raw_input_vector[i];
    if (key && key <= NUM_KEYS)
      adc_values[key - 1] = analog_fold_at(adc_buffer[ADC_NUM_MUX_INPUTS + i], level);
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
void TIMER6_IRQHandler(void) {
  TIMER_INTF(TIMER6) = ~TIMER_INTF_UPIF;
  analog_start_sequence();
}
#endif
