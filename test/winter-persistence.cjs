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

test('new experience thresholds preserve levels and progress without importing old ranking points', (t) => {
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
      const assert = require('node:assert/strict'), profile = require('./server/profile'), { db } = require('./server/db');
      const p = profile.get(1), cfg = require('./server/config').getValues();
      assert.equal(p.level, 20);
      assert.equal(p.xp - p.levelXP, Math.floor((p.nextXP - p.levelXP) / 2));
      assert.ok(p.nextXP - p.levelXP > p.levelXP - cfg.tables.levels.at(-2).xp);
      assert.equal(db.prepare('SELECT contribution FROM profiles WHERE user_id = 1').get().contribution, 777);
      assert.deepEqual(profile.leaderboard(0, 1).rows, []);
    `);
    assert.equal(check.status, 0, check.stderr);
  }
});

test('the kill leaderboard counts zero-kill games, ignores old scores and duplicate matches, and preserves past seasons', (t) => {
  const dir = fixture(t);
  const seed = start(dir, `
    const assert = require('node:assert/strict'), auth = require('./server/auth'), profile = require('./server/profile'), { db } = require('./server/db');
    const [a,b,c,d] = ['RankOne','RankTwo','RankThree','LegacyOnly'].map(name => auth.register(name, 'test-player-pass').user.id);
    db.prepare('INSERT INTO profiles (user_id,xp,contribution,outfit) VALUES (?,?,?,?)').run(a, 1950, 10000, '{"style":6}');
    db.prepare('INSERT INTO match_xp (match_id,user_id) VALUES (?,?)').run('old',a);
    profile.award('old',[{uid:a,score:500,kills:99}]);
    assert.deepEqual(profile.leaderboard(0,30).rows, []);
    assert.equal(profile.get(a).xp,1950);
    assert.equal(profile.get(a).outfit.style,6);
    db.prepare('INSERT INTO ranking_stats VALUES (?,?,?)').run(c, 650, 2);
    db.prepare('INSERT INTO ranking_stats VALUES (?,?,?)').run(d, 9999, 1);
    db.prepare('INSERT INTO ranking_mode_stats VALUES (?,?,?,?)').run('team', d, 300, 1);
    db.prepare('INSERT INTO ranking_capture_stats VALUES (?,?,?)').run(d, 800, 2);
    assert.equal(profile.leaderboard(0,30).total,0);
    profile.award('solo-1',[{uid:a,score:151,kills:5},{uid:b,score:800,kills:2},{uid:c,score:900,kills:0}]);
    profile.award('solo-2',[{uid:a,score:0,kills:0}]);
    profile.award('solo-2',[{uid:a,score:500,kills:99}]);
    profile.award('team-1',[{uid:a,score:100,kills:2}]);
    assert.equal(profile.get(a).xp,2201);
    assert.equal(profile.get(a).outfit.style,6);
    profile.award('capture-1',[{uid:a,score:95,kills:3}]);
  `);
  assert.equal(seed.status, 0, seed.stderr);
  const check = start(dir, `
    const assert = require('node:assert/strict'), profile = require('./server/profile'), {db} = require('./server/db');
    const rank = profile.leaderboard(0,30);
    assert.equal(rank.total,3);
    assert.deepEqual(rank.rows.map(r => [r.rank,r.name,r.averageKills,r.matches]), [[1,'RankOne',2.5,4],[2,'RankTwo',2,1],[3,'RankThree',0,1]]);
    assert.deepEqual(profile.leaderboard(1,2).rows, rank.rows.slice(2));
    assert.equal(profile.leaderboard(999,1).page,2);
    const seed = profile.rankingStatus();
    assert.ok(profile.resetRanking(null,{...seed,confirmed:true}).ok);
    assert.equal(db.prepare('SELECT count(*) AS n FROM ranking_kill_stats WHERE season = ?').get(seed.season).n, 3);
    assert.equal(profile.leaderboard(0,30).total, 0);
    profile.award('solo-1',[{uid:1,score:500,kills:99}]);
    assert.equal(profile.leaderboard(0,30).total, 0);
    profile.award('new-season-1',[{uid:1,score:0,kills:3}]);
    assert.equal(profile.leaderboard(0,30).rows[0].averageKills, 3);
    assert.equal(db.prepare('SELECT points FROM ranking_mode_stats').get().points, 300);
    assert.equal(db.prepare('SELECT points FROM ranking_capture_stats').get().points, 800);
    assert.deepEqual(db.prepare('SELECT points, matches FROM ranking_stats ORDER BY points').all().map(r => [r.points,r.matches]), [[650,2],[9999,1]]);
  `);
  assert.equal(check.status, 0, check.stderr);
});
