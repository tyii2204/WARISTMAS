/**
 * auth.js
 * ---------------------------------------------------------------
 * 계정 (이름 + 비밀번호)
 * - 비밀번호는 bcrypt 해시로만 저장합니다 (원문 저장 안 함).
 * - 로그인하면 토큰을 발급하고, 브라우저(localStorage)에 저장합니다.
 * - 어드민 계정은 서버 환경변수 ADMIN_USERNAME / ADMIN_PASSWORD 로 지정합니다.
 */
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const { db } = require('./db');

const USERNAME_RE = /^[가-힣A-Za-z0-9_]{2,12}$/;

function publicUser(u) { return u ? { id: u.id, username: u.display_name || u.username, isAdmin: !!u.is_admin, ...require('./profile').get(u.id) } : null; }

function createSession(userId) {
  const token = crypto.randomBytes(24).toString('hex');
  db.prepare('INSERT INTO sessions (token, user_id, created_at) VALUES (?,?,?)').run(token, userId, Date.now());
  return token;
}

function register(username, password) {
  username = String(username || '').trim();
  password = String(password || '');
  if (!USERNAME_RE.test(username)) return { ok: false, error: '이름은 한글/영문/숫자/_ 2~12자입니다' };
  if (password.length < 4 || password.length > 64) return { ok: false, error: '비밀번호는 4~64자입니다' };
  if (db.prepare('SELECT 1 FROM users WHERE username = ?').get(username)) return { ok: false, error: '이미 있는 이름입니다' };
  const hash = bcrypt.hashSync(password, 10);
  const info = db.prepare('INSERT INTO users (username, password_hash, is_admin, created_at) VALUES (?,?,0,?)').run(username, hash, Date.now());
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(info.lastInsertRowid);
  return { ok: true, token: createSession(user.id), user: publicUser(user) };
}

function login(username, password) {
  const user = db.prepare('SELECT * FROM users WHERE username = ?').get(String(username || '').trim());
  if (!user || !bcrypt.compareSync(String(password || ''), user.password_hash)) return { ok: false, error: '이름 또는 비밀번호가 틀렸습니다' };
  return { ok: true, token: createSession(user.id), user: publicUser(user) };
}

function userFromToken(token) {
  if (!token) return null;
  const row = db.prepare('SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = ?').get(String(token));
  return publicUser(row);
}

function logout(token) { db.prepare('DELETE FROM sessions WHERE token = ?').run(String(token || '')); }

/**
 * 서버 시작 시 환경변수로 어드민 계정을 만들거나 비밀번호를 갱신합니다.
 * ADMIN_USERNAME/ADMIN_PASSWORD 외에 ADMIN2_ ~ ADMIN5_ 로 어드민을 더 둘 수 있습니다.
 */
function ensureAdminFromEnv() {
  let made = 0;
  for (const k of ['', '2', '3', '4', '5']) {
    const name = (process.env[`ADMIN${k}_USERNAME`] || '').trim();
    const pw = process.env[`ADMIN${k}_PASSWORD`];
    if (!name || !pw) continue;
    const hash = bcrypt.hashSync(pw, 10);
    const existing = db.prepare('SELECT id FROM users WHERE username = ?').get(name);
    if (existing) db.prepare('UPDATE users SET password_hash = ?, is_admin = 1 WHERE id = ?').run(hash, existing.id);
    else db.prepare('INSERT INTO users (username, password_hash, is_admin, created_at) VALUES (?,?,1,?)').run(name, hash, Date.now());
    console.log(`[admin] 어드민 계정 "${name}" 준비 완료`);
    made++;
  }
  if (!made) console.log('[admin] ADMIN_USERNAME / ADMIN_PASSWORD 가 설정되지 않아 어드민 계정을 만들지 않았습니다.');
}

