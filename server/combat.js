/**
 * combat.js — 4단계 전투: 눈덩이 던지기, 피해·효과, 사망·부활, 눈사람 HP, 팀 탈락, 시간 종료 판정
 * ---------------------------------------------------------------
 * - 모든 판정은 서버가 합니다. 클라이언트는 "이 방향으로 던질게요"만 보냅니다.
 * - 눈덩이는 막힌 칸(나무·바위·건물·눈사람)에 부딪히면 멈춥니다. 풀숲은 막지 않아서 숨어 있어도 맞습니다.
 * - 수치는 전부 room.cfg (어드민 표)에서 읽습니다.
 *     combat.*  : 사거리, 판정 크기, 궁극기
 *     player.*  : 체력, 부활 시간, 부활 무적
 *     snowman.* : 눈사람 HP, 전투 중 녹는 양, 팀원 사망 시 녹는 양
 *     tables.snowballs : 눈덩이 6종 (피해, 속도, 연사 간격, 효과량, 효과 시간)
 * - 효과: stone 없음 / ice 감속 / firework 폭발 / magma 지속 피해 / frost 연속 피격 동결
 * - 궁극기(큰 눈덩이): 게이지가 차면 조준해서 던짐. 팀원은 통과, 처음 맞은 적 플레이어는 피해 + 동결,
 *   우리 팀 눈사람에 맞으면 눈사람 회복, 상대 눈사람에 맞으면 눈사람 피해(어드민 0이면 없음).
 * - 금고 털기: 전투 중 적 본부에서 열고 골드를 골라 가져감. 자기 본부에 배달하면 팀 금고로 입금.
 *   열거나 고르는 중 움직이거나 쓰러지면 취소. 운반 중 쓰러지면 떨어진 돈은 원래 팀이 회수 가능.
 * - 한 팀만 남으면 lootWindowSec 동안 최종 약탈만 진행함.
 * - 시간 종료 때 두 팀 이상이 남으면 부활 없는 팀 전멸 승부.
 */
const Eco = require('./economy');
const Capture = require('./capture');
const survivalOn = room => !!room.settings.survival && room.settings.mode === 'team' && !room.tutorial && !Capture.enabled(room);
const Scoring = require('./scoring');
const WorldGen = require('../public/js/worldgen');

const now = () => Date.now();

function cfgOf(room) { return room.cfg; }
function balls(room) { return room.cfg.tables.snowballs || []; }
function ballRow(room, id) { return balls(room).find(b => b.id === id) || null; }
function maxHp(room, uid) { return Math.max(1, Number(room.cfg.player.hp) || 100) + Eco.bonus(room.cfg, room.game?.inv?.get(uid), 'hp'); }
function snowMax(room) { return Math.max(1, Number(room.cfg.snowman.hp) || 100); }

/** 개인전은 사람마다, 팀전은 팀마다 진영 */
function sideOf(room, uid) { const p = room.players.get(uid); if (!p) return null; return room.settings.mode === 'team' ? p.team : 'p' + uid; }
function enemies(room, a, b) {
  if (a === b) return false;
  if (room.game.tiebreak) return !elimOf(room, a) && !elimOf(room, b) && sideOf(room, a) !== sideOf(room, b);
  if (room.cfg.combat.friendlyFire) return true;
  return sideOf(room, a) !== sideOf(room, b);
}

// ---------------------------------------------------------- 전투 시작 / 끝
function start(room, H) {
  const g = room.game;
  g.balls = []; g.fx = []; g.ballSeq = 1;
  g.alarms = {};
  g.dummies = new Map(); g.dummySeq = 1;
  g.elim = {}; g.lootable = Object.fromEntries(g.world.bases.map(b => [b.id, { base: b, x: (b.x - 3) * 16 + 16, y: (b.y + H.vaultRow) * 16 + 8, name: b.name, color: b.color, by: null, looted: null }])); g.lastHit = {}; g.tiebreak = null; g.lootWindow = false; g.ending = false;
  if (Capture.enabled(room)) g.lootable = {};
  g.battleStartedAt = now(); g.meltTick = {}; g.pendingElims = null;
  g.battleWinner = undefined; g.snowmenBeforeDuel = null;
  g.finalKill = false;
  const active = new Set([...room.players.keys()].map(uid => H.baseIdOf(uid)));
  g.initialSides = g.world.bases.filter(b => active.has(b.id)).length;
  if (!Capture.enabled(room) && !room.tutorial) for (const b of g.world.bases) if (!active.has(b.id)) g.elim[b.id] = now();
  g.boss = null; g.bossUsed = false; g.bossBuff = {};
  const lastSpawn = (g.phaseEndsAt || g.battleStartedAt + room.settings.battleSec * 1000) - 90000;
  const latest = Math.max(0, lastSpawn - g.battleStartedAt - 1000);
  g.bossAt = !Capture.enabled(room) && !room.tutorial && g.round > 1 && Math.random() * 100 < (room.cfg.boss?.chance || 0) ? g.battleStartedAt + latest * (.25 + Math.random() * .75) : Infinity;
  for (const [uid, s] of g.pos) {
    const inv = Eco.invOf(room, uid);
    if (g.round === 1) inv.ammo.basic = Math.max(inv.ammo.basic || 0, 30);
    Object.assign(s, { hp: maxHp(room, uid), dead: false, respawnAt: 0, stunUntil: 0, slowUntil: 0, slowPct: 0, burn: null, invulnUntil: 0, ult: 0, kills: 0, deaths: 0 });
    s.dig = null; s.throwCharge = null; s.loot = null; s.vaultTraps = new Set();
  }
  g.combatH = H;  // game.js 의 도우미 (막힘 판정, 부활 위치, 진영 ID)
  if (room.tutorial) {
    const home = g.world.bases.find(b => b.id === H.baseIdOf(room.hostId));
    const points = [[0, 5], [2, 4], [-2, 4], [0, 4], [2, 5], [-2, 5]].map(([dx, dy]) => ({ x: (home.x + dx) * 16 + 8, y: (home.y + dy) * 16 + 12 }));
    const point = points.find(({ x, y }) => !H.blocked(g.world, x, y) && !H.isSolidPx(g.world, x, y - 9)) || H.spawnFor(room.players.get(room.hostId));
    g.tutorialBotDown = false;
    g.dummies.set(g.dummySeq, { id: g.dummySeq++, ...point, hp: 20, max: 20, tutorial: true });
  }
}

function stop(room) {
  const g = room.game; if (!g) return;
  g.balls = [];   // fx 는 남겨서 마지막 탈락 알림도 화면에 도착하게
  g.dummies?.clear();
  settleGroundCargo(room);
  for (const [uid, s] of g.pos) { returnCargo(room, s); s.burn = s.knock = s.dotDamage = null; s.stunUntil = s.freezeUntil = s.iceHit = 0; s.slowUntil = 0; s.loot = null; if (s.dead) { s.dead = false; s.hp = maxHp(room, uid); s.respawnAt = 0; } }
  for (const l of Object.values(g.lootable || {})) l.by = null;
}

function elimOf(room, uid) {
  const g = room.game, id = g.combatH?.baseIdOf(uid), duel = g.tiebreak;
  return !!(id && (g.elim?.[id] || duel && (!duel.sides.includes(id) || duel.roster && !duel.roster.get(id)?.includes(uid))));
}

// ---------------------------------------------------------- 던지기
function canAct(room, uid, raid = false) {
  const g = room.game;
  if (g.phase !== 'battle') return '전투 중에만 던질 수 있어요';
  if (g.ending || (g.lootWindow && (!raid || sideOf(room, uid) !== g.battleWinner))) return '최종 약탈 중이에요';
  const s = g.pos.get(uid); if (!s) return '플레이어가 아니에요';
  if (s.ornaments?.length) return '장식을 들고 있을 때는 던질 수 없어요';
  if (elimOf(room, uid)) return '우리 팀이 탈락했어요';
  if (s.dead) return '쓰러져 있어요';
  if (now() < s.freezeUntil) return '얼음에 갇혔어요';
  if (now() < s.stunUntil) return '기절해서 움직일 수 없어요';
  if (now() < (s.downUntil || 0)) return '쓰러져서 던질 수 없어요';
  return null;
}
function dirOf(p) {
  let dx = Number(p.dx) || 0, dy = Number(p.dy) || 0; const l = Math.hypot(dx, dy);
  if (!Number.isFinite(l) || l < 0.01) return null; return { dx: dx / l, dy: dy / l };
}
function face(s, d) { s.dir = Math.abs(d.dx) > Math.abs(d.dy) ? (d.dx < 0 ? 2 : 3) : (d.dy < 0 ? 1 : 0); }

const Motion = require('../public/js/motion');
const BOSS_MELT = 20;
function chargeStart(room, uid, p) {
  const e = canAct(room, uid); if (e) return { ok: false, error: e };
  if (!Number.isSafeInteger(p.id) || p.id < 1) return { ok: false };
  const s = room.game.pos.get(uid);
  s.throwCharge = { id: p.id, at: now() };
  return { ok: true };
}
function throwBall(room, uid, p) {
  const e = canAct(room, uid); if (e) return { ok: false, error: e };
  const g = room.game, s = g.pos.get(uid), t = now();
  const d = dirOf(p); if (!d) return { ok: false, error: '방향이 없어요' };
  const row = ballRow(room, String(p.ball || 'basic')) || balls(room)[0];
  if (!row) return { ok: false, error: '눈덩이 표가 비어 있어요' };
  const inv = Eco.invOf(room, uid);
  {
    const n = (inv.ammo && inv.ammo[row.id]) || 0;
    if (n <= 0) return { ok: false, empty: row.id };
    inv.ammo[row.id] = n - 1;
  }
  s.dig = null; face(s, d);
  const c = room.cfg.combat, reach = 1 + Eco.bonus(room.cfg, inv, 'throw') / 200;
  const maxR = (Number(c.throwRangePx) || 220) * reach, minR = Math.min(maxR, Number(c.throwMinRangePx) || 48);
  const baseSpeed = Math.max(30, (Number(row.speed) || 260) * Math.max(0.2, (Number(c.ballSpeedPct) || 100) / 100)) * reach;
  const chargeMs = c.chargeSec * 1000;
  const startedAt = s.throwCharge && s.throwCharge.id === p.chargeId ? s.throwCharge.at : t;
  const charged = chargeMs > 0 ? Math.max(0, Math.min(1, (t - startedAt) / chargeMs)) : 1;
  s.throwCharge = null;
  const fullPower = throwPower(room, uid, inv), baseDamage = Number(row.damage) || 0;
  const weakPower = baseDamage > 0 ? Math.min(fullPower, .1 / baseDamage) : 0;
  // Reduce tap and short-charge damage without changing full charge or fire rate.
  const power = weakPower + (fullPower - weakPower) * charged ** (2 + .55 * (1 - charged));
  const { range, v0 } = Motion.throwProfile(charged, minR, maxR, baseSpeed);
  g.balls.push({
    id: g.ballSeq++, x: s.x, y: s.y - 9, dx: d.dx, dy: d.dy, ox: s.x, oy: s.y,
    sp: v0, v0, range, left: range,
    owner: uid, type: row.id, power, ult: false
  });
  Eco.addStat(room, uid, 'throws');
  fx(room, { k: 'launch', x: Math.round(s.x), y: Math.round(s.y - 9), by: uid, b: row.id, ...d });
  return { ok: true, ammo: inv.ammo[row.id] };
}

