// PERMA relay: submits gas-less messages signed in the browser and pays their gas.
//   POST /enable  { grant, sig }                       owner's EnableTrading -> factory.enableTradingBySig
//   POST /revoke  { owner, key, nonce, deadline, sig } owner's RevokeKey     -> factory.revokeKeyBySig
//   POST /order   { account, order, sig }              key's Order           -> account.executeSigned
//   POST /faucet  { account, amount }                  testnet only: mint test mUSDC into a trading account
//   GET  /health                                       relayer address, ETH balance, chain, factory
//
// The relay cannot change what was signed: the contracts check every signature, nonce, deadline and
// session limit themselves. It only decides whether to spend its gas, so it relays only to trading
// accounts of its own factory, checks the signature and simulates the call first, and limits requests.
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

function createRelay ({ wallet, factory, chainId, usdc = null, faucet = false, maxFaucet = 1000000n * 10n ** 6n, perMinute = 30, wait = true, pollMs = 250 }) {
  const fac = new E.Contract(factory, FACTORY_ABI, wallet)
  // ethers checks for a receipt every 4 s by default; Arbitrum makes a block about every 0.25 s.
  if (wallet.provider && !(wallet.provider.pollingInterval <= pollMs)) wallet.provider.pollingInterval = pollMs
  const fdom = { name: 'PERMA Trading', version: '1', chainId, verifyingContract: factory }
  const hits = new Map()
  // One sender, one queue: transactions go out in order with locally counted nonces.
  let queue = Promise.resolve(), nextNonce = null
  const limit = (who) => {
    const t = Date.now(), k = who.toLowerCase(), h = (hits.get(k) || []).filter((x) => t - x < 60000)
    if (h.length >= perMinute) throw new HttpError(429, 'too many requests for ' + who + ': at most ' + perMinute + ' a minute')
    h.push(t); hits.set(k, h)
  }
  // Simulate the call (eth_call) and estimate its gas at the same time, outside the send queue: a message the
  // contract would refuse fails here, before anything is sent, so it costs the relay nothing. Both checks are
  // needed: an estimate alone can pass for a call that reverts (seen on Hardhat for a replayed grant).
  const estimate = async (fn, args) => {
    try {
      const [, g] = await Promise.all([fn.staticCall(...args), fn.estimateGas(...args)])
      return (g * 15n) / 10n > g + 250000n ? (g * 15n) / 10n : g + 250000n
    } catch (e) { throw new HttpError(422, 'refused by the contract: ' + why(e)) }
  }
  const submit = async (fn, args) => {
    const gasLimit = await estimate(fn, args)
    const run = queue.then(async () => {
      if (nextNonce === null) nextNonce = await wallet.getNonce('pending')
      try {
        const tx = await fn(...args, { gasLimit, nonce: nextNonce })
        nextNonce++
        return tx
      } catch (e) { nextNonce = null; throw e }
    })
    queue = run.catch(() => {})
    return run
  }
  const done = async (tx) => {
    if (!wait) return { tx: tx.hash }
    const rc = await tx.wait()
    return { tx: tx.hash, block: rc.blockNumber, status: rc.status, gasUsed: String(rc.gasUsed) }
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
    'GET /health': async () => ({ ok: true, relayer: wallet.address, chainId, factory, faucet: !!(faucet && usdc), balance: String(await wallet.provider.getBalance(wallet.address)) }),

    'POST /enable': async (b) => {
      const g0 = b && b.grant
      if (!g0 || typeof g0 !== 'object') bad('grant missing')
      const g = { owner: addr(g0.owner, 'owner'), key: addr(g0.key, 'key'), expiry: uint(g0.expiry, 'expiry'), volumeCap: uint(g0.volumeCap, 'volumeCap'),
        maxPremiumBps: Number(uint(g0.maxPremiumBps, 'maxPremiumBps')), maxDiscountBps: Number(uint(g0.maxDiscountBps, 'maxDiscountBps')),
        label: E.isHexString(g0.label, 32) ? g0.label : bad('label: expected bytes32'), nonce: uint(g0.nonce, 'nonce'), deadline: uint(g0.deadline, 'deadline') }
      const sig = sigOf(b.sig)
      if (E.verifyTypedData(fdom, TYPES.ENABLE, g, sig).toLowerCase() !== g.owner.toLowerCase()) throw new HttpError(401, 'not signed by the owner')
      limit(g.owner)
      const out = await done(await submit(fac.enableTradingBySig, [g, sig]))
      out.account = await fac.accountOf(g.owner)
      return out
    },

    'POST /revoke': async (b) => {
      const owner = addr(b && b.owner, 'owner'), key = addr(b.key, 'key'), nonce = uint(b.nonce, 'nonce'), deadline = uint(b.deadline, 'deadline'), sig = sigOf(b.sig)
      if (E.verifyTypedData(fdom, TYPES.REVOKE, { owner, key, nonce, deadline }, sig).toLowerCase() !== owner.toLowerCase()) throw new HttpError(401, 'not signed by the owner')
      limit(owner)
      return done(await submit(fac.revokeKeyBySig, [owner, key, nonce, deadline, sig]))
    },

    'POST /order': async (b) => {
      const account = addr(b && b.account, 'account'), o0 = b.order
      if (!o0 || typeof o0 !== 'object') bad('order missing')
      const o = { kind: Number(uint(o0.kind, 'kind')), fundIndex: uint(o0.fundIndex, 'fundIndex'), amount: uint(o0.amount, 'amount'), minOut: uint(o0.minOut, 'minOut'),
        limitPrice: uint(o0.limitPrice, 'limitPrice'), nonce: uint(o0.nonce, 'nonce'), deadline: uint(o0.deadline, 'deadline') }
      if (o.kind > 5) bad('kind: 0-5')
      const sig = sigOf(b.sig)
      const acct = await ownAccount(account)
      const signer = E.verifyTypedData({ name: 'PERMA TradingAccount', version: '1', chainId, verifyingContract: account }, TYPES.ORDER, o, sig)
      limit(account)
      const out = await done(await submit(acct.executeSigned, [o, sig]))
      out.signer = signer
      return out
    },

    'POST /faucet': async (b) => {
      if (!faucet || !usdc) throw new HttpError(404, 'no faucet on this relay')
      const account = addr(b && b.account, 'account'), amount = uint(b.amount, 'amount')
      if (amount === 0n || amount > maxFaucet) bad('amount: 1 to ' + E.formatUnits(maxFaucet, 6) + ' mUSDC')
      await ownAccount(account)
      limit(account)
      const t = new E.Contract(usdc, ERC20_ABI, wallet)
      return done(await submit(t.mint, [account, amount]))
    }
  }

  // handle(method, path, body) -> { status, body }
  async function handle (method, path, body) {
    const r = routes[method + ' ' + path.replace(/\/+$/, '')]
    if (!r) return { status: 404, body: { error: 'unknown route' } }
    try { return { status: 200, body: await r(body || {}) } } catch (e) {
      return { status: e.status || 500, body: { error: e.status ? e.message : 'relay error: ' + why(e) } }
    }
  }
  return { handle, address: wallet.address }
}

module.exports = { createRelay, TYPES, FACTORY_ABI, ACCOUNT_ABI }
