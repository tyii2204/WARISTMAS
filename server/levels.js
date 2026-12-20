// Cumulative thresholds, with an increasing cost after the configured table.
function xpFor(level, rows, step, rise = 0) {
  const last = rows.at(-1), n = level - last.level;
  const base = rise && rows.length > 1 ? Math.max(step, last.xp - rows.at(-2).xp) : step;
  return rows[level - 1]?.xp ?? (last.xp + n * base + rise * (n * (n + 1) / 2));
}

function levelFor(xp, rows, step, rise = 0) {
  if (xp < rows.at(-1).xp) return rows.findLast(row => xp >= row.xp).level;
  let low = rows.at(-1).level, high = low + Math.floor((xp - rows.at(-1).xp) / step) + 1;
  while (low + 1 < high) {
    const mid = low + Math.floor((high - low) / 2);
    if (xpFor(mid, rows, step, rise) <= xp) low = mid; else high = mid;
  }
  return low;
}

module.exports = { xpFor, levelFor };
