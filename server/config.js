/**
 * config.js
 * ---------------------------------------------------------------
 * 게임 수치 관리 (어드민 페이지와 연결)
 * - getConfig()     : 어드민용 전체 구조 (라벨, 최소/최대 포함)
 * - getValues()     : 게임 코드용 간단한 값  예) values.room.soloMaxPlayers → 8
 * - saveConfig()    : 검증 후 저장 + 변경 기록
 * - 새 방은 만들어질 때의 수치를 복사해서 씁니다 (진행 중인 게임은 영향 없음).
 */
const { db } = require('./db');
const DEFAULTS = require('./defaultConfig');
const Levels = require('./levels');

const clone = (o) => JSON.parse(JSON.stringify(o));
// 저장된 설정의 버전. 규칙이 크게 바뀌면 올리고, 아래 migrate 에서 한 번만 고칩니다.
const VERSION = 15;
const oldBands = (items) => [{ max: items.firstMax.value, points: items.firstPoints.value }, { max: items.secondMax.value, points: items.secondPoints.value }, { max: null, points: items.lastPoints.value }];
function bandErrors(bands) {
  if (!Array.isArray(bands) || bands.length < 1 || bands.length > 20) return ['승점 구간은 1개부터 20개까지 설정할 수 있어요.'];
  let previous = -1;
  return bands.flatMap((r, i) => {
    if (!r || !Number.isInteger(r.points) || r.points < 0 || r.points > 100) return [`${i + 1}번째 구간: 승점을 0~100 사이 정수로 입력해 주세요.`];
    if (i === bands.length - 1) return r.max === null ? [] : ['마지막 구간에는 상한을 넣지 않아요.'];
    if (!Number.isInteger(r.max) || r.max <= previous || r.max > 10000001) return [`${i + 1}번째 구간: 상한을 이전보다 큰 정수로 입력해 주세요(최대 10,000,001점).`];
    previous = r.max;
    return [];
  });
}

