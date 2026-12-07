import { useGuessesAboutMe } from '../lib/guessRemote';
import {
  FireIcon,
  GameController03Icon,
  Home09Icon,
  PlusSignIcon,
  UserGroupIcon,
} from '@hugeicons/core-free-icons';
import { MotionConfig } from 'motion/react';
import { useCallback, useLayoutEffect, useRef, type PointerEvent, type ReactNode } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { closestNavTarget, navDragTargetAt, navGestureIntent, navTargetAt } from '../lib/navGesture';
import {
  constrainLensPose,
  createInstantLensMotion,
  dynamicDragLensPose,
  heldLensPose,
  lensCornerRadius,
  type LensBounds,
  type LensPose,
  type NavLensMotion,
} from '../lib/navLensMotion';
import { createNavLensMotion } from '../lib/navLensSpring';
import { useAppStore } from '../store/useAppStore';
import { InstallPrompt, useKeyboardOpen } from './InstallPrompt';
import { Icon } from './kit';

const TABS = [
  { to: '/', label: 'Decks', icon: Home09Icon, navIndex: 0 },
  { to: '/discover', label: 'Did u know', icon: FireIcon, navIndex: 1 },
  { to: 'PLAY', label: 'Play', icon: GameController03Icon, navIndex: -1 },
  { to: '/friends', label: 'Friends', icon: UserGroupIcon, navIndex: 2 },
  { to: '/create', label: 'Create', icon: PlusSignIcon, navIndex: 3 },
] as const;

const NAV_TABS = TABS.filter((t): t is Exclude<(typeof TABS)[number], { to: 'PLAY' }> => t.to !== 'PLAY');

type Target = DOMRect & { index: number; pose: LensPose };
type Geometry = {
  originX: number;
  originY: number;
  targets: Target[];
  width: number;
  height: number;
  bounds: LensBounds;
  dock: DOMRect;
  centerObstacle: DOMRect | null;
};
type Gesture = {
  pointerId: number;
  startX: number;
  startY: number;
  x: number;
  y: number;
  previousX: number;
  previousTime: number;
  velocity: number;
  dragging: boolean;
  layout: Geometry;
  rest: LensPose;
  held: LensPose;
};

function measureDock(dock: HTMLElement): Geometry | null {
  const bar = dock.getBoundingClientRect();
  const originX = bar.left + dock.clientLeft;
  const originY = bar.top + dock.clientTop;
  const targets = Array.from(dock.querySelectorAll<HTMLAnchorElement>('[data-nav-link]')).map((link, index) => {
    const rect = link.getBoundingClientRect();
    return Object.assign(rect, {
      index,
      pose: {
        x: rect.left - originX + rect.width / 2,
        y: rect.top - originY + rect.height / 2,
        width: rect.width,
        height: rect.height,
      },
    });
  });
  if (targets.length === 0 || dock.clientWidth === 0 || dock.clientHeight === 0) return null;
  const centerObstacle = dock.querySelector<HTMLElement>('[data-nav-center]')?.getBoundingClientRect() ?? null;
  return {
    originX,
    originY,
    targets,
    width: targets[0].width,
    height: targets[0].height,
    dock: bar,
    centerObstacle,
    bounds: {
      left: 4,
      top: 4,
      right: Math.max(4, dock.clientWidth - 4),
      bottom: Math.max(4, dock.clientHeight - 4),
    },
  };
}

function sameGeometry(before: Geometry | null, after: Geometry | null): boolean {
  if (!before || !after) return before === after;
  if (
    before.dock.width !== after.dock.width ||
    before.dock.height !== after.dock.height ||
    before.bounds.left !== after.bounds.left ||
    before.bounds.top !== after.bounds.top ||
    before.bounds.right !== after.bounds.right ||
    before.bounds.bottom !== after.bounds.bottom ||
    before.targets.length !== after.targets.length
  ) {
    return false;
  }
  const sameObstacle =
    Boolean(before.centerObstacle) === Boolean(after.centerObstacle) &&
    (!before.centerObstacle ||
      !after.centerObstacle ||
      (before.centerObstacle.left - before.originX === after.centerObstacle.left - after.originX &&
        before.centerObstacle.top - before.originY === after.centerObstacle.top - after.originY &&
        before.centerObstacle.width === after.centerObstacle.width &&
        before.centerObstacle.height === after.centerObstacle.height));
  if (!sameObstacle) return false;
  return before.targets.every((b, i) => {
    const a = after.targets[i];
    return (
      a !== undefined &&
      b.pose.x === a.pose.x &&
      b.pose.y === a.pose.y &&
      b.pose.width === a.pose.width &&
      b.pose.height === a.pose.height
    );
  });
}

