# Trading

Each sub-fund trades in **one Uniswap v4 pool** (fund token / mUSDC, 0.30% fee, no hook). There is no order book and no matching engine: a trade is a swap against the liquidity in the pool.

## Orders are immediate-or-cancel

- A **market order** trades now with a slippage bound (`minOut`).
- A **limit price** makes the pool stop there. What it cannot fill at that price comes back. Nothing rests.
- To wait at a price, **provide liquidity in a range**: a range below the market holds mUSDC and buys as the price falls through it; one above holds tokens and sells as it rises. You earn the 0.30% fee on every trade through your range.

## Where to trade

| Way | Gas | Pop-ups |
|---|---|---|
| The **Trade** page with MetaMask | you pay (very little on Arbitrum) | one per trade |
| The **Trade** page with **fast trading** | the relay pays | none |
| The **HTTP API** or **Python SDK** with an API key | the relay pays | none |
| Any Uniswap v4 tool | you pay | your wallet's |

Trades through any router reach the same pool, so prices, depth and trade history are the same everywhere.

## Depth

A pool has no list of orders. The app and `/info` `l2Book` show depth by **quoting the pool** at several sizes: what selling or buying that many tokens would pay on average, fee included.
