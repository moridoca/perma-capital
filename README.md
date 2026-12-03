# Perma Capital

A tokenized permanent-capital fund as smart contracts: a private-equity umbrella with
separate sub-funds that are issued once and never wound up. University prototype.

**Live dashboard:** https://moridoca.github.io/perma-capital/

> Prototype on testnets (Arbitrum Sepolia). mUSDC is play money and the tokens have no value.
> Nothing here is an offer to invest. The contracts are not audited.

## The market: a plain Uniswap v4 pool

Decided 2 Dec 2026 (`design/UNISWAP-POOL.md`): each sub-fund's token trades against mUSDC in an
ordinary Uniswap v4 pool, fee 0.30%, no hook. The fund does not defend a price near NAV; it is one
liquidity provider among many. At the close of the sale it puts 5% of the sale cash and new tokens of
equal value into the pool (75% between $0.80 and $1.25, 25% as a backstop from $0.20 to $5.00) and has
no function to take them out. Anyone adds liquidity next to it, with the dashboard, the SDK or any
Uniswap tool. NAV stays a reported number: it moves no price.

What the code still enforces: new tokens only in the amount holders approved, offered as a range just
above the market and only while the market is at or above NAV; buybacks from the surplus pot (the fees
the fund's liquidity earns) only after a holder vote and only below NAV; dividends after a holder vote;
the management fee in tokens, locked for a year. The rules in full: `contracts/perma/README.md`.

## What is in this repository

| Path | Content |
|---|---|
| `contracts/perma/` | The fund contracts and their own README with the rules the code enforces |
| `contracts/pool/FundPool.sol` | The sub-fund's entry to its Uniswap v4 pool: seed, issuance ranges, buyback, fees, trades with a limit, liquidity for anyone |
| `design/UNISWAP-POOL.md` | The decision for the pool, the assumptions, the risks |
| `scripts/perma/demo.ts` | End-to-end demo for the Remix VM (about three minutes, several accounts); `test/demo.test.js` runs it headless |
| `scripts/perma/deploy_arbitrum_sepolia.ts` | Deployment to Arbitrum Sepolia through MetaMask, against Uniswap's PoolManager there; refuses any other chain |
| `test/` | Contract tests on a local Hardhat chain (cancun) with Uniswap's v4-core PoolManager (`npm test`); `npm run serve` starts a local chain for the dashboard and the SDK |
| `sdk/python/` | Python SDK after the Hyperliquid Python SDK: `Info`, `Exchange`, vaults, agent keys, batches and pipelining |
| `docs/` | The dashboard: one static page, no backend, no build step (served by GitHub Pages) |

## Deployments

**Arbitrum Sepolia (chain id 421614), the network the dashboard opens with.** Still holds the
order-book version of 22 Nov 2026 (addresses in `scripts/perma/arbitrum-sepolia-deployment.json`).
The dashboard of this version cannot read it and says so. The Uniswap version is deployed with
`scripts/perma/deploy_arbitrum_sepolia.ts` (see below); afterwards the new addresses go under
`arbitrum` in `docs/config.js`.

**Sepolia (chain id 11155111).** The first version with a constant-product pool, read under
`?net=sepolia`; it is not compatible with this dashboard either.

## The dashboard

It reads everything live from the contracts through public endpoints, so it works without a
wallet. With MetaMask it can send every transaction the contracts offer; each one is checked
against the contract first, and a refusal is shown with the contract's own reason.

| Section | What it shows |
|---|---|
| Trade | Price and NAV, candles from every trade in the pool (the PoolManager's Swap events, through any router), depth read by quoting the pool, the liquidity ranges in the pool, the trade tape, market and limit orders with a quote, your liquidity positions, balances, trade history, treasury. While a fund is still in its primary sale, the order column holds the sale |
| Funds | Every sub-fund. For the selected one: balance sheet, the rules the code enforces with their status right now and the buttons anyone can press (collect pool fees, harvest a sold-out issuance range, mint the fee), and what only the manager can do |
| Vaults | Leader-run vaults and the strategy builder |
| Reports | Statement of net assets, capital account since launch, investments and valuations, manager fee, your position, event log, contract addresses |
| Portfolio | Holdings, provide liquidity, fast trading |
| Govern | Holder votes on new tokens, buybacks and dividends, the valuations the GP has reported |

**Orders.** A pool has no resting orders. A market order fills now at the pool's price; a limit
order fills what the pool offers up to (buy) or down to (sell) the limit and returns the rest, like
an immediate-or-cancel order. To wait at a price, provide liquidity in a range: a range above the
price sells tokens as the price rises through it, one below buys as it falls, and both earn the
0.30% fee while the price is inside them. The quote shows when an order is larger than one side of
the pool: what the pool does not take comes back.

**Vaults.** Anyone can open a vault with at least 100 mUSDC of their own and trade it in the pools
of this umbrella, as with the user vaults on Hyperliquid. Others deposit and share the result. The
leader gets 10% of a depositor's profit, must own at least 5% of the vault, and can only trade:
buys stop at NAV +5% and sells at NAV −55% at the most. A withdrawal takes the depositor's fraction
of the cash and sells the same fraction of every position in the pool; what the pool does not take
is paid out as tokens.

**Strategy builder.** A vault's leader writes rules relative to NAV ("buy a quarter of the cash
while the pool is 3% below NAV", "sell everything once it is back within 0.5%"). At every check,
each rule whose price the pool has reached becomes an immediate trade with that price as its limit.
An agent key in the browser runs them while the tab is open; the same rules, exported as JSON, run
from the Python SDK. `test/strategy.test.js` checks that the dashboard and the SDK plan the same
trades.

**Fast trading.** Orders without a wallet pop-up, like an agent key on Hyperliquid
(`contracts/perma/TradingAccount.sol`): your funds sit in a trading account only your wallet owns;
a session key in the browser may trade for it in this umbrella's pools and primary sales, until its
expiry, up to a volume cap and only within prices around NAV that you set; it can send funds back
to you and nowhere else.

What the page does not pretend:

- **Depth is a quote, not an order list.** Each depth row is what buying or selling that many
  tokens would cost or bring right now. Liquidity positions opened with other Uniswap tools trade
  in the same pool but are not listed by name.
- **There are no company-level statements on-chain.** The contracts hold one number for the whole
  portfolio and a memo per transaction. Invested value is flagged as GP-reported wherever it appears.
- **Valuations cannot be disputed** in this version, and holders cannot replace the GP. NAV moves no
  price, so a wrong valuation no longer moves the market directly; it still sets when new tokens
  may be offered and up to what a buyback may pay.

## A run of the demo

`npm run demo` in `test/` runs `scripts/perma/demo.ts` on a local chain. One run (3 Dec 2026):

| Step | Result |
|---|---|
| Sale sells out (9,500,000 pBUY), anyone closes it | The pool opens at $1.00 with 475,000 mUSDC + 475,000 pBUY of fund liquidity |
| GP deploys 6,000,000 at cost | NAV stays $1.00 |
| Carol buys for 100,000 mUSDC | 96,954.72 pBUY, exactly the quote; pool $1.0574 |
| Alice provides 300,000 mUSDC between $0.85 and $0.98 | only cash, below the market |
| Bob sells 400,000 pBUY, no lower than $0.80 | pool $0.9174, NAV $1.0007, discount 8.3%; Alice's range bought 146,712 pBUY |
| Anyone collects the fund's pool fees | 300 mUSDC into the surplus pot |
| Holder votes: buyback of half the pot, dividend of the rest | bought in the pool below NAV and burned; dividend paid and collected |
| 500,000 new pBUY approved; offering refused while below NAV | after Carol buys up to NAV +5%, 200,000 are offered in a range $1.0555–$1.1207, bought through, harvested into the vault |
| GP marks the portfolio 6.0M → 7.5M | NAV $1.1546, the pool price stays $1.132 |
| Fee tranches, GP key change, exit proceeds of 9.0M | NAV $1.2578, pool $1.132 |

The numbers depend on the amounts chosen; they show the mechanics, not expected market behaviour.
Thin liquidity moves the price a lot: selling 90,000 pBUY into a pool seeded from a 1,000,000 sale
took the price from $1.25 to $0.53 in a dashboard test.

## Deploying the Uniswap version to Arbitrum Sepolia

1. Remix: compile every file in `contracts/perma` and `contracts/pool` (0.8.26, optimizer 200
   runs, EVM version cancun). Remix fetches the `@uniswap/v4-core` imports itself.
2. MetaMask on Arbitrum Sepolia (the dashboard offers to add it), with some ETH from a faucet or
   bridged at [bridge.arbitrum.io](https://bridge.arbitrum.io).
3. Run `scripts/perma/deploy_arbitrum_sepolia.ts` (9 confirmations). It checks that Uniswap's
   PoolManager (`0xFB3e0C6F74eB1a21CC1Da29aeC80D2Dfe6C9a317`, from Uniswap's v4 deployment list) has
   code there and stops on any other chain.
4. Enter the printed umbrella, mUSDC, trading accounts, vaults and deploy block under `arbitrum` in
   `docs/config.js`.

## Running it yourself

- **Local chain**: `cd test && npm install && npm run serve`, then serve `docs` over http and add
  the printed addresses as a network in `docs/config.js`; the Python SDK's tests run against the
  same chain (`sdk/python/README.md`).
- **Remix VM**: `scripts/perma/demo.ts`; how to compile is at the top of the file.
- **Dashboard**: serve the `docs` folder over http (for example `python3 -m http.server --directory docs`).
  MetaMask does not work on pages opened as files.

## Known limits

See `contracts/perma/README.md`. In short: the GP-reported investment value is a trust
assumption; nothing defends the market price, which can trade far below NAV for long; buybacks and
issuance happen in a public pool and can be traded against; the fund's concentrated liquidity loses
when the price trends; there is no whitelist and no identity check; nothing has been audited.
