import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { frameData, frameSteps, MotionGlobalConfig, spring, time } from 'motion';
import { closestNavTarget, navDragTargetAt, navGestureIntent, navTargetAt } from '../src/lib/navGesture';
import {
  constrainLensPose,
  createInstantLensMotion,
  dragLensStrain,
  dynamicDragLensPose,
  heldLensPose,
  lensCornerRadius,
  NAV_BRISK_SPEED_THRESHOLD,
  NAV_HELD_EXPANSION,
  NAV_MAX_BRISK_SPEED,
  NAV_MEDIUM_EXPANSION_RATIO,
  NAV_POSITION_SPRING,
  NAV_REST_CORNER_RADIUS,
  NAV_SHAPE_SPRING,
  NAV_STRAIN_SPRING,
  NAV_TAP_VELOCITY,
  type LensPose,
  type NavLensMotion,
} from '../src/lib/navLensMotion';
import { createNavLensMotion } from '../src/lib/navLensSpring';

describe('dock gesture recognition', () => {
  it('distinguishes pending taps, horizontal drags, and vertical scroll cancels', () => {
    expect(navGestureIntent(0, 0)).toBe('pending');
    expect(navGestureIntent(8, 2)).toBe('pending');
    expect(navGestureIntent(10, 10)).toBe('pending');
    expect(navGestureIntent(10, 2)).toBe('drag');
    expect(navGestureIntent(-16, -4)).toBe('drag');
    expect(navGestureIntent(4, 14)).toBe('cancel');
    expect(navGestureIntent(-3, -20)).toBe('cancel');
  });

  const targets = [
    { index: 0, left: 10, right: 82, top: 770, bottom: 826 },
    { index: 1, left: 84, right: 156, top: 770, bottom: 826 },
    { index: 2, left: 234, right: 306, top: 770, bottom: 826 },
    { index: 3, left: 308, right: 380, top: 770, bottom: 826 },
  ];
  const dock = { left: 4, right: 386, top: 766, bottom: 830 };
  const playCenter = { left: 164, right: 226, top: 740, bottom: 826 };
  const lensAt = (x: number) => ({ left: x - 44, right: x + 44, top: 768, bottom: 828 });

  it('hits exact tab rectangles and ignores gaps or center Play button', () => {
    expect(navTargetAt(targets, 46, 798)).toBe(0);
    expect(navTargetAt(targets, 270, 798)).toBe(2);
    expect(navTargetAt(targets, 195, 798)).toBeNull();
    expect(navTargetAt(targets, 83, 798)).toBeNull();
    expect(navTargetAt(targets, 46, 740)).toBeNull();
  });

  it('resolves most-overlapped tab across gaps while treating center Play and outside dock as null preview', () => {
    expect(navDragTargetAt(targets, 83, 798, lensAt(83), dock, playCenter)).toBe(0);
    expect(navDragTargetAt(targets, 85, 798, lensAt(85), dock, playCenter)).toBe(1);
    expect(navDragTargetAt(targets, 195, 798, lensAt(195), dock, playCenter)).toBeNull();
    expect(navDragTargetAt(targets, 120, 740, lensAt(120), dock, playCenter)).toBeNull();
  });

  it('commits to the closest tab center on drag release', () => {
    const poses = targets.map((t) => ({ pose: { x: (t.left + t.right) / 2 } }));
    expect(closestNavTarget(poses, 180, 0)).toBe(1);
    expect(closestNavTarget(poses, 210, 0)).toBe(2);
    expect(closestNavTarget(poses, 420, 0)).toBe(3);
    expect(closestNavTarget(poses, -20, 0)).toBe(0);
  });
});

describe('dock lens geometry and velocity scaling', () => {
  const rest: LensPose = { x: 46, y: 31, width: 72, height: 56 };
  const held = heldLensPose(rest);

  it('expands proportionally for Stance dock while preserving 18px circular corners under scale', () => {
    expect(held).toEqual({
      x: 46,
      y: 31,
      width: 72 + NAV_HELD_EXPANSION.width,
      height: 56 + NAV_HELD_EXPANSION.height,
    });
    expect(lensCornerRadius(rest, rest.width, rest.height)).toBe(`${NAV_REST_CORNER_RADIUS}px / ${NAV_REST_CORNER_RADIUS}px`);
    const [rx, ry] = lensCornerRadius(held, rest.width, rest.height).split(' / ').map(Number.parseFloat);
    expect((rx * held.width) / rest.width).toBeCloseTo(NAV_REST_CORNER_RADIUS, 6);
    expect((ry * held.height) / rest.height).toBeCloseTo(NAV_REST_CORNER_RADIUS, 6);
  });

  it('keeps expanded lens strictly inside dock interior bounds', () => {
    const bounds = { left: 2, top: 0.5, right: 360, bottom: 60.5 };
    const clampedLeft = constrainLensPose({ x: 20, y: 30.5, width: 86, height: 60 }, bounds);
    expect(clampedLeft.x - clampedLeft.width / 2).toBe(bounds.left);
    const clampedRight = constrainLensPose({ x: 350, y: 30.5, width: 86, height: 60 }, bounds);
    expect(clampedRight.x + clampedRight.width / 2).toBe(bounds.right);
  });

  it('interpolates drag size between 35% medium and 100% held based on speed', () => {
    const stopped = dynamicDragLensPose(rest, held, 0);
    expect(stopped.width).toBeCloseTo(rest.width + NAV_HELD_EXPANSION.width * NAV_MEDIUM_EXPANSION_RATIO, 6);
    expect(stopped.height).toBeCloseTo(rest.height + NAV_HELD_EXPANSION.height * NAV_MEDIUM_EXPANSION_RATIO, 6);

    const slow = dynamicDragLensPose(rest, held, NAV_BRISK_SPEED_THRESHOLD - 40);
    expect(slow).toEqual(stopped);

    const brisk = dynamicDragLensPose(rest, held, 525);
    expect(brisk.width).toBeGreaterThan(stopped.width);
    expect(brisk.width).toBeLessThan(held.width);

    const fast = dynamicDragLensPose(rest, held, NAV_MAX_BRISK_SPEED);
    expect(fast.width).toBeCloseTo(held.width, 6);
    expect(fast.height).toBeCloseTo(held.height, 6);

    expect(dragLensStrain(0)).toBe(0);
    expect(dragLensStrain(-600)).toBe(dragLensStrain(600));
    expect(dragLensStrain(10000)).toBe(0.04);
  });
});

