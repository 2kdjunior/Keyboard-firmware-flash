/*
 * Soul overlay for Sonix SN34F280: the one hook into the stock main loop.
 * Copyright (C) 2026 Soul (Abel). GPL-3.0-or-later.
 *
 * The stock main loop of AULA MINI 60 HE PRO v1.53 is
 *     0x13FEC: bl 0x6090 ; bl 0x1020 ; b 0x13FEC
 * (cvanelteren/OpenAula docs/QMK_SHIM.md). The builder changes that one
 * `bl 0x6090` into `bl sx_tick_entry`. This entry runs the Soul tick, puts
 * r0-r3 back exactly as they were, then makes the original call, so the
 * stock code sees the same registers and gets its own return value back.
 * The stack stays 8-byte aligned at both calls.
 *
 * Built for ARMv6-M (Cortex-M0 instructions only). Those also run on the
 * Cortex-M3 class core OpenAula later found in this chip, so the overlay does
 * not depend on which of the two notes is right, and it has no IT blocks.
 */
.syntax unified
.thumb

#ifndef SX_STOCK_CALL
#define SX_STOCK_CALL 0x00006090   /* v1.53; the builder passes each recipe's own */
#endif
.equ STOCK_MAIN_LOOP_CALL, SX_STOCK_CALL

.section .text.sx_tick_entry, "ax", %progbits
.global sx_tick_entry
.thumb_func
sx_tick_entry:
    push {r0, r1, r2, r3, r4, r5, r6, lr}   /* 32 bytes */
    bl sx_tick_c
    ldr r4, =STOCK_MAIN_LOOP_CALL + 1       /* r4 is put back by the last pop */
    pop {r0, r1, r2, r3}                    /* 16 bytes left: r4-r6, lr */
    blx r4
    pop {r4, r5, r6, pc}
.ltorg
