import {
  CabinDirection,
  EarChannel,
  getLanguageOption,
  GlossaryEntry,
  LanguageCode,
  SpeakerId,
  TranscriptEntry,
} from './cabin-types';

/**
 * Returns which physical earbud (left or right) a speaker wears.
 * Default: Person A = Left ear, Person B = Right ear.
 */
export function getSpeakerEar(speaker: SpeakerId, swapEars: boolean): EarChannel {
  if (speaker === 'A') {
    return swapEars ? 'right' : 'left';
  }
  return swapEars ? 'left' : 'right';
}

/**
 * Returns the destination earbud that should receive the translated audio.
 * - When A speaks (A_TO_B), B listens -> route to B's ear (Right by default).
 * - When B speaks (B_TO_A), A listens -> route to A's ear (Left by default).
 */
export function getTargetEarForDirection(
  direction: 'A_TO_B' | 'B_TO_A',
  swapEars: boolean
): EarChannel {
  const listener: SpeakerId = direction === 'A_TO_B' ? 'B' : 'A';
  return getSpeakerEar(listener, swapEars);
}

/**
 * Computes isolated stereo gains for Web Audio ChannelMergerNode(2).
 * isolation = 1.0 => strict cabin separation (1.0 on target ear, 0.0 on opposite ear).
 * isolation = 0.0 => mono balanced (1.0 on both ears).
 */
export function computeChannelGains(
  targetEar: EarChannel,
  isolation: number
): { leftGain: number; rightGain: number } {
  const clamped = Math.max(0, Math.min(1, isolation));
  const bleed = Number((1 - clamped).toFixed(4));
  if (targetEar === 'left') {
    return { leftGain: 1, rightGain: bleed };
  }
  return { leftGain: bleed, rightGain: 1 };
}

const VIETNAMESE_DIACRITIC_REGEX =
  /[ăâđêôơưàáảãạằắẳẵặầấẩẫậèéẻẽẹềếểễệìíỉĩịòóỏõọồốổỗộờớởỡợùúủũụừứửữựỳýỷỹỵ]/i;

const VIETNAMESE_WORDS = new Set([
  'toi', 'ban', 'khong', 'duoc', 'xin', 'chao', 'cam', 'on', 'vang', 'khach',
  'hang', 'chung', 'nay', 'voi', 'cua', 'nguoi', 'nghe', 'noi', 'tieng', 'viet',
  'anh', 'chi', 'em', 'muon', 'can', 'giup', 'hop', 'dong', 'gia', 'bao', 'nhieu',
]);

const ENGLISH_WORDS = new Set([
  'the', 'and', 'you', 'that', 'this', 'with', 'for', 'are', 'have', 'from',
  'hello', 'please', 'thank', 'thanks', 'would', 'could', 'should', 'can', 'will',
  'what', 'where', 'when', 'how', 'welcome', 'meeting', 'price', 'schedule', 'yes', 'no',
]);

const FRENCH_MARKERS = /[àâæçéèêëîïôœùûüÿ]/i;
const SPANISH_MARKERS = /[áéíñóúü¿¡]/i;
const GERMAN_MARKERS = /[äöüß]/i;
const JAPANESE_KANA = /[\u3040-\u30ff]/;
const KOREAN_HANGUL = /[\uac00-\ud7af]/;
const CJK_IDEOGRAPH = /[\u4e00-\u9fff]/;

