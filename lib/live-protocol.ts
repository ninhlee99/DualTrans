/**
 * Pure, runtime-agnostic Gemini Live API (v1beta BidiGenerateContent) wire protocol
 * builders, input validators, and message extractors shared between Cloudflare Workers
 * and Node.js tests. Zero Node-only dependencies.
 */

import type {
  CabinDirection,
  EngineMode,
  GlossaryEntry,
  LanguageCode,
  ServerWsMessage,
} from './cabin-types';

export const GEMINI_LIVE_HTTP_UPGRADE_URL =
  'https://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent';

export const VALID_LANGUAGE_CODES: readonly LanguageCode[] = [
  'en',
  'vi',
  'ja',
  'ko',
  'zh',
  'fr',
  'es',
  'de',
] as const;

export const LANGUAGE_DISPLAY_NAMES: Record<LanguageCode, string> = {
  en: 'English',
  vi: 'Vietnamese (Tiếng Việt)',
  ja: 'Japanese',
  ko: 'Korean',
  zh: 'Mandarin Chinese',
  fr: 'French',
  es: 'Spanish',
  de: 'German',
};

const SAFE_VOICE_PATTERN = /^[a-zA-Z0-9_-]{1,64}$/;

export function isValidLanguageCode(value: unknown): value is LanguageCode {
  return (
    typeof value === 'string' &&
    (VALID_LANGUAGE_CODES as readonly string[]).includes(value)
  );
}

export function isValidDirection(value: unknown): value is CabinDirection {
  return value === 'auto' || value === 'A_TO_B' || value === 'B_TO_A';
}

export function isValidEngineMode(value: unknown): value is EngineMode {
  return value === 'gemini-4-live' || value === 'gemini-4-live-translate';
}

export function sanitizeVoiceName(
  preferred: unknown,
  targetLang: LanguageCode,
  fallback: string
): string {
  const raw = typeof preferred === 'string' ? preferred.trim() : '';
  const chosen = SAFE_VOICE_PATTERN.test(raw) ? raw : fallback;
  if (chosen.startsWith('vi-vn-') && targetLang !== 'vi') {
    return 'Sulafat';
  }
  return chosen;
}

export function sanitizeGlossary(input: unknown): GlossaryEntry[] {
  if (!Array.isArray(input)) return [];
  const cleaned: GlossaryEntry[] = [];
  for (const item of input.slice(0, 30)) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const source = typeof rec.source === 'string' ? rec.source.trim().slice(0, 120) : '';
    const target = typeof rec.target === 'string' ? rec.target.trim().slice(0, 120) : '';
    const note = typeof rec.note === 'string' ? rec.note.trim().slice(0, 160) : undefined;
    const id = typeof rec.id === 'string' ? rec.id.slice(0, 48) : `gl-${cleaned.length}`;
    if (source && target) {
      cleaned.push({ id, source, target, ...(note ? { note } : {}) });
    }
  }
  return cleaned;
}

/**
 * Validates that an incoming WebSocket Origin header matches the request's own host
 * to block cross-site WebSocket hijacking (CSWSH).
 */
export function isAllowedWebSocketOrigin(
  originHeader: string | null,
  requestUrl: string
): boolean {
  if (!originHeader) return true;
  try {
    const origin = new URL(originHeader);
    const req = new URL(requestUrl);
    if (origin.protocol !== 'https:' && origin.protocol !== 'http:') {
      return false;
    }
    return origin.host === req.host;
  } catch {
    return false;
  }
}

export function buildCabinSystemInstruction(
  langA: LanguageCode,
  langB: LanguageCode,
  direction: CabinDirection,
  glossary: GlossaryEntry[]
): string {
  const nameA = LANGUAGE_DISPLAY_NAMES[langA] ?? 'English';
  const nameB = LANGUAGE_DISPLAY_NAMES[langB] ?? 'Vietnamese (Tiếng Việt)';

  let modeRule = '';
  if (direction === 'A_TO_B') {
    modeRule = `ACTIVE CHANNEL: Translate all spoken input from ${nameA} directly into natural spoken ${nameB}.`;
  } else if (direction === 'B_TO_A') {
    modeRule = `ACTIVE CHANNEL: Translate all spoken input from ${nameB} directly into natural spoken ${nameA}.`;
  } else {
    modeRule =
      `ACTIVE CHANNEL: Automatic bidirectional simultaneous interpretation.\n` +
      `- When you hear ${nameA}, immediately speak ONLY the natural ${nameB} translation.\n` +
      `- When you hear ${nameB}, immediately speak ONLY the natural ${nameA} translation.`;
  }

  const glossaryBlock =
    glossary.length > 0
      ? `\nMANDATORY GLOSSARY (preserve these exact translations):\n` +
        glossary
          .slice(0, 30)
          .map((g) => `- "${g.source}" <-> "${g.target}"${g.note ? ` (${g.note})` : ''}`)
          .join('\n')
      : '';

  return [
    `You are a professional real-time simultaneous cabin interpreter (phiên dịch viên cabin) operating between ${nameA} (Person A) and ${nameB} (Person B).`,
    modeRule,
    `STRICT INTERPRETER RULES:`,
    `1. Speak ONLY the translated utterance. NEVER reply as an assistant, NEVER answer questions, NEVER add commentary, preambles, or explanations.`,
    `2. Preserve speaker tone, register, politeness, numbers, names, and intent accurately.`,
    `3. Keep phrasing crisp and immediately speakable for real-time earbud listening.`,
    `4. Ignore background noise or unintelligible silence without speaking.`,
    glossaryBlock,
  ]
    .filter(Boolean)
    .join('\n');
}

