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

## What the relay can and cannot do

It cannot change, forge or redirect anything: the contracts check every signature, nonce, deadline and session limit
themselves, and a key can only ever send funds to the account's owner. The relay only decides whether to spend its gas:

- it relays only to trading accounts made by its own factory (otherwise anyone could burn its gas on any contract)
- it checks the signature and simulates the call (`eth_call`, alongside the gas estimate) first: a refused message costs it nothing (HTTP 422 with the contract's reason)
- limits: 30 requests a minute per owner or account; per IP address 120 requests a minute, 5 `/enable` and 20
  faucet calls an hour; in total 100 `/enable` and 300 faucet calls an hour. Creating an account costs the relay about
  2.5M gas, so `/enable` is what an abuser would repeat to drain it
- a reserve: below `MIN_BALANCE_ETH` (default 0.001) it pauses `/enable` and the faucet (503); orders and revokes keep working
- a fee cap: `MAX_GWEI` per gas (default 1; Arbitrum Sepolia charges the base fee, about 0.02 gwei). With the cap set,
  ethers skips its fee lookup before each send
- one sender queue with locally counted nonces; if another instance used the next nonce meanwhile, it fetches it again and retries once
- unexpected errors are logged in full but answered without endpoint URLs (an RPC URL can contain an API key)

The limits live in the memory of each relay instance. On Vercel a burst can be spread over several instances, so they
are a brake, not a hard ceiling; for that, keep them in a shared store (e.g. Upstash Redis from the Vercel Marketplace).
The real bound is what the relay wallet holds: keep it small and top it up.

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

## Tests

`node relay.test.js` in test/: enable, faucet, a signed primary buy from a key with 0 ETH, replay / above-cap / tampered
orders refused by simulation without gas, only its own factory's accounts, revoke, rate limit.
