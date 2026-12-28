/*
 * PC test of the learnt settle: does the keyboard ever teach itself a wait
 * that is too short? (sa_learn_run.sh builds it: the real src/soul_at32.c,
 * with the scan's hardware, include/soul_at32_hw.h sa_hw_chain_*, pretended.)
 *
 * Every ADC input is one node that moves to the selected key's level as
 * exp(-t / tau), each input with a tau of its own, over noise. Row power
 * boards: the new row comes up and the last one dies away, each with its own
 * tau. For many random boards the test runs the learner to its end and then
 * works out, from the model, how much of the last address is really left at
 * the settle it chose.
 */
#include "../../../src/soul_at32.c"

#include <math.h>
#include <stdio.h>
#include <stdlib.h>

static bool fingers_off = true;
bool matrix_still(void) { return fingers_off; }

soul_settings_t settings;
bool wear_leveling_write(uint32_t addr, const void *buf, uint32_t len) {
  memcpy((uint8_t *)&settings + addr, buf, len);
  return true;
}

static double now_us;
uint32_t timer_read(void) { return (uint32_t)(now_us / 1000); }
uint32_t board_cycle_count(void) { return (uint32_t)(uint64_t)(now_us * 216); }
uint32_t sa_hw_cycles(void) { return board_cycle_count(); }
void matrix_column_hook(void) {}

// ---- the board ------------------------------------------------------------
static struct {
  double tau[16];     // of each input
  double tau_off[16]; // the last row dying away (row power), else = tau
  double level[SA_MAX_KEYS];
  double node[16]; // where each input is
  double noise, drift;
  bool finger; // a key moves all the time
} B;
static double rnd(void) { return (rand() + 0.5) / (RAND_MAX + 1.0); }
static double gauss(void) {
  return sqrt(-2 * log(rnd())) * cos(2 * M_PI * rnd());
}
static double level_of(uint32_t key) {
  double v = B.level[key];
  if (B.finger && key == 3)
    v += 300 + 300 * sin(now_us / 9000);
  return v;
}

static volatile uint32_t regs[2];
volatile uint32_t *sa_hw_chain_port(uint8_t pin) { (void)pin; return &regs[0]; }
volatile uint32_t *sa_hw_chain_pull(uint8_t pin) { (void)pin; return &regs[1]; }
static bool on;
static sa_chain_t *H;
static uint32_t out_visit = 0xFFFF;
static double out_at;

static double node_now(uint32_t in, uint32_t key) {
  const double t = now_us - out_at;
  if (key == 0xFFFF)
    return B.node[in];
  return level_of(key) * (1 - exp(-t / B.tau[in])) +
         B.node[in] * exp(-t / B.tau_off[in]);
}
static uint32_t key_on(uint32_t visit, uint32_t in) {
  if (visit == 0xFFFF)
    return 0xFFFF;
  const sa_visit_t *const v = &H->visit[visit];
  const uint32_t from = (uint32_t)(v->to - sa_order_val);
  for (uint32_t j = 0; j < v->n; j++)
    if (sa_site_input(sa_order_site[from + j]) == in)
      return sa_order_key[from + j];
  return 0xFFFF;
}
static void visit(const sa_visit_t *w, double settle, uint16_t *to) {
  uint32_t v = 0;
  while (H->visit[v].to != w->to)
    v++;
  if (v != out_visit) {
    double n[16];
    for (uint32_t i = 0; i < 16; i++)
      n[i] = node_now(i, key_on(out_visit, i));
    memcpy(B.node, n, sizeof(n));
    out_visit = v;
    out_at = now_us;
  }
  now_us += settle;
  for (uint32_t j = 0; j < (w->osq1 >> 20) + 1; j++) {
    const uint32_t ch = (j < 6    ? w->osq3 >> (5 * j)
                         : j < 12 ? w->osq2 >> (5 * (j - 6))
                                  : w->osq1 >> (5 * (j - 12))) & 31;
    const uint32_t in = sa_wire && sa_wire->src.ninputs == 1 ? 0 : ch;
    const double x = node_now(in, key_on(v, in)) + B.noise * gauss() +
                     B.drift * sin(now_us / 2e6);
    now_us += 41 / 27.0;
    to[j] = (uint16_t)(x < 0 ? 0 : x > 4095 ? 4095 : lround(x));
  }
}
static void scan(void) {
  for (uint32_t v = 0; v < H->visits; v++) {
    visit(&H->visit[v], (H->visit[v].bank != H->bank ? H->settle_bank : H->settle) / 216.0,
          H->visit[v].to);
    H->bank = H->visit[v].bank;
    if (H->visit[v].last) {
      H->seq[H->visit[v].col]++;
      H->cyc[H->visit[v].col] = board_cycle_count();
    }
  }
}
void sa_hw_chain_start(sa_chain_t *h) { H = h; on = true; h->cur = 0xFF; scan(); }
void sa_hw_chain_stop(void) { on = false; }
void sa_hw_chain_hold(bool hold) { (void)hold; }
bool sa_hw_chain_on(void) { return on; }
void sa_hw_chain_pause(void) {}
void sa_hw_chain_resume(void) {}
static uint32_t shots;
bool sa_hw_chain_shot(const sa_visit_t *v, uint32_t us, uint16_t *to) {
  shots++;
  visit(v, us, to);
  H->bank = v->bank;
  return true;
}

