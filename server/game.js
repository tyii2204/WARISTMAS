/**
 * game.js — 탑다운 맵 + 이동 + 채집(눈더미 파기) + 상점 위치 판정 (서버가 모두 판정)
 * ---------------------------------------------------------------
 * - 게임이 시작되면 맵을 한 번 만들고, 모든 라운드에서 같은 맵을 씁니다.
 * - 팀전: 팀마다 본부 1개 / 개인전: 사람마다 본부 1개. 본부 앞에는 팀 눈사람.
 * - 클라이언트는 "어느 방향으로 가고 싶은지"만 보내고, 실제 위치는 서버가 계산합니다.
 * - 나무·바위·건물 벽은 막힘. 본부는 정문으로 들어가 안을 돌아다닐 수 있습니다.
 * - 풀숲에 들어가면 다른 팀에게 위치가 전송되지 않습니다.
 * - 채집: 눈더미 옆에서 파기 → 삽의 파는 시간만큼 서 있으면 채집물이 가방에 들어감. 움직이면 취소.
 * - 상점: 내 본부 안이나 정문 앞에서만 열립니다 (economy.js).
 */
const WorldGen = require('../public/js/worldgen');
const Eco = require('./economy');
const Combat = require('./combat');
const Capture = require('./capture');
const Scoring = require('./scoring');
const Motion = require('../public/js/motion');

const TICK_MS = 33;        // ~30Hz physics and position delivery
const WATER_FREEZE_MS = 5000;
const FOOT_W = 5, FOOT_H = 3;

function colorOf(room, p, TEAMS, SOLO_HATS) {
  if (room.settings.mode === 'team') return (TEAMS.find(t => t.id === p.team) || {}).color || '#ccc';
  return (SOLO_HATS.find(h => h.id === p.hat) || {}).color || '#ccc';
}
function baseIdOf(room, p) { return room.settings.mode === 'team' ? p.team : 'p' + p.userId; }
function baseOf(room, uid) { const p = room.players.get(uid); const w = room.game.world; return p && w.bases.find(b => b.id === baseIdOf(room, p)); }

function create(room, io, TEAMS, SOLO_HATS, previewSeed) {
  const players = [...room.players.values()];
  let bases;
  if (room.settings.mode === 'team') {
    const used = room.includeEmptyTeams ? TEAMS : TEAMS.filter(t => players.some(p => p.team === t.id));
    bases = used.map(t => ({ id: t.id, color: t.color, name: t.name }));
  } else {
    bases = players.map(p => ({ id: 'p' + p.userId, color: colorOf(room, p, TEAMS, SOLO_HATS), name: p.username }));
  }
  const seed = previewSeed ?? (Math.random() * 2 ** 31) | 0;
  if (room.tutorial) bases.push({ id: 'practice', color: '#9b6be0', name: '연습 본부' });
  const scene = WorldGen.scenes[seed % WorldGen.scenes.length];
  const piles = room.cfg.gather.snowpileCount + (room.tutorial ? 0 : players.length * 3);
  const world = Capture.enabled(room) ? WorldGen.generateCapture(0, bases) : WorldGen.generate(seed, bases, { ...WorldGen.winterSize(bases.length), scene, piles });
  bases.forEach((b, i) => { world.bases[i].name = b.name; });
  const g = room.game;
  g.world = world;
  if (Combat.survivalOn(room)) g.survivalSides = new Set(players.map(p => p.team));
  g.pos = new Map();
  g.snowmen = {};
  const SM = Math.max(1, Number(room.cfg.snowman.hp) || 100);
  world.bases.forEach(b => { g.snowmen[b.id] = SM; });
  g.tickN = 0;
  g.io = io;
  g.colors = {};
  g.inv = new Map();
  g.vaults = {};
  g.names = {}; g.sideOfLeft = {}; g.points = {}; g.wins = {}; g.hpSum = {}; g.rstats = new Map(); g.tstats = new Map();
  players.forEach(p => { g.names[p.userId] = p.username; g.colors[p.userId] = colorOf(room, p, TEAMS, SOLO_HATS); Eco.invOf(room, p.userId); });
  g.piles = world.piles.map((p, id) => ({ id, x: p.x, y: p.y, v: p.v, full: true, digBy: null, respawnAt: 0 }));
  g.traps = []; g.trapSeq = 1;
  g.drops = []; g.dropSeq = 1;
  resetPiles(room);
  spawnAll(room);
  clearInterval(room.timers.tick);
  if (previewSeed == null) room.timers.tick = setInterval(() => tick(room), TICK_MS);
  if (io && !Capture.enabled(room)) io.to('room:' + room.id).emit('game:world', worldPayload(room));
}

function prepareCaptureRound(room) {
  const g = room.game, bases = g.world.bases;
  g.world = WorldGen.generateCapture(g.round - 1, bases);
  bases.forEach((b, i) => { g.world.bases[i].name = b.name; });
  g.rstats = new Map(); g.elim = {}; g.night = g.round === 1 ? Math.random() < .5 : !g.night; g.keepers = [];
  g.snowmen = Object.fromEntries(bases.map(b => [b.id, room.cfg.snowman.hp]));
  Capture.beginRound(room);
  spawnAll(room, true);
  g.io?.to('room:' + room.id).emit('game:world', worldPayload(room));
}

function resetPiles(room) { for (const p of room.game.piles) { p.full = true; p.digBy = null; } }
function pilesPayload(room) { return room.game.piles.map(p => [p.id, p.full ? 1 : 0]); }
function broadcastPiles(room) { const io = room.game.io; if (io) io.to('room:' + room.id).emit('game:piles', pilesPayload(room)); }

function worldPayload(room) {
  const g = room.game, w = g.world;
  return {
    seed: w.seed, w: w.w, h: w.h, ground: w.ground, solid: w.solid, bush: w.bush, objects: w.objects, bases: w.bases, scene: w.scene, bridge: w.bridge,
    capture: Capture.enabled(room) ? { map: w.captureMap, trees: w.trees, pickupKey: Capture.pickupKey(room), range: Capture.RANGE, upgrades: Capture.upgrades } : null,
    piles: g.piles.map(p => [p.id, p.x, p.y, p.v]), pileState: pilesPayload(room),
    colors: g.colors, mode: room.settings.mode, speed: (room.cfg.player && room.cfg.player.moveSpeed) || 80, layout: room.cfg.layout,
    digRange: room.cfg.gather.digRangePx, shopRange: room.cfg.shop.doorRangeTiles, lootRange: room.cfg.vault.lootRangePx, security: room.cfg.vault,
    audio: { sfx: Number(room.cfg.audio && room.cfg.audio.sfxEnabled) !== 0, bgm: Number(room.cfg.audio && room.cfg.audio.bgmEnabled) !== 0, volume: Number(room.cfg.audio && room.cfg.audio.defaultVolume) || 60 },
    // 이 방에서 쓰는 아이템 표 (상점·가방 화면용, 방이 만들어질 때의 어드민 수치)
    tables: { grades: room.cfg.tables.grades, items: room.cfg.tables.items, junk: room.cfg.tables.junk, shovels: room.cfg.tables.shovels, upgrades: room.cfg.tables.upgrades, enchants: room.cfg.tables.enchants, traps: Eco.trapRows(room.cfg) },
    snowballs: (room.cfg.tables.snowballs || []).map(r => ({ ...r, ammo: r.id === 'basic' ? 10 : 6, speed: Math.round((Number(r.speed) || 260) * ballSpeedPct(room)) })), snowmanMax: Math.max(1, Number(room.cfg.snowman.hp) || 100),
    combat: { range: room.cfg.combat.throwRangePx, minRange: room.cfg.combat.throwMinRangePx, chargeSec: room.cfg.combat.chargeSec, ultRange: room.cfg.combat.ultRangePx, ultHit: room.cfg.combat.ultHitRadiusPx, hp: Math.max(1, Number(room.cfg.player.hp) || 100) },
    impact: room.cfg.impact,
    stamina: { max: staMax(room), runMult: room.cfg.stamina.runMult, runCost: room.cfg.stamina.runCost, tackleCost: room.cfg.stamina.tackleCost, tackleCooldownSec: room.cfg.gather.tackleCooldownSec, slideSec: room.cfg.gather.tackleSlideSec, slideDist: room.cfg.gather.tackleDistPx }, trapMax: room.cfg.gather.trapMaxPerPlayer, bag: room.cfg.bag,
    coinflip: room.cfg.coinflip, growth: room.cfg.growth, growthLabels: Eco.GROWTH, warning: room.cfg.phase.warning, battleIntro: room.cfg.phase.battleIntro, depth: room.cfg.visuals?.depth ?? 10, visuals: room.cfg.visuals, notices: room.cfg.notices, autoDeposit: room.cfg.vault.autoDeposit, openInGather: room.cfg.shop.openInGather
  };
}

