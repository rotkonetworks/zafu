---
'@zafu/media': minor
---

- **@zafu/media**: inbound signals are stamped (`s: { from, n }`) inside the
  encrypted channel and checked by `createSignalGuard` - an unstamped, replayed,
  reflected or retired-session signal is refused, so a relay cannot replay or
  bounce sealed frames even on a channel with no counter of its own. `_bye` joins
  `_sdp`/`_ice`, and `Call.transportSecurity()` reports from `getStats()` whether
  the media transport is DTLS-connected with an SRTP cipher.
- **@zafu/media**: `Call.remoteVideo` tells whether the peer is actually sending
  video (a camera-off peer keeps a muted track, which would freeze the last
  frame). Signaling applies one signal at a time in arrival order, ICE candidates
  that arrive before their description are held, and an offer that arrives before
  `acknowledge()` is held (never applied) and answered on consent, so neither side
  waits on an offer the other dropped.
- **@zafu/media**: blur composites on WebGL2 instead of Canvas2D
  `ctx.filter` (which Safari does not implement), weighted by the person mask so
  no halo bleeds into the background, with the mask smoothed over time. Until the
  first mask arrives the whole frame counts as background, so the raw room is
  never sent; if WebGL2 or the model cannot initialise, the raw camera track
  keeps being sent.