// ---- the rest of the chip (not used here) ----------------------------------
static uint8_t page[2048], wire_page[2048];
void sa_hw_pin_mode(uint8_t p, uint8_t m) { (void)p, (void)m; }
void sa_hw_pin_write(uint8_t p, bool l) { (void)p, (void)l; }
bool sa_hw_pin_read(uint8_t p) { (void)p; return false; }
bool sa_hw_drive_test(uint8_t p, bool l) { (void)p, (void)l; return true; }
uint8_t sa_hw_drive_sample(const uint8_t *a, uint8_t b, uint8_t c, uint32_t d,
                           const uint8_t *e, uint8_t f, uint8_t g, uint16_t *h) {
  (void)a, (void)b, (void)c, (void)d, (void)e, (void)f, (void)g, (void)h;
  return 0;
}
// The start check's walk: the right readings
static uint32_t walk_at;
uint16_t sa_hw_adc(uint8_t ch) { (void)ch; return 0; }
void sa_hw_delay_us(uint32_t us) { now_us += us; }
uint32_t sa_hw_pin_epoch(void) { return 0; }
const sa_block_t *sa_hw_page(void) { return (const sa_block_t *)page; }
bool sa_hw_page_erase(void) { return true; }
bool sa_hw_page_write(const void *d, uint32_t n) { (void)d, (void)n; return true; }
void sa_hw_after_commit(const sa_block_t *b) { (void)b; }
const uint8_t *sa_hw_wire_page(void) { return wire_page; }
bool sa_hw_wire_erase(void) { return true; }
bool sa_hw_wire_write(const void *d, uint32_t n) { (void)d, (void)n; return true; }
bool sa_hw_lext(void) { return false; }
void sa_hw_finder_poll(void) {}
uint8_t sa_hw_usb_port(void) { return 1; }
bool sa_hw_hext(void) { return true; }
void sa_hw_usb_rate(uint8_t *o) { (void)o; }
uint16_t sa_hw_flash_kb(void) { return 256; }
uint8_t sa_hw_vendor(void) { return 0; }
void sa_hw_leave(uint8_t m) { (void)m; }
volatile sw_progress_t sw_progress;
uint8_t sw_find(sw_wiring_t *o, sw_find_report_t *r) { (void)o, (void)r; return 1; }
void sw_note(uint8_t p, uint8_t c, uint16_t a, uint16_t b) {
  (void)p, (void)c, (void)a, (void)b;
}

