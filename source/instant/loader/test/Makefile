# make          the PC tests
# make long     the same with 10 times as many noise runs and cuts
# make arm AT32=<Artery AT32F402_405 firmware library>   the real ARM code in Unicorn against the same model
CC = gcc
CFLAGS = -O2 -Wall -Wextra -DINSTANT_PINS_TEST -I. -I..
SRC = ../swd.c ../stm32g4_flash.c ../instant_loader.c image.c model.c
HDR = $(wildcard *.h ../*.h)
test: test_loader
	./test_loader
long: test_loader
	./test_loader 10
test_loader: test_loader.c $(SRC) $(HDR)
	$(CC) $(CFLAGS) -o $@ test_loader.c $(SRC) -lm
model.so: model.c model.h
	$(CC) -O2 -shared -fPIC -o $@ model.c -lm
clean:
	rm -f test_loader model.so arm_test.elf
arm: model.so arm_main.c arm.ld embed_reader.py
	@test -n "$(AT32)" || (echo "give AT32=<path of the AT32F402_405 firmware library>"; exit 1)
	mkdir -p /tmp/arm_inc && printf '%s\n' '#pragma once' '#define HEXT_VALUE 12000000u' '#define GPIO_MODULE_ENABLED' '#define CRM_MODULE_ENABLED' '#include "at32f402_405_crm.h"' '#include "at32f402_405_gpio.h"' > /tmp/arm_inc/at32f402_405_conf.h
	python3 -c "import random,struct;random.seed(5);b=bytearray(random.randbytes(4600));b[:8]=struct.pack('<II',0x20005800,0x080001d9);open('/tmp/arm_reader.bin','wb').write(b)"
	python3 embed_reader.py $(or $(READER),/tmp/arm_reader.bin) /tmp/arm_reader_image.c
	arm-none-eabi-gcc -mcpu=cortex-m4 -mthumb -mfpu=fpv4-sp-d16 -mfloat-abi=hard -Os -Wall -Wextra -ffunction-sections -fdata-sections -DAT32F405RCT7 \
	  -I/tmp/arm_inc -isystem $(AT32)/libraries/drivers/inc -isystem $(AT32)/libraries/cmsis/cm4/core_support -isystem $(AT32)/libraries/cmsis/cm4/device_support -I.. \
	  -nostartfiles -T arm.ld -Wl,-e,arm_entry -Wl,--gc-sections -o arm_test.elf arm_main.c ../swd.c ../stm32g4_flash.c ../instant_loader.c /tmp/arm_reader_image.c -lgcc -lc
	arm-none-eabi-size arm_test.elf
	python3 arm_test.py arm_test.elf ./model.so
