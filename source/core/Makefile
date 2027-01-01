# Sanitizers when the compiler can link them (some hosts lack libasan / libubsan)
SANITIZE := $(shell printf 'int main(void){return 0;}\n' | $(CC) -fsanitize=address,undefined -x c - -o /tmp/soul_san_probe >/dev/null 2>&1 && echo 1; rm -f /tmp/soul_san_probe)
CFLAGS_BASE=-std=c11 -O2 -Wall -Wextra -Werror -Wconversion -g
ifeq ($(SANITIZE),1)
CFLAGS=$(CFLAGS_BASE) -fsanitize=address,undefined
else
CFLAGS=$(CFLAGS_BASE)
endif

RTP_TMP ?= /tmp/soul_rtp
WINDOW_TMP ?= /tmp/soul_test_window
ACC_TMP ?= /tmp/soul_accuracy
TRAVEL_TMP ?= /tmp/soul_travel

# Same five tests as tools/test_all.py's core group (test_rtp is also found
# there by the test_*.c glob; here it uses the same warnings as test_soul)
test: test-soul test-rtp test-window test-filter2 test-travel
.PHONY: test

test-soul: test_soul
	./test_soul
.PHONY: test-soul

test_soul: soul_core.c soul_core.h test_soul.c
	$(CC) $(CFLAGS) -o $@ soul_core.c test_soul.c -lm

test-rtp: soul_core.c soul_core.h soul_rtp.c soul_rtp.h test_rtp.c
	$(CC) $(CFLAGS) -o $(RTP_TMP) soul_core.c soul_rtp.c test_rtp.c -lm
	$(RTP_TMP)
.PHONY: test-rtp

clean:
	rm -f test_soul
.PHONY: clean

# SOUL_SPEED_WINDOW 4 (the Keychron HE builds) gives the same speeds as 8 at
# frames of 0.5 ms or more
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
# ACC_TMP is also the prefix of bench-accuracy's program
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
test-travel: test_travel.c ../fw/include/distance.h bench/distance_lut.h
	$(CC) -std=gnu17 -O2 -Wall -Wextra $(TRAVEL_D) -I../fw/include -o $(TRAVEL_TMP) test_travel.c -lm
	$(TRAVEL_TMP)
.PHONY: test-travel

# Lowest point mode's learner on made-up players (3.4): a clean player,
# brushes, a resting finger, a key that bounces at the bottom, a change of
# habit, rare events; on a home key and a reach key, Rapid Trigger off and
# on, at two scan rates. bench_lp.c says what is played and measured, and
# its env (MODELS, KEY, RT, DT, NOISE, SEEDS, SESSION, DETAIL, TRACE ...).
# The tests' warnings, without the sanitizers (they make it 5 times slower).
#   make bench-lp                       this core
#   make bench-lp-old OLD=/tmp/oldcore  the same players on another copy of
#                                       the core (the learner before 3.4, or
#                                       a copy with other constants)
#   make bench-lp-cmp OLD=/tmp/oldcore  both, side by side
# About 12 s for each core. LP_TMP is where the programs and OLD's results go.
LP_TMP ?= /tmp/soul_lp_bench
LP_CFLAGS = -std=c11 -O2 -Wall -Wextra -Werror -Wconversion
$(LP_TMP): soul_core.c soul_core.h bench_lp.c
	$(CC) $(LP_CFLAGS) -o $@ bench_lp.c soul_core.c -lm
bench-lp: $(LP_TMP)
	$(LP_TMP)
lp-old-given:
	@test -f "$(OLD)/soul_core.c" || { echo "bench-lp-old: OLD=<the directory with the other soul_core.c and soul_core.h>"; exit 1; }
# (a copy of the source, so "soul_core.h" is OLD's and not the one beside it)
$(LP_TMP)_old: bench_lp.c $(OLD)/soul_core.c $(OLD)/soul_core.h
	mkdir -p $(LP_TMP).d
	cp bench_lp.c $(LP_TMP).d/bench_lp.c
	$(CC) $(LP_CFLAGS) -I$(OLD) -o $@ $(LP_TMP).d/bench_lp.c $(OLD)/soul_core.c -lm
bench-lp-old: lp-old-given $(LP_TMP)_old
	SAVE=$(LP_TMP)_old.txt $(LP_TMP)_old
bench-lp-cmp: lp-old-given $(LP_TMP) $(LP_TMP)_old
	SAVE=$(LP_TMP)_old.txt $(LP_TMP)_old > /dev/null
	CMP=$(LP_TMP)_old.txt $(LP_TMP)
.PHONY: bench-lp bench-lp-old bench-lp-cmp lp-old-given
