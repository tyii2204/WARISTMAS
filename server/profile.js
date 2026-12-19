const { db } = require('./db');
const Avatar = require('../public/js/avatar');
const config = require('./config');

function get(userId, rules = config.getValues().cosmetics) {
  const row = db.prepare('SELECT xp, outfit FROM profiles WHERE user_id = ?').get(userId);
  const xp = row?.xp || 0, level = Avatar.levelOf(xp);
  const outfit = row?.outfit ? Avatar.clean(JSON.parse(row.outfit)) : null;
  const isAdmin = !!db.prepare('SELECT is_admin FROM users WHERE id = ?').get(userId)?.is_admin;
  if (outfit) for (const k of [...Object.keys(Avatar.options), 'title']) if (Avatar.lockReason(rules, k, outfit[k], level, isAdmin)) outfit[k] = 0;
  return { xp, level, outfit };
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

const award = db.transaction((matchId, players) => {
  const addMatch = db.prepare('INSERT OR IGNORE INTO match_xp (match_id, user_id) SELECT ?, id FROM users WHERE id = ?');
  const addXp = db.prepare('INSERT INTO profiles (user_id, xp) VALUES (?, ?) ON CONFLICT(user_id) DO UPDATE SET xp = xp + excluded.xp');
  for (const p of players) if (addMatch.run(matchId, p.uid).changes) addXp.run(p.uid, Math.max(0, Math.round(p.score) || 0));
});

const MAX_LEVEL = 1000000;
function setLevel(userId, level) {
  db.prepare('INSERT INTO profiles (user_id, xp) VALUES (?, ?) ON CONFLICT(user_id) DO UPDATE SET xp = excluded.xp').run(userId, (level - 1) * 100);
}

module.exports = { get, save, award, removeAdminTitle, setLevel, MAX_LEVEL };
