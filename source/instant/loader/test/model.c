/* See model.h. SW-DP / AHB-AP per ARM IHI 0031, flash controller per ST RM0440. GPL-3.0-or-later. */
#include "model.h"

#include <math.h>
#include <stdio.h>
#include <string.h>

typedef struct {
  /* chip */
  uint8_t flash[FLASH_BYTES];
  uint32_t optr, optr_loaded, idcode, kb;
  uint32_t sec1, sec1_new; /* FLASH_SEC1R: bit 16 BOOT_LOCK, starts from its flash only */
  int no_swen; /* its program does not switch the debug part on */
  int dead;
  /* line */
  int clk, drive; /* drive: -1 let go, 0, 1 */
  enum { L_JTAG, L_LOST, L_IDLE, L_REQ, L_TRN_ACK, L_ACK, L_RDATA, L_RTRN, L_WTRN, L_WDATA, L_ETRN } st;
  uint32_t ones, shift, nbits, zeros_after_reset;
  uint32_t last16;
  int seen_reset, switched, need_id;
  uint32_t req, ack, data;
  int orphan; /* the talker vanished in mid-transfer: what follows until a line reset is nobody's fault */
  int parity_bit;
  /* DP / AP */
  uint32_t ctrl, select, rdbuff, csw, tar;
  int sticky_err, wdataerr;
  uint64_t ap_busy_until;
  uint32_t ap_wait_left;
  /* core */
  uint32_t dhcsr, demcr;
  int halted, running, in_reset, powered;
  /* flash controller */
  uint32_t cr, sr, acr;
  int key_step, optkey_step, key_dead;
  uint32_t optr_new;
  uint64_t busy_until;
  int op; /* 0 none 1 program 2 erase 3 option */
  uint32_t op_addr;
  uint32_t pair_lo; int pair_open; uint32_t pair_addr;
  int cache_stale;
  int hold; /* pulls NRST low after its own reset, until it has seen it low */
} chip_t;

static chip_t c[4];
static int host_en, host_level, rrst_on, rrst_dead, s_en;
static double v_rrst;
uint32_t board_half_options, board_mass_erases;
static uint32_t wait_pm, rng;
static double noise;
static uint64_t cut_at;
static int cut_talker, ap_dead_in_reset;
uint64_t board_clocks, board_ns;
int board_cut;
uint32_t board_violations, board_erases, board_writes, board_noise_hits, board_pushes;
char board_violation_text[256];

static uint32_t rnd(void) { rng ^= rng << 13; rng ^= rng >> 17; rng ^= rng << 5; return rng; }
static void broken(int r, const char *what, uint32_t a) {
  if (c[r].orphan) return;
  if (!board_violations++) snprintf(board_violation_text, sizeof board_violation_text, "reader %d: %s (%08x)", r, what, a);
}
static uint32_t par(uint32_t v) { return (uint32_t)__builtin_parity(v); }

/* ---- the chip's insides ---- */
static void flash_done(int r);
static void core_reset(int r) {
  chip_t *t = &c[r];
  t->running = t->halted = 0;
  flash_done(r);
  if (t->op) { /* a reset in the middle of a flash step leaves rubbish */
    if (t->op == 1) for (int i = 0; i < 8; i++) t->flash[t->op_addr + i] &= (uint8_t)rnd();
    if (t->op == 2) for (uint32_t i = 0; i < 2048; i++) t->flash[t->op_addr + i] |= (uint8_t)rnd();
    if (t->op == 3) { /* settings that contradict their copy: loaded as all ones, protection as level 1 */
      if ((t->optr & 0xFF) != 0xAA && (rnd() & 1)) memset(t->flash, 0xFF, sizeof t->flash);
      t->optr = t->sec1 = 0xFFFFFFFFu; board_half_options++;
    }
  }
  t->op = 0;
  t->cr = 0xC0000000u; t->sr = 0;
  /* Protected and BOOT_LOCK: the debug part is off (DBG_SWEN = 0) until a program switches it on */
  t->acr = (t->optr & 0xFF) != 0xAA && (t->sec1 >> 16 & 1) ? 0x601 : 0x40601; t->key_step = t->optkey_step = t->key_dead = 0;
  t->pair_open = 0;
  t->optr_loaded = t->optr_new = t->optr;
  t->sec1_new = t->sec1;
}
static void core_start(int r) {
  chip_t *t = &c[r];
  if ((t->dhcsr & 1) && (t->demcr & 1)) { t->halted = 1; return; }
  uint32_t sp, pc;
  memcpy(&sp, t->flash, 4); memcpy(&pc, t->flash + 4, 4);
  int from_flash = (t->optr & (1u << 26)) || (t->optr & (1u << 27)) || (t->sec1 >> 16 & 1);
  t->running = from_flash && (sp >> 16) == 0x2000 && (pc & 1) && (pc >> 20) == 0x080;
  if (t->running && !t->no_swen) t->acr |= 1u << 18; /* the readers' program, from build 3 on */
}
/* A reset that comes from inside the chip. NRST_MODE 3 (factory) also pulls NRST low and holds it until it reads low: with
 * the talker driving the wire high through 330R nobody can promise that it ever does */
