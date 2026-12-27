// Games: the per-game setups (Actuation), the rules line for each, and the
// program names the game watcher looks for. Rules from
// research/swarm-2026-12-16/game-rules.md (checked 16 Dec 2026). Never
// promise that a setting is allowed: rules change and events add their own.

export const RULES_CHECKED = "16 Dec 2026";
export const RULES_NOTE = `Rules change; check your event's rulebook. Last checked ${RULES_CHECKED}.`;

// setup: rt = Rapid Trigger distance (mm, 0 = off), firm = where a slow
// press fires (mm), intent = Intent Trigger on, lowest = Lowest point mode,
// guard = neighbour guard (2.08)
// avoid: what the game's rules forbid that a setup leaves alone in the profile
// (presets.mjs warns): "socd" = SOCD pairs, "adds" = Multi-tap, Full press and
// macros, which add or repeat keypresses
export const GAMES = [
  {
    id: "cs2", name: "Counter-Strike 2", short: "CS2", exe: ["cs2.exe"],
    setup: { rt: 0.15, firm: 1.2, intent: true, lowest: true, guard: true },
    avoid: ["socd", "adds"],
    what: "Lowest point mode, Rapid Trigger 0.15 mm for counter-strafing.",
    socd: "no", rules: "Valve kicks players for snap-tap-style input on official servers. ESL and BLAST ban it, and FACEIT says to keep it off. Rapid Trigger is not named in any rule.",
  },
  {
    id: "valorant", name: "Valorant", short: "Valorant", exe: ["valorant-win64-shipping.exe"],
    setup: { rt: 0.15, firm: 1.2, intent: true, lowest: true, guard: true },
    avoid: ["adds"],
    what: "Lowest point mode, Rapid Trigger 0.15 mm. SOCD stays as you set it.",
    socd: "yes", rules: "Riot's VCT rules allow SOCD unless officials say otherwise. Macros and anything that adds or repeats keypresses are not allowed.",
  },
  {
    id: "fortnite", name: "Fortnite", short: "Fortnite", exe: ["fortniteclient-win64-shipping.exe"],
    setup: { rt: 0.25, firm: 1.4, intent: true, lowest: true, guard: true },
    avoid: ["adds"],
    what: "Lowest point mode, Rapid Trigger 0.25 mm for fast build and edit keys.",
    socd: "unsaid", rules: "Epic bans macros and anything that automates in-game actions. No rule mentions SOCD.",
  },
  {
    id: "apex", name: "Apex Legends", short: "Apex", exe: ["r5apex.exe", "r5apex_dx12.exe"],
    setup: { rt: 0.25, firm: 1.2, intent: true, lowest: true, guard: true },
    avoid: ["adds"],
    what: "Lowest point mode, Rapid Trigger 0.25 mm for movement.",
    socd: "unsaid", rules: "ALGS bans tools that give an unfair advantage and checks equipment at events. No rule mentions SOCD.",
  },
  {
    id: "ow2", name: "Overwatch 2", short: "Overwatch 2", exe: ["overwatch.exe"],
    setup: { rt: 0.3, firm: 1.5, intent: true, lowest: true, guard: true },
    avoid: ["adds"],
    what: "Lowest point mode, Rapid Trigger 0.30 mm, neighbour guard against a stray ultimate.",
    socd: "unsaid", rules: "Blizzard treats automating any part of the game as cheating. No rule mentions SOCD.",
  },
  {
    id: "typing", name: "Typing", short: "Typing", exe: [],
    setup: { rt: 0, firm: 1.5, intent: false, lowest: false, guard: null },
    avoid: [],
    what: "Every key fires at 1.50 mm. Rapid Trigger, Intent Trigger and Lowest point mode off.",
    rules: "",
  },
];

