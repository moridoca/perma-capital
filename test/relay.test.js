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

  // A second relay with the same wallet (like a second serverless instance): fee cap, per-IP limits, async answers
  const owner2 = accts[5], owner3 = accts[6], owner4 = accts[7]
  const relay2 = createRelay({ wallet: relayer, factory: afAddr, chainId: 421614, usdc: await usdc.getAddress(), faucet: true, maxFeeGwei: '100', ipLimits: { ipEnable: [1, 3600000] } })
  const call2 = (m, p, b, ip) => relay2.handle(m, p, JSON.parse(JSON.stringify(b || {}, (k, v) => (typeof v === 'bigint' ? v.toString() : v))), { ip })
  const grant = async (who) => {
    const gg = { owner: who.address, key: key.address, expiry: (await ts()) + 3600, volumeCap: U(500000), maxPremiumBps: 1000, maxDiscountBps: 2000, label: E.encodeBytes32String('k'), nonce: 0, deadline: (await ts()) + 300 }
    return { grant: gg, sig: await who.signTypedData(fdom, TYPES.ENABLE, gg) }
  }
  const e2 = await call2('POST', '/enable', await grant(owner2), '1.2.3.4')
  assert.strictEqual(e2.status, 200, JSON.stringify(e2.body)); assert(e2.body.ms && e2.body.ms.check >= 0 && e2.body.ms.wait >= 0)
  const e3 = await call2('POST', '/enable', await grant(owner3), '1.2.3.4')
  assert.strictEqual(e3.status, 429, JSON.stringify(e3.body))
  const e4 = await call2('POST', '/enable', await grant(owner4), '5.6.7.8')
  assert.strictEqual(e4.status, 200, JSON.stringify(e4.body))
  ok('per-IP limit on /enable (the costly call): a second enable from the same address within the hour is refused (429), another address works; answers carry "ms"')

  const acct2 = e2.body.account
  const f2 = await call2('POST', '/faucet', { account: acct2, amount: U(1000), wait: false }, '1.2.3.4')
  assert.strictEqual(f2.status, 200, JSON.stringify(f2.body)); assert(/^0x[0-9a-f]{64}$/.test(f2.body.tx)); assert.strictEqual(f2.body.block, undefined)
  assert.strictEqual((await provider.getTransactionReceipt(f2.body.tx)).status, 1)
  const odom2 = { name: 'PERMA TradingAccount', version: '1', chainId: 421614, verifyingContract: acct2 }
  const o2 = { kind: 2, fundIndex: 0, amount: U(100), minOut: 0, limitPrice: 0, nonce: 1, deadline: (await ts()) + 60 }
  const q2 = await call2('POST', '/order', { account: acct2, order: o2, sig: await key.signTypedData(odom2, TYPES.ORDER, o2), wait: false }, '1.2.3.4')
  assert.strictEqual(q2.status, 200, JSON.stringify(q2.body)); assert(q2.body.tx && q2.body.ms.send >= 0)
  const rc2 = await provider.getTransactionReceipt(q2.body.tx)
  assert.strictEqual(rc2.status, 1); assert(rc2.gasPrice <= E.parseUnits('100', 'gwei'))
  assert.strictEqual(await token.balanceOf(acct2), U(100))
  ok('"wait": false answers once the transaction is sent ({ tx }); the order lands; the fee stays under the cap')

  // the first relay still counts the wallet's nonce from before relay2 sent: it must fetch it again and retry once
  const f3 = await call('POST', '/faucet', { account: acct2, amount: U(1) })
  assert.strictEqual(f3.status, 200, JSON.stringify(f3.body)); assert.strictEqual(f3.body.status, 1)
  ok('a stale nonce (another instance sent meanwhile) is fetched again and the send retried')

  const relay3 = createRelay({ wallet: relayer, factory: afAddr, chainId: 421614, usdc: await usdc.getAddress(), faucet: true, minBalance: E.parseEther('1000000') })
  const f4 = await relay3.handle('POST', '/faucet', { account: acct2, amount: '1' }, {})
  assert.strictEqual(f4.status, 503, JSON.stringify(f4.body))
  const o4 = { kind: 2, fundIndex: 0, amount: U(1), minOut: 0, limitPrice: 0, nonce: 2, deadline: (await ts()) + 60 }
  const q4 = await relay3.handle('POST', '/order', JSON.parse(JSON.stringify({ account: acct2, order: o4, sig: await key.signTypedData(odom2, TYPES.ORDER, o4) }, (k, v) => (typeof v === 'bigint' ? v.toString() : v))), {})
  assert.strictEqual(q4.status, 200, JSON.stringify(q4.body))
  ok('below the ETH reserve the faucet (and /enable) pause with 503; orders still go through')

  // POST /info: reads like Hyperliquid's
  const meta = await call2('POST', '/info', { type: 'meta' }, '1.2.3.4')
  assert.strictEqual(meta.status, 200, JSON.stringify(meta.body)); assert.strictEqual(meta.body.universe[0].name, 'pBUY'); assert.strictEqual(meta.body.universe[0].token, await token.getAddress())
  const st = await call2('POST', '/info', { type: 'userState', user: account }, '1.2.3.4')
  assert.strictEqual(st.status, 200, JSON.stringify(st.body)); assert.strictEqual(st.body.assetPositions[0].coin, 'pBUY'); assert.strictEqual(st.body.assetPositions[0].szi, E.formatUnits(await token.balanceOf(account), 6))
  const ta = await call2('POST', '/info', { type: 'tradingAccount', user: owner.address }, '1.2.3.4')
  assert.strictEqual(ta.body.account, account)
  const ag = await call2('POST', '/info', { type: 'agents', user: owner.address }, '1.2.3.4')
  assert.strictEqual(ag.status, 200, JSON.stringify(ag.body)); assert.strictEqual(ag.body.agents.length, 1); assert.strictEqual(ag.body.agents[0].key, key.address)
  assert.strictEqual(ag.body.agents[0].active, false); assert.strictEqual(ag.body.agents[0].name, 'Test browser')
  const ag2 = await call2('POST', '/info', { type: 'agents', user: owner2.address }, '1.2.3.4')
  assert.strictEqual(ag2.body.agents[0].active, true)
  const mids = await call2('POST', '/info', { type: 'allMids' }, '1.2.3.4')
  assert.strictEqual(mids.status, 200); assert.deepStrictEqual(mids.body, {}) // the fund is still in its sale: no pool price yet
  const fills = await call2('POST', '/info', { type: 'userFills', user: account }, '1.2.3.4')
  assert.strictEqual(fills.status, 200); assert(Array.isArray(fills.body))
  assert.strictEqual((await call2('POST', '/info', { type: 'nope' }, '1.2.3.4')).status, 400)
  assert.strictEqual((await call2('POST', '/info', { type: 'l2Book', coin: 'XYZ' }, '1.2.3.4')).status, 400)
  ok('POST /info: meta, userState, tradingAccount, agents (names, limits, active or revoked), allMids, userFills; unknown types and coins 400')

  // POST /exchange: the same routes under one path, and several signed orders at once
  const mk = async (n) => { const x = { kind: 2, fundIndex: 0, amount: U(10), minOut: 0, limitPrice: 0, nonce: 100 + n, deadline: (await ts()) + 60 }; return { order: x, sig: await key.signTypedData(odom2, TYPES.ORDER, x) } }
  const before = await token.balanceOf(acct2)
  const bx = await call2('POST', '/exchange', { type: 'orders', account: acct2, orders: [await mk(1), await mk(2), await mk(1)] }, '1.2.3.4')
  assert.strictEqual(bx.status, 200, JSON.stringify(bx.body))
  const okN = bx.body.statuses.filter((x) => x.status === 1).length, refused = bx.body.statuses.filter((x) => x.status === 400)
  assert.strictEqual(okN, 2, JSON.stringify(bx.body)); assert.strictEqual(refused.length, 1)
  assert.strictEqual(await token.balanceOf(acct2), before + U(20))
  const one = await call2('POST', '/exchange', Object.assign({ type: 'order', account: acct2, wait: false }, await mk(3)), '1.2.3.4')
  assert.strictEqual(one.status, 200, JSON.stringify(one.body)); assert(one.body.tx)
  assert.strictEqual((await call2('POST', '/exchange', { type: 'orders', account: acct2, orders: [] }, '1.2.3.4')).status, 400)
  ok('POST /exchange: "orders" sends several signed orders at once (a reused nonce is refused alone); "order" is /order')

  // dryRun: the same checks and the contract's answer, nothing sent, the nonce stays free
  const dry = await mk(4), bal1 = await provider.getBalance(relayer.address), tok1 = await token.balanceOf(acct2)
  const d1 = await call2('POST', '/exchange', Object.assign({ type: 'order', account: acct2, dryRun: true }, dry), '1.2.3.4')
  assert.strictEqual(d1.status, 200, JSON.stringify(d1.body)); assert.strictEqual(d1.body.dryRun, true); assert.strictEqual(d1.body.out, String(U(10))); assert.strictEqual(d1.body.signer, key.address)
  assert(BigInt(d1.body.gas) > 0n); assert.strictEqual(d1.body.tx, undefined)
  assert.strictEqual(await provider.getBalance(relayer.address), bal1); assert.strictEqual(await token.balanceOf(acct2), tok1)
  const d2 = await call2('POST', '/exchange', { type: 'orders', account: acct2, dryRun: true, orders: [dry, await mk(1)] }, '1.2.3.4')
  assert.strictEqual(d2.body.statuses[0].dryRun, true); assert.strictEqual(d2.body.statuses[1].status, 422); assert(/nonce used/.test(d2.body.statuses[1].error))
  const s1 = await call2('POST', '/exchange', Object.assign({ type: 'order', account: acct2 }, dry), '1.2.3.4')
  assert.strictEqual(s1.status, 200, JSON.stringify(s1.body)); assert.strictEqual(await token.balanceOf(acct2), tok1 + U(10))
  ok('"dryRun": true checks a signed order and returns what it would do ({ out, used, gas }) without sending; the same order sends afterwards')

  // Shared limits: two relays (two serverless instances) count together through one store (a fake Upstash REST server)
  const { createLimiter } = require('../relay/limits')
  const http = require('http'), kv = new Map(), auth = []
  const fake = http.createServer((req, res) => {
    let raw = ''; req.on('data', (c) => { raw += c }); req.on('end', () => {
      auth.push(req.headers.authorization)
      const out = JSON.parse(raw).map(([cmd, k]) => {
        if (cmd === 'INCR') { kv.set(k, (Number(kv.get(k)) || 0) + 1); return { result: kv.get(k) } }
        if (cmd === 'GET') return { result: kv.has(k) ? String(kv.get(k)) : null }
        return { result: 1 }
      })
      res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(out))
    })
  })
  await new Promise((r) => fake.listen(0, '127.0.0.1', r))
  const store = { redisUrl: 'http://127.0.0.1:' + fake.address().port, redisToken: 'test-token' }
  const ra = createRelay({ wallet: relayer, factory: afAddr, chainId: 421614, store, ipLimits: { ipInfo: [3, 60000] } })
  const rb = createRelay({ wallet: relayer, factory: afAddr, chainId: 421614, store, ipLimits: { ipInfo: [3, 60000] } })
  const sh = []
  for (const r of [ra, rb, ra, rb]) sh.push((await r.handle('POST', '/info', { type: 'meta' }, { ip: '9.9.9.9' })).status)
  assert.deepStrictEqual(sh, [200, 200, 200, 429], sh.join())
  assert.strictEqual((await ra.handle('GET', '/health')).body.limits, 'shared')
  assert(auth.every((a) => a === 'Bearer test-token'))
  fake.close()
  const quiet = { error: () => {} }
  const down = createLimiter({ redisUrl: 'http://127.0.0.1:1', redisToken: 'x', timeoutMs: 200, log: quiet })
  await down.check([['k', [2, 60000], 'test']]); await down.check([['k', [2, 60000], 'test']])
  await assert.rejects(down.check([['k', [2, 60000], 'test']]), /at most 2 a minute/)
  assert.strictEqual(down.stats.sharedFail, 2)
  ok('shared limits: two relay instances count together in the store (the 4th read from one address is refused); if the store is down, the memory limits still hold')
  console.log('# ' + n + ' checks passed')
})().catch((e) => { console.error(e); process.exit(1) })
