(function () {
  const grove = new Map(), stands = new Map();
  const slots = [[-9,-109],[23,-76],[-26,-54],[12,-43],[7,-98],[-15,-83],[2,-63],[34,-35],[-34,-38],[9,-118],[-7,-47],[15,-66],[-20,-67],[-2,-30]];
  const rect = (c,col,x,y,w,h) => { c.fillStyle=col; c.fillRect(Math.round(x),Math.round(y),w,h); };
  function poly(c,col,points) {
    c.fillStyle=col; c.beginPath();
    points.forEach(([x,y],i)=>i ? c.lineTo(x,y) : c.moveTo(x,y)); c.closePath(); c.fill();
  }
  function pixel(c,col,x,y,r) { rect(c,col,x-r,y-1,r*2+1,3); rect(c,col,x-1,y-r,3,r*2+1); }
  function jewel(c,x,y,star,color,cut=0,size=1) {
    c.save(); c.translate(Math.round(x),Math.round(y)); c.scale(size,size);
    if (star) {
      const p=[[-2,-9],[2,-9],[3,-4],[9,-4],[9,0],[5,2],[7,8],[3,8],[0,5],[-4,8],[-8,8],[-6,2],[-10,0],[-10,-4],[-3,-4]];
      poly(c,'#75421e',p);
      poly(c,'#ffba35',[[0,-8],[2,-3],[8,-3],[4,1],[5,6],[0,3],[-5,6],[-4,1],[-8,-3],[-2,-3]]);
      poly(c,'#fff4aa',[[0,-7],[1,-2],[6,-2],[2,0],[0,4],[-1,0],[-6,-2],[-2,-2]]);
      rect(c,'#fffdea',-1,-3,2,3);
    } else {
      rect(c,'#9c6237',-1,-7,3,3); rect(c,'#fff0a6',-1,-6,2,2);
      const outline = cut===1 ? [[0,-5],[6,-1],[6,2],[0,7],[-6,2],[-6,-1]] : cut===2 ? [[-4,-4],[4,-4],[4,-2],[6,-2],[6,3],[3,6],[-3,6],[-6,3],[-6,-2],[-4,-2]] : cut===3 ? [[-5,-4],[-1,-4],[0,-2],[2,-4],[5,-4],[7,0],[4,4],[0,7],[-4,4],[-7,0]] : [[-3,-4],[4,-4],[6,-2],[6,3],[3,6],[-3,6],[-6,3],[-6,-1]];
      poly(c,'#143144',outline);
      c.save(); c.scale(.78,.78); poly(c,color,outline); c.restore();
      poly(c,'#172e494d',[[0,0],[5,-1],[5,3],[0,6],[-3,4]]);
      rect(c,'#fff6dd',-3,-2,2,2); rect(c,'#ffffff9e',-1,-3,1,1);
      if (cut===2) rect(c,'#ffffff9e',-3,2,7,1);
    }
    c.restore();
  }

  const size = (center, tree) => center ? 1.36 : .72 + .007 * ((tree?.levels?.[0] ?? 1) + (tree?.levels?.[1] ?? 1) - 2) + .011 * Math.min(15, Math.max(0, (tree?.items?.length ?? 9) - 9));
  function locate(item, center = false) {
    const [star,,slot] = item;
    if (star && (center || slot===0)) return [0,-148,1.28];
    const i=slot||0, [x,y]=slots[i%slots.length];
    const layer=Math.floor(i/slots.length), dx=layer ? ((layer*5)%11)-5 : 0, dy=layer ? 4+((layer*7)%13) : 0;
    return [x+dx,y+dy,star ? .6 : layer ? .65 : 1];
  }

  function makeTree(c,color,value,guard,center) {
    poly(c,'#143b41',[[-49,-4],[-39,-15],[37,-15],[48,-4],[41,5],[-41,5]]);
    poly(c,'#78afaf',[[-42,-5],[-33,-13],[32,-13],[41,-5],[33,2],[-34,2]]);
    rect(c,'#5c3c31',-9,-42,18,36); rect(c,'#b37b49',-6,-42,6,36);
    rect(c,guard>=6?'#d8bd78':'#3f6670',-18,-12,36,12);
    rect(c,center?'#ffe58c':color,-16,-10,32,4); rect(c,'#173849',-18,-3,36,3);
    const green=center ? ['#061f33','#075645','#00866b','#11b382','#3ce3a7'] : ['#0a3040','#09674d','#0c9464','#1eb781','#5be1ac'];
    if (value>=7) green[4]='#95f1c0';
    for (const [top,w,h] of [[-97,61,74],[-111,49,68],[-126,36,65],[-139,23,56]]) {
      const tip=top, bot=top+h, a=Math.round(w*.55), b=Math.round(w*.80);
      poly(c,green[0],[[0,tip],[-a,tip+h*.53],[-b,bot-13],[-w,bot-5],[-w+6,bot+1],[-a,bot+1],[-a+9,bot-3],[-6,bot+1],[15,bot+1],[23,bot-4],[b,bot],[w,bot-5],[b,bot-16],[a,tip+h*.54]]);
      poly(c,green[1],[[0,tip+3],[-a,tip+h*.57],[-w+5,bot-6],[-a-2,bot-4],[-a+8,bot-9],[6,bot-4],[24,bot-10],[b,bot-5],[w-5,bot-7],[a,tip+h*.58]]);
      poly(c,green[2],[[0,tip+3],[-6,tip+h*.47],[-a,bot-17],[-w+12,bot-9],[-a,bot-12],[-6,bot-9],[10,bot-16],[29,bot-15],[b,bot-10],[a,tip+h*.53]]);
      poly(c,green[3],[[0,tip+4],[-a,tip+h*.60],[-a-7,bot-14],[-8,bot-20],[5,bot-24],[14,bot-21],[a-3,bot-25],[11,tip+h*.34]]);
      for (let k=0;k<5;k++) {
        const dx=Math.round((k-2)*w*.35), yy=bot-13-((k*7+w)%11);
        if (k!==2) { rect(c,green[4],dx,yy,5+(w+k)%5,2); rect(c,'#dafff1',dx,yy,3,1); }
      }
    }
    for (let k=0;k<Math.max(center?18:2,value*2);k++) {
      const y=-37-(k*13)%89, span=(y+140)*.39, x=Math.round(Math.sin(k*2.37)*span);
      const ink=center || value>=5 ? ['#fff5c7','#66f4dc','#83f2ff'][k%3] : color;
      rect(c,ink,x,y,2+(k%3===0),2); if (value>=4 || center) rect(c,'#fffce7',x,y,1,1);
    }
    for (let k=1;k<guard;k++) {
      const x=(k%2?1:-1)*(22 + (k-1)*2), y=-7-(k%3)*2;
      pixel(c,guard>6?'#ffdb85':'#ace7ec',x,y,2);
    }
    if (center) for (const [x,y] of [[-23,-117],[24,-104],[-45,-78],[46,-58],[-54,-33],[51,-28]]) pixel(c,'#fff2a2',x,y,2);
  }

  function draw(c, x, y, tree, opt = {}) {
    if (!tree) return;
    const center = opt.center ?? tree.id==='center', s=(opt.scale ?? 1)*size(center,tree);
    const [value=1,guard=1] = tree.levels || [], color=tree.color || '#ffdb81';
    const key=[color,value,guard,center].join(':');
    if (!grove.has(key)) {
      if (grove.size>90) grove.clear();
      const cv=document.createElement('canvas'); cv.width=130; cv.height=170;
      const p=cv.getContext('2d'); p.translate(65,162); makeTree(p,color,value,guard,center); grove.set(key,cv);
    }
    c.save(); c.translate(Math.round(x),Math.round(y)); c.scale(s,s); c.imageSmoothingEnabled=false;
    if (opt.sway) c.rotate(opt.sway);
    c.drawImage(grove.get(key),-65,-162);
    for (const [i,item] of (tree.items||[]).entries()) {
      if (item[0] && !center && !tree.complete) continue;
      const [dx,dy,r]=locate(item,center), active=i===opt.active;
      c.save();
      if (opt.count!=null && i>=opt.count) c.globalAlpha=.31;
      if (active) { const pulse=opt.pulse||0; pixel(c,'#fff6bd99',dx,dy,9+pulse*5); jewel(c,dx,dy-pulse*6,item[0],item[1],item[3],r*(1+pulse*.42)); }
      else jewel(c,dx,dy,item[0],item[1],item[3],r);
      c.restore();
    }
    c.restore();
  }

  function carried(c,x,y,color,ornaments,step) {
    const bob=step%2;
    c.save(); c.translate(Math.round(x),Math.round(y)-bob);
    for (const f of [-1,1]) {
      poly(c,'#182d43',[[f*4,-9],[f*9,-9],[f*9,-16],[f*7,-16],[f*7,-23],[f*3,-23],[f*3,-17],[f*5,-17],[f*5,-11]]);
      rect(c,color,f<0?-8:5,-16,3,6); rect(c,'#e3f2f9',f<0?-7:4,-23,3,6); rect(c,'#fdfaff',f<0?-6:4,-23,2,2);
    }
    const top=ornaments.find(o=>o[0]) || ornaments[0];
    const stack=ornaments.filter(o=>o!==top).slice(-4);
    stack.forEach((o,i)=>jewel(c,(i%2?1:-1)*(6+Math.floor(i/2)*3),-29-Math.floor(i/2)*5,o[0],o[1],o[3],.68));
    jewel(c,0,-28,top[0],top[1],top[3],.88);
    c.restore();
  }

  function stall(c,x,y,o) {
    const key=[o.color,o.fx,o.fy].join(':');
    if (!stands.has(key)) {
      if (stands.size>64) stands.clear();
      const cv=document.createElement('canvas'); cv.width=84; cv.height=75;
      const p=cv.getContext('2d'); p.translate(42,57);
      const vx=Math.round(o.fx*8), vy=Math.round(o.fy*6), awayX=-vx*.5, awayY=-vy*.5;
      poly(p,'#aedbdc',[[-26,1],[-19,-9],[19,-9],[25,1],[19,7],[-17,7]]);
      poly(p,o.color,[[vx-7,vy+6],[vx+7,vy+6],[vx+o.fx*15,vy+6+o.fy*12]]);
      rect(p,'#63402e',-18,-39,3,41); rect(p,'#67402e',15,-39,3,41);
      rect(p,'#14574f',awayX-6,awayY-20,12,13); rect(p,'#ffd3ad',awayX-5,awayY-28,10,9);
      rect(p,'#593348',awayX-6,awayY-30,12,5); rect(p,'#fff19a',awayX-8,awayY-30,16,2);
      rect(p,'#382c38',awayX-3,awayY-24,1,1); rect(p,'#382c38',awayX+2,awayY-24,1,1);
      rect(p,'#704832',vx-17,vy-11,34,13); rect(p,'#b97b4d',vx-15,vy-8,30,8); rect(p,'#ffe1aa',vx-18,vy-12,36,4);
      rect(p,'#59412d',vx-7,vy-7,14,7); rect(p,'#ffef87',vx-5,vy-6,10,5);
      rect(p,'#69cde5',vx+8,vy-21,6,9); rect(p,'#ffe384',vx+9,vy-18,4,5); rect(p,'#dbf8fe',vx+8,vy-22,6,2);
      rect(p,'#ffcf4b',vx-14,vy-16,5,4);
      poly(p,'#453449',[[-22,-37],[-14,-49],[14,-49],[22,-37],[22,-33],[-22,-33]]);
      for (let k=0;k<8;k++) {
        const a=-22+k*5.5, b=-14+k*3.5;
        poly(p,k%2?'#fff1ce':o.color,[[a,-37],[b,-49],[b+3.5,-49],[a+5.5,-37],[a+5.5,-34-k%2],[a,-34-k%2]]);
      }
      stands.set(key,cv);
    }
    c.drawImage(stands.get(key),Math.round(x-42),Math.round(y-57));
  }

  window.CaptureArt={ draw, jewel, locate, size, stall, carried };
})();
