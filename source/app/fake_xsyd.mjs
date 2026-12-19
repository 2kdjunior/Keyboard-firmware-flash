// A pretend SparkLink V1 keyboard ("KB2" 0x5C frames) for host tests of
// app/xsyd.mjs: the running firmware (usage page 0xFFA0, run mode 0) and the
// loader (USB 1C4F:EE88, run mode 255), both as WebHID HIDDevice look-alikes.
//
// It follows the same reading of SparkLink's own MIT packages as xsyd.mjs:
// SYNC, the two-step BL_SIGN unlock (a value from sign(2, SN), then
// sign(code, value)), BL_ERASE, BL_WRITE (244 bytes, the answer gives the
// address and size back), BL_RCRC (CRC-16 KERMIT at payload 9..10), BL_TOAPP,
// BL_REBOOT. What the loader does with the bytes (where relative address 0
// lands, what "erase 0" in the app does) is NOT known; this fake puts address
// 0 at 0x4000 and treats "erase 0" as a no-op. It says nothing about real
// boards beyond the wire.
//
// Flash model: 256 KB, loader 0x0000-0x3FFF (never to be touched), program
// 0x4000-0x1FFFF, settings 0x20000-0x37FFF. Everything it should never be
// asked goes into `bad`.
import { FakeHid } from "./fake_nuphy.mjs";
import { frame, assembler, signature, crc16 } from "./xsyd.mjs";

const le32 = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
const u32 = (v) => [v & 255, (v >>> 8) & 255, (v >>> 16) & 255, (v >>> 24) & 255];
const BASE = 0x4000, END = 0x20000;

export function fakeXsyd({ plug = () => {}, unplug = () => {}, mode = "app", board = 0x00190201, sn = "SPK0123456789ABC", unplugAfter = -1, corruptAt = -1,
  refuseSign = false, flash = null, onApp = () => {}, later = (ms, f) => setTimeout(f, ms) } = {}) {
  const mem = new Uint8Array(256 * 1024).fill(0xff);
  for (let i = 0; i < BASE; i++) mem[i] = (i * 7 + 1) & 255;            // the loader
  for (let i = END; i < 0x38000; i++) mem[i] = (i * 3) & 255;           // settings
  if (flash) mem.set(flash.subarray(0, mem.length));
  const bootCopy = mem.slice(0, BASE), setCopy = mem.slice(END, 0x38000);
  const log = [], bad = [];
  const snBytes = [...sn].map((c) => c.charCodeAt(0));
  const st = { mode: null, dev: null, value: null, unlocked: new Set(), writes: 0, next: 0, erased: 0 };
  let seed = 7;
  const rnd16 = () => Array.from({ length: 16 }, () => ((seed = (seed * 1103515245 + 12345) >>> 0) >>> 24));

  function show(m) {
    if (st.dev) { st.dev.gone = true; unplug(st.dev); }
    st.mode = m; st.unlocked.clear(); st.value = null;
    if (m === "gone") { st.dev = null; return; }
    const asm = assembler();
    st.dev = m === "loader" ? new FakeHid(0x1c4f, 0xee88, "SparkLink BOOT", [[0xffa0, 0x01]], (d, r) => onReport(d, asm, r))
      : new FakeHid(0x1ca2, 0x1902, "AULA WIN 68 HE", [[0x0001, 0x0006], [0xffa0, 0x01]], (d, r) => onReport(d, asm, r));
    st.dev.mode = m;
    later(5, () => plug(st.dev));
  }

  function onReport(d, asm, rep) {
    const f = asm.push(rep);
    if (!f) return;
    const { op, payload: p } = f;
    const answer = (payload) => frame(op | 0x80, payload).forEach((r) => d.reply(r));
    const fail = (why) => { bad.push(why); frame(0xff, [1, op]).forEach((r) => d.reply(r)); };
    if (!f.ckOk) return fail(`checksum:${op.toString(16)}`);
    if (op === 0x01) {
      const r = new Array(40).fill(0);
      r.splice(1, 4, ...u32(board));
      r[5] = 1024 & 255; r[6] = 1024 >> 8;       // 1024 * 256 = 256 KB
      r[7] = st.mode === "loader" ? 255 : 0;
      r.splice(9, 16, ...snBytes);
      r.splice(26, 11, ...[...(st.mode === "loader" ? "Boot V1.0.0" : "V1.1.4     ")].map((c) => c.charCodeAt(0)));
      return answer(r);
    }
    if (op === 0x08) {
      const unlock = p[0], sig = [...p.subarray(2, 18)], data = [...p.subarray(19, 35)];
      if (refuseSign) return fail("sign refused (test)");
      const want = [...signature(data, unlock)];
      if (want.some((x, i) => x !== sig[i])) return fail(`bad-signature:${unlock}`);
      if (unlock === 2) {
        if (data.some((x, i) => x !== snBytes[i])) return fail("sign 2 without the SN");
        st.value = rnd16();
        log.push("sign2");
        return answer([0, 0, 0, ...st.value]);
      }
      if (!st.value || data.some((x, i) => x !== st.value[i])) return fail(`unlock ${unlock} without a fresh value`);
      st.value = null; st.unlocked.add(unlock); log.push(`unlock${unlock}`);
      return answer([0, 0, 0, ...rnd16()]);
    }
    if (op === 0x09) {
      const n = le32(p, 4);
      if (!st.unlocked.delete(3)) return fail("erase while locked");
      if (st.mode === "app") { if (n !== 0) return fail("app erase with a size"); log.push("app-erase0"); return answer([0]); }
      if (n > END - BASE) return fail(`erase ${n}`);
      mem.fill(0xff, BASE, BASE + Math.ceil(n / 1024) * 1024); st.erased = n; st.next = 0; log.push("erase");
      return answer([0]);
    }
    if (op === 0x0a) {
      if (!st.unlocked.delete(4)) return fail("reboot while locked");
      log.push("reboot");
      later(10, () => show("loader"));
      return;
    }
    if (op === 0x0c) {
      if (st.mode !== "loader" || !st.unlocked.has(6)) return fail("write while locked");
      const a = le32(p, 0), n = p[4] | (p[5] << 8);
      if (++st.writes === unplugAfter) { log.push(`unplugged@${a}`); show("gone"); return; }
      if (a !== st.next || !n || n > 244 || a + n > st.erased) return fail(`write ${a}+${n}`);
      for (let i = 0; i < n; i++) mem[BASE + a + i] = BASE + a + i === corruptAt ? p[6 + i] ^ 0x20 : p[6 + i];
      st.next = a + n;
      return answer([0, ...u32(a), n & 255, n >> 8]);
    }
    if (op === 0x0e) {
      const n = le32(p, 4);
      const c = crc16(mem.subarray(BASE, BASE + n), "kermit");
      log.push("rcrc");
      return answer([0, 0, 0, 0, 0, ...u32(n), c & 255, c >> 8]);
    }
    if (op === 0x0b) {
      if (!st.unlocked.delete(5)) return fail("toapp while locked");
      log.push("toapp");
      later(5, () => { show("app"); onApp(mem); });
      return;
    }
    fail(`unknown:${op.toString(16)}`);
  }

  show(mode);
  const untouched = () => mem.subarray(0, BASE).every((v, i) => v === bootCopy[i]) && mem.subarray(END, 0x38000).every((v, i) => v === setCopy[i]);
  return { mem, log, bad, st, untouched, get dev() { return st.dev; }, get mode() { return st.mode; } };
}
