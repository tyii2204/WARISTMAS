const assert = require('node:assert/strict');
const test = require('node:test');
const definitions = require('../server/defaultConfig');
const Game = require('../server/game');
const Eco = require('../server/economy');
const Combat = require('../server/combat');
const World = require('../public/js/worldgen');
const Scoring = require('../server/scoring');

function setup(phase = 'gather', ids = [1, 2]) {
  const cfg = Object.fromEntries(Object.entries(definitions.settings).map(([k, s]) => [k, Object.fromEntries(Object.entries(s.items).map(([id, r]) => [id, r.value]))]));
  cfg.tables = structuredClone(Object.fromEntries(Object.entries(definitions.tables).map(([k, s]) => [k, s.rows])));
  cfg.snowman.meltTotalPct = 0; cfg.boss.chance = 0;
  const players = new Map(ids.map(id => [id, { userId: id, username: `플레이어${id}`, connected: true }]));
  const room = { cfg, players, settings: { mode: 'solo', battleSec: 150 }, timers: {}, id: 'test', game: { round: 1, phase } };
  Game.create(room, null, [], []); Game.stop(room); Game.onPhase(room, phase);
  return room;
}
function floor(room, predicate = () => true) {
  const w = room.game.world;
  for (let i = 0; i < w.ground.length; i++) {
    const x = i % w.w * 16 + 8, y = Math.floor(i / w.w) * 16 + 10;
    if (!World.feetBlocked(w, x, y) && predicate(x, y)) return { x, y };
  }
  throw new Error('no test position');
}

test('formal matches add three reachable snow piles per starting player', () => {
  for (const ids of [[1, 2], [1, 2, 3, 4, 5, 6]]) {
    const r = setup('gather', ids);
    assert.equal(r.game.piles.length, r.cfg.gather.snowpileCount + ids.length * 3);
  }
});

test('stamina purchase raises the player cap and phase refill, but not teammates’ caps', () => {
  const r = setup(), g = r.game, inv = Eco.invOf(r, 1), s = g.pos.get(1), base = g.world.bases[0];
  const max = r.cfg.stamina.max, bonus = r.cfg.growth.stamina;
  r.cfg.shop.openInGather = 1;
  Object.assign(s, { x: base.x * 16 + 8, y: base.y * 16 + 12, st: max - 20 });
  inv.gold = 9999;
  assert.ok(Game.action(r, 1, 'upgrade', { stat: 'stamina' }).ok);
  assert.equal(s.st, max + bonus - 20);
  assert.equal(Game.snapshotFor(r, 1, false).my.stMax, max + bonus);
  assert.equal(Game.snapshotFor(r, 2, false).my.stMax, max);
  g.phase = 'prepare'; Game.onPhase(r, 'prepare');
  assert.equal(g.pos.get(1).st, max + bonus);
  assert.equal(g.pos.get(2).st, max);
});

test('restored team gold score sums all contributors, including leavers', () => {
  const r = setup('gather', [1, 2, 3]);
  r.settings.mode = 'team'; r.cfg.score.gold = 2;
  r.players.get(1).team = r.players.get(2).team = 'p1';
  r.players.delete(3); r.game.sideOfLeft[3] = 'p1';
  Eco.addStat(r, 1, 'sold', 300); Eco.addStat(r, 3, 'sold', 150);
  assert.equal(Scoring.sides(r).find(x => x.id === 'p1').breakdown.earned, 900);
});

test('settlement display omits disabled weights, but keeps loot if either setting is active', () => {
  const r = setup('battle');
  Object.assign(r.cfg.score, { damage: 0, gold: 0, meltPenalty: 0, vaultGold: 0, loot: 0, lootGold: 0.3 });
  const expected = ['kill', 'finalKill', 'death', 'snowman', 'loot'];
  assert.deepEqual(Combat.result(r).scoreFields, expected);
  assert.deepEqual(Combat.finalStandings(r).scoreFields, expected);
  r.cfg.score.lootGold = 0;
  assert.deepEqual(Scoring.enabledFields(r.cfg.score), expected.slice(0, -1));
});

test('projectile knockback moves away, stops at a wall and reports applied damage only', () => {
  const r = setup('battle'), g = r.game, s = g.pos.get(2), dx = 1;
  r.cfg.combat.hitPushPx = 12; r.cfg.combat.hitPushMs = 130;
  Object.assign(s, floor(r, (x, y) => [0, 4, 8, 12].every(n => !World.feetBlocked(g.world, x + n, y))));
  const x = s.x, y = s.y;
  s.invulnUntil = Date.now() + 1000;
  assert.equal(Combat.damage(r, 2, 9, 1, 'basic', { dx, dy: 0 }), false);
  assert.equal(g.fx.length, 0);
  s.invulnUntil = 0;
  assert.equal(Combat.damage(r, 2, 9.5, 1, 'basic', { dx, dy: 0 }), true);
  assert.equal(g.fx.at(-1).d, 9.5);
  for (let i = 0; i < 5; i++) Game.tick(r);
  assert.ok(Math.abs(s.x - x - 12) < .01); assert.equal(s.y, y); assert.equal(s.knock, null);
  Combat.damage(r, 2, 9, 1, 'basic', { dx, dy: 0 });
  Combat.advanceKnock(s, .13, nx => nx > x + 16);
  assert.ok(s.x > x + 12 && s.x <= x + 16); assert.equal(s.knock, null);
  r.cfg.combat.hitPushPx = 0;
  s.hp = 3;
  Combat.damage(r, 2, 30, 1, 'ult', { dx, dy: 0 });
  assert.equal(g.fx.filter(f => f.k === 'hit').at(-1).d, 3);
});

test('both bosses hide poise, cancel a windup on stagger and resume afterwards', () => {
  for (const type of ['santa', 'grinch']) {
    const r = setup('battle'), g = r.game;
    r.cfg.boss.poise = 9;
    r.cfg.tables.snowballs.find(b => b.id === 'basic').damage = 5;
    assert.ok(Combat.spawnBoss(r, type).ok);
    const boss = g.boss, m = g.bossMove;
    const shot = () => {
      g.balls.push({ x: boss.x - 3, y: boss.y - 12, dx: 1, dy: 0, v0: 100, power: 1, left: 40, range: 40, owner: 1, type: 'basic' });
      Combat.tick(r, .03);
    };
    const aim = boss.aim = { at: Date.now() + 3000, dx: 1, dy: 0 };
    shot(); assert.equal(boss.aim, aim); assert.equal(m.poise, 4);
    assert.equal(m.knock.dx, 1); assert.ok(m.knock.px > 0);
    assert.equal(g.fx.find(f => f.k === 'hit' && f.boss)?.boss, type);
    m.poiseAt = 0;
    shot(); assert.equal(m.poise, 4, 'an idle gap replenishes poise');
    shot(); assert.equal(boss.aim, null); assert.equal(g.fx.filter(f => f.k === 'stagger').length, 1);
    const visible = Combat.snapExtra(r, 1).boss;
    assert.equal(visible.staggered, true); assert.equal('poise' in visible, false); assert.equal('staggerUntil' in visible, false);
    shot(); assert.equal(g.fx.filter(f => f.k === 'stagger').length, 1, 'cannot chain stagger during recovery');
    m.staggerUntil = 0; m.poiseAt = 0;
    assert.equal(Combat.snapExtra(r, 2).boss.staggered, false);
  }
});

test('a swept tackle reaches the boss once and charges less than a snowball hit', () => {
  const r = setup('battle'), g = r.game, s = g.pos.get(1);
  r.cfg.combat.ultChargePerSec = 0;
  const point = floor(r, (x, y) => [0, 8, 16, 24, 32, 40].every(n => !World.feetBlocked(g.world, x + n, y) && !World.inWater(g.world, x + n, y)));
  assert.ok(Combat.spawnBoss(r, 'santa').ok);
  const boss = g.boss, hp = boss.hp;
  g.bossMove = null; Object.assign(s, point); Object.assign(boss, { x: point.x + 31, y: point.y, nextAt: Infinity });
  assert.ok(Game.action(r, 1, 'tackle', { dx: 1, dy: 0 }).ok);
  for (let i = 0; i < 12; i++) Game.tick(r);
  const dealt = r.cfg.gather.tackleDamage;
  assert.equal(boss.hp, hp - dealt);
  assert.equal(s.ult, dealt * r.cfg.combat.ultChargePerDamage * .35);
  s.ult = 0; r.cfg.tables.snowballs.find(b => b.id === 'basic').damage = dealt;
  assert.equal(Combat.hitBoss(r, { owner: 1, type: 'basic', power: 1 }), true);
  assert.equal(s.ult, dealt * r.cfg.combat.ultChargePerDamage);
});

