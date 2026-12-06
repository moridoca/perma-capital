# Introduction

PERMA is a prototype of a **tokenized permanent-capital fund**: a private-equity umbrella whose sub-funds are issued once and never wound up. There are no capital calls, no redemptions and no exit date. Investors come in at the primary sale and leave by selling their tokens to other investors in the sub-fund's market.

Everything runs as smart contracts on **Arbitrum Sepolia**, a test network. mUSDC is play money and the tokens have no value. Nothing here is an offer to invest, and the contracts are not audited.

## What you find here

- **Trade, Funds, Vaults, Reports, Portfolio, Govern**: the app itself, on the main page.
- **Build**: everything a developer needs on one page: addresses, API keys, the HTTP API, the Python SDK, code to copy.
- **Lab**: try every API call live in the browser and see the exact request and answer.
- **Docs**: these pages. The guides explain; the reference sections list every contract function, API route and SDK method, generated from the code.

## The pieces

| Piece | What it is |
|---|---|
| Umbrella | `UmbrellaFactory`: launches sub-funds and lists them |
| Sub-fund | `SubFund`: primary sale, cash, NAV, fee, holder votes |
| Fund token | `FundToken`: the sub-fund's share, a normal ERC-20 with 6 decimals |
| Market | one plain Uniswap v4 pool per sub-fund (fund token / mUSDC, 0.30% fee) |
| Vaults | pots of mUSDC a leader trades for depositors, like Hyperliquid vaults |
| Trading accounts | fast trading with API keys, gas-less through the relay |
| Relay | the HTTP API (`/info`, `/exchange`): sends signed orders and pays their gas |

All amounts on-chain have **6 decimals**, like USDC: 1 token = `1000000`, $1.00 = `1000000`.
