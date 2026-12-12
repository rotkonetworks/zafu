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
import { SEALED } from './session';
import { PQ, paired } from './test-pair';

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
    expect(mine.every(i => i.wire?.startsWith(SEALED))).toBe(true);
    expect(alice.room(pairId('b'))!.pair?.ratcheted).toBe(true);
    expect(bob.room(pairId('a'))!.pair?.ratchet?.sessions).toHaveLength(1);
  });

  test('their card does not say it: lines stay plain', async () => {
    const { alice, bob, turns } = await paired({ a: ON, b: PQ, aSessions: true });
    await turns(3);
    await alice.service.say(pairId('b'), 'plain');
    await turns(1);
    expect(bob.lines(pairId('a'))).toEqual(['them: plain']);
    expect(alice.thread(pairId('b'))!.items.find(i => i.mine)?.wire).toBeUndefined();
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
    const wire = bob.thread(pairId('a'))!.items.find(i => i.mine)!.wire!;
    await bob.service.api.send(pairId('a'), wire, 'action');
    await turns(1);
    expect(alice.lines(pairId('b'))).toEqual(['them: once']);
  });

  test('a restored side says hello, and both move to a new session', async () => {
    const { alice, bob, turns } = await sealedPair();
    await alice.service.say(pairId('b'), 'before');
    await turns(1);
    const first = bob.room(pairId('a'))!.pair!.ratchet!.sessions[0]!.id;
    // a restore: the room comes back from the backup, its ratchet does not
    await alice.service.api.updateRoom(pairId('b'), r => ({
      ...r,
      pair: { ...r.pair!, ratchet: undefined },
    }));
    await bob.service.say(pairId('a'), 'unreadable after the restore');
    await turns(2);
    await bob.service.say(pairId('a'), 'after hello');
    await turns(2);
    expect(alice.lines(pairId('b'))).toContain('them: after hello');
    expect(alice.lines(pairId('b'))).not.toContain('them: unreadable after the restore');
    await alice.service.say(pairId('b'), 'and back');
    await turns(1);
    expect(bob.lines(pairId('a'))).toContain('them: and back');
    const now = bob.room(pairId('a'))!.pair!.ratchet!;
    expect(now.sessions[0]!.id).not.toBe(first);
  });
});
