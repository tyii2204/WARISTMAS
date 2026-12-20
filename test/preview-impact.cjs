// Run with an empty temporary DATA_DIR, local-only admin credentials and PORT=5184.
const assert = require('node:assert/strict');
const { chromium } = require('/usr/local/lib/node_modules/playwright');
const Game = require('../server/game'), World = require('../public/js/worldgen'), Eco = require('../server/economy');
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
    for (const [id, value] of [['impact-waveSize', '140'], ['impact-waveWarp', '9'], ['impact-hitFlash', '17'], ['combat-hitPushPx', '12'], ['combat-throwCooldownPct', '150'], ['combat-chargeSec', '1.4'], ['boss-poise', '20']]) await settings.locator(`#s-${id}`).fill(value);
    await settings.locator('#btn-save').click();
    await settings.getByText('저장했어요. 다음에 만들어지는 방부터 적용됩니다.', { exact: true }).waitFor();
    await settings.reload();
    assert.equal(await settings.locator('#s-impact-waveSize').inputValue(), '140');
    assert.equal(await settings.locator('#s-combat-throwCooldownPct').inputValue(), '150');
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
        const socket = WGame.G.socket, emit = socket.emit;
        socket.emit = function(name, payload, ...rest) {
          if (name === 'game:act' && payload?.name === 'throw') window.qaShot = { ...payload, at: performance.now() };
          return emit.call(this, name, payload, ...rest);
        };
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
    assert.ok(Math.abs(await a.evaluate(() => WGame.G.world.snowballs.find(row => row.id === 'basic').cooldown) - .675) < .001);
    assert.equal(await a.evaluate(() => WGame.G.world.impact.waveWarp), 9);
    const spot = Array.from(w.ground, (_, i) => ({ x: i % w.w * 16 + 8, y: Math.floor(i / w.w) * 16 + 10 }))
      .filter(p => [0, 10, 20, 30, 40, 50, 60].every(n => !World.feetBlocked(w, p.x + n, p.y) && !World.inWater(w, p.x + n, p.y)) && w.bases.every(h => Math.hypot(p.x / 16 - h.x, p.y / 16 - h.y) > 9))
      .sort((a, b) => Math.hypot(a.x - w.w * 8, a.y - w.h * 8) - Math.hypot(b.x - w.w * 8, b.y - w.h * 8))[0];
    assert.ok(spot);
    Object.assign(src, spot, { dir: 3 }); Object.assign(dst, { x: spot.x + 30, y: spot.y, invulnUntil: 0 });
    await a.waitForFunction(({ x, y }) => WGame.G.projection && Math.hypot(WGame.G.me.x - x, WGame.G.me.y - y) < 1, spot);
    const aim = async (distance, button, hold = false) => {
      const pos = await a.waitForFunction(distance => {
        const g = WGame.G, p = g.projection;
        const xy = [(p.ox + (g.me.x + distance - p.cx) * p.z) / g.dpr, (p.oy + (g.me.y - 9 - p.cy) * p.z) / g.dpr];
        return document.elementFromPoint(...xy)?.id === 'world' && xy;
      }, distance);
      const xy = await pos.jsonValue();
      if (hold) { await a.mouse.move(...xy); await a.mouse.down({ button }); }
      else await a.mouse.click(...xy, { button });
      await pos.dispose();
    };
    await a.locator('#big-banner').waitFor({ state: 'hidden' });
    // Use real mouse events for a press that begins during the authoritative cooldown.
    src.cdUntil = Date.now() + 4000;
    await a.waitForFunction(() => WGame.G.bm?.cd > 0);
    const before = Eco.statOf(room, admin.user.id).throws;
    await aim(85, 'left');
    assert.equal(await a.evaluate(() => WGame.G.charge), null);
    src.cdUntil = Date.now() + 80;
    await a.waitForFunction(() => WGame.G.bm?.cd === 0);
    assert.equal(Eco.statOf(room, admin.user.id).throws, before);
    src.cdUntil = Date.now() + 900;
    await a.waitForFunction(() => WGame.G.bm?.cd > 100 && WGame.G.bm.cd < 900);
    await aim(85, 'left', true);
    await a.waitForFunction(() => WGame.G.charge?.queued);
    await a.waitForFunction(() => WGame.G.charge && !WGame.G.charge.queued);
    assert.equal(Eco.statOf(room, admin.user.id).throws, before);
    await a.locator('#hud-snow').hover(); await a.mouse.up();
    assert.equal(await a.evaluate(() => WGame.G.charge), null);

    // Real touch input controls throw power without using the touched point as a target.
    const cdp = await mobile.newCDPSession(b);
    const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
    const point = await b.waitForFunction(() => {
      for (let y = 102; y < innerHeight - 65; y += 12) for (let x = Math.round(innerWidth * .65); x < innerWidth - 66; x += 20) if (document.elementFromPoint(x, y)?.id === 'world') return { x, y };
    });
    const { x, y } = await point.jsonValue(); await point.dispose();
    const mobileInv = Eco.invOf(room, guest.user.id);
    const stock = mobileInv.ammo.basic;
    dst.cdUntil = Date.now() + 3000;
    await b.waitForFunction(() => WGame.G.bm?.cd > 0);
    await touch('touchStart', x, y); await touch('touchMove', x, y - 41);
    assert.equal(await b.evaluate(() => WGame.G.charge?.queued), true);
    await touch('touchEnd');
    assert.equal(mobileInv.ammo.basic, stock);
    dst.cdUntil = Date.now() + 900; await b.waitForFunction(() => WGame.G.bm?.cd > 100 && WGame.G.bm.cd < 900);
    await touch('touchStart', x, y); await touch('touchMove', x, y - 41);
    await b.waitForFunction(() => WGame.G.aimTouch?.left);
    await b.waitForFunction(() => WGame.G.charge && !WGame.G.charge.queued);
    assert.equal(mobileInv.ammo.basic, stock, 'holding through cooldown starts charging without firing');
    const releaseAt = await b.evaluate(() => performance.now());
    await touch('touchEnd'); await b.waitForFunction(stock => WGame.G.bm.ammo.basic === stock - 1, stock);
    const touchShot = await b.evaluate(() => qaShot);
    assert.ok(touchShot.at - releaseAt < 400 && touchShot.strength < .5);

    const inv = Eco.invOf(room, admin.user.id);
    inv.ammo.stone = 2;
    await a.locator('[data-ball=stone]:not([hidden])').waitFor();
    const slot = await a.locator('[data-ball=stone]').getAttribute('aria-keyshortcuts');
    assert.equal(slot, '2'); await a.keyboard.press(slot);
    await a.waitForFunction(() => WGame.G.ballSel === 'stone');
    // A special shot hits the last practice target without triggering a final kill.
    const gold = inv.gold, dstPos = { x: dst.x, y: dst.y };
    Object.assign(dst, { x: spot.x, y: spot.y + 70 });
    const dummyId = (await emit(a, 'admin:game', { action: 'dummySpawn', hp: 1 })).id;
    Object.assign(g.dummies.get(dummyId), { x: spot.x + 30, y: spot.y });
    const mouseReleaseAt = await a.evaluate(() => performance.now());
    await aim(85, 'left');
    await a.waitForFunction(() => qaSounds.includes('specialHit'));
    const mouseShot = await a.evaluate(() => qaShot);
    assert.ok(mouseShot.at - mouseReleaseAt < 400 && mouseShot.strength < .1);
    assert.equal(g.phase, 'battle'); assert.equal(inv.gold, gold);
    assert.equal(await a.evaluate(() => WGame.G.finisher), null);
    assert.ok(await a.evaluate(() => qaSounds.includes('specialThrow') && qaSounds.includes('specialHit')));
    await a.locator('#final-kill-banner').waitFor({ state: 'hidden' });
    Object.assign(dst, dstPos);
    await a.keyboard.press('1'); await a.waitForFunction(() => WGame.G.ballSel === 'basic');
    await a.waitForFunction(() => WGame.G.bm?.cd === 0 && performance.now() >= WGame.G.cdUntil);
    const previousFlash = await a.evaluate(() => WGame.G.confirmFlash);
    await aim(85, 'left');
    await a.waitForFunction(({ victim, previousFlash }) => window.qaHit?.v === victim && qaHit.b === 'basic' &&
      WGame.G.confirmFlash > previousFlash && WGame.G.recoil?.x > 0 && WGame.G.dmgPops.some(p => p.mine && p.d === qaHit.d),
    { victim: guest.user.id, previousFlash }).catch(async error => {
      const state = await a.evaluate(() => ({ sounds: qaSounds, ammo: WGame.G.bm?.ammo, ball: WGame.G.ballSel, hit: window.qaHit, recoil: WGame.G.recoil, fx: WGame.G.fx.map(f => f.k) }));
      throw new Error(JSON.stringify({ state, errors, targetHp: dst.hp }), { cause: error });
    });
    assert.equal(await b.evaluate(() => WGame.G.confirmFlash), null);
    await b.waitForFunction(({ x, id }) => WGame.G.snaps.at(-1)?.p.some(p => p[0] === id && p[1] >= x + 41.8), { x: spot.x, id: guest.user.id });
    await a.locator('#btn-game-menu').click(); await a.locator('#btn-game-admin').click();
    await a.locator('#btn-admin-ult').click();
    await a.waitForFunction(() => WGame.G.bm?.ult === WGame.G.bm?.ultMax);
    await a.keyboard.press('Escape');
    await aim(88, 'right');
    await a.waitForFunction(() => WGame.G.impactShader && WGame.G.waves.some(w => w.r === 140) && WGame.G.ultGrade != null);
    await a.screenshot({ path: shots + 'waristmas13-wave.png' });
    await b.waitForFunction(() => WGame.G.bm?.frozen);
    assert.equal(await b.evaluate(() => WGame.G.waves.length), 0);
    // Final kill must be visible over the battlefield before the normal settlement.
    src.cdUntil = Math.min(src.cdUntil, Date.now());
    await a.waitForFunction(() => WGame.G.bm?.cd === 0 && performance.now() >= WGame.G.cdUntil);
    g.snowmen['p' + guest.user.id] = 1; dst.hp = 2;
    const reducedShot = b.locator('#final-kill-banner').waitFor().then(async () => {
      assert.ok(await b.evaluate(() => WGame.G.projection.z === WGame.G.zoom * WGame.G.dpr && !document.querySelector('#screen-game').classList.contains('finisher-iris')));
      await b.screenshot({ path: shots + 'waristmas13-finisher-mobile.png' });
    });
    await aim(85, 'left');
    await a.waitForFunction(() => WGame.G.finisher && performance.now() - WGame.G.finisher.at >= 125 && WGame.G.projection.z === WGame.G.zoom * WGame.G.dpr && document.querySelector('#screen-game').classList.contains('finisher-iris'));
    assert.equal(await a.evaluate(() => WGame.G.finisher.color), w.bases.find(base => base.id === 'p' + admin.user.id).color);
    assert.equal(await a.locator('#toast').isVisible(), false);
    await a.screenshot({ path: shots + 'waristmas-finisher-iris.png' });
    await a.waitForFunction(() => WGame.G.finisher && !WGame.G.finisher.hitShown && WGame.G.projection.z > WGame.G.zoom * WGame.G.dpr * 1.22 && document.querySelector('#final-kill-banner').classList.contains('hidden'));
    assert.equal(g.finalKill, true, 'the deciding hit is already recorded while the approach plays');
    await a.locator('#final-kill-banner').waitFor();
    assert.equal(await a.evaluate(() => WGame.G.finisher.hitShown), true);
    assert.equal(await a.locator('#result-panel').isVisible(), false);
    assert.equal(await a.locator('#elim-banner').isVisible(), false);
    await Promise.all([
      a.waitForFunction(() => WGame.G.finisher.fallShown && WGame.G.projection.z > WGame.G.zoom * WGame.G.dpr * 1.5 && WGame.G.parts.some(p => p.coin))
        .then(() => a.screenshot({ path: shots + 'waristmas13-finisher.png' })),
      reducedShot
    ]);
    await Promise.all([a.locator('#result-panel').waitFor(), b.locator('#result-panel').waitFor()]);
    assert.ok(await a.evaluate(() => ['coinBurst', 'deathBurst', 'finalKill'].every(s => qaSounds.includes(s))));
    assert.deepEqual(errors, []);
    console.log('impact settings, mouse recoil, damage label, server knockback, shader, touch reduced motion, coin/death audio triggers and finisher-to-results verified');
  } finally { await browser.close(); }
})().then(() => process.exit(0), e => { console.error(e); process.exit(1); });
