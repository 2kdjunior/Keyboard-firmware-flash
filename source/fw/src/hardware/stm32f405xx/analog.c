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

#include "hardware/hardware.h"

// Soul: a build without a pin map (SOUL_NO_BOARD) has its own driver in
// bytech.c that never touches a pin
#if !defined(SOUL_NO_BOARD)

#include "stm32f4xx_hal.h"

// GPIO ports for each ADC channel
static GPIO_TypeDef *channel_ports[] = {
    GPIOA, GPIOA, GPIOA, GPIOA, GPIOA, GPIOA, GPIOA, GPIOA,
    GPIOB, GPIOB, GPIOC, GPIOC, GPIOC, GPIOC, GPIOC, GPIOC,
};

_Static_assert(M_ARRAY_SIZE(channel_ports) == ADC_NUM_CHANNELS,
               "Invalid number of ADC channels");

// GPIO pins for each ADC channel
static const uint16_t channel_pins[] = {
    GPIO_PIN_0, GPIO_PIN_1, GPIO_PIN_2, GPIO_PIN_3, GPIO_PIN_4, GPIO_PIN_5,
    GPIO_PIN_6, GPIO_PIN_7, GPIO_PIN_0, GPIO_PIN_1, GPIO_PIN_0, GPIO_PIN_1,
    GPIO_PIN_2, GPIO_PIN_3, GPIO_PIN_4, GPIO_PIN_5,
};

_Static_assert(M_ARRAY_SIZE(channel_pins) == ADC_NUM_CHANNELS,
               "Invalid number of ADC channels");

#if defined(SOUL_BOARD_BLOCK)
// Soul: the pin and matrix tables come from the board block, which the Soul HE
// program fills in for each keyboard (see include/soul_board.h)
#include "soul_board.h"
#endif
#if ADC_NUM_MUX_INPUTS > 0
#if !defined(SOUL_BOARD_BLOCK)
// ADC channels connected to each multiplexer input
static const uint8_t mux_input_channels[] = ADC_MUX_INPUT_CHANNELS;

_Static_assert(M_ARRAY_SIZE(mux_input_channels) == ADC_NUM_MUX_INPUTS,
               "Invalid number of ADC multiplexer inputs");

#if !defined(ADC_MUX_SHIFT_REGISTER)
// GPIO ports for each multiplexer select pin
static GPIO_TypeDef *mux_select_ports[] = ADC_MUX_SELECT_PORTS;

_Static_assert(M_ARRAY_SIZE(mux_select_ports) == ADC_NUM_MUX_SELECT_PINS,
               "Invalid number of multiplexer select pins");

// GPIO pins for each multiplexer select pin
static const uint16_t mux_select_pins[] = ADC_MUX_SELECT_PINS;

_Static_assert(M_ARRAY_SIZE(mux_select_pins) == ADC_NUM_MUX_SELECT_PINS,
               "Invalid number of multiplexer select pins");
#endif

// Matrix containing the key index for each multiplexer input channel and each
// ADC channel. If the value is at least `NUM_KEYS`, the corresponding key is
// not connected.
static const uint16_t mux_input_matrix[][ADC_NUM_MUX_INPUTS] =
    ADC_MUX_INPUT_MATRIX;

#endif

#if defined(ADC_MUX_SHIFT_REGISTER)
// A shift register (74HC164) drives the columns: one state per column
#define ADC_MUX_NUM_STATES ADC_MUX_SHIFT_COLUMNS
#elif defined(ADC_MUX_ONE_HOT)
// One select line is active at a time (a column scan), one state per line
#define ADC_MUX_NUM_STATES ADC_NUM_MUX_SELECT_PINS
#if defined(ADC_MUX_ACTIVE_LOW)
#define ADC_MUX_LINE_ACTIVE GPIO_PIN_RESET
#define ADC_MUX_LINE_INACTIVE GPIO_PIN_SET
#else
#define ADC_MUX_LINE_ACTIVE GPIO_PIN_SET
#define ADC_MUX_LINE_INACTIVE GPIO_PIN_RESET
#endif
#else
// The select lines carry a binary address
#define ADC_MUX_NUM_STATES (1 << ADC_NUM_MUX_SELECT_PINS)
#endif

#if !defined(SOUL_BOARD_BLOCK)
_Static_assert(M_ARRAY_SIZE(mux_input_matrix) == ADC_MUX_NUM_STATES,
               "Invalid number of multiplexer select pins");
#endif

#if defined(SOUL_BOARD_BLOCK)
#define MUX_COLS ((uint32_t)soul_board.num_cols)
#define MUX_PORT(i) ((GPIO_TypeDef *)(GPIOA_BASE + 0x400u * soul_board.col_port[i]))
#define MUX_PIN(i) ((uint16_t)(1u << soul_board.col_pin[i]))
#define MUX_CH(i) (soul_board.row_channel[i])
#define MUX_KEY(c, i) ((uint16_t)(soul_board.matrix[c][i] < NUM_KEYS ? soul_board.matrix[c][i] + 1 : 0))
#if defined(ADC_MUX_ONE_HOT) && !defined(ADC_MUX_SHIFT_REGISTER)
#define MUX_STATES MUX_COLS
#else
#error "the Soul board block needs a one-hot column scan"
#endif
#else
#define MUX_COLS ADC_NUM_MUX_SELECT_PINS
#define MUX_PORT(i) (mux_select_ports[i])
#define MUX_PIN(i) (mux_select_pins[i])
#define MUX_CH(i) (mux_input_channels[i])
#define MUX_KEY(c, i) (mux_input_matrix[c][i])
#define MUX_STATES ADC_MUX_NUM_STATES
#endif

/**
 * @brief Drive the select lines for a multiplexer state
 *
 * @param state Multiplexer state
 *
 * @return None
 */
#if defined(ADC_MUX_SHIFT_REGISTER)
#if !defined(ADC_MUX_SHIFT_EDGE_NOPS)
// Wait after each edge on DS/CP/MR: 16 cycles is 190-220 ns at 72-84 MHz, far
// over the 74HC164's setup, hold and pulse widths at 3.3 V (tens of ns)
#define ADC_MUX_SHIFT_EDGE_NOPS 16
#endif

static inline __attribute__((always_inline)) void
analog_shift_pin(GPIO_TypeDef *port, uint16_t pin, bool high) {
  port->BSRR = high ? (uint32_t)pin : (uint32_t)pin << 16;
  for (uint32_t i = 0; i < ADC_MUX_SHIFT_EDGE_NOPS; i++)
    __NOP();
}

/**
 * @brief Clock one bit into the shift register (data on DS, rising CP)
 */
static void analog_shift_bit(bool bit) {
  analog_shift_pin(ADC_MUX_SHIFT_DS_PORT, ADC_MUX_SHIFT_DS_PIN, bit);
  analog_shift_pin(ADC_MUX_SHIFT_CP_PORT, ADC_MUX_SHIFT_CP_PIN, true);
  analog_shift_pin(ADC_MUX_SHIFT_CP_PORT, ADC_MUX_SHIFT_CP_PIN, false);
}
#endif

#if defined(ADC_MUX_ONE_HOT) && !defined(ADC_MUX_SHIFT_REGISTER)
// The select lines' ports, each with the BSRR word that releases all of its
// lines (r6): the ADC interrupt releases every line with one write per port
// instead of a HAL call per line (about 200 instructions on the MAD68 HE,
// in the interrupt before the settle timer starts, every column)
#define MUX_MAX_PORTS 9
static GPIO_TypeDef *mux_ports[MUX_MAX_PORTS];
static uint32_t mux_release[MUX_MAX_PORTS];
static uint32_t mux_num_ports;
// A select line on a port past the table (a damaged board block): line by
// line as before
static bool mux_by_line;

static uint32_t mux_bsrr(uint16_t pin, GPIO_PinState level) {
  // As HAL_GPIO_WritePin: set in the low half, reset in the high half
  return level != GPIO_PIN_RESET ? (uint32_t)pin : (uint32_t)pin << 16;
}

static void analog_mux_ports_init(void) {
  mux_num_ports = 0;
  mux_by_line = false;
  for (uint32_t i = 0; i < MUX_COLS; i++) {
    GPIO_TypeDef *const port = MUX_PORT(i);
    uint32_t p = 0;
    while (p < mux_num_ports && mux_ports[p] != port)
      p++;
    if (p == mux_num_ports) {
      if (p == MUX_MAX_PORTS) {
        mux_by_line = true;
        return;
      }
      mux_ports[p] = port;
      mux_release[p] = 0;
      mux_num_ports++;
    }
    mux_release[p] |= mux_bsrr(MUX_PIN(i), ADC_MUX_LINE_INACTIVE);
  }
}
#endif

static void analog_mux_select(uint32_t state) {
#if defined(ADC_MUX_SHIFT_REGISTER)
  // A single "1" walks along the outputs (Keychron's 74HC164 column drive):
  // column 0 clears the chain (MR low), shifts the 1 in and then
  // ADC_MUX_SHIFT_START zeros; every later column moves it one output on.
  // The states always come in order 0, 1, 2, ... from the ADC interrupt.
  if (state == 0) {
    analog_shift_pin(ADC_MUX_SHIFT_MR_PORT, ADC_MUX_SHIFT_MR_PIN, false);
    analog_shift_pin(ADC_MUX_SHIFT_MR_PORT, ADC_MUX_SHIFT_MR_PIN, true);
    analog_shift_bit(true);
#if ADC_MUX_SHIFT_START > 0
    for (uint32_t i = 0; i < ADC_MUX_SHIFT_START; i++)
      analog_shift_bit(false);
#endif
  } else {
    analog_shift_bit(false);
  }
#elif defined(ADC_MUX_ONE_HOT)
  // Release every line before driving the new one, so two never overlap
  if (!mux_by_line) {
    for (uint32_t p = 0; p < mux_num_ports; p++)
      mux_ports[p]->BSRR = mux_release[p];
  } else {
    for (uint32_t i = 0; i < MUX_COLS; i++)
      HAL_GPIO_WritePin(MUX_PORT(i), MUX_PIN(i),
                        ADC_MUX_LINE_INACTIVE);
  }
  MUX_PORT(state)->BSRR = mux_bsrr(MUX_PIN(state), ADC_MUX_LINE_ACTIVE);
#else
  for (uint32_t i = 0; i < MUX_COLS; i++)
    HAL_GPIO_WritePin(MUX_PORT(i), MUX_PIN(i),
                      (GPIO_PinState)((state >> i) & 1));
#endif
}
#endif

