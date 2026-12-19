// Run against an isolated preview with an administrator configured.
const { chromium } = require('/usr/local/lib/node_modules/playwright');
const assert = require('node:assert/strict');
const base = process.env.QA_BASE || 'http://localhost:5173';
const before = process.env.QA_BEFORE === '1';

(async () => {
  const login = await fetch(`${base}/api/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: process.env.ADMIN_USERNAME, password: process.env.ADMIN_PASSWORD }) }).then(r => r.json());
  assert.ok(login.ok && login.user.isAdmin);
  const browser = await chromium.launch({ args: ['--no-sandbox', '--enable-unsafe-swiftshader'] });
  try {
    const p = await browser.newPage({ viewport: { width: 559, height: 618 } });
    const errors = [];
    p.on('pageerror', e => errors.push(e.message));
    p.setDefaultTimeout(8000);
    await p.addInitScript(t => localStorage.setItem('waristmas_token', t), login.token);
    await p.goto(base);
    await p.locator('#btn-start').click();
    await p.waitForFunction(() => WGame.G.socket?.connected);
    const emit = (event, data = {}) => p.evaluate(([event, data]) => new Promise((resolve, reject) => WGame.G.socket.timeout(5000).emit(event, data, (error, reply) => error ? reject(error) : resolve(reply))), [event, data]);
    assert.ok((await emit('room:create', { name: 'QA 연습', mode: 'solo', gatherSec: 90, battleSec: 60 })).ok);
    await p.locator('#btn-gamestart').click();
    await p.locator('#screen-game.active').waitFor({ timeout: 14000 });
    assert.ok((await emit('admin:skipPhase')).ok);
    await p.waitForFunction(() => document.body.dataset.phase === 'prepare' && WGame.G.me);
    await p.locator('#btn-game-admin').click();
    const install = p.locator('#dummy-tools [type=submit]');
    if (before) {
      assert.equal(await install.isVisible(), false);
      await p.screenshot({ path: '/tmp/opencode/winter15-menu-before.png' });
    } else {
      await install.waitFor();
      assert.ok(await install.isDisabled());
      await p.getByText('일반 전투가 시작되면 설치할 수 있어요.', { exact: true }).waitFor();
      await p.screenshot({ path: '/tmp/opencode/winter15-menu-prepare.png' });
    }
    await p.locator('#btn-close-game-admin').click();

    // Hold actual movement input; measure time between rendered frames and the largest
    // synchronous position correction as position updates are received.
    await p.evaluate(() => {
      WGame.G.forceNight = false;
      const g = WGame.G, socket = g.socket;
      let x, y;
      window.qaFrames = []; window.qaJumps = [];
      socket.onAny(event => { if (event === 'game:snap' && g.me) { x = g.me.x; y = g.me.y; } });
      socket.on('game:snap', () => { if (x != null && g.me) window.qaJumps.push(Math.hypot(g.me.x - x, g.me.y - y)); });
    });
    await p.keyboard.down('ArrowRight');
    await p.waitForFunction(() => WGame.G.me?.moving);
    const metrics = await p.evaluate(() => new Promise(resolve => {
      let start, last;
      const startX = WGame.G.me.x;
      // Simulate a modest prediction mismatch like one delayed position update.
      WGame.G.me.x -= 8;
      function frame(now) {
        if (start == null) start = now;
        if (last != null) window.qaFrames.push(now - last);
        last = now;
        if (now - start < 900) return requestAnimationFrame(frame);
        const sorted = window.qaFrames.sort((a, b) => a - b);
        resolve({ frames: sorted.length, p95: Math.round(sorted[Math.floor(sorted.length * .95)]), packetJump: Math.max(...window.qaJumps), moved: WGame.G.me.x - startX });
      }
      requestAnimationFrame(frame);
    }));
    await p.keyboard.up('ArrowRight');
    console.log(before ? 'before' : 'after', metrics);
    if (!before) { assert.equal(metrics.packetJump, 0); assert.ok(metrics.moved > 10); }

    assert.ok((await emit('admin:skipPhase')).ok);
    await p.waitForFunction(() => document.body.dataset.phase === 'battle' && WGame.G.bm);
    await p.evaluate(() => {
      const lightSprite = Art.lightSprite;
      Art.lightSprite = (color, radius) => {
        if (color === '#ffcf9a' && radius === 44) window.qaWarmPlayerLight = true;
        return lightSprite(color, radius);
      };
      WGame.G.forceNight = true;
    });
    await p.waitForFunction(() => WGame.G.night);
    if (!before) await p.waitForFunction(() => window.qaWarmPlayerLight);
    if (!before) {
      await p.locator('#big-banner').waitFor({ state: 'hidden' });
      const target = await p.evaluate(() => {
        const g = WGame.G, { me, world, cam, zoom } = g;
        const xy = [me.x - Math.round(cam.x), me.y - 9 - Math.round(cam.y)];
        for (let i = 0; i < 24; i++) {
          const dx = Math.cos(i * Math.PI / 12), dy = Math.sin(i * Math.PI / 12);
          const x = (xy[0] + dx * 68) * zoom, y = (xy[1] + dy * 68) * zoom;
          if (document.elementFromPoint(x, y)?.id !== 'world') continue;
          if (!Array.from({ length: 18 }, (_, step) => 4 + step * 4).every(d => !WorldGen.solidAt(world, me.x + dx * (d + 6), me.y + dy * (d + 4)))) continue;
          const ctx = CanvasRenderingContext2D.prototype, ellipse = ctx.ellipse;
          ctx.ellipse = function (x, y, ...args) {
            if (this.fillStyle === '#f2f8ff' && this.globalAlpha === 1) window.qaLandingMark = [x, y];
            return ellipse.call(this, x, y, ...args);
          };
          const play = Sfx.play;
          Sfx.play = (name, opt) => { if (name === 'snowLand') window.qaLandingSound = true; return play(name, opt); };
          return { x, y };
        }
      });
      assert.ok(target, 'open shot path from the character');
      await p.mouse.move(target.x, target.y);
      await p.waitForFunction(() => window.qaLandingMark);
      await p.screenshot({ path: '/tmp/opencode/winter17-shot-aim.png' });
      await p.mouse.click(target.x, target.y);
      await p.waitForFunction(() => [...WGame.G.ballTrails.values()].some(t => t.points.length >= 3));
      const landing = await p.waitForFunction(() => window.qaLandingSound && WGame.G.parts.some(q => q.snowChunk && q.vz < 0), null, { timeout: 4000 });
      assert.ok(landing);
      assert.ok(await p.evaluate(() => !WGame.G.balls.length && [...WGame.G.ballTrails.values()].some(t => t.points.length)), 'shadows briefly stay after impact');
      await p.screenshot({ path: '/tmp/opencode/winter17-shot-land.png' });
      await p.waitForFunction(() => !WGame.G.ballTrails.size);
      await p.mouse.move(0, 0);
    }
    await p.locator('#btn-game-admin').click();
    await install.waitFor();
    assert.equal(await p.locator('#dummy-hp').inputValue(), '100');
    await p.locator('#dummy-hp').fill('180');
    if (!before) await p.screenshot({ path: '/tmp/opencode/winter15-menu.png' });
    await install.click();
    await p.waitForFunction(() => WGame.G.dummies?.[0]?.max === 180);
    await p.locator('#game-admin').waitFor({ state: 'hidden' });
    await p.screenshot({ path: `/tmp/opencode/winter15-night-${before ? 'before' : 'after'}.png` });
    await emit('room:leave');
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
