'use client';

import { computeChannelGains } from './cabin-router';
import { EarChannel, NoiseFilterLevel } from './cabin-types';
import {
  AdaptiveNoiseGate,
  base64ToUint8,
  computeRmsLevel,
  decodeAlignedPcmChunk,
  float32ToInt16Pcm,
  int16PcmToFloat32,
  int16ToBase64,
  mixMonoToStereoChannels,
  resampleLinear,
} from './pcm-audio';

export interface AudioDeviceInfo {
  deviceId: string;
  label: string;
  kind: 'audioinput' | 'audiooutput';
  isLikelyBluetooth: boolean;
}

const BLUETOOTH_KEYWORDS = [
  'bluetooth',
  'airpods',
  'buds',
  'beats',
  'bose',
  'sony',
  'wf-',
  'wh-',
  'jbl',
  'sennheiser',
  'jabra',
  'anker',
  'soundcore',
  'headset',
  'earbud',
  'hands-free',
  'wireless',
];

function detectBluetoothLabel(label: string): boolean {
  const lower = label.toLowerCase();
  return BLUETOOTH_KEYWORDS.some((kw) => lower.includes(kw));
}

export async function enumerateAudioDevices(): Promise<{
  inputs: AudioDeviceInfo[];
  outputs: AudioDeviceInfo[];
  supportsSinkId: boolean;
}> {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.enumerateDevices) {
    return { inputs: [], outputs: [], supportsSinkId: false };
  }

  const supportsSinkId =
    (typeof HTMLMediaElement !== 'undefined' &&
      'setSinkId' in HTMLMediaElement.prototype) ||
    (typeof AudioContext !== 'undefined' && 'setSinkId' in AudioContext.prototype);

  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    const inputs: AudioDeviceInfo[] = [];
    const outputs: AudioDeviceInfo[] = [];

    devices.forEach((d, idx) => {
      if (d.kind === 'audioinput') {
        const label = d.label || `Micro ${idx + 1}`;
        inputs.push({
          deviceId: d.deviceId,
          label,
          kind: 'audioinput',
          isLikelyBluetooth: detectBluetoothLabel(label),
        });
      } else if (d.kind === 'audiooutput') {
        const label = d.label || `Tai nghe / Loa ${idx + 1}`;
        outputs.push({
          deviceId: d.deviceId,
          label,
          kind: 'audiooutput',
          isLikelyBluetooth: detectBluetoothLabel(label),
        });
      }
    });

    return { inputs, outputs, supportsSinkId };
  } catch {
    return { inputs: [], outputs: [], supportsSinkId: false };
  }
}

interface AudioContextWithSink extends AudioContext {
  setSinkId?: (sinkId: string) => Promise<void>;
}

// Raw RMS threshold ONLY for detecting idle silence from the inactive stream (never drops mid-sentence frames)
const IDLE_INACTIVE_STREAM_RMS = 0.005;
const ACTIVE_EAR_HOLD_SEC = 1.6;

/**
 * Manages split-channel Stereo Web Audio playback (24kHz PCM -> true 2-channel Stereo AudioBuffer)
 * and low-latency 16kHz PCM microphone capture with client-side voice-isolation DSP & adaptive noise gating.
 *
 * Mobile Bluetooth A2DP safeguards:
 * - Uses echoCancellation: false by default so Android/iOS stay in MODE_NORMAL (Bluetooth earbuds)
 *   instead of MODE_IN_COMMUNICATION (which hijacks playback to the phone speaker).
 * - Filters room rumble, hiss, and ambient noise entirely inside Web Audio DSP + AdaptiveNoiseGate.
 */
export class StereoCabinAudioEngine {
  private outputCtx: AudioContextWithSink | null = null;
  private masterGain: GainNode | null = null;
  private mediaDest: MediaStreamAudioDestinationNode | null = null;
  private sinkAudioEl: HTMLAudioElement | null = null;
  private usingSinkElement = false;

  private activeSources: Set<{ node: AudioBufferSourceNode; ear: EarChannel }> = new Set();
  private nextStartLeft = 0;
  private nextStartRight = 0;
  private activeUntilLeft = 0;
  private activeUntilRight = 0;
  private carryByteLeft: number | null = null;
  private carryByteRight: number | null = null;