// ---- boards ----------------------------------------------------------------
enum { MADLIGHT, ONE_INPUT, ROWS, KINDS };
static const char *const kind_name[] = {"8 addresses x 9 inputs, 16 us",
                                        "14 steps x 8 addresses x 1 input, 20+20 us",
                                        "5 power rows x 14 inputs, 200 us"};
static uint32_t nkeys;

// Straight into what sa_load works out (its own tests: sa_host_test,
// sa_universal_test, chain_wiring_emu)
static void load(uint32_t kind) {
  sa_block_t *const b = (sa_block_t *)page;
  sw_wiring_t *const w = (sw_wiring_t *)wire_page;
  memset(page, 0, sizeof(page));
  memset(wire_page, 0xFF, sizeof(wire_page));
  sa_active = b;
  sa_wire = NULL;
  sa_order_n = 0;
  if (kind == MADLIGHT) {
    b->scan.num_addr = 3, b->scan.num_inputs = 9, b->scan.num_steps = 1;
    b->scan.addr[0] = 19, b->scan.addr[1] = 20, b->scan.addr[2] = 21;
    b->scan.settle_us = 20;
    b->scan.reset = b->scan.clock = b->scan.data = b->scan.latch = SA_NONE;
    for (uint32_t i = 0; i < 9; i++)
      b->scan.input_ch[i] = (uint8_t)i;
    for (uint32_t a = 0; a < 8; a++)
      for (uint32_t i = 0; i < 9; i++)
        if ((a * 7 + i * 3) % 8 != 0) {
          sa_order_site[sa_order_n] = SA_SITE(0, a, i);
          sa_order_key[sa_order_n] = sa_order_n;
          sa_order_n++;
        }
  } else {
    sa_wire = w;
    w->src.kind = SW_SRC_ADC;
    w->src.flags = 0;
    w->value_mode = SW_VALUE_RAW;
    if (kind == ONE_INPUT) {
      w->nstages = 2;
      w->src.ninputs = 1, w->src.ch[0] = 2;
      w->stage[0] = (sw_stage_t){SW_STAGE_COUNTER, 0, 14, 0, 20, 0, 16, 42, SW_NONE, 43, SW_NONE, {0}};
      w->stage[1] = (sw_stage_t){SW_STAGE_BINARY, 0, 8, 3, 20, 0, 0, SW_NONE, SW_NONE, SW_NONE, SW_NONE, {19, 20, 21}};
      for (uint32_t s = 0; s < 112; s++)
        if (s % 9 != 0 && s % 7 != 2 && s % 5 != 4) {
          sa_order_site[sa_order_n] = (uint16_t)s;
          sa_order_key[sa_order_n] = sa_order_n;
          sa_order_n++;
        }
    } else {
      w->nstages = 1;
      w->src.ninputs = 14;
      for (uint32_t i = 0; i < 14; i++)
        w->src.ch[i] = (uint8_t)i;
      w->stage[0] = (sw_stage_t){SW_STAGE_ONE_HOT, SW_SF_POWER, 5, 5, 20, 0, 0, SW_NONE, SW_NONE, SW_NONE, SW_NONE, {8, 38, 39, 40, 41}};
      for (uint32_t s = 0; s < 70; s++)
        if (s % 13 != 5) {
          sa_order_site[sa_order_n] = (uint16_t)s;
          sa_order_key[sa_order_n] = sa_order_n;
          sa_order_n++;
        }
    }
  }
  nkeys = sa_order_n;
  sa_state = 1;
  sa_columns_load();
}

// The chain started, without the walk it is compared with (that reads pins)
static bool begin(void) {
  if (!sa_chain_load())
    return false;
  sa_live_tail = 0;
  sa_live_set.n = 0xFF;
  sa_chain_order(1);
  sa_chain_settle();
  sa_chain_started = true;
  sa_hw_chain_start(&sa_ram.chain.hw);
  sa_ram.chain.seen_at = timer_read();
  sa_learn_start(false);
  return true;
}

