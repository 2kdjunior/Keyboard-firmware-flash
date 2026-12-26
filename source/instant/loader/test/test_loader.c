/* PC tests of the readers' programmer against the strict model. GPL-3.0-or-later. make && ./test_loader */
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "../instant_loader.h"
#include "model.h"

static uint8_t img[16 * 1024], old_img[16 * 1024];
#define IMG_SIZE 9104u
/* the loader sees it as const; the tests change it through carried_image (test/image.c) */
extern uint8_t carried_image[16 * 1024];
static void set_image(const uint8_t *b) { memcpy(carried_image, b, 16 * 1024); }

static int fails, checks;
static uint64_t last_hook, worst_gap;
void instant_loader_idle_hook(void) {
  if (board_ns - last_hook > worst_gap) worst_gap = board_ns - last_hook;
  last_hook = board_ns;
}
#define CHECK(x, ...) do { checks++; if (!(x)) { fails++; if (fails < 25) { printf("  FAIL %s:%d %s ", __func__, __LINE__, #x); printf(__VA_ARGS__); printf(" [%s]\n", board_violation_text); } } } while (0)

static void make(uint8_t *b, uint32_t seed) {
  uint32_t x = seed * 7919u + 3u;
  for (uint32_t i = 0; i < IMG_SIZE; i++) { x = x * 1103515245u + 12345u; b[i] = (uint8_t)(x >> 16); }
  uint32_t v[2] = {0x20005800u, 0x080001D9u};
  memcpy(b, v, 8);
  memset(b + 5000, 0xFF, 200); /* a gap */
  memset(b + IMG_SIZE, 0xFF, sizeof img - IMG_SIZE);
}
static int holds(int r) { return !memcmp(board_flash(r), img, IMG_SIZE); }
static void all_good(const char *what, uint8_t mask) {
  CHECK(board_violations == 0, "%s", what);
  for (int r = 1; r <= 3; r++) {
    if (!(mask & (1 << (r - 1)))) continue;
    CHECK(holds(r), "%s reader %d", what, r);
    CHECK(board_running(r), "%s reader %d not running", what, r);
    CHECK(!board_debug_left(r), "%s reader %d", what, r);
    CHECK(((board_get_option(r) >> 28) & 3) == 1 && (board_get_option(r) & 0xFF) == 0xAA, "%s reader %d settings %08x", what, r, board_get_option(r));
  }
}