  private inputCtx: AudioContext | null = null;
  private mediaStream: MediaStream | null = null;
  private processorNode: ScriptProcessorNode | null = null;
  private sourceNode: MediaStreamAudioSourceNode | null = null;
  private dspNodes: AudioNode[] = [];
  private silentGainNode: GainNode | null = null;
  private noiseGate = new AdaptiveNoiseGate('standard');
  private noiseFilterLevel: NoiseFilterLevel = 'standard';

  private outputDeviceId = 'default';
  private onEarPulse?: (ear: EarChannel, level: number) => void;
  private onOutputStateChange?: (state: AudioContextState) => void;

  constructor(options?: {
    onEarPulse?: (ear: EarChannel, level: number) => void;
    onOutputStateChange?: (state: AudioContextState) => void;
  }) {
    this.onEarPulse = options?.onEarPulse;
    this.onOutputStateChange = options?.onOutputStateChange;
  }

  private createAudioContext(): AudioContextWithSink {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    return new AudioCtx() as AudioContextWithSink;
  }

  private ensureOutputContext(): { ctx: AudioContextWithSink; masterGain: GainNode } {
    if (!this.outputCtx || this.outputCtx.state === 'closed') {
      const ctx = this.createAudioContext();
      try {
        ctx.destination.channelCount = Math.min(2, ctx.destination.maxChannelCount || 2);
      } catch {
        // Some browsers lock destination.channelCount
      }
      const masterGain = ctx.createGain();
      masterGain.gain.value = 1.0;
      masterGain.connect(ctx.destination);
      this.usingSinkElement = false;

      ctx.onstatechange = () => {
        this.onOutputStateChange?.(ctx.state);
      };

      this.outputCtx = ctx;
      this.masterGain = masterGain;

      if (this.outputDeviceId && this.outputDeviceId !== 'default') {
        this.applyOutputSink(this.outputDeviceId).catch(() => {});
      }
      this.onOutputStateChange?.(ctx.state);
    }
    return { ctx: this.outputCtx, masterGain: this.masterGain! };
  }

  private async applyOutputSink(deviceId: string): Promise<void> {
    if (!this.outputCtx || !this.masterGain) return;
    const sinkId = deviceId === 'default' ? '' : deviceId;

    // 1. Prefer native AudioContext.setSinkId when supported
    if (this.outputCtx.setSinkId) {
      try {
        await this.outputCtx.setSinkId(sinkId);
        return;
      } catch {
        // Fall through to HTMLAudioElement.setSinkId
      }
    }

    // 2. Fallback: route stereo MediaStreamDestination -> <audio> with setSinkId
    if (
      typeof document !== 'undefined' &&
      typeof HTMLMediaElement !== 'undefined' &&
      'setSinkId' in HTMLMediaElement.prototype
    ) {
      if (!sinkId) {
        if (this.usingSinkElement) {
          try {
            this.masterGain.disconnect();
            this.masterGain.connect(this.outputCtx.destination);
            this.sinkAudioEl?.pause();
            this.usingSinkElement = false;
          } catch {
            // ignore
          }
        }
        return;
      }

      if (!this.mediaDest) {
        this.mediaDest = this.outputCtx.createMediaStreamDestination();
        this.mediaDest.channelCount = 2;
      }
      if (!this.sinkAudioEl) {
        const el = document.createElement('audio');
        el.autoplay = true;
        el.setAttribute('playsinline', 'true');
        el.srcObject = this.mediaDest.stream;
        this.sinkAudioEl = el;
      }
      try {
        if (typeof this.sinkAudioEl.setSinkId === 'function') {
          await this.sinkAudioEl.setSinkId(sinkId);
        }
        if (!this.usingSinkElement) {
          this.masterGain.disconnect();
          this.masterGain.connect(this.mediaDest);
          this.usingSinkElement = true;
        }
        await this.sinkAudioEl.play();
      } catch {
        // Restore direct destination if sink fails
        if (this.usingSinkElement) {
          try {
            this.masterGain.disconnect();
            this.masterGain.connect(this.outputCtx.destination);
          } catch {
            // ignore
          }
          this.usingSinkElement = false;
        }
      }
    }
  }

  /**
   * MUST be called synchronously inside a user tap/click handler so iOS Safari,
   * Android Chrome, and Desktop Chrome unlock Web Audio playback before WebSocket chunks arrive.
   */
  public unlockOutputAudio(): AudioContextState {
    const { ctx, masterGain } = this.ensureOutputContext();
    if (ctx.state === 'suspended') {
      ctx
        .resume()
        .then(() => this.onOutputStateChange?.(ctx.state))
        .catch(() => {});
    }
    if (this.sinkAudioEl && this.usingSinkElement) {
      this.sinkAudioEl.play().catch(() => {});
    }
    try {
      const silent = ctx.createBuffer(2, 1, ctx.sampleRate);
      const src = ctx.createBufferSource();
      src.buffer = silent;
      src.connect(masterGain);
      src.start(0);
    } catch {
      // ignore if already running
    }
    this.onOutputStateChange?.(ctx.state);
    return ctx.state;
  }

