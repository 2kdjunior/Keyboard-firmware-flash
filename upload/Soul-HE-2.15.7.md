# Soul HE 2.15.7
Soul HE 2.15.7 for Windows: one .exe, nothing to install. Everything in 2.15.6, plus Soul AT32 files 1.8.1:

**No more update mode after Finish:** on boards with fewer keys than Soul's 110 key slots, the "Esc held while plugging in" check took Esc at rest for a held key, so every start went to the maker's update mode. It now compares Esc only with the keys the board has.

**Keys no longer a row off:** on boards whose select pins Soul drives, the saved scan could read each key a moment too early and land one step off (the bottom row showing as the top row). Those boards now always read at the finder's own pace. Wiring that is already saved is read the new way too.

Tried on pretend boards only. Details: `source/docs/CHANGES-2.15.md`.

sha256: `293d27fc7048cd3f00966983b0cfc65afbd6b1a1955f0973fdb8a8fbc3b193e7`

Not code-signed yet: Windows SmartScreen shows "Windows protected your PC", choose **More info -> Run anyway**.
