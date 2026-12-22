// Catalogue rows for RongYuan's WCH-chip boards and Soul CH58x (round 4,
// 2026-12-19; docs/CH58X.md, app/ry6602.mjs). Same row shape as
// app/routes_oddchips.mjs: {brand, model, devIds, vid, pid, chip, evidence,
// route, caseFree, status, owed}. RongYuan reuses USB product IDs across
// chips, so the dev_id (8F identify) names the model; vid / pid are the
// keyboard's normal USB IDs where known. Every row is "research": Soul
// CH58x has been built and checked in an emulator only, and
// app/ry6602.mjs refuses to send anything unless a test asks for research.
// devices.mjs carries 3151:5056 / 504C ("later") and the boot 3151:5057
// ("research"); app/tests/ry6602_check.mjs checks they agree with this file.

const RY = 0x3151;
const SF = "dniminenn/sharkfin devices.json (RongYuan catalogue platform)";
const TH80 = "tapir/epomaker-th80-v2-patches (chip marking photo, boot protocol, a patched firmware runs through the boot)";
const ROUTE = "RongYuan boot 3151:5057 (7F 55 AA 55 AA from the stock firmware, or Soul's leave command; BA C0 / 64-byte chunks / BA C2). No read-back: the maker's stock file first";
const OWED = "Soul CH58x run on a real CH584 board (clocks, USB driver, flash writing, safety net); one Hall-effect RY6602 board's wiring (key finder); the board's stock file from RongYuan's server";
const OWED_6609 = "the chip confirmed (a board photo or one stock file); a high-speed USB driver for the CH585 (USB2 block, not in TinyUSB); the boot's chip label";

export const ROUTES_RY6602 = [
  { brand: "Attack Shark", model: "K86 HE", devIds: [4094], vid: RY, pid: 0x5056, chip: "WCH CH584M (\"RY6602\")", evidence: `${SF}; Prog-Vinsu/k86-screen-config`, route: ROUTE, caseFree: false, status: "research", owed: OWED },
  { brand: "Attack Shark", model: "X85", devIds: [4039], vid: RY, pid: null, chip: "WCH CH584M (\"RY6602\")", evidence: SF, route: ROUTE, caseFree: false, status: "research", owed: OWED },
  { brand: "Attack Shark", model: "M86", devIds: [4012], vid: RY, pid: null, chip: "WCH CH584M (\"RY6602\")", evidence: SF, route: ROUTE, caseFree: false, status: "research", owed: OWED },
  { brand: "Attack Shark x AJAZZ", model: "AK029 V2", devIds: [4244], vid: RY, pid: null, chip: "WCH CH584M (\"RY6602\")", evidence: SF, route: ROUTE, caseFree: false, status: "research", owed: OWED },
  { brand: "Epomaker", model: "TH80 V2 (mechanical; the proof board)", devIds: [3573], vid: RY, pid: 0x5056, chip: "WCH CH584M (\"RY6602\")", evidence: TH80, route: ROUTE, caseFree: false, status: "research", owed: "not a Hall-effect board: Soul HE is of no use on it" },
  { brand: "COOLKILLER", model: "CK75SE", devIds: [3720], vid: RY, pid: null, chip: "WCH CH584M (\"RY6602\")", evidence: "its v1.07 image in the patches project (label CH584M 1KKB 1M at 0x5300)", route: ROUTE, caseFree: false, status: "research", owed: OWED },
  { brand: "Attack Shark", model: "R86 Ultra, R96 Pro / Ultra, X87 Ultra (ry6609)", devIds: [3477, 3774, 3788, 3438], vid: RY, pid: null, chip: "RongYuan ry6609: WCH CH585 [guess]", evidence: SF, route: "RongYuan boot [guess: same family]", caseFree: false, status: "research", owed: OWED_6609 },
  { brand: "Attack Shark", model: "X83 Pro / Air / Ultra (ry66xx)", devIds: [3870, 3908, 3920, 3991, 4412], vid: 0x39ab, pid: null, chip: "RY6602 or ry6609 (not known which)", evidence: SF, route: "as RY6602 or ry6609", caseFree: false, status: "research", owed: `which chip; then as RY6602 or ry6609` },
  { brand: "RongYuan", model: "update mode (\"USB Keyboard Boot\")", devIds: [], vid: RY, pid: 0x5057, chip: "WCH CH584M / CH585", evidence: TH80, route: ROUTE, caseFree: false, status: "research", owed: OWED },
];
