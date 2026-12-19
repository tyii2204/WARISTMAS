const assert = require('node:assert/strict');
const test = require('node:test');
const W = require('../public/js/worldgen');
const M = require('../public/js/motion');

for (const scene of W.scenes) test(`${scene}: connected headquarters, visible terrain and accessible piles`, () => {
  for (let teams = 1; teams <= 8; teams++) for (let seed = 1; seed <= 30; seed++) {
    const w = W.generate(seed, Array.from({ length: teams }, (_, id) => ({ id, color: '#fff' })), { ...W.winterSize(teams), scene, piles: 60 });
    const pt = (x, y) => y * w.w + x;
    const { x, y } = w.bases[0].spawn;
    const q = [pt(x, y)], seen = new Set(q);
    for (const i of q) for (const j of [i - 1, i + 1, i - w.w, i + w.w]) {
      if (!seen.has(j) && w.solid[j] === '0' && !W.feetBlocked(w, j % w.w * 16 + 8, Math.floor(j / w.w) * 16 + 10)) { seen.add(j); q.push(j); }
    }
    for (const b of w.bases) {
      assert.ok(seen.has(pt(b.spawn.x, b.spawn.y)) && seen.has(pt(b.door.x, b.door.y)));
      assert.ok(seen.has(pt(b.x, b.y + 1)));
      assert.ok(W.feetBlocked(w, (b.x + W.HQ.left) * 16 + 8, b.y * 16 + 10));
    }
    assert.equal(w.piles.length, 60);
    for (const p of w.piles) { assert.ok(seen.has(pt(p.x, p.y))); assert.ok(!w.bases.some(b => W.inHQ(b, p.x, p.y))); }
    const tree = w.objects.find(o => o.t === 'tree' && !o.edge);
    assert.ok(W.solidAt(w, tree.x * 16 + 8, tree.y * 16 + 9));
    assert.ok(!W.solidAt(w, tree.x * 16 + 1, tree.y * 16 + 9));
    const ice = w.ground.indexOf('i');
    assert.notEqual(ice, -1);
    if (w.bridge) {
      const b = w.bridge;
      for (let dx = -4; dx <= 4; dx++) {
        assert.equal(w.ground[pt(b.x + dx, b.y)], 'c');
        assert.ok(seen.has(pt(b.x + dx, b.y)));
        assert.ok(W.feetBlocked(w, (b.x + dx) * 16 + 8, (b.y + 2) * 16 + 10));
      }
      assert.ok([...w.ground].some((tile, i) => tile === 'i' && seen.has(i) && W.inWater(w, i % w.w * 16 + 8, Math.floor(i / w.w) * 16 + 10)));
      assert.ok(!W.inWater(w, b.x * 16 + 8, b.y * 16 + 10));
    } else {
      assert.ok([...w.ground].some((tile, i) => tile === 'i' && seen.has(i)));
    }
  }
});

test('throw force controls initial speed, range and mild deceleration', () => {
  const weak = M.throwProfile(.2, 48, 220, 260), strong = M.throwProfile(1, 48, 220, 260);
  assert.ok(weak.range < strong.range && weak.v0 < strong.v0);
  assert.equal(M.ballSpeed(strong.v0, strong.range, strong.range), strong.v0);
  assert.equal(M.ballSpeed(strong.v0, strong.range, 0), strong.v0 * .88);
});

test('tackle checks the full path and cannot cross a wall', () => {
  assert.ok(M.sweptHit(0, 0, 40, 0, 22, 14, 18, () => false));
  assert.ok(!M.sweptHit(0, 0, 40, 0, 22, 14, 18, (x, y) => y >= 6 && y <= 10));
});

test('remote movement advances immediately and caps prediction', () => {
  const p = [1, 100, 100]; p[11] = 120;
  const track = M.updateRemote(null, p, 1000, () => false);
  assert.ok(M.remoteAt(track, 1008, () => false).x > 100);
  assert.equal(M.remoteAt(track, 1500, () => false).x, 109);
  assert.equal(M.remoteAt(track, 1033, x => x > 103).x, 100);
});
