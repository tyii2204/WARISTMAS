/**
 * index.js  —  서버 시작점
 * ---------------------------------------------------------------
 * 실행: npm start  (기본 주소 http://localhost:3000)
 * - Express : 웹페이지(public 폴더)와 API 제공
 * - Socket.IO : 실시간 통신 (방 목록, 대기실, 게임 상태)
 *
 * 환경변수 (.env.example 참고)
 *   PORT            서버 포트 (기본 3000)
 *   ADMIN_USERNAME  어드민 계정 이름
 *   ADMIN_PASSWORD  어드민 계정 비밀번호
 *   DATA_DIR        DB/스프라이트 저장 폴더 (기본 ./data)
 */
const path = require('path');
const http = require('http');
const express = require('express');
const { Server } = require('socket.io');

const auth = require('./auth');
const config = require('./config');
const rooms = require('./rooms');
const admin = require('./admin');
const { db } = require('./db');

// .env 파일이 있으면 읽기 (외부 패키지 없이 간단히)
try {
  const envPath = path.join(__dirname, '..', '.env');
  require('fs').readFileSync(envPath, 'utf8').split(/\r?\n/).forEach(line => {
    const m = line.match(/^\s*([A-Z_]+)\s*=\s*(.*)\s*$/);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  });
} catch (_) { /* .env 없음 */ }

config.getConfig();
auth.ensureAdminFromEnv();

const app = express();
app.use(express.json({ limit: '1mb' }));
app.use(express.static(path.join(__dirname, '..', 'public')));
app.use('/sprites', express.static(admin.SPRITE_DIR));

// ---- 계정 API ----
app.post('/api/register', (req, res) => res.json(auth.register(req.body.username, req.body.password)));
app.post('/api/login', (req, res) => res.json(auth.login(req.body.username, req.body.password)));
app.post('/api/logout', (req, res) => { auth.logout(req.body.token); res.json({ ok: true }); });
app.get('/api/me', (req, res) => {
  const user = auth.userFromToken((req.headers.authorization || '').replace(/^Bearer\s+/i, ''));
  res.json(user ? { ok: true, user } : { ok: false });
});
app.get('/api/leaderboard', (req, res) => {
  const page = Math.max(0, Math.floor(Number(req.query.page) || 0));
  res.json({ ok: true, ...require('./profile').leaderboard(page, req.query.compact === '1' ? 5 : 30, req.query.mode) });
});
app.post('/api/profile', (req, res) => {
  const user = auth.userFromToken((req.headers.authorization || '').replace(/^Bearer\s+/i, ''));
  if (!user) return res.status(401).json({ ok: false, error: '로그인 뒤에 저장할 수 있어요' });
  res.json(require('./profile').save(user.id, req.body));
});
app.post('/api/feedback', (req, res) => {
  const user = auth.userFromToken((req.headers.authorization || '').replace(/^Bearer\s+/i, ''));
  if (!user) return res.status(401).json({ ok: false, error: '로그인한 뒤 다시 보내 주세요' });
  const message = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
  if (!message || message.length > 1500) return res.status(400).json({ ok: false, error: '소감을 1~1,500자로 적어 주세요' });
  const at = Date.now();
  const count = db.prepare('SELECT COUNT(*) AS n FROM feedback WHERE user_id = ? AND created_at > ?').get(user.id, at - 60000).n;
  if (count >= 3) return res.status(429).json({ ok: false, error: '잠시 뒤 다시 보내 주세요' });
  db.prepare('INSERT INTO feedback (user_id, username, message, created_at) VALUES (?,?,?,?)').run(user.id, user.username, message, at);
  res.json({ ok: true });
});
// 게임 화면이 쓸 공개 수치 (등급 색 등) - 2단계 이후 사용
app.get('/api/public-config', (req, res) => {
  const v = config.getValues();
  res.json({ ok: true, cosmetics: v.cosmetics, teams: rooms.TEAMS, hats: rooms.SOLO_HATS, grades: v.tables.grades, items: v.tables.items, junk: v.tables.junk, shovels: v.tables.shovels, upgrades: v.tables.upgrades, coinflip: v.coinflip, upgradeMultiplier: v.combat.upgradeMultiplier,
    phase: { gatherSec: v.phase.gatherSec, battleSec: v.phase.battleSec, prepareSec: v.phase.prepareSec }, home: v.home, captureEnabled:Number(v.capture.enabled)!==0,
    audio: { sfx: Number(v.audio.sfxEnabled) !== 0, bgm: Number(v.audio.bgmEnabled) !== 0, volume: Number(v.audio.defaultVolume) } });
});

