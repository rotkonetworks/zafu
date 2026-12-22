/**
 * The swap form, mounted with no saved address on the other chain: the
 * destination field comes before the route card, and its placeholder says the
 * address is needed for a quote. Nothing is asked until a valid one is typed.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

vi.mock('../../../net/egress-opt-in', async orig => ({
  ...(await orig<object>()),
  readEgressView: () =>
    Promise.resolve([
      { id: 'near-swap', on: true, why: 'you-allowed' },
      { id: 'thorchain', on: true, why: 'you-allowed' },
    ]),
  requestEgressOptIn: () => Promise.resolve(true),
}));
vi.mock('../../../state/swap/near', async orig => ({
  ...(await orig<object>()),
  nearPrices: () => Promise.resolve(new Map()),
}));
vi.mock('../../../state/keyring', async orig => ({
  ...(await orig<object>()),
  selectActiveNetwork: () => 'zcash',
  selectEffectiveKeyInfo: () => ({ id: 'w1', type: 'mnemonic', insensitive: {} }),
}));
vi.mock('../../../state/pockets', async orig => ({
  ...(await orig<object>()),
  activeZcashStoreId: () => 'w1',
  activeAccountIndex: () => 0,
}));
const BTC = { symbol: 'BTC', chain: 'btc', decimals: 8 };
vi.mock('../../../hooks/swap-routes', () => ({
  useSwapRoutes: () => ({ chosen: {}, choose: vi.fn() }),
  useSwapLast: () => ({
    last: { direction: 'from_zec', token: BTC },
    read: true,
    remember: vi.fn(),
  }),
}));
vi.mock('../../../hooks/use-address', () => ({
  useActiveAddress: () => ({ address: 'u1shielded' }),
}));
vi.mock('../../../hooks/use-transparent-addresses', () => ({
  useSwapTAddress: () => ({ next: { index: 3, address: 't1swap' }, claim: vi.fn() }),
}));
// no saved address on the other chain: the destination starts empty
vi.mock('../../../hooks/use-your-addresses', () => ({
  useYourAddresses: () => ({ yours: [], remember: vi.fn() }),
}));
const notes = { orchard: [], ironwood: [{ value: '37000000', spent: false }] };
vi.mock('../../../hooks/zcash-pool-balances', async orig => ({
  ...(await orig<object>()),
  usePoolNotes: () => notes,
}));
vi.mock('../../../addresses/kind', async orig => ({
  ...(await orig<object>()),
  isAddressOn: (a: string) => a.startsWith('bc1q'),
}));

import { PROVIDERS } from '../../../state/swap';
import type { Quote } from '../../../state/swap/provider';
import { CrosschainSwap } from './crosschain';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

afterEach(() => {
  vi.restoreAllMocks();
  document.body.innerHTML = '';
});

const DEST = 'bc1qmineaddressxxxxxxxxxxxxxxxxxxxxxxxx';

const quote = (amountIn: string): Quote => ({
  route: 'thor',
  amountOut: 157450n,
  amountOutText: '0.0015745',
  amountInText: amountIn,
  depositAddress: 't1vault',
  memo: '=:BTC.BTC:bc1q:1',
  recipient: 'bc1q',
  raw: undefined,
});

const wait = (ms: number) => act(() => new Promise(r => setTimeout(r, ms)));

describe('the swap form asks for the destination before it shows the route', () => {
  it('puts the destination under the amounts and above the route, and quotes once it is typed', async () => {
    const thor = vi
      .spyOn(PROVIDERS.thor!, 'quote')
      .mockImplementation(req => Promise.resolve(quote(req.amountIn)));
    const near = vi
      .spyOn(PROVIDERS.near!, 'quote')
      .mockRejectedValue(new Error('amount is too low'));
    const el = document.createElement('div');
    document.body.append(el);
    const root = createRoot(el);
    act(() =>
      root.render(
        <QueryClientProvider client={new QueryClient()}>
          <MemoryRouter>
            <CrosschainSwap />
          </MemoryRouter>
        </QueryClientProvider>,
      ),
    );
    await wait(1700);

    const dest = el.querySelector<HTMLInputElement>('#swap-other')!;
    expect(dest).not.toBeNull();
    // the route card: the button that opens the route sheet
    const card = [...el.querySelectorAll('button')].find(b => b.className.includes('h-24'))!;
    expect(card).toBeDefined();
    const out = el.querySelector('#swap-out')!;

    // you get, then the destination, then the route card
    expect(out.compareDocumentPosition(dest) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(dest.compareDocumentPosition(card) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    // empty, and says why the address comes first
    expect(dest.value).toBe('');
    expect(dest.placeholder).toBe('destination address · needed for a quote');
    // no destination, no quote
    expect(thor).not.toHaveBeenCalled();
    expect(near).not.toHaveBeenCalled();

    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    act(() => {
      setValue.call(dest, DEST);
      dest.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await wait(1700);

    expect(thor).toHaveBeenCalled();
    expect(thor.mock.lastCall?.[0]).toMatchObject({ otherAddress: DEST, dry: true });
    act(() => root.unmount());
  });
});
