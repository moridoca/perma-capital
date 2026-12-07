// Holders change the fund by vote: (1) the four listed settings, each within its bounds, and (2) a move
// of the whole fund to a new version (a new SubFund), with a waiting period, after which holders swap
// their tokens 1:1. Real v4-core PoolManager, the real factory and deployers, Hardhat (cancun).
const assert = require('assert')
const hre = require('hardhat'), { ethers: E } = require('ethers'), fs = require('fs'), path = require('path')
const ART = JSON.parse(fs.readFileSync(path.join(__dirname, 'artifacts.json'), 'utf8'))
const U = (n) => E.parseUnits(String(n), 6), f6 = (x) => Number(E.formatUnits(x, 6)).toLocaleString('en-US', { maximumFractionDigits: 4 })
const YEAR = 31536000, VOTE = 604800, DAY = 86400
let n = 0
const ok = (s) => console.log('ok ' + String(++n).padStart(2) + ' - ' + s)
const reverts = async (p, text) => {
  try { await (await p).wait() } catch (e) {
    const s = String(e.shortMessage || e.message) + JSON.stringify(e.revert || '') + String(e.data || '') + JSON.stringify(e.error || e.info || '')
    if (text) assert(s.includes(text) || s.includes(E.id(text + '()').slice(0, 10)), 'reverted differently: ' + s.slice(0, 300))
    return
  }
  assert.fail('expected a revert: ' + text)
}
// a within b by at most `bps` basis points of b
const near = (a, b, bps) => { const d = a > b ? a - b : b - a; return d * 10000n <= b * BigInt(bps) }

