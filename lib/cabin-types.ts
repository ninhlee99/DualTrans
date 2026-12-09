export type LanguageCode = 'en' | 'vi' | 'ja' | 'ko' | 'zh' | 'fr' | 'es' | 'de';

export interface LanguageOption {
  code: LanguageCode;
  nameVi: string;
  nativeName: string;
  bcp47: string;
  shortCode: string;
}

export const SUPPORTED_LANGUAGES: readonly LanguageOption[] = [
  { code: 'en', nameVi: 'Tiếng Anh', nativeName: 'English', bcp47: 'en-US', shortCode: 'EN' },
  { code: 'vi', nameVi: 'Tiếng Việt', nativeName: 'Tiếng Việt', bcp47: 'vi-VN', shortCode: 'VI' },
  { code: 'ja', nameVi: 'Tiếng Nhật', nativeName: '日本語', bcp47: 'ja-JP', shortCode: 'JA' },
  { code: 'ko', nameVi: 'Tiếng Hàn', nativeName: '한국어', bcp47: 'ko-KR', shortCode: 'KO' },
  { code: 'zh', nameVi: 'Tiếng Trung', nativeName: '中文', bcp47: 'zh-CN', shortCode: 'ZH' },
  { code: 'fr', nameVi: 'Tiếng Pháp', nativeName: 'Français', bcp47: 'fr-FR', shortCode: 'FR' },
  { code: 'es', nameVi: 'Tiếng Tây Ban Nha', nativeName: 'Español', bcp47: 'es-ES', shortCode: 'ES' },
  { code: 'de', nameVi: 'Tiếng Đức', nativeName: 'Deutsch', bcp47: 'de-DE', shortCode: 'DE' },
] as const;

export function getLanguageOption(code: LanguageCode): LanguageOption {
  return SUPPORTED_LANGUAGES.find((l) => l.code === code) ?? SUPPORTED_LANGUAGES[0];
}

export type EarChannel = 'left' | 'right';
export type SpeakerId = 'A' | 'B';
export type CabinDirection = 'auto' | 'A_TO_B' | 'B_TO_A';
export type EngineMode = 'gemini-4-live' | 'gemini-4-live-translate';
export type SpeakingMode = 'manual' | 'handsfree';
export type NoiseFilterLevel = 'off' | 'standard' | 'strong';

export type PresetVoice =
  | 'Sulafat'
  | 'Vindemiatrix'
  | 'Aoede'
  | 'Achird'
  | 'vi-vn-csagent-3'
  | 'vi-vn-advisor-3'
  | 'Kore'
  | 'Zephyr';

export interface VoiceOption {
  id: PresetVoice;
  label: string;
  tone: string;
  vietnameseOnly?: boolean;
}

export const PRESET_VOICES: readonly VoiceOption[] = [
  { id: 'Sulafat', label: 'Sulafat', tone: 'Nữ ấm áp, dịu dàng, tự nhiên (Đa ngôn ngữ)' },
  { id: 'Vindemiatrix', label: 'Vindemiatrix', tone: 'Nữ nhẹ nhàng, êm ái, truyền cảm' },
  { id: 'Aoede', label: 'Aoede', tone: 'Nữ mềm mại, thân thiện, dễ nghe' },
  { id: 'Achird', label: 'Achird', tone: 'Nam trầm ấm, gần gũi, dễ chịu' },
  {
    id: 'vi-vn-csagent-3',
    label: 'Minh Thư (Bản xứ VI)',
    tone: 'Nữ Việt sâu lắng, êm dịu, ấm áp',
    vietnameseOnly: true,
  },
  {
    id: 'vi-vn-advisor-3',
    label: 'Thu Hà (Bản xứ VI)',
    tone: 'Nữ Việt dịu dàng, an tâm, tự nhiên',
    vietnameseOnly: true,
  },
  { id: 'Kore', label: 'Kore', tone: 'Trong trẻo, rõ nét' },
  { id: 'Zephyr', label: 'Zephyr', tone: 'Thanh thoát, hiện đại' },
] as const;

export interface GlossaryEntry {
  id: string;
  source: string;
  target: string;
  note?: string;
}

export interface TranscriptEntry {
  id: string;
  speaker: SpeakerId;
  targetEar: EarChannel;
  sourceLang: LanguageCode;
  targetLang: LanguageCode;
  sourceText: string;
  translatedText: string;
  timestamp: number;
  isSample?: boolean;
}

export interface CabinSettings {
  langA: LanguageCode;
  langB: LanguageCode;
  swapEars: boolean;
  /** 1.0 = 100% hard stereo isolation, 0.7 = mild 30% bleed */
  stereoIsolation: number;
  speakingMode: SpeakingMode;
  engineMode: EngineMode;
  voiceForA: PresetVoice;
  voiceForB: PresetVoice;
  faceToFaceFlip: boolean;
  /** Keep false with Bluetooth earbuds so Android/iOS stay in A2DP Stereo instead of Phone Speaker Call Mode */
  echoCancellation: boolean;
  /** Client-side Web Audio voice-isolation DSP + adaptive noise gate (does not hijack Bluetooth speaker) */
  noiseFilterLevel: NoiseFilterLevel;
  inputDeviceId: string;
  outputDeviceId: string;
  glossary: GlossaryEntry[];
}

export const DEFAULT_CABIN_SETTINGS: CabinSettings = {
  langA: 'en',
  langB: 'vi',
  swapEars: false,
  stereoIsolation: 1,
  speakingMode: 'handsfree',
  engineMode: 'gemini-4-live-translate',
  voiceForA: 'Sulafat',
  voiceForB: 'vi-vn-csagent-3',
  faceToFaceFlip: false,
  echoCancellation: false,
  noiseFilterLevel: 'standard',
  inputDeviceId: 'default',
  outputDeviceId: 'default',
  glossary: [],
};

export type ConnectionState = 'idle' | 'connecting' | 'live' | 'error';

// Client -> Server WebSocket Protocol
export type ClientWsMessage =
  | {
      type: 'init';
      langA: LanguageCode;
      langB: LanguageCode;
      direction: CabinDirection;
      engineMode: EngineMode;
      voiceForA: PresetVoice;
      voiceForB: PresetVoice;
      glossary: GlossaryEntry[];
    }
  | {
      type: 'audio';
      /** Base64 encoded 16kHz 16-bit signed little-endian PCM */
      data: string;
      /** Which active direction the speaker is currently using */
      direction: CabinDirection;
    }
  | {
      type: 'set_direction';
      direction: CabinDirection;
    }
  | {
      type: 'update_glossary';
      glossary: GlossaryEntry[];
    }
  | {
      type: 'text_turn';
      text: string;
      direction: 'A_TO_B' | 'B_TO_A';
    }
  | {
      type: 'end_turn';
      direction: CabinDirection;
    };

// Server -> Client WebSocket Protocol
export type ServerWsMessage =
  | {
      type: 'ready';
      engineMode: EngineMode;
      model: string;
    }
  | {
      type: 'audio';
      /** Base64 encoded 24kHz 16-bit signed little-endian PCM */
      data: string;
      /** Direction tag if known deterministically by server (e.g. dual stream or manual direction) */
      direction: CabinDirection;
    }
  | {
      type: 'input_transcript';
      text: string;
      direction: CabinDirection;
    }
  | {
      type: 'output_transcript';
      text: string;
      direction: CabinDirection;
    }
  | {
      type: 'turn_complete';
      direction: CabinDirection;
    }
  | {
      type: 'interrupted';
      direction: CabinDirection;
    }
  | {
      type: 'error';
      code: string;
      message: string;
    };
