import {
  AddSquareIcon,
  Cancel01Icon,
  Download04Icon,
  SquareArrowUp02Icon,
  TelegramIcon,
} from '@hugeicons/core-free-icons';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useState } from 'react';
import { useInstall } from '../lib/install';
import { openExternalLink } from '../lib/telegram';
import { useAppStore } from '../store/useAppStore';
import { Icon, Sticker } from './kit';

const NON_TEXT_INPUTS = new Set([
  'button',
  'checkbox',
  'radio',
  'submit',
  'reset',
  'image',
  'file',
  'color',
  'range',
]);

type SurfaceInstallMode = 'prompt' | 'ios' | 'ios-inapp' | 'tg-inapp' | 'tma' | null;

interface InstallHookShape {
  mode: SurfaceInstallMode;
  snoozed: boolean;
  visits: number;
  install(): Promise<boolean>;
  dismiss(): void;
  surface?: string | null;
  openTelegramUrl?: string | null;
  canAddTgHome?: boolean;
  addTgHome?: () => Promise<unknown> | unknown;
}

function isEditableElement(el: EventTarget | null): boolean {
  if (typeof HTMLElement === 'undefined' || !(el instanceof HTMLElement)) return false;
  if (el.tagName === 'TEXTAREA' || el.tagName === 'SELECT') return true;
  if (el.tagName === 'INPUT') {
    return !NON_TEXT_INPUTS.has((el as HTMLInputElement).type.toLowerCase());
  }
  return el.getAttribute('contenteditable') === 'true' || el.isContentEditable;
}

function isMobileDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  return (
    /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  );
}

function safeTelegramHref(rawUrl: unknown): string | null {
  if (typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  return /^(https:\/\/|tg:\/\/)/i.test(trimmed) ? trimmed : null;
}

function useInstallState() {
  const raw: InstallHookShape = useInstall();
  const surface = 'surface' in raw && typeof raw.surface === 'string' ? raw.surface : null;
  const tgMiniAppUrl = safeTelegramHref(
    'openTelegramUrl' in raw ? raw.openTelegramUrl : import.meta.env.VITE_TG_MINIAPP_URL
  );
  const canAddTgHome = 'canAddTgHome' in raw && Boolean(raw.canAddTgHome);
  const addTgHome = 'addTgHome' in raw && typeof raw.addTgHome === 'function' ? raw.addTgHome : null;
  return {
    mode: raw.mode,
    snoozed: raw.snoozed,
    visits: raw.visits,
    install: raw.install,
    dismiss: raw.dismiss,
    surface,
    tgMiniAppUrl,
    canAddTgHome,
    addTgHome,
  };
}

function TelegramLink({
  href,
  label,
  className,
  iconSize = 18,
}: {
  href: string;
  label: string;
  className: string;
  iconSize?: number;
}) {
  // Mobile hands off cleanly without spawning an empty web tab; desktop opens in a new tab.
  const desktopProps = isMobileDevice() ? {} : { target: '_blank' as const, rel: 'noopener noreferrer' };
  return (
    <a href={href} {...desktopProps} className={className}>
      <Icon icon={TelegramIcon} size={iconSize} /> {label}
    </a>
  );
}

/**
 * True while the on-screen keyboard is up.
 * Tracks editable focus plus baseline viewport height so Android interactive-widget=resizes-content
 * (which shrinks window.innerHeight alongside visualViewport.height) is detected reliably.
 */
export function useKeyboardOpen(): boolean {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const vv = window.visualViewport;
    let baseline = Math.max(window.innerHeight, vv?.height ?? 0);
    let resetBaselineUntil = 0;
    let editable = isEditableElement(document.activeElement);
    let focusOutTimer = 0;

    const update = () => {
      const currentFull = Math.max(window.innerHeight, vv?.height ?? 0);
      if (Date.now() < resetBaselineUntil) {
        baseline = currentFull;
      } else {
        baseline = Math.max(baseline, currentFull);
      }
      // The soft keyboard only exists while a text field is focused, and only on touch screens.
      // No height guessing: a remembered taller height (URL bar, share sheet, app switch) used to
      // keep the dock hidden after the keyboard had already gone.
      const touch = window.matchMedia?.('(pointer: coarse)').matches ?? false;
      setOpen(touch && (editable || isEditableElement(document.activeElement)));
    };

    const onFocusIn = (e: FocusEvent) => {
      if (focusOutTimer) {
        window.clearTimeout(focusOutTimer);
        focusOutTimer = 0;
      }
      editable = isEditableElement(e.target) || isEditableElement(document.activeElement);
      update();
    };

    const onFocusOut = (e: FocusEvent) => {
      if (e.relatedTarget && isEditableElement(e.relatedTarget)) {
        editable = true;
        update();
        return;
      }
      if (focusOutTimer) window.clearTimeout(focusOutTimer);
      focusOutTimer = window.setTimeout(() => {
        focusOutTimer = 0;
        editable = isEditableElement(document.activeElement);
        update();
      }, 100);
    };

    const onOrientationChange = () => {
      baseline = Math.max(window.innerHeight, vv?.height ?? 0);
      resetBaselineUntil = Date.now() + 500;
      update();
    };

    const onVisible = () => {
      if (document.visibilityState !== 'visible') return;
      editable = isEditableElement(document.activeElement);
      update();
    };
    document.addEventListener('visibilitychange', onVisible);
    document.addEventListener('focusin', onFocusIn);
    document.addEventListener('focusout', onFocusOut);
    window.addEventListener('resize', update);
    window.addEventListener('orientationchange', onOrientationChange);
    window.screen?.orientation?.addEventListener?.('change', onOrientationChange);
    vv?.addEventListener('resize', update);
    vv?.addEventListener('scroll', update);
    update();

    return () => {
      if (focusOutTimer) window.clearTimeout(focusOutTimer);
      document.removeEventListener('visibilitychange', onVisible);
      document.removeEventListener('focusin', onFocusIn);
      document.removeEventListener('focusout', onFocusOut);
      window.removeEventListener('resize', update);
      window.removeEventListener('orientationchange', onOrientationChange);
      window.screen?.orientation?.removeEventListener?.('change', onOrientationChange);
      vv?.removeEventListener('resize', update);
      vv?.removeEventListener('scroll', update);
    };
  }, []);

  return open;
}

