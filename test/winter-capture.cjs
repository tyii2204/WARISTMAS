const assert = require('node:assert/strict');
const test = require('node:test');
const World = require('../public/js/worldgen');
const Game = require('../server/game');
const Combat = require('../server/combat');
const Capture = require('../server/capture');
const defs = require('../server/defaultConfig');
const Eco = require('../server/economy');

function room(variant = 'capture', survival = false, ornamentCount = 14) {
  const cfg = Object.fromEntries(Object.entries(defs.settings).map(([k,s]) => [k, Object.fromEntries(Object.entries(s.items).map(([id,r]) => [id,r.value]))]));
  cfg.tables = structuredClone(Object.fromEntries(Object.entries(defs.tables).map(([k,s]) => [k,s.rows])));
  cfg.capture.ornamentCount = ornamentCount;
  const teams = ['a','b'].map(id => ({ id, color:'#a4ffcb', name:id }));
  const players = new Map([1,2,3].map((userId,i) => [userId,{ userId, username:`테스트${i}`, team:i < 2 ? 'a' : 'b', connected:true }]));
  const r = { cfg, id:'fixture', timers:{}, players, settings:{ variant, survival, mode:'team', battleSec:150, rounds:3 }, game:{round:1, phase:'prepare', phaseEndsAt:Date.now()+150000} };
  Game.create(r,null,teams,[],51);
  if (variant === 'capture') Game.prepareCaptureRound(r);
  Game.onPhase(r,'prepare');
  return r;
}
function battle(r) { r.game.phase = 'battle'; Game.onPhase(r,'battle'); }
function awayFromWalls(w, x, y) { return !World.feetBlocked(w,x,y) && !World.inWater(w,x,y); }

test('three original-based maps share terrain and have a dry path from every base to every tree', () => {
  assert.equal(World.captureMaps.length, 3);
  for (let n = 2; n <= defs.settings.room.items.teamMaxCount.max; n++) for (let k = 0; k < 3; k++) {
    const w = World.generateCapture(k, Array.from({length:n}, (_,i) => ({id:`t${i}`})));
    const original = World.generate(w.seed, Array.from({length:n},(_,i)=>({id:`t${i}`})), {...World.winterSize(n),scene:w.scene,piles:0});
    assert.equal(w.w, original.w); assert.equal(w.h, original.h);
    assert.ok([...w.ground].filter((tile,i)=>tile===original.ground[i]).length > w.ground.length*.7);
    assert.equal(w.piles.length, 0);
    assert.equal(w.trees.length, n+1);
    assert.equal(w.bridge,undefined);
    assert.match(w.ground,/^[sgbd]+$/);
    assert.ok(w.ground.includes('d') && w.ground.includes('b'));
    assert.equal(World.onCaptureStone(w,w.trees[0].x,w.trees[0].y+25),true);
    assert.equal(w.objects.filter(o=>o.t==='captureStall').length,n);
    assert.ok(!w.objects.some(o=>/^(hq|counter|vault|snowman)/.test(o.t)));
    for (const b of w.bases) {
      const center=w.trees[0], own=w.trees.find(t=>t.id===b.id);
      const expected = Math.atan2((center.y-12)/16-b.y,(center.x-8)/16-b.x);
      assert.ok(Math.abs(Math.atan2(b.shop.fy,b.shop.fx)-expected)<.001);
      assert.ok((own.x-(b.x*16+8))*b.shop.fx+(own.y-(b.y*16+12))*b.shop.fy>0);
      assert.ok(World.inHQ(b,b.x,b.y));
      assert.ok(w.objects.some(o=>o.t==='flag' && Math.hypot(o.x-b.x,o.y-b.y)<5));
    assert.ok(w.objects.filter(o=>o.t==='lamp' && Math.hypot(o.x-b.x,o.y-b.y)<5).length>=2);
      const queue = [[b.x,b.y]], seen = new Set();
      for (let i = 0; i < queue.length; i++) {
        const [x,y] = queue[i], key = y*w.w+x;
        if (x < 0 || y < 0 || x >= w.w || y >= w.h || seen.has(key) || !awayFromWalls(w,x*16+8,y*16+10)) continue;
        seen.add(key);
        queue.push([x+1,y],[x-1,y],[x,y+1],[x,y-1]);
      }
      for (const t of w.trees) assert.ok([...seen].some(i => Math.hypot(i%w.w*16+8-t.x, Math.floor(i/w.w)*16+10-t.y) <= Capture.RANGE), `${k} / ${n} / ${b.id} cannot reach ${t.id}`);
    }
  }
});

