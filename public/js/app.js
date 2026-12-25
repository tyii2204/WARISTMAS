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
  const embed = window !== parent ? new URLSearchParams(location.search) : new URLSearchParams();
  const hudPreview = embed.has('hud-preview');

  const state = {
    token: localStorage.getItem('waristmas_token'),
    user: null,
    socket: null,
    rooms: [],
    room: null,       // 현재 방 전체 상태
    role: null,       // 'player' | 'spectator'
    teams: [], hats: [],
    clockSkew: 0,
    me: null          // 3단계: 내 골드·가방·삽·강화 (서버가 game:me 로 보내 줌)
  };

  // ---------------------------------------------------------- 공통 UI
  function show(screen) {
    $$('.screen').forEach(s => s.classList.toggle('active', s.id === 'screen-' + screen));
    state.screen = screen;
    document.body.dataset.screen = screen;
    if (screen === 'main' && !hudPreview) loadRanking();
    if (screen !== 'game') { for (const el of $$('#screen-game dialog[open]')) el.close(); WGame.G.testAlarm = null; Sfx.setMode(screen === 'main' ? 'off' : 'lobby'); $('#result-panel').classList.add('hidden'); }
  }
  let toastTimer;
  function toast(msg, err, color = '', detail = '', duration = 2600) {
    const t = $('#toast'); t.textContent = msg; t.className = 'toast show' + (err ? ' err' : '');
    if (detail) {
      const label = document.createElement('span'); label.textContent = msg;
      const price = document.createElement('small'); price.className = 'toast-price'; price.textContent = detail;
      t.replaceChildren(label, document.createTextNode(' '), price);
    }
    t.style.color = color;
    clearTimeout(toastTimer); toastTimer = setTimeout(() => t.className = 'toast', duration);
  }
  function openModal(id) { $('#' + id).classList.remove('hidden'); }
  function closeModal(id) { $('#' + id).classList.add('hidden'); }
  $$('[data-close]').forEach(b => b.addEventListener('click', () => {
    const id = b.closest('.modal').id;
    if (id === 'modal-auth') afterLogin = null;
    if (id === 'modal-shop') closeShop(); else closeModal(id);
  }));
  function confirmBox(text) {
    return new Promise(res => {
      $('#confirm-text').textContent = text; openModal('modal-confirm');
      $('#confirm-yes').onclick = () => { closeModal('modal-confirm'); res(true); };
      $('#confirm-no').onclick = () => { closeModal('modal-confirm'); res(false); };
    });
  }
  const emit = (ev, data, timeout) => new Promise(res => {
    if (!state.socket || !state.socket.connected) return res({ ok: false, error: '서버에 연결되지 않았습니다' });
    if (timeout) state.socket.timeout(timeout).emit(ev, data || {}, (err, result) => res(err ? { ok: false, error: '응답을 받지 못했어요. 표시된 잔액을 확인해 주세요.' } : result));
    else state.socket.emit(ev, data || {}, res);
  });
  function waitForRoomConnection(socket) {
    if (socket?.connected || !socket?.active) return Promise.resolve(!!socket?.connected);
    return new Promise(resolve => {
      const finish = connected => {
        clearTimeout(timer);
        socket.off('connect', onConnect);
        resolve(connected && state.socket === socket);
      };
      const onConnect = () => finish(true);
      const timer = setTimeout(() => finish(false), 10000);
      socket.once('connect', onConnect);
    });
  }
  const hatColor = (id) => (state.hats.find(h => h.id === id) || state.teams.find(t => t.id === id) || { color: '#ccc' }).color;
  const teamInfo = (id) => state.room?.teams?.find(t => t.id === id) || state.teams.find(t => t.id === id) || { name: '-', color: '#ccc' };
  const fmtTime = (ms) => { const s = Math.max(0, Math.ceil(ms / 1000)); return String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0'); };
  const serverNow = () => Date.now() + state.clockSkew;

  // 도트 이미지 넣기
  $('.empty-snowman').style.backgroundImage = `url(${Pixel.dataURL('snowman')})`;
  $('.reconnect-icon').style.backgroundImage = `url(${Pixel.dataURL('snowman')})`;

  // ---------------------------------------------------------- 계정
  async function api(path, body) {
    try {
      const r = await fetch(path, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + (state.token || '') }, body: body ? JSON.stringify(body) : undefined });
      return await r.json();
    } catch (_) {
      return { ok: false, net: true, error: '서버에 연결할 수 없어요. 잠시 후 다시 시도해 주세요.', errors: ['서버에 연결할 수 없어요. 잠시 후 다시 시도해 주세요.'] };
    }
  }
  const feedback = $('#feedback-dialog');
  $('#btn-feedback').addEventListener('click', () => {
    if (state.user) feedback.showModal();
    else { afterLogin = () => feedback.showModal(); openModal('modal-auth'); }
  });
  $('#feedback-close').addEventListener('click', () => feedback.close());
  $('#feedback-form').addEventListener('submit', async e => {
    e.preventDefault();
    const field = $('#feedback-message'), btn = e.currentTarget.querySelector('[type=submit]'), error = $('#feedback-error');
    if (!field.value.trim()) { error.textContent = '소감을 적어 주세요.'; field.focus(); return; }
    btn.disabled = true; error.textContent = '';
    const r = await api('/api/feedback', { message: field.value });
    btn.disabled = false;
    if (!r.ok) { error.textContent = r.error || '보내지 못했어요. 다시 시도해 주세요.'; return; }
    field.value = ''; feedback.close(); toast('소감을 보냈어요. 고마워요!');
  });

  function renderMainUser() {
    const logged = !!state.user;
    $('#btn-login').classList.toggle('hidden', logged);
    $('#main-user').classList.toggle('hidden', !logged);
    if (logged) {
      $('#main-username').textContent = state.user.username + ' 님';
      $('#link-admin').classList.toggle('hidden', !state.user.isAdmin);
    }
    $('#mc-name').textContent = logged ? state.user.username : '손님 (로그인 필요)';
    const xp = $('#main-xp'); xp.classList.toggle('hidden', !logged);
    if (logged) {
      const { xp: points = 0, level = 1, levelXP = 0, nextXP = 100 } = state.user;
      xp.querySelector('b').textContent = `Lv. ${level}`;
      xp.querySelector('span').textContent = `다음 레벨까지 ${(nextXP - points).toLocaleString()} XP`;
      xp.querySelector('progress').max = Math.max(1, nextXP - levelXP);
      xp.querySelector('progress').value = Math.max(0, points - levelXP);
    }
    window.syncWaristmasAvatar?.();
  }

  let rankPage = 0;
  const rankRequests = { summary: 0, full: 0 };
  const rankNumber = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 2 });
  function rankRows(rows) {
    return `<ol class="rank-list" aria-label="경기당 평균 킬 순위">${rows.map(r => `<li value="${r.rank}"><span class="rank-place">${r.rank}위</span><span class="rank-person"><b>${esc(r.name)}</b><small>Lv. ${r.level}${r.title ? ` · ${esc(r.title)}` : ''} · ${rankNumber.format(r.matches)}경기</small></span><strong>${rankNumber.format(r.averageKills)}킬</strong></li>`).join('')}</ol>`;
  }
  async function loadRanking(page) {
    const full = page !== undefined, scope = full ? 'full' : 'summary', target = $(`#rank-${scope}`);
    const request = ++rankRequests[scope];
    target.textContent = '순위를 불러오는 중…';
    if (full) { $('#rank-prev').disabled = $('#rank-next').disabled = true; $('#rank-page').textContent = ''; }
    const r = await api(`/api/leaderboard?${full ? `page=${page}` : 'compact=1'}`);
    if (request !== rankRequests[scope]) return;
    if (!r.ok) {
      target.innerHTML = '<p>순위를 불러오지 못했어요.</p><button type="button" class="btn btn-glass">다시 시도</button>';
      target.querySelector('button').onclick = () => loadRanking(page); return;
    }
    if (r.rows.length) target.innerHTML = rankRows(r.rows);
    else target.textContent = '아직 기록이 없어요. 랭킹 개편 이후 완료한 정식 경기부터 집계해요.';
    if (full) {
      rankPage = r.page;
      $('#rank-page').textContent = `${r.page + 1} / ${Math.max(1, Math.ceil(r.total / 30))}`;
      $('#rank-prev').disabled = r.page === 0; $('#rank-next').disabled = (r.page + 1) * 30 >= r.total;
    }
  }
  $('#btn-ranking').onclick = () => { $('#ranking-dialog').showModal(); loadRanking(0); };
  $('#rank-prev').onclick = () => loadRanking(rankPage - 1);
  $('#rank-next').onclick = () => loadRanking(rankPage + 1);

  // ---------------------------------------------------------- 메인: 내 캐릭터 미리보기
  let savedAvatar = {};
  try { savedAvatar = JSON.parse(localStorage.getItem('waristmas_avatar')) || {}; } catch (_) { /* restore defaults */ }
  let outfit = { ...Avatar.clean(savedAvatar), version: 2 }, accent = Avatar.accents.includes(savedAvatar.accent) ? savedAvatar.accent : Avatar.accents[0];
  (function mainChar() {
    const dialog = $('#avatar-dialog'), form = $('#avatar-form'), canvas = $('#avatar-preview');
    let dir = 0, draftAccent = accent, draft = { ...outfit }, group = 'style', saving = false;
    const labels = { style: '외형', hat: '모자', scarf: '목도리', coat: '옷', accessory: '소품', title: '칭호' };
    const keys = Object.keys(labels), save = form.querySelector('[type="submit"]');
    const lock = (key, i) => Avatar.lockReason(state.cosmetics, key, i, state.user?.level || 1, state.user?.isAdmin);
    const readLook = () => Avatar.clean({ ...draft, accent: draftAccent });
    function paint(cv, look, color, facing) {
      const ctx = cv.getContext('2d'); ctx.clearRect(0, 0, cv.width, cv.height);
      ctx.save(); ctx.imageSmoothingEnabled = false; ctx.translate(cv.width / 2, Math.round(cv.height * 0.75));
      if (cv === canvas) { ctx.translate(0, 16); ctx.scale(4, 4); }
      else if (cv === $('#main-char-cv')) { ctx.translate(0, 12); ctx.scale(5, 5); }
      else { ctx.translate(0, 8); ctx.scale(1.5, 1.5); }
      Art.drawCharacter(ctx, 0, 0, color, facing, 0, 1, look); ctx.restore();
    }
    const renderMain = () => paint($('#main-char-cv'), outfit, accent, 0);
    window.syncWaristmasAvatar = () => { outfit = Avatar.clean(state.user?.outfit || savedAvatar); accent = outfit.accent; renderMain(); };
    function renderDraft() {
      paint(canvas, readLook(), draftAccent, dir);
      $('#avatar-current-style').textContent = Avatar.options.style[draft.style];
      const i = draft.title, title = Avatar.titleOf(state.cosmetics, i), label = $('#avatar-title-preview');
      label.textContent = i ? title.name : '선택한 칭호 없음'; label.classList.toggle('rainbow', title.color === 'rainbow'); label.style.color = title.color === 'rainbow' ? '' : title.color; label.style.setProperty('--title-border', title.color === 'rainbow' ? '#d4b0ff' : title.color);
      label.toggleAttribute('data-title', !!i);
      const blocked = keys.map(key => lock(key, draft[key])).filter(Boolean);
      $('#avatar-lock').textContent = blocked.length ? `미리보기만 가능 · ${[...new Set(blocked)].join(' · ')}` : '';
      save.disabled = saving || blocked.length > 0;
      $$('#avatar-colors button').forEach(btn => btn.setAttribute('aria-pressed', String(btn.dataset.accent === draftAccent)));
      $$('#avatar-cards button').forEach(btn => btn.setAttribute('aria-pressed', String(Number(btn.dataset.look) === draft[group])));
    }
    function renderCards() {
      const names = group === 'title' ? Avatar.titles.map((_, i) => Avatar.titleOf(state.cosmetics, i).name) : Avatar.options[group];
      $('#avatar-picker-guide').textContent = `${labels[group]} ${names.length}종 · 고르면 미리보기에 반영돼요`;
      $('#avatar-cards').replaceChildren(...names.map((name, i) => {
        const button = document.createElement('button'); button.type = 'button'; button.className = 'btn btn-glass'; button.dataset.look = i;
        if (group !== 'title') { const cv = document.createElement('canvas'); cv.width = 42; cv.height = 45; cv.setAttribute('aria-hidden', 'true'); paint(cv, { ...readLook(), [group]: i }, draftAccent, 0); button.append(cv); }
        const label = document.createElement('span'); label.textContent = name; button.append(label);
        const reason = lock(group, i), status = document.createElement('small');
        button.toggleAttribute('data-locked', !!reason);
        status.textContent = reason || (outfit[group] === i ? '장착 중' : '미리보기'); button.append(status);
        button.addEventListener('click', () => { draft[group] = i; renderDraft(); });
        return button;
      }));
      $$('#avatar-tabs button').forEach(tab => tab.setAttribute('aria-pressed', String(tab.dataset.group === group)));
      renderDraft();
    }
    for (const key of keys) {
      const button = document.createElement('button'); button.type = 'button'; button.className = 'btn btn-glass'; button.dataset.group = key; button.textContent = labels[key];
      button.addEventListener('click', () => { group = key; renderCards(); $('#avatar-cards').scrollTop = 0; }); $('#avatar-tabs').append(button);
    }
    ['빨강', '노랑', '초록', '파랑', '보라'].forEach((name, i) => {
      const btn = document.createElement('button'), chip = document.createElement('span');
      btn.type = 'button'; btn.className = 'avatar-swatch'; btn.dataset.accent = Avatar.accents[i]; btn.setAttribute('aria-label', name);
      chip.style.backgroundColor = btn.dataset.accent; btn.append(chip); $('#avatar-colors').append(btn);
      btn.addEventListener('click', () => { draftAccent = btn.dataset.accent; renderCards(); });
    });
    $('#btn-avatar').addEventListener('click', () => {
      draft = { ...outfit }; dir = 0; draftAccent = accent; group = 'style'; renderCards(); dialog.showModal();
    });
    $('#avatar-close').addEventListener('click', () => dialog.close());
    $('#avatar-turn').addEventListener('click', () => { dir = (dir + 1) % 4; renderDraft(); });
    form.addEventListener('submit', async e => {
      e.preventDefault();
      if (save.disabled) return;
      const chosen = readLook();
      if (state.user) {
        saving = true; renderDraft();
        try { const r = await api('/api/profile', chosen); if (!r.ok) return toast(r.error || '외형을 저장하지 못했어요', true); state.user.outfit = r.outfit; }
        finally { saving = false; renderDraft(); }
      }
      else { savedAvatar = chosen; try { localStorage.setItem('waristmas_avatar', JSON.stringify(chosen)); } catch (_) { /* browser storage unavailable */ } }
      outfit = chosen; accent = draftAccent;
      renderMain(); dialog.close(); toast('선택한 치장품을 장착했어요');
    });
    renderMain();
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
  async function startTutorial() { const r = await emit('room:tutorial', { outfit }); if (!r.ok) toast(r.error, true); }
  $('#btn-tutorial').addEventListener('click', () => { if (!state.user) { afterLogin = startTutorial; openModal('modal-auth'); } else startTutorial(); });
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
    s.on('session:revoked', () => {
      localStorage.removeItem('waristmas_token'); state.token = null; state.user = null; state.room = null; state.socket = null;
      s.disconnect(); renderMainUser(); show('main'); toast('비밀번호가 바뀌었어요. 다시 로그인해 주세요', true);
    });
    s.on('profile:updated', async () => {
      const r = await api('/api/me'); if (r.ok && state.socket === s) { state.user = r.user; renderMainUser(); if (state.room?.game) renderGame(); }
    });
    s.on('rooms:update', (list) => { state.rooms = list; if (state.screen === 'rooms') renderRooms(); });
    s.on('room:state', (st) => onRoomState(st));
    s.on('room:closed', (msg) => { state.room = null; state.role = null; toast(msg, true); goRooms(); });
    s.on('reconnect:available', (info) => {
      $('#reconnect-desc').textContent = `"${info.roomName}" 방 게임이 진행 중이에요 (라운드 ${info.round}). ${info.secondsLeft}초 안에 참가해야 자리가 유지됩니다.`;
      openModal('modal-reconnect');
    });
    s.on('chat', addChat);
    s.on('profile:xp', profile => { if (state.user) { Object.assign(state.user, profile); renderMainUser(); } });
    s.on('game:me', (me) => {
      const prev = state.me; state.me = me;
      if (prev && me.gainSeq > prev.gainSeq && !flipBusy && !['result', 'final'].includes(state.room?.game?.phase)) Sfx.play('coin');
      if (prev && me.gold !== prev.gold) { const g = $('#hud-gold'); g.classList.remove('bump'); void g.offsetWidth; g.classList.add('bump'); }
      renderMe();
    });
    s.on('game:lost', (lost) => {
      const n = lost.reduce((a, e) => a + e.n, 0);
      const detail = lost.map(e => `${e.name || e.id} ${e.n}개 (${e.estimate ? '약 ' : ''}${goldText(e.value || 0)})`).join(' · ');
      toast(`팔지 못한 물건 ${n}개가 사라졌어요`, true, '', detail, Math.min(12000, 4500 + lost.length * 450)); Sfx.play('lose');
    });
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
    if (r.ok) { state.rooms = r.rooms; state.captureEnabled = r.captureEnabled; }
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
      const modeText = r.variant === 'capture' ? `쟁탈전 ${r.teamCount}팀` : r.mode === 'team' ? `오리지널 팀전 ${r.teamCount}팀` : '오리지널 개인전';
      return `<div class="room-card glass${r.variant === 'capture' ? ' room-capture' : ''}">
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
      const r = await emit('room:join', { roomId: b.dataset.join, outfit });
      if (!r.ok) toast(r.error, true);
    }));
    list.querySelectorAll('[data-watch]').forEach(b => b.addEventListener('click', async () => {
      const r = await emit('room:spectate', { roomId: b.dataset.watch });
      if (!r.ok) toast(r.error, true);
    }));
  }

  // ---------------------------------------------------------- 방 만들기 / 설정 모달
  const form = { variant: 'original', mode: 'solo', rounds: 3, maxPlayers: 8, teamCount: 2, teamSize: 4, gatherSec: 180, battleSec: 150, prepareSec: 60 };
  let limits = { soloMin: 2, soloMax: 8, teamCountMin: 2, teamCountMax: 5, teamSizeMin: 2, teamSizeMax: 4 };
  const STEP = {
    maxPlayers: () => [limits.soloMin, limits.soloMax, 1],
    teamCount: () => [limits.teamCountMin, limits.teamCountMax, 1],
    teamSize: () => [limits.teamSizeMin, limits.teamSizeMax, 1],
    gatherSec: () => [30, 900, 10], battleSec: () => [30, 900, 10], prepareSec: () => [10, 600, 5]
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
    $$('.original-only').forEach(e => e.classList.toggle('hidden', form.variant === 'capture'));
    $$('.stepper').forEach(st => st.querySelector('output').textContent = form[st.dataset.id]);
  }

  let roomModalMode = 'create';
  const ruleModal = $('#modal-rule');
  $('#btn-create').addEventListener('click', async () => {
    const capture = ruleModal.querySelector('[data-rule="capture"]'), availability = r => {
      if (r?.ok) state.captureEnabled = r.captureEnabled;
      capture.hidden = state.captureEnabled === false && !state.user?.isAdmin;
      ruleModal.querySelector('#rule-unavailable').classList.toggle('hidden', !capture.hidden);
      if (capture.hidden && document.activeElement === capture) ruleModal.querySelector('.rule-card').focus();
    };
    availability(); openModal('modal-rule'); ruleModal.querySelector('.rule-card').focus();
    availability(await emit('rooms:list'));
  });
  ruleModal.addEventListener('keydown', e => {
    if (e.key === 'Escape') { e.preventDefault(); closeModal('modal-rule'); $('#btn-create').focus(); }
    if (e.key !== 'Tab') return;
    const buttons = [...ruleModal.querySelectorAll('button:not([hidden])')], first = buttons[0], last = buttons.at(-1);
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  });
  ruleModal.querySelector('[data-close]').addEventListener('click', () => $('#btn-create').focus());
  $$('.rule-card').forEach(card => card.addEventListener('click', () => {
    form.variant = card.dataset.rule;
    form.mode = form.variant === 'capture' ? 'team' : 'solo';
    roomModalMode = 'create';
    $('#room-modal-title').textContent = `${card.querySelector('strong').textContent} 방 만들기`; $('#rf-submit').textContent = '만들기';
    $('#rf-name').value = `${state.user.username}의 방`; $('#room-error').textContent = '';
    closeModal('modal-rule'); renderForm(); openModal('modal-room');
    if (!matchMedia('(pointer: coarse)').matches) $('#rf-name').focus();
  }));
  $('#btn-edit-settings').addEventListener('click', () => {
    const r = state.room; if (!r) return;
    roomModalMode = 'edit'; Object.assign(form, r.settings); limits = r.limits;
    $('#room-modal-title').textContent = '게임 설정'; $('#rf-submit').textContent = '저장';
    $('#rf-name').value = r.name; $('#room-error').textContent = '';
    renderForm(); openModal('modal-room');
  });
  $('#room-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const button = $('#rf-submit'), status = $('#room-error'), modal = $('#modal-room');
    if (button.disabled) return;
    const creating = roomModalMode === 'create';
    const payload = { ...form, name: $('#rf-name').value, ...(creating ? { outfit } : {}) };
    const socket = state.socket;
    button.disabled = true;
    status.textContent = '';
    try {
      if (!socket?.connected) {
        status.textContent = '서버에 연결하고 있어요…';
        const connected = await waitForRoomConnection(socket);
        if (modal.classList.contains('hidden')) return;
        if (!connected) {
          status.textContent = '서버에 연결하지 못했어요. 인터넷 연결을 확인한 뒤 다시 눌러 주세요.';
          return;
        }
      }
      status.textContent = '';
      // Send once. If the reply is lost, the server might still have created the room.
      const r = await new Promise(resolve => socket.timeout(10000).emit(creating ? 'room:create' : 'room:settings', payload, (error, reply) => {
        resolve(error ? { ok: false, error: '응답을 받지 못했어요. 다시 누르기 전에 방 상태를 확인해 주세요.' } : reply);
      }));
      if (!r.ok) { status.textContent = r.error; return; }
      closeModal('modal-room');
    } finally { button.disabled = false; }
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
      <canvas data-player="${esc(p.userId)}" width="20" height="32" aria-hidden="true"></canvas>
      <div style="min-width:0">
        <div class="pc-name">${p.isHost ? '<span class="pc-crown">♛</span>' : ''}${esc(p.username)}${me ? ' (나)' : ''} <small class="account-level">Lv. ${p.level || 1}</small></div>
        <div class="pc-state ${p.ready && !p.isHost ? 'ready' : ''}">${stateText}</div>
      </div>
      ${canKick ? `<button class="pc-kick" data-kick="${p.userId}" title="내보내기">✕</button>` : ''}
    </div>`;
  }

  function paintCharacters(root) {
    const players = new Map(state.room.players.map(p => [String(p.userId), p]));
    root.querySelectorAll('canvas[data-player]').forEach(cv => {
      const p = players.get(cv.dataset.player); if (!p) return;
      const ctx = cv.getContext('2d'); ctx.clearRect(0, 0, 20, 32);
      Art.drawCharacter(ctx, 10, 29, playerColor(p), 0, 0, 1, p.outfit);
    });
  }
  const playerColor = p => state.room?.teams?.find(t => t.id === p.team)?.color || hatColor(p.hat);
  function palette(r, team, player) {
    const color = team ? team.color : playerColor(player);
    return `<label class="lobby-color">${team ? '팀 색' : '내 경기 색'} <select data-color-team="${team?.id || ''}">${state.hats.filter(h => h.id !== 'white').map(h => {
      const taken = team ? r.teams.some(t => t.id !== team.id && t.color === h.color) : r.players.some(p => p.userId !== player.userId && p.hat === h.id);
      return `<option value="${esc(h.id)}" ${h.color === color ? 'selected' : ''} ${taken ? 'disabled' : ''}>${esc(h.name)}</option>`;
    }).join('')}</select></label>`;
  }

  function renderLobby() {
    const r = state.room; const me = state.user.id;
    const isHost = r.hostId === me;
    const myP = r.players.find(p => p.userId === me);
    $('#lobby-title').textContent = r.name;
    $('#lobby-badges').innerHTML = `<span class="chip ${r.mode}">${r.variant === 'capture' ? '쟁탈전' : r.mode === 'team' ? '오리지널 팀전' : '오리지널 개인전'}</span><span class="chip">${r.rounds}라운드</span><span class="chip">${r.players.length}/${r.maxPlayers}명</span>`;
    $('#lobby-code').textContent = `방 코드 ${r.id}`;

    const box = $('#lobby-teams');
    if (r.mode === 'team') {
      box.className = 'teams';
      box.innerHTML = r.teams.map(t => {
        const members = r.players.filter(p => p.team === t.id);
        const empties = Math.max(0, r.settings.teamSize - members.length);
        const canMove = myP && myP.team !== t.id && members.length < r.settings.teamSize && r.status === 'lobby';
        return `<div class="team-box glass" style="--tc:${t.color}">
          <div class="tb-head"><span class="tb-dot"></span><span>${esc(t.name)} 팀</span><span class="tb-count">${members.length}/${r.settings.teamSize}</span></div>
          ${t.leaderId ? `<p class="team-lead-note">팀장 · ${esc(members.find(p => p.userId === t.leaderId)?.username || '')}</p>` : ''}
          ${t.leaderId === me && r.status === 'lobby' ? `<form class="team-form" data-team-name><label>팀 이름<input name="name" value="${esc(t.name)}" maxlength="32" required autocomplete="off" aria-describedby="team-name-error"></label><p id="team-name-error" class="team-error" aria-live="polite"></p><button class="btn btn-glass" type="submit">이름 저장</button></form>` : ''}
          ${isHost && r.status === 'lobby' ? palette(r, t) : ''}
          ${members.map(p => playerCard(p, r)).join('')}
          ${Array.from({ length: empties }, () => '<div class="slot-empty">빈 자리</div>').join('')}
          ${canMove ? `<button class="btn btn-glass tb-join" data-team="${t.id}">이 팀으로 이동</button>` : ''}
        </div>`;
      }).join('');
    } else {
      box.className = 'solo-grid';
      const empties = Math.max(0, r.maxPlayers - r.players.length);
      box.innerHTML = r.players.map(p => p.userId === me && r.status === 'lobby' ? `<div>${playerCard(p, r, true)}${palette(r, null, p)}</div>` : playerCard(p, r, true)).join('') +
        Array.from({ length: empties }, () => '<div class="slot-empty" style="display:flex;align-items:center;justify-content:center;min-height:150px">빈 자리</div>').join('');
    }
    paintCharacters(box);
    box.querySelectorAll('[data-team-name]').forEach(form => form.addEventListener('submit', async e => {
      e.preventDefault();
      const button = form.querySelector('button'), field = form.elements.name;
      if (button.disabled) return;
      button.disabled = true; button.textContent = '저장 중…';
      const x = await emit('room:teamName', { name: new FormData(form).get('name') });
      button.disabled = false; button.textContent = '이름 저장';
      if (!x.ok) { form.querySelector('.team-error').textContent = x.error; field.setAttribute('aria-invalid', 'true'); field.focus(); }
    }));
    box.querySelectorAll('[data-color-team]').forEach(el => el.addEventListener('change', async () => {
      const x = await emit('room:color', { team: el.dataset.colorTeam, color: el.value });
      if (!x.ok) { toast(x.error, true); renderLobby(); }
    }));
    box.querySelectorAll('[data-team]').forEach(b => b.addEventListener('click', async () => { const x = await emit('room:switchTeam', { team: b.dataset.team }); if (!x.ok) toast(x.error, true); }));
    box.querySelectorAll('[data-kick]').forEach(b => b.addEventListener('click', async () => {
      const target = r.players.find(p => p.userId === Number(b.dataset.kick));
      if (!await confirmBox(`${target.username} 님을 내보낼까요?`)) return;
      const x = await emit('room:kick', { userId: Number(b.dataset.kick) }); if (!x.ok) toast(x.error, true);
    }));

    // 설정 보기
    const s = r.settings;
    $('#lobby-settings').innerHTML = `
      <dt>모드</dt><dd>${s.variant === 'capture' ? `쟁탈전 (${s.teamCount}팀 × ${s.teamSize}명)` : s.mode === 'team' ? `오리지널 팀전 (${s.teamCount}팀 × ${s.teamSize}명)` : `오리지널 개인전 (최대 ${s.maxPlayers}명)`}</dd>
      <dt>라운드</dt><dd>${s.rounds}라운드</dd>
      ${s.variant === 'capture' ? '' : `<dt>채집 시간</dt><dd>${fmtTime(s.gatherSec * 1000)}</dd>`}
      <dt>준비(상점)</dt><dd>전원 준비완료 시 시작</dd>
      <dt>전투 시간</dt><dd>${fmtTime(s.battleSec * 1000)}</dd>
      <dt>준비 시간</dt><dd>${fmtTime(s.prepareSec * 1000)}</dd>
      <dt>관전</dt><dd>${r.spectators}/${r.maxSpectators}명 (게임 중에만)</dd>`;
    $('#settings-lock').textContent = isHost ? '(방장)' : '(방장만 수정)';
    $('#btn-edit-settings').classList.toggle('hidden', !isHost || r.status !== 'lobby');
    const teamLobby = r.mode === 'team' && r.status === 'lobby';
    const canAddTeam = teamLobby && state.user.isAdmin && myP && s.teamCount < r.limits.teamCountMax;
    $('#lobby-host-tools').classList.toggle('hidden', !canAddTeam && !(isHost && teamLobby));
    $('#btn-shuffle').classList.toggle('hidden', !(isHost && teamLobby));
    $('#btn-add-team').classList.toggle('hidden', !canAddTeam);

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
      ? (others.length === 0 ? (state.user.isAdmin ? '어드민은 혼자서도 시작할 수 있어요' : '다른 플레이어를 기다리는 중...') : `준비완료 ${readyN}/${others.length} · 모두 준비되면 시작할 수 있어요`)
      : (myP && myP.ready ? '방장이 시작하기를 기다리는 중...' : '준비완료를 눌러 주세요');
  }

  $('#btn-ready').addEventListener('click', async () => {
    const myP = state.room.players.find(p => p.userId === state.user.id);
    const r = await emit('room:ready', { ready: !myP.ready }); if (!r.ok) toast(r.error, true);
  });
  $('#btn-gamestart').addEventListener('click', async () => { const r = await emit('room:start'); if (!r.ok) toast(r.error, true); });
  $('#btn-shuffle').addEventListener('click', async () => { const r = await emit('room:shuffle'); if (!r.ok) toast(r.error, true); });
  $('#btn-add-team').addEventListener('click', async () => { const r = await emit('room:addEmptyTeam'); if (!r.ok) toast(r.error, true); });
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
  const coarse = () => hudPreview ? embed.get('input') === 'touch' : matchMedia('(pointer: coarse)').matches;
  const iPad = /\biPad\b/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  document.body.classList.toggle('ipad', iPad);
  const trainingStack = $('#training-stack'), trainingGuide = $('#tutorial-guide');
  const trainingSlots = ['#hud-top', '#hud-snow', '.prepare-actions'].map(selector => {
    const element = $(selector), anchor = document.createComment('normal HUD position');
    element.before(anchor);
    return { element, anchor };
  });
  const stackSize = new ResizeObserver(([entry]) => {
    $('#screen-game').style.setProperty('--training-height', `${entry.borderBoxSize[0].blockSize}px`);
  });
  stackSize.observe(trainingStack);
  const lessons = {
    move: ['첫걸음', '조금만 움직이면 다음 단계로 넘어가요. 이 연습은 랭킹에 기록되지 않아요.'],
    sprint: ['달리기', '기력이 떨어지면 가만히 쉬어 보세요. 금방 차올라요.'],
    dig: ['첫 선물 캐기', '빛나는 눈더미 옆에서 채집이 끝날 때까지 기다려요.'],
    tackle: ['태클 연습', '벽이나 물에서 멀리, 넓은 눈밭으로 나온 뒤 태클해요.'],
    bag: ['가방 살펴보기'],
    board: ['팀 상황판 읽기', '가방이 열려 있다면 먼저 닫고, 내 이름이 보이는 팀원 카드를 눌러요.'],
    sell: ['선물을 골드로 바꾸기', '상점에서 전부 팔기를 누르면 캐 온 선물이 지갑 속 골드로 바뀌어요.'],
    buy: ['눈덩이 보급하기', '기본 눈덩이의 +10개 버튼을 한 번 눌러요.'],
    upgrade: ['이동 속도 높이기', '이동 속도 옆 가격 버튼을 한 번 눌러요.'],
    deposit: ['금고에 맡기기', '지갑 그림에서 돈 묶음을 고른 다음 입금 버튼을 눌러요. 고르기만 하면 아직 들어가지 않아요.'],
    withdraw: ['금고에서 꺼내기', '이번에는 금고 그림에서 돈 묶음을 고르고 출금 버튼을 눌러요.'],
    interest: ['전투 준비하기'],
    snowman: ['우리 눈사람 지키기'],
    attack: ['첫 눈덩이 던지기', '빛나는 연습 봇을 맞혀 쓰러뜨려요.'],
    special: ['얼음 눈덩이 써 보기', '도구 막대의 얼음 눈덩이를 선택하고 한 번 던져요.'],
    ultimate: ['궁극기 써 보기'],
    loot: ['적 금고 열기', '금고 그림의 돈 묶음을 누른 뒤 운반하러 나가기를 눌러요.'],
    carry: ['우리 본부로 배달하기', '화살표를 따라 돌아가요. 문을 지나 안까지 들어가야 배달이 끝나요.'],
    contribution: ['개인 기여도 읽기'], teamScore: ['팀 승점 읽기'], done: ['훈련 완료']
  };
  function placeTraining(active) {
    trainingStack.classList.toggle('hidden', !active);
    const [top, snow, actions] = trainingSlots;
    if (active && top.element.parentElement !== trainingStack) {
      trainingStack.prepend(top.element); trainingStack.append(snow.element);
      $('.training-actions').append(actions.element);
    } else if (!active && top.element.parentElement === trainingStack) {
      for (const { element, anchor } of trainingSlots) anchor.after(element);
    }
  }
  function trainingText(text) {
    return esc(text).replace(/\b(?:WASD|Shift|Space|Enter|Escape|Tab|Ctrl|Control|Alt|E|Q|M|T|W|A|S|D)\b|스페이스바|방향키|화살표 키/g, key => `<kbd>${key}</kbd>`);
  }
  const PHASE = {
    gather: { name: '채집', title: '채집 단계', desc: () => coarse()
      ? '눈더미 옆에서 파기 버튼. 조이스틱을 끝까지 밀면 달려요.\n태클 버튼으로 상대를 넘어뜨리고, 덫 버튼으로 덫을 깔아요. 팔기는 본부 안에서만!'
      : '눈더미 옆에서 E로 파요. Shift + 이동 키로 달려요.\n스페이스는 태클, T는 선택한 덫 설치. 팔기는 본부 안에서만 돼요.' },
    prepare: { name: '준비', title: '준비 단계', desc: () => '본부 안에서 E 또는 상점 버튼으로 팔고 강화하세요. 모두 준비완료하면 전투가 시작돼요.' },
    battle: { name: '전투', title: '전투 단계', desc: () => coarse()
      ? '오른쪽 조준 막대를 밀었다 떼면 그 방향으로 던져요. 오래 누르면 더 강하고 빠르게, 더 멀리 날아가요.\n원 안으로 돌아오면 취소돼요.'
      : '마우스로 방향을 정하고 눌렀다 떼면 던져요. 오래 누르면 더 강하고 빠르게, 더 멀리 날아가요.\n1~6 눈덩이, 7~9 덫 고르기. Q·오른쪽 클릭 궁극기, 스페이스 태클, T 설치.' },
    result: { name: '결과', title: '라운드 결과', desc: () => '다음 라운드가 있으면 10초 안에 시작해요.' },
    final: { name: '최종', title: '최종 순위', desc: () => '모든 라운드가 끝났어요!' }
  };

  function applyLayout() {
    const values = WGame.G.world?.layout, mode = coarse() || navigator.maxTouchPoints > 0 && matchMedia('(any-pointer: coarse)').matches || innerWidth <= 700 ? 'touch' : 'desktop';
    const screen = $('#screen-game');
    screen.classList.toggle('hud-touch', mode === 'touch'); screen.classList.toggle('hud-coarse', coarse()); screen.classList.toggle('hud-short', innerHeight <= 500);
    for (const [id, [, selector]] of Object.entries(HudLayout.pieces)) {
      const el = $(selector), x = values?.[`${mode}_${id}X`], y = values?.[`${mode}_${id}Y`];
      const shared = id === 'gatherShop' && !hudPreview && !(x >= 0 || y >= 0);
      HudLayout.place(el, shared ? values?.[`${mode}_battleShopX`] : x, shared ? values?.[`${mode}_battleShopY`] : y, values?.[`${mode}_${id}Scale`]);
      if (id === 'moveStick' || id === 'aimStick') el.classList.toggle('stick-fixed', mode === 'touch' && (x >= 0 || y >= 0));
      const detached = HudLayout.independent.has(id) && (x >= 0 || y >= 0);
      if (HudLayout.independent.has(id)) {
        const parent = $(detached ? '#screen-game' : '#hud-act');
        if (el.parentElement !== parent) {
          const focused = document.activeElement === el;
          parent.append(el);
          if (focused) el.focus({ preventScroll: true });
        }
        el.classList.toggle('layout-detached', detached);
      }
    }
    const group = $('#hud-act');
    const order = ['btn-ult', 'btn-act', 'btn-pickup', 'btn-tackle', 'btn-trap'];
    if ([...group.children].some((el, i, list) => i && order.indexOf(list[i - 1].id) > order.indexOf(el.id))) {
      for (const id of order) { const el = document.getElementById(id); if (el.parentElement === group) group.append(el); }
    }
    placeBoss();
  }
  function placeBoss() {
    const screen = $('#screen-game'), boss = $('#boss-hud');
    const clearanceFor = (target, keys) => {
      const { left, right } = target.getBoundingClientRect();
      return keys.reduce((max, key) => {
        const r = $(key).getBoundingClientRect();
        return r.width && r.left < right && r.right > left && r.top < innerHeight * .48 ? Math.max(max, r.bottom + 10) : max;
      }, 0);
    };
    const banners = ['#hud-snow', '#hud-left', '#map-stack', '.hud-top'];
    if (boss.classList.contains('hidden') || boss.classList.contains('layout-y')) return;
    screen.style.setProperty('--boss-clearance', `${clearanceFor(boss, [...banners, '#btn-battle-shop'])}px`);
  }
  window.addEventListener('resize', () => { if (state.screen === 'game') applyLayout(); });
  function renderGame() {
    const r = state.room, g = r.game; if (!g) return;
    const ph = PHASE[g.phase] || PHASE.gather;
    $('#hud-round').textContent = `라운드 ${g.round}/${g.totalRounds}`;
    $('#hud-phase').textContent = g.lootWindow ? '최종 약탈' : ph.name;
    const capture = r.variant === 'capture';
    $('#game-title').textContent = capture && ['prepare','battle'].includes(g.phase) ? (g.phase === 'prepare' ? '쟁탈전 준비' : WGame.G.world?.capture?.map || '장식 쟁탈전') : ph.title;
    $('#game-desc').innerHTML = esc(capture && ['prepare','battle'].includes(g.phase) ? (g.phase === 'prepare' ? '눈덩이와 트리 강화를 준비해요.' : '중앙·적 팀 트리에서 장식을 떼어 우리 트리에 가져오세요.') : ph.desc()).replace(/\n/g, '<br>');
    document.body.dataset.phase = g.phase;
    $('#screen-game').classList.toggle('is-spectator', state.role === 'spectator');
    if (renderGame.lastPhase !== g.phase + g.round) {
      const first = renderGame.lastPhase == null;
      renderGame.lastPhase = g.phase + g.round;
      if (!first) onPhaseChange(g);
      $('.game-center').classList.remove('fade');
      clearTimeout(renderGame.fadeT);
      if (g.phase !== 'prepare') renderGame.fadeT = setTimeout(() => $('.game-center').classList.add('fade'), 5000);
    }
    $('#game-role').textContent = state.role === 'spectator' ? '관전 중' : (r.mode === 'team' ? `${teamInfo(r.players.find(p => p.userId === state.user.id).team).name} 팀` : '개인전');

    // 좌상단: 팀원 카드 (개인전은 전체, 팀전은 우리 팀 / 관전자는 전체)
    const me = r.players.find(p => p.userId === state.user.id);
    const shown = r.mode === 'team' && me ? r.players.filter(p => p.team === me.team) : r.players;
    $('#hud-team').innerHTML = shown.map(p => `<span data-uid="${p.userId}">
      <span class="ht-row"><span class="ht-dot" style="background:${playerColor(p)}"></span>${esc(p.username)}${p.connected ? '' : ' <span class="ht-off">끊김</span>'}<b class="ht-hp"></b></span>
      <span class="ht-bar"><i></i></span></span>`).join('');

    // 준비 단계 버튼
    const isPrep = g.phase === 'prepare';
    $('#prepare-clock').classList.toggle('hidden', !isPrep || !g.phaseEndsAt);
    $('#prepare-clock').textContent = g.phaseEndsAt ? fmtTime(g.phaseEndsAt - serverNow()) : '';
    placeTraining(!!g.tutorial);
    const training = g.tutorial?.step || '';
    const nextLesson = $('#tutorial-next');
    nextLesson.classList.toggle('hidden', !['snowman', 'contribution', 'teamScore', 'done'].includes(training));
    nextLesson.textContent = ({ snowman: '던지기 연습 시작', contribution: '팀 승점 알아보기', teamScore: '훈련 완료하기', done: '메인으로 돌아가기' })[training] || '계속하기';
    $('#screen-game').dataset.training = training;
    $('#btn-bag').disabled = !!training && training !== 'bag';
    $('#bag-slot').classList.toggle('hidden', capture);
    $('#hud-team').disabled = !!training && training !== 'board';
    $('#panel-bag [data-closepanel]').classList.toggle('training-focus', training === 'board' && !$('#panel-bag').classList.contains('hidden'));
    if (g.tutorial) {
      const [title, tip] = lessons[training] || ['눈싸움 훈련소'];
      trainingGuide.querySelector('b').textContent = title;
      $('#training-step').textContent = `${Math.min(g.tutorial.n, g.tutorial.total)}/${g.tutorial.total}`;
      $('#training-task').innerHTML = trainingText(g.tutorial.text);
      $('#training-tip').textContent = tip || '';
      $('#training-tip').classList.toggle('hidden', !tip);
      const tab = trainingTab[training];
      if (tab) shopTab = tab;
      else if (training !== 'interest' && !$('#modal-shop').classList.contains('hidden')) closeShop();
      if (!$('#modal-shop').classList.contains('hidden')) renderShop();
    }
    applyLayout();
    const readyMe = g.prepareReady.includes(state.user.id);
    $('#btn-prepare-ready').classList.toggle('hidden', !isPrep || state.role !== 'player' || !!g.tutorial && g.tutorial.step !== 'interest');
    const active = r.players.filter(p => p.connected);
    const readyN = active.filter(p => g.prepareReady.includes(p.userId)).length;
    $('#btn-prepare-shop').classList.toggle('hidden', !isPrep || state.role !== 'player' || !!training && !trainingTab[training]);
    $('#btn-remind').classList.toggle('hidden', !isPrep || state.role !== 'player' || !active.some(p => p.userId !== state.user.id && !g.prepareReady.includes(p.userId)));
    $('#btn-prepare-ready').textContent = readyMe ? '준비 취소' : '준비완료';
    $('#btn-prepare-ready').classList.toggle('on', readyMe);
    $('#prepare-status').textContent = !isPrep ? '' : `준비완료 ${readyN}/${active.length} · 모두 준비하면 자동 시작해요`;
    $('#btn-game-admin').classList.toggle('hidden', !state.user.isAdmin);
    if ($('#game-admin').open) renderDummyTools(WGame.G.dummies || []);
    $('#btn-admin-skip').classList.toggle('hidden', !state.user.isAdmin || state.role !== 'player');
    $('#btn-admin-gold').classList.toggle('hidden', state.role !== 'player');
    $('#btn-admin-ult').classList.toggle('hidden', !state.user?.isAdmin || state.role !== 'player' || g.phase !== 'battle');
    $('#admin-boss-tools').classList.toggle('hidden', g.phase !== 'battle' || state.role !== 'player');
    $('#admin-event-tools').disabled = state.role !== 'player' || !['gather', 'prepare', 'battle'].includes(g.phase);
    $('#btn-game-leave').textContent = g.tutorial?.step === 'done' ? '훈련 마치고 메인으로' : '메인 화면으로 나가기';

    // 하단 툴바 (1~6 눈덩이, 7 지금 든 삽)
    buildToolbar();
    $('#hud-act').classList.toggle('hidden', state.role !== 'player');
    const inBattle = g.phase === 'battle', isPlayer = state.role === 'player';
    $('#hud-snow').classList.toggle('hidden', !['gather', 'prepare', 'battle'].includes(g.phase));
    $('#btn-ult').classList.toggle('hidden', !inBattle || !isPlayer);
    $('#game-emotes').classList.toggle('hidden', !isPlayer || !['gather', 'prepare', 'battle'].includes(g.phase));
    if ($('#game-emotes').classList.contains('hidden')) openEmotes(false);
    $('#me-hp').classList.toggle('hidden', (!inBattle && g.phase !== 'gather') || !isPlayer);
    const fieldPh = g.phase === 'gather' || (inBattle && !g.lootWindow);
    $('#btn-tackle').classList.toggle('hidden', !fieldPh || !isPlayer);
    $('#btn-trap').classList.toggle('hidden', !fieldPh || !isPlayer || !trapCount());
    $('#me-sta').classList.toggle('hidden', !isPlayer || !['gather', 'prepare', 'battle'].includes(g.phase));
    if (!['gather', 'prepare', 'battle'].includes(g.phase)) $('#panel-board').classList.add('hidden');
    if (!inBattle) { renderRespawn(null); $('#boss-hud').classList.add('hidden'); $('#cargo-hud').classList.add('hidden'); $('#battle-tint').removeAttribute('style'); if (!fieldPh) $('#battle-notices').replaceChildren(); ultReady = false; lastHp = null; WGame.toggleUlt(false); }
    renderSnow();
    if (!['gather', 'prepare', 'battle'].includes(g.phase)) closeModal('modal-shop');
    if (!$('#modal-shop').classList.contains('hidden')) renderShop();
    Sfx.setMode(inBattle ? (g.tiebreak && activeDuel ? 'duel' : WGame.G.boss ? 'boss' : 'battle') : (g.phase === 'result' || g.phase === 'final') ? 'off' : 'game');
    $('.game-center').classList.toggle('hidden', g.phase === 'result' || g.phase === 'final');
    renderResult();
    renderMe();
  }

  // ---------------------------------------------------------- 5단계: 단계 바뀔 때 소리·연출
  function mySide() { const r = state.room, p = r && r.players.find(q => q.userId === state.user.id); return p ? (r.mode === 'team' ? p.team : 'p' + p.userId) : null; }
  function onPhaseChange(g) {
    hideBanner(); $('#panel-board').classList.add('hidden');
    $('#snow-damage').classList.add('hidden');
    if (g.tutorial) { Sfx.play(g.phase === 'battle' ? 'battle' : 'phase'); return; }
    if (g.phase === 'gather') { Sfx.play('phase'); bigBanner(`${g.round}라운드 시작!`, '눈더미를 파서 선물을 모아요'); }
    else if (g.phase === 'prepare') Sfx.play('phase');
    else if (g.phase === 'battle') { Sfx.play('battle'); bigBanner('전투 시작!', state.room.variant === 'capture' ? '장식을 우리 팀 트리까지 배달해요!' : WGame.G.world?.battleIntro ?? '상대 눈사람을 녹여라!'); }
    else if (g.phase === 'final') {
      const f = g.final, me = mySide(), mine = f && f.sides.find(x => x.id === me);
      Sfx.play(mine && mine.place === 1 ? 'final' : 'result');
      confetti(mine && mine.place === 1 ? 360 : 140);
    }
  }
  function bigBanner(text, sub, ms, bossSpawn = false) {
    const b = $('#big-banner'); b.innerHTML = esc(text) + (sub ? `<small>${esc(sub)}</small>` : '');
    b.classList.toggle('boss-spawn', bossSpawn);
    b.classList.remove('hidden'); b.style.animation = 'none'; void b.offsetWidth; b.style.animation = '';
    clearTimeout(bigBanner.t); bigBanner.t = setTimeout(hideBanner, ms || 2400);
    if (ms) { clearTimeout(renderGame.fadeT); $('.game-center').classList.add('fade'); }
  }
  function hideBanner() { $('#big-banner').classList.add('hidden'); }

  // 색종이 + 눈송이 + 별 (승리 연출)
  const CONF_COL = ['#e5483f', '#43b35a', '#f5c542', '#ffffff', '#7ad8ff', '#ff8fb1'];
  let confParts = [], confRAF = 0;
  function confetti(n) {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const cv = $('#fx-confetti'), W = cv.clientWidth, H = cv.clientHeight; if (!W) return;
    cv.width = W; cv.height = H;
    for (let i = 0; i < n; i++) confParts.push({ x: W / 2 + (Math.random() - 0.5) * W * 0.3, y: H * 0.55, vx: (Math.random() - 0.5) * 900, vy: -400 - Math.random() * 700, r: Math.random() * 6, vr: (Math.random() - 0.5) * 12, s: 4 + Math.random() * 5, c: CONF_COL[i % CONF_COL.length], k: i % 7 === 0 ? 'star' : 'rect', life: 0 });
    if (!confRAF) { let last = performance.now(); const step = (t) => {
      const dt = Math.min(0.04, (t - last) / 1000); last = t;
      const x = cv.getContext('2d'); x.clearRect(0, 0, cv.width, cv.height);
      confParts = confParts.filter(p => p.life < 4.5 && p.y < cv.height + 20);
      confParts.forEach(p => {
        p.life += dt; p.vy += 900 * dt; p.vx *= 0.985; p.vy = Math.min(p.vy, 260); p.x += p.vx * dt; p.y += p.vy * dt; p.r += p.vr * dt;
        x.save(); x.translate(p.x, p.y); x.rotate(p.r); x.globalAlpha = Math.min(1, 4.5 - p.life); x.fillStyle = p.c;
        if (p.k === 'star') { x.fillRect(-p.s / 2, -1, p.s, 2); x.fillRect(-1, -p.s / 2, 2, p.s); } else x.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2);
        x.restore();
      });
      if (confParts.length) confRAF = requestAnimationFrame(step); else { confRAF = 0; x.clearRect(0, 0, cv.width, cv.height); }
    }; confRAF = requestAnimationFrame(step); }
  }

  // ---------------------------------------------------------- 5단계: 결과 화면 / 최종 순위
  const sideName = (r, id) => { const x = r.ranking ? r.ranking.find(t => t.id === id) : null; return x ? x.name : id; };
  const sideCol = (id) => { const b = WGame.G.world && WGame.G.world.bases.find(x => x.id === id); return b ? b.color : '#ccc'; };
  let cinematicResultTimer;
  function renderResult() {
    const r = state.room, g = r && r.game, box = $('#result-panel');
    const show = g && (g.phase === 'result' || g.phase === 'final');
    const delay = show && WGame.finisherMs();
    clearTimeout(cinematicResultTimer);
    if (delay > 0) {
      box.classList.add('hidden');
      cinematicResultTimer = setTimeout(renderResult, delay + 20);
      return;
    }
    box.classList.toggle('hidden', !show);
    if (!show) { clearTimeout(reveal.timer); clearTimeout(reveal.finaleTimer); cancelAnimationFrame(reveal.frame); $('#score-finale').classList.add('hidden'); reveal.key = ''; return; }
    const amHost = r.hostId === state.user.id, me = mySide(), last = g.round >= g.totalRounds;
    const btn = $('#btn-result-next');
    const vote = g.phase === 'result' && !last, voted = g.nextReady?.includes(state.user.id);
    btn.classList.toggle('hidden', vote ? state.role !== 'player' : !(amHost || (state.user.isAdmin && state.role === 'player')));
    btn.disabled = vote && voted;
    const simple = g.phase === 'final' ? g.final?.simple : g.results.at(-1)?.simple;
    box.classList.toggle('award-stage', g.phase === 'final' && !simple);
    box.classList.toggle('simple-settlement', !!simple);
    box.classList.toggle('capture-settlement', simple === 'capture');
    if (g.phase === 'result') renderRoundResult(g, me, last);
    else { clearTimeout(reveal.finaleTimer); $('#score-finale').classList.add('hidden'); renderFinal(g, me); }
    const teamStage = g.phase === 'result';
    box.classList.toggle('team-stage', teamStage);
    $('#result-team-section').classList.remove('hidden');
    $('#result-personal-section').classList.toggle('hidden', teamStage || !!simple);
    if (teamStage && (!reveal.done || !$('#score-finale').classList.contains('hidden'))) btn.classList.add('hidden');
    btn.textContent = g.phase === 'final' ? '대기실로 돌아가기' : last ? '최종 순위 보기' : voted ? '준비했어요' : '다음 라운드 준비완료';
    renderResultWait();
  }
  function renderResultWait() {
    const r = state.room, g = r && r.game; if (!g || !['result', 'final'].includes(g.phase)) return;
    if (g.phase === 'result' && g.round < g.totalRounds) {
      const active = r.players.filter(p => p.connected);
      const sec = Math.max(0, Math.ceil((g.phaseEndsAt - serverNow()) / 1000));
      $('#result-wait').textContent = `자동 시작 ${sec}초 · 준비 ${active.filter(p => g.nextReady?.includes(p.userId)).length}/${active.length}`;
      return;
    }
    const amHost = r.hostId === state.user.id, host = r.players.find(p => p.userId === r.hostId);
    const left = g.phaseEndsAt ? fmtTime(g.phaseEndsAt - serverNow()) : '';
    const what = g.phase === 'final' ? '대기실로 돌아가요' : g.round >= g.totalRounds ? '최종 순위를 보여 줘요' : '다음 라운드가 시작돼요';
    $('#result-wait').textContent = amHost ? `버튼을 누르지 않으면 ${left} 뒤 자동으로 ${what}` : `방장(${host ? host.username : '-'})을 기다리는 중 · ${left} 뒤 자동으로 ${what}`;
  }
  let incomeKey = '', incomeTimer;
  function renderIncome(res) {
    const p = res.players?.find(p => p.uid === state.user.id), box = $('#round-income');
    box.classList.toggle('hidden', !p || state.role !== 'player');
    if (!p || state.role !== 'player') return;
    const target = Math.max(0, Math.round(p.earned)), key = `${state.room.id}:${res.round}:${p.uid}:${target}`;
    if (incomeKey === key) return;
    incomeKey = key; clearTimeout(incomeTimer);
    let shown = 0;
    const value = $('#round-income-value');
    box.firstElementChild.textContent = res.round === '최종' ? '경기에서 번 총 골드' : '이번 라운드에 번 골드';
    value.textContent = '0G'; $('#round-income-total').textContent = `${target.toLocaleString('ko-KR')}G`;
    const phase = state.room.game.phase;
    const step = () => {
      if (incomeKey !== key || state.room?.game?.phase !== phase || state.screen !== 'game' || shown >= target) return;
      shown = Math.min(target, shown + 50); value.textContent = `${shown.toLocaleString('ko-KR')}G`; Sfx.play('cashout');
      if (shown < target) incomeTimer = setTimeout(step, WGame.G.world?.visuals?.cashStepMs ?? 66);
      else if (phase === 'final') { Sfx.play('cashout', { final: true }); confetti(150); }
    };
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) value.textContent = `${target.toLocaleString('ko-KR')}G`;
    else if (target) incomeTimer = setTimeout(step, 160);
  }
  const scoreLabels = { kill: '처치 점수', finalKill: '파이널 킬 보너스', death: '사망 감점', damage: '공격 피해 점수', snowman: '눈사람 피해·회복 점수', melt: '눈사람 손실 감점', loot: '금고 털이 점수', earned: '골드 수입 점수', vault: '금고 잔액 점수' };
  const scoreEntries = fields => Object.entries(scoreLabels).filter(([id]) => !fields || fields.includes(id));
  const reveal = { key: '', timer: null, finaleTimer: null, frame: 0, stages: [], done: false, captureFinish:null };
  function setCount(c, n) {
    if (c.shown === n) return;
    c.shown = n; c.el.textContent = `${n > 0 && c.plus ? '+' : ''}${rankNumber.format(n)}${c.unit}`;
  }
  const clamp01 = n => Math.min(1, Math.max(0, n));
  function settleCard(card, time) {
    card.lines.forEach(({ group, c, offset }) => {
      if (time < offset) return;
      group.classList.remove('hidden');
      const n = Math.round(c.target * (1 - (1 - clamp01((time - offset) / 250)) ** 2));
      setCount(c, n);
    });
    const totals = clamp01((time - card.totalsAt) / 240);
    if (totals > 0) {
      card.totals.classList.remove('hidden');
      setCount(card.score, Math.round(card.score.target * totals));
      setCount(card.points, Math.round(card.points.target * totals));
    }
  }
  function animateFinale() {
    const finale = $('#score-finale'), teams = [...finale.querySelectorAll('.score-finale-team')].map(node => ({ node, score: node.querySelector('strong'), start: Number(node.dataset.start), gain: Number(node.dataset.gain), shown: null }));
    finale.classList.remove('hidden');
    teams.forEach(({node}, i) => { node.style.setProperty('--score-delay', `${Math.min(i * 155, 1000)}ms`); });
    const start = performance.now();
    const paint = elapsed => {
      for (const [i, t] of teams.entries()) {
        const p = clamp01((elapsed - 380 - Math.min(i * 155, 1000)) / 560);
        const score = t.start + Math.round(t.gain * (1 - (1 - p) ** 2));
        if (t.shown !== score) { t.score.textContent = rankNumber.format(score); t.shown = score; }
      }
    };
    const frame = now => {
      if (state.room?.game?.phase !== 'result' || state.screen !== 'game') return;
      const elapsed = now - start;
      paint(elapsed);
      if (elapsed < 1950) reveal.frame = requestAnimationFrame(frame);
    };
    reveal.frame = requestAnimationFrame(frame);
    reveal.timer = setTimeout(() => { cancelAnimationFrame(reveal.frame); paint(Infinity); finale.classList.add('score-landed'); }, 1950);
    reveal.finaleTimer = setTimeout(() => { cancelAnimationFrame(reveal.frame); finale.classList.add('hidden'); renderResult(); }, 2400);
  }
  function finishReveal(skip = false) {
    clearTimeout(reveal.timer); cancelAnimationFrame(reveal.frame);
    if (reveal.done || state.room?.game?.phase !== 'result') return;
    reveal.done = true;
    for (const card of reveal.stages) { card.root.classList.remove('hidden'); settleCard(card, Infinity); }
    $$('.round-team[data-winner="true"]').forEach(card => card.classList.add('win'));
    $('#btn-result-skip').classList.add('hidden');
    $('#result-win').classList.remove('hidden');
    const side = mySide(), win = state.room.game.results.at(-1)?.winners.includes(side);
    Sfx.play(win ? 'win' : side ? 'lose' : 'result');
    if (skip || matchMedia('(prefers-reduced-motion: reduce)').matches) { renderResult(); return; }
    animateFinale();
  }
  function stepReveal() {
    if (state.room?.game?.phase !== 'result' || state.screen !== 'game' || reveal.done) return;
    for (const card of reveal.stages) card.root.classList.remove('hidden');
    const start = performance.now(); let tick = -1;
    const animate = now => {
      if (state.room?.game?.phase !== 'result' || state.screen !== 'game' || reveal.done) return;
      const time = now - start, next = Math.floor(time / 105);
      reveal.stages.forEach((card, i) => settleCard(card, time - Math.min(180, i * 45)));
      if (next > tick && next < 13) { tick = next; Sfx.play('goldCount', { count: true, pitch: 430 + 42 * next }); }
      if (time < 1850) reveal.frame = requestAnimationFrame(animate);
      else finishReveal();
    };
    reveal.frame = requestAnimationFrame(animate);
    reveal.timer = setTimeout(finishReveal, 1950);
  }
  $('#btn-result-skip').addEventListener('click', () => { if (reveal.captureFinish) reveal.captureFinish(); else finishReveal(true); $('#result-title').focus(); });

  function treeProgress(t) {
    if (!t) return '';
    const regular = t.items.filter(o=>!o[0]).length, star=t.items.some(o=>o[0]);
    return t.complete ? '트리 완성!' : `장식 ${regular}/${t.goal || 14} · ${star ? '별 확보' : '별 없음'}`;
  }
  function paintTree(cv,tree,opt) {
    const c=cv.getContext('2d'); c.clearRect(0,0,cv.width,cv.height);
    CaptureArt.draw(c,cv.width/2,cv.height-9,tree,opt);
  }
  function captureSettlement(rows, me, final) {
    const box=$('#result-teams'), skip=$('#btn-result-skip'), reduced=matchMedia('(prefers-reduced-motion: reduce)');
    box.innerHTML=rows.map(t=>`<article class="capture-result-tree ${t.id===me?'mine':''}" style="--tree-team:${esc(t.color)}">
      <div class="ct-name"><i></i><strong>${esc(t.name)}</strong><span>${t.place}위</span></div>
      <canvas width="166" height="184" aria-hidden="true"></canvas>
      <p class="ct-progress">${t.tree?.complete ? '<strong class="ct-complete" hidden><span aria-hidden="true">✦ </span>완성!</strong>' : `${final ? '마지막 라운드 · ' : ''}${esc(treeProgress(t.tree))}`}</p>
      <div class="ct-count">${final ? '누적 ' : '+'}<b>${final ? rankNumber.format(t.points) : '0'}</b>승점 <span aria-hidden="true"></span></div>
      ${final ? '' : `<div class="ct-points">누적 <b>${rankNumber.format(t.total-t.pts)}</b>승점</div>`}
    </article>`).join('');
    const cards=[...box.children].map((el,i)=>{
      const row=rows[i], tree={ ...row.tree,color:row.color }, cv=el.querySelector('canvas');
      const totals=(tree.items||[]).reduce((a,o)=>{ a.push(a.at(-1)+o[4]);return a; },[0]);
      return {cv,tree,totals,count:el.querySelector('.ct-count b'),bump:el.querySelector('.ct-count span'),total:el.querySelector('.ct-points b'),badge:el.querySelector('.ct-complete'),earned:row.pts,prior:row.total-row.pts};
    });
    const max=Math.max(0,...cards.map(card=>card.totals.length-1));
    function showComplete(c) {
      paintTree(c.cv,c.tree,{scale:1.06});
      if (c.badge) c.badge.hidden=false;
      if (!final) { c.count.textContent=rankNumber.format(c.earned); c.total.textContent=rankNumber.format(c.prior+c.earned); }
      c.bump.textContent='';
    }
    function end() {
      cancelAnimationFrame(reveal.frame); reveal.captureFinish=null; reveal.done=true; skip.classList.add('hidden');
      cards.forEach(showComplete);
      if (!final) renderResult();
    }
    if (final || reduced.matches || !max) {
      // Final/instant rendering runs inside renderResult, so don't call it recursively.
      reveal.done=true;
      cards.forEach(showComplete);
      return;
    }
    reveal.captureFinish=end; reveal.done=false; skip.classList.remove('hidden');
    const gap=Math.min(240,7300/max), start=performance.now()+320;
    let previous=-1;
    const step=now=>{
      if (state.room?.game?.phase!=='result' || state.screen!=='game') return;
      if (reduced.matches) return end();
      const elapsed=now-start, index=Math.max(-1, Math.floor(elapsed/gap));
      if (index>=max) return end();
      if (index>=0 && index!==previous) Sfx.play('goldCount',{count:true,pitch:540+(index%7)*53});
      const pulse=index<0 ? 0 : Math.sin(Math.PI*Math.min(1,(elapsed%gap)/gap));
      for (const c of cards) {
        const n=c.totals.length-1, count=Math.min(n,index+1), active=index<n ? index : -1;
        if (index!==previous || previous===-1) { c.count.textContent=rankNumber.format(c.totals[count]); c.total.textContent=rankNumber.format(c.prior+c.totals[count]); c.bump.textContent=active>=0 ? `+${c.tree.items[active][4]}` : ''; }
        if (active>=0 || index<=n) paintTree(c.cv,c.tree,{scale:1.06,count,active,pulse});
      }
      previous=index; reveal.frame=requestAnimationFrame(step);
    };
    reveal.frame=requestAnimationFrame(step);
  }
  function renderSimpleResult(g, me, data, final) {
    const capture = data.simple === 'capture', rows = final ? data.sides : data.ranking;
    $('#result-round').textContent = final ? `${g.totalRounds}라운드 모두 끝` : `${g.round} / ${g.totalRounds} 라운드`;
    $('#result-title').textContent = `${capture ? '쟁탈전' : data.tiebreak ? '단판 생존전' : '눈사람 생존'} ${final ? '최종 순위' : '라운드 정산'}`;
    $('#round-income').classList.add('hidden');
    $('#score-finale').classList.add('hidden');
    $('#btn-result-skip').classList.add('hidden');
    const win = $('#result-win'); win.classList.remove('hidden');
    const names = final ? rows.filter(t => t.place === 1).map(t => t.name) : rows.filter(t => data.winners.includes(t.id)).map(t => t.name);
    const stable = WGame.G.world?.bases.map(b => b.id) || [];
    const summary = [...rows].sort((a,b) => stable.indexOf(a.id) - stable.indexOf(b.id));
    win.innerHTML = `<b>${esc(names.length ? `${names.length > 1 ? '공동 ' : ''}${final ? '우승' : '승리'}: ${names.join(', ')}` : '무승부 · 획득 승점 없음')}</b>${capture ? '' : `<div class="simple-score" aria-label="누적 점수">${summary.map(t => `<span><small><i style="background:${t.color}"></i>${esc(t.name)}</small> <strong>${final ? t.points : t.total}</strong></span>`).join('<span aria-hidden="true">:</span>')}</div>`}`;
    $('#result-teams-title').textContent = capture ? (final ? '마지막 트리 · 누적 승점' : '팀별 트리와 승점') : '팀별 승점';
    if (capture) return captureSettlement(rows,me,final);
    $('#result-teams').innerHTML = rows.map(t => `<article class="rt ${t.id === me ? 'mine' : ''}"><div class="rt-name"><i style="background:${t.color}"></i><span>${esc(t.name)}</span></div><div class="rt-pts">${final ? `${t.points}승점` : `+${t.pts} · 누적 ${t.total}`}</div></article>`).join('');
    reveal.done = true;
  }
  function renderRoundResult(g, me, last) {
    const res = g.results[g.results.length - 1]; if (!res) return;
    const key = `${state.room.id}:${res.round}`;
    if (key === reveal.key) return;
    clearTimeout(reveal.timer); clearTimeout(reveal.finaleTimer); cancelAnimationFrame(reveal.frame);
    reveal.key = key; reveal.done = false; reveal.captureFinish=null;
    if (res.simple) return renderSimpleResult(g, me, res, false);
    $('#result-round').textContent = `${res.round} / ${g.totalRounds} 라운드`;
    const solo = state.room.mode === 'solo';
    $('#result-title').textContent = `${res.round}라운드 ${solo ? '개인전' : '팀전'} 정산`;
    $('#round-income').classList.add('hidden');
    const names = res.winners.map(id => `<b style="color:${sideCol(id)}">${esc(sideName(res, id))}</b>`).join(', ');
    const iWon = me && res.winners.includes(me);
    $('#result-win').innerHTML = (res.draw ? `공동 승리! ${names}` : names ? `승리: ${names}` : '생존자 없이 종료됐어요') + (res.tiebreak ? ' <span class="muted small">(단판 승부전)</span>' : '') +
      (iWon ? `<div class="me-win">${solo ? '이번 라운드에서 이겼어요!' : '우리가 이겼어요!'} 🎄</div>` : me && state.role === 'player' && !last ? '<div class="muted small">다음 라운드에서 역전해 봐요</div>' : '');
    $('#result-teams-title').textContent = `${solo ? '개인별' : '팀별'} 점수 정산`;
    const neutral = WGame.G.world?.bases.map(b => b.id) || [];
    const rows = [...res.ranking].sort((a, b) => neutral.indexOf(a.id) - neutral.indexOf(b.id));
    const finale = $('#score-finale'); finale.classList.remove('score-landed');
    finale.innerHTML = rows.map(t => `<div class="score-finale-team" style="--side-color:${t.color}" data-start="${t.total - t.pts}" data-gain="${t.pts}"><small>${esc(t.name)}</small><strong>${rankNumber.format(t.total - t.pts)}</strong>${t.pts ? `<b>+${rankNumber.format(t.pts)}</b>` : ''}</div>`).join('<i>:</i>');
    $('#result-teams').innerHTML = rows.map(t => {
      const flag = Art.flag(t.color).toDataURL();
      return `<article class="rt round-team flag-land hidden ${solo ? 'solo-result' : ''} ${t.id === me ? 'mine' : ''}" data-winner="${Boolean(t.win)}" style="--team-color:${t.color}"><header class="rt-name"><img src="${flag}" width="25" height="32" alt=""><div>${esc(t.name)}${teamNames(res.players, t.id)}</div><span class="round-rank">${t.place}위</span></header>
        <dl class="round-breakdown">${scoreEntries(res.scoreFields).map(([id, label]) => { const n = t.breakdown?.[id] ?? 0; return `<div class="hidden" data-line="${id}"><dt>${label}</dt><dd data-count="${n}" data-plus>0</dd></div>`; }).join('')}
          <div class="round-gold hidden"><dt>이번 라운드 총 수입</dt><dd><strong data-count="${t.earned ?? 0}" data-unit="G">0G</strong></dd></div></dl>
        <dl class="round-vault"><div class="round-vault-line hidden"><dt>금고 잔액</dt><dd data-count="${t.balance ?? 0}" data-unit="G">0G</dd></div><div class="round-vault-line hidden"><dt>${last ? '다음 라운드 없음 · 이자' : '금고 이자 · 다음 라운드'}</dt><dd data-count="${t.nextInterest ?? 0}" data-unit="G" data-plus>0G</dd></div></dl>
        <div class="round-totals hidden"><div class="round-score"><span>라운드 점수</span><strong data-count="${t.score}" data-unit="점">0점</strong></div><div class="round-victory"><span>획득 승점</span><strong data-count="${t.pts}" data-plus>0</strong><span>누적 ${rankNumber.format(t.total)}</span>${t.survivalBonus ? '<span>눈사람 생존 +1</span>' : ''}${last ? '' : `<span>지원금 ${t.support.toLocaleString('ko-KR')}G / 명</span>`}</div></div></article>`;
    }).join('');
    const counter = el => ({ el, target: Number(el.dataset.count), plus: el.hasAttribute('data-plus'), unit: el.dataset.unit || '' });
    reveal.stages = $$('.round-team').map(root => ({ root,
      totals: root.querySelector('.round-totals'), totalsAt: 1380,
      score: counter(root.querySelector('.round-score strong')), points: counter(root.querySelector('.round-victory strong')),
      lines: [...root.querySelectorAll('[data-line], .round-gold, .round-vault-line')].map((group, i) => ({ group, c: counter(group.querySelector('[data-count]')), offset: i * 105 }))
    }));
    $('#result-panel .result-body').scrollTop = 0;
    $('#result-win').classList.add('hidden'); $('#btn-result-skip').classList.remove('hidden');
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) finishReveal();
    else reveal.timer = setTimeout(stepReveal, 100);
  }
  function teamNames(players, id) {
    const names = (players || []).filter(p => p.side === id).map(p => esc(p.name));
    return state.room.mode === 'team' && names.length ? `<small class="result-team-members">${names.join(' · ')}</small>` : '';
  }
  function mvpBox(players, mvpId, worstId, roundMvps) {
    const by = (id) => players.find(p => p.uid === id);
    const m = by(mvpId), w = by(worstId);
    const card = (p, cls, label) => p ? `<div class="mvp-card ${cls}"><canvas data-mvpchar="${esc(p.color || '#ccc')}" data-lv="${p.level || 1}" width="24" height="34" aria-hidden="true"></canvas><div><div class="mvp-lbl">${label}</div><b>${esc(p.name)}</b><span>기여도 ${p.score.toLocaleString()}점</span></div></div>` : '';
    let html = `<div class="mvp-row">${card(m, 'mvp', roundMvps ? '최종 MVP' : '이번 라운드 MVP')}${card(w, 'worst', '워스트')}</div>`;
    if (roundMvps && roundMvps.length) html += `<div class="mvp-rounds">${roundMvps.map(r => `<span><i style="background:${r.color}"></i>${r.round}R ${esc(r.name)}</span>`).join('')}</div>`;
    $('#result-mvp').innerHTML = html;
    $$('#result-mvp canvas[data-mvpchar]').forEach(cv => {
      const x = cv.getContext('2d'), lk = Art.levelLook(Number(cv.dataset.lv));
      if (lk.glow) Art.aura(x, 12, 31, lk.color, lk.glow, 0.4);
      Art.drawCharacter(x, 12, 32, cv.dataset.mvpchar, 0, 0);
      if (lk.angel) Art.angelRing(x, 12, 0, 0);
    });
  }
  function playersTable(list, total) {
    const team = state.room.mode === 'team';
    const title = p => {
      if (p.roundTitle) return esc(p.roundTitle);
      const deeds = [[p.loot / 65, '설원의 운반꾼'], [(p.smHeal || 0) / 6, '눈성의 파수꾼'], [p.sold / 100, '겨울 장부의 주인'], [(p.smDmg || 0) / 12, '서리성의 개척자'], [p.kills * 2 + p.hits / 5, '눈보라의 명사수'], [(p.trapHits + p.tackles) * 1.5, '흰길의 복병'], [p.dug / 4, '눈밭의 탐험가']];
      return deeds.sort((a, b) => b[0] - a[0]).find(([n]) => n > 0)?.[1] || '겨울 원정대원';
    };
    const name = (p) => `<td><span class="pn"><i style="background:${team && p.side ? sideCol(p.side) : p.color}"></i>${esc(p.name)}${p.mvp ? ' <em class="tag-mvp">MVP</em>' : ''}${p.worst ? ' <em class="tag-worst">워스트</em>' : ''}${p.left ? ' (나감)' : ''}</span>${total ? '' : `<span class="round-title">${title(p)}</span>`}</td>`;
    const cls = (p) => `${p.uid === state.user.id ? 'me' : ''} ${p.left ? 'left' : ''}`;
    const G = (n) => n ? n.toLocaleString() + 'G' : '-';
    if (!total) {
      let rank = 1;
      $('#result-players').innerHTML = `<thead><tr><th scope="col">순위</th><th scope="col">이름</th><th scope="col">기여도</th><th scope="col">처치 / 사망</th><th scope="col">명중률</th><th scope="col">준 / 받은 피해</th><th scope="col" title="눈사람 피해 / 회복">눈사람</th><th scope="col">태클 / 덫</th><th scope="col">채집품 판매</th><th scope="col">약탈 배달</th></tr></thead><tbody>` +
        list.map((p, i) => { if (i && p.score !== list[i - 1].score) rank = i + 1; return `<tr class="${cls(p)}"><td>${rank}위</td>${name(p)}<td><b>${p.score.toLocaleString()}</b></td><td>${p.kills} / ${p.deaths}</td><td>${p.throws ? p.acc + '%' : '—'}</td><td>${p.dmg} / ${p.taken}</td><td>${p.smDmg || 0} / ${p.smHeal || 0}</td><td>${p.tackles} / ${p.trapHits}</td><td>${G(p.sold)}</td><td>${G(p.loot)}</td></tr>`; }).join('') + '</tbody>';
      return;
    }
    $('#result-players').innerHTML = `<thead><tr><th scope="col">이름</th><th scope="col">기여도</th><th scope="col">처치 / 사망</th><th scope="col" title="맞힌 수 / 던진 수">명중률</th><th scope="col">준 / 받은 피해</th><th scope="col">태클 / 덫</th><th scope="col" title="파낸 물건의 값">채집</th><th scope="col">판매</th><th scope="col">금고 털기</th><th scope="col">받은 이자</th></tr></thead><tbody>` +
      list.map(p => `<tr class="${cls(p)}">${name(p)}<td><b>${p.score.toLocaleString()}</b></td><td>${p.kills} / ${p.deaths}</td><td>${p.throws ? p.acc + '%' : '-'}</td><td>${p.dmg} / ${p.taken}</td><td>${p.tackles} / ${p.trapHits}</td><td>${G(p.digValue)}</td><td>${G(p.sold)}</td><td>${G(p.loot)}</td><td>${G(p.interest)}</td></tr>`).join('') + '</tbody>';
  }
  function renderFinal(g, me) {
    $('#result-win').classList.remove('hidden');
    renderIncome({ round: '최종', players: g.final?.players });
    const f = g.final; if (!f) return;
    if (f.simple) return renderSimpleResult(g, me, f, true);
    $('#result-round').textContent = `${f.rounds}라운드 모두 끝`;
    $('#result-title').textContent = '겨울 원정대 시상식';
    const top = f.sides.filter(x => x.place === 1);
    const mine = f.sides.find(x => x.id === me);
    const pod = f.sides.slice(0, 3), order = pod.length === 3 ? [pod[1], pod[0], pod[2]] : pod.length === 2 ? [pod[1], pod[0]] : pod;
    const hgt = { 1: 70, 2: 50, 3: 36 }, col = { 1: '#ffe37a', 2: '#d7e0ee', 3: '#e0a872' };
    $('#result-win').innerHTML = `우승: ${top.map(x => `<b style="color:${x.color}">${esc(x.name)}</b>`).join(', ')}` +
      (mine ? `<div class="${mine.place === 1 ? 'me-win' : 'muted small'}">${mine.place === 1 ? '축하해요! 메리 크리스마스! 🎄' : `우리는 ${mine.place}위예요`}</div>` : '') +
      `<div class="podium">${order.map(x => `<div><div class="pd-name" style="color:${x.color}">${esc(x.name)}</div><div class="pd-col" style="height:${hgt[Math.min(3, x.place)]}px;background:${col[Math.min(3, x.place)]}">${x.place}</div></div>`).join('')}</div>`;
    $('#result-teams-title').textContent = '누적 순위 · 승점 우선, 동점이면 총점';
    const entries = scoreEntries(f.scoreFields);
    $('#result-teams').innerHTML = f.sides.map(t => `<div class="rt ${t.place === 1 ? 'win' : ''} ${t.id === me ? 'mine' : ''}"><div class="rt-place" aria-label="${t.place}위">${t.place}</div>
      <div class="rt-name"><i style="background:${t.color}"></i><div>${esc(t.name)}${teamNames(f.players, t.id)}</div></div><div class="rt-pts">승점 ${t.points}</div>
      <div class="rt-meta">총점 ${t.score.toLocaleString('ko-KR')}점 · 처치 ${t.kills}<div class="award-rounds">${t.rounds.map(r => `<span>${r.round}R +${r.pts}</span>`).join('')}</div>${entries.length ? `<div>${entries.map(([id, label]) => `${label} ${t.breakdown?.[id] ?? 0}`).join(' · ')}</div>` : ''}</div></div>`).join('');
    f.players.forEach(p => { p.mvp = p.uid === f.mvp; });
    mvpBox(f.players, f.mvp, null, f.roundMvps);
    playersTable(f.players, true);
  }
  $('#btn-result-next').addEventListener('click', async () => {
    const b = $('#btn-result-next'); b.disabled = true;
    const r = await emit('room:next'); if (!r.ok || !state.room?.game?.nextReady?.includes(state.user.id)) b.disabled = false;
    if (!r.ok) toast(r.error, true); else Sfx.play('click');
  });

  // ---------------------------------------------------------- 3단계: 가방 · 상점
  const iconCache = new Map();
  function iconURL(id, gradeId) {
    const gr = gradeRow(gradeId), key = id + '|' + (gr ? gr.id : '');
    if (!iconCache.has(key)) iconCache.set(key, Art.itemCard(id, gr ? gr.color : '#9aa4b8', gr ? gr.glow : 0).toDataURL());
    return iconCache.get(key);
  }
  const tables = () => (WGame.G.world && WGame.G.world.tables) || { grades: [], items: [], junk: [], shovels: [], upgrades: [] };
  const gradeRow = (id) => id ? tables().grades.find(g => g.id === id) : null;
  function entryName(e) {
    if (e.kind === 'item') return (tables().items.find(i => i.id === e.id) || { name: e.id }).name;
    return (tables().junk.find(j => j.id === e.id) || { name: e.name || e.id }).name;
  }
  function entryDesc(e) {
    const r = e.kind === 'item' ? tables().items.find(i => i.id === e.id) : tables().junk.find(j => j.id === e.id);
    return r ? r.desc || '' : '';
  }
  const josa = (w, a, b) => { const c = String(w).charCodeAt(String(w).length - 1); return w + (c >= 0xAC00 && c <= 0xD7A3 && (c - 0xAC00) % 28 ? a : b); };
  const priceText = (e) => e.coupon ? '팔 수 없음' : e.price == null ? '팔 때 정해짐' : `${e.price.toLocaleString()}G`;
  function gradeTag(e) {
    if (e.kind === 'item') { const g = gradeRow(e.grade); return g ? `<span class="bg" style="color:${g.color}">${esc(g.name)}</span>` : ''; }
    return `<span class="bg muted">${e.kind === 'junk' ? '쓰레기' : '이상한 물건'}</span>`;
  }

  function renderMe() {
    const me = state.me; if (!me || !Array.isArray(me.bag)) return;
    me.tier = me.tier || { id: 'light', name: '가벼움', speed: 1 }; me.traps = me.traps || {};
    $('#hud-gold b').textContent = me.unlimited ? '∞' : me.gold.toLocaleString();
    $('#btn-admin-gold').setAttribute('aria-pressed', String(me.unlimited));
    const n = me.bag.reduce((a, b) => a + b.n, 0);
    const fill = Math.min(1, n / (me.bagCap || 20));
    $('#bag-ring').style.setProperty('--fill', (fill * 360).toFixed(1) + 'deg');
    $('#btn-bag').classList.toggle('full', fill >= 1);
    $('#btn-bag').setAttribute('aria-label', `가방 열기 (${n}/${me.bagCap || 20}칸)`);
    renderAmmo();
    $('#hud-expect').textContent = me.bagValue ? ` +약 ${me.bagValue.toLocaleString()}` : '';
    $('#me-wt').textContent = `무게 ${me.weight}`;
    $('#me-wt').dataset.tier = me.tier.id;
    $('#me-wt').title = `가방 무게 ${me.weight} · ${me.tier.name} (걸음 ${Math.round(me.tier.speed * 100)}%)`;
    const sk = Math.max(...['luck', 'speed', 'drop'].map(k => me.growth?.[k] || 1)), slot = $('#hud-toolbar .shovel-slot');
    if (slot && Number(slot.dataset.sh) !== sk) {
      slot.dataset.sh = sk; slot.querySelector('canvas') && slot.querySelector('canvas').remove();
      const c = Art.mk(16, 16); c.getContext('2d').drawImage(Art.shovelIcon(Art.shovelGrade(sk)), 0, 0); slot.appendChild(c);
      slot.title = `눈더미 파기 ${me.digSec}초`;
    }
    const tn = trapCount();
    const ph = state.room && state.room.game && state.room.game.phase;
    $('#btn-trap').classList.toggle('hidden', (ph !== 'gather' && ph !== 'battle') || state.room?.game?.lootWindow || state.role !== 'player' || !tn);
    if (!me.traps[WGame.G.trapSel]) WGame.G.trapSel = Object.keys(me.traps).find(k => me.traps[k] > 0);
    renderTools();
    if (!$('#panel-bag').classList.contains('hidden')) renderBag();
    if (!$('#modal-shop').classList.contains('hidden')) renderShop();
  }

  const trapCount = () => { const t = state.me && state.me.traps; return t ? Object.values(t).reduce((a, b) => a + b, 0) : 0; };
  function renderBag() {
    const me = state.me || { bag: [] };
    const n = me.bag.reduce((a, b) => a + b.n, 0);
    $('#bag-sum').textContent = `${n}/${me.bagCap || 20}칸${n ? ` · 약 ${(me.bagValue || 0).toLocaleString()}G` : ''}${me.tier ? ` · 무게 ${me.weight} ${me.tier.name}` : ''}`;
    $('#bag-list').innerHTML = me.bag.length ? me.bag.map(e => `<div class="bag-row" title="${esc(entryDesc(e))}">
        <img src="${iconURL(e.id, e.grade)}" alt="">
        <div class="bi"><div class="bn">${esc(entryName(e))}</div>${gradeTag(e)} <span class="bp">· ${priceText(e)} · 무게 ${e.w ?? 0}</span></div>
        <div class="bc">×${e.n}</div></div>`).join('')
      : '<div class="bag-empty">가방이 비어 있어요.<br>눈더미를 파서 채워 보세요!</div>';
  }
  function toggleBag(force) {
    const el = $('#panel-bag'), open = force != null ? force : el.classList.contains('hidden');
    if (open && state.room?.game?.tutorial && state.room.game.tutorial.step !== 'bag') return;
    el.classList.toggle('hidden', !open); if (open) { renderBag(); if (state.room?.game?.tutorial?.step === 'bag') emit('game:act', { name: 'tutorialBag' }); }
    if (!open) el.querySelector('[data-closepanel]').classList.remove('training-focus');
  }
  $('#btn-bag').addEventListener('click', () => toggleBag());
  $$('[data-closepanel]').forEach(b => b.addEventListener('click', () => b.closest('#panel-board') ? toggleBoard(false) : toggleBag(false)));
  const paintBagIcon = () => { $('#bag-ico').style.backgroundImage = `url(${VaultPixel.bag()})`; };
  paintBagIcon();

  let shopTab = 'sell';
  $('#tutorial-next').addEventListener('click', () => {
    if (state.room?.game?.tutorial?.step === 'done') $('#btn-game-leave').click();
    else emit('game:act', { name: 'tutorialNext' });
  });
  const trainingTab = { sell: 'sell', buy: 'ammo', upgrade: 'upgrade', deposit: 'vault', withdraw: 'vault', interest: 'vault' };
  let shopOpener, bodyShopDead = false;
  const battleShop = () => state.room?.game?.phase === 'battle';
  const canOpenBattleShop = () => {
    const { bm, meStun, meDown } = WGame.G;
    return state.role === 'player' && !state.room?.game?.tutorial && bm && !bm.elim && (bm.dead ? bm.respawnIn != null : WGame.insideHQ() && !meStun && !meDown);
  };
  function closeShop() {
    clearVaultDrag?.();
    clearVaultSelection();
    closeModal('modal-shop');
    if (shopOpener instanceof HTMLElement && shopOpener !== document.body) shopOpener.focus({ preventScroll: true });
    shopOpener = null;
  }
  function stepShopTab(direction) {
    const tabs = $$('#shop-tabs .tab:not([hidden]):not(:disabled)');
    const tab = tabs[tabs.findIndex(tab => tab.dataset.stab === shopTab) + direction];
    tab?.click(); tab?.focus({ preventScroll: true }); tab?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    return tab;
  }
  window.addEventListener('keydown', (e) => {
    const modal = $('#modal-shop');
    if (modal.classList.contains('hidden')) return;
    if (['KeyA', 'KeyD'].includes(e.code) && !e.altKey && !e.ctrlKey && !e.metaKey && !e.isComposing && !e.target.closest?.('input, textarea, select, [contenteditable]')) {
      e.preventDefault(); e.stopImmediatePropagation();
      if (e.repeat) return;
      stepShopTab(e.code === 'KeyA' ? -1 : 1);
      return;
    }
    if (e.key === 'Tab') {
      const controls = [...modal.querySelectorAll('button:not(:disabled)')].filter(b => b.getClientRects().length);
      const edge = e.shiftKey ? controls[0] : controls.at(-1);
      if (document.activeElement === edge || !modal.contains(document.activeElement)) {
        e.preventDefault(); (e.shiftKey ? controls.at(-1) : controls[0])?.focus();
      }
      return;
    }
    if (!['Space', 'KeyE', 'Escape'].includes(e.code)) return;
    if (e.code === 'Space' && (battleShop() || $('#shop-sellall').classList.contains('hidden'))) return;
    e.preventDefault(); e.stopImmediatePropagation();
    if (e.repeat) return;
    if (e.code === 'Space') { if (!flipBusy) $('#shop-sellall').click(); } else closeShop();
  }, true);
  $('#shop-sellall').addEventListener('click', () => act('sell', { all: true }));
  async function openShop() {
    const r = await emit('game:act', { name: 'shopCheck' });
    if (!r.ok) return toast(r.error, true);
    WGame.G.keys.clear(); WGame.G.shift = false; WGame.G.stopTouch?.();
    if (battleShop()) shopTab = 'ammo';
    shopOpener = document.activeElement;
    toggleBag(false); openModal('modal-shop'); renderShop();
    const tab = $(`#shop-tabs [data-stab="${shopTab}"]`);
    (tab?.hidden ? $('#shop-body .training-focus:not(:disabled)') || $('#modal-shop [data-close]') : tab)?.focus({ preventScroll: true });
  }
  $$('#shop-tabs .tab').forEach(t => t.addEventListener('click', () => { clearVaultDrag?.(); shopTab = t.dataset.stab; renderShop({ resetScroll: true }); }));
  async function act(name, payload) {
    const r = await emit('game:act', { name, ...(payload || {}) }, ['deposit', 'withdraw'].includes(name) ? 5000 : undefined);
    if (!r.ok) { toast(r.error, true); Sfx.play('cancel'); } else if (r.msg) toast(r.msg);
    if (r.ok && !['sell', 'deposit', 'withdraw', 'flipCash'].includes(name)) Sfx.play(({ upgrade: 'upgrade', ammo: 'buy', shovel: 'upgrade', buyTrap: 'buy' })[name] || 'click');
    return r;
  }

  function lvTrack(lv) { return `<div class="lv-track">${Array.from({ length: 10 }, (_, i) => `<span class="${i < lv ? 'on' : ''}" style="--c:${Art.levelLook(i + 1).color}"></span>`).join('')}</div>`; }
  const wallet = me => me.unlimited ? 1e9 : me.gold;
  const moneyButtons = (amount, id, label) => `<div class="money-picker"><div class="money-buttons">${[10, 100, 500, 0].map(n => `<button type="button" class="btn btn-glass" aria-pressed="false" data-add-money="${n}">${n ? `+${n.toLocaleString()}G` : '초기화'}</button>`).join('')}</div><div class="money-selected">${label} <output id="${id}" aria-live="polite">${amount.toLocaleString()}G</output></div></div>`;
  const vaultFunds = me => Math.max(0, me.vault.gold - me.vault.pending);
  const vaultBuy = (attrs, cost, me) => !me.vault ? '' : `<button type="button" class="btn btn-glass" ${attrs} data-from-vault ${vaultFunds(me) < cost || !WGame.insideHQ() || WGame.G.bm?.dead ? 'disabled' : ''}>금고에서 꺼내 사기 · ${Number(cost).toLocaleString()}G</button>`;
  const pickedVault = { wd: [0, 0, 0, 0], dep: [0, 0, 0, 0] };
  const pickedChange = {};
  let vaultBusy = false, vaultNotice = '', clearVaultDrag = null, activeVaultBody = null, vaultShopDirty = false;
  const goldText = n => `${n.toLocaleString('ko-KR')}G`;
  const vaultSpecs = amount => [
    { name: '현금', value: 100, count: Math.floor(amount % 500 / 100) },
    { name: '금괴', value: 500, count: Number(amount >= 500), split: amount >= 1000 && amount % 1000 < 500 },
    { name: '다이아', value: 1000, count: Math.floor(amount / 1000) },
    { name: '잔돈', value: amount % 100, count: Number(amount % 100 > 0) }
  ];
  const selectionTotal = (key, specs) => specs.reduce((n, spec, i) => n + pickedVault[key][i] * spec.value, 0);
  function clearVaultSelection(key) {
    for (const k of key ? [key] : ['wd', 'dep']) pickedVault[k].fill(0);
    vaultNotice = '';
  }
  const vaultIcon = (i, count = 1) => `<img class="vault-icon" src="${VaultPixel.bundle(i, count)}" width="48" height="42" alt="">`;
  function vaultArt(key, available, { interest = 1, security = 1 } = {}) {
    const specs = vaultSpecs(available), steel = Math.min(10, security), trim = Math.min(10, interest), bag = key === 'dep';
    const piles = specs.map((spec, i) => {
      if (!spec.count) return '';
      const slot = VaultPixel.slot(i, !!specs[3].count, steel, bag);
      const art = bag ? vaultIcon(i,spec.count) : `<img class="vault-icon" src="${VaultPixel.pile(i,spec.count,!!specs[3].count,steel)}" width="52" height="48" alt="">`;
      return `<button type="button" class="vault-pile" style="--slot-x:${slot.x}%;--slot-bottom:${slot.bottom}%;--slot-floor-gap:${slot.gap ?? 0}cqi" data-pile="${key}" data-value="${i}" data-count="${spec.count}" ${spec.split ? 'data-split' : ''} aria-label="${spec.name} ${goldText(spec.value)}${spec.split ? '씩 나누기' : `, ${spec.count}묶음`}"><span class="vault-sprites">${art}</span><span class="vault-stock" aria-hidden="true">${spec.split ? '나누기' : `×${spec.count.toLocaleString('ko-KR')}`}</span><span class="vault-picked" hidden></span><span class="vault-caption">${spec.name} <b>${goldText(spec.value)}</b></span></button>`;
    }).join('');
    return `<div class="vault-shelf${specs[3].count ? ' with-change' : ''}" data-steel="${steel === 10 ? 'elite' : steel >= 7 ? 'plated' : steel >= 4 ? 'reinforced' : 'basic'}">${bag ? '' : `<img class="vault-room-pixel" src="${VaultPixel.room(steel,trim)}" width="192" height="86" alt="">`}${piles || '<span class="vault-empty">옮길 돈이 없어요</span>'}</div>`;
  }
  function wireVaultDrag(body, target, drop, onIdle) {
    const scroller = body.closest('dialog') || body;
    for (const pile of body.querySelectorAll('[data-pile]')) {
      let drag = null, suppress = false;
      const overZone = (x, y) => {
        const el = document.elementFromPoint(x, y);
        if (drag.zone.contains(el)) return true;
        if (!scroller.contains(el) || el?.closest('button, .vault-scene, .vault-bag')) return false;
        const rect = drag.zone.getBoundingClientRect();
        return x >= rect.left - 10 && x <= rect.right + 10 && y >= rect.top - 10 && y <= rect.bottom + 10;
      };
      const drawDrag = () => {
        if (!drag?.ghost) return;
        const { px, py, ghost } = drag;
        ghost.style.transform = `translate3d(${px}px,${py}px,0) translate(-50%,-50%)`;
        const over = overZone(px, py);
        drag.zone.classList.toggle('drop-over', over);
        if (!over) {
          const r = scroller.getBoundingClientRect();
          if (px >= r.left && px <= r.right && py >= r.top - 18 && py <= r.bottom + 18) {
            const speed = py < r.top + 30 ? -8 : py > r.bottom - 30 ? 8 : 0;
            if (speed) scroller.scrollTop += speed;
          }
        }
        drag.frame = requestAnimationFrame(drawDrag);
      };
      pile.onpointerdown = e => {
        suppress = false;
        if (clearVaultDrag || e.button !== 0 || !e.isPrimary || pile.disabled || (pile.dataset.dragDisabled ?? pile.getAttribute('aria-disabled')) === 'true') return;
        const zone = target(pile.dataset.pile);
        if (!zone) return;
        drag = { x: e.clientX, y: e.clientY, id: e.pointerId, zone };
        pile.setPointerCapture(e.pointerId);
        activeVaultBody = body;
        clearVaultDrag = () => {
          if (!drag) return;
          const { zone, ghost, id, frame } = drag; drag = clearVaultDrag = activeVaultBody = null;
          cancelAnimationFrame(frame);
          ghost?.remove(); zone.classList.remove('drop-ready', 'drop-over');
          if (pile.hasPointerCapture(id)) pile.releasePointerCapture(id);
        };
      };
      pile.onpointermove = e => {
        if (!drag || drag.id !== e.pointerId) return;
        drag.px = e.clientX; drag.py = e.clientY;
        if (!drag.ghost && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) >= 4) {
          drag.ghost = document.createElement('span'); drag.ghost.className = 'vault-drag-ghost';
          drag.ghost.innerHTML = vaultIcon(Number(pile.dataset.value));
          drag.ghost.setAttribute('aria-hidden', 'true');
          drag.ghost.inert = true;
          (body.closest('dialog') || document.body).append(drag.ghost);
          drag.zone.classList.add('drop-ready');
          drawDrag();
        }
      };
      const finish = e => {
        if (!drag || drag.id !== e.pointerId) return;
        const moved = !!drag.ghost || e.type === 'pointerup' && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) >= 4;
        const commit = moved && e.type === 'pointerup' && overZone(e.clientX, e.clientY);
        clearVaultDrag?.();
        suppress = moved;
        if (commit) drop(pile);
        if (onIdle) setTimeout(onIdle, 0);
      };
      pile.onpointerup = pile.onpointercancel = pile.onlostpointercapture = finish;
      pile.addEventListener('click', e => { if (e.detail && suppress) { suppress = false; e.stopImmediatePropagation(); e.preventDefault(); } }, true);
    }
  }
  function vaultScene(key, available, title, levels) {
    const withdraw = key === 'wd', amountTitle = withdraw ? '선택한 출금액' : '선택한 입금액';
    return `<section class="vault-scene vault-${withdraw ? 'safe' : 'pocket'}" data-vault-zone="${key}"><header><div><span>${withdraw ? '' : `<img src="${VaultPixel.bag()}" width="20" height="22" alt="">`}${title}</span><strong>${goldText(available)}</strong></div><div><span>${amountTitle}</span><output data-vault-total="${key}" aria-live="polite">0G</output></div></header>
      ${vaultArt(key, available, levels)}
      <div class="vault-actions"><button type="button" class="btn ${withdraw ? 'vault-withdraw' : 'btn-primary'}" data-transfer="${key}">${withdraw ? '출금' : '입금'}</button><button type="button" class="btn btn-glass" data-transfer="${key}" data-all>전체 ${withdraw ? '출금' : '입금'}</button>${withdraw ? '<button type="button" class="btn btn-glass vault-reset" data-vault-reset>선택 취소</button>' : ''}</div></section>`;
  }
  function bindVault(body, me) {
    const available = { wd: vaultFunds(me), dep: me.gold };
    const specs = { wd: vaultSpecs(available.wd), dep: vaultSpecs(available.dep) };
    const selected = key => selectionTotal(key, specs[key]);
    wireVaultDrag(body, key => body.querySelector(`[data-vault-zone="${key === 'wd' ? 'dep' : 'wd'}"]`), async pile => {
      if (vaultBusy || pile.dataset.dragDisabled === 'true' || pile.hidden) return;
      const key = pile.dataset.pile;
      vaultBusy = true; refresh();
      try {
        const r = await act(key === 'wd' ? 'withdraw' : 'deposit', { amount: specs[key][+pile.dataset.value].value });
        if (r.ok) clearVaultSelection(key); else vaultNotice = r.error;
      } finally { vaultBusy = false; if (!$('#modal-shop').classList.contains('hidden')) renderShop(); }
    }, () => { if (!vaultBusy && vaultShopDirty && !$('#modal-shop').classList.contains('hidden')) renderShop(); });
    for (const key of ['wd', 'dep']) {
      if (pickedChange[key] !== specs[key][3].value) {
        if (pickedVault[key][3]) vaultNotice = '잔액이 달라졌어요. 금액을 다시 골라 주세요.';
        pickedVault[key][3] = 0; pickedChange[key] = specs[key][3].value;
      }
      if (selected(key) > available[key] || specs[key].some((spec, i) => pickedVault[key][i] > spec.count)) {
        pickedVault[key].fill(0); vaultNotice = '잔액이 달라졌어요. 금액을 다시 골라 주세요.';
      }
    }
    const refresh = () => {
      for (const key of ['wd', 'dep']) {
        const total = selected(key);
        body.querySelector(`[data-vault-total="${key}"]`).value = goldText(total);
        body.querySelectorAll(`[data-pile="${key}"]`).forEach(b => {
          const i = Number(b.dataset.value), spec = specs[key][i], n = pickedVault[key][i], badge = b.querySelector('.vault-picked');
          b.classList.toggle('is-picked', n > 0); badge.hidden = !n; badge.textContent = `×${n}`;
          const canAdd = n < spec.count && total + spec.value <= available[key];
          b.setAttribute('aria-disabled', String(b.disabled || !canAdd || vaultBusy));
          b.dataset.dragDisabled = String(b.disabled || vaultBusy || available[key] < spec.value);
          b.setAttribute('aria-label', `${spec.name} ${goldText(spec.value)}${spec.split ? '씩 나누기' : `, ${spec.count}묶음`}${n ? `, ${n}묶음 선택` : ''}`);
        });
        body.querySelectorAll(`[data-transfer="${key}"]`).forEach(b => { b.disabled = vaultBusy || !(b.hasAttribute('data-all') ? available[key] : total); });
      }
      body.querySelector('[data-vault-notice]').textContent = vaultNotice;
      body.querySelector('[data-vault-reset]').disabled = vaultBusy || !(selected('wd') || selected('dep') || vaultNotice);
    };
    body.querySelectorAll('[data-pile]').forEach(b => b.addEventListener('click', () => {
      const key = b.dataset.pile, i = Number(b.dataset.value);
      if (vaultBusy) return;
      if (pickedVault[key][i] >= specs[key][i].count || selected(key) + specs[key][i].value > available[key]) vaultNotice = '선택할 수 있는 묶음이 없어요.';
      else { pickedVault[key][i]++; vaultNotice = ''; Sfx.play('click'); }
      refresh();
    }));
    body.querySelector('[data-vault-reset]').addEventListener('click', () => { clearVaultSelection(); refresh(); });
    body.querySelectorAll('[data-transfer]').forEach(b => b.addEventListener('click', async () => {
      if (vaultBusy) return;
      const key = b.dataset.transfer, amount = selected(key);
      const all = b.hasAttribute('data-all');
      vaultBusy = true; refresh();
      try {
        const r = await act(key === 'wd' ? 'withdraw' : 'deposit', all ? { all: true } : { amount });
        if (r.ok) clearVaultSelection(key); else vaultNotice = r.error;
      } finally { vaultBusy = false; if (!$('#modal-shop').classList.contains('hidden')) renderShop(); }
    }));
    refresh();
  }
  const raid = $('#raid-vault');
  let raidSession = '', raidView = '', raidDismissed = false, raidBusy = false;
  function cancelRaid() {
    clearVaultDrag?.();
    raidDismissed = true; raid.close(); emit('game:act', { name: 'lootCancel' });
  }
  $('#raid-cancel').addEventListener('click', cancelRaid);
  raid.addEventListener('cancel', e => { e.preventDefault(); cancelRaid(); });
  function updateRaid(loot, notice = '') {
    if (!loot?.ready) { if (raid.open) { clearVaultDrag?.(); raid.close(); } raidSession = raidView = ''; raidDismissed = false; return; }
    if (raidDismissed) return;
    const session = `${loot.side}:${loot.endsAt}`, view = `${session}:${loot.limit}:${loot.taken}:${loot.security}:${loot.interest}`;
    if (raidView === view && !notice) return;
    if (raidSession === session && (raidBusy || activeVaultBody?.id === 'raid-vault-body')) return;
    const focusIndex = raid.contains(document.activeElement) ? document.activeElement.dataset.value : null;
    clearVaultDrag?.();
    const specs = vaultSpecs(loot.limit);
    raidSession = session; raidView = view;
    const base = WGame.G.world?.bases.find(b => b.id === loot.side);
    $('#raid-vault-title').textContent = `${base?.name || '적'}${state.room.mode === 'team' ? ' 팀' : ''} 금고`;
    const body = $('#raid-vault-body');
    const packed = specs.map((spec, i) => {
      const item = loot.packed?.[i === 3 ? 'change' : spec.value];
      return !item ? '' : `<span class="raid-bag-item"><span class="raid-bag-icon" aria-hidden="true">${vaultIcon(i)}</span><span class="sr-only">${spec.name} </span><b>×${item.n}</b><small>${goldText(item.amount)}</small></span>`;
    }).join('');
    const bag = `<section class="vault-bag" data-raid-bag><img class="raid-bag-emblem" src="${VaultPixel.bag()}" width="40" height="44" alt=""><div class="raid-bag-heading"><b>내 가방</b><output aria-label="가방에 담은 금액">${goldText(loot.taken)}</output></div><div class="raid-bag-items">${packed || '<span>돈을 여기에 놓으세요</span>'}</div></section>`;
    body.innerHTML = `<section class="vault-scene raid-safe"><header><div><span>더 담을 수 있는 금액</span><strong>${goldText(loot.limit)}</strong></div></header>${vaultArt('raid', loot.limit, loot)}</section>${bag}<div class="vault-actions"><button type="button" class="btn vault-withdraw" data-raid-take ${loot.taken ? '' : 'disabled'}>운반하러 나가기</button></div>`;
    const pack = async b => {
      if (raidBusy || !raid.open) return;
      raidBusy = true;
      body.querySelectorAll('[data-pile]').forEach(p => p.setAttribute('aria-disabled', 'true'));
      const r = await emit('game:act', { name: 'lootTake', amount: specs[+b.dataset.value].value }, 5000);
      raidBusy = false;
      if (raidSession !== session || !raid.open) return;
      if (r.ok) Sfx.play('coin');
      const latest = WGame.G.bm?.loot;
      const current = latest?.ready && `${latest.side}:${latest.endsAt}` === session ? latest : loot;
      updateRaid(r.loot || current, r.ok ? '' : r.error || '다시 시도해 주세요.');
      if (r.ok) $('#raid-status').textContent = `가방에 ${goldText(r.loot.taken)}를 담았어요.`;
    };
    body.querySelectorAll('[data-pile]').forEach(b => b.onclick = () => pack(b));
    wireVaultDrag(body, () => body.querySelector('[data-raid-bag]'), pack);
    body.querySelector('[data-raid-take]').onclick = cancelRaid;
    if (!raid.open) { WGame.G.keys.clear(); WGame.G.shift = false; WGame.G.stopTouch?.(); raid.showModal(); }
    if (focusIndex != null) (body.querySelector(`[data-pile="raid"][data-value="${focusIndex}"]`) || body.querySelector('[data-raid-take]:enabled') || $('#raid-cancel')).focus({ preventScroll: true });
    $('#raid-status').classList.toggle('raid-status-visible', !!notice);
    $('#raid-status').textContent = notice;
  }
  function growthRows(ids, rows, me, w, allowMax = false) {
    return ids.map(id => {
      const lv = me.growth?.[id] || 1, next = rows.find(r => Number(r.level) === lv + 1);
      const unit = { move: '%', hp: ' HP', stamina: ' 기력', carry: '%', throw: '%', bag: '칸', drop: '%', interest: '%p', security: '초' }[id];
      const nextSecurity = id === 'security' && next ? [[w.security?.alarmLevel, '지연 경보'], [w.security?.sirenLevel, '조명·사이렌'], [w.growth?.stun ? w.growth.stunLevel : 0, '전기충격'], [w.security?.intrusionLevel, '침입 감지'], [w.security?.keeperLevel, '상점지기 방어']].filter(([level]) => level === lv + 1).map(([, name]) => name) : [];
      const effect = id === 'interest' ? `전체 이자율 ${me.vault.rate.toLocaleString()}%` : id === 'security' ? `금고 여는 시간 ${me.vault.openSeconds.toLocaleString()}초${next ? ` · 다음 강화: 열기 +${w.growth?.security ?? 0}초${nextSecurity.length ? `, ${nextSecurity.join('·')}` : ''}` : ''}` : id === 'luck' ? `행운 +${me.luckPct}%` : id === 'speed' ? `눈더미 하나 ${me.digSec}초` : `기본 대비 +${Math.round((lv - 1) * (w.growth?.[id] || 0) * 100) / 100}${unit || ''}`;
      let to = lv, cost = 0;
      if (allowMax) for (; to < 10; to++) {
        const price = Number(rows.find(r => Number(r.level) === to + 1)?.price);
        if (!Number.isFinite(price) || price < 0 || cost + price > me.gold) break;
        cost += price;
      }
      const maximum = allowMax ? `<button type="button" class="btn btn-glass" data-upgrade-max="${id}" data-to="${to}" data-cost="${cost}" ${to === lv ? 'disabled' : ''}>최대로 강화${to > lv ? ` · ${to}단계 · ${goldText(cost)}` : ''}</button>` : '';
      return `<div class="shop-row"><div class="si"><div class="sn">${esc(w.growthLabels?.[id] || id)} · ${lv}단계 ${lv === 10 ? '<span class="angel-tag">엔젤</span>' : ''}</div><div class="sd">${effect}</div>${lvTrack(lv)}</div>${next ? `<div class="pack-buttons"><button class="btn btn-primary" data-upgrade="${id}" ${wallet(me) < next.price ? 'disabled' : ''}>${Number(next.price).toLocaleString()}G</button>${vaultBuy(`data-upgrade="${id}"`, next.price, me)}${maximum}</div>` : ''}</div>`;
    }).join('');
  }
  const packButtons = (id, price, size, me, kind) => {
    size = Math.max(1, Math.floor(size) || 1);
    const tenCost = Math.ceil(price * 10 / size);
    const button = (label, cost, ten) => { const attrs = `data-buy="${esc(id)}" data-kind="${kind}" ${ten ? 'data-ten' : ''}`; return `<button type="button" class="btn btn-primary" ${attrs} ${wallet(me) < cost ? 'disabled' : ''}>${label} · ${cost.toLocaleString()}G</button>${vaultBuy(attrs, cost, me)}`; };
    return `<div class="pack-buttons">${kind === 'ammo' ? (id === 'basic' ? button('+10개', price, true) : button('6개', price, false)) : button(`${size}개`, price, false) + button('+10개', tenCost, true)}${price > 0 ? `<button type="button" class="btn btn-glass buy-maximum" data-buy="${esc(id)}" data-kind="${kind}" data-max ${me.gold < price ? 'disabled' : ''}>최대로 사기 · 최대 ${Math.floor(me.gold / price).toLocaleString()}묶음</button>` : ''}</div>`;
  };
  function captureGrowthRows(ids, me, w) {
    return ids.map(id => {
      const upgrade = w.capture?.upgrades[id]; if (!upgrade) return '';
      const level = me.growth?.[id] || 1, cost = upgrade.base * level;
      const timing = n => `${rankNumber.format((upgrade.detachMs + (n - 1) * upgrade.step) / 1000)}초`;
      const benefit = id === 'ornamentCarry' ? `한 번에 ${level}개` : `상대가 장식 하나를 떼는 데 ${timing(level)}${level < 10 ? ` → 강화 후 ${timing(level + 1)}` : ''}`;
      return `<div class="shop-row"><div class="si"><div class="sn">${esc(upgrade.label)} · ${level}단계</div><div class="sd">${benefit}</div>${lvTrack(level)}</div>${level < 10 ? `<button type="button" class="btn btn-primary" data-upgrade="${id}" ${wallet(me) < cost ? 'disabled' : ''}>${goldText(cost)}</button>` : ''}</div>`;
    }).join('');
  }
  function renderShop({ resetScroll = false } = {}) {
    const me = state.me; if (!me || !Array.isArray(me.bag)) return;
    $('#shop-gold').textContent = me.unlimited ? '∞' : rankNumber.format(me.gold);
    $('#shop-vault-gold').textContent = me.vault ? goldText(vaultFunds(me)) : '—';
    if (activeVaultBody?.id === 'shop-body' && shopTab === 'vault') { vaultShopDirty = true; return; }
    vaultShopDirty = false;
    me.tier = me.tier || { id: 'light', name: '가벼움', speed: 1 }; me.traps = me.traps || {};
    const training = state.room?.game?.tutorial?.step;
    const battle = battleShop(), dead = battle && !!WGame.G.bm?.dead;
    const capture = state.room?.variant === 'capture';
    $('#shop-title').textContent = capture ? '팀 노점' : '본부 상점';
    $('.shop-vault-gold').classList.toggle('hidden', capture);
    bodyShopDead = dead;
    const allowed = key => capture ? (battle ? key === 'ammo' : ['ammo', 'upgrade', 'tree', 'trap'].includes(key)) : key !== 'tree' && (training ? trainingTab[training] === key : !battle || key === 'ammo' || (key === 'vault' && !dead));
    if (trainingTab[training]) shopTab = trainingTab[training];
    if (!allowed(shopTab)) shopTab = 'ammo';
    if (flipBusy && shopTab === 'flip') return;
    $$('#shop-tabs .tab').forEach(t => {
      const selected = t.dataset.stab === shopTab;
      t.classList.toggle('active', selected); t.setAttribute('aria-pressed', String(selected));
      t.hidden = !!training || !allowed(t.dataset.stab);
    });
    $('#shop-sellall').classList.toggle('hidden', capture || battle || !!training && training !== 'sell');
    $('#shop-sellall').classList.toggle('training-focus', training === 'sell');
    $('#shop-sellall').disabled = !WGame.insideHQ() || !me.bag.some(e => !e.coupon);
    const body = $('#shop-body'), T = tables(), w = WGame.G.world || {};
    $('#shop-auto-note').classList.toggle('hidden', capture || battle || !w.autoDeposit);
    const lesson = state.room?.game?.tutorial;
    let html = lesson ? `<div class="shop-guide"><strong>${esc(lessons[lesson.step]?.[0] || '훈련 안내')}</strong><p>${trainingText(lesson.text)}</p>${lessons[lesson.step]?.[1] ? `<p>${esc(lessons[lesson.step][1])}</p>` : ''}</div>` : '';
    if (shopTab === 'sell' && !WGame.insideHQ()) {
      html += '<div class="bag-empty">물건은 <b>본부 안</b>에 들어가야 팔 수 있어요.<br>정문으로 들어가서 다시 열어 주세요.</div>';
    } else if (shopTab === 'sell') {
      const sellable = me.bag.filter(e => !e.coupon);
      const known = sellable.reduce((a, e) => a + (e.price || 0) * e.n, 0), unknown = sellable.some(e => e.price == null);
      html += sellable.length ? `<div class="shop-total">전부 팔면 <b>${known.toLocaleString()}G</b>${unknown ? ' + α' : ''}</div>` : '';
      html += me.bag.length ? me.bag.map(e => `<div class="shop-row">
          <img src="${iconURL(e.id, e.grade)}" alt="">
          <div class="si"><div class="sn">${esc(entryName(e))} ×${e.n}</div><div class="sd">${gradeTag(e)} · 1개 ${priceText(e)}</div></div>
          ${e.coupon ? '<span class="muted small">뽑기에서 써요</span>' : `<button class="btn btn-glass" data-sell="${esc(e.key)}" data-n="1">1개</button>${e.n > 1 ? `<button class="btn btn-glass" data-sell="${esc(e.key)}" data-n="${e.n}">모두</button>` : ''}`}
        </div>`).join('') : '<div class="bag-empty">팔 물건이 없어요. 채집 단계에서 눈더미를 파 보세요.</div>';
    } else if (shopTab === 'upgrade') {
      html += growthRows(training ? ['move'] : capture ? ['move', 'hp', 'stamina', 'throw'] : ['move', 'hp', 'stamina', 'carry', 'throw', 'bag'], T.upgrades, me, w, !training);
      if (capture) html += captureGrowthRows(['ornamentCarry'], me, w);
      html += '<p class="muted-note">분야마다 독립적으로 10단계까지 강화해요. 한 분야가 엔젤이 되어도 나머지는 계속 올릴 수 있어요.</p>';
    } else if (shopTab === 'tree') {
      const tree = WGame.G.capture?.trees.find(t=>t.id===mySide());
      html += `<div class="shop-tree-scene"><canvas width="142" height="154" aria-hidden="true"></canvas><div><strong>우리 팀 트리</strong><span>${esc(treeProgress(tree))}</span><p>장식을 달면 트리가 커져요. 장식 보호를 강화하면 상대가 장식을 떼는 데 더 오래 걸려요.</p></div></div>` + captureGrowthRows(['treeGuard'], me, w);
    } else if (shopTab === 'ammo') {
      if (dead) html += '<p class="shop-guide">부활을 기다리는 동안 보유 골드로 눈덩이를 살 수 있어요.</p>';
      const balls = (w.snowballs || []).filter(r => !training || r.id === 'basic');
      html += balls.map(r => {
        const have = `${me.ammo?.[r.id] || 0}개 있음`;
        const btn = packButtons(r.id, Number(r.price), Number(r.ammo), me, 'ammo');
        return `<div class="shop-row ammo-shop-row"><img src="${ballURL(r.id)}" alt=""><div class="si"><div class="sn">${esc(r.name)} <span class="muted small">· ${have}</span></div><div class="sd">피해 ${Math.round(r.damage * me.power * 10) / 10}${me.power > 1 ? ` (강화 ×${me.power})` : ''} · ${esc(ballEffect(r))}</div></div>${btn}</div>`;
      }).join('');
      html += '<p class="muted-note">전투 중에 1~6 키(또는 아래 칸)로 골라요. 다 쓰면 남아 있는 탄 중 높은 등급으로 전환해요.</p>';
    } else if (shopTab === 'shovel') {
      html += growthRows(['luck', 'speed', 'drop'], T.shovels, me, w);
    } else if (shopTab === 'trap') {
      const traps = T.traps || [], placed = me.trapsPlaced || 0, max = w.trapMax || 3;
      html += traps.map(r => `<div class="shop-row trap-shop-row"><img src="${Art.trapIcon(r.id).toDataURL()}" alt=""><div class="si"><div class="sn">${esc(r.name)} · ${me.traps?.[r.id] || 0}개 있음</div><div class="sd">${esc(r.desc || '')}</div></div>${packButtons(r.id, Number(r.price), 1, me, 'buyTrap')}</div>`).join('') || '<div class="bag-empty">팔고 있는 덫이 없어요.</div>';
      html += `<p class="muted-note">도구 막대에서 골라 T 키나 설치 버튼으로 깔아요. 설치 후 돌아와 밟으면 나도 걸려요. 최대 ${max}개 (지금 ${placed}개).</p>`;
    } else if (shopTab === 'flip') {
      const cf = w.coinflip || { minBet: 10, multiplier: 1.5, winChance: 50, maxStreak: 10 }, f = me.flip;
      const coupons = me.bag.filter(e => e.coupon).reduce((a, e) => a + e.n, 0);
      if (!f) {
        html += `<div class="flip-box"><img class="flip-coin" id="flip-coin" src="${coinURL(flipLast)}" alt="동전">
          <p class="muted-note">판돈을 걸고 앞·뒤를 맞혀요. 맞히면 ×${cf.multiplier}, 틀리면 걸었던 돈이 사라져요.<br>언제든 멈추고 받을 수 있어요. 최대 ${cf.maxStreak}번 연속.</p>
          ${moneyButtons(Math.min(me.gold, flipStake), 'flip-stake', '선택한 판돈')}
          <div class="flip-row"><button class="btn btn-primary" data-flipstart>걸기</button>
          ${coupons ? `<button class="btn btn-green" data-flipcoupon>행운 쿠폰 ${coupons}장 모두 쓰기</button>` : ''}</div>
          <p class="muted-note">최소 ${cf.minBet}G</p></div>`;
      } else {
        html += `<div class="flip-box"><img class="flip-coin" id="flip-coin" src="${coinURL(flipLast)}" alt="동전">
          <div class="flip-pot">${f.pot.toLocaleString()}G</div><div class="muted small">${f.streak}번 연속 성공${f.coupon ? ' · 쿠폰 판' : ''}</div>
          <div class="flip-row"><button class="btn btn-primary btn-lg" data-guess="front">앞면</button><button class="btn btn-primary btn-lg" data-guess="back">뒷면</button></div>
          <button class="btn btn-green" data-flipcash>그만하고 ${f.pot.toLocaleString()}G 받기</button>
          <p class="muted-note">준비 단계가 끝나면 자동으로 받아요.</p></div>`;
      }
    } else if (shopTab === 'vault') {
      const v = me.vault;
      html += `<p class="vault-instruction">가방이나 금고에 놓으면 한 묶음씩 바로 옮겨요.</p>
        <p class="vault-notice" data-vault-notice role="status"></p>
        ${vaultScene('wd', vaultFunds(me), v.team ? '팀 금고 잔액' : '내 금고 잔액', me.growth)}
        ${vaultScene('dep', me.gold, '내 가방 · 보유 골드')}
        <div class="vault-meta">다음 라운드 예상 이자 <b>+${goldText(v.nextInterest)}</b>${v.pending ? ` · 출금 대기 ${goldText(v.pending)}` : ''}</div>`;
      if (!battle && !training) html += growthRows(['interest', 'security'], T.upgrades, me, w);
      if (v.keeper && !training) {
        const k = v.keeper, o = k.offer;
        const action = k.down ? '재고용' : k.tier ? '강화' : '고용';
        const next = k.next, funds = me.unlimited || vaultFunds(me) >= (next?.cost ?? 0);
        const condition = !next ? '최고 등급이에요' : next.required > 10 ? '이 방에서는 금고지기가 꺼져 있어요' : `${next.name} · 보안 ${next.required}단계 · ${me.unlimited ? '관리자 무료' : goldText(next.cost)}${!o ? ' · 보안 강화가 필요해요' : !funds ? ' · 금고 골드가 부족해요' : ''}`;
        html += `<div class="shop-row"><div class="si"><div class="sn">${esc(k.name)}${k.tier ? ` · ${k.tier}등급` : ' · 금고지기 없음'}</div><div class="sd">${k.down ? '쓰러졌어요. ' : ''}${esc(condition)}</div></div>${next && next.required <= 10 ? `<button type="button" class="btn btn-glass" data-hire="${next.tier}" data-down="${k.down}" ${!o || !funds ? 'disabled' : ''}>${action}</button>` : ''}</div>`;
      }
      if (me.mates.length) html += `<div class="shop-row"><div class="si"><div class="sn">팀원 골드</div><div class="sd">${me.mates.map(m => `${esc(m.name)}${m.me ? '(나)' : ''} ${m.gold.toLocaleString()}G`).join(' · ')}</div></div></div>`;
      html += `<div class="vault-log">${v.log.length ? v.log.map(l => `<div>· ${esc(l.text)}</div>`).join('') : '<div>아직 기록이 없어요.</div>'}</div>
        <p class="muted-note">금고에 넣은 골드는 ${v.team ? '팀원 누구나 꺼낼 수 있어요.' : '나중에 꺼내 쓸 수 있어요.'}</p>`;
    }
    const scroll = resetScroll ? 0 : body.scrollTop;
    const focused = document.activeElement;
    const focusKeys = body.contains(focused) && focused instanceof HTMLButtonElement ? Object.entries(focused.dataset) : null;
    clearVaultDrag?.();
    body.innerHTML = html; body.scrollTop = scroll;
    const treePreview = body.querySelector('.shop-tree-scene canvas');
    if (treePreview) {
      const ownTree=WGame.G.capture?.trees.find(t=>t.id===mySide());
      const base=w.bases.find(b=>b.id===mySide());
      paintTree(treePreview,{ ...ownTree, color:base?.color, guard:me.growth.treeGuard },{scale:.88});
    }
    if (training) {
      body.querySelectorAll('[data-from-vault], [data-max]').forEach(b => b.remove());
      const actions = { buy: '[data-buy="basic"]', upgrade: '[data-upgrade="move"]', deposit: '[data-pile="dep"], [data-transfer="dep"]', withdraw: '[data-pile="wd"], [data-transfer="wd"]' };
      if (actions[training]) body.querySelectorAll(actions[training]).forEach(b => b.classList.add('training-focus'));
      if (training === 'interest') body.querySelectorAll('.vault-pocket .vault-actions button').forEach(b => b.hidden = true);
      if (training !== 'withdraw') body.querySelectorAll('.vault-safe .vault-actions button').forEach(b => b.hidden = true);
      if (training === 'withdraw') body.querySelectorAll('.vault-pocket .vault-actions button').forEach(b => b.hidden = true);
      body.querySelectorAll(training === 'interest' ? '.vault-pile' : training === 'withdraw' ? '.vault-pocket .vault-pile' : '.vault-safe .vault-pile').forEach(b => { b.disabled = true; });
    }
    body.querySelectorAll('[data-sell]').forEach(b => b.addEventListener('click', () => act('sell', { key: b.dataset.sell, n: Number(b.dataset.n) })));
    body.querySelectorAll('[data-upgrade]').forEach(b => b.addEventListener('click', () => act('upgrade', { stat: b.dataset.upgrade, fromVault: b.hasAttribute('data-from-vault') })));
    body.querySelectorAll('[data-upgrade-max]').forEach(b => b.addEventListener('click', async () => {
      const { upgradeMax: stat, to, cost } = b.dataset;
      b.disabled = true;
      await act('upgrade', { stat, all: true, to: Number(to), cost: Number(cost) });
      if (b.isConnected) renderShop();
    }));
    body.querySelector('[data-hire]')?.addEventListener('click', async e => {
      const b = e.currentTarget; b.disabled = true;
      await act('hireKeeper', { tier: Number(b.dataset.hire), down: b.dataset.down === 'true' }); renderShop();
    });
    body.querySelectorAll('[data-buy]').forEach(b => b.addEventListener('click', () => { b.disabled = true; act(b.dataset.kind, { id: b.dataset.buy, ten: b.hasAttribute('data-ten'), fromVault: b.hasAttribute('data-from-vault'), all: b.hasAttribute('data-max') }).then(renderShop); }));
    if (shopTab === 'vault') bindVault(body, me);
    const money = $('#flip-stake');
    const updateAmount = amount => {
      const selected = Math.max(0, Math.min(me.gold, amount));
      flipStake = selected;
      money.value = `${selected.toLocaleString()}G`;
      const start = body.querySelector('[data-flipstart]'); if (start) start.disabled = selected < (w.coinflip?.minBet ?? 10);
    };
    if (money) {
      updateAmount(flipStake);
      const select = b => body.querySelectorAll('[data-add-money]').forEach(el => el.setAttribute('aria-pressed', String(el === b)));
      body.querySelectorAll('[data-add-money]').forEach(b => b.addEventListener('click', () => {
        const step = Number(b.dataset.addMoney); updateAmount(step ? flipStake + step : 0);
        select(b);
      }));
    }
    if (focusKeys?.length) {
      const next = [...body.querySelectorAll('button:not(:disabled)')].find(b => focusKeys.every(([key, val]) => b.dataset[key] === val));
      (next || $(`#shop-tabs [data-stab="${shopTab}"]`))?.focus({ preventScroll: true });
    }
    const fs = body.querySelector('[data-flipstart]'); if (fs) fs.addEventListener('click', () => act('flipStart', { stake: flipStake }));
    const fc = body.querySelector('[data-flipcoupon]'); if (fc) fc.addEventListener('click', () => act('flipStart', { coupon: true }));
    body.querySelectorAll('[data-guess]').forEach(b => b.addEventListener('click', async () => {
      body.querySelectorAll('[data-guess]').forEach(x => x.disabled = true);
      flipBusy = true;
      const spin = spinCoin();
      const r = await emit('game:act', { name: 'flipGuess', side: b.dataset.guess });
      if (!r.ok) { flipBusy = false; spin.stop(); toast(r.error, true); return renderShop(); }
      await spin.land(r.result);
      flipLast = r.result; flipBusy = false; renderShop();
      Sfx.play(r.win ? (r.auto ? 'coin' : 'flipWin') : 'lose');
      if (!r.win) toast(`${r.result === 'front' ? '앞면' : '뒷면'}! 아쉽게 ${r.lost.toLocaleString()}G를 잃었어요`, true);
      else if (r.auto) toast(`${r.streak}번 연속 성공! ${r.pot.toLocaleString()}G를 받았어요`);
      else toast(`맞혔어요! 지금 ${r.pot.toLocaleString()}G`);
    }));
    const fcash = body.querySelector('[data-flipcash]'); if (fcash) fcash.addEventListener('click', () => act('flipCash'));
  }
  let flipStake = 0, flipLast = 'front', flipBusy = false;
  /** 동전: 빠르게 돌다가 점점 느려지며 앞·뒤가 번갈아 보이고, 두근두근 소리 끝에 멈춤 */
  function spinCoin() {
    const img = $('#flip-coin'); let side = flipLast, stopped = false, delay = 40, timer;
    const faces = { front: coinURL('front'), back: coinURL('back') };
    const flip = () => { if (stopped || !img) return; side = side === 'front' ? 'back' : 'front'; img.src = faces[side]; img.classList.toggle('squash'); timer = setTimeout(flip, delay); };
    if (img) img.classList.add('spinning');
    flip(); Sfx.play('heartbeat');
    const hb = setInterval(() => Sfx.play('heartbeat'), 520);
    return {
      stop() { stopped = true; clearTimeout(timer); clearInterval(hb); if (img) img.classList.remove('spinning'); },
      land(result) {
        return new Promise(res => {
          const t0 = performance.now();
          const slow = () => {
            const k = (performance.now() - t0) / 1500;
            delay = 40 + k * k * 260;
            if (k >= 1 && side === result) { stopped = true; clearTimeout(timer); clearInterval(hb); if (img) { img.src = faces[result]; img.classList.remove('spinning'); img.classList.add('landed'); } setTimeout(res, 250); return; }
            setTimeout(slow, 60);
          };
          slow();
        });
      }
    };
  }

  // ---------------------------------------------------------- 4단계: 전투 HUD
  const ballURLs = new Map();
  const ballURL = (id) => { if (!ballURLs.has(id)) ballURLs.set(id, Art.ballIcon(id).toDataURL()); return ballURLs.get(id); };
  function ballEffect(r) {
    const v = r.effectValue, s = r.effectSec;
    return ({ ice: `맞으면 ${s}초 동안 ${v}% 느려짐`, frost: '연속 두 번 맞으면 동결', firework: `터지면서 반경 ${v}px 범위 피해`, magma: `${s}초 동안 초당 ${v} 화상 피해`, stone: '단단해서 아파요', basic: '시작과 부활 때 30개 보급' })[r.id] || r.desc || '';
  }
  const ballsList = () => ((WGame.G.world && WGame.G.world.snowballs) || []).slice(0, 6);
  function buildToolbar() {
    const tb = $('#hud-toolbar'), traps = WGame.G.world?.tables?.traps || [], key = [...ballsList(), ...traps].map(b => b.id).join(',');
    if (tb.dataset.key === key && tb.children.length > 1) return;
    tb.dataset.key = key;
    const bagSlot = $('#bag-slot');
    tb.replaceChildren();
    const slot = (b, trap) => {
      const s = document.createElement('button'); s.type = 'button'; s.className = 'slot'; s.dataset[trap ? 'trapSlot' : 'ball'] = b.id; s.title = b.name; s.setAttribute('aria-label', b.name);
      const c = Art.mk(16, 16); c.getContext('2d').drawImage(trap ? Art.trapIcon(b.id) : Art.ballIcon(b.id), 0, 0);
      const k = document.createElement('span'); k.dataset.slotNumber = ''; k.setAttribute('aria-hidden', 'true'); s.append(k, c, document.createElement('b'));
      s.addEventListener('click', () => { if (!trap) WGame.selectBall(b.id); else { WGame.G.trapSel = b.id; renderTools(); } }); tb.append(s);
    };
    ballsList().forEach(b => slot(b, false));
    const shovel = document.createElement('button'); shovel.type = 'button'; shovel.className = 'slot shovel-slot'; shovel.setAttribute('aria-label', '삽으로 눈 파기'); shovel.addEventListener('click', () => WGame.digSnow());
    const number = document.createElement('span'); number.dataset.slotNumber = ''; number.setAttribute('aria-hidden', 'true'); shovel.append(number); tb.append(shovel);
    traps.forEach(b => slot(b, true)); tb.append(bagSlot);
    markBallSel(WGame.G.ballSel); renderAmmo();
  }
  const trapUrls = new Map();
  const visibleTools = () => $$('#hud-toolbar .slot:not([hidden])');
  function numberTools() {
    visibleTools().forEach((slot, i) => {
      const key = String((i + 1) % 10), label = slot.querySelector('[data-slot-number]');
      if (label && label.textContent !== key) label.textContent = key;
      if (slot.getAttribute('aria-keyshortcuts') !== key) slot.setAttribute('aria-keyshortcuts', key);
    });
  }
  function renderTools() {
    const id = WGame.G.trapSel, counts = state.me?.traps || {};
    const field = ['gather', 'battle'].includes(state.room?.game?.phase);
    $$('[data-trap-slot]').forEach(b => { const key = b.dataset.trapSlot, selected = key === id; b.classList.toggle('sel', selected); b.hidden = !field || !counts[key]; b.setAttribute('aria-pressed', String(selected)); b.querySelector('b').textContent = counts[key] || 0; });
    $('#trap-cnt').textContent = counts[id] || 0;
    if (id && !trapUrls.has(id)) trapUrls.set(id, Art.trapIcon(id).toDataURL());
    $('#trap-ico').style.backgroundImage = id ? `url(${trapUrls.get(id)})` : '';
    numberTools();
  }
  function markBallSel(id) { $$('#hud-toolbar [data-ball]').forEach(s => s.classList.toggle('sel', s.dataset.ball === id)); }
  function renderAmmo() {
    const ammo = (state.me && state.me.ammo) || {};
    const phase = state.room?.game?.phase, player = state.role === 'player';
    $('#hud-toolbar').classList.toggle('hidden', !player || !['gather', 'prepare', 'battle'].includes(phase));
    const shovel = $('#hud-toolbar .shovel-slot');
    if (shovel) shovel.hidden = phase !== 'gather' && !(phase === 'battle' && WGame.canDigAmmo());
    [...$('#hud-toolbar').children].forEach(s => {
      const id = s.dataset.ball; if (!id) return; const r = WGame.ballRow(id); if (!r) return;
      const n = ammo[id] || 0;
      if (s.querySelector('b').textContent !== String(n)) s.querySelector('b').textContent = n;
      s.hidden = phase !== 'battle' || !n;
    });
    numberTools();
  }
  let snowPrev = {};
  function renderSnow() {
    const r = state.room, w = WGame.G.world; if (!r || !w) return;
    const sm = WGame.G.snowmen || {}, max = w.snowmanMax || 100, el = new Set((renderSnow.el || []));
    const scores = new Map((WGame.G.scores || []).map(([id, score, vault, points]) => [id, { score, vault, points: points ?? 0 }]));
    const pointsOn = !w.capture && (r.settings?.mode === 'team' && r.settings?.survival || Number(w.visuals?.bannerMetric ?? 1) === 1);
    const ranked = [...w.bases].sort((a, b) => (scores.get(b.id)?.points ?? 0) - (scores.get(a.id)?.points ?? 0));
    const myBase = (() => { const p = r.players.find(q => q.userId === state.user.id); return p ? (r.mode === 'team' ? p.team : 'p' + p.userId) : null; })();
    const hud = $('#hud-snow');
    hud.classList.toggle('team-wrap', ranked.length >= 4);
    const html = ranked.map(b => {
      const v = sm[b.id] ?? max, pct = Math.max(0, Math.min(100, v / max * 100)), out = el.has(b.id);
      const hit = snowPrev[b.id] != null && snowPrev[b.id] - v > 1;
      const tally = scores.get(b.id);
      const markers = (WGame.G.members?.[b.id] || []).map(([uid, life]) => {
        const label = `${nameOfUid(uid)} · ${['생존', '부활 대기', '부활 불가'][life]}`;
        return `<span class="sn-member life-${life}" title="${esc(label)}" role="img" aria-label="${esc(label)}">${life === 2 ? '☠' : ''}</span>`;
      }).join('');
      const roster = markers ? `<div class="sn-roster" style="--member-color:${b.color}">${markers}</div>` : '';
      if (w.capture) return `<div class="sn-team ${b.id === myBase ? 'mine' : ''}"><div class="sn-name"><i style="background:${b.color}"></i><span>${esc(b.name)}</span><b>장식 ${WGame.G.capture?.counts[b.id] ?? '—'}</b></div><div class="sn-tally"><b>현재 ${rankNumber.format(tally?.score || 0)}승점</b></div>${roster}</div>`;
      const value = pointsOn ? tally?.points : tally?.score;
      const status = out ? '탈락' : r.game?.tiebreak ? (r.game.duelSides?.includes(b.id) ? '생존' : '관전') : v <= 0 ? '부활 불가' : `HP ${Math.ceil(pct)}%`;
      const mine = b.id === myBase;
      const balance = mine && tally?.vault != null ? (state.me?.vault ? vaultFunds(state.me) : tally.vault) : null;
      return `<div data-side="${esc(b.id)}" class="sn-team ${mine ? 'mine' : ''} ${out ? 'out' : ''} ${hit ? 'hit' : ''}"><div class="sn-name"><i style="background:${b.color}"></i><span title="${esc(b.name || '')}">${esc(b.name || '')}</span><b>${status}</b></div>${r.game?.tiebreak ? '' : `<div class="sn-bar"><i style="width:${pct}%;background:${pct > 50 ? '#7ad8ff' : pct > 25 ? '#ffd166' : '#ff6b6b'}"></i></div>`}<div class="sn-tally"><b${!mine && !pointsOn ? ' title="상대 금고 점수 제외"' : ''}>${pointsOn ? '승점 ' : ''}${(value ?? 0).toLocaleString('ko-KR')}${pointsOn ? '' : '점'}</b>${balance != null ? `<span>금고 ${goldText(balance)}</span>` : ''}</div>${roster}</div>`;
    }).join('');
    if (renderSnow.html !== html) { renderSnow.html = html; hud.innerHTML = html; }
    hud.tabIndex = ranked.length >= 4 ? 0 : -1;
    for (const b of w.bases) if (snowPrev[b.id] == null || Math.abs(snowPrev[b.id] - (sm[b.id] ?? max)) > 1) snowPrev[b.id] = sm[b.id] ?? max;
  }
  let lastSnowDraw = 0, lastHp = null, ultReady = false, activeDuel = false, previousAmmo = null;
  const arenaNotice = (id, vars = {}) => {
    const options = WGame.G.world?.notices;
    if (!options?.[id + 'On'] || !options[id]) return;
    const box = $('#battle-notices'), text = options[id].replace(/\{(\w+)\}/g, (raw, key) => Object.hasOwn(vars, key) ? String(vars[key]) : raw);
    if (id === 'ammo' && box.lastElementChild?.textContent === text) return;
    const el = document.createElement('div'); el.textContent = text; box.append(el);
    while (box.children.length > 4) box.firstElementChild.remove();
    if (!hudPreview) setTimeout(() => el.remove(), 3400);
  };
  function snowNotice(side, damage, trial = false) {
    if (!side || !(damage > 0)) return;
    if (!trial && !WGame.G.world?.notices?.snowOn) return;
    const b = WGame.G.world.bases.find(b => b.id === side), bar = $('#snow-damage'), max = WGame.G.world.snowmanMax || 100;
    const hp = Math.max(0, (WGame.G.snowmen[side] ?? max) - (trial ? damage : 0)), pct = Math.ceil(hp / max * 100);
    bar.innerHTML = `<b>${esc(b?.name || '팀')} 눈사람 · ${pct}%${trial ? ' · 시험' : ''}</b><progress max="${max}" value="${hp}" aria-label="눈사람 체력"></progress>`;
    bar.classList.remove('hidden'); clearTimeout(snowNotice.timer); if (!hudPreview) snowNotice.timer = setTimeout(() => bar.classList.add('hidden'), 2800);
  }
  function renderRespawn(m) {
    const observing = !!(m?.dead || m?.elim), waiting = !!(m?.dead && !m.elim && m.respawnIn != null);
    $('#screen-game').classList.toggle('watching-out', observing);
    $('#screen-game').classList.toggle('waiting-respawn', waiting);
    $('#last-life').classList.toggle('hidden', !m?.noRevive || observing || !!WGame.G.duelSides || WGame.G.lootWindow);
    const count = $('#dead-overlay'), value = waiting ? String(Math.max(1, Math.ceil(m.respawnIn / 1000))) : '';
    if (count.textContent !== value) count.textContent = value;
    count.classList.toggle('hidden', !waiting);
  }
  function onBattle(s) {
    updateRaid(s.me?.loot);
    if ($('#game-admin').open) renderDummyTools(s.dummies || []);
    const shovel = $('#hud-toolbar .shovel-slot');
    if (shovel && state.room?.game?.phase === 'battle') shovel.hidden = !WGame.canDigAmmo();
    if (s.my) {
      const btn = $('#btn-tackle'), time = $('#tackle-time'), sec = Math.ceil(s.my.cd / 1000);
      const duration = (WGame.G.world?.stamina?.tackleCooldownSec || 1) * 1000;
      btn.classList.toggle('cooling', sec > 0);
      btn.style.setProperty('--tackle-fill', `${Math.ceil(Math.min(1, s.my.cd / duration) * 360)}deg`);
      const text = sec ? `${sec}초` : '';
      if (time.textContent !== text) { time.textContent = text; btn.setAttribute('aria-label', sec ? `태클 재사용까지 ${text}` : '태클'); }
    }
    renderSnow.el = s.el || [];
    const t = performance.now(); if (t - lastSnowDraw > 400) { lastSnowDraw = t; renderSnow(); }
    // 팀원 체력 막대
    const hpOf = new Map((s.p || []).map(p => [p[0], p]));
    $$('#hud-team > [data-uid]').forEach(d => { const row = hpOf.get(Number(d.dataset.uid)); const bar = d.querySelector('.ht-bar i'); if (bar && row) { const dead = row[9] & 1; bar.style.width = (dead ? 0 : row[10]) + '%'; d.classList.toggle('ht-dead', !!dead); d.querySelector('.ht-hp').textContent = row[13]; } });
    $('#boss-hud').classList.toggle('hidden', !s.boss);
    if (s.boss) { const b = s.boss; $('#boss-name').textContent = b.type === 'santa' ? '산타' : '그린치'; $('#boss-hud').classList.toggle('enraged', b.phase === 2); $('#boss-hp').textContent = `${Math.ceil(b.hp)} / ${b.max}${b.phase === 2 ? ' · 2페이즈' : ''}`; $('#boss-progress').max = b.max; $('#boss-progress').value = b.hp; }
    if (t === lastSnowDraw) placeBoss();
    if (s.my && !s.me && state.room.game.phase === 'gather') { $('#me-hp-fill').style.width = `${s.my.hp / s.my.max * 100}%`; $('#me-hp-num').textContent = s.my.hp; }
    const phase = state.room.game.phase;
    if (phase === 'battle') {
      activeDuel = s.tb?.length === 2 && state.room.players.filter(p => p.connected && s.tb.includes(state.room.mode === 'team' ? p.team : 'p' + p.userId)).length === 2;
      Sfx.setMode(activeDuel ? 'duel' : s.boss ? 'boss' : 'battle');
    } else { activeDuel = false; previousAmmo = null; }
    const m = s.me, v = WGame.G.world?.visuals || {}, tint = $('#battle-tint');
    const freeze = !m?.dead && (m?.frozen || s.my?.waterIceMs > 0), cold = freeze ? 1 : s.my?.wet ? Math.max(0, Math.min(1, (18 - s.my.st) / 18)) : 0;
    const ratio = m?.hpRatio ?? (s.my ? s.my.hp / s.my.max : 1);
    const low = !m?.dead && ['gather', 'battle'].includes(phase) && ratio * 100 < (v.lowThreshold ?? 10);
    const tintStyle = `--frost:${cold * (v.frost ?? 68) / 100};--cold:${cold * (v.blue ?? 22) / 100};--danger-red:${low ? (v.red ?? 42) / 100 : 0};--dim:${m?.dead ? (v.dead ?? 58) / 100 : low ? (v.dim ?? 22) / 100 : 0}`;
    if (tint.dataset.style !== tintStyle || !tint.hasAttribute('style')) { tint.dataset.style = tintStyle; tint.style.cssText = tintStyle; }
    renderRespawn(m);
    if (!m) return;
    const ammo = m.ammo?.[WGame.G.ballSel] || 0;
    if (previousAmmo?.id === WGame.G.ballSel && previousAmmo.n > 0 && !ammo) arenaNotice('ammo');
    previousAmmo = { id: WGame.G.ballSel, n: ammo };
    const cargo = $('#cargo-hud');
    const load = s.capture?.carrying[state.user?.id];
    const ornaments = load?.length || 0;
    cargo.classList.toggle('hidden', !m.cargo && !ornaments);
    if (ornaments) {
      const label = load.some(o=>o[0]) ? `큰 별 운반 중 · 이동 속도가 느려져요` : `장식 ${ornaments}/${s.capture.cap}개 · 우리 팀 트리로`;
      if (cargo.textContent !== label) cargo.textContent = label;
    }
    if (m.cargo) cargo.textContent = `${m.cargo.toLocaleString()}G 운반 중 · 내 본부로 돌아가세요`;
    const pct = Math.max(0, m.hp / m.max * 100);
    $('#me-hp-fill').style.width = pct + '%'; $('#me-hp-num').textContent = m.hp;
    $('#me-hp').classList.toggle('low', pct <= 30);
    if (lastHp != null && m.hp < lastHp) { const e = $('#me-hp'); e.classList.remove('hurt'); void e.offsetWidth; e.classList.add('hurt'); }
    lastHp = m.hp;
    const up = Math.min(1, m.ult / m.ultMax);
    if (up >= 1 && !ultReady) { arenaNotice('ult'); Sfx.play('charged'); }
    ultReady = up >= 1;
    $('#ult-ring').style.setProperty('--fill', (up * 360).toFixed(1) + 'deg');
    $('#ult-pct').textContent = Math.floor(up * 100) + '%';
    $('#btn-ult').classList.toggle('ready', up >= 1);
    if (state.me) { state.me.ammo = m.ammo; renderAmmo(); }
  }
  const nameOfUid = (id) => { const p = state.room && state.room.players.find(q => q.userId === id); return p ? p.username : '?'; };
  function feed(f) {
    const box = $('#kill-feed'), d = document.createElement('div');
    if (f.k === 'freeze') { if (f.v === state.user.id) arenaNotice('frozen'); return; }
    if (f.k === 'smDamage' || (f.k === 'boom' && f.amt < 0)) { snowNotice(f.side, f.damage ?? -f.amt); return; }
    if (f.k === 'kill') snowNotice(f.side, f.melt);
    if (f.k === 'boss') {
      const santa = f.type === 'santa', rewards = [];
      if (f.gold) rewards.push(`${santa ? '승리 팀 금고' : '승리 팀원 나눔'} ${goldText(f.gold)}`);
      if (f.heal) rewards.push(`아군 눈사람 최대 체력의 ${f.heal}% 회복`);
      if (f.buff) rewards.push(`남은 전투 투척 피해 +${f.buff}%`);
      bigBanner(`${santa ? '산타' : '그린치'} 출현! 적 눈사람 최대 체력 −${f.melt}%`, rewards.length ? `처치 보상 · ${rewards.join(' · ')}` : '맵 중앙 부근에서 보스를 찾아요', 5500, true);
      Sfx.play('tiebreak'); return;
    }
    if (f.k === 'bossrage') { bigBanner(f.type === 'santa' ? '산타가 화났어요!' : '그린치가 화났어요!', '2페이즈 · 눈덩이가 더 세지고 빨라져요', 2500); Sfx.play('tiebreak'); return; }
    if (f.k === 'bosswin') { toast(`${f.type === 'santa' ? '산타' : '그린치'} 처치! ${f.side === mySide() ? `우리 팀 보상 ${f.amt.toLocaleString()}G` : '다른 팀이 보상을 받았어요'}`); return; }
    if (f.k === 'intrusion') { toast('침입 감지! 누군가 우리 금고를 열고 있어요', true); return; }
    if (f.k === 'cargo') return; // 운반 안내는 전용 화면 표시로 보여요.
    if (f.k === 'kill') {
      const ball = WGame.ballRow(f.b), byMe = f.by === state.user.id, meDied = f.v === state.user.id;
      const how = f.b === 'ult' ? '궁극기' : f.b === 'magma' ? '화상' : ball ? ball.name : '눈덩이';
      d.innerHTML = f.by && f.by !== f.v ? `${esc(nameOfUid(f.by))} → <em>${esc(nameOfUid(f.v))}</em> <span class="muted">(${esc(how)})</span>` : `<em>${esc(nameOfUid(f.v))}</em> 쓰러짐`;
      if (f.melt) d.innerHTML += ` <span class="muted">· 눈사람 -${f.melt}</span>`;
      if (byMe || meDied) d.classList.add('mine');
      if (byMe && f.gold) { d.innerHTML += ` <b style="color:#ffe37a">+${f.gold}G</b>`; toast(`처치 보상 +${f.gold}G`); }
      if (meDied) Sfx.play('death');
      const r = state.room, me = r && r.players.find(q => q.userId === state.user.id), vic = r && r.players.find(q => q.userId === f.v);
      if (r && r.mode === 'team' && me && vic && vic.team === me.team && !meDied) toast(`팀원 ${vic.username}님이 쓰러졌어요!${r.variant === 'capture' ? '' : ' 눈사람이 녹아요'}`, true);
    } else if (f.k === 'heal') {
      const b = (WGame.G.world.bases || []).find(x => x.id === f.side);
      d.innerHTML = `${esc(nameOfUid(f.by))} → <span style="color:${b ? b.color : '#fff'}">${esc(b ? b.name : '')}</span> 눈사람 <b style="color:#7be08a">+${f.amt}</b>`;
      if (f.by === state.user.id) d.classList.add('mine');
      Sfx.play('heal');
    } else if (f.k === 'loot') {
      const to = (WGame.G.world.bases || []).find(x => x.id === f.to);
      d.innerHTML = `${esc(nameOfUid(f.v))} → <span style="color:${f.color}">${esc(f.name || '')}</span> 금고 약탈 배달${f.amt == null ? '' : ` <b style="color:#ffe37a">+${f.amt}G</b>`}`;
      const mineTeam = f.to === mySide();
      if (mineTeam) { d.classList.add('mine'); toast(`${f.v === state.user.id ? '약탈금을 배달했어요!' : `${nameOfUid(f.v)}님이 약탈금을 배달했어요!`} 우리 금고에 ${goldText(f.amt)}가 들어왔어요`); Sfx.play('loot'); }
      else Sfx.play('coin');
      void to;
    } else if (f.k === 'elim') {
      Sfx.play('elim');
      if (f.by && f.by === mySide() && f.reward) toast(`상대가 탈락했어요! 보상 ${f.reward}G를 나눠 받았어요`);
      d.innerHTML = `<em>${esc(f.name || '')}</em> 생존자가 없어 탈락!`;
      const b = $('#elim-banner'); b.innerHTML = `<span style="color:${f.color}">${esc(f.name || '')}</span> 탈락!`; b.classList.remove('hidden');
      clearTimeout(feed.bt); feed.bt = setTimeout(() => b.classList.add('hidden'), 2600);
    }
    else if (f.k === 'lootwin') { const mine = f.side === mySide(); bigBanner(mine ? '우리만 남았어요!' : `${f.name} 팀만 남았어요`, mine ? `${f.sec}초 안에 탈락한 팀의 금고를 털어요 (금고 옆에서 ${matchMedia('(pointer: coarse)').matches ? '털기 버튼' : 'E'})` : `${f.sec}초 뒤 라운드가 끝나요`, 3600); Sfx.play('tiebreak'); return; }
    else if (f.k === 'tiebreak') { bigBanner('단판 승부전!', '체력 전부 회복 · 팀원 전원이 쓰러지면 탈락 · 부활 없음', 3600); Sfx.play('tiebreak'); return; }
    else if (f.k === 'lootstart') { if (f.v === state.user.id) Sfx.play('lootStart'); else if (f.side === mySide()) { toast(`${nameOfUid(f.v)}님이 우리 금고를 털고 있어요!`, true); } return; }
    else if (f.k === 'tackle') {
      d.innerHTML = `${esc(nameOfUid(f.by))} → <em>${esc(nameOfUid(f.v))}</em> <span class="muted">(태클)</span>`;
      if (f.v === state.user.id) toast('태클에 맞아 쓰러졌어요! 잠시 못 움직여요', true);
      if (f.by === state.user.id || f.v === state.user.id) d.classList.add('mine');
    }
    else if (f.k === 'trap') {
      if (f.v === state.user.id) toast(f.t === 'trap_mine' ? '눈 지뢰가 터졌어요!' : f.t === 'trap_hole' ? '눈 구덩이에 빠졌어요!' : '얼음 덫에 미끄러졌어요!', true);
      if (f.by === state.user.id && f.v !== state.user.id) toast(`${nameOfUid(f.v)}님이 내 덫에 걸렸어요!`);
      if (f.by !== state.user.id && f.v !== state.user.id) return;
      d.innerHTML = `<em>${esc(nameOfUid(f.v))}</em> ${f.t === 'trap_mine' ? '눈 지뢰' : f.t === 'trap_hole' ? '눈 구덩이' : '얼음 덫'}에 걸림`; d.classList.add('mine');
    }
    else if (f.k === 'slide') return;
    else if (f.k === 'interest') { if (f.side === mySide()) { toast(`금고 이자 ${f.pct}%! +${f.amt.toLocaleString()}G`); Sfx.play('coin'); } return; }
    else if (f.k === 'kill' && 0) return;
    else if (f.k === 'lootcancel') { if (f.v === state.user.id) { Sfx.play('cancel'); if (f.why) toast(f.why, true); } return; }
    if (!d.innerHTML) return;
    box.prepend(d); while (box.children.length > 5) box.lastChild.remove();
    if (!hudPreview) setTimeout(() => d.remove(), 6000);
  }
  $('#btn-ult').addEventListener('click', () => {
    const m = WGame.G.bm; if (!m || m.ult < m.ultMax) return toast('궁극기 게이지가 아직 덜 찼어요', true);
    WGame.toggleUlt(); if (WGame.G.ultMode) toast('조준해서 던지세요. 우리 눈사람은 회복, 적은 피해와 동결이에요');
  });
  const coinURL = (side) => Art.coin(side).toDataURL();
  function charURL(level) {
    const c = Art.mk(24, 36), x = c.getContext('2d'), lk = Art.levelLook(level);
    if (lk.glow) Art.aura(x, 12, 33, lk.color, lk.glow, 0.4);
    Art.drawCharacter(x, 12, 34, WGame.G.colors[state.user.id] || '#e5483f', 0, 0);
    if (lk.angel) Art.angelRing(x, 12, 1, 0);
    return c.toDataURL();
  }

  // 행동 버튼(파기/상점)은 서 있는 곳에 따라 바뀜
  setInterval(() => {
    if (state.screen !== 'game') return;
    const n = WGame.nearInfo(), b = $('#btn-act');
    const shop = $('#btn-battle-shop');
    const prepareSupply = state.room?.game?.phase === 'prepare' && !$('#btn-prepare-shop').classList.contains('hidden');
    shop.classList.toggle('hidden', !(prepareSupply || battleShop() && (hudPreview || canOpenBattleShop())));
    const shopLabel = prepareSupply ? '상점 ' : '보급 상점 ';
    if (shop.firstChild.textContent !== shopLabel) shop.firstChild.textContent = shopLabel;
    $('#btn-pickup').classList.add('hidden');
    b.classList.toggle('hidden', !n || n.kind === 'shop');
    const hint = b.querySelector('kbd');
    if (hint.textContent !== (n?.key || 'E')) hint.textContent = n?.key || 'E';
    b.disabled = n?.kind === 'unhooking';
    $('#btn-gather-shop').classList.toggle('hidden', state.room.game.phase !== 'gather' || n?.kind !== 'shop');
    if (n) { $('#act-label').textContent = n.label; b.classList.toggle('shop', n.kind === 'shop'); b.classList.toggle('busy', n.kind === 'digging'); }
    if (!$('#modal-shop').classList.contains('hidden')) {
      if (!(battleShop() ? canOpenBattleShop() : WGame.inShopZone())) { closeShop(); toast('상점을 닫았어요'); }
      else if (battleShop() && bodyShopDead !== !!WGame.G.bm?.dead) { clearVaultDrag?.(); renderShop(); }
    }
  }, 150);
  $('#btn-act').addEventListener('click', () => WGame.interact());
  $('#btn-battle-shop').addEventListener('click', openShop);
  $('#btn-prepare-shop').addEventListener('click', openShop);
  $('#btn-gather-shop').addEventListener('click', openShop);

  // WebKit can initiate a viewport gesture before a game control receives its next event.
  document.addEventListener('gesturestart', e => {
    if (state.screen === 'game' && e.cancelable) e.preventDefault();
  }, { passive: false });
  document.addEventListener('touchmove', e => {
    if (state.screen !== 'game' || !e.cancelable) return;
    if (e.touches.length > 1 || !e.target.closest('.shop-body, .chat-log, .board-body, dialog, .results-col, .result-body, #bag-list, #hud-snow')) e.preventDefault();
  }, { passive: false });
  $('#hud-team').addEventListener('click', () => toggleBoard());
  $('#btn-remind').addEventListener('click', async () => { const r = await emit('room:remind'); toast(r.ok ? '아직 준비하지 않은 참가자에게 알렸어요' : r.error, !r.ok); });
  function openEmotes(open) { $('#btn-emotes').setAttribute('aria-expanded', String(open)); $('#emote-options').classList.toggle('hidden', !open); }
  $('#btn-emotes').addEventListener('click', () => openEmotes($('#emote-options').classList.contains('hidden')));
  document.addEventListener('pointerdown', e => { if (!e.target.closest('#game-emotes')) openEmotes(false); });
  { const icon = new Image(28, 28); icon.alt = ''; icon.src = Art.emoteSprite('❤️').toDataURL(); $('#btn-emotes').prepend(icon); }
  for (const [emoji, [label]] of Object.entries(Art.emotes)) {
    const b = document.createElement('button'); b.type = 'button'; b.className = 'btn btn-glass'; b.setAttribute('aria-label', label);
    const img = new Image(34, 34); img.alt = ''; img.src = Art.emoteSprite(emoji).toDataURL(); b.append(img);
    b.addEventListener('click', async () => { openEmotes(false); const r = await emit('game:act', { name: 'emote', emoji }); if (!r.ok && r.error) toast(r.error, true); });
    $('#emote-options').append(b);
  }
  $('#btn-pickup').addEventListener('click', WGame.pickup);
  WGame.G.hooks = {
    onPickup: items => {
      Sfx.play('dug');
      const label = items.map(({ drop, count }) => `${drop.grade ? `${gradeRow(drop.grade)?.name || ''} ` : ''}${entryName(drop)} ×${count}`).join(' · ');
      const sellable = items.filter(({ drop }) => !drop.coupon && drop.price != null);
      const total = sellable.reduce((n, { drop, count }) => n + drop.price * count, 0);
      toast(label, false, '', sellable.length ? `판매가 ${goldText(total)}${items.some(({ drop }) => drop.coupon) ? ' · 쿠폰 제외' : ''}` : '팔 수 없음');
    },
    onDug: (d, count) => {
      if (d.kind === 'empty') { Sfx.play('empty'); return toast(`${d.name || '그냥 눈'}… 꽝이에요`); }
      Sfx.play('dug', { level: d.kind === 'item' ? Math.max(0, tables().grades.findIndex(x => x.id === d.grade)) : 0 });
      const g = d.kind === 'item' ? gradeRow(d.grade) : null;
      if (d.grade === 'angel') Sfx.play('angel');
      if (!count) return;
      const price = d.coupon ? '팔 수 없음' : d.price == null ? '' : `판매가 ${(d.price * count).toLocaleString('ko-KR')}G`;
      toast(`${g?.name ? `${g.name} ` : ''}${entryName(d)} ×${count}`, false, d.grade === 'angel' ? '' : g?.color, price);
      if (d.grade === 'angel') $('#toast').classList.add('angel-reward');
    },
    onMsg: (m, err) => toast(m, err),
    onEmpty: () => arenaNotice('ammo'),
    onBag: () => toggleBag(),
    onShop: openShop,
    onShopTab: stepShopTab,
    onBattle, onFeed: feed,
    onBallSel: (id, silent) => { markBallSel(id); const r = WGame.ballRow(id); if (r && !silent) toast(`${r.name} 선택`); },
    onUltMode: (on) => $('#btn-ult').classList.toggle('armed', !!on),
    onBoard: () => toggleBoard()
  };
  $('#btn-tackle').addEventListener('pointerdown', e => { if (e.pointerType === 'touch') { e.preventDefault(); WGame.tackle(); } });
  $('#btn-tackle').addEventListener('click', e => { if (e.pointerType !== 'touch') WGame.tackle(); });
  $('#btn-trap').addEventListener('click', () => WGame.placeTrap());
  $('#btn-bigmap').addEventListener('click', () => { toggleBoard(false); WGame.toggleBigMap(); });

  // ---------------------------------------------------------- 지도 → 팀 상황판
  async function toggleBoard(force) {
    const el = $('#panel-board'), wasOpen = !el.classList.contains('hidden'), open = force ?? !wasOpen;
    if ($('#hud-minimap').classList.contains('big')) { WGame.toggleBigMap(); if (force == null) return; }
    if (open && state.room?.game?.tutorial && state.room.game.tutorial.step !== 'board') return;
    el.classList.toggle('hidden', !open);
    if (open) { toggleBag(false); await renderBoard(); }
    else if (wasOpen && state.room?.game?.tutorial?.step === 'board') await emit('game:act', { name: 'tutorialBoardDone' });
  }
  async function renderBoard() {
    const room = state.room, r = await emit('game:act', { name: 'board' });
    if (!room || state.room?.id !== room.id || $('#panel-board').classList.contains('hidden')) return;
    if (!r.ok) { $('#board-body').innerHTML = `<div class="bag-empty">${esc(r.error || '상황판을 볼 수 없어요')}</div>`; return; }
    const team = state.room.mode === 'team';
    $('#board-body').innerHTML = r.sides.map(sd => {
      const pct = Math.max(0, Math.min(100, sd.snowman / r.max * 100));
      let h = `<div class="bd-side ${sd.mine ? 'mine' : ''}"><div class="bd-head"><i style="background:${sd.color}"></i><b>${esc(sd.name || '')}</b>${sd.mine ? '<span class="chip">우리</span>' : ''}<span class="spacer"></span><span class="bd-kd">처치 ${sd.kills} · 사망 ${sd.deaths}</span></div>
        ${sd.tree ? `<div class="bd-snow">트리 장식 ${sd.tree.count}개 · 현재 ${rankNumber.format(sd.tree.points)}승점</div>` : `<div class="bd-snow" title="눈사람"><span>눈사람</span><div class="sn-bar"><i style="width:${pct}%;background:${pct > 50 ? '#7ad8ff' : pct > 25 ? '#ffd166' : '#ff6b6b'}"></i></div><b>${sd.elim ? '탈락' : sd.snowman}</b></div>`}`;
      if (sd.mine) {
        if (!sd.tree) h += `<div class="bd-vault"><i class="coin-ico"></i>${team ? '팀 금고' : '금고'} <b>${sd.vault.toLocaleString()}G</b></div>`;
        h += sd.players.map(p => `<div class="bd-pl"><div class="bd-pn"><b>${esc(p.name)}${p.me ? ' (나)' : ''}</b><span>${goldText(p.gold)} · 처치 ${p.kills} · 사망 ${p.deaths}</span><span>예상 판매액 ${goldText(p.sale)}</span></div></div>`).join('');
      }
      return h + '</div>';
    }).join('');
  }
  setInterval(() => { if (state.screen === 'game' && !$('#panel-board').classList.contains('hidden')) renderBoard(); }, 2000);

  // 기력 막대
  const staHud = $('#me-sta'), staFill = $('#me-sta-fill'), staNum = $('#me-sta-num'), staIce = $('#me-sta-ice');
  const staMeter = staFill.parentElement;
  (function staLoop() {
    requestAnimationFrame(staLoop);
    const my = WGame.G.my, w = WGame.G.world; if (!my || !w || state.screen !== 'game') return;
    const max = my.stMax || w.stamina?.max || 100, remaining = Math.max(0, Math.min(max, my.st)), f = remaining / max;
    staFill.style.width = (f * 100).toFixed(1) + '%';
    staHud.classList.toggle('low', f < 0.25);
    const value = `${remaining}`;
    if (staNum.textContent !== value) { staNum.textContent = value; staMeter.setAttribute('aria-valuenow', value); }
    if (staMeter.getAttribute('aria-valuemax') !== `${max}`) staMeter.setAttribute('aria-valuemax', max);
    const sec = document.body.dataset.phase === 'gather' ? Math.ceil((my.waterIceMs || 0) / 1000) : 0;
    const status = sec ? `동결 ${sec}초` : '';
    if (staIce.textContent !== status) { staIce.textContent = status; staIce.hidden = !sec; }
    const cd = $('#btn-tackle'); cd.classList.toggle('cool', my.cd > 0 || my.st < ((w.stamina && w.stamina.tackleCost) || 0));
  })();



  // 타이머 갱신
  setInterval(() => {
    const r = state.room;
    if (!r || r.status !== 'playing' || !r.game) return;
    const timer = $('#hud-timer'), left = r.game.phaseEndsAt ? r.game.phaseEndsAt - serverNow() : Infinity;
    const danger = ['gather', 'battle'].includes(r.game.phase) && left <= 15000 && left > 0;
    const message = WGame.G.world?.warning || '';
    timer.textContent = Number.isFinite(left) ? fmtTime(left) : r.game.meltDuel ? '단판 승부전' : '∞';
    if (r.game.phase === 'prepare' && Number.isFinite(left)) $('#prepare-clock').textContent = timer.textContent;
    const shopClock = $('#shop-prepare-clock'), showShopClock = r.game.phase === 'prepare' && left > 0 && left <= 5000;
    shopClock.classList.toggle('hidden', !showShopClock);
    if (showShopClock) shopClock.value = `준비 종료까지 ${Math.ceil(left / 1000)}초`;
    if (danger && !timer.classList.contains('urgent')) Sfx.play('heartbeat');
    timer.classList.toggle('urgent', danger);
    const warning = $('#end-warning'), count = $('#end-count');
    warning.classList.toggle('hidden', !danger || !message); if (danger && warning.textContent !== message) warning.textContent = message;
    const finalBeat = danger && left <= 5000 ? String(Math.ceil(left / 1000)) : '';
    count.classList.toggle('hidden', !finalBeat);
    if (finalBeat && (count.textContent !== finalBeat || !count.dataset.beat)) {
      count.textContent = finalBeat;
      if (r.game.phase === 'battle') Sfx.play('finalBeat', { beat: Number(finalBeat) });
    }
    count.dataset.beat = finalBeat;
    renderResultWait();
  }, 250);

  $('#btn-prepare-ready').addEventListener('click', async () => {
    const readyMe = state.room.game.prepareReady.includes(state.user.id);
    const r = await emit('room:ready', { ready: !readyMe }); if (!r.ok) toast(r.error, true);
  });
  const dummyForm = $('#dummy-tools'), dummySelect = $('#dummy-select'), dummyInput = $('#dummy-hp'), dummyStatus = $('#dummy-status');
  const dummyFields = $('#dummy-fields'), dummyAvailability = $('#dummy-availability');
  let dummyKey = '', wantedDummy = '', dummyBusy = false;
  function canManageDummies() {
    return !!state.user?.isAdmin && state.role === 'player' && state.room?.game?.phase === 'battle' && !WGame.G.dummyLocked;
  }
  function renderDummyTools(list) {
    const available = canManageDummies();
    dummyFields.disabled = !available;
    const hint = available ? '' : state.role !== 'player' ? '관전 중에는 더미를 설치할 수 없어요.'
      : state.room?.game?.phase === 'battle' ? '연장전에는 더미를 설치할 수 없어요.' : '일반 전투가 시작되면 설치할 수 있어요.';
    if (dummyAvailability.textContent !== hint) dummyAvailability.textContent = hint;
    const key = list.map(d => d.id).join(',');
    if (key !== dummyKey || wantedDummy && list.some(d => String(d.id) === wantedDummy)) {
      const previous = wantedDummy || dummySelect.value;
      dummySelect.replaceChildren(new Option(list.length ? '더미 선택' : '설치한 더미가 없어요', ''), ...list.map(d => new Option(`더미 ${d.id}`, String(d.id))));
      if (list.some(d => String(d.id) === previous)) { dummySelect.value = previous; wantedDummy = ''; }
      dummyKey = key;
    }
    $('#dummy-update').disabled = $('#dummy-remove').disabled = dummyBusy || !dummySelect.value;
  }
  dummySelect.addEventListener('change', () => {
    wantedDummy = '';
    const d = WGame.G.dummies?.find(d => String(d.id) === dummySelect.value);
    if (d) dummyInput.value = d.max;
    renderDummyTools(WGame.G.dummies || []);
  });
  async function manageDummy(action) {
    if (!canManageDummies() || dummyBusy || (action !== 'dummyRemove' && !dummyInput.reportValidity())) return;
    dummyBusy = true; const submit = dummyForm.querySelector('[type=submit]'); submit.disabled = true;
    renderDummyTools(WGame.G.dummies || []);
    const r = await emit('admin:game', { action, hp: dummyInput.valueAsNumber, id: Number(dummySelect.value) });
    dummyBusy = false; submit.disabled = false;
    if (r.ok && action === 'dummySpawn') wantedDummy = String(r.id);
    dummyStatus.textContent = r.msg || r.error;
    renderDummyTools(WGame.G.dummies || []);
    if (r.ok && action === 'dummySpawn') { $('#game-admin').close(); toast(r.msg); }
  }
  dummyForm.addEventListener('submit', e => { e.preventDefault(); manageDummy('dummySpawn'); });
  $('#dummy-update').addEventListener('click', () => manageDummy('dummyHp'));
  $('#dummy-remove').addEventListener('click', () => manageDummy('dummyRemove'));
  const gameMenu = $('#game-menu'), soundPop = $('#sound-pop');
  const menuSoundView = show => {
    $('#game-menu-actions').classList.toggle('hidden', show);
    $('#game-menu-sound').classList.toggle('hidden', !show);
    if (show) {
      $('#game-sound-controls').append(soundPop); soundPop.classList.remove('hidden'); paintSound();
    } else {
      soundPop.classList.add('hidden'); document.body.append(soundPop);
    }
  };
  $('#btn-game-menu').addEventListener('click', () => {
    WGame.G.keys.clear(); WGame.G.shift = false; WGame.G.stopTouch?.();
    menuSoundView(false); gameMenu.showModal();
  });
  $('#btn-game-sound').addEventListener('click', () => { menuSoundView(true); $('#btn-game-sound-back').focus(); });
  $('#btn-game-sound-back').addEventListener('click', () => { menuSoundView(false); $('#btn-game-sound').focus(); });
  $('#btn-game-resume').addEventListener('click', () => gameMenu.close());
  gameMenu.addEventListener('close', () => menuSoundView(false));
  $('#btn-game-admin').addEventListener('click', () => {
    if (!state.user?.isAdmin || state.screen !== 'game') return;
    WGame.G.keys.clear(); WGame.G.shift = false; WGame.G.stopTouch?.();
    gameMenu.close(); renderDummyTools(WGame.G.dummies || []);
    $('#game-admin').showModal();
  });
  $('#btn-close-game-admin').addEventListener('click', () => $('#game-admin').close());
  const fsButton = $('#btn-fullscreen');
  fsButton.classList.toggle('hidden', !document.fullscreenEnabled);
  fsButton.addEventListener('click', async () => {
    try { if (document.fullscreenElement) await document.exitFullscreen(); else { await document.documentElement.requestFullscreen(); if (coarse()) await screen.orientation?.lock?.('landscape').catch(() => {}); } }
    catch (_) { toast('이 화면에서는 전체 화면을 사용할 수 없어요', true); }
  });
  document.addEventListener('fullscreenchange', () => { fsButton.setAttribute('aria-label', document.fullscreenElement ? '전체 화면 해제' : '전체 화면'); });
  $('#btn-admin-gold').addEventListener('click', async () => { const r = await emit('admin:game', { action: 'gold' }); toast(r.msg || r.error, !r.ok); });
  $('#btn-admin-ult').addEventListener('click', async () => { const r = await emit('admin:game', { action: 'chargeUlt' }); toast(r.msg || r.error, !r.ok); });
  $$('[data-boss]').forEach(b => b.addEventListener('click', async () => { const r = await emit('admin:game', { action: 'boss', kind: b.dataset.boss }); if (r.ok) $('#game-admin').close(); else toast(r.error, true); }));
  $$('[data-test-event]').forEach(b => b.addEventListener('click', async () => {
    const room = state.room?.id, r = await emit('admin:game', { action: 'testEvent', event: b.dataset.testEvent });
    if (room !== state.room?.id) return;
    if (!r.ok) { $('#admin-event-status').textContent = r.error; return; }
    $('#game-admin').close();
    if (r.event === 'vault' || r.event === 'alarm') WGame.G.testAlarm = { until: performance.now() + (WGame.G.world?.security?.alarmDuration ?? 6) * 1000, event: r.event, side: mySide() };
    else if (r.event === 'battle') { bigBanner('전투 시작!', '시험 이벤트 · 경기는 바뀌지 않아요', 2600); Sfx.play('battle'); }
    else if (r.event === 'ammo') { Sfx.play('noAmmo'); bigBanner('눈덩이 소진!', '시험 이벤트 · 눈덩이는 그대로예요', 2500); }
    else if (r.event === 'snow') { snowNotice(mySide(), 10, true); Sfx.play('hit'); }
  }));
  $('#btn-admin-skip').addEventListener('click', async () => {
    if (!state.user?.isAdmin || state.role !== 'player') return;
    $('#game-admin').close();
    const r = await emit('admin:skipPhase'); if (!r.ok) toast(r.error, true);
  });
  $('#btn-game-leave').addEventListener('click', async () => {
    const tutorial = state.room?.game?.tutorial;
    gameMenu.close();
    const msg = state.role === 'spectator' ? '관전을 끝낼까요?' : '게임에서 나갈까요? 나가면 다시 들어올 수 없어요.';
    if (tutorial?.step !== 'done' && !await confirmBox(msg)) return;
    const r = await emit('room:leave'); if (!r.ok) return toast(r.error, true); state.room = null; state.role = null; show('main');
  });

  // 키보드: 숫자키 1~9 로 툴바 선택 (블루투스 키보드 지원 준비)
  document.addEventListener('keydown', (e) => {
    if (state.screen !== 'game' || document.querySelector('dialog[open], .modal:not(.hidden)') || /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) return;
    if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || !/^\d$/.test(e.key) || $('#hud-toolbar').classList.contains('hidden')) return;
    const slot = visibleTools()[(Number(e.key) || 10) - 1];
    if (slot) { e.preventDefault(); slot.click(); }
  });

  // 어드민에서 올린 PNG를 같은 ID의 그림 대신 사용 (예: giftbox, shovel_epic, tree, pile, char)
  async function loadSprites() {
    try {
      const r = await api('/api/sprites'); if (!r.ok) return;
      await Promise.all(r.sprites.map(id => new Promise(res => {
        const img = new Image(); img.onload = () => { Art.override(id, img); res(); }; img.onerror = res;
        img.src = `/sprites/${encodeURIComponent(id)}.png?v=${Date.now()}`;
      })));
      iconCache.clear(); ballURLs.clear(); paintBagIcon(); $('#hud-toolbar').dataset.key = '';
      if (WGame.G.world) WGame.G.ground = Art.renderGround(WGame.G.world);
    } catch (_) {}
  }

  // ---------------------------------------------------------- 5단계: 소리 설정
  function paintSound() {
    const S = Sfx.S, v = S.volume ?? 60;
    $('#snd-vol').value = v; $('#snd-vol-num').textContent = v;
    $('#snd-mute').textContent = S.muted ? '소리 켜기' : '음소거';
    $('#snd-music').checked = S.music; $('#snd-sfx').checked = S.sfx;
    $('#snd-music').disabled = !S.adminBgm; $('#snd-sfx').disabled = !S.adminSfx;
    const off = [!S.adminBgm && '배경음악', !S.adminSfx && '효과음'].filter(Boolean);
    $('#snd-admin').textContent = off.length ? `${off.join('·')}은 운영자가 꺼 두었어요` : '';
    $('#snd-admin').classList.toggle('hidden', !off.length);
    $$('.sound-btn').forEach(b => { b.classList.toggle('muted', S.muted || v === 0); b.setAttribute('aria-label', S.muted ? '소리 설정 (음소거됨)' : '소리 설정'); });
  }
  Sfx.onChange = paintSound;
  $$('.sound-btn').forEach(b => b.addEventListener('click', (e) => {
    e.stopPropagation();
    const pop = $('#sound-pop'), open = pop.classList.contains('hidden');
    pop.classList.toggle('hidden', !open);
    if (!open) return;
    paintSound();
    const r = b.getBoundingClientRect();
    pop.style.top = Math.min(window.innerHeight - 200, r.bottom + 8) + 'px';
    pop.style.left = Math.max(8, Math.min(window.innerWidth - 238, r.right - 230)) + 'px';
  }));
  document.addEventListener('pointerdown', (e) => { if (!gameMenu.open && !soundPop.classList.contains('hidden') && !soundPop.contains(e.target) && !e.target.closest('.sound-btn')) soundPop.classList.add('hidden'); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !gameMenu.open) soundPop.classList.add('hidden'); });
  $('#snd-vol').addEventListener('input', (e) => Sfx.setVolume(Number(e.target.value)));
  $('#snd-mute').addEventListener('click', () => { Sfx.toggleMute(); });
  $('#snd-music').addEventListener('change', (e) => Sfx.setMusic(e.target.checked));
  $('#snd-sfx').addEventListener('change', (e) => { Sfx.setSfx(e.target.checked); Sfx.play('click'); });
  paintSound();

  // ---------------------------------------------------------- 시작
  (async function boot() {
    if (embed.has('background-preview')) { document.body.classList.add('layout-background'); return; }
    if (hudPreview) {
      const events = {};
      WGame.bind({ on: (key, fn) => { events[key] = fn; }, emit: () => {} }, () => state);
      document.body.classList.add('layout-sample');
      window.renderHudPreview = async (fixture, layout) => {
        await loadSprites();
        state.user = { id: 1, isAdmin: true }; state.me = fixture.me; state.teams = fixture.state.teams;
        state.room = fixture.state; state.role = 'player'; show('game');
        events['game:world']({ ...fixture.world, audio: { bgm: false, sfx: false, volume: 0 }, layout });
        $('#game-chat-log').replaceChildren(); $('#kill-feed').replaceChildren(); $('#battle-notices').replaceChildren();
        renderGame(); clearTimeout(renderGame.fadeT); if (fixture.state.game.phase !== 'prepare') $('.game-center').classList.add('fade');
        events['game:snap'](fixture.snapshot);
        addChat({ from: '눈꽃대원', text: '본부로 모여요!', at: Date.now() });
        if (fixture.state.game.phase === 'battle') { arenaNotice('ammo'); snowNotice(mySide(), 10); }
      };
      window.applyHudPreview = layout => { WGame.G.world.layout = layout; applyLayout(); };
      return;
    }
    try {
      const pc = await api('/api/public-config');
      if (pc.ok) {
        state.cosmetics = pc.cosmetics; state.teams = pc.teams; state.hats = pc.hats; Sfx.setAdmin(pc.audio);
        state.captureEnabled = pc.captureEnabled;
        document.documentElement.style.setProperty('--home-blur', `${pc.home?.blur ?? 3}px`);
        document.documentElement.style.setProperty('--home-brightness', `${100 - (pc.home?.dim ?? 14)}%`);
        if (pc.phase) for (const k of ['gatherSec', 'battleSec', 'prepareSec']) form[k] = Number(pc.phase[k]) || form[k];
      }
    } catch (_) {}
    loadSprites();
    if (state.token) {
      let r = await api('/api/me');
      for (let i = 0; r.net && i < 5; i++) { await new Promise(res => setTimeout(res, 2000)); r = await api('/api/me'); }
      if (r.ok) { state.user = r.user; connect(); }
      else if (r.net) toast(r.error, true);
      else { localStorage.removeItem('waristmas_token'); state.token = null; }
    }
    renderMainUser();
    show('main');
  })();
})();

// 메인 화면 도트 간판 로고 (천천히 반짝임)
(function logoLoop() {
  const cv = document.getElementById('logo-cv'); if (!cv || !window.Art) return;
  let last = 0;
  const tick = (ts) => {
    requestAnimationFrame(tick);
    if (document.body.dataset.screen && document.body.dataset.screen !== 'main') return;
    if (ts - last < 120) return; last = ts;
    Art.drawLogo(cv, ts / 1000);
  };
  (document.fonts && document.fonts.ready ? document.fonts.ready : Promise.resolve()).then(() => requestAnimationFrame(tick));
})();
