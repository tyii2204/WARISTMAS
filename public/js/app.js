/**
 * app.js — 화면 흐름 (메인 → 로그인 → 방 목록 → 대기실 → 게임)
 * ---------------------------------------------------------------
 * 서버와는 Socket.IO 로 통신합니다. 서버가 모든 판정을 하고,
 * 이 파일은 받은 상태(state)를 화면에 그리기만 합니다.
 */
(function () {
  const $ = (s) => document.querySelector(s);
  const $$ = (s) => [...document.querySelectorAll(s)];
  const esc = (s) => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const state = {
    token: localStorage.getItem('waristmas_token'),
    user: null,
    socket: null,
    rooms: [],
    room: null,       // 현재 방 전체 상태
    role: null,       // 'player' | 'spectator'
    teams: [], hats: [],
    clockSkew: 0
  };

  // ---------------------------------------------------------- 공통 UI
  function show(screen) {
    $$('.screen').forEach(s => s.classList.toggle('active', s.id === 'screen-' + screen));
    state.screen = screen;
  }
  let toastTimer;
  function toast(msg, err) {
    const t = $('#toast'); t.textContent = msg; t.className = 'toast show' + (err ? ' err' : '');
    clearTimeout(toastTimer); toastTimer = setTimeout(() => t.className = 'toast', 2600);
  }
  function openModal(id) { $('#' + id).classList.remove('hidden'); }
  function closeModal(id) { $('#' + id).classList.add('hidden'); }
  $$('[data-close]').forEach(b => b.addEventListener('click', () => b.closest('.modal').classList.add('hidden')));
  function confirmBox(text) {
    return new Promise(res => {
      $('#confirm-text').textContent = text; openModal('modal-confirm');
      $('#confirm-yes').onclick = () => { closeModal('modal-confirm'); res(true); };
      $('#confirm-no').onclick = () => { closeModal('modal-confirm'); res(false); };
    });
  }
  const emit = (ev, data) => new Promise(res => {
    if (!state.socket || !state.socket.connected) return res({ ok: false, error: '서버에 연결되지 않았습니다' });
    state.socket.emit(ev, data || {}, res);
  });
  const hatColor = (id) => (state.hats.find(h => h.id === id) || state.teams.find(t => t.id === id) || { color: '#ccc' }).color;
  const teamInfo = (id) => state.teams.find(t => t.id === id) || { name: '-', color: '#ccc' };
  const fmtTime = (ms) => { const s = Math.max(0, Math.ceil(ms / 1000)); return String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0'); };
  const serverNow = () => Date.now() + state.clockSkew;

  // 도트 이미지 넣기
  $('.empty-snowman').style.backgroundImage = `url(${Pixel.dataURL('snowman')})`;
  $('.reconnect-icon').style.backgroundImage = `url(${Pixel.dataURL('snowman')})`;

  // ---------------------------------------------------------- 계정
  async function api(path, body) {
    const r = await fetch(path, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + (state.token || '') }, body: body ? JSON.stringify(body) : undefined });
    return r.json();
  }

  function renderMainUser() {
    const logged = !!state.user;
    $('#btn-login').classList.toggle('hidden', logged);
    $('#main-user').classList.toggle('hidden', !logged);
    if (logged) {
      $('#main-username').textContent = state.user.username + ' 님';
      $('#link-admin').classList.toggle('hidden', !state.user.isAdmin);
    }
    $('#mc-name').textContent = logged ? state.user.username : '손님 (로그인 필요)';
  }

  // ---------------------------------------------------------- 메인: 내 캐릭터 미리보기
  (function mainChar() {
    const cv = $('#main-char-cv'), c = cv.getContext('2d');
    const hats = ['#e5483f', '#f5c542', '#43b35a', '#3d7ff0', '#9a6b4f'];
    let hat = hats[0], dir = 0, f = 0, walk = true;
    $('#mc-hats').innerHTML = hats.map((h, i) => `<button style="background:${h}" class="${i ? '' : 'on'}" data-h="${h}"></button>`).join('');
    $$('#mc-hats button').forEach(b => b.addEventListener('click', () => { hat = b.dataset.h; $$('#mc-hats button').forEach(x => x.classList.toggle('on', x === b)); }));
    cv.addEventListener('click', () => { dir = (dir + 1) % 4; });
    let tile = null;
    setInterval(() => {
      if (state.screen !== 'main') return;
      if (!tile) { tile = Art.renderGround({ w: 4, h: 3, ground: 'ssgsbbbbssds', seed: 3 }); }
      c.imageSmoothingEnabled = false;
      c.drawImage(tile, 2, 2, 60, 44, 0, 0, 60, 44);
      c.drawImage(Art.tree(1, 1), -10, -16);
      c.drawImage(Art.bush(1), 44, 24);
      f = (f + 1) % 4;
      Art.drawCharacter(c, 32, 38, hat, dir, walk ? f : 0);
    }, 160);
  })();

  let authMode = 'login';
  $$('#modal-auth .tab').forEach(tab => tab.addEventListener('click', () => {
    authMode = tab.dataset.tab;
    $$('#modal-auth .tab').forEach(t => t.classList.toggle('active', t === tab));
    $('#auth-password2-wrap').classList.toggle('hidden', authMode !== 'register');
    $('#auth-submit').textContent = authMode === 'login' ? '로그인' : '가입하고 시작';
    $('#auth-error').textContent = '';
  }));

  $('#auth-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const username = $('#auth-username').value.trim(), password = $('#auth-password').value;
    if (authMode === 'register' && password !== $('#auth-password2').value) return $('#auth-error').textContent = '비밀번호 확인이 다릅니다';
    const r = await api(authMode === 'login' ? '/api/login' : '/api/register', { username, password });
    if (!r.ok) return $('#auth-error').textContent = r.error;
    state.token = r.token; state.user = r.user;
    localStorage.setItem('waristmas_token', r.token);
    closeModal('modal-auth'); $('#auth-password').value = ''; $('#auth-password2').value = '';
    renderMainUser(); connect();
    toast(`${r.user.username} 님 환영합니다! ❄`);
    if (afterLogin) { const f = afterLogin; afterLogin = null; f(); }
  });

  let afterLogin = null;
  $('#btn-login').addEventListener('click', () => openModal('modal-auth'));
  $('#btn-logout').addEventListener('click', async () => {
    await api('/api/logout', { token: state.token });
    localStorage.removeItem('waristmas_token');
    state.token = null; state.user = null;
    if (state.socket) state.socket.disconnect();
    state.socket = null;
    renderMainUser();
  });
  $('#btn-start').addEventListener('click', () => {
    if (!state.user) { afterLogin = goRooms; openModal('modal-auth'); return; }
    goRooms();
  });
  $$('[data-go="main"]').forEach(b => b.addEventListener('click', () => show('main')));

  // ---------------------------------------------------------- 소켓 연결
  function connect() {
    if (state.socket) state.socket.disconnect();
    const s = io({ auth: { token: state.token }, reconnection: true, reconnectionDelay: 800 });
    state.socket = s;
    s.on('connect', () => $('#conn-banner').classList.add('hidden'));
    s.on('disconnect', (reason) => { if (reason !== 'io client disconnect' && state.user) $('#conn-banner').classList.remove('hidden'); });
    s.on('connect_error', (err) => {
      if (err.message === 'AUTH') { localStorage.removeItem('waristmas_token'); state.token = null; state.user = null; renderMainUser(); show('main'); s.disconnect(); toast('다시 로그인해 주세요', true); }
    });
    s.on('session:replaced', () => { toast('다른 곳에서 같은 계정으로 접속해 연결을 넘겼어요', true); state.room = null; show('main'); });
    s.on('rooms:update', (list) => { state.rooms = list; if (state.screen === 'rooms') renderRooms(); });
    s.on('room:state', (st) => onRoomState(st));
    s.on('room:closed', (msg) => { state.room = null; state.role = null; toast(msg, true); goRooms(); });
    s.on('reconnect:available', (info) => {
      $('#reconnect-desc').textContent = `"${info.roomName}" 방 게임이 진행 중이에요 (라운드 ${info.round}). ${info.secondsLeft}초 안에 참가해야 자리가 유지됩니다.`;
      openModal('modal-reconnect');
    });
    s.on('chat', addChat);
    WGame.bind(s, () => state);
  }

  $('#btn-reconnect-yes').addEventListener('click', async () => {
    closeModal('modal-reconnect');
    const r = await emit('room:rejoin');
    if (!r.ok) { toast(r.error, true); goRooms(); }
  });
  $('#btn-reconnect-no').addEventListener('click', async () => {
    if (!await confirmBox('정말 이전 게임에서 나갈까요? 다시 돌아갈 수 없어요.')) return;
    closeModal('modal-reconnect');
    await emit('room:abandon');
  });

  // ---------------------------------------------------------- 방 목록
  async function goRooms() {
    show('rooms');
    const r = await emit('rooms:list');
    if (r.ok) { state.rooms = r.rooms; }
    renderRooms();
  }
  $('#btn-refresh').addEventListener('click', goRooms);

  const STATUS = { lobby: '대기중', countdown: '시작 중', playing: '게임중' };
  function renderRooms() {
    const list = $('#room-list');
    $('#room-empty').classList.toggle('hidden', state.rooms.length > 0);
    list.innerHTML = state.rooms.map(r => {
      const full = r.players >= r.maxPlayers;
      const canJoin = r.status === 'lobby' && !full;
      const canWatch = r.status !== 'lobby' && r.spectators < r.maxSpectators;
      const modeText = r.mode === 'team' ? `팀전 ${r.teamCount}팀` : '개인전';
      return `<div class="room-card glass">
        <div class="rc-top">
          <div class="rc-name">${esc(r.name)}</div>
          <span class="chip ${r.mode}">${modeText}</span>
          <span class="chip ${r.status}">${STATUS[r.status]}</span>
        </div>
        <div class="rc-meta">
          <span>인원 <b>${r.players}/${r.maxPlayers}</b></span>
          <span>라운드 <b>${r.rounds}</b></span>
          <span>방장 <b>${esc(r.hostName)}</b></span>
        </div>
        <div class="rc-actions">
          <button class="btn ${canJoin ? 'btn-primary' : 'btn-glass'}" data-join="${r.id}" ${canJoin ? '' : 'disabled'}>${full && r.status === 'lobby' ? '꽉 참' : '참가'}</button>
          <button class="btn btn-glass" data-watch="${r.id}" ${canWatch ? '' : 'disabled'}>관전 ${r.spectators}/${r.maxSpectators}</button>
        </div>
      </div>`;
    }).join('');
    list.querySelectorAll('[data-join]').forEach(b => b.addEventListener('click', async () => {
      const r = await emit('room:join', { roomId: b.dataset.join });
      if (!r.ok) toast(r.error, true);
    }));
    list.querySelectorAll('[data-watch]').forEach(b => b.addEventListener('click', async () => {
      const r = await emit('room:spectate', { roomId: b.dataset.watch });
      if (!r.ok) toast(r.error, true);
    }));
  }

  // ---------------------------------------------------------- 방 만들기 / 설정 모달
  const form = { mode: 'solo', rounds: 3, maxPlayers: 8, teamCount: 2, teamSize: 4, gatherSec: 180, battleSec: 300, transferSec: 5 };
  let limits = { soloMin: 2, soloMax: 8, teamCountMin: 2, teamCountMax: 5, teamSizeMin: 2, teamSizeMax: 4 };
  const STEP = {
    maxPlayers: () => [limits.soloMin, limits.soloMax, 1],
    teamCount: () => [limits.teamCountMin, limits.teamCountMax, 1],
    teamSize: () => [limits.teamSizeMin, limits.teamSizeMax, 1],
    gatherSec: () => [30, 900, 10], battleSec: () => [30, 900, 10], transferSec: () => [0, 60, 0.5]
  };
  $$('.stepper').forEach(st => {
    const id = st.dataset.id;
    st.innerHTML = `<button type="button" data-d="-1">−</button><output></output><button type="button" data-d="1">+</button>`;
    st.querySelectorAll('button').forEach(b => b.addEventListener('click', () => {
      const [lo, hi, step] = STEP[id]();
      form[id] = Math.min(hi, Math.max(lo, Math.round((form[id] + step * Number(b.dataset.d)) * 10) / 10));
      renderForm();
    }));
  });
  function bindSeg(sel, key, cast) {
    $$(sel + ' button').forEach(b => b.addEventListener('click', () => { form[key] = cast(b.dataset.v); renderForm(); }));
  }
  bindSeg('#rf-mode', 'mode', String); bindSeg('#rf-rounds', 'rounds', Number);
  function renderForm() {
    $$('#rf-mode button').forEach(b => b.classList.toggle('active', b.dataset.v === form.mode));
    $$('#rf-rounds button').forEach(b => b.classList.toggle('active', Number(b.dataset.v) === form.rounds));
    $$('.solo-only').forEach(e => e.classList.toggle('hidden', form.mode !== 'solo'));
    $$('.team-only').forEach(e => e.classList.toggle('hidden', form.mode !== 'team'));
    $$('.stepper').forEach(st => st.querySelector('output').textContent = form[st.dataset.id]);
  }

  let roomModalMode = 'create';
  $('#btn-create').addEventListener('click', () => {
    roomModalMode = 'create';
    $('#room-modal-title').textContent = '방 만들기'; $('#rf-submit').textContent = '만들기';
    $('#rf-name').value = `${state.user.username}의 방`; $('#room-error').textContent = '';
    renderForm(); openModal('modal-room');
  });
  $('#btn-edit-settings').addEventListener('click', () => {
    const r = state.room; if (!r) return;
    roomModalMode = 'edit'; Object.assign(form, r.settings); limits = r.limits;
    $('#room-modal-title').textContent = '게임 설정'; $('#rf-submit').textContent = '저장';
    $('#rf-name').value = r.name; $('#room-error').textContent = '';
    renderForm(); openModal('modal-room');
  });
  $('#room-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const payload = { ...form, name: $('#rf-name').value };
    const r = await emit(roomModalMode === 'create' ? 'room:create' : 'room:settings', payload);
    if (!r.ok) return $('#room-error').textContent = r.error;
    closeModal('modal-room');
  });

  // ---------------------------------------------------------- 방 상태 수신
  function onRoomState(st) {
    state.clockSkew = st.serverNow - Date.now();
    const prevStatus = state.room && state.room.status;
    state.room = st;
    const isPlayer = st.players.some(p => p.userId === state.user.id);
    state.role = isPlayer ? 'player' : 'spectator';
    if (st.limits) limits = st.limits;
    if (!prevStatus) { $('#chat-log').innerHTML = ''; $('#game-chat-log').innerHTML = ''; }
    if (st.status === 'playing') { show('game'); renderGame(); }
    else { show('lobby'); renderLobby(); }
    if (st.status === 'countdown' && prevStatus !== 'countdown') runCountdown();
  }

  // ---------------------------------------------------------- 대기실
  function playerCard(p, r, big) {
    const me = p.userId === state.user.id;
    const canKick = r.hostId === state.user.id && !me && r.status === 'lobby';
    const stateText = !p.connected ? `연결 끊김 (${p.reconnectLeft}초)` : p.isHost ? '방장' : p.ready ? '준비완료' : '대기 중';
    return `<div class="pcard ${me ? 'me' : ''} ${p.connected ? '' : 'off'}" data-uid="${p.userId}">
      <canvas data-hat="${p.hat}" width="16" height="32"></canvas>
      <div style="min-width:0">
        <div class="pc-name">${p.isHost ? '<span class="pc-crown">♛</span>' : ''}${esc(p.username)}${me ? ' (나)' : ''}</div>
        <div class="pc-state ${p.ready && !p.isHost ? 'ready' : ''}">${stateText}</div>
      </div>
      ${canKick ? `<button class="pc-kick" data-kick="${p.userId}" title="내보내기">✕</button>` : ''}
    </div>`;
  }

  function paintCharacters(root) {
    root.querySelectorAll('canvas[data-hat]').forEach(cv => {
      const ctx = cv.getContext('2d'); ctx.clearRect(0, 0, 16, 32);
      Pixel.draw(ctx, 'player', 0, 0, 1, { hat: hatColor(cv.dataset.hat) });
    });
  }

  function renderLobby() {
    const r = state.room; const me = state.user.id;
    const isHost = r.hostId === me;
    const myP = r.players.find(p => p.userId === me);
    $('#lobby-title').textContent = r.name;
    $('#lobby-badges').innerHTML = `<span class="chip ${r.mode}">${r.mode === 'team' ? '팀전' : '개인전'}</span><span class="chip">${r.rounds}라운드</span><span class="chip">${r.players.length}/${r.maxPlayers}명</span>`;
    $('#lobby-code').textContent = `방 코드 ${r.id}`;

    const box = $('#lobby-teams');
    if (r.mode === 'team') {
      box.className = 'teams';
      box.innerHTML = r.teams.map(t => {
        const members = r.players.filter(p => p.team === t.id);
        const empties = Math.max(0, r.settings.teamSize - members.length);
        const canMove = myP && myP.team !== t.id && members.length < r.settings.teamSize && r.status === 'lobby';
        return `<div class="team-box glass" style="--tc:${t.color}">
          <div class="tb-head"><span class="tb-dot"></span>${t.name} 팀<span class="tb-count">${members.length}/${r.settings.teamSize}</span></div>
          ${members.map(p => playerCard(p, r)).join('')}
          ${Array.from({ length: empties }, () => '<div class="slot-empty">빈 자리</div>').join('')}
          ${canMove ? `<button class="btn btn-glass tb-join" data-team="${t.id}">이 팀으로 이동</button>` : ''}
        </div>`;
      }).join('');
    } else {
      box.className = 'solo-grid';
      const empties = Math.max(0, r.maxPlayers - r.players.length);
      box.innerHTML = r.players.map(p => playerCard(p, r, true)).join('') +
        Array.from({ length: empties }, () => '<div class="slot-empty" style="display:flex;align-items:center;justify-content:center;min-height:150px">빈 자리</div>').join('');
    }
    paintCharacters(box);
    box.querySelectorAll('[data-team]').forEach(b => b.addEventListener('click', async () => { const x = await emit('room:switchTeam', { team: b.dataset.team }); if (!x.ok) toast(x.error, true); }));
    box.querySelectorAll('[data-kick]').forEach(b => b.addEventListener('click', async () => {
      const target = r.players.find(p => p.userId === Number(b.dataset.kick));
      if (!await confirmBox(`${target.username} 님을 내보낼까요?`)) return;
      const x = await emit('room:kick', { userId: Number(b.dataset.kick) }); if (!x.ok) toast(x.error, true);
    }));

    // 설정 보기
    const s = r.settings;
    $('#lobby-settings').innerHTML = `
      <dt>모드</dt><dd>${s.mode === 'team' ? `팀전 (${s.teamCount}팀 × ${s.teamSize}명)` : `개인전 (최대 ${s.maxPlayers}명)`}</dd>
      <dt>라운드</dt><dd>${s.rounds}라운드</dd>
      <dt>채집 시간</dt><dd>${fmtTime(s.gatherSec * 1000)}</dd>
      <dt>준비(상점)</dt><dd>전원 준비완료 시 시작</dd>
      <dt>전투 시간</dt><dd>${fmtTime(s.battleSec * 1000)}</dd>
      <dt>가방 전달</dt><dd>${s.transferSec}초</dd>
      <dt>관전</dt><dd>${r.spectators}/${r.maxSpectators}명 (게임 중에만)</dd>`;
    $('#settings-lock').textContent = isHost ? '(방장)' : '(방장만 수정)';
    $('#btn-edit-settings').classList.toggle('hidden', !isHost || r.status !== 'lobby');
    $('#lobby-host-tools').classList.toggle('hidden', !isHost || r.mode !== 'team' || r.status !== 'lobby');

    // 하단 버튼
    $('#btn-ready').classList.toggle('hidden', isHost);
    $('#btn-gamestart').classList.toggle('hidden', !isHost);
    if (myP) {
      $('#btn-ready').textContent = myP.ready ? '준비 취소' : '준비완료';
      $('#btn-ready').classList.toggle('on', myP.ready);
    }
    const others = r.players.filter(p => !p.isHost);
    const readyN = others.filter(p => p.ready).length;
    $('#lobby-hint').textContent = isHost
      ? (others.length === 0 ? '다른 플레이어를 기다리는 중...' : `준비완료 ${readyN}/${others.length} · 모두 준비되면 시작할 수 있어요`)
      : (myP && myP.ready ? '방장이 시작하기를 기다리는 중...' : '준비완료를 눌러 주세요');
  }

  $('#btn-ready').addEventListener('click', async () => {
    const myP = state.room.players.find(p => p.userId === state.user.id);
    const r = await emit('room:ready', { ready: !myP.ready }); if (!r.ok) toast(r.error, true);
  });
  $('#btn-gamestart').addEventListener('click', async () => { const r = await emit('room:start'); if (!r.ok) toast(r.error, true); });
  $('#btn-shuffle').addEventListener('click', async () => { const r = await emit('room:shuffle'); if (!r.ok) toast(r.error, true); });
  $('#btn-lobby-leave').addEventListener('click', async () => {
    if (!await confirmBox('방에서 나갈까요?')) return;
    await emit('room:leave'); state.room = null; goRooms();
  });

  let cdTimer;
  function runCountdown() {
    const el = $('#countdown');
    clearInterval(cdTimer);
    const tick = () => {
      if (!state.room || state.room.status !== 'countdown') { el.classList.add('hidden'); clearInterval(cdTimer); return; }
      const left = Math.ceil((state.room.countdownEndsAt - serverNow()) / 1000);
      el.classList.remove('hidden'); el.textContent = left > 0 ? left : 'GO!';
    };
    tick(); cdTimer = setInterval(tick, 200);
  }

  // ---------------------------------------------------------- 채팅
  function addChat(m) {
    [$('#chat-log'), $('#game-chat-log')].forEach(log => {
      const d = document.createElement('div');
      if (m.system) { d.className = 'sys'; d.textContent = '· ' + m.text; }
      else d.innerHTML = `<span class="${m.spectator ? 'spec' : 'from'}">${esc(m.from)}${m.spectator ? '(관전)' : ''}</span> ${esc(m.text)}`;
      log.appendChild(d);
      while (log.children.length > 80) log.firstChild.remove();
      log.scrollTop = log.scrollHeight;
    });
  }
  [['#chat-form', '#chat-input'], ['#game-chat-form', '#game-chat-input']].forEach(([f, i]) => {
    $(f).addEventListener('submit', (e) => { e.preventDefault(); const v = $(i).value.trim(); if (v) emit('chat', { text: v }); $(i).value = ''; });
  });

  // ---------------------------------------------------------- 게임 화면 (1단계: 흐름 확인용)
  const PHASE = {
    gather: { name: '채집', title: '채집 단계', desc: '맵을 돌아다니며 눈더미를 찾아보세요! WASD·방향키 / 조이스틱으로 이동\n(눈더미 파기·아이템은 3단계에서 만듭니다)' },
    prepare: { name: '준비', title: '준비 단계 (상점·뽑기)', desc: '시간 제한이 없어요. 모든 플레이어가 준비완료를 누르면 전투가 시작됩니다.\n(상점·동전 뽑기는 3단계에서 만듭니다)' },
    battle: { name: '전투', title: '전투 단계', desc: '우리 기지 앞 눈사람이 서서히 녹고 있어요. 풀숲에 숨으면 다른 팀에게 안 보여요\n(눈덩이 던지기는 4단계에서 만듭니다)' },
    result: { name: '결과', title: '라운드 결과', desc: '잠시 후 다음 라운드가 시작됩니다.' }
  };

  function renderGame() {
    const r = state.room, g = r.game; if (!g) return;
    const ph = PHASE[g.phase] || PHASE.gather;
    $('#hud-round').textContent = `라운드 ${g.round}/${g.totalRounds}`;
    $('#hud-phase').textContent = ph.name;
    $('#game-title').textContent = ph.title;
    $('#game-desc').innerHTML = esc(ph.desc).replace(/\n/g, '<br>');
    if (renderGame.lastPhase !== g.phase + g.round) {
      renderGame.lastPhase = g.phase + g.round;
      $('.game-center').classList.remove('fade');
      clearTimeout(renderGame.fadeT);
      if (g.phase !== 'prepare') renderGame.fadeT = setTimeout(() => $('.game-center').classList.add('fade'), 5000);
    }
    $('#game-role').textContent = state.role === 'spectator' ? '관전 중' : (r.mode === 'team' ? `${teamInfo(r.players.find(p => p.userId === state.user.id).team).name} 팀` : '개인전');

    // 좌상단: 팀원 카드 (개인전은 전체, 팀전은 우리 팀 / 관전자는 전체)
    const me = r.players.find(p => p.userId === state.user.id);
    const shown = r.mode === 'team' && me ? r.players.filter(p => p.team === me.team) : r.players;
    $('#hud-team').innerHTML = shown.map(p => `<div>
      <div class="ht-row"><span class="ht-dot" style="background:${hatColor(p.hat)}"></span>${esc(p.username)}${p.connected ? '' : ' <span class="ht-off">끊김</span>'}</div>
      <div class="ht-bar"><i></i></div></div>`).join('');

    // 준비 단계 버튼
    const isPrep = g.phase === 'prepare';
    const readyMe = g.prepareReady.includes(state.user.id);
    $('#btn-prepare-ready').classList.toggle('hidden', !isPrep || state.role !== 'player');
    $('#btn-prepare-ready').textContent = readyMe ? '준비 취소' : '준비완료';
    $('#btn-prepare-ready').classList.toggle('on', readyMe);
    const active = r.players.filter(p => p.connected);
    $('#prepare-status').textContent = isPrep ? `준비완료 ${active.filter(p => g.prepareReady.includes(p.userId)).length}/${active.length}` : '';
    $('#btn-admin-skip').classList.toggle('hidden', !state.user.isAdmin || state.role !== 'player');
    $('#btn-game-leave').textContent = state.role === 'spectator' ? '관전 종료' : '나가기';

    // 하단 툴바 (모양만, 2단계부터 동작)
    if (!$('#hud-toolbar').children.length) {
      const icons = ['snowball', 'shovel', 'gift'];
      $('#hud-toolbar').innerHTML = Array.from({ length: 9 }, (_, i) => `<div class="slot ${i === 0 ? 'sel' : ''}"><span>${i + 1}</span></div>`).join('');
      icons.forEach((n, i) => $('#hud-toolbar').children[i].appendChild(Pixel.canvas(n)));
    }
  }

  // 타이머 갱신
  setInterval(() => {
    const r = state.room;
    if (!r || r.status !== 'playing' || !r.game) return;
    $('#hud-timer').textContent = r.game.phaseEndsAt ? fmtTime(r.game.phaseEndsAt - serverNow()) : '∞';
  }, 250);

  $('#btn-prepare-ready').addEventListener('click', async () => {
    const readyMe = state.room.game.prepareReady.includes(state.user.id);
    const r = await emit('room:ready', { ready: !readyMe }); if (!r.ok) toast(r.error, true);
  });
  $('#btn-admin-skip').addEventListener('click', async () => { const r = await emit('admin:skipPhase'); if (!r.ok) toast(r.error, true); });
  $('#btn-game-leave').addEventListener('click', async () => {
    const msg = state.role === 'spectator' ? '관전을 끝낼까요?' : '게임에서 나갈까요? 나가면 다시 들어올 수 없어요.';
    if (!await confirmBox(msg)) return;
    await emit('room:leave'); state.room = null; goRooms();
  });

  // 키보드: 숫자키 1~9 로 툴바 선택 (블루투스 키보드 지원 준비)
  document.addEventListener('keydown', (e) => {
    if (state.screen !== 'game' || document.activeElement.tagName === 'INPUT') return;
    const n = Number(e.key);
    if (n >= 1 && n <= 9) [...$('#hud-toolbar').children].forEach((s, i) => s.classList.toggle('sel', i === n - 1));
  });

  // ---------------------------------------------------------- 시작
  (async function boot() {
    try {
      const pc = await api('/api/public-config');
      if (pc.ok) { state.teams = pc.teams; state.hats = pc.hats; }
    } catch (_) {}
    if (state.token) {
      const r = await api('/api/me');
      if (r.ok) { state.user = r.user; connect(); }
      else { localStorage.removeItem('waristmas_token'); state.token = null; }
    }
    renderMainUser();
    show('main');
  })();
})();
