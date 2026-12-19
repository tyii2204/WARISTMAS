/* Landscape lighting. The low-resolution field keeps every sprite pixel sharp. */
(function () {
  const vertex = `attribute vec2 a; varying vec2 uv; void main(){uv=vec2(a.x*.5+.5,.5-a.y*.5);gl_Position=vec4(a,0.,1.);}`;
  const fragment = `
    precision highp float;
    varying vec2 uv;
    uniform sampler2D ground, shadows, tiles;
    uniform vec2 size, camera, mapSize, ray, focal;
    uniform float time, dusk, daylight, depth;
    float seed(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
    void main(){
      vec2 px=uv*size, p=px+camera;
      vec3 base=texture2D(ground,uv).rgb;
      vec2 delta=(uv-focal)*vec2(size.x/size.y,1.);
      float focus=smoothstep(.28,.95,length(delta));
      vec2 d=(.85+focus*1.35)/size;
      vec3 fringe=(texture2D(ground,uv+vec2(d.x,0.)).rgb+texture2D(ground,uv-vec2(d.x,0.)).rgb
        +texture2D(ground,uv+vec2(0.,d.y)).rgb+texture2D(ground,uv-vec2(0.,d.y)).rgb
        +texture2D(ground,uv+d*.65).rgb+texture2D(ground,uv-d*.65).rgb
        +texture2D(ground,uv+vec2(d.x,-d.y)*.65).rgb+texture2D(ground,uv+vec2(-d.x,d.y)*.65).rgb)*.125;
      base=mix(base,fringe,focus*depth*.62);
      vec2 material=texture2D(tiles,p/mapSize).rg;
      float shadow=texture2D(shadows,uv).a;
      float light=1.-shadow*.76;
      // Global god rays: world-anchored light shafts with six samples toward the sun.
      float blocked=0.;
      for(int i=1;i<=6;i++){
        vec2 q=uv-ray*float(i)*.020;
        if(q.x>0.&&q.x<1.&&q.y>0.&&q.y<1.) blocked+=texture2D(shadows,q).a;
      }
      float band=sin(dot(p,vec2(ray.y,-ray.x))*.055)+.5*sin(dot(p,vec2(ray.y,-ray.x))*.12+1.4);
      float shaft=smoothstep(.27,1.46,band)*light*(1.-blocked*.135);
      float radial=exp(-length(vec2(uv.x-.48+ray.x*.48,uv.y+.27))*1.55);
      vec3 glow=mix(vec3(1.,.78,.55),vec3(1.,.50,.25),dusk);
      vec3 grade=mix(vec3(1.03,1.01,1.),vec3(1.08,.92,.82),dusk*.77);
      float glitter=seed(floor(p));
      float wink=pow(max(0.,sin(time*2.1+glitter*800.)),12.);
      float spark=step(.990,glitter)*wink*material.g*light;
      vec3 day=base*grade + glow*(1.-base)*(.26*radial+.42*shaft)+vec3(.25,.24,.22)*spark;
      day=mix(day,day+glow*(1.-day)*radial*.19,material.r);
      gl_FragColor=vec4(mix(base,day,daylight),1.);
    }`;

  function make() {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl', { alpha: false, antialias: false, depth: false, powerPreference: 'low-power' });
    if (!gl) return null;
    const program = gl.createProgram();
    for (const [kind, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]]) {
      const shader = gl.createShader(kind);
      gl.shaderSource(shader, source); gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) return null;
      gl.attachShader(program, shader); gl.deleteShader(shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
    gl.useProgram(program);
    const a = gl.getAttribLocation(program, 'a'), buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1, 1,-1, -1,1, 1,1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(a); gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 0, 0);
    const u = Object.fromEntries(['size', 'camera', 'mapSize', 'ray', 'focal', 'time', 'dusk', 'daylight', 'depth'].map(k => [k, gl.getUniformLocation(program, k)]));
    for (const [i, name] of ['ground', 'shadows', 'tiles'].entries()) {
      gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.uniform1i(gl.getUniformLocation(program, name), i);
    }
    let tiles;
    function upload(i, pixels) { gl.activeTexture(gl.TEXTURE0 + i); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, pixels); }
    return function shade(ctx, image, shadow, map, cx, cy, sun, time, fx = .5, fy = .5, depth = .1) {
      if (gl.isContextLost()) return false;
      if (tiles !== map) { upload(2, map); tiles = map; }
      if (canvas.width !== image.width || canvas.height !== image.height) { canvas.width = image.width; canvas.height = image.height; gl.viewport(0, 0, canvas.width, canvas.height); }
      // The shadow alpha is sampled independently from the terrain material map.
      upload(0, image); upload(1, shadow);
      gl.uniform2f(u.size, canvas.width, canvas.height); gl.uniform2f(u.camera, cx, cy);
      gl.uniform2f(u.mapSize, map.width * 16, map.height * 16);
      gl.uniform2f(u.focal, fx, fy);
      gl.uniform1f(u.depth, depth);
      const l = Math.hypot(sun?.x || 0, sun?.y || 1);
      gl.uniform2f(u.ray, (sun?.x || 0) / l, (sun?.y || 1) / l);
      gl.uniform1f(u.time, time % 2048); gl.uniform1f(u.dusk, sun?.dusk || 0);
      gl.uniform1f(u.daylight, sun ? 1 : 0);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      ctx.drawImage(canvas, 0, 0);
      return true;
    };
  }

  function materials(world) {
    const map = Art.mk(world.w, world.h), ctx = map.getContext('2d'), bits = ctx.createImageData(world.w, world.h);
    for (let i = 0; i < world.ground.length; i++) {
      bits.data[i * 4] = world.ground[i] === 'i' ? 255 : 0;
      bits.data[i * 4 + 1] = 'sg'.includes(world.ground[i]) ? 255 : 0;
      bits.data[i * 4 + 3] = 255;
    }
    ctx.putImageData(bits, 0, 0); return map;
  }

  // Reuse a few discrete, pixel-sharp grades on scenery without tinting players or text.
  const grades = new WeakMap();
  function scenery(image, wx, wy, sun) {
    if (!sun) return image;
    const length = Math.hypot(sun.x, sun.y) || 1, axis = (wx * sun.y - wy * sun.x) / length;
    const band = Math.sin(axis * .055) + .5 * Math.sin(axis * .12 + 1.4);
    const warmth = Math.round(sun.dusk * 4), lit = Math.max(0, Math.min(3, Math.round((band - .27) * 2.6)));
    const key = warmth * 4 + lit;
    let variants = grades.get(image);
    if (!variants) { variants = new Map(); grades.set(image, variants); }
    if (!variants.has(key)) {
      const canvas = Art.mk(image.width, image.height), ctx = canvas.getContext('2d');
      ctx.drawImage(image, 0, 0);
      ctx.globalCompositeOperation = 'source-atop';
      ctx.fillStyle = `rgba(255,${224 - warmth * 13},${183 - warmth * 19},${.025 + warmth * .014 + lit * .033})`;
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      variants.set(key, canvas);
    }
    return variants.get(key);
  }

  function reflections(ctx, w, lights, cx, cy, width, height, night, t) {
    const nearby = lights.filter(([x, y, , r]) => x + r > 0 && x - r < width && y + r * 1.2 > 0 && y - r < height);
    if (!nearby.length) return;
    const path = new Path2D();
    const x0 = Math.max(0, Math.floor(cx / 16)), x1 = Math.min(w.w, Math.ceil((cx + width) / 16));
    const y0 = Math.max(0, Math.floor(cy / 16)), y1 = Math.min(w.h, Math.ceil((cy + height) / 16));
    let any = false;
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1;) {
      if (w.ground[y * w.w + x] !== 'i') { x++; continue; }
      const start = x++;
      while (x < x1 && w.ground[y * w.w + x] === 'i') x++;
      path.rect(start * 16 - cx, y * 16 - cy, (x - start) * 16, 16); any = true;
    }
    if (!any) return;
    ctx.save(); ctx.clip(path); ctx.globalCompositeOperation = 'screen';
    for (const [x, y, color, r] of nearby) {
      ctx.globalAlpha = (night ? .59 : .40) * (.91 + Math.sin(t * 3 + x) * .075);
      ctx.drawImage(Art.lightSprite(color, r), x - r * .59, y - r * .07, r * 1.18, r * 1.55);
    }
    ctx.restore();
  }
  const softened = new WeakMap();
  function softSprite(image, d) {
    const tier = Math.min(8, Math.round(d * 8));
    if (!tier) return null;
    let variants = softened.get(image);
    if (!variants) { variants = []; softened.set(image, variants); }
    if (variants[tier]) return variants[tier];
    const canvas = Art.mk(image.width + 8, image.height + 8), ctx = canvas.getContext('2d');
    if (typeof ctx.filter === 'string') {
      ctx.filter = `blur(${tier * .14}px)`;
      ctx.drawImage(image, 4, 4);
    } else {
      ctx.globalAlpha = 1 - tier * .055;
      ctx.drawImage(image, 4, 4);
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = (1 - ctx.globalAlpha) / 4;
      const step = tier > 5 ? 2 : 1;
      for (const [dx, dy] of [[step, 0], [-step, 0], [0, step], [0, -step]]) ctx.drawImage(image, 4 + dx, 4 + dy);
    }
    return (variants[tier] = canvas);
  }
  window.WinterLight = { make, materials, scenery, reflections, softSprite };
})();
