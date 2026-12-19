// Run with a temporary DATA_DIR and a fixture admin account.
const assert = require('node:assert/strict');
const { chromium } = require('/usr/local/lib/node_modules/playwright');
require('../server/index');
const base = `http://127.0.0.1:${process.env.PORT}`;
async function api(route, body, token) {
  return fetch(`${base}/api/${route}`, { method: body ? 'POST' : 'GET', headers: { 'content-type': 'application/json', authorization: `Bearer ${token || ''}` }, body: body && JSON.stringify(body) }).then(r => r.json());
}

(async () => {
  const admin = await api('login', { username: process.env.ADMIN_USERNAME, password: process.env.ADMIN_PASSWORD });
  const player = await api('register', { username: 'AccountQA', password: 'before-fixture-password' });
  const path = `admin/users/${player.user.id}`, title = { version: 2, title: 10 };
  assert.ok(admin.ok && player.ok);
  assert.equal((await api('profile', title, player.token)).ok, false);
  assert.ok((await api(path + '/admin', { isAdmin: true }, admin.token)).ok);
  assert.ok((await api('profile', title, player.token)).ok);
  const browser = await chromium.launch({ args: ['--no-sandbox', '--enable-unsafe-swiftshader'] });
  const errors = [];
  try {
    const p = await browser.newPage({ viewport: { width: 1280, height: 800 } }), a = await browser.newPage();
    for (const [page, account] of [[a, admin], [p, player]]) {
      page.on('pageerror', err => errors.push(err.message));
      await page.addInitScript(token => { if (!sessionStorage.bazeTest) { localStorage.setItem('waristmas_token', token); sessionStorage.bazeTest = '1'; } }, account.token);
    }
    await p.goto(base); await p.waitForFunction(() => WGame.G.socket?.connected);
    await a.goto(base + '/admin'); await a.locator('[data-tab="users"]').click();
    const edit = a.locator(`[data-edit="${player.user.id}"]`);
    await edit.click(); await a.locator('#u-nickname').fill('눈꽃 연습생'); await a.locator('#u-level').fill('20'); await a.locator('#u-admin').uncheck(); await a.locator('#u-save').click();
    await a.locator('#user-dlg').waitFor({ state: 'hidden' });
    await p.locator('#mc-name').getByText('눈꽃 연습생').waitFor();
    assert.equal((await api('me', null, player.token)).user.outfit.title, 0);
    assert.equal((await api('me', null, player.token)).user.level, 20);
    assert.ok((await api('profile', { version: 2, hat: 10 }, player.token)).ok);
    await p.locator('#btn-avatar').click(); await p.locator('[data-group=title]').click(); await p.locator('[data-look="10"]').click();
    assert.ok(await p.locator('#avatar-dialog .avatar-save').isDisabled()); await p.locator('#avatar-close').click();
    await edit.click(); await a.locator('#u-name').fill('RenamedQA'); await a.locator('#u-level').fill('1'); await a.locator('#u-pw').fill('after-fixture-password'); await a.locator('#u-save').click();
    await p.locator('#mc-name').getByText('손님 (로그인 필요)').waitFor();
    assert.equal((await api('me', null, player.token)).ok, false);
    assert.equal((await api('login', { username: 'AccountQA', password: 'before-fixture-password' })).ok, false);
    assert.equal((await api('login', { username: 'AccountQA', password: 'after-fixture-password' })).ok, false);
    const logged = await api('login', { username: 'RenamedQA', password: 'after-fixture-password' });
    assert.equal(logged.user.username, '눈꽃 연습생');
    assert.equal(logged.user.outfit.title, 0);
    assert.equal(logged.user.level, 1); assert.equal(logged.user.outfit.hat, 0);
    await a.locator(`[data-edit="${admin.user.id}"]`).click();
    assert.ok(await a.locator('#u-name').isDisabled()); assert.ok(await a.locator('#u-pw').isDisabled()); assert.ok(await a.locator('#u-admin').isDisabled());
    assert.equal((await api(`admin/users/${admin.user.id}/edit`, { username: 'Unprotected', displayName: '시험 어드민', isAdmin: false }, admin.token)).ok, false);
    assert.deepEqual(errors, []);
    console.log('rename, nickname, level unlock/relock, admin protection, and active-session password reset verified');
  } finally { await browser.close(); }
})().then(() => process.exit(0), error => { console.error(error); process.exit(1); });
