import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildAudioInputWireMessage,
  buildLiveChatSetupMessage,
  buildLiveTranslateSetupMessage,
  extractClientMessagesFromGeminiFrame,
  isAllowedWebSocketOrigin,
  sanitizeGlossary,
  sanitizeVoiceName,
} from './live-protocol';

test('buildLiveTranslateSetupMessage nests translationConfig inside generationConfig with low-latency VAD', () => {
  const payload = buildLiveTranslateSetupMessage({
    targetLanguageCode: 'vi',
    voiceName: 'vi-vn-csagent-3',
    glossary: [{ id: '1', source: 'EBITDA', target: 'Lợi nhuận trước lãi vay' }],
  }) as {
    setup: {
      model: string;
      generationConfig: {
        responseModalities: string[];
        speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: string } } };
        translationConfig: { targetLanguageCode: string; echoTargetLanguage: boolean };
      };
      realtimeInputConfig: { automaticActivityDetection: { silenceDurationMs: number } };
      systemInstruction?: { parts: Array<{ text: string }> };
    };
  };

  assert.equal(payload.setup.model, 'models/gemini-4-live-translate');
  assert.deepEqual(payload.setup.generationConfig.responseModalities, ['AUDIO']);
  assert.equal(
    payload.setup.generationConfig.speechConfig.voiceConfig.prebuiltVoiceConfig.voiceName,
    'vi-vn-csagent-3'
  );
  assert.equal(payload.setup.generationConfig.translationConfig.targetLanguageCode, 'vi');
  assert.equal(payload.setup.generationConfig.translationConfig.echoTargetLanguage, false);
  assert.equal(
    payload.setup.realtimeInputConfig.automaticActivityDetection.silenceDurationMs,
    350
  );
  assert.ok(payload.setup.systemInstruction?.parts[0]?.text.includes('EBITDA'));
});

test('buildLiveChatSetupMessage builds valid gemini-4-live wire setup', () => {
  const payload = buildLiveChatSetupMessage({
    voiceName: 'Sulafat',
    systemInstruction: 'Translate strictly.',
  }) as {
    setup: {
      model: string;
      systemInstruction: { parts: Array<{ text: string }> };
    };
  };
  assert.equal(payload.setup.model, 'models/gemini-4-live');
  assert.equal(payload.setup.systemInstruction.parts[0].text, 'Translate strictly.');
});

test('sanitizeVoiceName falls back to Sulafat when Vietnamese-only voice is paired with English', () => {
  assert.equal(sanitizeVoiceName('vi-vn-csagent-3', 'vi', 'Sulafat'), 'vi-vn-csagent-3');
  assert.equal(sanitizeVoiceName('vi-vn-csagent-3', 'en', 'Sulafat'), 'Sulafat');
  assert.equal(sanitizeVoiceName('bad voice; drop', 'en', 'Sulafat'), 'Sulafat');
});

test('sanitizeGlossary strips malformed entries and enforces bounds', () => {
  const result = sanitizeGlossary([
    { id: '1', source: '  SLA ', target: ' Cam kết dịch vụ ' },
    { id: '2', source: '', target: 'ignored' },
    null,
  ]);
  assert.equal(result.length, 1);
  assert.equal(result[0].source, 'SLA');
  assert.equal(result[0].target, 'Cam kết dịch vụ');
});

test('isAllowedWebSocketOrigin allows same-origin and blocks cross-site origins', () => {
  assert.equal(
    isAllowedWebSocketOrigin('https://cabinpair.workers.dev', 'https://cabinpair.workers.dev/api/live-ws'),
    true
  );
  assert.equal(
    isAllowedWebSocketOrigin('https://evil.example', 'https://cabinpair.workers.dev/api/live-ws'),
    false
  );
  assert.equal(
    isAllowedWebSocketOrigin('javascript:alert(1)', 'https://cabinpair.workers.dev/api/live-ws'),
    false
  );
  assert.equal(
    isAllowedWebSocketOrigin(null, 'https://cabinpair.workers.dev/api/live-ws'),
    true
  );
});

test('extractClientMessagesFromGeminiFrame normalizes transcripts, audio, and turnComplete', () => {
  const parsed = extractClientMessagesFromGeminiFrame(
    {
      setupComplete: {},
      serverContent: {
        inputTranscription: { text: 'Hello' },
        outputTranscription: { text: 'Xin chào' },
        modelTurn: {
          parts: [{ inlineData: { data: 'AAAA', mimeType: 'audio/pcm;rate=24000' } }],
        },
        turnComplete: true,
      },
    },
    'A_TO_B'
  );

  assert.equal(parsed.setupComplete, true);
  assert.equal(parsed.messages.length, 4);
  assert.deepEqual(parsed.messages[0], {
    type: 'input_transcript',
    text: 'Hello',
    direction: 'A_TO_B',
  });
  assert.deepEqual(parsed.messages[1], {
    type: 'output_transcript',
    text: 'Xin chào',
    direction: 'A_TO_B',
  });
  assert.deepEqual(parsed.messages[2], {
    type: 'audio',
    data: 'AAAA',
    direction: 'A_TO_B',
  });
  assert.deepEqual(parsed.messages[3], {
    type: 'turn_complete',
    direction: 'A_TO_B',
  });

  const audioWire = buildAudioInputWireMessage('BBBB') as {
    realtimeInput: { audio: { data: string; mimeType: string } };
  };
  assert.equal(audioWire.realtimeInput.audio.mimeType, 'audio/pcm;rate=16000');
});
