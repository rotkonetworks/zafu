/**
 * The tab the person is on, and filling its login form with what zigner
 * answered. The site always comes from the browser (the tab's own URL),
 * never from the page, and a fill only happens while the tab is still on
 * that site: that is what keeps a look-alike page from getting a password.
 */

import { normalizeOrigin } from '../state/identity';

export interface ActiveSite {
  tabId: number;
  /** zafu's password-scheme site for the tab's host */
  site: string;
}

const siteOf = (url?: string): string | undefined => {
  try {
    const u = new URL(url ?? '');
    return u.protocol === 'https:' || u.hostname === 'localhost'
      ? normalizeOrigin(u.host)
      : undefined;
  } catch {
    return undefined;
  }
};

export const activeSite = async (): Promise<ActiveSite | undefined> => {
  const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  const site = siteOf(tab?.url);
  return tab?.id !== undefined && site ? { tabId: tab.id, site } : undefined;
};

export interface Fill {
  login?: string;
  password?: string;
  totp?: string;
}

/**
 * Must run inside the person's tap (it may ask for `scripting`). Returns
 * which fields were filled, or throws when the tab is no longer on `site`.
 */
export const fillTab = async (target: ActiveSite, fill: Fill): Promise<string[]> => {
  const granted = await chrome.permissions.request({ permissions: ['scripting'] });
  if (!granted) {
    throw new Error('zafu needs permission to fill the page');
  }
  const tab = await chrome.tabs.get(target.tabId);
  if (siteOf(tab.url) !== target.site) {
    throw new Error(`that tab is no longer on ${target.site}`);
  }
  const [res] = await chrome.scripting.executeScript({
    target: { tabId: target.tabId },
    world: 'ISOLATED',
    args: [fill],
    func: (f: Fill): string[] => {
      const visible = (el: HTMLInputElement) => !el.disabled && el.offsetParent !== null;
      const inputs = Array.from(document.querySelectorAll('input')).filter(visible);
      // the page's own frameworks listen for input events, not .value
      const set = (el: HTMLInputElement, value: string) => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(el, value);
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
      };
      const filled: string[] = [];
      const pw = inputs.find(el => el.type === 'password');
      if (f.password && pw) {
        set(pw, f.password);
        filled.push('password');
      }
      if (f.login) {
        const before = pw ? inputs.slice(0, inputs.indexOf(pw)) : inputs;
        const user =
          before.find(el => /username|email/.test(el.autocomplete)) ??
          before.reverse().find(el => ['text', 'email'].includes(el.type));
        if (user && !user.value) {
          set(user, f.login);
          filled.push('login');
        }
      }
      if (f.totp) {
        const code =
          inputs.find(el => el.autocomplete === 'one-time-code') ??
          inputs.find(
            el =>
              el.type !== 'password' && /otp|totp|2fa|mfa|code|token/i.test(`${el.name} ${el.id}`),
          );
        if (code) {
          set(code, f.totp);
          filled.push('code');
        }
      }
      return filled;
    },
  });
  return res?.result ?? [];
};