test('final kill is sent once per actual enemy elimination, including before round end', () => {
  const r = setup('battle', [1, 2, 3]), g = r.game, v = g.pos.get(2);
  g.world.bases[0].color = '#c32445';
  r.cfg.snowman.deathMeltPct = 10;
  v.hp = 1; Combat.damage(r, 2, 4, 1, 'basic', { dx: 1, dy: 0 });
  assert.equal(g.fx.some(f => f.k === 'finalkill'), false);
  Object.assign(v, { dead: false, hp: 1 }); g.snowmen.p2 = 1;
  Combat.damage(r, 2, 4, 1, 'basic', { dx: 1, dy: 0 });
  assert.equal(g.fx.filter(f => f.k === 'finalkill').length, 1);
  assert.equal(g.fx.find(f => f.k === 'finalkill').v, 2);
  assert.equal(g.fx.find(f => f.k === 'finalkill').color, '#c32445');
  assert.equal(g.ending, false);
  Combat.tick(r, 0);
  assert.equal(g.fx.filter(f => f.k === 'finalkill').length, 1);
  g.pos.get(3).hp = 1; g.snowmen.p3 = 1;
  Combat.damage(r, 3, 4, 1, 'basic', { dx: 1, dy: 0 });
  assert.deepEqual(g.fx.filter(f => f.k === 'finalkill').map(f => f.v), [2, 3]);
});

test('vault keeper uses configured throw speed, damage and delay', () => {
  const room = setup('battle'), g = room.game, home = g.world.bases.find(b => b.id === 'p1');
  Object.assign(room.cfg.vault, { keeperLevel: 2, keeperBallSpeed: 345, keeperDamage: 16, keeperThrowInterval: 2 });
  Eco.vaultOf(room, 'p1').growth = { security: 2 };
  const intruder = g.pos.get(2);
  Object.assign(intruder, { x: (home.x + 1) * 16 + 8, y: (home.y + World.HQ.inT + 1) * 16 + 12, invulnUntil: 0 });
  assert.ok(g.combatH.insideHQ(2, home));
  Combat.tick(room, 0);
  const shot = g.balls.find(b => b.bossShot === 'keeper');
  assert.ok(shot); assert.equal(shot.v0, 345); assert.equal(shot.damage, 16);
  assert.ok(g.keepers[0].nextAt - Date.now() > 1900);
  Combat.tick(room, 0);
  assert.equal(g.balls.filter(b => b.bossShot === 'keeper').length, 1);
});

test('tackle spills 10% by quantity, pickup is range checked and excess stays put', () => {
  const r = setup(), g = r.game, a = g.pos.get(1), b = g.pos.get(2);
  const q = floor(r, (x, y) => [0, 12, 24].every(d => !World.feetBlocked(g.world, x + d, y) && !World.inWater(g.world, x + d, y)));
  Object.assign(a, q); Object.assign(b, { x: q.x + 14, y: q.y });
  const victim = Eco.invOf(r, 2), taker = Eco.invOf(r, 1), item = r.cfg.tables.items[0];
  const loot = { kind: 'item', grade: r.cfg.tables.grades[0].id, id: item.id };
  for (let i = 0; i < 20; i++) Eco.addToBag(victim, loot);
  for (let i = 1; i < Eco.bagCap(r.cfg, taker); i++) Eco.addToBag(taker, loot);
  assert.ok(Game.action(r, 1, 'tackle', { dx: 1 }).ok); Game.tick(r);
  assert.equal(Eco.bagCount(victim), 18);
  const drop = g.drops[0]; assert.equal(drop.items.length, 2);
  assert.equal(Game.action(r, 2, 'pickup', { id: drop.id }).ok, false, 'knocked-down victim cannot immediately collect');
  a.slide = null;
  assert.deepEqual(Game.snapshotFor(r, 1).dr[0][5], [[loot.id, loot.grade]]);
  const picked = Game.action(r, 1, 'dig', {});
  assert.equal(picked.count, 1); assert.equal(picked.picked, true); assert.equal(a.dig, null);
  assert.equal(picked.items[0].drop.name, item.name);
  assert.equal(picked.items[0].drop.price, Eco.unitPrice(r.cfg, loot));
  assert.equal(Game.action(r, 1, 'pickup', { id: drop.id }).ok, false);
  assert.equal(drop.items.length, 1);
  a.x += 50; taker.bag[0].n--;
  assert.equal(Game.action(r, 1, 'pickup', { id: drop.id }).ok, false);
  Object.assign(a, q); assert.equal(Game.action(r, 1, 'pickup', { id: drop.id }).count, 1);
  assert.equal(g.drops.length, 0);
});

test('mutual tackles leave both players down at 1 HP and spill bags proportionally', () => {
  const r = setup(), g = r.game, a = g.pos.get(1), b = g.pos.get(2);
  const q = floor(r, (x, y) => [0, 8, 16, 24].every(d => !World.feetBlocked(g.world, x + d, y) && !World.inWater(g.world, x + d, y)));
  Object.assign(a, q); Object.assign(b, { x: q.x + 16, y: q.y });
  const item = { kind: 'item', grade: r.cfg.tables.grades[0].id, id: r.cfg.tables.items[0].id };
  for (const [uid, count] of [[1, 10], [2, 30]]) for (let i = 0; i < count; i++) Eco.addToBag(Eco.invOf(r, uid), item);
  assert.ok(Game.action(r, 1, 'tackle', { dx: 1 }).ok);
  assert.ok(Game.action(r, 2, 'tackle', { dx: -1 }).ok);
  Game.tick(r);
  assert.deepEqual([a.hp, b.hp], [1, 1]);
  assert.ok(a.downUntil > Date.now() && b.downUntil > Date.now());
  assert.deepEqual(g.drops.map(d => d.items.length).sort(), [1, 3]);
});

test('digging is refused in either headquarters during gathering and battle', () => {
  for (const phase of ['gather', 'battle']) {
    const r = setup(phase), g = r.game;
    for (const base of g.world.bases) {
      Object.assign(g.pos.get(1), { x: base.x * 16 + 8, y: base.y * 16 + 10 });
      assert.match(Game.action(r, 1, 'dig', {}).error, /본부 안/);
    }
  }
});

test('frost needs two uninterrupted hits, ultimate freezes rather than stunning', () => {
  const r = setup('battle'), g = r.game, s = g.pos.get(2);
  const pos = floor(r, (x, y) => !World.solidAt(g.world, x, y));
  r.cfg.player.healPerSec = 0;
  s.hp = 10000;
  const hit = (type) => {
    Object.assign(s, pos, { knock: null }); g.balls.length = 0;
    g.balls.push({ x: s.x - 1, y: s.y - 9, dx: 1, dy: 0, type, owner: 1, power: 1, sp: 100, v0: 100, left: 100, range: 100, ult: type === 'ult' });
    Combat.tick(r, .03);
  };
  hit('frost'); assert.ok(s.iceHit); assert.equal(Combat.frozen(s, Date.now()), false);
  s.iceHit -= 5000; hit('frost'); assert.equal(Combat.frozen(s, Date.now()), false);
  hit('basic'); assert.equal(s.iceHit, 0); hit('frost'); assert.equal(Combat.frozen(s, Date.now()), false);
  hit('frost'); assert.ok(Combat.frozen(s, Date.now())); assert.equal(s.stunUntil, 0);
  const until = s.freezeUntil;
  hit('frost'); hit('ult'); hit('frost');
  assert.equal(s.freezeUntil, until); assert.equal(s.iceHit, 0);
  s.freezeUntil = Date.now() - 1; hit('frost'); assert.equal(Combat.frozen(s, Date.now()), false);
  s.freezeUntil = 0; hit('ult'); assert.ok(Combat.frozen(s, Date.now())); assert.equal(s.stunUntil, 0);
  assert.equal(Game.action(r, 2, 'throw', { dx: 1 }).ok, false);
});

