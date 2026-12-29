// Which ways can Soul go on this keyboard? Pure logic, no page: the wizard in
// app/addkb/ shows the answer, tests run it over every keyboard we know of.
//
// waysFor(facts) -> a ladder, best first. Every keyboard gets at least one
// entry; one nobody has heard of gets the whole ladder:
//   known     Soul HE already speaks this maker's updater
//   learn     the owner runs the maker's own updater once, Soul HE records it
//             and works out how it updates (app/learn/), proves it by putting
//             the stock firmware back, then installs. Case stays shut.
//   open      the case is opened once (the chip's own loader, or a debug probe)
//   settings  the maker's firmware stays; Soul HE changes its settings
//   never     why it can't be done, in one plain line
//
// facts, all optional: { vid, pid, name, chip, owed, collections,
//   devId        RongYuan model number, once the keyboard was asked
//   stock        { bytes } or { chip, encrypted }: a stock firmware file at hand
//   trace        a recording at hand (truthy)
//   learned      result of learn(): { ok, why, template } (this keyboard)
//   template     a saved or imported description of its updates
//   copy         a saved copy of the stock firmware (app/addkb/copies.mjs)
//   settingsApp  "yes" when a settings driver answers for it }
//
// A way: { id, kind, box, title, line, caseOpen, tested: "real" | "pretend",
//   needs: [ids of NEED], back: "saved" | "again" | "file" | "maker" | "oneway" | "none",
//   go (false = nothing to press, only told), open(host) }
// back "none" is only for ways that put no firmware on the keyboard.
import { identify } from "./devices.mjs";
import { ryPlatform } from "./ry_platforms.mjs";
import { ryModel } from "./ry_models.mjs";
import { fingerprint } from "./chipid.mjs";

// What the owner must have in hand, in plain words
export const NEED = {
  cable: "The USB cable",
  updater: "The maker's own updater or web page",
  stock: "The maker's firmware file for this keyboard",
  case: "The case opened once",
  probe: "A small USB debug probe (a Raspberry Pi Pico works)",
  tick: "Your tick that you know the way back",
};

export const BADGE = {
  real: { text: "Tried on a real one", why: "Soul was put on a real one of these this way, and it works." },
  pretend: { text: "Not tried on a real one yet", why: "It works in our tests on a PC with a pretend keyboard. Nobody has done it on this one yet." },
};
export const BACK = {
  saved: "Your stock firmware is saved first, and one button puts it back.",
  again: "Your stock firmware is saved first. To put it back, you start the keyboard this same way again.",
  file: "The maker's firmware file you pick is your way back. To put it on, you start the keyboard this same way again.",
  maker: "The maker's own updater can put the stock firmware back.",
  oneway: "There is no way back to the stock firmware. Soul HE asks you to agree first.",
  none: "Nothing on the keyboard is replaced.",
};

const RAZER = 0x1532;
// The keyboards Soul has really run on, each with the route that was used.
const X68_HE = new Set([2270, 2472, 2902]);
const isX68 = (f) => X68_HE.has(f.devId) || (f.devId == null && /^attack\s?shark\s+x68\s?he$/i.test(String(f.name || "").trim()));