/** Floating card that asks to install or switch surfaces once the player has tried the app. */
export function InstallPrompt() {
  const { mode, surface, snoozed, visits, install, dismiss, tgMiniAppUrl, canAddTgHome, addTgHome } = useInstallState();
  const { stances } = useAppStore();
  const [iosSteps, setIosSteps] = useState(false);
  const keyboard = useKeyboardOpen();
  const engaged = Object.keys(stances).length >= 3 || visits >= 2;
  const hiddenSurface = mode === null || surface === 'standalone';
  const show = !hiddenSurface && !snoozed && engaged && !keyboard;

  return (
    <AnimatePresence>
      {show && (
        <motion.aside
          role="dialog"
          aria-label="Install Stance"
          initial={{ opacity: 0, y: 24 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 24 }}
          transition={{ type: 'spring', duration: 0.4, bounce: 0 }}
          className="fixed inset-x-0 z-40 mx-auto w-[calc(100%-24px)] max-w-[440px] rounded-[24px] border-2 border-ink bg-bone p-4 text-ink"
          style={{ bottom: 'calc(84px + var(--tg-content-safe-area-inset-bottom, 0px))' }}
        >
          <div className="flex items-start gap-3">
            <img src="/icon-192.png" alt="" width={52} height={52} className="h-[52px] w-[52px] shrink-0 rounded-[14px]" />
            <div className="min-w-0 flex-1">
              <p className="poster text-[26px]">
                {mode === 'tg-inapp' ? 'Get the full app' : 'Put Stance on ur home screen'}
              </p>
              <p className="mt-0.5 text-sm font-medium text-ink/75">
                {mode === 'tg-inapp' ? 'Opens cleaner in Telegram or ur browser.' : 'Opens full screen and works offline.'}
              </p>
            </div>
            <button
              type="button"
              aria-label="Not now"
              onClick={dismiss}
              className="-mr-1 -mt-1 grid h-11 w-11 shrink-0 place-items-center rounded-full active:scale-95"
            >
              <Icon icon={Cancel01Icon} size={20} />
            </button>
          </div>

          {mode === 'prompt' && (
            <>
              <button type="button" onClick={() => void install()} className="btn mt-3 w-full bg-ink text-bone">
                <Icon icon={Download04Icon} size={20} /> Install app
              </button>
              {tgMiniAppUrl && (
                <TelegramLink
                  href={tgMiniAppUrl}
                  label="Open in Telegram"
                  className="mt-1.5 flex min-h-11 w-full items-center justify-center gap-2 rounded-[14px] text-sm font-semibold text-ink/80 active:scale-[0.99]"
                />
              )}
            </>
          )}

          {mode === 'ios-inapp' && (
            <p className="mt-3 rounded-[14px] border-2 border-ink bg-ink/10 px-3 py-2.5 text-[15px] font-semibold">
              Open in Safari first, then Share › Add to Home Screen.
            </p>
          )}

          {mode === 'tma' && (
            <>
              {canAddTgHome && addTgHome && (
                <button
                  type="button"
                  onClick={() => {
                    void addTgHome();
                    dismiss();
                  }}
                  className="btn mt-3 w-full bg-ink text-bone"
                >
                  <Icon icon={AddSquareIcon} size={20} /> Add to home screen
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  openExternalLink(window.location.origin);
                  dismiss();
                }}
                className={canAddTgHome ? 'mt-1.5 flex min-h-11 w-full items-center justify-center gap-2 rounded-[14px] text-sm font-semibold text-ink/80 active:scale-[0.99]' : 'btn mt-3 w-full bg-ink text-bone'}
              >
                <Icon icon={Download04Icon} size={20} /> Install web app (PWA)
              </button>
              {!canAddTgHome && (
                <p className="mt-2 rounded-[14px] bg-ink/10 px-3 py-2 text-xs font-semibold text-ink/80">
                  Opens in Safari / Chrome so u can add Stance to ur home screen.
                </p>
              )}
            </>
          )}

          {mode === 'tg-inapp' && (
            <>
              {tgMiniAppUrl && (
                <TelegramLink
                  href={tgMiniAppUrl}
                  label="Open mini app"
                  iconSize={20}
                  className="btn mt-3 w-full bg-ink text-bone"
                />
              )}
              <p className="mt-2.5 rounded-[14px] bg-ink/10 px-3 py-2 text-sm font-semibold text-ink/85">
                Or tap ... to open in Safari / Chrome.
              </p>
            </>
          )}

          {mode === 'ios' && (
            <>
              {iosSteps ? (
                <ol className="mt-3 space-y-2 text-[15px] font-semibold">
                  <li className="flex items-center gap-2 rounded-[14px] bg-ink/10 px-3 py-2.5">
                    <span className="tnum font-mono text-xs">1</span> Tap <Icon icon={SquareArrowUp02Icon} size={20} /> Share
                  </li>
                  <li className="flex items-center gap-2 rounded-[14px] bg-ink/10 px-3 py-2.5">
                    <span className="tnum font-mono text-xs">2</span> Pick <Icon icon={AddSquareIcon} size={20} /> Add to Home Screen
                  </li>
                  <li className="flex items-center gap-2 rounded-[14px] bg-ink/10 px-3 py-2.5">
                    <span className="tnum font-mono text-xs">3</span> Tap Add
                    <span className="ml-auto">
                      <Sticker src="/assets/obj/mobile-phone.png" size={28} />
                    </span>
                  </li>
                  <li className="px-1 text-sm font-medium text-ink/75">No Add to Home Screen? Open this page in Safari first.</li>
                </ol>
              ) : (
                <button type="button" onClick={() => setIosSteps(true)} className="btn mt-3 w-full bg-ink text-bone">
                  How to install
                </button>
              )}
              {tgMiniAppUrl && (
                <TelegramLink
                  href={tgMiniAppUrl}
                  label="Open in Telegram"
                  className="mt-1.5 flex min-h-11 w-full items-center justify-center gap-2 rounded-[14px] text-sm font-semibold text-ink/80 active:scale-[0.99]"
                />
              )}
            </>
          )}
        </motion.aside>
      )}
    </AnimatePresence>
  );
}

