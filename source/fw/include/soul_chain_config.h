/*
 * Settings of the universal builds (src/soul_at32.c) on the chips other than
 * the AT32F405 whose scan runs by itself (SA_CHAIN, soul_chain_port.h):
 * included at the end of the keyboard's config.h. The same as the end of
 * keyboards/soul-at32/config.h, which says why.
 *
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version. See <https://www.gnu.org/licenses/>.
 */
#pragma once

#if defined(SA_CHAIN)
#define SA_SETTLE_WORK 1
#define SA_PLAY_SETTLE_US 20
#define SA_MADLIGHT_SETTLE_US SA_PLAY_SETTLE_US
#define MATRIX_CHANGE_HOOK 1
#elif defined(SA_WALK_LIVE)
#define MATRIX_CHANGE_HOOK 1
#endif

// Rapid Trigger noise guard, quiet keys, key filter 2 (src/matrix.c): the
// scan's own time decides its constants (analog_scan_us)
#define MATRIX_RT_GUARD 5
#if !defined(MATRIX_NO_QUIET_KEYS)
#define MATRIX_QUIET_KEYS 1
#endif
#define MATRIX_FILTER2 600

#if (defined(SA_CHAIN_LIVE) || defined(SA_WALK_LIVE)) && !defined(SA_NO_LIVE)
// "Always reading" (3.1.2, src/matrix.c "Live read"): a key that moves or is
// held is read again between the addresses of the scan, one or two a scan, and
// checked against the scan's own readings all the time
#define MATRIX_LIVE 1
#define SA_LIVE_EVEN 1
#define SA_LIVE_PROVED 1
// A key that hardly moves needs this many counts and its noise floor for a
// Rapid Trigger let-go or press (keyboards/soul-at32-ry/config.h says why)
#define MATRIX_RT_GUARD_SLOW 6
#endif

// These builds have only ever had this version of the settings. (A migration
// takes two copies of them on the stack, more than a 64 KB chip has left)
#define EECONFIG_NO_MIGRATION 1
