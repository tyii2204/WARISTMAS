(function (root, make) {
  if (typeof module === 'object' && module.exports) module.exports = make();
  else root.WinterMotion = make();
})(typeof self === 'undefined' ? this : self, function () {
  const clamp = (n, low, high) => Math.max(low, Math.min(high, n));
  function throwProfile(strength, min, max, speed) {
    const force = typeof strength === 'number' && Number.isFinite(strength) ? clamp(strength, 0, 1) : 1;
    const v0 = speed * (.44 + force * .56);
    const range = min + (max - min) * Math.pow(force, 1.12);
    return { v0, range };
  }
  function ballSpeed(v0, range, left) { return v0 * (.88 + .12 * clamp(left / range, 0, 1)); }
  function sweptHit(x, y, nx, ny, px, py, radius, solid) {
    const dx = nx - x, dy = ny - y;
    const k = clamp(((px - x) * dx + (py - y) * dy) / (dx * dx + dy * dy || 1), 0, 1);
    const a = x + k * dx, b = y + k * dy, d = Math.hypot(px - a, py - b);
    if (d > radius) return false;
    const checks = Math.max(1, Math.ceil(d / 2));
    for (let i = 0; i <= checks; i++) if (solid(a + (px - a) * i / checks, b + (py - b) * i / checks)) return false;
    return true;
  }
  // Consume the newest authoritative position immediately and advance only by its known velocity.
  function remoteAt(track, now, blocked) {
    const age = clamp(now - track.at, 0, 75), dt = age / 1000;
    const settle = Math.max(0, 1 - age / 45);
    const dx = track.vx * dt, dy = track.vy * dt;
    const x = track.x + (blocked(track.x + dx, track.y) ? 0 : dx);
    const y = track.y + (blocked(x, track.y + dy) ? 0 : dy);
    const ax = x + track.errX * settle, ay = y + track.errY * settle;
    return !blocked(ax, ay) ? { x: ax, y: ay } : { x, y };
  }
  function updateRemote(old, row, now, blocked) {
    const track = { x: row[1], y: row[2], vx: row[11] || 0, vy: row[12] || 0, at: now, errX: 0, errY: 0 };
    if (old) {
      const prev = remoteAt(old, now, blocked);
      if (Math.hypot(prev.x - track.x, prev.y - track.y) < 20) {
        track.errX = prev.x - track.x; track.errY = prev.y - track.y;
      }
    }
    return track;
  }
  return { throwProfile, ballSpeed, sweptHit, remoteAt, updateRemote };
});