// Chips Soul has a build for, and what opening the case means on each
const CHIPS = [
  ["at32", /AT32F40[25]|Artery AT32(?!F43)|Artery \(|RY5088/i, "loader"],
  ["apm32", /APM32F405|STM32F405|DUCKBREAD/i, "probe"],
  ["ch32v", /CH32V|WCH RISC-V/i, "stockloader"],
  ["hpm", /HPM5\d|HPMicro/i, "loader"],
  ["m480", /M48[04]|Nuvoton M4/i, "probe"],
  ["n32", /N32H4|N32G4/i, "probe"],
  ["gd32", /GD32F(30|4)/i, "probe"],
  ["stm32f4", /STM32F401/i, "probe"],
  ["ch58x", /CH58\d|RY6602|ry6609/i, null],
  ["sonix", /SN34F2|SN32F2|Sonix/i, null],
];
export const chipOf = (text) => CHIPS.find(([, re]) => re.test(text || ""))?.[0] || null;
// The exact part, for making Soul fit it: only when it is said outright, never a guess
export function partOf(text) {
  const t = text || "";
  if (/not known|probabl|likely|guess|maybe|best fit|varies|not checked/i.test(t)) return "";
  const m = /AT32F40[25]|RY5088|APM32F4\d\d|STM32F4\d\d|CH32V30\d|HPM5[36]\d\d|M48[04]\w*|N32H4\d\d|GD32F\d{3}/i.exec(t)?.[0].toLowerCase() || "";
  return m === "ry5088" || m === "at32f402" ? "at32f405" : m;
}
const openKind = (chip) => CHIPS.find(([id]) => id === chip)?.[2];

// Why nothing can go on, or null. text: chip and what is owed; note only for
// rows marked "no" (elsewhere notes talk about other boards too).
const NO = [
  ["encrypted", /encrypt(?!ed\) program)/i, "The maker scrambles its firmware updates, so nobody else's firmware can go on."],
  ["signed", /(?<!not |isn't |aren't |un)\bsigned\b|certificate/i, "The keyboard only takes firmware signed by its maker."],
  ["8bit", /8-bit|\bAVR\b|8051/i, "Its chip is too small for Soul, which needs a 32-bit chip."],
  ["multi", /multi-?chip|multi-?mcu|several chips|two chips|two ST |two-?MCU|helper chip|key[- ]read(?:er|ing) chip|key reader|BITYUAN|GTECH|\+ ?2x |radio chip \+/i, "Several chips share the work inside, and Soul runs on one chip only."],
  ["noway", /no way back|read-?(?:out )?protect/i, "Its chip is locked, so the stock firmware would be lost for good."],
  ["nothall", /not Hall/i, "Its keys don't use Hall effect sensors, so Soul can't read them."],
];
const NO_PORT = /LPC55|Nordic|nRF5|YiChip|\bYC\d{3,4}|PAN10\d\d|RY72|STM32L4|STM32F103|newer WCH|two programs/i;
const NO_PORT_LINE = "Soul has no version for the chip inside this keyboard yet.";
const RAZER_LINE = "Razer keyboards can break for good from a wrong command, so Soul HE never sends them anything.";

export function blocker({ vid, chip = "", owed = "", note = "", status = "" } = {}) {
  if (vid === RAZER) return { code: "razer", line: RAZER_LINE };
  const text = `${chip} ; ${owed}`;
  // A keyboard its maker says nothing about is not proven locked: a recording tells
  const guess = /treat it as locked/i.test(note);
  const all = status === "no" && !guess ? `${text} ; ${note}` : text;
  // Its chip first: "YiChip, not possible" is about the chip, whatever the note adds
  if (NO_PORT.test(chip) && !chipOf(chip) && !NO.slice(0, 5).some(([, re]) => re.test(all))) return { code: "noport", line: NO_PORT_LINE };
  for (const [code, re, line] of NO) if (re.test(all)) return { code, line };
  if (NO_PORT.test(chip) && !chipOf(chip)) return { code: "noport", line: NO_PORT_LINE };
  if (/two programs|newer WCH/i.test(chip)) return { code: "noport", line: NO_PORT_LINE };
  return null;
}

