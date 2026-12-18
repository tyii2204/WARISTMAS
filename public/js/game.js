/**
 * game.js — 2단계 클라이언트: 탑다운 맵 렌더링 + 이동 + 미니맵 + 조이스틱
 * ---------------------------------------------------------------
 * - 서버가 보내는 맵(game:world)을 받아 바닥을 한 장의 큰 그림으로 미리 그려 둡니다.
 * - 위치(game:snap)는 서버 기준. 내 캐릭터는 바로 반응하도록 화면에서 먼저 움직이고(예측) 서버 위치에 맞춰 보정합니다.
 * - 다른 사람은 약 120ms 늦게 보간해서 부드럽게 보입니다.
 * - 조작: WASD / 방향키, 모바일은 왼쪽 아래 조이스틱. M = 미니맵 크게.
 * - 나무 뒤에 들어가면 나무가 반투명해져 숨어도 보입니다. 풀숲 안에 있으면 내 캐릭터는 반투명, 다른 팀은 아예 안 보임.
 */
(function () {
  const T = 16;
  const G = {
    world: null, ground: null, mini: null, socket: null, getState: null,
    snaps: [], me: null, input: { x: 0, y: 0 }, keys: new Set(), joy: null,
    names: {}, colors: {}, speed: 80, zoom: 3, cam: { x: 0, y: 0 }, follow: null,
    flakes: [], lastSend: 0, sentX: 0, sentY: 0, anim: {}, running: false, snowmen: {}
  };
  const cv = document.getElementById('world');
  const ctx = cv.getContext('2d');
  const view = Art.mk(10, 10), vctx = view.getContext('2d');   // 원본 해상도 화면 (나중에 확대)

  // ---------------------------------------------------------- 연결
  function bind(socket, getState) {
    G.socket = socket; G.getState = getState;
    socket.on('game:world', onWorld);
    socket.on('game:snap', (s) => {
      G.snaps.push(s); if (G.snaps.length > 30) G.snaps.shift();
      G.snowmen = s.sm || {};
      const st = getState(); const meId = st.user && st.user.id;
      const mine = s.p.find(p => p[0] === meId);
      if (mine && G.me) {
        // 예측 위치와 서버 위치 차이가 크면 맞춤 (벽에 막혔거나 순간이동)
        const dx = mine[1] - G.me.x, dy = mine[2] - G.me.y, d = Math.hypot(dx, dy);
        if (d > 40) { G.me.x = mine[1]; G.me.y = mine[2]; }
        else if (d > 2) { G.me.x += dx * 0.25; G.me.y += dy * 0.25; }
        G.me.bush = !!mine[5];
      } else if (mine && !G.me) G.me = { x: mine[1], y: mine[2], dir: mine[3], bush: !!mine[5] };
    });
  }

  function onWorld(w) {
    G.world = w; G.colors = w.colors || {}; G.speed = w.speed || 80; G.me = null; G.snaps = [];
    G.solid = w.solid; G.bushMap = w.bush;
    G.ground = Art.renderGround(w);
    G.mini = buildMini(w);
    G.objects = w.objects.map(o => ({ ...o, wx: o.x * T, wy: o.y * T }));
    G.trees = G.objects.filter(o => o.t === 'tree' || o.t === 'bigtree' || o.t === 'cabin');
    // 화면 밖 오브젝트를 빨리 거르기 위한 행 인덱스
    G.rows = Array.from({ length: w.h }, () => []);
    G.objects.forEach(o => G.rows[Math.max(0, Math.min(w.h - 1, o.y))].push(o));
    if (!G.running) { G.running = true; requestAnimationFrame(frame); }
  }

  // ---------------------------------------------------------- 충돌 (서버와 같은 규칙)
  function solidPx(x, y) {
    const w = G.world, tx = Math.floor(x / T), ty = Math.floor(y / T);
    if (tx < 0 || ty < 0 || tx >= w.w || ty >= w.h) return true;
    return G.solid.charCodeAt(ty * w.w + tx) === 49;
  }
  const blocked = (x, y) => solidPx(x - 5, y - 3) || solidPx(x + 5, y - 3) || solidPx(x - 5, y) || solidPx(x + 5, y);

  // ---------------------------------------------------------- 입력
  const KEYMAP = { ArrowUp: [0, -1], KeyW: [0, -1], ArrowDown: [0, 1], KeyS: [0, 1], ArrowLeft: [-1, 0], KeyA: [-1, 0], ArrowRight: [1, 0], KeyD: [1, 0] };
  function active() { const st = G.getState && G.getState(); return st && st.screen === 'game' && G.world; }
  document.addEventListener('keydown', (e) => {
    if (!active() || document.activeElement.tagName === 'INPUT') return;
    if (KEYMAP[e.code]) { G.keys.add(e.code); e.preventDefault(); }
    if (e.code === 'KeyM') toggleBigMap();
    if (e.code === 'Tab') { e.preventDefault(); cycleFollow(); }
  });
  document.addEventListener('keyup', (e) => G.keys.delete(e.code));
  window.addEventListener('blur', () => G.keys.clear());

  function readInput() {
    let x = 0, y = 0;
    G.keys.forEach(k => { x += KEYMAP[k][0]; y += KEYMAP[k][1]; });
    if (G.joy && G.joy.active) { x = G.joy.x; y = G.joy.y; }
    const l = Math.hypot(x, y); if (l > 1) { x /= l; y /= l; }
    G.input.x = x; G.input.y = y;
    const now = performance.now();
    const changed = Math.abs(x - G.sentX) > 0.05 || Math.abs(y - G.sentY) > 0.05;
    if (G.socket && (changed || ((x || y) && now - G.lastSend > 250))) {
      G.socket.emit('game:input', { x: +x.toFixed(2), y: +y.toFixed(2) });
      G.sentX = x; G.sentY = y; G.lastSend = now;
    }
  }

  // 모바일 조이스틱
  const joyEl = document.getElementById('joystick'), knob = document.getElementById('joy-knob');
  if (joyEl) {
    const start = (e) => {
      const t = e.changedTouches ? e.changedTouches[0] : e; const r = joyEl.getBoundingClientRect();
      G.joy = { active: true, id: t.identifier, cx: r.left + r.width / 2, cy: r.top + r.height / 2, r: r.width / 2, x: 0, y: 0 };
      moveJ(e); e.preventDefault();
    };
    const moveJ = (e) => {
      if (!G.joy || !G.joy.active) return;
      const list = e.changedTouches ? [...e.changedTouches] : [e];
      const t = list.find(t => t.identifier === G.joy.id) || (e.changedTouches ? null : e); if (!t) return;
      let dx = t.clientX - G.joy.cx, dy = t.clientY - G.joy.cy; const d = Math.hypot(dx, dy), m = G.joy.r * 0.8;
      if (d > m) { dx = dx / d * m; dy = dy / d * m; }
      G.joy.x = Math.abs(dx) < 6 ? 0 : dx / m; G.joy.y = Math.abs(dy) < 6 ? 0 : dy / m;
      knob.style.transform = `translate(${dx}px, ${dy}px)`; e.preventDefault();
    };
    const end = () => { if (G.joy) G.joy.active = false; G.joy = null; knob.style.transform = ''; };
    joyEl.addEventListener('touchstart', start, { passive: false });
    window.addEventListener('touchmove', moveJ, { passive: false });
    window.addEventListener('touchend', end); window.addEventListener('touchcancel', end);
    joyEl.addEventListener('mousedown', start); window.addEventListener('mousemove', moveJ); window.addEventListener('mouseup', end);
  }

  // ---------------------------------------------------------- 미니맵
  function buildMini(w) {
    const c = Art.mk(w.w, w.h), x = c.getContext('2d'), img = x.createImageData(w.w, w.h);
    const col = { s: [236, 243, 251], g: [205, 222, 214], d: [196, 208, 228], i: [140, 196, 230], p: [150, 158, 180], b: [255, 255, 255] };
    for (let i = 0; i < w.w * w.h; i++) {
      let c3 = col[w.ground[i]] || col.s;
      if (w.bush[i] === '1') c3 = [96, 160, 110];
      if (w.solid[i] === '1') c3 = [52, 108, 86];
      img.data.set([...c3, 255], i * 4);
    }
    x.putImageData(img, 0, 0);
    w.objects.forEach(o => { if (o.t === 'cabin') { x.fillStyle = o.color; x.fillRect(o.x - 1, o.y - 2, 6, 4); } });
    return c;
  }
  const mm = document.getElementById('minimap-cv'), mmc = mm ? mm.getContext('2d') : null;
  function drawMini(people) {
    if (!mmc || !G.mini) return;
    const box = document.getElementById('hud-minimap'), big = box.classList.contains('big');
    const w = G.world, W = box.clientWidth, Hh = box.clientHeight;
    if (mm.width !== W * 2 || mm.height !== Hh * 2) { mm.width = W * 2; mm.height = Hh * 2; }
    const s = Math.min(mm.width / w.w, mm.height / w.h);
    const ox = (mm.width - w.w * s) / 2, oy = (mm.height - w.h * s) / 2;
    mmc.imageSmoothingEnabled = false;
    mmc.fillStyle = '#0d1630'; mmc.fillRect(0, 0, mm.width, mm.height);
    mmc.drawImage(G.mini, ox, oy, w.w * s, w.h * s);
    // 기지 이름 + 눈사람 HP
    w.bases.forEach(b => {
      const x = ox + b.x * s, y = oy + b.y * s;
      mmc.fillStyle = b.color; mmc.strokeStyle = '#1b1530'; mmc.lineWidth = 2;
      mmc.beginPath(); mmc.rect(x - 7, y - 7, 14, 12); mmc.fill(); mmc.stroke();
      if (big) { mmc.font = 'bold 22px sans-serif'; mmc.textAlign = 'center'; mmc.fillStyle = '#fff'; mmc.strokeText(b.name || '', x, y - 14); mmc.fillText(b.name || '', x, y - 14); }
    });
    // 화면 범위
    mmc.strokeStyle = 'rgba(255,255,255,.8)'; mmc.lineWidth = 2;
    mmc.strokeRect(ox + G.cam.x / T * s, oy + G.cam.y / T * s, view.width / T * s, view.height / T * s);
    people.forEach(p => {
      const x = ox + p.x / T * s, y = oy + p.y / T * s, me = p.me;
      mmc.fillStyle = p.color; mmc.strokeStyle = me ? '#fff' : '#1b1530'; mmc.lineWidth = me ? 3 : 2;
      mmc.beginPath(); mmc.arc(x, y, me ? 6 : 5, 0, 7); mmc.fill(); mmc.stroke();
    });
  }
  function toggleBigMap() { const b = document.getElementById('hud-minimap'); b.classList.toggle('big'); }
  const mmBox = document.getElementById('hud-minimap'); if (mmBox) mmBox.addEventListener('click', toggleBigMap);

  function cycleFollow() {
    const st = G.getState(); if (st.role !== 'spectator') return;
    const ids = st.room.players.map(p => p.userId); if (!ids.length) return;
    const i = ids.indexOf(G.follow); G.follow = ids[(i + 1) % ids.length];
  }

  // ---------------------------------------------------------- 보간
  function interpolated() {
    const rt = Date.now() - 140, s = G.snaps;
    if (!s.length) return [];
    let a = s[0], b = s[s.length - 1];
    for (let i = s.length - 1; i > 0; i--) if (s[i - 1].t <= rt) { a = s[i - 1]; b = s[i]; break; }
    const k = b.t === a.t ? 1 : Math.max(0, Math.min(1, (rt - a.t) / (b.t - a.t)));
    const amap = new Map(a.p.map(p => [p[0], p]));
    return b.p.map(pb => {
      const pa = amap.get(pb[0]) || pb;
      return { id: pb[0], x: pa[1] + (pb[1] - pa[1]) * k, y: pa[2] + (pb[2] - pa[2]) * k, dir: pb[3], moving: !!pb[4], bush: !!pb[5] };
    });
  }

  // ---------------------------------------------------------- 그리기
  function resize() {
    const dpr = 1, W = window.innerWidth, Hh = window.innerHeight;
    cv.width = W * dpr; cv.height = Hh * dpr;
    // 화면에 가로 약 420px(=타일 26칸) 정도 보이도록 정수 배율
    G.zoom = Math.max(2, Math.round(Math.min(W / 420, Hh / 250)));
    view.width = Math.ceil(W / G.zoom); view.height = Math.ceil(Hh / G.zoom);
  }
  window.addEventListener('resize', resize); resize();

  function newFlake(any) { return { x: Math.random() * view.width, y: any ? Math.random() * view.height : -3, v: 10 + Math.random() * 18, s: Math.random() < 0.2 ? 2 : 1, ph: Math.random() * 6 }; }

  let last = performance.now();
  function frame(now) {
    requestAnimationFrame(frame);
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    if (!active()) return;
    const st = G.getState(), meId = st.user && st.user.id, isSpec = st.role === 'spectator';
    const phase = st.room && st.room.game && st.room.game.phase;
    const canMove = !isSpec && (phase === 'gather' || phase === 'prepare' || phase === 'battle');
    if (!isSpec) readInput();

    // 내 캐릭터 예측 이동
    if (G.me && canMove && (G.input.x || G.input.y)) {
      const vx = G.input.x * G.speed * dt, vy = G.input.y * G.speed * dt;
      if (!blocked(G.me.x + vx, G.me.y)) G.me.x += vx;
      if (!blocked(G.me.x, G.me.y + vy)) G.me.y += vy;
      G.me.dir = Math.abs(G.input.x) > Math.abs(G.input.y) ? (G.input.x < 0 ? 2 : 3) : (G.input.y < 0 ? 1 : 0);
      G.me.moving = true;
    } else if (G.me) G.me.moving = false;

    const people = interpolated();
    const nameOf = {}, hatOf = {};
    (st.room ? st.room.players : []).forEach(p => { nameOf[p.userId] = p.username; });
    people.forEach(p => { if (p.id === meId && G.me) Object.assign(p, { x: G.me.x, y: G.me.y, dir: G.me.dir, moving: G.me.moving, me: true }); p.color = G.colors[p.id] || '#ccc'; p.name = nameOf[p.id] || '?'; });
    if (!isSpec && G.me && !people.some(p => p.me)) people.push({ id: meId, x: G.me.x, y: G.me.y, dir: G.me.dir, moving: G.me.moving, me: true, color: G.colors[meId] || '#ccc', name: nameOf[meId] });

    // 카메라
    let target = people.find(p => p.me);
    if (isSpec) { target = people.find(p => p.id === G.follow) || people[0]; if (target) G.follow = target.id; }
    const w = G.world, VW = view.width, VH = view.height;
    if (target) {
      const tx = target.x - VW / 2, ty = target.y - 12 - VH / 2;
      G.cam.x += (tx - G.cam.x) * Math.min(1, dt * 10); G.cam.y += (ty - G.cam.y) * Math.min(1, dt * 10);
    }
    G.cam.x = Math.max(0, Math.min(w.w * T - VW, G.cam.x)); G.cam.y = Math.max(0, Math.min(w.h * T - VH, G.cam.y));
    const cx = Math.round(G.cam.x), cy = Math.round(G.cam.y);

    // 바닥
    vctx.imageSmoothingEnabled = false;
    vctx.fillStyle = '#dbe6f3'; vctx.fillRect(0, 0, VW, VH);
    vctx.drawImage(G.ground, cx, cy, VW, VH, 0, 0, VW, VH);

    // 화면 안 오브젝트 + 사람을 y 순서로
    const t = now / 1000;
    const r0 = Math.max(0, Math.floor(cy / T) - 2), r1 = Math.min(w.h - 1, Math.floor((cy + VH) / T) + 6);
    const draw = [];
    for (let r = r0; r <= r1; r++) for (const o of G.rows[r]) {
      if (o.wx < cx - 80 || o.wx > cx + VW + 40) continue;
      if (o.t === 'snowman') o.melt = 1 - (G.snowmen[o.team] ?? 100) / 100;
      const foot = (o.t === 'cabin' || o.t === 'bigtree') ? 32 : T;
      draw.push({ y: o.wy + foot - (o.t === 'tuft' ? 16 : 0) - (o.t === 'bush' ? 2 : 0), o });
    }
    const ppl = people.filter(p => p.x > cx - 20 && p.x < cx + VW + 20 && p.y > cy - 10 && p.y < cy + VH + 40);
    ppl.forEach(p => draw.push({ y: p.y, p }));
    draw.sort((a, b) => a.y - b.y);

    // 나무 뒤에 있는 사람 → 그 나무를 반투명하게
    const behind = new Set();
    ppl.forEach(p => {
      for (const o of draw) {
        if (!o.o || (o.o.t !== 'tree' && o.o.t !== 'bigtree' && o.o.t !== 'cabin')) continue;
        const sp = Art.objectSprite(o.o, t); const x0 = o.o.wx + sp.dx - cx, y0 = o.o.wy + sp.dy - cy;
        const px = p.x - cx, py = p.y - cy;
        if (p.y < o.y && px > x0 + 2 && px < x0 + sp.img.width - 2 && py - 10 > y0 && py - 20 < y0 + sp.img.height - 8) behind.add(o.o);
      }
    });

    for (const d of draw) {
      if (d.o) {
        const o = d.o, sp = Art.objectSprite(o, t); if (!sp) continue;
        const x = o.wx + sp.dx - cx, y = o.wy + sp.dy - cy;
        if (sp.shadow) Art.shadowBlob(vctx, x + sp.shadow[0], y + sp.shadow[1], sp.shadow[2], sp.shadow[3]);
        if (behind.has(o)) { vctx.globalAlpha = 0.45; vctx.drawImage(sp.img, x, y); vctx.globalAlpha = 1; }
        else vctx.drawImage(sp.img, x, y);
        if (o.t === 'lamp') { // 불빛
          vctx.globalAlpha = 0.16 + Math.sin(t * 3 + o.x) * 0.03; vctx.fillStyle = '#ffd66b';
          vctx.beginPath(); vctx.arc(x + 8, y + 5, 14, 0, 7); vctx.fill(); vctx.globalAlpha = 1;
        }
        if (o.t === 'cabin') smoke(x + 54, y, t, o.x);
        if (o.t === 'snowman') hpBar(x + 10, y - 4, (G.snowmen[o.team] ?? 100) / 100, o.color);
      } else {
        const p = d.p;
        const a = G.anim[p.id] || (G.anim[p.id] = { f: 0, acc: 0 });
        if (p.moving) { a.acc += dt; if (a.acc > 0.14) { a.acc = 0; a.f = (a.f + 1) % 4; } } else a.f = 0;
        const alpha = p.bush ? 0.5 : 1;
        Art.drawCharacter(vctx, p.x - cx, p.y - cy, p.color, p.dir, a.f, alpha);
        if (p.bush) bushOverlay(p.x - cx, p.y - cy);
      }
    }
    // 이름표 (맨 위에)
    vctx.font = '6px "Galmuri11", sans-serif'; vctx.textAlign = 'center';
    ppl.forEach(p => {
      const x = Math.round(p.x - cx), y = Math.round(p.y - cy - 30);
      const tw = Math.ceil(vctx.measureText(p.name).width) + 6;
      vctx.fillStyle = 'rgba(20,16,40,.6)'; vctx.fillRect(x - tw / 2, y - 6, tw, 8);
      vctx.fillStyle = p.me ? '#ffe37a' : '#ffffff'; vctx.fillText(p.name, x, y);
      vctx.fillStyle = p.color; vctx.fillRect(x - tw / 2, y + 1, tw, 1);
    });

    // 눈 내림 + 은은한 겨울 색조
    const need = Math.round(VW * VH / 900);
    while (G.flakes.length < need) G.flakes.push(newFlake(true));
    if (G.flakes.length > need) G.flakes.length = need;
    vctx.fillStyle = '#ffffff';
    G.flakes.forEach(f => {
      f.y += f.v * dt; f.x += (Math.sin(t + f.ph) * 6 - 3) * dt;
      if (f.y > VH) Object.assign(f, newFlake(false)); if (f.x < 0) f.x += VW; if (f.x > VW) f.x -= VW;
      vctx.globalAlpha = f.s === 2 ? 0.95 : 0.75; vctx.fillRect(Math.round(f.x), Math.round(f.y), f.s, f.s);
    });
    vctx.globalAlpha = 1;
    const vg = vctx.createRadialGradient(VW / 2, VH / 2, Math.min(VW, VH) * 0.35, VW / 2, VH / 2, Math.max(VW, VH) * 0.75);
    vg.addColorStop(0, 'rgba(40,50,110,0)'); vg.addColorStop(1, 'rgba(30,36,90,.28)');
    vctx.fillStyle = vg; vctx.fillRect(0, 0, VW, VH);

    // 확대해서 실제 화면에
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(view, 0, 0, VW * G.zoom, VH * G.zoom);
    drawMini(people);
  }

  function smoke(x, y, t, seed) {
    for (let k = 0; k < 4; k++) {
      const ph = (t * 0.6 + k * 0.25 + seed * 0.13) % 1;
      const sx = x + Math.sin(ph * 5 + seed) * 3 + ph * 6, sy = y - ph * 22, r = 1 + ph * 3;
      vctx.globalAlpha = 0.55 * (1 - ph); vctx.fillStyle = '#e8eef8';
      vctx.fillRect(Math.round(sx - r), Math.round(sy - r), Math.round(r * 2), Math.round(r * 2));
    }
    vctx.globalAlpha = 1;
  }
  function hpBar(x, y, f, color) {
    const w = 20; x = Math.round(x - w / 2); y = Math.round(y);
    vctx.fillStyle = '#1b1530'; vctx.fillRect(x - 1, y - 1, w + 2, 5);
    vctx.fillStyle = '#3a3550'; vctx.fillRect(x, y, w, 3);
    vctx.fillStyle = f > 0.5 ? '#7ad8ff' : f > 0.25 ? '#ffd166' : '#ff6b6b'; vctx.fillRect(x, y, Math.round(w * f), 3);
    vctx.fillStyle = 'rgba(255,255,255,.5)'; vctx.fillRect(x, y, Math.round(w * f), 1);
    vctx.fillStyle = color; vctx.fillRect(x - 1, y + 4, 3, 1);
  }
  function bushOverlay(x, y) {
    // 풀숲 잎이 캐릭터 아래쪽을 가림
    const img = Art.bush(0); vctx.drawImage(img, 0, 8, 18, 10, Math.round(x - 9), Math.round(y - 8), 18, 10);
  }

  window.WGame = { bind, onWorld, G, toggleBigMap };
})();
