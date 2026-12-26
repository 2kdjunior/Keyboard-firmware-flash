# Soul Instant 68 reader. "make" builds reader.bin and reader_image.h, "make test" checks them (python3 with unicorn).
P = arm-none-eabi-
CFLAGS = -mcpu=cortex-m4 -mthumb -mfloat-abi=soft -std=gnu11 -O2 -g -ffreestanding -fno-tree-loop-distribute-patterns \
  -ffunction-sections -fdata-sections -Wall -Wextra -Werror -DSTM32G431xx -isystem vendor/st -isystem vendor/cmsis
SRC = main.c startup.c
DEP = $(SRC) reader_pick.h reader_scan.h reader.ld make_header.py Makefile ../common/instant_frame.h ../common/instant_reader_build.h

all: reader_image.h
build/reader.elf: $(DEP)
	@mkdir -p build
	$(P)gcc $(CFLAGS) $(SRC) -T reader.ld -nostdlib -lgcc -Wl,--gc-sections -Wl,-Map=build/reader.map -o $@
	$(P)size $@
reader_image.h: build/reader.elf
	$(P)objcopy -O binary $< build/raw.bin
	python3 make_header.py build/raw.bin reader.bin reader_image.h
test: all
	gcc -O2 -Wall -Wextra -o build/test_pick tests/test_pick.c && build/test_pick
	python3 tests/test_chip.py
.PHONY: all test
