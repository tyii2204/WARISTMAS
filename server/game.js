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

const TICK_MS = 50;        // 20Hz 이동 계산
const SNAP_EVERY = 3;      // 3틱마다(≈ 6.7Hz) 위치 전송 → 클라이언트가 부드럽게 보간
const FOOT_W = 5, FOOT_H = 3;

function colorOf(room, p, TEAMS, SOLO_HATS) {
  if (room.settings.mode === 'team') return (TEAMS.find(t => t.id === p.team) || {}).color || '#ccc';
  return (SOLO_HATS.find(h => h.id === p.hat) || {}).color || '#ccc';
}
function baseIdOf(room, p) { return room.settings.mode === 'team' ? p.team : 'p' + p.userId; }
function baseOf(room, uid) { const p = room.players.get(uid); const w = room.game.world; return p && w.bases.find(b => b.id === baseIdOf(room, p)); }

/** 인원이 많을수록 맵을 키움 (2단계보다 넓이 약 절반) */
function mapSize(n) { return n <= 2 ? { w: 84, h: 60 } : n <= 4 ? { w: 96, h: 70 } : n <= 6 ? { w: 104, h: 78 } : { w: 112, h: 84 }; }

function create(room, io, TEAMS, SOLO_HATS) {
  const players = [...room.players.values()];
  let bases;
  if (room.settings.mode === 'team') {
    const used = TEAMS.filter(t => players.some(p => p.team === t.id));
    bases = used.map(t => ({ id: t.id, color: t.color, name: t.name }));
  } else {
    bases = players.map(p => ({ id: 'p' + p.userId, color: colorOf(room, p, TEAMS, SOLO_HATS), name: p.username }));
  }
  const size = mapSize(bases.length);
  const seed = (Math.random() * 2 ** 31) | 0;
  const world = WorldGen.generate(seed, bases, { ...size, piles: room.cfg.gather.snowpileCount });
  bases.forEach((b, i) => { world.bases[i].name = b.name; });
  const g = room.game;
  g.world = world;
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
  g.piles = world.piles.map((p, id) => ({ id, x: p.x, y: p.y, v: p.v, full: true, marked: false, digBy: null, respawnAt: 0 }));
  resetPiles(room);
  spawnAll(room);
  clearInterval(room.timers.tick);
  room.timers.tick = setInterval(() => tick(room), TICK_MS);
  if (io) io.to('room:' + room.id).emit('game:world', worldPayload(room));
}

function rollMarked(room) { return Math.random() * 100 < room.cfg.gather.markedRatio; }
function resetPiles(room) { for (const p of room.game.piles) { p.full = true; p.digBy = null; p.marked = rollMarked(room); } }
function pilesPayload(room) { return room.game.piles.map(p => [p.id, p.full ? 1 : 0, p.marked ? 1 : 0]); }
function broadcastPiles(room) { const io = room.game.io; if (io) io.to('room:' + room.id).emit('game:piles', pilesPayload(room)); }

function worldPayload(room) {
  const g = room.game, w = g.world;
  return {
    seed: w.seed, w: w.w, h: w.h, ground: w.ground, solid: w.solid, bush: w.bush, objects: w.objects, bases: w.bases,
    piles: g.piles.map(p => [p.id, p.x, p.y, p.v]), pileState: pilesPayload(room),
    colors: g.colors, mode: room.settings.mode, speed: (room.cfg.player && room.cfg.player.moveSpeed) || 80,
    digRange: room.cfg.gather.digRangePx, shopRange: room.cfg.shop.doorRangeTiles, lootRange: room.cfg.vault.lootRangePx,
    audio: { sfx: Number(room.cfg.audio && room.cfg.audio.sfxEnabled) !== 0, bgm: Number(room.cfg.audio && room.cfg.audio.bgmEnabled) !== 0, volume: Number(room.cfg.audio && room.cfg.audio.defaultVolume) || 60 },
    // 이 방에서 쓰는 아이템 표 (상점·가방 화면용, 방이 만들어질 때의 어드민 수치)
    tables: { grades: room.cfg.tables.grades, items: room.cfg.tables.items, junk: room.cfg.tables.junk, shovels: room.cfg.tables.shovels, upgrades: room.cfg.tables.upgrades },
    snowballs: room.cfg.tables.snowballs, snowmanMax: Math.max(1, Number(room.cfg.snowman.hp) || 100),
    combat: { range: room.cfg.combat.throwRangePx, ultRange: room.cfg.combat.ultRangePx, ultHit: room.cfg.combat.ultHitRadiusPx, hp: Math.max(1, Number(room.cfg.player.hp) || 100) },
    coinflip: room.cfg.coinflip, upgradeMultiplier: room.cfg.combat.upgradeMultiplier, openInGather: room.cfg.shop.openInGather
  };
}

