/**
 * Cleanup-safe timeout race for process-supervision tests.
 *
 * A plain `Promise.race([childExit, wait(ms)])` leaves the timer pending after
 * the child exits, which keeps the test process alive for the full timeout.
 * This helper clears the handle in `finally` on both success and timeout.
 */
export function raceWithTimeout(work, timeoutMs, onTimeout = () => {}) {
  let timer;
  const timeout = new Promise((resolve) => {
    timer = setTimeout(() => {
      onTimeout();
      resolve({ timedOut: true });
    }, timeoutMs);
  });
  return Promise.race([
    Promise.resolve(work).then((value) => ({ value })),
    timeout,
  ]).finally(() => clearTimeout(timer));
}
