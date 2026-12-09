'use client';

interface AudioLevelBarProps {
  level: number;
  tone: 'left' | 'right' | 'neutral' | 'live';
  label: string;
  bars?: number;
}

export function AudioLevelBar({
  level,
  tone,
  label,
  bars = 12,
}: AudioLevelBarProps) {
  const clamped = Math.max(0, Math.min(1, level));
  const activeCount = Math.round(clamped * bars);

  const activeColor =
    tone === 'left'
      ? 'bg-[#1D5BFF]'
      : tone === 'right'
        ? 'bg-[#D94E1F]'
        : tone === 'live'
          ? 'bg-[#0F8A5F]'
          : 'bg-[#11161D]';

  return (
    <div
      className="flex items-center gap-1"
      role="meter"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(clamped * 100)}
    >
      {Array.from({ length: bars }).map((_, idx) => {
        const isActive = idx < activeCount;
        const heightClass =
          idx % 3 === 0 ? 'h-3.5' : idx % 3 === 1 ? 'h-4.5' : 'h-3';
        return (
          <span
            key={idx}
            className={`w-1.5 rounded-full transition-opacity duration-100 ${heightClass} ${
              isActive ? `${activeColor} opacity-100` : 'bg-[#D5DCE6] opacity-70'
            }`}
          />
        );
      })}
    </div>
  );
}
