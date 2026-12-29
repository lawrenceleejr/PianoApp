import { INSTRUMENTS } from './instruments.js';
import { play, unlock, unlockForSure } from './audio.js';

const $ = (id) => document.getElementById(id);

// ---------------------------------------------------------------- state

const STORE = 'mini-synth';
const MIN_OCTAVE = 2;
const MAX_OCTAVE = 6;
const TOP_NOTE = 108; // C8
// Width of a row in octaves -> semitones to its last key, and to the start of the row
// above. Every row starts on a C, so 1½-octave rows overlap by half an octave.
const SPAN = { 1: 12, 1.5: 17, 2: 24 };
const STEP = { 1: 12, 1.5: 12, 2: 24 };
const ROWS = [1, 2, 3];

const state = { sound: 0, octave: 4, range: 1.5, rows: 2 };

const topKey = () => (state.rows - 1) * STEP[state.range] + SPAN[state.range];
const maxOctave = () => Math.min(MAX_OCTAVE, Math.floor((TOP_NOTE - topKey()) / 12) - 1);

function load() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORE)) || {};
    const sound = INSTRUMENTS.findIndex((i) => i.id === saved.sound);
    if (sound >= 0) state.sound = sound;
    if (Number.isInteger(saved.octave) && saved.octave >= MIN_OCTAVE && saved.octave <= MAX_OCTAVE) {
      state.octave = saved.octave;
    }
    if (Object.hasOwn(SPAN, saved.range)) state.range = Number(saved.range);
    if (ROWS.includes(saved.rows)) state.rows = saved.rows;
  } catch {}
  state.octave = Math.min(state.octave, maxOctave());
}