function ballSpeedPct(room) { return Math.max(0.2, (Number(room.cfg.combat.ballSpeedPct) || 100) / 100); }
function staMax(room, inv) { return Math.max(1, Number(room.cfg.stamina?.max) || 100) + Eco.bonus(room.cfg, inv, 'stamina'); }
const isSolidPx = WorldGen.solidAt, blocked = WorldGen.feetBlocked;
/** 발 위치(px)가 이 본부 안쪽 칸인지 (준비 단계에 밖으로 못 나가게) */
function feetInHQ(base, x, y) {
  return [[-FOOT_W, -FOOT_H], [FOOT_W, -FOOT_H], [-FOOT_W, 0], [FOOT_W, 0]].every(([ox, oy]) => WorldGen.inHQ(base, Math.floor((x + ox) / 16), Math.floor((y + oy - 2) / 16)));
}
function inBush(w, x, y) {
  const tx = Math.floor(x / 16), ty = Math.floor((y - 2) / 16);
  return tx >= 0 && ty >= 0 && tx < w.w && ty < w.h && w.bush.charCodeAt(ty * w.w + tx) === 49;
}

/** 본부 정문 앞 빈 칸 중에서 겹치지 않게 출발 위치를 고릅니다 (inside=true 면 본부 안) */
function spawnPoint(room, p, k, inside) {
  const g = room.game, w = g.world;
  const base = w.bases.find(b => b.id === baseIdOf(room, p)) || w.bases[0];
  if (base.shop) {
    const { fx, fy } = base.shop, across = [0,-1,1,-2,2,-3,3,0][k % 8];
    const x = base.x * 16 + 8 - fy * across * 13, y = base.y * 16 + 12 + fx * across * 13;
    if (!blocked(w,x,y)) return { x,y,dir:Math.abs(fx)>Math.abs(fy) ? (fx<0 ? 2 : 3) : (fy<0 ? 1 : 0) };
  }
  const offs = inside ? [[0, 0], [-2, 0], [2, 0], [-1, 1], [1, 1], [-3, 1], [3, 1], [0, -1]] : [[0, 4], [-2, 4], [2, 4], [-1, 5], [1, 5], [-3, 5], [3, 5], [0, 6]];
  for (let r = 0; r < offs.length + 30; r++) {
    const [ox, oy] = r < offs.length ? offs[(r + k) % offs.length] : [Math.round(Math.random() * 8 - 4), Math.round(Math.random() * 3 + 4)];
    const x = (base.x + ox) * 16 + 8, y = (base.y + oy) * 16 + 12;
    if (!blocked(w, x, y)) return { x, y };
  }
  return { x: base.x * 16 + 8, y: (base.y + 4) * 16 + 12 };
}

function spawnAll(room, inside) {
  const g = room.game; const counts = {};
  for (const p of room.players.values()) {
    const bid = baseIdOf(room, p); counts[bid] = (counts[bid] || 0) + 1;
    const s = spawnPoint(room, p, counts[bid] - 1, inside);
    const old = g.pos.get(p.userId) || {};
    const max = staMax(room, g.inv.get(p.userId));
    g.pos.set(p.userId, { x: s.x, y: s.y, dir: s.dir ?? 0, moving: false, ix: 0, iy: 0, dig: null, st: Math.min(old.st ?? max, max), stAt: 0, run: false, running: false, slide: null, tackleCd: 0, downUntil: 0, stuckUntil: 0 });
  }
}

const COMBAT_H = {
  isSolidPx,
  baseIdOf: null, spawnFor: null, vaultRow: WorldGen.HQ.inT
};
function combatHelpers(room) {
  return { ...COMBAT_H,
    baseIdOf: (uid) => { const p = room.players.get(uid); return p ? baseIdOf(room, p) : null; },
    sendMe: (uid) => sendMe(room, uid),
    insideHQ: (uid, base) => { const s = room.game.pos.get(uid); return !!s && !!base && feetInHQ(base, s.x, s.y); },
    blocked,
    spawnFor: (p) => spawnPoint(room, p, Math.floor(Math.random() * 8), false) };
}

function onPhase(room, phase) {
  const g = room.game; if (!g || !g.world) return;
  if (phase !== 'battle' && g.balls) Combat.stop(room);
  for (const [uid, s] of g.pos) { s.ix = 0; s.iy = 0; s.moving = false; s.dig = null; s.slide = null; s.downUntil = 0; s.stuckUntil = 0; s.waterFreezeUntil = 0; s.st = staMax(room, g.inv.get(uid)); s.run = s.running = s.runSpent = false; }
  g.traps = [];   // 단계가 바뀌면 깔린 덫은 모두 사라짐 (채집 덫 → 준비, 전투 덫 → 결과)
  g.drops = [];
  if (phase === 'gather') {
    g.night = !room.tutorial && Math.random() < 0.5;
    g.elim = {};
    g.lootWindow = false;
    if (g.snowmenBeforeDuel) { g.snowmen = g.snowmenBeforeDuel; g.snowmenBeforeDuel = null; }
    g.rstats = new Map();
    if (g.round > 1) {
      Eco.carryOver(room);
      const got = Eco.applyInterest(room);
      Scoring.giveSupport(room);
      g.fx = g.fx || []; for (const [side, amt] of Object.entries(got)) g.fx.push({ k: 'interest', side, amt, pct: Eco.interestPct(room.cfg, Eco.vaultOf(room, side)) });
    }
    spawnAll(room, !!room.tutorial);
    Combat.syncKeepers(room, true);
    resetPiles(room); broadcastPiles(room);
    if (Combat.survivalOn(room) || room.cfg.snowman.resetEachRound || g.round === 1) Object.keys(g.snowmen).forEach(k => { g.snowmen[k] = Math.max(1, Number(room.cfg.snowman.hp) || 100); });
  }
  if (phase === 'prepare' && !Capture.enabled(room)) {
    for (const p of g.piles) p.digBy = null;
    if (room.cfg.shop.prepareInHQ) spawnAll(room, true);
    // 못 판 물건 일부가 사라짐
    for (const [uid, lost] of Eco.loseUnsold(room)) { const sk = socketOf(room, uid); if (sk) sk.emit('game:lost', lost); }
  }
  if (phase === 'result' && !Capture.enabled(room)) Eco.autoDeposit(room);
  if (phase === 'battle') { if (room.tutorial) spawnAll(room, true); Eco.settleFlips(room); g.battleStartHp = { ...g.snowmen }; Combat.start(room, combatHelpers(room)); }
  sendMeAll(room);
}

function input(room, userId, payload) {
  const g = room.game; if (!g || !g.pos) return { ok: false };
  const s = g.pos.get(userId); if (!s) return { ok: false };
  let x = Number(payload.x) || 0, y = Number(payload.y) || 0;
  const len = Math.hypot(x, y);
  if (len > 1) { x /= len; y /= len; }
  s.ix = x; s.iy = y; s.run = !!payload.run;
  if (x || y) s.aim = null;
  if ((x || y) && s.dig) cancelDig(room, userId, '움직여서 파기를 멈췄어요');
  if ((x || y) && s.loot) Combat.lootCancel(room, userId, '움직여서 금고 털기를 멈췄어요');
  return { ok: true };
}

function canMove(room) { const ph = room.game && room.game.phase; return ph === 'gather' || ph === 'prepare' || ph === 'battle'; }

// ---------------------------------------------------------- 채집 (눈더미 파기)
function pilePx(p) { return { x: p.x * 16 + 8, y: p.y * 16 + 10 }; }