test('battle shovel restores five basic snowballs only after digging', () => {
  const r = setup('battle'), s = r.game.pos.get(1), inv = Eco.invOf(r, 1);
  Object.assign(s, floor(r, (x, y) => !World.inWater(r.game.world, x, y)));
  assert.ok(Game.action(r, 1, 'dig', {}).ok);
  const before = inv.ammo.basic;
  s.dig.endsAt = Date.now() - 1; Game.tick(r); assert.equal(inv.ammo.basic, before + 5);
  inv.ammo.basic = 0;
  assert.equal(Game.action(r, 1, 'throw', { dx: 1 }).empty, 'basic');
  assert.ok(Game.action(r, 1, 'dig', {}).ok); Game.tick(r); assert.equal(inv.ammo.basic, 0);
  s.dig.endsAt = Date.now() - 1; Game.tick(r); assert.equal(inv.ammo.basic, 5);
});

test('independent angel tracks, bag capacity, and affordable bulk purchases', () => {
  const r = setup(), p = Eco.invOf(r, 1); p.gold = 1000000;
  for (let n = 2; n <= 10; n++) assert.ok(Eco.buyUpgrade(r, 1, { stat: 'luck' }).ok);
  assert.equal(Eco.level(p, 'luck'), 10);
  assert.ok(Eco.buyUpgrade(r, 1, { stat: 'speed' }).ok);
  assert.ok(Eco.buyUpgrade(r, 1, { stat: 'bag' }).ok);
  assert.equal(Eco.bagCap(r.cfg, p), r.cfg.bag.capacity + r.cfg.growth.bag);
  p.gold = 125;
  assert.ok(Eco.buyAmmo(r, 1, { id: 'basic', n: 11 }).ok);
  assert.equal(p.gold, 5); assert.equal(p.ammo.basic, 50);
});

test('trap owner can trigger after leaving, and a mine affects nearby opponents', () => {
  const r = setup('battle'), g = r.game, a = g.pos.get(1), b = g.pos.get(2);
  const q = floor(r, (x, y) => g.world.ground[Math.floor(y / 16) * g.world.w + Math.floor(x / 16)] === 's' && !g.world.bases.some(z => World.inHQ(z, Math.floor(x / 16), Math.floor(y / 16))));
  Object.assign(a, q); Object.assign(b, { x: q.x + 20, y: q.y });
  Eco.invOf(r, 1).traps.trap_mine = 1;
  assert.ok(Game.action(r, 1, 'trap', { id: 'trap_mine' }).ok);
  g.traps[0].armed = 0;
  Game.tick(r); assert.equal(g.traps.length, 1);
  a.x += 13; Game.tick(r); a.x -= 13; Game.tick(r);
  assert.equal(g.traps.length, 0); assert.equal(a.hp, 68); assert.equal(b.hp, 68);
});

test('river stops tackles, uses 70% movement and drains health after stamina', () => {
  const r = setup('battle'), g = r.game, s = g.pos.get(1);
  g.world = World.generate(73, [{ id: 'p1' }, { id: 'p2' }], { scene: 'creek' });
  Object.assign(s, floor(r, (x, y) => World.inWater(g.world, x, y)), { st: .1, ix: 1 });
  assert.equal(Game.action(r, 1, 'tackle', { dx: 1 }).ok, false);
  Game.tick(r); assert.equal(s.mul, .7); assert.equal(s.st, 0); assert.ok(s.hp < 100);
  const { x, y } = g.world.bridge;
  assert.equal(World.inWater(g.world, x * 16 + 8, y * 16 + 10), false, 'the bridge deck is dry');
});

for (const scene of ['plaza', 'grove']) {
  test(`${scene} pond drains stamina before health in battle and dry ground restores stamina`, () => {
    const r = setup('battle'), g = r.game, s = g.pos.get(1);
    const w = g.world = World.generate(73, [{ id: 'p1' }, { id: 'p2' }], { scene });
    const tile = (x, y) => w.ground[Math.floor(y / 16) * w.w + Math.floor(x / 16)];
    const water = floor(r, (x, y) => tile(x, y) === 'i' && tile(x + 8, y) === 'i');
    Object.assign(s, water, { st: 1, stAt: 0, hp: 100, ix: 1, iy: 0, invulnUntil: 0 });

    Game.tick(r);
    assert.ok(s.x > water.x, 'the player walked over the water');
    assert.ok(s.st < 1 && s.st > 0, 'water drains stamina instead of restoring it');
    assert.equal(s.hp, 100, 'no health loss while stamina remains');
    Game.tick(r); Game.tick(r); Game.tick(r);
    assert.equal(s.st, 0);
    assert.ok(s.hp < 100, 'water drains health once stamina is exhausted');

    const hp = s.hp;
    Object.assign(s, floor(r, (x, y) => tile(x, y) === 's'), { stAt: 0, ix: 0 });
    Game.tick(r);
    assert.ok(s.st > 0, 'stamina recovers on dry ground');
    assert.equal(s.hp, hp);
  });
}

test('gathering: water freezes movement for five seconds instead of draining HP', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 10000 });
  const r = setup(), g = r.game, s = g.pos.get(1);
  g.world = World.generate(73, [{ id: 'p1' }, { id: 'p2' }], { scene: 'grove' });
  const water = floor(r, (x, y) => World.inWater(g.world, x, y) && World.inWater(g.world, x + 8, y));
  Object.assign(s, water, { st: .1, hp: 100, ix: 1 });
  Game.tick(r);
  assert.equal(s.st, 0); assert.equal(s.x, water.x); assert.equal(s.hp, 100);
  assert.equal(Game.snapshotFor(r, 1).my.waterIceMs, 5000);
  assert.match(Game.action(r, 1, 'dig', {}).error, /얼어서/);
  t.mock.timers.tick(4999); Game.tick(r);
  assert.equal(s.x, water.x); assert.equal(s.hp, 100);
  t.mock.timers.tick(1); Game.tick(r);
  assert.ok(s.x > water.x); assert.equal(s.hp, 100);
  assert.equal(Game.snapshotFor(r, 1).my.waterIceMs, 0);
  assert.equal(s.waterFreezeUntil, 15000, 'no repeat freeze while still in the same crossing');
  Object.assign(s, floor(r, (x, y) => !World.inWater(g.world, x, y)), { ix: 0 });
  Game.tick(r);
  assert.equal(s.waterFreezeUntil, 0);
  Object.assign(s, water, { st: 0 }); Game.tick(r);
  assert.equal(Game.snapshotFor(r, 1).my.waterIceMs, 5000);
});

test('basic ammo depletes and respawn tops it up without reducing larger reserves', () => {
  const r = setup('battle'), g = r.game, inv = Eco.invOf(r, 1);
  inv.ammo.basic = 1;
  assert.ok(Combat.throwBall(r, 1, { dx: 1 }).ok); assert.equal(inv.ammo.basic, 0);
  assert.equal(Combat.throwBall(r, 1, { dx: 1 }).empty, 'basic');
  Combat.kill(r, 1, 2, 'basic'); g.pos.get(1).respawnAt = 0; Game.tick(r);
  assert.equal(inv.ammo.basic, 30);
  inv.ammo.basic = 44;
  Combat.kill(r, 1, 2, 'basic'); g.pos.get(1).respawnAt = 0; Game.tick(r);
  assert.equal(inv.ammo.basic, 44);
});

test('melted snowman disables respawns without killing surviving teammates', () => {
  const r = setup('battle', [1, 2, 3]), g = r.game, mate = g.pos.get(3);
  const original = g.combatH.baseIdOf;
  g.combatH.baseIdOf = uid => uid === 3 ? 'p2' : original(uid);
  g.world.bases = g.world.bases.filter(b => b.id !== 'p3');
  g.snowmen.p2 = 1;
  Combat.kill(r, 2, 1, 'basic');
  assert.equal(g.snowmen.p2, 0); assert.equal(g.pos.get(2).respawnAt, Infinity);
  assert.equal(mate.dead, false); assert.equal(Combat.elimOf(r, 3), false);
  Combat.tick(r, 1);
  assert.equal(g.pos.get(2).dead, true); assert.equal(mate.dead, false);
  Combat.kill(r, 3, 1, 'basic');
  assert.equal(Combat.elimOf(r, 3), true);
  assert.deepEqual(g.fx.filter(f => f.k === 'finalkill').map(f => f.v), [3]);
});

