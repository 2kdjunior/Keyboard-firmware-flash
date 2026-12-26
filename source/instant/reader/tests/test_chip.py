"""Runs the real reader.bin in the strict chip model (chip.py) and checks what comes out of the SPI wires. GPL-3.0-or-later."""
import random, sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from chip import *

# leg -> (pin, inputs), from ST's pin list; the order is the input index of common/instant_frame.h
LEGS = [(5, 'PF0', 'ADC1_IN10'), (6, 'PF1', 'ADC2_IN10'), (8, 'PC0', 'ADC12_IN6'), (9, 'PC1', 'ADC12_IN7'), (10, 'PC2', 'ADC12_IN8'), (11, 'PC3', 'ADC12_IN9'),
        (12, 'PA0', 'ADC12_IN1'), (13, 'PA1', 'ADC12_IN2'), (14, 'PA2', 'ADC1_IN3'), (17, 'PA3', 'ADC1_IN4'), (18, 'PA4', 'ADC2_IN17'), (19, 'PA5', 'ADC2_IN13'),
        (20, 'PA6', 'ADC2_IN3'), (21, 'PA7', 'ADC2_IN4'), (22, 'PC4', 'ADC2_IN5'), (23, 'PC5', 'ADC2_IN11'), (24, 'PB0', 'ADC1_IN15'), (25, 'PB1', 'ADC1_IN12'),
        (26, 'PB2', 'ADC2_IN12'), (33, 'PB11', 'ADC12_IN14'), (34, 'PB12', 'ADC1_IN11'), (36, 'PB14', 'ADC1_IN5'), (37, 'PB15', 'ADC2_IN15')]
WHERE = {}
for i, (_, _, w) in enumerate(LEGS):
    a, c = w[3:].split('_IN')
    for x in a: WHERE[int(x), int(c)] = i
design = os.path.join('/home/user/kb/hw', 'design.py')
if os.path.exists(design):                                               # the board's own table, when it is at hand
    t = re.search(r"ADC_LEGS = \{(.*?)\}\n", open(design).read(), re.S)[1]
    assert [(int(a), b, c) for a, b, c in re.findall(r"'(\d+)': \('(\w+)', '(\w+)'\)", t)] == LEGS; print('leg table = design.py')

def crc(b):
    c = 0xFFFF
    for x in b:
        c ^= x << 8
        for _ in range(8): c = (c << 1 ^ 0x1021 if c & 0x8000 else c << 1) & 0xFFFF
    return c
def decode(b):
    assert len(b) == 16 and b[0] >> 2 == 0x28 and crc(b[:14]) == b[14] << 8 | b[15], b.hex()
    v = int.from_bytes(b[2:11], 'big'); mv = [(v >> s & 0x1FFFF) for s in (55, 38, 21, 4)]; p = v & 15; w = int.from_bytes(b[11:14], 'big')
    return b[0] & 3, b[1], [(m >> 12, m & 4095) for m in mv], p, (w >> 12, w & 4095)
def follow(frames, reader, picture=None):
    n = None; pic = picture if picture is not None else {}
    for f in frames:
        r, c, mv, p, sl = decode(f[2]); assert r == reader and (n is None or c == (n + 1) % 256), (r, c, n); n = c
        assert all(i < 23 for i, _ in mv) and p < 12
        pic.update(mv); pic[2 * p], pic[2 * p + 1] = sl
    return pic

# 1. every leg lands on its own index, for each of the three readers
for reader in (1, 2, 3):
    c = Chip(reader, lambda a, ch, t: 150 + 160 * WHERE[a, ch]).run(900)
    assert not c.reset, c.reset
    want = {i: 150 + 160 * i for i in range(23)}; want[23] = struct.unpack_from('<I', c.img, 0x1DC)[0]
    if reader == 3: want[9] = 0
    got = follow(c.frames, reader); assert got == want, (got, want)
    m = c.r[0x48000800]; assert m == 0xFFFFFFFF and c.r[0x48000000] == 0x6BFFFFFF and c.r[0x48000400] == 0xFFFFFBBF, [hex(c.r[x]) for x in GPIO]
    assert c.r[0x4800080C] == 0 and c.r[VREFBUF] == 2 and c.r[PWR + 8] & 0x4000
    print('reader %d: %d frames, first frame %.0f us after reset, all legs right' % (reader, len(c.frames), c.frames[0][0] / 1000))

