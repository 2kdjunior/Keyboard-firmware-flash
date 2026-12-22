// The key finder knows how many keys the running Soul build really holds
// (app/at32finder.mjs keyLimitOf / keyLimit). INFO byte 5 always says 110
// (the wiring block's room), but Soul CH32V on a 64 KB RAM chip is built with
// libhmk NUM_KEYS 88, which SOUL_INFO byte 6 reports. Keys past it would be
// saved and then do nothing, so the finder warns and refuses past it.
// Run: node app/tests/keylimit_check.mjs
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { At32Finder, FinderError, keyLimitOf, keyLimitText } from "../at32finder.mjs";
import { SA, CMD } from "../at32block.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
let fails = 0, n = 0;
const ok = (c, m) => { n++; console.log(`${c ? "ok  " : "FAIL"} ${m}`); if (!c) fails++; };

// a pretend Soul keyboard: INFO (Soul AT32 command set) + libhmk SOUL_INFO
function kb({ maxKeys = 110, numKeys = 110, magic = "SOUL", soulInfo = true } = {}) {
  const k = {
    calls: [],
    async cmd(id) {
      this.calls.push(id);
      const r = new Uint8Array(64);
      r[0] = id;
      if (id === CMD.INFO) { r[1] = 7; r[2] = 0; r[5] = maxKeys; r[6] = 0; }
      return r;
    },
  };
  if (soulInfo) k.soulInfo = async () => ({ magic, numKeys, numProfiles: 2 });
  return k;
}
const keys = (count) => Array.from({ length: count }, (_, i) => ({ site: i, delta: 400, code: 4, fn: 1, pos: [i * 4, 4, 0] }));

// keyLimitOf
ok(keyLimitOf(110, 88) === 88, "INFO 110, libhmk 88 -> 88 (Soul CH32V 64 KB)");
ok(keyLimitOf(110, 110) === 110 && keyLimitOf(110, 0) === 110 && keyLimitOf(110, undefined) === 110, "110 / unknown libhmk -> 110");
ok(keyLimitOf(110, 84) === 84, "NuPhy build (84 key slots) -> 84");
ok(keyLimitOf(0, 88) === 88 && keyLimitOf(255, 0) === 110, "a missing or out-of-range INFO value falls back to the block's 110");
ok(keyLimitOf(88, 110) === 88, "a future INFO that already says 88 is kept");
ok(keyLimitText(110) === "" && /at most 88 keys/.test(keyLimitText(88)), "warning words only when the build holds fewer keys");

// the finder reads it from the keyboard
{
  const f = new At32Finder(kb({ numKeys: 88 }));
  ok((await f.keyLimit()) === 88, "finder: Soul CH32V 64 KB build -> 88");
  const calls = f.kb.calls.length;
  ok((await f.keyLimit()) === 88 && f.kb.calls.length === calls, "finder: read once, then kept");
  let e = null;
  try { f.buildBlock(keys(89), { name: "x" }); } catch (x) { e = x; }
  ok(e instanceof FinderError && /holds at most 88/.test(e.message) && /Nothing was written/.test(e.message), "finder: 89 keys on an 88-key build are refused before anything is written");
  e = null;
  try { f.buildBlock(keys(111), { name: "x" }); } catch (x) { e = x; }
  ok(e instanceof FinderError && /More than 110/.test(e.message), "finder: more than the block's 110 is still refused as before");
}
{
  const f = new At32Finder(kb({ numKeys: 110 }));
  ok((await f.keyLimit()) === 110, "finder: Soul AT32 / CH32V 96 KB / HPM / M480 builds -> 110");
  let e = null;
  try { f.buildBlock(keys(89), { name: "x" }); } catch (x) { e = x; }
  ok(!(e && /holds at most/.test(e.message)), "finder: 89 keys pass the limit on a 110-key build");
}
{
  const f = new At32Finder(kb({ soulInfo: false }));
  ok((await f.keyLimit()) === 110, "finder: a keyboard object without SOUL_INFO -> INFO's 110");
  const g = new At32Finder(kb({ numKeys: 88, magic: "XXXX" }));
  ok((await g.keyLimit()) === 110, "finder: a SOUL_INFO reply without the SOUL magic is not trusted");
  const h = new At32Finder({ ...kb({ numKeys: 88 }), soulInfo: async () => { throw new Error("timeout"); } });
  ok((await h.keyLimit()) === 110, "finder: a SOUL_INFO that fails does not stop the finder");
}

// the builds really are what the finder expects (keyboard.json num_keys)
for (const [k, want] of [["soul-ch32v", 88], ["soul-ch32v-xsyd", 88], ["soul-ch32v-mchose", 88], ["soul-ch32v-96k", 110], ["soul-at32", 110], ["soul-hpm", 110], ["soul-m480", 110]]) {
  const j = JSON.parse(readFileSync(path.join(root, "fw/keyboards", k, "keyboard.json"), "utf8"));
  ok(j.keyboard.num_keys === want && keyLimitOf(SA.MAX_KEYS, j.keyboard.num_keys) === want, `${k}: num_keys ${j.keyboard.num_keys} -> finder limit ${want}`);
}

// the finder screen uses it
{
  const ui = readFileSync(path.join(root, "app/at32ui.mjs"), "utf8");
  ok(/finder\.keyLimit\(\)/.test(ui) && /keyLimitText\(info\.keyLimit/.test(ui) && /fs\.keys\.length >= limit/.test(ui), "finder screen: reads the limit, shows the warning and stops taking keys at it");
}

console.log(fails ? `\n${fails} of ${n} FAILED` : `\nall ${n} key limit checks passed`);
process.exit(fails ? 1 : 0);