function isSolidPx(w, x, y) {
  const tx = Math.floor(x / 16), ty = Math.floor(y / 16);
  if (tx < 0 || ty < 0 || tx >= w.w || ty >= w.h) return true;
  return w.solid.charCodeAt(ty * w.w + tx) === 49;
}
function blocked(w, x, y) {
  return isSolidPx(w, x - FOOT_W, y - FOOT_H) || isSolidPx(w, x + FOOT_W, y - FOOT_H) || isSolidPx(w, x - FOOT_W, y) || isSolidPx(w, x + FOOT_W, y);
}
function inBush(w, x, y) {
  const tx = Math.floor(x / 16), ty = Math.floor((y - 2) / 16);
  return tx >= 0 && ty >= 0 && tx < w.w && ty < w.h && w.bush.charCodeAt(ty * w.w + tx) === 49;
}

/** 본부 정문 앞 빈 칸 중에서 겹치지 않게 출발 위치를 고릅니다 (inside=true 면 본부 안) */
function spawnPoint(room, p, k, inside) {
  const g = room.game, w = g.world;
  const base = w.bases.find(b => b.id === baseIdOf(room, p)) || w.bases[0];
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
    g.pos.set(p.userId, { x: s.x, y: s.y, dir: inside ? 0 : 0, moving: false, ix: 0, iy: 0, dig: null });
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
    spawnFor: (p) => spawnPoint(room, p, Math.floor(Math.random() * 8), false) };
}

function onPhase(room, phase) {
  const g = room.game; if (!g || !g.world) return;
  if (phase !== 'battle' && g.balls) Combat.stop(room);
  for (const s of g.pos.values()) { s.ix = 0; s.iy = 0; s.moving = false; s.dig = null; }
  if (phase === 'gather') {
    if (g.round > 1) Eco.carryOver(room);
    g.rstats = new Map();
    spawnAll(room, false);
    resetPiles(room); broadcastPiles(room);
    if (room.cfg.snowman.resetEachRound || g.round === 1) Object.keys(g.snowmen).forEach(k => { g.snowmen[k] = Math.max(1, Number(room.cfg.snowman.hp) || 100); });
  }
  if (phase === 'prepare') {
    for (const p of g.piles) p.digBy = null;
    if (room.cfg.shop.prepareInHQ) spawnAll(room, true);
  }
  if (phase === 'battle') { Eco.settleFlips(room); g.battleStartHp = { ...g.snowmen }; Combat.start(room, combatHelpers(room)); }
  sendMeAll(room);
}

function input(room, userId, payload) {
  const g = room.game; if (!g || !g.pos) return { ok: false };
  const s = g.pos.get(userId); if (!s) return { ok: false };
  let x = Number(payload.x) || 0, y = Number(payload.y) || 0;
  const len = Math.hypot(x, y);
  if (len > 1) { x /= len; y /= len; }
  s.ix = x; s.iy = y;
  if (x || y) s.aim = null;
  if ((x || y) && s.dig) cancelDig(room, userId, '움직여서 파기를 멈췄어요');
  if ((x || y) && s.loot) Combat.lootCancel(room, userId, '움직여서 금고 털기를 멈췄어요');
  return { ok: true };
}

function canMove(room) { const ph = room.game && room.game.phase; return ph === 'gather' || ph === 'prepare' || ph === 'battle'; }

// ---------------------------------------------------------- 채집 (눈더미 파기)
function pilePx(p) { return { x: p.x * 16 + 8, y: p.y * 16 + 10 }; }

