// Run with isolated DATA_DIR, PORT, ADMIN_USERNAME, and ADMIN_PASSWORD.
const assert = require('node:assert/strict');
const { chromium } = require('/usr/local/lib/node_modules/playwright');
const Rooms = require('../server/rooms'), Eco = require('../server/economy'), Combat = require('../server/combat');
const Game = require('../server/game');
const Profile = require('../server/profile'), { db } = require('../server/db');
require('../server/index');
const base = `http://127.0.0.1:${process.env.PORT}`;
const emit = (p, event, payload = {}) => p.evaluate(([e, data]) => new Promise((resolve, reject) => WGame.G.socket.timeout(5000).emit(e, data, (err, result) => err ? reject(err) : resolve(result))), [event, payload]);

(async () => {
  const browser = await chromium.launch({ args: ['--no-sandbox', '--disable-background-timer-throttling', '--disable-renderer-backgrounding'] });
  const errors = [];
  try {
    const names = ['FollowLead', 'FollowOne', 'FollowTwo', 'FollowRival', 'FollowWatch'];
    const accounts = [];
    for (const username of names) {
      const account = await fetch(base + '/api/register', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username, password: 'local-fixture-only' }) }).then(r => r.json());
      assert.ok(account.ok, account.error); accounts.push(account);
    }
    const pages = [];
    for (const [i, { token }] of accounts.entries()) {
      const p = await browser.newPage(i === 4 ? { viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true } : { viewport: { width: 1280, height: 760 } });
      p.setDefaultTimeout(10000); p.on('pageerror', e => errors.push(e.message));
      await p.addInitScript(t => localStorage.setItem('waristmas_token', t), token);
      await p.goto(base); await p.locator('#btn-start').click(); await p.waitForFunction(() => WGame.G.socket?.connected);
      pages.push(p);
    }
    const [lead, one, two, rival, watch] = pages, [a, b, c, d] = accounts.map(x => x.user.id);
    const { ok, roomId } = await emit(lead, 'room:create', { name: '관전 시험', mode: 'team', teamCount: 2, teamSize: 3, rounds: 2 });
    assert.ok(ok);
    for (const p of [one, two, rival]) assert.ok((await emit(p, 'room:join', { roomId })).ok);
    const room = Rooms.rooms.get(roomId), home = room.players.get(a).team, away = [...room.players.values()].find(p => p.team !== home).team;
    for (const [i, target] of [[3, away], [1, home], [2, home]]) {
      if (room.players.get(accounts[i].user.id).team !== target) assert.ok(Rooms.switchTeam(accounts[i].user, target).ok);
    }
    Object.assign(room.cfg.room, { startCountdownSec: 0, teamMinPerTeam: 1 });
    room.settings.rounds = 2;
    Object.assign(room.cfg.snowman, { meltTotalPct: 0, deathMeltPct: 0 });
    room.cfg.score.damage = 0;
    room.cfg.player.respawnSec = 45;
    room.cfg.boss.chance = 0; room.cfg.phase.tiebreakSec = 0;
    for (const p of [one, two, rival]) assert.ok((await emit(p, 'room:ready', { ready: true })).ok);
    assert.ok((await emit(lead, 'room:start')).ok);
    const qa = { ...accounts[0].user, isAdmin: true }, g = room.game;
    assert.ok(Rooms.adminSkipPhase(qa).ok);
    Eco.invOf(room, a).gold = 999;
    Game.sendMe(room, a);
    await lead.locator('#btn-prepare-shop').click();
    await lead.locator('[data-stab=upgrade]').click();
    await lead.locator('[data-upgrade=stamina]:not([data-from-vault])').click();
    await lead.waitForFunction(max => WGame.G.my?.stMax === max, room.cfg.stamina.max + room.cfg.growth.stamina);
    await lead.keyboard.press('e'); await lead.locator('#modal-shop').waitFor({ state: 'hidden' });
    assert.ok(Rooms.adminSkipPhase(qa).ok);
    assert.ok((await emit(watch, 'room:spectate', { roomId })).ok);
    await Promise.all(pages.map(p => p.waitForFunction(() => document.body.dataset.phase === 'battle' && WGame.G.world)));
    const homeBase = g.world.bases.find(x => x.id === home), vault = Eco.vaultOf(room, home);
    assert.ok(Combat.spawnBoss(room, 'santa').ok);
    const banner = lead.locator('#big-banner.boss-spawn');
    await banner.waitFor();
    assert.equal(await banner.evaluate(el => getComputedStyle(el).backgroundColor), 'rgba(40, 24, 12, 0.32)');
    g.boss = g.bossMove = null;
    Object.assign(g.pos.get(a), { x: homeBase.x * 16 + 8, y: homeBase.y * 16 + 12 });
    Object.assign(vault, { gold: 1500, growth: { security: 2 } }); Game.sendMe(room, a);
    await lead.locator('#btn-battle-shop').click(); await lead.locator('[data-stab=vault]').click();
    assert.equal(await lead.locator('#shop-vault-gold').textContent(), '1,500G');
    await lead.locator('[data-hire="1"]').click();
    await lead.getByText('금고지기 · 1등급', { exact: true }).waitFor(); assert.equal(vault.gold, 1280);
    vault.growth.security = 10; Game.sendMe(room, a);
    await lead.locator('[data-hire="2"]').click();
    await lead.getByText('정예 금고지기 · 2등급', { exact: true }).waitFor(); assert.equal(vault.gold, 680);
    assert.equal(await lead.locator('#shop-vault-gold').textContent(), '680G');
    await lead.keyboard.press('e'); await lead.locator('#modal-shop').waitFor({ state: 'hidden' });
    vault.growth.security = 0;
    const follow = (p, username) => p.locator('#spectate-name').getByText(username, { exact: true }).waitFor();
    await watch.locator('#spectate-map').tap(); await follow(watch, '전체 맵 관전');
    assert.equal(await watch.locator('#spectate-map').getAttribute('aria-pressed'), 'true');
    await watch.screenshot({ path: '/tmp/opencode/war-match-watch-mobile.png' });
    await watch.locator('#spectate-next').tap(); await watch.locator('#spectate-map[aria-pressed=false]').waitFor();
    const kill = uid => { const s = g.pos.get(uid); s.invulnUntil = 0; assert.ok(Combat.damage(room, uid, s.hp + 10, d, 'basic')); };
    kill(a); await follow(lead, names[1]);
    await lead.locator('#dead-overlay').waitFor(); await lead.locator('#btn-battle-shop').waitFor();
    const center = await lead.locator('#dead-overlay').boundingBox(), shop = await lead.locator('#btn-battle-shop').boundingBox();
    assert.ok(center && shop && Math.abs(shop.x + shop.width / 2 - 640) < 2, JSON.stringify({ center, shop }));
    const controls = await lead.locator('#spectate-controls').boundingBox();
    assert.ok(shop.y > center.height / 2 && shop.y + shop.height < controls.y);
    await lead.locator('#btn-battle-shop').click(); await lead.locator('#modal-shop').waitFor();
    await lead.keyboard.press('e'); await lead.locator('#modal-shop').waitFor({ state: 'hidden' });
    assert.equal(await lead.locator('#spectate-map').isVisible(), false);
    await lead.locator('#spectate-next').click(); await follow(lead, names[2]);
    kill(c); await follow(lead, names[1]);
    kill(b); await follow(lead, '우리 기지');
    assert.ok(await lead.locator('#spectate-next').isDisabled());
    g.pos.get(a).respawnAt = Date.now();
    await lead.locator('#spectate-controls').waitFor({ state: 'hidden' });
    await lead.locator('#dead-overlay').waitFor({ state: 'hidden' });
    g.snowmen[home] = 0; await lead.locator('#last-life').waitFor();
    Eco.vaultOf(room, home).gold = 1800;
    kill(a); await follow(lead, names[3]);
    assert.equal(await lead.locator('#dead-overlay').isVisible(), false);
    assert.equal(await lead.locator('#btn-battle-shop').isVisible(), false);
    assert.ok(g.lootWindow && g.phaseEndsAt - Date.now() > 28500 && g.phaseEndsAt - Date.now() <= 30000);
    assert.equal(Eco.statOf(room, d).finalKills, 1);
    const target = g.lootable[home];
    Object.assign(g.pos.get(d), { x: target.x, y: target.y + 8 });
    await rival.locator('#btn-act').getByText('금고 털기', { exact: true }).waitFor();
    assert.ok((await emit(rival, 'game:act', { name: 'loot' })).ok);
    await rival.waitForFunction(() => WGame.G.bm?.loot && !('limit' in WGame.G.bm.loot));
    g.pos.get(d).loot.endsAt = 0;
    await rival.locator('#raid-vault').waitFor();
    await rival.locator('[data-pile=raid][data-value="0"]').click();
    await rival.locator('[data-raid-take]').click();
    await rival.locator('#cargo-hud').waitFor();
    assert.equal(Eco.statOf(room, d).loot, 0);
    const ownBase = g.world.bases.find(x => x.id === away);
    Object.assign(g.pos.get(d), { x: ownBase.x * 16 + 8, y: ownBase.y * 16 + 12 });
    await rival.locator('#cargo-hud').waitFor({ state: 'hidden' });
    assert.equal(Eco.statOf(room, d).loot, 100);
    await lead.screenshot({ path: '/tmp/opencode/war-match-out-desktop.png' });
    await watch.emulateMedia({ reducedMotion: 'reduce' });
    g.points[away] = 7;
    Eco.addStat(room, d, 'sold', 60000);
    assert.ok(Rooms.adminSkipPhase(qa).ok);
    await watch.locator('.round-team:not(.hidden)').first().waitFor();
    assert.equal(await watch.locator('[data-line=damage]').count(), 0);
    assert.ok((await watch.locator('[data-line=kill] dd').allTextContents()).includes('0'));
    assert.equal(await watch.locator('#score-finale').isVisible(), false);
    const ranks = g.results[0].ranking;
    assert.equal(g.results[0].victoryStep, 1000);
    const pts = ranks.find(r => r.id === away).pts, format = n => n.toLocaleString('ko-KR');
    await watch.getByText(`${format(pts * 1000)}~${format((pts + 1) * 1000 - 1)}점 → ${pts}승점`, { exact: true }).waitFor();
    assert.equal(ranks.find(r => r.id === home).breakdown.melt, -room.cfg.score.meltPenalty);
    assert.equal(ranks.find(r => r.id === away).breakdown.finalKill, room.cfg.score.finalKill);
    assert.equal(await lead.locator('#result-personal-section').isVisible(), false);
    await lead.locator('.result-team-members').filter({ hasText: 'FollowLead' }).waitFor();
    const memberText = await lead.locator('.result-team-members').filter({ hasText: 'FollowLead' }).textContent();
    for (const member of names.slice(0, 3)) assert.ok(memberText.includes(member));
    await lead.locator('#score-finale').waitFor();
    const scores = lead.locator('#score-finale strong');
    assert.deepEqual(await scores.allTextContents(), g.world.bases.map(side => { const r = ranks.find(r => r.id === side.id); return String(r.total - r.pts); }));
    await lead.locator('#score-finale.score-landed').waitFor({ state: 'attached' });
    assert.deepEqual(await scores.allTextContents(), g.world.bases.map(side => String(ranks.find(r => r.id === side.id).total)));
    await watch.screenshot({ path: '/tmp/opencode/war-match-result-mobile.png' });
    await lead.waitForFunction(() => document.body.dataset.phase === 'gather', null, { timeout: 12500 });
    assert.equal(g.round, 2);
    for (const name of ['prepare', 'battle', 'result']) {
      assert.ok(Rooms.adminSkipPhase(qa).ok); assert.equal(g.phase, name);
    }
    await lead.locator('#btn-result-next').click();
    await lead.locator('#result-personal-section .mvp-card.mvp').waitFor();
    assert.equal(await lead.locator('#result-teams .rt-meta').getByText(/공격 피해 점수/).count(), 0);

    const admin = await fetch(base + '/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: process.env.ADMIN_USERNAME, password: process.env.ADMIN_PASSWORD }) }).then(r => r.json());
    assert.ok(admin.ok, admin.error);
    const settings = await browser.newPage();
    settings.on('pageerror', e => errors.push(e.message));
    await settings.addInitScript(t => localStorage.setItem('waristmas_token', t), admin.token);
    await settings.goto(base + '/admin');
    const group = name => settings.locator('#settings-tabs').getByRole('button', { name, exact: true }).click();
    await group('전투'); await settings.locator('#s-combat-chargeSec').waitFor();
    await group('점수·랭킹'); assert.equal(await settings.locator('#s-combat-chargeSec').isVisible(), false);
    for (const [score, points] of [[999, 0], [1000, 1], [2000, 2]]) {
      await settings.locator('#rank-score').fill(String(score));
      await settings.locator('#rank-result').getByText(`${points} 승점`, { exact: true }).waitFor();
    }
    await settings.locator('#rank-trial-mode').selectOption('250');
    for (const [score, points] of [[249, 0], [250, 1], [499, 1], [500, 2]]) {
      await settings.locator('#rank-score').fill(String(score));
      await settings.locator('#rank-result').getByText(`${points} 승점`, { exact: true }).waitFor();
    }
    await settings.screenshot({ path: '/tmp/opencode/war-match-admin.png' });
    const before = Profile.rankingStatus(), profile = Profile.get(d), reset = settings.locator('#reset-ranking');
    assert.equal(before.count, 4);
    const denied = await fetch(`${base}/api/admin/ranking/reset`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${accounts[3].token}` }, body: JSON.stringify({ ...before, confirmed: true }) });
    assert.equal((await denied.json()).ok, false);
    let message;
    settings.once('dialog', async d => { message = d.message(); await d.dismiss(); });
    await reset.click(); await settings.waitForFunction(() => !document.querySelector('#reset-ranking').disabled);
    assert.match(message, /4개/); assert.deepEqual(Profile.rankingStatus(), before);
    settings.once('dialog', d => d.accept());
    await reset.click(); await settings.getByText(/랭킹을 초기화했어요/).waitFor();
    assert.deepEqual(Profile.rankingStatus(), { season: before.season + 1, count: 0 });
    assert.equal(db.prepare('SELECT count(*) AS n FROM ranking_mode_archive WHERE season = ?').get(before.season).n, before.count);
    assert.deepEqual(Profile.get(d), profile);
    assert.deepEqual(errors, []);
    console.log('spectating, respawn shop, final loot and delivery, round and final results, reduced motion and ranking reset verified');
  } finally { await browser.close(); }
})().then(() => process.exit(0), e => { console.error(e); process.exit(1); });