function startDig(room, uid, payload) {
  if (room.game.phase === 'battle' && room.game.lootWindow) return { ok:false, error:'최종 약탈 중에는 눈덩이를 캐지 못해요' };
  const g = room.game;
  const actor = g.pos.get(uid);
  if (actor && g.world.bases.some(base => feetInHQ(base, actor.x, actor.y))) return { ok: false, error: '본부 안에서는 눈을 팔 수 없어요' };
  if (actor && WorldGen.onCaptureStone(g.world,actor.x,actor.y)) return { ok:false, error:'돌바닥에서는 눈을 팔 수 없어요' };
  const drop = nearbyDrop(room, uid);
  if (drop) return pickup(room, uid, { id: drop.id });
  if (g.phase === 'battle') {
    const s = g.pos.get(uid), t = Date.now(), inv = Eco.invOf(room, uid);
    if (!s || Combat.frozen(s, t) || Combat.elimOf(room, uid) || t < s.downUntil || t < s.stuckUntil || s.dig || s.slide || s.loot || WorldGen.inWater(g.world, s.x, s.y)) return { ok: false, error: '지금은 눈을 팔 수 없어요' };
    const sec = Math.max(.6, Eco.digSecOf(room.cfg, inv));
    s.dig = { ammo: true, endsAt: t + sec * 1000, sec }; s.ix = s.iy = 0;
    return { ok: true, sec };
  }
  if (g.phase !== 'gather') return { ok: false, error: '눈더미는 채집 시간에만 팔 수 있어요' };
  const s = g.pos.get(uid); if (!s) return { ok: false };
  const range = room.cfg.gather.digRangePx;
  let pile = g.piles.find(p => p.id === Number(payload.pileId));
  if (!pile || !pile.full) {   // 가장 가까운 눈더미
    let best = null, bd = 1e9;
    for (const p of g.piles) { if (!p.full) continue; const c = pilePx(p), d = Math.hypot(c.x - s.x, c.y - s.y); if (d < bd) { bd = d; best = p; } }
    pile = best;
  }
  if (!pile) return { ok: false, error: '근처에 눈더미가 없어요' };
  const c = pilePx(pile);
  if (Math.hypot(c.x - s.x, c.y - s.y) > range + 4) return { ok: false, error: '눈더미 가까이 가야 해요' };
  if (pile.digBy && pile.digBy !== uid) return { ok: false, error: '다른 사람이 파는 중이에요' };
  if (s.dig) { const old = g.piles[s.dig.pileId]; if (old && old.digBy === uid) old.digBy = null; }
  if (Date.now() < s.downUntil || Date.now() < s.stuckUntil || s.slide) return { ok: false, error: '지금은 팔 수 없어요' };
  const inv = Eco.invOf(room, uid);
  if (Eco.bagCount(inv) >= Eco.bagCap(room.cfg, inv)) return { ok: false, error: '가방이 가득 찼어요. 본부에 들어가서 팔고 오세요' };
  const sec = Eco.digSecOf(room.cfg, inv);
  pile.digBy = uid;
  s.dig = { pileId: pile.id, endsAt: Date.now() + sec * 1000, sec };
  s.ix = 0; s.iy = 0;
  s.dir = Math.abs(c.x - s.x) > Math.abs(c.y - s.y) ? (c.x < s.x ? 2 : 3) : (c.y < s.y ? 1 : 0);
  return { ok: true, pileId: pile.id, sec, endsAt: s.dig.endsAt };
}

function cancelDig(room, uid, why) {
  const g = room.game, s = g.pos.get(uid);
  if (!s || !s.dig) return { ok: true };
  const p = g.piles[s.dig.pileId]; if (p && p.digBy === uid) p.digBy = null;
  s.dig = null;
  const sk = socketOf(room, uid); if (sk) sk.emit('game:digCancel', { why: why || '' });
  return { ok: true };
}

function finishDig(room, uid) {
  const g = room.game, s = g.pos.get(uid), pile = g.piles[s.dig.pileId];
  const ammo = s.dig.ammo;
  s.dig = null;
  if (ammo) {
    const inv = Eco.invOf(room, uid), n = 5;
    inv.ammo.basic = (inv.ammo.basic || 0) + n;
    g.fx.push({ k: 'dig', v: uid, x: s.x, y: s.y });
    socketOf(room, uid)?.emit('game:dug', { ammo: n }); sendMe(room, uid); return;
  }
  if (!pile || !pile.full) return;
  pile.full = false; pile.digBy = null;
  pile.respawnAt = Date.now() + room.cfg.gather.snowpileRespawnSec * 1000;
  const inv = Eco.invOf(room, uid);
  const sample = room.tutorial && room.cfg.tables.items[0];
  const drop = sample ? { kind: 'item', id: sample.id, grade: room.cfg.tables.grades[0]?.id } : Eco.rollDrop(room.cfg, Eco.luckOf(room.cfg, inv));
  const drops = [drop];
  if (Math.random() * 100 < Math.min(100, (room.cfg.gather.extraChance || 0) + Eco.bonus(room.cfg, inv, 'drop'))) {
    for (let i = 0; i < Math.floor(room.cfg.gather.extraCount ?? 1); i++) drops.push({ ...drop });
  }
  const got = [];
  for (const d of drops) if (Eco.bagCount(inv) < Eco.bagCap(room.cfg, inv) && Eco.addToBag(inv, d)) {
    got.push(d);
    Eco.addStat(room, uid, 'dug'); Eco.addStat(room, uid, 'digValue', Eco.unitPrice(room.cfg, d, false) || 0);
  }
  g.fx = g.fx || []; g.fx.push({ k: 'dig', x: pile.x * 16 + 8, y: pile.y * 16 + 10, v: uid });
  broadcastPiles(room);
  const sk = socketOf(room, uid);
  if (sk) sk.emit('game:dug', { pileId: pile.id, drop: describeDrop(room, drop), count: got.length });
  sendMe(room, uid);
}

// ---------------------------------------------------------- 상점 위치 판정
function shopZone(room, uid) {
  const g = room.game, s = g.pos.get(uid), base = baseOf(room, uid);
  if (!s || !base) return false;
  const tx = Math.floor(s.x / 16), ty = Math.floor((s.y - 2) / 16), r = room.cfg.shop.doorRangeTiles;
  if (WorldGen.inHQ(base, tx, ty)) return true;
  if (base.shop) return false;
  return Math.abs(tx - base.door.x) <= r && ty >= base.door.y && ty <= base.door.y + r;
}
function insideHQ(room, uid) {
  const s = room.game.pos.get(uid), base = baseOf(room, uid);
  return !!(s && base && WorldGen.inHQ(base, Math.floor(s.x / 16), Math.floor((s.y - 2) / 16)));
}
function shopOpen(room, uid, action = 'shopCheck') {
  const ph = room.game.phase;
  if (ph === 'battle') {
    if (!['shopCheck', 'ammo', 'deposit', 'withdraw', 'hireKeeper'].includes(action)) return '전투 중에는 눈덩이 구매, 금고 입출금, 경호원 고용만 할 수 있어요';
    const s = room.game.pos.get(uid);
    const t = Date.now();
    if (s?.dead && Number.isFinite(s.respawnAt) && room.game.snowmen[Combat.sideOf(room, uid)] > 0 && !Combat.elimOf(room, uid) && !room.tutorial) {
      if (action === 'shopCheck') return null;
      if (action === 'ammo') return null; // Pocket purchases are available while waiting to respawn.
      return '금고와 경호원은 부활한 뒤 우리 본부에서 이용해 주세요';
    }
    if (!s || Combat.frozen(s, t) || t < s.downUntil || t < s.stuckUntil || Combat.elimOf(room, uid)) return '지금은 상점을 이용할 수 없어요';
    if (!insideHQ(room, uid)) return Capture.enabled(room) ? '전투 중에는 우리 팀 노점 근처에서만 상점을 열 수 있어요' : '전투 중에는 우리 본부 안에서만 상점을 열 수 있어요';
    return null;
  }
  if (ph !== 'prepare' && !(ph === 'gather' && room.cfg.shop.openInGather)) return '지금은 상점이 닫혀 있어요';
  if (!shopZone(room, uid)) return Capture.enabled(room) ? '우리 팀 노점 가까이에서 상점을 열어 주세요' : '상점은 우리 본부 안이나 정문 앞에서만 열 수 있어요';
  return null;
}

