// Interactive smoke check against a preview with a configured administrator.
// Run with PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers node test/preview-match.js.
const { chromium } = require('/usr/local/lib/node_modules/playwright');
const assert = require('node:assert/strict');
const base = process.env.QA_BASE || 'http://localhost:5173';
const post = (path, body) => fetch(`${base}/api/${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then(x => x.json());
const emit = (page, ev, data = {}) => page.evaluate(({ ev, data }) => new Promise((resolve, reject) => WGame.G.socket.timeout(5000).emit(ev, data, (e, r) => e ? reject(e) : resolve(r))), { ev, data });

(async () => {
  const admin = await post('login', { username: process.env.ADMIN_USERNAME, password: process.env.ADMIN_PASSWORD });
  const guestCredentials = { username: 'QA' + Date.now().toString(36), password: 'test-only-' + Date.now() };
  const guest = await post('register', guestCredentials);
  assert.ok(admin.ok && admin.user.isAdmin && guest.ok, 'test accounts');
  const browser = await chromium.launch({ args: ['--no-sandbox', '--disable-gpu', '--disable-background-timer-throttling', '--disable-renderer-backgrounding'] });
  try {
    const errors = [], context = await browser.newContext({ viewport: { width: 1280, height: 760 } });
    const main = await context.newPage();
    const mobile = await browser.newPage({ viewport: { width: 1024, height: 768 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
    await Promise.all([[main, admin], [mobile, null]].map(async ([p, u]) => {
      p.setDefaultTimeout(10000);
      p.on('pageerror', e => { if (!errors.includes(e.message)) { errors.push(e.message); console.error(e.stack); } });
      if (u) await p.addInitScript(t => localStorage.setItem('waristmas_token', t), u.token);
      await p.goto(base);
      const credits = p.locator('#btn-feedback + .main-credits');
      await credits.waitFor(); assert.match(await credits.textContent(), /^by\s+정현준, 이성민, 김하진$/);
    }));
    const visible = (page, text) => page.getByText(text, { exact: true }).waitFor({ timeout: 6000 });
    await mobile.getByRole('button', { name: '피드백/소감 보내기' }).click();
    await mobile.locator('#auth-username').fill(guestCredentials.username);
    await mobile.locator('#auth-password').fill(guestCredentials.password);
    await mobile.locator('#auth-submit').click();
    const sample = '자동 점검 ' + Date.now();
    await mobile.locator('#feedback-message').fill(sample);
    await mobile.route('**/api/feedback', route => route.fulfill({ status: 500, json: { ok: false, error: '테스트 실패' } }), { times: 1 });
    await mobile.getByRole('button', { name: '보내기', exact: true }).click();
    await visible(mobile, '테스트 실패'); assert.equal(await mobile.locator('#feedback-message').inputValue(), sample);
    await mobile.getByRole('button', { name: '보내기', exact: true }).click(); await visible(mobile, '소감을 보냈어요. 고마워요!');
    const denied = await fetch(base + '/api/admin/feedback', { headers: { authorization: 'Bearer ' + guest.token } }); assert.equal(denied.status, 403);
    const adminPage = await context.newPage(); await adminPage.goto(base + '/admin');
    await adminPage.locator('#s-visuals-depth').waitFor(); await adminPage.locator('#s-phase-battleIntro').waitFor();
    for (let i = 0; i < 2; i++) {
      await adminPage.getByRole('button', { name: '피드백', exact: true }).click(); await visible(adminPage, sample);
      if (!i) await adminPage.reload();
    }
    await adminPage.close();
    console.log('feedback: failed draft kept, saved, admin-only, survives reload');
    await mobile.locator('#btn-avatar').click();
    assert.ok((await mobile.locator('#avatar-preview').boundingBox()).height >= 200);
    await mobile.locator('#avatar-turn').click(); await mobile.screenshot({ path: '/tmp/opencode/winter11-avatar.png' });
    await mobile.locator('#avatar-close').click();
    await Promise.all([main, mobile].map(async p => {
      await p.locator('#btn-start').click(); await p.locator('#screen-rooms.active').waitFor();
      await p.waitForFunction(() => window.WGame?.G.socket?.connected);
    }));
    const cr = await emit(main, 'room:create', { name: 'QA 눈싸움', mode: 'team', teamCount: 2, teamSize: 1, gatherSec: 90, battleSec: 30 }); assert.ok(cr.ok);
    try {
      assert.ok((await emit(mobile, 'room:join', { roomId: cr.roomId })).ok);
      await main.locator('#lobby-teams select').first().selectOption('mint');
      await mobile.waitForFunction(() => [...document.querySelectorAll('.team-box')].some(el => el.style.getPropertyValue('--tc') === '#36c7b5'));
      assert.equal((await emit(mobile, 'room:color', { team: 'yellow', color: 'orange' })).ok, false);
      await mobile.locator('#btn-ready').click(); await main.waitForFunction(() => document.querySelector('#lobby-hint').textContent.includes('1/1'));
      await main.locator('#btn-gamestart').click();
      await Promise.all([main, mobile].map(p => p.locator('#screen-game.active').waitFor({ timeout: 20000 })));
      assert.equal((await emit(mobile, 'admin:game', { action: 'gold' })).ok, false);
      await main.locator('#btn-game-admin').click();
      const installDummy = main.getByRole('button', { name: '내 위치에 더미 설치' });
      await installDummy.waitFor(); assert.ok(await installDummy.isDisabled());
      await main.locator('#btn-admin-skip').click();
      await main.waitForFunction(() => document.body.dataset.phase === 'prepare' && WGame.G.me, null, { polling: 100 });
      await main.keyboard.press('e'); await main.locator('#modal-shop:not(.hidden)').waitFor({ timeout: 6000 });
      await main.getByRole('button', { name: '캐릭터 강화', exact: true }).click(); await visible(main, '가방 용량 · 1단계');
      await main.keyboard.press('e'); await main.locator('#modal-shop').waitFor({ state: 'hidden' });
      await main.locator('#btn-game-admin').click(); await main.locator('#btn-admin-gold').click(); await main.waitForFunction(() => document.querySelector('#hud-gold b').textContent === '∞'); await main.locator('#btn-close-game-admin').click();
      await main.keyboard.press('e'); await main.locator('#modal-shop:not(.hidden)').waitFor({ timeout: 6000 });
      await main.locator('#shop-body [data-upgrade=move]').click(); await visible(main, '이동 속도 · 2단계');
      await main.getByRole('button', { name: '눈덩이', exact: true }).click();
      const buy = main.locator('#shop-body [data-buy="basic"][data-ten]'); assert.match(await buy.textContent(), /\+10개/); await buy.click(); await visible(main, '· 40개 있음');
      await main.getByRole('button', { name: '동전 뽑기', exact: true }).click(); await main.locator('#shop-body [data-add-money="500"]').click();
      assert.equal(await main.locator('#flip-stake').textContent(), process.env.QA_SEEDED ? '500G' : '0G');
      assert.equal(await main.locator('#shop-body input').count(), 0);
      await main.getByRole('button', { name: '금고', exact: true }).click(); await main.locator('.vault-meta').waitFor();
      if (process.env.QA_SEEDED) {
        await main.locator('[data-pile=dep][data-value="0"]').click(); await main.locator('[data-transfer=dep]:not([data-all])').click();
        await main.waitForFunction(() => document.querySelector('.vault-safe strong').textContent === '100G');
        await main.locator('[data-transfer=dep][data-all]').click();
        await main.waitForFunction(() => document.querySelector('.vault-safe strong').textContent === '800G');
      }
      await main.screenshot({ path: '/tmp/opencode/winter11-shop.png' }); await main.keyboard.press('e');
      if (process.env.QA_SEEDED) {
        await main.locator('#btn-game-admin').click(); await main.locator('#btn-admin-gold').click();
        await main.waitForFunction(() => document.querySelector('#hud-gold b').textContent === '0'); await main.locator('#btn-close-game-admin').click();
      }
      await mobile.locator('#btn-prepare-ready').click(); await main.waitForFunction(() => document.querySelector('#prepare-status').textContent.includes('1/2'));
      await main.locator('#btn-prepare-ready').click(); await main.waitForFunction(() => document.body.dataset.phase === 'battle');
      await main.locator('#btn-battle-shop').waitFor(); assert.equal(await main.locator('#btn-act').isVisible(), false);
      await main.locator('#btn-battle-shop').click(); await main.locator('#modal-shop:not(.hidden)').waitFor();
      assert.deepEqual(await main.locator('#shop-tabs button:visible').allTextContents(), ['눈덩이', '금고']);
      if (process.env.QA_SEEDED) assert.ok(await main.locator('[data-buy="basic"][data-ten]').isDisabled());
      await main.getByRole('button', { name: '금고', exact: true }).click();
      assert.equal(await main.locator('[data-upgrade]').count(), 0);
      assert.equal(await main.locator('[data-transfer=dep]').count(), 2);
      assert.equal((await emit(main, 'game:act', { name: 'deposit', amount: 10 })).ok, false);
      if (process.env.QA_SEEDED) {
        await main.locator('[data-pile=wd][data-value="0"]').click();
        await main.locator('[data-transfer=wd]:not([data-all])').click();
        await main.waitForFunction(() => document.querySelector('.vault-safe strong').textContent === '700G' && document.querySelector('#shop-gold').textContent === '100');
      }
      await main.getByRole('button', { name: '눈덩이', exact: true }).click();
      await main.locator('[data-buy="basic"][data-ten]').click();
      await main.waitForFunction(() => WGame.G.bm?.ammo.basic >= 40);
      await main.keyboard.press('e');
      assert.equal((await emit(mobile, 'admin:game', { action: 'dummySpawn', hp: 200 })).ok, false);
      assert.equal(await mobile.locator('#btn-game-admin').isVisible(), false, 'only admins see the management menu');
      await main.setViewportSize({ width: 559, height: 618 });
      await main.locator('#btn-game-admin').click();
      await main.locator('#dummy-hp').waitFor(); assert.equal(await main.locator('#dummy-hp').inputValue(), '100');
      await main.locator('#dummy-hp').fill('175');
      await installDummy.click();
      await Promise.all([main, mobile].map(p => p.waitForFunction(() => WGame.G.dummies?.[0]?.max === 175)));
      assert.ok(await main.evaluate(() => Math.hypot(WGame.G.dummies[0].x - WGame.G.me.x, WGame.G.dummies[0].y - WGame.G.me.y) < 3));
      await main.locator('#btn-game-admin').click();
      await main.locator('#dummy-select').selectOption('1'); await main.locator('#dummy-hp').fill('250');
      await main.locator('#dummy-update').click();
      await mobile.waitForFunction(() => WGame.G.dummies?.[0]?.hp === 250);
      await main.locator('#btn-close-game-admin').click();
      await main.screenshot({ path: '/tmp/opencode/winter12-dummy.png' });
      await main.setViewportSize({ width: 1280, height: 760 });
      if (!(await main.evaluate(() => WGame.G.boss))) {
        await main.locator('#btn-game-admin').click(); await main.getByRole('button', { name: '그린치 출현' }).click();
        await main.locator('#game-admin').waitFor({ state: 'hidden' }); await visible(mobile, '그린치');
      }
      await mobile.locator('#boss-hud:not(.hidden)').waitFor();
      assert.match(await mobile.locator('#boss-hp').textContent(), /640 \/ 640/);
      await main.evaluate(() => {
        document.activeElement.blur();
        WGame.G.socket.onAnyOutgoing((event, payload) => { if (event === 'game:act' && payload.name === 'tackle') window.qaTackleSent = true; });
      });
      await main.keyboard.press('Space');
      await main.waitForFunction(() => window.qaTackleSent && (WGame.G.my?.cd > 0 || WGame.G.my?.st < WGame.G.world.stamina.max), null, { polling: 50, timeout: 6000 });
      await main.locator('#btn-tackle.cooling').waitFor(); assert.match(await main.locator('#tackle-time').textContent(), /초/);
      await main.waitForFunction(() => [-1, 1].every(side => WGame.G.parts.some(p => p.slideSide === side)));
      await mobile.waitForFunction(() => WGame.G.bm?.ammo.basic === 30);
      const touch = await mobile.context().newCDPSession(mobile);
      const visualScale = await mobile.evaluate(() => visualViewport.scale);
      for (let i = 0; i < 2; i++) {
        await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 230, y: 400 }] });
        await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      }
      assert.equal(await mobile.evaluate(() => visualViewport.scale), visualScale);
      await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 230, y: 400 }] });
      await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 294, y: 400 }] });
      assert.equal(await mobile.evaluate(() => WGame.G.joy?.run), false);
      await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 326, y: 400 }] });
      await mobile.waitForFunction(() => WGame.G.joy?.run && WGame.G.my.st < WGame.G.world.stamina.max);
      await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await mobile.evaluate(() => {
        const canvas = CanvasRenderingContext2D.prototype, fillRect = canvas.fillRect;
        window.qaAimDots = [];
        canvas.fillRect = function (x, y, w, h) {
          const { aimTouch, me, cam, zoom } = WGame.G;
          if (aimTouch && this.fillStyle === '#14141a' && w === 2 && h === 2) {
            window.qaAimOrigin ??= { body: [Math.round(me.x - Math.floor(cam.x)), Math.round(me.y - Math.floor(cam.y) - 9)], finger: [aimTouch.x / zoom, aimTouch.y / zoom] };
            window.qaAimDots.push([x, y]);
          }
          return fillRect.call(this, x, y, w, h);
        };
        window.qaRestoreFillRect = () => { canvas.fillRect = fillRect; };
      });
      const aimY = await mobile.evaluate(() => {
        const { me, cam, zoom } = WGame.G;
        const playerY = (me.y - Math.round(cam.y) - 9) * zoom;
        return [220, 550, 290, 470].find(y => Math.abs(y - playerY) > 95 && document.elementFromPoint(725, y)?.id === 'world');
      });
      assert.ok(aimY, 'test drag starts on open canvas away from the character');
      await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 725, y: aimY }] });
      await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 803, y: aimY }] });
      await mobile.waitForFunction(() => window.qaAimDots.length > 0, null, { timeout: 3000 });
      const { dots, origin } = await mobile.evaluate(() => { window.qaRestoreFillRect(); return { dots: window.qaAimDots.slice(0, 4), origin: window.qaAimOrigin }; });
      const gap = ([x, y]) => Math.hypot(x - dots[0][0], y - dots[0][1]);
      assert.ok(gap(origin.body) <= 2, 'the line starts at the character’s throw position');
      assert.ok(gap(origin.finger) > 15, 'the line does not start at the touching finger');
      const nextFrame = dots.findIndex((dot, i) => i > 0 && gap(dot) === 0);
      const row = nextFrame < 0 ? dots : dots.slice(0, nextFrame);
      assert.deepEqual(row.map(([x, y]) => [x - dots[0][0], y - dots[0][1]]), row.map((_, i) => [8 * i, 0]));
      await mobile.screenshot({ path: '/tmp/opencode/winter16-touch-aim.png' });
      await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await mobile.waitForFunction(() => WGame.G.bm?.ammo.basic === 29, null, { timeout: 6000 });
      const leave = await mobile.locator('#btn-game-leave').boundingBox(), ult = await mobile.locator('#btn-ult').boundingBox();
      assert.ok(leave && ult && leave.y >= ult.y + ult.height, 'mobile leave button clear of combat controls');
      await mobile.locator('#big-banner').waitFor({ state: 'hidden' });
      await main.screenshot({ path: '/tmp/opencode/winter11-combat.png' }); await mobile.screenshot({ path: '/tmp/opencode/winter11-combat-mobile.png' });
      await main.locator('#end-count:not(.hidden)').waitFor({ timeout: 32000 }); assert.match(await main.locator('#end-count').textContent(), /^[1-5]$/);
      assert.deepEqual(errors, []); console.log('two players: credits, shop, dummy controls, boss, tackle, dotted touch aim, throw and countdown');
    } catch (error) {
      for (const page of [main, mobile]) console.error(await page.evaluate(() => ({ phase: document.body.dataset.phase, screen: document.querySelector('.screen.active')?.id, hasWorld: !!WGame.G.world, hasPlayer: !!WGame.G.me, tackleSent: window.qaTackleSent, my: WGame.G.my, open: [...document.querySelectorAll('dialog[open], .modal:not(.hidden)')].map(e => e.id), toast: document.querySelector('#toast')?.textContent })));
      throw error;
    } finally { await Promise.allSettled([emit(mobile, 'room:leave'), emit(main, 'room:leave')]); }
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