static void own_reset(int r) {
  chip_t *t = &c[r];
  int mode = (t->optr_loaded >> 28) & 3;
  core_reset(r);
  if (mode != 3 || rrst_dead) { core_start(r); return; }
  t->in_reset = 1;
  if (rrst_on) { t->hold = 1; broken(r, "own reset pulls RRST low against the talker", 0); return; }
  v_rrst = 0.1; /* the wire is free: down it goes, for all three */
}
static void power(int r, int on) {
  chip_t *t = &c[r];
  if (on == t->powered) return;
  if (!on) core_reset(r);
  t->powered = on;
  t->st = L_JTAG; t->drive = -1; t->ones = t->last16 = 0; t->switched = 0; t->need_id = 0;
  t->ctrl = t->select = t->rdbuff = t->csw = t->tar = 0; t->sticky_err = t->wdataerr = 0; t->ap_busy_until = 0;
  t->dhcsr = t->demcr = 0; t->busy_until = 0; t->hold = 0;
  core_reset(r);
  t->in_reset = 1;
}
static void flash_done(int r) {
  chip_t *t = &c[r];
  if (!t->op || board_ns < t->busy_until) return;
  if (t->op == 3) {
    if ((t->optr & 0xFF) != 0xAA && (t->optr_new & 0xFF) == 0xAA) { memset(t->flash, 0xFF, sizeof t->flash); board_mass_erases++; }
    else if ((t->sec1 & ~t->sec1_new) >> 16 & 1) broken(r, "BOOT_LOCK taken back without the protection", t->sec1_new);
    t->optr = t->optr_new; t->sec1 = t->sec1_new;
  }
  t->op = 0; t->sr |= 1u; t->sr &= ~(1u << 16);
}

