// Windows check, plain Node (no Electron, no Windows): the parsers on sample
// outputs of reg.exe and PowerShell, the verdicts, and the fix / undo flow
// with a stand-in for running programs. Nothing is run without a fix() call.
//   node desktop/tests/wincheck_check.js
const W = require("../wincheck");

let fails = 0;
const ok = (c, m) => { console.log((c ? "ok   " : "FAIL ") + m); if (!c) fails++; };

const FK_OFF = `
HKEY_CURRENT_USER\\Control Panel\\Accessibility\\Keyboard Response
    AutoRepeatDelay    REG_SZ    1000
    AutoRepeatRate    REG_SZ    500
    BounceTime    REG_SZ    0
    DelayBeforeAcceptance    REG_SZ    1000
    Flags    REG_SZ    126
    Last BounceKey Setting    REG_DWORD    0x0
    Last Valid Wait    REG_DWORD    0x3e8

`.replace(/\n/g, "\r\n");
const FK_BOUNCE = FK_OFF.replace("BounceTime    REG_SZ    0", "BounceTime    REG_SZ    500").replace("Flags    REG_SZ    126", "Flags    REG_SZ    127").replace("DelayBeforeAcceptance    REG_SZ    1000", "DelayBeforeAcceptance    REG_SZ    0");
const FK_SLOW = FK_OFF.replace("Flags    REG_SZ    126", "Flags    REG_SZ    59");
const UF_PLAIN = `\r\nHKEY_LOCAL_MACHINE\\SYSTEM\\CurrentControlSet\\Control\\Class\\{4d36e96b-e325-11ce-bfc1-08002be10318}\r\n    UpperFilters    REG_MULTI_SZ    kbdclass\r\n\r\n`;
const UF_EXTRA = UF_PLAIN.replace("REG_MULTI_SZ    kbdclass", "REG_MULTI_SZ    keyboard\\0kbdclass\\0SomeFilter");
const LOC_DIRECT = "LOC PCIROOT(0)#PCI(1400)#USBROOT(0)#USB(3)\r\nLOC ACPI(_SB_)#ACPI(PCI0)#ACPI(XHC_)#ACPI(RHUB)#ACPI(HS03)\r\n";
const LOC_HUB = "LOC PCIROOT(0)#PCI(0801)#PCI(0003)#USBROOT(0)#USB(2)#USB(4)\r\n";
const LOC_TWO = "LOC PCIROOT(0)#PCI(1400)#USBROOT(0)#USB(1)#USB(2)#USB(1)\r\n";

// reg.exe parser
const r = W.parseRegQuery(FK_OFF);
ok(r.Flags.value === "126" && r.BounceTime.value === "0" && r["Last BounceKey Setting"].value === 0 && r["Last Valid Wait"].value === 1000,
  "reg query: strings, DWORDs (hex) and names with spaces");
const fkOff = W.parseFilterKeys(FK_OFF), fkB = W.parseFilterKeys(FK_BOUNCE), fkS = W.parseFilterKeys(FK_SLOW);
ok(fkOff.found && !fkOff.on && fkB.on && fkB.bounceMs === 500 && fkS.on && fkS.delayMs === 1000, "Filter Keys: off (126), on with Bounce Keys 500 ms (127), on with Slow Keys (59)");
let c = W.checkFilterKeys(fkOff);
ok(c.state === "ok" && !c.fix, "off: ok, no fix offered");
c = W.checkFilterKeys(fkB);
ok(c.state === "bad" && c.fix && /within 500 ms/.test(c.text) && /Rapid Trigger re-taps/.test(c.text) && /Undo/.test(c.fixText), "Bounce Keys: says it eats Rapid Trigger re-taps, offers a fix with undo");
c = W.checkFilterKeys(fkS);
ok(c.state === "bad" && /waits 1000 ms/.test(c.text), "Slow Keys: says it waits 1000 ms");
ok(W.checkFilterKeys(W.parseFilterKeys("ERROR: The system was unable to find the specified registry key or value.")).state === "unknown", "unreadable: unknown");

// class filters
ok(JSON.stringify(W.parseUpperFilters(UF_PLAIN)) === '["kbdclass"]' && JSON.stringify(W.parseUpperFilters(UF_EXTRA)) === '["keyboard","kbdclass","SomeFilter"]', "UpperFilters: one and three entries");
ok(W.checkFilters(["kbdclass"]).state === "ok", "only kbdclass: ok");
c = W.checkFilters(W.parseUpperFilters(UF_EXTRA));
ok(c.state === "warn" && !c.fix && /Interception/.test(c.text) && /SomeFilter/.test(c.text) && /never removes/.test(c.text), "extra filters: named (Interception), never removed, no fix button");
ok(W.checkFilters(W.parseUpperFilters("")).state === "unknown", "nothing read: unknown");

