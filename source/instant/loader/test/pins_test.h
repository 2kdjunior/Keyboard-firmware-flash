/* The pin layer of the PC tests: six wires into the model of the board. GPL-3.0-or-later. */
#pragma once
#include "model.h"
static inline void pins_begin(void) { board_host_dio(-1); for (int r = 1; r <= 3; r++) board_clk(r, 0); }
static inline void pins_end(void) { board_host_dio(-1); }
static inline void pins_dio_drive(void) { board_host_enable(1); }
static inline void pins_dio_release(void) { board_host_enable(0); }
static inline void pins_dio_write(uint32_t bit) { board_host_level((int)bit); }
static inline uint32_t pins_dio_read(void) { return (uint32_t)board_line(); }
static inline void pins_clk(uint8_t r, uint32_t level) { board_clk(r, (int)level); }
static inline void pins_reset_release(bool run) { board_rrst(run); }
static inline void pins_power(bool on) { board_s_en(on); }
static inline void pins_delay_ns(uint32_t ns) { board_time(ns); }