function ultimate(room, uid, p) {
  const e = canAct(room, uid); if (e) return { ok: false, error: e };
  const g = room.game, s = g.pos.get(uid), c = room.cfg.combat;
  if (s.ult < c.ultChargeNeeded) return { ok: false, error: '궁극기 게이지가 아직 덜 찼어요' };
  const d = dirOf(p); if (!d) return { ok: false, error: '방향이 없어요' };
  const dist = c.ultRangePx;
  s.ult = 0; s.dig = null; face(s, d);
  const inv = Eco.invOf(room, uid);
  g.balls.push({ id: g.ballSeq++, x: s.x, y: s.y - 9, dx: d.dx, dy: d.dy, ox: s.x, oy: s.y, sp: c.ultSpeed, left: dist, owner: uid, type: 'ult', power: throwPower(room, uid, inv), ult: true });
  fx(room, { k: 'launch', x: s.x, y: s.y - 9, b: 'ult', by: uid, ...d });
  return { ok: true };
}

// ---------------------------------------------------------- 피해와 효과
function fx(room, o) { room.game.fx.push(o); }
function freeze(room, vid, sec) {
  const s = room.game.pos.get(vid), t = now();
  if (!s || s.dead || t < s.invulnUntil || t < s.freezeUntil || sec <= 0) return;
  s.freezeUntil = t + sec * 1000;
  s.iceHit = 0; s.slide = null; s.dig = null;
  if (s.loot && !room.cfg.vault.lootOnHit) lootCancel(room, vid, '얼음에 갇혀 금고 열기를 멈췄어요');
  fx(room, { k: 'freeze', v: vid, x: s.x, y: s.y - 10, b: 'frost' });
}

function knock(room, target, direction, scale = 1) {
  const d = dirOf(direction), px = (room.cfg.combat.hitPushPx ?? 8) * scale;
  if (!d || !px || target.dead) return;
  const time = (room.cfg.combat.hitPushMs ?? 130) / 1000;
  target.slide = null;
  target.knock = { ...d, px, time, remaining: time };
}
function advanceKnock(target, dt, blocked) {
  const k = target.knock; if (!k) return false;
  const next = Math.max(0, k.remaining - dt);
  const dist = k.px * (k.remaining ** 2 - next ** 2) / k.time ** 2;
  const steps = Math.ceil(dist / 2);
  for (let i = 0; i < steps; i++) {
    const x = target.x + k.dx * dist / steps, y = target.y + k.dy * dist / steps;
    if (blocked(x, y)) { target.knock = null; return true; }
    target.x = x; target.y = y;
  }
  k.remaining = next;
  if (!next) target.knock = null;
  return true;
}
const damageText = amount => +(amount.toFixed(amount < 1 ? 2 : 1));
function flushDamage(room, v) {
  const dot = v.dotDamage; if (!dot) return;
  fx(room, { k: 'damage', v: dot.v, by: dot.by, b: dot.b, x: Math.round(v.x), y: Math.round(v.y - 10), d: damageText(dot.amount) });
  v.dotDamage = null;
}
function chargeDamage(room, uid, real, type) {
  const s = room.game.pos.get(uid), c = room.cfg.combat;
  if (s && type !== 'ult') s.ult = Math.min(c.ultChargeNeeded, s.ult + real * c.ultChargePerDamage * (type === 'tackle' ? .35 : 1));
}
function damage(room, vid, amount, byUid, type, direction = null, gradual = false) {
  const g = room.game, v = g.pos.get(vid), t = now();
  if (!v || v.dead || t < v.invulnUntil || amount <= 0 || g.lootWindow || g.ending || elimOf(room, vid)) return false;
  if (type !== 'frost') v.iceHit = 0;
  const real = Math.min(v.hp, amount);
  v.lastDamageAt = t;
  v.hp = Math.max(0, v.hp - amount);
  Eco.addStat(room, vid, 'taken', real);
  if (byUid != null && byUid !== vid) Eco.addStat(room, byUid, 'dmg', real);
  if (v.loot && !room.cfg.vault.lootOnHit) lootCancel(room, vid, '맞아서 금고 털기가 끊겼어요');
  const by = g.pos.get(byUid);
  if (by && byUid !== vid) chargeDamage(room, byUid, real, type);
  const impact = { x: Math.round(v.x), y: Math.round(v.y - 10), b: type, v: vid, by: byUid };
  if (gradual) {
    if (v.dotDamage && (v.dotDamage.by !== byUid || v.dotDamage.b !== type)) flushDamage(room, v);
    v.dotDamage ??= { v: vid, by: byUid, b: type, amount: 0, nextAt: t + 360 };
    v.dotDamage.amount += real;
    if (!v.hp) flushDamage(room, v);
  } else fx(room, { k: direction ? 'hit' : 'damage', ...impact, d: damageText(real) });
  if (v.hp <= 0) kill(room, vid, byUid, type, direction);
  else if (direction) knock(room, v, direction, type === 'ult' ? 1.5 : 1);
  return true;
}

function applyHit(room, b, vid) {
  const g = room.game, v = g.pos.get(vid), t = now();
  if (!v || v.dead || t < v.invulnUntil) return;
  const row = ballRow(room, b.type);
  const dmg = (Number(row && row.damage) || 0) * b.power * distFactor(room, b, v);
  const ev = Number(row && row.effectValue) || 0, es = Number(row && row.effectSec) || 0;
  Eco.addStat(room, b.owner, 'hits');
  if (b.type === 'ice' && es > 0) { v.slowUntil = t + es * 1000; v.slowPct = Math.max(0, Math.min(90, ev)); }
  if (b.type === 'magma' && es > 0) v.burn = { dps: ev * b.power, until: t + es * 1000, by: b.owner };
  const hit = damage(room, vid, dmg, b.owner, b.type, b);
  if (hit && b.type === 'frost' && !v.dead && !(t < v.freezeUntil)) {
    if (v.iceHit && t - v.iceHit <= (room.cfg.combat.iceWindow ?? 4) * 1000) { v.iceHit = 0; freeze(room, vid, room.cfg.combat.iceFreezeSec ?? 2); }
    else v.iceHit = t;
  }
}

/** 거리 피해: 던진 사람과 맞은 사람 사이 실제 거리. 가까울수록 100%, 멀수록 farDamagePct% */
function distFactor(room, b, v) {
  const c = room.cfg.combat, near = Number(c.nearDamagePx) || 0, far = Math.max(near + 1, Number(c.farDamagePx) || 200);
  const minF = Math.max(0, Math.min(100, Number(c.farDamagePct) ?? 50)) / 100;
  const d = Math.hypot((b.ox ?? v.x) - v.x, (b.oy ?? v.y) - v.y);
  const k = Math.max(0, Math.min(1, (d - near) / (far - near)));
  return 1 - (1 - minF) * k;
}

function explode(room, b, x, y, radius, dmg, stunSec, skip) {
  const g = room.game, t = now();
  fx(room, { k: 'boom', x: Math.round(x), y: Math.round(y), r: radius, b: b.type });
  for (const [uid, s] of g.pos) {
    if (uid === skip || s.dead || !enemies(room, b.owner, uid)) continue;
    if (Math.hypot(s.x - x, s.y - 9 - y) > radius) continue;
    if (stunSec > 0 && t >= s.invulnUntil) { s.stunUntil = Math.max(s.stunUntil, t + stunSec * 1000); s.dig = null; }
    const direction = { dx: s.x - x, dy: s.y - 9 - y };
    damage(room, uid, dmg * distFactor(room, b, s), b.owner, b.type, dirOf(direction) || b);
  }
}

/** 눈덩이가 멈춘 곳에서 할 일 (벽·사람·사거리 끝) */
function snowmanAt(room, x, y) {
  const w = room.game.world;
  for (const o of w.objects) if (o.t === 'snowman' && Math.abs(o.x * 16 + 16 - x) <= 22 && Math.abs(o.y * 16 - y) <= 22) return o;
  return null;
}
/** 궁극기 큰 눈덩이가 멈춘 곳: 적 → 피해+동결, 우리 눈사람 → 회복, 상대 눈사람 → 피해 */
function landUlt(room, b, x, y, victim, wallX, wallY) {
  const g = room.game, c = room.cfg.combat, t = now();
  if (victim) {
    const v = g.pos.get(victim);
    if (!v || t < v.invulnUntil) return;
    fx(room, { k: 'boom', x: Math.round(x), y: Math.round(y), r: 22, b: 'ult' });
    damage(room, victim, c.ultDamage * b.power, b.owner, 'ult', b);
    freeze(room, victim, c.ultStunSec);
    return;
  }
  const sm = wallX != null && snowmanAt(room, wallX, wallY);
  if (sm && !g.tiebreak && !g.elim[sm.team]) {
    const mine = sm.team === g.combatH.baseIdOf(b.owner), max = snowMax(room);
    const before = g.snowmen[sm.team] || 0;
    if (mine && before > 0) g.snowmen[sm.team] = Math.min(max, before + (Number(c.ultSnowmanHeal) || 0));
    else if (!mine && before > 0) { g.snowmen[sm.team] = Math.max(0, before - (Number(c.ultSnowmanDamage) || 0)); g.lastHit[sm.team] = g.combatH.baseIdOf(b.owner); }
    const diff = +(g.snowmen[sm.team] - before).toFixed(1);
    Eco.addStat(room, b.owner, mine ? 'smHeal' : 'smDmg', Math.abs(diff));
    fx(room, { k: mine ? 'heal' : 'boom', x: sm.x * 16 + 8, y: sm.y * 16 + 4, r: 22, b: 'ult', side: sm.team, amt: diff, by: b.owner });
    if (!mine && diff < 0) {
      const impact = { x: sm.x * 16 + 8, y: sm.y * 16 + 4, by: b.owner, b: 'ult', d: -diff, structure: true };
      fx(room, { k: 'hit', ...impact });
      checkElim(room);
    }
    return;
  }
  fx(room, { k: 'splat', x: Math.round(x), y: Math.round(y), b: 'ult' });
}