  public getOutputState(): AudioContextState | 'uninitialized' {
    return this.outputCtx ? this.outputCtx.state : 'uninitialized';
  }

  public async setOutputDevice(deviceId: string): Promise<void> {
    this.outputDeviceId = deviceId;
    if (this.outputCtx) {
      await this.applyOutputSink(deviceId);
    }
  }

  public setNoiseFilterLevel(level: NoiseFilterLevel): void {
    this.noiseFilterLevel = level;
    this.noiseGate.setMode(level);
  }

  /**
   * Marks an ear channel as actively receiving translated speech (e.g. when output_transcript arrives)
   * so soft initial consonants and natural pauses are played seamlessly without ever being gated.
   */
  public markEarActive(ear: EarChannel): void {
    const now = this.outputCtx ? this.outputCtx.currentTime : 0;
    const until = now + ACTIVE_EAR_HOLD_SEC;
    if (ear === 'left') {
      this.activeUntilLeft = Math.max(this.activeUntilLeft, until);
    } else {
      this.activeUntilRight = Math.max(this.activeUntilRight, until);
    }
  }

  /**
   * Schedules a 24kHz 16-bit PCM chunk gaplessly into the target earbud channel
   * using a true 2-channel Stereo AudioBuffer (Channel 0 = Left, Channel 1 = Right).
   * Uses stateful per-ear speech hysteresis so idle frames from the inactive dual-stream
   * channel are skipped while 100% of mid-sentence consonants and pauses play smoothly.
   */
  public enqueuePcm24k(
    base64Pcm: string,
    targetEar: EarChannel,
    isolation: number
  ): boolean {
    const { ctx, masterGain } = this.ensureOutputContext();
    if (ctx.state === 'suspended') {
      ctx
        .resume()
        .then(() => this.onOutputStateChange?.(ctx.state))
        .catch(() => {});
    }

    const rawBytes = base64ToUint8(base64Pcm);
    const prevCarry = targetEar === 'left' ? this.carryByteLeft : this.carryByteRight;
    const { samples: int16, nextCarry } = decodeAlignedPcmChunk(rawBytes, prevCarry);
    if (targetEar === 'left') {
      this.carryByteLeft = nextCarry;
    } else {
      this.carryByteRight = nextCarry;
    }

    if (int16.length === 0) return false;

    const monoFloat = int16PcmToFloat32(int16);
    let sumSq = 0;
    for (let i = 0; i < monoFloat.length; i++) {
      sumSq += monoFloat[i] * monoFloat[i];
    }
    const rawRms = Math.sqrt(sumSq / monoFloat.length);
    const now = ctx.currentTime;

    const isAudible = rawRms >= IDLE_INACTIVE_STREAM_RMS;
    if (isAudible) {
      if (targetEar === 'left') {
        this.activeUntilLeft = now + ACTIVE_EAR_HOLD_SEC;
      } else {
        this.activeUntilRight = now + ACTIVE_EAR_HOLD_SEC;
      }
    } else {
      const activeUntil = targetEar === 'left' ? this.activeUntilLeft : this.activeUntilRight;
      if (now > activeUntil) {
        // Inactive stream idle silence — skip scheduling
        return false;
      }
    }

    const meterLevel = computeRmsLevel(monoFloat);
    if (isAudible) {
      this.onEarPulse?.(targetEar, Math.max(0.18, meterLevel));
    }

    const lookahead = 0.012;
    const prevEnd = targetEar === 'left' ? this.nextStartLeft : this.nextStartRight;
    const isFreshStart = prevEnd < now - 0.04;

    // Gentle 2ms linear fade-in only on fresh starts to eliminate click/pop artifacts
    if (isFreshStart && monoFloat.length > 48) {
      for (let i = 0; i < 48; i++) {
        monoFloat[i] *= i / 48;
      }
    }

    const { leftGain, rightGain } = computeChannelGains(targetEar, isolation);
    const { left, right } = mixMonoToStereoChannels(monoFloat, leftGain, rightGain);

    const buffer = ctx.createBuffer(2, monoFloat.length, 24000);
    buffer.getChannelData(0).set(left);
    buffer.getChannelData(1).set(right);

    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(masterGain);

    let startTime: number;
    if (targetEar === 'left') {
      startTime = Math.max(now + lookahead, this.nextStartLeft);
      this.nextStartLeft = startTime + buffer.duration;
    } else {
      startTime = Math.max(now + lookahead, this.nextStartRight);
      this.nextStartRight = startTime + buffer.duration;
    }

    const tracked = { node: source, ear: targetEar };
    this.activeSources.add(tracked);
    source.onended = () => {
      this.activeSources.delete(tracked);
      source.disconnect();
    };

    source.start(startTime);
    return isAudible;
  }