test('normal victory grants one raid window even when both vaults start empty', () => {
  const r = setup('battle'), g = r.game;
  const scheduled = [];
  r.shortenBattle = sec => scheduled.push(sec);
  g.snowmen.p2 = 0;
  Combat.kill(r, 2, 1, 'basic');
  assert.equal(g.battleWinner, 'p1');
  assert.equal(g.lootWindow, true);
  Combat.tick(r, 1);
  assert.equal(Combat.battleDeadline(r), false);
  assert.deepEqual(scheduled, [30]);
  assert.equal(Combat.result(r).winner, 'p1');
});

test('tiebreak emits a final kill for its deciding attack and ranks that side first', () => {
  const r = setup('battle'), g = r.game;
  g.finalKill = true; // a previous elimination must not suppress the duel finale
  g.tiebreak = { sides: ['p1', 'p2'] };
  Eco.addStat(r, 2, 'kills', 100);
  Combat.kill(r, 2, 1, 'basic');
  assert.ok(g.ending);
  assert.deepEqual(g.fx.filter(f => f.k === 'finalkill').map(f => f.v), [2]);
  const result = Combat.result(r);
  assert.equal(result.winner, 'p1'); assert.equal(result.ranking[0].place, 1);
});

test('showdown keeps a team in after its first death and has no second timer', () => {
  const r = setup('battle', [1, 2, 3, 4]), g = r.game;
  r.players.get(4).team = 'p2';
  const original = g.combatH.baseIdOf;
  g.combatH.baseIdOf = uid => uid === 4 ? 'p2' : original(uid);
  Combat.startDuel(r, ['p1', 'p2', 'p3']);
  assert.equal(g.snowmenBeforeDuel.p2, r.cfg.snowman.hp);
  Combat.kill(r, 2, 1, 'basic'); Combat.tick(r, 1);
  assert.equal(g.snowmen.p2, 0);
  assert.equal(g.pos.get(2).respawnAt, Infinity);
  assert.equal(g.pos.get(2).dead, true);
  assert.equal(g.pos.get(4).dead, false);
  assert.equal(Combat.elimOf(r, 4), false);
  assert.ok(!g.fx.some(f => f.k === 'finalkill'));
  assert.equal(Combat.battleDeadline(r), true);
  assert.equal(g.phaseEndsAt, null);
});

test('throwing has no cooldown; server charge alone sets range, speed and power', () => {
  const r = setup('battle'), g = r.game, s = g.pos.get(1), inv = Eco.invOf(r, 1);
  inv.ammo.basic = 10;
  assert.ok(Combat.throwBall(r, 1, { dx: 1, strength: 1, dist: 200 }).ok);
  assert.ok(Combat.chargeStart(r, 1, { id: 1 }).ok);
  s.throwCharge.at -= r.cfg.combat.chargeSec * 1000;
  assert.ok(Combat.throwBall(r, 1, { dx: 1, strength: 0, dist: 8, chargeId: 1 }).ok);
  assert.ok(Combat.chargeStart(r, 1, { id: 2 }).ok);
  s.throwCharge.at -= r.cfg.combat.chargeSec * 1000;
  assert.ok(Combat.throwBall(r, 1, { dx: 10, strength: 1, dist: 600, chargeId: 2 }).ok);
  assert.ok(g.balls[0].range < g.balls[1].range && g.balls[0].sp < g.balls[1].sp);
  assert.ok(g.balls[0].power < g.balls[1].power);
  assert.equal(g.balls[0].power * r.cfg.tables.snowballs.find(b => b.id === 'basic').damage, .1);
  assert.equal(g.balls[1].power, Eco.meView(r, 1).power);
  assert.equal(inv.ammo.basic, 7);
  assert.deepEqual(g.balls.slice(1).map(b => [b.range, b.sp, b.power, b.dx]), Array(2).fill([g.balls[1].range, g.balls[1].sp, g.balls[1].power, 1]));
  assert.ok(g.balls.every(b => b.x === s.x && b.y === s.y - 9));
});

test('consecutive short charges deal less than half the former damage', () => {
  const r = setup('battle'), g = r.game, s = g.pos.get(1);
  const base = r.cfg.tables.snowballs.find(b => b.id === 'basic').damage;
  const full = base * Eco.meView(r, 1).power;
  Eco.invOf(r, 1).ammo.basic = 3;
  for (let id = 1; id <= 3; id++) {
    assert.ok(Combat.chargeStart(r, 1, { id }).ok);
    s.throwCharge.at -= r.cfg.combat.chargeSec * 200;
    assert.ok(Combat.throwBall(r, 1, { dx: 1, chargeId: id }).ok);
  }
  assert.equal(g.balls.length, 3);
  for (const ball of g.balls) {
    assert.ok(ball.power * base > .1);
    assert.ok(ball.power * base < .25 + (full - .25) * .2 ** 2);
  }
});

test('natural recovery waits after a hit, caps at full health and does not revive', () => {
  const r = setup('battle'), s = r.game.pos.get(1), max = Combat.maxHp(r, 1);
  Object.assign(s, floor(r, (x, y) => !World.inWater(r.game.world, x, y)));
  r.cfg.player.healPerSec = 3; r.cfg.player.healDelaySec = 4;
  Combat.damage(r, 1, 4, 2, 'basic'); assert.equal(s.hp, max - 4);
  Combat.tick(r, 1); assert.equal(s.hp, max - 4);
  s.lastDamageAt -= 4500;
  Combat.tick(r, 1); assert.equal(s.hp, max - 1);
  Combat.tick(r, 1); assert.equal(s.hp, max);
  Combat.kill(r, 1, 2, 'basic'); Combat.tick(r, 1); assert.equal(s.hp, 0);
});

test('security stuns, notifies only the owner, and loot needs delivery', () => {
  const r = setup('battle'), g = r.game, s = g.pos.get(1), target = g.lootable.p2;
  const v = Eco.vaultOf(r, 'p2'); v.gold = 1000; v.growth = { security: 10 };
  Object.assign(s, { x: target.x, y: target.y + 11 });
  assert.match(Combat.lootStart(r, 1).error, /기절/);
  Combat.flushFx(r);
  assert.deepEqual(Combat.snapExtra(r, 1).fx.map(f => f.k), ['shock']);
  assert.equal(Combat.snapExtra(r, 2).fx[0].k, 'intrusion');
  s.stunUntil = 0;
  const started = Combat.lootStart(r, 1); assert.ok(started.ok); assert.ok(started.sec > r.cfg.vault.lootSec);
  s.loot.endsAt = 0; Combat.tick(r, 0);
  assert.equal(s.cargo, undefined); assert.equal(v.gold, 1000);
  assert.equal(Combat.lootTake(r, 1, { amount: 501 }).ok, false);
  assert.ok(Combat.lootTake(r, 1, { amount: 500 }).ok);
  assert.equal(s.cargo.amount, 500); assert.equal(Eco.invOf(r, 1).gold, 0);
  assert.equal(Scoring.sides(r).find(t => t.id === 'p1').score, 0);
  assert.equal(Scoring.sides(r).find(t => t.id === 'p2').vaultStatus, 'carried');
  Combat.lootCancel(r, 1, '');
  Combat.returnCargo(r, s); assert.equal(v.gold, 1000);
  assert.ok(Combat.lootStart(r, 1).ok); s.loot.endsAt = 0; Combat.tick(r, 0);
  assert.ok(Combat.lootTake(r, 1, { amount: 500 }).ok);
  const own = g.world.bases.find(b => b.id === 'p1'); Object.assign(s, { x: own.x * 16 + 8, y: own.y * 16 + 12 });
  Combat.tick(r, 0); assert.equal(Eco.invOf(r, 1).gold, 0); assert.equal(Eco.vaultOf(r, 'p1').gold, 500); assert.equal(s.cargo, null); assert.equal(target.looted, 1);
  assert.equal(Scoring.sides(r).find(t => t.id === 'p1').breakdown.loot, 190);
});

