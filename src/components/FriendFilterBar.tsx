import { ArrowDown01Icon } from '@hugeicons/core-free-icons';
import type { CategoryFilterId, CategoryScope, PackFilterId, PackScope } from '../lib/friendFilters';
import { Icon } from './kit';

interface Props {
  packScopes: PackScope[];
  activePack: PackFilterId;
  categoryScopes: CategoryScope[];
  activeCat: CategoryFilterId;
  onPackChange: (packId: PackFilterId) => void;
  onCategoryChange: (catId: CategoryFilterId) => void;
  formatPackLabel?: (scope: PackScope) => string;
  formatCategoryLabel?: (scope: CategoryScope) => string;
  packAriaLabel?: string;
  categoryAriaLabel?: string;
  className?: string;
}

/**
 * Compact Pack + Category dropdown toolbar.
 * Automatically omits Pack when 0 packs have answers and Category when <= 1 category has answers.
 */
export function FriendFilterBar({
  packScopes,
  activePack,
  categoryScopes,
  activeCat,
  onPackChange,
  onCategoryChange,
  formatPackLabel,
  formatCategoryLabel,
  packAriaLabel = 'Filter by pack',
  categoryAriaLabel = 'Filter by category',
  className = '',
}: Props) {
  const showPack = packScopes.length > 1;
  const showCategory = categoryScopes.length > 2;
  if (!showPack && !showCategory) return null;

  const selectedCategory = categoryScopes.find((s) => s.id === activeCat);
  const catColor = activeCat !== 'all' ? selectedCategory?.color : '';

  return (
    <div
      className={`grid gap-2 ${showPack && showCategory ? 'grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]' : 'grid-cols-1'} ${className}`.trim()}
    >
      {showPack && (
        <div className="relative min-w-0">
          <select
            aria-label={packAriaLabel}
            value={activePack}
            onChange={(e) => onPackChange(e.target.value)}
            className={`tnum min-h-11 w-full cursor-pointer appearance-none truncate rounded-full border-[1.5px] py-2 pl-3.5 pr-8 text-base font-semibold text-bone transition-colors sm:text-sm ${
              activePack !== 'all' ? 'border-volt/80 bg-ink-3' : 'border-line bg-ink-2'
            }`}
          >
            {packScopes.map((s) => (
              <option key={s.id} value={s.id} className="bg-ink-2 text-bone">
                {s.id === 'all' ? s.label : formatPackLabel ? formatPackLabel(s) : s.label}
              </option>
            ))}
          </select>
          <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-dust">
            <Icon icon={ArrowDown01Icon} size={16} />
          </span>
        </div>
      )}

      {showCategory && (
        <div className="relative min-w-0">
          {catColor && (
            <span
              className="pointer-events-none absolute left-3.5 top-1/2 h-2.5 w-2.5 -translate-y-1/2 rounded-[3px]"
              style={{ background: catColor }}
              aria-hidden="true"
            />
          )}
          <select
            aria-label={categoryAriaLabel}
            value={activeCat}
            onChange={(e) => onCategoryChange(e.target.value as CategoryFilterId)}
            className={`tnum min-h-11 w-full cursor-pointer appearance-none truncate rounded-full border-[1.5px] py-2 pr-8 text-base font-semibold text-bone transition-colors sm:text-sm ${
              catColor ? 'pl-8' : 'pl-3.5'
            } ${activeCat !== 'all' ? 'border-volt/80 bg-ink-3' : 'border-line bg-ink-2'}`}
          >
            {categoryScopes.map((s) => (
              <option key={s.id} value={s.id} className="bg-ink-2 text-bone">
                {s.id === 'all' ? s.label : formatCategoryLabel ? formatCategoryLabel(s) : s.label}
              </option>
            ))}
          </select>
          <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-dust">
            <Icon icon={ArrowDown01Icon} size={16} />
          </span>
        </div>
      )}
    </div>
  );
}
