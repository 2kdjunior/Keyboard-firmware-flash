CFLAGS=-std=c11 -O2 -Wall -Wextra -Werror -Wconversion -fsanitize=address,undefined -g

test: test_soul
	./test_soul

test_soul: soul_core.c soul_core.h test_soul.c
	$(CC) $(CFLAGS) -o $@ soul_core.c test_soul.c

clean:
	rm -f test_soul
.PHONY: test clean
