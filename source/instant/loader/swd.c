/* Serial Wire Debug host. GPL-3.0-or-later. See swd.h. ARM IHI 0031 (ADIv5). */
#include "swd.h"

#include "instant_loader.h"
#include "instant_pins.h"

enum { DP_DPIDR = 0x0, DP_ABORT = 0x0, DP_CTRL = 0x4, DP_SELECT = 0x8, DP_RDBUFF = 0xC };
enum { AP_CSW = 0x0, AP_TAR = 0x4, AP_DRW = 0xC };
#define CSW_WORD_INC 0x23000052u /* debugger access, 32 bit, address steps by itself */
#define CSW_MASK 0x3Fu
#define STICKY 0x000000B2u       /* STICKYORUN, STICKYCMP, STICKYERR, WDATAERR */
#define WAIT_TRIES 200u          /* each try costs 13 clocks and 5 us: over 3 ms, longer than any single flash step but an erase */
#define READ_TRIES 4u

static uint8_t rd;
static uint32_t half;

void swd_select(uint8_t reader, uint32_t half_period_ns) { rd = reader; half = half_period_ns; }

static void clock_bit(void) {
  pins_delay_ns(half);
  pins_clk(rd, 1);
  pins_delay_ns(half);
  pins_clk(rd, 0);
}
static void put(uint32_t v, uint32_t bits) {
  while (bits--) {
    pins_dio_write(v & 1u);
    clock_bit();
    v >>= 1;
  }
}
static uint32_t get(uint32_t bits) { /* the chip changes the line after the rising edge; we look before the next one */
  uint32_t v = 0;
  for (uint32_t i = 0; i < bits; i++) {
    pins_delay_ns(half);
    v |= pins_dio_read() << i;
    pins_clk(rd, 1);
    pins_delay_ns(half);
    pins_clk(rd, 0);
  }
  return v;
}
static uint32_t parity(uint32_t v) {
  v ^= v >> 16; v ^= v >> 8; v ^= v >> 4;
  return (0x6996u >> (v & 15u)) & 1u;
}

/* one transfer: v is written or filled in */
static swd_result_t transfer(bool ap, bool read, uint32_t a, uint32_t *v) {
  uint32_t head = (ap ? 1u : 0u) | (read ? 2u : 0u) | (a & 0xCu); /* APnDP, RnW, A2, A3 */
  uint32_t req = 0x81u | (head << 1) | (parity(head) << 5);
  pins_dio_drive();
  put(req, 8);
  pins_dio_release();
  clock_bit(); /* turnaround */
  uint32_t ack = get(3);
  if (ack == 1u) {
    if (read) {
      uint32_t x = get(32), p = get(1);
      clock_bit(); /* turnaround */
      pins_dio_write(0);
      pins_dio_drive();
      put(0, 8);
      if (p != parity(x)) return SWD_PARITY;
      *v = x;
      return SWD_OK;
    }
    clock_bit(); /* turnaround */
    pins_dio_write(0);
    pins_dio_drive();
    put(*v, 32);
    put(parity(*v), 1);
    put(0, 8); /* let the access finish */
    return SWD_OK;
  }
  if (ack == 2u || ack == 4u) {
    clock_bit();
    pins_dio_write(0);
    pins_dio_drive();
    put(0, 2);
    return ack == 2u ? SWD_WAIT : SWD_FAULT;
  }
  /* Nobody or rubbish. The chip may still be sending: clock it out with the line let go. */
  for (int i = 0; i < 36; i++) clock_bit();
  return ack == 7u ? SWD_NO_ANSWER : SWD_PROTOCOL;
}

static swd_result_t access(bool ap, bool read, uint32_t a, uint32_t *v) {
  for (uint32_t i = 0; i < WAIT_TRIES; i++) {
    swd_result_t r = transfer(ap, read, a, v);
    if (r != SWD_WAIT) return r;
    pins_delay_ns(5000);
    if ((i & 31u) == 31u) instant_loader_idle_hook();
  }
  uint32_t dapabort = 1u;
  (void)transfer(false, false, DP_ABORT, &dapabort);
  return SWD_WAIT;
}
static swd_result_t dp_write(uint32_t a, uint32_t v) { return access(false, false, a, &v); }
static swd_result_t dp_read(uint32_t a, uint32_t *v) { return access(false, true, a, v); }
static swd_result_t ap_write(uint32_t a, uint32_t v) { return access(true, false, a, &v); }
static swd_result_t ap_read(uint32_t a, uint32_t *v) {
  uint32_t dummy;
  swd_result_t r = access(true, true, a, &dummy); /* starts it; the answer comes with the next read */
  return r ? r : dp_read(DP_RDBUFF, v);
}
/* A write is only known to be good once nothing sticky is set (bad parity shows up one transfer later) */
static swd_result_t settled(void) {
  uint32_t s;
  swd_result_t r = dp_read(DP_RDBUFF, &s); /* waits for the access to end */
  if (r || (r = dp_read(DP_CTRL, &s))) return r;
  return (s & STICKY) ? SWD_FAULT : SWD_OK;
}

