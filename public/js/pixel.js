/**
 * pixel.js — 16x16 도트 스프라이트 (임시 그림)
 * ---------------------------------------------------------------
 * - 글자 한 칸 = 픽셀 1개.  '.' 은 투명.
 * - 나중에 에셋 PNG가 생기면 어드민에서 업로드 → 그 그림이 우선 사용됩니다 (2단계부터).
 * - 캐릭터는 16x32, 'H'/'h' 자리가 모자 색(팀 색)으로 칠해집니다.
 */
(function () {
  const SPRITES = {
    player: [
      '................',
      '................',
      '.......ww.......',
      '......wwww......',
      '.......hh.......',
      '......hHHh......',
      '.....hHHHHh.....',
      '....hHHHHHHh....',
      '...hHHHHHHHHh...',
      '...wwwwwwwwww...',
      '...wwwwwwwwww...',
      '...osssssssso...',
      '...osskssksso...',
      '...osskssksso...',
      '...oppssssppo...',
      '....osssssso....',
      '....rrrrrrrr....',
      '...rrrrrrrrrr...',
      '...ccrrcccccc...',
      '..cccrrccccccc..',
      '..cccccccccccc..',
      '..HccccccccccH..',
      '..HccccccccccH..',
      '...cccccccccc...',
      '...cccc..cccc...',
      '...dddd..dddd...',
      '...dddd..dddd...',
      '...bbbb..bbbb...',
      '..bbbbb..bbbbb..',
      '................',
      '................',
      '................'
    ],
    snowman: [
      '................',
      '......kkkk......',
      '......kkkk......',
      '.....rrrrrr.....',
      '....kkkkkkkk....',
      '.....wwwwww.....',
      '....wwkwwkww....',
      '....wwwoowww....',
      '.....weeeew.....',
      '....gggggggg....',
      '...wwwwgwwwww...',
      '..wwwwwkwwwwee..',
      '..wwwwwwwwwwee..',
      '..wwwwwkwwwwee..',
      '...wwwwwwwwee...',
      '....eeeeeeee....'
    ],
    snowball: [
      '................',
      '................',
      '................',
      '................',
      '......wwww......',
      '.....wwwwww.....',
      '....wwwwwwee....',
      '....wwwwwwee....',
      '....wwwwweee....',
      '....wwwweeee....',
      '.....eeeeee.....',
      '......eeee......',
      '................',
      '................',
      '................',
      '................'
    ],
    shovel: [
      '................',
      '...........nn...',
      '..........nNNn..',
      '...........nn...',
      '..........n.....',
      '.........n......',
      '........n.......',
      '.......n........',
      '.....mmm........',
      '....mMMMm.......',
      '...mMMMMm.......',
      '...mMMMm........',
      '...mMMm.........',
      '....mm..........',
      '................',
      '................'
    ],
    gift: [
      '................',
      '.....yy..yy.....',
      '......yyyy......',
      '...RRRRyyRRRR...',
      '...RRRRyyRRRR...',
      '...yyyyyyyyyy...',
      '...rrrryyrrrr...',
      '...rrrryyrrrr...',
      '...rrrryyrrrr...',
      '...rrrryyrrrr...',
      '...rrrryyrrrr...',
      '...rrrryyrrrr...',
      '...qqqqyyqqqq...',
      '................',
      '................',
      '................'
    ]
  };

  const PALETTE = {
    w: '#ffffff', e: '#c6d8f2', o: '#6b4733', s: '#ffd9b8', k: '#1d1f2b', p: '#ff9c9c',
    r: '#d23c36', R: '#ee5a52', q: '#9e2a25', c: '#2d4377', d: '#1c2643', b: '#5b3b2b',
    g: '#2fa04a', y: '#ffc83d', n: '#8a5a35', N: '#b07a4c', m: '#6f7f99', M: '#b9c7dd'
  };

  function shade(hex, amt) {
    const n = parseInt(hex.slice(1), 16);
    const f = (v) => Math.max(0, Math.min(255, Math.round(v * amt)));
    return '#' + [f(n >> 16), f((n >> 8) & 255), f(n & 255)].map(v => v.toString(16).padStart(2, '0')).join('');
  }

  /** 캔버스에 스프라이트를 그립니다. opts.hat = 모자 색 */
  function draw(ctx, name, x = 0, y = 0, scale = 1, opts = {}) {
    const rows = SPRITES[name];
    if (!rows) return;
    const pal = { ...PALETTE };
    if (opts.hat) { pal.H = opts.hat; pal.h = shade(opts.hat, 0.72); }
    for (let r = 0; r < rows.length; r++) {
      for (let c = 0; c < rows[r].length; c++) {
        const ch = rows[r][c];
        if (ch === '.' || !pal[ch]) continue;
        ctx.fillStyle = pal[ch];
        ctx.fillRect(x + c * scale, y + r * scale, scale, scale);
      }
    }
  }

  /** 스프라이트 하나를 담은 작은 캔버스를 만듭니다 (CSS로 확대, 도트 유지) */
  function canvas(name, opts = {}) {
    const rows = SPRITES[name];
    const cv = document.createElement('canvas');
    cv.width = 16; cv.height = rows.length;
    draw(cv.getContext('2d'), name, 0, 0, 1, opts);
    return cv;
  }

  function dataURL(name, opts) { return canvas(name, opts).toDataURL(); }

  window.Pixel = { SPRITES, PALETTE, draw, canvas, dataURL, shade };
})();
