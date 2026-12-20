// Run with an empty temporary DATA_DIR, local-only admin credentials and PORT=5184.
const assert = require('node:assert/strict');
const { chromium } = require('/usr/local/lib/node_modules/playwright');
const Game = require('../server/game'), World = require('../public/js/worldgen');
const config = require('../server/config');
const defaults = structuredClone(config.getConfig());
defaults.settings.boss.items.chance.value = 0;
defaults.settings.vault.items.lootWindowSec.value = 0;
defaults.settings.snowman.items.meltTotalPct.value = 0;
config.saveConfig(defaults, 'QA');
const create = Game.create;
let room;
Game.create = (r, ...args) => { room = r; return create(r, ...args); };
require('../server/index');
const base = `http://127.0.0.1:${process.env.PORT}`;
const post = (path, body) => fetch(`${base}/api/${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then(r => r.json());
const emit = (p, name, payload = {}) => p.evaluate(([name, payload]) => new Promise((ok, fail) => WGame.G.socket.timeout(3000).emit(name, payload, (err, r) => err ? fail(err) : ok(r))), [name, payload]);
const phase = (p, name) => p.waitForFunction(name => document.body.dataset.phase === name && WGame.G.my, name);
const shots = '/tmp/opencode/';

(async () => {
  const admin = await post('login', { username: process.env.ADMIN_USERNAME, password: process.env.ADMIN_PASSWORD });
  const guest = await post('register', { username: 'ImpactGuest', password: 'local-impact-guest-only' });
  assert.ok(admin.ok && guest.ok);
  const browser = await chromium.launch({ args: ['--no-sandbox', '--enable-unsafe-swiftshader'] });
  try {
    const desktop = await browser.newContext({ viewport: { width: 1100, height: 680 } });
    const mobile = await browser.newContext({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true, reducedMotion: 'reduce' });
    await desktop.addInitScript(token => localStorage.setItem('waristmas_token', token), admin.token);
    await mobile.addInitScript(token => localStorage.setItem('waristmas_token', token), guest.token);
    const settings = await desktop.newPage(); await settings.goto(base + '/admin');
    for (const [id, value] of [['impact-waveSize', '140'], ['impact-waveWarp', '9'], ['impact-hitFlash', '17'], ['combat-hitPushPx', '12'], ['boss-poise', '20']]) await settings.locator(`#s-${id}`).fill(value);
    await settings.locator('#btn-save').click();
    await settings.getByText('저장했어요. 다음에 만들어지는 방부터 적용됩니다.', { exact: true }).waitFor();
    await settings.reload();
    assert.equal(await settings.locator('#s-impact-waveSize').inputValue(), '140');
    await settings.close();
    const a = await desktop.newPage(), b = await mobile.newPage(), errors = [];
    await Promise.all([a, b].map(async p => {
      p.setDefaultTimeout(8000);
      p.on('pageerror', e => errors.push(e.message));
      await p.goto(base); await p.locator('#btn-start').click(); await p.waitForFunction(() => WGame.G.socket?.connected);
      await p.evaluate(() => {
        window.qaSounds = [];
        const play = Sfx.play;
        Sfx.play = (name, opt) => { qaSounds.push(name); play(name, opt); };
        WGame.G.socket.on('game:snap', s => {
          if (s.fx?.some(f => f.k === 'hit' && f.by != null)) window.qaHit = s.fx.find(f => f.k === 'hit' && f.by != null);
        });
      });
    }));
    const created = await emit(a, 'room:create', { name: '타격 시험', mode: 'solo', rounds: 3 });
    assert.ok(created.ok && (await emit(b, 'room:join', { roomId: created.roomId })).ok);
    await b.locator('#btn-ready').tap(); await a.locator('#btn-gamestart').click(); await phase(a, 'gather');
    assert.ok((await emit(a, 'admin:skipPhase')).ok); await phase(a, 'prepare');
    assert.ok((await emit(a, 'admin:skipPhase')).ok); await Promise.all([phase(a, 'battle'), phase(b, 'battle')]);
    const g = room.game, w = g.world, src = g.pos.get(admin.user.id), dst = g.pos.get(guest.user.id);
    assert.equal(room.cfg.combat.hitPushPx, 12);
    assert.equal(await a.evaluate(() => WGame.G.world.impact.waveWarp), 9);
    const spot = Array.from(w.ground, (_, i) => ({ x: i % w.w * 16 + 8, y: Math.floor(i / w.w) * 16 + 10 }))
      .filter(p => [0, 10, 20, 30, 40, 50, 60].every(n => !World.feetBlocked(w, p.x + n, p.y) && !World.inWater(w, p.x + n, p.y)) && w.bases.every(h => Math.hypot(p.x / 16 - h.x, p.y / 16 - h.y) > 9))
      .sort((a, b) => Math.hypot(a.x - w.w * 8, a.y - w.h * 8) - Math.hypot(b.x - w.w * 8, b.y - w.h * 8))[0];
    assert.ok(spot);
    Object.assign(src, spot, { dir: 3 }); Object.assign(dst, { x: spot.x + 30, y: spot.y, invulnUntil: 0 });
    await a.waitForFunction(({ x, y }) => WGame.G.projection && Math.hypot(WGame.G.me.x - x, WGame.G.me.y - y) < 1, spot);
    const aim = async (distance, button) => {
      const pos = await a.waitForFunction(distance => {
        const g = WGame.G, p = g.projection;
        const xy = [(p.ox + (g.me.x + distance - p.cx) * p.z) / g.dpr, (p.oy + (g.me.y - 9 - p.cy) * p.z) / g.dpr];
        return document.elementFromPoint(...xy)?.id === 'world' && xy;
      }, distance);
      await a.mouse.click(...await pos.jsonValue(), { button });
      await pos.dispose();
    };
    await a.locator('#big-banner').waitFor({ state: 'hidden' });
    await aim(85, 'left');
    await a.waitForFunction(() => qaSounds.includes('crunch') && WGame.G.confirmFlash != null).catch(async error => {
      const state = await a.evaluate(() => ({ sounds: qaSounds, ammo: WGame.G.bm?.ammo, ball: WGame.G.ballSel, hit: window.qaHit, recoil: WGame.G.recoil, fx: WGame.G.fx.map(f => f.k) }));
      throw new Error(JSON.stringify({ state, errors, targetHp: dst.hp }), { cause: error });
    });
    assert.ok(await a.evaluate(() => WGame.G.recoil.x > 0 && WGame.G.dmgPops.some(p => p.mine && p.d === qaHit.d)));
    assert.equal(await b.evaluate(() => WGame.G.confirmFlash), null);
    await b.waitForFunction(({ x, id }) => WGame.G.snaps.at(-1)?.p.some(p => p[0] === id && p[1] >= x + 41.8), { x: spot.x, id: guest.user.id });
    src.ult = room.cfg.combat.ultChargeNeeded;
    await aim(88, 'right');
    await a.waitForFunction(() => WGame.G.impactShader && WGame.G.waves.some(w => w.r === 140) && WGame.G.ultGrade != null);
    await a.screenshot({ path: shots + 'waristmas13-wave.png' });
    await b.waitForFunction(() => WGame.G.bm?.frozen);
    assert.equal(await b.evaluate(() => WGame.G.waves.length), 0);
    // Final kill must be visible over the battlefield before the normal settlement.
    src.cdUntil = Math.min(src.cdUntil, Date.now());
    g.snowmen['p' + guest.user.id] = 1; dst.hp = 2;
    await aim(85, 'left');
    await Promise.all([a.locator('#final-kill-banner').waitFor(), b.locator('#final-kill-banner').waitFor()]);
    assert.equal(await a.locator('#result-panel').isVisible(), false);
    assert.equal(await a.locator('#elim-banner').isVisible(), false);
    assert.equal(await b.evaluate(() => WGame.G.projection.z), await b.evaluate(() => WGame.G.zoom * WGame.G.dpr));
    await Promise.all([
      a.waitForFunction(() => WGame.G.projection.z > WGame.G.zoom * WGame.G.dpr * 1.12 && WGame.G.parts.some(p => p.coin))
        .then(() => a.screenshot({ path: shots + 'waristmas13-finisher.png' })),
      b.screenshot({ path: shots + 'waristmas13-finisher-mobile.png' })
    ]);
    await Promise.all([a.locator('#result-panel').waitFor(), b.locator('#result-panel').waitFor()]);
    assert.ok(await a.evaluate(() => ['coinBurst', 'deathBurst', 'finalKill'].every(s => qaSounds.includes(s))));
    assert.deepEqual(errors, []);
    console.log('impact settings, mouse recoil, damage label, server knockback, shader, touch reduced motion, coin/death audio triggers and finisher-to-results verified');
  } finally { await browser.close(); }
})().then(() => process.exit(0), e => { console.error(e); process.exit(1); });
