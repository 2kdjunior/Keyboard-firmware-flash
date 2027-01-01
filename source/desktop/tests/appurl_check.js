// The program's own addresses (appurl.js), plain Node.
//   node desktop/tests/appurl_check.js
const path = require("node:path");
const { ORIGIN, isOurUrl, fileFromAppUrl, bundledFile, savedPath, bytesWithin } = require("../appurl");

let fails = 0;
const ok = (c, m) => { console.log((c ? "ok   " : "FAIL ") + m); if (!c) fails++; };
const web = path.resolve("/opt/soul/web");

ok(ORIGIN === "app://soul", "origin is app://soul");
ok(isOurUrl("app://soul/index.html") && isOurUrl("app://soul/") && isOurUrl("app://soul") && isOurUrl("app://SOUL/index.html"), "the program's own pages");
ok(!isOurUrl("app://soul.evil/index.html") && !isOurUrl("app://soul.example/") && !isOurUrl("app://other/index.html"), "a host that only starts with soul is refused");
ok(!isOurUrl("app://soul:80/index.html") && !isOurUrl("app://soul:443/") && !isOurUrl("app://soul./index.html"), "a port or a trailing dot is another host");
ok(!isOurUrl("https://soul/index.html") && !isOurUrl("file:///index.html") && !isOurUrl("not a url") && !isOurUrl(null), "the web, a file, and rubbish are refused");

ok(fileFromAppUrl(web, "app://soul/index.html").file === path.join(web, "index.html"), "index.html is served");
ok(fileFromAppUrl(web, "app://soul/").file === path.join(web, "index.html"), "the origin itself is index.html");
ok(fileFromAppUrl(web, "app://soul/firmware/Soul.bin").file === path.join(web, "firmware", "Soul.bin"), "a firmware file under web/");
ok(fileFromAppUrl(web, "app://SOUL/index.html").file === path.join(web, "index.html"), "the host in capitals is the same host");
ok(fileFromAppUrl(web, "app://soul.evil/index.html").status === 403 && fileFromAppUrl(web, "app://soul:80/index.html").status === 403, "another host or a port is not served");
ok(fileFromAppUrl(web, "app://soul/%2e%2e%2fmain.js").status === 403 && fileFromAppUrl(web, "app://soul/foo/%2e%2e%2f%2e%2e%2fmain.js").status === 403, "a path out of web/ is refused");
ok(fileFromAppUrl(web, "app://soul/%E0%A4%A").status === 400, "a broken encoding is refused");

ok(bundledFile(web, "firmware/Soul.bin") === path.join(web, "firmware", "Soul.bin"), "bundled: a firmware path");
let threw = false; try { bundledFile(web, "../main.js"); } catch { threw = true; }
ok(threw, "bundled: main.js is refused");
threw = false; try { bundledFile(web, "firmware/../../main.js"); } catch { threw = true; }
ok(threw, "bundled: a path that walks out is refused");
threw = false; try { bundledFile(web, "index.html"); } catch { threw = true; }
ok(threw, "bundled: a page file is refused");

const docs = path.resolve("/home/you/Documents/Soul HE");
ok(savedPath(docs, path.join(docs, "stock-backup", "a.bin")) === path.join(docs, "stock-backup", "a.bin"), "saved: a file in the program's folder");
ok(savedPath(docs, docs) === docs, "saved: the folder itself");
ok(savedPath(docs, path.join(docs, "..", "other.bin")) === null, "saved: a neighbour folder is refused");
ok(savedPath(docs, path.join(docs + "-evil", "a.bin")) === null, "saved: a folder whose name starts the same is refused");

(async () => {
  const small = await bytesWithin(new Response(Buffer.alloc(100, 7)), 200);
  ok(small && small.length === 100 && small[0] === 7, "bytesWithin: a small body comes back");
  const over = await bytesWithin(new Response(Buffer.alloc(300)), 200);
  ok(over === null, "bytesWithin: a body bigger than the limit is dropped");
  const headed = await bytesWithin(new Response(Buffer.alloc(10), { headers: { "content-length": "9999" } }), 200);
  ok(headed === null, "bytesWithin: a Content-Length over the limit is refused before reading");
  console.log(fails ? `${fails} FAILED` : "all ok");
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error("FAIL", e); process.exit(1); });