function land(room, b, x, y, victim, wallX, wallY) {
  if (b.bossShot) {
    if (victim != null) {
      damage(room, victim, b.damage, null, b.bossShot, room.tutorial && b.bossShot === 'keeper' ? null : b);
    } else fx(room, { k: 'splat', x: Math.round(x), y: Math.round(y), b: b.type });
    if (b.bossShot === 'santa' && victim != null) fx(room, { k: 'boom', x: Math.round(x), y: Math.round(y), r: 26, b: 'santa' });
    return;
  }
  if (b.ult) return landUlt(room, b, x, y, victim, wallX, wallY);
  const row = ballRow(room, b.type);
  if (victim) applyHit(room, b, victim);
  if (b.type === 'firework') {
    const r = Number(row && row.effectValue) || 32;
    return explode(room, b, x, y, r, (Number(row && row.damage) || 0) * b.power * 0.6, 0, victim);
  }
  if (!victim) fx(room, { k: 'splat', x: Math.round(x), y: Math.round(y), b: b.type });
}

function kill(room, vid, byUid, type, direction) {
  const g = room.game, v = g.pos.get(vid), t = now();
  flushDamage(room, v);
  v.dead = true; v.hp = 0; v.burn = v.knock = v.dotDamage = null; v.dig = null; v.ix = 0; v.iy = 0; v.deaths++;
  v.respawnAt = g.tiebreak ? Infinity : t + Math.max(0, Number(room.cfg.player.respawnSec) || 0) * 1000;
  const k = g.pos.get(byUid);
  let gold = 0;
  if (k && byUid !== vid) {
    k.kills++; Eco.addStat(room, byUid, 'kills');
    gold = Math.max(0, Math.round(Number(room.cfg.reward.killReward) || 0));
    if (gold && room.players.has(byUid)) { Eco.payShare(room, [byUid], gold, 'killGold'); g.combatH.sendMe && g.combatH.sendMe(byUid); }
  }
  Eco.addStat(room, vid, 'deaths');
  if (Capture.enabled(room)) Capture.spill(room, vid, v, (x, y) => g.combatH.blocked(g.world, x, y));
  dropCargo(room, v);
  if (v.loot) lootCancel(room, vid, '');
  const side = g.combatH.baseIdOf(vid);
  const kside = k && byUid !== vid ? g.combatH.baseIdOf(byUid) : null;
  if (side != null && kside && kside !== side) g.lastHit[side] = kside;
  let melt = 0;
  if (!Capture.enabled(room) && !g.tiebreak && side != null && g.snowmen[side] != null && !g.elim[side]) {
    const before = g.snowmen[side];
    g.snowmen[side] = Math.max(0, +(before - snowMax(room) * (Number(room.cfg.snowman.deathMeltPct) || 0) / 100).toFixed(2));
    melt = before - g.snowmen[side];
  }
  const impact = { k: 'kill', v: vid, by: byUid, b: type, side, melt: +melt.toFixed(1), x: Math.round(v.x), y: Math.round(v.y), gold };
  fx(room, impact);
  checkElim(room, kside && kside !== side ? { ...impact, attackSide: kside, dir: v.dir, dx: direction?.dx, dy: direction?.dy } : null);
}

function revive(room, uid, s) {
  const p = room.players.get(uid); if (!p) return;
  const sp = room.game.combatH.spawnFor(p);
  Object.assign(s, { x: sp.x, y: sp.y, hp: maxHp(room, uid), dead: false, burn: null, stunUntil: 0, freezeUntil: 0, iceHit: 0, slowUntil: 0, downUntil: 0, stuckUntil: 0, ix: 0, iy: 0 });
  s.invulnUntil = now() + (Number(room.cfg.player.spawnInvulnSec) || 0) * 1000;
  const inv = Eco.invOf(room, uid);
  inv.ammo.basic = Math.max(30, inv.ammo.basic || 0);
  room.game.combatH.sendMe?.(uid);
  fx(room, { k: 'respawn', v: uid, x: Math.round(s.x), y: Math.round(s.y) });
}

function sideUids(room, side) { return [...room.players.keys()].filter(uid => room.game.combatH.baseIdOf(uid) === side); }

function finalKill(room, finish) {
  if (room.tutorial || !finish) return;
  const g = room.game;
  g.finalKill = true;
  Eco.addStat(room, finish.by, 'finalKills');
  const color = g.world.bases.find(base => base.id === finish.attackSide)?.color;
  fx(room, { ...finish, k: 'finalkill', color });
}

function startDuel(room, sides) {
  const g = room.game;
  const roster = new Map(sides.map(id => [id, sideUids(room, id).filter(uid => room.players.get(uid)?.connected && g.pos.has(uid))]));
  settleGroundCargo(room);
  for (const [uid, s] of g.pos) {
    returnCargo(room, s);
    if (s.loot) lootCancel(room, uid, '단판 생존전이 시작됐어요');
    if (roster.get(sideOf(room, uid))?.includes(uid)) {
      revive(room, uid, s);
      Object.assign(s, { respawnAt: 0, lastDamageAt: 0, moving: false, running: false, vx: 0, vy: 0, waterFreezeUntil: 0 });
    }
    Object.assign(s, { slide: null, burn: null, knock: null, dig: null, throwCharge: null, dotDamage: null });
  }
  g.balls = []; g.traps = []; g.boss = null; g.alarms = {}; g.dummies.clear();
  g.snowmenBeforeDuel = { ...g.snowmen };
  g.tiebreak = { sides, roster, melt: true };
  for (const id of Object.keys(g.snowmen)) g.snowmen[id] = 0;
  g.phaseEndsAt = null;
  fx(room, { k: 'tiebreak', sides, melt: true });
}

function checkDuel(room, finish) {
  const g = room.game, duel = g.tiebreak;
  if (g.ending || g.lootWindow) return;
  for (const id of duel.sides) {
    if (g.elim[id]) continue;
    const members = duel.roster?.get(id) || sideUids(room, id);
    const standing = uid => room.players.get(uid)?.connected && g.pos.get(uid) && !g.pos.get(uid).dead;
    if (members.some(standing)) continue;
    g.elim[id] = now();
    const base = g.world.bases.find(b => b.id === id);
    fx(room, { k: 'elim', side: id, name: base?.name, color: base?.color, by: finish?.side === id ? finish.attackSide : null, reward: 0 });
  }
  const alive = duel.sides.filter(id => !g.elim[id]);
  if (alive.length > 1) return;
  if (alive.length === 1 && alive[0] === finish?.attackSide && g.elim[finish.side]) finalKill(room, finish);
  finishBattle(room, alive[0]);
}

function finishBattle(room, survivor) {
  room.game.battleWinner = survivor ?? null;
  if (!startLootWindow(room, survivor)) endSoon(room);
}

function startLootWindow(room, survivor) {
  const g = room.game;
  const sec = Number(room.cfg.vault.lootWindowSec) || 0;
  if (!survivor || !room.shortenBattle || !sec) return false;
  g.lootWindow = true;
  g.balls = []; g.traps = []; g.boss = null; g.dummies.clear();
  for (const [uid, s] of g.pos) {
    if (s.loot && (sideOf(room, uid) !== survivor || !g.elim[s.loot.side])) lootCancel(room, uid, '최종 약탈이 시작됐어요');
    s.burn = s.knock = s.dotDamage = s.slide = s.throwCharge = null;
    s.freezeUntil = s.stunUntil = s.iceHit = 0;
  }
  room.shortenBattle(sec);
  fx(room, { k: 'lootwin', sec, side: survivor, name: g.world.bases.find(b => b.id === survivor)?.name });
  return true;
}

function checkElim(room, finish = null, finishes = null) {
  const g = room.game, H = g.combatH;
  if (Capture.enabled(room)) return;
  if (g.tiebreak) return checkDuel(room, finish);
  if (g.lootWindow) return;
  if (g.pendingElims) { if (finish) g.pendingElims.push(finish); return; }
  for (const b of g.world.bases) {
    if (g.elim[b.id] || g.snowmen[b.id] > 0) continue;
    const members = sideUids(room, b.id);
    for (const uid of members) { const s = g.pos.get(uid); if (s?.dead) s.respawnAt = Infinity; }
    if (members.some(uid => room.players.get(uid)?.connected && g.pos.has(uid) && !g.pos.get(uid).dead)) continue;
    g.elim[b.id] = now();
    // 마지막으로 이 눈사람을 녹인 편에게 탈락 보상
    const by = g.lastHit[b.id];
    const total = Number(room.cfg.reward.eliminateRewardTotal) || 0;
    if (by && by !== b.id && !g.elim[by] && total > 0) { const us = sideUids(room, by); Eco.payShare(room, us, total, 'reward'); us.forEach(u => H.sendMe && H.sendMe(u)); }
    fx(room, { k: 'elim', side: b.id, name: b.name, color: b.color, by: by || null, reward: by ? total : 0 });
    const impact = finishes ? finishes.findLast(hit => hit.side === b.id) : finish;
    if (impact?.side === b.id) finalKill(room, impact);
  }
  const alive = g.world.bases.filter(b => !g.elim[b.id]);
  if (room.tutorial) return;
  if (g.initialSides >= 2 && alive.length <= 1 && !g.ending && !g.lootWindow) {
    finishBattle(room, alive[0]?.id);
  }
}

// Collect all melts in this simulation step before deciding who is out.
function beginStep(room) {
  const g = room.game;
  if (!room.tutorial && !Capture.enabled(room) && !g.tiebreak && !g.lootWindow && !g.ending) g.pendingElims ??= [];
}

function finishStep(room) {
  const g = room.game, finishes = g.pendingElims;
  g.pendingElims = null;
  if (finishes && survivalOn(room)) for (const id of g.survivalSides) {
    if (g.snowmen[id] <= 0 && g.meltTick[id] == null) g.meltTick[id] = g.tickN;
  }
  checkElim(room, null, finishes);
}

function endSoon(room) {
  const g = room.game; if (g.ending) return;
  g.ending = true;
  setImmediate(() => { g.ending = false; if (room.endBattle) room.endBattle(); });
}

