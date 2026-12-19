(function () {
  const { pieces, place } = HudLayout;
  const axes = ['X', 'Y'];
  const devices = { desktop: [1120, 650], touch: [800, 420] };
  const keys = Object.keys(pieces);
  let template, winter, ground;
  const selector = [...Object.values(pieces).map(([, sel]) => sel), '#world', '#joystick', '#btn-battle-shop', '#btn-game-leave'].join(',');
  async function loadTemplate() {
    if (template) return template;
    const response = await fetch('/');
    if (!response.ok) throw new Error('preview');
    const html = new DOMParser().parseFromString(await response.text(), 'text/html');
    const game = html.querySelector('#screen-game');
    if (!game) throw new Error('preview');
    template = [...game.children].filter(el => el.matches(selector)).map(el => el.outerHTML).join('');
    return template;
  }

  function populate(doc, width, height) {
    const q = s => doc.querySelector(s);
    const teamColors = ['#ff766a', '#6dceff'];
    const names = ['예시 붉은 팀', '예시 푸른 팀'];
    q('#hud-phase').textContent = '전투'; q('#hud-timer').textContent = '02:18'; q('#hud-gold b').textContent = '340';
    q('#hud-team').innerHTML = '<span class="ht-row"><span class="ht-dot" style="background:#ff766a"></span>예시 팀원<b class="ht-hp">83</b></span><span class="ht-bar"><i style="width:83%"></i></span>';
    q('#game-emotes summary').prepend(Object.assign(doc.createElement('img'), { src: Art.emoteSprite('❤️').toDataURL(), alt: '', width: 28, height: 28 }));
    q('#hud-snow').innerHTML = names.map((label, i) => `<div class="sn-team ${i ? '' : 'mine'}"><div class="sn-name"><i style="background:${teamColors[i]}"></i>${label}<b>HP ${i ? 71 : 86}%</b></div><div class="sn-bar"><i style="width:${i ? 71 : 86}%;background:${teamColors[i]}"></i></div><div class="sn-tally"><b>${i ? 240 : 410}점</b><span>금고 ${i ? 210 : 530}G</span></div></div>`).join('');
    q('#battle-notices').innerHTML = '<div>예시 · 전투가 시작됐어요!</div>';
    q('#kill-feed').innerHTML = '<div class="mine">예시 · 붉은 팀 → <em>푸른 팀</em></div>';
    q('#snow-damage').innerHTML = '<b>예시 · 눈사람 피해</b><progress aria-label="예시 눈사람 체력" value="86" max="100"></progress>';
    q('#game-chat-log').innerHTML = '<div><b>예시 팀원</b> · 본부로 모여요!</div>';
    q('#me-sta-fill').style.width = '100%'; q('#me-hp-fill').style.width = '83%'; q('#me-hp-num').textContent = '83';
    q('#trap-ico').style.backgroundImage = `url(${Art.trapIcon('trap_mine').toDataURL()})`;
    q('#bag-ico').style.backgroundImage = `url(${Art.bagIcon().toDataURL()})`;
    const ids = ['basic', 'stone', 'ice', 'firework', 'magma', 'frost', 'trap_ice', 'trap_hole', 'trap_mine'];
    ids.forEach((id, i) => {
      const btn = doc.createElement('button'); btn.type = 'button'; btn.className = `slot ${i === 0 ? 'sel' : ''}`;
      btn.dataset.i = i + 1;
      const image = doc.createElement('img'); image.alt = ''; image.width = image.height = 32;
      image.src = (i < 6 ? Art.ballIcon(id) : Art.trapIcon(id)).toDataURL(); btn.append(image);
      const k = doc.createElement('kbd'); k.textContent = i + 1; btn.append(k); q('#bag-slot').before(btn);
    });
    for (const id of ['hud-snow', 'snow-damage', 'btn-ult', 'btn-tackle', 'btn-trap', 'btn-battle-shop', 'me-hp']) q('#' + id).classList.remove('hidden');
    if (!winter) {
      winter = WorldGen.generate(20251225, teamColors.map((color, i) => ({ id: 'demo' + i, color, name: names[i] })), WorldGen.winterSize(2));
      ground = Art.renderGround(winter);
    }
    const vw = Math.ceil(width / 2), vh = Math.ceil(height / 2);
    const map = Art.mk(winter.w * 3, winter.h * 3), mc = map.getContext('2d'), w = Art.mk(vw, vh), ctx = w.getContext('2d');
    mc.imageSmoothingEnabled = false; mc.drawImage(ground, 0, 0, map.width, map.height);
    for (const b of winter.bases) { mc.fillStyle = b.color; mc.fillRect(b.x * 3 - 3, b.y * 3 - 3, 7, 7); }
    const home = winter.bases[0];
    const x = Math.max(0, Math.min(ground.width - vw, home.x * 16 - vw / 2)), y = Math.max(0, Math.min(ground.height - vh, (home.y + 5) * 16 - vh / 2));
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(ground, x, y, vw, vh, 0, 0, vw, vh);
    for (const o of [...winter.objects].sort((a, b) => a.y - b.y)) {
      if (o.x * 16 < x - 180 || o.x * 16 > x + vw + 80 || o.y * 16 < y - 90 || o.y * 16 > y + vh + 130) continue;
      if (o.hq && !['hqroof', 'hqfront', 'hqback', 'hqside'].includes(o.t)) continue;
      const sp = Art.objectSprite(o, 0); if (!sp) continue;
      ctx.drawImage(sp.img, o.x * 16 + sp.dx - x, o.y * 16 + sp.dy - y);
    }
    Art.drawCharacter(ctx, home.x * 16 + 8 - x, (home.y + 5) * 16 - y, teamColors[0], 0, 0);
    for (const [id, canvas] of [['world', w], ['minimap-cv', map]]) {
      const image = doc.createElement('img'); image.id = id; image.alt = '';
      image.width = canvas.width; image.height = canvas.height; image.src = canvas.toDataURL(); q('#' + id).replaceWith(image);
    }
  }

  function mount(root) {
    if (!root) return;
    root.innerHTML = `<button type="button" class="btn btn-glass" id="layout-open">경기 화면 배치 편집</button>
      <dialog id="layout-dialog" aria-labelledby="layout-title" aria-describedby="layout-guide">
        <header><div><h2 id="layout-title">경기 화면 배치 편집</h2><p id="layout-guide">요소를 끌어 옮겨요. 키보드로는 요소에 초점을 맞추고 방향키를 눌러요.</p></div>
          <label>미리 볼 화면 <select id="layout-device"><option value="desktop">데스크톱</option><option value="touch">터치 · 가로</option></select></label></header>
        <div class="layout-stage"><iframe title="배치 편집용 예시 경기 화면" sandbox="allow-same-origin" id="layout-preview"></iframe></div>
        <footer><p id="layout-status" role="status">이 화면은 예시예요.</p><div><button type="button" class="btn btn-glass" id="layout-reset">기본 배치로 초기화</button> <button type="button" class="btn btn-glass" id="layout-cancel">취소</button> <button type="button" class="btn btn-primary" id="layout-apply">배치 적용</button></div></footer>
      </dialog>`;
    const q = s => root.querySelector(s), dialog = q('#layout-dialog'), frame = q('#layout-preview'), stage = q('.layout-stage'), device = q('#layout-device'), status = q('#layout-status');
    let draft, drag, version = 0, rendered = '';
    const formInput = key => document.getElementById('s-layout-' + key);
    const field = (key, a) => `${device.value}_${key}${a}`;
    const paint = (key, el) => place(el, draft[field(key, 'X')], draft[field(key, 'Y')]);
    const scale = () => {
      if (!dialog.open) return;
      const [w, h] = devices[device.value], k = Math.min(stage.clientWidth / w, stage.clientHeight / h);
      frame.style.width = `${w}px`; frame.style.height = `${h}px`; frame.style.transform = `translate(-50%, -50%) scale(${k})`;
    };
    const resize = new ResizeObserver(scale);
    function move(key, el, r, dx, dy, initial) {
      const [w, h] = devices[device.value];
      for (const [i, a] of axes.entries()) {
        const delta = i ? dy : dx;
        if (!delta) { if (initial) draft[field(key, a)] = initial[i]; continue; }
        const n = i ? (r.top + delta) / Math.max(1, h - r.height) : (r.left + delta) / Math.max(1, w - r.width);
        draft[field(key, a)] = String(Math.round(Math.max(0, Math.min(1, n)) * 100));
      }
      paint(key, el);
    }
    async function preview() {
      const req = ++version, selected = device.value;
      drag = null; rendered = '';
      status.textContent = '예시 경기 화면을 불러오는 중…';
      q('#layout-reset').disabled = q('#layout-apply').disabled = true;
      scale();
      try {
        const markup = await loadTemplate();
        if (req !== version || !dialog.open) return;
        frame.srcdoc = `<!doctype html><html lang="ko"><head><meta charset="utf-8"><link rel="stylesheet" href="/css/style.css?v=settlement1"><style>
          body{background:#1a2e45} .layout-sample .joystick{display:block} #screen-game.active{animation:none}
          #minimap-cv{width:100%;height:100%;display:block;image-rendering:pixelated}
          #hud-toolbar img{image-rendering:pixelated;max-width:100%;height:auto}
          #screen-game .layout-piece{outline:1px dashed #fff9;outline-offset:3px;pointer-events:auto;cursor:grab;touch-action:none;user-select:none}
          #screen-game .layout-piece:hover,#screen-game .layout-piece:focus-visible{outline:2px solid #ffdc81;z-index:12}
          #screen-game .layout-piece[data-dragging]{outline:3px solid #ffdc81;cursor:grabbing;z-index:20}
          #screen-game .layout-piece > *{pointer-events:none} #screen-game .kill-feed div{animation:none}
          </style></head><body data-phase="battle" class="${selected === 'touch' ? 'layout-sample' : ''}" data-layout-version="${req}"><section class="screen active ${selected === 'touch' ? 'hud-touch' : ''}" id="screen-game">${markup}</section></body></html>`;
      } catch { if (req === version) status.textContent = '화면을 불러오지 못했어요. 닫았다가 다시 열어 주세요.'; }
    }
    frame.addEventListener('load', () => {
      const doc = frame.contentDocument;
      if (!dialog.open || doc.body?.dataset.layoutVersion !== String(version)) return;
      populate(doc, ...devices[device.value]);
      const game = doc.querySelector('#screen-game');
      for (const el of game.querySelectorAll('button, input, summary')) el.tabIndex = -1;
      for (const [key, [label, selector]] of Object.entries(pieces)) {
        const el = game.querySelector(selector);
        for (const child of el.children) child.inert = true;
        el.tabIndex = 0; el.role = 'group'; el.setAttribute('aria-label', `${label} 위치 조정`); el.classList.add('layout-piece'); el.dataset.layoutPiece = key;
        paint(key, el);
        el.addEventListener('pointerdown', e => {
          if (e.button !== 0) return;
          e.preventDefault(); el.focus({ preventScroll: true }); el.setPointerCapture(e.pointerId);
          drag = { id: e.pointerId, x: e.clientX, y: e.clientY, r: el.getBoundingClientRect(), initial: axes.map(a => draft[field(key, a)]) }; el.dataset.dragging = '';
        });
        el.addEventListener('pointermove', e => { if (drag?.id === e.pointerId && el.hasPointerCapture(e.pointerId)) move(key, el, drag.r, e.clientX - drag.x, e.clientY - drag.y, drag.initial); });
        el.addEventListener('lostpointercapture', () => { drag = null; delete el.dataset.dragging; });
        el.addEventListener('keydown', e => {
          const d = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] }[e.key];
          if (!d) return;
          e.preventDefault(); move(key, el, el.getBoundingClientRect(), d[0] * 12, d[1] * 12);
        });
      }
      doc.addEventListener('keydown', e => { if (e.key === 'Escape') { e.preventDefault(); dialog.close(); } });
      doc.addEventListener('click', e => e.preventDefault());
      status.textContent = '예시 화면이에요. 배치 적용 후 아래 저장을 누르면 새 방부터 반영돼요.';
      rendered = device.value; q('#layout-reset').disabled = q('#layout-apply').disabled = false;
    });
    q('#layout-open').addEventListener('click', () => {
      draft = Object.fromEntries([...document.querySelectorAll('[data-sk="layout"]')].map(el => [el.dataset.ik, el.value]));
      dialog.showModal(); resize.observe(stage); preview();
    });
    device.addEventListener('change', preview);
    q('#layout-reset').addEventListener('click', () => {
      if (!rendered) return;
      for (const key of keys) {
        for (const a of axes) draft[field(key, a)] = '-1';
        paint(key, frame.contentDocument.querySelector(pieces[key][1]));
      }
      status.textContent = `${device.value === 'touch' ? '터치' : '데스크톱'}만 기본 배치로 돌렸어요. 취소하면 변경되지 않아요.`;
    });
    q('#layout-cancel').addEventListener('click', () => dialog.close());
    q('#layout-apply').addEventListener('click', () => {
      for (const [key, value] of Object.entries(draft)) {
        const el = formInput(key);
        if (el.value !== value) { el.value = value; el.dispatchEvent(new Event('input')); }
      }
      dialog.close();
    });
    dialog.addEventListener('close', () => { resize.disconnect(); version++; rendered = ''; draft = null; frame.removeAttribute('srcdoc'); });
  }
  window.LayoutEditor = { mount };
})();
