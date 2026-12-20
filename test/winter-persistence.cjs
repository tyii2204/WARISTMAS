const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'waristmas-persistence-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function start(dir, js, extra = {}) {
  return spawnSync(process.execPath, ['-e', js], {
    cwd: path.resolve(__dirname, '..'), encoding: 'utf8', timeout: 5000,
    env: { ...process.env, FLY_APP_NAME: '', DATA_DIR: dir, ...extra }
  });
}

test('saved admin settings, presets, accounts and sessions survive a restart', (t) => {
  const dir = fixture(t);
  const first = start(dir, `
    const assert = require('node:assert/strict');
    const auth = require('./server/auth'), config = require('./server/config');
    const player = auth.register('RestartQA', 'test-player-pass');
    assert.ok(player.ok);
    assert.ok(auth.createUser('RestartAdmin', 'test-admin-pass', true).ok);
    const draft = structuredClone(config.getConfig());
    draft.settings.gather.items.tackleDropPct.value = 47;
    assert.ok(config.saveConfig(draft, 'RestartAdmin', 'restart test').ok);
    config.savePreset('restart fixture');
    process.stdout.write(player.token);
  `);
  assert.equal(first.status, 0, first.stderr);

  const next = start(dir, `
    const assert = require('node:assert/strict');
    const auth = require('./server/auth'), config = require('./server/config');
    const user = auth.userFromToken(process.env.QA_SESSION);
    assert.equal(user?.username, 'RestartQA');
    assert.equal(auth.login('RestartQA', 'test-player-pass').user?.id, user.id);
    assert.equal(auth.login('RestartAdmin', 'test-admin-pass').user?.isAdmin, true);
    assert.equal(config.getValues().gather.tackleDropPct, 47);
    assert.equal(config.listLog()[0].summary, 'restart test');
    assert.equal(config.listPresets()[0].name, 'restart fixture');
  `, { QA_SESSION: first.stdout });
  assert.equal(next.status, 0, next.stderr);
});

test('Fly startup refuses to create a database in an unmounted directory', { skip: process.platform !== 'linux' }, (t) => {
  const dir = fixture(t);
  const res = start(dir, `require('./server/db')`, { FLY_APP_NAME: 'qa-waristmas' });
  assert.equal(res.status, 1);
  assert.match(res.stderr, /영구 디스크가 DATA_DIR에 연결되지 않아/);
  assert.deepEqual(fs.readdirSync(dir), []);
});

test('the new experience thresholds preserve existing levels, progress and ranking points across restart', (t) => {
  const dir = fixture(t);
  const seed = start(dir, `
    const auth = require('./server/auth'), cfg = require('./server/config').getConfig(), { db } = require('./server/db');
    const { user } = auth.register('LevelQA', 'test-player-pass');
    cfg.version = 13; cfg.tables.levels.rows.forEach((row, i) => { row.xp = i * 100; });
    db.prepare('UPDATE config SET data = ? WHERE id = 1').run(JSON.stringify(cfg));
    db.prepare('INSERT INTO profiles (user_id, xp, contribution) VALUES (?, 1950, 777)').run(user.id);
  `);
  assert.equal(seed.status, 0, seed.stderr);
  for (let i = 0; i < 2; i++) {
    const check = start(dir, `
      const assert = require('node:assert/strict'), profile = require('./server/profile');
      const p = profile.get(1), cfg = require('./server/config').getValues();
      assert.equal(p.level, 20);
      assert.equal(p.xp - p.levelXP, Math.floor((p.nextXP - p.levelXP) / 2));
      assert.ok(p.nextXP - p.levelXP > p.levelXP - cfg.tables.levels.at(-2).xp);
      assert.equal(profile.leaderboard(0, 1).rows[0].score, 777);
    `);
    assert.equal(check.status, 0, check.stderr);
  }
});
