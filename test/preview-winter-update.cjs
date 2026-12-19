// Run with an empty temporary DATA_DIR, test ADMIN_USERNAME/ADMIN_PASSWORD, and PORT=5183.
// The in-process fixture seeds inventory/positions; all actions are sent by the real browser.
const assert = require('node:assert/strict');
const { chromium } = require('/usr/local/lib/node_modules/playwright');
const Game = require('../server/game'), Eco = require('../server/economy'), Combat = require('../server/combat');
const World = require('../public/js/worldgen');
const Profile = require('../server/profile');
const conf = require('../server/config'), create = Game.create;
const defaults = structuredClone(conf.getConfig());
defaults.settings.boss.items.chance.value = 0;
defaults.settings.phase.items.tiebreakSec.value = 0;
defaults.settings.gather.items.lossMaxPct.value = 0;
defaults.settings.vault.items.alarmDelay.value = .5;
conf.saveConfig(defaults, 'QA');
let room;
Game.create = (r, ...args) => { room = r; return create(r, ...args); };
require('../server/index');
const base = `http://127.0.0.1:${process.env.PORT}`;
const post = (path, body) => fetch(`${base}/api/${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then(r => r.json());
const emit = (page, event, data = {}) => page.evaluate(([ev, payload]) => new Promise((resolve, reject) => WGame.G.socket.timeout(5000).emit(ev, payload, (error, result) => error ? reject(error) : resolve(result))), [event, data]);
const phase = (p, name) => p.waitForFunction(name => document.body.dataset.phase === name && WGame.G.my, name);

(async () => {
  const admin = await post('login', { username: process.env.ADMIN_USERNAME, password: process.env.ADMIN_PASSWORD });
  const guest = await post('register', { username: 'WinterQA', password: 'local-test-only-1234' });
  assert.ok(admin.ok && guest.ok, admin.error || guest.error);
  const browser = await chromium.launch({ args: ['--no-sandbox', '--enable-unsafe-swiftshader'] });
  const errors = [];
  try {
    const context = await browser.newContext({ viewport: { width: 1280, height: 760 } });
    await context.addInitScript(t => localStorage.setItem('waristmas_token', t), admin.token);
    const settings = await context.newPage(); await settings.goto(base + '/admin');
    await settings.locator('#s-gather-tackleDropPct').fill('20');
    await settings.locator('#s-notices-ammo').fill('QA: 삽으로 기본탄 보충');
    await settings.locator('#s-notices-ultOn').fill('0');
    await settings.locator('#s-visuals-blue').fill('36');
    await settings.locator('#s-ranking-firstMax').fill('1000');
    await settings.locator('#btn-save').click();
    await settings.getByText(/둘째 상한을 첫 상한보다 높게/).waitFor();
    await settings.locator('#s-ranking-firstMax').fill('100');
    await settings.locator('#btn-save').click();
    await settings.getByText('저장했어요. 다음에 만들어지는 방부터 적용됩니다.', { exact: true }).waitFor();
    await settings.reload(); await settings.locator('#s-gather-tackleDropPct').waitFor();
    assert.equal(await settings.locator('#s-gather-tackleDropPct').inputValue(), '20'); await settings.close();
    const a = await context.newPage(), b = await browser.newPage({ viewport: { width: 559, height: 618 }, hasTouch: true });
    await b.addInitScript(t => localStorage.setItem('waristmas_token', t), guest.token);
    await Promise.all([a, b].map(async p => {
      p.setDefaultTimeout(10000); p.on('pageerror', e => errors.push(e.message));
      await p.goto(base); await p.locator('#btn-start').click(); await p.waitForFunction(() => WGame.G.socket?.connected);
      await p.evaluate(() => { window.qaSounds = []; const play = Sfx.play, siren = Sfx.setSiren; Sfx.play = (name, opt) => { window.qaSounds.push([name, opt]); play(name, opt); }; Sfx.setSiren = on => { window.qaSiren = on; siren(on); }; });
    }));
    const cr = await emit(a, 'room:create', { name: '겨울 전투 QA', mode: 'solo', rounds: 3, gatherSec: 90, battleSec: 75 });
    assert.ok(cr.ok && (await emit(b, 'room:join', { roomId: cr.roomId })).ok);
    await b.locator('#btn-ready').click(); await a.locator('#btn-gamestart').click();
    await Promise.all([phase(a, 'gather'), phase(b, 'gather')]);
    const ida = admin.user.id, idb = guest.user.id, g = room.game, w = g.world;
    const sa = () => g.pos.get(ida), sb = () => g.pos.get(idb);
    let spot;
    for (let i = 0; i < w.ground.length && !spot; i++) {
      const x = i % w.w * 16 + 8, y = Math.floor(i / w.w) * 16 + 10;
      if (![0, 6, 12, 18, 24, 32].every(d => !World.feetBlocked(w, x + d, y) && !World.inWater(w, x + d, y)) || w.bases.some(c => Math.hypot(x / 16 - c.x, y / 16 - c.y) < 12)) continue;
      spot = { x, y };
    }
    assert.ok(spot); assert.equal(room.cfg.gather.tackleDropPct, 20);
    const item = { kind: 'item', id: room.cfg.tables.items[0].id, grade: room.cfg.tables.grades[0].id };
    for (let i = 0; i < 10; i++) Eco.addToBag(Eco.invOf(room, idb), item);
    const collide = async () => {
      Object.assign(sa(), spot, { dir: 3, tackleCd: 0, slide: null }); Object.assign(sb(), { x: spot.x + 15, y: spot.y, downUntil: 0 });
      await a.waitForFunction(([x, y]) => Math.hypot(WGame.G.me.x - x, WGame.G.me.y - y) < 2, [spot.x, spot.y]);
      assert.ok((await emit(a, 'game:act', { name: 'tackle', dx: 1 })).ok);
      await a.locator('#btn-pickup').waitFor();
    };
    await collide(); assert.equal(g.drops[0].items.length, 2);
    await a.keyboard.press('f'); await a.getByText('물건 2개를 주웠어요', { exact: true }).waitFor();
    await collide(); await a.locator('#btn-pickup').click();
    await a.getByText('물건 1개를 주웠어요', { exact: true }).waitFor(); assert.equal(Eco.bagCount(Eco.invOf(room, ida)), 3);
    assert.ok((await emit(a, 'admin:skipPhase')).ok); await phase(a, 'prepare');
    assert.ok(g.phaseEndsAt > Date.now());
    await a.locator('#btn-remind').click(); await b.getByText(/준비완료를 기다려요/).waitFor();
    assert.equal(await a.getByText(/준비완료를 기다려요/).count(), 0);
    await b.locator('#game-chat-input').fill('경기 채팅 확인'); await b.locator('#game-chat-form button').click();
    await a.locator('#game-chat-log').getByText('경기 채팅 확인', { exact: false }).waitFor();
    await b.locator('#game-emotes summary').click(); await b.locator('#emote-options button').first().click();
    await a.waitForFunction(uid => WGame.G.emotes?.[uid]?.emoji === '❤️', idb);
    assert.equal(await b.locator('#emote-options button').count(), 5);
    await b.locator('#btn-prepare-shop').click(); await b.locator('[data-stab=trap]').click();
    await b.locator('.trap-shop-row').first().waitFor();
    assert.ok(await b.locator('.trap-shop-row').evaluateAll(rows => rows.every(r => {
      const label = r.querySelector('.si'), buy = r.querySelector('.pack-buttons');
      return label.clientWidth > 100 && buy.getBoundingClientRect().top >= label.getBoundingClientRect().bottom && buy.scrollWidth <= buy.clientWidth + 1;
    })));
    await b.keyboard.press('e'); await b.locator('#modal-shop').waitFor({ state: 'hidden' });
    await a.waitForFunction(() => WGame.insideHQ() && WGame.nearInfo()?.kind === 'shop');
    await a.locator('#btn-prepare-shop').click(); await a.locator('#modal-shop:not(.hidden)').waitFor(); await a.locator('#shop-sellall:enabled').waitFor(); await a.keyboard.press('Space');
    await a.getByText(/3개를 팔아 .*G를 받았어요/).waitFor(); assert.equal(Eco.bagCount(Eco.invOf(room, ida)), 0);
    await a.keyboard.press('e'); assert.ok((await emit(a, 'admin:skipPhase')).ok); await phase(a, 'battle');
    await a.locator('#btn-battle-shop').click(); assert.equal(await a.locator('#btn-act').isVisible(), false);
    await a.locator('#modal-shop:not(.hidden)').waitFor(); await a.keyboard.press('e'); await a.locator('#modal-shop').waitFor({ state: 'hidden' });
    await a.locator('#hud-snow progress, #hud-snow .sn-bar').first().waitFor();
    await a.locator('#big-banner').waitFor({ state: 'hidden' });
    await a.screenshot({ path: '/tmp/opencode/waristmas-battle-desktop.png' });
    await b.setViewportSize({ width: 844, height: 390 });
    const bounds = await b.evaluate(() => ['.game-chat', '.me-sta', '#hud-snow', '#hud-left', '.hud-top', '#game-chat-form input', '#game-chat-log', '.joystick'].map(sel => document.querySelector(sel).getBoundingClientRect().toJSON()));
    const overlap = (x, y) => x.left < y.right && y.left < x.right && x.top < y.bottom && y.top < x.bottom;
    assert.equal(overlap(bounds[0], bounds[1]), false, 'chat must clear the stamina bar');
    assert.equal(overlap(bounds[0], bounds[7]), false, 'chat must clear the movement joystick');
    assert.equal(overlap(bounds[2], bounds[3]), false, 'snowman health must clear the team panel');
    assert.equal(overlap(bounds[2], bounds[4]), false, 'snowman health must clear the timer');
    assert.ok(bounds[5].bottom < bounds[0].bottom && bounds[6].height >= 30, 'both messages and input must fit in chat');
    await b.screenshot({ path: '/tmp/opencode/waristmas-battle-landscape.png' });
    await b.setViewportSize({ width: 559, height: 618 });
    const own = w.bases.find(c => c.id === 'p' + ida), targetVault = g.lootable['p' + idb];
    const rivalVault = Eco.vaultOf(room, 'p' + idb); rivalVault.gold = 400; rivalVault.growth = { security: 4 };
    Object.assign(sa(), { x: targetVault.x, y: targetVault.y + 16 });
    await a.locator('#hud-snow').getByText('금고 400G', { exact: true }).waitFor();
    const tally = page => page.evaluate(id => WGame.G.scores.find(row => row[0] === id)?.[1], 'p' + ida);
    const seenScore = await tally(a);
    assert.ok((await emit(a, 'game:act', { name: 'loot' })).ok);
    sa().loot.endsAt = 0;
    await a.locator('#cargo-hud').waitFor();
    assert.equal(await tally(a), seenScore, 'picking up loot is not a scored delivery');
    await b.locator('#vault-alert').getByText('금고 털림!', { exact: true }).waitFor();
    assert.equal(await a.locator('#vault-alert').textContent(), '');
    await a.waitForFunction(() => window.qaSiren === true);
    const delivery = sa().cargo.amount;
    Object.assign(sa(), { x: own.x * 16 + 8, y: own.y * 16 + 12 });
    await a.waitForFunction(() => window.qaSiren === false);
    await a.waitForFunction(([id, score]) => WGame.G.scores.find(row => row[0] === id)?.[1] === score,
      ['p' + ida, seenScore + Math.round(room.cfg.score.loot + delivery * room.cfg.score.lootGold)]);
    Object.assign(sa(), spot); const ai = Eco.invOf(room, ida); ai.ammo.basic = 0;
    await a.waitForFunction(() => WGame.G.bm?.ammo?.basic === 0 && !WGame.insideHQ());
    await a.mouse.move(400, 410); await a.mouse.down();
    await a.waitForFunction(() => !WGame.G.charge && qaSounds.some(([n]) => n === 'noAmmo'));
    await a.mouse.up(); await a.getByText('QA: 삽으로 기본탄 보충', { exact: true }).waitFor();
    await a.locator('#btn-act').click(); await a.waitForFunction(() => WGame.G.bm?.ammo?.basic === 5);
    Object.assign(sb(), spot, { hp: Combat.maxHp(room, idb), invulnUntil: 0 });
    const hit = type => g.balls.push({ id: g.ballSeq++, x: sb().x - 1, y: sb().y - 9, dx: 1, dy: 0, type, owner: ida, power: 1, sp: 100, v0: 100, left: 100, range: 100, ult: type === 'ult' });
    hit('frost'); await b.waitForFunction(() => WGame.G.bm?.hp < WGame.G.bm?.max); assert.equal(await b.evaluate(() => WGame.G.bm.frozen), false);
    hit('frost'); await b.waitForFunction(() => document.querySelector('#battle-tint').style.getPropertyValue('--cold') === '0.36');
    await b.screenshot({ path: '/tmp/opencode/winter22-frozen.png' });
    hit('ult'); await b.waitForFunction(() => qaSounds.some(([n]) => n === 'ultHit'));
    sa().ult = room.cfg.combat.ultChargeNeeded; await a.waitForFunction(() => document.querySelector('#btn-ult').classList.contains('ready'));
    assert.equal(await a.getByText(/궁극기가 충전됐어요/).count(), 0);
    sb().hp = 5; await b.waitForFunction(() => Number(document.querySelector('#battle-tint').style.getPropertyValue('--danger-red')) > 0);
    Combat.damage(room, idb, 10, ida, 'basic'); await b.locator('#dead-overlay').waitFor();
    await b.locator('#snow-damage progress').waitFor();
    sb().respawnAt = Date.now(); await b.locator('#dead-overlay').waitFor({ state: 'hidden' });
    assert.ok((await emit(a, 'admin:skipPhase')).ok); await phase(a, 'result');
    await a.locator('#result-team-section').waitFor();
    assert.equal(await a.locator('#result-personal-section').isVisible(), false);
    await a.waitForFunction(() => qaSounds.some(([name]) => name === 'goldCount'));
    await a.locator('.round-team:not(.hidden)').first().waitFor();
    assert.equal(await a.locator('.round-team:not(.hidden)').count(), 1);
    await a.locator('#btn-result-skip').click();
    assert.equal(await a.locator('.round-totals:not(.hidden)').count(), 2);
    const shown = await a.locator('.round-gold strong').allTextContents();
    assert.deepEqual(shown, g.results[0].ranking.map(t => `${t.earned.toLocaleString('ko-KR')}G`));
    await a.screenshot({ path: '/tmp/opencode/winter22-income.png' });
    await a.locator('#btn-result-personal').click(); await b.locator('#btn-result-personal').click();
    await a.locator('#result-personal-section .mvp-card.worst').waitFor();
    assert.equal(await a.locator('#result-team-section').isVisible(), false);
    await a.locator('#btn-result-next').click(); assert.equal(g.phase, 'result');
    await b.locator('#btn-result-next').click(); await phase(a, 'gather'); assert.equal(g.round, 2);
    assert.equal(Eco.statOf(room, ida).support, g.results[0].ranking.find(t => t.id === 'p' + ida).support);
    assert.equal(Profile.get(ida).xp, 0);
    for (const round of [2, 3]) {
      for (const name of ['prepare', 'battle', 'result']) {
        assert.ok((await emit(a, 'admin:skipPhase')).ok); await phase(a, name);
      }
      if (round === 2) {
        await a.locator('#btn-result-personal').click(); await b.locator('#btn-result-personal').click();
        await a.locator('#btn-result-next').click(); await b.locator('#btn-result-next').click();
        await phase(a, 'gather'); assert.equal(g.round, 3);
      }
    }
    await a.locator('#btn-result-personal').click(); assert.ok(await a.locator('#btn-result-next').isEnabled());
    await a.locator('#btn-result-next').click();
    await a.locator('#result-title').getByText('겨울 원정대 시상식', { exact: true }).waitFor().catch(e => { throw new Error(`Final view: ${g.phase}, ${errors.join(', ')}`, { cause: e }); });
    assert.equal(await a.locator('.award-rounds span').count(), 6);
    const xp = g.final.players.find(p => p.uid === ida).score;
    assert.ok(xp > 0); assert.equal(Profile.get(ida).xp, Math.round(xp));
    await a.reload(); await a.locator('#main-xp').getByText(`Lv. ${Profile.get(ida).level}`, { exact: true }).waitFor();
    assert.equal(Profile.get(ida).xp, Math.round(xp));
    assert.deepEqual(errors, []);
    console.log('admin settings persist; tackle, pickups, shop, refill, frost, respawn, team settlement, personal awards and official-match XP verified');
  } finally { await browser.close(); }
})().then(() => process.exit(0), e => { console.error(e); process.exit(1); });
