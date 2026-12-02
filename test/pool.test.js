// PERMA without a NAV anchor: the sub-fund's market is a plain Uniswap v4 pool (no hook).
// The fund is one liquidity provider among many. Real v4-core PoolManager and test routers, on Hardhat (cancun).
const assert = require('assert')
const hre = require('hardhat'), { ethers: E } = require('ethers'), fs = require('fs'), path = require('path')
const ART = JSON.parse(fs.readFileSync(path.join(__dirname, 'artifacts.json'), 'utf8'))
const U = (n) => E.parseUnits(String(n), 6), f6 = (x) => Number(E.formatUnits(x, 6)).toLocaleString('en-US', { maximumFractionDigits: 4 })
const MIN = 4295128739n + 1n, MAX = 1461446703485210103287273052203988822378723970342n - 1n
let n = 0
const ok = (s) => console.log('ok ' + String(++n).padStart(2) + ' - ' + s)
const reverts = async (p, text) => {
  try { await (await p).wait() } catch (e) { const s = String(e.shortMessage || e.message) + JSON.stringify(e.revert || '') + String(e.data || ''); if (text) assert(s.includes(text) || s.includes(E.id(text + '()').slice(0, 10)), 'reverted differently: ' + s.slice(0, 300)); return }
  assert.fail('expected a revert')
}

