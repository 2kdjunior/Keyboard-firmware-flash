# This program is free software: you can redistribute it and/or modify it under
# the terms of the GNU General Public License as published by the Free Software
# Foundation, either version 3 of the License, or (at your option) any later
# version. See <https://www.gnu.org/licenses/>.
"""Rapid Trigger + on a build's compiled image, in that chip's emulator.

    python3 fw/tests/rtp/check_rtp_emu.py BUILD [root=<checkout with build/BUILD>]
        [quick=1] [slow=<cycles an instruction>] [only=ref] [out=<file>] [before=<file>]
        [more=<taps past the first 14 the key may take to learn, 26>] [verbose=1]
        [cases=<folder of app/tests/autobuild_prep.mjs: soul-v1-k66, soul-v1-k68>]

only=ref out=F: the taps without the flag only, their times written to F (run
on a checkout from before the feature); before=F: (a) is compared with them.
Ends with 1 when a check failed. The scenario: scenario.py.
"""
import json
import sys
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
OPT = dict(a.split("=", 1) for a in sys.argv[1:] if "=" in a)
ARGS = [a for a in sys.argv[1:] if "=" not in a]
sys.argv = sys.argv[:1]                     # (the chips' own tests read it)

import rigs                                 # noqa: E402
import scenario                             # noqa: E402


def main():
    build = ARGS[0]
    root = Path(OPT.get("root", HERE.parents[2])).resolve()
    began = time.time()
    rig = rigs.make(build, root, int(OPT["slow"]) if "slow" in OPT else None, OPT.get("cases"))
    if rig is None:
        print(f"{build}: no emulator runs this build's scan")
        sys.exit(2)
    # 4.1's pressure part on a stiff floor: in the build unless its keyboard.json leaves it out
    name = "soul-v1" if build in rigs.SOUL_V1 else build
    kb = root / "fw/keyboards" / name / "keyboard.json"
    if kb.exists():
        rig.stiff = str(json.loads(kb.read_text()).get("_soul", {}).get("defines", {}).get("SOUL_RTP_STIFF", 1)) != "0"
    sc = scenario.Scenario(rig, quick="quick" in OPT, only=OPT.get("only", ""), verbose="verbose" in OPT,
                           more=int(OPT.get("more", 26)))
    t0 = rig.now()
    try:
        sc.run()
        if "before" in OPT:
            scenario.compare(sc, json.loads(Path(OPT["before"]).read_text()))
    finally:
        print(f"-- {build}: {(rig.now() - t0) / 1e6:.2f} s of keyboard in {time.time() - began:.0f} s; {sc.table()}", flush=True)
    if "out" in OPT:
        scenario.save(sc, OPT["out"])
    if sc.fails:
        print(f"{len(sc.fails)} failed:\n  " + "\n  ".join(sc.fails))
        sys.exit(1)
    print("all checks passed")


if __name__ == "__main__":
    main()
