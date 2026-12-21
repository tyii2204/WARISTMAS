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

  const size = (center, tree) => center ? .93 : .58 + .010 * ((tree?.levels?.[0] ?? 1) + (tree?.levels?.[1] ?? 1) - 2) + .015 * Math.min(15,tree?.items?.length ?? 0);
  function locate(item, center = false) {
    const [star,,slot] = item;
    if (star && (center || slot===0)) return [0,-151,1.13];
    const i=slot||0, [x,y]=slots[i%slots.length];
    const layer=Math.floor(i/slots.length), dx=layer ? ((layer*5)%11)-5 : 0, dy=layer ? 4+((layer*7)%13) : 0;
    return [x+dx,y+dy,star ? .6 : layer ? .65 : 1];
  }

  function makeTree(c,color,value,guard,center) {
    c.drawImage(Art.pile(1),-29,-12,42,17);
    c.drawImage(Art.pile(0),7,-10,30,14);
    c.drawImage(Art.snowyFir(),-62,-151);
    if (!center) {
      const { P, shade }=window.__art;
      const w=19+guard, h=5+Math.floor(value/3);
      rect(c,P.wood[1],-w/2,-h-2,w,h+2);
      rect(c,P.wood[3],-w/2+2,-h-1,w-4,h);
      rect(c,shade(color,.82),-w/2+3,-h,w-6,Math.max(2,h-3));
      rect(c,P.snow[4],-w/2,-h-3,w-2,2);
      if (guard>=4) for (const x of [-w/2+1,w/2-3]) rect(c,P.gold[guard>=7?4:2],x,-h,2,h);
    }
  }

  function draw(c, x, y, tree, opt = {}) {
    if (!tree) return;
    const center = opt.center ?? tree.id==='center', s=(opt.scale ?? 1)*size(center,tree);
    const [value=1,guard=1] = tree.levels || [], color=tree.color || '#ffdb81';
    const key=[color,value,guard,center].join(':');
    if (!grove.has(key)) {
      if (grove.size>90) grove.clear();
      const cv=document.createElement('canvas'); cv.width=130; cv.height=182;
      const p=cv.getContext('2d'); p.translate(65,174); makeTree(p,color,value,guard,center); grove.set(key,cv);
    }
    c.save(); c.translate(Math.round(x),Math.round(y)); c.scale(s,s); c.imageSmoothingEnabled=false;
    if (opt.sway) c.rotate(opt.sway);
    c.drawImage(grove.get(key),-65,-174);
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

  function stall(o) {
    const key=[o.color,o.fx,o.fy].join(':');
    if (!stands.has(key)) {
      if (stands.size>64) stands.clear();
      const cv=document.createElement('canvas'); cv.width=84; cv.height=75;
      const p=cv.getContext('2d'); p.translate(42,57);
      const vx=Math.round(o.fx*8), vy=Math.round(o.fy*6), awayX=-vx*.5, awayY=-vy*.5;
      const { P, H, ramp, shade }=window.__art;
      for (const x of [-20,17]) { rect(p,P.wood[1],x,-41,4,44); rect(p,P.wood[4],x+1,-40,1,41); }
      rect(p,'#14574f',awayX-6,awayY-20,12,13); rect(p,'#ffd3ad',awayX-5,awayY-28,10,9);
      rect(p,'#593348',awayX-6,awayY-30,12,5); rect(p,'#fff19a',awayX-8,awayY-30,16,2);
      rect(p,'#382c38',awayX-3,awayY-24,1,1); rect(p,'#382c38',awayX+2,awayY-24,1,1);
      for(let y=-10;y<=3;y++) for(let x=-18;x<18;x++) {
        rect(p,ramp(P.wood,.63-x*.011+(H(x>>2,y,17)-.5)*.25-(y%4===0?.30:0),x,y),vx+x,vy+y,1,1);
      }
      rect(p,P.wood[1],vx-19,vy-13,38,3); rect(p,P.wood[5],vx-18,vy-14,36,2);
      rect(p,'#59412d',vx-7,vy-7,14,7); rect(p,'#ffef87',vx-5,vy-6,10,5);
      rect(p,'#69cde5',vx+8,vy-21,6,9); rect(p,'#ffe384',vx+9,vy-18,4,5); rect(p,'#dbf8fe',vx+8,vy-22,6,2);
      rect(p,'#ffcf4b',vx-14,vy-16,5,4);
      // Snow over overlapping shingles, with the team fabric showing below the eave.
      for(let y=-52;y<=-33;y++) {
        const half=Math.min(25,15+(y+52)*.68)|0;
        for(let x=-half;x<=half;x++) {
          const snow=-42+Math.round(Math.cos(x*.45)*2+Math.sin(x*.79));
          const grain=H(x+35,y+60,7)-.5;
          const ink=y<snow ? ramp(P.snow,.78-x*.008+grain*.22,x,y) : y<-37
            ? ramp(P.wood,.48+grain*.24-(y%3===0?.2:0),x,y)
            : shade((Math.floor((x+25)/6)%2?P.snow[4]:o.color)||P.wood[3],y===-33?.63:.89+grain*.12);
          rect(p,ink,x,y,1,1);
        }
      }
      for(const x of [-19,-12,-5,3,11,19]) { rect(p,P.wood[1],x,-33,1,3); rect(p,'#ffc27a',x,-31,2,2); rect(p,'#fff4ba',x,-31,1,1); }
      stands.set(key,cv);
    }
    return {img:stands.get(key),dx:-34,dy:-45,foot:12,cast:57,lights:[[29,27,'#ffc27a',38],[53,27,'#ffc27a',35]]};
  }

  window.CaptureArt={ draw, jewel, locate, size, stall, carried };
})();