test('vault alarm is shared without money, and the siren still honors security level', () => {
  for (const [level, balance] of [[1, 100], [2, 750], [4, 2900]]) {
    const r = setup('battle'), g = r.game, s = g.pos.get(1), v = Eco.vaultOf(r, 'p2'), l = g.lootable.p2;
    v.growth = { security: level }; v.gold = balance;
    Object.assign(s, { x: l.x, y: l.y + 11 });
    assert.ok(Combat.lootStart(r, 1).ok); s.loot.endsAt = 0; Combat.tick(r, 0);
    assert.equal(Combat.snapExtra(r, 1).me.loot.balance, undefined);
    assert.ok(Combat.lootTake(r, 1, { amount: 100 }).ok);
    const coins = id => Combat.snapExtra(r, id).lt.find(([side]) => side === 'p2')[5];
    assert.equal(coins(1), 0, 'open door art does not show the money');
    assert.deepEqual(Combat.snapExtra(r, 2).alarms, [{ side: 'p2', notice: true, light: false, siren: false }], 'notice is immediate, siren and lights are delayed');
    g.alarms.p2.at = Date.now() - 1;
    Object.assign(g.pos.get(2), { x: 20, y: 20 });
    assert.equal(coins(2), null, 'do not reveal the stash outside headquarters');
    const publicAlarm = [{ side: 'p2', notice: true, light: true, siren: level >= 4 }];
    assert.deepEqual(Combat.snapExtra(r, 2).alarms, publicAlarm);
    assert.deepEqual(Combat.snapExtra(r, 1).alarms, publicAlarm);
    Object.assign(s, { x: 24, y: 24 });
    assert.deepEqual(Combat.snapExtra(r, 1).alarms, publicAlarm);
    g.alarms.p2.until = Date.now() - 1;
    assert.deepEqual(Combat.snapExtra(r, 2).alarms, [{ ...publicAlarm[0], notice: false }]);
    l.openUntil = Date.now() - 1; assert.equal(coins(1), null);
    Combat.returnCargo(r, s);
    assert.deepEqual(Combat.snapExtra(r, 2).alarms, [], 'the last returned share ends the alarm');
  }
});

test('raid checks live funds, reserved gold, distance, expiry, and fractional denominations', () => {
  const r = setup('battle'), g = r.game, s = g.pos.get(1), v = Eco.vaultOf(r, 'p2'), l = g.lootable.p2;
  Object.assign(s, { x: l.x, y: l.y + 11 });
  assert.ok(Combat.lootStart(r, 1).ok);
  assert.equal(Combat.snapExtra(r, 1).me.loot.limit, undefined);
  s.loot.endsAt = 0; Combat.tick(r, 0);
  assert.equal(Combat.snapExtra(r, 1).me.loot.limit, 0);
  Combat.lootCancel(r, 1, '');
  v.gold = 375;
  assert.ok(Combat.lootStart(r, 1).ok);
  assert.equal(Combat.lootTake(r, 1, { amount: 100 }).ok, false);
  s.loot.endsAt = 0; Combat.tick(r, 0);
  v.pending = 310;
  assert.equal(Combat.lootTake(r, 1, { amount: 100 }).ok, false);
  assert.equal(Combat.lootTake(r, 1, { amount: 64 }).ok, false);
  s.loot.expires = 0;
  assert.equal(Combat.lootTake(r, 1, { amount: 65 }).ok, false);
  Combat.tick(r, 0); assert.equal(l.by, null);
  assert.ok(Combat.lootStart(r, 1).ok); s.loot.endsAt = 0; Combat.tick(r, 0);
  s.x += 100;
  assert.equal(Combat.lootTake(r, 1, { amount: 65 }).ok, false);
  Combat.tick(r, 0); assert.equal(s.loot, null);
  Object.assign(s, { x: l.x, y: l.y + 11 });
  assert.ok(Combat.lootStart(r, 1).ok); s.loot.endsAt = 0; Combat.tick(r, 0);
  assert.ok(Combat.lootTake(r, 1, { amount: 65 }).ok);
  assert.equal(v.gold, 310); assert.equal(v.pending, 310);
  assert.equal(Combat.lootTake(r, 1, { amount: 65 }).ok, false);
});

test('raid transfers one bundle at a time and hides the balance and upgrades from other players', () => {
  const r = setup('battle'), g = r.game, s = g.pos.get(1), l = g.lootable.p2, v = Eco.vaultOf(r, 'p2');
  r.cfg.score.vaultGold = 1; r.cfg.vault.showBalance = 1;
  v.gold = 2430; v.growth = { interest: 6, security: 3 };
  const rivalRow = id => Game.snapshotFor(r, id, false).scores.find(row => row[0] === 'p2');
  assert.deepEqual(rivalRow(1).slice(1, 3), [0, null]);
  assert.deepEqual(rivalRow(2).slice(1, 3), [2430, 2430]); // Only the owner sees the vault's contribution.
  assert.equal(Game.snapshotFor(r, 1, false).vaultLooks.p2, undefined);
  Object.assign(s, { x: l.x, y: l.y + 11 });
  assert.ok(Combat.lootStart(r, 1).ok);
  assert.equal(Combat.snapExtra(r, 1).me.loot.interest, undefined);
  s.loot.endsAt = 0; Combat.tick(r, 0);
  assert.equal(Combat.snapExtra(r, 1).me.loot.interest, 6);
  assert.equal(Combat.lootTake(r, 1, { amount: 200 }).ok, false);
  assert.equal(Combat.lootTake(r, 1, { amount: 1000 }).loot.limit, 215);
  assert.equal(v.gold, 1430);
  assert.equal(Combat.lootTake(r, 1, { amount: 100 }).loot.limit, 115);
  assert.equal(Combat.lootTake(r, 1, { amount: 100 }).loot.limit, 15);
  assert.equal(Combat.lootTake(r, 1, { amount: 100 }).ok, false);
  assert.equal(Combat.lootTake(r, 1, { amount: 15 }).loot.limit, 0);
  assert.equal(l.outstanding, 1); assert.equal(v.gold, 1215);
  assert.equal(Combat.snapExtra(r, 2).me.loot, null);
  assert.equal(Combat.snapExtra(r, 1).me.loot.taken, 1215);
  Combat.lootCancel(r, 1, '');
  assert.equal(s.cargo.amount, 1215);
  Combat.returnCargo(r, s);
  assert.equal(v.gold, 2430); assert.equal(l.outstanding, 0);
});

test('raid allows splitting a diamond into a single gold bar without exceeding the live allowance', () => {
  const r = setup('battle'), g = r.game, s = g.pos.get(1), target = g.lootable.p2;
  const v = Eco.vaultOf(r, 'p2'); v.gold = 2400;
  Object.assign(s, { x: target.x, y: target.y + 11 });
  assert.ok(Combat.lootStart(r, 1).ok);
  s.loot.endsAt = 0; Combat.tick(r, 0);
  assert.equal(Combat.snapExtra(r, 1).me.loot.limit, 1200);
  assert.equal(Combat.lootTake(r, 1, { amount: 500 }).loot.limit, 700);
  assert.equal(Combat.lootTake(r, 1, { amount: 500 }).loot.limit, 200);
  assert.equal(Combat.lootTake(r, 1, { amount: 500 }).ok, false);
  assert.equal(v.gold, 1400);
});

test('maximum character upgrade rejects stale quotes and never applies to shovels or vaults', () => {
  const r = setup(), inv = Eco.invOf(r, 1), rows = r.cfg.tables.upgrades;
  const cost = rows.filter(row => [2, 3].includes(Number(row.level))).reduce((sum, row) => sum + Number(row.price), 0);
  inv.gold = cost;
  for (const stat of ['drop', 'security', 'move']) assert.equal(Eco.buyUpgrade(r, 1, { stat, all: true, to: 3, cost: cost - 1 }).ok, false);
  assert.equal(inv.gold, cost);
  assert.ok(Eco.buyUpgrade(r, 1, { stat: 'move', all: true, to: 3, cost }).ok);
  assert.equal(inv.gold, 0); assert.equal(Eco.level(inv, 'move'), 3);
});

test('admin can allow opening a vault through hits and hire with unlimited gold without spending team funds', () => {
  const r = setup('battle'), g = r.game, a = g.pos.get(1), l = g.lootable.p2;
  Object.assign(a, { x: l.x, y: l.y + 12 });
  Eco.vaultOf(r, 'p2').gold = 100;
  r.cfg.vault.lootOnHit = 1;
  assert.ok(Combat.lootStart(r, 1).ok);
  Combat.damage(r, 1, 1, 2, 'basic'); assert.ok(a.loot);
  r.cfg.vault.lootOnHit = 0;
  Combat.damage(r, 1, 1, 2, 'basic'); assert.equal(a.loot, null);
  const v = Eco.vaultOf(r, 'p1'); v.gold = 0; v.growth = { security: 10 };
  const { offer, down } = Combat.keeperView(r, 1);
  assert.ok(!Combat.hireKeeper(r, 1, { tier: offer.tier, down }).ok);
  g.unlimited = new Set([1]);
  assert.ok(Combat.hireKeeper(r, 1, { tier: offer.tier, down }).ok);
  assert.equal(v.gold, 0);
});

