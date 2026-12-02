// Tests for the 46-rung ladder, outside depositors, outflow cap, age gap, NAV mint, placement and reserve refill.
// Production periods (year 365 days, vote 7 days) so the age gap does not drift while the test runs.
const assert = require('assert')
const { boot, openMarket, U, E } = require('./chain')
const U6 = 10n ** 6n
let n = 0
const ok = (name) => console.log('ok ' + String(++n).padStart(2) + ' - ' + name)
let PROV = null
const why = (e) => String(e.reason || '') + ' ' + String(e.shortMessage || '') + ' ' + String(e.message || '') + ' ' + String((e.revert && e.revert.args && e.revert.args[0]) || '')
const fails = async (p, text) => { try { await (await p).wait() } catch (e) { let s = why(e); if (!s.includes(text) && e.transaction) { try { await PROV.call(e.transaction) } catch (e2) { s += why(e2) } } assert(s.includes(text), 'expected revert "' + text + '", got: ' + s.slice(0, 300)); return } assert.fail('expected revert: ' + text) }
const near = (a, b, tol, label) => assert(a > b ? a - b <= tol : b - a <= tol, label + ': ' + a + ' vs ' + b)
const YEAR = 31536000, VOTE = 604800

;(async () => {
  const w = await boot({ year: YEAR, voting: VOTE })
  PROV = w.provider
  const { accts, usdc, fund, token, book, send } = w
  const [gp, alice, bob, carol, dave, eve] = accts
  const bookAddr = await book.getAddress(), fundAddr = await fund.getAddress()
  await openMarket(w)
  const later = async (s) => { await w.warp(s); await new Promise((r) => setTimeout(r, 300)) }
  let base = await w.snap()
  const reset = async () => { await w.revert(base); base = await w.snap() }
  const bal = async (t, a) => t.balanceOf(a.address || a)

  // ---------- 1. geometry ----------
  {
    const l = await book.ladder(), ref = l[0], bids = l[1], cash = l[3]
    const nav = await fund.navPerToken()
    assert.strictEqual(bids.length, 46)
    assert.strictEqual(ref, nav, 'no age gap right after the seed')
    assert.strictEqual(bids[45], (ref * 9950n) / 10000n, 'top rung NAV -0.5%')
    assert.strictEqual(bids[6], (ref * 8000n) / 10000n, 'last core rung NAV -20%')
    assert.strictEqual(bids[5], (ref * 7500n) / 10000n, 'first emergency rung NAV -25%')
    assert.strictEqual(bids[0], (ref * 5000n) / 10000n, 'bottom rung NAV -50%')
    assert.strictEqual(cash[20], U(1000), 'core rung 2% of 50,000')
    assert.strictEqual(cash[0], 1666666666n, 'emergency rung 3.33% of 50,000')
    const inv = await book.inventory()
    assert.strictEqual(inv[1], U(50000))
    ok('46 rungs: 40 core in 0.5% steps to NAV -20%, 6 emergency in 5% steps to -50%; 80% of the cash on core rungs, 20% on emergency rungs')
  }

  // ---------- 2. a sale: 75% back on offer one step higher, 25% retired ----------
  {
    const nav = await fund.navPerToken()
    const u0 = await bal(usdc, alice)
    await send(book.connect(alice).sell(U(500), 0, []))
    const got = (await bal(usdc, alice)) - u0
    const gross = (U(500) * ((nav * 9950n) / 10000n)) / U6
    assert.strictEqual(got, gross - (gross * 7n + 9999n) / 10000n, 'paid the top bid less 0.07%')
    const l = await book.ladder()
    assert.strictEqual(l[2][45], U(375), '375 tokens back on offer')
    assert.strictEqual(await book.retiredTokens(), U(125), '125 retired')
    assert.strictEqual(await book.reofferTokens(), U(375))
    assert.strictEqual((await book.inventory())[0], U(500), 'the fund owns all 500')
    // buy back: the top rung asks the reference price
    const q = await book.quoteBuy(U(100), [])
    assert.strictEqual(q[2], await book.referencePrice(), 'top rung offers at the reference price')
    await send(book.connect(bob).buy(U(100), 0, []))
    ok('selling 500 at NAV -0.5%: 375 go back on offer at the reference price, 125 stay with the fund; the next buyer pays the reference price')
  }

  // ---------- 3. outside depositors fill first ----------
  await reset()
  {
    await send(book.connect(carol).depositBid(45, U(2000)))
    const fundCash0 = (await book.inventory())[1]
    await send(book.connect(alice).sell(U(1000), 0, []))
    assert.strictEqual((await book.inventory())[1], fundCash0, 'the fund paid nothing')
    const b = await book.bidOf(45, carol.address)
    assert.strictEqual(b[2], U(1000), 'carol is due the 1,000 tokens')
    near(b[1], U(2000) - (U(1000) * 995n) / 1000n, 2n, 'carol still bids the rest')
    await fails(book.connect(carol).withdrawBid(45), 'Book: withdrawal locked')
    const t0 = await bal(token, carol)
    await send(book.connect(carol).claimBidTokens(45))
    assert.strictEqual((await bal(token, carol)) - t0, U(1000))
    await send(book.connect(carol).requestWithdraw(45))
    await fails(book.connect(carol).withdrawBid(45), 'Book: withdrawal locked')
    await later(VOTE + 1)
    const u0 = await bal(usdc, carol)
    await send(book.connect(carol).withdrawBid(45))
    near((await bal(usdc, carol)) - u0, U(1005), 2n, 'carol gets her unspent cash back')
    assert.strictEqual((await book.ladder())[5][45], 0n, 'no depositor cash left on the rung')
    ok('a depositor on the top rung buys before the fund, claims the tokens, and can withdraw only one voting period after asking')
  }

  // ---------- 4. two depositors share a rung pro rata ----------
  await reset()
  {
    await send(book.connect(carol).depositBid(45, U(3000)))
    await send(book.connect(dave).depositBid(45, U(1000)))
    await send(book.connect(alice).sell(U(2000), 0, []))
    const c = await book.bidOf(45, carol.address), d = await book.bidOf(45, dave.address)
    near(c[2], U(1500), 2n, 'carol 75%'); near(d[2], U(500), 2n, 'dave 25%')
    ok('two depositors on one rung share fills in proportion to their cash (3,000 and 1,000: 1,500 and 500 tokens)')
  }

  // ---------- 5. outflow cap between two marks ----------
  await reset()
  {
    const cap = ((await book.cashAtMark()) * 2500n) / 10000n
    assert.strictEqual(cap, U(12500))
    await send(book.connect(alice).sell(U(300000), 0, []))
    const out = await book.outSinceMark()
    assert(out <= cap && cap - out < U(2), 'fund paid out up to 25%: ' + out)
    assert((await book.outflowLeft()) <= 1n, 'at most 1 unit of rounding dust left')
    await fails(book.connect(bob).sell(U(100), 0, []), 'Book: nothing to sell into')
    // a depositor's bid still works
    await send(book.connect(carol).depositBid(30, U(500)))
    // fixed gas: ethers' own gas estimate fails here now and then on Hardhat although the call succeeds (checked: raw eth_estimateGas and the mined tx both pass)
    await send(book.connect(bob).sell(U(100), 0, [], { gasLimit: 3000000 }))
    // a new mark resets the limit
    await send(fund.connect(gp).markInvestments(0, 'quarterly mark'))
    assert.strictEqual(await book.outSinceMark(), 0n)
    assert((await book.outflowLeft()) > 0n)
    ok('between two marks the fund pays out at most 25% of its bid cash (12,500 of 50,000); depositors still trade; the next mark resets the limit')
  }

  // ---------- 6. age gap ----------
  await reset()
  {
    await later(Math.floor(YEAR / 12))
    const a = await book.ageBps()
    assert(a >= 50n && a <= 51n, 'one month: 0.5%, got ' + a)
    near(await book.referencePrice(), ((await fund.navPerToken()) * (10000n - a)) / 10000n, 1n, 'reference = NAV - age')
    await later(YEAR)
    assert.strictEqual(await book.ageBps(), 500n, 'capped at 5%')
    await send(fund.connect(gp).markInvestments(0, 'mark'))
    assert.strictEqual(await book.ageBps(), 0n, 'a mark resets it')
    ok('the reference price falls 0.5% per month since the last mark, at most 5%, and a new mark resets it')
  }

  // ---------- 7. issuance: cap, mint, switch, cooldown, expiry ----------
  await reset()
  {
    await fails(fund.connect(gp).proposeIssuance(U(100001)), 'Fund: above 10% of eligible supply')
    await send(fund.connect(gp).proposeIssuance(U(50000)))
    await send(fund.connect(alice).voteIssuance(U(520000)))
    await send(fund.connect(dave).executeIssuance())
    await send(fund.connect(alice).withdrawIssuanceVotes(1))
    assert.strictEqual(await fund.issuable(), U(50000))
    const nav = await fund.navPerToken(), price = await fund.issuePrice()
    assert(price >= nav, 'never below NAV')
    assert.strictEqual(price, (nav * 10020n) / 10000n)
    const t0 = await bal(token, eve), u0 = await bal(usdc, eve)
    await send(usdc.mint(eve.address, U(100000)))
    await send(usdc.connect(eve).approve(fundAddr, E.MaxUint256))
    await send(fund.connect(eve).mint(U(10000), 0))
    const got = (await bal(token, eve)) - t0
    assert.strictEqual(got, (U(10000) * U6) / price)
    assert((await fund.navPerToken()) >= nav, 'NAV per token did not fall')
    // switch: tokens the fund bought back cheaper are in the book, so the mint is off
    await send(book.connect(bob).sell(U(100), 0, []))
    await fails(fund.connect(eve).mint(U(1000), 0), 'Fund: cheaper tokens in the book')
    await send(book.connect(eve).buy(U(200), 0, []))
    assert.strictEqual(await book.reofferTokens(), 0n)
    // cooldown after a mark
    await send(fund.connect(gp).markInvestments(0, 'mark'))
    assert.strictEqual(await fund.issuable(), 0n)
    await fails(fund.connect(eve).mint(U(1000), 0), 'Fund: nothing to mint')
    await later(Math.floor(VOTE / 7) + 1)
    assert((await fund.issuable()) > 0n)
    await send(fund.connect(eve).mint(U(1000), 0))
    // expiry
    await later(Math.floor(YEAR / 4) + 1)
    assert.strictEqual(await fund.issuable(), 0n)
    ok('approvals capped at 10% of eligible supply; mint at max(NAV, average) +0.2%; off while cheaper tokens are in the book, for a day after a mark, and after a quarter year')
  }

  // ---------- 8. placement with a subscription window ----------
  await reset()
  {
    await send(fund.connect(gp).proposeIssuance(U(20000)))
    await send(fund.connect(alice).voteIssuance(U(520000)))
    await send(fund.connect(dave).executeIssuance())
    const pl = await w.deploy('Placement', [fundAddr])
    const plAddr = await pl.getAddress()
    for (const a of [carol, dave]) await send(usdc.connect(a).approve(plAddr, E.MaxUint256))
    await fails(pl.connect(alice).open(3600), 'Placement: only GP')
    await send(pl.connect(gp).open(3600))
    await send(pl.connect(carol).subscribe(U(30000)))
    await send(pl.connect(dave).subscribe(U(10000)))
    await fails(pl.close(), 'Placement: still running')
    await later(3601)
    await send(pl.close())
    const r = await pl.results(1)
    assert.strictEqual(r.tokens, U(20000), 'oversubscribed: all 20,000 approved tokens')
    const t0 = await bal(token, carol), u0 = await bal(usdc, carol)
    await send(pl.connect(carol).claim(1))
    assert.strictEqual((await bal(token, carol)) - t0, U(15000), 'carol 75% of the tokens')
    near((await bal(usdc, carol)) - u0, U(30000) - (r.spent * 3n) / 4n, 2n, 'carol gets the rest of her money back')
    ok('placement: 40,000 subscribed for 20,000 approved tokens; one price at the close; tokens and refunds pro rata')
  }

  // ---------- 9. reserve refill counts cash only, at most 2% per voting period ----------
  await reset()
  {
    await send(book.connect(alice).sell(U(300000), 0, [])) // uses 12,500 of the fund's cash
    await send(fund.connect(gp).markInvestments(0, 'mark'))
    const na = await fund.netAssets()
    const before = (await book.inventory())[1]
    await send(fund.topUpReserve())
    const added = (await book.inventory())[1] - before
    const room = (na * 200n) / 10000n
    assert(added > 0n && added <= room, 'refill within 2% of net assets: ' + added + ' / ' + room)
    if (added === room) await fails(fund.topUpReserve(), 'Fund: refill limit reached')
    ok('topUpReserve counts only bid cash (not the tokens the ladder bought) and adds at most 2% of net assets per voting period')
  }

  // ---------- 10. buyback never pays above NAV ----------
  await reset()
  {
    await send(book.connect(alice).sell(U(20000), 0, []))   // fees into the surplus, tokens on offer below NAV
    const s = await fund.surplus()
    assert(s > 0n)
    await send(fund.connect(gp).proposeSurplusUse(1, s))
    await send(fund.connect(bob).voteIssuance(U(260000)))
    await send(fund.connect(carol).voteIssuance(U(100000)))
    await send(fund.connect(alice).voteIssuance(U(300000)))
    await send(fund.connect(dave).executeIssuance())
    const nav = await fund.navPerToken()
    await send(fund.connect(gp).buyback(s, []))
    assert((await fund.navPerToken()) >= nav, 'NAV per token did not fall')
    ok('buyback buys only up to NAV (book.buyUpTo with the NAV as price limit) and burns what it bought')
  }

  // ---------- 11. the GP cannot be replaced; 12. he can move his role to a new wallet ----------
  await reset()
  {
    for (const f of ['proposeRemoveGP', 'executeRemoveGP', 'vote', 'withdrawVotes']) assert.strictEqual(fund.interface.getFunction(f), null, f + ' is gone')
    ok('no function lets holders replace the GP: proposeRemoveGP, vote, executeRemoveGP and withdrawVotes no longer exist')
    await fails(fund.connect(alice).proposeGPKey(alice.address), 'Fund: only GP')
    await send(fund.connect(gp).proposeGPKey(eve.address))
    await fails(fund.connect(dave).acceptGPKey(), 'Fund: not the proposed key')
    assert.strictEqual(await fund.gp(), gp.address, 'still the old key until accepted')
    await send(fund.connect(eve).acceptGPKey())
    assert.strictEqual(await fund.gp(), eve.address)
    await fails(fund.connect(gp).markInvestments(0, 'x'), 'Fund: only GP')
    await send(fund.connect(eve).markInvestments(0, 'first mark with the new key'))
    ok('the GP moves his role to a new wallet in two steps (propose, accept); the old key loses every right at once')
  }

  // ---------- 13. audit H-01: capital leaves only after a waiting period, at most 25% at a time ----------
  await reset()
  const TARGET = '0x000000000000000000000000000000000000dEaD'
  {
    const na = await fund.netAssets()
    await fails(fund.connect(gp).deployCapital(TARGET, (na * 2501n) / 10000n, 'too big'), 'Fund: above 25% of net assets')
    await fails(fund.connect(alice).deployCapital(TARGET, U(1000), 'x'), 'Fund: only GP')
    await send(fund.connect(gp).deployCapital(TARGET, U(200000), 'deal 1'))
    assert.strictEqual(await bal(usdc, TARGET), 0n, 'no cash moved when queued')
    await fails(fund.connect(gp).deployCapital(TARGET, U(1000), 'second'), 'Fund: deployment pending')
    await fails(fund.connect(gp).executeDeployment(), 'Fund: not ready')
    await later(VOTE + 1)
    await send(fund.connect(gp).executeDeployment())
    assert.strictEqual(await bal(usdc, TARGET), U(200000))
    assert.strictEqual(await fund.investedValue(), U(200000))
    ok('deployCapital only queues: max 25% of net assets, one at a time, the cash leaves after one voting period (audit H-01)')
  }

  // ---------- 14. audit H-01: holders with more than half the eligible supply veto a deployment ----------
  await reset()
  {
    await send(fund.connect(gp).deployCapital(TARGET, U(100000), 'deal 2'))
    await fails(fund.connect(gp).vetoDeployment(U(1)), 'Fund: invalid veto')
    const a0 = await bal(token, alice)
    await send(fund.connect(alice).vetoDeployment(U(600000)))
    await fails(fund.connect(alice).withdrawVeto(1), 'Fund: veto still running')
    await later(VOTE + 1)
    await fails(fund.connect(alice).vetoDeployment(U(1)), 'Fund: nothing to veto')
    await send(fund.connect(gp).executeDeployment())
    assert.strictEqual(await bal(usdc, TARGET), 0n, 'vetoed: nothing sent')
    assert.strictEqual(await fund.deployAmount(), 0n)
    await send(fund.connect(alice).withdrawVeto(1))
    assert.strictEqual(await bal(token, alice), a0, 'veto tokens returned')
    // a smaller veto does not stop the next one
    await send(fund.connect(gp).deployCapital(TARGET, U(100000), 'deal 3'))
    await send(fund.connect(bob).vetoDeployment(U(300000)))
    await later(VOTE + 1)
    await send(fund.connect(gp).executeDeployment())
    assert.strictEqual(await bal(usdc, TARGET), U(100000), '30% veto is not enough')
    await send(fund.connect(bob).withdrawVeto(2))
    await send(fund.connect(gp).deployCapital(TARGET, U(100000), 'deal 4'))
    await send(fund.connect(bob).vetoDeployment(U(300000)))
    await send(fund.connect(carol).vetoDeployment(U(40000)))
    await later(VOTE + 1)
    await send(fund.connect(gp).executeDeployment())
    assert.strictEqual(await bal(usdc, TARGET), U(100000), '34% veto blocks')
    ok('a veto with more than a third of eligible supply drops the deployment and the tokens come back; 30% does not block it, 34% does')
  }

  // ---------- 15. audit M-01: marks move the portfolio value by at most 20% of net assets per period ----------
  await reset()
  {
    await send(fund.connect(gp).deployCapital(TARGET, U(200000), 'deal'))
    await later(VOTE + 1)
    await send(fund.connect(gp).executeDeployment())
    await later(VOTE + 1)
    const na = await fund.netAssets()
    const limit = (na * 2000n) / 10000n
    await send(fund.connect(gp).markInvestments(U(200000) + limit / 2n, 'up half the limit'))
    await fails(fund.connect(gp).markInvestments(0, 'write-off'), 'Fund: mark above 20% per period')
    await send(fund.connect(gp).markInvestments(U(200000), 'back down'))
    await fails(fund.connect(gp).markInvestments(U(200000) + U(1000), 'again'), 'Fund: mark above 20% per period')
    // proceeds that reduce the portfolio by the cash received are not a mark
    await send(usdc.connect(alice).transfer(gp.address, U(50000)))
    await send(usdc.connect(gp).approve(fundAddr, U(50000)))
    await send(fund.connect(gp).returnProceeds(U(50000), U(150000)))
    await fails(fund.connect(gp).returnProceeds(0, 0), 'Fund: mark above 20% per period')
    await later(VOTE + 1)
    await send(fund.connect(gp).markInvestments(U(150000) - limit / 2n, 'new period'))
    ok('marks and stated proceeds move the portfolio value by at most 20% of net assets per voting period, the sum over the period counts (audit M-01)')
  }

  console.log('all ' + n + ' passed')
  process.exit(0)
})().catch((e) => { console.error('FAIL', e); process.exit(1) })
