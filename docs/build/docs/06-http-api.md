# HTTP API

Base URL: `https://perma-relay.vercel.app`. JSON in, JSON out. Send integers as **strings**: JSON numbers lose precision above 2^53. Browsers can post as `text/plain` to skip the CORS preflight.

## Reads: `POST /info`

```bash
curl -s https://perma-relay.vercel.app/info -d '{"type":"allMids"}'
# {"pBUY":"1.01438","pGRO":"1.0","pAGR":"1.0"}
```

| `type` | Fields | Answer |
|---|---|---|
| `meta` | – | the funds: name, index, token, pool |
| `allMids` | – | pool price per fund |
| `l2Book` | `coin` | depth, by quoting the pool at 100 … 100,000 tokens |
| `quote` | `coin`, `isBuy`, `amount` | what a trade pays out now |
| `userState` | `user` | mUSDC and fund tokens of any address |
| `tradingAccount` | `user` | a wallet's trading account, or null |
| `agents` | `user` | the account's API keys with their limits and state |
| `userFills` | `user`, `lookbackBlocks` | trades through FundPool by or for this address |

## Actions: `POST /exchange`

`{ "type": "order" | "orders" | "enable" | "revoke" | "faucet", … }`

```json
{ "type": "order", "account": "0x…", "order": { "kind": "0", "fundIndex": "0", "amount": "50000000",
  "minOut": "0", "limitPrice": "1030000", "nonce": "1765012345678123", "deadline": "1765012465" },
  "sig": "0x…", "wait": false }
```

- `orders`: `{ account, orders: [{ order, sig }, …] }`, up to 10, each its own transaction.
- `"wait": false` answers as soon as the transaction is sent (`{ tx }`); watch the receipt yourself.
- A refused order answers **422** with the contract's reason and costs nothing.
- `"dryRun": true` (on `order` and `orders`) checks a signed order without sending it: the signature, the account and a simulation against the chain. It answers what the contract would do, `{ "dryRun": true, "out": "…", "used": "…", "gas": "…" }` (for a buy: tokens received and mUSDC spent; for a sell: mUSDC received and tokens sold, 6 decimals), or the 422 refusal. It is free and leaves the nonce unused, so the same signed order can be sent afterwards. The Lab's **Simulate** button uses it.

## Signing an order (EIP-712)

Domain: `{ name: "PERMA TradingAccount", version: "1", chainId: 421614, verifyingContract: <trading account> }`

    Order(uint8 kind,uint256 fundIndex,uint256 amount,uint256 minOut,uint256 limitPrice,uint256 nonce,uint64 deadline)

| `kind` | Meaning | `amount` |
|---|---|---|
| 0 | buy in the pool | mUSDC in |
| 1 | sell in the pool | tokens in |
| 2 | buy in the primary sale | tokens |
| 3 | withdraw to the owner | amount (`fundIndex` 2^256−1 = mUSDC) |
| 4 | end the key's own session | – |
| 5 | cancel a nonce | the nonce |

Prices have 6 decimals; `limitPrice` 0 = none. The nonce is any unused number (time in ms × 1000 + random works); the deadline at most one day ahead.

```js
// ethers v6
const sig = await apiKey.signTypedData(
  { name: 'PERMA TradingAccount', version: '1', chainId: 421614, verifyingContract: account },
  { Order: [{ name: 'kind', type: 'uint8' }, { name: 'fundIndex', type: 'uint256' }, { name: 'amount', type: 'uint256' },
    { name: 'minOut', type: 'uint256' }, { name: 'limitPrice', type: 'uint256' }, { name: 'nonce', type: 'uint256' },
    { name: 'deadline', type: 'uint64' }] }, order)
```

## Limits

60 orders a minute per account; per IP 120 requests a minute (`/info` 600), 5 key approvals and 20 faucet calls an hour. A request over a limit answers **429**. Dry runs count like orders. `GET /health` says whether the limits are counted across all of the relay's instances (`"limits": "shared"`) or per instance.
