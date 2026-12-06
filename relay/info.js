// POST /info: reads, shaped like Hyperliquid's info endpoint. Nothing here costs gas; every answer is read from the
// chain (Uniswap v4 pools through FundPool, the fund contracts, the trading-account factory) at the latest block.
//
//   { "type": "meta" }                                   the funds: name, index, token, pool
//   { "type": "allMids" }                                pool price per fund (funds still in their sale are left out)
//   { "type": "l2Book", "coin": "pBUY" }                 depth, read by quoting the pool at several sizes
//   { "type": "quote", "coin", "isBuy", "amount" }       what a trade pays out now (6-decimal integers)
//   { "type": "userState", "user" }                      mUSDC and fund tokens of a wallet, trading account or vault
//   { "type": "tradingAccount", "user" }                 the trading account of a wallet, or null
//   { "type": "agents", "user" }                         the API keys of a wallet's trading account, with their limits
//   { "type": "userFills", "user", "lookbackBlocks" }    trades through FundPool by or for this address
const ONE = 1000000n
const DEPTH = [100n, 1000n, 5000n, 10000n, 25000n, 50000n, 100000n]
const ABI = {
  umbrella: ['function subFundCount() view returns (uint256)',
    'function overview(uint256 index) view returns (string name, address fund, address token, address pool, address vesting, uint256 navPerToken, uint256 marketPrice, int256 premiumBps, uint256 netAssets)'],
  token: ['function symbol() view returns (string)', 'function balanceOf(address) view returns (uint256)'],
  fund: ['function marketPrice() view returns (uint256)', 'function saleClosed() view returns (bool)', 'function navPerToken() view returns (uint256)'],
  pool: ['function quote(bool buying, uint256 amountIn) view returns (uint256 amountOut)',
    'event Swapped(address indexed trader, address indexed to, bool buying, uint256 amountIn, uint256 amountOut)'],
  factory: ['function umbrella() view returns (address)', 'function accountOf(address) view returns (address)',
    'event KeyApproved(address indexed owner, address indexed account, address indexed key, bytes32 label, uint64 expiry)'],
  account: ['function sessions(address) view returns (uint64 expiry, uint16 maxPremiumBps, uint16 maxDiscountBps, uint128 volumeCap, uint128 volumeUsed)']
}

