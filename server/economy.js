/**
 * economy.js — 3단계: 채집물 드롭, 가방, 판매, 상점(캐릭터 강화·삽), 동전 뽑기, 금고(자금 관리)
 * ---------------------------------------------------------------
 * - 모든 수치는 room.cfg (방이 만들어질 때 복사한 어드민 수치)에서 읽습니다.
 * - 골드와 가방은 서버만 바꿉니다. 화면은 game:me 로 받은 값을 보여 주기만 합니다.
 * - 가방 무게, 태클, 가방 털기 규칙은 아직 정하지 않아서 빠져 있습니다.
 */

const rand = () => Math.random();

function gradeRows(cfg) { return cfg.tables.grades || []; }
function gradeOf(cfg, id) { return gradeRows(cfg).find(g => g.id === id) || gradeRows(cfg)[0] || { id: 'common', name: '일반', priceMult: 1, color: '#ccc', glow: 0 }; }

function pickWeighted(list, wkey) {
  const total = list.reduce((a, r) => a + Math.max(0, Number(r[wkey]) || 0), 0);
  if (total <= 0) return list[0] || null;
  let x = rand() * total;
  for (const r of list) { x -= Math.max(0, Number(r[wkey]) || 0); if (x < 0) return r; }
  return list[list.length - 1];
}

/** 눈더미 하나를 다 팠을 때 나오는 것 */
function rollDrop(cfg, marked) {
  const gt = cfg.gather, junk = cfg.tables.junk || [];
  const pickKind = (kind) => { const l = junk.filter(j => j.kind === kind); return l.length ? l[Math.floor(rand() * l.length)] : null; };
  const empty = () => { const e = pickKind('empty'); return { kind: 'empty', id: e ? e.id : 'snow', name: e ? e.name : '그냥 눈' }; };
  const collectible = () => {
    const it = pickWeighted(cfg.tables.items || [], 'spawnWeight'); if (!it) return empty();
    const gr = pickWeighted(gradeRows(cfg), 'dropRate') || gradeOf(cfg);
    return { kind: 'item', id: it.id, grade: gr.id, name: it.name };
  };
  if (!marked) return rand() * 100 < gt.hiddenItemChance ? collectible() : empty();
  let r = rand() * 100;
  if ((r -= gt.emptyChance) < 0) return empty();
  if ((r -= gt.junkChance) < 0) { const j = pickKind('junk'); return j ? { kind: 'junk', id: j.id, name: j.name } : empty(); }
  if ((r -= gt.weirdChance) < 0) { const j = pickKind('weird'); return j ? { kind: 'weird', id: j.id, name: j.name } : empty(); }
  return collectible();
}

// ---------------------------------------------------------- 플레이어 지갑/가방
function defaultShovel(cfg) {
  const rows = cfg.tables.shovels || [];
  return (rows.find(r => Number(r.price) === 0) || rows[0] || { id: 'shovel_common' }).id;
}
function newInv(cfg) {
  const sh = defaultShovel(cfg);
  return { gold: Math.round(cfg.reward.startGold || 0), bag: [], shovels: [sh], shovel: sh, level: 1, flip: null, earned: 0, ammo: {} };
}
function invOf(room, uid) {
  const g = room.game;
  if (!g.inv) g.inv = new Map();
  let inv = g.inv.get(uid);
  if (!inv) { inv = newInv(room.cfg); g.inv.set(uid, inv); }
  if (!inv.ammo) inv.ammo = {};
  return inv;
}
function shovelOf(cfg, inv) {
  const rows = cfg.tables.shovels || [];
  return rows.find(r => r.id === inv.shovel) || rows[0] || { id: 'shovel_common', name: '삽', grade: 'common', digSec: 2 };
}
function digSecOf(cfg, inv) { return Math.max(0.2, Number(shovelOf(cfg, inv).digSec) || 2); }

function bagCount(inv) { return inv.bag.reduce((a, b) => a + b.n, 0); }
function bagCap(cfg) { return Math.max(1, Number(cfg.bag && cfg.bag.capacity) || 20); }
function bagKey(e) { return e.kind === 'item' ? `${e.id}|${e.grade}` : e.id; }
function addToBag(inv, drop) {
  if (drop.kind === 'empty') return false;
  const key = bagKey(drop);
  const ex = inv.bag.find(b => b.key === key);
  if (ex) ex.n += 1; else inv.bag.push({ key, kind: drop.kind, id: drop.id, grade: drop.grade || null, n: 1 });
  return true;
}

