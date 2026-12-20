(function () {
  const { pieces } = HudLayout;
  const devices = { desktop: [1280, 800, 'desktop'], touch: [1024, 768, 'touch'], compact: [800, 420, 'touch'], portrait: [768, 1024, 'touch'] };
  const axes = ['X', 'Y'], keys = Object.keys(pieces);
  const clamp = (n, a, b) => Math.max(a, Math.min(b, n));

  function mount(root, loadFixture) {
    if (!root) return;
    root.innerHTML = `<button type="button" class="btn btn-glass" id="layout-open">경기 화면 배치 편집</button>
      <dialog id="layout-dialog" aria-labelledby="layout-title" aria-describedby="layout-guide">
        <header><div><h2 id="layout-title">경기 화면 배치 편집</h2><p id="layout-guide">요소를 끌거나 방향키로 1픽셀씩 움직여요. Shift를 누르면 10픽셀씩 움직여요.</p></div>
          <div class="layout-options"><label>화면 <select id="layout-device"><option value="desktop">데스크톱</option><option value="touch">태블릿 · 가로</option><option value="portrait">태블릿 · 세로</option><option value="compact">작은 화면 · 가로</option></select></label>
          <label>경기 단계 <select id="layout-phase"><option value="battle">전투</option><option value="gather">채집</option><option value="prepare">준비</option></select></label></div></header>
        <div class="layout-stage"><iframe title="실제 경기 배치 미리보기" id="layout-preview"></iframe></div>
        <div class="layout-tools"><label>요소 <select id="layout-piece-select">${Object.entries(pieces).map(([id, [name]]) => `<option value="${id}">${name}</option>`).join('')}</select></label>
          <label>X <input type="number" inputmode="numeric" id="layout-pixel-x" min="0" step="1"> px</label><label>Y <input type="number" inputmode="numeric" id="layout-pixel-y" min="0" step="1"> px</label>
          <label>크기 <input type="number" inputmode="numeric" id="layout-size" min="60" max="160" step="1"> %</label>
          <button type="button" class="btn btn-glass" id="layout-piece-reset">선택 요소 초기화</button></div>
        <footer><p id="layout-status" role="status"></p><div><button type="button" class="btn btn-glass" id="layout-reset">이 기기 기본 배치</button> <button type="button" class="btn btn-glass" id="layout-cancel">취소</button> <button type="button" class="btn btn-primary" id="layout-apply">배치 적용</button></div></footer>
      </dialog>`;
    const q = s => root.querySelector(s), dialog = q('#layout-dialog'), frame = q('#layout-preview'), stage = q('.layout-stage');
    const device = q('#layout-device'), phase = q('#layout-phase'), status = q('#layout-status'), select = q('#layout-piece-select');
    const pixels = [q('#layout-pixel-x'), q('#layout-pixel-y')], size = q('#layout-size');
    const fixtures = new Map();
    let draft, version = 0, ready = false;
    const spec = () => devices[device.value];
    const field = (key, part) => `${spec()[2]}_${key}${part}`;
    const elOf = key => frame.contentDocument?.querySelector(pieces[key][1]);
    function layout() { return Object.fromEntries(Object.entries(draft).map(([key, value]) => [key, Number(value)])); }
    function scaleFrame() {
      const [w, h] = spec(), k = Math.min(stage.clientWidth / w, stage.clientHeight / h, 1);
      frame.style.width = `${w}px`; frame.style.height = `${h}px`; frame.style.transform = `translate(-50%, -50%) scale(${k})`;
    }
    const resize = new ResizeObserver(scaleFrame);
    function syncFields(skip) {
      for (const option of select.options) {
        const touch = spec()[2] === 'touch';
        option.disabled = option.value === 'moveStick' && !touch || option.value === 'aimStick' && (!touch || phase.value !== 'battle');
      }
      if (select.selectedOptions[0]?.disabled) select.value = 'top';
      const key = select.value, rect = ready && elOf(key)?.getBoundingClientRect(), shown = rect?.width > 0;
      for (const [i, p] of pixels.entries()) { p.disabled = !shown; if (p !== skip) p.value = shown ? Math.round(i ? rect.top : rect.left) : ''; }
      size.disabled = !ready;
      if (size !== skip) size.value = ready ? draft[field(key, 'Scale')] : '';
      frame.contentDocument?.querySelectorAll('[data-layout-piece]').forEach(el => el.classList.toggle('layout-selected', el.dataset.layoutPiece === key));
    }
    function paint(skip) { frame.contentWindow.applyHudPreview(layout()); syncFields(skip); }
    function move(key, rect, dx, dy, initial, skip) {
      const [w, h] = spec();
      for (const [i, a] of axes.entries()) {
        const delta = i ? dy : dx;
        const k = field(key, a);
        if (!delta && !(HudLayout.independent.has(key) && Number(initial?.[i] ?? draft[k]) < 0)) { if (initial) draft[k] = initial[i]; continue; }
        const origin = i ? rect.top : rect.left, range = Math.max(1, i ? h - rect.height : w - rect.width);
        draft[k] = String(Number((clamp((origin + delta) / range, 0, 1) * 100).toFixed(3)));
      }
      paint(skip);
    }
    function activate(doc) {
      const screen = doc.querySelector('#screen-game');
      screen.inert = false;
      for (const el of screen.querySelectorAll('button, input, select, a, summary')) el.tabIndex = -1;
      for (const [key, [label, selector]] of Object.entries(pieces)) {
        const el = screen.querySelector(selector);
        if (el.dataset.layoutPiece) continue;
        el.tabIndex = 0; el.role = 'group'; el.setAttribute('aria-label', `${label} 위치 조정`); el.classList.add('layout-piece'); el.dataset.layoutPiece = key;
        let drag;
        el.addEventListener('focus', () => { select.value = key; syncFields(); });
        el.addEventListener('pointerdown', e => {
          if (!ready || e.button !== 0) return;
          e.preventDefault(); e.stopPropagation(); el.focus({ preventScroll: true }); screen.setPointerCapture(e.pointerId);
          drag = { id: e.pointerId, x: e.clientX, y: e.clientY, rect: el.getBoundingClientRect(), initial: axes.map(a => draft[field(key, a)]) };
        });
        screen.addEventListener('pointermove', e => { if (ready && drag?.id === e.pointerId && screen.hasPointerCapture(e.pointerId)) move(key, drag.rect, e.clientX - drag.x, e.clientY - drag.y, drag.initial); });
        screen.addEventListener('lostpointercapture', e => { if (drag?.id === e.pointerId) drag = null; });
        el.addEventListener('keydown', e => {
          const d = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] }[e.key];
          if (!ready || !d) return;
          e.preventDefault(); const step = e.shiftKey ? 10 : 1;
          move(key, el.getBoundingClientRect(), d[0] * step, d[1] * step);
        });
      }
      if (!doc.body.dataset.layoutWired) {
        doc.body.dataset.layoutWired = '1';
        doc.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); }, true);
        doc.addEventListener('keydown', e => { if (e.key === 'Escape') { e.preventDefault(); dialog.close(); } });
      }
    }
    const enable = value => { ready = value; for (const id of ['layout-apply', 'layout-reset', 'layout-piece-reset', 'layout-piece-select']) q('#' + id).disabled = !value; syncFields(); };
    async function preview() {
      const request = ++version, selected = phase.value, input = spec()[2];
      enable(false); scaleFrame(); status.textContent = '실제 경기 화면을 불러오는 중…';
      try {
        const url = `/?hud-preview&input=${input}`;
        const frameReady = frame.getAttribute('src') === url && frame.contentWindow.renderHudPreview ? Promise.resolve() : new Promise((resolve, reject) => {
          frame.addEventListener('load', () => frame.contentWindow.renderHudPreview ? resolve() : reject(new Error('경기 화면 로드 실패')), { once: true });
          frame.src = url;
        });
        if (!fixtures.has(selected)) fixtures.set(selected, loadFixture(selected));
        const [fixture] = await Promise.all([fixtures.get(selected), frameReady]);
        if (request !== version || !dialog.open) return;
        if (!fixture?.ok) throw new Error(fixture?.error || '경기 화면 로드 실패');
        await frame.contentWindow.renderHudPreview(fixture, layout());
        if (request !== version || !dialog.open) return;
        activate(frame.contentDocument); enable(true);
        status.textContent = '같은 경기 화면에 예시 참가자를 띄웠어요. 배치 적용 후 저장하면 새 방부터 적용돼요.';
      } catch { if (request === version) { fixtures.delete(selected); status.textContent = '화면을 불러오지 못했어요. 화면이나 경기 단계를 다시 선택해 주세요.'; } }
    }
    q('#layout-open').addEventListener('click', () => {
      draft = Object.fromEntries([...document.querySelectorAll('[data-sk="layout"]')].map(el => [el.dataset.ik, el.value]));
      dialog.showModal(); resize.observe(stage); preview();
    });
    device.addEventListener('change', preview); phase.addEventListener('change', preview);
    select.addEventListener('change', () => syncFields());
    pixels.forEach((p, i) => p.addEventListener('change', () => {
      if (!ready || !Number.isFinite(p.valueAsNumber)) return syncFields();
      const key = select.value, rect = elOf(key).getBoundingClientRect();
      move(key, rect, i ? 0 : p.valueAsNumber - rect.left, i ? p.valueAsNumber - rect.top : 0);
    }));
    function changeSize(commit) {
      if (ready && Number.isFinite(size.valueAsNumber) && (commit || size.validity.valid)) { draft[field(select.value, 'Scale')] = String(clamp(Math.round(size.valueAsNumber), 60, 160)); paint(commit ? undefined : size); }
      else if (commit) syncFields();
    }
    size.addEventListener('input', () => changeSize(false)); size.addEventListener('change', () => changeSize(true));
    const reset = key => { for (const a of axes) draft[field(key, a)] = '-1'; draft[field(key, 'Scale')] = '100'; };
    q('#layout-piece-reset').addEventListener('click', () => { reset(select.value); paint(); });
    q('#layout-reset').addEventListener('click', () => { keys.forEach(reset); paint(); status.textContent = '선택한 기기만 초기화했어요. 취소하면 이전 배치를 유지해요.'; });
    q('#layout-cancel').addEventListener('click', () => dialog.close());
    q('#layout-apply').addEventListener('click', () => {
      if (!ready) return;
      for (const [key, value] of Object.entries(draft)) {
        const el = document.getElementById('s-layout-' + key);
        if (el.value !== value) { el.value = value; el.dispatchEvent(new Event('input')); }
      }
      dialog.close();
    });
    dialog.addEventListener('close', () => { resize.disconnect(); version++; ready = false; draft = null; fixtures.clear(); frame.removeAttribute('src'); });
  }
  window.LayoutEditor = { mount };
})();
