/**
 * worldgen.js — 탑다운 맵 생성기 (서버·브라우저 공용)
 * ---------------------------------------------------------------
 * 한 칸 = 16px 타일.  같은 seed 면 항상 같은 맵이 나옵니다.
 *
 *  ground 문자열 (W*H)
 *    s 눈밭   g 눈 덮인 풀밭   d 오솔길   i 얼어붙은 호수   b 본부 앞마당   h 본부 나무 바닥   k 본부 벽 자리   r 본부 양탄자
 *  objects 배열  { t, x, y, v }  (x, y 는 타일 좌표)
 *    tree 소나무(줄기 칸이 벽) / bush 풀숲(들어가면 안 보임) / rock 바위(벽) / tuft 작은 풀
 *    deco 장식 / bigtree 호수 섬 트리(벽) / snowman 팀 눈사람(벽) / flag 팀 깃발
 *    hqroof·hqfront·hqback·hqside 본부 건물 조각 / vault 금고 / counter 상점 계산대 / maptable·crate 실내 가구
 *  piles 배열 { x, y, v }  눈더미 자리 (서버가 상태를 관리)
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
  const SLOT_POS = { TL: [0.16, 0.2], TR: [0.84, 0.2], BL: [0.16, 0.8], BR: [0.84, 0.8], T: [0.5, 0.16], B: [0.5, 0.84], L: [0.1, 0.5], R: [0.9, 0.5] };
  const SLOT_ORDER = {
    1: ['L'], 2: ['L', 'R'], 3: ['T', 'BL', 'BR'], 4: ['TL', 'TR', 'BL', 'BR'], 5: ['T', 'L', 'R', 'BL', 'BR'],
    6: ['TL', 'T', 'TR', 'BL', 'B', 'BR'], 7: ['TL', 'T', 'TR', 'L', 'R', 'BL', 'BR'], 8: ['TL', 'T', 'TR', 'L', 'R', 'BL', 'B', 'BR']
  };

  /**
   * 본부(HQ) 모양 — 기지 중심 (bx, by) 기준 타일 오프셋
   *  - 가로 11칸(bx-5 ~ bx+5), 세로 9칸(by-6 ~ by+2)
   *  - by-6, by-5 : 뒷벽 / 양옆 기둥 벽 / by+2 : 앞벽(가운데 3칸이 정문)
   *  - 안쪽 bx-4 ~ bx+4, by-4 ~ by+1 은 걸어 다닐 수 있는 실내
   */
  const HQ = { left: -5, right: 5, top: -6, bottom: 2, inL: -4, inR: 4, inT: -4, inB: 1, doorL: -1, doorR: 1 };
  /** 타일 (tx, ty) 가 이 기지 본부 실내인지 */
  function inHQ(base, tx, ty) { return tx >= base.x + HQ.inL && tx <= base.x + HQ.inR && ty >= base.y + HQ.inT && ty <= base.y + HQ.inB; }

  /**
   * @param seed  숫자
   * @param bases [{ id, color }]  팀(또는 개인전 플레이어) 목록
   * @param opt   { w, h, piles }  맵 크기(타일), 눈더미 자리 개수
   */
  function generate(seed, bases, opt = {}) {
    const W = opt.w || 84, H = opt.h || 60;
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

    // 2) 기지(본부) 자리
    const order = SLOT_ORDER[Math.min(8, Math.max(1, bases.length))] || SLOT_ORDER[8];
    const baseInfo = bases.map((b, k) => {
      const [fx, fy] = SLOT_POS[order[k % order.length]];
      const bx = Math.max(9, Math.min(W - 10, Math.round(fx * W)));
      const by = Math.max(10, Math.min(H - 9, Math.round(fy * H)));
      return { id: b.id, color: b.color, x: bx, y: by, snowman: { x: bx + 3, y: by + 5 }, spawn: { x: bx, y: by + 4 }, door: { x: bx, y: by + 2 } };
    });

    // 3) 가운데: 얼어붙은 호수와 바위 언덕 (마을 광장 대신 자연 지형)
    for (let y = -6; y <= 6; y++) for (let x = -9; x <= 9; x++) {
      const d = (x * x) / 81 + (y * y) / 36 + (noise(cx + x, cy + y, 3, seed + 5) - 0.5) * 0.45;
      if (d < 1) { setG(cx + x, cy + y, 'i'); reserved[idx(cx + x, cy + y)] = 1; }
    }
    reserve(cx, cy, 9);
    const ponds = [[cx - Math.round(W * 0.22), cy - Math.round(H * 0.24), 4, 3], [cx + Math.round(W * 0.22), cy + Math.round(H * 0.25), 5, 3]];
    for (const [px, py, rx, ry] of ponds) {
      for (let y = -ry - 1; y <= ry + 1; y++) for (let x = -rx - 1; x <= rx + 1; x++) {
        const d = (x * x) / (rx * rx) + (y * y) / (ry * ry) + (noise(px + x, py + y, 3, seed + 5) - 0.5) * 0.5;
        if (d < 1 && inb(px + x, py + y)) { setG(px + x, py + y, 'i'); reserved[idx(px + x, py + y)] = 1; }
      }
    }
    // 호숫가 큰 바위들
    for (let k = 0; k < 9; k++) {
      const a = (k / 9) * Math.PI * 2 + R() * 0.4, rr = 1.12 + R() * 0.15;
      const x = Math.round(cx + Math.cos(a) * 9 * rr), y = Math.round(cy + Math.sin(a) * 6 * rr);
      if (inb(x, y) && ground[idx(x, y)] !== 'i' && !solid[idx(x, y)]) { objects.push({ t: 'rock', x, y, v: Math.floor(R() * 3) }); addSolid(x, y); }
    }

    // 4) 본부 → 호수 오솔길 (구불구불, 폭 1~2)
    const carvePath = (x0, y0, x1, y1) => {
      let x = x0, y = y0, guard = 0;
      while ((Math.abs(x - x1) > 1 || Math.abs(y - y1) > 1) && guard++ < 600) {
        for (let j = 0; j <= 1; j++) for (let i = 0; i <= 1; i++) {
          if (!inb(x + i, y + j)) continue;
          const g = ground[idx(x + i, y + j)];
          if (g !== 'i' && g !== 'b' && (i + j === 0 || hash(x + i, y + j, seed + 3) > 0.55)) setG(x + i, y + j, 'd');
          reserved[idx(x + i, y + j)] = 1;
        }
        const dx = x1 - x, dy = y1 - y;
        if (R() < 0.3) { if (R() < 0.5) y += R() < 0.5 ? 1 : -1; else x += R() < 0.5 ? 1 : -1; }
        else if (Math.abs(dx) * (0.6 + R() * 0.8) > Math.abs(dy)) x += Math.sign(dx); else y += Math.sign(dy);
        x = Math.max(4, Math.min(W - 5, x)); y = Math.max(4, Math.min(H - 5, y));
      }
    };
    baseInfo.forEach(b => carvePath(b.x, b.y + 6, cx, cy));

    // 5) 본부 (크고 안에 들어갈 수 있는 건물) + 앞마당 + 눈사람 + 깃발
    baseInfo.forEach(b => {
      const L = b.x + HQ.left, Tp = b.y + HQ.top;
      // 앞마당 (치운 눈)
      for (let y = -1; y <= 6; y++) for (let x = -7; x <= 7; x++) {
        const d = (x * x) / 56 + ((y - 3) * (y - 3)) / 16 + (hash(b.x + x, b.y + y, seed) - 0.5) * 0.2;
        if (d < 1) setG(b.x + x, b.y + 2 + y - 2, 'b');
      }
      reserve(b.x, b.y - 2, 9); reserve(b.x, b.y + 4, 6);
      // 바닥: 벽 자리는 돌, 실내는 나무 바닥, 가운데 양탄자
      for (let y = HQ.top; y <= HQ.bottom; y++) for (let x = HQ.left; x <= HQ.right; x++) setG(b.x + x, b.y + y, 'k');
      for (let y = HQ.inT; y <= HQ.inB; y++) for (let x = HQ.inL; x <= HQ.inR; x++) setG(b.x + x, b.y + y, 'h');
      for (let x = HQ.doorL; x <= HQ.doorR; x++) setG(b.x + x, b.y + HQ.bottom, 'h');
      for (let y = -2; y <= 1; y++) for (let x = -1; x <= 1; x++) setG(b.x + x, b.y + y, 'r');
      // 벽 (충돌)
      addSolid(L, Tp, 11, 2);                                   // 뒷벽
      addSolid(L, b.y + HQ.inT, 1, HQ.inB - HQ.inT + 1);        // 왼쪽 벽
      addSolid(b.x + HQ.right, b.y + HQ.inT, 1, HQ.inB - HQ.inT + 1);
      for (let x = HQ.left; x <= HQ.right; x++) if (x < HQ.doorL || x > HQ.doorR) addSolid(b.x + x, b.y + HQ.bottom);
      // 그림 조각 (실내는 지붕이 덮고, 내가 안에 들어가면 지붕이 사라짐)
      const own = { team: b.id, color: b.color, hq: b.id };
      objects.push({ t: 'hqback', x: L, y: Tp + 1, ...own });
      objects.push({ t: 'hqside', x: L, y: b.y + HQ.inT, ...own });
      objects.push({ t: 'hqside', x: b.x + HQ.right, y: b.y + HQ.inT, ...own, v: 1 });
      objects.push({ t: 'vault', x: b.x - 3, y: b.y + HQ.inT, ...own }); addSolid(b.x - 3, b.y + HQ.inT, 2, 1);
      objects.push({ t: 'counter', x: b.x + 1, y: b.y + HQ.inT, ...own }); addSolid(b.x + 1, b.y + HQ.inT, 3, 1);
      objects.push({ t: 'maptable', x: b.x - 4, y: b.y, ...own }); addSolid(b.x - 4, b.y, 2, 1);
      objects.push({ t: 'crate', x: b.x + 4, y: b.y, v: 0, ...own }); addSolid(b.x + 4, b.y);
      objects.push({ t: 'crate', x: b.x + 4, y: b.y - 1, v: 1, ...own }); addSolid(b.x + 4, b.y - 1);
      objects.push({ t: 'hqfront', x: L, y: b.y + HQ.bottom, ...own });
      objects.push({ t: 'hqroof', x: L, y: Tp, ...own });
      // 바깥: 눈사람, 깃발, 장작
      // 큰 팀 눈사람: 2x2 칸 (x~x+1, y-1~y)
      objects.push({ t: 'snowman', x: b.snowman.x, y: b.snowman.y, team: b.id, color: b.color });
      addSolid(b.snowman.x, b.snowman.y - 1, 2, 2);
      // 마당 장식: 가로등 · 울타리 · 선물 상자 (7단계)
      objects.push({ t: 'lamp', x: b.x - 2, y: b.y + 6 }); addSolid(b.x - 2, b.y + 6);
      objects.push({ t: 'lamp', x: b.x + 2, y: b.y + 6 }); addSolid(b.x + 2, b.y + 6);
      for (const fx of [-7, -6, -5, 5, 6, 7]) { objects.push({ t: 'fenceH', x: b.x + fx, y: b.y + 6 }); addSolid(b.x + fx, b.y + 6); }
      objects.push({ t: 'gift', x: b.x + 5, y: b.y + 4, v: 0, color: b.color }); addSolid(b.x + 5, b.y + 4);
      objects.push({ t: 'gift', x: b.x - 5, y: b.y + 3, v: 1, color: b.color }); addSolid(b.x - 5, b.y + 3);
      objects.push({ t: 'flag', x: b.x - 3, y: b.y + 4, team: b.id, color: b.color });
      addSolid(b.x - 3, b.y + 4, 1, 1);
      objects.push({ t: 'deco', v: 'logs', x: b.x + 6, y: b.y + 1 }); addSolid(b.x + 6, b.y + 1);
    });

    // 6) 호수 한가운데 섬의 큰 트리
    for (let y = -1; y <= 1; y++) for (let x = -2; x <= 2; x++) setG(cx + x, cy + y, 's');
    objects.push({ t: 'bigtree', x: cx - 1, y: cy - 1 });
    addSolid(cx - 1, cy - 1, 3, 2);

    // 7) 테두리 숲 (밖으로 못 나가게)
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const edge = Math.min(x, y, W - 1 - x, H - 1 - y);
      if (edge < 3) addSolid(x, y);
    }
    for (let y = 1; y < H; y += 2) for (let x = 0; x < W; x += 2) {
      const edge = Math.min(x, y, W - 1 - x, H - 1 - y);
      if (edge < 4) objects.push({ t: 'tree', x: x + (y % 4 === 1 ? 1 : 0), y, v: Math.floor(hash(x, y, seed) * 4), edge: 1 });
    }

    // 8) 작은 숲 군락 (예전보다 적게) + 풀숲
    const treeAt = new Uint8Array(W * H);
    for (let y = 5; y < H - 5; y++) for (let x = 5; x < W - 5; x++) {
      if (reserved[idx(x, y)] || ground[idx(x, y)] === 'd') continue;
      const f = fbm(x, y, seed + 11);
      if (f > 0.6 && hash(x, y, seed + 21) < 0.3) {
        let near = false;
        for (let j = -2; j <= 2 && !near; j++) for (let i = -1; i <= 1; i++) if (treeAt[idx(x + i, y + j)]) { near = true; break; }
        if (near) continue;
        treeAt[idx(x, y)] = 1;
        const deco = hash(x, y, seed + 31) < 0.08 ? 1 : 0;
        objects.push({ t: 'tree', x, y, v: Math.floor(hash(x, y, seed + 41) * 4), deco });
        addSolid(x, y);
      }
    }
    for (let y = 5; y < H - 5; y++) for (let x = 5; x < W - 5; x++) {
      if (reserved[idx(x, y)] || solid[idx(x, y)] || ground[idx(x, y)] === 'd') continue;
      if (fbm(x, y, seed + 57) > 0.68) { bush[idx(x, y)] = 1; objects.push({ t: 'bush', x, y, v: Math.floor(hash(x, y, seed + 9) * 3) }); }
    }
    // 외딴 나무 몇 그루
    for (let k = 0; k < W * H / 450; k++) {
      const x = 5 + Math.floor(R() * (W - 10)), y = 5 + Math.floor(R() * (H - 10));
      if (reserved[idx(x, y)] || !free(x, y) || ground[idx(x, y)] === 'd' || treeAt[idx(x, y - 1)] || treeAt[idx(x, y + 1)]) continue;
      treeAt[idx(x, y)] = 1; objects.push({ t: 'tree', x, y, v: Math.floor(R() * 4), deco: 0 }); addSolid(x, y);
    }

    // 9) 바위, 눈더미 자리(채집), 작은 풀
    for (let k = 0; k < W * H / 200; k++) {
      const x = 5 + Math.floor(R() * (W - 10)), y = 5 + Math.floor(R() * (H - 10));
      if (!free(x, y) || reserved[idx(x, y)] || ground[idx(x, y)] === 'i') continue;
      objects.push({ t: 'rock', x, y, v: Math.floor(R() * 3) }); addSolid(x, y);
    }
    // 눈더미는 서버가 파고/다시 쌓으므로 objects 가 아니라 piles 로 따로 돌려줍니다
    const piles = [];
    const wantPiles = opt.piles || Math.round(W * H / 85);
    const near = (x, y) => piles.some(p => Math.abs(p.x - x) + Math.abs(p.y - y) < 3);
    for (let k = 0; k < 8000 && piles.length < wantPiles; k++) {
      const x = 5 + Math.floor(R() * (W - 10)), y = 5 + Math.floor(R() * (H - 10));
      const g = ground[idx(x, y)];
      if (!free(x, y) || g === 'i' || g === 'b' || g === 'h' || g === 'k' || g === 'r' || g === 'd' || near(x, y)) continue;
      if (baseInfo.some(b => Math.abs(b.x - x) < 8 && y > b.y - 8 && y < b.y + 8)) continue;
      piles.push({ x, y, v: Math.floor(R() * 3) });
      reserved[idx(x, y)] = 1;
    }
    for (let k = 0; k < W * H / 90; k++) {
      const x = 4 + Math.floor(R() * (W - 8)), y = 4 + Math.floor(R() * (H - 8));
      const g = ground[idx(x, y)];
      if (!free(x, y) || g === 'i' || g === 'h' || g === 'k' || g === 'r' || reserved[idx(x, y)]) continue;
      objects.push({ t: 'tuft', x, y, v: Math.floor(R() * 4) });   // 밟고 지나갈 수 있는 작은 풀/돌
    }

    // y 순서로 정렬 (그리기 편하게)
    objects.sort((a, b) => a.y - b.y || a.x - b.x);
    return {
      seed, w: W, h: H, tile: TILE,
      ground: ground.join(''),
      solid: Array.from(solid).join(''),
      bush: Array.from(bush).join(''),
      objects, bases: baseInfo, piles
    };
  }

  return { generate, TILE, hash, noise, HQ, inHQ };
});
