import { Image01Icon } from '@hugeicons/core-free-icons';
import { useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { CREATOR_STICKER_GROUPS } from '../lib/art';
import { shrinkImage } from '../lib/image';
import type { QuestionCategory } from '../types/stance';
import { BottomSheet } from './BottomSheet';
import { Icon } from './kit';

export interface SideEditSheetProps {
  open: boolean;
  sideIndex: number;
  value: string;
  artToken: string | null;
  imageUrl: string | null;
  category: QuestionCategory;
  onChangeValue: (next: string) => void;
  onSelectToken: (token: string | null) => void;
  onChangeImage: (dataUrl: string | null) => void;
  onClose: () => void;
}

const SIDE_PHOTO_LIMITS = {
  maxSide: 220,
  softMax: 85_000,
  hardMax: 88_000,
} as const;

function defaultGroupForCategory(category: QuestionCategory): string {
  switch (category) {
    case 'Food & Drinks':
      return 'food';
    case 'Tech & Gaming':
    case 'Sports':
      return 'tech-sports';
    case '2 AM Debates':
      return 'chaos';
    default:
      return 'vibes';
  }
}

export function SideEditSheet({
  open,
  sideIndex,
  value,
  artToken,
  imageUrl,
  category,
  onChangeValue,
  onSelectToken,
  onChangeImage,
  onClose,
}: SideEditSheetProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [groupId, setGroupId] = useState(() => defaultGroupForCategory(category));
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setGroupId(defaultGroupForCategory(category));
    setQuery('');
  }, [open, category]);

  const sideLabel = `Side ${'ABC'[sideIndex] ?? sideIndex + 1}`;
  const hasArt = Boolean(imageUrl || artToken);

  const stickers = useMemo(() => {
    const base =
      groupId === 'all'
        ? CREATOR_STICKER_GROUPS.flatMap((g) => g.items)
        : (CREATOR_STICKER_GROUPS.find((g) => g.id === groupId)?.items ?? []);
    const q = query.trim().toLowerCase();
    if (!q) return base;
    return base.filter(
      (item) => item.label.toLowerCase().includes(q) || item.token.toLowerCase().includes(q)
    );
  }, [groupId, query]);

  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title={sideLabel}
      initialFocusRef={value.trim() ? undefined : inputRef}
      right={
        <button
          type="button"
          onClick={onClose}
          className="min-h-11 px-3 text-sm font-semibold text-volt active:scale-95"
        >
          Done
        </button>
      }
    >
      <div className="space-y-3">
        <input
          ref={inputRef}
          type="text"
          value={value}
          onChange={(e) => onChangeValue(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              onClose();
            }
          }}
          className="field h-12"
          maxLength={32}
          dir="auto"
          enterKeyHint="done"
          aria-label={sideLabel}
          placeholder={sideLabel}
        />

        <div className="grid grid-cols-[1fr_auto] gap-2">
          <label
            htmlFor="side-gallery-file"
            className={`flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-[14px] bg-ink-3 px-3.5 text-sm font-semibold text-bone transition-transform active:scale-[0.98] focus-within:ring-[3px] focus-within:ring-volt ${
              busy ? 'pointer-events-none opacity-60' : ''
            }`}
          >
            <Icon icon={Image01Icon} size={18} />
            <span>{busy ? 'Loading' : 'From gallery'}</span>
            <input
              id="side-gallery-file"
              type="file"
              accept="image/*"
              disabled={busy}
              className="sr-only"
              onChange={async (e) => {
                const input = e.currentTarget;
                const file = input.files?.[0];
                if (!file) return;
                setBusy(true);
                try {
                  const url = await shrinkImage(file, SIDE_PHOTO_LIMITS);
                  onChangeImage(url);
                } catch (err) {
                  toast.error(
                    err instanceof Error && err.message ? err.message : 'That image did not load'
                  );
                } finally {
                  setBusy(false);
                  input.value = '';
                }
              }}
            />
          </label>

          {hasArt && (
            <button
              type="button"
              onClick={() => {
                onChangeImage(null);
                onSelectToken(null);
              }}
              className="min-h-11 rounded-[14px] bg-ink-3 px-3.5 text-sm font-semibold text-hot transition-transform active:scale-95"
            >
              Clear
            </button>
          )}
        </div>

        {imageUrl && (
          <div className="flex items-center gap-3 rounded-[14px] bg-ink-3 p-2.5">
            <img
              src={imageUrl}
              alt=""
              draggable={false}
              className="h-10 w-10 shrink-0 rounded-[10px] object-cover ring-1 ring-bone/30"
            />
            <p className="min-w-0 text-xs font-medium leading-snug text-dust">
              Friends see ur photo. Public links use ur sticker.
            </p>
          </div>
        )}

        <div className="flex gap-1.5 overflow-x-auto pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {[...CREATOR_STICKER_GROUPS, { id: 'all', label: 'All' }].map((group) => (
            <button
              key={group.id}
              type="button"
              aria-pressed={groupId === group.id}
              onClick={() => setGroupId(group.id)}
              className={`min-h-11 shrink-0 rounded-full px-3.5 text-xs font-semibold transition-colors ${
                groupId === group.id ? 'bg-bone text-ink' : 'bg-ink-3 text-dust'
              }`}
            >
              {group.label}
            </button>
          ))}
        </div>

        <input
          type="search"
          aria-label="Find sticker"
          placeholder="Find sticker"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          className="field min-h-11 h-11 py-2 text-base"
        />

        {stickers.length > 0 ? (
          <div className="grid max-h-[196px] grid-cols-4 gap-2 overflow-y-auto overscroll-contain pr-0.5">
            {stickers.map((item) => {
              const isToken = artToken === item.token;
              const isSelected = !imageUrl && isToken;
              return (
                <button
                  key={item.token}
                  type="button"
                  aria-label={item.label}
                  aria-pressed={isSelected}
                  onClick={() => {
                    onSelectToken(!imageUrl && isToken ? null : item.token);
                    onChangeImage(null);
                  }}
                  className={`grid aspect-square min-h-11 place-items-center rounded-[14px] p-2 transition-transform active:scale-95 ${
                    isSelected
                      ? 'bg-bone text-ink'
                      : isToken
                        ? 'bg-ink-3 ring-2 ring-volt/75'
                        : 'bg-ink-3'
                  }`}
                >
                  <img
                    src={item.src}
                    alt=""
                    loading="lazy"
                    decoding="async"
                    draggable={false}
                    className="sticker h-10 w-10 object-contain"
                  />
                </button>
              );
            })}
          </div>
        ) : (
          <p className="py-6 text-center text-xs font-medium text-dust">No stickers match</p>
        )}
      </div>
    </BottomSheet>
  );
}
