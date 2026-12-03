// Perma Capital - end-to-end demo on the Remix VM
//
// How to run:
//   1. Compile every .sol file in contracts/perma and contracts/pool once, and Uniswap v4's PoolManager:
//      create a file containing  import "@uniswap/v4-core/src/PoolManager.sol";  and compile it too.
//      Compiler: 0.8.26, optimizer on (200 runs), EVM version cancun. Remix only writes the artifact (ABI)
//      for the file you compile, not for the files it imports.
//   2. Deploy & Run tab: environment = Remix VM (Cancun).
//   3. Right-click this file -> Run. Watch the terminal.
//
// The script plays the full life of one sub-fund in about three minutes:
// launch -> primary sale -> the Uniswap v4 pool opens -> capital deployed -> trades in the pool, a holder adds
// liquidity next to the fund's -> sell-off with no NAV anchor -> pool fees into the surplus pot, buyback and
// dividend by holder vote -> new tokens offered above the market -> revaluation -> management fee and vesting ->
// the GP moves his role to a new wallet -> exit proceeds compound.
// The same flow runs headless in test/demo.test.js.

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
// A swap runs PoolManager -> FundPool -> token transfers; estimates of such nested calls can be too low.
const G = { gasLimit: 3000000 }
const big = (x: any) => BigInt(x.toString())
const call = (c: any, fn: string, args: any[]) => (v6 ? c[fn].staticCall(...args) : c.callStatic[fn](...args))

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

    console.log('=== 1. Umbrella, sub-funds and the Uniswap v4 PoolManager ===')
    const usdc = await deploy('MockUSDC', [])
    const manager = await deploy('PoolManager', [await A(gp)])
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
    console.log('                pool ' + o.pool + ' (FundPool, a plain v4 pool token/mUSDC, no hook)')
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

    console.log('=== 2. Primary sale at $1.00 ===')
    for (const [who, amount] of [[alice, 6300000], [bob, 3500000], [carol, 3000000]] as any[]) {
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
    await mustFail('trading before the pool exists', pool.connect(carol), 'swap', [true, units(1000), 0, 0, await A(carol)])
    await send(fund.connect(carol).closeSale())
    const closedAt = await now()
    const [polT, polU] = await fund.ownedLiquidity()
    console.log('  sale closed; the pool opened at $1.00 with the fund\'s liquidity: ' + fmt(polU) + ' mUSDC + ' + fmt(polT) + ' pBUY')
    console.log('  (5% of the sale cash plus new tokens of equal value; 75% between $0.80 and $1.25, 25% from $0.20 to $5.00)')
    await status('market open')

    console.log('=== 3. Capital goes to work ===')
    await send(fund.deployCapital(await A(portfolioCo), units(6000000), 'Acquisition: PortCo A'))
    await status('6.0M invested at cost')

    console.log('=== 4. Trading in the pool; a holder provides liquidity ===')
    const q = await call(pool, 'quote', [true, units(100000)]) // quote() runs the swap and undoes it: read it with a static call
    await mustFail('a buy that asks for more than the pool pays (slippage)', pool.connect(carol), 'swap', [true, units(100000), big(q) + 1n, 0, await A(carol)])
    await send(pool.connect(carol).swap(true, units(100000), q, 0, await A(carol), G))
    console.log('  Carol bought ' + fmt(q) + ' pBUY for 100,000 mUSDC')
    await status('after Carol\'s buy')
    await send(pool.connect(alice).provide(units(300000), 0, units(0.85), units(0.98), G))
    const alicePos = Number(await pool.positionCount()) - 1
    console.log('  Alice provides 300,000 mUSDC between $0.85 and $0.98 (position #' + alicePos + '): below the market it holds only cash and buys as the price falls')
    const bobBefore = await token.balanceOf(await A(bob))
    await send(pool.connect(bob).swap(false, units(400000), 0, units(0.80), await A(bob), G))
    const bobSold = big(bobBefore) - big(await token.balanceOf(await A(bob)))
    console.log('  Bob sells up to 400,000 pBUY, no lower than $0.80: ' + fmt(bobSold) + ' sold, the rest came back')
    await status('after the sell-off: no NAV anchor, nothing defends the price')
    const ap = await pool.positionInfo(alicePos)
    console.log('  Alice\'s position now holds ' + fmt(ap.usdcAmt) + ' mUSDC + ' + fmt(ap.tokenAmt) + ' pBUY')
    await mustFail('Carol taking Alice\'s position out', pool.connect(carol), 'remove', [alicePos, ap.liquidity])
    await send(pool.connect(alice).collect(alicePos, G))
    console.log('  Alice collected the fees her range earned')

    console.log('=== 5. Surplus pot: pool fees, buyback and dividend by holder vote ===')
    await send(fund.connect(carol).collectFees(G))
    const pot = await fund.surplus()
    console.log('  anyone collects the fees of the fund\'s liquidity: ' + fmt(pot) + ' mUSDC in the surplus pot')
    await mustFail('buyback that holders have not approved', fund, 'buyback', [units(1)])
    const half = big(pot) / 2n
    await send(fund.proposeSurplusUse(1, half))
    await send(fund.connect(alice).voteIssuance(units(5000000)))
    await send(fund.connect(carol).executeIssuance())
    await send(fund.connect(alice).withdrawIssuanceVotes(1))
    await mustFail('buyback by someone who is not the GP', fund.connect(carol), 'buyback', [half])
    await send(fund.buyback(half, G))
    await status('buyback of half the pot: bought in the pool below NAV, tokens burned')
    const rest = big(await fund.surplus())
    await send(fund.proposeSurplusUse(2, rest))
    await send(fund.connect(alice).voteIssuance(units(5000000)))
    await send(fund.connect(carol).executeIssuance())
    await send(fund.connect(alice).withdrawIssuanceVotes(2))
    await send(fund.payDividend(rest))
    console.log('  dividend paid; Bob can collect ' + fmt(await fund.dividendOf(await A(bob))) + ' mUSDC')
    await send(fund.connect(carol).claimDividend(await A(bob)))
    await status('dividend of the rest of the pot paid to the tokens in wallets')

    console.log('=== 6. New tokens: approved by holders, offered just above the market, only at or above NAV ===')
    await mustFail('asking for more than 10% of eligible supply', fund, 'proposeIssuance', [units(2000000)])
    await send(fund.proposeIssuance(units(500000)))
    await send(fund.connect(alice).voteIssuance(units(5000000)))
    await send(fund.connect(carol).executeIssuance())
    await send(fund.connect(alice).withdrawIssuanceVotes(3))
    console.log('  holders approved 500,000 new pBUY')
    await mustFail('offering new tokens while the market is below NAV', fund, 'offerNewTokens', [units(200000)])
    // Carol buys with a limit at NAV +5%: without one, an order larger than the pool's whole token side would
    // empty it and leave the price at the pool's maximum until someone sells (the unspent mUSDC comes back).
    const lift = (big(await fund.navPerToken()) * 105n) / 100n
    await send(pool.connect(carol).swap(true, units(1500000), 0, lift, await A(carol), G))
    await status('Carol buys up to NAV +5% (' + fmt(lift) + ') and lifts the price')
    if (big(await fund.marketPrice()) >= big(await fund.navPerToken())) {
      await send(fund.offerNewTokens(units(200000), G))
      const ip = await fund.issuePositions(0)
      const info = await pool.positionInfo(ip)
      console.log('  200,000 new pBUY on offer in range #' + ip + ' from $' + fmt(info.priceLow) + ' to $' + fmt(info.priceHigh))
      await send(pool.connect(carol).swap(true, units(400000), 0, (big(info.priceHigh) * 101n) / 100n, await A(carol), G))
      console.log('  Carol buys on; range sold out: ' + (await pool.issueSold(ip)))
      await send(fund.connect(carol).harvestNewTokens(ip, G))
      await status('range harvested: its mUSDC in the vault, unsold tokens burned')
    } else console.log('  the market is still below NAV: no new tokens can be offered')

    console.log('=== 7. Revaluation: NAV moves, the pool price does not ===')
    await send(fund.markInvestments(units(7500000), 'Year-end valuation'))
    await status('portfolio marked 6.0M -> 7.5M')

    console.log('=== 8. Management fee: 2% in tokens, locked for one year ===')
    if ((await now()) < closedAt + YEAR_SECONDS - 5) await mustFail('fee before the year is over', fund, 'mintManagementFee', [])
    else console.log('  (a demo year has already passed since the close: the first tranche is due)')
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

    console.log('=== 9. The GP moves his role to a new wallet (holders cannot replace him) ===')
    await mustFail('anyone but the GP proposing a new GP key', fund.connect(bob), 'proposeGPKey', [await A(bob)])
    await send(fund.proposeGPKey(await A(newGP)))
    await mustFail('someone other than the proposed wallet accepting', fund.connect(carol), 'acceptGPKey', [])
    await send(fund.connect(newGP).acceptGPKey())
    console.log('  GP is now ' + (await fund.gp()) + ' (two steps: propose, accept from the new wallet)')
    await mustFail('old GP key touching the portfolio', fund, 'markInvestments', [1, 'x'])
    await status('after the key change')

    console.log('=== 10. Exit: proceeds stay in the fund and compound ===')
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
