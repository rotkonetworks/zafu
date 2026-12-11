/**
 * external message listener - zafu_invite_contacts.
 *
 * A site hands zafu an invite (a line, a path on itself). The person picks who
 * gets it from their own contacts, and zafu puts it in each one's pair room,
 * said as from that site - the same room and line zafu_invite_friend uses. The
 * site learns how many it went to and nothing else: not who, not who was on
 * offer, not whether the person has contacts at all (the picker opens either
 * way).
 *
 * The site is the browser-attested origin, never a field of the message.
 */

import type { ZafuInviteContactsResponse } from '@zafu/protocol';
import { sessionExtStorage } from '@repo/storage-chrome/session';
import { isValidExternalSender } from '../../senders/external';
import { isValidInternalSender } from '../../senders/internal';
import { pairId, reachablePeople } from '../../people/protocol';
import { PopupPath } from '../../routes/popup/paths';
import { limited } from './connect';
import {
  openApprovalPopup,
  registerPendingApproval,
  takePendingApproval,
} from './external-easteregg';
import { INVITE_CONTACTS_INTERNAL_METHODS, INVITE_CONTACTS_METHODS } from './zafu-method-names';

const [INVITE_CONTACTS] = INVITE_CONTACTS_METHODS;
const RESULT = INVITE_CONTACTS_INTERNAL_METHODS[0];

export const MAX_TEXT = 280;
const MAX_PATH = 200;
const DEFAULT_PICK = 10;
const MAX_PICK = 50;

const DENIED = { error: 'denied', code: 'denied' } as const;

// a chat turns these into buttons, and an older zafu does it to a path too
const PAYMENT_LINK = /zcash:|zafu:/i;

/**
 * The site's line, as one plain line, or undefined when it can't go. A link of
 * its own is refused: a chat turns `zcash:` and `zafu:` into buttons, and the
 * only link an invite carries is the one zafu adds, on the site's own origin.
 */
export const inviteText = (t: unknown): string | undefined => {
  if (typeof t !== 'string') {
    return undefined;
  }
  const line = t
    .replace(/\s+/g, ' ')
    .replace(/[\p{C}]/gu, '')
    .trim();
  return line && line.length <= MAX_TEXT && !PAYMENT_LINK.test(line) && !line.includes('://')
    ? line
    : undefined;
};

