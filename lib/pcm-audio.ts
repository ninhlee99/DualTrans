/**
 * Pure PCM 16-bit little-endian conversion, linear resampling, RMS metering,
 * byte-alignment, stereo channel mixing, and base64 codecs for Gemini Live API
 * (16kHz input / 24kHz output).
 */

export function float32ToInt16Pcm(float32: Float32Array): Int16Array {
  const pcm = new Int16Array(float32.length);
  for (let i = 0; i < float32.length; i++) {
    const sample = Math.max(-1, Math.min(1, float32[i]));
    pcm[i] = sample < 0 ? Math.round(sample * 0x8000) : Math.round(sample * 0x7fff);
  }
  return pcm;
}

export function int16PcmToFloat32(int16: Int16Array): Float32Array {
  const out = new Float32Array(int16.length);
  for (let i = 0; i < int16.length; i++) {
    out[i] = int16[i] / 0x8000;
  }
  return out;
}

/**
 * Mixes a mono Float32 PCM array into isolated Left and Right stereo channels.
 * Guarantees true 2-channel hardware stereo separation across all browsers (including iOS Safari & Bluetooth A2DP).
 */
export function mixMonoToStereoChannels(
  mono: Float32Array,
  leftGain: number,
  rightGain: number
): { left: Float32Array; right: Float32Array } {
  const left = new Float32Array(mono.length);
  const right = new Float32Array(mono.length);
  if (leftGain !== 0) {
    for (let i = 0; i < mono.length; i++) {
      left[i] = mono[i] * leftGain;
    }
  }
  if (rightGain !== 0) {
    for (let i = 0; i < mono.length; i++) {
      right[i] = mono[i] * rightGain;
    }
  }
  return { left, right };
}

/**
 * Linearly resamples mono Float32 PCM from `fromRate` to `toRate`.
 * Ensures exact 16kHz PCM on mobile phones & Bluetooth mics running at 44.1kHz or 48kHz.
 */
export function resampleLinear(
  input: Float32Array,
  fromRate: number,
  toRate: number
): Float32Array {
  if (input.length === 0 || fromRate <= 0 || toRate <= 0) {
    return new Float32Array(0);
  }
  if (fromRate === toRate) {
    return new Float32Array(input);
  }
  const ratio = fromRate / toRate;
  const outputLength = Math.max(1, Math.floor(input.length / ratio));
  const output = new Float32Array(outputLength);
  for (let i = 0; i < outputLength; i++) {
    const srcPos = i * ratio;
    const idx0 = Math.floor(srcPos);
    const idx1 = Math.min(idx0 + 1, input.length - 1);
    const frac = srcPos - idx0;
    output[i] = input[idx0] * (1 - frac) + input[idx1] * frac;
  }
  return output;
}

/**
 * Computes normalized RMS audio level in [0, 1] for VU meters.
 */
export function computeRmsLevel(samples: Float32Array): number {
  if (samples.length === 0) return 0;
  let sumSq = 0;
  for (let i = 0; i < samples.length; i++) {
    sumSq += samples[i] * samples[i];
  }
  const rms = Math.sqrt(sumSq / samples.length);
  return Math.min(1, Math.max(0, rms * 3.2));
}

export function int16ToBase64(pcm: Int16Array): string {
  const bytes = new Uint8Array(pcm.buffer, pcm.byteOffset, pcm.byteLength);
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const sub = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...sub);
  }
  return btoa(binary);
}

