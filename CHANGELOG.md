# Changelog

All notable user-facing changes to the zafu extension are documented here.
This file covers the app release version (`apps/extension/package.json`
"version" / the Chrome manifest version) - not the internal package
changesets log at `apps/extension/CHANGELOG.md`, which tracks dependency
bumps for the workspace package.

## 30.0.0

Full Zcash NU8 post-quantum support across hot wallets and air-gapped Zigner cold signers, plus Rotko Cloud TEE agent and personal node control.

### Zcash NU8 and Zigner compatibility

- Full NU8 v7 post-quantum transparent pool support for both hot wallets and Zigner (`v0.20.0+`): Bonsai `tu1` / `tutest1` receive addresses (ZIP 316 rev 2), automatic UTXO discovery, ZIP-317 rev 3 `Ironwood -> tu1/tutest1` sends, and cold `tu1/tutest1 -> Ironwood` shielding over ZIP 374 PCZT v3.
- Parses optional 40-byte Bonsai public keys (CBOR key `5`) from Zigner's `ur:zcash-accounts` QR export, persists them per account (including in-place backfill when re-scanning an existing Zigner wallet and multi-pocket scans), and verifies `EffectsMismatch` on every V7 PCZT v3 response before broadcast.
- Refuses `tu1` / `tutest1` sends calmly before Review on hardware signers that do not support NU8 v7 outputs yet (Keystone, Ledger, FROST).
- Refreshed `zafu-wasm` from `rotkonetworks/zcli` `v0.15.0` with `zakura-pczt` `v3` builders, combiners, and extractors.

## 29.14.0

Deploy and control Zcash TEE agents and personal zidecar nodes from Zafu, copyable Zcash forum community nodes, connected-dapp active account lookup, and popup fixes.

### Cloud and nodes

- Opt-in Rotko Cloud screen (`agent & nodes` under Tools, and linked from the Zcash node picker) using Zafu's `https://rotko.net` ZID identity with zero background traffic until connected.
- Deploy `tee-zcash` confidential agents or dedicated `zcash-node` / `zcash-testnet-node` / `zcash` servers and pay directly via Zafu's shielded send flow.
- Manage running enclaves and nodes in place: power controls, sealed `u1` / `utest1` deposit addresses, one-tap `1 TAZ` testnet faucet drip, and one-tap selection as your constant Zcash node.
- Zcash node picker lists your deployed personal TEE/zidecar nodes and includes curated public Zcash forum nodes with copy buttons under `your own node`.

### Protocol and popup

- Added `zafu_get_active_account` for connected dapps.
- Guarded decimal send inputs, deferred IBC switch persistence, improved note memos, and refined the direct Zcash send cue.

## 29.13.0

NU8 post-quantum transparent pool support for receiving, shielding, and sending.

### Zcash

- Post-quantum transparent receive: hot wallets default to Bonsai `tu1` /
  `tutest1` transparent addresses (ZIP 316 rev 2), with a switch for legacy
  `t1` addresses.
- Balance and history discovery automatically checks post-quantum transparent
  UTXOs alongside legacy transparent addresses.
- One-tap hot shielding supports NU8 v7 post-quantum transparent UTXOs into
  Ironwood with ZIP-317 rev 3 fee pricing and a durable monotonic Bonsai
  signature counter.
- Sending from Ironwood to `tu1` / `tutest1` post-quantum transparent
  addresses builds and signs NU8 v7 transactions with ZIP-317 rev 3 output
  pricing.

## 29.12.0

NU8 on mainnet, settings in seven groups, transparent sends on lightwalletd servers, and post-quantum identity in beta.

### Settings

- Settings are organised into seven groups, with a features screen holding only
  switches that do something.

### Zcash

- Ready for NU8 on mainnet: zafu-wasm on zakura 7.0.0 final enforces NU8 from
  block 3,685,000.
- Transparent spends and shields work on standard lightwalletd servers: every
  backend now hands over transaction ids in the same byte order.
- A new wallet starts syncing at the chain tip instead of up to 10,000 blocks back.
- A testnet Zigner code becomes a wallet of its own and reaches the testnet node.

### Post-quantum identity (beta, off by default)

- Behind the post-quantum contacts experiment: MIKE key agreement for discovery,
  pair rooms, app introductions and guests; falconed (ed25519 + Falcon-512)
  signatures on cards, rooms and groups; a post-quantum sign-in and site keys for
  apps; forward-secret 1:1 chats per device; and group members comparing what
  they hold, with "two versions of a line seen" under a member who signed two.

### Fixes

- Passkeys open zafu only where it would show a screen.
- A page reload under Penumbra no longer reports a swap-claim or sync error.
- The encrypted backup carries each site's identity choice.

## 29.11.0

A contact book with groups and favourites, gradual online visibility, and NU8 readiness.

### People

- Contacts can be pinned, grouped and tagged, with pending invites, address-only
  entries, filters by persona and site, quick actions, merging, and one add-friend
  hub. The encrypted backup moves to v3 to carry them.
- Online visibility has four steps (off, pinned, groups, friends), wallet-wide or
  per site, and lowering it withdraws presence at once.
- Sign-in and discovery approvals can switch which identity a site sees.

### Zcash

- zafu recognises the NU8 network upgrade (branch id 0x42e13092) and reads the
  upgrade name, height and protocol version a node reports.

### Fixes

- The sign-in approval shows the challenge again beside the scope selector.

## 29.10.0

Per-wallet backup verification, unlimited wallets and pockets, and cleaner call blur.

### Security

- Backup status now lives on each recovery-phrase wallet and is only marked once
  proven outside this browser - by a typed import or passing the 3-word check in
  onboarding or settings > recovery phrase. Revealing or dismissing no longer
  silences the reminder, and one wallet's backup never silences another's.
- Rescanning a Zigner without a ZID matches existing wallets by viewing key
  instead of placeholder device id, so two distinct Zigners can both be added.

### Wallets

- Removed the one-phrase-wallet UI restriction in settings > wallets and the
  add-wallet sheet, and lifted the 10-pocket cap (keeping ZIP 32 index checks
  and an internal parser bound for untrusted backups).
- Importing an additional recovery phrase keeps your configured Zcash node,
  auto-numbers the wallet label, asks once for your existing Zafu password, and
  skips first-run personalization.

### Calls

- Stamped call signaling, held offers, and WebGL2 background blur without edge
  halos.

## 29.9.0

Experiments have their own switches: each door you did not ask for is now off
in the code, not only hidden.

### Settings

- Settings > about > experimental features: one sheet with one switch per
  experiment - vote, stake, trade, zec liquidity, pay another chain, in-wallet
  buy, ledger shielded signing - instead of a single "beta features" toggle.
