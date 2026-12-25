// Run with a temporary DATA_DIR, PORT and local-only ADMIN_USERNAME/ADMIN_PASSWORD.
const assert = require('node:assert/strict');
const { chromium } = require('/usr/local/lib/node_modules/playwright');
const Rooms = require('../server/rooms'), Eco = require('../server/economy');
require('../server/index');
const base = `http://127.0.0.1:${process.env.PORT}`;
const emit = (p, event, data = {}) => p.evaluate(([event, data]) => new Promise((resolve, reject) =>
  WGame.G.socket.timeout(3000).emit(event, data, (err, result) => err ? reject(err) : resolve(result))), [event, data]);

(async () => {
  const account = await fetch(base + '/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: process.env.ADMIN_USERNAME, password: process.env.ADMIN_PASSWORD }) }).then(r => r.json());
  assert.ok(account.ok);
  const browser = await chromium.launch({ args: ['--no-sandbox'] });
  try {
    const p = await browser.newPage({ viewport: { width: 1280, height: 800 }, reducedMotion: 'no-preference' });
    const errors = [];
    p.on('pageerror', e => errors.push(e.message));
    await p.addInitScript(token => {
      localStorage.setItem('waristmas_token', token);
      window.padFixture = { on: true, index: 0, mapping: 'standard', axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false })) };
      window.pulses = [];
      padFixture.vibrationActuator = { playEffect: (type, options) => { pulses.push([type, options]); return Promise.resolve('complete'); } };
      navigator.getGamepads = () => [padFixture.on ? padFixture : null];
      const proto = CanvasRenderingContext2D.prototype, { stroke, moveTo, lineTo } = proto;
      const points = new WeakMap();
      window.aimLines = [];
      proto.moveTo = function (x, y) { points.set(this, [x, y]); return moveTo.call(this, x, y); };
      proto.lineTo = function (x, y) {
        const start = points.get(this);
        if (start) start[2] = Math.hypot(x - start[0], y - start[1]);
        return lineTo.call(this, x, y);
      };
      proto.stroke = function (...args) {
        if (['#14141a', '#ffe05c'].includes(this.strokeStyle) && this.getLineDash().join(',') === '4,4') aimLines.push([this.strokeStyle, points.get(this)?.[2]]);
        return stroke.apply(this, args);
      };
    }, account.token);
    await p.goto(base);
    await p.locator('#btn-start').click(); await p.waitForFunction(() => WGame.G.socket?.connected);
    assert.ok((await emit(p, 'room:create', { name: '게임패드 시험', mode: 'solo', rounds: 3 })).ok);
    const room = [...Rooms.rooms.values()][0];
    room.cfg.room.startCountdownSec = 0; room.cfg.boss.chance = 0;
    room.cfg.combat.chargeSec = 1.25;
    await p.locator('#btn-gamestart').click();
    const phase = name => p.waitForFunction(name => document.body.dataset.phase === name && WGame.G.me, name);
    await phase('gather');
    const axes = v => p.evaluate(v => { padFixture.axes = v; }, v);
    const frames = () => p.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const button = (i, pressed, value = Number(pressed)) => p.evaluate(([i, pressed, value]) => { Object.assign(padFixture.buttons[i], { pressed, value }); }, [i, pressed, value]);
    const tap = async i => { await button(i, true); await frames(); await button(i, false); await frames(); };
    await frames(); await tap(8); await p.locator('#game-menu[open]').waitFor();
    await tap(13); await p.waitForFunction(() => document.activeElement.id === 'btn-game-sound');
    await tap(0); await p.locator('#btn-game-sound-back').waitFor();
    await tap(1); await p.locator('#btn-game-sound').waitFor();
    await tap(1); await p.locator('#game-menu').waitFor({ state: 'hidden' });
    await axes([.1, .1, 0, 0]);
    await p.waitForFunction(() => WGame.G.input.x === 0 && WGame.G.input.y === 0);
    await axes([.8, 0, 0, 0]); await button(6, false, .8);
    await p.waitForFunction(() => WGame.G.sentX > .6 && WGame.G.sentRun);
    await axes([0, 0, 0, 0]); await button(6, false);
    await p.waitForFunction(() => WGame.G.sentX === 0 && !WGame.G.sentRun);
    await p.keyboard.down('d'); await p.waitForFunction(() => WGame.G.sentX === 1); await p.keyboard.up('d');
    assert.ok((await emit(p, 'admin:skipPhase')).ok); await phase('prepare');
    const shop = p.locator('#modal-shop');
    await p.waitForFunction(() => WGame.nearInfo(true)?.kind === 'shop');
    await tap(0); await shop.waitFor();
    await tap(15); await p.locator('[data-stab=upgrade].active.pad-focus').waitFor();
    await tap(5); await p.locator('[data-stab=ammo].active.pad-focus').waitFor();
    await p.screenshot({ path: '/tmp/opencode/waristmas-pad-shop.png' });
    await tap(4); await p.locator('[data-stab=upgrade].active.pad-focus').waitFor();
    await tap(1); await shop.waitFor({ state: 'hidden' });
    await tap(0); await shop.waitFor(); await tap(0); await shop.waitFor({ state: 'hidden' });
    await p.keyboard.press('e'); await shop.waitFor(); await p.keyboard.press('e'); await shop.waitFor({ state: 'hidden' });
    assert.ok((await emit(p, 'admin:skipPhase')).ok); await phase('battle');
    await p.locator('#big-banner').waitFor({ state: 'hidden' });
    await p.evaluate(() => {
      const socket = WGame.G.socket, send = socket.emit;
      window.shots = []; window.ults = [];
      socket.emit = function (event, body, ...args) {
        if (event === 'game:act' && body?.name === 'throw') shots.push(body);
        if (event === 'game:act' && body?.name === 'ult') ults.push(body);
        return send.call(this, event, body, ...args);
      };
    });
    const inv = Eco.invOf(room, account.user.id), ammo = inv.ammo.basic;
    assert.ok(ammo > 2);
    await axes([0, 0, 1, 0]); await frames();
    assert.equal(await p.evaluate(() => aimLines.length), 0, 'no guide without charge');
    await button(5, true); await p.waitForFunction(() => WGame.G.charge);
    await p.waitForFunction(() => aimLines.some(([color, len]) => color === '#14141a' && len > 24));
    await p.waitForFunction(() => aimLines.some(([color]) => color === '#ffe05c'));
    const lines = await p.evaluate(() => aimLines.slice());
    const partial = lines.filter(([color]) => color === '#14141a').map(([, length]) => length);
    assert.ok(partial[0] < 12 && partial.at(-1) > 48 && partial.at(-1) < 64);
    assert.ok(lines.some(([color, len]) => color === '#ffe05c' && Math.abs(len - 64) < .01));
    assert.equal(inv.ammo.basic, ammo, 'RB holds the charge without firing');
    await p.screenshot({ path: '/tmp/opencode/waristmas-gamepad-battle.png' });
    await axes([0, 0, 0, 0]); await button(5, false);
    await p.waitForFunction(old => WGame.G.bm.ammo.basic === old - 1 && pulses.length === 1, ammo);
    const [shot] = await p.evaluate(() => shots);
    assert.equal(shot.dx, 1);
    assert.equal(shot.dy, 0);
    assert.equal((await p.evaluate(() => pulses[0]))[0], 'dual-rumble');
    const lineCount = await p.evaluate(() => aimLines.length);
    await frames(); assert.equal(await p.evaluate(() => aimLines.length), lineCount, 'guide stops on release');
    const fighter = room.game.pos.get(account.user.id);
    fighter.ult = room.cfg.combat.ultChargeNeeded;
    await button(7, false, .8); await p.waitForFunction(() => ults.length === 1); await button(7, false);
    await p.waitForFunction(() => WGame.G.balls.some(ball => ball.type === 'ult') || WGame.G.fx.some(f => f.k === 'launch' && f.b === 'ult'));
    assert.ok(fighter.ult < room.cfg.combat.ultChargeNeeded * .1, 'ultimate used the gauge before passive refill');

    await button(5, true); await p.waitForFunction(() => WGame.G.charge);
    await p.evaluate(() => { padFixture.on = false; });
    await p.waitForFunction(() => !WGame.G.charge);
    await button(5, false);
    assert.equal(inv.ammo.basic, ammo - 1, 'unplugging cancels the shot');
    await p.evaluate(() => { delete padFixture.vibrationActuator; padFixture.on = true; });
    await axes([0, 0, 0, -1]);
    await p.waitForFunction(() => document.hasFocus());
    await p.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    await button(5, true); await p.waitForFunction(() => WGame.G.charge);
    await button(5, false); await p.waitForFunction(old => WGame.G.bm.ammo.basic === old - 2, ammo);
    assert.equal(await p.evaluate(() => shots[1].dy), -1);
    assert.equal(await p.evaluate(() => pulses.length), 1);
    await p.locator('#btn-game-menu').click();
    await button(5, true);
    await p.waitForFunction(() => !WGame.G.charge);
    await p.locator('#btn-game-resume').click(); await button(5, false);
    assert.equal(inv.ammo.basic, ammo - 2, 'menu input does not fire after closing');
    await p.evaluate(() => { padFixture.on = false; });
    const [x, y] = await p.waitForFunction(() => {
      const g = WGame.G, a = g.projection;
      if (!a) return false;
      const x = (a.ox + (g.me.x + 75 - a.cx) * a.z) / g.dpr;
      const y = (a.oy + (g.me.y - 9 - a.cy) * a.z) / g.dpr;
      return document.elementFromPoint(x, y)?.id === 'world' && [x, y];
    }).then(h => h.jsonValue());
    await p.mouse.move(x, y); await p.mouse.down(); await p.waitForFunction(() => WGame.G.charge);
    await p.mouse.up(); await p.waitForFunction(old => WGame.G.bm.ammo.basic === old - 3, ammo);
    assert.deepEqual(errors, []);
    console.log('Gamepad: A shop controls, menu selection, shop tabs, LT sprint, RT ultimate, RB charge guide, mouse/keyboard and optional rumble passed');
  } finally { await browser.close(); }
})().then(() => process.exit(0), e => { console.error(e); process.exit(1); });