test('keepers can be hired at security level two and upgraded with shared funds', () => {
  const r = setup('battle'), v = Eco.vaultOf(r, 'p1');
  v.gold = 1500;
  const initial = Combat.keeperView(r, 1);
  assert.equal(initial.offer, null); assert.equal(initial.next.required, 2);
  v.growth = { security: 2 };
  const { offer, down } = Combat.keeperView(r, 1);
  assert.ok(Combat.hireKeeper(r, 1, { tier: offer.tier, down }).ok);
  assert.equal(v.gold, 1500 - offer.cost);
  assert.equal(Combat.keeperView(r, 1).tier, 1);
  assert.equal(Combat.keeperView(r, 1).offer, null);
  v.growth.security = 10;
  const next = Combat.keeperView(r, 1).offer;
  assert.ok(Combat.hireKeeper(r, 1, { tier: next.tier, down: false }).ok);
  assert.equal(Combat.keeperView(r, 1).tier, 2);
  assert.equal(v.gold, 1500 - offer.cost - next.cost);
});

test('keeper fires at enemy intruders only, drops gold once, and can be replaced or rehired', () => {
  const r = setup('battle'), g = r.game, a = g.pos.get(1), b = g.pos.get(2), base = g.lootable.p2.base;
  Eco.vaultOf(r, 'p2').growth = { security: 10 };
  Combat.tick(r, 0);
  const keeper = g.keepers.find(k => k.side === 'p2'), v = Eco.vaultOf(r, 'p2');
  assert.equal(keeper.side, 'p2'); assert.equal(g.balls.length, 0);
  const hp = a.hp, friendlyHp = b.hp;
  Object.assign(b, { x: keeper.x, y: keeper.y + 18 });
  Object.assign(a, { x: keeper.x, y: (base.y + World.HQ.inT + 3) * 16 + 12 });
  keeper.nextAt = 0; Combat.tick(r, 0);
  assert.equal(g.balls[0].guard, 'p2');
  for (let i = 0; i < 8; i++) Combat.tick(r, .03);
  assert.ok(a.hp < hp); assert.equal(b.hp, friendlyHp);
  const offer = Combat.keeperView(r, 2).offer;
  assert.equal(offer.tier, 2);
  assert.equal(Combat.hireKeeper(r, 2, { tier: 2, down: false }).ok, false); assert.equal(v.gold, 0);
  v.gold = 3000;
  assert.ok(Combat.hireKeeper(r, 2, { tier: 2, down: false }).ok);
  assert.equal(Combat.hireKeeper(r, 2, { tier: 2, down: false }).ok, false); assert.equal(v.gold, 2400);
  keeper.hp = 1; g.balls = [];
  Object.assign(a, { x: keeper.x, y: keeper.y + 22 }); keeper.nextAt = Infinity;
  const fire = () => {
    g.balls.push({ id: 44, x: keeper.x - 1, y: keeper.y - 9, dx: 1, dy: 0, v0: 100, sp: 100, range: 100, left: 100, owner: 1, type: 'basic', power: 1 });
    Combat.tick(r, .02);
  };
  fire(); fire();
  assert.equal(keeper.hp, 0); assert.equal(g.drops.filter(d => d.gold).length, 1);
  const drop = g.drops[0]; assert.ok(drop.gold >= 145 && drop.gold <= 225);
  Object.assign(a, { x: keeper.x, y: keeper.y, freezeUntil: 0, stunUntil: 0 });
  assert.equal(Game.action(r, 1, 'pickup', { id: drop.id }).gold, drop.gold);
  assert.equal(Game.action(r, 1, 'pickup', { id: drop.id }).ok, false);
  v.growth.security = 1; assert.equal(Combat.keeperView(r, 2).offer, null);
  v.growth.security = 10; assert.ok(Combat.hireKeeper(r, 2, { tier: 2, down: true }).ok);
  keeper.hp = 0; Combat.syncKeepers(r, true);
  const revived = g.keepers.find(k => k.side === 'p2'); assert.equal(revived.tier, 2); assert.ok(revived.hp > 0);
});

test('settlement counts team earnings, not support or duplicate loot conversion', () => {
  const r = setup('battle', [1, 2, 3]), g = r.game;
  const v = Eco.vaultOf(r, 'p1'); v.gold = 420;
  r.settings.mode = 'team'; r.players.get(1).team = r.players.get(2).team = 'p1';
  r.players.get(3).team = 'p3';
  for (const [id, k, n] of [[1, 'sold', 300], [2, 'killGold', 50], [2, 'loot', 200], [2, 'lootN', 1], [1, 'support', 900]]) Eco.addStat(r, id, k, n);
  const team = Scoring.sides(r).find(t => t.id === 'p1');
  assert.equal(team.earned, 550); assert.equal(team.breakdown.earned, 35);
  assert.equal(Game.snapshotFor(r, 1, false).scores.find(([id]) => id === 'p1')[2], 420);
  assert.equal(Game.snapshotFor(r, 2, false).scores.find(([id]) => id === 'p1')[2], 420);
  assert.equal(Game.snapshotFor(r, 3, false).scores.find(([id]) => id === 'p1')[2], null);
  r.cfg.vault.showBalance = 0; g.scoreFrame = null;
  assert.equal(Game.snapshotFor(r, 1, false).scores.find(([id]) => id === 'p1')[2], null);
});

test('score edges, one vault per team, support and final ties', () => {
  assert.deepEqual([-300, 0, 999, 1000, 1999, 2000, 3999].map(s => Scoring.victoryPoints(s)), [0, 0, 0, 1, 1, 2, 3]);
  const r = setup('battle'), g = r.game; r.settings.rounds = 2;
  r.settings.mode = 'team'; r.players.get(1).team = 'p1'; r.players.get(2).team = 'p1';
  Eco.addStat(r, 1, 'kills', 2); Eco.addStat(r, 2, 'dmg', 50); Eco.vaultOf(r, 'p1').gold = 200;
  assert.deepEqual(Scoring.sides(r).find(t => t.id === 'p1').breakdown, { kill: 2 * r.cfg.score.kill, finalKill: 0, damage: Math.round(50 * r.cfg.score.damage), death: 0, snowman: 0, melt: 0, loot: 0, earned: 0, vault: 10 });
  r.players.get(2).team = 'p2';
  const result = Combat.result(r); g.results = [result];
  assert.strictEqual(Combat.result(r), result);
  assert.ok(result.ranking[0].score > result.ranking[1].score);
  const before = Eco.invOf(r, 2).gold; g.round++; g.rstats.clear();
  Scoring.giveSupport(r); Scoring.giveSupport(r);
  assert.equal(Eco.invOf(r, 2).gold - before, r.cfg.reward.support2);
  assert.equal(Scoring.sides(r).find(t => t.id === 'p2').score, 0);
  g.points = { p1: 1, p2: 1 }; g.scoreSum = { p1: 100, p2: 101 };
  assert.equal(Combat.finalStandings(r).sides[0].id, 'p2');
  g.scoreSum.p1 = 101; assert.deepEqual(Combat.finalStandings(r).sides.map(t => t.place), [1, 1]);
});

test('solo uses the restored side score and 1,000-point bands without changing personal contribution', () => {
  const r = setup('battle');
  Eco.addStat(r, 1, 'dmg', 249.3);
  Eco.addStat(r, 1, 'sold', 3);
  Eco.addStat(r, 2, 'dmg', 499);
  Eco.vaultOf(r, 'p1').gold = 20000;
  r.game.snowmen.p2 = 0;
  const result = Combat.result(r);
  assert.equal(result.victoryStep, 1000);
  assert.deepEqual(result.ranking.map(t => [t.score, t.pts]), [[1249, 1], [299, 0]]);
  assert.deepEqual(result.players.map(p => p.score), [499, 250]);
  assert.ok(result.scoreFields.includes('vault') && result.scoreFields.includes('melt'));
});

