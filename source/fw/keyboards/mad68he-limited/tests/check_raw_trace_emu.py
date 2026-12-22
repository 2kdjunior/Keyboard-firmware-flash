"""Run the MAD68 trace through real DMA completion, scan and HID code in Unicorn."""
from pathlib import Path

helper = Path(__file__).with_name("check_soul_emu.py")
source = helper.read_text()
exec(compile(source[:source.index("# 3. Intent Trigger")], str(helper), "exec"))

CMD = 0xBA
assert command(INFO)[30:32] == b"RD"
assert command(CMD, 0)[4] == 0
for args in [(1, 68, 0), (1, W, 3), (2,), (4, 0), (5,)]:
    command(CMD, *args, expect=False)
b.skip.add(S["HAL_TIM_Base_Start_IT"])
b.uc.mem_write(S["adc_values"], struct.pack("<68H", *([2095]*68)))
armed = command(CMD, 1, W, 1)
col, row = (b.uc.mem_read(S[name], 1)[0] for name in ("watch_column", "watch_row"))
assert row < 5 and col < 16
session = armed[9:11]
command(CMD, 4, 0, *session, expect=False)


def sample(values):
    T_US[0] += 650
    b.shadow[0xE0001004] = (T_US[0] * 168) & 0xffffffff
    b.w32(S["uwTick"], T_US[0] // 1000)
    dma = [2095]*15
    dma[row::5] = values
    b.uc.mem_write(S["adc_buffer"], struct.pack("<15H", *dma))
    b.uc.mem_write(S["current_mux_channel"], bytes([col]))
    b.run(S["HAL_ADC_ConvCpltCallback"], count=100000, args=(S["adc_handle"],), reset_sp=False)
    b.run(S["matrix_scan"], count=2000000, reset_sp=False)
    return bytes(b.uc.mem_read(S["key_matrix"], 68*KS))


def read(index):
    r = command(CMD, 4, index, *session)
    assert r[11] == index and r[39] == col
    return struct.unpack_from("<II7H6B", r, 12)


idle = [2094, 2095, 2097]
down = [1295]*3
saved = b.snapshot()
start = T_US[0]
frames = [idle]*4 + [[2065,2095,2095]] + [down]*5 + [idle]*5
on = [sample(v) for v in frames]
assert command(CMD, 0)[4] == 2
assert command(CMD, 2)[8] != 255
assert read(4)[2:6] == (2065,2095,2095,2010)
b.restore(saved)
T_US[0] = start
command(CMD, 3)
assert on == [sample(v) for v in frames]
print("Same matrix with recording on/off through impulse, press and release")

session = command(CMD, 1, W, 1)[9:11]
for _ in range(132):
    sample(idle)
assert command(CMD, 0)[4] == 1
for _ in range(40):
    sample(down)
status = command(CMD, 0)
assert list(status[4:9]) == [3,W,1,128,96], status[:12]
first, before, edge, last = map(read, [0,95,96,127])
assert first[2:6] == (2094,2095,2097,2000), first
assert last[1]-first[1] == 127 and last[0] > first[0]
assert not before[11] & 1 and edge[11] & 3 == 3 and last[11] & 1
assert all(not x[11] & 128 for x in (first,before,edge,last))
command(CMD, 4, 128, *session, expect=False)
old = session
session = command(CMD, 1, W, 2)[9:11]
for _ in range(12):
    sample(idle)
status = command(CMD, 2)
assert status[8] < 12 and read(status[8])[11] & 3 == 2
command(CMD, 4, 0, *old, expect=False)
assert command(CMD, 3)[4:9] == bytes([0,255,0,0,255])
command(CMD, 4, 0, *session, expect=False)
print("RD capture, DMA rounding, ring wrap, post-trigger freeze, release, stale ID and clear passed")
