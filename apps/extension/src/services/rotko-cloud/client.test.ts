import { afterEach, describe, expect, it, vi } from 'vitest';
import { ed25519 } from '@noble/curves/ed25519';
import {
  buildCloudDeployConfig,
  CLOUD_DEPLOY_TEMPLATES,
  createCloudOrder,
  dripFaucet,
  enclaveUrlOf,
  isZcashCloudVm,
  signInRotkoCloud,
} from './client';
import { resolveZidKeypair } from '../../state/identity';

const MNEMONIC =
  'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';

describe('rotko-cloud client', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('signs into HermesHost using the rotko.net site ZID ed25519 key', async () => {
    const calls: { url: string; body: Record<string, unknown> }[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
        calls.push({ url, body });
        if (url.endsWith('/v1/auth/wallet/challenge')) {
          return new Response(JSON.stringify({ message: 'Sign in to rotko.net nonce=abc' }), {
            status: 200,
          });
        }
        return new Response(
          JSON.stringify({ token: 'tok_123', identity: `zafu:${String(body.address)}` }),
          { status: 200 },
        );
      }),
    );

    const session = await signInRotkoCloud(MNEMONIC);
    expect(session.token).toBe('tok_123');
    expect(calls).toHaveLength(2);
    expect(calls[0]!.body.chain).toBe('zafu');

    const kp = resolveZidKeypair(MNEMONIC, 'https://rotko.net');
    const pubHex = Array.from(kp.publicKey, b => b.toString(16).padStart(2, '0')).join('');
    kp.privateKey.fill(0);
    expect(calls[0]!.body.address).toBe(pubHex);

    const sigHex = String(calls[1]!.body.signature);
    const sigBytes = Uint8Array.from(sigHex.match(/.{2}/g)!.map(h => parseInt(h, 16)));
    const ok = ed25519.verify(
      sigBytes,
      new TextEncoder().encode('Sign in to rotko.net nonce=abc'),
      kp.publicKey,
    );
    expect(ok).toBe(true);
  });

  it('builds valid order configs for tee-zcash and zcash-node templates', async () => {
    const tee = CLOUD_DEPLOY_TEMPLATES.find(t => t.kind === 'tee-zcash')!;
    const node = CLOUD_DEPLOY_TEMPLATES.find(t => t.kind === 'zcash-node')!;
    expect(buildCloudDeployConfig(tee, { hostname: 'my-agent' })).toEqual({
      os: 'tee-zcash',
      access_mode: 'confidential',
      vcpu: 1,
      ram_gb: 2,
      disk_gb: 25,
      node_class: 'zen3',
      ipv4: false,
      hostname: 'my-agent',
    });
    expect(buildCloudDeployConfig(node)).toEqual({
      os: 'debian',
      app: 'zcash-node',
      vcpu: 1,
      ram_gb: 2,
      disk_gb: 40,
      node_class: 'zen2',
      ipv4: false,
    });

    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              id: 'ord_1',
              status: 'pending_payment',
              price_usd_month: 8.5,
              payment: { method: 'zcash', amount: '20000000', destination: 'u1dest' },
            }),
            { status: 200 },
          ),
      ),
    );
    const order = await createCloudOrder('tok', 'zafu:abc', tee);
    expect(order.id).toBe('ord_1');
    expect(order.payment.method).toBe('zcash');
  });

  it('derives enclave URLs and identifies Zcash cloud VMs', () => {
    const teeVm = { vmid: 101, id: 'a1b2c3d4-e5f6', status: 'running', os: 'tee-zcash' };
    expect(isZcashCloudVm(teeVm)).toBe(true);
    expect(enclaveUrlOf(teeVm)).toBe('https://a1b2c3d4.tee.rotko.net');
    expect(
      isZcashCloudVm({ vmid: 102, status: 'running', os: 'debian', app: { kind: 'zcash-node' } }),
    ).toBe(true);
    expect(
      isZcashCloudVm({ vmid: 103, status: 'running', os: 'debian', app: { kind: 'hermes' } }),
    ).toBe(false);
  });

  it('forwards drip requests with bearer auth and propagates faucet errors', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(JSON.stringify({ message: 'daily allowance exceeded' }), { status: 429 }),
      ),
    );
    await expect(dripFaucet('tok', { vmid: 'a1b2c3d4', amount: '1' })).rejects.toThrow(
      'daily allowance exceeded',
    );
  });
});
