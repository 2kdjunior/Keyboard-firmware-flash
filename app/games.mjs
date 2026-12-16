// Games: the per-game setups on Home, the rules line for each, and the
// program names the game watcher looks for. Rules from
// research/swarm-2026-12-16/game-rules.md (checked 16 Dec 2026). Never
// promise that a setting is allowed: rules change and events add their own.

export const RULES_CHECKED = "16 Dec 2026";
export const RULES_NOTE = `Rules change; check your event's rulebook. Last checked ${RULES_CHECKED}.`;

// Tournament mode flags (as protocol.mjs TM)
const ON = 1, KEEP_SOCD = 2;

// setup: rt = Rapid Trigger distance (mm, 0 = off), firm = where a slow
// press fires (mm), intent = Intent Trigger on, lowest = Lowest point mode,
// guard = neighbour guard (2.08), tm = Tournament mode flags
export const GAMES = [
  {
    id: "cs2", name: "Counter-Strike 2", short: "CS2", exe: ["cs2.exe"],
    setup: { rt: 0.15, firm: 1.2, intent: true, lowest: true, guard: true, tm: ON },
    what: "Lowest point mode, tight Rapid Trigger (0.15 mm) for counter-strafing, Tournament mode on.",
    rules: "Valve kicks players for snap-tap-style input on official servers. ESL, BLAST and FACEIT ban it too. Rapid Trigger is not named in any rule.",
  },
  {
    id: "valorant", name: "Valorant", short: "Valorant", exe: ["valorant-win64-shipping.exe"],
    setup: { rt: 0.15, firm: 1.2, intent: true, lowest: true, guard: true, tm: ON },
    socdOptIn: true,
    what: "Lowest point mode, tight Rapid Trigger (0.15 mm), Tournament mode on. You can keep SOCD on.",
    rules: "Riot's VCT rules allow SOCD unless officials say otherwise. Macros and anything that adds or repeats keypresses are not allowed.",
  },
  {
    id: "fortnite", name: "Fortnite", short: "Fortnite", exe: ["fortniteclient-win64-shipping.exe"],
    setup: { rt: 0.25, firm: 1.4, intent: true, lowest: true, guard: true, tm: ON },
    what: "Lowest point mode, Rapid Trigger 0.25 mm for fast build and edit keys, Tournament mode on.",
    rules: "Epic bans macros and anything that automates in-game actions. No rule mentions SOCD, so it stays off.",
  },
  {
    id: "apex", name: "Apex Legends", short: "Apex", exe: ["r5apex.exe", "r5apex_dx12.exe"],
    setup: { rt: 0.25, firm: 1.2, intent: true, lowest: true, guard: true, tm: ON },
    what: "Lowest point mode, Rapid Trigger 0.25 mm for movement, Tournament mode on.",
    rules: "ALGS bans tools that give an unfair advantage and checks equipment at events. No rule mentions SOCD, so it stays off.",
  },
  {
    id: "ow2", name: "Overwatch 2", short: "Overwatch 2", exe: ["overwatch.exe"],
    setup: { rt: 0.3, firm: 1.5, intent: true, lowest: true, guard: true, tm: ON },
    what: "Lowest point mode with neighbour guard (no stray ability or ultimate), Rapid Trigger 0.30 mm, Tournament mode on.",
    rules: "Blizzard treats automating any part of the game as cheating. No rule mentions SOCD, so it stays off.",
  },
  {
    id: "typing", name: "Typing", short: "Typing", exe: [],
    setup: { rt: 0, firm: 1.5, intent: false, lowest: false, guard: null, tm: 0 },
    what: "Every key presses at 1.50 mm. Rapid Trigger, Intent Trigger, Lowest point mode and Tournament mode off.",
    rules: "",
  },
];

export const gameById = (id) => GAMES.find((g) => g.id === id) || null;

// The game whose program this is (name as Windows reports it, with or
// without .exe, any case)
export function gameForExe(name) {
  const n = String(name || "").trim().toLowerCase().replace(/\.exe$/, "") + ".exe";
  return GAMES.find((g) => g.exe.includes(n)) || null;
}
export const TM_FLAGS = { ON, KEEP_SOCD };
