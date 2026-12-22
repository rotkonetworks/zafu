/**
 * Whether a store has scanned far enough to pick notes from.
 *
 * Only the pocket on screen syncs, so another pocket's store can stand far
 * below the tip. Its notes then include ones already spent elsewhere (another
 * zafu with the same phrase, another device), and the chain refuses the send
 * as a double spend. A caught-up store trails the tip by at most the one block
 * that landed since its last poll.
 */
export const CAUGHT_UP_BLOCKS = 1;

export const isCaughtUp = (syncHeight: number, tipHeight: number): boolean =>
  syncHeight > 0 && syncHeight >= tipHeight - CAUGHT_UP_BLOCKS;

export const NOT_CAUGHT_UP =
  'zafu is still catching up with the chain · nothing was sent. please try again in a moment';

export const NOT_CAUGHT_UP_CODE = 'not-caught-up';

/** the refusal above, carrying a code so a screen can tell it from other failures without reading the text */
export class NotCaughtUpError extends Error {
  readonly code = NOT_CAUGHT_UP_CODE;
  constructor() {
    super(NOT_CAUGHT_UP);
    this.name = 'NotCaughtUpError';
  }
}

export const isNotCaughtUp = (err: unknown): boolean =>
  (err as { code?: unknown } | null)?.code === NOT_CAUGHT_UP_CODE;

/** what a send error view shows of the scan; caughtUp is the worker's own rule */
export const syncProgress = (current: number, tip: number) => ({
  current,
  tip,
  percent: tip > 0 ? Math.min(100, Math.floor((Math.max(0, current) / tip) * 100)) : 0,
  caughtUp: tip > 0 && isCaughtUp(current, tip),
});
