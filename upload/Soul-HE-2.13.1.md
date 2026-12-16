# Soul HE 2.13.1
Soul HE 2.13.1 for Windows: one .exe, nothing to install. **Soul 68 HE firmware 2.09** (install it with **Install Soul 68 HE 2.09**; your settings stay). **Not yet tried on a real keyboard.**

**Fixed: a held key (W while walking) sometimes let go and needed a new press.**

Rapid Trigger let a key go as soon as it rose past its let-go distance, at any speed. Auto optimise can set that as low as 0.06 mm, so a finger holding W that floated up a little, or eased off at the bottom, let W go, and it stayed up until pressed again. In Lowest point mode a gentle hold could also let go just above the learned firm point.

New **hold guard** (always on): once a key has been down for 0.15 s, it lets go only on a quick rise (the spring pushing it up) or a rise of 0.25 mm. Pressing harder and easing off at the bottom is not a lift. Quick taps work exactly as before. A let-go after a hold comes about 0.5 ms later.

Same fix in Soul V1 and Soul AT32 (1.4). Details: `source/docs/CHANGES-2.09.md`.

sha256: `d25eabafe76dc3ea56365512e62372be1548ffa93a089c4ee7357ef1f4847af0`

Not code-signed yet: Windows SmartScreen shows "Windows protected your PC", choose **More info -> Run anyway**.
