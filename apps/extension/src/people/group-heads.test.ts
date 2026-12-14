/**
 * Members comparing the chain heads they hold (group-heads): said in `hd`
 * records that fit a group record, never shown as chat, and a member's chain
 * another member holds differently is noted as a split.
 *
 * @vitest-environment node
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, test, vi } from 'vitest';

vi.mock('../state/mike', async importOriginal => ({
  ...(await importOriginal<typeof import('../state/mike')>()),
  pqContactsOn: () => Promise.resolve(true),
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
vi.setConfig({ testTimeout: 120_000 });

const { GROUP_ROOM_PLAINTEXT_BYTES, maxBodyBytes } = await import('@zafu/zirc/room');
const { decodeWire, encodeWire, HD_MAX } = await import('./door');
const { dueToSay, headsBodies, headsDigest, splitsFrom, HD_EVERY_MS, HD_RESEND_MS } =
  await import('./group-heads');
const { groupId } = await import('./groups');
const { comeIn, peopleWallet, realPake, relayBoard } = await import('./door.test-util');

const hex = (n: number) => n.toString(16).padStart(2, '0').repeat(32);
const headsOf = (n: number) =>
  Object.fromEntries(
    Array.from({ length: n }, (_, i) => [hex(i), { seq: i + 1, hash: hex(i + 100) }]),
  );

describe('hd records', () => {
  test('a full record fits a group line with a long signature and the longest name', () => {
    const body = headsBodies(headsOf(HD_MAX))[0]!;
    expect(body.length).toBeLessThanOrEqual(
      maxBodyBytes('x'.repeat(32), '', 5, GROUP_ROOM_PLAINTEXT_BYTES),
    );
  });

  test('a large group is said in several records, read back the same', () => {
    const heads = headsOf(HD_MAX + 5);
    const bodies = headsBodies(heads);
    expect(bodies).toHaveLength(2);
    const claims = bodies.flatMap(b => {
      const w = decodeWire(b);
      return w?.kind === 'hd' ? w.claims : [];
    });
    expect(claims).toHaveLength(HD_MAX + 5);
    expect(claims.find(c => c.author === hex(3))).toEqual({
      author: hex(3),
      seq: 4,
      hash: hex(103),
    });
  });

  test('a malformed or oversized record is not read', () => {
    const one = { author: hex(1), seq: 1, hash: hex(2) };
    expect(
      decodeWire(encodeWire({ kind: 'hd', claims: Array(HD_MAX + 1).fill(one) })),
    ).toBeUndefined();
    expect(decodeWire('zg1:hd:AAAA')).toBeUndefined();
  });

  test('said again when changed and an hour on, or a day on, or in a new room', () => {
    const said = { room: 'r', at: 0, digest: 'd' };
    expect(dueToSay(undefined, 'r', 0, 'd')).toBe(true);
    expect(dueToSay(said, 'r', HD_EVERY_MS - 1, 'e')).toBe(false);
    expect(dueToSay(said, 'r', HD_EVERY_MS + 1, 'e')).toBe(true);
    expect(dueToSay(said, 'r', HD_EVERY_MS + 1, 'd')).toBe(false);
    expect(dueToSay(said, 'r', HD_RESEND_MS + 1, 'd')).toBe(true);
    expect(dueToSay(said, 's', 1, 'd')).toBe(true);
    expect(headsDigest(headsOf(2))).not.toBe(headsDigest(headsOf(3)));
  });

  test('a split comes from another member, never from their own chain', () => {
    const mine = { [hex(1)]: { seq: 4, hash: hex(9) } };
    const rec = (author: string, hash: string) =>
      ({
        author,
        body: encodeWire({ kind: 'hd', claims: [{ author: hex(1), seq: 4, hash }] }),
      }) as never;
    expect(splitsFrom(mine, [rec(hex(2), hex(8))])).toEqual([
      { author: hex(1), seq: 4, by: hex(2) },
    ]);
    expect(splitsFrom(mine, [rec(hex(2), hex(9))])).toEqual([]);
    expect(splitsFrom(mine, [rec(hex(1), hex(8))])).toEqual([]);
  });
});

const ALICE =
  'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';
const BOB = 'legal winner thank year wave sausage worth useful legal winner thank yellow';
const CAROL = 'letter advice cage absurd amount doctor acoustic avoid letter advice cage above';

let pake: Awaited<ReturnType<typeof realPake>>;
beforeAll(async () => {
  pake = await realPake();
});

describe('three members comparing heads', () => {
  test('honest members say heads, see no split and no hd line; a differing claim is a split', async () => {
    const transport = relayBoard();
    const clock = { t: Date.UTC(2026, 9, 7, 12) };
    const a = peopleWallet('w0', ALICE, transport, clock);
    const b = peopleWallet('w1', BOB, transport, clock);
    const c = peopleWallet('w2', CAROL, transport, clock);
    const { id, code } = (await a.op('group-create', { name: 'treasury', nick: 'alice' })) as {
      id: string;
      code: string;
    };
    const G = id.slice(2);
    const room = groupId(G);
    await comeIn(a, b, code, G, clock, pake);
    const { code: second } = (await a.op('group-renew', { G })) as { code: string };
    await comeIn(a, c, second, G, clock, pake);
    const round = async () => {
      clock.t += 10_000;
      for (const w of [a, b, c]) {
        await w.service.check();
      }
    };
    for (let i = 0; i < 4; i++) {
      await round();
    }
    await a.service.say(room, 'hello all');
    clock.t += HD_EVERY_MS + 1;
    for (let i = 0; i < 3; i++) {
      await round();
    }
    const aKey = a.me(G).pubkey;
    for (const w of [a, b, c]) {
      const g = w.room(room)!.group!;
      expect(g.hdSaid).toBeDefined();
      expect(g.split).toBeUndefined();
      expect(w.lines(room)?.some(l => l.includes('zg1:'))).toBeFalsy();
    }
    const seen = b.room(room)!.heads![aKey]!;
    expect(seen.seq).toBeGreaterThan(0);

    // carol says she holds another record at alice's seq: someone signed two versions, or carol lies
    await c.service.api.send(
      room,
      encodeWire({ kind: 'hd', claims: [{ author: aKey, seq: seen.seq, hash: 'ee'.repeat(32) }] }),
      'action',
    );
    await round();
    expect(b.room(room)!.group!.split?.[aKey]).toMatchObject({ seq: seen.seq, by: c.me(G).pubkey });
    // noted once
    const first = b.room(room)!.group!.split![aKey]!.at;
    await round();
    expect(b.room(room)!.group!.split![aKey]!.at).toBe(first);
  });
});