// ---------------------------------------------------------- 금고 털기
function lootTarget(room, uid) {
  const g = room.game, s = g.pos.get(uid), mine = g.combatH.baseIdOf(uid);
  let best = null, bd = 1e9;
  for (const [side, l] of Object.entries(g.lootable || {})) {
    if (l.looted || l.outstanding || side === mine || (g.lootWindow && !g.elim[side]) || !g.combatH.insideHQ(uid, l.base)) continue;
    const d = Math.hypot(l.x - s.x, l.y - s.y);
    if (d < bd) { bd = d; best = { side, l }; }
  }
  return best && bd <= (Number(room.cfg.vault.lootRangePx) || 30) ? best : null;
}
function lootStart(room, uid) {
  const e = canAct(room, uid, true); if (e) return { ok: false, error: e };
  if (room.game.tiebreak && !room.game.lootWindow) return { ok: false, error: '단판 생존전에는 금고를 열 수 없어요' };
  if (room.tutorial && !room.game.tutorialBotDown) return { ok: false, error: '먼저 우리 본부 밖 눈사람 봇을 쓰러뜨려요' };
  const g = room.game, s = g.pos.get(uid);
  if (s.cargo) return { ok: false, error: '들고 있는 몫부터 본부에 가져가세요' };
  if (s.loot) return { ok: true, sec: s.loot.sec, endsAt: s.loot.endsAt };
  const tg = lootTarget(room, uid);
  if (!tg) return { ok: false, error: '적 본부 안의 금고 가까이 가야 해요' };
  const opener = tg.l.by, other = g.pos.get(opener)?.loot;
  if (other && (other.ready || now() >= other.endsAt || sideOf(room, opener) !== sideOf(room, uid) || !room.cfg.vault.lootAssistPct)) {
    return { ok: false, error: '다른 사람이 털고 있어요' };
  }
  const v = Eco.vaultOf(room, tg.side), security = Eco.level(v, 'security'), c = room.cfg.growth || {};
  if (security >= (room.cfg.vault.intrusionLevel ?? 7)) fx(room, { k: 'intrusion', side: tg.side, v: uid });
  s.vaultTraps ||= new Set();
  if (security >= c.stunLevel && !s.vaultTraps.has(tg.side) && c.stun > 0) {
    s.vaultTraps.add(tg.side); s.stunUntil = now() + c.stun * 1000; s.slide = null; s.ix = 0; s.iy = 0;
    fx(room, { k: 'shock', x: s.x, y: s.y - 9, v: uid, b: 'ice' });
    return { ok: false, error: '금고 보안에 잠깐 기절했어요. 풀리면 다시 시도하세요' };
  }
  const sec = Eco.vaultOpenSeconds(room.cfg, v);
  s.loot = { side: tg.side, endsAt: now() + sec * 1000, sec, ready: false, packed: {} };
  s.ix = 0; s.iy = 0; s.dig = null;
  if (other) {
    s.loot.helper = true;
    (other.helpers ||= new Set()).add(uid);
    syncRaidSpeed(room, other);
  } else tg.l.by = uid;
  fx(room, { k: 'lootstart', v: uid, side: tg.side });
  return { ok: true, sec: s.loot.sec, endsAt: s.loot.endsAt };
}
function syncRaidSpeed(room, opening) {
  const t = now(), previous = opening.rate || 1;
  const rate = 1 + opening.helpers.size * (Number(room.cfg.vault.lootAssistPct) || 0) / 100;
  opening.endsAt = t + Math.max(0, opening.endsAt - t) * previous / rate;
  opening.rate = rate;
  for (const id of opening.helpers) {
    const helping = room.game.pos.get(id)?.loot;
    if (helping) Object.assign(helping, { endsAt: opening.endsAt, rate });
  }
}
function lootCancel(room, uid, why) {
  const g = room.game, s = g.pos.get(uid); if (!s || !s.loot) return { ok: true };
  const { helper, helpers, side } = s.loot;
  const l = g.lootable?.[side];
  s.loot = null;
  if (l?.by === uid) {
    l.by = null;
    for (const id of helpers || []) lootCancel(room, id, why || '금고 열기가 끝났어요');
  } else if (helper) {
    const opening = g.pos.get(l?.by)?.loot;
    if (opening?.helpers?.delete(uid) && !opening.ready) syncRaidSpeed(room, opening);
  }
  fx(room, { k: 'lootcancel', v: uid, why: why || '' });
  return { ok: true };
}
function lootOffer(room, side) {
  const v = Eco.vaultOf(room, side), vc = room.cfg.vault;
  const balance = Math.max(0, Math.floor(v.gold - v.pending));
  return { balance, limit: lootLimit(vc, balance) };
}
function lootLimit(vc, balance) {
  return Math.min(balance, Math.max(Math.floor(balance * (Number(vc.lootPct) || 0) / 100), Math.round(Number(vc.lootMinGold) || 0)));
}
function lootView(room, s) {
  const loot = s.loot; if (!loot) return null;
  const { endsAt, sec, side, ready } = loot;
  if (!ready) return { endsAt, sec, side, ready, helper: !!loot.helper, helpers: loot.helpers?.size || 0, rate: loot.rate || 1 };
  const taken = s.cargo?.taken || 0, { balance } = lootOffer(room, side), v = Eco.vaultOf(room, side);
  // Compute the live allowance as if this opener's own transfers had not reduced the balance.
  const limit = Math.max(0, lootLimit(room.cfg.vault, balance + taken) - taken);
  return { endsAt, sec, side, ready, limit, taken, packed: loot.packed, security: Eco.level(v, 'security'), interest: Eco.level(v, 'interest') };
}
function lootAtVault(room, uid, s, l) {
  return l && room.game.combatH.insideHQ(uid, l.base) && Math.hypot(s.x - l.x, s.y - l.y) <= (Number(room.cfg.vault.lootRangePx) || 30);
}
function lootTake(room, uid, payload) {
  const e = canAct(room, uid, true); if (e) return { ok: false, error: e };
  const g = room.game, s = g.pos.get(uid), side = s.loot?.side, l = g.lootable[side];
  const cargo = s.cargo;
  if (!s.loot?.ready || now() >= s.loot.expires || l?.by !== uid || l.looted || (cargo ? cargo.side !== side || cargo.recovering : l.outstanding) || !lootAtVault(room, uid, s, l)) return { ok: false, error: '금고를 다시 열어 주세요' };
  const { limit } = lootView(room, s), take = payload.amount;
  const bundle = take === 1000 ? limit >= 1000 : take === 500 ? limit >= 500 : take === 100 ? limit % 500 >= 100 : Number.isSafeInteger(take) && take > 0 && take === limit % 100;
  if (!bundle) return { ok: false, error: '남은 묶음이 달라졌어요. 다시 골라 주세요.', loot: lootView(room, s) };
  const vc = room.cfg.vault, v = Eco.vaultOf(room, side);
  l.openUntil = now() + 3600;
  v.gold -= take;
  if (!cargo) {
    const level = Eco.level(v, 'security'), siren = (room.tutorial && side === 'practice') || level >= (vc.sirenLevel ?? 4);
    const at = now() + (room.tutorial ? 0 : (vc.alarmDelay ?? 3) * 1000);
    g.alarms[side] = { at, until: now() + (vc.alarmDuration ?? 6) * 1000, siren };
    l.outstanding = 1;
    s.cargo = { side, amount: 0, taken: 0 };
  }
  const p = room.players.get(uid);
  Eco.vaultLog(v, `${p ? p.username : '?'} 님이 털어 감 (-${take}G)`);
  s.cargo.amount += take; s.cargo.taken += take;
  const packed = s.loot.packed ||= {};
  const kind = take < 100 ? 'change' : String(take), item = packed[kind] ||= { n: 0, amount: 0 };
  item.n++; item.amount += take;
  fx(room, { k: 'cargo', v: uid, amt: take });
  sideUids(room, side).forEach(u => g.combatH.sendMe?.(u));
  return { ok: true, loot: lootView(room, s) };
}

function returnCargo(room, s, delivered = false) {
  if (!s.cargo) return;
  const { side, taken } = s.cargo; s.cargo = null;
  const l = room.game.lootable[side], v = Eco.vaultOf(room, side);
  v.gold += taken; if (taken) Eco.vaultLog(v, delivered ? `회수한 ${taken}G 반환` : `미배송 약탈금 ${taken}G 반환`);
  if (l) l.outstanding--;
  if (!l?.outstanding) delete room.game.alarms[side];
  sideUids(room, side).forEach(u => room.game.combatH.sendMe?.(u));
}
function dropCargo(room, s) {
  if (!s.cargo) return;
  if (room.tutorial || !s.cargo.taken) return returnCargo(room, s);
  const g = room.game, { side, taken } = s.cargo;
  s.cargo = null;
  g.drops.push({ id: g.dropSeq++, x: Math.round(s.x), y: Math.round(s.y), items: [], recovery: { side, taken } });
}
function settleGroundCargo(room) {
  const g = room.game;
  for (const drop of g.drops || []) if (drop.recovery) returnCargo(room, { cargo: drop.recovery });
  if (g.drops) g.drops = g.drops.filter(drop => !drop.recovery);
}
function deliverCargo(room, uid, s, mine) {
  const { side, amount, recovering } = s.cargo, l = room.game.lootable[side];
  if (s.loot) lootCancel(room, uid, '');
  if (recovering) {
    returnCargo(room, s, true);
    fx(room, { k: 'recovered', v: uid, amt: amount });
    return;
  }
  s.cargo = null; l.outstanding--; l.looted = uid;
  if (!l.outstanding) delete room.game.alarms[side];
  const delivered = Eco.vaultOf(room, mine);
  delivered.gold += amount; Eco.vaultLog(delivered, `약탈금 ${amount}G 배달`);
  Eco.addStat(room, uid, 'loot', amount); Eco.addStat(room, uid, 'lootN');
  fx(room, { k: 'loot', v: uid, side, amt: amount, name: l.name, color: l.color, to: mine, n: 1 });
  sideUids(room, mine).forEach(u => room.game.combatH.sendMe?.(u));
}

function throwPower(room, uid, inv) {
  return Eco.powerOf(room.cfg, inv) * (room.game.bossBuff?.[sideOf(room, uid)] || 1);
}

