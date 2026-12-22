/**
 * db.js
 * ---------------------------------------------------------------
 * SQLite 데이터베이스 (파일: data/waristmas.db)
 * 테이블
 *   users       : 계정 (이름, 비밀번호 해시, 어드민 여부)
 *   sessions    : 로그인 토큰 (브라우저에 저장, 새로고침/재접속에 사용)
 *   config      : 현재 게임 수치 (JSON 한 덩어리)
 *   config_log  : 수치 변경 기록 (누가/언제/무엇을) → 되돌리기 가능
 *   presets     : 수치 프리셋 ("학교 대회용", "테스트용" 등)
 */
const path = require('path');
const fs = require('fs');
const Database = require('better-sqlite3');

const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(__dirname, '..', 'data'));
if (process.env.FLY_APP_NAME) {
  // A directory inside the image can exist even without the volume. Never create
  // an empty production database on that temporary filesystem.
  const mounted = fs.readFileSync('/proc/self/mountinfo', 'utf8').split('\n').some(line => {
    const mountPoint = line.split(' ')[4];
    return mountPoint?.replace(/\\([0-7]{3})/g, (_, octal) => String.fromCharCode(parseInt(octal, 8))) === DATA_DIR;
  });
  if (!process.env.DATA_DIR || !mounted) throw new Error('Fly.io 영구 디스크가 DATA_DIR에 연결되지 않아 시작을 중단했어요.');
}
fs.mkdirSync(DATA_DIR, { recursive: true });

const db = new Database(path.join(DATA_DIR, 'waristmas.db'));
db.pragma('journal_mode = WAL');

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT UNIQUE NOT NULL COLLATE NOCASE,
  password_hash TEXT NOT NULL,
  is_admin INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS config (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  data TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS config_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL,
  summary TEXT NOT NULL,
  before_data TEXT NOT NULL,
  after_data TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS presets (
  name TEXT PRIMARY KEY,
  data TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS feedback (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  username TEXT NOT NULL,
  message TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS feedback_user_date ON feedback(user_id, created_at);
CREATE TABLE IF NOT EXISTS profiles (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  xp INTEGER NOT NULL DEFAULT 0,
  outfit TEXT
);
CREATE TABLE IF NOT EXISTS match_xp (
  match_id TEXT NOT NULL,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (match_id, user_id)
);
-- Start the average leaderboard empty; historical profile totals are not part of it.
CREATE TABLE IF NOT EXISTS ranking_stats (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  points INTEGER NOT NULL,
  matches INTEGER NOT NULL CHECK (matches > 0)
);
CREATE TABLE IF NOT EXISTS ranking_seasons (
  id INTEGER PRIMARY KEY,
  started_at INTEGER NOT NULL,
  started_by INTEGER
);
INSERT OR IGNORE INTO ranking_seasons (id, started_at) VALUES (1, 0);
CREATE TABLE IF NOT EXISTS ranking_kill_stats (
  season INTEGER NOT NULL REFERENCES ranking_seasons(id),
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kills INTEGER NOT NULL CHECK (kills >= 0),
  matches INTEGER NOT NULL CHECK (matches > 0),
  PRIMARY KEY (season, user_id)
);
CREATE TABLE IF NOT EXISTS ranking_archive (
  season INTEGER NOT NULL REFERENCES ranking_seasons(id),
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  points INTEGER NOT NULL,
  matches INTEGER NOT NULL,
  PRIMARY KEY (season, user_id)
);
CREATE TABLE IF NOT EXISTS ranking_mode_stats (
  mode TEXT NOT NULL CHECK (mode IN ('solo', 'team')),
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  points INTEGER NOT NULL,
  matches INTEGER NOT NULL CHECK (matches > 0),
  PRIMARY KEY (mode, user_id)
);
CREATE TABLE IF NOT EXISTS ranking_mode_archive (
  season INTEGER NOT NULL REFERENCES ranking_seasons(id),
  mode TEXT NOT NULL CHECK (mode IN ('solo', 'team')),
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  points INTEGER NOT NULL,
  matches INTEGER NOT NULL,
  PRIMARY KEY (season, mode, user_id)
);
CREATE TABLE IF NOT EXISTS ranking_capture_stats (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  points INTEGER NOT NULL,
  matches INTEGER NOT NULL CHECK (matches > 0)
);
CREATE TABLE IF NOT EXISTS ranking_capture_archive (
  season INTEGER NOT NULL REFERENCES ranking_seasons(id),
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  points INTEGER NOT NULL,
  matches INTEGER NOT NULL,
  PRIMARY KEY (season, user_id)
);
`);

if (!db.prepare('PRAGMA table_info(users)').all().some(c => c.name === 'display_name')) {
  db.exec('ALTER TABLE users ADD COLUMN display_name TEXT');
}
if (!db.prepare('PRAGMA table_info(profiles)').all().some(c => c.name === 'contribution')) {
  db.exec('ALTER TABLE profiles ADD COLUMN contribution INTEGER NOT NULL DEFAULT 0');
}
db.exec('CREATE INDEX IF NOT EXISTS profiles_contribution ON profiles(contribution DESC, user_id)');

module.exports = { db, DATA_DIR };
