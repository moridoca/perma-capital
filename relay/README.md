# PERMA relay

Submits gas-less messages from the dashboard and pays their gas, so fast trading works like an agent wallet on
Hyperliquid: one free signature to enable, orders signed by a key in the browser with no wallet pop-up and no ETH on the key.

| Route | Body | Submits |
|---|---|---|
| `POST /enable` | `{ grant, sig }` – the owner's `EnableTrading` | `TradingAccountFactory.enableTradingBySig` (creates the account if needed) |
| `POST /revoke` | `{ owner, key, nonce, deadline, sig }` – the owner's `RevokeKey` | `TradingAccountFactory.revokeKeyBySig` |
| `POST /order` | `{ account, order, sig }` – the key's `Order` | `TradingAccount.executeSigned` |
| `POST /faucet` | `{ account, amount }` | testnet only: mints test mUSDC into a trading account (at most 1,000,000) |
| `GET /health` | – | relayer address, ETH balance, chain, factory, faucet on/off |

`/order` and `/faucet` take `"wait": false`: the relay answers as soon as the transaction is sent (`{ tx, nonce }`) and
the caller watches for the receipt itself (the dashboard does, every 100 ms). Every answer carries `ms` (also as a
`Server-Timing` header): the time spent checking, sending and, without `"wait": false`, waiting for the receipt.
The dashboard posts as `text/plain`, which the browser sends without a CORS preflight round trip.

## The HTTP API (Hyperliquid-style)

`POST /info` reads; nothing costs gas. Amounts come back as decimal strings (6 decimals on-chain).

| `type` | Fields | Answer |
|---|---|---|
| `meta` | – | `{ universe: [{ name, fullName, index, szDecimals, fund, token, pool }] }` |
| `allMids` | – | `{ pBUY: "1.0121", … }` pool price per fund (funds still in their sale are left out) |
| `l2Book` | `coin` | `{ coin, mid, levels: [bids, asks] }`, read by quoting the pool at 100 … 100,000 tokens (fee included) |
| `quote` | `coin`, `isBuy`, `amount` (6-decimal integer in) | `{ amountOut, avgPx }` |
| `userState` | `user` | mUSDC, fund tokens at the pool price, account value, ETH for gas |
| `tradingAccount` | `user` (wallet) | `{ account }` or `null` |
| `agents` | `user` (wallet) | the account's API keys: name, active, expiry, volume cap and used, price band |
| `userFills` | `user`, `lookbackBlocks` (≤ 200,000) | trades through FundPool by or for this address |

`POST /exchange` acts: `{ "type": "order" | "orders" | "enable" | "revoke" | "faucet", … }` with the same fields
as the routes above. `"orders"`: `{ account, orders: [{ order, sig }, …], wait }`, up to 10; each is its own
transaction and fills or fails on its own (`{ statuses: [...] }`).

An order is an EIP-712 message signed by the API key, domain `{ name: "PERMA TradingAccount", version: "1",
chainId, verifyingContract: <trading account> }`, type
`Order(uint8 kind,uint256 fundIndex,uint256 amount,uint256 minOut,uint256 limitPrice,uint256 nonce,uint64 deadline)`.
Kinds: 0 buy in the pool (amount = mUSDC in), 1 sell (amount = tokens in), 2 buy in the primary sale, 3 withdraw
to the owner (`fundIndex` 2^256-1 = mUSDC), 4 end the key's session, 5 cancel a nonce. Prices have 6 decimals;
`limitPrice` 0 = none. The nonce is any unused number (the dashboard and SDK use time in ms × 1000 + random); the
deadline at most a day ahead. Send integers as strings: JSON numbers lose precision above 2^53.
An API key is approved by the owner's `EnableTrading` signature (`/enable`; domain `PERMA Trading`, the factory).

## What the relay can and cannot do

It cannot change, forge or redirect anything: the contracts check every signature, nonce, deadline and session limit
themselves, and a key can only ever send funds to the account's owner. The relay only decides whether to spend its gas:

