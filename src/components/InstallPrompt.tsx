import { AddSquareIcon, Cancel01Icon, Download04Icon, SquareArrowUp02Icon } from '@hugeicons/core-free-icons';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useState } from 'react';
import { useInstall } from '../lib/install';
import { useAppStore } from '../store/useAppStore';
import { Icon, Sticker } from './kit';

/** True while the on-screen keyboard is up (the dock hides then, so the card would float). */
export function useKeyboardOpen() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const onResize = () => setOpen(window.innerHeight - vv.height > 150);
    vv.addEventListener('resize', onResize);
    return () => vv.removeEventListener('resize', onResize);
  }, []);
  return open;
}

/** Floating card that asks to install the app once the player has had a taste of it. */
export function InstallPrompt() {
  const { mode, snoozed, visits, install, dismiss } = useInstall();
  const { stances } = useAppStore();
  const [iosSteps, setIosSteps] = useState(false);
  const keyboard = useKeyboardOpen();
  const engaged = Object.keys(stances).length >= 3 || visits >= 2;
  const show = mode !== null && !snoozed && engaged && !keyboard;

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
          className="fixed inset-x-0 z-40 mx-auto w-[calc(100%-24px)] max-w-[440px] rounded-[24px] bg-bone p-4 text-ink shadow-[0_12px_40px_rgb(0_0_0/0.45)]"
          style={{ bottom: 'calc(max(10px, env(safe-area-inset-bottom)) + 76px)' }}
        >
          <div className="flex items-start gap-3">
            <img src="/icon-192.png" alt="" width={52} height={52} className="h-[52px] w-[52px] shrink-0 rounded-[14px]" />
            <div className="min-w-0 flex-1">
              <p className="poster text-[26px]">Put Stance on ur home screen</p>
              <p className="mt-0.5 text-sm font-medium text-ink/70">Opens full screen and works offline.</p>
            </div>
            <button type="button" aria-label="Not now" onClick={dismiss} className="-mr-1 -mt-1 grid h-11 w-11 shrink-0 place-items-center rounded-full active:scale-95">
              <Icon icon={Cancel01Icon} size={20} />
            </button>
          </div>

          {mode === 'prompt' && (
            <button type="button" onClick={() => void install()} className="btn mt-3 w-full bg-ink text-bone">
              <Icon icon={Download04Icon} size={20} /> Install app
            </button>
          )}

          {mode === 'ios-inapp' && (
            <p className="mt-3 rounded-[14px] bg-ink/10 px-3 py-2.5 text-[15px] font-semibold">
              This app's browser can't install it. Tap ••• or the compass, open in Safari, then tap Share and Add to Home Screen.
            </p>
          )}

          {mode === 'ios' &&
            (iosSteps ? (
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
                <li className="px-1 text-sm font-medium text-ink/70">No Add to Home Screen? Open this page in Safari first.</li>
              </ol>
            ) : (
              <button type="button" onClick={() => setIosSteps(true)} className="btn mt-3 w-full bg-ink text-bone">
                Show me how
              </button>
            ))}
        </motion.aside>
      )}
    </AnimatePresence>
  );
}

/** Always-there install button for the profile area. Hidden once installed. */
export function InstallButton() {
  const { mode, install } = useInstall();
  const [iosHelp, setIosHelp] = useState(false);
  if (!mode) return null;
  return (
    <div>
      <button type="button" onClick={() => (mode === 'prompt' ? void install() : setIosHelp((v) => !v))} className="flex min-h-11 items-center gap-2 text-sm font-semibold text-dust">
        <Icon icon={Download04Icon} size={18} /> Install the app
      </button>
      {iosHelp && (
        <p className="mt-1 text-sm text-dust">
          {mode === 'ios-inapp' ? 'Open this page in Safari first, then tap Share and Add to Home Screen.' : 'Tap Share, then Add to Home Screen.'}
        </p>
      )}
    </div>
  );
}
