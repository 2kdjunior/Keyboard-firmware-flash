// The program's own pages live at app://soul/… and nowhere else. A host that
// only starts with "soul" (app://soul.example) is a different origin: it must
// not load these files, must not talk to the program, and must not navigate
// the window. Path checks keep a request inside web/ or firmware/.
const path = require("node:path");

const ORIGIN = "app://soul";
const HOST = "soul";

function isOurUrl(url) {
  try {
    const u = new URL(String(url));
    // host, not hostname: a port (app://soul:80) is another origin. Host names
    // are not case-sensitive; Node leaves a custom scheme's host as written.
    return u.protocol === "app:" && u.host.toLowerCase() === HOST;
  } catch { return false; }
}

// A file the protocol may serve, or { status } to refuse
function fileFromAppUrl(web, url) {
  if (!isOurUrl(url)) return { status: 403 };
  let rel;
  try { rel = decodeURIComponent(new URL(url).pathname).replace(/^\/+/, ""); }
  catch { return { status: 400 }; }
  if (!rel || rel.endsWith("/")) rel = (rel || "") + "index.html";
  const root = path.resolve(web);
  const file = path.resolve(root, rel);
  if (file !== root && !file.startsWith(root + path.sep)) return { status: 403 };
  return { file };
}

// A bundled firmware path from the page, inside web/firmware
function bundledFile(web, rel) {
  const root = path.resolve(web, "firmware");
  const file = path.resolve(web, String(rel || ""));
  if (file !== root && !file.startsWith(root + path.sep)) throw new Error("not a bundled firmware file");
  return file;
}

// A file or folder under Documents\Soul HE
function savedPath(docsRoot, p) {
  const root = path.resolve(docsRoot);
  const file = path.resolve(String(p || ""));
  if (file !== root && !file.startsWith(root + path.sep)) return null;
  return file;
}

// The body of a fetch, or null when it is bigger than max. Stops reading at
// that size so a bad reply cannot fill memory.
async function bytesWithin(res, max) {
  const said = Number(res.headers?.get?.("content-length"));
  if (Number.isFinite(said) && said > max) return null;
  if (!res.body || typeof res.body.getReader !== "function") {
    const buf = Buffer.from(await res.arrayBuffer());
    return buf.length > max ? null : buf;
  }
  const reader = res.body.getReader();
  const chunks = [];
  let n = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    n += value.byteLength;
    if (n > max) { try { await reader.cancel(); } catch { /* already stopped */ } return null; }
    chunks.push(Buffer.from(value));
  }
  return Buffer.concat(chunks, n);
}

module.exports = { ORIGIN, HOST, isOurUrl, fileFromAppUrl, bundledFile, savedPath, bytesWithin };