- Off is off everywhere: a typed path or a link to a screen that is off shows
  "off - an experiment" with one tap to turn it on, and that screen's chunk is
  never loaded. lp.html and buy.html show only a pointer to the switch.
- Voting servers and the in-wallet buy read as off, and are never asked for,
  while their experiment is off - even if egress was allowed before.
- Your old "beta features" choice still counts until you set an experiment on
  its own, and anyone with a liquidity-pool position keeps zec liquidity on
  once. Every switch rides the settings backup.

## 29.8.0

The first store release since 29.7.1: it carries everything in 29.7.2 below,
except that paying another chain's address is beta-only for now.

### Security

- Every profile has a password. A profile whose only wallets were cold (Zigner,
  Keystone, Ledger) was locked with an empty password and opened itself on
  every start, so anyone using the computer could read its balances, history,
  addresses and contacts. A first cold wallet now sets a password, a first
  Ledger asks for one before it connects, and a profile made before this asks
  for a first password on the unlock screen and moves everything to it.

### Wallets

- After switching wallets, one wallet's notes and balance could show under
  another until a rescan. Each wallet's store is now only ever filled with its
  own key.
- Zigner: a swap out of zec shows the signing QR again (it was an empty code),
  and a quote that moved before signing says so instead of seeming to do
  nothing.
- Zigner: a Penumbra code scanned in "connect device" adds its account.
- Zigner: scanning the other network next keeps the first one, in onboarding
  and in settings.
- The backup reminder also shows on receive; dismissing it no longer counts as
  backed up.

### Beta

- Paying a Bitcoin, Ethereum, Solana or NEAR address from send, and typing
  swap's "you get", are beta-only until a real payment has gone through them.
- Hyperliquid is in the beta build only.

## 29.7.2

### Security

- Shared (multisig) wallets: before you co-sign, zafu now checks every output
  of the transaction as it is committed, not only the outputs your viewing key
  can open. A co-signer who builds the transaction can no longer add a hidden
  payment beside the one you are shown, and the fee is checked against what the
  transaction really pays. Escrow payouts are checked the same way. Reported by
  Daniel Gorgonha (DeegaLabs).