// Known updaters: what a row in app/devices.mjs says -> the box that does it
const KNOWN = [
  { box: "wooting", on: (r) => r.wooting, maker: "Wooting", back: "maker", needs: ["cable", "tick"] },
  { box: "nuphy", on: (r) => r.nuphy, maker: "NuPhy", back: "maker", needs: ["cable", "tick"] },
  { box: "w669", on: (r) => r.w669, maker: "the maker", back: "saved", needs: ["cable", "stock", "tick"] },
  { box: "sonix", on: (r) => r.sonix, maker: "the maker", back: "saved", needs: ["cable", "stock"] },
  { box: "nations", on: (r) => r.nations, maker: "the maker", back: "saved", needs: ["cable"] },
  { box: "sparklink", on: (r) => r.sparklink, maker: "SparkLink", back: "saved", needs: ["cable", "stock"] },
  { box: "keychron", on: (r) => r.keychron, maker: "the chip", back: "again", needs: ["cable"] },
];
const INSTALLS = new Set(["ready", "family", "casefree", "beta", "romdfu"]);

const way = (o) => ({
  caseOpen: false, tested: "pretend", needs: ["cable"], back: "saved", go: true, ...o,
  open(host) { return host?.open?.(this); },
});

function knownWay(row, f) {
  if (!row || !INSTALLS.has(row.status)) return null;
  const k = KNOWN.find((x) => x.on(row));
  if (row.box) return way({ id: `known-${row.box}`, kind: "known", box: row.box, title: "Use the maker's own updater", line: "Soul HE already knows how this keyboard updates.", needs: row.needs || ["cable", "stock"], back: row.back || "saved" });
  if (k?.box === "keychron") return way({ id: "known-keychron", kind: "known", box: k.box, title: "Use the chip's own update mode", line: "Plug it in with a button held. The whole chip is saved first.", needs: k.needs, back: k.back });
  if (k?.box === "sonix") return way({ id: "known-sonix", kind: "known", box: k.box, title: "Add Soul to the maker's firmware", line: "Soul's extra features go on top of the firmware it has now.", needs: k.needs });
  if (k) return way({ id: `known-${k.box}`, kind: "known", box: k.box, title: k.maker === "the maker" ? "Use the maker's own updater" : `Use ${k.maker}'s own updater`, line: "Soul HE already knows how this keyboard updates.", needs: k.needs, back: k.back });
  const ry = row.vid !== 0x373b;
  const real = row.pid === 0x105c || row.pid === 0x10f6 || (ry && isX68(f));
  return way({
    id: ry ? "known-rongyuan" : "known-madlions", kind: "known", box: "devs", tested: real ? "real" : "pretend",
    title: ry ? "Use RongYuan's own updater" : row.brand === "ATK" ? "Use ATK's own updater" : "Use MadLions' own updater",
    line: ry ? "Soul HE asks the keyboard which model it is, then does the rest." : row.status === "family" ? "Soul is built for your keyboard from its own stock firmware." : "Soul HE already knows how this keyboard updates.",
    needs: row.status === "family" && row.brand ? ["cable", "stock"] : ["cable"], back: row.status === "ready" ? "maker" : "saved",
  });
}

function learnWay(f, { updating } = {}) {
  const o = { id: "learn", kind: "learn", box: "learn", needs: ["cable", "updater"] };
  if (f.learned && f.learned.ok === false)
    return way({ ...o, title: "Try another recording", line: "The last recording was not enough. A fresh one may be.", refused: f.learned.why || "" });
  if (f.learned?.ok || (f.template && f.copy)) return way({ ...o, id: "learned", title: "Carry on where you left off", line: "Soul HE worked out how this keyboard updates.", needs: ["cable"] });
  if (f.template) return way({ ...o, id: "learned", title: "Use what another owner learned", line: "No recording needed. You only need the maker's firmware file.", needs: ["cable", "stock"] });
  if (f.trace) return way({ ...o, title: "Learn from your recording", line: "You already have a recording. Soul HE reads it now.", needs: ["cable"] });
  if (updating) return way({ ...o, title: "Watch the maker's updater once", line: "It is waiting for its firmware. Let the maker's updater finish while Soul HE watches." });
  return way({ ...o, title: "Watch the maker's updater once", line: "Run the maker's updater one time. Soul HE watches and learns how it works." });
}

