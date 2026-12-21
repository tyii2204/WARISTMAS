/**
 * audio.js — 5단계: 캐롤풍 효과음 + 배경음악 (파일 없이 Web Audio 로 직접 합성)
 * ---------------------------------------------------------------
 * - 배경음악: "징글벨" 후렴(저작권 만료 곡)을 종소리 + 베이스 + 썰매방울로 반복 연주.
 * - 효과음: 채집, 판매, 던지기, 피격, 궁극기, 처치, 탈락, 금고 털기, 승리, 결과 ...
 * - 각자 화면에서 음소거·볼륨·배경음악·효과음을 고를 수 있고 브라우저에 기억됩니다.
 * - 어드민에서 효과음/배경음악을 끄면(audio.sfxEnabled / bgmEnabled = 0) 모두에게 꺼집니다.
 * - 브라우저 정책상 첫 클릭·터치 뒤에 소리가 납니다.
 */
(function () {
  const KEY = 'waristmas_audio';
  const saved = (() => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch (_) { return {}; } })();
  const S = {
    volume: saved.volume ?? null, muted: !!saved.muted, music: saved.music !== false, sfx: saved.sfx !== false,
    adminSfx: true, adminBgm: true, mode: 'off'
  };
  let ac = null, master = null, musicBus = null, sfxBus = null, noiseBuf = null;

  function save() { localStorage.setItem(KEY, JSON.stringify({ volume: S.volume, muted: S.muted, music: S.music, sfx: S.sfx })); }
  function vol() { return S.muted ? 0 : (S.volume ?? 60) / 100; }

  function ensure() {
    if (ac) return ac;
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return null;
    ac = new AC();
    master = ac.createGain(); master.gain.value = vol(); master.connect(ac.destination);
    musicBus = ac.createGain(); musicBus.gain.value = 0.32; musicBus.connect(master);
    sfxBus = ac.createGain(); sfxBus.gain.value = 0.8; sfxBus.connect(master);
    noiseBuf = ac.createBuffer(1, ac.sampleRate, ac.sampleRate);
    const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    ac.addEventListener('statechange', syncAudio);
    return ac;
  }
  function syncAudio() {
    if (ac?.state === 'running' && !document.hidden) startMusic(); else stopMusic();
    setSiren(sirenWanted);
  }
  let lastResume = -Infinity;
  function unlock(event) {
    if (document.hidden || S.muted || !vol() || !(S.music && S.adminBgm || S.sfx && S.adminSfx)) return;
    if (!ensure()) return;
    if (ac.state !== 'running' && ac.state !== 'closed') {
      if (event?.type === 'touchend' || event?.type === 'pointerup' || performance.now() - lastResume > 240) {
        lastResume = performance.now();
        ac.resume().then(syncAudio).catch(() => {});
      }
    } else syncAudio();
  }
  ['pointerdown', 'pointerup', 'keydown', 'touchend'].forEach(ev => window.addEventListener(ev, unlock, { passive: true, capture: true }));
  ['pageshow', 'focus'].forEach(ev => window.addEventListener(ev, event => { if (ac) unlock(event); }));
  document.addEventListener('visibilitychange', event => { if (document.hidden) syncAudio(); else if (ac) unlock(event); });

  // ---------------------------------------------------------- 악기
  const NOTE = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
  function freq(n) { // 'E5', 'C#4'
    const m = /^([A-G])(#?)(\d)$/.exec(n); if (!m) return 440;
    return 440 * Math.pow(2, (NOTE[m[1]] + (m[2] ? 1 : 0) + (Number(m[3]) - 4) * 12 - 9) / 12);
  }
  /** 종소리: 사인 + 높은 배음, 짧게 울리고 사라짐 */
  function bell(f, t, dur, gain, bus) {
    const o1 = ac.createOscillator(), o2 = ac.createOscillator(), g = ac.createGain();
    o1.type = 'sine'; o2.type = 'sine'; o1.frequency.value = f; o2.frequency.value = f * 2.76;
    const g2 = ac.createGain(); g2.gain.value = 0.25;
    o1.connect(g); o2.connect(g2); g2.connect(g); g.connect(bus || sfxBus);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(gain, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o1.start(t); o2.start(t); o1.stop(t + dur + 0.05); o2.stop(t + dur + 0.05);
  }
  function tone(type, f, t, dur, gain, bus, f2) {
    const o = ac.createOscillator(), g = ac.createGain();
    o.type = type; o.frequency.setValueAtTime(f, t);
    if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + dur);
    o.connect(g); g.connect(bus || sfxBus);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(gain, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.start(t); o.stop(t + dur + 0.05);
  }
  function noise(t, dur, gain, fType, fFreq, bus, fFreq2) {
    const s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain();
    s.buffer = noiseBuf; f.type = fType || 'bandpass'; f.frequency.setValueAtTime(fFreq || 1200, t);
    if (fFreq2) f.frequency.exponentialRampToValueAtTime(fFreq2, t + dur);
    f.Q.value = 1.2;
    s.connect(f); f.connect(g); g.connect(bus || sfxBus);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(gain, t + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.start(t, Math.random() * 0.5); s.stop(t + dur + 0.05);
  }
  const jingle = (t, g, bus) => { for (let i = 0; i < 3; i++) noise(t + i * 0.025, 0.07, g * (1 - i * 0.25), 'highpass', 7000, bus); };
  const arp = (notes, t, step, dur, g) => notes.forEach((n, i) => bell(freq(n), t + i * step, dur, g));

  // ---------------------------------------------------------- 효과음
  const SFX = {
    goldCount: (t, o) => { const f = o.pitch || 520; tone('triangle', f, t, .075, .12, null, f * 1.24); bell(f * 1.98, t + .012, .065, .047); noise(t, .025, .026, 'bandpass', 2800); },
    victoryStep: (t, o) => {
      const count = Math.min(8, o.to - o.from);
      for (let i = 0; i < count; i++) {
        const f = [988, 1175, 1319, 1568][(o.from + i) % 4];
        bell(f, t + i * .037, .20, .17);
        bell(f * 2, t + i * .037 + .012, .14, .06);
      }
    },
    vaultAlarm: (t) => arp(['G5', 'D5', 'G5'], t, .14, .22, .15),
    click: (t) => tone('square', 880, t, 0.05, 0.05),
    settlement: (t) => { bell(780, t, .11, .11); bell(1040, t + .044, .13, .06); },
    dig: (t) => { noise(t, 0.09, 0.35, 'lowpass', 900); noise(t + 0.12, 0.08, 0.25, 'lowpass', 700); },
    dug: (t, o) => { const lv = Math.max(0, Math.min(4, (o && o.level) || 0)); arp(['C6', 'E6', 'G6', 'C7', 'E7'].slice(0, 2 + lv), t, 0.07, 0.5, 0.18); jingle(t, 0.08); },
    empty: (t) => tone('triangle', 330, t, 0.18, 0.12, null, 220),
    coin: (t, o) => { const g = o.count ? .064 : .13; bell(1661, t, .09, g); bell(2637, t + .019, .13, g * .8); noise(t, .036, g * .38, 'highpass', 5900); },
    cashout: (t, o) => { noise(t, .045, .14, 'bandpass', 1250); bell(520, t + .013, .06, .07); bell(1050, t + .036, .095, .055); if (o.final) { noise(t + .08, .18, .12, 'lowpass', 780); [784, 988, 1319].forEach((f, i) => bell(f, t + .07 + i * .045, .22, .11)); } },
    noAmmo: (t) => { tone('square', 408, t, .075, .07); tone('square', 318, t + .11, .085, .07); },
    ultHit: (t) => { bell(1319, t, .28, .18); bell(1976, t + .045, .47, .19); noise(t, .13, .22, 'highpass', 2800); },
    angel: (t) => { arp(['C5', 'G5', 'B5', 'E6', 'G6', 'C7'], t, .074, .8, .16); for (const n of ['C4', 'E4', 'G4', 'B4']) tone('sine', freq(n), t, .95, .045); jingle(t + .34, .12); },
    finalBeat: (t, o) => { const n = ['C7', 'G6', 'E6', 'D6', 'C6'][Math.max(0, Math.min(4, o.beat - 1))] || 'C6'; tone('sine', 87, t, .23, .34, null, 45); arp([n, n], t + .05, .14, .27, .15); },
    sell: (t) => { for (let i = 0; i < 3; i++) { tone('square', 988, t + i * 0.09, 0.07, 0.06); tone('square', 1319, t + i * 0.09 + 0.05, 0.16, 0.06); } jingle(t, 0.1); },
    buy: (t) => { arp(['G5', 'C6', 'E6'], t, 0.06, 0.35, 0.16); },
    upgrade: (t) => { arp(['C5', 'E5', 'G5', 'C6', 'E6', 'G6'], t, 0.06, 0.6, 0.16); jingle(t + 0.3, 0.12); },
    // '쏭': 위로 휙 올라가는 바람 소리 + 가는 휘파람
    throw: (t) => { noise(t, 0.14, 0.2, 'bandpass', 900, null, 3600); tone('sine', 700, t, 0.12, 0.05, null, 1700); },
    snowLand: (t) => { noise(t, .13, .17, 'bandpass', 1850, null, 590); noise(t + .012, .11, .08, 'highpass', 3500, null, 1800); tone('sine', 145, t, .09, .075, null, 75); },
    hitConfirm: (t) => { tone('square', 520, t, 0.05, 0.07); tone('sine', 200, t, 0.12, 0.3, null, 70); noise(t, 0.08, 0.3, 'lowpass', 2200); },
    step: (t) => { noise(t, 0.05, 0.05 + Math.random() * 0.03, 'bandpass', 1400 + Math.random() * 600); noise(t + 0.025, 0.035, 0.035, 'highpass', 3000); },
    slide: (t) => { noise(t, .25, .32, 'bandpass', 3700, null, 590); noise(t + .035, .17, .12, 'highpass', 4200, null, 1650); },
    tackle: (t) => { tone('sine', 120, t, 0.25, 0.4, null, 45); noise(t, 0.2, 0.35, 'lowpass', 1200); arp(['E6', 'C6'], t + 0.12, 0.08, 0.3, 0.08); },
    trapSet: (t) => { noise(t, 0.08, 0.15, 'lowpass', 800); tone('triangle', 440, t + 0.05, 0.08, 0.05); },
    trapIce: (t) => { for (let i = 0; i < 5; i++) bell(2200 + i * 260, t + i * 0.03, 0.18, 0.05); noise(t, 0.25, 0.2, 'highpass', 4000); },
    hole: (t) => { noise(t, 0.3, 0.35, 'lowpass', 600, null, 150); tone('sine', 260, t, 0.3, 0.12, null, 90); },
    heartbeat: (t) => { tone('sine', 62, t, 0.12, 0.45, null, 40); tone('sine', 58, t + 0.16, 0.14, 0.35, null, 38); },
    flipWin: (t) => { arp(['C6', 'E6', 'G6', 'C7'], t, 0.06, 0.5, 0.16); tone('square', 1319, t + 0.2, 0.2, 0.06); jingle(t, 0.12); },
    specialThrow: (t, { ball }) => {
      const [f, end, snap] = ({ stone: [260, 95, 920], ice: [940, 450, 3900], firework: [350, 1430, 5300], magma: [190, 120, 690], frost: [1568, 790, 6600] })[ball];
      tone(ball === 'magma' ? 'sawtooth' : 'triangle', f, t, .13, .16, null, end);
      noise(t, .1, .14, 'bandpass', snap);
    },
    specialHit: (t, { ball }) => {
      if (ball === 'ice' || ball === 'frost') { arp(ball === 'ice' ? ['G6', 'E6'] : ['E6', 'B6', 'E7'], t, .035, .22, .13); noise(t, .1, .12, 'highpass', 4100); }
      else if (ball === 'firework') { noise(t, .22, .34, 'bandpass', 2250, null, 570); bell(2093, t + .04, .21, .11); }
      else { tone('triangle', ball === 'stone' ? 210 : 113, t, .21, .25, null, 44); noise(t, ball === 'magma' ? .23 : .08, .18, 'lowpass', ball === 'stone' ? 980 : 1550); }
    },
    hit: (t) => { tone('sine', 180, t, 0.16, 0.3, null, 60); noise(t, 0.12, 0.3, 'lowpass', 1500); },
    crunch: (t) => { noise(t, .027, .22, 'bandpass', 2050, null, 720); tone('triangle', 185, t + .006, .047, .14, null, 72); noise(t + .016, .038, .11, 'bandpass', 1080, null, 480); },
    coinBurst: (t) => {
      for (let i = 0; i < 8; i++) { const at = t + i * .034; bell([1568, 2093, 2637, 1976, 3136, 2349, 2794, 3520][i], at, .17 + i * .018, .13 - i * .009); noise(at + .007, .016, .04, 'highpass', 4400); }
      tone('triangle', 310, t, .1, .13, null, 110);
    },
    deathBurst: (t) => { tone('sine', 120, t, .29, .29, null, 42); noise(t, .23, .29, 'bandpass', 1600, null, 350); bell(1098, t + .07, .23, .08); },
    stagger: (t) => { tone('triangle', 280, t, .19, .22, null, 77); noise(t + .026, .12, .24, 'bandpass', 840, null, 320); },
    finalKill: (t) => { tone('sine', 90, t, .56, .46, null, 33); noise(t + .035, .32, .24, 'lowpass', 900, null, 150); arp(['D4', 'A4', 'D5', 'F#5', 'A5'], t + .14, .081, .62, .17); bell(2349, t + .46, .48, .13); },
    hurt: (t) => { tone('sine', 140, t, 0.22, 0.4, null, 50); noise(t, 0.16, 0.35, 'lowpass', 900); },
    ult: (t) => { tone('sine', 78, t, .54, .44, null, 34); noise(t, .38, .27, 'bandpass', 730, null, 4900); arp(['D5', 'A5', 'D6', 'F6', 'A6'], t + .055, .044, .74, .15); },
    boom: (t) => { noise(t, 0.4, 0.45, 'lowpass', 700, null, 80); tone('sine', 90, t, 0.35, 0.35, null, 40); },
    heal: (t) => arp(['E6', 'G6', 'B6', 'E7'], t, 0.06, 0.6, 0.14),
    kill: (t) => { arp(['G5', 'E5', 'C5'], t, 0.09, 0.5, 0.18); },
    charged: (t) => { bell(freq('E6'), t, 0.25, 0.1); bell(freq('B6'), t + 0.05, 0.3, 0.08); },
    shovelScrape: (t) => { for (let i = 0; i < 3; i++) noise(t + i * .11, .12, .16, 'bandpass', 2300 - i * 190, null, 950); },
    streak: (t, o) => { const lv = Math.max(2, Math.min(5, (o && o.level) || 2)); arp(['C5', 'E5', 'G5', 'C6', 'E6', 'G6'].slice(0, lv + 1), t, 0.06, 0.5, 0.18); tone('square', freq('C6') * (1 + lv * 0.12), t + lv * 0.06, 0.3, 0.07); jingle(t + 0.1, 0.14); },
    death: (t) => { arp(['E5', 'C5', 'A4', 'F4'], t, 0.12, 0.6, 0.18); },
    elim: (t) => { [['C4', 'G4'], ['B3', 'F4'], ['A#3', 'E4']].forEach((c, i) => c.forEach(n => tone('triangle', freq(n), t + i * 0.22, 0.4, 0.12))); },
    lootStart: (t) => { tone('square', 660, t, 0.05, 0.05); tone('square', 660, t + 0.12, 0.05, 0.05); },
    loot: (t) => { for (let i = 0; i < 6; i++) tone('square', 1100 + i * 90, t + i * 0.06, 0.12, 0.05); arp(['C6', 'E6', 'G6', 'C7'], t + 0.35, 0.07, 0.6, 0.15); jingle(t, 0.14); },
    cancel: (t) => tone('square', 300, t, 0.12, 0.06, null, 200),
    phase: (t) => { jingle(t, 0.18); jingle(t + 0.18, 0.14); bell(freq('G5'), t, 0.6, 0.12); bell(freq('C6'), t + 0.18, 0.8, 0.12); },
    tick: (t) => bell(freq('A5'), t, 0.2, 0.1),
    battle: (t) => { arp(['C5', 'C5', 'C5', 'G5'], t, 0.12, 0.3, 0.16); tone('triangle', freq('C3'), t, 0.6, 0.15); jingle(t, 0.2); },
    tiebreak: (t) => { for (let i = 0; i < 4; i++) bell(freq(i % 2 ? 'D6' : 'A5'), t + i * 0.16, 0.25, 0.14); },
    // 승리: "We Wish You a Merry Christmas" 첫 소절 느낌의 짧은 팡파르 (저작권 만료 곡)
    win: (t) => {
      const m = [['D5', 0.25], ['G5', 0.25], ['G5', 0.125], ['A5', 0.125], ['G5', 0.125], ['F#5', 0.125], ['E5', 0.25], ['C6', 0.25], ['B5', 0.5], ['G5', 0.8]];
      let x = t; m.forEach(([n, d]) => { bell(freq(n), x, d * 2 + 0.3, 0.2); x += d * 0.9; });
      [['G3', 0], ['C4', 0.9], ['D4', 1.35], ['G3', 1.8]].forEach(([n, o]) => tone('triangle', freq(n), t + o, 0.6, 0.12));
      for (let i = 0; i < 8; i++) jingle(t + i * 0.225, 0.1);
    },
    lose: (t) => { arp(['G5', 'E5', 'D5', 'C5'], t, 0.2, 0.7, 0.14); tone('triangle', freq('C3'), t, 1.2, 0.1); },
    result: (t) => { arp(['C6', 'G5', 'E5', 'G5', 'C6'], t, 0.1, 0.5, 0.14); jingle(t, 0.1); },
    final: (t) => { SFX.win(t); arp(['C6', 'E6', 'G6', 'C7'], t + 2.1, 0.09, 1.2, 0.18); for (let i = 0; i < 6; i++) jingle(t + 2.1 + i * 0.12, 0.12); }
  };
  let lastPlay = {};
  function play(name, opt) {
    if (!S.sfx || !S.adminSfx || S.muted || document.hidden || !ensure() || ac.state !== 'running') return;
    const fn = SFX[name]; if (!fn) return;
    const nowMs = performance.now();
    if (nowMs - (lastPlay[name] ?? -Infinity) < (opt?.count ? 12 : 45)) return;
    lastPlay[name] = nowMs;
    fn(ac.currentTime + 0.01, opt || {});
  }

  let sirenWanted = false, siren = null, sirenVolume = 100;
  function setSiren(on, volume = sirenVolume) {
    sirenWanted = on;
    sirenVolume = Math.min(150, Math.max(0, Number(volume) || 0));
    const audible = on && !document.hidden && sirenVolume > 0 && ['battle', 'boss', 'duel', 'game'].includes(S.mode) && S.sfx && S.adminSfx && !S.muted && ac?.state === 'running';
    if (!audible && siren) {
      const t = ac.currentTime;
      siren.g.gain.setTargetAtTime(0, t, .025);
      siren.osc.stop(t + .1); siren.lfo.stop(t + .1); siren = null;
    } else if (audible && !siren) {
      const osc = ac.createOscillator(), lfo = ac.createOscillator(), sweep = ac.createGain(), g = ac.createGain();
      osc.type = 'triangle'; osc.frequency.value = 630; lfo.type = 'triangle'; lfo.frequency.value = 2.1; sweep.gain.value = 270;
      lfo.connect(sweep).connect(osc.frequency); osc.connect(g).connect(sfxBus);
      g.gain.value = 0; g.gain.setTargetAtTime(.11 * sirenVolume / 100, ac.currentTime, .04); lfo.start(); osc.start();
      siren = { osc, lfo, g, volume: sirenVolume };
    } else if (audible && siren.volume !== sirenVolume) {
      siren.volume = sirenVolume;
      siren.g.gain.setTargetAtTime(.11 * sirenVolume / 100, ac.currentTime, .04);
    }
  }

  // ---------------------------------------------------------- 배경음악: 징글벨 후렴
  const q = 1, h = 2, w = 4, e = 0.5, dq = 1.5;
  const MELODY = [
    ['E5', q], ['E5', q], ['E5', h], ['E5', q], ['E5', q], ['E5', h], ['E5', q], ['G5', q], ['C5', dq], ['D5', e], ['E5', w],
    ['F5', q], ['F5', q], ['F5', dq], ['F5', e], ['F5', q], ['E5', q], ['E5', q], ['E5', e], ['E5', e],
    ['E5', q], ['D5', q], ['D5', q], ['E5', q], ['D5', h], ['G5', h],
    ['E5', q], ['E5', q], ['E5', h], ['E5', q], ['E5', q], ['E5', h], ['E5', q], ['G5', q], ['C5', dq], ['D5', e], ['E5', w],
    ['F5', q], ['F5', q], ['F5', dq], ['F5', e], ['F5', q], ['E5', q], ['E5', q], ['E5', e], ['E5', e],
    ['G5', q], ['G5', q], ['F5', q], ['D5', q], ['C5', w]
  ];
  // 마디마다 베이스 근음 (4/4, 16마디)
  const BASS = ['C3', 'C3', 'C3', 'C3', 'F3', 'C3', 'D3', 'G3', 'C3', 'C3', 'C3', 'C3', 'F3', 'C3', 'G3', 'C3'];
  const SONG_BEATS = MELODY.reduce((a, n) => a + n[1], 0);   // 64박
  let mTimer = null, mStart = 0, mIdx = 0, mBeat = 0, mNextT = 0, bassBeat = 0;
  const BATTLE_RIFF = ['D5', 'A4', 'D5', 'F5', 'E5', 'A4', 'C5', 'A4', 'G4', 'D5', 'G5', 'D5', 'F5', 'E5', 'C5', 'A4'];
  const DUEL_RIFF = ['D5', 'D6', 'A5', 'F5', 'D5', 'C#6', 'A5', 'G5', 'C5', 'C6', 'A5', 'G5', 'A4', 'A5', 'G5', 'C#6'];
  const BOSS_RIFF = ['D5', 'G#4', 'D5', 'F5', 'C#5', 'G#4', 'G4', 'C#5', 'F5', 'D5', 'G#5', 'G5', 'F5', 'C#5', 'G#4', 'A4'];
  function musicOn() { return S.music && S.adminBgm && !S.muted && !document.hidden && S.mode !== 'off'; }
  function startMusic() {
    if (mTimer || !musicOn() || !ensure() || ac.state !== 'running') return;
    mIdx = 0; mBeat = 0; bassBeat = 0; mNextT = ac.currentTime + 0.15;
    mTimer = setInterval(schedule, 80);
  }
  function stopMusic() { clearInterval(mTimer); mTimer = null; }
  function schedule() {
    if (!musicOn()) return stopMusic();
    if (mNextT < ac.currentTime - .3) mNextT = ac.currentTime + .03;
    if (['battle', 'boss', 'duel'].includes(S.mode)) {
      const duel = S.mode === 'duel', boss = S.mode === 'boss', pattern = boss ? BOSS_RIFF : duel ? DUEL_RIFF : BATTLE_RIFF, step = 30 / (duel ? 205 : boss ? 182 : 166);
      while (mNextT < ac.currentTime + .23) {
        const i = mIdx++ % pattern.length, t = mNextT, root = freq(['D3', 'C3', 'G2', 'A2'][Math.floor(i / 4)]);
        bell(freq(pattern[i]), t, step * 1.4, duel ? .125 : .15, musicBus);
        tone('triangle', root * (i % 4 ? 1 : .5), t, step * .85, .16, musicBus);
        if (i % 4 === 0 || (duel && i % 2 === 0)) tone('sine', 100, t, .13, .39, musicBus, 41);
        if (i % 4 === 2) noise(t, .115, .21, 'bandpass', 1850, musicBus);
        if (i % 2 || duel) noise(t + (duel ? step / 3 : 0), .055, .091, 'highpass', 7100, musicBus);
        mNextT += step;
      }
      return;
    }
    const spb = 60 / 132;
    while (mNextT < ac.currentTime + 0.3) {
      const [n, d] = MELODY[mIdx];
      bell(freq(n), mNextT, Math.min(1.4, d * spb * 1.6), 0.16, musicBus);
      bell(freq(n) / 2, mNextT, Math.min(1.0, d * spb), 0.05, musicBus);
      // 박자마다 베이스 + 썰매방울
      const beatEnd = mBeat + d;
      while (bassBeat < beatEnd) {
        const bt = mNextT + (bassBeat - mBeat) * spb;
        const bar = Math.floor(bassBeat / 4) % BASS.length, inBar = bassBeat % 4;
        const root = freq(BASS[bar]);
        tone('triangle', inBar % 2 === 0 ? root : root * 1.5, bt, spb * 0.9, 0.14, musicBus);
        jingle(bt + spb / 2, 0.05, musicBus);
        bassBeat += 1;
      }
      mBeat = beatEnd; mNextT += d * spb;
      mIdx = (mIdx + 1) % MELODY.length;
      if (mIdx === 0) { mBeat = 0; bassBeat = 0; mNextT += spb * 2; }   // 한 바퀴 돌면 두 박 쉬고 다시
    }
  }
  /** 'lobby' | 'game' | 'battle' | 'off' */
  function setMode(m) {
    if (S.mode === m) return;
    S.mode = m;
    setSiren(sirenWanted);
    if (!musicOn()) return stopMusic();
    if (mTimer) stopMusic();
    startMusic();
  }

  function apply() {
    setSiren(sirenWanted);
    if (master) master.gain.setTargetAtTime(vol(), ac.currentTime, 0.05);
    if (musicOn()) startMusic(); else stopMusic();
    save();
    if (window.Sfx.onChange) window.Sfx.onChange();
  }
  window.Sfx = {
    S, play, setMode, setSiren, unlock, SFX_NAMES: Object.keys(SFX), SONG_BEATS,
    setVolume(v) { S.volume = Math.max(0, Math.min(100, Math.round(v))); if (S.volume > 0) S.muted = false; apply(); unlock(); },
    toggleMute() { S.muted = !S.muted; apply(); if (!S.muted) unlock({ type: 'pointerup' }); return S.muted; },
    setMusic(on) { S.music = !!on; apply(); if (on) unlock(); },
    setSfx(on) { S.sfx = !!on; apply(); if (on) unlock(); },
    /** 어드민 설정(서버) 반영 + 처음 볼륨 */
    setAdmin(a) {
      if (!a) return;
      S.adminSfx = a.sfx !== false; S.adminBgm = a.bgm !== false;
      if (S.volume == null && a.volume != null) S.volume = Number(a.volume);
      apply();
    }
  };
})();
