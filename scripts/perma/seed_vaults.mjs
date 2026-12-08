// Seed one liquidity vault per live fund (pBUY, pGRO, pAGR) on Arbitrum Sepolia.
// Each vault: the GP opens it with 1,000,000 mUSDC, buys some fund tokens, then keeps two
// ranges in that fund's Uniswap v4 pool (one around the price, one below it). A few trades
// in each pool afterwards let the ranges earn the 0.30% pool fee.
//
//   (in the same perma-seed folder as seed_demo.mjs)
//   GP_KEY=0x<private key of the GP wallet> node seed_vaults.mjs
//
// About 3 minutes. Safe to re-run: finished steps are kept in seed-vaults-progress.json.

import { ethers } from 'ethers'
import fs from 'node:fs'

const RPC = process.env.RPC || 'https://sepolia-rollup.arbitrum.io/rpc'
const USDC = '0xfE73526704Be07812131eeC152548b0F47e46841'
const UMBRELLA = '0xfA434652c53e115B264Df3BF73485E085532AF99'
const FACTORY = '0x82FDF7c8b33F5Bb66e828975e6C45786a2546E48'
const FUNDS = {
  pBUY: { fund: '0xa64Abced12e23029C9d7Cd7FF0a19355446E79cE', name: 'Buyout Liquidity', desc: 'Keeps ranges in the pBUY pool and earns the 0.30% pool fee.' },
  pGRO: { fund: '0x04274BCDadb8F4757646bdAfEAa141f5Ddb3927c', name: 'Growth Liquidity', desc: 'Keeps ranges in the pGRO pool and earns the 0.30% pool fee.' },
  pAGR: { fund: '0x489dC52840a489BF4FA7e28095E23b9FC6f0a1F0', name: 'Agriculture Liquidity', desc: 'Keeps ranges in the pAGR pool and earns the 0.30% pool fee.' },
}
const DEPOSIT = 1_000_000 // mUSDC per vault
const BUY = 400_000       // of it, mUSDC used to buy fund tokens for the range around the price
const TRADES = [[true, 120_000], [false, 100_000], [true, 90_000], [false, 80_000]] // GP trades in each pool afterwards

const M = (n) => BigInt(Math.round(n * 1e6))
const CFG = '(uint16 profitShareBps, uint16 leaderMinBps, uint32 lockSeconds, uint16 maxPremiumBps, uint16 maxDiscountBps, uint8 maxRanges, uint64 fundMask, uint256 depositCap, uint256 minDeposit, bool allowlist, address hooks, uint8 poolPolicy)'
const FACTORY_ABI = [`function defaultConfig() view returns (${CFG})`, `function createWithConfig(string,string,uint256,${CFG}) returns (address)`,
  'function count() view returns (uint256)', 'function vaults(uint256) view returns (address)', 'event VaultCreated(address indexed vault, address indexed leader, string name)']
const VAULT_ABI = ['function name() view returns (string)', 'function leader() view returns (address)',
  'function buy(uint256,uint256,uint256,uint256) returns (uint256,uint256)',
  'function addLiquidity(uint256,uint256,uint256,uint256,uint256,uint256) returns (uint256)']
const UMB_ABI = ['function subFunds(uint256) view returns (address)']
const FUND_ABI = ['function gp() view returns (address)', 'function token() view returns (address)', 'function pool() view returns (address)', 'function navPerToken() view returns (uint256)']
const ERC20_ABI = ['function balanceOf(address) view returns (uint256)', 'function allowance(address,address) view returns (uint256)',
  'function approve(address,uint256) returns (bool)', 'function mint(address,uint256)']
const POOL_ABI = ['function swap(bool,uint256,uint256,uint256,address) returns (uint256,uint256)', 'function price() view returns (uint256)']

if (!process.env.GP_KEY) { console.error('Set GP_KEY to the GP wallet\'s private key.'); process.exit(1) }
const provider = new ethers.JsonRpcProvider(RPC, 421614)
const wallet = new ethers.Wallet(process.env.GP_KEY, provider)
const me = wallet.address
const usdc = new ethers.Contract(USDC, ERC20_ABI, wallet)
const factory = new ethers.Contract(FACTORY, FACTORY_ABI, wallet)
const umbrella = new ethers.Contract(UMBRELLA, UMB_ABI, provider)

const PROG = 'seed-vaults-progress.json'
const done = fs.existsSync(PROG) ? JSON.parse(fs.readFileSync(PROG, 'utf8')) : {}
const save = () => fs.writeFileSync(PROG, JSON.stringify(done, null, 1))
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const fmt = (v) => Number(ethers.formatUnits(v, 6)).toLocaleString('en-US')

