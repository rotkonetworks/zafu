/**
 * The "?" sheet a settings row opens (SetExplain.dc.html): one line on what
 * the setting does, then what each state means. Informational only - the
 * row's own control (toggle, or the sheet it opens) stays the single place
 * that setting is set.
 *
 * Keyed by a stable id (e.g. 'privacy.hideBalances'), never by the row's
 * label text - labels are copy and copy changes; ids don't. One table for
 * every settings screen, so the mechanism stays single and small.
 */

import { useState } from 'react';
import { Sheet } from '@repo/ui/components/ui/sheet';

export interface Explain {
  /** one line: what the setting does */
  blurb: string;
  /** binary row: what "on" means */
  on?: string;
  /** binary row: what "off" means */
  off?: string;
  /** choice row (more than two states): one line per option, in the order shown */
  states?: readonly { label: string; text: string }[];
  footer?: string;
}

export const SETTINGS_EXPLAIN = {
  'privacy.hideBalances': {
    blurb: 'blurs every amount on screen until you tap to reveal it.',
    on: 'a shoulder-surfer sees shapes, not numbers',
    off: 'balances show plainly, as on most wallets',
  },
  'privacy.soundMessages': {
    blurb: 'a small bell when someone writes to you, while a zafu window is open.',
    on: 'anyone nearby hears that a message came',
    off: 'silent, the default; with zafu closed nothing rings either way',
  },
  'privacy.soundMoney': {
    blurb: 'two wooden taps when someone pays you, while a zafu window is open.',
    on: 'anyone nearby hears that you were paid; change and moves between your own pockets stay silent',
    off: 'silent, the default',
  },
  'privacy.txHistory': {
    blurb: 'keeps a list of your past sends and receives in zafu.',
    on: 'the home screen and detail sheets show past activity',
    off: 'nothing is listed; past transactions still happened on-chain',
  },
  'privacy.transparentBalances': {
    blurb: 'what waits on your deposit addresses, before it is shielded.',
    on: 'zafu asks the nodes you picked, from your ip, when you tap a transparent line',
    off: 'nothing is asked; zafu asks you first, the next time you tap one',
  },
  'privacy.zcashTransparentEachBlock': {
    blurb: 'keeps the transparent balance current while zafu is open.',
    on: 'each new block, zafu asks your node about every transparent address, one at a time; the node sees them checked together, every block, from your ip',
    off: 'zafu asks only when you tap check now or open the transparent view or the shield step',
  },
  'privacy.verifySwapDestination': {
    blurb:
      'checks the destination chain for the swap transaction before marking a swap as arrived, for chains covered by zafu nym routing (zcash, base, penumbra, cosmos).',
    on: 'after the swap provider reports sent, zafu queries the destination chain for that transaction id. when send over nym is on, the lookup rides over nym; when nym is off, it goes direct under your existing network rules and the node sees your ip and the transaction you looked up',
    off: 'off by default; zafu never queries destination chains after a swap and reports only what the swap provider says',
    footer: 'off by default · covers zcash, base, penumbra, and cosmos',
  },
  'privacy.verifySwapDestinationDirect': {
    blurb:
      'checks the destination chain for swaps whose destination is not covered by zafu nym mixnet routing.',
    on: 'zafu may query a non-nym destination chain directly without nym mixnet protection, exposing your ip address and the destination transaction lookup to that chain rpc. requests still pass through zafu egress rules',
    off: 'off by default; zafu never queries non-nym destination chains directly and leaves those swaps marked unverified',
    footer: 'off by default · direct lookup without nym mixnet protection',
  },
  'privacy.explorerLinks': {
    blurb: 'what a transaction shows of its page on a public block explorer.',
    states: [
      { label: 'off', text: 'nothing explorer-related; the transaction id can still be copied' },
      { label: 'copy', text: 'a link to copy; zafu opens nothing, you choose where to paste it' },
      {
        label: 'open',
        text: 'a link that opens the explorer, which sees your ip and which transaction you looked up',
      },
    ],
    footer: 'off by default',
  },
  'privacy.zcashLinks': {
    blurb: 'lets zafu open zcash: payment links from other pages.',
    on: 'tapping a zcash: link opens it straight into send',
    off: 'the browser hands those links to your other zcash app',
  },
  'privacy.zafuLinks': {
    blurb:
      'lets zafu open zafu: links from other pages, like a swap, a card or a group invite, and their zafu.pro forms.',
    on: 'tapping a zafu: link opens the screen it fills, for you to review',
    off: 'those links stay with the page',
  },
  'privacy.zidIdentity': {
    blurb: 'the zid layer: signing in to sites, per-site identities, encrypted messaging.',
    on: 'sites can ask for a zid, approvals work, messages decrypt',
    off: 'the identity surface is hidden and those requests get "identity disabled" - your recovery phrase and funds are untouched',
    footer: 'you can turn this back on any time; the same zids come back',
  },
  'privacy.contactDiscovery': {
    blurb: 'finds which of your contacts also use zafu, without sharing your list.',
    on: 'while zafu is open, it leaves a sealed sign on the relay you choose',
    off: 'zafu never contacts the relay for this',
  },
  'privacy.contactDiscoveryRelay': {
    blurb: 'which relay carries the sealed presence signs for contact discovery.',
    footer:
      'leaving it blank uses the built-in default relay; either way, the relay never sees your contact list, only that a sealed sign was left',
  },
  'privacy.peopleRelay': {
    blurb: 'which relay carries your chats, groups and the cards you show.',
    footer:
      'every card you make names it, so the person who answers meets you there. the relay sees sealed boxes and when they come, never what is inside or who you are',
  },
  'privacy.zcashMe': {
    blurb: 'find people by their zcash.me name (opt-in; off by default).',
    states: [
      { label: 'off', text: 'nothing ever leaves the wallet for this' },
      {
        label: 'local directory',
        text: 'one bulk download of the whole directory; every lookup after that is a local read - zcash.me learns that you use the feature, not who you pay',
      },
      {
        label: 'live lookup',
        text: '/name is resolved on demand - zcash.me sees your ip and every name you look up',
      },
    ],
  },
  'privacy.sendOverNym': {
    blurb: 'sends your transactions, and lookups of them, through the nym mixnet.',
    on: 'your node sees each transaction arrive from a nym exit, not from you. sync stays direct',
    off: 'transactions go straight to your node, which sees where they come from',
    footer:
      "off unless you choose it · much slower, and sends fail more often · nym's directory sees that you use nym, not what you send · a send waits up to a minute for nym to connect",
  },
  'privacy.zcashMemoDecoys': {
    blurb: 'how zafu asks your node for the memos on your zcash transactions.',
    on: 'zafu adds 2 random decoy buckets for every real one it needs (and shuffles the order), so the node cannot tell which of the buckets it fetched are actually yours',
    off: 'zafu fetches only the real buckets - a third as many requests, at double the concurrency',
    footer:
      'either way zafu asks for a bucket of blocks, never one transaction by id - the node learns a range of blocks you were interested in, never which transaction inside it is yours',
  },
  'privacy.zcashInstantPending': {
    blurb: 'shows an incoming or outgoing zcash payment before it is mined.',
    on: 'while zafu is open, it asks your node for the whole mempool roughly every 10 seconds, so the node sees a wallet checking in on that cadence - it does not learn which pending payment is yours, since it hands back the whole mempool each time',
    off: 'zafu never asks about the mempool; a payment only appears once it is mined into a block',
  },
  'network.keepSyncingClosed': {
    blurb: 'lets penumbra keep reading new blocks after the last zafu window closes.',
    on: 'penumbra is caught up when you open zafu; its node sees zafu reading while closed',
    off: 'penumbra pauses with the last window and catches up when you open zafu',
  },
  'network.zcashNode': {
    blurb: 'which node zafu reads the zcash chain from, and asks for your memos.',
    footer:
      "when the node sends a proof, zafu checks its chain against zcash's proof of work and pauses balances if it does not hold. a node without one is trusted for the chain: it could hide or delay a payment, though it can never spend your funds. either way it learns your ip and roughly when you sync, never your keys",
  },
  'network.zcashServer': {
    blurb: 'what your node says it runs, and the full node behind it.',
    footer:
      'zidecar, lightwalletd and zaino all answer the same standard question about themselves. zafu shows that answer and, where it can, opens the exact code it was built from. the node writes this answer itself, so it describes the node but proves nothing - the chain check is what proves',
  },
  'network.zcashConnection': {
    blurb: 'how zafu reached your node on its last sync.',
    footer:
      "http/3 runs over quic, which encrypts every packet, including the connection details tcp leaves in the open. http/3 and http/2 both use tls with forward secrecy: a key stolen later cannot open today's traffic. the network still sees which server you talk to and your ip. rotko's nodes also turn off 0-rtt and session resumption, so your separate visits cannot be tied together through the connection",
  },
  'network.penumbraNode': {
    blurb: 'which node zafu reads the penumbra chain from.',
    footer:
      'any node you pick - preset or your own - learns your ip and roughly when you sync, never your keys',
  },
  'network.ownNode': {
    blurb: 'point zafu at a node address you choose, instead of one of the built-in presets.',
    footer:
      'whoever runs that node sees the same things a preset node would: your ip and roughly when you sync',
  },
  'network.ibcChains': {
    blurb: 'cosmos chains reachable over ibc from your penumbra balance.',
    footer: "zafu only contacts a chain's own node once you turn that chain on",
  },
  'network.ibcChainToggle': {
    blurb: 'turns this ibc chain on, so you can hold and move its asset.',
    on: 'zafu reads this chain from its own node, the one shown in its settings',
    off: 'zafu never contacts this chain',
  },
  'network.totalIn': {
    blurb: 'the unit the penumbra total on your home screen is shown in.',
    states: [
      { label: 'um', text: 'the native unit; no price lookup at all' },
      {
        label: 'usd',
        text: 'a fiat estimate from recent swap prices your own penumbra node already recorded - no separate external price service is asked',
      },
    ],
  },
  'network.zcashStartsFrom': {
    blurb: 'the block zafu starts scanning from for this wallet.',
    footer:
      "leaving it on auto scans recent blocks for you, which can miss an old wallet's early activity - set a date or block if you know roughly when it was first used",
  },
  'network.penumbraResync': {
    blurb:
      "forgets what zafu has found on penumbra and reads the chain again from your wallet's own start.",
    footer:
      "useful if penumbra's balance looks wrong or a payment you received is missing. this resyncs penumbra for every wallet on this computer; your keys and your funds are untouched.",
  },
  'network.zcashEnable': {
    blurb: 'turns the zcash network on or off in zafu.',
    on: 'zafu shows your zcash balance and syncs it from your chosen node',
    off: 'zcash is hidden everywhere in zafu; your keys are untouched and nothing is asked of any zcash node',
  },
  'network.zcash-testnetEnable': {
    blurb: 'zcash testnet, to try zafu and apps with coins that have no value.',
    on: "a seed wallet's zcash speaks testnet: its own addresses, balance and sync, from tzcash.rotko.net. mainnet waits, untouched",
    off: 'zcash is mainnet again and the testnet node is never contacted',
  },
  'network.penumbraEnable': {
    blurb: 'turns the penumbra network on or off in zafu.',
    on: 'zafu shows your penumbra balance and syncs it from your chosen node',
    off: 'penumbra is hidden everywhere in zafu; your keys are untouched and nothing is asked of any penumbra node',
  },
  'network.hyperliquidEnable': {
    blurb: 'hyperliquid, for usdc only: deposit, withdraw and send. no trading in zafu.',
    on: 'zafu shows your hyperliquid address and usdc, read from api.hyperliquid.xyz when you open it. the address and its balances are public',
    off: 'hyperliquid is hidden in zafu and api.hyperliquid.xyz is never contacted; your keys and funds are untouched',
  },
  'hyperliquid.custody': {
    blurb:
      "your hyperliquid balance, usdc and uzec alike, moves only with your own key. uzec is unit's token for zec: for each one, real zec is kept by unit's guardians, three operators who sign together.",
    footer:
      'so on hyperliquid your zec is a claim on unit, not a coin in your own wallet. it is yours alone again once you withdraw it to zcash, and private again once you shield it there.',
  },
  'appearance.theme': {
    blurb: 'the color scheme zafu draws itself in.',
    states: [
      { label: 'sumi', text: 'dark - warm ink on woven cloth' },
      { label: 'washi', text: 'light - ink on unbleached paper' },
    ],
  },
  'appearance.font': {
    blurb: 'the typeface used across zafu.',
    states: [
      { label: 'iosevka term', text: 'the built-in monospace face' },
      { label: 'system mono', text: "your device's own monospace font" },
    ],
  },
  'appearance.approvals': {
    blurb: "where a dapp's approval request (sign, connect, send) opens.",
    states: [
      {
        label: 'side panel or window',
        text: 'a side panel when the browser can open one, otherwise a small window',
      },
      { label: 'side panel only', text: 'always the side panel' },
      { label: 'a window', text: 'always a small separate window' },
    ],
  },
  'security.autoLock': {
    blurb: 'how long zafu stays unlocked with nothing happening before it locks itself.',
    states: [
      { label: 'off', text: 'zafu never locks itself on idle time' },
      {
        label: '1, 5, 15, 30 or 60 min',
        text: 'the shorter the time, the less of a window if you leave zafu open and walk away',
      },
    ],
    footer: '15 min by default',
  },
  'security.txSigning': {
    blurb: 'when zafu asks for your password to sign a transaction.',
    states: [
      { label: 'never', text: 'being unlocked is enough; no extra password step' },
      {
        label: 'after 15 min',
        text: 'the password is asked again if 15 minutes passed since you last typed it',
      },
      { label: 'every time', text: 'the password is asked every single time, no exceptions' },
    ],
  },
  'features.passkeys': {
    blurb:
      'zafu as a passkey for the sites you choose, made from your recovery phrase. every sign-in still takes a tap in zafu.',
    on: 'a site asking to make a passkey is offered zafu; sign-ins go to zafu only where it holds one',
    off: "no page reaches zafu's passkeys; the browser or your password manager answers. a site can still tell zafu is installed.",
  },
  'features.actAsKeplr': {
    blurb: 'answers cosmos sites that only know the window.keplr api, as if zafu were keplr.',
    on: 'those sites can connect to zafu; takes effect on the next page load',
    off: 'those sites see no wallet from zafu; a real keplr extension, if installed, is left untouched',
  },
  'features.experiments': {
    blurb:
      'what is built but not yet proven on real devices, with real counterparties or with real funds. each has its own switch.',
    on: 'it shows where it belongs; all are on by default in the beta build',
    off: 'it is off in the code too: no screen, link or page of it opens',
  },
  'sites.asks': {
    blurb: 'whether zafu offers this to sites at all. each site still asks for its own permission.',
    states: [
      { label: 'ask', text: 'the first site to ask brings one question, then it is on or off' },
      { label: 'on', text: 'sites go straight to their own permission request' },
      { label: 'off', text: 'zafu declines for every site, without asking' },
    ],
  },
} as const satisfies Record<string, Explain>;

