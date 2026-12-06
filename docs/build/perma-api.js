// PERMA API client for JavaScript (browser or Node 18+), on ethers v6. One file, no build step.
//
//   import { PermaAPI } from 'https://moridoca.github.io/perma-capital/build/perma-api.js'   // or copy the file
//   const api = new PermaAPI()                                   // the relay on Arbitrum Sepolia
//   await api.info('allMids')                                     // { pBUY: '1.0147', ... }
//   const bot = api.agent(new ethers.Wallet(API_KEY), ACCOUNT)    // an API key and its trading account
//   await bot.buy('pBUY', '50', { limitPx: '1.03' })              // signed here, sent and paid for by the relay
//
// The key never leaves this process: only EIP-712 signatures go to the relay, which checks each order against the
// contract first (a refused order costs nothing and comes back with the contract's reason) and cannot change it.
const ORDER_TYPES = { Order: [['kind', 'uint8'], ['fundIndex', 'uint256'], ['amount', 'uint256'], ['minOut', 'uint256'], ['limitPrice', 'uint256'], ['nonce', 'uint256'], ['deadline', 'uint64']].map(([name, type]) => ({ name, type })) }
export const KIND = { BUY: 0, SELL: 1, BUY_PRIMARY: 2, WITHDRAW: 3, END_SESSION: 4, CANCEL: 5 }
export const USDC_INDEX = (2n ** 256n - 1n).toString()

const big = (x) => JSON.stringify(x, (k, v) => (typeof v === 'bigint' ? v.toString() : v))

export class PermaAPIError extends Error {
  constructor (status, message, body) { super(status + ': ' + message); this.status = status; this.body = body }
}

export class PermaAPI {
  constructor ({ url = 'https://perma-relay.vercel.app', chainId = 421614, ethers = globalThis.ethers } = {}) {
    this.url = url.replace(/\/+$/, ''); this.chainId = chainId; this.E = ethers; this._meta = null
  }

  // text/plain: browsers send it without a CORS preflight round trip
  async post (path, body) {
    const r = await fetch(this.url + path, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: big(body) })
    const j = await r.json().catch(() => ({}))
    if (!r.ok) throw new PermaAPIError(r.status, (j && j.error) || r.statusText, j)
    return j
  }

  health () { return fetch(this.url + '/health').then((r) => r.json()) }
  info (type, fields = {}) { return this.post('/info', Object.assign({ type }, fields)) }
  exchange (type, fields = {}) { return this.post('/exchange', Object.assign({ type }, fields)) }

  async fundIndex (coin) {
    if (typeof coin === 'number') return coin
    if (!this._meta) this._meta = (await this.info('meta')).universe
    const f = this._meta.find((x) => x.name === coin || x.fullName === coin)
    if (!f) throw new Error('unknown coin ' + coin + '; known: ' + this._meta.map((x) => x.name).join(', '))
    return f.index
  }

  // An API key and the trading account it trades for.
  agent (wallet, account) { return new PermaAgent(this, wallet, account) }
}

export class PermaAgent {
  constructor (api, wallet, account) { this.api = api; this.wallet = wallet; this.account = account }

  domain () { return { name: 'PERMA TradingAccount', version: '1', chainId: this.api.chainId, verifyingContract: this.account } }

  // One signed order. Amounts are decimal strings or numbers (6 decimals on-chain); ttl in seconds (at most a day).
  async sign ({ kind, fundIndex = 0, amount = '0', minOut = '0', limitPx = '0', ttl = 120, nonce, raw = false }) {
    const E = this.api.E, u = (x) => (raw ? BigInt(x) : E.parseUnits(String(x), 6))
    const order = { kind, fundIndex: BigInt(fundIndex), amount: kind === KIND.CANCEL || raw ? BigInt(amount) : u(amount), minOut: u(minOut), limitPrice: u(limitPx),
      nonce: nonce != null ? BigInt(nonce) : BigInt(Date.now()) * 1000n + BigInt(Math.floor(Math.random() * 1000)), deadline: BigInt(Math.floor(Date.now() / 1000) + ttl) }
    return { order, sig: await this.wallet.signTypedData(this.domain(), ORDER_TYPES, order) }
  }

  async send (signed, { wait = false } = {}) { return this.api.exchange('order', Object.assign({ account: this.account, wait }, signed)) }
  // Checks a signed order against the chain without sending it: { dryRun, out, used, gas } or the refusal (422).
  // Free, and the nonce stays unused: the same signed order can be sent afterwards.
  async simulate (signed) { return this.api.exchange('order', Object.assign({ account: this.account, dryRun: true }, signed)) }

  async buy (coin, usdc, { limitPx = '0', minTokens = '0', wait = false } = {}) {
    return this.send(await this.sign({ kind: KIND.BUY, fundIndex: await this.api.fundIndex(coin), amount: usdc, minOut: minTokens, limitPx }), { wait })
  }
  async sell (coin, tokens, { limitPx = '0', minUsdc = '0', wait = false } = {}) {
    return this.send(await this.sign({ kind: KIND.SELL, fundIndex: await this.api.fundIndex(coin), amount: tokens, minOut: minUsdc, limitPx }), { wait })
  }
  // Up to 10 orders in one request: each its own transaction, filling or failing on its own.
  async batch (orders, { wait = false } = {}) {
    const signed = []
    for (const o of orders) signed.push(await this.sign(Object.assign({}, o, { fundIndex: await this.api.fundIndex(o.coin != null ? o.coin : o.fundIndex || 0) })))
    return this.api.exchange('orders', { account: this.account, orders: signed, wait })
  }
  async withdraw (usdc) { return this.send(await this.sign({ kind: KIND.WITHDRAW, fundIndex: USDC_INDEX, amount: usdc })) }
  async cancel (nonce) { return this.send(await this.sign({ kind: KIND.CANCEL, amount: String(nonce), raw: false })) }
  async endSession () { return this.send(await this.sign({ kind: KIND.END_SESSION })) }
  state () { return this.api.info('userState', { user: this.account }) }
  fills (lookbackBlocks = 50000) { return this.api.info('userFills', { user: this.account, lookbackBlocks }) }
}