function draggedPose(current: Gesture, x: number, velocity = current.velocity): LensPose {
  const { targets, originX } = current.layout;
  const dynamic = dynamicDragLensPose(current.rest, current.held, velocity);
  return {
    ...dynamic,
    x: Math.max(targets[0].pose.x - 4, Math.min(targets[targets.length - 1].pose.x + 4, x - originX)),
  };
}

function dragTarget(current: Gesture, x: number, y: number): number | null {
  const layout = current.layout;
  const pose = constrainLensPose(draggedPose(current, x), layout.bounds);
  return navDragTargetAt(
    layout.targets,
    x,
    y,
    {
      left: layout.originX + pose.x - pose.width / 2,
      right: layout.originX + pose.x + pose.width / 2,
      top: layout.originY + pose.y - pose.height / 2,
      bottom: layout.originY + pose.y + pose.height / 2,
    },
    layout.dock,
    layout.centerObstacle
  );
}

export function DockBar({
  onPointerNavigate,
  keyboardHidden = false,
}: {
  onPointerNavigate?: () => void;
  keyboardHidden?: boolean;
}) {
  const { pathname } = useLocation();
  const routerNavigate = useNavigate();
  const { packs, stances, friends, authState } = useAppStore();
  const guessed = useGuessesAboutMe(authState === 'signedIn');
  // Friend requests plus unseen "friend guessed u" rounds both live under Friends.
  const requests =
    friends.filter((f) => f.status === 'pending_incoming').length + (guessed ?? []).filter((r) => !r.seen).length;
  const nextDeck = packs.find((p) => p.questionIds.some((id) => !stances[id]))?.id ?? 'all-106';
  const active = (to: string) => (to === '/' ? pathname === '/' : pathname.startsWith(to));
  const selectedIndex = NAV_TABS.findIndex((t) => active(t.to));

  const dockRef = useRef<HTMLDivElement>(null);
  const lensRef = useRef<HTMLSpanElement>(null);
  const motion = useRef<NavLensMotion | null>(null);
  const observer = useRef<ResizeObserver | null>(null);
  const geometry = useRef<Geometry | null>(null);
  const reduced = useRef(false);
  const gesture = useRef<Gesture | null>(null);
  const frame = useRef(0);
  const stopTimer = useRef(0);
  const pendingRestoreFrame = useRef(0);
  const pendingNav = useRef<number | null>(null);
  const suppressClickUntil = useRef(0);
  const cancelledPress = useRef(false);
  const selection = useRef(selectedIndex);

  const applyGeometry = useCallback((layout: Geometry | null, lens: HTMLSpanElement) => {
    const changed = !sameGeometry(geometry.current, layout);
    if (changed) {
      geometry.current = layout;
      if (layout) {
        lens.style.width = `${layout.width}px`;
        lens.style.height = `${layout.height}px`;
      }
    }
    return changed;
  }, []);

  const finishGesture = useCallback(() => {
    const dock = dockRef.current;
    const current = gesture.current;
    cancelAnimationFrame(frame.current);
    frame.current = 0;
    cancelAnimationFrame(pendingRestoreFrame.current);
    pendingRestoreFrame.current = 0;
    window.clearTimeout(stopTimer.current);
    stopTimer.current = 0;
    gesture.current = null;
    if (current?.dragging) suppressClickUntil.current = performance.now() + 500;
    if (dock) {
      if (current && dock.hasPointerCapture?.(current.pointerId)) dock.releasePointerCapture(current.pointerId);
      delete dock.dataset.scrubbing;
      delete dock.dataset.pressed;
    }
    return current;
  }, []);

  const settle = useCallback((index: number, options: { immediate?: boolean; pulse?: boolean; releaseVelocity?: number } = {}) => {
    const lens = lensRef.current;
    const layout = geometry.current;
    const controller = motion.current;
    if (!lens || !layout || !controller) return;
    const pose = layout.targets[index]?.pose;
    const wasHidden = lens.hidden;
    lens.hidden = !pose;
    if (!pose) {
      controller.jump(layout.targets[0].pose);
      return;
    }
    if (reduced.current || options.immediate || wasHidden) controller.jump(pose);
    else controller.settle(pose, options);
  }, []);

  const restoreSelection = useCallback(
    (immediate = false) => {
      const dock = dockRef.current;
      if (dock) delete dock.dataset.preview;
      settle(selection.current, { immediate });
    },
    [settle]
  );

  const cancel = useCallback(
    (immediate = false) => {
      if (finishGesture()) cancelledPress.current = true;
      restoreSelection(immediate);
    },
    [finishGesture, restoreSelection]
  );

  useLayoutEffect(() => {
    const dock = dockRef.current;
    const lens = lensRef.current;
    if (!dock || !lens) return;
    const preference = window.matchMedia('(prefers-reduced-motion: reduce)');
    reduced.current = preference.matches;

    const paint = (next: LensPose) => {
      const layout = geometry.current;
      if (!layout) return;
      const pose = constrainLensPose(next, layout.bounds);
      lens.style.transform = `translate3d(${pose.x - layout.width / 2}px, ${pose.y - layout.height / 2}px, 0) scale(${pose.width / layout.width}, ${pose.height / layout.height})`;
      lens.style.borderRadius = lensCornerRadius(pose, layout.width, layout.height);
    };

    const activity = (active: boolean) => {
      if (active) dock.dataset.animating = 'true';
      else delete dock.dataset.animating;
    };

    let controller: NavLensMotion = reduced.current ? createInstantLensMotion(paint) : createNavLensMotion(paint, activity);
    motion.current = controller;

    const updateLayout = () => {
      if (dock.clientWidth === 0) {
        cancel(true);
        geometry.current = null;
        lens.hidden = true;
        return;
      }
      if (applyGeometry(measureDock(dock), lens)) cancel(true);
    };

    const onPreference = () => {
      reduced.current = preference.matches;
      const last = geometry.current?.targets[selection.current]?.pose;
      controller.destroy();
      controller = reduced.current ? createInstantLensMotion(paint) : createNavLensMotion(paint, activity);
      motion.current = controller;
      if (last && !lens.hidden) controller.jump(last);
      cancel(true);
    };
    const onBlur = () => cancel(true);
    const onVisibility = () => {
      if (document.hidden) cancel(true);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && gesture.current) cancel();
    };

    const resize = new ResizeObserver(updateLayout);
    resize.observe(dock);
    observer.current = resize;
    // Place the lens synchronously before first paint so returning from immersive routes never flashes.
    updateLayout();
    preference.addEventListener('change', onPreference);
    window.addEventListener('resize', updateLayout);
    window.addEventListener('blur', onBlur);
    window.addEventListener('popstate', onBlur);
    window.addEventListener('keydown', onKeyDown);
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      finishGesture();
      controller.destroy();
      motion.current = null;
      geometry.current = null;
      observer.current = null;
      resize.disconnect();
      preference.removeEventListener('change', onPreference);
      window.removeEventListener('resize', updateLayout);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('popstate', onBlur);
      window.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [applyGeometry, cancel, finishGesture]);

  useLayoutEffect(() => {
    selection.current = selectedIndex;
    if (pendingNav.current === selectedIndex) {
      pendingNav.current = null;
      const dock = dockRef.current;
      if (dock) delete dock.dataset.preview;
      return;
    }
    pendingNav.current = null;
    if (!gesture.current) restoreSelection();
  }, [selectedIndex, pathname, restoreSelection]);

  const navigate = useCallback(
    (index: number, current?: Gesture, fromPointer = false) => {
      cancelAnimationFrame(pendingRestoreFrame.current);
      pendingRestoreFrame.current = 0;
      const dock = dockRef.current;
      if (dock) dock.dataset.preview = String(index);
      settle(index, {
        pulse: !current?.dragging,
        releaseVelocity: current?.dragging ? current.velocity : undefined,
      });
      const to = NAV_TABS[index]?.to;
      if (!to) return;
      if (pathname === to) {
        restoreSelection();
        return;
      }
      pendingNav.current = index;
      routerNavigate(to);
      if (fromPointer) onPointerNavigate?.();
    },
    [onPointerNavigate, pathname, restoreSelection, routerNavigate, settle]
  );

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (!event.isPrimary) {
      cancel();
      return;
    }
    cancelledPress.current = false;
    suppressClickUntil.current = 0;
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
    const dock = event.currentTarget;
    if (!(event.target instanceof Element) || !event.target.closest('[data-nav-link]')) return;
    const lens = lensRef.current;
    if (!motion.current || !lens) return;
    const layout = measureDock(dock);
    if (!layout) return;
    const index = navTargetAt(layout.targets, event.clientX, event.clientY);
    if (index === null) return;
    const changed = applyGeometry(layout, lens);
    if (changed) {
      observer.current?.unobserve(dock);
      observer.current?.observe(dock);
    }
    const rest = layout.targets[index].pose;
    const held = heldLensPose(rest);
    gesture.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      x: event.clientX,
      y: event.clientY,
      previousX: event.clientX,
      previousTime: event.timeStamp,
      velocity: 0,
      dragging: false,
      layout,
      rest,
      held,
    };
    dock.dataset.pressed = 'true';
    dock.dataset.preview = String(index);
    if (lens.hidden || changed) {
      motion.current.jump(rest);
      lens.hidden = false;
    }
    if (reduced.current) motion.current.jump(rest);
    else motion.current.hold(held);
  };

  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const current = gesture.current;
    if (!current || current.pointerId !== event.pointerId) return;
    if (!current.dragging) {
      const intent = navGestureIntent(event.clientX - current.startX, event.clientY - current.startY);
      if (intent === 'cancel') {
        suppressClickUntil.current = performance.now() + 500;
        cancel();
        return;
      }
      if (intent === 'pending') return;
      current.dragging = true;
      event.currentTarget.setPointerCapture?.(event.pointerId);
      event.currentTarget.dataset.scrubbing = 'true';
    }
    event.preventDefault();
    window.clearTimeout(stopTimer.current);
    const elapsed = Math.max(1, event.timeStamp - current.previousTime);
    const speed = Math.max(-2000, Math.min(2000, ((event.clientX - current.previousX) * 1000) / elapsed));
    if (current.velocity === 0 && current.previousX === current.startX) {
      current.velocity = speed;
    } else {
      current.velocity += (speed - current.velocity) * (1 - Math.exp(-elapsed / 40));
    }
    current.previousX = event.clientX;
    current.previousTime = event.timeStamp;
    current.x = event.clientX;
    current.y = event.clientY;

    stopTimer.current = window.setTimeout(() => {
      const activeGesture = gesture.current;
      if (!activeGesture || !activeGesture.dragging || reduced.current) return;
      activeGesture.velocity = 0;
      motion.current?.follow(draggedPose(activeGesture, activeGesture.x, 0), 0);
    }, 80);

    if (frame.current) return;
    frame.current = requestAnimationFrame(() => {
      frame.current = 0;
      const dock = dockRef.current;
      if (!dock || gesture.current !== current) return;
      const target = dragTarget(current, current.x, current.y);
      const preview = target === null ? 'none' : String(target);
      if (dock.dataset.preview !== preview) dock.dataset.preview = preview;
      if (reduced.current) settle(target ?? selection.current, { immediate: true });
      else motion.current?.follow(draggedPose(current, current.x), current.velocity);
    });
  };

  const onPointerUp = (event: PointerEvent<HTMLDivElement>) => {
    const current = gesture.current;
    if (!current || current.pointerId !== event.pointerId) return;
    if (!current.dragging) {
      const releaseIntent = navGestureIntent(event.clientX - current.startX, event.clientY - current.startY);
      if (releaseIntent === 'cancel') {
        cancel();
        return;
      }
      current.dragging = releaseIntent === 'drag';
    }
    const target = current.dragging
      ? dragTarget(current, event.clientX, event.clientY)
      : navTargetAt(current.layout.targets, event.clientX, event.clientY);
    finishGesture();
    if (current.dragging) {
      event.preventDefault();
      const resolved = target ?? closestNavTarget(current.layout.targets, event.clientX, current.layout.originX);
      const idle = Math.max(0, event.timeStamp - current.previousTime);
      current.velocity *= Math.exp(-idle / 40);
      navigate(resolved, current, true);
    } else if (target !== null && target !== selection.current) {
      pendingRestoreFrame.current = requestAnimationFrame(() => {
        pendingRestoreFrame.current = 0;
        if (!gesture.current && pendingNav.current === null) restoreSelection();
      });
    } else {
      restoreSelection();
    }
  };

  return (
    <nav
      aria-label="Main"
      aria-hidden={keyboardHidden || undefined}
      inert={keyboardHidden ? true : undefined}
      className={`stance-dock-nav pointer-events-none fixed inset-x-0 bottom-0 z-40 flex justify-center px-3 ${keyboardHidden ? 'keyboard-hidden' : ''}`}
      style={{ paddingBottom: 'calc(10px + var(--tg-content-safe-area-inset-bottom, 0px))' }}
    >
      <div
        ref={dockRef}
        className="stance-dock pointer-events-auto relative flex h-16 w-full max-w-[440px] items-center rounded-[23.5px] border-[1.5px] border-line bg-ink-2 px-1"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={(event) => {
          if (gesture.current?.pointerId === event.pointerId) cancel();
        }}
        onLostPointerCapture={(event) => {
          if (
            event.target === event.currentTarget &&
            gesture.current?.dragging &&
            gesture.current.pointerId === event.pointerId &&
            !event.currentTarget.hasPointerCapture?.(event.pointerId)
          ) {
            cancel();
          }
        }}
        onClickCapture={(event) => {
          if (event.detail !== 0 && (cancelledPress.current || performance.now() < suppressClickUntil.current)) {
            event.preventDefault();
            event.stopPropagation();
          }
        }}
      >
        <span className="stance-dock-track" aria-hidden="true">
          <span ref={lensRef} className="stance-dock-lens" hidden />
        </span>
        <ul className="relative z-10 flex w-full items-center justify-between">
          {TABS.map((t) => {
            if (t.to === 'PLAY') {
              return (
                <li key="play" data-nav-center="true" className="relative z-20 -mt-7">
                  <Link
                    to={`/play/${nextDeck}`}
                    aria-label="Play next deck"
                    tabIndex={0}
                    draggable={false}
                    className="grid h-[62px] w-[62px] -rotate-6 place-items-center rounded-[20px] bg-volt text-ink shadow-[0_5px_0_#8aa60b] transition-transform duration-150 active:translate-y-1 active:shadow-[0_1px_0_#8aa60b]"
                  >
                    <Icon icon={t.icon} size={30} stroke={2.2} />
                  </Link>
                </li>
              );
            }
            const on = active(t.to);
            return (
              <li key={t.to} className="relative z-10 flex-1">
                <Link
                  to={t.to}
                  data-nav-link="true"
                  data-nav-index={t.navIndex}
                  aria-current={on ? 'page' : undefined}
                  tabIndex={0}
                  draggable={false}
                  onClick={(event) => {
                    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
                    event.preventDefault();
                    navigate(t.navIndex, undefined, event.detail !== 0);
                  }}
                  className="stance-dock-link relative flex h-[53px] w-full flex-col items-center justify-center gap-0.5 rounded-[18px] text-[11px] font-semibold"
                >
                  <span className="stance-dock-icon relative">
                    <Icon icon={t.icon} size={22} stroke={on ? 2.3 : 1.8} />
                    {t.to === '/friends' && requests > 0 && (
                      <span
                        data-testid="dock-friends-badge"
                        className="tnum absolute -right-2.5 -top-1.5 grid h-[18px] min-w-[18px] place-items-center rounded-full bg-hot px-1 font-mono text-[10px] font-bold leading-none text-ink ring-2 ring-ink-2"
                      >
                        {requests}
                        <span className="sr-only"> new in friends</span>
                      </span>
                    )}
                  </span>
                  <span className="relative whitespace-nowrap">{t.label}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      </div>
    </nav>
  );
}

function Dock({ onPointerNavigate }: { onPointerNavigate?: () => void }) {
  const keyboard = useKeyboardOpen();
  return <DockBar keyboardHidden={keyboard} onPointerNavigate={onPointerNavigate} />;
}

export function Shell({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  const { authState } = useAppStore();
  const viewportRef = useRef<HTMLDivElement>(null);
  const mainRef = useRef<HTMLElement>(null);
  const scrolledRef = useRef(false);
  const inApp = authState === 'signedIn' || authState === 'guest';
  const playing = pathname.startsWith('/play') || pathname === '/guess' || pathname.startsWith('/guess/');
  const immersive =
    !inApp ||
    playing ||
    pathname.startsWith('/auth') ||
    pathname.startsWith('/card') ||
    pathname.startsWith('/create/');

  const syncScrolled = useCallback((next: boolean) => {
    if (scrolledRef.current === next) return;
    scrolledRef.current = next;
    if (next) {
      document.documentElement.dataset.scrolled = 'true';
    } else {
      delete document.documentElement.dataset.scrolled;
    }
  }, []);

  useLayoutEffect(() => {
    const vp = viewportRef.current;
    if (vp && (vp.scrollTop !== 0 || vp.scrollLeft !== 0)) {
      vp.scrollTo({ top: 0, left: 0, behavior: 'instant' as ScrollBehavior });
    }
    if (window.scrollY !== 0 || window.scrollX !== 0) {
      window.scrollTo({ top: 0, left: 0, behavior: 'instant' as ScrollBehavior });
    }
    syncScrolled(false);
  }, [pathname, playing, syncScrolled]);

  useLayoutEffect(() => {
    return () => {
      delete document.documentElement.dataset.scrolled;
    };
  }, []);

  const handleViewportScroll = useCallback(() => {
    if (playing) {
      syncScrolled(false);
      return;
    }
    const top = viewportRef.current?.scrollTop ?? 0;
    syncScrolled(top > 8);
  }, [playing, syncScrolled]);

  const handlePointerNavigate = useCallback(() => {
    requestAnimationFrame(() => {
      mainRef.current?.focus({ preventScroll: true });
    });
  }, []);

  return (
    <MotionConfig reducedMotion="user">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-xl focus:bg-volt focus:px-4 focus:py-3 focus:text-ink">
        Skip to content
      </a>
      <div
        ref={viewportRef}
        onScroll={playing ? undefined : handleViewportScroll}
        className={
          playing
            ? 'fixed inset-0 overflow-hidden'
            : 'stance-viewport fixed inset-0 overflow-y-auto overflow-x-clip overscroll-y-contain'
        }
      >
        <main
          id="main"
          ref={mainRef}
          tabIndex={-1}
          className={immersive ? 'focus:outline-none' : 'mx-auto w-full max-w-[640px] px-4 pb-28 focus:outline-none'}
          style={immersive ? undefined : { paddingTop: 'max(16px, var(--safe-top))' }}
        >
          {children}
        </main>
      </div>
      {!playing && (
        <div aria-hidden="true" className="stance-top-frost">
          <span className="stance-top-frost-tint" />
          <span className="stance-top-frost-blur" />
        </div>
      )}
      {!immersive && <InstallPrompt />}
      {!immersive && <Dock onPointerNavigate={handlePointerNavigate} />}
    </MotionConfig>
  );
}
