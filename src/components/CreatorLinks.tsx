import { Copy01Icon, Linkedin01Icon, Mail01Icon, TelegramIcon } from '@hugeicons/core-free-icons';
import { toast } from 'sonner';
import { CREATOR } from '../lib/creator';
import { getRuntime } from '../lib/runtime';
import { copyTextSafe } from '../lib/share';
import { isMobileDevice, openExternalLink } from '../lib/telegram';
import { Icon } from './kit';

function handleExternalClick(e: React.MouseEvent<HTMLAnchorElement>, url: string) {
  if (getRuntime().isTma) {
    e.preventDefault();
    openExternalLink(url);
  }
}

async function copyEmailOnly(e?: React.MouseEvent) {
  if (e) e.preventDefault();
  if (await copyTextSafe(CREATOR.email)) {
    toast.success(`Copied ${CREATOR.email}`);
  } else {
    toast.error(`Email: ${CREATOR.email}`);
  }
}

export function CreatorLinks({ variant = 'strip' }: { variant?: 'strip' | 'card' }) {
  const isTma = getRuntime().isTma;
  const extProps = isMobileDevice() ? {} : { target: '_blank' as const, rel: 'noopener noreferrer' };

  const handleEmailClick = (e: React.MouseEvent<HTMLAnchorElement>) => {
    if (isTma) {
      void copyEmailOnly(e);
    }
  };

  if (variant === 'card') {
    return (
      <section className="mt-6 rounded-[28px] bg-ink-2 p-3.5" aria-labelledby="creator-h">
        <div className="flex items-baseline justify-between gap-2">
          <h2 id="creator-h" className="poster text-2xl">
            Built by {CREATOR.shortName}
          </h2>
          <span className="text-xs font-medium text-dust">{CREATOR.name}</span>
        </div>
        <div className="mt-3 grid grid-cols-1 gap-2">
          <a
            href={CREATOR.telegramUrl}
            {...extProps}
            onClick={(e) => handleExternalClick(e, CREATOR.telegramUrl)}
            className="flex min-h-11 items-center justify-between rounded-[14px] bg-ink px-3.5 text-sm font-semibold text-bone transition-colors hover:bg-ink-3"
          >
            <span className="inline-flex items-center gap-2.5">
              <span className="text-volt"><Icon icon={TelegramIcon} size={18} /></span>
              Telegram
            </span>
            <span className="font-mono text-xs text-dust">{CREATOR.telegramHandle}</span>
          </a>
          <a
            href={CREATOR.linkedinUrl}
            {...extProps}
            onClick={(e) => handleExternalClick(e, CREATOR.linkedinUrl)}
            className="flex min-h-11 items-center justify-between rounded-[14px] bg-ink px-3.5 text-sm font-semibold text-bone transition-colors hover:bg-ink-3"
          >
            <span className="inline-flex items-center gap-2.5">
              <span className="text-volt"><Icon icon={Linkedin01Icon} size={18} /></span>
              LinkedIn
            </span>
            <span className="font-mono text-xs text-dust">Profile</span>
          </a>
          <div className="flex items-center gap-2">
            <a
              href={`mailto:${CREATOR.email}`}
              onClick={handleEmailClick}
              className="flex min-h-11 min-w-0 flex-1 items-center justify-between gap-2 rounded-[14px] bg-ink px-3.5 text-sm font-semibold text-bone transition-colors hover:bg-ink-3"
            >
              <span className="inline-flex shrink-0 items-center gap-2.5">
                <span className="text-volt"><Icon icon={Mail01Icon} size={18} /></span>
                Email
              </span>
              <span className="truncate font-mono text-xs text-dust">{CREATOR.email}</span>
            </a>
            <button
              type="button"
              onClick={() => void copyEmailOnly()}
              aria-label={`Copy ${CREATOR.email}`}
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[14px] bg-ink text-dust transition-colors hover:bg-ink-3 hover:text-bone"
            >
              <Icon icon={Copy01Icon} size={16} />
            </button>
          </div>
        </div>
      </section>
    );
  }

  return (
    <div className="mt-6 flex flex-col items-center gap-2 text-center" aria-label="Creator contact links">
      <p className="text-xs font-medium text-dust">Built by {CREATOR.shortName}</p>
      <div className="flex flex-wrap items-center justify-center gap-2">
        <a
          href={CREATOR.telegramUrl}
          {...extProps}
          onClick={(e) => handleExternalClick(e, CREATOR.telegramUrl)}
          className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-line bg-ink-2 px-3.5 text-xs font-semibold text-bone transition-colors hover:border-volt/50"
        >
          <span className="text-volt"><Icon icon={TelegramIcon} size={15} /></span>
          {CREATOR.telegramHandle}
        </a>
        <a
          href={CREATOR.linkedinUrl}
          {...extProps}
          onClick={(e) => handleExternalClick(e, CREATOR.linkedinUrl)}
          className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-line bg-ink-2 px-3.5 text-xs font-semibold text-bone transition-colors hover:border-volt/50"
        >
          <span className="text-volt"><Icon icon={Linkedin01Icon} size={15} /></span>
          LinkedIn
        </a>
        <a
          href={`mailto:${CREATOR.email}`}
          onClick={handleEmailClick}
          className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-line bg-ink-2 px-3.5 text-xs font-semibold text-bone transition-colors hover:border-volt/50"
        >
          <span className="text-volt"><Icon icon={Mail01Icon} size={15} /></span>
          Email
        </a>
      </div>
    </div>
  );
}