#if ADC_NUM_RAW_INPUTS > 0
// ADC channels connected to each raw input
static const uint8_t raw_input_channels[] = ADC_RAW_INPUT_CHANNELS;

_Static_assert(M_ARRAY_SIZE(raw_input_channels) == ADC_NUM_RAW_INPUTS,
               "Invalid number of ADC raw inputs");

// Vector containing the key index for each raw input channel. If the value is
// at least `NUM_KEYS`, the corresponding key is not connected.
static const uint16_t raw_input_vector[] = ADC_RAW_INPUT_VECTOR;

_Static_assert(M_ARRAY_SIZE(raw_input_vector) == ADC_NUM_RAW_INPUTS,
               "Invalid number of ADC raw inputs");
#endif

#if !defined(ADC_CLOCK_PRESCALER)
// ADC clock = APB2 / 4 (21 MHz on the F405 at 168 MHz and the F401 at 84)
#define ADC_CLOCK_PRESCALER ADC_CLOCK_SYNC_PCLK_DIV4
#endif

#if defined(ANALOG_NUM_DIGITAL_KEYS)
// Keys on plain GPIOs (a knob's push switch), fed to the matrix as an ADC
// reading so the rest of the firmware treats them like any other key
static GPIO_TypeDef *const digital_ports[] = ANALOG_DIGITAL_PORTS;
static const uint16_t digital_pins[] = ANALOG_DIGITAL_PINS;
static const uint8_t digital_keys[] = ANALOG_DIGITAL_KEYS;
static const uint8_t digital_active_low[] = ANALOG_DIGITAL_ACTIVE_LOW;

_Static_assert(M_ARRAY_SIZE(digital_ports) == ANALOG_NUM_DIGITAL_KEYS &&
                   M_ARRAY_SIZE(digital_pins) == ANALOG_NUM_DIGITAL_KEYS &&
                   M_ARRAY_SIZE(digital_keys) == ANALOG_NUM_DIGITAL_KEYS &&
                   M_ARRAY_SIZE(digital_active_low) == ANALOG_NUM_DIGITAL_KEYS,
               "Invalid digital key tables");
_Static_assert(ANALOG_DIGITAL_REST <= ADC_MAX_VALUE &&
                   ANALOG_DIGITAL_PRESSED <= ADC_MAX_VALUE,
               "Digital key levels out of the ADC range");
#endif

static ADC_HandleTypeDef adc_handle;
static DMA_HandleTypeDef dma_handle;
#if ADC_NUM_MUX_INPUTS > 0
// We only need a timer to delay the multiplexer outputs
static TIM_HandleTypeDef tim_handle;
#endif

// Conversions in one regular sequence: every multiplexer input
// `ADC_OVERSAMPLE` times (interleaved), then each raw input once
#define ADC_NUM_CONVERSIONS                                                    \
  (ADC_NUM_MUX_INPUTS * ADC_OVERSAMPLE + ADC_NUM_RAW_INPUTS)

_Static_assert(ADC_OVERSAMPLE >= 1 && ADC_NUM_CONVERSIONS <= 16,
               "The ADC regular sequence holds at most 16 conversions");

#if defined(ADC_SKIP_FIRST_OVERSAMPLE)
// Leave the first of the `ADC_OVERSAMPLE` conversions of each multiplexer
// input out of the average (in case the settle delay turns out too short for
// it); off by default
_Static_assert(ADC_OVERSAMPLE >= 2,
               "ADC_SKIP_FIRST_OVERSAMPLE needs ADC_OVERSAMPLE >= 2");
#define ADC_FIRST_OVERSAMPLE 1
#else
#define ADC_FIRST_OVERSAMPLE 0
#endif
#define ADC_AVERAGED_OVERSAMPLE (ADC_OVERSAMPLE - ADC_FIRST_OVERSAMPLE)

// Set to true when `adc_values` is filled for the first time
static volatile bool adc_initialized = false;
// Buffer for DMA transfer
__attribute__((aligned(8))) static volatile uint16_t
    adc_buffer[ADC_NUM_CONVERSIONS];
// ADC values for each key
static volatile uint16_t adc_values[NUM_KEYS];
// Finished frames (every key read once more) and when the last one finished
static volatile uint32_t adc_frame_count = 0;
static volatile uint32_t adc_frame_cycles = 0;
#if ADC_NUM_MUX_INPUTS > 0
// Per column: conversions so far and when the last one went in
#define ADC_MAX_COLUMNS ANALOG_MAX_COLUMNS
static volatile uint32_t adc_column_seq[ADC_MAX_COLUMNS];
static volatile uint32_t adc_column_cycles[ADC_MAX_COLUMNS];
#endif

#if !defined(ADC_SKIP_FIRST_FRAMES)
// Whole frames thrown away before the readings count (Keychron's firmware
// drops 5: the first readings after the sensors power up are off)
#define ADC_SKIP_FIRST_FRAMES 0
#endif

#if defined(ANALOG_NUM_DIGITAL_KEYS)
/**
 * @brief Read the keys on plain GPIOs into `adc_values`
 */
static void analog_digital_read(void) {
  for (uint32_t i = 0; i < ANALOG_NUM_DIGITAL_KEYS; i++) {
    const bool high = (digital_ports[i]->IDR & digital_pins[i]) != 0;
    const bool down = digital_active_low[i] ? !high : high;
    adc_values[digital_keys[i]] =
        down ? ANALOG_DIGITAL_PRESSED : ANALOG_DIGITAL_REST;
  }
}
#endif

#if ADC_PARALLEL
static void analog_par_boot(void);
#endif
#if defined(ADC_QUICK_SETTLE)
static void analog_quick_boot(void);
static void analog_quick_leave(void);
#endif