;(async () => {
  const provider = new E.BrowserProvider(hre.network.provider, 421614)
  provider.pollingInterval = 50
  const accts = await provider.listAccounts()
  const [gp, alice, bob, carol, dave, eve] = accts
  const deploy = async (name, args) => { const c = await new E.ContractFactory(ART[name].abi, ART[name].bytecode, gp).deploy(...args); await c.waitForDeployment(); return c }
  const at = (name, a) => new E.Contract(a, ART[name].abi, gp)
  const send = async (p) => (await p).wait()
  const G = { gasLimit: 1500000 }, BIG = { gasLimit: 12000000 } // the move drains one pool and seeds another in one transaction
  const warp = async (s) => { await hre.network.provider.send('evm_increaseTime', [s]); await hre.network.provider.send('evm_mine', []) }

  const usdc = await deploy('MockUSDC', [])
  const manager = await deploy('PoolManager', [gp.address])
  const components = await deploy('ComponentDeployer', [])
  const fundDeployer = await deploy('SubFundDeployer', [await components.getAddress(), await manager.getAddress()])
  const umbrella = await deploy('UmbrellaFactory', [await usdc.getAddress(), await fundDeployer.getAddress(), YEAR, VOTE])
  await send(umbrella.createSubFund('Perma Buyout', 'pBUY'))
  const ov0 = await umbrella.overview(0)
  const fund = at('SubFund', ov0[1]), token = at('FundToken', ov0[2]), pool = at('FundPool', ov0[3])
  const fAddr = await fund.getAddress(), pAddr = await pool.getAddress()
  for (const a of [gp, alice, bob, carol, dave, eve]) {
    await send(usdc.mint(a.address, U(2000000)))
    for (const s of [fAddr, pAddr]) { await send(usdc.connect(a).approve(s, E.MaxUint256)); await send(token.connect(a).approve(s, E.MaxUint256)) }
  }
  assert.strictEqual(await fund.ops(), await components.ops(), 'the fund runs the pool steps of its own ComponentDeployer')
  await send(fund.connect(alice).buy(U(400000))); await send(fund.connect(bob).buy(U(300000))); await send(fund.connect(carol).buy(U(300000)))
  await send(fund.closeSale())
  assert.strictEqual(await pool.positionCount(), 2n)
  ok('sale of 1,000,000 tokens closed; the pool is seeded through FundOps as before')

  const vote = async (f, who) => {
    const id = await f.issueProposalId()
    for (const [w, amt] of who) await send(f.connect(w).voteIssuance(amt))
    return id
  }
  const back = async (f, id, who) => { for (const [w] of who) await send(f.connect(w).withdrawIssuanceVotes(id)) }
  const AC = [[alice, U(400000)], [carol, U(300000)]], AB = [[alice, U(400000)], [bob, U(300000)]]

  // ---------- (1) settings by vote, each within fixed bounds ----------
  assert.strictEqual(await fund.MAX_DEPLOY_BPS(), 2500n); assert.strictEqual(await fund.FEE_BPS_PER_YEAR(), 200n)
  assert.strictEqual(await fund.APPROVAL_THRESHOLD_BPS(), 5000n); assert.strictEqual(await fund.VOTING_PERIOD(), BigInt(VOTE))
  await reverts(fund.connect(alice).proposeSetting(0, 1000), 'only GP')
  for (const [id, v] of [[0, 499], [0, 5001], [1, DAY - 1], [1, YEAR / 12 + 1], [2, 201], [3, 4999], [3, 8001], [4, 1]]) {
    assert(!(await fund.settingAllowed(id, v)), 'setting ' + id + ' = ' + v + ' must be out of bounds')
    await reverts(fund.proposeSetting(id, v), 'setting out of bounds')
  }
  ok('settings: only the GP proposes, and only inside the bounds (deployment limit 5-50%, voting period a day to a month, fee at most 2%, threshold 50-80%)')

  await send(fund.proposeSetting(0, 1000))
  assert.strictEqual(await fund.issueKind(), 4n)
  await reverts(fund.executeIssuance(), 'threshold not reached')
  let id = await vote(fund, AC); await send(fund.executeIssuance()); await back(fund, id, AC)
  assert.strictEqual(await fund.MAX_DEPLOY_BPS(), 1000n)
  const T = '0x000000000000000000000000000000000000dEaD'
  const na = await fund.netAssets()
  await reverts(fund.deployCapital(T, (na * 1001n) / 10000n, 'too big'), 'above the deployment limit')
  await send(fund.deployCapital(T, U(50000), 'deal 1'))
  await warp(VOTE + 1)
  await send(fund.executeDeployment())
  assert.strictEqual(await fund.investedValue(), U(50000))
  ok('holders lower the deployment limit to 10%: a deployment above 10% of net assets is refused, one of 5% goes through')

  await send(fund.proposeSetting(3, 6000))
  id = await vote(fund, AC); await send(fund.executeIssuance()); await back(fund, id, AC)
  assert.strictEqual(await fund.APPROVAL_THRESHOLD_BPS(), 6000n)
  await send(fund.proposeSetting(2, 100))
  await send(fund.connect(alice).voteIssuance(U(400000)))
  await reverts(fund.executeIssuance(), 'threshold not reached')
  await send(fund.connect(bob).voteIssuance(U(300000)))
  id = await fund.issueProposalId(); await send(fund.executeIssuance()); await back(fund, id, AB)
  assert.strictEqual(await fund.FEE_BPS_PER_YEAR(), 100n)
  const g0 = await token.balanceOf(gp.address)
  await warp(YEAR)
  await send(fund.mintManagementFee())
  assert.strictEqual((await token.balanceOf(gp.address)) - g0, U(10000), 'the fee is now 1% of initial supply')
  ok('holders raise the threshold to 60% (40% alone no longer passes) and lower the fee to 1%: the next tranche is 10,000 tokens')

  await send(fund.proposeSetting(1, 2 * DAY))
  id = await vote(fund, AB); await send(fund.executeIssuance()); await back(fund, id, AB)
  assert.strictEqual(await fund.VOTING_PERIOD(), BigInt(2 * DAY))
  await send(fund.proposeSetting(0, 1000))
  const blk = await provider.getBlock('latest')
  assert.strictEqual(await fund.issueDeadline(), BigInt(blk.timestamp + 2 * DAY), 'a new vote runs two days')
  await send(fund.cancelProposal())
  ok('holders shorten the voting period to two days: the next vote closes after two days')

  // ---------- (2) moving to a new version ----------
  await send(umbrella.createSubFund('Perma Buyout v2', 'pBUY2'))
  const ov1 = await umbrella.overview(1)
  const fund2 = at('SubFund', ov1[1]), token2 = at('FundToken', ov1[2]), pool2 = at('FundPool', ov1[3])
  const f2Addr = await fund2.getAddress(), p2Addr = await pool2.getAddress()
  for (const a of [gp, alice, bob, carol, dave, eve]) {
    await send(token.connect(a).approve(f2Addr, E.MaxUint256)); await send(token2.connect(a).approve(f2Addr, E.MaxUint256))
    await send(usdc.connect(a).approve(p2Addr, E.MaxUint256)); await send(token2.connect(a).approve(p2Addr, E.MaxUint256))
  }
  await reverts(fund2.connect(alice).expectMigration(fAddr), 'only GP')
  await send(fund2.expectMigration(fAddr))
  assert.strictEqual(await fund2.predecessor(), fAddr)
  await reverts(fund2.connect(dave).buy(U(1)), 'sale closed')
  await reverts(fund2.connect(eve).receiveMigration([0, 0, 0, 0, 0, 0, 0, 0, 0], [0, 0, 0, 0]), 'not the predecessor')
  ok('version 2 is a new sub-fund; its GP points it at the old fund before any sale, which closes its sale to buyers; nobody else can hand it records')

  // trading, fees and an LP next to the fund in the old pool
  await send(pool.connect(dave).swap(true, U(20000), 0, 0, dave.address, G))
  await send(pool.connect(eve).provide(U(20000), 0, U(0.85), U(0.98), G))
  const ePos = (await pool.positionCount()) - 1n
  await send(fund.connect(eve).collectFees())
  assert((await fund.surplus()) > 0n)
  // a deployment held by a veto: the locked veto tokens must survive a fee collection (they count as escrow now)
  await send(fund.deployCapital(T, U(10000), 'deal 2'))
  await send(fund.connect(carol).vetoDeployment(U(10000)))
  const vetoId = await fund.deployId()
  await send(pool.connect(dave).swap(true, U(5000), 0, 0, dave.address, G))
  await send(fund.connect(eve).collectFees())
  assert.strictEqual(await token.balanceOf(fAddr), U(10000), 'veto tokens untouched by the fee collection')
  ok('veto tokens locked in the fund now count as escrow: a fee collection does not burn them')

  // approve, cancel, approve again
  await reverts(fund.connect(alice).proposeMigration(f2Addr, 'v2'), 'only GP')
  await reverts(fund.proposeMigration(fAddr, 'self'), 'invalid new version')
  await send(fund.proposeMigration(f2Addr, 'Version 2'))
  assert.strictEqual(await fund.issueKind(), 5n)
  id = await vote(fund, AB); await send(fund.executeIssuance()); await back(fund, id, AB)
  assert.strictEqual(await fund.migrationTarget(), f2Addr)
  await reverts(fund.connect(alice).cancelMigration(), 'only GP')
  await send(fund.cancelMigration())
  await reverts(fund.migrate(), 'no move ready')
  await send(fund.proposeMigration(f2Addr, 'Version 2'))
  id = await vote(fund, AB)
  const rcM = await send(fund.executeIssuance())
  await back(fund, id, AB)
  const ready = await fund.migrationReadyAt()
  assert.strictEqual(ready, BigInt((await provider.getBlock(rcM.blockNumber)).timestamp + 2 * DAY), 'the move waits one voting period')
  await reverts(fund.connect(eve).migrate(BIG), 'no move ready')
  ok('holders approve the move to version 2; it waits one voting period, so holders who disagree can sell first; the GP can stop it before it runs')

  // a vote still running at the moment of the move
  await send(fund.proposeSetting(0, 2000))
  const runId = await fund.issueProposalId()
  await send(fund.connect(dave).voteIssuance(U(1000)))
  await warp(2 * DAY + 1)
  await send(fund.connect(eve).collectFees())
  const before = {
    nav: await fund.navPerToken(), na: await fund.netAssets(), os: await fund.outstandingSupply(), price: await fund.marketPrice(),
    inv: await fund.investedValue(), surplus: await fund.surplus(), sold: await fund.sold(), init: await fund.initialSupply(),
    fee: await fund.lastFeeMint(), tr: await fund.feeTranchesMinted(), eveLiq: (await pool.positionInfo(ePos))[2]
  }
  await send(fund.connect(eve).migrate(BIG))
  assert.strictEqual(await fund.successor(), f2Addr)
  assert.strictEqual(await usdc.balanceOf(fAddr), 0n, 'all mUSDC moved')
  assert.strictEqual(await fund.investedValue(), 0n); assert.strictEqual(await fund.surplus(), 0n)
  const h = await pool.holdings(); assert(h[0] === 0n && h[1] === 0n, 'the old fund holds nothing in the old pool')
  assert.strictEqual((await pool.positionInfo(ePos))[2], before.eveLiq, 'Eve\'s liquidity stays where it was')
  assert.strictEqual(await token.balanceOf(fAddr), U(10000) + U(1000), 'veto and voting tokens stay for their owners')
  ok('anyone runs the move: the old ranges come out of the old pool, its tokens there are burned, every mUSDC goes to version 2; other providers and locked tokens are untouched')

  assert(await fund2.saleClosed())
  assert.strictEqual(await fund2.legacyToken(), await token.getAddress())
  assert.strictEqual(await fund2.investedValue(), before.inv); assert.strictEqual(await fund2.surplus(), before.surplus)
  assert.strictEqual(await fund2.sold(), before.sold); assert.strictEqual(await fund2.initialSupply(), before.init)
  assert.strictEqual(await fund2.lastFeeMint(), before.fee); assert.strictEqual(await fund2.feeTranchesMinted(), before.tr)
  assert.strictEqual(await fund2.MAX_DEPLOY_BPS(), 1000n); assert.strictEqual(await fund2.FEE_BPS_PER_YEAR(), 100n)
  assert.strictEqual(await fund2.APPROVAL_THRESHOLD_BPS(), 6000n); assert.strictEqual(await fund2.VOTING_PERIOD(), BigInt(2 * DAY))
  const after = { nav: await fund2.navPerToken(), na: await fund2.netAssets(), os: await fund2.outstandingSupply(), price: await fund2.marketPrice() }
  assert(near(after.na, before.na, 1), 'net assets ' + f6(before.na) + ' -> ' + f6(after.na))
  assert(near(after.os, before.os, 1), 'outstanding ' + f6(before.os) + ' -> ' + f6(after.os))
  assert(near(after.nav, before.nav, 2), 'NAV ' + f6(before.nav) + ' -> ' + f6(after.nav))
  assert(near(after.price, before.price, 10), 'price ' + f6(before.price) + ' -> ' + f6(after.price))
  const h2 = await pool2.holdings(); assert(h2[0] > 0n && h2[1] > 0n, 'version 2 has its own liquidity')
  assert.strictEqual(await token2.balanceOf(f2Addr), 0n, 'no spare tokens in version 2')
  ok('version 2 takes over the records, the fee schedule and the voted settings, and opens its pool at the old price: NAV $' + f6(before.nav) + ' -> $' + f6(after.nav) + ', price $' + f6(before.price) + ' -> $' + f6(after.price))

  // the old fund is closed
  await reverts(fund.proposeIssuance(U(1)), 'moved to a new version')
  await reverts(fund.deployCapital(T, 1n, 'x'), 'moved to a new version')
  await reverts(fund.migrate(BIG), 'no move ready')
  await reverts(fund.connect(eve).executeIssuance(), 'no active vote')
  await warp(YEAR)
  await reverts(fund.mintManagementFee(), 'moved to a new version')
  await send(fund.connect(dave).withdrawIssuanceVotes(runId))
  await send(fund.connect(carol).withdrawVeto(vetoId))
  assert.strictEqual(await token.balanceOf(fAddr), 0n)
  ok('the old fund is closed: no GP action, no fee, no vote; the running vote ended and its voters and the veto take their tokens back')

  // holders swap 1:1; old tokens still count until they do
  const os0 = await fund2.outstandingSupply(), nav0 = await fund2.navPerToken(), old0 = await token.totalSupply()
  await reverts(fund2.connect(alice).swapLegacy(0), 'nothing to swap')
  await send(fund2.connect(alice).swapLegacy(U(400000)))
  assert.strictEqual(await token2.balanceOf(alice.address), U(400000))
  assert.strictEqual(await token.totalSupply(), old0 - U(400000), 'old tokens are burned')
  assert.strictEqual(await fund2.outstandingSupply(), os0); assert.strictEqual(await fund2.navPerToken(), nav0)
  // a vote in version 2: the threshold of 60% counts the old tokens not swapped yet
  await send(fund2.proposeSetting(2, 50))
  await send(fund2.connect(alice).voteIssuance(U(400000)))
  await reverts(fund2.executeIssuance(), 'threshold not reached')
  await send(fund2.connect(bob).swapLegacy(U(300000)))
  await send(fund2.connect(bob).voteIssuance(U(300000)))
  await send(fund2.executeIssuance())
  assert.strictEqual(await fund2.FEE_BPS_PER_YEAR(), 50n)
  ok('holders swap old tokens 1:1 for new ones (NAV and outstanding supply unchanged); tokens not swapped yet still count, so a vote needs the swapped holders to reach the threshold')

  // trading and the fee go on in version 2
  const d0 = await token2.balanceOf(dave.address)
  await send(pool2.connect(dave).swap(true, U(5000), 0, 0, dave.address, G))
  assert((await token2.balanceOf(dave.address)) > d0)
  const gp0 = await token2.balanceOf(gp.address)
  await send(fund2.mintManagementFee())
  assert.strictEqual((await token2.balanceOf(gp.address)) - gp0, U(5000), 'one tranche at the new rate (0.5% of 1,000,000), on the old schedule')
  await reverts(fund2.mintManagementFee(), 'fee not due yet')
  ok('version 2 trades in its own pool; the fee continues on the old schedule, one tranche per year')

  console.log('# ' + n + ' checks passed')
})().catch((e) => { console.error(e); process.exit(1) })
