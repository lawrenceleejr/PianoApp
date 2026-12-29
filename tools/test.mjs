// End-to-end checks in Chromium: `node tools/test.mjs [folder for screenshots]`
import { open } from './lib.mjs';

const shots = process.argv[2];
const { browser, url, close } = await open();
let failed = 0;
const check = (name, ok, detail = '') => {
  if (!ok) failed++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail === '' ? '' : ` (${detail})`}`);
};

// ---------------------------------------------------------------- audio
async function audio() {
  const page = await browser.newPage();
  await page.goto(`${url}site/icons/icon.svg`);
  const r = await page.evaluate(async () => {
    const { INSTRUMENTS } = await import('/site/js/instruments.js');
    const { Synth, playNote } = await import('/site/js/synth.js');
    const SR = 48000;
    const by = (id) => INSTRUMENTS.find((i) => i.id === id);
    const render = async (seconds, build) => {
      const ctx = new OfflineAudioContext(1, SR * seconds, SR);
      build(ctx);
      return (await ctx.startRendering()).getChannelData(0);
    };
    const peak = (x, a = 0, b = x.length / SR) =>
      x.subarray(a * SR, b * SR).reduce((m, v) => Math.max(m, Math.abs(v)), 0);
    // Energy above 6 kHz in 1 ms steps: a click is a broadband spike there.
    const click = async (x, a, b) => {
      const ctx = new OfflineAudioContext(1, x.length, SR);
      const buf = ctx.createBuffer(1, x.length, SR);
      buf.copyToChannel(x, 0);
      const s = ctx.createBufferSource();
      s.buffer = buf;
      let node = s;
      for (let i = 0; i < 3; i++) {
        const f = ctx.createBiquadFilter();
        f.type = 'highpass'; f.frequency.value = 6000;
        node.connect(f); node = f;
      }
      node.connect(ctx.destination);
      s.start();
      return peak((await ctx.startRendering()).getChannelData(0), a, b);
    };
    // Frequency by zero crossings over windows of `w` seconds
    const pitch = (x, a, b, w) => {
      const cents = [];
      for (let t = a; t < b; t += w / 2) {
        const z = [];
        for (let i = Math.round(t * SR); i < (t + w) * SR; i++) {
          if (x[i] <= 0 && x[i + 1] > 0) z.push(i + x[i] / (x[i] - x[i + 1]));
        }
        cents.push(1200 * Math.log2(((z.length - 1) * SR) / (z.at(-1) - z[0]) / 440));
      }
      return Math.max(...cents.map(Math.abs));
    };

    const out = { chord: {}, retrigger: {}, tail: {} };
    for (const inst of INSTRUMENTS) {
      const chord = await render(1, (c) => {
        const s = new Synth(c);
        for (let i = 0; i < 12; i++) s.noteOn(inst, 48 + i * 2, 0.01);
      });
      out.chord[inst.id] = peak(chord);
      const x = await render(inst.length + 0.2, (c) => playNote(c, c.destination, inst, 60, 0));
      out.tail[inst.id] = [peak(x, inst.length - 0.15, inst.length - 0.05), peak(x, inst.length + 0.02)];
      // Click test: retrigger with a silent second note, so only the cut remains.
      const cut = await render(1, (c) => {
        playNote(c, c.destination, inst, 48, 0).damp(0.4);
      });
      out.retrigger[inst.id] = [await click(cut, 0.39, 0.6), peak(cut, 0.3, 0.4), peak(cut, 0.57)];
    }
    const sine = await render(2.5, (c) => playNote(c, c.destination, by('sine'), 69, 0));
    out.vibrato = [[0.1, 0.75], [0.85, 1.05], [1.45, 2.3]].map(([a, b]) => pitch(sine, a, b, 0.03));

    const chopped = await render(1, (c) => playNote(c, c.destination, by('sine'), 48, 0));
    chopped.fill(0, Math.round(0.4 * SR) + 40);
    out.control = await click(chopped, 0.39, 0.6);

    out.voices = await (async () => {
      const ctx = new OfflineAudioContext(1, SR, SR);
      const s = new Synth(ctx);
      for (let i = 0; i < 40; i++) s.noteOn(by('vibes'), 36 + i, 0.01 + i * 0.005);
      return s.voices.length;
    })();
    return out;
  });
  for (const [id, p] of Object.entries(r.chord)) check(`12-note chord stays below full scale: ${id}`, p < 0.98, p.toFixed(2));
  for (const [id, [click, before, after]] of Object.entries(r.retrigger)) {
    check(`cutting a note is click-free: ${id}`, click < 0.002 && after < 0.001 && before > 0.001,
      `hf ${click.toFixed(5)}, level before ${before.toFixed(3)}`);
  }
  check('control: an abrupt cut is detected as a click', r.control > 0.02, r.control.toFixed(3));
  for (const [id, [, after]] of Object.entries(r.tail)) check(`silent after its length: ${id}`, after === 0);
  const [none, some, full] = r.vibrato;
  check('sine vibrato absent, fading in, full', none < 1.5 && some > 1.5 && some < 15 && full > 20 && full < 27,
    r.vibrato.map((v) => `±${v.toFixed(1)}c`).join(' '));
  check('voice cap', r.voices === 16, r.voices);
}

// ------------------------------------------------------------------- UI
// Every started oscillator set is counted by wrapping Synth.noteOn.
const spy = async (page) => {
  await page.goto(`${url}site/`);
  await page.evaluate(async () => {
    const { Synth } = await import('/site/js/synth.js');
    window.notes = [];
    const original = Synth.prototype.noteOn;
    Synth.prototype.noteOn = function (inst, midi) { window.notes.push([inst.id, midi]); original.call(this, inst, midi); };
  });
};
const notes = async (page) => { await page.waitForTimeout(150); return page.evaluate(() => window.notes.splice(0).map((n) => n[1])); };
const text = (page, id) => page.textContent(`#${id}`);

