/**
 * scene.js — 메인/로비 배경: 눈 내리는 도트 겨울 마을
 * ---------------------------------------------------------------
 * 작은 해상도(가로 약 320px)로 그린 뒤 화면 크기로 확대해서 도트 느낌을 냅니다.
 * 푸른 보랏빛 밤하늘 + 눈 쌓인 소나무 + 불 켜진 집 + 눈송이
 */
(function () {
  const cv = document.getElementById('bg');
  const ctx = cv.getContext('2d');
  let W = 320, H = 180, flakes = [], stars = [], trees = [], houses = [], seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };

  function resize() {
    const aspect = window.innerWidth / window.innerHeight;
    H = 180; W = Math.max(240, Math.round(H * aspect));
    cv.width = W; cv.height = H;
    seed = 7;
    stars = Array.from({ length: Math.round(W / 4) }, () => ({ x: rnd() * W, y: rnd() * H * 0.5, t: rnd() * 6 }));
    // 먼 줄 / 가까운 줄 소나무
    trees = [];
    for (let x = -10; x < W + 10; x += 9 + rnd() * 10) trees.push({ x, h: 22 + rnd() * 16, far: true });
    for (let x = -10; x < W + 10; x += 22 + rnd() * 26) trees.push({ x, h: 34 + rnd() * 20, far: false });
    houses = [];
    for (let x = 20 + rnd() * 30; x < W - 30; x += 70 + rnd() * 60) houses.push({ x: Math.round(x), w: 26 + Math.round(rnd() * 10) });
    flakes = Array.from({ length: Math.round(W / 2.2) }, () => newFlake(true));
  }

  function newFlake(anyY) {
    return { x: rnd() * W, y: anyY ? rnd() * H : -2, v: 6 + rnd() * 14, s: rnd() < 0.15 ? 2 : 1, ph: rnd() * 6 };
  }

  function sky() {
    // 단계별 띠 그라데이션 (도트 느낌)
    const bands = ['#0b1230', '#111a40', '#18224f', '#1f2a5d', '#283369', '#323c73', '#3d4579'];
    const bh = Math.ceil(H * 0.72 / bands.length);
    bands.forEach((c, i) => { ctx.fillStyle = c; ctx.fillRect(0, i * bh, W, bh + 1); });
  }

  function moon() {
    const mx = Math.round(W * 0.8), my = 26, r = 11;
    ctx.fillStyle = 'rgba(255,245,210,0.08)';
    for (let y = -r * 2; y <= r * 2; y++) for (let x = -r * 2; x <= r * 2; x++) if (x * x + y * y <= r * r * 4) ctx.fillRect(mx + x, my + y, 1, 1);
    for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++) {
      if (x * x + y * y <= r * r) { ctx.fillStyle = (x + 3) * (x + 3) + (y - 2) * (y - 2) < 10 ? '#e8dcb0' : '#fff6d8'; ctx.fillRect(mx + x, my + y, 1, 1); }
    }
  }

  function mountains() {
    ctx.fillStyle = '#2a3266';
    for (let x = 0; x < W; x++) {
      const h = 40 + Math.sin(x * 0.03) * 10 + Math.sin(x * 0.011 + 2) * 14;
      ctx.fillRect(x, Math.round(H * 0.72 - h), 1, Math.round(h));
      // 산 꼭대기 눈
      ctx.fillStyle = '#5e6aa6'; ctx.fillRect(x, Math.round(H * 0.72 - h), 1, 2); ctx.fillStyle = '#2a3266';
    }
  }

  function tree(t) {
    const base = Math.round(H * (t.far ? 0.74 : 0.82));
    const dark = t.far ? '#1d4a4a' : '#1f5a45', mid = t.far ? '#245656' : '#287055';
    const x0 = Math.round(t.x), h = Math.round(t.h);
    ctx.fillStyle = '#3b2a22'; ctx.fillRect(x0 - 1, base - 4, 3, 5);
    for (let i = 0; i < h; i++) {
      const y = base - 4 - i;
      const layer = (i % Math.round(h / 3));
      const w = Math.round((h - i) * 0.42 + 1 - layer * 0.25);
      ctx.fillStyle = i % 2 ? dark : mid;
      ctx.fillRect(x0 - w, y, w * 2 + 1, 1);
      // 가지 끝 눈
      if (layer === 0 || i === h - 1) { ctx.fillStyle = '#eaf2ff'; ctx.fillRect(x0 - w, y, w * 2 + 1, 1); }
    }
  }

  function house(hs, t) {
    const base = Math.round(H * 0.84), x = hs.x, w = hs.w, h = 16;
    ctx.fillStyle = '#5a3a32'; ctx.fillRect(x, base - h, w, h);
    ctx.fillStyle = '#6d463b'; ctx.fillRect(x, base - h, w, 2);
    // 지붕 + 눈
    for (let i = 0; i < 9; i++) { ctx.fillStyle = i < 3 ? '#f3f8ff' : '#7b2f2f'; ctx.fillRect(x - 3 + i, base - h - 9 + i, w + 6 - i * 2, 1); }
    ctx.fillStyle = '#f3f8ff'; ctx.fillRect(x - 3, base - h - 1, w + 6, 2);
    // 창문 (깜빡이는 불빛)
    const glow = 0.85 + Math.sin(t * 2 + x) * 0.15;
    ctx.fillStyle = `rgba(255,200,90,${glow})`;
    ctx.fillRect(x + 4, base - h + 5, 5, 5); ctx.fillRect(x + w - 9, base - h + 5, 5, 5);
    ctx.fillStyle = 'rgba(255,190,80,0.12)'; ctx.fillRect(x + 1, base - h + 2, w - 2, 12);
    ctx.fillStyle = '#3a241f'; ctx.fillRect(x + Math.round(w / 2) - 2, base - 8, 5, 8);
    // 지붕 전구 장식 (빨강/초록/노랑)
    const cols = ['#e5483f', '#2fa04a', '#ffc83d'];
    for (let i = 0; i < w + 4; i += 3) { ctx.fillStyle = cols[(i / 3 + Math.floor(t * 2)) % 3 | 0]; ctx.fillRect(x - 2 + i, base - h, 1, 1); }
  }

  function ground() {
    const gy = Math.round(H * 0.82);
    ctx.fillStyle = '#c9d8f0'; ctx.fillRect(0, gy, W, H - gy);
    ctx.fillStyle = '#e8f0ff'; ctx.fillRect(0, gy, W, 2);
    ctx.fillStyle = '#b3c4e3';
    for (let x = 0; x < W; x += 7) ctx.fillRect(x, gy + 6 + (x * 13 % 5), 3, 1);
    for (let x = 3; x < W; x += 11) ctx.fillRect(x, gy + 14 + (x * 7 % 6), 2, 1);
  }

  let last = performance.now();
  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    const t = now / 1000;
    sky();
    stars.forEach(s => { ctx.fillStyle = Math.sin(t * 2 + s.t) > 0.6 ? '#ffffff' : '#8f9ad0'; ctx.fillRect(Math.round(s.x), Math.round(s.y), 1, 1); });
    moon(); mountains();
    trees.filter(x => x.far).forEach(tree);
    ctx.fillStyle = '#aebfe0'; ctx.fillRect(0, Math.round(H * 0.74), W, Math.round(H * 0.1));
    houses.forEach(h => house(h, t));
    ground();
    trees.filter(x => !x.far).forEach(tree);
    flakes.forEach(f => {
      f.y += f.v * dt; f.x += Math.sin(t + f.ph) * 4 * dt;
      if (f.y > H) Object.assign(f, newFlake(false));
      ctx.fillStyle = '#ffffff'; ctx.fillRect(Math.round(f.x), Math.round(f.y), f.s, f.s);
    });
    requestAnimationFrame(frame);
  }

  window.addEventListener('resize', resize);
  resize();
  requestAnimationFrame(frame);
})();
