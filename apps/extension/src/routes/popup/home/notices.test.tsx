/**
 * Backup nudge: derived from the wallet in view. It points an unchecked
 * phrase wallet at its own recovery phrase, and dismissing hides it for that
 * wallet without marking anything backed up.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Key = { id: string; type: string; insensitive: Record<string, unknown> };
const navigate = vi.fn();
const state = vi.hoisted(() => ({ key: undefined as Key | undefined }));

vi.mock('react-router-dom', () => ({ useNavigate: () => navigate }));
vi.mock('../../../state', () => ({
  useStore: (sel: (s: unknown) => unknown) => sel({}),
}));
vi.mock('../../../state/keyring', () => ({
  selectEffectiveKeyInfo: () => state.key,
}));

const { useBackupNudge } = await import('./notices');

const Probe = () => useBackupNudge();

describe('backup nudge', () => {
  let host: HTMLDivElement;
  let root: Root;

  const mount = async () => {
    await act(async () => root.render(<Probe />));
  };

  beforeEach(() => {
    navigate.mockClear();
    state.key = { id: 'v1', type: 'mnemonic', insensitive: {} };
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });

  it("points to this wallet's recovery phrase when unchecked", async () => {
    await mount();
    const action = [...host.querySelectorAll('button')].find(b => b.textContent === 'back up');
    expect(action).toBeDefined();
    act(() => action!.click());
    expect(navigate).toHaveBeenCalledWith('/settings/recovery-passphrase?id=v1');
  });

  it('dismissing hides it for this wallet only', async () => {
    await mount();
    const close = host.querySelector('button[aria-label="not now"]') as HTMLButtonElement;
    act(() => close.click());
    expect(host.textContent).toBe('');

    state.key = { id: 'v2', type: 'mnemonic', insensitive: {} };
    await mount();
    expect(host.textContent).toContain("isn't backed up yet");
  });

  it('stays hidden once checked, and for a wallet whose phrase lives elsewhere', async () => {
    state.key = { id: 'v1', type: 'mnemonic', insensitive: { backedUp: true } };
    await mount();
    expect(host.textContent).toBe('');

    state.key = { id: 'z1', type: 'zigner-zafu', insensitive: {} };
    await mount();
    expect(host.textContent).toBe('');
  });
});
