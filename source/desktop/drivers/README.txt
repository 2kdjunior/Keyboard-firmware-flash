qmk_driver_installer.exe is QMK's driver installer (GPL-3.0, built on libwdi),
the same file QMK Toolbox ships (sha256 ccd78a40e3db74a189f42e3eab93463ef6c214c4f928b586992d70863b094431),
from https://github.com/qmk/qmk_driver_installer/releases/tag/v1.01
Source: https://github.com/qmk/qmk_driver_installer
Soul HE runs it as "qmk_driver_installer.exe --all --force driver.txt" (Windows asks
for administrator rights) to put Windows' own WinUSB driver on a chip's ROM recovery mode. driver.txt is
the one line of drivers.txt for the chip that is plugged in (driver.js):
2E3C:DF11 Artery, 0483:DF11 ST, 28E9:0189 GigaDevice, 314B:0106 Geehy.
On 0483:DF11 it replaces ST's own "STTub30"/GuiSTDFUDev driver if that was installed
(Keychron notes that driver breaks QMK-style flashing).
Since the RISC-V routes it also lists WCH's chip loader (ROM ISP) 4348:55E0 and 1A86:55E0 for
app/wchisp.mjs. On a PC where WCH's own WCHISPTool put its CH375 driver on that ID, WinUSB
replaces it (WCHISPTool then needs its driver put back; wchisp and Soul HE use WinUSB).
To go back: Device Manager, the chip in its recovery mode, Uninstall device, tick "delete the driver",
then unplug it and install the other program's driver again.
