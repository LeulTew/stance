import { getRuntime } from '../lib/runtime';
import { haptic } from '../lib/telegram';

export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
  count?: number;
  showZeroCount?: boolean;
  badge?: number;
  badgeSrText?: string;
}

/** GPU-composited sliding pill tab switch matching Stance's dark raised controls. */
export function SegmentedTabs<T extends string>({
  options,
  value,
  onChange,
  ariaLabel,
  mode = 'tab',
  className = '',
}: {
  options: ReadonlyArray<SegmentedOption<T>>;
  value: T;
  onChange: (next: T) => void;
  ariaLabel: string;
  mode?: 'tab' | 'group';
  className?: string;
}) {
  const activeIdx = Math.max(0, options.findIndex((o) => o.value === value));
  const isTabMode = mode === 'tab';

  return (
    <div
      role={isTabMode ? 'tablist' : 'group'}
      aria-label={ariaLabel}
      className={`relative grid rounded-[18px] bg-ink-2 p-1.5 ${className}`}
      style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}
    >
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-y-1.5 left-1.5 rounded-[12px] bg-bone transition-transform duration-200 [transition-timing-function:var(--ease-out)]"
        style={{
          width: `calc((100% - 12px) / ${options.length})`,
          transform: `translate3d(${activeIdx * 100}%, 0, 0)`,
        }}
      />
      {options.map((opt) => {
        const selected = opt.value === value;
        const showCount =
          opt.count !== undefined && (opt.count > 0 || opt.showZeroCount === true);
        const showBadge = opt.badge !== undefined && opt.badge > 0;
        return (
          <button
            key={opt.value}
            type="button"
            role={isTabMode ? 'tab' : undefined}
            aria-selected={isTabMode ? selected : undefined}
            aria-pressed={!isTabMode ? selected : undefined}
            onClick={() => {
              if (opt.value === value) return;
              if (getRuntime().isTma) haptic('tap');
              onChange(opt.value);
            }}
            className={`relative z-10 flex min-h-11 items-center justify-center gap-1.5 rounded-[12px] px-2 text-sm font-semibold transition-colors duration-150 ${
              selected ? 'text-ink' : 'text-dust'
            }`}
          >
            <span className="truncate">{opt.label}</span>
            {showCount && <span className="tnum font-mono text-xs opacity-70">{opt.count}</span>}
            {showBadge && (
              <span
                data-testid={`tab-badge-${opt.value}`}
                className="tnum grid h-5 min-w-5 shrink-0 place-items-center rounded-full bg-hot px-1 font-mono text-[11px] font-bold leading-none text-ink"
              >
                {opt.badge}
                {opt.badgeSrText && <span className="sr-only">{opt.badgeSrText}</span>}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
