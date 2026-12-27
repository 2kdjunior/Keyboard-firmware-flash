/*
 * sa_holds_test.c: what scripts/make.py defines for the Soul AT32 builds
 * (keyboards/soul-at32/keyboard.json), for the PC build of the key pipeline
 * (matrix.c, soul.c, core/soul_core.c, eeconfig.c). Forced in with -include.
 */
#pragma once
#define BOOTLOADER_ADDR 536847360
#define BOOTLOADER_MAGIC 3735928559
#define APP_OFFSET 0
#define FLASH_SIZE 262144
#define FLASH_NUM_SECTORS 128
#define FLASH_EMPTY_VAL 4294967295
#define FLASH_SECTOR_SIZE 2048
#define BOARD_HSE_VALUE 12000000
#define HSE_VALUE 12000000
#define BOARD_USB_HS
#define USB_VENDOR_ID 0x1209
#define USB_PRODUCT_ID 0x0001
#define ADC_NUM_CHANNELS 16
#define ADC_RESOLUTION 12
#define ADC_NUM_RAW_INPUTS 1
#define ADC_RAW_INPUT_CHANNELS {0}
#define ADC_RAW_INPUT_VECTOR {1}
#define DEFAULT_CALIBRATION                                                    \
  {.initial_rest_value = 4095, .initial_bottom_out_threshold = 400}
#define WL_VIRTUAL_SIZE 16384
#define WL_WRITE_LOG_SIZE 18432
#define WL_BASE_ADDRESS 227328
#define NUM_PROFILES 4
#define NUM_LAYERS 4
#define NUM_KEYS 110
#define NUM_ADVANCED_KEYS 32
#define NUM_DYNAMIC_KEYSTROKE_MAX_BINDINGS 4
#define NUM_MACRO_NODES 128
#define DEFAULT_KEYMAP {{0}}
#define DEFAULT_ACTUATION_POINT 116
#define F_CPU 216000000L
// The PC reads its pretend board with the blocking walk
#define SA_NO_CHAIN 1

// The lit builds (soul-at32-ry, soul-at32-ml2: SOUL_LIGHT) also take the
// common movement of every sensor off (keyboards/soul-at32/config.h, which
// this test reads without its lighting part), and are updater builds
// (SOUL_AT32_VENDOR, 1.11.0): config.h then gives them all of 2.10 (not
// SOUL_LEAN; live learning, mean rest, Rapid Trigger guard, bottom capture,
// the event log), as on the keyboard
#if defined(HOLDS_LIT)
#define MATRIX_COMMON_MODE 120
#define SOUL_AT32_VENDOR 2 // SOUL_VENDOR_RONGYUAN
#endif
#if defined(SA_USB_LOCK)
void sa_lock_loaded(void); // (sa_live_test.c: include/soul_at32_hw.h)
#endif
