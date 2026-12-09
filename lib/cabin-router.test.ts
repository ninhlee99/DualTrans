import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildInterpreterSystemInstruction,
  computeChannelGains,
  detectLanguageFromText,
  formatTranscriptExport,
  getSpeakerEar,
  getTargetEarForDirection,
  resolveAutoRoute,
} from './cabin-router';

test('default ear mapping assigns Person A to Left and Person B to Right', () => {
  assert.equal(getSpeakerEar('A', false), 'left');
  assert.equal(getSpeakerEar('B', false), 'right');
});

test('swapping ears flips Person A to Right and Person B to Left', () => {
  assert.equal(getSpeakerEar('A', true), 'right');
  assert.equal(getSpeakerEar('B', true), 'left');
});

test('A speaking English routes Vietnamese audio to Right ear (Person B) and vice versa', () => {
  assert.equal(getTargetEarForDirection('A_TO_B', false), 'right');
  assert.equal(getTargetEarForDirection('B_TO_A', false), 'left');
  // Swapped earbuds
  assert.equal(getTargetEarForDirection('A_TO_B', true), 'left');
  assert.equal(getTargetEarForDirection('B_TO_A', true), 'right');
});

test('stereo isolation computes hard 100% cabin separation and controlled bleed', () => {
  assert.deepEqual(computeChannelGains('right', 1), { leftGain: 0, rightGain: 1 });
  assert.deepEqual(computeChannelGains('left', 1), { leftGain: 1, rightGain: 0 });
  assert.deepEqual(computeChannelGains('right', 0.8), { leftGain: 0.2, rightGain: 1 });
  assert.deepEqual(computeChannelGains('left', 0), { leftGain: 1, rightGain: 1 });
});

test('detectLanguageFromText reliably separates Vietnamese and English', () => {
  assert.equal(
    detectLanguageFromText('Xin chào, chúng ta bắt đầu cuộc họp nhé.', 'en', 'vi'),
    'vi'
  );
  assert.equal(
    detectLanguageFromText('Hello everyone, let us review the shipping schedule.', 'en', 'vi'),
    'en'
  );
  assert.equal(detectLanguageFromText('   ', 'en', 'vi'), null);
});

test('resolveAutoRoute routes English speech to Right ear (VI) and Vietnamese speech to Left ear (EN)', () => {
  const enToVi = resolveAutoRoute(
    'Hello, nice to meet you.',
    'Xin chào, rất vui được gặp bạn.',
    'en',
    'vi',
    false
  );
  assert.ok(enToVi);
  assert.equal(enToVi.speaker, 'A');
  assert.equal(enToVi.targetEar, 'right');
  assert.equal(enToVi.targetLang, 'vi');

  const viToEn = resolveAutoRoute(
    'Cảm ơn anh đã đến hôm nay.',
    'Thank you for coming today.',
    'en',
    'vi',
    false
  );
  assert.ok(viToEn);
  assert.equal(viToEn.speaker, 'B');
  assert.equal(viToEn.targetEar, 'left');
  assert.equal(viToEn.targetLang, 'en');
});

test('buildInterpreterSystemInstruction embeds active direction and glossary terms', () => {
  const prompt = buildInterpreterSystemInstruction({
    langA: 'en',
    langB: 'vi',
    direction: 'A_TO_B',
    glossary: [{ id: '1', source: 'FOB', target: 'Giao lên tàu (FOB)' }],
  });
  assert.match(prompt, /English \(en\)/);
  assert.match(prompt, /Tiếng Việt \(vi\)/);
  assert.match(prompt, /Giao lên tàu \(FOB\)/);
  assert.match(prompt, /Speak ONLY the translated utterance/);
});

test('formatTranscriptExport outputs readable timestamped transcript', () => {
  const output = formatTranscriptExport(
    [
      {
        id: 't1',
        speaker: 'A',
        targetEar: 'right',
        sourceLang: 'en',
        targetLang: 'vi',
        sourceText: 'Hello',
        translatedText: 'Xin chào',
        timestamp: 1700000000000,
      },
    ],
    'en',
    'vi'
  );
  assert.match(output, /Người A/);
  assert.match(output, /Tai Phải \(R\)/);
  assert.match(output, /Xin chào/);
});
