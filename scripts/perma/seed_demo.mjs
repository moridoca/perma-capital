// Seed the live Arbitrum Sepolia deployment with the demo data: sold-out sales, pools, portfolio
// companies (deployments at cost), revaluations, exit proceeds, Q3 + Q4 reports, a few trades.
//
//   mkdir perma-seed && cd perma-seed && npm init -y && npm i ethers@6
//   copy this file into that folder, then:
//   GP_KEY=0x<private key of the GP wallet 0x4541…aCc7> node seed_demo.mjs
//
// Takes about 25 minutes (each deployment waits one voting period = 3 min; the three funds run
// side by side). Safe to re-run after a crash: finished steps are kept in seed-progress.json and
// a queued deployment found on-chain is simply executed.
// Needs a little Arbitrum Sepolia ETH on the GP wallet for gas. mUSDC is minted by the script.

import { ethers } from 'ethers'
import fs from 'node:fs'

const RPC = process.env.RPC || 'https://sepolia-rollup.arbitrum.io/rpc'
const SITE = 'https://moridoca.github.io/perma-capital/'
const USDC = '0xfE73526704Be07812131eeC152548b0F47e46841'
const REPORTS = '0x3a26278e43dE52C124Ad4a15B991054a1C9Bb3f1'
const FUNDS = {
  pBUY: '0xa64Abced12e23029C9d7Cd7FF0a19355446E79cE',
  pGRO: '0x04274BCDadb8F4757646bdAfEAa141f5Ddb3927c',
  pAGR: '0x489dC52840a489BF4FA7e28095E23b9FC6f0a1F0',
  pCRD: '0x9ae956Bd46F3b3749b2f551D7Da5b3A54D25347F',
}
const M = (n) => BigInt(Math.round(n * 1e6)) // whole mUSDC / tokens -> 6 decimals

// The plan follows the report files in docs/reports/full: every sale sells out (9.5M) and almost all
// of the cash goes into the companies (the example companies scaled x12 pBUY, x15 pGRO, x14 pAGR).
// Amounts in mUSDC. A deployment may be at most 25% of net assets (~2.375M), so larger ones go in two tranches.
const SALE = 9_500_000
const Q3_DEPLOY = { pBUY: [[2_640_000, 'Nordwerk Logistik GmbH'], [600_000, 'Kurhaus Facility Services']],
  pGRO: [[2_250_000, 'Lumen Ledger'], [1_500_000, 'VoltaGrid Storage']],
  pAGR: [[3_640_000, 'Finca Las Encinas'], [1_260_000, 'Hochland Weiderind']] }
const Q3_MARK = { pBUY: 3_480_000 } // pGRO 3,750,000 and pAGR 4,900,000 equal cost
const EXIT = { fund: 'pBUY', proceeds: 660_000, remaining: 2_880_000 } // Kurhaus sold to management (cost 600,000)
const Q4_DEPLOY = { pBUY: [[2_160_000, 'Hessen Dental Labs'], [1_920_000, 'Fulda Haustechnik GmbH'], [1_680_000, 'Vogelsberg Metallbau GmbH']],
  pGRO: [[1_800_000, 'Kelpwise Bio'], [1_950_000, 'ChargeFleet'], [1_350_000, 'Aqualoop Sensors']],
  pAGR: [[1_050_000, 'Omaruru Rangeland Restoration'], [2_100_000, 'Montado Alentejo'], [840_000, 'Vogelsberg Hofkäserei']] }
const Q4_MARK = { pBUY: 9_158_400, pGRO: 9_216_000, pAGR: 8_883_000 }
const REPORT_FILES = {
  '2026-Q3': { pBUY: 'reports/full/pbuy-2026-q3.json', pGRO: 'reports/full/pgro-2026-q3.json', pAGR: 'reports/full/pagr-2026-q3.json' },
  '2026-Q4': { pBUY: 'reports/full/pbuy-2026-q4.json', pGRO: 'reports/full/pgro-2026-q4.json', pAGR: 'reports/full/pagr-2026-q4.json' },
}
const CREDIT_SALE = 300_000 // pCRD: sale stays open, to show the primary-sale stage
const TRADES = [[true, 150_000], [false, 80_000], [true, 120_000], [false, 40_000], [true, 60_000]] // [buying, amount]
const MAX_TRANCHE = 2_300_000

// fund -> [[amount, memo]] into rounds of one deployment per fund, splitting large ones into tranches
function rounds(plan) {
  const q = Object.fromEntries(Object.entries(plan).map(([n, list]) => [n, list.flatMap(([amt, memo]) => {
    const k = Math.ceil(amt / MAX_TRANCHE)
    return Array.from({ length: k }, (_, i) => [amt / k, k > 1 ? `${memo} (tranche ${i + 1}/${k})` : memo])
  })]))
  const len = Math.max(...Object.values(q).map((l) => l.length))
  return Array.from({ length: len }, (_, i) => Object.fromEntries(Object.entries(q).filter(([, l]) => l[i]).map(([n, l]) => [n, l[i]])))
}

