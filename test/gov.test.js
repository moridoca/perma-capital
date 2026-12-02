// Governance phase 1: the GP proposes, holders vote by locking tokens, an approved
// change waits in the timelock, then anyone executes it. Bounds, steps and the
// timelock floor hold whatever the vote says. See design/GOVERNANCE.md.
const assert = require('assert')
const { boot, openMarket, U, E } = require('./chain')
let n = 0, PROV = null
const ok = (name) => console.log('ok ' + String(++n).padStart(2) + ' - ' + name)
const why = (e) => String(e.reason || '') + ' ' + String(e.shortMessage || '') + ' ' + String(e.message || '')
const fails = async (p, text) => {
  try { await (await p).wait() } catch (e) {
    let s = why(e)
    if (!s.includes(text) && e.transaction) { try { await PROV.call(e.transaction) } catch (e2) { s += why(e2) } }
    assert(s.includes(text), 'expected revert "' + text + '", got: ' + s.slice(0, 300)); return
  }
  assert.fail('expected revert: ' + text)
}
const K = (s) => E.encodeBytes32String(s)
const SET = (key, v) => ({ key: K(key), kind: 0, a: v, b: 0, c: 0 })
const BOUNDS = (key, lo, hi, step) => ({ key: K(key), kind: 1, a: lo, b: hi, c: step })
const DOC = E.id('Discord thread + expert note')