async function desktop() {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('requestfailed', (q) => errors.push(q.url()));
  await spy(page);
  check('default range', await text(page, 'span') === 'C4–F5' && await page.locator('.white').count() === 11);
  const seen = [];
  for (let i = 0; i < 9; i++) { seen.push(await text(page, 'sound-name')); await page.click('#sound'); }
  check('sound order and wrap', seen.join() ===
    'Electric piano,Felt piano,Sine,Music box,Marimba,Vibraphone,Kalimba,Celesta,Electric piano');
  for (const c of 'awsedftgyhujkolp') await page.keyboard.press(c);
  check('computer keys', String(await notes(page)) === String([...Array(16).keys()].map((i) => 60 + i)));
  await page.keyboard.down('a'); await page.keyboard.down('a'); await page.keyboard.up('a');
  check('key repeat ignored', String(await notes(page)) === '60');
  for (let i = 0; i < 5; i++) await page.keyboard.press('z');
  check('octave lower limit', await text(page, 'span') === 'C2–F3' && await page.isDisabled('#octave-down'));
  for (let i = 0; i < 6; i++) await page.keyboard.press('x');
  check('octave upper limit', await text(page, 'span') === 'C6–F7' && await page.isDisabled('#octave-up'));
  await page.click('[data-range="2"]');
  check('2 octaves', await text(page, 'span') === 'C6–C8' && await page.locator('.white').count() === 15);
  await page.reload();
  check('settings remembered', await text(page, 'span') === 'C6–C8' && await text(page, 'sound-name') === 'Felt piano');
  await page.click('[data-range="1"]');
  check('1 octave', await text(page, 'span') === 'C6–C7' && await page.locator('.white').count() === 8);
  await page.click('[data-range="1.5"]');
  for (let i = 0; i < 2; i++) await page.click('#octave-down');
  await spy(page);
  const box = await page.locator('#keys').boundingBox();
  const y = box.y + box.height * 0.9;
  await page.mouse.move(box.x + 5, y);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width - 5, y); // one jump across the whole keyboard
  check('fast glissando plays every white key', String(await notes(page)) === '60,62,64,65,67,69,71,72,74,76,77');
  if (shots) await page.screenshot({ path: `${shots}/desktop.png` });
  await page.mouse.up();
  check('nothing stays pressed', await page.locator('.down').count() === 0);
  await page.evaluate(() => localStorage.setItem('mini-synth', '{"sound":"x","octave":99,"range":"toString"}'));
  await page.reload();
  check('bad saved settings ignored', await text(page, 'span') === 'C4–F5');
  check('no page errors', errors.length === 0, errors.join('; '));

  const blocked = await browser.newPage();
  await blocked.addInitScript(() => Object.defineProperty(window, 'localStorage', { get() { throw new Error('denied'); } }));
  await blocked.goto(`${url}site/`);
  await blocked.click('#sound');
  check('works without localStorage', await text(blocked, 'sound-name') === 'Felt piano');
}

