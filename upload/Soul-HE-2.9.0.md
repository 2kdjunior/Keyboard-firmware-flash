# Soul HE 2.9.0
Soul HE 2.9.0 for Windows: one .exe, nothing to install. Firmware unchanged (Soul 68 HE 2.06).

- **Other brands are recognised.** Plug in an ATK / VXE, Attack Shark, MonsGeek, Akko, Ajazz, Epomaker, Keychron, Lemokey, AULA, DrunkDeer or NuPhy Hall effect keyboard and its card says what it is, which chip it has, and what Soul would need. Nothing is sent to these keyboards.
- **ATK68 V2 Pro joins the auto-build.** It uses the MadLions controller. Get its stock firmware from the ATK hub inside Soul HE, then Build Soul for this keyboard. The update-mode ID comes from the keyboard's own file, and nothing is installed unless every check passes. Not yet tried on a real ATK68 V2 Pro.
- **Safer auto-build.** A stock file must now also contain the MadLions way back to update mode, or Soul HE refuses it.
- **Check a firmware file** now recognises RongYuan (Attack Shark, MonsGeek, ...), Bytech (AULA HERO HE) and Sonix (AULA MINI 60 HE, AJAZZ AK820 MAX HE) files.
- The guide has a new part 7: ATK and other brands. Full research notes: `source/docs/OTHER-BRANDS.md`.

Step-by-step guide with pictures: see `guide/` in this repository.

sha256: `9810272f73600deeadc61a43208256801359d8dea331feaa349b575bfe8a87c1`

Not code-signed yet: Windows SmartScreen shows "Windows protected your PC", choose **More info -> Run anyway**.