/** 6: 강화·삽 1~10단계, 삽 인챈트(행운·속도), 전투 2분 30초, 눈더미 표시 없앰 */
function migrate(saved) {
  if (!saved || (saved.version || 0) >= VERSION) return saved;
  saved = clone(saved);
  if ((saved.version || 0) < 6) {
    if (saved.tables) { delete saved.tables.shovels; delete saved.tables.enchants; delete saved.tables.upgrades; }
    const ph = saved.settings && saved.settings.phase && saved.settings.phase.items;
    if (ph && ph.battleSec) ph.battleSec.value = 150;
    const ga = saved.settings && saved.settings.gather && saved.settings.gather.items;
    if (ga && ga.emptyChance) delete ga.emptyChance;
    const cb = saved.settings && saved.settings.combat && saved.settings.combat.items;
    if (cb && cb.upgradeMultiplier) delete cb.upgradeMultiplier;
  }
  if ((saved.version || 0) < 7) {
    // 7: 엔젤 등급 색을 흰색 → 빨강, 힘 모으기 시간 1.5배
    const gr = saved.tables && saved.tables.grades && saved.tables.grades.rows;
    if (Array.isArray(gr)) gr.forEach(r => { if (r.id === 'angel' && /^#f/i.test(String(r.color || ''))) r.color = '#ff3b3b'; });
    const cb = saved.settings && saved.settings.combat && saved.settings.combat.items;
    if (cb && cb.chargeSec && typeof cb.chargeSec.value === 'number') cb.chargeSec.value = Math.min(1.5, +(cb.chargeSec.value * 1.5).toFixed(2));
  }
  if ((saved.version || 0) < 8) {
    const rows = saved.tables?.snowballs?.rows;
    for (const r of rows || []) {
      const def = DEFAULTS.tables.snowballs.rows.find(d => d.id === r.id);
      const old = { basic: 0, stone: 60, ice: 80, firework: 120, magma: 150, electric: 180 };
      if (def && r.price === old[r.id]) r.price = def.price;
      if (r.id === 'basic' && r.ammo >= 999) { r.ammo = def.ammo; r.desc = def.desc; }
    }
    const traps = saved.tables?.consumables?.rows;
    if (traps && !traps.some(r => r.id === 'trap_mine')) traps.push(DEFAULTS.tables.consumables.rows.find(r => r.id === 'trap_mine'));
  }
  if ((saved.version || 0) < 9) {
    const slide = saved.settings?.gather?.items?.tackleSlideSec;
    if (slide?.value === 0.35) slide.value = 0.55;
  }
  if ((saved.version || 0) < 10) {
    const frost = DEFAULTS.tables.snowballs.rows.find(r => r.id === 'frost');
    const rows = saved.tables?.snowballs?.rows;
    if (Array.isArray(rows)) saved.tables.snowballs.rows = rows.flatMap(r => r.id === 'electric'
      ? (rows.some(x => x.id === 'frost') ? [] : [{ ...frost, damage: r.damage, speed: r.speed, cooldown: r.cooldown, price: r.price, ammo: r.ammo }])
      : [r.id === 'ice' && r.name === '얼음 눈덩이' ? { ...r, name: '서리 눈덩이' } : r]);
  }
  if ((saved.version || 0) < 11) {
    const guide = saved.settings?.tutorial?.items;
    if (guide?.dig?.value === '눈더미 옆에서 E 키 또는 파기 버튼으로 선물을 캐요.') guide.dig.value = DEFAULTS.settings.tutorial.items.dig.value;
    if (guide?.attack?.value === '연습 눈사람을 겨냥해 눈덩이를 던져요. 터치는 오른쪽 조준 막대를 밀었다 떼요.') guide.attack.value = DEFAULTS.settings.tutorial.items.attack.value;
  }
  if ((saved.version || 0) < 12 && saved.settings?.tutorial?.items?.board?.value === '왼쪽 위 팀원 상태바를 눌러 상황판을 열어요.') saved.settings.tutorial.items.board.value = DEFAULTS.settings.tutorial.items.board.value;
  if ((saved.version || 0) < 13) {
    const interest = saved.settings?.tutorial?.items?.interest;
    if (interest?.value === '금고에 이자가 붙었어요! 상점을 닫고 전투 시작을 눌러요.') interest.value = DEFAULTS.settings.tutorial.items.interest.value;
    for (const row of saved.tables?.snowballs?.rows || []) row.cooldown = Math.min(60, Math.max(.1, Number(row.cooldown) || .5));
  }
  if ((saved.version || 0) < 14) {
    const rows = saved.tables?.levels?.rows;
    if (rows?.length === 20 && rows.every((r, i) => r.level === i + 1 && r.xp === i * 100)) delete saved.tables.levels;
    const guide = saved.settings?.tutorial?.items;
    const old = { buy: '상점의 눈덩이 탭에서 눈덩이를 구매해요.', upgrade: '상점의 강화 탭에서 원하는 능력치를 한 번 강화해요.', deposit: '금고 탭에서 골드를 넣어 봐요. 다음 라운드에 받을 이자도 확인할 수 있어요.' };
    for (const [key, value] of Object.entries(old)) if (guide?.[key]?.value === value) guide[key].value = DEFAULTS.settings.tutorial.items[key].value;
  }
  if ((saved.version || 0) < 15 && saved.settings?.vault?.items?.lootWindowSec) saved.settings.vault.items.lootWindowSec.value = 30;
  saved.version = VERSION;
  return saved;
}

/** 기본값에 새로 생긴 항목이 있으면 저장된 설정에 자동으로 채워 넣습니다. */
function mergeWithDefaults(saved) {
  const merged = clone(DEFAULTS);
  merged.version = VERSION;
  if (!saved) { merged.settings.ranking.bands = oldBands(merged.settings.ranking.items); return merged; }
  saved = migrate(saved);
  for (const [sk, sec] of Object.entries(merged.settings)) {
    const sSec = saved.settings && saved.settings[sk];
    if (!sSec) continue;
    for (const ik of Object.keys(sec.items)) {
      if (sSec.items && sSec.items[ik] && typeof sSec.items[ik].value === typeof sec.items[ik].value) {
        sec.items[ik].value = sSec.items[ik].value;
      }
    }
  }
  for (const [tk, tbl] of Object.entries(merged.tables)) {
    if (saved.tables && saved.tables[tk] && Array.isArray(saved.tables[tk].rows)) {
      tbl.rows = saved.tables[tk].rows;
    }
  }
  const bands = saved.settings?.ranking?.bands;
  merged.settings.ranking.bands = bandErrors(bands).length ? oldBands(merged.settings.ranking.items) : bands;
  const basic = merged.tables.snowballs.rows.find(r => r.id === 'basic');
  if (basic?.desc === '시작과 부활 때 30개를 보급해요.') basic.desc = DEFAULTS.tables.snowballs.rows[0].desc;
  return merged;
}

let cache = null;

function load() {
  const row = db.prepare('SELECT data FROM config WHERE id = 1').get();
  const saved = row ? JSON.parse(row.data) : null;
  cache = mergeWithDefaults(saved);
  if (!row || (saved.version || 0) < VERSION) db.transaction(() => {
    const oldRows = saved?.tables?.levels?.rows ?? Array.from({ length: 20 }, (_, i) => ({ level: i + 1, xp: i * 100 }));
    const oldStep = saved?.settings?.progression?.items?.step?.value ?? 100;
    const next = cache.tables.levels.rows, { step, rise } = cache.settings.progression.items;
    // Keep the old level and fraction of progress; ranking contribution is untouched.
    const save = db.prepare('UPDATE profiles SET xp = ? WHERE user_id = ?');
    for (const p of db.prepare('SELECT user_id, xp FROM profiles WHERE xp > 0').all()) {
      const l = Levels.levelFor(p.xp, oldRows, oldStep);
      const a = Levels.xpFor(l, oldRows, oldStep), b = Levels.xpFor(l + 1, oldRows, oldStep);
      const c = Levels.xpFor(l, next, step.value, rise.value), d = Levels.xpFor(l + 1, next, step.value, rise.value);
      save.run(c + Math.floor((p.xp - a) / (b - a) * (d - c)), p.user_id);
    }
    persist(cache);
  })();
  return cache;
}

function persist(cfg) {
  db.prepare(`INSERT INTO config (id, data, updated_at) VALUES (1, ?, ?)
              ON CONFLICT(id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at`)
    .run(JSON.stringify(cfg), Date.now());
}

function getConfig() { return cache || load(); }

function getValues() {
  const cfg = getConfig();
  const out = { tables: {} };
  for (const [sk, sec] of Object.entries(cfg.settings)) {
    out[sk] = {};
    for (const [ik, it] of Object.entries(sec.items)) out[sk][ik] = it.value;
  }
  for (const [tk, tbl] of Object.entries(cfg.tables)) out.tables[tk] = clone(tbl.rows);
  out.ranking.bands = clone(cfg.settings.ranking.bands);
  return out;
}

/**
 * 들어온 설정을 검증합니다. 잘못된 값이 있으면 오류 목록을 돌려줍니다.
 * incoming = { settings: {sec: {items: {key: {value}}}}, tables: {tbl: {rows: [...]}} }
 */
function validate(incoming) {
  const errors = [];
  const next = clone(getConfig());
  next.version = VERSION;

  if (incoming.settings) {
    for (const [sk, sec] of Object.entries(incoming.settings)) {
      if (!next.settings[sk]) continue;
      for (const [ik, it] of Object.entries(sec.items || {})) {
        const def = next.settings[sk].items[ik];
        if (!def) continue;
        if (def.type === 'text') { def.value = String(it.value ?? '').trim().slice(0, 100); continue; }
        const v = Number(it.value);
        if (!Number.isFinite(v)) { errors.push(`${next.settings[sk].label} > ${def.label}: 숫자가 아닙니다`); continue; }
        if (v < def.min || v > def.max) { errors.push(`${next.settings[sk].label} > ${def.label}: ${def.min} ~ ${def.max} 사이여야 합니다`); continue; }
        if ((sk === 'progression' || (sk === 'vault' && ik === 'lootOnHit')) && !Number.isInteger(v)) { errors.push(`${def.label}: 정수로 입력해 주세요`); continue; }
        def.value = v;
      }
    }
  }

  if (incoming.tables) {
    for (const [tk, tbl] of Object.entries(incoming.tables)) {
      const def = next.tables[tk];
      if (!def || !Array.isArray(tbl.rows)) continue;
      const rows = [];
      const ids = new Set();
      tbl.rows.forEach((r, i) => {
        const row = {};
        for (const col of def.columns) {
          let v = r[col.key];
          if (col.type === 'number') {
            v = Number(v);
            if (!Number.isFinite(v)) { errors.push(`${def.label} ${i + 1}행 "${col.label}": 숫자가 아닙니다`); v = 0; }
            if (v < 0) errors.push(`${def.label} ${i + 1}행 "${col.label}": 음수는 안 됩니다`);
            if ((col.min != null && v < col.min) || (col.max != null && v > col.max)) errors.push(`${def.label} ${i + 1}행 "${col.label}": ${col.min}~${col.max} 범위로 입력해 주세요`);
          } else {
            v = String(v ?? '').trim().slice(0, 200);
          }
          row[col.key] = v;
        }
        const idKey = def.columns[0].key;
        if (row[idKey] === '' || row[idKey] === undefined) errors.push(`${def.label} ${i + 1}행: ${def.columns[0].label}이(가) 비어 있습니다`);
        if (ids.has(String(row[idKey]))) errors.push(`${def.label} ${i + 1}행: ${def.columns[0].label} "${row[idKey]}" 중복`);
        ids.add(String(row[idKey]));
        rows.push(row);
      });
      def.rows = rows;
    }
  }

  // 서로 관계가 있는 값 검사
  const levels = next.tables.levels.rows;
  if (!levels.length || levels[0].xp !== 0 || levels.some((row, i) => row.level !== i + 1 || !Number.isInteger(row.xp) || (i > 0 && row.xp <= levels[i - 1].xp))) {
    errors.push('레벨은 1부터 순서대로, 레벨 1은 0 XP, 이후 누적 경험치는 앞 레벨보다 높게 입력해 주세요.');
  }
  const r = next.settings.room.items;
  if (r.soloMinPlayers.value > r.soloMaxPlayers.value) errors.push('개인전 최소 인원이 최대 인원보다 큽니다');
  if (r.teamMinPerTeam.value > r.teamMaxPerTeam.value) errors.push('팀당 최소 인원이 최대 인원보다 큽니다');
  if (r.teamMinCount.value > r.teamMaxCount.value) errors.push('팀 수 최소가 최대보다 큽니다');
  const b = next.settings.bag.items;
  if (!(b.lightMax.value <= b.normalMax.value && b.normalMax.value <= b.heavyMax.value)) errors.push('가방 무게 기준은 가벼움 ≤ 보통 ≤ 무거움 순이어야 합니다');
  const c = next.settings.combat.items;
  const ranking = incoming.settings?.ranking;
  if (ranking) {
    const bands = Object.hasOwn(ranking, 'bands') ? ranking.bands : oldBands(next.settings.ranking.items);
    const issues = bandErrors(bands); errors.push(...issues);
    if (!issues.length) next.settings.ranking.bands = bands.map(({ max, points }) => ({ max, points }));
  }
  if (Object.entries(next.settings.cosmetics.items).some(([k, v]) => k.endsWith('Admin') && ![0, 1].includes(v.value))) errors.push('관리자 전용 칭호는 0 또는 1로 입력해 주세요.');
  const support = Array.from({ length: 8 }, (_, i) => next.settings.reward.items[`support${i + 1}`].value);
  if (support.some((gold, i) => !Number.isInteger(gold) || (i > 0 && gold < support[i - 1]))) errors.push('지원금은 정수로 입력하고, 순위가 내려갈수록 같거나 높게 지정해 주세요.');
  if (c.throwMinRangePx.value > c.throwRangePx.value) errors.push('눈덩이 최소 사거리가 최대 사거리보다 큽니다');
  if (c.nearDamagePx.value >= c.farDamagePx.value) errors.push('최대 피해 거리는 최소 피해 거리보다 작아야 합니다');

  return { errors, next };
}

function saveConfig(incoming, username, summary = '수치 수정') {
  const { errors, next } = validate(incoming);
  if (errors.length) return { ok: false, errors };
  const before = getConfig();
  db.transaction(() => {
    db.prepare('INSERT INTO config_log (username, summary, before_data, after_data, created_at) VALUES (?,?,?,?,?)')
      .run(username, summary, JSON.stringify(before), JSON.stringify(next), Date.now());
    persist(next);
  })();
  cache = next;
  return { ok: true };
}

function resetToDefaults(username) {
  return saveConfig(mergeWithDefaults(null), username, '기본값으로 초기화');
}

function listLog(limit = 50) {
  return db.prepare('SELECT id, username, summary, created_at FROM config_log ORDER BY id DESC LIMIT ?').all(limit);
}

function revertTo(logId, username) {
  const row = db.prepare('SELECT before_data, created_at FROM config_log WHERE id = ?').get(logId);
  if (!row) return { ok: false, errors: ['기록을 찾을 수 없습니다'] };
  return saveConfig(mergeWithDefaults(JSON.parse(row.before_data)), username, `되돌리기 (#${logId} 이전 상태)`);
}

function listPresets() { return db.prepare('SELECT name, created_at FROM presets ORDER BY created_at DESC').all(); }
function savePreset(name) {
  db.prepare(`INSERT INTO presets (name, data, created_at) VALUES (?,?,?)
              ON CONFLICT(name) DO UPDATE SET data = excluded.data, created_at = excluded.created_at`)
    .run(name, JSON.stringify(getConfig()), Date.now());
}
function loadPreset(name, username) {
  const row = db.prepare('SELECT data FROM presets WHERE name = ?').get(name);
  if (!row) return { ok: false, errors: ['프리셋이 없습니다'] };
  return saveConfig(mergeWithDefaults(JSON.parse(row.data)), username, `프리셋 불러오기: ${name}`);
}
function deletePreset(name) { db.prepare('DELETE FROM presets WHERE name = ?').run(name); }

module.exports = {
  getConfig, getValues, saveConfig, resetToDefaults, listLog, revertTo,
  listPresets, savePreset, loadPreset, deletePreset
};
