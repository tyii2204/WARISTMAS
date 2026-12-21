/**
 * rooms.js
 * ---------------------------------------------------------------
 * 방 / 대기실 / 관전 / 재접속 관리 (게임 서버의 핵심 뼈대)
 *
 * 방 상태 흐름
 *   lobby(대기실) → countdown(시작 카운트다운) → playing(게임 중) → lobby(게임 끝나면 대기실로)
 *
 * 게임 중 라운드 흐름 (1단계는 흐름만, 실제 플레이는 2단계 이후)
 *   gather(채집, 시간제) → prepare(준비/상점, 시간 제한 없음, 전원 준비완료 시 진행)
 *   → battle(전투, 시간제) → result(결과) → 다음 라운드 ... → 최종 결과
 *
 * 재접속
 *   - 게임 중 연결이 끊기면 자리를 reconnectGraceSec 동안 유지합니다.
 *   - 다시 로그인/접속하면 "이전 게임에 참가하시겠습니까?" 를 띄웁니다.
 *   - 대기실에서 끊기면 lobbyGraceSec 동안 자리 유지 (새로고침 대비, 자동 복귀).
 */
const crypto = require('crypto');
const config = require('./config');
const Game = require('./game');
const Avatar = require('../public/js/avatar');
const Profile = require('./profile');
const Eco = require('./economy');
const Capture = require('./capture');

const TEAMS = [
  { id: 'yellow', name: '옐로', color: '#f5c542' },
  { id: 'green', name: '그린', color: '#43b35a' },
  { id: 'blue', name: '블루', color: '#3d7ff0' },
  { id: 'red', name: '레드', color: '#e5483f' },
  { id: 'brown', name: '브라운', color: '#9a6b4f' }
];
// 개인전은 최대 8명이라 팀 색 5개 + 추가 3색으로 모자 색을 나눕니다.
const SOLO_HATS = [...TEAMS, { id: 'mint', name: '민트', color: '#36c7b5' }, { id: 'purple', name: '퍼플', color: '#9b6be0' }, { id: 'pink', name: '핑크', color: '#ed73a6' }, { id: 'orange', name: '주황', color: '#ef8137' }, { id: 'slate', name: '은청', color: '#6d94ad' }];
const roomTeams = room => TEAMS.slice(0, room.settings.teamCount).map(t => {
  const lead = room.teamLeaders?.[t.id], color = SOLO_HATS.find(h => h.id === room.teamColors?.[t.id]);
  return { ...t, name: room.teamNames?.[t.id] || color?.name || t.name, color: color?.color || t.color, leaderId: room.players.get(lead)?.team === t.id ? lead : null };
});
function drawTeamLeaders(room) {
  const previous = room.teamRosters || {}, rosters = {}, leaders = {};
  if (room.settings.mode === 'team') for (const { id } of TEAMS.slice(0, room.settings.teamCount)) {
    const members = [...room.players.values()].filter(p => p.team === id).map(p => p.userId).sort((a, b) => a - b);
    if (!members.length) continue;
    rosters[id] = members.join(',');
    leaders[id] = previous[id] === rosters[id] ? room.teamLeaders[id] : members[crypto.randomInt(members.length)];
  }
  room.teamRosters = rosters;
  room.teamLeaders = leaders;
}

const rooms = new Map();        // roomId -> room
const membership = new Map();   // userId -> { roomId, role: 'player' | 'spectator' }
let io = null;

const now = () => Date.now();
const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const clampInt = (v, lo, hi, d) => { v = Math.round(Number(v)); return Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d; };

function init(ioInstance) { io = ioInstance; }

// ------------------------------------------------------------ 직렬화
function maxPlayersOf(room) {
  return room.settings.mode === 'team' ? room.settings.teamCount * room.settings.teamSize : room.settings.maxPlayers;
}

function summary(room) {
  const host = room.players.get(room.hostId);
  return {
    id: room.id, name: room.name, mode: room.settings.mode, variant: room.settings.variant, rounds: room.settings.rounds,
    players: room.players.size, maxPlayers: maxPlayersOf(room),
    spectators: room.spectators.size, maxSpectators: room.cfg.room.maxSpectators,
    status: room.status, hostName: host ? host.username : '-',
    teamCount: room.settings.teamCount, teamSize: room.settings.teamSize
  };
}

function fullState(room) {
  return {
    ...summary(room),
    hostId: room.hostId,
    settings: room.settings,
    limits: settingLimits(room.cfg),
    teams: room.settings.mode === 'team' ? roomTeams(room) : [],
    players: [...room.players.values()].map(p => ({
      userId: p.userId, username: p.username, team: p.team, hat: p.hat, ready: p.ready, outfit: p.outfit, level: p.level, title: p.title,
      connected: p.connected, isHost: p.userId === room.hostId,
      reconnectLeft: p.connected ? 0 : Math.max(0, Math.ceil((p.graceUntil - now()) / 1000))
    })),
    spectatorList: [...room.spectators.values()].map(s => ({ userId: s.userId, username: s.username })),
    countdownEndsAt: room.countdownEndsAt || null,
    game: room.game ? {
      round: room.game.round, totalRounds: room.settings.rounds, phase: room.game.phase, night: !!room.game.night,
      phaseEndsAt: room.game.phaseEndsAt, sunriseAt: room.game.sunriseAt, sunSpan: room.game.sunSpan, prepareReady: [...room.game.prepareReady],
      results: room.game.results, nextReady: [...(room.game.nextReady || [])], final: room.game.final || null, tiebreak: room.game.phase === 'battle' && !!room.game.tiebreak, meltDuel: room.game.phase === 'battle' && !!room.game.tiebreak?.melt, duelSides: room.game.phase === 'battle' ? room.game.tiebreak?.sides : undefined,
      tutorial: room.tutorial ? { step: room.tutorial.step, n: GUIDE.indexOf(room.tutorial.step) + 1, total: GUIDE.length - 1, text: room.cfg.tutorial[room.tutorial.step] } : null
    } : null,
    serverNow: now()
  };
}