function keeperTier(room, side) {
  if (room.tutorial && side === 'practice') return 1;
  const gate = room.cfg.vault.keeperLevel ?? 10, level = Eco.level(Eco.vaultOf(room, side), 'security');
  return level < gate ? 0 : level >= Math.min(10, gate + 4) ? 3 : level >= Math.min(10, gate + 2) ? 2 : 1;
}
const keeperHP = tier => 45 + 30 * tier;
const keeperNames = ['상점지기', '금고지기', '정예 금고지기', '설원 수비대장'];
function syncKeepers(room, reset = false) {
  const g = room.game;
  g.keeperRanks ||= {};
  if (reset || !g.keepers) g.keepers = g.world.bases.map(base => {
    // Keep the hit point and dropped gold on the playable floor at the counter lip.
    const x = (base.x + 2) * 16 + 8, y = (base.y + WorldGen.HQ.inT + 1) * 16 + 4;
    const tier = g.keeperRanks[base.id] || Math.min(1, keeperTier(room, base.id));
    return { side: base.id, base, x, y, dir: 3, nextAt: 0, tier, hp: keeperHP(tier) };
  });
  for (const k of g.keepers) if (!k.tier && k.hp > 0 && keeperTier(room, k.side) > 0) {
    k.tier = 1; k.hp = keeperHP(1); g.keeperRanks[k.side] = 1;
  }
  return g.keepers;
}
function keeperView(room, uid) {
  const side = sideOf(room, uid), k = syncKeepers(room).find(k => k.side === side);
  if (!k) return null;
  const gate = room.cfg.vault.keeperLevel ?? 10, security = Eco.level(Eco.vaultOf(room, side), 'security');
  const tier = k.hp ? k.tier + 1 : Math.max(1, k.tier);
  const required = gate > 10 ? 11 : tier === 1 ? 2 : Math.min(10, gate + 2 * (tier - 1));
  const next = tier <= 3 ? { tier, required, name: keeperNames[tier], cost: !k.tier ? 220 : k.hp ? 300 * tier : 180 + 160 * tier } : null;
  return { name: keeperNames[k.tier], tier: k.tier, down: !k.hp, next, offer: security >= required ? next : null };
}
function hireKeeper(room, uid, p) {
  const side = sideOf(room, uid), view = keeperView(room, uid), offer = view?.offer;
  if (!offer || p.tier !== offer.tier || p.down !== view.down) return { ok: false, error: '지금은 이 등급을 고용할 수 없어요' };
  const k = room.game.keepers.find(k => k.side === side), v = Eco.vaultOf(room, side);
  const free = room.game.unlimited?.has(uid);
  if (!free && v.gold - v.pending < offer.cost) return { ok: false, error: '금고 골드가 부족해요' };
  if (!free) v.gold -= offer.cost;
  const action = view.down ? '재고용' : view.tier ? '강화' : '고용';
  Eco.vaultLog(v, `${offer.name} ${action} (${free ? '관리자 무료' : `-${offer.cost}G`})`);
  room.game.keeperRanks[side] = k.tier = Math.max(offer.tier, Math.min(1, keeperTier(room, side)));
  k.hp = keeperHP(k.tier); k.nextAt = now() + 400;
  return { ok: true, msg: `${keeperNames[k.tier]} ${action} 완료` };
}
function hitKeeper(room, shot, k) {
  const g = room.game, amount = Math.min(k.hp, (shot.ult ? room.cfg.combat.ultDamage : (ballRow(room, shot.type)?.damage || 0) * distFactor(room, shot, k)) * shot.power);
  if (amount <= 0) return;
  k.hp = Math.max(0, k.hp - amount);
  fx(room, { k: 'hit', v: `keeper-${k.side}`, x: k.x, y: k.y - 9, b: shot.type, by: shot.owner, d: damageText(amount) });
  if (k.hp) return;
  const gold = 35 + k.tier * 55 + Math.floor(Math.random() * (41 + 20 * k.tier));
  g.drops.push({ id: g.dropSeq++, x: k.x, y: k.y, gold, items: [] });
  fx(room, { k: 'death', v: `keeper-${k.side}`, x: k.x, y: k.y, by: shot.owner, gold });
  sideUids(room, k.side).forEach(uid => g.combatH.sendMe?.(uid));
}
function keeperTick(room, t) {
  const g = room.game, H = g.combatH, settings = room.cfg.vault;
  syncKeepers(room);
  for (const k of g.keepers) {
    if (!k.hp || !k.tier || g.elim[k.side] || t < k.nextAt) continue;
    k.nextAt = t + 200;
    let target, range = 112;
    for (const [uid, s] of g.pos) {
      if (s.dead || t < s.invulnUntil || H.baseIdOf(uid) === k.side || elimOf(room, uid) || !room.players.get(uid)?.connected || !H.insideHQ(uid, k.base)) continue;
      const d = Math.hypot(s.x - k.x, s.y - k.y);
      if (d >= range) continue;
      target = s; range = d;
    }
    if (!target) continue;
    const v0 = settings.keeperBallSpeed ?? 260, sign = target.x < k.x ? -1 : 1;
    k.dir = sign < 0 ? 2 : 3;
    k.throwUntil = t + 240;
    const handX = k.x + sign * 11, handY = k.y - 9;
    const aim = Math.atan2(target.y - 9 - handY, target.x - handX);
    k.nextAt = t + (room.tutorial ? 2.8 : settings.keeperThrowInterval ?? 1.25) * 1000;
    g.balls.push({ id: g.ballSeq++, x: handX, y: handY, dx: Math.cos(aim), dy: Math.sin(aim), v0, sp: v0, range: 115, left: 115, owner: null, type: 'basic', bossShot: 'keeper', guard: k.side, damage: room.tutorial ? 3 : (settings.keeperDamage ?? 8) * (1 + (k.tier - 1) * .3) });
    fx(room, { k: 'keeperThrow', x: handX, y: handY, b: 'basic' });
  }
}

function practiceDummy(room, uid, p) {
  if (room.tutorial) return { ok: false, error: '튜토리얼의 눈사람 봇은 변경할 수 없어요' };
  const g = room.game, player = g.pos.get(uid);
  if (g.phase !== 'battle' || g.tiebreak || g.lootWindow) return { ok: false, error: '일반 전투 중에만 더미를 관리할 수 있어요' };
  const spawn = p.action === 'dummySpawn';
  const dummy = g.dummies.get(p.id);
  if (!spawn && !dummy) return { ok: false, error: '이미 사라진 더미예요' };
  if (p.action === 'dummyRemove') { g.dummies.delete(p.id); return { ok: true, msg: '더미를 제거했어요' }; }
  const hp = spawn && p.hp == null ? 100 : p.hp;
  if (!Number.isInteger(hp) || hp < 1 || hp > 10000) return { ok: false, error: '체력을 1~10,000 사이의 정수로 입력해 주세요' };
  if (!spawn) { dummy.max = dummy.hp = hp; return { ok: true, id: dummy.id, msg: `더미 체력을 ${hp} HP로 바꿨어요` }; }
  if (!player || player.dead || elimOf(room, uid)) return { ok: false, error: '살아 있는 플레이어 위치에만 더미를 설치할 수 있어요' };
  if (g.dummies.size >= 8) return { ok: false, error: '더미는 한 번에 8개까지 설치할 수 있어요' };
  const id = g.dummySeq++;
  g.dummies.set(id, { id, x: player.x, y: player.y, hp, max: hp });
  return { ok: true, id, msg: `${hp} HP 더미를 현재 위치에 설치했어요` };
}

function hitDummy(room, shot, dummy) {
  const g = room.game, dmg = (shot.ult ? room.cfg.combat.ultDamage : (ballRow(room, shot.type)?.damage || 0) * distFactor(room, shot, dummy)) * shot.power;
  const real = Math.min(dummy.hp, dmg);
  dummy.hp = Math.max(0, dummy.hp - dmg);
  const victim = `dummy-${dummy.id}`;
  fx(room, { k: 'hit', x: dummy.x, y: dummy.y - 10, by: shot.owner, b: shot.type, d: damageText(real), v: victim });
  if (!dummy.hp) {
    g.dummies.delete(dummy.id);
    if (dummy.tutorial) g.tutorialBotDown = true;
    else {
      fx(room, { k: 'death', x: dummy.x, y: dummy.y, v: victim, by: shot.owner, b: shot.type });
    }
  } else knock(room, dummy, shot, shot.ult ? 1.5 : 1);
}
function spawnBoss(room, kind) {
  const g = room.game, c = room.cfg.boss;
  if (g.phase !== 'battle' || g.tiebreak || g.lootWindow) return { ok: false, error: '일반 전투 시간에만 부를 수 있어요' };
  if (g.bossUsed) return { ok: false, error: '이번 전투에는 보스가 이미 나왔어요' };
  const w = g.world, cx = Math.floor(w.w / 2), cy = Math.floor(w.h / 2);
  const clear = (x, y) => !WorldGen.feetBlocked(w, x, y) && !WorldGen.inWater(w, x, y) && !w.bases.some(base => WorldGen.inHQ(base, Math.floor(x / 16), Math.floor((y - 2) / 16)));
  // Search the outside component reached from an HQ entrance, not the sealed central ring.
  const reachable = new Set(), queue = [];
  const add = (x, y) => {
    if (x < 0 || x >= w.w || y < 0 || y >= w.h) return;
    const id = y * w.w + x;
    if (reachable.has(id) || !clear(x * 16 + 8, y * 16 + 10)) return;
    reachable.add(id); queue.push([x, y]);
  };
  for (const base of w.bases) add(base.x, base.y + WorldGen.HQ.bottom + 1);
  for (let i = 0; i < queue.length; i++) {
    const [x, y] = queue[i];
    for (const [dx, dy] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) if (clear(x * 16 + 8 + dx * 8, y * 16 + 10 + dy * 8)) add(x + dx, y + dy);
  }
  let spot;
  for (let r = 0; r <= Math.max(w.w, w.h) && !spot; r++) for (let y = -r; y <= r && !spot; y++) for (let x = -r; x <= r; x++) {
    if (Math.max(Math.abs(x), Math.abs(y)) !== r) continue;
    const tx = cx + x, ty = cy + y, px = tx * 16 + 8, py = ty * 16 + 10;
    if (tx < 0 || tx >= w.w || ty < 0 || ty >= w.h || !reachable.has(ty * w.w + tx) || ![[-16, 0], [16, 0], [0, -16], [0, 16]].every(([dx, dy]) => clear(px + dx, py + dy))) continue;
    spot = { x: px, y: py }; break;
  }
  if (!spot) return { ok: false, error: '보스가 나올 자리가 없어요' };
  const type = ['santa', 'grinch'].includes(kind) ? kind : Math.random() * 100 < c.grinchChance ? 'grinch' : 'santa';
  const hp = c.hp * Math.max(1, g.pos.size);
  g.bossUsed = true; g.boss = { type, ...spot, hp, max: hp, dir: 1, nextAt: now() + 850, aim: null, phase: 1, moving: false };
  g.bossMove = { home: spot, dodge: null, dodgeReady: 0, poise: c.poise, poiseAt: 0, staggerUntil: 0 };
  fx(room, { k: 'boss', type, melt: BOSS_MELT, gold: c.gold, heal: type === 'santa' ? c.heal : 0, buff: type === 'santa' ? c.buff : 0 });
  return { ok: true };
}