/** 환경 변수로 정한 어드민 이름들 (서버가 다시 켜질 때마다 되살아나므로 삭제·권한 해제·이름 변경을 막음) */
function envAdminNames() {
  return ['', '2', '3', '4', '5'].map(k => (process.env[`ADMIN${k}_USERNAME`] || '').trim().toLowerCase()).filter(Boolean);
}
function isEnvAdmin(id) {
  const u = db.prepare('SELECT username FROM users WHERE id = ?').get(id);
  return !!(u && envAdminNames().includes(u.username.toLowerCase()));
}
function listUsers() {
  const env = envAdminNames(), cfg = require('./config').getValues(), { progress } = require('./profile');
  return db.prepare('SELECT u.id, u.username, u.display_name, u.is_admin, u.created_at, p.xp FROM users u LEFT JOIN profiles p ON p.user_id = u.id ORDER BY u.id').all()
    .map(u => ({ id: u.id, username: u.username, displayName: u.display_name || u.username, isAdmin: !!u.is_admin, createdAt: u.created_at, env: env.includes(u.username.toLowerCase()), level: progress(u.xp || 0, cfg).level }));
}
const editUser = db.transaction((id, actorId, input) => {
  const u = db.prepare('SELECT id, username, display_name, is_admin FROM users WHERE id = ?').get(id);
  if (!u) return { ok: false, error: '없는 계정이에요' };
  const displayName = typeof input.displayName === 'string' ? input.displayName.trim() : '';
  if (!/^[가-힣A-Za-z0-9_ -]{2,16}$/u.test(displayName)) return { ok: false, error: '닉네임은 한글·영문·숫자·공백·밑줄·붙임표로 2~16자예요' };
  const env = isEnvAdmin(id), password = input.password ?? '', isAdmin = env || input.isAdmin === true;
  const Profile = require('./profile'), level = input.level, username = typeof input.username === 'string' ? input.username.trim() : input.username === undefined ? u.username : '';
  if (level !== undefined && (!Number.isInteger(level) || level < 1 || level > Profile.MAX_LEVEL)) return { ok: false, error: '레벨은 1~1,000,000 사이의 정수로 입력해 주세요' };
  if (id === actorId && !isAdmin) return { ok: false, error: '자기 자신의 어드민 권한은 해제할 수 없어요' };
  if (password !== '' && (env || typeof password !== 'string' || password.length < 4 || password.length > 64)) return { ok: false, error: env ? '환경 변수 계정의 비밀번호는 설정에서 바꿔 주세요' : '비밀번호는 4~64자예요' };
  if (username !== u.username) {
    if (env) return { ok: false, error: '환경 변수 계정의 로그인 이름은 설정에서 바꿔 주세요' };
    const renamed = renameUser(id, username);
    if (!renamed.ok) return renamed;
  }
  db.prepare('UPDATE users SET display_name = ? WHERE id = ?').run(displayName, id);
  if (isAdmin !== !!u.is_admin) setAdmin(id, isAdmin);
  if (password) resetPassword(id, password);
  const levelChanged = level !== undefined && level !== Profile.get(id).level;
  if (levelChanged) Profile.setLevel(id, level);
  return { ok: true, username, displayName, isAdmin, levelChanged, level: Profile.get(id).level, reset: !!password };
});
function renameUser(id, name) {
  name = String(name || '').trim();
  if (!USERNAME_RE.test(name)) return { ok: false, error: '이름은 한글/영문/숫자/_ 2~12자입니다' };
  if (envAdminNames().includes(name.toLowerCase())) return { ok: false, error: '관리자용으로 예약된 로그인 이름이에요' };
  const dup = db.prepare('SELECT id FROM users WHERE username = ?').get(name);
  if (dup && dup.id !== id) return { ok: false, error: '이미 있는 이름입니다' };
  if (!db.prepare('SELECT 1 FROM users WHERE id = ?').get(id)) return { ok: false, error: '없는 계정입니다' };
  db.prepare('UPDATE users SET username = ? WHERE id = ?').run(name, id);
  return { ok: true };
}
function createUser(name, pw, admin) {
  const r = register(name, pw);
  if (!r.ok) return r;
  if (admin) setAdmin(r.user.id, true);
  db.prepare('DELETE FROM sessions WHERE token = ?').run(r.token);
  return { ok: true };
}
const setAdmin = db.transaction((id, flag) => {
  db.prepare('UPDATE users SET is_admin = ? WHERE id = ?').run(flag ? 1 : 0, id);
  if (flag) return;
  const Profile = require('./profile');
  Profile.removeAdminTitle(id);
});
function resetPassword(id, pw) {
  if (String(pw).length < 4 || String(pw).length > 64) return { ok: false, error: '비밀번호는 4~64자입니다' };
  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(bcrypt.hashSync(String(pw), 10), id);
  db.prepare('DELETE FROM sessions WHERE user_id = ?').run(id);
  return { ok: true };
}
function deleteUser(id) {
  db.prepare('DELETE FROM sessions WHERE user_id = ?').run(id);
  db.prepare('DELETE FROM users WHERE id = ?').run(id);
}

module.exports = { register, login, logout, userFromToken, ensureAdminFromEnv, listUsers, setAdmin, resetPassword, deleteUser, renameUser, createUser, isEnvAdmin, editUser };
