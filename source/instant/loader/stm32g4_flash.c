/* STM32G431 over SWD. GPL-3.0-or-later. Register facts: ST RM0440 and stm32g431xx.h. */
#include "stm32g4_flash.h"

#include "instant_pins.h"
#include "swd.h"

#define DHCSR 0xE000EDF0u
#define DEMCR 0xE000EDFCu
#define AIRCR 0xE000ED0Cu
#define DBGKEY 0xA05F0000u
#define DBGMCU_IDCODE 0xE0042000u
#define DBGMCU_APB1FZR1 0xE0042008u
#define FLASHSIZE 0x1FFF75E0u
#define FLASH_BASE_ADDR 0x08000000u
#define F_ACR 0x40022000u
#define F_KEYR 0x40022008u
#define F_OPTKEYR 0x4002200Cu
#define F_SR 0x40022010u
#define F_CR 0x40022014u
#define F_OPTR 0x40022020u
#define F_SEC1R 0x40022070u
#define SEC_BOOT_LOCK (1u << 16)
#define ACR_ICRST (1u << 11)
#define ACR_DCRST (1u << 12)
#define ACR_DBG_SWEN (1u << 18)
#define SR_ERRORS 0x0000C3FAu
#define SR_BSY (1u << 16)
#define CR_PG 1u
#define CR_PER 2u
#define CR_STRT (1u << 16)
#define CR_OPTSTRT (1u << 17)
#define CR_OBL_LAUNCH (1u << 27)
#define CR_OPTLOCK (1u << 30)
#define CR_LOCK (1u << 31)
#define OPT_nSWBOOT0 (1u << 26)
#define OPT_nBOOT0 (1u << 27)
#define OPT_NRST_MODE (3u << 28)
#define OPT_NRST_INPUT (1u << 28)
#define RDP_OPEN 0xAAu
#define RDP_FOREVER 0xCCu
#define PAGE 2048u
#define PAGE_TRIES 4u

/* RRST: 330R up, 2.2k down, 3 x 100 nF. Down: 1.4 ms to 0.8 V. Up: 0.15 ms to 2.3 V. */
#define RESET_LOW_US 5000u
#define RESET_HIGH_US 2000u

static uint8_t *bar;
static uint32_t *why;

static void wait_us(uint32_t us) {
  while (us) {
    const uint32_t n = us > 500 ? 500 : us;
    pins_delay_ns(n * 1000u);
    instant_loader_idle_hook();
    us -= n;
  }
}
static instant_loader_error_t link_error(swd_result_t r) {
  return r == SWD_NO_ANSWER ? INSTANT_LOADER_ERR_NO_ANSWER : INSTANT_LOADER_ERR_LINK;
}
#define TRY(x) do { swd_result_t r_ = (x); if (r_) return link_error(r_); } while (0)

/* Wait for the flash; 20 ms steps of patience: a page takes 22 ms to rub out, 40 ms at worst */
static instant_loader_error_t flash_wait(uint32_t limit_us) {
  uint32_t sr = 0;
  for (uint32_t t = 0; t <= limit_us; t += 100) {
    TRY(swd_peek(F_SR, &sr));
    if (!(sr & SR_BSY)) {
      if (sr & SR_ERRORS) {
        *why = sr;
        return INSTANT_LOADER_ERR_FLASH;
      }
      return INSTANT_LOADER_OK;
    }
    if (limit_us > 1000) wait_us(100);
  }
  *why = sr;
  return INSTANT_LOADER_ERR_TIMEOUT;
}
static instant_loader_error_t flash_clear(void) {
  uint32_t sr;
  TRY(swd_read(F_SR, &sr));
  for (int i = 0; (sr & SR_BSY) && i < 1000; i++) {
    wait_us(100);
    TRY(swd_peek(F_SR, &sr));
  }
  if (sr & SR_BSY) { *why = sr; return INSTANT_LOADER_ERR_TIMEOUT; }
  if (sr & (SR_ERRORS | 1u)) TRY(swd_write(F_SR, SR_ERRORS | 1u));
  return INSTANT_LOADER_OK;
}
static instant_loader_error_t g4_flash_unlock(void) {
  uint32_t cr;
  TRY(swd_read(F_CR, &cr));
  if (cr & CR_LOCK) {
    TRY(swd_write(F_KEYR, 0x45670123u));
    TRY(swd_write(F_KEYR, 0xCDEF89ABu));
    TRY(swd_read(F_CR, &cr));
    if (cr & CR_LOCK) return INSTANT_LOADER_ERR_UNLOCK;
  }
  return INSTANT_LOADER_OK;
}

