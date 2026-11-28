import {
  AnimatePresence,
  animate,
  motion,
  useDragControls,
  useIsPresent,
  useMotionValue,
  useReducedMotion,
  useTransform,
} from 'motion/react';
import {
  useEffect,
  useId,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type RefObject,
} from 'react';
import { createPortal } from 'react-dom';
import { getRuntime } from '../lib/runtime';
import { haptic, registerTelegramBackButton } from '../lib/telegram';

export interface BottomSheetProps {
  open: boolean;
  onClose: () => void;
  title: string;
  right?: ReactNode;
  initialFocusRef?: RefObject<HTMLElement | null>;
  children: ReactNode;
}

const DISMISS_OFFSET = 110;
const DISMISS_VELOCITY = 500;

function getFocusableElements(container: HTMLElement): HTMLElement[] {
  const selector =
    'button:not([disabled]), [href], input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
  return Array.from(container.querySelectorAll<HTMLElement>(selector)).filter((el) => {
    if (el.getAttribute('aria-hidden') === 'true') return false;
    const style = getComputedStyle(el);
    return style.display !== 'none' && style.visibility !== 'hidden';
  });
}

function SheetPanel({
  onClose,
  title,
  right,
  initialFocusRef,
  children,
}: Omit<BottomSheetProps, 'open'>) {
  const reduce = useReducedMotion();
  const isPresent = useIsPresent();
  const titleId = useId();
  const sheetRef = useRef<HTMLDivElement | null>(null);
  const dismissingRef = useRef(false);
  const exitDurationRef = useRef(0.22);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const triggerClose = () => {
    if (dismissingRef.current) return;
    dismissingRef.current = true;
    exitDurationRef.current = 0.22;
    onCloseRef.current();
  };

  const y = useMotionValue(0);
  const overlayOpacity = useTransform(y, [0, 320], [1, 0]);
  const dragControls = useDragControls();

  const [vvHeight, setVvHeight] = useState<number | null>(() =>
    typeof window !== 'undefined' ? (window.visualViewport?.height ?? window.innerHeight) : null
  );
  const enterY = Math.min(360, Math.round((vvHeight ?? 590) * 0.6));

  useEffect(() => {
    const target = initialFocusRef?.current ?? sheetRef.current;
    const raf = requestAnimationFrame(() => {
      (initialFocusRef?.current ?? target)?.focus();
    });
    return () => cancelAnimationFrame(raf);
  }, [initialFocusRef]);

  useEffect(() => {
    return registerTelegramBackButton(() => triggerClose());
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const vv = window.visualViewport;
    const updateViewport = () => {
      setVvHeight(vv?.height ?? window.innerHeight);
    };
    updateViewport();
    vv?.addEventListener('resize', updateViewport);
    window.addEventListener('resize', updateViewport);
    return () => {
      vv?.removeEventListener('resize', updateViewport);
      window.removeEventListener('resize', updateViewport);
    };
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        triggerClose();
        return;
      }
      if (e.key !== 'Tab' || !sheetRef.current) return;
      const focusables = getFocusableElements(sheetRef.current);
      if (focusables.length === 0) {
        e.preventDefault();
        sheetRef.current.focus();
        return;
      }
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const active = document.activeElement;
      if (e.shiftKey) {
        if (active === first || active === sheetRef.current || !sheetRef.current.contains(active)) {
          e.preventDefault();
          last.focus();
        }
      } else if (active === last || !sheetRef.current.contains(active)) {
        e.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, []);

  const handleHeaderPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button, a, input, select, textarea')) return;
    dragControls.start(e);
  };

  const sheetMaxHeight =
    vvHeight !== null
      ? `min(calc(var(--app-vh) - 20px), ${Math.max(200, Math.round(vvHeight - 16))}px)`
      : 'calc(var(--app-vh) - 20px)';

  return (
    <div
      className={`fixed inset-0 z-50 flex items-end justify-center ${
        isPresent ? '' : 'pointer-events-none'
      }`}
    >
      <motion.div
        aria-hidden="true"
        onClick={() => triggerClose()}
        initial={reduce ? { opacity: 0 } : undefined}
        animate={reduce ? { opacity: 1 } : undefined}
        exit={reduce ? { opacity: 0, transition: { duration: 0.01 } } : { opacity: 0 }}
        transition={{ duration: 0.18, ease: [0.23, 1, 0.32, 1] }}
        style={reduce ? undefined : { opacity: overlayOpacity }}
        className="fixed inset-0 touch-none bg-ink/75"
      />

      <motion.div
        ref={sheetRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        initial={reduce ? { opacity: 0 } : { y: enterY }}
        animate={reduce ? { opacity: 1 } : { y: 0 }}
        exit={
          reduce
            ? { opacity: 0, transition: { duration: 0.01 } }
            : {
                y: sheetRef.current?.offsetHeight || enterY,
                transition: { duration: exitDurationRef.current, ease: [0.23, 1, 0.32, 1] },
              }
        }
        transition={
          reduce ? { duration: 0.01 } : { type: 'spring', duration: 0.36, bounce: 0 }
        }
        drag="y"
        dragControls={dragControls}
        dragListener={false}
        dragConstraints={{ top: 0 }}
        dragElastic={{ top: 0.08, bottom: 0.25 }}
        dragMomentum={false}
        onDragEnd={(_, info) => {
          if (dismissingRef.current) return;
          if (info.offset.y > DISMISS_OFFSET || info.velocity.y > DISMISS_VELOCITY) {
            dismissingRef.current = true;
            if (getRuntime().isTma) haptic('tap');
            const targetY = sheetRef.current?.offsetHeight || enterY;
            const remaining = Math.max(40, targetY - y.get());
            exitDurationRef.current = reduce
              ? 0.01
              : Math.max(0.12, Math.min(0.22, remaining / Math.max(850, info.velocity.y)));
            onCloseRef.current();
            return;
          }
          animate(
            y,
            0,
            reduce
              ? { duration: 0.12 }
              : { type: 'spring', duration: 0.42, bounce: 0.15, velocity: info.velocity.y }
          );
        }}
        style={{ y, maxHeight: sheetMaxHeight }}
        className="relative z-10 flex w-full max-w-[540px] flex-col overflow-hidden rounded-t-[26px] border-t border-line bg-ink-2 text-bone focus:outline-none"
      >
        <div
          onPointerDown={handleHeaderPointerDown}
          className="touch-none shrink-0 border-b border-line/70 px-4 pb-2.5 pt-2.5 select-none"
        >
          <div className="mx-auto mb-2 h-1 w-10 rounded-full bg-line" aria-hidden="true" />
          <div className="flex min-h-11 items-center justify-between gap-3">
            <h2 id={titleId} className="poster min-w-0 truncate text-[26px] text-bone">
              {title}
            </h2>
            {right ? <div className="flex min-h-11 shrink-0 items-center">{right}</div> : null}
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-[max(20px,var(--safe-bottom))] pt-3">
          {children}
        </div>
      </motion.div>
    </div>
  );
}

export function BottomSheet({
  open,
  onClose,
  title,
  right,
  initialFocusRef,
  children,
}: BottomSheetProps) {
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const wasOpenRef = useRef(false);

  useEffect(() => {
    if (open) {
      wasOpenRef.current = true;
      previousFocusRef.current =
        typeof document !== 'undefined' && document.activeElement instanceof HTMLElement
          ? document.activeElement
          : null;
      return;
    }

    if (wasOpenRef.current) {
      wasOpenRef.current = false;
      const prev = previousFocusRef.current;
      previousFocusRef.current = null;
      if (prev && prev.isConnected) {
        prev.focus();
      }
    }
  }, [open]);

  useEffect(() => {
    return () => {
      if (wasOpenRef.current && previousFocusRef.current?.isConnected) {
        previousFocusRef.current.focus();
      }
    };
  }, []);

  if (typeof document === 'undefined') return null;

  return createPortal(
    <AnimatePresence>
      {open && (
        <SheetPanel
          key="bottom-sheet-panel"
          onClose={onClose}
          title={title}
          right={right}
          initialFocusRef={initialFocusRef}
        >
          {children}
        </SheetPanel>
      )}
    </AnimatePresence>,
    document.body
  );
}