test('configured center count controls completion, with a last star that always slows its carrier', () => {
  for (const count of [4,24]) {
    const r=room('capture',false,count),g=r.game;
    const a=g.pos.get(1), center=g.world.trees[0], home=g.world.trees.find(t=>t.id==='a');
    assert.equal(g.capture.center.items.length,count+1);
    assert.equal(Capture.view(r,1).trees.find(t=>t.id==='a').goal,count);
    battle(r);
    for(let i=0;i<=count;i++) {
      Object.assign(a,{x:center.x,y:center.y+26});
      assert.ok(Game.action(r,1,'ornamentDetach',{id:'center'}).ok);
      Capture.tick(r,Date.now()+2000);
      assert.equal(a.ornaments[0].star,i===count);
      assert.equal(Capture.speed(a),i===count ? .52 : .98);
      if(i===count) assert.equal(Capture.speed({ornaments:[{star:true,free:true}]}),.52);
      Object.assign(a,{x:home.x,y:home.y+26});
      Capture.tick(r,Date.now()+2000);
      assert.equal(Capture.view(r,1).trees.find(t=>t.id==='a').complete,i===count);
    }
    assert.equal(Game.battleResult(r).ranking[0].pts,count+3);
    r.cfg.capture.ornamentCount=10;
    g.round++; Game.prepareCaptureRound(r);
    assert.equal(g.capture.center.items.length,count+1);
  }
});

test('capture starts with salary, upgrades capacity, enforces one winner per ornament and clears the trees each round', () => {
  const r = room(), g = r.game, [a,b,c] = [1,2,3].map(id => g.pos.get(id));
  const stash = g.capture.center, loc = g.world.trees.find(t => t.id === 'center');
  assert.equal(Eco.invOf(r,1).gold, 7000);
  assert.ok(Object.values(g.capture.teams).every(t=>t.items.length===0));
  assert.equal(stash.items.length, 15);
  assert.equal(Game.action(r,1,'deposit',{amount:1000}).ok, false);
  assert.equal(Game.action(r,1,'upgrade',{stat:'bag'}).ok, false);
  assert.ok(Game.action(r,1,'upgrade',{stat:'ornamentCarry'}).ok);
  assert.equal(Game.action(r,1,'upgrade',{stat:'treeValue'}).ok, false);
  assert.ok(Game.action(r,1,'upgrade',{stat:'treeGuard'}).ok);
  assert.equal(Eco.meView(r,2).growth.treeGuard, 2);
  battle(r);
  Object.assign(a,{x:loc.x,y:loc.y+25});
  assert.equal(Game.action(r,1,'dig',{}).error,'돌바닥에서는 눈을 팔 수 없어요');
  const take = uid => Game.action(r,uid,'ornamentDetach',{id:'center'});
  for (const s of [a,b]) Object.assign(s,{x:loc.x,y:loc.y+28});
  assert.ok(take(1).ok && take(2).ok);
  Capture.tick(r,Date.now()+2000);
  assert.equal(stash.items.length,14);
  assert.equal(a.ornaments.length,1); assert.equal(b.ornaments?.length || 0,0);
  assert.equal(Game.action(r,1,'throw',{dx:1,dy:0}).ok,false);
  assert.equal(Capture.speed(a),.98);
  assert.ok(take(1).ok); Capture.tick(r,Date.now()+2000);
  assert.equal(a.ornaments.length,2); assert.equal(Capture.speed(a),.94);
  assert.equal(take(1).ok,false);
  Capture.spill(r,1,a,() => false);
  const [first,second] = g.capture.drops;
  assert.notEqual(first.id,second.id);
  for (const [uid, p, d, speed] of [[2,b,first,.98],[3,c,second,1]]) {
    Object.assign(p,d);
    assert.ok(Game.action(r,uid,'ornamentPickup',{id:d.id}).ok);
    assert.equal(Capture.speed(p),speed);
  }
  const own = id => g.world.trees.find(t => t.id === id);
  Object.assign(c,{x:own('b').x,y:own('b').y+24});
  Capture.tick(r,Date.now());
  assert.equal(c.ornaments.length,0);
  // After the 12 remaining normal ornaments are gone, the star is the only available target.
  for (let i=0;i<13;i++) {
    assert.ok(take(1).ok); Capture.tick(r,Date.now()+2000);
    assert.equal(a.ornaments[0].star,i===12);
    a.ornaments = [];
  }
  assert.equal(stash.items.length,0);
  const round = Game.battleResult(r);
  assert.equal(round.winner,'b');
  assert.equal(round.ranking[0].pts,1);
  assert.equal(round.ranking[0].tree.items.reduce((v,o)=>v+o[4],0),round.ranking[0].pts);
  const oldSeed = g.world.seed, oldGold = Eco.invOf(r,1).gold, winnerGold = Eco.invOf(r,3).gold;
  g.round++; Game.prepareCaptureRound(r);
  assert.notEqual(g.world.seed,oldSeed);
  assert.equal(g.capture.center.items.length,15);
  assert.equal(g.capture.teams.a.items.length,0);
  assert.equal(g.capture.teams.b.items.length,0);
  assert.equal(Eco.invOf(r,1).gold,oldGold);
  assert.equal(Eco.invOf(r,3).gold,winnerGold+2000);
  assert.equal(Eco.meView(r,2).growth.treeGuard,2);
});