describe('dock spring physics runtime', () => {
  const selected: LensPose = { x: 46, y: 31, width: 72, height: 56 };
  const held = heldLensPose(selected);
  const destination: LensPose = { x: 270, y: 31, width: 72, height: 56 };
  const controllers: NavLensMotion[] = [];
  let prevManual: boolean | undefined;

  const advanceClock = (ts: number) => {
    frameData.timestamp = ts;
    time.set(ts);
  };

  const renderFrame = (ts: number) => {
    advanceClock(ts);
    frameData.delta = 1000 / 60;
    frameData.isProcessing = true;
    try {
      for (const step of Object.values(frameSteps)) step.process(frameData);
    } finally {
      frameData.isProcessing = false;
    }
  };

  beforeEach(() => {
    vi.stubGlobal('HTMLElement', class {});
    vi.stubGlobal('SVGElement', class {});
    prevManual = MotionGlobalConfig.useManualTiming;
    MotionGlobalConfig.useManualTiming = true;
    advanceClock(1);
  });

  afterEach(async () => {
    for (const c of controllers.splice(0)) c.destroy();
    await Promise.resolve();
    await Promise.resolve();
    renderFrame(3001);
    MotionGlobalConfig.useManualTiming = prevManual;
    vi.unstubAllGlobals();
  });

  it('slides with subtle overshoot and settles cleanly', () => {
    const generator = spring({ keyframes: [0, 100], ...NAV_POSITION_SPRING });
    const samples: number[] = [];
    let done = false;
    for (let t = 0; t <= 650; t += 1000 / 60) {
      const s = generator.next(t);
      samples.push(s.value);
      done = s.done;
    }
    expect(Math.max(...samples)).toBeGreaterThan(102);
    expect(Math.max(...samples)).toBeLessThan(104);
    expect(done).toBe(true);
    expect(samples.at(-1)).toBe(100);
  });

  it('adds bounded tap recoil strain without sustained wobble', () => {
    const generator = spring({ keyframes: [0, 0], velocity: NAV_TAP_VELOCITY, ...NAV_STRAIN_SPRING });
    const samples = Array.from({ length: 46 }, (_, i) => ({ ...generator.next(i * 10) }));
    expect(Math.max(...samples.map((s) => s.value))).toBeGreaterThan(0.01);
    expect(Math.max(...samples.map((s) => s.value))).toBeLessThan(0.03);
    expect(Math.min(...samples.map((s) => s.value))).toBeGreaterThan(-0.002);
    expect(samples.at(-1)).toEqual({ value: 0, done: true });
  });

  it('tracks finger 1:1 horizontally, applies strain, and retargets cleanly on settle', async () => {
    const paint = vi.fn<(pose: LensPose) => void>();
    const activity = vi.fn<(active: boolean) => void>();
    const motion = createNavLensMotion(paint, activity);
    controllers.push(motion);

    motion.jump(selected);
    expect(paint).toHaveBeenLastCalledWith(selected);

    motion.follow({ ...held, x: 180 }, 880);
    await Promise.resolve();
    await Promise.resolve();
    renderFrame(17);
    const followed = paint.mock.lastCall?.[0];
    expect(followed?.x).toBe(180);
    expect(followed?.width).toBeGreaterThan(selected.width);
    expect(followed?.width).toBeLessThan(held.width * (1 + dragLensStrain(880)));
    expect(activity).toHaveBeenLastCalledWith(true);

    motion.settle(destination, { releaseVelocity: 600 });
    await Promise.resolve();
    await Promise.resolve();
    renderFrame(101);
    expect(paint.mock.lastCall?.[0].x).toBeGreaterThan(180);
    renderFrame(1001);
    await Promise.resolve();
    await Promise.resolve();
    renderFrame(1017);
    expect(paint).toHaveBeenLastCalledWith(destination);
    expect(activity).toHaveBeenLastCalledWith(false);
  });

  it('instant motion jumps immediately without activity under reduced motion', () => {
    const paint = vi.fn<(pose: LensPose) => void>();
    const instant = createInstantLensMotion(paint);
    instant.hold(held);
    expect(paint).toHaveBeenLastCalledWith(held);
    instant.settle(destination, { pulse: true });
    expect(paint).toHaveBeenLastCalledWith(destination);
    instant.destroy();
    instant.jump(selected);
    expect(paint).toHaveBeenCalledTimes(2);
  });
});
