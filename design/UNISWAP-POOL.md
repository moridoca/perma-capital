# PERMA without a NAV anchor: the market as a Uniswap v4 pool

Status: decided 2 Dec 2026 (no NAV anchor, liquidity "like v4"); first prototype in
`contracts/pool/FundPool.sol` with `test/v2/pool.test.js`. Not yet wired into SubFund.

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
| Buyback | Holders approve an amount from the surplus pot; the fund buys in the pool and burns | Same rule as today, without "only below NAV" |
| Order book | Stays beside Uniswap for limit orders, vaults and session keys, but without the ladder | Vaults, trading accounts, dashboard and SDK keep working |
| Timing | New branch; the presentation demo stays on the ladder (#9) | The Uniswap version is not wired into the fund yet |

## What FundPool does

| Function | Who | Effect |
|---|---|---|
| createPool(fee, tickSpacing, price) | controller | Creates the token/mUSDC pool at the sale price, no hook |
| seed(usdc, tokens, low, high) | controller | The fund's liquidity in a range; what the ratio does not need goes back |
| issue(tokens, gap, width) | controller, after a holder vote | Approved new tokens as a range just above the market |
| harvest(position) | controller | An issuance range out: mUSDC to the vault, unsold tokens back |
| buyback(usdc, minOut) | controller, after a holder vote | Buys in the pool, tokens to the fund to burn |
| withdraw(position, liquidity) | controller, after a holder vote | Fund liquidity out |
| collectFees() | anyone | Fees of the fund's positions: mUSDC to the vault, tokens to the fund |

The controller is meant to be the sub-fund acting on a holder vote, or the Governor (#10).
In the prototype the GP's wallet stands in for it.

## Prototype results (test/v2/pool.test.js, both token orders)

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

## Next steps to make it the fund's market

1. SubFund.closeSale seeds FundPool instead of the ladder; the share and range become
   governable numbers (Governor, #10).
2. Issuance, buyback and withdraw go through SubFund's holder votes as controller.
3. OrderBook without the ladder: limit orders, vaults and session keys only. Vault
   withdrawals sell through the pool when the book has no bids.
4. Dashboard and SDK read the price and depth from the pool (StateLibrary), show the
   fund's positions, and offer "add liquidity" through Uniswap.
5. Deploy on Arbitrum Sepolia against Uniswap's PoolManager there (address to be checked
   from Uniswap's deployment list before use).
6. An audit of FundPool before real money; it holds the fund's liquidity.
