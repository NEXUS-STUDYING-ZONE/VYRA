/* Audio analysis (no DOM): radix-2 FFT, magnitude spectrum, spectrogram. Used by the SFX workspace views and testable in Node. */
export function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) { let b = n >> 1; for (; j & b; b >>= 1) j ^= b; j ^= b; if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; } }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = -2 * Math.PI / len, wr = Math.cos(ang), wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const a = i + k, b = a + len / 2, tr = re[b] * cr - im[b] * ci, ti = re[b] * ci + im[b] * cr;
        re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti;
        const nr = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = nr;
      }
    }
  }
}
/** Hann-windowed magnitude (0..~1 for a full-scale sine) of pcm[start .. start+size), size a power of two -> Float32Array(size/2) */
export function magnitude(pcm, start, size = 1024) {
  const re = new Float32Array(size), im = new Float32Array(size);
  for (let i = 0; i < size; i++) { const v = pcm[start + i] || 0; re[i] = v * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / (size - 1))); }
  fft(re, im); const out = new Float32Array(size / 2);
  for (let i = 0; i < out.length; i++) out[i] = 4 * Math.hypot(re[i], im[i]) / size;
  return out;
}
/** frames x bins matrix in dB (floor -90). bin k = k * sr / size Hz */
export function spectrogram(pcm, { size = 512, hop = 256, floor = -90 } = {}) {
  const frames = Math.max(1, Math.floor((pcm.length - size) / hop) + 1), bins = size / 2, data = new Float32Array(frames * bins);
  for (let f = 0; f < frames; f++) { const m = magnitude(pcm, f * hop, size); for (let b = 0; b < bins; b++) data[f * bins + b] = Math.max(floor, 20 * Math.log10(m[b] + 1e-9)); }
  return { frames, bins, size, hop, data, floor };
}
