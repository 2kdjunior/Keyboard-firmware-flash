# This program is free software: you can redistribute it and/or modify it under
# the terms of the GNU General Public License as published by the Free Software
# Foundation, either version 3 of the License, or (at your option) any later
# version.
#
# This program is distributed in the hope that it will be useful, but WITHOUT
# ANY WARRANTY; without even the implied warranty of MERCHANTABILITY or FITNESS
# FOR A PARTICULAR PURPOSE. See the GNU General Public License for more
# details.
#
# You should have received a copy of the GNU General Public License along with
# this program. If not, see <https://www.gnu.org/licenses/>.


from dataclasses import dataclass, field
from typing import Callable


@dataclass
class PlatformIO:
    # PlatformIO board identifier
    board: str
    # Linker script used for the board
    ldscript: str
    # PlatformIO framework identifier
    framework: str
    # PlatformIO platform identifier
    platform: str


# TinyUSB's DWC2 device driver (Synopsys OTG cores: STM32F4, AT32F405, GD32F4)
DWC2_SOURCES = [
    "portable/synopsys/dwc2/dcd_dwc2.c",
    "portable/synopsys/dwc2/dwc2_common.c",
]


@dataclass
class TinyUSB:
    # TinyUSB MCU identifier
    mcu: str
    # Device driver sources, relative to TinyUSB's src/ (build.py)
    portable: list[str] = field(default_factory=lambda: list(DWC2_SOURCES))
    # Port header that replaces TinyUSB's own for this chip (build.py copies
    # the DWC2 sources and points them at it), or None for TinyUSB's own
    dwc2_port_header: str | None = None
    # Fixes build.py applies to that copy of the DWC2 driver: a Python file in
    # fw/hardware/<driver>/ with a FIXES list, or None
    dwc2_fixes: str | None = None


@dataclass
class Toolchain:
    # GCC prefix (build.py)
    prefix: str = "arm-none-eabi-"
    # Core flags, used to compile, assemble and link
    mcu_flags: list[str] = field(
        default_factory=lambda: ["-mcpu=cortex-m4", "-mthumb", "-mfpu=fpv4-sp-d16", "-mfloat-abi=hard"]
    )


@dataclass
class Bootloader:
    # Flash address of the bootloader
    address: int
    # Magic value to enter bootloader on firmware startup
    magic: int
    # Flash offset of the firmware when a vendor bootloader owns the start of
    # flash. The vector table is relocated there.
    app_offset: int = 0


@dataclass
class NonUniformSectors:
    # Size of each flash sector
    sizes: list[int]


@dataclass
class UniformSectors:
    # Common sector size
    size: int
    # Number of flash sectors
    num_sectors: int


@dataclass
class Flash:
    sector_sizes: NonUniformSectors | UniformSectors
    # Value of an empty word in the flash
    empty_value: int

    # Get the number of flash sectors
    def get_num_sectors(self):
        match self.sector_sizes:
            case NonUniformSectors(sizes):
                return len(sizes)
            case UniformSectors(_, num_sectors):
                return num_sectors

    # Get the total size of the flash
    def get_flash_size(self):
        match self.sector_sizes:
            case NonUniformSectors(sizes):
                return sum(sizes)
            case UniformSectors(size, num_sectors):
                return size * num_sectors

    # Get the size of a flash sector
    def get_sector_size(self, sector: int):
        match self.sector_sizes:
            case NonUniformSectors(sizes):
                assert sector < len(sizes)
                return sizes[sector]
            case UniformSectors(size, num_sectors):
                assert sector < num_sectors
                return size

    # Round up the required size to the minimum number of flash sectors (from the end)
    def round_up_to_flash_sectors(self, required_size: int):
        assert required_size <= self.get_flash_size()
        total = 0
        for i in range(self.get_num_sectors() - 1, -1, -1):
            total += self.get_sector_size(i)
            if total >= required_size:
                return total
        return total


