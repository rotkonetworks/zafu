/** the people in a group, with what members' comparisons found about someone */
import { describe, expect, it, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import type { PeopleRoom } from '../../../people/vault';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const A = 'aa'.repeat(32);
const B = 'bb'.repeat(32);
const C = 'cc'.repeat(32);
let rooms: unknown[] = [];

vi.mock('../../../people/client', () => ({
  peopleAsk: vi.fn(async () => undefined),
  useMyRooms: () => rooms,
}));
vi.mock('../../../people/relay-slot', () => ({ RelaySlot: () => null }));
vi.mock('../../../people/use-frost-room', () => ({ useFrostRoom: () => ({ me: A }) }));
vi.mock('./use-member-name', () => ({
  useMemberName: () => (key: string) => ({ [B]: 'bob', [C]: 'carol' })[key] ?? 'someone',
}));
vi.mock('../../../state', () => ({
  useStore: (sel: (s: unknown) => unknown) => sel({ contacts: { contacts: [] } }),
}));

const { noteOf, GroupInvitePage } = await import('./group-invite');

const group = (over: Partial<NonNullable<PeopleRoom['group']>>) =>
  ({
    founder: A,
    g: { purpose: 'chat' },
    members: [A, B, C].map(key => ({ key, name: key })),
    ...over,
  }) as unknown as NonNullable<PeopleRoom['group']>;

describe('a member note', () => {
  it('a split, a two-keys conflict, or nothing', () => {
    expect(noteOf(group({ split: { [B]: { seq: 3, by: C, at: 1 } } }), B)).toBe(
      'two versions of a line seen',
    );
    expect(noteOf(group({ pqConflict: [B] }), B)).toBe('two keys seen');
    expect(noteOf(group({ split: { [B]: { seq: 3, by: C, at: 1 } } }), C)).toBeUndefined();
  });

  it('is said under their name on the group screen, and nobody else gets one', async () => {
    rooms = [
      {
        id: 'g:G1',
        kind: 'group',
        name: 'treasury',
        joined: true,
        createdAt: 0,
        group: group({ split: { [B]: { seq: 3, by: C, at: 1 } } }),
      },
    ];
    const el = document.createElement('div');
    document.body.append(el);
    const root = createRoot(el);
    await act(async () => {
      root.render(
        createElement(
          MemoryRouter,
          { initialEntries: ['/g/G1'] },
          createElement(
            Routes,
            null,
            createElement(Route, { path: '/g/:groupId', element: createElement(GroupInvitePage) }),
          ),
        ),
      );
    });
    const text = el.textContent ?? '';
    expect(text).toContain('bob');
    expect(text).toContain('joined · two versions of a line seen');
    expect(text.match(/two versions of a line seen/g)).toHaveLength(1);
    expect(text).toContain('carol');
    await act(async () => root.unmount());
  });
});
