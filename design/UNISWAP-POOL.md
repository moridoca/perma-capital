# PERMA without a NAV anchor: the market as a Uniswap v4 pool

> **Update 3 Dec 2026:** the surplus pot, the buyback and the dividend were removed. Pool fees first top the fund's liquidity up to 10% of net assets, the rest stays as fund cash; the GP uses fund cash for an investment (deployCapital) or more liquidity (addLiquidity). At every valuation the fund's liquidity is recentered (tokens only from max(pool, NAV), bids only from min(pool, NAV)). The rows below on buybacks and the surplus describe the earlier version.

Status: decided 2 Dec 2026 (no NAV anchor, liquidity "like v4"). Built on 2-3 Dec 2026 in PR #11
(`feature/uniswap-pool`): the pool is the only market. SubFund runs through FundPool; the order book,
the ladder, the ladder hook and the placement contract are removed; vaults, trading accounts, dashboard,
SDK, deploy scripts and the Remix demo use the pool. Follow-up decision of 2 Dec: drop the order book
("isn't the pool also a ladder").

## Decision

The fund no longer defends a price near NAV. The market for each sub-fund token is an
ordinary Uniswap v4 pool, token against mUSDC, without a hook. The fund is one liquidity
provider among many; anyone adds liquidity with any Uniswap tool, and routers and
aggregators find the pool on their own.

NAV stays as a reported number (valuation reports, the GP's fee basis, information for
holders). It no longer moves any price.

## Assumptions taken where nothing was decided yet

