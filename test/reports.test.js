// Off-chain financials anchored on-chain: the GP records where a report is and the hash of its bytes.
const assert = require('assert')
const hre = require('hardhat'), { ethers: E } = require('ethers'), fs = require('fs'), path = require('path')
const ART = JSON.parse(fs.readFileSync(path.join(__dirname, 'artifacts.json'), 'utf8'))
const U = (n) => E.parseUnits(String(n), 6)
let n = 0
const ok = (s) => console.log('ok ' + String(++n).padStart(2) + ' - ' + s)
const reverts = async (p, text) => { try { await (await p).wait() } catch (e) { const s = String(e.shortMessage || e.message) + JSON.stringify(e.revert || ''); assert(s.includes(text), 'reverted differently: ' + s.slice(0, 200)); return } assert.fail('expected a revert: ' + text) }
;(async () => {
  const provider = new E.BrowserProvider(hre.network.provider, 421614)
  provider.pollingInterval = 50
  const [gp, alice, newGp] = await provider.listAccounts()
  const deploy = async (name, args) => { const c = await new E.ContractFactory(ART[name].abi, ART[name].bytecode, gp).deploy(...args); await c.waitForDeployment(); return c }
  const send = async (p) => (await p).wait()
  const usdc = await deploy('MockUSDC', []), manager = await deploy('PoolManager', [gp.address]), comp = await deploy('ComponentDeployer', [])
  const fd = await deploy('SubFundDeployer', [await comp.getAddress(), await manager.getAddress()])
  const umbrella = await deploy('UmbrellaFactory', [await usdc.getAddress(), await fd.getAddress(), 31536000, 604800])
  await send(umbrella.createSubFund('Perma Buyout', 'pBUY'))
  const o = await umbrella.overview(0), fund = new E.Contract(o.fund, ART.SubFund.abi, gp)
  await send(usdc.mint(alice.address, U(1000000))); await send(usdc.connect(alice).approve(o.fund, E.MaxUint256))
  await send(fund.connect(alice).buy(U(1000000))); await send(fund.closeSale({ gasLimit: 3000000 }))
  // capital leaves in queued deployments of at most 25% of net assets, each after the voting period (audit #1)
  for (const part of [U(200000), U(200000)]) {
    await send(fund.deployCapital(gp.address, part, 'Acquisition: PortCo A'))
    await hre.network.provider.send('evm_increaseTime', [604801]); await hre.network.provider.send('evm_mine', [])
    await send(fund.executeDeployment())
  }
  const reg = await deploy('ReportRegistry', [])

  const bytes = fs.readFileSync(path.join(__dirname, '..', 'docs', 'reports', 'pbuy-2026-q4-example.json'))
  const hash = E.keccak256(bytes), rep = JSON.parse(bytes)
  await reverts(reg.connect(alice).publish(o.fund, '2026-Q4', 'reports/pbuy-2026-q4-example.json', hash, U(rep.portfolioValue)), "only the fund's GP")
  await reverts(reg.publish(o.fund, '2026-Q4', 'x', E.ZeroHash, 0), 'no hash')
  await send(reg.publish(o.fund, '2026-Q4', 'reports/pbuy-2026-q4-example.json', hash, U(rep.portfolioValue)))
  const r = await reg.report(o.fund, 0)
  assert.strictEqual(r.contentHash, hash); assert.strictEqual(r.reportedValue, U(400000)); assert.strictEqual(r.investedValue, U(400000)); assert.strictEqual(r.publisher, gp.address)
  ok('only the GP publishes; the record holds where the file is, the hash of its bytes, the value it states (400,000) and the on-chain investedValue of that moment (400,000)')

  const tampered = Buffer.from(bytes.toString().replace('"ebitda": 310000', '"ebitda": 510000'))
  assert.notStrictEqual(E.keccak256(tampered), r.contentHash)
  ok('a file changed after publishing (EBITDA 310,000 -> 510,000) no longer matches the recorded hash: readers see it')

  await send(fund.markInvestments(U(500000), 'Q4 valuation'))
  await send(reg.publish(o.fund, '2026-Q4', 'reports/pbuy-2026-q4-example.json', hash, U(rep.portfolioValue)))
  const r2 = await reg.report(o.fund, 1)
  assert.strictEqual(await reg.count(o.fund), 2n); assert.strictEqual(r2.investedValue, U(500000))
  ok('a second report for the same period is added, the first stays; it records investedValue 500,000 against the 400,000 the report states, so the mismatch is visible')

  await send(fund.proposeGPKey(newGp.address)); await send(fund.connect(newGp).acceptGPKey())
  await reverts(reg.publish(o.fund, '2027-Q1', 'y', hash, 0), "only the fund's GP")
  await send(reg.connect(newGp).publish(o.fund, '2027-Q1', 'y', hash, 0))
  ok('after the GP moves his role to a new wallet, only the new wallet can publish')
  console.log('# ' + n + ' checks passed')
})().catch((e) => { console.error(e); process.exit(1) })