void analog_init(void) {
  ADC_ChannelConfTypeDef channel_config = {0};

  // Enable peripheral clocks
  __HAL_RCC_ADC1_CLK_ENABLE();
  __HAL_RCC_DMA2_CLK_ENABLE();
  __HAL_RCC_GPIOA_CLK_ENABLE();
  __HAL_RCC_GPIOB_CLK_ENABLE();
  __HAL_RCC_GPIOC_CLK_ENABLE();
  __HAL_RCC_GPIOD_CLK_ENABLE();
#if ADC_NUM_MUX_INPUTS > 0
  __HAL_RCC_TIM10_CLK_ENABLE();
#endif

  // Initialize the ADC peripheral
  adc_handle.Instance = ADC1;
  adc_handle.Init.ClockPrescaler = ADC_CLOCK_PRESCALER;
  adc_handle.Init.Resolution = ADC_RESOLUTION_HAL;
  adc_handle.Init.ScanConvMode = ENABLE;
  adc_handle.Init.ContinuousConvMode = DISABLE;
  adc_handle.Init.DiscontinuousConvMode = DISABLE;
  adc_handle.Init.ExternalTrigConvEdge = ADC_EXTERNALTRIGCONVEDGE_NONE;
  adc_handle.Init.ExternalTrigConv = ADC_SOFTWARE_START;
  adc_handle.Init.DataAlign = ADC_DATAALIGN_RIGHT;
  adc_handle.Init.NbrOfConversion = ADC_NUM_CONVERSIONS;
  adc_handle.Init.DMAContinuousRequests = DISABLE;
  adc_handle.Init.EOCSelection = ADC_EOC_SINGLE_CONV;
  if (HAL_ADC_Init(&adc_handle) != HAL_OK)
    board_error_handler();

#if ADC_NUM_MUX_INPUTS > 0
  // Initialize the multiplexer input channels
  for (uint32_t i = 0; i < ADC_NUM_MUX_INPUTS; i++) {
    GPIO_InitTypeDef gpio_init = {0};

    channel_config.Channel = MUX_CH(i);
    channel_config.SamplingTime = ADC_NUM_SAMPLE_CYCLES;
    for (uint32_t s = 0; s < ADC_OVERSAMPLE; s++) {
      channel_config.Rank = s * ADC_NUM_MUX_INPUTS + i + 1;
      if (HAL_ADC_ConfigChannel(&adc_handle, &channel_config) != HAL_OK)
        board_error_handler();
    }

    gpio_init.Pin = channel_pins[MUX_CH(i)];
    gpio_init.Mode = GPIO_MODE_ANALOG;
    gpio_init.Pull = GPIO_NOPULL;
    HAL_GPIO_Init(channel_ports[MUX_CH(i)], &gpio_init);
  }

#if defined(ADC_MUX_SHIFT_REGISTER)
  // Shift register pins: outputs, low (MR low holds the chain cleared, so no
  // column is driven until the first select)
  {
    GPIO_TypeDef *const ports[] = {ADC_MUX_SHIFT_DS_PORT, ADC_MUX_SHIFT_CP_PORT,
                                   ADC_MUX_SHIFT_MR_PORT};
    const uint16_t pins[] = {ADC_MUX_SHIFT_DS_PIN, ADC_MUX_SHIFT_CP_PIN,
                             ADC_MUX_SHIFT_MR_PIN};
    for (uint32_t i = 0; i < 3; i++) {
      GPIO_InitTypeDef gpio_init = {0};
      gpio_init.Pin = pins[i];
      gpio_init.Mode = GPIO_MODE_OUTPUT_PP;
      gpio_init.Pull = GPIO_NOPULL;
      gpio_init.Speed = GPIO_SPEED_FREQ_HIGH;
      HAL_GPIO_WritePin(ports[i], pins[i], GPIO_PIN_RESET);
      HAL_GPIO_Init(ports[i], &gpio_init);
    }
  }
#else
  // Initialize multiplexer select pins
#if defined(ADC_MUX_ONE_HOT)
  analog_mux_ports_init();
#endif
  for (uint32_t i = 0; i < MUX_COLS; i++) {
    GPIO_InitTypeDef gpio_init = {0};

    gpio_init.Pin = MUX_PIN(i);
    gpio_init.Mode = GPIO_MODE_OUTPUT_PP;
    gpio_init.Pull = GPIO_NOPULL;
    gpio_init.Speed = GPIO_SPEED_FREQ_VERY_HIGH;
    // Set the level before switching the pin to output, so no line glitches
    // active while the others are configured
#if defined(ADC_MUX_ONE_HOT)
    HAL_GPIO_WritePin(MUX_PORT(i), MUX_PIN(i),
                      ADC_MUX_LINE_INACTIVE);
#else
    HAL_GPIO_WritePin(MUX_PORT(i), MUX_PIN(i), GPIO_PIN_RESET);
#endif
    HAL_GPIO_Init(MUX_PORT(i), &gpio_init);
  }
#endif
  analog_mux_select(0);
#endif

#if defined(ANALOG_NUM_DIGITAL_KEYS)
  for (uint32_t i = 0; i < ANALOG_NUM_DIGITAL_KEYS; i++) {
    GPIO_InitTypeDef gpio_init = {0};
    gpio_init.Pin = digital_pins[i];
    gpio_init.Mode = GPIO_MODE_INPUT;
    gpio_init.Pull = digital_active_low[i] ? GPIO_PULLUP : GPIO_PULLDOWN;
    HAL_GPIO_Init(digital_ports[i], &gpio_init);
  }
  analog_digital_read();
#endif

#if defined(ADC_MUX_SHIFT_REGISTER) && defined(SYSCFG_PMC_ADC1DC2)
  // ADC accuracy fix from ST AN4073 (option 2), as Keychron's firmware does
  __HAL_RCC_SYSCFG_CLK_ENABLE();
  SYSCFG->PMC |= SYSCFG_PMC_ADC1DC2;
#endif

#if ADC_NUM_RAW_INPUTS > 0
  // Initialize the raw input channels
  for (uint32_t i = 0; i < ADC_NUM_RAW_INPUTS; i++) {
    GPIO_InitTypeDef gpio_init = {0};

    channel_config.Channel = raw_input_channels[i];
    channel_config.Rank = ADC_NUM_MUX_INPUTS * ADC_OVERSAMPLE + i + 1;
    channel_config.SamplingTime = ADC_NUM_SAMPLE_CYCLES;
    if (HAL_ADC_ConfigChannel(&adc_handle, &channel_config) != HAL_OK)
      board_error_handler();

    gpio_init.Pin = channel_pins[raw_input_channels[i]];
    gpio_init.Mode = GPIO_MODE_ANALOG;
    gpio_init.Pull = GPIO_NOPULL;
    HAL_GPIO_Init(channel_ports[raw_input_channels[i]], &gpio_init);
  }
#endif

  // Initialize the DMA peripheral
  dma_handle.Instance = DMA2_Stream0;
  dma_handle.Init.Channel = DMA_CHANNEL_0;
  dma_handle.Init.Direction = DMA_PERIPH_TO_MEMORY;
  dma_handle.Init.PeriphInc = DMA_PINC_DISABLE;
  dma_handle.Init.MemInc = DMA_MINC_ENABLE;
  dma_handle.Init.PeriphDataAlignment = DMA_PDATAALIGN_HALFWORD;
  dma_handle.Init.MemDataAlignment = DMA_MDATAALIGN_HALFWORD;
  dma_handle.Init.Mode = DMA_CIRCULAR;
  dma_handle.Init.Priority = DMA_PRIORITY_HIGH;
  dma_handle.Init.FIFOMode = DMA_FIFOMODE_DISABLE;
  if (HAL_DMA_Init(&dma_handle) != HAL_OK)
    board_error_handler();

  __HAL_LINKDMA(&adc_handle, DMA_Handle, dma_handle);

#if ADC_NUM_MUX_INPUTS > 0
  // Initialize the timer peripheral
  tim_handle.Instance = TIM10;
  tim_handle.Init.Prescaler = 0;
  tim_handle.Init.CounterMode = TIM_COUNTERMODE_UP;
  tim_handle.Init.Period = (F_CPU / 1000000) * ADC_SAMPLE_DELAY - 1;
  tim_handle.Init.ClockDivision = TIM_CLOCKDIVISION_DIV1;
  tim_handle.Init.AutoReloadPreload = TIM_AUTORELOAD_PRELOAD_DISABLE;
  if (HAL_TIM_Base_Init(&tim_handle) != HAL_OK)
    board_error_handler();
#endif

  // Enable interrupts
  HAL_NVIC_EnableIRQ(ADC_IRQn);
  HAL_NVIC_EnableIRQ(DMA2_Stream0_IRQn);
#if ADC_NUM_MUX_INPUTS > 0
  HAL_NVIC_EnableIRQ(TIM1_UP_TIM10_IRQn);
#endif

  // Start the conversion loop. With a multiplexer the first conversion waits
  // for the settle delay like every later one.
#if ADC_NUM_MUX_INPUTS > 0
  HAL_TIM_Base_Start_IT(&tim_handle);
#else
  HAL_ADC_Start_DMA(&adc_handle, (uint32_t *)adc_buffer,
                    ADC_NUM_CONVERSIONS);
#endif

  // Wait for the ADC values to be initialized
  while (!adc_initialized)
    ;
#if ADC_PARALLEL
  analog_par_boot();
#endif
#if defined(ADC_QUICK_SETTLE)
  analog_quick_boot();
#endif
}

#if !defined(ANALOG_STALL_MS)
// No new frame for this long (a frame takes well under 1 ms): the chain has
// stopped (an overrun or a DMA error whose interrupt never came back)
#define ANALOG_STALL_MS 20
#endif
// The main loop away for longer than this (a flash erase) is not the ADC's
// fault: the wait starts again
#define ANALOG_LOOP_GAP_MS 5

// Times the chain was started again (stops at 65535)
static volatile uint16_t analog_faults;
// Stall watch: the frame count last seen, since when, the last look
static uint32_t stall_frame, stall_since_ms, stall_look_ms;
// Started again and still no frame: every reading is stale
static bool analog_stuck, stall_restarted;
#if ADC_NUM_MUX_INPUTS > 0
// The column being converted
static uint8_t current_mux_channel = 0;
#endif

#if ADC_PARALLEL
//--------------------------------------------------------------------+
// Three ADCs at once (r7 W6, ADC_PARALLEL in board_def.h)
//--------------------------------------------------------------------+
//
// The chain below reads a column with ADC1 alone: 5 inputs x 3 conversions
// one after the other, 28.6 us. Here ADC1, ADC2 and ADC3 each take a third
// of the same conversions at the same time: same ADC clock, same sample time,
// same settle time, the same 3 conversions averaged for every key, and no
// input is ever sampled by two ADCs at once. Inputs with no key in a column
// are not converted. Each ADC has its own DMA stream and is set up as a copy
// of ADC1 (no dual / triple mode: only what this chip already does with ADC1
// is asked of the other two).
//
// analog_init starts the one-ADC chain as always and only then tries this
// one: every key must read the same on both (analog_par_boot). If it does
// not, or if it fails at any time later, the one-ADC chain runs until the
// keyboard is plugged in again.
//
// While it plays (3.0) every PAR_PROOF_MS one column is read a second time
// by ADC1 alone, right after the three, with nothing moved in between, and
// the two readings of every key are compared (analog_par_judge): an ADC that
// drifts, or starts to give wrong but believable readings in the middle of a
// game, is caught too. A start that crashed during the first try is not
// tried again until the power has been off (analog_par_fault).

_Static_assert(ADC_NUM_MUX_INPUTS >= 3 && ADC_NUM_RAW_INPUTS == 0 &&
                   ADC_OVERSAMPLE == 3 && ADC_FIRST_OVERSAMPLE == 0,
               "ADC_PARALLEL needs 3 inputs or more, no raw inputs and "
               "ADC_OVERSAMPLE 3");
#if !defined(ADC_MUX_ONE_HOT)
#error "ADC_PARALLEL needs a one-hot column scan"
#endif

#define PAR_ADCS 3
// Conversions of each ADC in a column: one for each key in it (3 ADCs x n =
// n keys x 3), 3 for a column with fewer keys; at most 6, what SQR3 holds
#define PAR_MAX_SLOTS 6
// analog_par_boot: frames averaged on each chain, frames left out before
// them, the most a key's average may differ between the two (ADC counts;
// the travel is about 800), the same for the frame to frame noise, tries
#define PAR_CHECK_FRAMES 16
#define PAR_CHECK_SKIP 2
#if !defined(PAR_CHECK_DIFF)
#define PAR_CHECK_DIFF 24
#endif
#if !defined(PAR_CHECK_NOISE)
#define PAR_CHECK_NOISE 4
#endif
#define PAR_CHECK_TRIES 3
#define PAR_CHECK_TIMEOUT_MS 20
// The check while playing: one column this often (30 us of 3 ms: 1 % of the
// time), this many times running (about 50 ms, then the next column: 0.8 s
// for all 15), the most the average difference of a key may be (counts)
// twice running, the most once, and the most the readings may be apart one by
// one, on average
#if !defined(PAR_PROOF_MS)
#define PAR_PROOF_MS 3
#endif
#define PAR_PROOF_VISITS 16
#if !defined(PAR_PROOF_DIFF)
#define PAR_PROOF_DIFF 16
#endif
#define PAR_PROOF_GROSS 60
#define PAR_PROOF_ROUGH 60

typedef struct {
  uint32_t sqr3[PAR_ADCS];
  uint32_t sqr1;
  uint8_t keys, slots;
  // Key index and where its 3 conversions land in par_buffer
  uint8_t key[ADC_NUM_MUX_INPUTS];
  uint8_t from[ADC_NUM_MUX_INPUTS][ADC_OVERSAMPLE];
} par_column_t;

