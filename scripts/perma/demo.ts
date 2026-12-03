// Perma Capital - end-to-end demo on the Remix VM
//
// How to run:
//   1. Compile every .sol file in contracts/perma once. Remix only writes the
//      artifact (ABI) for the file you compile, not for the files it imports.
//   2. Deploy & Run tab: environment = Remix VM.
//   3. Right-click this file -> Run. Watch the terminal.
//
// The script plays the full life of one sub-fund in about three minutes:
// launch -> primary sale -> the close seeds a Uniswap v4 pool -> capital deployed -> trading in the pool
// -> a holder adds liquidity next to the fund's -> sell-off: no NAV anchor, the price is the market -> fees
// first top the fund's liquidity up to 10% of net assets, only the rest goes into the surplus pot -> new
// tokens offered above the market -> fees into the pot, dividend by holder vote -> revaluation: the fund's
// liquidity follows NAV in the same transaction -> management fee and vesting -> the GP moves his role to a
// new wallet -> exit proceeds compound.
//
// Compile with solc 0.8.26 or later, EVM version cancun (Uniswap v4 uses transient storage), and compile
// contracts/pool/LocalPoolManager.sol too: it is Uniswap's PoolManager for the Remix VM.

import { ethers } from 'ethers'

// Demo clock. Production values would be 31536000 (365 days) and 604800 (7 days).
const YEAR_SECONDS = 60
const VOTING_SECONDS = 90

const SUB_FUNDS = [
  ['Perma Buyout', 'pBUY'],
  ['Perma Growth', 'pGRO'],
  ['Perma Agriculture', 'pAGR']
]

const E: any = ethers
const v6 = !!E.BrowserProvider
const units = (n: number) => (v6 ? E.parseUnits(String(n), 6) : E.utils.parseUnits(String(n), 6))
const fmt = (x: any) => Number(v6 ? E.formatUnits(x, 6) : E.utils.formatUnits(x, 6)).toLocaleString('en-US', { maximumFractionDigits: 4 })
const MAX = v6 ? E.MaxUint256 : E.constants.MaxUint256
const addrOf = (c: any) => c.target || c.address
const sleep = (s: number) => new Promise((r) => setTimeout(r, s * 1000))
const send = async (p: Promise<any>) => (await p).wait()

const ARTIFACT_DIRS = ['artifacts/', 'contracts/perma/artifacts/', 'contracts/artifacts/']
const artifact = async (name: string) => {
  for (const dir of ARTIFACT_DIRS) {
    try {
      return JSON.parse(await remix.call('fileManager', 'getFile', dir + name + '.json'))
    } catch (e) {}
  }
  throw new Error('Artifact for ' + name + ' not found. Compile the contracts first.')
}

