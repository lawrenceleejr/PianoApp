// Every sound in the app is defined here. Order = order of the sound button.
//
// Common fields
//   length      note length in seconds (fixed; holding a key does not change it)
//   attack      fade-in, seconds
//   release     fade-out at the end of `length`, seconds
//   decayTrack  how much faster high notes die away (0 = same everywhere, 1 = halves per octave)
//   trim        loudness correction in dB at C2 F#2 C3 F#3 ... C8, interpolated between.
//               Written by `node tools/calibrate.mjs --write`; rerun it after changing a sound.
//   mono        true = one note at a time; a new note replaces the old one
//   glide       with mono and partials: slide from the note still sounding to the new one
//               (time constant in seconds; it arrives after about three of them)
//
// Tone sources (use any combination)
//   partials    [frequency ratio, level, decay] – decay is the time to fall 60 dB, at C4
//   noise       { type, hz, q, level, decay, attack } – filtered noise burst (hammer, mallet, pluck)
//
// Shaping
//   pickup      { offset, drive } – bends the partials like a magnetic pickup beside a moving
//               tine: loud = rich in harmonics, mellowing to a sine as the note dies.
//               `offset` favours the 2nd harmonic, `drive` adds bark
//   lowpass     { hz, track, to, time } – cutoff at C4; `track` 1 follows the pitch;
//               closes to `to` × cutoff with time constant `time`
//   vibrato     { hz, cents, start, full } – depth fades in between `start` and `full` seconds
//   tremolo     { hz, depth } – depth 0..1
//   bend        { cents, time } – starts sharp and settles, like a plucked tine

// A hammered piano string, count partials long. Partials are stretched by the string's
// stiffness (f(n) = n · sqrt(1 + B·n²)) and thinned where the hammer strikes, 1/8 of the
// way along. Each has a loud part that dies fast; the lowest also have a faint, slightly
// detuned one that lingers, which is the coupled strings of a real unison.
const string = ({ count, B, rolloff, decay, linger }) => {
  const partials = [];
  for (let n = 1; n <= count; n++) {
    const ratio = n * Math.sqrt(1 + B * n * n);
    const level = (Math.sin((n * Math.PI) / 8) / Math.sin(Math.PI / 8)) * rolloff ** (n - 1);
    if (Math.abs(level) < 0.003) continue;
    partials.push([ratio, level, decay / n ** 0.6]);
    if (n <= 3) partials.push([ratio * 1.0007, level * 0.2, linger / n ** 0.6]);
  }
  return partials;
};

export const INSTRUMENTS = [
  {
    id: 'epiano', name: 'Electric piano',        // Rhodes: tine and tonebar, pickup, dark amp
    length: 3.2, attack: 0.003, release: 0.6, decayTrack: 0.35,
    partials: [
      [1, 0.45, 1.8],       // tine: the first bloom
      [1, 0.55, 8],         // tonebar: the long sustain
      [7.1, 0.05, 0.22],    // tine overtone: a hint of bell in the attack only
    ],
    pickup: { offset: 0.4, drive: 0.75 },
    lowpass: { hz: 1300, track: 0.45, to: 0.55, time: 0.5 },
    noise: { type: 'lowpass', hz: 300, q: 0.7, level: 0.35, decay: 0.05 },
    trim: [-6, -7, -10.5, -13.1, -15.2, -16.5, -16.7, -16.8, -16.8, -14.3, -14.4, -14.1, -10.3],
  },
  {
    id: 'felt', name: 'Felt piano',              // upright with the felt strip down
    length: 2.0, attack: 0.005, release: 0.6, decayTrack: 0.45,
    partials: string({ count: 12, B: 0.0004, rolloff: 0.72, decay: 1.1, linger: 2.6 }),
    lowpass: { hz: 900, track: 0.4, to: 0.45, time: 0.12 },
    noise: { type: 'lowpass', hz: 250, q: 0.7, level: 0.5, decay: 0.08, attack: 0.003 },
    trim: [-21.3, -23.9, -25.7, -26.5, -26.2, -25, -23.3, -21.1, -19, -14.2, -10.7, -7.1, -2.7],
  },
  {
    id: 'sine', name: 'Sine',
    length: 2.5, attack: 0.07, release: 0.6, decayTrack: 0,
    mono: true, glide: 0.03,
    partials: [[1, 1, 30]],
    vibrato: { hz: 5.5, cents: 25, start: 0.8, full: 1.4 },
    trim: [-6.8, -6.8, -6.8, -7.6, -10.7, -13, -14.7, -15.9, -15.5, -12.5, -16.3, -19.1, -17.5],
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
    trim: [-14, -15.3, -17.6, -18.3, -18.3, -19.8, -20.1, -19, -14.8, -12.7, -14.6, -13.5, -11.3],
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
    trim: [-9.6, -10.1, -10.1, -9.6, -11.1, -9.9, -10.2, -10.2, -9.3, -10.1, -9.3, -9.1, -8.9],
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
    trim: [-7.8, -7.9, -9.7, -12, -13.8, -14.1, -15.7, -16.8, -15.8, -11.5, -13, -15.5, -11.9],
  },
  {
    id: 'kalimba', name: 'Kalimba',               // thumb-plucked tine on a wooden box
    length: 1.6, attack: 0.003, release: 0.4, decayTrack: 0.5,
    partials: [
      [1, 1, 1.7],
      [2.01, 0.3, 0.6],
      [5.4, 0.5, 0.26],
      [14.2, 0.12, 0.07],
    ],
    noise: { type: 'bandpass', hz: 260, q: 2, level: 1.4, decay: 0.09 },
    bend: { cents: 35, time: 0.025 },
    trim: [-10.8, -10.6, -12.6, -13.9, -14.3, -15.3, -15.8, -14.8, -13.7, -11, -11.9, -11.2, -9.3],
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
    trim: [-9.8, -10.9, -13.3, -15, -16, -17.1, -17.3, -17.6, -16.6, -13.3, -13.4, -13.2, -11.2],
  },
];