function bossInArena(room, x, y) {
  const w = room.game.world, home = room.game.bossMove.home;
  return Math.min(x, y, w.w * 16 - x, w.h * 16 - y) >= 64 && Math.hypot(x - home.x, y - home.y) <= Math.max(128, room.cfg.boss.attackRange * 1.1);
}
function moveBoss(room, t, dt) {
  const g = room.game, b = g.boss, m = g.bossMove;
  if (!b || !m || !dt || g.lootWindow || g.tiebreak) return;
  const w = g.world, c = room.cfg.boss;
  const clear = (x, y) => bossInArena(room, x, y) && !g.combatH.blocked(w, x, y) && !WorldGen.inWater(w, x, y) && !w.bases.some(base => WorldGen.inHQ(base, Math.floor(x / 16), Math.floor((y - 2) / 16)));
  if (advanceKnock(m, dt, (x, y) => !clear(x, y))) { b.x = m.x; b.y = m.y; b.moving = false; return; }
  if (t < m.staggerUntil || b.aim) return;
  if (m.dodge && t >= m.dodge.until) m.dodge = null;
  if (!m.dodge && t >= m.dodgeReady) {
    let threat, soon = .24;
    for (const p of g.balls) {
      if (p.bossShot) continue;
      const x = b.x - p.x, y = b.y - 12 - p.y, ahead = x * p.dx + y * p.dy, eta = ahead / p.sp;
      if (ahead < 13 || ahead > p.left || eta > soon || Math.abs(x * -p.dy + y * p.dx) > 17) continue;
      const perpendicular = x * -p.dy + y * p.dx, side = perpendicular < 0 ? -1 : 1;
      const escape = [side, -side].map(k => ({ dx: -p.dy * k, dy: p.dx * k })).find(d => [12, 24].every(n => clear(b.x + d.dx * n, b.y + d.dy * n)));
      if (escape) { threat = escape; soon = eta; }
    }
    if (threat) { m.dodge = { ...threat, until: t + 240 }; m.dodgeReady = t + (b.phase === 2 ? 3500 : 5500); }
  }
  let x = m.home.x + Math.cos(t / 3200) * 36, y = m.home.y + Math.sin(t / 3200) * 26;
  let best = c.attackRange * 1.55;
  for (const [uid, p] of g.pos) {
    if (p.dead || !room.players.get(uid)?.connected || elimOf(room, uid)) continue;
    const d = Math.hypot(p.x - b.x, p.y - b.y);
    if (d < 1 || d >= best || Math.hypot(p.x - m.home.x, p.y - m.home.y) > c.attackRange * 1.65) continue;
    best = d;
    const dx = (p.x - b.x) / d, dy = (p.y - b.y) / d;
    const radial = Math.max(0, Math.min(45, d - 85));
    x = b.x + dx * radial; y = b.y + dy * radial;
  }
  const angle = m.dodge ? Math.atan2(m.dodge.dy, m.dodge.dx) : Math.atan2(y - b.y, x - b.x);
  const speed = m.dodge ? 68 : c.moveSpeed * .65 * (b.phase === 2 ? 1.1 : 1);
  b.moving = false;
  if (!m.dodge && Math.hypot(x - b.x, y - b.y) < 2) return;
  for (const turn of m.dodge ? [0] : [0, .7, -.7, 1.5, -1.5, Math.PI]) {
    const dx = Math.cos(angle + turn) * speed * dt, dy = Math.sin(angle + turn) * speed * dt;
    if (!clear(b.x + dx, b.y + dy)) continue;
    if (!m.dodge && !b.aim && Math.abs(dx) > .35) b.dir = dx < 0 ? -1 : 1;
    b.x += dx; b.y += dy; b.moving = true; break;
  }
}

function bossAttack(room, t) {
  const g = room.game, b = g.boss, c = room.cfg.boss;
  if (!b || g.lootWindow || g.tiebreak || !c.attackDamage || t < (g.bossMove?.staggerUntil || 0)) return;
  if (b.aim) {
    if (t < b.aim.at) return;
    const { dx, dy, skill, zones, length } = b.aim;
    const rage = b.phase === 2, range = c.attackRange, v0 = c.shotSpeed * (b.type === 'santa' ? .85 : 1.08) * (rage ? 1.1 : 1);
    const dmg = c.attackDamage * (rage ? 1 + c.rageDamage / 100 : 1), skin = b.type === 'santa' ? 'santa' : 'grinch';
    const x = b.x, y = b.y;
    if (!skill || skill === 'fan') {
      for (const turn of skill === 'fan' ? (rage ? [-.58, -.29, 0, .29, .58] : [-.42, 0, .42]) : [0]) {
        const a = Math.atan2(dy, dx) + turn, ax = Math.cos(a), ay = Math.sin(a);
        g.balls.push({ id: g.ballSeq++, x: x + ax * 7, y: y - 9 + ay * 7, dx: ax, dy: ay, v0, range, sp: v0, left: range, owner: null, type: skin, bossShot: skin, rage, damage: dmg * (skill ? .75 : 1) });
      }
      fx(room, { k: 'launch', x, y: y - 9, b: skin });
    } else {
      for (const z of zones || []) fx(room, { k: 'boom', x: z.x, y: z.y, r: z.r, b: skin });
      if (skill === 'dash') {
        for (let i = 0; i <= length; i += 12) fx(room, { k: 'launch', x: x + dx * i, y: y + dy * i - 8, b: skin });
        b.x += dx * length; b.y += dy * length;
      }
      for (const [uid, s] of g.pos) {
        if (!room.players.get(uid)?.connected || elimOf(room, uid)) continue;
        const along = (s.x - x) * dx + (s.y - y) * dy;
        const zone = (zones || []).find(z => Math.hypot(z.x - s.x, z.y - s.y) <= z.r);
        const hit = skill === 'dash' ? along >= 0 && along <= length && Math.abs((s.y - y) * dx - (s.x - x) * dy) <= 14 : zone;
        if (!hit || !damage(room, uid, dmg, null, skin, skill === 'dash' ? { dx, dy } : dirOf({ dx: s.x - zone.x, dy: s.y - zone.y }) || { dx, dy })) continue;
        if (skill === 'freeze') freeze(room, uid, room.cfg.combat.iceFreezeSec ?? 2);
      }
    }
    b.aim = null; b.nextAt = t + c.attackInterval * 1000;
    return;
  }
  if (t < b.nextAt) return;
  b.nextAt = t + 250;
  let best = c.attackRange, aim;
  for (const [uid, s] of g.pos) {
    if (s.dead || t < s.invulnUntil || !room.players.get(uid)?.connected || elimOf(room, uid)) continue;
    const dx = s.x - b.x, dy = s.y - b.y, d = Math.hypot(dx, dy);
    if (!d || d >= best) continue;
    let clear = true;
    for (let step = 8; step < d; step += 8) if (g.combatH.isSolidPx(g.world, b.x + dx * step / d, b.y + dy * step / d)) { clear = false; break; }
    if (clear) { best = d; aim = { dx: dx / d, dy: dy / d, at: t + 500, length: d, target: { x: s.x, y: s.y } }; }
  }
  if (aim) {
    const seq = b.sequence = (b.sequence || 0) + 1, rage = b.phase === 2;
    const { dx, dy, target } = aim;
    if (seq % 3 === 2) {
      if (b.type === 'santa') { aim.skill = 'fan'; aim.at = t + 900; aim.length = c.attackRange; }
      else {
        let length = 0;
        for (let i = 4; i <= Math.min(best + 15, rage ? 124 : 94); i += 4) {
          const x = b.x + dx * i, y = b.y + dy * i;
          if (!bossInArena(room, x, y) || WorldGen.feetBlocked(g.world, x, y) || WorldGen.inWater(g.world, x, y) || g.world.bases.some(base => WorldGen.inHQ(base, Math.floor(x / 16), Math.floor((y - 2) / 16)))) break;
          length = i;
        }
        if (length >= 20) Object.assign(aim, { skill: 'dash', length, at: t + 850 });
      }
    } else if (seq % 3 === 0) {
      aim.skill = b.type === 'santa' ? 'freeze' : 'barrage'; aim.at = t + 1050;
      aim.zones = [{ ...target, r: b.type === 'santa' ? (rage ? 40 : 34) : 24 }];
      if (aim.skill === 'barrage') for (let i = 0; i < (rage ? 4 : 2); i++) {
        const a = Math.atan2(dy, dx) + i * Math.PI / (rage ? 2 : 1);
        const x = target.x + Math.sin(a) * 37, y = target.y - Math.cos(a) * 37;
        if (!WorldGen.feetBlocked(g.world, x, y)) aim.zones.push({ x, y, r: 21 });
      }
    }
    b.aim = aim; b.dir = aim.dx < 0 ? -1 : 1;
  }
}
function hitBoss(room, b) {
  const g = room.game, boss = g.boss, m = g.bossMove, side = sideOf(room, b.owner), c = room.cfg.boss, t = now();
  if (!boss || !side || g.elim[side]) return false;
  const real = Math.min(boss.hp, (b.type === 'tackle' ? Number(room.cfg.gather.tackleDamage) || 0 : b.ult ? room.cfg.combat.ultDamage : ballRow(room, b.type)?.damage || 0) * b.power);
  if (real <= 0) return false;
  boss.hp -= real;
  chargeDamage(room, b.owner, real, b.type);
  fx(room, { k: 'hit', x: boss.x, y: boss.y - 12, by: b.owner, b: b.type, d: damageText(real), boss: boss.type });
  if (boss.hp > 0) {
    if (m && b.type !== 'tackle') {
      // Ordinary hits push a little without interrupting the boss's attack or resetting its poise.
      Object.assign(m, { x: boss.x, y: boss.y });
      knock(room, m, b, b.ult ? .65 : .52);
    }
    if (boss.phase === 1 && boss.hp <= boss.max * .30) { boss.phase = 2; fx(room, { k: 'bossrage', type: boss.type }); }
    if (c.poise > 0 && m && t >= m.staggerUntil) {
      if (t >= m.poiseAt) m.poise = c.poise;
      m.poise -= real;
      m.poiseAt = t + c.poiseResetSec * 1000;
      if (m.poise <= 0) {
        m.staggerUntil = t + c.staggerSec * 1000;
        m.poiseAt = m.staggerUntil;
        m.dodge = null; m.dodgeReady = Math.max(m.dodgeReady, m.staggerUntil + 300);
        boss.aim = null; boss.moving = false; boss.nextAt = m.staggerUntil + 260;
        Object.assign(m, { x: boss.x, y: boss.y });
        knock(room, m, b, b.ult ? .85 : .55);
        fx(room, { k: 'stagger', x: boss.x, y: boss.y - 12, boss: boss.type });
      }
    }
    return true;
  }
  g.boss = null;
  const us = sideUids(room, side);
  if (boss.type === 'santa') {
    const v = Eco.vaultOf(room, side); v.gold += c.gold; Eco.vaultLog(v, `산타 보상 +${c.gold}G`);
    Eco.addStat(room, b.owner, 'reward', c.gold);
    if (g.snowmen[side] > 0) g.snowmen[side] = Math.min(snowMax(room), g.snowmen[side] + snowMax(room) * c.heal / 100);
    g.bossBuff[side] = 1 + c.buff / 100;
  } else Eco.payShare(room, us, c.gold, 'reward', b.owner);
  for (const id of Object.keys(g.snowmen)) if (id !== side && !g.elim[id]) {
    const before = g.snowmen[id];
    g.snowmen[id] = Math.max(0, before - snowMax(room) * BOSS_MELT / 100);
    if (g.snowmen[id] < before) { g.lastHit[id] = side; fx(room, { k: 'smDamage', side: id, damage: +(before - g.snowmen[id]).toFixed(1) }); }
  }
  us.forEach(u => g.combatH.sendMe?.(u));
  fx(room, { k: 'bossDown', x: boss.x, y: boss.y, boss: boss.type, by: b.owner, gold: c.gold, b: boss.type });
  fx(room, { k: 'bosswin', type: boss.type, side, amt: c.gold });
  return true;
}