/* Reset with the debug part watching, so the core stops before its first instruction.
 * by_wire: the watch is set while RRST is low, so nothing in the chip can get in the way.
 * Otherwise (second try): stop the running chip and let the debug part reset it. Unless it takes itself for protected:
 * with settings left half written its debug part may be off from every reset until the program switches it on
 * (DBG_SWEN, the first thing ours does), so that one is stopped where it is and not reset. */
static bool by_wire;
static instant_loader_error_t halt_at_reset(void) {
  uint32_t id, s = 0;
  swd_result_t r;
  pins_reset_release(false);
  wait_us(RESET_LOW_US);
  if (!by_wire) {
    pins_reset_release(true);
    wait_us(RESET_HIGH_US);
  }
  if ((r = swd_connect(&id))) return link_error(r);
  r = swd_power_up();
  if (r == SWD_WAIT) return INSTANT_LOADER_ERR_POWERUP;
  TRY(r);
  TRY(swd_write(DHCSR, DBGKEY | (by_wire ? 1u : 3u)));
  if (!by_wire) {
    uint32_t o;
    TRY(swd_write(DBGMCU_APB1FZR1, 1u << 12)); /* its watchdog bites after 10 ms */
    TRY(swd_read(F_OPTR, &o));
    TRY(swd_read(DHCSR, &s));
    if ((o & 0xFFu) != RDP_OPEN && (s & (1u << 17))) return INSTANT_LOADER_OK;
  }
  TRY(swd_write(DEMCR, 1u)); /* VC_CORERESET */
  if (!by_wire) {
    /* A chip that resets itself also pulls RRST low, and holds it until it has seen it low (factory setting).
     * Never push against that: let go of the wire first. */
    pins_reset_release(false);
    (void)swd_write(AIRCR, 0x05FA0004u); /* the answer may get lost in the reset */
    wait_us(RESET_LOW_US);
  }
  pins_reset_release(true);
  wait_us(RESET_HIGH_US);
  if (!by_wire) TRY(swd_recover());
  for (int i = 0; i < 20; i++) {
    TRY(swd_read(DHCSR, &s));
    if (s & (1u << 17)) break;
    TRY(swd_write(DHCSR, DBGKEY | 3u)); /* the reset wire did not bite: stop it by force */
    wait_us(100);
  }
  if (!(s & (1u << 17))) { *why = s; return INSTANT_LOADER_ERR_NOT_HALTED; }
  TRY(swd_write(DBGMCU_APB1FZR1, 1u << 12)); /* watchdog stands still while the core is stopped */
  return INSTANT_LOADER_OK;
}

void g4_let_go(void) {
  if (swd_recover()) return;
  (void)swd_write(DEMCR, 0);
  (void)swd_write(DHCSR, DBGKEY);
  swd_power_down();
}

/*
 * The chip's boot settings (option bytes), changed only when one of these is wrong:
 *   - it must start its own flash;
 *   - NRST_MODE = input only: RRST is one wire for three readers, and from the factory each chip that restarts itself
 *     pulls it low for all of them, against the talker;
 *   - open for reading. Protection is never switched on. A power cut in the 25 ms in which the settings are written can
 *     leave them unreadable, and the chip then takes itself for protected ("level 1"). Taking that back makes the chip
 *     rub out its whole flash first, which is all the same here: the program is written next. Level 2 is for ever.
 * Unreadable settings may also mean "starts from its flash only" (BOOT_LOCK), and level 1 with that one shuts the debug
 * part until a program opens it. An empty chip could then never be reached again. So the settings are written last,
 * when the program is in (last = true). Before that only a protected chip is opened: it cannot be written otherwise.
 */
