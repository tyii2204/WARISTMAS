/**
 * economy.js — 3단계: 채집물 드롭, 가방, 판매, 상점(캐릭터 강화·삽), 동전 뽑기, 금고(자금 관리)
 * ---------------------------------------------------------------
 * - 모든 수치는 room.cfg (방이 만들어질 때 복사한 어드민 수치)에서 읽습니다.
 * - 골드와 가방은 서버만 바꿉니다. 화면은 game:me 로 받은 값을 보여 주기만 합니다.
 * - 강화·삽은 1~10단계. 삽은 강화할 때마다 행운이나 속도를 1단계 올리고, 10단계가 된 쪽만 엔젤.
 * - 가방 무게로 걸음이 느려지고, 못 판 물건은 채집 끝에 일부 사라짐. 남은 골드는 라운드 끝에 금고로, 금고엔 이자.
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

/** 눈더미 하나를 다 팠을 때 나오는 것. luck = 삽 행운 효과(%) */
function rollDrop(cfg, luck = 0) {
  const gt = cfg.gather, junk = cfg.tables.junk || [];
  const L = Math.max(0, Number(luck) || 0) / 100, cut = 1 - Math.min(0.9, L);
  const pickKind = (kind) => { const l = junk.filter(j => j.kind === kind); return l.length ? l[Math.floor(rand() * l.length)] : null; };
  const empty = () => { const e = pickKind('empty'); return { kind: 'empty', id: e ? e.id : 'snow', name: e ? e.name : '그냥 눈' }; };
  const collectible = () => {
    // 행운: 비싼 물건과 높은 등급의 가중치를 올림
    const items = [...(cfg.tables.items || [])].sort((a, b) => (Number(a.basePrice) || 0) - (Number(b.basePrice) || 0));
    const n = Math.max(1, items.length - 1);
    const it = pickWeighted(items.map((r, i) => ({ ...r, _w: (Number(r.spawnWeight) || 0) * (1 + L * 2 * i / n) })), '_w');
    if (!it) return empty();
    const gr = pickWeighted(gradeRows(cfg).map((g, i) => ({ ...g, _w: (Number(g.dropRate) || 0) * (1 + L * 1.5 * i) })), '_w') || gradeOf(cfg);
    return { kind: 'item', id: it.id, grade: gr.id, name: it.name };
  };
  let r = rand() * 100;
  if ((r -= (Number(gt.emptyChance) || 0) * cut) < 0) return empty();
  if ((r -= (Number(gt.junkChance) || 0) * cut) < 0) { const j = pickKind('junk'); return j ? { kind: 'junk', id: j.id, name: j.name } : empty(); }
  if ((r -= Number(gt.weirdChance) || 0) < 0) { const j = pickKind('weird'); return j ? { kind: 'weird', id: j.id, name: j.name } : empty(); }
  return collectible();
}

// ---------------------------------------------------------- 플레이어 지갑/가방
const MAX_LV = 10;
function newInv(cfg) {
  return { gold: Math.round(cfg.reward.startGold || 0), bag: [], level: 1, shovelLv: 1, luck: 1, speed: 1, traps: {}, flip: null, earned: 0, ammo: {} };
}
function invOf(room, uid) {
  const g = room.game;
  if (!g.inv) g.inv = new Map();
  let inv = g.inv.get(uid);
  if (!inv) { inv = newInv(room.cfg); g.inv.set(uid, inv); }
  if (!inv.ammo) inv.ammo = {};
  if (!inv.traps) inv.traps = {};
  return inv;
}
function lvRow(rows, lv) { return (rows || []).find(r => Number(r.level) === lv) || null; }
function enchantRow(cfg, lv) { return lvRow(cfg.tables.enchants, lv) || { luck: 0, speed: 0 }; }
function luckOf(cfg, inv) { return Number(enchantRow(cfg, inv.luck).luck) || 0; }
function speedPctOf(cfg, inv) { return Math.min(90, Number(enchantRow(cfg, inv.speed).speed) || 0); }
function digSecOf(cfg, inv) {
  const row = lvRow(cfg.tables.shovels, inv.shovelLv) || (cfg.tables.shovels || [])[0] || { digSec: 2 };
  return Math.max(0.2, +((Number(row.digSec) || 2) * (1 - speedPctOf(cfg, inv) / 100)).toFixed(2));
}