test('coupon starts one round with the full stash; team board shows only own sale estimates', () => {
  const r = setup('gather', [1, 2, 3]);
  r.settings.mode = 'team'; r.players.get(1).team = r.players.get(2).team = 'p1'; r.players.get(3).team = 'p3';
  const inv = Eco.invOf(r, 1), coupon = r.cfg.tables.junk.find(e => e.effect === 'coupon');
  const snow = { kind:'item', id:r.cfg.tables.items[0].id, grade:r.cfg.tables.grades[0].id };
  for (let i = 0; i < 3; i++) Eco.addToBag(inv, { kind:'junk', id:coupon.id });
  Eco.addToBag(inv, snow);
  const board = Game.action(r, 2, 'board', {});
  assert.equal(board.sides.find(s => s.id === 'p1').players[0].sale, Eco.unitPrice(r.cfg, snow));
  assert.equal(Game.action(r, 3, 'board', {}).sides.find(s => s.id === 'p1').players, undefined);
  assert.ok(Eco.flipStart(r, 1, { coupon:true, count:1 }).ok);
  assert.equal(inv.flip.pot, 3 * r.cfg.coinflip.couponStake);
  assert.equal(Eco.bagCount(inv), 1);
  assert.equal(Eco.flipStart(r, 1, { coupon:true }).ok, false);
});

test('same-team raid assistants accelerate only while present and cannot take the gold', t => {
  t.mock.timers.enable({ apis:['Date'], now:10000 });
  const r = setup('battle', [1, 2, 3, 4]), g = r.game;
  r.settings.mode = 'team';
  for (const [uid, team] of [[1,'p1'],[2,'p2'],[3,'p1'],[4,'p4']]) r.players.get(uid).team = team;
  Object.assign(r.cfg.vault, { lootSec:6, lootAssistPct:50 });
  const vault = g.lootable.p2;
  for (const uid of [1,3,4]) Object.assign(g.pos.get(uid), { x:vault.x,y:vault.y });
  assert.ok(Combat.lootStart(r, 1).ok);
  assert.equal(Combat.lootStart(r, 4).ok, false);
  t.mock.timers.tick(1500);
  assert.equal(Combat.lootStart(r, 3).endsAt, 14500);
  assert.equal(Combat.snapExtra(r, 3).me.loot.helper, true);
  assert.equal(Combat.lootTake(r, 3, { amount:100 }).ok, false);
  t.mock.timers.tick(1000);
  Combat.lootCancel(r, 3, '');
  assert.equal(g.pos.get(1).loot.endsAt, 15500);
  assert.ok(Combat.lootStart(r, 3).ok);
  t.mock.timers.tick(2000); Combat.tick(r, 0);
  assert.equal(g.pos.get(1).loot.ready, true);
  assert.equal(g.pos.get(3).loot, null);
});

test('special ammo is only sold in packs of six, from wallet and vault', () => {
  const r = setup('battle'), g = r.game, inv = Eco.invOf(r, 1), home = g.world.bases[0];
  Object.assign(g.pos.get(1), { x: home.x * 16 + 8, y: home.y * 16 + 12 });
  const price = r.cfg.tables.snowballs.find(x => x.id === 'stone').price;
  inv.gold = price; Eco.vaultOf(r, 'p1').gold = price;
  assert.equal(Game.action(r, 1, 'ammo', { id: 'stone', ten: true }).ok, false);
  assert.ok(Game.action(r, 1, 'ammo', { id: 'stone' }).ok); assert.equal(inv.ammo.stone, 6);
  assert.ok(Game.action(r, 1, 'ammo', { id: 'stone', fromVault: true }).ok); assert.equal(inv.ammo.stone, 12);
  assert.equal(Eco.vaultOf(r, 'p1').gold, 0);
});

for (const type of ['grinch', 'santa']) test(`${type}: only the winning side receives the boss reward`, () => {
  const r = setup('battle'), g = r.game;
  r.cfg.combat.chargeSec = 0;
  r.cfg.boss.hp = 4; g.snowmen.p1 = 30;
  assert.ok(Combat.spawnBoss(r, type).ok); assert.equal(Combat.spawnBoss(r, type).ok, false);
  const announcement = g.fx.find(f => f.k === 'boss');
  assert.equal(announcement.melt, 20); assert.equal(announcement.gold, r.cfg.boss.gold);
  const b = g.boss;
  assert.equal(b.max, 8);
  const s = g.pos.get(1); Object.assign(s, { x: b.x - 13, y: b.y - 2 });
  assert.ok(Combat.throwBall(r, 1, { dx: 1 }).ok); Combat.tick(r, .033);
  assert.equal(g.boss, null);
  assert.equal(Eco.invOf(r, 2).gold, 0); assert.equal(Eco.vaultOf(r, 'p2').gold, 0);
  assert.equal(g.snowmen.p2, 80);
  if (type === 'grinch') { assert.equal(Eco.invOf(r, 1).gold, 2000); assert.equal(g.snowmen.p2, 80); }
  else { assert.equal(Eco.vaultOf(r, 'p1').gold, 2000); assert.equal(g.snowmen.p1, 55); assert.equal(g.bossBuff.p1, 1.25); }
});

test('battle shop: withdraw and buy exactly ten in own HQ, nothing else', () => {
  const r = setup('battle'), g = r.game, own = g.world.bases.find(b => b.id === 'p1'), enemy = g.world.bases.find(b => b.id === 'p2');
  const a = g.pos.get(1), inv = Eco.invOf(r, 1), vault = Eco.vaultOf(r, 'p1');
  const enter = b => Object.assign(a, { x: b.x * 16 + 8, y: b.y * 16 + 12 });
  const act = (name, p = {}) => Game.action(r, 1, name, p);
  const row = r.cfg.tables.snowballs.find(b => b.id === 'basic'), price = Math.ceil(row.price * 10 / row.ammo);
  vault.gold = price + 50;
  enter(enemy); assert.equal(act('shopCheck').ok, false); assert.equal(act('withdraw', { all: true }).ok, false);
  enter(own); assert.ok(act('shopCheck').ok);
  for (const name of ['sell', 'deposit', 'upgrade', 'buyTrap', 'flipStart', 'flipGuess', 'flipCash']) assert.equal(act(name, { all: true }).ok, false, name);
  const n = inv.ammo.basic;
  assert.equal(act('ammo', { id: 'basic', ten: true }).ok, false);
  assert.equal(inv.ammo.basic, n);
  assert.ok(act('withdraw', { amount: price }).ok);
  assert.equal(vault.gold, 50);
  assert.ok(act('ammo', { id: 'basic', ten: true }).ok);
  assert.equal(inv.ammo.basic, n + 10); assert.equal(inv.gold, 0);
  a.downUntil = Date.now() + 1000; assert.equal(act('shopCheck').ok, false);
  a.dead = true; enter(enemy); inv.gold = price;
  assert.ok(act('shopCheck').ok);
  assert.ok(act('ammo', { id: 'basic', ten: true }).ok);
  assert.equal(act('ammo', { id: 'basic', fromVault: true, ten: true }).ok, false);
  assert.equal(act('withdraw', { all: true }).ok, false);
});

test('trap +10 is atomic; running exhausts stamina until sprint is released', () => {
  const r = setup(), a = r.game.pos.get(1), inv = Eco.invOf(r, 1);
  const trap = r.cfg.tables.consumables.find(x => x.id === 'trap_ice');
  inv.gold = trap.price * 10 - 1;
  assert.equal(Eco.buyTrap(r, 1, { id: trap.id, ten: true }).ok, false);
  assert.equal(inv.gold, trap.price * 10 - 1); assert.equal(inv.traps[trap.id] || 0, 0);
  inv.gold++; assert.ok(Eco.buyTrap(r, 1, { id: trap.id, ten: true }).ok); assert.equal(inv.traps[trap.id], 10); assert.equal(inv.gold, 0);
  Object.assign(a, floor(r, (x, y) => r.game.world.ground[Math.floor(y / 16) * r.game.world.w + Math.floor(x / 16)] === 's'));
  a.st = .01; Game.input(r, 1, { x: 1, run: 1 }); Game.tick(r);
  assert.equal(a.st, 0); assert.equal(a.runSpent, true);
  Game.tick(r); assert.equal(a.running, false);
  Game.input(r, 1, { x: 0, run: 0 }); Game.tick(r); assert.equal(a.runSpent, false);
});