static int mem_read(int r, uint32_t a, uint32_t *v) {
  chip_t *t = &c[r];
  flash_done(r);
  if (a == 0xE000EDF0) { *v = (t->dhcsr & 0xF) | (t->halted ? 1u << 17 : 0) | (t->in_reset ? 1u << 25 : 0); return 1; }
  if (a == 0xE000EDFC) { *v = t->demcr; return 1; }
  if (t->in_reset) { broken(r, "bus read while in reset", a); return 0; }
  if (a >= 0x08000000 && a < 0x08000000 + t->kb * 1024) {
    if (t->op) return -1;
    if ((t->optr & 0xFF) != 0xAA) return 0;
    if (t->cache_stale && (t->acr & 0x600)) broken(r, "flash read through a cache that was not emptied", a);
    memcpy(v, t->flash + (a - 0x08000000), 4);
    return 1;
  }
  switch (a) {
    case 0xE0042000: *v = t->idcode; return 1;
    case 0x1FFF75E0: *v = 0xABCD0000u | t->kb; return 1;
    case 0x40022000: *v = t->acr; return 1;
    case 0x40022010: *v = t->sr | (t->op ? 1u << 16 : 0); return 1;
    case 0x40022014: *v = t->cr; return 1;
    case 0x40022020: *v = t->optr_new; return 1;
    case 0x40022070: *v = t->sec1_new; return 1;
    case 0xE0042008: *v = 0; return 1;
  }
  broken(r, "read of an address the programmer has no business with", a);
  return 0;
}
static int mem_write(int r, uint32_t a, uint32_t v) {
  chip_t *t = &c[r];
  flash_done(r);
  if (a == 0xE000EDF0) {
    if ((v >> 16) != 0xA05F) { broken(r, "DHCSR without its key", v); return 1; }
    t->dhcsr = v & 0xF;
    if (!(v & 1)) { if (t->halted) { t->halted = 0; if (!t->in_reset) t->running = 0; } }
    else if ((v & 2) && !t->in_reset) { t->halted = 1; t->running = 0; }
    return 1;
  }
  if (a == 0xE000EDFC) { t->demcr = v; return 1; }
  if (a == 0xE000ED0C && v == 0x05FA0004) { if (!t->in_reset) own_reset(r); return 1; }
  if (t->in_reset) { broken(r, "bus write while in reset", a); return 0; }
  if (a >= 0x08000000 && a < 0x08000000 + t->kb * 1024) {
    uint32_t o = a - 0x08000000;
    if (t->op) return -1;
    if (!t->halted) broken(r, "flash write while the core runs", a);
    if (!(t->cr & 1) || (t->cr & 0x80000000u)) { broken(r, "flash write without PG", a); t->sr |= 1u << 7; return 1; }
    if (t->sr & 0xC3FAu) { broken(r, "flash write with old errors set", a); t->sr |= 1u << 7; return 1; }
    if (!t->pair_open) {
      if (o & 7) { broken(r, "double word starts off its boundary", a); t->sr |= 1u << 5; return 1; }
      t->pair_open = 1; t->pair_addr = o; t->pair_lo = v;
      return 1;
    }
    t->pair_open = 0;
    if (o != t->pair_addr + 4) { broken(r, "second half of a double word at the wrong place", a); t->sr |= 1u << 5; return 1; }
    uint32_t old[2];
    memcpy(old, t->flash + t->pair_addr, 8);
    if ((old[0] & old[1]) != 0xFFFFFFFFu && (t->pair_lo | v)) { broken(r, "write to cells that are not blank", a); t->sr |= 1u << 3; return 1; }
    memcpy(t->flash + t->pair_addr, &t->pair_lo, 4); memcpy(t->flash + o, &v, 4);
    t->op = 1; t->op_addr = t->pair_addr; t->busy_until = board_ns + 81690; t->cache_stale = 1;
    board_writes++;
    return 1;
  }
  switch (a) {
    case 0xE0042008: return 1;
    case 0x40022000:
      if ((v & 0x800) && (v & 0x200)) broken(r, "cache emptied while on", v);
      if ((v & 0x1000) && !(v & 0x400)) t->cache_stale = 0;
      t->acr = v & 0x7FFFF; return 1; /* bit 18, DBG_SWEN: 0 switches the debug part off (see begin) */
    case 0x40022008:
      if (t->key_dead) { broken(r, "key after a wrong key", v); return 0; }
      if (t->key_step == 0 && v == 0x45670123) t->key_step = 1;
      else if (t->key_step == 1 && v == 0xCDEF89AB && (t->cr >> 31)) { t->cr &= 0x7FFFFFFFu; t->key_step = 0; }
      else { t->key_dead = 1; broken(r, "wrong flash key", v); return 0; }
      return 1;
    case 0x4002200C:
      if (t->optkey_step == 0 && v == 0x08192A3B) t->optkey_step = 1;
      else if (t->optkey_step == 1 && v == 0x4C5D6E7F && !(t->cr >> 31)) { t->cr &= ~(1u << 30); t->optkey_step = 0; }
      else { broken(r, "wrong option key", v); return 0; }
      return 1;
    case 0x40022010: t->sr &= ~v; return 1;
    case 0x40022014:
      if (t->op) { broken(r, "CR written while busy", v); return 1; }
      if (t->cr >> 31) { broken(r, "CR written while locked", v); return 1; }
      if ((v & 3) == 3) broken(r, "PG and PER together", v);
      if (v & (1u << 27)) { /* OBL_LAUNCH: a system reset */
        own_reset(r); return 1;
      }
      if (v & (1u << 16)) {
        if (!(v & 2) || !(t->cr & 2)) { broken(r, "STRT without PER set first", v); return 1; }
        if (!t->halted) broken(r, "erase while the core runs", v);
        if (t->sr & 0xC3FAu) { broken(r, "erase with old errors set", v); return 1; }
        uint32_t p = (v >> 3) & 0x7F;
        if (p >= 64) { broken(r, "page number", v); return 1; }
        memset(t->flash + p * 2048, 0xFF, 2048);
        t->op = 2; t->op_addr = p * 2048; t->busy_until = board_ns + 22020000ull; board_erases++; t->cache_stale = 1;
      }
      if (v & (1u << 17)) {
        if (t->cr & (1u << 30)) { broken(r, "option start while locked", v); return 1; }
        if ((t->optr_new & 0xFF) != 0xAA) broken(r, "read protection switched on", t->optr_new);
        if ((t->optr & 0xFF) == 0xCC) { broken(r, "level 2 is for ever", v); return 1; }
        t->op = 3; t->busy_until = board_ns + 25000000ull;
      }
      if (v & (1u << 31)) { t->cr |= 0xC0000000u; }
      t->cr = (t->cr & 0xC0000000u) | (v & 0x3FFFFFFFu & ~(3u << 16));
      t->pair_open = 0;
      return 1;
    case 0x40022020:
      if (t->cr & (1u << 30)) { broken(r, "option write while locked", v); return 1; }
      t->optr_new = v; return 1;
    case 0x40022070:
      if (t->cr & (1u << 30)) { broken(r, "option write while locked", v); return 1; }
      t->sec1_new = v; return 1;
  }
  broken(r, "write to an address the programmer has no business with", a);
  return 0;
}