// 어드민에서 올린 PNG 목록 (게임 화면이 같은 이름의 그림을 바꿔 그림)
app.get('/api/sprites', (req, res) => {
  let list = [];
  try { list = require('fs').readdirSync(admin.SPRITE_DIR).filter(f => f.endsWith('.png')).map(f => f.slice(0, -4)); } catch (_) {}
  res.json({ ok: true, sprites: list });
});

app.use('/api/admin', admin.router);
app.get('/admin', (req, res) => res.sendFile(path.join(__dirname, '..', 'public', 'admin.html')));

const server = http.createServer(app);
const io = new Server(server, { pingInterval: 10000, pingTimeout: 8000 });
rooms.init(io);

// ---- 실시간 통신 ----
io.use((socket, next) => {
  const user = auth.userFromToken(socket.handshake.auth && socket.handshake.auth.token);
  if (!user) return next(new Error('AUTH'));
  socket.data.user = user;
  next();
});

io.on('connection', (socket) => {
  const user = socket.data.user;

  // 같은 계정으로 다른 탭/기기에서 접속하면 예전 연결을 끊습니다.
  for (const s of io.sockets.sockets.values()) {
    if (s.id !== socket.id && s.data.user && s.data.user.id === user.id) {
      s.emit('session:replaced');
      s.data.user = null;     // 예전 연결의 끊김 처리가 자리 정리를 하지 않도록
      s.disconnect(true);
    }
  }

  rooms.onConnect(socket);
  socket.emit('rooms:update', rooms.listRooms());

  const on = (ev, fn) => socket.on(ev, (payload, ack) => {
    try {
      const r = fn(payload || {});
      if (typeof ack === 'function') ack(r || { ok: true });
    } catch (e) {
      console.error(ev, e);
      if (typeof ack === 'function') ack({ ok: false, error: '서버 오류' });
    }
  });

  on('rooms:list', () => ({ ok: true, rooms: rooms.listRooms(), captureEnabled:Number(config.getConfig().settings.capture.items.enabled.value)!==0 }));
  on('room:create', (p) => rooms.createRoom(user, p));
  on('room:tutorial', (p) => rooms.startTutorial(user, p.outfit));
  on('room:join', (p) => rooms.joinRoom(user, String(p.roomId), p.outfit));
  on('room:spectate', (p) => rooms.spectate(user, String(p.roomId)));
  on('room:leave', () => rooms.leave(user));
  on('room:rejoin', () => rooms.rejoin(user));
  on('room:abandon', () => rooms.leave(user));
  on('room:ready', (p) => rooms.setReady(user, !!p.ready));
  on('room:switchTeam', (p) => rooms.switchTeam(user, String(p.team)));
  on('room:color', (p) => rooms.setColor(user, p));
  on('room:teamName', (p) => rooms.renameTeam(user, p.name));
  on('room:shuffle', () => rooms.shuffleTeams(user));
  on('room:addEmptyTeam', () => rooms.addEmptyTeam(auth.userFromToken(socket.handshake.auth.token)));
  on('room:settings', (p) => rooms.updateSettings(user, p));
  on('room:kick', (p) => rooms.kick(user, Number(p.userId)));
  on('room:start', () => rooms.start(user));
  on('room:state', () => {
    const m = rooms.membership.get(user.id); const r = m && rooms.rooms.get(m.roomId);
    return r ? { ok: true, state: rooms.fullState(r), role: m.role } : { ok: false };
  });
  on('admin:skipPhase', () => rooms.adminSkipPhase(user));
  on('admin:game', (p) => rooms.adminGame(auth.userFromToken(socket.handshake.auth.token), p));
  on('room:next', () => rooms.hostNext(user));
  on('room:remind', () => rooms.remind(user));
  on('chat', (p) => rooms.chat(user, p.text));
  // 3단계: 파기 / 상점 / 뽑기 / 금고 — { name, ...payload }
  on('game:act', (p) => rooms.gameAction(user, String(p.name || ''), p));
  // 이동 입력은 자주 오므로 응답(ack) 없이 처리
  socket.on('game:input', (p) => { try { if (socket.data.user) rooms.gameInput(socket.data.user, p || {}); } catch (e) { console.error('game:input', e); } });

  socket.on('disconnect', () => rooms.onDisconnect(socket));
});

const PORT = Number(process.env.PORT) || 3000;
server.listen(PORT, () => console.log(`WARISTMAS 서버 실행 중 → http://localhost:${PORT}  (어드민: /admin)`));