/** 팔 때 한 개 값 (판매가 범위가 있는 이상한 아이템은 팔 때마다 정함) */
function unitPrice(cfg, e, roll) {
  if (e.kind === 'item') {
    const it = (cfg.tables.items || []).find(r => r.id === e.id);
    return Math.round((it ? Number(it.basePrice) : 0) * (Number(gradeOf(cfg, e.grade).priceMult) || 1));
  }
  const j = (cfg.tables.junk || []).find(r => r.id === e.id);
  if (!j) return 0;
  const lo = Number(j.price) || 0, hi = Number(j.priceMax) || 0;
  if (hi > lo) return roll ? Math.round(lo + rand() * (hi - lo)) : null;   // null = 팔아 봐야 앎
  return lo;
}
function junkEffect(cfg, id) { const j = (cfg.tables.junk || []).find(r => r.id === id); return j ? String(j.effect || '') : ''; }

// ---------------------------------------------------------- 상점 동작
const josa = (w, a, b) => { const c = String(w).charCodeAt(String(w).length - 1); return w + (c >= 0xAC00 && c <= 0xD7A3 && (c - 0xAC00) % 28 ? a : b); };
const ok = (extra) => ({ ok: true, ...(extra || {}) });
const no = (error) => ({ ok: false, error });

function sell(room, uid, p) {
  const cfg = room.cfg, inv = invOf(room, uid);
  const list = p.all ? inv.bag.filter(b => junkEffect(cfg, b.id) !== 'coupon') : inv.bag.filter(b => b.key === String(p.key));
  if (!list.length) return no('팔 물건이 없어요');
  let total = 0, count = 0;
  for (const e of list) {
    if (junkEffect(cfg, e.id) === 'coupon') return no('행운 쿠폰은 팔 수 없어요. 뽑기에서 써 보세요');
    const n = p.all ? e.n : Math.max(1, Math.min(e.n, Math.floor(Number(p.n) || 1)));
    for (let k = 0; k < n; k++) total += unitPrice(cfg, e, true);
    e.n -= n; count += n;
  }
  inv.bag = inv.bag.filter(b => b.n > 0);
  inv.gold += total; inv.earned += total;
  addStat(room, uid, 'sold', total);
  return ok({ gold: total, count, msg: `${count}개를 팔아 ${total}G를 받았어요` });
}

function buyUpgrade(room, uid) {
  const cfg = room.cfg, inv = invOf(room, uid);
  const rows = [...(cfg.tables.upgrades || [])].sort((a, b) => a.level - b.level);
  const next = rows.find(r => Number(r.level) === inv.level + 1);
  if (!next) return no('이미 최고 단계예요');
  const price = Number(next.price) || 0;
  if (inv.gold < price) return no(`골드가 부족해요 (${price}G 필요)`);
  inv.gold -= price; inv.level = Number(next.level);
  return ok({ msg: `캐릭터 강화 ${inv.level}단계! 위력 ×${powerOf(cfg, inv.level).toFixed(2)}` });
}
function powerOf(cfg, level) { return Math.pow(Number(cfg.combat.upgradeMultiplier) || 1.25, Math.max(0, level - 1)); }

/** 눈덩이 사기: 한 번에 표의 '개수'만큼 들어옴 */
function buyAmmo(room, uid, p) {
  const cfg = room.cfg, inv = invOf(room, uid);
  const row = (cfg.tables.snowballs || []).find(r => r.id === String(p.id));
  if (!row) return no('없는 눈덩이예요');
  const price = Number(row.price) || 0;
  if (!price) return no(`${josa(row.name, '은', '는')} 무한이에요`);
  if (inv.gold < price) return no(`골드가 부족해요 (${price}G 필요)`);
  const n = Math.max(1, Math.floor(Number(row.ammo) || 1));
  inv.gold -= price; inv.ammo[row.id] = (inv.ammo[row.id] || 0) + n;
  return ok({ msg: `${row.name} ${n}개를 샀어요` });
}

function buyShovel(room, uid, p) {
  const cfg = room.cfg, inv = invOf(room, uid);
  const row = (cfg.tables.shovels || []).find(r => r.id === String(p.id));
  if (!row) return no('없는 삽이에요');
  if (inv.shovels.includes(row.id)) { inv.shovel = row.id; return ok({ msg: `${josa(row.name, '을', '를')} 들었어요` }); }
  const price = Number(row.price) || 0;
  if (inv.gold < price) return no(`골드가 부족해요 (${price}G 필요)`);
  inv.gold -= price; inv.shovels.push(row.id); inv.shovel = row.id;
  return ok({ msg: `${josa(row.name, '을', '를')} 샀어요` });
}