/* ---- the debug port ---- */
static void step_tar(chip_t *t) { if (((t->csw >> 4) & 3) == 1) t->tar = (t->tar & ~0x3FFu) | ((t->tar + 4) & 0x3FFu); }
/* 1 OK, 2 WAIT, 4 FAULT */
static uint32_t begin(int r) {
  chip_t *t = &c[r];
  if (!(t->acr & (1u << 18))) return 0; /* the program behind the wires switched the debug part off: silence until a reset */
  int ap = t->req & 1, rd = (t->req >> 1) & 1; uint32_t a = (t->req & 0xC);
  if (t->need_id && !(rd && !ap && a == 0)) { broken(r, "first access after a line reset was not the ID", t->req); return 0; }
  t->need_id = 0;
  if (!ap && ((rd && (a == 0 || a == 4)) || (!rd && a == 0))) { /* always answered */
    if (rd) t->data = a == 0 ? 0x2BA01477u : (t->ctrl & 0x50000000u) | ((t->ctrl & 0x50000000u) << 1) | (t->sticky_err ? 0x20u : 0) | (t->wdataerr ? 0x80u : 0) | 0x40u;
    return 1;
  }
  if (t->sticky_err || t->wdataerr) return 4;
  if ((ap || (rd && a == 0xC)) && wait_pm && rnd() % 1000 < wait_pm) return 2;
  flash_done(r);
  if (!ap) {
    if (rd) t->data = a == 0xC ? t->rdbuff : 0;
    return 1;
  }
  if ((t->ctrl & 0x50000000u) != 0x50000000u) { broken(r, "AP used before power-up", a); return 4; }
  if (t->select & 0xFF000000u) return 4;
  if (ap_dead_in_reset && t->in_reset && a == 0xC) { t->sticky_err = 1; return 1; }
  if (rd) {
    uint32_t v = 0;
    if ((a | (t->select & 0xF0)) == 0xFC) v = 0x24770011;
    else if (a == 0) v = t->csw | 0x40u;
    else if (a == 4) v = t->tar;
    else if (a == 0xC) {
      if ((t->csw & 7) != 2) broken(r, "not a 32 bit access", t->csw);
      int k = mem_read(r, t->tar, &v);
      if (k < 0) return 2;
      if (!k) { t->sticky_err = 1; } else step_tar(t);
    }
    t->data = t->rdbuff; t->rdbuff = v;
  } else if (a == 0xC && c[r].op && t->tar >> 24 == 8) return 2;
  return 1;
}
static void finish_write(int r) {
  chip_t *t = &c[r];
  int ap = t->req & 1; uint32_t a = t->req & 0xC, v = t->data;
  if (!ap) {
    if (a == 0) { if (v & 4) t->sticky_err = 0; if (v & 8) t->wdataerr = 0; }
    if (a == 4) t->ctrl = v;
    if (a == 8) t->select = v;
    return;
  }
  if (a == 0) t->csw = v;
  if (a == 4) t->tar = v;
  if (a == 0xC) {
    if ((t->csw & 7) != 2) broken(r, "not a 32 bit access", t->csw);
    int k = mem_write(r, t->tar, v);
    if (k == 0) t->sticky_err = 1; else step_tar(t);
  }
}
static void line_reset_seen(chip_t *t) { t->orphan = 0; t->st = L_IDLE; t->drive = -1; t->need_id = 1; t->nbits = 0; }

