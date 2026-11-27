export type NavHitBounds = { left: number; right: number; top: number; bottom: number };
export type NavHitTarget = NavHitBounds & { index: number };

function contains(bounds: NavHitBounds, x: number, y: number): boolean {
  return x >= bounds.left && x <= bounds.right && y >= bounds.top && y <= bounds.bottom;
}

/** Classifies initial pointer movement as pending, horizontal dock scrub, or vertical scroll cancel. */
export function navGestureIntent(deltaX: number, deltaY: number): 'pending' | 'drag' | 'cancel' {
  if (Math.abs(deltaY) > 12 && Math.abs(deltaY) > Math.abs(deltaX)) return 'cancel';
  if (Math.abs(deltaX) >= 10 && Math.abs(deltaX) > Math.abs(deltaY) * 1.25) return 'drag';
  return 'pending';
}

/** Returns the target index directly containing `(x, y)`, or null. */
export function navTargetAt(targets: NavHitTarget[], x: number, y: number): number | null {
  return targets.find((target) => contains(target, x, y))?.index ?? null;
}

/**
 * Resolves the previewed destination while scrubbing across the dock.
 * Releases outside the dock or over the center action column return null so
 * neither gap nor center sticker highlights prematurely during drag.
 */
export function navDragTargetAt(
  targets: NavHitTarget[],
  x: number,
  y: number,
  lens: NavHitBounds,
  dock: NavHitBounds,
  centerObstacle: NavHitBounds | null
): number | null {
  if (!contains(dock, x, y)) return null;
  if (centerObstacle && x >= centerObstacle.left && x <= centerObstacle.right) return null;

  let selected: number | null = null;
  let mostOverlap = 0;
  let closest = Infinity;
  const center = (lens.left + lens.right) / 2;

  for (const target of targets) {
    const width = Math.max(0, Math.min(lens.right, target.right) - Math.max(lens.left, target.left));
    const height = Math.max(0, Math.min(lens.bottom, target.bottom) - Math.max(lens.top, target.top));
    const overlap = width * height;
    const distance = Math.abs((target.left + target.right) / 2 - center);
    if (overlap > mostOverlap || (overlap > 0 && overlap === mostOverlap && distance < closest)) {
      selected = target.index;
      mostOverlap = overlap;
      closest = distance;
    }
  }
  return selected;
}

/** Resolves the nearest destination center along the dock axis for drag release commit. */
export function closestNavTarget(targets: ReadonlyArray<{ pose: { x: number } }>, x: number, originX: number): number {
  const dockX = x - originX;
  let bestIndex = 0;
  let minDistance = Infinity;
  for (let i = 0; i < targets.length; i++) {
    const dist = Math.abs(targets[i].pose.x - dockX);
    if (dist < minDistance) {
      minDistance = dist;
      bestIndex = i;
    }
  }
  return bestIndex;
}
