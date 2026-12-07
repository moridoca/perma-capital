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
| `pool.test.js` (run twice, `FLIP=1` swaps the token order) | FundPool alone with a real PoolManager: pool at the sale price, seed, liquidity of others, a sale with no floor, fees, an issuance range sold above the market, buyback, withdrawal only by the controller |
| `fund.test.js` | The whole sub-fund on its pool: sale, close seeds 75% in $0.80-$1.25 and 25% from $0.20 to $5.00, quote = swap, liquidity from anyone (provide, collect, remove), a sale with a stop price, a sell-off into the backstop, fees into the surplus pot, buyback by holder vote below NAV, new tokens refused below NAV and sold above it, no dividends (refused), no way to take the fund's liquidity out, management fee, umbrella overview |
| `governance.test.js` | Holders change the fund by vote: the four settings inside their bounds (deployment limit, threshold, fee, voting period) and their effect; a move to a new version (approve, cancel, waiting period, migrate), with NAV, price, records and settings carried over, the old fund closed, locked tokens returned, holders swapping 1:1 and old tokens counting until they do; veto tokens survive a fee collection |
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
