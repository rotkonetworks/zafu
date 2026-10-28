/**
 * `ssh2fa login` on this machine, approved on zigner: zafu shows the waiting
 * request as a QR and hands zigner's answer back. The `ssh2fa` CLI owns the
 * keys, the server and ssh-agent; zafu only talks to it over Chrome native
 * messaging (no network), after the person grants `nativeMessaging` at the
 * moment of use. Setup on the machine: `ssh2fa zafu-setup`.
 */

const HOST = 'com.rotko.ssh2fa';
const PERMISSIONS: chrome.runtime.ManifestPermissions[] = ['nativeMessaging'];

export const hasSshBridge = (): Promise<boolean> =>
  chrome.permissions.contains({ permissions: PERMISSIONS });

/** must run inside the person's tap: Chrome only grants from a user gesture */
export const requestSshBridge = (): Promise<boolean> =>
  chrome.permissions.request({ permissions: PERMISSIONS });

export interface PendingLogin {
  /** the waiting `ssh2fa login` process */
  id: string;
  /** the exact text zigner signs; shown as the QR */
  request: string;
  expires: number;
}

type HostReply =
  | { type: 'pending'; requests: PendingLogin[] }
  | { type: 'done'; summary: string }
  | { type: 'failed'; reason: string };

/** the host isn't installed: the one fix is a command on this machine */
export const SETUP_LINE = 'run `ssh2fa zafu-setup` on this computer, then reopen zafu';

const ask = async (msg: object): Promise<HostReply> => {
  try {
    return (await chrome.runtime.sendNativeMessage(HOST, msg)) as HostReply;
  } catch (cause) {
    const text = cause instanceof Error ? cause.message : String(cause);
    throw new Error(/not found|forbidden/i.test(text) ? SETUP_LINE : text);
  }
};

export const pendingLogins = async (): Promise<PendingLogin[]> => {
  const r = await ask({ type: 'pending' });
  if (r.type === 'failed') {
    throw new Error(r.reason);
  }
  return r.type === 'pending' ? r.requests : [];
};

/** the approval line zigner shows: tag, nonce, key, signature */
export const isApproval = (line: string): boolean =>
  /^ssh2fa-cert-approval-v1 [0-9a-f]{32} [0-9a-f]{64} [0-9a-f]{128}$/.test(line.trim());

/** resolves with what the CLI installed, or throws its reason */
export const approveLogin = async (id: string, approval: string): Promise<string> => {
  const r = await ask({ type: 'approve', id, approval: approval.trim() });
  if (r.type === 'done') {
    return r.summary;
  }
  throw new Error(r.type === 'failed' ? r.reason : 'unexpected reply from ssh2fa');
};

export interface CertRequestView {
  origin: string;
  user: string;
  principals: string[];
  ttl: number;
  keys: string[];
  nonce: string;
}

/** the request's fields, for the screen beside its QR; zigner shows its own */
export const parseCertRequest = (text: string): CertRequestView | undefined => {
  const lines = text.split('\n');
  const get = (i: number, key: string) =>
    lines[i]?.startsWith(`${key}: `) ? lines[i].slice(key.length + 2) : undefined;
  const origin = get(1, 'origin')?.replace(/^ssh2fa:\/\//, '');
  const [user, principals, ttl, keys, nonce] = [
    get(2, 'user'),
    get(3, 'principals'),
    get(4, 'ttl'),
    get(5, 'keys'),
    get(6, 'nonce'),
  ];
  if (
    lines[0] !== 'ssh2fa-cert-request-v1' ||
    !origin ||
    !user ||
    !principals ||
    !ttl ||
    !keys ||
    !nonce
  ) {
    return undefined;
  }
  return {
    origin,
    user,
    principals: principals.split(','),
    ttl: Number(ttl),
    keys: keys.split(' '),
    nonce,
  };
};

/** 28800 -> "8h", 5400 -> "90m" */
export const humanTtl = (s: number): string =>
  s % 86400 === 0
    ? `${s / 86400}d`
    : s % 3600 === 0
      ? `${s / 3600}h`
      : s % 60 === 0
        ? `${s / 60}m`
        : `${s}s`;