/** a path on the site's own origin ('' for none), or undefined: refused, never repaired */
export const invitePath = (origin: string, p: unknown): string | undefined => {
  if (p === undefined) {
    return '';
  }
  if (
    typeof p !== 'string' ||
    p.length > MAX_PATH ||
    !/^\/[\x21-\x7e]*$/.test(p) ||
    p.includes('//') ||
    PAYMENT_LINK.test(p) ||
    /[\\"'<>`]/.test(p)
  ) {
    return undefined;
  }
  try {
    return new URL(origin + p).origin === origin ? p : undefined;
  } catch {
    return undefined;
  }
};

/** how many the person may pick: a whole number from 1, held to MAX_PICK */
export const inviteMax = (m: unknown): number | undefined =>
  m === undefined
    ? DEFAULT_PICK
    : typeof m === 'number' && Number.isInteger(m) && m >= 1
      ? Math.min(m, MAX_PICK)
      : undefined;

export interface InviteAsk {
  origin: string;
  text: string;
  path: string;
  max: number;
}

export interface InviteContactsDeps {
  locked: () => Promise<boolean>;
  /** contact ids with a joined pair room in the open wallet: the people a line can reach */
  reachable: () => Promise<Set<string>>;
  /** the picker: the contact ids the person chose, or undefined when they said not now */
  pick: (ask: InviteAsk) => Promise<string[] | undefined>;
  say: (roomId: string, line: string) => Promise<void>;
}

export const createInviteContactsListener =
  (deps: InviteContactsDeps) =>
  (
    req: unknown,
    sender: chrome.runtime.MessageSender,
    sendResponse: (r: unknown) => void,
  ): boolean => {
    if ((req as { type?: unknown } | null)?.type !== INVITE_CONTACTS) {
      return false;
    }
    if (!isValidExternalSender(sender)) {
      sendResponse(DENIED);
      return true;
    }
    const origin = sender.origin;
    const r = req as Record<string, unknown>;
    void (async () => {
      try {
        if (limited(origin)) {
          sendResponse({ error: 'too many asks · please wait a minute', code: 'rate_limited' });
          return;
        }
        const text = inviteText(r['text']);
        const path = invitePath(origin, r['path']);
        const max = inviteMax(r['max']);
        if (text === undefined || path === undefined || max === undefined) {
          sendResponse({ error: 'that invite could not be read', code: 'invalid_request' });
          return;
        }
        if (await deps.locked()) {
          sendResponse({ error: 'zafu is locked', code: 'locked' });
          return;
        }
        const picked = await deps.pick({ origin, text, path, max });
        if (!picked) {
          sendResponse(DENIED);
          return;
        }
        // the window's answer is only ids: who gets the line, and what it says, is decided here
        const reachable = await deps.reachable();
        const to = [...new Set(picked)].filter(id => reachable.has(id)).slice(0, max);
        const line = `${text} · ${origin}${path}`;
        let sent = 0;
        for (const id of to) {
          // a room the relay can't take now (turned off, unreachable) is just not counted
          await deps.say(pairId(id), line).then(
            () => sent++,
            () => undefined,
          );
        }
        sendResponse({ sent } satisfies ZafuInviteContactsResponse);
      } catch {
        sendResponse({ error: 'something went wrong in zafu', code: 'internal_error' });
      }
    })();
    return true;
  };

/** the picker, once: the ids the person chose, or undefined for not now or a closed window */
const pickOnce = async (ask: InviteAsk): Promise<string[] | undefined> => {
  const requestId = crypto.randomUUID();
  const done = new Promise<string[] | undefined>(resolve =>
    registerPendingApproval(requestId, r => {
      const ids = (r as { ids?: unknown } | null)?.ids;
      resolve(
        Array.isArray(ids) ? ids.filter((x): x is string => typeof x === 'string') : undefined,
      );
    }),
  );
  const params = new URLSearchParams({
    app: ask.origin,
    text: ask.text,
    path: ask.path,
    max: String(ask.max),
    requestId,
  });
  const url = `${chrome.runtime.getURL('popup.html')}#${PopupPath.INVITE_CONTACTS_APPROVAL}?${params.toString()}`;
  if (!(await openApprovalPopup(ask.origin, url, requestId))) {
    takePendingApproval(requestId);
    return undefined;
  }
  return done;
};

export const inviteContactsDeps = (say: InviteContactsDeps['say']): InviteContactsDeps => ({
  locked: async () => !(await sessionExtStorage.get('passwordKey')),
  reachable: async () => {
    const [{ readRooms }, { useStore }, { selectEffectiveKeyInfo }] = await Promise.all([
      import('../../people/vault'),
      import('../../state'),
      import('../../state/keyring'),
    ]);
    // the wallet the picker listed people for, so no one picked there is dropped here
    return reachablePeople(
      (await readRooms()) ?? [],
      selectEffectiveKeyInfo(useStore.getState())?.id,
    );
  },
  pick: pickOnce,
  say,
});

/** internal popup->worker: who the person picked; `ids` absent means not now */
export const inviteContactsResultListener = (
  req: unknown,
  sender: chrome.runtime.MessageSender,
  sendResponse: (r: unknown) => void,
): boolean => {
  if ((req as { type?: unknown } | null)?.type !== RESULT || !isValidInternalSender(sender)) {
    return false;
  }
  const { requestId, ids } = req as { requestId?: unknown; ids?: unknown };
  takePendingApproval(String(requestId ?? ''))?.({ ids });
  sendResponse({ ok: true });
  return true;
};
