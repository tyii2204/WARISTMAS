/**
 * scene.js — 메인/로비 배경: 탑다운 겨울 마을을 천천히 비행하듯 보여줍니다.
 * 게임 맵과 같은 생성기 + 같은 도트 그림을 씁니다. 눈이 내리고, 마을 사람들이 돌아다닙니다.
 */
(function () {
  const cv = document.getElementById('bg');
  // 서버가 다시 켜지는 중이라 그림 파일을 못 받았으면 배경만 건너뛴다(게임·어드민은 그대로 동작).
  if (!cv || typeof WorldGen === 'undefined' || typeof Art === 'undefined') return;
  const ctx = cv.getContext('2d');
  const T = 16;
  const COLORS = ['#f5c542', '#43b35a', '#3d7ff0', '#e5483f'];
  const world = WorldGen.generate(20251225, COLORS.map((c, i) => ({ id: 'b' + i, color: c })), { w: 96, h: 72 });
  const ground = Art.renderGround(world);
  const rows = Array.from({ length: world.h }, () => []);
  world.objects.forEach(o => rows[o.y].push({ ...o, wx: o.x * T, wy: o.y * T }));
  const view = Art.mk(10, 10), v = view.getContext('2d');
  let zoom = 3, flakes = [];
  const blocked = (x, y) => { const tx = Math.floor(x / T), ty = Math.floor(y / T); return tx < 3 || ty < 3 || tx >= world.w - 3 || ty >= world.h - 3 || world.solid[ty * world.w + tx] === '1'; };
  // 돌아다니는 주민
  const walkers = Array.from({ length: 14 }, (_, i) => {
    const b = world.bases[i % world.bases.length];
    return { x: (b.x + (i % 3) - 1) * T + 8, y: (b.y + 4) * T + 8, dir: 0, t: 0, f: 0, color: COLORS[i % 4], vx: 0, vy: 0 };
  });

  function resize() {
    cv.width = window.innerWidth; cv.height = window.innerHeight;
    zoom = Math.max(2, Math.round(Math.min(cv.width / 400, cv.height / 240)));
    view.width = Math.ceil(cv.width / zoom); view.height = Math.ceil(cv.height / zoom);
    flakes = Array.from({ length: Math.round(view.width * view.height / 700) }, () => fl(true));
  }
  const fl = (any) => ({ x: Math.random() * view.width, y: any ? Math.random() * view.height : -2, v: 8 + Math.random() * 16, s: Math.random() < 0.2 ? 2 : 1, ph: Math.random() * 6 });

  let last = performance.now();
  function frame(now) {
    requestAnimationFrame(frame);
    const sg = document.getElementById('screen-game'); if (sg && sg.classList.contains('active')) return;
    const dt = Math.min(0.05, (now - last) / 1000); last = now; const t = now / 1000;
    const VW = view.width, VH = view.height;
    // 맵 위를 천천히 원을 그리며 이동
    const cx = Math.round((world.w * T - VW) / 2 + Math.cos(t * 0.03) * (world.w * T - VW) * 0.42);
    const cy = Math.round((world.h * T - VH) / 2 + Math.sin(t * 0.045) * (world.h * T - VH) * 0.42);
    v.imageSmoothingEnabled = false;
    v.drawImage(ground, cx, cy, VW, VH, 0, 0, VW, VH);
    walkers.forEach(w => {
      w.t -= dt;
      if (w.t <= 0) { const a = Math.floor(Math.random() * 5); const d = [[0, 1], [0, -1], [-1, 0], [1, 0], [0, 0]][a]; w.vx = d[0]; w.vy = d[1]; w.dir = a < 4 ? a : w.dir; w.t = 1 + Math.random() * 2.5; }
      const nx = w.x + w.vx * 30 * dt, ny = w.y + w.vy * 30 * dt;
      if (!blocked(nx, ny)) { w.x = nx; w.y = ny; } else w.t = 0;
      if (w.vx || w.vy) { w.fa = (w.fa || 0) + dt; if (w.fa > 0.15) { w.fa = 0; w.f = (w.f + 1) % 4; } } else w.f = 0;
    });
    const list = [];
    const r0 = Math.max(0, Math.floor(cy / T) - 2), r1 = Math.min(world.h - 1, Math.floor((cy + VH) / T) + 6);
    for (let r = r0; r <= r1; r++) for (const o of rows[r]) if (o.wx > cx - 80 && o.wx < cx + VW + 40) list.push({ y: o.wy + ((o.t === 'cabin' || o.t === 'bigtree') ? 32 : 16) - (o.t === 'tuft' ? 16 : 0), o });
    walkers.forEach(w => list.push({ y: w.y, w }));
    list.sort((a, b) => a.y - b.y);
    for (const d of list) {
      if (d.o) {
        const sp = Art.objectSprite(d.o, t); if (!sp) continue;
        const x = d.o.wx + sp.dx - cx, y = d.o.wy + sp.dy - cy;
        if (sp.shadow) Art.shadowBlob(v, x + sp.shadow[0], y + sp.shadow[1], sp.shadow[2], sp.shadow[3]);
        v.drawImage(sp.img, x, y);
        if (d.o.t === 'lamp') { v.globalAlpha = 0.16; v.fillStyle = '#ffd66b'; v.beginPath(); v.arc(x + 8, y + 5, 14, 0, 7); v.fill(); v.globalAlpha = 1; }
      } else Art.drawCharacter(v, d.w.x - cx, d.w.y - cy, d.w.color, d.w.dir, d.w.f);
    }
    v.fillStyle = '#fff';
    flakes.forEach(f => { f.y += f.v * dt; f.x += Math.sin(t + f.ph) * 5 * dt; if (f.y > VH) Object.assign(f, fl(false)); v.globalAlpha = f.s === 2 ? 0.95 : 0.7; v.fillRect(Math.round(f.x), Math.round(f.y), f.s, f.s); });
    v.globalAlpha = 1;
    // 메뉴 글씨가 잘 보이도록 살짝 어둡게
    v.fillStyle = 'rgba(14,20,52,.30)'; v.fillRect(0, 0, VW, VH);
    if (!view.width || !view.height || !cv.width || !cv.height) return;   // 창 크기가 0일 때
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(view, 0, 0, VW * zoom, VH * zoom);
  }
  window.addEventListener('resize', resize); resize();
  requestAnimationFrame(frame);
})();