// ---------------------------------------------------------- 동전 뒤집기
function flipStart(room, uid, p) {
  const cfg = room.cfg, cf = cfg.coinflip, inv = invOf(room, uid);
  if (inv.flip) return no('진행 중인 뽑기가 있어요');
  if (p.coupon) {
    const c = inv.bag.find(b => junkEffect(cfg, b.id) === 'coupon' && b.n > 0);
    if (!c) return no('행운 쿠폰이 없어요');
    c.n -= 1; inv.bag = inv.bag.filter(b => b.n > 0);
    inv.flip = { stake: 0, pot: Math.round(cf.couponStake), streak: 0, coupon: true };
    return ok();
  }
  const stake = Math.floor(Number(p.stake) || 0);
  if (stake < cf.minBet) return no(`판돈은 최소 ${cf.minBet}G예요`);
  if (stake > inv.gold) return no('가진 골드보다 많이 걸 수 없어요');
  inv.gold -= stake;
  inv.flip = { stake, pot: stake, streak: 0, coupon: false };
  return ok();
}
function flipGuess(room, uid, p) {
  const cf = room.cfg.coinflip, inv = invOf(room, uid);
  const f = inv.flip; if (!f) return no('먼저 판돈을 거세요');
  const side = p.side === 'back' ? 'back' : 'front';
  const win = rand() * 100 < cf.winChance;
  const result = win ? side : (side === 'front' ? 'back' : 'front');
  if (!win) { inv.flip = null; return ok({ win, result, pot: 0, streak: f.streak, lost: f.pot }); }
  f.streak += 1; f.pot = Math.round(f.pot * cf.multiplier);
  if (f.streak >= cf.maxStreak) { const got = f.pot; inv.gold += got; inv.flip = null; return ok({ win, result, pot: got, streak: f.streak, auto: true }); }
  return ok({ win, result, pot: f.pot, streak: f.streak });
}
function flipCash(room, uid) {
  const inv = invOf(room, uid); const f = inv.flip;
  if (!f) return no('받을 판돈이 없어요');
  inv.gold += f.pot; inv.flip = null;
  return ok({ got: f.pot, msg: `${f.pot}G를 받았어요` });
}
/** 준비 단계가 끝날 때 멈추지 않은 뽑기는 자동으로 받기 */
function settleFlips(room) {
  if (!room.game || !room.game.inv) return;
  for (const inv of room.game.inv.values()) if (inv.flip) { inv.gold += inv.flip.pot; inv.flip = null; }
}

// ---------------------------------------------------------- 금고 (자금 관리)
function vaultIdOf(room, uid) { const p = room.players.get(uid); return room.settings.mode === 'team' ? p && p.team : 'p' + uid; }
function vaultOf(room, id) {
  const g = room.game; if (!g.vaults) g.vaults = {};
  if (!g.vaults[id]) g.vaults[id] = { gold: 0, log: [], pending: 0 };
  return g.vaults[id];
}
function vaultLog(v, text) { v.log.unshift({ at: Date.now(), text }); if (v.log.length > 12) v.log.length = 12; }

function deposit(room, uid, p) {
  const inv = invOf(room, uid), pl = room.players.get(uid);
  const amt = p.all ? inv.gold : Math.floor(Number(p.amount) || 0);
  if (amt <= 0) return no('넣을 금액을 적어 주세요');
  if (amt > inv.gold) return no('가진 골드보다 많이 넣을 수 없어요');
  const v = vaultOf(room, vaultIdOf(room, uid));
  inv.gold -= amt; v.gold += amt;
  vaultLog(v, `${pl.username} 님이 ${amt}G 넣음`);
  return ok({ msg: `금고에 ${amt}G를 넣었어요` });
}
function withdraw(room, uid, p, done) {
  const inv = invOf(room, uid), pl = room.players.get(uid);
  const v = vaultOf(room, vaultIdOf(room, uid));
  const amt = p.all ? v.gold - v.pending : Math.floor(Number(p.amount) || 0);
  if (amt <= 0) return no('꺼낼 금액을 적어 주세요');
  if (amt > v.gold - v.pending) return no('금고에 그만큼 없어요');
  const delay = Number(room.cfg.vault.withdrawDelaySec) || 0;
  const finish = () => {
    v.pending -= amt;
    if (!room.game || v.gold < amt) return;
    v.gold -= amt; inv.gold += amt;
    vaultLog(v, `${pl.username} 님이 ${amt}G 꺼냄`);
    if (done) done();
  };
  v.pending += amt;
  if (delay > 0) { setTimeout(finish, delay * 1000); return ok({ msg: `${delay}초 뒤에 ${amt}G가 들어와요` }); }
  finish();
  return ok({ msg: `금고에서 ${amt}G를 꺼냈어요` });
}