function settingLimits(cfg) {
  const r = cfg.room;
  return {
    soloMin: r.soloMinPlayers, soloMax: r.soloMaxPlayers,
    teamCountMin: r.teamMinCount, teamCountMax: r.teamMaxCount,
    teamSizeMin: r.teamMinPerTeam, teamSizeMax: r.teamMaxPerTeam,
    rounds: [3, 5, 7]
  };
}

function broadcastList() { if (io) io.to('lobby').emit('rooms:update', listRooms()); }
function broadcastRoom(room) { if (io) io.to('room:' + room.id).emit('room:state', fullState(room)); broadcastList(); }
function listRooms() { return [...rooms.values()].filter(r => !r.tutorial).map(summary); }

// ------------------------------------------------------------ 방 설정
function sanitizeSettings(input, cfg, prev) {
  const r = cfg.room;
  const base = prev || {
    mode: 'solo', rounds: r.defaultRounds, maxPlayers: r.soloMaxPlayers,
    teamCount: 2, teamSize: r.teamMaxPerTeam,
    gatherSec: cfg.phase.gatherSec, battleSec: cfg.phase.battleSec, prepareSec: cfg.phase.prepareSec
  };
  const s = { ...base };
  if (input.mode === 'solo' || input.mode === 'team') s.mode = input.mode;
  s.variant = prev?.variant || (input.variant === 'capture' ? 'capture' : 'original');
  s.survival = prev?.survival ?? !!cfg.phase.snowmanSurvival;
  if (s.variant === 'capture') s.mode = 'team';
  if ([3, 5, 7].includes(Number(input.rounds))) s.rounds = Number(input.rounds);
  if (input.maxPlayers !== undefined) s.maxPlayers = clampInt(input.maxPlayers, r.soloMinPlayers, r.soloMaxPlayers, s.maxPlayers);
  if (input.teamCount !== undefined) s.teamCount = clampInt(input.teamCount, r.teamMinCount, r.teamMaxCount, s.teamCount);
  if (input.teamSize !== undefined) s.teamSize = clampInt(input.teamSize, r.teamMinPerTeam, r.teamMaxPerTeam, s.teamSize);
  if (input.gatherSec !== undefined) s.gatherSec = clampInt(input.gatherSec, 30, 900, s.gatherSec);
  if (input.battleSec !== undefined) s.battleSec = clampInt(input.battleSec, 30, 900, s.battleSec);
  if (input.prepareSec !== undefined) s.prepareSec = clampInt(input.prepareSec, 10, 600, s.prepareSec);
  if (s.variant === 'capture') { s.gatherSec = 0; s.battleSec = Math.round(cfg.capture.battleSec); }
  return s;
}

// ------------------------------------------------------------ 팀 / 모자 배정
function assignTeamFor(room, player) {
  if (room.settings.mode === 'team') {
    const teams = TEAMS.slice(0, room.settings.teamCount);
    const counts = teams.map(t => ({ t, n: [...room.players.values()].filter(p => p !== player && p.team === t.id).length }));
    const open = counts.filter(c => c.n < room.settings.teamSize);
    const minN = Math.min(...open.map(c => c.n));
    const pick = shuffle(open.filter(c => c.n === minN))[0];
    player.team = pick ? pick.t.id : teams[0].id;
    player.hat = player.team;
  } else {
    player.team = null;
    const used = new Set([...room.players.values()].filter(p => p !== player).map(p => p.hat));
    const free = SOLO_HATS.filter(h => !used.has(h.id));
    player.hat = (shuffle(free)[0] || SOLO_HATS[0]).id;
  }
}

function reassignAll(room) {
  const list = shuffle([...room.players.values()]);
  list.forEach(p => { p.team = null; p.hat = null; });
  list.forEach(p => assignTeamFor(room, p));
}

// ------------------------------------------------------------ 입장 / 퇴장
function attachSocket(socket, room) {
  socket.leave('lobby');
  socket.join('room:' + room.id);
  socket.data.roomId = room.id;
  if (room.game && room.game.world) {
    socket.emit('game:world', Game.worldPayload(room));
    if (socket.data.user) Game.sendMe(room, socket.data.user.id);
  }
}

function detachSocket(socket) {
  if (!socket) return;
  if (socket.data.roomId) socket.leave('room:' + socket.data.roomId);
  socket.data.roomId = null;
  socket.join('lobby');
}

function socketOf(userId) {
  if (!io) return null;
  for (const s of io.sockets.sockets.values()) if (s.data.user && s.data.user.id === userId) return s;
  return null;
}

function createRoom(user, input, tutorial = false) {
  if (membership.has(user.id)) return { ok: false, error: '이미 다른 방에 있습니다' };
  const cfg = config.getValues();           // 이 순간의 수치를 방에 복사 (진행 중 변경 영향 없음)
  if (input?.variant === 'capture' && Number(cfg.capture.enabled) === 0) return { ok:false, error:'지금은 쟁탈전 방을 만들 수 없어요' };
  if (rooms.size >= cfg.room.maxRooms) return { ok: false, error: '방이 너무 많습니다. 잠시 뒤 다시 시도하세요' };
  const name = String(input.name || '').trim().slice(0, 20) || `${user.username}의 방`;
  const room = {
    id: crypto.randomBytes(4).toString('hex'),
    name, hostId: user.id, cfg,
    settings: sanitizeSettings(input || {}, cfg),
    status: 'lobby', players: new Map(), spectators: new Map(),
    game: null, timers: {}, createdAt: now(), tutorial: tutorial ? { step: 'move' } : null
  };
  rooms.set(room.id, room);
  const res = joinRoom(user, room.id, input.outfit);
  if (!res.ok) rooms.delete(room.id);
  return res.ok ? { ok: true, roomId: room.id } : res;
}

