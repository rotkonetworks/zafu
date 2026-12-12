/**
 * features is the one place each optional thing zafu does turns on or off.
 * Pinned: every page feature and every experiment this build has gets a switch,
 * and the passkey switch writes the decided mode the page bridge reads.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { localExtStorage } from '@repo/storage-chrome/local';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const setMode = vi.fn(async () => undefined);
vi.mock('../../../state/capability-modes', () => ({
  setCapabilityMode: (cap: string, mode: string) => setMode(cap, mode),
}));
vi.mock('../../../state', () => ({
  useStore: Object.assign(
    (pick: (s: unknown) => unknown) => pick({ privacy: { settings: { openZafuLinks: true } } }),
    { getState: () => ({ privacy: { setSetting: vi.fn() } }) },
  ),
}));
vi.mock('./settings-screen', () => ({
  SettingsScreen: ({ children }: { children?: unknown }) => children ?? null,
  Section: ({ children }: { children?: unknown }) => children ?? null,
}));

import { SettingsFeatures } from './settings-features';
import { EXPERIMENT_IDS } from '../../../hooks/experiments';

const switches = () => [...document.querySelectorAll<HTMLElement>('[role=switch]')];
const named = (name: string) => {
  const hit = switches().find(s => s.getAttribute('aria-label') === name);
  if (!hit)
    throw new Error(`no switch ${name}: ${switches().map(s => s.getAttribute('aria-label'))}`);
  return hit;
};

describe('features', () => {
  let root: Root;
  const flush = () => act(async () => void (await new Promise(r => setTimeout(r, 0))));

  beforeEach(async () => {
    setMode.mockClear();
    await localExtStorage.set('capabilityModes', {});
    const container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
    await act(async () => root.render(createElement(SettingsFeatures)));
    await flush();
    await flush();
  });
  afterEach(() => {
    act(() => root.unmount());
    document.body.innerHTML = '';
  });

  it('has one switch per page feature and per experiment in this build', () => {
    expect(switches()).toHaveLength(3 + EXPERIMENT_IDS.length);
  });

  it('passkeys start off and turning them on writes the decided mode', async () => {
    const passkeys = named('passkeys');
    expect(passkeys.getAttribute('aria-checked')).toBe('false');
    act(() => passkeys.click());
    await flush();
    expect(setMode).toHaveBeenCalledWith('passkey', 'enabled');
  });
});
