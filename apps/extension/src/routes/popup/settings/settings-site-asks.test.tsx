/**
 * "what sites may ask" is where a capability switched off from a prompt is
 * visible and reversible, so what it lists and what it writes is the user-facing
 * half of the opt-in gate. Pinned: only kinds a site can ask for today get a row
 * (no switch wired to nothing), a kind nobody has answered reads `ask`, and a
 * pick persists.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { CAPABILITY_META, type Capability } from '@repo/storage-chrome/capabilities';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let stored: Record<string, unknown> = {};
const setMode = vi.fn(async () => undefined);
vi.mock('../../../state/capability-modes', () => ({
  getCapabilityModes: async () => stored,
  setCapabilityMode: (cap: Capability, mode: string) => setMode(cap, mode),
}));
vi.mock('./settings-screen', () => ({
  SettingsScreen: ({ children }: { children?: unknown }) => children ?? null,
}));

import { SettingsSiteAsks, SITE_ASKS } from './settings-site-asks';

const rowButton = (cap: Capability): HTMLElement => {
  const label = CAPABILITY_META[cap].label.toLowerCase();
  const hit = [...document.querySelectorAll<HTMLElement>('[role=button]')].find(b =>
    (b.textContent ?? '').toLowerCase().startsWith(label),
  );
  if (!hit) throw new Error(`no row for ${cap}`);
  return hit;
};
/** the row's value is the last text it shows */
const value = (cap: Capability) =>
  ['off', 'ask', 'on'].find(v => (rowButton(cap).textContent ?? '').trim().endsWith(v));

describe('what sites may ask', () => {
  let root: Root;
  const flush = () => act(async () => void (await Promise.resolve()));

  beforeEach(() => {
    setMode.mockClear();
    const container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });
  afterEach(() => {
    act(() => root.unmount());
    document.body.innerHTML = '';
  });

  const render = async (modes: Record<string, unknown>) => {
    stored = modes;
    await act(async () => root.render(createElement(SettingsSiteAsks)));
    await flush();
    await flush();
  };

  it('lists only what a site can ask today, and never passkeys', () => {
    expect(SITE_ASKS).toEqual(['connect', 'sign_identity', 'frost', 'encrypt']);
  });

  it('reads an unanswered kind as ask, a default-on kind as on, a refusal as off', async () => {
    await render({ frost: 'disabled' });
    expect(value('connect')).toBe('ask');
    expect(value('encrypt')).toBe('on');
    expect(value('frost')).toBe('off');
    for (const dead of ['send_tx', 'export_fvk', 'view_history', 'auto_sign'] as Capability[]) {
      expect(() => rowButton(dead)).toThrow();
    }
  });

  it('persists the state picked in its sheet', async () => {
    await render({});
    act(() => rowButton('connect').click());
    await flush();
    const off = [...document.querySelectorAll('button')].find(b =>
      (b.textContent ?? '').startsWith('off'),
    );
    act(() => off!.click());
    await flush();
    expect(setMode).toHaveBeenCalledWith('connect', 'disabled');
    expect(value('connect')).toBe('off');
  });
});