  public interrupt(ear: EarChannel | 'both' = 'both'): void {
    for (const item of Array.from(this.activeSources)) {
      if (ear === 'both' || item.ear === ear) {
        try {
          item.node.stop();
        } catch {
          // already ended
        }
        this.activeSources.delete(item);
      }
    }
    if (ear === 'both' || ear === 'left') {
      this.nextStartLeft = 0;
      this.activeUntilLeft = 0;
      this.carryByteLeft = null;
    }
    if (ear === 'both' || ear === 'right') {
      this.nextStartRight = 0;
      this.activeUntilRight = 0;
      this.carryByteRight = null;
    }
  }

  public playCalibrationChime(ear: EarChannel, isolation = 1): void {
    this.unlockOutputAudio();
    const { ctx, masterGain } = this.ensureOutputContext();
    const { leftGain, rightGain } = computeChannelGains(ear, isolation);

    const notes = ear === 'left' ? [523.25, 659.25, 783.99] : [440, 554.37, 659.25];
    const sampleRate = ctx.sampleRate;
    const durationSec = 0.65;
    const totalSamples = Math.floor(sampleRate * durationSec);
    const mono = new Float32Array(totalSamples);

    notes.forEach((freq, noteIdx) => {
      const startSample = Math.floor(noteIdx * 0.14 * sampleRate);
      const noteLen = Math.floor(0.24 * sampleRate);
      for (let i = 0; i < noteLen; i++) {
        const idx = startSample + i;
        if (idx >= totalSamples) break;
        const t = i / sampleRate;
        const attack = Math.min(1, t / 0.018);
        const release = Math.max(0, 1 - t / 0.24);
        const env = attack * release * release * 0.26;
        mono[idx] += Math.sin(2 * Math.PI * freq * t) * env;
      }
    });

    const { left, right } = mixMonoToStereoChannels(mono, leftGain, rightGain);
    const buffer = ctx.createBuffer(2, totalSamples, sampleRate);
    buffer.getChannelData(0).set(left);
    buffer.getChannelData(1).set(right);

    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(masterGain);
    source.start(ctx.currentTime + 0.01);

    this.onEarPulse?.(ear, 0.85);
    setTimeout(() => this.onEarPulse?.(ear, 0.45), 220);
    setTimeout(() => this.onEarPulse?.(ear, 0), 580);
  }

  /**
   * Acquires microphone stream while preserving Bluetooth A2DP stereo output.
   * CRITICAL: Keeping echoCancellation/noiseSuppression/autoGainControl = false prevents
   * Android Chrome from switching AudioManager to MODE_IN_COMMUNICATION (phone speaker/earpiece).
   */
  public async requestMicStream(options: {
    deviceId: string;
    echoCancellation: boolean;
  }): Promise<{
    stream: MediaStream;
    usedBluetoothMic: boolean;
    trackLabel: string;
  }> {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      throw new Error('Trình duyệt không hỗ trợ ghi âm micro (MediaDevices API).');
    }

    const audioConstraints: MediaTrackConstraints = {
      echoCancellation: options.echoCancellation,
      noiseSuppression: options.echoCancellation,
      autoGainControl: options.echoCancellation,
      channelCount: 1,
      ...(options.deviceId && options.deviceId !== 'default'
        ? { deviceId: { ideal: options.deviceId } }
        : {}),
    };

