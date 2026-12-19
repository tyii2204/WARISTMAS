// Run with an isolated DATA_DIR, fixture administrator, and an unused PORT.
const assert = require('node:assert/strict');
const { chromium } = require('/usr/local/lib/node_modules/playwright');
require('../server/index');
const base = `http://127.0.0.1:${process.env.PORT}`;

(async () => {
  const res = await fetch(base + '/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: process.env.ADMIN_USERNAME, password: process.env.ADMIN_PASSWORD }) });
  const { ok, token } = await res.json(); assert.ok(ok);
  const browser = await chromium.launch({ args: ['--no-sandbox', '--enable-unsafe-swiftshader'] });
  try {
    const p = await browser.newPage({ viewport: { width: 1280, height: 820 } }), errors = [];
    p.on('pageerror', e => errors.push(e.message));
    await p.addInitScript(token => localStorage.setItem('waristmas_token', token), token);
    await p.goto(base + '/admin');
    const frame = p.frameLocator('#layout-preview'), layout = p.locator('#layout-dialog');
    const piece = name => frame.locator(`[data-layout-piece=${name}]`);
    const input = (device, item, a) => p.locator(`#s-layout-${device}_${item}${a}`);
    await p.locator('#layout-open').click();
    await frame.locator('#hud-minimap').waitFor();
    await frame.locator('img#world').evaluate(el => el.decode());
    await frame.locator('img#minimap-cv').evaluate(el => el.decode());
    const map = piece('map');
    const r = await map.boundingBox();
    await p.mouse.move(r.x + r.width / 2, r.y + r.height / 2);
    await p.mouse.down(); await p.mouse.move(r.x + r.width / 2 - 110, r.y + r.height / 2 + 52, { steps: 8 }); await p.mouse.up();
    assert.ok(await map.evaluate(el => el.classList.contains('layout-x') && el.classList.contains('layout-y')));
    await p.screenshot({ path: '/tmp/opencode/waristmas-layout-editor.png' });
    await p.locator('#layout-device').selectOption('touch');
    await frame.locator('body.layout-sample').waitFor();
    await frame.locator('img#world').evaluate(el => el.decode());
    await p.screenshot({ path: '/tmp/opencode/waristmas-layout-touch.png' });
    await piece('chat').focus(); await p.keyboard.press('ArrowRight');
    assert.ok(await piece('chat').evaluate(el => el.classList.contains('layout-x')));
    await p.locator('#layout-apply').click(); await layout.waitFor({ state: 'hidden' });
    assert.ok(Number(await input('desktop', 'map', 'X').inputValue()) >= 0);
    assert.ok(Number(await input('touch', 'chat', 'X').inputValue()) >= 0);
    await p.locator('#btn-save').click();
    await p.getByText('저장했어요. 다음에 만들어지는 방부터 적용됩니다.', { exact: true }).waitFor();
    await p.reload(); await p.locator('#layout-open').click();
    await piece('map').waitFor(); assert.ok(await piece('map').evaluate(el => el.classList.contains('layout-x')));
    await p.locator('#layout-reset').click(); assert.ok(await piece('map').evaluate(el => !el.classList.contains('layout-x')));
    await p.locator('#layout-cancel').click();
    assert.ok(Number(await input('desktop', 'map', 'X').inputValue()) >= 0, 'cancel restores saved desktop layout');
    await p.locator('#layout-open').click(); await p.locator('#layout-reset').click(); await p.locator('#layout-apply').click();
    assert.equal(await input('desktop', 'map', 'X').inputValue(), '-1');
    assert.ok(Number(await input('touch', 'chat', 'X').inputValue()) >= 0, 'reset only affects the selected device');
    assert.deepEqual(errors, []);
    console.log('real HUD drag, touch layout keyboard placement, save/reload, cancel, and device-scoped reset verified');
  } finally { await browser.close(); }
})().then(() => process.exit(0), error => { console.error(error); process.exit(1); });
