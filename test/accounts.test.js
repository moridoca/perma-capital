// Vaults and trading accounts trade in the sub-fund's Uniswap v4 pool (no order book).
// Real v4-core PoolManager, the real factory and deployers, Hardhat (cancun).
const assert = require('assert')
const { deployUniswap, linkLib } = require('./uniswap-local')
const hre = require('hardhat'), { ethers: E } = require('ethers'), fs = require('fs'), path = require('path')
const ART = JSON.parse(fs.readFileSync(path.join(__dirname, 'artifacts.json'), 'utf8'))
const U = (n) => E.parseUnits(String(n), 6), f6 = (x) => Number(E.formatUnits(x, 6)).toLocaleString('en-US', { maximumFractionDigits: 4 })
const YEAR = 31536000, VOTE = 604800, LOCK = 3600
const G = { gasLimit: 3000000 } // gas estimates come out too low for nested PoolManager calls (63/64 rule)
let n = 0
const ok = (s) => console.log('ok ' + String(++n).padStart(2) + ' - ' + s)
const reverts = async (p, text) => {
  try { await (await p).wait() } catch (e) {
    const s = String(e.shortMessage || e.message) + JSON.stringify(e.revert || '') + String(e.data || '') + JSON.stringify(e.error || e.info || '')
    if (text) assert(s.includes(text) || s.includes(E.id(text + '()').slice(0, 10)) || s.includes(Buffer.from(text).toString('hex')), 'reverted differently: ' + s.slice(0, 300))
    return
  }
  assert.fail('expected a revert: ' + text)
}