async function touch(name, width, height) {
  const context = await browser.newContext({ viewport: { width, height }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
  const page = await context.newPage();
  await spy(page);
  const cdp = await context.newCDPSession(page);
  const send = (type, points) => cdp.send('Input.dispatchTouchEvent',
    { type, touchPoints: points.map(([x, y, id]) => ({ x, y, id })) });
  const box = await page.locator('#keys').boundingBox();
  const at = (white, id, row = 0.85) => [box.x + ((white + 0.5) * box.width) / 11, box.y + box.height * row, id];
  await send('touchStart', [at(0, 0)]);
  await send('touchEnd', []);
  check(`${name}: first tap sounds`, String(await notes(page)) === '60');
  await send('touchStart', [at(0, 0)]);
  await send('touchStart', [at(0, 0), at(2, 1)]);
  await send('touchStart', [at(0, 0), at(2, 1), at(4, 2)]);
  check(`${name}: chord`, String(await notes(page)) === '60,64,67');
  await send('touchMove', [at(1, 0), at(2, 1), at(5, 2)]);
  check(`${name}: two fingers slide independently`, String((await notes(page)).sort()) === '62,69');
  if (shots) await page.screenshot({ path: `${shots}/${name}.png` });
  const up = await page.locator('#octave-up').boundingBox();
  await send('touchStart', [at(1, 0), at(2, 1), at(5, 2), [up.x + 20, up.y + 20, 3]]);
  check(`${name}: octave button works while keys are held, silently`,
    await text(page, 'span') === 'C5–F6' && (await notes(page)).length === 0);
  await send('touchEnd', []);
  check(`${name}: all released`, await page.locator('.down').count() === 0);
  const fits = await page.evaluate(() => {
    const inside = [...document.querySelectorAll('button, #keys, #span')].every((el) => {
      const r = el.getBoundingClientRect();
      return r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight;
    });
    const boxes = [...document.querySelectorAll('#sound, #octave, #range, #keys')].map((e) => e.getBoundingClientRect());
    const clash = boxes.some((a, i) => boxes.some((b, j) => i < j &&
      a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1));
    return inside && !clash && document.documentElement.scrollWidth <= innerWidth;
  });
  check(`${name}: layout fits`, fits, `keys ${Math.round(box.width)}×${Math.round(box.height)}`);
  await context.close();
}

await Promise.all([
  audio(), desktop(),
  touch('portrait', 390, 664), touch('portrait-homescreen', 390, 797), touch('portrait-small', 320, 454),
  touch('landscape', 750, 342), touch('landscape-small', 568, 232), touch('landscape-max', 956, 440),
]);
await close();
console.log(failed ? `${failed} failed` : 'all passed');
process.exitCode = failed ? 1 : 0;