function scoreLanguage(text: string, lang: LanguageCode): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;

  switch (lang) {
    case 'vi': {
      let score = 0;
      const matches = trimmed.match(new RegExp(VIETNAMESE_DIACRITIC_REGEX.source, 'gi'));
      if (matches) score += matches.length * 4;
      const words = trimmed.toLowerCase().split(/[^a-zà-ỹ]+/).filter(Boolean);
      for (const w of words) {
        if (VIETNAMESE_WORDS.has(w)) score += 2;
      }
      return score;
    }
    case 'en': {
      if (VIETNAMESE_DIACRITIC_REGEX.test(trimmed)) return 0;
      let score = 0;
      const words = trimmed.toLowerCase().split(/[^a-z']+/).filter(Boolean);
      for (const w of words) {
        if (ENGLISH_WORDS.has(w)) score += 3;
      }
      // Pure ASCII Latin words without diacritics get mild baseline score for English
      if (words.length > 0 && /^[a-z0-9\s.,?!'"-]+$/i.test(trimmed)) {
        score += 1;
      }
      return score;
    }
    case 'ja':
      return (trimmed.match(/[\u3040-\u30ff]/g)?.length ?? 0) * 5 +
        (CJK_IDEOGRAPH.test(trimmed) && JAPANESE_KANA.test(trimmed) ? 4 : 0);
    case 'ko':
      return (trimmed.match(/[\uac00-\ud7af]/g)?.length ?? 0) * 5;
    case 'zh':
      return JAPANESE_KANA.test(trimmed)
        ? 0
        : (trimmed.match(/[\u4e00-\u9fff]/g)?.length ?? 0) * 5;
    case 'fr':
      return (trimmed.match(new RegExp(FRENCH_MARKERS.source, 'gi'))?.length ?? 0) * 3;
    case 'es':
      return (trimmed.match(new RegExp(SPANISH_MARKERS.source, 'gi'))?.length ?? 0) * 3;
    case 'de':
      return (trimmed.match(new RegExp(GERMAN_MARKERS.source, 'gi'))?.length ?? 0) * 3;
    default:
      return 0;
  }
}

/**
 * Classifies a transcript fragment between two configured cabin languages.
 * Returns null if ambiguous.
 */
export function detectLanguageFromText(
  text: string,
  langA: LanguageCode,
  langB: LanguageCode
): LanguageCode | null {
  if (!text.trim() || langA === langB) return null;
  const scoreA = scoreLanguage(text, langA);
  const scoreB = scoreLanguage(text, langB);
  if (scoreA === 0 && scoreB === 0) return null;
  if (scoreA === scoreB) return null;
  return scoreA > scoreB ? langA : langB;
}

export interface AutoRouteDecision {
  speaker: SpeakerId;
  direction: 'A_TO_B' | 'B_TO_A';
  targetEar: EarChannel;
  sourceLang: LanguageCode;
  targetLang: LanguageCode;
}

/**
 * Determines speaker and destination earbud in Hands-Free Auto mode from live transcripts.
 * Prioritizes output translation language (what the interpreter spoke), then input transcript.
 */
export function resolveAutoRoute(
  inputText: string,
  outputText: string,
  langA: LanguageCode,
  langB: LanguageCode,
  swapEars: boolean
): AutoRouteDecision | null {
  const detectedOutput = detectLanguageFromText(outputText, langA, langB);
  if (detectedOutput === langB) {
    // Translated into B's language -> A spoke, route to B's ear
    return {
      speaker: 'A',
      direction: 'A_TO_B',
      targetEar: getTargetEarForDirection('A_TO_B', swapEars),
      sourceLang: langA,
      targetLang: langB,
    };
  }
  if (detectedOutput === langA) {
    // Translated into A's language -> B spoke, route to A's ear
    return {
      speaker: 'B',
      direction: 'B_TO_A',
      targetEar: getTargetEarForDirection('B_TO_A', swapEars),
      sourceLang: langB,
      targetLang: langA,
    };
  }

  const detectedInput = detectLanguageFromText(inputText, langA, langB);
  if (detectedInput === langA) {
    return {
      speaker: 'A',
      direction: 'A_TO_B',
      targetEar: getTargetEarForDirection('A_TO_B', swapEars),
      sourceLang: langA,
      targetLang: langB,
    };
  }
  if (detectedInput === langB) {
    return {
      speaker: 'B',
      direction: 'B_TO_A',
      targetEar: getTargetEarForDirection('B_TO_A', swapEars),
      sourceLang: langB,
      targetLang: langA,
    };
  }

  return null;
}

/**
 * Builds the strict simultaneous cabin interpreter system instruction for gemini-4-live.
 */
export function buildInterpreterSystemInstruction(params: {
  langA: LanguageCode;
  langB: LanguageCode;
  direction: CabinDirection;
  glossary: GlossaryEntry[];
}): string {
  const optA = getLanguageOption(params.langA);
  const optB = getLanguageOption(params.langB);

  let modeRule: string;
  if (params.direction === 'A_TO_B') {
    modeRule = `ACTIVE CHANNEL: Translate all spoken input from ${optA.nativeName} (${optA.code}) directly into natural spoken ${optB.nativeName} (${optB.code}).`;
  } else if (params.direction === 'B_TO_A') {
    modeRule = `ACTIVE CHANNEL: Translate all spoken input from ${optB.nativeName} (${optB.code}) directly into natural spoken ${optA.nativeName} (${optA.code}).`;
  } else {
    modeRule =
      `ACTIVE CHANNEL: Automatic bidirectional simultaneous interpretation.\n` +
      `- When you hear ${optA.nativeName}, immediately speak ONLY the natural ${optB.nativeName} translation.\n` +
      `- When you hear ${optB.nativeName}, immediately speak ONLY the natural ${optA.nativeName} translation.`;
  }

  const glossaryBlock =
    params.glossary.length > 0
      ? `\nMANDATORY GLOSSARY (always preserve these exact translations):\n` +
        params.glossary
          .map((g) => `- "${g.source}" <-> "${g.target}"${g.note ? ` (${g.note})` : ''}`)
          .join('\n')
      : '';

  return [
    `You are a professional real-time simultaneous cabin interpreter (phiên dịch viên cabin) operating between ${optA.nativeName} (Person A) and ${optB.nativeName} (Person B).`,
    modeRule,
    `STRICT INTERPRETER RULES:`,
    `1. Speak ONLY the translated utterance. NEVER reply as an assistant, NEVER answer questions, NEVER add commentary, preambles, apologies, or explanations like "They said..." or "Here is the translation".`,
    `2. Preserve speaker tone, register, politeness, numbers, names, and intent accurately.`,
    `3. Keep phrasing crisp and immediately speakable for real-time earbud listening.`,
    `4. Ignore background noise or unintelligible silence without speaking.`,
    glossaryBlock,
  ]
    .filter(Boolean)
    .join('\n');
}

/**
 * Formats transcript history into a clean timestamped bilingual plain-text report.
 */
export function formatTranscriptExport(
  entries: TranscriptEntry[],
  langA: LanguageCode,
  langB: LanguageCode
): string {
  const optA = getLanguageOption(langA);
  const optB = getLanguageOption(langB);
  const header = `CabinPair — Biên bản phiên dịch Cabin (${optA.nameVi} ↔ ${optB.nameVi})\nTổng số lượt nói: ${entries.length}\n${'='.repeat(56)}\n`;

  if (entries.length === 0) {
    return `${header}\n(Chưa có nội dung phiên dịch)\n`;
  }

  const body = entries
    .map((entry) => {
      const time = new Date(entry.timestamp).toLocaleTimeString('vi-VN', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      });
      const earLabel = entry.targetEar === 'left' ? 'Tai Trái (L)' : 'Tai Phải (R)';
      const srcOpt = getLanguageOption(entry.sourceLang);
      const tgtOpt = getLanguageOption(entry.targetLang);
      return [
        `[${time}] Người ${entry.speaker} (${srcOpt.shortCode} → ${tgtOpt.shortCode} · Phát ${earLabel})`,
        `  Gốc : ${entry.sourceText || '—'}`,
        `  Dịch: ${entry.translatedText || '—'}`,
      ].join('\n');
    })
    .join('\n\n');

  return `${header}\n${body}\n`;
}

export const SAMPLE_CABIN_TRANSCRIPTS: TranscriptEntry[] = [
  {
    id: 'sample-1',
    speaker: 'A',
    targetEar: 'right',
    sourceLang: 'en',
    targetLang: 'vi',
    sourceText: 'Good morning! Can we review the Q3 shipping timeline before signing?',
    translatedText: 'Chào buổi sáng! Chúng ta có thể xem lại tiến độ giao hàng quý 3 trước khi ký không?',
    timestamp: Date.now() - 180_000,
    isSample: true,
  },
  {
    id: 'sample-2',
    speaker: 'B',
    targetEar: 'left',
    sourceLang: 'vi',
    targetLang: 'en',
    sourceText: 'Được chứ, lô hàng đầu tiên sẽ rời cảng Hải Phòng vào thứ Sáu tuần sau theo điều kiện FOB.',
    translatedText: 'Of course, the first shipment will depart Haiphong port next Friday under FOB terms.',
    timestamp: Date.now() - 120_000,
    isSample: true,
  },
  {
    id: 'sample-3',
    speaker: 'A',
    targetEar: 'right',
    sourceLang: 'en',
    targetLang: 'vi',
    sourceText: 'That works well for our warehouse team. Please send the final invoice today.',
    translatedText: 'Lịch đó rất phù hợp với đội kho của chúng tôi. Vui lòng gửi hóa đơn cuối cùng trong hôm nay nhé.',
    timestamp: Date.now() - 60_000,
    isSample: true,
  },
];
