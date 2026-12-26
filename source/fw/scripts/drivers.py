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
    # Port header that replaces TinyUSB's own for an FSDEV core (build.py
    # copies dcd_stm32_fsdev.c and points it at it), or None
    fsdev_port_header: str | None = None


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


# GigaDevice GD32F303 behind the Wooting factory bootloader, as on the Wooting
# 60HE+ (openwoot boards/wooting-60he-plus; wooting-spoof README §5). The
# bootloader owns 0x08000000-0x08006FFF and starts the app at 0x08007000;
# Wooting's serial and factory pages sit at the end of bank 1 (0x080FD000-
# 0x080FFFFF). So this driver's flash map is bank 0 only (512 KB, 2 KB
# pages): bank 1 does not exist for the firmware and can never be erased,
# and the wear-leveling store (rounded up from the end) lands at 0x0806C000-
# 0x0807FFFF, inside the app area the bootloader rewrites anyway.
# Update mode: backup data register 0 = 0x504, then a reset.
GD32F30X = Driver(
    platformio=PlatformIO(
        board="genericGD32F303VG",
        ldscript="gd32f30x-wooting.ld",
        framework="spl",
        platform="none",
    ),
    # The USBD is the FSDEV core of the STM32F103 (8 endpoints, 512-byte
    # packet memory): TinyUSB's FSDEV driver, built as STM32F1 (STM32F103xE)
    # with the port header fw/hardware/gd32f30x/fsdev_gd32f30x.h (build.py)
    tinyusb=TinyUSB(mcu="stm32f1", portable=[], fsdev_port_header="fsdev_gd32f30x.h"),
    metadata=Metadata(
        bootloader=Bootloader(
            address=0x08000000,
            magic=0x504,
            app_offset=0x7000,
        ),
        flash=Flash(
            sector_sizes=UniformSectors(size=2048, num_sectors=256),
            empty_value=0xFFFFFFFF,
        ),
        adc=ADC(
            max_resolution=12,
            # ADC0 IN0..IN15, the same pins as the STM32F1/F4
            input_pins=STM32F446XX.metadata.adc.input_pins,
            to_gpio_array=lambda pins: (
                [f"GPIO{pin[0]}" for pin in pins],
                [f"GPIO_PIN_{pin[1:]}" for pin in pins],
            ),
        ),
    ),
)