static instant_loader_error_t boot_setting(bool *wrote, bool last) {
  instant_loader_error_t e;
  uint32_t o, back, cr, sec = 0;
  TRY(swd_read(F_OPTR, &o));
  TRY(swd_read(F_OPTR, &back));
  if (o != back) return INSTANT_LOADER_ERR_LINK;
  if ((o & 0xFFu) == RDP_FOREVER) { *why = o; return INSTANT_LOADER_ERR_LOCKED; }
  uint32_t want = (o & ~(0xFFu | OPT_NRST_MODE)) | RDP_OPEN | OPT_NRST_INPUT;
  if (!(o & (OPT_nSWBOOT0 | OPT_nBOOT0))) want |= OPT_nSWBOOT0 | OPT_nBOOT0; /* either one set: the pin (12k to ground) or the option bit says flash */
  const bool open = (o & 0xFFu) == RDP_OPEN;
  if (o == want || (open && !last)) return INSTANT_LOADER_OK;
  if (!open) TRY(swd_read(F_SEC1R, &sec));
  if ((e = flash_clear()) || (e = g4_flash_unlock())) return e;
  TRY(swd_read(F_CR, &cr));
  if (cr & CR_OPTLOCK) {
    TRY(swd_write(F_OPTKEYR, 0x08192A3Bu));
    TRY(swd_write(F_OPTKEYR, 0x4C5D6E7Fu));
    TRY(swd_read(F_CR, &cr));
    if (cr & CR_OPTLOCK) return INSTANT_LOADER_ERR_UNLOCK;
  }
  TRY(swd_write(F_OPTR, want));
  TRY(swd_read(F_OPTR, &back));
  if (back != want) { *why = back; return INSTANT_LOADER_ERR_OPTION; }
  if (sec & SEC_BOOT_LOCK) { /* (may only be taken back together with the protection) */
    TRY(swd_write(F_SEC1R, sec & ~SEC_BOOT_LOCK));
    TRY(swd_read(F_SEC1R, &back));
    if (back & SEC_BOOT_LOCK) { *why = back; return INSTANT_LOADER_ERR_OPTION; }
  }
  *wrote = true;
  TRY(swd_write(F_CR, CR_OPTSTRT));
  if ((e = flash_wait(300000))) return e;
  pins_reset_release(false);                /* it is about to pull RRST low itself: do not push against it */
  (void)swd_write(F_CR, CR_OBL_LAUNCH);     /* restarts the chip with the new setting: the answer may get lost */
  if ((e = halt_at_reset())) return e;
  TRY(swd_read(F_OPTR, &o));
  if (o != want) { *why = o; return INSTANT_LOADER_ERR_OPTION; }
  return INSTANT_LOADER_OK;
}

static uint32_t image_word(const uint8_t *image, uint32_t size, uint32_t off) {
  uint32_t v = 0;
  for (uint32_t i = 0; i < 4; i++) v |= (uint32_t)(off + i < size ? image[off + i] : 0xFFu) << (8 * i);
  return v;
}

enum { PAGE_SAME, PAGE_BLANK, PAGE_DIFFERENT };
static instant_loader_error_t page_state(const uint8_t *image, uint32_t size, uint32_t page, uint8_t *state) {
  uint32_t w[64];
  bool same = true, blank = true;
  for (uint32_t o = 0; o < PAGE; o += sizeof w) {
    TRY(swd_read_block(FLASH_BASE_ADDR + page * PAGE + o, w, 64));
    for (uint32_t i = 0; i < 64; i++) {
      if (w[i] != image_word(image, size, page * PAGE + o + 4 * i)) {
        if (same) *why = FLASH_BASE_ADDR + page * PAGE + o + 4 * i;
        same = false;
      }
      if (w[i] != 0xFFFFFFFFu) blank = false;
    }
    instant_loader_idle_hook();
  }
  *state = same ? PAGE_SAME : blank ? PAGE_BLANK : PAGE_DIFFERENT;
  return INSTANT_LOADER_OK;
}
static instant_loader_error_t page_erase(uint32_t page) {
  instant_loader_error_t e;
  if ((e = flash_clear()) || (e = g4_flash_unlock())) return e;
  TRY(swd_write(F_CR, CR_PER | (page << 3)));
  TRY(swd_write(F_CR, CR_PER | (page << 3) | CR_STRT));
  e = flash_wait(100000);
  TRY(swd_write(F_CR, 0));
  return e;
}
static instant_loader_error_t page_write(const uint8_t *image, uint32_t size, uint32_t page) {
  instant_loader_error_t e;
  if ((e = flash_clear()) || (e = g4_flash_unlock())) return e;
  TRY(swd_write(F_CR, CR_PG));
  const uint32_t start = page * PAGE, stop = (page + 1) * PAGE < size ? (page + 1) * PAGE : size;
  /* page 0 ends with its first double word, the stack and start address: without it the chip cannot start */
  for (uint32_t k = page ? 0 : 8; k <= stop - start; k += 8) {
    if (page && start + k >= stop) break;
    const uint32_t o = !page && k >= stop ? 0 : start + k;
    const uint32_t lo = image_word(image, size, o), hi = image_word(image, size, o + 4);
    if ((lo & hi) == 0xFFFFFFFFu) continue;
    TRY(swd_write_pair(FLASH_BASE_ADDR + o, lo, hi));
    if ((e = flash_wait(1000))) return e; /* 1000: ten looks without a pause, 0.16 ms each at 1 MHz; writing takes 0.08 ms */
    instant_loader_idle_hook();
  }
  TRY(swd_write(F_CR, 0));
  return INSTANT_LOADER_OK;
}
/* Zeros may be written over anything: no stack, no start address, so an old program cannot start from here on */
static instant_loader_error_t start_kill(void) {
  instant_loader_error_t e;
  if ((e = flash_clear()) || (e = g4_flash_unlock())) return e;
  TRY(swd_write(F_CR, CR_PG));
  TRY(swd_write_pair(FLASH_BASE_ADDR, 0, 0));
  e = flash_wait(1000);
  TRY(swd_write(F_CR, 0));
  return e;
}
/* Rub out (if asked), write, read back; again if anything went wrong on the way */
static instant_loader_error_t page_put(const uint8_t *image, uint32_t size, uint32_t page, bool erase, bool write) {
  instant_loader_error_t e = INSTANT_LOADER_OK;
  for (uint32_t t = 0; t < PAGE_TRIES; t++) {
    if (t) {
      erase = true; /* unknown what is in there now */
      if (swd_recover()) { e = INSTANT_LOADER_ERR_LINK; continue; }
    }
    if (erase && !page && (e = start_kill())) continue;
    if (erase && (e = page_erase(page))) continue;
    if (write && (e = page_write(image, size, page))) continue;
    uint8_t s;
    if ((e = page_state(image, write ? size : 0, page, &s))) continue;
    if (s == PAGE_SAME) return INSTANT_LOADER_OK;
    e = INSTANT_LOADER_ERR_VERIFY;
  }
  return e;
}