    const stream = await navigator.mediaDevices.getUserMedia({ audio: audioConstraints });
    const trackLabel = stream.getAudioTracks()[0]?.label ?? '';
    return {
      stream,
      usedBluetoothMic: detectBluetoothLabel(trackLabel),
      trackLabel,
    };
  }

  public async startMicStreaming(options: {
    stream: MediaStream;
    noiseFilterLevel?: NoiseFilterLevel;
    onChunk: (base64Pcm16k: string, rmsLevel: number, isSpeech: boolean) => void;
  }): Promise<void> {
    this.stopMicCapture();
    this.mediaStream = options.stream;
    if (options.noiseFilterLevel) {
      this.noiseFilterLevel = options.noiseFilterLevel;
    }
    this.noiseGate.setMode(this.noiseFilterLevel);
    this.noiseGate.reset();

    const inputCtx = this.createAudioContext();
    if (inputCtx.state === 'suspended') {
      await inputCtx.resume();
    }
    this.inputCtx = inputCtx;

    const source = inputCtx.createMediaStreamSource(options.stream);

    // 4-stage Web Audio Voice Isolation DSP Chain (pure client DSP -> preserves Bluetooth A2DP stereo!)
    // 1. High-pass 95Hz removes AC hum, wind, and table rumble
    const highpass = inputCtx.createBiquadFilter();
    highpass.type = 'highpass';
    highpass.frequency.value = 95;
    highpass.Q.value = 0.707;

    // 2. Low-pass 7200Hz removes hiss & acts as anti-aliasing filter before 16kHz downsampling
    const lowpass = inputCtx.createBiquadFilter();
    lowpass.type = 'lowpass';
    lowpass.frequency.value = 7200;
    lowpass.Q.value = 0.707;

    // 3. Speech presence EQ (+2.5 dB @ 2500Hz) sharpens consonants & Vietnamese tonal clarity
    const presence = inputCtx.createBiquadFilter();
    presence.type = 'peaking';
    presence.frequency.value = 2500;
    presence.Q.value = 1.0;
    presence.gain.value = 2.5;

    // 4. Gentle vocal compressor stabilizes table-distance & soft speakers
    const compressor = inputCtx.createDynamicsCompressor();
    compressor.threshold.value = -24;
    compressor.knee.value = 18;
    compressor.ratio.value = 3.5;
    compressor.attack.value = 0.005;
    compressor.release.value = 0.12;

    // Low-latency 1024-sample frame (~21ms at 48kHz -> 4x faster than 4096)
    const processor = inputCtx.createScriptProcessor(1024, 1, 1);
    const silentGain = inputCtx.createGain();
    silentGain.gain.value = 0;

    const actualRate = inputCtx.sampleRate;

    processor.onaudioprocess = (event) => {
      const channelData = event.inputBuffer.getChannelData(0);
      const samples16k =
        actualRate === 16000
          ? channelData
          : resampleLinear(channelData, actualRate, 16000);
      if (samples16k.length === 0) return;

      const gated = this.noiseGate.processFrame(samples16k, 16000);
      const pcm = float32ToInt16Pcm(gated.output);
      const base64 = int16ToBase64(pcm);
      const meter = computeRmsLevel(gated.output);
      options.onChunk(base64, meter, gated.isSpeech);
    };

    source.connect(highpass);
    highpass.connect(lowpass);
    lowpass.connect(presence);
    presence.connect(compressor);
    compressor.connect(processor);
    processor.connect(silentGain);
    silentGain.connect(inputCtx.destination);

    this.sourceNode = source;
    this.dspNodes = [highpass, lowpass, presence, compressor];
    this.processorNode = processor;
    this.silentGainNode = silentGain;
  }

  public stopMicCapture(): void {
    try {
      this.processorNode?.disconnect();
      this.sourceNode?.disconnect();
      this.dspNodes.forEach((node) => node.disconnect());
      this.silentGainNode?.disconnect();
    } catch {
      // ignore disconnect errors
    }
    this.processorNode = null;
    this.sourceNode = null;
    this.dspNodes = [];
    this.silentGainNode = null;
    this.noiseGate.reset();

    if (this.mediaStream) {
      this.mediaStream.getTracks().forEach((t) => t.stop());
      this.mediaStream = null;
    }

    if (this.inputCtx && this.inputCtx.state !== 'closed') {
      this.inputCtx.close().catch(() => {});
    }
    this.inputCtx = null;
  }

  public dispose(): void {
    this.stopMicCapture();
    this.interrupt('both');
    if (this.sinkAudioEl) {
      this.sinkAudioEl.pause();
      this.sinkAudioEl.srcObject = null;
      this.sinkAudioEl = null;
    }
    this.mediaDest = null;
    if (this.outputCtx && this.outputCtx.state !== 'closed') {
      this.outputCtx.close().catch(() => {});
    }
    this.outputCtx = null;
    this.masterGain = null;
  }
}
