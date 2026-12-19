/**
 * art-core.js — 7단계 도트 아트 공용 도구 (art-world / art-base / art-char / art.js 가 함께 씀)
 * ---------------------------------------------------------------
 * - 모든 그림은 코드로 픽셀을 찍은 뒤 캐시합니다. 화면에서는 정수 배율로 확대만 합니다.
 * - 빛은 왼쪽 위에서 들어옵니다. 명암은 4x4 디더링으로 단계 사이를 섞어 스타듀밸리처럼 촘촘하게.
 * - 외곽선은 검정 대신 옆 색을 진하게 한 색으로 둘러 따뜻하고 부드럽게 보입니다.
 * - 어드민에서 PNG 를 올리면 같은 이름의 그림을 대신 씁니다 (override).
 */
(function () {
  const A = window.__art = window.__art || {};
  const T = 16;
  const cache = new Map();
  const overrides = {};

  function mk(w, h) { const c = document.createElement('canvas'); c.width = Math.max(1, w | 0); c.height = Math.max(1, h | 0); return c; }
  function hexToRgb(h) { const n = parseInt(h.slice(1), 16); return [n >> 16, (n >> 8) & 255, n & 255]; }
  function rgbToHex(r, g, b) { return '#' + [r, g, b].map(v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join(''); }
  function shade(hex, f) { const [r, g, b] = hexToRgb(hex); return f >= 1 ? rgbToHex(r + (255 - r) * (f - 1), g + (255 - g) * (f - 1), b + (255 - b) * (f - 1)) : rgbToHex(r * f, g * f, b * f); }
  function mix(a, b, t) { const X = hexToRgb(a), Y = hexToRgb(b); return rgbToHex(X[0] + (Y[0] - X[0]) * t, X[1] + (Y[1] - X[1]) * t, X[2] + (Y[2] - X[2]) * t); }
  function seeded(s) { s = (s >>> 0) || 1; return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; }; }
  const H = (x, y, s = 0) => { let h = (x * 374761393 + y * 668265263 + s * 974711) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
  function vnoise(x, y, sc, s) {
    const fx = x / sc, fy = y / sc, x0 = Math.floor(fx), y0 = Math.floor(fy), tx = fx - x0, ty = fy - y0;
    const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
    const a = H(x0, y0, s), b = H(x0 + 1, y0, s), c = H(x0, y0 + 1, s), d = H(x0 + 1, y0 + 1, s);
    return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
  }
  // 4x4 디더링 표 (0~1)
  const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map(v => (v + 0.5) / 16);
  const dith = (x, y) => BAYER[((y & 3) << 2) | (x & 3)];
  /** 0~1 밝기를 색 단계(ramp)로. 단계 사이는 디더링으로 섞음 */
  function ramp(pal, v, x, y) {
    const f = Math.max(0, Math.min(0.9999, v)) * (pal.length - 1);
    const i = Math.floor(f), r = f - i;
    return pal[Math.min(pal.length - 1, i + (r > dith(x, y) ? 1 : 0))];
  }

  // ----------------------------------------------------------- 팔레트 (따뜻한 채도의 크리스마스)
  const P = {
    snow: ['#4b4f8c', '#6a6fb2', '#8f96d2', '#b6bdea', '#d9def8', '#f1f3ff', '#ffffff'],
    pine: ['#0c2228', '#123630', '#1a4a3c', '#245f47', '#327752', '#47925c', '#69ad66'],
    bark: ['#23130f', '#3d2117', '#5b3320', '#7c492b', '#9e6338'],
    wood: ['#2e180f', '#4d2b1a', '#6e4126', '#925934', '#b77744', '#d69a5e', '#ecc184'],
    stone: ['#26283d', '#3c3f5a', '#575b7a', '#777c9b', '#9a9fbc', '#c2c6dc'],
    dirt: ['#33201a', '#4f3022', '#6b432d', '#87593a', '#a2734d', '#bb9066', '#d4b08a'],
    ice: ['#1f4f86', '#2c69a6', '#3f88c4', '#5fa8dc', '#8cc8ee', '#bfe4f8', '#ecfaff'],
    red: ['#3d0b16', '#68121f', '#97192a', '#c62a33', '#e8483f', '#ff7a5c', '#ffb08a'],
    gold: ['#5c3409', '#8f5512', '#c9861c', '#eeb432', '#ffd95c', '#fff0a8'],
    green: ['#0e2b1c', '#174429', '#215e36', '#2f7a43', '#46985a', '#6cb874'],
    skin: ['#6b3d30', '#a4654f', '#d89874', '#f3c39a', '#ffe0bf'],
    hair: ['#24140e', '#3f2416', '#5e3820', '#80502e'],
    cloth: ['#2a2238', '#3f3552', '#5a4e70', '#7a6e8e'],
    cream: ['#6e5a4c', '#9c8470', '#c9b296', '#e9d9bd', '#fff4dc'],
    coal: ['#141018', '#2a2430', '#4a4252'],
    carrot: ['#8a3010', '#d0561c', '#f58a2a', '#ffb45c']
  };
  /** 팀 색 하나로 5단계 색 만들기 */
  function teamRamp(hex) { return [shade(hex, 0.38), shade(hex, 0.6), shade(hex, 0.82), hex, shade(hex, 1.28), shade(hex, 1.55)]; }

  /** 픽셀 붓 */
  function brush(ctx) {
    return {
      p(x, y, c) { if (!c) return; ctx.fillStyle = c; ctx.fillRect(x | 0, y | 0, 1, 1); },
      r(x, y, w, h, c) { if (!c) return; ctx.fillStyle = c; ctx.fillRect(x | 0, y | 0, w | 0, h | 0); },
      ell(cx, cy, rx, ry, c) { ctx.fillStyle = c; for (let y = -ry; y <= ry; y++) for (let x = -rx; x <= rx; x++) if ((x * x) / (rx * rx + 0.3) + (y * y) / (ry * ry + 0.3) <= 1) ctx.fillRect(cx + x, cy + y, 1, 1); }
    };
  }

  /**
   * 입체 타원: 공처럼 왼쪽 위가 밝고 오른쪽 아래가 어두움.
   * pal = 어두운 → 밝은 색 단계, opt.l = 밝기 보정, opt.rim = 아래쪽 반사광
   */
  function ballFill(b, cx, cy, rx, ry, pal, opt = {}) {
    const lx = -0.55, ly = -0.62, lz = 0.56;
    for (let y = Math.floor(-ry); y <= Math.ceil(ry); y++) for (let x = Math.floor(-rx); x <= Math.ceil(rx); x++) {
      const nx = x / (rx + 0.35), ny = y / (ry + 0.35), d = nx * nx + ny * ny;
      if (d > 1) continue;
      if (opt.clip && !opt.clip(x, y)) continue;
      const nz = Math.sqrt(1 - d);
      let v = (nx * lx + ny * ly + nz * lz) * 0.62 + 0.38 + (opt.l || 0);
      if (opt.rim && ny > 0.55 && d > 0.6) v += 0.12;
      b.p(Math.round(cx + x), Math.round(cy + y), ramp(pal, v, cx + x + 64, cy + y + 64));
    }
  }

  /** 불투명 픽셀 둘레에 1px 외곽선 (옆 색을 진하게 한 색). k 가 작을수록 진함 */
  function outlineAuto(cv, k = 0.42, tint = [22, 18, 48]) {
    const ctx = cv.getContext('2d'), w = cv.width, h = cv.height;
    const src = ctx.getImageData(0, 0, w, h), d = src.data, o = new Uint8ClampedArray(d);
    const op = (x, y) => x >= 0 && y >= 0 && x < w && y < h && d[(y * w + x) * 4 + 3] > 140;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4; if (d[i + 3] > 140) continue;
      let n = -1;
      if (op(x, y + 1)) n = ((y + 1) * w + x) * 4; else if (op(x, y - 1)) n = ((y - 1) * w + x) * 4;
      else if (op(x - 1, y)) n = (y * w + x - 1) * 4; else if (op(x + 1, y)) n = (y * w + x + 1) * 4;
      if (n < 0) continue;
      o[i] = d[n] * k + tint[0] * (1 - k); o[i + 1] = d[n + 1] * k + tint[1] * (1 - k); o[i + 2] = d[n + 2] * k + tint[2] * (1 - k); o[i + 3] = 255;
    }
    ctx.putImageData(new ImageData(o, w, h), 0, 0);
    return cv;
  }
  /** 한 가지 색 외곽선 */
  function outline(cv, color = '#1a1630', alpha = 255) {
    const ctx = cv.getContext('2d'), w = cv.width, h = cv.height;
    const src = ctx.getImageData(0, 0, w, h), d = src.data, o = new Uint8ClampedArray(d);
    const [r, g, b] = hexToRgb(color);
    const op = (x, y) => x >= 0 && y >= 0 && x < w && y < h && d[(y * w + x) * 4 + 3] > 140;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4; if (d[i + 3] > 140) continue;
      if (op(x - 1, y) || op(x + 1, y) || op(x, y - 1) || op(x, y + 1)) { o[i] = r; o[i + 1] = g; o[i + 2] = b; o[i + 3] = alpha; }
    }
    ctx.putImageData(new ImageData(o, w, h), 0, 0);
    return cv;
  }

  /** 캐시된 그림. ol: true = 자동 외곽선, 문자열 = 그 색, false = 없음 */
  function cached(key, w, h, fn, ol = true) {
    if (overrides[key]) return overrides[key];
    const pre = key.split('_')[0].replace(/[78]$/, '');
    if (overrides[pre]) return overrides[pre];
    if (cache.has(key)) return cache.get(key);
    const cv = mk(w, h), x = cv.getContext('2d'); x.imageSmoothingEnabled = false;
    fn(brush(x), x, cv);
    if (ol === true) outlineAuto(cv); else if (ol) outline(cv, ol);
    cache.set(key, cv); return cv;
  }
  function override(name, img) { const cv = mk(img.width, img.height); cv.getContext('2d').drawImage(img, 0, 0); overrides[name] = cv; }

  // ----------------------------------------------------------- 그림자
  function shadowBlob(ctx, cx, cy, rx, ry, a = 0.22) {
    ctx.save(); ctx.globalAlpha = a; ctx.fillStyle = '#1c1840';
    for (let y = -ry; y <= ry; y++) { const w = Math.round(rx * Math.sqrt(1 - (y * y) / (ry * ry + 0.5))); ctx.fillRect(Math.round(cx - w), Math.round(cy + y), w * 2, 1); }
    ctx.restore();
  }
  /** 그림 모양 그대로의 검은 실루엣 (드리우는 그림자용) */
  const silCache = new WeakMap();
  function silhouetteOf(img) {
    let s = silCache.get(img); if (s) return s;
    s = mk(img.width, img.height); const x = s.getContext('2d');
    x.drawImage(img, 0, 0); x.globalCompositeOperation = 'source-in'; x.fillStyle = '#16123a'; x.fillRect(0, 0, s.width, s.height);
    silCache.set(img, s); return s;
  }
  /**
   * 땅에 드리우는 그림자: 그림의 발 줄(footY)을 기준으로 위쪽을 땅 위로 눕힘.
   * kx, ky = 높이 1px 당 그림자가 옆/아래로 가는 양 (빛 방향과 길이)
   */
  function castShadow(ctx, img, x0, footY, footRow, kx, ky, a) {
    if (a <= 0.01) return;
    const s = silhouetteOf(img);
    ctx.save(); ctx.globalAlpha = a;
    ctx.transform(1, 0, -kx, -ky, x0 + footRow * kx, footY + footRow * ky);
    ctx.drawImage(s, 0, 0, s.width, footRow, 0, 0, s.width, footRow);
    ctx.restore();
  }

  // ----------------------------------------------------------- 빛 (조명용 동그란 빛 그림)
  const lightCache = new Map();
  function lightSprite(color, r) {
    r = Math.max(4, Math.round(r / 4) * 4);
    const key = color + r; let c = lightCache.get(key); if (c) return c;
    c = mk(r * 2, r * 2); const x = c.getContext('2d');
    const g = x.createRadialGradient(r, r, 0, r, r, r);
    const [R, G, B] = hexToRgb(color);
    g.addColorStop(0, `rgba(${R},${G},${B},1)`); g.addColorStop(0.35, `rgba(${R},${G},${B},.62)`);
    g.addColorStop(0.7, `rgba(${R},${G},${B},.2)`); g.addColorStop(1, `rgba(${R},${G},${B},0)`);
    x.fillStyle = g; x.fillRect(0, 0, r * 2, r * 2);
    lightCache.set(key, c); return c;
  }

  Object.assign(A, { T, cache, overrides, mk, hexToRgb, rgbToHex, shade, mix, seeded, H, vnoise, dith, ramp, P, teamRamp, brush, ballFill, outlineAuto, outline, cached, override, shadowBlob, silhouetteOf, castShadow, lightSprite });
})();
