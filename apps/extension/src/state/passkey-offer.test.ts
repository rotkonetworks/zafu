import { describe, expect, it } from 'vitest';

import { offerFrom, passkeyOffered } from './passkey-offer';
import type { OriginPermissions } from '@repo/storage-chrome/capabilities';

const site = (origin: string, granted: string[]) =>
  ({ origin, granted, denied: [] }) as unknown as OriginPermissions;

const on = (sites: OriginPermissions[] = []) => ({ enabled: true, sites });

describe('the passkey panel opens only where zafu would show a screen', () => {
  it('never with passkeys off or undecided', () => {
    const off = { enabled: false, sites: [site('https://a.example', ['passkey'])] };
    expect(passkeyOffered('create', 'https://a.example', 'a.example', off)).toBe(false);
    expect(passkeyOffered('get', 'https://a.example', 'a.example', off)).toBe(false);
  });

  it('never for a sign-in on a site zafu holds nothing for', () => {
    expect(passkeyOffered('get', 'https://bank.example', 'bank.example', on())).toBe(false);
    const other = on([site('https://keepass.example', ['passkey'])]);
    expect(passkeyOffered('get', 'https://bank.example', 'bank.example', other)).toBe(false);
  });

  it('for a sign-in on a granted site or a sibling under its rpId', () => {
    const s = on([
      site('https://login.app.example', ['passkey']),
      site('https://old.example', ['connect']),
    ]);
    expect(passkeyOffered('get', 'https://login.app.example', 'login.app.example', s)).toBe(true);
    expect(passkeyOffered('get', 'https://www.app.example', 'app.example', s)).toBe(true);
    expect(passkeyOffered('get', 'https://old.example', 'old.example', s)).toBe(true);
    // a connect grant elsewhere is no passkey
    expect(passkeyOffered('get', 'https://new.old.example', 'old.example', s)).toBe(false);
  });

  it('for a new passkey once passkeys are on', () => {
    expect(passkeyOffered('create', 'https://any.example', 'any.example', on())).toBe(true);
  });

  it('reads only a decided switch and well-formed site records from storage', () => {
    expect(offerFrom(undefined, undefined)).toEqual({ enabled: false, sites: [] });
    expect(offerFrom({ passkey: 'unset' }, 'junk').enabled).toBe(false);
    const read = offerFrom({ passkey: 'enabled' }, [
      null,
      { origin: 1 },
      site('https://a.example', ['passkey']),
    ]);
    expect(read.enabled).toBe(true);
    expect(read.sites.map(p => p.origin)).toEqual(['https://a.example']);
  });
});
