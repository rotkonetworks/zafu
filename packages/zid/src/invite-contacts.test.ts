import { afterEach, describe, expect, it } from 'vitest';
import { inviteContacts, ZafuError } from '.';

const ZAFU = { origin: 'chrome-extension://zafutestid/' } as Parameters<typeof inviteContacts>[0];

/** a fake zafu answering every request with `reply`, keeping what it was asked */
const wallet = (reply: unknown) => {
  const asked: unknown[] = [];
  (globalThis as Record<string, unknown>)['chrome'] = {
    runtime: {
      lastError: undefined,
      sendMessage: (_id: string, req: unknown, cb: (r: unknown) => void) => {
        asked.push(req);
        cb(reply);
      },
    },
  };
  return asked;
};

afterEach(() => {
  Reflect.deleteProperty(globalThis, 'chrome');
});

describe('inviteContacts', () => {
  it('sends text, path and max, and no origin: the wallet takes that from the browser', async () => {
    const asked = wallet({ sent: 2 });
    expect(await inviteContacts(ZAFU, { text: 'join us', path: '/join/7', max: 3 })).toBe(2);
    expect(asked).toEqual([
      { type: 'zafu_invite_contacts', text: 'join us', path: '/join/7', max: 3 },
    ]);
  });

  it('leaves out what was not given', async () => {
    const asked = wallet({ sent: 0 });
    expect(await inviteContacts(ZAFU, { text: 'join us' })).toBe(0);
    expect(asked).toEqual([{ type: 'zafu_invite_contacts', text: 'join us' }]);
  });

  it.each(['denied', 'locked', 'invalid_request'] as const)(
    'throws a ZafuError with code %s',
    async code => {
      wallet({ error: code, code });
      const err = await inviteContacts(ZAFU, { text: 'join us' }).catch((e: unknown) => e);
      expect(err).toBeInstanceOf(ZafuError);
      expect((err as ZafuError).code).toBe(code);
    },
  );
});