static void line_reset(void) {
  pins_dio_write(1);
  pins_dio_drive();
  for (int i = 0; i < 60; i++) clock_bit();
}
static void idle_clocks(void) { pins_dio_write(0); pins_dio_drive(); put(0, 8); }

void swd_drain(uint8_t reader) {
  rd = reader;
  pins_dio_release();
  for (int i = 0; i < 40; i++) clock_bit();
}
void swd_park(uint8_t reader) {
  swd_drain(reader);
  line_reset();
  idle_clocks();
  pins_dio_release();
}

swd_result_t swd_connect(uint32_t *dpidr) {
  swd_result_t r = SWD_NO_ANSWER;
  for (int i = 0; i < 4; i++) {
    line_reset();
    put(0xE79Eu, 16); /* from JTAG to serial wire */
    line_reset();
    idle_clocks();
    r = transfer(false, true, DP_DPIDR, dpidr);
    if (r == SWD_OK) return *dpidr == 0 || *dpidr == 0xFFFFFFFFu ? SWD_NO_ANSWER : SWD_OK;
  }
  return r;
}

static swd_result_t ap_setup(void) {
  swd_result_t r;
  uint32_t csw;
  if ((r = dp_write(DP_SELECT, 0)) || (r = ap_write(AP_CSW, CSW_WORD_INC)) || (r = ap_read(AP_CSW, &csw))) return r;
  return (csw & CSW_MASK) == (CSW_WORD_INC & CSW_MASK) ? settled() : SWD_PROTOCOL;
}

swd_result_t swd_power_up(void) {
  swd_result_t r;
  uint32_t s = 0;
  if ((r = dp_write(DP_ABORT, 0x1Eu)) || (r = dp_write(DP_SELECT, 0)) || (r = dp_write(DP_CTRL, 0x50000000u))) return r;
  for (int i = 0; i < 100; i++) {
    if ((r = dp_read(DP_CTRL, &s))) return r;
    if ((s & 0xA0000000u) == 0xA0000000u) return ap_setup();
    pins_delay_ns(100000);
    instant_loader_idle_hook();
  }
  return SWD_WAIT;
}
void swd_power_down(void) { (void)dp_write(DP_CTRL, 0); }

swd_result_t swd_recover(void) {
  uint32_t id;
  swd_result_t r = swd_connect(&id);
  if (r) return r;
  return swd_power_up();
}

swd_result_t swd_read_block(uint32_t addr, uint32_t *out, uint32_t words) {
  swd_result_t r = SWD_OK;
  for (uint32_t t = 0; t < READ_TRIES; t++) {
    if (t && (r = swd_recover())) continue;
    uint32_t done = 0;
    while (done < words) {
      const uint32_t a = addr + 4 * done;
      uint32_t n = (0x400u - (a & 0x3FFu)) / 4; /* the address only counts inside 1 KB */
      if (n > words - done) n = words - done;
      uint32_t dummy;
      if ((r = ap_write(AP_TAR, a)) || (r = access(true, true, AP_DRW, &dummy))) break;
      for (uint32_t i = 0; i < n && !r; i++) {
        r = i + 1 < n ? access(true, true, AP_DRW, &out[done + i]) : dp_read(DP_RDBUFF, &out[done + i]);
        if ((i & 7u) == 7u) instant_loader_idle_hook();
      }
      if (r) break;
      done += n;
    }
    if (!r) r = settled();
    if (!r) return SWD_OK;
  }
  return r;
}
swd_result_t swd_read(uint32_t addr, uint32_t *v) { return swd_read_block(addr, v, 1); }

swd_result_t swd_write(uint32_t addr, uint32_t v) {
  swd_result_t r;
  if ((r = ap_write(AP_TAR, addr)) || (r = ap_write(AP_DRW, v))) return r; /* a bad address word makes the next one FAULT */
  return settled();
}
swd_result_t swd_write_pair(uint32_t addr, uint32_t lo, uint32_t hi) {
  swd_result_t r;
  if ((r = ap_write(AP_TAR, addr)) || (r = ap_write(AP_DRW, lo))) return r;
  return ap_write(AP_DRW, hi);
}
swd_result_t swd_peek(uint32_t addr, uint32_t *v) {
  swd_result_t r = ap_write(AP_TAR, addr);
  return r ? r : ap_read(AP_DRW, v);
}
