'use client';

import { useState } from 'react';
import {
  ArrowLeftRight,
  FlipVertical2,
  Loader2,
  Mic,
  Radio,
  Send,
  Smartphone,
  Square,
  VolumeX,
} from 'lucide-react';
import { AudioLevelBar } from './AudioLevelBar';
import {
  ConnectionState,
  EarChannel,
  EngineMode,
  getLanguageOption,
  LanguageCode,
  NoiseFilterLevel,
  SpeakerId,
  SpeakingMode,
} from '@/lib/cabin-types';

interface CenterHubBridgeProps {
  connectionState: ConnectionState;
  activeModel: string;
  engineMode: EngineMode;
  speakingMode: SpeakingMode;
  noiseFilterLevel: NoiseFilterLevel;
  langA: LanguageCode;
  langB: LanguageCode;
  earA: EarChannel;
  earB: EarChannel;
  swapEars: boolean;
  faceToFaceFlip: boolean;
  micLevel: number;
  elapsedSeconds: number;
  errorMessage: string | null;
  micWarning: string | null;
  audioOutputState: AudioContextState | 'uninitialized';
  liveRouteEar: EarChannel | null;
  onStartSession: () => void;
  onStopSession: () => void;
  onStopAudio: () => void;
  onUnlockAudio: () => void;
  onChangeSpeakingMode: (mode: SpeakingMode) => void;
  onChangeNoiseFilter: (level: NoiseFilterLevel) => void;
  onSwapLanguages: () => void;
  onToggleSwapEars: () => void;
  onToggleFlip: () => void;
  onSendQuickPhrase: (speaker: SpeakerId, text: string) => void;
}