/* rising clock edge with the level on RSWDIO */
static void edge(int r, int bit, int host_drives) {
  chip_t *t = &c[r];
  t->last16 = (t->last16 >> 1) | ((uint32_t)bit << 15);
  t->ones = bit && t->drive < 0 ? t->ones + 1 : 0;
  if (t->ones >= 50) t->seen_reset = 1;
  if (t->st == L_JTAG) {
    if (t->seen_reset && (t->last16 & 0xFFFF) == 0xE79E) { t->switched = 1; t->seen_reset = 0; t->st = L_LOST; }
    return;
  }
  if (t->ones == 50) { line_reset_seen(t); return; }
  if (t->need_id && t->ones > 50) return;
  switch (t->st) {
    case L_LOST: return;
    case L_IDLE:
      if (bit) {
        if (t->need_id == 1 && t->zeros_after_reset < 2) { t->st = L_LOST; return; } /* no idle clocks: the chip stops listening */
        t->st = L_REQ; t->shift = 1; t->nbits = 1;
      } else t->zeros_after_reset++;
      return;
    case L_REQ:
      t->shift |= (uint32_t)bit << t->nbits++;
      if (!host_drives) { t->st = L_LOST; return; }
      if (t->nbits < 8) return;
      if (!(t->shift & 0x80) || (t->shift & 0x40) || par((t->shift >> 1) & 0xF) != ((t->shift >> 5) & 1)) { t->st = L_LOST; return; }
      t->req = (t->shift >> 1) & 0xF; /* APnDP, RnW, A2, A3 */
      t->st = L_TRN_ACK;
      return;
    case L_TRN_ACK:
      if (host_drives) broken(r, "talker still driving in the turnaround", 0);
      t->ack = begin(r);
      if (!t->ack) { t->st = L_LOST; return; }
      t->st = L_ACK; t->nbits = 0; t->drive = (int)(t->ack & 1);
      return;
    case L_ACK:
      if (++t->nbits < 3) { t->drive = (int)((t->ack >> t->nbits) & 1); return; }
      if (t->ack != 1) { t->drive = -1; t->st = L_ETRN; return; }
      if (t->req & 2) { t->st = L_RDATA; t->nbits = 0; t->drive = (int)(t->data & 1); }
      else { t->drive = -1; t->st = L_WTRN; }
      return;
    case L_RDATA:
      if (++t->nbits < 32) t->drive = (int)((t->data >> t->nbits) & 1);
      else if (t->nbits == 32) t->drive = (int)par(t->data);
      else { t->drive = -1; t->st = L_ETRN; }
      return;
    case L_ETRN: t->st = L_IDLE; return;
    case L_WTRN: t->st = L_WDATA; t->nbits = 0; t->data = 0; return;
    case L_WDATA:
      if (!host_drives && !t->orphan) { broken(r, "talker let go during its data", t->nbits); t->st = L_LOST; return; }
      if (t->nbits < 32) { t->data |= (uint32_t)bit << t->nbits++; return; }
      if (par(t->data) != (uint32_t)bit) t->wdataerr = 1;
      else finish_write(r);
      t->st = L_IDLE;
      return;
    default: return;
  }
}