- it relays only to trading accounts made by its own factory (otherwise anyone could burn its gas on any contract)
- it checks the signature and simulates the call (`eth_call`, alongside the gas estimate) first: a refused message costs it nothing (HTTP 422 with the contract's reason).
  `"dryRun": true` on `/order` (or `/exchange` `order`/`orders`) stops there and answers what the contract would return (`out`, `used`, `gas`) without sending
- limits: 60 orders a minute per account (owner for `/enable` and `/revoke`); per IP address 120 requests a minute
  (`/info`: 600), 5 `/enable` and 20
  faucet calls an hour; in total 100 `/enable` and 300 faucet calls an hour. Creating an account costs the relay about
  2.5M gas, so `/enable` is what an abuser would repeat to drain it
- a reserve: below `MIN_BALANCE_ETH` (default 0.001) it pauses `/enable` and the faucet (503); orders and revokes keep working
- a fee cap: `MAX_GWEI` per gas (default 1; Arbitrum Sepolia charges the base fee, about 0.02 gwei). With the cap set,
  ethers skips its fee lookup before each send
- one sender queue with locally counted nonces; if another instance used the next nonce meanwhile, it fetches it again and retries once
- unexpected errors are logged in full but answered without endpoint URLs (an RPC URL can contain an API key)

The limits are counted in two layers (`limits.js`): in the memory of each relay instance, always; and, when a store is
configured, in Upstash Redis shared by all instances. Without the store a burst spread over several Vercel instances
gets the limit once per instance (a brake, not a ceiling); with it, all instances count together (`GET /health` →
`"limits": "shared"`). The store is asked once per request for all of its limits, side by side with the account
check, and if it does not answer within 400 ms the request goes on under the memory limits alone (logged): a broken
store never stops trading. The real bound is still what the relay wallet holds: keep it small and top it up.

If the relay is down, nothing is lost: the dashboard says so and the investor trades with MetaMask, revokes with a
MetaMask transaction (`endSession`) and withdraws from the wallet (`withdrawToOwner`).

## Run it

```
cd relay && npm install
RELAY_PK=0x… RPC_URL=https://sepolia-rollup.arbitrum.io/rpc FACTORY=0x… USDC=0x… FAUCET=1 \
ALLOW_ORIGIN=https://<your-pages-domain> node server.js
```

`RELAY_PK` is a separate hot wallet that only holds ETH for gas (an order costs about 0.000005 ETH on Arbitrum Sepolia
at 0.02 gwei). `FACTORY` must be a TradingAccountFactory with signatures (docs/deploy-trading.html deploys one on
Arbitrum Sepolia). Then set `relay: 'https://…'` next to `tradingAccounts` in docs/config.js.
A relay on `http://127.0.0.1` also works for the dashboard on GitHub Pages in Chrome (it answers the Private Network Access preflight).

Locally, `npm run serve` in test/ starts the chain and this relay on port 8546 (`?net=local`).

## Hosting on Vercel

Import the repository as a project with **Root Directory `relay`** (framework: Other). `api/relay.js` serves every
route (`vercel.json` rewrites `/health`, `/order`, … to it). Environment variables (Production):
`RELAY_PK` (sensitive), `RPC_URL`, `FACTORY`, `CHAIN_ID=421614`, `USDC`, `FAUCET=1`, `ALLOW_ORIGIN=https://moridoca.github.io`.
The relay is then `https://<project>.vercel.app` → `relay:` in docs/config.js.

Shared limits: in the project, **Storage → Create Database → Upstash (Redis)**, free plan, region next to the function
(Washington, D.C. / iad1 by default), and connect it to the project. That adds `KV_REST_API_URL` and `KV_REST_API_TOKEN`
(or `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN`; either pair works). Redeploy; `/health` then shows `"limits": "shared"`.

## Tests

`node relay.test.js` in test/: enable, faucet, a signed primary buy from a key with 0 ETH, replay / above-cap / tampered
orders refused by simulation without gas, only its own factory's accounts, revoke, rate limit, dry runs, and shared
limits across two relay instances (against a small fake of Upstash's REST API) that fall back to memory if the store is down.