function formatClock(totalSeconds: number): string {
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function CenterHubBridge({
  connectionState,
  activeModel,
  engineMode,
  speakingMode,
  noiseFilterLevel,
  langA,
  langB,
  earA,
  earB,
  swapEars,
  faceToFaceFlip,
  micLevel,
  elapsedSeconds,
  errorMessage,
  micWarning,
  audioOutputState,
  liveRouteEar,
  onStartSession,
  onStopSession,
  onStopAudio,
  onUnlockAudio,
  onChangeSpeakingMode,
  onChangeNoiseFilter,
  onSwapLanguages,
  onToggleSwapEars,
  onToggleFlip,
  onSendQuickPhrase,
}: CenterHubBridgeProps) {
  const [quickSpeaker, setQuickSpeaker] = useState<SpeakerId>('A');
  const [quickText, setQuickText] = useState('');

  const nextNoiseFilter: NoiseFilterLevel =
    noiseFilterLevel === 'standard'
      ? 'strong'
      : noiseFilterLevel === 'strong'
        ? 'off'
        : 'standard';

  const noiseFilterLabel =
    noiseFilterLevel === 'strong'
      ? 'Lọc ồn: Mạnh'
      : noiseFilterLevel === 'standard'
        ? 'Lọc ồn: Chuẩn'
        : 'Lọc ồn: Tắt';

  const isLive = connectionState === 'live';
  const isConnecting = connectionState === 'connecting';
  const optA = getLanguageOption(langA);
  const optB = getLanguageOption(langB);

  const handleQuickSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickText.trim() || !isLive) return;
    onSendQuickPhrase(quickSpeaker, quickText);
    setQuickText('');
  };

  return (
    <section
      aria-label="Trạm trung tâm điện thoại và điều khiển phiên Cabin"
      className="rounded-2xl border border-[#DCE2EA] bg-white p-5"
    >
      {/* Hub Header & Live Routing Topology */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#11161D] text-white">
            <Smartphone className="h-5 w-5" aria-hidden="true" />
          </div>
          <div>
            <h2 className="font-display text-base font-bold tracking-tight text-[#11161D]">
              Trạm trung tâm Cabin
            </h2>
            <p className="text-xs text-[#526071]">
              {earA === 'left' ? 'Tai Trái (A)' : 'Tai Phải (A)'}: {optA.shortCode}
              {' ⇄ '}
              {earB === 'right' ? 'Tai Phải (B)' : 'Tai Trái (B)'}: {optB.shortCode}
              {' · '}
              <span className="font-mono">{activeModel}</span>
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3 text-xs text-[#526071]">
          <span className="font-medium text-[#11161D]">
            {isLive
              ? liveRouteEar
                ? `Đang phát ${liveRouteEar === 'left' ? 'Tai Trái (L)' : 'Tai Phải (R)'}`
                : 'Đang phiên dịch trực tiếp'
              : isConnecting
                ? 'Đang kết nối Gemini Live...'
                : connectionState === 'error'
                  ? 'Lỗi kết nối'
                  : 'Sẵn sàng kết nối'}
          </span>
          {isLive && (
            <>
              <span aria-hidden="true">·</span>
              <span className="font-mono font-medium text-[#0F8A5F] tabular-nums">
                {formatClock(elapsedSeconds)}
              </span>
            </>
          )}
        </div>
      </div>

      {/* Main CTA & Mic Meter Row */}
      <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center">
        {isLive ? (
          <button
            type="button"
            onClick={onStopSession}
            className="inline-flex min-h-[52px] flex-1 items-center justify-center gap-2 rounded-xl bg-[#11161D] px-5 text-sm font-semibold text-white transition-colors hover:bg-[#242D3B] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#11161D] whitespace-nowrap"
          >
            <Square className="h-4 w-4 shrink-0 fill-current" aria-hidden="true" />
            <span>Kết thúc phiên Cabin</span>
          </button>
        ) : (
          <button
            type="button"
            disabled={isConnecting}
            onClick={onStartSession}
            className="inline-flex min-h-[52px] flex-1 items-center justify-center gap-2 rounded-xl bg-[#1D5BFF] px-5 text-sm font-semibold text-white transition-colors hover:bg-[#174AD4] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1D5BFF] disabled:cursor-wait disabled:opacity-75 whitespace-nowrap"
          >
            {isConnecting ? (
              <>
                <Loader2 className="h-4.5 w-4.5 shrink-0 animate-spin" aria-hidden="true" />
                <span>Đang thiết lập kênh dịch...</span>
              </>
            ) : (
              <>
                <Radio className="h-4.5 w-4.5 shrink-0" aria-hidden="true" />
                <span>Bắt đầu phiên dịch Cabin</span>
              </>
            )}
          </button>
        )}

        {isLive && (
          <button
            type="button"
            onClick={onStopAudio}
            aria-label="Ngắt âm thanh đang phát ra tai nghe"
            className="inline-flex min-h-[52px] shrink-0 items-center justify-center gap-2 rounded-xl border border-[#DCE2EA] bg-[#F6F7F9] px-4 text-xs font-semibold text-[#11161D] transition-colors hover:bg-[#EAEFF5] whitespace-nowrap"
          >
            <VolumeX className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Ngắt âm đang phát</span>
          </button>
        )}
      </div>

      {/* Mode Switch & Hardware Ergonomic Controls */}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-2.5 border-t border-[#ECEFF3] pt-3.5">
        {/* Speaking Mode Segmented Control */}
        <div
          role="group"
          aria-label="Chế độ thu âm phiên dịch"
          className="inline-grid grid-cols-2 rounded-xl bg-[#ECEFF3] p-1"
        >
          <button
            type="button"
            onClick={() => onChangeSpeakingMode('handsfree')}
            aria-pressed={speakingMode === 'handsfree'}
            className={`min-h-[38px] rounded-lg px-3 text-xs font-semibold transition-colors whitespace-nowrap ${
              speakingMode === 'handsfree'
                ? 'bg-white text-[#11161D] shadow-xs'
                : 'text-[#526071] hover:text-[#11161D]'
            }`}
          >
            Rảnh tay tự động
          </button>
          <button
            type="button"
            onClick={() => onChangeSpeakingMode('manual')}
            aria-pressed={speakingMode === 'manual'}
            className={`min-h-[38px] rounded-lg px-3 text-xs font-semibold transition-colors whitespace-nowrap ${
              speakingMode === 'manual'
                ? 'bg-white text-[#11161D] shadow-xs'
                : 'text-[#526071] hover:text-[#11161D]'
            }`}
          >
            Chạm chọn A / B
          </button>
        </div>

        {/* Utility Hardware Actions */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={isLive}
            onClick={onSwapLanguages}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[#DCE2EA] bg-white px-2.5 text-xs font-medium text-[#11161D] transition-colors hover:bg-[#F6F7F9] disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap"
          >
            <ArrowLeftRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>Đảo {optA.shortCode} ⇄ {optB.shortCode}</span>
          </button>

          <button
            type="button"
            onClick={onToggleSwapEars}
            aria-pressed={swapEars}
            className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border px-2.5 text-xs font-medium transition-colors whitespace-nowrap ${
              swapEars
                ? 'border-[#11161D] bg-[#11161D] text-white'
                : 'border-[#DCE2EA] bg-white text-[#11161D] hover:bg-[#F6F7F9]'
            }`}
          >
            <span>Đảo tai L / R</span>
          </button>

          <button
            type="button"
            onClick={onToggleFlip}
            aria-pressed={faceToFaceFlip}
            className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border px-2.5 text-xs font-medium transition-colors whitespace-nowrap ${
              faceToFaceFlip
                ? 'border-[#11161D] bg-[#11161D] text-white'
                : 'border-[#DCE2EA] bg-white text-[#11161D] hover:bg-[#F6F7F9]'
            }`}
          >
            <FlipVertical2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>Xoay 180°</span>
          </button>
        </div>
      </div>

      {/* Live Phone Microphone Pickup Meter + Live Noise Filter Toggle */}
      <div className="mt-3.5 flex flex-wrap items-center justify-between gap-2.5 rounded-xl bg-[#F6F7F9] px-3.5 py-2.5">
        <div className="flex items-center gap-2 text-xs font-medium text-[#526071]">
          <Mic className="h-3.5 w-3.5 shrink-0 text-[#11161D]" aria-hidden="true" />
          <span>Micro trung tâm (16 kHz)</span>
          <span aria-hidden="true">·</span>
          <button
            type="button"
            onClick={() => onChangeNoiseFilter(nextNoiseFilter)}
            title="Chạm để đổi mức lọc tạp âm trực tiếp"
            className={`font-semibold underline decoration-dotted underline-offset-2 transition-colors whitespace-nowrap ${
              noiseFilterLevel === 'off'
                ? 'text-[#788596] hover:text-[#11161D]'
                : 'text-[#0F8A5F] hover:text-[#0B6B49]'
            }`}
          >
            {noiseFilterLabel}
          </button>
        </div>
        <AudioLevelBar
          level={micLevel}
          tone={isLive ? 'live' : 'neutral'}
          label="Cường độ thu âm micro trung tâm"
          bars={14}
        />
      </div>

      {/* Suspended Browser AudioContext 1-Tap Unlock Banner */}
      {isLive && audioOutputState === 'suspended' && (
        <div className="mt-3.5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#1D5BFF]/30 bg-[#EEF3FF] px-4 py-3 text-xs text-[#1443BF]">
          <span>Trình duyệt đang tạm khóa âm thanh đầu ra tai nghe.</span>
          <button
            type="button"
            onClick={onUnlockAudio}
            className="min-h-[38px] rounded-lg bg-[#1D5BFF] px-3.5 text-xs font-semibold text-white hover:bg-[#174AD4] whitespace-nowrap"
          >
            Bật âm thanh tai nghe
          </button>
        </div>
      )}

      {/* Error & Warning Feedback */}
      {errorMessage && (
        <div
          role="alert"
          className="mt-3.5 rounded-xl border border-[#F2C6B8] bg-[#FFF5F2] px-4 py-3 text-xs leading-relaxed text-[#9C2B0E]"
        >
          <p className="font-semibold">Không thể tiếp tục phiên dịch</p>
          <p className="mt-0.5">{errorMessage}</p>
        </div>
      )}

      {micWarning && !errorMessage && (
        <div
          role="status"
          className="mt-3.5 rounded-xl border border-[#E6D6A8] bg-[#FFFBEB] px-4 py-3 text-xs leading-relaxed text-[#7A5700]"
        >
          {micWarning}
        </div>
      )}

      {/* Quick Text Turn to Live API (available in both Dual-Stream Translate and Gemini 4 Live) */}
      {isLive && (
        <form
          onSubmit={handleQuickSubmit}
          data-engine={engineMode}
          className="mt-3.5 flex flex-col gap-2 border-t border-[#ECEFF3] pt-3.5 sm:flex-row sm:items-center"
        >
          <label htmlFor="quick-phrase-input" className="sr-only">
            Gửi câu nói trực tiếp tới Gemini Live để phát qua tai nghe
          </label>
          <select
            aria-label="Chọn người gửi câu nhanh"
            value={quickSpeaker}
            onChange={(e) => setQuickSpeaker(e.target.value as SpeakerId)}
            className="min-h-[44px] rounded-xl border border-[#DCE2EA] bg-[#F6F7F9] px-3 text-xs font-semibold text-[#11161D] focus:border-[#1D5BFF] focus:bg-white focus:outline-none"
          >
            <option value="A">
              Người A ({optA.shortCode} → {earB === 'right' ? 'Tai Phải' : 'Tai Trái'})
            </option>
            <option value="B">
              Người B ({optB.shortCode} → {earA === 'left' ? 'Tai Trái' : 'Tai Phải'})
            </option>
          </select>
          <input
            id="quick-phrase-input"
            type="text"
            value={quickText}
            onChange={(e) => setQuickText(e.target.value)}
            placeholder={
              quickSpeaker === 'A'
                ? `Nhập nhanh câu ${optA.nameVi} để phát sang tai Người B...`
                : `Nhập nhanh câu ${optB.nameVi} để phát sang tai Người A...`
            }
            className="min-h-[44px] flex-1 rounded-xl border border-[#DCE2EA] bg-[#F6F7F9] px-3.5 text-sm text-[#11161D] placeholder:text-[#788596] focus:border-[#1D5BFF] focus:bg-white focus:outline-none"
          />
          <button
            type="submit"
            disabled={!quickText.trim()}
            className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 rounded-xl bg-[#11161D] px-4 text-xs font-semibold text-white transition-colors hover:bg-[#242D3B] disabled:opacity-45 whitespace-nowrap"
          >
            <Send className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>Dịch & Phát</span>
          </button>
        </form>
      )}
    </section>
  );
}