/** a table key - a typo here fails tsc instead of silently dropping the "?" */
export type ExplainId = keyof typeof SETTINGS_EXPLAIN;

/** one id open at a time, so every row in a screen shares one sheet. the
 *  sheet's title is the row's own label (handed back by onExplain), not the
 *  lookup id - ids are for the table key, never UI copy. */
export const useExplain = () => {
  const [open, setOpen] = useState<{ id: ExplainId; label: string } | null>(null);
  const explain = open ? SETTINGS_EXPLAIN[open.id] : undefined;
  return {
    /** spread onto a Row - a no-op when the id has no explain copy */
    explainProps: (explainId: ExplainId) =>
      SETTINGS_EXPLAIN[explainId]
        ? { onExplain: (label: string) => setOpen({ id: explainId, label }) }
        : {},
    sheet: open && explain && (
      <ExplainSheet title={open.label} explain={explain} onOpenChange={() => setOpen(null)} />
    ),
  };
};

export const ExplainSheet = ({
  title,
  explain,
  onOpenChange,
}: {
  title: string;
  explain: Explain;
  onOpenChange: (open: boolean) => void;
}) => (
  <Sheet open title={title} onOpenChange={onOpenChange}>
    <p className='text-sm leading-relaxed text-fg'>{explain.blurb}</p>
    {(explain.on != null || explain.off != null) && (
      <div className='flex flex-col border border-surface-border-soft'>
        <div className='flex gap-2.5 px-3 py-2.5 text-xs leading-relaxed'>
          <span className='w-9 shrink-0 text-success'>on</span>
          <span className='text-fg-muted'>{explain.on}</span>
        </div>
        <div className='flex gap-2.5 border-t border-surface-border-soft px-3 py-2.5 text-xs leading-relaxed'>
          <span className='w-9 shrink-0 text-warn'>off</span>
          <span className='text-fg-muted'>{explain.off}</span>
        </div>
      </div>
    )}
    {explain.states && (
      <div className='flex flex-col border border-surface-border-soft'>
        {explain.states.map((s, i) => (
          <div
            key={s.label}
            className={
              i === 0
                ? 'flex flex-col gap-0.5 px-3 py-2.5 text-xs leading-relaxed'
                : 'flex flex-col gap-0.5 border-t border-surface-border-soft px-3 py-2.5 text-xs leading-relaxed'
            }
          >
            <span className='text-fg-high lowercase'>{s.label}</span>
            <span className='text-fg-muted'>{s.text}</span>
          </div>
        ))}
      </div>
    )}
    {explain.footer && <span className='text-[11px] text-fg-dim'>{explain.footer}</span>}
  </Sheet>
);