function startDig(room, uid, payload) {
  const g = room.game;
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
  const inv = Eco.invOf(room, uid);
  if (Eco.bagCount(inv) >= Eco.bagCap(room.cfg)) return { ok: false, error: '가방이 가득 찼어요. 본부 상점에서 팔고 오세요' };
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
  s.dig = null;
  if (!pile || !pile.full) return;
  pile.full = false; pile.digBy = null;
  pile.respawnAt = Date.now() + room.cfg.gather.snowpileRespawnSec * 1000;
  const drop = Eco.rollDrop(room.cfg, pile.marked);
  const inv = Eco.invOf(room, uid);
  Eco.addToBag(inv, drop);
  if (drop.kind !== 'empty') Eco.addStat(room, uid, 'dug');
  broadcastPiles(room);
  const sk = socketOf(room, uid);
  if (sk) sk.emit('game:dug', { pileId: pile.id, drop });
  sendMe(room, uid);
}

// ---------------------------------------------------------- 상점 위치 판정
function shopZone(room, uid) {
  const g = room.game, s = g.pos.get(uid), base = baseOf(room, uid);
  if (!s || !base) return false;
  const tx = Math.floor(s.x / 16), ty = Math.floor((s.y - 2) / 16), r = room.cfg.shop.doorRangeTiles;
  if (WorldGen.inHQ(base, tx, ty)) return true;
  return Math.abs(tx - base.door.x) <= r && ty >= base.door.y && ty <= base.door.y + r;
}
function shopOpen(room, uid) {
  const ph = room.game.phase;
  if (ph !== 'prepare' && !(ph === 'gather' && room.cfg.shop.openInGather)) return '지금은 상점이 닫혀 있어요';
  if (!shopZone(room, uid)) return '상점은 우리 본부 안이나 정문 앞에서만 열 수 있어요';
  return null;
}

const ACTIONS = {
  throw: (room, uid, p) => Combat.throwBall(room, uid, p),
  ult: (room, uid, p) => Combat.ultimate(room, uid, p),
  loot: (room, uid) => Combat.lootStart(room, uid),
  lootCancel: (room, uid) => Combat.lootCancel(room, uid, ''),
  dig: (room, uid, p) => startDig(room, uid, p),
  digCancel: (room, uid) => cancelDig(room, uid),
  shopCheck: (room, uid) => { const e = shopOpen(room, uid); return e ? { ok: false, error: e } : { ok: true }; },
  ammo: Eco.buyAmmo, sell: Eco.sell, upgrade: Eco.buyUpgrade, shovel: Eco.buyShovel,
  flipStart: Eco.flipStart, flipGuess: Eco.flipGuess, flipCash: Eco.flipCash,
  deposit: Eco.deposit, withdraw: (room, uid, p) => Eco.withdraw(room, uid, p, () => sendMeTeam(room, uid))
};
const SHOP_ACTIONS = new Set(['sell', 'upgrade', 'shovel', 'ammo', 'flipStart', 'flipGuess', 'deposit', 'withdraw']);