# WCH CH32V30x (CH32V303 / CH32V305 / CH32V307, QingKe V4F RISC-V), Soul
# CH32V (docs/CH32V.md). Built with xPack riscv-none-elf-gcc as RV32IMC (no
# atomics, no FPU: also runs on a plain RV32IMC core). 4 KB flash pages;
# erased flash reads 0xE339 a half-word on these chips. Soul's layout uses
# the first 192 KB (every SRAM / code split but CODE-128KB keeps that in the
# fast area). The bootloader address is WCH's ISP loader in ROM, which only
# BOOT0 reaches (board.c). USB: TinyUSB's CH32V307 USBHS and USBFS drivers,
# both built in (src/hardware/ch32v30x/usb_dual.c), so no portable sources
# here. ADC1: the STM32F1 channel map.
CH32V30X = Driver(
    platformio=PlatformIO(
        board="genericCH32V307VCT6",
        ldscript="ch32v30x-soul.ld",
        framework="none",
        platform="none",
    ),
    tinyusb=TinyUSB(mcu="ch32v307", portable=[]),
    metadata=Metadata(
        bootloader=Bootloader(
            address=0x1FFF8000,
            magic=0x534F554C,
        ),
        flash=Flash(
            sector_sizes=UniformSectors(
                size=4096,
                num_sectors=48,
            ),
            empty_value=0xE339E339,
        ),
        adc=ADC(
            max_resolution=12,
            input_pins=STM32F446XX.metadata.adc.input_pins,
            to_gpio_array=lambda pins: (
                [f"GPIO{pin[0]}" for pin in pins],
                [f"(1u << {pin[1:]})" for pin in pins],
            ),
        ),
    ),
    toolchain=Toolchain(
        prefix="riscv-none-elf-",
        mcu_flags=["-march=rv32imc_zicsr_zifencei", "-mabi=ilp32", "-msmall-data-limit=8"],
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


# Nuvoton M480 (M484 on the Witmod "M484" boards: IROK ND75 HE, E-YOOSO HZ-94,
# AJAZZ AK820 MAX HE wired 8K, ARDOR Viper; USB 0416:7372). Cortex-M4F at
# 192 MHz, 512 KB APROM in 4 KB pages, the high-speed USB device (HSUSBD)
# with its own PHY. Soul runs from APROM 0 and uses only the first 256 KB
# (bank 0), so it stays clear of a data flash the maker may have set up at
# the top. The chip's way in and out is its LDROM (4 KB at 0x00100000): a
# reset with FMC ISPCTL.BS set boots it (no CONFIG word is ever written).
# Register-level code only (src/hardware/m480), on OpenNuvoton M480BSP's
# device headers (Apache-2.0). TinyUSB has no HSUSBD port: build.py adds
# fw/hardware/m480/dcd_m480_hsusbd.c (TinyUSB's NUC505 driver, MIT, moved to
# the M480's register names); "nuc505" here only picks TinyUSB's 12-endpoint
# high-speed settings.
M480 = Driver(
    platformio=PlatformIO(
        board="none",
        ldscript="m480-soul.ld",
        framework="none",
        platform="none",
    ),
    tinyusb=TinyUSB(mcu="nuc505", portable=[]),
    metadata=Metadata(
        bootloader=Bootloader(
            address=0x00100000,
            magic=0x4C44524D,  # "LDRM": board.c boots the LDROM through ISPCTL.BS
        ),
        flash=Flash(
            sector_sizes=UniformSectors(
                size=4096,
                num_sectors=64,
            ),
            empty_value=0xFFFFFFFF,
        ),
        adc=ADC(
            max_resolution=12,
            # EADC0 channels 0..15 are PB0..PB15
            input_pins=[f"B{i}" for i in range(16)],
            to_gpio_array=lambda pins: (
                [f"PB" for pin in pins],
                [f"BIT{pin[1:]}" for pin in pins],
            ),
        ),
    ),
)


# The movable Soul on STM32F4-class chips (docs/ANY-CHIP.md): STM32F405 / F407,
# Geehy APM32F405 / F407, STM32F401 / F411. Register-level code
# (src/hardware/any_f4) on ST's CMSIS device header. The settings are one whole
# sector behind the program, found at run time: `flash` is what the wear
# leveling sees of it (board_def.h), not the chip's flash.
ANY_F4 = Driver(
    platformio=PlatformIO(board="none", ldscript="soul-any-cm.ld", framework="none", platform="none"),
    tinyusb=TinyUSB(mcu="stm32f4"),
    metadata=Metadata(
        bootloader=Bootloader(address=0x1FFF0000, magic=0xDEADBEEF),
        flash=Flash(sector_sizes=UniformSectors(size=65536, num_sectors=1), empty_value=0xFFFFFFFF),
        adc=STM32F446XX.metadata.adc,
    ),
)


# The movable image for GigaDevice GD32F303 (docs/ANY-CHIP.md): Soul's own
# drivers (src/hardware/any_gd32f303) on GigaDevice's device header; the
# settings are pages found at run time, as ANY_F4.
ANY_GD32F303 = Driver(
    platformio=PlatformIO(board="none", ldscript="soul-any-cm.ld", framework="none", platform="none"),
    tinyusb=TinyUSB(mcu="stm32f1", portable=[], fsdev_port_header="fsdev_any_gd32f303.h"),
    metadata=Metadata(
        bootloader=Bootloader(address=0x1FFFF000, magic=0xDEADBEEF),
        flash=Flash(sector_sizes=UniformSectors(size=2048, num_sectors=8), empty_value=0xFFFFFFFF),
        adc=GD32F30X.metadata.adc,
    ),
)


# Nations N32G43x (N32G432 / N32G435: Cortex-M4F at up to 108 MHz, 128 KB
# flash in 2 KB pages, 32 KB SRAM, a full-speed USB device), as on the MCHOSE
# Ace 60 (backaround/ace60-re, MIT; docs/MCHOSE.md). Soul N32G runs at
# 96 MHz behind the maker's bootloader (0x08000000-0x08003FFF), from
# 0x08004000. Register-level code (src/hardware/n32g43x) on Nations' N32G43x
# SDK device header (BSD-style licence, deps/n32g43x-sdk). USB: TinyUSB's
# FSDEV driver (the STM32F103 core: 8 endpoints, 512 bytes of packet memory),
# built as STM32F1 with the port header fw/hardware/n32g43x/fsdev_n32g43x.h.
# ADC: the AT32 / STM32F1 input pins, at channel number + 1 on this chip
# (soul_n32g_hw.c converts).
N32G43X = Driver(
    platformio=PlatformIO(
        board="none",
        ldscript="n32g43x-mchose.ld",
        framework="none",
        platform="none",
    ),
    tinyusb=TinyUSB(mcu="stm32f1", portable=[], fsdev_port_header="fsdev_n32g43x.h"),
    metadata=Metadata(
        bootloader=Bootloader(
            # Not jumped to: board.c erases this program's first page so the
            # maker's bootloader stays in its update mode
            address=0x08000000,
            magic=0x4E333247,  # "N32G"
            app_offset=0x4000,
        ),
        flash=Flash(
            sector_sizes=UniformSectors(size=2048, num_sectors=64),
            empty_value=0xFFFFFFFF,
        ),
        adc=ADC(
            max_resolution=12,
            # The AT32 finder's channel order (PA0..PA7, PB0..PB1, PC0..PC5)
            input_pins=STM32F446XX.metadata.adc.input_pins,
            to_gpio_array=lambda pins: (
                [f"GPIO{pin[0]}" for pin in pins],
                [f"(1u << {pin[1:]})" for pin in pins],
            ),
        ),
    ),
)


# The movable N32G43x image (docs/ANY-CHIP.md, src/hardware/any_n32g43x)
ANY_N32G43X = Driver(
    platformio=PlatformIO(board="none", ldscript="soul-any-cm.ld", framework="none", platform="none"),
    tinyusb=TinyUSB(mcu="stm32f1", portable=[], fsdev_port_header="fsdev_any_n32g43x.h"),
    metadata=Metadata(
        bootloader=Bootloader(address=0x08000000, magic=0xDEADBEEF),
        flash=Flash(sector_sizes=UniformSectors(size=2048, num_sectors=5), empty_value=0xFFFFFFFF),
        adc=N32G43X.metadata.adc,
    ),
)


# Nations N32H48x (Cortex-M4F, 240 MHz, 512 KB flash in 8 KB sectors, 160 KB
# RAM, a high-speed DWC2 USB core with its own PHY) behind the maker's own
# bootloader, as on the Luminkey Magger60 HE and MCHOSE's N32H boards
# (docs/NATIONS.md). The bootloader owns 0x08000000-0x08007FFF and starts
# the app at 0x08008000 (keyboard.json _soul.vendor; linker script
# n32h48x-soul.ld). Only the universal key finder build exists: its 16 ADC
# channels are the AT32's names, which src/hardware/n32h48x/soul_n32h_hw.c
# turns into (ADC, input) pairs of the N32H48x's four ADCs. Update mode:
# bit 0 of byte 0 of the sector at 0x0802C000, then a reset (board.c).
N32H48X = Driver(
    platformio=PlatformIO(
        board="none",
        ldscript="n32h48x-soul.ld",
        framework="none",
        platform="none",
    ),
    # TinyUSB's DWC2 driver with Soul's port header (fw/hardware/n32h48x/
    # dwc2_n32h48x.h) and core-reset fix (tinyusb_n32h.py)
    tinyusb=TinyUSB(mcu="stm32f4", dwc2_port_header="dwc2_n32h48x.h",
                    dwc2_fixes="tinyusb_n32h.py"),
    metadata=Metadata(
        bootloader=Bootloader(
            address=0x08000000,
            magic=0x0802C000,  # the update flag sector (board.c)
        ),
        flash=Flash(
            sector_sizes=UniformSectors(
                size=8192,
                num_sectors=64,
            ),
            empty_value=0xFFFFFFFF,
        ),
        adc=ADC(
            max_resolution=12,
            # The universal finder's 16 channels, by the AT32 pin names
            input_pins=[f"A{i}" for i in range(8)] + ["B0", "B1"] + [f"C{i}" for i in range(6)],
            to_gpio_array=lambda pins: (
                [f"GPIO{pin[0]}" for pin in pins],
                [f"{pin[1:]}" for pin in pins],
            ),
        ),
    ),
)


# WCH CH584 / CH585 (RISC-V QingKe V3C, 448 KB code flash memory-mapped at
# 0, 96 KB / 128 KB RAM, full-speed USB on PB10/PB11), sold by RongYuan as
# "RY6602" / "RY6609" (docs/CH58X.md). Driver name "ch58x". No vendor SDK:
# registers in fw/hardware/ch58x/ch58x.h, USB from Soul's own TinyUSB device
# driver (src/hardware/ch58x/dcd_ch58x.c), so no portable sources. The image
# starts at 0x5000 behind RongYuan's boot and Soul's pages end at 0x60000,
# where the boot's rewrite area ends (linker/ch58x-soul.ld): 96 x 4 KB.
# ADC channels AIN0..13 are PA4 PA5 PA12 PA13 PA14 PA15 PA3 PA2 PA1 PA0
# PA6 PA7 PA8 PA9 (WCH CH585 datasheet pin table).
CH58X = Driver(
    platformio=PlatformIO(
        board="none",
        ldscript="ch58x-soul.ld",
        framework="none",
        platform="none",
    ),
    # TinyUSB core with the "ch32v307" options (full speed, 8 endpoints);
    # the device driver is Soul's own
    tinyusb=TinyUSB(mcu="ch32v307", portable=[]),
    metadata=Metadata(
        bootloader=Bootloader(
            # Not jumped to: board_enter_bootloader writes RongYuan's flag
            # (0x55AA55AA at 0x4000) and restarts into RongYuan's boot
            address=0x00000000,
            magic=0x55AA55AA,
        ),
        flash=Flash(
            sector_sizes=UniformSectors(
                size=4096,
                num_sectors=96,
            ),
            empty_value=0xFFFFFFFF,
        ),
        adc=ADC(
            max_resolution=12,
            input_pins=["A4", "A5", "A12", "A13", "A14", "A15", "A3", "A2", "A1", "A0", "A6", "A7", "A8", "A9"],
            to_gpio_array=lambda pins: (
                ["GPIOA" for pin in pins],
                [f"(1u << {pin[1:]})" for pin in pins],
            ),
        ),
    ),
    toolchain=Toolchain(
        prefix="riscv-none-elf-",
        mcu_flags=["-march=rv32imac_zicsr_zifencei", "-mabi=ilp32", "-msmall-data-limit=8"],
    ),
)
