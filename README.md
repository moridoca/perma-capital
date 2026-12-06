# Perma Capital

A tokenized permanent-capital fund as smart contracts: a private-equity umbrella with
separate sub-funds that are issued once and never wound up. University prototype.

**Live dashboard:** https://moridoca.github.io/perma-capital/

> Prototype on testnets. mUSDC is play money and the tokens have no value.
> Nothing here is an offer to invest. The contracts are not audited.

**This branch (`feature/uniswap-pool`, PR #11): the market is a Uniswap v4 pool.** Decision of
2 Dec 2026: no NAV anchor, no order book. At the close of the sale each sub-fund creates a plain
Uniswap v4 pool (fund token / mUSDC, 0.30% fee, no hook) and puts its liquidity in it; anyone can add
liquidity next to it; vaults, trading accounts, the dashboard and the SDK trade in that pool. The order
book, the 46-rung ladder, the ladder hook and the placement contract are gone. Design and risks:
`design/UNISWAP-POOL.md`. The live testnet deployments below still run the order-book version (PR #9)
until they are redeployed with `scripts/perma/deploy_arbitrum_sepolia.ts`.

## What is in this repository

| Path | Content |
|---|---|
| `contracts/perma/` | The Solidity contracts and their own README with the rules the code enforces |
| `scripts/perma/demo.ts` | End-to-end demo for the Remix VM (about three minutes, several accounts) |
| `scripts/perma/deploy_sepolia.ts` | Deployment to Sepolia through MetaMask; refuses any other chain |
| `scripts/perma/sepolia-deployment.json` | All addresses of the live deployment |
| `contracts/pool/` | `FundPool.sol`: the fund's liquidity in its Uniswap v4 pool, plus a small router, quoter and liquidity entry for everyone; `LocalPoolManager.sol` for the Remix VM |
| `scripts/perma/deploy_vaults.ts` | Adds the vault factory to an existing deployment |
| `test/` | Contract tests on Hardhat (cancun) with Uniswap v4-core (`npm test`); `npm run serve` starts a local chain with everything deployed |
| `sdk/python/` | Python SDK after the Hyperliquid Python SDK: `Info`, `Exchange`, vaults, agent keys, batches and pipelining for fast trading |
| `docs/` | The dashboard: one static page, no backend, no build step (served by GitHub Pages) |

## Live deployment (Arbitrum Sepolia, chain id 421614)

The Uniswap v4 version (each sub-fund's market is a pool in Uniswap's PoolManager) with the security-audit fixes of
issue #1 (queued capital deployment with a one-third veto, mark limit) the management fee without an end date and no dividends,
deployed 6 Dec 2026 (earlier funds stay on chain: those of 3 Dec 2026, whose fee stops after 10 tranches, and those of 6 Dec 2026 with dividends). Demo clock: one year = 1 hour,
one voting period = 3 minutes. The dashboard opens with this network.

| Contract | Address |
|---|---|
| UmbrellaFactory | `0x36d96A1830D3d68D6d58A34c5b64Ded518bb0fAc` |
| MockUSDC | `0xfE73526704Be07812131eeC152548b0F47e46841` |
| TradingAccountFactory (fast trading) | `0x8C7b02E7F7d9F9540eD90aBa70B5cDFd65729FF5` |
| VaultFactory | `0xc296edF6eD836C9D76Df9d51BdA6449Ddef5775a` |
| ReportRegistry | `0x3a26278e43dE52C124Ad4a15B991054a1C9Bb3f1` |
| Perma Buyout (pBUY) | `0x4E24d03e511969BFaE9C21de2ca5460f8290816c` |
| Perma Growth (pGRO) | `0x7DAaa3Bf236065eA3C219Bf33c1a1Cb03559DF62` |
| Perma Agriculture (pAGR) | `0x577ab22E6d8C5bcafb9382Adb2676BC82232665e` |

All addresses: `scripts/perma/arbitrum-sepolia-deployment.json`; earlier funds: `scripts/perma/arbitrum-sepolia-deployment-2026-12-06-dividends.json` and `scripts/perma/arbitrum-sepolia-deployment-2026-12-03-feecap.json`; the earlier order-book deployment (22 Nov 2026): `scripts/perma/arbitrum-sepolia-deployment-2026-11-22-orderbook.json`.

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

Demo clock: one "year" is 3,600 seconds, a holder vote stays open for 180 seconds.
Token and vesting addresses are in `scripts/perma/sepolia-deployment.json`.

## The dashboard

It reads everything live from the contracts through public Sepolia endpoints, so it works
without a wallet. With MetaMask on Sepolia it can also send every transaction the contracts
offer; each one is checked against the contract first, and a refusal is shown with the
contract's own reason (for example "Fund: discount below trigger").

The interface follows the PERMA Testnet design: a terminal-style top bar with a fund
selector, five sections, and a tab bar on phones.

| Section | What it shows |
|---|---|
| Trade | The trading terminal of the selected fund: pool price and NAV, candles from on-chain trades, the pool's depth (read by quoting the pool at several sizes), the trade tape, market and limit orders with a live quote, your liquidity positions, balances, trade history, treasury. While a fund is still in its primary sale, the order column holds the sale and the chart shows its progress |
| Funds | Every sub-fund under the umbrella. For the selected one: balance sheet, the rules the code enforces with their status right now, and what only the manager can do |
| Reports | A fund report: statement of net assets, capital account since launch, surplus pot, the fund in its pool, investments and valuations, manager fee, your position, event log, contract addresses, all from chain data. Plus **portfolio companies**: P&L, balance sheet, valuation per company from the GP's off-chain report file, checked against the hash recorded in `ReportRegistry` and reconciled with the on-chain invested value (`docs/reports/README.md`) |
| Portfolio | The connected wallet: account value, holdings across all funds at market and at NAV, test mUSDC |
| Govern | Votes to replace a manager, the valuations the GP has reported, the manager of each fund |

**Vaults.** Anyone can open a vault, put in at least 100 mUSDC of their own and trade it
by any strategy in the Uniswap pools of this umbrella's funds (trading, and providing liquidity in price ranges like a
Uniswap LP manager, earning the pool fee), as with the user vaults on
Hyperliquid. Others deposit and share the result. The leader gets 10% of a depositor's
profit, must own at least 5% of the vault, and can only trade. Deposits and withdrawals
are in mUSDC: a withdrawal takes the depositor's fraction of the cash and sells the same
fraction of every position in the pool (down to NAV −55%; the rest comes as tokens). Shares are a token.
Vaults are separate from the funds' own liquidity. Rules and limits: `contracts/perma/README.md`.
The tab shows a note until a `VaultFactory` address is entered in `docs/config.js`.

**Strategy builder.** A vault's leader describes when the vault should trade as rules relative to NAV
("buy with 25% of the cash once the pool is 3% below NAV", "sell the whole position once it is within 0.5%",
"only while the market is 5% below NAV"), starting from a template (discount buyer, NAV anchor, grid, dip
only). A pool keeps no resting orders: at every check each rule whose price the pool has reached trades at
once, with that price as its limit. Preview shows the trades the rules give right now. An agent key in the browser runs them while the tab is open; the same
rules, exported as JSON, run from the Python SDK without a browser. Nothing of this is on-chain: the
contract still only enforces the vault's limits, and no deployment was needed.

**Fast trading.** Orders without a wallet pop-up, like an agent key on Hyperliquid, built so
that it would also hold for real money (`contracts/perma/TradingAccount.sol`):

- Your funds sit in a **trading account**, a contract that only your wallet owns. One
  MetaMask confirmation creates it and starts a session.
- A **session key** created in the browser signs orders for that account. It can only buy
  and sell in this umbrella's pools and primary sales, only until its expiry (at most 30
  days), only up to a volume cap, and only at prices the owner allows around NAV (default:
  buy at most 10% above NAV, sell at least 20% below NAV). The limit is the pool's own stop
  price, so no single fill is outside it.
