// Tiny synthesized sound effects — no audio files needed.
export function createAudio() {
  let ctx = null;
  let enabled = true;

  function ensure() {
    if (!enabled) return null;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    if (!ctx) ctx = new AC();
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    return ctx;
  }

  function tone({ freq = 440, to = null, dur = 0.12, type = 'sine', gain = 0.06, delay = 0 }) {
    const c = ensure();
    if (!c) return;
    const t = c.currentTime + delay;
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (to) o.frequency.exponentialRampToValueAtTime(Math.max(20, to), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(c.destination);
    o.start(t);
    o.stop(t + dur + 0.04);
  }

  function noise({ dur = 0.16, gain = 0.06, freq = 1600, q = 0.9, delay = 0, type = 'bandpass' }) {
    const c = ensure();
    if (!c) return;
    const t = c.currentTime + delay;
    const len = Math.max(1, Math.floor(c.sampleRate * dur));
    const buf = c.createBuffer(1, len, c.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i += 1) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = c.createBufferSource();
    src.buffer = buf;
    const filter = c.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = freq;
    filter.Q.value = q;
    const g = c.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(filter).connect(g).connect(c.destination);
    src.start(t);
  }

  return {
    get enabled() { return enabled; },
    toggle() { enabled = !enabled; if (enabled) ensure(); return enabled; },
    unlock() { ensure(); },
    click() { tone({ freq: 340, to: 250, dur: 0.06, type: 'triangle', gain: 0.05 }); },
    tick() { tone({ freq: 620, to: 520, dur: 0.045, type: 'triangle', gain: 0.04 }); },
    nope() { tone({ freq: 170, to: 120, dur: 0.16, type: 'sawtooth', gain: 0.03 }); },
    pop() { tone({ freq: 520, to: 760, dur: 0.09, type: 'sine', gain: 0.045 }); },
    play() {
      noise({ dur: 0.15, gain: 0.08, freq: 1700, q: 0.7 });
      tone({ freq: 190, to: 100, dur: 0.1, type: 'triangle', gain: 0.06, delay: 0.03 });
    },
    call() {
      tone({ freq: 250, to: 150, dur: 0.22, type: 'sawtooth', gain: 0.045 });
      noise({ dur: 0.24, gain: 0.06, freq: 900, q: 0.6, delay: 0.02 });
    },
    flip() { noise({ dur: 0.07, gain: 0.05, freq: 2800, q: 0.8 }); },
    caught() {
      noise({ dur: 0.2, gain: 0.11, freq: 220, q: 0.6, type: 'lowpass' });
      tone({ freq: 330, to: 150, dur: 0.32, type: 'sawtooth', gain: 0.05, delay: 0.03 });
      tone({ freq: 250, to: 110, dur: 0.36, type: 'sawtooth', gain: 0.04, delay: 0.18 });
    },
    trueClaim() {
      tone({ freq: 392, dur: 0.14, type: 'triangle', gain: 0.05 });
      tone({ freq: 523, dur: 0.2, type: 'triangle', gain: 0.05, delay: 0.1 });
    },
    blank() {
      // a dry hammer click on an empty chamber
      noise({ dur: 0.04, gain: 0.12, freq: 2400, q: 1.1 });
      tone({ freq: 760, to: 380, dur: 0.035, type: 'square', gain: 0.035 });
    },
    bang() {
      // the one chamber you did not want
      noise({ dur: 0.55, gain: 0.3, freq: 170, q: 0.5, type: 'lowpass' });
      tone({ freq: 120, to: 36, dur: 0.5, type: 'sawtooth', gain: 0.12 });
      tone({ freq: 62, to: 28, dur: 0.75, type: 'sine', gain: 0.15, delay: 0.02 });
    },
    win() {
      [392, 523, 659, 784, 1047].forEach((f, i) => tone({ freq: f, dur: 0.28, type: 'triangle', gain: 0.055, delay: i * 0.11 }));
    },
  };
}
