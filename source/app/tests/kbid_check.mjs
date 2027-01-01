// app/kbid.mjs: chip IDs, keyboard ids, the PC's list of keyboards, and the
// pretend keyboard's GET_SERIAL (protocol.mjs + fake.mjs).
// usage: node kbid_check.mjs
import { cleanSerial, identityOf, modelKey, layoutOf, createRegistry, kbKey, shortId } from "../kbid.mjs";
import { Keyboard } from "../protocol.mjs";
import { fakeKeyboard } from "../fake.mjs";
import { BOARD } from "../board.js";

let fails = 0;
const ok = (c, m) => { console.log((c ? "ok   " : "FAIL ") + m); if (!c) fails++; };
const mem = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), m }; };

ok(cleanSerial("3a0021001a4b5735312e3031\0\0") === "3A0021001A4B5735312E3031", "chip ID: trailing zero bytes dropped, upper case");
ok(["", "000000000000000000000000", "FFFFFFFFFFFFFFFFFFFFFFFF", "not hex at all!", "12AB"].every((s) => cleanSerial(s) === ""), "blank, all-0, all-F, non-hex and short IDs are no use");

ok(modelKey({ at32: true }) === "at32" && modelKey({ boardBlock: true }) === "v1" && modelKey({}) === "soul68", "model from Soul INFO");
ok(modelKey({ boardId: 5 }) === "instant" && modelKey({ numKeys: 68 }) === "soul68" && modelKey({ numKeys: 80 }) === "soul-80", "Instant, Soul 68 HE, and another key count are not all soul68");
const a = identityOf({ serial: "3A0021001A4B5735312E3031", model: "soul68" });
const b = identityOf({ serial: "3A0021001A4B5735312E3999", model: "soul68" });
const x = identityOf({ serial: "3A0021001A4B5735312E3031", model: "at32" });
ok(a.id === "soul68-3A0021001A4B5735312E3031" && a.via === "chip" && shortId(a) === "3031", "id from the chip: " + a.id);
ok(a.id !== b.id && a.id !== x.id, "two chips, or two firmware families, are two keyboards");

const at32Board = { numKeys: 68, defaultKeymap: [[...BOARD.defaultKeymap[0]].reverse()] };
const l1 = layoutOf(BOARD), l2 = layoutOf(at32Board);
ok(/^[0-9a-f]{8}$/.test(l1) && l1 !== l2 && l1 === layoutOf(JSON.parse(JSON.stringify(BOARD))), "key order: same board same value, another order another");
const f1 = identityOf({ serial: "", model: "soul68", layout: l1 }), f2 = identityOf({ serial: "", model: "at32", layout: l2 });
ok(f1.via === "model" && /^soul68-fp[0-9a-f]{8}$/.test(f1.id) && f1.id !== f2.id && f1.id === identityOf({ serial: null, model: "soul68", layout: l1 }).id,
  "no chip ID: an id from model and key order (stable, models apart)");

const st = mem(), reg = createRegistry(st);
let r = reg.remember(a, "Soul 68 HE", "soul68");
ok(r.previous === null && !r.known, "first keyboard: nothing before it");
r = reg.remember(a, "Soul 68 HE", "soul68");
ok(r.previous === null && r.known, "same keyboard again: not 'different'");
r = reg.remember(x, "Attack Shark X68 HE", "at32");
ok(r.previous?.id === a.id && r.previous.name === "Soul 68 HE", "another keyboard: the one before is named");
ok(reg.read().last === x.id && Object.keys(reg.read().boards).length === 2, "the PC's list: two keyboards, the last one used");
reg.set(a.id, "watch", { on: true });
ok(reg.get(a.id, "watch").on === true && reg.get(x.id, "watch") === null && st.getItem(kbKey(a.id, "watch")) !== null, "each keyboard's own saved data, under its id");
{
  const full = { getItem: () => null, setItem: () => { throw new Error("full"); }, removeItem() {} };
  const bad = createRegistry(full);
  const miss = bad.remember(a, "Soul 68 HE", "soul68");
  ok(miss.saved === false && miss.known === false, "a full store: remember reports that the list was not saved");
  ok(bad.set(a.id, "watch", { on: true }) === false, "a full store: per-keyboard set still returns false");
}

const kb = new Keyboard(fakeKeyboard({ serial: "3A0021001A4B5735312E3031" }));
ok((await kb.serial()) === "3A0021001A4B5735312E3031", "GET_SERIAL (command 14) on the pretend keyboard");
const old = new Keyboard(fakeKeyboard({ serial: null }));
ok(await old.serial().then(() => false, () => true), "firmware without GET_SERIAL refuses it (the page falls back to the model)");

console.log(fails ? `${fails} FAILED` : "all ok");
process.exit(fails ? 1 : 0);