function joinRoom(user, roomId, outfit) {
  const room = rooms.get(roomId);
  if (!room) return { ok: false, error: '방이 없습니다' };
  const m = membership.get(user.id);
  if (m && m.roomId === roomId && m.role === 'player') return rejoin(user);
  if (m) return { ok: false, error: '이미 다른 방에 있습니다' };
  if (room.tutorial && room.hostId !== user.id) return { ok: false, error: '혼자 진행하는 연습이에요' };
  if (room.status !== 'lobby') return { ok: false, error: '이미 게임 중인 방입니다. 관전으로 들어가세요' };
  if (room.players.size >= maxPlayersOf(room)) return { ok: false, error: '방이 꽉 찼습니다' };

  const profile = Profile.get(user.id, room.cfg.cosmetics), preferred = Avatar.clean(outfit);
  const look = profile.outfit || (Avatar.allowed(room.cfg.cosmetics, preferred, profile.level, user.isAdmin) ? preferred : Avatar.clean(null));
  const player = { userId: user.id, username: user.username, team: null, hat: null, outfit: look, level: profile.level, title: look.title ? Avatar.titleOf(room.cfg.cosmetics, look.title) : null, ready: false, connected: true, graceUntil: 0 };
  assignTeamFor(room, player);
  room.players.set(user.id, player);
  drawTeamLeaders(room);
  membership.set(user.id, { roomId, role: 'player' });
  const s = socketOf(user.id); if (s) attachSocket(s, room);
  systemChat(room, `${user.username} 님이 들어왔습니다`);
  broadcastRoom(room);
  return { ok: true, roomId };
}

function spectate(user, roomId) {
  const room = rooms.get(roomId);
  if (room?.tutorial) return { ok: false, error: '혼자 진행하는 연습이에요' };
  if (!room) return { ok: false, error: '방이 없습니다' };
  if (membership.has(user.id)) return { ok: false, error: '이미 다른 방에 있습니다' };
  if (room.status === 'lobby') return { ok: false, error: '대기 중인 방은 관전할 수 없습니다. 게임이 시작되면 관전할 수 있어요' };
  if (room.spectators.size >= room.cfg.room.maxSpectators) return { ok: false, error: `관전 자리가 꽉 찼습니다 (최대 ${room.cfg.room.maxSpectators}명)` };
  room.spectators.set(user.id, { userId: user.id, username: user.username });
  membership.set(user.id, { roomId, role: 'spectator' });
  const s = socketOf(user.id); if (s) attachSocket(s, room);
  broadcastRoom(room);
  return { ok: true, roomId };
}

/** 자발적으로 나가기 (또는 재접속 포기) */
function leave(user) {
  const m = membership.get(user.id);
  if (!m) return { ok: true };
  const room = rooms.get(m.roomId);
  membership.delete(user.id);
  detachSocket(socketOf(user.id));
  if (!room) return { ok: true };
  if (m.role === 'spectator') { room.spectators.delete(user.id); broadcastRoom(room); return { ok: true }; }
  removePlayer(room, user.id, '나갔습니다');
  return { ok: true };
}

function removePlayer(room, userId, why) {
  const p = room.players.get(userId);
  if (!p) return;
  clearTimeout(p.graceTimer);
  room.players.delete(userId);
  drawTeamLeaders(room);
  membership.delete(userId);
  if (room.game && room.game.names) { room.game.names[userId] = p.username; room.game.sideOfLeft[userId] = room.settings.mode === 'team' ? p.team : 'p' + userId; }
  systemChat(room, `${p.username} 님이 ${why}`);
  if (room.hostId === userId) {
    const next = [...room.players.values()].find(x => x.connected) || [...room.players.values()][0];
    room.hostId = next ? next.userId : null;
    if (next) systemChat(room, `${next.username} 님이 새 방장이 되었습니다`);
  }
  if (room.players.size === 0) return destroyRoom(room);
  checkEmpty(room);
  if (room.status === 'countdown') cancelCountdown(room, '인원이 바뀌어 시작이 취소되었습니다');
  if (room.status === 'playing') checkPrepareDone(room);
  broadcastRoom(room);
}

/** 모두 연결이 끊긴 방은 emptyRoomSec(약 15초, 새로고침 대비) 뒤에 지움 */
function checkEmpty(room) {
  clearTimeout(room.timers.empty);
  if (!rooms.has(room.id) || [...room.players.values()].some(p => p.connected)) return;
  const sec = Math.max(0, Number(room.cfg.room.emptyRoomSec ?? 15));
  room.timers.empty = setTimeout(() => {
    if (rooms.has(room.id) && ![...room.players.values()].some(p => p.connected)) destroyRoom(room);
  }, sec * 1000);
}

function destroyRoom(room) {
  Object.values(room.timers).forEach(t => { clearTimeout(t); clearInterval(t); });
  for (const s of room.spectators.values()) { membership.delete(s.userId); const sk = socketOf(s.userId); if (sk) { detachSocket(sk); sk.emit('room:closed', '방이 닫혔습니다'); } }
  for (const p of room.players.values()) { clearTimeout(p.graceTimer); membership.delete(p.userId); }
  rooms.delete(room.id);
  broadcastList();
}

// ------------------------------------------------------------ 연결 / 끊김 / 재접속
/** 소켓이 새로 연결되었을 때: 재접속 대상인지 확인 */
function onConnect(socket) {
  const user = socket.data.user;
  const m = membership.get(user.id);
  if (!m) { socket.join('lobby'); return; }
  const room = rooms.get(m.roomId);
  if (!room) { membership.delete(user.id); socket.join('lobby'); return; }
  if (m.role === 'spectator') { room.spectators.delete(user.id); membership.delete(user.id); socket.join('lobby'); broadcastRoom(room); return; }
  const p = room.players.get(user.id);
  if (!p) { membership.delete(user.id); socket.join('lobby'); return; }
  if (room.status === 'lobby') {
    // 대기실에서 새로고침한 경우: 자동 복귀
    rejoin(user);
  } else {
    socket.join('lobby');
    socket.emit('reconnect:available', { roomId: room.id, roomName: room.name, round: room.game ? room.game.round : 0, secondsLeft: Math.max(0, Math.ceil((p.graceUntil - now()) / 1000)) });
  }
}

function rejoin(user) {
  const m = membership.get(user.id);
  if (!m || m.role !== 'player') return { ok: false, error: '돌아갈 게임이 없습니다' };
  const room = rooms.get(m.roomId);
  const p = room && room.players.get(user.id);
  if (!p) { membership.delete(user.id); return { ok: false, error: '자리가 사라졌습니다' }; }
  clearTimeout(p.graceTimer);
  const wasDisconnected = !p.connected;
  p.connected = true; p.graceUntil = 0;
  clearTimeout(room.timers.empty);
  const s = socketOf(user.id); if (s) attachSocket(s, room);
  if (wasDisconnected && room.status !== 'lobby') systemChat(room, `${p.username} 님이 다시 접속했습니다`);
  broadcastRoom(room);
  return { ok: true, roomId: room.id };
}