const NO_ME = new Set(['dig', 'digCancel', 'shopCheck', 'throw', 'ult', 'loot', 'lootCancel']);
function action(room, uid, name, payload) {
  const g = room.game; if (!g || !g.world) return { ok: false, error: '게임 중이 아니에요' };
  const fn = ACTIONS[name]; if (!fn) return { ok: false, error: '알 수 없는 동작' };
  if (SHOP_ACTIONS.has(name)) { const e = shopOpen(room, uid); if (e) return { ok: false, error: e }; }
  const r = fn(room, uid, payload || {});
  if (r && r.ok && !NO_ME.has(name)) {
    if (name === 'deposit' || name === 'withdraw') sendMeTeam(room, uid); else sendMe(room, uid);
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
  const sk = socketOf(room, uid); if (sk) sk.emit('game:me', Eco.meView(room, uid));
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
  const move = canMove(room);
  for (const [uid, s] of g.pos) {
    const p = room.players.get(uid);
    if (!p) { g.pos.delete(uid); continue; }
    if (s.dig) {
      if (!p.connected || g.phase !== 'gather') cancelDig(room, uid);
      else if (now >= s.dig.endsAt) finishDig(room, uid);
    }
    const mv = move && p.connected && (s.ix || s.iy) && !Combat.frozen(s, now);
    s.moving = !!mv;
    if (!mv) continue;
    const sp = speed * Combat.speedMult(s, now);
    const vx = s.ix * sp * dt, vy = s.iy * sp * dt;
    if (Math.abs(s.ix) > Math.abs(s.iy)) s.dir = s.ix < 0 ? 2 : 3; else s.dir = s.iy < 0 ? 1 : 0;
    // 축별로 따로 움직여서 벽을 따라 미끄러지게
    if (!blocked(w, s.x + vx, s.y)) s.x += vx;
    else { // 모서리 살짝 비껴가기
      for (const nud of [3, -3]) if (!blocked(w, s.x + vx, s.y + nud) && Math.abs(s.iy) < 0.3) { s.y += Math.sign(nud) * speed * dt * 0.6; break; }
    }
    if (!blocked(w, s.x, s.y + vy)) s.y += vy;
    else {
      for (const nud of [3, -3]) if (!blocked(w, s.x + nud, s.y + vy) && Math.abs(s.ix) < 0.3) { s.x += Math.sign(nud) * speed * dt * 0.6; break; }
    }
  }
  // 파낸 눈더미 다시 쌓이기
  if (g.phase === 'gather' && g.tickN % 10 === 0) {
    let changed = false;
    for (const p of g.piles) if (!p.full && now >= p.respawnAt) { p.full = true; p.marked = rollMarked(room); changed = true; }
    if (changed) broadcastPiles(room);
  }
  // 전투: 눈덩이, 피해, 부활, 눈사람 녹기 (combat.js)
  if (g.phase === 'battle') Combat.tick(room, dt);
  g.tickN++;
  if (g.tickN % SNAP_EVERY === 0) sendSnapshots(room);
}

function sameSide(room, a, b) {
  if (a === b) return true;
  if (room.settings.mode !== 'team') return false;
  const pa = room.players.get(a), pb = room.players.get(b);
  return pa && pb && pa.team === pb.team;
}

const GRADE_IDX = { common: 0, rare: 1, epic: 2, legend: 3, angel: 4 };
/** 위치 한 줄: [id, x, y, 방향, 걷는중, 풀숲, 파는중, 강화단계, 삽등급, 상태플래그, 체력%] */
function snapshotFor(room, viewerId, spectator) {
  const g = room.game, w = g.world, list = [];
  for (const [uid, s] of g.pos) {
    const bush = inBush(w, s.x, s.y);
    if (s.dead && g.phase === 'battle' && !sameSide(room, viewerId, uid) && !spectator) continue;   // 쓰러진 적은 안 보임
    if (bush && !spectator && !sameSide(room, viewerId, uid)) continue;   // 풀숲: 다른 팀에게는 안 보임
    const inv = g.inv.get(uid);
    const sh = inv ? Eco.shovelOf(room.cfg, inv) : null;
    list.push([uid, Math.round(s.x * 10) / 10, Math.round(s.y * 10) / 10, s.dir, s.moving ? 1 : 0, bush ? 1 : 0, s.dig ? 1 : 0, inv ? inv.level : 1, sh ? (GRADE_IDX[sh.grade] ?? 0) : 0,
      g.balls ? Combat.flagsOf(s, Date.now()) : 0, s.hp != null && g.balls ? Math.round(s.hp / Combat.maxHp(room) * 100) : 100]);
  }
  const snap = { t: Date.now(), p: list, sm: g.snowmen };
  if (g.phase === 'battle' && g.balls) Object.assign(snap, Combat.snapExtra(room, viewerId));
  else if (g.fxOut && g.fxOut.length) snap.fx = g.fxOut;
  return snap;
}

function sendSnapshots(room) {
  const io = room.game.io; if (!io) return;
  const sockets = io.sockets.adapter.rooms.get('room:' + room.id);
  if (!sockets) return;
  if (room.game.balls || (room.game.fx && room.game.fx.length)) Combat.flushFx(room);
  for (const sid of sockets) {
    const sk = io.sockets.sockets.get(sid);
    if (!sk || !sk.data.user) continue;
    const uid = sk.data.user.id;
    sk.emit('game:snap', snapshotFor(room, uid, !room.players.has(uid)));
  }
}

function stop(room) { clearInterval(room.timers && room.timers.tick); }

function battleResult(room) { return Combat.result(room); }
function finalStandings(room) { return Combat.finalStandings(room); }
function tiedTop(room) { return Combat.tiedTop(room); }

module.exports = { tiedTop, finalStandings, battleResult, create, worldPayload, onPhase, input, stop, tick, blocked, snapshotFor, action, sendMe, cancelDig };
