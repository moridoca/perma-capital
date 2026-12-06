// PERMA relay: submits gas-less messages signed in the browser and pays their gas.
//   POST /enable  { grant, sig }                       owner's EnableTrading -> factory.enableTradingBySig
//   POST /revoke  { owner, key, nonce, deadline, sig } owner's RevokeKey     -> factory.revokeKeyBySig
//   POST /order   { account, order, sig }              key's Order           -> account.executeSigned
//   POST /faucet  { account, amount }                  testnet only: mint test mUSDC into a trading account
//   GET  /health                                       relayer address, ETH balance, chain, factory
//   POST /info    { type, ... }                         reads, shaped like Hyperliquid's /info (relay/info.js)
//   POST /exchange { type: order | orders | enable | revoke | faucet, ... }   the routes above under one path;
//                 "orders": { account, orders: [{ order, sig }], wait } sends up to 10 signed orders at once
// /order and "orders" take "dryRun": true to check a signed order without sending it: the same checks (signature,
// account, simulation against the chain) and the result the contract would return ({ out, used }), for free; the
// nonce stays unused, so the same signed order can be sent afterwards.
// /order and /faucet take "wait": false to answer as soon as the transaction is sent ({ tx }); the caller then
// watches for the receipt itself. Every answer carries "ms": where the time went inside the relay.
//
// The relay cannot change what was signed: the contracts check every signature, nonce, deadline and
// session limit themselves. It only decides whether to spend its gas, so it relays only to trading
// accounts of its own factory, checks the signature and simulates the call first, and limits requests:
// per signer or account, per IP address, and in total for the costly /enable and the faucet (relay/limits.js;
// shared across instances when an Upstash Redis store is configured). Below a reserve of
// ETH it stops creating accounts and minting, so orders and revokes keep working.
// ethers from relay/node_modules (npm install in relay/), else from test/ (the repo's tests and serve.js).
// The test/ path is built at run time: Vercel's file tracer would otherwise follow it into test/ and fail the build.
const E = (() => {
  try { return require('ethers').ethers } catch (e) {
    const testDir = require('path').resolve(__dirname, '..', process.env.RELAY_ETHERS_DIR || 'test')
    return require(require.resolve('ethers', { paths: [process.cwd(), testDir] })).ethers
  }
})()

const FACTORY_ABI = [
  'function accountOf(address) view returns (address)',
  'function nonces(address) view returns (uint256)',
  'function enableTradingBySig((address owner,address key,uint64 expiry,uint128 volumeCap,uint16 maxPremiumBps,uint16 maxDiscountBps,bytes32 label,uint256 nonce,uint64 deadline) g, bytes sig) returns (address)',
  'function revokeKeyBySig(address owner, address key, uint256 nonce, uint64 deadline, bytes sig)'
]
const ACCOUNT_ABI = [
  'function owner() view returns (address)',
  'function executeSigned((uint8 kind,uint256 fundIndex,uint256 amount,uint256 minOut,uint256 limitPrice,uint256 nonce,uint64 deadline) o, bytes sig) returns (uint256, uint256)'
]
const ERC20_ABI = ['function mint(address to, uint256 amount)']
const { createInfo } = require('./info')
const { createLimiter } = require('./limits')

const TYPES = {
  ENABLE: { EnableTrading: [{ name: 'owner', type: 'address' }, { name: 'key', type: 'address' }, { name: 'expiry', type: 'uint64' }, { name: 'volumeCap', type: 'uint128' },
    { name: 'maxPremiumBps', type: 'uint16' }, { name: 'maxDiscountBps', type: 'uint16' }, { name: 'label', type: 'bytes32' }, { name: 'nonce', type: 'uint256' }, { name: 'deadline', type: 'uint64' }] },
  REVOKE: { RevokeKey: [{ name: 'owner', type: 'address' }, { name: 'key', type: 'address' }, { name: 'nonce', type: 'uint256' }, { name: 'deadline', type: 'uint64' }] },
  ORDER: { Order: [{ name: 'kind', type: 'uint8' }, { name: 'fundIndex', type: 'uint256' }, { name: 'amount', type: 'uint256' }, { name: 'minOut', type: 'uint256' },
    { name: 'limitPrice', type: 'uint256' }, { name: 'nonce', type: 'uint256' }, { name: 'deadline', type: 'uint64' }] }
}