// ---------------------------------------------------------- 태클 · 덫 (채집 시간)
const DIRV = [[0, 1], [0, -1], [-1, 0], [1, 0]];
function tackle(room, uid, p) {
  const g = room.game, s = g.pos.get(uid), ga = room.cfg.gather, t = Date.now();
  if (g.lootWindow) return { ok: false, error: '최종 약탈 중에는 태클할 수 없어요' };
  if (g.phase !== 'gather' && g.phase !== 'battle') return { ok: false, error: '태클은 채집·전투 시간에만 할 수 있어요' };
  if (!s || s.slide) return { ok: false };
  if (WorldGen.inWater(g.world, s.x, s.y)) return { ok: false, error: '물 위에서는 태클할 수 없어요' };
  if (g.phase === 'battle' && (Combat.frozen(s, t) || Combat.elimOf(room, uid))) return { ok: false };
  if (t < s.downUntil || t < s.stuckUntil) return { ok: false, error: '지금은 움직일 수 없어요' };
  if (t < s.tackleCd) return { ok: false, error: '태클을 다시 쓰려면 조금 기다려야 해요', cd: true };
  const cost = Number(room.cfg.stamina.tackleCost) || 0;
  if (s.st < cost) return { ok: false, error: '기력이 모자라요', noSt: true };
  let dx = Number(p.dx) || 0, dy = Number(p.dy) || 0;
  if (Math.hypot(dx, dy) < 0.1) { dx = s.ix; dy = s.iy; }
  if (Math.hypot(dx, dy) < 0.1) [dx, dy] = DIRV[s.dir] || DIRV[0];
  const l = Math.hypot(dx, dy); if (!Number.isFinite(l) || l < .01) return { ok: false }; dx /= l; dy /= l;
  if (s.dig) cancelDig(room, uid);
  if (s.loot) Combat.lootCancel(room, uid, '태클해서 금고 열기를 멈췄어요');
  s.st -= cost; s.stAt = t;
  const sec = Math.max(0.1, Number(ga.tackleSlideSec) || 0.55);
  s.slide = { dx, dy, left: Number(ga.tackleDistPx) || 48, sp: (Number(ga.tackleDistPx) || 48) / sec };
  s.tackleCd = t + (Number(ga.tackleCooldownSec) || 0) * 1000;
  s.dir = Math.abs(dx) > Math.abs(dy) ? (dx < 0 ? 2 : 3) : (dy < 0 ? 1 : 0);
  g.fx = g.fx || []; g.fx.push({ k: 'slide', v: uid, x: Math.round(s.x), y: Math.round(s.y) });
  return { ok: true };
}
function downed(room, vid, sec, byUid, why) {
  const g = room.game, v = g.pos.get(vid), t = Date.now(); if (!v) return;
  v.downUntil = Math.max(v.downUntil || 0, t + sec * 1000);
  v.slide = null; v.ix = 0; v.iy = 0;
  if (v.dig) cancelDig(room, vid, why);
  if (Capture.enabled(room)) Capture.spill(room, vid, v, (x, y) => blocked(g.world, x, y));
  if (v.loot && !room.cfg.vault.lootOnHit) Combat.lootCancel(room, vid, why);
}
function spill(room, uid, s) {
  const inv = Eco.invOf(room, uid), pct = room.cfg.gather.tackleDropPct ?? 10;
  let total = Eco.bagCount(inv);
  if (!total || pct <= 0) return;
  const items = [], n = Math.min(total, Math.max(1, Math.floor(total * pct / 100)));
  for (let i = 0; i < n; i++) {
    let pick = Math.floor(Math.random() * total--);
    const entry = inv.bag.find(e => (pick -= e.n) < 0);
    items.push({ kind: entry.kind, id: entry.id, grade: entry.grade }); entry.n--;
  }
  inv.bag = inv.bag.filter(e => e.n > 0); s.bagValue = Eco.bagValue(room.cfg, inv);
  room.game.drops.push({ id: room.game.dropSeq++, x: Math.round(s.x), y: Math.round(s.y), items });
  sendMe(room, uid);
}
function describeDrop(room, drop) {
  const row = (drop.kind === 'item' ? room.cfg.tables.items : room.cfg.tables.junk).find(r => r.id === drop.id);
  return { ...drop, name: row?.name || drop.name, price: row ? Eco.unitPrice(room.cfg, drop) : null, coupon: row?.effect === 'coupon' };
}
function nearbyDrop(room, uid, id) {
  const g = room.game, s = g.pos.get(uid); if (!s) return null;
  const mine = baseOf(room, uid)?.id;
  let best = null, closest = 29;
  for (const drop of g.drops || []) {
    if (id != null && drop.id !== id || drop.recovery && (drop.recovery.side !== mine || s.cargo)) continue;
    const d = Math.hypot(drop.x - s.x, drop.y - s.y);
    if (d < closest && Motion.sweptHit(s.x, s.y, s.x, s.y, drop.x, drop.y, 28, (x, y) => isSolidPx(g.world, x, y - 2))) { closest = d; best = drop; }
  }
  return best;
}
function pickup(room, uid, p) {
  const g = room.game, s = g.pos.get(uid), t = Date.now();
  if (!s || s.dead || !['gather', 'battle'].includes(g.phase) || Combat.frozen(s, t) || t < s.downUntil || t < s.stuckUntil || t < (s.waterFreezeUntil || 0) || s.slide || Combat.elimOf(room, uid)) return { ok: false, error: '지금은 주울 수 없어요' };
  const drop = nearbyDrop(room, uid, p.id == null ? null : Number(p.id));
  if (!drop) return { ok: false, error: '주울 수 있는 물건 가까이 가야 해요' };
  if (s.dig) cancelDig(room, uid);
  if (drop.recovery) {
    const { side, taken } = drop.recovery;
    g.drops = g.drops.filter(d => d !== drop);
    s.cargo = { side, taken, amount: taken, recovering: true };
    return { ok: true, recovered: taken, picked: true };
  }
  if (drop.gold) {
    g.drops = g.drops.filter(d => d !== drop);
    Eco.credit(Eco.invOf(room, uid), drop.gold, true); Eco.addStat(room, uid, 'reward', drop.gold);
    return { ok: true, gold: drop.gold, picked: true };
  }
  const inv = Eco.invOf(room, uid), n = Math.min(drop.items.length, Eco.bagCap(room.cfg, inv) - Eco.bagCount(inv));
  if (n <= 0) return { ok: false, error: '가방이 가득 찼어요' };
  const found = new Map();
  for (const entry of drop.items.splice(0, n)) {
    Eco.addToBag(inv, entry);
    const key = `${entry.kind}:${entry.id}:${entry.grade || ''}`;
    if (!found.has(key)) found.set(key, { drop: describeDrop(room, entry), count: 0 });
    found.get(key).count++;
  }
  delete drop.icons;
  if (!drop.items.length) g.drops = g.drops.filter(d => d !== drop);
  s.bagValue = Eco.bagValue(room.cfg, inv);
  return { ok: true, count: n, items: [...found.values()], picked: true };
}
function placeTrap(room, uid, p) {
  const g = room.game, s = g.pos.get(uid), inv = Eco.invOf(room, uid), ga = room.cfg.gather;
  if (g.lootWindow) return { ok: false, error: '최종 약탈 중에는 덫을 깔 수 없어요' };
  if (g.phase !== 'gather' && g.phase !== 'battle') return { ok: false, error: '덫은 채집·전투 시간에만 깔 수 있어요' };
  if (g.phase === 'battle' && (Combat.frozen(s, Date.now()) || Combat.elimOf(room, uid))) return { ok: false, error: '지금은 덫을 깔 수 없어요' };
  const rows = Eco.trapRows(room.cfg);
  const id = String(p.id || (rows.find(r => (inv.traps[r.id] || 0) > 0) || {}).id || '');
  const row = rows.find(r => r.id === id);
  if (!row || !(inv.traps[id] > 0)) return { ok: false, error: '가진 덫이 없어요. 본부 상점에서 사 오세요' };
  const mine = g.traps.filter(x => x.owner === uid).length;
  if (mine >= (Number(ga.trapMaxPerPlayer) || 0)) return { ok: false, error: `덫은 한 번에 ${ga.trapMaxPerPlayer}개까지 깔 수 있어요` };
  if (!s || g.world.bases.some(base => feetInHQ(base, s.x, s.y))) return { ok: false, error: '본부 안에는 덫을 깔 수 없어요' };
  inv.traps[id] -= 1; if (!inv.traps[id]) delete inv.traps[id];
  g.traps.push({ id: g.trapSeq++, type: id, x: Math.round(s.x), y: Math.round(s.y), owner: uid, side: baseIdOf(room, room.players.get(uid)), armed: Date.now() + 400, ownerLeft: false, until: Date.now() + (Number(ga.trapDurationSec) || 60) * 1000, sec: Number(id === 'trap_mine' ? row.sec : row.value) || 0, damage: Number(row.value) || 0 });
  g.fx.push({ k: 'trapSet', x: s.x, y: s.y, by: uid, t: id });
  return { ok: true, msg: `${row.name}을(를) 깔았어요` };
}
function trapTick(room, now) {
  const g = room.game; if (!g.traps.length) return;
  const R = Number(room.cfg.gather.trapRadiusPx) || 9;
  g.traps = g.traps.filter(tr => {
    if (now >= tr.until) return false;
    if (g.tiebreak && Combat.elimOf(room, tr.owner)) return false;
    const owner = g.pos.get(tr.owner);
    if (!owner || Math.hypot(owner.x - tr.x, owner.y - tr.y) > R) tr.ownerLeft = true;
    if (now < tr.armed) return true;
    for (const [uid, s] of g.pos) {
      const p = room.players.get(uid); if (!p || !p.connected) continue;
      if (g.tiebreak && Combat.elimOf(room, uid)) continue;
      if ((uid === tr.owner && !tr.ownerLeft) || (uid !== tr.owner && baseIdOf(room, p) === tr.side) || s.dead || now < s.downUntil) continue;
      if (Math.hypot(s.x - tr.x, s.y - tr.y) > R) continue;
      if (tr.type === 'trap_hole') { s.stuckUntil = now + tr.sec * 1000; s.slide = null; s.ix = 0; s.iy = 0; if (s.dig) cancelDig(room, uid, '눈 구덩이에 빠졌어요'); }
      else if (tr.type === 'trap_mine') {
        for (const [vid, v] of g.pos) if (!v.dead && (!g.tiebreak || !Combat.elimOf(room, vid)) && Math.hypot(v.x - tr.x, v.y - tr.y) <= 26 && (vid === tr.owner || !sameSide(room, tr.owner, vid))) {
          downed(room, vid, tr.sec, tr.owner, '눈 지뢰가 터졌어요');
          if (g.phase === 'battle') Combat.damage(room, vid, tr.damage, tr.owner, 'trap_mine');
        }
      } else downed(room, uid, tr.sec, tr.owner, '얼음 덫에 미끄러졌어요');
      if (uid !== tr.owner) Eco.addStat(room, tr.owner, 'trapHits');
      g.fx = g.fx || []; g.fx.push({ k: 'trap', t: tr.type, x: tr.x, y: tr.y, v: uid, by: tr.owner });
      return false;
    }
    return true;
  });
}

