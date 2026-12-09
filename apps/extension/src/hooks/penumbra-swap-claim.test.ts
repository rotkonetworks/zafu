import { describe, expect, it } from 'vitest';
import { isTransientPortClosure } from './penumbra-swap-claim';

describe('a closed port is not a swap-claim error', () => {
  it.each([
    '[aborted] Stream source disconnected',
    'Extension context invalidated.',
    '[unavailable] Connection closed',
    'port closed before a response',
  ])('%s', message => expect(isTransientPortClosure(new Error(message))).toBe(true));

  it('a real failure still is one', () => {
    expect(isTransientPortClosure(new Error('[invalid_argument] insufficient funds'))).toBe(false);
    expect(isTransientPortClosure('not an error')).toBe(false);
  });
});