// ---------------------------------------------------------- 5단계: 기록 · 보상 분배 · 라운드 사이 이어가기
const STAT_KEYS = ['kills', 'deaths', 'dug', 'sold', 'loot', 'reward'];
function blankStat() { const o = {}; STAT_KEYS.forEach(k => { o[k] = 0; }); return o; }
/** 이번 라운드(rstats)와 게임 전체(tstats) 기록에 더하기 */
function addStat(room, uid, key, n = 1) {
  const g = room.game; if (!g || uid == null) return;
  if (!g.rstats) g.rstats = new Map();
  if (!g.tstats) g.tstats = new Map();
  for (const m of [g.rstats, g.tstats]) { if (!m.has(uid)) m.set(uid, blankStat()); m.get(uid)[key] += n; }
}
function statOf(room, uid, total) { const m = total ? room.game.tstats : room.game.rstats; return (m && m.get(uid)) || blankStat(); }
/** 같은 편 사람들에게 골드 나눠 주기. 나머지는 first 에게. 받은 사람 목록을 돌려줌 */
function payShare(room, uids, total, statKey, first) {
  total = Math.max(0, Math.round(Number(total) || 0));
  if (!uids.length || !total) return [];
  const each = Math.floor(total / uids.length); let rest = total - each * uids.length;
  for (const uid of uids) {
    let amt = each; if (rest > 0 && (uid === first || first == null)) { amt += rest; rest = 0; }
    const inv = invOf(room, uid); inv.gold += amt; inv.earned += amt;
    addStat(room, uid, statKey, amt);
  }
  return uids;
}
/** 다음 라운드가 시작될 때: 어드민 '라운드 사이 이어가기' 설정대로 정리 */
function carryOver(room) {
  const cfg = room.cfg, c = cfg.carry || {}, g = room.game;
  for (const [uid, inv] of g.inv) {
    const fresh = newInv(cfg);
    if (!Number(c.gold)) { inv.gold = fresh.gold; }
    if (!Number(c.upgrade)) inv.level = 1;
    if (!Number(c.shovel)) { inv.shovels = fresh.shovels; inv.shovel = fresh.shovel; }
    if (!Number(c.bag)) inv.bag = [];
    if (!Number(c.ammo)) inv.ammo = {};
    inv.flip = null;
  }
  if (!Number(c.vault)) g.vaults = {};
}

// ---------------------------------------------------------- 화면에 보낼 내 정보
function meView(room, uid) {
  const cfg = room.cfg, inv = invOf(room, uid);
  const vid = vaultIdOf(room, uid), v = vaultOf(room, vid);
  const mates = room.settings.mode === 'team'
    ? [...room.players.values()].filter(p => p.team === vid).map(p => ({ name: p.username, gold: invOf(room, p.userId).gold, me: p.userId === uid }))
    : [];
  return {
    gold: inv.gold, earned: inv.earned, bagCap: bagCap(cfg),
    bag: inv.bag.map(b => ({ ...b, price: unitPrice(cfg, b, false), coupon: junkEffect(cfg, b.id) === 'coupon' })),
    shovel: inv.shovel, shovels: inv.shovels, digSec: digSecOf(cfg, inv),
    level: inv.level, power: +powerOf(cfg, inv.level).toFixed(3),
    flip: inv.flip, ammo: inv.ammo,
    vault: { gold: v.gold, pending: v.pending, log: v.log, team: room.settings.mode === 'team' },
    mates
  };
}

module.exports = {
  rollDrop, newInv, bagCount, bagCap, invOf, shovelOf, digSecOf, addToBag, gradeOf, powerOf,
  sell, buyUpgrade, buyShovel, buyAmmo, flipStart, flipGuess, flipCash, settleFlips, deposit, withdraw, meView,
  addStat, statOf, payShare, carryOver, vaultOf, vaultLog, blankStat
};
