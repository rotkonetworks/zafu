/**
 * Sessions in pair rooms over a relay in memory: two zafus that both speak
 * them seal every line; one that does not keeps lines plain; a room that
 * sealed refuses a plain line; a restored side says hello and both move to a
 * new session; a line said again shows once.
 *
 * @vitest-environment node
 */

import { describe, expect, test } from 'vitest';
import { Cap } from '@repo/wallet/networks/zcash/card-v2';
import { pairId } from './protocol';
import { DEVICE, SEALED, sealsIn, splitUtf8 } from './session';
import { cardB64 } from '@repo/wallet/networks/zcash/card-v2';
import { readB64Card } from './cards';
import type { PeopleRoom } from './vault';
import { ALICE, BOB, PQ, card, paired, person } from './test-pair';

const ON = PQ | Cap.session;

/** two zafus, both speaking sessions, their room moved to post-quantum */
const sealedPair = async () => {
  const p = await paired({ a: ON, b: ON, aSessions: true, bSessions: true });
  await p.turns(3);
  return p;
};

describe('sessions in pair rooms', () => {
  test('both speak them: every line is sealed, and reads on the other side', async () => {
    const { alice, bob, turns } = await sealedPair();
    expect(await alice.service.say(pairId('b'), 'hello')).toBe('sent');
    await turns(1);
    expect(bob.lines(pairId('a'))).toEqual(['them: hello']);
    for (let i = 0; i < 3; i++) {
      await bob.service.say(pairId('a'), `b${i}`);
      await turns(1);
      await alice.service.say(pairId('b'), `a${i}`);
      await turns(1);
    }
    expect(alice.lines(pairId('b'))).toEqual([
      'me: hello',
      'them: b0',
      'me: a0',
      'them: b1',
      'me: a1',
      'them: b2',
      'me: a2',
    ]);
    expect(bob.lines(pairId('a'))).toEqual([
      'them: hello',
      'me: b0',
      'them: a0',
      'me: b1',
      'them: a1',
      'me: b2',
      'them: a2',
    ]);
    const mine = alice.thread(pairId('b'))!.items.filter(i => i.mine && i.kind !== 'note');
    expect(mine.every(i => i.wires?.every(w => w.startsWith(SEALED)))).toBe(true);
    expect(alice.room(pairId('b'))!.pair?.ratcheted).toBe(true);
    expect(Object.values(bob.room(pairId('a'))!.pair?.ratchets ?? {})).toHaveLength(1);
  });

  test('their card does not say it: lines stay plain', async () => {
    const { alice, bob, turns } = await paired({ a: ON, b: PQ, aSessions: true });
    await turns(3);
    await alice.service.say(pairId('b'), 'plain');
    await turns(1);
    expect(bob.lines(pairId('a'))).toEqual(['them: plain']);
    expect(alice.thread(pairId('b'))!.items.find(i => i.mine)?.wires).toBeUndefined();
    expect(alice.room(pairId('b'))!.pair?.ratcheted).toBeUndefined();
  });

  test('a room that sealed does not show a plain line of theirs', async () => {
    const { alice, bob, turns } = await sealedPair();
    await bob.service.say(pairId('a'), 'sealed');
    await turns(1);
    await bob.service.api.send(pairId('a'), 'talked down', 'msg');
    await turns(1);
    expect(alice.lines(pairId('b'))).toEqual(['them: sealed']);
  });

  test('the same sealed bytes said again show once', async () => {
    const { alice, bob, turns } = await sealedPair();
    await bob.service.say(pairId('a'), 'once');
    await turns(1);
    for (const wire of bob.thread(pairId('a'))!.items.find(i => i.mine && i.kind !== 'note')!
      .wires!) {
      await bob.service.api.send(pairId('a'), wire, 'action');
    }
    await turns(1);
    expect(alice.lines(pairId('b'))).toEqual(['them: once']);
  });

  test('a restored side is a new device: both move to it, and talk again', async () => {
    const { alice, bob, turns, clock, transport } = await sealedPair();
    await alice.service.say(pairId('b'), 'before');
    await turns(1);
    // alice restores onto a new install: her rooms from the backup, a new device secret
    const again = person('wa', ALICE, transport, clock, true, true);
    again.restore(alice.rooms());
    clock.t += 60_000;
    await again.service.check();
    await bob.service.check();
    await bob.service.say(pairId('a'), 'to both of her');
    await turns(2);
    await again.service.check();
    expect(again.lines(pairId('b'))).toContain('them: to both of her');
    await again.service.say(pairId('b'), 'from the new one');
    await turns(1);
    await bob.service.check();
    expect(bob.lines(pairId('a'))).toContain('them: from the new one');
  });

  test('a line longer than a sealed record holds goes as several, in order', async () => {
    const { alice, bob, turns } = await sealedPair();
    const long = 'é'.repeat(700) + 'x'.repeat(900);
    await alice.service.say(pairId('b'), long);
    await turns(2);
    const got = bob.lines(pairId('a'))!.map(l => l.replace(/^them: /, ''));
    expect(got.length).toBeGreaterThan(1);
    expect(got.join('')).toBe(long);
  });

  test('a line written before the room sealed is sealed when it goes', async () => {
    const p = await paired({ a: ON, b: ON, aSessions: true, bSessions: true });
    // not moved to X-Wing yet: the line waits
    expect(await p.alice.service.say(pairId('b'), 'early')).toBe('checked');
    await p.turns(4);
    expect(p.bob.lines(pairId('a'))).toEqual(['them: early']);
    const mine = p.alice.thread(pairId('b'))!.items.find(i => i.mine && i.kind !== 'note');
    expect(mine?.wires?.[0]?.startsWith(SEALED)).toBe(true);
  });

  test('a plain line of theirs from before the room sealed still shows', async () => {
    const { alice, bob, turns, clock } = await sealedPair();
    await bob.service.api.send(pairId('a'), 'written before', 'msg');
    clock.t += 5_000;
    await alice.service.say(pairId('b'), 'now sealed');
    await turns(1);
    expect(alice.lines(pairId('b'))).toContain('them: written before');
  });

  test('a session gone wrong on one side: lines that do not open start a new one', async () => {
    const { alice, bob, turns } = await sealedPair();
    await alice.service.say(pairId('b'), 'one');
    await turns(1);
    await bob.service.say(pairId('a'), 'two');
    await turns(1);
    // alice's session breaks (its root key lost): bob's lines stop opening there
    await alice.service.api.updateRoom(pairId('b'), r => ({
      ...r,
      pair: {
        ...r.pair!,
        ratchets: Object.fromEntries(
          Object.entries(r.pair!.ratchets!).map(([id, st]) => [
            id,
            {
              ...st,
              sessions: st.sessions.map(s => ({ ...s, rk: '00'.repeat(32), recv: undefined })),
            },
          ]),
        ),
      },
    }));
    await bob.service.say(pairId('a'), 'lost in the break');
    await turns(2);
    await bob.service.say(pairId('a'), 'after the restart');
    await turns(2);
    expect(alice.lines(pairId('b'))).toContain('them: after the restart');
    await alice.service.say(pairId('b'), 'and back');
    await turns(1);
    expect(bob.lines(pairId('a'))).toContain('them: and back');
  });
});

