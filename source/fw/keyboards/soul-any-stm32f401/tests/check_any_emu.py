"""python check_any_emu.py (after build.py -k soul-any-stm32f401)"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[3] / "scripts"))
import any_f4_check  # noqa: E402

any_f4_check.main("stm32f401", 96, False)