for (const type of ['santa', 'grinch']) test(`${type}: telegraphed snowball can damage either side`, () => {
  const r = setup('battle'), g = r.game, target = g.pos.get(2);
  assert.ok(Combat.spawnBoss(r, type).ok);
  const q = floor(r, (x, y) => [8, 16, 24, 32, 40].every(dx => !g.combatH.isSolidPx(g.world, x + dx, y)));
  Object.assign(g.boss, q, { nextAt: 0 });
  g.pos.get(1).dead = true; g.pos.get(1).respawnAt = Infinity;
  Object.assign(target, { x: q.x + 40, y: q.y, invulnUntil: 0 });
  const hp = target.hp;
  Combat.tick(r, 0); assert.ok(g.boss.aim); assert.equal(g.balls.length, 0);
  g.boss.aim.at = 0; Combat.tick(r, 0);
  assert.equal(g.balls[0].v0, r.cfg.boss.shotSpeed * (type === 'santa' ? .85 : 1.08));
  Combat.tick(r, .25);
  assert.equal(target.hp, hp - r.cfg.boss.attackDamage);
  assert.equal(Eco.statOf(r, 1).hits, 0);
});

test('practice dummy uses the admin position, allows an in-game HP change, and grants no reward', () => {
  const r = setup('battle'), g = r.game, a = g.pos.get(1);
  r.cfg.combat.chargeSec = 0;
  assert.equal(Game.adminAction(r, 1, { action: 'dummySpawn', hp: 10001 }).ok, false);
  const q = floor(r, (x, y) => [0, 8, 16, 24].every(dx => !g.combatH.isSolidPx(g.world, x + dx, y)));
  Object.assign(a, { x: q.x + 24, y: q.y });
  const out = Game.adminAction(r, 1, { action: 'dummySpawn' });
  const d = g.dummies.get(out.id);
  assert.deepEqual(d, { id: out.id, x: a.x, y: a.y, hp: 100, max: 100 });
  assert.ok(Game.adminAction(r, 1, { action: 'dummyHp', id: d.id, hp: 5 }).ok);
  assert.equal(Game.snapshotFor(r, 2, false).dummies[0].hp, 5);
  Object.assign(a, q);
  assert.ok(Combat.throwBall(r, 1, { dx: 1 }).ok); Combat.tick(r, .14);
  assert.equal(g.dummies.size, 0);
  assert.equal(Eco.invOf(r, 1).gold, 0);
  assert.equal(Eco.statOf(r, 1).kills, 0);
});

test('automatic boss spawn skips round one and follows timing settings from round two', () => {
  for (const duration of [30, 90, 150, 300]) {
    const r = setup('battle'); r.cfg.boss.chance = 100; r.settings.battleSec = duration;
    Game.onPhase(r, 'battle');
    assert.equal(r.game.bossAt, Infinity); Combat.tick(r, 0); assert.equal(r.game.boss, null);
    r.game.round = 2; Game.onPhase(r, 'battle');
    const { bossAt, battleStartedAt } = r.game;
    assert.ok(bossAt >= battleStartedAt && bossAt <= battleStartedAt + Math.max(0, duration - 90) * 1000);
    if (duration <= 90) { Combat.tick(r, 0); assert.ok(r.game.boss); }
  }
});

test('bosses spawn outside the sealed center ring on all winter maps', () => {
  for (const scene of World.scenes) for (const seed of [17, 73, 441, 5871]) {
    const r = setup('battle'), g = r.game;
    g.world = World.generate(seed, [{ id: 'p1' }, { id: 'p2' }], { scene });
    assert.ok(Combat.spawnBoss(r, seed % 2 ? 'santa' : 'grinch').ok, scene);
    const xs = g.world.objects.filter(o => o.ring).map(o => o.x), ys = g.world.objects.filter(o => o.ring).map(o => o.y);
    assert.ok(xs.length && ys.length);
    const x = Math.floor(g.boss.x / 16), y = Math.floor(g.boss.y / 16);
    assert.ok(x < Math.min(...xs) || x > Math.max(...xs) || y < Math.min(...ys) || y > Math.max(...ys), `${scene} ${seed} spawn is not enclosed`);
  }
});

for (const type of ['santa', 'grinch']) test(`${type} broadcasts both telegraphs and does not hurt a player who leaves the marked area`, () => {
  const r = setup('battle'), g = r.game, s = g.pos.get(2);
  assert.ok(Combat.spawnBoss(r, type).ok);
  const q = floor(r, (x, y) => Math.min(x, y, g.world.w * 16 - x, g.world.h * 16 - y) > 130 && [0, 8, 16, 24, 32, 40, 48, 56].every(d => !World.feetBlocked(g.world, x + d, y) && !World.inWater(g.world, x + d, y)) && !g.world.bases.some(b => Math.hypot(x / 16 - b.x, y / 16 - b.y) < 12));
  const b = g.boss, hp = s.hp;
  Object.assign(g.pos.get(1), { dead: true, respawnAt: Infinity });
  Object.assign(s, { x: q.x + 40, y: q.y });
  Object.assign(b, q, { nextAt: 0, sequence: 1 });
  g.bossMove.home = q;
  Combat.tick(r, 0); assert.equal(b.aim?.skill, type === 'santa' ? 'fan' : 'dash'); assert.ok(b.aim.at > Date.now());
  s.y += 60; b.aim.at = 0; Combat.tick(r, 0); assert.equal(s.hp, hp);
  if (type === 'santa') assert.equal(g.balls.filter(b => b.bossShot).length, 3);
  g.balls = []; Object.assign(b, q, { nextAt: 0 }); s.y = q.y;
  Combat.tick(r, 0); assert.equal(b.aim?.skill, type === 'santa' ? 'freeze' : 'barrage');
  assert.ok(type === 'santa' ? b.aim.zones.length === 1 : b.aim.zones.length >= 1 && b.aim.zones.length <= 3);
  s.y += 100; b.aim.at = 0; Combat.tick(r, 0); assert.equal(s.hp, hp);
  assert.ok(g.fx.some(x => x.k === 'boom' && x.b === type));
});

test('coin-flip payout increments the receipt once and counts profit instead of stake', () => {
  const r = setup('prepare'), inv = Eco.invOf(r, 1);
  Object.assign(r.cfg.coinflip, { minBet: 10, winChance: 100, maxStreak: 1, multiplier: 1.5 }); inv.gold = 120;
  assert.ok(Eco.flipStart(r, 1, { stake: 100 }).ok); assert.equal(inv.gainSeq || 0, 0);
  assert.ok(Eco.flipGuess(r, 1, { side: 'front' }).auto); assert.equal(inv.gold, 170); assert.equal(inv.gainSeq, 1);
  assert.equal(Eco.statOf(r, 1).flipProfit, 50); assert.equal(Eco.flipCash(r, 1).ok, false);
});

test('boss sidesteps an incoming shot and enrages once at 30% HP', () => {
  const r = setup('battle'), g = r.game;
  assert.ok(Combat.spawnBoss(r, 'grinch').ok);
  const q = floor(r, (x, y) => Math.min(x, y, g.world.w * 16 - x, g.world.h * 16 - y) > 90 && [-24, -12, 0, 12, 24].every(dy => !g.combatH.blocked(g.world, x, y + dy) && !World.inWater(g.world, x, y + dy)) && !g.world.bases.some(b => World.inHQ(b, Math.floor(x / 16), Math.floor(y / 16))) && !g.combatH.isSolidPx(g.world, x - 10, y - 3));
  const b = g.boss, row = r.cfg.tables.snowballs.find(s => s.id === 'basic');
  Object.assign(b, q, { hp: b.max * .30 + row.damage });
  g.bossMove.home = q;
  const ball = (offset, speed) => ({ id: 99, x: q.x - offset, y: b.y - 12, dx: 1, dy: 0, v0: speed, sp: speed, range: 100, left: 100, owner: 1, type: 'basic', power: 1 });
  g.balls.push(ball(45, 240)); Combat.tick(r, .033); assert.ok(g.bossMove.dodge); assert.notEqual(b.y, q.y);
  assert.ok(g.bossMove.dodgeReady - Date.now() > 4000);
  g.balls = [ball(7, 320)]; Combat.tick(r, .025);
  assert.equal(b.phase, 2); assert.ok(b.hp <= b.max * .30);
  assert.equal(g.fx.filter(f => f.k === 'bossrage').length, 1);
  b.aim = { dx: 1, dy: 0, at: 0 }; Combat.tick(r, 0);
  const shot = g.balls.find(p => p.bossShot);
  assert.ok(shot.rage && shot.v0 > 350); assert.equal(shot.damage, r.cfg.boss.attackDamage * 1.5);
});
