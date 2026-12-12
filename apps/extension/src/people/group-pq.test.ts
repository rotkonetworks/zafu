/**
 * A group with post-quantum contacts on: members say their falconed keys,
 * pin each other's, and keep talking over falconed-signed records. With it
 * off nothing is said and nothing changes.
 *
 * @vitest-environment node
 */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, test, vi } from 'vitest';

const flag = vi.hoisted(() => ({ on: true }));
vi.mock('../state/mike', async importOriginal => ({
  ...(await importOriginal<typeof import('../state/mike')>()),
  pqContactsOn: () => Promise.resolve(flag.on),
}));
vi.mock('@repo/falconed-wasm', async importOriginal => {
  const m = await importOriginal<typeof import('@repo/falconed-wasm')>();
  const wasm = readFileSync(
    fileURLToPath(
      new URL('../../../../packages/falconed-wasm/falconed_wasm_bg.wasm', import.meta.url),
    ),
  );
  return { ...m, default: () => Promise.resolve(m.initSync({ module: wasm })) };
});
vi.setConfig({ testTimeout: 60_000 });

const { deriveRoomKeys } = await import('../state/identity');
const { groupId } = await import('./groups');
const { comeIn, peopleWallet, realPake, relayBoard } = await import('./door.test-util');
type Pake = Awaited<ReturnType<typeof realPake>>;

const ALICE =
  'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';
const BOB = 'legal winner thank year wave sausage worth useful legal winner thank yellow';

let pake: Pake;
beforeAll(async () => {
  pake = await realPake();
});

const twoMembers = async () => {
  const transport = relayBoard();
  const clock = { t: Date.UTC(2026, 9, 7, 12) };
  const a = peopleWallet('w0', ALICE, transport, clock);
  const b = peopleWallet('w1', BOB, transport, clock);
  const { id, code } = (await a.op('group-create', { name: 'treasury', nick: 'alice' })) as {
    id: string;
    code: string;
  };
  const G = id.slice(2);
  await comeIn(a, b, code, G, clock, pake);
  return { a, b, G, clock };
};

const talk = async (
  w: ReturnType<typeof peopleWallet>,
  other: typeof w,
  G: string,
  line: string,
  clock: { t: number },
) => {
  expect(await w.service.say(groupId(G), line)).toBe('sent');
  clock.t += 10_000;
  await other.service.check();
};

describe('falconed in a group', () => {
  test('both say their keys, pin each other, and still hear each other', async () => {
    flag.on = true;
    const { a, b, G, clock } = await twoMembers();
    // a few passes: each says its key, reads the other's, and pins it
    for (let i = 0; i < 3; i++) {
      clock.t += 10_000;
      await a.service.check();
      await b.service.check();
    }
    const aKey = deriveRoomKeys(ALICE, 0, G).pubkey;
    const bKey = deriveRoomKeys(BOB, 0, G).pubkey;
    for (const w of [a, b]) {
      const pins = w.room(groupId(G))?.group?.pq ?? {};
      expect(Object.keys(pins).sort()).toEqual([aKey, bKey].sort());
      expect(pins[aKey]).toHaveLength(929 * 2);
    }
    await talk(a, b, G, 'over falconed now', clock);
    await talk(b, a, G, 'heard you', clock);
    const said = (w: typeof a) => w.lines(groupId(G))?.filter(l => !l.startsWith(': '));
    expect(
      said(b)
        ?.slice(-2)
        .map(l => l.split(': ')[1]),
    ).toEqual(['over falconed now', 'heard you']);
    expect(said(a)).toEqual(said(b));
  });

  test('with post-quantum contacts off nothing is said or pinned', async () => {
    flag.on = false;
    const { a, b, G, clock } = await twoMembers();
    clock.t += 10_000;
    await a.service.check();
    await b.service.check();
    expect(a.room(groupId(G))?.group?.pq).toBeUndefined();
    expect(b.room(groupId(G))?.group?.pq).toBeUndefined();
    await talk(a, b, G, 'plain as before', clock);
    expect(b.lines(groupId(G))?.some(l => l.endsWith('plain as before'))).toBe(true);
    flag.on = true;
  });
});
