import { ArrowDown01Icon, ShuffleIcon } from '@hugeicons/core-free-icons';
import { useId, useMemo, useState } from 'react';
import {
  AVATAR_STYLES,
  type AvatarStyleId,
  formatAvatarSpec,
  parseAvatarSpec,
  randomAvatarSpec,
  renderAvatarDataUri,
} from '../lib/avatar';
import { getInitials } from '../lib/format';
import { getRuntime } from '../lib/runtime';
import { haptic } from '../lib/telegram';
import { AVATAR_SWATCHES } from '../theme/palette';
import { Icon } from './kit';

const SWATCH_NAMES = ['Red', 'Orange', 'Yellow', 'Green', 'Teal', 'Blue', 'Pink', 'Lime'];
const RECENT_SLOTS = 4;

export interface AvatarPickerProps {
  name: string;
  handle?: string;
  color: string;
  avatar: string | null;
  onChangeColor: (hex: string) => void;
  onChangeAvatar: (next: string | null) => void;
  allowInitials?: boolean;
  compact?: boolean;
}

/** Tactile DiceBear sticker look studio for picking avatar style, seed, and swatch color. */
export function AvatarPicker({
  name,
  handle,
  color,
  avatar,
  onChangeColor,
  onChangeAvatar,
  allowInitials = false,
  compact = false,
}: AvatarPickerProps) {
  const selectId = useId();
  const parsed = useMemo(() => parseAvatarSpec(avatar), [avatar]);
  const normalizedSpec = parsed ? `${parsed.style}:${parsed.seed}` : null;
  const previewSize = compact ? 76 : 84;

  const [rollCount, setRollCount] = useState(0);
  const [recentRolls, setRecentRolls] = useState<string[]>(() => (normalizedSpec ? [normalizedSpec] : []));

  const previewUri = useMemo(
    () => (normalizedSpec ? renderAvatarDataUri(normalizedSpec, color, previewSize * 2) : null),
    [normalizedSpec, color, previewSize]
  );

  const pushRecent = (nextSpec: string, prevSpec: string | null) => {
    setRecentRolls((prev) => {
      const merged = [nextSpec, ...(prevSpec ? [prevSpec] : []), ...prev];
      const unique: string[] = [];
      for (const item of merged) {
        if (parseAvatarSpec(item) && !unique.includes(item)) {
          unique.push(item);
          if (unique.length === RECENT_SLOTS) break;
        }
      }
      return unique;
    });
  };

  const handleStyleChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const nextValue = e.target.value;
    if (getRuntime().isTma) haptic('pick');
    if (nextValue === 'initials') {
      onChangeAvatar(null);
      return;
    }
    const nextStyle = nextValue as AvatarStyleId;
    const nextSpec = parsed ? formatAvatarSpec(nextStyle, parsed.seed) : randomAvatarSpec(nextStyle);
    pushRecent(nextSpec, normalizedSpec);
    onChangeAvatar(nextSpec);
  };

  const handleRoll = () => {
    if (getRuntime().isTma) haptic('tap');
    setRollCount((c) => c + 1);
    let nextSpec = randomAvatarSpec(parsed?.style);
    if (nextSpec === normalizedSpec) {
      nextSpec = randomAvatarSpec(parsed?.style);
    }
    pushRecent(nextSpec, normalizedSpec);
    onChangeAvatar(nextSpec);
  };

  const selectValue = parsed ? parsed.style : allowInitials ? 'initials' : '';

  return (
    <div className={`rounded-[22px] border border-line bg-ink-2 ${compact ? 'space-y-3.5 p-3.5' : 'space-y-4 p-4'}`}>
      <div className="flex items-center gap-3.5">
        <div
          className="grid shrink-0 place-items-center overflow-hidden rounded-full ring-[3px] ring-bone shadow-[0_6px_0_rgb(21_18_15/0.35)]"
          style={{ width: previewSize, height: previewSize, backgroundColor: color }}
          aria-hidden="true"
        >
          {previewUri ? (
            <img src={previewUri} alt="" draggable={false} className="h-full w-full object-cover" />
          ) : (
            <span
              className="font-display font-extrabold uppercase text-ink"
              style={{ fontSize: previewSize * 0.42 }}
            >
              {getInitials(name, handle)}
            </span>
          )}
        </div>

        <div className="min-w-0 flex-1 space-y-2">
          <div className="relative">
            <label htmlFor={selectId} className="sr-only">
              Ur sticker style
            </label>
            <select
              id={selectId}
              value={selectValue}
              onChange={handleStyleChange}
              className="h-11 w-full appearance-none rounded-[14px] border border-line bg-ink-3 pl-3 pr-9 text-base font-semibold text-bone transition-colors focus:border-volt focus:outline-none"
            >
              {!allowInitials && !parsed && (
                <option value="" disabled className="bg-ink-2 text-dust">
                  Pick style
                </option>
              )}
              {AVATAR_STYLES.map((style) => (
                <option key={style.id} value={style.id} className="bg-ink-2 text-bone">
                  {style.label} ({style.tagline})
                </option>
              ))}
              {allowInitials && <option value="initials" className="bg-ink-2 text-bone">Initials</option>}
            </select>
            <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-dust">
              <Icon icon={ArrowDown01Icon} size={18} />
            </span>
          </div>

          <button
            type="button"
            onClick={handleRoll}
            aria-label="Roll new look"
            className="btn btn-ghost min-h-11 w-full rounded-[14px] px-3 text-sm font-semibold text-bone"
          >
            <span
              className="inline-flex transition-transform duration-300 [transition-timing-function:var(--ease-out)]"
              style={{ transform: `rotate(${rollCount * 180}deg)` }}
            >
              <Icon icon={ShuffleIcon} size={18} />
            </span>
            <span>Roll look</span>
          </button>
        </div>
      </div>

      <div>
        <p className="mb-2 text-xs font-semibold text-dust">Recent rolls</p>
        <div className="flex items-center gap-2.5">
          {Array.from({ length: RECENT_SLOTS }, (_, index) => {
            const slotSpec = recentRolls[index];
            const slotUri = slotSpec ? renderAvatarDataUri(slotSpec, color, 88) : null;
            if (!slotSpec || !slotUri) {
              return (
                <span
                  key={`empty-${index}`}
                  aria-hidden="true"
                  className="h-11 w-11 shrink-0 rounded-full border border-dashed border-line bg-ink-3/40"
                />
              );
            }
            const active = normalizedSpec === slotSpec;
            return (
              <button
                key={slotSpec}
                type="button"
                aria-label={`Recent look ${index + 1}`}
                aria-pressed={active}
                onClick={() => {
                  if (getRuntime().isTma) haptic('pick');
                  onChangeAvatar(slotSpec);
                }}
                className="h-11 w-11 shrink-0 overflow-hidden rounded-full transition-transform active:scale-90"
                style={{
                  backgroundColor: color,
                  boxShadow: active ? '0 0 0 2.5px #15120f, 0 0 0 4.5px #d6f84a' : '0 0 0 1.5px #3a332c',
                }}
              >
                <img src={slotUri} alt="" draggable={false} className="h-full w-full object-cover" />
              </button>
            );
          })}
        </div>
      </div>

      <fieldset>
        <legend className="mb-2 text-xs font-semibold text-dust">Ur color</legend>
        <div className="flex flex-wrap gap-2.5">
          {AVATAR_SWATCHES.map((swatch, index) => {
            const active = color.toLowerCase() === swatch.toLowerCase();
            return (
              <button
                key={swatch}
                type="button"
                aria-label={SWATCH_NAMES[index] ?? `Color ${index + 1}`}
                aria-pressed={active}
                onClick={() => {
                  if (getRuntime().isTma) haptic('pick');
                  onChangeColor(swatch);
                }}
                className="h-11 w-11 rounded-full transition-transform active:scale-90"
                style={{
                  background: swatch,
                  boxShadow: active ? '0 0 0 3px #15120f, 0 0 0 5.5px #f4eee4' : undefined,
                }}
              />
            );
          })}
        </div>
      </fieldset>
    </div>
  );
}
