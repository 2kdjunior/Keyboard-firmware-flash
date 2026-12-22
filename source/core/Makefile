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

# Experimental Motion Confidence: separate binary, never changes normal build.
MOTION_TMP ?= /tmp/soul_test_motion
test-motion: soul_core.c soul_core.h test_soul.c
	$(CC) $(CFLAGS) -DSOUL_MOTION_CONFIDENCE=1 -o $(MOTION_TMP) soul_core.c test_soul.c -lm
	$(MOTION_TMP)
.PHONY: test-motion
