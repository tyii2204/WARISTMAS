// Run with isolated DATA_DIR and PORT, like the other preview checks.
const assert = require('node:assert/strict');
const { chromium } = require('/usr/local/lib/node_modules/playwright');
const Rooms = require('../server/rooms');
const Game = require('../server/game');
const Combat = require('../server/combat');
const Capture = require('../server/capture');
const Auth = require('../server/auth');
const World = require('../public/js/worldgen');
const Eco = require('../server/economy');
const config = require('../server/config');
const Profile = require('../server/profile');
require('../server/index');
const base = `http://localhost:${process.env.PORT}`;
const emit = (p, event, payload = {}) => p.evaluate(([e, data]) => new Promise((resolve, reject) => WGame.G.socket.timeout(5000).emit(e, data, (err, r) => err ? reject(err) : resolve(r))), [event, payload]);
const phase = (p, name) => p.waitForFunction(name => document.body.dataset.phase === name && !!WGame.G.me, name);
const wait = async fn => { for (let n=0;n<180;n++) { if (fn()) return; await new Promise(r => setTimeout(r,35)); } throw Error('condition did not become true'); };

(async () => {
  const browser = await chromium.launch({ args:['--no-sandbox','--disable-background-timer-throttling','--disable-renderer-backgrounding'] });
  const errors = [];
  try {
    const users = await Promise.all(['CaptureDesk','CaptureTouch'].map(username => fetch(base+'/api/register', {
      method:'POST', headers:{'content-type':'application/json'}, body:JSON.stringify({username,password:'isolated-preview-check'})
    }).then(r => r.json())));
    const [desk, touch] = await Promise.all(users.map(async (u,i) => {
      assert.ok(u.ok,u.error);
      const p = await browser.newPage(i ? { viewport:{width:844,height:390}, isMobile:true, hasTouch:true } : { viewport:{width:1280,height:760} });
      p.setDefaultTimeout(10000); p.on('pageerror', e => errors.push(e.stack));
      await p.addInitScript(token => localStorage.setItem('waristmas_token', token),u.token);
      await p.goto(base); await p.locator('#btn-start').click(); await p.waitForFunction(() => WGame.G.socket?.connected);
      return p;
    }));
    const [a,b] = users.map(u => u.user.id), admin = {...users[0].user,isAdmin:true};
    await desk.locator('#btn-create').click();
    await desk.locator('.rule-card[data-rule=capture]').waitFor();
    const checkCards = async p => {
      assert.equal(await p.locator('#rule-title').textContent(),'모드 선택');
      const [original,capture] = await p.locator('.rule-card').evaluateAll(cards => cards.map(card => card.getBoundingClientRect().height));
      assert.ok(original > capture);
      await p.waitForFunction(() => [...document.querySelectorAll('.rule-card img')].every(img => img.complete && img.naturalWidth > 0 && img.src.endsWith('.svg')));
    };
    await checkCards(desk);
    await desk.screenshot({path:'/tmp/opencode/capture-cards-desktop.png'});
    await touch.locator('#btn-create').tap(); await touch.locator('.rule-card[data-rule=capture]').waitFor();
    await checkCards(touch);
    await touch.screenshot({path:'/tmp/opencode/capture-cards-mobile.png'});
    await touch.locator('#modal-rule [data-close]').tap();
    await touch.locator('#btn-create').tap();
    await touch.locator('.rule-card[data-rule=original]').tap();
    assert.equal(await touch.locator('#rf-mode').isVisible(),true);
    await touch.locator('#modal-room [data-close]').tap();
    await desk.locator('.rule-card[data-rule=capture]').click();
    assert.equal(await desk.locator('#rf-mode').isVisible(),false);
    await desk.locator('#rf-name').fill('트리 테스트'); await desk.locator('#rf-submit').click();
    await desk.locator('#lobby-badges').getByText('쟁탈전').waitFor();
    const id = (await emit(desk,'room:state')).state.id;
    await touch.locator('#screen-rooms').getByText('트리 테스트', { exact:true }).waitFor();
    await touch.locator('.room-card.room-capture').getByText('트리 테스트').waitFor();
    const adminPage=await browser.newPage({viewport:{width:1280,height:760}});
    adminPage.on('pageerror',e=>errors.push(e.stack));
    assert.ok(Auth.createUser('GroveTester','isolated-preview-admin',true).ok);
    await adminPage.goto(base+'/admin');
    await adminPage.locator('#lg-user').fill('GroveTester'); await adminPage.locator('#lg-pw').fill('isolated-preview-admin');
    await adminPage.locator('#login-form button').click();
    const toggle=adminPage.locator('#s-capture-enabled');
    await toggle.selectOption('0'); await adminPage.locator('#btn-save').click();
    await wait(()=>config.getConfig().settings.capture.items.enabled.value===0);
    await touch.locator('#btn-create').tap();
    await touch.getByText('쟁탈전 방 만들기는 지금 꺼져 있어요.').waitFor();
    assert.equal(await touch.locator('.rule-card[data-rule=capture]').isVisible(),false);
    assert.equal((await emit(touch,'room:create',{name:'닫힌 쟁탈전',variant:'capture'})).ok,false);
    await touch.locator('#modal-rule [data-close]').tap();
    assert.ok((await emit(touch,'room:join',{roomId:id})).ok);
    await adminPage.reload(); await toggle.waitFor();
    assert.equal(await toggle.inputValue(),'0');
    const count=adminPage.locator('#s-capture-ornamentCount');
    await count.fill('18');
    await toggle.selectOption('1'); await adminPage.locator('#btn-save').click();
    await wait(()=>config.getConfig().settings.capture.items.enabled.value===1 && config.getValues().capture.ornamentCount===18);
    await adminPage.reload(); await count.waitFor();
    assert.equal(await count.inputValue(),'18');
    await adminPage.close();
    const r = Rooms.rooms.get(id);
    Object.assign(r.cfg.room,{startCountdownSec:0,teamMinPerTeam:1});
    assert.ok((await emit(touch,'room:ready',{ready:true})).ok);
    await desk.locator('#btn-gamestart').click();
    await Promise.all([phase(desk,'prepare'),phase(touch,'prepare')]);
    const g = r.game, [one,two] = [g.pos.get(a),g.pos.get(b)], mine = r.players.get(a).team, opp = r.players.get(b).team;
    assert.equal(g.phase,'prepare'); assert.equal(r.settings.battleSec,150);
    assert.equal(g.capture.center.items.length,15); // The open room keeps its settings.
    assert.equal(Eco.invOf(r,a).gold,7000);
    await desk.waitForFunction(()=>WGame.G.capture?.trees.some(t=>t.id!=='center'));
    assert.ok(await desk.evaluate(()=>WGame.G.capture.trees.filter(t=>t.id!=='center').every(t=>t.items.length===0)));
    const firstNight=g.night;
    await desk.evaluate(()=>{
      const fill=CanvasRenderingContext2D.prototype.fill, gate=Art.closedGate;
      window.captureHqDraws=0;
      CanvasRenderingContext2D.prototype.fill=function (...args) {
        if (args[0]==='evenodd' && this.fillStyle==='rgba(9, 19, 42, 0.25)') window.captureHqDraws++;
        return fill.apply(this,args);
      };
      Art.closedGate=function (...args) { window.captureHqDraws++; return gate.apply(this,args); };
    });
    for (const night of [false,true]) {
      await desk.evaluate(n=>{ WGame.G.forceNight=n; },night);
      await desk.waitForFunction(n=>WGame.G.night===n && WGame.G.flakes.length>0,night);
      await desk.screenshot({path:`/tmp/opencode/solstice-prepare-${night?'night':'day'}.png`});
    }
    assert.equal(await desk.evaluate(()=>window.captureHqDraws),0);
    await desk.evaluate(()=>{ WGame.G.forceNight=false; });
    await desk.locator('#btn-prepare-shop').click();
    assert.equal(await desk.locator('[data-stab=vault]').isVisible(),false);
    await desk.locator('[data-stab=tree]').click();
    const treePreview=desk.locator('.shop-tree-scene canvas');
    const before=await treePreview.evaluate(cv=>cv.toDataURL());
    await desk.locator('[data-upgrade=treeGuard]').click();
    await desk.getByText('장식 보호 · 2단계',{exact:true}).waitFor();
    assert.notEqual(await treePreview.evaluate(cv=>cv.toDataURL()),before);
    await desk.screenshot({path:'/tmp/opencode/grove-upgrade-desktop.png'});
    await desk.locator('[data-stab=upgrade]').click();
    await desk.locator('[data-upgrade=ornamentCarry]').click();
    await desk.getByText('장식 운반 한도 · 2단계',{exact:true}).waitFor();
    await desk.keyboard.press('e');
    await touch.locator('#btn-prepare-shop').tap();
    await touch.locator('[data-stab=upgrade]').tap();
    await touch.locator('[data-upgrade=ornamentCarry]').tap();
    await touch.getByText('장식 운반 한도 · 2단계',{exact:true}).waitFor();
    await touch.locator('#modal-shop [data-close]').tap();
    assert.ok(Rooms.adminSkipPhase(admin).ok);
    await Promise.all([phase(desk,'battle'),phase(touch,'battle')]);
    await desk.waitForFunction(()=>document.querySelector('.game-center').classList.contains('fade'));
    await desk.screenshot({path:'/tmp/opencode/snowbound-base-1.png'});
    const center = g.world.trees.find(t => t.id === 'center'), home = g.world.trees.find(t => t.id === opp);
    const point = (t,bias) => {
      for (const dy of [26,22,32,-26]) for (const dx of [bias,bias+8,bias-8]) {
        const x=t.x+dx,y=t.y+dy;
        if (!World.feetBlocked(g.world,x,y) && !World.inWater(g.world,x,y) && Math.hypot(dx,dy)<40) return {x,y};
      }
      throw Error('no walkable interaction point');
    };
    Object.assign(one,point(center,0));
    await desk.locator('#btn-act').getByText('장식 떼기').waitFor();
    await desk.waitForFunction(()=>{
      const {me,cam,projection}=WGame.G;
      return projection && Math.abs(me.y-12-cam.y-innerHeight/(projection.zoom||WGame.G.zoom)/2)<4;
    });
    await desk.keyboard.press('e');
    await desk.waitForFunction(()=>WGame.G.capture.trees[0].stripping?.[2]===0);
    await desk.locator('#cargo-hud').getByText('장식 1/2개 · 우리 팀 트리로').waitFor();
    assert.ok(await desk.evaluate(uid=>WGame.G.capture.carrying[uid]?.length===1,a));
    // Tap on the touch player to start detaching, then intercept the carrier with the actual tackle.
    Object.assign(two,point(center,12));
    await touch.locator('#btn-act').getByText('장식 떼기').waitFor();
    await touch.locator('#btn-act').tap();
    await wait(() => g.capture.center.items.length === 13);
    await desk.locator('#big-banner').waitFor({state:'hidden'});
    await desk.screenshot({path:'/tmp/opencode/grove-center-desktop.png'});
    assert.equal(await emit(desk,'game:act',{name:'throw',dx:1,dy:0}).then(r=>r.ok),false);
    const valid = (x,y) => !World.feetBlocked(g.world,x,y) && !World.inWater(g.world,x,y);
    let pair;
    for (let y=160;y<g.world.h*16-160&&!pair;y+=16) for (let x=150;x<g.world.w*16-150&&!pair;x+=16) {
      if ([0,8,16,24,32,40,48].every(i => valid(x+i,y))) pair={x,y};
    }
    assert.ok(pair);
    Object.assign(two,pair,{dir:3}); Object.assign(one,{x:pair.x+28,y:pair.y,downUntil:0});
    assert.ok((await emit(touch,'game:act',{name:'tackle',dx:1,dy:0})).ok);
    await wait(() => g.capture.drops.length===1 && !one.ornaments.length);
    await wait(() => !two.slide);
    const d=g.capture.drops[0];
    Object.assign(two,{x:d.x,y:d.y});
    await touch.locator('#btn-act').getByText('장식 줍기').waitFor();
    await touch.locator('#btn-act').tap();
    await wait(() => !g.capture.drops.length);
    assert.equal(two.ornaments.length,2); assert.ok(two.ornaments.some(o=>o.free));
    await touch.locator('#cargo-hud').getByText('장식 2/2개 · 우리 팀 트리로').waitFor();
    await touch.screenshot({path:'/tmp/opencode/capture-battle-mobile.png'});
    Object.assign(two,point(home,0));
    await wait(() => g.capture.teams[opp].items.length===2);
    // Speed up the remaining detach timers, using the same server actions and delivery rules.
    for (let n=0;n<12;n+=2) {
      Object.assign(two,point(center,0));
      for (let j=0;j<2;j++) {
        assert.ok(Capture.act(r,b,'ornamentDetach',{id:'center'}).ok);
        Capture.tick(r,Date.now()+1800);
        assert.ok(two.ornaments.every(o=>!o.star));
      }
      Object.assign(two,point(home,0)); Capture.tick(r,Date.now()+1800);
    }
    assert.ok(g.capture.center.items[0].star);
    assert.equal(g.capture.teams[opp].items.some(o=>o.star),false);
    Object.assign(two,point(center,0));
    await touch.locator('#btn-act').getByText('별 떼기').waitFor();
    await touch.locator('#btn-act').tap();
    await wait(()=>two.ornaments.some(o=>o.star));
    await touch.locator('#cargo-hud').getByText('큰 별 운반 중 · 이동 속도가 느려져요').waitFor();
    await touch.screenshot({path:'/tmp/opencode/starlight-carry.png'});
    Object.assign(two,point(home,0));
    await touch.locator('#final-kill-banner').getByText(/트리 완성!/).waitFor();
    await touch.locator('#hud-snow .mine').getByText('현재 17승점',{exact:true}).waitFor();
    assert.equal(await touch.locator('#screen-game.finisher-active').count(),0);
    await touch.screenshot({path:'/tmp/opencode/grove-complete-mobile.png'});
    assert.ok(Rooms.adminSkipPhase(admin).ok);
    await desk.getByText('쟁탈전 라운드 정산',{exact:true}).waitFor();
    await desk.locator('#btn-result-skip').waitFor();
    await desk.locator('.capture-result-tree .ct-count span').getByText('+1',{exact:true}).first().waitFor();
    await touch.locator('#btn-result-skip').tap();
    await touch.locator('.capture-result-tree.mine .ct-count b').getByText('17',{exact:true}).waitFor();
    await touch.locator('.capture-result-tree.mine .ct-complete').waitFor();
    const mobileTree = await touch.locator('.capture-result-tree.mine canvas').boundingBox();
    const mobileBody = await touch.locator('.result-body').boundingBox();
    assert.ok(mobileTree.y >= mobileBody.y && mobileTree.y + mobileTree.height <= mobileBody.y + mobileBody.height + 1);
    await touch.screenshot({path:'/tmp/opencode/grove-result-mobile.png'});
    await desk.locator('.capture-result-tree .ct-count b').getByText('17',{exact:true}).waitFor();
    await desk.screenshot({path:'/tmp/opencode/capture-result-desktop.png',animations:'disabled'});
    assert.equal(g.results[0].winner,opp);
    assert.ok((await emit(desk,'room:next')).ok && (await emit(touch,'room:next')).ok);
    await wait(() => g.round===2);
    assert.equal(g.night,!firstNight);
    assert.equal(g.world.captureMap,'별빛 장터'); assert.equal(g.capture.teams[mine].items.length,0);
    assert.equal(g.capture.teams[opp].items.length,15); assert.equal(Eco.invOf(r,b).gold,36300);
    await Promise.all([desk,touch].map(p=>p.emulateMedia({reducedMotion:'reduce'})));
    for(let n=2;n<=3;n++) {
      assert.ok(Rooms.adminSkipPhase(admin).ok);
      await phase(desk,'battle');
      await desk.waitForFunction(()=>document.querySelector('.game-center').classList.contains('fade'));
      await desk.screenshot({path:`/tmp/opencode/snowbound-base-${n}.png`});
      const tree = g.world.trees[0];
      Object.assign(g.pos.get(a),point(tree,0));
      await desk.waitForFunction(y=>Math.abs(WGame.G.me.y-y)<8,point(tree,0).y);
      await desk.screenshot({path:`/tmp/opencode/grove-map-${n}.png`});
      assert.ok(Rooms.adminSkipPhase(admin).ok);
      if(n===2) { await emit(desk,'room:next'); await emit(touch,'room:next'); }
      else assert.ok(Rooms.adminSkipPhase(admin).ok);
    }
    await desk.getByText('쟁탈전 최종 순위',{exact:true}).waitFor();
    await desk.locator('.capture-result-tree .ct-count b').getByText('51',{exact:true}).waitFor();
    await desk.locator('.capture-result-tree .ct-complete').waitFor();
    assert.equal(Profile.leaderboard(0,5,'capture').rows.find(u=>u.name==='CaptureTouch').score,1700);
    assert.equal(Profile.leaderboard(0,5,'team').total,0);
    await desk.locator('#btn-result-next').click();
    await touch.locator('#btn-lobby-leave').tap(); await touch.locator('#confirm-yes').tap();
    await desk.locator('#btn-lobby-leave').click(); await desk.locator('#confirm-yes').click();
    await desk.locator('#screen-rooms.active').waitFor();
    // Default off and enabled rooms snapshot the setting at creation.
    const normal = await emit(desk,'room:create',{name:'기존 팀전',mode:'team'});
    assert.equal(Rooms.rooms.get(normal.roomId).settings.survival,false);
    await desk.locator('#btn-lobby-leave').click(); await desk.locator('#confirm-yes').click();
    await desk.locator('#screen-rooms.active').waitFor();
    config.getConfig().settings.phase.items.snowmanSurvival.value = 1;
    const sr = await emit(desk,'room:create',{name:'생존 승점 팀전',mode:'team'});
    assert.ok((await emit(touch,'room:join',{roomId:sr.roomId})).ok);
    const s = Rooms.rooms.get(sr.roomId);
    Object.assign(s.cfg.room,{startCountdownSec:0,teamMinPerTeam:1});
    assert.ok((await emit(touch,'room:ready',{ready:true})).ok);
    assert.ok((await emit(desk,'room:start')).ok);
    await phase(desk,'gather');
    assert.ok(Rooms.adminSkipPhase(admin).ok && Rooms.adminSkipPhase(admin).ok);
    await phase(desk,'battle');
    assert.ok(Rooms.adminSkipPhase(admin).ok); assert.equal(s.game.phase,'battle');
    const sa=s.players.get(a).team, sb=s.players.get(b).team;
    const [p1,p2] = [a,b].map(uid => s.game.pos.get(uid));
    p1.hp = 5; Object.assign(p2,{hp:0,dead:true,respawnAt:Infinity});
    s.game.snowmen[sa] = s.game.snowmen[sb] = 0;
    await Promise.all([desk,touch].map(p => p.locator('#hud-timer').getByText('단판 생존전',{exact:true}).waitFor()));
    assert.equal(p1.hp,Combat.maxHp(s,a)); assert.equal(p2.hp,Combat.maxHp(s,b));
    assert.equal(p2.dead,false);
    assert.ok(Rooms.adminSkipPhase(admin).ok); assert.equal(s.game.phase,'battle');
    Combat.kill(s,a,b,'basic');
    await desk.getByText('단판 생존전 라운드 정산',{exact:true}).waitFor();
    assert.equal(s.game.results[0].winner,sb);
    assert.equal(await desk.locator('#result-personal-section').isVisible(),false);
    assert.equal(await desk.locator('.round-meter').count(),0);
    await desk.locator('.simple-score').waitFor();
    await emit(touch,'room:leave'); await emit(desk,'room:leave');
    assert.deepEqual(errors,[]);
    console.log('Desktop + touch: mode, 7,000G/shop, detach, tackle, pickup, delivery, settlement, next salary/map, separated ranking, survival overtime and number-only result');
  } finally { await browser.close(); }
})().then(()=>process.exit(0),e=>{console.error(e);process.exit(1);});
