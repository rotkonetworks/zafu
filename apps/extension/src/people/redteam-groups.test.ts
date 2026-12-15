/**
 * REDTEAM: groups (pqid pins, groupVerify grandfathering). Each `expect`
 * states the SOUND behaviour, so a failure is a finding.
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
vi.setConfig({ testTimeout: 120_000 });

const { deriveRoomKeys } = await import('../state/identity');
const { pqidBody, pqidsIn } = await import('./group-pq');
const { viewOf } = await import('./lx');
const { groupId } = await import('./groups');
const { comeIn, peopleWallet, realPake, relayBoard } = await import('./door.test-util');
type Pake = Awaited<ReturnType<typeof realPake>>;

const ALICE =
  'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';
const BOB = 'legal winner thank year wave sausage worth useful legal winner thank yellow';
const CAROL = 'letter advice cage absurd amount doctor acoustic avoid letter advice cage above';

let pake: Pake;
beforeAll(async () => {
  pake = await realPake();
});

describe('redteam: groups', () => {
  const newcomer = async (
    pinsBeforeCarol: boolean,
    fromStart = false,
    gapMs = 5 * 60_000,
    strict = false,
  ) => {
    flag.on = fromStart;
    const transport = relayBoard();
    // strict: every read of the clock is 1.5 s after the last, so no two records share a second
    const clock = strict
      ? {
          _t: Date.UTC(2026, 9, 7, 12),
          get t() {
            this._t += 1500;
            return this._t;
          },
          set t(v: number) {
            this._t = v;
          },
        }
      : { t: Date.UTC(2026, 9, 7, 12) };
    const a = peopleWallet('w0', ALICE, transport, clock);
    const b = peopleWallet('w1', BOB, transport, clock);
    const c = peopleWallet('w2', CAROL, transport, clock);
    const { id, code } = (await a.op('group-create', { name: 'treasury', nick: 'alice' })) as {
      id: string;
      code: string;
    };
    const G = id.slice(2);
    await comeIn(a, b, code, G, clock, pake);
    const seats = (w: typeof a) => [...(viewOf(w.room(groupId(G))!)?.m.members ?? [])].sort();
    if (!fromStart) {
      expect(seats(a)).toHaveLength(2);
    }
    flag.on = pinsBeforeCarol;
    for (let i = 0; i < (fromStart ? 12 : 4); i++) {
      clock.t += 10_000;
      await a.service.check();
      await b.service.check();
    }
    expect(Object.keys(a.room(groupId(G))?.group?.pq ?? {})).toHaveLength(pinsBeforeCarol ? 2 : 0);
    if (fromStart) {
      return { a: seats(a), b: seats(b), c: [], cPins: 0 };
    }
    expect(seats(a)).toHaveLength(2);
    clock.t += gapMs;
    const code2 = ((await a.op('group-renew', { G })) as { code: string }).code;
    await comeIn(a, c, code2, G, clock, pake);
    for (let i = 0; i < 4; i++) {
      clock.t += 10_000;
      await a.service.check();
      await b.service.check();
      await c.service.check();
    }
    return {
      a: seats(a),
      b: seats(b),
      c: seats(c),
      cPins: Object.keys(c.room(groupId(G))?.group?.pq ?? {}).length,
    };
  };

  test('G1 control: with pqContacts off a third member is seated and all agree', async () => {
    const v = await newcomer(false);
    expect(v.a).toHaveLength(3);
    expect(v.c).toEqual(v.a);
    expect(v.b).toEqual(v.a);
  });

  test('G0 pqContacts on before the group is made: the second member should be seated', async () => {
    const v = await newcomer(true, true); // create, one join, then 12 more passes
    // SOUND: two seats on both screens (the control with it off gets them)
    expect(v.a).toHaveLength(2);
    expect(v.b).toEqual(v.a);
  });

  test('G0b the same with a clock that never puts two records in one second', async () => {
    const v = await newcomer(true, true, 0, true);
    expect(v.a).toHaveLength(2);
  });

  test('G1b control: pqContacts off, the third member comes 49 h later', async () => {
    const v = await newcomer(false, false, 49 * 3600_000);
    expect(v.c).toHaveLength(3);
  });

  test('G1c a newcomer 49 h after the pins: does it ever pin the older members?', async () => {
    const v = await newcomer(true, false, 49 * 3600_000);
    // SOUND: the newcomer holds a falconed pin for all three members
    expect(v.cPins).toBe(3);
  });

  test('G1 a newcomer after the pins: all three should still agree on three seats', async () => {
    const v = await newcomer(true);
    // SOUND: the same three seats on every screen
    expect(v.a).toHaveLength(3);
    expect(v.b).toEqual(v.a);
    expect(v.c).toEqual(v.a);
  });

  test('G2 the first pqid by its author-chosen ts wins for a reader who has not pinned: a backdated one from an ed25519 forger hijacks the pin', async () => {
    flag.on = true;
    const G = 'aa'.repeat(16);
    const victim = deriveRoomKeys(BOB, 0, G);
    const forgerFalconed = deriveRoomKeys(CAROL, 0, G); // the forger's own falconed key
    const room = { kind: 'group', appScope: 'zafu-group-v1', secret: '11'.repeat(32) } as never;
    const honest = await pqidBody(room, victim);
    // forger: victim's ed25519 identity (record author), its own falconed key and binding
    const forged = await pqidBody(room, { ...victim, falconedSeed: forgerFalconed.falconedSeed });
    const rec = (body: string, ts: number) =>
      ({
        author: victim.pubkey,
        body,
        ts,
        hash: String(ts),
        seq: 1,
        prev: '',
        name: '',
        epoch: 0,
        kind: 'action',
      }) as never;
    const { pins, conflicts } = await pqidsIn(room, [rec(honest, 1000), rec(forged, 999)]);
    const forgedKey = (await pqidsIn(room, [rec(forged, 999)])).pins[victim.pubkey]!.key;
    // SOUND: a reader cannot tell which of two keys is the member's, so it pins
    // neither (never the forger's) and the conflict is kept for the person to see
    expect(pins[victim.pubkey]?.key).not.toBe(forgedKey);
    expect(pins[victim.pubkey]).toBeUndefined();
    expect(conflicts).toEqual([victim.pubkey]);
  });
});