| Question | Assumption | Why |
|---|---|---|
| Starting liquidity | At the close of the sale the fund puts part of the sale cash plus new tokens of equal value into a concentrated range around the sale price (prototype: 50,000 + 50,000 between $0.80 and $1.25) | "like v4": concentrated liquidity where trading happens |
| New tokens | Holders still approve the amount. The tokens are offered as a single-sided range just above the market and are sold only as buyers lift the price through it; the mUSDC goes to the vault | Never below the market price of the moment, no price for anyone to set |
| Buyback | Holders approve an amount from the surplus pot; the fund buys in the pool and burns; only while the pool is below NAV, at most NAV on average | Kept from the order-book rules: a buyback never lowers NAV per token |
| Order book | Removed (decision of 2 Dec, second message). Limit orders become immediate-or-cancel trades with a stop price; waiting at a price is a liquidity range | A concentrated range is a ladder of its own |
| Timing | New branch; the presentation demo stays on the ladder (#9) | The live testnet still runs #9 until it is redeployed |

## What FundPool does

| Function | Who | Effect |
|---|---|---|
| createPool(fee, tickSpacing, price) | controller | Creates the token/mUSDC pool at the sale price, no hook |
| seed(usdc, tokens, low, high) | controller | The fund's liquidity in a range; what the ratio does not need goes back |
| issue(tokens, gap, width) | controller, after a holder vote | Approved new tokens as a range just above the market |
| harvest(position) | controller | An issuance range out: mUSDC to the vault, unsold tokens back |
| buyback(usdc, minOut) | controller, after a holder vote | Buys in the pool, tokens to the fund to burn |
| withdraw(position, liquidity) | controller | Fund liquidity out. SubFund never calls it: the fund's liquidity is permanent |
| collectFees() | controller (anyone through SubFund.collectFees) | Fees of the fund's positions: mUSDC into the surplus pot, fee tokens burned |
| swap(buying, amountIn, minOut, limitPrice, to) | anyone | Exact-input trade; stops at the limit price, unused input goes back |
| quote(buying, amountIn) | anyone (eth_call) | What swap pays now, fee included |
| provide / collect / remove | anyone | Liquidity next to the fund's, owned by the provider, no notice period |
| holdings, positionInfo, issueSold, price | readers | What the fund holds in the pool at today's price; ranges; whether an issuance range is sold out |

The controller is the sub-fund. The GP can only trigger what holders approved (issuance,
buyback) and nothing that takes the fund's liquidity out.

## What the wiring added (3 Dec 2026)

| Change | Why |
|---|---|
| Seed split: 75% in $0.80-$1.25, 25% from $0.20 to $5.00 | With the core range only, a sale of 12% of supply emptied it and the price fell to the minimum tick ($0) |
| New tokens only while the pool is at or above NAV | In a test the GP could offer new tokens at $0.39 with NAV at $1.01, and NAV per token fell 4%: the mirror image of the buyback rule |
| Swap with a limit price, unused input refunded | A trade that ran out of liquidity left the rest of its input in FundPool; a stop price also replaces limit orders |
| Price maths that cannot overflow at any tick | After the pool was bought through its last range the price read overflowed and blocked the fund's NAV |
| Liquidity for anyone through FundPool | "Liquidity pool addable by everyone" without a separate position manager; any Uniswap tool still works too |
| Fixed gas for swaps in scripts, +50% in dashboard and SDK | Nodes estimate PoolManager -> FundPool -> token transfer too low (63/64 rule); a mined swap then runs out of gas inside the token transfer |

## Prototype results (test/pool.test.js, both token orders)

All with a 0.30% pool fee, the fund's 50,000 + 50,000 between $0.80 and $1.25, and Alice's
own position next to it.

| Step | Result |
|---|---|
| Sale of 30,000 tokens | price $1.0000 -> $0.9018 (-9.8%); nothing stops it but the liquidity |
| Purchase for 25,000 mUSDC | price back to $0.9877; the fund's positions earned 61.70 mUSDC in fees |
| 10,000 approved new tokens, range just above $0.9877 | all sold at $1.0212 on average; 10,212.26 mUSDC to the vault |
| Buyback with 5,000 mUSDC | 4,184.28 tokens bought ($1.1797 -> $1.2031) |
| Half the seed out (vote) | 47,624.46 mUSDC and 4,504.99 tokens back to the fund |

These numbers come from one test run and depend on the amounts chosen; they show the
mechanics, not expected market behaviour.

## What is given up, and the risks

- No NAV defence. Vehicles that never pay investors out and hold assets that are hard to
  value have traded far below their asset value for long periods: UK investment trusts at
  16.9% on average on 31 October 2023, Grayscale's bitcoin trust near 50% in December 2022.
  PERMA without an anchor has the same structure. [reported, see the sources of the
  discussion of 2 Dec]
- The fund's liquidity loses when the price trends: a concentrated position ends up holding
  more of whichever side is falling. With 0.30% fees that is partly paid back.
- Thin liquidity means large swings on small trades. How deep the fund seeds is now the
  main lever, together with outside providers.
- Buybacks and issuance happen in a public pool and can be traded against (a buyback is
  visible before it lands). minTokensOut limits the damage; splitting large buybacks helps.
- Holders cannot replace the GP (2 Dec). The controller must therefore be the holder vote,
  not the GP, before real money is involved.

## Tests (3 Dec 2026, Hardhat, cancun, Uniswap v4-core 1.0.2)

| Test | Checks |
|---|---|
| test/pool.test.js (both token orders) | 8 + 8: FundPool alone |
| test/fund.test.js | 13: sale, close and seed, quote = swap, liquidity from anyone, stop price, sell-off into the backstop, fees into the surplus, buyback by vote, new tokens refused below NAV and sold above, dividend, permanence, fee and overview |
| test/accounts.test.js | 8: vault buy stops at NAV +5%, leader's own stop, redemption sells down to NAV -55% and pays the rest in tokens, close; session key stops at NAV +2%, volume cap, withdrawal only to the owner, batch |
| test/strategy.test.js | dashboard and SDK planner agree on 403 cases |
| sdk/python/tests/test_local.py | 8, against test/serve.js |
| scripts/perma/demo.ts | runs end to end (Remix shims on Hardhat) |

## Still open

1. Deploy on Arbitrum Sepolia: `scripts/perma/deploy_arbitrum_sepolia.ts` with Uniswap's PoolManager
   `0xFB3e0C6F74eB1a21CC1Da29aeC80D2Dfe6C9a317` (Uniswap's deployment list, checked 3 Dec 2026), then the
   new addresses into `docs/config.js` and `sdk/python/perma/constants.py`.
2. Seed size and ranges as governable numbers (Governor, #10) instead of constants.
3. Conflicts with #8/#10, which are based on the order book.
4. An audit of FundPool before real money; it holds the fund's liquidity.