function bagCount(inv) { return inv.bag.reduce((a, b) => a + b.n, 0); }
function bagCap(cfg) { return Math.max(1, Number(cfg.bag && cfg.bag.capacity) || 20); }
function bagKey(e) { return e.kind === 'item' ? `${e.id}|${e.grade}` : e.id; }
function itemWeight(cfg, e) {
  const t = e.kind === 'item' ? cfg.tables.items : cfg.tables.junk;
  const r = (t || []).find(x => x.id === e.id);
  return Math.max(0, Number(r && r.weight) || 0);
}
function bagWeight(cfg, inv) { return inv.bag.reduce((a, b) => a + itemWeight(cfg, b) * b.n, 0); }
const TIERS = [['light', '가벼움'], ['normal', '보통'], ['heavy', '무거움'], ['over', '과적']];
function weightTier(cfg, w) {
  const b = cfg.bag || {};
  const i = w <= b.lightMax ? 0 : w <= b.normalMax ? 1 : w <= b.heavyMax ? 2 : 3;
  const sp = [b.lightSpeed, b.normalSpeed, b.heavySpeed, b.overSpeed][i];
  return { id: TIERS[i][0], name: TIERS[i][1], speed: Math.max(10, Math.min(100, Number(sp) || 100)) / 100 };
}
function speedOfBag(cfg, inv) { return weightTier(cfg, bagWeight(cfg, inv)).speed; }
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
/** 가방 물건을 다 팔면 약 얼마 (값이 정해지지 않은 물건은 가운데 값) */
function bagValue(cfg, inv) {
  let t = 0;
  for (const e of inv.bag) {
    if (junkEffect(cfg, e.id) === 'coupon') continue;
    let u = unitPrice(cfg, e, false);
    if (u == null) { const j = (cfg.tables.junk || []).find(r => r.id === e.id) || {}; u = ((Number(j.price) || 0) + (Number(j.priceMax) || 0)) / 2; }
    t += u * e.n;
  }
  return Math.round(t);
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
  if (inv.level >= MAX_LV) return no('이미 엔젤(10단계)이에요');
  const next = lvRow(cfg.tables.upgrades, inv.level + 1);
  if (!next) return no('다음 단계가 표에 없어요');
  const price = Number(next.price) || 0;
  if (inv.gold < price) return no(`골드가 부족해요 (${price}G 필요)`);
  inv.gold -= price; inv.level += 1;
  return ok({ msg: inv.level >= MAX_LV ? `엔젤 달성! 위력 ×${powerOf(cfg, inv.level).toFixed(2)}` : `캐릭터 강화 ${inv.level}단계! 위력 ×${powerOf(cfg, inv.level).toFixed(2)}` });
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

/** 삽 강화: 한 단계 올리면서 행운이나 속도 중 하나를 1단계 올림 */
function buyShovel(room, uid, p) {
  const cfg = room.cfg, inv = invOf(room, uid);
  const stat = p.stat === 'speed' ? 'speed' : p.stat === 'luck' ? 'luck' : null;
  if (!stat) return no('행운과 속도 중 하나를 골라 주세요');
  if (inv.shovelLv >= MAX_LV) return no('삽이 이미 10단계예요');
  if (inv[stat] >= MAX_LV) return no(`${stat === 'luck' ? '행운' : '속도'}은 이미 엔젤이에요. 다른 쪽을 골라 주세요`);
  const next = lvRow(cfg.tables.shovels, inv.shovelLv + 1);
  if (!next) return no('다음 단계가 표에 없어요');
  const price = Number(next.price) || 0;
  if (inv.gold < price) return no(`골드가 부족해요 (${price}G 필요)`);
  inv.gold -= price; inv.shovelLv += 1; inv[stat] += 1;
  const nm = stat === 'luck' ? '행운' : '속도';
  return ok({ msg: inv[stat] >= MAX_LV ? `삽 ${inv.shovelLv}단계 · ${nm} 엔젤 달성!` : `삽 ${inv.shovelLv}단계 · ${nm} ${inv[stat]}단계` });
}

/** 덫 사기 (소모품 표의 trap_ 줄) */
function trapRows(cfg) { return (cfg.tables.consumables || []).filter(r => String(r.id).startsWith('trap_')); }
function buyTrap(room, uid, p) {
  const cfg = room.cfg, inv = invOf(room, uid);
  const row = trapRows(cfg).find(r => r.id === String(p.id));
  if (!row) return no('없는 덫이에요');
  const price = Number(row.price) || 0;
  if (inv.gold < price) return no(`골드가 부족해요 (${price}G 필요)`);
  inv.gold -= price; inv.traps[row.id] = (inv.traps[row.id] || 0) + 1;
  return ok({ msg: `${josa(row.name, '을', '를')} 샀어요. 채집·전투 시간에 T 키로 깔 수 있어요` });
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
const STAT_KEYS = ['kills', 'deaths', 'dug', 'sold', 'loot', 'reward', 'killGold', 'lootN', 'throws', 'hits', 'dmg', 'taken', 'smDmg', 'smHeal', 'tackles', 'trapHits', 'digValue', 'interest', 'lost'];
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
    if (!Number(c.shovel)) { inv.shovelLv = 1; inv.luck = 1; inv.speed = 1; }
    if (!Number(c.bag)) inv.bag = [];
    if (!Number(c.ammo)) { inv.ammo = {}; inv.traps = {}; }
    inv.flip = null;
  }
  if (!Number(c.vault)) g.vaults = {};
}