function onDisconnect(socket) {
  const user = socket.data.user;
  if (!user) return;
  // 같은 계정이 다른 탭에서 이미 다시 연결했다면 무시
  const other = socketOf(user.id);
  if (other && other.id !== socket.id) return;
  const m = membership.get(user.id);
  if (!m) return;
  const room = rooms.get(m.roomId);
  if (!room) { membership.delete(user.id); return; }
  if (m.role === 'spectator') { room.spectators.delete(user.id); membership.delete(user.id); broadcastRoom(room); return; }
  const p = room.players.get(user.id);
  if (!p) return;
  const grace = (room.status === 'lobby' ? room.cfg.room.lobbyGraceSec : room.cfg.room.reconnectGraceSec) * 1000;
  p.connected = false; p.ready = room.status === 'lobby' ? false : p.ready;
  p.graceUntil = now() + grace;
  clearTimeout(p.graceTimer);
  p.graceTimer = setTimeout(() => removePlayer(room, user.id, room.status === 'lobby' ? '연결이 끊겨 나갔습니다' : '재접속 시간이 지나 게임에서 빠졌습니다'), grace);
  if (room.status === 'countdown') cancelCountdown(room, `${p.username} 님의 연결이 끊겨 시작이 취소되었습니다`);
  if (room.status !== 'lobby') systemChat(room, `${p.username} 님의 연결이 끊겼습니다 (${Math.round(grace / 1000)}초 안에 재접속 가능)`);
  checkEmpty(room);
  if (!rooms.has(room.id)) return;
  checkResultReady(room);
  broadcastRoom(room);
}

// ------------------------------------------------------------ 대기실 동작
function roomOfPlayer(user) {
  const m = membership.get(user.id);
  if (!m || m.role !== 'player') return null;
  return rooms.get(m.roomId) || null;
}

function setReady(user, ready) {
  const room = roomOfPlayer(user);
  if (!room) return { ok: false, error: '방에 없습니다' };
  if (room.status === 'playing' && room.game && room.game.phase === 'prepare') {
    if (room.tutorial) {
      if (room.tutorial.step !== 'interest') return { ok: false, error: '먼저 연습 안내를 따라 해 보세요' };
      setPhase(room, 'battle', 0);
      Eco.vaultOf(room, 'practice').gold = 300;
      tutorialStep(room, 'snowman');
      return { ok: true };
    }
    if (ready) room.game.prepareReady.add(user.id); else room.game.prepareReady.delete(user.id);
    checkPrepareDone(room);
    broadcastRoom(room);
    return { ok: true };
  }
  if (room.status !== 'lobby') return { ok: false, error: '지금은 바꿀 수 없습니다' };
  room.players.get(user.id).ready = !!ready;
  broadcastRoom(room);
  return { ok: true };
}

function switchTeam(user, teamId) {
  const room = roomOfPlayer(user);
  if (!room || room.status !== 'lobby') return { ok: false, error: '대기실에서만 가능합니다' };
  if (room.settings.mode !== 'team') return { ok: false, error: '팀전이 아닙니다' };
  if (!TEAMS.slice(0, room.settings.teamCount).some(t => t.id === teamId)) return { ok: false, error: '없는 팀입니다' };
  const n = [...room.players.values()].filter(p => p.team === teamId).length;
  if (n >= room.settings.teamSize) return { ok: false, error: '그 팀은 꽉 찼습니다' };
  const p = room.players.get(user.id);
  p.team = teamId; p.hat = teamId; p.ready = false;
  drawTeamLeaders(room);
  broadcastRoom(room);
  return { ok: true };
}

function setColor(user, p) {
  const room = roomOfPlayer(user), color = SOLO_HATS.find(h => h.id === p.color);
  if (!room || room.status !== 'lobby' || !color) return { ok: false, error: '대기실에서 사용할 수 있는 색을 골라 주세요' };
  if (room.settings.mode === 'team') {
    if (room.hostId !== user.id || !roomTeams(room).some(t => t.id === p.team)) return { ok: false, error: '방장만 팀 색을 바꿀 수 있어요' };
    const colors = (room.teamColors ||= {}), occupied = TEAMS.find(t => t.id !== p.team && (colors[t.id] || t.id) === color.id);
    if (occupied && roomTeams(room).some(t => t.id === occupied.id)) return { ok: false, error: '다른 팀에 지정된 색이에요' };
    if (occupied) colors[occupied.id] = colors[p.team] || p.team;
    colors[p.team] = color.id;
  } else {
    if ([...room.players.values()].some(q => q.userId !== user.id && q.hat === color.id)) return { ok: false, error: '이미 다른 플레이어가 쓰는 색이에요' };
    room.players.get(user.id).hat = color.id;
  }
  broadcastRoom(room); return { ok: true };
}

function renameTeam(user, name) {
  const room = roomOfPlayer(user), team = room?.players.get(user.id)?.team;
  if (room?.status !== 'lobby' || room.settings.mode !== 'team' || room.teamLeaders?.[team] !== user.id) return { ok: false, error: '대기실에서 자기 팀의 팀장만 이름을 바꿀 수 있어요' };
  const value = typeof name === 'string' ? name.trim() : '';
  if (!value || Array.from(value).length > 16 || /[\p{Cc}\u202a-\u202e\u2066-\u2069]/u.test(value)) return { ok: false, error: '팀 이름은 1~16글자로 입력해 주세요' };
  (room.teamNames ||= {})[team] = value;
  broadcastRoom(room);
  return { ok: true };
}

function hostOnly(user) {
  const room = roomOfPlayer(user);
  if (!room) return { error: '방에 없습니다' };
  if (room.hostId !== user.id) return { error: '방장만 할 수 있습니다' };
  return { room };
}

