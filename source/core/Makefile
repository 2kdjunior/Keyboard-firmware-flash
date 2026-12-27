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
bench: soul_core.c soul_core.h bench/echo_bench.c
	$(CC) -std=gnu11 -O2 -o $(ECHO_TMP) bench/echo_bench.c soul_core.c -lm
	ECHO=0 SEEDS=4 ACTIONS=3000 $(ECHO_TMP)
	ECHO=1 SEEDS=4 ACTIONS=3000 $(ECHO_TMP)
.PHONY: bench

# "Fingers or settings?" (round 5 P1): how much of each counter-strafe the
# settings add, per profile and player model, and what the advice saves.
# The distance table is bench/distance_lut.h. Results in the
# research notes (flagship-round5 P1-settings-cost.md). STRAFE_TMP is where the program goes.
STRAFE_TMP ?= /tmp/soul_strafe_bench
bench-strafe: soul_core.c soul_core.h bench/strafe_cost_bench.c bench/distance_lut.h
	mkdir -p $(STRAFE_TMP).d
	cp bench/distance_lut.h $(STRAFE_TMP).d/strafe_lut.h
	$(CC) -std=gnu11 -O2 -Wall -Wextra -I$(STRAFE_TMP).d -o $(STRAFE_TMP) bench/strafe_cost_bench.c soul_core.c -lm
	$(STRAFE_TMP)
.PHONY: bench-strafe

# "Where the key actually is" (round 7 W4): the key filter against a finger
# model, old and new (fw/include/matrix_filter2.h). A few minutes; TRIALS=200
# HOURS=0.05 for a quick look. ACC_TMP is where the program goes.
ACC_TMP ?= /tmp/soul_accuracy
$(ACC_TMP).d/accuracy_lut.h: bench/distance_lut.h
	mkdir -p $(ACC_TMP).d
	cp bench/distance_lut.h $@
bench-accuracy: bench/accuracy_bench.c ../fw/include/matrix_filter2.h $(ACC_TMP).d/accuracy_lut.h
	$(CC) -std=gnu11 -O2 -Wall -Wextra -I$(ACC_TMP).d -o $(ACC_TMP) bench/accuracy_bench.c -lm
	$(ACC_TMP)
.PHONY: bench-accuracy

# The new key filter's own checks, against the filter it replaces
test-filter2: test_matrix_filter2.c ../fw/include/matrix_filter2.h
	$(CC) $(CFLAGS) -o $(ACC_TMP)_test test_matrix_filter2.c -lm
	$(ACC_TMP)_test
.PHONY: test-filter2

# "Look ahead" (round 8 R3): deciding on where a key will be when the PC is
# told, and the key filter for a key read every 50 us. MODE=filter for the
# filter alone. A few minutes; TRIALS=200 TAU=125 for a quick look.
AHEAD_TMP ?= /tmp/soul_ahead
bench-ahead: bench/ahead_bench.c bench/accuracy_bench.c soul_core.c soul_core.h ../fw/include/matrix_filter2.h $(ACC_TMP).d/accuracy_lut.h
	$(CC) -std=gnu11 -O2 -Wall -Wextra -Wno-misleading-indentation -DSOUL_SPEED_MIN_DT_US=200u -I$(ACC_TMP).d -o $(AHEAD_TMP) bench/ahead_bench.c soul_core.c -lm
	$(AHEAD_TMP)
.PHONY: bench-ahead

# The travel curve (fw/include/distance.h): as before with no switch picked
TRAVEL_D = -DNUM_PROFILES=4 -DNUM_LAYERS=4 -DNUM_KEYS=68 -DNUM_ADVANCED_KEYS=32 \
  -DNUM_MACRO_NODES=8 -DNUM_DYNAMIC_KEYSTROKE_MAX_BINDINGS=4
TRAVEL_TMP ?= /tmp/soul_travel
test-travel: test_travel.c ../fw/include/distance.h bench/distance_lut.h
	$(CC) -std=gnu17 -O2 -Wall -Wextra $(TRAVEL_D) -I../fw/include -o $(TRAVEL_TMP) test_travel.c -lm
	$(TRAVEL_TMP)
.PHONY: test-travel
