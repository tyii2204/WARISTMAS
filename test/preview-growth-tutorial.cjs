// Browser integration test. Run against its own temporary DATA_DIR and PORT.
const assert = require('node:assert/strict');
const { chromium } = require('/usr/local/lib/node_modules/playwright');
const Rooms = require('../server/rooms'), Eco = require('../server/economy'), Profile = require('../server/profile');
const World = require('../public/js/worldgen');
const { setTimeout: delay } = require('node:timers/promises');
require('../server/index');
const base = `http://127.0.0.1:${process.env.PORT}`;
const post = (route, body, token) => fetch(base + '/api/' + route, { method: 'POST', headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) }).then(r => r.json());
const emit = (p, event, data = {}) => p.evaluate(([ev, payload]) => new Promise((resolve, reject) => WGame.G.socket.timeout(4000).emit(ev, payload, (error, result) => error ? reject(error) : resolve(result))), [event, data]);

// Find a dry walking route through the generated map, including both HQ doors.
function route(world, from, to) {
  const reached = typeof to === 'function' ? to : (x, y) => x === to.x && y === to.y;
  const key = (x, y) => x + y * world.w * 16;
  const nodes = [[Math.round(from.x / 8) * 8, Math.round(from.y / 8) * 8, -1]];
  const seen = new Set([key(...nodes[0])]);
  for (let i = 0; i < nodes.length; i++) {
    const [x, y] = nodes[i];
    if (reached(x, y)) {
      const path = []; for (let j = i; j >= 0; j = nodes[j][2]) path.push(nodes[j].slice(0, 2));
      return path.reverse().filter(([x, y], j, p) => !j || j === p.length - 1 || (p[j - 1][0] !== p[j + 1][0] && p[j - 1][1] !== p[j + 1][1]));
    }
    for (const [dx, dy] of [[8, 0], [-8, 0], [0, 8], [0, -8]]) {
      const k = key(x + dx, y + dy);
      if (seen.has(k) || [0.5, 1].some(f => World.feetBlocked(world, x + dx * f, y + dy * f) || World.inWater(world, x + dx * f, y + dy * f))) continue;
      seen.add(k); nodes.push([x + dx, y + dy, i]);
    }
  }
  assert.fail('No dry route between headquarters');
}

async function walk(page, player, points, stop = () => false) {
  const input = (x, y) => page.evaluate(p => WGame.G.socket.emit('game:input', p) && undefined, { x, y });
  try {
    for (const [x, y] of points) {
      const deadline = Date.now() + 20000;
      while (!stop() && Math.hypot(x - player.x, y - player.y) > 1.6) {
        assert.ok(Date.now() < deadline, `walking stalled at ${player.x},${player.y} toward ${x},${y}`);
        await input((x - player.x) / 6, (y - player.y) / 6);
        await delay(35);
      }
    }
  } finally { await input(0, 0); }
}

