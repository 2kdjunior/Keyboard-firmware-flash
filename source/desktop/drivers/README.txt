qmk_driver_installer.exe is QMK's driver installer (GPL-3.0, built on libwdi),
the same file QMK Toolbox ships (sha256 ccd78a40e3db74a189f42e3eab93463ef6c214c4f928b586992d70863b094431),
from https://github.com/qmk/qmk_driver_installer/releases/tag/v1.01
Source: https://github.com/qmk/qmk_driver_installer
Soul HE runs it as "qmk_driver_installer.exe --all --force drivers.txt" (Windows asks
for administrator rights) to put Windows' own WinUSB driver on the chips' ROM recovery modes listed in
drivers.txt only (2E3C:DF11 Artery, 0483:DF11 ST, 28E9:0189 GigaDevice, 314B:0106 Geehy).
On 0483:DF11 it replaces ST's own "STTub30"/GuiSTDFUDev driver if that was installed
(Keychron notes that driver breaks QMK-style flashing).
