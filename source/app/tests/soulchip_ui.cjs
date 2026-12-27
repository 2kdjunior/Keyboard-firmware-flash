// "Restart in recovery mode" on Soul builds that are not on an Artery chip
// (app/soulchip.mjs, app/at32ui.mjs toRecovery). The real at32ui module runs
// in the page with a pretend keyboard:
//  A. Soul AT32 (and an unknown / missing product name): the command is sent,
//     then the page looks for the Artery recovery mode, as before.
//  B. Soul CH32V: nothing is sent (the chip can't get there from software);
//     the BOOT0 steps are shown at once, no waiting.
//  C. Soul HPM: the command is sent (the ROM's own recovery mode), the
//     HPMicro steps are shown, no waiting for an Artery device.
//  D. Soul M480: the command is sent (the LDROM loader if any), the debug pad
//     way is named.
//  E. The device card title names the right chip (index.html).
// usage: PORT=8747 node app/tests/soulchip_ui.cjs   (app served by app/run.py)
const { chromium } = require("playwright");
const PORT = process.env.PORT || 8768;
const URL = `http://127.0.0.1:${PORT}/`;

(async () => {
  const ok = (c, m) => { if (!c) { console.log("FAIL", m); process.exitCode = 1; } else console.log("ok  ", m); };
  const pure = await import("../soulchip.mjs");
  ok(pure.soulChipOf("Soul CH32V HE") === "ch32v" && pure.soulChipOf("Soul CH32V HE (96 KB RAM)") === "ch32v", "product name -> CH32V (both RAM builds)");
  ok(pure.soulChipOf("Soul HPM HE") === "hpm" && pure.soulChipOf("Soul M480 HE") === "m480", "product name -> HPM, M480");
  ok(["Soul AT32 HE", "Soul AT32 HE (RongYuan updater)", "", undefined, "MINI 60 HE PRO"].every((n) => pure.soulChipOf(n) === "at32"), "AT32, unknown or missing name -> AT32 (as before)");
  ok(!pure.recoveryPlan("Soul CH32V HE").sendCommand && /BOOT0/.test(pure.recoveryPlan("Soul CH32V HE").steps.join(" ")) && /4348:55E0/.test(pure.recoveryPlan("Soul CH32V HE").steps.join(" ")), "CH32V plan: no command, BOOT0 and WCH ISP named");
  ok(pure.recoveryPlan("Soul HPM HE").sendCommand && /34B7:0005/.test(pure.recoveryPlan("Soul HPM HE").after) && /PA03/.test(pure.recoveryPlan("Soul HPM HE").steps.join(" ")), "HPM plan: command, 34B7:0005, BOOT pins as the fallback");
  ok(pure.recoveryPlan("Soul M480 HE").sendCommand && /0416:3F00/.test(pure.recoveryPlan("Soul M480 HE").steps.join(" ")) && /ICE_DAT/.test(pure.recoveryPlan("Soul M480 HE").steps.join(" ")), "M480 plan: command, Nuvoton ISP or the debug pads");

  const b = await chromium.launch();
  const run = async (productName) => {
    const p = await b.newPage();
    const errs = [];
    p.on("pageerror", (e) => errs.push(String(e)));
    await p.route("**/__soulchip_blank.html", (r) => r.fulfill({ status: 200, contentType: "text/html", body: "<!doctype html><html><body></body></html>" }));
    await p.goto(URL + "__soulchip_blank.html");
    const r = await p.evaluate(async (name) => {
      document.body.innerHTML = `<div id="at32rec"></div><div id="msg"></div>`;
      window.confirm = () => true;
      const { createAt32UI } = await import("/at32ui.mjs");
      const sent = [], slept = [], st = [];
      let usbAsked = 0;
      Object.defineProperty(navigator, "usb", { value: { getDevices: async () => { usbAsked++; return []; }, requestDevice: async () => null, addEventListener() {} }, configurable: true });
      const ui = createAt32UI({
        $: (id) => document.getElementById(id), status: (t, k) => st.push([t, k]), desktop: { },
        flashShow() {}, sleepMs: async (ms) => { slept.push(ms); }, keyboard: () => ({ id: "x", name: "k" }), setBusy() {},
      });
      const kb = { cmd: async (id) => { sent.push(id); return new Uint8Array(64); } };
      const t0 = Date.now();
      await ui.toRecovery(kb, name);
      const box = document.getElementById("soulrecovery");
      return { sent, slept, usbAsked, ms: Date.now() - t0, chip: box?.dataset.chip || "", text: box?.textContent || "", status: st.map((x) => x[0]).join(" | ") };
    }, productName);
    await p.close();
    return { ...r, errs };
  };

  const a = await run("Soul AT32 HE");
  ok(a.sent.join() === "2" && a.slept.includes(2000) && a.usbAsked > 0 && !a.chip, "A: Soul AT32: command sent, then the Artery recovery mode is looked for (as before)");
  const a2 = await run(undefined);
  ok(a2.sent.join() === "2" && a2.usbAsked > 0 && !a2.chip, "A: no product name: same as before");
  const c = await run("Soul CH32V HE");
  ok(c.sent.length === 0 && c.slept.length === 0 && c.usbAsked === 0, "B: Soul CH32V: nothing sent, no waiting, no Artery device looked for");
  ok(c.chip === "ch32v" && /BOOT0/.test(c.text) && /4348:55E0/.test(c.text) && /can't restart/.test(c.status), "B: Soul CH32V: the BOOT0 steps are shown");
  const h = await run("Soul HPM HE");
  ok(h.sent.join() === "2" && h.slept.length === 0 && h.usbAsked === 0, "C: Soul HPM: command sent (ROM recovery mode), no waiting for an Artery device");
  ok(h.chip === "hpm" && /34B7:0005/.test(h.text) && /PA03/.test(h.text), "C: Soul HPM: HPMicro recovery mode and the BOOT pins shown");
  const m = await run("Soul M480 HE");
  ok(m.sent.join() === "2" && m.slept.length === 0 && m.usbAsked === 0, "D: Soul M480: command sent (the LDROM loader if any), no waiting");
  ok(m.chip === "m480" && /0416:3F00/.test(m.text) && /ICE_DAT/.test(m.text), "D: Soul M480: Nuvoton ISP or the debug pads shown");
  ok([a, a2, c, h, m].every((x) => x.errs.length === 0), "no page errors " + [a, a2, c, h, m].flatMap((x) => x.errs).join(" | "));

  // E: the card title in the program
  const p = await b.newPage();
  const html = await (await p.request.get(URL)).text();
  ok(/at32ui\.toRecovery\(link, soulOf\(k\)\?\.productName\)/.test(html) && /SOUL_CHIPS\[soulChipOf\(soulOf\(k\)\?\.productName\)/.test(html), "E: the program passes the keyboard's USB name to the recovery step and the card title");
  ok(pure.SOUL_CHIPS.at32.chip.split(" ")[0] === "Artery" && pure.SOUL_CHIPS.ch32v.chip.split(" ")[0] === "WCH", "E: titles: \"Soul AT32 (Artery chip ...)\" stays, \"Soul CH32V (WCH chip ...)\"");
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
