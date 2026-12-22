/*
 * The keys PC test's pretend keyboard: a microsecond clock, a flash in RAM
 * and a USB host that takes each keyboard report when the test says.
 */
#pragma once
#include <stdbool.h>
#include <stdint.h>

extern uint32_t fake_us;      // the clock (board_cycle_count, timer_read)
extern uint8_t flashmem[];    // the flash
extern int fake_boots;        // board_enter_bootloader calls
extern bool fake_busy;        // wear_leveling_busy: playing
extern bool fake_high_speed;  // tud_speed_get
// The keyboard endpoint: the report in it (fake_kb_len 0 = free) and the
// last one the host took
extern uint8_t fake_kb[64], fake_host_kb[64];
extern uint16_t fake_kb_len;
// The host takes every report at once (its callback in the next
// fake_usb_task)
extern bool fake_kb_instant;
// The USB interrupt times the host wait (Soul AT32 board.c, r6); false: as
// before, only the main loop's callback
extern bool fake_irq_stamp;
// The host takes the report in the endpoint: the USB interrupt (the
// keyboard endpoint's transfer complete) and, as TinyUSB does in the main
// loop's tud_task, the callback once fake_usb_task runs
void fake_host_take(void);
void fake_usb_task(void);
