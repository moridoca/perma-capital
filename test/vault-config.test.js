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


  // ================= configurable vaults =================
  const uni = await deployUniswap(gp, await manager.getAddress())
  const vlib = await deploy('VaultUniswap', [])
  const impl = await new E.ContractFactory(ART.Vault.abi, linkLib(ART.Vault.bytecode, await vlib.getAddress()), gp).deploy(); await impl.waitForDeployment()
  const vf = await deploy('VaultFactory', [uAddr, await impl.getAddress(), LOCK, [uni.positionManager, uni.universalRouter, uni.permit2]])
  const vfAddr = await vf.getAddress()
  for (const a of [gp, alice, bob, carol, dave, eve]) await send(usdc.connect(a).approve(vfAddr, E.MaxUint256))
  const cfg = (o) => { const d = { profitShareBps: 1000, leaderMinBps: 500, lockSeconds: LOCK, maxPremiumBps: 500, maxDiscountBps: 5500, maxRanges: 8, fundMask: 0, depositCap: 0, minDeposit: U(1), allowlist: false, hooks: E.ZeroAddress }; return Object.assign(d, o) }
  const open = async (who, name, amount, c) => {
    await send(c ? vf.connect(who).createWithConfig(name, '', amount, c, G) : vf.connect(who).create(name, '', amount, G))
    const v = at('Vault', await vf.vaults((await vf.count()) - 1n), who)
    for (const a of [carol, dave, eve, stranger]) await send(usdc.connect(a).approve(await v.getAddress(), E.MaxUint256)).catch(() => {})
    return v
  }

  const v0 = await open(eve, 'Plain', U(1000))
  const c0 = await v0.config()
  assert.equal(c0.profitShareBps, 1000n); assert.equal(c0.leaderMinBps, 500n); assert.equal(c0.maxRanges, 8n); assert.equal(c0.hooks, E.ZeroAddress)
  await reverts(impl.initialize(uAddr, eve.address, 'x', '', cfg({})), 'already initialized')
  await reverts(v0.initialize(uAddr, eve.address, 'x', '', cfg({})), 'already initialized')
  ok('create() opens a clone of the one Vault implementation with Hyperliquid\'s terms (10% profit share, leader 5%, NAV -55%..+5%, 8 positions); neither the implementation nor a clone can be initialized again')

  await reverts(vf.connect(eve).createWithConfig('Bad', '', U(1000), cfg({ profitShareBps: 6000 }), G), 'profit share above 50%')
  await reverts(vf.connect(eve).createWithConfig('Bad', '', U(1000), cfg({ maxPremiumBps: 600 }), G), 'band beyond NAV')
  await reverts(vf.connect(eve).createWithConfig('Bad', '', U(1000), cfg({ maxDiscountBps: 6000 }), G), 'band beyond NAV')
  await reverts(vf.connect(eve).createWithConfig('Bad', '', U(1000), cfg({ maxRanges: 0 }), G), '1 to 8 positions')
  await reverts(vf.connect(eve).createWithConfig('Bad', '', U(1000), cfg({ leaderMinBps: 50 }), G), 'leader share 1% to 50%')
  await reverts(vf.connect(eve).createWithConfig('Bad', '', U(1000), cfg({ lockSeconds: 31 * 86400 }), G), 'lock above 30 days')
  await reverts(vf.connect(eve).createWithConfig('Bad', '', U(1000), cfg({ depositCap: U(500) }), G), 'deposit cap')
  ok('a configuration beyond the protocol\'s limits is refused: profit share above 50%, a band wider than NAV -55%..+5%, 0 positions, leader below 1%, lock above 30 days, a cap below the first deposit')

  const v1 = await open(eve, 'Tight', U(10000), cfg({ profitShareBps: 2000, leaderMinBps: 3000, maxPremiumBps: 200, maxDiscountBps: 1000, maxRanges: 1, depositCap: U(40000), minDeposit: U(1000), allowlist: true }))
  await reverts(v1.connect(carol).deposit(U(5000), 0, G), 'not on the allowlist')
  await reverts(v1.connect(carol).setAllowed([carol.address], true, G), 'only the leader')
  await send(v1.setAllowed([carol.address, dave.address], true, G))
  await reverts(v1.connect(carol).deposit(U(500), 0, G), 'below the minimum deposit')
  await send(v1.connect(carol).deposit(U(20000), 0, G))
  await reverts(v1.connect(dave).deposit(U(15000), 0, G), 'above the deposit cap')
  await reverts(v1.connect(dave).deposit(U(9000), 0, G), 'leader below min share')
  await send(v1.connect(dave).deposit(U(3000), 0, G))
  await reverts(v1.connect(carol).transfer(stranger.address, U(1), G), 'receiver not allowed')
  await send(v1.connect(carol).transfer(dave.address, U(1), G))
  ok('a vault with an allowlist, a 1,000 minimum, a 40,000 cap and the leader at 30% at least: a stranger and too small, too large or leader-diluting deposits are refused; shares pass only to allowed addresses')

  const nav = await fund.navPerToken()
  await reverts(v1.buy(0, U(30000), 0, 0, G), 'price beyond limit')
  await send(v1.buy(0, U(3000), 0, 0, G))
  const px1 = await fund.marketPrice()
  assert(px1 <= (nav * 10200n) / 10000n, 'buy inside NAV +2%: ' + f6(px1) + ' vs NAV ' + f6(nav))
  await reverts(v1.addLiquidity(0, U(1000), 0, (nav * 95n) / 100n, (nav * 103n) / 100n, G), 'range outside NAV band')
  await reverts(v1.addLiquidity(0, U(1000), 0, (nav * 85n) / 100n, (nav * 99n) / 100n, G), 'range outside NAV band')
  await send(v1.addLiquidity(0, U(1000), 0, (nav * 92n) / 100n, (nav * 99n) / 100n, G))
  await reverts(v1.addLiquidity(0, U(1000), 0, (nav * 92n) / 100n, (nav * 98n) / 100n, G), 'too many ranges')
  const l0 = (await v1.liquidityRanges())[4][0]
  await send(v1.increaseLiquidity(0, U(1000), 0, G))
  const lr1 = await v1.liquidityRanges()
  assert(lr1[0].length === 1 && lr1[4][0] > l0 * 19n / 10n, 'the same position grew: ' + l0 + ' -> ' + lr1[4][0])
  ok('its band NAV -10%..+2%: a buy that would go past it is undone, a smaller one leaves the price at $' + f6(px1) + ' (NAV $' + f6(nav) + '), ranges outside the band are refused, only one position at a time, and that position can be increased on its own ticks (Uniswap INCREASE_LIQUIDITY)')

  const v2 = await open(eve, 'Other fund only', U(1000), cfg({ fundMask: 2 }))
  await reverts(v2.buy(0, U(100), 0, 0, G), 'sub-fund not allowed')
  ok('a vault limited to sub-fund 1 cannot trade sub-fund 0')

  const hook = await deploy('GuardedVaultHook', [U(5000), 300])
  const v3 = await open(eve, 'Hooked', U(2000), cfg({ hooks: await hook.getAddress() }))
  assert.equal(await v3.hookFlags(), 1n + 16n + 128n + 512n)
  await reverts(v3.connect(carol).deposit(U(6000), 0, G), 'above the limit per depositor')
  await send(v3.connect(carol).deposit(U(4000), 0, G))
  await reverts(v3.connect(carol).deposit(U(2000), 0, G), 'above the limit per depositor')
  await send(v3.buy(0, U(500), 0, 0, G))
  await reverts(v3.buy(0, U(500), 0, 0, G), 'trade cooldown')
  await warp(301)
  await send(v3.buy(0, U(500), 0, 0, G))
  await send(v3.addLiquidity(0, U(500), 0, (nav * 80n) / 100n, (nav * 95n) / 100n, G))
  await send(v3.removeLiquidity(0, (1n << 128n) - 1n, G))
  assert.equal(await hook.trades(await v3.getAddress()), 2n); assert.equal(await hook.liquidityChanges(await v3.getAddress()), 2n)
  ok('a hook (GuardedVaultHook) limits each depositor to 5,000 in total and the vault to one trade per 5 minutes, and counts its trades (2) and liquidity changes (2)')

  const bad = await deploy('RefusingVaultHook', [])
  const v4 = await open(eve, 'Refusing', U(2000), cfg({ hooks: await bad.getAddress() }))
  await reverts(v4.connect(carol).deposit(U(1000), 0, G), 'Hook: refused')
  await reverts(v4.buy(0, U(100), 0, 0, G), 'Hook: refused')
  await warp(LOCK + 1)
  const e0 = await usdc.balanceOf(eve.address)
  await send(v4.redeem(U(1000), 0, G))
  assert((await usdc.balanceOf(eve.address)) - e0 >= U(999))
  ok('a hook that refuses everything stops deposits and trades, but not a withdrawal: the vault only tells it, and ' + f6((await usdc.balanceOf(eve.address)) - e0) + ' mUSDC come out')

  console.log('# ' + n + ' checks passed')
  process.exit(0)
})().catch((e) => { console.error(e); process.exit(1) })
