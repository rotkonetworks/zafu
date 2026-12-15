/**
 * The people backup carries that a pair room seals, never its ratchet: an
 * old copy restored would use a key again.
 */
import { expect, test, vi } from 'vitest';
import type { PeopleRoom } from './vault';

const stored = vi.hoisted(() => ({}) as Record<string, unknown>);
vi.mock('../state/encrypted-storage', () => ({
  readEncrypted: async (_l: unknown, _s: unknown, k: string) => stored[k],
  writeEncrypted: async (_l: unknown, _s: unknown, k: string, v: unknown) => {
    stored[k] = v;
    return true;
  },
}));

const { readPeopleBackup, writeRooms } = await import('./vault');
const { sessionExtStorage } = await import('@repo/storage-chrome/session');

test('a backup carries that the room seals, never the ratchet', async () => {
  const room = {
    id: 'pair:b',
    walletId: 'w',
    kind: 'pair',
    name: 'b',
    appScope: 'zafu-pair-v1',
    secret: '00'.repeat(32),
    size: 4096,
    relay: 'https://relay.example',
    signer: { gen: 0, j: 0 },
    joined: true,
    createdAt: 0,
    pair: {
      personId: 'b',
      peer: 'ab'.repeat(32),
      ratcheted: true,
      ratchets: { abcd: { v: 2, floor: 0, sessions: [], ids: ['x'], skipped: [], gone: {} } },
      devices: { abcd: { key: '11'.repeat(32), at: 1, mine: false } },
      devAt: 5,
      hellos: { abcd: 3 },
    },
  } as unknown as PeopleRoom;
  // unlocked: the vault reads only with the password key in the session
  await sessionExtStorage.set('passwordKey', 'k' as never);
  await writeRooms([room]);
  const backup = await readPeopleBackup();
  expect(backup!.rooms[0]!.pair?.ratcheted).toBe(true);
  const pair = backup!.rooms[0]!.pair!;
  expect([pair.ratchets, pair.devices, pair.devAt, pair.hellos]).toEqual([
    undefined,
    undefined,
    undefined,
    undefined,
  ]);
});