async function send(label, fn) {
  for (let attempt = 1; ; attempt++) {
    try {
      const tx = await fn()
      const rc = await tx.wait()
      if (rc.status !== 1) throw new Error('reverted')
      console.log('  ✓', label, ' ', tx.hash)
      return rc
    } catch (e) {
      const why = e.shortMessage || e.reason || e.message
      if (attempt >= 3 || /revert|Vault|Pool:|Fund:/.test(why)) { console.error('  ✗', label, '→', why); throw e }
      console.log('  … retry', label, '(' + why + ')'); await sleep(4000)
    }
  }
}
async function step(key, label, fn) { if (done[key]) return; await send(label, fn); done[key] = true; save() }
async function approve(token, spender, need) {
  const c = new ethers.Contract(token, ERC20_ABI, wallet)
  if ((await c.allowance(me, spender)) < need) await send('approve ' + spender.slice(0, 8), () => c.approve(spender, ethers.MaxUint256))
}

async function fundIndex(addr) {
  for (let i = 0; i < 16; i++) {
    let a
    try { a = await umbrella.subFunds(i) } catch { break }
    if (a.toLowerCase() === addr.toLowerCase()) return i
  }
  throw new Error('fund not found in the umbrella: ' + addr)
}

async function findVault(name) {
  if (done['vault:' + name]) return done['vault:' + name]
  const n = await factory.count()
  for (let i = n; i > 0n; i--) {
    const a = await factory.vaults(i - 1n)
    const v = new ethers.Contract(a, VAULT_ABI, provider)
    if ((await v.name()) === name && (await v.leader()).toLowerCase() === me.toLowerCase()) return a
  }
  return null
}

async function main() {
  if ((await provider.getNetwork()).chainId !== 421614n) throw new Error('not Arbitrum Sepolia')
  console.log('GP wallet', me, '· ETH', ethers.formatEther(await provider.getBalance(me)))

  const need = M(DEPOSIT * 3 + 500_000)
  const bal = await usdc.balanceOf(me)
  if (bal < need) await send(`mint ${fmt(need - bal)} mUSDC`, () => usdc.mint(me, need - bal))
  await approve(USDC, FACTORY, M(DEPOSIT * 3))

  const base = await factory.defaultConfig()
  for (const [sym, f] of Object.entries(FUNDS)) {
    console.log(`\n${sym}: ${f.name}`)
    const idx = await fundIndex(f.fund)
    const fund = new ethers.Contract(f.fund, FUND_ABI, provider)
    const token = new ethers.Contract(await fund.token(), ERC20_ABI, provider)
    const pool = new ethers.Contract(await fund.pool(), POOL_ABI, provider)

    // 1. open the vault: default terms (10% profit share, 5% leader stake), only this fund, only its own pool
    let addr = await findVault(f.name)
    if (!addr) {
      const cfg = [base[0], base[1], base[2], base[3], base[4], base[5], 1n << BigInt(idx), base[7], base[8], base[9], base[10], 0]
      const rc = await send(`create vault "${f.name}" with ${DEPOSIT.toLocaleString('en-US')} mUSDC`, () => factory.createWithConfig(f.name, f.desc, M(DEPOSIT), cfg))
      const ev = rc.logs.map((l) => { try { return factory.interface.parseLog(l) } catch { return null } }).find((e) => e && e.name === 'VaultCreated')
      addr = ev.args.vault
    }
    done['vault:' + f.name] = addr; save()
    const vault = new ethers.Contract(addr, VAULT_ABI, wallet)
    console.log('  vault', addr)

    // 2. buy fund tokens for the range around the price
    await step(`${sym}:buy`, `vault buys ${sym} with ${BUY.toLocaleString('en-US')} mUSDC`, () => vault.buy(idx, M(BUY), 0n, 0n))

    // 3. range around the price (-12% to +12%) with all the tokens and up to 450k mUSDC
    const px = await pool.price()
    const pct = (p) => (px * BigInt(Math.round(p * 10_000))) / 10_000n
    await step(`${sym}:range1`, `range ${fmt(pct(0.88))}–${fmt(pct(1.12))} around the price (${fmt(px)})`, async () =>
      vault.addLiquidity(idx, 0n, M(450_000), await token.balanceOf(addr), pct(0.88), pct(1.12)))

    // 4. range below the price (-30% to -6%): mUSDC only, buys if the price falls
    const cash = await usdc.balanceOf(addr)
    const use = cash > M(20_000) ? cash - M(20_000) : 0n
    if (use > 0n) await step(`${sym}:range2`, `range ${fmt(pct(0.70))}–${fmt(pct(0.94))} below the price with ${fmt(use)} mUSDC`, () =>
      vault.addLiquidity(idx, 0n, use, 0n, pct(0.70), pct(0.94)))

    // 5. trades through the pool so the ranges earn fees
    await approve(USDC, pool.target, M(500_000)); await approve(token.target, pool.target, M(500_000))
    const poolW = pool.connect(wallet)
    for (const [i, [buying, amt]] of TRADES.entries()) {
      await step(`${sym}:trade${i}`, `GP ${buying ? 'buys with' : 'sells'} ${amt.toLocaleString('en-US')} ${buying ? 'mUSDC' : sym}`, () => poolW.swap(buying, M(amt), 0n, 0n, me))
      await sleep(5000)
    }
  }
  console.log('\nDone. Reload the dashboard → Vaults → Earn pool fees: liquidity vaults.')
}

main().catch((e) => { console.error('\nStopped:', e.shortMessage || e.message, '\nRun the same command again; it continues where it stopped.'); process.exit(1) })
