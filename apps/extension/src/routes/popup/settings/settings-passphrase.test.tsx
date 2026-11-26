/**
 * Recovery phrase screen: seeing the words proves only the password, so it
 * marks nothing; the wallet counts as backed up once the word check passes.
 * The seed QR for zigner stays behind its own tap.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const navigate = vi.fn();
const search = { value: '' };
const PHRASE = 'advance twist canal impact field normal depend pink sick horn world broccoli';
const state = vi.hoisted(() => ({
  password: { isPassword: async (p: string) => p === 'correct' },
  keyRing: {
    keyInfos: [{ id: 'v1', name: 'Main', type: 'mnemonic', insensitive: {} }],
    markBackedUp: vi.fn(async (_id: string) => undefined),
  },
}));

vi.mock('react-router-dom', () => ({
  useSearchParams: () => [new URLSearchParams(search.value)],
  useNavigate: () => navigate,
  useLocation: () => ({ key: 'k1' }),
}));
vi.mock('../../../state', () => ({
  useStore: (sel: (s: unknown) => unknown) => sel(state),
}));
vi.mock('../../../state/password', () => ({
  passwordSelector: (s: typeof state) => s.password,
}));
vi.mock('../../../state/keyring', () => ({
  selectEffectiveKeyInfo: (s: typeof state) => s.keyRing.keyInfos[0],
  selectGetMnemonic: () => async () => PHRASE,
}));
vi.mock('../../../components/qr-code', () => ({
  QrCode: ({ value }: { value: string }) => <div data-qr={value} />,
}));

const { SettingsPassphrase } = await import('./settings-passphrase');

describe('settings passphrase', () => {
  let host: HTMLDivElement;
  let root: Root;

  const unlock = async () => {
    const input = host.querySelector('input[type="password"]') as HTMLInputElement;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    act(() => {
      setter.call(input, 'correct');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    const form = host.querySelector('form')!;
    await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    await act(async () => Promise.resolve());
  };

  beforeEach(() => {
    search.value = '';
    state.keyRing.markBackedUp.mockClear();
    navigate.mockClear();
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => root.unmount());
    document.body.innerHTML = '';
  });

  it('keeps the seed QR closed after unlock until it is asked for', async () => {
    act(() => root.render(<SettingsPassphrase />));
    await unlock();
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    const btn = [...host.querySelectorAll('button')].find(
      b => b.textContent === 'back up to zigner',
    );
    act(() => btn!.click());
    expect(document.querySelector('[role="dialog"]')?.querySelector('[data-qr]')).not.toBeNull();
  });

  it('unlocking shows the words and marks nothing', async () => {
    act(() => root.render(<SettingsPassphrase />));
    await unlock();
    expect(host.textContent).toContain('i wrote it down');
    expect(state.keyRing.markBackedUp).not.toHaveBeenCalled();
  });

  it('a passed word check marks this wallet backed up', async () => {
    act(() => root.render(<SettingsPassphrase />));
    await unlock();
    const show = [...host.querySelectorAll('button')].find(b => b.textContent === 'show');
    act(() => show!.click());
    expect(host.querySelector('ol')!.className).not.toContain('blur-sm');
    const wrote = [...host.querySelectorAll('button')].find(
      b => b.textContent === 'i wrote it down',
    );
    act(() => wrote!.click());
    // the words are covered again while the check asks for them
    expect(host.querySelector('ol')!.className).toContain('blur-sm');
    const words = PHRASE.split(' ');
    for (let i = 0; i < 3; i++) {
      const dialog = document.querySelector('[role="dialog"]')!;
      const ask = [...dialog.querySelectorAll('span')].find(e =>
        e.textContent?.startsWith('tap word #'),
      );
      const n = Number(ask!.textContent!.slice('tap word #'.length));
      const btn = [...dialog.querySelectorAll('button')].find(b => b.textContent === words[n - 1]);
      await act(async () => btn!.click());
    }
    expect(state.keyRing.markBackedUp).toHaveBeenCalledWith('v1');
  });

  it('not now goes back without marking backed up', () => {
    act(() => root.render(<SettingsPassphrase />));
    const btn = [...host.querySelectorAll('button')].find(b => b.textContent === 'not now');
    act(() => btn!.click());
    expect(state.keyRing.markBackedUp).not.toHaveBeenCalled();
    expect(navigate).toHaveBeenCalledWith(-1);
  });
});
