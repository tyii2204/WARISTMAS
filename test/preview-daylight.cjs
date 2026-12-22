// Use an isolated DATA_DIR and PORT. Simulate an unavailable lighting upload at resize.
const assert = require('node:assert/strict');
const { chromium } = require('/usr/local/lib/node_modules/playwright');
const Rooms = require('../server/rooms');
const Eco = require('../server/economy');
const Profile = require('../server/profile');
const { db } = require('../server/db');
require('../server/index');
const base = `http://127.0.0.1:${process.env.PORT}`;

(async () => {
  const browser = await chromium.launch({ args: ['--no-sandbox', '--enable-unsafe-swiftshader'] });
  try {
    const account = await fetch(`${base}/api/register`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'DaylightQA', password: 'fixture-local-password' }) }).then(r => r.json());
    assert.ok(account.ok);
    const page = await browser.newPage({ viewport: { width: 1000, height: 650 } });
    const errors = [];
    page.on('pageerror', err => errors.push(err.message));
    await page.addInitScript(t => {
      localStorage.setItem('waristmas_token', t);
      const upload = WebGLRenderingContext.prototype.texImage2D;
      WebGLRenderingContext.prototype.texImage2D = function (...args) {
        if (window.breakDaylight && document.body.dataset.screen === 'game') {
          window.daylightFaults = (window.daylightFaults || 0) + 1;
          throw new DOMException('The graphics surface is unavailable', 'InvalidStateError');
        }
        return upload.apply(this, args);
      };
    }, account.token);
    await page.goto(base);
    await page.locator('#btn-tutorial').click();
    await page.waitForFunction(() => WGame.G.projection && WGame.G.shaderActive && !WGame.G.night);
    await page.evaluate(() => { window.breakDaylight = true; });
    await page.setViewportSize({ width: 844, height: 390 });
    await page.waitForFunction(() => window.daylightFaults && WGame.G.shaderActive === false, null, { timeout: 5000 });
    assert.equal(await page.evaluate(() => window.daylightFaults), 1);
    const visible = () => page.evaluate(() => {
      const cv = document.querySelector('#world'), g = WGame.G, { cx, cy, z, ox, oy } = g.projection;
      const px = Math.round((g.me.x - cx) * z + ox), py = Math.round((g.me.y - cy - 10) * z + oy);
      const ctx = cv.getContext('2d');
      const colors = (x, y, w, h) => {
        const data = ctx.getImageData(x, y, w, h).data, seen = new Set();
        for (let i = 0; i < data.length; i += 4) if (data[i + 3]) seen.add(`${data[i]},${data[i + 1]},${data[i + 2]}`);
        return seen.size;
      };
      return colors(20, 20, cv.width - 40, cv.height - 40) > 40 && colors(px - 12, py - 16, 24, 32) > 12;
    });
    assert.ok(await visible());
    await page.setViewportSize({ width: 602, height: 624 });
    await page.waitForFunction(() => document.querySelector('#world').width === 602 && WGame.G.projection);
    assert.ok(await visible());
    const room = [...Rooms.rooms.values()][0];
    assert.ok(room?.tutorial);
    await page.screenshot({ path: '/tmp/opencode/war-daylight-fallback.png' });
    console.log('normal daylight and visible terrain/character after a graphics failure and two resizes verified');

    const user = { ...account.user, isAdmin: true };
    const emit = (event, payload = {}) => page.evaluate(([e, data]) => new Promise(resolve => WGame.G.socket.emit(e, data, resolve)), [event, payload]);
    assert.ok((await emit('room:leave')).ok);
    const created = await emit('room:create', { name: 'Solo QA', mode: 'solo' });
    assert.ok(created.ok);
    const solo = Rooms.rooms.get(created.roomId);
    solo.settings.rounds = 1;
    solo.cfg.room.startCountdownSec = 0;
    solo.cfg.vault.lootWindowSec = 0;
    assert.ok(Rooms.start(user).ok);
    await page.waitForFunction(() => document.body.dataset.phase === 'gather');
    for (const phase of ['prepare', 'battle']) {
      assert.ok(Rooms.adminSkipPhase(user).ok);
      assert.equal(solo.game.phase, phase);
    }
    Eco.addStat(solo, user.id, 'dmg', 749);
    assert.ok(Rooms.adminSkipPhase(user).ok);
    assert.equal(solo.game.phase, 'result');
    await page.locator('.round-score').getByText('749점', { exact: true }).waitFor();
    await page.locator('.round-victory strong').getByText('0', { exact: true }).waitFor();
    await page.screenshot({ path: '/tmp/opencode/war-solo-score.png' });
    const [hudBottom, cardTop] = await page.evaluate(() => [document.querySelector('#hud-top').getBoundingClientRect().bottom, document.querySelector('.result-card').getBoundingClientRect().top]);
    assert.ok(hudBottom <= cardTop, `HUD ends at ${hudBottom} but the score card starts at ${cardTop}`);
    await page.locator('#btn-result-next').click();
    await page.getByText('겨울 원정대 시상식', { exact: true }).waitFor();
    assert.equal(Profile.leaderboard(0, 5, 'solo').rows[0].score, 749);
    Profile.award('fixture-team', [{ uid: user.id, score: 900 }], 'team');
    Profile.award('fixture-capture', [{ uid: user.id, score: 151 }], 'capture');
    db.prepare('INSERT INTO ranking_stats VALUES (?,?,?)').run(user.id, 2000, 2);
    assert.ok((await emit('room:leave')).ok);
    await page.reload();
    await page.locator('#rank-summary').getByText('600점', { exact: true }).waitFor();
    await page.locator('#rank-summary').getByText('3경기').waitFor();
    const pick = (parent, name) => page.locator(parent).getByRole('button', { name, exact: true }).click();
    const labels = ['세 모드 평균', '팀전', '쟁탈전', '개인전'];
    assert.deepEqual(await page.locator('#main-rank .rank-modes button').allTextContents(), labels);
    await page.locator('#btn-ranking').click();
    await page.locator('#rank-full').getByText('600점', { exact: true }).waitFor();
    assert.deepEqual(await page.locator('#ranking-dialog .rank-modes button').allTextContents(), labels);
    assert.equal(await page.locator('#ranking-dialog').getByRole('button', { name: '세 모드 평균', pressed: true }).count(), 1);
    await page.getByRole('button', { name: '순위 닫기' }).click();
    await pick('#main-rank', '팀전');
    await page.locator('#rank-summary').getByText('900점', { exact: true }).waitFor();
    await page.locator('#btn-ranking').click();
    await page.locator('#rank-full').getByText('900점', { exact: true }).waitFor();
    await pick('#ranking-dialog', '쟁탈전');
    await page.locator('#rank-full').getByText('151점', { exact: true }).waitFor();
    await pick('#ranking-dialog', '개인전');
    await page.locator('#rank-full').getByText('749점', { exact: true }).waitFor();
    await pick('#ranking-dialog', '세 모드 평균');
    await page.locator('#rank-full').getByText('600점', { exact: true }).waitFor();
    await page.screenshot({ path: '/tmp/opencode/war-combined-ranking.png' });
    assert.deepEqual(errors, []);
    console.log('solo settlement and the combined and three mode leaderboards verified');
  } finally { await browser.close(); }
})().then(() => process.exit(0), err => { console.error(err); process.exit(1); });
