"""Answer raw HID commands from the real firmware in the emulator: reads one
64-byte command per line (hex) on stdin, writes the 64-byte reply (hex).
Used by protocol_vs_firmware.mjs."""
import sys
from pathlib import Path

FW = Path(__file__).resolve().parents[2] / "fw"
sys.path.insert(0, str(FW / "keyboards" / "mad60he" / "tests"))
from hmk_emu import Board  # noqa: E402
from unicorn.arm_const import UC_ARM_REG_PC  # noqa: E402

b = Board(Path(sys.argv[1]))
S = b.syms
b.skip |= {S["analog_init"], S["matrix_init"], S["hid_send_reports"]}
b.stop |= {S["tud_rhport_init"]}
b.run(count=30_000_000)
assert b.reg(UC_ARM_REG_PC) == S["tud_rhport_init"]
b.stop.discard(S["tud_rhport_init"])
BUF = 0x20018000
print("ready", flush=True)
for line in sys.stdin:
    data = bytes.fromhex(line.strip())
    b.uc.mem_write(BUF, data.ljust(64, b"\0"))
    b.run(S["command_enqueue"], count=100_000, args=(BUF, 64))
    b.run(S["command_task"], count=5_000_000)
    out = bytes(b.uc.mem_read(S["out_buf"], 64))
    b.uc.mem_write(S["command_response_pending"], b"\0")
    print(out.hex(), flush=True)
