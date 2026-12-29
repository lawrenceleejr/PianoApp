import { INSTRUMENTS } from './instruments.js';
import { play, unlock, unlockForSure } from './audio.js';

const $ = (id) => document.getElementById(id);

// ---------------------------------------------------------------- state

const STORE = 'mini-synth';
const MIN_OCTAVE = 2;
const MAX_OCTAVE = 6;
const SEMITONES = { 1: 12, 1.5: 17, 2: 24 }; // range in octaves -> distance to the top key

const state = { sound: 0, octave: 4, range: 1.5 };

function load() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORE)) || {};
    const sound = INSTRUMENTS.findIndex((i) => i.id === saved.sound);
    if (sound >= 0) state.sound = sound;
    if (Number.isInteger(saved.octave) && saved.octave >= MIN_OCTAVE && saved.octave <= MAX_OCTAVE) {
      state.octave = saved.octave;
    }
    if (Object.hasOwn(SEMITONES, saved.range)) state.range = Number(saved.range);
  } catch {}
}

function save() {
  try {
    const { octave, range } = state;
    localStorage.setItem(STORE, JSON.stringify({ sound: INSTRUMENTS[state.sound].id, octave, range }));
  } catch {}
}

// ------------------------------------------------------------- keyboard

const NAMES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];
// Centre of each black key relative to the crack between its white neighbours,
// in white-key widths. Real keyboards are spaced like this too.
const BLACK = { 1: -0.1, 3: 0.1, 6: -0.13, 8: 0, 10: 0.13 };
const BLACK_WIDTH = 0.6;
const BLACK_HEIGHT = 0.62;

// Physical key positions, so it works on any layout; labels are for QWERTY.
const CODES = [
  'KeyA', 'KeyW', 'KeyS', 'KeyE', 'KeyD', 'KeyF', 'KeyT', 'KeyG', 'KeyY', 'KeyH', 'KeyU', 'KeyJ',
  'KeyK', 'KeyO', 'KeyL', 'KeyP', 'Semicolon', 'Quote', 'BracketRight',
];
const HINTS = 'A W S E D F T G Y H U J K O L P ; \' ]'.split(' ');

const keysEl = $('keys');
let keys = [];       // { el, label, black, x, w } – index is semitones above the lowest key
let whites = [];     // indices of the white keys, left to right

const midiOf = (index) => 12 * (state.octave + 1) + index;
const noteName = (index) => NAMES[index % 12] + (state.octave + Math.floor(index / 12));

function buildKeys() {
  keys = [];
  whites = [];
  const count = SEMITONES[state.range] + 1;
  for (let i = 0; i < count; i++) if (!(i % 12 in BLACK)) whites.push(i);
  let white = 0;
  for (let i = 0; i < count; i++) {
    const black = i % 12 in BLACK;
    const w = (black ? BLACK_WIDTH : 1) / whites.length;
    const x = black ? (white + BLACK[i % 12]) / whites.length - w / 2 : white++ / whites.length;
    const el = document.createElement('div');
    el.className = `key ${black ? 'black' : 'white'}`;
    el.style.left = `${x * 100}%`;
    el.style.width = `${w * 100}%`;
    if (black) el.style.height = `${BLACK_HEIGHT * 100}%`;
    const hint = document.createElement('span');
    hint.className = 'hint';
    hint.textContent = HINTS[i] || '';
    const label = document.createElement('span');
    el.append(hint, label);
    keys.push({ el, label, black, x, w });
  }
  // White keys first, so the black ones are painted on top.
  keysEl.replaceChildren(...keys.filter((k) => !k.black).map((k) => k.el),
    ...keys.filter((k) => k.black).map((k) => k.el));
  held.clear();
}

function render() {
  const { sound, octave, range } = state;
  const next = INSTRUMENTS[(sound + 1) % INSTRUMENTS.length].name;
  $('sound-name').textContent = INSTRUMENTS[sound].name;
  $('sound-next').textContent = `next: ${next.toLowerCase()}`;
  $('sound').setAttribute('aria-label', `Sound: ${INSTRUMENTS[sound].name}. Change to ${next}`);
  $('span').textContent = `${noteName(0)}–${noteName(keys.length - 1)}`;
  $('octave-down').disabled = octave <= MIN_OCTAVE;
  $('octave-up').disabled = octave >= MAX_OCTAVE;
  for (const b of document.querySelectorAll('[data-range]')) {
    b.setAttribute('aria-pressed', String(Number(b.dataset.range) === range));
  }
  keys.forEach((k, i) => { if (i % 12 === 0) k.label.textContent = noteName(i); });
}

// -------------------------------------------------------------- playing

// Finger, mouse or computer key -> index of the key it is on (null = none).
// Indices rather than notes, so shifting the octave under a resting finger is silent.
const held = new Map();