describe('one person on two devices', () => {
  test('both read what the other side says, and each reads what the other device said', async () => {
    const { alice, bob, turns, clock, transport } = await sealedPair();
    const laptop = person('wa', ALICE, transport, clock, true, true);
    laptop.restore(alice.rooms());
    const all = async () => {
      for (let i = 0; i < 2; i++) {
        clock.t += 60_000;
        await laptop.service.check();
        await turns(1);
      }
    };
    await all();
    await bob.service.say(pairId('a'), 'hello both');
    await all();
    expect(alice.lines(pairId('b'))).toContain('them: hello both');
    expect(laptop.lines(pairId('b'))).toContain('them: hello both');
    await laptop.service.say(pairId('b'), 'from the laptop');
    await all();
    expect(bob.lines(pairId('a'))).toContain('them: from the laptop');
    expect(alice.lines(pairId('b'))).toContain('me: from the laptop');
    await alice.service.say(pairId('b'), 'from the phone');
    await all();
    expect(bob.lines(pairId('a'))).toContain('them: from the phone');
    expect(laptop.lines(pairId('b'))).toContain('me: from the phone');
    // and it keeps working: no device takes the others' sessions
    for (let i = 0; i < 3; i++) {
      await bob.service.say(pairId('a'), `b${i}`);
      await all();
    }
    for (const d of [alice, laptop]) {
      expect(d.lines(pairId('b'))).toEqual(
        expect.arrayContaining(['them: b0', 'them: b1', 'them: b2']),
      );
    }
  });
});

