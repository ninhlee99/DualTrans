'use client';

import { useState } from 'react';
import { BookOpen, Plus, Trash2 } from 'lucide-react';
import { GlossaryEntry } from '@/lib/cabin-types';

interface GlossaryPanelProps {
  glossary: GlossaryEntry[];
  isLive: boolean;
  onAddTerm: (source: string, target: string, note?: string) => void;
  onRemoveTerm: (id: string) => void;
}

const PRESET_PACKS: {
  id: string;
  label: string;
  terms: { source: string; target: string; note: string }[];
}[] = [
  {
    id: 'trade',
    label: 'Thương mại & Hợp đồng',
    terms: [
      { source: 'FOB', target: 'Giao hàng lên tàu (FOB)', note: 'Incoterms' },
      { source: 'Lead time', target: 'Thời gian giao hàng', note: 'Chuỗi cung ứng' },
      { source: 'MOQ', target: 'Số lượng đặt tối thiểu', note: 'Đặt hàng' },
    ],
  },
  {
    id: 'medical',
    label: 'Y tế & Phòng khám',
    terms: [
      { source: 'Blood pressure', target: 'Huyết áp', note: 'Khám lâm sàng' },
      { source: 'Allergy', target: 'Dị ứng thuốc / thực phẩm', note: 'Tiền sử' },
      { source: 'Prescription', target: 'Đơn thuốc kê toa', note: 'Điều trị' },
    ],
  },
  {
    id: 'tech',
    label: 'Kỹ thuật & Sản xuất',
    terms: [
      { source: 'Tolerance', target: 'Dung sai kỹ thuật', note: 'Cơ khí' },
      { source: 'QA / QC', target: 'Kiểm soát chất lượng', note: 'Nhà máy' },
      { source: 'Deployment', target: 'Triển khai hệ thống', note: 'Phần mềm' },
    ],
  },
];

