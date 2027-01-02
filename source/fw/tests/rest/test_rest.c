/* Host test: rest-trust on made-up rest records. Not a keyboard result. */
#include "soul_rest.h"

#include <stdio.h>
#include <stdlib.h>

static void expect(const char *name, bool got, bool want) {
  if (got != want) {
    fprintf(stderr, "%s: got %d want %d\n", name, got, want);
    exit(1);
  }
}

int main(void) {
  expect("rest at 0", soul_rest_key_ok(800, 0, 0), true);
  expect("travel not 0", soul_rest_key_ok(800, 12, 0), false);
  expect("held at plug-in", soul_rest_key_ok(800, 0, 2), false);
  expect("rest moved", soul_rest_key_ok(800, 0, 1), false);
  expect("held and moved", soul_rest_key_ok(800, 4, 3), false);
  expect("rest too low", soul_rest_key_ok(10, 0, 0), false);
  expect("rest too high", soul_rest_key_ok(4090, 0, 0), false);
  puts("test_rest: ok");
  return 0;
}