function shuffleTeams(user) {
  const { room, error } = hostOnly(user); if (error) return { ok: false, error };
  if (room.status !== 'lobby') return { ok: false, error: '대기실에서만 가능합니다' };
  reassignAll(room);
  drawTeamLeaders(room);
  room.players.forEach(p => { if (p.userId !== room.hostId) p.ready = false; });
  systemChat(room, '방장이 팀(모자 색)을 다시 랜덤 배정했습니다');
  broadcastRoom(room);
  return { ok: true };
}

function updateSettings(user, input) {
  const { room, error } = hostOnly(user); if (error) return { ok: false, error };
  if (room.status !== 'lobby') return { ok: false, error: '대기실에서만 바꿀 수 있습니다' };
  const next = sanitizeSettings(input || {}, room.cfg, room.settings);
  const nextMax = next.mode === 'team' ? next.teamCount * next.teamSize : next.maxPlayers;
  if (nextMax < room.players.size) return { ok: false, error: `지금 인원(${room.players.size}명)보다 적게 줄일 수 없습니다` };
  if (input.name !== undefined) room.name = String(input.name).trim().slice(0, 20) || room.name;
  const modeChanged = next.mode !== room.settings.mode || next.teamCount !== room.settings.teamCount || next.teamSize !== room.settings.teamSize;
  room.settings = next;
  if (modeChanged) reassignAll(room);
  drawTeamLeaders(room);
  room.players.forEach(p => { if (p.userId !== room.hostId) p.ready = false; });
  broadcastRoom(room);
  return { ok: true };
}

function addEmptyTeam(user) {
  if (!user?.isAdmin) return { ok: false, error: '관리자만 빈 팀을 추가할 수 있어요' };
  const room = roomOfPlayer(user);
  if (!room || room.status !== 'lobby' || room.settings.mode !== 'team') return { ok: false, error: '팀전 대기실에서만 추가할 수 있어요' };
  const cap = Math.min(TEAMS.length, room.cfg.room.teamMaxCount);
  if (room.settings.teamCount >= cap) return { ok: false, error: '팀을 더 추가할 수 없어요' };
  room.settings.teamCount++;
  room.includeEmptyTeams = true;
  broadcastRoom(room);
  return { ok: true };
}

function kick(user, targetId) {
  const { room, error } = hostOnly(user); if (error) return { ok: false, error };
  if (room.status !== 'lobby') return { ok: false, error: '대기실에서만 가능합니다' };
  if (targetId === user.id || !room.players.has(targetId)) return { ok: false, error: '대상이 없습니다' };
  const s = socketOf(targetId);
  removePlayer(room, targetId, '방에서 내보내졌습니다');
  if (s) { detachSocket(s); s.emit('room:closed', '방장이 방에서 내보냈습니다'); }
  return { ok: true };
}

/** 시작 가능 여부 검사 */
function canStart(room, hostIsAdmin) {
  const r = room.cfg.room;
  const players = [...room.players.values()];
  if (players.some(p => !p.connected)) return '연결이 끊긴 플레이어가 있습니다';
  if (players.some(p => p.userId !== room.hostId && !p.ready)) return '모두 준비완료를 눌러야 합니다';
  if (hostIsAdmin) return null;   // 어드민 방장은 혼자서도(인원·팀 수 상관없이) 시작 가능 — 테스트용
  if (room.settings.mode === 'solo') {
    if (players.length < r.soloMinPlayers) return `개인전은 최소 ${r.soloMinPlayers}명이 필요합니다`;
  } else {
    const counts = TEAMS.slice(0, room.settings.teamCount).map(t => players.filter(p => p.team === t.id).length);
    const used = counts.filter(n => n > 0);
    if (used.length < 2) return '최소 2팀이 필요합니다';
    if (used.some(n => n < r.teamMinPerTeam)) return `팀마다 최소 ${r.teamMinPerTeam}명이 필요합니다`;
  }
  return null;
}

function start(user) {
  const { room, error } = hostOnly(user); if (error) return { ok: false, error };
  if (room.status !== 'lobby') return { ok: false, error: '이미 시작했습니다' };
  const why = canStart(room, !!user.isAdmin); if (why) return { ok: false, error: why };
  if (user.isAdmin && room.settings.mode === 'team' && new Set([...room.players.values()].map(p => p.team)).size < 2) room.includeEmptyTeams = true;
  const sec = room.cfg.room.startCountdownSec;
  room.status = 'countdown';
  room.countdownEndsAt = now() + sec * 1000;
  room.timers.countdown = setTimeout(() => beginGame(room), sec * 1000);
  broadcastRoom(room);
  return { ok: true };
}

function cancelCountdown(room, msg) {
  clearTimeout(room.timers.countdown);
  room.status = 'lobby'; room.countdownEndsAt = null;
  systemChat(room, msg);
}

// ------------------------------------------------------------ 게임 진행 (1단계: 단계/타이머 흐름만)
function beginGame(room) {
  room.status = 'playing'; room.countdownEndsAt = null;
  room.game = { matchId: crypto.randomUUID(), round: 0, phase: null, phaseEndsAt: null, prepareReady: new Set(), results: [] };
  Game.create(room, io, roomTeams(room), SOLO_HATS);
  // 눈사람이 한 팀만 남으면 시간 전에 전투 끝
  room.endBattle = () => { if (rooms.has(room.id) && room.game && room.game.phase === 'battle') { clearTimeout(room.timers.phase); onPhaseEnd(room); } };
  room.onMeltDuel = () => {
    clearTimeout(room.timers.phase);
    systemChat(room, '눈사람이 동시에 녹았어요! 모두 체력을 회복하고, 마지막까지 살아남은 팀이 이겨요. 부활은 없어요.');
    broadcastRoom(room);
  };
  // 한 팀만 남았지만 털 금고가 있을 때: 남은 전투 시간을 줄임
  room.shortenBattle = (sec) => {
    const g = room.game; if (!rooms.has(room.id) || !g || g.phase !== 'battle') return;
    const end = now() + sec * 1000;
    g.phaseEndsAt = end; clearTimeout(room.timers.phase);
    room.timers.phase = setTimeout(() => onPhaseEnd(room), Math.max(0, end - now()));
    systemChat(room, `한 팀만 남았어요! ${Math.round((end - now()) / 1000)}초 안에 탈락한 팀의 금고를 털 수 있어요`);
    broadcastRoom(room);
  };
  systemChat(room, '게임 시작!');
  nextRound(room);
}

