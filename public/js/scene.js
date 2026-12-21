/**
 * scene.js — 메인/로비 배경: 탑다운 겨울 마을을 천천히 비행하듯 보여줍니다.
 * 게임 맵과 같은 생성기 + 같은 도트 그림을 씁니다. 눈이 내리고, 마을 사람들이 돌아다닙니다.
 */
(function () {
  const cv = document.getElementById('bg');
  // 서버가 다시 켜지는 중이라 그림 파일을 못 받았으면 배경만 건너뛴다(게임·어드민은 그대로 동작).
  if (!cv || typeof WorldGen === 'undefined' || typeof Art === 'undefined' || window !== parent && new URLSearchParams(location.search).has('hud-preview')) return;
  const ctx = cv.getContext('2d');
  const snow = document.getElementById('bg-snow'), snowCtx = snow.getContext('2d');
  const T = 16;
  const COLORS = ['#f5c542', '#43b35a', '#3d7ff0', '#e5483f'];
  const world = WorldGen.generate(20251225, COLORS.slice(0, 2).map((c, i) => ({ id: 'b' + i, color: c })), { ...WorldGen.winterSize(2), scene: 'plaza' });
  const ground = Art.renderGround(world);
  const rows = Array.from({ length: world.h }, () => []);
  world.objects.forEach(o => rows[o.y].push({ ...o, wx: o.x * T, wy: o.y * T }));
  const view = Art.mk(10, 10), v = view.getContext('2d');
  const floor = Art.mk(10, 10), fc = floor.getContext('2d'), shadows = Art.mk(10, 10), sc = shadows.getContext('2d');
  const light = window.WinterLight;
  const sun = { x: .92, y: .48, dusk: .61, elevation: .55 };
  let shader, materials, dirty = true;
  let zoom = 3, flakes = [];
  const blocked = (x, y) => WorldGen.feetBlocked(world, x, y);
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const gameScreen = document.getElementById('screen-game');
  const motionBtn = document.getElementById('btn-scene-motion');
  let paused = false, elapsed = 0;
  motionBtn?.addEventListener('click', () => { paused = !paused; dirty = true; motionBtn.setAttribute('aria-pressed', paused); });
  reduceMotion.addEventListener('change', () => { dirty = true; });
  // 돌아다니는 주민
  const walkers = Array.from({ length: 14 }, (_, i) => {
    const b = world.bases[i % world.bases.length];
    return { x: (b.x + (i % 3) - 1) * T + 8, y: (b.y + 4) * T + 8, dir: 0, t: 0, f: 0, color: COLORS[i % 4], vx: 0, vy: 0 };
  });

  function resize() {
    cv.width = window.innerWidth; cv.height = window.innerHeight;
    snow.width = cv.width; snow.height = cv.height;
    zoom = Math.max(2, Math.round(Math.min(cv.width / 400, cv.height / 240)));
    view.width = Math.ceil(cv.width / zoom) + 2; view.height = Math.ceil(cv.height / zoom) + 2;
    floor.width = shadows.width = view.width; floor.height = shadows.height = view.height;
    dirty = true;
    flakes = Array.from({ length: Math.round(view.width * view.height / 700) }, () => fl(true));
  }
  const fl = (any) => ({ x: Math.random() * view.width, y: any ? Math.random() * view.height : -2, v: 8 + Math.random() * 16, s: Math.random() < 0.2 ? 2 : 1, ph: Math.random() * 6 });

  let last = performance.now();
  function frame(now) {
    requestAnimationFrame(frame);
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    if (gameScreen?.classList.contains('active')) return;
    const animate = !reduceMotion.matches && !paused;
    if (!animate && !dirty) return;
    dirty = false;
    if (animate) elapsed += dt;
    const t = elapsed;
    const VW = view.width, VH = view.height;
    // 맵 위를 천천히 원을 그리며 이동
    const cameraX = Math.max(0, (world.w * T - VW + 2) * (0.5 + Math.sin(t * .055) * .38));
    const cameraY = Math.max(0, (world.h * T - VH + 2) * (0.53 + Math.sin(t * .036) * .34));
    const cx = Math.floor(cameraX), cy = Math.floor(cameraY);
    v.imageSmoothingEnabled = false;
    if (!VW || !VH) return;
    if (animate) walkers.forEach(w => {
      w.t -= dt;
      if (w.t <= 0) { const a = Math.floor(Math.random() * 5); const d = [[0, 1], [0, -1], [-1, 0], [1, 0], [0, 0]][a]; w.vx = d[0]; w.vy = d[1]; w.dir = a < 4 ? a : w.dir; w.t = 1 + Math.random() * 2.5; }
      const nx = w.x + w.vx * 30 * dt, ny = w.y + w.vy * 30 * dt;
      const moving = (w.vx || w.vy) && !blocked(nx, ny);
      if (moving) {
        w.x = nx; w.y = ny; w.fa = (w.fa || 0) + dt;
        if (w.fa > 0.15) { w.fa = 0; w.f = (w.f + 1) % 4; w.step = { x: w.x, y: w.y, t }; }
      } else { if (w.vx || w.vy) w.t = 0; w.f = 0; }
    });
    const list = [];
    const r0 = Math.max(0, Math.floor(cy / T) - 2), r1 = Math.min(world.h - 1, Math.floor((cy + VH) / T) + 6);
    for (let r = r0; r <= r1; r++) for (const o of rows[r]) if (o.wx > cx - 80 && o.wx < cx + VW + 40) list.push({ y: o.wy + ((o.t === 'cabin' || o.t === 'bigtree') ? 32 : 16) - (o.t === 'tuft' ? 16 : 0), o });
    walkers.forEach(w => { if (w.x > cx - 48 && w.x < cx + VW + 48 && w.y > cy - 48 && w.y < cy + VH + 48) list.push({ y: w.y, w }); });
    list.sort((a, b) => a.y - b.y);
    const layers = list.flatMap(d => {
      const sp = d.o ? Art.objectSprite(d.o, t) : null;
      if (d.o && !sp) return [];
      const img = sp?.img || Art.character(d.w.color, d.w.dir, d.w.f);
      const x = d.o ? d.o.wx + sp.dx - cx : Math.round(d.w.x - cx - img.width / 2);
      const y = d.o ? d.o.wy + sp.dy - cy : Math.round(d.w.y - cy - img.height + 2);
      return [{ ...d, sp, img, x, y, foot: sp ? d.y - cy : Math.round(d.w.y - cy) }];
    });
    const lights = [];
    sc.clearRect(0, 0, VW, VH);
    for (const d of layers) {
      const cast = d.sp ? d.sp.cast : d.img.height - 3;
      if (cast) Art.castShadow(sc, d.img, d.x, d.y + cast, cast, sun.x, sun.y, 1);
      for (const [x, y, color, r] of d.sp?.lights || []) lights.push([d.x + x, d.y + y, color, r]);
    }
    fc.fillStyle = '#a7bdd5'; fc.fillRect(0, 0, VW, VH); fc.drawImage(ground, cx, cy, VW, VH, 0, 0, VW, VH);
    v.drawImage(floor, 0, 0);
    try {
      if (shader === undefined) { shader = light?.make() || null; materials = light?.materials(world); }
      if (shader && !shader(v, floor, shadows, materials, cx, cy, sun, animate ? t : 0, .5, .43, .14)) shader = null;
    } catch { shader = null; }
    v.globalAlpha = .36; v.drawImage(shadows, 0, 0); v.globalAlpha = 1;
    light?.reflections(v, world, lights, cx, cy, VW, VH, false, t, sun, mirror => {
      for (const d of layers) {
        if (d.o && !d.sp.cast) continue;
        mirror.save(); mirror.translate(0, d.foot * 2); mirror.scale(1, -1); mirror.drawImage(d.img, d.x, d.y); mirror.restore();
      }
    }, !animate);
    if (animate) for (const w of walkers) if (w.step && t - w.step.t < .35 && !WorldGen.inWater(world, w.step.x, w.step.y)) {
      const age = t - w.step.t, x = Math.round(w.step.x - cx), y = Math.round(w.step.y - cy);
      if (world.bases.some(b => WorldGen.inHQ(b, Math.floor(w.step.x / T), Math.floor(w.step.y / T)))) continue;
      v.globalAlpha = .7 * (1 - age / .35); v.fillStyle = '#fff4e9';
      v.fillRect(x - 4 - Math.floor(age * 12), y - 2, 2, 2); v.fillRect(x + 3, y - Math.floor(age * 9), 2, 1);
    }
    v.globalAlpha = 1;
    for (const { o, sp, img, x, y, w } of layers) {
      if (sp?.shadow) Art.shadowBlob(v, x + sp.shadow[0], y + sp.shadow[1], sp.shadow[2], sp.shadow[3]);
      if (o) v.drawImage(light?.scenery(img, o.wx, o.wy, sun) || img, x, y);
      else Art.drawCharacter(v, w.x - cx, w.y - cy, w.color, w.dir, w.f);
    }
    v.globalCompositeOperation = 'screen'; v.globalAlpha = .19;
    for (const [x, y, color, r] of lights) if (x + r > 0 && x - r < VW && y + r > 0 && y - r < VH) v.drawImage(Art.lightSprite(color, r), x - r, y - r, r * 2, r * 2);
    v.globalAlpha = 1; v.globalCompositeOperation = 'source-over';
    snowCtx.clearRect(0, 0, snow.width, snow.height); snowCtx.fillStyle = '#fff';
    flakes.forEach(f => {
      if (animate) { f.y += f.v * dt; f.x = (f.x + (Math.sin(t + f.ph) * 6 - 3) * dt + VW) % VW; if (f.y > VH) Object.assign(f, fl(false)); }
      if (world.bases.some(b => WorldGen.inHQ(b, Math.floor((f.x + cx) / T), Math.floor((f.y + cy) / T)))) return;
      snowCtx.globalAlpha = f.s === 2 ? .95 : .7;
      snowCtx.fillRect(Math.round(f.x) * zoom, Math.round(f.y) * zoom, f.s * zoom, f.s * zoom);
    });
    snowCtx.globalAlpha = 1;
    if (!view.width || !view.height || !cv.width || !cv.height) return;   // 창 크기가 0일 때
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(view, -(cameraX - cx) * zoom, -(cameraY - cy) * zoom, VW * zoom, VH * zoom);
  }
  window.addEventListener('resize', resize); resize();
  requestAnimationFrame(frame);
})();
