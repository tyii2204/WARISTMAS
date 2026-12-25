/**
 * game.js — 2단계 클라이언트: 탑다운 맵 렌더링 + 이동 + 미니맵 + 조이스틱
 * ---------------------------------------------------------------
 * - 서버가 보내는 맵(game:world)을 받아 바닥을 한 장의 큰 그림으로 미리 그려 둡니다.
 * - 위치(game:snap)는 서버 기준. 내 캐릭터는 바로 반응하도록 화면에서 먼저 움직이고(예측) 서버 위치에 맞춰 보정합니다.
 * - 다른 사람은 새 위치를 받는 즉시 적용하고 다음 위치가 올 때까지 이동 속도로 전진합니다.
 * - 조작: WASD / 방향키, 모바일은 화면 왼쪽 아무 곳이나 누르면 그 자리에 조이스틱이 생김. M = 미니맵 크게.
 * - E = 눈더미 파기 또는 상점 열기, 스페이스 = 태클, I = 가방.
 * - 본부 지붕은 내가 본부 안에 들어가면 사라져서 안이 보입니다.
 * - 나무 뒤에 들어가면 나무가 반투명해져 숨어도 보입니다. 풀숲 안에 있으면 내 캐릭터는 반투명, 다른 팀은 아예 안 보임.
 */