function battleDeadline(room) {
  const g = room.game;
  if (g.lootWindow || Capture.enabled(room) || room.tutorial || g.ending || g.battleWinner !== undefined) return false;
  if (g.tiebreak) return g.tiebreak.sides.filter(id => !g.elim[id]).length > 1;
  const remaining = [];
  for (const { id } of g.world.bases) {
    if (g.elim[id]) continue;
    if (sideUids(room, id).some(uid => room.players.get(uid)?.connected && g.pos.has(uid))) remaining.push(id);
    else g.elim[id] = now();
  }
  if (remaining.length > 1) { startDuel(room, remaining); return true; }
  g.battleWinner = remaining[0] ?? null;
  return startLootWindow(room, remaining[0]);
}

// ---------------------------------------------------------- 매 틱
function tick(room, dt) {
  const g = room.game; if (g.phase !== 'battle' || !g.balls) return;
  beginStep(room);
  const t = now(), c = room.cfg.combat, w = g.world, H = g.combatH;
  if (!g.bossUsed && t >= g.bossAt && !g.lootWindow && !g.tiebreak) { g.bossAt = Infinity; spawnBoss(room); }
  moveBoss(room, t, dt);
  bossAttack(room, t);
  if (!Capture.enabled(room) && !g.tiebreak && !g.lootWindow) keeperTick(room, t);
  for (const dummy of g.dummies.values()) advanceKnock(dummy, dt, (x, y) => H.blocked(w, x, y));
  // 상태 효과, 부활, 궁극기 충전
  for (const [uid, s] of g.pos) {
    if (g.tiebreak && elimOf(room, uid)) continue;
    if (s.cargo) {
      const mine = H.baseIdOf(uid), base = w.bases.find(b => b.id === mine);
      if (s.dead) dropCargo(room, s);
      else if (!room.players.get(uid)?.connected) returnCargo(room, s);
      else if (H.insideHQ(uid, base)) deliverCargo(room, uid, s, mine);
    }
    if (s.loot) {
      const l = g.lootable[s.loot.side];
      if (!room.players.get(uid)?.connected || s.dead || !lootAtVault(room, uid, s, l)) lootCancel(room, uid, '금고에서 벗어나 열기가 취소됐어요');
      else if (!s.loot.helper && !s.loot.ready && t >= s.loot.endsAt) {
        for (const id of s.loot.helpers || []) {
          const h = g.pos.get(id);
          if (!room.players.get(id)?.connected || !h || h.dead || !lootAtVault(room, id, h, l)) lootCancel(room, id, '금고에서 벗어나 열기가 취소됐어요');
        }
        s.loot.ready = true; s.loot.expires = t + 20000;
        for (const id of s.loot.helpers || []) lootCancel(room, id, '함께 금고를 열었어요');
      }
      else if (s.loot.ready && t >= s.loot.expires) lootCancel(room, uid, '금고를 열어 둘 수 있는 시간이 끝났어요');
    }
    if (s.dead) { if (!g.tiebreak && g.snowmen[sideOf(room, uid)] > 0 && t >= s.respawnAt && room.players.get(uid)?.connected) revive(room, uid, s); continue; }
    if (s.burn) { if (t >= s.burn.until) s.burn = null; else damage(room, uid, s.burn.dps * dt, s.burn.by, 'magma', null, true); }
    if (s.dotDamage && t >= s.dotDamage.nextAt) flushDamage(room, s);
    if (!s.dead) {
      s.ult = Math.min(c.ultChargeNeeded, s.ult + c.ultChargePerSec * dt);
      const heal = Number(room.cfg.player.healPerSec ?? 2);
      if (heal && t - (s.lastDamageAt || 0) >= (room.cfg.player.healDelaySec ?? 4) * 1000 && !WorldGen.inWater(w, s.x, s.y)) s.hp = Math.min(maxHp(room, uid), s.hp + heal * dt);
    }
  }
  // 눈덩이 이동 (4px 씩 나눠서 벽·사람 판정)
  const R = c.hitRadiusPx, keep = [];
  for (const b of g.balls) {
    if (g.tiebreak && (g.ending || elimOf(room, b.owner))) continue;
    if (!b.ult) b.sp = Motion.ballSpeed(b.v0, b.range, b.left);
    let travel = Math.min(b.sp * dt, b.left), done = false;
    while (travel > 0 && !done) {
      const st = Math.min(4, travel); travel -= st; b.left -= st;
      b.x += b.dx * st; b.y += b.dy * st;
      if (H.isSolidPx(w, b.x, b.y + 9)) { land(room, b, b.x - b.dx * 3, b.y - b.dy * 3, null, b.x, b.y + 9); done = true; break; }
      const hr = b.ult ? (Number(c.ultHitRadiusPx) || 14) : R;
      for (const [uid, s] of g.pos) {
        if (b.guard && (H.baseIdOf(uid) === b.guard || !H.insideHQ(uid, g.lootable[b.guard].base))) continue;
        if (s.dead || (b.bossShot ? !room.players.get(uid)?.connected || elimOf(room, uid) || t < s.invulnUntil : !enemies(room, b.owner, uid))) continue;
        if (Math.hypot(s.x - b.x, s.y - 9 - b.y) <= hr + 2) { land(room, b, b.x, b.y, uid); done = true; break; }
      }
      if (!done && !b.bossShot && g.boss && Math.hypot(g.boss.x - b.x, g.boss.y - 12 - b.y) <= hr + 9) { hitBoss(room, b); done = true; }
      if (!done && !b.bossShot) for (const k of g.keepers) {
        if (k.hp > 0 && sideOf(room, b.owner) !== k.side && Math.hypot(k.x - b.x, k.y - 9 - b.y) <= hr + 2) { hitKeeper(room, b, k); done = true; break; }
      }
      if (!done && !b.bossShot) for (const d of g.dummies.values()) {
        if (Math.hypot(d.x - b.x, d.y - 9 - b.y) <= hr + 2) { hitDummy(room, b, d); done = true; break; }
      }
      if (!done && b.left <= 0) { land(room, b, b.x, b.y, null); done = true; }
    }
    if (!done) keep.push(b);
  }
  g.balls = keep;
  // 눈사람: 전투 시간 동안 일정하게 녹음
  const total = Math.max(1, room.settings.battleSec);
  const rate = snowMax(room) * (Number(room.cfg.snowman.meltTotalPct) || 0) / 100 / total;
  // 단판 승부전·금고 털기 시간에는 자연히 녹지 않음 (맞거나 쓰러질 때만 줄어듦)
  if (!Capture.enabled(room) && !g.tiebreak && !g.lootWindow) for (const b of w.bases) if (!g.elim[b.id]) g.snowmen[b.id] = Math.max(0, g.snowmen[b.id] - rate * dt);
  finishStep(room);
}

// ---------------------------------------------------------- 화면으로 보내는 것
const FLAG = { dead: 1, stun: 2, slow: 4, burn: 8, invuln: 16, loot: 32, freeze: 2048, knock: 4096 };
function flagsOf(s, t) {
  let f = 0;
  if (s.dead) f |= FLAG.dead;
  if (s.loot) f |= FLAG.loot;
  if (t < s.stunUntil) f |= FLAG.stun;
  if (!s.dead && t < s.freezeUntil) f |= FLAG.freeze;
  if (t < s.slowUntil) f |= FLAG.slow;
  if (s.burn) f |= FLAG.burn;
  if (t < s.invulnUntil) f |= FLAG.invuln;
  if (s.knock) f |= FLAG.knock;
  return f;
}
function speedMult(s, t) { return t < (s.slowUntil || 0) ? 1 - (s.slowPct || 0) / 100 : 1; }
function frozen(s, t) { return !!(s.dead || t < (s.stunUntil || 0) || t < (s.freezeUntil || 0)); }

function snapExtra(room, viewerId) {
  const g = room.game, t = now();
  const side = sideOf(room, viewerId);
  const members = {};
  for (const [uid, player] of room.players) {
    const id = sideOf(room, uid), pos = g.pos.get(uid);
    if (!id || !pos) continue;
    const canRevive = !g.tiebreak && (Capture.enabled(room) || g.snowmen[id] > 0);
    (members[id] ||= []).push([uid, elimOf(room, uid) || ((pos.dead || !player.connected) && !canRevive) ? 2 : pos.dead || !player.connected ? 1 : 0]);
  }
  const out = { b: (g.balls || []).map(b => [b.id, Math.round(b.x * 10) / 10, Math.round(b.y * 10) / 10, b.type, +b.dx.toFixed(3), +b.dy.toFixed(3), Math.round(b.sp), Math.round(b.left), b.owner, b.rage ? 1 : 0]), fx: (g.fxOut || []).filter(f => f.k === 'intrusion' ? f.side === side : ['cargo', 'lootstart', 'lootcancel', 'recovered'].includes(f.k) ? f.v === viewerId : true).map(f => f.k === 'loot' && f.to !== side ? { ...f, amt: undefined } : f), el: Object.keys(g.elim || {}),
    lt: Object.entries(g.lootable || {}).map(([id, l]) => {
      const s = g.pos.get(viewerId);
      const visible = s && g.combatH?.insideHQ(viewerId, l.base);
      return [id, l.x, l.y, l.looted || l.outstanding || (g.lootWindow && !g.elim[id]) || (room.tutorial && !g.tutorialBotDown) ? 1 : 0, null, visible && t < l.openUntil ? 0 : null];
    }), members, boss: g.boss ? { ...g.boss, staggered: t < (g.bossMove?.staggerUntil || 0) } : null, tb: g.tiebreak ? g.tiebreak.sides : null, lw: g.lootWindow ? 1 : 0 };
  if (g.dummies?.size) out.dummies = [...g.dummies.values()].map(({ knock, ...dummy }) => dummy);
  out.alarms = Object.entries(g.alarms || {}).filter(([id]) => g.lootable[id]?.outstanding > 0).map(([side, a]) => ({ side, notice: t < a.until, siren: a.siren && t >= a.at, light: t >= a.at }));
  const s = g.pos.get(viewerId);
  if (s && g.phase === 'battle') {
    const inv = g.inv.get(viewerId);
    out.me = { hp: Math.round(s.hp), hpRatio: s.hp / maxHp(room, viewerId), max: maxHp(room, viewerId), ult: Math.floor(s.ult), ultMax: room.cfg.combat.ultChargeNeeded, dead: !!s.dead, frozen: !s.dead && t < s.freezeUntil, noRevive: g.snowmen[side] <= 0, respawnIn: s.dead && isFinite(s.respawnAt) ? Math.max(0, s.respawnAt - t) : null, elim: elimOf(room, viewerId), slow: speedMult(s, t), ammo: inv ? inv.ammo : {}, k: s.kills, d: s.deaths, cargo: s.cargo?.amount || 0,
      loot: lootView(room, s) };
  }
  return out;
}
/** 스냅샷을 보내기 직전에 한 번: 이번에 생긴 효과 목록을 확정하고 비움 */
function flushFx(room) { const g = room.game; g.fxOut = g.fx || []; g.fx = []; }

