/**
 * @zafu/protocol - the versioned, transport-agnostic contract between a zafu
 * wallet and a website SDK (@zafu/zid).
 *
 * ```typescript
 * import { ZAFU_PROTOCOL_VERSION, type ZafuTransport, type ZafuRequest } from '@zafu/protocol';
 * ```
 *
 * - version.ts  - the wire major, ZAFU_PROTOCOL_VERSION
 * - methods.ts  - the zafu_* request/response shapes + the v1 method registry
 * - transport.ts - the pluggable ZafuTransport seam
 */

export { ZAFU_PROTOCOL_VERSION, ZAFU_SUPPORTED_PROTOCOL_VERSIONS } from './version';

export {
  ZAFU_V1_METHODS,
  CONNECT_KA_SUITE,
  CONNECT_MIKE_SUITE,
  CONNECT_KA_MIKE_SUITE,
  ZAFU_FALCONED_CONTEXT,
  ZAFU_SIGN_PQ_SUITE,
  SITE_KEYS_SUITE,
  SITE_FALCONED_SUITE,
  siteKeysVouched,
  isZafuError,
  type ZafuApi,
  type ZafuMethod,
  type ZafuRequest,
  type ZafuResponse,
  type ZafuError,
  type ZafuWireErrorCode,
  type Hex,
  type Base64,
  type ZafuPingRequest,
  type ZafuPingResponse,
  type ZafuSignRequest,
  type ZafuSignResponse,
  type ZafuZidPubkeyRequest,
  type ZafuZidPubkeyResponse,
  type ZafuCapability,
  type ZafuRequestCapabilityRequest,
  type ZafuRequestCapabilityResponse,
  type ZafuEncryptRequest,
  type ZafuEncryptResponse,
  type ZafuDecryptRequest,
  type ZafuDecryptResponse,
  type ZafuContact,
  type ZafuPickContactsRequest,
  type ZafuPickContactsResponse,
  type ZafuDiscoverContactsRequest,
  type ZafuDiscoveredContact,
  type ZafuDiscoverContactsResponse,
  type ZafuRequestContactDiscoveryRequest,
  type ZafuRequestContactDiscoveryResponse,
  type ZafuGetFreshChainAddressRequest,
  type ZafuGetFreshChainAddressResponse,
  type ZafuGetActiveAccountRequest,
  type ZafuGetActiveAccountResponse,
  type ZafuConnectPeer,
  type ZafuConnectRequest,
  type ZafuConnectResponse,
  type ZafuFriend,
  type ZafuFriendsRequest,
  type ZafuFriendsResponse,
  type ZafuInviteFriendRequest,
  type ZafuInviteFriendResponse,
} from './methods';

export type { ZafuTransport, ZafuTransportCallOptions } from './transport';
