/**
 * The caught-up sync loop sleeps between tip checks. A send broadcast during
 * that sleep should not wait it out: the next tip check is what lets the scan
 * reach the block that mined it.
 */

/** a sleep that ends early when the run is stopped or `woken` says so */
export const sleepUnlessWoken = async (
  signal: AbortSignal,
  ms: number,
  woken: () => boolean,
): Promise<void> => {
  const deadline = Date.now() + ms;
  while (!signal.aborted && !woken()) {
    const remaining = deadline - Date.now();
    if (remaining <= 0) {
      return;
    }
    await new Promise(r => setTimeout(r, Math.min(250, remaining)));
  }
};