// More games Switch by game knows by name (no setup of their own). Program
// names from Discord's public list of games (docs/GAME-RULES.md), rules from
// the same research. any: other program names of the same game (test servers,
// one program per year).
export const MORE_GAMES = [
  { id: "r6", name: "Rainbow Six Siege", exe: ["rainbowsix.exe", "rainbowsixgame.exe", "rainbowsix_vulkan.exe"], socd: "unsaid",
    rules: "Ubisoft bans devices that run macros, rapid fire or automation. SOCD is not named." },
  { id: "rivals", name: "Marvel Rivals", exe: ["marvel-win64-shipping.exe"], socd: "risky",
    rules: "NetEase bans hardware macros and input automation. The Ignite rules also ban hardware that changes how inputs work, so leave SOCD off." },
  { id: "cod", name: "Call of Duty", exe: ["cod.exe"], any: /^(cod|sp|mp)\d\d-cod\.exe$/, socd: "unsaid",
    rules: "Activision bans input devices it has not approved and automated actions. SOCD is not named." },
  { id: "bf6", name: "Battlefield 6", exe: ["bf6.exe"], socd: "unknown", rules: "" },
  { id: "finals", name: "THE FINALS", exe: ["discovery.exe", "discovery-d.exe", "discovery-e.exe"], socd: "unsaid",
    rules: "Embark counts macros and scripts as cheating. SOCD is not named." },
  { id: "deadlock", name: "Deadlock", exe: ["deadlock.exe", "project8.exe"], socd: "risky",
    rules: "Valve has said nothing about it here, but kicks for it in CS2. Leave SOCD off." },
  { id: "pubg", name: "PUBG", exe: ["tslgame.exe"], socd: "unsaid",
    rules: "Krafton bans macros and unauthorised devices. SOCD is not named." },
  { id: "arc", name: "ARC Raiders", exe: ["pioneergame.exe"], socd: "unknown", rules: "" },
  { id: "tarkov", name: "Escape from Tarkov", exe: ["escapefromtarkov.exe", "escapefromtarkovarena.exe"], socd: "unknown", rules: "" },
  { id: "rust", name: "Rust", exe: ["rustclient.exe"], socd: "unknown", rules: "" },
  { id: "destiny2", name: "Destiny 2", exe: ["destiny2.exe"], socd: "unknown", rules: "" },
  { id: "delta", name: "Delta Force", exe: ["deltaforceclient-win64-shipping.exe", "deltaforceclient.exe"], socd: "unknown", rules: "" },
  { id: "halo", name: "Halo Infinite", exe: ["haloinfinite.exe"], socd: "unknown", rules: "" },
  { id: "rocket", name: "Rocket League", exe: ["rocketleague.exe"], socd: "unknown", rules: "" },
  { id: "lol", name: "League of Legends", exe: ["league of legends.exe"], socd: "unknown", rules: "" },
  { id: "dota2", name: "Dota 2", exe: ["dota2.exe"], socd: "unknown", rules: "" },
  { id: "osu", name: "osu!", exe: ["osu!.exe"], socd: "no", rules: "The osu! rules forbid SOCD, Dynamic Keystroke (Full press) and macros. Rapid Trigger is allowed." },
  { id: "roblox", name: "Roblox", exe: ["robloxplayerbeta.exe"], socd: "unknown", rules: "" },
];

// "Can I use SOCD in this game?", in a few words (Game keys, SOCD)
export const SOCD_WORD = { no: "Not allowed", risky: "Leave it off", yes: "Allowed", unsaid: "Not named in the rules", unknown: "" };
export const ruledGames = () => [...GAMES, ...MORE_GAMES].filter((g) => g.rules);

export const gameById = (id) => GAMES.find((g) => g.id === id) || null;

// The game whose program this is (name as Windows reports it, with or
// without .exe, any case)
export function gameForExe(name) {
  const n = String(name || "").trim().toLowerCase().replace(/\.exe$/, "") + ".exe";
  return [...GAMES, ...MORE_GAMES].find((g) => g.exe.includes(n) || g.any?.test(n)) || null;
}
