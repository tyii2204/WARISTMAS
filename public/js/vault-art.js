/* Rasterize at sprite resolution, then enlarge nearest-neighbor. */
(() => {
  'use strict';
  const W = 192, H = 86, VP = [96, 35];
  const skins = [
    [12, 9, 79, .50, '#254b6d', '#6098b9', '#afdfeb', '#5181a1', '#83b3c6'],
    [10, 8, 80, .45, '#354d78', '#749bc8', '#c6e3fa', '#607da9', '#9ab6d5'],
    [8, 7, 81, .40, '#365b74', '#83b4ca', '#dcf6ff', '#76a2bd', '#b1d1e2'],
    [5, 5, 83, .36, '#57748d', '#adcad8', '#fbffff', '#a1c0d0', '#d4e7ef']
  ];
  const tierOf = n => n === 10 ? 3 : n >= 7 ? 2 : n >= 4 ? 1 : 0;
  const lerp = (a,b,n) => a + (b-a)*n;
  // x and y are measured on the mouth plane. z=1 at the mouth, z=0 at the vanishing point.
  const project = (x,y,z) => [lerp(VP[0],x,z),lerp(VP[1],y,z)];
  const cache = new Map();
  function art(key, w, h, draw) {
    if (cache.has(key)) return cache.get(key);
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const ctx = c.getContext('2d');
    function r(x,y,w,h,color) {
      ctx.fillStyle = color;
      ctx.fillRect(Math.round(x),Math.round(y),Math.round(x+w)-Math.round(x),Math.round(y+h)-Math.round(y));
    }
    function p(points,color) {
      ctx.fillStyle = color;
      const min = Math.floor(Math.min(...points.map(q=>q[1]))), max = Math.ceil(Math.max(...points.map(q=>q[1])));
      for (let y=min;y<max;y++) {
        const xs=[];
        for (let i=0;i<points.length;i++) {
          const [a,b] = points[i], [c,d] = points[(i+1)%points.length];
          if ((b<=y+.5)!==(d<=y+.5)) xs.push(lerp(a,c,(y+.5-b)/(d-b)));
        }
        xs.sort((a,b)=>a-b);
        for (let i=0;i<xs.length;i+=2) ctx.fillRect(Math.round(xs[i]),y,Math.round(xs[i+1])-Math.round(xs[i]),1);
      }
    }
    draw(r,p);
    const url = c.toDataURL(); cache.set(key,url); return url;
  }

  function room(security=1, interest=1) {
    const tier=tierOf(security), [m,t,b,d,dark,metal,white,wall,floor]=skins[tier], e=W-m;
    return art(`room-${tier}-${interest}`,W,H,(r,p)=>{
      const plane=(pts,col)=>p(pts.map(q=>project(...q)),col);
      const across=(l,h,u,v,z,col)=>plane([[l,h,z],[u,h,z],[u,v,z],[l,v,z]],col);
      r(0,0,W,H,dark); r(2,2,W-4,H-4,metal);
      r(3,3,W-6,1,white); r(3,H-4,W-6,1,'#ffffff55');
      across(m,t,e,b,d,wall);
      plane([[m,t,1],[m,t,d],[m,b,d],[m,b,1]],metal);
      plane([[e,t,1],[e,t,d],[e,b,d],[e,b,1]],wall);
      plane([[m,t,1],[e,t,1],[e,t,d],[m,t,d]],dark);
      plane([[m,b,1],[e,b,1],[e,b,d],[m,b,d]],floor);
      // Cross seams grow farther apart toward the opening; longitudinal seams share VP.
      const rows=[d, d+.13, d+.31, 1].filter(z=>z<=1);
      for (let j=0;j<rows.length-1;j++) {
        const z=rows[j], end=rows[j+1];
        for (let i=0;i<6;i++) {
          const x=lerp(m,e,i/6), y=lerp(m,e,(i+1)/6);
          plane([[x,b,z],[y,b,z],[y,b,end],[x,b,end]],(i+j)%2?'#e9fbff2e':'#153f6830');
          plane([[x,b,z],[x+.9,b,z],[x+.9,b,end],[x,b,end]],'#f0fcff70');
        }
        plane([[m,b,z],[e,b,z],[e,b,z+.017],[m,b,z+.017]],'#244b754a');
      }
      for (const x of [m,e]) for (const z of [.56,.77,.93]) {
        plane([[x,t+5,z],[x,b-4,z],[x,b-4,z+.014],[x,t+5,z+.014]],'#d7f5ff48');
      }
      across(m+7,t+8,e-7,t+10,d,'#edffff63');
      across(m+9,b-9,e-9,b-6,d,'#274f745c');
      for (const x of [m+12,e-27]) {
        across(x,t+16,x+15,b-15,d,'#d8f5ff34');
        across(x+2,t+19,x+3,b-18,d,'#e3faff8c');
        for (let j=0;j<3;j++) across(x+5,t+22+j*5,x+12,t+24+j*5,d,'#345b814f');
      }
      const lamp=29+interest, lx=96-lamp, rx=96+lamp;
      plane([[lx,t,.77],[rx,t,.77],[160,b,.88],[32,b,.88]],'#f6f9e424');
      plane([[lx,t,.78],[rx,t,.78],[rx,t,.59],[lx,t,.59]],'#ffd895');
      plane([[lx+4,t,.76],[rx-4,t,.76],[rx-4,t,.66],[lx+4,t,.66]],'#fffce8');
      r(m-3,t-2,3,b-t+4,dark); r(e,t-2,3,b-t+4,dark);
      r(m-4,t-2,1,b-t+4,white); r(e+3,t-2,1,b-t+4,white);
      r(m-3,t-3,e-m+6,2,white); r(m-3,b,e-m+6,2,white);
      r(m-3,b+2,e-m+6,1,dark);
      for (const x of [m-7,e+5]) for (let j=0;j<Math.min(security,5);j++) r(x,t+6+j*4,2,2,j===0?'#ffe1a0':white);
    });
  }

  const space = (i,change,security) => {
    const [m,,,d]=skins[tierOf(security)];
    const u=(change?[.095,.35,.66,.91]:[.105,.49,.89])[i];
    return { x:lerp(m,W-m,u), z:Math.max(d+.22,(change?[.89,.77,.82,.89]:[.88,.76,.88])[i]) };
  };
  function slot(i,change,security,bag) {
    if (bag) return { x:(change?[14,38,62,86]:[16,50,84])[i], bottom:8 };
    const {x,z}=space(i,change,security), [,,b]=skins[tierOf(security)];
    const [px,py]=project(x,b,z);
    return { x:px/W*100,bottom:(H-py)/H*100,gap:(H-py)/W*100 };
  }

  function treasure(kind,count,pose) {
    const {x,z,b,standalone}=pose;
    const [ax,ay]=project(x,b,z), layerCount=Math.min(4,count);
    const [w,h,ox,oy]=standalone?[48,42,24,34]:[52,48,26,42];
    return art(`treasure-${kind}-${layerCount}-${x}-${z}-${b}-${standalone}`,w,h,(r,p)=>{
      const a=(dx,up,depth)=>{
        const [px,py]=project(x+dx,b-up,depth);
        return [px-ax+ox,py-ay+oy];
      };
      const face=(pts,col)=>p(pts.map(q=>a(...q)),col);
      const ellipse=(cx,up,mid,rx,rz,col)=>face(Array.from({length:24},(_,i)=>{
        const angle=i*Math.PI/12;
        return [cx+Math.cos(angle)*rx,up,mid+Math.sin(angle)*rz];
      }),col);
      ellipse(0,0,z-.07,kind===3?15:19,.12,'#18385942');
      function bar(up,bullion) {
        const near=z+.035,far=z-.19,top=up+(bullion?7:3), half=bullion?17:18, inset=bullion?3:0;
        const panel=(l,r,h,j,d,c)=>face([[l,h,d],[r,h,d],[r,j,d],[l,j,d]],c);
        const lid=(l,r,d,e,h,c)=>face([[l,h,d],[r,h,d],[r,h,e],[l,h,e]],c);
        const base=bullion?'#c67838':'#417a70', edge=bullion?'#f3a342':'#73afa0', rim=bullion?'#ffe495':'#c3e8b4';
        for (const s of [-1,1]) face([[s*half,up,near],[s*(half-inset),top,near-.023],[s*(half-inset),top,far+.024],[s*half,up,far]],s>0?'#22495165':edge);
        face([[-half,up,near],[half,up,near],[half-inset,top,near-.023],[-half+inset,top,near-.023]],base);
        lid(-half+inset,half-inset,near-.023,far+.024,top,rim);
        if (bullion) {
          lid(-10,10,near-.04,far+.047,top,'#ffc45c');
          panel(-12,12,up+1,up+2,near,'#e79a41');
          lid(-12,2,far+.03,far+.063,top,'#fff9c4');
        } else {
          panel(-17,17,up+1,up+2,near,'#ace3c4');
          lid(-15,15,near-.042,far+.053,top,'#87c9a2');
          lid(-4,4,near-.024,far+.024,top,'#fff1bd');
          panel(-4,4,up,top,near,'#f7dd9c');
        }
      }
      function gem(up,cx,mid) {
        const crown=up+18,girdle=up+12, back=mid-.135, front=mid+.13;
        const l=[cx-13,girdle,mid], rr=[cx+13,girdle,mid], f=[cx,girdle,front], tail=[cx,girdle,back], tip=[cx,up,front-.021];
        const tl=[cx-7,crown,mid-.035], tr=[cx+7,crown,mid-.035], tf=[cx,crown,mid+.066], tb=[cx,crown,mid-.11];
        face([l,tail,tb,tl],'#91eaffad'); face([tail,rr,tr,tb],'#5abbd8b9');
        face([l,f,tip],'#6ed8ebdd'); face([f,rr,tip],'#377bb8d6');
        face([l,tl,tf,f],'#cefaffba'); face([tf,tr,rr,f],'#6dd9eacb');
        face([tl,tb,tr,tf],'#eaffffdd');
        face([[cx-8,girdle,mid+.035],f,[cx+2,up+3,front-.022]],'#dbfcffa5');
        const [hx,hy]=a(cx-4,crown,mid-.045), [fx,fy]=a(cx+7,girdle,mid+.06);
        r(hx-2,hy,5,1,'#fff'); r(fx,fy,2,1,'#e7fbff');
      }
      function coin(cx,mid,up,size) {
        ellipse(cx,up,mid,size,.091,'#ae642e');
        ellipse(cx,up+3,mid,size,.091,'#fff0a0');
        ellipse(cx,up+3,mid,size-1.5,.067,'#edaa49');
        ellipse(cx,up+3,mid,size-3,.048,'#ffd975');
        const [hx,hy]=a(cx-2,up+3,mid-.028), [fx,fy]=a(cx+2,up,mid+.07);
        r(hx-2,hy,3,1,'#fffbe1'); r(fx,fy-1,1,2,'#ffd069');
      }
      function leaningCoin() {
        const disc=(rad,offset,color)=>face(Array.from({length:24},(_,i)=>{
          const angle=i*Math.PI/12, h=Math.sin(angle)*rad;
          return [5+Math.cos(angle)*rad*.88+h*.17+offset,10+h,z-.103-h*.0045];
        }),color);
        disc(9,1.5,'#a85c31'); disc(9,0,'#ffe8a2'); disc(7,0,'#edaa4c'); disc(5.5,0,'#ffcf68');
        const [hx,hy]=a(2,16,z-.13), [fx,fy]=a(5,12,z-.11);
        r(hx,hy,3,1,'#fffde6'); r(fx,fy,1,4,'#fff0aa'); r(fx-1,fy+1,3,1,'#fff0aa');
      }
      if (kind===0 || kind===1) for (let i=0;i<layerCount;i++) bar(i*4,kind===1);
      else if (kind===2) {
        if (layerCount>1) gem(5,-10,z-.15);
        if (layerCount>2) gem(3,10,z-.085);
        if (layerCount>3) gem(10,3,z-.13);
        gem(0,layerCount>1?-1:0,z);
      } else {
        coin(-6,z-.115,3,8); leaningCoin(); coin(6,z-.06,1,8);
        coin(-4,z+.025,1,8); coin(-4,z+.025,4,8);
      }
    });
  }
  function pile(kind,count,change,security) {
    return treasure(kind,count,{ ...space(kind,change,security),b:skins[tierOf(security)][2],standalone:false });
  }
  function bundle(kind,count=1) {
    return treasure(kind,count,{ x:96,z:.90,b:75,standalone:true });
  }

  function bag() {
    return art('bag',40,44,(r,p)=>{
      p([[12,8],[12,5],[15,2],[24,2],[27,5],[27,10],[24,10],[24,6],[16,6],[16,9]],'#303455');
      r(15,3,10,2,'#ecb578');
      p([[11,8],[26,8],[31,10],[34,16],[34,22],[37,26],[37,36],[34,40],[28,41],[10,41],[5,38],[3,34],[3,26],[6,22],[6,15],[8,10]],'#2a3154');
      p([[11,10],[25,10],[30,12],[32,18],[32,32],[29,39],[10,39],[6,35],[6,17],[8,12]],'#627bc8');
      p([[12,11],[23,11],[27,13],[27,28],[23,33],[10,32],[8,27],[8,16]],'#809ee7');
      p([[30,15],[33,20],[33,25],[36,28],[36,35],[33,38],[30,35]],'#40579b');
      p([[6,24],[9,24],[9,35],[5,34],[4,31],[4,27]],'#6f83bd');
      p([[8,14],[11,11],[25,11],[30,14],[30,20],[27,23],[13,23],[9,20]],'#abc3f1');
      p([[9,17],[12,19],[27,19],[30,17],[30,21],[27,24],[12,24],[9,21]],'#5875be');
      r(13,13,10,1,'#ecf4ff'); r(10,15,2,2,'#d9e8ff');
      p([[10,28],[13,26],[26,26],[29,29],[28,36],[25,38],[13,38],[10,35]],'#354d8d');
      p([[12,29],[14,28],[25,28],[27,30],[26,35],[13,35],[12,34]],'#7089d3');
      r(13,29,12,1,'#c5d7ff'); r(24,30,2,3,'#ffd69b'); r(12,34,11,1,'#91a9e8');
      for (const x of [14,23]) { r(x,17,3,9,'#805544'); r(x,17,2,7,'#d89968'); r(x-1,21,4,3,'#ffdf9f'); r(x,22,2,1,'#876040'); }
      r(18,13,3,1,'#fff0b4'); r(19,12,1,3,'#fff0b4');
    });
  }
  window.VaultPixel = { room, slot, pile, bundle, bag };
})();
