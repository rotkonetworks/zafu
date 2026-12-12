/**
 * @zafu/zid - zafu identity SDK
 *
 * one-line wallet connection, session signing, e2ee channels.
 *
 * ```typescript
 * import { zid } from '@zafu/zid'
 *
 * const me = await zid.connect()
 * const sig = await me.sign(data)
 * const ch = await me.channel(peerPubkey)
 * ch.send('hello')
 * ```
 */

import { zid as zidSingleton } from './zid';

export { zid } from './zid';
/** `connect({ appName, onWaiting })` - the same as `zid.connect`. */
export const connect = zidSingleton.connect.bind(zidSingleton);
export {
  type Interaction,
  type InteractionStatus,
  interaction,
  interactionKey,
} from '@zafu/interactions';
export { connectPeer, detectZafu, inviteFriend, listFriends, type ConnectPeer } from './provider';
export { createExtensionTransport, type ZafuHandle } from './transport';
export {
  detect,
  requireWallet,
  sign,
  signBytes,
  zidPubkey,
  encryptFor,
  decryptFrom,
  type ZafuDetection,
  type ZidRecipient,
  type ZidSignature,
} from './messaging';
export { ZafuError, type ZafuErrorCode } from './errors';
export { createNoiseChannel, isNoiseHandshakeFailure } from './noise-channel';
export { openChannel } from './channel-select';

export {
  createGuestIdentity,
  CONTACT_MIKE_SUITE,
  type GuestMike,
  type GuestOptions,
} from './guest';

export {
  createHttpRelayTransport,
  type HttpRelayTransportOptions,
  type GetBucketResult,
  type DroppedOversizeEntry,
  MAX_RELAY_ENTRIES,
  MAX_RELAY_ENTRY_BASE64,
  MAX_RELAY_BODY_BYTES,
} from './relay-http';

export {
  walletService,
  walletStrategy,
  channelService,
  sealingFilter,
  type WalletRequest,
  type WalletResponse,
  type WalletStrategyName,
  type WalletStrategyOptions,
  type SealingKeys,
} from './services';
export {
  upsertContact,
  removeContact,
  getContactRefs,
  resolveHandle,
  contactCount,
  importFromWallet,
  establishContactSecret,
  getContactRootSecret,
} from './contacts';
export type {
  ZidIdentity,
  ZidChannel,
  ZidOptions,
  AdvertisedKeys,
  ChannelMode,
  ChannelKind,
  SealedBox,
  OpenableSealed,
  DiscoverOptions,
  ContactRef,
  ContactCardKey,
  ContactShare,
  PickContactsOptions,
  InvitePayload,
  InviteResult,
  IncomingInvite,
} from './types';

export { encodeNoiseInitMemo, decodeNoiseInitMemo, isNoiseInitMemo } from './noise-init-memo';
export type { NoiseInitPayload } from './noise-init-memo';

export {
  jamTimeslot,
  presenceEpoch,
  rendezvousTag,
  JAM_COMMON_ERA,
  JAM_SLOT_DURATION,
  PRESENCE_EPOCH_SLOTS,
  RENDEZVOUS_TAG_BYTES,
} from './contact-discovery';

export {
  sealPresence,
  openPresence,
  encodePresenceRecord,
  decodePresenceRecord,
  PRESENCE_BLOB_VERSION,
  PRESENCE_RECORD_VERSION,
} from './presence-blob';
export type { PresenceDir, PresenceRecord } from './presence-blob';

export {
  expectedFriendTags,
  matchBucket,
  ContactRelay,
  PRESENCE_PAD_TO,
  PRESENCE_BLOB_BYTES,
} from './contact-relay';
export type {
  PresenceEntry,
  RelayTransport,
  RandomBytes,
  ContactRelayOptions,
  PresentFriend,
  FriendPresenceQuery,
  PublishOutcome,
} from './contact-relay';

export { createPresenceService, discoverContacts } from './presence-service';
export type {
  PresenceService,
  DiscoveryPeer,
  PresentPeer,
  DiscoveredContact,
} from './presence-service';

export { concat, lp, lpText, signedFields, u32be } from './canonical';

export {
  createGroupSession,
  encodeGroupEnvelope,
  decodeGroupEnvelope,
  signedBytes,
  pubkeyHex,
  pubkeyBytes,
} from './group';
export type {
  GroupEnvelope,
  GroupMember,
  GroupSession,
  GroupSessionOptions,
  RoundStatus,
} from './group';

export { createPresenceScheduler } from './presence-scheduler';
export type { PresenceScheduler, PresenceSchedulerDeps, PublishArgs } from './presence-scheduler';
export { pqSignInMessage, verifyPqSignIn } from './pq-sign-in';
export {
  checkFalconedKeys,
  localFalconedPins,
  type FalconedPins,
  type ZidFalconed,
} from './pq-keys';
