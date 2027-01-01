// What this PC remembers for each keyboard being added: how far it got, what
// was learned about its updates, and its stock firmware (the way back).
// Also finds the copies the older brand boxes keep, so nobody saves twice.
import { stockKey } from "../casefreeui.mjs";
import { keptMad68Stock } from "../mad68stock.mjs";

const hex4 = (v) => (v >>> 0).toString(16).toUpperCase().padStart(4, "0");
export const keyOf = (vid, pid) => `${hex4(vid)}-${hex4(pid)}`;
const K = {
  progress: (k) => `soulhe-addkb-${k}`, last: "soulhe-addkb-last",
  learned: (k) => `soulhe-addkb-learned-${k}`, stock: (k) => `soulhe-addkb-stock-${k}`,
};
export const b64 = (u8) => { let t = ""; for (let i = 0; i < u8.length; i += 0x8000) t += String.fromCharCode(...u8.subarray(i, i + 0x8000)); return btoa(t); };
export const unb64 = (t) => Uint8Array.from(atob(t), (c) => c.charCodeAt(0));
export async function sha256(b) { return [...new Uint8Array(await crypto.subtle.digest("SHA-256", b))].map((x) => x.toString(16).padStart(2, "0")).join(""); }

export function createStore(ls) {
  const get = (k) => { try { return JSON.parse(ls.getItem(k) || "null"); } catch { return null; } };
  const set = (k, v) => { try { ls.setItem(k, JSON.stringify(v)); return true; } catch { return false; } };
  const del = (k) => { try { ls.removeItem(k); } catch { /* none */ } };
  return {
    get, set, del,
    // How far this keyboard got: { vid, pid, name, way, step, screen, devId }
    progress(k) { const p = get(K.progress(k)); return p?.v === 1 ? p : null; },
    note(k, p) { set(K.progress(k), { v: 1, ...p, when: new Date().toISOString() }); set(K.last, k); },
    forget(k) { del(K.progress(k)); if (get(K.last) === k) del(K.last); },
    // The keyboard worked on last: once Soul runs, USB no longer says which one it was
    last() { const k = get(K.last); return k ? { key: k, ...this.progress(k) } : null; },
    learned: (k) => get(K.learned(k)),
    keepLearned: (k, v) => set(K.learned(k), v),
    // The stock firmware, checked again every time it is read
    async stock(k) {
      const v = get(K.stock(k));
      if (!v?.b64) return null;
      try {
        const bytes = unb64(v.b64);
        return (await sha256(bytes)) === v.sha256 ? { ...v, bytes } : null;
      } catch { return null; }
    },
    // Kept in this program and, in the Windows program, in Documents\Soul HE\stock-backup.
    // Says where; throws when it could not be kept anywhere (then nothing may be erased).
    async keepStock(k, bytes, { base = 0, name = "keyboard" } = {}, desktop = null) {
      const file = `${name.replace(/[^\w-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "keyboard"}-${k}-stock.bin`;
      const sum = await sha256(bytes);
      let where = "";
      if (desktop?.saveFirmware) where = await desktop.saveFirmware("stock", file, bytes).catch(() => "");
      set(K.stock(k), { b64: b64(bytes), base, sha256: sum, size: bytes.length, file, where, when: new Date().toISOString() });
      if ((await this.stock(k))?.sha256 !== sum) throw new Error("The stock firmware could not be kept on this PC (its storage is full), so nothing was changed on the keyboard.");
      return { where, file, sha256: sum };
    },
  };
}

// A copy one of the brand boxes already holds for this keyboard: { from } or null
export function savedCopy(ls, { vid, pid, devId, box } = {}) {
  const has = (k) => { try { return ls.getItem(k); } catch { return null; } };
  const json = (k) => { try { return JSON.parse(has(k) || "null"); } catch { return null; } };
  const mine = (v) => !!v && (v.pid == null || v.pid === pid);
  // MAD68 HE Limited: only this keyboard's kept stock file is the way back.
  // A learned add-keyboard copy, or a Soul file under the stock key, does not count.
  if (box === "devs" && vid === 0x373b && pid === 0x105c) {
    const t = has(`soulhe-stock-file-${pid}`);
    try { return t && keptMad68Stock(unb64(t)) ? { from: "MadLions" } : null; } catch { return null; }
  }
  if (has(K.stock(keyOf(vid ?? 0, pid ?? 0)))) return { from: "learned" };
  if (box === "devs" && vid === 0x373b) {
    return has(stockKey(1, pid)) || has(`soulhe-stock-file-${pid}`) ? { from: "MadLions" } : null;
  }
  if (box === "devs") return devId != null && has(stockKey(2, devId)) ? { from: "RongYuan" } : null;
  const one = { w669: "soulhe-w669-stock", nuphy: "soulhe-nuphy-stock", sonix: "soulhe-sonix-stock", nations: "soulhe-nations-chip", sparklink: "soulhe-sparklink-stock" }[box];
  if (one) return mine(json(one)) || (box === "sonix" && json(`${one}-${keyOf(vid ?? 0, pid ?? 0)}`)) ? { from: box } : null;
  if (box === "wooting") return json(`soulhe-wooting-saved-${(pid & ~0xf).toString(16)}`)?.plan ? { from: box } : null;
  return null;
}