/** 지도에서 여는 팀 상황판: 우리 팀은 자세히, 다른 팀은 처치·사망·눈사람만 */
function board(room, uid) {
  const g = room.game, me = room.players.get(uid); if (!me) return { ok: false };
  const mySide = baseIdOf(room, me), st = (u) => Eco.statOf(room, u, false);
  const captures = g.capture && new Map(Capture.rows(room).map(r => [r.id, r]));
  const sides = g.world.bases.map(b => {
    const ps = [...room.players.values()].filter(p => baseIdOf(room, p) === b.id);
    const mine = b.id === mySide;
    const row = { id: b.id, name: b.name, color: b.color, mine, snowman: Math.round(g.snowmen[b.id] || 0), elim: !!(g.elim && g.elim[b.id]),
      kills: ps.reduce((a, p) => a + st(p.userId).kills, 0), deaths: ps.reduce((a, p) => a + st(p.userId).deaths, 0) };
    if (captures) row.tree = { count: captures.get(b.id).count, points: captures.get(b.id).points };
    if (mine) {
      if (!captures) row.vault = Eco.vaultOf(room, b.id).gold;
      row.players = ps.map(p => {
        const inv = Eco.invOf(room, p.userId);
        return { name: p.username, me: p.userId === uid, gold: inv.gold, sale: Eco.bagValue(room.cfg, inv), kills: st(p.userId).kills, deaths: st(p.userId).deaths };
      });
    }
    return row;
  });
  return { ok: true, sides, max: Math.max(1, Number(room.cfg.snowman.hp) || 100) };
}

const ACTIONS = {
  tackle, pickup, trap: placeTrap, board: (room, uid) => board(room, uid), buyTrap: Eco.buyTrap,
  throw: (room, uid, p) => Combat.throwBall(room, uid, p),
  chargeStart: Combat.chargeStart,
  ult: (room, uid, p) => Combat.ultimate(room, uid, p),
  loot: (room, uid) => Combat.lootStart(room, uid),
  lootTake: Combat.lootTake,
  lootCancel: (room, uid) => Combat.lootCancel(room, uid, ''),
  dig: (room, uid, p) => startDig(room, uid, p),
  digCancel: (room, uid) => cancelDig(room, uid),
  shopCheck: (room, uid) => { const e = shopOpen(room, uid); return e ? { ok: false, error: e } : { ok: true }; },
  ammo: Eco.buyAmmo, sell: Eco.sell, upgrade: Eco.buyUpgrade, hireKeeper: Combat.hireKeeper,
  flipStart: Eco.flipStart, flipGuess: Eco.flipGuess, flipCash: Eco.flipCash,
  deposit: Eco.deposit, withdraw: (room, uid, p) => Eco.withdraw(room, uid, p, () => sendMeTeam(room, uid))
};
const SHOP_ACTIONS = new Set(['sell', 'upgrade', 'ammo', 'buyTrap', 'flipStart', 'flipGuess', 'flipCash', 'deposit', 'withdraw', 'hireKeeper']);

