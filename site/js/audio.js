// Owns the AudioContext and deals with iOS: audio may only start from the end
// of a touch, and a context can come back from the background dead.
import { Synth } from './synth.js';

const PENDING_MS = 2000;
const REVIVE_MS = 800;

let ctx = null;
let synth = null;
let pending = new Map(); // finger/key id -> note pressed before audio was running
let waitingSince = 0;    // when we first asked a non-running context to resume
let probe = null;        // clock readings taken when the page came back

function create() {
  // Play even when the ring/silent switch is on silent (iOS 16.4+).
  try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch {}
  const Context = window.AudioContext || window.webkitAudioContext;
  const mine = new Context({ latencyHint: 'interactive' });
  mine.onstatechange = () => { if (ctx === mine) flush(); };
  ctx = mine;
  synth = new Synth(ctx);
  waitingSince = 0;
  probe = null;
}

function flush() {
  if (!ctx || ctx.state !== 'running') return;
  waitingSince = 0;
  const notes = [...pending.values()];
  pending.clear();
  for (const n of notes) {
    if (performance.now() - n.at < PENDING_MS) synth.noteOn(n.inst, n.midi);
  }
}

function clockIsStuck() {
  if (!probe || ctx.state !== 'running') return false;
  if (performance.now() - probe.at < 300) return false;
  const stuck = ctx.currentTime === probe.time;
  probe = null;
  return stuck;
}

// Call on every gesture. Only some events count as a user activation on iOS
// (touchend does, touchstart does not), so asking repeatedly is intended.
export function unlock() {
  const now = performance.now();
  const dead = ctx && ctx.state !== 'running' && waitingSince && now - waitingSince > REVIVE_MS;
  if (dead || (ctx && clockIsStuck())) {
    ctx.close().catch(() => {});
    ctx = null;
  }
  if (!ctx) create();
  if (ctx.state !== 'running') ctx.resume().then(flush, () => {});
}

// As unlock(), for events that do count as an activation.
export function unlockForSure() {
  unlock();
  if (ctx.state !== 'running' && !waitingSince) waitingSince = performance.now();
}

export function play(inst, midi, sourceId) {
  unlock();
  if (ctx.state === 'running') synth.noteOn(inst, midi);
  else pending.set(sourceId, { inst, midi, at: performance.now() });
}

document.addEventListener('visibilitychange', () => {
  if (!ctx) return;
  pending.clear();
  waitingSince = 0;
  if (document.hidden) {
    synth.silence();
    ctx.suspend().catch(() => {});
  } else {
    ctx.resume().then(flush, () => {});
    probe = { at: performance.now(), time: ctx.currentTime };
  }
});