export function base64ToUint8(base64: string): Uint8Array {
  if (typeof Buffer !== 'undefined') {
    const buf = Buffer.from(base64, 'base64');
    return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
  }
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function base64ToInt16(base64: string): Int16Array {
  const bytes = base64ToUint8(base64);
  const evenByteLength = bytes.byteLength - (bytes.byteLength % 2);
  const copy = new Uint8Array(evenByteLength);
  copy.set(bytes.subarray(0, evenByteLength));
  return new Int16Array(copy.buffer);
}

/**
 * Aligns streamed 16-bit PCM byte chunks across arbitrary WebSocket packet boundaries
 * so an odd-length chunk never shifts endianness or corrupts subsequent samples.
 */
export function decodeAlignedPcmChunk(
  incomingBytes: Uint8Array,
  carryByte: number | null
): { samples: Int16Array; nextCarry: number | null } {
  const totalLen = incomingBytes.length + (carryByte !== null ? 1 : 0);
  if (totalLen < 2) {
    const next = totalLen === 1 ? (carryByte !== null ? carryByte : incomingBytes[0]) : null;
    return { samples: new Int16Array(0), nextCarry: next };
  }

  const combined = new Uint8Array(totalLen);
  let offset = 0;
  if (carryByte !== null) {
    combined[0] = carryByte;
    offset = 1;
  }
  combined.set(incomingBytes, offset);

  const evenLen = totalLen - (totalLen % 2);
  const nextCarry = totalLen % 2 === 1 ? combined[totalLen - 1] : null;
  const aligned = combined.slice(0, evenLen);
  return {
    samples: new Int16Array(aligned.buffer),
    nextCarry,
  };
}

export type NoiseGateMode = 'off' | 'standard' | 'strong';

export interface NoiseGateResult {
  output: Float32Array;
  isSpeech: boolean;
  rawRms: number;
  noiseFloor: number;
}

/**
 * Pure, low-latency adaptive noise gate with ambient noise-floor tracking,
 * speech hold hysteresis (so Vietnamese tones & brief inter-word pauses are never clipped),
 * and smooth release attenuation to clean digital silence so Gemini Live VAD reacts in real time.
 */
export class AdaptiveNoiseGate {
  private mode: NoiseGateMode;
  private noiseFloor = 0.006;
  private gateGain = 0;
  private holdRemainingMs = 0;

  constructor(mode: NoiseGateMode = 'standard') {
    this.mode = mode;
  }

  public setMode(mode: NoiseGateMode): void {
    this.mode = mode;
  }

  public reset(): void {
    this.noiseFloor = 0.006;
    this.gateGain = 0;
    this.holdRemainingMs = 0;
  }

  public processFrame(samples: Float32Array, sampleRate: number): NoiseGateResult {
    if (samples.length === 0) {
      return {
        output: new Float32Array(0),
        isSpeech: false,
        rawRms: 0,
        noiseFloor: this.noiseFloor,
      };
    }

    let sumSq = 0;
    for (let i = 0; i < samples.length; i++) {
      sumSq += samples[i] * samples[i];
    }
    const rawRms = Math.sqrt(sumSq / samples.length);

    if (this.mode === 'off') {
      return {
        output: new Float32Array(samples),
        isSpeech: rawRms > 0.004,
        rawRms,
        noiseFloor: this.noiseFloor,
      };
    }

    const frameMs = (samples.length / Math.max(1, sampleRate)) * 1000;
    const minOpenThreshold = this.mode === 'strong' ? 0.024 : 0.013;
    const floorMultiplier = this.mode === 'strong' ? 2.8 : 2.25;
    const maxTrackedFloor = this.mode === 'strong' ? 0.045 : 0.028;
    const holdDurationMs = this.mode === 'strong' ? 300 : 350;
    const releaseDurationMs = this.mode === 'strong' ? 90 : 115;

    const openThreshold = Math.max(minOpenThreshold, this.noiseFloor * floorMultiplier);
    const closeThreshold = openThreshold * 0.65;
    const wasOpen = this.holdRemainingMs > 0 || this.gateGain > 0.5;
    const speechDetected = wasOpen ? rawRms >= closeThreshold : rawRms >= openThreshold;

    let targetGain = 0;
    if (speechDetected) {
      this.holdRemainingMs = holdDurationMs;
      targetGain = 1;
    } else if (this.holdRemainingMs > 0) {
      this.holdRemainingMs = Math.max(0, this.holdRemainingMs - frameMs);
      targetGain = 1;
    } else {
      // Track ambient room noise floor smoothly while closed
      const alpha = rawRms < this.noiseFloor ? 0.14 : 0.04;
      this.noiseFloor = Math.min(
        maxTrackedFloor,
        Math.max(0.0025, this.noiseFloor * (1 - alpha) + rawRms * alpha)
      );
      targetGain = 0;
    }

    const startGain = this.gateGain;
    let endGain = targetGain;
    if (targetGain === 0 && startGain > 0) {
      const step = frameMs / Math.max(1, releaseDurationMs);
      endGain = Math.max(0, startGain - step);
    }

    const output = new Float32Array(samples.length);
    if (startGain === 0 && endGain === 0) {
      // Pure digital silence for fast Gemini server-side VAD end-of-speech
      this.gateGain = 0;
      return { output, isSpeech: false, rawRms, noiseFloor: this.noiseFloor };
    }

    const invLen = 1 / samples.length;
    for (let i = 0; i < samples.length; i++) {
      const g = startGain + (endGain - startGain) * (i * invLen);
      output[i] = samples[i] * g;
    }
    this.gateGain = endGain;

    return {
      output,
      isSpeech: speechDetected || this.holdRemainingMs > 0,
      rawRms,
      noiseFloor: this.noiseFloor,
    };
  }
}
