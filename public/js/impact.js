/* Post-process only the pixel-art world; the HUD never shakes or refracts. */
(function () {
  const vert = `attribute vec2 a; varying vec2 uv; void main(){uv=vec2(a.x*.5+.5,.5-a.y*.5);gl_Position=vec4(a,0.,1.);}`;
  const frag = `
    precision mediump float;
    varying vec2 uv;
    uniform sampler2D scene;
    uniform vec2 size;
    uniform vec4 rings[3];
    uniform vec3 warp;
    void main(){
      vec2 px=uv*size, shift=vec2(0.); vec3 light=vec3(0.);
      for(int i=0;i<3;i++){
        vec4 wave=rings[i];
        vec2 d=px-wave.xy;
        float dist=length(d), edge=dist-wave.z;
        float rim=1.-smoothstep(1.,3.6,abs(edge));
        float echo=1.-smoothstep(.7,2.5,abs(edge+5.5));
        float ripple=max(0.,1.-abs(edge)/11.);
        shift+=d/max(1.,dist)*sin(edge*.36)*ripple*warp[i]*wave.w;
        light+=vec3(.48,.76,1.)*(rim*.48+echo*.13)*wave.w;
      }
      vec3 color=texture2D(scene,clamp((px+shift)/size,vec2(0.),vec2(1.))).rgb;
      gl_FragColor=vec4(color+light*(1.-color),1.);
    }`;

  function make() {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl', { alpha: false, depth: false, antialias: false, powerPreference: 'low-power' });
    if (!gl) return null;
    const program = gl.createProgram();
    for (const [type, source] of [[gl.VERTEX_SHADER, vert], [gl.FRAGMENT_SHADER, frag]]) {
      const s = gl.createShader(type); gl.shaderSource(s, source); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) { gl.deleteShader(s); gl.deleteProgram(program); return null; }
      gl.attachShader(program, s); gl.deleteShader(s);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) { gl.deleteProgram(program); return null; }
    gl.useProgram(program);
    const a = gl.getAttribLocation(program, 'a');
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1, 1,-1, -1,1, 1,1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(a); gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 0, 0);
    const size = gl.getUniformLocation(program, 'size'), rings = gl.getUniformLocation(program, 'rings[0]'), warp = gl.getUniformLocation(program, 'warp');
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const values = new Float32Array(12), shifts = new Float32Array(3);
    return (ctx, view, waves) => {
      if (gl.isContextLost()) return false;
      if (canvas.width !== view.width || canvas.height !== view.height) { canvas.width = view.width; canvas.height = view.height; gl.viewport(0, 0, canvas.width, canvas.height); }
      values.fill(0); shifts.fill(0);
      waves.forEach((w, i) => { values.set([w.x, w.y, w.r, w.alpha], i * 4); shifts[i] = w.warp; });
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, view);
      gl.uniform2f(size, view.width, view.height); gl.uniform4fv(rings, values); gl.uniform3fv(warp, shifts);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); ctx.drawImage(canvas, 0, 0);
      return true;
    };
  }

  let shade;
  function draw(ctx, view, waves, cx, cy, time) {
    if (!waves.length) return false;
    const rings = waves.slice(-3).map(w => {
      const p = Math.max(0, Math.min(1, (time - w.t0) / w.ms));
      return { x: w.x - cx, y: w.y - cy, r: 5 + w.r * (1 - (1 - p) ** 1.55), alpha: (1 - p) ** .8, warp: w.warp };
    });
    if (shade === undefined) shade = make();
    if (shade?.(ctx, view, rings)) return true;
    ctx.save();
    for (const ring of rings) for (const [offset, strength, color] of [[0, .7, '#a6e5ff'], [-5, .35, '#e9fdff']]) {
      ctx.globalAlpha = ring.alpha * strength; ctx.lineWidth = offset ? 1 : 2; ctx.strokeStyle = color;
      ctx.beginPath(); ctx.arc(ring.x, ring.y, Math.max(1, ring.r + offset), 0, Math.PI * 2); ctx.stroke();
    }
    ctx.restore();
    return false;
  }

  window.WarImpact = { draw };
})();
