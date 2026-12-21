(function () {
  const grove = new Map(), stands = new Map();
  // Progresses from the heavy lower boughs to the crown, in both match and settlement.
  const slots = [[-5,-23],[-32,-27],[26,-29],[9,-39],[-19,-43],[35,-46],[-35,-49],[20,-59],[-4,-63],[-23,-68],[16,-80],[-10,-86],[5,-100],[-4,-110]];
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

  const size = (center, tree) => center ? 1.08 : .75 + .014 * ((tree?.levels?.[0] ?? 1) + (tree?.levels?.[1] ?? 1) - 2) + .012 * Math.min(15,tree?.items?.length ?? 0);
  function locate(item, center = false, complete = true) {
    const [star,,slot] = item;
    if (star && slot===0) return center || complete ? [0,-137,1.13] : [15,-22,.7];
    const i=slot||0, [x,y]=slots[i%slots.length];
    const layer=Math.floor(i/slots.length), dx=layer ? ((layer*5)%11)-5 : 0, dy=layer ? 4+((layer*7)%13) : 0;
    return [x+dx,y+dy,star ? .6 : layer ? .65 : 1];
  }

  function makeTree(c,color,value,guard,center) {
    c.drawImage(Art.pile(1),-29,-12,42,17);
    c.drawImage(Art.pile(0),7,-10,30,14);
    c.imageSmoothingEnabled=false;
    c.drawImage(Art.bigTree(0,true),-52,-150,104,150);
    if (!center) {
      const { P, shade }=window.__art;
      const w=25+guard, h=8+Math.floor(value/3);
      rect(c,P.wood[1],-w/2,-h-2,w,h+2);
      rect(c,P.wood[3],-w/2+2,-h-1,w-4,h);
      rect(c,shade(color,.82),-w/2+3,-h,w-6,Math.max(2,h-3));
      rect(c,P.snow[4],-w/2,-h-3,w-2,2);
      rect(c,P.gold[3],-2,-h+2,4,3);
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
    const art=grove.get(key);
    c.drawImage(opt.light ? opt.light(art) : art,-65,-174);
    for (const [i,item] of (tree.items||[]).entries()) {
      const [dx,dy,r]=locate(item,center,tree.complete), active=i===opt.active;
      const itemKey=`${+item[0]}:${item[2]}`;
      const glow=opt.glows?.get(itemKey)||0;
      const stripping=tree.stripping?.[0]===item[0]&&tree.stripping?.[2]===item[2];
      const wave=opt.time ? Math.max(0,Math.sin(opt.time*2.6+i*2.39))**9 : 0;
      c.save();
      if (opt.count!=null && i>=opt.count) { c.restore(); continue; }
      const pulse=active ? opt.pulse||0 : Math.max(glow,stripping ? .52+wave*.22 : 0);
      if(pulse>.03) {
        c.save(); c.globalAlpha*=.24+pulse*.44;
        pixel(c,'#fff4b0',dx,dy,7+pulse*5); c.restore();
      }
      jewel(c,dx,dy-(active ? pulse*5 : 0),item[0],item[1],item[3],r*(1+pulse*.17));
      if (wave>.15||pulse>.06) {
        c.save(); c.globalAlpha*=Math.min(1,wave*.85+pulse*.75);
        pixel(c,'#fff7dc',dx+6,dy-6,2+Math.floor(pulse*2)); c.restore();
      }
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
      const vx=Math.round(o.fx*4), vy=Math.round(o.fy*3);
      const { P, H, ramp, shade }=window.__art;
      for (const x of [-20,17]) { rect(p,P.wood[1],x,-41,4,44); rect(p,P.wood[4],x+1,-40,1,41); }
      p.drawImage(Art.objectSprite({t:'counter'}).img,vx-24,vy-34);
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