// port
ok(JSON.stringify(W.parsePorts(LOC_DIRECT).map((p) => p.hubs)) === "[0]" && W.parsePorts(LOC_HUB)[0].hubs === 1 && W.parsePorts(LOC_TWO)[0].hubs === 2, "ports: straight in, behind one hub, behind two");
ok(W.checkHub(W.parsePorts(LOC_DIRECT)).state === "ok" && /straight/.test(W.checkHub(W.parsePorts(LOC_DIRECT)).text), "straight into the PC: ok");
c = W.checkHub(W.parsePorts(LOC_HUB));
ok(c.state === "warn" && /behind a hub/.test(c.text) && /back of the PC/.test(c.text) && !c.fix, "behind a hub: advice, no fix");
ok(W.checkHub([]).state === "unknown" && /No Soul keyboard/.test(W.checkHub([]).text), "no keyboard: says so");
ok(/1209&PID_0001/.test(W.PORT_PS) && /DEVPKEY_Device_LocationPaths/.test(W.PORT_PS), "port script looks only at the Soul keyboard's location");

// PowerShell Filter Keys script and its answer
ok(JSON.stringify(W.parseFkLine("noise\r\nFK 127 1000 0 500 500\r\n")) === JSON.stringify({ flags: 127, on: true, waitMs: 1000, delayMs: 0, repeatMs: 500, bounceMs: 500, found: true }), "FK line parsed");
ok(W.parseFkLine("nope") === null, "no FK line: null");
const get = W.filterKeysPs(null), set = W.filterKeysPs({ flags: 126, waitMs: 1000, delayMs: 0, repeatMs: 500, bounceMs: 500 });
ok(/0x32/.test(get) && !/0x33/.test(get), "read script only reads (SPI_GETFILTERKEYS)");
ok(/0x33/.test(set) && /dwFlags = \[uint32\]126/.test(set) && /, 3\)\)/.test(set), "set script writes the values, saved and broadcast (SPIF_UPDATEINIFILE | SPIF_SENDCHANGE)");

// The flow with a stand-in Windows
(async () => {
  const calls = [];
  let fk = { flags: 127, waitMs: 1000, delayMs: 0, repeatMs: 500, bounceMs: 500 };
  const run = async (cmd, args) => {
    calls.push([cmd, ...args.slice(0, 2)]);
    if (cmd === "reg.exe" && args[1] === W.FK_KEY) return { code: 0, stdout: FK_BOUNCE };
    if (cmd === "reg.exe") return { code: 0, stdout: UF_EXTRA };
    const script = Buffer.from(args.at(-1), "base64").toString("utf16le");
    if (/LocationPaths/.test(script)) return { code: 0, stdout: LOC_HUB };
    const m = /dwFlags = \[uint32\](\d+); \$f.iWaitMSec = \[uint32\](\d+); \$f.iDelayMSec = \[uint32\](\d+); \$f.iRepeatMSec = \[uint32\](\d+); \$f.iBounceMSec = \[uint32\](\d+)/.exec(script);
    if (m) { const [flags, waitMs, delayMs, repeatMs, bounceMs] = m.slice(1).map(Number); fk = { flags, waitMs, delayMs, repeatMs, bounceMs }; }
    return { code: 0, stdout: `FK ${fk.flags} ${fk.waitMs} ${fk.delayMs} ${fk.repeatMs} ${fk.bounceMs}\r\n` };
  };
  const lin = new W.WinCheck({ platform: "linux", run });
  ok(!(await lin.check()).ok && calls.length === 0, "Linux: says Windows only, runs nothing");
  const w = new W.WinCheck({ platform: "win32", run });
  const res = await w.check();
  ok(res.ok && res.checks.map((x) => `${x.id}:${x.state}`).join() === "filterkeys:bad,filters:warn,hub:warn", "check: three verdicts " + res.checks.map((x) => `${x.id}:${x.state}`).join());
  ok(calls.every(([cmd, a]) => cmd === "powershell.exe" || a === "query") && fk.flags === 127, "check only reads (reg query, read scripts); Filter Keys untouched");
  ok(!(await w.fix("filters")).ok && !(await w.fix("hub")).ok, "no automatic fix for filters or the port");
  const f = await w.fix("filterkeys");
  ok(f.ok && fk.flags === 126 && fk.bounceMs === 500, "fix: Filter Keys off, its other values kept");
  ok((await w.check()).checks[0].undo === true, "after a fix the check offers Undo");
  const u = await w.undo("filterkeys");
  ok(u.ok && fk.flags === 127, "undo: back on as it was");
  ok(!(await w.undo("filterkeys")).ok, "undo twice: nothing to undo");
  // IPC
  const handlers = new Map();
  W.registerWinCheckIpc({ handle: (ch, fn) => handlers.set(ch, fn) }, { platform: "win32", run });
  ok(["wincheck-run", "wincheck-fix", "wincheck-undo"].every((h) => handlers.has(h)), "IPC handlers registered");
  ok((await handlers.get("wincheck-run")({})).checks.length === 3, "IPC run answers the checks");
  console.log(fails ? `${fails} failed` : "all ok");
  process.exit(fails ? 1 : 0);
})();