const FUND_ABI = [
  'function gp() view returns (address)', 'function saleClosed() view returns (bool)', 'function sold() view returns (uint256)',
  'function investedValue() view returns (uint256)', 'function deployAmount() view returns (uint256)', 'function deployReadyAt() view returns (uint256)',
  'function token() view returns (address)', 'function pool() view returns (address)',
  'function buy(uint256)', 'function closeSale()', 'function deployCapital(address,uint256,string)', 'function executeDeployment()',
  'function markInvestments(uint256,string)', 'function returnProceeds(uint256,uint256)',
]
const ERC20_ABI = ['function balanceOf(address) view returns (uint256)', 'function allowance(address,address) view returns (uint256)',
  'function approve(address,uint256) returns (bool)', 'function mint(address,uint256)']
const POOL_ABI = ['function swap(bool,uint256,uint256,uint256,address) returns (uint256,uint256)', 'function price() view returns (uint256)']
const REG_ABI = ['function count(address) view returns (uint256)', 'function report(address,uint256) view returns (tuple(string period,string uri,bytes32 contentHash,uint256 reportedValue,uint256 investedValue,uint64 publishedAt,address publisher))',
  'function publish(address,string,string,bytes32,uint256) returns (uint256)']

if (!process.env.GP_KEY) { console.error('Set GP_KEY to the GP wallet\'s private key.'); process.exit(1) }
const provider = new ethers.JsonRpcProvider(RPC, 421614)
const wallet = new ethers.Wallet(process.env.GP_KEY, provider)
const me = wallet.address
const usdc = new ethers.Contract(USDC, ERC20_ABI, wallet)
const reg = new ethers.Contract(REPORTS, REG_ABI, wallet)
const fund = Object.fromEntries(Object.entries(FUNDS).map(([k, a]) => [k, new ethers.Contract(a, FUND_ABI, wallet)]))

const PROG = 'seed-progress.json'
const done = fs.existsSync(PROG) ? JSON.parse(fs.readFileSync(PROG, 'utf8')) : {}
const mark = (k) => { done[k] = true; fs.writeFileSync(PROG, JSON.stringify(done, null, 1)) }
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
      if (attempt >= 3 || /revert|Fund:|Reports:|Pool:/.test(why)) { console.error('  ✗', label, '→', why); throw e }
      console.log('  … retry', label, '(' + why + ')'); await sleep(4000)
    }
  }
}
async function step(key, label, fn) { if (done[key]) return; await send(label, fn); mark(key) }
async function approve(token, spender, need) {
  const c = new ethers.Contract(token, ERC20_ABI, wallet)
  if ((await c.allowance(me, spender)) < need) await send('approve ' + spender.slice(0, 8), () => c.approve(spender, ethers.MaxUint256))
}
async function chainNow() { return BigInt((await provider.getBlock('latest')).timestamp) }

// One round: announce a deployment in each fund, wait one voting period, send them all.
async function deployRound(tag, round) {
  const names = Object.keys(round)
  if (names.every((n) => done[`${tag}:${n}:exec`])) return
  console.log(`\n${tag}: ` + names.map((n) => `${n} → ${round[n][1]}`).join(' · '))
  for (const n of names) {
    if (done[`${tag}:${n}:exec`]) continue
    if ((await fund[n].deployAmount()) > 0n) { mark(`${tag}:${n}:queued`); continue } // already queued (re-run)
    const [amt, memo] = round[n]
    await step(`${tag}:${n}:queued`, `${n} announce ${amt.toLocaleString('en-US')} ${memo}`, () => fund[n].deployCapital(me, M(amt), memo))
  }
  let ready = 0n
  for (const n of names) { const r = await fund[n].deployReadyAt(); if (r > ready) ready = r }
  for (let now = await chainNow(); now < ready; now = await chainNow()) {
    process.stdout.write(`\r  waiting for the voting period: ${ready - now}s   `); await sleep(Math.min(15, Number(ready - now) + 2) * 1000)
  }
  process.stdout.write('\r')
  for (const n of names) {
    if (done[`${tag}:${n}:exec`]) continue
    if ((await fund[n].deployAmount()) === 0n) { mark(`${tag}:${n}:exec`); continue }
    await step(`${tag}:${n}:exec`, `${n} send deployment`, () => fund[n].executeDeployment())
  }
}

async function publishReports(period) {
  console.log(`\nPublish ${period} reports`)
  for (const [n, uri] of Object.entries(REPORT_FILES[period])) {
    if (done[`report:${period}:${n}`]) continue
    const cnt = await reg.count(FUNDS[n])
    let already = false
    for (let i = 0n; i < cnt; i++) if ((await reg.report(FUNDS[n], i)).period === period) already = true
    if (already) { mark(`report:${period}:${n}`); continue }
    const res = await fetch(SITE + uri, { cache: 'no-store' })
    if (!res.ok) throw new Error(`cannot download ${SITE + uri}: ${res.status}`)
    const bytes = new Uint8Array(await res.arrayBuffer())
    const j = JSON.parse(new TextDecoder().decode(bytes))
    if (j.period !== period || j.fund !== n) throw new Error(`${uri} is ${j.fund} ${j.period}, expected ${n} ${period}`)
    await step(`report:${period}:${n}`, `${n} publish ${period} (value ${j.portfolioValue.toLocaleString('en-US')})`,
      () => reg.publish(FUNDS[n], period, uri, ethers.keccak256(bytes), M(j.portfolioValue)))
  }
}

