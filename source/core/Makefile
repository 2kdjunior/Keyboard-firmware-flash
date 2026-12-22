CFLAGS=-std=c11 -O2 -Wall -Wextra -Werror -Wconversion -fsanitize=address,undefined -g

test: test_soul
	./test_soul

test_soul: soul_core.c soul_core.h test_soul.c
	$(CC) $(CFLAGS) -o $@ soul_core.c test_soul.c -lm

clean:
	rm -f test_soul
.PHONY: test clean

# SOUL_SPEED_WINDOW 4 (the Keychron HE builds) gives the same speeds as 8 at
# frames of 0.5 ms or more
WINDOW_TMP ?= /tmp/soul_test_window
test-window: soul_core.c soul_core.h test_speed_window.c
	$(CC) $(CFLAGS) -DSOUL_SPEED_WINDOW=8 -o $(WINDOW_TMP)8 soul_core.c test_speed_window.c
	$(CC) $(CFLAGS) -DSOUL_SPEED_WINDOW=4 -o $(WINDOW_TMP)4 soul_core.c test_speed_window.c
	$(WINDOW_TMP)8 > $(WINDOW_TMP)8.out
	$(WINDOW_TMP)4 > $(WINDOW_TMP)4.out
	cmp $(WINDOW_TMP)8.out $(WINDOW_TMP)4.out
	@echo "speed window 4 = 8 over $$(wc -l < $(WINDOW_TMP)8.out) speeds"
.PHONY: test-window

# Echo Guard benchmark (2.11): the same stroke model with and without it.
# Results in docs/CHANGES-2.11.md. ECHO_TMP is where the program goes.
ECHO_TMP ?= /tmp/soul_echo_bench
bench: soul_core.c soul_core.h bench/echo_bench.c bench/test_echo_score.c
	$(CC) -std=gnu11 -O2 -o $(ECHO_TMP)_test bench/test_echo_score.c soul_core.c -lm
	$(ECHO_TMP)_test
	$(CC) -std=gnu11 -O2 -o $(ECHO_TMP) bench/echo_bench.c soul_core.c -lm
	ECHO=0 SEEDS=4 ACTIONS=3000 $(ECHO_TMP)
	ECHO=1 SEEDS=4 ACTIONS=3000 $(ECHO_TMP)
.PHONY: bench
