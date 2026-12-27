/*
 * The keys PC test's pretend keyboard: a microsecond clock, a flash in RAM
 * and a USB host that takes each keyboard report when the test says.
 */
#pragma once
#include <stdbool.h>
#include <stdint.h>

extern uint32_t fake_us;      // the clock (board_cycle_count, timer_read)
extern uint8_t flashmem[];    // the flash
// Writes and erases since fake_flash_ops was set to 0; the one numbered
// fake_flash_fail fails (half its word goes in), and from fake_flash_off on
// the power is off: nothing goes in any more (0 = never, both)
extern int fake_flash_ops, fake_flash_fail, fake_flash_off;
extern int fake_boots;        // board_enter_bootloader calls
extern bool fake_busy;        // wear_leveling_busy: playing
extern bool fake_high_speed;  // tud_speed_get
// The keyboard endpoint: the report in it (fake_kb_len 0 = free) and the
// last one the host took
extern uint8_t fake_kb[64], fake_host_kb[64];
extern uint8_t fake_raw[64]; // the last reply to a command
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
// USB as the PC has it: set up, asleep, the keyboard's protocol (0 = boot)
extern bool fake_mounted, fake_suspended;
extern uint8_t fake_protocol;
#if defined(SOUL_TWO_LANES) && SOUL_TWO_LANES
// The second keyboard's endpoint (include/soul_lanes.h), as the first's;
// fake_l2_there: the PC set it up
extern bool fake_l2_there;
extern uint8_t fake_l2[64], fake_host_l2[64];
extern uint16_t fake_l2_len;
void fake_host_take2(void);
// tud_disconnect / tud_connect calls
extern int fake_disconnects, fake_connects;
#endif
