import { animateSingleValue, cancelFrame, frame, motionValue, type AnimationPlaybackControls, type MotionValue } from 'motion';
import {
  dragLensStrain,
  NAV_POSITION_SPRING,
  NAV_SHAPE_SPRING,
  NAV_STRAIN_SPRING,
  NAV_TAP_VELOCITY,
  type LensPose,
  type NavLensMotion,
} from './navLensMotion';

const axes = ['x', 'y', 'width', 'height', 'strain'] as const;
type Axis = (typeof axes)[number];

type Channel = {
  value: MotionValue<number>;
  target: number;
  generation: number;
  running: boolean;
  animation: AnimationPlaybackControls | null;
};

/**
 * 5-channel spring controller (x, y, width, height, strain) driving the dock selection pill
 * with continuous velocity handoff, interruptibility, and volume-preserving squash/stretch.
 */
export function createNavLensMotion(
  paint: (pose: LensPose) => void,
  activity: (active: boolean) => void
): NavLensMotion {
  const channel = (value: number): Channel => ({
    value: motionValue(value),
    target: value,
    generation: 0,
    running: false,
    animation: null,
  });
  const channels = {
    x: channel(0),
    y: channel(0),
    width: channel(1),
    height: channel(1),
    strain: channel(0),
  };
  let disposed = false;
  let active = false;

  const updateActivity = () => {
    const next = axes.some((axis) => channels[axis].running);
    if (next !== active) {
      active = next;
      activity(next);
    }
  };

  const render = () => {
    if (disposed) return;
    const strain = Math.max(-0.02, Math.min(0.06, channels.strain.value.get()));
    paint({
      x: channels.x.value.get(),
      y: channels.y.value.get(),
      width: channels.width.value.get() * (1 + strain),
      height: channels.height.value.get() * (1 - strain / 2),
    });
    updateActivity();
  };

  const schedulePaint = () => {
    frame.render(render);
  };

  const unsubscribes = axes.map((axis) => channels[axis].value.on('change', schedulePaint));

  const stopAnimation = (state: Channel) => {
    state.generation++;
    state.animation?.stop();
    state.animation = null;
    state.value.stop();
  };

  const jumpAxis = (axis: Axis, value: number) => {
    const state = channels[axis];
    stopAnimation(state);
    state.running = false;
    state.target = value;
    state.value.jump(value);
  };

  const springTo = (axis: Axis, target: number, velocity?: number) => {
    const state = channels[axis];
    if (state.target === target && velocity === undefined) return;
    const initialVelocity = velocity ?? state.value.getVelocity();
    stopAnimation(state);
    const generation = state.generation;
    state.target = target;
    state.running = true;
    updateActivity();

    const springConfig =
      axis === 'x' || axis === 'y'
        ? NAV_POSITION_SPRING
        : axis === 'strain'
          ? NAV_STRAIN_SPRING
          : NAV_SHAPE_SPRING;

    state.animation = animateSingleValue(state.value, target, {
      type: 'spring',
      ...springConfig,
      velocity: initialVelocity,
      onComplete: () => {
        if (state.generation !== generation || disposed) return;
        state.running = false;
        state.animation = null;
        schedulePaint();
      },
    });
  };

  return {
    jump(pose: LensPose) {
      for (const axis of axes) jumpAxis(axis, axis === 'strain' ? 0 : pose[axis]);
      cancelFrame(render);
      render();
    },
    hold(pose: LensPose) {
      for (const axis of axes) springTo(axis, axis === 'strain' ? 0 : pose[axis]);
    },
    follow(pose: LensPose, velocity: number) {
      jumpAxis('x', pose.x);
      springTo('y', pose.y);
      springTo('width', pose.width);
      springTo('height', pose.height);
      jumpAxis('strain', dragLensStrain(velocity));
      springTo('strain', 0);
      schedulePaint();
    },
    settle(pose: LensPose, { pulse = false, releaseVelocity }: { pulse?: boolean; releaseVelocity?: number } = {}) {
      springTo(
        'x',
        pose.x,
        releaseVelocity === undefined ? undefined : Math.max(-350, Math.min(350, releaseVelocity * 0.2))
      );
      springTo('y', pose.y);
      springTo('width', pose.width);
      springTo('height', pose.height);
      springTo('strain', 0, pulse ? NAV_TAP_VELOCITY : undefined);
    },
    destroy() {
      disposed = true;
      for (const unsubscribe of unsubscribes) unsubscribe();
      for (const axis of axes) {
        stopAnimation(channels[axis]);
        channels[axis].value.destroy();
      }
      cancelFrame(render);
      activity(false);
    },
  };
}
