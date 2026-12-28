// Мягкие синтезированные звуки без внешних файлов. По умолчанию включены; состояние запоминается.
const KEY = 'mythras-blades-sound';
let enabled = true;
let ctx = null;

try {
  enabled = localStorage.getItem(KEY) !== 'off';
} catch {
  enabled = true;
}

function audio() {
  if (!enabled) return null;
  try {
    if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)();
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    return ctx;
  } catch {
    return null;
  }
}

export function isSoundEnabled() {
  return enabled;
}

export function setSoundEnabled(value) {
  enabled = Boolean(value);
  try {
    localStorage.setItem(KEY, enabled ? 'on' : 'off');
  } catch {
    /* ignore */
  }
}

function tone(a, freq, start, duration, { type = 'sine', gain = 0.05, endFreq = null } = {}) {
  const osc = a.createOscillator();
  const amp = a.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, a.currentTime + start);
  if (endFreq) osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), a.currentTime + start + duration);
  amp.gain.setValueAtTime(0.0001, a.currentTime + start);
  amp.gain.exponentialRampToValueAtTime(gain, a.currentTime + start + 0.012);
  amp.gain.exponentialRampToValueAtTime(0.0001, a.currentTime + start + duration);
  osc.connect(amp).connect(a.destination);
  osc.start(a.currentTime + start);
  osc.stop(a.currentTime + start + duration + 0.03);
}

function noise(a, start, duration, { gain = 0.035, freq = 1200, q = 0.9 } = {}) {
  const length = Math.max(1, Math.floor(a.sampleRate * duration));
  const buffer = a.createBuffer(1, length, a.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / length) ** 2;
  const src = a.createBufferSource();
  src.buffer = buffer;
  const filter = a.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.value = freq;
  filter.Q.value = q;
  const amp = a.createGain();
  amp.gain.value = gain;
  src.connect(filter).connect(amp).connect(a.destination);
  src.start(a.currentTime + start);
}

export function sfx(kind) {
  const a = audio();
  if (!a) return;
  try {
    switch (kind) {
      case 'tick':
        tone(a, 820, 0, 0.045, { type: 'triangle', gain: 0.022 });
        break;
      case 'select':
        tone(a, 520, 0, 0.05, { type: 'sine', gain: 0.026 });
        tone(a, 780, 0.035, 0.06, { type: 'sine', gain: 0.02 });
        break;
      case 'dice':
        noise(a, 0, 0.12, { gain: 0.045, freq: 1700, q: 0.7 });
        noise(a, 0.11, 0.11, { gain: 0.035, freq: 1100, q: 0.8 });
        noise(a, 0.24, 0.08, { gain: 0.025, freq: 900, q: 0.8 });
        break;
      case 'hit':
        tone(a, 140, 0, 0.18, { type: 'sine', gain: 0.075, endFreq: 46 });
        noise(a, 0, 0.07, { gain: 0.055, freq: 520, q: 0.6 });
        break;
      case 'crit':
        tone(a, 220, 0, 0.24, { type: 'sine', gain: 0.085, endFreq: 48 });
        tone(a, 1320, 0.015, 0.28, { type: 'triangle', gain: 0.034, endFreq: 1180 });
        tone(a, 1980, 0.03, 0.22, { type: 'sine', gain: 0.018 });
        noise(a, 0, 0.06, { gain: 0.06, freq: 700, q: 0.7 });
        break;
      case 'block':
        tone(a, 980, 0, 0.13, { type: 'triangle', gain: 0.046, endFreq: 700 });
        tone(a, 1560, 0.008, 0.1, { type: 'sine', gain: 0.022 });
        noise(a, 0, 0.05, { gain: 0.04, freq: 2600, q: 1.5 });
        break;
      case 'miss':
        noise(a, 0, 0.09, { gain: 0.038, freq: 900, q: 1.1 });
        break;
      case 'reload':
        noise(a, 0, 0.035, { gain: 0.05, freq: 1900, q: 1.4 });
        noise(a, 0.09, 0.05, { gain: 0.045, freq: 1300, q: 1.2 });
        tone(a, 440, 0.09, 0.035, { type: 'triangle', gain: 0.022 });
        break;
      case 'heal':
        tone(a, 440, 0, 0.14, { type: 'sine', gain: 0.028 });
        tone(a, 554, 0.09, 0.14, { type: 'sine', gain: 0.028 });
        tone(a, 659, 0.18, 0.2, { type: 'sine', gain: 0.026 });
        break;
      case 'start':
        tone(a, 196, 0, 0.5, { type: 'triangle', gain: 0.035 });
        tone(a, 293.7, 0.08, 0.55, { type: 'sine', gain: 0.034 });
        tone(a, 392, 0.16, 0.65, { type: 'sine', gain: 0.03 });
        break;
      case 'victory':
        [261.6, 329.6, 392, 523.3].forEach((f, i) => tone(a, f, i * 0.13, 0.75, { type: 'sine', gain: 0.034 }));
        tone(a, 659.3, 0.5, 0.9, { type: 'triangle', gain: 0.026 });
        break;
      case 'defeat':
        tone(a, 220, 0, 0.45, { type: 'triangle', gain: 0.038, endFreq: 170 });
        tone(a, 146.8, 0.18, 0.6, { type: 'sine', gain: 0.04, endFreq: 110 });
        break;
      case 'luck':
        tone(a, 660, 0, 0.1, { type: 'sine', gain: 0.032 });
        tone(a, 990, 0.07, 0.16, { type: 'sine', gain: 0.028 });
        break;
      default:
        break;
    }
  } catch {
    /* звук — необязательное украшение */
  }
}
