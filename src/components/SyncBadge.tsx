import { CloudOffIcon, CloudSavingDone01Icon, CloudSyncIcon, CloudAlertIcon, RefreshIcon } from '@hugeicons/core-free-icons';
import { useAppStore } from '../store/useAppStore';
import { Icon } from './kit';

/** Says plainly whether this device's picks are saved online. */
export function SyncBadge() {
  const { user, sync, syncNow } = useAppStore();
  if (!user) return null;
  const { online, syncing, pending, error, persistent } = sync;

  let icon = CloudSavingDone01Icon;
  let label = 'Synced';
  let status = 'Synced';
  let tone = 'text-volt';
  let retry = false;
  if (!persistent) {
    icon = CloudAlertIcon;
    label = 'Storage off';
    status = pending ? `${pending} picks at risk, device storage off` : 'Device storage off';
    tone = 'text-hot';
  } else if (!online) {
    icon = CloudOffIcon;
    label = 'Offline';
    status = pending ? `Offline, ${pending} picks saved here` : 'Offline';
    tone = 'text-dust';
  } else if (syncing) {
    icon = CloudSyncIcon;
    label = 'Syncing';
    status = 'Syncing';
    tone = 'text-bone';
  } else if (error || pending) {
    icon = CloudAlertIcon;
    label = pending ? 'Waiting' : 'Sync issue';
    status = pending ? `${pending} picks waiting to sync` : 'Sync issue';
    tone = 'text-hot';
    retry = true;
  }

  return (
    <span className="inline-flex items-center gap-1.5">
      <span
        role="status"
        aria-live="polite"
        aria-label={`Sync status: ${status}`}
        className={`inline-flex min-h-11 items-center gap-1.5 rounded-full bg-ink-2 px-3 text-xs font-semibold ${tone}`}
      >
        <Icon icon={icon} size={16} />
        <span aria-hidden="true">{label}</span>
        {pending > 0 && (
          <span aria-hidden="true" className="tnum rounded-full bg-ink-3 px-1.5 py-0.5 font-mono text-[10px] text-bone">
            {pending}
          </span>
        )}
      </span>
      {retry && (
        <button
          type="button"
          onClick={() => void syncNow()}
          aria-label="Retry sync"
          className="inline-flex min-h-11 min-w-11 items-center justify-center gap-1 rounded-full bg-ink-2 px-3 text-xs font-semibold text-bone active:scale-95"
        >
          <Icon icon={RefreshIcon} size={16} /> Retry
        </button>
      )}
    </span>
  );
}