test('stealing from a protected team tree takes longer and leaving range cancels progress', () => {
  const r=room(),g=r.game;
  const guard=Capture.upgrades.treeGuard;
  assert.ok(Game.action(r,1,'upgrade',{stat:'treeGuard'}).ok);
  battle(r);
  const home=g.world.trees.find(t=>t.id==='a'), p=g.pos.get(3);
  g.capture.teams.a.items.push(g.capture.center.items.shift());
  const near={x:home.x,y:home.y+25};
  Object.assign(p,near);
  assert.ok(Game.action(r,3,'ornamentDetach',{id:'a'}).ok);
  let u=Capture.view(r,3).unhook;
  assert.equal(u.endsAt-u.startsAt,guard.detachMs+guard.step);
  assert.equal(Capture.view(r,1).unhook,null);
  Capture.tick(r,u.startsAt+guard.detachMs);
  assert.equal(g.capture.teams.a.items.length,1);
  p.y+=Capture.RANGE;
  Capture.tick(r,u.endsAt-1);
  assert.equal(Capture.view(r,3).unhook,null);
  assert.equal(g.capture.teams.a.items.length,1);
  Object.assign(p,near);
  assert.ok(Game.action(r,3,'ornamentDetach',{id:'a'}).ok);
  Capture.tick(r,p.unhook.endsAt);
  assert.equal(g.capture.teams.a.items.length,0);
  assert.equal(p.ornaments.length,1);
});

