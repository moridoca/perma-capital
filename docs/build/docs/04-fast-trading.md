# Fast trading and API keys

Fast trading works like Hyperliquid's API wallets: you approve an **API key** once, and from then on that key signs orders without wallet pop-ups. The **relay** sends them and pays the gas, so the key never needs ETH.

## How it works

1. **Enable**: your wallet signs one EIP-712 message, `EnableTrading`. It is free. The relay submits it; the factory creates your **trading account** (if you have none) and starts the key's session.
2. **Trade**: the key signs an `Order` per trade. The relay checks it against the contract first (a refused order costs nothing and comes back with the contract's reason), then sends it.
3. **Revoke**: your wallet signs `RevokeKey`, again free. The key stops working at once, even if someone copied it.

## What a key can and cannot do

| Can | Cannot |
|---|---|
| buy and sell in the funds' pools from your trading account | send anything to anyone but you |
| buy in a primary sale | exceed its volume cap or its price band around NAV |
| withdraw mUSDC or tokens **to you** | outlive its expiry |
| end its own session | be used after you revoke it |

Limits are set when you approve the key: **expiry** (at most 30 days), **volume cap** in mUSDC, and a **price band**: buys at most X% above NAV, sells at least Y% below NAV.

## Where to make a key

- **Dashboard**, for trading in this browser: Portfolio → Tools → Fast trading → *Enable trading*. The key stays in this tab, or encrypted on this device.
- **Dashboard**, for a bot: Portfolio → Fast trading → API keys → *API key for a bot*. Shown once to copy, never stored.
- **Python SDK**: `Exchange(wallet, constants.ARBITRUM_SEPOLIA).approve_agent(name="my bot")`.

## The relay

The relay is the one server: `https://perma-relay.vercel.app`. It **cannot change, forge or redirect** anything: the contracts check every signature, nonce, deadline and limit. It only decides whether to spend its gas, so it relays only to trading accounts of its own factory and limits requests (per account, per IP, and in total for creating accounts). If it is down, nothing is lost: trade with MetaMask and revoke with a transaction (`endSession`).