describe('devices, bounded and kept', () => {
  test('a flood of device keys from them is capped: a line goes to at most four', async () => {
    const { alice, bob, turns } = await sealedPair();
    for (let i = 0; i < 10; i++) {
      const key = crypto.getRandomValues(new Uint8Array(32));
      await bob.service.api.send(pairId('a'), DEVICE + cardB64(key), 'action');
    }
    await turns(1);
    await alice.service.say(pairId('b'), 'bounded');
    const mine = alice.thread(pairId('b'))!.items.find(i => i.body === 'bounded')!;
    expect(mine.wires!.length).toBeLessThanOrEqual(4);
  });

  test('someone away longer than a device is kept still gets the line on return', async () => {
    const { alice, bob, turns, clock } = await sealedPair();
    await alice.service.say(pairId('b'), 'hi');
    await turns(1);
    clock.t += 15 * 24 * 3600_000;
    await alice.service.check();
    await alice.service.say(pairId('b'), 'after two weeks');
    await turns(1);
    expect(bob.lines(pairId('a'))).toContain('them: after two weeks');
  });

  test('a device of yours made from the phrase, switch off: it joins in, nothing goes plain', async () => {
    const { alice, bob, turns, clock, transport } = await sealedPair();
    await bob.service.say(pairId('a'), 'to alice');
    await turns(1);
    // the same phrase on another install, the room made again from cards: it never sealed here
    const other = person('wa', ALICE, transport, clock, true, false);
    other.restore(alice.rooms());
    await other.service.api.updateRoom(pairId('b'), r => ({
      ...r,
      pair: { ...r.pair!, ratcheted: undefined, ratchetedAt: undefined },
    }));
    const all = async () => {
      for (let i = 0; i < 2; i++) {
        clock.t += 60_000;
        await other.service.check();
        await turns(1);
      }
    };
    await all();
    await other.service.say(pairId('b'), 'from the other install');
    await all();
    expect(bob.lines(pairId('a'))).toContain('them: from the other install');
    expect(
      other.thread(pairId('b'))!.items.find(i => i.body === 'from the other install')?.wires,
    ).toBeDefined();
    await bob.service.say(pairId('a'), 'to all of hers');
    await all();
    expect(other.lines(pairId('b'))).toContain('them: to all of hers');
  });
});

describe('when a room seals', () => {
  const roomWith = (pair: Record<string, unknown>) =>
    ({
      kind: 'pair',
      secret: '00'.repeat(32),
      pair: { personId: 'b', peer: readB64Card(card(BOB, 3))!.key, ...pair },
    }) as unknown as PeopleRoom;

  test('never while a move to X-Wing is due: the secret would change under the handshake', () => {
    const v2 = { latest: card(BOB, 3, { caps: PQ | Cap.session }) };
    expect(sealsIn(roomWith({ mike: 'ab', v2 }), true)).toBe(false);
    expect(sealsIn(roomWith({ mike: 'ab', v2, pq: { box: 'x' } }), true)).toBe(true);
    // their card does not move to X-Wing: a MIKE-keyed room is final as it is
    const noMove = { latest: card(BOB, 3, { caps: Cap.chat | Cap.session }) };
    expect(sealsIn(roomWith({ mike: 'ab', v2: noMove }), true)).toBe(true);
    expect(sealsIn(roomWith({ v2: noMove }), true)).toBe(false);
  });

  test('splitting never cuts a character', () => {
    expect(splitUtf8('aé€😀', 3)).toEqual(['aé', '€', '😀']);
    expect(splitUtf8('', 10)).toEqual(['']);
    expect(splitUtf8('abcdef', 4)).toEqual(['abcd', 'ef']);
  });
});
