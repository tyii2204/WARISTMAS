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
const CHAR_GROWTH = ['move', 'hp', 'stamina', 'carry', 'throw', 'bag'];
const GROWTH = { move: '이동 속도', hp: '최대 체력', stamina: '최대 기력', carry: '운반 힘', throw: '투척 힘', bag: '가방 용량', luck: '행운', speed: '파는 속도', drop: '추가 드롭', interest: '이자', security: '보안' };
const level = (inv, id) => inv?.growth?.[id] || 1;
const bonus = (cfg, inv, id) => (level(inv, id) - 1) * (Number(cfg.growth?.[id]) || 0);
const peak = inv => Math.max(1, ...Object.values(inv?.growth || {}));
function newInv(cfg) {
  return { gold: Math.round(cfg.reward.startGold || 0), bag: [], growth: {}, traps: {}, flip: null, earned: 0, ammo: { basic: 30 } };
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
function luckOf(cfg, inv) { return Number(enchantRow(cfg, level(inv, 'luck')).luck) || 0; }
function speedPctOf(cfg, inv) { return Math.min(90, Number(enchantRow(cfg, level(inv, 'speed')).speed) || 0); }
function digSecOf(cfg, inv) {
  const row = lvRow(cfg.tables.shovels, 1) || { digSec: 2 };
  return Math.max(0.2, +((Number(row.digSec) || 2) * (1 - speedPctOf(cfg, inv) / 100)).toFixed(2));
}

function bagCount(inv) { return inv.bag.reduce((a, b) => a + b.n, 0); }
function bagCap(cfg, inv) { return Math.max(1, Math.floor((Number(cfg.bag?.capacity) || 20) + bonus(cfg, inv, 'bag'))); }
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
function weightForTier(cfg, inv) { return bagWeight(cfg, inv) / (1 + bonus(cfg, inv, 'carry') / 100); }
function speedOfBag(cfg, inv) { return weightTier(cfg, weightForTier(cfg, inv)).speed; }
function addToBag(inv, drop) {
  if (drop.kind === 'empty') return false;
  const key = bagKey(drop);
  const ex = inv.bag.find(b => b.key === key);
  if (ex) ex.n += 1; else inv.bag.push({ key, kind: drop.kind, id: drop.id, grade: drop.grade || null, n: 1 });
  return true;
}

/** Expected and actual sale prices use the same integer amount. */
function unitPrice(cfg, e) {
  if (e.kind === 'item') {
    const it = (cfg.tables.items || []).find(r => r.id === e.id);
    return Math.round((it ? Number(it.basePrice) : 0) * (Number(gradeOf(cfg, e.grade).priceMult) || 1));
  }
  const j = (cfg.tables.junk || []).find(r => r.id === e.id);
  if (!j) return 0;
  const lo = Number(j.price) || 0, hi = Number(j.priceMax) || 0;
  return Math.round(hi > lo ? (lo + hi) / 2 : lo);
}
/** 가방 물건을 다 팔면 약 얼마 (값이 정해지지 않은 물건은 가운데 값) */
function bagValue(cfg, inv) {
  let t = 0;
  for (const e of inv.bag) {
    if (junkEffect(cfg, e.id) === 'coupon') continue;
    t += unitPrice(cfg, e) * e.n;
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
  credit(inv, total, true);
  addStat(room, uid, 'sold', total);
  return ok({ gold: total, count, msg: `${count}개를 팔아 ${total}G를 받았어요` });
}

function buyUpgrade(room, uid, p) {
  const cfg = room.cfg, inv = invOf(room, uid), id = p.stat;
  if (!Object.hasOwn(GROWTH, id)) return no('강화할 분야를 골라 주세요');
  const target = ['interest', 'security'].includes(id) ? vaultOf(room, vaultIdOf(room, uid)) : inv;
  const lv = level(target, id);
  if (p.all === true) {
    if (room.tutorial || !CHAR_GROWTH.includes(id)) return no('캐릭터 강화에서만 최대로 올릴 수 있어요');
    let to = lv, cost = 0;
    while (to < MAX_LV) {
      const row = lvRow(cfg.tables.upgrades, to + 1);
      const price = Number(row?.price);
      if (!Number.isFinite(price) || price < 0 || cost + price > inv.gold) break;
      cost += price; to++;
    }
    if (to === lv || p.to !== to || p.cost !== cost) return no('골드나 단계가 달라졌어요. 강화 금액을 다시 확인해 주세요.');
    inv.gold -= cost; (inv.growth ||= {})[id] = to;
    return ok({ msg: `${GROWTH[id]} ${to}단계 · ${cost.toLocaleString('ko-KR')}G 사용` });
  }
  if (lv >= MAX_LV) return no('이미 엔젤(10단계)이에요');
  const next = lvRow(['luck', 'speed', 'drop'].includes(id) ? cfg.tables.shovels : cfg.tables.upgrades, lv + 1);
  if (!next) return no('다음 단계가 표에 없어요');
  const price = Number(next.price) || 0;
  if (inv.gold < price) return no(`골드가 부족해요 (${price}G 필요)`);
  inv.gold -= price; (target.growth ||= {})[id] = lv + 1;
  return ok({ msg: `${GROWTH[id]} ${lv + 1 === MAX_LV ? '엔젤 달성!' : `${lv + 1}단계`}` });
}
function powerOf(cfg, inv) { return 1 + bonus(cfg, inv, 'throw') / 100; }
function buyCount(inv, p, price) {
  const n = Math.max(0, Math.min(1000, Math.floor(Number(p.n) || 1))), max = price > 0 ? Math.floor(inv.gold / price) : 1000;
  if (p.all === true && price > 0) return Math.max(0, max);
  return p.exact && n > max ? 0 : Math.max(0, Math.min(n, max));
}

/** 기본탄 10개, 특수탄 6개 단위로만 구매 */
function buyAmmo(room, uid, p) {
  const cfg = room.cfg, inv = invOf(room, uid);
  const row = (cfg.tables.snowballs || []).find(r => r.id === String(p.id));
  if (!row) return no('없는 눈덩이예요');
  const price = Number(row.price) || 0;
  const size = row.id === 'basic' ? 10 : 6;
  if (p.ten === true && row.id !== 'basic') return no('특수 눈덩이는 6개 묶음으로만 살 수 있어요');
  const packs = buyCount(inv, p, price);
  if (!packs) return no(`골드가 부족해요 (${price}G 필요)`);
  const n = packs * size;
  inv.gold -= price * packs; inv.ammo[row.id] = (inv.ammo[row.id] || 0) + n;
  return ok({ msg: `${row.name} ${n}개를 샀어요` });
}


/** 덫 사기 (소모품 표의 trap_ 줄) */
function trapRows(cfg) { return (cfg.tables.consumables || []).filter(r => String(r.id).startsWith('trap_')); }
function buyTrap(room, uid, p) {
  const cfg = room.cfg, inv = invOf(room, uid);
  const row = trapRows(cfg).find(r => r.id === String(p.id));
  if (!row) return no('없는 덫이에요');
  const price = Number(row.price) || 0;
  if (p.ten === true && inv.gold < price * 10) return no(`골드가 부족해요 (${price * 10}G 필요)`);
  const n = p.ten === true ? 10 : buyCount(inv, p, price);
  if (!n) return no(`골드가 부족해요 (${price}G 필요)`);
  inv.gold -= price * n; inv.traps[row.id] = (inv.traps[row.id] || 0) + n;
  return ok({ msg: `${row.name} ${n}개를 샀어요` });
}

// ---------------------------------------------------------- 동전 뒤집기
function flipStart(room, uid, p) {
  const cfg = room.cfg, cf = cfg.coinflip, inv = invOf(room, uid);
  if (inv.flip) return no('진행 중인 뽑기가 있어요');
  if (p.coupon) {
    const coupons = inv.bag.filter(b => junkEffect(cfg, b.id) === 'coupon');
    const count = coupons.reduce((n, b) => n + b.n, 0);
    if (!count) return no('행운 쿠폰이 없어요');
    inv.bag = inv.bag.filter(b => !coupons.includes(b));
    inv.flip = { stake: 0, pot: count * Math.round(cf.couponStake), streak: 0, coupon: true };
    return ok();
  }
  const stake = Math.min(inv.gold, Math.floor(Number(p.stake) || 0));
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
  if (f.streak >= cf.maxStreak) { const got = f.pot; settleFlip(room, uid, inv); return ok({ win, result, pot: got, streak: f.streak, auto: true }); }
  return ok({ win, result, pot: f.pot, streak: f.streak });
}
function flipCash(room, uid) {
  const inv = invOf(room, uid); const f = inv.flip;
  if (!f) return no('받을 판돈이 없어요');
  settleFlip(room, uid, inv);
  return ok({ got: f.pot, msg: `${f.pot}G를 받았어요` });
}
/** 준비 단계가 끝날 때 멈추지 않은 뽑기는 자동으로 받기 */
function settleFlip(room, uid, inv) {
  const f = inv.flip;
  credit(inv, f.pot, false);
  addStat(room, uid, 'flipProfit', Math.max(0, f.pot - (f.coupon ? 0 : f.stake)));
  inv.flip = null;
}
function settleFlips(room) {
  if (!room.game || !room.game.inv) return;
  for (const [uid, inv] of room.game.inv) if (inv.flip) settleFlip(room, uid, inv);
}

// ---------------------------------------------------------- 금고 (자금 관리)
function vaultIdOf(room, uid) { const p = room.players.get(uid); return room.settings.mode === 'team' ? p && p.team : 'p' + uid; }
function vaultOf(room, id) {
  const g = room.game; if (!g.vaults) g.vaults = {};
  if (!g.vaults[id]) g.vaults[id] = { gold: 0, log: [], pending: 0 };
  return g.vaults[id];
}
function vaultLog(v, text) { v.log.unshift({ at: Date.now(), text }); if (v.log.length > 12) v.log.length = 12; }

function buyFromVault(room, uid, payload, buy) {
  const inv = invOf(room, uid), v = vaultOf(room, vaultIdOf(room, uid));
  const pocket = inv.gold, available = Math.max(0, v.gold - v.pending);
  let result, cost = 0;
  inv.gold = available;
  try {
    result = buy(room, uid, { ...payload, exact: true });
    if (result.ok) cost = available - inv.gold;
  } finally { inv.gold = pocket; }
  if (result.ok && cost > 0) {
    v.gold -= cost;
    vaultLog(v, `${room.players.get(uid).username} 님 금고 구매 −${cost}G`);
  }
  return result;
}

function deposit(room, uid, p) {
  const inv = invOf(room, uid), pl = room.players.get(uid);
  const amt = p.all === true ? inv.gold : Number(p.amount);
  if (!Number.isSafeInteger(amt) || amt <= 0) return no('입금할 금액을 골라 주세요');
  if (amt > inv.gold) return no('가진 골드보다 많이 넣을 수 없어요');
  const v = vaultOf(room, vaultIdOf(room, uid));
  inv.gold -= amt; v.gold += amt;
  vaultLog(v, `${pl.username} 님이 ${amt}G 넣음`);
  return ok({ msg: `금고에 ${amt}G를 넣었어요` });
}
function withdraw(room, uid, p, done) {
  const inv = invOf(room, uid), pl = room.players.get(uid);
  const v = vaultOf(room, vaultIdOf(room, uid));
  const amt = p.all === true ? v.gold - v.pending : Number(p.amount);
  if (!Number.isSafeInteger(amt) || amt <= 0) return no('출금할 금액을 골라 주세요');
  if (amt > v.gold - v.pending) return no('출금할 수 있는 금고 잔액이 줄었어요. 금액을 다시 골라 주세요');
  const delay = Number(room.cfg.vault.withdrawDelaySec) || 0;
  const finish = () => {
    v.pending -= amt;
    if (!room.game || v.gold < amt) return;
    v.gold -= amt; credit(inv, amt, false);
    vaultLog(v, `${pl.username} 님이 ${amt}G 꺼냄`);
    if (done) done();
  };
  v.pending += amt;
  if (delay > 0) { setTimeout(finish, delay * 1000); return ok({ msg: `${delay}초 뒤에 ${amt}G가 들어와요` }); }
  finish();
  return ok({ msg: `금고에서 ${amt}G를 꺼냈어요` });
}

// ---------------------------------------------------------- 5단계: 기록 · 보상 분배 · 라운드 사이 이어가기
const STAT_KEYS = ['kills', 'finalKills', 'deaths', 'dug', 'sold', 'loot', 'reward', 'support', 'killGold', 'lootN', 'throws', 'hits', 'dmg', 'taken', 'smDmg', 'smHeal', 'tackles', 'trapHits', 'digValue', 'interest', 'lost', 'flipProfit'];
function credit(inv, amt, earned) {
  if (!(amt > 0)) return;
  inv.gold += amt;
  if (earned) inv.earned += amt;
  inv.gainSeq = (inv.gainSeq || 0) + 1;
}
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
    const inv = invOf(room, uid); credit(inv, amt, true);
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
    if (!Number(c.upgrade)) for (const id of CHAR_GROWTH) delete inv.growth[id];
    if (!Number(c.shovel)) for (const id of ['luck', 'speed', 'drop']) delete inv.growth[id];
    if (!Number(c.bag)) inv.bag = [];
    if (!Number(c.ammo)) { inv.ammo = { basic: inv.ammo.basic || 0 }; inv.traps = {}; }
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
      if (k) {
        const row = (e.kind === 'item' ? cfg.tables.items : cfg.tables.junk).find(r => r.id === e.id);
        e.n -= k;
        lost.push({ id: e.id, kind: e.kind, grade: e.grade, n: k, name: row?.name || e.id, value: unitPrice(cfg, e) * k, estimate: e.kind !== 'item' && Number(row?.priceMax) > Number(row?.price) });
        addStat(room, uid, 'lost', k);
      }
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
const interestPct = (cfg, vault) => (Number(cfg.vault.interestPct) || 0) + bonus(cfg, vault, 'interest');
function vaultOpenSeconds(cfg, v) { return Math.max(0, Number(cfg.vault.lootSec) || 0) + bonus(cfg, v, 'security'); }
function vaultView(cfg, v) { const rate = interestPct(cfg, v); return { gold: v.gold, pending: v.pending, rate, openSeconds: vaultOpenSeconds(cfg, v), nextInterest: Math.floor(v.gold * rate / 100) }; }
function applyInterest(room) {
  const g = room.game, out = {};
  if (!g.vaults) return out;
  for (const [id, v] of Object.entries(g.vaults)) {
    const pct = interestPct(room.cfg, v);
    const add = Math.floor(v.gold * pct / 100); if (add <= 0) continue;
    v.gold += add; vaultLog(v, `이자 ${pct}% +${add}G`); out[id] = add;
    const us = [...room.players.keys()].filter(u => vaultIdOf(room, u) === id);
    us.forEach((u, i) => addStat(room, u, 'interest', Math.floor(add / us.length) + (i < add % us.length ? 1 : 0)));
  }
  return out;
}

// ---------------------------------------------------------- 화면에 보낼 내 정보
function meView(room, uid) {
  const cfg = room.cfg, inv = invOf(room, uid);
  const capture = room.settings.variant === 'capture';
  const vid = vaultIdOf(room, uid), v = capture ? null : vaultOf(room, vid);
  const mates = room.settings.mode === 'team'
    ? [...room.players.values()].filter(p => p.team === vid).map(p => ({ name: p.username, gold: invOf(room, p.userId).gold, me: p.userId === uid }))
    : [];
  return {
    gold: inv.gold, earned: inv.earned, gainSeq: inv.gainSeq || 0, bagCap: bagCap(cfg, inv), unlimited: !!room.game.unlimited?.has(uid),
    bag: inv.bag.map(b => ({ ...b, price: unitPrice(cfg, b, false), w: itemWeight(cfg, b), coupon: junkEffect(cfg, b.id) === 'coupon' })),
    weight: +bagWeight(cfg, inv).toFixed(1), tier: weightTier(cfg, weightForTier(cfg, inv)), bagValue: bagValue(cfg, inv),
    growth: { ...inv.growth, ...(capture ? room.game.capture?.teams[vid]?.growth : v.growth) }, luckPct: luckOf(cfg, inv), speedPct: speedPctOf(cfg, inv), digSec: digSecOf(cfg, inv),
    traps: inv.traps, trapsPlaced: (room.game.traps || []).filter(t => t.owner === uid).length,
    level: Math.max(peak(inv), peak(v)), power: +powerOf(cfg, inv).toFixed(3),
    flip: inv.flip, ammo: inv.ammo,
    vault: capture ? null : { ...vaultView(cfg, v), log: v.log, team: room.settings.mode === 'team' },
    mates
  };
}

module.exports = { CHAR_GROWTH,
  rollDrop, newInv, bagCount, bagCap, invOf, digSecOf, luckOf, addToBag, gradeOf, powerOf, unitPrice, bagWeight, weightTier, speedOfBag, bagValue, trapRows, vaultIdOf,
  credit, sell, buyUpgrade, buyAmmo, buyTrap, buyFromVault, loseUnsold, autoDeposit, applyInterest, flipStart, flipGuess, flipCash, settleFlips, deposit, withdraw, meView, GROWTH, level, bonus, peak, vaultView, interestPct, vaultOpenSeconds,
  addStat, statOf, payShare, carryOver, vaultOf, vaultLog, blankStat
};
