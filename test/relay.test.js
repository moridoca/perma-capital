// The relay (relay/relay.js) against the real contracts on Hardhat: it submits gas-less messages and pays the gas,
// refuses what the contracts would refuse before spending gas, and relays only to its own factory's accounts.
const assert = require('assert')
const hre = require('hardhat'), { ethers: E } = require('ethers'), fs = require('fs'), path = require('path')
const { createRelay, TYPES } = require('../relay/relay')
const ART = JSON.parse(fs.readFileSync(path.join(__dirname, 'artifacts.json'), 'utf8'))
const U = (n) => E.parseUnits(String(n), 6)
let n = 0
const ok = (s) => console.log('ok ' + String(++n).padStart(2) + ' - ' + s)

;(async () => {
  const provider = new E.BrowserProvider(hre.network.provider, 421614)
  provider.pollingInterval = 50
  const accts = await provider.listAccounts()
  const [gp, alice, owner, other] = accts, relayer = accts[9]
  const deploy = async (name, args) => { const c = await new E.ContractFactory(ART[name].abi, ART[name].bytecode, gp).deploy(...args); await c.waitForDeployment(); return c }
  const send = async (p) => (await p).wait()
  const usdc = await deploy('MockUSDC', [])
  const manager = await deploy('PoolManager', [gp.address])
  const comp = await deploy('ComponentDeployer', [])
  const fd = await deploy('SubFundDeployer', [await comp.getAddress(), await manager.getAddress()])
  const umbrella = await deploy('UmbrellaFactory', [await usdc.getAddress(), await fd.getAddress(), 31536000, 604800])
  await send(umbrella.createSubFund('Perma Buyout', 'pBUY'))
  const ov = await umbrella.overview(0)
  const token = new E.Contract(ov[2], ART.FundToken.abi, gp)
  const af = await deploy('TradingAccountFactory', [await umbrella.getAddress()]), afAddr = await af.getAddress()
  const relay = createRelay({ wallet: relayer, factory: afAddr, chainId: 421614, usdc: await usdc.getAddress(), faucet: true, perMinute: 6 })
  const call = (m, p, b) => relay.handle(m, p, JSON.parse(JSON.stringify(b || {}, (k, v) => (typeof v === 'bigint' ? v.toString() : v))))
  const ts = async () => (await provider.getBlock('latest')).timestamp

  const h = await call('GET', '/health')
  assert.strictEqual(h.status, 200); assert.strictEqual(h.body.relayer, relayer.address); assert(h.body.faucet)
  ok('GET /health: relayer ' + relayer.address.slice(0, 10) + '…, chain 421614, faucet on')

  // enable: the owner signs once, the relay creates the account and starts the session
  const fdom = { name: 'PERMA Trading', version: '1', chainId: 421614, verifyingContract: afAddr }
  const key = E.Wallet.createRandom()
  const g = { owner: owner.address, key: key.address, expiry: (await ts()) + 3600, volumeCap: U(500000), maxPremiumBps: 1000, maxDiscountBps: 2000, label: E.encodeBytes32String('Test browser'), nonce: 0, deadline: (await ts()) + 300 }
  const gsig = await owner.signTypedData(fdom, TYPES.ENABLE, g)
  const wrong = await call('POST', '/enable', { grant: Object.assign({}, g, { volumeCap: U(1) }), sig: gsig })
  assert.strictEqual(wrong.status, 401)
  const e1 = await call('POST', '/enable', { grant: g, sig: gsig })
  assert.strictEqual(e1.status, 200, JSON.stringify(e1.body)); assert.strictEqual(e1.body.status, 1)
  const account = e1.body.account
  assert.strictEqual(account, await af.accountOf(owner.address))
  const again = await call('POST', '/enable', { grant: g, sig: gsig })
  assert.strictEqual(again.status, 422); assert(/bad nonce/.test(again.body.error), again.body.error)
  ok('POST /enable: a changed grant is refused (401) before any gas; the signed one creates account ' + account.slice(0, 10) + '… ; the replay is refused by simulation (422 bad nonce)')

  // faucet into the account, then a signed primary buy: the key never holds ETH
  const f1 = await call('POST', '/faucet', { account, amount: U(100000) })
  assert.strictEqual(f1.status, 200, JSON.stringify(f1.body)); assert.strictEqual(await usdc.balanceOf(account), U(100000))
  assert.strictEqual((await call('POST', '/faucet', { account: alice.address, amount: U(1) })).status, 400)
  assert.strictEqual((await call('POST', '/faucet', { account, amount: U(2000000) })).status, 400)
  const odom = { name: 'PERMA TradingAccount', version: '1', chainId: 421614, verifyingContract: account }
  const o = { kind: 2, fundIndex: 0, amount: U(40000), minOut: 0, limitPrice: 0, nonce: 7, deadline: (await ts()) + 60 }
  const osig = await key.signTypedData(odom, TYPES.ORDER, o)
  const r1 = await call('POST', '/order', { account, order: o, sig: osig })
  assert.strictEqual(r1.status, 200, JSON.stringify(r1.body)); assert.strictEqual(r1.body.signer, key.address)
  assert.strictEqual(await token.balanceOf(account), U(40000)); assert.strictEqual(await provider.getBalance(key.address), 0n)
  ok('POST /faucet mints test mUSDC into the account (not to other addresses, at most 1,000,000); POST /order: a signed primary buy of 40,000 tokens, the key has 0 ETH')

  const r2 = await call('POST', '/order', { account, order: o, sig: osig })
  assert.strictEqual(r2.status, 422); assert(/nonce used/.test(r2.body.error))
  const over = Object.assign({}, o, { amount: U(600000), nonce: 8 })
  const r3 = await call('POST', '/order', { account, order: over, sig: await key.signTypedData(odom, TYPES.ORDER, over) })
  assert.strictEqual(r3.status, 422); assert(/volume cap/.test(r3.body.error), r3.body.error)
  const r4 = await call('POST', '/order', { account: afAddr, order: o, sig: osig })
  assert.strictEqual(r4.status, 400)
  const bal0 = await provider.getBalance(relayer.address)
  const r5 = await call('POST', '/order', { account, order: Object.assign({}, o, { nonce: 9 }), sig: osig })
  assert.strictEqual(r5.status, 422); assert.strictEqual(await provider.getBalance(relayer.address), bal0, 'refused orders cost the relay no gas')
  ok('a replay, an order above the volume cap and a tampered order are refused by simulation (no gas spent); the relay only relays to its own factory\'s accounts')

  // revoke by signature, then the key's orders stop
  const rv = { owner: owner.address, key: key.address, nonce: 1, deadline: (await ts()) + 300 }
  const v1 = await call('POST', '/revoke', Object.assign({}, rv, { sig: await owner.signTypedData(fdom, TYPES.REVOKE, rv) }))
  assert.strictEqual(v1.status, 200, JSON.stringify(v1.body))
  const late = Object.assign({}, o, { nonce: 10, amount: U(1) })
  const r6 = await call('POST', '/order', { account, order: late, sig: await key.signTypedData(odom, TYPES.ORDER, late) })
  assert.strictEqual(r6.status, 422); assert(/no active session/.test(r6.body.error))
  ok('POST /revoke: the owner\'s signature ends the key\'s session; its next order is refused')

  let limited = 0
  for (let i = 0; i < 8; i++) if ((await call('POST', '/faucet', { account, amount: 1 })).status === 429) limited++
  assert(limited > 0, 'rate limit')
  assert.strictEqual((await call('POST', '/nope')).status, 404)
  ok('rate limit per account (429), unknown routes 404')
  console.log('# ' + n + ' checks passed')
})().catch((e) => { console.error(e); process.exit(1) })
