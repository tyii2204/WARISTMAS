/**
 * admin.js
 * ---------------------------------------------------------------
 * 어드민 전용 API (/api/admin/...)
 * - 모든 요청은 로그인 토큰 + 어드민 권한을 서버에서 확인합니다.
 * - 수치 조회/저장, 기본값 초기화, 변경 기록/되돌리기, 프리셋, 계정 관리, 방 관리,
 *   스프라이트(16x16 PNG) 업로드
 */
const express = require('express');
const fs = require('fs');
const path = require('path');
const auth = require('./auth');
const config = require('./config');
const rooms = require('./rooms');
const { DATA_DIR } = require('./db');

const SPRITE_DIR = path.join(DATA_DIR, 'sprites');
fs.mkdirSync(SPRITE_DIR, { recursive: true });

const router = express.Router();

router.use((req, res, next) => {
  const token = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  const user = auth.userFromToken(token);
  if (!user) return res.status(401).json({ ok: false, error: '로그인이 필요합니다' });
  if (!user.isAdmin) return res.status(403).json({ ok: false, error: '어드민만 들어올 수 있습니다' });
  req.user = user;
  next();
});

router.get('/me', (req, res) => res.json({ ok: true, user: req.user }));

// ---- 수치 ----
router.get('/config', (req, res) => res.json({ ok: true, config: config.getConfig() }));
router.post('/config', (req, res) => res.json(config.saveConfig(req.body.config || {}, req.user.username, String(req.body.summary || '수치 수정').slice(0, 80))));
router.post('/config/reset', (req, res) => res.json(config.resetToDefaults(req.user.username)));
router.get('/config/log', (req, res) => res.json({ ok: true, log: config.listLog(100) }));
router.post('/config/revert/:id', (req, res) => res.json(config.revertTo(Number(req.params.id), req.user.username)));

// ---- 프리셋 ----
router.get('/presets', (req, res) => res.json({ ok: true, presets: config.listPresets() }));
router.post('/presets', (req, res) => {
  const name = String(req.body.name || '').trim().slice(0, 30);
  if (!name) return res.json({ ok: false, error: '이름을 입력하세요' });
  config.savePreset(name); res.json({ ok: true });
});
router.post('/presets/load', (req, res) => res.json(config.loadPreset(String(req.body.name || ''), req.user.username)));
router.post('/presets/delete', (req, res) => { config.deletePreset(String(req.body.name || '')); res.json({ ok: true }); });

// ---- 계정 ----
router.get('/users', (req, res) => res.json({ ok: true, users: auth.listUsers() }));
router.post('/users/:id/admin', (req, res) => {
  if (Number(req.params.id) === req.user.id && !req.body.isAdmin) return res.json({ ok: false, error: '자기 자신의 어드민 권한은 해제할 수 없습니다' });
  auth.setAdmin(Number(req.params.id), !!req.body.isAdmin); res.json({ ok: true });
});
router.post('/users/:id/password', (req, res) => res.json(auth.resetPassword(Number(req.params.id), req.body.password)));
router.post('/users/:id/delete', (req, res) => {
  if (Number(req.params.id) === req.user.id) return res.json({ ok: false, error: '자기 자신은 삭제할 수 없습니다' });
  auth.deleteUser(Number(req.params.id)); res.json({ ok: true });
});

// ---- 방 ----
router.get('/rooms', (req, res) => res.json({ ok: true, rooms: [...rooms.rooms.values()].map(r => rooms.fullState(r)) }));
router.post('/rooms/:id/close', (req, res) => res.json(rooms.adminCloseRoom(req.params.id)));

// ---- 스프라이트 (16x16 PNG) ----
router.get('/sprites', (req, res) => res.json({ ok: true, sprites: fs.readdirSync(SPRITE_DIR).filter(f => f.endsWith('.png')) }));
router.post('/sprites', express.json({ limit: '200kb' }), (req, res) => {
  const id = String(req.body.id || '').trim();
  if (!/^[A-Za-z0-9_-]{1,40}$/.test(id)) return res.json({ ok: false, error: 'ID는 영문/숫자/_/- 만 가능합니다' });
  const b64 = String(req.body.data || '').replace(/^data:image\/png;base64,/, '');
  const buf = Buffer.from(b64, 'base64');
  const isPng = buf.length > 24 && buf.slice(1, 4).toString() === 'PNG';
  if (!isPng) return res.json({ ok: false, error: 'PNG 파일만 올릴 수 있습니다' });
  const w = buf.readUInt32BE(16), h = buf.readUInt32BE(20);
  const okSize = (w === 16 && h === 16) || (w === 16 && h === 32);
  if (!okSize) return res.json({ ok: false, error: `크기가 ${w}x${h} 입니다. 16x16 (캐릭터는 16x32) 만 가능합니다` });
  fs.writeFileSync(path.join(SPRITE_DIR, id + '.png'), buf);
  res.json({ ok: true });
});
router.post('/sprites/:id/delete', (req, res) => {
  const f = path.join(SPRITE_DIR, path.basename(req.params.id) + '.png');
  if (fs.existsSync(f)) fs.unlinkSync(f);
  res.json({ ok: true });
});

module.exports = { router, SPRITE_DIR };
