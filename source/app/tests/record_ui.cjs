// The recording card (app/recordui.mjs) in a browser with a pretend Windows
// program: three choices, the maker list for a keyboard's USB ID, typed
// addresses, a web recording from start to saved, a Windows program with and
// without USBPcap, opening a file, and a plain browser without the program.
//   PORT=8802 node app/tests/record_ui.cjs [folder for pictures]
const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright");
const APP = path.join(__dirname, "..");
let fails = 0;
const ok = (c, m, more = "") => { console.log((c ? "ok   " : "FAIL ") + m + (c ? "" : "  " + more)); if (!c) fails++; };
// The page's own look: the style sheets index.html loads
const css = (fs.readFileSync(path.join(APP, "index.html"), "utf8").match(/<link [^>]*rel="?stylesheet"?[^>]*>/g) || []).join("");
ok(css, "index.html has style sheets");
const PAGE = `<!doctype html><title>t</title>${css}<body><main style="padding:24px"><section id="r"></section></main>`;
const srv = http.createServer((q, s) => {
  if (q.url === "/") { s.setHeader("content-type", "text/html"); return s.end(PAGE); }
  s.setHeader("content-type", /\.css$/.test(q.url) ? "text/css" : "text/javascript");
  try { s.end(fs.readFileSync(path.join(APP, path.normalize(q.url)))); } catch { s.statusCode = 404; s.end(); }
});
const pretend = () => {
  let cb = null;
  const calls = window.calls = [];
  window.news = (m) => cb && cb(m);
  window.usb = { ok: false, why: "missing", page: "https://example.org/usbpcap" };
  window.soulDesktop = {
    recordWeb: async (o) => { calls.push(["web", o]); if (/refuse/.test(o.url)) throw new Error("Error invoking remote method 'record-web': Error: A recording is running. Stop it first."); return { ok: true }; },
    recordUsbStatus: async () => window.usb,
    recordUsb: async (o) => { calls.push(["usb", o]); return window.usbStart || { ok: true, hubs: 2 }; },
    recordStop: async () => { calls.push(["stop"]); return window.stopAnswer || { ok: true }; },
    onRecord: (f) => { cb = f; return () => { cb = null; }; },
    showFolder: (f) => calls.push(["folder", f]),
  };
};
srv.listen(process.env.PORT || 8802, "127.0.0.1", async () => {
  const url = `http://127.0.0.1:${srv.address().port}/`, out = process.argv[2];
  const b = await chromium.launch();
  const open = async (o, fake = true) => {
    const p = await b.newPage({ viewport: { width: 900, height: 620 } });
    p.on("pageerror", (e) => ok(false, "page error: " + e.message));
    if (fake) await p.addInitScript(pretend);
    await p.goto(url);
    await p.evaluate(async (o) => { const { mountRecorder } = await import("./recordui.mjs"); window.got = []; window.r = mountRecorder(document.getElementById("r"), { ...o, onTrace: (t, i) => window.got.push([t, i]) }); }, o);
    return p;
  };
  const text = (p) => p.locator("#r").innerText();
  const shot = async (p, n) => { if (out) await p.screenshot({ path: path.join(out, n + ".png") }); };

  let p = await open({ vid: 0x373b, pid: 0x105c });
  const names = (await p.locator(".soulrec-big button b").allInnerTexts()).join("|");
  ok(names === "Open my keyboard's website|I use a Windows program|I already have a recording", "three big choices", names);
  await shot(p, "1-choose");
  await p.click("[data-go=web]");
  ok((await p.locator("select").inputValue()) === "https://hub.f.gg/" && /MadLions/.test(await p.locator("optgroup").first().innerHTML()), "a MadLions keyboard: its maker's page is picked already");
  await shot(p, "2-site");
  await p.selectOption("select", "");
  ok(await p.locator("input[aria-label='Web address']").isVisible() && await p.locator("button.primary").isDisabled(), "another maker: a box for the address, and Open waits for one");
  await p.fill("input[aria-label='Web address']", "driver.newbrand.com/update");
  await p.click("button.primary");
  ok(JSON.stringify(await p.evaluate(() => calls[0])) === JSON.stringify(["web", { url: "https://driver.newbrand.com/update", vid: 0x373b, pid: 0x105c }]), "opens the typed address as https, with the keyboard's IDs");
  ok(/not recorded/.test(await text(p)), "says that typing is not recorded");
  const now = () => p.locator(".soulrec-now").innerText();
  const said = [];
  for (const s of ["idle", "talking", "updating", "done"]) { await p.evaluate((s) => news({ type: "state", mode: "web", state: s, sure: true, ms: 65000, updated: s === "updating" ? 40960 : 0 }), s); said.push(await now()); if (s === "updating") { ok(await p.locator("button.primary").isDisabled() && /1:05 · 40 KB written/.test(await text(p)), "while it updates: Stop waits, and the bytes are counted"); await shot(p, "3-updating"); } }
  ok(new Set(said).size === 4 && /Waiting/.test(said[0]) && /Don't unplug/.test(said[2]) && /done/.test(said[3]), "each step in plain words", said.join(" / "));
  await p.click("button.primary");
  await p.evaluate(() => news({ type: "saved", mode: "web", file: "C:\\Users\\x\\Documents\\Soul HE\\recordings\\a.json", trace: { format: "soulhe-trace", v: 1 }, files: [{ name: "fw.bin", size: 9 }], status: { updated: 40960 } }));
  const g = await p.evaluate(() => window.got);
  ok(g.length === 1 && g[0][0].format === "soulhe-trace" && g[0][1].mode === "web" && g[0][1].update === true && g[0][1].files[0].name === "fw.bin", "saved: onTrace gets the recording and the caught file");
  ok(/Recording saved\. a\.json/.test(await text(p)), "and says so", await text(p));
  await shot(p, "4-saved");
  await p.click("button:text-is('Show the file')");
  ok((await p.evaluate(() => calls.at(-1)))[1].endsWith("recordings"), "Show the file opens its folder");
  await p.evaluate(() => { document.querySelector("#r button").click(); });
  await p.click("[data-go=web]"); await p.click("button.primary");
  await p.evaluate(() => news({ type: "saved", mode: "web", file: "C:\\a.json", trace: { format: "soulhe-trace" }, files: [], status: { updated: 0 } }));
  ok(/no update in it/.test(await text(p)) && (await p.evaluate(() => got.at(-1)[1].update)) === false, "only settings went over: says there is no update in it");
  await p.click("button:text(\"Record again\")"); await p.click("[data-go=web]"); await p.selectOption("select", ""); await p.fill("input[aria-label='Web address']", "refuse.me"); await p.click("button.primary");
  ok((await p.locator("[role=alert]").innerText()) === "A recording is running. Stop it first.", "a refusal is shown without program words");
  await p.close();

  // A Windows program
  p = await open({ vid: 0x2e3c });
  await p.click("[data-go=usb]");
  await p.waitForSelector("text=Get USBPcap");
  ok(/not part of Soul HE/.test(await text(p)) && (await p.locator("#r a").getAttribute("href")) === "https://example.org/usbpcap", "no USBPcap: what it is, and a link to its own installer");
  await shot(p, "5-usbpcap");
  await p.evaluate(() => { window.usb = { ok: false, why: "restart" }; }); await p.click("button:text-is('Check again')"); await p.waitForSelector("text=Restart the PC");
  await p.evaluate(() => { window.usb = { ok: true }; window.usbStart = { ok: false, why: "refused", note: "Windows did not let the recording start. Press Yes when it asks." }; }); await p.click("button:text-is('Check again')");
  await p.click("button:text-is('Start recording')"); await p.waitForSelector("[role=alert]");
  ok(/Press Yes/.test(await p.locator("[role=alert]").innerText()), "No to Windows: says to press Yes");
  await p.evaluate(() => { window.usbStart = null; }); await p.click("button:text-is('Start recording')"); await p.waitForSelector(".soulrec-now");
  await shot(p, "6-usb");
  await p.click("button:text-is('Stop and save')");
  await p.evaluate(() => news({ type: "saved", mode: "usb", file: "C:\\b_usb.pcap", bytes: new Uint8Array([1, 2, 3]), files: [], status: {} }));
  ok(await p.evaluate(() => got[0][0] instanceof Uint8Array && got[0][0].length === 3 && got[0][1].mode === "usb"), "saved: onTrace gets the capture's bytes");
  await p.click("button:text(\"Record again\")"); await p.click("[data-go=usb]"); await p.click("button:text-is('Start recording')"); await p.waitForSelector(".soulrec-now");
  await p.evaluate(() => news({ type: "empty", mode: "usb", why: "Your keyboard is not in the recording." }));
  ok(/not in the recording\. Nothing was saved/.test(await text(p)), "nothing in it: back to the start, with why");
  // A file
  const file = async (name, buf) => { await p.setInputFiles("#r input[type=file]", { name, mimeType: "application/octet-stream", buffer: Buffer.from(buf) }); await p.waitForTimeout(100); };
  await file("x.txt", "hello"); ok(/not a recording/.test(await text(p)), "a file that is no recording is refused");
  await file("t.json", JSON.stringify({ format: "soulhe-trace", v: 1, events: [] })); ok(await p.evaluate(() => got.at(-1)[0].v === 1 && got.at(-1)[1].mode === "file"), "a saved recording opens");
  await p.click("button:text(\"Record again\")"); await file("t.pcap", Uint8Array.from([0xd4, 0xc3, 0xb2, 0xa1, 0, 0])); ok(await p.evaluate(() => got.at(-1)[0] instanceof Uint8Array && got.at(-1)[0].length === 6), "a Wireshark file opens");
  await p.evaluate(() => r.destroy()); ok((await text(p)) === "", "destroy cleans up");
  await p.close();

  p = await open({}, false);
  ok((await p.locator(".soulrec-big button").count()) === 1 && /Soul HE program/.test(await text(p)), "a plain browser: only opening a recording, and why");
  await p.close();
  p = await open({ vid: 0x9999 });
  await p.click("[data-go=web]"); ok(await p.locator("button.primary").isDisabled(), "unknown maker: pick one first");
  const sites = await p.evaluate(async () => (await import("./recordui.mjs")).MAKER_SITES);
  ok(sites.length > 20 && new Set(sites.map((s) => s.url)).size === sites.length && sites.every((s) => s.url.startsWith("https://") && s.from && ["web", "maybe", "from", "program"].includes(s.does)), `${sites.length} makers' addresses: https, once each, with their source`);
  await b.close(); srv.close();
  console.log(fails ? `${fails} FAILED` : "all ok");
  process.exit(fails ? 1 : 0);
});