static void t_blank(void) {
  board_new(1);
  CHECK(instant_loader_run(7), " ");
  all_good("blank", 7);
  for (int r = 1; r <= 3; r++) CHECK(instant_loader_status(r) == INSTANT_LOADER_WRITTEN && instant_loader_progress(r) == 100 && instant_loader_attempts(r) == 1, " ");
  CHECK(board_pushes == 0, "%u", board_pushes);
  CHECK(board_erases == 0, "%u", board_erases);
  printf("  three blank readers: %.2f s, %llu clocks, %u double words, %u page erases\n", board_ns / 1e9, (unsigned long long)board_clocks, board_writes, board_erases);
  uint64_t t = board_ns;
  board_writes = 0;
  CHECK(instant_loader_run(7), " ");
  CHECK(board_writes == 0 && board_erases == 0 && instant_loader_status(2) == INSTANT_LOADER_SAME, " ");
  printf("  same again (nothing to write): %.2f s\n", (board_ns - t) / 1e9);
  t = board_ns;
  for (int r = 1; r <= 3; r++) memcpy(board_flash(r), old_img, sizeof old_img);
  CHECK(instant_loader_run(7), " ");
  all_good("old", 7);
  printf("  three readers with an older program: %.2f s, %u page erases\n", (board_ns - t) / 1e9, board_erases);
  printf("  longest time without feeding the watchdog: %.2f ms\n", worst_gap / 1e6);
}
static void t_alone(void) { /* one at a time: the others' flash must not change by a bit, even while all three hold different things */
  for (int r = 1; r <= 3; r++) {
    board_new(20 + r);
    for (int o = 1; o <= 3; o++) for (uint32_t i = 0; i < FLASH_BYTES; i++) board_flash(o)[i] = (uint8_t)(i * 31 + o * 7 + (i >> 9));
    static uint8_t keep[4][FLASH_BYTES];
    for (int o = 1; o <= 3; o++) memcpy(keep[o], board_flash(o), FLASH_BYTES);
    CHECK(instant_loader_run((uint8_t)(1 << (r - 1))), " ");
    all_good("alone", (uint8_t)(1 << (r - 1)));
    for (int o = 1; o <= 3; o++)
      if (o != r) CHECK(!memcmp(keep[o], board_flash(o), FLASH_BYTES), "reader %d changed %d", r, o);
    uint32_t end = (IMG_SIZE + 2047) / 2048 * 2048;
    CHECK(!memcmp(keep[r] + end, board_flash(r) + end, FLASH_BYTES - end), "pages behind the program touched");
    CHECK(board_pushes == 0, " ");
  }
}
static void t_one_page(void) {
  board_new(3);
  instant_loader_run(7);
  board_flash(2)[4096 + 77] ^= 4;
  board_erases = 0;
  CHECK(instant_loader_run(2), " ");
  all_good("one page", 7);
  CHECK(board_erases == 2, "%u", board_erases); /* the page and page 0, which goes last */
}
static void t_faults(void) {
  for (int r = 1; r <= 3; r++) {
    board_new(4);
    board_dead(r, 1);
    CHECK(!instant_loader_run(7), " ");
    CHECK(instant_loader_status(r) == INSTANT_LOADER_FAILED && instant_loader_error(r) == INSTANT_LOADER_ERR_NO_ANSWER && instant_loader_attempts(r) == 3, "%d", instant_loader_error(r));
    all_good("one dead", (uint8_t)(7 & ~(1 << (r - 1))));
  }
  uint64_t t = board_ns;
  board_new(5);
  board_dead(1, 2); /* data wire shorted to ground: nobody can be reached, but it must end */
  CHECK(!instant_loader_run(7), " ");
  for (int r = 1; r <= 3; r++) CHECK(instant_loader_status(r) == INSTANT_LOADER_FAILED && instant_loader_error(r) != INSTANT_LOADER_OK, " ");
  t = board_ns;
  printf("  data wire shorted: gives up after %.2f s, error \"%s\"\n", t / 1e9, instant_loader_error_text(instant_loader_error(1)));
  board_new(6);
  board_chip(2, 0x20036469u, 512);
  CHECK(!instant_loader_run(7), " ");
  CHECK(instant_loader_error(2) == INSTANT_LOADER_ERR_WRONG_CHIP && (instant_loader_detail(2) & 0xFFF) == 0x469, " ");
  CHECK(board_flash(2)[0] == 0xFF, " ");
  all_good("wrong chip", 5);
  board_new(7);
  board_option(1, 0xFFEFF8CCu); /* protected for ever: hands off */
  CHECK(!instant_loader_run(7) && instant_loader_error(1) == INSTANT_LOADER_ERR_LOCKED, " ");
  CHECK(board_get_option(1) == 0xFFEFF8CCu, " ");
  all_good("locked for ever", 6);
  board_new(7);
  memcpy(board_flash(1), old_img, sizeof old_img);
  board_option(1, 0xFFFFFFFFu); /* settings lost in a power cut: counts as protected, and is taken back */
  CHECK(instant_loader_run(7), "%d", instant_loader_error(1));
  CHECK(board_mass_erases == 1, " ");
  all_good("half written settings", 7);
  /* The same, and the chip also starts from its flash only: no debug part until its program opens it */
  board_new(7);
  for (int r = 1; r <= 3; r++) memcpy(board_flash(r), r == 2 ? img : old_img, sizeof old_img);
  for (int r = 1; r <= 3; r++) { board_option(r, 0xFFFFFFFFu); board_lock(r, 1); }
  CHECK(instant_loader_run(7), "%d %d", instant_loader_error(1), instant_loader_error(2));
  CHECK(board_mass_erases == 3 && !board_get_lock(1) && !board_get_lock(2) && !board_get_lock(3), "%u", board_mass_erases);
  all_good("half written settings, debug part off", 7);
  board_new(7);
  board_option(1, 0xFFFFFFFFu); board_lock(1, 1); /* such a chip without a program: nobody can help it. It must be said */
  memcpy(board_flash(2), old_img, sizeof old_img);
  board_option(2, 0xFFFFFFFFu); board_lock(2, 1); board_old_program(2, 1);
  CHECK(!instant_loader_run(7), " ");
  CHECK(instant_loader_error(1) == INSTANT_LOADER_ERR_NO_ANSWER && instant_loader_error(2) == INSTANT_LOADER_ERR_NO_ANSWER, "%d %d", instant_loader_error(1), instant_loader_error(2));
  all_good("the reader beside them", 4);
  board_new(8);
  board_option(1, 0xFBEFF8AAu); /* the pin is ignored, nBOOT0 = 1: starts flash, leave that part */
  board_option(2, 0xF3EFF8AAu); /* the pin is ignored, nBOOT0 = 0: would never start the program */
  CHECK(instant_loader_run(7), "%d", instant_loader_error(2));
  all_good("boot setting", 7);
  CHECK(board_get_option(1) == 0xDBEFF8AAu && board_get_option(2) == 0xDFEFF8AAu && board_get_option(3) == 0xDFEFF8AAu, "%08x", board_get_option(2));
  CHECK(board_mass_erases == 0, " ");
  board_new(9);
  board_rrst_broken(1); /* reset wire open: still works by force */
  bool ok = instant_loader_run(7);
  CHECK(ok && holds(1) && holds(2) && holds(3), "%d", instant_loader_error(1));
}
static void t_no_bus(void) {
  board_new(10);
  board_no_bus_in_reset(1);
  CHECK(instant_loader_run(7), "%d", instant_loader_error(1));
  CHECK(instant_loader_attempts(1) == 2, " ");
  all_good("no bus in reset", 7);
}
static void t_wait(void) {
  for (uint32_t pm = 10; pm <= 700; pm += 230) {
    board_new(pm);
    board_wait(pm);
    CHECK(instant_loader_run(7), "%u", pm);
    all_good("WAIT answers", 7);
  }
}
static void t_noise(int runs) {
  const double level[] = {1e-6, 1e-5, 5e-5};
  for (int l = 0; l < 3; l++) {
    int bad = 0, liar = 0;
    uint32_t hits = 0;
    for (int s = 0; s < runs; s++) {
      board_new(1000 + s);
      for (int r = 1; r <= 3; r++) if (s & 1) memcpy(board_flash(r), old_img, sizeof old_img);
      board_noise(level[l]);
      bool ok = instant_loader_run(7);
      hits += board_noise_hits;
      if (!ok) bad++;
      for (int r = 1; r <= 3; r++) if (instant_loader_status(r) != INSTANT_LOADER_FAILED && !holds(r)) liar++;
      if (!ok) { board_noise(0); board_violations = 0; CHECK(instant_loader_run(7), "after noise"); }
      CHECK(holds(1) && holds(2) && holds(3), " ");
    }
    CHECK(!liar, "said good but was not");
    printf("  wrong bit every %.0f clocks: %d of %d runs needed another run, %d false \"good\" (%u wrong bits)\n", 1 / level[l], bad, runs, liar, hits);
  }
}
static void t_cut(int steps, bool talker_only) {
  int half = 0, started_half = 0;
  for (int from_old = 0; from_old < 2; from_old++) {
    board_new(50);
    if (from_old) for (int r = 1; r <= 3; r++) memcpy(board_flash(r), old_img, sizeof old_img);
    instant_loader_run(7);
    uint64_t total = board_clocks;
    for (int i = 0; i < steps; i++) {
      board_new(60 + i);
      if (from_old) for (int r = 1; r <= 3; r++) memcpy(board_flash(r), old_img, sizeof old_img);
      uint64_t at = 1 + total * (uint64_t)i / steps + (uint64_t)(rand() % 97);
      if (talker_only) board_talker_stops_at(at); else board_power_cut_at(at);
      instant_loader_run(7);
      if (!board_cut) continue;
      if (talker_only) board_talker_reset(); else board_power_cycle();
      uint32_t v = board_violations;
      CHECK(v == 0, "before the cut at %d", i);
      /* plug it in again: whatever starts must be a whole program, old or new */
      if (!talker_only) {
        board_s_en(1); board_rrst(1);
        for (int k = 0; k < 40; k++) board_time(100000);
        for (int r = 1; r <= 3; r++) {
          bool whole = holds(r) || !memcmp(board_flash(r), old_img, IMG_SIZE);
          if (!whole) half++;
          if (board_running(r) && !whole) started_half++;
        }
        board_power_cycle();
      }
      board_pushes = 0;
      CHECK(instant_loader_run(7), "after a cut at step %d: %d %d %d", i, instant_loader_error(1), instant_loader_error(2), instant_loader_error(3));
      all_good(talker_only ? "talker restarted" : "power cut", 7);
      CHECK(board_pushes == 0, "%u clashes on the data wire after a restart", board_pushes);
    }
  }
  CHECK(started_half == 0, "%d half programs started", started_half);
  printf("  %s at %d places: all recovered; %d half-written readers seen, %d of them started\n", talker_only ? "talker restarted" : "power cut", 2 * steps, half, started_half);
}
/* Empty chips, power cuts packed into the time in which the settings are written: never without a program in them, as a
 * chip in that state can only be reached through its program */
