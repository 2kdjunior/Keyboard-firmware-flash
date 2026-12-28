// Which chip a RongYuan keyboard is built on, by its dev_id: the number the
// keyboard gives to GET_INFOR (0x8F). The USB product ID is NOT enough:
// RongYuan reuses the same IDs (3151:502D, 5029, 5030, ...) across its
// Artery AT32F405 board ("RY5088", Soul AT32 runs on it), YiChip boards,
// WCH chips sold as "ry6602" (CH584M) / "ry6609" and a Panchip board. Only "ry5088" can take
// Soul AT32.
//
// Sources (public, read 2026-12-16; research/any-keyboard-r2/
// attackshark-rongyuan.md section 5 and other-brands.md table A/B):
// dniminenn/sharkfin devices.json, dot-agi/ry5088-flasher
// ry5088_devices.json, PashOK7/HallJoy catalogs, echtzeit-solutions/
// monsgeek-akko-linux. Every model in app/ry_models.mjs is an RY5088 board
// too (that list is RY5088 only). [guess] marks a row the report marks as
// a guess.
import { ryModel } from "./ry_models.mjs";
import { RY_MORE_PLATFORMS, RY_MORE_ROWS } from "./ry_platforms_more.mjs";
import { RY_REGISTRY_ROWS } from "./stockcfg/ry_registry.mjs";

export const RY_PLATFORMS = {
  ry5088: { at32: true, chip: "Artery AT32F405 (RongYuan RY5088 board)" },
  yc500: { at32: false, chip: "YiChip YC500" },
  yc3121: { at32: false, chip: "YiChip YC3121" },
  yc3123: { at32: false, chip: "YiChip YC3123" },
  yichip: { at32: false, chip: "YiChip (YC3121 or YC3123)" },
  ry6602: { at32: false, chip: "WCH CH584M (marked RY6602)" },
  ry6609: { at32: false, chip: "ry6609 (most likely a WCH CH585)" },
  ry66xx: { at32: false, chip: "WCH CH584M (marked RY6602) or ry6609 (most likely a WCH CH585)" },
  notat32: { at32: false, chip: "YiChip, or a WCH CH584M (marked RY6602)" },
  pan1086: { at32: false, chip: "Panchip PAN1086" },
  nothall: { at32: false, chip: "Artery AT32F405 (a RongYuan RY5088 board that is not Hall effect)", why: "has mechanical or optical switches, not Hall effect ones, so Soul can't read its keys. Nothing will be sent to it." },
};
// Boards on RongYuan's RY5088 chip whose keys are not Hall effect: the same
// chip and updater, so only the model number tells. RongYuan's own registry
// says magneticSwitches false for the first four (three are named "_machine";
// the GV10M-8K is sold as a mechanical keyboard, danawa.com, 2026-12-27) and
// names 4032 "optical".
export const RY_NOT_HALL = new Set([2342, 2727, 2801, 2820, 4032]);

