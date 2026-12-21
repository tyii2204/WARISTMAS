/**
 * admin.js — 어드민 페이지
 * ---------------------------------------------------------------
 * 수치 / 아이템 표 수정 → 저장 바에서 저장 (서버가 범위를 검사)
 * 프리셋, 변경 기록(되돌리기), 계정, 방, 스프라이트 관리
 */
(function () {
  const $ = (s) => document.querySelector(s);
  const $$ = (s) => [...document.querySelectorAll(s)];
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  let token = localStorage.getItem('waristmas_token');
  let saved = null;     // 서버에 저장된 설정
  let draft = null;     // 수정 중인 설정
  let currentTable = null;

  const clone = (o) => JSON.parse(JSON.stringify(o));
  const fmtDate = (t) => new Date(t).toLocaleString('ko-KR');
  let toastTimer;
  function toast(msg, err) {
    const t = $('#toast'); t.textContent = msg; t.className = 'toast show' + (err ? ' err' : '');
    clearTimeout(toastTimer); toastTimer = setTimeout(() => t.className = 'toast', 3500);
  }
  async function api(path, body) {
    try {
      const r = await fetch('/api' + path, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + (token || '') }, body: body ? JSON.stringify(body) : undefined });
      return await r.json();
    } catch (_) {
      return { ok: false, net: true, error: '서버에 연결할 수 없어요. 잠시 후 다시 시도해 주세요.', errors: ['서버에 연결할 수 없어요. 잠시 후 다시 시도해 주세요.'] };
    }
  }

  // ---------------------------------------------------------- 로그인
  $('#login-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const r = await api('/login', { username: $('#lg-user').value, password: $('#lg-pw').value });
    if (!r.ok) return $('#lg-err').textContent = r.error;
    if (!r.user.isAdmin) return $('#lg-err').textContent = '어드민 계정이 아닙니다';
    token = r.token; localStorage.setItem('waristmas_token', token);
    start();
  });

  async function start() {
    if (!token) { $('#admin-login').classList.remove('hidden'); $('#admin-app').classList.add('hidden'); return; }
    const me = await api('/admin/me');
    if (!me.ok) { $('#admin-login').classList.remove('hidden'); $('#admin-app').classList.add('hidden'); if (token) $('#lg-err').textContent = me.error || ''; return; }
    $('#admin-login').classList.add('hidden'); $('#admin-app').classList.remove('hidden');
    $('#admin-name').textContent = me.user.username + ' (어드민)';
    await loadConfig();
  }

  // ---------------------------------------------------------- 탭
  $$('#tabs button').forEach(b => b.addEventListener('click', () => openTab(b.dataset.tab)));
  function openTab(tab) {
    $$('#tabs button').forEach(b => b.classList.toggle('active', b.dataset.tab === tab));
    $$('.page').forEach(p => p.classList.toggle('active', p.dataset.page === tab));
    ({ presets: loadPresets, log: loadLog, users: loadUsers, rooms: loadRooms, sprites: loadSprites, feedback: loadFeedback }[tab] || (() => {}))();
  }
  let feedbackBefore = 0;
  async function loadFeedback(more = false) {
    const box = $('#feedback-list'), btn = $('#feedback-more');
    btn.disabled = true;
    const r = await api(`/admin/feedback${more ? `?before=${feedbackBefore}` : ''}`);
    btn.disabled = false;
    if (!r.ok) { if (!more) box.textContent = r.error; else toast(r.error, true); return; }
    if (!more) box.replaceChildren();
    if (!more && !r.rows.length) box.textContent = '아직 받은 소감이 없어요.';
    for (const row of r.rows) {
      const item = document.createElement('article'), heading = document.createElement('b'), text = document.createElement('p');
      heading.textContent = `${row.username} · ${fmtDate(row.created_at)}`;
      text.textContent = row.message; text.style.whiteSpace = 'pre-wrap'; text.style.overflowWrap = 'anywhere';
      item.append(heading, text); box.append(item);
    }
    if (r.rows.length) feedbackBefore = r.rows.at(-1).id;
    btn.classList.toggle('hidden', r.rows.length < 50);
  }
  $('#feedback-more').addEventListener('click', () => loadFeedback(true));

  // ---------------------------------------------------------- 수치
  async function loadConfig() {
    const r = await api('/admin/config');
    saved = r.config; draft = clone(saved);
    renderSettings(); renderTableTabs(); updateSavebar();
  }

  const settingGroups = {
    '경기 진행': ['room', 'phase', 'capture', 'carry', 'tutorial'],
    '채집·이동': ['gather', 'bag', 'stamina', 'river'],
    '전투': ['combat', 'snowman', 'player', 'boss'],
    '금고·상점': ['vault', 'shop', 'growth', 'coinflip'],
    '점수·랭킹': ['score', 'ranking', 'reward'],
    '화면·소리': ['layout', 'visuals', 'impact', 'notices', 'home', 'audio'],
    '레벨·꾸미기': ['progression', 'cosmetics']
  };
  let settingGroup = Object.keys(settingGroups)[0];
  function selectSettingGroup(group) {
    settingGroup = group;
    $$('#settings-tabs button').forEach(b => { b.classList.toggle('active', b.dataset.group === group); b.setAttribute('aria-pressed', String(b.dataset.group === group)); });
    $$('#settings-grid [data-section]').forEach(card => card.classList.toggle('hidden', !settingGroups[group].includes(card.dataset.section)));
    if (group === '화면·소리') window.dispatchEvent(new Event('resize'));
  }
  function renderSettings() {
    $('#settings-tabs').innerHTML = Object.keys(settingGroups).map(group => `<button type="button" data-group="${group}">${group}</button>`).join('');
    $$('#settings-tabs button').forEach(b => b.onclick = () => selectSettingGroup(b.dataset.group));
    $('#settings-grid').innerHTML = Object.entries(draft.settings).map(([sk, sec]) => sk === 'ranking' ? `<div class="set-card glass" data-section="ranking" id="ranking-editor"><h4>승점과 시즌 랭킹</h4></div>` : `
      <div class="set-card glass" data-section="${sk}"><h4>${esc(sec.label)}</h4>${sk === 'layout' ? '<div id="layout-editor"></div>' : ''}
        ${sk === 'layout' ? '<details><summary>숫자로 위치 조정</summary>' : ''}${Object.entries(sec.items).map(([ik, it]) => `
          <div class="set-row">
            <label for="s-${sk}-${ik}">${esc(it.label)} ${it.type === 'text' ? '' : `<span class="range">(${it.min}~${it.max}${it.unit ? ' ' + esc(it.unit) : ''})</span>`}</label>
            ${((choices) => choices ? `<select id="s-${sk}-${ik}" data-sk="${sk}" data-ik="${ik}">${choices.map(([v, name]) => `<option value="${v}" ${Number(it.value) === v ? 'selected' : ''}>${name}</option>`).join('')}</select>` : `<input id="s-${sk}-${ik}" ${it.type === 'text' ? 'type="text" maxlength="100"' : `type="number" step="${it.step}" min="${it.min}" max="${it.max}"`} value="${esc(it.value)}" data-sk="${sk}" data-ik="${ik}">`)(ik === 'bannerMetric' && sk === 'visuals' ? [[1,'누적 승점'],[0,'라운드 점수']] : ik === 'snowmanSurvival' || sk === 'capture' && ik === 'enabled' ? [[0,'끔'],[1,'켬']] : ik === 'pickupKey' && sk === 'capture' ? [[0,'E'],[1,'F'],[2,'G'],[3,'H']] : null)}
            ${it.desc ? `<div class="desc">${esc(it.desc)}</div>` : ''}
          </div>`).join('')}${sk === 'layout' ? '</details>' : ''}${sk === 'home' ? '<div class="home-sliders"><label for="home-blur-slider">블러 미세 조정</label><input id="home-blur-slider" type="range" min="0" max="16" step="0.5"><label for="home-dim-slider">어둡기 미세 조정</label><input id="home-dim-slider" type="range" min="0" max="65" step="1"></div><details id="home-preview"><summary>움직이는 배경 미리보기</summary><iframe title="움직이는 배경 미리보기"></iframe></details>' : ''}
      </div>`).join('');
    $$('#settings-grid [data-sk]').forEach(inp => inp.addEventListener('input', () => {
      const it = draft.settings[inp.dataset.sk].items[inp.dataset.ik];
      const v = it.type === 'text' ? inp.value : Number(inp.value);
      it.value = it.type === 'text' || inp.value !== '' ? v : NaN;
      inp.classList.toggle('bad', it.type !== 'text' && (inp.value === '' || !(v >= it.min && v <= it.max)));
      inp.classList.toggle('changed', v !== saved.settings[inp.dataset.sk].items[inp.dataset.ik].value);
      updateSavebar();
    }));
    const sample = $('#home-preview'), frame = sample.querySelector('iframe');
    for (const [key, css, convert] of [['blur', '--home-blur', n => `${n}px`], ['dim', '--home-brightness', n => `${100 - n}%`]]) {
      const field = $(`#s-home-${key}`), slider = $(`#home-${key}-slider`);
      const sync = () => {
        if (!field.validity.valid || field.value === '') return;
        slider.value = field.value;
        frame.contentDocument?.documentElement.style.setProperty(css, convert(Number(field.value)));
      };
      sync(); field.addEventListener('input', sync); frame.addEventListener('load', sync);
      slider.addEventListener('input', () => { field.value = slider.value; field.dispatchEvent(new Event('input')); });
    }
    sample.addEventListener('toggle', () => { if (sample.open) frame.src = '/?background-preview'; else frame.removeAttribute('src'); });
    mountRanking();
    LayoutEditor.mount($('#layout-editor'), phase => api(`/admin/hud-preview?phase=${phase}`));
    selectSettingGroup(settingGroup);
  }

  function mountRanking() {
    const editor = $('#ranking-editor');
    editor.parentElement.prepend(editor);
    editor.insertAdjacentHTML('beforeend', `<p>개인전은 250점당, 팀전은 1,000점당 1승점이에요.</p>
      <label for="rank-trial-mode">시험할 경기 유형</label><select id="rank-trial-mode"><option value="1000">팀전</option><option value="250">개인전</option></select>
      <div class="rank-check"><label for="rank-score">라운드 점수로 시험</label><input type="number" id="rank-score" step="1" value="1000"><output id="rank-result" for="rank-score" aria-live="polite"></output></div>
      <p>시즌을 새로 시작해도 계정·경험치·꾸미기는 그대로예요.</p><button type="button" class="btn btn-danger" id="reset-ranking">랭킹 초기화…</button>`);
    const trial = $('#rank-score'), button = $('#reset-ranking');
    const mode = $('#rank-trial-mode');
    const calculate = () => { $('#rank-result').textContent = Number.isSafeInteger(trial.valueAsNumber) ? `${Math.max(0, Math.floor(trial.valueAsNumber / Number(mode.value)))} 승점` : '정수 점수를 입력해 주세요.'; };
    trial.addEventListener('input', calculate); mode.addEventListener('change', calculate); calculate();
    button.addEventListener('click', async () => {
      button.disabled = true;
      try {
        const r = await api('/admin/ranking');
        if (!r.ok) return toast(r.error, true);
        if (!confirm(`현재 개인전·팀전 랭킹 ${r.count.toLocaleString('ko-KR')}개 기록을 이전 시즌으로 보관하고 빈 순위에서 다시 시작할까요? 이전 통합 기록과 계정·경험치·꾸미기는 유지돼요.`)) return;
        const done = await api('/admin/ranking/reset', { season: r.season, count: r.count, confirmed: true });
        if (!done.ok) return toast(done.error, true);
        toast('랭킹을 초기화했어요. 이제 완료하는 정식 경기부터 새로 집계해요.');
      } finally { button.disabled = false; }
    });
  }

  // ---------------------------------------------------------- 아이템 표
  function renderTableTabs() {
    const keys = Object.keys(draft.tables);
    if (!currentTable) currentTable = keys[0];
    $('#table-tabs').innerHTML = keys.map(k => `<button data-t="${k}" class="${k === currentTable ? 'active' : ''}">${esc(draft.tables[k].label)}</button>`).join('');
    $$('#table-tabs button').forEach(b => b.addEventListener('click', () => { currentTable = b.dataset.t; renderTableTabs(); }));
    renderTable();
  }

  function gradeColor(id) { const g = draft.tables.grades.rows.find(x => x.id === id); return g ? g.color : null; }

  function renderTable() {
    const tbl = draft.tables[currentTable];
    $('#table-title').textContent = tbl.label;
    const notes = {
      grades: '가격 배율 × 채집물 기본가 = 판매가. 출현 확률은 합이 100이 되도록 맞추는 걸 권장합니다.',
      items: '판매가 = 기본가 × 등급 가격 배율. 출현 가중치가 클수록 자주 나옵니다. ID는 스프라이트 파일 이름과 같습니다.',
      junk: '종류: empty(꽝) / junk(쓰레기) / weird(이상한 아이템)',
      shovels: '행운·파는 속도·추가 드롭 각각의 단계별 가격입니다. 1단계의 파는 시간을 기본으로 써요.',
      enchants: '행운과 파는 속도는 독립적으로 올려요. 표는 각 단계의 행운과 속도 효과를 정해요. 추가 드롭과 다른 성장 효과는 수치 탭에서 설정해요.',
      upgrades: '캐릭터·가방·금고 각 분야의 단계별 가격입니다. 단계당 효과는 수치 > 독립 강화에서 바꿔요.',
      snowballs: '종류별 발사 쿨타임을 초 단위로 정해요. 전체에 적용하는 배율은 수치 > 전투 / 궁극기에서 바꿔요.',
      consumables: '지금은 trap_ 로 시작하는 줄(덫)만 상점에 나옵니다. 덫의 효과량 = 빈사·못 움직이는 시간(초)'
    };
    $('#table-note').textContent = notes[currentTable] || '';
    if (currentTable === 'grades') {
      const sum = tbl.rows.reduce((a, r) => a + Number(r.dropRate || 0), 0);
      $('#table-note').textContent += `  (현재 출현 확률 합: ${Math.round(sum * 100) / 100}%)`;
    }
    const head = `<tr>${tbl.columns.map(c => `<th>${esc(c.label)}</th>`).join('')}${currentTable === 'items' ? '<th>등급별 판매가</th>' : ''}<th></th></tr>`;
    const body = tbl.rows.map((row, ri) => `<tr>
      ${tbl.columns.map(c => {
        const type = c.type === 'number' ? 'number' : c.type === 'color' ? 'color' : 'text';
        const isDesc = c.key === 'desc' || c.key === 'name';
        return `<td class="${c.key === 'desc' ? 'desc' : ''}"><input type="${type}" aria-label="${ri + 1}행 ${esc(c.label)}" ${type === 'number' ? `step="${c.step ?? 'any'}" min="${c.min ?? 0}" ${c.max == null ? '' : `max="${c.max}"`}` : ''} value="${esc(row[c.key])}" data-r="${ri}" data-k="${c.key}" data-type="${c.type}"></td>`;
      }).join('')}
      ${currentTable === 'items' ? `<td class="muted small" style="white-space:nowrap">${draft.tables.grades.rows.map(g => `<span style="color:${g.color}">${Math.round(row.basePrice * g.priceMult)}</span>`).join(' / ')}</td>` : ''}
      <td><button class="row-del" data-del="${ri}" title="행 삭제">삭제</button></td>
    </tr>`).join('');
    $('#data-table').innerHTML = head + body;
    $$('#data-table input').forEach(inp => inp.addEventListener('change', () => {
      const row = tbl.rows[Number(inp.dataset.r)];
      row[inp.dataset.k] = inp.dataset.type === 'number' ? Number(inp.value) : inp.value;
      updateSavebar();
      if (currentTable === 'items' || currentTable === 'grades') renderTable();
    }));
    $$('#data-table [data-del]').forEach(b => b.addEventListener('click', () => {
      if (!confirm('이 행을 삭제할까요? (저장해야 반영)')) return;
      tbl.rows.splice(Number(b.dataset.del), 1); renderTable(); updateSavebar();
    }));
  }

  $('#btn-add-row').addEventListener('click', () => {
    const tbl = draft.tables[currentTable];
    const row = {};
    tbl.columns.forEach(c => row[c.key] = c.type === 'number' ? 0 : c.type === 'color' ? '#ffffff' : '');
    row[tbl.columns[0].key] = tbl.columns[0].type === 'number' ? tbl.rows.length + 1 : 'new_' + (tbl.rows.length + 1);
    tbl.rows.push(row); renderTable(); updateSavebar();
  });

  // CSV
  function toCSV(tbl) {
    const q = (v) => { v = String(v ?? ''); return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
    return [tbl.columns.map(c => c.key).join(','), ...tbl.rows.map(r => tbl.columns.map(c => q(r[c.key])).join(','))].join('\n');
  }
  function parseCSV(text) {
    const rows = []; let row = [], cur = '', inQ = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (inQ) { if (ch === '"' && text[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') inQ = false; else cur += ch; }
      else if (ch === '"') inQ = true;
      else if (ch === ',') { row.push(cur); cur = ''; }
      else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cur); rows.push(row); row = []; cur = ''; }
      else cur += ch;
    }
    if (cur !== '' || row.length) { row.push(cur); rows.push(row); }
    return rows.filter(r => r.some(c => c.trim() !== ''));
  }
  $('#btn-csv-export').addEventListener('click', () => {
    const blob = new Blob(['\ufeff' + toCSV(draft.tables[currentTable])], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `waristmas_${currentTable}.csv`; a.click();
  });
  $('#csv-file').addEventListener('change', async (e) => {
    const f = e.target.files[0]; if (!f) return;
    const text = (await f.text()).replace(/^\ufeff/, '');
    const rows = parseCSV(text);
    const tbl = draft.tables[currentTable];
    const header = rows.shift() || [];
    const missing = tbl.columns.filter(c => !header.includes(c.key)).map(c => c.key);
    if (missing.length) { toast('CSV 첫 줄에 이 열이 없습니다: ' + missing.join(', '), true); e.target.value = ''; return; }
    tbl.rows = rows.map(cells => {
      const o = {}; tbl.columns.forEach(c => { const v = cells[header.indexOf(c.key)]; o[c.key] = c.type === 'number' ? Number(v) : (v ?? ''); }); return o;
    });
    e.target.value = '';
    renderTable(); updateSavebar(); toast(`${tbl.rows.length}행을 불러왔어요. 저장을 눌러야 반영됩니다.`);
  });

  // ---------------------------------------------------------- 저장
  function updateSavebar() {
    const dirty = JSON.stringify(draft) !== JSON.stringify(saved);
    $('#savebar').classList.toggle('hidden', !dirty);
  }
  $('#btn-discard').addEventListener('click', () => { draft = clone(saved); renderSettings(); renderTable(); updateSavebar(); });
  $('#btn-save').addEventListener('click', async () => {
    const r = await api('/admin/config', { config: draft, summary: $('#save-summary').value || '수치 수정' });
    if (!r.ok) return toast('저장 실패\n' + r.errors.slice(0, 5).join('\n'), true);
    $('#save-summary').value = '';
    toast('저장했어요. 다음에 만들어지는 방부터 적용됩니다.');
    await loadConfig();
  });
  $('#btn-reset').addEventListener('click', async () => {
    if (!confirm('모든 수치와 표를 기본값으로 되돌릴까요? (변경 기록에서 다시 되돌릴 수 있어요)')) return;
    const r = await api('/admin/config/reset', {}); if (!r.ok) return toast(r.errors.join('\n'), true);
    toast('기본값으로 초기화했어요'); loadConfig();
  });
  window.addEventListener('beforeunload', (e) => { if (draft && JSON.stringify(draft) !== JSON.stringify(saved)) { e.preventDefault(); e.returnValue = ''; } });

  // ---------------------------------------------------------- 프리셋
  async function loadPresets() {
    const r = await api('/admin/presets');
    $('#preset-list').innerHTML = '<tr><th>이름</th><th>저장 시각</th><th></th></tr>' + (r.presets.length ? r.presets.map(p => `<tr>
      <td>${esc(p.name)}</td><td class="muted">${fmtDate(p.created_at)}</td>
      <td style="text-align:right"><button class="btn btn-primary" data-load="${esc(p.name)}">불러오기</button> <button class="btn btn-danger" data-delp="${esc(p.name)}">삭제</button></td></tr>`).join('') : '<tr><td colspan="3" class="muted">저장된 프리셋이 없어요</td></tr>');
    $$('[data-load]').forEach(b => b.addEventListener('click', async () => {
      if (!confirm(`"${b.dataset.load}" 프리셋으로 현재 수치를 바꿀까요?`)) return;
      const x = await api('/admin/presets/load', { name: b.dataset.load }); if (!x.ok) return toast(x.errors.join('\n'), true);
      toast('프리셋을 불러왔어요'); loadConfig();
    }));
    $$('[data-delp]').forEach(b => b.addEventListener('click', async () => { if (!confirm('삭제할까요?')) return; await api('/admin/presets/delete', { name: b.dataset.delp }); loadPresets(); }));
  }
  $('#btn-preset-save').addEventListener('click', async () => {
    const r = await api('/admin/presets', { name: $('#preset-name').value }); if (!r.ok) return toast(r.error, true);
    $('#preset-name').value = ''; toast('프리셋 저장 (저장된 수치 기준)'); loadPresets();
  });

  // ---------------------------------------------------------- 변경 기록
  async function loadLog() {
    const r = await api('/admin/config/log');
    $('#log-list').innerHTML = '<tr><th>#</th><th>시각</th><th>누가</th><th>내용</th><th></th></tr>' + (r.log.length ? r.log.map(l => `<tr>
      <td class="muted">${l.id}</td><td class="muted">${fmtDate(l.created_at)}</td><td>${esc(l.username)}</td><td>${esc(l.summary)}</td>
      <td style="text-align:right"><button class="btn btn-glass" data-rev="${l.id}">이 변경 전으로 되돌리기</button></td></tr>`).join('') : '<tr><td colspan="5" class="muted">기록이 없어요</td></tr>');
    $$('[data-rev]').forEach(b => b.addEventListener('click', async () => {
      if (!confirm(`#${b.dataset.rev} 변경 이전 상태로 되돌릴까요?`)) return;
      const x = await api('/admin/config/revert/' + b.dataset.rev, {}); if (!x.ok) return toast(x.errors.join('\n'), true);
      toast('되돌렸어요'); loadConfig(); loadLog();
    }));
  }

  // ---------------------------------------------------------- 계정
  let users = [], editUser = null, meId = null;
  async function loadUsers() {
    const r = await api('/admin/users'); if (!r.ok) return toast(r.error, true);
    users = r.users; if (meId == null) { const m = await api('/admin/me'); meId = m.ok ? m.user.id : null; }
    renderUsers();
  }
  function renderUsers() {
    const q = ($('#user-search').value || '').trim().toLowerCase();
    const list = users.filter(u => !q || [u.username, u.displayName].some(name => name?.toLowerCase().includes(q)));
    $('#user-count').textContent = `${list.length}명${q ? ` / 전체 ${users.length}명` : ''}`;
    $('#user-list').innerHTML = '<tr><th>ID</th><th>이름</th><th>권한</th><th>가입</th><th></th></tr>' + (list.length ? list.map(u => `<tr>
      <td class="muted">${u.id}</td><td>${esc(u.displayName)}${u.displayName !== u.username ? ` <span class="muted small">(${esc(u.username)})</span>` : ''}${u.id === meId ? ' <span class="muted small">(나)</span>' : ''}</td>
      <td>${u.isAdmin ? '<span class="chip team">어드민</span>' : '일반'}${u.env ? ' <span class="chip">환경 변수</span>' : ''} <span class="chip">Lv. ${u.level}</span></td><td class="muted">${fmtDate(u.createdAt)}</td>
      <td style="text-align:right"><button class="btn btn-glass" data-edit="${u.id}">편집</button></td></tr>`).join('')
      : '<tr><td colspan="5" class="muted">찾는 계정이 없어요</td></tr>');
    $$('[data-edit]').forEach(b => b.addEventListener('click', () => openUser(users.find(u => u.id === Number(b.dataset.edit)))));
  }
  function openUser(u) {
    editUser = u || null;
    const lock = !!(u && u.env), self = !!(u && u.id === meId);
    $('#user-dlg-title').textContent = u ? `계정 편집 · ${u.username}` : '새 계정 만들기';
    $('#u-name').value = u ? u.username : ''; $('#u-pw').value = ''; $('#u-admin').checked = !!(u && u.isAdmin);
    $('#u-nickname').value = u?.displayName || '';
    $('#u-level').value = u?.level || 1; $('#u-level').required = !!u;
    for (const el of [$('#u-nickname'), $('#u-nickname-label'), $('#u-level'), $('#u-level-label')]) el.classList.toggle('hidden', !u);
    $('#u-pw-hint').textContent = u ? '(바꿀 때만 입력, 4~64자)' : '(4~64자)';
    $('#u-name').disabled = lock; $('#u-pw').disabled = lock; $('#u-admin').disabled = lock || (self && u.isAdmin);
    $('#u-del').classList.toggle('hidden', !u || lock || self);
    $('#u-note').textContent = lock ? '표시 닉네임과 레벨을 바꿀 수 있어요. 로그인 정보와 권한은 보호돼요.' : u ? '레벨을 바꾸면 외형 해금 조건이 다시 적용돼요. 비밀번호를 바꾸면 기존 로그인이 풀려요.' : '';
    $('#u-err').textContent = '';
    $('#user-dlg').showModal(); (u ? $('#u-nickname') : $('#u-name')).focus();
  }
  $('#user-search').addEventListener('input', renderUsers);
  $('#btn-user-new').addEventListener('click', () => openUser(null));
  $('#u-cancel').addEventListener('click', () => $('#user-dlg').close());
  $('#user-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const u = editUser, name = $('#u-name').value.trim(), pw = $('#u-pw').value, adm = $('#u-admin').checked;
    const fail = (x) => { $('#u-err').textContent = x.error || (x.errors && x.errors[0]) || '저장하지 못했어요'; };
    if (!u) {
      const x = await api('/admin/users', { username: name, password: pw, isAdmin: adm }); if (!x.ok) return fail(x);
      toast(`${name} 계정을 만들었어요`);
    } else {
      const x = await api(`/admin/users/${u.id}/edit`, { username: name, displayName: $('#u-nickname').value, level: Number($('#u-level').value), password: pw, isAdmin: adm }); if (!x.ok) return fail(x);
      toast('계정을 저장했어요');
    }
    $('#user-dlg').close(); loadUsers();
  });
  $('#u-del').addEventListener('click', async () => {
    const u = editUser; if (!u || !confirm(`${u.username} 계정을 삭제할까요? 되돌릴 수 없어요.`)) return;
    const x = await api(`/admin/users/${u.id}/delete`, {}); if (!x.ok) { $('#u-err').textContent = x.error; return; }
    toast('계정을 삭제했어요'); $('#user-dlg').close(); loadUsers();
  });

  // ---------------------------------------------------------- 방
  const ST = { lobby: '대기중', countdown: '시작 중', playing: '게임중' };
  async function loadRooms() {
    const r = await api('/admin/rooms');
    $('#room-list-admin').innerHTML = '<tr><th>방</th><th>모드</th><th>상태</th><th>플레이어</th><th>관전</th><th></th></tr>' + (r.rooms.length ? r.rooms.map(x => `<tr>
      <td>${esc(x.name)} <span class="muted small">${x.id}</span></td><td>${x.mode === 'team' ? '팀전' : '개인전'} · ${x.rounds}R</td>
      <td>${ST[x.status]}${x.game ? ` (R${x.game.round} ${x.game.phase})` : ''}</td>
      <td>${x.players.map(p => esc(p.username) + (p.connected ? '' : '(끊김)')).join(', ')}</td><td>${x.spectators}/${x.maxSpectators}</td>
      <td style="text-align:right"><button class="btn btn-danger" data-close="${x.id}">방 닫기</button></td></tr>`).join('') : '<tr><td colspan="6" class="muted">열린 방이 없어요</td></tr>');
    $$('[data-close]').forEach(b => b.addEventListener('click', async () => { if (!confirm('방을 강제로 닫을까요?')) return; await api(`/admin/rooms/${b.dataset.close}/close`, {}); loadRooms(); }));
  }
  $('#btn-rooms-refresh').addEventListener('click', loadRooms);

  // ---------------------------------------------------------- 스프라이트
  let spriteData = null;
  $('#sprite-file').addEventListener('change', (e) => {
    const f = e.target.files[0]; if (!f) return;
    $('#sprite-file-name').textContent = f.name;
    if (!$('#sprite-id').value) $('#sprite-id').value = f.name.replace(/\.png$/i, '');
    const rd = new FileReader(); rd.onload = () => spriteData = rd.result; rd.readAsDataURL(f);
  });
  $('#btn-sprite-upload').addEventListener('click', async () => {
    if (!spriteData) return toast('PNG 파일을 먼저 고르세요', true);
    const r = await api('/admin/sprites', { id: $('#sprite-id').value, data: spriteData });
    if (!r.ok) return toast(r.error, true);
    toast('업로드했어요'); spriteData = null; $('#sprite-file-name').textContent = ''; $('#sprite-id').value = ''; loadSprites();
  });
  async function loadSprites() {
    const r = await api('/admin/sprites'); if (!r.ok && !r.sprites) return toast(r.error || '그림 목록을 못 불러왔어요', true);
    $('#sprite-grid').innerHTML = r.sprites.length ? r.sprites.map(f => `<div class="sprite-item"><img src="/sprites/${f}?t=${Date.now()}"><div>${esc(f.replace('.png', ''))}</div>
      <button class="link" data-dels="${esc(f.replace('.png', ''))}">삭제</button></div>`).join('') : '<p class="muted">올린 스프라이트가 없어요</p>';
    $$('[data-dels]').forEach(b => b.addEventListener('click', async () => { if (!confirm('삭제할까요?')) return; await api(`/admin/sprites/${b.dataset.dels}/delete`, {}); loadSprites(); }));
  }

  start();
})();
