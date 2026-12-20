const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { readFileSync } = require('node:fs');
const source = readFileSync(require.resolve('../public/js/audio.js'), 'utf8');

function fixture() {
  const window = new EventTarget(), document = new EventTarget(), timers = new Set();
  let context, saved, now = 0;
  document.hidden = false;
  window.AudioContext = class extends EventTarget {
    constructor() { super(); context = this; this.state = 'suspended'; this.sampleRate = 8; this.currentTime = 0; this.resumes = 0; }
    createGain() { return { gain: { setTargetAtTime() {} }, connect() {} }; }
    createBuffer() { return { getChannelData: () => new Float32Array(8) }; }
    async resume() { this.resumes++; this.setState('running'); }
    setState(state) { this.state = state; this.dispatchEvent(new Event('statechange')); }
  };
  vm.runInNewContext(source, {
    window, document, performance: { now: () => now += 300 },
    localStorage: { getItem: () => saved, setItem: (_, value) => { saved = value; } },
    setInterval: () => { const id = Symbol(); timers.add(id); return id; }, clearInterval: id => timers.delete(id)
  });
  return { window, document, timers, get context() { return context; }, get saved() { return JSON.parse(saved); } };
}

test('touch starts audio, returning from WebKit interruption resumes it without changing settings', async () => {
  const f = fixture(), { window, document, timers } = f;
  window.Sfx.setMode('battle'); assert.equal(timers.size, 0);
  window.dispatchEvent(new Event('touchend')); await Promise.resolve();
  assert.equal(f.context.resumes, 1); assert.equal(timers.size, 1);
  document.hidden = true; document.dispatchEvent(new Event('visibilitychange'));
  f.context.setState('interrupted'); assert.equal(timers.size, 0);
  document.hidden = false; document.dispatchEvent(new Event('visibilitychange')); await Promise.resolve();
  assert.equal(f.context.resumes, 2); assert.equal(timers.size, 1);
  window.Sfx.setMusic(false); window.Sfx.setSfx(false); window.Sfx.toggleMute();
  f.context.setState('interrupted');
  window.dispatchEvent(new Event('pageshow')); window.dispatchEvent(new Event('touchend')); await Promise.resolve();
  assert.equal(f.context.resumes, 2); assert.equal(timers.size, 0);
  assert.deepEqual({ muted: f.saved.muted, music: f.saved.music, sfx: f.saved.sfx }, { muted: true, music: false, sfx: false });
});
