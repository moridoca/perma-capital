# PERMA v2 — implementation of the ladder-as-pool design

*Branch `feature/ladder-as-pool`, based on commit `85a15d3`.*

## What changed

| Area | Before (85a15d3) | Now | Where |
|---|---|---|---|
| Ladder | 250 rungs, 0.2% steps to −50%, weights 40/30/20/10 | **46 rungs**: 40 core in 0.5% steps (−0.5% … −20%), 6 emergency in 5% steps (−25% … −50%); 80% of the cash on core, 20% on emergency rungs | `OrderBook` `LEVELS`, `_depth`, `_weight` |
| Re-offer | 100% of bought tokens offered 0.1% higher | **75%** offered one step higher (top rung: at the reference price); **25% retired** as treasury stock | `REOFFER_BPS`, `retiredTokens` |
| Reference price | NAV | **NAV minus an age gap**: 0.5% per month since the last mark, at most 5% | `ageBps`, `referencePrice` |
| Outflow limit | none | the fund's rungs pay out at most **25%** of their bid cash between two marks; a mark resets it | `MAX_OUT_BPS`, `onMark`, `outflowLeft` |
| Outside depositors | — | anyone deposits mUSDC on any rung; **filled before the fund**, pro rata between depositors; tokens claimable; withdrawal after one voting period's notice | `depositBid`, `requestWithdraw`, `withdrawBid`, `claimBidTokens`, `bidOf` |
| Issue price | NAV +0.2% | **max(NAV, market average) +0.2%**, never below NAV | `SubFund.issuePrice`, `OrderBook.emaPrice` |
| Issuance guards | approval forever, any size | max **10%** of eligible supply per vote, **20%** per year, lapses after **a quarter year**, off for **a day after each mark**, reset when the GP changes | `issuable`, `proposeIssuance`, `executeIssuance` |
| Direct mint | — | `SubFund.mint(usdcIn, minOut)` at the issue price; **switched off while the fund still offers cheaper tokens it bought back** | `mint` |
| Placement | — | GP opens a subscription window; one price at the close; pro rata if oversubscribed; refunds | `Placement.sol` (new) |
| Reserve refill | tokens counted at NAV; unlimited | **bid cash only**; at most **2% of net assets per voting period** | `topUpReserve` |
| Ladder earnings | skimmed above 5% | stay on the ladder up to **10%** of net assets | `sweepLadder`, `RESERVE_CAP_BPS` |
| Buyback | could pay above NAV | **price limit at NAV** | `OrderBook.buyUpTo`, `buyback` |
| Manager | holders could replace the GP by vote | **the GP cannot be replaced** (decision of 2 Dec 2026); he can move his role to a new wallet in two steps (propose, accept) | `proposeGPKey`, `acceptGPKey` |
| Uniswap | — | **`PermaLadderHook`**: a v4 pool with no liquidity of its own; every swap goes into the ladder | `contracts/hook/PermaLadderHook.sol` (new) |
| Deployment | `ComponentDeployer` created the book | `BookDeployer` split off (size limit) | `Deployers.sol` |

Not built (launch items): rights issue with pre-emption, vote snapshots for newly issued tokens, an outside-market TWAP anchor (reflexive when the ladder is the only market), bonded marks.

## Sizes (solc 0.8.28, optimizer 200 runs, as the repo compiles)

`OrderBook` 21,820 · `SubFund` 18,093 · `BookDeployer` 22,633 · `SubFundDeployer` 22,421 · `Placement` 3,862 · `PermaLadderHook` 7,127 (0.8.26, cancun) — all below 24,576.

## Verified (2 Dec 2026, Hardhat chain, cancun)

- `test/v2/perma2.test.js`: **12 of 12 pass** — ladder geometry, 75/25 re-offer, depositors first and pro rata, withdrawal notice, outflow cap and reset, age gap, issuance caps / mint / switch / cooldown / expiry, placement oversubscribed, refill limit, buyback at NAV, no removal functions left, two-step key change. An intermittent failure at one step of the outflow test was traced to ethers' gas estimate on Hardhat (the raw `eth_estimateGas` and the mined transaction both succeed); that step now sends a fixed gas limit, 15 of 15 runs pass.
- `test/v2/hook.test.js`: **10 of 10 pass** — real Uniswap v4-core `PoolManager` and `PoolSwapTest` router: hook address with the right permission bits, liquidity refused, a 500-token sale through Uniswap pays exactly the ladder price, a buy takes the re-offers, exact-output refused, a sale above the outflow limit refused whole, float untouched.
- Two bugs found and fixed by the tests: dust sold at −50% when the cap was nearly used up, and the starting market average read while seed cash was counted twice (would have made the first issue price 5% too high).

## Known consequences and gaps

- **No removal of the manager:** holders' remaining protections are the rules in code (NAV floor, caps, outflow limit, votes on issuance and surplus). `deployCapital` and `markInvestments` have no limits yet; with an irremovable manager these are the next fixes that matter (daily cap and queue for `deployCapital`, maximum step per mark). `GPVesting.forfeit` is no longer called, so unvested fee tokens can no longer be burned.

- **Demo clock:** with the 300-second demo year, a "month" is 25 s, so the reference price drops 0.5% every 25 s and hits −5% after about 4 minutes unless the GP marks. Deploy with a longer year for a calm demo, or mark during the demo.
- **Vault withdrawals in a sell-off:** once the 25% limit is used, a vault's withdrawal is paid partly in tokens (the vault already does this). The repo's `vault.test.js` expects full mUSDC; it passes up to that point once a mark is added after the big sale.
- **Old tests and the dashboard:** `book.test.js` and the book maths in `docs/app.js` are written for the 250-rung ladder; `ladder()` now returns `(ref, bids, tokens, cash, at, depositorCash)` without `asks`. Both need updating.
- **Hook float:** inside a swap the router has not paid yet, so the hook borrows the input from the PoolManager's balance. For the fund token the PoolManager holds nothing else, so the owner parks a float of fund tokens as the hook's claims. It is never spent; it caps the largest single sale. Partial fills are refused.

## Load into Remix

1. `contracts/perma`: compiler **0.8.28**, optimizer **on, 200 runs**. Deploy `MockUSDC` → `ComponentDeployer` → `SubFundDeployer(components)` → `UmbrellaFactory(usdc, subFundDeployer, year, voting)` → `createSubFund`. `Placement(fund)` separately.
2. `contracts/hook/PermaLadderHook.sol`: compiler **0.8.26+**, EVM **cancun**; Remix fetches `@uniswap/v4-core` imports itself. The hook's address must carry its permission bits — deploy through `HookDeployer` with a mined salt (see `test/v2/hook.test.js`), or test on a fork where a v4 PoolManager exists.

## Run the tests

```
cd test/v2
npm install
node compile-all.js && node perma2.test.js && node hook.test.js
```


## pool.test.js: no NAV anchor, a plain Uniswap v4 pool

`contracts/pool/FundPool.sol` holds the fund's liquidity in an ordinary Uniswap v4 pool (no hook):
pool creation at the sale price, the fund's concentrated seed, outside liquidity, a sell-off
without a floor, fees to the vault, approved new tokens offered just above the market,
buyback, and withdrawal only by the controller. Runs twice (`FLIP=1`), once with the fund token
as each of the pool's two currencies. Design: `design/UNISWAP-POOL.md`.