const REALTIME_VAD_WIRE = {
  automaticActivityDetection: {
    startOfSpeechSensitivity: 'START_SENSITIVITY_HIGH',
    endOfSpeechSensitivity: 'END_SENSITIVITY_HIGH',
    prefixPaddingMs: 100,
    silenceDurationMs: 350,
  },
} as const;

export function buildLiveTranslateSetupMessage(options: {
  targetLanguageCode: LanguageCode;
  voiceName: string;
  glossary: GlossaryEntry[];
}): Record<string, unknown> {
  const glossaryHint =
    options.glossary.length > 0
      ? `Glossary: ${options.glossary
          .slice(0, 20)
          .map((g) => `${g.source}=${g.target}`)
          .join('; ')}`
      : undefined;

  return {
    setup: {
      model: 'models/gemini-4-live-translate',
      generationConfig: {
        responseModalities: ['AUDIO'],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: {
              voiceName: options.voiceName,
            },
          },
        },
        translationConfig: {
          targetLanguageCode: options.targetLanguageCode,
          echoTargetLanguage: false,
        },
      },
      inputAudioTranscription: {},
      outputAudioTranscription: {},
      realtimeInputConfig: REALTIME_VAD_WIRE,
      ...(glossaryHint
        ? { systemInstruction: { parts: [{ text: glossaryHint }] } }
        : {}),
    },
  };
}

export function buildLiveChatSetupMessage(options: {
  voiceName: string;
  systemInstruction: string;
  enableInputTranscription?: boolean;
}): Record<string, unknown> {
  return {
    setup: {
      model: 'models/gemini-4-live',
      generationConfig: {
        responseModalities: ['AUDIO'],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: {
              voiceName: options.voiceName,
            },
          },
        },
      },
      ...(options.enableInputTranscription !== false
        ? { inputAudioTranscription: {} }
        : {}),
      outputAudioTranscription: {},
      realtimeInputConfig: REALTIME_VAD_WIRE,
      systemInstruction: {
        parts: [{ text: options.systemInstruction }],
      },
    },
  };
}

export function buildAudioInputWireMessage(base64Pcm16k: string): Record<string, unknown> {
  return {
    realtimeInput: {
      audio: {
        data: base64Pcm16k,
        mimeType: 'audio/pcm;rate=16000',
      },
    },
  };
}

export function buildAudioStreamEndWireMessage(): Record<string, unknown> {
  return {
    realtimeInput: {
      audioStreamEnd: true,
    },
  };
}

export function buildContextUpdateWireMessage(
  systemInstruction: string
): Record<string, unknown> {
  return {
    contextUpdate: {
      systemInstruction: {
        parts: [{ text: systemInstruction }],
      },
    },
  };
}

export function buildTextTurnWireMessage(prompt: string): Record<string, unknown> {
  return {
    clientContent: {
      turns: [
        {
          role: 'user',
          parts: [{ text: prompt }],
        },
      ],
      turnComplete: true,
    },
  };
}

interface RawGeminiServerMessage {
  setupComplete?: Record<string, unknown>;
  serverContent?: {
    inputTranscription?: { text?: string };
    outputTranscription?: { text?: string };
    modelTurn?: {
      parts?: Array<{
        inlineData?: { data?: string; mimeType?: string };
      }>;
    };
    interrupted?: boolean;
    turnComplete?: boolean;
  };
}

/**
 * Extracts normalized client-facing WebSocket messages from a raw Gemini Live v1beta JSON frame.
 */
export function extractClientMessagesFromGeminiFrame(
  raw: unknown,
  direction: CabinDirection
): { setupComplete: boolean; messages: ServerWsMessage[] } {
  if (!raw || typeof raw !== 'object') {
    return { setupComplete: false, messages: [] };
  }
  const msg = raw as RawGeminiServerMessage;
  const setupComplete = Boolean(msg.setupComplete);
  const content = msg.serverContent;
  if (!content) {
    return { setupComplete, messages: [] };
  }

  const messages: ServerWsMessage[] = [];

  if (content.inputTranscription?.text) {
    messages.push({
      type: 'input_transcript',
      text: content.inputTranscription.text,
      direction,
    });
  }

  if (content.outputTranscription?.text) {
    messages.push({
      type: 'output_transcript',
      text: content.outputTranscription.text,
      direction,
    });
  }

  for (const part of content.modelTurn?.parts ?? []) {
    if (part.inlineData?.data) {
      messages.push({
        type: 'audio',
        data: part.inlineData.data,
        direction,
      });
    }
  }

  if (content.interrupted) {
    messages.push({
      type: 'interrupted',
      direction,
    });
  }

  if (content.turnComplete) {
    messages.push({
      type: 'turn_complete',
      direction,
    });
  }

  return { setupComplete, messages };
}
