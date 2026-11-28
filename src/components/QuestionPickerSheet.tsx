import { Tick02Icon } from '@hugeicons/core-free-icons';
import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { BottomSheet } from './BottomSheet';
import { ArtThumb, Icon } from './kit';
import { coverArt } from '../lib/art';
import { capitalizePrompt } from '../lib/format';
import { STACK_MAX_CARDS } from '../lib/validate';
import { useAppStore } from '../store/useAppStore';
import { CATEGORY_ORDER, tone, TONES } from '../theme/palette';
import type { QuestionCategory, StanceQuestion } from '../types/stance';

type SourceFilter = 'all' | 'built-in' | 'mine' | 'friends';

export interface QuestionPickerSheetProps {
  open: boolean;
  selectedIds: string[];
  onChange: (nextIds: string[]) => void;
  onClose: () => void;
}

export function QuestionPickerSheet({
  open,
  selectedIds,
  onChange,
  onClose,
}: QuestionPickerSheetProps) {
  const { baseQuestions, customQuestions, myCustomQuestions } = useAppStore();
  const [search, setSearch] = useState('');
  const [source, setSource] = useState<SourceFilter>('all');
  const [topic, setTopic] = useState<QuestionCategory | 'all'>('all');

  useEffect(() => {
    if (!open) setSearch('');
  }, [open]);

  const mineSet = useMemo(() => new Set(myCustomQuestions.map((q) => q.id)), [myCustomQuestions]);
  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);

  const catalog = useMemo(() => {
    const items: Array<{ q: StanceQuestion; kind: Exclude<SourceFilter, 'all'> }> = [];
    const seen = new Set<string>();
    for (const q of myCustomQuestions) {
      seen.add(q.id);
      items.push({ q, kind: 'mine' });
    }
    for (const q of customQuestions) {
      if (seen.has(q.id)) continue;
      seen.add(q.id);
      items.push({ q, kind: mineSet.has(q.id) ? 'mine' : 'friends' });
    }
    for (const q of baseQuestions) {
      if (seen.has(q.id)) continue;
      seen.add(q.id);
      items.push({ q, kind: 'built-in' });
    }
    return items;
  }, [myCustomQuestions, customQuestions, baseQuestions, mineSet]);

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    return catalog.filter(({ q, kind }) => {
      if (source !== 'all' && kind !== source) return false;
      if (topic !== 'all' && q.category !== topic) return false;
      if (!term) return true;
      return (
        q.question.toLowerCase().includes(term) ||
        q.options.some((o) => o.toLowerCase().includes(term))
      );
    });
  }, [catalog, source, topic, search]);

  const toggle = (id: string) => {
    if (selectedSet.has(id)) {
      onChange(selectedIds.filter((x) => x !== id));
      return;
    }
    if (selectedIds.length >= STACK_MAX_CARDS) {
      toast.info(`Max ${STACK_MAX_CARDS} cards in a stack`);
      return;
    }
    onChange([...selectedIds, id]);
  };

  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title="Pick cards"
      right={
        <span className="tnum font-mono text-xs text-dust">
          {selectedIds.length}/{STACK_MAX_CARDS}
        </span>
      }
    >
      <div className="flex flex-col gap-2.5 pb-1">
        <div className="space-y-2">
          <input
            aria-label="Search questions"
            placeholder="Search questions"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="field h-11 min-h-11 py-2 text-base"
          />
          <div className="flex gap-1.5 overflow-x-auto pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" role="group" aria-label="Question source">
            {(
              [
                ['all', 'All'],
                ['built-in', 'Built-in'],
                ['mine', 'Ur asks'],
                ['friends', 'Friends'],
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                aria-pressed={source === val}
                onClick={() => setSource(val)}
                className={`min-h-11 shrink-0 rounded-full px-3.5 text-xs font-semibold transition-colors ${
                  source === val ? 'bg-bone text-ink' : 'bg-ink-3 text-dust'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          <select
            aria-label="Question topic"
            value={topic}
            onChange={(e) => setTopic(e.target.value as QuestionCategory | 'all')}
            className="field h-11 min-h-11 py-2 text-base font-semibold"
          >
            <option value="all" className="bg-ink-2 text-bone">All topics</option>
            {[...CATEGORY_ORDER, 'Custom' as const].map((c) => (
              <option key={c} value={c} className="bg-ink-2 text-bone">
                {TONES[c].short}
              </option>
            ))}
          </select>
        </div>

        <div className="max-h-[310px] space-y-1.5 overflow-y-auto overscroll-contain pr-0.5">
          {filtered.length === 0 ? (
            <p className="py-8 text-center text-sm text-dust">No cards match that filter.</p>
          ) : (
            filtered.map(({ q }) => {
              const checked = selectedSet.has(q.id);
              const atCap = !checked && selectedIds.length >= STACK_MAX_CARDS;
              const art = coverArt(q);
              const t = tone(q.category);
              return (
                <button
                  key={q.id}
                  type="button"
                  role="checkbox"
                  aria-checked={checked}
                  onClick={() => toggle(q.id)}
                  className={`flex min-h-[56px] w-full items-center gap-3 rounded-[16px] px-3 py-2 text-left transition-colors ${
                    checked ? 'bg-ink-3 ring-2 ring-volt' : 'bg-ink-3/60'
                  } ${atCap ? 'opacity-45' : ''}`}
                >
                  <span
                    className={`grid h-6 w-6 shrink-0 place-items-center rounded-[7px] border-2 ${
                      checked ? 'border-volt bg-volt text-ink' : 'border-line'
                    }`}
                    aria-hidden="true"
                  >
                    {checked && <Icon icon={Tick02Icon} size={14} />}
                  </span>

                  {art ? <ArtThumb src={art} size={32} className="shrink-0" /> : null}

                  <span className="min-w-0 flex-1">
                    <span dir="auto" className="block line-clamp-2 text-sm font-semibold text-bone">
                      {capitalizePrompt(q.question)}
                    </span>
                    <span className="mt-0.5 inline-flex items-center gap-1.5 text-[11px] font-medium text-dust">
                      <span
                        className="h-2 w-2 rounded-[3px]"
                        style={{ backgroundColor: t.bg }}
                        aria-hidden="true"
                      />
                      {t.short}
                    </span>
                  </span>
                </button>
              );
            })
          )}
        </div>

        <button type="button" onClick={onClose} className="btn btn-volt w-full">
          Done
        </button>
      </div>
    </BottomSheet>
  );
}