@dataclass
class ADC:
    # Maxmimum ADC resolution supported by the MCU
    max_resolution: int
    # ADC input pin names, in the same order as the ADC channels
    input_pins: list[str]
    # Convert a list of ADC input pin names to a tuple of (GPIO port names, GPIO pin numbers)
    to_gpio_array: Callable[[list[str]], tuple[list[str], list[str]]]

    # Convert a list of ADC input channels or GPIO pin names to a list of ADC input channels
    def to_adc_inputs(self, channels_or_pins: list[str | int]):
        channels: list[int] = []
        for x in channels_or_pins:
            match x:
                case str():
                    channels.append(self.input_pins.index(x))
                case int():
                    assert x < len(self.input_pins)
                    channels.append(x)
        return channels


@dataclass
class Metadata:
    bootloader: Bootloader
    flash: Flash
    adc: ADC


@dataclass
class Driver:
    platformio: PlatformIO
    tinyusb: TinyUSB
    metadata: Metadata
    toolchain: Toolchain = field(default_factory=Toolchain)


STM32F446XX = Driver(
    platformio=PlatformIO(
        board="genericSTM32F446RE",
        ldscript="stm32f446retx.ld",
        framework="stm32cube",
        platform="ststm32",
    ),
    tinyusb=TinyUSB(mcu="stm32f4"),
    metadata=Metadata(
        bootloader=Bootloader(
            address=0x1FFF0000,
            magic=0xDEADBEEF,
        ),
        flash=Flash(
            sector_sizes=NonUniformSectors(
                sizes=[
                    16 * 1024,
                    16 * 1024,
                    16 * 1024,
                    16 * 1024,
                    64 * 1024,
                    128 * 1024,
                    128 * 1024,
                    128 * 1024,
                ]
            ),
            empty_value=0xFFFFFFFF,
        ),
        adc=ADC(
            max_resolution=12,
            input_pins=[
                "A0",
                "A1",
                "A2",
                "A3",
                "A4",
                "A5",
                "A6",
                "A7",
                "B0",
                "B1",
                "C0",
                "C1",
                "C2",
                "C3",
                "C4",
                "C5",
            ],
            to_gpio_array=lambda pins: (
                [f"GPIO{pin[0]}" for pin in pins],
                [f"GPIO_PIN_{pin[1:]}" for pin in pins],
            ),
        ),
    ),
)

AT32F405XX = Driver(
    platformio=PlatformIO(
        board="genericAT32F405RCT7",
        ldscript="at32f405xc.ld",
        framework="at32firmlib",
        platform="https://github.com/ArteryTek/platform-arterytekat32.git",
    ),
    tinyusb=TinyUSB(mcu="at32f402_405"),
    metadata=Metadata(
        bootloader=Bootloader(
            address=0x1FFFA400,
            magic=0xDEADBEEF,
        ),
        flash=Flash(
            sector_sizes=UniformSectors(
                size=2048,
                num_sectors=128,
            ),
            empty_value=0xFFFFFFFF,
        ),
        adc=ADC(
            max_resolution=12,
            input_pins=[
                "A0",
                "A1",
                "A2",
                "A3",
                "A4",
                "A5",
                "A6",
                "A7",
                "B0",
                "B1",
                "C0",
                "C1",
                "C2",
                "C3",
                "C4",
                "C5",
            ],
            to_gpio_array=lambda pins: (
                [f"GPIO{pin[0]}" for pin in pins],
                [f"GPIO_PINS_{pin[1:]}" for pin in pins],
            ),
        ),
    ),
)