# 2. speed: keys jump at random moments, noise on every key
random.seed(5); start = {}; jumps = []; T = 9000e3; t = 800e3
while t < T - 40e3: jumps.append((t, random.randrange(23))); t += random.uniform(15e3, 60e3)
level = lambda i, t: 1000 + 60 * i + sum(200 if n % 2 == 0 else -200 for n, tt in enumerate(x for x, k in by[i]) if tt <= t)
by = {i: [j for j in jumps if j[1] == i] for i in range(23)}
c = Chip(1, lambda a, ch, t: level(WHERE[a, ch], t) + random.randint(-2, 2)).run(T / 1000)
assert not c.reset, c.reset
lat = []; full = []
seen = [(f[1], dict([*[(2 * d[3] + k, d[4][k]) for k in (0, 1)], *d[2]])) for f in c.frames for d in [decode(f[2])]]
for t, k in jumps:
    before = level(k, t - 1); after = level(k, t); half = full_ = None
    for end, d in seen:
        if end < t or k not in d: continue
        if half is None and abs(d[k] - before) > 60: half = end - t
        if abs(d[k] - after) <= 4: full_ = end - t; break
    lat.append(half); full.append(full_)
work = [a - l for a, l in c.starts]; per = [b[0] - a[0] for a, b in zip(c.starts, c.starts[1:])]
lap = (c.laps[-1] - c.laps[0]) / (len(c.laps) - 1)
print('lap %.3f us; lap end to CS low %.2f to %.2f us; frames %.2f to %.2f us apart; %d laps, %d frames' % (lap / 1e3, min(work) / 1e3, max(work) / 1e3, min(per) / 1e3, max(per) / 1e3, len(c.laps), len(c.frames)))
print('CS high at least %.0f ns, CS low to first clock at least %.0f ns, CS rises %.0f ns or more after the last bit' % (c.gap, c.setup, c.hold))
print('%d key jumps: half of it at the talker after %.1f us average, %.1f worst; all of it after %.1f average, %.1f worst' % (len(lat), sum(lat) / len(lat) / 1e3, max(lat) / 1e3, sum(full) / len(full) / 1e3, max(full) / 1e3))
assert abs(lap - 12 * 25 / 42.5e6 * 1e9) < 1 and len(c.laps) - len(c.frames) <= 4 and c.gap >= 250 and c.setup >= 115
follow(c.frames, 1)
f = c.feeds[1:]; print('watchdog fed every %.2f ms' % (max(b - a for a, b in zip(f, f[1:])) / 1e6))

# 3. broken parts: the chip restarts by itself and never sends a wrong frame
for what, kw in {**{b: dict(break_=[b]) for b in ('HSIRDY', 'VOSF', 'PLL', 'SWS', 'ADCAL', 'ADRDY', 'STALL', 'SPI')}, 'no ID leg': dict(ids=3)}.items():
    c = Chip(1, **kw).run(80000); assert c.reset, what; print('%-9s never comes: restart (%s) after %.1f ms, %d frames sent' % (what, c.reset[0], c.reset[1] / 1e6, len(c.frames)))

# a part that stays broken: after nine tries the reader falls silent for good and leaves the shared reset wire alone; a reset from outside gives it a new chance
for bad in (dict(break_=['PLL']), dict(ids=3), dict(break_=['STALL'])):
    backup, csr, n = 0, 0x0C000000, 0
    while True:
        c = Chip(1, csr=csr, backup=backup, **bad).run(80000)
        if not c.reset: break
        n += 1; backup = c.r[BKP]; csr = 0x34000000 if c.reset[0] == 'watchdog' else 0x14000000; assert n < 20
    assert n == 9 and not c.frames; print('%s: %d tries, then silent' % (bad, n))
    c = Chip(1, csr=0x04000000, backup=backup).run(1500); assert not c.reset and c.frames
c = Chip(1, csr=0x14000000, backup=5).run(125000); assert not c.reset and c.r[BKP] == 0; print('restart count back to 0 after a tenth of a second of good work')

# 4. a lost reading in the middle: the ADCs are started again, no key ever shows another key's reading
def lose(c):
    if c.adc_starts <= 3 and c.n == 1000 + 7 * c.adc_starts: c.r[ADC1] |= 16
c = Chip(2, lambda a, ch, t: 150 + 160 * WHERE[a, ch], hook=lose).run(4000)
assert not c.reset and c.adc_starts == 4
pic = follow(c.frames, 2); assert all(pic[i] == 150 + 160 * i for i in range(23))
for fr in c.frames:
    r, n, mv, p, sl = decode(fr[2])
    assert all(v == 150 + 160 * i for i, v in mv) or fr is c.frames[0] or fr is c.frames[1], (mv)
quiet = max(b[0] - a[1] for a, b in zip(c.frames, c.frames[1:])); print('3 lost readings: 3 restarts, longest silence %.0f us, no wrong reading' % (quiet / 1e3))
print('chip test passed')
