import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AdaptiveNoiseGate,
  base64ToInt16,
  computeRmsLevel,
  decodeAlignedPcmChunk,
  float32ToInt16Pcm,
  int16PcmToFloat32,
  int16ToBase64,
  mixMonoToStereoChannels,
  resampleLinear,
} from './pcm-audio';

test('float32ToInt16Pcm clamps out-of-range values and round-trips accurately', () => {
  const input = new Float32Array([-1.5, -1, 0, 0.5, 1, 1.5]);
  const pcm = float32ToInt16Pcm(input);
  assert.equal(pcm[0], -32768);
  assert.equal(pcm[1], -32768);
  assert.equal(pcm[2], 0);
  assert.ok(Math.abs(pcm[3] - 16384) <= 1);
  assert.equal(pcm[4], 32767);
  assert.equal(pcm[5], 32767);

  const restored = int16PcmToFloat32(pcm);
  assert.ok(Math.abs(restored[3] - 0.5) < 0.001);
});

test('int16ToBase64 and base64ToInt16 preserve exact PCM samples', () => {
  const samples = new Int16Array([-32768, -1234, 0, 4567, 32767]);
  const encoded = int16ToBase64(samples);
  const decoded = base64ToInt16(encoded);
  assert.deepEqual(Array.from(decoded), Array.from(samples));
});

test('resampleLinear downsamples 48kHz to 16kHz cleanly', () => {
  const input = new Float32Array(480);
  for (let i = 0; i < input.length; i++) {
    input[i] = Math.sin((2 * Math.PI * i) / 48);
  }
  const output = resampleLinear(input, 48000, 16000);
  assert.equal(output.length, 160);
  assert.ok(Math.abs(output[0] - input[0]) < 1e-6);
});

test('computeRmsLevel returns 0 for silence and bounded positive value for signal', () => {
  assert.equal(computeRmsLevel(new Float32Array(128)), 0);
  const loud = new Float32Array(128).fill(0.5);
  const level = computeRmsLevel(loud);
  assert.ok(level > 0.5 && level <= 1);
});

test('mixMonoToStereoChannels isolates Left and Right channels completely', () => {
  const mono = new Float32Array([0.5, -0.25, 0.75]);
  const rightOnly = mixMonoToStereoChannels(mono, 0, 1);
  assert.deepEqual(Array.from(rightOnly.left), [0, 0, 0]);
  assert.deepEqual(Array.from(rightOnly.right), [0.5, -0.25, 0.75]);

  const leftOnly = mixMonoToStereoChannels(mono, 1, 0);
  assert.deepEqual(Array.from(leftOnly.left), [0.5, -0.25, 0.75]);
  assert.deepEqual(Array.from(leftOnly.right), [0, 0, 0]);
});

test('decodeAlignedPcmChunk preserves exact Int16 samples across odd byte boundaries', () => {
  const original = new Int16Array([1000, -2000, 3000]);
  const bytes = new Uint8Array(original.buffer);
  const chunk1 = bytes.slice(0, 3); // 1 full sample + 1 stray byte
  const chunk2 = bytes.slice(3);    // remaining 3 bytes

  const res1 = decodeAlignedPcmChunk(chunk1, null);
  assert.deepEqual(Array.from(res1.samples), [1000]);
  assert.equal(res1.nextCarry, bytes[2]);

  const res2 = decodeAlignedPcmChunk(chunk2, res1.nextCarry);
  assert.deepEqual(Array.from(res2.samples), [-2000, 3000]);
  assert.equal(res2.nextCarry, null);
});

test('AdaptiveNoiseGate silences ambient noise, opens on speech, holds across pauses, and closes cleanly', () => {
  const gate = new AdaptiveNoiseGate('standard');
  const frameLen = 320; // 20ms at 16kHz

  // 1. Steady low room noise (RMS ~0.005) should be muted to digital silence
  const ambient = new Float32Array(frameLen).fill(0.005);
  for (let i = 0; i < 6; i++) {
    const res = gate.processFrame(ambient, 16000);
    assert.equal(res.isSpeech, false);
    assert.equal(computeRmsLevel(res.output), 0);
  }

  // 2. Spoken voice frame (RMS ~0.12) opens the gate immediately
  const speech = new Float32Array(frameLen);
  for (let i = 0; i < frameLen; i++) {
    speech[i] = Math.sin((2 * Math.PI * i) / 32) * 0.16;
  }
  const openRes = gate.processFrame(speech, 16000);
  assert.equal(openRes.isSpeech, true);
  assert.ok(computeRmsLevel(openRes.output) > 0.1);

  // 3. Short 100ms inter-word pause stays open during hold window (350ms)
  const quietPause = new Float32Array(frameLen).fill(0.003);
  for (let i = 0; i < 4; i++) {
    const pauseRes = gate.processFrame(quietPause, 16000);
    assert.equal(pauseRes.isSpeech, true);
  }

  // 4. After 600ms of trailing silence (past hold + release), gate returns to pure silence
  let finalRes = gate.processFrame(quietPause, 16000);
  for (let i = 0; i < 30; i++) {
    finalRes = gate.processFrame(quietPause, 16000);
  }
  assert.equal(finalRes.isSpeech, false);
  assert.equal(computeRmsLevel(finalRes.output), 0);
});
