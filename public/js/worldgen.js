/**
 * worldgen.js — 탑다운 맵 생성기 (서버·브라우저 공용)
 * ---------------------------------------------------------------
 * 한 칸 = 16px 타일.  같은 seed 면 항상 같은 맵이 나옵니다.
 *
 *  ground 문자열 (W*H)
 *    s 눈밭   g 눈 덮인 풀밭   d 다져진 눈길   i 얼어붙은 연못   p 광장 돌바닥   b 기지 마당
 *  objects 배열  { t, x, y, v }  (x, y 는 타일 좌표)
 *    tree 소나무(줄기 칸이 벽) / bush 풀숲(들어가면 안 보임) / rock 바위(벽) / pile 눈더미(채집)
 *    lamp 가로등(벽) / fenceH·fenceV 울타리(벽) / deco 장식 / bigtree 광장 트리(벽)
 *    cabin 팀 기지(벽) / safe 금고(벽) / snowman 팀 눈사람(벽)
 *  solid 문자열 (W*H)  '1' = 지나갈 수 없음 (나무·바위·건물 … 눈덩이도 막힘)
 *  bush  문자열 (W*H)  '1' = 풀숲
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.WorldGen = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const TILE = 16;

  function rng(seed) {
    let s = (seed >>> 0) || 1;
    return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
  }
  // 정수 해시 기반 값 노이즈 (엔진마다 결과가 같도록 sin 사용 안 함)
  function hash(x, y, seed) {
    let h = (x * 374761393 + y * 668265263 + seed * 2147483647) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }
  function noise(x, y, scale, seed) {
    const fx = x / scale, fy = y / scale, x0 = Math.floor(fx), y0 = Math.floor(fy);
    const tx = fx - x0, ty = fy - y0, sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
    const a = hash(x0, y0, seed), b = hash(x0 + 1, y0, seed), c = hash(x0, y0 + 1, seed), d = hash(x0 + 1, y0 + 1, seed);
    return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
  }
  function fbm(x, y, seed) { return noise(x, y, 14, seed) * 0.6 + noise(x, y, 6, seed + 7) * 0.3 + noise(x, y, 3, seed + 13) * 0.1; }

  /** 기지 자리 (맵 비율 좌표). 인원/팀 수에 맞춰 최대한 멀리 떨어지게 고릅니다. */
  const SLOT_POS = { TL: [0.14, 0.17], TR: [0.86, 0.17], BL: [0.14, 0.83], BR: [0.86, 0.83], T: [0.5, 0.12], B: [0.5, 0.88], L: [0.09, 0.5], R: [0.91, 0.5] };
  const SLOT_ORDER = {
    1: ['L'], 2: ['L', 'R'], 3: ['T', 'BL', 'BR'], 4: ['TL', 'TR', 'BL', 'BR'], 5: ['T', 'L', 'R', 'BL', 'BR'],
    6: ['TL', 'T', 'TR', 'BL', 'B', 'BR'], 7: ['TL', 'T', 'TR', 'L', 'R', 'BL', 'BR'], 8: ['TL', 'T', 'TR', 'L', 'R', 'BL', 'B', 'BR']
  };

  /**
   * @param seed  숫자
   * @param bases [{ id, color }]  팀(또는 개인전 플레이어) 목록
   * @param opt   { w, h }  맵 크기(타일)
   */
  function generate(seed, bases, opt = {}) {
    const W = opt.w || 128, H = opt.h || 96;
    const R = rng(seed);
    const ground = new Array(W * H).fill('s');
    const solid = new Uint8Array(W * H);
    const bush = new Uint8Array(W * H);
    const reserved = new Uint8Array(W * H);   // 나무/풀숲을 놓지 않을 칸
    const objects = [];
    const idx = (x, y) => y * W + x;
    const inb = (x, y) => x >= 0 && y >= 0 && x < W && y < H;
    const setG = (x, y, c) => { if (inb(x, y)) ground[idx(x, y)] = c; };
    const reserve = (x, y, r) => { for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) if (inb(x + i, y + j) && i * i + j * j <= r * r) reserved[idx(x + i, y + j)] = 1; };
    const free = (x, y) => inb(x, y) && !solid[idx(x, y)] && !bush[idx(x, y)];
    const addSolid = (x, y, w = 1, h = 1) => { for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) if (inb(x + i, y + j)) solid[idx(x + i, y + j)] = 1; };

    // 1) 눈 덮인 풀밭 얼룩
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (fbm(x, y, seed + 101) > 0.62) ground[idx(x, y)] = 'g';

    const cx = Math.floor(W / 2), cy = Math.floor(H / 2);

    // 2) 기지 배치
    const order = SLOT_ORDER[Math.min(8, Math.max(1, bases.length))] || SLOT_ORDER[8];
    const baseInfo = bases.map((b, k) => {
      const [fx, fy] = SLOT_POS[order[k % order.length]];
      const bx = Math.round(fx * W), by = Math.round(fy * H);
      // 눈사람은 기지 앞(맵 중앙 쪽)에
      // 눈사람은 오두막 문 앞 오른쪽에 (문 앞길은 비워 둠)
      const sx = bx + 2, sy = by + 2;
      return { id: b.id, color: b.color, x: bx, y: by, snowman: { x: sx, y: sy }, spawn: { x: bx, y: by + 3 } };
    });

    // 3) 광장 + 연못
    for (let y = -9; y <= 9; y++) for (let x = -11; x <= 11; x++) {
      const d = (x * x) / 121 + (y * y) / 81 + (hash(x, y, seed) - 0.5) * 0.12;
      if (d < 1) setG(cx + x, cy + y, 'p');
    }
    reserve(cx, cy, 12);
    const ponds = [[cx - 26, cy - 14, 7, 5], [cx + 24, cy + 15, 8, 5], [cx + 30, cy - 20, 5, 4], [cx - 30, cy + 18, 6, 4]];
    for (const [px, py, rx, ry] of ponds) {
      for (let y = -ry - 1; y <= ry + 1; y++) for (let x = -rx - 1; x <= rx + 1; x++) {
        const d = (x * x) / (rx * rx) + (y * y) / (ry * ry) + (noise(px + x, py + y, 3, seed + 5) - 0.5) * 0.5;
        if (d < 1) { setG(px + x, py + y, 'i'); reserved[idx(px + x, py + y)] = 1; }
      }
    }

    // 4) 기지 → 광장 길 (구불구불, 폭 2)
    const carvePath = (x0, y0, x1, y1) => {
      let x = x0, y = y0, guard = 0;
      while ((Math.abs(x - x1) > 1 || Math.abs(y - y1) > 1) && guard++ < 600) {
        for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
          if (!inb(x + i, y + j)) continue;
          const g = ground[idx(x + i, y + j)];
          if (g !== 'p' && g !== 'i' && (Math.abs(i) + Math.abs(j) < 2 || hash(x + i, y + j, seed + 3) > 0.5)) setG(x + i, y + j, 'd');
          reserved[idx(x + i, y + j)] = 1;
        }
        const dx = x1 - x, dy = y1 - y;
        if (R() < 0.25) { if (R() < 0.5) y += R() < 0.5 ? 1 : -1; else x += R() < 0.5 ? 1 : -1; }
        else if (Math.abs(dx) * (0.6 + R() * 0.8) > Math.abs(dy)) x += Math.sign(dx); else y += Math.sign(dy);
        x = Math.max(3, Math.min(W - 4, x)); y = Math.max(3, Math.min(H - 4, y));
      }
    };
    baseInfo.forEach(b => carvePath(b.x, b.y + 5, cx, cy));
    // 기지끼리 잇는 외곽 순환로 일부
    for (let k = 0; k < baseInfo.length; k++) {
      const a = baseInfo[k], b = baseInfo[(k + 1) % baseInfo.length];
      if (baseInfo.length > 2 && R() < 0.7) carvePath(a.x + 3, a.y + 3, b.x - 3, b.y + 3);
    }

    // 5) 기지 마당, 오두막, 금고, 눈사람, 울타리
    baseInfo.forEach(b => {
      for (let y = -6; y <= 7; y++) for (let x = -7; x <= 7; x++) {
        const d = (x * x) / 49 + (y * y) / 42 + (hash(b.x + x, b.y + y, seed) - 0.5) * 0.15;
        if (d < 1) setG(b.x + x, b.y + y, 'b');
      }
      reserve(b.x, b.y, 9);
      // 오두막: 바닥 4x2 칸이 벽 (그림은 위로 더 큼)
      objects.push({ t: 'cabin', x: b.x - 2, y: b.y - 1, team: b.id, color: b.color });
      addSolid(b.x - 2, b.y - 1, 4, 2);
      objects.push({ t: 'safe', x: b.x + 3, y: b.y, team: b.id, color: b.color });
      addSolid(b.x + 3, b.y, 1, 1);
      objects.push({ t: 'snowman', x: b.snowman.x, y: b.snowman.y, team: b.id, color: b.color });
      addSolid(b.snowman.x, b.snowman.y, 1, 1);
      objects.push({ t: 'flag', x: b.x - 4, y: b.y, team: b.id, color: b.color });
      addSolid(b.x - 4, b.y, 1, 1);
      // 뒤쪽 울타리 (앞은 열려 있음)
      for (let x = -6; x <= 6; x++) {
        if (x === 0 || x === 1) continue;
        objects.push({ t: 'fenceH', x: b.x + x, y: b.y - 4 }); addSolid(b.x + x, b.y - 4);
      }
      for (let y = -3; y <= 1; y++) {
        objects.push({ t: 'fenceV', x: b.x - 7, y: b.y + y }); addSolid(b.x - 7, b.y + y);
        objects.push({ t: 'fenceV', x: b.x + 7, y: b.y + y }); addSolid(b.x + 7, b.y + y);
      }
      // 장작더미 / 썰매
      objects.push({ t: 'deco', v: 'logs', x: b.x - 5, y: b.y - 2 }); addSolid(b.x - 5, b.y - 2);
      objects.push({ t: 'deco', v: 'sled', x: b.x + 5, y: b.y - 2 });
      objects.push({ t: 'lamp', x: b.x - 3, y: b.y + 2 }); addSolid(b.x - 3, b.y + 2);
    });

    // 6) 광장 트리 + 장식
    objects.push({ t: 'bigtree', x: cx - 1, y: cy - 1 });
    addSolid(cx - 1, cy - 1, 3, 2);
    const ring = [[-5, -3], [5, -3], [-6, 3], [6, 3], [0, 5], [-3, 6], [3, 6]];
    ring.forEach(([dx, dy], k) => { objects.push({ t: 'deco', v: k % 3 === 0 ? 'cane' : 'gift', c: k, x: cx + dx, y: cy + dy }); addSolid(cx + dx, cy + dy); });
    [[-9, -6], [9, -6], [-9, 6], [9, 6]].forEach(([dx, dy]) => { objects.push({ t: 'lamp', x: cx + dx, y: cy + dy }); addSolid(cx + dx, cy + dy); });
    // 연못가 벤치 / 길가 가로등
    for (let y = 4; y < H - 4; y += 2) for (let x = 4; x < W - 4; x += 2) {
      if (ground[idx(x, y)] === 'd' && !solid[idx(x, y)] && hash(x, y, seed + 77) < 0.035) {
        const nx = ground[idx(x + 2, y)] !== 'd' ? x + 2 : x - 2;
        if (inb(nx, y) && ground[idx(nx, y)] !== 'd' && !reserved[idx(nx, y)]) { objects.push({ t: 'lamp', x: nx, y }); addSolid(nx, y); reserved[idx(nx, y)] = 1; }
      }
    }

    // 7) 테두리 숲 (밖으로 못 나가게)
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const edge = Math.min(x, y, W - 1 - x, H - 1 - y);
      if (edge < 3) addSolid(x, y);
    }
    for (let y = 1; y < H; y += 2) for (let x = 0; x < W; x += 2) {
      const edge = Math.min(x, y, W - 1 - x, H - 1 - y);
      if (edge < 4) objects.push({ t: 'tree', x: x + (y % 4 === 1 ? 1 : 0), y, v: Math.floor(hash(x, y, seed) * 4), edge: 1 });
    }

    // 8) 숲 (군락) + 풀숲
    const treeAt = new Uint8Array(W * H);
    for (let y = 4; y < H - 4; y++) for (let x = 4; x < W - 4; x++) {
      if (reserved[idx(x, y)] || ground[idx(x, y)] === 'd') continue;
      const f = fbm(x, y, seed + 11);
      if (f > 0.56 && hash(x, y, seed + 21) < 0.42) {
        let near = false;
        for (let j = -1; j <= 1 && !near; j++) for (let i = -1; i <= 1; i++) if (treeAt[idx(x + i, y + j)]) { near = true; break; }
        if (near) continue;
        treeAt[idx(x, y)] = 1;
        const deco = hash(x, y, seed + 31) < 0.12 ? 1 : 0;
        objects.push({ t: 'tree', x, y, v: Math.floor(hash(x, y, seed + 41) * 4), deco });
        addSolid(x, y);
      }
    }
    for (let y = 4; y < H - 4; y++) for (let x = 4; x < W - 4; x++) {
      if (reserved[idx(x, y)] || solid[idx(x, y)] || ground[idx(x, y)] === 'd') continue;
      if (fbm(x, y, seed + 57) > 0.68) { bush[idx(x, y)] = 1; objects.push({ t: 'bush', x, y, v: Math.floor(hash(x, y, seed + 9) * 3) }); }
    }
    // 외딴 나무 몇 그루
    for (let k = 0; k < W * H / 180; k++) {
      const x = 5 + Math.floor(R() * (W - 10)), y = 5 + Math.floor(R() * (H - 10));
      if (reserved[idx(x, y)] || !free(x, y) || ground[idx(x, y)] === 'd' || treeAt[idx(x, y - 1)] || treeAt[idx(x, y + 1)]) continue;
      treeAt[idx(x, y)] = 1; objects.push({ t: 'tree', x, y, v: Math.floor(R() * 4), deco: R() < 0.1 ? 1 : 0 }); addSolid(x, y);
    }

    // 9) 바위, 눈더미(채집), 작은 장식
    for (let k = 0; k < W * H / 260; k++) {
      const x = 5 + Math.floor(R() * (W - 10)), y = 5 + Math.floor(R() * (H - 10));
      if (!free(x, y) || reserved[idx(x, y)] || ground[idx(x, y)] === 'i') continue;
      objects.push({ t: 'rock', x, y, v: Math.floor(R() * 3) }); addSolid(x, y);
    }
    let piles = 0;
    for (let k = 0; k < 4000 && piles < Math.round(W * H / 110); k++) {
      const x = 5 + Math.floor(R() * (W - 10)), y = 5 + Math.floor(R() * (H - 10));
      const g = ground[idx(x, y)];
      if (!free(x, y) || g === 'i' || g === 'p' || g === 'b' || g === 'd') continue;
      objects.push({ t: 'pile', x, y, v: Math.floor(R() * 3) }); piles++;
      reserved[idx(x, y)] = 1;
    }
    for (let k = 0; k < W * H / 90; k++) {
      const x = 4 + Math.floor(R() * (W - 8)), y = 4 + Math.floor(R() * (H - 8));
      const g = ground[idx(x, y)];
      if (!free(x, y) || g === 'i' || g === 'p' || reserved[idx(x, y)]) continue;
      objects.push({ t: 'tuft', x, y, v: Math.floor(R() * 4) });   // 밟고 지나갈 수 있는 작은 풀/돌
    }

    // y 순서로 정렬 (그리기 편하게)
    objects.sort((a, b) => a.y - b.y || a.x - b.x);
    return {
      seed, w: W, h: H, tile: TILE,
      ground: ground.join(''),
      solid: Array.from(solid).join(''),
      bush: Array.from(bush).join(''),
      objects, bases: baseInfo
    };
  }

  return { generate, TILE, hash, noise };
});
