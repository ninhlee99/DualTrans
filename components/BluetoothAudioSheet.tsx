'use client';

import { Bluetooth, Headphones, RefreshCw, Sliders, Volume2 } from 'lucide-react';
import { AudioLevelBar } from './AudioLevelBar';
import { computeChannelGains, getSpeakerEar } from '@/lib/cabin-router';
import {
  CabinSettings,
  EarChannel,
  EngineMode,
  getLanguageOption,
  NoiseFilterLevel,
  PRESET_VOICES,
  PresetVoice,
} from '@/lib/cabin-types';
import { AudioDeviceInfo } from '@/lib/stereo-audio-engine';

interface BluetoothAudioSheetProps {
  settings: CabinSettings;
  isLive: boolean;
  leftMeter: number;
  rightMeter: number;
  testingEar: EarChannel | null;
  inputDevices: AudioDeviceInfo[];
  outputDevices: AudioDeviceInfo[];
  supportsSinkId: boolean;
  onUpdateSettings: (patch: Partial<CabinSettings>) => void;
  onTestEar: (ear: EarChannel) => void;
  onRefreshDevices: () => void;
}

export function BluetoothAudioSheet({
  settings,
  isLive,
  leftMeter,
  rightMeter,
  testingEar,
  inputDevices,
  outputDevices,
  supportsSinkId,
  onUpdateSettings,
  onTestEar,
  onRefreshDevices,
}: BluetoothAudioSheetProps) {
  const earA = getSpeakerEar('A', settings.swapEars);
  const earB = getSpeakerEar('B', settings.swapEars);
  const optA = getLanguageOption(settings.langA);
  const optB = getLanguageOption(settings.langB);
  const leftGains = computeChannelGains('left', settings.stereoIsolation);
  const bluetoothDetected = [...inputDevices, ...outputDevices].some(
    (d) => d.isLikelyBluetooth
  );

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      {/* Left Column: Stereo Earbud Calibration & Separation */}
      <section
        aria-label="Hiệu chỉnh tai nghe Bluetooth trái phải"
        className="rounded-2xl border border-[#DCE2EA] bg-white p-6 lg:col-span-7"
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="font-display text-lg font-bold tracking-tight text-[#11161D]">
              Kiểm tra tách kênh Bluetooth (Trái / Phải)
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-[#526071]">
              Đeo mỗi bên tai nghe cho một người, sau đó nhấn từng nút thử bên dưới để xác
              nhận âm thanh chỉ phát đúng vào tai tương ứng.
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#526071]">
            <Bluetooth className="h-3.5 w-3.5 text-[#1D5BFF]" aria-hidden="true" />
            {bluetoothDetected ? 'Đã nhận thiết bị Bluetooth' : 'Đang dùng âm thanh hệ thống'}
          </span>
        </div>

        {/* Side-by-side L / R Test Cards */}
        <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="rounded-xl border border-[#DCE2EA] bg-[#F8FAFF] p-4">
            <div className="flex items-center justify-between text-xs text-[#526071]">
              <span className="font-semibold text-[#1D5BFF]">Tai Trái (L · -1.0)</span>
              <span className="font-mono tabular-nums">
                {earA === 'left' ? `Người A (${optA.shortCode})` : `Người B (${optB.shortCode})`}
              </span>
            </div>
            <p className="mt-2 text-xs leading-relaxed text-[#526071]">
              Nghe bản dịch{' '}
              <strong className="font-semibold text-[#11161D]">
                {earA === 'left' ? optA.nameVi : optB.nameVi}
              </strong>{' '}
              khi đối phương nói.
            </p>
            <div className="mt-3">
              <AudioLevelBar
                level={leftMeter}
                tone="left"
                label="Mức kiểm thử Tai Trái"
                bars={12}
              />
            </div>
            <button
              type="button"
              onClick={() => onTestEar('left')}
              className="mt-4 inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-[#1D5BFF] px-4 text-xs font-semibold text-white transition-colors hover:bg-[#174AD4] whitespace-nowrap"
            >
              <Volume2 className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{testingEar === 'left' ? 'Đang phát Tai Trái...' : 'Phát chuông thử Tai Trái'}</span>
            </button>
          </div>

          <div className="rounded-xl border border-[#DCE2EA] bg-[#FFF8F5] p-4">
            <div className="flex items-center justify-between text-xs text-[#526071]">
              <span className="font-semibold text-[#D94E1F]">Tai Phải (R · +1.0)</span>
              <span className="font-mono tabular-nums">
                {earB === 'right' ? `Người B (${optB.shortCode})` : `Người A (${optA.shortCode})`}
              </span>
            </div>
            <p className="mt-2 text-xs leading-relaxed text-[#526071]">
              Nghe bản dịch{' '}
              <strong className="font-semibold text-[#11161D]">
                {earB === 'right' ? optB.nameVi : optA.nameVi}
              </strong>{' '}
              khi đối phương nói.
            </p>
            <div className="mt-3">
              <AudioLevelBar
                level={rightMeter}
                tone="right"
                label="Mức kiểm thử Tai Phải"
                bars={12}
              />
            </div>
            <button
              type="button"
              onClick={() => onTestEar('right')}
              className="mt-4 inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-[#D94E1F] px-4 text-xs font-semibold text-white transition-colors hover:bg-[#BA4118] whitespace-nowrap"
            >
              <Volume2 className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{testingEar === 'right' ? 'Đang phát Tai Phải...' : 'Phát chuông thử Tai Phải'}</span>
            </button>
          </div>
        </div>

        {/* Stereo Isolation Control */}
        <div className="mt-6 border-t border-[#ECEFF3] pt-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label
              htmlFor="stereo-isolation-slider"
              className="inline-flex items-center gap-2 text-sm font-semibold text-[#11161D]"
            >
              <Sliders className="h-4 w-4 text-[#526071]" aria-hidden="true" />
              Độ tách kênh Stereo (Cabin Isolation)
            </label>
            <span className="text-xs font-semibold text-[#11161D]">
              <span className="font-mono tabular-nums">
                {Math.round(settings.stereoIsolation * 100)}%
              </span>{' '}
              tách kênh
            </span>
          </div>
          <input
            id="stereo-isolation-slider"
            type="range"
            min={0}
            max={100}
            step={5}
            value={Math.round(settings.stereoIsolation * 100)}
            onChange={(e) =>
              onUpdateSettings({ stereoIsolation: Number(e.target.value) / 100 })
            }
            className="mt-3 h-2 w-full cursor-pointer accent-[#1D5BFF]"
          />
          <div className="mt-2 flex items-center justify-between text-xs text-[#526071] tabular-nums">
            <span>0% (Nghe cả 2 tai)</span>
            <span>
              Kênh chính {Math.round(leftGains.leftGain * 100)}% · Kênh đối diện{' '}
              {Math.round(leftGains.rightGain * 100)}%
            </span>
            <span>100% (Tách tuyệt đối)</span>
          </div>
        </div>

        {/* Swap L / R Hardware Toggle */}
        <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-[#F6F7F9] px-4 py-3.5">
          <div>
            <p className="text-sm font-semibold text-[#11161D]">
              Hoán đổi tai đeo Trái ⇄ Phải
            </p>
            <p className="mt-0.5 text-xs text-[#526071]">
              Hiện tại: Người A đeo {earA === 'left' ? 'Tai Trái (L)' : 'Tai Phải (R)'} ·
              Người B đeo {earB === 'right' ? 'Tai Phải (R)' : 'Tai Trái (L)'}.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onUpdateSettings({ swapEars: !settings.swapEars })}
            aria-pressed={settings.swapEars}
            className={`min-h-[44px] rounded-xl px-4 text-xs font-semibold transition-colors whitespace-nowrap ${
              settings.swapEars
                ? 'bg-[#11161D] text-white'
                : 'border border-[#DCE2EA] bg-white text-[#11161D] hover:bg-[#EAEFF5]'
            }`}
          >
            {settings.swapEars ? 'Đang đảo kênh (R / L)' : 'Đảo tai Trái / Phải'}
          </button>
        </div>
      </section>

      {/* Right Column: Hardware Devices & Live API Engine Settings */}
      <section
        aria-label="Thiết bị âm thanh và cấu hình Gemini Live"
        className="rounded-2xl border border-[#DCE2EA] bg-white p-6 lg:col-span-5"
      >
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-display text-lg font-bold tracking-tight text-[#11161D]">
            Thiết bị &amp; Động cơ dịch
          </h2>
          <button
            type="button"
            onClick={onRefreshDevices}
            aria-label="Làm mới danh sách thiết bị âm thanh"
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[#DCE2EA] bg-[#F6F7F9] px-3 text-xs font-medium text-[#11161D] hover:bg-[#EAEFF5] whitespace-nowrap"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Quét lại</span>
          </button>
        </div>

        {/* Input / Output Device Selectors */}
        <div className="mt-5 space-y-4">
          <div>
            <label
              htmlFor="audio-input-select"
              className="block text-xs font-medium text-[#526071]"
            >
              Micro thu âm trung tâm
            </label>
            <select
              id="audio-input-select"
              value={settings.inputDeviceId}
              disabled={isLive}
              onChange={(e) => onUpdateSettings({ inputDeviceId: e.target.value })}
              className="mt-1.5 min-h-[44px] w-full rounded-xl border border-[#DCE2EA] bg-[#F6F7F9] px-3 text-sm text-[#11161D] focus:border-[#1D5BFF] focus:bg-white focus:outline-none disabled:opacity-60"
            >
              <option value="default">Mặc định (Micro điện thoại / Thiết bị hiện tại)</option>
              {inputDevices.map((d) => (
                <option key={d.deviceId} value={d.deviceId}>
                  {d.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="audio-output-select"
              className="block text-xs font-medium text-[#526071]"
            >
              Tai nghe Bluetooth phát đầu ra Stereo
            </label>
            <select
              id="audio-output-select"
              value={settings.outputDeviceId}
              disabled={!supportsSinkId}
              onChange={(e) => onUpdateSettings({ outputDeviceId: e.target.value })}
              className="mt-1.5 min-h-[44px] w-full rounded-xl border border-[#DCE2EA] bg-[#F6F7F9] px-3 text-sm text-[#11161D] focus:border-[#1D5BFF] focus:bg-white focus:outline-none disabled:opacity-60"
            >
              <option value="default">Mặc định hệ thống (Tai nghe Bluetooth đang kết nối)</option>
              {outputDevices.map((d) => (
                <option key={d.deviceId} value={d.deviceId}>
                  {d.label}
                </option>
              ))}
            </select>
            <p className="mt-1.5 text-[11px] leading-relaxed text-[#526071]">
              {supportsSinkId
                ? 'Chọn trực tiếp tai nghe Bluetooth làm đầu ra để khóa âm thanh Stereo Trái/Phải vào tai nghe thay vì loa điện thoại.'
                : 'Trên iOS/Safari, kết nối tai nghe Bluetooth trong Cài đặt hệ thống và giữ tắt Chống vọng loa ngoài để âm thanh phát thẳng ra tai nghe.'}
            </p>
          </div>

          {/* Client-side Voice Isolation DSP + Adaptive Noise Gate (Works live, keeps Bluetooth A2DP!) */}
          <div className="rounded-xl bg-[#F6F7F9] px-3.5 py-3">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-semibold text-[#11161D]">
                Bộ lọc tạp âm môi trường (DSP + Noise Gate)
              </p>
              <span className="text-[11px] font-medium text-[#0F8A5F]">
                Đổi trực tiếp
              </span>
            </div>
            <p className="mt-0.5 text-[11px] leading-relaxed text-[#526071]">
              Cắt tiếng quạt, gió, tạp âm nền và giúp giọng nói ngắt câu dứt khoát để dịch sát thời gian thực.
            </p>
            <div
              role="group"
              aria-label="Mức lọc tạp âm môi trường"
              className="mt-2.5 grid grid-cols-3 gap-1 rounded-xl bg-[#E6EBF2] p-1"
            >
              {(
                [
                  { id: 'off' as NoiseFilterLevel, label: 'Tắt' },
                  { id: 'standard' as NoiseFilterLevel, label: 'Tiêu chuẩn' },
                  { id: 'strong' as NoiseFilterLevel, label: 'Mạnh (Ồn)' },
                ] as const
              ).map((item) => {
                const active = settings.noiseFilterLevel === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => onUpdateSettings({ noiseFilterLevel: item.id })}
                    className={`min-h-[38px] rounded-lg px-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-white text-[#11161D] shadow-xs'
                        : 'text-[#526071] hover:text-[#11161D]'
                    }`}
                  >
                    {item.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Echo Cancellation / Bluetooth A2DP Protection Toggle */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-[#F6F7F9] px-3.5 py-3">
            <div className="min-w-0 flex-1">
              <p className="text-xs font-semibold text-[#11161D]">
                Chống vọng loa ngoài (Echo Cancellation)
              </p>
              <p className="mt-0.5 text-[11px] leading-relaxed text-[#526071]">
                Nên <strong>Tắt</strong> khi đeo tai nghe Bluetooth để Android/iOS không tự chuyển âm thanh ra loa điện thoại.
              </p>
            </div>
            <button
              type="button"
              disabled={isLive}
              aria-pressed={settings.echoCancellation}
              onClick={() =>
                onUpdateSettings({ echoCancellation: !settings.echoCancellation })
              }
              className={`min-h-[44px] shrink-0 rounded-xl px-3.5 text-xs font-semibold transition-colors disabled:opacity-60 whitespace-nowrap ${
                settings.echoCancellation
                  ? 'bg-[#11161D] text-white'
                  : 'border border-[#DCE2EA] bg-white text-[#11161D] hover:bg-[#EAEFF5]'
              }`}
            >
              {settings.echoCancellation ? 'Đang bật (Loa ngoài)' : 'Đang tắt (Bluetooth)'}
            </button>
          </div>
        </div>

        {/* Live API Engine Choice */}
        <div className="mt-6 border-t border-[#ECEFF3] pt-5">
          <div className="flex items-center gap-2 text-xs font-semibold text-[#11161D]">
            <Headphones className="h-4 w-4 text-[#526071]" aria-hidden="true" />
            <span>Động cơ Gemini Live API</span>
          </div>

          <div className="mt-3 space-y-2.5">
            {(
              [
                {
                  id: 'gemini-4-live-translate' as EngineMode,
                  title: 'Gemini 4 Live Translate (Song luồng — Khuyên dùng)',
                  desc: 'Mở 2 luồng dịch chuyên biệt EN→VI (Tai Phải) và VI→EN (Tai Trái), tự nhận diện ngôn ngữ chính xác, giọng phòng thu ổn định.',
                },
                {
                  id: 'gemini-4-live' as EngineMode,
                  title: 'Gemini 4 Live (Hội thoại & Từ điển)',
                  desc: 'Phiên dịch 1 luồng hỗ trợ cập nhật từ điển thuật ngữ trực tiếp trong lúc nói.',
                },
              ] as const
            ).map((opt) => {
              const selected = settings.engineMode === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  disabled={isLive}
                  onClick={() => onUpdateSettings({ engineMode: opt.id })}
                  aria-pressed={selected}
                  className={`block w-full rounded-xl border p-3.5 text-left transition-colors disabled:opacity-60 ${
                    selected
                      ? 'border-[#1D5BFF] bg-[#EEF3FF]/60'
                      : 'border-[#DCE2EA] bg-white hover:bg-[#F6F7F9]'
                  }`}
                >
                  <p className="text-xs font-semibold text-[#11161D]">{opt.title}</p>
                  <p className="mt-1 text-[11px] leading-relaxed text-[#526071]">
                    {opt.desc}
                  </p>
                </button>
              );
            })}
          </div>
        </div>

        {/* Warm & Natural Voice Selectors (available for BOTH engines!) */}
        <div className="mt-5 space-y-3.5 border-t border-[#ECEFF3] pt-5">
          <div>
            <label
              htmlFor="cabin-voice-b-select"
              className="block text-xs font-medium text-[#526071]"
            >
              Giọng dịch phát vào {earB === 'right' ? 'Tai Phải' : 'Tai Trái'} — Người B ({optB.nameVi})
            </label>
            <select
              id="cabin-voice-b-select"
              value={settings.voiceForB}
              disabled={isLive}
              onChange={(e) =>
                onUpdateSettings({ voiceForB: e.target.value as PresetVoice })
              }
              className="mt-1.5 min-h-[44px] w-full rounded-xl border border-[#DCE2EA] bg-[#F6F7F9] px-3 text-sm text-[#11161D] focus:border-[#1D5BFF] focus:bg-white focus:outline-none disabled:opacity-60"
            >
              {PRESET_VOICES.filter(
                (v) => !v.vietnameseOnly || settings.langB === 'vi'
              ).map((voice) => (
                <option key={voice.id} value={voice.id}>
                  {voice.label} — {voice.tone}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="cabin-voice-a-select"
              className="block text-xs font-medium text-[#526071]"
            >
              Giọng dịch phát vào {earA === 'left' ? 'Tai Trái' : 'Tai Phải'} — Người A ({optA.nameVi})
            </label>
            <select
              id="cabin-voice-a-select"
              value={settings.voiceForA}
              disabled={isLive}
              onChange={(e) =>
                onUpdateSettings({ voiceForA: e.target.value as PresetVoice })
              }
              className="mt-1.5 min-h-[44px] w-full rounded-xl border border-[#DCE2EA] bg-[#F6F7F9] px-3 text-sm text-[#11161D] focus:border-[#1D5BFF] focus:bg-white focus:outline-none disabled:opacity-60"
            >
              {PRESET_VOICES.filter(
                (v) => !v.vietnameseOnly || settings.langA === 'vi'
              ).map((voice) => (
                <option key={voice.id} value={voice.id}>
                  {voice.label} — {voice.tone}
                </option>
              ))}
            </select>
          </div>
        </div>
      </section>
    </div>
  );
}