static void t_cut_first(int steps) {
  int lost = 0, half = 0;
  uint64_t from = 0, to = 0;
  for (int i = -2000; i < steps; i++) {
    if (i < 0 && from && to) { i = 0; }
    board_new(900 + (uint32_t)i);
    const uint64_t at = i < 0 ? (uint64_t)(i + 2001) * 500 : from + (to - from) * (uint64_t)i / (uint64_t)steps;
    board_power_cut_at(at);
    instant_loader_run(1);
    if (!board_cut) { if (i < 0) { i = -1; if (!to) to = at; } continue; }
    const bool h = board_half_options != 0;
    if (i < 0) { if (h && !from) from = at - 500; if (h) to = at + 500; continue; }
    board_power_cycle();
    half += h;
    if (h && !holds(1)) lost++;
    CHECK(instant_loader_run(1), "cut at clock %llu: %d", (unsigned long long)at, instant_loader_error(1));
    all_good("first load cut in the settings", 1);
  }
  CHECK(half > steps / 4, "%d", half);
  CHECK(!lost, "%d empty chips with half written settings", lost);
  printf("  an empty reader, power cut at %d places around the settings: %d times left half written, all recovered\n", steps, half);
}
/* The program is in already, only the settings are new: cuts all over that short time */
static void t_cut_settings(int steps, bool talker_only) {
  uint32_t half = 0;
  uint64_t total = 0;
  for (int i = -1; i < steps; i++) {
    board_new(500 + i);
    for (int r = 1; r <= 3; r++) memcpy(board_flash(r), img, sizeof img);
    if (i >= 0) { if (talker_only) board_talker_stops_at(1 + total * i / steps); else board_power_cut_at(1 + total * i / steps); }
    instant_loader_run(7);
    if (i < 0) { total = board_clocks; continue; }
    if (!board_cut) continue;
    if (talker_only) board_talker_reset(); else board_power_cycle();
    half += board_half_options;
    CHECK(board_violations == 0, "at %d", i);
    if (talker_only || (i & 1)) { /* half of the time it is started once in between, as it would be */
      board_s_en(1); board_rrst(1);
      for (int k = 0; k < 40; k++) board_time(100000);
      if (!talker_only) board_power_cycle();
    }
    CHECK(instant_loader_run(7), "settings cut at %d: %d %d %d", i, instant_loader_error(1), instant_loader_error(2), instant_loader_error(3));
    all_good("settings cut", 7);
  }
  CHECK(talker_only || half > 20, "%u", half);
  printf("  %s at %d places while the settings are written: all recovered (%u times they were left half written)\n", talker_only ? "talker restarted" : "power cut", steps, half);
}
static void t_image(void) {
  board_new(70);
  uint8_t save[8];
  memcpy(save, img, 8);
  memset(img, 0xFF, 8);
  set_image(img);
  CHECK(!instant_loader_run(7) && instant_loader_error(1) == INSTANT_LOADER_ERR_IMAGE && board_writes == 0, " ");
  memcpy(img, save, 8);
  set_image(img);
}

int main(int argc, char **argv) {
  int n = argc > 1 ? atoi(argv[1]) : 1;
  make(img, 1); make(old_img, 2);
  set_image(img);
  t_blank(); t_alone(); t_one_page(); t_faults(); t_no_bus(); t_wait(); t_image();
  t_noise(20 * n);
  t_cut(150 * n, false);
  t_cut(150 * n, true);
  t_cut_first(200 * n);
  t_cut_settings(400 * n, false);
  t_cut_settings(400 * n, true);
  printf("%d checks, %d failed\n", checks, fails);
  return fails != 0;
}