function save() {
  try {
    localStorage.setItem(STORE, JSON.stringify({ ...state, sound: INSTRUMENTS[state.sound].id }));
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

const ROW_GAP = 8; // px, as in style.css

const keysEl = $('keys');
let rows = []; // lowest first: { whites: [key], blacks: [key] }
let keys = []; // all keys: { el, label, semitone (above the lowest key), x, w }

const midiOf = (key) => 12 * (state.octave + 1) + key.semitone;
const noteName = (semitone) => NAMES[semitone % 12] + (state.octave + Math.floor(semitone / 12));

function buildRow(start) {
  const row = { whites: [], blacks: [], el: document.createElement('div') };
  row.el.className = 'row';
  const count = SPAN[state.range] + 1;
  const whiteCount = [...Array(count).keys()].filter((i) => !(i % 12 in BLACK)).length;
  for (let i = 0; i < count; i++) {
    const black = i % 12 in BLACK;
    const w = (black ? BLACK_WIDTH : 1) / whiteCount;
    const x = row.whites.length / whiteCount + (black ? BLACK[i % 12] / whiteCount - w / 2 : 0);
    const el = document.createElement('div');
    el.className = `key ${black ? 'black' : 'white'}`;
    el.style.left = `${x * 100}%`;
    el.style.width = `${w * 100}%`;
    if (black) el.style.height = `${BLACK_HEIGHT * 100}%`;
    const label = document.createElement('span');
    el.append(label);
    (black ? row.blacks : row.whites).push({ el, label, semitone: start + i, x, w });
  }
  // White keys first, so the black ones are painted on top.
  row.el.append(...row.whites.map((k) => k.el), ...row.blacks.map((k) => k.el));
  return row;
}

function buildKeys() {
  rows = Array.from({ length: state.rows }, (_, i) => buildRow(i * STEP[state.range]));
  keys = rows.flatMap((r) => [...r.whites, ...r.blacks]);
  keysEl.replaceChildren(...rows.map((r) => r.el).reverse()); // high notes on top
  $('app').dataset.rows = state.rows;
  HINTS.forEach((text, semitone) => {
    const key = keyForSemitone(semitone);
    if (!key) return;
    const hint = document.createElement('span');
    hint.className = 'hint';
    hint.textContent = text;
    key.el.prepend(hint);
  });
  held.clear();
  last.clear();
}

// Computer keys start on the lowest row and carry on into the next one.
const keyForSemitone = (semitone) => keys.find((k) => k.semitone === semitone);

function render() {
  const { sound, octave, range, rows: rowCount } = state;
  soundMenu.show(sound);
  rangeMenu.show(range);
  rowsMenu.show(rowCount);
  $('span').textContent = `${noteName(0)}–${noteName(topKey())}`;
  $('octave-down').disabled = octave <= MIN_OCTAVE;
  $('octave-up').disabled = octave >= maxOctave();
  for (const k of keys) if (k.semitone % 12 === 0) k.label.textContent = noteName(k.semitone);
}

// -------------------------------------------------------------- playing

// Finger, mouse or computer key -> the piano key it is on (null = none).
// Keys rather than notes, so shifting the octave under a resting finger is silent.
const held = new Map();

function hold(id, key) {
  if (held.get(id) === key) return;
  held.set(id, key);
  if (key) play(INSTRUMENTS[state.sound], midiOf(key), id);
  showHeld();
}

function release(id) {
  if (held.delete(id)) showHeld();
}

function showHeld() {
  const down = new Set(held.values());
  for (const k of keys) k.el.classList.toggle('down', down.has(k));
}

function keyAt(clientX, clientY, box) {
  const x = (clientX - box.left) / box.width;
  const y = clientY - box.top;
  if (x < 0 || x >= 1 || y < 0 || y > box.height) return null;
  // The gap below a row counts as part of its white keys.
  const pitch = (box.height + ROW_GAP) / rows.length;
  const fromTop = Math.min(Math.floor(y / pitch), rows.length - 1);
  const { whites, blacks } = rows[rows.length - 1 - fromTop];
  if (y - fromTop * pitch < BLACK_HEIGHT * (pitch - ROW_GAP)) {
    const black = blacks.find((k) => x >= k.x && x < k.x + k.w);
    if (black) return black;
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
  const stepX = box.width / rows[0].whites.length / 3;
  const stepY = box.height / rows.length / 4;
  const steps = Math.ceil(Math.max(1, Math.abs(dx) / stepX, Math.abs(dy) / stepY));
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

function shiftOctave(by) {
  const octave = Math.min(maxOctave(), Math.max(MIN_OCTAVE, state.octave + by));
  if (octave === state.octave) return;
  state.octave = octave;
  changed();
}
function setLayout(layout) {
  Object.assign(state, layout);
  state.octave = Math.min(state.octave, maxOctave());
  buildKeys();
  changed();
}
function changed() {
  render();
  save();
}

// options: [[value, text]]
function menu(id, options, onChange) {
  const [text, select] = $(id).children;
  select.append(...options.map(([value, label]) => new Option(label, value)));
  let byPointer = false;
  select.addEventListener('pointerdown', () => { byPointer = true; });
  select.addEventListener('keydown', () => { byPointer = false; });
  select.addEventListener('change', () => {
    onChange(Number(select.value));
    if (byPointer) select.blur(); // hand the computer keyboard back to the piano
  });
  return {
    show(value) {
      select.value = value;
      text.textContent = select.selectedOptions[0].text;
    },
  };
}
const soundMenu = menu('sound', INSTRUMENTS.map((inst, i) => [i, inst.name]),
  (sound) => { state.sound = sound; changed(); });
const rangeMenu = menu('range', [[1, '1 oct'], [1.5, '1½ oct'], [2, '2 oct']], (range) => setLayout({ range }));
const rowsMenu = menu('rows', ROWS.map((n) => [n, n === 1 ? '1 row' : `${n} rows`]), (n) => setLayout({ rows: n }));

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

onPress($('octave-down'), () => shiftOctave(-1));
onPress($('octave-up'), () => shiftOctave(1));

addEventListener('keydown', (e) => {
  if (e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
  const semitone = CODES.indexOf(e.code);
  if (semitone < 0 && e.code !== 'KeyZ' && e.code !== 'KeyX') return;
  e.preventDefault(); // ' opens quick find in Firefox; letters would pick from a focused menu
  if (e.code === 'KeyZ') return shiftOctave(-1);
  if (e.code === 'KeyX') return shiftOctave(1);
  const key = keyForSemitone(semitone);
  if (key) hold(e.code, key);
});
addEventListener('keyup', (e) => release(e.code));

// ----------------------------------------------------------- browser bits

for (const type of ['pointerdown', 'touchstart']) addEventListener(type, unlock, { capture: true, passive: true });
for (const type of ['pointerup', 'touchend', 'click', 'keydown']) addEventListener(type, unlockForSure, true);

// Behave like an app: no page zoom or scroll, magnifier, text selection or long-press menu.
// (iOS Safari ignores user-scalable=no in a tab, hence the gesture and touchmove handlers;
// `wheel` covers trackpad scrolling and pinching.)
keysEl.addEventListener('touchstart', (e) => e.preventDefault(), { passive: false });
for (const type of ['touchmove', 'gesturestart', 'gesturechange', 'wheel', 'dblclick', 'contextmenu', 'dragstart']) {
  document.addEventListener(type, (e) => { if (e.cancelable) e.preventDefault(); }, { passive: false });
}

load();
buildKeys();
render();
