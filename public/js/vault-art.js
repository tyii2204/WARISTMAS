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
      const frameLine = (u,v,y,y2,z,color) => p([a(u,y,z),a(v,y,z),a(v,y2,z),a(u,y2,z)],color);
      const edgeLight = tier >= 2 ? '#f3ffff75' : '#c0e1e852';
      // Brushed wall panels, each edge projected to the same point as the floor grid.
      for (const u of [0,1]) {
        const v = u ? .013 : -.013;
        for (const z of [d,.67,.90]) {
          p([a(u,nearTop,z),a(u,nearFloor,z),a(u,nearFloor,z+.012),a(u,nearTop,z+.012)],s.seam);
          p([a(u+v,nearTop,z+.013),a(u+v,nearFloor,z+.013),a(u,nearFloor,z+.02),a(u,nearTop,z+.02)],edgeLight);
        }
      }
      for (const u of [.295,.705]) frameLine(u,u+.009,nearTop+5,nearFloor-3,d,s.seam);
      frameLine(.08,.92,nearFloor-4,nearFloor,d,s.seam);
      frameLine(.08,.92,nearFloor-5,nearFloor-4,d,edgeLight);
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
        for (const u of [.16,.48,.81]) {
          const [gx,gy] = a(u,nearFloor,z+.035); r(gx,gy,Math.max(2,z*12),1,edgeLight);
        }
      }
      for (const y of [nearTop+15,nearTop+27,nearTop+44]) {
        for (const u of [0,1]) {
          const v = u ? -1 : 1, f = a(u,y), b = a(u,y,d);
          p([f,b,[b[0]+v,b[1]+1],[f[0]+v,f[1]+1]],s.seam);
        }
        const [x,by] = a(0,y,d); r(x,by,a(1,y,d)[0]-x,1,s.seam);
      }
      const beam = tier >= 2 ? '#ecfff329' : '#ffdc9322', lampWidth = .12 + interest * .013;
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
      for (const x of [s.margin-2,W-s.margin-12]) {
        r(x,nearFloor-1,14,5,dark); r(x+1,nearFloor,12,3,edge); r(x+2,nearFloor,10,1,shine);
        r(x+2,nearFloor+2,1,1,mid); r(x+11,nearFloor+2,1,1,mid);
      }
      const [panelX,panelY] = a(.74,nearTop+29,d);
      r(panelX,panelY,8,5,dark); r(panelX+1,panelY+1,4,1,tier>=2?'#9de4df':s.light);
      for (let j=0;j<Math.min(4, tier+1);j++) r(panelX+1+j,panelY+3,1,1,edge);
      if (tier === 3) { r(22,4,25,1,shine); r(145,4,25,1,shine); r(7,nearFloor-2,178,1,'#b8d5d6'); }
    });
  }
  function slot(i, change, security, bag) {
    const u = (change ? [.13,.335,.675,.88] : [.135,.5,.865])[i];
    if (bag) return { x: 10 + u*80, bottom: 20, scale: .72, skew: Math.round((.5-u)*10) };
    const s = skins[tierOf(security)], z = [.95,.66,.82,.94][i], [x,y] = project(s,u,s.bottom,z);
    // On a face extending from depth z to z*.73, center moves 27% toward the vanishing point.
    const skew = Math.round((VP[0]-x) * .27 * 32 / (39 * z));
    return { x: x/W*100, bottom: (1-y/H)*100, scale: z, skew };
  }
  function bundle(kind, skew=0) {
    return art(`bundle-${kind}-${skew}`,32,28,(r,p) => {
      const dark = ['#213f35','#573927','#17465f','#263b35'][kind], top = ['#c6dea4','#ffe293','#c2f4f7','#8aad82'][kind];
      const near = ['#779965','#d18a28','#47a5c4','#557559'][kind], flank = ['#4d735b','#a85c25','#236e98','#405749'][kind];
      p([[2,24],[11,22],[25,22],[31,24],[30,26],[5,26]],'#0715217a');
      if (kind === 2) {
        const h = Math.round(skew*.52), v = 16+Math.round(h*.4);
        p([[2,11],[9+h,4],[22+h,4],[30,11],[v,26]],dark);
        p([[3,11],[10+h,5],[21+h,5],[29,11],[v,15]],top);
        p([[3,11],[10,13],[v,24]],near); p([[10,13],[v,15],[20,13],[v,24]],'#69cbe2'); p([[20,13],[29,11],[v,24]],flank);
        p([[10+h,5],[15+h,7],[10,13],[3,11]],'#77dbed');
        p([[21+h,5],[29,11],[20,13],[18+h,7]],'#76c3dc');
        r(12+h,6,6,1,'#efffff'); r(15+h,7,4,1,'#dbfcff'); r(v-1,17,1,3,'#b5f4ff'); return;
      }
      if (kind === 3) {
        for (const [x,y] of [[9+Math.round(skew*.38),12],[15+Math.round(skew*.22),15],[5,18],[19,19]]) {
          p([[x,y],[x+2,y-2],[x+8,y-2],[x+10,y],[x+10,y+4],[x+8,y+6],[x+2,y+6],[x,y+4]],'#5b3822');
          r(x+1,y+1,8,3,'#b67a36'); r(x+2,y-1,6,3,'#f4ce76'); r(x+3,y-1,3,1,'#fff2b4'); r(x+2,y+4,6,1,'#e5ad54');
        }
        return;
      }
      const shift = Math.round(Math.max(-5, Math.min(5,skew)));
      const farLeft = 8 + shift, farRight = 24 + shift;
      const left = kind === 1 ? 6 : 3, right = 32-left;
      p([[2,15],[farLeft-1,6],[farRight+1,6],[30,15],[30,25],[2,25]],dark);
      p([[left,15],[right,15],[29,24],[3,24]],near);
      if (shift > 0) p([[2,15],[farLeft,7],[left,15],[3,24]],flank);
      if (shift < 0) p([[30,15],[farRight,7],[right,15],[29,24]],flank);
      p([[left,15],[farLeft,7],[farRight,7],[right,15]],top);
      if (kind === 1) {
        p([[7,14],[farLeft+1,8],[farRight-1,8],[25,14]],'#f7bc4f');
        r(farLeft+2,8,10,1,'#fff4a8'); r(left+1,16,14,2,'#edb748'); r(10,21,11,1,'#a96325'); r(12,19,6,1,'#b4762c');
      } else {
        p([[6,14],[farLeft+2,8],[farRight-2,8],[26,14]],'#799d6c');
        r(4,17,24,1,'#b6cc98'); r(4,19,24,1,flank); r(4,21,24,1,'#a5c099'); r(4,23,24,1,flank);
        p([[13,15],[14+shift,7],[18+shift,7],[19,15],[19,24],[13,24]],'#e9d4a0');
      }
    });
  }
  function bag(wide) {
    const w = wide ? 192 : 48, h = wide ? 49 : 41;
    return art(`bag-${wide}`,w,h,(r,p) => {
      const q = (pts,c) => p(pts.map(([x,y])=>[x*w/100,y*h/100]),c);
      const b = (x,y,width,height,c) => r(x*w/100,y*h/100,width*w/100,height*h/100,c);
      q([[8,63],[4,81],[14,95],[32,96],[23,90],[14,84],[16,66]],'#122531');
      q([[92,63],[96,81],[86,95],[68,96],[77,90],[86,84],[84,66]],'#122531');
      q([[37,23],[37,8],[42,3],[58,3],[63,8],[63,23],[58,23],[57,11],[43,11],[42,23]],'#142b36');
      b(42,4,16,4,'#a59168'); b(44,5,12,2,'#d2b586');
      q([[9,35],[16,23],[29,17],[71,17],[84,23],[91,35],[96,69],[92,88],[81,97],[19,97],[8,88],[4,69]],'#142a36');
      q([[12,37],[19,25],[30,21],[70,21],[81,25],[88,37],[92,67],[88,85],[79,92],[20,92],[12,84],[8,67]],'#4c7375');
      q([[13,37],[23,27],[36,23],[67,23],[80,29],[87,38],[78,52],[67,57],[32,57],[20,50]],'#91b6a7');
      q([[17,38],[26,30],[36,27],[66,27],[77,31],[83,38],[75,48],[65,52],[34,52],[24,47]],'#172934');
      q([[24,45],[34,38],[66,38],[76,45],[65,52],[34,52]],'#304d52');
      q([[10,46],[20,53],[32,59],[67,59],[80,53],[90,46],[92,68],[88,82],[79,90],[20,90],[12,82],[8,68]],'#41656c');
      q([[23,66],[30,61],[70,61],[78,67],[77,82],[69,89],[30,89],[23,83]],'#203a46');
      q([[26,67],[31,64],[69,64],[74,68],[73,81],[68,85],[31,85],[27,81]],'#608483');
      for (const x of [16,78]) { b(x,47,6,38,'#253e4c'); b(x+1,48,3,35,'#839d8c'); b(x-1,55,8,8,'#c8a778'); b(x+1,57,4,3,'#395860'); }
      b(30,66,40,2,'#263e49'); b(58,66,5,7,'#e1be82'); b(39,76,22,5,'#9aab9b');
      b(46,77,8,2,'#435c5d');
      for (let x=24;x<=78;x+=wide?4:8) b(x,55-Math.abs(x-50)*.19,wide?1.6:2,2,'#bee2c7');
      for (let x=31;x<=68;x+=wide?3:7) b(x,83,2,1,'#aec1aa');
    });
  }
  window.VaultPixel = { room, slot, bundle, bag };
})();