static ADC_TypeDef *const par_adc[PAR_ADCS] = {ADC1, ADC2, ADC3};
// ADC1: DMA2 stream 0 channel 0 (as the one-ADC chain), ADC3: stream 1
// channel 2, ADC2: stream 2 channel 1
static DMA_Stream_TypeDef *const par_dma[PAR_ADCS] = {
    DMA2_Stream0, DMA2_Stream2, DMA2_Stream1};
static const uint32_t par_dma_cr[PAR_ADCS] = {
    // Only ADC1 is started last and ends last: its stream has the interrupt
    DMA_CHANNEL_0 | DMA_PRIORITY_HIGH | DMA_SxCR_MSIZE_0 | DMA_SxCR_PSIZE_0 |
        DMA_SxCR_MINC | DMA_SxCR_TCIE | DMA_SxCR_TEIE | DMA_SxCR_DMEIE,
    DMA_CHANNEL_1 | DMA_PRIORITY_VERY_HIGH | DMA_SxCR_MSIZE_0 |
        DMA_SxCR_PSIZE_0 | DMA_SxCR_MINC,
    DMA_CHANNEL_2 | DMA_PRIORITY_VERY_HIGH | DMA_SxCR_MSIZE_0 |
        DMA_SxCR_PSIZE_0 | DMA_SxCR_MINC};
#define PAR_DMA_DONE (DMA_LISR_TCIF0 | DMA_LISR_TCIF1 | DMA_LISR_TCIF2)
#define PAR_DMA_ERROR                                                          \
  (DMA_LISR_TEIF0 | DMA_LISR_TEIF1 | DMA_LISR_TEIF2 | DMA_LISR_DMEIF0 |        \
   DMA_LISR_DMEIF1 | DMA_LISR_DMEIF2)
// Every flag of streams 0 to 2
#define PAR_DMA_CLEAR (0x3Fu | 0x3Fu << 6 | 0x3Fu << 16)

static par_column_t par_columns[ADC_MAX_COLUMNS];
static volatile uint16_t par_buffer[PAR_ADCS * PAR_MAX_SLOTS];
// The three ADCs are scanning / the chain may change over to them at the
// end of the next column
static volatile bool par_on, par_wanted;
// ADC1's registers for the one-ADC chain, and CR2 of the three while they scan
static uint32_t par_old_cr1, par_old_sqr[3], par_old_dma_cr, par_cr2;
// The check while playing: a column is being read again (ADC1 alone), which
// one is on, when it was read last, how many times it was, that is enough
// for the main loop to look at it, the differences of each input
static volatile bool par_proving, par_round_in;
static uint8_t par_proof_column, par_proof_visits;
static bool par_bad_once;
static uint32_t par_proof_at;
static int16_t par_diff[ADC_NUM_MUX_INPUTS];
static uint16_t par_apart[ADC_NUM_MUX_INPUTS];
// For the program (analog_scan_state)
static uint8_t par_why, par_rounds_ok, par_worst4, par_worst4_now;

#if defined(ANALOG_HAS_LIVE)
// "Always reading" (3.1, src/matrix.c "Live read"): a key that moves or is
// held is read again between the columns. A live reading is a column like any
// other: its lines selected, the whole settle time, the three ADCs with the
// same 3 conversions a key, only for the one to three keys of it that matter.
//
// It is checked all the time, on one key after the other: the key's own
// column has to read what the live readings before and after it say it should
// at that moment (analog_live_check). If it does not, there are no more live
// readings until the keyboard is plugged in again; the scan goes on as ever.
#define PAR_LIVE_COLUMNS 3
#define PAR_LIVE_RING 4u
typedef struct {
  par_column_t plan;
  uint8_t column;
} par_live_t;
// The columns with live keys (two sets: the one in use and the next), how
// many, and of those the ones with a key that moves (they come first)
static par_live_t par_live[2][PAR_LIVE_COLUMNS];
static volatile uint8_t par_live_set, par_live_n, par_live_fast;
// A live reading after every so many columns; since the last one; whose turn
// it is; since the last held one
static uint8_t par_live_every, par_live_since, par_live_turn, par_live_held;
static uint8_t par_live_wait;
// One is being read, and what (a copy: the main loop may change the set)
static volatile bool par_live_now;
static par_live_t par_live_run;
// What came in (`analog_live_take`)
static analog_live_t par_live_ring[PAR_LIVE_RING];
static volatile uint32_t par_live_head;
static uint32_t par_live_tail;
// The keys as handed over last
static uint8_t par_live_keys[ANALOG_LIVE_KEYS], par_live_count, par_live_first;
// The check: the key (0xFF = the next one read), its live reading and its
// column's, when, and how far they were apart so far (sums of 3 conversions)
static volatile uint8_t par_live_key = 0xFF, par_live_own_column = 0xFF;
static uint8_t par_live_pairs, par_live_next;
static bool par_live_got, par_live_seen, par_live_bad_once;
static volatile bool par_live_bad;
static int32_t par_live_was, par_live_own, par_live_diff;
static uint32_t par_live_was_at, par_live_own_at, par_live_apart;
#endif

// Two words at the top of RAM that a reset leaves alone (linker script, next
// to the USB speed's): the three ADCs are being tried for the first time
// since the power came on / that start never got through
extern uint32_t _board_usb[];
#define PAR_GUARD _board_usb[2]
#define PAR_GUARD_CHECK _board_usb[3] // ~PAR_GUARD
#define PAR_GUARD_TRYING 0x50415254u  // "PART"
#define PAR_GUARD_CRASHED 0x50415243u // "PARC"

static void par_guard_set(uint32_t v) {
  PAR_GUARD = v;
  PAR_GUARD_CHECK = ~v;
  __DSB();
}

static bool par_guard_is(uint32_t v) {
  return PAR_GUARD == v && PAR_GUARD_CHECK == ~v;
}

bool analog_par_fault(void) {
  if (!par_guard_is(PAR_GUARD_TRYING))
    return false;
  par_guard_set(PAR_GUARD_CRASHED);
  return true;
}

/**
 * @brief Whether ADC3 has this channel on the same pin as ADC1 and ADC2
 */
static bool analog_par_on_adc3(uint32_t channel) {
  // STM32F405 / APM32F405 LQFP64: PA0-PA3 and PC0-PC3 are ADC123, the other
  // pins ADC12 (PA7, this board's bottom row, is one of them)
  return channel <= 3 || (channel >= 10 && channel <= 13);
}

/**
 * @brief Who converts what when, for one column
 *
 * As many slots as keys; in each slot the three ADCs convert three different
 * inputs. Of the inputs with the most conversions left, the one that waited
 * longest goes first, so the 3 conversions of a key are spread over the
 * column as far as they can be. An ADC with nothing to do (a column with one
 * or two keys) converts an input that is thrown away.
 *
 * @param inputs The multiplexer inputs to read, a bit each (all of them, or a
 * live reading's)
 */
static bool analog_par_plan(par_column_t *p, uint32_t column,
                            uint32_t inputs) {
  uint8_t channel[ADC_NUM_MUX_INPUTS], left[ADC_NUM_MUX_INPUTS];
  int8_t last[ADC_NUM_MUX_INPUTS];
  uint32_t n = 0;
  // Inputs ADC3 does not have first (they win ties, so they are not left
  // for the end)
  for (uint32_t pass = 0; pass < 2; pass++)
    for (uint32_t i = 0; i < ADC_NUM_MUX_INPUTS; i++) {
      const uint16_t key = MUX_KEY(column, i);
      if (!key || key > NUM_KEYS || !(inputs & 1u << i) ||
          analog_par_on_adc3(MUX_CH(i)) != (pass == 1))
        continue;
      channel[n] = MUX_CH(i);
      p->key[n] = (uint8_t)(key - 1);
      left[n] = ADC_OVERSAMPLE;
      last[n] = -1;
      n++;
    }
  const uint32_t slots = M_MAX(n, ADC_OVERSAMPLE);
  if (slots > PAR_MAX_SLOTS)
    return false;
  p->keys = (uint8_t)n;
  p->slots = (uint8_t)slots;
  p->sqr1 = (slots - 1) << ADC_SQR1_L_Pos;
  for (uint32_t a = 0; a < PAR_ADCS; a++)
    p->sqr3[a] = 0;
  for (uint32_t slot = 0; slot < slots; slot++) {
    // (used_channels: the ADC channels converted in this slot)
    uint32_t used_inputs = 0, used_adcs = 0, used_channels = 0;
    for (uint32_t pick = 0; pick < PAR_ADCS; pick++) {
      uint32_t best = n;
      for (uint32_t i = 0; i < n; i++)
        if (left[i] && !(used_inputs & 1u << i) &&
            (best == n || left[i] > left[best] ||
             (left[i] == left[best] && last[i] < last[best])))
          best = i;
      if (best == n)
        break;
      // ADC3 first where it has the pin: ADC1 and ADC2 are for the others
      uint32_t adc = PAR_ADCS;
      for (uint32_t a = PAR_ADCS; a-- > 0;)
        if (!(used_adcs & 1u << a) &&
            (a != 2 || analog_par_on_adc3(channel[best]))) {
          adc = a;
          break;
        }
      if (adc == PAR_ADCS)
        return false;
      used_inputs |= 1u << best;
      used_adcs |= 1u << adc;
      used_channels |= 1u << channel[best];
      p->sqr3[adc] |= (uint32_t)channel[best] << (5 * slot);
      p->from[best][ADC_OVERSAMPLE - left[best]] =
          (uint8_t)(adc * PAR_MAX_SLOTS + slot);
      left[best]--;
      last[best] = (int8_t)slot;
    }
    for (uint32_t adc = 0; adc < PAR_ADCS; adc++) {
      if (used_adcs & 1u << adc)
        continue;
      uint32_t i = 0;
      while (i < ADC_NUM_MUX_INPUTS &&
             ((used_channels & 1u << MUX_CH(i)) ||
              (adc == 2 && !analog_par_on_adc3(MUX_CH(i)))))
        i++;
      if (i == ADC_NUM_MUX_INPUTS)
        return false;
      used_channels |= 1u << MUX_CH(i);
      p->sqr3[adc] |= (uint32_t)MUX_CH(i) << (5 * slot);
    }
  }
  for (uint32_t i = 0; i < n; i++)
    if (left[i])
      return false;
  return true;
}

