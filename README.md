# Perma Capital

A tokenized permanent-capital fund as smart contracts: a private-equity umbrella with
separate sub-funds that are issued once and never wound up. University prototype.

**Live dashboard:** https://moridoca.github.io/perma-capital/

> Prototype on the Sepolia testnet. mUSDC is play money and the tokens have no value.
> Nothing here is an offer to invest. The contracts are not audited.

## What is in this repository

| Path | Content |
|---|---|
| `contracts/perma/` | The Solidity contracts and their own README with the rules the code enforces |
| `scripts/perma/demo.ts` | End-to-end demo for the Remix VM (about three minutes, several accounts) |
| `scripts/perma/deploy_sepolia.ts` | Deployment to Sepolia through MetaMask; refuses any other chain |
| `scripts/perma/sepolia-deployment.json` | All addresses of the live deployment |
| `scripts/perma/deploy_vaults.ts` | Adds the vault factory to an existing order-book deployment |
| `test/` | Contract tests on a local chain (`npm test`) |
| `sdk/python/` | Python SDK after the Hyperliquid Python SDK: `Info`, `Exchange`, vaults, agent keys, batches and pipelining for fast trading |
| `docs/` | The dashboard: one static page, no backend, no build step (served by GitHub Pages) |

## Live deployment (Arbitrum Sepolia, chain id 421614)

The ladder-as-pool contracts with the audit fixes of issue #1 (queued capital deployment with a
one-third holder veto, rolling limit on valuations), deployed 3 Dec 2026. Demo clock: one year =
3600 s, voting period 180 s. This is the network the dashboard opens with.

| Contract | Address |
|---|---|
| UmbrellaFactory | `0xba7af44966831cebc39317776d575228957d6fd8` |
| MockUSDC | `0x3AF9887aF2331958bE8513d145cffDA6dE942Cb6` |
| Perma Buyout (pBUY) – SubFund | `0x1ffc3bb1de6d41196cf3ba91c41f0343eb2ba7fb` |
| pBUY token | `0xba1d32cbec10d76e19d7dc0a9a15f47e4fbe62d9` |
| pBUY OrderBook (the ladder) | `0xa9acb5e1df6707d51328b98aeeeddb65655d0be0` |
| Perma Growth (pGRO) – SubFund, sale open | `0x9c1b6fee8f2474a4db4ebad5cafbaac05d7b17d5` |
| Perma Agriculture (pAGR) – SubFund, sale open | `0x429cb580bde97b81ef535f23151b0d34a94e6cdf` |
| TradingAccountFactory (fast trading) | `0x99e44ecd432b3b56c0208b00d72477625322eb5c` |
| VaultFactory (deposits lock 120 s) | `0x28392b632373dad181fc87e85790a7c327525224` |
| Uniswap v4 hook (pBUY/mUSDC pool routed into the ladder) | `0xe55E723fec5fcdD5DC19CA07a1E399d6a8262888` |

All addresses:
`scripts/perma/arbitrum-sepolia-deployment.json`; the deployment of 22 Nov 2026 (umbrella
`0x6a45Fd87609163Fe1BB19a5393ABf974D97ddC00`, with vaults) is recorded in
`scripts/perma/arbitrum-sepolia-deployment-2026-11-22.json`.

## Earlier deployment (Sepolia, chain id 11155111)

Still the first version with a constant-product pool instead of the order book. The
dashboard reads it under `?net=sepolia` and says so; trading there needs a redeployment
with `scripts/perma/deploy_sepolia.ts`.

| Contract | Address |
|---|---|
| UmbrellaFactory | `0x15690c82c8aabda3F5689157ebF637A4F5c8e672` |
| MockUSDC | `0x232dA8232534064007557E29A9186240c567B64D` |
| TradingAccountFactory (fast trading) | `0x8Da83E34460378F94f158C38697c7C93B75E51D4` |
| Perma Buyout (pBUY) | `0x078526Fd41949e907326378794EF47B56d145c47` |
| Perma Growth (pGRO) | `0x16F1De8877aB2A18eEFE1f49cf3bfDDFD0c469C6` |
| Perma Agriculture (pAGR) | `0x6D3494e3ab8B6819A6322d4a05D5c66F08cA12BD` |