// [platform, brand, model, dev_ids...]
const ROWS = [
  // Attack Shark (attackshark-rongyuan.md section 5)
  ["ry5088", "Attack Shark", "X65 HE", 2268],
  ["yc500", "Attack Shark", "X65 HE (first version)", 1025],
  ["ry5088", "Attack Shark", "X68 HE", 2270, 2472, 2902],
  ["ry5088", "Attack Shark", "X68 HE BR", 3957],
  ["ry5088", "Attack Shark", "X68 HE V2", 4298],
  ["ry5088", "Attack Shark", "X68 MAX", 2755, 3796],
  ["ry5088", "Attack Shark", "X68 Pro HE", 2370, 2901],
  ["ry5088", "Attack Shark", "X68 Ultra", 2650, 2833],
  ["ry5088", "Attack Shark", "X65 Pro HE", 2308, 2938],
  ["ry5088", "Attack Shark", "X65 / X65 Ultra", 2942, 4328],
  ["ry5088", "Attack Shark", "X60 / X63 HE", 2929, 4436],
  ["ry5088", "Attack Shark", "X82 Pro HE", 2356, 2935],
  ["ry5088", "Attack Shark", "X82 HE", 3086, 4327],
  ["ry5088", "Attack Shark", "X85 Ultra / X87 Ultra", 2769, 2852],
  ["yichip", "Attack Shark", "X85 Pro / X85 Max", 1724, 2864, 2952, 3451, 3504],
  ["ry6602", "Attack Shark", "X85", 4039],
  ["yc3121", "Attack Shark", "K86 (mechanical)", 1168],
  ["yc3123", "Attack Shark", "K86 (mechanical)", 2730],
  ["ry6602", "Attack Shark", "K86 HE", 4094],
  ["ry5088", "Attack Shark", "R75 Pro HE", 2756],
  ["ry5088", "Attack Shark", "R68 HE", 3650],
  ["ry5088", "Attack Shark", "R82 HE / R82 Pro HE", 2844, 2798],
  ["ry5088", "Attack Shark", "R85 HE / R85 Ultra", 3123, 2968],
  ["ry5088", "Attack Shark", "R86 HE / Pro / Pro HE", 3909, 3973, 3910, 2982, 2793],
  ["ry6609", "Attack Shark", "R86 Ultra", 3477],
  ["ry6609", "Attack Shark", "R96 Pro / Ultra", 3774, 3788],
  ["ry5088", "Attack Shark", "R98 HE / Pro / GT / Ultra / Pro HE", 3743, 3754, 3748, 3737, 3903, 4068],
  ["ry5088", "Attack Shark", "X87 Ultra", 2660],
  ["ry6609", "Attack Shark", "X87 Ultra", 3438],
  ["ry5088", "Attack Shark", "X96 / X98 HE", 2792, 2964],
  ["notat32", "Attack Shark", "X98 Pro / X820", 1996, 2804, 2934, 3461, 3865, 3922, 4109],
  ["ry5088", "Attack Shark", "X83 HE", 4456],
  ["ry5088", "Attack Shark", "X83 Pro", 3886],
  ["ry66xx", "Attack Shark", "X83 Pro / Air / Ultra", 3870, 3908, 3920, 3991, 4412],
  ["ry5088", "Attack Shark", "K85", 2552, 2978, 3334],
  ["yc3121", "Attack Shark", "K85", 1466],
  ["ry5088", "Attack Shark", "Beat75", 2633],
  ["pan1086", "Attack Shark", "X86", 2408],
  ["yichip", "Attack Shark", "X86", 1967],
  ["ry6602", "Attack Shark", "M86", 4012],
  ["yc3123", "Attack Shark", "M36 HE [guess]", 3733],
  ["ry5088", "Attack Shark x AJAZZ", "AK029 V2", 4106, 4110],
  ["ry6602", "Attack Shark x AJAZZ", "AK029 V2", 4244],
  ["yichip", "Attack Shark", "K86 RGB / K75 RGB / K13", 922, 1343, 1679],
  // Sibling brands on the same board (section 5, second table)
  ["ry5088", "MonsGeek", "FUN60 / FUN68", 2299, 2304, 2305, 2306, 2307, 2352, 2381, 2387, 2464, 3091],
  ["ry5088", "MonsGeek", "M1 V5 TMR / M3 V5", 2247, 2536, 2679, 2949, 4211, 2585],
  ["ry5088", "Akko", "MOD007 V5 HE / MOD68 HE / 5075B / 5087B HE / TAC75", 2453, 3163, 3162, 3341, 3378],
  ["ry5088", "Ajazz", "AK680 MAX / ALUX / NS", 2255, 2336, 2343, 2371],
  ["ry5088", "Epomaker", "HE75 Mag / M65 / HE108 / KIIBOOM-68C", 2520, 2550, 2586],
  ["ry5088", "Keydous", "NJ81-CP / NJ80-CP / NJ98-CP", 2454, 3459, 3466, 2576, 3793, 3496],
  // other-brands.md table A (RY5088) and B (YiChip)
  ["ry5088", "Hator", "Skyfall 65 / 80 MAG, GEO65HE, K2405 / K2506", 2876, 2917, 2918, 2919, 2920, 2800, 2853, 2856, 2857, 2858, 3627, 3628, 3629, 2791, 3125, 3126],
  ["ry5088", "Cherry Xtrfy", "MX 8.2 Pro TMR", 2494],
  ["ry5088", "Cherry Xtrfy", "K5 Pro TMR", 2626],
  ["ry5088", "MSI", "STRIKE 700 HE", 3409, 3595],
  ["ry5088", "Lenovo", "Legion K98", 3427],
  ["ry5088", "VGN", "Neon75 / Neon HE / 8670 / GK8640GW PRO", 2781, 2859, 2904, 2905, 3237, 3376, 3421, 3566, 3694, 3371],
  ["ry5088", "Yunzii", "RT75 Pro / B75 Pro", 2445, 2865, 3100, 3755, 2555, 2834],
  ["yc3121", "Yunzii", "RT68 / RT75 / RT80", 1725, 2300, 1753, 2573, 2068],
  ["ry5088", "Womier", "SK75 TMR / M68 HE Pro / SK61 HE / KF305", 2518, 3804, 3719, 3708, 3404],
  ["ry5088", "GamaKay", "TK75 HE / TK75 HE V2 / TK75 TMR", 2334, 2501, 3138, 3167, 3590, 3591],
  ["ry5088", "KiiBoom", "Cybrix29", 2886],
  ["ry5088", "Royal Kludge", "A72HE", 3332, 3333],
  ["ry5088", "Colorful", "QY98 Ultra", 3257],
  ["ry5088", "ikbc", "MK25069", 3201],
  ["ry5008", "ikbc", "CZ-206", 2314, 2534], // RongYuan's own registry and the Womier driver both say ry5008, not ry5088
  ["ry5088", "Skyloong", "GK75", 2450],
  ["ry5088", "IROK", "Mars68 Pro", 2438], // HallJoy docs/current/RONGYUAN_MARS68_SK75_FUN60 (ry5088_gk8157gpro_8k)
  ["yc3121", "FL Esports", "GP75HE UK", 2869],
  ["yc3121", "AntGamer", "AGK75", 2516],
  // Round 5 (smallbrands): Akko / MonsGeek / Ajazz / Epomaker / Yunzii models
  // missing above. Platform = RongYuan's own tag at the start of the board
  // name (ry5088_*, yc3121_*, yc3123_*, yc500_*; yc300 = "yichip"), from
  // dot-agi/ry5088-flasher flasher/data/ry5088_devices.json ("ry5088-flasher")
  // and PashOK7/HallJoy docs/research/protocol-catalogs/rongyuan-oem-records.json
  // (Womier driver 3.2.15, "HallJoy Womier catalogue"). Some names exist on two
  // chips (Akko MOD007B V3 HE: 1637 YiChip, 2871/2872 Artery; 5087B V2 HE:
  // 2829 Artery, 3095 YiChip): only the dev_id tells them apart.
  ["ry5088", "Ajazz", "ALUX60", 3218], // HallJoy Womier catalogue
  ["ry5088", "Akko", "MOD007B V3-HE(UK)", 2872], // HallJoy Womier catalogue
  ["ry5088", "Akko", "MOD007B V3-HE(US)", 2871], // HallJoy Womier catalogue
  ["yc3123", "Akko", "5075B Plus", 2753], // ry5088-flasher
  ["yichip", "Akko", "5075B Plus-S", 1528], // ry5088-flasher
  ["yc3123", "Akko", "5075S", 3127], // ry5088-flasher
  ["yc3123", "Akko", "5087B V2 HE", 3095], // ry5088-flasher
  ["yc3121", "Akko", "5098B", 1923], // ry5088-flasher
  ["yc500", "Akko", "5108B Plus", 1023], // ry5088-flasher
  ["yc3121", "Akko", "MOD007B V3 HE", 1637], // ry5088-flasher
  ["yc3121", "Akko", "MOD007PC-CX", 1304], // ry5088-flasher
  ["yc3121", "Akko", "MU01", 1588], // ry5088-flasher
  ["yc3121", "Akko", "MU02", 1991], // ry5088-flasher
  ["yichip", "Akko", "PC75B Plus-S", 1374], // ry5088-flasher
  ["yc3123", "Akko", "TAC87", 2786], // ry5088-flasher
  ["ry5088", "Epomaker", "EPOMAKER HE75 V2", 3518], // HallJoy Womier catalogue
  ["ry5088", "Epomaker", "EpomakerHE108", 3365], // HallJoy Womier catalogue
  ["ry5088", "Epomaker", "Epomaker_HE60", 3746], // HallJoy Womier catalogue
  ["ry5088", "Epomaker", "G84 HE JIS", 3703], // HallJoy Womier catalogue
  ["ry5088", "Epomaker", "H60", 3662], // HallJoy Womier catalogue
  ["ry5088", "Epomaker", "HE60 Wired", 3691], // HallJoy Womier catalogue
  ["ry5088", "Epomaker", "HE60 Wireless", 3692], // HallJoy Womier catalogue
  ["ry5088", "Epomaker", "HE65 Mag", 2376], // HallJoy Womier catalogue
  ["ry5088", "Epomaker", "HE65 V2", 3417], // HallJoy Womier catalogue
  ["ry5088", "Epomaker", "HE68 Llte", 3664], // HallJoy Womier catalogue
  ["ry5088", "Epomaker", "HE68 Mag", 2465], // HallJoy Womier catalogue
  ["yc3121", "Epomaker", "Dynatab75X-UK", 1723], // ry5088-flasher
  ["yc3121", "Epomaker", "HE60 Lite", 3727], // HallJoy Womier catalogue
  ["yc3123", "Epomaker", "HE60 Lite", 3759], // HallJoy Womier catalogue
  ["yc3123", "Epomaker", "RT75", 3059], // ry5088-flasher
  ["yc3123", "Epomaker", "RT85", 2895], // ry5088-flasher
  ["yc3123", "MonsGeek", "FUN68", 3147], // ry5088-flasher
  ["yc500", "MonsGeek", "ICE75", 1419], // ry5088-flasher
  ["yc3121", "MonsGeek", "M1 V5", 1933], // ry5088-flasher
  ["yc500", "MonsGeek", "M1W", 983], // ry5088-flasher
  ["yc3121", "MonsGeek", "M1W HE", 1604], // ry5088-flasher
  ["yc3121", "MonsGeek", "M3W", 1200], // ry5088-flasher
  ["yc3121", "MonsGeek", "M5W", 1308], // ry5088-flasher
  ["yc500", "MonsGeek", "M7W", 1215], // ry5088-flasher
  ["yc500", "MonsGeek", "MG108B", 969], // ry5088-flasher
  ["yc3123", "MonsGeek", "MG108B", 2739, 3245], // ry5088-flasher
  ["yc3121", "MonsGeek", "MG75S HE", 1674], // ry5088-flasher
  ["yc3123", "Yunzii", "AL75 PRO", 2923], // ry5088-flasher
  ["yc3121", "Yunzii", "AL75PRO", 1876], // HallJoy Womier catalogue
  ["yc3123", "Yunzii", "YUNZII E87", 3104], // ry5088-flasher
  ["yc3121", "Yunzii", "YUNZII L75", 1981], // HallJoy Womier catalogue
  ["yc3123", "Yunzii", "YUNZII QL108", 2644], // ry5088-flasher
  ["yc3123", "Yunzii", "YZ75 MAX", 2931], // ry5088-flasher
  ["yc500", "Yunzii", "YZ75 Pro", 1181], // HallJoy Womier catalogue
];