/**
 * @brief Get the three ADCs and their DMA streams ready for a column
 *
 * Every column starts from cleared flags and full counters, so a reading can
 * never slip into the place of another. Runs during the settle time.
 */
static bool analog_par_arm(const par_column_t *p) {
  if ((DMA2_Stream0->CR | DMA2_Stream1->CR | DMA2_Stream2->CR) & DMA_SxCR_EN)
    // A stream that did not stop at its last conversion
    return false;
  DMA2->LIFCR = PAR_DMA_CLEAR;
  for (uint32_t a = 0; a < PAR_ADCS; a++) {
    ADC_TypeDef *const adc = par_adc[a];
    // The DMA bit has to go off and on for the next sequence's requests
    adc->CR2 = par_cr2;
    adc->SR = 0;
    adc->SQR1 = p->sqr1;
    adc->SQR3 = p->sqr3[a];
    par_dma[a]->NDTR = p->slots;
    par_dma[a]->CR = par_dma_cr[a] | DMA_SxCR_EN;
    adc->CR2 = par_cr2 | ADC_CR2_DMA;
  }
  return true;
}

/**
 * @brief Stop a DMA stream (it finishes the item it is moving first)
 */
static void analog_dma_stop(DMA_Stream_TypeDef *stream) {
  stream->CR &= ~DMA_SxCR_EN;
  for (uint32_t n = 0; n < 10000 && (stream->CR & DMA_SxCR_EN); n++)
    ;
}

/**
 * @brief Change over to the three ADCs: called at the end of a column of the
 * one-ADC chain, with the next column selected and settling
 */
static void analog_par_enter(uint32_t column) {
  par_wanted = false;
  par_old_cr1 = ADC1->CR1;
  par_old_sqr[0] = ADC1->SQR1;
  par_old_sqr[1] = ADC1->SQR2;
  par_old_sqr[2] = ADC1->SQR3;
  par_old_dma_cr = DMA2_Stream0->CR & ~DMA_SxCR_EN;
  analog_dma_stop(DMA2_Stream0);
  par_cr2 = ADC1->CR2 & ~(ADC_CR2_DMA | ADC_CR2_DDS | ADC_CR2_SWSTART);
  for (uint32_t a = 0; a < PAR_ADCS; a++) {
    par_adc[a]->CR1 = (par_old_cr1 & ~ADC_CR1_EOCIE) | ADC_CR1_OVRIE;
    par_dma[a]->PAR = (uint32_t)&par_adc[a]->DR;
    par_dma[a]->M0AR = (uint32_t)&par_buffer[a * PAR_MAX_SLOTS];
    par_dma[a]->FCR = 0;
  }
  // (Not armed: the settle timer's interrupt starts nothing the ADCs
  // answer, no frame comes and analog_par_boot gives up)
  (void)analog_par_arm(&par_columns[column]);
  par_on = true;
}

/**
 * @brief Back to ADC1 alone, for good: its registers as analog_init left them
 * (analog_restart starts the chain, with interrupts off)
 */
static void analog_par_leave(void) {
  par_wanted = false;
  if (!par_on)
    return;
  par_on = false;
  if (!par_why)
    par_why = ANALOG_SCAN_STOPPED;
#if defined(ANALOG_HAS_LIVE)
  par_live_n = 0;
  if (par_live_now) {
    par_live_now = false;
    analog_mux_select(current_mux_channel);
  }
#endif
  if (par_proving) {
    // The column being checked is still selected, not the one that is next
    par_proving = false;
    analog_mux_select(current_mux_channel);
  }
  DMA2_Stream0->M0AR = (uint32_t)adc_buffer;
  for (uint32_t a = 0; a < PAR_ADCS; a++) {
    // Off: a conversion that is still running stops
    par_adc[a]->CR2 = 0;
    par_adc[a]->CR1 = 0;
    par_adc[a]->SR = 0;
    analog_dma_stop(par_dma[a]);
  }
  DMA2->LIFCR = PAR_DMA_CLEAR;
  NVIC_ClearPendingIRQ(DMA2_Stream0_IRQn);
  NVIC_ClearPendingIRQ(ADC_IRQn);
  ADC1->CR1 = par_old_cr1;
  ADC1->SQR1 = par_old_sqr[0];
  ADC1->SQR2 = par_old_sqr[1];
  ADC1->SQR3 = par_old_sqr[2];
  // On again now: it has the whole settle time to come up (3 us needed)
  ADC1->CR2 = par_cr2;
  DMA2_Stream0->CR = par_old_dma_cr;
}
#endif

/**
 * @brief Start the conversion chain again from a clean state
 *
 * Stops the ADC's DMA requests, the DMA stream and the settle timer, clears
 * every flag and starts the column being converted again (its readings so far
 * are thrown away: a stream cut mid-sequence would put every later reading in
 * the wrong slot). Runs with interrupts off, from the error interrupt or the
 * main loop.
 */
static void analog_restart(void) {
  const uint32_t primask = __get_PRIMASK();
  __disable_irq();
  if (analog_faults < UINT16_MAX)
    analog_faults = analog_faults + 1;
#if ADC_NUM_MUX_INPUTS > 0
  HAL_TIM_Base_Stop_IT(&tim_handle);
  __HAL_TIM_CLEAR_FLAG(&tim_handle, TIM_FLAG_UPDATE);
#endif
#if ADC_PARALLEL
  analog_par_leave();
#endif
#if defined(ADC_QUICK_SETTLE)
  analog_quick_leave();
#endif
  CLEAR_BIT(adc_handle.Instance->CR2, ADC_CR2_DMA);
  __HAL_DMA_DISABLE(&dma_handle);
  for (uint32_t n = 0; n < 10000 && (dma_handle.Instance->CR & DMA_SxCR_EN);
       n++)
    ;
  DMA2->LIFCR = DMA_LIFCR_CFEIF0 | DMA_LIFCR_CDMEIF0 | DMA_LIFCR_CTEIF0 |
                DMA_LIFCR_CHTIF0 | DMA_LIFCR_CTCIF0;
  dma_handle.State = HAL_DMA_STATE_READY;
  dma_handle.ErrorCode = HAL_DMA_ERROR_NONE;
  __HAL_UNLOCK(&dma_handle);
  __HAL_ADC_CLEAR_FLAG(&adc_handle, ADC_FLAG_EOC | ADC_FLAG_OVR | ADC_FLAG_STRT);
  adc_handle.State = HAL_ADC_STATE_READY;
  adc_handle.ErrorCode = HAL_ADC_ERROR_NONE;
  __HAL_UNLOCK(&adc_handle);
#if ADC_NUM_MUX_INPUTS > 0
  // The column's select lines are still driven (only a finished column
  // moves them on): settle, then convert it again
  __HAL_TIM_SET_COUNTER(&tim_handle, 0);
  HAL_TIM_Base_Start_IT(&tim_handle);
#else
  HAL_ADC_Start_DMA(&adc_handle, (uint32_t *)adc_buffer, ADC_NUM_CONVERSIONS);
#endif
  __set_PRIMASK(primask);
}

#if ADC_PARALLEL
/**
 * @brief The check while playing has read a column PAR_PROOF_VISITS times
 * with the three ADCs and with ADC1 alone
 *
 * The average difference of a key is the ADCs' own (a few counts), whatever
 * the key does: the two readings are 30 us apart. More than PAR_PROOF_DIFF
 * twice running, or a gross one, and ADC1 goes on alone.
 */
static void analog_par_judge(void) {
  uint32_t worst = 0, apart = 0;
  for (uint32_t i = 0; i < ADC_NUM_MUX_INPUTS; i++) {
    const uint32_t d = (uint32_t)(par_diff[i] < 0 ? -par_diff[i] : par_diff[i]);
    worst = M_MAX(worst, d);
    apart = M_MAX(apart, par_apart[i]);
    par_diff[i] = 0;
    par_apart[i] = 0;
  }
  par_worst4_now = (uint8_t)M_MAX(par_worst4_now,
                                  M_MIN(worst * 4u / PAR_PROOF_VISITS, 255u));
  if (worst > PAR_PROOF_DIFF * PAR_PROOF_VISITS ||
      apart > PAR_PROOF_ROUGH * PAR_PROOF_VISITS) {
    if (par_bad_once || worst > PAR_PROOF_GROSS * PAR_PROOF_VISITS) {
      par_worst4 = par_worst4_now;
      par_why = ANALOG_SCAN_DIFFERS;
      analog_restart();
      return;
    }
    // Once more before the next column
    par_bad_once = true;
  } else {
    par_bad_once = false;
    if (++par_proof_column == MUX_STATES) {
      par_proof_column = 0;
      par_worst4 = par_worst4_now;
      par_worst4_now = 0;
      if (par_rounds_ok < 255)
        par_rounds_ok++;
    }
  }
  par_proof_visits = 0;
  // (Last: the interrupt goes on now)
  par_round_in = false;
}
#endif

#if defined(ADC_QUICK_SETTLE)
#include "analog_quick.h"
#endif

void analog_task(void) {
#if ADC_PARALLEL
  if (par_on && par_round_in)
    analog_par_judge();
#endif
#if defined(ADC_QUICK_SETTLE)
  if (quick_on && quick_round_in)
    analog_quick_judge();
#endif
  // The conversion chain is a loop of interrupts (ADC done -> select the next
  // column -> settle timer -> ADC start). If one link fails without an error
  // interrupt, nothing ever comes again and every key keeps its last state:
  // a W held then stays held until the keyboard is unplugged (2.10). The
  // watchdog does not see it (the main loop runs on).
  const uint32_t now = timer_read();
  const uint32_t frame = adc_frame_count;
  if (frame != stall_frame) {
    stall_frame = frame;
    stall_since_ms = now;
    stall_restarted = false;
    analog_stuck = false;
  } else if (now - stall_look_ms > ANALOG_LOOP_GAP_MS)
    stall_since_ms = now;
  else if (now - stall_since_ms >= ANALOG_STALL_MS) {
    // Started again once already and still nothing: every reading is stale
    // (the matrix lets go of every key); keep trying
    analog_stuck = stall_restarted;
    stall_restarted = true;
    analog_restart();
    stall_since_ms = now;
  }
  stall_look_ms = now;
}

