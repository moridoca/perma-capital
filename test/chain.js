// Local chain + deployment helpers shared by the tests.
const ganache = require('ganache'), { ethers: E } = require('ethers'), fs = require('fs'), path = require('path')
const ART = JSON.parse(fs.readFileSync(path.join(__dirname, 'artifacts.json'), 'utf8'))
const U = (n) => E.parseUnits(String(n), 6)
async function boot(opts = {}) {
  const gp = ganache.provider({ logging: { quiet: true }, chain: { hardfork: 'shanghai', chainId: 421614 }, wallet: { totalAccounts: 10, defaultBalance: 1000 }, miner: { blockGasLimit: 30000000 } })
  const provider = new E.BrowserProvider(gp, 421614)
  const accts = await provider.listAccounts()
  const deploy = async (name, args, from) => { const f = new E.ContractFactory(ART[name].abi, ART[name].bytecode, from || accts[0]); const c = await f.deploy(...args); await c.waitForDeployment(); return c }
  const at = (name, addr, s) => new E.Contract(addr, ART[name].abi, s || accts[0])
  const usdc = await deploy('MockUSDC', [])
  const components = await deploy('ComponentDeployer', [])
  const fundDeployer = await deploy('SubFundDeployer', [await components.getAddress()])
  const umbrella = await deploy('UmbrellaFactory', [await usdc.getAddress(), await fundDeployer.getAddress(), opts.year || 300, opts.voting || 180])
  for (const [n, s] of opts.funds || [['Perma Buyout', 'pBUY']]) await (await umbrella.createSubFund(n, s)).wait()
  const accounts = await deploy('TradingAccountFactory', [await umbrella.getAddress()])
  const o = await umbrella.overview(0)
  const fund = at('SubFund', o.fund), token = at('FundToken', o.token), book = at('OrderBook', o.book), vesting = at('GPVesting', o.vesting)
  const send = async (p) => (await p).wait()
  const snap = () => gp.request({ method: 'evm_snapshot', params: [] })
  const revert = (id) => gp.request({ method: 'evm_revert', params: [id] })
  const warp = async (s) => { await gp.request({ method: 'evm_increaseTime', params: [s] }); await gp.request({ method: 'evm_mine', params: [] }) }
  // ganache sometimes swallows the first increaseTime after a run of transactions:
  // repeat until the chain's clock has really moved by s seconds
  const now = async () => Number((await gp.request({ method: 'eth_getBlockByNumber', params: ['latest', false] })).timestamp)
  const warpAtLeast = async (s) => {
    const t0 = await now()
    for (let i = 0; i < 5 && (await now()) < t0 + s; i++) await warp(s)
  }
  const voting = opts.voting || 180
  // audit H-01: capital leaves in queued deployments of at most 25% of net assets, each after one voting period
  const deployNow = async (to, amount, memo = 'deal') => {
    while (amount > 0n) {
      const cap = ((await fund.netAssets()) * 2500n) / 10000n
      const part = amount > cap ? cap : amount
      await send(fund.deployCapital(to, part, memo))
      await warpAtLeast(voting + 1)
      await send(fund.executeDeployment())
      amount -= part
    }
  }
  // audit M-01: marks move the portfolio value by at most 20% of net assets per voting period;
  // step to the target, opening a new window when this one's budget is used up
  const markLeft = async () => {
    if ((await now()) >= Number(await fund.markWindowStart()) + voting) return ((await fund.netAssets()) * 2000n) / 10000n
    return ((await fund.markBase()) * 2000n) / 10000n - (await fund.markUsed())
  }
  const markTo = async (target, memo = 'mark') => {
    for (let i = 0; i < 50; i++) {
      const cur = await fund.investedValue()
      if (cur === target) return
      const diff = target > cur ? target - cur : cur - target
      const left = await markLeft()
      if (left <= 0n) { await warpAtLeast(voting + 1); continue }
      const next = diff <= left ? target : target > cur ? cur + left : cur - left
      await send(fund.markInvestments(next, memo))
    }
    throw new Error('markTo did not reach the target')
  }
  return { gp, provider, warpAtLeast, accts, deploy, at, usdc, components, fundDeployer, umbrella, accounts, fund, token, book, vesting, send, snap, revert, warp, o, ART, deployNow, markTo }
}
// Primary sale of `sold` tokens split over the buyers, then close: the book is seeded with sold/19.
async function openMarket(w, sold = 1000000) {
  const { accts, usdc, fund, token, book, send } = w
  const MAX = E.MaxUint256
  for (const a of accts.slice(1, 6)) {
    await send(usdc.mint(a.address, U(5000000)))
    for (const sp of [fund, book]) { await send(usdc.connect(a).approve(await sp.getAddress(), MAX)); await send(token.connect(a).approve(await sp.getAddress(), MAX)) }
  }
  await send(fund.connect(accts[1]).buy(U(sold * 0.6)))
  await send(fund.connect(accts[2]).buy(U(sold * 0.3)))
  await send(fund.connect(accts[3]).buy(U(sold * 0.1)))
  await send(fund.closeSale())
}
module.exports = { boot, openMarket, U, E, ART }
