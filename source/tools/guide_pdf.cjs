// Prints guide/Soul-HE-guide.md as guide/Soul-HE-guide.pdf with Chromium.
//   node source/tools/guide_pdf.cjs [in.md] [out.pdf]
// Run tools/guide_shots.cjs first: a picture that is missing stops it.
// It knows the Markdown the guide uses: headings, lists (one level inside
// another), tables, quotes, pictures, bold, italic, code and links. Pictures
// go in as JPEG, because Chromium keeps those small in a PDF.
const { chromium } = require("playwright");
const fs = require("node:fs"), path = require("node:path");

const GUIDE = path.resolve(__dirname, "../../guide");
const IN = path.resolve(process.argv[2] || path.join(GUIDE, "Soul-HE-guide.md")), OUT = path.resolve(process.argv[3] || path.join(GUIDE, "Soul-HE-guide.pdf"));
const WIDE = 1500, QUALITY = 0.84;

const esc = (t) => t.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
function inline(t) {
  const code = [];
  return esc(t.replace(/`([^`]+)`/g, (_, c) => `\u0001${code.push(c) - 1}\u0001`))
    .replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, '<img alt="$1" data-src="$2">')
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, '<a href="$2">$1</a>')
    .replace(/\*\*(.+?)\*\*/g, "<b>$1</b>").replace(/(^|[^*\w])\*([^*]+)\*/g, "$1<i>$2</i>")
    .replace(/\u0001(\d+)\u0001/g, (_, i) => `<code>${esc(code[i])}</code>`);
}
// The name GitHub gives a heading, so links inside the guide work here too
const slug = (t) => t.toLowerCase().replace(/[^\w\s-]/g, "").trim().replace(/\s+/g, "-");
function markdown(text) {
  const L = text.replace(/\r/g, "").split("\n"), out = [];
  const item = /^(\s*)(?:([-*])|(\d+)\.)\s+(.*)$/;
  let i = 0;
  function list(indent) {
    const [, , bullet, n] = item.exec(L[i]), tag = bullet ? "ul" : "ol";
    let h = `<${tag}${n && n !== "1" ? ` start="${n}"` : ""}>`;
    while (i < L.length) {
      const m = item.exec(L[i]);
      if (!m || m[1].length < indent) break;
      if (m[1].length > indent) { h = h.replace(/<\/li>$/, "") + list(m[1].length) + "</li>"; continue; }
      if (!!m[2] !== !!bullet) break;
      h += `<li>${inline(m[4])}</li>`; i++;
      if (L[i] === "" && item.test(L[i + 1] || "") && item.exec(L[i + 1])[1].length >= indent) i++;
    }
    return `${h}</${tag}>`;
  }
  while (i < L.length) {
    const l = L[i]; let m;
    if (!l.trim()) i++;
    else if ((m = /^(#{1,4})\s+(.*)$/.exec(l))) { out.push(`<h${m[1].length} id="${slug(m[2])}">${inline(m[2])}</h${m[1].length}>`); i++; }
    else if (/^-{3,}$/.test(l)) { out.push("<hr>"); i++; }
    else if (/^>/.test(l)) { const q = []; while (i < L.length && /^>/.test(L[i])) q.push(L[i++].replace(/^>\s?/, "")); out.push(`<blockquote>${markdown(q.join("\n"))}</blockquote>`); }
    else if (/^\|/.test(l)) {
      const rows = []; while (i < L.length && /^\|/.test(L[i])) rows.push(L[i++].replace(/^\||\|\s*$/g, "").split("|").map((c) => inline(c.trim())));
      out.push(`<table><thead><tr>${rows[0].map((c) => `<th>${c}</th>`).join("")}</tr></thead><tbody>${rows.slice(2).map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join("")}</tr>`).join("")}</tbody></table>`);
    } else if (item.test(l)) out.push(list(item.exec(l)[1].length));
    else if ((m = /^!\[([^\]]*)\]\(([^)\s]+)\)$/.exec(l.trim()))) { out.push(`<figure><img alt="${esc(m[1])}" data-src="${esc(m[2])}"></figure>`); i++; }
    else { const p = []; while (i < L.length && L[i].trim() && !/^(#|>|\||!\[)/.test(L[i]) && !item.test(L[i])) p.push(L[i++]); if (!p.length) p.push(L[i++]); out.push(`<p>${inline(p.join(" "))}</p>`); }
  }
  return out.join("\n");
}
const CSS = `@page{size:A4;margin:16mm 16mm 18mm}
*{box-sizing:border-box}body{font:10.5pt/1.5 "Segoe UI","Noto Sans","DejaVu Sans",Arial,sans-serif;color:#1b1d24;margin:0}
h1{font-size:22pt;margin:0 0 8pt}h2{font-size:15pt;margin:20pt 0 6pt;padding-top:8pt;border-top:1px solid #d8dbe4}h3{font-size:12pt;margin:14pt 0 4pt}
h1,h2,h3{line-height:1.25;break-after:avoid}p,ul,ol{margin:0 0 7pt}ul,ol{padding-left:16pt}li{margin:2pt 0}
code{font:9.5pt Consolas,"DejaVu Sans Mono",monospace;background:#eef0f5;padding:1px 3px;border-radius:3px}a{color:#3455c9}
figure{margin:6pt 0 11pt;break-inside:avoid}img{display:block;max-width:100%;max-height:88mm;border-radius:5px;border:1px solid #c9cdd8}
blockquote{margin:8pt 0;padding:7pt 10pt;background:#fff6e0;border:1px solid #ecd9a5;border-radius:5px;break-inside:avoid}blockquote p:last-child{margin:0}
table{width:100%;border-collapse:collapse;margin:4pt 0 10pt;font-size:9.5pt}th,td{text-align:left;vertical-align:top;padding:4pt 6pt;border-bottom:1px solid #d8dbe4}th{background:#f3f4f8}tr{break-inside:avoid}tbody tr:nth-child(-n+3){break-after:avoid}
p:has(+table),p:has(+figure),p:has(+ul),:is(ol,ul):has(+figure){break-after:avoid}li,p{break-inside:avoid}`;   // the words stay with their picture or table

(async () => {
  const text = fs.readFileSync(IN, "utf8"), body = markdown(text), title = /^#\s+(.*)$/m.exec(text)?.[1] || "Soul HE";
  const want = [...body.matchAll(/data-src="([^"]+)"/g)].map((m) => m[1]);
  const gone = want.filter((f) => !fs.existsSync(path.join(path.dirname(IN), f)));
  if (gone.length) throw new Error("pictures missing (run guide_shots.cjs): " + gone.join(", "));
  const b = await chromium.launch(), p = await b.newPage();
  try {
    await p.setContent(`<!doctype html><html lang="en"><meta charset="utf-8"><title>${esc(title)}</title><style>${CSS}</style><body>${body}</body></html>`);
    for (const f of new Set(want)) {
      const type = { ".webp": "image/webp", ".png": "image/png" }[path.extname(f)] || "image/jpeg";
      await p.evaluate(async ([f, b64, type, WIDE, q]) => {
        const i = await createImageBitmap(await (await fetch(`data:${type};base64,${b64}`)).blob()), k = Math.min(1, WIDE / i.width);
        const c = Object.assign(document.createElement("canvas"), { width: Math.round(i.width * k), height: Math.round(i.height * k) }), x = c.getContext("2d");
        x.imageSmoothingQuality = "high"; x.drawImage(i, 0, 0, c.width, c.height);
        for (const e of document.querySelectorAll("img")) if (e.dataset.src === f) { e.src = c.toDataURL("image/jpeg", q); await e.decode(); }
      }, [f, fs.readFileSync(path.join(path.dirname(IN), f)).toString("base64"), type, WIDE, QUALITY]);
    }
    await p.pdf({ path: OUT, preferCSSPageSize: true, printBackground: true, displayHeaderFooter: true, headerTemplate: "<span></span>",
      footerTemplate: `<div style="font:8px Arial;color:#777;width:100%;text-align:center">${esc(title)} · <span class="pageNumber"></span> / <span class="totalPages"></span></div>` });
  } finally { await b.close(); }
  console.log(`made ${path.relative(process.cwd(), OUT)}: ${want.length} pictures, ${Math.round(fs.statSync(OUT).size / 1024)} KB`);
})().catch((e) => { console.error("FAIL", e.message); process.exit(1); });