const MAP = new Map();
for (const [platform, brand, name, ...ids] of ROWS) for (const id of ids) if (!MAP.has(id)) MAP.set(id, { platform, brand, name });
// Round 5 (YiChip): every other non-AT32 RongYuan board in sharkfin's
// catalogue (app/ry_platforms_more.mjs, about 700 dev_ids). The rows above and
// app/ry_models.mjs win. YiChip platforms get a plain note on why not.
export const YICHIP_WHY = "YiChip chips have no public USB documents yet, so there is no Soul for them. Keep the maker's update file for this keyboard: it would be the way back later.";
Object.assign(RY_PLATFORMS, RY_MORE_PLATFORMS);
for (const k of Object.keys(RY_PLATFORMS)) if (/^yc/.test(k) || k === "yichip") RY_PLATFORMS[k] = { yichip: true, note: YICHIP_WHY, ...RY_PLATFORMS[k] };
for (const [platform, brand, name, , ...ids] of RY_MORE_ROWS) for (const id of ids) if (!MAP.has(id) && !ryModel(id)) MAP.set(id, { platform, brand, name });
// 3.0: the rest of RongYuan's own registry (the settings pages read it too).
// It adds about 360 Artery boards the installer used to turn away as "not on
// the list". Platform = the tag at the start of RongYuan's own firmware name
// (ry5088_*), the same proof as the rows above; 331 of them were checked
// against a second copy (the Womier driver 3.2.15, facts in PashOK7/HallJoy
// docs/research/protocol-catalogs) and none disagreed. Rows above win.
const NICE = { akko: "Akko", cherry: "Cherry Xtrfy", gamakay2: "GamaKay", rongyuan: "RongYuan", "腹灵": "FL Esports", "蚂蚁电竞": "AntGamer", "凯酷": "Keyceo", AJAZZMOUSE: "Ajazz", XinMengK65Keyboard: "XinMeng", AIM1Keys: "AIM1", EWEADNV: "EWEADN", PIIFOXDRIVER: "PIIFOX", ASTROMEDA: "Astromeda" };
for (const [id, , platform, , brand, name] of RY_REGISTRY_ROWS) if (!MAP.has(id) && !ryModel(id) && RY_PLATFORMS[platform]) MAP.set(id, { platform, brand: NICE[brand] || brand, name });

// { devId, platform, at32, chip, brand, name, listed } or null when this
// program does not know the dev_id. `listed`: in app/ry_models.mjs.
export function ryPlatform(devId) {
  const m = ryModel(devId), r = MAP.get(devId);
  if (!m && !r) return null;
  const platform = RY_NOT_HALL.has(devId) ? "nothall" : r?.platform || "ry5088";
  return { devId, platform, ...RY_PLATFORMS[platform], brand: m ? m.brand : r.brand, name: m ? m.name : r.name, listed: !!m };
}

// Every dev_id in the table (for the checks)
export const RY_PLATFORM_IDS = [...MAP.keys()];