// Runs until the learner is done or `s` seconds of the board have gone by
static double run(double s) {
  const double from = now_us;
  while (now_us - from < s * 1e6) {
    const uint32_t st = sa_ram.chain.learn.state;
    if (st != SA_LEARN_RUNS && st != SA_LEARN_CHECKS)
      break;
    scan();
    sa_chain_task();
  }
  return (now_us - from) / 1e6;
}

// What is left of the address before at the settle in use, the worst input
static double left(void) {
  const double us = sa_ram.chain.hw.settle / 216.0;
  const double bank = sa_ram.chain.hw.settle_bank / 216.0;
  double worst = 0;
  for (uint32_t i = 0; i < 16; i++)
    if (i < 8 || !sa_ram.chain.learn.banks)
      if ((sa_ram.chain.learn.need >> i) & 1) {
      const double x = exp(-fmin(us, bank) / fmax(B.tau[i], B.tau_off[i]));
      worst = x > worst ? x : worst;
    }
  return worst;
}

static uint32_t checks, failed;
static void ok(bool c, const char *what) {
  checks++;
  failed += !c;
  printf("%s %s\n", c ? "ok  " : "FAIL", what);
}

// ---- early live reading (rows with switched power) --------------------------
static double run_early(double s) {
  const double from = now_us;
  while (sa_ram.chain.early.due && sa_ram.chain.learn.state == SA_LEARN_USED &&
         now_us - from < s * 1e6) {
    scan();
    sa_chain_task();
  }
  return (now_us - from) / 1e6;
}
// Key `j` at `level` over a row whose key of that input is at `before`: a live
// reading as the `k`th of its visit, put right, less what the scan reads.
// (No noise: what is left is the error of what was learnt)
static double early_error(uint32_t j, uint32_t row, uint32_t k, double level,
                          double before) {
  const uint32_t in = sa_site_input(sa_order_site[j]);
  const double t = sa_ram.chain.hw.settle_live / 216.0, s = sa_ram.chain.hw.settle / 216.0;
  double v = 0;
  for (uint32_t i = 0; i < SA_LIVE_READS; i++) {
    const double at = t + (k * SA_LIVE_READS + i) * 41 / 27.0;
    v += (level * (1 - exp(-at / B.tau[in])) + before * exp(-at / B.tau_off[in])) / SA_LIVE_READS;
  }
  const double scan = level * (1 - exp(-s / B.tau[in])) + before * exp(-s / B.tau_off[in]);
  uint16_t *const p = &sa_order_val[sa_ram.chain.early.at[row][in]], was = *p;
  *p = (uint16_t)lround(before);
  const uint32_t x = sa_early_fix(row, j, k, (uint32_t)lround(v * 16));
  *p = was;
  return x / 16.0 - scan;
}

static void rows_board(uint32_t r) {
  memset(&settings, 0, sizeof(settings));
  memset(&B, 0, sizeof(B));
  sa_live_bad = 0;
  load(ROWS);
  const double tau = 13 * (0.7 + 1.3 * rnd()), spread = 20 + 50 * rnd();
  B.noise = 0.8 + 2.2 * rnd();
  for (uint32_t i = 0; i < 16; i++) {
    B.tau[i] = tau * (0.85 + 0.3 * rnd());
    // (every third board: the row before goes sooner than the new one comes)
    B.tau_off[i] = B.tau[i] * (r % 3 == 2 ? 0.8 + 0.15 * rnd() : 1);
  }
  for (uint32_t k = 0; k < nkeys; k++)
    B.level[k] = 2700 + spread * gauss();
}

static double tau_most(void) {
  double x = 0;
  for (uint32_t i = 0; i < 14; i++)
    x = fmax(x, B.tau[i]);
  return x;
}

