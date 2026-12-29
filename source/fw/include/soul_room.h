/*
 * Cold code on a build at its flash limit.
 *
 * ROOM_COLD goes in front of a function that runs once at power-up, on a
 * command from the program, on a settings save or load, or in a rare menu:
 * small, not fast, on the builds that need the room (keyboard.json
 * _soul.defines SOUL_ROOM, which build.py gives every file). Never on anything
 * a scan, a key press or a USB frame runs. The options are the ones build.py
 * gives a whole file (_soul.size_opt); in such a file it is nothing, the file
 * has them already. Every other build, and the tests on a PC, get nothing.
 *
 * A function that has it is no longer made part of a caller that has not
 * (gcc keeps the two apart): mark what a scan calls on every pass and the
 * scan gets a call it did not have.
 *
 * Nothing else in here: the files tested on a PC without common.h include
 * it too.
 *
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version. See <https://www.gnu.org/licenses/>.
 */
#pragma once

#if defined(SOUL_ROOM) && (defined(__arm__) || defined(__riscv)) &&            \
    !defined(__clang__) && !defined(__OPTIMIZE_SIZE__)
#define ROOM_COLD                                                              \
  __attribute__((                                                              \
      optimize("Os", "no-move-loop-invariants", "no-schedule-insns2")))
#else
#define ROOM_COLD
#endif
