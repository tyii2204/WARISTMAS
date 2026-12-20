/* Vault and bag art is rasterized once at sprite resolution, then enlarged nearest-neighbor. */
(() => {
  'use strict';
  const W = 192, H = 86, VP = [96, 38];
  const skins = [
    { margin: 12, top: 10, bottom: 78, depth: .45, rim: ['#152431','#334857','#51697b','#91a6af'], wall: ['#334856','#243746','#49606d','#3d505a','#53676a'], seam: '#233645', light: '#eac88f' },
    { margin: 10, top: 8, bottom: 80, depth: .41, rim: ['#1b2539','#3e506e','#647b99','#b0bccc'], wall: ['#4a5d77','#334762','#637a92','#495f72','#627b8b'], seam: '#344b65', light: '#e9d5a3' },
    { margin: 7, top: 7, bottom: 81, depth: .37, rim: ['#26435a','#57778d','#97b9c8','#ddf4f1'], wall: ['#7d9fae','#526f83','#9fb9c3','#7897a5','#9fbbc2'], seam: '#4d7385', light: '#d9ffee' },
    { margin: 5, top: 5, bottom: 83, depth: .34, rim: ['#354e64','#7d9daa','#cadfe1','#fffef2'], wall: ['#cfdee1','#9ab0ba','#e0eced','#adbec7','#dce9e8'], seam: '#829faa', light: '#ffffef' }
  ];
  const lerp = (a, b, n) => a + (b - a) * n;
  const project = (s, u, y, z) => [lerp(VP[0], lerp(s.margin, W - s.margin, u), z), lerp(VP[1], y, z)];
  const cache = new Map();
  function art(key, width, height, draw) {
    if (cache.has(key)) return cache.get(key);
    const c = document.createElement('canvas'); c.width = width; c.height = height;
    const ctx = c.getContext('2d');
    const rect = (x, y, w, h, col) => { ctx.fillStyle = col; ctx.fillRect(Math.round(x), Math.round(y), Math.max(1, Math.round(w)), Math.max(1, Math.round(h))); };
    const poly = (points, col) => {
      const min = Math.floor(Math.min(...points.map(p => p[1]))), max = Math.ceil(Math.max(...points.map(p => p[1])));
      ctx.fillStyle = col;
      for (let y = min; y < max; y++) {
        const xs = [];
        for (let i = 0; i < points.length; i++) {
          const [x1,y1] = points[i], [x2,y2] = points[(i + 1) % points.length];
          if ((y1 <= y + .5) !== (y2 <= y + .5)) xs.push(lerp(x1, x2, (y + .5 - y1) / (y2 - y1)));
        }
        xs.sort((x,y) => x-y);
        for (let i = 0; i < xs.length; i += 2) ctx.fillRect(Math.round(xs[i]), y, Math.round(xs[i + 1]) - Math.round(xs[i]), 1);
      }
    };
    draw(rect, poly);
    const url = c.toDataURL(); cache.set(key, url); return url;
  }
  const tierOf = n => n === 10 ? 3 : n >= 7 ? 2 : n >= 4 ? 1 : 0;
  function room(security = 1, interest = 1) {
    const tier = tierOf(security), s = skins[tier];
    return art(`room-${security}-${interest}`, W, H, (r, p) => {
      const [dark, mid, edge, shine] = s.rim, [left, right, back, ceiling, floor] = s.wall;
      const a = (u,y,z=1) => project(s,u,y,z), nearTop = s.top, nearFloor = s.bottom, d = s.depth;
      r(0,0,W,H,dark); r(1,1,W-2,H-2,mid); r(1,1,W-2,2,edge); r(1,H-3,W-2,2,dark);
      r(s.margin-4,nearTop-3,W-(s.margin-4)*2,nearFloor-nearTop+6,dark);
      p([a(0,nearTop),a(0,nearTop,d),a(0,nearFloor,d),a(0,nearFloor)],left);
      p([a(1,nearTop),a(1,nearTop,d),a(1,nearFloor,d),a(1,nearFloor)],right);
      p([a(0,nearTop),a(1,nearTop),a(1,nearTop,d),a(0,nearTop,d)],ceiling);
      p([a(0,nearTop,d),a(1,nearTop,d),a(1,nearFloor,d),a(0,nearFloor,d)],back);
      for (let row = 0; row < 4; row++) {
        const z = [d,.51,.63,.79,1][row], end = [.51,.63,.79,1][row];
        for (let col = 0; col < 7; col++) {
          const u = col/7, v = (col+1)/7;
          p([a(u,nearFloor,z),a(v,nearFloor,z),a(v,nearFloor,end),a(u,nearFloor,end)], (col+row)%2 ? floor : tier === 3 ? '#c7dbde' : tier === 2 ? '#8cabb5' : floor);
        }
      }
      for (let col = 0; col <= 7; col++) {
        const u = col/7, f = a(u,nearFloor), b = a(u,nearFloor,d);
        p([b,[b[0]+.5,b[1]],[f[0]+1,f[1]],f],s.seam);
      }
      for (const z of [d,.51,.63,.79]) {
        const [x,y] = a(0,nearFloor,z); r(x,y,a(1,nearFloor,z)[0]-x,1,s.seam);
      }
      for (const y of [nearTop+15,nearTop+27,nearTop+44]) {
        for (const u of [0,1]) {
          const v = u ? -1 : 1, f = a(u,y), b = a(u,y,d);
          p([f,b,[b[0]+v,b[1]+1],[f[0]+v,f[1]+1]],s.seam);
        }
        const [x,by] = a(0,y,d); r(x,by,a(1,y,d)[0]-x,1,s.seam);
      }
      const beam = tier >= 2 ? '#ecfff33b' : '#ffdc932e', lampWidth = .12 + interest * .013;
      p([a(.5-lampWidth,nearTop+2,.7),a(.5+lampWidth,nearTop+2,.7),a(.86,nearFloor,.94),a(.14,nearFloor,.94)],beam);
      for (const u of tier >= 2 ? [.29,.5,.71] : [.5]) {
        const w = u === .5 ? lampWidth : .048;
        p([a(u-w,nearTop+2,.8),a(u+w,nearTop+2,.8),a(u+w,nearTop+3,.55),a(u-w,nearTop+3,.55)],shine);
        const [x,y] = a(u-w,nearTop+3,.8); r(x,y,2*w*(W-2*s.margin)*.8,1,s.light);
      }
      r(s.margin-2,nearFloor,W-(s.margin-2)*2,2,shine);
      r(s.margin-2,nearTop-2,W-(s.margin-2)*2,1,shine);
      for (const x of [s.margin-5,W-s.margin+2]) {
        r(x,nearTop-1,3,nearFloor-nearTop+1,edge); r(x,nearTop-1,1,nearFloor-nearTop+1,shine);
        for (let j = 0; j < security; j++) r(x+1,nearTop+6+j*5,2,2,j % 2 ? mid : dark);
      }
      const [panelX,panelY] = a(.74,nearTop+29,d);
      r(panelX,panelY,8,5,dark); r(panelX+1,panelY+1,4,1,tier>=2?'#9de4df':s.light);
      for (let j=0;j<Math.min(4, tier+1);j++) r(panelX+1+j,panelY+3,1,1,edge);
      if (tier === 3) { r(22,4,25,1,shine); r(145,4,25,1,shine); r(7,nearFloor-2,178,1,'#b8d5d6'); }
    });
  }
  function slot(i, change, security, bag) {
    const u = (change ? [.13,.335,.675,.88] : [.135,.5,.865])[i];
    if (bag) return { x: 10 + u*80, bottom: 11, scale: .72 };
    const s = skins[tierOf(security)], z = [.94,.73,.86,.92][i], [x,y] = project(s,u,s.bottom,z);
    return { x: x/W*100, bottom: (1-y/H)*100-2, scale: z };
  }
  function bundle(kind, side=0) {
    return art(`bundle-${kind}-${side}`,32,28,(r,p) => {
      const dark = ['#213f35','#673f21','#17465f','#263b35'][kind], top = ['#b9d49a','#ffdc71','#c2f4f7','#8aad82'][kind];
      const near = ['#779965','#ca8629','#47a5c4','#557559'][kind], flank = ['#4d735b','#a65d27','#236e98','#405749'][kind];
      if (kind === 2) {
        p([[2,10],[9,3],[22,3],[30,10],[16,26]],dark); p([[3,10],[10,4],[22,4],[29,10],[16,15]],top);
        p([[3,10],[11,12],[16,24]],near); p([[11,12],[20,12],[16,24]],'#69cbe2'); p([[20,12],[29,10],[16,24]],flank);
        r(11,6,9,2,'#efffff'); r(21,8,3,2,'#a9e0eb'); return;
      }
      if (kind === 3) {
        for (const [x,y] of [[5,16],[14,15],[10,11],[20,17]]) {
          p([[x,y],[x+2,y-2],[x+8,y-2],[x+10,y],[x+10,y+4],[x+8,y+6],[x+2,y+6],[x,y+4]],'#5b3822');
          r(x+1,y+1,8,3,'#b67a36'); r(x+2,y-1,6,3,'#f4ce76'); r(x+3,y-1,3,1,'#fff2b4'); r(x+2,y+4,6,1,'#e5ad54');
        }
        return;
      }
      const shift = -side*5, farLeft = 6 + shift, farRight = 25 + shift;
      p([[2,14],[farLeft-1,5],[farRight+1,5],[30,14],[30,23],[2,23]],dark);
      p([[3,14],[29,14],[29,22],[3,22]],near);
      if (side < 0) p([[3,14],[farLeft,6],[farLeft,14],[3,22]],flank);
      if (side > 0) p([[29,14],[farRight,6],[farRight,14],[29,22]],flank);
      p([[3,14],[farLeft,6],[farRight,6],[29,14]],top);
      if (kind === 1) {
        p([[5,13],[farLeft+1,7],[farRight-1,7],[27,13]],'#f7bc4f');
        r(farLeft+2,7,12,1,'#fff4a8'); r(7,16,15,2,'#edb748'); r(9,20,13,1,'#a96325');
      } else {
        p([[6,13],[farLeft+2,7],[farRight-2,7],[26,13]],'#799d6c');
        r(4,16,22,1,'#b6cc98'); r(4,19,22,1,flank); r(4,21,22,1,'#9eba8b');
        p([[13,14],[13+shift,6],[18+shift,6],[19,14],[19,22],[13,22]],'#e9d4a0');
      }
    });
  }
  function bag(wide) {
    const w = wide ? 192 : 40, h = wide ? 49 : 37;
    return art(`bag-${wide}`,w,h,(r,p) => {
      const q = (pts,c) => p(pts.map(([x,y])=>[x*w/100,y*h/100]),c);
      const b = (x,y,width,height,c) => r(x*w/100,y*h/100,width*w/100,height*h/100,c);
      q([[30,22],[33,6],[39,1],[61,1],[67,6],[70,22],[60,22],[58,10],[42,10],[40,22]],'#52382d');
      b(38,2,24,5,'#a8764d'); b(41,9,17,2,'#2f2726');
      q([[5,35],[13,20],[26,15],[76,15],[91,23],[96,37],[99,73],[92,90],[80,98],[19,98],[6,91],[1,75]],'#332529');
      q([[7,35],[15,23],[29,18],[74,18],[88,25],[93,38],[95,70],[90,85],[77,93],[21,93],[9,84],[5,69]],'#9d6b4c');
      q([[7,36],[17,26],[30,22],[72,22],[86,26],[92,36],[83,53],[68,59],[29,59],[15,53]],'#d4a375');
      q([[12,36],[22,28],[33,25],[68,25],[80,29],[87,36],[78,49],[68,54],[30,54],[21,49]],'#332830');
      q([[8,51],[18,57],[30,62],[70,62],[86,56],[93,49],[92,79],[85,87],[72,92],[27,92],[13,86]],'#79513d');
      q([[24,64],[76,64],[79,71],[76,86],[70,90],[30,90],[23,85],[21,71]],'#51332d');
      q([[25,68],[75,68],[76,80],[70,86],[30,86],[25,81]],'#a76d4b');
      for (const x of [15,78]) { b(x,48,7,30,'#5a3a2e'); b(x+1,49,3,26,'#af7b52'); b(x-1,53,9,5,'#e4ba81'); }
      b(29,70,42,3,'#d7ab72'); b(57,73,4,7,'#e7bc72');
      for (let x=23;x<=80;x+=wide?4:9) b(x,59-Math.abs(x-50)*.19,wide?1.6:3,2,'#e6b78a');
    });
  }
  window.VaultPixel = { room, slot, bundle, bag };
})();
