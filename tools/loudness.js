// Perceived loudness of a recorded note, in sones (approximate).
// Spectrum -> ISO 226 70-phon weighting -> ERB bands -> compression -> sum,
// then integrated over time after Glasberg & Moore (2002). Runs in the browser.

const FULL_SCALE_DB = 88; // assumed sound level of a full-scale sine

// ISO 226:2003 – frequency, exponent, transfer level, hearing threshold
const ISO = [
  [20, .532, -31.6, 78.5], [25, .506, -27.2, 68.7], [31.5, .480, -23, 59.5], [40, .455, -19.1, 51.1],
  [50, .432, -15.9, 44], [63, .409, -13, 37.5], [80, .387, -10.3, 31.5], [100, .367, -8.1, 26.5],
  [125, .349, -6.2, 22.1], [160, .330, -4.5, 17.9], [200, .315, -3.1, 14.4], [250, .301, -2, 11.4],
  [315, .288, -1.1, 8.6], [400, .276, -.4, 6.2], [500, .267, 0, 4.4], [630, .259, .3, 3],
  [800, .253, .5, 2.2], [1000, .250, 0, 2.4], [1250, .246, -2.7, 3.5], [1600, .244, -4.1, 1.7],
  [2000, .243, -1, -1.3], [2500, .243, 1.7, -4.2], [3150, .243, 2.5, -6], [4000, .242, 1.2, -5.4],
  [5000, .242, -2.1, -1.5], [6300, .245, -7.1, 6], [8000, .254, -11.2, 12.6], [10000, .271, -10.7, 13.9],
  [12500, .301, -3.1, 12.3],
];
const contour = ISO.map(([f, a, lu, tf]) => {
  const af = 4.47e-3 * (10 ** (0.025 * 70) - 1.15) + (0.4 * 10 ** ((tf + lu) / 10 - 9)) ** a;
  return [Math.log(f), (10 / a) * Math.log10(af) - lu + 94 - 70];
});
export function weightDb(f) { // dB a tone at f must be raised to match 1 kHz
  const x = Math.log(f);
  if (x <= contour[0][0]) return contour[0][1];
  for (let i = 1; i < contour.length; i++) {
    const [x1, y1] = contour[i];
    const [x0, y0] = contour[i - 1];
    if (x <= x1) return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0);
  }
  return contour.at(-1)[1] + 20 * (x - contour.at(-1)[0]);
}
const erb = (f) => 21.4 * Math.log10(1 + 0.00437 * f);

const N = 4096;
function powerSpectrum(re) {
  const im = new Float64Array(N);
  for (let i = 1, j = 0; i < N; i++) {
    let bit = N >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) [re[i], re[j]] = [re[j], re[i]];
  }
  for (let len = 2; len <= N; len <<= 1) {
    for (let k = 0; k < len / 2; k++) {
      const c = Math.cos((2 * Math.PI * k) / len);
      const s = -Math.sin((2 * Math.PI * k) / len);
      for (let i = k; i < N; i += len) {
        const j = i + len / 2;
        const xr = re[j] * c - im[j] * s;
        const xi = re[j] * s + im[j] * c;
        re[j] = re[i] - xr; im[j] = im[i] - xi;
        re[i] += xr; im[i] += xi;
      }
    }
  }
  return re.subarray(0, N / 2).map((r, i) => r * r + im[i] * im[i]);
}

const BANDS = 80; // half-ERB steps
export function analyse(x, sampleRate) {
  const hop = Math.round(sampleRate / 100);
  const win = Float64Array.from({ length: N }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N));
  const norm = 1 / (N / 4) ** 2 / 1.5; // full-scale sine -> total power 1
  const bins = Array.from({ length: N / 2 }, (_, k) => {
    const f = (k * sampleRate) / N;
    return f < 25 || f > 16000 ? null : { e: erb(f), w: norm * 10 ** ((FULL_SCALE_DB - weightDb(f)) / 10) };
  });
  const frames = [];
  for (let at = -N / 2; at < x.length; at += hop) {
    const seg = new Float64Array(N);
    for (let i = 0; i < N; i++) seg[i] = (x[at + i] || 0) * win[i];
    const p = powerSpectrum(seg);
    const bands = new Float64Array(BANDS);
    bins.forEach((b, k) => {
      if (!b || p[k] * b.w < 1e-3) return;
      for (let j = Math.max(0, Math.floor((b.e - 2) * 2)); j < Math.min(BANDS, (b.e + 6) * 2); j++) {
        const d = j / 2 - b.e; // steep below, shallow above: upward spread of masking
        bands[j] += p[k] * b.w * 10 ** (-(d < 0 ? -d * 27 : d * 12) / 10);
      }
    });
    frames.push(bands);
  }
  return frames;
}

export function loudness(frames, gainDb = 0) {
  const g = 10 ** (gainDb / 10);
  let long = 0;
  let peak = 0;
  for (const bands of frames) {
    let sum = 0;
    for (const e of bands) sum += (e * g + 1) ** 0.25 - 1;
    long += (sum - long) * (sum > long ? 0.095 : 0.005); // 100 ms up, 2 s down, 10 ms steps
    peak = Math.max(peak, long);
  }
  return peak;
}

export function gainFor(frames, target) {
  let lo = -60;
  let hi = 60;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    if (loudness(frames, mid) < target) lo = mid; else hi = mid;
  }
  return lo;
}
