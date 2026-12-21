/**
 * worldgen.js — 탑다운 맵 생성기 (서버·브라우저 공용)
 * ---------------------------------------------------------------
 * 한 칸 = 16px 타일.  같은 seed 면 항상 같은 맵이 나옵니다.
 *
 *  ground 문자열 (W*H)
 *    s 눈밭   g 눈 덮인 풀밭   d 오솔길   i 얼어붙은 호수   b 본부 앞마당   h 본부 나무 바닥   k 본부 벽 자리   r 본부 양탄자
 *  objects 배열  { t, x, y, v }  (x, y 는 타일 좌표)
 *    tree 소나무(줄기 칸이 벽) / bush 풀숲(들어가면 안 보임) / rock 바위(벽) / tuft 작은 눈 둔덕 / fenceH·fenceV 울타리(벽) / gift 선물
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
  const scenes = ['creek', 'plaza', 'grove'];
  function winterSize(n) { return n <= 4 ? { w: 72, h: 54 } : { w: 84, h: 72 }; }
  const detailCache = new WeakMap();
  const basesOfProps = { tree: [4, 4, 12, 12], rock: [2, 5, 14, 14], gift: [2, 7, 14, 14], lamp: [5, 6, 11, 13], flag: [5, 6, 12, 14], fenceH: [0, 7, 16, 11], fenceV: [6, 0, 10, 16] };
  function details(w) {
    if (detailCache.has(w)) return detailCache.get(w);
    const index = new Map();
    for (const o of w.objects || []) {
      const rect = basesOfProps[o.t], i = o.y * w.w + o.x;
      if (!rect || o.edge || o.bridgeRail || o.ring || o.big || w.ground[i] === 'i' || index.has(i)) { index.set(i, null); continue; }
      index.set(i, rect);
    }
    detailCache.set(w, index);
    return index;
  }
  function solidAt(w, x, y) {
    const tx = Math.floor(x / TILE), ty = Math.floor(y / TILE);
    if (tx < 0 || ty < 0 || tx >= w.w || ty >= w.h) return true;
    const i = ty * w.w + tx;
    if (w.solid[i] !== '1') return false;
    const r = details(w).get(i), a = x - tx * TILE, b = y - ty * TILE;
    return !r || (a >= r[0] && a < r[2] && b >= r[1] && b < r[3]);
  }
  function feetBlocked(w, x, y) {
    return solidAt(w, x - 5, y - 3) || solidAt(w, x + 5, y - 3) || solidAt(w, x, y - 3) || solidAt(w, x - 5, y) || solidAt(w, x + 5, y) || solidAt(w, x, y);
  }
  function inWater(w, x, y) {
    const tx = Math.floor(x / TILE), ty = Math.floor(y / TILE);
    return tx >= 0 && tx < w.w && ty >= 0 && ty < w.h && w.ground[ty * w.w + tx] === 'i';
  }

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
  function inHQ(base, tx, ty) { return base.shop ? Math.hypot(tx - base.shop.x, ty - base.shop.y) <= 5 : tx >= base.x + HQ.inL && tx <= base.x + HQ.inR && ty >= base.y + HQ.inT && ty <= base.y + HQ.inB; }
  function feetAtGate(w, x, y, fromY = y) {
    return w.bases.some(b => !b.shop && x + 5 >= (b.x + HQ.doorL) * TILE && x - 5 < (b.x + HQ.doorR + 1) * TILE && Math.max(y, fromY) >= (b.y + HQ.bottom) * TILE && Math.min(y, fromY) - 3 < (b.y + HQ.bottom) * TILE + 4);
  }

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

    const keep = new Uint8Array(W * H);       // 본부 마당·광장·호수 (울타리·풀숲 금지)

    const scene = scenes.includes(opt.scene) ? opt.scene : null;
    const creek = scene === 'creek', grove = scene === 'grove';
    const mx = Math.floor(W / 2), my = Math.floor(H / 2);
    const cx = mx + (creek ? 10 : grove ? 8 : 0), cy = my - (creek ? 7 : grove ? 5 : 0);
    let bridge = null;

    // 2) 기지(본부) 자리
    const order = SLOT_ORDER[Math.min(8, Math.max(1, bases.length))] || SLOT_ORDER[8];
    const baseInfo = bases.map((b, k) => {
      if (scene) {
        const side = k % 2, rank = Math.floor(k / 2), count = Math.ceil((bases.length - side) / 2);
        const bx = side ? W - 11 : 10;
        const by = count === 1 ? my - 1 : Math.round(12 + rank * (H - 23) / (count - 1));
        return { id: b.id, color: b.color, x: bx, y: by, snowman: { x: bx + 3, y: by + 5 }, spawn: { x: bx, y: by + 4 }, door: { x: bx, y: by + 2 } };
      }
      const [fx, fy] = SLOT_POS[order[k % order.length]];
      const bx = Math.max(9, Math.min(W - 10, Math.round(fx * W)));
      const by = Math.max(10, Math.min(H - 9, Math.round(fy * H)));
      return { id: b.id, color: b.color, x: bx, y: by, snowman: { x: bx + 3, y: by + 5 }, spawn: { x: bx, y: by + 4 }, door: { x: bx, y: by + 2 } };
    });

    paintOriginalLayout();

    function paintOriginalLayout() {
    // 3) 가운데 광장: 큰 트리 둘레 원형 길 (8단계 — 참고 그림처럼 길이 트리로 모임)
    const plazaRx = 6.2, plazaRy = 4.6;
    reserve(cx, cy, 4);
    for (let y = -6; y <= 6; y++) for (let x = -8; x <= 8; x++) {
      const q = Math.sqrt((x * x) / (plazaRx * plazaRx) + (y * y) / (plazaRy * plazaRy));
      if (q <= 1.25 && inb(cx + x, cy + y)) { keep[idx(cx + x, cy + y)] = 1; reserved[idx(cx + x, cy + y)] = 1; }
      if (q > 0.8 && q < 1.24) setG(cx + x, cy + y, scene === 'plaza' ? 'b' : 'd');
    }

    // 4) 본부 → 광장: 부드럽게 휘는 넓은 흙길 (폭 약 2.5칸)
    const paintPath = (fx, fy, r) => {
      for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) {
        const x = Math.round(fx) + i, y = Math.round(fy) + j; if (!inb(x, y)) continue;
        const d = Math.hypot(x - fx, y - fy);
        if (d <= r && 'sgd'.includes(ground[idx(x, y)])) setG(x, y, 'd');
        if (d <= r + 1.2) reserved[idx(x, y)] = 1;
      }
    };
    const bez = (p0, p1, p2, p3, t) => { const u = 1 - t; return [u * u * u * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t * t * t * p3[0], u * u * u * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t * t * t * p3[1]]; };
    baseInfo.forEach((b, k) => {
      const side = Math.abs(cx - b.x) > 6 ? Math.sign(cx - b.x) : (k % 2 ? -1 : 1);
      let s0, c1;
      if (b.y < cy - 6 && Math.abs(cx - b.x) <= 6) { s0 = [b.x, b.y + 7]; c1 = [b.x, b.y + 7 + Math.abs(cy - b.y) * 0.45]; }
      else if (b.y > cy + 6 && Math.abs(cx - b.x) <= 6) { s0 = [b.x + side * 8.5, b.y + 3]; c1 = [s0[0] + side * 1.5, s0[1] - Math.abs(b.y - cy) * 0.5]; }
      else { s0 = [b.x + side * 8.5, b.y + 4]; c1 = [s0[0] + side * Math.max(4, Math.abs(cx - s0[0]) * 0.55), s0[1] + (Math.abs(b.y - cy) < 6 ? (hash(k, 5, seed) < 0.5 ? -7 : 7) : (b.y < cy ? 4 : -4))]; }
      if (creek && b.x < mx) {
        for (let t = 0; t <= 1; t += .009) {
          const [x, y] = bez(s0, [s0[0] + 4, s0[1]], [mx - 11, my - 3], [mx - 4, my], t);
          paintPath(x, y, 1.35);
        }
        return;
      }
      const ang = Math.atan2((s0[1] - cy) / plazaRy, (s0[0] - cx) / plazaRx);
      const e = [cx + Math.cos(ang) * plazaRx, cy + Math.sin(ang) * plazaRy];
      const wig = (hash(k, 3, seed) < 0.5 ? -1 : 1) * 4;
      const c2 = [e[0] + Math.cos(ang) * 7 - Math.sin(ang) * wig, e[1] + Math.sin(ang) * 6 + Math.cos(ang) * wig];
      const len = Math.hypot(e[0] - s0[0], e[1] - s0[1]) * 1.4;
      for (let t = 0; t <= 1; t += 0.25 / len) { const [x, y] = bez(s0, c1, c2, e, t); paintPath(x, y, 1.15); }
    });

    // 얼어붙은 호수: 본부·광장·길에서 가장 먼 빈 자리 하나 (+ 큰 맵이면 작은 것 하나 더)
    const pondCand = [[0.5, 0.2], [0.5, 0.8], [0.3, 0.5], [0.7, 0.5], [0.32, 0.3], [0.68, 0.7], [0.32, 0.7], [0.68, 0.3], [0.5, 0.28], [0.5, 0.72]];
    const ponds = [];
    const tryPond = (rx, ry) => {
      let best = null, bs = -1;
      for (const [fx, fy] of pondCand) {
        const px = Math.round(fx * W), py = Math.round(fy * H);
        if (px - rx < 6 || px + rx > W - 7 || py - ry < 6 || py + ry > H - 7) continue;
        if (baseInfo.some(b => Math.abs(b.x - px) < rx + 12 && Math.abs(b.y - py) < ry + 11) || (Math.abs(cx - px) < rx + 9 && Math.abs(cy - py) < ry + 7)) continue;
        let bad = 0;
        for (let y = -ry - 2; y <= ry + 2; y++) for (let x = -rx - 2; x <= rx + 2; x++) {
          if ((x * x) / ((rx + 2) ** 2) + (y * y) / ((ry + 2) ** 2) > 1) continue;
          const g = ground[idx(px + x, py + y)]; if (g !== 's' || keep[idx(px + x, py + y)]) bad++;
        }
        if (bad) continue;
        const dB = Math.min(...baseInfo.map(b => Math.hypot((b.x - px) / rx, (b.y - py) / ry)), Math.hypot((cx - px) / rx, (cy - py) / ry));
        if (ponds.some(q => Math.hypot(q[0] - px, q[1] - py) < 16)) continue;
        if (dB > bs) { bs = dB; best = [px, py, rx, ry]; }
      }
      return best;
    };
    if (grove) ponds.push([mx - 8, my + 4, 9, 7]);
    else if (scene === 'plaza') ponds.push([mx - 5, my + 12, 7, 4]);
    else if (!creek) for (const [rx, ry] of [[Math.round(W * 0.09), Math.round(H * 0.09)], [Math.round(W * 0.07), Math.round(H * 0.07)], [5, 4]]) { const p = tryPond(rx, ry); if (p) { ponds.push(p); break; } }
    bridge = creek ? { x: mx, y: my } : null;
    if (bridge) {
      // The same drawn deck, bank and rail tiles define the route and obstacles.
      for (let y = 0; y < H; y++) {
        const dy = y - my;
        const channel = mx + Math.sin(dy * .135) * Math.min(7, Math.abs(dy) * .5) + dy * .22;
        for (let x = Math.floor(channel - 5); x <= Math.ceil(channel + 5); x++) {
          if (!inb(x, y) || Math.abs(x - channel) > 2.8 + (noise(x, y, 4, seed) - .5)) continue;
          reserved[idx(x, y)] = keep[idx(x, y)] = 1;
          setG(x, y, 'i');
        }
      }
      for (let y = my - 2; y <= my + 2; y++) for (let x = mx - 4; x <= mx + 4; x++) {
        setG(x, y, 'c'); reserved[idx(x, y)] = keep[idx(x, y)] = 1;
        solid[idx(x, y)] = 0;
        if (Math.abs(y - my) === 2) { objects.push({ t: 'fenceH', x, y, bridgeRail: true }); addSolid(x, y); }
      }
      for (let t = 0; t <= 1; t += .025) {
        const [x, y] = bez([mx + 4, my], [mx + 10, my], [cx + 5, cy + 7], [cx + 4, cy + 3], t);
        paintPath(x, y, 1.35);
      }
      for (const side of [-1, 1]) {
        const x = mx + 5 * side, y = my - side * 2;
        objects.push({ t: 'lamp', x, y }); addSolid(x, y); keep[idx(x, y)] = 1;
      }
    }
    for (const [px, py, rx, ry] of ponds) {
      for (let y = -ry - 1; y <= ry + 1; y++) for (let x = -rx - 1; x <= rx + 1; x++) {
        const d = (x * x) / (rx * rx) + (y * y) / (ry * ry) + (noise(px + x, py + y, 3, seed + 5) - 0.5) * 0.35;
        if (d < 1) setG(px + x, py + y, 'i');
        if (d < 1.9) { reserved[idx(px + x, py + y)] = 1; keep[idx(px + x, py + y)] = 1; }
      }
      // 호숫가: 눈 모자 쓴 바위 무리 (두 군데)
      const a0 = R() * 6.28;
      for (const arc of [a0, a0 + 2.6 + R()]) for (let k = 0; k < 4; k++) {
        const a = arc + k * 0.32, x = Math.round(px + Math.cos(a) * (rx + 1.2)), y = Math.round(py + Math.sin(a) * (ry + 1.1));
        if (inb(x, y) && ground[idx(x, y)] === 's' && !solid[idx(x, y)]) { objects.push({ t: 'rock', x, y, v: k % 3, big: k === 1 ? 1 : 0 }); addSolid(x, y); }
      }
      for (const side of [-1, 1]) {
        let x = px + side * rx, y = py;
        while (inb(x, y) && (ground[idx(x, y)] === 'i' || solid[idx(x, y)])) x += side;
        if (inb(x, y) && (scene === 'grove' || scene === 'plaza')) {
          objects.push({ t: 'lamp', x, y }); addSolid(x, y); keep[idx(x, y)] = 1;
        }
      }
    }

    // 5) 본부 (크고 안에 들어갈 수 있는 건물) + 앞마당 + 눈사람 + 깃발
    function placeHQ(b) {
      const L = b.x + HQ.left, Tp = b.y + HQ.top;
      // 앞마당 (치운 눈)
      for (let y = -1; y <= 6; y++) for (let x = -7; x <= 7; x++) {
        const d = (x * x) / 56 + ((y - 3) * (y - 3)) / 16 + (hash(b.x + x, b.y + y, seed) - 0.5) * 0.2;
        if (d < 1) setG(b.x + x, b.y + 2 + y - 2, 'b');
      }
      reserve(b.x, b.y - 2, 9); reserve(b.x, b.y + 4, 6);
      for (let y = -9; y <= 9; y++) for (let x = -10; x <= 10; x++) if (inb(b.x + x, b.y + y)) keep[idx(b.x + x, b.y + y)] = 1;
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
    }
    baseInfo.forEach(placeHQ);

    // 6) 광장 한가운데 큰 크리스마스트리 + 둘레 울타리 + 선물
    objects.push({ t: 'bigtree', x: cx - 1, y: cy - 1 });
    addSolid(cx - 1, cy - 1, 3, 2);
    for (let x = -3; x <= 3; x++) { objects.push({ t: 'fenceH', x: cx + x, y: cy - 3, ring: 1 }); objects.push({ t: 'fenceH', x: cx + x, y: cy + 2, ring: 1 }); addSolid(cx + x, cy - 3); addSolid(cx + x, cy + 2); }
    for (let y = -2; y <= 1; y++) { objects.push({ t: 'fenceV', x: cx - 3, y: cy + y, ring: 1 }); objects.push({ t: 'fenceV', x: cx + 3, y: cy + y, ring: 1 }); addSolid(cx - 3, cy + y); addSolid(cx + 3, cy + y); }
    [[-2, 1, 0], [2, 1, 1], [-2, 0, 2], [2, 0, 0], [-1, 1, 1], [1, 1, 2]].forEach(([x, y, v]) => { objects.push({ t: 'gift', x: cx + x, y: cy + y, v, color: ['#e5483f', '#3f88c4', '#e9b949'][v] }); addSolid(cx + x, cy + y); });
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
    // 숲 가장자리를 들쭉날쭉하게 (안쪽으로 한두 줄 더)
    for (let y = 3; y < H - 3; y++) for (let x = 3; x < W - 3; x++) {
      const edge = Math.min(x, y, W - 1 - x, H - 1 - y);
      if (edge < 4 || edge > 6 || reserved[idx(x, y)] || keep[idx(x, y)] || solid[idx(x, y)] || ground[idx(x, y)] !== 's') continue;
      const lim = 4 + noise(x, y, 5, seed + 61) * 3.2;
      if (edge < lim && x % 2 === (y % 4 === 1 ? 1 : 0) && y % 2 === 1) { objects.push({ t: 'tree', x, y, v: Math.floor(hash(x, y, seed + 2) * 4), edge: 1 }); addSolid(x, y); }
    }

    // 8) 몇 그루 작은 숲 + 풀숲 무리 (2~4개씩 모여 있음) + 길가 울타리
    const treeAt = new Uint8Array(W * H);
    for (let y = 6; y < H - 6; y++) for (let x = 6; x < W - 6; x++) {
      if (!free(x, y) || reserved[idx(x, y)] || keep[idx(x, y)] || ground[idx(x, y)] !== 's') continue;
      const f = fbm(x, y, seed + 11);
      const lakeShore = grove && Math.abs(Math.hypot((x - mx + 8) / 9, (y - my - 4) / 7) - 1.43) < .42;
      if (f > (lakeShore ? .48 : grove ? .58 : .64) && hash(x, y, seed + 21) < (lakeShore ? .46 : .3)) {
        let near = false;
        for (let j = -2; j <= 2 && !near; j++) for (let i = -1; i <= 1; i++) if (treeAt[idx(x + i, y + j)]) { near = true; break; }
        if (near) continue;
        treeAt[idx(x, y)] = 1;
        objects.push({ t: 'tree', x, y, v: Math.floor(hash(x, y, seed + 41) * 4), deco: hash(x, y, seed + 31) < 0.12 ? 1 : 0 });
        addSolid(x, y);
      }
    }
    const okField = (x, y) => inb(x, y) && free(x, y) && !reserved[idx(x, y)] && !keep[idx(x, y)] && ground[idx(x, y)] === 's' && Math.min(x, y, W - 1 - x, H - 1 - y) > 5;
    for (let k = 0; k < Math.round(W * H / 190); k++) {
      const x = 6 + Math.floor(R() * (W - 12)), y = 6 + Math.floor(R() * (H - 12));
      if (!okField(x, y)) continue;
      const n = 2 + Math.floor(R() * 3), cells = [[x, y]];
      for (let t = 0; t < 8 && cells.length < n; t++) { const [bx, by] = cells[Math.floor(R() * cells.length)]; const d = [[1, 0], [-1, 0], [0, -1], [0, 1]][Math.floor(R() * 4)]; const nx = bx + d[0], ny = by + d[1]; if (okField(nx, ny) && !cells.some(c => c[0] === nx && c[1] === ny)) cells.push([nx, ny]); }
      cells.forEach(([bx, by]) => { bush[idx(bx, by)] = 1; objects.push({ t: 'bush', x: bx, y: by, v: Math.floor(hash(bx, by, seed + 9) * 3) }); });
    }
    // 길가와 들판의 짧은 나무 울타리 (3~4칸)
    let fences = 0;
    for (let k = 0; k < 400 && fences < 4 + baseInfo.length * 2; k++) {
      const x = 6 + Math.floor(R() * (W - 12)), y = 6 + Math.floor(R() * (H - 12));
      if (ground[idx(x, y)] !== 'd' || keep[idx(x, y)]) continue;
      const vert = R() < 0.35, len = vert ? 3 : 3 + Math.floor(R() * 2), off = R() < 0.5 ? -2 : 2;
      const cellsF = [];
      for (let q = 0; q < len; q++) cellsF.push(vert ? [x + off, y - 1 + q] : [x - 1 + q, y + off]);
      const ok = cellsF.every(([fx, fy]) => inb(fx, fy) && !solid[idx(fx, fy)] && !bush[idx(fx, fy)] && !keep[idx(fx, fy)] && ground[idx(fx, fy)] === 's') &&
        cellsF.every(([fx, fy]) => { for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) if (inb(fx + i, fy + j) && solid[idx(fx + i, fy + j)]) return false; return true; });
      if (!ok) continue;
      cellsF.forEach(([fx, fy]) => { objects.push({ t: vert ? 'fenceV' : 'fenceH', x: fx, y: fy }); addSolid(fx, fy); reserved[idx(fx, fy)] = 1; });
      fences++;
    }
    // 외딴 나무 몇 그루
    for (let k = 0; k < W * H / 700; k++) {
      const x = 6 + Math.floor(R() * (W - 12)), y = 6 + Math.floor(R() * (H - 12));
      if (!okField(x, y) || treeAt[idx(x, y - 1)] || treeAt[idx(x, y + 1)]) continue;
      treeAt[idx(x, y)] = 1; objects.push({ t: 'tree', x, y, v: Math.floor(R() * 4), deco: R() < 0.15 ? 1 : 0 }); addSolid(x, y);
    }

    // 9) 바위, 눈더미 자리(채집), 작은 풀
    for (let k = 0; k < W * H / 420; k++) {
      const x = 5 + Math.floor(R() * (W - 10)), y = 5 + Math.floor(R() * (H - 10));
      if (!free(x, y) || reserved[idx(x, y)] || keep[idx(x, y)] || ground[idx(x, y)] !== 's') continue;
      objects.push({ t: 'rock', x, y, v: Math.floor(R() * 3) }); addSolid(x, y);
    }
    // 눈더미는 서버가 파고/다시 쌓으므로 objects 가 아니라 piles 로 따로 돌려줍니다
    const piles = [];
    const wantPiles = opt.piles ?? Math.round(W * H / 85);
    const start = baseInfo[0]?.spawn || { x: mx, y: my };
    const queue = [idx(start.x, start.y)], seen = new Set(queue);
    for (let i = 0; i < queue.length; i++) for (const n of [queue[i] - 1, queue[i] + 1, queue[i] - W, queue[i] + W]) {
      if (solid[n] === 0 && !seen.has(n)) { seen.add(n); queue.push(n); }
    }
    const spots = queue.filter(i => ground[i] === 's' && !keep[i] && !bush[i] && !baseInfo.some(b => inHQ(b, i % W, i / W | 0)) && Math.min(i % W, i / W | 0, W - 1 - i % W, H - 1 - (i / W | 0)) >= 5);
    const addPile = i => { piles.push({ x: i % W, y: i / W | 0, v: Math.floor(R() * 3) }); reserved[i] = 1; };
    const clearAt = (i, gap) => !piles.some(p => Math.abs(p.x - i % W) + Math.abs(p.y - (i / W | 0)) < gap);
    if (wantPiles >= baseInfo.length) for (const b of baseInfo) {
      const dist = i => Math.abs(i % W - b.x) + Math.abs((i / W | 0) - b.spawn.y);
      const nearest = spots.reduce((best, i) => clearAt(i, 3) && (best == null || dist(i) < dist(best)) ? i : best, null);
      if (nearest != null) addPile(nearest);
    }
    for (let i = spots.length - 1; i > 0; i--) { const k = R() * (i + 1) | 0; [spots[k], spots[i]] = [spots[i], spots[k]]; }
    for (const gap of [3, 2, 1]) for (const i of spots) {
      if (piles.length >= wantPiles) break;
      if (clearAt(i, gap)) addPile(i);
    }
    for (let k = 0; k < W * H / 70; k++) {
      const x = 4 + Math.floor(R() * (W - 8)), y = 4 + Math.floor(R() * (H - 8));
      const g = ground[idx(x, y)];
      if (!free(x, y) || g !== 's' || reserved[idx(x, y)]) continue;
      objects.push({ t: 'tuft', x, y, v: Math.floor(R() * 4) });   // 밟고 지나갈 수 있는 작은 눈 둔덕
    }

    // Thin interior trees after putting down bushes and paths to preserve them.
    for (let i = objects.length - 1; i >= 0; i--) {
      const o = objects[i];
      if (o.t === 'tree' && !o.edge && hash(o.x, o.y, seed + 811) < .17) {
        solid[idx(o.x, o.y)] = 0;
        objects.splice(i, 1);
      }
    }
    return { ...finish(piles), scene, bridge };

    function finish(piles) {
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
  }

  const captureMaps = [
    { seed: 54191, scene: 'plaza', name: '눈꽃 광장' },
    { seed: 17317, scene: 'creek', name: '별빛 장터' },
    { seed: 7819, scene: 'grove', name: '전나무 정원' }
  ];
  function generateCapture(index, bases) {
    const spec = captureMaps[index % captureMaps.length];
    const { seed, scene } = spec;
    const original = generate(seed,bases,{...winterSize(bases.length),scene,piles:0});
    const {w,h} = original, cx=w>>1, cy=h>>1, market=scene==='creek';
    const ground = Array.from(original.ground,tile=>'sbdg'.includes(tile)?tile:'s');
    const solid = new Uint8Array(w*h), bush = new Uint8Array(w*h), clearProps=new Uint8Array(w*h), artwork=[];
    const inb = (x,y)=>x>=0&&x<w&&y>=0&&y<h;
    const setG = (x,y,c)=>{if(inb(x,y)) ground[y*w+x]=c;};
    const addSolid = (x,y,n=1)=>{for(let i=0;i<n;i++) if(inb(x+i,y)) solid[y*w+x+i]=1;};
    const reserve = (x,y,n)=>{for(let j=-n;j<=n;j++) for(let i=-n;i<=n;i++) if(i*i+j*j<=n*n&&inb(x+i,y+j)) clearProps[(y+j)*w+x+i]=1;};
    const trees = [];
    const homes = bases.map((b,i) => {
      const a = Math.PI * (scene === 'plaza' ? 1 : market ? .90 : 1.13) + i * 2 * Math.PI / bases.length;
      const x = Math.round(cx + (cx - 9) * Math.cos(a)), y = Math.round(cy + (cy - 9) * Math.sin(a));
      const d = Math.hypot(cx - x, cy - y), fx = (cx - x) / d, fy = (cy - y) / d;
      const shop = { x:x - Math.round(fx * 3), y:y - Math.round(fy * 3), fx, fy };
      return { id:b.id, name:b.name, color:b.color, x, y, shop, spawn:{ x,y }, door:{ x,y } };
    });
    const paint = ({setG,reserve,addSolid,objects,inb}) => {
      const taken = new Set(homes.map(b=>b.y*w+b.x));
      const put = (t,x,y,props={}) => {
        const key=y*w+x;
        if (!inb(x,y) || Math.min(x,y,w-1-x,h-1-y)<4 || taken.has(key)) return;
        taken.add(key); objects.push({ t,x,y,...props }); reserve(x,y,1);
        if (t!=='tuft' && t!=='captureLights') addSolid(x,y);
      };
      const treeAt = (x,y,team,color) => {
        put('captureTree',x,y,{team,color});
        trees.push({id:team||'center',x:x*TILE+8,y:y*TILE+12,color});
      };
      treeAt(cx,cy,null,'#e9b949');
      addSolid(cx-1,cy,3);
      for (const b of homes) {
        reserve(b.x,b.y,8);
        const {fx,fy}=b.shop;
        treeAt(b.x+Math.round(fx*4),b.y+Math.round(fy*4),b.id,b.color);
        put('captureStall',b.shop.x,b.shop.y,{fx,fy,color:b.color});
      }
      const patch = (px,py,rx,ry,tile) => {
        for (let y=Math.floor(py-ry-1);y<=py+ry+1;y++) for (let x=Math.floor(px-rx-1);x<=px+rx+1;x++) {
          const r=Math.hypot((x-px)/rx,(y-py)/ry)+(noise(x,y,3,seed+23)-.5)*.22;
          if (r<1.23) reserve(x,y,1);
          if (r<1) setG(x,y,tile);
        }
      };
      for (let y=cy-8;y<=cy+8;y++) for (let x=cx-9;x<=cx+9;x++) {
        if (ground[y*w+x]==='b') setG(x,y,'g');
      }
      patch(cx,cy,5.5,3.5,'b');
      reserve(cx,cy,5);
      put('captureLights',cx,cy-5,{span:91});
      for (const side of [-1,1]) {
        put('lamp',cx+side*6,cy+2);
        put('gift',cx+side*3,cy+1,{v:1,color:side<0?'#e5483f':'#3f88c4'});
        put('gift',cx+side*2,cy-1,{v:0});
        if (market) {
          put('lamp',cx+side*12,cy-5);
          for (let d=0;d<3;d++) put('fenceH',cx+side*(10+d),cy-7);
          put('gift',cx+side*11,cy-6,{v:1,color:'#b95b48'});
        } else if (scene==='grove') {
          put('tree',cx+side*10,cy-5,{v:1,deco:1});
          put('tree',cx+side*12,cy-3,{v:2});
          put('rock',cx+side*9,cy+5,{v:1,big:true});
        } else {
          put('lamp',cx+side*5,cy-5);
          put('rock',cx+side*9,cy-3,{v:2,big:true});
        }
      }
      for (const [i,b] of homes.entries()) {
        const {fx,fy}=b.shop;
        const prop = (t,f,s,extra) => put(t,Math.round(b.x+f*fx-s*fy),Math.round(b.y+f*fy+s*fx),extra);
        patch(b.x,b.y,4.6,3.5,'g');
        patch(b.shop.x,b.shop.y,2.7,1.7,'b');
        // Connect the replacement camps to the original paths and clearing.
        const length=Math.hypot(cx-b.x,cy-b.y), bend=scene==='grove'?5:market?4:3;
        for (let d=3;d<length-6;d+=.55) {
          const side=Math.sin(Math.PI*d/length)*bend*(i%2?-1:1), x=b.x+d*fx-side*fy, y=b.y+d*fy+side*fx;
          const px=Math.round(x),py=Math.round(y);
          reserve(px,py,2);
          for(let j=-1;j<=1;j++) for(let k=-1;k<=1;k++) if(Math.hypot(px+k-x,py+j-y)<1.33) setG(px+k,py+j,'d');
        }
        for (const s of [-1,1]) {
          prop('lamp',1,s*3.5);
          prop('gift',3.8,s*2.4,{v:s<0?0:1,color:b.color});
          prop('tree',-4.9,s*4.6,{v:s<0?1:2,deco:s<0?1:0});
          prop('tuft',2,s*5,{v:2});
          for (const f of [-3,-2]) prop(Math.abs(fx)>Math.abs(fy)?'fenceH':'fenceV',f,s*4.6);
        }
        prop('flag',-1,-3.3,{color:b.color});
        prop('deco',-3.4,3.1,{v:'logs'});
        prop('captureLights',-4,0,{span:68});
        prop('captureLights',12,i%2 ? -4 : 4,{span:58});
        prop('gift',9,i%2 ? -4 : 4,{v:1,color:b.color});
      }
    };
    paint({setG,reserve,addSolid,objects:artwork,inb});
    const oldTree=original.objects.find(o=>o.t==='bigtree');
    const scenery=original.objects.filter(o=>{
      if (!['tree','bush','rock','fenceH','fenceV','lamp','gift','tuft','deco'].includes(o.t) || o.ring || o.bridgeRail || !inb(o.x,o.y)) return false;
      const i=o.y*w+o.x;
      if (clearProps[i]) return false;
      if (original.bases.some(b=>Math.abs(o.x-b.x)<=8&&Math.abs(o.y-b.y)<=8)) return false;
      return !oldTree || Math.hypot(o.x-oldTree.x,o.y-oldTree.y)>4;
    }).map(o=>o.t==='tree'&&!o.edge&&!o.deco&&hash(o.x,o.y,seed+91)<.43?{...o,deco:1}:o);
    for(let y=0;y<h;y++) for(let x=0;x<w;x++) if(Math.min(x,y,w-x-1,h-y-1)<3) addSolid(x,y);
    for (const o of scenery) {
      const i=o.y*w+o.x;
      if(o.t==='bush') bush[i]=1;
      else if(o.t!=='tuft'&&(original.solid[i]==='1'||o.t==='lamp')) addSolid(o.x,o.y);
    }
    const objects=[...scenery,...artwork].sort((a,b)=>a.y-b.y||a.x-b.x);
    return {seed,w,h,scene,tile:TILE,ground:ground.join(''),solid:solid.join(''),bush:bush.join(''),objects,bases:homes,piles:[],captureMap:spec.name,trees};
  }
  function onCaptureStone(w,x,y) {
    const tree=(w.capture?.trees || w.trees)?.find(t=>t.id==='center');
    return !!tree && Math.abs(x-tree.x)<TILE*6 && Math.abs(y-tree.y)<TILE*4 && w.ground[Math.floor(y/TILE)*w.w+Math.floor(x/TILE)]==='b';
  }
  return { generate, generateCapture, captureMaps, scenes, winterSize, solidAt, feetBlocked, feetAtGate, inWater, onCaptureStone, TILE, hash, noise, HQ, inHQ };
});
