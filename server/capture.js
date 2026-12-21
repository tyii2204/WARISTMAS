const Eco = require('./economy');

const RANGE = 42;
const COLORS = ['#ff6c78', '#72d9ff', '#ffd567', '#ce9bff', '#83ecae'];
const keys = ['KeyE', 'KeyF', 'KeyG', 'KeyH'];
const enabled = room => room.settings.variant === 'capture';
const pickupKey = room => keys[room.cfg.capture?.pickupKey] || keys[0];
const fail = error => ({ ok: false, error });
const shared = ['treeValue', 'treeGuard'];
const upgrades = {
  ornamentCarry: { label: '장식 운반 한도', step: 1, base: 700 },
  treeValue: { label: '장식 가치', step: 5, base: 900 },
  treeGuard: { label: '장식 보호', step: 250, base: 750 }
};
const price = (id, to) => upgrades[id].base * (to - 1);
const side = (room, uid) => room.players.get(uid)?.team;
const state = room => room.game.capture;
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const capacity = (room, uid) => Eco.level(room.game.inv.get(uid), 'ornamentCarry');
const fill = (c, n) => Array.from({ length: n + 1 }, (_, i) => ({ id: ++c.seq, slot: i, star: i === n, color: i === n ? '#ffe679' : COLORS[i % COLORS.length] }));

function beginRound(room) {
  const g = room.game;
  const c = g.capture ||= { seq: 0, teams: {}, drops: [], deliveries: new Map() };
  c.drops = [];
  c.center = { items: fill(c, 14) };
  for (const b of g.world.bases) {
    const t = c.teams[b.id] ||= { items: fill(c, 9), growth: {} };
    const members = [...room.players.values()].filter(p => p.team === b.id);
    for (const p of members) {
      const inv = Eco.invOf(room, p.userId);
      if (g.round === 1) inv.gold = 7000;
      else Eco.credit(inv, Math.floor(t.items.length * 2000 / members.length), false);
    }
  }
}

function tree(room, id) { const c = state(room); return id === 'center' ? c.center : c.teams[id]; }
function target(t) { return t.items.find(x => !x.star) || t.items[0]; }
function eligible(room, uid, s, now) {
  return !!(room.game.phase === 'battle' && room.players.get(uid)?.connected && s && !s.dead && !s.slide && !s.knock &&
    now >= Math.max(s.freezeUntil || 0, s.stunUntil || 0, s.downUntil || 0, s.stuckUntil || 0));
}
function hold(s, item, free) {
  (s.ornaments ||= []).push({ ...item, free });
  s.throwCharge = null;
}
function act(room, uid, name, p) {
  const g = room.game, s = g.pos.get(uid), t = Date.now(), c = state(room);
  if (!c || !eligible(room, uid, s, t)) return fail('지금은 장식을 가져갈 수 없어요');
  if ((s.ornaments?.length || 0) >= capacity(room, uid)) return fail('더 들 수 없어요. 우리 팀 트리로 가져가세요');
  const mine = side(room, uid);
  if (name === 'ornamentPickup') {
    const i = c.drops.findIndex(d => d.id === p.id && dist(s, d) <= 30);
    if (i < 0) return fail('주울 장식이 가까이에 없어요');
    const [d] = c.drops.splice(i, 1);
    hold(s, d.item, d.from !== mine || d.item.free);
    return { ok: true, msg: '장식을 주웠어요' };
  }
  const loc = g.world.trees.find(x => x.id === p.id && x.id !== mine && dist(s, x) <= RANGE);
  if (!loc) return fail('트리 가까이에서 장식을 떼어 주세요');
  const stash = tree(room, loc.id), item = target(stash);
  if (!item) return fail('이 트리에는 남은 장식이 없어요');
  if (s.unhook) return { ok: true };
  const ms = (loc.id === 'center' ? 750 : 1150) + (Eco.level(stash, 'treeGuard') - 1) * upgrades.treeGuard.step;
  s.unhook = { tree: loc.id, item: item.id, startsAt: t, endsAt: t + ms };
  return { ok: true };
}

function speed(s) {
  const n = s.ornaments?.filter(o => !o.free).length || 0;
  return 1 - (n ? Math.min(30, 2 + 4 * (n - 1)) / 100 : 0);
}

