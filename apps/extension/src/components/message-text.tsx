/**
 * Chat message text where a `zcash:` or `zafu:` link becomes a chip that
 * opens the screen it fills, for review. Payment requests travel through
 * chats as often as QR codes. A link zafu can't open stays plain text. An
 * `https:` link (a site's invite carries one) becomes a chip naming its host,
 * opened in a tab only when pressed.
 */

import { describeIntent } from '../links/describe';
import { notYet, parseLink } from '../links/router';
import { PopupPath } from '../routes/popup/paths';
import { usePopupNav } from '../utils/navigate';

const LINK = /(?:zcash:|zafu:|https:\/\/)[^\s<>"']+/gi;

const hostOf = (uri: string): string | undefined => {
  try {
    return new URL(uri).host || undefined;
  } catch {
    return undefined;
  }
};

const WebChip = ({ uri }: { uri: string }) => {
  const host = hostOf(uri);
  if (!host) {
    return <>{uri}</>;
  }
  return (
    <button
      type='button'
      onClick={() => void chrome.tabs.create({ url: uri })}
      title={uri}
      className='my-0.5 inline-flex items-center gap-1 border border-border-hard px-2 py-0.5 text-xs text-fg-high hover:bg-elev-2'
    >
      <span className='i-ph-arrow-square-out h-3 w-3' />
      open {host}
    </button>
  );
};

const LinkChip = ({ uri }: { uri: string }) => {
  const navigate = usePopupNav();
  const parsed = parseLink(uri);
  if (!parsed.ok || notYet(parsed.intent)) {
    return <>{uri}</>;
  }
  return (
    <button
      type='button'
      data-preload={PopupPath.LINK}
      onClick={() => navigate(PopupPath.LINK, { state: { uri, via: 'message' } })}
      title={uri}
      className='my-0.5 inline-flex items-center gap-1 border border-zigner-gold/40 bg-zigner-gold/10 px-2 py-0.5 text-xs text-zigner-gold hover:bg-zigner-gold/20'
    >
      <span className='i-ph-coins h-3 w-3' />
      {describeIntent(parsed.intent)}
    </button>
  );
};

/** text split into plain runs and `zcash:` / `zafu:` / `https:` links (trailing punctuation left out) */
export const splitLinks = (text: string): (string | { uri: string })[] => {
  const parts: (string | { uri: string })[] = [];
  let last = 0;
  for (const m of text.matchAll(LINK)) {
    const at = m.index;
    if (at > last) {
      parts.push(text.slice(last, at));
    }
    const uri = m[0].replace(/[.,;:!?)]+$/, '');
    parts.push({ uri });
    last = at + uri.length;
  }
  if (last < text.length) {
    parts.push(text.slice(last));
  }
  return parts;
};

export const MessageText = ({ text }: { text: string }) => {
  const parts = splitLinks(text);
  return (
    <>
      {parts.map((part, i) =>
        typeof part === 'string' ? (
          part
        ) : /^https:/i.test(part.uri) ? (
          <WebChip key={`${i}-${part.uri}`} uri={part.uri} />
        ) : (
          <LinkChip key={`${i}-${part.uri}`} uri={part.uri} />
        ),
      )}
    </>
  );
};
