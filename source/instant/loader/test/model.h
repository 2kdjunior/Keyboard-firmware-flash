/* A strict model of three STM32G431 readers on one RSWDIO wire, a clock wire each and one RRST wire. GPL-3.0-or-later. */
#pragma once
#include <stdbool.h>
#include <stdint.h>
#ifdef __cplusplus
extern "C" {
#endif
#define FLASH_BYTES (128u * 1024u)

/* wires, as the talker drives them */
void board_host_enable(int on);
void board_host_level(int level);
void board_host_dio(int v); /* -1 let go, 0, 1 */
int board_line(void);
void board_clk(int reader, int level);
void board_rrst(int on);
void board_s_en(int on);
void board_time(uint32_t ns);

/* set-up and faults */
void board_new(uint32_t seed);              /* three blank chips, power off */
uint8_t *board_flash(int reader);
void board_option(int reader, uint32_t optr);
uint32_t board_get_option(int reader);
void board_lock(int reader, int on);        /* BOOT_LOCK: with a protected chip the debug part is off until its program opens it */
int board_get_lock(int reader);
void board_old_program(int reader, int on); /* its program does not do that (reader builds 1 and 2) */
void board_chip(int reader, uint32_t idcode, uint32_t kb);
void board_dead(int reader, int dead);      /* 1 not there, 2 its data pin is shorted low */
void board_wait(uint32_t per_thousand);     /* extra WAIT answers */
void board_noise(double per_bit);           /* chance that a bit on RSWDIO is read wrong */
void board_no_bus_in_reset(int on);          /* the debug bus is dead while RRST is low */
void board_rrst_broken(int broken);         /* the readers never see RRST */
void board_power_cut_at(uint64_t clock);    /* everything stops at this clock tick; 0 = never */
void board_power_cycle(void);               /* power off and on again after a cut */
void board_talker_stops_at(uint64_t clock); /* only the talker stops there, the chips keep their power and state */
void board_talker_reset(void);              /* only the talker restarts: wires float, chips keep their state */

/* what happened */
extern uint64_t board_clocks, board_ns;
extern int board_cut;                       /* the power is gone */
extern uint32_t board_violations;           /* rules broken by the programmer */
extern char board_violation_text[256];
extern uint32_t board_erases, board_writes; /* pages, double words */
extern uint32_t board_half_options, board_mass_erases; /* settings left half written by a power cut; whole chips rubbed out */
extern uint32_t board_noise_hits, board_pushes; /* pushes: two parts driving RSWDIO against each other */
int board_running(int reader);              /* started from its flash with a good table */
int board_halted(int reader);
int board_debug_left(int reader);           /* DEMCR/DHCSR still catching the core */
#ifdef __cplusplus
}
#endif