async function main() {
  const net = await provider.getNetwork()
  if (net.chainId !== 421614n) throw new Error('not Arbitrum Sepolia')
  console.log('GP wallet', me, '· ETH', ethers.formatEther(await provider.getBalance(me)))
  for (const files of Object.values(REPORT_FILES)) for (const uri of Object.values(files)) {
    const r = await fetch(SITE + uri, { cache: 'no-store' })
    if (!r.ok) throw new Error(`report file not online yet: ${SITE + uri} (${r.status}). Push docs/reports/full to GitHub and wait for Pages to deploy.`)
  }
  for (const [n, f] of Object.entries(fund)) if ((await f.gp()).toLowerCase() !== me.toLowerCase()) throw new Error(`this key is not the GP of ${n}`)

  // 0. play money: sales 3 × 9.5M + 300k credit + exit proceeds + trades
  const need = M(SALE * 3 + CREDIT_SALE + EXIT.proceeds + 600_000)
  const bal = await usdc.balanceOf(me)
  if (bal < need) await send(`mint ${fmt(need - bal)} mUSDC`, () => usdc.mint(me, need - bal))

  // 1. primary sales, then close and open the pools (pCRD stays open)
  console.log('\nPrimary sales')
  for (const n of ['pBUY', 'pGRO', 'pAGR', 'pCRD']) {
    const target = M(n === 'pCRD' ? CREDIT_SALE : SALE)
    if (await fund[n].saleClosed()) continue
    const sold = await fund[n].sold()
    if (sold >= target) continue
    await approve(USDC, FUNDS[n], target - sold)
    await send(`${n} buy ${fmt(target - sold)} tokens at $1.00`, () => fund[n].buy(target - sold))
  }
  for (const n of ['pBUY', 'pGRO', 'pAGR']) if (!(await fund[n].saleClosed())) await send(`${n} close the sale, open the market`, () => fund[n].closeSale())

  // 2. Q3: deployments at cost, valuation, reports
  for (const [i, r] of rounds(Q3_DEPLOY).entries()) await deployRound(`Q3-${i + 1}`, r)
  for (const [n, v] of Object.entries(Q3_MARK)) await step(`mark:Q3:${n}`, `${n} revalue to ${v.toLocaleString('en-US')}`, () => fund[n].markInvestments(M(v), '2026-Q3 valuation'))
  await publishReports('2026-Q3')

  // 3. Q4: pBUY sells Kurhaus to management; the proceeds come back into the vault
  if (!done['exit:pBUY']) {
    await approve(USDC, FUNDS.pBUY, M(EXIT.proceeds))
    await step('exit:pBUY', `pBUY return exit proceeds ${EXIT.proceeds.toLocaleString('en-US')} (Kurhaus sold), portfolio now ${EXIT.remaining.toLocaleString('en-US')}`,
      () => fund.pBUY.returnProceeds(M(EXIT.proceeds), M(EXIT.remaining)))
  }
  for (const [i, r] of rounds(Q4_DEPLOY).entries()) await deployRound(`Q4-${i + 1}`, r)
  for (const [n, v] of Object.entries(Q4_MARK)) await step(`mark:Q4:${n}`, `${n} revalue to ${v.toLocaleString('en-US')}`, () => fund[n].markInvestments(M(v), '2026-Q4 valuation'))
  await publishReports('2026-Q4')

  // 4. some trades in each pool so the chart, depth and trade tape have data
  console.log('\nTrades in the pools')
  for (const n of ['pBUY', 'pGRO', 'pAGR']) {
    const pool = new ethers.Contract(await fund[n].pool(), POOL_ABI, wallet)
    const token = await fund[n].token()
    await approve(USDC, pool.target, M(100_000)); await approve(token, pool.target, M(100_000))
    for (const [i, [buying, amt]] of TRADES.entries()) {
      await step(`trade:${n}:${i}`, `${n} ${buying ? 'buy with' : 'sell'} ${amt.toLocaleString('en-US')} ${buying ? 'mUSDC' : 'tokens'}`,
        () => pool.swap(buying, M(amt), 0n, 0n, me))
      await sleep(10000) // spread the trades over time so the candles show movement
    }
  }

  console.log('\nDone. State now:')
  for (const n of Object.keys(FUNDS)) {
    const f = fund[n]
    console.log(`  ${n}: sold ${fmt(await f.sold())} · sale ${(await f.saleClosed()) ? 'closed' : 'open'} · invested ${fmt(await f.investedValue())} · reports ${await reg.count(FUNDS[n])}`)
  }
  console.log('\nReload ' + SITE + '?net=arbitrum')
}

main().catch((e) => { console.error('\nStopped:', e.shortMessage || e.message, '\nFix the cause and run the same command again; it continues where it stopped.'); process.exit(1) })
