/**
 * Members comparing the chain heads they hold. The relay has no signing key,
 * so it cannot forge or rewrite a record; what it can do, with a member who
 * signs two versions of one line, is show each of us a different one. No
 * single reader sees that. So each member says the heads it holds (a `hd`
 * record) and each reader checks them against its own (zirc splitsIn).
 *
 * Equal seqs only, since no history is kept. A claim is not proof: the one
 * who says it may lie, but then they are the one equivocating, so a split
 * still means someone in the group is.
 */
import { sha256 } from '@noble/hashes/sha256';
import { bytesToHex } from '@noble/hashes/utils';
import { headClaims, splitsIn, type AuthorHead, type RoomMessage } from '@zafu/zirc/room';
import { decodeWire, encodeWire, HD_MAX } from './door';

/** say heads again at most this often when they changed */
export const HD_EVERY_MS = 3600_000;
/** and at least this often, inside the relay's 48 h, for a member who joins late */
export const HD_RESEND_MS = 20 * 3600_000;

const claimsOf = (heads: Readonly<Record<string, AuthorHead>>) =>
  headClaims(heads).sort((a, b) =>
    a.author === b.author ? (a.hash < b.hash ? -1 : 1) : a.author < b.author ? -1 : 1,
  );

/** what the heads are, in a few bytes, so an unchanged set is not said again */
export const headsDigest = (heads: Readonly<Record<string, AuthorHead>>): string =>
  bytesToHex(
    sha256(
      new TextEncoder().encode(
        claimsOf(heads)
          .map(c => `${c.author}${c.seq}${c.hash}`)
          .join(),
      ),
    ).subarray(0, 16),
  );

/** the `hd` records saying these heads, HD_MAX claims each */
export const headsBodies = (heads: Readonly<Record<string, AuthorHead>>): string[] => {
  const all = claimsOf(heads);
  const out: string[] = [];
  for (let i = 0; i < all.length; i += HD_MAX) {
    out.push(encodeWire({ kind: 'hd', claims: all.slice(i, i + HD_MAX) }));
  }
  return out;
};

/** time to say them: changed and an hour on, a day on regardless, or a new room */
export const dueToSay = (
  said: { room: string; at: number; digest: string } | undefined,
  room: string,
  at: number,
  digest: string,
): boolean =>
  !said ||
  said.room !== room ||
  at - said.at > HD_RESEND_MS ||
  (said.digest !== digest && at - said.at > HD_EVERY_MS);

/** the splits members' `hd` records show against the heads this reader holds */
export const splitsFrom = (
  heads: Readonly<Record<string, AuthorHead>>,
  records: readonly RoomMessage[],
): { author: string; seq: number; by: string }[] =>
  records.flatMap(m => {
    const w = decodeWire(m.body);
    return w?.kind === 'hd'
      ? splitsIn(heads, w.claims, m.author).map(c => ({
          author: c.author,
          seq: c.seq,
          by: m.author,
        }))
      : [];
  });
