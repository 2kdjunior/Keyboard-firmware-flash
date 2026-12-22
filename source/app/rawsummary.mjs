// Descriptive statistics only. A split triple cannot tell which conversion was correct.
export function summarizeTrace({rows, trigger}) {
  if (!rows.length) return "No samples recorded.";
  const range = values => Math.max(...values) - Math.min(...values);
  const valid = rows.filter(r => !(r.flags & 128));
  const spread = valid.map(r => range([r.adc1, r.adc2, r.adc3]));
  const gaps = rows.filter((r,i) => i && ((r.seq - rows[i-1].seq) >>> 0) !== 1).length;
  const stats = [
    "Input range " + range(rows.map(r => r.input)) + " counts",
    "filtered range " + range(rows.map(r => r.filtered)) + " counts",
    "rest range " + range(rows.map(r => r.rest)) + " counts",
    valid.length ? "largest within-scan ADC spread " + Math.max(...spread) + " counts" : "no verified ADC triples",
    rows.filter(r => r.flags & 64).length + " samples changed by the spike gate",
    (rows.length - valid.length) + " unverified triples",
    gaps + " sequence discontinuities"
  ];
  const t = rows[trigger];
  if (t) {
    const last = rows[trigger - 1];
    stats.unshift((t.flags & 1 ? "Press" : "Release") + " at sample " + trigger +
      (t.flags & 32 ? " via Intent Trigger" : "") +
      (last ? " (input " + last.input + " → " + t.input +
        ", filtered " + last.filtered + " → " + t.filtered + ")" : ""));
  }
  return stats.join(". ") + ".";
}