test('central star detaches last; wiring a full fir emits one completion and preserves the scored star', () => {
  const r=room(),g=r.game;
  assert.ok(Game.action(r,1,'upgrade',{stat:'treeGuard'}).ok);
  assert.equal(Capture.view(r,2).trees.find(t=>t.id==='a').guard,2);
  battle(r);
  const player=g.pos.get(1), center=g.world.trees.find(t=>t.id==='center'), home=g.world.trees.find(t=>t.id==='a');
  const team=g.capture.teams.a;
  for (let i=0;i<=14;i++) {
    Object.assign(player,{x:center.x,y:center.y+28});
    assert.ok(Game.action(r,1,'ornamentDetach',{id:'center'}).ok);
    assert.equal(Capture.view(r,2).trees[0].stripping[2],i);
    Capture.tick(r,Date.now()+2000);
    assert.equal(player.ornaments[0].star,i===14);
    assert.equal(player.ornaments[0].slot,i);
    Object.assign(player,{x:home.x,y:home.y+28});
    Capture.tick(r,Date.now()+2100);
    assert.equal(team.items.some(o=>o.star),i===14);
  }
  assert.equal(new Set(team.items.filter(o=>!o.star).map(o=>o.slot)).size,14);
  assert.equal(g.fx.filter(f=>f.k==='treeChange'&&f.op==='detach').length,15);
  assert.equal(g.fx.filter(f=>f.k==='treeChange'&&f.op==='attach').length,15);
  assert.equal(g.fx.filter(f=>f.k==='treeComplete').length,1);
  Capture.tick(r,Date.now()+2200);
  assert.equal(g.fx.filter(f=>f.k==='treeComplete').length,1);
  const row=Capture.rows(r,true).find(t=>t.id==='a');
  assert.equal(row.points,17);
  assert.deepEqual(row.tree.items.map(o=>o[4]),[...Array(14).fill(1),3]);
  assert.equal(row.tree.complete,true);
  assert.equal(Game.battleResult(r).ranking[0].total,17);
  g.round++; Game.prepareCaptureRound(r);
  assert.equal(g.capture.teams.a.items.length,0);
  assert.equal(g.capture.teams.b.items.filter(o=>o.star).length,0);
  assert.equal(Game.battleResult(r).ranking[0].total,17);
  assert.equal(Game.finalStandings(r).sides[0].points,17);
});

test('optional snowman survival awards one bonus without ending combat or replacing contribution', () => {
  const r = room('original',true), g = r.game;
  battle(r);
  Eco.addStat(r,1,'dmg',10000);
  g.snowmen.a = 0; Game.tick(r);
  g.snowmen.b = 0; Game.tick(r);
  assert.equal(g.tiebreak,null);
  assert.equal(g.ending,false);
  assert.ok(Combat.battleDeadline(r));
  Combat.kill(r,3,1,'basic');
  const res = Combat.result(r);
  assert.deepEqual(res.winners,['a']);
  assert.equal(res.ranking.find(row=>row.id==='b').survivalBonus,1);
  assert.ok(res.ranking[0].pts >= 9);
});

for (const survival of [false,true]) test(`deadline starts a full-health team wipe duel and a single final raid (survival points ${survival})`, async () => {
  const r = room('original',survival), g = r.game;
  battle(r);
  r.cfg.snowman.meltTotalPct = 100;
  let ends = 0, loots = 0;
  r.endBattle = () => ends++;
  r.shortenBattle = sec => { assert.equal(sec,30); loots++; };
  Eco.vaultOf(r,'a').gold = 10000;
  g.snowmen.a = .001; g.snowmen.b = 30;
  Object.assign(g.pos.get(1),{hp:1,freezeUntil:Date.now()+10000});
  Object.assign(g.pos.get(2),{hp:0,dead:true,respawnAt:Infinity});
  Game.tick(r);
  assert.equal(g.tiebreak,null);
  assert.deepEqual(Combat.snapExtra(r,3).members.a, [[1,0],[2,2]]);
  assert.ok(Game.battleDeadline(r));
  assert.equal(g.phaseEndsAt,null);
  assert.deepEqual(g.tiebreak.sides,['a','b']);
  for (const [uid,s] of g.pos) {
    assert.equal(s.hp,Combat.maxHp(r,uid));
    assert.equal(s.dead,false);
    assert.equal(s.freezeUntil,0);
  }
  Combat.kill(r,1,3,'basic'); Game.tick(r);
  assert.equal(g.pos.get(1).respawnAt,Infinity);
  assert.equal(g.pos.get(1).dead,true);
  assert.equal(Combat.elimOf(r,2),false);
  assert.equal(g.ending,false);
  Combat.kill(r,2,3,'basic');
  await new Promise(setImmediate);
  assert.equal(ends,0);
  assert.equal(loots,1);
  assert.equal(g.lootWindow,true);
  assert.equal(Combat.throwBall(r,3,{dx:1}).ok,false);
  assert.equal(Game.battleDeadline(r),false);
  assert.equal(loots,1);
  const result = Combat.result(r);
  assert.equal(result.winner,'b');
  assert.equal(result.tiebreak,true);
  assert.equal(result.ranking[0].place,1);
  if (survival) assert.deepEqual(result.ranking.map(t=>t.pts),[1,0]);
});