class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status } }
const bad = (msg) => { throw new HttpError(400, msg) }
const addr = (x, what) => { if (typeof x !== 'string' || !E.isAddress(x)) bad(what + ': not an address'); return E.getAddress(x) }
const uint = (x, what) => { try { const v = BigInt(x); if (v < 0n) throw 0; return v } catch (e) { bad(what + ': not a number') } }
const sigOf = (x) => { if (typeof x !== 'string' || !/^0x[0-9a-fA-F]{130}$/.test(x)) bad('sig: expected 65 bytes hex'); return x }
const why = (e) => (e && (e.reason || (e.revert && e.revert.args && e.revert.args[0]) || e.shortMessage || e.message)) || String(e)

function createRelay ({ wallet, factory, chainId, usdc = null, faucet = false, maxFaucet = 1000000n * 10n ** 6n, perMinute = 60, wait = true, pollMs = 250,
  maxFeeGwei = null, minBalance = 0n, ipLimits = {}, fromBlock = null, logChunk = 50000, store = {} }) {
  const fac = new E.Contract(factory, FACTORY_ABI, wallet)
  // ethers checks for a receipt every 4 s by default; Arbitrum makes a block about every 0.25 s.
  if (wallet.provider && !(wallet.provider.pollingInterval <= pollMs)) wallet.provider.pollingInterval = pollMs
  // A fixed fee cap: ethers then skips its fee lookup before every send (one RPC round trip less), and the relay
  // never pays more than this per gas. Arbitrum charges only the base fee (0.02 gwei on Sepolia), never the cap.
  const fees = maxFeeGwei == null ? {} : { maxFeePerGas: E.parseUnits(String(maxFeeGwei), 'gwei'), maxPriorityFeePerGas: 0n }
  const fdom = { name: 'PERMA Trading', version: '1', chainId, verifyingContract: factory }
  const info = createInfo({ E, provider: wallet.provider, factory, usdc, fromBlock, logChunk })
  // Limits: [requests, window in ms]. In memory per instance, and shared across instances when a store is given
  // (relay/limits.js: Upstash Redis over REST).
  const L = Object.assign({ signer: [perMinute, 60000], ipAll: [120, 60000], ipInfo: [600, 60000], ipEnable: [5, 3600000], ipFaucet: [20, 3600000], enable: [100, 3600000], faucet: [300, 3600000] }, ipLimits)
  const limiter = createLimiter(store)
  const bySigner = (who) => ['s:' + who.toLowerCase(), L.signer, 'for ' + who]
  const byIp = (ip, kind) => {
    if (!ip) return []
    if (kind === 'info') return [['ipi:' + ip, L.ipInfo, 'to /info from this address']]
    return [['ip:' + ip, L.ipAll, 'from this address'],
      kind === 'enable' && ['ipe:' + ip, L.ipEnable, 'to enable trading from this address'],
      kind === 'faucet' && ['ipf:' + ip, L.ipFaucet, 'to the faucet from this address']]
  }
  const limits = async (...lists) => {
    try { await limiter.check([].concat(...lists)) } catch (e) { if (e.status === 429) throw new HttpError(429, e.message); throw e }
  }
  // The reserve: creating accounts (~2.5M gas) and minting are what an abuser would repeat to drain the relay.
  let bal = null
  const reserve = async () => {
    if (!(minBalance > 0n)) return
    if (!bal || Date.now() - bal.at > 30000) bal = { v: await wallet.provider.getBalance(wallet.address), at: Date.now() }
    if (bal.v < minBalance) throw new HttpError(503, 'the relay is low on gas: new accounts and the faucet are paused; orders and revokes still work')
  }
  // One sender, one queue: transactions go out in order with locally counted nonces.
  let queue = Promise.resolve(), nextNonce = null
  // Simulate the call (eth_call) and estimate its gas at the same time, outside the send queue: a message the
  // contract would refuse fails here, before anything is sent, so it costs the relay nothing. Both checks are
  // needed: an estimate alone can pass for a call that reverts (seen on Hardhat for a replayed grant).
  const estimate = async (fn, args) => {
    try {
      const [result, g] = await Promise.all([fn.staticCall(...args), fn.estimateGas(...args)])
      return { gasLimit: (g * 15n) / 10n > g + 250000n ? (g * 15n) / 10n : g + 250000n, gas: g, result }
    } catch (e) { throw new HttpError(422, 'refused by the contract: ' + why(e)) }
  }
  const nonceTrouble = (e) => /nonce too low|nonce has already been used|already known|replacement transaction underpriced|NONCE_EXPIRED/i.test(String((e && (e.code + ' ' + (e.shortMessage || '') + ' ' + (e.message || ''))) || e))
  const submit = async (fn, args, ms) => {
    const t0 = Date.now()
    const { gasLimit } = await estimate(fn, args)
    ms.check += Date.now() - t0
    const run = queue.then(async () => {
      const t1 = Date.now()
      // Another instance of the relay (serverless) may have used our next nonce: fetch it again and retry once.
      for (let attempt = 0; ; attempt++) {
        // Asked with provider.send: ethers caches identical calls for 250 ms, which would hand a retry the stale count.
        // 'pending' counts our transactions still on their way; some nodes (Hardhat) let it lag behind 'latest'.
        if (nextNonce === null) {
          const count = (tag) => wallet.provider.send('eth_getTransactionCount', [wallet.address, tag]).then((x) => Number(x))
          const [p, l] = await Promise.all([count('pending'), count('latest')])
          nextNonce = p > l ? p : l
        }
        try {
          const tx = await fn(...args, Object.assign({ gasLimit, nonce: nextNonce }, fees))
          nextNonce++
          ms.send = Date.now() - t1
          return tx
        } catch (e) { nextNonce = null; if (attempt === 0 && nonceTrouble(e)) continue; throw e }
      }
    })
    queue = run.catch(() => {})
    return run
  }
  const done = async (tx, ms, waitHere = wait) => {
    if (!waitHere) return { tx: tx.hash, nonce: tx.nonce, ms }
    const t = Date.now(), rc = await tx.wait()
    ms.wait = Date.now() - t
    return { tx: tx.hash, block: rc.blockNumber, status: rc.status, gasUsed: String(rc.gasUsed), ms }
  }
  // Only accounts made by our factory: otherwise anyone could spend the relay's gas on any contract.
  // An account's owner is immutable and the factory never forgets it, so a checked account stays valid.
  const checked = new Map()
  const ownAccount = async (a) => {
    const k = a.toLowerCase()
    if (checked.has(k)) return checked.get(k)
    const acct = new E.Contract(a, ACCOUNT_ABI, wallet)
    let owner
    try { owner = await acct.owner() } catch (e) { bad('account: not a trading account') }
    if ((await fac.accountOf(owner)).toLowerCase() !== k) bad('account: not made by this relay\'s factory')
    if (checked.size > 10000) checked.clear()
    checked.set(k, acct)
    return acct
  }

  const routes = {
    'POST /info': async (b, m) => { await limits(byIp(m.ip, 'info')); return info(b) },

    'POST /exchange': async (b, m, ms) => {
      const t = b && b.type
      if (t === 'orders') {
        const list = Array.isArray(b.orders) ? b.orders : bad('orders: a list of { order, sig }')
        if (!list.length || list.length > 10) bad('orders: 1 to 10 at once')
        // Each signed order is its own transaction (the account's batch() needs the key as sender). They are checked
        // at the same time and sent back to back as each check passes (not necessarily in the list's order); each
        // succeeds or fails on its own. A nonce used twice in one call is refused before any check: checked side by
        // side, both copies would pass, and the second would revert on-chain at the relay's cost.
        const seen = new Set()
        const res = await Promise.all(list.map(async (x) => {
          const one = { check: 0, send: 0, wait: 0 }
          const n = x && x.order && String(x.order.nonce)
          if (seen.has(n)) return { error: 'nonce used twice in this call', status: 400 }
          seen.add(n)
          try { return await routes['POST /order']({ account: b.account, order: x && x.order, sig: x && x.sig, wait: b.wait, dryRun: b.dryRun }, m, one) } catch (e) {
            return { error: e.status ? e.message : 'relay error', status: e.status || 500 }
          }
        }))
        return { statuses: res }
      }
      const r = { order: 'POST /order', enable: 'POST /enable', revoke: 'POST /revoke', faucet: 'POST /faucet' }[t]
      if (!r) bad('type: one of order, orders, enable, revoke, faucet')
      return routes[r](b, m, ms)
    },

    'GET /health': async () => ({ ok: true, relayer: wallet.address, chainId, factory, faucet: !!(faucet && usdc), limits: limiter.shared ? 'shared' : 'per instance', balance: String(await wallet.provider.getBalance(wallet.address)) }),

    'POST /enable': async (b, m, ms) => {
      const g0 = b && b.grant
      if (!g0 || typeof g0 !== 'object') bad('grant missing')
      const g = { owner: addr(g0.owner, 'owner'), key: addr(g0.key, 'key'), expiry: uint(g0.expiry, 'expiry'), volumeCap: uint(g0.volumeCap, 'volumeCap'),
        maxPremiumBps: Number(uint(g0.maxPremiumBps, 'maxPremiumBps')), maxDiscountBps: Number(uint(g0.maxDiscountBps, 'maxDiscountBps')),
        label: E.isHexString(g0.label, 32) ? g0.label : bad('label: expected bytes32'), nonce: uint(g0.nonce, 'nonce'), deadline: uint(g0.deadline, 'deadline') }
      const sig = sigOf(b.sig)
      if (E.verifyTypedData(fdom, TYPES.ENABLE, g, sig).toLowerCase() !== g.owner.toLowerCase()) throw new HttpError(401, 'not signed by the owner')
      await limits([bySigner(g.owner), ['enable', L.enable, 'to enable trading on this relay']], byIp(m.ip, 'enable')); await reserve()
      const out = await done(await submit(fac.enableTradingBySig, [g, sig], ms), ms, true)
      out.account = await fac.accountOf(g.owner)
      return out
    },

    'POST /revoke': async (b, m, ms) => {
      const owner = addr(b && b.owner, 'owner'), key = addr(b.key, 'key'), nonce = uint(b.nonce, 'nonce'), deadline = uint(b.deadline, 'deadline'), sig = sigOf(b.sig)
      if (E.verifyTypedData(fdom, TYPES.REVOKE, { owner, key, nonce, deadline }, sig).toLowerCase() !== owner.toLowerCase()) throw new HttpError(401, 'not signed by the owner')
      await limits([bySigner(owner)], byIp(m.ip))
      return done(await submit(fac.revokeKeyBySig, [owner, key, nonce, deadline, sig], ms), ms, true)
    },

    'POST /order': async (b, m, ms) => {
      const account = addr(b && b.account, 'account'), o0 = b.order
      if (!o0 || typeof o0 !== 'object') bad('order missing')
      const o = { kind: Number(uint(o0.kind, 'kind')), fundIndex: uint(o0.fundIndex, 'fundIndex'), amount: uint(o0.amount, 'amount'), minOut: uint(o0.minOut, 'minOut'),
        limitPrice: uint(o0.limitPrice, 'limitPrice'), nonce: uint(o0.nonce, 'nonce'), deadline: uint(o0.deadline, 'deadline') }
      if (o.kind > 5) bad('kind: 0-5')
      const sig = sigOf(b.sig)
      // the limits (one round trip to the shared store, if any) and the account check run side by side
      const t0 = Date.now(), [, acct] = await Promise.all([limits([bySigner(account)], byIp(m.ip)), ownAccount(account)])
      ms.check = Date.now() - t0
      const signer = E.verifyTypedData({ name: 'PERMA TradingAccount', version: '1', chainId, verifyingContract: account }, TYPES.ORDER, o, sig)
      if (b.dryRun === true) {
        const t1 = Date.now(), sim = await estimate(acct.executeSigned, [o, sig])
        ms.check += Date.now() - t1
        return { dryRun: true, ok: true, signer, out: String(sim.result[0]), used: String(sim.result[1]), gas: String(sim.gas), ms }
      }
      const out = await done(await submit(acct.executeSigned, [o, sig], ms), ms, b.wait === false ? false : wait)
      out.signer = signer
      return out
    },

    'POST /faucet': async (b, m, ms) => {
      if (!faucet || !usdc) throw new HttpError(404, 'no faucet on this relay')
      const account = addr(b && b.account, 'account'), amount = uint(b.amount, 'amount')
      if (amount === 0n || amount > maxFaucet) bad('amount: 1 to ' + E.formatUnits(maxFaucet, 6) + ' mUSDC')
      await limits([bySigner(account), ['faucet', L.faucet, 'to the faucet on this relay']], byIp(m.ip, 'faucet')); await reserve()
      await ownAccount(account)
      const t = new E.Contract(usdc, ERC20_ABI, wallet)
      return done(await submit(t.mint, [account, amount], ms), ms, b.wait === false ? false : wait)
    }
  }

  // handle(method, path, body, { ip }) -> { status, body }
  async function handle (method, path, body, meta = {}) {
    const r = routes[method + ' ' + path.replace(/\/+$/, '')]
    if (!r) return { status: 404, body: { error: 'unknown route' } }
    const ms = { check: 0, send: 0, wait: 0 }
    try { return { status: 200, body: await r(body || {}, meta || {}, ms) } } catch (e) {
      if (e.status) return { status: e.status, body: { error: e.message } }
      // Unexpected errors: the details go to the log, the answer names no endpoint (an RPC URL can hold an API key).
      console.error('relay error', method, path, e)
      return { status: 500, body: { error: 'relay error: ' + String(why(e)).replace(/https?:\/\/[^\s"')]+/g, '[endpoint]').slice(0, 300) } }
    }
  }
  return { handle, address: wallet.address }
}

module.exports = { createRelay, TYPES, FACTORY_ABI, ACCOUNT_ABI }
