"""Count emulated scan + layout instructions. Pass a MAD68 ELF with raw.bin alongside."""
from pathlib import Path
helper = Path(__file__).with_name("check_soul_emu.py")
s = helper.read_text()
exec(compile(s[:s.index('# 3. Intent Trigger')],str(helper),'exec'))
for on in ([False, True] if 'soul_raw_key' in S else [False]):
    b.restore(snap)
    if on: command(0xba,1,W,0)
    step({})
    for level in (0.,.55,.55,0.):
        b.hot.clear()
        step({W:level},650)
        print('trace',on,level,pressed(W),sum(b.hot.values()))