# STM32F405 (1 MB) behind a vendor IAP bootloader, as on the Madlions MAD60 HE.
# The bootloader lives in sector 0 and enters IAP mode when BOOTLOADER_MAGIC
# is at the end of RAM across a reset, so the firmware starts at 0x08020000.
# Sectors 1-3 hold the stock firmware's settings and are never written.
STM32F405XX = Driver(
    platformio=PlatformIO(
        board="genericSTM32F405RG",
        ldscript="stm32f405xg.ld",
        framework="stm32cube",
        platform="ststm32",
    ),
    tinyusb=TinyUSB(mcu="stm32f4"),
    metadata=Metadata(
        bootloader=Bootloader(
            address=0x08000000,
            magic=0x96969696,
            app_offset=0x20000,
        ),
        flash=Flash(
            sector_sizes=NonUniformSectors(
                sizes=[16 * 1024] * 4 + [64 * 1024] + [128 * 1024] * 7
            ),
            empty_value=0xFFFFFFFF,
        ),
        adc=STM32F446XX.metadata.adc,
    ),
)

# STM32F401xE (512 KB flash, 96 KB RAM, 84 MHz), the chip of many
# Keychron-class boards; an STM32F411xE runs the same image. Factory ROM DFU
# bootloader at 0x1FFF0000 (BOOT0 or the RAM flag), firmware from 0x08000000.
# Same flash sectors and ADC1 inputs as the STM32F446.
STM32F401XX = Driver(
    platformio=PlatformIO(
        board="blackpill_f401ce",
        ldscript="stm32f401xe.ld",
        framework="stm32cube",
        platform="ststm32",
    ),
    tinyusb=TinyUSB(mcu="stm32f4"),
    metadata=Metadata(
        bootloader=Bootloader(
            address=0x1FFF0000,
            magic=0xDEADBEEF,
        ),
        flash=STM32F446XX.metadata.flash,
        adc=STM32F446XX.metadata.adc,
    ),
)

# STM32F401xC (256 KB flash, 64 KB RAM): every Keychron / Lemokey Hall effect
# board in Keychron's public source. Same driver code as the F401xE; only the
# flash sectors (4 x 16 + 64 + 128 KB) and the RAM size differ. Chosen with
# `hardware.chip: "stm32f401xc"` in keyboard.json.
STM32F401XC = Driver(
    platformio=PlatformIO(
        board="genericSTM32F401RC",
        ldscript="stm32f401xc.ld",
        framework="stm32cube",
        platform="ststm32",
    ),
    tinyusb=TinyUSB(mcu="stm32f4"),
    metadata=Metadata(
        bootloader=STM32F401XX.metadata.bootloader,
        flash=Flash(
            sector_sizes=NonUniformSectors(
                sizes=[16 * 1024] * 4 + [64 * 1024, 128 * 1024]
            ),
            empty_value=0xFFFFFFFF,
        ),
        adc=STM32F401XX.metadata.adc,
    ),
)

# GigaDevice GD32F425 (1 MB) behind the Wooting factory bootloader, as on the
# Wooting 80HE (openwoot, docs/hardware.md). The bootloader owns 0x08000000-
# 0x08007FFF and starts the app at 0x08008000; Wooting keeps the board's
# serial page at 0x080FE000 and the bootloader's completion marker at
# 0x080FF000, both in sector 11. So this driver's flash ENDS at sector 10:
# sector 11 does not exist for the firmware and can never be erased, and the
# wear-leveling store (rounded up from the end) lands in sector 10
# (0x080C0000-0x080DFFFF), inside the app area the bootloader rewrites anyway.
# Update mode: RTC backup register 0 = 0x504, then a reset (BOOTLOADER_MAGIC).
GD32F4XX = Driver(
    platformio=PlatformIO(
        board="genericGD32F425",
        ldscript="gd32f4xx-wooting.ld",
        framework="spl",
        platform="none",
    ),
    # A DWC2 core like the STM32F4's, but its ID and hardware-configuration
    # registers read zero, so TinyUSB's DWC2 driver runs with the port header
    # fw/hardware/gd32f4xx/dwc2_gd32f4.h (build.py), with Wooting's own GD32F4
    # fixes to it (fw/hardware/gd32f4xx/tinyusb_wooting.py)
    tinyusb=TinyUSB(mcu="stm32f4", dwc2_port_header="dwc2_gd32f4.h",
                    dwc2_fixes="tinyusb_wooting.py"),
    metadata=Metadata(
        bootloader=Bootloader(
            address=0x08000000,
            magic=0x504,
            app_offset=0x8000,
        ),
        flash=Flash(
            sector_sizes=NonUniformSectors(
                sizes=[16 * 1024] * 4 + [64 * 1024] + [128 * 1024] * 6
            ),
            empty_value=0xFFFFFFFF,
        ),
        adc=ADC(
            max_resolution=12,
            # ADC0 IN0..IN15, the same pins as the STM32F4's ADC1
            input_pins=STM32F446XX.metadata.adc.input_pins,
            to_gpio_array=lambda pins: (
                [f"GPIO{pin[0]}" for pin in pins],
                [f"GPIO_PIN_{pin[1:]}" for pin in pins],
            ),
        ),
    ),
)

