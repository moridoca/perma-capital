# JavaScript client

One file on ethers v6, for the browser or Node 18+: `build/perma-api.js` on this site. Import it or copy it into your project.

```js
import { ethers } from 'ethers'
import { PermaAPI } from 'https://moridoca.github.io/perma-capital/build/perma-api.js'

const api = new PermaAPI({ ethers })            // the relay on Arbitrum Sepolia
await api.info('allMids')                        // { pBUY: '1.0147', ... }
await api.info('l2Book', { coin: 'pBUY' })

const bot = api.agent(new ethers.Wallet(API_KEY), ACCOUNT)
await bot.buy('pBUY', '50', { limitPx: '1.03' })          // spend 50 mUSDC, stop at $1.03
await bot.sell('pBUY', '20', { limitPx: '0.99' })         // sell 20 tokens, not below $0.99
await bot.batch([{ kind: 0, coin: 'pBUY', amount: '10', limitPx: '1.03' },
                 { kind: 1, coin: 'pBUY', amount: '5', limitPx: '0.99' }])
await bot.withdraw('100')                                 // back to the owner, the only place it can go
await bot.state()                                         // balances of the trading account
```

| Method | Does |
|---|---|
| `api.info(type, fields)` | any `/info` read |
| `api.exchange(type, fields)` | any `/exchange` action |
| `api.agent(wallet, account)` | an API key and its trading account |
| `bot.buy(coin, usdc, { limitPx, minTokens })` | buy in the pool |
| `bot.sell(coin, tokens, { limitPx, minUsdc })` | sell in the pool |
| `bot.batch(orders)` | up to 10 signed orders in one request |
| `bot.withdraw(usdc)` | mUSDC to the owner |
| `bot.cancel(nonce)` | void a signed order that was not sent yet |
| `bot.endSession()` | the key ends its own session |
| `bot.sign(order)` / `bot.send(signed)` | sign now, send later |
| `bot.simulate(signed)` | check a signed order for free: what it would do, nothing sent |

Check before you trade: `await bot.simulate(await bot.sign({ kind: 0, fundIndex: 0, amount: '50', limitPx: '1.03' }))` answers `{ dryRun, out, used, gas }` (tokens out and mUSDC used for a buy) without sending anything; the same signed order can then go to `bot.send`.

A refused order throws `PermaAPIError` with `status` 422 and the contract's reason; nothing was spent. Amounts are decimal strings (6 decimals on-chain). By default the relay answers as soon as a transaction is sent (`{ tx }`); pass `{ wait: true }` to get the block and status back instead.
