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
#include "soul_raw.h"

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
  for (uint32_t i = 0; i < MUX_COLS; i++)
    HAL_GPIO_WritePin(MUX_PORT(i), MUX_PIN(i),
                      ADC_MUX_LINE_INACTIVE);
  HAL_GPIO_WritePin(MUX_PORT(state), MUX_PIN(state),
                    ADC_MUX_LINE_ACTIVE);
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
#if defined(SOUL_RAW_TRACE)
#if !defined(MATRIX_INVERT_ADC_VALUES)
#error "MAD68 raw trace requires an inverted ADC"
#endif
_Static_assert(ADC_OVERSAMPLE == 3 && ADC_FIRST_OVERSAMPLE == 0,
               "raw trace requires three averaged conversions");
static volatile uint8_t watch_column = 255, watch_row;
static volatile uint16_t triple[3];
static volatile bool triple_ready;

bool soul_raw_watch(uint8_t key) {
  if (key == 255) {
    watch_column = 255;
    triple_ready = false;
    triple[0] = triple[1] = triple[2] = 0;
    return true;
  }
  for (uint32_t c = 0; c < MUX_STATES; c++)
    for (uint32_t i = 0; i < ADC_NUM_MUX_INPUTS; i++)
      if (MUX_KEY(c, i) == key + 1u) {
        watch_column = 255;
        watch_row = (uint8_t)i;
        triple_ready = false;
        watch_column = (uint8_t)c;
        return true;
      }
  return false;
}

// Never mask interrupts or retry the matrix read. If an ADC callback
// intervenes, preserve the actual input and explicitly flag the triple.
void soul_raw_sample(uint8_t key, soul_raw_row_t *row) {
  const uint8_t col = watch_column;
  row->column = col;
  row->seq = adc_column_seq[col];
  const uint16_t raw = adc_values[key];
  row->input = ADC_MAX_VALUE - raw;
  row->adc[0] = triple[0];
  row->adc[1] = triple[1];
  row->adc[2] = triple[2];
  const uint32_t sum = row->adc[0] + row->adc[1] + row->adc[2];
  row->flags = triple_ready && row->seq == adc_column_seq[col] &&
                       (sum + 1u) / 3u == raw ? 0 : 128;
}
#endif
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

void analog_task(void) {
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

uint16_t analog_read(uint8_t key) { return adc_values[key]; }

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

//--------------------------------------------------------------------+
// Interrupt Handlers
//--------------------------------------------------------------------+

void ADC_IRQHandler(void) { HAL_ADC_IRQHandler(&adc_handle); }

void DMA2_Stream0_IRQHandler(void) { HAL_DMA_IRQHandler(&dma_handle); }

#if ADC_NUM_MUX_INPUTS > 0
void TIM1_UP_TIM10_IRQHandler(void) { HAL_TIM_IRQHandler(&tim_handle); }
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
#if defined(SOUL_RAW_TRACE)
        if (column == watch_column && i == watch_row) {
          // Read each DMA slot once, before the next conversion. The
          // matrix and the recorder use exactly the same three values.
          const uint16_t a = adc_buffer[i];
          const uint16_t b = adc_buffer[ADC_NUM_MUX_INPUTS + i];
          const uint16_t c = adc_buffer[2 * ADC_NUM_MUX_INPUTS + i];
          triple[0] = a;
          triple[1] = b;
          triple[2] = c;
          triple_ready = true;
          adc_values[key - 1] = (uint16_t)((a + b + c + 1u) / 3u);
          continue;
        }
#endif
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

#if defined(ANALOG_NUM_DIGITAL_KEYS)
#if ADC_NUM_MUX_INPUTS > 0
    if (column == MUX_STATES - 1)
#endif
      analog_digital_read();
#endif

#if ADC_NUM_MUX_INPUTS > 0
    // This column's readings are in: the matrix may work on its keys now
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
#else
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
