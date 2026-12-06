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

  // ================= Hyperliquid-style: gas-less enable, signed orders through a relay =================
  // Dave has no trading account yet. His wallet signs one EnableTrading message; a fresh key in the
  // browser (0 ETH) signs orders; a relayer (here: stranger) submits everything and pays the gas.
  const relayer = stranger, afAddr = await af.getAddress(), cid = 421614
  const fdom = { name: 'PERMA Trading', version: '1', chainId: cid, verifyingContract: afAddr }
  const ENABLE = { EnableTrading: [{ name: 'owner', type: 'address' }, { name: 'key', type: 'address' }, { name: 'expiry', type: 'uint64' }, { name: 'volumeCap', type: 'uint128' },
    { name: 'maxPremiumBps', type: 'uint16' }, { name: 'maxDiscountBps', type: 'uint16' }, { name: 'label', type: 'bytes32' }, { name: 'nonce', type: 'uint256' }, { name: 'deadline', type: 'uint64' }] }
  const REVOKE = { RevokeKey: [{ name: 'owner', type: 'address' }, { name: 'key', type: 'address' }, { name: 'nonce', type: 'uint256' }, { name: 'deadline', type: 'uint64' }] }
  const ORDER = { Order: [{ name: 'kind', type: 'uint8' }, { name: 'fundIndex', type: 'uint256' }, { name: 'amount', type: 'uint256' }, { name: 'minOut', type: 'uint256' },
    { name: 'limitPrice', type: 'uint256' }, { name: 'nonce', type: 'uint256' }, { name: 'deadline', type: 'uint64' }] }
  const afR = at('TradingAccountFactory', afAddr, relayer)
  const ts = async () => (await provider.getBlock('latest')).timestamp
  const agent = E.Wallet.createRandom()
  const label = E.encodeBytes32String('MacBook · Chrome')
  let t0s = await ts()
  const g1 = { owner: dave.address, key: agent.address, expiry: t0s + 86400, volumeCap: U(40000), maxPremiumBps: 300, maxDiscountBps: 1000, label, nonce: 0, deadline: t0s + 600 }
  const sg1 = await dave.signTypedData(fdom, ENABLE, g1)
  assert.strictEqual(await af.enableDigest(g1), E.TypedDataEncoder.hash(fdom, ENABLE, g1), 'the wallet and the factory hash EnableTrading the same way')
  await reverts(afR.enableTradingBySig(Object.assign({}, g1, { volumeCap: U(4000000) }), sg1), 'not signed by the owner')
  const rcE = await send(afR.enableTradingBySig(g1, sg1))
  const dAddr = await af.accountOf(dave.address), dAcct = at('TradingAccount', dAddr, relayer)
  const ev = rcE.logs.map((l) => { try { return af.interface.parseLog(l) } catch (e) { return null } }).find((x) => x && x.name === 'KeyApproved')
  assert(dAddr !== E.ZeroAddress && (await dAcct.owner()) === dave.address, 'account created for Dave')
  assert.strictEqual(E.decodeBytes32String(ev.args.label), 'MacBook · Chrome')
  assert.strictEqual((await dAcct.sessions(agent.address)).volumeCap, U(40000))
  assert.strictEqual(await provider.getBalance(agent.address), 0n, 'the key holds no ETH')
  await reverts(afR.enableTradingBySig(g1, sg1), 'bad nonce')
  ok('gas-less enable: Dave signs one EnableTrading message (named "MacBook · Chrome"); a relayer submits it, the factory creates his account and starts the session; the key has 0 ETH; a changed cap or a replay is refused')

  const odom = { name: 'PERMA TradingAccount', version: '1', chainId: cid, verifyingContract: dAddr }
  let nonceSeq = 1000
  const order = async (kind, fundIndex, amount, extra = {}) => {
    const o = Object.assign({ kind, fundIndex, amount, minOut: 0n, limitPrice: 0n, nonce: nonceSeq++, deadline: (await ts()) + 30 }, extra)
    return { o, sig: await agent.signTypedData(odom, ORDER, o) }
  }
  await send(usdc.connect(dave).transfer(dAddr, U(60000)))
  const navD = await fund.navPerToken(), pD = await fund.marketPrice()
  if (pD > navD) await send(pool.connect(bob).swap(false, U(100000), 0, navD, bob.address, G))
  const b1 = await order(0, 0, U(15000))
  assert.strictEqual(await dAcct.orderDigest(b1.o), E.TypedDataEncoder.hash(odom, ORDER, b1.o), 'the browser and the account hash an Order the same way')
  const tD0 = await token.balanceOf(dAddr)
  await send(dAcct.executeSigned(b1.o, b1.sig, G))
  const tD1 = await token.balanceOf(dAddr), pD1 = await fund.marketPrice()
  assert(tD1 > tD0, 'tokens bought')
  assert(pD1 <= (await fund.navPerToken()) * 10300n / 10000n + 1000n, 'the signed order stops at NAV +3% too: ' + f6(pD1))
  assert.strictEqual(await provider.getBalance(agent.address), 0n)
  await reverts(dAcct.executeSigned(b1.o, b1.sig, G), 'nonce used')
  ok('a signed buy (key with 0 ETH, relayer pays gas) buys ' + f6(tD1 - tD0) + ' tokens and stops at the session\'s NAV +3% ($' + f6(pD1) + '); the same signature a second time is refused')

  const bad = await order(0, 0, U(100))
  await reverts(dAcct.executeSigned(Object.assign({}, bad.o, { amount: U(30000) }), bad.sig, G), 'no active session')
  const old = await order(1, 0, U(1), { deadline: (await ts()) - 1 })
  await reverts(dAcct.executeSigned(old.o, old.sig, G), 'order expired')
  const far = await order(1, 0, U(1), { deadline: (await ts()) + 2 * 86400 })
  await reverts(dAcct.executeSigned(far.o, far.sig, G), 'deadline too far')
  const big = await order(0, 0, U(30000))
  await reverts(dAcct.executeSigned(big.o, big.sig, G), 'session volume cap reached')
  const strange = await order(0, 0, U(100)); const forged = await E.Wallet.createRandom().signTypedData(odom, ORDER, strange.o)
  await reverts(dAcct.executeSigned(strange.o, forged, G), 'no active session')
  ok('a changed amount, an expired order, a deadline more than a day ahead, an order above the volume cap and a signature of an unknown key are all refused')

  const s1 = await order(1, 0, tD1 / 4n)
  await send(dAcct.executeSigned(s1.o, s1.sig, G))
  const later = await order(1, 0, U(1))
  const cx = await order(5, 0, BigInt(later.o.nonce))
  await send(dAcct.executeSigned(cx.o, cx.sig, G))
  await reverts(dAcct.executeSigned(later.o, later.sig, G), 'nonce used')
  const rU0 = await usdc.balanceOf(relayer.address), dU0 = await usdc.balanceOf(dave.address)
  const w1 = await order(3, E.MaxUint256, U(5000))
  await send(dAcct.executeSigned(w1.o, w1.sig, G))
  assert.strictEqual((await usdc.balanceOf(dave.address)) - dU0, U(5000)); assert.strictEqual(await usdc.balanceOf(relayer.address), rU0)
  const wt = await order(3, 0, await token.balanceOf(dAddr))
  await send(dAcct.executeSigned(wt.o, wt.sig, G))
  assert.strictEqual(await token.balanceOf(dAddr), 0n)
  ok('a signed sell; a signed cancel voids a signed order before it is sent; signed withdrawals of mUSDC and tokens go to Dave only, the relayer gets nothing')

  await reverts(dAcct.startSessionFor(relayer.address, (await ts()) + 100, U(1), 0, 0), 'only factory')
  t0s = await ts()
  const rv = { owner: dave.address, key: agent.address, nonce: 1, deadline: t0s + 600 }
  const sgR = await dave.signTypedData(fdom, REVOKE, rv)
  assert.strictEqual(await af.revokeDigest(rv.owner, rv.key, rv.nonce, rv.deadline), E.TypedDataEncoder.hash(fdom, REVOKE, rv))
  await send(afR.revokeKeyBySig(rv.owner, rv.key, rv.nonce, rv.deadline, sgR))
  const after = await order(0, 0, U(10))
  await reverts(dAcct.executeSigned(after.o, after.sig, G), 'no active session')
  const agent2 = E.Wallet.createRandom()
  const g2 = Object.assign({}, g1, { key: agent2.address, label: E.encodeBytes32String('Phone'), nonce: 2, deadline: t0s + 600, expiry: t0s + 3600 })
  await send(afR.enableTradingBySig(g2, await dave.signTypedData(fdom, ENABLE, g2)))
  assert.strictEqual(await af.accountOf(dave.address), dAddr, 'same account')
  assert((await dAcct.sessions(agent2.address)).expiry > 0n && (await dAcct.sessions(agent.address)).expiry === 0n)
  ok('gas-less revoke: Dave signs RevokeKey, the old key can no longer trade; a second key ("Phone") is approved on the same account by signature; only the factory can start sessions for the owner')
  console.log('# ' + n + ' checks passed')
})().catch((e) => { console.error(e); process.exit(1) })
