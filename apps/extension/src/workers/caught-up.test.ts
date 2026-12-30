import { describe, expect, it } from 'vitest';
import {
  isCaughtUp,
  isNotCaughtUp,
  NOT_CAUGHT_UP,
  NOT_CAUGHT_UP_CODE,
  NotCaughtUpError,
  syncProgress,
} from './caught-up';

describe('isCaughtUp', () => {
  it('takes a store at the tip or one block behind it', () => {
    expect(isCaughtUp(3_200_000, 3_200_000)).toBe(true);
    expect(isCaughtUp(3_199_999, 3_200_000)).toBe(true);
  });

  it('refuses a store further behind: its notes may already be spent elsewhere', () => {
    expect(isCaughtUp(3_199_998, 3_200_000)).toBe(false);
    expect(isCaughtUp(3_150_000, 3_200_000)).toBe(false);
  });

  it('refuses a store that has never saved a height', () => {
    expect(isCaughtUp(0, 3_200_000)).toBe(false);
  });
});

describe('NotCaughtUpError', () => {
  it('keeps the refusal text and carries the code a screen checks', () => {
    const err = new NotCaughtUpError();
    expect(err).toBeInstanceOf(Error);
    expect(err.message).toBe(NOT_CAUGHT_UP);
    expect(err.code).toBe(NOT_CAUGHT_UP_CODE);
  });

  it('is recognised by its code, not its text', () => {
    // as it arrives from network-worker: a plain Error with the code attached
    expect(isNotCaughtUp(Object.assign(new Error(NOT_CAUGHT_UP), { code: 'not-caught-up' }))).toBe(
      true,
    );
    expect(isNotCaughtUp(new NotCaughtUpError())).toBe(true);
    expect(isNotCaughtUp(new Error(NOT_CAUGHT_UP))).toBe(false);
    expect(isNotCaughtUp(new Error('something else'))).toBe(false);
    expect(isNotCaughtUp(undefined)).toBe(false);
  });
});

describe('syncProgress', () => {
  it('floors the percent, so a scan one block short never reads 100', () => {
    expect(syncProgress(3_199_997, 3_200_000)).toEqual({
      current: 3_199_997,
      tip: 3_200_000,
      percent: 99,
      caughtUp: false,
    });
  });

  it('is caught up on the same rule the worker refuses by', () => {
    expect(syncProgress(3_199_999, 3_200_000).caughtUp).toBe(true);
    expect(syncProgress(3_199_998, 3_200_000).caughtUp).toBe(false);
    expect(syncProgress(0, 3_200_000).caughtUp).toBe(false);
  });

  it('is not caught up while the tip is unknown', () => {
    expect(syncProgress(3_200_000, 0)).toEqual({
      current: 3_200_000,
      tip: 0,
      percent: 0,
      caughtUp: false,
    });
  });
});
