// Turns an instrument definition (instruments.js) into Web Audio nodes.

const MAX_VOICES = 16;
const MAX_HZ = 18000;          // partials above this are left out (aliasing)
const LN1000 = Math.log(1000); // -60 dB in time constants
const FADE = 0.02;             // time constant when a voice is cut short

const noiseBuffers = new WeakMap();
function noiseBuffer(ctx) {
  let buf = noiseBuffers.get(ctx);
  if (!buf) {
    buf = ctx.createBuffer(1, ctx.sampleRate / 2, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    noiseBuffers.set(ctx, buf);
  }
  return buf;
}

export function trimDb(inst, midi) {
  const x = Math.min(Math.max((midi - 36) / 6, 0), inst.trim.length - 1);
  const i = Math.min(Math.floor(x), inst.trim.length - 2);
  return inst.trim[i] + (inst.trim[i + 1] - inst.trim[i]) * (x - i);
}

// Schedules one complete note. Returns { end, damp(when) }.
export function playNote(ctx, out, inst, midi, t) {
  const f0 = 440 * 2 ** ((midi - 69) / 12);
  const octave = (midi - 60) / 12;
  const decayScale = 2 ** (-octave * inst.decayTrack);
  const end = t + inst.length;
  const nodes = [];
  const sources = [];

  const gain = (value, to) => {
    const g = ctx.createGain();
    g.gain.value = value;
    g.connect(to);
    nodes.push(g);
    return g;
  };
  const decaying = (param, value, t60) => {
    param.value = value;
    param.setValueAtTime(value, t);
    param.setTargetAtTime(0, t, t60 / LN1000);
  };
  const osc = (hz, to) => {
    const o = ctx.createOscillator();
    o.frequency.value = hz;
    if (to) o.connect(to);
    nodes.push(o);
    sources.push(o);
    return o;
  };

  // `cut` stays at 1 unless the voice is damped early, so damping never
  // has to disturb the scheduled envelope.
  const cut = gain(1, out);
  const env = gain(0, cut);
  const level = 10 ** (trimDb(inst, midi) / 20);
  env.gain.setValueAtTime(0, t);
  env.gain.linearRampToValueAtTime(level, t + inst.attack);
  env.gain.setValueAtTime(level, end - inst.release);
  env.gain.linearRampToValueAtTime(0, end);

  let bus = env;
  if (inst.tremolo) {
    const { hz, depth } = inst.tremolo;
    bus = gain(1 - depth / 2, bus);
    osc(hz, gain(depth / 2, bus.gain));
  }
  const noiseBus = bus;
  if (inst.lowpass) {
    const { hz, track, to, time } = inst.lowpass;
    const lp = ctx.createBiquadFilter();
    const cutoff = Math.min(hz * 2 ** (octave * track), MAX_HZ);
    lp.type = 'lowpass';
    lp.Q.value = 0;
    lp.frequency.value = cutoff;
    lp.frequency.setValueAtTime(cutoff, t);
    lp.frequency.setTargetAtTime(cutoff * to, t, time);
    lp.connect(bus);
    nodes.push(lp);
    bus = lp;
  }

  const pitched = [];
  for (const [ratio, amp, decay] of inst.partials || []) {
    if (f0 * ratio > MAX_HZ) continue;
    const g = gain(0, bus);
    decaying(g.gain, amp, decay * decayScale);
    pitched.push(osc(f0 * ratio, g));
  }
  for (const op of inst.fm || []) {
    const g = gain(0, bus);
    decaying(g.gain, op.level, op.decay * decayScale);
    const carrier = osc(f0, g);
    pitched.push(carrier);
    const ratio = Math.max(1, Math.min(op.mod, Math.floor((op.maxHz || MAX_HZ) / f0)));
    const depth = gain(0, carrier.frequency);
    // Low notes get a richer spectrum, high notes a purer one, as on the real thing.
    const index = op.index * 2 ** (-octave * 0.3);
    decaying(depth.gain, index * f0 * ratio, op.indexDecay * decayScale);
    osc(f0 * ratio, depth);
  }

  if (inst.vibrato) {
    const { hz, cents, start, full } = inst.vibrato;
    const depth = ctx.createGain();
    depth.gain.value = 0;
    depth.gain.setValueAtTime(0, t + start);
    depth.gain.linearRampToValueAtTime(cents, t + full);
    nodes.push(depth);
    for (const o of pitched) depth.connect(o.detune);
    osc(hz, depth);
  }
  if (inst.bend) {
    for (const o of pitched) {
      o.detune.value = inst.bend.cents;
      o.detune.setValueAtTime(inst.bend.cents, t);
      o.detune.setTargetAtTime(0, t, inst.bend.time);
    }
  }

  if (inst.noise) {
    const { type, hz, q, level: amp, decay, attack = 0.001 } = inst.noise;
    const g = gain(0, noiseBus);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(amp, t + attack);
    g.gain.setTargetAtTime(0, t + attack, decay / LN1000);
    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = hz;
    filter.Q.value = q;
    filter.connect(g);
    const src = ctx.createBufferSource();
    src.buffer = noiseBuffer(ctx);
    src.loop = true;
    src.connect(filter);
    nodes.push(filter, src);
    sources.push(src);
  }

  for (const s of sources) {
    s.start(t);
    s.stop(end + 0.01);
  }
  sources[0].onended = () => nodes.forEach((n) => n.disconnect());

  const voice = {
    inst,
    midi,
    end,
    damp(when) {
      const stop = when + FADE * 8;
      if (stop >= voice.end) return;
      cut.gain.setValueAtTime(1, when);
      cut.gain.setTargetAtTime(0, when, FADE);
      for (const s of sources) s.stop(stop);
      voice.end = stop;
    },
  };
  return voice;
}

// Limiter, then a soft clipper that only touches what the limiter lets through.
function createMaster(ctx) {
  const DRIVE = 3; // dB
  const THRESHOLD = -5;
  const RATIO = 20;
  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = THRESHOLD;
  limiter.knee.value = 0;
  limiter.ratio.value = RATIO;
  limiter.attack.value = 0.002;
  limiter.release.value = 0.2;

  // The Web Audio compressor adds make-up gain by itself; take it out again.
  const makeupDb = 0.6 * -THRESHOLD * (1 - 1 / RATIO);
  const RANGE = 4; // the clipper accepts ±RANGE
  const scale = ctx.createGain();
  scale.gain.value = 10 ** (-makeupDb / 20) / RANGE;

  const KNEE = 0.75;
  const CEILING = 0.97;
  const clip = ctx.createWaveShaper();
  clip.curve = Float32Array.from({ length: 4097 }, (_, i) => {
    const x = (i / 2048 - 1) * RANGE;
    const a = Math.abs(x);
    if (a <= KNEE) return x;
    const room = CEILING - KNEE;
    return Math.sign(x) * (KNEE + room * Math.tanh((a - KNEE) / room));
  });

  const input = ctx.createGain();
  input.gain.value = 10 ** (DRIVE / 20);
  input.connect(limiter);
  limiter.connect(scale);
  scale.connect(clip);
  clip.connect(ctx.destination);
  return input;
}

export class Synth {
  constructor(ctx) {
    this.ctx = ctx;
    this.out = createMaster(ctx);
    this.voices = []; // sounding, oldest first
  }

  noteOn(inst, midi, t = this.ctx.currentTime + 0.003) {
    this.voices = this.voices.filter((v) => {
      if (v.end <= t) return false;
      const replaced = v.midi === midi || (inst.mono && v.inst === inst);
      if (!replaced) return true;
      v.damp(t); // fade the old note under the new one
      return false;
    });
    while (this.voices.length >= MAX_VOICES) this.voices.shift().damp(t);
    this.voices.push(playNote(this.ctx, this.out, inst, midi, t));
  }

  silence() {
    for (const v of this.voices) v.damp(this.ctx.currentTime);
    this.voices = [];
  }
}