function openWay(chip) {
  const kind = chip ? openKind(chip) : "unknown";
  if (kind == null) return null;
  const o = { kind: "open", caseOpen: true, back: "again" };
  if (chip === "at32") return way({ ...o, id: "open-at32", box: "at32", title: "Open the case once", line: "Touch one pad while plugging in. The whole chip is saved first.", needs: ["cable", "case"] });
  if (kind === "loader") return way({ ...o, id: "open-loader", box: "opencase", title: "Open the case once", line: "The chip has its own way in. The whole chip is saved first.", needs: ["cable", "case"] });
  if (kind === "stockloader") return way({ ...o, id: "open-loader", box: "opencase", title: "Open the case once", line: "The chip has its own way in. You need the maker's full firmware file first.", needs: ["cable", "case", "stock"], back: "file" });
  if (chip === "m480") return way({ ...o, id: "open-loader", box: "opencase", title: "Open the case once", line: "A small probe saves the whole chip first, then installs.", needs: ["cable", "case", "probe"] });
  return way({ ...o, id: "open-probe", box: "probe", title: "Open the case once", line: "A small probe reads the chip, saves all of it, and says if Soul fits.", needs: ["cable", "case", "probe"] });
}

function settingsWay(row, f) {
  if (row?.stockcfg || f.settingsApp === "yes")
    return way({ id: "settings", kind: "settings", box: "stockcfg", title: "Keep its firmware, change its settings", line: "Rapid Trigger, press depth and more. Nothing is installed.", back: "none" });
  return null;
}
const neverWay = (line, id = "never") => way({ id, kind: "never", box: null, title: id === "never" ? "Soul can't go on this keyboard" : "If none of these work", line, needs: [], back: "none", go: false });

export function waysFor(facts = {}) {
  const f = { ...facts };
  const row = f.vid != null && f.pid != null ? identify(f.vid, f.pid) : null;
  if (row?.kind === "soul")
    return [way({ id: "soul", kind: "known", box: "soul", title: "Soul is on this keyboard", line: "Check your keys, or put the stock firmware back.", back: "saved" })];
  // What the chip is: what the keyboard or its own file says beats the list
  const plat = f.devId != null ? ryPlatform(f.devId) : null;
  let encrypted = !!f.stock?.encrypted, fileChip = f.stock?.chip || "";
  if (f.stock?.bytes?.length && !fileChip) {
    const r = fingerprint(f.stock.bytes, { name: f.stock.name || "" });
    encrypted ||= r.arch === "encrypted";
    fileChip = r.arch === "8051" ? "8-bit 8051" : r.familyText && r.confidence !== "low" ? r.familyText : "";
  }
  const chipText = plat?.chip || f.chip || (chipOf(fileChip) || /8-bit/.test(fileChip) ? fileChip : "") || row?.chip || fileChip || "";
  const chip = chipOf(chipText);
  const settings = settingsWay(row, f);
  const stop = blocker({ vid: f.vid, chip: chipText, owed: f.owed || "", note: row?.note || "", status: row?.status || "" })
    || (encrypted && !(row && INSTALLS.has(row.status)) ? { code: "encrypted", line: NO[0][2] } : null);
  if (stop) return [neverWay(stop.line), ...(settings ? [settings] : [])].sort((a, b) => (a.kind === "settings" ? -1 : 0) - (b.kind === "settings" ? -1 : 0));

  const out = [];
  const updating = !!row?.updater || row?.kind === "updater";
  // A RongYuan board that says it is not an Artery one: its own updater box has nothing for it
  // ... and neither has one that names a model nobody has on a list
  const isRy = row && !row.updater && (row.ryCheck || (row.casefree && row.vid === 0x3151));
  const known = (plat && !plat.at32) || (isRy && f.devId != null && !plat) ? null : row && chip && chip !== chipOf(row.chip) && row.status === "casefree" && !row.w669 && !row.nuphy ? null : knownWay(row, f);
  // A RongYuan board under its brand's own USB ID, with no stock copy on RongYuan's
  // server or on this PC: the case shut way waits for a copy, so it goes last
  const later = known && isRy && row.ryCheck && plat && !f.copy && !ryModel(f.devId)?.cloud;
  if (known && !later) out.push(known);
  if (row?.sonix && !known) out.push(way({ id: "sonix-keep", kind: "known", box: "sonix", title: "Keep its stock file safe", line: "Soul features for it are still to come. They start from this file.", needs: ["cable", "stock"], installs: false }));
  // The chip itself is waiting in its built-in loader: nothing of the maker's is running
  const inRom = updating && /built-in|own ROM|ISP loader/i.test(row.name);
  // MelGeek's updater turns down any file but MelGeek's own
  const closed = /only takes [^.]*own files/i.test(row?.note || "");
  const canLearn = !inRom && !closed && !row?.keychron && !row?.sonix && chip !== "sonix";
  if (canLearn && !later) out.push(learnWay(f, { updating: updating && !known }));
  const open = openWay(chip);
  if (open && !(row && ["wooting", "keychron", "nuphy", "sonix"].some((k) => row[k]))) out.push(open);
  if (later) out.push(learnWay(f), { ...known, needs: ["cable", "stock"], line: "The case can stay shut once you have a whole stock copy of this model. An owner who opened theirs can save one." });
  if (settings) out.push(settings);
  // A recording that said no goes under the ways still untried
  if (f.learned?.ok === false) out.sort((a, b) => (a.refused != null) - (b.refused != null));
  if (!known) {
    if (!settings) out.push(way({ id: "settings-none", kind: "settings", box: null, title: "Keep it as it is", line: "Soul HE can't change this keyboard's settings yet. The maker's app still can.", back: "none", needs: [], go: false }));
    out.push(neverWay("Some makers lock their keyboards. If so, Soul HE says it plainly and changes nothing.", "why-not"));
  }
  return out;
}