- It can send funds back to the owner and nowhere else. It never holds funds itself,
  only a little gas, which comes along in the same confirmation.
- The owner can end a session at any time; each new session gets a new key.
- A stolen key can therefore cause at most bad trades within these limits until the
  session ends. It cannot withdraw.

GP actions and governance still go through MetaMask. The contract is a prototype and not audited.

What the page does not pretend:

- **There is no NAV anchor and no resting order.** The pool price is whatever buyers and
  sellers make it; NAV is a reported number next to it. A limit order fills now as far as
  the pool goes before the limit, and the rest comes back. To wait at a price, provide
  liquidity in a range (Portfolio → Provide liquidity).
- **Company financials are not on-chain.** The contracts hold one number for the whole
  portfolio and a memo per transaction. Company figures come from the GP's report files; the
  chain proves only which file was published and when, so the page shows them as GP-reported,
  with the hash check and a reconciliation against the on-chain invested value.
- **Valuations cannot be disputed** in this version, and holders cannot replace the GP. A
  valuation moves no price. What it does decide: new tokens can only be offered while the
  pool is at or above NAV, and a buyback only runs while the pool is below NAV and pays at
  most NAV per token on average.

The page suggests a tip of 0.05 gwei to the wallet. Sepolia's base fee is close to zero, so
the tip is the whole price, and MetaMask's default of 1.5 gwei costs 30 times as much.
Fonts and the stylesheet are served from this repository (fonts under the SIL Open Font
License, see `docs/vendor/fonts`), so the page makes no third-party request except to the
Sepolia endpoints.