- Security reports can be sent privately through GitHub (Security tab, "Report
  a vulnerability"); see SECURITY.md.

### Send and pay

- Paying a Bitcoin, Ethereum, Solana or NEAR address from send: the screen
  becomes "pay", asks the amount in that coin, and the routes say what it costs
  in zec. Swap's "you get" can be typed too.
- A send waits until zafu has caught up with the chain, so it no longer picks a
  note already spent elsewhere ("duplicate nullifier").

### Wallets

- Zigner wallets have pockets: each is an account your Zigner shows the
  viewing key of. Signing a pocket's send needs the Zigner release that signs
  as the account the spends belong to.
- A site you approved signs in without asking again while zafu is unlocked; a
  site in cross-site mode is always asked. Joining an escrow vault and paying in
  is one approval.

### Smaller things

- zafu names itself in errors ("something went wrong in zafu") instead of an
  "us"; a sync that cannot start says so and offers a reload.
- No more "blocking webRequest" error in the extensions page.
- Beta: Hyperliquid (USDC ramp, zec in and out through Unit).

## 29.7.1

### Passkeys

- Signing in with a passkey works whether zafu is locked or unlocked. The
  passkey screen always opens and asks for your password there: to unlock, or
  as your signing security setting says (every time, once per 15 minutes, or
  never while unlocked). There is no separate unlock window first.
- Sites that require a verified passkey accept zafu's. Before, an unlocked
  zafu signed without saying the user was verified.
- A login page that asks for the passkey as it loads, after a redirect from
  the app, reaches zafu. Before, zafu waited for a click on that page.
- A passkey made on one page of a site signs in on its other pages that share
  the same passkey scope, such as `app.` and `login.` of one domain.
- When zafu's window for a site is already open, a second request is refused
  quietly, with no browser prompt beside it.
- A passkey screen reaches the side panel your click just opened. Before, the
  panel could open on home with no screen, and the site then offered the
  browser's own passkey prompt (a QR code for your phone).

### Unlock and lock

- The idle lock no longer restarts zafu. Sites left open keep their link to
  zafu, so a passkey or connection works after the lock without reloading the
  tab. Everything the unlock opened is still dropped.
- The emblem behind 'welcome back' no longer shows a black box.

## 29.7.0

### Passkeys

- A site's passkey sign-in reaches zafu even when zafu was idle. Before, a
  request that woke zafu up could go unanswered, and the browser said it had
  no passkey unless the side panel was open. The same went for a site's
  connect, signature or keplr request.
- Saying no to zafu's password or passkey screen is a plain cancel for the
  site, and your next click asks again.
- Passkey screens show where you set approvals to show: the side panel, a
  window, or (sidebar only) a badge on the toolbar icon until the panel opens.
- The page's console says why whenever zafu leaves a passkey request to the
  browser.

### Money

- A cosmos or noble send that timed out after it was submitted shows as sent
  and is followed up, instead of "didn't go through" with a retry that could
  pay twice.
- A Zigner or Keystone answer that carries a whole signed transaction is
  broadcast only if it is the transaction you reviewed.
- A zcash send that expired without being mined gives back the notes it kept
  aside; the balance no longer stays short until a resync.
- Cosmos sends go to the same chain or into penumbra. Other chains are off
  until zafu runs the route itself: the quote and what was signed could differ.
- Penumbra: no undelegate for now, since zafu cannot claim the unbonded um
  yet. Delegations still show; unstake in prax or pcli.
- Penumbra accounts beyond the first ten that hold funds are listed and usable.

### Privacy

- zafu no longer marks every page it loads on. `window.zafu` appears on sites
  you connected (or everywhere with "act as keplr" on).
- Transparent checks ask the node only about addresses zafu handed out, one
  per request. A wallet from an older version looks back once; "look back" in
  pool notes does it by hand after restoring a seed.
- A redirect from a node or service is refused, never followed.
- At rest, the recipient and memo of your sends, your transaction notes, your
  zcash.me key and the list of contacted hosts are sealed with your password.

### Sites

- Keplr: the approval shows the chain that is signed and refuses a mismatch;
  direct sign docs are shown as readable messages, and one zafu cannot read
  is not signed. `signArbitrary` and `verifyArbitrary` are supported.
- Multisig requests from inside an iframe are refused, and a co-signer refuses
  a transaction hash the host made up.
- A site waits after you dismiss its unlock prompt, opens one zafu window at a
  time, and can ask only for permissions zafu enforces.
- A site's zcash send needs a connection first and shows zafu's own fee and
  every memo. The sign screen shows the challenge.
- Encryption uses the same per-site identity as signing. If you rotated a
  site's identity, messages sealed to the earlier key will not open.

### Also

- Beta features switch in settings > about: on by default in the beta build,
  off in the release build. It turns on Ledger shielded signing and the
  in-wallet buy.
- A 12-word recovery phrase (Brave Wallet makes them) imports like a 24-word
  one, with zcash on.
- Terp Network and Juno are built-in cosmos chains.
- The accounts sheet lists every wallet, and a network switch says when it
  changes wallet. The networks sheet shows only zcash's testnet under zcash.
- The password generator is off, as its setting said.

## 29.6.0

### Sending

- Pay a transparent address (t1, t3) or a tex address from shielded funds
  (the default) or from the public balance, on hot and Zigner wallets. A
  shielded payment moves through a fresh public address first, then pays.
- A payment that only public coins paid is confirmed from the node, and one
  zafu has no record of is rebuilt from the public history. Payments that
  were running keep going after a restart, each with its own unlock.
- Zigner shields each public address in its own signature round.
- Large penumbra transactions show as flashing codes Zigner can read, and a
  dense Zigner code fits the popup.

### Privacy

- Nym is now your choice, asked once during setup ("connect: direct / over
  nym"). Wallets that already had nym on keep it.
- Your own proxy: route zafu's traffic through an http, https or socks5
  proxy you name, with a login. If it stops answering, zafu waits instead of
  going direct.
- A node on your lan or vpn is always reached directly, never over nym.

### Zcash

- NU7: zafu's built-in consensus knows NU7's mainnet height, and refuses to
  build a transaction on the old branch past it.
- Zcash testnet is its own entry in the network picker, right under zcash.
- The chain proof is asked for again before zafu calls the chain unverified.

### Buying

- Buy zec opens Peer's zec page with our referral; the in-wallet buy is in
  the beta build only.

### Also

- A site asking for your zid or to decrypt, while zafu is locked, opens the
  unlock instead of failing.
- Scan a viewing key's code instead of pasting it, when adding a view-only
  wallet.
- Withdraw to a cosmos chain fills the destination from a scanned Zigner key.
- Receive never shows the previous wallet's address after a switch.
- A setting that is off still opens its "?" explanation.

## 29.5.3

### Sending

- A penumbra address scanned from Zigner 0.12.0 or older is refused, on the
  send screens and when adding a contact. Those Zigner versions show a
  penumbra address that their own key does not own: anything sent there can
  never be found or spent (zigner#35). 29.5.2 accepted it. Update Zigner, and
  do not send to an address an older Zigner showed.

## 29.5.2

### Sending

- A Zigner address scanned on the penumbra or zcash send screen, or when
  adding a contact, fills in the address. Zigner's export QR wraps it as
  `chain:address:0x…`, and penumbra keys from Zigner 0.12.0 and older say
  `substrate:`, so the field got the whole string or a payment-link error.

## 29.5.1

### Sending

- "Try again" on a failed penumbra send keeps the asset it named. If that
  asset is no longer in the balance, nothing is picked, instead of the first
  asset in the list.

### Swaps

- An open THORChain swap waits while zcash testnet is on, and carries on once
  zcash is on mainnet again.

## 29.5.0

### People

- A line reaches someone who was away longer than the relay keeps it. While
  zafu is open, your lines in a chat from the last seven days go to the relay
  again before it lets them go; the other side sees each once. Nobody learns
  anything new from it.
- Read receipts, per chat, on the person's page. Off until you turn them on;
  "read" shows under your line only while both of you have them on.

### Sounds

- A small bell for a new message and two wooden taps for money received,
  each with its own switch under display. Both are off by default: anyone
  nearby hears them. They play only while a zafu window is open.

### Chat and sending

- Penumbra chat goes over the relay like zcash, instead of a paid memo, once
  you hold each other's cards.
- A penumbra send waits until the wallet has read up to the chain's tip before
  it is built. Sending mid-sync could pick notes already spent and be refused
  ("nullifier was already spent").
- A send that didn't go through can go again for a minute, and a chat message
  whose send fails comes back to the composer instead of being lost.
- A message from a chat opens the send with 0.000001 filled in (UM on
  penumbra), so it no longer needs an amount each time.
- With someone whose card you hold, a message waits for the relay to connect
  ("connecting…") instead of going out as a paid memo.
- Shift+enter starts a new line in a message; enter sends.
- Balances show at most 6 decimals, or 4 significant digits for dust, cut
  down and never rounded up.
- Penumbra amounts convert exactly: no lost base unit, no overflow on assets
  with many decimals.

### Zcash

- The shield sheet shows the fee it will pay, and right after a shield home
  counts the coins once, not twice.
- The max the send form offers can be sent.
- A memo with accents or CJK characters reaches the inbox.

### Zcash testnet

- A zcash testnet switch under networks: a seed wallet speaks testnet, amounts
  read in taz, and tzcash.rotko.net is reached only while it is on. Shared
  wallets can be made on testnet.

## 29.4.0

### Zigner

- Paying for pro and swapping out of zec on a route without a memo (such as
  near) work again from a zigner wallet. Both had stopped at NU6.3; they now
  sign the way a send does.
- Zigner now signs every zafu transaction from the transaction itself: a
  send, a pro payment, a swap deposit and shielding all show on zigner the
  recipient, the amount and the fee it checked. The older request, which
  carried only a hash and a description, is gone.

### NU7

- Ready for NU7: zafu builds on the network upgrade its node reports, so
  sending, shielding and swaps carry on through the upgrade without a zafu
  update on the day.

## 29.3.2

### People

- On a new pair, the first lines no longer take minutes to show while the
  chat moves to post-quantum; a room still moving is read every second while
  zafu is open.
- The one who answered a card can open the seal words too: "check the seal
  with {name}" shows on both sides until it is checked.

### Store

- The store says what zafu is: "zafu - private zcash wallet", with a plain
  summary in place of the old one.

## 29.3.1

### Websites

- A site connecting a cosmos chain asks once. penumbra.fi asked twice to
  connect noble-1, because it reads the key right after asking to connect;
  zafu now asks only for chains the site does not have yet.

## 29.3.0

### People

- 1:1 chats move to a post-quantum key. Once you both run 29.3.0, your
  chat room moves to a key made from X25519 and ML-KEM together, so a
  recording of it stays closed to a quantum computer later. Existing
  contacts move on their own, with no new pairing. Lines you write while the
  room moves say "waiting to send" and go once it has moved. With someone on
  an older zafu the chat stays end-to-end encrypted and says it is not
  post-quantum yet.
- The thread says who sees what: end-to-end encrypted, and the relay sees
  your ip and when, never your words. A "?" opens the details.
- A line of yours says only what zafu knows: sending, waiting to send, sent
  or failed.
- Pay from the chat: the pay button opens the send screen, filled in.
- The seal check asks "is this them", shows six words and is answered with
  "the words match" or "they don't match", or "check later · chat now".

## 29.2.2

### People

- A shared wallet says what it is: "shared zcash wallet". It is not offered
  while zcash is off, so a penumbra wallet no longer shows a multisig that
  penumbra does not have.

## 29.2.1

### Nym

- Nym starts again after the browser restarts. Before, everything sent over
  nym stopped with "nym isn't reachable right now" until a setting changed,
  which with 29.2.0's nym defaults stopped penumbra sends, swaps and the
  ready to shield check.

## 29.2.0

### Nym by default, easy to turn off

- Penumbra sends go over nym by default, like every other network. The swap
  screen says how a swap travels, with "send direct instead" one tap away,
  the same switch as settings > connections.
- The injective gas sponsor works again: shielding usdc.inj with no inj on
  the address no longer stops at "no inj for the fee". Over nym it needs no
  ask; set direct, it asks once.

### Penumbra

- Money waiting on a deposit address shows first on penumbra home, under
  "ready to shield", with one shield each. While cosmos goes over nym, home
  checks those addresses itself each time it opens.

### Quieter

- No more "deprecated parameters" warning from nym in the console.

## 29.1.1

### Settings

- The zcash network screen keeps the server and connection rows in place
  from the start, so nothing below them moves when the node answers.

### Copy

- Shared wallets say "each device has one key", and other lines that said
  a place "holds" money now say what it has.

## 29.1.0

### Memos

- The people tab reads memos again while it stays open: a memo that arrives
  while you are on it shows without leaving and coming back.
- Memos in any script are read as text at the source (zcli d456c26), not only
  by zafu's own fallback.

### Transparent

- With history on, transparent history is asked when you check the
  transparent balance, never on each new block: your transparent addresses are
  no longer seen together by the node every block.
- "check now" stays beside a transparent balance, so shield is not the only
  way to ask again.

### Copy

- Send and shield labels write zec in lowercase, like every other figure.
- A poker table's status reads "0.1 zec in escrow".

## 29.0.2

### Memos

- A memo now reaches your inbox reliably: the memo pass no longer drops a
  whole round when the wallet's sync restarts underneath it.
- Memos with accents or Japanese, Chinese or Korean text are no longer
  dropped. Any text memo shows as you wrote it.

### Balances and shielding

- Shielding transparent funds no longer counts them twice on the home figure,
  and the coins being shielded stay in the balance until they arrive.
- The shield sheet shows the fee it will actually pay, and keeps showing the
  amount and fee after the shield goes out.
- Sending the full amount the form offers ("max") now works for a wallet with
  many small notes.
- A new pocket no longer claims to be the whole chain behind before its first
  sync step.

### Activity

- The activity list no longer waits on the transparent lookup over nym, so it
  shows right away.
- A send to several recipients keeps every payment in its history, and shows
  the fee of the one transaction it makes.

### For sites

- A site's send with several outputs is one ironwood transaction.
- A connected site can ask for a zcash receive address
  (`zafu_zcash_receive_address`).
- A finished multisig approval frees the site for the next one; zk.poker escrow
  can be joined by room code.

### Copy

- Onboarding and the deal button say what happens.

## 29.0.1

### Friends without a transaction

- An app such as zk.poker can introduce two of its people: each is asked once,
  and when both say yes their zafus open a private room with each other. No
  payment, no code to type. The contact shows who introduced you.
- Apps see only the people they introduced, by the name the app gave them, and
  can hand a friend an invite (a table, a link) into that room.

### Copy

- The welcome screen reads "shielded signing." over "private by default".

## 29.0.0

The redesign. A new zafu, built around two networks, privacy by default and
fewer, calmer screens.

### One shell, two networks

- Header and tabs (wallet, people, tools, settings) on every screen; sumi and
  washi themes, the 匿 seal.
- Zcash and Penumbra are the networks. Noble, Cosmos Hub, Osmosis, Injective
  and the other IBC chains are transparent burners that appear only inside the
  flows that use them.
- Onboarding asks for 24 words; a 12-word phrase is accepted for Penumbra only.

### Swap, buy and liquidity

- Swap across NEAR Intents and THORChain with live prices that update as you
  type, every fee shown, and zafu's own fee free during the beta.
- THORChain swaps carry a real price limit, stream when a pool is thin, and use
  a fresh transparent address per swap.
- Buy ZEC with cash through Peer, on its own page, with a tracker that survives
  closing the browser.
- Cash out the same way in reverse: pick "cash" when swapping from ZEC, which
  swaps into USDC on Base, then list it on Peer and get paid in Revolut, Wise,
  Zelle or Monzo.

### People

- Chat on zirc: groups by invite code and 1:1 rooms for contacts who swapped
  cards, over relay.zafu.pro.
- Contact discovery, per site and off until you turn it on.

### Privacy and safety

- Egress default-deny: every destination is visible and blockable, and nothing
  is contacted while every zafu window is closed.
- A full security, cryptography, Penumbra and fund-safety review, with its
  findings fixed: web pages can no longer pose as zafu, passkey signatures are
  correct, presence and chat records are harder to tell apart or replay, and
  Penumbra's note tree survives closing zafu mid-sync.
- Every setting explains itself; tap its name.
- Spends and received notes are found by scanning every block on your device.
  zafu no longer asks the server whether your notes exist or are spent, so it
  never sends identifiers of your notes, not even hidden among decoys.
- The "verified" node mark is gone. It rested on a header proof whose values
  the server chose, so it promised more than it checked. Checking the chain
  against Zcash's own proof of work (FlyClient) is coming in its place.

### Speed

- Screens load their code and local data as soon as you reach for them.
- Penumbra proves before you approve; sync resumes where it stopped.

### Good to know

- Penumbra wallets that turned Penumbra on with "sync from now" on an earlier
  beta may be missing older payments. Settings > networks > penumbra > sync
  again from the start finds them.

## 28.3.2

### Passkey registration works again

- Registering a passkey held by your wallet failed on 28.3.1 with
  `NetworkError: Failed to execute 'importScripts' on 'WorkerGlobalScope'`. The
  service worker had been split into separate script files, and a Chrome
  extension worker is not allowed to load a script after it has started - so
  every worker-side path that first reached one of them (the passkey flow, the
  egress gate, wasm init) died the moment it was used.
- The worker is built as one self-contained script again.
- The build now refuses to ship a split worker: it reads the emitted
  `service-worker.js` and fails if it carries webpack's `importScripts()` chunk
  loader, so this cannot come back silently.

## 28.3.1

Covers everything since 28.3.0. Focus: an app can ask you to turn on contact
discovery, settings speak in plain terms, and the release lane stops failing
silently.

### Contact discovery, on the app's request

- A dapp can ask the wallet to turn private contact discovery on
  (`zafu_request_contact_discovery`) instead of sending you to a settings screen.
  The wallet shows its own consent prompt, names the asking app, and states that
  accepting enables discovery for every app - not just that one. The decision is
  yours, and a refusal is a plain denied/cancelled.
- The reply never discloses your relay. The prompt shows it to you, but a
  self-hosted relay's hostname identifies its owner and an app has no use for it;
  an app can only ask the wallet to discover contacts.
- Accepting a request preserves the endpoint and token you configured - it turns
  discovery on, it never reroutes or wipes the relay you set up. And enabling
  from settings no longer records the built-in relay as a choice you made: an
  untouched field saves blank, so "blank means the wallet picks" keeps holding
  and every later change to the default still reaches you.

### Features you can switch off, once

- Every capability a site can ask for - reading your history, signing
  transactions, sharing contacts, exporting your viewing key, FROST multisig,
  passkeys - now has a wallet-wide switch, separate from the permission you
  grant to individual sites. The first site that asks raises one plain question
  ("does zafu do this at all?"); your answer sticks, so it is asked once.
- Turning a capability off refuses **every** site, including one you had already
  allowed: turning it off is a revocation, not a hint. A capability you have not
  answered yet is not off - it asks.
- The wallet-wide question is asked before anything site-bound, so a capability
  you switched off never shows you a per-site consent prompt, and a fresh
  install never drags you through an unlock just to ask whether you want a
  feature at all.
- A new **Features** screen in settings lists each capability with its state, so
  a capability you turned off from a prompt is visible and reversible.

### One question before zafu talks to a new host

- Every outbound request now passes one gate in the wallet's background. A
  device on your own machine passes silently, an endpoint zafu ships for a
  network you enabled passes silently, and an endpoint you typed yourself passes
  silently - asking you to approve your own node would be friction with no
  privacy content. Anything else, such as an RPC endpoint a site advertised,
  raises one question naming the host, why zafu wants it, and which app asked.
- The question is asked once per host and never stacks: a request that arrives
  while the question is open is refused rather than opening a second window, and
  closing the window undecided is not recorded as a refusal - it can be asked
  again.
- A refusal now names the reason ("zafu is not allowed to connect to …") instead
  of surfacing as a bare `TypeError: Failed to fetch`.
- Settings gains a **Networks** directory: the chains zafu can reach over IBC
  with the endpoint it uses for each, the networks you added yourself (name,
  chain id, rpc), and per-host allow/block with the reason a host counts as
  trusted. Removing a network forgets the hosts it covered, so nothing stays
  trusted because of a network that is gone.
- Adding a network points zafu at a node for a chain it already supports; it
  does not add a new chain.

### Settings, plain language

- Network rows now say what the network gives you - Zcash is "encrypted money",
  Penumbra is "encrypted defi" - instead of the pool/mechanism jargon
  ("Ironwood + Orchard turnstile", "shielded DeFi").

### Passkeys, one consent per site

- A site can register a passkey held by your wallet instead of the platform
  authenticator. The wallet asks first, naming the site, and mints the site-bound
  P-256 credential - derived from your seed, so the passkey itself never leaves
  the wallet - only after you approve.
- Approving also records a narrow **Passkey** permission for that site, so its
  later sign-ins are signed without another prompt. Revoke it under connected
  sites like any other permission; a denied or dismissed prompt answers the site
  with a plain denial and shares nothing.
- The consent prompt is now the only gate. It used to sit behind a prior wallet
  connection - a site that had never connected was refused silently, which made
  the feature look broken for exactly the sites trying to use it.
- The injected intercept reaches the wallet through an isolated relay instead of
  `chrome.runtime`: a page's copy of that API carries no extension id, so its
  `sendMessage` throws, and every registration and sign-in died in the page and
  quietly fell back to the platform authenticator.

### Approval windows that always open

- Every approval surface - login, connect, sign, the passkey consent prompt - is
  a popup window anchored to the top-right of your browser window. Chrome refuses
  to create a window that lands less than half inside the visible screen, and when
  that anchor fell off-screen (a window dragged past an edge, display scaling, a
  window wider than the reported screen) the window simply never appeared: the
  site got no answer for its request and fell back to the platform authenticator.
  The anchor is now best-effort - if Chrome refuses the position, the wallet opens
  the same window at Chrome's own on-screen placement instead of not at all.

### Recovering after an update

- An open wallet window, side panel or dapp page now survives the moment the
  extension is reloaded or auto-updates: instead of looking connected and
  failing every action silently, the page shows one notice telling you Zafu was
  updated and to reload it to reconnect the wallet. Reloading reconnects.
- The console storm that came with it is gone. A dead page used to print
  hundreds of `Extension context invalidated` transport errors, one per retry,
  plus per-page listener warnings; in a production build those transport errors
  and the repeated retry lines are now quiet, and a genuine error still prints.
  What was a wall of noise is one notice.

### Sessions that end when the page does

- A page that navigates away no longer keeps its wallet port open behind it.
  The port belongs to the page, so when the page went into the back/forward
  cache Chromium closed the channel for us and reported an unchecked
  `runtime.lastError`, while a running sync stream stayed attached to a frozen
  document. Leaving the page now releases the session right away, and a page
  restored from the cache reconnects by itself.
- The release hook is registered only where a page exists. The background worker
  bundles the same module and has no document, so registering the hook there
  stopped the worker from starting at all.

### Asset metadata when the registry is unreachable

- The asset list no longer fails when the public registry is blocked or down.
  Fetching it is what used to surface as `Failed to fetch` and an empty
  "Failed pre-population of assets from the registry" error in the background
  log; the wallet now falls back to the registry data bundled with the build,
  quietly, and the cache below still absorbs every later attempt.
- The same fallback now covers what you see in the interface: fee units and the
  default endpoints behind the network settings come from the bundled copy when
  the registry host cannot be reached, instead of an empty list or an error
  state on a form you can do nothing about.

### Release pipeline

- Store publishing moved to the Chrome Web Store API v2 service-account path the
  workflows actually use (the v1.1 endpoint is gone and the OAuth secret it
  wanted was never populated), and a failed publish now prints the store's
  refusal body instead of swallowing it.
- The rolling beta release is non-destructive: the tag is moved with git and the
  release refreshed in place, and assets from earlier builds are dropped instead
  of piling up beside the new one.
- Both release callers grant `contents: write` explicitly, so a repo-wide
  settings change can no longer take the release lane down.

## 28.3.0

Covers everything since 28.2.0. Focus: transparent-chain sends and receives route
over the IBC channels your own Penumbra node says are live, transparent assets
carry their real names, and Zcash receive addresses are single-use.

### Transparent chains, over live IBC routes

- Send, shield-in and withdraw now take a chain's channel pair from the routes
  your Penumbra node reports (cached, refreshed hourly), not from hardcoded pins.
  A pin is used only while it is live; a chain whose channels have all expired is
  not offered at all.
- With that guard in place, Cosmos Hub and Osmosis are switched back on. Cosmos
  Hub moved off the expired channel-0/channel-940 pair to the live
  channel-22/channel-1934; Osmosis pins its lowest live channel. Assets that
  arrived over an expired channel stay unoffered for withdraw, since they can
  only leave the way they came.
- Transparent-chain asset labels now come from the live penumbrafi registry (once
  per session, with the bundled copy as backup), so a newly listed asset gets its
  name and icon without waiting for a zafu release.

### Zcash receive addresses, single-use

- The shielded receive address now rotates to a fresh random orchard diversifier
  index on every hand-out - opening receive, leaving it, and copying the address
  or a payment link (there or on home). A retired address is never offered to a
  second sender, and nothing needs remembering across devices to avoid reuse.
- Rotation is a value update, not a screen reload: the retired address stays
  dimmed with copy disabled until its replacement lands, and a late read can no
  longer overwrite a newer rotation or leave receive stuck on "generating...".
- The shield-into-Penumbra form lost the within-chain/to-another-chain toggle,
  the destination picker and the Skip link, none of which apply to a single
  destination. Transparent addresses keep their index picker, where sweeping a
  specific address is the point.

### Zcash fees: the ZIP-317 standard

- The 1.5x/2x/3x fee multipliers are gone. Zcash has no fee auction - ZIP-317 is
  one flat rate - so paying more confirmed no faster and only linked your
  transactions to each other. Every fee is now the standard one; a multiplier
  saved earlier is simply no longer read.

### Settings: transparent chains, one row each

- Penumbra's "burners" section is now "transparent chains": one Keplr-style
  collapsible row per cosmos chain (noble, cosmos hub, injective, osmosis),
  showing how many endpoints are in use and whether they are custom. Every
  chain's endpoint pool is user-editable through one hook, and saved
  noble/injective lists survive.
- The Penumbra endpoint trust line now says "private", not "trustless": compact
  blocks are decrypted locally, which keeps them private, but nothing verifies
  them against consensus.

### Reliability

- Opening a multisig room could die with "Cannot read properties of undefined
  (reading '\_\_wbindgen_free')" because the relay identity used the wasm before it
  was initialised. It now initialises first, so the room opens regardless of which
  screen you were on before.

## 28.2.0

Covers everything since 28.0.4. Focus: the side panel stays put, a reorganized
settings surface, and Injective endpoint control - plus wallet-management and
reliability fixes.

### Side panel stays open

- In side-panel mode, connecting a dapp now opens the side panel directly (using
  the connect click as the gesture) instead of falling back to a popup window,
  and the panel stays on the wallet home after you approve a transaction. This
  ends the behavior where the sidebar turned into popups after the first
  approval.
- Airgap (Zigner) approvals always open in a full window, where the QR codes
  fit. The surface (side panel vs window) is the wallet's decision, not the
  app's, so the experience stays consistent across apps.
- An open side panel is detected reliably, so approvals stop opening a separate
  window when the panel is already there.
- Interaction surface routing (side panel vs window, with the window fallback)
  is now built on the shared `@zafu/service` services pattern - a consistent,
  extensible foundation for how the wallet presents every approval, with the
  surface chosen by the wallet, not the requesting app.

### Settings, reorganized

- One "Wallets & Networks" tab, and a dedicated "Security & Backup" hub that
  gathers the recovery passphrase, auto-lock, and "resync state" (formerly
  "clear cache").
- Each wallet has an actions menu - rename, export recovery phrase, or remove.
  Recovering the same seed no longer creates duplicate wallet entries, and an
  un-decryptable vault can now be removed.
- Penumbra node selection is registry-backed with latency probes, and each
  network remembers your endpoint-selection strategy.
- The transaction-signing control moved from Privacy to Security, and "act as
  Keplr" moved from Privacy to the Penumbra network settings.

### Cosmos and Injective

- Injective now has a user-editable RPC endpoint pool (a burner subnetwork under
  Penumbra); balance and subwallet reads rotate across it, like Noble, so no
  single provider can link your burner addresses.
- Withdrawing to Noble or Injective offers your own wallet as the destination,
  with a max-amount shortcut.
- Burner addresses rotate: a fresh chain address per use, rate-limited.
- Cosmos and Injective sends now have a memo field - the tag most exchanges
  require to credit a deposit - threaded through both same-chain sends and IBC
  transfers. A memo that looks like a recovery phrase (mostly BIP-39 words) is
  flagged, since that free-text field is published on-chain in the clear.

### Reliability

- The network worker no longer errors "worker not ready" when a call arrives
  during startup - for example a Zigner cold-wallet sync. It waits for the
  worker to come up instead of failing.
- LP NFTs and other synthetic tokens are hidden from asset pickers.
- Per-asset Send/Swap quick actions on the home screen, pre-selecting the asset.
- Camera/QR permission handling is reliable in Brave, without a grant-tab loop.

## 28.0.4

Covers everything since 28.0.3. Focus: assets show their real names and icons
(Injective funds included), plus smoother Zcash onboarding and Injective flows.

### Assets show real names and icons

- Balances, send, swap and receive now render each asset's registry symbol and
  icon instead of a raw denom path, with a clean monogram fallback when no icon
  is known. A raw `passet1…` / `transfer/channel-…` path is never shown to the
  user as an asset name.
- The chain/asset registry now comes from the maintained `@penumbrafi/registry`
  (the former `@penumbra-labs/registry` is unmaintained). This carries the full
  Injective (channel-18) asset set, so USDC.inj, INJ and the other Injective
  denoms resolve to proper names instead of "Unknown asset".

### Injective panel, more honest and usable

- Live balance with periodic refresh, max-amount buttons, an INJ gas-fee gate,
  a truthful submitted -> confirmed status flow (only advances once the tx is
  actually on-chain), block-explorer links, and bech32 address validation.

### Zcash onboarding, smoother

- Guided import flow - recovery phrase, review, birthday, password - with a
  reused date picker for the birthday and a safe birthday floor (unknown
  birthdays fall back to Orchard activation rather than a from-tip scan).

## 28.0.1

Covers everything since 28.0.0.

### Injective USDC ramp (replaces the sunsetting Noble path)

- Receive Circle-native USDC (USDC.inj) on Injective and shield it into Penumbra
  over the live IBC channel, or withdraw it back to an exchange - a dedicated
  in-wallet panel. Injective is Ethermint (eth_secp256k1 / coin type 60), so it
  derives and signs on its own path, never the shared cosmos one.
- The old "on-ramp USDC to Noble" copy is gone; Noble shows a deprecation notice.

### Onboarding, simplified

- First run defaults to Zcash-only and drops the network-select screen; enable
  more networks later in Settings. The Zcash birthday folds into set-password.

### Post-quantum encryption (harvest-now-decrypt-later)

- Two lanes are now hybrid X25519 + ML-KEM-768: the ZID direct-message channel
  (hybrid Noise IK between two zid identities) and the app-facing sealed box
  (`zafu_encrypt` / `zafu_decrypt`, X-Wing, when the recipient advertises a
  post-quantum key). Traffic recorded today on those two lanes stays
  confidential against a future quantum computer. Message content is protected
  end to end; signatures and identity stay classical (no harvest-now exposure
  there). The multisig group chat is a separate lane and is not hybrid - see
  its note below.

### Developer SDK (new npm packages)

- `@zafu/zid` (plus `@zafu/protocol` and `@zafu/pq`): let a website offer
  "log in with zafu", sign, and send post-quantum-encrypted messages without
  ever handling a private key.

### Reliability and security

- Fixed a startup render-loop crash and several teardown leaks introduced by the
  React 19 / router 7 / zustand 5 framework upgrades, and an HD key-derivation
  regression from @noble/hashes 1.8.
- Pre-merge security hardening: authenticate the peer on the encrypted-channel
  responder; enforce the Keplr-compatibility opt-out on the request path (not
  just install); guard the dapp API against third-party-iframe approval spoofing,
  stale capability grants after revocation, and oversized messages; and keep
  Ethermint chains (Injective) off the coin-118 derivation path everywhere.

## 28.0.0

Covers everything since 27.3.2. Major bump: the address book is now a
wallet-held social graph with private contact discovery and in-wallet
messaging, and the release rides breaking framework upgrades.

### Headline: private contact discovery and in-wallet messaging

- Contacts are anchored to ZIDs (identities), not just addresses - a person
  is a name, an identity, and where to find them, of which their chain
  addresses are one part. Address-only contacts still work and can be linked
  to a ZID later.
- Private contact discovery over a blind relay: two people who already know
  each other compute a per-epoch rendezvous tag with zero communication and
  find each other's presence without handing the relay the metadata to
  rebuild a social graph. Reads fetch a whole bucket (never a per-friend
  query) and publishes are fixed-size padded batches, so neither who you look
  up nor how many friends you have is observable.
- Multisig group chat: every multisig group gets a coordination thread in the
  inbox, with frames sealed end to end between the co-signers' relay
  identities. Messages queue for an offline co-signer and are readable when
  they return. The seal is static-static X25519 + HKDF-SHA256 + AES-256-GCM
  under one long-lived pair key per group: it is not post-quantum and has no
  forward secrecy.

### zcash.me directory (opt-in, default off)

- Look up and pay `/username`, and label addresses from the public zcash.me
  directory. Off by default; both directory-snapshot and live-lookup modes
  explain exactly what zcash.me learns before you enable them.
- Live lookups can be covered by decoy names so zcash.me cannot tell which
  name you wanted; cover no longer degrades silently when unavailable.
- Reverse-labelling an address is verified-only: an unverified profile can
  claim any address, so it is never used to name one (anti-spoofing).

### Multisig

- frostd relay transport with number-plus-two-word room codes for DKG and
  signing, replacing the bespoke relay; relay traffic is sealed end to end.
- Fresh 2-of-3 wallets can sign: the co-signers' relay keys and the DKG
  transport identity are now persisted, so signing reuses the whitelisted
  identity instead of a mismatched one.

### Fixes

- Keplr: the approval popup now delivers its result before closing, so
  connecting no longer hangs after you accept.
- Keplr compatibility is now opt-in (a new "act as keplr" toggle in privacy
  settings, off by default). Previously zafu injected `window.keplr`
  unconditionally and could clobber a user's real Keplr; now it never touches
  the slot unless you turn compatibility on, and even then defers to a real
  Keplr if one is present.
- Noble: a warning now tells holders that Circle is winding down USDC and CCTP
  on Noble - the bridge halts Dec 1, 2026 and the Noble USDC contract pauses on
  Jan 12, 2027 - and to move their USDC off Noble (and sell or hold it
  elsewhere) before then.

### Removed

- License checks. The unfinished pro-license feature pinged an external
  server on every unlock (an IP and "uses zafu" leak on the critical path)
  for no user benefit yet; removed until it ships behind an anonymous check.

### Under the hood

- React 18 to 19, react-router 6 to 7, zustand 4 to 5, and other major
  dependency upgrades.

## 27.3.2

### Fixes

- Penumbra RPC: when Penumbra is disabled or not the active network, dapp
  requests failed with an opaque "Cannot read properties of undefined
  (reading 'fullViewingKey')" error. The service worker was caching the
  `wallet: undefined` stub from `startWalletServices` as the "ready"
  wallet. The wallet cache now rejects with the stub's reason instead, so
  dapps see `penumbra network not active` / `penumbra network not enabled`.

## 26.0.0

Covers everything shipped since v25.0.0, including the undocumented
25.1.0/25.2.0/25.3.0 point releases, folded into this first proper
human-facing changelog entry.

### Headline: NU6.3 ironwood voting (in progress)

Zafu now ships the crypto, proving, and signing stack for Zcash's NU6.3
ironwood shielded-community voting:

- Voting support lives in its own lazy-loaded `voting-wasm` module, not
  batched into the core zafu-wasm blob, so wallets that never touch voting
  do not pay for it.
- Multithreaded halo2 proving for delegation/vote actions is routed through
  the offscreen prover with a memory-capped rayon pool, avoiding OOM on
  low-RAM devices.
- Cold (zigner) delegation is wired end to end: QR-code signing requests,
  compact response parsing, and encrypted per-round hotkey persistence.
- Hot delegation and cast, plus most of the voting UI's crypto inputs, are
  wired to the real wasm - not stubs.

Honesty note: voting is **not yet end-to-end functional in the wallet**.
The vote-commitment-tree / nullifier-IMT sync client has not been built
yet, so delegation currently fails fast with a clear error out of
`resolveRoundCommitmentRoots` / `resolveVanWitness` rather than silently
producing a bad proof. The crypto/proving/signing stack itself is proven -
on-chain delegate -> cast -> finalize has been demonstrated from Rust
drivers - but in-extension tree sync is still pending before a user can
vote from the wallet itself.

### Features

- Compact PCZT signing end to end: request, wire format (tx_type 0x05),
  and wallet-side merge against the real wasm, for both zigner and
  zafu-side signing.
- Zigner OTA firmware streaming: selectable QR density for the OTA
  dev-stream.
- ZIP-32 seed fingerprint for vizor/zigner interop.
- Ledger hardware-wallet support, scaffolded and shipped flag-off
  (`HARDWARE_WALLET_ENABLED`): WebHID transport, connect-ledger onboarding
  screen, cold-signer vaults/watch-only entries in the keyring, ledger
  signing branch fail-closed on anything that is not a V5 PCZT.
- Ironwood (NU6.3) shielding routed through the pool-correct builder, plus
  z -> t withdrawals and general ironwood sends, with network-aware
  activation height, fail-closed branch id, and ZIP-317 fee handling.
- FROST multisig sends work on ironwood. Earlier in this cycle they were
  refused post-NU6.3, and the shorthand for that ("FROST cannot sign
  ironwood") was misleading: FROST signing was never the problem, since a
  spend-auth signature over the shielded sighash is the same for an
  ironwood action as an orchard one. What was missing was on our side -
  the ironwood builder returned no sighash and no per-spend randomizers,
  so the signing rounds had nothing to run on, and there was no ironwood
  completion step to inject the aggregated signatures. Both now exist.
  Co-signer verification also derives its sighash from the transaction
  version instead of assuming v5, so what a co-signer is shown is bound to
  the message it actually signs. Honesty note: this is covered by a native
  2-of-3 test that really signs and extracts an ironwood transaction (the
  extract re-verifies the proof and every signature), and by wire-contract
  tests for the co-signer relay - but it has not yet been run against a
  live chain, so broadcast and consensus acceptance are unproven.
- Sync failure taxonomy: chain errors are classified and explained instead
  of surfacing raw internals; sync UI says what it actually knows
  (pending-tx UX, degraded rayon pool visibility, per-context truth about
  ligerito verification vs. production).
- History/balance accuracy: record what was actually sent at broadcast,
  stop counting spent notes, stop claiming "synced" early, fix display
  order to match zidecar/explorers.
- Identity/ZID: seal badge, generation name, inline rename in the drawer;
  generation rotation that actually rotates plus hanko identicons; receive
  reuse guard.
- Privacy: hide-balances eye toggle extended to every amount on the home
  screen and privacy screen; diversified addresses actually encrypted at
  rest; "clear" actually clears state.
- Contacts: offer the wallet's own zcash accounts as send recipients.
- Fees: user-configurable fee multiplier with a fingerprinting warning.
- Rotko dex surfaced as the default Penumbra dex frontend
  (dex.rotko.net), zapp tile renamed, drawer link added.
- UX/UI overhaul: washi light theme (sumi ink on unbleached paper), new
  zafu icon set with user-selectable appearance theme, simplified home
  screen, grouped settings IA, real zigner pairing screen, unified
  toggles/buttons, honest sync/balance-mask copy.
- Multisig: hot-join leave actually tears down the DKG session; streamlined
  create/join/sign flows.

### Fixes

- Security hardening across FROST co-signing after a five-lens review:
  co-signers sign only the transaction they reviewed (never the latest
  one), non-downgradeable co-sign verification, one nonce pair per alpha
  (not per session), DKG group size bound to what the user approved,
  latched/snapshotted escrow SIGN state, and commitment verification that
  fails closed on tampering.
- Compact-PCZT-signing security gaps closed in the wallet-side merge.
- FROST multisig on ironwood: refused outright earlier in this cycle, now
  supported (see Features). The refusal was correct while the builder
  returned no signing inputs - it stopped a full halo2 prove producing a
  transaction that could never be signed - but it is no longer needed.
- Ironwood witness drift recovery; active wallet identity shown correctly
  through migration.
- Ironwood change detection: stop losing the sync loop silently, stop
  claiming 100% sync prematurely.
- Sync: stop accusing a healthy server of tampering on transient errors.
- zidecar `TreeState.ironwood_tree` field-number fix (was reading field 7,
  is field 6); `blocks_until_ready` / `last_epoch_proof_height` swap fix.
- Migration: ZIP-317 fee now sums actions across both bundles; warn that
  the migrated amount becomes public.
- Four money-path release blockers on send/balance/history fixed and
  verified in a real browser smoke test against mainnet.
- Popup navigation simplified: no back-teleport, no double header, explicit
  pickers.
- Auth password gate now portals above body-level overlays; ironwood
  takeover portals above the bottom tabs.
- Zapps: fixed stale poker link (poker.zk.bot -> poker.zafu.pro), swapped
  antumbra for zechub in learn resources.
- Lint: fixed a conditional React hook and unused declarations that were
  breaking CI.
- Worker: eager-load mempool-watch imports in the zcash worker so they are
  not missed on cold start.
- zafu-wasm worker copy refresh fix (was silently stale).

### Performance

- voting-wasm lazy-loaded as its own module instead of bloating the core
  wasm bundle for every user.
- Voting/delegation proving offloaded to the offscreen prover with a
  memory-capped rayon pool.
- Sync: compact-block fetch pipelined, chain tip cached during catch-up,
  prefetch depth increased from 4 to 6.
- Rayon pool actually engaged for scanning (previously silently
  single-threaded); wasm now initialized exactly once so the pool is real.

### Security

- See "Fixes" above for the FROST co-signing hardening series - it is
  primarily a security release for multisig/poker co-signing.
- Cross-endpoint verification wired up (previously defined with zero call
  sites).
- Transparent-pool note set no longer handed to the server wholesale.

### Build

- zcash-wasm rebuilt repeatedly from upstream zcli/librustzcash as ironwood
  landed: witness support, scan speedup, `Pool` type, z->t ironwood sends,
  ironwood shielding, compact-signing wire format
  (ciphertext -> memo collapse), reconciled migrations, dropping
  fork-built blobs in favor of upstream crates.
- ledger device-kit packages added for the connect-ledger flow.
- CI: fixed the prettier gate so generated wasm glue stops breaking it.