instant_loader_error_t g4_program(const uint8_t *image, uint32_t size, bool reset_wire, bool *wrote, uint8_t *progress, uint32_t *detail) {
  instant_loader_error_t e;
  uint32_t v;
  uint8_t state[64], first;
  bar = progress;
  by_wire = reset_wire;
  why = detail;
  *why = 0;
  const uint32_t pages = (size + PAGE - 1) / PAGE;
  if (!size || size % 8 || pages > 64) return INSTANT_LOADER_ERR_IMAGE;
  /* the first two words must be a stack in RAM and a start inside the image: never write rubbish */
  const uint32_t sp = image_word(image, size, 0), pc = image_word(image, size, 4);
  if (size < 512 || ((sp & 0xFFFF0003u) != 0x20000000u && (sp & 0xFFFF0003u) != 0x10000000u) || !(pc & 1u) || pc < FLASH_BASE_ADDR || pc >= FLASH_BASE_ADDR + size)
    return INSTANT_LOADER_ERR_IMAGE;

  if ((e = halt_at_reset())) return e;
  TRY(swd_read(DBGMCU_IDCODE, &v));
  if ((v & 0xFFFu) != 0x468u) { *why = v; return INSTANT_LOADER_ERR_WRONG_CHIP; }
  if ((e = boot_setting(wrote, false))) return e; /* opens a protected one */
  TRY(swd_read(FLASHSIZE, &v));
  v &= 0xFFFFu;
  if (v != 32 && v != 64 && v != 128) { *why = v; return INSTANT_LOADER_ERR_FLASH_SIZE; }
  if (size > v * 1024u) { *why = v; return INSTANT_LOADER_ERR_FLASH_SIZE; }

  /* Read the real cells, not what the caches remember from before: caches off, emptied, left off.
   * DBG_SWEN stays 1 in every one of these: 0 would switch off the debug part we are talking through. */
  TRY(swd_write(F_ACR, ACR_DBG_SWEN));
  TRY(swd_write(F_ACR, ACR_DBG_SWEN | ACR_ICRST | ACR_DCRST));
  TRY(swd_write(F_ACR, ACR_DBG_SWEN));

  bool all_same = true;
  for (uint32_t p = 0; p < pages; p++) {
    if ((e = page_state(image, size, p, &state[p]))) return e;
    if (state[p] != PAGE_SAME) all_same = false;
    if (bar) *bar = (uint8_t)(10 * (p + 1) / pages);
  }
  first = state[0];
  if (!all_same) {
    *wrote = true;
    /* A blank first page with something behind it is a writing that was cut short: trust none of it */
    if (first == PAGE_BLANK)
      for (uint32_t p = 1; p < pages; p++)
        if (state[p] == PAGE_SAME) state[p] = PAGE_DIFFERENT;
    if (first != PAGE_BLANK && (e = page_put(image, size, 0, true, false))) return e;
    for (uint32_t p = 1; p < pages; p++) {
      if (state[p] != PAGE_SAME && (e = page_put(image, size, p, state[p] == PAGE_DIFFERENT, true))) return e;
      if (bar) *bar = (uint8_t)(10 + 80 * p / pages);
    }
    if ((e = page_put(image, size, 0, false, true))) return e;
    /* everything once more, now that all of it is in */
    for (uint32_t p = 0; p < pages; p++) {
      if ((e = page_state(image, size, p, &state[p]))) return e;
      if (state[p] != PAGE_SAME) return INSTANT_LOADER_ERR_VERIFY;
    }
    TRY(swd_write(F_CR, CR_LOCK));
  }
  if ((e = boot_setting(wrote, true))) return e; /* last: whatever a power cut does to the settings, there is a program to start */
  if (bar) *bar = 100;
  *why = 0;
  return INSTANT_LOADER_OK;
}