const NO_ME = new Set(['dig', 'digCancel', 'shopCheck', 'throw', 'chargeStart', 'ult', 'loot', 'lootCancel', 'tackle', 'board']);
function adminAction(room, uid, p) {
  if (p.action === 'chargeUlt') {
    const s = room.game.pos.get(uid);
    if (room.game.phase !== 'battle' || !s || s.dead || Combat.elimOf(room, uid)) return { ok: false, error: '살아 있는 전투 중에만 충전할 수 있어요' };
    s.ult = room.cfg.combat.ultChargeNeeded;
    return { ok: true, msg: '궁극기 게이지를 채웠어요' };
  }
  if (p.action === 'testEvent') {
    if (!['gather', 'prepare', 'battle'].includes(room.game.phase) || !['vault', 'alarm', 'snow', 'ammo', 'battle'].includes(p.event)) return { ok: false, error: '지금은 이 이벤트를 시험할 수 없어요' };
    return { ok: true, event: p.event };
  }
  if (p.action === 'boss') return Capture.enabled(room) ? { ok: false, error: '쟁탈전에는 보스가 없어요' } : Combat.spawnBoss(room, p.kind);
  if (['dummySpawn', 'dummyHp', 'dummyRemove'].includes(p.action)) return Combat.practiceDummy(room, uid, p);
  if (p.action === 'gold') {
    const g = room.game; g.unlimited ||= new Set();
    if (!g.unlimited.delete(uid)) g.unlimited.add(uid);
    sendMe(room, uid); return { ok: true, msg: g.unlimited.has(uid) ? '이 방에서 내 골드 무한 켜짐' : '골드 무한 꺼짐' };
  }
  return { ok: false, error: '없는 관리 동작이에요' };
}
function action(room, uid, name, payload) {
  const g = room.game; if (!g || !g.world) return { ok: false, error: '게임 중이 아니에요' };
  if (Capture.enabled(room)) {
    if (['ornamentPickup', 'ornamentDetach'].includes(name)) return Capture.act(room, uid, name, payload || {});
    if (name === 'upgrade' && Object.hasOwn(Capture.upgrades, payload?.stat)) {
      const error = shopOpen(room, uid, name); if (error) return { ok: false, error };
      const r = Capture.upgrade(room, uid, payload); if (r.ok) sendMeTeam(room, uid);
      return r;
    }
    if (payload?.fromVault === true || ['sell', 'shovel', 'deposit', 'withdraw', 'hireKeeper', 'loot', 'lootCancel', 'lootTake', 'flipStart', 'flipGuess', 'flipCash'].includes(name) ||
        name === 'upgrade' && !['move', 'hp', 'stamina', 'throw'].includes(payload?.stat)) return { ok: false, error: '쟁탈전에서 쓰지 않는 기능이에요' };
  }
  const fn = Object.hasOwn(ACTIONS, name) && ACTIONS[name]; if (!fn) return { ok: false, error: '알 수 없는 동작' };
  if (Date.now() < (g.pos.get(uid)?.waterFreezeUntil || 0) && ['dig', 'tackle', 'trap'].includes(name)) return { ok: false, error: '꽁꽁 얼어서 움직일 수 없어요' };
  if (g.phase === 'battle' && Combat.elimOf(room, uid) && name !== 'board') return { ok: false, error: '지금은 관전만 할 수 있어요' };
  if (SHOP_ACTIONS.has(name)) { const e = shopOpen(room, uid, name); if (e) return { ok: false, error: e }; }
  if (name === 'hireKeeper' && !insideHQ(room, uid)) return { ok: false, error: '본부 안에서 고용해 주세요' };
  if (name === 'sell' && !insideHQ(room, uid)) return { ok: false, error: '물건은 본부 안에 들어가야 팔 수 있어요' };
  const fromVault = payload?.fromVault === true && ['upgrade', 'ammo', 'buyTrap'].includes(name);
  if (fromVault && g.phase === 'battle' && g.pos.get(uid)?.dead) return { ok: false, error: '금고는 부활한 뒤 우리 본부에서 이용해 주세요' };
  if (fromVault && payload?.all === true) return { ok: false, error: '최대 구매에는 내 지갑의 골드만 써요' };
  if (fromVault && !insideHQ(room, uid)) return { ok: false, error: '본부 안에서 금고 골드를 쓸 수 있어요' };
  const inv = Eco.invOf(room, uid), free = !fromVault && payload?.all !== true && g.unlimited?.has(uid) && ['upgrade', 'ammo', 'buyTrap'].includes(name), gold = inv.gold;
  const boostingStamina = name === 'upgrade' && payload?.stat === 'stamina';
  const formerMax = boostingStamina ? staMax(room, inv) : 0;
  if (free) inv.gold = Math.max(1e9, gold);
  let r;
  try { r = fromVault ? Eco.buyFromVault(room, uid, payload, fn) : fn(room, uid, payload || {}); } finally { if (free) inv.gold = gold; }
  if (r && r.ok && (!NO_ME.has(name) || r.picked)) {
    const s = boostingStamina && g.pos.get(uid);
    if (s) s.st += staMax(room, inv) - formerMax;
    if (fromVault || ['deposit', 'withdraw', 'hireKeeper'].includes(name) || (name === 'upgrade' && ['interest', 'security'].includes(payload.stat))) sendMeTeam(room, uid); else sendMe(room, uid);
  }
  return r;
}

// ---------------------------------------------------------- 내 정보 보내기
function socketOf(room, uid) {
  const io = room.game && room.game.io; if (!io) return null;
  const set = io.sockets.adapter.rooms.get('room:' + room.id); if (!set) return null;
  for (const sid of set) { const sk = io.sockets.sockets.get(sid); if (sk && sk.data.user && sk.data.user.id === uid) return sk; }
  return null;
}
function sendMe(room, uid) {
  if (!room.game || !room.game.world || !room.players.has(uid)) return;
  const sk = socketOf(room, uid); if (sk) { const view = Eco.meView(room, uid); if (view.vault) view.vault.keeper = Combat.keeperView(room, uid); sk.emit('game:me', view); }
}
function sendMeTeam(room, uid) {
  const p = room.players.get(uid);
  if (room.settings.mode !== 'team' || !p) return sendMe(room, uid);
  for (const q of room.players.values()) if (q.team === p.team) sendMe(room, q.userId);
}
function sendMeAll(room) { for (const uid of room.players.keys()) sendMe(room, uid); }