Demo clock: one "year" is 3,600 seconds (the ladder's reference price slides 0.5% below NAV per 5-minute "month" without a new mark, at most 5%), a holder vote stays open for 180 seconds.
Token, order book and vesting addresses are in `scripts/perma/sepolia-deployment.json`.

## The dashboard

It reads everything live from the contracts through public Sepolia endpoints, so it works
without a wallet. With MetaMask on Sepolia it can also send every transaction the contracts
offer; each one is checked against the contract first, and a refusal is shown with the
contract's own reason (for example "Fund: discount below trigger").

The interface follows the PERMA Testnet design: a terminal-style top bar with a fund
selector, five sections, and a tab bar on phones.

| Section | What it shows |
|---|---|
| Trade | The trading terminal of the selected fund: price and NAV, candles from on-chain trades, the order book, the trade tape, market and limit orders with a quote, open orders, balances, trade history, treasury. While a fund is still in its primary sale, the order column holds the sale and the chart shows its progress |
| Funds | Every sub-fund under the umbrella. For the selected one: balance sheet, the rules the code enforces with their status right now, and what only the manager can do |
| Reports | A fund report built from chain data: statement of net assets, capital account since launch, investments and valuations, manager fee, your position, event log, contract addresses |
| Portfolio | The connected wallet: account value, holdings across all funds at market and at NAV, test mUSDC |
| Govern | Votes to replace a manager, the valuations the GP has reported, the manager of each fund |

**Vaults.** Anyone can open a vault, put in at least 100 mUSDC of their own and trade it
by any strategy in the order books of this umbrella, as with the user vaults on
Hyperliquid. Others deposit and share the result. The leader gets 10% of a depositor's
profit, must own at least 5% of the vault, and can only trade. Deposits and withdrawals
are in mUSDC: a withdrawal takes the depositor's fraction of the cash and sells the same
fraction of every position at market. Shares are a token. Vaults are
separate from the funds' own bid ladders. Rules and limits: `contracts/perma/README.md`.
The tab shows a note until a `VaultFactory` address is entered in `docs/config.js`.

**Strategy builder.** A vault's leader describes what the vault should quote as rules relative to NAV
("buy 25% of the cash at NAV −3%", "offer the whole position at NAV −0.5%", "only while the market is 5%
below NAV"), starting from a template (discount buyer, market maker, grid, dip only). Preview shows the
orders the rules give right now. An agent key in the browser runs them while the tab is open; the same
rules, exported as JSON, run from the Python SDK without a browser. Nothing of this is on-chain: the
contract still only enforces the vault's limits, and no deployment was needed.

**Fast trading.** Orders without a wallet pop-up, like an agent key on Hyperliquid, built so
that it would also hold for real money (`contracts/perma/TradingAccount.sol`):

- Your funds sit in a **trading account**, a contract that only your wallet owns. One
  MetaMask confirmation creates it and starts a session.
- A **session key** created in the browser signs orders for that account. It can only buy
  and sell in this umbrella's order books (market and limit orders) and primary sales, only until its expiry (at most 30
  days), only up to a volume cap, and only at prices the owner allows around NAV (default:
  buy at most 10% above NAV, sell at least 20% below NAV; market orders are checked after
  the trade, limit orders by their limit price).
- It can send funds back to the owner and nowhere else. It never holds funds itself,
  only a little gas, which comes along in the same confirmation.
- The owner can end a session at any time; each new session gets a new key.
- A stolen key can therefore cause at most bad trades within these limits until the
  session ends. It cannot withdraw.

GP actions and governance still go through MetaMask. The contract is a prototype and not audited.

What the page does not pretend:

- **The book has no matching engine.** A taker names the resting orders it trades against,
  best price first, and the contract takes the better of order and ladder rung at every
  step. The dashboard does this for you. A resting order is only filled when someone takes
  it, so after a NAV change a holder's order can sit on the wrong side of the ladder until
  a taker picks it up.
- **There are no company-level statements on-chain.** The contracts hold one number for the
  whole portfolio and a memo per transaction, so the report shows exactly that. Invested
  value is flagged as GP-reported wherever it appears.
- **Valuations cannot be disputed** in this version, and holders cannot replace the GP. What
  limits a wrong valuation is the code: the fund's bids pay out at most 25% of their cash
  between two marks, the reference price slides below NAV as a mark gets old, and new tokens
  are never issued below NAV.

The page suggests a tip of 0.05 gwei to the wallet. Sepolia's base fee is close to zero, so
the tip is the whole price, and MetaMask's default of 1.5 gwei costs 30 times as much.
Fonts and the stylesheet are served from this repository (fonts under the SIL Open Font
License, see `docs/vendor/fonts`), so the page makes no third-party request except to the
Sepolia endpoints.

## A live walkthrough with one wallet

The numbers are from a run of exactly these steps on a local chain.

| Step | Where | Result |
|---|---|---|
| 1 | Portfolio: get test mUSDC, 2,000,000 | Wallet funded |
| 2 | Trade: primary sale, 1,000,000 | 1,000,000 pBUY at $1.00 |
| 3 | Trade: close the sale, open the market (GP) | 50,000 mUSDC (5% of the sale) become fund-owned liquidity: 46 bids below NAV, 40 core rungs in 0.5% steps to −20% (1,000 mUSDC each, 80%) and 6 emergency rungs to −50% (1,666.67 each, 20%). Nothing is on offer yet, so the market price is the top bid, $0.9950. The fund may pay out 12,500 mUSDC (25%) before the next mark |
| 4 | Funds, Manager: deploy capital, 600,000 | NAV stays $1.00; vault cash 350,000 |
| 5 | Trade: buy for 5,000 mUSDC | "Nothing on offer": no holder sells, and new tokens need a holder vote. The GP proposes an amount under Funds, Manager; the GP cannot vote, so approving it takes a second wallet that holds tokens (Govern) |
| 6 | Trade: Limit, sell 10,000 at 1.0010 | Rests in the book below the issue price, marked "you"; listed under Open orders |
| 7 | Trade: Market, sell 25,000 | The ladder takes 12,941.81 over 13 rungs at an average of $0.9652, then the fund's outflow limit of 12,500 mUSDC is used up and the rest stays with the seller. Of the tokens bought, 9,706.36 are offered again one rung higher and 3,235.45 kept. Market $0.9379, NAV $1.0005, discount 6.3%. The 8.75 mUSDC fee is in the surplus pot. Anyone can add cash to a rung under Portfolio → Provide liquidity; it buys before the fund |
| 8 | Funds, Manager: propose a buyback or a dividend | The GP can ask for at most what is in the surplus pot. Like new tokens, it needs a yes from more than 50% of eligible supply, so a second wallet that holds tokens (Govern). After approval the GP buys back (only below NAV) or pays the dividend; holders collect it under Govern |
| 9 | Funds, Manager: revalue the portfolio, 750,000 | NAV $1.1524, market $1.0804. Every rung moves with it (top bid $1.1467, lowest bid $0.5762) and the outflow limit starts again (9,375 mUSDC). The limit order at $1.0010 keeps its price and is now the cheapest offer in the book |
| 10 | Funds, Rules, after one demo year: mint the fee tranche | 2% of supply in new tokens, locked in vesting |

### Variant: sell out the whole sale first

Here the market only opens once all 9,500,000 tokens are sold, and then anyone (not just
the GP) can close the sale. Numbers from a local run with one non-GP wallet:

| Step | Where | Result |
|---|---|---|
| 1 | Portfolio: get test mUSDC, 9,500,000 | Wallet funded |
| 2 | Trade: primary sale, 9,500,000 | Sale sold out; the close button opens for every wallet |
| 3 | Trade: close the sale, open the market | 475,000 mUSDC become fund-owned liquidity (9,500 on each of the 40 core rungs, 15,833.33 on each of the 6 emergency rungs); vault cash 9,025,000; NAV $1.00, market $0.9950 (top bid); outflow limit 118,750 mUSDC |
| 4 | Trade: sell 250,000 | The book takes 122,947.19 at an average of $0.9652 until the outflow limit is used up. Market $0.9379, NAV $1.0005, discount 6.3%. Surplus pot: 83.13 mUSDC of fees |

The ladder is deeper here: 9,500 mUSDC on each core rung instead of 1,000, so it takes a
larger sale to move the price. A buyback is no longer a rule anyone can trigger: it is paid
from the surplus pot, proposed by the GP and approved by holders.

The contract does not force a sell-out: the GP can still close early once anything is
sold. Enforcing it would mean changing `closeSale` and deploying again.

The wallet that deployed the contracts is the GP of all three sub-funds. The GP cannot vote
on his own proposals, so the holder votes need a second wallet that holds tokens.

## Second network: Arbitrum Sepolia

Same contracts on Arbitrum's testnet, where a block comes every ~0.3 s instead of every
12 s on Sepolia. The chip next to the logo switches between the two deployments
(`?net=arbitrum`, the default, and `?net=sepolia`); the log shows
how long each transaction took.

1. MetaMask: the dashboard offers to add Arbitrum Sepolia (chain id 421614) when you press
   "Switch network" on `?net=arbitrum`.
2. Get ETH on Arbitrum Sepolia from a faucet, or bridge SepoliaETH at
   [bridge.arbitrum.io](https://bridge.arbitrum.io).
3. Remix: compile as before, MetaMask on Arbitrum Sepolia, run
   `scripts/perma/deploy_arbitrum_sepolia.ts` (9 confirmations). The script stops on any
   other chain.
4. Enter the printed umbrella, mUSDC and deploy block under `arbitrum` in `docs/config.js`.

Redeployed on 22 Nov 2026 with the order book, the surplus pot and the vaults (block 331,747,291).
All addresses: `scripts/perma/arbitrum-sepolia-deployment.json`. The whole deployment
(9 transactions) cost about 0.0008 ETH.

## Running it yourself

- **Remix VM**: follow `contracts/perma/README.md`, then run `scripts/perma/demo.ts`.
- **Sepolia**: empty the four `EXISTING` addresses in `scripts/perma/deploy_sepolia.ts`, run it
  in Remix with MetaMask on Sepolia, then put the new umbrella, mUSDC and block number into
  `docs/config.js`.
- **Dashboard locally**: serve the `docs` folder over http (for example
  `python3 -m http.server --directory docs`). MetaMask does not work on pages opened as files.

Contract code is expensive on Sepolia: the full deployment used roughly 150 million gas,
about 1,560 gas per byte of contract code.

## Known limits

See `contracts/perma/README.md`. In short: the GP-reported investment value is a trust
assumption, a buyback can be front-run, there is no whitelist and no
identity check, and nothing has been audited.
