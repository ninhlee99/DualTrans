'use client';

import { useState } from 'react';
import { Check, Copy, Download, FileText, Trash2 } from 'lucide-react';
import { formatTranscriptExport } from '@/lib/cabin-router';
import {
  EarChannel,
  getLanguageOption,
  LanguageCode,
  SpeakerId,
  TranscriptEntry,
} from '@/lib/cabin-types';

interface TranscriptPanelProps {
  transcripts: TranscriptEntry[];
  langA: LanguageCode;
  langB: LanguageCode;
  liveInputText: string;
  liveOutputText: string;
  liveRouteEar: EarChannel | null;
  isLive: boolean;
  compact?: boolean;
  onLoadSample: () => void;
  onClear: () => void;
}

export function TranscriptPanel({
  transcripts,
  langA,
  langB,
  liveInputText,
  liveOutputText,
  liveRouteEar,
  isLive,
  compact = false,
  onLoadSample,
  onClear,
}: TranscriptPanelProps) {
  const [filterSpeaker, setFilterSpeaker] = useState<'all' | SpeakerId>('all');
  const [copied, setCopied] = useState(false);

  const filtered =
    filterSpeaker === 'all'
      ? transcripts
      : transcripts.filter((t) => t.speaker === filterSpeaker);

  const handleCopyAll = async () => {
    const content = formatTranscriptExport(filtered, langA, langB);
    try {
      await navigator.clipboard.writeText(content);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard fallback ignored if blocked
    }
  };

  const handleDownloadTxt = () => {
    const content = formatTranscriptExport(filtered, langA, langB);
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `cabinpair-bien-ban-${new Date().toISOString().slice(0, 10)}.txt`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const hasLiveCaption = Boolean(liveInputText || liveOutputText);

  return (
    <section
      aria-label="Phụ đề song ngữ và biên bản phiên dịch"
      className={`flex flex-col rounded-2xl border border-[#DCE2EA] bg-white ${
        compact ? 'h-full min-h-[540px]' : 'min-h-[480px]'
      }`}
    >
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#ECEFF3] px-5 py-4">
        <div>
          <h2 className="font-display text-base font-bold tracking-tight text-[#11161D]">
            Phụ đề &amp; Biên bản trực tiếp
          </h2>
          <p className="mt-0.5 text-xs text-[#526071] tabular-nums">
            {transcripts.length} lượt dịch đã lưu
          </p>
        </div>

        <div className="flex items-center gap-1.5">
          {transcripts.length > 0 && (
            <>
              <button
                type="button"
                onClick={handleCopyAll}
                aria-label="Sao chép toàn bộ biên bản"
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[#DCE2EA] bg-[#F6F7F9] px-2.5 text-xs font-medium text-[#11161D] transition-colors hover:bg-[#EAEFF5] whitespace-nowrap"
              >
                {copied ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-[#0F8A5F]" aria-hidden="true" />
                    <span>Đã chép</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Sao chép</span>
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={handleDownloadTxt}
                aria-label="Tải xuống tệp biên bản TXT"
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[#DCE2EA] bg-[#F6F7F9] px-2.5 text-xs font-medium text-[#11161D] transition-colors hover:bg-[#EAEFF5] whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Tải TXT</span>
              </button>
              <button
                type="button"
                onClick={onClear}
                aria-label="Xóa toàn bộ biên bản phiên dịch"
                className="inline-flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg border border-[#DCE2EA] bg-white text-[#526071] transition-colors hover:border-[#F2C6B8] hover:bg-[#FFF5F2] hover:text-[#9C2B0E]"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </>
          )}
        </div>
      </div>

      {/* Filter Bar */}
      <div className="flex items-center justify-between gap-2 border-b border-[#ECEFF3] px-5 py-2.5">
        <div
          role="group"
          aria-label="Lọc biên bản theo người nói"
          className="inline-flex items-center gap-1 rounded-lg bg-[#ECEFF3] p-1"
        >
          {(
            [
              { id: 'all', label: 'Tất cả' },
              { id: 'A', label: 'Người A' },
              { id: 'B', label: 'Người B' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilterSpeaker(tab.id)}
              aria-pressed={filterSpeaker === tab.id}
              className={`min-h-[34px] rounded-md px-3 text-xs font-semibold transition-colors whitespace-nowrap ${
                filterSpeaker === tab.id
                  ? 'bg-white text-[#11161D] shadow-xs'
                  : 'text-[#526071] hover:text-[#11161D]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <span className="text-xs text-[#526071] tabular-nums">
          {filtered.length} mục
        </span>
      </div>

      {/* Live Streaming Caption Slot */}
      {isLive && (
        <div className="border-b border-[#ECEFF3] bg-[#F8FAFC] px-5 py-3.5">
          <div className="flex items-center justify-between gap-2 text-xs text-[#526071]">
            <span className="font-semibold text-[#0F8A5F]">Phụ đề trực tiếp</span>
            {liveRouteEar && (
              <span className="font-medium text-[#11161D]">
                Đang phát: {liveRouteEar === 'left' ? 'Tai Trái (L)' : 'Tai Phải (R)'}
              </span>
            )}
          </div>
          {hasLiveCaption ? (
            <div className="mt-2 space-y-1.5">
              {liveInputText && (
                <p className="text-xs leading-relaxed text-[#526071]">{liveInputText}</p>
              )}
              {liveOutputText && (
                <p className="text-sm font-semibold leading-relaxed text-[#11161D]">
                  {liveOutputText}
                </p>
              )}
            </div>
          ) : (
            <p className="mt-1.5 text-xs text-[#6B7A8C]">
              Đang chờ lời nói từ micro trung tâm...
            </p>
          )}
        </div>
      )}

      {/* Transcript List */}
      <div className="flex-1 overflow-y-auto px-5 py-2">
        {filtered.length === 0 ? (
          <div className="flex h-full min-h-[260px] flex-col items-center justify-center py-8 text-center">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[#F6F7F9] text-[#526071]">
              <FileText className="h-5 w-5" aria-hidden="true" />
            </div>
            <h3 className="mt-3.5 font-display text-sm font-bold text-[#11161D]">
              Chưa có lượt phiên dịch nào
            </h3>
            <p className="mt-1.5 max-w-xs text-xs leading-relaxed text-[#526071]">
              Kết nối tai nghe Bluetooth, đeo mỗi người một bên tai (Trái / Phải) và nhấn
              Bắt đầu phiên dịch Cabin. Toàn bộ lời dịch song ngữ sẽ hiển thị tại đây.
            </p>
            {transcripts.length === 0 && (
              <button
                type="button"
                onClick={onLoadSample}
                className="mt-4 inline-flex min-h-[44px] items-center rounded-xl border border-[#DCE2EA] bg-[#F6F7F9] px-4 text-xs font-semibold text-[#11161D] transition-colors hover:bg-[#EAEFF5] whitespace-nowrap"
              >
                Xem biên bản minh họa
              </button>
            )}
          </div>
        ) : (
          <ul className="divide-y divide-[#ECEFF3]">
            {filtered.map((item) => {
              const srcOpt = getLanguageOption(item.sourceLang);
              const tgtOpt = getLanguageOption(item.targetLang);
              const timeStr = new Date(item.timestamp).toLocaleTimeString('vi-VN', {
                hour: '2-digit',
                minute: '2-digit',
                second: '2-digit',
              });
              const earLabel =
                item.targetEar === 'left' ? 'Phát Tai Trái (L)' : 'Phát Tai Phải (R)';
              const speakerColor =
                item.speaker === 'A' ? 'text-[#1D5BFF]' : 'text-[#D94E1F]';

              return (
                <li key={item.id} className="py-3.5">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#526071]">
                    <span className={`font-semibold ${speakerColor}`}>
                      Người {item.speaker}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono text-[11px]">
                      {srcOpt.shortCode} → {tgtOpt.shortCode}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{earLabel}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono text-[11px] tabular-nums">{timeStr}</span>
                    {item.isSample && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>Mẫu</span>
                      </>
                    )}
                  </div>
                  <p className="mt-1.5 text-sm font-medium leading-relaxed text-[#11161D]">
                    {item.translatedText || '—'}
                  </p>
                  {item.sourceText && (
                    <p className="mt-1 text-xs leading-relaxed text-[#526071]">
                      {item.sourceText}
                    </p>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}
