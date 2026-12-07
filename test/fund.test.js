// The whole sub-fund on its Uniswap v4 pool: sale -> close seeds the pool -> trading -> fees into the
// surplus -> holder votes for a buyback and new tokens (no dividends) -> management fee. Real v4-core
// PoolManager, the real factory and deployers, Hardhat (cancun). No order book anywhere.
const assert = require('assert')
const hre = require('hardhat'), { ethers: E } = require('ethers'), fs = require('fs'), path = require('path')
const ART = JSON.parse(fs.readFileSync(path.join(__dirname, 'artifacts.json'), 'utf8'))
const U = (n) => E.parseUnits(String(n), 6), f6 = (x) => Number(E.formatUnits(x, 6)).toLocaleString('en-US', { maximumFractionDigits: 4 })
const YEAR = 31536000, VOTE = 604800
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

;(async () => {
  const provider = new E.BrowserProvider(hre.network.provider, 421614)
  provider.pollingInterval = 50
  const accts = await provider.listAccounts()
  const [gp, alice, bob, carol, dave, eve] = accts
  const deploy = async (name, args) => { const c = await new E.ContractFactory(ART[name].abi, ART[name].bytecode, gp).deploy(...args); await c.waitForDeployment(); return c }
  const at = (name, a) => new E.Contract(a, ART[name].abi, gp)
  const send = async (p) => (await p).wait()
  // gas estimates come out too low for the nested PoolManager -> token transfer (63/64 rule), so swaps carry a fixed limit
  const G = { gasLimit: 1500000 }
  const warp = async (s) => { await hre.network.provider.send('evm_increaseTime', [s]); await hre.network.provider.send('evm_mine', []) }

  // ---------- the chain: mUSDC, Uniswap's PoolManager, PERMA's deployers and umbrella ----------
  const usdc = await deploy('MockUSDC', [])
  const manager = await deploy('PoolManager', [gp.address])
  const components = await deploy('ComponentDeployer', [])
  const fundDeployer = await deploy('SubFundDeployer', [await components.getAddress(), await manager.getAddress()])
  const umbrella = await deploy('UmbrellaFactory', [await usdc.getAddress(), await fundDeployer.getAddress(), YEAR, VOTE])
  await send(umbrella.createSubFund('Perma Buyout', 'pBUY'))
  const ov0 = await umbrella.overview(0)
  const fund = at('SubFund', ov0[1]), token = at('FundToken', ov0[2]), pool = at('FundPool', ov0[3])
  const fAddr = await fund.getAddress(), pAddr = await pool.getAddress()
  assert.strictEqual(await pool.controller(), fAddr); assert.strictEqual(await pool.vault(), fAddr)
  for (const a of [gp, alice, bob, carol, dave, eve]) {
    await send(usdc.mint(a.address, U(2000000)))
    for (const s of [fAddr, pAddr]) { await send(usdc.connect(a).approve(s, E.MaxUint256)); await send(token.connect(a).approve(s, E.MaxUint256)) }
  }
  ok('the umbrella creates a sub-fund with token, vesting and its FundPool; the sub-fund is the pool contract\'s controller and vault')

  // ---------- sale and close ----------
  await send(fund.connect(alice).buy(U(400000))); await send(fund.connect(bob).buy(U(300000))); await send(fund.connect(carol).buy(U(300000)))
  await reverts(pool.connect(alice).swap(true, U(1), 0, 0, alice.address, G), 'NotInitialized')
  await reverts(fund.connect(alice).closeSale(), 'only GP before sell-out')
  await send(fund.closeSale())
  const h0 = await pool.holdings(), p0 = await fund.marketPrice(), nav0 = await fund.navPerToken()
  assert(p0 > U(0.9999) && p0 < U(1.0001), 'price ' + f6(p0))
  assert(h0[0] > U(49000) && h0[0] <= U(50000) && h0[1] > U(49000) && h0[1] <= U(50000), 'holdings ' + f6(h0[0]) + ' / ' + f6(h0[1]))
  assert.strictEqual(await pool.positionCount(), 2n, 'core range and backstop')
  assert.strictEqual(await token.balanceOf(fAddr), 0n, 'the fund holds no spare tokens')
  const os0 = await fund.outstandingSupply(); assert(os0 >= U(1000000) && os0 <= U(1000000) + 2n, 'outstanding ' + os0) // pool amounts round down by a unit
  assert(nav0 >= U(0.9999) && nav0 <= U(1), 'NAV ' + f6(nav0))
  ok('close: Uniswap v4 pool at $' + f6(p0) + ', fund liquidity ' + f6(h0[0]) + ' mUSDC + ' + f6(h0[1]) + ' tokens, 75% in $0.80-$1.25 and 25% as a backstop $0.20-$5.00; outstanding 1,000,000, NAV $' + f6(nav0) + '; the unused seed was burned')

  // ---------- trading in the pool: quote = swap ----------
  const q = await pool.quote.staticCall(true, U(20000))
  const dTok0 = await token.balanceOf(dave.address)
  await send(pool.connect(dave).swap(true, U(20000), q, 0, dave.address, G))
  const got = (await token.balanceOf(dave.address)) - dTok0
  assert.strictEqual(got, q, 'quote ' + f6(q) + ' vs swap ' + f6(got))
  const p1 = await fund.marketPrice(), nav1 = await fund.navPerToken()
  assert(p1 > p0 && nav1 >= nav0, 'price up, NAV not down')
  await reverts(pool.connect(dave).swap(true, U(1000), U(5000), 0, dave.address, G), 'Slippage')
  ok('Dave buys with 20,000 mUSDC: ' + f6(got) + ' tokens, exactly the quote; price $' + f6(p1) + '; the tokens came from the fund\'s range above $1, NAV $' + f6(nav1) + '; minOut is enforced')
  // anyone provides liquidity next to the fund's: Eve bids with mUSDC below the market
  const hF = await pool.holdings(), eU0 = await usdc.balanceOf(eve.address)
  await send(pool.connect(eve).provide(U(20000), 0, U(0.85), U(0.98), G))
  const ePos = (await pool.positionCount()) - 1n
  const pi = await pool.positionInfo(ePos)
  assert.strictEqual(pi[5], eve.address); assert(pi[0] >= U(0.84) && pi[1] <= U(0.99), 'range ' + f6(pi[0]) + '-' + f6(pi[1]))
  assert((eU0 - await usdc.balanceOf(eve.address)) <= U(20000))
  const hF2 = await pool.holdings(); assert(hF2[0] === hF[0] && hF2[1] === hF[1], 'the fund\'s holdings do not include Eve')
  await reverts(pool.connect(bob).remove(ePos, 1n), 'not your position')
  ok('Eve provides 20,000 mUSDC between $' + f6(pi[0]) + ' and $' + f6(pi[1]) + ' (below the market: only mUSDC); her position is hers, the fund\'s NAV does not count it')
  const bU0 = await usdc.balanceOf(bob.address), bT0 = await token.balanceOf(bob.address)
  await send(pool.connect(bob).swap(false, U(110000), 0, U(0.9), bob.address, G))
  const pL = await fund.marketPrice(), soldL = bT0 - await token.balanceOf(bob.address)
  assert(pL >= U(0.899) && pL <= U(0.9011) && soldL < U(110000) && soldL > 0n, 'limit: price ' + f6(pL) + ', sold ' + f6(soldL))
  assert.strictEqual(await token.balanceOf(pAddr), 0n, 'FundPool keeps nothing')
  ok('a sell limited at $0.90 stops there: ' + f6(soldL) + ' of 110,000 tokens sold, the rest comes back (immediate-or-cancel)')
  await send(pool.connect(bob).swap(false, U(110000) - soldL, 0, 0, bob.address, G))
  const p2 = await fund.marketPrice(), nav2 = await fund.navPerToken()
  assert(p2 < U(0.8) && p2 > U(0.2), 'price ' + f6(p2) + ' left the core range but the backstop still bids')
  ok('Bob sells 110,000 tokens for ' + f6((await usdc.balanceOf(bob.address)) - bU0) + ' mUSDC: price $' + f6(p2) + ', NAV $' + f6(nav2) + ' (premium ' + (Number(await fund.premiumBps()) / 100) + '%); the backstop below $0.80 still bids, nothing defends a price')

  const eT0 = await token.balanceOf(eve.address)
  await send(pool.connect(eve).collect(ePos, G))
  const pi2 = await pool.positionInfo(ePos)
  await send(pool.connect(eve).remove(ePos, pi2[2], G))
  const eTok = (await token.balanceOf(eve.address)) - eT0
  assert(eTok > U(10000), 'Eve bought tokens from Bob: ' + f6(eTok))
  ok('Bob\'s sale went through Eve\'s range: she collects her fees and removes everything at once, ' + f6(eTok) + ' tokens and the rest of her mUSDC')

  // ---------- fees into the surplus ----------
  const s0 = await fund.surplus()
  await send(fund.connect(eve).collectFees())
  const s1 = await fund.surplus()
  assert(s1 > s0, 'surplus grew')
  assert.strictEqual(await token.balanceOf(fAddr), 0n, 'token fees burned')
  await reverts(pool.connect(eve).collectFees(), 'OnlyController')
  ok('anyone triggers fund.collectFees: ' + f6(s1 - s0) + ' mUSDC into the surplus, fee tokens burned; the pool contract takes it only from the fund')

  // ---------- buyback by holder vote ----------
  await reverts(fund.buyback(U(100)), 'above approved surplus')
  const bb = s1 / 2n
  await send(fund.proposeSurplusUse(1, bb))
  await send(fund.connect(alice).voteIssuance(U(400000))); await send(fund.connect(carol).voteIssuance(U(300000)))
  await send(fund.connect(eve).collectFees()) // a fee collection while votes are locked must not burn them
  assert.strictEqual(await token.balanceOf(fAddr), U(700000), 'voting tokens untouched')
  await reverts(fund.connect(gp).voteIssuance(1n), 'GP cannot vote')
  await send(fund.executeIssuance())
  const sup0 = await token.totalSupply(), navB = await fund.navPerToken()
  await reverts(fund.connect(alice).buyback(bb), 'only GP')
  await send(fund.buyback(bb))
  const burned = sup0 - await token.totalSupply(), navA = await fund.navPerToken()
  assert(burned * navB >= bb * 10n ** 6n, 'paid at most NAV per token')
  assert(navA >= navB, 'NAV per token not lower')
  await warp(VOTE + 1)
  const id = await fund.issueProposalId()
  await send(fund.connect(alice).withdrawIssuanceVotes(id)); await send(fund.connect(carol).withdrawIssuanceVotes(id))
  ok('buyback after a holder vote: ' + f6(bb) + ' mUSDC of surplus buys and burns ' + f6(burned) + ' tokens (avg $' + f6(bb * 10n ** 6n / burned) + ' < NAV); NAV $' + f6(navB) + ' -> $' + f6(navA) + '; locked votes came back intact')

  // ---------- new tokens: vote, offer above the market, sold, harvested ----------
  await reverts(fund.proposeIssuance(U(200000)), 'above 10% of eligible supply')
  await send(fund.proposeIssuance(U(50000)))
  await send(fund.connect(alice).voteIssuance(U(400000))); await send(fund.connect(carol).voteIssuance(U(300000)))
  await send(fund.executeIssuance())
  await reverts(fund.connect(alice).offerNewTokens(U(50000)), 'only GP')
  await reverts(fund.offerNewTokens(U(50001)), 'above what may be issued now')
  await reverts(fund.offerNewTokens(U(50000)), 'market below NAV')
  // buyers come back: Dave buys in steps until the market is above NAV
  let steps = 0
  while ((await fund.marketPrice()) < (await fund.navPerToken()) * 101n / 100n) { await send(pool.connect(dave).swap(true, U(5000), 0, 0, dave.address, G)); steps++ }
  const pBefore = await fund.marketPrice(), navI = await fund.navPerToken(), out0 = await fund.outstandingSupply()
  await send(fund.offerNewTokens(U(50000)))
  const pos = await fund.issuePositions(0)
  const os1 = await fund.outstandingSupply(); assert(os1 >= out0 - 2n && os1 <= out0 + 2n, 'tokens on offer are not outstanding')
  await reverts(fund.connect(eve).harvestNewTokens(pos), 'not sold out')
  const vault0 = await fund.vaultCash()
  while (!(await pool.issueSold(pos))) await send(pool.connect(dave).swap(true, U(10000), 0, 0, dave.address, G))
  await send(fund.connect(eve).harvestNewTokens(pos))
  const raised = (await fund.vaultCash()) - vault0, navI2 = await fund.navPerToken()
  assert(raised >= U(50000) * pBefore / 10n ** 6n, 'sold at or above the market at the offer: ' + f6(raised))
  assert(navI2 >= navI, 'issuance did not dilute NAV per token')
  assert.strictEqual(await token.balanceOf(fAddr), U(700000), 'only voting escrow left in the fund')
  ok('50,000 new tokens after a vote; refused while the market is below NAV; after Dave lifts the price (' + steps + ' buys) offered over ~6% above $' + f6(pBefore) + ' (NAV $' + f6(navI) + '); bought through, anyone harvests ' + f6(raised) + ' mUSDC into the vault (avg $' + f6(raised * 10n ** 6n / U(50000)) + '); NAV $' + f6(navI) + ' -> $' + f6(navI2))
  await warp(VOTE + 1)
  const id2 = await fund.issueProposalId()
  await send(fund.connect(alice).withdrawIssuanceVotes(id2)); await send(fund.connect(carol).withdrawIssuanceVotes(id2))

  // ---------- no dividends: the surplus only pays for buybacks ----------
  await send(fund.connect(eve).collectFees())
  const sur = await fund.surplus()
  await reverts(fund.proposeSurplusUse(2, sur), 'unknown kind')
  const fnNames = ART.SubFund.abi.filter((x) => x.type === 'function').map((x) => x.name)
  assert(!fnNames.some((x) => /dividend|settle/i.test(x)), 'no dividend functions: ' + fnNames.join(','))
  assert(!ART.FundToken.abi.some((x) => x.name === 'settle'), 'no transfer hook into the fund')
  ok('no dividends: a dividend proposal is refused, the fund has no dividend functions; the surplus (' + f6(sur) + ' mUSDC) only pays for buybacks')

  // ---------- permanence, management fee, overview ----------
  const fundFns = ART.SubFund.abi.filter((x) => x.type === 'function').map((x) => x.name)
  assert(!fundFns.some((x) => /withdraw(?!IssuanceVotes|Veto)|remove|unseed/i.test(x)), 'no way to pull the pool liquidity: ' + fundFns.join(','))
  await reverts(pool.connect(gp).withdraw(0, 1n), 'OnlyController')
  const hNow = await pool.holdings()
  assert(hNow[0] > 0n)
  ok('the fund has no function that takes its liquidity out; the GP cannot call the pool contract directly');
  await reverts(fund.mintManagementFee(), 'fee not due yet')
  await warp(YEAR)
  const gpBal0 = await token.balanceOf(gp.address)
  await send(fund.connect(eve).mintManagementFee())
  assert.strictEqual(await token.balanceOf(gp.address), gpBal0 + U(20000), 'fee straight to the GP wallet')
  assert.strictEqual(await token.balanceOf(await fund.vesting()), 0n, 'nothing locked')
  const ov = await umbrella.overview(0)
  assert.strictEqual(ov[3], pAddr); assert.strictEqual(ov[6], await fund.marketPrice())
  ok('after a year anyone mints the 2% fee (20,000 tokens) straight to the GP wallet, no lock-up; the umbrella overview reports the pool and its price $' + f6(ov[6]) + ' next to NAV $' + f6(ov[5]))
  // ---------- security audit #1: queued capital deployment with a one-third veto; rolling mark limit ----------
  {
    const T = '0x000000000000000000000000000000000000dEaD'
    const na = await fund.netAssets()
    await reverts(fund.deployCapital(T, (na * 2501n) / 10000n, 'too big'), 'above the deployment limit')
    await send(fund.deployCapital(T, U(100000), 'deal'))
    assert.strictEqual(await usdc.balanceOf(T), 0n, 'nothing moves when queued')
    await reverts(fund.deployCapital(T, U(1), 'second'), 'deployment pending')
    await reverts(fund.executeDeployment(), 'not ready')
    const third = (await fund.eligibleSupply()) / 3n
    assert((await token.balanceOf(alice.address)) > third + U(1), 'alice holds more than a third')
    await send(fund.connect(alice).vetoDeployment(third + U(1)))
    await warp(VOTE + 1)
    await send(fund.executeDeployment())
    assert.strictEqual(await usdc.balanceOf(T), 0n, 'vetoed by more than a third')
    await send(fund.connect(alice).withdrawVeto(1))
    await send(fund.deployCapital(T, U(100000), 'deal 2'))
    await send(fund.connect(carol).vetoDeployment(U(100000)))
    await warp(VOTE + 1)
    await send(fund.executeDeployment())
    assert.strictEqual(await usdc.balanceOf(T), U(100000), 'a smaller veto does not block')
    await send(fund.connect(carol).withdrawVeto(2))
    ok('audit #1 H-01: deployCapital queues at most 25% of net assets; after one voting period it is sent, unless more than a third of eligible supply vetoed it')
    await warp(VOTE + 1)
    const inv = await fund.investedValue(), lim = ((await fund.netAssets()) * 2000n) / 10000n
    await send(fund.markInvestments(inv + lim / 2n, 'up'))
    await reverts(fund.markInvestments(inv + lim + U(1), 'further up'), 'mark above 20% per period')
    await send(fund.markInvestments(inv, 'back'))
    await reverts(fund.markInvestments(inv + U(1), 'again'), 'mark above 20% per period')
    await warp(VOTE + 1)
    await send(fund.markInvestments(inv / 2n, 'new period'))
    ok('audit #1 M-01: valuations move the portfolio value by at most 20% of net assets per voting period, summed over the period')
  }
  {
    // ---------- add-ons: the GP proposes, holders vote ----------
    const M = '0x000000000000000000000000000000000000bEEF', S = '0x000000000000000000000000000000000000cafE'
    const vote = async () => {
      const id = await fund.issueProposalId()
      await send(fund.connect(alice).voteIssuance(U(400000))); await send(fund.connect(carol).voteIssuance(U(300000)))
      return id
    }
    const back = async (id) => { await send(fund.connect(alice).withdrawIssuanceVotes(id)); await send(fund.connect(carol).withdrawIssuanceVotes(id)) }
    await reverts(fund.connect(alice).proposeModule(M, 'Credit sleeve'), 'only GP')
    await send(fund.proposeModule(M, 'Credit sleeve'))
    assert.strictEqual(await fund.issueKind(), 2n)
    await reverts(fund.executeIssuance(), 'threshold not reached')
    let id = await vote(); await send(fund.executeIssuance()); await back(id)
    assert(await fund.isModule(M) && (await fund.moduleCount()) === 1n && (await fund.moduleName(M)) === 'Credit sleeve')
    await send(fund.deployCapital(M, U(10000), 'to the module'))
    await send(fund.executeDeployment())
    assert.strictEqual(await usdc.balanceOf(M), U(10000), 'an approved module is funded without the veto wait')
    await send(fund.retireModule(M))
    assert(!(await fund.isModule(M)))
    ok('modules: the GP proposes, more than half of eligible supply approves; an approved module is funded at once (still at most 25%); the GP can retire it alone')
    // cancel: the GP withdraws a running vote, voters get their tokens back
    await send(fund.proposeAcquisition(S, U(20000), 'Target A'))
    id = await vote()
    await send(fund.cancelProposal())
    await reverts(fund.executeIssuance(), 'no active vote')
    await back(id)
    await reverts(fund.proposeAcquisition(S, (await fund.freeCash()) + 1n, 'too big'), 'above free vault cash')
    await send(fund.proposeAcquisition(S, U(20000), 'Target B'))
    id = await vote(); await send(fund.executeIssuance()); await back(id)
    assert.strictEqual(await fund.acqAmount(), U(20000))
    await reverts(fund.proposeAcquisition(S, U(1), 'another'), 'acquisition open')
    const inv0 = await fund.investedValue()
    await reverts(fund.connect(alice).closeAcquisition(), 'only GP')
    await send(fund.closeAcquisition())
    assert.strictEqual(await usdc.balanceOf(S), U(20000))
    assert.strictEqual(await fund.investedValue(), inv0 + U(20000), 'booked at cost')
    const a = await fund.acquisitions(0)
    assert(a.name === 'Target B' && a.seller.toLowerCase() === S.toLowerCase() && (await fund.acquisitionCount()) === 1n)
    await reverts(fund.closeAcquisition(), 'no open acquisition')
    ok('add-on acquisitions: GP proposes seller and price, holders approve by majority, the GP closes within a quarter year and the price is booked at cost; the GP can cancel a running vote')
  }
  {
    const t0 = await fund.feeTranchesMinted(), v0 = await token.balanceOf(gp.address)
    for (let i = 0; i < 11; i++) { await warp(YEAR); await send(fund.mintManagementFee()) }
    assert.strictEqual(await fund.feeTranchesMinted(), t0 + 11n)
    assert(t0 + 11n > 10n, 'past the old cap of 10')
    assert.strictEqual(await token.balanceOf(gp.address), v0 + U(20000) * 11n)
    assert(!ART.SubFund.abi.some((x) => x.name === 'FEE_YEARS_CAP'), 'no fee cap')
    await reverts(fund.mintManagementFee(), 'fee not due yet')
    ok('the fee has no end date: the 12th tranche mints like the first, still one per year')
  }
  console.log('# ' + n + ' checks passed')
})().catch((e) => { console.error(e); process.exit(1) })
