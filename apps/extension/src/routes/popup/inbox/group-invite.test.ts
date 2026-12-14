/** what members' comparisons found about someone, said under their name */
import { describe, expect, test } from 'vitest';
import { noteOf } from './group-invite';
import type { PeopleRoom } from '../../../people/vault';

const g = (over: Partial<NonNullable<PeopleRoom['group']>>) =>
  ({ members: [], ...over }) as unknown as NonNullable<PeopleRoom['group']>;

describe('a member note', () => {
  test('a split, a two-keys conflict, or nothing', () => {
    expect(noteOf(g({ split: { a: { seq: 3, by: 'c', at: 1 } } }), 'a')).toBe(
      'two versions of a line seen',
    );
    expect(noteOf(g({ pqConflict: ['a'] }), 'a')).toBe('two keys seen');
    expect(noteOf(g({ split: { a: { seq: 3, by: 'c', at: 1 } } }), 'b')).toBeUndefined();
  });
});
