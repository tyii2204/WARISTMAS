const { db } = require('./db');
const Avatar = require('../public/js/avatar');
const config = require('./config');
const Levels = require('./levels');

function xpFor(level, cfg) {
  return Levels.xpFor(level, cfg.tables.levels, cfg.progression.step, cfg.progression.rise);
}
function progress(xp, cfg) {
  const level = Levels.levelFor(xp, cfg.tables.levels, cfg.progression.step, cfg.progression.rise);
  return { xp, level, levelXP: xpFor(level, cfg), nextXP: xpFor(level + 1, cfg) };
}
function get(userId, rules) {
  const cfg = config.getValues(); rules ||= cfg.cosmetics;
  const row = db.prepare('SELECT xp, outfit FROM profiles WHERE user_id = ?').get(userId);
  const bar = progress(row?.xp || 0, cfg), { level } = bar;
  const outfit = row?.outfit ? Avatar.clean(JSON.parse(row.outfit)) : null;
  const isAdmin = !!db.prepare('SELECT is_admin FROM users WHERE id = ?').get(userId)?.is_admin;
  if (outfit) for (const k of [...Object.keys(Avatar.options), 'title']) if (Avatar.lockReason(rules, k, outfit[k], level, isAdmin)) outfit[k] = 0;
  return { ...bar, outfit };
}

function save(userId, value) {
  const rules = config.getValues().cosmetics, profile = get(userId, rules), outfit = Avatar.clean(value);
  const isAdmin = !!db.prepare('SELECT is_admin FROM users WHERE id = ?').get(userId)?.is_admin;
  if (!Avatar.allowed(rules, outfit, profile.level, isAdmin)) return { ok: false, error: '장착할 수 없는 치장품이 있어요' };
  db.prepare('INSERT INTO profiles (user_id, outfit) VALUES (?, ?) ON CONFLICT(user_id) DO UPDATE SET outfit = excluded.outfit').run(userId, JSON.stringify(outfit));
  return { ok: true, ...profile, outfit };
}

function removeAdminTitle(userId) {
  const row = db.prepare('SELECT outfit FROM profiles WHERE user_id = ?').get(userId);
  if (!row?.outfit) return;
  const outfit = Avatar.clean(JSON.parse(row.outfit)), rules = config.getValues().cosmetics;
  if (!outfit.title || Avatar.lockReason(rules, 'title', outfit.title, Infinity) !== '관리자 전용') return;
  outfit.title = 0;
  db.prepare('UPDATE profiles SET outfit = ? WHERE user_id = ?').run(JSON.stringify(outfit), userId);
}

const award = db.transaction((matchId, players, mode) => {
  if (!['solo', 'team', 'capture'].includes(mode)) throw new TypeError('A ranked match must have a known mode');
  const addMatch = db.prepare('INSERT OR IGNORE INTO match_xp (match_id, user_id) SELECT ?, id FROM users WHERE id = ?');
  const addXp = db.prepare('INSERT INTO profiles (user_id, xp) VALUES (?, ?) ON CONFLICT(user_id) DO UPDATE SET xp = xp + excluded.xp');
  const addRanking = db.prepare(`INSERT INTO ranking_mode_stats (mode, user_id, points, matches) VALUES (?, ?, ?, 1)
    ON CONFLICT(mode, user_id) DO UPDATE SET points = points + excluded.points, matches = matches + 1`);
  const addCapture = db.prepare(`INSERT INTO ranking_capture_stats (user_id, points, matches) VALUES (?, ?, 1)
    ON CONFLICT(user_id) DO UPDATE SET points = points + excluded.points, matches = matches + 1`);
  for (const p of players) if (addMatch.run(matchId, p.uid).changes) {
    const points = Math.max(0, Math.round(p.score) || 0);
    addXp.run(p.uid, points);
    if (mode === 'capture') addCapture.run(p.uid, points); else addRanking.run(mode, p.uid, points);
  }
});

function leaderboard(page, pageSize, mode = 'combined') {
  const cfg = config.getValues(), limit = Math.max(1, Math.min(30, pageSize || 30));
  const perMode = 'SELECT user_id, matches, CAST(points AS REAL) / matches AS score';
  const capture = `${perMode} FROM ranking_capture_stats`;
  const original = `${perMode} FROM ranking_mode_stats`;
  // Each stored row is one played mode, even when its score is zero.
  const singleOriginal = mode === 'team' || mode === 'solo';
  const scores = singleOriginal ? `${original} WHERE mode = ?` : mode === 'capture' ? capture :
    `SELECT user_id, SUM(matches) AS matches, AVG(score) AS score
     FROM (${original} UNION ALL ${capture}) GROUP BY user_id`;
  const params = singleOriginal ? [mode] : [];
  const total = db.prepare(`SELECT count(*) AS n FROM (${scores})`).get(...params).n;
  const offset = Math.min(Math.max(0, page || 0), Math.floor(Math.max(0, total - 1) / limit)) * limit;
  const rows = db.prepare(`SELECT COALESCE(u.display_name, u.username) AS name, u.is_admin, p.xp, p.outfit,
      r.matches, r.score
    FROM (${scores}) r JOIN profiles p ON p.user_id = r.user_id JOIN users u ON u.id = r.user_id
    ORDER BY r.score DESC, r.matches DESC, r.user_id LIMIT ? OFFSET ?`).all(...params, limit, offset);
  return { total, page: offset / limit, rows: rows.map((r, i) => {
    const { level } = progress(r.xp, cfg), outfit = Avatar.clean(r.outfit ? JSON.parse(r.outfit) : null);
    const title = outfit.title && !Avatar.lockReason(cfg.cosmetics, 'title', outfit.title, level, !!r.is_admin) ? Avatar.titleOf(cfg.cosmetics, outfit.title).name : '';
    return { rank: offset + i + 1, name: r.name, level, title, score: r.score, matches: r.matches };
  }) };
}

const MAX_LEVEL = 1000000;
function rankingStatus() {
  return db.prepare('SELECT max(id) AS season, (SELECT count(*) FROM ranking_mode_stats) + (SELECT count(*) FROM ranking_capture_stats) AS count FROM ranking_seasons').get();
}
const resetRanking = db.transaction((actor, expected) => {
  const status = rankingStatus();
  if (expected?.season !== status.season || expected?.count !== status.count || expected?.confirmed !== true) return { ok: false, error: '순위가 바뀌었어요. 초기화 버튼을 다시 눌러 범위를 확인해 주세요.' };
  db.prepare('INSERT INTO ranking_mode_archive SELECT ?, mode, user_id, points, matches FROM ranking_mode_stats').run(status.season);
  db.prepare('INSERT INTO ranking_capture_archive SELECT ?, user_id, points, matches FROM ranking_capture_stats').run(status.season);
  db.prepare('DELETE FROM ranking_mode_stats').run();
  db.prepare('DELETE FROM ranking_capture_stats').run();
  db.prepare('INSERT INTO ranking_seasons (started_at, started_by) VALUES (?, ?)').run(Date.now(), actor);
  return { ok: true, ...rankingStatus() };
});
function setLevel(userId, level) {
  db.prepare('INSERT INTO profiles (user_id, xp) VALUES (?, ?) ON CONFLICT(user_id) DO UPDATE SET xp = excluded.xp').run(userId, xpFor(level, config.getValues()));
}

module.exports = { get, save, award, leaderboard, rankingStatus, resetRanking, progress, removeAdminTitle, setLevel, MAX_LEVEL };
