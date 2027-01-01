"""The versions of the Soul firmware. THE ONE PLACE: change them here, then run

    python3 tools/build_all.py --deps <SDKs>

which builds every bundled file, names it after these versions and puts the
new names everywhere they are used (docs/FIRMWARE-3.0.md is the result).
"""

from fnmatch import fnmatch

# Soul 2.x: the makers' boards with their wiring built in. The keyboard tells
# it itself: INFO byte 24 = the part after the dot minus 7, and the MAD68 HE
# Limited and Soul V1 builds have it as their USB device version.
SOUL = "2.19"
# Soul AT32 and its sisters on other chips: the key finder learns the wiring
AT32 = "1.22.0"

# A build that moved on by itself between two releases of all of them. The next
# AT32 number that is higher takes over by itself.
OWN = {"soul-n32h": "1.21.1"}   # the MCHOSE Ace 68 Turbo 8K

SOUL_BUILDS = ("mad68he-limited", "soul-v1", "soul-v1-k*", "keychron-*", "wooting-*", "soul-at32-nuphy")


def version_of(keyboard: str) -> str:
    """The version a build of this folder of fw/keyboards carries"""
    if any(fnmatch(keyboard, p) for p in SOUL_BUILDS):
        return SOUL
    return max(AT32, OWN.get(keyboard, AT32), key=lambda v: tuple(map(int, v.split("."))))


def info_revision(soul: str = SOUL) -> int:
    """INFO (0xC0) byte 24: 1 = 2.08 ... 7 = 2.14, 8 = 2.15, 9 = 2.16, 10 = 2.17, 11 = 2.18, 12 = 2.19"""
    major, minor = map(int, soul.split("."))
    assert major == 2 and minor >= 8, "INFO byte 24 counts Soul 2.08 and newer"
    return minor - 7
