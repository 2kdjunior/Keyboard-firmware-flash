// Test page: "Save a report". One text file a person helping can read: which
// keyboard, what is set, and what the checks on this page found. It counts
// presses per key; the order keys were pressed in is never in it (that could
// be a password).
export function testReport(ctx, { keyTest, speed, calib, ghost, desk, pressure, events, firmware, program, settings }) {
  const L = [], line = (...a) => L.push(...a), name = (k) => ctx.keyName(k), mm = (u) => `${ctx.toMm(u, ctx.travelUm).toFixed(2)} mm`;
  const list = (ks) => ks.map(name).join(", ");
  line("Soul HE: keyboard report", `When: ${new Date().toLocaleString()}`, `Keyboard: ${ctx.kbName || "?"}${ctx.pretend ? " (pretend: nothing real was measured)" : ""}`, `Firmware: ${firmware || "?"}`, `Program: ${program || "?"}`, `Profile ${ctx.profile + 1}: ${settings || "?"}`, ...(speed ? [`Keyboard speed: ${speed}`] : []), "");
  line("1. Does every key work?");
  if (!keyTest) line("   Not tested. (Test, Check keys, Test every key)");
  else line(keyTest.missing.length ? `   ${keyTest.missing.length} of ${ctx.N} keys did not answer: ${list(keyTest.missing)}` : `   Yes, all ${ctx.N} keys answered.`);
  line("", "2. Is any key noisy or weak?");
  if (!calib?.result) line("   Not checked. (Test, Check keys, Check my keys)");
  else {
    line(`   ${calib.verdict.text}`);
    for (const r of calib.result.keys) if (r.grade !== "quiet" || !r.reached || r.odd)
      line(`   ${name(r.k)}: ${[r.grade === "noisy" ? "noisy" : r.grade === "some" ? "a little noisy" : r.none === "moved" ? "moved with nobody touching it" : r.none ? "range not measured" : "", !r.reached ? "not pressed all the way" : "", r.odd ? `reads ${Math.round(r.ratio * 100)}% of the usual range` : ""].filter(Boolean).join(", ")}. ${r.none ? "No safe point" : `Safe from ${r.mm.toFixed(2)} mm`}, fires at ${mm(ctx.act[r.k]?.point ?? 0)}. Noise ${r.pp} counts, range ${r.span}.`);
  }
  line("", "3. Does one key set off its neighbour?");
  if (!ghost?.report) line("   Not checked. (Test, Check keys, Check for ghosts)");
  else line(`   ${ghost.verdict.text.replace(/<[^>]+>/g, "")}`);
  line("", "4. Do presses count the way they are meant?");
  const sc = events?.score || [];
  if (!sc.length) line("   Nothing followed yet. (Test, What fired)");
  else {
    const v = events.verdict;
    line(`   ${v ? `${v.text} ${v.next}`.trim() : "No presses yet."}`, "   Counts per key, not the order they were pressed in:");
    for (const s of sc.slice(0, 30)) line(`   ${name(s.key).padEnd(8)} ${s.presses} presses, ${s.early} early, ${s.caught + s.marked} by mistake, ${s.dropped} missed, ${s.held} held back, ${s.brushes} brushes${s.depth === null ? "" : `, usually fires at ${mm(s.depth)}`}`);
  }
  line("", "5. Does a key press by itself? Does the desk change it?");
  if (!desk?.report) line("   Not checked. (Test, Check keys, A key presses by itself?)");
  else line(...desk.report.map((t) => `   ${t}`));
  // 4.0: the pressure check (pressurecheck.mjs). Left out of the report until it has been run
  if (pressure?.report) line("", "6. How much does the floor under a key give? (for Rapid Trigger +)", ...pressure.report.map((t) => `   ${t}`));
  if (ghost?.report) line("", "---- Ghost check in full", ghost.report);
  return L.join("\n") + "\n";
}

export async function saveText(ctx, file, text) {
  if (ctx.desktop?.saveInfo) { const where = await ctx.desktop.saveInfo(file, text); return `Saved the report in ${where} and opened it.`; }
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type: "text/plain" })); a.download = file; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  return `Saved the report as ${file}.`;
}
