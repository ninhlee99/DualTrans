'use client';

import { Headphones, Mic, MicOff, Volume2 } from 'lucide-react';
import { AudioLevelBar } from './AudioLevelBar';
import {
  ConnectionState,
  EarChannel,
  getLanguageOption,
  LanguageCode,
  SpeakerId,
  SpeakingMode,
  SUPPORTED_LANGUAGES,
} from '@/lib/cabin-types';

interface SpeakerDeckProps {
  speaker: SpeakerId;
  ear: EarChannel;
  ownLanguage: LanguageCode;
  partnerLanguage: LanguageCode;
  partnerEar: EarChannel;
  connectionState: ConnectionState;
  speakingMode: SpeakingMode;
  isActiveSpeaker: boolean;
  isReceivingTranslation: boolean;
  earOutputLevel: number;
  isTestingEar: boolean;
  flipped180?: boolean;
  onLanguageChange: (lang: LanguageCode) => void;
  onSelectSpeaker: () => void;
  onReleaseSpeaker: () => void;
  onTestEar: () => void;
}

export function SpeakerDeck({
  speaker,
  ear,
  ownLanguage,
  partnerLanguage,
  partnerEar,
  connectionState,
  speakingMode,
  isActiveSpeaker,
  isReceivingTranslation,
  earOutputLevel,
  isTestingEar,
  flipped180 = false,
  onLanguageChange,
  onSelectSpeaker,
  onReleaseSpeaker,
  onTestEar,
}: SpeakerDeckProps) {
  const isLeft = ear === 'left';
  const ownOpt = getLanguageOption(ownLanguage);
  const partnerOpt = getLanguageOption(partnerLanguage);
  const partnerSpeaker = speaker === 'A' ? 'B' : 'A';
  const earName = isLeft ? 'Tai Trái (L)' : 'Tai Phải (R)';
  const partnerEarName = partnerEar === 'left' ? 'Tai Trái (L)' : 'Tai Phải (R)';
  const panCode = isLeft ? '-1.0 L' : '+1.0 R';
  const isLive = connectionState === 'live';

  const accentText = isLeft ? 'text-[#1D5BFF]' : 'text-[#D94E1F]';
  const activeBorder = isActiveSpeaker
    ? isLeft
      ? 'border-[#1D5BFF] ring-2 ring-[#1D5BFF]/15'
      : 'border-[#D94E1F] ring-2 ring-[#D94E1F]/15'
    : isReceivingTranslation || isTestingEar
      ? isLeft
        ? 'border-[#1D5BFF]/60'
        : 'border-[#D94E1F]/60'
      : 'border-[#DCE2EA]';

  const activeCtaBg = isLeft
    ? 'bg-[#1D5BFF] hover:bg-[#174AD4] text-white'
    : 'bg-[#D94E1F] hover:bg-[#BA4118] text-white';

  const idleCtaBg = isLeft
    ? 'bg-[#EEF3FF] hover:bg-[#E1EAFF] text-[#1443BF]'
    : 'bg-[#FFF2EC] hover:bg-[#FFE5D8] text-[#A83813]';

  return (
    <section
      aria-label={`Kênh Người ${speaker} — ${earName}`}
      className={`flex h-full flex-col justify-between rounded-2xl border bg-white p-4 transition-all duration-150 sm:p-5 ${activeBorder} ${
        flipped180 ? 'rotate-180' : ''
      }`}
    >
      <div>
        {/* Top unboxed channel metadata row */}
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs font-medium text-[#526071]">
              <span className={`font-semibold ${accentText}`}>{earName}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">{panCode}</span>
              <span aria-hidden="true">·</span>
              <span>Người {speaker}</span>
            </div>
            <h2 className="mt-0.5 font-display text-lg font-bold text-[#11161D]">
              {ownOpt.nameVi}
            </h2>
          </div>

          <button
            type="button"
            onClick={onTestEar}
            aria-label={`Thử âm thanh ${earName} của Người ${speaker}`}
            className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-xl border border-[#DCE2EA] bg-[#F6F7F9] px-3 text-xs font-medium text-[#11161D] transition-colors hover:bg-[#EAEFF5] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1D5BFF] whitespace-nowrap"
          >
            <Volume2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>{isTestingEar ? 'Đang phát...' : 'Thử tai'}</span>
          </button>
        </div>

        {/* Language selector & Earbud Output Meter */}
        <div className="mt-3.5 space-y-3">
          <div>
            <label
              htmlFor={`lang-select-${speaker}`}
              className="block text-xs font-medium text-[#526071]"
            >
              Ngôn ngữ Người {speaker} nói
            </label>
            <select
              id={`lang-select-${speaker}`}
              value={ownLanguage}
              disabled={isLive}
              onChange={(e) => onLanguageChange(e.target.value as LanguageCode)}
              className="mt-1.5 min-h-[42px] w-full rounded-xl border border-[#DCE2EA] bg-[#F6F7F9] px-3 text-sm font-medium text-[#11161D] transition-colors focus:border-[#1D5BFF] focus:bg-white focus:outline-none disabled:cursor-not-allowed disabled:opacity-60"
            >
              {SUPPORTED_LANGUAGES.map((lang) => (
                <option key={lang.code} value={lang.code}>
                  {lang.nameVi} ({lang.nativeName})
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-col justify-between rounded-xl bg-[#F6F7F9] px-3.5 py-2.5">
            <div className="flex items-center justify-between gap-2 text-xs text-[#526071]">
              <span className="inline-flex items-center gap-1.5 font-medium">
                <Headphones className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                Âm lượng {earName}
              </span>
              <span className="font-mono text-[11px] tabular-nums">
                {Math.round(earOutputLevel * 100)}%
              </span>
            </div>
            <div className="mt-2">
              <AudioLevelBar
                level={earOutputLevel}
                tone={isLeft ? 'left' : 'right'}
                label={`Mức âm thanh ${earName}`}
                bars={12}
              />
            </div>
          </div>
        </div>

        {/* Routing explanation sentence */}
        <p className="mt-3 text-xs leading-relaxed text-[#526071]">
          Nói <strong className="font-semibold text-[#11161D]">{ownOpt.nameVi}</strong>
          {' → '}Người {partnerSpeaker} nghe{' '}
          <strong className="font-semibold text-[#11161D]">{partnerOpt.nameVi}</strong> qua{' '}
          <strong className="font-semibold text-[#11161D]">{partnerEarName}</strong>.
        </p>
      </div>

      {/* Primary speaker action control */}
      <div className="mt-4">
        {speakingMode === 'manual' ? (
          <button
            type="button"
            disabled={!isLive}
            onClick={() => {
              if (isActiveSpeaker) {
                onReleaseSpeaker();
              } else {
                onSelectSpeaker();
              }
            }}
            aria-pressed={isActiveSpeaker}
            className={`flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl px-3.5 text-xs font-semibold transition-all duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1D5BFF] disabled:cursor-not-allowed disabled:opacity-55 sm:text-sm ${
              isActiveSpeaker ? activeCtaBg : idleCtaBg
            }`}
          >
            {isActiveSpeaker ? (
              <>
                <Mic className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span className="truncate">
                  Đang nói ({ownOpt.shortCode}) — Chạm để dừng
                </span>
              </>
            ) : (
              <>
                <MicOff className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span className="truncate">
                  {isLive
                    ? `Chạm để Người ${speaker} nói`
                    : `Kênh Người ${speaker} (Chờ phiên)`}
                </span>
              </>
            )}
          </button>
        ) : (
          <div className="flex min-h-[48px] items-center justify-between gap-2 rounded-xl border border-[#E4E8EE] bg-[#F6F7F9] px-3.5 text-xs text-[#526071]">
            <span className="truncate font-medium text-[#11161D]">
              {isLive
                ? isReceivingTranslation
                  ? `Đang phát ${ownOpt.nameVi} vào ${earName}`
                  : `Tự động lắng nghe ${ownOpt.nameVi}`
                : 'Rảnh tay — Tự nhận ngôn ngữ'}
            </span>
            <span className="font-mono text-[11px] font-medium text-[#526071] whitespace-nowrap shrink-0">
              {ownOpt.shortCode} ↔ {partnerOpt.shortCode}
            </span>
          </div>
        )}
      </div>
    </section>
  );
}