// ---------------------------------------------------------- 매 틱
function tick(room) {
  const g = room.game;
  if (!g || !g.world) { clearInterval(room.timers.tick); return; }
  const w = g.world, dt = TICK_MS / 1000, now = Date.now();
  const speed = (room.cfg.player && room.cfg.player.moveSpeed) || 80;
  const move = canMove(room), sc = room.cfg.stamina;
  if (g.phase === 'battle') Combat.beginStep(room);
  for (const [uid, s] of g.pos) {
    const p = room.players.get(uid);
    if (!p) { if (s.cargo) Combat.returnCargo(room, s); if (s.loot) Combat.lootCancel(room, uid, ''); if (g.phase === 'battle' && Capture.enabled(room)) Capture.spill(room, uid, s, (x, y) => blocked(w, x, y)); g.pos.delete(uid); continue; }
    if (Capture.enabled(room)) {
      s.captureSide = p.team;
      if (!p.connected && (s.ornaments?.length || s.unhook)) Capture.spill(room, uid, s, (x, y) => blocked(w, x, y));
    }
    const startX = s.x, startY = s.y;
    s.vx = 0; s.vy = 0;
    if (g.phase === 'battle' && g.tiebreak && Combat.elimOf(room, uid)) { s.moving = s.running = false; continue; }
    if (s.dig) {
      if (!p.connected || (g.phase !== 'gather' && !(g.phase === 'battle' && s.dig.ammo))) cancelDig(room, uid);
      else if (now >= s.dig.endsAt) finishDig(room, uid);
    }
    const stopped = Combat.frozen(s, now) || now < (s.downUntil || 0) || now < (s.stuckUntil || 0) || now < (s.waterFreezeUntil || 0);
    const inv = g.inv.get(uid);
    const SMAX = staMax(room, inv);
    const bagMul = inv ? Eco.speedOfBag(room.cfg, inv) : 1;
    if (g.tickN % 6 === 0 || s.bagValue == null) s.bagValue = inv ? Eco.bagValue(room.cfg, inv) : 0;
    const wet = move && WorldGen.inWater(w, s.x, s.y);
    if (!wet && now >= (s.waterFreezeUntil || 0)) s.waterFreezeUntil = 0;
    if (wet && p.connected && !s.dead) {
      s.slide = null; s.stAt = now;
      s.st = Math.max(0, s.st - (room.cfg.river?.stamina || 0) * dt);
      if (!s.st && g.phase !== 'gather') {
        const hurt = (room.cfg.river?.hp || 0) * dt;
        if (g.phase === 'battle') Combat.damage(room, uid, hurt, null, 'river', null, true);
        else if (hurt) {
          s.hp = (s.hp ?? Combat.maxHp(room, uid)) - hurt;
          if (s.hp <= 0) { if (s.dig) cancelDig(room, uid); Object.assign(s, spawnPoint(room, p, 0, false), { hp: Combat.maxHp(room, uid), st: SMAX, ix: 0, iy: 0 }); }
        }
      }
    }
    if (Combat.advanceKnock(s, dt, (x, y) => blockedFor(room, uid, s, x, y))) {
      s.moving = s.running = false;
      s.vx = (s.x - startX) / dt; s.vy = (s.y - startY) / dt;
      continue;
    }
    // 태클 미끄러지기: 입력 무시, 바라보는 쪽으로
    if (s.slide && move && !stopped) {
      if (s.slide.left <= 0) s.slide = null;
      else {
        const travel = Math.min(s.slide.left, s.slide.sp * dt);
        const vx = s.slide.dx * travel, vy = s.slide.dy * travel;
        s.slide.left -= travel;
        for (let moved = 0; moved < travel;) {
          const step = Math.min(3, travel - moved) / travel;
          if (blockedFor(room, uid, s, s.x + vx * step, s.y + vy * step) || WorldGen.inWater(w, s.x + vx * step, s.y + vy * step)) { s.slide = null; break; }
          s.x += vx * step; s.y += vy * step; moved += step * travel;
          if (travel - moved < .00001) break;
        }
        s.moving = true; s.running = false;
        s.vx = (s.x - startX) / dt; s.vy = (s.y - startY) / dt;
        for (const [vid, v] of g.pos) {
          if (!s.slide || vid === uid || v.dead || (g.tiebreak && Combat.elimOf(room, vid)) || now < (v.downUntil || 0)) continue;
          const vp = room.players.get(vid); if (!vp?.connected || baseIdOf(room, vp) === baseIdOf(room, p)) continue;
          if ((v.x - startX) * vx + (v.y - startY) * vy < -4 * travel || !Motion.sweptHit(startX, startY, s.x, s.y, v.x, v.y, 18, (x, y) => isSolidPx(w, x, y - 1))) continue;
          const mutual = !!v.slide;
          downed(room, vid, room.cfg.gather.downedSec ?? 4, uid, '태클에 맞아 쓰러졌어요');
          if (g.phase === 'gather') spill(room, vid, v);
          if (mutual) {
            downed(room, uid, room.cfg.gather.downedSec ?? 4, vid, '서로 태클해 쓰러졌어요');
            s.hp = v.hp = 1; s.lastDamageAt = v.lastDamageAt = now;
            if (g.phase === 'gather') spill(room, uid, s);
            Eco.addStat(room, vid, 'tackles');
            g.fx.push({ k: 'tackle', v: uid, by: vid, x: Math.round(s.x), y: Math.round(s.y) });
          }
          const tackleHurt = Number(room.cfg.gather.tackleDamage) || 0;
          if (!mutual && g.phase === 'battle' && room.cfg.gather.tackleBattleDamage) Combat.damage(room, vid, tackleHurt, uid, 'tackle');
          if (!mutual && g.phase === 'gather' && room.cfg.gather.tackleGatherDamage && tackleHurt > 0) {
            v.hp = Math.max(0, (v.hp ?? Combat.maxHp(room, vid)) - tackleHurt);
            if (!v.hp) Object.assign(v, spawnPoint(room, vp, 0, false), { hp: Combat.maxHp(room, vid), st: staMax(room, g.inv.get(vid)) });
          }
          Eco.addStat(room, uid, 'tackles');
          g.fx = g.fx || []; g.fx.push({ k: 'tackle', v: vid, by: uid, x: Math.round(v.x), y: Math.round(v.y) });
          s.slide = null; break;
        }
        const boss = g.boss;
        if (boss && g.phase === 'battle' && room.cfg.gather.tackleBattleDamage && s.slide
            && (boss.x - startX) * vx + (boss.y - startY) * vy >= -4 * travel
            && Motion.sweptHit(startX, startY, s.x, s.y, boss.x, boss.y, 23, (x, y) => isSolidPx(w, x, y - 1))
            && Combat.hitBoss(room, { owner: uid, type: 'tackle', power: 1, dx: s.slide.dx, dy: s.slide.dy })) {
          Eco.addStat(room, uid, 'tackles'); s.slide = null;
        }
        continue;
      }
    }
    if (stopped && s.slide) s.slide = null;
    let mv = move && p.connected && (s.ix || s.iy) && !stopped && !s.dead;
    const runCost = Math.max(0, Number(sc.runCost) || 0);
    if (!s.run) s.runSpent = false;
    const wantRun = mv && s.run && (!runCost || (!s.runSpent && s.st > 0));
    if (wantRun && runCost) {
      s.stAt = now; s.st = Math.max(0, s.st - runCost * dt);
      if (s.st <= 0) s.runSpent = true;
    } else if (!wet && now - (s.stAt || 0) >= (Number(sc.regenDelaySec) || 0) * 1000) s.st = Math.min(SMAX, s.st + (Number(sc.regenPerSec) || 0) * dt);
    // 한 번 물에 들어갈 때 한 번만 얼고, 풀리면 기력이 없어도 물 밖으로 걸어 나갈 수 있다.
    if (g.phase === 'gather' && wet && p.connected && !s.dead && !s.st && !s.waterFreezeUntil) {
      s.waterFreezeUntil = now + WATER_FREEZE_MS;
      if (s.dig) cancelDig(room, uid, '꽁꽁 얼어서 파기를 멈췄어요');
      mv = false;
    }
    s.moving = !!mv;
    s.running = !!(wantRun && mv);
    s.mul = bagMul * Combat.speedMult(s, now) * (wantRun ? Number(sc.runMult) || 1.5 : 1) * (1 + Eco.bonus(room.cfg, inv, 'move') / 100) * (wet ? .7 : 1) * (s.cargo ? 1 - (room.cfg.growth?.carrySlow || 0) / 100 : 1);
    if (s.ornaments?.length) s.mul *= Capture.speed(s);
    if (!mv) continue;
    const sp = speed * s.mul;
    const vx = s.ix * sp * dt, vy = s.iy * sp * dt;
    if (Math.abs(s.ix) > Math.abs(s.iy)) s.dir = s.ix < 0 ? 2 : 3; else s.dir = s.iy < 0 ? 1 : 0;
    // 축별로 따로 움직여서 벽을 따라 미끄러지게
    if (!blockedFor(room, uid, s, s.x + vx, s.y)) s.x += vx;
    else { // 모서리 살짝 비껴가기
      for (const nud of [3, -3]) if (!blockedFor(room, uid, s, s.x + vx, s.y + nud) && Math.abs(s.iy) < 0.3) { s.y += Math.sign(nud) * speed * dt * 0.6; break; }
    }
    if (!blockedFor(room, uid, s, s.x, s.y + vy)) s.y += vy;
    else {
      for (const nud of [3, -3]) if (!blockedFor(room, uid, s, s.x + nud, s.y + vy) && Math.abs(s.ix) < 0.3) { s.x += Math.sign(nud) * speed * dt * 0.6; break; }
    }
    s.vx = (s.x - startX) / dt; s.vy = (s.y - startY) / dt;
  }
  if (g.phase === 'gather' || g.phase === 'battle') trapTick(room, now);
  // 파낸 눈더미 다시 쌓이기
  if (g.phase === 'gather' && g.tickN % 10 === 0) {
    let changed = false;
    for (const p of g.piles) if (!p.full && now >= p.respawnAt) { p.full = true; changed = true; }
    if (changed) broadcastPiles(room);
  }
  // 전투: 눈덩이, 피해, 부활, 눈사람 녹기 (combat.js)
  if (g.phase === 'battle') { Combat.tick(room, dt); if (Capture.enabled(room)) Capture.tick(room, now); }
  if (room.tutorial && g.tickN % 5 === 0) room.tutorialTick?.();
  g.tickN++;
  sendSnapshots(room);
}

/** 벽 + 준비 단계에는 본부 밖으로 못 나감 (정문이 막힘) */
function blockedFor(room, uid, s, x, y) {
  const w = room.game.world;
  if (blocked(w, x, y)) return true;
  return room.game.phase === 'prepare' && WorldGen.feetAtGate(w, x, y, s.y);
}

function sameSide(room, a, b) {
  if (a === b) return true;
  if (room.settings.mode !== 'team') return false;
  const pa = room.players.get(a), pb = room.players.get(b);
  return pa && pb && pa.team === pb.team;
}

