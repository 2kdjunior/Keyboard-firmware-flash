/*
 * The keys PC test (keys_test.c): a 68-key Soul board with the high-speed
 * USB descriptors (BOARD_USB_HS, the Soul AT32 rate choice) and the host
 * wait timed in the USB interrupt (SOUL_STATS_KB_IRQ, Soul AT32). Forced in
 * with -include, as scripts/make.py does for a keyboard.
 */
#pragma once
#define NUM_PROFILES 4
#define NUM_LAYERS 4
#define NUM_KEYS 68
#define NUM_ADVANCED_KEYS 32
#define NUM_DYNAMIC_KEYSTROKE_MAX_BINDINGS 4
#define NUM_MACRO_NODES 128
#define SOUL_SETTINGS_OFFSET 12288
#define WL_VIRTUAL_SIZE 16384
#define WL_WRITE_LOG_SIZE 65536
#define ADC_RESOLUTION 12
#define ADC_NUM_CHANNELS 16
#define F_CPU 216000000L
#define DEFAULT_KEYMAP {{0}}
#define DEFAULT_ACTUATION_POINT 116
#define DEFAULT_CALIBRATION                                                    \
  {.initial_rest_value = 2400, .initial_bottom_out_threshold = 650}
#define FLASH_SIZE (512 * 1024)
#define FLASH_NUM_SECTORS 256
#define FLASH_SECTOR_SIZE 2048
#define FLASH_EMPTY_VAL 0xFFFFFFFFu
#define KEYBOARD_METADATA 1, 2, 3
#define ADC_NUM_RAW_INPUTS 1
#define ADC_RAW_INPUT_CHANNELS {0}
#define ADC_RAW_INPUT_VECTOR {1}
#define BOARD_USB_HS
#define SOUL_STATS_KB_IRQ 1
// TinyUSB's headers on a PC (fw/include/tusb_config.h wants one)
#define CFG_TUSB_MCU OPT_MCU_NONE
#define TUP_DCD_ENDPOINT_MAX 8