/* ---- the wires ---- */
static int raw_line(void) {
  for (int r = 1; r <= 3; r++) if (c[r].dead == 2) return 0;
  int lvl = -1;
  for (int r = 1; r <= 3; r++)
    if (c[r].powered && !c[r].dead && c[r].drive >= 0) { if (lvl >= 0 && lvl != c[r].drive) board_pushes++; lvl = c[r].drive; }
  if (host_en) { if (lvl >= 0) board_pushes++; lvl = host_level; }
  return lvl < 0 ? 1 : lvl; /* PA13 pull-ups */
}
static int noisy(int v) {
  if (noise > 0 && rnd() / 4294967296.0 < noise) { board_noise_hits++; return !v; }
  return v;
}
int board_line(void) { return board_cut ? 1 : noisy(raw_line()); }
void board_host_enable(int on) { host_en = on; }
void board_host_level(int l) { host_level = l; }
void board_host_dio(int v) { host_en = v >= 0; if (v >= 0) host_level = v; }
void board_clk(int r, int level) {
  chip_t *t = &c[r];
  if (board_cut) return;
  if (level && !t->clk) {
    board_clocks++;
    if (cut_at && board_clocks >= cut_at) { board_cut = 1; if (!cut_talker) for (int i = 1; i <= 3; i++) power(i, 0); return; }
    if (t->powered && !t->dead) {
      if (t->st != L_IDLE) t->zeros_after_reset = t->st == L_LOST ? 0 : t->zeros_after_reset;
      int was = t->need_id;
      edge(r, noisy(raw_line()), host_en);
      if (t->need_id && !was) t->zeros_after_reset = 0;
      if (t->ones > 0 && t->need_id) t->zeros_after_reset = t->st == L_REQ ? t->zeros_after_reset : 0;
    }
  }
  t->clk = level;
}
static void resets(void) {
  for (int r = 1; r <= 3; r++) {
    chip_t *t = &c[r];
    if (!t->powered) continue;
    double v = rrst_dead ? 3.3 : v_rrst;
    if (v < 0.8 && t->hold) t->hold = 0;
    if (v < 0.8 && !t->in_reset) { t->in_reset = 1; core_reset(r); }
    if (v > 2.31 && t->in_reset && !t->hold) { t->in_reset = 0; core_start(r); }
  }
}
void board_time(uint32_t ns) {
  if (board_cut) return;
  board_ns += ns;
  double target = rrst_on ? 2.9 : 0.45, tau = rrst_on ? 86000.0 : 640000.0;
  if (fabs(v_rrst - target) < 0.001) return;
  v_rrst = target + (v_rrst - target) * exp(-(double)ns / tau);
  resets();
}
void board_rrst(int on) { rrst_on = on; }
void board_s_en(int on) { s_en = on; if (!board_cut) { for (int r = 1; r <= 3; r++) power(r, on); resets(); } }

void board_new(uint32_t seed) {
  memset(c, 0, sizeof c);
  rng = seed * 2654435761u + 1u;
  for (int r = 1; r <= 3; r++) {
    memset(c[r].flash, 0xFF, FLASH_BYTES);
    c[r].sec1 = c[r].sec1_new = 0xFF00FF00u;
    c[r].optr = 0xFFEFF8AAu; c[r].idcode = 0x20036468u; c[r].kb = 128; c[r].drive = -1; c[r].in_reset = 1;
  }
  host_en = rrst_on = rrst_dead = s_en = 0; v_rrst = 0; wait_pm = 0; noise = 0; cut_at = 0; ap_dead_in_reset = 0;
  board_clocks = board_ns = 0; board_cut = 0; board_violations = board_erases = board_writes = board_noise_hits = board_pushes = board_half_options = board_mass_erases = 0;
  board_violation_text[0] = 0;
}
uint8_t *board_flash(int r) { return c[r].flash; }
void board_option(int r, uint32_t o) { c[r].optr = o; }
uint32_t board_get_option(int r) { return c[r].optr; }
void board_lock(int r, int on) { c[r].sec1 = on ? 0xFFFFFFFFu : 0xFF00FF00u; }
int board_get_lock(int r) { return (int)(c[r].sec1 >> 16 & 1); }
void board_old_program(int r, int on) { c[r].no_swen = on; }
void board_chip(int r, uint32_t id, uint32_t kb) { c[r].idcode = id; c[r].kb = kb; }
void board_dead(int r, int d) { c[r].dead = d; }
void board_wait(uint32_t pm) { wait_pm = pm; }
void board_noise(double p) { noise = p; }
void board_no_bus_in_reset(int on) { ap_dead_in_reset = on; }
void board_rrst_broken(int b) { rrst_dead = b; }
void board_power_cut_at(uint64_t k) { cut_at = k; cut_talker = 0; }
void board_talker_stops_at(uint64_t k) { cut_at = k; cut_talker = 1; }
void board_power_cycle(void) {
  cut_at = 0; board_cut = 0; host_en = 0; rrst_on = 0; v_rrst = 0;
  for (int r = 1; r <= 3; r++) { power(r, 0); c[r].clk = 0; }
}
void board_talker_reset(void) { cut_at = 0; board_cut = 0; host_en = 0; rrst_on = 0; for (int r = 1; r <= 3; r++) { c[r].clk = 0; c[r].orphan = 1; } }
int board_running(int r) { return c[r].running; }
int board_halted(int r) { return c[r].halted; }
int board_debug_left(int r) { return (c[r].dhcsr & 1) || (c[r].demcr & 1); }
