// End to end: a Uniswap v4 pool whose only liquidity is PERMA's ladder.
// Real Uniswap v4-core PoolManager and PoolSwapTest router, PERMA contracts, the hook, on Hardhat (cancun).
const assert = require('assert')
const { boot, openMarket, U, E } = require('./chain')
let n = 0
const ok = (s) => console.log('ok ' + String(++n).padStart(2) + ' - ' + s)
const expectRevert = async (p, text) => { try { await (await p).wait() } catch (e) { const s = String(e.shortMessage || e.message) + JSON.stringify(e.revert || ''); if (text) assert(s.includes(text) || (e.data || '').length > 2, 'reverted differently: ' + s.slice(0, 200)); return } assert.fail('expected a revert') }
const MIN = 4295128739n + 1n, MAX = 1461446703485210103287273052203988822378723970342n - 1n
const FLAGS = (1n << 13n) | (1n << 11n) | (1n << 7n) | (1n << 3n) // beforeInitialize, beforeAddLiquidity, beforeSwap, beforeSwapReturnDelta

;(async () => {
  const w = await boot({ year: 31536000, voting: 604800 })
  const { accts, usdc, token, book, fund, send, deploy, ART } = w
  const [gp, alice, bob] = accts
  await openMarket(w)
  const manager = await deploy('PoolManager', [gp.address])
  const router = await deploy('PoolSwapTest', [await manager.getAddress()])
  const lp = await deploy('PoolModifyLiquidityTest', [await manager.getAddress()])
  const hd = await deploy('HookDeployer', [])
  const mAddr = await manager.getAddress(), bAddr = await book.getAddress(), hdAddr = await hd.getAddress()

  // mine a salt so the hook's address carries exactly its permission bits
  const init = ART.PermaLadderHook.bytecode + E.AbiCoder.defaultAbiCoder().encode(['address', 'address', 'address'], [mAddr, bAddr, gp.address]).slice(2)
  const initHash = E.keccak256(init)
  let salt, hookAddr
  for (let i = 0; ; i++) {
    salt = E.zeroPadValue(E.toBeHex(i), 32)
    hookAddr = E.getCreate2Address(hdAddr, salt, initHash)
    if ((BigInt(hookAddr) & 0x3fffn) === FLAGS) break
  }
  await send(hd.deploy(salt, mAddr, bAddr, gp.address))
  const hook = new E.Contract(hookAddr, ART.PermaLadderHook.abi, gp)
  assert.strictEqual(await hook.book(), bAddr)
  ok('hook deployed at ' + hookAddr + ' (address bits = beforeInitialize, beforeAddLiquidity, beforeSwap, beforeSwapReturnDelta)')

  const tAddr = await token.getAddress(), uAddr = await usdc.getAddress()
  const [c0, c1] = BigInt(tAddr) < BigInt(uAddr) ? [tAddr, uAddr] : [uAddr, tAddr]
  const tokenIs0 = c0 === tAddr
  const key = { currency0: c0, currency1: c1, fee: 0, tickSpacing: 1, hooks: hookAddr }
  await send(manager.initialize(key, 1n << 96n))
  await expectRevert(manager.initialize({ ...key, fee: 3000 }, 1n << 96n))
  ok('pool initialised: fund token / mUSDC, fee 0; a second pool with another fee is refused by the hook')

  await expectRevert(lp.modifyLiquidity(key, { tickLower: -60, tickUpper: 60, liquidityDelta: 10n ** 9n, salt: E.ZeroHash }, '0x'))
  ok('adding liquidity to the pool is refused: the ladder is the pool')

  // the float: 100,000 fund tokens and 100,000 mUSDC parked as the hook's claims in the PoolManager
  await send(usdc.mint(gp.address, U(200000)))
  await send(token.connect(alice).transfer(gp.address, U(100000)))
  for (const c of [token, usdc]) await send(c.connect(gp).approve(hookAddr, E.MaxUint256))
  await send(hook.addFloat(tAddr, U(100000))); await send(hook.addFloat(uAddr, U(100000)))
  await expectRevert(hook.connect(alice).addFloat(tAddr, 1n))
  assert.strictEqual(await hook.floatOf(tAddr), U(100000))
  ok('float of 100,000 tokens and 100,000 mUSDC parked in the PoolManager as the hook\'s claims; only the owner can add or remove it')
  for (const a of [alice, bob]) { await send(token.connect(a).approve(await router.getAddress(), E.MaxUint256)); await send(usdc.connect(a).approve(await router.getAddress(), E.MaxUint256)) }
  const settings = { takeClaims: false, settleUsingBurn: false }

  // sell 500 tokens through Uniswap
  const qs = await book.quoteSell(U(500), [])
  const u0 = await usdc.balanceOf(alice.address), cash0 = (await book.inventory())[1], ref0 = await book.referencePrice()
  await send(router.connect(alice).swap(key, { zeroForOne: tokenIs0, amountSpecified: -U(500), sqrtPriceLimitX96: tokenIs0 ? MIN : MAX }, settings, '0x'))
  assert.strictEqual((await usdc.balanceOf(alice.address)) - u0, qs[0], 'Uniswap seller gets exactly the ladder price less the book fee')
  assert.strictEqual(cash0 - (await book.inventory())[1], (U(500) * (ref0 * 9950n / 10000n)) / 10n ** 6n, 'paid from the top rung')
  assert.strictEqual((await book.ladder())[2][45], U(375), '75% back on offer')
  ok('selling 500 tokens on Uniswap hits the ladder: ' + E.formatUnits(qs[0], 6) + ' mUSDC, the same as selling in the book; 375 go back on offer')

  // buy with 300 mUSDC through Uniswap
  const qb = await book.quoteBuy(U(300), [])
  const t0 = await token.balanceOf(bob.address)
  await send(router.connect(bob).swap(key, { zeroForOne: !tokenIs0, amountSpecified: -U(300), sqrtPriceLimitX96: tokenIs0 ? MAX : MIN }, settings, '0x'))
  assert.strictEqual((await token.balanceOf(bob.address)) - t0, qb[0], 'Uniswap buyer gets what the book offers')
  ok('buying with 300 mUSDC on Uniswap takes the re-offered tokens at the reference price: ' + E.formatUnits(qb[0], 6) + ' tokens')

  await expectRevert(router.connect(bob).swap(key, { zeroForOne: !tokenIs0, amountSpecified: U(10), sqrtPriceLimitX96: tokenIs0 ? MAX : MIN }, settings, '0x'))
  ok('exact-output swaps are refused')

  assert.strictEqual(await token.balanceOf(mAddr), U(100000)); assert.strictEqual(await usdc.balanceOf(mAddr), U(100000))
  assert.strictEqual(await hook.floatOf(tAddr), U(100000)); assert.strictEqual(await hook.floatOf(uAddr), U(100000))
  assert.strictEqual(await token.balanceOf(hookAddr), 0n); assert.strictEqual(await usdc.balanceOf(hookAddr), 0n)
  ok('after the swaps the PoolManager holds exactly the float, untouched; the hook itself holds nothing')

  // the outflow limit holds through Uniswap too
  const left = await book.outflowLeft()
  const big = U(400000)
  await expectRevert(router.connect(alice).swap(key, { zeroForOne: tokenIs0, amountSpecified: -big, sqrtPriceLimitX96: tokenIs0 ? MIN : MAX }, settings, '0x'))
  assert.strictEqual(await book.outflowLeft(), left)
  ok('a sale larger than the ladder can take within its outflow limit is refused as a whole (no partial fill through Uniswap)')

  const g0 = await token.balanceOf(gp.address)
  await send(hook.removeFloat(tAddr, U(100000)))
  assert.strictEqual((await token.balanceOf(gp.address)) - g0, U(100000))
  ok('the owner takes the float back out in full')
  console.log('all ' + n + ' passed')
  process.exit(0)
})().catch((e) => { console.error('FAIL', e); process.exit(1) })
