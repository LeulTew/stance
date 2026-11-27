export type LensPose = { x: number; y: number; width: number; height: number };
export type LensBounds = { left: number; top: number; right: number; bottom: number };

/** Pill expansion tuned for Stance's 64px bordered dock and 56px rounded-[18px] tabs. */
export const NAV_HELD_EXPANSION = { width: 14, height: 4 } as const;
export const NAV_MEDIUM_EXPANSION_RATIO = 0.35;
export const NAV_BRISK_SPEED_THRESHOLD = 150;
export const NAV_MAX_BRISK_SPEED = 900;
export const NAV_REST_CORNER_RADIUS = 18;

export const NAV_POSITION_SPRING = { stiffness: 500, damping: 30, mass: 0.8, restDelta: 0.05, restSpeed: 1 } as const;
export const NAV_SHAPE_SPRING = { stiffness: 620, damping: 34, mass: 0.75, restDelta: 0.01, restSpeed: 0.2 } as const;
/** Strain is a scale fraction; pixel tolerances would truncate the small recoil. */
export const NAV_STRAIN_SPRING = { ...NAV_SHAPE_SPRING, restDelta: 0.0001, restSpeed: 0.005 } as const;
export const NAV_TAP_VELOCITY = 1.8;

/** Computes the pressed/held pill pose preserving Stance's rounded-rectangle proportions. */
export function heldLensPose(rest: LensPose): LensPose {
  return {
    ...rest,
    width: rest.width + NAV_HELD_EXPANSION.width,
    height: rest.height + NAV_HELD_EXPANSION.height,
  };
}

/**
 * Interpolates drag pill expansion between medium (35% when stationary/slow) and full
 * held size when scrubbing briskly across the dock.
 */
export function dynamicDragLensPose(rest: LensPose, held: LensPose, velocity: number): LensPose {
  const speed = Math.abs(velocity);
  const speedProgress = Math.max(
    0,
    Math.min(1, (speed - NAV_BRISK_SPEED_THRESHOLD) / (NAV_MAX_BRISK_SPEED - NAV_BRISK_SPEED_THRESHOLD))
  );
  const liquidFactor = 1 - (1 - speedProgress) * (1 - speedProgress);
  const factor = NAV_MEDIUM_EXPANSION_RATIO + (1 - NAV_MEDIUM_EXPANSION_RATIO) * liquidFactor;

  return {
    ...held,
    width: rest.width + (held.width - rest.width) * factor,
    height: rest.height + (held.height - rest.height) * factor,
  };
}

/** Clamps the lens center so expanded dimensions never clip past the dock interior bounds. */
export function constrainLensPose(pose: LensPose, bounds: LensBounds): LensPose {
  const halfW = Math.min(pose.width / 2, Math.max(0, (bounds.right - bounds.left) / 2));
  const halfH = Math.min(pose.height / 2, Math.max(0, (bounds.bottom - bounds.top) / 2));
  return {
    ...pose,
    x: Math.max(bounds.left + halfW, Math.min(bounds.right - halfW, pose.x)),
    y: Math.max(bounds.top + halfH, Math.min(bounds.bottom - halfH, pose.y)),
  };
}

/** Velocity-driven horizontal stretch / vertical squash factor during scrubbing. */
export function dragLensStrain(velocity: number): number {
  return Math.min(0.04, Math.abs(velocity) / 22000);
}

/**
 * Compensates CSS border-radius for nonuniform GPU scale(w/baseW, h/baseH) so Stance's
 * 18px corners remain crisp circular arcs while stretching and expanding.
 */
export function lensCornerRadius(pose: LensPose, baseWidth: number, baseHeight: number): string {
  const radius = Math.min(NAV_REST_CORNER_RADIUS, pose.width / 2, pose.height / 2);
  const safeWidth = Math.max(1, pose.width);
  const safeHeight = Math.max(1, pose.height);
  return `${(radius * baseWidth) / safeWidth}px / ${(radius * baseHeight) / safeHeight}px`;
}

/** Controller interface for driving the dock selection lens across spring or instant modes. */
export interface NavLensMotion {
  jump(pose: LensPose): void;
  hold(pose: LensPose): void;
  follow(pose: LensPose, velocity: number): void;
  settle(pose: LensPose, options?: { pulse?: boolean; releaseVelocity?: number }): void;
  destroy(): void;
}

/** Instant fallback controller used under prefers-reduced-motion. */
export function createInstantLensMotion(paint: (pose: LensPose) => void): NavLensMotion {
  let disposed = false;
  const place = (pose: LensPose) => {
    if (!disposed) paint(pose);
  };
  return {
    jump: place,
    hold: place,
    follow: place,
    settle: place,
    destroy() {
      disposed = true;
    },
  };
}
