/**
 * game.js — 2단계: 탑다운 맵 + 이동 (서버가 위치를 판정)
 * ---------------------------------------------------------------
 * - 게임이 시작되면 맵을 한 번 만들고, 모든 라운드에서 같은 맵을 씁니다.
 * - 팀전: 팀마다 기지 1개 / 개인전: 사람마다 기지 1개. 기지 앞에는 팀 눈사람.
 * - 클라이언트는 "어느 방향으로 가고 싶은지"만 보내고, 실제 위치는 서버가 계산합니다.
 * - 나무·바위·건물·울타리는 벽. 풀숲에 들어가면 다른 팀에게 위치가 전송되지 않습니다.
 * - 눈사람은 전투 시간 동안 설정값(기본 50%)만큼 서서히 녹습니다. (사망 시 추가로 녹는 것은 4단계 전투에서)
 */
const WorldGen = require('../public/js/worldgen');

const TICK_MS = 50;        // 20Hz 이동 계산
const SNAP_EVERY = 3;      // 3틱마다(≈ 6.7Hz) 위치 전송 → 클라이언트가 부드럽게 보간
const FOOT_W = 5, FOOT_H = 3;

function colorOf(room, p, TEAMS, SOLO_HATS) {
  if (room.settings.mode === 'team') return (TEAMS.find(t => t.id === p.team) || {}).color || '#ccc';
  return (SOLO_HATS.find(h => h.id === p.hat) || {}).color || '#ccc';
}
function baseIdOf(room, p) { return room.settings.mode === 'team' ? p.team : 'p' + p.userId; }

function create(room, io, TEAMS, SOLO_HATS) {
  const players = [...room.players.values()];
  let bases;
  if (room.settings.mode === 'team') {
    const used = TEAMS.filter(t => players.some(p => p.team === t.id));
    bases = used.map(t => ({ id: t.id, color: t.color, name: t.name }));
  } else {
    bases = players.map(p => ({ id: 'p' + p.userId, color: colorOf(room, p, TEAMS, SOLO_HATS), name: p.username }));
  }
  // 인원이 많을수록 맵을 키움
  const n = bases.length;
  const size = n <= 2 ? { w: 112, h: 84 } : n <= 4 ? { w: 128, h: 96 } : { w: 144, h: 108 };
  const seed = (Math.random() * 2 ** 31) | 0;
  const world = WorldGen.generate(seed, bases, size);
  bases.forEach((b, i) => { world.bases[i].name = b.name; });
  const g = room.game;
  g.world = world;
  g.pos = new Map();
  g.snowmen = {};
  world.bases.forEach(b => { g.snowmen[b.id] = 100; });
  g.tickN = 0;
  g.io = io;
  g.colors = {};
  players.forEach(p => { g.colors[p.userId] = colorOf(room, p, TEAMS, SOLO_HATS); });
  spawnAll(room);
  clearInterval(room.timers.tick);
  room.timers.tick = setInterval(() => tick(room), TICK_MS);
  if (io) io.to('room:' + room.id).emit('game:world', worldPayload(room));
}