;(async () => {
  const provider = new E.BrowserProvider(hre.network.provider, 421614)
  provider.pollingInterval = 50
  const accts = await provider.listAccounts()
  const [gp, alice, bob, carol, dave] = accts, vault = accts[8].address
  const deploy = async (name, args) => { const c = await new E.ContractFactory(ART[name].abi, ART[name].bytecode, gp).deploy(...args); await c.waitForDeployment(); return c }
  const send = async (p) => (await p).wait()

  // two 6-decimal tokens: mUSDC and the fund token (stand-ins; in PERMA the fund mints the token)
  // FLIP=1 deploys them the other way round, so the token is the pool's other currency (both orders must work)
  let usdc, token
  if (process.env.FLIP) { token = await deploy('MockUSDC', []); usdc = await deploy('MockUSDC', []) } else { usdc = await deploy('MockUSDC', []); token = await deploy('MockUSDC', []) }
  const manager = await deploy('PoolManager', [gp.address])
  const router = await deploy('PoolSwapTest', [await manager.getAddress()])
  const lp = await deploy('PoolModifyLiquidityTest', [await manager.getAddress()])
  // the controller is the sub-fund acting on a holder vote; here the GP's wallet stands in for it
  const pool = await deploy('FundPool', [await manager.getAddress(), await token.getAddress(), await usdc.getAddress(), gp.address, vault])
  const pAddr = await pool.getAddress(), rAddr = await router.getAddress(), lAddr = await lp.getAddress()
  for (const a of [gp, alice, bob, carol, dave]) {
    await send(usdc.mint(a.address, U(1000000))); await send(token.mint(a.address, U(1000000)))
    for (const c of [usdc, token]) for (const s of [pAddr, rAddr, lAddr]) await send(c.connect(a).approve(s, E.MaxUint256))
  }
  const tokenIs0 = await pool.tokenIs0()
  console.log('# fund token is currency' + (tokenIs0 ? '0' : '1') + ' of the pool')
  const bal = async (c, a) => c.balanceOf(a)
  // swaps through Uniswap's router: exact input, buying = paying mUSDC
  const buy = async (who, usdcIn) => send(router.connect(who).swap(await key(), { zeroForOne: !tokenIs0, amountSpecified: -usdcIn, sqrtPriceLimitX96: tokenIs0 ? MAX : MIN }, { takeClaims: false, settleUsingBurn: false }, '0x'))
  const sell = async (who, tokensIn) => send(router.connect(who).swap(await key(), { zeroForOne: tokenIs0, amountSpecified: -tokensIn, sqrtPriceLimitX96: tokenIs0 ? MIN : MAX }, { takeClaims: false, settleUsingBurn: false }, '0x'))
  const key = async () => { const k = await pool.key(); return { currency0: k[0], currency1: k[1], fee: k[2], tickSpacing: k[3], hooks: k[4] } }
  const px = async () => pool.price()

  // ---------- the pool ----------
  await reverts(pool.connect(alice).createPool(3000, 60, U(1)), 'OnlyController')
  await send(pool.createPool(3000, 60, U(1)))
  const p0 = await px()
  assert(p0 > U(0.9999) && p0 < U(1.0001), 'starts at the sale price: ' + f6(p0))
  ok('a plain Uniswap v4 pool, fund token / mUSDC, fee 0.30%, no hook, created at the sale price $' + f6(p0))

  // ---------- the fund seeds concentrated liquidity around the sale price ----------
  const u0 = await bal(usdc, gp.address), t0 = await bal(token, gp.address)
  await reverts(pool.connect(alice).seed(U(1), U(1), U(0.8), U(1.25)), 'OnlyController')
  await send(pool.seed(U(50000), U(50000), U(0.8), U(1.25)))
  const usedU = u0 - await bal(usdc, gp.address), usedT = t0 - await bal(token, gp.address)
  assert(usedU > U(40000) && usedU <= U(50000) && usedT > U(40000) && usedT <= U(50000), 'used ' + f6(usedU) + ' / ' + f6(usedT))
  assert.strictEqual(await bal(usdc, pAddr), 0n); assert.strictEqual(await bal(token, pAddr), 0n)
  ok('the fund seeds ' + f6(usedU) + ' mUSDC and ' + f6(usedT) + ' tokens in the range $0.80-$1.25; what the pool\'s ratio does not need goes back; FundPool keeps nothing')

  // ---------- anyone adds liquidity ----------
  await send(lp.connect(alice).modifyLiquidity(await key(), { tickLower: -1200, tickUpper: 1200, liquidityDelta: 10n ** 11n, salt: E.ZeroHash }, '0x'))
  ok('anyone adds liquidity with any Uniswap tool: Alice opens her own position next to the fund\'s')

  // ---------- a sell-off: no floor, the market decides ----------
  const pa = await px()
  await sell(bob, U(30000))
  const pb = await px()
  assert(pb < pa)
  ok('Bob sells 30,000 tokens: the price falls from $' + f6(pa) + ' to $' + f6(pb) + ' (' + ((Number(pb) / Number(pa) - 1) * 100).toFixed(1) + '%) - no NAV, no floor, only the liquidity in the pool')

  // ---------- recovery and fees ----------
  await buy(carol, U(25000))
  const pc = await px()
  const v0 = await bal(usdc, vault)
  await reverts(pool.connect(dave).collectFees(), 'OnlyController')
  await send(pool.collectFees())
  const fees = (await bal(usdc, vault)) - v0
  assert(fees > 0n, 'the fund earned mUSDC fees')
  ok('Carol buys for 25,000 mUSDC, price back to $' + f6(pc) + '; the controller collects (in PERMA anyone calls fund.collectFees): ' + f6(fees) + ' mUSDC of the fund\'s fees go to the vault (fee tokens to the fund)')

  // ---------- new tokens: never below the market ----------
  const before = await px()
  await reverts(pool.connect(alice).issue(U(10000), 0, 600), 'OnlyController')
  await send(pool.issue(U(10000), 0, 600)) // holders approved 10,000; offered in a ~6% wide range just above the market
  const ip = Number(await pool.positionCount()) - 1
  const pos = await pool.positions(ip)
  assert.strictEqual(pos.issue, true)
  await buy(dave, U(60000)) // buyers lift the price through the range
  const after = await px()
  const vb = await bal(usdc, vault), tb = await bal(token, gp.address)
  await send(pool.harvest(ip))
  const raised = (await bal(usdc, vault)) - vb, back = (await bal(token, gp.address)) - tb, sold = U(10000) - back
  assert(sold > 0n, 'tokens were sold')
  const avg = (raised * 1000000n) / sold
  assert(avg >= before, 'issued at or above the market of the moment: ' + f6(avg) + ' vs ' + f6(before))
  ok('holders approve 10,000 new tokens: offered just above the market ($' + f6(before) + '); buyers lift the price to $' + f6(after) + '; ' + f6(sold) + ' sold at $' + f6(avg) + ' on average (with fees), ' + f6(raised) + ' mUSDC to the vault, ' + f6(back) + ' unsold back')

  // ---------- buyback from approved surplus ----------
  const tb2 = await bal(token, gp.address), pbb = await px()
  await reverts(pool.connect(alice).buyback(U(1000), 0), 'OnlyController')
  await send(pool.buyback(U(5000), 1))
  const got = (await bal(token, gp.address)) - tb2
  assert(got > 0n)
  ok('approved buyback: 5,000 mUSDC buy ' + f6(got) + ' tokens in the pool (price $' + f6(pbb) + ' -> $' + f6(await px()) + '); they go to the fund to be burned')

  // ---------- only a vote moves the fund's liquidity ----------
  const seedPos = await pool.positions(0)
  await reverts(pool.connect(alice).withdraw(0, 1n), 'OnlyController')
  await reverts(pool.connect(alice).harvest(0), 'OnlyController')
  const u1 = await bal(usdc, gp.address), t1 = await bal(token, gp.address)
  await send(pool.withdraw(0, seedPos.liquidity / 2n))
  const wu = (await bal(usdc, gp.address)) - u1, wt = (await bal(token, gp.address)) - t1
  assert(wu > 0n || wt > 0n)
  assert.strictEqual(await bal(usdc, pAddr), 0n); assert.strictEqual(await bal(token, pAddr), 0n)
  ok('only the controller (the fund after a holder vote) takes fund liquidity out: half the seed returns ' + f6(wu) + ' mUSDC and ' + f6(wt) + ' tokens; FundPool holds nothing')

  console.log('\nall ' + n + ' passed')
  process.exit(0)
})().catch((e) => { console.error('FAIL', e); process.exit(1) })
