// app/kbid.mjs: chip IDs, keyboard ids, the PC's list of keyboards, and the
// pretend keyboard's GET_SERIAL (protocol.mjs + fake.mjs).
// usage: node kbid_check.mjs
import { cleanSerial, identityOf, modelKey, layoutOf, createRegistry, kbKey, shortId, REGISTRY } from "../kbid.mjs";
import { Keyboard } from "../protocol.mjs";
import { fakeKeyboard } from "../fake.mjs";
import { BOARD } from "../board.js";

let fails = 0;
const ok = (c, m) => { console.log((c ? "ok   " : "FAIL ") + m); if (!c) fails++; };
const mem = () => {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: (k) => m.delete(k),
    get length() { return m.size; },
    key: (i) => [...m.keys()][i] ?? null,
    m,
  };
};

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
{
  const serial = "3A0021001A4B5735312E3080";
  const named = modelKey({ numKeys: 80 });
  const kept = identityOf({ serial, model: named });
  const old = identityOf({ serial, model: "soul68" });
  ok(named === "soul-80" && kept.id === old.id && kept.id === `soul68-${serial}`,
    "an 80-key board keeps the soul68 id its saved records use: " + kept.id);
  const keptFp = identityOf({ serial: "", model: named, layout: l1 });
  ok(keptFp.id === identityOf({ serial: "", model: "soul68", layout: l1 }).id,
    "no chip ID: an 80-key board keeps the soul68 fingerprint id");
  const st80 = mem(), reg80 = createRegistry(st80);
  reg80.remember(old, "80-key board", "soul68");
  reg80.set(old.id, "watch", { on: true, rules: ["cs2.exe"] });
  st80.setItem(kbKey(old.id, "winlock-auto"), "cs2.exe");
  st80.setItem(`soul-blind:${old.id}`, JSON.stringify({ home: 0 }));
  st80.setItem("soulhe-keep-rate", JSON.stringify([old.id]));
  let again = reg80.remember(kept, "80-key board", named);
  ok(again.known && again.previous === null && reg80.get(kept.id, "watch")?.on === true,
    "the same 80-key board is known, and its saved rules are still under that id");
  ok(st80.getItem(kbKey(kept.id, "winlock-auto")) === "cs2.exe" && JSON.parse(st80.getItem("soulhe-keep-rate")).includes(kept.id),
    "Windows-key lock and the kept polling rate stay with that keyboard");

  // A copy that already wrote soul-80-<serial> is moved back onto soul68-<serial>
  const moved = "soul-80-" + serial;
  const stNew = mem(), regNew = createRegistry(stNew);
  stNew.setItem(REGISTRY, JSON.stringify({ last: moved, boards: { [moved]: { name: "80-key board", model: "soul-80", via: "chip", first: "2026-01-01T00:00:00.000Z", seen: "2026-01-01T00:00:00.000Z" } } }));
  stNew.setItem(kbKey(moved, "watch"), JSON.stringify({ on: true, rules: ["valorant.exe"] }));
  stNew.setItem(`soul-blind:${moved}`, JSON.stringify({ home: 1 }));
  stNew.setItem("soulhe-keep-rate", JSON.stringify([moved]));
  stNew.setItem("soulhe-madlions-settings", JSON.stringify({ pid: 1, kb: moved, not: moved }));
  again = regNew.remember(kept, "80-key board", named);
  ok(again.known && again.previous === null && regNew.read().boards[kept.id] && !regNew.read().boards[moved],
    "a soul-80 id already saved is the same keyboard, not a new one");
  ok(regNew.get(kept.id, "watch")?.rules?.[0] === "valorant.exe" && stNew.getItem(kbKey(moved, "watch")) === null,
    "its Switch by game rules move back to the soul68 id");
  ok(stNew.getItem(`soul-blind:${kept.id}`) && !stNew.getItem(`soul-blind:${moved}`)
    && JSON.parse(stNew.getItem("soulhe-keep-rate")).includes(kept.id)
    && JSON.parse(stNew.getItem("soulhe-madlions-settings")).kb === kept.id,
    "blind-test, polling rate and MadLions records move with it");
  const other = identityOf({ serial: "3A0021001A4B5735312E3999", model: named });
  again = regNew.remember(other, "another 80-key board", named);
  ok(!again.known && again.previous?.id === kept.id, "another chip is still a new keyboard");

  // Older soul68 records, then newer settings saved under the interim soul-80 id
  const stBoth = mem(), regBoth = createRegistry(stBoth);
  stBoth.setItem(REGISTRY, JSON.stringify({ last: moved, boards: {
    [kept.id]: { name: "80-key board", model: "soul68", via: "chip", first: "2026-01-01T00:00:00.000Z", seen: "2026-01-01T00:00:00.000Z" },
    [moved]: { name: "80-key board", model: "soul-80", via: "chip", first: "2026-06-01T00:00:00.000Z", seen: "2026-06-01T00:00:00.000Z" },
  } }));
  stBoth.setItem(kbKey(kept.id, "watch"), JSON.stringify({ on: true, rules: ["old.exe"] }));
  stBoth.setItem(kbKey(moved, "watch"), JSON.stringify({ on: true, rules: ["new.exe"] }));
  stBoth.setItem(kbKey(kept.id, "winlock-auto"), "old.exe");
  stBoth.setItem(kbKey(moved, "winlock-auto"), "new.exe");
  stBoth.setItem(`soul-blind:${kept.id}`, JSON.stringify({ home: 0 }));
  stBoth.setItem(`soul-blind:${moved}`, JSON.stringify({ home: 2 }));
  again = regBoth.remember(kept, "80-key board", named);
  ok(again.known && regBoth.get(kept.id, "watch")?.rules?.[0] === "new.exe" && stBoth.getItem(kbKey(moved, "watch")) === null,
    "newer Switch by game rules from the interim id replace the older soul68 rules");
  ok(stBoth.getItem(kbKey(kept.id, "winlock-auto")) === "new.exe" && stBoth.getItem(kbKey(moved, "winlock-auto")) === null,
    "the Windows-key lock last saved under the interim id is kept");
  ok(JSON.parse(stBoth.getItem(`soul-blind:${kept.id}`)).home === 2 && stBoth.getItem(`soul-blind:${moved}`) === null,
    "the blind-test record last saved under the interim id is kept");

  // The move onto soul68 fails, then the page saves again under soul68
  const stFail = mem();
  stFail.setItem(REGISTRY, JSON.stringify({ last: moved, boards: {
    [kept.id]: { name: "80-key board", model: "soul68", via: "chip", first: "2026-01-01T00:00:00.000Z", seen: "2026-01-01T00:00:00.000Z" },
    [moved]: { name: "80-key board", model: "soul-80", via: "chip", first: "2026-06-01T00:00:00.000Z", seen: "2026-06-01T00:00:00.000Z" },
  } }));
  stFail.setItem(kbKey(kept.id, "watch"), JSON.stringify({ on: true, rules: ["old.exe"] }));
  stFail.setItem(kbKey(moved, "watch"), JSON.stringify({ on: true, rules: ["interim.exe"] }));
  let block = kbKey(kept.id, "watch");
  const rawSet = stFail.setItem;
  stFail.setItem = (k, v) => { if (k === block) throw new Error("full"); rawSet(k, v); };
  const regFail = createRegistry(stFail);
  regFail.remember(kept, "80-key board", named);
  ok(stFail.getItem(kbKey(moved, "watch")) !== null && JSON.parse(stFail.getItem(kbKey(kept.id, "watch"))).rules[0] === "old.exe",
    "a failed move leaves the interim rules and the older soul68 rules");
  block = "";
  stFail.setItem(kbKey(kept.id, "watch"), JSON.stringify({ on: true, rules: ["later.exe"] }));
  regFail.remember(kept, "80-key board", named);
  ok(JSON.parse(stFail.getItem(kbKey(kept.id, "watch"))).rules[0] === "later.exe" && stFail.getItem(kbKey(moved, "watch")) === null,
    "a soul68 save after the failed move is kept, and the older interim rules are not put back");

  // The same failed move, with no later soul68 save: the interim rules still move
  const stRetry = mem();
  stRetry.setItem(REGISTRY, JSON.stringify({ last: moved, boards: {
    [kept.id]: { name: "80-key board", model: "soul68", via: "chip", first: "2026-01-01T00:00:00.000Z", seen: "2026-01-01T00:00:00.000Z" },
    [moved]: { name: "80-key board", model: "soul-80", via: "chip", first: "2026-06-01T00:00:00.000Z", seen: "2026-06-01T00:00:00.000Z" },
  } }));
  stRetry.setItem(kbKey(kept.id, "watch"), JSON.stringify({ on: true, rules: ["old.exe"] }));
  stRetry.setItem(kbKey(moved, "watch"), JSON.stringify({ on: true, rules: ["interim.exe"] }));
  let blockRetry = kbKey(kept.id, "watch");
  const rawRetry = stRetry.setItem;
  stRetry.setItem = (k, v) => { if (k === blockRetry) throw new Error("full"); rawRetry(k, v); };
  const regRetry = createRegistry(stRetry);
  regRetry.remember(kept, "80-key board", named);
  blockRetry = "";
  regRetry.remember(kept, "80-key board", named);
  ok(JSON.parse(stRetry.getItem(kbKey(kept.id, "watch"))).rules[0] === "interim.exe" && stRetry.getItem(kbKey(moved, "watch")) === null,
    "with no later soul68 save, the next connect still moves the interim rules");

  // Connect cleanup can remove the old soul68 key. That is not a later save.
  const stClean = mem();
  stClean.setItem(REGISTRY, JSON.stringify({ last: moved, boards: {
    [kept.id]: { name: "80-key board", model: "soul68", via: "chip", first: "2026-01-01T00:00:00.000Z", seen: "2026-01-01T00:00:00.000Z" },
    [moved]: { name: "80-key board", model: "soul-80", via: "chip", first: "2026-06-01T00:00:00.000Z", seen: "2026-06-01T00:00:00.000Z" },
  } }));
  stClean.setItem(kbKey(kept.id, "winlock-auto"), "oldgame");
  stClean.setItem(kbKey(moved, "winlock-auto"), "newgame");
  stClean.setItem(`soul-blind:${kept.id}`, JSON.stringify({ home: 0 }));
  stClean.setItem(`soul-blind:${moved}`, JSON.stringify({ home: 2 }));
  let blockLock = kbKey(kept.id, "winlock-auto"), blockBlind = `soul-blind:${kept.id}`;
  const rawClean = stClean.setItem;
  stClean.setItem = (k, v) => { if (k === blockLock || k === blockBlind) throw new Error("full"); rawClean(k, v); };
  const regClean = createRegistry(stClean);
  regClean.remember(kept, "80-key board", named);
  blockLock = ""; blockBlind = "";
  stClean.removeItem(kbKey(kept.id, "winlock-auto"));
  stClean.removeItem(`soul-blind:${kept.id}`);
  regClean.remember(kept, "80-key board", named);
  ok(stClean.getItem(kbKey(kept.id, "winlock-auto")) === "newgame" && stClean.getItem(kbKey(moved, "winlock-auto")) === null,
    "removing the old Windows-key lock on connect still lets the interim lock move back");
  ok(JSON.parse(stClean.getItem(`soul-blind:${kept.id}`)).home === 2 && stClean.getItem(`soul-blind:${moved}`) === null,
    "removing the old blind-test record on connect still lets the interim record move back");

  // A full store cannot add a marker key. The note stays on the keyboard list.
  const stFull = mem();
  stFull.setItem(REGISTRY, JSON.stringify({ last: moved, boards: {
    [kept.id]: { name: "80-key board", model: "soul68", via: "chip", first: "2026-01-01T00:00:00.000Z", seen: "2026-01-01T00:00:00.000Z" },
    [moved]: { name: "80-key board", model: "soul-80", via: "chip", first: "2026-06-01T00:00:00.000Z", seen: "2026-06-01T00:00:00.000Z" },
  } }));
  stFull.setItem(kbKey(kept.id, "watch"), JSON.stringify({ on: true, rules: ["old.exe"] }));
  stFull.setItem(kbKey(moved, "watch"), JSON.stringify({ on: true, rules: ["interim.exe"] }));
  let refuseNew = true;
  const rawFull = stFull.setItem;
  stFull.setItem = (k, v) => {
    if (refuseNew && (k === kbKey(kept.id, "watch") || !stFull.m.has(k))) throw new Error("full");
    rawFull(k, v);
  };
  const regFull = createRegistry(stFull);
  regFull.remember(kept, "80-key board", named);
  ok(stFull.getItem(kbKey(moved, "watch")) !== null && ![...stFull.m.keys()].some((k) => k.startsWith("soulhe-id-move-")),
    "a full store records the failed move without a new key");
  refuseNew = false;
  stFull.setItem(kbKey(kept.id, "watch"), JSON.stringify({ on: true, rules: ["later.exe"] }));
  regFull.remember(kept, "80-key board", named);
  ok(JSON.parse(stFull.getItem(kbKey(kept.id, "watch"))).rules[0] === "later.exe" && stFull.getItem(kbKey(moved, "watch")) === null,
    "after a full store, a later soul68 save is still kept");
}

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
