// Isolated browser check. Set a temporary DATA_DIR and PORT before running.
const assert = require('node:assert/strict');
const { chromium } = require('/usr/local/lib/node_modules/playwright');
const Rooms = require('../server/rooms'), Eco = require('../server/economy'), Combat = require('../server/combat');
const World = require('../public/js/worldgen');
const { setTimeout: delay } = require('node:timers/promises');
require('../server/index');
const base = `http://127.0.0.1:${process.env.PORT}`;
const emit = (p, event, payload = {}) => p.evaluate(([e, data]) => new Promise((resolve, reject) => WGame.G.socket.timeout(5000).emit(e, data, (err, result) => err ? reject(err) : resolve(result))), [event, payload]);

(async () => {
  const browser = await chromium.launch({ args: ['--no-sandbox', '--disable-background-timer-throttling', '--disable-renderer-backgrounding'] });
  const errors = [];
  try {
    const accounts = [];
    for (const name of ['VaultLead', 'VaultMate', 'VaultAway']) {
      const a = await fetch(base + '/api/register', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: name, password: 'fixture-password' }) }).then(r => r.json());
      assert.ok(a.ok); accounts.push(a);
    }
    const [host, mate, enemy] = await Promise.all(accounts.map(async (a, i) => {
      const p = await browser.newPage(i === 1 ? { viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true } : { viewport: { width: 1280, height: 800 } });
      p.setDefaultTimeout(7000); p.on('pageerror', e => errors.push(e.message));
      await p.addInitScript(t => localStorage.setItem('waristmas_token', t), a.token);
      await p.goto(base); await p.locator('#btn-start').click(); await p.waitForFunction(() => WGame.G.socket?.connected);
      return p;
    }));
    const [a, b, c] = accounts.map(a => a.user.id);
    const cr = await emit(host, 'room:create', { name: 'Vault QA', mode: 'team', teamCount: 2, teamSize: 2, rounds: 2, gatherSec: 90 });
    assert.ok(cr.ok);
    for (const p of [mate, enemy]) assert.ok((await emit(p, 'room:join', { roomId: cr.roomId })).ok);
    const room = Rooms.rooms.get(cr.roomId), own = room.players.get(a).team, other = room.players.get(c).team === own ? room.players.get(b).team : room.players.get(c).team;
    assert.notEqual(other, own);
    // Ensure both browsers with the shared vault are on the same team.
    if (room.players.get(c).team === own) assert.ok(Rooms.switchTeam(accounts[2].user, other).ok);
    if (room.players.get(b).team !== own) assert.ok(Rooms.switchTeam(accounts[1].user, own).ok);
    for (const p of [mate, enemy]) assert.ok((await emit(p, 'room:ready', { ready: true })).ok);
    room.cfg.room.startCountdownSec = 0; room.cfg.room.teamMinPerTeam = 1; room.cfg.boss.chance = 0; room.cfg.phase.tiebreakSec = 0;
    const started = await emit(host, 'room:start'); assert.ok(started.ok, started.error);
    await host.waitForFunction(() => document.body.dataset.phase === 'gather');
    const qa = { ...accounts[0].user, isAdmin: true };
    const g = room.game, first = Eco.invOf(room, a), second = Eco.invOf(room, b), v = Eco.vaultOf(room, own);
    first.gold = 1427; second.gold = 0; v.gold = 1350;
    assert.ok(Rooms.adminSkipPhase(qa).ok);
    const vaultTab = p => p.locator('[data-stab=vault]');
    const open = async (p, phase, touch = false) => {
      await p.waitForFunction(ph => document.body.dataset.phase === ph, phase);
      const shop = p.locator(phase === 'battle' ? '#btn-battle-shop' : '#btn-prepare-shop');
      if (touch) { await shop.tap(); await vaultTab(p).tap(); } else { await shop.click(); await vaultTab(p).click(); }
    };
    await Promise.all([open(host, 'prepare'), open(mate, 'prepare', true)]);
    const pile = (p, key, i) => p.locator(`[data-pile=${key}][data-value="${i}"]`);
    const transfer = (p, key, all = false) => p.locator(`[data-transfer=${key}]${all ? '[data-all]' : ':not([data-all])'}`);
    const total = (p, key) => p.locator(`[data-vault-total=${key}]`);
    await pile(host, 'wd', 2).click(); await pile(host, 'wd', 0).click(); await pile(host, 'wd', 0).click();
    await pile(host, 'dep', 1).click();
    assert.equal(await total(host, 'wd').textContent(), '1,200G');
    assert.equal(await total(host, 'dep').textContent(), '500G');
    assert.equal(await pile(host, 'wd', 0).locator('.vault-picked').textContent(), '×2');
    await host.locator('[data-vault-reset]').click();
    assert.equal(await total(host, 'wd').textContent(), '0G'); assert.equal(await total(host, 'dep').textContent(), '0G');
    assert.equal(first.gold, 1427); assert.equal(v.gold, 1350);
    await pile(host, 'dep', 1).click(); await transfer(host, 'dep').click();
    await mate.waitForFunction(() => document.querySelector('.vault-safe strong')?.textContent === '1,850G');
    assert.equal(first.gold, 927); assert.equal(v.gold, 1850);
    await pile(mate, 'wd', 2).tap();
    await pile(host, 'wd', 2).click(); await transfer(host, 'wd').click();
    await mate.getByRole('status').filter({ hasText: '잔액이 달라졌어요' }).waitFor();
    assert.equal(await total(mate, 'wd').textContent(), '0G');
    assert.equal(v.gold, 850); assert.equal(second.gold, 0);
    await mate.screenshot({ path: '/tmp/opencode/waristmas-vault-touch.png' });
    await host.screenshot({ path: '/tmp/opencode/waristmas-vault-desktop.png' });
    const wd = { name: 'withdraw', amount: 800 };
    const race = await Promise.all([emit(host, 'game:act', wd), emit(mate, 'game:act', wd)]);
    assert.equal(race.filter(r => r.ok).length, 1); assert.equal(v.gold, 50);
    assert.match(race.find(r => !r.ok).error, /잔액이 줄었어요/);
    await transfer(mate, 'wd', true).tap();
    await mate.waitForFunction(() => document.querySelector('.vault-safe strong')?.textContent === '0G');
    assert.equal(v.gold, 0);
    await host.locator('[data-stab=ammo]').click();
    const cost = room.cfg.tables.snowballs.find(row => row.id === 'basic').price, amount = first.gold, shots = first.ammo.basic;
    await host.locator('[data-buy=basic][data-max]').click();
    await host.waitForFunction(x => document.querySelector('#shop-gold').textContent === String(x), amount % cost);
    assert.equal(first.ammo.basic, shots + Math.floor(amount / cost) * 10);
    assert.ok(Rooms.adminSkipPhase(qa).ok);
    for (const p of [host, mate]) { if (await p.locator('#modal-shop:not(.hidden)').count()) await p.locator('#modal-shop [data-close]').click(); }
    await open(mate, 'battle', true);
    await transfer(mate, 'dep', true).tap();
    await mate.waitForFunction(() => document.querySelector('.vault-pocket strong')?.textContent === '0G');
    await mate.locator('#modal-shop [data-close]').tap();

    // Real loot action as the enemy, then simulate a fatal hit at a clear floor tile.
    const l = g.lootable[own], carrier = g.pos.get(c), picker = g.pos.get(b), gold = v.gold;
    assert.ok(gold >= 50);
    Object.assign(carrier, { x: l.x, y: l.y + 11 });
    assert.ok((await emit(enemy, 'game:act', { name: 'loot' })).ok);
    carrier.loot.endsAt = 0; Combat.tick(room, 0);
    const stolen = carrier.cargo.taken;
    assert.equal(v.gold, gold - stolen); assert.ok(stolen > 0);
    const away = [4, 5, 6, 7, 8].map(n => ({ x: l.base.x * 16 + 8, y: (l.base.y + n) * 16 + 10 })).find(({ x, y }) => !World.feetBlocked(g.world, x, y) && !World.inWater(g.world, x, y));
    assert.ok(away);
    Object.assign(carrier, away); Combat.kill(room, c, a, 'basic');
    const ground = g.drops.find(d => d.recovery); assert.ok(ground);
    Object.assign(picker, away);
    const picked = await emit(mate, 'game:act', { name: 'pickup', id: ground.id });
    assert.equal(picked.recovered, stolen);
    assert.equal((await emit(mate, 'game:act', { name: 'pickup', id: ground.id })).ok, false);
    assert.equal(v.gold, gold - stolen);
    Object.assign(picker, { x: l.x, y: l.y + 11 }); Combat.tick(room, 0);
    assert.equal(v.gold, gold); assert.equal(picker.cargo, null);
    assert.equal(Eco.statOf(room, b).loot, 0); assert.equal(Eco.statOf(room, c).loot, 0);

    g.snowmen[other] = g.snowmen[own] - 1;
    assert.ok(Rooms.adminSkipPhase(qa).ok);
    assert.equal(g.phase, 'result');
    assert.ok(g.phaseEndsAt - Date.now() >= 9800);
    await host.waitForFunction(() => document.querySelector('#result-wait').textContent.includes('자동 시작'));
    await delay(300); assert.equal(g.round, 1);
    await host.waitForFunction(() => document.body.dataset.phase === 'gather', null, { timeout: 12000 });
    assert.equal(g.round, 2);
    assert.deepEqual(errors, []);
    console.log('desktop/touch vault, exact/max transfers and buying, simultaneous withdrawal, loot recovery and timed next round verified');
  } finally { await browser.close(); }
})().then(() => process.exit(0), e => { console.error(e); process.exit(1); });
