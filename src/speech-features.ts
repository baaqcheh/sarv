/**
 * Audio features and transcript decoding for Shenava Koochik v1.0
 * (Apache-2.0), the Persian speech model Dast runs on the user's computer.
 *
 * The model card warns that small differences in the feature pipeline change
 * transcripts, so this follows its preprocessor.json exactly: 16 kHz mono,
 * pre-emphasis 0.97, reflect padding of 256 samples, a 400-sample
 * non-periodic Hann window inside a 512-point FFT, 160-sample hop, power
 * spectrum, 80 Slaney mel filters, natural log with a small guard, no
 * normalisation, padded with zeros to a fixed window of 2005 frames.
 */
export const SAMPLE_RATE = 16000;
const N_FFT = 512;
const WIN = 400;
const HOP = 160;
const MELS = 80;
const BINS = N_FFT / 2 + 1;
export const FRAMES = 2005;
const PREEMPHASIS = 0.97;
const LOG_GUARD = 5.960464477539063e-8;
/** Audio the model hears in one window: (FRAMES - 1) hops. */
export const WINDOW_SAMPLES = (FRAMES - 1) * HOP;

// torch.hann_window(400, periodic=False), centred in the 512-point frame.
const window = new Float32Array(N_FFT);
for (let i = 0; i < WIN; i++)
  window[(N_FFT - WIN) / 2 + i] =
    0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (WIN - 1));

// Radix-2 FFT tables for 512 points.
const cos = new Float32Array(N_FFT / 2);
const sin = new Float32Array(N_FFT / 2);
for (let i = 0; i < N_FFT / 2; i++) {
  cos[i] = Math.cos((2 * Math.PI * i) / N_FFT);
  sin[i] = Math.sin((2 * Math.PI * i) / N_FFT);
}
const reversed = new Uint16Array(N_FFT);
for (let i = 0, bits = Math.log2(N_FFT); i < N_FFT; i++) {
  let r = 0;
  for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b);
  reversed[i] = r;
}
function powerSpectrum(frame: Float32Array, out: Float32Array) {
  const re = new Float64Array(N_FFT);
  const im = new Float64Array(N_FFT);
  for (let i = 0; i < N_FFT; i++) re[reversed[i]] = frame[i];
  for (let size = 2; size <= N_FFT; size *= 2) {
    const half = size / 2,
      step = N_FFT / size;
    for (let start = 0; start < N_FFT; start += size)
      for (let k = 0; k < half; k++) {
        const c = cos[k * step],
          s = -sin[k * step];
        const a = start + k,
          b = a + half;
        const tr = re[b] * c - im[b] * s;
        const ti = re[b] * s + im[b] * c;
        re[b] = re[a] - tr;
        im[b] = im[a] - ti;
        re[a] += tr;
        im[a] += ti;
      }
  }
  for (let k = 0; k < BINS; k++) out[k] = re[k] * re[k] + im[k] * im[k];
}

/**
 * Log-mel features for up to one window of audio, as the model's
 * `processed_signal` ([80, 2005], mel-major) and `processed_signal_length`.
 */
export function logMel(
  audio: Float32Array,
  filters: Float32Array /* 80 × 257, row-major */,
): { features: Float32Array; frames: number } {
  const n = Math.min(audio.length, WINDOW_SAMPLES);
  const emphasized = new Float32Array(n);
  for (let i = 0; i < n; i++)
    emphasized[i] = i ? audio[i] - PREEMPHASIS * audio[i - 1] : audio[0];
  const pad = N_FFT / 2;
  const padded = new Float32Array(n + 2 * pad);
  padded.set(emphasized, pad);
  // Reflect padding, as torch.stft(center=True, pad_mode="reflect").
  for (let i = 0; i < pad; i++) {
    padded[pad - 1 - i] = emphasized[Math.min(i + 1, n - 1)] ?? 0;
    padded[pad + n + i] = emphasized[Math.max(n - 2 - i, 0)] ?? 0;
  }
  const frames = Math.max(1, Math.min(FRAMES, Math.floor(n / HOP) + 1));
  const features = new Float32Array(MELS * FRAMES); // zeros pad the rest
  const frame = new Float32Array(N_FFT);
  const power = new Float32Array(BINS);
  for (let t = 0; t < frames; t++) {
    const start = t * HOP;
    for (let i = 0; i < N_FFT; i++)
      frame[i] = (padded[start + i] ?? 0) * window[i];
    powerSpectrum(frame, power);
    for (let m = 0; m < MELS; m++) {
      let sum = 0;
      const row = m * BINS;
      for (let k = 0; k < BINS; k++) sum += filters[row + k] * power[k];
      features[m * FRAMES + t] = Math.log(sum + LOG_GUARD);
    }
  }
  return { features, frames };
}

/** IEEE half-precision bits, for the model's float16 inputs. */
export function toHalf(values: Float32Array): Uint16Array {
  const out = new Uint16Array(values.length);
  const f = new Float32Array(1);
  const u = new Uint32Array(f.buffer);
  for (let i = 0; i < values.length; i++) {
    f[0] = values[i];
    const x = u[0];
    const sign = (x >>> 16) & 0x8000;
    let exp = ((x >>> 23) & 0xff) - 127 + 15;
    let mant = x & 0x7fffff;
    if (exp <= 0) {
      if (exp < -10) out[i] = sign;
      else {
        mant = (mant | 0x800000) >> (1 - exp);
        out[i] = sign | ((mant + 0x1000) >> 13);
      }
    } else if (exp >= 31) out[i] = sign | 0x7c00;
    else out[i] = sign | (exp << 10) | ((mant + 0x1000) >> 13);
  }
  return out;
}
export function fromHalf(h: number): number {
  const sign = h & 0x8000 ? -1 : 1;
  const exp = (h >> 10) & 0x1f;
  const mant = h & 0x3ff;
  if (exp === 0) return sign * 2 ** -14 * (mant / 1024);
  if (exp === 31) return mant ? NaN : sign * Infinity;
  return sign * 2 ** (exp - 15) * (1 + mant / 1024);
}

/** Greedy CTC: best token per step, drop blanks, repeats and specials. */
export function ctcDecode(
  logits: ArrayLike<number> /* steps × vocab, float16 bits or floats */,
  steps: number,
  vocab: number,
  tokens: string[],
  blank: number,
  half = true,
): string {
  let previous = -1;
  const pieces: string[] = [];
  for (let t = 0; t < steps; t++) {
    let best = 0,
      bestValue = -Infinity;
    for (let v = 0; v < vocab; v++) {
      const raw = logits[t * vocab + v];
      const value = half ? fromHalf(raw) : raw;
      if (value > bestValue) [best, bestValue] = [v, value];
    }
    if (best !== previous && best !== blank) {
      const piece = tokens[best] ?? "";
      if (!/^<.*>$/.test(piece)) pieces.push(piece);
    }
    previous = best;
  }
  return pieces.join("").replace(/▁/g, " ").replace(/\s+/g, " ").trim();
}