bool analog_stalled(void) { return analog_stuck; }

uint32_t analog_fault_count(void) { return analog_faults; }

#if defined(ANALOG_HAS_SCAN_STATE)
void analog_scan_state(uint8_t *out) {
#if ADC_PARALLEL
  out[0] = par_on ? ANALOG_SCAN_PARALLEL : ANALOG_SCAN_ONE;
  out[1] = ANALOG_SCAN_PARALLEL;
  out[2] = par_why;
  out[3] = par_rounds_ok;
  out[4] = par_worst4;
  out[6] = par_on ? PAR_ADCS : 1;
#elif defined(ADC_QUICK_SETTLE)
  out[0] = quick_on ? ANALOG_SCAN_QUICK : ANALOG_SCAN_ONE;
  out[1] = ANALOG_SCAN_QUICK;
  out[2] = quick_why;
  out[3] = quick_rounds;
  out[4] = quick_worst4;
  out[6] = 1;
#else
  out[0] = out[1] = ANALOG_SCAN_ONE;
  out[2] = out[3] = out[4] = 0;
  out[6] = 1;
#endif
#if defined(ADC_QUICK_SETTLE)
  out[5] = quick_on ? quick_settle[quick_on - 1] : ADC_SAMPLE_DELAY;
#elif ADC_NUM_MUX_INPUTS > 0
  out[5] = ADC_SAMPLE_DELAY;
#else
  out[5] = 0;
#endif
#if defined(ANALOG_HAS_LIVE)
  out[7] = par_live_bad ? ANALOG_SCAN_DIFFERS : 0;
#else
  out[7] = 0;
#endif
}
#endif

uint16_t analog_read(uint8_t key) { return adc_values[key]; }

#if defined(ANALOG_HAS_KEY_COUNT)
uint32_t analog_num_keys(void) { return NUM_KEYS; }
#endif

uint32_t analog_frame_count(void) { return adc_frame_count; }

uint32_t analog_frame_cycles(void) { return adc_frame_cycles; }

uint32_t analog_num_columns(void) {
#if ADC_NUM_MUX_INPUTS > 0 && ADC_NUM_RAW_INPUTS == 0
  return MUX_STATES <= ADC_MAX_COLUMNS ? MUX_STATES : 0;
#else
  // Raw inputs are read with every column: whole frames only
  return 0;
#endif
}