(function () {
  const T = 16;
  const G = {
    world: null, ground: null, mini: null, socket: null, getState: null,
    snaps: [], tracks: new Map(), me: null, input: { x: 0, y: 0 }, keys: new Set(), joy: null,
    names: {}, colors: {}, speed: 80, zoom: 3, cam: { x: 0, y: 0 }, follow: null,
    flakes: [], lastSend: 0, sentX: 0, sentY: 0, anim: {}, running: false, snowmen: {},
    piles: [], dig: null, pops: [], hooks: {},
    // 4단계 전투
    balls: [], fx: [], bm: null, ballSel: 'basic', mouse: null, mouseDown: false, aimTouch: null, ultMode: false,
    // 6단계: 기력·달리기·태클·덫, 발자국, 맞는 연출, 모아 던지기
    my: null, traps: [], steps: [], hurt: {}, charge: null, run: false, digFx: [], lastStep: {}
  };
  const cv = document.getElementById('world');
  const ctx = cv.getContext('2d');
  const unhookPanel = document.getElementById('tree-unhook');
  const unhookProgress = unhookPanel.querySelector('progress');
  const view = Art.mk(10, 10), vctx = view.getContext('2d');   // 원본 해상도 화면 (나중에 확대)

  // ---------------------------------------------------------- 연결
  function bind(socket, getState) {
    G.socket = socket; G.getState = getState;
    socket.on('game:world', onWorld);
    socket.on('game:snap', (s) => {
      if (!G.world) return;
      const state = getState();
      // Result snapshots reset player HP/positions. Keep the last battle frame during the finishing shot.
      if (G.finisher?.until > performance.now() && state.room?.game?.phase === 'result') return;
      const received = performance.now();
      const newTracks = new Map();
      for (const p of s.p) newTracks.set(p[0], WinterMotion.updateRemote(G.tracks.get(p[0]), p, received, blocked));
      G.tracks = newTracks;
      G.snaps.push(s); if (G.snaps.length > 2) G.snaps.shift();
      G.snowmen = s.sm || {};
      G.scores = s.scores || [];
      G.members = s.members || {};
      G.capture = s.capture || null;
      G.my = s.my || G.my; G.traps = s.tr || []; G.drops = s.dr || [];
      const meId = state.user && state.user.id;
      onBattleSnap(s, meId);
      const mine = s.p.find(p => p[0] === meId);
      if (mine && G.me) {
        if (mine[9] & FL.slide) G.ackSlide = true;
        else if (G.ackSlide) { G.slideUntil = 0; G.ackSlide = false; }
        // 작은 위치 차이는 패킷이 도착하는 순간이 아니라 렌더 프레임에 나눠 보정한다.
        const dx = mine[1] - G.me.x, dy = mine[2] - G.me.y, d = Math.hypot(dx, dy);
        if (d > 40) { G.me.x = mine[1]; G.me.y = mine[2]; G.meCorrection = null; }
        else G.meCorrection = d > .35 ? { x: dx, y: dy } : null;
        G.me.bush = !!mine[5];
      } else if (mine && !G.me) G.me = { x: mine[1], y: mine[2], dir: mine[3], bush: !!mine[5] };
      if (mine && G.dig && !mine[6] && Date.now() > G.dig.endsAt + 600) G.dig = null;
    });
    socket.on('game:piles', (list) => applyPiles(list));
    socket.on('game:dug', (d) => {
      G.dig = null;
      if (d.ammo != null) { if (d.ammo) { G.hooks.onMsg?.(`기본 눈덩이 ${d.ammo}개를 보충했어요`); Sfx.play('dug'); } return; }
      if (G.me && (d.count || d.drop.kind === 'empty')) G.pops.push({ x: G.me.x, y: G.me.y - 30, t0: performance.now(), drop: d.drop, count: d.count });
      if (G.hooks.onDug) G.hooks.onDug(d.drop, d.count);
    });
    socket.on('game:digCancel', (d) => { G.dig = null; if (d && d.why && G.hooks.onMsg) G.hooks.onMsg(d.why); });
    socket.on('game:remind', name => G.hooks.onMsg?.(`${name} 님이 준비완료를 기다려요!`));
    socket.on('game:emote', ({ uid, emoji }) => { (G.emotes ||= {})[uid] = { emoji, until: performance.now() + 2200 }; });
  }

  function applyPiles(list) {
    const byId = new Map(G.piles.map(p => [p.id, p]));
    (list || []).forEach(([id, full]) => { const p = byId.get(id); if (p) p.full = !!full; });
    if (G.dig) { const p = byId.get(G.dig.pileId); if (p && !p.full) G.dig = null; }
  }

  function onWorld(w) {
    unhookPanel.hidden = true;
    cancelPad(); pad.index = null;
    G.world = w; G.colors = w.colors || {}; G.speed = w.speed || 80; G.me = null; G.snaps = [];
    G.follow = null; G.overview = false; G.capture = null; G.treeShakes = new Map(); G.ornamentGlows = new Map();
    G.tracks.clear(); G.meCorrection = null;
    G.ackSlide = false; G.slideUntil = 0; G.slideDir = null;
    resize();
    G.solid = w.solid; G.bushMap = w.bush;
    G.ground = Art.renderGround(w);
    G.lightMap = WinterLight.materials(w);
    G.mini = buildMini(w);
    document.getElementById('hud-minimap').style.setProperty('--map-ratio', `${w.w} / ${w.h}`);
    G.objects = w.objects.map(o => ({ ...o, wx: o.x * T, wy: o.y * T }));
    G.trees = G.objects.filter(o => o.t === 'tree' || o.t === 'bigtree' || o.t === 'cabin');
    G.roofs = G.objects.filter(o => o.t === 'hqroof');
    G.piles = (w.piles || []).map(([id, x, y, v]) => ({ t: 'pile', id, x, y, v, wx: x * T, wy: y * T, full: true }));
    G.steps = []; G.hurt = {}; G.traps = []; G.drops = []; G.digFx = []; G.charge = null;
    G.marks = []; G.parts = []; G.dmgPops = []; G.fxLights = []; G.streak = 0; G.lastKill = 0;
    G.waves = []; G.shake = G.recoil = G.ultGrade = G.confirmFlash = G.finisher = G.projection = null;
    G.bossHurt = -Infinity;
    G.actorTime = null; G.finishVisual = new Map(); G.confirmAt = -Infinity;
    finalBanner.classList.add('hidden');
    applyPiles(w.pileState);
    G.dig = null; G.pops = []; G.balls = []; G.ballTrails = new Map(); G.fx = []; G.bm = null; G.ultMode = false; G.loots = [];
    if (window.Sfx && w.audio) Sfx.setAdmin(w.audio);
    // 화면 밖 오브젝트를 빨리 거르기 위한 행 인덱스
    G.rows = Array.from({ length: w.h }, () => []);
    G.objects.forEach(o => { if (o.t !== 'hqroof') G.rows[Math.max(0, Math.min(w.h - 1, o.y))].push(o); });
    G.piles.forEach(o => G.rows[Math.max(0, Math.min(w.h - 1, o.y))].push(o));
    if (!G.running) { G.running = true; requestAnimationFrame(frame); }
  }

  // ---------------------------------------------------------- 전투: 스냅샷 받기
  const FL = { dead: 1, stun: 2, slow: 4, burn: 8, invuln: 16, loot: 32, down: 64, stuck: 128, run: 256, slide: 512, waterIce: 1024, freeze: 2048, knock: 4096 };
  const finalBanner = document.getElementById('final-kill-banner');
  const gameScreen = document.getElementById('screen-game');
  const finishHoldMs = 340, finishHitMs = 790, finishFallMs = 1270, finishTotalMs = 1940;
  const finisherMs = () => Math.max(0, (G.finisher?.until || 0) - performance.now());
  function onBattleSnap(s, meId) {
    const rt = performance.now();
    G.balls = (s.b || []).map(([id, x, y, type, dx, dy, sp, left, owner, rage]) => ({ id, x, y, type, dx, dy, sp, left, owner, rage, t0: rt }));
    G.bm = s.me || null; G.eliminated = s.el || []; G.duelSides = s.tb; G.lootWindow = !!s.lw;
    G.boss = s.boss || null; G.dummies = s.dummies || []; G.dummyLocked = s.tb || s.lw;
    G.vaultLooks = s.vaultLooks;
    G.keepers = s.keepers || []; G.alarms = s.alarms || []; G.alarmReceivedAt = rt;
    if ((G.charge || G.aimTouch || G.mouseDown) && (G.lootWindow || G.bm?.frozen || G.bm?.dead || G.bm?.elim || carried().length)) { G.charge = G.aimTouch = null; G.mouseDown = false; aimShow(null); }
    G.loots = (s.lt || []).map(([id, x, y, done, amount, coins]) => ({ id, x, y, done: !!done, amount, coins }));
    if (G.bm?.ammo && !(G.bm.ammo[G.ballSel] > 0)) {
      const rank = ['basic', 'stone', 'ice', 'firework', 'magma', 'frost'];
      const best = (G.world?.snowballs || []).filter(b => G.bm.ammo[b.id] > 0).sort((a, b) => rank.indexOf(b.id) - rank.indexOf(a.id) || b.price - a.price)[0];
      if (best) selectBall(best.id, true);
    }
    const near = (f) => f.x == null || (G.me ? Math.hypot(f.x - G.me.x, f.y - G.me.y) < 270 : f.x >= G.cam.x - 48 && f.x <= G.cam.x + view.width + 48 && f.y >= G.cam.y - 48 && f.y <= G.cam.y + view.height + 48);
    const decisive = (s.fx || []).findLast(f => f.k === 'finalkill' || f.k === 'treeComplete');
    if (decisive) {
      const reduced = reduceMotion.matches || decisive.k === 'treeComplete';
      G.finisher = { ...decisive, tree:decisive.k === 'treeComplete', at: rt, until: rt + (reduced ? 1250 : finishTotalMs), reduced, deferred: [],
        cam: { ...G.cam }, balls: G.balls };
      document.getElementById('streak-banner')?.classList.remove('show');
      finalBanner.querySelector('span').textContent = G.finisher.tree ? `트리 완성!${decisive.name ? ` · ${decisive.name}` : ''}` : '파이널 킬';
      finalBanner.classList.toggle('tree-finale', G.finisher.tree);
      if (G.finisher.tree) Sfx.play('win');
      else if (reduced) Sfx.play('finalKill');
    }
    (s.fx || []).forEach(f => {
      if (decisive && !G.finisher.tree && !G.finisher.reduced && f.v === decisive.v && f.by === decisive.by && f.b === decisive.b && ['hit', 'damage', 'kill', 'death'].includes(f.k)) {
        G.finisher.deferred.push(f); return;
      }
      f.t0 = rt;
      const isNear = near(f);
      if (f.k === 'treeChange' || f.k === 'treeComplete') {
        const central = f.side === 'center', tree=G.capture?.trees.find(t=>t.id===f.side);
        const [dx,dy] = CaptureArt.locate(f.item || [true,'#ffe679',0],central,tree?.goal);
        const z=CaptureArt.size(central,tree), complete=f.k==='treeComplete';
        G.treeShakes.set(f.side,{ at:rt, op:f.op, complete });
        if (f.op==='attach') {
          if (!G.ornamentGlows.has(f.side)) G.ornamentGlows.set(f.side,new Map());
          G.ornamentGlows.get(f.side).set(`${+f.item[0]}:${f.item[2]}`,rt);
        } else if (f.op==='detach') G.ornamentGlows.get(f.side)?.clear();
        if (!reduceMotion.matches && (isNear || complete)) {
          burst(f.x+dx*z,f.y+dy*z,complete ? 32 : 8,f.item?.[1] || '#ffe67d',complete ? 1.65 : .85,1.4);
          burst(f.x+dx*z,f.y+dy*z,complete ? 17 : 3,'#fff4c8',1,1);
        }
        if (isNear && !complete) Sfx.play(f.op==='attach' ? 'goldCount' : 'snowLand',{ count:true,pitch:660 });
        return;
      }
      feel(f, meId, isNear, rt, decisive?.v === f.v && decisive?.by === f.by && !!decisive);
      if (window.Sfx) {
        if (f.k === 'hit' && !f.structure && (isNear || f.by === meId || f.v === meId)) Sfx.play('crunch');
        if (f.k === 'hit' && (isNear || f.by === meId || f.v === meId) && specialBall(f.b)) Sfx.play('specialHit', { ball: f.b });
        else if (f.k === 'hit' && f.v === meId && f.b === 'ult') Sfx.play('ultHit');
        else if (f.k === 'hit' && f.by === meId && f.v !== meId) Sfx.play('hitConfirm');
        else if (f.k === 'hit' && f.v === meId) Sfx.play('hurt');
        else if (f.k === 'hit' && near(f)) Sfx.play(f.b === 'ult' ? 'boom' : 'hit');
        else if (f.k === 'splat' && near(f)) Sfx.play('snowLand');
        else if (f.k === 'boom' && near(f)) Sfx.play('boom');
        else if (f.k === 'respawn' && f.v === meId) Sfx.play('phase');
        if (f.k === 'tackle' && near(f)) Sfx.play('tackle');
        if (f.k === 'keeperThrow' && isNear) Sfx.play('throw');
        if (f.k === 'trapSet' && isNear && f.by !== meId) Sfx.play('trapSet');
        if (f.k === 'slide' && near(f)) Sfx.play('slide');
        if (f.k === 'trap' && (near(f) || f.v === meId || f.by === meId)) Sfx.play(f.t === 'trap_hole' ? 'hole' : 'trapIce');
      }
      if (f.k === 'hit' && f.v != null) G.hurt[f.v] = rt;
      if (f.k === 'hit' && f.boss) G.bossHurt = rt;
      if (f.k === 'dig') { const pile = G.piles.find(q => q.x * T + 8 === f.x && q.y * T + 10 === f.y); if (pile) pile.shakeT = rt; G.digFx.push({ x: f.x, y: f.y, t0: rt }); }
      if (f.k === 'trapSet' && isNear) { burst(f.x, f.y, reduceMotion.matches ? 4 : 15, '#b6edff', .65, .65); G.marks.push({ x: f.x, y: f.y, r: 8, c: '#9eddef', t0: rt, s: 0 }); }
      if (f.k === 'tackle' || f.k === 'trap' || f.k === 'slide') { G.fx.push(f); if (G.hooks.onFeed) G.hooks.onFeed(f); }
      if (f.k === 'interest' && G.hooks.onFeed) G.hooks.onFeed(f);
      if (f.k === 'kill' && f.by === meId && f.gold && G.me) G.pops.push({ x: G.me.x, y: G.me.y - 30, t0: rt, gold: f.gold, coins: 10 });
      if (f.k === 'recovered') { Sfx.play('coin'); G.hooks.onMsg?.(`금고에 ${f.amt.toLocaleString()}G를 되돌려 놓았어요`); }
      if (['loot', 'lootwin', 'lootstart', 'lootcancel', 'tiebreak', 'boss', 'bossrage', 'bosswin', 'intrusion', 'cargo'].includes(f.k) && G.hooks.onFeed) G.hooks.onFeed(f);
      if (f.k === 'loot' && f.v === meId && G.me) G.pops.push({ x: G.me.x, y: G.me.y - 30, t0: performance.now(), gold: f.amt, coins: 10 });
      if (['hit', 'splat', 'boom', 'respawn', 'heal', 'launch', 'freeze', 'shock'].includes(f.k)) G.fx.push(f);
      if (f.k === 'freeze' || f.k === 'smDamage' || (f.k === 'boom' && f.side && f.amt < 0)) G.hooks.onFeed?.(f);
      if (f.k === 'heal' && G.hooks.onFeed) G.hooks.onFeed(f);
      if (f.k === 'hit' && f.v === meId) {
        rumble(pad.index, 'hit');
        G.hooks.onHurt?.(f);
      }
      if ((f.k === 'kill' || f.k === 'elim') && G.hooks.onFeed) G.hooks.onFeed(f);
      if (f.k === 'respawn' && f.v === meId && G.me) { G.me.x = f.x; G.me.y = f.y; G.meCorrection = null; }
    });
    if (G.fx.length > 80) G.fx.splice(0, G.fx.length - 80);
    if (G.hooks.onBattle) G.hooks.onBattle(s);
  }
  function battleOn() { const st = G.getState(); return st && st.room && st.room.game && st.room.game.phase === 'battle'; }
  function meBlocked() { const m = G.bm; return !!(m && (m.dead || m.elim || m.frozen)) || G.meStun; }
  function emptyAmmo() {
    if (performance.now() < (G.emptyAt || 0)) return;
    G.emptyAt = performance.now() + 700; Sfx.play('noAmmo'); G.hooks.onEmpty?.();
  }
  function hasAmmo() { return (G.bm?.ammo?.[G.ballSel] || 0) > 0; }
  function worldOf(clientX, clientY) {
    const p = G.projection;
    return p ? { x: p.cx + (clientX * G.dpr - p.ox) / p.z, y: p.cy + (clientY * G.dpr - p.oy) / p.z } : { x: clientX / G.zoom + Math.round(G.cam.x), y: clientY / G.zoom + Math.round(G.cam.y) };
  }
  function aimFrom(wx, wy) {
    if (!G.me) return null; const dx = wx - G.me.x, dy = wy - (G.me.y - 9), d = Math.hypot(dx, dy);
    return d < 2 ? null : { dx: dx / d, dy: dy / d };
  }
  function faceDir() { const d = G.me ? G.me.dir : 0; return [{ dx: 0, dy: 1 }, { dx: 0, dy: -1 }, { dx: -1, dy: 0 }, { dx: 1, dy: 0 }][d] || { dx: 0, dy: 1 }; }
  const specialBall = id => ['stone', 'ice', 'firework', 'magma', 'frost'].includes(id);
  /** 던지기 요청 (판정은 서버) */
  const tutorialStep = () => G.getState?.().room?.game?.tutorial?.step;
  const carried = () => G.capture?.carrying[G.getState()?.user?.id] || [];
  const mayAim = () => !G.lootWindow && !carried().length && (!tutorialStep() || ['attack', 'special', 'ultimate'].includes(tutorialStep()));
  let chargeSeq = 0;
  function throwAt(aim, ult) {
    const st = G.getState();
    if (!aim || !battleOn() || !mayAim() || st.role !== 'player' || meBlocked() || G.meDown) return;
    if (ult || G.ultMode) {
      if (tutorialStep() && tutorialStep() !== 'ultimate') return;
      G.ultMode = false;
      G.socket.emit('game:act', { name: 'ult', dx: aim.dx, dy: aim.dy }, r => {
        if (r?.ok) { Sfx.play('ult'); rumble(aim.pad, 'ultimate'); }
        else if (r?.error) G.hooks.onMsg?.(r.error, true);
      });
      if (G.hooks.onUltMode) G.hooks.onUltMode(false);
      return;
    }
    if (tutorialStep() === 'ultimate') return;
    if (!hasAmmo()) return emptyAmmo();
    G.charge = null;
    const selected = G.ballSel;
    G.me.dir = Math.abs(aim.dx) > Math.abs(aim.dy) ? (aim.dx < 0 ? 2 : 3) : (aim.dy < 0 ? 1 : 0);
    G.socket.emit('game:act', { name: 'throw', ball: selected, dx: +aim.dx.toFixed(3), dy: +aim.dy.toFixed(3), chargeId: aim.chargeId }, (r) => {
      if (!r) return;
      if (!r.ok) { if (r.empty) return emptyAmmo(); if (r.error && G.hooks.onMsg) G.hooks.onMsg(r.error, true); }
      if (r.ok) {
        Sfx.play(specialBall(selected) ? 'specialThrow' : 'throw', { ball: selected });
        rumble(aim.pad, specialBall(selected) ? 'special' : 'throw');
      }
      if (r.ok && G.bm?.ammo) G.bm.ammo[selected] = r.ammo;
    });
  }
  /** 힘을 다 모으지 않아도 놓는 순간 발사. */
  function chargeSec() { return Math.max(0, Number((G.world.combat || {}).chargeSec) || 0); }
  function chargeRatio(c, now) {
    const duration = chargeSec() * 1000;
    return duration ? Math.max(0, Math.min(1, (now - c.t0) / duration)) : 1;
  }
  function chargeStart() {
    if (meBlocked() || G.meDown || !battleOn() || !mayAim()) return false;
    if (!hasAmmo()) { emptyAmmo(); return false; }
    if (!G.charge) {
      G.charge = { t0: performance.now(), id: ++chargeSeq };
      G.socket.emit('game:act', { name: 'chargeStart', id: G.charge.id });
    }
    return true;
  }
  function chargeRelease(aim) {
    const c = G.charge; G.charge = null;
    if (c && aim) throwAt({ ...aim, chargeId: c.id });
  }
  function ballRow(id) { return (G.world && G.world.snowballs || []).find(r => r.id === id); }
  function selectBall(id, silent = false) { if (!ballRow(id)) return; G.ballSel = id; if (G.hooks.onBallSel) G.hooks.onBallSel(id, silent); }
  function toggleUlt(force) { G.ultMode = force != null ? force : !G.ultMode; if (G.hooks.onUltMode) G.hooks.onUltMode(G.ultMode); }

  // 마우스: 왼쪽 버튼을 누르면 차징하고 놓으면 던지기, 오른쪽 클릭은 궁극기
  cv.addEventListener('mousemove', (e) => { G.mouse = { x: e.clientX, y: e.clientY }; if (!pad.charging) pad.using = false; });
  cv.addEventListener('mouseleave', () => { G.mouse = null; if (G.mouseDown) G.charge = null; G.mouseDown = false; });
  cv.addEventListener('contextmenu', (e) => { if (active()) e.preventDefault(); });
  cv.addEventListener('mousedown', (e) => {
    if (!active() || !battleOn()) return;
    if (pad.charging) return;
    pad.using = false;
    G.mouse = { x: e.clientX, y: e.clientY };
    const w = worldOf(e.clientX, e.clientY), aim = aimFrom(w.x, w.y);
    if (e.button === 2) return throwAt(aim, true);
    if (e.button === 0) { if (!G.ultMode) G.mouseDown = chargeStart(); else throwAt(aim); }
  });
  window.addEventListener('mouseup', (e) => {
    if (!G.mouseDown) return; G.mouseDown = false;
    if (!G.charge || !active() || !battleOn()) return;
    const w = worldOf(e.clientX, e.clientY); chargeRelease(aimFrom(w.x, w.y));
  });

  // 터치 무기 조이스틱: 화면 오른쪽(40%)이나 궁극기 버튼을 누른 자리에 원이 생김
  //  - 원 밖으로 끌면 조준, 떼면 던짐 / 원 안으로 다시 끌어넣고 떼면 취소
  //  - 원 밖으로 안 나가고 짧게 탭하면: 일반 눈덩이는 누른 곳으로 던짐, 궁극기는 버튼 켜기/끄기
  const aimEl = document.getElementById('aimstick'), aimKnob = document.getElementById('aim-knob');
  const AIM_R = 60, AIM_IN = 24;
  const anchoredStick = el => el.classList.contains('stick-fixed');
  const stickOrigin = (el, t, fixed) => {
    if (!fixed) return { x: t.clientX, y: t.clientY, scale: 1 };
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2, scale: (r.width || 88) / 88 };
  };
  function aimShow(a) {
    if (!aimEl) return;
    if (!a) { aimEl.classList.remove('live', 'cancel', 'ult', 'floating'); aimKnob.style.transform = ''; aimEl.style.removeProperty('--floating-x'); aimEl.style.removeProperty('--floating-y'); return; }
    aimEl.classList.toggle('floating', !a.fixed);
    if (!a.fixed) { aimEl.style.setProperty('--floating-x', `${a.sx - AIM_R}px`); aimEl.style.setProperty('--floating-y', `${a.sy - AIM_R}px`); }
    aimEl.classList.add('live'); aimEl.classList.toggle('ult', !!a.ult);
    let dx = (a.x - a.sx) / a.scale, dy = (a.y - a.sy) / a.scale; const d = Math.hypot(dx, dy), radius = a.fixed ? 38 : AIM_R;
    if (d > radius) { dx = dx / d * radius; dy = dy / d * radius; }
    aimKnob.style.transform = `translate(${dx}px, ${dy}px)`;
    aimEl.classList.toggle('cancel', !!(a.left && d <= AIM_IN));
  }
  {
    const isUi = (el) => el?.closest('button, input, label, select, summary, dialog, .glass, .modal, .hud-act, a, .joystick, #game-emotes');
    const scr = document.getElementById('screen-game');
    const begin = (t, ult, fixed = false) => { if (!ult && !chargeStart()) return false; const o = stickOrigin(aimEl, t, fixed); G.aimTouch = { id: t.identifier, sx: o.x, sy: o.y, x: t.clientX, y: t.clientY, scale: o.scale, fixed, left: false, ult }; aimShow(G.aimTouch); return true; };
    scr.addEventListener('touchstart', (e) => {
      if (!active() || !battleOn() || !mayAim() || G.getState().role !== 'player' || G.aimTouch) return;
      const t = e.changedTouches[0];
      const ultBtn = e.target.closest && e.target.closest('#btn-ult');
      if (ultBtn) { const r = ultBtn.getBoundingClientRect(); begin(t, true); G.aimTouch.sx = r.left + r.width / 2; G.aimTouch.sy = r.top + r.height / 2; G.aimTouch.fromBtn = true; aimShow(G.aimTouch); e.preventDefault(); return; }
      const onStick = aimEl.contains(e.target);
      if (!onStick && (anchoredStick(aimEl) || isUi(e.target) || t.clientX <= window.innerWidth * 0.6)) return;
      if (begin(t, G.ultMode, anchoredStick(aimEl))) e.preventDefault();
    }, { passive: false });
    window.addEventListener('touchmove', (e) => {
      const a = G.aimTouch; if (!a) return;
      const t = [...e.changedTouches].find(q => q.identifier === a.id); if (!t) return;
      a.x = t.clientX; a.y = t.clientY;
      if (Math.hypot(a.x - a.sx, a.y - a.sy) > AIM_IN * a.scale) a.left = true;
      aimShow(a);
    }, { passive: true });
    const endAim = (e) => {
      const a = G.aimTouch; if (!a) return;
      const t = [...e.changedTouches].find(q => q.identifier === a.id); if (!t) return;
      const d = Math.hypot(a.x - a.sx, a.y - a.sy), aim = touchAim();
      G.aimTouch = null; aimShow(null);
      if (e.type !== 'touchend') { G.charge = null; return; }
      if (a.left && d <= AIM_IN * a.scale) { G.charge = null; if (G.hooks.onMsg) G.hooks.onMsg(a.ult ? '궁극기를 취소했어요' : '던지기를 취소했어요'); return; }
      if (!a.left) {   // 조이스틱을 밀지 않은 탭은 일반 눈덩이를 발사하지 않음
        if (a.fromBtn) { G.charge = null; document.getElementById('btn-ult').click(); return; }
        G.charge = null;
        return;
      }
      if (aim) { if (a.ult) throwAt(aim, true); else chargeRelease(aim); } else G.charge = null;
    };
    window.addEventListener('touchend', endAim); window.addEventListener('touchcancel', endAim);
  }
  /** 터치 조준: 원 밖으로 끈 방향만 사용. */
  function touchAim() {
    const a = G.aimTouch; if (!a || !G.me) return null;
    const dx = a.x - a.sx, dy = a.y - a.sy, d = Math.hypot(dx, dy);
    if (d <= AIM_IN * a.scale) return null;
    return { dx: dx / d, dy: dy / d };
  }
  function currentAim() {
    if (G.aimTouch) return touchAim();
    if (pad.using) return pad.aim || (pad.charging ? faceDir() : null);
    if (G.mouse) { const w = worldOf(G.mouse.x, G.mouse.y); return aimFrom(w.x, w.y); }
    return null;
  }

  // ---------------------------------------------------------- 충돌 (서버와 같은 규칙)
  const blocked = (x, y) => WorldGen.feetBlocked(G.world, x, y);
  function feetInHQ(b, x, y) { return [[-5, -3], [5, -3], [-5, 0], [5, 0]].every(([ox, oy]) => WorldGen.inHQ(b, Math.floor((x + ox) / T), Math.floor((y + oy - 2) / T))); }
  function blockedMe(x, y, phase) {
    return blocked(x, y) || (phase === 'prepare' && WorldGen.feetAtGate(G.world, x, y, G.me.y));
  }

  function applyMeCorrection(dt, phase) {
    const p = G.me, err = G.meCorrection;
    if (!p || !err) return;
    const distance = Math.hypot(err.x, err.y);
    if (distance < .08) { G.meCorrection = null; return; }
    const weight = Math.min(1 - Math.exp(-dt * 10), dt * 48 / distance);
    const dx = err.x * weight, dy = err.y * weight;
    if (!blockedMe(p.x + dx, p.y, phase)) { p.x += dx; err.x -= dx; }
    else err.x = 0;
    if (!blockedMe(p.x, p.y + dy, phase)) { p.y += dy; err.y -= dy; }
    else err.y = 0;
  }

  // ---------------------------------------------------------- 입력
  const KEYMAP = { ArrowUp: [0, -1], KeyW: [0, -1], ArrowDown: [0, 1], KeyS: [0, 1], ArrowLeft: [-1, 0], KeyA: [-1, 0], ArrowRight: [1, 0], KeyD: [1, 0] };
  function active() { const st = G.getState && G.getState(); return st && st.screen === 'game' && G.world; }
  // Browser-standard Xbox/PlayStation layout. Keep this on the same input/charge path as other controls.
  const pad = { index: null, buttons: 0, aim: null, move: null, using: false, charging: null, sprint: false };
  function gamepads() { try { return navigator.getGamepads?.() || []; } catch (_) { return []; } }
  const rumbleProfiles = {
    throw: [145, .66, .8, 1], special: [185, .75, .9, 1],
    tackle: [185, .74, .8, 1], hit: [220, .9, .74, 2], ultimate: [310, 1, .92, 3], test: [430, 1, 1, 4]
  };
  const rumbleToggle = document.getElementById('pad-rumble-toggle');
  const rumbleTest = document.getElementById('pad-rumble-test');
  const rumbleStatus = document.getElementById('pad-rumble-status');
  let rumblePreference, lastPulse;
  try { rumblePreference = localStorage.getItem('waristmas_pad_rumble'); } catch (_) { /* use default */ }
  rumbleToggle.checked = rumblePreference == null ? !matchMedia('(prefers-reduced-motion: reduce)').matches : rumblePreference === 'on';
  rumbleToggle.addEventListener('change', () => {
    try { localStorage.setItem('waristmas_pad_rumble', rumbleToggle.checked ? 'on' : 'off'); } catch (_) { /* current session only */ }
  });
  async function pulsePad(device, [duration, strongMagnitude, weakMagnitude]) {
    const motor = device.vibrationActuator;
    const effects = motor?.effects;
    let failure = 'unsupported';
    if (motor?.playEffect) {
      const dual = !effects || Array.from(effects).includes('dual-rumble');
      const triggers = effects && Array.from(effects).includes('trigger-rumble');
      try {
        if (dual || triggers) {
          const result = await motor.playEffect(dual ? 'dual-rumble' : 'trigger-rumble', {
            duration, startDelay: 0, strongMagnitude, weakMagnitude, leftTrigger: strongMagnitude, rightTrigger: weakMagnitude
          });
          if (result === 'complete' || result === 'preempted') return result;
          failure = 'unavailable';
        }
      } catch (error) { if (error?.name !== 'NotSupportedError') failure = 'unavailable'; }
    }
    const legacy = motor?.pulse ? motor : Array.from(device.hapticActuators || []).find(a => a?.pulse);
    if (!legacy) return failure;
    try { return await legacy.pulse(Math.max(strongMagnitude, weakMagnitude), duration) ? 'complete' : 'unavailable'; }
    catch (_) { return 'unavailable'; }
  }
  function rumble(index, event) {
    if (!rumbleToggle.checked || index == null || document.hidden || !document.hasFocus() || !active()) return;
    const device = gamepads()[index]; if (!device || device.connected === false) return;
    const profile = rumbleProfiles[event], now = performance.now();
    if (lastPulse?.index === index && lastPulse.until > now && lastPulse.priority > profile[3]) return;
    const pulse = lastPulse = { index, until: now + profile[0], priority: profile[3] };
    void pulsePad(device, profile).then(result => {
      if (lastPulse === pulse && result !== 'complete') lastPulse = null;
    });
  }
  rumbleTest.addEventListener('click', async () => {
    if (rumbleTest.getAttribute('aria-disabled') === 'true') return;
    let list;
    try { list = navigator.getGamepads?.(); }
    catch (_) { rumbleStatus.textContent = '이 화면에서 게임패드 접근이 막혔어요. 게임을 브라우저 탭에서 직접 열어 주세요.'; return; }
    const selected = list?.[pad.index];
    const device = selected && selected.connected !== false ? selected : Array.prototype.find.call(list || [], p => p && p.connected !== false);
    if (!device) { rumbleStatus.textContent = '게임패드를 연결하고 패드 버튼을 한 번 누른 뒤 다시 시험해 주세요.'; return; }
    rumbleStatus.textContent = '진동을 시험하고 있어요…';
    rumbleTest.setAttribute('aria-disabled', 'true');
    const profile = rumbleProfiles.test;
    lastPulse = { index: device.index, until: performance.now() + profile[0], priority: profile[3] };
    try {
      const result = await pulsePad(device, profile);
      rumbleStatus.textContent = result === 'complete' ? '브라우저에서 진동 신호를 보냈어요.' : result === 'unsupported' ?
        '이 브라우저나 연결 방식에서는 진동을 지원하지 않아요. USB로 연결하거나 다른 브라우저에서 시험해 보세요.' :
        '진동을 완료하지 못했어요. 게임 화면을 선택하고 다시 시험해 주세요.';
    } finally { rumbleTest.removeAttribute('aria-disabled'); }
  });
  function stick(x = 0, y = 0) {
    const length = Math.hypot(x, y), deadzone = .22;
    if (length <= deadzone) return null;
    const strength = (Math.min(1, length) - deadzone) / (1 - deadzone);
    return { dx: x / length, dy: y / length, x: x / length * strength, y: y / length * strength };
  }
  function cancelPad() {
    cancelPadAim(); pad.move = null; pad.sprint = false;
    clearPadFocus();
  }
  const padUi = { root: null, focus: null, navigating: false };
  function clearPadFocus() { padUi.focus?.classList.remove('pad-focus'); padUi.focus = null; }
  function focusByPad(el) {
    if (!el) return;
    clearPadFocus(); padUi.focus = el;
    el.classList.add('pad-focus'); el.focus({ preventScroll: true });
    el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
  function menuByPad(root, hit) {
    if (padUi.root !== root) { clearPadFocus(); padUi.root = root; padUi.navigating = false; }
    const shop = root.id === 'modal-shop';
    if (hit(1) || (root.id === 'game-menu' && (hit(8) || hit(9)))) {
      const back = shop ? root.querySelector('[data-close]') : root.id === 'modal-confirm' ? root.querySelector('#confirm-no') :
        root.querySelector('#game-menu-sound:not(.hidden) #btn-game-sound-back') || root.querySelector('#btn-game-resume, #btn-close-game-admin');
      back?.click(); return;
    }
    const horizontal = hit(14) || (shop && hit(4)) ? -1 : hit(15) || (shop && hit(5)) ? 1 : 0;
    const vertical = hit(12) ? -1 : hit(13) ? 1 : 0;
    if (shop && horizontal) {
      padUi.navigating = true;
      focusByPad(G.hooks.onShopTab?.(horizontal) || root.querySelector('#shop-tabs .active:not([hidden])'));
      return;
    }
    if (!horizontal && !vertical && !hit(0)) return;
    if (shop && hit(0) && !padUi.navigating) { root.querySelector('[data-close]')?.click(); return; }
    const controls = [...root.querySelectorAll('button:not(:disabled), summary, input[type="checkbox"]:not(:disabled), input[type="range"]:not(:disabled)')]
      .filter(el => el.getClientRects().length && !el.closest('[inert]'));
    const current = controls.indexOf(document.activeElement);
    if (horizontal && !vertical && controls[current]?.matches('input[type="range"]')) {
      const slider = controls[current];
      if (horizontal < 0) slider.stepDown(); else slider.stepUp();
      slider.dispatchEvent(new Event('input', { bubbles: true })); focusByPad(slider); return;
    }
    if (horizontal || vertical) {
      padUi.navigating = true;
      const next = current < 0 ? (vertical < 0 ? controls.at(-1) : controls[0]) : controls[(current + (vertical || horizontal) + controls.length) % controls.length];
      focusByPad(next);
    } else if (current >= 0 && !(root.id === 'modal-confirm' && !padUi.navigating)) {
      controls[current].click();
    } else { padUi.navigating = true; focusByPad(root.querySelector('#confirm-no') || controls[0]); }
  }
  function pollPad(st, phase) {
    const list = gamepads();
    const device = list[pad.index]?.mapping === 'standard' ? list[pad.index] : Array.prototype.find.call(list, p => p?.mapping === 'standard');
    if (!device) { if (pad.index != null) cancelPad(); pad.index = null; pad.buttons = 0; return; }
    const down = i => !!device.buttons[i]?.pressed || ((i === 6 || i === 7) && device.buttons[i]?.value >= .5);
    const fresh = pad.index !== device.index;
    if (fresh) cancelPad();
    const previous = pad.buttons;
    pad.index = device.index;
    pad.buttons = 0;
    for (let i = 0; i < 17; i++) if (down(i)) pad.buttons |= 1 << i;
    const hit = i => !fresh && down(i) && !(previous & (1 << i));
    if (document.hidden || !document.hasFocus()) { cancelPad(); return; }
    const menu = document.querySelector('#modal-confirm:not(.hidden)') || document.querySelector('#game-menu[open], #game-admin[open]') || document.querySelector('#modal-shop:not(.hidden)');
    if (menu) { cancelPadAim(); pad.move = null; pad.sprint = false; menuByPad(menu, hit); return; }
    if (padUi.root) { clearPadFocus(); padUi.root = null; }
    if (document.activeElement?.matches('input, textarea, select, [contenteditable="true"]') ||
        document.querySelector('dialog[open], .modal:not(.hidden)')) { cancelPad(); return; }
    if (hit(8) || (hit(9) && phase !== 'prepare')) {
      cancelPad(); document.getElementById('btn-game-menu').click(); return;
    }
    if (st.role !== 'player' || !G.socket?.connected || !G.me) { cancelPad(); return; }
    const [lx, ly, rx, ry] = device.axes;
    pad.move = ['gather', 'prepare', 'battle'].includes(phase) ? stick(lx, ly) : null;
    pad.sprint = down(6);
    if (hit(9) && phase === 'prepare') {
      const ready = document.getElementById('btn-prepare-ready');
      if (!ready.classList.contains('hidden') && !ready.disabled) ready.click();
    }
    if (hit(0)) interact(true);
    if (hit(1)) tackle(pad.move, pad.index);
    if (phase !== 'battle' || !mayAim() || meBlocked() || G.meDown) { cancelPadAim(); return; }
    const aim = stick(rx, ry);
    if (aim) { pad.aim = { dx: aim.dx, dy: aim.dy }; pad.using = true; }
    if (hit(2)) {
      const found = (G.world.snowballs || []).filter(b => G.bm?.ammo?.[b.id] > 0);
      if (found.length) selectBall(found[(found.findIndex(b => b.id === G.ballSel) + 1) % found.length].id);
    }
    if (hit(7) && !G.charge) { pad.using = true; throwAt({ ...(pad.aim || faceDir()), pad: pad.index }, true); }
    if (hit(5) && !G.charge && !G.aimTouch && !G.mouseDown) {
      pad.using = true;
      if (G.ultMode) toggleUlt(false);
      if (tutorialStep() !== 'ultimate' && chargeStart()) pad.charging = G.charge;
    }
    if (!down(5) && pad.charging) {
      if (G.charge === pad.charging) chargeRelease({ ...(pad.aim || faceDir()), pad: pad.index });
      pad.charging = null;
    }
  }
  function cancelPadAim() {
    if (pad.charging && G.charge === pad.charging) G.charge = null;
    pad.charging = pad.aim = null; pad.using = false;
  }
  document.addEventListener('pointerdown', clearPadFocus);
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Tab') clearPadFocus();
    if (document.querySelector('dialog[open], .modal:not(.hidden)')) return;
    if (!active() || /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) return;
    if (KEYMAP[e.code]) { G.keys.add(e.code); e.preventDefault(); }
    if (e.code === 'KeyM') toggleBigMap();
    if (e.code === 'Space' && !document.activeElement.matches('button:focus-visible, a:focus-visible')) { e.preventDefault(); if (!e.repeat) tackle(); return; }
    if (!e.repeat && G.world.capture && e.code === G.world.capture.pickupKey && e.code !== 'KeyE') {
      const d = nearOrnament();
      if (d) { e.preventDefault(); useOrnament('ornamentPickup', d[0]); return; }
    }
    if (e.code === 'KeyE' && !e.repeat) { e.preventDefault(); interact(true); }
    if (e.code === 'KeyT' && !e.repeat) placeTrap();
    if (e.code === 'KeyI' && !G.world.capture && G.hooks.onBag) G.hooks.onBag();
    if (e.code === 'Escape' && G.dig) G.socket.emit('game:act', { name: 'digCancel' }, () => {});
    if (e.code === 'KeyF' && !e.repeat) { if (nearDrop()) { e.preventDefault(); pickup(); } else if (battleOn() && !G.charge) throwAt(currentAim() || faceDir()); }
    if ((e.code === 'KeyQ' || e.code === 'KeyR') && !e.repeat && battleOn()) { const a = currentAim(); if (a) throwAt(a, true); else toggleUlt(); }
    if (e.code === 'Escape' && G.ultMode) toggleUlt(false);
  });
  document.addEventListener('keyup', (e) => G.keys.delete(e.code));
  window.addEventListener('blur', () => { G.keys.clear(); G.shift = G.mouseDown = false; G.charge = G.aimTouch = null; cancelPad(); pad.index = null; aimShow(null); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Shift') G.shift = true; });
  document.addEventListener('keyup', (e) => { if (e.key === 'Shift') G.shift = false; });

  /** 태클 (채집 시간, 바라보는 쪽) */
  function tackle(move, padIndex) {
    const st = G.getState(); if (!active() || st.role !== 'player') return;
    if (tutorialStep() && tutorialStep() !== 'tackle') return;
    const ph = st.room.game && st.room.game.phase;
    if (ph !== 'gather' && ph !== 'battle') { if (G.hooks.onMsg) G.hooks.onMsg('태클은 채집·전투 시간에만 할 수 있어요', true); return; }
    if ((ph === 'battle' && meBlocked()) || G.my?.cd > 0) return;
    const { x, y } = move || G.input;
    const len = Math.hypot(x, y);
    const d = len > .06 ? { dx: x / len, dy: y / len } : faceDir();
    G.socket.emit('game:act', { name: 'tackle', dx: +d.dx.toFixed(2), dy: +d.dy.toFixed(2) }, (r) => {
      if (r && !r.ok && !r.cd && r.error && G.hooks.onMsg) G.hooks.onMsg(r.error, true);
      else if (r && r.ok) { G.dig = null; G.slideUntil = performance.now() + (G.world.stamina?.slideSec || .55) * 1000; G.slideDir = d; rumble(padIndex, 'tackle'); }
    });
  }
  function placeTrap(id) {
    const st = G.getState(); if (!active() || st.role !== 'player') return;
    G.socket.emit('game:act', { name: 'trap', id: id || G.trapSel }, (r) => {
      if (r && !r.ok && r.error && G.hooks.onMsg) G.hooks.onMsg(r.error, true);
      else if (r && r.ok) { if (window.Sfx) Sfx.play('trapSet'); if (G.hooks.onMsg) G.hooks.onMsg(r.msg || '덫을 깔았어요'); }
    });
  }

  function readInput() {
    let x = 0, y = 0;
    G.keys.forEach(k => { const m = KEYMAP[k]; if (m) { x += m[0]; y += m[1]; } });
    let run = G.shift && (G.keys.size > 0);
    if (!x && !y && pad.move) { ({ x, y } = pad.move); run = pad.sprint; }
    if (G.joy && G.joy.active) { x = G.joy.x; y = G.joy.y; run = !!G.joy.run; }
    const l = Math.hypot(x, y); if (l > 1) { x /= l; y /= l; }
    G.input.x = x; G.input.y = y; G.run = run && !!(x || y);
    if ((x || y) && G.dig) G.dig = null;
    const now = performance.now();
    const changed = Math.abs(x - G.sentX) > 0.05 || Math.abs(y - G.sentY) > 0.05 || G.run !== G.sentRun;
    if (G.socket?.connected && (changed || ((x || y) && now - G.lastSend > 250))) {
      G.socket.emit('game:input', { x: +x.toFixed(2), y: +y.toFixed(2), run: G.run ? 1 : 0 });
      G.sentX = x; G.sentY = y; G.sentRun = G.run; G.lastSend = now;
    }
  }

  // 모바일 조이스틱: 화면 왼쪽(60%) 아무 곳이나 누르면 그 자리에 생기고, 손가락이 멀어지면 따라옴
  const joyEl = document.getElementById('joystick'), knob = document.getElementById('joy-knob');
  if (joyEl) {
    const R = 60, M = R * 0.84, sprintAt = R * 1.34, limit = R * 1.4;
    const isUi = (el) => el?.closest('button, input, label, select, summary, dialog, .glass, .modal, .hud-act, a, #game-emotes, #aimstick');
    const place = (x, y) => { joyEl.style.left = (x - R) + 'px'; joyEl.style.top = (y - R) + 'px'; joyEl.style.bottom = 'auto'; };
    const start = (e) => {
      if (G.joy || !active() || G.getState().role !== 'player') return;
      const t = e.changedTouches ? e.changedTouches[0] : e;
      const fixed = anchoredStick(joyEl);
      if (!joyEl.contains(e.target) && (fixed || isUi(e.target) || t.clientX > window.innerWidth * 0.6)) return;
      const o = stickOrigin(joyEl, t, fixed);
      G.joy = { active: true, id: t.identifier, cx: o.x, cy: o.y, x: 0, y: 0, fixed, scale: o.scale };
      if (!fixed) place(t.clientX, t.clientY);
      joyEl.classList.add('live');
      e.preventDefault();
    };
    const moveJ = (e) => {
      if (!G.joy || !G.joy.active) return;
      const list = e.changedTouches ? [...e.changedTouches] : [e];
      const t = list.find(t => t.identifier === G.joy.id) || (e.changedTouches ? null : e); if (!t) return;
      const { fixed, scale } = G.joy;
      let dx = (t.clientX - G.joy.cx) / scale, dy = (t.clientY - G.joy.cy) / scale; let d = Math.hypot(dx, dy);
      if (!fixed && d > limit) {
        G.joy.cx += dx / d * (d - limit); G.joy.cy += dy / d * (d - limit); place(G.joy.cx, G.joy.cy);
        dx = t.clientX - G.joy.cx; dy = t.clientY - G.joy.cy; d = limit;
      }
      G.joy.x = d < 6 ? 0 : dx / Math.max(fixed ? 34 : M, d); G.joy.y = d < 6 ? 0 : dy / Math.max(fixed ? 34 : M, d);
      G.joy.run = d >= (fixed ? 52 : sprintAt) - (G.joy.run ? 4 : 0);
      joyEl.classList.toggle('run', G.joy.run);
      const inner = Math.min(1, (fixed ? 33 : R) / (d || 1));
      knob.style.transform = `translate(${dx * inner}px, ${dy * inner}px)`; if (e.cancelable) e.preventDefault();
    };
    const end = (e) => {
      if (!G.joy) return;
      if (e && e.changedTouches && ![...e.changedTouches].some(t => t.identifier === G.joy.id)) return;
      G.joy = null; knob.style.transform = ''; joyEl.classList.remove('live', 'run'); joyEl.style.left = joyEl.style.top = joyEl.style.bottom = '';
    };
    const scr = document.getElementById('screen-game');
    scr.addEventListener('touchstart', start, { passive: false });
    const clearTouch = () => { end(); G.aimTouch = G.charge = null; aimShow(null); };
    G.stopTouch = clearTouch;
    document.addEventListener('fullscreenchange', clearTouch);
    document.addEventListener('visibilitychange', () => { if (document.hidden) clearTouch(); });
    window.addEventListener('blur', clearTouch);
    window.addEventListener('touchmove', moveJ, { passive: false });
    window.addEventListener('touchend', end); window.addEventListener('touchcancel', end);
  }

  // ---------------------------------------------------------- 파기 / 상점 상호작용
  function myBase() {
    const st = G.getState(), w = G.world; if (!st || !st.room || !w || !st.user) return null;
    const p = st.room.players.find(q => q.userId === st.user.id); if (!p) return null;
    const id = st.room.mode === 'team' ? p.team : 'p' + p.userId;
    return w.bases.find(b => b.id === id) || null;
  }
  function inShopZone() {
    const b = myBase(); if (!b || !G.me) return false;
    const tx = Math.floor(G.me.x / T), ty = Math.floor((G.me.y - 2) / T), r = G.world.shopRange || 3;
    if (WorldGen.inHQ(b, tx, ty)) return true;
    if (b.shop) return false;
    return Math.abs(tx - b.door.x) <= r && ty >= b.door.y && ty <= b.door.y + r;
  }
  /** 본부 안쪽 (팔기는 여기서만) */
  function insideHQ() {
    const b = myBase(); if (!b || !G.me) return false;
    return WorldGen.inHQ(b, Math.floor(G.me.x / T), Math.floor((G.me.y - 2) / T));
  }
  function nearestPile() {
    if (!G.me) return null; let best = null, bd = 1e9;
    for (const p of G.piles) { if (!p.full) continue; const d = Math.hypot(p.x * T + 8 - G.me.x, p.y * T + 10 - G.me.y); if (d < bd) { bd = d; best = p; } }
    return best && bd <= (G.world.digRange || 22) + 2 ? best : null;
  }
  function nearDrop() {
    if (!active() || G.getState().role !== 'player' || !G.me || G.meDown || meBlocked() || G.my?.waterIceMs) return null;
    let closest, best = 28;
    const mine = myBase()?.id;
    for (const d of G.drops || []) {
      if (d[6] && (d[6] !== mine || G.bm?.cargo)) continue;
      const r = Math.hypot(d[1] - G.me.x, d[2] - G.me.y); if (r <= best) { closest = d; best = r; }
    }
    return closest || null;
  }
  function pickup() {
    const d = nearDrop(); if (!d) return;
    G.socket.emit('game:act', { name: 'pickup', id: d[0] }, onPickup);
  }
  function onPickup(r) {
    if (!r?.ok) { if (r?.error) G.hooks.onMsg?.(r.error, true); return; }
    if (r.recovered) { Sfx.play('coin'); G.hooks.onMsg?.(`${r.recovered.toLocaleString()}G를 주웠어요. 우리 본부로 가져가세요`); return; }
    if (r.gold) { Sfx.play('coin'); G.hooks.onMsg?.(`${r.gold.toLocaleString()}G를 주웠어요`); return; }
    if (r.items?.length) {
      if (G.me) r.items.forEach(({ drop, count }, i) => G.pops.push({ x: G.me.x + (i - (r.items.length - 1) / 2) * 20, y: G.me.y - 28, t0: performance.now(), drop, count }));
      G.hooks.onPickup?.(r.items);
    }
  }
  /** 지금 누르면 무엇을 하는지 (화면의 행동 버튼 글자용) */
  function nearOrnament() {
    if (!battleOn() || !G.me || !G.capture || G.meDown || meBlocked() || carried().length >= G.capture.cap) return null;
    return G.capture.drops.find(d => Math.hypot(d[1] - G.me.x, d[2] - G.me.y) < 30);
  }
  function useOrnament(name, id) {
    G.socket.emit('game:act', { name, id }, r => { if (!r?.ok && r?.error) G.hooks.onMsg?.(r.error, true); else if (r?.msg) { G.hooks.onMsg?.(r.msg); Sfx.play('coin'); } });
  }
  function nearInfo(keyboard = false) {
    const st = G.getState(); if (!active() || st.role !== 'player') return null;
    const phase = st.room.game && st.room.game.phase;
    const step = tutorialStep();
    if (phase === 'battle' && G.bm?.dead) return !step && !G.bm.elim && G.bm.respawnIn != null ? { kind: 'shop', label: '보급 상점' } : null;
    if (phase === 'battle' && G.world.capture && G.capture && G.me && !G.meDown && !meBlocked()) {
      if (G.capture.unhook) return { kind: 'unhooking', label: '장식 떼는 중…' };
      const key = G.world.capture.pickupKey;
      const d = (!keyboard || key === 'KeyE') && nearOrnament();
      if (d) return { kind: 'ornamentPickup', id: d[0], point:d.slice(1,3), label: '장식 줍기', key:key.slice(-1) };
      const t = carried().length < G.capture.cap && G.capture.trees.find(t => t.id !== myBase()?.id && t.items.length && Math.hypot(t.x - G.me.x, t.y - G.me.y) <= G.world.capture.range);
      if (t) return { kind:'ornamentDetach', id:t.id, point:[t.x,t.y], label:t.items.every(o => o[0]) ? '별 떼기' : '장식 떼기', key:'E' };
    }
    if (G.dig) return { kind: 'digging', label: '파는 중…' };
    if (phase === 'battle' && G.bm?.loot) return { kind: 'looting', label: G.bm.loot.helper ? '금고 열기 돕는 중…' : G.bm.loot.helpers ? `함께 여는 중 · ${G.bm.loot.helpers + 1}명` : '금고 여는 중…' };
    if (phase === 'battle' && (!st.room.game.tiebreak || G.lootWindow) && (!step || step === 'loot')) { const l = nearestLoot(); if (l) return { kind: 'loot', label: '금고 털기', loot: l }; }
    if (!step && ['gather', 'battle'].includes(phase) && nearDrop()) return { kind: 'pickup', label: '줍기' };
    if (phase === 'gather' && !insideAnyHQ() && (!step || step === 'dig')) { const p = nearestPile(); if (p) return { kind: 'dig', label: '파기', pile: p }; }
    if (phase === 'battle' && !step && !meBlocked() && !G.meDown && insideHQ()) return { kind: 'shop', label: '보급 상점' };
    if (phase === 'battle' && (!step || step === 'attack' && !G.bm?.ammo?.basic) && canDigAmmo()) return { kind: 'ammoDig', label: '눈 파기' };
    const shopOk = phase === 'prepare' || (phase === 'gather' && G.world.openInGather);
    if (G.my && G.my.down) return null;
    if (shopOk && (!step || ['sell', 'buy', 'upgrade', 'deposit', 'withdraw'].includes(step)) && inShopZone()) return { kind: 'shop', label: '상점' };
    return null;
  }
  function interact(keyboard = false) {
    const n = nearInfo(keyboard); if (!n) return;
    if (n.kind === 'ornamentPickup' || n.kind === 'ornamentDetach') return useOrnament(n.kind, n.id);
    if (n.kind === 'pickup') pickup();
    else if (n.kind === 'dig' || n.kind === 'ammoDig') digSnow(n.pile?.id);
    else if (n.kind === 'loot') {
      G.socket.emit('game:act', { name: 'loot' }, (r) => {
        if (!r || !r.ok) { if (G.hooks.onMsg) G.hooks.onMsg((r && r.error) || '털 수 없어요', true); return; }
        G.keys.clear();
      });
    } else if (n.kind === 'shop' && G.hooks.onShop) G.hooks.onShop();
  }
  function digSnow(pileId) {
    if (G.dig) return;
    G.socket.emit('game:act', { name: 'dig', pileId }, (r) => {
      if (!r?.ok) { G.hooks.onMsg?.(r?.error || '팔 수 없어요', true); return; }
      if (r.picked) return onPickup(r);
      G.dig = { pileId: r.pileId, sec: r.sec, endsAt: Date.now() + r.sec * 1000 };
      G.keys.clear(); Sfx.play('shovelScrape');
    });
  }
  function canDigAmmo() {
    if (G.lootWindow) return false;
    const step = tutorialStep();
    return !!((!step || step === 'attack' && !G.bm?.ammo?.basic) && G.me && G.world && G.bm && !meBlocked() && !G.meDown && !G.my?.waterIceMs && !G.bm.loot && !insideAnyHQ() && !WorldGen.inWater(G.world, G.me.x, G.me.y) && !WorldGen.onCaptureStone(G.world,G.me.x,G.me.y));
  }
  function insideAnyHQ() { return G.me && G.world?.bases.some(b => feetInHQ(b, G.me.x, G.me.y)); }
  /** 내 옆에 있는 (털 수 있는) 탈락 팀 금고 */
  function nearestLoot() {
    if (!G.me || !G.loots || !G.loots.length) return null;
    const st = G.getState(), p = st.room.players.find(q => q.userId === st.user.id); if (!p) return null;
    const mine = st.room.mode === 'team' ? p.team : 'p' + p.userId;
    const range = (G.world.lootRange || 30) + 2;
    let best = null, bd = 1e9;
    for (const l of G.loots) { const base = G.world.bases.find(b => b.id === l.id); if (l.id === mine || !base || !feetInHQ(base, G.me.x, G.me.y)) continue; const d = Math.hypot(l.x - G.me.x, l.y - G.me.y); if (d < bd) { bd = d; best = l; } }
    return best && bd <= range ? best : null;
  }

  // ---------------------------------------------------------- 미니맵
  function buildMini(w) {
    const c = Art.mk(w.w, w.h), x = c.getContext('2d'), img = x.createImageData(w.w, w.h);
    const col = { s: [208, 230, 230], g: [157, 189, 173], d: [182, 157, 120], c: [224, 179, 123], i: [110, 186, 222], h: [160, 131, 103], b: [248, 215, 157] };
    for (let i = 0; i < w.w * w.h; i++) {
      let c3 = col[w.ground[i]] || col.s;
      if (w.bush[i] === '1') c3 = [78, 135, 108];
      if (w.solid[i] === '1') c3 = w.ground[i] === 'i' ? [58, 126, 170] : [36, 77, 72];
      const grain = (i * 17 + Math.floor(i / w.w) * 11) % 13 - 6;
      img.data.set([c3[0] + grain, c3[1] + grain, c3[2] + grain, 255], i * 4);
    }
    x.putImageData(img, 0, 0);
    w.objects.forEach(o => { if (o.t === 'cabin') { x.fillStyle = o.color; x.fillRect(o.x - 1, o.y - 2, 6, 4); } });
    return c;
  }
  const mm = document.getElementById('minimap-cv'), mmc = mm ? mm.getContext('2d') : null;
  function drawMini(people) {
    if (!mmc || !G.mini) return;
    const box = document.getElementById('hud-minimap'), big = box.classList.contains('big');
    const w = G.world, W = box.clientWidth, Hh = box.clientHeight;
    if (mm.width !== W * 2 || mm.height !== Hh * 2) { mm.width = W * 2; mm.height = Hh * 2; }
    const sx = mm.width / w.w, sy = mm.height / w.h;
    mmc.imageSmoothingEnabled = false;
    mmc.drawImage(G.mini, 0, 0, mm.width, mm.height);
    // 기지 이름 + 눈사람 HP
    w.bases.forEach(b => {
      const x = Math.round((b.x + .5) * sx), y = Math.round((b.y + .5) * sy);
      const home = b.id === myBase()?.id;
      mmc.fillStyle = home ? '#fff0c5' : '#152a3b'; mmc.fillRect(x - 9, y - 6, 18, 14);
      mmc.fillStyle = b.color; mmc.fillRect(x - 6, y - 3, 12, 8); mmc.fillRect(x - 4, y - 7, 8, 4);
      mmc.fillStyle = '#16293d'; mmc.fillRect(x - 2, y + 1, 4, 4);
      if (big) { mmc.font = 'bold 22px Galmuri11, sans-serif'; mmc.textAlign = 'center'; mmc.strokeStyle = '#132437'; mmc.lineWidth = 5; mmc.fillStyle = '#fff4db'; mmc.strokeText(b.name || '', x, y - 14); mmc.fillText(b.name || '', x, y - 14); }
    });
    for (const tree of w.capture?.trees || []) {
      const x = tree.x / T * sx, y = tree.y / T * sy, r = big ? 13 : 7;
      mmc.fillStyle = tree.color; mmc.strokeStyle = '#153d36'; mmc.lineWidth = 2;
      mmc.beginPath(); mmc.moveTo(x,y-r); mmc.lineTo(x+r,y+r); mmc.lineTo(x-r,y+r); mmc.closePath(); mmc.fill(); mmc.stroke();
      if (big && tree.id === 'center') { mmc.fillStyle = '#fff6dd'; mmc.fillText('중앙 트리', x, y - r - 6); }
    }
    // 화면 범위
    const cam = [G.cam.x / T * sx, G.cam.y / T * sy, view.width / T * sx, view.height / T * sy];
    mmc.strokeStyle = '#132d4677'; mmc.lineWidth = 5; mmc.strokeRect(...cam);
    mmc.strokeStyle = '#fff6e0'; mmc.lineWidth = 2; mmc.strokeRect(...cam);
    people.forEach(p => {
      const x = p.x / T * sx, y = p.y / T * sy, me = p.me;
      mmc.fillStyle = p.color; mmc.strokeStyle = me ? '#fff4bd' : '#152336'; mmc.lineWidth = me ? 3 : 2;
      mmc.beginPath();
      if (me) { mmc.moveTo(x,y-8); mmc.lineTo(x+7,y); mmc.lineTo(x,y+8); mmc.lineTo(x-7,y); mmc.closePath(); }
      else mmc.rect(x-3,y-3,6,6);
      mmc.fill(); mmc.stroke();
      if (p.cargo) {
        mmc.fillStyle = '#ffd65b'; mmc.strokeStyle = '#543414'; mmc.lineWidth = 2;
        mmc.beginPath(); mmc.moveTo(x, y - 13); mmc.lineTo(x + 7, y - 6); mmc.lineTo(x, y + 1); mmc.lineTo(x - 7, y - 6); mmc.closePath(); mmc.fill(); mmc.stroke();
      }
    });
    if (G.boss) {
      const b = G.boss, x = b.x / T * sx, y = b.y / T * sy, r = big ? 17 : 11;
      mmc.save(); mmc.translate(x, y);
      mmc.fillStyle = b.type === 'santa' ? '#d54355' : '#689b3b'; mmc.strokeStyle = '#fff3c4'; mmc.lineWidth = 3;
      mmc.beginPath(); mmc.moveTo(0, -r); mmc.lineTo(r, 0); mmc.lineTo(0, r); mmc.lineTo(-r, 0); mmc.closePath(); mmc.fill(); mmc.stroke();
      mmc.fillStyle = '#fff9e4'; mmc.fillRect(-r / 2, -2, 3, 3); mmc.fillRect(r / 2 - 3, -2, 3, 3); mmc.fillRect(-2, 3, 4, 3);
      if (big) { mmc.font = 'bold 22px Galmuri11, sans-serif'; mmc.textAlign = 'center'; mmc.strokeStyle = '#132437'; mmc.lineWidth = 5; const name = b.type === 'santa' ? '산타' : '그린치'; mmc.strokeText(name, 0, -r - 8); mmc.fillText(name, 0, -r - 8); }
      mmc.restore();
    }
  }
  function toggleBigMap() { const b = document.getElementById('hud-minimap'), big = b.classList.toggle('big'); b.setAttribute('aria-pressed', String(big)); b.setAttribute('aria-label', big ? '큰 지도 닫기' : '큰 지도 열기'); }
  // 미니맵과 M 키는 큰 지도, 팀 상황판은 왼쪽 팀원 상태바.
  const mmBox = document.getElementById('hud-minimap'); if (mmBox) mmBox.addEventListener('click', toggleBigMap);

  const specControls = document.getElementById('spectate-controls');
  const specName = document.getElementById('spectate-name');
  const prevSpec = document.getElementById('spectate-prev'), nextSpec = document.getElementById('spectate-next'), specMap = document.getElementById('spectate-map');
  function cycleFollow(delta) {
    const ids = G.followIds || [];
    if (!ids.length) return;
    const i = ids.indexOf(G.follow);
    G.follow = ids[(Math.max(0, i) + (G.overview ? 0 : delta) + ids.length) % ids.length];
    G.overview = false;
  }
  prevSpec.onclick = () => cycleFollow(-1);
  nextSpec.onclick = () => cycleFollow(1);
  specMap.onclick = () => { if (G.getState()?.role === 'spectator') G.overview = !G.overview; };
  function spectateTarget(st, people, phase, isSpec, meId) {
    const observing = isSpec || phase === 'battle' && (G.bm?.dead || G.bm?.elim);
    specControls.classList.toggle('hidden', !observing || !['gather', 'prepare', 'battle'].includes(phase));
    if (!observing) { G.follow = null; G.overview = false; G.followIds = []; return people.find(p => p.me); }
    const base = isSpec ? null : myBase();
    const sideOf = p => st.room.mode === 'team' ? p.team : 'p' + p.userId;
    const canWatchRivals = isSpec || G.bm?.dead && G.eliminated?.includes(base?.id);
    const live = new Map(people.filter(p => !(p.fl & FL.dead)).map(p => [p.id, p]));
    const candidates = st.room.players.filter(p => p.connected && p.userId !== meId && live.has(p.userId) &&
      (canWatchRivals || sideOf(p) === base?.id) &&
      (phase !== 'battle' || (!G.eliminated?.includes(sideOf(p)) && (!G.duelSides || G.duelSides.includes(sideOf(p))))));
    G.followIds = candidates.map(p => p.userId);
    const selected = candidates.find(p => p.userId === G.follow) || candidates[0];
    G.follow = selected?.userId ?? null;
    const mapOn = isSpec && G.overview;
    const label = mapOn ? '전체 맵 관전' : selected?.username || (base ? '우리 기지' : '관전할 선수 없음');
    if (specName.textContent !== label) specName.textContent = label;
    prevSpec.disabled = nextSpec.disabled = G.followIds.length < (mapOn ? 1 : 2);
    specMap.classList.toggle('hidden', !isSpec);
    specMap.setAttribute('aria-pressed', String(mapOn));
    return live.get(G.follow) || (base ? { x: base.x * T + 8, y: (base.y + 2) * T + 8 } : { x: G.world.w * T / 2, y: G.world.h * T / 2 });
  }
  function drawOverview(people) {
    const w = G.world, zoom = Math.min(cv.width * .91 / w.w, cv.height * .82 / w.h);
    const x = (cv.width - w.w * zoom) / 2, y = (cv.height - w.h * zoom) / 2;
    ctx.fillStyle = '#101f32'; ctx.fillRect(0, 0, cv.width, cv.height);
    ctx.imageSmoothingEnabled = false; ctx.drawImage(G.mini, x, y, w.w * zoom, w.h * zoom);
    ctx.strokeStyle = '#e7cb8a'; ctx.lineWidth = G.dpr * 2; ctx.strokeRect(x, y, w.w * zoom, w.h * zoom);
    const dot = (px, py, color) => {
      ctx.beginPath(); ctx.arc(x + px / T * zoom, y + py / T * zoom, 4 * G.dpr, 0, 2 * Math.PI);
      ctx.fillStyle = color; ctx.fill(); ctx.strokeStyle = '#172336'; ctx.stroke();
    };
    for (const p of people) if (G.followIds.includes(p.id)) dot(p.x, p.y, p.color);
    if (G.boss) dot(G.boss.x, G.boss.y, '#ffd883');
    G.projection = null;
  }

  // ---------------------------------------------------------- 보간
  function visiblePlayers(now, snap) {
    return (snap?.p || []).map(p => {
      const track = G.tracks.get(p[0]);
      const pos = track ? WinterMotion.remoteAt(track, now, blocked) : { x: p[1], y: p[2] };
      return { id: p[0], ...pos, dir: p[3], moving: !!p[4], bush: !!p[5], dig: !!p[6], lv: p[7] || 1, sg: p[8] || 4, fl: p[9] || 0, hp: p[10] ?? 100, hpValue: p[13], bagValue: p[14], cargo: p[16], angels: p[17] || 0 };
    });
  }

  // ---------------------------------------------------------- 그리기
  function resize() {
    const dpr = Math.min(2, window.devicePixelRatio || 1), W = window.innerWidth, Hh = window.innerHeight;
    G.dpr = dpr;
    if (!W || !Hh) return; // Keep the last valid surface during viewport transitions.
    fit(cv, Math.round(W * dpr), Math.round(Hh * dpr));
    // 화면에 가로 약 420px(=타일 26칸) 정도 보이도록 정수 배율
    const usual = Math.max(2, Math.round(Math.min(W / 420, Hh / 250)));
    G.pixelZoom = G.world?.capture ? dpr * Math.min(usual, Math.max(1, Hh / 330)) : Math.round(dpr * usual);
    G.zoom = G.pixelZoom / dpr;
    fit(view, Math.ceil(cv.width / G.pixelZoom) + 2, Math.ceil(cv.height / G.pixelZoom) + 2);
  }
  window.addEventListener('resize', resize); resize();

  function newFlake(any) { return { x: Math.random() * view.width, y: any ? Math.random() * view.height : -3, v: 10 + Math.random() * 18, s: Math.random() < 0.2 ? 2 : 1, ph: Math.random() * 6 }; }

  let last = performance.now();
  const alarmBanner = document.getElementById('vault-alert');
  function frame(now) {
    requestAnimationFrame(frame);
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    if (!active() || !view.width || !view.height || !cv.width) { if (pad.index != null) { cancelPad(); pad.index = null; } if (alarmBanner.textContent) alarmBanner.textContent = ''; finalBanner.classList.add('hidden'); gameScreen.classList.remove('finisher-active', 'finisher-iris'); G.finisher = null; G.projection = null; Sfx.setSiren(false); return; }
    const st = G.getState(), meId = st.user && st.user.id, isSpec = st.role === 'spectator';
    const phase = st.room && st.room.game && st.room.game.phase;
    const sequence = G.finisher?.until > now ? G.finisher : null;
    const cinema = sequence && !sequence.reduced && !reduceMotion.matches ? sequence : null;
    const age = cinema ? Math.max(0, now - cinema.at) : 0;
    finalBanner.classList.toggle('hidden', !sequence || !!cinema && age < finishHitMs);
    gameScreen.classList.toggle('finisher-active', !!cinema);
    gameScreen.classList.toggle('finisher-iris', !!cinema && age < finishHitMs);
    if (G.finisher && !G.finisher.tree && !G.finisher.reduced && !G.finisher.hitShown && (!cinema || age >= finishHitMs)) showFinisherHit(G.finisher, meId, now, !!cinema);
    if (G.finisher?.hitShown && !G.finisher.fallShown && (!cinema || age >= finishHitMs + 225)) {
      G.finisher.fallShown = true;
      for (const f of G.finisher.deferred) if (f.k === 'death' || f.k === 'kill') {
        feel(f, meId, true, now, true);
        if (f.k === 'kill') G.hooks.onFeed?.(f);
      }
    }
    const push = Math.max(0, Math.min(1, (age - finishHoldMs) / (finishHitMs - finishHoldMs)));
    const pushIn = push * push * (3 - 2 * push);
    const release = cinema ? Math.min(1, (cinema.until - now) / 410) : 0;
    const blend = pushIn * release * release * (3 - 2 * release);
    const ultSlow = !reduceMotion.matches && now - (G.ultGrade ?? -Infinity) < 280;
    const fxDt = dt * (cinema ? (age < finishHoldMs ? .012 : age < finishHitMs ? .06 : age < finishFallMs ? .2 : .65) : ultSlow ? .62 : 1);
    G.actorTime = cinema || ultSlow ? (G.actorTime ?? now) + fxDt * 1000 : now;
    const demoAlarm = G.testAlarm?.until > now ? G.testAlarm : null;
    const alarms = phase === 'battle' && now - G.alarmReceivedAt < 1000 ? G.alarms : [];
    const namedAlarms = alarms.filter(a => a.notice).map(a => G.world.bases.find(b => b.id === a.side)?.name).filter(Boolean);
    const suffix = st.room.mode === 'team' ? ' 팀' : ' 님';
    const banner = demoAlarm ? demoAlarm.event === 'alarm' ? '본부 경보! · 시험' : '금고 털림! · 시험' : namedAlarms.length ? `${namedAlarms.join(', ')}${suffix}의 금고가 털렸어요!` : '';
    if (alarmBanner.textContent !== banner) { alarmBanner.textContent = banner; if (banner) Sfx.play('vaultAlarm'); }
    const lit = G.world.bases.filter(b => alarms.some(a => a.light && a.side === b.id) || b.id === demoAlarm?.side);
    const listener = G.me || { x: G.cam.x + view.width / 2, y: G.cam.y + view.height / 2 };
    const gain = demoAlarm ? 1 : Math.max(0, ...lit.filter(b => alarms.some(a => a.siren && a.side === b.id)).map(b => {
      if (feetInHQ(b, listener.x, listener.y)) return 1;
      const d = Math.hypot(listener.x - (b.x * T + 8), listener.y - ((b.y - 1) * T + 8));
      return Math.max(0, 1 - Math.max(0, d - 70) / 220) ** 1.6;
    }));
    Sfx.setSiren(gain > 0, Math.round(gain * (G.world.security?.sirenVolume ?? 100)));
    const canMove = !isSpec && (phase === 'gather' || phase === 'prepare' || phase === 'battle');
    pollPad(st, phase);
    if (!isSpec) readInput();

    // 내 캐릭터 예측 이동
    const lastSnap = G.snaps[G.snaps.length - 1], mineRow = lastSnap && lastSnap.p.find(q => q[0] === meId);
    const myFl = mineRow ? mineRow[9] || 0 : 0;
    G.meDown = !!(myFl & (FL.down | FL.stuck | FL.waterIce)); if (G.my) G.my.down = G.meDown;
    const sliding = (G.slideUntil && now < G.slideUntil) || (myFl & FL.slide);
    if (G.me && canMove && sliding && G.slideDir && !G.meDown && !meBlocked()) {
      const sp = (G.world.stamina?.slideDist || 48) / (G.world.stamina?.slideSec || .55), vx = G.slideDir.dx * sp * dt, vy = G.slideDir.dy * sp * dt;
      if (!blocked(G.me.x + vx, G.me.y + vy)) { G.me.x += vx; G.me.y += vy; }
      G.me.moving = true;
    } else if (G.me && canMove && (G.input.x || G.input.y) && !(myFl & FL.knock) && !G.meDown && !(phase === 'battle' && meBlocked())) {
      const sprint = G.world.stamina?.runMult || 1.5;
      const mul = (G.my?.mul || 1) / (G.my?.run ? sprint : 1) * (G.run && (!G.world.stamina?.runCost || G.my?.run) ? sprint : 1);
      const spd = G.speed * mul;
      const vx = G.input.x * spd * dt, vy = G.input.y * spd * dt;
      if (!blockedMe(G.me.x + vx, G.me.y, phase)) G.me.x += vx;
      if (!blockedMe(G.me.x, G.me.y + vy, phase)) G.me.y += vy;
      G.me.dir = Math.abs(G.input.x) > Math.abs(G.input.y) ? (G.input.x < 0 ? 2 : 3) : (G.input.y < 0 ? 1 : 0);
      G.me.moving = true;
    } else if (G.me) G.me.moving = false;
    applyMeCorrection(dt, phase);

    const people = visiblePlayers(now, lastSnap);
    if (phase === 'battle') { const mine = G.snaps.length && G.snaps[G.snaps.length - 1].p.find(q => q[0] === meId); G.meStun = !!(mine && (mine[9] & (FL.stun | FL.freeze))); } else G.meStun = false;
    const nameOf = {}, outfits = {}, titles = {};
    (st.room ? st.room.players : []).forEach(p => { nameOf[p.userId] = p.username; outfits[p.userId] = p.outfit; titles[p.userId] = p.title; });
    people.forEach(p => { if (p.id === meId && G.me) Object.assign(p, { x: G.me.x, y: G.me.y, dir: G.me.dir, moving: G.me.moving && !(p.fl & (FL.dead | FL.stun)), me: true, dig: !!G.dig }); p.color = G.colors[p.id] || '#ccc'; p.name = nameOf[p.id] || '?'; });
    if (!isSpec && G.me && !people.some(p => p.me)) people.push({ id: meId, x: G.me.x, y: G.me.y, dir: G.me.dir, moving: G.me.moving, me: true, color: G.colors[meId] || '#ccc', name: nameOf[meId] });
    if (cinema) for (const p of people) {
      const prior = G.finishVisual.get(p.id) || p, speed = Math.min(1, fxDt * 16);
      p.x = prior.x + (p.x - prior.x) * speed; p.y = prior.y + (p.y - prior.y) * speed;
    }
    G.finishVisual = new Map(people.map(p => [p.id, { x: p.x, y: p.y }]));

    // 카메라
    const target = spectateTarget(st, people, phase, isSpec, meId);
    if (isSpec && G.overview) { drawOverview(people); drawMini(people); return; }
    const w = G.world, VW = view.width, VH = view.height, sw = VW - 2, sh = VH - 2;
    G.keyHints = [];
    if (target) {
      const tx = target.x - sw / 2, ty = target.y - 12 - sh / 2;
      G.cam.x += (tx - G.cam.x) * Math.min(1, dt * 10); G.cam.y += (ty - G.cam.y) * Math.min(1, dt * 10);
    }
    G.cam.x = Math.max(0, Math.min(w.w * T - sw, G.cam.x)); G.cam.y = Math.max(0, Math.min(w.h * T - sh, G.cam.y));
    let shx = 0, shy = 0;
    if (!reduceMotion.matches && G.shake && now < G.shake.until) { const k = (G.shake.until - now) / G.shake.dur, a = G.shake.amp * k * k; shx = Math.sin(now / 16) * a; shy = Math.cos(now / 21) * a * .65; }
    if (!reduceMotion.matches && G.recoil && now < G.recoil.until) {
      const k = Math.max(0, Math.min(1, (G.recoil.until - now) / G.recoil.dur)) ** 2;
      shx += G.recoil.x * k; shy += G.recoil.y * k;
    }
    const focus = (base, opening, position, span, max) => {
      // Keep the victim in view at normal scale before pushing toward the circle.
      const safe = Math.min(span * .36, 46);
      const start = Math.max(0, Math.min(max - span, Math.max(position - span + safe, Math.min(position - safe, opening))));
      const end = Math.max(0, Math.min(max - span, position - span / 2));
      return base + (start - base) * release + (end - start) * blend;
    };
    const shakeWeight = cinema && age < finishHitMs ? 0 : 1;
    const cameraX = (cinema ? focus(G.cam.x, cinema.cam.x, cinema.x, sw, w.w * T) : G.cam.x) + shx * shakeWeight;
    const cameraY = (cinema ? focus(G.cam.y, cinema.cam.y, cinema.y - 10, sh, w.h * T) : G.cam.y) + shy * shakeWeight;
    const cx = Math.floor(cameraX), cy = Math.floor(cameraY);

    // 바닥
    vctx.imageSmoothingEnabled = false;

    // 화면 안 오브젝트 + 사람을 y 순서로
    const t = G.actorTime / 1000;
    const r0 = Math.max(0, Math.floor(cy / T) - 7), r1 = Math.min(w.h - 1, Math.floor((cy + VH) / T) + (w.capture ? 15 : 7));
    const draw = [];
    for (let r = r0; r <= r1; r++) for (const o of G.rows[r]) {
      if (o.wx < cx - 130 || o.wx > cx + VW + 130) continue;
      if (o.t === 'snowman') {
        if (phase === 'battle' && st.room.game.tiebreak) continue;
        o.melt = 1 - (G.snowmen[o.team] ?? smMax()) / smMax();
      }
      if (o.t === 'vault') {
        const next = G.vaultLooks?.[o.hq];
        if (next && o.vaultLooks && next.some((lv, i) => lv > o.vaultLooks[i])) { o.glintAt = now; o.glintGold = next[0] > o.vaultLooks[0]; }
        o.vaultLooks = next;
        const coins = phase === 'battle' && now - G.alarmReceivedAt < 1000 ? G.loots?.find(l => l.id === o.hq)?.coins : null;
        const demo = demoAlarm?.event === 'vault' && demoAlarm.side === o.hq;
        o.openCoins = demo ? Math.min(20, Math.ceil((st.me?.vault?.gold || 0) / 100)) : coins == null ? null : Math.max(0, coins);
      }
      if (o.t === 'counter') o.keeper = G.keepers?.find(k => k.side === o.hq);
      const foot = o.t === 'tree' || o.t === 'fenceH' ? 9 : (o.t === 'cabin' || o.t === 'bigtree') ? 32 : o.t === 'captureTree' || o.t === 'captureStall' ? 12 : T;
      const sp = o.t === 'captureTree' ? null : o.t === 'captureStall' ? CaptureArt.stall(o) : o.t === 'captureLights' ? CaptureArt.festoon(o) : Art.objectSprite(o,t);
      draw.push({ y: o.wy + foot - (o.t === 'tuft' ? 16 : 0) - (o.t === 'bush' ? 2 : 0), o, sp });
    }
    const ppl = people.filter(p => p.x > cx - 20 && p.x < cx + VW + 20 && p.y > cy - 10 && p.y < cy + VH + 40);
    ppl.forEach(p => { if (p.id !== cinema?.v) draw.push({ y: p.y, p }); });
    draw.sort((a, b) => a.y - b.y);
    const night = G.forceNight != null ? !!G.forceNight : !!(st.room && st.room.game && st.room.game.night);
    G.night = night;
    const lights = [];
    const sun = night ? null : daylight(st.room?.game, st.clockSkew || 0);
    const myPos = people.find(p => p.id === meId) || target;
    const roofs = G.roofs.filter(o => o.wx - 4 < cx + VW && o.wx + 180 > cx && o.wy - 30 < cy + VH && o.wy + 122 > cy);
    for (const o of roofs) {
      const base = w.bases.find(b => b.id === o.hq);
      o.open = myPos && base && WorldGen.inHQ(base, Math.floor(myPos.x / T), Math.floor((myPos.y - 2) / T));
    }
    const addLights = (o, sp) => {
      if (sp?.lights) for (const [x, y, color, r, strength] of sp.lights) lights.push([o.wx + sp.dx - cx + x, o.wy + sp.dy - cy + y, color, r, strength]);
    };
    for (const { o, sp } of draw) if (o) addLights(o, sp);
    for (const {o} of draw) if (o?.t==='captureTree') {
      const center=!o.team, x=o.wx+8-cx,y=o.wy+12-cy;
      lights.push([x,y-21,'#ffd398',center?68:46,center?.64:.5]);
      if (center) lights.push([x,y-87,'#ffc974',63,.63]);
      const tree=G.capture?.trees.find(t=>t.id===(o.team||'center'));
      const star=tree?.items.find(item=>item[0]);
      if (star) lights.push([x,y+CaptureArt.locate(star,center,tree.goal)[1]*CaptureArt.size(center,tree),'#ffdb83',51,.62]);
    }
    for (const o of roofs) if (!o.open) addLights(o, Art.objectSprite(o, t));
    fit(shadowCv, VW, VH); sctx.clearRect(0, 0, VW, VH);
    if (sun) castShadows(draw, roofs, cx, cy, t, sun, outfits);
    fit(terrainCv, VW, VH);
    terrainCtx.imageSmoothingEnabled = false;
    terrainCtx.fillStyle = '#9fb3cc'; terrainCtx.fillRect(0, 0, VW, VH);
    terrainCtx.drawImage(G.ground, cx, cy, VW, VH, 0, 0, VW, VH);
    const focusX = myPos ? (myPos.x - cx) / VW : .5, focusY = myPos ? (myPos.y - cy) / VH : .5;
    const depth = Math.max(0, Math.min(1, (w.depth ?? 10) / 100));
    vctx.drawImage(terrainCv, 0, 0);
    G.shaderActive = false;
    try {
      if (worldShader === undefined) worldShader = WinterLight.make();
      if (worldShader) {
        G.shaderActive = worldShader(vctx, terrainCv, shadowCv, G.lightMap, cx, cy, sun, reduceMotion.matches ? 0 : t, focusX, focusY, depth);
        if (!G.shaderActive) worldShader = null;
      }
    } catch {
      // A lost/invalid graphics surface must never stop the 2D world and actors.
      worldShader = null;
    }
    if (!G.shaderActive && sun) dayGrade(VW, VH, sun, cx, cy);
    if (sun) { vctx.globalAlpha = 0.42 - sun.elevation * .08; vctx.drawImage(shadowCv, 0, 0); vctx.globalAlpha = 1; }
    const bx = G.boss && Math.round(G.boss.x - cx), by = G.boss && Math.round(G.boss.y - cy);
    WinterLight.reflections(vctx, w, lights, cx, cy, VW, VH, night, reduceMotion.matches ? 0 : t, sun, mirror => {
      const reflect = (x, y, fn, alpha = 1) => {
        if (y < -146 || y > VH + 16 || x < -160 || x > VW + 160) return;
        mirror.save(); mirror.globalAlpha = alpha; mirror.translate(0, Math.round(y * 1.78)); mirror.scale(1, -.78); fn(); mirror.restore();
      };
      for (const d of draw) {
        if (d.o && d.sp) {
          const { o, sp } = d, x = o.wx + sp.dx - cx, y = o.wy + sp.dy - cy;
          reflect(x, d.y - cy, () => mirror.drawImage(sp.img, x, y));
        } else if (d.p) {
          const p = d.p, x = Math.round(p.x - cx), y = Math.round(p.y - cy);
          reflect(x, y, () => {
            if (p.fl & FL.dead) mirror.drawImage(Art.grave(), x - 8, y - 11, 16, 12);
            else { Art.drawCharacter(mirror, x, y, p.color, p.dir, G.anim[p.id]?.f || 0, p.bush ? .5 : 1, outfits[p.id]); if (p.fl & (FL.freeze | FL.waterIce)) iceShell(mirror, x, y); }
          });
        }
      }
      for (const o of roofs) if (!o.open) {
        const sp = Art.objectSprite(o, t), x = o.wx + sp.dx - cx, y = o.wy + sp.dy - cy;
        reflect(x, y + sp.img.height - 3, () => mirror.drawImage(sp.img, x, y));
      }
      if (G.boss) reflect(bx, by, () => paintBoss(mirror, bx, by, t));
      for (const d of G.dummies || []) reflect(d.x - cx, d.y - cy, () => dummySprite(mirror, Math.round(d.x - cx), Math.round(d.y - cy)));
      for (const d of G.drops || []) reflect(d[1] - cx, d[2] - cy, () => paintDrop(mirror, d, cx, cy));
      for (const [, x, y, type, friendly] of G.traps || []) reflect(x - cx, y - cy, () => mirror.drawImage(Art.trapIcon(type), x - cx - 8, y - cy - 8), friendly ? .7 : .2);
      for (const b of G.balls) {
        const mv = ballTravel(b, now), x = Math.round(b.x + b.dx * mv - cx), y = Math.round(b.y + b.dy * mv - cy), n = b.type === 'ult' ? 12 : 8;
        reflect(x, y + 9, () => mirror.drawImage(Art.ball(b.type), x - n / 2, y - n / 2, n, n));
      }
    }, reduceMotion.matches);
    if (phase === 'prepare' && !w.capture) {
      const h = WorldGen.HQ;
      vctx.beginPath(); vctx.rect(0, 0, VW, VH);
      for (const b of w.bases) vctx.rect((b.x + h.inL) * T - cx, (b.y + h.inT) * T - cy, (h.inR - h.inL + 1) * T, (h.inB - h.inT + 1) * T);
      vctx.fillStyle = 'rgba(9,19,42,.25)'; vctx.fill('evenodd');
    }
    drawBossWarning(cx, cy, t);
    drawMarks(cx, cy, now);
    drawBallTrails(cx, cy, now);
    drawSteps(people, cx, cy, now, meId);
    drawTraps(cx, cy, now);
    for (const d of G.drops || []) paintDrop(vctx, d, cx, cy);

    // 나무 뒤에 있는 사람 → 그 나무를 반투명하게
    const behind = new Set();
    ppl.forEach(p => {
      for (const o of draw) {
        if (!o.o || (o.o.t !== 'tree' && o.o.t !== 'bigtree' && o.o.t !== 'cabin')) continue;
        const sp = o.sp; if (!sp) continue;
        const x0 = o.o.wx + sp.dx - cx, y0 = o.o.wy + sp.dy - cy;
        const px = p.x - cx, py = p.y - cy;
        if (p.y < o.y && px > x0 + 2 && px < x0 + sp.img.width - 2 && py - 10 > y0 && py - 20 < y0 + sp.img.height - 8) behind.add(o.o);
      }
    });

    for (const d of draw) {
      if (d.o) {
        const o = d.o, sp = d.sp;
        if (o.t === 'captureTree') {
          const id=o.team||'center', tree=G.capture?.trees.find(t=>t.id===id) || w.capture.trees.find(t=>t.id===id);
          const fx=G.treeShakes.get(id), elapsed=now-(fx?.at??-Infinity), ttl=fx?.complete ? 1100 : 440;
          const animated=!reduceMotion.matches;
          const tap=animated && elapsed<ttl ? Math.sin(elapsed/(fx.complete?85:38))*(1-elapsed/ttl)**2*(fx.op==='detach'?.065:.055) : 0;
          if (tree) {
            const z=CaptureArt.size(id==='center',tree), distance=myPos && tree.y-myPos.y;
            const sway=tap+(animated&&tree.stripping?Math.sin(now*.012)*.021:0);
            const glows = G.ornamentGlows.get(id);
            const highlights = glows && new Map();
            if (glows) for (const [slot,at] of glows) {
              const age=(now-at)/1050;
              if (age>=1) glows.delete(slot);
              else if (animated) highlights.set(slot,(1-age)**1.5);
            }
            Art.shadowBlob(vctx,tree.x-cx,tree.y-cy,id==='center'?65:42,8,.24);
            vctx.save();
            if (!cinema && myPos && distance>0 && distance<146*z && Math.abs(tree.x-myPos.x)<(60-distance*.34)*z) vctx.globalAlpha=.48;
            CaptureArt.draw(vctx,tree.x-cx,tree.y-cy,tree,{sway,glows:highlights,time:animated ? t : 0,light:img=>WinterLight.scenery(img,o.wx,o.wy,sun)}); vctx.restore();
          }
          continue;
        }
        if (!sp) continue;
        const x = o.wx + sp.dx - cx, y = o.wy + sp.dy - cy;
        if (sp.shadow && (night || !sp.cast)) Art.shadowBlob(vctx, x + sp.shadow[0], y + sp.shadow[1], sp.shadow[2], sp.shadow[3]);
        if (sp.cast && (o.t === 'tree' || o.t === 'lamp' || o.t === 'fenceH' || o.t === 'fenceV')) Art.shadowBlob(vctx, o.wx + 8 - cx, d.y - cy, o.t === 'fenceH' ? 9 : 6, 3, .19);
        const shk = o.t === 'pile' && o.full && (o.digging || (o.shakeT && now - o.shakeT < 300)) ? Math.round(Math.sin(now / 35)) : 0;
        const image = WinterLight.scenery(sp.img, o.wx, o.wy, sun);
        const edge = Math.max(0, Math.min(1, (Math.hypot((x + image.width / 2 - focusX * VW) / VH, (y + image.height / 2) / VH - focusY) - .28) / .67));
        const softened = WinterLight.softSprite(image, edge * edge * (3 - 2 * edge) * depth);
        if (behind.has(o)) vctx.globalAlpha = 0.45;
        const pad = softened ? 4 : 0;
        vctx.drawImage(softened || image, x + shk - pad, y - pad);
        vctx.globalAlpha = 1;
        if (phase === 'battle' && o.keeper?.hp > 0 && o.keeper.hp < o.keeper.max) hpBar(x + 24, y - 3, o.keeper.hp / o.keeper.max, '#a3e4f1');
        if (o.t === 'vault' && !reduceMotion.matches && now - o.glintAt < 1000) {
          const f = (now - o.glintAt) / 1000;
          vctx.fillStyle = o.glintGold ? '#ffe985' : '#9ff4ff'; vctx.globalAlpha = 1 - f;
          for (let i = 0; i < 10; i++) { const a = i * Math.PI / 5; vctx.fillRect(Math.round(x + 21 + Math.cos(a) * (8 + f * 35)), Math.round(y + 14 + Math.sin(a) * (8 + f * 24) - f * 13), 2, 2); }
          vctx.globalAlpha = 1;
        }
        if (o.t === 'cabin') smoke(x + 54, y, t, o.x);
        if (o.t === 'snowman' && !st.room.game.tiebreak) hpBar(x + (sp.bar ? sp.bar[0] : 10), y + (sp.bar ? sp.bar[1] : -4), (G.snowmen[o.team] ?? smMax()) / smMax(), o.color);
      } else {
        const p = d.p;
        if (p.fl & FL.dead) { const gimg = Art.grave(); vctx.drawImage(gimg, Math.round(p.x - cx - 8), Math.round(p.y - cy - 11), 16, 12); continue; }
        const a = G.anim[p.id] || (G.anim[p.id] = { f: 0, acc: 0 });
        const up = Art.levelLook(p.lv || 1);
        if (up.glow > 0 && !p.bush) Art.aura(vctx, p.x - cx, p.y - cy - 1, up.color, up.glow, t);
        if (p.moving) { a.acc += fxDt * ((p.fl & FL.run) ? 1.6 : 1); if (a.acc > 0.14) { a.acc = 0; a.f = (a.f + 1) % 4; } } else a.f = 0;
        const ornaments = G.capture?.carrying[p.id];
        let alpha = p.bush && !ornaments?.length ? 0.5 : 1;
        if ((p.fl & FL.invuln) && Math.floor(t * 10) % 2) alpha *= 0.4;
        const hurtK = G.hurt[p.id] ? (now - G.hurt[p.id]) / 350 : 1;
        const shake = !reduceMotion.matches && (p.fl & FL.stun) ? Math.round(Math.sin(t * 43) * 2) : 0;
        const enemy = !p.me && !allyOf(p.id) && !isSpec;
        const bounce = !reduceMotion.matches && hurtK < .73 ? 5 * Math.abs(Math.sin(hurtK * Math.PI * 2 / .73)) * (1 - hurtK / .73) : 0;
        const dx0 = p.x - cx + shake, dy0 = p.y - cy - bounce;
        if (p.fl & FL.slide) { vctx.save(); vctx.translate(Math.round(dx0), Math.round(dy0)); if (p.dir >= 2) vctx.rotate((p.dir === 2 ? 1 : -1) * .82); else { vctx.scale(1, p.dir === 0 ? .65 : .8); vctx.translate(0, p.dir === 0 ? -4 : 3); } vctx.translate(-Math.round(dx0), -Math.round(dy0)); }
        const recoil = !reduceMotion.matches && hurtK < .52;
        if (recoil) {
          const pulse = Math.sin(Math.PI * hurtK / .52);
          vctx.save(); vctx.translate(dx0, dy0 - 5); vctx.scale(1 + pulse * .14, 1 - pulse * .1); vctx.translate(-dx0, 5 - dy0);
        }
        if (p.cargo) Art.drawOutlined(vctx, dx0, dy0, p.color, p.dir, a.f, '#ffe675', alpha, outfits[p.id]);
        else if (enemy && phase !== 'prepare') Art.drawOutlined(vctx, dx0, dy0, p.color, p.dir, a.f, p.color, alpha, outfits[p.id]);
        else Art.drawCharacter(vctx, dx0, dy0, p.color, p.dir, a.f, alpha, outfits[p.id]);
        if (hurtK < .65) Art.tintOver(vctx, dx0, dy0, p.color, p.dir, a.f, '#e8f6ff', .72 * (1 - hurtK / .65), outfits[p.id]);
        if (ornaments?.length) CaptureArt.carried(vctx,dx0,dy0,p.color,ornaments,a.f,p.dir,reduceMotion.matches ? 0 : t,alpha);
        if (recoil) vctx.restore();
        if (p.fl & FL.slide) vctx.restore();
        if (up.angel && !p.bush) {
          const sparkleTime = reduceMotion.matches ? 0 : t;
          const x = Math.round(dx0), y = Math.round(dy0);
          for (let j = 1; j < p.angels; j++) {
            const span = 10 + j * 2, h = Math.round(4 * Math.sin(sparkleTime * 2 + j));
            vctx.fillStyle = ['#ffe4a0', '#acf4e6', '#bdc4ff', '#ffc3e5'][j - 1];
            for (const side of [-1, 1]) {
              vctx.fillRect(x + side * span, y - 14 - j * 2 + h, 2, 5);
              vctx.fillRect(x + side * (span - 2), y - 11 - j * 2 + h, 2, 3);
            }
          }
          Art.angelRing(vctx, p.x - cx, Math.round(p.y - cy - 36), sparkleTime, p.angels);
          for (let j = 0; j < p.angels * 5; j++) { const a = sparkleTime * (1 + j % 2) + j * 2.39, r = 8 + j % 6 + p.angels; vctx.fillStyle = `hsl(${(j * 61 + sparkleTime * 72) % 360} 100% 74%)`; const px = Math.round(dx0 + Math.cos(a) * r), py = Math.round(dy0 - 12 + Math.sin(a) * (5 + j % 7)); vctx.fillRect(px, py, 2, 2); if (p.angels >= 3 && j % 4 === 0) { vctx.fillRect(px - 1, py + 1, 4, 1); vctx.fillRect(px + 1, py - 1, 1, 4); } }
        }
        statusFx(p, cx, cy, t);
        if (p.bush && !ornaments?.length) bushOverlay(p.x - cx, p.y - cy);
        if (p.dig) digSwing(p, cx, cy, t);
      }
    }
    // 본부 지붕: 내가 그 본부 안에 있으면 지붕을 걷어서 안이 보이게
    for (const o of roofs) {
      const sp = Art.objectSprite(o, t); const x = o.wx + sp.dx - cx, y = o.wy + sp.dy - cy;
      if (x > VW || y > VH || x + sp.img.width < 0 || y + sp.img.height < 0) continue;
      const inside = o.open;
      const k = o._a == null ? (o._a = inside ? 0 : 1) : (o._a += ((inside ? 0 : 1) - o._a) * Math.min(1, dt * 8));
      if (k < 0.03) continue;
      Art.shadowBlob(vctx, x + sp.img.width / 2, y + sp.img.height - 3, sp.img.width / 2, 7, .22 * k);
      vctx.globalAlpha = k; vctx.drawImage(WinterLight.scenery(sp.img, o.wx, o.wy, sun), x, y); vctx.globalAlpha = 1;
      if (k > 0.5) smoke(x + 146, y + 2, t, o.x);
    }
    if (phase === 'prepare' && !w.capture) for (const base of w.bases) {
      const h = WorldGen.HQ, x = (base.x + h.doorL) * T - cx, y = (base.y + h.bottom) * T + 1 - cy, width = (h.doorR - h.doorL + 1) * T;
      const gate = Art.closedGate(width, base.color);
      vctx.drawImage(WinterLight.scenery(gate, x + cx, y + cy, sun), Math.round(x - 4), Math.round(y - 29));
    }
    // 눈덩이 + 맞은 효과
    if (G.boss) {
      const b = G.boss;
      Art.shadowBlob(vctx, bx, by, 17, 5); paintBoss(vctx, bx, by, t);
      hpBar(bx, by - 48, b.hp / b.max, b.phase === 2 ? '#ff4a49' : b.type === 'santa' ? '#ff7b70' : '#9dde70');
      if (b.staggered) keyHint(bx, by - 58, '휘청!');
      else if (b.aim) keyHint(bx, by - 58, '!');
    }
    for (const [, x, y, star, color, cut] of G.capture?.drops || []) { Art.shadowBlob(vctx,x-cx,y-cy+4,8,3,.45); CaptureArt.jewel(vctx,x-cx,y-cy,star,color,cut,.8); }
    drawBalls(cx, cy, cinema ? cinema.at + age * .012 : now, t, cinema?.balls);
    if (cinema) drawFinisher(cinema, age, cx, cy, outfits);
    drawFx(cx, cy, now);
    drawDigFx(cx, cy, now);
    drawParts(cx, cy, fxDt, people);
    // 조준선 (전투 중 마우스를 올리거나 오른쪽 화면을 누르고 있을 때)
    if (!cinema && phase === 'battle' && !isSpec && G.me && !meBlocked() && mayAim()) drawAim(cx, cy, now);
    if (!cinema && phase === 'battle' && !isSpec && G.charge) drawCharge(people.find(q => q.me), cx, cy, now);
    // 파기 진행 막대 + 상호작용 표시
    const meD = people.find(q => q.me);
    if (phase === 'battle' && !w.capture && (!st.room.game.tiebreak || G.lootWindow) && (!st.room.game.tutorial || st.room.game.tutorial.step === 'loot')) drawLoots(cx, cy, t, meD, isSpec);
    if (meD && phase === 'battle' && G.bm && G.bm.loot) {
      const L = G.bm.loot, f = L.sec > 0 ? 1 - Math.max(0, L.endsAt - (Date.now() + (st.clockSkew || 0))) * (L.rate || 1) / (L.sec * 1000) : 1;
      G.lootGauge = { x: meD.x - cx, y: meD.y - cy - 44, f: Math.max(0, Math.min(1, f)) };
    } else if (meD && !G.capture?.unhook && G.dig) {
      const f = 1 - Math.max(0, G.dig.endsAt - Date.now()) / (G.dig.sec * 1000);
      progressBar(meD.x - cx, meD.y - cy - 38, f);
    } else if (meD && !isSpec && !G.capture?.unhook) {
      const n = nearInfo();
      if (n && n.kind === 'dig') { const px = n.pile.wx + 8 - cx, py = n.pile.wy - 6 - cy; keyHint(px, py, 'E'); }
      if (n?.kind === 'pickup') { const d = nearDrop(); if (d) keyHint(d[1] - cx, d[2] - cy - 17, 'E'); }
      if (n?.point) keyHint(n.point[0] - cx, n.point[1] - cy - (n.kind === 'ornamentDetach' ? 88 : 12), n.key);
    }
    if (!(meD && phase === 'battle' && G.bm && G.bm.loot)) G.lootGauge = null;
    // 얻은 물건이 머리 위로 떠오름
    G.pops = G.pops.filter(pp => now - pp.t0 < 1600);
    G.popTags = [];
    G.pops.forEach(pp => drawPop(pp, cx, cy, (now - pp.t0) / 1600));
    // 체력 막대 (이름표는 확대한 뒤 선명하게 따로 그림)
    const tags = [];
    if (phase === 'battle') for (const d of G.dummies || []) {
      const x = Math.round(d.x - cx), y = Math.round(d.y - cy);
      if (x < -26 || x > VW + 26 || y < -26 || y > VH + 35) continue;
      Art.shadowBlob(vctx, x, y, 11, 3);
      dummySprite(vctx, x, y);
      hpBar(x, y - 30, d.hp / d.max, '#f4c774');
      tags.push({ x, y: y - 36, name: `${d.tutorial ? '눈사람 봇' : `더미 ${d.id}`} · ${Math.ceil(d.hp)}/${d.max}`, color: '#f4c774' });
    }
    const home = myBase(), vault = st.me?.vault;
    if (home && vault && G.me && feetInHQ(home, G.me.x, G.me.y)) {
      const safe = w.objects.find(o => o.t === 'vault' && o.hq === home.id) || w.objects.find(o => o.t === 'vault' && o.x === home.x - 3 && o.y === home.y + WorldGen.HQ.inT);
      if (safe) tags.push({ x: safe.x * T + 16 - cx, y: safe.y * T - cy - 15, name: `금고 잔액 ${vault.gold.toLocaleString()}G`, interest: `예상 이자 +${vault.nextInterest.toLocaleString()}G` });
    }
    ppl.forEach(p => {
      if ((p.fl & FL.dead) || p.id === cinema?.v) return;
      const cargo = G.capture?.carrying[p.id];
      const x = Math.round(p.x - cx), y = Math.round(p.y - cy - (cargo?.some(item=>item[0]) ? 65 : cargo?.length ? 55 : 30));
      const shake = now - (G.hurt[p.id] || -1000) < 250 && !reduceMotion.matches ? Math.sin(now * .12) * 3 : 0;
      if (['battle', 'gather'].includes(phase)) { playerHp(x + shake, y + 3, p.hp / 100, p.color); tags.push({ x: x + 14, y: y + 4, name: String(Math.max(0, p.hpValue ?? 100)), small: true }); }
      if (!p.me && !allyOf(p.id) && !isSpec && phase === 'gather') { playerHp(x, y - 16, Math.min(1, (p.bagValue || 0) / 500), '#ffd166'); tags.push({ x, y: y - 22, name: `약 ${(p.bagValue || 0).toLocaleString()}G`, color: '#ffd166', ink: '#ffe5a5' }); }
      if (p.cargo) { tags.push({ x, y: y - 28, name: p.cargo > 0 ? `◆ 금고 운반 · ${p.cargo.toLocaleString()}G` : '◆ 금고 운반', color: '#ffbd46', ink: '#ffe096' }); vctx.drawImage(Art.coin('front'), x + 9, y + 14, 9, 9); }
      const em = G.emotes?.[p.id]; if (em?.until > now) tags.push({ x: x + 14, y: y + 1, name: em.emoji, emote: true });
      const title = titles[p.id]; if (title) tags.push({ x, y: y - 11, name: title.name, title: true, color: title.color === 'rainbow' ? '#f3aefc' : title.color, ink: title.color });
      if (p.fl & FL.loot && !p.me) { vctx.fillStyle = '#ffe37a'; for (let i = 0; i < 3; i++) if (Math.floor(t * 4) % 3 >= i) vctx.fillRect(x - 4 + i * 3, y - 14, 2, 2); }
      tags.push({ x, y, name: p.name || '?', me: !!p.me, color: p.color });
    });

    // 아침/밤 조명
    if (night) {
      if (!w.capture) for (const b of w.bases) for (const dx of [-3, 3]) lights.push([(b.x + dx) * T + 8 - cx, (b.y + WorldGen.HQ.inT + 1) * T + 8 - cy, '#ffd19a', 61, .9]);
      ppl.forEach(p => { if (!(p.fl & FL.dead) && (p.me || allyOf(p.id) || isSpec)) lights.push([p.x - cx, p.y - cy - 10, '#ffcf9a', p.me ? 44 : 32, p.me ? .46 : .34]); });
      (G.fxLights || []).forEach(L => lights.push([L[0] - cx, L[1] - cy, L[2], L[3]]));
      nightLight(lights, VW, VH, t);
    } else localDayLights(lights, VW, VH, sun.dusk);
    for (const b of lit) alarmLights(b, cx, cy, VW, VH, now / 1000, night, roofs.some(o => o.hq === b.id && o.open));
    G.fxLights = [];

    // 눈 내림 + 은은한 겨울 색조
    const need = Math.round(VW * VH / 900);
    while (G.flakes.length < need) G.flakes.push(newFlake(true));
    if (G.flakes.length > need) G.flakes.length = need;
    vctx.fillStyle = '#ffffff';
    G.flakes.forEach(f => {
      f.y += f.v * fxDt; f.x += (Math.sin(t + f.ph) * 6 - 3) * fxDt;
      if (f.y > VH) Object.assign(f, newFlake(false)); if (f.x < 0) f.x += VW; if (f.x > VW) f.x -= VW;
      if (!w.capture && w.bases.some(b => WorldGen.inHQ(b, Math.floor((f.x + cx) / T), Math.floor((f.y + cy) / T)))) return;
      vctx.globalAlpha = (f.s === 2 ? 0.95 : 0.75) * (night ? 0.55 : 1); vctx.fillRect(Math.round(f.x), Math.round(f.y), f.s, f.s);
    });
    vctx.globalAlpha = 1;
    const vg = vctx.createRadialGradient(VW / 2, VH / 2, Math.min(VW, VH) * 0.35, VW / 2, VH / 2, Math.max(VW, VH) * 0.75);
    vg.addColorStop(0, 'rgba(40,50,110,0)'); vg.addColorStop(1, night ? 'rgba(30,36,90,.28)' : 'rgba(37,56,87,.12)');
    vctx.fillStyle = vg; vctx.fillRect(0, 0, VW, VH);

    // 확대해서 실제 화면에
    ctx.imageSmoothingEnabled = false;
    screenImpact(cx, cy, now, VW, VH);
    const scale = 1 + .78 * blend, Z = G.pixelZoom * scale;
    const ox = (1 - scale) * cv.width / 2 - (cameraX - cx) * Z, oy = (1 - scale) * cv.height / 2 - (cameraY - cy) * Z;
    G.projection = { cx, cy, z: Z, ox, oy };
    ctx.save(); ctx.translate(ox, oy);
    ctx.drawImage(view, 0, 0, VW * Z, VH * Z);
    drawNameTags(tags.concat(G.popTags || []), Z);
    if (!cinema) drawKeyHints(Z);
    drawDmg(cx, cy, now, Z);
    if (G.lootGauge) lootRing(G.lootGauge, Z);
    ctx.restore();
    const unhook = !cinema && !isSpec && meD && phase === 'battle' && G.capture?.unhook;
    if (unhookPanel.hidden !== !unhook) unhookPanel.hidden = !unhook;
    if (unhook) {
      const clamp = (value, lo, hi) => Math.max(lo, Math.min(hi, value));
      const x = clamp((ox + (meD.x - cx) * Z) / G.dpr, 80, (cv.width / G.dpr) - 80);
      const y = clamp((oy + (meD.y - cy - 50) * Z) / G.dpr, 88, (cv.height / G.dpr) - 12);
      unhookPanel.style.left = `${Math.round(x)}px`;
      unhookPanel.style.top = `${Math.round(y)}px`;
      const pct = Math.floor(clamp((Date.now() + (st.clockSkew || 0) - unhook.startsAt) / (unhook.endsAt - unhook.startsAt) * 100, 0, 100));
      if (unhookProgress.value !== pct) unhookProgress.value = pct;
    }
    if (!cinema && st.room.game.tutorial) {
      drawTutorialSpotlight(st.room.game.tutorial.step);
      drawTutorialDirection(st.room.game.tutorial.step);
    }
    if (cinema && !cinema.tree) drawFinishIris(cinema, age, pushIn, G.projection);
    drawMini(people);
  }

  function drawTutorialSpotlight(step) {
    if (step === 'done' || !G.me) return;
    const home = myBase(), enemy = G.world.bases.find(b => b.id !== home?.id);
    const base = step === 'loot' ? enemy : ['carry', 'sell', 'buy', 'upgrade', 'deposit', 'withdraw', 'interest'].includes(step) ? home : null;
    const vault = step === 'loot' && G.loots?.find(l => l.id === enemy?.id);
    const baseCenter = base && { x: (base.x + .5) * T, y: (base.y + 2.5) * T };
    const pile = step === 'dig' && (nearestPile() || G.piles.reduce((near, p) => p.full && (!near || Math.hypot(p.x * T + 8 - G.me.x, p.y * T + 10 - G.me.y) < Math.hypot(near.x * T + 8 - G.me.x, near.y * T + 10 - G.me.y)) ? p : near, null));
    const goal = (pile && { x: pile.x * T + 8, y: pile.y * T + 10 }) || (step === 'attack' && G.dummies?.[0]) || (vault && insideAnyHQ() ? vault : baseCenter) || G.me;
    const { cx, cy, z, ox, oy } = G.projection;
    const x = Math.max(0, Math.min(cv.width, (goal.x - cx) * z + ox));
    const y = Math.max(0, Math.min(cv.height, (goal.y - cy - 8) * z + oy));
    const radius = Math.min((base ? 88 : 55) * z, Math.min(cv.width, cv.height) * .44);
    const glow = ctx.createRadialGradient(x, y, radius * .48, x, y, radius);
    glow.addColorStop(0, 'rgba(7,12,29,0)');
    glow.addColorStop(1, 'rgba(7,12,29,.57)');
    ctx.fillStyle = glow; ctx.fillRect(0, 0, cv.width, cv.height);
  }

  function drawTutorialDirection(step) {
    const own = myBase(), enemy = G.world.bases.find(b => b.id !== own?.id);
    const bot = step === 'attack' && G.dummies?.[0];
    const base = step === 'loot' ? enemy : step === 'carry' ? own : null;
    const target = bot || (base && { x: (base.x + (WorldGen.HQ.doorL + WorldGen.HQ.doorR + 1) / 2) * T, y: (base.y + WorldGen.HQ.bottom + .5) * T });
    if (!target) return;
    const { cx, cy, z, ox, oy } = G.projection, d = G.dpr;
    const tx = (target.x - cx) * z + ox, ty = (target.y - cy) * z + oy - (bot ? 34 * z : 0);
    const mx = cv.width * .5, my = cv.height * .52, dx = tx - mx, dy = ty - my;
    const top = Math.min(180 * d, cv.height * .45), bottom = cv.height - Math.min(125 * d, cv.height * .30);
    const side = Math.min(170 * d, cv.width * .24);
    const f = Math.min(1, (mx - side) / (Math.abs(dx) || 1), (dy > 0 ? bottom - my : my - top) / (Math.abs(dy) || 1));
    const label = bot ? '연습 눈사람' : step === 'loot' ? '적 본부' : '우리 본부';
    const s = (step === 'loot' ? 3 : 2.4) * d;
    ctx.save(); ctx.translate(Math.round(mx + dx * f), Math.round(my + dy * f - (f === 1 ? 26 * d : 0)));
    ctx.save(); ctx.rotate(f < 1 ? Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * Math.PI / 4 : Math.PI / 2); ctx.scale(s, s);
    const arrow = [[-7,-2],[0,-2],[0,-5],[2,-5],[2,-4],[4,-4],[4,-3],[6,-3],[6,-2],[8,-2],[8,2],[6,2],[6,3],[4,3],[4,4],[2,4],[2,5],[0,5],[0,2],[-7,2]];
    ctx.beginPath(); arrow.forEach(([x,y], i) => i ? ctx.lineTo(x,y) : ctx.moveTo(x,y)); ctx.closePath();
    ctx.lineJoin = 'miter'; ctx.lineWidth = 2; ctx.strokeStyle = '#19223b'; ctx.stroke(); ctx.fillStyle = '#ffcf63'; ctx.fill();
    ctx.fillStyle = '#fff1b0'; ctx.fillRect(-6,-1,12,1); ctx.fillStyle = '#d18a36'; ctx.fillRect(-6,1,9,1); ctx.restore();
    ctx.font = `bold ${14 * d}px system-ui, sans-serif`; ctx.textAlign = 'center';
    const labelWidth = Math.ceil(ctx.measureText(label).width + 17 * d);
    ctx.fillStyle = '#19223b'; ctx.fillRect(-labelWidth / 2, -53 * d, labelWidth, 23 * d);
    ctx.fillStyle = '#ffcf63'; ctx.fillRect(-labelWidth / 2, -53 * d, labelWidth, 2 * d);
    ctx.fillStyle = '#fff4ca'; ctx.fillText(label, 0, -36 * d); ctx.restore();
  }

  // ---------------------------------------------------------- 7단계: 그림자 · 밤 조명
  const shadowCv = Art.mk(4, 4), sctx = shadowCv.getContext('2d');
  const lightCv = Art.mk(4, 4), lctx = lightCv.getContext('2d');
  const terrainCv = Art.mk(4, 4), terrainCtx = terrainCv.getContext('2d', { alpha: false });
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let worldShader;
  function fit(c, w, h) { if (c.width !== w || c.height !== h) { c.width = w; c.height = h; } }
  function daylight(game, skew) {
    const p = game?.sunriseAt ? Math.max(0, Math.min(1, (Date.now() + skew - game.sunriseAt) / (game.sunSpan || 300000))) : 0.35;
    const elevation = Math.sin(Math.PI * (0.08 + p * 0.84));
    const angle = 0.48 + p * (Math.PI - 0.96), stretch = 0.34 + (1 - elevation) * 1.55;
    return { x: Math.cos(angle) * stretch, y: Math.sin(angle) * stretch * 0.64, elevation, dusk: .57 + .43 * p * p };
  }
  function castShadows(draw, roofs, cx, cy, t, sun, outfits) {
    for (const o of roofs) {
      if (o.open) continue;
      const sp = Art.objectSprite(o, t), x = o.wx + sp.dx - cx, y = o.wy + sp.dy - cy;
      if (x < -320 || x > view.width + 200 || y < -270 || y > view.height + 100) continue;
      Art.castShadow(sctx, sp.img, x, y + sp.img.height, sp.img.height, sun.x, sun.y, 1);
    }
    for (const d of draw) {
      if (d.o) {
        if (d.o.t === 'captureTree') {
          const id=d.o.team||'center', img=Art.bigTree(0,true);
          const s=CaptureArt.size(id==='center',G.capture?.trees.find(t=>t.id===id));
          sctx.save();
          sctx.translate(d.o.wx+8-cx,d.o.wy+12-cy);
          sctx.scale(s*104/64,s*1.5);
          Art.castShadow(sctx,img,-32,0,100,sun.x,sun.y,1);
          sctx.restore();
          continue;
        }
        const sp = d.sp; if (!sp || !sp.cast) continue;
        const x0 = d.o.wx + sp.dx - cx, y0 = d.o.wy + sp.dy - cy;
        Art.castShadow(sctx, sp.img, x0, y0 + sp.cast, sp.cast, sun.x, sun.y, 1);
      } else {
        const p = d.p; if ((p.fl & FL.dead) || p.bush) continue;
        const a = G.anim[p.id] || { f: 0 }, img = Art.character(p.color, p.dir, a.f, outfits[p.id]), fr = img.height - 3;
        const X = Math.round(p.x - cx - img.width / 2), Y = Math.round(p.y - cy - img.height + 2);
        Art.castShadow(sctx, img, X, Y + fr, fr, sun.x, sun.y, 1);
      }
    }
  }
  function localDayLights(lights, width, height, dusk) {
    vctx.save(); vctx.globalCompositeOperation = 'screen';
    for (const [x, y, color, r] of lights) {
      if (x < -r || y < -r || x > width + r || y > height + r) continue;
      vctx.globalAlpha = .20 + dusk * .15;
      vctx.drawImage(Art.lightSprite(color, r), x - r, y - r, r * 2, r * 2);
    }
    vctx.restore();
  }
  /** 밤: 어두운 남색을 곱하고 가로등·창문·내 주변만 따뜻하게 밝힘 */
  function nightLight(lights, VW, VH, t) {
    fit(lightCv, VW, VH);
    lctx.globalCompositeOperation = 'source-over'; lctx.globalAlpha = 1;
    const moon = lctx.createRadialGradient(VW * .72, -VH * .13, 0, VW * .72, -VH * .13, Math.max(VW, VH));
    moon.addColorStop(0, '#667ba8'); moon.addColorStop(1, '#29345c'); lctx.fillStyle = moon; lctx.fillRect(0, 0, VW, VH);
    lctx.globalCompositeOperation = 'lighter';
    for (const [x, y, c, r, strength] of lights) {
      if (x < -r || y < -r || x > VW + r || y > VH + r) continue;
      lctx.globalAlpha = strength ?? (0.97 + Math.sin(t * 7 + x * 0.3) * 0.03);
      lctx.drawImage(Art.lightSprite(c, r), Math.round(x - r), Math.round(y - r), r * 2, r * 2);
    }
    vctx.globalCompositeOperation = 'multiply'; vctx.drawImage(lightCv, 0, 0);
    vctx.globalCompositeOperation = 'lighter';
    for (const [x, y, c, r, strength = 1] of lights) {
      if (x < -r || y < -r || x > VW + r || y > VH + r) continue;
      const rr = Math.round(r * 0.53); vctx.globalAlpha = 0.23 * strength;
      vctx.drawImage(Art.lightSprite(c, rr), Math.round(x - rr), Math.round(y - rr), rr * 2, rr * 2);
    }
    vctx.globalCompositeOperation = 'source-over'; vctx.globalAlpha = 1;
  }
  function dayGrade(VW, VH, sun, cx, cy) {
    vctx.save();
    const high = sun.elevation;
    const gold = `255,${Math.round(200 + high * 42)},${Math.round(122 + high * 88)}`;
    vctx.globalCompositeOperation = 'soft-light';
    vctx.fillStyle = `rgba(${gold},${0.42 - high * 0.14})`; vctx.fillRect(0, 0, VW, VH);
    vctx.globalCompositeOperation = 'screen';
    const x = VW * (0.5 - 0.40 * sun.x), y = -VH * (0.08 + high * 0.16);
    const g = vctx.createRadialGradient(x, y, 0, x, y, Math.max(VW, VH) * 1.16);
    g.addColorStop(0, `rgba(${gold},.70)`);
    g.addColorStop(0.38, `rgba(${gold},${0.19 + high * 0.13})`);
    g.addColorStop(1, `rgba(217,237,255,${high * 0.10})`);
    vctx.fillStyle = g; vctx.fillRect(0, 0, VW, VH);
    // Broad shafts are anchored to the scenery and aligned with the cast shadows.
    const lean = Math.max(-3.2, Math.min(3.2, sun.x / sun.y));
    const step = 118, origin = cy * lean - cx;
    vctx.transform(1, 0, lean, 1, 0, 0);
    const first = Math.floor((-Math.max(0, lean * VH) - origin) / step) - 1;
    const last = Math.ceil((VW - Math.min(0, lean * VH) - origin) / step);
    for (let i = first; i <= last; i++) {
      const p = origin + i * step, narrow = i % 2 !== 0, width = narrow ? 24 : 55;
      const ray = vctx.createLinearGradient(p, 0, p + width, 0);
      ray.addColorStop(0, `rgba(${gold},0)`);
      ray.addColorStop(0.43, `rgba(${gold},${(narrow ? 0.21 : 0.39) - high * 0.09})`);
      ray.addColorStop(1, `rgba(${gold},0)`);
      vctx.fillStyle = ray; vctx.fillRect(p, 0, width, VH);
    }
    vctx.restore();
  }

  // ---------------------------------------------------------- 6단계 그리기: 발자국 · 덫 · 눈 흩날림 · 금고 털기 원
  function drawSteps(people, cx, cy, now, meId) {
    for (const p of people) {
      if (!p.moving || p.bush || (p.fl & FL.dead)) continue;
      const L = G.lastStep[p.id];
      const skid = !!(p.fl & FL.slide) || p.me && G.slideUntil > now && !G.meDown;
      if (L && Math.hypot(p.x - L.x, p.y - L.y) < (skid ? 3 : 7)) continue;
      const side = L ? -L.side : 1;
      G.lastStep[p.id] = { x: p.x, y: p.y, side };
      const h = p.dir === 2 || p.dir === 3;
      G.steps.push({ x: p.x + (skid || h ? 0 : side * 2), y: p.y + (!skid && h ? side * 1.5 : 0), h, skid, t0: now });
      if (p.me && !skid && window.Sfx) Sfx.play('step');
    }
    if (G.steps.length > 400) G.steps.splice(0, G.steps.length - 400);
    G.steps = G.steps.filter(f => now - f.t0 < (f.skid ? 1900 : 6000));
    for (const f of G.steps) {
      const x = Math.round(f.x - cx), y = Math.round(f.y - cy);
      if (x < -4 || y < -4 || x > view.width + 4 || y > view.height + 4) continue;
      vctx.globalAlpha = (f.skid ? .72 : .5) * (1 - (now - f.t0) / (f.skid ? 1900 : 6000));
      vctx.fillStyle = '#9fb2d3';
      if (f.skid) {
        if (f.h) vctx.fillRect(x - 3, y - 1, 7, 2); else vctx.fillRect(x - 1, y - 3, 2, 7);
        vctx.fillStyle = '#effaff';
        if (f.h) vctx.fillRect(x - 3, y + 1, 7, 1); else vctx.fillRect(x + 1, y - 3, 1, 7);
      } else if (f.h) vctx.fillRect(x - 1, y - 1, 2, 1); else vctx.fillRect(x, y - 1, 1, 2);
    }
    vctx.globalAlpha = 1;
  }
  function drawTraps(cx, cy, now) {
    for (const [, x, y, type, friendly] of G.traps) {
      const X = Math.round(x - cx), Y = Math.round(y - cy);
      if (X < -10 || Y < -10 || X > view.width + 10 || Y > view.height + 10) continue;
      vctx.globalAlpha = friendly ? .65 : type === 'trap_mine' ? .16 : .38; vctx.drawImage(Art.trapIcon(type), X - 8, Y - 9); vctx.globalAlpha = 1;
    }
  }
  function drawDigFx(cx, cy, now) {
    G.digFx = G.digFx.filter(f => now - f.t0 < 600);
    // 파는 중인 눈더미에서 눈이 조금씩 흩날림
    G.piles.forEach(p => { p.digging = false; });
    const last = G.snaps[G.snaps.length - 1];
    if (last) for (const q of last.p) if (q[6]) {
      const pile = G.piles.find(pl => pl.full && Math.abs(pl.wx + 8 - q[1]) < 26 && Math.abs(pl.wy + 8 - q[2]) < 26);
      if (pile) { pile.digging = true; if (Math.random() < 0.25) G.digFx.push({ x: pile.wx + 8, y: pile.wy + 10, t0: now, small: 1 }); }
    }
    for (const f of G.digFx) {
      const k = (now - f.t0) / 600, n = f.small ? 3 : 10;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * 3.14 + 3.14 + ((f.x * 7 + i * 13) % 5) * 0.1, d = (f.small ? 4 : 6) + k * (f.small ? 6 : 14);
        vctx.globalAlpha = 1 - k; vctx.fillStyle = i % 3 ? '#ffffff' : '#dbe6f3';
        vctx.fillRect(Math.round(f.x - cx + Math.cos(a) * d), Math.round(f.y - cy + Math.sin(a) * d * 0.7 + k * k * 10), 1, 1);
      }
    }
    vctx.globalAlpha = 1;
  }
  /** 금고 털기: 동그란 게이지 + 몇 % (실제 화면 해상도로 또렷하게) */
  function lootRing(g, Z) {
    const x = g.x * Z, y = g.y * Z, r = 11 * Z / 1.5;
    ctx.save();
    ctx.lineWidth = Math.max(3, Z * 1.4); ctx.strokeStyle = 'rgba(27,21,48,.85)'; ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.stroke();
    ctx.fillStyle = 'rgba(27,21,48,.6)'; ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill();
    ctx.strokeStyle = '#ffd166'; ctx.lineWidth = Math.max(2, Z); ctx.beginPath(); ctx.arc(x, y, r, -Math.PI / 2, -Math.PI / 2 + g.f * Math.PI * 2); ctx.stroke();
    ctx.fillStyle = '#fff'; ctx.font = `${Math.round(5 * Z / 1.5)}px Galmuri11, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(Math.floor(g.f * 100) + '%', x, y + 1);
    ctx.restore();
  }
  function gradeRow(id) { const g = G.world.tables && G.world.tables.grades || []; return g.find(r => r.id === id) || null; }
  function upgradeLook(lv) {
    if (!lv || lv <= 1 || !G.world.tables) return null;
    const row = (G.world.tables.upgrades || []).find(r => Number(r.level) === lv);
    return row ? gradeRow(row.grade) : null;
  }
  function digSwing(p, cx, cy, t) {
    const lv = Math.floor((p.sg || 4) / 4);
    const img = Art.shovelIcon(Art.shovelGrade(lv));
    const ph = Math.sin(t * 14), x = Math.round(p.x - cx + (p.dir === 2 ? -14 : 2)), y = Math.round(p.y - cy - 16 + ph * 3);
    vctx.drawImage(img, x, y);
    if (ph > 0.7) { vctx.fillStyle = '#ffffff'; vctx.fillRect(x + (p.dir === 2 ? 0 : 12), y + 14, 2, 2); vctx.fillRect(x + (p.dir === 2 ? -3 : 15), y + 11, 1, 1); }
  }
  /** 이름표: 확대된 실제 화면 해상도에서 도트 폰트를 정수 크기로 그려 또렷하게 (외곽선 + 어두운 바탕) */
  function drawNameTags(tags, Z) {
    if (!tags.length) return;
    const fs = Math.round(12 * G.dpr), pad = Math.round(4 * G.dpr), h = fs + Math.round(4 * G.dpr);
    ctx.font = `${fs}px "Galmuri11", "Galmuri9", sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.lineJoin = 'round';
    for (const tg of tags) {
      if (tg.interest) {
        const x = Math.round(tg.x * Z), y = Math.round(tg.y * Z), w = Math.max(ctx.measureText(tg.interest).width + pad * 4, 112 * G.dpr), left = Math.round(x - w / 2);
        ctx.fillStyle = '#142139'; ctx.fillRect(left, y - 2 * h, w, 2 * h);
        ctx.fillStyle = '#ffdd8f'; ctx.fillText(tg.name, x, y - h * 1.4);
        ctx.fillStyle = '#fff'; ctx.fillText(tg.interest, x, y - h * .46);
        continue;
      }
      if (tg.small) {   // 내 체력 숫자
        const sf = Math.round(9 * G.dpr);
        ctx.font = `${sf}px "Galmuri11", "Galmuri9", sans-serif`; ctx.textAlign = 'left';
        const x = Math.round(tg.x * Z), y = Math.round(tg.y * Z);
        ctx.lineWidth = Math.max(2, Math.round(2 * G.dpr)); ctx.strokeStyle = '#120c26'; ctx.strokeText(tg.name, x, y);
        ctx.fillStyle = '#ffffff'; ctx.fillText(tg.name, x, y);
        ctx.font = `${fs}px "Galmuri11", "Galmuri9", sans-serif`; ctx.textAlign = 'center';
        continue;
      }
      const x = Math.round(tg.x * Z), y = Math.round((tg.y - 2) * Z);
      if (tg.emote) { const size = Math.round(48 * G.dpr); ctx.imageSmoothingEnabled = false; ctx.drawImage(Art.emoteSprite(tg.name), x - Math.floor(size / 2), y - size, size, size); continue; }
      const tw = Math.ceil(ctx.measureText(tg.name).width) + pad * 2;
      ctx.fillStyle = 'rgba(16,12,36,.88)';
      if (tg.title) {
        ctx.beginPath(); ctx.roundRect(x - tw / 2 - pad, y - h / 2, tw + 2 * pad, h, h / 2); ctx.fill();
        ctx.strokeStyle = tg.color; ctx.lineWidth = G.dpr; ctx.stroke();
      } else {
        ctx.fillRect(Math.round(x - tw / 2), y - Math.round(h / 2), tw, h);
        ctx.fillStyle = tg.color; ctx.fillRect(Math.round(x - tw / 2), y + Math.round(h / 2) - Math.max(2, G.dpr * 2), tw, Math.max(2, G.dpr * 2));
      }
      ctx.lineWidth = Math.max(2, Math.round(2 * G.dpr)); ctx.strokeStyle = '#120c26'; ctx.strokeText(tg.name, x, y);
      if (tg.ink === 'rainbow') {
        const rainbow = ctx.createLinearGradient(x - tw / 2, y, x + tw / 2, y);
        ['#ff94a2', '#ffe781', '#90ffbb', '#9dd8ff', '#e8a9ff'].forEach((col, i) => rainbow.addColorStop(i / 4, col)); ctx.fillStyle = rainbow;
      } else ctx.fillStyle = tg.ink || (tg.me ? '#ffe37a' : '#ffffff');
      ctx.fillText(tg.name, x, y);
    }
    ctx.textBaseline = 'alphabetic';
  }
  /** 탈락 팀 금고: 반짝이며 '털기' 표시, 털린 금고는 빈 표시 */
  function drawLoots(cx, cy, t, meD, isSpec) {
    for (const l of G.loots || []) {
      const base = G.world.bases.find(b => b.id === l.id);
      if (!base || !meD || !feetInHQ(base, meD.x, meD.y) || l.id === myBase()?.id) continue;
      const x = Math.round(l.x - cx), y = Math.round(l.y - cy);
      if (x < -30 || y < -40 || x > view.width + 30 || y > view.height + 30) continue;
      if (l.done) { vctx.globalAlpha = 0.8; vctx.fillStyle = '#1b1530'; vctx.fillRect(x - 6, y - 26, 12, 7); vctx.fillStyle = '#9aa4b8'; vctx.fillRect(x - 5, y - 25, 10, 5); vctx.globalAlpha = 1; continue; }
      const b = Math.sin(t * 5) * 2;
      for (let i = 0; i < 4; i++) { const a = t * 2 + i * Math.PI / 2; vctx.fillStyle = i % 2 ? '#ffe37a' : '#ffffff'; vctx.fillRect(Math.round(x + Math.cos(a) * 14), Math.round(y - 10 + Math.sin(a) * 7), 2, 2); }
      vctx.fillStyle = '#ffd166'; vctx.fillRect(x - 1, Math.round(y - 30 + b), 3, 6); vctx.fillRect(x - 1, Math.round(y - 22 + b), 3, 2);
      const n = !isSpec && meD && nearInfo();
      if (n && n.kind === 'loot' && n.loot === l) keyHint(x, y - 36 + b, 'E');
    }
  }
  function progressBar(x, y, f) {
    const w = 22; x = Math.round(x - w / 2); y = Math.round(y);
    vctx.fillStyle = '#1b1530'; vctx.fillRect(x - 1, y - 1, w + 2, 5);
    vctx.fillStyle = '#3a3550'; vctx.fillRect(x, y, w, 3);
    vctx.fillStyle = '#ffd166'; vctx.fillRect(x, y, Math.round(w * Math.min(1, f)), 3);
    vctx.fillStyle = 'rgba(255,255,255,.55)'; vctx.fillRect(x, y, Math.round(w * Math.min(1, f)), 1);
  }
  function keyHint(x, y, k) {
    G.keyHints.push([x, y, k]);
  }
  function drawKeyHints(z) {
    const d = G.dpr;
    ctx.save(); ctx.font = `800 ${Math.round(14 * d)}px system-ui, sans-serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (const [x, y, label] of G.keyHints) {
      const width = Math.max(24 * d, ctx.measureText(label).width + 12 * d), height = 23 * d;
      const left = Math.round(x * z - width / 2), top = Math.round(y * z - height);
      ctx.fillStyle = '#151e34'; ctx.fillRect(left, top, width, height);
      ctx.fillStyle = '#fff1ae'; ctx.fillRect(left + 2 * d, top + 2 * d, width - 4 * d, height - 4 * d);
      ctx.fillStyle = '#131b2d'; ctx.fillText(label, left + width / 2, top + height / 2);
    }
    ctx.restore();
  }
  function drawPop(pp, cx, cy, k) {
    const d = pp.drop || {}, x = Math.round(pp.x - cx), y = Math.round(pp.y - cy - k * 18);
    vctx.globalAlpha = k > 0.75 ? (1 - k) * 4 : 1;
    if (pp.gold) {
      vctx.drawImage(Art.coin('front'), x - 6, y - 12, 12, 12);
      for (let i = 0; i < (pp.coins || 0); i++) { const a = i * 2.4, sp = 10 + (i % 3) * 5; vctx.drawImage(Art.coin(i % 2 ? 'back' : 'front'), Math.round(x + Math.cos(a) * sp * k * 2 - 3), Math.round(y + 6 - Math.sin(a) * sp * k * 1.5 + k * k * 30 - 3), 6, 6); }
      G.popTags.push({ x, y: y - 14, name: `+${pp.gold}G`, me: true, color: '#ffd166' });
    } else if (d.kind === 'empty') {
      vctx.font = '6px "Galmuri11", sans-serif'; vctx.textAlign = 'center';
      vctx.fillStyle = '#1b1530'; vctx.fillText('꽝!', x + 1, y + 1); vctx.fillStyle = '#ffffff'; vctx.fillText('꽝!', x, y);
    } else {
      const g = d.grade ? gradeRow(d.grade) : null;
      if (g) {   // 등급 색 후광
        const R = 14 + (g.glow || 0) * 3, rg = vctx.createRadialGradient(x, y - 6, 2, x, y - 6, R);
        rg.addColorStop(0, g.color); rg.addColorStop(1, 'rgba(255,255,255,0)');
        vctx.globalAlpha *= 0.55; vctx.fillStyle = rg; vctx.fillRect(x - R, y - 6 - R, R * 2, R * 2); vctx.globalAlpha = k > 0.75 ? (1 - k) * 4 : 1;
        for (let i = 0; i < 6; i++) { const a = i * 1.047 + k * 3; vctx.fillStyle = g.color; vctx.fillRect(Math.round(x + Math.cos(a) * (10 + k * 8)), Math.round(y - 6 + Math.sin(a) * (10 + k * 8)), 1, 1); }
      }
      const img = Art.itemCard(d.id, g ? g.color : '#9aa4b8', g ? g.glow : 0);
      vctx.drawImage(img, x - 12, y - 18);
      G.popTags.push({ x, y: y - 15, name: `${g?.name ? `${g.name} ` : ''}${d.name || d.id} ×${pp.count}`, color: g?.color || '#9aa4b8', ink: g?.color });
    }
    vctx.globalAlpha = 1;
  }

  function smoke(x, y, t, seed) {
    for (let k = 0; k < 4; k++) {
      const ph = (t * 0.6 + k * 0.25 + seed * 0.13) % 1;
      const sx = x + Math.sin(ph * 5 + seed) * 3 + ph * 6, sy = y - ph * 22, r = 1 + ph * 3;
      vctx.globalAlpha = 0.55 * (1 - ph); vctx.fillStyle = '#e8eef8';
      vctx.fillRect(Math.round(sx - r), Math.round(sy - r), Math.round(r * 2), Math.round(r * 2));
    }
    vctx.globalAlpha = 1;
  }
  function hpBar(x, y, f, color) {
    const w = 20; x = Math.round(x - w / 2); y = Math.round(y);
    vctx.fillStyle = '#1b1530'; vctx.fillRect(x - 1, y - 1, w + 2, 5);
    vctx.fillStyle = '#3a3550'; vctx.fillRect(x, y, w, 3);
    vctx.fillStyle = f > 0.5 ? '#7ad8ff' : f > 0.25 ? '#ffd166' : '#ff6b6b'; vctx.fillRect(x, y, Math.round(w * f), 3);
    vctx.fillStyle = 'rgba(255,255,255,.5)'; vctx.fillRect(x, y, Math.round(w * f), 1);
    vctx.fillStyle = color; vctx.fillRect(x - 1, y + 4, 3, 1);
  }
  function allyOf(id) {
    const st = G.getState(), r = st.room; if (!r || r.mode !== 'team') return false;
    const me = r.players.find(q => q.userId === st.user.id), o = r.players.find(q => q.userId === id);
    return !!(me && o && me.team === o.team);
  }
  function smMax() { return (G.world && G.world.snowmanMax) || 100; }
  function playerHp(x, y, f, color) {
    const w = 16; x = x - w / 2;
    vctx.fillStyle = '#1b1530'; vctx.fillRect(x - 1, y - 1, w + 2, 4);
    vctx.fillStyle = '#3a3550'; vctx.fillRect(x, y, w, 2);
    vctx.fillStyle = color || '#7be08a';
    vctx.fillRect(x, y, Math.max(0, Math.round(w * Math.min(1, f))), 2);
    vctx.fillStyle = 'rgba(255,255,255,.45)'; vctx.fillRect(x, y, Math.max(0, Math.round(w * Math.min(1, f))), 1);
  }
  function paintBoss(c, x, y, t) {
    const b = G.boss, stride = b.moving && !reduceMotion.matches ? Math.floor(t * 9) % 3 - 1 : 0;
    const mood = b.staggered ? 'dazed' : performance.now() - G.bossHurt < 180 ? 'hurt' : b.aim ? 'aim' : !reduceMotion.matches && Math.floor(t * 4) % 17 === 0 ? 'blink' : '';
    c.save(); c.translate(x, y); c.scale(b.dir < 0 ? -1 : 1, 1);
    if (b.staggered) { c.translate(0, 3); c.rotate(-.16); }
    c.drawImage(BossArt.sprite(b.type, !!b.aim, b.phase === 2, stride, mood), -21, -42 + Math.abs(stride), 42, 42); c.restore();
  }
  function alarmLights(b, cx, cy, width, height, t, night, indoors) {
    const h = WorldGen.HQ, left = (b.x + h.left) * T - cx, y = (b.y + h.bottom) * T - cy - 3;
    if (left > width + 100 || left < -270 || y > height + 150 || y < -150) return;
    vctx.save(); vctx.globalCompositeOperation = 'screen';
    for (const [offset, dir] of [[14, -1], [162, 1]]) {
      const x = left + offset, pulse = reduceMotion.matches ? .62 : .57 + .30 * Math.sin(t * 8 + dir * 1.9);
      const beam = vctx.createLinearGradient(x, y, x + dir * 49, y + 112);
      const color = dir < 0 ? '255,83,67' : '69,155,255';
      beam.addColorStop(0, `rgba(${color},${pulse * (night ? 1 : .77)})`);
      beam.addColorStop(.42, `rgba(${color},${pulse * .48})`); beam.addColorStop(1, `rgba(${color},0)`);
      vctx.fillStyle = beam; vctx.beginPath(); vctx.moveTo(x - 3, y - 4); vctx.lineTo(x + 3, y - 4);
      vctx.lineTo(x + dir * 79 + 29, y + 113); vctx.lineTo(x + dir * 55 - 36, y + 113); vctx.closePath(); vctx.fill();
      vctx.globalAlpha = pulse; vctx.fillStyle = dir < 0 ? '#ffba9a' : '#a5d3ff'; vctx.fillRect(x - 2, y - 4, 4, 8); vctx.globalAlpha = 1;
    }
    if (indoors) {
      const back = (b.y + h.top + 1) * T - cy - 26;
      vctx.save(); vctx.beginPath(); vctx.rect(left + T, back + 12, (h.inR - h.inL + 1) * T, y - back - 9); vctx.clip();
      for (const [offset, shift] of [[34, 0], [142, Math.PI]]) {
        const x = left + offset, lamp = back + 24;
        const pulse = reduceMotion.matches ? .63 : .54 + .37 * Math.sin(t * 10 + shift);
        const glow = vctx.createRadialGradient(x, lamp + 20, 2, x, lamp + 20, 75);
        const color = shift ? '69,155,255' : '255,103,78';
        glow.addColorStop(0, `rgba(${color},${pulse})`);
        glow.addColorStop(.45, `rgba(${color},${pulse * .56})`);
        glow.addColorStop(1, `rgba(${color},0)`);
        vctx.fillStyle = glow; vctx.fillRect(x - 75, lamp - 55, 150, 150);
        vctx.globalAlpha = pulse; vctx.fillStyle = shift ? '#9ad7ff' : '#ffae85'; vctx.fillRect(x - 6, lamp - 5, 12, 9); vctx.globalAlpha = 1;
      }
      vctx.restore();
    }
    vctx.restore();
  }
  function dummySprite(c, x, y) {
    c.fillStyle = '#543924'; c.fillRect(x - 2, y - 22, 4, 22); c.fillRect(x - 8, y - 3, 16, 3);
    c.fillStyle = '#c9ddea'; c.fillRect(x - 9, y - 26, 18, 17);
    c.fillStyle = '#fff3d9'; c.fillRect(x - 7, y - 24, 14, 13);
    c.fillStyle = '#ae4146'; c.fillRect(x - 4, y - 22, 8, 9);
    c.fillStyle = '#ffdc76'; c.fillRect(x - 2, y - 20, 4, 5);
  }
  function paintDrop(c, [, wx, wy, count, gold, items = [], recovery], cx, cy) {
    const x = Math.round(wx - cx), y = Math.round(wy - cy);
    Art.shadowBlob(c, x, y, 8 + (items.length - 1) * 2, 3);
    if (gold || recovery) {
      const coin = Art.coin('front');
      if (recovery) { c.drawImage(coin, x - 10, y - 11, 10, 10); c.drawImage(coin, x + 1, y - 12, 10, 10); }
      c.drawImage(coin, x - 7, y - 15, 14, 14);
      return;
    }
    items.forEach(([id, grade], i) => {
      const img = Art.itemIcon(id), px = x + Math.round((i - (items.length - 1) / 2) * 11), py = y - 3 - i % 2 * 4;
      if (grade) { c.fillStyle = gradeRow(grade)?.color || '#fff1ae'; c.fillRect(px - 4, py + 1, 8, 2); }
      c.drawImage(img, px - 8, py - 15, 16, 16);
    });
    if (count > items.length) { c.fillStyle = '#fff3bc'; c.fillRect(x + 7, y - 5, 3, 3); }
  }
  function drawBossWarning(cx, cy, t) {
    const b = G.boss, a = b?.aim;
    if (!a || G.dummyLocked) return;
    const x = b.x - cx, y = b.y - cy, angle = Math.atan2(a.dy, a.dx), r = a.length || 45;
    const c = vctx, color = b.type === 'santa' ? '#87e9ff' : '#ffe681', edge = b.phase === 2 ? '#ff825f' : color;
    c.save(); c.strokeStyle = '#312039'; c.lineWidth = 4; c.fillStyle = color;
    c.beginPath();
    if (a.zones) for (const z of a.zones) { c.moveTo(z.x - cx + z.r, z.y - cy); c.arc(z.x - cx, z.y - cy, z.r, 0, Math.PI * 2); }
    else if (a.skill === 'dash') { c.translate(x, y); c.rotate(angle); c.rect(0, -14, r, 28); }
    else if (a.skill === 'fan') { const spread = b.phase === 2 ? .62 : .46; c.moveTo(x, y); c.arc(x, y, r, angle - spread, angle + spread); c.closePath(); }
    else { c.moveTo(x, y); c.lineTo(x + a.dx * (a.length || 54), y + a.dy * (a.length || 54)); }
    c.globalAlpha = .22; c.fill(); c.globalAlpha = .8; c.stroke(); c.strokeStyle = edge; c.lineWidth = 2; c.setLineDash([6, 3]); c.lineDashOffset = reduceMotion.matches ? 0 : -(t * 26) % 9; c.stroke(); c.restore();
  }
  function iceShell(c, x, y) {
    c.beginPath(); c.moveTo(x - 11, y - 5); c.lineTo(x - 8, y - 26); c.lineTo(x + 6, y - 29);
    c.lineTo(x + 11, y - 19); c.lineTo(x + 10, y - 2); c.lineTo(x - 6, y + 1); c.closePath();
    c.fillStyle = 'rgba(116,218,255,.45)'; c.fill(); c.strokeStyle = '#bdedff'; c.stroke();
    c.fillStyle = '#e6faff'; c.fillRect(x - 7, y - 18, 1, 8); c.fillRect(x + 6, y - 21, 1, 5);
  }
  function statusFx(p, cx, cy, t) {
    const x = Math.round(p.x - cx), y = Math.round(p.y - cy);
    if (p.fl & (FL.waterIce | FL.freeze)) iceShell(vctx, x, y);
    if (p.fl & FL.stun) { // 머리 위 도는 별
      for (let k = 0; k < 3; k++) {
        const a = t * 6 + k * 2.1, sx = Math.round(x + Math.cos(a) * 7), sy = Math.round(y - 41 + Math.sin(a) * 2);
        vctx.fillStyle = '#ffe37a'; vctx.fillRect(sx, sy - 1, 1, 3); vctx.fillRect(sx - 1, sy, 3, 1);
      }
    }
    if (p.fl & FL.down) {   // 빈사: 머리 위로 별과 소용돌이
      for (let k = 0; k < 4; k++) {
        const a = t * 5 + k * 1.57, sx = Math.round(x + Math.cos(a) * 8), sy = Math.round(y - 40 + Math.sin(a) * 3);
        vctx.fillStyle = k % 2 ? '#ffe37a' : '#ffffff'; vctx.fillRect(sx, sy - 1, 1, 3); vctx.fillRect(sx - 1, sy, 3, 1);
      }
      vctx.fillStyle = '#7cc6ff';
      for (let i = 0; i < 10; i++) { const a = -t * 8 + i * 0.6, r = 1 + i * 0.45; vctx.fillRect(Math.round(x + Math.cos(a) * r), Math.round(y - 40 + Math.sin(a) * r * 0.5), 1, 1); }
    }
    if (p.fl & FL.stuck) { vctx.fillStyle = 'rgba(219,230,243,.95)'; vctx.fillRect(x - 7, y - 5, 14, 5); vctx.fillStyle = '#9fb2d3'; vctx.fillRect(x - 7, y - 1, 14, 1); }
    if (p.fl & FL.slow) { vctx.fillStyle = 'rgba(156,203,232,.85)'; for (let k = 0; k < 4; k++) vctx.fillRect(x - 6 + ((k * 5 + Math.floor(t * 4)) % 12), y - 4 - (k % 2) * 6, 1, 1); vctx.fillStyle = 'rgba(191,224,243,.35)'; vctx.fillRect(x - 6, y - 2, 12, 2); }
    if (p.fl & FL.burn) for (let k = 0; k < 3; k++) { const ph = (t * 2 + k / 3) % 1; vctx.globalAlpha = 1 - ph; vctx.fillStyle = ph < 0.5 ? '#ffd166' : '#f07a2a'; vctx.fillRect(x - 4 + k * 4, Math.round(y - 8 - ph * 14), 2, 2); } 
    vctx.globalAlpha = 1;
  }
  function ballTravel(b, now) { return Math.min(b.left, b.sp * Math.max(0, Math.min((now - b.t0) / 1000, .075))); }
  function drawBallTrails(cx, cy, now) {
    const tracks = G.ballTrails;
    for (const b of G.balls) {
      const mv = ballTravel(b, now), x = b.x + b.dx * mv, y = b.y + b.dy * mv + 9;
      let track = tracks.get(b.id);
      if (!track) {
        if (tracks.size >= 128) tracks.delete(tracks.keys().next().value);
        track = { points: [{ x, y, at: now }] };
        tracks.set(b.id, track);
      }
      track.seen = now;
      const points = track.points, last = points.at(-1);
      if (!last || now - last.at > 410 || Math.hypot(x - last.x, y - last.y) > 52) points.push({ x, y, at: now });
      else {
        const dx = x - last.x, dy = y - last.y, length = Math.hypot(dx, dy);
        for (let d = 7; d <= length; d += 7) points.push({ x: last.x + dx * d / length, y: last.y + dy * d / length, at: now });
      }
    }
    for (const [id, track] of tracks) {
      if (now - track.seen > 410) { tracks.delete(id); continue; }
      track.points = track.points.filter(p => now - p.at < 410);
      for (const p of track.points) {
        const x = p.x - cx, y = p.y - cy;
        if (x > -5 && y > -5 && x < view.width + 5 && y < view.height + 5) Art.shadowBlob(vctx, x, y, 4, 2, .36 * (1 - (now - p.at) / 410));
      }
    }
  }
  function drawBalls(cx, cy, now, t, balls = G.balls) {
    for (const b of balls) {
      const mv = ballTravel(b, now);
      const x = b.x + b.dx * mv - cx, y = b.y + b.dy * mv - cy;
      const img = Art.ball(b.type), n = b.type === 'ult' ? 15 : b.type === 'basic' ? 8 : 11;
      Art.shadowBlob(vctx, Math.round(x), Math.round(y + 9), 3, 1, 0.25);
      const tc = b.owner != null && G.colors[b.owner];
      if (tc) { vctx.globalAlpha = 0.45; vctx.fillStyle = tc; vctx.beginPath(); vctx.arc(Math.round(x), Math.round(y), n / 2 + 1.5, 0, 7); vctx.fill(); vctx.globalAlpha = 1; }
      const trail = reduceMotion.matches ? 3 : b.type === 'ult' ? 13 : b.type === 'basic' ? 6 : 10;
      vctx.fillStyle = Art.FX_COL[b.type] || '#fff';
      for (let i = 1; i <= trail; i++) {
        const wave = reduceMotion.matches ? 0 : Math.sin(i * (b.type === 'firework' ? 2.6 : 1.4) + t * 12 + b.id) * i * .58;
        const tx = Math.round(x - b.dx * i * 3 - b.dy * wave), ty = Math.round(y - b.dy * i * 3 + b.dx * wave);
        const s = i < 3 ? 2 : 1; vctx.globalAlpha = (.9 - i / (trail + 2) * .8);
        vctx.fillRect(tx, ty, s, s);
        if (['ice', 'frost', 'santa'].includes(b.type) && i % 2 === 1) { vctx.fillRect(tx - 1, ty, s + 2, 1); vctx.fillRect(tx, ty - 1, 1, s + 2); }
      }
      vctx.globalAlpha = 1;
      if (b.type === 'ult') {   // 궁극기: 반짝이는 꼬리 + 밤에는 빛
        for (let k = 1; k <= 4; k++) { vctx.globalAlpha = 0.4 - k * 0.08; vctx.drawImage(img, Math.round(x - b.dx * k * 5 - n / 2), Math.round(y - b.dy * k * 5 - n / 2), n, n); }
        vctx.globalAlpha = 1;
        G.fxLights.push([x + cx, y + cy, '#bfe4ff', 40]);
      } else if (b.type === 'magma' || b.type === 'firework') G.fxLights.push([x + cx, y + cy, '#ffb347', 22]);
      else if (['frost', 'santa', 'grinch'].includes(b.type)) G.fxLights.push([x + cx, y + cy, Art.FX_COL[b.type], 23]);
      if (b.type === 'santa' && b.owner == null) {
        vctx.save(); vctx.translate(Math.round(x), Math.round(y)); vctx.rotate(t * 7); vctx.fillStyle = '#ac2144'; vctx.fillRect(-6, -5, 12, 11); vctx.fillStyle = '#ffdb6f'; vctx.fillRect(-1, -7, 2, 13); vctx.fillRect(-7, -2, 14, 2); vctx.restore();
      } else vctx.drawImage(img, Math.round(x - n / 2), Math.round(y - n / 2), n, n);
      if (b.rage) { vctx.fillStyle = '#ff7779'; vctx.fillRect(Math.round(x - n / 5), Math.round(y - n / 5), Math.ceil(n / 2), Math.ceil(n / 2)); }
      if (tc) { vctx.globalAlpha = 0.3; vctx.fillStyle = tc; vctx.fillRect(Math.round(x - n / 4), Math.round(y - n / 4), Math.round(n / 2), Math.round(n / 2)); vctx.globalAlpha = 1; }
    }
  }
  function drawFx(cx, cy, now) {
    G.fx = G.fx.filter(f => now - f.t0 < (f.k === 'boom' ? (f.b === 'ult' ? 700 : 450) : 500));
    for (const f of G.fx) {
      const k = (now - f.t0) / (f.k === 'boom' ? (f.b === 'ult' ? 700 : 450) : 500), col = Art.FX_COL[f.b] || '#ffffff';
      const x = Math.round(f.x - cx), y = Math.round(f.y - cy);
      vctx.globalAlpha = 1 - k;
      if (f.k === 'shock') {
        vctx.strokeStyle = '#fff2a2'; vctx.lineWidth = 2;
        for (const side of [-1, 1]) { vctx.beginPath(); vctx.moveTo(x + side * 11, y - 12); vctx.lineTo(x + side * 4, y - 2); vctx.lineTo(x + side * 10, y - 1); vctx.lineTo(x + side * 5, y + 12); vctx.stroke(); }
      } else if (f.k === 'launch' || f.k === 'freeze') {
        const big = f.b === 'ult', cold = ['ice', 'frost', 'santa', 'ult'].includes(f.b), size = big ? 27 : f.k === 'freeze' ? 20 : 10;
        vctx.strokeStyle = col; vctx.lineWidth = big ? 2 : 1;
        vctx.beginPath(); vctx.ellipse(x, y, 3 + size * k, 2 + size * .7 * k, 0, 0, 7); vctx.stroke();
        vctx.fillStyle = col;
        for (let i = 0; i < (reduceMotion.matches ? 4 : big ? 12 : 6); i++) {
          const a = i * Math.PI / 3 + (i >= 6 ? .32 : 0), px = Math.round(x + Math.cos(a) * size * k * 1.15), py = Math.round(y + Math.sin(a) * size * k);
          vctx.fillRect(px, py, cold ? 1 : 3, cold ? 3 : 1); if (cold) vctx.fillRect(px - 1, py + 1, 3, 1);
        }
      } else if (f.k === 'boom') {
        const r = Math.round((f.r || 32) * (0.4 + k * 0.6));
        if (f.b === 'ult') {   // 궁극기 폭발: 두 겹 충격파 + 땅 얼음 꽃
          const r2 = Math.round((f.r || 22) * (0.6 + k * 1.6));
          vctx.strokeStyle = '#ffffff'; vctx.lineWidth = 3; vctx.beginPath(); vctx.ellipse(x, y, r2, r2 * 0.62, 0, 0, 7); vctx.stroke();
          vctx.strokeStyle = '#8fd3ff'; vctx.lineWidth = 1; vctx.beginPath(); vctx.ellipse(x, y, r2 * 0.7, r2 * 0.43, 0, 0, 7); vctx.stroke();
          vctx.fillStyle = '#e8f7ff'; for (let i = 0; i < 8; i++) { const a = i * 0.785 + 0.3, d = 6 + k * r2; vctx.fillRect(Math.round(x + Math.cos(a) * d * 0.5), Math.round(y + Math.sin(a) * d * 0.3), 2, 2); }
        }
        vctx.strokeStyle = col; vctx.lineWidth = 2; vctx.beginPath(); vctx.arc(x, y, r, 0, 7); vctx.stroke();
        vctx.fillStyle = col; vctx.globalAlpha = (1 - k) * 0.25; vctx.beginPath(); vctx.arc(x, y, r, 0, 7); vctx.fill();
      } else if (f.k === 'heal') {   // 눈사람 회복: 위로 올라가는 + 표시
        vctx.fillStyle = '#7be08a';
        for (let i = 0; i < 5; i++) { const px = x - 10 + i * 5, py = Math.round(y - k * 18 - (i % 2) * 5); vctx.fillRect(px, py - 1, 1, 3); vctx.fillRect(px - 1, py, 3, 1); }
        vctx.strokeStyle = '#bfe0f3'; vctx.lineWidth = 1; vctx.beginPath(); vctx.arc(x, y + 4, 8 + k * 10, 0, 7); vctx.stroke();
      } else if (f.k === 'tackle' || f.k === 'trap') {
        vctx.fillStyle = f.t === 'trap_hole' ? '#dbe6f3' : '#bfe8ff';
        for (let i = 0; i < 10; i++) { const a = i * 0.628, d = 4 + k * 14; vctx.fillRect(Math.round(x + Math.cos(a) * d), Math.round(y - 4 + Math.sin(a) * d * 0.5), 1, 1); }
      } else if (f.k === 'slide') {
      } else if (f.k === 'respawn') {
        vctx.fillStyle = '#ffe37a'; for (let i = 0; i < 6; i++) { const a = i * 1.05; vctx.fillRect(Math.round(x + Math.cos(a) * 10 * k), Math.round(y - 10 - k * 12 + Math.sin(a) * 4), 1, 1); }
      } else {   // hit / splat: 하얀 번쩍 + 퍼지는 고리 (눈가루 조각은 drawParts)
        if (f.k === 'hit' && k < 0.35) { vctx.globalAlpha = 1; vctx.fillStyle = '#ffffff'; const r = Math.round(3 + k * 8); vctx.fillRect(x - r, y - 1, r * 2, 2); vctx.fillRect(x - 1, y - r, 2, r * 2); vctx.fillRect(x - 2, y - 2, 4, 4); }
        vctx.strokeStyle = col; vctx.lineWidth = 1; vctx.globalAlpha = (1 - k) * 0.8;
        vctx.beginPath(); vctx.ellipse(x, y + (f.k === 'hit' ? 0 : 2), 3 + k * (f.k === 'hit' ? 12 : 7), (3 + k * (f.k === 'hit' ? 12 : 7)) * 0.6, 0, 0, 7); vctx.stroke();
      }
    }
    vctx.globalAlpha = 1;
  }
  function drawAim(cx, cy, now) {
    if (!G.charge) return;
    const a = currentAim(); if (!a) return;
    const ratio = chargeRatio(G.charge, now);
    if (ratio <= 0) return;
    const end = 9 + 64 * ratio;
    const x0 = G.me.x - cx, y0 = G.me.y - 9 - cy;
    vctx.save(); vctx.setLineDash([4, 4]);
    vctx.beginPath(); vctx.moveTo(x0 + a.dx * 9, y0 + a.dy * 9); vctx.lineTo(x0 + a.dx * end, y0 + a.dy * end);
    if (ratio === 1) { vctx.lineWidth = 4; vctx.strokeStyle = '#282334'; vctx.stroke(); }
    vctx.lineWidth = 2; vctx.strokeStyle = ratio === 1 ? '#ffe05c' : '#14141a'; vctx.stroke();
    vctx.restore();
  }
  // ---------------------------------------------------------- 7단계 손맛: 흔들림 · 타격 정지 · 눈 자국 · 눈가루 · 연속 처치
  function kick(amp, ms) { if (reduceMotion.matches) return; const now = performance.now(); if (G.shake && now < G.shake.until && G.shake.amp * (G.shake.until - now) / G.shake.dur > amp) return; G.shake = { amp, dur: ms, until: now + ms }; }
  function burst(x, y, n, col, power = 1, up = 1) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, sp = (20 + Math.random() * 50) * power;
      G.parts.push({ x, y, z: 0, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp * 0.6, vz: (30 + Math.random() * 60) * up, life: 0.45 + Math.random() * 0.4, age: 0, c: Math.random() < 0.6 ? '#ffffff' : col, s: Math.random() < 0.3 ? 2 : 1 });
    }
    if (G.parts.length > 500) G.parts.splice(0, G.parts.length - 500);
  }
  function wave(f, rt, r, ms, warp) {
    if (reduceMotion.matches || !r) return;
    G.waves.push({ x: f.x, y: f.y, t0: rt, r, ms, warp });
    if (G.waves.length > 3) G.waves.shift();
  }
  function screenImpact(cx, cy, now, width, height) {
    G.waves = G.waves.filter(w => now - w.t0 < w.ms);
    G.impactShader = !reduceMotion.matches && WarImpact.draw(vctx, view, G.waves, cx, cy, now);
    if (reduceMotion.matches) return;
    const cfg = G.world.impact || {}, age = now - (G.ultGrade ?? -Infinity);
    const fade = Math.max(0, 1 - age / 180), shine = age < 100 || age > 420 ? 0 : Math.sin((age - 100) / 320 * Math.PI);
    const dark = fade * (cfg.ultDim ?? 13) / 100;
    const flash = Math.max(0, 1 - (now - (G.confirmFlash ?? -Infinity)) / 125) * (cfg.hitFlash ?? 15) / 100 * (G.confirmStrength ?? 1);
    vctx.save();
    if (dark) { vctx.globalAlpha = dark; vctx.fillStyle = '#101830'; vctx.fillRect(0, 0, width, height); }
    if (flash || shine) { vctx.globalAlpha = Math.max(flash, shine * (cfg.ultShine ?? 13) / 100); vctx.fillStyle = flash ? '#fff' : '#d2f0ff'; vctx.fillRect(0, 0, width, height); }
    vctx.restore();
  }
  function deathBurst(f, rt, col) {
    const light = reduceMotion.matches, boss = f.k === 'bossDown', y = f.y - (boss ? 14 : 6);
    burst(f.x, y, light ? 9 : boss ? 55 : 34, col, boss ? 2.4 : 1.8, 1.45);
    burst(f.x, y, light ? 4 : 18, '#c4e1fa', 1.05, .65);
    if (f.gold > 0) for (let i = 0; i < (light ? 6 : boss ? 28 : 19); i++) {
      const a = i * 2.39996, v = 24 + (i % 5) * 12;
      G.parts.push({ x: f.x, y: f.y, z: 11, vx: Math.cos(a) * v, vy: Math.sin(a) * v * .65, vz: 65 + (i % 6) * 12, life: .75 + (i % 4) * .15, age: 0, c: '#ffdc72', s: 4, coin: true });
    }
    if (boss) wave({ x: f.x, y }, rt, 64, 420, 3);
    Sfx.play('deathBurst');
    if (f.gold > 0) Sfx.play('coinBurst');
  }
  function showFinisherHit(finish, meId, now, cinematic) {
    finish.hitShown = true;
    for (const f of finish.deferred) if (f.k === 'hit' || f.k === 'damage') {
      feel(f, meId, true, now, true);
      if (f.k === 'hit') {
        if (specialBall(f.b)) Sfx.play('specialHit', { ball: f.b });
        else if (f.v === meId && f.b === 'ult') Sfx.play('ultHit');
        else Sfx.play('crunch');
      }
    }
    if (cinematic) {
      wave({ x: finish.x, y: finish.y - 9 }, now, 172, 640, 10);
      kick(5, 220);
    }
    Sfx.play('finalKill');
  }
  /** 만화 아이리스: 캔버스의 바깥만 칠해 원 안의 실제 픽셀은 그대로 둔다. */
  function drawFinishIris(finish, age, push, p) {
    const opacity = Math.min(1, age / 110) * (1 - Math.max(0, Math.min(1, (age - finishHitMs + 80) / 240)));
    if (!opacity) return;
    const x = p.ox + (finish.x - p.cx) * p.z, y = p.oy + (finish.y - 10 - p.cy) * p.z;
    const radius = (34 + 9 * (1 - Math.min(1, age / 150)) + 9 * push) * p.z;
    ctx.save();
    ctx.fillStyle = finish.color || '#5e77a5';
    ctx.globalAlpha = opacity * .39;
    ctx.beginPath(); ctx.rect(0, 0, cv.width, cv.height);
    ctx.moveTo(x + radius, y); ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fill('evenodd');
    ctx.globalAlpha = opacity * .78; ctx.strokeStyle = '#fbf7e8'; ctx.lineWidth = 2 * G.dpr;
    ctx.beginPath(); ctx.arc(x, y, radius, 0, Math.PI * 2); ctx.stroke();
    ctx.restore();
  }
  // Confirmed hits are restaged locally; the match itself has already resolved the damage.
  function drawFinisher(f, age, cx, cy, outfits) {
    const x = Math.round(f.x - cx), y = Math.round(f.y - cy);
    const fall = Math.max(0, Math.min(1, (age - finishHitMs - 80) / (finishFallMs - finishHitMs - 80)));
    if (fall >= 1) { vctx.drawImage(Art.grave(), x - 8, y - 11, 16, 12); return; }
    const side = f.dx ? Math.sign(f.dx) : f.dir === 2 ? -1 : 1;
    const hit = Math.max(0, 1 - Math.abs(age - finishHitMs - 55) / 55);
    const color = G.colors[f.v] || '#b9d9f1';
    Art.shadowBlob(vctx, x + side * fall * 13, y, 9, 3);
    vctx.save();
    vctx.translate(x + side * (fall * 13 + hit * 4), y - hit * 7);
    vctx.rotate(side * fall * 1.42);
    vctx.globalAlpha = 1 - Math.max(0, (fall - .72) / .28);
    Art.drawCharacter(vctx, 0, 0, color, f.dir ?? 0, 0, vctx.globalAlpha, outfits[f.v]);
    if (hit) Art.tintOver(vctx, 0, 0, color, f.dir ?? 0, 0, '#e8f6ff', hit * .8, outfits[f.v]);
    vctx.restore();
    if (age < finishHitMs && Number.isFinite(f.dx) && Number.isFinite(f.dy) && (f.b === 'ult' || ballRow(f.b))) {
      const travel = .06 * Math.min(1, age / finishHoldMs) + .94 * Math.max(0, (age - finishHoldMs) / (finishHitMs - finishHoldMs));
      const remaining = 45 * (1 - travel), n = f.b === 'ult' ? 14 : 9;
      const bx = x - f.dx * remaining, by = y - 9 - f.dy * remaining;
      vctx.save(); vctx.fillStyle = '#d8eeff';
      for (let i = 1; i <= 4; i++) { vctx.globalAlpha = .55 - i * .1; vctx.fillRect(Math.round(bx - f.dx * i * 4), Math.round(by - f.dy * i * 4), 3, 2); }
      vctx.globalAlpha = 1; vctx.drawImage(Art.ball(f.b), Math.round(bx - n / 2), Math.round(by - n / 2), n, n); vctx.restore();
    }
  }
  function feel(f, meId, isNear, rt, decided) {
    const col = Art.FX_COL[f.b] || '#ffffff';
    const reduced = reduceMotion.matches, mine = meId != null && f.by === meId, victim = meId != null && f.v === meId;
    const cfg = G.world.impact || {};
    if (['launch', 'freeze'].includes(f.k) && isNear) {
      const big = f.b === 'ult'; burst(f.x, f.y, reduced ? 5 : big ? 40 : 12, col, big ? 1.8 : .85, big ? 1.3 : .7);
      if (f.k === 'launch') {
        if (big) {
          const r = cfg.waveSize ?? 112, ms = cfg.waveMs ?? 460, warp = cfg.waveWarp ?? 6;
          wave(f, rt, r, ms, warp * 1.25); wave(f, rt + 85, r * .72, ms, warp * .55);
          if (!reduced) G.ultGrade = rt;
        }
        if (mine && !reduced) {
          const amp = big ? (cfg.ultShake ?? 6) : 1.35, dur = big ? 310 : 165;
          if (amp) { G.recoil = { x: (f.dx || 0) * amp * 1.25, y: (f.dy || 0) * amp * 1.25, dur, until: rt + dur }; kick(amp, dur); }
        }
        if (big && !mine) Sfx.play('ult');
      }
    }
    if (f.k === 'trap' && f.t === 'trap_mine' && isNear) {
      for (const c of ['#fff0a0', '#ff9a31', '#e8471c', '#584b53', '#756b70']) burst(f.x, f.y, reduceMotion.matches ? 5 : 16, c, c[1] === 'f' ? 2.3 : 1.2, 1.6);
      G.fxLights.push([f.x, f.y, '#ff9b35', 60]); kick(3.5, 200);
    }
    if ((f.k === 'hit' || f.k === 'damage') && (isNear || mine || victim) && f.d > 0) {
      G.dmgPops.push({ x: f.x + (Math.random() * 8 - 4), y: f.y - (f.boss ? 19 : 6), d: f.d, t0: rt, mine });
    }
    if (f.k === 'hit' && (isNear || mine || victim)) {
      burst(f.x, f.y, reduced ? 8 : f.b === 'ult' ? 34 : 25, col, 1.2, .55);
      burst(f.x, f.y, reduced ? 5 : 27, '#fff', 1.65, 1);
      for (let i = 0; i < (reduced ? 3 : 10); i++) {
        const a = i * 2.39996, v = 33 + (i % 4) * 13;
        G.parts.push({ x: f.x, y: f.y + 9, z: 8, vx: Math.cos(a) * v, vy: Math.sin(a) * v * .65, vz: 32 + (i % 5) * 11, life: .55, age: 0, c: '#effaff', s: 2 + (i % 3), snowChunk: true });
      }
      G.marks.push({ x: f.x, y: f.y + 11, r: f.b === 'ult' ? 9 : 5, c: col, t0: rt, s: Math.random() * 99 });
      if (mine && !victim) {
        kick(2.55, 170);
        if (!reduced && rt - G.confirmAt >= 420) { G.confirmAt = rt; G.confirmFlash = rt; G.confirmStrength = 1; }
      } else if (f.boss && isNear && !reduced && rt - G.confirmAt >= 450) {
        G.confirmAt = rt; G.confirmFlash = rt; G.confirmStrength = .45;
      }
      if (victim) kick(f.b === 'ult' ? 7 : 4.5, 240);
      G.fxLights.push([f.x, f.y, '#ffffff', 26]);
    } else if (f.k === 'splat') {
      if (!isNear) return;
      const y = f.y + 9, less = reduceMotion.matches;
      burst(f.x, y, less ? 4 : 11, col, .72, .48);
      for (let i = 0; i < (less ? 3 : 8); i++) {
        const side = i % 2 ? -1 : 1;
        G.parts.push({ x: f.x + side * (1 + Math.random() * 4), y: y + Math.random() * 5, z: 8 + Math.random() * 5, vx: side * (8 + Math.random() * 22), vy: 6 + Math.random() * 14, vz: -6 - Math.random() * 27, life: .34 + Math.random() * .16, age: 0, c: i % 3 ? '#f6fbff' : '#cfe4fb', s: 2 + (i % 3), snowChunk: true });
      }
      G.marks.push({ x: f.x, y, r: f.b === 'ult' ? 8 : 5, c: col, t0: rt, s: Math.random() * 99 });
    } else if (f.k === 'boom') {
      const ult = f.b === 'ult';
      if (f.b === 'santa') for (const c of ['#ff466e', '#ffdf61', '#76f5b0', '#97d4ff', '#e2b4ff']) burst(f.x, f.y, reduceMotion.matches ? 4 : 13, c, 2.4, 1.7);
      burst(f.x, f.y, ult ? 40 : 18, col, ult ? 2.2 : 1.4, ult ? 1.6 : 1);
      G.marks.push({ x: f.x, y: f.y + 2, r: ult ? 16 : 10, c: col, t0: rt, s: Math.random() * 99 });
      if (isNear) kick(ult ? 3.4 : 2.2, ult ? 300 : 220);
    } else if (f.k === 'kill' || f.k === 'death' || f.k === 'bossDown') {
      if (f.k === 'kill' && mine && !victim) {
        const now = rt; G.streak = (now - G.lastKill < 10000) ? G.streak + 1 : 1; G.lastKill = now;
        if (!decided) streakBanner(G.streak);
      }
      if (victim) G.streak = 0;
      if (f.x != null && (isNear || mine || victim || decided)) { kick(mine || victim ? 8 : 4.5, 330); deathBurst(f, rt, '#9ed5ff'); }
    } else if (f.k === 'stagger' && isNear) {
      burst(f.x, f.y, reduced ? 4 : 19, '#ffe29a', .95, 1.25); Sfx.play('stagger');
    }
    if (G.marks.length > 70) G.marks.splice(0, G.marks.length - 70);
    if (G.dmgPops.length > 30) G.dmgPops.splice(0, G.dmgPops.length - 30);
  }
  function streakBanner(n) {
    let el = document.getElementById('streak-banner');
    if (!el) { el = document.createElement('div'); el.id = 'streak-banner'; el.setAttribute('aria-live', 'polite'); document.getElementById('screen-game').appendChild(el); }
    const names = ['', '처치!', '더블 킬!', '트리플 킬!', '쿼드라 킬!'];
    el.textContent = names[n] || `${n}연속 처치!`;
    el.dataset.lv = Math.min(5, n);
    el.classList.remove('show'); void el.offsetWidth; el.classList.add('show');
    if (window.Sfx) Sfx.play(n >= 2 ? 'streak' : 'kill', { level: n });
  }
  /** 눈덩이가 떨어진 자리에 남는 눈 자국 (7초 동안 천천히 사라짐) */
  function drawMarks(cx, cy, now) {
    G.marks = G.marks.filter(m => now - m.t0 < 7000);
    for (const m of G.marks) {
      const x = Math.round(m.x - cx), y = Math.round(m.y - cy); if (x < -20 || y < -20 || x > view.width + 20 || y > view.height + 20) continue;
      const age = (now - m.t0) / 7000, grow = Math.min(1, (now - m.t0) / 90);
      vctx.globalAlpha = 0.85 * (1 - age * age);
      for (let i = 0; i < 7; i++) {
        const a = i * 0.9 + m.s, d = m.r * (0.55 + ((m.s * (i + 3)) % 1) * 0.5) * grow;
        vctx.fillStyle = i % 3 === 0 && m.c !== '#ffffff' ? m.c : '#ffffff';
        vctx.fillRect(Math.round(x + Math.cos(a) * d), Math.round(y + Math.sin(a) * d * 0.55), 2, 1);
      }
      const r = Math.max(1, Math.round(m.r * 0.6 * grow));
      vctx.fillStyle = '#c7cdf0'; vctx.fillRect(x - r, y, r * 2, 1);
      vctx.fillStyle = '#ffffff'; vctx.fillRect(x - r, y - 1, r * 2, 1); vctx.fillRect(x - r + 1, y - 2, r * 2 - 2, 1);
      if (m.c !== '#ffffff') { vctx.fillStyle = m.c; vctx.globalAlpha *= 0.6; vctx.fillRect(x - 1, y - 1, 2, 1); }
    }
    vctx.globalAlpha = 1;
  }
  /** 눈가루 조각 (튀어 올랐다 떨어짐) + 달릴 때 발밑 눈보라 */
  function drawParts(cx, cy, dt, people) {
    for (const p of people) {
      if ((p.fl & FL.slide) && !(p.fl & FL.dead) && p.x > cx - 30 && p.x < cx + view.width + 30 && p.y > cy - 25 && p.y < cy + view.height + 25) {
        const a = G.anim[p.id];
        if (a) {
          a.spray = (a.spray ?? .03) + dt;
          while (a.spray >= .034) {
            a.spray -= .034;
            const [dx, dy] = [[0, 1], [0, -1], [-1, 0], [1, 0]][p.dir] || [0, 1];
            for (const side of [-1, 1]) for (let i = 0; i < (reduceMotion.matches ? 1 : 4); i++) {
              const spread = side * (38 + Math.random() * 80), back = 10 + Math.random() * 28;
              G.parts.push({ x: p.x - dx * 5 - dy * side * 4, y: p.y - dy * 5 + dx * side * 4, z: 1, vx: -dy * spread - dx * back, vy: dx * spread - dy * back, vz: 16 + Math.random() * 62, life: .25 + Math.random() * .27, age: 0, c: i % 2 ? '#cfdef4' : '#ffffff', s: i === 0 ? 3 : 1 + (i % 2), dust: 1, slideSide: side });
            }
          }
        }
        continue;
      }
      if (!p.moving || !(p.fl & FL.run) || (p.fl & FL.dead) || p.bush || Math.random() > 0.55) continue;
      const d = [[0, 1], [0, -1], [-1, 0], [1, 0]][p.dir] || [0, 1];
      G.parts.push({ x: p.x + (Math.random() - 0.5) * 6, y: p.y, z: 0, vx: -d[0] * (15 + Math.random() * 20) + (Math.random() - 0.5) * 14, vy: -d[1] * (10 + Math.random() * 14), vz: 14 + Math.random() * 22, life: 0.35 + Math.random() * 0.25, age: 0, c: Math.random() < 0.5 ? '#ffffff' : '#dfe4fb', s: 1, dust: 1 });
    }
    G.parts = G.parts.filter(q => (q.age += dt) < q.life);
    if (G.parts.length > 650) G.parts.splice(0, G.parts.length - 650);
    for (const q of G.parts) {
      q.x += q.vx * dt; q.y += q.vy * dt; q.z += q.vz * dt; q.vz -= 260 * dt; if (q.z < 0) { q.z = 0; q.vz *= -0.3; q.vx *= 0.6; q.vy *= 0.6; }
      const x = Math.round(q.x - cx), y = Math.round(q.y - q.z - cy);
      vctx.globalAlpha = Math.min(1, (1 - q.age / q.life) * 1.6) * (q.dust ? 0.7 : 1);
      if (q.coin) {
        const w = reduceMotion.matches ? 4 : Math.max(1, Math.round(5 * Math.abs(Math.cos(q.age * 22 + q.vx))));
        vctx.fillStyle = '#925018'; vctx.fillRect(x - 1, y, w + 2, 5);
        vctx.fillStyle = '#ffcf51'; vctx.fillRect(x, y - 1, w, 5);
        vctx.fillStyle = '#fff4af'; vctx.fillRect(x, y - 1, Math.max(1, w - 1), 1);
      } else { vctx.fillStyle = q.c; vctx.fillRect(x, y, q.s, q.s); }
      if (q.snowChunk) { vctx.fillStyle = '#9ebcdb'; vctx.fillRect(x, y + q.s - 1, q.s, 1); }
    }
    vctx.globalAlpha = 1;
  }
  /** 힘 모으기: 머리 옆에서 눈덩이가 점점 커지고, 다 모이면 금빛으로 떨림 */
  function drawCharge(meD, cx, cy, now) {
    if (!meD || !G.charge) return;
    const f = chargeRatio(G.charge, now), full = f >= 1;
    if (full && !G.charge.dinged) { G.charge.dinged = true; if (window.Sfx) Sfx.play('charged'); }
    const jx = full && !reduceMotion.matches ? Math.round(Math.sin(now / 21)) : 0, jy = full && !reduceMotion.matches ? Math.round(Math.cos(now / 29)) : 0;
    const x = Math.round(meD.x - cx + 13) + jx, y = Math.round(meD.y - cy - 22) + jy;
    vctx.globalAlpha = 0.55; vctx.strokeStyle = '#140e2a'; vctx.lineWidth = 3; vctx.beginPath(); vctx.arc(x, y, 8, 0, 7); vctx.stroke();
    vctx.globalAlpha = 1; vctx.strokeStyle = full ? (Math.floor(now / 90) % 2 ? '#ffd166' : '#fff3b0') : '#ffffff'; vctx.lineWidth = 2;
    vctx.beginPath(); vctx.arc(x, y, 8, -Math.PI / 2, -Math.PI / 2 + f * Math.PI * 2); vctx.stroke();
    const n = Math.round(4 + f * 6), img = Art.ball(G.ballSel || 'basic');
    vctx.drawImage(img, Math.round(x - n / 2), Math.round(y - n / 2), n, n);
    if (full) { vctx.fillStyle = '#fff6c8'; for (let i = 0; i < 4; i++) { const a = now / 160 + i * 1.57; vctx.fillRect(Math.round(x + Math.cos(a) * 11), Math.round(y + Math.sin(a) * 11), 1, 1); } G.fxLights.push([x + cx, y + cy, '#ffe08a', 20]); }
  }
  /** 피해 숫자 (확대한 뒤 또렷하게) */
  function drawDmg(cx, cy, now, Z) {
    G.dmgPops = G.dmgPops.filter(d => now - d.t0 < 800);
    if (!G.dmgPops.length) return;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
    for (const d of G.dmgPops) {
      const k = (now - d.t0) / 800, hop = reduceMotion.matches ? 0 : Math.abs(Math.sin(k * 14)) * (1 - k) ** 3;
      const fs = Math.round((d.mine ? 17 : 14) * G.dpr * (1 + hop * .6));
      ctx.font = `900 ${fs}px "Galmuri11 Bold", "Galmuri11", sans-serif`;
      const x = Math.round((d.x - cx) * Z), y = Math.round((d.y - cy - k * 14 - hop * 17) * Z);
      ctx.globalAlpha = k > 0.7 ? (1 - k) / 0.3 : 1;
      ctx.lineWidth = Math.max(3, Math.round(3 * G.dpr)); ctx.strokeStyle = '#140e2a'; ctx.strokeText(String(d.d), x, y);
      ctx.fillStyle = d.mine ? '#ff626b' : '#ff8a90'; ctx.fillText(String(d.d), x, y);
    }
    ctx.globalAlpha = 1;
  }
  function bushOverlay(x, y) {
    // 풀숲 잎이 캐릭터 아래쪽을 가림
    const img = Art.bush(0); vctx.drawImage(img, 0, 8, 18, 10, Math.round(x - 9), Math.round(y - 8), 18, 10);
  }

  /** 던지기 버튼: 바라보는 방향으로 (가까운 적이 사거리 안에 보이면 그쪽으로 자동 조준) */
  function throwFacing() {
    if (!G.me) return;
    const st = G.getState(), meId = st.user && st.user.id, range = (G.world.combat || {}).range || 220;
    const last = G.snaps[G.snaps.length - 1]; let best = null, bd = range;
    const mine = st.room.players.find(p => p.userId === meId);
    if (last) for (const p of last.p) {
      if (p[0] === meId || (p[9] & FL.dead)) continue;
      const q = st.room.players.find(x => x.userId === p[0]);
      if (st.room.mode === 'team' && q && mine && q.team === mine.team) continue;
      const d = Math.hypot(p[1] - G.me.x, p[2] - G.me.y); if (d < bd) { bd = d; best = p; }
    }
    const aim = best ? aimFrom(best[1], best[2] - 9) : { ...faceDir(), dist: range };
    throwAt(aim);
  }
  window.WGame = { bind, onWorld, G, finisherMs, toggleBigMap, interact, nearInfo, nearDrop, pickup, digSnow, canDigAmmo, inShopZone, insideHQ, selectBall, toggleUlt, ballRow, throwFacing, tackle, placeTrap };
})();
