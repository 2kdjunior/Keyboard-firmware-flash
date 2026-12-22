// RD version 1. A frozen capture is immutable until the next arm/clear.
const CMD = 0xba;
function status(r) {
  if (r.length < 11 || r[1] !== 82 || r[2] !== 68 || r[3] !== 1 ||
      r[4] > 3 || r[6] > 2 || r[7] > 128 || (r[8] !== 255 && r[8] >= r[7]))
    throw new Error("Unsupported raw trace reply");
  return {state:r[4], key:r[5], edge:r[6], count:r[7], trigger:r[8], id:r[9] | r[10] << 8};
}
export async function traceStatus(kb) { return status(await kb.cmd(CMD, 0)); }
export async function traceArm(kb, key, edge) {
  if (!Number.isInteger(key) || key < 0 || key >= 255 || ![0,1,2].includes(edge))
    throw new Error("Invalid trace key or edge");
  return status(await kb.cmd(CMD, 1, key, edge));
}
export async function traceFreeze(kb) { return status(await kb.cmd(CMD, 2)); }
export async function traceClear(kb) { return status(await kb.cmd(CMD, 3)); }

const fields = ["us","seq","adc1","adc2","adc3","input","filtered","rest","bottom","rawTravel","travel","flags","guard","floor","column"];
const flags = ["pressed","transition","intentEnabled","lowestPoint","rtEnabled","earlyByIntent","spikeAltered","invalidTriple"];
export async function traceRead(kb) {
  const capture = await traceStatus(kb);
  if (capture.state !== 3) throw new Error("Freeze the trace before reading it");
  const rows = [];
  for (let i = 0; i < capture.count; i++) {
    const r = await kb.cmd(CMD, 4, i, capture.id & 255, capture.id >> 8);
    const current = status(r);
    if (r.length < 40 || r[11] !== i || Object.keys(capture).some(k => current[k] !== capture[k]))
      throw new Error("Trace changed during read");
    const view = new DataView(r.buffer, r.byteOffset, r.byteLength);
    rows.push({
      us: view.getUint32(12, true), seq: view.getUint32(16, true),
      adc1: view.getUint16(20, true), adc2: view.getUint16(22, true), adc3: view.getUint16(24, true),
      input: view.getUint16(26, true), filtered: view.getUint16(28, true),
      rest: view.getUint16(30, true), bottom: view.getUint16(32, true),
      rawTravel: r[34], travel: r[35], flags: r[36], guard: r[37], floor: r[38], column: r[39],
    });
  }
  return {...capture, rows};
}
export function traceCSV(capture) {
  const lines = [["id","key","edge","index","trigger",...fields,...flags].join(",")];
  for (const [i,row] of capture.rows.entries()) {
    lines.push([capture.id,capture.key,capture.edge,i,Number(i === capture.trigger),
      ...fields.map(key => row[key]),...flags.map((_,bit) => (row.flags >> bit) & 1)].join(","));
  }
  return lines.join("\r\n") + "\r\n";
}