static void early_boards(uint32_t runs) {
  uint32_t used = 0, bad = 0, inputs = 0;
  double worst = 0, wait = 0, took = 0;
  char msg[256];
  for (uint32_t r = 0; r < runs; r++) {
    rows_board(r);
    begin();
    run(3600);
    const double t = run_early(600);
    if (!sa_ram.chain.early.good) {
      printf("  run %u: none (learner state %u, wait %.0f us, slowest %.0f us, noise %.1f)\n", r,
             sa_ram.chain.learn.state, sa_ram.chain.hw.settle / 216.0, tau_most(), B.noise);
      continue;
    }
    used++;
    took += t;
    wait += sa_ram.chain.hw.settle_live / 216.0 / (sa_ram.chain.hw.settle / 216.0);
    double most = 0;
    for (uint32_t j = 0; j < sa_order_n; j++) {
      const uint32_t in = sa_site_input(sa_order_site[j]);
      if (!((sa_ram.chain.early.good >> in) & 1))
        continue;
      inputs++;
      for (uint32_t row = 0; row < sa_ram.chain.hw.visits; row++) {
        const uint32_t q = sa_ram.chain.early.at[row][in];
        if (q == SA_NONE || q == j)
          continue;
        // Both keys anywhere from up to all the way down (700 counts, INVERT)
        for (uint32_t c = 0; c < 4 * SA_LIVE_KEYS; c++) {
          const double x = early_error(j, row, c / 4, B.level[sa_order_key[j]] - 700 * (c & 1),
                                       B.level[sa_order_key[q]] - 350 * (c & 2));
          most = fabs(x) > most ? fabs(x) : most;
        }
      }
    }
    worst = most > worst ? most : worst;
    if (most > 5) {
      bad++;
      printf("  run %u: %.1f counts off, waits %.0f of %.0f us\n", r, most,
             sa_ram.chain.hw.settle_live / 216.0, sa_ram.chain.hw.settle / 216.0);
    }
  }
  snprintf(msg, sizeof(msg),
           "early live readings: %u of %u boards with power rows, after %.0f %% of the settle, %.0f s to learn; "
           "%u keys at every depth over keys at every depth: at most %.1f counts off",
           used, runs, used ? 100 * wait / used : 0, used ? took / used : 0, inputs, worst);
  ok(used * 2 >= runs && !bad, msg);
}