function setPhase(room, phase, sec) {
  clearTimeout(room.timers.phase);
  room.game.phase = phase;
  if (phase === 'result') room.game.nextReady = new Set();
  room.game.phaseEndsAt = sec ? now() + sec * 1000 : null;
  Game.onPhase(room, phase);
  if (sec) room.timers.phase = setTimeout(() => onPhaseEnd(room), sec * 1000);
  broadcastRoom(room);
}

const GUIDE = ['move', 'sprint', 'dig', 'tackle', 'bag', 'board', 'sell', 'buy', 'upgrade', 'deposit', 'withdraw', 'interest', 'snowman', 'attack', 'special', 'ultimate', 'loot', 'carry', 'contribution', 'teamScore', 'done'];
const TUTORIAL_NEXT = { snowman: 'attack', contribution: 'teamScore', teamScore: 'done' };
const TUTORIAL_ACTIONS = {
  move: [], sprint: [], snowman: ['tutorialNext'], contribution: ['tutorialNext'], teamScore: ['tutorialNext'],
  dig: ['dig', 'digCancel'], tackle: ['tackle'], bag: ['tutorialBag'], board: ['board', 'tutorialBoardDone'],
  sell: ['shopCheck', 'sell'], buy: ['shopCheck', 'ammo'], upgrade: ['shopCheck', 'upgrade'],
  deposit: ['shopCheck', 'deposit'], withdraw: ['shopCheck', 'withdraw'], interest: [], attack: ['throw', 'chargeStart', 'dig', 'digCancel'],
  special: ['throw', 'chargeStart'], ultimate: ['ult'],
  loot: ['loot', 'lootCancel', 'lootTake'], carry: [], done: []
};
function tutorialStep(room, step) { room.tutorial.step = step; broadcastRoom(room); }
function startTutorial(user, outfit) {
  const r = createRoom(user, { name: '눈싸움 훈련소', outfit }, true);
  if (!r.ok) return r;
  const room = rooms.get(r.roomId), cfg = room.cfg;
  cfg.boss.chance = 0; cfg.snowman.meltTotalPct = 0; cfg.gather.lossMaxPct = 0; cfg.vault.lootSec = 1; cfg.vault.lootMinGold = 25; cfg.vault.interestPct = 30; cfg.vault.lootOnHit = 1;
  cfg.stamina.tackleCost = Math.min(cfg.stamina.tackleCost, cfg.stamina.max);
  cfg.shop.prepareInHQ = 1; cfg.reward.startGold = Math.max(500, (Number(cfg.tables.upgrades.find(r => r.level === 2)?.price) || 0) + (Number(cfg.tables.snowballs.find(r => r.id === 'basic')?.price) || 0) + 150);
  room.status = 'playing'; room.game = { round: 1, phase: null, prepareReady: new Set(), results: [] };
  Game.create(room, io, roomTeams(room), SOLO_HATS);
  setPhase(room, 'gather', 0);
  const g = room.game;
  const start = g.pos.get(user.id);
  const origin = { x: start.x, y: start.y };
  room.tutorialTick = () => {
    const step = room.tutorial.step, inv = Eco.invOf(room, user.id), s = g.pos.get(user.id);
    if (step === 'move' && s && Math.hypot(s.x - origin.x, s.y - origin.y) >= 12) tutorialStep(room, 'sprint');
    if (step === 'sprint' && s?.running) tutorialStep(room, 'dig');
    if (step === 'dig' && Eco.bagCount(inv)) tutorialStep(room, 'tackle');
    if (step === 'tackle' && room.tutorial.tackled && !s?.slide) tutorialStep(room, 'bag');
    if (step === 'attack' && g.tutorialBotDown) { inv.ammo.frost = Math.max(inv.ammo.frost || 0, 6); Game.sendMe(room, user.id); tutorialStep(room, 'special'); }
    if (step === 'loot' && s?.cargo && !s.loot) tutorialStep(room, 'carry');
    if (step === 'carry' && Eco.statOf(room, user.id).loot > 0) tutorialStep(room, 'contribution');
    else if (step === 'carry' && !s?.cargo) tutorialStep(room, 'loot');
  };
  return r;
}

function nextRound(room) {
  room.game.round += 1;
  room.game.prepareReady = new Set();
  room.game.sunriseAt = now();
  room.game.sunSpan = (Capture.enabled(room) ? room.settings.prepareSec + room.settings.battleSec : room.settings.gatherSec + room.settings.battleSec + 30) * 1000;
  if (Capture.enabled(room)) { Game.prepareCaptureRound(room); return setPhase(room, 'prepare', room.settings.prepareSec); }
  setPhase(room, 'gather', room.settings.gatherSec);
}