function worldPayload(room) {
  const g = room.game, w = g.world;
  return { seed: w.seed, w: w.w, h: w.h, ground: w.ground, solid: w.solid, bush: w.bush, objects: w.objects, bases: w.bases, colors: g.colors, mode: room.settings.mode, speed: (room.cfg.player && room.cfg.player.moveSpeed) || 80 };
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

/** 기지 앞 빈 칸 중에서 겹치지 않게 출발 위치를 고릅니다 */
function spawnPoint(room, p, k) {
  const g = room.game, w = g.world;
  const base = w.bases.find(b => b.id === baseIdOf(room, p)) || w.bases[0];
  const offs = [[0, 3], [-2, 3], [2, 3], [-1, 4], [1, 4], [-3, 4], [3, 4], [0, 5]];
  for (let r = 0; r < offs.length + 30; r++) {
    const [ox, oy] = r < offs.length ? offs[(r + k) % offs.length] : [Math.round(Math.random() * 10 - 5), Math.round(Math.random() * 6 + 2)];
    const x = (base.x + ox) * 16 + 8, y = (base.y + oy) * 16 + 12;
    if (!blocked(w, x, y)) return { x, y };
  }
  return { x: base.x * 16 + 8, y: (base.y + 3) * 16 + 12 };
}

function spawnAll(room) {
  const g = room.game; const counts = {};
  for (const p of room.players.values()) {
    const bid = baseIdOf(room, p); counts[bid] = (counts[bid] || 0) + 1;
    const s = spawnPoint(room, p, counts[bid] - 1);
    const old = g.pos.get(p.userId);
    g.pos.set(p.userId, { x: s.x, y: s.y, dir: 0, moving: false, ix: 0, iy: 0, run: false, ...(old ? { ix: 0, iy: 0 } : {}) });
  }
}

function onPhase(room, phase) {
  const g = room.game; if (!g || !g.world) return;
  if (phase === 'gather') {
    spawnAll(room);
    if (room.cfg.snowman.resetEachRound || g.round === 1) Object.keys(g.snowmen).forEach(k => { g.snowmen[k] = 100; });
  }
  if (phase === 'battle') g.battleStartHp = { ...g.snowmen };
  for (const s of g.pos.values()) { s.ix = 0; s.iy = 0; s.moving = false; }
}

function input(room, userId, payload) {
  const g = room.game; if (!g || !g.pos) return { ok: false };
  const s = g.pos.get(userId); if (!s) return { ok: false };
  let x = Number(payload.x) || 0, y = Number(payload.y) || 0;
  const len = Math.hypot(x, y);
  if (len > 1) { x /= len; y /= len; }
  s.ix = x; s.iy = y;
  return { ok: true };
}

function canMove(room) { const ph = room.game && room.game.phase; return ph === 'gather' || ph === 'prepare' || ph === 'battle'; }

function tick(room) {
  const g = room.game;
  if (!g || !g.world) { clearInterval(room.timers.tick); return; }
  const w = g.world, dt = TICK_MS / 1000;
  const speed = (room.cfg.player && room.cfg.player.moveSpeed) || 80;
  const move = canMove(room);
  for (const [uid, s] of g.pos) {
    const p = room.players.get(uid);
    if (!p) { g.pos.delete(uid); continue; }
    const mv = move && p.connected && (s.ix || s.iy);
    s.moving = !!mv;
    if (!mv) continue;
    const vx = s.ix * speed * dt, vy = s.iy * speed * dt;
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
  // 눈사람: 전투 중 서서히 녹음
  if (g.phase === 'battle' && g.phaseEndsAt && g.battleStartHp) {
    const total = room.settings.battleSec * 1000;
    const elapsed = Math.min(total, total - (g.phaseEndsAt - Date.now()));
    const melt = (room.cfg.snowman.meltTotalPct || 0) * (elapsed / total);
    for (const k of Object.keys(g.snowmen)) g.snowmen[k] = Math.max(0, +(g.battleStartHp[k] - melt).toFixed(2));
  }
  g.tickN++;
  if (g.tickN % SNAP_EVERY === 0) sendSnapshots(room);
}

function sameSide(room, a, b) {
  if (a === b) return true;
  if (room.settings.mode !== 'team') return false;
  const pa = room.players.get(a), pb = room.players.get(b);
  return pa && pb && pa.team === pb.team;
}

function snapshotFor(room, viewerId, spectator) {
  const g = room.game, w = g.world, list = [];
  for (const [uid, s] of g.pos) {
    const bush = inBush(w, s.x, s.y);
    if (bush && !spectator && !sameSide(room, viewerId, uid)) continue;   // 풀숲: 다른 팀에게는 안 보임
    list.push([uid, Math.round(s.x * 10) / 10, Math.round(s.y * 10) / 10, s.dir, s.moving ? 1 : 0, bush ? 1 : 0]);
  }
  return { t: Date.now(), p: list, sm: g.snowmen };
}

function sendSnapshots(room) {
  const io = room.game.io; if (!io) return;
  const sockets = io.sockets.adapter.rooms.get('room:' + room.id);
  if (!sockets) return;
  for (const sid of sockets) {
    const sk = io.sockets.sockets.get(sid);
    if (!sk || !sk.data.user) continue;
    const uid = sk.data.user.id;
    sk.emit('game:snap', snapshotFor(room, uid, !room.players.has(uid)));
  }
}

function stop(room) { clearInterval(room.timers && room.timers.tick); }

module.exports = { create, worldPayload, onPhase, input, stop, tick, blocked, snapshotFor };
