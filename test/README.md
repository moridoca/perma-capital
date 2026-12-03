# Tests: PERMA on Uniswap v4

Hardhat chain (cancun, which Uniswap v4 needs), solc 0.8.26, Uniswap v4-core 1.0.2. Everything is
compiled from `contracts/perma` and `contracts/pool` by `compile-all.js` into `artifacts.json`.

```
npm install
npm test           # compile, then all tests below
npm run serve      # a local chain on 127.0.0.1:8545 with everything deployed (writes chain.json)
```

| Test | What it checks |
|---|---|
| `pool.test.js` (run twice, `FLIP=1` swaps the token order) | FundPool alone with a real PoolManager: pool at the sale price, seed, liquidity of others, a sale with no floor, fees, an issuance range sold above the market, withdrawal only by the controller |
| `recenter.test.js` (run twice, `FLIP=1` swaps the token order) | The fund's liquidity follows NAV without a hook: core range tracked, backstop not; on a NAV jump the tokens move to max(market, NAV) and up, the mUSDC to min(market, NAV) and down, in one transaction; an arbitrageur buying up to the new NAV takes no movable fund token; on a NAV drop the fund buys only at or below NAV; fee top-ups as bids; liquidityValue; the next recenter merges everything |
| `fund.test.js` | The whole sub-fund on its pool: sale, close seeds 75% in $0.80-$1.25 and 25% from $0.20 to $5.00, quote = swap, liquidity from anyone (provide, collect, remove), a sale with a stop price, a sell-off into the backstop, fees first top the fund's liquidity up to 10% of net assets, the rest stays as fund cash, the GP adds fund cash as liquidity (capped), new tokens refused below NAV and sold above it, no pot / dividend / buyback in the ABI, recenter on a real mark, no way to take the fund's liquidity out, management fee, umbrella overview |
| `accounts.test.js` | Vaults: a buy stops at NAV +5%, the leader's own stop, a redemption sells down to NAV -55% and pays the rest in tokens, close. Trading accounts: a session key's buy stops at NAV + its premium, volume cap, withdrawal only to the owner, a batch of trades |
| `strategy.test.js` | The strategy planner of the dashboard (`docs/app.js`) and of the SDK (`sdk/python/perma/strategy.py`) give the same trades in 403 cases |

`serve.js` deploys MockUSDC, Uniswap's PoolManager, the deployers, the umbrella with two sub-funds,
the trading-account and vault factories; buyers take the first sub-fund's sale, the GP closes it and
deploys capital, two trades go through the pool and holders approve 50,000 new tokens. Accounts come
from Hardhat's default mnemonic (`test test ... junk`). The dashboard reads it with `?net=local`;
`sdk/python/tests/test_local.py` runs against it.

Gas: a swap runs PoolManager -> FundPool -> token transfer, and nodes estimate such nested calls too
low (63/64 rule). The tests send swaps with a fixed gas limit; the dashboard and the SDK add 50% (at
least 250,000) to every estimate.
