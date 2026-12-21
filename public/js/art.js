/**
 * art.js — WARISTMAS 도트 아트 (스타듀밸리풍 탑다운, 코드로 직접 찍음)
 * ---------------------------------------------------------------
 * - 모든 그림은 픽셀 단위로 그린 뒤 캐시합니다. 화면에서는 정수 배율로 확대만 합니다.
 * - 왼쪽 위에서 빛이 들어오는 기준으로 밝은 면/그림자 면을 나눴습니다.
 * - 스프라이트마다 진한 외곽선(1px)을 둘러 스타듀밸리처럼 또렷하게 보이게 합니다.
 * - 어드민에서 PNG 스프라이트를 올리면 같은 이름의 그림을 대신 씁니다 (Art.override).
 */
(function () {
  const T = 16;
  const cache = new Map();
  const overrides = {};

  // ----------------------------------------------------------- 도구
  function mk(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
  function hexToRgb(h) { const n = parseInt(h.slice(1), 16); return [n >> 16, (n >> 8) & 255, n & 255]; }
  function rgbToHex(r, g, b) { return '#' + [r, g, b].map(v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join(''); }
  function shade(hex, f) { const [r, g, b] = hexToRgb(hex); return f >= 1 ? rgbToHex(r + (255 - r) * (f - 1), g + (255 - g) * (f - 1), b + (255 - b) * (f - 1)) : rgbToHex(r * f, g * f, b * f); }
  function mix(a, b, t) { const A = hexToRgb(a), B = hexToRgb(b); return rgbToHex(A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t, A[2] + (B[2] - A[2]) * t); }
  function seeded(s) { s = (s >>> 0) || 1; return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; }; }
  const H = (x, y, s = 0) => { let h = (x * 374761393 + y * 668265263 + s * 974711) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };

  /** 픽셀 붓: p(x,y,color) / r(x,y,w,h,color) */
  function brush(ctx) {
    return {
      p(x, y, c) { if (!c) return; ctx.fillStyle = c; ctx.fillRect(x | 0, y | 0, 1, 1); },
      r(x, y, w, h, c) { if (!c) return; ctx.fillStyle = c; ctx.fillRect(x | 0, y | 0, w | 0, h | 0); },
      ell(cx, cy, rx, ry, c) { ctx.fillStyle = c; for (let y = -ry; y <= ry; y++) for (let x = -rx; x <= rx; x++) if ((x * x) / (rx * rx + 0.3) + (y * y) / (ry * ry + 0.3) <= 1) ctx.fillRect(cx + x, cy + y, 1, 1); }
    };
  }

  /** 불투명 픽셀 둘레에 1px 외곽선 */
  function outline(cv, color = '#2a1f2d', alpha = 255) {
    const ctx = cv.getContext('2d'), w = cv.width, h = cv.height;
    const src = ctx.getImageData(0, 0, w, h), d = src.data;
    const out = ctx.createImageData(w, h), o = out.data;
    const [r, g, b] = hexToRgb(color);
    const op = (x, y) => x >= 0 && y >= 0 && x < w && y < h && d[(y * w + x) * 4 + 3] > 140;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      if (d[i + 3] > 140) { o[i] = d[i]; o[i + 1] = d[i + 1]; o[i + 2] = d[i + 2]; o[i + 3] = d[i + 3]; continue; }
      if (d[i + 3] > 0) { o[i] = d[i]; o[i + 1] = d[i + 1]; o[i + 2] = d[i + 2]; o[i + 3] = d[i + 3]; }
      if (op(x - 1, y) || op(x + 1, y) || op(x, y - 1) || op(x, y + 1)) { o[i] = r; o[i + 1] = g; o[i + 2] = b; o[i + 3] = alpha; }
    }
    ctx.putImageData(out, 0, 0);
    return cv;
  }

  function cached(key, w, h, fn, ol = true) {
    if (overrides[key]) return overrides[key];
    const pre = key.split('_')[0];
    if (overrides[pre]) return overrides[pre];
    if (cache.has(key)) return cache.get(key);
    const cv = mk(w, h); fn(brush(cv.getContext('2d')), cv.getContext('2d'), cv);
    if (ol) outline(cv, typeof ol === 'string' ? ol : '#2a1f2d');
    cache.set(key, cv); return cv;
  }

  // ----------------------------------------------------------- 팔레트
  const P = {
    snow: ['#ffffff', '#f4f8fd', '#e8f0f9', '#dbe6f3', '#c9d7ea', '#b3c4de', '#98abcc'],
    pine: ['#173b33', '#1e4d3d', '#276147', '#327552', '#41895d', '#5aa36b'],
    bark: ['#3b2418', '#55331f', '#6e4429', '#8a5a37'],
    wood: ['#4a2c1c', '#6b4127', '#8c5a35', '#ad7548', '#c99463'],
    stone: ['#3e4458', '#565d75', '#727a93', '#959db3', '#b9c0d1'],
    ice: ['#5f9cc9', '#7db6dc', '#9ccbe8', '#bfe0f3', '#e4f4fc'],
    path: ['#8a7a72', '#a39188', '#bcaca2', '#d3c7bf'],
    skin: ['#ffe3c8', '#f7c9a1', '#e0a47c', '#b97a59'],
    hair: ['#3a2216', '#5a3420', '#7a4a2c'],
    coat: ['#5a4b44', '#8d7a6c', '#c9b8a5', '#e8dcc9', '#f7efe2'],
    gold: ['#8a5a12', '#c98a1c', '#f2bf3a', '#ffe37a'],
    red: ['#6e1820', '#9c2430', '#cf3a3f', '#ef6a5e']
  };

  // ----------------------------------------------------------- 땅 (맵 전체를 한 장으로)
  /** 맵 바닥을 픽셀 단위로 그립니다. 경계는 노이즈로 흔들어 자연스럽게. */
  function renderGround(world) {
    const W = world.w * T, Hh = world.h * T;
    const cv = mk(W, Hh), ctx = cv.getContext('2d');
    const img = ctx.createImageData(W, Hh), d = img.data;
    const gw = world.w, g = world.ground, seed = world.seed || 1;
    const typeAt = (tx, ty) => (tx < 0 || ty < 0 || tx >= gw || ty >= world.h) ? 's' : g[ty * gw + tx];
    const pal = {};
    const C = (hex) => pal[hex] || (pal[hex] = hexToRgb(hex));
    const snow = P.snow, ice = P.ice, path = P.path, stone = P.stone;
    for (let y = 0; y < Hh; y++) {
      for (let x = 0; x < W; x++) {
        // 경계 흔들기
        const jx = Math.round((H(x >> 1, y >> 2, seed) - 0.5) * 6), jy = Math.round((H(y >> 1, x >> 2, seed + 1) - 0.5) * 6);
        const t0 = typeAt(Math.floor(x / T), Math.floor(y / T));
        const sharp = t0 === 'h' || t0 === 'k' || t0 === 'r';
        const tx = sharp ? Math.floor(x / T) : Math.floor((x + jx) / T), ty = sharp ? Math.floor(y / T) : Math.floor((y + jy) / T);
        let t = typeAt(tx, ty);
        if (!sharp && (t === 'h' || t === 'k' || t === 'r')) t = 'b';
        const n = H(x, y, seed + 2), n2 = H(x >> 2, y >> 2, seed + 3), big = H(x >> 5, y >> 5, seed + 4);
        let c;
        if (t === 'i') {
          // 얼음: 깊은 곳은 진하게, 가장자리는 눈 섞임 + 금/반짝
          const lx = x % 32, ly = y % 32;
          c = n2 < 0.5 ? ice[2] : ice[1];
          if ((lx + ly * 2) % 37 === 0 || (lx * 3 - ly) % 41 === 0) c = ice[3];
          if (n > 0.985) c = ice[4];
          const edge = typeAt(Math.floor(x / T), Math.floor(y / T)) !== 'i';
          if (edge) c = ice[3];
          if (n2 > 0.86) c = ice[0];
        } else if (t === 'd') {
          // 다져진 눈길: 발자국과 흙이 살짝 보임
          c = n2 < 0.35 ? snow[4] : n2 < 0.75 ? snow[3] : snow[5];
          if (n > 0.93) c = path[3];
          if (n > 0.985) c = path[2];
          const fx = x % 12, fy = y % 18;
          if ((fx === 3 || fx === 4) && (fy === 4 || fy === 5) && big > 0.4) c = snow[5];
          if ((fx === 8 || fx === 9) && (fy === 13 || fy === 14) && big > 0.4) c = snow[5];
        } else if (t === 'p') {
          // 광장 돌바닥 (벽돌 패턴 + 사이사이 눈)
          const row = Math.floor(y / 6), bx = (x + (row % 2) * 5) % 10, by = y % 6;
          if (by === 0 || bx === 0) c = stone[1];
          else c = H(Math.floor((x + (row % 2) * 5) / 10), row, seed) < 0.5 ? stone[3] : stone[2];
          if (by === 1 && bx > 0) c = stone[4];
          if (H(x >> 1, y >> 1, seed + 9) > 0.8) c = n < 0.5 ? snow[2] : snow[3];
        } else if (t === 'b') {
          // 기지 마당: 깨끗하게 치운 눈 + 나무 데크 느낌의 점
          c = n2 < 0.5 ? snow[2] : snow[1];
          if (n > 0.97) c = snow[4];
        } else if (t === 'h') {
          // 본부 실내 나무 바닥 (가로 판자)
          const row = Math.floor(y / 5), ly = y % 5, seam = (x + row * 11) % 28;
          c = ly === 0 ? P.wood[1] : ly === 4 ? P.wood[2] : (H(row, Math.floor((x + row * 11) / 28), seed) < 0.5 ? P.wood[3] : '#b07a4c');
          if (seam === 0 && ly) c = P.wood[1];
          if (ly === 1 && n > 0.7) c = P.wood[4];
          if (n > 0.985) c = P.wood[2];
        } else if (t === 'k') {
          // 본부 벽 자리 (돌)
          const row = Math.floor(y / 6), bx = (x + (row % 2) * 6) % 12, by = y % 6;
          c = (by === 0 || bx === 0) ? stone[0] : (H(Math.floor((x + (row % 2) * 6) / 12), row, seed) < 0.5 ? stone[2] : stone[1]);
        } else if (t === 'r') {
          // 양탄자 (빨강 + 금색 테두리 무늬)
          const lx = x % 48, ly = y % 64;
          c = P.red[1];
          if ((x + y) % 6 === 0) c = P.red[2];
          const edgeX = typeAt(Math.floor((x - 2) / T), Math.floor(y / T)) !== 'r' || typeAt(Math.floor((x + 2) / T), Math.floor(y / T)) !== 'r';
          const edgeY = typeAt(Math.floor(x / T), Math.floor((y - 2) / T)) !== 'r' || typeAt(Math.floor(x / T), Math.floor((y + 2) / T)) !== 'r';
          if (edgeX || edgeY) c = P.gold[2];
          if ((lx === 24 || ly === 32) && !(edgeX || edgeY)) c = P.gold[1];
        } else if (t === 'g') {
          // 눈 사이로 풀이 삐죽
          c = n2 < 0.6 ? snow[2] : snow[1];
          if (n > 0.975) c = P.pine[4];
          if (n > 0.99) c = P.pine[3];
        } else {
          // 기본 눈밭: 큰 얼룩 + 잔 디더링 + 반짝이
          c = big < 0.5 ? snow[1] : snow[2];
          if (n2 < 0.06) c = snow[2];
          if (n2 > 0.9) c = snow[0];
          if (n > 0.995) c = '#ffffff';
          // 바람 결 (사선 물결)
          if ((x + y * 3 + Math.round(big * 40)) % 47 === 0 && n > 0.3) c = snow[3];
        }
        const [r, gg, b] = C(c), i = (y * W + x) * 4;
        d[i] = r; d[i + 1] = gg; d[i + 2] = b; d[i + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    // 얼음 위 하이라이트 줄
    const b = brush(ctx);
    for (let ty = 0; ty < world.h; ty++) for (let tx = 0; tx < world.w; tx++) {
      if (g[ty * gw + tx] === 'i' && H(tx, ty, seed + 6) < 0.18) {
        const x = tx * T + 3, y = ty * T + 5;
        b.r(x, y, 6, 1, P.ice[4]); b.r(x + 2, y + 1, 4, 1, P.ice[3]);
      }
      // 눈길 가장자리 그림자
      if (g[ty * gw + tx] === 'd' && typeAt(tx, ty - 1) !== 'd' && typeAt(tx, ty - 1) !== 'p') {
        ctx.globalAlpha = 0.25; b.r(tx * T, ty * T, T, 1, P.snow[5]); ctx.globalAlpha = 1;
      }
    }
    return cv;
  }

  // ----------------------------------------------------------- 소나무 (32x48)
  function tree(v = 0, deco = 0) {
    return cached(`tree_${v}_${deco}`, 32, 48, (b) => {
      const R = seeded(31 + v * 17 + deco * 5);
      const tiers = 4, top = 3 + (v % 2), bottom = 39;
      // 줄기
      b.r(13, 36, 6, 9, P.bark[1]); b.r(13, 36, 2, 9, P.bark[2]); b.r(17, 36, 2, 9, P.bark[0]);
      b.r(12, 44, 8, 1, P.bark[0]);
      // 잎 단(층)
      const tierH = (bottom - top) / tiers;
      for (let k = tiers - 1; k >= 0; k--) {
        const y0 = Math.round(top + k * tierH * 0.92), y1 = Math.round(y0 + tierH + 5);
        const halfMax = 4 + (k + 1) * 3 + (v === 3 ? 1 : 0);
        for (let y = y0; y <= y1; y++) {
          const t = (y - y0) / (y1 - y0), half = Math.round(1 + t * halfMax);
          for (let x = 16 - half; x < 16 + half; x++) {
            const rel = (x - (16 - half)) / (half * 2);
            let c = rel < 0.3 ? P.pine[4] : rel < 0.62 ? P.pine[3] : rel < 0.85 ? P.pine[2] : P.pine[1];
            if (H(x, y, v) > 0.82) c = P.pine[Math.max(0, P.pine.indexOf(c) - 1)];
            if (y === y1 || (y === y1 - 1 && (x + y) % 3 === 0)) c = P.pine[1];
            // 가지 끝 들쭉날쭉
            if (y >= y1 - 1 && (x % 4 === 0)) c = P.pine[0];
            b.p(x, y, c);
          }
          // 잎 끝 삐침
          if (y > y0 + 2 && y % 3 === 0) { b.p(16 - half - 1, y, P.pine[2]); b.p(16 + half, y, P.pine[1]); }
        }
        // 눈 (윗면 + 흘러내림)
        for (let y = y0; y <= y0 + 3; y++) {
          const t = (y - y0) / (y1 - y0), half = Math.round(1 + t * halfMax);
          for (let x = 16 - half; x < 16 + half; x++) {
            if (y - y0 <= 1 || H(x, y, v + 9) < 0.55) b.p(x, y, x < 16 ? P.snow[0] : (x < 16 + half - 2 ? P.snow[2] : P.snow[4]));
          }
        }
        for (let x = 16 - halfMax; x < 16 + halfMax; x += 2) {
          if (R() < 0.5) { const y = y0 + 3 + Math.floor(R() * 3); const t = (y - y0) / (y1 - y0), half = Math.round(1 + t * halfMax); if (Math.abs(x - 16) < half - 1) { b.p(x, y, P.snow[1]); b.p(x, y + 1, P.snow[3]); } }
        }
      }
      // 꼭대기 눈
      b.r(15, top - 1, 2, 2, P.snow[0]);
      if (deco) {
        // 전구 + 오너먼트
        const cols = [P.red[2], P.gold[2], '#5ab0ff', '#ff8ad0', P.red[3]];
        for (let k = 0; k < 16; k++) {
          const y = 10 + Math.floor(R() * 26), half = Math.round(2 + ((y - top) / (bottom - top)) * 14);
          const x = 16 - half + 2 + Math.floor(R() * (half * 2 - 4));
          b.p(x, y, cols[k % cols.length]); if (k % 3 === 0) b.p(x, y + 1, shade(cols[k % cols.length], 0.6));
        }
        b.p(16, top - 3, P.gold[3]); b.r(15, top - 2, 3, 1, P.gold[2]); b.p(16, top - 1, P.gold[1]);
      }
    });
  }

  /** 땅 그림자 (반투명 타원) */
  function shadowBlob(ctx, cx, cy, rx, ry, a = 0.22) {
    ctx.save(); ctx.globalAlpha = a; ctx.fillStyle = '#4a5f8f';
    for (let y = -ry; y <= ry; y++) { const w = Math.round(rx * Math.sqrt(1 - (y * y) / (ry * ry + 0.01))); ctx.fillRect(cx - w, cy + y, w * 2, 1); }
    ctx.restore();
  }

  // ----------------------------------------------------------- 풀숲 (16x16)
  function bush(v = 0) {
    return cached(`bush_${v}`, 18, 18, (b) => {
      const cx = 9, cy = 10;
      for (let y = -7; y <= 7; y++) for (let x = -8; x <= 8; x++) {
        const d = (x * x) / 70 + (y * y) / 50 + (H(x, y, 40 + v) - 0.5) * 0.35;
        if (d > 1) continue;
        const l = (-x - y) / 14;
        let c = l > 0.35 ? P.pine[5] : l > 0 ? P.pine[4] : l > -0.35 ? P.pine[3] : P.pine[2];
        if (H(x + 3, y, v) > 0.8) c = P.pine[1];
        b.p(cx + x, cy + y, c);
      }
      // 눈 덮임
      for (let x = -6; x <= 5; x++) { const yy = cy - 6 + Math.round(Math.abs(x) * 0.35); b.p(cx + x, yy, P.snow[0]); if (H(x, v, 3) < 0.6) b.p(cx + x, yy + 1, P.snow[2]); }
      // 빨간 열매 (호랑가시)
      const berries = [[-3, 1], [2, -1], [4, 3], [-1, 4], [-5, -2]];
      berries.slice(0, 3 + v).forEach(([x, y]) => { b.p(cx + x, cy + y, P.red[2]); b.p(cx + x + 1, cy + y, P.red[1]); b.p(cx + x, cy + y - 1, P.red[3]); });
    });
  }

  // ----------------------------------------------------------- 바위 / 눈더미 / 작은 풀
  function rock(v = 0) {
    return cached(`rock_${v}`, 16, 16, (b) => {
      const rx = 6 + (v === 2 ? 1 : 0), ry = 4 + (v === 1 ? 1 : 0), cx = 8, cy = 10;
      for (let y = -ry; y <= ry; y++) for (let x = -rx; x <= rx; x++) {
        if ((x * x) / (rx * rx) + (y * y) / (ry * ry) + (H(x, y, v) - 0.5) * 0.3 > 1) continue;
        const l = (-x - y * 1.5) / 10;
        b.p(cx + x, cy + y, l > 0.3 ? P.stone[4] : l > -0.1 ? P.stone[3] : l > -0.5 ? P.stone[2] : P.stone[1]);
      }
      for (let x = -rx + 1; x < rx; x++) b.p(cx + x, cy - ry + Math.round(Math.abs(x) * 0.3), P.snow[0]);
      b.r(cx - 3, cy - ry + 1, 4, 1, P.snow[1]);
      b.p(cx + 2, cy + 1, P.stone[1]); b.p(cx + 3, cy + 2, P.stone[1]);
    });
  }

  /** 눈더미: 바닥에 눈이 살짝 소복이 쌓인 낮은 둔덕 (표시·종류 없음, 모양만 조금씩 다름) */
  function pile(v = 0) {
    if (overrides.pile) return overrides.pile;
    return cached(`pile2_${v % 4}`, 18, 16, (b) => {
      const cx = 9, cy = 11, sx = 7.5 + (v % 2), sy = 3.6 + (v % 3) * 0.3;
      for (let y = -5; y <= 4; y++) for (let x = -9; x <= 9; x++) {
        const bump = Math.sin((x + v * 3) * 0.9) * 0.6 + (H(x, y, 70 + v) - 0.5) * 0.5;
        const d = (x * x) / (sx * sx) + ((y - 0.5) * (y - 0.5)) / ((sy + bump * 0.4) * (sy + bump * 0.4));
        if (d > 1) continue;
        const l = (-x * 0.5 - y * 1.8) / 6 + (H(x, y, 9 + v) - 0.5) * 0.35;
        b.p(cx + x, cy + y, l > 0.55 ? '#ffffff' : l > 0.1 ? P.snow[0] : l > -0.35 ? P.snow[1] : P.snow[2]);
      }
      // 아래쪽 부드러운 그늘
      for (let x = -6; x <= 6; x++) if (H(x, 3, v) > 0.25) b.p(cx + x, cy + 4, P.snow[3]);
      // 작은 덩어리 몇 개
      [[-7, 3], [6, 3], [-3, 4]].forEach(([x, y], i) => { if (H(i, v, 4) > 0.4) { b.p(cx + x, cy + y, P.snow[1]); b.p(cx + x + 1, cy + y, P.snow[2]); } });
    }, '#9fb2d3');
  }
  /** 파낸 자리 (구멍 + 흩어진 눈) */
  function hole(v = 0) {
    return cached(`hole_${v}`, 18, 16, (b) => {
      const cx = 9, cy = 10;
      for (let y = -3; y <= 3; y++) for (let x = -6; x <= 6; x++) {
        const d = (x * x) / 36 + (y * y) / 9 + (H(x, y, 70 + v) - 0.5) * 0.3;
        if (d > 1) continue;
        b.p(cx + x, cy + y, d > 0.6 ? P.snow[4] : y < 0 ? P.snow[6] : P.snow[5]);
      }
      [[-7, -2], [6, -3], [-5, 3], [7, 2], [0, -4]].forEach(([x, y]) => { b.p(cx + x, cy + y, P.snow[1]); b.p(cx + x + 1, cy + y, P.snow[2]); });
    }, false);
  }

  function tuft(v = 0) {
    return cached(`tuft_${v}`, 16, 16, (b) => {
      if (v === 0 || v === 1) {
        // 눈 위로 솟은 마른 풀
        [[5, 9], [7, 8], [9, 9], [11, 10]].forEach(([x, y], k) => { b.r(x, y, 1, 4 - (k % 2), k % 2 ? '#8a7a4a' : '#a8955a'); });
        b.p(7, 7, '#c4ae6a');
      } else if (v === 2) {
        b.r(6, 10, 3, 2, P.stone[3]); b.p(6, 10, P.stone[4]); b.r(10, 11, 2, 1, P.stone[2]);
      } else {
        // 작은 상록수 싹
        b.r(7, 8, 3, 4, P.pine[3]); b.p(8, 7, P.pine[4]); b.r(7, 8, 3, 1, P.snow[1]);
      }
    }, false);
  }

  // ----------------------------------------------------------- 울타리 / 가로등 / 깃발
  function fence(dir) {
    return cached(`fence_${dir}`, 16, 20, (b) => {
      if (dir === 'H') {
        b.r(0, 9, 16, 2, P.wood[3]); b.r(0, 13, 16, 2, P.wood[2]); b.r(0, 10, 16, 1, P.wood[2]);
        b.r(2, 5, 3, 12, P.wood[3]); b.r(2, 5, 1, 12, P.wood[4]); b.r(4, 5, 1, 12, P.wood[1]);
        b.r(11, 5, 3, 12, P.wood[3]); b.r(11, 5, 1, 12, P.wood[4]); b.r(13, 5, 1, 12, P.wood[1]);
        b.r(1, 4, 5, 2, P.snow[0]); b.r(10, 4, 5, 2, P.snow[0]); b.r(0, 8, 16, 1, P.snow[1]);
      } else {
        b.r(6, 0, 3, 18, P.wood[3]); b.r(6, 0, 1, 18, P.wood[4]); b.r(8, 0, 1, 18, P.wood[1]);
        b.r(5, 2, 5, 2, P.snow[0]); b.r(5, 11, 5, 1, P.snow[1]);
      }
    });
  }

  function lamp() {
    return cached('lamp', 16, 34, (b) => {
      b.r(7, 8, 2, 24, '#2f3446'); b.p(7, 8, '#4f566e');
      b.r(5, 30, 6, 3, '#2f3446'); b.r(5, 30, 6, 1, '#4f566e');
      b.r(4, 1, 8, 8, '#2f3446'); b.r(5, 2, 6, 6, '#ffe39a'); b.r(5, 2, 2, 6, '#fff4cc'); b.r(10, 2, 1, 6, '#f2b84a');
      b.r(3, 0, 10, 2, P.snow[0]);
      // 리본
      b.r(6, 12, 4, 2, P.red[2]); b.p(5, 14, P.red[1]); b.p(10, 14, P.red[1]);
    });
  }

  function flag(color) {
    return cached(`flag_${color}`, 16, 36, (b) => {
      b.r(3, 2, 2, 32, P.wood[2]); b.r(3, 2, 1, 32, P.wood[3]);
      b.r(2, 0, 4, 2, P.gold[2]);
      for (let y = 0; y < 9; y++) { const w = 10 - Math.round(y * 0.15) + (y % 3 === 0 ? 1 : 0); b.r(5, 3 + y, w, 1, y < 2 ? shade(color, 1.25) : y > 6 ? shade(color, 0.75) : color); }
      b.r(7, 6, 3, 3, '#ffffff'); b.p(8, 5, '#ffffff'); b.p(8, 9, '#ffffff'); // 눈꽃 문양
      b.r(1, 32, 7, 3, P.snow[1]);
    });
  }

  // ----------------------------------------------------------- 장식 (선물, 지팡이사탕, 장작, 썰매)
  function deco(v, c = 0) {
    return cached(`deco_${v}_${c}`, 16, 20, (b) => {
      if (v === 'gift') {
        const box = [[P.red[2], P.gold[2]], ['#3f8a52', P.red[2]], ['#3d6fd0', '#f4f8fd'], ['#9b6be0', P.gold[3]]][c % 4];
        b.r(2, 8, 12, 9, box[0]); b.r(2, 8, 4, 9, shade(box[0], 1.2)); b.r(11, 8, 3, 9, shade(box[0], 0.75));
        b.r(1, 6, 14, 3, shade(box[0], 1.1)); b.r(1, 8, 14, 1, shade(box[0], 0.7));
        b.r(7, 6, 2, 11, box[1]); b.r(1, 7, 14, 1, box[1]);
        b.r(4, 3, 3, 3, box[1]); b.r(9, 3, 3, 3, box[1]); b.p(5, 4, shade(box[1], 0.7)); b.p(10, 4, shade(box[1], 0.7));
        b.r(1, 5, 5, 1, P.snow[0]);
      } else if (v === 'cane') {
        for (let y = 5; y < 19; y++) b.r(7, y, 3, 1, Math.floor((y + 1) / 2) % 2 ? P.red[2] : '#ffffff');
        b.r(7, 2, 6, 3, '#ffffff'); b.r(10, 2, 3, 2, P.red[2]); b.r(11, 4, 2, 3, '#ffffff'); b.r(11, 6, 2, 1, P.red[2]);
        b.r(5, 17, 7, 2, P.snow[1]);
      } else if (v === 'logs') {
        for (let k = 0; k < 3; k++) { const y = 13 - k * 3; b.r(1 + k, y, 14 - k * 2, 3, P.bark[2]); b.r(1 + k, y, 14 - k * 2, 1, P.bark[3]); b.r(1 + k, y, 2, 3, P.wood[4]); b.p(2 + k, y + 1, P.wood[2]); }
        b.r(3, 6, 10, 2, P.snow[0]);
      } else if (v === 'sled') {
        b.r(2, 10, 12, 4, P.red[2]); b.r(2, 10, 12, 1, P.red[3]); b.r(2, 13, 12, 1, P.red[1]);
        b.r(1, 15, 14, 1, P.gold[1]); b.r(0, 14, 2, 1, P.gold[1]); b.r(14, 13, 2, 2, P.gold[1]);
        b.r(4, 11, 2, 4, P.gold[2]); b.r(10, 11, 2, 4, P.gold[2]);
        b.r(3, 9, 10, 1, P.snow[0]);
      }
    });
  }

  // ----------------------------------------------------------- 기지 오두막 (64x64, 팀색 지붕)
  function cabin(color) {
    return cached(`cabin_${color}`, 72, 70, (b, ctx) => {
      const ox = 4, base = 64;           // 바닥선
      const roof = [shade(color, 1.25), color, shade(color, 0.78), shade(color, 0.58)];
      // 통나무 벽
      for (let y = 30; y < base; y++) {
        const row = Math.floor((y - 30) / 4), ly = (y - 30) % 4;
        const c = ly === 0 ? P.wood[1] : ly === 1 ? P.wood[4] : ly === 3 ? P.wood[2] : P.wood[3];
        b.r(ox + 2, y, 60, 1, c);
        // 통나무 끝 동그라미
        b.r(ox, y, 3, 1, ly === 0 ? P.wood[0] : P.wood[4 - (ly === 3 ? 2 : 0)]); b.r(ox + 61, y, 3, 1, ly === 0 ? P.wood[0] : P.wood[3]);
        if (row % 2 === 1 && ly === 2) { b.p(ox + 1, y, P.wood[1]); b.p(ox + 62, y, P.wood[1]); }
      }
      // 벽 그림자(지붕 밑)
      ctx.globalAlpha = 0.35; b.r(ox + 2, 30, 60, 4, '#2a1f2d'); ctx.globalAlpha = 1;
      // 창문 2개 (불 켜짐)
      [[ox + 8, 38], [ox + 42, 38]].forEach(([x, y]) => {
        b.r(x - 1, y - 1, 16, 13, P.wood[0]);
        b.r(x, y, 14, 11, '#ffcf5a'); b.r(x, y, 14, 4, '#ffe9a6'); b.r(x + 10, y + 4, 4, 7, '#f2a93a');
        b.r(x + 6, y, 2, 11, P.wood[1]); b.r(x, y + 5, 14, 1, P.wood[1]);
        b.r(x - 2, y + 11, 18, 2, P.wood[2]); b.r(x - 2, y + 11, 18, 1, P.snow[0]);
        // 창가 화분(포인세티아)
        b.r(x + 2, y + 9, 3, 2, P.red[2]); b.r(x + 9, y + 9, 3, 2, P.red[2]);
      });
      // 문 + 리스
      b.r(ox + 25, 40, 14, 24, P.wood[0]); b.r(ox + 26, 41, 12, 23, P.wood[2]);
      for (let x = ox + 27; x < ox + 38; x += 3) b.r(x, 41, 1, 23, P.wood[1]);
      b.p(ox + 35, 53, P.gold[3]); b.p(ox + 35, 54, P.gold[1]);
      for (let a = 0; a < 16; a++) { const ang = (a / 16) * Math.PI * 2; b.p(Math.round(ox + 32 + Math.cos(ang) * 4), Math.round(47 + Math.sin(ang) * 4), a % 4 === 0 ? P.red[2] : (a % 2 ? P.pine[3] : P.pine[4])); }
      b.r(ox + 31, 51, 3, 2, P.red[2]);
      // 문 앞 계단
      b.r(ox + 23, base - 2, 18, 2, P.stone[3]); b.r(ox + 23, base - 2, 18, 1, P.stone[4]);
      // 지붕 (박공, 팀 색) + 기와 줄
      for (let y = 6; y < 33; y++) {
        const t = (y - 6) / 27, half = Math.round(8 + t * 28);
        for (let x = 36 - half; x < 36 + half; x++) {
          const rel = (x - (36 - half)) / (half * 2);
          let c = rel < 0.5 ? roof[1] : roof[2];
          if ((y - 6) % 4 === 3) c = rel < 0.5 ? roof[2] : roof[3];
          else if ((x + Math.floor((y - 6) / 4) * 3) % 6 === 0) c = rel < 0.5 ? roof[2] : roof[3];
          if (rel < 0.08) c = roof[0];
          b.p(x, y, c);
        }
      }
      b.r(4, 32, 64, 2, roof[3]);
      // 두꺼운 눈 지붕
      for (let y = 4; y < 22; y++) {
        const t = (y - 4) / 27, half = Math.round(9 + t * 28);
        for (let x = 36 - half; x < 36 + half; x++) {
          const wob = Math.round((H(x, 1, 7) - 0.5) * 4);
          if (y > 16 + wob) continue;
          b.p(x, y, x < 36 ? (H(x, y, 2) < 0.15 ? P.snow[2] : P.snow[0]) : (H(x, y, 3) < 0.2 ? P.snow[3] : P.snow[2]));
        }
      }
      for (let x = 6; x < 66; x++) { const wob = H(x, 2, 9) < 0.5 ? 0 : 1; b.r(x, 31 + wob, 1, 2, x < 36 ? P.snow[0] : P.snow[2]); }
      // 고드름
      for (let x = 8; x < 64; x += 5) { const l = 2 + Math.floor(H(x, 4, 1) * 4); b.r(x, 34, 1, l, '#cfeaff'); b.p(x, 34, '#ffffff'); }
      // 굴뚝
      b.r(50, 2, 8, 14, P.stone[2]); b.r(50, 2, 3, 14, P.stone[3]); b.r(49, 1, 10, 2, P.stone[1]); b.r(49, 0, 10, 2, P.snow[0]);
      for (let y = 4; y < 16; y += 3) b.r(50, y, 8, 1, P.stone[1]);
      // 지붕 위 팀 장식 (별)
      b.p(36, 2, P.gold[3]); b.r(35, 3, 3, 1, P.gold[2]); b.p(36, 4, P.gold[1]);
      // 전구 줄
      const bulbs = [P.red[2], P.gold[2], '#5ab0ff', '#4cc46a'];
      for (let x = 8, k = 0; x < 64; x += 4, k++) b.p(x, 36 + (k % 2), bulbs[k % 4]);
      // 바닥 눈 쌓임
      for (let x = ox; x < ox + 64; x++) { if (x > ox + 22 && x < ox + 42) continue; const h = 1 + Math.round(H(x, 9, 4) * 2); b.r(x, base - h, 1, h, P.snow[1]); }
    });
  }

  function safe(color) {
    return cached(`safe_${color}`, 16, 18, (b) => {
      b.r(2, 4, 12, 12, '#4a5068'); b.r(2, 4, 12, 2, '#6c7392'); b.r(12, 6, 2, 10, '#353a4f');
      b.r(3, 15, 2, 2, '#2a2e3e'); b.r(11, 15, 2, 2, '#2a2e3e');
      b.r(4, 7, 7, 7, '#5b6280'); b.r(4, 7, 7, 1, '#7a82a3');
      b.r(6, 9, 3, 3, P.gold[2]); b.p(7, 10, P.gold[0]); b.p(6, 9, P.gold[3]);
      b.r(11, 9, 1, 3, P.stone[4]);
      b.r(2, 3, 12, 1, color); b.r(1, 2, 14, 2, P.snow[0]);
    });
  }

  // ----------------------------------------------------------- 눈사람 (팀 목도리)
  function snowman(color, melt = 0) {
    const m = Math.max(0, Math.min(4, Math.round(melt * 4)));
    return cached(`snowman_${color}_${m}`, 20, 30, (b, ctx) => {
      const s = 1 - m * 0.12, cx = 10;
      const ball = (cy, r) => {
        for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++) {
          if (x * x + y * y > r * r + r * 0.6) continue;
          const l = (-x - y) / (r * 1.6);
          b.p(cx + x, cy + y, l > 0.35 ? '#ffffff' : l > -0.1 ? P.snow[1] : l > -0.5 ? P.snow[3] : P.snow[4]);
        }
      };
      const r1 = Math.round(7 * s + 0.4), r2 = Math.round(5 * s + 0.4), r3 = Math.max(3, Math.round(4 * s + 0.4));
      const by = 27 - r1, my = by - r1 - r2 + 3, hy = my - r2 - r3 + 2;
      if (m > 0) { ctx.globalAlpha = 0.6; b.r(cx - 9, 27, 18, 2, '#bfe0f3'); ctx.globalAlpha = 1; }
      ball(by, r1); ball(my, r2); ball(hy, r3);
      // 단추
      b.p(cx, my - 1, '#2a2e3e'); b.p(cx, my + 2, '#2a2e3e'); b.p(cx, by - 1, '#2a2e3e');
      // 얼굴
      b.p(cx - 2, hy - 1, '#1d1f2b'); b.p(cx + 1, hy - 1, '#1d1f2b');
      b.r(cx, hy, 3, 1, '#f08a2c'); b.p(cx + 3, hy, '#c4621c');
      b.p(cx - 1, hy + 2, '#1d1f2b'); b.p(cx, hy + 2, '#1d1f2b'); b.p(cx + 1, hy + 2, '#1d1f2b');
      // 목도리(팀색)
      b.r(cx - r2 + 1, my - r2 + 1, r2 * 2 - 1, 2, color); b.r(cx - r2 + 1, my - r2 + 1, r2 * 2 - 1, 1, shade(color, 1.25));
      b.r(cx + 2, my - r2 + 3, 2, 4, shade(color, 0.8));
      // 모자
      if (m < 4) { b.r(cx - 4, hy - r3 - 1, 9, 2, '#22232f'); b.r(cx - 3, hy - r3 - 6, 7, 5, '#2a2c3a'); b.r(cx - 3, hy - r3 - 3, 7, 1, color); b.r(cx - 3, hy - r3 - 6, 2, 5, '#3a3d50'); }
      // 나뭇가지 팔
      b.r(cx - r2 - 4, my - 1, 4, 1, P.bark[2]); b.p(cx - r2 - 5, my - 2, P.bark[2]);
      b.r(cx + r2 + 1, my - 1, 4, 1, P.bark[2]); b.p(cx + r2 + 5, my - 2, P.bark[2]);
    });
  }


  // ----------------------------------------------------------- 본부 (HQ) — 가로 11칸 크기의 큰 요새 건물
  const HQW = 176;
  function bricks(b, x0, y0, w, h, pal, bw = 12, bh = 6, seed = 0) {
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const row = Math.floor(y / bh), lx = (x + (row % 2) * (bw / 2)) % bw, ly = y % bh;
      let c = H(Math.floor((x + (row % 2) * (bw / 2)) / bw), row, seed) < 0.5 ? pal[2] : pal[3];
      if (ly === 0 || lx === 0) c = pal[1];
      else if (ly === 1) c = pal[4] || pal[3];
      else if (ly === bh - 1) c = pal[2];
      b.p(x0 + x, y0 + y, c);
    }
  }
  /** 앞면: 성벽 + 양쪽 탑 + 큰 정문(가운데는 뚫려 있음) */
  function hqFront(color) {
    return cached(`hqfront_${color}`, HQW, 48, (b, ctx) => {
      const tc = [shade(color, 1.3), color, shade(color, 0.78), shade(color, 0.55)];
      const st = P.stone;
      // 성벽 몸체
      bricks(b, 22, 12, 132, 36, st, 12, 6, 3);
      // 성벽 위 톱니(총안)
      for (let x = 22; x < 154; x += 12) { bricks(b, x, 4, 7, 8, st, 7, 4, 5); b.r(x, 3, 7, 2, P.snow[0]); b.r(x, 5, 7, 1, P.snow[2]); }
      b.r(22, 11, 132, 2, st[0]); b.r(22, 10, 132, 1, P.snow[1]);
      // 양쪽 탑 (둥근 느낌으로 가장자리 어둡게)
      [0, 148].forEach((tx, k) => {
        bricks(b, tx, 0, 28, 48, st, 8, 5, 9 + k);
        for (let y = 0; y < 48; y++) { b.p(tx, y, st[1]); b.p(tx + 1, y, st[2]); b.p(tx + 27, y, st[0]); b.p(tx + 26, y, st[1]); b.p(tx + 25, y, st[1]); }
        // 팀 색 띠 + 창문(불빛)
        b.r(tx, 16, 28, 3, tc[1]); b.r(tx, 16, 28, 1, tc[0]); b.r(tx, 18, 28, 1, tc[3]);
        b.r(tx + 11, 24, 6, 10, '#2a1f2d'); b.r(tx + 12, 25, 4, 8, '#ffcf5a'); b.r(tx + 12, 25, 4, 3, '#ffe9a6'); b.r(tx + 14, 25, 1, 8, '#c98a1c');
        b.r(tx + 10, 34, 8, 1, P.snow[0]);
        b.r(tx + 3, 4, 4, 6, '#2a1f2d'); b.r(tx + 21, 4, 4, 6, '#2a1f2d'); b.r(tx + 4, 5, 2, 4, '#ffcf5a'); b.r(tx + 22, 5, 2, 4, '#ffcf5a');
      });
      // 정문 아치
      const gx = 64, gw = 48;
      bricks(b, gx - 6, 12, gw + 12, 12, st, 6, 4, 11);
      for (let x = 0; x < gw; x++) {
        const t = (x - gw / 2 + 0.5) / (gw / 2), top = 14 + Math.round((t * t) * 8);
        for (let y = top; y < 48; y++) b.p(gx + x, y, y < 24 ? '#20182a' : null);
        b.p(gx + x, top - 1, P.stone[4]); b.p(gx + x, top - 2, P.stone[1]);
      }
      // 투명하게 뚫기 (실내 바닥이 보이도록)
      ctx.clearRect(gx + 2, 24, gw - 4, 24);
      ctx.globalAlpha = 0.55; b.r(gx + 2, 24, gw - 4, 3, '#20182a'); ctx.globalAlpha = 0.25; b.r(gx + 2, 27, gw - 4, 3, '#20182a'); ctx.globalAlpha = 1;
      // 열린 나무 문짝 (양쪽)
      [[gx - 1, 1], [gx + gw - 4, -1]].forEach(([x]) => { b.r(x, 18, 5, 30, P.wood[1]); b.r(x + 1, 18, 3, 30, P.wood[2]); for (let y = 22; y < 48; y += 6) b.r(x, y, 5, 1, '#3a3f5c'); });
      // 정문 위 팀 현판 + 금별
      b.r(gx + 10, 0, 28, 12, P.wood[0]); b.r(gx + 11, 1, 26, 10, tc[1]); b.r(gx + 11, 1, 26, 2, tc[0]); b.r(gx + 11, 9, 26, 2, tc[2]);
      const sx = gx + 24, sy = 6;
      b.r(sx - 1, sy - 3, 2, 7, P.gold[2]); b.r(sx - 4, sy - 1, 8, 2, P.gold[2]); b.r(sx - 2, sy + 1, 1, 2, P.gold[1]); b.r(sx + 1, sy + 1, 1, 2, P.gold[1]); b.p(sx - 1, sy - 2, P.gold[3]);
      // 팀 깃발 휘장 (정문 양옆)
      [44, 120].forEach(x => {
        b.r(x, 14, 12, 1, P.wood[2]);
        for (let y = 15; y < 38; y++) { const inset = y > 33 ? (y - 33) : 0; b.r(x + inset, y, 12 - inset * 2, 1, y < 18 ? tc[0] : (y % 7 === 0 ? tc[2] : tc[1])); }
        b.r(x + 5, 22, 2, 7, '#ffffff'); b.r(x + 3, 24, 6, 2, '#ffffff'); b.p(x + 4, 23, '#ffffff'); b.p(x + 7, 27, '#ffffff');
        b.r(x + 1, 15, 1, 20, shade(color, 0.65));
      });
      // 정문 옆 횃불
      [gx - 10, gx + gw + 7].forEach(x => { b.r(x, 26, 3, 6, P.wood[1]); b.r(x - 1, 22, 5, 4, '#ff9a3a'); b.r(x, 21, 3, 3, '#ffd66b'); b.p(x + 1, 20, '#fff4cc'); });
      // 고드름 + 바닥 눈
      for (let x = 24; x < 152; x += 5) { if (x > gx - 4 && x < gx + gw + 4) continue; const l = 1 + Math.floor(H(x, 3, 2) * 3); b.r(x, 13, 1, l, '#cfeaff'); }
      for (let x = 0; x < HQW; x++) { if (x > gx && x < gx + gw) continue; const h = 1 + Math.round(H(x, 7, 1) * 2); b.r(x, 48 - h, 1, h, P.snow[1]); }
    });
  }

  /** 지붕: 팀 색 기와 + 눈 + 굴뚝 + 깃대 + 앞쪽 탑 고깔지붕. 내가 안에 들어가면 이 지붕만 사라짐 */
  function hqRoof(color) {
    return cached(`hqroof_${color}`, HQW + 8, 126, (b, ctx) => {
      const tc = [shade(color, 1.3), color, shade(color, 0.78), shade(color, 0.58)];
      const W = HQW + 8, top = 22, bottom = 120;
      // 깃대 + 팀 깃발 (가장 위)
      b.r(W / 2 - 1, 0, 2, 26, '#4f566e'); b.p(W / 2 - 1, 0, P.gold[3]);
      for (let y = 1; y < 10; y++) b.r(W / 2 + 1, y, 16 - Math.round(y * 0.4), 1, y < 3 ? tc[0] : y > 7 ? tc[2] : tc[1]);
      b.r(W / 2 + 5, 4, 3, 3, '#ffffff');
      // 몸통 지붕 (사다리꼴)
      for (let y = top; y <= bottom; y++) {
        const t = (y - top) / (bottom - top), half = Math.round(56 + t * (W / 2 - 56));
        for (let x = W / 2 - half; x < W / 2 + half; x++) {
          const rel = (x - (W / 2 - half)) / (half * 2), ry = (y - top) % 7;
          let c = rel < 0.5 ? tc[1] : tc[2];
          if (ry === 6) c = rel < 0.5 ? tc[2] : tc[3];
          else if ((x + Math.floor((y - top) / 7) * 4) % 8 === 0) c = rel < 0.5 ? tc[2] : tc[3];
          if (rel < 0.04 || rel > 0.96) c = tc[3];
          b.p(x, y, c);
        }
      }
      // 용마루 + 두꺼운 눈 이불
      b.r(W / 2 - 56, top - 2, 112, 3, P.snow[0]);
      for (let x = 12; x < W - 12; x++) {
        const depth = 18 + Math.round((H(x, 1, 5) - 0.5) * 10) + Math.round(Math.sin(x / 9) * 4);
        for (let y = top; y < top + depth; y++) {
          const t = (y - top) / (bottom - top), half = Math.round(56 + t * (W / 2 - 56));
          if (x < W / 2 - half || x >= W / 2 + half) continue;
          b.p(x, y, x < W / 2 ? (H(x, y, 2) < 0.12 ? P.snow[2] : P.snow[0]) : (H(x, y, 3) < 0.2 ? P.snow[3] : P.snow[1]));
        }
      }
      // 지붕창 2개 (불빛)
      [W / 2 - 46, W / 2 + 30].forEach(x => {
        b.r(x - 2, 56, 20, 4, P.snow[0]);
        b.r(x, 60, 16, 16, tc[3]); b.r(x + 2, 62, 12, 12, '#2a1f2d'); b.r(x + 3, 63, 10, 10, '#ffcf5a'); b.r(x + 3, 63, 10, 4, '#ffe9a6'); b.r(x + 7, 63, 2, 10, P.wood[1]); b.r(x + 3, 67, 10, 1, P.wood[1]);
        for (let k = 0; k < 9; k++) b.r(x - 1 + k, 58 - Math.round(Math.abs(k - 4) * 0.0), 18 - k * 2, 1, null);
      });
      // 굴뚝
      const cx = W - 52;
      bricks(b, cx, 20, 14, 26, P.stone, 7, 4, 4); b.r(cx - 1, 18, 16, 3, P.stone[1]); b.r(cx - 1, 16, 16, 3, P.snow[0]);
      // 처마 (어두운 끝선 + 전구 줄 + 고드름)
      b.r(0, bottom - 1, W, 3, tc[3]); b.r(0, bottom + 2, W, 1, '#2a1f2d');
      const bulbs = [P.red[2], P.gold[3], '#5ab0ff', '#4cc46a'];
      for (let x = 34, k = 0; x < W - 34; x += 5, k++) b.p(x, bottom + 3 + (k % 2), bulbs[k % 4]);
      for (let x = 36; x < W - 36; x += 6) { const l = 1 + Math.floor(H(x, 4, 1) * 3); b.r(x, bottom + 3, 1, l, '#cfeaff'); }
      // 앞쪽 탑 고깔지붕 (탑이 지붕보다 높게 솟아 보이도록)
      [4, W - 32].forEach((tx, k) => {
        const base = 125, peak = 78;
        for (let y = peak; y <= base; y++) {
          const t = (y - peak) / (base - peak), half = Math.max(1, Math.round(t * 16));
          for (let x = tx + 14 - half; x < tx + 14 + half; x++) {
            const rel = (x - (tx + 14 - half)) / (half * 2);
            let c = rel < 0.45 ? tc[1] : tc[2];
            if ((y - peak) % 6 === 5) c = tc[3];
            if (y - peak < 8 + Math.round(H(x, k, 4) * 3)) c = rel < 0.5 ? P.snow[0] : P.snow[2];
            b.p(x, y, c);
          }
        }
        b.r(tx + 13, peak - 6, 2, 6, P.gold[1]); b.r(tx + 12, peak - 8, 4, 3, P.gold[2]); b.p(tx + 13, peak - 8, P.gold[3]);
        b.r(tx - 2, base - 2, 32, 3, tc[3]);
      });
    });
  }

  /** 실내에서 보이는 뒷벽 (지붕이 사라졌을 때) */
  function hqBack(color) {
    return cached(`hqback_${color}`, HQW, 42, (b) => {
      const tc = [shade(color, 1.3), color, shade(color, 0.78), shade(color, 0.58)];
      bricks(b, 0, 0, HQW, 12, P.stone, 12, 6, 13);
      b.r(0, 0, HQW, 2, P.snow[1]);
      // 나무 판자 벽
      for (let y = 12; y < 40; y++) for (let x = 16; x < HQW - 16; x++) {
        const lx = x % 10; let c = lx === 0 ? P.wood[1] : lx < 3 ? P.wood[3] : P.wood[2];
        if (H(x >> 2, y >> 3, 2) > 0.85 && lx > 2) c = P.wood[3];
        b.p(x, y, c);
      }
      b.r(16, 12, HQW - 32, 2, '#2a1f2d'); b.r(16, 38, HQW - 32, 4, P.wood[0]);
      // 창문 (밤하늘 + 눈)
      [[26, 18], [134, 18]].forEach(([x, y]) => {
        b.r(x - 1, y - 1, 18, 15, P.wood[0]); b.r(x, y, 16, 13, '#22305e'); b.r(x, y, 16, 4, '#2f4380');
        [[3, 3], [10, 6], [6, 9], [13, 2]].forEach(([dx, dy]) => b.p(x + dx, y + dy, '#ffffff'));
        b.r(x + 7, y, 2, 13, P.wood[1]); b.r(x, y + 6, 16, 1, P.wood[1]); b.r(x - 2, y + 13, 20, 2, P.wood[3]);
      });
      // 가운데 큰 팀 깃발
      const fx = HQW / 2 - 12;
      b.r(fx - 2, 13, 28, 2, P.gold[1]);
      for (let y = 15; y < 38; y++) { const inset = y > 33 ? (y - 33) * 2 : 0; b.r(fx + inset, y, 24 - inset * 2, 1, y < 18 ? tc[0] : tc[1]); }
      b.r(fx, 15, 3, 19, tc[0]); b.r(fx + 21, 15, 3, 19, tc[2]);
      const sx = fx + 12, sy = 24;
      b.r(sx - 1, sy - 5, 2, 10, P.gold[2]); b.r(sx - 5, sy - 1, 10, 2, P.gold[2]); b.r(sx - 3, sy + 1, 2, 3, P.gold[1]); b.r(sx + 1, sy + 1, 2, 3, P.gold[1]); b.p(sx - 1, sy - 4, P.gold[3]);
      // 작전 게시판 + 리스
      b.r(52, 16, 22, 16, P.wood[0]); b.r(53, 17, 20, 14, '#c9a27a');
      [[55, 19, '#ffffff'], [62, 18, '#ffe39a'], [66, 24, '#ffffff'], [56, 25, '#9fd0ff']].forEach(([x, y, c]) => b.r(x, y, 5, 4, c));
      [[57, 19], [64, 18], [68, 24], [58, 25]].forEach(([x, y]) => b.p(x, y, P.red[2]));
      for (let a = 0; a < 20; a++) { const ang = (a / 20) * Math.PI * 2; b.p(Math.round(112 + Math.cos(ang) * 6), Math.round(24 + Math.sin(ang) * 6), a % 5 === 0 ? P.red[2] : (a % 2 ? P.pine[3] : P.pine[4])); }
      b.r(110, 29, 5, 2, P.red[2]);
    });
  }
  function hqSide(v = 0) {
    return cached(`hqside_${v}`, 16, 96, (b) => {
      bricks(b, 0, 0, 16, 96, P.stone, 8, 6, 20 + v);
      b.r(v ? 0 : 14, 0, 2, 96, P.stone[0]);
      b.r(v ? 14 : 0, 0, 2, 96, P.snow[2]);
    });
  }
  function vault(color, interest = 1, security = 1, coins = null) {
    const key = `${color}_${interest}_${security}_${coins}`;
    const local = cached(`vault_${key}`, 32, 30, (b) => {
      b.r(1, 2, 30, 26, '#3a3f56'); b.r(1, 2, 30, 4, '#5b6280'); b.r(27, 6, 4, 22, '#2a2e3e');
      b.r(4, 8, 22, 18, '#4a5068'); b.r(4, 8, 22, 2, '#6c7392');
      // 다이얼
      for (let a = 0; a < 16; a++) { const ang = (a / 16) * Math.PI * 2; b.p(Math.round(15 + Math.cos(ang) * 5), Math.round(17 + Math.sin(ang) * 5), a % 4 === 0 ? P.gold[3] : P.gold[1]); }
      b.r(14, 16, 3, 3, P.gold[2]); b.p(15, 17, '#ffffff');
      b.r(22, 13, 2, 9, P.stone[4]); b.r(5, 27, 4, 3, '#22232f'); b.r(23, 27, 4, 3, '#22232f');
      b.r(1, 1, 30, 2, color); b.r(1, 0, 30, 1, shade(color, 1.3));
      const gold = interest >= 7 ? '#ffdc79' : interest >= 4 ? '#e0a44d' : '#ad7340';
      for (let j = 0; j < interest; j++) { const x = 2 + (j % 5) * 3, y = j < 5 ? 28 : 25; b.r(x,y,5,2,'#a86822'); b.r(x,y-1,4,1,'#ffde68'); b.p(x+1,y-1,'#fff4b8'); }
      if (interest >= 4) { b.r(5, 8, 1, 16, gold); b.r(6, 8, 15, 1, gold); b.r(6, 23, 15, 1, gold); }
      if (interest >= 7) { b.r(7, 2, 14, 3, '#b56f32'); b.r(8, 1, 12, 2, gold); b.r(11, 0, 6, 1, '#fff6b3'); }
      if (interest === 10) { b.r(10, 19, 2, 3, '#ffdc79'); b.r(19, 19, 2, 3, '#ffdc79'); b.r(12, 24, 6, 2, '#fff0a0'); }
      if (security > 1) {
        const steel = security >= 7 ? '#a2d4f2' : security >= 4 ? '#8295b6' : '#6e7f9a';
        b.r(1, 7, security >= 4 ? 4 : 2, 17, steel); b.r(25, 7, security >= 4 ? 5 : 3, 17, steel);
        for (let j = 1; j < security; j++) b.r(28 - ((j - 1) % 3) * 2, 7 + Math.floor((j - 1) / 3) * 6, 1, 2, '#e3f5ff');
        if (security >= 4) { b.r(3, 14, 7, 4, '#263752'); b.r(3, 14, 7, 1, steel); b.r(6, 12, 9, 2, '#c4d4e9'); }
        if (security >= 7) { b.r(19, 16, 8, 5, '#263752'); b.r(19, 16, 8, 1, steel); b.r(22, 17, 3, 2, '#80f5ff'); b.r(23, 4, 6, 3, '#a3374d'); b.r(24, 3, 4, 2, '#ff6268'); }
        if (security === 10) { b.r(24, 1, 3, 2, '#fff1df'); b.r(1, 10, 1, 11, '#8dfaff'); b.r(30, 10, 1, 11, '#8dfaff'); }
      }
      if (coins != null) {
        b.r(4, 8, 22, 18, '#131624'); b.r(5, 9, 19, 14, '#24253a');
        b.r(5, 23, 19, 2, '#55506a'); b.r(24, 8, 2, 18, '#787f9b');
        for (let j = 0; j < coins; j++) {
          const row = Math.floor(j / 5), x = 6 + ((j * 3 + row) % 5) * 3, y = 22 - row * 3;
          b.r(x, y, 3, 1, '#a86822'); b.r(x, y - 1, 3, 1, '#ffd668'); b.p(x + 1, y - 2, '#fff4b8');
        }
        // Door swung to the right, with its dial still visible on the edge.
        b.r(25, 6, 6, 21, '#2d3147'); b.r(26, 7, 5, 18, '#616e8b'); b.r(30, 6, 1, 21, '#a0aac4');
        b.r(27, 14, 2, 6, '#3d465e'); b.r(27, 16, 2, 2, P.gold[2]);
      }
    });
    return cached(`large_vault_${key}`, 42, 39, (_, ctx) => { ctx.imageSmoothingEnabled = false; ctx.drawImage(local, 0, 0, 42, 39); }, false);
  }
  function closedGate(width, color) {
    return cached(`gate_${width}_${color}`, width + 8, 34, b => {
      const mid = 4 + (width >> 1);
      b.r(1, 5, width + 6, 27, '#422f32');
      b.r(4, 4, width, 26, '#84624e');
      for (let x = 5; x < width + 3; x += 6) {
        b.r(x, 6, 4, 23, x % 4 === 1 ? '#ac805a' : '#9a6f51');
        b.r(x + 1, 10 + x % 7, 1, 9, '#bd9063');
        b.r(x + 4, 6, 1, 23, '#614746');
      }
      b.r(mid - 1, 6, 2, 24, '#302934');
      for (const y of [11, 23]) {
        b.r(4, y, width, 3, '#51434a'); b.r(5, y, width - 2, 1, '#746469');
        for (let x = 7; x < width; x += 10) b.p(x, y + 1, '#c8b7aa');
      }
      b.r(2, 4, 3, 26, '#654d44'); b.r(width + 3, 4, 3, 26, '#654d44');
      b.r(mid - 7, 16, 3, 4, '#ffe0a0'); b.r(mid + 4, 16, 3, 4, '#e0ad65');
      b.r(2, 2, width + 4, 3, color);
      b.r(0, 0, width + 8, 2, '#f4f9fe'); b.r(1, 2, width + 6, 1, '#b9d8e7');
      for (let x = 3; x < width; x += 13) b.r(x, 3, 4, 2, '#deeaf4');
      b.r(0, 31, width + 8, 2, '#d9ecf6'); b.r(4, 30, width, 1, '#afbfd6');
    });
  }
  function counter(down = false, throwing = 0, tier = 0) {
    const hat = ['#3f8a52','#368078','#52679c','#6d3c64'][tier] || '#3f8a52';
    const coat = [P.red[2],'#635134','#4f6384','#864353'][tier] || P.red[2];
    return cached(`counter_${down}_${throwing}_${tier}`, 48, 40, (b) => {
      // 상점 주인 (뿔 모자 요정)
      if (!down) {
        b.r(20, 4, 8, 7, P.skin[0]); b.r(20, 9, 8, 2, P.skin[1]); b.r(22, 7, 1, 1, '#1d1f2b'); b.r(25, 7, 1, 1, '#1d1f2b'); b.r(23, 9, 2, 1, P.red[2]);
        if (tier < 2) { b.r(19, 2, 10, 3, hat); b.r(21, 0, 6, 2, hat); b.r(27, 0, 2, 2, hat); b.p(29, 0, '#fff'); }
        else { b.r(18, 2, 12, 3, hat); b.r(20, 0, 8, 2, hat); b.r(23, 0, 2, 3, tier === 3 ? '#ffd37e' : '#b6dbe7'); }
        b.r(19, 4, 10, 1, tier === 3 ? '#edbf6c' : '#fff');
        b.r(18, 11, 12, 6, coat); b.r(18, 11, 12, 1, tier ? '#b9d9df' : '#fff');
        if (tier === 1) { b.r(19, 12, 2, 4, '#e3bd7d'); b.p(25, 14, '#f5d898'); }
        if (tier >= 2) { b.r(16, 11, 5, 3, hat); b.r(28, 11, 5, 3, hat); b.r(30, 13, 5, 3, tier === 3 ? '#d6ad55' : '#a4c3d3'); }
        if (tier === 3) { b.r(23, 12, 2, 4, '#ffcc68'); b.p(24, 13, '#fff3bd'); }
      }
      // 계산대
      b.r(0, 16, 48, 6, P.wood[3]); b.r(0, 16, 48, 2, P.wood[4]); b.r(0, 22, 48, 16, P.wood[2]);
      for (let x = 4; x < 48; x += 8) b.r(x, 22, 1, 16, P.wood[1]);
      b.r(0, 37, 48, 2, P.wood[0]);
      // 진열 상품: 삽, 선물, 눈덩이
      b.r(3, 6, 2, 11, P.wood[2]); b.r(1, 2, 6, 5, '#c9d3dd'); b.r(1, 2, 6, 1, '#ffffff');
      b.r(36, 10, 8, 7, P.red[2]); b.r(39, 10, 2, 7, P.gold[2]); b.r(36, 12, 8, 1, P.gold[2]);
      b.r(10, 13, 4, 3, '#ffffff'); b.r(13, 12, 3, 3, P.snow[2]);
      // 간판 ("상점" 대신 동전 그림)
      b.r(17, 26, 14, 9, P.wood[0]); b.r(18, 27, 12, 7, P.gold[2]); b.r(22, 28, 4, 5, P.gold[3]); b.r(23, 29, 2, 3, P.gold[1]);
      if (down) {
        b.r(18, 11, 19, 7, '#623535'); b.r(26, 11, 10, 6, P.red[2]); b.r(27, 11, 1, 6, '#ffffff');
        b.r(21, 12, 6, 5, P.skin[0]); b.r(22, 14, 3, 1, '#1d1f2b');
        b.r(17, 10, 4, 7, hat); b.r(20, 11, 1, 6, '#ffffff'); b.p(17, 9, '#ffffff');
      } else if (throwing) {
        const x = throwing < 0 ? 12 : 34;
        for (let i = 0; i < 7; i++) b.r(x - throwing * (7 - i), 13 + i * 3, 4, 4, i > 4 ? '#fff7ed' : coat);
        b.r(x, 33, 3, 3, P.skin[0]);
      }
    });
  }
  function maptable() {
    return cached('maptable', 32, 24, (b) => {
      b.r(1, 2, 30, 14, P.wood[2]); b.r(1, 2, 30, 2, P.wood[3]);
      b.r(3, 4, 26, 10, '#e9dcbc'); b.r(3, 4, 26, 1, '#fff3d6');
      b.r(6, 6, 8, 5, '#9fd0ff'); b.r(16, 7, 10, 3, '#8ab879'); b.p(20, 8, P.red[2]); b.p(9, 8, P.red[2]); b.r(14, 8, 2, 1, '#7a6a52');
      b.r(3, 16, 3, 7, P.wood[1]); b.r(26, 16, 3, 7, P.wood[1]);
    });
  }
  // ----------------------------------------------------------- 전투 그림 (어드민 PNG ID: ball_*, grave)
  const BALL_COL = {
    basic: [P.snow[0], P.snow[3], P.snow[5]],
    stone: [P.stone[4], P.stone[2], P.stone[1]],
    ice: [P.ice[4], P.ice[2], P.ice[0]],
    firework: ['#ffe37a', '#ef6a5e', '#9c2430'],
    magma: ['#ffd166', '#f07a2a', '#9c2c14'],
    frost: ['#edffff', '#40d7fa', '#2657ad'],
    santa: ['#f7fcff', '#91b4ff', '#c9437d'],
    grinch: ['#f8ffd7', '#87da63', '#407858'],
    ult: [P.snow[0], P.ice[3], P.ice[1]]
  };
  /** 날아가는 눈덩이 (8x8, 궁극기는 12x12) */
  function ball(type = 'basic') {
    const big = type === 'ult', n = big ? 12 : 8, c = BALL_COL[type] || BALL_COL.basic;
    return cached('ball_' + type, n, n, (b) => {
      if (big) { b.r(3, 1, 6, 10, c[1]); b.r(1, 3, 10, 6, c[1]); b.r(2, 2, 8, 8, c[1]); b.r(3, 3, 3, 3, c[0]); b.r(7, 8, 3, 2, c[2]); b.r(8, 6, 2, 2, c[2]); b.p(5, 2, P.snow[0]); b.p(9, 4, P.snow[0]); return; }
      b.r(2, 1, 4, 6, c[1]); b.r(1, 2, 6, 4, c[1]);
      b.r(2, 2, 2, 2, c[0]); b.r(4, 5, 2, 1, c[2]); b.p(5, 4, c[2]);
      if (type === 'stone') { b.p(4, 3, P.stone[0]); b.p(2, 4, P.stone[1]); }
      if (type === 'firework') { b.p(4, 0, '#ffe37a'); b.p(5, 0, P.wood[2]); }
      if (['frost', 'ice', 'santa'].includes(type)) { b.p(3, 0, c[0]); b.p(6, 3, c[0]); b.p(3, 3, '#ffffff'); b.p(4, 4, '#ffffff'); }
      if (type === 'grinch') { b.p(2, 1, c[2]); b.p(5, 2, c[0]); b.p(4, 7, c[0]); }
      if (type === 'magma') { b.p(3, 4, '#ffe37a'); }
    });
  }
  /** 상점·툴바용 눈덩이 아이콘 (16x16) */
  function ballIcon(type) {
    const k = 'bico:' + type; if (!overrides['ball_' + type] && cache.has(k)) return cache.get(k);
    const cv = mk(16, 16), x = cv.getContext('2d'); x.imageSmoothingEnabled = false;
    x.drawImage(ball(type), 2, 2, 12, 12);
    if (!overrides['ball_' + type]) cache.set(k, cv);
    return cv;
  }
  /** 쓰러진 자리: 작은 눈무덤 */
  function grave() {
    return cached('grave', 16, 12, (b) => {
      b.r(2, 7, 12, 4, P.snow[2]); b.r(4, 6, 8, 2, P.snow[1]); b.r(3, 10, 10, 1, P.snow[4]);
      b.r(7, 1, 2, 7, P.wood[2]); b.r(5, 3, 6, 2, P.wood[2]); b.r(7, 1, 1, 6, P.wood[3]);
    });
  }
  const FX_COL = { basic: '#ffffff', stone: '#a2abc9', ice: '#a9d0ff', firework: '#ffcc68', magma: '#ff8346', frost: '#60eaff', santa: '#c6acff', grinch: '#a9f87d', ult: '#9dddff' };

  /** 가방 아이콘 (어드민 PNG ID: bag) */
  function bagIcon() {
    return cached('bag', 16, 16, (b) => {
      const d = P.wood[1], m = P.wood[2], l = P.wood[3], h = P.wood[4];
      b.r(5, 1, 6, 2, d); b.r(6, 0, 4, 1, d); b.r(6, 2, 4, 1, m);           // 끈 고리
      b.r(4, 3, 8, 2, d); b.r(5, 3, 6, 1, P.red[2]);                        // 묶은 입구 (빨간 리본)
      b.r(3, 5, 10, 9, m); b.r(2, 7, 12, 6, m); b.r(4, 14, 8, 1, m);        // 자루 몸통
      b.r(3, 6, 4, 5, l); b.r(4, 6, 2, 2, h);                               // 밝은 면
      b.r(10, 9, 3, 4, d); b.r(5, 13, 7, 1, d);                             // 그림자
      b.r(7, 8, 3, 3, P.gold[2]); b.p(8, 9, P.gold[3]);                    // 금 버클
    });
  }
  function crate(v = 0) {
    return cached(`crate_${v}`, 16, 18, (b) => {
      b.r(1, 4, 14, 13, P.wood[2]); b.r(1, 4, 14, 2, P.wood[3]); b.r(1, 4, 2, 13, P.wood[3]); b.r(13, 4, 2, 13, P.wood[1]);
      for (let k = 0; k < 10; k++) b.p(3 + k, 7 + k * 0.9, P.wood[1]);
      if (v === 0) { b.r(3, 1, 4, 4, '#ffffff'); b.r(7, 0, 4, 4, P.snow[1]); b.r(10, 2, 3, 3, '#ffffff'); }
      else { b.r(3, 2, 10, 3, P.gold[2]); b.p(5, 2, P.gold[3]); }
    });
  }

  // ----------------------------------------------------------- 아이템 아이콘 (16x16)
  const GRADE_SHOVEL = { common: ['#c9d3dd', '#8f9bb0'], rare: ['#7cc6ff', '#3f87c4'], epic: ['#c79bff', '#8a4fd8'], legend: ['#ffe37a', '#c98a1c'], angel: ['#ffffff', '#d8e6ff'] };
  function shovelIcon(grade = 'common') {
    return cached(`shovelicon_${grade}`, 16, 16, (b) => {
      const [hi, lo] = GRADE_SHOVEL[grade] || GRADE_SHOVEL.common;
      for (let k = 0; k < 8; k++) { b.p(11 - k, 2 + k, P.wood[2]); b.p(12 - k, 2 + k, P.wood[3]); }
      b.r(11, 1, 4, 2, P.wood[1]); b.r(12, 0, 2, 1, P.wood[1]);
      // 날
      b.r(1, 10, 6, 5, lo); b.r(2, 9, 5, 5, hi); b.p(1, 14, lo); b.r(5, 9, 2, 2, lo); b.p(2, 10, '#ffffff');
      if (grade === 'angel') { b.r(9, 0, 4, 1, P.gold[3]); }
    });
  }
  const ICONS = {
    gingerbread(b) { const c = '#b9692f', d = '#8a4a1f'; b.r(6, 1, 4, 4, c); b.r(5, 2, 6, 2, c); b.r(3, 5, 10, 3, c); b.r(5, 5, 6, 7, c); b.r(4, 11, 3, 4, c); b.r(9, 11, 3, 4, c); b.r(10, 5, 3, 3, d); b.r(10, 11, 2, 4, d); b.p(6, 3, '#2a1f2d'); b.p(9, 3, '#2a1f2d'); b.r(3, 6, 2, 1, '#ffffff'); b.r(11, 6, 2, 1, '#ffffff'); b.p(8, 7, P.red[2]); b.p(8, 9, '#4cc46a'); b.r(6, 4, 4, 1, '#ffffff'); },
    candycane(b) { for (let y = 5; y < 16; y++) b.r(6, y, 3, 1, Math.floor(y / 2) % 2 ? P.red[2] : '#ffffff'); b.r(6, 2, 6, 3, '#ffffff'); b.r(9, 2, 2, 3, P.red[2]); b.r(11, 4, 2, 4, '#ffffff'); b.r(11, 6, 2, 1, P.red[2]); b.p(7, 3, P.red[2]); },
    ornament(b) { b.r(7, 1, 2, 2, P.gold[1]); b.r(6, 2, 4, 2, P.gold[2]); for (let y = -5; y <= 5; y++) for (let x = -5; x <= 5; x++) if (x * x + y * y <= 26) b.p(8 + x, 9 + y, (x + y < -3) ? P.red[3] : (x + y > 4 ? P.red[1] : P.red[2])); b.r(3, 9, 10, 1, P.gold[2]); b.r(5, 6, 2, 2, '#ffd0c8'); },
    sock(b) { b.r(5, 1, 7, 3, '#ffffff'); b.r(5, 4, 6, 7, P.red[2]); b.r(5, 10, 8, 4, P.red[2]); b.r(10, 11, 4, 3, P.red[2]); b.r(5, 4, 2, 7, P.red[3]); b.r(11, 13, 3, 1, P.red[1]); b.r(5, 7, 6, 1, '#4cc46a'); b.r(12, 10, 2, 3, '#ffffff'); },
    bell(b) { b.r(6, 2, 4, 2, P.gold[2]); b.r(5, 4, 6, 3, P.gold[2]); b.r(4, 7, 8, 4, P.gold[2]); b.r(3, 11, 10, 2, P.gold[1]); b.r(5, 4, 2, 6, P.gold[3]); b.r(7, 13, 2, 2, P.gold[0]); b.r(4, 0, 3, 2, P.red[2]); b.r(9, 0, 3, 2, P.red[2]); b.r(7, 1, 2, 2, P.red[1]); },
    wreath(b) { for (let a = 0; a < 40; a++) { const ang = (a / 40) * Math.PI * 2; for (const r of [4, 5, 6]) b.p(Math.round(8 + Math.cos(ang) * r), Math.round(8 + Math.sin(ang) * r), (a + r) % 3 ? P.pine[3] : P.pine[4]); } [[4, 5], [11, 6], [6, 12], [12, 11]].forEach(([x, y]) => b.p(x, y, P.red[2])); b.r(6, 12, 4, 3, P.red[2]); b.p(5, 14, P.red[1]); b.p(10, 14, P.red[1]); },
    star(b) { b.r(7, 1, 2, 5, P.gold[2]); b.r(1, 6, 14, 3, P.gold[2]); b.r(4, 9, 8, 2, P.gold[2]); b.r(3, 11, 3, 3, P.gold[2]); b.r(10, 11, 3, 3, P.gold[2]); b.r(7, 2, 1, 6, P.gold[3]); b.r(2, 7, 6, 1, P.gold[3]); b.r(10, 8, 4, 1, P.gold[1]); },
    snowcrystal(b) { const c = '#bfe8ff', d = '#6fb8ee'; b.r(7, 1, 2, 14, c); b.r(1, 7, 14, 2, c); for (let k = 0; k < 5; k++) { b.p(3 + k, 3 + k, d); b.p(12 - k, 3 + k, d); b.p(3 + k, 12 - k, d); b.p(12 - k, 12 - k, d); } [[5, 1], [9, 1], [5, 14], [9, 14], [1, 5], [1, 9], [14, 5], [14, 9]].forEach(([x, y]) => b.p(x, y, c)); b.r(7, 7, 2, 2, '#ffffff'); },
    rudolphnose(b) { for (let y = -5; y <= 5; y++) for (let x = -5; x <= 5; x++) if (x * x + y * y <= 25) b.p(8 + x, 8 + y, (x + y < -3) ? '#ff8a7a' : (x + y > 4 ? '#a8141c' : '#e5262c')); b.r(5, 4, 3, 2, '#ffffff'); b.p(5, 6, '#ffd0c8'); },
    giftbox(b) { b.r(2, 6, 12, 9, '#3d6fd0'); b.r(2, 6, 4, 9, '#5f8fe8'); b.r(1, 4, 14, 3, '#5f8fe8'); b.r(7, 4, 2, 11, P.gold[2]); b.r(1, 5, 14, 1, P.gold[2]); b.r(3, 1, 4, 3, P.gold[2]); b.r(9, 1, 4, 3, P.gold[2]); b.p(4, 2, P.gold[0]); b.p(11, 2, P.gold[0]); b.r(11, 7, 3, 8, '#2b4f9e'); },
    snow(b) { for (let y = -4; y <= 3; y++) for (let x = -6; x <= 6; x++) if ((x * x) / 36 + ((y + 1) * (y + 1)) / 16 <= 1) b.p(8 + x, 10 + y, x + y < -2 ? '#ffffff' : P.snow[3]); },
    can(b) { b.r(4, 3, 8, 11, '#8a93a6'); b.r(4, 3, 8, 2, '#b8c0cf'); b.r(4, 3, 2, 11, '#a4adbe'); b.r(10, 5, 2, 9, '#666e80'); b.r(6, 7, 4, 4, '#c25b4a'); b.p(8, 6, '#545b6a'); b.p(9, 9, '#545b6a'); b.r(7, 12, 3, 1, '#545b6a'); },
    wetsock(b) { b.r(5, 1, 7, 3, '#c8ccd6'); b.r(5, 4, 6, 7, '#7c8aa0'); b.r(5, 10, 8, 4, '#7c8aa0'); b.r(10, 11, 4, 3, '#7c8aa0'); b.r(5, 4, 2, 7, '#94a1b6'); b.p(6, 15, '#7cc6ff'); b.p(11, 15, '#7cc6ff'); b.p(3, 8, '#7cc6ff'); },
    fakegift(b) { b.r(2, 6, 12, 9, '#8f8678'); b.r(2, 6, 4, 9, '#a39a8b'); b.r(1, 4, 14, 3, '#a39a8b'); b.r(7, 4, 2, 11, '#c4b89c'); b.r(1, 5, 14, 1, '#c4b89c'); b.r(4, 1, 3, 3, '#c4b89c'); b.r(9, 1, 3, 3, '#c4b89c'); b.r(10, 9, 2, 1, '#2a1f2d'); b.r(11, 10, 1, 2, '#2a1f2d'); b.p(10, 13, '#2a1f2d'); },
    frozenfish(b) { b.r(1, 3, 14, 11, '#cfeaff'); b.r(1, 3, 14, 2, '#ffffff'); b.r(3, 7, 7, 4, '#ff9b54'); b.r(9, 6, 3, 6, '#ff9b54'); b.r(4, 7, 5, 1, '#ffc08a'); b.p(4, 8, '#2a1f2d'); b.r(12, 6, 2, 2, '#e5783a'); b.r(12, 10, 2, 2, '#e5783a'); b.r(2, 12, 12, 1, '#9fd0ef'); },
    cursedorn(b) { b.r(7, 1, 2, 2, '#4a4060'); b.r(6, 2, 4, 2, '#6b5a8a'); for (let y = -5; y <= 5; y++) for (let x = -5; x <= 5; x++) if (x * x + y * y <= 26) b.p(8 + x, 9 + y, (x + y < -3) ? '#a77bd8' : (x + y > 4 ? '#3e2560' : '#6c40a8')); b.r(5, 8, 2, 2, '#ff4f6a'); b.r(9, 8, 2, 2, '#ff4f6a'); b.r(6, 12, 4, 1, '#2a1f2d'); },
    luckycoupon(b) { b.r(1, 4, 14, 9, '#ffe37a'); b.r(1, 4, 14, 1, '#fff4cc'); b.r(1, 12, 14, 1, '#c98a1c'); b.p(1, 8, null); for (let y = 5; y < 12; y += 2) b.p(10, y, '#c98a1c'); b.r(3, 7, 2, 2, '#4cc46a'); b.r(5, 6, 2, 2, '#4cc46a'); b.r(5, 8, 2, 2, '#4cc46a'); b.r(3, 9, 2, 2, '#4cc46a'); b.p(6, 11, '#2f8a44'); b.r(12, 6, 2, 5, P.red[2]); },
    mystkey(b) { for (let a = 0; a < 16; a++) { const ang = (a / 16) * Math.PI * 2; b.p(Math.round(5 + Math.cos(ang) * 3), Math.round(5 + Math.sin(ang) * 3), P.gold[1]); } b.r(7, 7, 7, 2, P.gold[2]); b.r(11, 9, 2, 3, P.gold[2]); b.r(13, 9, 1, 2, P.gold[1]); b.r(4, 3, 2, 1, P.gold[3]); b.r(10, 11, 1, 3, '#b46cff'); b.p(10, 15, '#b46cff'); }
  };
  function itemIcon(id) {
    if (overrides[id]) return overrides[id];
    if (/^shovel_/.test(id)) return shovelIcon(id.replace('shovel_', ''));
    return cached(`icon_${ICONS[id] ? id : 'unknown_' + id}`, 16, 16, (b) => {
      if (ICONS[id]) return ICONS[id](b);
      // 어드민에서 새로 추가한 아이템: 리본 꾸러미 + 이름 첫 색
      const h = H(id.length, id.charCodeAt(0) || 1, 7), col = rgbToHex(120 + h * 120, 80 + (1 - h) * 120, 140);
      b.r(3, 5, 10, 9, col); b.r(3, 5, 3, 9, shade(col, 1.2)); b.r(7, 5, 2, 9, '#ffffff'); b.r(2, 4, 12, 2, shade(col, 1.1)); b.r(5, 1, 6, 3, '#ffffff');
    });
  }
  /** 등급 빛이 들어간 24x24 아이콘 (가방·상점 칸용) */
  function itemCard(id, gradeColor, glow = 0) {
    const key = `card_${id}_${gradeColor || ''}_${glow}`;
    if (cache.has(key) && !overrides[id]) return cache.get(key);
    const cv = mk(24, 24), ctx = cv.getContext('2d'), b = brush(ctx);
    if (glow > 0 && gradeColor) {
      for (let y = -11; y <= 11; y++) for (let x = -11; x <= 11; x++) {
        const d = Math.sqrt(x * x + y * y); const lim = 6 + glow * 1.4;
        if (d > lim) continue;
        ctx.globalAlpha = Math.max(0, (1 - d / lim)) * (0.25 + glow * 0.12); b.p(12 + x, 12 + y, gradeColor);
      }
      ctx.globalAlpha = 1;
      if (glow >= 2) [[2, 4], [20, 3], [21, 19], [3, 20]].slice(0, glow).forEach(([x, y]) => { b.p(x, y, '#ffffff'); b.p(x + 1, y, gradeColor); b.p(x, y + 1, gradeColor); });
    }
    const icon = itemIcon(id);
    ctx.drawImage(icon, 0, 0, icon.width, icon.height, 4, 4, 16, 16);
    if (glow >= 4) { b.r(8, 0, 8, 1, P.gold[3]); b.p(7, 1, P.gold[2]); b.p(16, 1, P.gold[2]); b.r(8, 2, 8, 1, P.gold[1]); }
    if (!overrides[id]) cache.set(key, cv);
    return cv;
  }
  /** 동전 (앞: 트리, 뒤: 눈꽃) */
  function coin(side = 'front') {
    return cached(`coin_${side}`, 16, 16, (b) => {
      for (let y = -7; y <= 7; y++) for (let x = -7; x <= 7; x++) { const d = x * x + y * y; if (d > 50) continue; b.p(8 + x, 8 + y, d > 36 ? P.gold[1] : (x + y < -4 ? P.gold[3] : P.gold[2])); }
      if (side === 'front') { b.r(7, 3, 2, 2, P.gold[0]); b.r(6, 5, 4, 2, P.gold[0]); b.r(5, 7, 6, 2, P.gold[0]); b.r(4, 9, 8, 2, P.gold[0]); b.r(7, 11, 2, 2, P.gold[0]); }
      else { b.r(7, 3, 2, 10, P.gold[0]); b.r(3, 7, 10, 2, P.gold[0]); b.p(5, 5, P.gold[0]); b.p(10, 5, P.gold[0]); b.p(5, 10, P.gold[0]); b.p(10, 10, P.gold[0]); }
    });
  }
  /** 바닥에서 올라오는 등급 빛 (캐릭터 강화 / 획득 아이템) */
  function aura(ctx, x, y, color, glow, t, r = 9) {
    if (!glow || !color) return;
    const pulse = 0.75 + Math.sin(t * 4) * 0.25;
    ctx.save();
    for (let k = 0; k < 3; k++) {
      ctx.globalAlpha = (0.08 + glow * 0.04) * pulse * (1 - k * 0.28); ctx.fillStyle = color;
      const rr = r + k * 2 + glow, ry = Math.round(rr * 0.45);
      for (let j = -ry; j <= ry; j++) { const w = Math.round(rr * Math.sqrt(1 - (j * j) / (ry * ry + 0.01))); ctx.fillRect(Math.round(x - w), Math.round(y + j), w * 2, 1); }
    }
    ctx.globalAlpha = 0.9; ctx.fillStyle = glow >= 3 ? '#ffffff' : color;
    for (let k = 0; k < glow * 2; k++) {
      const ph = (t * 0.7 + k / (glow * 2)) % 1, ang = k * 2.4 + t;
      ctx.globalAlpha = 0.9 * (1 - ph);
      ctx.fillRect(Math.round(x + Math.cos(ang) * (r - 2)), Math.round(y - ph * 22), 1, 1);
    }
    ctx.restore();
  }

  // ----------------------------------------------------------- 광장 트리 (48x84)
  function bigTree(frame = 0, bare = false) {
    return cached(`bigtree_${bare ? 'bare' : frame}`, 52, 86, (b) => {
      b.r(22, 72, 8, 10, P.bark[1]); b.r(22, 72, 3, 10, P.bark[2]);
      // 화분/받침
      b.r(16, 78, 20, 7, P.red[1]); b.r(16, 78, 20, 2, P.red[2]); b.r(16, 80, 20, 1, P.gold[2]);
      const tiers = 5;
      for (let k = tiers - 1; k >= 0; k--) {
        const y0 = 6 + k * 13, y1 = y0 + 20, hm = 6 + (k + 1) * 4;
        for (let y = y0; y <= y1; y++) {
          const t = (y - y0) / (y1 - y0), half = Math.round(1 + t * hm);
          for (let x = 26 - half; x < 26 + half; x++) {
            const rel = (x - (26 - half)) / (half * 2);
            let c = rel < 0.3 ? P.pine[4] : rel < 0.62 ? P.pine[3] : rel < 0.85 ? P.pine[2] : P.pine[1];
            if (y >= y1 - 1 && x % 4 === 0) c = P.pine[0];
            b.p(x, y, c);
          }
        }
        for (let y = y0; y < y0 + 3; y++) { const t = (y - y0) / (y1 - y0), half = Math.round(1 + t * hm); for (let x = 26 - half; x < 26 + half; x++) if (y === y0 || H(x, y, k) < 0.5) b.p(x, y, x < 26 ? P.snow[0] : P.snow[2]); }
        // 가랜드 (금색 사선)
        for (let x = -hm + 3; x < hm - 2; x++) { const y = y1 - 6 + Math.round(x * 0.25); b.p(26 + x, y, P.gold[(x + k) % 2 ? 2 : 3]); }
      }
      if (bare) return;
      // 반짝이 전구 (프레임마다 색이 돎)
      const cols = [P.red[2], P.gold[3], '#5ab0ff', '#ff8ad0', '#7dff9a'];
      const R = seeded(77);
      for (let k = 0; k < 40; k++) {
        const y = 12 + Math.floor(R() * 60), half = Math.round(2 + ((y - 6) / 72) * 24);
        const x = 26 - half + 2 + Math.floor(R() * Math.max(1, half * 2 - 4));
        const c = cols[(k + frame) % cols.length];
        b.p(x, y, c); if (k % 4 === 0) { b.p(x + 1, y, shade(c, 0.6)); }
      }
      // 별
      b.r(24, 0, 5, 5, P.gold[2]); b.p(26, -1, P.gold[3]); b.r(22, 2, 9, 1, P.gold[2]); b.p(25, 1, P.gold[3]); b.p(26, 2, '#ffffff');
      // 밑 선물
      [[8, 76, P.red[2]], [36, 77, '#3d6fd0'], [12, 80, '#3f8a52'], [40, 81, P.gold[2]]].forEach(([x, y, c]) => { b.r(x, y, 7, 5, c); b.r(x + 3, y, 1, 5, '#ffffff'); b.r(x, y + 2, 7, 1, '#ffffff'); b.r(x, y, 7, 1, shade(c, 1.3)); });
    });
  }

  // ----------------------------------------------------------- 캐릭터 (16x24, 4방향 x 걷기 4프레임)
  /**
   * dir: 0 아래, 1 위, 2 왼쪽, 3 오른쪽   frame: 0~3 (0,2 = 서기 / 1,3 = 발 뻗기)
   * hat: 경기에서 배정된 팀 색 (모자·목도리·옷의 포인트).
   */
  const winterAnimals = [
    // fur, shadow, muzzle, ear inside, ear shape, tail
    ['#f0e9f6','#b6a5ca','#fff7fc','#f3a5b9','rabbit','puff'],
    ['#565166','#342f43','#afa6c0','#f5a69e','cat','long'],
    ['#f1edf4','#615871','#fff8ef','#898096','round','none'],
    ['#424d70','#273251','#f4f3fd','#f9c869','none','none'],
    ['#b87955','#83523d','#ffe0a9','#f1b993','deer','short'],
    ['#97a3c1','#64718f','#e2e9f4','#c2c7df','cat','brush'],
    ['#e1edf6','#9aafc9','#fffafd','#b2c3dd','round','puff'],
    ['#cf794f','#874d41','#fff0c9','#ffd59d','cat','ring']
  ];
  const tailoredCoats = [
    ['#41435e','#c2c7ea','#faf5ed','#b65061'], ['#375578','#a1c0dd','#e8f3fd','#edbd79'],
    ['#c9a887','#fff2cc','#faf8f3','#657c81'], ['#913f61','#eda4bb','#ffe8e5','#f2c675'],
    ['#5896b3','#a9e8ed','#f2ffff','#ec8281']
  ];
  function character(hat = '#e5483f', dir = 0, frame = 0, outfit) {
    if (overrides.char && outfit && Avatar.key(outfit) === '0_0_0_0_0') outfit = null;
    const key = outfit ? `outfit_${hat}_${dir}_${frame}_${Avatar.key(outfit)}` : `char_${hat}_${dir}_${frame}`;
    return cached(key, 20, 28, (b) => {
      const ox = 2, oy = 2;                 // 외곽선 여유
      const side = dir >= 2, flip = dir === 2;
      const X = (x) => ox + (flip ? 15 - x : x);
      const px = (x, y, c) => b.p(X(x), oy + y, c);
      const rx = (x, y, w, h, c) => { for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) px(x + i, y + j, c); };
      const bob = frame % 2 === 1 ? 1 : 0;   // 걸을 때 몸이 살짝 내려감
      const step = frame === 1 ? 1 : frame === 3 ? -1 : 0;
      const hatC = [shade(hat, 1.3), hat, shade(hat, 0.78), shade(hat, 0.58)];
      const sk = P.skin, hr = P.hair;
      const tailoring = tailoredCoats[outfit?.coat - 11], animal = winterAnimals[outfit?.style - 6];
      const advanced = tailoring?.[0] || ['#903e79', '#448fbd', '#b14f40', '#3aa384', '#655c9a', '#5077bb'][outfit?.coat - 5];
      const ct = advanced ? [.45,.69,.9,1.2,1.56].map(n => shade(advanced,n)) : [P.coat, ['#14282a','#263c37','#35534c','#597164','#829882'], ['#302437','#50394a','#684c5d','#986f73','#bc9292'], ['#21203e','#363759','#494c77','#636a99','#858fba'], ['#5f3c28','#896035','#ae783a','#ce974c','#e6bd78']][outfit?.coat || 0] || P.coat;
      const scarf = ['#df688d','#6ccbe5','#448f7c','#af99eb','#f0af58'][outfit?.scarf - 5] || (outfit ? hatC[2] : '#4a5a8c'), scarfHi = outfit?.scarf >= 5 ? shade(scarf,1.4) : outfit ? hatC[0] : '#5f72aa';
      const glove = outfit ? hatC[3] : P.red[2], gloveHi = outfit ? hatC[1] : P.red[3];
      const tail = animal?.[5];
      if (outfit?.style === 5) { rx(1,17,6,4,'#ab603e'); rx(0,18,4,3,'#d7854f'); rx(0,18,2,2,'#ffdfac'); }
      else if (animal && tail !== 'none') {
        const [fur,shadow,tip] = animal, x = dir === 1 ? 12 : 1, y = 17 + bob;
        if (tail === 'long') { rx(x-1,y-4,2,6,fur); rx(x,y,4,2,shadow); px(x-1,y-4,tip); }
        else if (tail === 'puff' || tail === 'short') { rx(x,y,4,3,shadow); rx(x+1,y-1,3,3,tip); }
        else { rx(x-1,y,5,3,shadow); rx(x,y-1,4,3,fur); rx(x-1,y,2,2,tip); if (tail === 'ring') rx(x+2,y-1,1,3,shadow); }
      }
      // --- 다리/부츠
      if (!side) {
        const lY = step === 1 ? -1 : 0, rY = step === -1 ? -1 : 0;
        rx(5, 19 + lY, 3, 3, '#3a3f5c'); rx(8, 19 + rY, 3, 3, '#3a3f5c');
        rx(5, 21 + lY, 3, 2, '#5b3b2b'); rx(8, 21 + rY, 3, 2, '#5b3b2b');
        px(5, 21 + lY, '#7a5038'); px(8, 21 + rY, '#7a5038');
      } else {
        const a = step * 2;
        rx(6 + a, 19, 3, 3, '#3a3f5c'); rx(7 - a, 19, 3, 3, '#30344d');
        rx(6 + a, 21, 4, 2, '#5b3b2b'); rx(7 - a, 21, 4, 2, '#4a2f22');
      }
      // --- 몸통 (크림색 패딩 코트 + 털 트림)
      const bY = 12 + bob;
      if (!side) {
        rx(4, bY, 8, 8, ct[3]); rx(4, bY, 2, 8, ct[4]); rx(10, bY, 2, 8, ct[2]);
        rx(4, bY + 7, 8, 1, ct[1]);                // 밑단
        rx(4, bY + 3, 8, 1, ct[2]);                // 퀼팅 줄
        if (dir === 0) { rx(7, bY + 1, 2, 6, ct[2]); px(7, bY + 2, P.gold[2]); px(7, bY + 5, P.gold[2]); }
        // 목도리
        if (outfit?.scarf !== 2) {
          const tail = dir === 0 ? 9 : 5, stripes = outfit?.scarf === 1;
          rx(4, bY, 8, 2, scarf); rx(4, bY, 8, 1, scarfHi);
          rx(tail, bY + 2, stripes ? 3 : 2, stripes ? 5 : 3, scarf);
          if (stripes) { rx(tail, bY + 3, 3, 1, '#f2e4cd'); rx(tail, bY + 5, 3, 1, '#f2e4cd'); }
        }
        // 팔 + 벙어리장갑 (걸을 때 앞뒤로 흔들림)
        const aL = step === 1 ? 1 : step === -1 ? -1 : 0;
        rx(2, bY + 1 + aL, 2, 5, ct[2]); rx(12, bY + 1 - aL, 2, 5, ct[2]);
        px(2, bY + 1 + aL, ct[3]); px(13, bY + 1 - aL, ct[1]);
        rx(2, bY + 6 + aL, 2, 2, glove); rx(12, bY + 6 - aL, 2, 2, glove);
        px(2, bY + 6 + aL, gloveHi);
      } else {
        rx(5, bY, 7, 8, ct[3]); rx(5, bY, 2, 8, ct[4]); rx(10, bY, 2, 8, ct[2]);
        rx(5, bY + 7, 7, 1, ct[1]); rx(5, bY + 3, 7, 1, ct[2]);
        if (outfit?.scarf !== 2) {
          rx(5, bY, 7, 2, scarf); rx(5, bY, 7, 1, scarfHi); rx(4, bY + 1, 2, 4, scarf);
          if (outfit?.scarf === 1) rx(4, bY + 3, 2, 1, '#f2e4cd');
        }
        const sw = step;
        rx(7 + sw, bY + 2, 3, 5, ct[2]); px(7 + sw, bY + 2, ct[3]);
        rx(7 + sw, bY + 6, 3, 2, glove); px(7 + sw, bY + 6, gloveHi);
      }
      if (outfit) { rx(side ? 9 : (dir === 1 ? 7 : 5), bY + 5, 2, 2, hatC[1]); if (outfit.coat === 1 && dir === 0) rx(7, bY + 5, 2, 1, '#dfba80'); }
      if (tailoring) {
        const [,lapel,shirt,button] = tailoring, sailor = outfit.coat === 15;
        if (dir === 0) {
          rx(6,bY+1,4,3,shirt); rx(7,bY+4,2,1,shirt);
          rx(5,bY+2,1,3,lapel); px(6,bY+4,lapel); rx(10,bY+2,1,3,lapel); px(9,bY+4,lapel);
          if (sailor) { rx(5,bY+1,6,1,lapel); rx(7,bY+4,2,2,button); }
          else { px(7,bY+6,button); if (outfit.coat === 12) { px(9,bY+5,button); px(9,bY+6,button); } else rx(10,bY+3,1,1,shirt); }
        } else if (side) {
          rx(10,bY+1,2,3,shirt); rx(10,bY+3,1,3,lapel); px(11,bY+6,button);
          if (sailor) rx(4,bY+1,6,2,lapel);
        } else { rx(7,bY+2,1,5,ct[0]); rx(5,bY+1,6,sailor?4:1,lapel); if (sailor) rx(6,bY+3,4,1,shirt); }
      }
      if (outfit?.scarf === 3) { const x = side ? 4 : dir === 1 ? 5 : 10; rx(x, bY + 1, 2, 7, scarf); rx(x, bY + 7, 2, 1, scarfHi); }
      if (outfit?.scarf === 4) { rx(4, bY - 1, 8, 3, scarf); rx(4, bY - 1, 8, 1, scarfHi); }
      if (outfit?.coat === 10) { rx(4, bY + 1, 2, 6, '#7e73cf'); rx(11, bY + 1, 2, 6, '#7e73cf'); px(6, bY + 4, '#ffefa9'); px(10, bY + 6, '#defbff'); px(5, bY + 6, '#a8eaff'); }
      if (outfit?.scarf >= 5 && outfit.scarf <= 10) { const len = outfit.scarf - 3; for (let j = 0; j < len; j++) { rx(9 + j % 2, bY + j, 3, 1, outfit.scarf === 10 ? ['#b5ffff','#6fd8ff','#8b8af4','#ead8ff'][j % 4] : outfit.scarf === 9 ? ['#ff8b8b','#ffe487','#7ce694','#8fd3ff','#dda3ff'][j % 5] : j % 2 ? scarfHi : scarf); } }
      if (outfit?.scarf === 11) {
        const x = side ? 4 : dir === 1 ? 5 : 9;
        rx(4,bY,8,2,'#b95b55'); rx(x,bY+1,3,6,'#d38167');
        for (let j = 1; j < 7; j += 2) rx(x,bY+j,3,1,'#f2b17e');
        rx(x+1,bY+1,1,6,'#884753');
      }
      if (outfit?.scarf >= 12) {
        const neck = side ? 10 : 7, c = ['#6255ad','#fbc45f','#5bccb6'][outfit.scarf-12];
        rx(side?5:4,bY,side?7:8,1,c);
        if (outfit.scarf === 14) { rx(side?4:5,bY+1,side?4:6,2,c); rx(side?4:5,bY+2,2,3,'#acfae2'); }
        else if (dir !== 1 && outfit.scarf === 13) { rx(neck-1,bY+1,4,2,c); px(neck+1,bY+2,'#945f3b'); }
        else if (dir !== 1) { rx(neck,bY+1,2,4,c); px(neck,bY+3,'#fff5b5'); }
        else rx(6,bY+1,4,1,c);
      }
      // --- 머리 (큰 머리 = 귀여운 비율)
      const hY = 2 + bob;
      if (dir === 0) {
        rx(3, hY + 3, 10, 8, sk[0]); rx(3, hY + 9, 10, 2, sk[1]); rx(11, hY + 3, 2, 8, sk[1]);
        rx(3, hY + 3, 10, 2, hr[1]); px(3, hY + 5, hr[1]); px(12, hY + 5, hr[1]); px(5, hY + 5, hr[1]); px(10, hY + 5, hr[0]);
        rx(3, hY + 6, 1, 3, hr[1]); rx(12, hY + 6, 1, 3, hr[0]);
        // 눈 (반짝이 포함), 볼터치, 입
        rx(5, hY + 6, 2, 2, '#1d1f2b'); rx(9, hY + 6, 2, 2, '#1d1f2b'); px(5, hY + 6, '#ffffff'); px(9, hY + 6, '#ffffff');
        rx(4, hY + 8, 2, 1, '#ff9c9c'); rx(10, hY + 8, 2, 1, '#ff9c9c');
        px(7, hY + 9, sk[3]); px(8, hY + 9, sk[3]);
      } else if (dir === 1) {
        rx(3, hY + 3, 10, 8, hr[1]); rx(3, hY + 3, 3, 8, hr[2]); rx(10, hY + 3, 3, 8, hr[0]);
        rx(4, hY + 9, 8, 2, hr[0]); px(6, hY + 7, hr[2]); px(9, hY + 6, hr[0]);
      } else {
        rx(4, hY + 3, 9, 8, sk[0]); rx(4, hY + 9, 9, 2, sk[1]);
        rx(3, hY + 3, 6, 8, hr[1]); rx(3, hY + 3, 2, 8, hr[0]); rx(9, hY + 3, 4, 2, hr[1]); px(12, hY + 5, hr[1]);
        px(7, hY + 6, sk[1]);                                   // 귀
        rx(10, hY + 6, 2, 2, '#1d1f2b'); px(10, hY + 6, '#ffffff');
        px(13, hY + 7, sk[1]);                                  // 코
        rx(11, hY + 8, 2, 1, '#ff9c9c');
      }
      if (outfit?.style === 1) {
        if (side) { rx(2, hY + 7, 3, 8, hr[1]); px(2, hY + 14, hr[2]); }
        else { rx(2, hY + 7, 2, 8, hr[1]); rx(12, hY + 7, 2, 8, hr[0]); px(2, hY + 14, hatC[1]); px(13, hY + 14, hatC[1]); }
      }
      if (outfit?.style === 2) {
        // A fur-lined explorer hood and dark skin, visible from each facing.
        rx(2,hY+4,2,7,'#a87950'); rx(12,hY+4,2,7,'#826044');
        rx(4,hY+6,8,4,dir === 1 ? '#583e38' : '#ae755b');
        if (dir !== 1) { rx(side?9:5,hY+6,side?3:6,2,'#324455'); rx(side?10:5,hY+6,2,1,'#95d5dc'); }
      } else if (outfit?.style === 3) {
        rx(3,hY+4,10,6,'#caf0fb'); rx(4,hY+9,8,2,'#a6d7ed'); rx(4,hY+5,5,4,'#f3fcff');
        if (dir !== 1) { if (!side) px(5,hY+6,'#294250'); px(side?11:10,hY+6,'#294250'); rx(side?11:7,hY+8,3,1,'#f49449'); }
        if (!tailoring) { rx(3,bY+7,10,2,'#a9d4db'); rx(4,bY+6,8,2,'#effaff'); rx(5,bY+9,6,1,'#91b9cb'); }
      } else if (outfit?.style === 4) {
        rx(2,hY+4,12,7,'#39566a'); rx(3,hY+4,10,5,'#bcced7'); rx(4,hY+5,8,4,'#203846');
        if (dir !== 1) { rx(side?9:5,hY+6,2,2,'#86ffde'); if (!side) rx(9,hY+6,2,2,'#86ffde'); }
        else rx(6,hY+6,4,2,'#79a8b6');
        if (!tailoring) { rx(5,bY+3,6,4,'#456476'); px(7,bY+5,'#86ffde'); }
      } else if (outfit?.style === 5) {
        rx(2,hY+5,12,5,'#c87345'); rx(4,hY+9,8,2,'#eea56e');
        if (dir !== 1) { rx(side?9:6,hY+8,side?5:4,3,'#ffdeb4'); px(side?13:8,hY+9,'#322833'); px(10,hY+6,'#37262a'); if (!side) px(5,hY+6,'#37262a'); }
        else rx(6,hY+8,4,2,'#e38b51');
      }
      if (animal) {
        const [fur,shadow,muzzle] = animal, style = outfit.style;
        rx(side?4:3,hY+2,side?9:10,9,fur); rx(4,hY+1,8,2,fur);
        rx(side?4:5,hY+9,7,2,shadow);
        if (dir === 1) {
          rx(5,hY+7,6,2,shadow);
          if (style === 10 || style === 13) rx(6,hY+7,4,2,muzzle);
        } else {
          if (style === 9) {
            rx(side?8:4,hY+5,side?5:8,4,muzzle); rx(side?10:6,hY+4,4,2,muzzle);
          } else {
            rx(side?9:5,hY+8,side?5:6,3,muzzle);
            if (style === 8 || style === 13) for (const x of side?[9]:[4,9]) rx(x,hY+5,3,3,style===8?shadow:muzzle);
            if (style === 6 || style === 12) { px(side?12:4,hY+8,'#f3a9bc'); if (!side) px(11,hY+8,'#f3a9bc'); }
            if (style === 10) { px(side?9:4,hY+7,muzzle); px(11,hY+7,muzzle); }
            if (style === 11) rx(side?12:6,hY+8,side?3:4,1,muzzle);
          }
          for (const x of side?[10]:[5,10]) { rx(x,hY+6,1,2,'#262737'); px(x,hY+6,style===7?'#aae5a1':'#30364e'); }
          const snout = side?13:7;
          rx(snout,hY+9,style===9?3:2,1,style===9?'#f4aa5e':style===10?'#d45758':'#4e3648');
          if (style===7 && !side) { rx(2,hY+8,2,1,muzzle); rx(12,hY+8,2,1,muzzle); }
          if (style===6) px(snout,hY+10,'#ffffff');
        }
      }
      if (outfit?.accessory === 2 && dir !== 1) {
        rx(side?8:3,hY+5,side?5:10,3,'#473b56'); rx(side?9:4,hY+6,side?3:8,1,'#b9aefa'); if (!side) px(8,hY+6,'#f7d29a');
      }
      if (outfit?.accessory === 3) {
        const x = side ? 10 : 5; rx(x,bY+3,1,3,'#eeffff'); rx(x-1,bY+4,3,1,'#9ef7f1');
      }
      if (outfit?.accessory === 4) {
        if (dir === 0) { rx(4,bY+1,1,6,'#724d3d'); rx(10,bY+1,1,6,'#724d3d'); }
        else { const x = side ? 2 : 4; rx(x,bY+1,side?4:8,8,'#513c38'); rx(x+1,bY+2,side?2:6,6,'#a87352'); rx(x+1,bY+5,side?2:6,1,'#f4c386'); }
      }
      if (outfit?.accessory === 1) {
        for (const x of side ? [5] : [2,11]) { rx(x,hY+5,3,4,'#61778c'); rx(x,hY+5,2,2,'#c5edee'); }
      }
      function drawHat() {
      if (outfit?.hat === 11) {
        if (!animal && outfit.style !== 5) { rx(4,hY+2,8,2,hr[1]); rx(5,hY+1,6,1,hr[2]); }
        return;
      }
      if (outfit?.hat >= 12) {
        if (outfit.hat === 12) { rx(4,hY-1,8,2,'#7968b3'); rx(2,hY+1,12,3,'#a797da'); rx(3,hY+3,10,1,'#57498e'); px(8,hY-1,'#efe8ff'); }
        else if (outfit.hat === 13) { rx(4,hY-1,8,2,'#9b8064'); rx(3,hY+1,10,3,'#c1a885'); rx(side?10:4,hY+3,side?6:9,2,'#665244'); rx(5,hY+1,5,1,'#ead1a6'); }
        else { rx(4,hY+1,8,3,'#f1b65f'); for (const x of [4,7,10]) rx(x,hY-1,2,3,'#ffdf86'); px(8,hY+2,'#d96991'); rx(4,hY+3,8,1,'#ba7747'); }
        return;
      }
      if (outfit?.hat === 2) {
        rx(3, hY + 1, 10, 3, hatC[1]); rx(5, hY - 1, 8, 2, hatC[2]); rx(8, hY - 2, 5, 2, hatC[1]);
        rx(2, hY + 3, 12, 2, '#f4f8fd'); rx(11, hY - 2, 3, 2, '#ffffff');
        return;
      }
      // --- 비니 모자 (팀 색) + 방울
      const capW = side ? 11 : 12, capX = side ? 3 : 2;
      for (let y = 0; y < 5; y++) {
        const inset = y === 0 ? 3 : y === 1 ? 1 : 0;
        for (let x = capX + inset; x < capX + capW - inset; x++) {
          const rel = (x - capX) / capW;
          let c = rel < 0.3 ? hatC[0] : rel < 0.7 ? hatC[1] : hatC[2];
          if ((x + y) % 3 === 0 && y > 0) c = hatC[Math.min(3, (rel < 0.7 ? 1 : 2) + 1)];   // 니트 결
          px(x, hY - 1 + y, c);
        }
      }
      rx(capX, hY + 3, capW, 2, '#f4f8fd'); rx(capX, hY + 4, capW, 1, '#c9d7ea');   // 하얀 접단
      if (outfit?.hat >= 4) {
        const h = outfit.hat, c = ['#cbac85','#8af2ff','#201f3b','#73ffd3','#ffdf78','#f4f8ff'][h - 4];
        if (h === 4 || h === 9) { for (let j = 0; j < 4; j++) { px(4 - j, hY + 1 - j, c); px(11 + j, hY + 1 - j, c); px(4 - j, hY - j, c); px(11 + j, hY - j, c); } }
        else if (h === 5) { rx(3, hY + 1, 10, 3, c); for (const x of [3,7,11]) rx(x, hY - 2, 2, 3, c); px(8,hY+2,'#fff3a2'); }
        else if (h === 6) { rx(4,hY-3,8,6,c); rx(2,hY+2,12,2,c); rx(4,hY+1,8,1,hatC[0]); }
        else if (h === 7) { rx(2,hY,2,7,c); rx(12,hY,2,7,c); rx(4,hY-1,8,2,c); }
        else if (h === 10) { rx(3,hY+1,10,3,'#8060b6'); rx(4,hY,8,2,'#aeafff'); [4,7,10].forEach((x,i) => { rx(x,hY-1-(i%2),2,3,'#ffdda2'); px(x+1,hY-1-(i%2),'#fff9d8'); }); px(8,hY+2,'#b8ffff'); }
        else { rx(7,hY-3,2,6,c); rx(5,hY-1,6,2,c); }
        return;
      }
      if (outfit?.hat === 3) { rx(7, hY, 1, 3, '#f4f8fd'); rx(6, hY + 1, 3, 1, '#f4f8fd'); return; }
      if (outfit?.hat === 1) {
        rx(capX, hY + 3, 3, 6, hatC[2]); rx(capX + 1, hY + 5, 1, 4, '#e9d9b7');
        if (!side) { rx(capX + capW - 3, hY + 3, 3, 6, hatC[2]); px(capX + capW - 2, hY + 8, '#e9d9b7'); }
        return;
      }
      const pomX = side ? 4 : 7;
      rx(pomX, hY - 3, 3, 3, '#ffffff'); px(pomX + 2, hY - 1, '#c9d7ea'); px(pomX, hY - 3, '#ffffff');
      }
      drawHat();
      // Ears flank the hat instead of disappearing underneath it.
      const ears = animal || (outfit?.style === 5 ? ['#d77e4b','#a85a43','#ffdeb4','#ffe0b8','cat'] : null);
      if (ears && ears[4] !== 'none') {
        const [fur,shadow,,inside,shape] = ears;
        for (const x of side ? [2] : [1,12]) {
          if (shape === 'rabbit') { rx(x,hY-3,3,7,fur); rx(x+1,hY-2,1,5,inside); px(x,hY+3,shadow); }
          else if (shape === 'round') { rx(x+1,hY-1,3,5,shadow); rx(x,hY,4,3,shadow); rx(x+1,hY,2,2,inside); }
          else if (shape === 'deer') { rx(x,hY+1,4,3,fur); rx(x,hY+1,2,1,inside); rx(x+1,hY-3,1,5,'#745843'); px(x,hY-2,'#bc966c'); px(x+2,hY-2,'#bc966c'); }
          else { rx(x,hY-2,2,5,shadow); rx(x+1,hY-1,2,4,fur); rx(x+1,hY,1,2,inside); }
        }
      }
      const extra = outfit?.accessory;
      if (extra === 5 && dir !== 1) {
        for (const x of side ? [9] : [4,9]) { rx(x,hY+5,4,1,'#d19f6b'); rx(x,hY+6,1,2,'#ffdf9b'); rx(x+3,hY+6,1,2,'#ab754c'); rx(x,hY+8,4,1,'#dca975'); }
        if (!side) px(8,hY+6,'#fff4d5');
      } else if (extra === 6) {
        const x=side?4:dir===1?12:3; rx(x,hY+7,1,4,'#ffc460'); rx(x-1,hY+9,3,1,'#ffef98');
      } else if (extra === 7) {
        if (dir !== 1) { const x=side?9:6; rx(x,bY+4,5,4,'#353747'); rx(x+1,bY+4,3,1,'#b5bad0'); rx(x+2,bY+5,2,2,'#7bd8e6'); }
        else { rx(5,bY+2,1,5,'#4c4155'); rx(8,bY+2,1,5,'#4c4155'); }
      } else if (extra === 8) {
        const x=side?7+step:12, y=bY+6+(side?0:step); rx(x,y,2,2,'#dfdfef'); px(x,y,'#fdf7ce');
      } else if (extra === 9 || extra === 11) {
        const x=side?2:dir===1?10:11, y=bY+(extra===9?5:7);
        rx(x+1,y-2,3,3,extra===9?'#ffd3e2':'#805744'); rx(x,y,5,4,extra===9?'#dc6a94':'#a47559');
        rx(x+1,y+1,3,2,extra===9?'#f6a7bb':'#dfb981'); px(x+2,y+1,'#fff3be');
      } else if (extra === 10) {
        const x=side?4:dir===1?10:4; rx(x,hY+1,2,4,'#f8de9d'); rx(x+1,hY+3,2,2,'#f8de9d'); px(x+2,hY+4,'#fff5c5');
      } else if (extra === 12) {
        const x=side?9:dir===1?6:5; rx(x,bY+5,3,1,'#d6f8ff'); rx(x+1,bY+4,1,3,'#8ee9ef'); px(x+1,bY+5,'#fff');
      }
    });
  }

  /** 캐릭터 그림자 + 스프라이트 (발 위치 기준) */
  function drawCharacter(ctx, x, y, hat, dir, frame, alpha = 1, outfit) {
    shadowBlob(ctx, Math.round(x), Math.round(y), 5, 2, 0.25 * alpha);
    const s = character(hat, dir, frame, outfit);
    if (alpha < 1) { ctx.save(); ctx.globalAlpha = alpha; }
    ctx.drawImage(s, Math.round(x - s.width / 2), Math.round(y - s.height + 2));
    if (alpha < 1) ctx.restore();
  }

  // ----------------------------------------------------------- 오브젝트 그리기 (발 위치 = 타일 아래쪽 가운데)
  function objectSprite(o, t = 0) {
    switch (o.t) {
      case 'tree': return { img: tree(o.v, o.deco), dx: -8, dy: -30, shadow: [16, 44, 9, 3] };
      case 'bush': return { img: bush(o.v), dx: -1, dy: -2 };
      case 'rock': return { img: rock(o.v), dx: 0, dy: 0 };
      case 'pile': return { img: o.full === false ? hole(o.v) : pile(o.v), dx: -1, dy: 0 };
      case 'tuft': return { img: tuft(o.v), dx: 0, dy: 0 };
      case 'fenceH': return { img: fence('H'), dx: 0, dy: -3 };
      case 'fenceV': return { img: fence('V'), dx: 0, dy: -2 };
      case 'lamp': return { img: lamp(), dx: 0, dy: -18, shadow: [8, 32, 4, 2] };
      case 'flag': return { img: flag(o.color), dx: 0, dy: -20 };
      case 'deco': return { img: deco(o.v, o.c || 0), dx: 0, dy: -4 };
      case 'cabin': return { img: cabin(o.color), dx: -4, dy: -32, foot: 32, shadow: [36, 64, 34, 4] };
      case 'safe': return { img: safe(o.color), dx: 0, dy: -2 };
      case 'snowman': return { img: snowman(o.color, o.melt || 0), dx: -2, dy: -12, shadow: [10, 28, 7, 2] };
      case 'bigtree': return { img: bigTree(Math.floor(t * 2) % 5), dx: -2, dy: -53, foot: 32, shadow: [26, 82, 22, 4] };
      case 'captureTree': return { img: bigTree(0, true), dx: o.team ? -10 : -2, dy: o.team ? -69 : -53, foot: o.team ? 16 : 32, shadow: [26, 82, 22, 4] };
      case 'hqroof': return { img: hqRoof(o.color), dx: -4, dy: -30, foot: 145, roof: true };
      case 'hqfront': return { img: hqFront(o.color), dx: 0, dy: -32, foot: 16 };
      case 'hqback': return { img: hqBack(o.color), dx: 0, dy: -26, foot: 16 };
      case 'hqside': return { img: hqSide(o.v || 0), dx: 0, dy: 0, foot: 0 };
      case 'vault': return { img: vault(o.color, o.vaultLooks?.[0], o.vaultLooks?.[1], o.openCoins), dx: -5, dy: -23, shadow: [21, 36, 18, 2] };
      case 'counter': return { img: counter(o.keeper?.hp === 0, o.keeper?.throwing ? o.keeper.dir === 2 ? -1 : 1 : 0, o.keeper?.tier), dx: 0, dy: -24 };
      case 'maptable': return { img: maptable(), dx: 0, dy: -8, shadow: [16, 22, 14, 2] };
      case 'crate': return { img: crate(o.v || 0), dx: 0, dy: -2 };
      default: return null;
    }
  }

  /** 어드민 PNG로 그림 교체 (이름: tree_0, bush_0, cabin_#e5483f ... 또는 char) */
  function override(name, img) {
    const cv = mk(img.width, img.height); cv.getContext('2d').drawImage(img, 0, 0); overrides[name] = cv;
  }

  // ----------------------------------------------------------- 6단계: 팀 색 테두리 · 엔젤 링 · 강화 빛 · 덫
  /** 캐릭터 모양 그대로 한 가지 색으로 칠한 그림 (팀 색 테두리, 맞을 때 빨간 깜빡임) */
  function silhouette(hat, dir, frame, color, outfit) {
    const key = `sil_${hat}_${dir}_${frame}_${color}_${outfit ? Avatar.key(outfit) : ''}`;
    if (cache.has(key)) return cache.get(key);
    const src = character(hat, dir, frame, outfit), cv = mk(src.width, src.height), x = cv.getContext('2d');
    x.drawImage(src, 0, 0); x.globalCompositeOperation = 'source-in'; x.fillStyle = color; x.fillRect(0, 0, cv.width, cv.height);
    cache.set(key, cv); return cv;
  }
  /** 팀 색 테두리를 두른 캐릭터 */
  function drawOutlined(ctx, x, y, hat, dir, frame, color, alpha = 1, outfit) {
    const s = character(hat, dir, frame, outfit), o = silhouette(hat, dir, frame, color, outfit);
    const X = Math.round(x - s.width / 2), Y = Math.round(y - s.height + 2);
    shadowBlob(ctx, Math.round(x), Math.round(y), 5, 2, 0.25 * alpha);
    ctx.save(); ctx.globalAlpha = alpha * 0.95;
    ctx.drawImage(o, X - 1, Y); ctx.drawImage(o, X + 1, Y); ctx.drawImage(o, X, Y - 1); ctx.drawImage(o, X, Y + 1);
    ctx.globalAlpha = alpha; ctx.drawImage(s, X, Y); ctx.restore();
  }
  function tintOver(ctx, x, y, hat, dir, frame, color, a, outfit) {
    const s = character(hat, dir, frame, outfit), o = silhouette(hat, dir, frame, color, outfit);
    ctx.save(); ctx.globalAlpha = a; ctx.drawImage(o, Math.round(x - s.width / 2), Math.round(y - s.height + 2)); ctx.restore();
  }
  /** 강화 단계(1~10) 빛: 단계가 오를수록 진해지고, 10단계는 엔젤 */
  const LV_COL = ['#c9d3dd', '#bfe3ff', '#9fd4ff', '#7cc6ff', '#a9a0ff', '#c79bff', '#ffb3e6', '#ffd36b', '#ffc83d', '#fff6d6'];
  function levelLook(lv) {
    lv = Math.max(1, Math.min(10, lv | 0));
    return { color: LV_COL[lv - 1], glow: lv <= 1 ? 0 : Math.min(4, (lv - 1) * 4 / 9), angel: lv >= 10 };
  }
  /** 머리 위 엔젤 링 (도트 타원, 반짝임) */
  const emotes = {
    '❤️': ['하트', '#ff7291', ['.##...##.','####.####','#########','#########','.#######.','..#####..','...###...','....#....']],
    '😠': ['화남', '#ff9076', ['..#####..','.#######.','##.###.##','###.#.###','#########','###...###','##.###.##','.#######.','..#####..']],
    '👍': ['엄지척', '#ffd691', ['...##....','...##....','...##....','..#######','..#######','#########','########.','#######..','..#####..']],
    '😛': ['메롱', '#ffd669', ['..#####..','.#######.','##.###.##','#########','##.....##','.##++###.','..#++##..','...++....']],
    '🏆': ['트로피', '#ffdc66', ['#########','##.###.##','#..###..#','.#######.','...###...','....#....','....#....','..#####..']]
  };
  function emoteSprite(id) {
    const [, color, mask] = emotes[id] || emotes['❤️'];
    return cached(`emote_${id}`, 13, 13, b => {
      mask.forEach((row, y) => [...row].forEach((p, x) => { if (p !== '.') b.r(x + 1, y + 1, 3, 3, '#241b36'); }));
      mask.forEach((row, y) => [...row].forEach((p, x) => { if (p !== '.') b.p(x + 2, y + 2, p === '+' ? '#ff739c' : y === 0 ? '#fff5df' : color); }));
    });
  }
  function angelRing(ctx, x, y, t, strength = 1) {
    const b = Math.round(Math.sin(t * 3) * 1);
    ctx.save();
    ctx.globalAlpha = 0.35; ctx.fillStyle = '#fff6d6'; ctx.fillRect(Math.round(x - 6), y - 1 + b, 12, 4);
    ctx.globalAlpha = 1; ctx.fillStyle = '#ffd36b';
    const width = 7 + Math.max(1, strength);
    for (let i = 0; i < width; i++) { ctx.fillStyle = `hsl(${(i * 360 / width + t * 95) % 360} 95% ${69 + strength * 2}%)`; ctx.fillRect(Math.round(x - width / 2 + i), y + b, 1, 1); ctx.fillRect(Math.round(x - width / 2 + i), y + 2 + b, 1, 1); }
    ctx.fillRect(Math.round(x - 5), y + 1 + b, 1, 1); ctx.fillRect(Math.round(x + 4), y + 1 + b, 1, 1);
    ctx.fillStyle = '#ffffff'; ctx.fillRect(Math.round(x - 3 + ((t * 6) | 0) % 6), y + b, 1, 1);
    ctx.restore();
  }
  /** 삽 단계 → 날 색 */
  function shovelGrade(lv) { return lv >= 8 ? 'legend' : lv >= 6 ? 'epic' : lv >= 4 ? 'rare' : 'common'; }
  /** 덫 아이콘 (16x16): 얼음 덫 / 눈 구덩이 */
  function trapIcon(type) {
    if (overrides[type]) return overrides[type];
    return cached('trap_' + type, 16, 16, (b) => {
      if (type === 'trap_mine') {
        b.r(3, 8, 10, 4, '#7895ac'); b.r(4, 6, 8, 4, '#bfd8e4'); b.r(5, 6, 6, 2, '#f4faff'); b.p(8, 8, '#ffb879');
      } else if (type === 'trap_hole') {
        for (let y = -4; y <= 4; y++) for (let x = -7; x <= 7; x++) { const d = (x * x) / 49 + (y * y) / 16; if (d > 1) continue; b.p(8 + x, 9 + y, d > 0.6 ? P.snow[2] : d > 0.3 ? '#6d7fa8' : '#3a4566'); }
        b.r(3, 5, 3, 1, '#ffffff'); b.r(11, 13, 2, 1, P.snow[1]);
      } else {
        for (let y = -3; y <= 3; y++) for (let x = -7; x <= 7; x++) { const d = (x * x) / 49 + (y * y) / 9; if (d > 1) continue; b.p(8 + x, 9 + y, (x + y) < -2 ? '#e8f7ff' : d > 0.6 ? '#7cc6ff' : '#bfe8ff'); }
        b.r(4, 8, 3, 1, '#ffffff'); b.r(9, 10, 2, 1, '#ffffff'); b.p(12, 7, '#ffffff');
      }
    });
  }

  // ----------------------------------------------------------- 메인 화면 도트 간판 로고
  const LOGO_FONT = {
    W: ['10001', '10001', '10001', '10101', '10101', '11011', '10001'],
    A: ['01110', '10001', '10001', '11111', '10001', '10001', '10001'],
    R: ['11110', '10001', '10001', '11110', '10100', '10010', '10001'],
    I: ['111', '010', '010', '010', '010', '010', '111'],
    S: ['01111', '10000', '10000', '01110', '00001', '00001', '11110'],
    T: ['11111', '00100', '00100', '00100', '00100', '00100', '00100'],
    M: ['10001', '11011', '10101', '10101', '10001', '10001', '10001']
  };
  /** 232x92 캔버스에 나무 간판 + 눈 + 호랑가시 + 빨강/초록 도트 글자 */
  function drawLogo(cv, t = 0) {
    const c = cv.getContext('2d'), W = cv.width, H = cv.height;
    c.clearRect(0, 0, W, H); c.imageSmoothingEnabled = false;
    const R = (x, y, w, h, col) => { c.fillStyle = col; c.fillRect(x, y, w, h); };
    // 매다는 줄
    for (const x of [40, W - 42]) { R(x, 0, 2, 12, '#6b4a2b'); R(x, 0, 1, 12, '#8c6239'); }
    // 판자
    const bx = 6, by = 10, bw = W - 12, bh = 66;
    R(bx - 2, by - 2, bw + 4, bh + 4, '#2a1a10');
    R(bx, by, bw, bh, '#8c5a32');
    const planks = ['#9b6a3c', '#8c5a32', '#a3713f', '#93623a'];
    for (let i = 0; i < 4; i++) {
      const y = by + 2 + i * 16; R(bx + 2, y, bw - 4, 15, planks[i]); R(bx + 2, y, bw - 4, 1, '#b88452'); R(bx + 2, y + 15, bw - 4, 1, '#5e3a1f');
      for (let k = 0; k < 6; k++) { const gx = bx + 10 + ((i * 53 + k * 37) % (bw - 30)); R(gx, y + 5 + (k % 3) * 3, 8 + (k % 3) * 3, 1, '#7a4c29'); }
    }
    R(bx, by, 2, bh, '#c49060'); R(bx + bw - 2, by, 2, bh, '#5e3a1f');
    // 못
    for (const [x, y] of [[bx + 5, by + 5], [bx + bw - 7, by + 5], [bx + 5, by + bh - 7], [bx + bw - 7, by + bh - 7]]) { R(x, y, 2, 2, '#3b2b20'); R(x, y, 1, 1, '#c9b8a0'); }
    // 위에 쌓인 눈
    for (let x = bx - 2; x < bx + bw + 2; x++) { const h = 3 + Math.round(Math.sin(x * 0.35) * 1.2 + Math.sin(x * 0.11) * 1.5); R(x, by - 3, 1, h, '#ffffff'); R(x, by - 3 + h, 1, 1, '#c9d9ef'); }
    for (const x of [30, 88, 150, 196]) { R(x, by + 1, 1, 3 + (x % 3), '#e6f0ff'); }
    // 글자
    const word = 'WARISTMAS', S = 3; let wpx = 0;
    for (const ch of word) wpx += (LOGO_FONT[ch][0].length + 1) * S;
    wpx -= S;
    let x = Math.round((W - wpx) / 2); const y0 = by + 10;
    [...word].forEach((ch, i) => {
      const g = LOGO_FONT[ch], red = i % 2 === 0, bob = Math.round(Math.sin(t * 3 + i * 0.7));
      const main = red ? '#e5483f' : '#38b25a', hi = red ? '#ff8a7a' : '#7be08a', dk = red ? '#8e2620' : '#1e6d34';
      const yy = y0 + bob;
      // 그림자 + 외곽
      g.forEach((row, ry) => [...row].forEach((v, rx) => { if (v === '1') { R(x + rx * S - 1, yy + ry * S - 1, S + 2, S + 2, '#24150c'); } }));
      g.forEach((row, ry) => [...row].forEach((v, rx) => { if (v === '1') R(x + rx * S, yy + ry * S + 2, S, S, '#24150c'); }));
      g.forEach((row, ry) => [...row].forEach((v, rx) => { if (v === '1') { R(x + rx * S, yy + ry * S, S, S, ry >= 5 ? dk : main); R(x + rx * S, yy + ry * S, S, 1, hi); } }));
      if (g[0].indexOf('1') >= 0) { const fx = x + g[0].indexOf('1') * S; R(fx, yy - 2, S + 1, 2, '#ffffff'); }  // 글자 위 눈
      x += (g[0].length + 1) * S;
    });
    // 호랑가시 장식 (왼쪽·오른쪽 아래)
    const holly = (hx, hy) => {
      for (const [dx, dy] of [[-6, 0], [2, -1]]) { R(hx + dx, hy + dy, 6, 3, '#2f8a45'); R(hx + dx + 1, hy + dy - 1, 4, 1, '#38b25a'); R(hx + dx + 1, hy + dy + 3, 4, 1, '#1e6d34'); }
      R(hx - 1, hy - 2, 2, 2, '#e5483f'); R(hx + 1, hy - 1, 2, 2, '#c43a32'); R(hx - 1, hy - 2, 1, 1, '#ffb0a8');
    };
    holly(bx + 14, by + bh - 9); holly(bx + bw - 16, by + bh - 9);
    // 부제
    c.font = '11px Galmuri11, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'alphabetic';
    const sub = '❄ 눈덩이 전쟁 ❄';
    c.fillStyle = '#3b2412'; c.fillText(sub, W / 2, by + bh - 6 + 1);
    c.fillStyle = '#ffe9b0'; c.fillText(sub, W / 2, by + bh - 6);
    // 반짝
    const sp = ((t * 1.3) % 3) / 3, sx = Math.round(bx + 20 + sp * (bw - 40));
    c.globalAlpha = Math.sin(sp * Math.PI) * 0.9; R(sx, y0 - 3, 1, 5, '#fff'); R(sx - 2, y0 - 1, 5, 1, '#fff'); c.globalAlpha = 1;
  }

  window.Art = { drawLogo, silhouette, drawOutlined, tintOver, levelLook, angelRing, emotes, emoteSprite, shovelGrade, trapIcon, ball, ballIcon, grave, FX_COL, bagIcon, overrides, itemIcon, itemCard, shovelIcon, coin, aura, hole, hqRoof, hqFront, closedGate, T, P, shade, mix, mk, brush, outline, renderGround, tree, bush, rock, pile, tuft, fence, lamp, flag, deco, cabin, safe, snowman, bigTree, character, drawCharacter, shadowBlob, objectSprite, override, H };
})();
