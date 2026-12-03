// The fund's liquidity follows NAV without a hook: at a revaluation the core range is taken out and put
// back in the same transaction, tokens only at or above max(market, NAV), mUSDC only at or below
// min(market, NAV). Fee top-ups go in as bids on the same rule. Real v4-core PoolManager and router,
// Hardhat (cancun). FLIP=1 runs the same with the token as the pool's other currency.
const assert = require('assert')
const hre = require('hardhat'), { ethers: E } = require('ethers'), fs = require('fs'), path = require('path')
const ART = JSON.parse(fs.readFileSync(path.join(__dirname, 'artifacts.json'), 'utf8'))
const U = (n) => E.parseUnits(String(n), 6), f6 = (x) => Number(E.formatUnits(x, 6)).toLocaleString('en-US', { maximumFractionDigits: 4 })
const MIN = 4295128739n + 1n, MAX = 1461446703485210103287273052203988822378723970342n - 1n
let n = 0
const ok = (s) => console.log('ok ' + String(++n).padStart(2) + ' - ' + s)
const reverts = async (p, text) => {
  try { await (await p).wait() } catch (e) { const s = String(e.shortMessage || e.message) + JSON.stringify(e.revert || '') + String(e.data || ''); if (text) assert(s.includes(text) || s.includes(E.id(text + '()').slice(0, 10)), 'reverted differently: ' + s.slice(0, 300)); return }
  assert.fail('expected a revert: ' + text)
}

