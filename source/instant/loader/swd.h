/* Serial Wire Debug (ADIv5) host on three clock wires and one shared data wire. GPL-3.0-or-later. Portable. */
#pragma once
#include <stdbool.h>
#include <stdint.h>

typedef enum { SWD_OK = 0, SWD_NO_ANSWER, SWD_PARITY, SWD_FAULT, SWD_WAIT, SWD_PROTOCOL } swd_result_t;

void swd_select(uint8_t reader, uint32_t half_period_ns); /* which clock wire, how fast */
void swd_drain(uint8_t reader); /* data wire let go: clock out an answer that an interrupted talker left half read */
void swd_park(uint8_t reader);  /* drain, line reset, idle: this reader now leaves the shared wire alone */
swd_result_t swd_connect(uint32_t *dpidr);                /* line reset, JTAG-to-SWD, read the ID */
swd_result_t swd_power_up(void);
void swd_power_down(void);
swd_result_t swd_recover(void); /* after an error: line reset, ID, clear the sticky flags, set the AP up again */

/* 32 bit, aligned. swd_read tries again by itself; writes never do (a flash write must not happen twice) */
swd_result_t swd_read(uint32_t addr, uint32_t *v);
swd_result_t swd_write(uint32_t addr, uint32_t v);
swd_result_t swd_read_block(uint32_t addr, uint32_t *out, uint32_t words);
/* Two words to a double-word address, nothing else in between */
swd_result_t swd_write_pair(uint32_t addr, uint32_t lo, uint32_t hi);
/* One quick read, no retries: for polling. Errors of the writes before it show up here at the latest */
swd_result_t swd_peek(uint32_t addr, uint32_t *v);