## The life of a sub-fund on its pool

Numbers from `scripts/perma/demo.ts` (Remix VM), run on Hardhat on 3 Dec 2026:

| Step | Result |
|---|---|
| Sale | Alice 6,000,000 and Bob 3,500,000 pBUY at $1.00: sold out, anyone may close |
| Close | A Uniswap v4 pool opens at $1.00. The fund puts in 475,000 mUSDC (5% of the sale) and 475,000 new pBUY: 75% between $0.80 and $1.25, 25% from $0.20 to $5.00. NAV $1.00, net assets 9,500,000 |
| Buy | Carol pays 100,000 mUSDC and gets 96,954.72 pBUY, exactly the quote; pool $1.0574, NAV $1.0003 (the fund sold its own tokens above $1) |
| Liquidity | Carol adds 200,000 mUSDC between $0.85 and $0.98; nobody else can remove it |
| Sell-off | Bob sells down to $0.90 at most: 414,497.98 pBUY for 398,698.78 mUSDC, the rest stays with him. Pool $0.90, NAV $1.001, discount 10.1%: nothing defends the price |
| Fees | Anyone collects the fees of the fund's ranges: 300 mUSDC into the surplus pot |
| Buyback | After a holder vote, a third of the pot buys in the pool below NAV and burns the tokens |
| No dividend | A dividend proposal is refused: the pot only pays for buybacks, everything else stays in the fund |
| New tokens | Holders approve 500,000; offering is refused while the pool is below NAV. Carol buys up to NAV +1%, the GP offers 100,000 in a 6% range above the price; bought through and collected: the mUSDC goes into the vault, NAV $1.0006 |
| Revaluation | Portfolio 6.0M → 7.5M: NAV $1.1559, the pool stays at $1.0555, a discount of 8.7% until buyers act |
| Fee, key, exit | a 2% fee tranche to the GP wallet; the GP moves his role to a new wallet; exit proceeds of 9.0M stay in the fund: NAV $1.2615 |

The wallet that deploys the contracts is the GP of all sub-funds. The GP cannot vote on his
own proposals, so holder votes need a second wallet that holds tokens.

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

Redeployed on 22 Nov 2026 with the order book, the surplus pot and the vaults (block 331,747,291). The
Uniswap v4 version of this branch needs a new run of the script: it builds on Uniswap's PoolManager on
Arbitrum Sepolia (`0xFB3e0C6F74eB1a21CC1Da29aeC80D2Dfe6C9a317`) and needs solc 0.8.26+ with EVM version cancun.
All addresses: `scripts/perma/arbitrum-sepolia-deployment.json`; earlier funds: `scripts/perma/arbitrum-sepolia-deployment-2026-12-06-dividends.json` and `scripts/perma/arbitrum-sepolia-deployment-2026-12-03-feecap.json`; the earlier order-book deployment (22 Nov 2026): `scripts/perma/arbitrum-sepolia-deployment-2026-11-22-orderbook.json`. The whole deployment
(9 transactions) cost about 0.0008 ETH.

## Running it yourself

- **Remix VM**: compile `contracts/perma` and `contracts/pool` (solc 0.8.26+, cancun, optimizer 200), then run `scripts/perma/demo.ts`.
- **Local chain**: `cd test && npm install && npm run serve`, then open the dashboard with `?net=local`
  (`python3 -m http.server --directory docs`) or run the SDK tests (`sdk/python/README.md`).
- **Sepolia**: empty the four `EXISTING` addresses in `scripts/perma/deploy_sepolia.ts`, run it
  in Remix with MetaMask on Sepolia, then put the new umbrella, mUSDC and block number into
  `docs/config.js`.
- **Dashboard locally**: serve the `docs` folder over http (for example
  `python3 -m http.server --directory docs`). MetaMask does not work on pages opened as files.

Contract code is expensive on Sepolia: the full deployment used roughly 150 million gas,
about 1,560 gas per byte of contract code.

## Known limits

See `contracts/perma/README.md`. In short: the GP-reported investment value is a trust
assumption, the pool can trade far from NAV in either direction, a buyback can be front-run, there is no whitelist and no
identity check, and nothing has been audited.
