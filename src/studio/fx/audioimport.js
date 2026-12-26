/* Import an audio file as a sample asset stored in the project: decoded, mixed to mono, resampled to <= 22.05 kHz, max 10 s, 16-bit PCM base64.
   Browser only (decodeAudioData). Decoding back to Float32 is pure (pcmFromAsset) and used by the SFX renderer. */
export const MAX_SECONDS = 10, MAX_RATE = 22050;

export async function fileToAudioAsset(file, ctx) {
  let buf; try { buf = await ctx.decodeAudioData(await file.arrayBuffer()); } catch (_) { throw new Error('This browser cannot decode that audio file (try WAV, MP3, OGG or M4A)'); }
  const rate = Math.min(MAX_RATE, buf.sampleRate), len = Math.min(Math.round(buf.duration * rate), MAX_SECONDS * rate);
  const off = new OfflineAudioContext(1, Math.max(1, len), rate), src = off.createBufferSource(), mix = off.createGain();
  src.buffer = buf; mix.gain.value = 1 / Math.max(1, Math.sqrt(buf.numberOfChannels)); src.connect(mix).connect(off.destination); src.start();
  const pcm = (await off.startRendering()).getChannelData(0), i16 = new Int16Array(pcm.length);
  let peak = 0; for (const v of pcm) peak = Math.max(peak, Math.abs(v)); const g = peak > 1 ? 1 / peak : 1;
  for (let i = 0; i < pcm.length; i++) i16[i] = Math.round(Math.max(-1, Math.min(1, pcm[i] * g)) * 32767);
  let bin = ''; const u8 = new Uint8Array(i16.buffer); for (let i = 0; i < u8.length; i += 0x8000) bin += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
  return { name: file.name.replace(/\.[^.]+$/, ''), rate, seconds: +(pcm.length / rate).toFixed(2), pcm16: btoa(bin), truncated: buf.duration > MAX_SECONDS };
}
export function pcmFromAsset(a) {
  const bin = atob(a.pcm16), n = bin.length >> 1, out = new Float32Array(n);
  for (let i = 0; i < n; i++) { let v = bin.charCodeAt(i * 2) | (bin.charCodeAt(i * 2 + 1) << 8); if (v > 32767) v -= 65536; out[i] = v / 32767; }
  return { pcm: out, rate: a.rate };
}