;(async () => {
  try {
    const provider = v6 ? new E.BrowserProvider(web3Provider) : new E.providers.Web3Provider(web3Provider)
    const signer = async (i: number) => (v6 ? await provider.getSigner(i) : provider.getSigner(i))
    const [gp, alice, bob, carol, newGP, portfolioCo] = await Promise.all([0, 1, 2, 3, 4, 5].map(signer))
    const A = async (s: any) => await s.getAddress()

    const deploy = async (name: string, args: any[]) => {
      const meta = await artifact(name)
      const factory = new E.ContractFactory(meta.abi, meta.data.bytecode.object, gp)
      const c = await factory.deploy(...args)
      if (v6) await c.waitForDeployment()
      else await c.deployed()
      console.log('  deployed ' + name + ' at ' + addrOf(c))
      return c
    }
    const attach = async (name: string, address: string) => new E.Contract(address, (await artifact(name)).abi, gp)
    const now = async () => Number((await provider.getBlock('latest')).timestamp)
    const waitUntil = async (ts: number, why: string) => {
      const wait = ts - Math.floor(Date.now() / 1000) + 2
      if (wait > 0) {
        console.log('  ... waiting ' + wait + 's (' + why + ')')
        await sleep(wait)
      }
    }
    const mustFail = async (label: string, c: any, fn: string, args: any[]) => {
      try {
        if (v6) await c[fn].staticCall(...args)
        else await c.callStatic[fn](...args)
        console.log('  UNEXPECTED: ' + label + ' did not revert')
      } catch (e) {
        console.log('  blocked as designed: ' + label)
      }
    }

    const G = { gasLimit: 3000000 } // nested PoolManager calls are estimated too low (63/64 rule)
    console.log('=== 1. Umbrella and sub-funds ===')
    const usdc = await deploy('MockUSDC', [])
    const manager = await deploy('LocalPoolManager', [await A(gp)])
    const components = await deploy('ComponentDeployer', [])
    const fundDeployer = await deploy('SubFundDeployer', [addrOf(components), addrOf(manager)])
    const umbrella = await deploy('UmbrellaFactory', [addrOf(usdc), addrOf(fundDeployer), YEAR_SECONDS, VOTING_SECONDS])
    for (const [name, symbol] of SUB_FUNDS) {
      await send(umbrella.createSubFund(name, symbol))
      console.log('  sub-fund launched: ' + name + ' (' + symbol + ')')
    }

    const o = await umbrella.overview(0)
    const fund = await attach('SubFund', o.fund)
    const token = await attach('FundToken', o.token)
    const pool = await attach('FundPool', o.pool)
    const vesting = await attach('GPVesting', o.vesting)
    console.log('  Perma Buyout  fund ' + o.fund)
    console.log('                token ' + o.token)
    console.log('                pool contract ' + o.pool + ' (its market: a Uniswap v4 pool)')
    console.log('                vesting ' + o.vesting)

    const status = async (label: string) => {
      const nav = await fund.navPerToken()
      const price = await fund.marketPrice()
      const prem = Number(await fund.premiumBps()) / 100
      console.log(
        '  [' + label + '] NAV ' + fmt(nav) + ' | pool ' + fmt(price) + ' | ' +
        (prem < 0 ? 'discount ' : 'premium ') + Math.abs(prem).toFixed(2) + '% | net assets ' +
        fmt(await fund.netAssets()) + ' | supply ' + fmt(await token.totalSupply())
      )
    }
    const swap = async (who: any, buying: boolean, amount: number, limit = 0) => {
      const out = await pool.connect(who).swap.staticCall(buying, units(amount), 0, limit ? units(limit) : 0, await A(who))
      await send(pool.connect(who).swap(buying, units(amount), 0, limit ? units(limit) : 0, await A(who), G))
      return out
    }

    console.log('=== 2. Primary sale at $1.00 ===')
    for (const [who, amount] of [[alice, 6000000], [bob, 3500000], [carol, 2000000]] as any[]) {
      await send(usdc.mint(await A(who), units(amount)))
      for (const spender of [o.fund, o.pool]) {
        await send(usdc.connect(who).approve(spender, MAX))
        await send(token.connect(who).approve(spender, MAX))
      }
    }
    await send(fund.connect(alice).buy(units(6000000)))
    console.log('  Alice bought 6,000,000 pBUY')
    await send(fund.connect(bob).buy(units(3500000)))
    console.log('  Bob bought 3,500,000 pBUY -> sale cap of 9,500,000 reached')
    await mustFail('nobody but the fund can mint tokens', token.connect(alice), 'mint', [await A(alice), 1])
    await send(fund.connect(carol).closeSale(G))
    const closedAt = await now()
    console.log('  sale closed: a plain Uniswap v4 pool (pBUY/mUSDC, 0.30% fee, no hook) opens at $1.00')
    console.log('  the fund puts in 475,000 mUSDC (5% of the sale cash) and 475,000 new pBUY: 75% between $0.80 and $1.25,')
    console.log('  25% as a backstop from $0.20 to $5.00. It has no function to take them out. No NAV anchor.')
    await status('market open')

    console.log('=== 3. Capital goes to work ===')
    await mustFail('deploying more than 25% of net assets at once', fund, 'deployCapital', [await A(portfolioCo), units(3000000), 'too big'])
    // each deployment is queued, at most 25% of net assets, and leaves after one voting period unless a third of holders veto (audit #1)
    for (const part of [units(2300000), units(2300000), units(1400000)]) {
      await send(fund.deployCapital(await A(portfolioCo), part, 'Acquisition: PortCo A'))
      await mustFail('sending before the waiting period is over', fund, 'executeDeployment', [])
      await waitUntil((await now()) + VOTING_SECONDS + 1, 'waiting period for holder vetoes')
      await send(fund.executeDeployment())
    }
    await status('6.0M invested at cost')

    console.log('=== 4. Trading in the pool; anyone adds liquidity next to the fund ===')
    const q = await pool.quote.staticCall(true, units(100000))
    const got = await swap(carol, true, 100000)
    console.log('  Carol buys for 100,000 mUSDC: ' + fmt(got[0]) + ' pBUY (quoted ' + fmt(q) + '), from the fund\'s range above $1')
    await status('after Carol\'s buy')
    await send(pool.connect(carol).provide(units(200000), 0, units(0.85), units(0.98), G))
    const lpPos = Number(await pool.positionCount()) - 1
    console.log('  Carol adds 200,000 mUSDC of liquidity between $0.85 and $0.98: her range buys if the price falls there')
    await mustFail('someone else removing Carol\'s position', pool.connect(bob), 'remove', [lpPos, 1])

    // one holder vote at a time: propose, Alice votes, Carol executes, Alice takes her votes back
    const holderVote = async (kind: number, amount: any) => {
      await send(fund.proposeSurplusUse(kind, amount))
      await send(fund.connect(alice).voteIssuance(units(5000000)))
      await send(fund.connect(carol).executeIssuance())
      await send(fund.connect(alice).withdrawIssuanceVotes(await fund.issueProposalId()))
    }
    // fees: first the fund's liquidity up to 10% of net assets, then the surplus pot
    const collect = async (why: string) => {
      const pot0 = await fund.surplus()
      const nav = await fund.navPerToken()
      const have = await pool.liquidityValue(nav)
      const target = v6 ? (await fund.netAssets()) / 10n : (await fund.netAssets()).div(10)
      const lp0 = await pool.movableCount()
      await send(fund.connect(carol).collectFees(G))
      const pot1 = await fund.surplus()
      const added = v6 ? pot1 - pot0 : pot1.sub(pot0)
      const toppedUp = Number(await pool.movableCount()) > Number(lp0)
      console.log('  ' + why + ': fund liquidity ' + fmt(have) + ' mUSDC vs target ' + fmt(target) + (toppedUp ? ' -> fees go back in as a bid first' : ' -> target met') + '; ' + fmt(added) + ' mUSDC into the surplus pot (now ' + fmt(pot1) + ')')
      return pot1
    }

    console.log('=== 5. Sell-off; fees first rebuild the fund\'s liquidity ===')
    const sold = await swap(bob, false, 600000, 0.9)
    console.log('  Bob sells pBUY but not below $0.90: ' + fmt(sold[1]) + ' sold for ' + fmt(sold[0]) + ' mUSDC, the rest stays with him')
    await status('after the sell-off: nothing defends the price')
    const pot = await collect('anyone collects the fees of the fund\'s liquidity')
    await mustFail('buyback that holders have not approved', fund, 'buyback', [units(1000)])
    if (Number(pot) > 0 && Number(await fund.marketPrice()) < Number(await fund.navPerToken())) {
      const half = v6 ? pot / 2n : pot.div(2)
      await holderVote(1, half)
      await mustFail('buyback by someone who is not the GP', fund.connect(carol), 'buyback', [half])
      await send(fund.buyback(half, G))
      await status('buyback below NAV: tokens bought in the pool and burned')
    } else {
      console.log('  the pot is empty after a sell-off: nothing for a buyback, the fees rebuilt the fund\'s bid')
    }

    console.log('=== 5b. New tokens: holder vote, offered above the market, only at or above NAV ===')
    await mustFail('anyone but the GP proposing new tokens', fund.connect(carol), 'proposeIssuance', [units(1)])
    await send(fund.proposeIssuance(units(500000)))
    await send(fund.connect(alice).voteIssuance(units(5000000)))
    await send(fund.connect(carol).executeIssuance())
    await send(fund.connect(alice).withdrawIssuanceVotes(await fund.issueProposalId()))
    await mustFail('offering new tokens while the pool is below NAV', fund, 'offerNewTokens', [units(100000)])
    // buyers return: Carol buys up to 1% above NAV (the pool stops there, the rest of her mUSDC stays with her)
    const navNow = Number(v6 ? E.formatUnits(await fund.navPerToken(), 6) : E.utils.formatUnits(await fund.navPerToken(), 6))
    await swap(carol, true, 600000, Math.round(navNow * 1.01 * 1e6) / 1e6)
    console.log('  buyers return: Carol buys up to NAV +1%; the pool is at ' + fmt(await fund.marketPrice()) + ', NAV ' + fmt(await fund.navPerToken()))
    await send(fund.offerNewTokens(units(100000), G))
    console.log('  the GP offers 100,000 new pBUY in a 6% range just above the pool price')
    await swap(carol, true, 150000)
    const ipos = await fund.issuePositions(0)
    await send(fund.harvestNewTokens(ipos, G))
    await status('issuance range collected: the mUSDC it raised is in the vault, unsold tokens burned')
    const lp = await pool.positionInfo(lpPos)
    await send(pool.connect(carol).remove(lpPos, lp.liquidity, G))
    console.log('  Carol takes her liquidity out at once, fees included')

    console.log('=== 5c. Fees above the liquidity target: dividend by holder vote ===')
    const pot2 = await collect('after the buyers came back')
    if (Number(pot2) > 0) {
      await mustFail('dividend that holders have not approved', fund, 'payDividend', [pot2])
      await holderVote(2, pot2)
      await send(fund.payDividend(pot2))
      console.log('  dividend paid; Bob can collect ' + fmt(await fund.dividendOf(await A(bob))) + ' mUSDC')
      await send(fund.connect(carol).claimDividend(await A(bob)))
      await status('the whole pot paid as a dividend to the tokens in wallets')
    } else {
      console.log('  the pot is still empty: the fees went into the fund\'s liquidity')
    }

    console.log('=== 6. Revaluation: NAV moves, the fund\'s liquidity follows in the same transaction ===')
    await send(fund.markInvestments(units(7500000), 'Year-end valuation', G))
    await status('portfolio marked 6.0M -> 7.5M: a discount opens until buyers act on it')
    for (let i = 0; i < Number(await pool.movableCount()); i++) {
      const r = await pool.positionInfo(await pool.movable(i))
      const side = Number(r[4]) > 0 ? fmt(r[4]) + ' pBUY offered' : fmt(r[3]) + ' mUSDC bidding'
      console.log('  fund range ' + fmt(r[0]) + ' - ' + fmt(r[1]) + ': ' + side + ' (never sells below NAV, never buys above it)')
    }

    console.log('=== 7. Management fee: 2% in tokens, locked for one year ===')
    if ((await now()) < closedAt + YEAR_SECONDS) await mustFail('fee before the year is over', fund, 'mintManagementFee', [])
    await waitUntil(closedAt + YEAR_SECONDS, 'year 1 passes')
    await send(fund.connect(bob).mintManagementFee())
    const fee1At = await now()
    await status('year 1 fee: 190,000 pBUY to vesting')
    await mustFail('GP claiming before vesting', vesting, 'claim', [])
    await waitUntil(Math.max(fee1At, closedAt + YEAR_SECONDS) + YEAR_SECONDS, 'year 2 passes')
    await send(fund.mintManagementFee())
    await send(vesting.claim())
    console.log('  GP claimed tranche 1: ' + fmt(await token.balanceOf(await A(gp))) + ' pBUY; tranche 2 still locked: ' + fmt(await vesting.unvested()))
    await status('year 2 fee minted')

    console.log('=== 8. The GP moves his role to a new wallet (holders cannot replace him) ===')
    await mustFail('anyone but the GP proposing a new GP key', fund.connect(bob), 'proposeGPKey', [await A(bob)])
    await send(fund.proposeGPKey(await A(newGP)))
    await mustFail('someone other than the proposed wallet accepting', fund.connect(carol), 'acceptGPKey', [])
    await send(fund.connect(newGP).acceptGPKey())
    console.log('  GP is now ' + (await fund.gp()) + ' (two steps: propose, accept from the new wallet)')
    await mustFail('old GP key touching the portfolio', fund, 'markInvestments', [1, 'x'])
    await status('after the key change')

    console.log('=== 9. Exit: proceeds stay in the fund and compound ===')
    await send(usdc.mint(await A(newGP), units(9000000)))
    await send(usdc.connect(newGP).approve(o.fund, MAX))
    await send(fund.connect(newGP).returnProceeds(units(9000000), 0))
    await status('PortCo A sold for 9.0M')

    console.log('=== Umbrella overview ===')
    const count = Number(await umbrella.subFundCount())
    for (let i = 0; i < count; i++) {
      const s = await umbrella.overview(i)
      console.log('  ' + s.name + ': NAV ' + fmt(s.navPerToken) + ' | market ' + fmt(s.marketPrice) + ' | net assets ' + fmt(s.netAssets))
    }
    console.log('=== Demo finished ===')
  } catch (e) {
    console.log('DEMO FAILED: ' + (e && e.message ? e.message : e))
  }
})()
