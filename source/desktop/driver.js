// The Windows driver for one chip's recovery mode only: QMK's installer puts
// a driver on every ID in the list it is given, and takes away what was there.
// text: drivers/drivers.txt. Gives a list with that one line, or "".
function driverFor(text, vid, pid) {
  const hex = (v) => (Number.isInteger(v) && v > 0 && v <= 0xffff ? v.toString(16).padStart(4, "0").toUpperCase() : "none");
  const line = String(text).split(/\r?\n/).find((l) => { const [kind, , v, p] = l.split(","); return kind === "winusb" && v === hex(vid) && p === hex(pid); });
  return line ? `${line}\n` : "";
}
module.exports = { driverFor };