// The live reading and the scan stop agreeing: found out from a key held down
static uint32_t agree(double early_off, double late_off, uint32_t scans) {
  const uint8_t key = sa_order_key[20];
  const uint32_t j = 20;
  sa_chain_t *const h = &sa_ram.chain.hw;
  analog_live_t out;
  uint32_t n = 0;
  for (const uint8_t was = sa_live_bad; n < scans && sa_live_bad == was; n++) {
    analog_live_set(&key, 1, 1);
    const uint32_t c = sa_visit_of(j);
    scan();
    if (!h->live_n)
      break;
    for (uint32_t i = 0; i < h->sched_n; i++) {
      const uint32_t e = h->sched[i];
      if (e < SA_SCHED_LIVE)
        continue;
      const bool early = e != SA_SCHED_TURN && (e & SA_SCHED_EARLY);
      const uint32_t row = h->sched[i - 1];
      if (row == c && e != SA_SCHED_TURN)
        ok(false, "a live reading right after its own row");
      sa_live_t *const to = &h->ring[h->live_head % SA_LIVE_RING];
      to->before = early ? &h->visit[row] : NULL;
      to->keys = h->live_keys[0];
      // (what the pins would give: the reading before it is put right)
      const uint32_t in = sa_site_input(sa_order_site[j]);
      const double last = early ? sa_order_val[sa_ram.chain.early.at[row][in]] : 0;
      const double own = early ? sa_ram.chain.early.fix[in][0].own / 65536.0 : 0;
      const double off = early ? sa_ram.chain.early.fix[in][0].last / 65536.0 : 0;
      const double v = (sa_order_val[j] + (early ? early_off : late_off) + last * off) / (1 + own);
      for (uint32_t k = 0; k < SA_LIVE_READS; k++)
        to->v[k] = (uint16_t)lround(v + B.noise * gauss());
      h->live_head++;
      analog_live_take(&out);
      if (!sa_live_bad && fabs(out.raw16[0] / 16.0 - sa_order_val[j] - (early ? early_off : late_off)) > 8 * B.noise + 1)
        ok(false, "a live reading that is not its key's");
    }
  }
  return n;
}
static void early_disagrees(void) {
  char msg[200];
  do {
    rows_board(0);
    B.noise = 1.5;
    begin();
    run(3600);
    run_early(600);
  } while (!((sa_ram.chain.early.good >> sa_site_input(sa_order_site[20])) & 1));
  agree(0, 0, 20000);
  ok(!sa_live_bad, "live readings that agree: early ones for 20,000 scans of a held key");
  agree(1.5, 0, 20000);
  ok(!sa_live_bad, "... and 1.5 counts off is close enough");
  uint32_t n = agree(8, 0, 200);
  snprintf(msg, sizeof(msg), "early ones 8 counts off: they wait as long as any after %u scans", n);
  ok(sa_live_bad == 1 && n < 60, msg);
  agree(8, 0, 2000);
  ok(sa_live_bad == 1 && sa_ram.chain.hw.live_n == 1 && !sa_ram.chain.early.good,
     "... which agree, so there are live readings still");
  n = agree(0, 12, 200);
  ok(sa_live_bad == 2 && n < 60, "those 12 counts off too: no live readings at all");
  analog_live_set(&sa_order_key[20], 1, 1);
  ok(sa_ram.chain.hw.live_n == 0, "... the plain scan");
  sa_live_bad = 0;
}