function onPhaseEnd(room) {
  if (!rooms.has(room.id) || !room.game) return;
  const g = room.game;
  if (g.phase === 'gather') return setPhase(room, 'prepare', room.settings.prepareSec);
  if (g.phase === 'prepare') return setPhase(room, 'battle', room.settings.battleSec);
  if (g.phase === 'battle') {
    if (g.tiebreak?.melt && g.tiebreak.sides.filter(id => !g.elim[id]).length > 1) return;
    // 1등 눈사람 HP가 같았던 팀만 생존전에 참가
    if (Game.survivalOn(room) && !Game.survivalComplete(room)) {
      g.phaseEndsAt = null;
      broadcastRoom(room);
      return;
    }
    const tied = !Capture.enabled(room) && !Game.survivalOn(room) && !g.tiebreak && !g.lootWindow && Game.tiedTop(room);
    const tb = Number(room.cfg.phase.tiebreakSec) || 0;
    if (tied && tb > 0) {
      Game.startDuel(room, tied);
      g.phaseEndsAt = now() + tb * 1000;
      room.timers.phase = setTimeout(() => onPhaseEnd(room), tb * 1000);
      const names = tied.map(id => (g.world.bases.find(b => b.id === id) || {}).name).join(', ');
      systemChat(room, `눈사람 HP 동점! 단판 생존전 ${tb}초 (${names}) — 한 명이 쓰러지면 팀 탈락, 부활은 없어요`);
      g.fx.push({ k: 'tiebreak', sides: tied, sec: tb });
      broadcastRoom(room);
      return;
    }
    const r = Game.battleResult(room); g.results.push(r);
    const name = (id) => (r.ranking.find(x => x.id === id) || {}).name;
    systemChat(room, r.draw ? (r.winners.length ? `${r.round}라운드 공동 승리: ${r.winners.map(name).join(', ')}` : `${r.round}라운드 무승부`) : r.winner ? `${r.round}라운드 승리: ${name(r.winner)}` : `${r.round}라운드 종료`);
    return setPhase(room, 'result', g.round >= room.settings.rounds ? room.cfg.phase.resultAutoSec : 10);
  }
  if (g.phase === 'result') {
    if (g.round >= room.settings.rounds) {
      g.final = Game.finalStandings(room);
      if (!room.tutorial) {
        Profile.award(g.matchId, g.final.players.filter(p => room.players.get(p.uid)?.connected), Capture.enabled(room) ? 'capture' : room.settings.mode);
        for (const p of room.players.values()) {
          const profile = Profile.get(p.userId, room.cfg.cosmetics); p.level = profile.level;
          socketOf(p.userId)?.emit('profile:xp', profile);
        }
      }
      const w = g.final.sides.filter(x => x.place === 1).map(x => x.name).join(', ');
      systemChat(room, `최종 우승: ${w}!`);
      return setPhase(room, 'final', room.cfg.phase.finalSec);
    }
    return nextRound(room);
  }
  if (g.phase === 'final') return endGame(room);
}

/** 결과 화면에서 방장이 다음으로 (다음 라운드 / 최종 순위 / 대기실로) */
function hostNext(user) {
  const m = membership.get(user.id); const room = m && rooms.get(m.roomId);
  if (!room || room.status !== 'playing' || !room.game) return { ok: false, error: '게임 중이 아닙니다' };
  if (m.role === 'player' && room.game.phase === 'result' && room.game.round < room.settings.rounds) {
    room.game.nextReady.add(user.id);
    if (!checkResultReady(room)) broadcastRoom(room);
    return { ok: true };
  }
  if (room.hostId !== user.id && !user.isAdmin) return { ok: false, error: '방장만 넘길 수 있어요' };
  if (!['result', 'final'].includes(room.game.phase)) return { ok: false, error: '지금은 넘길 수 없어요' };
  clearTimeout(room.timers.phase); onPhaseEnd(room);
  return { ok: true };
}

function checkResultReady(room) {
  const g = room.game;
  if (g?.phase !== 'result' || g.round >= room.settings.rounds) return false;
  const active = [...room.players.values()].filter(p => p.connected);
  if (!active.length || !active.every(p => g.nextReady.has(p.userId))) return false;
  onPhaseEnd(room);
  return true;
}

function remind(user) {
  const room = roomOfPlayer(user), g = room?.game;
  if (g?.phase !== 'prepare') return { ok: false, error: '준비 중에만 재촉할 수 있어요' };
  const waiting = prepareWaiting(room).filter(p => p.userId !== user.id);
  if (!waiting.length) return { ok: false, error: '재촉할 참가자가 없어요' };
  if (now() < (g.remindAt || 0)) return { ok: false, error: '잠시 뒤에 다시 보내 주세요' };
  g.remindAt = now() + 8000;
  for (const p of waiting) socketOf(p.userId)?.emit('game:remind', user.username);
  return { ok: true };
}

/** 준비 단계에서 아직 준비완료를 안 누른 접속자 */
function prepareWaiting(room) {
  const g = room.game;
  return [...room.players.values()].filter(p => p.connected && !g.prepareReady.has(p.userId));
}
/** 접속 중인 참가자 모두가 준비완료일 때 전투 시작 */
function checkPrepareDone(room) {
  if (checkResultReady(room)) return;
  const g = room.game;
  if (!g || g.phase !== 'prepare' || room.tutorial) return;
  if ([...room.players.values()].some(p => p.connected) && prepareWaiting(room).length === 0) setPhase(room, 'battle', room.settings.battleSec);
}

function endGame(room) {
  clearTimeout(room.timers.phase);
  systemChat(room, '게임이 끝났습니다! 대기실로 돌아갑니다');
  Game.stop(room);
  room.status = 'lobby'; room.game = null;
  // 연결이 끊긴 채로 남은 사람은 정리, 관전자는 방 목록으로
  for (const p of [...room.players.values()]) if (!p.connected) removePlayer(room, p.userId, '게임이 끝나 정리되었습니다');
  if (!rooms.has(room.id)) return;
  for (const s of [...room.spectators.values()]) { membership.delete(s.userId); const sk = socketOf(s.userId); if (sk) { detachSocket(sk); sk.emit('room:closed', '게임이 끝나 관전이 종료되었습니다'); } }
  room.spectators.clear();
  room.players.forEach(p => { p.ready = false; });
  room.cfg = config.getValues(); // 다음 게임은 최신 수치로
  broadcastRoom(room);
}

/** 어드민 테스트: 현재 단계 즉시 넘기기 */
function adminSkipPhase(user) {
  if (!user.isAdmin) return { ok: false, error: '어드민만 가능합니다' };
  const m = membership.get(user.id); const room = m && rooms.get(m.roomId);
  if (!room || room.status !== 'playing') return { ok: false, error: '게임 중인 방이 아닙니다' };
  if (room.game.phase === 'prepare') { setPhase(room, 'battle', room.settings.battleSec); return { ok: true }; }
  clearTimeout(room.timers.phase); onPhaseEnd(room);
  return { ok: true };
}
function adminGame(user, p) {
  if (!user?.isAdmin) return { ok: false, error: '관리자만 사용할 수 있어요' };
  const room = roomOfPlayer(user);
  if (!room?.game?.world) return { ok: false, error: '경기에서만 사용할 수 있어요' };
  return Game.adminAction(room, user.id, p);
}

/** 어드민 페이지: 방 강제 종료 */
function adminCloseRoom(roomId) {
  const room = rooms.get(roomId);
  if (!room) return { ok: false, error: '방이 없습니다' };
  for (const p of room.players.values()) { const s = socketOf(p.userId); if (s) { detachSocket(s); s.emit('room:closed', '어드민이 방을 닫았습니다'); } }
  destroyRoom(room);
  return { ok: true };
}