function createInfo ({ E, provider, factory, usdc, fromBlock = null, logChunk = 50000 }) {
  const px = (x) => E.formatUnits(x, 6)
  const fac = new E.Contract(factory, ABI.factory, provider)
  const usdcC = usdc ? new E.Contract(usdc, ABI.token, provider) : null
  const bad = (msg) => { const e = new Error(msg); e.status = 400; throw e }
  const addr = (x, what) => { if (typeof x !== 'string' || !E.isAddress(x)) bad(what + ': not an address'); return E.getAddress(x) }

  let funds = null
  const loadFunds = async () => {
    if (funds && Date.now() - funds.at < 60000) return funds.list
    const umb = new E.Contract(await fac.umbrella(), ABI.umbrella, provider)
    const n = Number(await umb.subFundCount())
    const list = await Promise.all(Array.from({ length: n }, async (_, i) => {
      const o = await umb.overview(i)
      const token = new E.Contract(o.token, ABI.token, provider)
      return { index: i, name: await token.symbol(), fullName: o.name, fund: o.fund, token: o.token, pool: o.pool,
        fundC: new E.Contract(o.fund, ABI.fund, provider), tokenC: token, poolC: new E.Contract(o.pool, ABI.pool, provider) }
    }))
    funds = { list, at: Date.now() }
    return list
  }
  const fund = async (coin) => {
    const list = await loadFunds()
    const f = list.find((x) => x.name === coin || x.fullName === coin || String(x.index) === String(coin))
    if (!f) bad('unknown coin ' + JSON.stringify(coin) + '; known: ' + list.map((x) => x.name).join(', '))
    return f
  }
  // The factory's first block, for event searches: FROM_BLOCK if given, else found once by bisecting on its code.
  // Bisecting needs old state, which public endpoints do not keep (not archive nodes): then the last ~1M blocks.
  let start = fromBlock
  const firstBlock = async () => {
    if (start != null) return start
    const head = await provider.getBlockNumber()
    try {
      let lo = 0, hi = head
      while (lo < hi) { const mid = Math.floor((lo + hi) / 2); if ((await provider.getCode(factory, mid)) === '0x') lo = mid + 1; else hi = mid }
      start = lo
    } catch (e) {
      console.error('info: no archive state to find the factory block; set FROM_BLOCK. Searching the last 1,000,000 blocks.')
      return Math.max(0, head - 1000000)
    }
    return start
  }
  const logs = async (contract, filter, from) => {
    const head = await provider.getBlockNumber(), out = []
    for (let a = from; a <= head; a += logChunk) out.push(...await contract.queryFilter(filter, a, Math.min(head, a + logChunk - 1)))
    return out
  }

  const types = {
    meta: async () => ({ universe: (await loadFunds()).map((f) => ({ name: f.name, fullName: f.fullName, index: f.index, szDecimals: 6, fund: f.fund, token: f.token, pool: f.pool })) }),

    allMids: async () => {
      const list = await loadFunds(), out = {}
      await Promise.all(list.map(async (f) => { if (await f.fundC.saleClosed()) out[f.name] = px(await f.fundC.marketPrice()) }))
      return out
    },

    quote: async (b) => {
      const f = await fund(b.coin)
      let amount
      try { amount = BigInt(b.amount) } catch (e) { bad('amount: a 6-decimal integer') }
      if (amount <= 0n) bad('amount: above 0')
      const out = await f.poolC.quote(!!b.isBuy, amount)
      return { coin: f.name, isBuy: !!b.isBuy, amountIn: String(amount), amountOut: String(out),
        avgPx: out > 0n ? px(b.isBuy ? (amount * ONE) / out : (out * ONE) / amount) : null }
    },

    // A pool has no order list: bids say what selling sz tokens brings on average, asks what buying sz tokens
    // (spending sz x mid) costs on average, pool fee included. Sizes the pool cannot fill are left out.
    l2Book: async (b) => {
      const f = await fund(b.coin)
      const mid = await f.fundC.marketPrice()
      const rows = await Promise.all(DEPTH.map(async (s) => {
        const sz = s * ONE
        const [bid, ask] = await Promise.all([f.poolC.quote(false, sz).catch(() => 0n), mid > 0n ? f.poolC.quote(true, (sz * mid) / ONE).catch(() => 0n) : 0n])
        return { sz, bid, ask, spend: (sz * mid) / ONE }
      }))
      const bids = rows.filter((r) => r.bid > 0n).map((r) => ({ px: px((r.bid * ONE) / r.sz), sz: px(r.sz) }))
      const asks = rows.filter((r) => r.ask > 0n).map((r) => ({ px: px((r.spend * ONE) / r.ask), sz: px(r.ask) }))
      return { coin: f.name, mid: px(mid), time: Date.now(), levels: [bids, asks] }
    },

    userState: async (b) => {
      const user = addr(b.user, 'user')
      const list = await loadFunds()
      const [cash, eth, rows] = await Promise.all([usdcC ? usdcC.balanceOf(user) : 0n, provider.getBalance(user),
        Promise.all(list.map(async (f) => { const [sz, mid] = await Promise.all([f.tokenC.balanceOf(user), f.fundC.marketPrice()]); return { f, sz, mid } }))])
      let value = cash
      const positions = rows.filter((r) => r.sz > 0n).map((r) => { value += (r.sz * r.mid) / ONE; return { coin: r.f.name, szi: px(r.sz), positionValue: px((r.sz * r.mid) / ONE), markPx: px(r.mid) } })
      return { address: user, withdrawable: px(cash), accountValue: px(value), assetPositions: positions, ethForGas: E.formatEther(eth) }
    },

    tradingAccount: async (b) => {
      const a = await fac.accountOf(addr(b.user, 'user'))
      return { user: E.getAddress(b.user), account: a === E.ZeroAddress ? null : a }
    },

    agents: async (b) => {
      const owner = addr(b.user, 'user')
      const account = await fac.accountOf(owner)
      if (account === E.ZeroAddress) return { user: owner, account: null, agents: [] }
      const ev = await logs(fac, fac.filters.KeyApproved(owner), await firstBlock())
      const acct = new E.Contract(account, ABI.account, provider)
      const now = BigInt(Math.floor(Date.now() / 1000))
      const seen = new Map()
      for (const e of ev) seen.set(e.args.key.toLowerCase(), e)
      const agents = await Promise.all([...seen.values()].map(async (e) => {
        const s = await acct.sessions(e.args.key)
        let name = ''
        try { name = E.decodeBytes32String(e.args.label) } catch (x) { name = '' }
        return { key: e.args.key, name, active: s.expiry > now, expiry: Number(s.expiry), volumeCap: px(s.volumeCap), volumeUsed: px(s.volumeUsed),
          maxPremiumBps: Number(s.maxPremiumBps), maxDiscountBps: Number(s.maxDiscountBps), approvedInBlock: e.blockNumber }
      }))
      return { user: owner, account, agents }
    },

    userFills: async (b) => {
      const user = addr(b.user, 'user')
      const look = Math.min(Math.max(Number(b.lookbackBlocks) || 50000, 1), 200000)
      const from = Math.max(start || 0, (await provider.getBlockNumber()) - look)
      const list = await loadFunds(), out = new Map()
      await Promise.all(list.map(async (f) => {
        for (const flt of [f.poolC.filters.Swapped(user), f.poolC.filters.Swapped(null, user)]) {
          for (const e of await logs(f.poolC, flt, from)) {
            const a = e.args, tokens = a.buying ? a.amountOut : a.amountIn, cash = a.buying ? a.amountIn : a.amountOut
            out.set(e.transactionHash + ':' + e.index, { coin: f.name, side: a.buying ? 'B' : 'A', sz: px(tokens), px: tokens > 0n ? px((cash * ONE) / tokens) : '0',
              usdc: px(cash), user: a.trader, to: a.to, block: e.blockNumber, hash: e.transactionHash })
          }
        }
      }))
      return [...out.values()].sort((x, y) => x.block - y.block)
    }
  }

  // Market reads are the same for everyone for a block or so: one answer serves a second of requests, so a burst of
  // /info calls costs the RPC endpoint one read instead of hundreds.
  const cache = new Map(), CACHED = { meta: 1000, allMids: 1000, l2Book: 1000 }
  return async (body) => {
    const t = body && body.type
    if (!types[t]) bad('type: one of ' + Object.keys(types).join(', '))
    if (!CACHED[t]) return types[t](body)
    const k = t + '|' + (body.coin || ''), hit = cache.get(k)
    if (hit && Date.now() - hit.at < CACHED[t]) return hit.v
    const v = await types[t](body)
    if (cache.size > 200) cache.clear()
    cache.set(k, { v, at: Date.now() })
    return v
  }
}

module.exports = { createInfo }
