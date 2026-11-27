import { CloudOffIcon, CloudSavingDone01Icon, CloudSyncIcon, CloudAlertIcon } from '@hugeicons/core-free-icons';
import { useAppStore } from '../store/useAppStore';
import { Icon } from './kit';

/** Says plainly whether this device's picks are saved online. */
export function SyncBadge() {
  const { user, sync, syncNow } = useAppStore();
  if (!user) return null;
  const { online, syncing, pending, error, persistent } = sync;

  let icon = CloudSavingDone01Icon;
  let text = 'Synced';
  let tone = 'text-volt';
  if (!persistent) {
    icon = CloudAlertIcon;
    text = pending ? `${pending} at risk · device storage off` : 'Device storage off';
    tone = 'text-hot';
  } else if (!online) {
    icon = CloudOffIcon;
    text = pending ? `Offline · ${pending} saved here` : 'Offline';
    tone = 'text-dust';
  } else if (syncing) {
    icon = CloudSyncIcon;
    text = 'Syncing';
    tone = 'text-bone';
  } else if (error || pending) {
    icon = CloudAlertIcon;
    text = pending ? `${pending} waiting · retry` : 'Sync issue · retry';
    tone = 'text-hot';
  }

  return (
    <button
      type="button"
      onClick={() => online && !syncing && void syncNow()}
      aria-live="polite"
      aria-label={`Sync status: ${text}`}
      className={`inline-flex min-h-11 items-center gap-1.5 rounded-full bg-ink-2 px-3 text-xs font-semibold ${tone}`}
    >
      <Icon icon={icon} size={16} /> <span className="tnum">{text}</span>
    </button>
  );
}
