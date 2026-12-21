/**
 * art-world.js — 7단계 월드 그림 (art-core.js 위에서, art.js 의 같은 이름 그림을 바꿔 끼움)
 * ---------------------------------------------------------------
 * - 바닥: 경계를 부드럽게 섞은 눈밭·오솔길·얼음 호수·돌 마당, 나무 주변은 은은한 그늘
 * - 촘촘한 눈 덮인 소나무, 둥근 풀숲, 눈 모자 바위, 큰 팀 눈사람, 통나무 본부(눈 지붕·전구 줄)
 * - objectSprite 는 그림과 함께 그림자(cast)·불빛(lights) 정보도 돌려줍니다 (game.js 가 아침/밤 조명에 씀)
 */
(function () {
  const A = window.__art, Old = window.Art, oldSprite = Old.objectSprite;
  const { T, mk, shade, mix, H, vnoise, dith, ramp, P, teamRamp, ballFill, cached, hexToRgb } = A;

  // ----------------------------------------------------------- 바닥
  function renderGround(world) {
    const gw = world.w, gh = world.h, W = gw * T, Hh = gh * T, seed = world.seed || 1, g = world.ground;
    const cv = mk(W, Hh), ctx = cv.getContext('2d');
    const img = ctx.createImageData(W, Hh), d = img.data;
    const field = (fn) => { const f = new Float32Array(gw * gh); for (let i = 0; i < gw * gh; i++) f[i] = fn(i) ? 1 : 0; return f; };
    const blur = (f) => { for (let pass = 0; pass < 2; pass++) { const o = new Float32Array(f.length); for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) { let sum = 0, n = 0; for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { const xx = x + i, yy = y + j; if (xx < 0 || yy < 0 || xx >= gw || yy >= gh) continue; const wt = (i || j) ? 1 : 2; sum += f[yy * gw + xx] * wt; n += wt; } o[y * gw + x] = sum / n; } f = o; } return f; };
    const fI = blur(field(i => g[i] === 'i')), fD = blur(field(i => g[i] === 'd')), fB = field(i => g[i] === 'b'), fG = field(i => g[i] === 'g');
    const sol = world.solid || '', packed = world.capture && blur(fG);
    // 그늘: 나무·바위·벽 근처 (맵 가장자리 숲은 조금만)
    const fO = field(i => sol[i] === '1' && g[i] !== 'i');
    const samp = (f, px, py) => {
      const u = px / T - 0.5, v = py / T - 0.5;
      const x0 = Math.max(0, Math.min(gw - 1, Math.floor(u))), y0 = Math.max(0, Math.min(gh - 1, Math.floor(v)));
      const x1 = Math.min(gw - 1, x0 + 1), y1 = Math.min(gh - 1, y0 + 1), tx = Math.max(0, Math.min(1, u - x0)), ty = Math.max(0, Math.min(1, v - y0));
      const a = f[y0 * gw + x0], b = f[y0 * gw + x1], c = f[y1 * gw + x0], e = f[y1 * gw + x1];
      return (a * (1 - tx) + b * tx) * (1 - ty) + (c * (1 - tx) + e * tx) * ty;
    };
    const rgb = {}; const C = (h) => rgb[h] || (rgb[h] = hexToRgb(h));
    const SNOW = [P.snow[2], P.snow[3], P.snow[4], P.snow[5], P.snow[6]];
    const DIRT = ['#3e2a26', '#5a3d31', '#71503d', '#8a6650', '#a38068'];
    const ICE = [P.ice[1], P.ice[2], P.ice[3], P.ice[4], P.ice[5], P.ice[6]];
    const PAVE = ['#4e4255', '#6b5a68', '#87727c', '#a38f93', '#c0aeab'];
    const WOOD = [P.wood[1], P.wood[2], P.wood[3], P.wood[4], P.wood[5]];
    for (let y = 0; y < Hh; y++) for (let x = 0; x < W; x++) {
      const tx = (x / T) | 0, ty = (y / T) | 0, t0 = g[ty * gw + tx];
      let c;
      if (t0 === 'c') {
        const wood = (x % 6), row = Math.floor(x / 6);
        const v = wood === 0 ? .20 : wood === 1 ? .79 : .58 + (H(row, 9, seed) - .5) * .24 + (narrowGrain(x, y, seed) - .5) * .18;
        c = ramp(WOOD, v, x, y);
        if (world.bridge && (y === (world.bridge.y - 2) * T || y === (world.bridge.y + 3) * T - 1)) c = '#433745';
      } else if (t0 === 'h') {
        // 본부 바닥: 따뜻한 나무 판자
        const row = (y / 6) | 0, ly = y % 6, seam = (x + row * 13) % 30;
        let v = 0.55 + (H(row, ((x + row * 13) / 30) | 0, seed) - 0.5) * 0.3 + (vnoise(x, y * 4, 6, seed) - 0.5) * 0.2;
        if (ly === 0) v = 0.08; else if (ly === 1) v += 0.18; else if (ly === 5) v -= 0.18;
        if (seam === 0 && ly) v = 0.12;
        c = ramp(WOOD, v, x, y);
      } else if (t0 === 'k') {
        const row = (y / 6) | 0, bx = (x + (row % 2) * 6) % 12, by = y % 6;
        c = (by === 0 || bx === 0) ? P.stone[0] : by === 1 ? P.stone[3] : H(((x + (row % 2) * 6) / 12) | 0, row, seed) < 0.5 ? P.stone[2] : P.stone[1];
      } else if (t0 === 'r') {
        const ex = (tx > 0 && g[ty * gw + tx - 1] !== 'r' && x % T < 3) || (tx < gw - 1 && g[ty * gw + tx + 1] !== 'r' && x % T > 12);
        const ey = (ty > 0 && g[(ty - 1) * gw + tx] !== 'r' && y % T < 3) || (ty < gh - 1 && g[(ty + 1) * gw + tx] !== 'r' && y % T > 12);
        c = (ex || ey) ? ((x + y) % 4 < 2 ? P.gold[3] : P.gold[2]) : ((x + y) % 8 === 0 || (x - y + 400) % 8 === 0) ? P.red[2] : P.red[3];
      } else {
        const n1 = vnoise(x, y, 9, seed), n2 = vnoise(x, y, 4, seed + 3);
        const vi = samp(fI, x, y) + (n1 - 0.5) * 0.4;
        const vb = samp(fB, x, y) + (n1 - 0.5) * 0.3 + (n2 - 0.5) * 0.12;
        const vd = samp(fD, x, y) + (n1 - 0.5) * 0.1 + (n2 - 0.5) * 0.05;
        if ((t0 === 'i' && sol[ty * gw + tx] === '1') || vi > 0.5) {
          if (sol[ty * gw + tx] === '1' && t0 !== 'i') c = ramp(SNOW, .68, x, y);
          else if (vi < 0.56) c = t0 === 'i' && sol[ty * gw + tx] === '1' ? P.ice[5] : ramp(SNOW, 0.95 - (vi - 0.5) * 3, x, y);
          else if (vi < 0.6) c = P.ice[5];
          else {
            let v = 0.6 + (vnoise(x, y, 34, seed + 8) - 0.5) * 0.35 - Math.min(0.3, (vi - 0.6) * 0.5);
            const st = Math.sin((x - y * 0.7) * 0.11 + vnoise(x, y, 18, seed + 9) * 5);
            if (st > 0.93) v += 0.3; else if (st > 0.86) v += 0.12;
            c = ramp(ICE, v, x, y);
          }
        } else if (vb > 0.5) {
          const row = (y / 7) | 0, off = (row % 2) * 6, lx = (x + off) % 12, ly = y % 7;
          const cell = H(((x + off) / 12) | 0, row, seed + 4);
          let v = 0.42 + cell * 0.3;
          if (ly === 1) v += 0.2; else if (ly === 6 || lx === 11) v -= 0.18;
          const snowy = vnoise(x, y, 10, seed + 6) + (0.56 - vb) * 2 > 0.62;
          if (lx === 0 || ly === 0) c = snowy ? SNOW[3] : P.snow[1];
          else c = snowy && dith(x, y) < 0.7 ? ramp(SNOW, 0.75, x, y) : ramp(PAVE, v, x, y);
        } else if (vd > 0.52) {
          let v = 0.5 + (vnoise(x, y, 7, seed + 12) - 0.5) * 0.3 + (H(x, y, seed) - 0.5) * 0.1;
          if (vd < 0.56) c = ramp(DIRT, 0.25, x, y);                                   // 길 가장자리 어두운 테
          else if (vd < 0.6) { v -= 0.12; c = ramp(DIRT, v, x, y); }
          else {
            if (H(x, y, seed + 2) > 0.985) v += 0.4;
            c = H(x >> 1, y >> 1, seed + 7) > 0.985 ? SNOW[1] : ramp(DIRT, v, x, y);
          }
        } else {
          // 눈밭: 큰 물결 + 바람에 쌓인 둔덕 (왼쪽 위 빛으로 볼록하게)
          const hA = vnoise(x - 2, y - 2, 26, seed + 2), hB = vnoise(x + 2, y + 2, 26, seed + 2);
          let v = 0.7 + (vnoise(x, y, 40, seed) - 0.5) * 0.3 + (hA - hB) * 0.7 + (n2 - 0.5) * 0.03;
          v -= Math.min(0.32, samp(fO, x, y) * 0.34);
          if (vd > 0.36) v += (vd - 0.36) * 1.4;   // 길가에 쌓인 밝은 눈 둑
          if (vi > 0.36) v -= (vi - 0.36) * 0.6;
          if (packed) {
            // Foot-packed snow uses the same blue/lilac snow ramp, never exposed masonry.
            const slope = samp(packed,x,y)+(n1-.5)*.20;
            v -= Math.max(0,slope-.25)*.28;
            if (slope>.33 && slope<.49) v += .07;
          } else if (samp(fG, x, y) > 0.5) v -= 0.06;
          c = H(x, y, seed + 9) > 0.9975 ? '#ffffff' : ramp(SNOW, v, x, y);
        }
      }
      const [r, gg, b] = C(c), i = (y * W + x) * 4;
      d[i] = r; d[i + 1] = gg; d[i + 2] = b; d[i + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
    // 장식 찍기: 풀 · 얼음 금 · 돌멩이 · 눈 덩이
    const R = A.seeded(seed + 77);
    for (let ty = 0; ty < gh; ty++) for (let tx = 0; tx < gw; tx++) {
      const t0 = g[ty * gw + tx], bx = tx * T, by = ty * T;
      if (sol[ty * gw + tx] === '1') continue;
      if ((t0 === 'g' && R() < 0.45) || (t0 === 's' && R() < 0.006)) {
        const n = t0 === 'g' ? 1 + ((R() * 2) | 0) : 1;
        for (let k = 0; k < n; k++) {
          const x = bx + 2 + ((R() * 12) | 0), y = by + 4 + ((R() * 10) | 0), hgt = 2 + ((R() * 3) | 0);
          ctx.fillStyle = '#2f5552'; ctx.fillRect(x, y - hgt, 1, hgt); ctx.fillRect(x + 2, y - hgt + 1, 1, hgt - 1);
          ctx.fillStyle = '#4d7e6e'; ctx.fillRect(x + 1, y - hgt - 1, 1, hgt + 1);
          ctx.fillStyle = '#e9edff'; ctx.fillRect(x + 1, y - hgt - 1, 1, 1);
          ctx.fillStyle = 'rgba(60,64,130,.25)'; ctx.fillRect(x - 1, y, 5, 1);
        }
      } else if (t0 === 'i' && R() < 0.18) {
        let x = bx + R() * 16, y = by + R() * 16, a = R() * 6.28;
        ctx.fillStyle = 'rgba(236,250,255,.75)';
        for (let k = 0; k < 9; k++) { ctx.fillRect(Math.round(x), Math.round(y), 1, 1); a += (R() - 0.5) * 1.2; x += Math.cos(a) * 1.4; y += Math.sin(a) * 1.4; }
      } else if (t0 === 'd' && R() < 0.35) {
        const x = bx + ((R() * 14) | 0), y = by + ((R() * 14) | 0);
        ctx.fillStyle = P.stone[2]; ctx.fillRect(x, y, 2, 1); ctx.fillStyle = P.stone[4]; ctx.fillRect(x, y - 1, 2, 1);
      } else if (t0 === 's' && R() < 0.05) {
        // 작은 눈 둔덕
        const x = bx + 3 + ((R() * 8) | 0), y = by + 6 + ((R() * 6) | 0);
        ctx.fillStyle = P.snow[3]; ctx.fillRect(x, y + 1, 7, 1);
        ctx.fillStyle = P.snow[6]; ctx.fillRect(x + 1, y - 1, 4, 2); ctx.fillRect(x, y, 6, 1);
        ctx.fillStyle = P.snow[4]; ctx.fillRect(x + 4, y, 2, 1);
      }
    }
    return cv;
  }
  function narrowGrain(x, y, seed) { return H(x, y >> 3, seed + 19); }

  // ----------------------------------------------------------- 소나무
  function tree(v = 0, deco = 0) {
    return cached(`tree7_${v}_${deco}`, 38, 56, (b) => {
      const sc = [1, 0.88, 1.08, 0.95][v % 4], cx = 19;
      const tiers = [[24, 48, 17], [15, 38, 14], [8, 28, 10.5], [2, 17, 6.5]].map(([y0, y1, w], i) => [Math.round(50 - (50 - y0) * sc), Math.round(50 - (50 - y1) * sc), w * (0.92 + sc * 0.08), i]);
      // 줄기
      for (let y = 45; y < 54; y++) for (let x = cx - 2; x <= cx + 2; x++) b.p(x, y, ramp(P.bark, 0.75 - (x - cx + 2) * 0.17 + (y === 53 ? -0.3 : 0), x, y));
      const lights = [];
      for (const [y0, y1, w, i] of tiers) {
        const hgt = y1 - y0;
        for (let y = y0; y <= y1 + 2; y++) for (let x = Math.floor(cx - w - 1); x <= Math.ceil(cx + w + 1); x++) {
          const dx = x - cx, k = Math.max(0, (y - y0) / hgt);
          let half = w * Math.pow(Math.min(1, k), 0.8) + 0.5;
          if (y > y1) { if (y > y1 + 1 || ((x + i * 2 + 40) % 5) >= 2) continue; half = w - 1 - (y - y1); }
          if (Math.abs(dx) > half) continue;
          const sb = y0 + hgt * (0.6 + 0.16 * Math.sin(dx * 0.85 + i * 1.7)) + (i === 3 ? 2 : 0);
          const ex = dx / Math.max(1, half);
          if (y < sb) {
            b.p(x, y, ramp(SNOWT, 0.86 - ex * 0.3 - (y - y0) / hgt * 0.15 + (H(x, y, 3) - 0.5) * 0.1, x, y));
          } else {
            let lv = 0.66 - ex * 0.3 - k * 0.22 + (H(x, y, 5 + v) - 0.5) * 0.16;
            if (y < sb + 1.6) lv -= 0.3;
            // 가지 끝에 얹힌 눈 뭉치
            if (y > sb + 2 && y < y1 - 1 && Math.abs(ex) > 0.45 && H(x >> 1, y >> 1, 11 + v) > 0.8) { b.p(x, y, ramp(SNOWT, 0.75 - ex * 0.2, x, y)); continue; }
            if (y >= y1) lv -= 0.15;
            b.p(x, y, ramp(P.pine, lv, x, y));
            if (deco && y > sb + 2 && Math.abs(ex) > 0.55 && H(x, y, 9) > 0.86) lights.push([x, y]);
          }
        }
      }
      const BUL = ['#ff5b5b', '#ffd95c', '#7ad8ff', '#ff9cf2', '#9dff8a'];
      lights.forEach(([x, y], k) => { b.p(x, y, BUL[k % BUL.length]); });
      if (deco) { b.r(cx - 1, 0, 3, 3, P.gold[4]); b.p(cx, 0, '#fff7c8'); }
    });
  }
  const SNOWT = [P.snow[2], P.snow[3], P.snow[4], P.snow[5], P.snow[6]];

  // Same stepped pine palette at native ornament-tree resolution, not an enlarged small sprite.
  function snowyFir() {
    return cached('snowy-fir-capture', 124, 155, b => {
      const cx=62;
      for (let y=128;y<153;y++) for (let x=cx-7;x<=cx+7;x++) {
        b.p(x,y,ramp(P.bark,.76-(x-cx+7)*.047+(H(x,y>>2,15)-.5)*.33,x,y));
      }
      for (const [i,[top,bottom,wide]] of [[61,133,58],[42,109,49],[23,85,38],[1,60,26]].entries()) {
        for (let y=top;y<=bottom+2;y++) {
          const k=(y-top)/(bottom-top), width=wide*Math.min(1,k)**.76;
          for (let x=Math.ceil(cx-width);x<=cx+width;x++) {
            const dx=x-cx, ex=dx/Math.max(1,width), grain=H(x>>1,y>>1,i+5)-.5;
            if (y>bottom-3 && H(x>>2,2,i+10)>(bottom+3-y)*.17) continue;
            const lip=.68+.085*Math.sin(dx*.25+i)+.048*Math.sin(dx*.62-i)+grain*.06;
            const light=.77-.24*ex+grain*.14;
            const outer= Math.abs(ex)>.86;
            const drift = k>.83 && Math.abs(ex)>.49 && H(x>>2,y>>2,i+27)>.79;
            if (drift || k<lip && (!outer || k<lip-.08)) b.p(x,y,ramp(SNOWT,light-k*.12,x,y));
            else b.p(x,y,ramp(P.pine,light-k*.22-(k<lip+.035||outer?.23:0),x,y));
          }
        }
      }
    },false);
  }

  // ----------------------------------------------------------- 풀숲 · 바위 · 눈더미 · 구덩이
  function bush(v = 0) {
    return cached(`bush8_${v}`, 28, 24, (b, cx) => {
      const lumps = [[[8, 15, 7, 6], [19, 15, 7, 6], [14, 10, 8, 7]], [[9, 14, 8, 7], [20, 16, 6, 5], [15, 9, 6, 5]], [[14, 13, 11, 7], [7, 16, 5, 4], [21, 16, 5, 4]]][v % 3];
      lumps.forEach(([x, y, rx, ry], i) => ballFill(b, x, y + 2, rx, ry, P.pine.slice(1), { l: 0.02 * i }));
      // 잎 결
      for (let y = 4; y < 23; y++) for (let x = 1; x < 27; x++) if (H(x, y, 40 + v) > 0.86 && cx.getImageData(x, y, 1, 1).data[3]) b.p(x, y, P.pine[1]);
      lumps.forEach(([x, y, rx, ry]) => ballFill(b, x - 1, y - 1, rx - 1, Math.max(1, ry - 2), SNOWT, { clip: (px, py) => py < -ry * 0.2 + Math.sin(px * 1.1 + v) * 1.2, l: 0.05 }));
      if (v === 1) { b.p(6, 17, P.red[4]); b.p(17, 19, P.red[4]); b.p(22, 14, P.red[5]); b.p(12, 18, P.red[4]); }
    });
  }
  function rock(v = 0) {
    return cached(`rock7_${v}`, 18, 16, (b) => {
      const [rx, ry] = [[7, 5], [6, 5], [8, 4]][v % 3];
      ballFill(b, 9, 9, rx, ry, P.stone.slice(0, 5));
      ballFill(b, 8, 7, rx - 1, ry - 1, SNOWT, { clip: (x, y) => y < -1 + Math.sin(x * 1.1), l: 0.08 });
    });
  }
  function pile(v = 0) {
    return cached(`pile7_${v}`, 20, 14, (b) => {
      ballFill(b, 10, 8, 8 - (v === 2 ? 1 : 0), 5, SNOWT, { l: 0.08, rim: true });
      ballFill(b, 6 + v, 6, 3, 2, SNOWT, { l: 0.2 });
      b.p(6, 5, '#ffffff'); b.p(13, 7, '#ffffff');
    });
  }
  function hole(v = 0) {
    return cached(`hole7_${v}`, 20, 14, (b) => {
      ballFill(b, 10, 8, 8, 5, SNOWT, { l: 0.05 });
      for (let y = -3; y <= 3; y++) for (let x = -6; x <= 6; x++) { const q = (x * x) / 36 + (y * y) / 9; if (q <= 1) b.p(10 + x, 9 + y, ramp(P.dirt.slice(0, 4), 0.2 + (y + 3) / 6 * 0.6 + (q > 0.6 ? 0.2 : 0), x, y)); }
    });
  }

  // ----------------------------------------------------------- 큰 팀 눈사람 (melt 0~1 → 5단계로 녹아내림)
  function snowman(color, melt = 0) {
    const m = Math.max(0, Math.min(4, Math.round(melt * 4)));
    return cached(`snowman7_${color}_${m}`, 44, 56, (b) => {
      const tc = teamRamp(color), k = 1 - m * 0.07, cx = 22, sink = m * 2;
      // 녹은 물웅덩이
      if (m) for (let y = -2; y <= 2; y++) for (let x = -14 - m; x <= 14 + m; x++) if ((x * x) / ((14 + m) ** 2) + (y * y) / 5 <= 1) b.p(cx + x, 52 + y, y < 0 ? P.ice[5] : P.ice[4]);
      const bot = [cx, 41 + sink * 0.3, 14 * k, 11 * k], mid = [cx, 26 + sink, 10.5 * k, 9 * k], head = [cx + (m > 2 ? 1 : 0), 13 + sink * 1.4, 8.5 * k, 7.5 * k];
      // 나뭇가지 팔
      const arm = (sx, dir) => { const droop = m * 1.5; for (let i = 0; i < 11; i++) { const x = sx + dir * i, y = Math.round(mid[1] - 2 - i * 0.55 + (i * i) * droop * 0.02); b.p(x, y, P.bark[2]); b.p(x, y + 1, P.bark[1]); } b.p(sx + dir * 8, mid[1] - 8 + m, P.bark[2]); b.p(sx + dir * 9, mid[1] - 9 + m, P.bark[2]); };
      arm(cx - 9, -1); arm(cx + 9, 1);
      [bot, mid, head].forEach(([x, y, rx, ry]) => ballFill(b, x, Math.round(y), rx, ry, SNOWT, { rim: true }));
      // 단추
      for (let i = 0; i < 3; i++) { const y = Math.round(mid[1] - 3 + i * 4), x = cx + (i === 1 ? 0 : 0); b.r(x - 1, y, 2, 2, P.coal[1]); b.p(x - 1, y, P.coal[2]); }
      // 목도리 (팀 색) + 늘어진 끝
      const sy = Math.round(head[1] + head[3] - 2);
      for (let x = -9; x <= 9; x++) for (let y = 0; y < 4; y++) { const curve = Math.round((x * x) / 40); b.p(cx + x, sy + y + curve - 1, ramp(tc, 0.7 - x / 20 - y * 0.12 + ((x + y) % 4 === 0 ? -0.1 : 0), x, y)); }
      for (let y = 0; y < 9; y++) for (let x = 0; x < 4; x++) b.p(cx + 4 + x + (y > 5 ? 1 : 0), sy + 3 + y, ramp(tc, 0.55 - x * 0.1 - y * 0.02, x, y));
      for (let x = 0; x < 4; x++) b.p(cx + 5 + x, sy + 11, tc[5]);
      // 얼굴: 석탄 눈 · 당근 코 · 입
      const hx = head[0], hy = Math.round(head[1]);
      b.r(hx - 4, hy - 2, 2, 2, P.coal[0]); b.r(hx + 2, hy - 2, 2, 2, P.coal[0]); b.p(hx - 4, hy - 2, '#5b5466'); b.p(hx + 2, hy - 2, '#5b5466');
      b.r(hx, hy, 5 - (m > 3 ? 2 : 0), 2, P.carrot[2]); b.r(hx, hy + 1, 4 - (m > 3 ? 2 : 0), 1, P.carrot[1]); b.p(hx, hy, P.carrot[3]);
      if (m < 3) for (let i = -2; i <= 2; i++) b.p(hx + i * 2 - 1 + 1, hy + 3 + (Math.abs(i) === 2 ? -1 : 0), P.coal[1]);
      else { b.p(hx - 2, hy + 4, P.coal[1]); b.p(hx + 1, hy + 4, P.coal[1]); }
      // 팀 색 털모자 + 방울
      const ty = hy - Math.round(head[3]) + 1;
      for (let y = -6; y <= 2; y++) { const w = y < -3 ? 4 + y + 3 : 8; for (let x = -w; x <= w; x++) b.p(hx + x + (y < -3 ? 1 : 0), ty + y, ramp(tc, 0.72 - x / 14 + (y + 6) * -0.02 + ((x + y * 2) % 3 === 0 ? -0.08 : 0), x, y)); }
      for (let x = -9; x <= 9; x++) { b.p(hx + x, ty + 2, ramp(SNOWT, 0.95 - (x + 9) / 30, x, 0)); b.p(hx + x, ty + 3, ramp(SNOWT, 0.7 - (x + 9) / 30, x, 1)); }
      ballFill(b, hx + 3, ty - 8, 2.5, 2.5, SNOWT, { l: 0.15 });
    });
  }

  // ----------------------------------------------------------- 가로등 · 선물 상자 · 울타리
  function lamp() {
    return cached('lamp7', 16, 38, (b) => {
      b.r(7, 12, 2, 24, P.stone[1]); b.p(7, 12, P.stone[3]); for (let y = 12; y < 36; y += 2) b.p(7, y, P.stone[2]);
      b.r(5, 33, 6, 3, P.stone[1]); b.r(5, 33, 6, 1, P.stone[3]);
      b.r(4, 3, 8, 10, P.coal[1]); b.r(5, 4, 6, 8, '#ffd27a'); b.r(5, 4, 3, 4, '#fff2c0'); b.r(7, 4, 1, 8, P.coal[1]); b.r(5, 8, 6, 1, P.coal[1]);
      b.r(3, 1, 10, 3, P.coal[1]); b.r(4, 0, 8, 2, SNOWT[4]); b.r(5, 0, 5, 1, '#ffffff');
      b.r(3, 13, 10, 1, P.coal[1]);
      // 리스 + 리본
      b.r(6, 15, 4, 3, P.pine[4]); b.p(7, 16, P.red[4]); b.p(8, 16, P.red[4]); b.p(8, 18, P.red[3]);
    });
  }
  function gift(v = 0, color = '#e5483f') {
    return cached(`gift7_${v}_${color}`, 16, 14, (b) => {
      const boxC = v ? teamRamp(color) : [P.green[0], P.green[1], P.green[2], P.green[3], P.green[4], P.green[5]], rib = v ? P.gold : P.red;
      for (let y = 4; y < 14; y++) for (let x = 2; x < 14; x++) b.p(x, y, ramp(boxC, y < 7 ? 0.85 - x / 30 : 0.55 - x / 28, x, y));
      b.r(7, 4, 2, 10, rib[3]); b.r(2, 6, 12, 1, rib[2]); b.p(7, 4, rib[4]);
      b.r(4, 1, 3, 3, rib[3]); b.r(9, 1, 3, 3, rib[3]); b.p(5, 2, rib[1]); b.p(10, 2, rib[1]);
      b.r(2, 4, 12, 1, SNOWT[4]); b.r(3, 4, 5, 1, '#ffffff');
    });
  }
  function fence() {
    return cached('fence9', 16, 12, (b) => {
      for (const ry of [4, 7]) { b.r(0, ry, 16, 1, WOODR[3]); b.r(0, ry + 1, 16, 1, WOODR[1]); }
      for (const x of [1, 11]) { b.r(x, 1, 3, 10, WOODR[1]); b.r(x, 2, 1, 8, WOODR[4]); b.r(x, 0, 3, 2, SNOWT[4]); b.p(x, 0, '#ffffff'); }
      b.r(4, 3, 5, 1, SNOWT[3]);
    });
  }
  const WOODR = [P.wood[1], P.wood[2], P.wood[3], P.wood[4], P.wood[5]];

  // ----------------------------------------------------------- 통나무 본부
  const HQW = 176;
  function logs(b, x0, y0, w, h, seed = 0, lh = 6) {
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const ly = y % lh, row = (y / lh) | 0;
      let v = 0.52 + (vnoise(x * 0.4, row * 7, 5, seed) - 0.5) * 0.3 + (H(x >> 3, row, seed) - 0.5) * 0.08;
      if (ly === 0) v = 0.08; else if (ly === 1) v += 0.26; else if (ly === 2) v += 0.1; else if (ly === lh - 1) v -= 0.26;
      b.p(x0 + x, y0 + y, ramp(P.wood, v, x0 + x, y0 + y));
    }
  }
  function windowAt(b, x, y, w, h, tc) {
    b.r(x - 2, y - 2, w + 4, h + 4, P.wood[1]); b.r(x - 1, y - 1, w + 2, h + 2, P.wood[4]);
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) b.p(x + i, y + j, ramp(['#c9722a', '#f2a845', '#ffd27a', '#fff0b8'], 0.85 - j / h * 0.5 - i / w * 0.25, i, j));
    b.r(x + (w >> 1), y, 1, h, P.wood[2]); b.r(x, y + (h >> 1), w, 1, P.wood[2]);
    b.r(x - 5, y - 1, 4, h + 2, tc[2]); b.r(x + w + 1, y - 1, 4, h + 2, tc[2]);
    for (let j = 0; j < h + 2; j += 3) { b.r(x - 5, y - 1 + j, 4, 1, tc[1]); b.r(x + w + 1, y - 1 + j, 4, 1, tc[1]); }
    b.r(x - 3, y + h + 1, w + 6, 2, SNOWT[4]); b.r(x - 2, y + h + 1, w + 2, 1, '#ffffff');
  }
  function banner(b, x, y, tc) {
    for (let j = 0; j < 22; j++) for (let i = 0; i < 9; i++) { if (j > 17 && Math.abs(i - 4) < j - 17) continue; b.p(x + i, y + j, ramp(tc, 0.7 - i * 0.05 - j * 0.012, i, j)); }
    b.r(x - 1, y - 1, 11, 2, P.gold[2]);
    const sx = x + 4, sy = y + 9;
    [[0, -4], [0, -3], [0, -2], [0, -1], [0, 0], [0, 1], [0, 2], [0, 3], [0, 4], [-3, -2], [-2, -1], [3, -2], [2, -1], [-3, 2], [-2, 1], [3, 2], [2, 1], [-1, 0], [1, 0]].forEach(([dx, dy]) => b.p(sx + dx, sy + dy, '#ffffff'));
  }
  function hqFront(color) {
    return cached(`hqfront7_${color}`, HQW, 48, (b) => {
      const tc = teamRamp(color);
      logs(b, 0, 8, 60, 34, 3); logs(b, 116, 8, 60, 34, 4); logs(b, 60, 8, 56, 6, 5);
      // 기단 돌
      for (let y = 42; y < 48; y++) for (let x = 0; x < HQW; x++) { if (x >= 64 && x < 112) continue; b.p(x, y, (y === 42 || (x + (y > 44 ? 4 : 0)) % 9 === 0) ? P.stone[1] : ramp(P.stone, 0.55 + (H(x / 9 | 0, y > 44 ? 1 : 0, 2) - 0.5) * 0.4, x, y)); }
      // 모서리 기둥
      for (const px of [0, 170]) for (let y = 4; y < 48; y++) for (let x = 0; x < 6; x++) b.p(px + x, y, ramp(P.wood, 0.75 - x * 0.12, x, y));
      // 문틀
      for (const px of [59, 112]) for (let y = 6; y < 48; y++) for (let x = 0; x < 5; x++) b.p(px + x, y, ramp(P.wood, 0.8 - x * 0.13 - (y > 44 ? 0.2 : 0), x, y));
      for (let y = 6; y < 12; y++) for (let x = 59; x < 117; x++) b.p(x, y, ramp(P.wood, y === 6 ? 0.9 : 0.62 - (y - 6) * 0.08, x, y));
      windowAt(b, 18, 18, 22, 15, tc); windowAt(b, 136, 18, 22, 15, tc);
      banner(b, 46, 14, tc); banner(b, 121, 14, tc);
      // 처마 눈
      for (let x = 0; x < HQW; x++) { const dd = 2 + Math.round(Math.sin(x * 0.4) + H(x, 1, 7) * 1.4); for (let y = 0; y < dd + 2; y++) b.p(x, 4 + y, ramp(SNOWT, 0.9 - y * 0.15, x, y)); }
      // 문 위 리스
      for (let a = 0; a < 40; a++) { const t = a / 40 * Math.PI * 2, x = Math.round(88 + Math.cos(t) * 7), y = Math.round(6 + Math.sin(t) * 6); b.r(x - 1, y - 1, 3, 3, ramp(P.pine.slice(2), 0.6 - Math.cos(t + 0.8) * 0.35, x, y)); }
      [[82, 3], [93, 4], [86, 11], [95, 9], [81, 8]].forEach(([x, y]) => b.p(x, y, P.red[4]));
      b.r(86, 11, 5, 3, P.red[3]); b.p(88, 12, P.red[5]); b.r(85, 14, 2, 3, P.red[2]); b.r(90, 14, 2, 3, P.red[2]);
      // 문 옆 등불
      for (const px of [55, 117]) { b.r(px, 22, 4, 6, P.coal[1]); b.r(px + 1, 23, 2, 4, '#ffd27a'); b.p(px + 1, 23, '#fff2c0'); }
    }, false);
  }
  function hqRoof(color) {
    return cached(`hqroof7_${color}`, HQW + 8, 126, (b) => {
      const tc = teamRamp(color), W = HQW + 8, top = 22, ridge = 48, eave = 112;
      // 굴뚝 (뒤쪽)
      for (let y = 4; y < 44; y++) for (let x = 138; x < 154; x++) { const row = (y / 5) | 0; b.p(x, y, (y % 5 === 0 || (x + row * 4) % 8 === 0) ? P.stone[1] : ramp(P.stone, 0.75 - (x - 138) * 0.03, x, y)); }
      b.r(136, 2, 20, 4, P.stone[2]); b.r(136, 0, 20, 3, SNOWT[4]); b.r(138, 0, 12, 1, '#ffffff');
      // 뒤 경사면 (조금 어두움)
      for (let y = top; y < ridge; y++) for (let x = 0; x < W; x++) {
        const ins = Math.round((ridge - y) * 0.15); if (x < ins || x >= W - ins) continue;
        if (x >= 138 && x < 154 && y < 44) continue;
        b.p(x, y, ramp(SNOWT, 0.3 + (y - top) / (ridge - top) * 0.25 + (vnoise(x, y, 7, 3) - 0.5) * 0.2, x, y));
      }
      // 용마루
      for (let x = 2; x < W - 2; x++) { b.p(x, ridge - 1, SNOWT[4]); b.p(x, ridge, '#ffffff'); b.p(x, ridge + 1, SNOWT[3]); }
      // 앞 경사면: 눈 아래로 팀 색 기와가 군데군데 드러남
      for (let y = ridge + 2; y < eave; y++) for (let x = 0; x < W; x++) {
        const k = (y - ridge) / (eave - ridge);
        const bare = vnoise(x, y * 1.6, 16, 21) + k * k * 0.5 - 0.86;
        if (bare > 0) {
          const row = ((y - ridge) / 5) | 0, ly = (y - ridge) % 5, sc = (x + (row % 2) * 4) % 8;
          let v = 0.6 - k * 0.2 + (ly === 0 ? 0.22 : ly === 4 ? -0.22 : 0) - (sc === 0 ? 0.25 : 0);
          b.p(x, y, bare < 0.05 ? SNOWT[1] : ramp(tc, v, x, y));
        } else {
          const hA = vnoise(x - 1, y - 1, 14, 9), hB = vnoise(x + 1, y + 1, 14, 9);
          let v = 0.84 - k * 0.24 + (hA - hB) * 1.6 + (bare > -0.06 ? -0.25 : 0) - (x > W - 10 ? 0.22 : 0);
          b.p(x, y, ramp(SNOWT, v, x, y));
        }
      }
      // 처마: 팀 색 기와가 눈 아래로 살짝 보임 + 고드름
      for (let x = 0; x < W; x++) {
        const sn = eave - 4 + Math.round(Math.sin(x * 0.31) * 1.5 + Math.sin(x * 0.07) * 2);
        for (let y = sn; y < eave + 6; y++) { const row = ((y - eave + 8) / 3) | 0, sc = ((x + row * 3) % 6); b.p(x, y, ramp(tc, 0.62 - (sc === 0 ? 0.25 : 0) - (y - sn) * 0.03, x, y)); }
        for (let y = sn - 1; y <= sn; y++) b.p(x, y, SNOWT[3]);
        b.p(x, eave + 6, P.wood[1]); b.p(x, eave + 7, P.wood[3]); b.p(x, eave + 8, P.wood[2]);
        if (H(x, 5, 1) > 0.72) { const L = 2 + ((H(x, 6, 1) * 4) | 0); for (let y = 0; y < L; y++) b.p(x, eave + 9 + y, y === L - 1 ? P.ice[5] : P.ice[6]); }
      }
      // 전구 줄
      const BUL = ['#ff5b5b', '#ffd95c', '#7ad8ff', '#9dff8a'];
      for (let x = 4; x < W - 4; x++) { const y = eave + 1 + Math.round(Math.abs(Math.sin(x / 14 * Math.PI)) * 3); b.p(x, y, '#2a3a2c'); if (x % 7 === 0) { b.r(x, y + 1, 2, 2, BUL[(x / 7) % 4 | 0]); b.p(x, y + 1, '#ffffff'); } }
      // 지붕창 (따뜻한 불빛)
      const dx = W / 2 - 11, dy = 64;
      for (let y = dy - 8; y < dy + 18; y++) for (let x = dx - 3; x < dx + 25; x++) { const roofY = dy - 8 + Math.abs(x - (dx + 11)) * 0.6; if (y < roofY) continue; b.p(x, y, y < roofY + 4 ? ramp(SNOWT, 0.92 - (x - dx) / 60, x, y) : ramp(P.wood, 0.5, x, y)); }
      windowAt(b, dx + 4, dy + 2, 14, 11, tc);
      // 깃대 + 팀 깃발
      b.r(W / 2 - 1, 0, 2, 26, '#4f566e'); b.p(W / 2 - 1, 0, P.gold[4]);
      for (let y = 1; y < 11; y++) for (let x = 0; x < 17 - Math.round(y * 0.4); x++) b.p(W / 2 + 1 + x, y, ramp(tc, 0.75 - y * 0.04 - x * 0.012 + Math.sin(x * 0.6) * 0.08, x, y));
      // 테두리: 양 끝 박공 나무 테 + 지붕 윗선
      for (let y = top - 1; y < eave + 6; y++) { b.p(0, y, P.wood[1]); b.p(1, y, P.wood[3]); b.p(2, y, P.wood[4]); b.p(W - 1, y, P.wood[0]); b.p(W - 2, y, P.wood[1]); b.p(W - 3, y, P.wood[2]); }
      for (let x = 0; x < W; x++) { if (x >= 138 && x < 154) continue; const ins = Math.round(2 * 0.15); b.p(x, top - 1, P.snow[1]); b.p(x, top - 2, '#2a2650'); }
    }, false);
  }
  function hqBack(color) {
    return cached(`hqback7_${color}`, HQW, 42, (b) => {
      const tc = teamRamp(color);
      logs(b, 0, 0, HQW, 42, 8);
      windowAt(b, 76, 10, 24, 14, tc);
      for (let x = 6; x < HQW - 6; x++) { const y = 3 + Math.round(Math.abs(Math.sin(x / 22 * Math.PI)) * 4); b.r(x, y, 1, 3, P.pine[3 + ((x >> 1) & 1)]); if (x % 11 === 0) b.p(x, y + 3, P.red[4]); }
    }, false);
  }
  function hqSide(v = 0) {
    return cached(`hqside7_${v}`, 16, 96, (b) => {
      for (let y = 0; y < 96; y++) for (let x = 0; x < 16; x++) { const lx = x % 8; b.p(x, y, ramp(P.wood, (lx === 0 ? 0.1 : lx === 1 ? 0.8 : 0.55 - lx * 0.04) + (v ? -0.06 : 0) + (H(x >> 3, y >> 3, 2) - 0.5) * 0.1, x, y)); }
    }, false);
  }

  // ----------------------------------------------------------- 8단계: 광장 큰 트리 · 세로 울타리 · 눈 둔덕 · 큰 바위
  function bigTree(frame = 0) {
    return cached(`bigtree8_${frame}`, 64, 100, (b) => {
      const cx = 32;
      for (let y = 86; y < 98; y++) for (let x = cx - 4; x <= cx + 4; x++) b.p(x, y, ramp(P.bark, 0.8 - (x - cx + 4) * 0.1 + (y > 95 ? -0.3 : 0), x, y));
      const tiers = [[14, 30, 9], [24, 44, 15], [36, 60, 21], [50, 76, 26], [64, 90, 30]];
      const bulbs = [];
      tiers.forEach(([y0, y1, w], i) => {
        const hgt = y1 - y0;
        for (let y = y0; y <= y1 + 1; y++) for (let x = cx - w - 1; x <= cx + w + 1; x++) {
          const dx = x - cx, k = (y - y0) / hgt;
          let half = w * Math.pow(Math.min(1, Math.max(0, k)), 0.75) + 0.5;
          if (y > y1) { if (((x + i * 3 + 64) % 6) >= 3) continue; half = w - 1; }
          if (Math.abs(dx) > half) continue;
          const ex = dx / Math.max(1, half);
          const sb = y0 + hgt * (0.42 + 0.12 * Math.sin(dx * 0.7 + i * 1.3));
          if (y < sb) { b.p(x, y, ramp(SNOWT, 0.9 - ex * 0.28 - k * 0.2 + (H(x, y, 4) - 0.5) * 0.1, x, y)); continue; }
          let lv = 0.68 - ex * 0.3 - k * 0.24 + (H(x, y, 7) - 0.5) * 0.14;
          if (y < sb + 1.5) lv -= 0.3;
          if (y > sb + 2 && Math.abs(ex) > 0.55 && H(x >> 1, y >> 1, 13) > 0.82) { b.p(x, y, ramp(SNOWT, 0.7, x, y)); continue; }
          b.p(x, y, ramp(P.pine, lv, x, y));
          // 금빛 줄 장식 (비스듬히 감김)
          const g = (y - y0) - dx * 0.45 - hgt * 0.55;
          if (Math.abs(g) < 0.7 && y > sb + 1) b.p(x, y, (x + y) % 3 ? P.gold[4] : P.gold[3]);
          else if (y > sb + 2 && H(x, y, 21 + i) > 0.93) bulbs.push([x, y]);
        }
      });
      const BUL = ['#ff5b5b', '#ffd95c', '#7ad8ff', '#ff9cf2', '#9dff8a', '#ffffff'];
      bulbs.forEach(([x, y], k) => { const on = (k + frame) % 5 !== 0; b.p(x, y, on ? BUL[k % BUL.length] : shade(BUL[k % BUL.length], 0.55)); if (on && k % 4 === 0) b.p(x, y - 1, '#ffffff'); });
      // 빨간·금색 방울
      [[cx - 12, 52], [cx + 9, 46], [cx - 4, 64], [cx + 16, 70], [cx - 19, 78], [cx + 4, 82], [cx - 7, 36], [cx + 2, 26]].forEach(([x, y], k) => { const c = k % 2 ? P.gold : P.red; b.r(x, y, 3, 3, c[3]); b.p(x, y, c[5]); b.p(x + 2, y + 2, c[1]); });
      // 별
      const sy = 6, glow = frame % 2;
      for (let j = -5; j <= 5; j++) for (let i = -5; i <= 5; i++) {
        const a = Math.atan2(j, i), r = Math.hypot(i, j), lim = 2.2 + 2.8 * Math.pow(Math.abs(Math.cos(a * 2.5 + 1.57)), 3);
        if (r <= lim) b.p(cx + i, sy + j, r < 1.5 ? '#fffbe0' : ramp(P.gold, 0.85 - (i + j) * 0.05, i, j));
      }
      if (glow) { b.p(cx, sy - 7, '#fff6c8'); b.p(cx - 7, sy, '#fff6c8'); b.p(cx + 7, sy, '#fff6c8'); }
    });
  }
  function fenceV() {
    return cached('fenceV8', 16, 20, (b) => {
      for (let y = 0; y < 20; y++) for (let x = 6; x < 10; x++) { if (y < 4 || y > 15) { if (x < 7 || x > 8) continue; } b.p(x, y, ramp(WOODR, 0.72 - (x - 6) * 0.17 + (y === 15 ? -0.3 : 0), x, y)); }
      for (let x = 6; x < 10; x++) { b.p(x, 3, SNOWT[4]); b.p(x, 2, SNOWT[3]); } b.p(7, 1, '#ffffff'); b.p(8, 1, SNOWT[4]);
      for (let y = 0; y < 20; y += 2) b.p(8, y, WOODR[1]);
    });
  }
  function mound(v = 0) {
    return cached(`mound8_${v}`, 18, 10, (b) => {
      const [rx, ry, ox] = [[6, 3, 9], [4, 2.5, 8], [7, 3.5, 9], [3, 2, 7]][v % 4];
      ballFill(b, ox, 6, rx, ry * 0.7, SNOWT, { l: 0.12 });
      if (v % 2 === 0) ballFill(b, ox - rx * 0.4, 5, rx * 0.45, ry * 0.7, SNOWT, { l: 0.15 });
    }, false);
  }
  function boulder(v = 0) {
    return cached(`boulder8_${v}`, 26, 22, (b) => {
      ballFill(b, 13, 13, 11, 8, P.stone.slice(0, 5));
      ballFill(b, 8, 15, 5, 4, P.stone.slice(0, 5), { l: -0.05 });
      ballFill(b, 12, 10, 10, 6, SNOWT, { clip: (x, y) => y < -1 + Math.sin(x * 0.8 + v) * 1.4, l: 0.1 });
      ballFill(b, 7, 13, 4, 3, SNOWT, { clip: (x, y) => y < 0, l: 0.12 });
    });
  }

  // ----------------------------------------------------------- 오브젝트 → 그림 + 그림자 + 불빛
  const WARM = '#ffc27a';
  function objectSprite(o, t = 0) {
    switch (o.t) {
      case 'tree': return { img: tree(o.v, o.deco), dx: -11, dy: -45, foot: 9, cast: 54, lights: o.deco ? [[19, 26, '#ffb36b', 26]] : null };
      case 'bush': return { img: bush(o.v), dx: -6, dy: -9, cast: 22 };
      case 'rock': return o.big ? { img: boulder(o.v), dx: -5, dy: -7, cast: 20 } : { img: rock(o.v), dx: -1, dy: -2, cast: 14 };
      case 'tuft': return { img: mound(o.v), dx: -1, dy: 4 };
      case 'fenceV': return { img: fenceV(), dx: 0, dy: -5, foot: 14, cast: 19 };
      case 'pile': return { img: o.full === false ? hole(o.v) : pile(o.v), dx: -2, dy: 2 };
      case 'snowman': return { img: snowman(o.color, o.melt || 0), dx: -6, dy: -39, cast: 52, bar: [22, -2] };
      case 'lamp': return { img: lamp(), dx: 0, dy: -24, cast: 36, lights: [[8, 8, WARM, 56]] };
      case 'gift': return { img: gift(o.v, o.color), dx: 0, dy: 0, cast: 13 };
      case 'fenceH': return { img: fence(), dx: 0, dy: -2, foot: 9, cast: 11 };
      case 'hqfront': return { img: hqFront(o.color), dx: 0, dy: -32, foot: 16, lights: [[29, 26, WARM, 48], [147, 26, WARM, 48], [57, 25, WARM, 26], [119, 25, WARM, 26], [88, 40, WARM, 40]] };
      case 'hqroof': return { img: hqRoof(o.color), dx: -4, dy: -30, foot: 145, roof: true, lights: [[92, 72, WARM, 34], [40, 116, '#ff9c7a', 22], [92, 117, '#ffe08a', 22], [144, 116, '#8fd3ff', 22]] };
      case 'hqback': return { img: hqBack(o.color), dx: 0, dy: -26, foot: 16 };
      case 'hqside': return { img: hqSide(o.v || 0), dx: 0, dy: 0, foot: 0 };
      case 'bigtree': return { img: bigTree(Math.floor(t * 3) % 5), dx: -8, dy: -66, foot: 32, cast: 96, lights: [[32, 6, '#ffe08a', 44], [32, 60, '#ffcf7a', 90]] };
      case 'vault': case 'counter': return { ...oldSprite(o, t), lights: o.t === 'counter' ? [[24, 10, WARM, 40]] : null };
      default: return oldSprite(o, t);
    }
  }

  const oldOverride = Old.override;
  function override(name, img) {
    oldOverride(name, img); A.override(name, img);
  }
  Object.assign(Old, { override, bigTree, renderGround, tree, snowyFir, bush, rock, pile, hole, snowman, lamp, gift, fence, hqFront, hqRoof, hqBack, hqSide, objectSprite, castShadow: A.castShadow, lightSprite: A.lightSprite, silhouetteOf: A.silhouetteOf });
})();