# HPMicro HPM5300 family (HPM5361 / HPM5321 / HPM5331 / HPM5301: one Andes D25
# RISC-V core at up to 480 MHz, 1 MB flash in the package on the XPI0 bus,
# 128 KB ILM + 128 KB DLM, one high-speed USB with its own PHY, two 16-bit
# ADCs). MelGeek's Hall effect boards (MADE68 Pro / Air ...) run one. Driver
# name "hpm5300"; RISC-V, so its own GCC and core flags. The SDK is HPMicro's
# hpm_sdk (BSD-3), see build.py. The firmware starts at 0x80003000 behind the
# XPI NOR option block (0x80000400) and the boot header (0x80001000) that the
# chip's ROM reads; flash is written through the ROM's own XPI NOR driver.
# There is no vendor bootloader: the way in and out is the chip's ROM ISP
# (USB HID 34B7:0005), which no firmware can overwrite. The ADC channels are
# the 16 PB pads: PB08..PB15 = channel 0..7, PB00..PB07 = channel 8..15
# (hpm_sdk hpm5300evk pin comments: PB05 = ADC0.IN13, PB12..14 = IN4..6).
HPM5300 = Driver(
    platformio=PlatformIO(
        board="hpm5361",
        ldscript="hpm5300-soul.ld",
        framework="hpm_sdk",
        platform="none",
    ),
    # TinyUSB 0.20.0 core with HPMicro's own device driver for its ChipIdea
    # style controller (hpm_sdk middleware/tinyusb/src/portable/hpm/dcd_hpm.c,
    # MIT + BSD-3); build.py adds it, so nothing from TinyUSB's portable/
    tinyusb=TinyUSB(mcu="hpm", portable=[]),
    metadata=Metadata(
        bootloader=Bootloader(
            # Not jumped to: board_enter_bootloader asks the ROM API to run
            # its USB HID ISP (api_boot_arg_t src ISP, peripheral USB-HID)
            address=0x80000000,
            magic=0x48504D49,
        ),
        flash=Flash(
            sector_sizes=UniformSectors(
                size=4096,
                num_sectors=256,
            ),
            empty_value=0xFFFFFFFF,
        ),
        adc=ADC(
            max_resolution=12,
            input_pins=[
                "B08", "B09", "B10", "B11", "B12", "B13", "B14", "B15",
                "B00", "B01", "B02", "B03", "B04", "B05", "B06", "B07",
            ],
            to_gpio_array=lambda pins: (
                [f"GPIO_DI_GPIO{pin[0]}" for pin in pins],
                [str(int(pin[1:])) for pin in pins],
            ),
        ),
    ),
    toolchain=Toolchain(
        prefix="riscv-none-elf-",
        # Soft float, no FPU state to save in interrupts: the D25's FPU is
        # not needed by anything Soul does
        mcu_flags=["-march=rv32imac_zicsr_zifencei", "-mabi=ilp32", "-mcmodel=medlow",
                   # Soul's own start-up (startup.c), not newlib's crt0
                   "-nostartfiles"],
    ),
)