/** Always-there install or surface helper for the profile area. Hidden once standalone. */
export function InstallButton() {
  const { mode, surface, install, tgMiniAppUrl, canAddTgHome, addTgHome } = useInstallState();
  const [helpOpen, setHelpOpen] = useState(false);

  if (!mode || surface === 'standalone') return null;

  if (mode === 'tma') {
    return (
      <div>
        {canAddTgHome && addTgHome && (
          <button
            type="button"
            onClick={() => void addTgHome()}
            className="flex min-h-11 items-center gap-2 text-sm font-semibold text-dust"
          >
            <Icon icon={AddSquareIcon} size={18} /> Add home shortcut
          </button>
        )}
        <button
          type="button"
          onClick={() => openExternalLink(window.location.origin)}
          className="flex min-h-11 items-center gap-2 text-sm font-semibold text-dust"
        >
          <Icon icon={Download04Icon} size={18} /> Install as web app (PWA)
        </button>
      </div>
    );
  }

  if (mode === 'tg-inapp') {
    return (
      <div>
        {tgMiniAppUrl ? (
          <TelegramLink
            href={tgMiniAppUrl}
            label="Open mini app"
            className="flex min-h-11 items-center gap-2 text-sm font-semibold text-dust"
          />
        ) : (
          <button
            type="button"
            onClick={() => setHelpOpen((v) => !v)}
            className="flex min-h-11 items-center gap-2 text-sm font-semibold text-dust"
          >
            <Icon icon={Download04Icon} size={18} /> Install app
          </button>
        )}
        {(tgMiniAppUrl || helpOpen) && (
          <p className="mt-1 text-sm text-dust">Or tap ... to open in Safari / Chrome.</p>
        )}
      </div>
    );
  }

  return (
    <div>
      <button
        type="button"
        onClick={() => (mode === 'prompt' ? void install() : setHelpOpen((v) => !v))}
        className="flex min-h-11 items-center gap-2 text-sm font-semibold text-dust"
      >
        <Icon icon={Download04Icon} size={18} /> {mode === 'ios' ? 'How to install' : 'Install app'}
      </button>
      {helpOpen && (
        <p className="mt-1 text-sm text-dust">
          {mode === 'ios-inapp'
            ? 'Open this page in Safari first, then tap Share and Add to Home Screen.'
            : 'Tap Share, then Add to Home Screen.'}
        </p>
      )}
      {tgMiniAppUrl && (
        <TelegramLink
          href={tgMiniAppUrl}
          label="Open in Telegram"
          className="flex min-h-11 items-center gap-2 text-sm font-semibold text-dust"
        />
      )}
    </div>
  );
}
