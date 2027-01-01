// Self-test for the firmware catcher, run with Electron (xvfb on Linux):
//   SOULHE_CATCHER_TEST=1 xvfb-run -a npx electron tests/catcher_check.js
// A local pretend "maker's updater page" fetches an update list (JSON naming a
// .bin) and a firmware file directly; both must end up saved, nothing else.
const { app } = require("electron");
const http = require("node:http");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const docs = fs.mkdtempSync(path.join(os.tmpdir(), "catcher-"));
app.setPath("documents", docs);
const { openCatcher, looksLikeFirmware, urlsIn } = require("../catcher");

const fw = (seed, n) => { const b = Buffer.alloc(n); for (let i = 0; i < n; i++) b[i] = (i * seed + (i >> 7)) & 255; b.writeUInt32LE(0x20020000, 0); b.writeUInt32LE(0x0802031d, 4); return b; };
const listed = fw(7, 30000), direct = fw(13, 50000);
let fails = 0;
const ok = (c, m) => { console.log((c ? "ok   " : "FAIL ") + m); if (!c) fails++; };

const srv = http.createServer((req, res) => {
  const port = srv.address().port;
  if (req.url === "/") {
    res.setHeader("content-type", "text/html");
    res.end(`<!doctype html><title>Pretend updater</title><p>updater</p><script>
      fetch("/api/firmware/list").then((r) => r.json());
      fetch("/download?id=9", { method: "GET" }).then((r) => r.arrayBuffer());
      fetch("/logo.png").then((r) => r.arrayBuffer());</script>`);
  } else if (req.url === "/api/firmware/list") {
    res.setHeader("content-type", "application/json");
    // as real servers often send it, with escaped slashes
    res.end(`{"data":[{"version":"1.02","file":"http:\\/\\/127.0.0.1:${port}\\/files\\/Mad60_v1.02.bin"}]}`);
  } else if (req.url === "/files/Mad60_v1.02.bin") { res.setHeader("content-type", "application/octet-stream"); res.end(listed); }
  else if (req.url === "/download?id=9") { res.setHeader("content-type", "application/octet-stream"); res.end(direct); }
  else if (req.url === "/logo.png") { res.setHeader("content-type", "image/png"); res.end(fw(3, 20000)); }
  else { res.statusCode = 404; res.end(); }
});

app.whenReady().then(() => srv.listen(0, "127.0.0.1", () => {
  ok(looksLikeFirmware("https://x/a.bin", "", 20000) && !looksLikeFirmware("https://x/a.bin", "", 100), "file-type rules");
  ok(urlsIn('{"file":"https:\\/\\/cdn.x\\/fw\\/K68_v2.hex"}')[0] === "https://cdn.x/fw/K68_v2.hex", "finds firmware links inside an update list");
  const got = [];
  let folder;
  try { ({ folder } = openCatcher(`http://127.0.0.1:${srv.address().port}/`, (m) => { if (m.type === "caught") got.push(m.item); })); }
  catch (e) { ok(false, "open: " + e.message); }
  let threw = false;
  try { openCatcher("http://example.com/", () => {}); } catch { threw = true; }
  ok(threw, "refuses a plain-http address on the internet");
  threw = false;
  try { openCatcher(`http://127.0.0.1:${srv.address().port}/`, () => {}); } catch { threw = true; }
  ok(threw, "a second maker's page is refused while one is open");
  // Up to 25 s for the two files on a busy computer, then two more seconds for anything that should not have come.
  const t0 = Date.now();
  const look = () => {
    if (got.length < 2 && Date.now() - t0 < 25000) return void setTimeout(look, 200);
    setTimeout(judge, 2000);
  };
  const judge = () => {
    const names = got.map((g) => g.name).sort();
    console.log("     caught:", names.join(", "), "in", folder);
    ok(got.some((g) => g.size === listed.length && fs.readFileSync(g.file).equals(listed)), "kept the file the update list named (without pressing update)");
    ok(got.some((g) => g.size === direct.length && fs.readFileSync(g.file).equals(direct)), "kept the firmware the page fetched itself");
    ok(got.length === 2, "kept nothing else (not the logo)");
    ok(fs.existsSync(path.join(folder, "caught.txt")) && /sha256/.test(fs.readFileSync(path.join(folder, "caught.txt"), "utf8")), "wrote caught.txt with each file's sha256");
    console.log(fails ? `${fails} FAILED` : "all ok");
    app.exit(fails ? 1 : 0);
  };
  look();
}));
