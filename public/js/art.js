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
        const tx = Math.floor((x + jx) / T), ty = Math.floor((y + jy) / T);
        const t = typeAt(tx, ty);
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

  function pile(v = 0, dug = 0) {
    return cached(`pile_${v}_${dug}`, 18, 16, (b) => {
      const cx = 9, cy = 10;
      for (let y = -5; y <= 4; y++) for (let x = -8; x <= 8; x++) {
        const d = (x * x) / 64 + ((y + 1) * (y + 1)) / 30 + (H(x, y, 60 + v) - 0.5) * 0.25;
        if (d > 1) continue;
        const l = (-x - y * 1.6) / 12;
        b.p(cx + x, cy + y, l > 0.4 ? P.snow[0] : l > 0 ? P.snow[1] : l > -0.4 ? P.snow[3] : P.snow[4]);
      }
      // 반짝이 + 삐져나온 물건 힌트
      b.p(cx - 3, cy - 4, '#ffffff'); b.p(cx - 4, cy - 3, '#ffffff'); b.p(cx - 2, cy - 3, '#ffffff'); b.p(cx - 3, cy - 2, '#ffffff');
      const hint = [[P.red[2], P.red[1]], [P.gold[2], P.gold[1]], ['#7cc6ff', '#3f87c4']][v % 3];
      b.p(cx + 3, cy - 1, hint[0]); b.p(cx + 4, cy - 1, hint[1]); b.p(cx + 3, cy, hint[1]);
    }, '#6d7fa8');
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

  // ----------------------------------------------------------- 광장 트리 (48x84)
  function bigTree(frame = 0) {
    return cached(`bigtree_${frame}`, 52, 86, (b) => {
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
   * hat: 팀 색. 모자 색만 팀에 따라 바뀌고 나머지는 모두 같음.
   */
  function character(hat = '#e5483f', dir = 0, frame = 0) {
    const key = `char_${hat}_${dir}_${frame}`;
    return cached(key, 20, 28, (b) => {
      const ox = 2, oy = 2;                 // 외곽선 여유
      const side = dir >= 2, flip = dir === 2;
      const X = (x) => ox + (flip ? 15 - x : x);
      const px = (x, y, c) => b.p(X(x), oy + y, c);
      const rx = (x, y, w, h, c) => { for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) px(x + i, y + j, c); };
      const bob = frame % 2 === 1 ? 1 : 0;   // 걸을 때 몸이 살짝 내려감
      const step = frame === 1 ? 1 : frame === 3 ? -1 : 0;
      const hatC = [shade(hat, 1.3), hat, shade(hat, 0.78), shade(hat, 0.58)];
      const sk = P.skin, hr = P.hair, ct = P.coat;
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
        rx(4, bY, 8, 2, '#4a5a8c'); rx(4, bY, 8, 1, '#5f72aa');
        if (dir === 0) { rx(9, bY + 2, 2, 3, '#4a5a8c'); px(9, bY + 4, '#33406a'); }
        else { rx(5, bY + 2, 2, 3, '#4a5a8c'); }
        // 팔 + 벙어리장갑 (걸을 때 앞뒤로 흔들림)
        const aL = step === 1 ? 1 : step === -1 ? -1 : 0;
        rx(2, bY + 1 + aL, 2, 5, ct[2]); rx(12, bY + 1 - aL, 2, 5, ct[2]);
        px(2, bY + 1 + aL, ct[3]); px(13, bY + 1 - aL, ct[1]);
        rx(2, bY + 6 + aL, 2, 2, P.red[2]); rx(12, bY + 6 - aL, 2, 2, P.red[2]);
        px(2, bY + 6 + aL, P.red[3]);
      } else {
        rx(5, bY, 7, 8, ct[3]); rx(5, bY, 2, 8, ct[4]); rx(10, bY, 2, 8, ct[2]);
        rx(5, bY + 7, 7, 1, ct[1]); rx(5, bY + 3, 7, 1, ct[2]);
        rx(5, bY, 7, 2, '#4a5a8c'); rx(5, bY, 7, 1, '#5f72aa'); rx(4, bY + 1, 2, 4, '#4a5a8c');
        const sw = step;
        rx(7 + sw, bY + 2, 3, 5, ct[2]); px(7 + sw, bY + 2, ct[3]);
        rx(7 + sw, bY + 6, 3, 2, P.red[2]); px(7 + sw, bY + 6, P.red[3]);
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
      const pomX = side ? 4 : 7;
      rx(pomX, hY - 3, 3, 3, '#ffffff'); px(pomX + 2, hY - 1, '#c9d7ea'); px(pomX, hY - 3, '#ffffff');
    });
  }

  /** 캐릭터 그림자 + 스프라이트 (발 위치 기준) */
  function drawCharacter(ctx, x, y, hat, dir, frame, alpha = 1) {
    shadowBlob(ctx, Math.round(x), Math.round(y), 5, 2, 0.25 * alpha);
    const s = character(hat, dir, frame);
    if (alpha < 1) { ctx.save(); ctx.globalAlpha = alpha; }
    ctx.drawImage(s, Math.round(x - 10), Math.round(y - 26));
    if (alpha < 1) ctx.restore();
  }

  // ----------------------------------------------------------- 오브젝트 그리기 (발 위치 = 타일 아래쪽 가운데)
  function objectSprite(o, t = 0) {
    switch (o.t) {
      case 'tree': return { img: tree(o.v, o.deco), dx: -8, dy: -30, shadow: [16, 44, 9, 3] };
      case 'bush': return { img: bush(o.v), dx: -1, dy: -2 };
      case 'rock': return { img: rock(o.v), dx: 0, dy: 0 };
      case 'pile': return { img: pile(o.v), dx: -1, dy: 0 };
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
      default: return null;
    }
  }

  /** 어드민 PNG로 그림 교체 (이름: tree_0, bush_0, cabin_#e5483f ... 또는 char) */
  function override(name, img) {
    const cv = mk(img.width, img.height); cv.getContext('2d').drawImage(img, 0, 0); overrides[name] = cv;
  }

  window.Art = { T, P, shade, mix, mk, brush, outline, renderGround, tree, bush, rock, pile, tuft, fence, lamp, flag, deco, cabin, safe, snowman, bigTree, character, drawCharacter, shadowBlob, objectSprite, override, H };
})();
