const { db } = require('./db');
const Avatar = require('../public/js/avatar');
const config = require('./config');

function get(userId, rules = config.getValues().cosmetics) {
  const row = db.prepare('SELECT xp, outfit FROM profiles WHERE user_id = ?').get(userId);
  const xp = row?.xp || 0, level = Avatar.levelOf(xp);
  const outfit = row?.outfit ? Avatar.clean(JSON.parse(row.outfit)) : null;
  if (outfit) for (const k of [...Object.keys(Avatar.options), 'title']) if (Avatar.unlock(rules, k, outfit[k]) > level) outfit[k] = 0;
  return { xp, level, outfit };
}

function save(userId, value) {
  const rules = config.getValues().cosmetics, profile = get(userId, rules), outfit = Avatar.clean(value);
  if (!Avatar.allowed(rules, outfit, profile.level)) return { ok: false, error: '아직 해금하지 않은 치장품이 있어요' };
  db.prepare('INSERT INTO profiles (user_id, outfit) VALUES (?, ?) ON CONFLICT(user_id) DO UPDATE SET outfit = excluded.outfit').run(userId, JSON.stringify(outfit));
  return { ok: true, ...profile, outfit };
}

const award = db.transaction((matchId, players) => {
  const addMatch = db.prepare('INSERT OR IGNORE INTO match_xp (match_id, user_id) SELECT ?, id FROM users WHERE id = ?');
  const addXp = db.prepare('INSERT INTO profiles (user_id, xp) VALUES (?, ?) ON CONFLICT(user_id) DO UPDATE SET xp = xp + excluded.xp');
  for (const p of players) if (addMatch.run(matchId, p.uid).changes) addXp.run(p.uid, Math.max(0, Math.round(p.score) || 0));
});

module.exports = { get, save, award };