function hold(id, index) {
  if (held.get(id) === index) return;
  held.set(id, index);
  if (index !== null) play(INSTRUMENTS[state.sound], midiOf(index), id);
  showHeld();
}

function release(id) {
  if (held.delete(id)) showHeld();
}

function showHeld() {
  const down = new Set(held.values());
  keys.forEach((k, i) => k.el.classList.toggle('down', down.has(i)));
}

function keyAt(clientX, clientY, box) {
  const x = (clientX - box.left) / box.width;
  const y = (clientY - box.top) / box.height;
  if (x < 0 || x >= 1 || y < 0 || y > 1) return null;
  if (y < BLACK_HEIGHT) {
    const i = keys.findIndex((k) => k.black && x >= k.x && x < k.x + k.w);
    if (i >= 0) return i;
  }
  return whites[Math.floor(x * whites.length)];
}

const last = new Map(); // pointerId -> last position, to fill in fast slides

keysEl.addEventListener('pointerdown', (e) => {
  if (e.pointerType === 'mouse' && e.button !== 0) return;
  last.set(e.pointerId, { x: e.clientX, y: e.clientY });
  hold(e.pointerId, keyAt(e.clientX, e.clientY, keysEl.getBoundingClientRect()));
});

addEventListener('pointermove', (e) => {
  if (!held.has(e.pointerId)) return;
  if (e.pointerType === 'mouse' && !(e.buttons & 1)) return liftPointer(e);
  const from = last.get(e.pointerId);
  const box = keysEl.getBoundingClientRect();
  const dx = e.clientX - from.x;
  const dy = e.clientY - from.y;
  // A quick swipe can jump several keys between two events: walk the line.
  const steps = Math.max(1, Math.ceil(Math.abs(dx) / (box.width / whites.length / 3)));
  for (let s = 1; s <= steps; s++) {
    hold(e.pointerId, keyAt(from.x + (dx * s) / steps, from.y + (dy * s) / steps, box));
  }
  last.set(e.pointerId, { x: e.clientX, y: e.clientY });
});

function liftPointer(e) {
  last.delete(e.pointerId);
  release(e.pointerId);
}
addEventListener('pointerup', liftPointer);
addEventListener('pointercancel', liftPointer);

function releaseAll() {
  held.clear();
  last.clear();
  showHeld();
}
addEventListener('blur', releaseAll);
document.addEventListener('visibilitychange', () => { if (document.hidden) releaseAll(); });

// ------------------------------------------------------------- controls

function nextSound() {
  state.sound = (state.sound + 1) % INSTRUMENTS.length;
  changed();
}
function shiftOctave(by) {
  const octave = Math.min(MAX_OCTAVE, Math.max(MIN_OCTAVE, state.octave + by));
  if (octave === state.octave) return;
  state.octave = octave;
  changed();
}
function setRange(range) {
  if (range === state.range) return;
  state.range = range;
  buildKeys();
  changed();
}
function changed() {
  render();
  save();
}

// iOS sends no click while another finger is on the keyboard, so act on
// pointerdown and keep click for keyboards and VoiceOver.
let pressedByPointer = false;
function onPress(el, action) {
  el.addEventListener('pointerdown', (e) => {
    if (el.disabled || (e.pointerType === 'mouse' && e.button !== 0)) return;
    pressedByPointer = true;
    action();
  });
  el.addEventListener('click', () => {
    if (!pressedByPointer) action();
    pressedByPointer = false;
  });
}
addEventListener('pointerup', () => setTimeout(() => { pressedByPointer = false; }, 400), true);
addEventListener('keydown', () => { pressedByPointer = false; }, true);

onPress($('sound'), nextSound);
onPress($('octave-down'), () => shiftOctave(-1));
onPress($('octave-up'), () => shiftOctave(1));
for (const b of document.querySelectorAll('[data-range]')) {
  onPress(b, () => setRange(Number(b.dataset.range)));
}

addEventListener('keydown', (e) => {
  if (e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.code === 'KeyZ') return shiftOctave(-1);
  if (e.code === 'KeyX') return shiftOctave(1);
  const index = CODES.indexOf(e.code);
  if (index < 0) return;
  e.preventDefault(); // ' opens quick find in Firefox
  if (index < keys.length) hold(e.code, index);
});
addEventListener('keyup', (e) => release(e.code));

// ----------------------------------------------------------- browser bits

for (const type of ['pointerdown', 'touchstart']) addEventListener(type, unlock, { capture: true, passive: true });
for (const type of ['pointerup', 'touchend', 'click', 'keydown']) addEventListener(type, unlockForSure, true);

// No magnifier, text selection, pinch zoom or long-press menu on an instrument.
keysEl.addEventListener('touchstart', (e) => e.preventDefault(), { passive: false });
for (const type of ['gesturestart', 'contextmenu', 'dragstart']) {
  document.addEventListener(type, (e) => e.preventDefault());
}

load();
buildKeys();
render();