export function GlossaryPanel({
  glossary,
  isLive,
  onAddTerm,
  onRemoveTerm,
}: GlossaryPanelProps) {
  const [source, setSource] = useState('');
  const [target, setTarget] = useState('');
  const [note, setNote] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!source.trim() || !target.trim()) {
      setFormError('Vui lòng nhập đầy đủ cả thuật ngữ gốc và bản dịch chuẩn.');
      return;
    }
    setFormError(null);
    onAddTerm(source, target, note);
    setSource('');
    setTarget('');
    setNote('');
  };

  const applyPreset = (packId: string) => {
    const pack = PRESET_PACKS.find((p) => p.id === packId);
    if (!pack) return;
    const existing = new Set(glossary.map((g) => g.source.toLowerCase()));
    pack.terms.forEach((t) => {
      if (!existing.has(t.source.toLowerCase())) {
        onAddTerm(t.source, t.target, t.note);
      }
    });
  };

  return (
    <section
      aria-label="Từ điển thuật ngữ chuyên ngành cho Cabin"
      className="rounded-2xl border border-[#DCE2EA] bg-white p-6"
    >
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="font-display text-lg font-bold tracking-tight text-[#11161D]">
            Từ điển chuyên ngành Cabin
          </h2>
          <p className="mt-1 text-xs leading-relaxed text-[#526071]">
            {isLive
              ? 'Mọi thay đổi thuật ngữ được cập nhật trực tiếp vào phiên Gemini 4 Live mà không cần ngắt kết nối.'
              : 'Khai báo tên công ty, thuật ngữ hợp đồng hoặc từ chuyên môn để phiên dịch đọc chính xác ngay từ lượt đầu tiên.'}
          </p>
        </div>
        <span className="text-xs font-medium text-[#526071] tabular-nums">
          {glossary.length} thuật ngữ đang áp dụng
        </span>
      </div>

      {/* Add Term Form */}
      <form
        onSubmit={handleSubmit}
        noValidate
        className="mt-5 grid grid-cols-1 gap-3 rounded-xl bg-[#F6F7F9] p-4 md:grid-cols-12 md:items-end"
      >
        <div className="md:col-span-4">
          <label
            htmlFor="glossary-source"
            className="block text-xs font-medium text-[#526071]"
          >
            Thuật ngữ gốc (VD: FOB, API)
          </label>
          <input
            id="glossary-source"
            type="text"
            value={source}
            onChange={(e) => {
              setSource(e.target.value);
              if (formError) setFormError(null);
            }}
            placeholder="Nhập từ gốc..."
            className="mt-1.5 min-h-[44px] w-full rounded-xl border border-[#DCE2EA] bg-white px-3.5 text-sm text-[#11161D] placeholder:text-[#788596] focus:border-[#1D5BFF] focus:outline-none"
          />
        </div>

        <div className="md:col-span-4">
          <label
            htmlFor="glossary-target"
            className="block text-xs font-medium text-[#526071]"
          >
            Bản dịch chuẩn
          </label>
          <input
            id="glossary-target"
            type="text"
            value={target}
            onChange={(e) => {
              setTarget(e.target.value);
              if (formError) setFormError(null);
            }}
            placeholder="Nhập bản dịch mong muốn..."
            className="mt-1.5 min-h-[44px] w-full rounded-xl border border-[#DCE2EA] bg-white px-3.5 text-sm text-[#11161D] placeholder:text-[#788596] focus:border-[#1D5BFF] focus:outline-none"
          />
        </div>

        <div className="md:col-span-2">
          <label
            htmlFor="glossary-note"
            className="block text-xs font-medium text-[#526071]"
          >
            Ngữ cảnh (tùy chọn)
          </label>
          <input
            id="glossary-note"
            type="text"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="VD: Y tế"
            className="mt-1.5 min-h-[44px] w-full rounded-xl border border-[#DCE2EA] bg-white px-3.5 text-sm text-[#11161D] placeholder:text-[#788596] focus:border-[#1D5BFF] focus:outline-none"
          />
        </div>

        <div className="md:col-span-2">
          <button
            type="submit"
            className="inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl bg-[#11161D] px-4 text-xs font-semibold text-white transition-colors hover:bg-[#242D3B] whitespace-nowrap"
          >
            <Plus className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Thêm từ</span>
          </button>
        </div>

        {formError && (
          <p role="alert" className="text-xs font-medium text-[#9C2B0E] md:col-span-12">
            {formError}
          </p>
        )}
      </form>

      {/* Preset Packs */}
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <span className="text-xs font-medium text-[#526071]">Bộ mẫu nhanh:</span>
        {PRESET_PACKS.map((pack) => (
          <button
            key={pack.id}
            type="button"
            onClick={() => applyPreset(pack.id)}
            className="inline-flex min-h-[38px] items-center rounded-lg border border-[#DCE2EA] bg-white px-3 text-xs font-medium text-[#11161D] transition-colors hover:bg-[#F6F7F9] whitespace-nowrap"
          >
            + {pack.label}
          </button>
        ))}
      </div>

      {/* Term List */}
      <div className="mt-5 border-t border-[#ECEFF3] pt-2">
        {glossary.length === 0 ? (
          <div className="flex flex-col items-center py-10 text-center">
            <BookOpen className="h-6 w-6 text-[#788596]" aria-hidden="true" />
            <p className="mt-2.5 text-sm font-semibold text-[#11161D]">
              Chưa có thuật ngữ tùy chỉnh
            </p>
            <p className="mt-1 max-w-sm text-xs text-[#526071]">
              Thêm thuật ngữ ở biểu mẫu trên hoặc chọn một bộ mẫu nhanh theo lĩnh vực cuộc họp.
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-[#ECEFF3]">
            {glossary.map((term) => (
              <li
                key={term.id}
                className="flex items-center justify-between gap-4 py-3"
              >
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-[#11161D]">
                    {term.source}
                    <span className="mx-2 font-normal text-[#788596]" aria-hidden="true">
                      ↔
                    </span>
                    {term.target}
                  </p>
                  {term.note && (
                    <p className="mt-0.5 text-xs text-[#526071]">{term.note}</p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => onRemoveTerm(term.id)}
                  aria-label={`Xóa thuật ngữ ${term.source}`}
                  className="inline-flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center rounded-lg border border-[#DCE2EA] bg-white text-[#526071] transition-colors hover:border-[#F2C6B8] hover:bg-[#FFF5F2] hover:text-[#9C2B0E]"
                >
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