;(async () => {
  const provider = new E.BrowserProvider(hre.network.provider, 421614)
  provider.pollingInterval = 50
  const accts = await provider.listAccounts()
  const [gp, alice, bob] = accts, vault = accts[8].address
  const deploy = async (name, args) => { const c = await new E.ContractFactory(ART[name].abi, ART[name].bytecode, gp).deploy(...args); await c.waitForDeployment(); return c }
  const send = async (p) => (await p).wait()
  const G = { gasLimit: 3000000 }

  let usdc, token
  if (process.env.FLIP) { token = await deploy('MockUSDC', []); usdc = await deploy('MockUSDC', []) } else { usdc = await deploy('MockUSDC', []); token = await deploy('MockUSDC', []) }
  const manager = await deploy('PoolManager', [gp.address])
  const router = await deploy('PoolSwapTest', [await manager.getAddress()])
  // the controller is the sub-fund; here the GP's wallet stands in for it
  const pool = await deploy('FundPool', [await manager.getAddress(), await token.getAddress(), await usdc.getAddress(), gp.address, vault])
  const pAddr = await pool.getAddress(), rAddr = await router.getAddress()
  for (const a of [gp, alice, bob]) {
    await send(usdc.mint(a.address, U(1000000))); await send(token.mint(a.address, U(1000000)))
    for (const c of [usdc, token]) for (const s of [pAddr, rAddr]) await send(c.connect(a).approve(s, E.MaxUint256))
  }
  const tokenIs0 = await pool.tokenIs0()
  console.log('# fund token is currency' + (tokenIs0 ? '0' : '1') + ' of the pool')
  const key = async () => { const k = await pool.key(); return { currency0: k[0], currency1: k[1], fee: k[2], tickSpacing: k[3], hooks: k[4] } }
  const swapTo = async (who, buying, limitPrice) => {
    // exact input with a price limit, through Uniswap's own router: the pool takes what it can up to the limit
    const zeroForOne = buying ? !tokenIs0 : tokenIs0
    const k = await key()
    // the limit as a sqrt price: FundPool computes it the same way, so take it from a quote-free formula
    const r = tokenIs0 ? limitPrice : 10n ** 12n / limitPrice
    const sqrt = (x) => { let z = x, y = x / 2n + 1n; while (y < z) { z = y; y = (x / y + y) / 2n } return z }
    let lim = sqrt((r * (1n << 192n)) / 10n ** 6n)
    if (zeroForOne && lim <= MIN) lim = MIN
    if (!zeroForOne && lim >= MAX) lim = MAX
    return send(router.connect(who).swap(k, { zeroForOne, amountSpecified: -U(900000), sqrtPriceLimitX96: lim }, { takeClaims: false, settleUsingBurn: false }, '0x', G))
  }
  // the fund's movable positions: what each holds and its price range
  const movable = async () => {
    const out = []
    const c = await pool.movableCount()
    for (let i = 0n; i < c; i++) { const id = await pool.movable(i); const p = await pool.positionInfo(id); out.push({ id, lo: p[0], hi: p[1], liq: p[2], u: p[3], t: p[4] }) }
    return out
  }
  const sum = (xs, k) => xs.reduce((a, x) => a + x[k], 0n)

  // ---------- launch: core range tracked, backstop not ----------
  await send(pool.createPool(3000, 60, U(1)))
  await send(pool.seed(U(37500), U(37500), U(0.8), U(1.25)))
  await send(pool.seed(U(12500), U(12500), U(0.2), U(5)))
  await reverts(pool.connect(alice).track(0), 'OnlyController')
  await send(pool.track(0))
  await reverts(pool.recenter(0), 'Pool: no NAV')
  await reverts(pool.connect(alice).recenter(U(1)), 'OnlyController')
  await reverts(pool.connect(alice).support(U(1), U(1)), 'OnlyController')
  const m0 = await movable()
  assert.strictEqual(m0.length, 1); assert.strictEqual(m0[0].id, 0n)
  ok('the core range ($0.80-$1.25) is movable, the backstop ($0.20-$5.00) is not; only the controller tracks, recenters and tops up')

  // ---------- NAV jumps up to $1.20 while the market is at $1.00 ----------
  const u0 = await usdc.balanceOf(gp.address), t0 = await token.balanceOf(gp.address)
  const before = { u: sum(m0, 'u'), t: sum(m0, 't') }
  await send(pool.recenter(U(1.2), G))
  const m1 = await movable(), price1 = await pool.price()
  const dustU = (await usdc.balanceOf(gp.address)) - u0, dustT = (await token.balanceOf(gp.address)) - t0
  assert.strictEqual(m1.length, 2, 'one sell range, one bid range')
  for (const r of m1) {
    if (r.t > 0n) assert(r.lo >= U(1.2), 'tokens offered from ' + f6(r.lo) + ', not below NAV $1.20')
    if (r.u > 0n) assert(r.hi <= price1, 'mUSDC bids up to ' + f6(r.hi) + ', not above the market $' + f6(price1))
    assert(!(r.t > 0n && r.u > 0n), 'each range holds one currency only')
  }
  assert(dustU <= before.u / 1000n && dustT <= before.t / 1000n, 'only dust comes back: ' + f6(dustU) + ' / ' + f6(dustT))
  assert.strictEqual(await usdc.balanceOf(pAddr), 0n); assert.strictEqual(await token.balanceOf(pAddr), 0n)
  const sellR = m1.find((r) => r.t > 0n), bidR = m1.find((r) => r.u > 0n)
  ok('NAV $1.00 -> $1.20, market $' + f6(price1) + ': in one transaction ' + f6(sellR.t) + ' tokens move to $' + f6(sellR.lo) + '-$' + f6(sellR.hi) + ' and ' + f6(bidR.u) + ' mUSDC to $' + f6(bidR.lo) + '-$' + f6(bidR.hi) + '; dust back ' + f6(dustU) + ' mUSDC / ' + f6(dustT) + ' tokens; FundPool keeps nothing')

  // ---------- an arbitrageur buys up to the new NAV: the fund's movable liquidity sells nothing ----------
  await swapTo(alice, true, U(1.19))
  const pArb = await pool.price(), m2 = await movable()
  assert(pArb > U(1.15), 'the market moved up to ' + f6(pArb))
  assert.strictEqual(sum(m2, 't'), sum(m1, 't'), 'not a single movable token sold below NAV')
  ok('Alice buys the market up to $' + f6(pArb) + ' on the news: the fund\'s movable tokens are untouched (' + f6(sum(m2, 't')) + '), she buys only from the backstop and other providers')

  // ---------- NAV falls to $0.80 while the market is near $1.19 ----------
  await send(pool.recenter(U(0.8), G))
  const m3 = await movable(), price3 = await pool.price()
  for (const r of m3) {
    if (r.t > 0n) assert(r.lo >= price3, 'tokens offered from ' + f6(r.lo) + ', not below the market $' + f6(price3))
    if (r.u > 0n) assert(r.hi <= U(0.8), 'mUSDC bids up to ' + f6(r.hi) + ', not above NAV $0.80')
  }
  ok('NAV -> $0.80 with the market at $' + f6(price3) + ': tokens offered only from the market up ($' + f6(m3.find((r) => r.t > 0n).lo) + '), mUSDC bids only from NAV down ($' + f6(m3.find((r) => r.u > 0n).hi) + ')')

  // ---------- sellers come: the fund buys only at or below NAV ----------
  const fU = sum(m3, 'u'), fT = sum(m3, 't')
  await swapTo(bob, false, U(0.7))
  const m4 = await movable()
  const spent = fU - sum(m4, 'u'), got = sum(m4, 't') - fT
  assert(got > 0n && spent > 0n, 'the fund bought')
  assert(spent * 10n ** 6n / got <= U(0.8), 'average price ' + f6(spent * 10n ** 6n / got) + ' not above NAV $0.80')
  ok('Bob sells down to $' + f6(await pool.price()) + ': the fund\'s bid buys ' + f6(got) + ' tokens for ' + f6(spent) + ' mUSDC, avg $' + f6(spent * 10n ** 6n / got) + ' (at or below NAV $0.80)')

  // ---------- fee top-up as a bid, valued at min(market, NAV) ----------
  const c0 = await pool.movableCount()
  await send(pool.support(U(1000), U(0.8), G))
  const m5 = await movable(), top = m5[m5.length - 1], pNow = await pool.price()
  assert.strictEqual(BigInt(m5.length), c0 + 1n)
  assert(top.u > U(999) && top.t === 0n && top.hi <= (pNow < U(0.8) ? pNow : U(0.8)), 'top-up range ' + f6(top.lo) + '-' + f6(top.hi))
  const nav = U(0.8), px = pNow < nav ? pNow : nav
  let manual = 0n
  for (let i = 0n; i < await pool.positionCount(); i++) { const p = await pool.positionInfo(i); if (p[2] > 0n && p[5] === E.ZeroAddress && !p[6]) manual += p[3] + (p[4] * px) / 10n ** 6n }
  const lv = await pool.liquidityValue(nav)
  assert(lv >= manual - 10n && lv <= manual + 10n, 'liquidityValue ' + f6(lv) + ' vs ' + f6(manual))
  ok('support() adds 1,000 mUSDC as a movable bid up to $' + f6(top.hi) + '; liquidityValue = mUSDC + tokens at min(market, NAV) = ' + f6(lv) + ' mUSDC')

  // ---------- a later recenter consolidates everything ----------
  await send(pool.recenter(U(0.75), G))
  assert((await pool.movableCount()) <= 2n, 'back to one sell range and one bid range')
  ok('the next revaluation merges core range and top-ups into one sell range and one bid range again')

  console.log('\nall ' + n + ' passed')
})().catch((e) => { console.error(e); process.exit(1) })
