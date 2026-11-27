/** Sync logging, off unless `localStorage.stance_debug = '1'` is set on the device. */
export function debug(...args: unknown[]) {
  try {
    if (localStorage.getItem('stance_debug') === '1') console.debug('[stance]', ...args);
  } catch {
    // storage blocked: stay quiet
  }
}