/**
 * 전투가 끝났을 때 결과
 * 미배송 약탈금은 돌려준 뒤, 실시간 점수와 같은 규칙으로 순위와 승점을 확정한다.
 */
function result(room) {
  const g = room.game, cfg = room.cfg;
  if (g.roundResult?.round === g.round) return g.roundResult;
  if (Capture.enabled(room)) {
    const rows = Capture.rows(room,true);
    const leaders = rows.filter(r => r.points === rows[0]?.points);
    const winners = leaders.map(r => r.id);
    g.scoreSum ||= {};
    for (const [i, r] of rows.entries()) {
      r.place = i && rows[i-1].points === r.points ? rows[i-1].place : i + 1;
      r.win = winners.includes(r.id); r.pts = r.points;
      r.total = g.points[r.id] = (g.points[r.id] || 0) + r.pts;
    }
    return g.roundResult = { round:g.round, simple:'capture', ranking:rows, winners, winner:winners.length === 1 ? winners[0] : null, draw:leaders.length > 1, tiebreak:!!g.tiebreak };
  }
  settleGroundCargo(room);
  for (const s of g.pos.values()) returnCargo(room, s);
  const scores = new Map(Scoring.sides(room).map(row => [row.id, row]));
  const rows = g.world.bases.map(b => {
    const us = sideUids(room, b.id);
    const score = scores.get(b.id), v = Eco.vaultOf(room, b.id);
    const nextInterest = g.round < room.settings.rounds && Number(cfg.carry.vault) ? Math.floor((v.gold || 0) * Eco.interestPct(cfg, v) / 100) : 0;
    return { ...score, nextInterest, name: b.name, color: b.color, hp: +((g.snowmenBeforeDuel || g.snowmen)[b.id] || 0).toFixed(1), elim: !!g.elim?.[b.id],
      kills: us.reduce((a, u) => a + Eco.statOf(room, u).kills, 0), looted: g.lootable[b.id] ? !!g.lootable[b.id].looted : false };
  });
  const survivors = g.battleWinner !== undefined ? new Set(g.battleWinner ? [g.battleWinner] : []) : g.tiebreak && new Set(g.tiebreak.sides.filter(id => !g.elim[id]));
  const rankGroup = r => !survivors || survivors.has(r.id) ? 0 : g.tiebreak && !g.tiebreak.sides.includes(r.id) ? 2 : 1;
  rows.sort((a, b) => rankGroup(a) - rankGroup(b) || b.score - a.score);
  const winners = rows.filter(r => survivors ? survivors.has(r.id) : r.score === rows[0]?.score).map(r => r.id);
  const draw = winners.length > 1;
  // 공동 순위
  rows.forEach((r, i) => { const prev = rows[i - 1]; r.place = survivors?.has(r.id) ? 1 : prev && rankGroup(prev) === rankGroup(r) && prev.score === r.score ? prev.place : i + 1; });
  // 보상과 승점
  const rw = cfg.reward;
  if (!g.points) g.points = {};
  if (!g.scoreSum) g.scoreSum = {};
  const survivalSides = survivalOn(room) ? [...g.survivalSides] : [];
  const lastMelt = Math.max(...survivalSides.map(id => g.meltTick[id] ?? Infinity));
  const longest = survivalSides.filter(id => (g.meltTick[id] ?? Infinity) === lastMelt);
  const survivalBonus = longest.length === 1 ? longest[0] : g.tiebreak && longest.includes(g.battleWinner) ? g.battleWinner : null;
  for (const r of rows) {
    const win = winners.includes(r.id);
    r.win = win;
    r.survivalBonus = r.id === survivalBonus ? 1 : 0;
    r.pts = Scoring.victoryPoints(r.score) + r.survivalBonus;
    g.scoreSum[r.id] = (g.scoreSum[r.id] || 0) + r.score;
    g.points[r.id] = (g.points[r.id] || 0) + r.pts;
    if (!g.wins) g.wins = {};
    if (win) g.wins[r.id] = (g.wins[r.id] || 0) + 1;
    if (!g.hpSum) g.hpSum = {};
    g.hpSum[r.id] = +((g.hpSum[r.id] || 0) + r.hp).toFixed(1);
    r.support = g.round < room.settings.rounds ? (Number(rw[`support${r.place}`]) || 0) : 0;
    r.total = g.points[r.id];
  }
  const players = playerRows(room, false);
  const alive = players.filter(p => !p.left);
  const mvp = alive.length ? alive.reduce((a, b) => (b.score > a.score ? b : a)) : null;
  const worst = alive.length >= 2 ? alive.filter(p => p !== mvp).at(-1) : null;
  if (mvp) { mvp.mvp = true; if (!g.mvps) g.mvps = []; g.mvps.push({ round: g.round, uid: mvp.uid, name: mvp.name, color: mvp.color, score: mvp.score }); }
  if (worst && worst !== mvp) worst.worst = true;
  for (const p of alive) {
    if (p.mvp) continue;
    if (p.throws >= 5 && p.acc <= 20) p.roundTitle = '허공의 저격수';
    else if (p.deaths >= 3 && p.deaths > p.kills) p.roundTitle = '부활 단골손님';
    else if (p.worst && p.score <= 0) p.roundTitle = '눈밭 산책 전문가';
    else if (p.worst) p.roundTitle = '다음 라운드의 복병';
  }
  return g.roundResult = { round: g.round, ranking: rows, victoryStep: Scoring.victoryStep(), scoreFields: Scoring.enabledFields(cfg.score), winners, winner: draw ? null : winners[0] || null, draw, tiebreak: !!g.tiebreak, players,
    mvp: mvp ? mvp.uid : null, worst: worst && worst !== mvp ? worst.uid : null };
}

/** 개인 기록 줄 (total=true 면 게임 전체 누적) */
function playerRows(room, total) {
  const g = room.game, H = g.combatH;
  const ids = new Set([...room.players.keys(), ...(g.tstats ? g.tstats.keys() : [])]);
  const out = [];
  for (const uid of ids) {
    const p = room.players.get(uid), st = Eco.statOf(room, uid, total), inv = g.inv.get(uid);
    const name = p ? p.username : (g.names && g.names[uid]) || '?';
    out.push({ uid, name, side: p ? H.baseIdOf(uid) : (g.sideOfLeft && g.sideOfLeft[uid]) || null, color: g.colors[uid] || '#ccc', left: !p,
      kills: st.kills, deaths: st.deaths, dug: st.dug, sold: st.sold, loot: st.loot, reward: st.reward, killGold: st.killGold, lootN: st.lootN,
      earned: Scoring.income(st, true), gold: inv ? inv.gold : 0, level: Eco.peak(inv),
      dmg: Math.round(st.dmg), taken: Math.round(st.taken), smDmg: +st.smDmg.toFixed(1), smHeal: +st.smHeal.toFixed(1),
      throws: st.throws, hits: st.hits, acc: st.throws ? Math.round(st.hits / st.throws * 100) : 0,
      tackles: st.tackles, trapHits: st.trapHits, digValue: st.digValue, interest: st.interest, score: Capture.enabled(room) ? g.capture.deliveries.get(uid) || 0 : scoreOf(room, st) });
  }
  return out.sort((a, b) => b.score - a.score || b.kills - a.kills);
}
/** 기여도 점수: 준 피해, 처치, 눈사람 피해·회복, 번 골드, 금고 털기 - 사망 (가중치는 어드민 '기여도 점수') */
function scoreOf(room, st) {
  return Scoring.totalOf(Scoring.contribution(st, room.cfg.score));
}

/** 마지막 라운드 뒤 최종 순위: 누적 승점 → 라운드 총점 */
function finalStandings(room) {
  const g = room.game;
  const players = playerRows(room, true);
  const sides = g.world.bases.map(b => {
    const mine = players.filter(p => p.side === b.id);
    const breakdown = {};
    for (const round of g.results || []) for (const [k, value] of Object.entries(round.ranking.find(row => row.id === b.id)?.breakdown || {})) breakdown[k] = (breakdown[k] || 0) + value;
    return { id: b.id, name: b.name, color: b.color, points: (g.points || {})[b.id] || 0, score: g.scoreSum?.[b.id] || 0, breakdown,
      rounds: (g.results || []).map(r => ({ round: r.round, pts: r.ranking.find(row => row.id === b.id)?.pts ?? 0 })), wins: (g.wins || {})[b.id] || 0, hpSum: (g.hpSum || {})[b.id] || 0,
      kills: mine.reduce((a, p) => a + p.kills, 0), earned: mine.reduce((a, p) => a + p.earned, 0), gold: mine.reduce((a, p) => a + p.gold, 0) + ((g.vaults || {})[b.id] ? g.vaults[b.id].gold : 0) };
  });
  if (Capture.enabled(room)) for (const row of sides) row.tree = g.results?.at(-1)?.ranking.find(r=>r.id===row.id)?.tree;
  sides.sort((a, b) => b.points - a.points || b.score - a.score);
  sides.forEach((s, i) => { const p = sides[i - 1]; s.place = p?.points === s.points && p.score === s.score ? p.place : i + 1; });
  const top = players.filter(p => !p.left);
  const mvp = top.length ? top.reduce((a, b) => (b.score > a.score ? b : a)) : null;
  return { sides, players, simple: Capture.enabled(room) ? 'capture' : null, scoreFields: Scoring.enabledFields(room.cfg.score), rounds: g.round, mvp: mvp ? mvp.uid : null, roundMvps: g.mvps || [] };
}

module.exports = { maxHp, start, startDuel, stop, beginStep, tick, throwBall, chargeStart, ultimate, snapExtra, flushFx, result, flagsOf, speedMult, frozen, elimOf, sideOf, FLAG, damage, kill, advanceKnock,
  lootStart, lootCancel, lootTake, battleDeadline, finalStandings, playerRows, spawnBoss, hitBoss, practiceDummy, returnCargo, syncKeepers, keeperView, hireKeeper, survivalOn };