;(async () => {
  const provider = new E.BrowserProvider(hre.network.provider, 421614)
  provider.pollingInterval = 50
  const accts = await provider.listAccounts()
  const [gp, alice, bob, carol, dave, eve] = accts, key = accts[7], stranger = accts[8]
  const deploy = async (name, args, from = gp) => { const c = await new E.ContractFactory(ART[name].abi, ART[name].bytecode, from).deploy(...args); await c.waitForDeployment(); return c }
  const at = (name, a, from = gp) => new E.Contract(a, ART[name].abi, from)
  const send = async (p) => (await p).wait()
  const warp = async (s) => { await hre.network.provider.send('evm_increaseTime', [s]); await hre.network.provider.send('evm_mine', []) }

  const usdc = await deploy('MockUSDC', [])
  const manager = await deploy('PoolManager', [gp.address])
  const components = await deploy('ComponentDeployer', [])
  const fundDeployer = await deploy('SubFundDeployer', [await components.getAddress(), await manager.getAddress()])
  const umbrella = await deploy('UmbrellaFactory', [await usdc.getAddress(), await fundDeployer.getAddress(), YEAR, VOTE])
  await send(umbrella.createSubFund('Perma Buyout', 'pBUY'))
  const ov = await umbrella.overview(0)
  const fund = at('SubFund', ov[1]), token = at('FundToken', ov[2]), pool = at('FundPool', ov[3])
  const fAddr = await fund.getAddress(), pAddr = await pool.getAddress(), uAddr = await umbrella.getAddress()
  for (const a of [gp, alice, bob, carol, dave, eve]) {
    await send(usdc.mint(a.address, U(2000000)))
    for (const s of [fAddr, pAddr]) { await send(usdc.connect(a).approve(s, E.MaxUint256)); await send(token.connect(a).approve(s, E.MaxUint256)) }
  }
  await send(fund.connect(alice).buy(U(500000))); await send(fund.connect(bob).buy(U(500000)))
  await send(fund.closeSale())

  // ================= vaults =================
  const uni = await deployUniswap(gp, await manager.getAddress())
  const vlib = await deploy('VaultUniswap', [])
  const vimpl = await new E.ContractFactory(ART.Vault.abi, linkLib(ART.Vault.bytecode, await vlib.getAddress()), gp).deploy(); await vimpl.waitForDeployment()
  const vf = await deploy('VaultFactory', [uAddr, await vimpl.getAddress(), LOCK, [uni.positionManager, uni.universalRouter, uni.permit2]])
  await send(usdc.connect(eve).approve(await vf.getAddress(), E.MaxUint256))
  // a vault that keeps an optional band of NAV -55% .. +5% (by default a vault is free, NAV only a reference)
  const dc = await vf.defaultConfig()
  await send(vf.connect(eve).createWithConfig('Pool Value', 'buys below NAV, sells above', U(10000), [dc[0], dc[1], dc[2], 500, 5500, dc[5], dc[6], dc[7], dc[8], dc[9], dc[10], dc[11]], G))
  const vault = at('Vault', await vf.vaults(0), eve), vAddr = await vault.getAddress()
  await send(usdc.connect(carol).approve(vAddr, E.MaxUint256))
  await send(vault.connect(carol).deposit(U(50000), 0))
  ok('Eve opens a vault with 10,000 mUSDC, Carol deposits 50,000 (vault value ' + f6(await vault.value()) + ')')

  const nav0 = await fund.navPerToken()
  await reverts(vault.connect(carol).buy(0, U(1000), 0, 0, G), 'only the leader')
  // Trades go through Uniswap's Universal Router, whose v4 swaps have no price limit: a trade that would take the
  // price past the vault's band is undone whole.
  await reverts(vault.buy(0, U(40000), 0, 0, G), 'price beyond limit')
  await send(vault.buy(0, U(5000), 0, 0, G))
  const pAfter = await fund.marketPrice(), tok = await vault.tokensTotal(0), cashV = await vault.cashTotal()
  const spent = U(60000) - cashV
  assert(spent === U(5000), 'all of it spent: ' + f6(spent))
  assert(pAfter <= nav0 * 10500n / 10000n, 'inside NAV +5%: ' + f6(pAfter))
  assert.strictEqual(await usdc.balanceOf(pAddr), 0n, 'FundPool keeps nothing')
  ok('trades go through Uniswap\'s Universal Router: 40,000 would take the price past NAV +5% and is undone whole (v4 swaps have no price limit); 5,000 buys ' + f6(tok) + ' tokens, price $' + f6(pAfter))

  await reverts(vault.sell(0, tok / 4n, 0, pAfter + 1n, G), 'price beyond limit')
  await send(vault.sell(0, tok / 4n, 0, 1n, G))
  const pS = await fund.marketPrice()
  assert(pS < pAfter, 'the sale lowered the price: ' + f6(pS))
  ok('a sell whose limit it would cross is undone; with a limit it stays above, a quarter of the tokens sells ($' + f6(pAfter) + ' -> $' + f6(pS) + ')')

  // the vault as an LP manager: a mUSDC range below the price that buys as the price falls
  const navL = await fund.navPerToken()
  await reverts(vault.addLiquidity(0, 0, U(10000), 0, navL * 90n / 100n, navL * 120n / 100n, G), 'outside band')
  await reverts(vault.connect(carol).addLiquidity(0, 0, U(10000), 0, navL * 90n / 100n, navL * 99n / 100n, G), 'only the leader')
  const v0 = await vault.value(), cV0 = await usdc.balanceOf(vAddr)
  await send(vault.addLiquidity(0, 0, U(15000), 0, navL * 90n / 100n, navL * 99n / 100n, G))
  const lr = await vault.liquidityRanges()
  assert.strictEqual(lr[0].length, 1); assert(lr[5][0] > U(14000) && lr[6][0] === 0n, 'mUSDC only: ' + f6(lr[5][0]))
  assert(cV0 - (await usdc.balanceOf(vAddr)) <= U(15000))
  const v1 = await vault.value(); assert(v1 + 2n >= v0 && v1 <= v0 + 2n, 'value unchanged: ' + f6(v0) + ' -> ' + f6(v1))
  const posm = new E.Contract(uni.positionManager, ['function ownerOf(uint256) view returns (address)'], gp)
  assert.strictEqual(await posm.ownerOf(lr[1][0]), vAddr, 'the vault owns the position NFT')
  ok('the leader puts ' + f6(lr[5][0]) + ' mUSDC of the vault into a range $' + f6(lr[2][0]) + '-$' + f6(lr[3][0]) + ' (NAV -10% to -1%) as Uniswap position NFT #' + lr[1][0] + ' owned by the vault; vault value unchanged; a range reaching above NAV +5% and a non-leader are refused')

  // Bob dumps: the market falls far below NAV, through the vault's range; the vault's sells would stop at NAV -55%
  await send(pool.connect(bob).swap(false, U(60000), 0, 0, bob.address, G))
  const pLow = await fund.marketPrice()
  const lr2 = await vault.liquidityRanges()
  assert(lr2[6][0] > U(10000) && lr2[5][0] < U(100), 'the range bought: ' + f6(lr2[6][0]))
  const fu0 = await usdc.balanceOf(vAddr), ft0 = await token.balanceOf(vAddr)
  await send(vault.connect(dave).collectDividends(G))
  const feeT = (await token.balanceOf(vAddr)) - ft0
  assert(feeT > 0n, 'fees in tokens from Bob\'s sale')
  ok('Bob\'s sale goes through the range: it now holds ' + f6(lr2[6][0]) + ' tokens bought on the way down; anyone collects its fees into the vault (' + f6(feeT) + ' tokens, ' + f6((await usdc.balanceOf(vAddr)) - fu0) + ' mUSDC)')
  await reverts(vault.connect(carol).redeem(U(1000), 0, G), 'deposit still locked')
  await warp(LOCK + 1)
  const cU0 = await usdc.balanceOf(carol.address), cT0 = await token.balanceOf(carol.address), tV0 = await vault.tokensTotal(0), sh = await vault.balanceOf(carol.address)
  const liqBefore = (await vault.liquidityRanges())[4][0], supBefore = await vault.totalSupply()
  await send(vault.connect(carol).redeem(sh / 2n, 0, G))
  const liqAfter = (await vault.liquidityRanges())[4][0]
  const expect = liqBefore - liqBefore * (sh / 2n) / supBefore
  assert(liqAfter >= expect - 2n && liqAfter <= expect + liqBefore / 50n, 'the range shrank by about Carol\'s fraction: ' + liqBefore + ' -> ' + liqAfter)
  const gotU = (await usdc.balanceOf(carol.address)) - cU0, gotT = (await token.balanceOf(carol.address)) - cT0
  const pR = await fund.marketPrice()
  assert(gotU > 0n)
  const floor = (await fund.navPerToken()) * 4500n / 10000n
  if (pLow < floor) assert(pR === pLow && gotT > 0n, 'below the floor nothing is sold, tokens go out')
  else assert(pR >= floor - 1000n, 'redemption sales stop at NAV -55%: ' + f6(pR))
  ok('after Bob\'s sale (price $' + f6(pLow) + ') Carol redeems half her shares: the same fraction of the range comes out of the pool; ' + f6(gotU) + ' mUSDC' + (gotT > 0n ? ' and ' + f6(gotT) + ' tokens the pool did not take above NAV -55%' : '') + '; vault tokens ' + f6(tV0) + ' -> ' + f6(await vault.tokensTotal(0)))

  await reverts(vault.close(G), 'liquidity open')
  await send(vault.removeLiquidity(0, (1n << 128n) - 1n, G))
  assert.strictEqual((await vault.liquidityRanges())[0].length, 0)
  await reverts(vault.close(G), 'tokens held')
  // buyers return so the leader can sell out above the floor
  await send(pool.connect(dave).swap(true, U(150000), 0, nav0, dave.address, G))
  await send(vault.sell(0, await vault.tokensTotal(0), 0, 0, G))
  if ((await vault.tokensTotal(0)) >= U(1)) await send(vault.sell(0, await vault.tokensTotal(0), 0, 0, G))
  await send(vault.close(G))
  const cU1 = await usdc.balanceOf(carol.address)
  await send(vault.connect(carol).redeem(await vault.balanceOf(carol.address), 0, G))
  await send(vault.redeem(await vault.balanceOf(eve.address), 0, G))
  assert.strictEqual(await vault.totalSupply(), 0n)
  ok('the leader takes the range out (no notice), sells out and closes; Carol (' + f6((await usdc.balanceOf(carol.address)) - cU1) + ' mUSDC) and Eve withdraw everything; vault empty')

  // ================= trading accounts =================
  const af = await deploy('TradingAccountFactory', [uAddr])
  const now = (await provider.getBlock('latest')).timestamp
  await send(af.connect(carol).create(key.address, now + 86400, U(30000), 200, 500, { value: E.parseEther('0.01') }))
  const acct = at('TradingAccount', await af.accountOf(carol.address), key), aAddr = await acct.getAddress()
  await send(usdc.connect(carol).transfer(aAddr, U(50000)))
  const navA = await fund.navPerToken(), pA0 = await fund.marketPrice()
  // bring the market down to NAV first, so the session's NAV +2% cap is above the price
  if (pA0 > navA) await send(pool.connect(bob).swap(false, U(100000), 0, navA, bob.address, G))
  await send(acct.buyInPool(0, U(20000), 0, 0, G))
  const pK = await fund.marketPrice(), navK = await fund.navPerToken()
  assert(pK <= navA * 10200n / 10000n + 1000n, 'the session key\'s buy stops at NAV +2%: ' + f6(pK))
  const tA = await token.balanceOf(aAddr)
  ok('Carol\'s session key buys without a wallet pop-up: the pool stops at NAV +2% ($' + f6(pK) + '), ' + f6(tA) + ' tokens; unspent mUSDC stays in the account')

  await reverts(acct.buyInPool(0, U(20000), 0, 0, G), 'session volume cap reached')
  await send(acct.sellInPool(0, tA / 10n, 0, 0, G))
  await reverts(acct.connect(stranger).sellInPool(0, 1n, 0, 0, G), 'no active session')
  const k0 = await usdc.balanceOf(key.address), c0 = await usdc.balanceOf(carol.address)
  await send(acct.withdrawToOwner(await usdc.getAddress(), U(1000)))
  assert.strictEqual(await usdc.balanceOf(key.address), k0); assert.strictEqual((await usdc.balanceOf(carol.address)) - c0, U(1000))
  ok('the key stays within its 30,000 mUSDC volume cap, a stranger cannot trade, and a withdrawal can only go to Carol')

  // the owner trades without the session's limits, also two trades in one batch
  const iface = new E.Interface(ART.TradingAccount.abi)
  const t1 = await token.balanceOf(aAddr)
  await send(acct.connect(carol).batch([
    iface.encodeFunctionData('sellInPool', [0, t1 / 2n, 0, 0]),
    iface.encodeFunctionData('buyInPool', [0, U(1000), 0, 0]),
  ], G))
  await send(acct.connect(carol).endSession(key.address))
  await reverts(acct.sellInPool(0, 1n, 0, 0, G), 'no active session')
  ok('Carol batches a sell and a buy in one transaction without limits, then ends the session; the key can no longer trade')
  console.log('# ' + n + ' checks passed')
})().catch((e) => { console.error(e); process.exit(1) })