uint32_t analog_column_keys(uint32_t column, uint8_t *keys) {
  uint32_t n = 0;
#if ADC_NUM_MUX_INPUTS > 0
  if (column >= MUX_STATES)
    return 0;
  for (uint32_t i = 0; i < ADC_NUM_MUX_INPUTS; i++) {
    const uint16_t key = MUX_KEY(column, i);
    if (key && key <= NUM_KEYS && n < NUM_KEYS)
      keys[n++] = (uint8_t)(key - 1);
  }
#if defined(ANALOG_NUM_DIGITAL_KEYS)
  // The keys on plain GPIOs are read with the last column
  if (column == MUX_STATES - 1)
    for (uint32_t i = 0; i < ANALOG_NUM_DIGITAL_KEYS && n < NUM_KEYS; i++)
      keys[n++] = digital_keys[i];
#endif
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
 * @brief Count a finished frame (called from the ADC interrupt)
 *
 * @return None
 */
static inline void analog_frame_done(void) {
  adc_frame_cycles = board_cycle_count();
  adc_frame_count = adc_frame_count + 1;
}

/**
 * @brief Start one regular sequence into `adc_buffer`
 *
 * The HAL turns on the DMA half-transfer interrupt every time, though
 * nothing uses it: it is turned off again, one interrupt less per column
 * (2.10). It is off long before the sequence is half way.
 *
 * @return None
 */
static void analog_start_dma(void) {
  HAL_ADC_Start_DMA(&adc_handle, (uint32_t *)adc_buffer, ADC_NUM_CONVERSIONS);
  __HAL_DMA_DISABLE_IT(&dma_handle, DMA_IT_HT);
}

#if ADC_PARALLEL
/**
 * @brief Average PAR_CHECK_FRAMES frames of the chain that runs now
 *
 * @param sum Sum of each key's readings
 * @param rough Sum of the changes from one frame to the next
 *
 * @return false when frames stop coming
 */
static bool analog_par_measure(uint32_t *sum, uint32_t *rough) {
  uint16_t before[NUM_KEYS] = {0};
  for (uint32_t i = 0; i < NUM_KEYS; i++)
    sum[i] = rough[i] = 0;
  uint32_t frame = adc_frame_count;
  for (uint32_t f = 0; f < PAR_CHECK_SKIP + PAR_CHECK_FRAMES; f++) {
    const uint32_t start = board_cycle_count();
    while (adc_frame_count == frame)
      if (board_cycle_count() - start > F_CPU / 1000 * PAR_CHECK_TIMEOUT_MS)
        return false;
    frame = adc_frame_count;
    for (uint32_t i = 0; i < NUM_KEYS; i++) {
      const uint16_t v = adc_values[i];
      if (f >= PAR_CHECK_SKIP)
        sum[i] += v;
      if (f > PAR_CHECK_SKIP)
        rough[i] += (uint32_t)(v > before[i] ? v - before[i] : before[i] - v);
      before[i] = v;
    }
  }
  return true;
}

/**
 * @brief Try the three ADCs (end of analog_init, before the calibration)
 *
 * Averages every key on the one-ADC chain and then on the three ADCs. Each
 * key has to read the same (PAR_CHECK_DIFF) and as quietly (at most twice the
 * noise plus PAR_CHECK_NOISE a frame), or ADC1 goes on alone. A key that moves
 * at that moment only costs another try. 10 to 45 ms; rest and travel are
 * calibrated afterwards, on the chain that stays.
 */
static bool analog_par_try(void);

static void analog_par_boot(void) {
  par_why = ANALOG_SCAN_WIRING;
  for (uint32_t c = 0; c < MUX_STATES; c++)
    if (c >= ADC_MAX_COLUMNS || !analog_par_plan(&par_columns[c], c, ~0u))
      return;
  if (par_guard_is(PAR_GUARD_TRYING) || par_guard_is(PAR_GUARD_CRASHED)) {
    // The last start got no further than this
    par_guard_set(PAR_GUARD_CRASHED);
    par_why = ANALOG_SCAN_CRASHED;
    return;
  }
  par_guard_set(PAR_GUARD_TRYING);
  par_why = analog_par_try() ? ANALOG_SCAN_OK : ANALOG_SCAN_REFUSED;
  par_guard_set(0);
}

static bool analog_par_try(void) {
  __HAL_RCC_ADC2_CLK_ENABLE();
  __HAL_RCC_ADC3_CLK_ENABLE();
  for (uint32_t a = 1; a < PAR_ADCS; a++) {
    // A copy of ADC1 (resolution, scan mode, sample times), switched on: up
    // long before the first measurement is over (3 us)
    par_adc[a]->SMPR1 = ADC1->SMPR1;
    par_adc[a]->SMPR2 = ADC1->SMPR2;
    par_adc[a]->CR2 = ADC_CR2_ADON;
    if (par_adc[a]->SMPR2 != ADC1->SMPR2 || par_adc[a]->SMPR1 != ADC1->SMPR1)
      // No such ADC
      return false;
  }

  for (uint32_t t = 0; t < PAR_CHECK_TRIES; t++) {
    uint32_t one[NUM_KEYS], one_rough[NUM_KEYS];
    uint32_t three[NUM_KEYS], three_rough[NUM_KEYS];
    if (!analog_par_measure(one, one_rough))
      return false;
    par_wanted = true;
    if (!analog_par_measure(three, three_rough) || !par_on)
      break;
    bool same = true;
    for (uint32_t i = 0; i < NUM_KEYS; i++) {
      const uint32_t d =
          three[i] > one[i] ? three[i] - one[i] : one[i] - three[i];
      if (d > PAR_CHECK_DIFF * PAR_CHECK_FRAMES ||
          three_rough[i] > 2 * one_rough[i] + PAR_CHECK_NOISE * PAR_CHECK_FRAMES)
        same = false;
    }
    if (same) {
      // (tries before this one are not faults)
      analog_faults = 0;
      par_proof_at = board_cycle_count();
      return true;
    }
    analog_restart();
  }
  // ADC1 alone (counted in analog_fault_count): fresh readings from it
  // before the calibration starts
  const uint32_t primask = __get_PRIMASK();
  __disable_irq();
  par_wanted = false;
  const bool stop = par_on;
  __set_PRIMASK(primask);
  if (stop)
    analog_restart();
  uint32_t sum[NUM_KEYS], rough[NUM_KEYS];
  (void)analog_par_measure(sum, rough);
  return false;
}
#endif

#if defined(ANALOG_HAS_LIVE)
void analog_live_fast(uint32_t n) { par_live_first = (uint8_t)n; }

void analog_live_set(const uint8_t *keys, uint32_t n, uint32_t every) {
  static uint8_t fast_was;
  if (!par_on || par_live_bad)
    n = 0;
  n = M_MIN(n, ANALOG_LIVE_KEYS);
  bool same = n == par_live_count && par_live_first == fast_was &&
              every == par_live_every && (!n || par_live_n);
  for (uint32_t i = 0; same && i < n; i++)
    same = keys[i] == par_live_keys[i];
  if (same)
    return;
  // Columns, and which of their inputs, in the order of the keys
  uint8_t column[PAR_LIVE_COLUMNS], inputs[PAR_LIVE_COLUMNS];
  uint8_t in_column[PAR_LIVE_COLUMNS];
  uint32_t used = 0, fast = 0;
  for (uint32_t i = 0; i < n; i++) {
    par_live_keys[i] = keys[i];
    for (uint32_t at = 0; at < MUX_STATES * ADC_NUM_MUX_INPUTS; at++) {
      const uint32_t c = at / ADC_NUM_MUX_INPUTS, k = at % ADC_NUM_MUX_INPUTS;
      if (MUX_KEY(c, k) != keys[i] + 1u)
        continue;
      uint32_t s = 0;
      while (s < used && column[s] != c)
        s++;
      if (s == PAR_LIVE_COLUMNS)
        break;
      if (s == used) {
        used++;
        column[s] = (uint8_t)c;
        inputs[s] = in_column[s] = 0;
      }
      if (in_column[s] < 3) {
        in_column[s]++;
        inputs[s] |= (uint8_t)(1u << k);
      }
      break;
    }
    if (i + 1 == par_live_first)
      fast = used;
  }
  par_live_count = (uint8_t)n;
  fast_was = par_live_first;
  // Into the set that is not in use (a reading under way has its own copy)
  const uint32_t set = par_live_set ^ 1u;
  for (uint32_t s = 0; s < used; s++) {
    par_live[set][s].column = column[s];
    if (!analog_par_plan(&par_live[set][s].plan, column[s], inputs[s]))
      used = 0; // (never: a whole column of these inputs could be planned)
  }
  const uint32_t primask = __get_PRIMASK();
  __disable_irq();
  par_live_set = (uint8_t)set;
  par_live_fast = (uint8_t)M_MIN(fast, used);
  par_live_every = (uint8_t)every;
  par_live_n = (uint8_t)(par_on && !par_live_bad ? used : 0);
  bool checked = false;
  for (uint32_t s = 0; s < used; s++)
    for (uint32_t i = 0; i < par_live[set][s].plan.keys; i++)
      checked |= par_live[set][s].plan.key[i] == par_live_key;
  if (!checked) {
    // (Its key is not read live any more)
    par_live_key = par_live_own_column = 0xFF;
    par_live_pairs = 0;
    par_live_diff = 0;
    par_live_apart = 0;
    par_live_bad_once = false;
  }
  __set_PRIMASK(primask);
}

bool analog_live_take(analog_live_t *out) {
  for (;;) {
    const uint32_t head = par_live_head;
    if (head == par_live_tail)
      return false;
    // (Behind: only the newest is of use)
    if (head - par_live_tail > PAR_LIVE_RING - 1u)
      par_live_tail = head - 1u;
    *out = par_live_ring[par_live_tail % PAR_LIVE_RING];
    __DMB();
    par_live_tail++;
    // (Written over meanwhile: the next one)
    if (par_live_head - par_live_tail < PAR_LIVE_RING - 1u)
      return true;
  }
}
#endif

//--------------------------------------------------------------------+
// Interrupt Handlers
//--------------------------------------------------------------------+

#if ADC_PARALLEL
static inline void analog_column_in(uint32_t column);

/**
 * @brief The settle time is over: start the three ADCs
 */
static void analog_par_start(void) {
  if (!(TIM10->SR & TIM_SR_UIF))
    // Called again before the flag was seen cleared: started already
    return;
  TIM10->CR1 = 0;
  TIM10->SR = 0;
  const uint32_t start = par_cr2 | ADC_CR2_DMA | ADC_CR2_SWSTART;
  // ADC1 last: its interrupt comes when the others are done too
  ADC2->CR2 = start;
  ADC3->CR2 = start;
  ADC1->CR2 = start;
}

/**
 * @brief The next column out, settling, with the three ADCs ready for it
 */
static void analog_par_next(uint32_t next) {
  analog_mux_select(next);
  TIM10->CNT = 0;
  TIM10->CR1 = TIM_CR1_CEN;
}

/**
 * @brief The check while playing: the column just read once more, by ADC1
 * alone, as the one-ADC chain reads it (nothing has moved: no settle time)
 *
 * @return false when ADC1's stream is not free
 */
static bool analog_par_prove(void) {
  if (DMA2_Stream0->CR & DMA_SxCR_EN)
    return false;
  par_proving = true;
  DMA2->LIFCR = PAR_DMA_CLEAR;
  ADC1->CR2 = par_cr2;
  ADC1->SR = 0;
  ADC1->SQR1 = par_old_sqr[0];
  ADC1->SQR2 = par_old_sqr[1];
  ADC1->SQR3 = par_old_sqr[2];
  DMA2_Stream0->M0AR = (uint32_t)adc_buffer;
  DMA2_Stream0->NDTR = ADC_NUM_CONVERSIONS;
  DMA2_Stream0->CR = par_dma_cr[0] | DMA_SxCR_EN;
  ADC1->CR2 = par_cr2 | ADC_CR2_DMA | ADC_CR2_SWSTART;
  return true;
}

/**
 * @brief ... and compared
 */
static void analog_par_proved(void) {
  if ((DMA2->LISR & (DMA_LISR_TCIF0 | DMA_LISR_TEIF0 | DMA_LISR_DMEIF0)) !=
      DMA_LISR_TCIF0) {
    analog_restart();
    return;
  }
  const uint32_t column = par_proof_column;
  par_proving = false;
  par_proof_at = board_cycle_count();
  DMA2_Stream0->M0AR = (uint32_t)par_buffer;
  analog_par_next(current_mux_channel);
  if (!analog_par_arm(&par_columns[current_mux_channel])) {
    analog_restart();
    return;
  }
  for (uint32_t i = 0; i < ADC_NUM_MUX_INPUTS; i++) {
    const uint16_t key = MUX_KEY(column, i);
    if (!key || key > NUM_KEYS)
      continue;
    uint32_t sum = 0;
    for (uint32_t s = 0; s < ADC_OVERSAMPLE; s++)
      sum += adc_buffer[s * ADC_NUM_MUX_INPUTS + i];
    // (adc_values: what the three ADCs gave a moment ago)
    const int32_t d = (int32_t)((sum + ADC_OVERSAMPLE / 2) / ADC_OVERSAMPLE) -
                      adc_values[key - 1];
    par_diff[i] = (int16_t)(par_diff[i] + M_MIN(M_MAX(d, -2047), 2047));
    par_apart[i] = (uint16_t)(par_apart[i] + (d < 0 ? -d : d));
  }
  if (++par_proof_visits == PAR_PROOF_VISITS)
    par_round_in = true;
}

#if defined(ANALOG_HAS_LIVE)
/**
 * @brief The column after `column` can wait: a live reading first?
 *
 * One with a key that moves, and every ANALOG_LIVE_FASTth time one that is
 * only held. Not a column that was just read or comes next.
 */
static __attribute__((noinline)) bool analog_live_due(uint32_t column,
                                                      uint32_t next) {
  const uint32_t n = par_live_n, fast = par_live_fast;
  if (++par_live_since < par_live_every)
    return false;
  const bool held = fast && fast < n && ++par_live_wait >= ANALOG_LIVE_FAST;
  const uint32_t first = held ? fast : 0;
  const uint32_t many = held ? n - fast : fast ? fast : n;
  uint8_t *const turn = held ? &par_live_held : &par_live_turn;
  for (uint32_t i = 0; i < many; i++) {
    if (*turn >= many)
      *turn = 0;
    const par_live_t *const l = &par_live[par_live_set][first + (*turn)++];
    if (l->column == column || l->column == next)
      continue;
    par_live_run = *l;
    par_live_since = 0;
    if (held)
      par_live_wait = 0;
    return true;
  }
  return false;
}

/**
 * @brief The check of the live readings: this key has just been read live
 *
 * Its column was read between this reading and the one before: on the line
 * through the two, or one of them is wrong. (The noise and the way a finger
 * speeds up are a few counts, both ways; the limits are those of the check
 * of the three ADCs.)
 */
static void analog_live_check(int32_t sum, uint32_t now) {
  if (par_live_got && par_live_seen) {
    const uint32_t span = now - par_live_was_at;
    // (Under 0.8 ms: the product fits, 14 + 17 bits)
    if (span < 1u << 17) {
      const int32_t due =
          par_live_was + (sum - par_live_was) *
                             (int32_t)(par_live_own_at - par_live_was_at) /
                             (int32_t)span;
      const int32_t d = par_live_own - due;
      par_live_diff += d;
      par_live_apart += (uint32_t)(d < 0 ? -d : d);
      if (++par_live_pairs == PAR_PROOF_VISITS) {
        const uint32_t worst =
            (uint32_t)(par_live_diff < 0 ? -par_live_diff : par_live_diff);
        const uint32_t limit = PAR_PROOF_VISITS * ADC_OVERSAMPLE;
        if (worst > PAR_PROOF_DIFF * limit ||
            par_live_apart > PAR_PROOF_ROUGH * limit) {
          if (par_live_bad_once || worst > PAR_PROOF_GROSS * limit) {
            par_live_bad = true;
            par_live_n = 0;
          }
          // The same key once more
          par_live_bad_once = true;
        } else {
          par_live_bad_once = false;
          par_live_key = par_live_own_column = 0xFF;
        }
        par_live_pairs = 0;
        par_live_diff = 0;
        par_live_apart = 0;
      }
    }
  }
  par_live_got = true;
  par_live_seen = false;
  par_live_was = sum;
  par_live_was_at = now;
}

/**
 * @brief ... and this is what its column just read
 */
static __attribute__((noinline)) void analog_live_own(const par_column_t *p) {
  for (uint32_t i = 0; i < p->keys; i++)
    if (p->key[i] == par_live_key) {
      const uint8_t *const from = p->from[i];
      par_live_own = (int32_t)((uint32_t)par_buffer[from[0]] +
                               par_buffer[from[1]] + par_buffer[from[2]]);
      par_live_own_at = board_cycle_count();
      par_live_seen = true;
    }
}

/**
 * @brief A live reading is in: the scan goes on, and the reading out
 */
static __attribute__((noinline)) void analog_live_done(void) {
  const uint32_t next = current_mux_channel;
  par_live_now = false;
  analog_par_next(next);
  const uint32_t now = board_cycle_count();
  const par_column_t *const p = &par_live_run.plan;
  analog_live_t *const out = &par_live_ring[par_live_head % PAR_LIVE_RING];
  uint32_t sum[3];
  for (uint32_t i = 0; i < p->keys; i++) {
    const uint8_t *const from = p->from[i];
    sum[i] = (uint32_t)par_buffer[from[0]] + par_buffer[from[1]] +
             par_buffer[from[2]];
  }
  if (!analog_par_arm(&par_columns[next])) {
    analog_restart();
    return;
  }
  out->cycles = now;
  out->n = p->keys;
  for (uint32_t i = 0; i < p->keys; i++) {
    const uint32_t v = sum[i] * 16u / ADC_OVERSAMPLE;
    out->key[i] = p->key[i];
#if defined(MATRIX_INVERT_ADC_VALUES)
    out->raw16[i] = (uint16_t)(ADC_MAX_VALUE * 16u - v);
#else
    out->raw16[i] = (uint16_t)v;
#endif
  }
  par_live_head = par_live_head + 1;
  // The check goes round: another key after each round
  if (par_live_key == 0xFF) {
    par_live_key = p->key[par_live_next++ % p->keys];
    par_live_own_column = par_live_run.column;
    par_live_got = false;
  }
  for (uint32_t i = 0; i < p->keys; i++)
    if (p->key[i] == par_live_key) {
      analog_live_check((int32_t)sum[i], now);
      break;
    }
}
#endif

/**
 * @brief The three ADCs have finished a column
 */
static void analog_par_done(void) {
  if (par_proving) {
    analog_par_proved();
    return;
  }
  uint32_t flags, n = 0;
  do
    flags = DMA2->LISR;
  while ((flags & PAR_DMA_DONE) != PAR_DMA_DONE && !(flags & PAR_DMA_ERROR) &&
         ++n < 200);
  if ((flags & PAR_DMA_DONE) != PAR_DMA_DONE || (flags & PAR_DMA_ERROR)) {
    // One ADC did not deliver: back to ADC1 alone
    analog_restart();
    return;
  }
#if defined(ANALOG_HAS_LIVE)
  if (par_live_now) {
    analog_live_done();
    return;
  }
#endif
  // The next column first, so it settles while this one is worked on (as
  // HAL_ADC_ConvCpltCallback). The timer counts the whole settle time from
  // here: the ADCs never start sooner after the select lines moved.
  const uint32_t column = current_mux_channel;
  const uint32_t next = column + 1 == MUX_STATES ? 0 : column + 1;
  current_mux_channel = (uint8_t)next;
  // (Every PAR_PROOF_MS the column stays for the check)
  const bool prove = column == par_proof_column && !par_round_in &&
                     board_cycle_count() - par_proof_at >=
                         F_CPU / 1000 * PAR_PROOF_MS &&
                     analog_par_prove();
#if defined(ANALOG_HAS_LIVE)
  const bool live = par_live_n && !prove && analog_live_due(column, next);
  if (live) {
    par_live_now = true;
    analog_par_next(par_live_run.column);
  } else if (!prove)
    analog_par_next(next);
#define PAR_AFTER (live ? &par_live_run.plan : &par_columns[next])
#else
  if (!prove)
    analog_par_next(next);
#define PAR_AFTER (&par_columns[next])
#endif

  const par_column_t *const p = &par_columns[column];
  for (uint32_t i = 0; i < p->keys; i++) {
    const uint8_t *const from = p->from[i];
    const uint32_t sum = (uint32_t)par_buffer[from[0]] + par_buffer[from[1]] +
                         par_buffer[from[2]];
    adc_values[p->key[i]] =
        (uint16_t)((sum + ADC_OVERSAMPLE / 2) / ADC_OVERSAMPLE);
  }
#if defined(ANALOG_HAS_LIVE)
  if (column == par_live_own_column)
    analog_live_own(p);
#endif
  if (!prove && !analog_par_arm(PAR_AFTER)) {
    analog_restart();
    return;
  }
  analog_column_in(column);
}

void ADC_IRQHandler(void) {
  if (par_on) {
    // Only an overrun is let through: a reading was lost
    analog_restart();
    return;
  }
  HAL_ADC_IRQHandler(&adc_handle);
}

void DMA2_Stream0_IRQHandler(void) {
  if (par_on)
    analog_par_done();
  else
    HAL_DMA_IRQHandler(&dma_handle);
}

void TIM1_UP_TIM10_IRQHandler(void) {
  if (par_on)
    analog_par_start();
  else
    HAL_TIM_IRQHandler(&tim_handle);
}
#elif defined(ADC_QUICK_SETTLE)
void ADC_IRQHandler(void) {
  if (quick_on)
    // An overrun: a reading was lost
    analog_restart();
  else
    HAL_ADC_IRQHandler(&adc_handle);
}

void DMA2_Stream0_IRQHandler(void) {
  if (quick_on)
    analog_quick_done();
  else
    HAL_DMA_IRQHandler(&dma_handle);
}

void TIM1_UP_TIM10_IRQHandler(void) {
  if (quick_on)
    analog_quick_start();
  else
    HAL_TIM_IRQHandler(&tim_handle);
}
#else
void ADC_IRQHandler(void) { HAL_ADC_IRQHandler(&adc_handle); }

void DMA2_Stream0_IRQHandler(void) { HAL_DMA_IRQHandler(&dma_handle); }

#if ADC_NUM_MUX_INPUTS > 0
void TIM1_UP_TIM10_IRQHandler(void) { HAL_TIM_IRQHandler(&tim_handle); }
#endif
#endif

#if ADC_NUM_MUX_INPUTS > 0
/**
 * @brief A column's readings are in `adc_values` (called from the ADC
 * interrupt, `current_mux_channel` already the next column)
 */
static inline __attribute__((always_inline)) void
analog_column_in(uint32_t column) {
#if defined(ANALOG_NUM_DIGITAL_KEYS)
  if (column == MUX_STATES - 1)
    analog_digital_read();
#endif

  // The matrix may work on the column's keys now
  if (column < ADC_MAX_COLUMNS) {
    adc_column_cycles[column] = board_cycle_count();
    adc_column_seq[column] = adc_column_seq[column] + 1;
  }
  // We initialize all the ADC values when we have gone through all the
  // multiplexer input channels (after the frames to throw away).
#if ADC_SKIP_FIRST_FRAMES > 0
  static uint8_t frames_skipped = 0;
  if (current_mux_channel == 0 && frames_skipped < ADC_SKIP_FIRST_FRAMES)
    frames_skipped++;
  else
#endif
    adc_initialized |= (current_mux_channel == 0);
  // The last column of a frame is in
  if (current_mux_channel == 0)
    analog_frame_done();
}
#endif

void HAL_ADC_ConvCpltCallback(ADC_HandleTypeDef *hadc) {
  if (hadc == &adc_handle) {
#if ADC_NUM_MUX_INPUTS > 0
    // The column just converted. Its readings stay in `adc_buffer` until the
    // next conversion, which starts only after the settle delay, so the next
    // column is selected and its settle delay started first, and the
    // averaging below runs during it (2.10: the column used to wait for the
    // averaging, about 1 us every column). The settle time itself is the same.
    const uint8_t column = current_mux_channel;
    current_mux_channel = (uint8_t)((current_mux_channel + 1) % MUX_STATES);
    // Set the multiplexer select pins
    analog_mux_select(current_mux_channel);
    // Delay to allow the multiplexer outputs to settle
    HAL_TIM_Base_Start_IT(&tim_handle);

    for (uint32_t i = 0; i < ADC_NUM_MUX_INPUTS; i++) {
      const uint16_t key = MUX_KEY(column, i);
      if (key) {
        uint32_t sum = 0;
        for (uint32_t s = ADC_FIRST_OVERSAMPLE; s < ADC_OVERSAMPLE; s++)
          sum += adc_buffer[s * ADC_NUM_MUX_INPUTS + i];
        adc_values[key - 1] = (uint16_t)((sum + ADC_AVERAGED_OVERSAMPLE / 2) /
                                         ADC_AVERAGED_OVERSAMPLE);
      }
    }
#endif

#if ADC_NUM_RAW_INPUTS > 0
    for (uint32_t i = 0; i < ADC_NUM_RAW_INPUTS; i++) {
      const uint16_t key = raw_input_vector[i];
      if (key)
        adc_values[key - 1] =
            adc_buffer[ADC_NUM_MUX_INPUTS * ADC_OVERSAMPLE + i];
    }
#endif

#if ADC_NUM_MUX_INPUTS > 0
    analog_column_in(column);
#if ADC_PARALLEL
    if (par_wanted)
      analog_par_enter(current_mux_channel);
#endif
#if defined(ADC_QUICK_SETTLE)
    if (quick_wanted && !quick_on && adc_initialized)
      analog_quick_enter();
#endif
#else
#if defined(ANALOG_NUM_DIGITAL_KEYS)
    analog_digital_read();
#endif
    // We initialize all the ADC values when we have read all the raw input.
    adc_initialized = true;
    analog_frame_done();
    // Immediately start the next conversion
    analog_start_dma();
#endif
  }
}

void HAL_ADC_ErrorCallback(ADC_HandleTypeDef *hadc) {
  // An overrun or a DMA error: HAL stops there (its default does nothing),
  // no completion ever comes and the chain is dead. Start it again (2.10).
  if (hadc == &adc_handle)
    analog_restart();
}

#if ADC_NUM_MUX_INPUTS > 0
void HAL_TIM_PeriodElapsedCallback(TIM_HandleTypeDef *htim) {
  if (htim == &tim_handle) {
    // Stop the timer to prevent this callback from being called again while the
    // ADC is still converting
    HAL_TIM_Base_Stop_IT(&tim_handle);
    // Start the next conversion
    analog_start_dma();
  }
}
#endif

#endif // !SOUL_NO_BOARD
