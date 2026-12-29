// Every sound in the app is defined here. Order = order of the sound button.
//
// Common fields
//   length      note length in seconds (fixed; holding a key does not change it)
//   attack      fade-in, seconds
//   release     fade-out at the end of `length`, seconds
//   decayTrack  how much faster high notes die away (0 = same everywhere, 1 = halves per octave)
//   trim        loudness correction in dB at C2 C3 C4 C5 C6 C7 C8, interpolated between.
//               Written by `node tools/calibrate.mjs --write`; rerun it after changing a sound.
//
// Tone sources (use any combination)
//   partials    [frequency ratio, level, decay] – decay is the time to fall 60 dB, at C4
//   fm          { mod, index, indexDecay, level, decay, maxHz } – sine carrier at the note's
//               pitch, modulated by a sine at `mod` times that pitch. `mod` is lowered on
//               high notes to keep the modulator below maxHz.
//   noise       { type, hz, q, level, decay, attack } – filtered noise burst (hammer, mallet, pluck)
//
// Shaping
//   lowpass     { hz, track, to, time } – cutoff at C4; `track` 1 follows the pitch;
//               closes to `to` × cutoff with time constant `time`
//   vibrato     { hz, cents, start, full } – depth fades in between `start` and `full` seconds
//   tremolo     { hz, depth } – depth 0..1
//   bend        { cents, time } – starts sharp and settles, like a plucked tine

// Stretched harmonic series of a stiff string: f(n) = n · sqrt(1 + B·n²)
const string = (count, B, rolloff, decay) =>
  Array.from({ length: count }, (_, i) => {
    const n = i + 1;
    return [n * Math.sqrt(1 + B * n * n), n ** -rolloff, decay / n ** 0.7];
  });

export const INSTRUMENTS = [
  {
    id: 'epiano', name: 'Electric piano',
    length: 2.8, attack: 0.002, release: 0.5, decayTrack: 0.35,
    fm: [
      { mod: 1, index: 1.3, indexDecay: 2.0, level: 1.0, decay: 5.5 },                  // body
      { mod: 14, index: 0.9, indexDecay: 0.5, level: 0.45, decay: 0.9, maxHz: 8000 },   // tine
    ],
    trim: [0, 0, 0, 0, 0, 0, 0],
  },
  {
    id: 'felt', name: 'Felt piano',
    length: 3.0, attack: 0.014, release: 0.7, decayTrack: 0.4,
    partials: [
      ...string(8, 0.0005, 1.3, 5),
      [1.0011, 0.5, 6.5],   // second, slightly mistuned string: slow beating
    ],
    lowpass: { hz: 1100, track: 0.5, to: 0.5, time: 0.5 },
    noise: { type: 'lowpass', hz: 220, q: 0.7, level: 0.5, decay: 0.12, attack: 0.004 },
    trim: [0, 0, 0, 0, 0, 0, 0],
  },
  {
    id: 'sine', name: 'Sine',
    length: 2.5, attack: 0.07, release: 0.6, decayTrack: 0,
    partials: [[1, 1, 30]],
    vibrato: { hz: 5.5, cents: 25, start: 0.8, full: 1.4 },
    trim: [0, 0, 0, 0, 0, 0, 0],
  },
  {
    id: 'musicbox', name: 'Music box',            // steel comb: clamped-bar modes, very bright
    length: 2.4, attack: 0.001, release: 0.5, decayTrack: 0.3,
    partials: [
      [1, 1, 3.2],
      [1.004, 0.35, 2.6],
      [6.27, 0.55, 1.1],
      [17.55, 0.22, 0.35],
    ],
    noise: { type: 'highpass', hz: 5000, q: 0.7, level: 0.12, decay: 0.02 },
    trim: [0, 0, 0, 0, 0, 0, 0],
  },
  {
    id: 'marimba', name: 'Marimba',               // rosewood bar tuned 1 : 4 : ~10, short
    length: 1.0, attack: 0.002, release: 0.25, decayTrack: 0.45,
    partials: [
      [1, 1, 0.85],
      [3.93, 0.4, 0.2],
      [9.6, 0.18, 0.07],
    ],
    noise: { type: 'bandpass', hz: 700, q: 1.2, level: 0.9, decay: 0.045 },
    trim: [0, 0, 0, 0, 0, 0, 0],
  },
  {
    id: 'vibes', name: 'Vibraphone',              // aluminium bar, soft mallet, motor on
    length: 4.0, attack: 0.005, release: 1.0, decayTrack: 0.25,
    partials: [
      [1, 1, 7],
      [3.99, 0.2, 2.2],
      [10.65, 0.05, 0.5],
    ],
    tremolo: { hz: 3.8, depth: 0.55 },
    trim: [0, 0, 0, 0, 0, 0, 0],
  },
  {
    id: 'kalimba', name: 'Kalimba',               // thumb-plucked tine on a wooden box
    length: 1.6, attack: 0.003, release: 0.4, decayTrack: 0.35,
    partials: [
      [1, 1, 1.7],
      [2.01, 0.3, 0.6],
      [5.4, 0.3, 0.16],
      [14.2, 0.06, 0.05],
    ],
    noise: { type: 'bandpass', hz: 260, q: 2, level: 1.4, decay: 0.09 },
    bend: { cents: 35, time: 0.025 },
    trim: [0, 0, 0, 0, 0, 0, 0],
  },
  {
    id: 'celesta', name: 'Celesta',               // free steel plates, felt hammer, resonator box
    length: 2.0, attack: 0.004, release: 0.5, decayTrack: 0.35,
    partials: [
      [1, 1, 2.4],
      [2.756, 0.3, 1.0],
      [5.404, 0.22, 0.5],
      [8.933, 0.07, 0.2],
    ],
    noise: { type: 'lowpass', hz: 500, q: 0.7, level: 0.2, decay: 0.04 },
    trim: [0, 0, 0, 0, 0, 0, 0],
  },
];
