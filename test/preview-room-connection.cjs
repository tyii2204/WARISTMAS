// Run against the preview, not production. Registers a disposable preview account.
const assert = require('node:assert/strict');
const { chromium } = require('/usr/local/lib/node_modules/playwright');

(async () => {
  const browser = await chromium.launch({ args: ['--no-sandbox'] });
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(8000);
    await page.route('**/socket.io/?**', async route => { await gate; await route.continue(); });
    await page.goto('http://localhost:5173/', { waitUntil: 'domcontentloaded' });
    await page.locator('#btn-start').click();
    await page.locator('[data-tab=register]').click();
    const username = `QA${Date.now().toString(36)}`;
    const account = page.locator('#modal-auth');
    await account.locator('#auth-username').fill(username);
    await account.locator('#auth-password').fill('preview-test-only');
    await account.locator('#auth-password2').fill('preview-test-only');
    await account.locator('#auth-submit').click();
    await page.locator('#btn-create').click();
    await page.locator('[data-rule=original]').click();
    await page.locator('#rf-name').fill('연결 지연 시험');
    await page.locator('#rf-submit').click();
    assert.equal(await page.locator('#room-error').textContent(), '서버에 연결하고 있어요…');
    assert.ok(await page.locator('#rf-submit').isDisabled());
    release();
    await page.locator('#screen-lobby.active').waitFor();
    await page.locator('#screen-lobby').getByText('연결 지연 시험', { exact: true }).waitFor();
    console.log('Slow connection: one click creates the room after the connection is ready');
  } finally {
    release();
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