/** 채집 시간이 끝날 때: 못 판 물건이 하나마다 0~lossMaxPct% 확률로 사라짐 (행운 쿠폰은 안전) */
function loseUnsold(room) {
  const cfg = room.cfg, max = Math.max(0, Math.min(100, Number(cfg.gather.lossMaxPct) || 0)), out = new Map();
  if (!max) return out;
  for (const [uid, inv] of room.game.inv) {
    const lost = [];
    for (const e of inv.bag) {
      if (junkEffect(cfg, e.id) === 'coupon') continue;
      let k = 0;
      for (let i = 0; i < e.n; i++) if (rand() * 100 < rand() * max) k++;
      if (k) { e.n -= k; lost.push({ id: e.id, kind: e.kind, grade: e.grade, n: k }); addStat(room, uid, 'lost', k); }
    }
    inv.bag = inv.bag.filter(b => b.n > 0);
    if (lost.length) out.set(uid, lost);
  }
  return out;
}
/** 라운드가 끝날 때: 쓰지 않은 골드를 금고로 (팀전은 팀 금고) */
function autoDeposit(room) {
  if (!Number(room.cfg.vault.autoDeposit)) return;
  for (const [uid, inv] of room.game.inv) {
    const pl = room.players.get(uid); if (!pl || inv.gold <= 0) continue;
    const v = vaultOf(room, vaultIdOf(room, uid));
    v.gold += inv.gold; vaultLog(v, `${pl.username} 님 남은 ${inv.gold}G 자동 저금`);
    inv.gold = 0;
  }
}
/** 다음 라운드 시작 때: 금고에 이자. 팀 금고 이자는 기록상 팀원끼리 나눔 */
function applyInterest(room) {
  const pct = Number(room.cfg.vault.interestPct) || 0, g = room.game, out = {};
  if (pct <= 0 || !g.vaults) return out;
  for (const [id, v] of Object.entries(g.vaults)) {
    const add = Math.floor(v.gold * pct / 100); if (add <= 0) continue;
    v.gold += add; vaultLog(v, `이자 ${pct}% +${add}G`); out[id] = add;
    const us = [...room.players.keys()].filter(u => vaultIdOf(room, u) === id);
    us.forEach(u => addStat(room, u, 'interest', Math.round(add / us.length)));
  }
  return out;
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
    bag: inv.bag.map(b => ({ ...b, price: unitPrice(cfg, b, false), w: itemWeight(cfg, b), coupon: junkEffect(cfg, b.id) === 'coupon' })),
    weight: +bagWeight(cfg, inv).toFixed(1), tier: weightTier(cfg, bagWeight(cfg, inv)), bagValue: bagValue(cfg, inv),
    shovelLv: inv.shovelLv, luck: inv.luck, speed: inv.speed, luckPct: luckOf(cfg, inv), speedPct: speedPctOf(cfg, inv), digSec: digSecOf(cfg, inv),
    traps: inv.traps, trapsPlaced: (room.game.traps || []).filter(t => t.owner === uid).length,
    level: inv.level, power: +powerOf(cfg, inv.level).toFixed(3),
    flip: inv.flip, ammo: inv.ammo,
    vault: { gold: v.gold, pending: v.pending, log: v.log, team: room.settings.mode === 'team' },
    mates
  };
}

module.exports = {
  rollDrop, newInv, bagCount, bagCap, invOf, digSecOf, luckOf, addToBag, gradeOf, powerOf, unitPrice, bagWeight, weightTier, speedOfBag, bagValue, trapRows, vaultIdOf,
  sell, buyUpgrade, buyShovel, buyAmmo, buyTrap, loseUnsold, autoDeposit, applyInterest, flipStart, flipGuess, flipCash, settleFlips, deposit, withdraw, meView,
  addStat, statOf, payShare, carryOver, vaultOf, vaultLog, blankStat
};
