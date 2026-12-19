const assert = require('node:assert/strict');
const WorldGen = require('../public/js/worldgen');
const Avatar = require('../public/js/avatar');
const { names, layout } = require('../server/photo-layout');

const size = { w: 128, h: 78 };
const index = (x, y) => y * size.w + x;
function flood(w, start) {
  const queue = [start], seen = new Set(queue);
  for (let i = 0; i < queue.length; i++) for (const next of [queue[i] - 1, queue[i] + 1, queue[i] - w.w, queue[i] + w.w]) {
    if (w.solid[next] === '0' && !seen.has(next)) { seen.add(next); queue.push(next); }
  }
  return seen;
}

let total = 0;
for (const name of names) for (let n = 1; n <= 8; n++) for (let i = 0; i < 20; i++) {
  const photo = layout(name), bases = Array.from({ length: n }, (_, j) => ({ id: `b${j}`, color: '#e5483f' }));
  const piles = i === 19 ? 400 : 60;
  const w = WorldGen.generate(i * 7919 + 1, bases, { ...size, photo, piles });
  const start = w.bases[0].spawn, seen = flood(w, index(start.x, start.y));
  assert.equal(w.piles.length, piles);
  assert.ok(w.bases.every(b => seen.has(index(b.spawn.x, b.spawn.y)) && seen.has(index(b.x, b.y))), `${name}: HQ must be reachable`);
  assert.ok(w.piles.every(p => seen.has(index(p.x, p.y)) && w.ground[index(p.x, p.y)] === 's'), `${name}: snow pile must be reachable`);
  assert.ok(w.ground.includes('i'), `${name}: ice must be on the minimap`);
  if (name === 'winter-crossing') {
    const at = (x, y) => index(photo.frame.x + Math.floor((x - 80) * photo.frame.w / 1840), photo.frame.y + Math.floor((y - 148) * photo.frame.h / 1034));
    const bridge = [[627, 760], [751, 717], [877, 658]];
    assert.ok(bridge.every(([x, y]) => seen.has(at(x, y)) && w.ground[at(x, y)] === 'd'), 'both banks and the bridge deck are walkable');
    assert.equal(w.solid[at(800, 735)], '1', 'the river beside the bridge is blocked');
  }
  total++;
}
assert.deepEqual(Avatar.clean({ style: 1, hat: 50, scarf: '1', coat: 2, color: '#000' }), { style: 1, hat: 0, scarf: 0, coat: 2 });
console.log(`${total} maps passed; outfit inputs validated.`);