// The one to show big: the first that does something
export const bestWay = (ways) => ways.find((w) => w.go && w.kind !== "settings") || ways.find((w) => w.go) || ways[0];

const hex4 = (v) => v.toString(16).toUpperCase().padStart(4, "0");
// "What I found", for step 1. usbName: the name the keyboard gives itself
export function describe(f = {}) {
  const row = f.vid != null && f.pid != null ? identify(f.vid, f.pid) : null;
  const plat = f.devId != null ? ryPlatform(f.devId) : null;
  const listed = !!row && !(row.kind === "other" && !row.pids) && row.kind !== "unknown";
  const pretty = (t) => String(t || "").replace(/^MADLIONS/, "MadLions");
  const usb = String(f.name || "").trim();
  const long = pretty(row?.name);
  const name = plat ? `${plat.brand} ${plat.name}` : listed && long.length <= 46 ? long : usb || (long.length > 46 ? long.replace(/\s*\(.*$/, "").slice(0, 46) : long) || "Your keyboard";
  const chipText = plat?.chip || f.chip || row?.chip || "";
  return {
    name, known: listed || !!plat, updating: !!row?.updater || row?.kind === "updater", soul: row?.kind === "soul",
    usb: f.vid != null ? `${hex4(f.vid)}:${hex4(f.pid ?? 0)}` : "",
    chip: chipOf(chipText) || /known|checked|published|public/i.test(chipText) === false ? chipText.replace(/\s*\(.*$/, "").slice(0, 40) : "",
    line: row?.kind === "soul" ? "Soul is already on it." : row?.updater || row?.kind === "updater" ? "It is waiting in its update mode." : f.template ? "Soul HE already learned how this keyboard updates." : listed || plat ? "Soul HE knows this keyboard." : "Soul HE has not seen this keyboard before. That is fine.",
  };
}
