# PERMA Python SDK

Read the funds, trade in their Uniswap v4 pools, provide liquidity, run and use vaults, from Python. The shape follows the
[Hyperliquid Python SDK](https://github.com/hyperliquid-dex/hyperliquid-python-sdk): `Info` reads, `Exchange` acts,
`vault_address` trades for a vault, an agent key trades without being able to withdraw.

The difference that matters: Hyperliquid's SDK talks to an API server that signs you into an off-chain matching
engine. PERMA has no server. Every `Info` call is a contract read and every `Exchange` call is a transaction, signed
locally with your key. Each sub-fund's market is a plain Uniswap v4 pool (fund token / mUSDC, 0.30% fee); the SDK
trades through the fund's `FundPool` contract, which is a small router into that pool.

> The Arbitrum Sepolia addresses in `perma/constants.py` belong to the order-book deployment and need a redeploy
> (`scripts/perma/deploy_arbitrum_sepolia.ts`). Until then, use the local chain (last section).

    pip install web3 eth-account        # from this folder: pip install -e .

```python
from perma import Info, constants

info = Info(NETWORK)                    # constants.ARBITRUM_SEPOLIA after the redeploy, or test/chain.json
print(info.all_mids())                  # {'pBUY': '1.015408'}: the pool price
print(info.l2_snapshot("pBUY"))         # depth, read by quoting the pool at several sizes
print(info.positions("pBUY"))           # liquidity ranges: the fund's and providers'
```

```python
from eth_account import Account
from perma import Exchange, constants

exchange = Exchange(Account.from_key(TEST_KEY), NETWORK)
print(exchange.order("pBUY", False, 10, 0.99))   # sell 10, not below $0.99
# {'status': 'ok', 'response': {'type': 'order', 'data': {'statuses': [{'filled': {'totalSz': '10', 'avgPx': '1.0121', ...}}]}}, ...}
```

Use a test wallet only. The examples read the key from `examples/config.json` (copy `config.json.example`;
git ignores the copy).

## What maps to what

| Hyperliquid SDK | Here | Note |
|---|---|---|
| `Info.meta`, `all_mids`, `l2_snapshot`, `user_state`, `user_fills`, `candles_snapshot` | same names | `l2_snapshot` quotes the pool at several sizes (a pool has no order list); trades and candles come from the PoolManager's Swap events, so they include trades through any Uniswap router |
| — | `reports` | the GP's off-chain report files (company P&L, balance sheet, valuation) with a hash check against `ReportRegistry` |
| — | `quote`, `positions`, `fund_state` | what a trade would pay now; liquidity ranges; NAV, surplus, approvals |
| `Info.user_vault_equities`, vault details | `user_vault_equities`, `vault_details`, `vaults` | |
| `Info.subscribe` (websocket) | `subscribe` | polls the chain per block; types `allMids`, `l2Book`, `trades`, `userFills` |
| `Exchange.order`, `bulk_orders`, `market_open`, `market_close` | same names | every order is immediate-or-cancel: the limit price is where the pool stops; nothing rests, so there is nothing to cancel or modify |
| — | `market_buy_usdc`, `market_sell_tokens` | trade now with a slippage bound against a fresh quote |
| resting limit orders | `provide_liquidity`, `collect_fees`, `remove_liquidity` | a range below the market buys as the price falls through it, one above sells as it rises, and earns the 0.30% fee; anyone can provide next to the fund, no notice period |
| `Exchange(..., vault_address=v)` | same | the wallet must be the vault's leader or one of its agents |
| vault as LP manager | `provide_liquidity`, `collect_fees`, `remove_liquidity` with `vault_address` | the leader or an agent puts vault money into ranges at any price (NAV is a reference unless the vault has a band), `full_range=True`, other fee tiers with `fee`/`tick_spacing` (`create_pool` opens a new one with a starting price); `vault_details(...)["liquidity"]` lists them |
| `Exchange.vault_usd_transfer` | same | a withdrawal pays mUSDC and sells your part of the positions in the pool (down to NAV -55%; the rest comes as tokens) |
| `Exchange.approve_agent` + `Exchange(agent, account_address=a)` | same | the agent is a session key on a trading account (expiry, volume cap, price band around NAV), or a vault agent |
| leverage, margin, funding, sub-accounts, staking, spot/perp deploy | not here | PERMA has spot pools of fund tokens only |

Sizes and prices go in as decimal numbers and come back as decimal strings. Amounts of mUSDC for
`vault_usd_transfer`, `create_vault`, `usd_transfer` and `mint_test_usdc` are 6-decimal integers, as in
Hyperliquid's `vault_usd_transfer` (`5_000000` = 5 mUSDC).

## Trading fast

A trade here is a transaction, so "high frequency" means: as many useful transactions per block as possible,
and no waiting in between. Three things in the SDK serve that:

- **Batches.** Through a trading account, `bulk_orders` is ONE transaction (`TradingAccount.batch`): five
  trades in the local test took about 0.93 million gas together, all or nothing.
- **Pipelining.** `Exchange(..., pipelining=True)` sends without waiting for the previous transaction, counting
  nonces locally; `flush()` collects the results. Gas is then a fixed limit (`pipeline_gas`), since an estimate
  cannot see transactions that are still on their way.
- **Agent keys.** The loop signs with a session key: no wallet pop-ups, and the key can only trade within its
  limits.

`examples/market_maker.py` puts these together: per round one read of NAV and the pool price and, if the gap is
wider than a band, one trade toward NAV with NAV as its limit.

Limits, plainly:

- Arbitrum produces a block about every 0.25 s; the public RPC endpoint and your connection add to that. This is
  not the microseconds of an exchange's matching engine, and the SDK cannot make it so.
- A pipelined transaction that fails does so on-chain: you learn it at `flush()`, and you paid its gas.
- Gas: a trade runs PoolManager -> FundPool -> token transfer, and nodes estimate such nested calls too low.
  The SDK adds 50% (at least 250,000) to every estimate; pipelined transactions use `pipeline_gas` (3 million).
- A vault has no batch call (its contract is at the size limit): vault orders are one transaction each, pipelined
  if you like.
- Reads go through whatever RPC endpoint you give `Info(network, rpc_url=...)`. For a tight loop use your own
  endpoint, not the public one.

## Strategies for a vault

The dashboard's strategy builder (Vaults, as the vault's leader) exports rules as JSON. The SDK runs them:

    python3 examples/run_strategy.py strategy.json        # config.json: leader or agent key, vault_address

```python
from perma.strategy import Runner
Runner(vault_exchange, json.load(open("strategy.json"))).run()
```

A rule names one side and a price at NAV plus or minus a percentage, a size in tokens, in % of the vault's cash
(buys) or in % of its position (sells), always or only while the market is below or above NAV by some percentage.
A pool has no resting orders, so each check trades at once: every rule whose price the pool has reached (a buy
below its price, a sell above it) becomes an immediate trade with that price as its limit. `maxInvestedPct` caps
the invested part of the vault. `perma.strategy.plan` is the same function as the dashboard's;
`test/strategy.test.js` compares the two on 400 random cases.

The rules are a convenience for the leader. They are not on-chain, and depositors cannot rely on them.

## Running the tests and examples locally

    cd ../../test && npm install && npm run serve     # Hardhat chain (cancun) on 127.0.0.1:8545 with Uniswap v4
    cd ../sdk/python && python3 build_abi.py && python3 tests/test_local.py

`test/chain.json` then holds the local addresses; set `"network": "local"` in `examples/config.json` to run
the examples against it. `build_abi.py` refreshes `perma/abi.json` after a contract change.