/** 2단계: 이동 입력 (방향만 받음) */
function gameInput(user, payload) {
  const room = roomOfPlayer(user);
  if (!room || room.status !== 'playing' || !room.game) return { ok: false };
  return Game.input(room, user.id, payload);
}

/** 3단계: 파기, 상점, 뽑기, 금고 */
function gameAction(user, name, payload) {
  const room = roomOfPlayer(user);
  if (!room || room.status !== 'playing' || !room.game) return { ok: false, error: '게임 중이 아니에요' };
  const step = room.tutorial?.step;
  if (step && (!TUTORIAL_ACTIONS[step].includes(name) || payload?.fromVault === true ||
    name === 'ammo' && payload?.id !== 'basic' || name === 'upgrade' && payload?.stat !== 'move' ||
    step === 'special' && name === 'throw' && payload?.ball !== 'frost' ||
    step === 'attack' && name === 'dig' && Eco.invOf(room, user.id).ammo.basic)) {
    return { ok: false, error: '지금은 위에 표시된 훈련만 할 수 있어요' };
  }
  if (name === 'tutorialNext' && TUTORIAL_NEXT[step]) { tutorialStep(room, TUTORIAL_NEXT[step]); return { ok: true }; }
  if (name === 'emote') {
    const s = room.game.pos.get(user.id), emoji = payload?.emoji;
    if (!s || !['gather', 'prepare', 'battle'].includes(room.game.phase) || !['❤️', '😠', '👍', '😛', '🏆'].includes(emoji)) return { ok: false };
    if (now() < (s.emoteAt || 0)) return { ok: false, error: '잠시 뒤에 다시 표현해 주세요' };
    s.emoteAt = now() + 2200;
    io.to('room:' + room.id).emit('game:emote', { uid: user.id, emoji });
    return { ok: true };
  }
  if (room.tutorial && room.tutorial.step === 'bag' && name === 'tutorialBag') { tutorialStep(room, 'board'); return { ok: true }; }
  if (room.tutorial && room.tutorial.step === 'board' && name === 'tutorialBoardDone' && room.tutorial.boardOpened) { tutorialStep(room, 'sell'); setPhase(room, 'prepare', 0); return { ok: true }; }
  const result = Game.action(room, user.id, name, payload);
  if (room.tutorial && result.ok) {
    if (step === 'tackle' && name === 'tackle') room.tutorial.tackled = true;
    if (step === 'board' && name === 'board') room.tutorial.boardOpened = true;
    if (step === 'sell' && name === 'sell') tutorialStep(room, 'buy');
    if (step === 'buy' && name === 'ammo') tutorialStep(room, 'upgrade');
    if (step === 'upgrade' && name === 'upgrade') tutorialStep(room, 'deposit');
    if (step === 'deposit' && name === 'deposit') {
      Eco.applyInterest(room); Game.sendMe(room, user.id); tutorialStep(room, 'withdraw');
    }
    if (step === 'withdraw' && name === 'withdraw') tutorialStep(room, 'interest');
    if (step === 'special' && name === 'throw') {
      room.game.pos.get(user.id).ult = room.cfg.combat.ultChargeNeeded;
      tutorialStep(room, 'ultimate');
    }
    if (step === 'ultimate' && name === 'ult') tutorialStep(room, 'loot');
  }
  return result;
}

// ------------------------------------------------------------ 채팅
function systemChat(room, text) { if (io) io.to('room:' + room.id).emit('chat', { system: true, text, at: now() }); }
function chat(user, text) {
  const m = membership.get(user.id); const room = m && rooms.get(m.roomId);
  if (!room) return;
  text = String(text || '').trim().slice(0, 120);
  if (!text) return;
  io.to('room:' + room.id).emit('chat', { from: user.username, spectator: m.role === 'spectator', text, at: now() });
}

function accountChanged(uid, { displayName, isAdmin, reset, levelChanged }) {
  const room = rooms.get(membership.get(uid)?.roomId), p = room?.players.get(uid), spectator = room?.spectators.get(uid), sk = socketOf(uid);
  if (displayName) {
    if (p) { p.username = displayName; if (room.game?.names) room.game.names[uid] = displayName; }
    if (spectator) spectator.username = displayName;
    const base = room?.game?.world?.bases.find(b => b.id === 'p' + uid);
    if (base) { base.name = displayName; const loot = room.game.lootable?.[base.id]; if (loot) loot.name = displayName; }
    if (sk?.data.user) sk.data.user.username = displayName;
  }
  if (isAdmin != null && sk?.data.user) sk.data.user.isAdmin = isAdmin;
  if (levelChanged && p) {
    const profile = Profile.get(uid, room.cfg.cosmetics);
    p.level = profile.level;
    p.outfit = profile.outfit || Avatar.clean(p.outfit);
    for (const k of [...Object.keys(Avatar.options), 'title']) if (Avatar.lockReason(room.cfg.cosmetics, k, p.outfit[k], p.level, !!isAdmin)) p.outfit[k] = 0;
    p.title = p.outfit.title ? Avatar.titleOf(room.cfg.cosmetics, p.outfit.title) : null;
  }
  if (p?.outfit?.title && isAdmin === false && Avatar.lockReason(room.cfg.cosmetics, 'title', p.outfit.title, p.level, false)) {
    p.outfit = { ...p.outfit, title: 0 }; p.title = null;
  }
  if (reset && sk) { sk.emit('session:revoked'); sk.disconnect(true); }
  else if (sk) sk.emit('profile:updated', { displayName, isAdmin });
  if (room) broadcastRoom(room);
}

module.exports = {
  init, TEAMS, SOLO_HATS, listRooms, createRoom, startTutorial, joinRoom, spectate, leave, rejoin,
  onConnect, onDisconnect, setReady, switchTeam, setColor, renameTeam, shuffleTeams, addEmptyTeam, updateSettings, kick, start,
  adminSkipPhase, adminGame, adminCloseRoom, hostNext, remind, chat, gameInput, gameAction, membership, rooms, fullState, summary, accountChanged
};