(async () => {
  const account = await post('register', { username: 'TutorialQA', password: 'fixture-password' });
  const uid = account.user.id;
  assert.equal((await post('profile', { title: 9, version: 2 }, account.token)).ok, false);
  Profile.award('fixture-1', [{ uid, score: 1400, kills: 0 }]); Profile.award('fixture-1', [{ uid, score: 1400, kills: 0 }]);
  assert.equal(Profile.get(uid).xp, 1400);
  Profile.setLevel(uid, 15);
  const originalXp = Profile.get(uid).xp;
  const browser = await chromium.launch({ args: ['--no-sandbox', '--enable-unsafe-swiftshader'] });
  const errors = [];
  try {
    const p = await browser.newPage({ viewport: { width: 1280, height: 800 } }); p.setDefaultTimeout(11000);
    await p.addInitScript(() => {
      Object.defineProperty(navigator, 'platform', { value: 'MacIntel' });
      Object.defineProperty(navigator, 'maxTouchPoints', { value: 5 });
    });
    p.on('pageerror', e => errors.push(e.message));
    await p.addInitScript(t => localStorage.setItem('waristmas_token', t), account.token);
    await p.goto(base); await p.locator('#main-xp').getByText('Lv. 15').waitFor();
    const checked = await p.evaluate(() => {
      const groups = { hat:11, scarf:12, coat:11, accessory:5 };
      const colors = Avatar.accents, styles = Avatar.options.style;
      function sheet(outfit,color,walking=false) {
        return [0,1,2,3].map(dir => {
          const canvas = Art.character(color,dir,walking?dir:0,Avatar.clean({ ...outfit,version:2 }));
          if (canvas.width !== 20 || canvas.height !== 28) throw new Error('잘못된 캐릭터 크기');
          return canvas.toDataURL();
        }).join('|');
      }
      let checks=0;
      const forms = new Set();
      for (let style=0;style<styles.length;style++) {
        const color = colors[style % colors.length], dressed = { style,hat:13,scarf:14,coat:15,accessory:12 };
        forms.add(sheet(dressed,colors[0]));
        for (const [group,start] of Object.entries(groups)) {
          const baseline = sheet({ ...dressed,[group]:0 },color,true), choices = new Set();
          for (let i=start;i<Avatar.options[group].length;i++) {
            const sprite = sheet({ ...dressed,[group]:i },color,true);
            if (sprite === baseline || choices.has(sprite)) throw new Error(`그림 차이 없음: ${styles[style]}/${group}/${i}`);
            choices.add(sprite); checks += 4;
          }
        }
        for (const hat of [0,1,2,5,10,11,12,13,14]) {
          const baseline = sheet({ ...dressed,hat,accessory:0 },color);
          for (const accessory of [1,2,5,6,10]) {
            if (sheet({ ...dressed,hat,accessory },color) === baseline) throw new Error(`소품 가림: ${styles[style]}/${hat}/${accessory}`);
            checks += 4;
          }
        }
      }
      if (forms.size !== styles.length) throw new Error('외형 그림 중복');
      return checks;
    });
    assert.equal(checked, 3640);
    await p.locator('#btn-avatar').click();
    await p.locator('[data-group=hat]').click(); await p.locator('[data-look="10"]').click();
    assert.ok(await p.locator('#avatar-dialog .avatar-save').isDisabled()); assert.equal(Profile.get(uid).outfit, null);
    await p.locator('[data-look="9"]').click(); await p.locator('[data-group=title]').click(); await p.locator('[data-look="9"]').click();
    await p.locator('[data-group=accessory]').click(); await p.locator('[data-look="4"]').click();
    await p.locator('[data-group=scarf]').click(); await p.locator('[data-look="11"]').click();
    await p.locator('[data-group=style]').click(); await p.locator('[data-look="4"]').click();
    assert.equal(await p.locator('#avatar-current-style').textContent(), '서리 로봇');
    await p.locator('#avatar-dialog').screenshot({ path:'/tmp/opencode/waristmas-wardrobe.png' });
    await p.locator('#avatar-dialog .avatar-save').click(); await p.locator('#avatar-dialog').waitFor({ state: 'hidden' });
    await p.reload(); await p.locator('#main-xp').getByText('Lv. 15').waitFor(); await p.locator('#btn-avatar').click();
    assert.equal(await p.locator('[data-look="4"]').getAttribute('aria-pressed'), 'true');
    assert.equal(Profile.get(uid).outfit.accessory, 4); assert.equal(Profile.get(uid).outfit.scarf, 11);
    await p.locator('[data-group=title]').click();
    assert.equal(await p.locator('[data-look="9"]').getAttribute('aria-pressed'), 'true'); await p.locator('#avatar-close').click();
    await p.locator('#btn-avatar').click(); await p.locator('[data-look="13"]').click();
    await p.locator('[data-group=hat]').click(); await p.locator('[data-look="11"]').click();
    await p.locator('[data-group=scarf]').click(); await p.locator('[data-look="13"]').click();
    await p.locator('[data-group=accessory]').click(); await p.locator('[data-look="5"]').click();
    await p.locator('[data-group=coat]').click(); await p.locator('[data-look="11"]').click();
    assert.equal(await p.locator('#avatar-current-style').textContent(), '레서판다');
    await p.locator('#avatar-turn').click(); await p.locator('#avatar-turn').click();
    await p.locator('#avatar-dialog').screenshot({ path:'/tmp/opencode/animal-wardrobe-desktop.png' });
    await p.locator('#avatar-dialog .avatar-save').click(); await p.locator('#avatar-dialog').waitFor({ state:'hidden' });
    const saved = Profile.get(uid).outfit;
    assert.deepEqual([saved.style,saved.hat,saved.scarf,saved.coat,saved.accessory],[13,11,13,11,5]);
    await p.reload(); await p.locator('#main-xp').getByText('Lv. 15').waitFor();
    await p.setViewportSize({ width: 390, height: 844 });
    await p.locator('#btn-avatar').click(); await p.locator('#avatar-turn').click();
    assert.equal(await p.locator('#avatar-current-style').textContent(),'레서판다');
    assert.match(await p.locator('#avatar-dialog').evaluate(e => getComputedStyle(e).fontFamily), /Galmuri11/);
    await p.locator('#avatar-colors [aria-label="파랑"]').click();
    assert.equal(await p.locator('#avatar-colors [aria-label="파랑"]').getAttribute('aria-pressed'), 'true');
    assert.ok(await p.locator('#avatar-dialog').evaluate(el => el.scrollWidth <= el.clientWidth));
    assert.ok(await p.locator('#avatar-dialog .avatar-save').evaluate(el => el.getBoundingClientRect().bottom <= el.closest('dialog').getBoundingClientRect().bottom));
    await p.screenshot({ path: '/tmp/opencode/waristmas12-wardrobe-mobile.png' });
    await p.locator('#avatar-close').click(); await p.setViewportSize({ width: 1280, height: 800 });
    await p.locator('#btn-tutorial').click();
    const step = name => p.waitForFunction(name => document.querySelector('#screen-game').dataset.training === name, name);
    await step('move'); assert.equal(Rooms.listRooms().length, 0);
    assert.deepEqual(await p.locator('#tutorial-guide kbd').allTextContents(), ['WASD', '방향키']);
    const checkTrainingLayout = async () => {
      await p.waitForFunction(() => {
        const box = s => document.querySelector(s).getBoundingClientRect();
        const guide = box('#tutorial-guide'), teams = box('#hud-snow');
        const overlaps = (a,b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
        return teams.width > 0 && guide.bottom < teams.top && ['#hud-top','#hud-left','#map-stack', ...(innerHeight <= 500 && document.querySelector('#toast.show') ? ['#toast'] : [])].every(s => !overlaps(guide, box(s)));
      });
    };
    await p.setViewportSize({ width: 602, height: 624 });
    await checkTrainingLayout();
    await p.screenshot({ path: '/tmp/opencode/war-guide-602.png' });
    await p.setViewportSize({ width: 1280, height: 800 });
    assert.deepEqual(await p.evaluate(uid => {
      const {style,hat,scarf,coat,accessory} = WGame.G.getState().room.players.find(p => p.userId === uid).outfit;
      return [style,hat,scarf,coat,accessory];
    },uid),[13,11,13,11,5]);
    assert.equal((await emit(p, 'game:act', { name: 'board' })).ok, false);
    const room = Rooms.rooms.get(Rooms.membership.get(uid).roomId), g = room.game, inv = Eco.invOf(room, uid);
    room.cfg.gather.extraChance = 95; room.cfg.gather.extraCount = 2; inv.growth.drop = 2;
    assert.equal(g.night, false);
    const own = g.world.bases.find(b => b.id === 'p' + uid);
    const start = g.pos.get(uid);
    assert.ok(World.inHQ(own, Math.floor(start.x / 16), Math.floor(start.y / 16)));
    await p.keyboard.down('ArrowDown'); await step('sprint');
    assert.equal(await p.locator('#tutorial-guide kbd').textContent(), 'Shift');
    await p.keyboard.down('Shift'); await step('dig');
    await p.keyboard.up('Shift'); await p.keyboard.up('ArrowDown');
    const pile = [...g.piles].sort((a, b) => Math.hypot(a.x * 16 + 8 - start.x, a.y * 16 + 10 - start.y) - Math.hypot(b.x * 16 + 8 - start.x, b.y * 16 + 10 - start.y))[0];
    await walk(p, start, route(g.world, start, { x: pile.x * 16 + 8, y: pile.y * 16 + 24 }));
    await p.locator('#btn-act').getByText('파기', { exact: true }).click(); await step('tackle');
    const collected = inv.bag[0];
    const price = p.locator('#toast.show .toast-price');
    assert.equal(await price.textContent(), `판매가 ${(Eco.unitPrice(room.cfg, collected) * collected.n).toLocaleString('ko-KR')}G`);
    assert.ok(await price.evaluate(el => el.offsetTop > 12 && parseFloat(getComputedStyle(el).fontSize) < parseFloat(getComputedStyle(el.parentNode).fontSize)));
    await p.waitForFunction(() => {
      const r = document.querySelector('#toast.show')?.getBoundingClientRect();
      return r && Math.abs(r.x + r.width / 2 - innerWidth / 2) < 2 && Math.abs(r.y + r.height / 2 - innerHeight / 2) < 2;
    });
    await p.screenshot({ path: '/tmp/opencode/waristmas-gather-price.png' });
    const itemName = room.cfg.tables.items[0].name;
    await p.getByText(`${room.cfg.tables.grades[0].name} ${itemName} ×3`, { exact: true }).waitFor();
    assert.equal(Eco.bagCount(inv), 3);
    await p.locator('#btn-tackle').click();
    await step('bag');
    assert.ok(start.tackleCd > 0);
    await p.locator('#btn-bag').click(); await step('board'); await p.locator('#bag-list .bp').first().waitFor();
    await p.locator('#panel-bag [data-closepanel]').click();
    await p.locator('#hud-minimap').click(); assert.equal(await p.locator('#panel-board').isVisible(), false);
    await p.locator('#hud-minimap').click(); await p.locator('#hud-team').click();
    await p.locator('#panel-board .bd-pl').first().waitFor(); await step('board');
    assert.equal(await p.locator('#panel-board .bd-bag, #panel-board img').count(), 0);
    await p.locator('#panel-board [data-closepanel]').click(); await step('sell');
    const beforeSale = inv.gold, estimate = Eco.meView(room, uid).bagValue;
    await p.locator('#btn-prepare-shop').click(); await p.locator('#shop-sellall').click(); await step('buy');
    assert.equal(inv.gold - beforeSale, estimate);
    await p.locator('[data-buy=basic]:not([data-from-vault])').first().click(); await step('upgrade');
    await p.locator('[data-upgrade=move]:not([data-from-vault])').click(); await step('deposit');
    await p.locator('[data-pile="dep"][data-value="0"]').click(); await p.locator('[data-transfer="dep"]:not([data-all])').click(); await step('withdraw');
    assert.equal(Eco.vaultOf(room, 'p' + uid).gold, 130);
    await p.waitForFunction(() => document.querySelector('.vault-safe strong')?.textContent === '130G');
    await p.locator('[data-pile="wd"][data-value="0"] .vault-icon').waitFor({ state: 'visible' });
    await p.locator('[data-pile="wd"][data-value="3"] .vault-icon').waitFor({ state: 'visible' });
    await p.locator('[data-pile="wd"][data-value="0"]').click(); await p.locator('[data-transfer="wd"]:not([data-all])').click(); await step('interest');
    assert.equal(Eco.vaultOf(room, 'p' + uid).gold, 30);
    assert.equal((await emit(p, 'game:act', { name: 'withdraw', all: true })).ok, false);
    await p.keyboard.press('e'); await p.locator('#btn-prepare-ready').click(); await step('snowman');
    await p.setViewportSize({ width: 844, height: 390 });
    await checkTrainingLayout();
    await p.screenshot({ path: '/tmp/opencode/war-guide-landscape.png' });
    await p.setViewportSize({ width: 1280, height: 800 });
    await p.locator('#tutorial-next').click(); await step('attack');
    const s = g.pos.get(uid), bot = [...g.dummies.values()].find(d => d.tutorial);
    assert.ok(bot && g.combatH.insideHQ(uid, own));
    const spots = [[-24, 0], [24, 0], [0, 24], [0, -24]].map(([x, y]) => ({ x: Math.round((bot.x + x) / 8) * 8, y: Math.round((bot.y + y) / 8) * 8 }));
    const firing = spots.find(q => !World.inWater(g.world, q.x, q.y) && [0, .25, .5, .75, 1].every(f => !World.feetBlocked(g.world, q.x + (bot.x - q.x) * f, q.y + (bot.y - q.y) * f)));
    assert.ok(firing);
    await walk(p, s, route(g.world, s, firing));
    for (let i = 0; i < 5 && !g.tutorialBotDown; i++) {
      assert.ok((await emit(p, 'game:act', { name: 'chargeStart', id: i + 1 })).ok);
      await delay(room.cfg.combat.chargeSec * 1000 + 100);
      assert.ok((await emit(p, 'game:act', { name: 'throw', ball: 'basic', dx: bot.x - s.x, dy: bot.y - s.y, strength: 1, chargeId: i + 1 })).ok);
      await delay(650);
    }
    await step('special'); await p.locator('[data-ball=frost]').click();
    await p.mouse.click(775, 430);
    await step('ultimate'); await p.locator('#btn-ult').click();
    await p.mouse.click(775, 430);
    await step('loot');
    await p.screenshot({ path: '/tmp/opencode/waristmas-tutorial-arrow.png' });
    assert.ok(g.keepers.some(k => k.side === 'practice' && k.tier > 0 && k.hp > 0));
    assert.equal(g.snowmen.practice, room.cfg.snowman.hp);
    const l = g.lootable.practice;
    await walk(p, s, route(g.world, s, (x, y) => Math.hypot(l.x - x, l.y - y) <= 25 && World.inHQ(l.base, Math.floor(x / 16), Math.floor((y - 2) / 16))));
    const atVault = [s.x, s.y], beforeLoot = inv.gold, homeVault = Eco.vaultOf(room, own.id), beforeDelivery = homeVault.gold;
    await p.locator('#btn-act').getByText('금고 털기').click();
    await p.locator('[data-pile=raid][data-value="0"]').click(); await p.locator('[data-raid-take]').click();
    await step('carry'); await p.locator('#cargo-hud').waitFor();
    await p.waitForFunction(() => WGame.G.alarms.some(a => a.side === 'practice' && a.siren && a.light));
    assert.deepEqual([s.x, s.y], atVault, 'picking up gold must not move the player');
    assert.equal(inv.gold, beforeLoot);
    const amount = s.cargo.amount;
    await walk(p, s, route(g.world, s, { x: own.x * 16 + 8, y: own.y * 16 + 8 }), () => !s.cargo);
    await step('contribution'); await p.locator('#tutorial-next').click();
    await step('teamScore'); await p.locator('#tutorial-next').click();
    await p.getByText('훈련 완료', { exact: true }).waitFor();
    assert.equal(g.alarms.practice, undefined);
    assert.equal(inv.gold, beforeLoot); assert.equal(homeVault.gold, beforeDelivery + amount);
    assert.equal(Profile.get(uid).xp, originalXp);
    assert.equal(await p.locator('#tutorial-next').textContent(), '메인으로 돌아가기');
    await p.locator('#tutorial-next').click(); await p.locator('#btn-tutorial').waitFor();
    assert.deepEqual(errors, []);
    console.log('locked outfit rejected; profile survives reload; full private morning tutorial, vault spending and no XP verified');
  } finally { await browser.close(); }
})().then(() => process.exit(0), e => { console.error(e); process.exit(1); });
