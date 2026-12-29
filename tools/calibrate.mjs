// Matches perceived loudness across instruments and registers.
//   node tools/calibrate.mjs           report the current mismatch
//   node tools/calibrate.mjs --write   recompute every `trim` in instruments.js
import { readFile, writeFile } from 'node:fs/promises';
import { open, ROOT } from './lib.mjs';

const { browser, url, close } = await open();
const page = await browser.newPage();
await page.goto(`${url}site/icons/icon.svg`);

const rows = await page.evaluate(async () => {
  const { INSTRUMENTS } = await import('/site/js/instruments.js');
  const { playNote, trimDb } = await import('/site/js/synth.js');
  const { analyse, loudness, gainFor } = await import('/tools/loudness.js');
  const SR = 48000;
  const PEAK = 0.2;       // level of the reference: a 1 kHz tone, half a second
  const MAX_PEAK = 0.4;   // never push a single note beyond this
  const ref = Float32Array.from({ length: SR / 2 }, (_, i) => PEAK * Math.sin((2 * Math.PI * 1000 * i) / SR));
  const target = loudness(analyse(ref, SR));

  const out = [];
  for (const inst of INSTRUMENTS) {
    const row = { id: inst.id, trim: [], error: [], peak: [] };
    for (let midi = 36; midi <= 108; midi += 6) {
      const ctx = new OfflineAudioContext(1, SR * (inst.length + 0.1), SR);
      playNote(ctx, ctx.destination, inst, midi, 0);
      const x = (await ctx.startRendering()).getChannelData(0);
      const frames = analyse(x, SR);
      const need = gainFor(frames, target);
      const peak = x.reduce((a, b) => Math.max(a, Math.abs(b)), 0);
      row.error.push(-need);
      row.peak.push(peak);
      if (midi % 12 === 0) {
        row.trim.push(trimDb(inst, midi) + Math.min(need, 20 * Math.log10(MAX_PEAK / peak)));
      }
    }
    out.push(row);
  }
  return out;
});
await close();

const cells = (a, d) => a.map((v) => v.toFixed(d).padStart(6)).join('');
const names = rows[0].error.map((_, i) => (i % 2 ? 'F#' : 'C') + (2 + Math.floor(i / 2)));
console.log('loudness relative to target, dB\n'.padEnd(43) + names.map((n) => n.padStart(6)).join(''));
for (const r of rows) console.log(r.id.padEnd(10), cells(r.error, 1));
console.log('peak level of one note');
for (const r of rows) console.log(r.id.padEnd(10), cells(r.peak, 2));

if (process.argv.includes('--write')) {
  const file = `${ROOT}site/js/instruments.js`;
  let src = await readFile(file, 'utf8');
  for (const r of rows) {
    const re = new RegExp(`(id: '${r.id}'[\\s\\S]*?trim: )\\[[^\\]]*\\]`);
    src = src.replace(re, (_, head) => `${head}[${r.trim.map((v) => +v.toFixed(1)).join(', ')}]`);
  }
  await writeFile(file, src);
  console.log('trim tables written; run again without --write to check');
}