int main(int argc, char **argv) {
  const uint32_t runs = argc > 1 ? (uint32_t)atoi(argv[1]) : 10;
  char msg[256];
  srand(7);
  if (getenv("EARLY")) { // only these
    early_boards(runs);
    early_disagrees();
    return failed != 0;
  }
  for (uint32_t kind = 0; kind < KINDS; kind++) {
    uint32_t used = 0, unclear = 0, shorter = 0, longer = 0, bad = 0, open = 0;
    double took = 0, longest = 0, sum = 0, worst = 0, dflt = 0;
    for (uint32_t r = 0; r < runs; r++) {
      memset(&settings, 0, sizeof(settings));
      memset(&B, 0, sizeof(B));
      load(kind);
      const double scale = kind == ROWS ? 13 : 1;
      const double tau = scale * (0.7 + 1.6 * rnd());
      const double spread = 15 + 60 * rnd();
      B.noise = 0.7 + 2.5 * rnd();
      for (uint32_t i = 0; i < 16; i++)
        B.tau[i] = B.tau_off[i] = tau * (0.85 + 0.3 * rnd());
      // Now and then one multiplexer much slower than the others
      if (r % 4 == 1)
        B.tau[r % 9] = B.tau_off[r % 9] = tau * 1.9;
      if (kind == ROWS)
        for (uint32_t i = 0; i < 16; i++)
          B.tau_off[i] = B.tau[i] * (0.75 + 0.2 * rnd());
      for (uint32_t k = 0; k < nkeys; k++)
        B.level[k] = 2000 + spread * gauss();
      if (!begin()) {
        ok(false, "the wiring loads");
        return 1;
      }
      const double t = run(3600);
      took += t;
      longest = t > longest ? t : longest;
      const uint32_t st = sa_ram.chain.learn.state;
      used += st == SA_LEARN_USED;
      unclear += st == SA_LEARN_UNCLEAR;
      open += st == SA_LEARN_RUNS;
      const double us = sa_ram.chain.hw.settle / 216.0;
      if (st == SA_LEARN_UNCLEAR && argc > 2)
        printf("  run %u unclear: tau %.2f noise %.1f spread %.0f after %.0f s (at the default %.2f %% left)\n", r, tau,
               B.noise, spread, t, 100 * left());
      dflt = sa_ram.chain.own_us;
      sum += us;
      shorter += us < dflt;
      longer += us > sa_ram.chain.bank_us;
      if (us != dflt) {
        const double x = left();
        worst = x > worst ? x : worst;
        bad += x > 0.003;
        if (x > 0.003)
          printf("  run %u: tau %.2f noise %.1f spread %.0f: settle %.0f leaves %.2f %%\n",
                 r, tau, B.noise, spread, us, 100 * x);
      }
    }
    snprintf(msg, sizeof(msg),
             "%s: %u boards, %u learnt a shorter wait (mean %.1f us of all, default %.0f), %u a longer one, %u unclear, %u not done; the most any left of the last address: %.2f %%; %.0f s on average, longest %.0f",
             kind_name[kind], runs, shorter, sum / runs, dflt, longer, unclear, open,
             100 * worst, took / runs, longest);
    ok(!bad && !open && shorter * 5 >= runs, msg);
  }

  early_boards(runs);
  early_disagrees();

  // A key that moves: nothing is measured meanwhile, and it goes on after it
  memset(&settings, 0, sizeof(settings));
  memset(&B, 0, sizeof(B));
  load(MADLIGHT);
  for (uint32_t i = 0; i < 16; i++)
    B.tau[i] = B.tau_off[i] = 1.2;
  for (uint32_t k = 0; k < nkeys; k++)
    B.level[k] = 2000 + 40 * gauss();
  B.noise = 1;
  B.finger = true;
  begin();
  fingers_off = false; // (the matrix has named it)
  run(20);
  ok(sa_ram.chain.learn.state == SA_LEARN_RUNS && sa_ram.chain.hw.settle == 16 * 216,
     "a key moving for 20 s: the default stays");
  B.finger = false;
  fingers_off = true;
  run(300);
  const uint32_t learnt = sa_ram.chain.hw.settle / 216;
  ok(sa_ram.chain.learn.state == SA_LEARN_USED && learnt < 16, "and once it is still, the settle is learnt");
  // The next power-up: used at once, checked, kept
  begin();
  ok(sa_ram.chain.learn.state == SA_LEARN_CHECKS && sa_ram.chain.hw.settle / 216 == learnt,
     "the next power-up plays with it at once");
  run(120);
  ok(sa_ram.chain.learn.state == SA_LEARN_USED && settings.learn_info == 0, "and checks it");
  // The board got slower: found out, the default back; for good after three
  for (uint32_t n = 1; n <= 3; n++) {
    for (uint32_t i = 0; i < 16; i++)
      B.tau[i] = B.tau_off[i] = 1.2;
    if (n > 1)
      run(300);
    for (uint32_t i = 0; i < 16; i++)
      B.tau[i] = B.tau_off[i] = 2.9;
    begin();
    const double t = now_us;
    while (settings.learn_info < n && now_us - t < 120e6) {
      scan();
      sa_chain_task();
    }
    snprintf(msg, sizeof(msg), "slower now: found after %.1f s, the default again (%u)",
             (now_us - t) / 1e6, settings.learn_info);
    ok(settings.learn_info == n && sa_ram.chain.hw.settle / 216 == 16, msg);
  }
  ok(sa_ram.chain.learn.state == SA_LEARN_UNCLEAR && settings.learn_settle == 0xFF,
     "the third time it stays with the default");
  // Too noisy to tell
  memset(&settings, 0, sizeof(settings));
  B.noise = 40;
  begin();
  run(900);
  ok(sa_ram.chain.learn.state != SA_LEARN_USED && sa_ram.chain.hw.settle / 216 == 16,
     "a very noisy board: no answer, the default stays");
  (void)walk_at;
  printf("%u checks, %u failed\n", checks, failed);
  return failed != 0;
}