;(async () => {
  const w = await boot()
  PROV = w.provider
  const { accts, fund, token, book } = w
  const send = async (p) => (await p).wait()
  const [gp, alice, bob, carol, dave] = accts
  const VOTE = Number(await fund.VOTING_PERIOD())
  const PD = 60, CD = 120, FLOOR = 30 // demo timelocks: parameter, constitutional, floor

  await openMarket(w, 1000000) // alice 600k, bob 300k, carol 100k
  const gov = await w.deploy('Governor', [await fund.getAddress(), PD, CD, FLOOR])
  const govAddr = await gov.getAddress()
  for (const a of [alice, bob, carol]) await send(token.connect(a).approve(govAddr, E.MaxUint256))

  // ---------- connecting ----------
  await fails(book.setParam(K('TAKER_FEE_BPS'), 1), 'Book: only governor')
  await fails(fund.setParam(K('RESERVE_BPS'), 300), 'Fund: only governor')
  await fails(fund.connect(alice).setGovernor(govAddr), 'Fund: only GP')
  await send(fund.setGovernor(govAddr))
  await fails(fund.setGovernor(alice.address), 'Fund: governor set')
  assert.strictEqual(await fund.governor(), govAddr)
  assert.strictEqual(await gov.keyCount(), 13n)
  assert.strictEqual(await gov.value(K('TAKER_FEE_BPS')), await book.TAKER_FEE_BPS())
  assert.strictEqual(await gov.value(K('RESERVE_BPS')), await fund.RESERVE_BPS())
  ok('GP connects the Governor once; before that and from anyone else the fund and book refuse parameter changes; 13 parameters registered at today\'s values')

  // ---------- only the GP proposes, inside bounds and step ----------
  await fails(gov.connect(alice).propose([SET('TAKER_FEE_BPS', 10)], DOC, 'x'), 'Gov: only GP proposes')
  await fails(gov.propose([SET('TAKER_FEE_BPS', 10)], E.ZeroHash, 'x'), 'Gov: document hash missing')
  await fails(gov.propose([SET('TAKER_FEE_BPS', 51)], DOC, 'x'), 'Gov: outside bounds')
  await fails(gov.propose([SET('RESERVE_BPS', 1000)], DOC, 'x'), 'Gov: step too large')
  await fails(gov.propose([SET('NOPE', 1)], DOC, 'x'), 'Gov: unknown key')
  await fails(gov.propose([BOUNDS('PARAM_DELAY', FLOOR - 1, 600, 60)], DOC, 'x'), 'Gov: below the floor')
  await fails(gov.propose([BOUNDS('TAKER_FEE_BPS', 10, 50, 10)], DOC, 'x'), 'Gov: bounds must hold the value')
  ok('only the GP proposes, with a document hash; values outside bounds, steps too large, unknown keys, bounds below the timelock floor are refused')

  // ---------- parameter vote passes: timelock, then anyone executes ----------
  {
    const id = 0
    await send(gov.propose([SET('TAKER_FEE_BPS', 10), SET('RESERVE_BPS', 700), SET('ISSUE_PREMIUM_BPS', 30)], DOC, 'fees and reserve'))
    const p = await gov.proposals(id)
    assert.strictEqual(p.class, 0n, 'parameter class')
    assert.strictEqual(p.quorumBps, 2000n)
    await fails(gov.vote(id, true, U(1)), 'Gov: GP cannot vote')
    await send(gov.connect(bob).vote(id, true, U(300000)))
    await send(gov.connect(carol).vote(id, false, U(50000)))
    await fails(gov.connect(carol).vote(id, true, U(1)), 'Gov: already voted against')
    assert.strictEqual(await token.balanceOf(govAddr), U(350000), 'votes are locked tokens')
    await fails(gov.queue(id), 'Gov: vote running')
    await fails(gov.connect(bob).withdraw(id), 'Gov: vote running')
    await w.warpAtLeast(VOTE + 1)
    await send(gov.connect(dave).queue(id))
    assert.strictEqual((await gov.proposals(id)).state, 2n)
    await fails(gov.connect(dave).execute(id), 'Gov: timelock running')
    assert.strictEqual(await book.TAKER_FEE_BPS(), 7n, 'nothing changes during the timelock')
    await w.warpAtLeast(PD + 1)
    await send(gov.connect(dave).execute(id, { gasLimit: 500000 }))
    assert.strictEqual(await book.TAKER_FEE_BPS(), 10n)
    assert.strictEqual(await book.ISSUE_PREMIUM_BPS(), 30n)
    assert.strictEqual(await fund.RESERVE_BPS(), 700n)
    assert.strictEqual(await gov.value(K('RESERVE_BPS')), 700n)
    const nav = await fund.navPerToken()
    assert.strictEqual(await book.issuePrice(), (nav * 10030n) / 10000n, 'book quotes the new issue premium')
    await fails(gov.execute(id), 'Gov: not queued')
    for (const a of [bob, carol]) await send(gov.connect(a).withdraw(id))
    assert.strictEqual(await token.balanceOf(govAddr), 0n, 'locked tokens all returned')
    ok('parameter vote (300k for, 50k against, quorum 20%): timelock ' + PD + 's, then anyone executes: taker fee 0.07% to 0.10%, reserve 5% to 7%, issue premium 0.2% to 0.3%; tokens returned')
  }

  // ---------- quorum missed: defeated ----------
  {
    const id = 1
    await send(gov.propose([SET('MIN_ORDER', U(2))], DOC, 'min order'))
    await send(gov.connect(carol).vote(id, true, U(100000))) // 10% of eligible
    await w.warpAtLeast(VOTE + 1)
    assert.strictEqual(await gov.passing(id), false)
    await send(gov.queue(id))
    assert.strictEqual((await gov.proposals(id)).state, 4n)
    await fails(gov.execute(id), 'Gov: not queued')
    assert.strictEqual(await book.MIN_ORDER(), U(1))
    await send(gov.connect(carol).withdraw(id))
    ok('10% turnout misses the 20% quorum: defeated, nothing changes')
  }

  // ---------- constitutional: 2/3 needed, longer timelock ----------
  {
    const id = 2
    await send(gov.propose([BOUNDS('TAKER_FEE_BPS', 0, 30, 5), SET('PARAM_QUORUM_BPS', 2500)], DOC, 'tighter fee bounds'))
    const p = await gov.proposals(id)
    assert.strictEqual(p.class, 1n, 'bounds and voting rules are constitutional')
    assert.strictEqual(p.quorumBps, 3300n)
    await send(gov.connect(alice).vote(id, true, U(600000)))
    await send(gov.connect(bob).vote(id, false, U(290000)))
    await w.warpAtLeast(VOTE + 1)
    assert.strictEqual(await gov.passing(id), true, '600k of 890k is 67.4%')
    await send(gov.queue(id))
    await w.warpAtLeast(PD + 1)
    await fails(gov.execute(id), 'Gov: timelock running')
    await w.warpAtLeast(CD - PD + 1)
    await send(gov.execute(id, { gasLimit: 400000 }))
    const q = await gov.params(K('TAKER_FEE_BPS'))
    assert.deepStrictEqual([q.min, q.max, q.maxStep], [0n, 30n, 5n])
    assert.strictEqual(await gov.value(K('PARAM_QUORUM_BPS')), 2500n)
    for (const a of [alice, bob]) await send(gov.connect(a).withdraw(id))
    await fails(gov.propose([SET('TAKER_FEE_BPS', 31)], DOC, 'x'), 'Gov: outside bounds')
    ok('constitutional change with 67.4% for and 33% quorum: waits ' + CD + 's, not ' + PD + 's; fee cap now 0.30%, parameter quorum 25%')
  }

  // ---------- a constitutional vote at 60% fails ----------
  {
    const id = 3
    await send(gov.propose([SET('PARAM_DELAY', 90)], DOC, 'longer timelock'))
    await send(gov.connect(alice).vote(id, true, U(300000)))
    await send(gov.connect(bob).vote(id, false, U(200000)))
    await w.warpAtLeast(VOTE + 1)
    await send(gov.queue(id))
    assert.strictEqual((await gov.proposals(id)).state, 4n)
    for (const a of [alice, bob]) await send(gov.connect(a).withdraw(id))
    ok('constitutional change with 60% for: defeated (needs 2/3)')
  }

  // ---------- a stale proposal is re-checked at execution ----------
  {
    // two proposals each move the reserve by the full step from 7%; once one applies,
    // the other would go beyond the step from the new value and must not execute
    await send(gov.propose([SET('RESERVE_BPS', 900)], DOC, 'a'))
    await send(gov.propose([SET('RESERVE_BPS', 500)], DOC, 'b'))
    for (const id of [4, 5]) await send(gov.connect(alice).vote(id, true, U(300000)))
    await w.warpAtLeast(VOTE + 1)
    for (const id of [4, 5]) await send(gov.queue(id))
    await w.warpAtLeast(PD + 1)
    await send(gov.execute(4, { gasLimit: 400000 }))
    assert.strictEqual(await fund.RESERVE_BPS(), 900n)
    await assert.rejects(gov.execute.staticCall(5), (e) => why(e).includes('Gov: step too large'))
    await assert.rejects(async () => (await gov.execute(5, { gasLimit: 400000 })).wait())
    assert.strictEqual(await fund.RESERVE_BPS(), 900n)
    for (const id of [4, 5]) await send(gov.connect(alice).withdraw(id))
    ok('changes are checked again at execution: a second queued change that now exceeds the step from the new value cannot execute')
  }

  console.log('\nall ' + n + ' passed')
  process.exit(0)
})().catch((e) => { console.error(e); process.exit(1) })
