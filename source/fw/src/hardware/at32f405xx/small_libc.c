/*
 * The C library's strlen and memchr, and its start-up walk over constructors,
 * small. (The library's are written for speed: 216 + 160 + 80 bytes, and
 * nothing here calls them on a scan. memcpy, memmove and memset stay its own.)
 *
 * This program is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free Software
 * Foundation, either version 3 of the License, or (at your option) any later
 * version. See <https://www.gnu.org/licenses/>.
 */
#include <stddef.h>
#include <string.h>

// Or the compiler sees what the loop does and calls the function itself
#define SMALL_LIBC                                                             \
  __attribute__((used, optimize("Os", "no-tree-loop-distribute-patterns")))

SMALL_LIBC size_t strlen(const char *s) {
  const char *p = s;
  while (*p)
    p++;
  return (size_t)(p - s);
}

SMALL_LIBC void *memchr(const void *s, int c, size_t n) {
  const unsigned char *p = s;
  while (n--) {
    if (*p++ == (unsigned char)c)
      return (void *)(size_t)(p - 1);
  }
  return NULL;
}

// The start-up code calls it. Soul is C and has no constructors, and build.py
// checks that none is linked in (it leaves out GCC's own start files too, whose
// one constructor does nothing here)
SMALL_LIBC void __libc_init_array(void);
SMALL_LIBC void __libc_init_array(void) {}