const GFLAG = { down: 64, stuck: 128, run: 256, slide: 512, waterIce: 1024 };
const CHAR_GROWTH = ['move', 'hp', 'carry', 'throw', 'bag'];
/** 위치 한 줄: [id, x, y, 방향, 걷는중, 풀숲, 파는중, 캐릭터강화단계, 삽(단계*4), 상태플래그, 체력%] */
function snapshotFor(room, viewerId, spectator) {
  const g = room.game, w = g.world, list = [], t = Date.now();
  const mySide = room.players.has(viewerId) ? baseIdOf(room, room.players.get(viewerId)) : null;
  const canWatchOpponents = spectator || g.phase === 'battle' && g.pos.get(viewerId)?.dead && !!g.elim?.[mySide];
  for (const [uid, s] of g.pos) {
    const bush = inBush(w, s.x, s.y);
    if (s.dead && g.phase === 'battle' && !sameSide(room, viewerId, uid) && !spectator) continue;   // 쓰러진 적은 안 보임
    if (bush && !s.cargo && !s.ornaments?.length && !canWatchOpponents && !sameSide(room, viewerId, uid)) continue;
    const inv = g.inv.get(uid);
    const sh = Math.max(...['luck', 'speed', 'drop'].map(id => Eco.level(inv, id))) * 4;
    const character = CHAR_GROWTH.map(id => Eco.level(inv, id));
    const max = Combat.maxHp(room, uid), hp = Math.max(0, s.hp ?? max);
    let f = g.balls ? Combat.flagsOf(s, t) : 0;
    if (t < (s.downUntil || 0)) f |= GFLAG.down;
    if (t < (s.stuckUntil || 0)) f |= GFLAG.stuck;
    if (s.running) f |= GFLAG.run;
    if (s.slide) f |= GFLAG.slide;
    if (t < (s.waterFreezeUntil || 0)) f |= GFLAG.waterIce;
    list.push([uid, Math.round(s.x * 10) / 10, Math.round(s.y * 10) / 10, s.dir, s.moving ? 1 : 0, bush ? 1 : 0, s.dig ? 1 : 0, Math.max(...character), sh,
      f, Math.round(hp / max * 100), Math.round(s.vx || 0), Math.round(s.vy || 0), Math.round(hp), g.phase === 'gather' && mySide && mySide === baseIdOf(room, room.players.get(uid)) ? s.bagValue || 0 : 0, Math.round(max), s.cargo ? (spectator || mySide !== baseIdOf(room, room.players.get(uid)) ? -1 : s.cargo.amount) : 0,
      character.filter(level => level >= 10).length]);
  }
  const snap = { t, p: list, sm: g.snowmen };
  if (g.capture) {
    snap.capture = Capture.view(room, viewerId);
    snap.scores = Capture.rows(room).map(r => [r.id, r.points, null, g.points[r.id] || 0]);
  } else if (!g.scoreFrame || t - g.scoreFrame.at >= 350 || g.scoreFrame.phase !== g.phase) {
    const frozen = ['result', 'final'].includes(g.phase) && g.results?.at(-1)?.ranking;
    g.scoreFrame = { at: t, phase: g.phase, rows: (frozen || Scoring.sides(room)).map(r => [r.id, r.score, room.cfg.vault.showBalance ? r.balance : null, g.points?.[r.id] ?? 0, Math.max(0, Scoring.totalOf({ ...r.breakdown, vault: 0 }))]) };
  }
  if (!g.capture) snap.scores = g.scoreFrame.rows.map(([id, score, balance, points, visibleScore]) => [id, id === mySide ? score : visibleScore, id === mySide ? balance : null, points]);
  const me = g.pos.get(viewerId);
  if (g.drops?.length) snap.dr = g.drops.filter(d => spectator || !me || Math.hypot(d.x - me.x, d.y - me.y) < 420).map(d => [d.id, d.x, d.y, d.items.length, !!d.gold,
    d.icons ||= [...new Map(d.items.map(e => [`${e.id}:${e.grade || ''}`, [e.id, e.grade]])).values()].slice(0, 4), d.recovery?.side || null]);
  snap.keepers = (g.keepers || []).map(({ x, y, dir, side, tier, hp, throwUntil }) => ({ x, y, dir, side, tier, hp, throwing: t < throwUntil, max: 45 + 30 * tier }));
  const ownVault = g.vaults[mySide];
  snap.vaultLooks = ownVault ? { [mySide]: [Eco.level(ownVault, 'interest'), Eco.level(ownVault, 'security')] } : {};
  if (me) { const max = Combat.maxHp(room, viewerId); snap.my = { st: Math.round(me.st), stMax: staMax(room, g.inv.get(viewerId)), hp: Math.round(me.hp ?? max), max, mul: +(me.mul || 1).toFixed(3), cd: Math.max(0, (me.tackleCd || 0) - t), run: !!me.running, wet: WorldGen.inWater(w, me.x, me.y), waterIceMs: Math.max(0, (me.waterFreezeUntil || 0) - t) }; }
  // 덫: 우리 팀 것은 또렷하게, 상대 팀 것은 아주 희미하게 보이도록 표시만 다르게 보냄
  if ((g.phase === 'gather' || g.phase === 'battle') && g.traps.length && (mySide != null || spectator)) snap.tr = g.traps.map(x => [x.id, x.x, x.y, x.type, (x.side === mySide || spectator) ? 1 : 0]);
  if (g.phase === 'battle' && g.balls) Object.assign(snap, Combat.snapExtra(room, viewerId));
  else if (g.fxOut && g.fxOut.length) snap.fx = g.fxOut;
  return snap;
}

function sendSnapshots(room) {
  const io = room.game.io; if (!io) return;
  const sockets = io.sockets.adapter.rooms.get('room:' + room.id);
  if (!sockets) return;
  if (room.game.balls || (room.game.fx && room.game.fx.length) || (room.game.fxOut && room.game.fxOut.length)) Combat.flushFx(room);
  for (const sid of sockets) {
    const sk = io.sockets.sockets.get(sid);
    if (!sk || !sk.data.user) continue;
    const uid = sk.data.user.id;
    const snap = snapshotFor(room, uid, !room.players.has(uid));
    // Do not let stale positions queue up behind a slow connection; keep action effects reliable.
    const target = snap.fx?.length ? sk : sk.volatile;
    target.emit('game:snap', snap);
  }
}

function stop(room) { clearInterval(room.timers && room.timers.tick); }

function battleResult(room) { return Combat.result(room); }
function finalStandings(room) { return Combat.finalStandings(room); }

function hudPreview(cfg, phase, teams) {
  const teamsUsed = teams.slice(0, 2), players = [
    { userId: 1, username: '연습대장', team: teamsUsed[0].id, connected: true },
    { userId: 2, username: '눈꽃대원', team: teamsUsed[0].id, connected: true },
    { userId: 3, username: '솔방울대원', team: teamsUsed[1].id, connected: true }
  ];
  const t = Date.now(), g = { phase, round: 1, phaseEndsAt: t + 138000 }, settings = { mode: 'team', battleSec: 150 };
  const room = { cfg, settings, players: new Map(players.map(p => [p.userId, p])), game: g, timers: {} };
  create(room, null, teamsUsed, [], 20251225);
  onPhase(room, phase);
  const inv = Eco.invOf(room, 1), home = g.world.bases[0];
  inv.gold = 340; inv.ammo.basic = 30; inv.ammo.ice = 6; inv.traps.trap_ice = 2;
  if (phase === 'battle') {
    const bossHp = Number(cfg.boss?.santaHp) || 200;
    const rival = g.world.bases[1];
    g.boss = { type: 'santa', x: rival.x * 16, y: rival.y * 16, dir: 0, hp: bossHp * .65, max: bossHp, phase: 1 };
    g.snowmen[home.id] = Math.round(g.snowmen[home.id] * .8);
    g.fxOut = [{ k: 'kill', by: 1, v: 3, b: 'basic', side: home.id, melt: 10 }];
  }
  Eco.vaultOf(room, home.id).gold = 530;
  const state = { id: 'hud-preview', status: 'playing', mode: 'team', hostId: 1, players, teams: teamsUsed, serverNow: t, game: { phase, round: 1, totalRounds: 3, results: [], prepareReady: [], nextReady: [], phaseEndsAt: g.phaseEndsAt } };
  return { world: worldPayload(room), snapshot: snapshotFor(room, 1, false), me: Eco.meView(room, 1), state };
}

module.exports = { battleDeadline: Combat.battleDeadline, prepareCaptureRound, finalStandings, battleResult, create, worldPayload, onPhase, input, stop, tick, blocked, snapshotFor, action, adminAction, sendMe, cancelDig, hudPreview };