function spill(room, uid, s, blocked) {
  const c = state(room); if (!c) return;
  s.unhook = null;
  const items = s.ornaments || [];
  items.forEach((item, i) => {
    let x = s.x, y = s.y;
    for (let j = 0; j < 8; j++) {
      const a = (i * 2.4) + j * Math.PI / 4, dx = Math.cos(a) * (16 + i % 3 * 5), dy = Math.sin(a) * (16 + i % 3 * 5);
      if (!blocked(s.x + dx, s.y + dy) && !blocked(s.x + dx / 2, s.y + dy / 2)) { x += dx; y += dy; break; }
    }
    c.drops.push({ id: item.id, item, from: side(room, uid) || s.captureSide, x, y });
  });
  s.ornaments = [];
}

function tick(room, now) {
  const g = room.game, c = state(room);
  for (const [uid, s] of g.pos) {
    const mine = side(room, uid);
    if (!eligible(room, uid, s, now)) { s.unhook = null; continue; }
    const loc = g.world.trees.find(x => x.id === mine);
    if (loc && s.ornaments?.length && dist(s, loc) <= RANGE) {
      for (const { free, ...o } of s.ornaments) c.teams[mine].items.push(o);
      c.deliveries.set(uid, (c.deliveries.get(uid) || 0) + value(s.ornaments));
      s.ornaments = [];
    }
    const u = s.unhook; if (!u) continue;
    const src = g.world.trees.find(x => x.id === u.tree), stash = tree(room, u.tree);
    if (!src || dist(s, src) > RANGE || target(stash)?.id !== u.item || (s.ornaments?.length || 0) >= capacity(room, uid)) { s.unhook = null; continue; }
    if (now < u.endsAt) continue;
    const i = stash.items.findIndex(x => x.id === u.item);
    if (i >= 0) hold(s, stash.items.splice(i, 1)[0], false);
    s.unhook = null;
  }
}

function upgrade(room, uid, p) {
  const id = p.stat;
  if (!Object.hasOwn(upgrades, id)) return fail('없는 강화예요');
  const inv = Eco.invOf(room, uid), holder = shared.includes(id) ? state(room).teams[side(room, uid)] : inv;
  const next = Eco.level(holder, id) + 1;
  if (next > 10) return fail('최대 단계예요');
  const cost = price(id, next);
  if (inv.gold < cost && !room.game.unlimited?.has(uid)) return fail('골드가 부족해요');
  if (!room.game.unlimited?.has(uid)) inv.gold -= cost;
  holder.growth[id] = next;
  return { ok: true };
}

const value = items => items.reduce((sum, o) => sum + (o.star ? 300 : 100), 0);
const score = t => Math.round(value(t.items) * (1 + (Eco.level(t, 'treeValue') - 1) * .05));
function rows(room) {
  return room.game.world.bases.map(b => {
    const t = state(room).teams[b.id];
    return { id: b.id, name: b.name, color: b.color, score: score(t), count: t.items.length };
  }).sort((a, b) => b.score - a.score);
}
function view(room, uid) {
  const c = state(room), s = room.game.pos.get(uid), inv = room.game.inv.get(uid), myTree = c.teams[side(room, uid)];
  return { trees: room.game.world.trees.map(loc => ({ ...loc, items: tree(room, loc.id).items.map(o => [o.star, o.color, loc.id === 'center' ? o.slot : null]) })),
    drops: c.drops.map(d => [d.id, d.x, d.y, d.item.star, d.item.color]), carrying: Object.fromEntries([...room.game.pos].filter(([, p]) => p.ornaments?.length).map(([id, p]) => [id, p.ornaments.map(o => [o.star, o.color])])),
    counts: Object.fromEntries(Object.entries(c.teams).map(([id,t]) => [id,t.items.length])), cap: capacity(room, uid), unhook: s?.unhook || null,
    levels: { ornamentCarry: Eco.level(inv, 'ornamentCarry'), treeValue: Eco.level(myTree, 'treeValue'), treeGuard: Eco.level(myTree, 'treeGuard') } };
}

module.exports = { enabled, RANGE, pickupKey, beginRound, act, speed, spill, tick, upgrade, rows, view, upgrades, price };
