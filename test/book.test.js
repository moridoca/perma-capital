// The order book with the ladder as the fund's liquidity pool (46 rungs, outside depositors,
// outflow limit, 75/25 re-offer). The dashboard's own book maths, cut out of docs/app.js, is
// checked against the contract's quotes unit for unit.
const assert = require('assert'), fs = require('fs'), path = require('path')
const { boot, openMarket, U, E } = require('./chain')
const U6 = 10n ** 6n
const SRC = fs.readFileSync(path.join(__dirname, '..', 'docs', 'app.js'), 'utf8')
const STEPS = Number(process.env.STEPS || 150)
const cutAt = (s) => { const a = s.indexOf('// >>> book maths'), b = s.indexOf('// <<< book maths'); assert(a >= 0 && b > a, 'book maths markers'); return s.slice(a, b) }
const M = new Function('U6', cutAt(SRC) + '\nreturn { bookMatch, bookBuy, bookSell, bookHints, bookSpot, bookFee, bookLadder, BOOK_NO_CAP }')(U6)
const f6 = (x) => E.formatUnits(x, 6)
const G = { gasLimit: 3000000 } // ganache underestimates the gas of trades that touch depositors or the moving average
const sum = (a) => a.reduce((x, y) => x + y, 0n)
let n = 0
const ok = (name) => console.log('ok ' + String(++n).padStart(2) + ' - ' + name)
let PROV = null
const why = (e) => String(e.reason || '') + ' ' + String(e.shortMessage || '') + ' ' + String(e.message || '') + ' ' + String((e.revert && e.revert.args && e.revert.args[0]) || '')
const fails = async (p, text) => { try { await (await p).wait() } catch (e) { let s = why(e); if (!s.includes(text) && e.transaction) { try { await PROV.call(e.transaction) } catch (e2) { s += why(e2) } } assert(s.includes(text), 'expected revert "' + text + '", got: ' + s.slice(0, 300)); return } assert.fail('expected revert: ' + text) }

;(async () => {
  // a long year, so the age gap of the reference price stays at 0 while the test runs in real time
  const w = await boot({ year: 31536000, voting: 180 })
  PROV = w.provider
  // every transaction to the fund and the book gets a fixed gas limit: ganache's estimate is too low for trades
  // that touch depositors or the moving average, and for withdrawals of deposits
  const withGas = (c) => new Proxy(c, { get(t, k) {
    if (k === 'connect') return (sg) => withGas(t.connect(sg))
    const v = t[k]
    if (typeof v !== 'function') return v
    let f = null; try { f = typeof k === 'string' && t.interface ? t.interface.getFunction(k) : null } catch (e) { f = null }
    if (!f || f.stateMutability === 'view' || f.stateMutability === 'pure') return v.bind ? v.bind(t) : v
    // simulate first, so a revert still reports its reason; then send with the fixed limit
    return async (...a) => { const last = a[a.length - 1], args = last && typeof last === 'object' && !Array.isArray(last) ? a : [...a, G]; await v.staticCall(...args); return v(...args) }
  } })
  const { accts, usdc, token, send } = w
  const fund = withGas(w.fund), book = withGas(w.book)
  const [gp, alice, bob, carol, dave, eve] = accts
  const bookAddr = await book.getAddress(), fundAddr = await fund.getAddress()
  const VOTE = Number(await fund.VOTING_PERIOD())
  const depositors = new Set()

  // the ladder exactly as the dashboard builds it
  const lad = async () => {
    const [l, issue, issuable, cap] = await Promise.all([book.ladder(), fund.issuePrice(), fund.issuable(), book.outflowLeft()])
    return M.bookLadder(l, issue, issuable, cap)
  }
  const open = async () => { const o = await book.openOrders(); return o[0].map((id, k) => ({ id, maker: o[1][k], isBuy: o[2][k], price: o[3][k], tokens: o[4][k] })) }
  // Every unit in the book is the fund's (ladder + kept tokens), a depositor's (cash bidding or tokens to collect), or a maker's escrow.
  const invariant = async (label) => {
    const [inv, retired, tb, ub, os, l] = await Promise.all([book.inventory(), book.retiredTokens(), token.balanceOf(bookAddr), usdc.balanceOf(bookAddr), open(), lad()])
    assert.strictEqual(sum(l.tokens) + retired, inv[0], label + ': rung tokens + kept tokens = inventory')
    assert.strictEqual(sum(l.cash), inv[1], label + ': rung cash = inventory')
    let escT = 0n, escC = 0n, due = 0n
    for (const o of os) { const full = await book.orders(o.id); if (o.isBuy) escC += full.cash; else escT += full.tokens }
    for (const a of depositors) for (let i = 0; i < 46; i++) due += (await book.bidOf(i, a))[2]
    assert.strictEqual(ub, inv[1] + sum(l.ext) + escC, label + ': usdc = fund cash + depositors\' cash + buy escrow')
    const extra = tb - (inv[0] + escT + due)
    assert(extra >= 0n && extra < 1000n, label + ': tokens = fund + sell escrow + depositors\' tokens (rounding dust ' + extra + ')')
  }
  const same = async (label) => assert.strictEqual(M.bookSpot(await lad()), await book.spotPrice(), label + ': spot price')

  // ---------- before the sale closes ----------
  assert.strictEqual(await book.spotPrice(), 0n)
  await fails(book.connect(alice).buy(U(100), 0, []), 'Book: market not open')
  await fails(book.connect(alice).seed(U(10)), 'Book: only the fund')
  await fails(book.connect(alice).depositBid(45, U(10)), 'Book: market not open')
  ok('closed before the sale ends; only the fund can seed; no deposits before the market opens')

  await openMarket(w, 1000000)
  const seed = U(1000000) / 20n // 5% of the sale cash
  {
    const l = await lad()
    assert.strictEqual(l.ref, U6, 'reference price = NAV 1.00 right after the close')
    assert.strictEqual(l.prices.length, 46); assert.strictEqual(l.edge, 45)
    let core = 0n, emergency = 0n
    for (let i = 0; i < 46; i++) {
      const depth = i >= 6 ? (46 - i) * 50 : 2000 + (6 - i) * 500
      assert.strictEqual(l.prices[i], (U6 * BigInt(10000 - depth)) / 10000n, 'rung ' + i)
      assert.strictEqual(l.asks[i], i < 45 ? l.prices[i + 1] : l.ref, 'a rung offers at the next rung\'s bid')
      assert.strictEqual(l.tokens[i], 0n); assert.strictEqual(l.ext[i], 0n)
      if (i < 6) { assert.strictEqual(l.cash[i], (seed * 40n) / 1200n); emergency += l.cash[i] } else core += l.cash[i]
    }
    assert.strictEqual(core + emergency, seed)
    assert.deepStrictEqual([Math.round(Number((core * 1000n) / seed) / 10), Math.round(Number((emergency * 1000n) / seed) / 10)], [80, 20])
    assert.strictEqual(l.prices[0], U6 / 2n, 'bottom rung at NAV -50%'); assert.strictEqual(l.prices[6], 800000n, 'last core rung at -20%')
    assert.strictEqual(l.capLeft, seed / 4n, 'the fund may pay out 25% of its bid cash before the next mark')
    assert.strictEqual(await book.spotPrice(), 995000n, 'nothing on offer: the market is the top bid')
    await same('seed')
  }
  await invariant('seed')
  ok('ladder seeded with 5% of the sale cash: 46 rungs, 40 core in 0.5% steps to -20% (80% of the cash), 6 emergency in 5% steps to -50% (20%); each rung offers at the next one\'s bid; 25% of the cash may go out before the next mark')

  // ---------- new tokens: holder vote, at most 10% of eligible supply ----------
  {
    const before = await w.snap()
    await fails(book.connect(dave).buy(U(1000), 0, []), 'Book: nothing to buy')
    await fails(fund.proposeIssuance(U(100001)), 'Fund: above 10% of eligible supply')
    await send(fund.proposeIssuance(U(5000)))
    await send(fund.connect(bob).voteIssuance(U(300000)))
    await fails(fund.connect(dave).executeIssuance(), 'Fund: threshold not reached')
    await send(fund.connect(alice).voteIssuance(U(210000)))
    await send(fund.connect(dave).executeIssuance())
    await send(fund.connect(alice).withdrawIssuanceVotes(1)); await send(fund.connect(bob).withdrawIssuanceVotes(1))
    assert.strictEqual(await fund.issuable(), U(5000))
    const l = await lad()
    assert.strictEqual(l.issue, 1002000n, 'max(NAV, market average) +0.2% = 1.002')
    const sim = M.bookBuy(U(10000), l, []), q = await book.quoteBuy(U(10000), [])
    assert.strictEqual(sim.tokens, U(5000)); assert.strictEqual(sim.issued, U(5000))
    assert.deepStrictEqual([q[0], q[1], q[2]], [sim.tokens, sim.cash + sim.fee, sim.last])
    const u0 = await usdc.balanceOf(dave.address), v0 = await usdc.balanceOf(fundAddr)
    await send(book.connect(dave).buy(U(10000), sim.tokens, [], G))
    assert.strictEqual(await token.balanceOf(dave.address), U(5000))
    assert.strictEqual(u0 - await usdc.balanceOf(dave.address), sim.cash + sim.fee)
    assert.strictEqual(await usdc.balanceOf(fundAddr) - v0, sim.cash + sim.fee, 'price and fee both go into the vault')
    assert.strictEqual(await fund.issuable(), 0n)
    await invariant('capped issue')
    ok('new tokens need a holder vote, at most 10% of eligible supply: 5,000 approved, a buyer in the book gets exactly 5,000 at 1.0020 and no more; preview = contract')
    await w.revert(before)
    // for the following checks: holders approve the maximum of 100,000
    await send(fund.proposeIssuance(U(100000)))
    await send(fund.connect(alice).voteIssuance(U(520000))); await send(fund.connect(dave).executeIssuance()); await send(fund.connect(alice).withdrawIssuanceVotes(1))
  }
  const base = await w.snap()
  let snapId = base
  const reset = async () => { await w.revert(snapId); snapId = await w.snap() }

  // ---------- selling into the fund's rungs: 75% back on offer, 25% kept ----------
  {
    const l = await lad(), sim = M.bookSell(U(500), l, []), q = await book.quoteSell(U(500), [])
    assert.deepStrictEqual([q[0], q[1], q[2]], [sim.cash - sim.fee, sim.tokens, sim.last])
    assert.strictEqual(sim.last, 995000n)
    await send(book.connect(alice).sell(U(500), sim.cash - sim.fee, [], G))
    const l2 = await lad()
    assert.strictEqual(l2.tokens[45], U(375)); assert.strictEqual(await book.retiredTokens(), U(125))
    assert.strictEqual(await book.reofferTokens(), U(375))
    assert.deepStrictEqual(sim.ladder.tokens, l2.tokens, 'the preview\'s ladder after the trade = the contract\'s')
    assert.deepStrictEqual(sim.ladder.cash, l2.cash)
    // the next buyer takes the re-offered tokens at the reference price before anything is issued
    const simb = M.bookBuy(U(300), l2, []), qb = await book.quoteBuy(U(300), [])
    assert.deepStrictEqual([qb[0], qb[1], qb[2]], [simb.tokens, simb.cash + simb.fee, simb.last])
    assert.strictEqual(simb.last, l2.ref, 'top rung offers at the reference price'); assert.strictEqual(simb.issued, 0n)
    await send(book.connect(bob).buy(U(300), simb.tokens, [], G))
    await fails(fund.connect(carol).mint(U(100), 0), 'Fund: cheaper tokens in the book')
    await invariant('sell and re-offer'); await same('sell and re-offer')
    ok('selling 500 fills the top rung at 0.995: 375 go back on offer at the reference price, 125 stay with the fund; the next buyer pays the reference price for them; direct mint is off while they are on offer; preview = contract')
  }

  // ---------- outside depositors: anyone adds liquidity to a rung ----------
  await reset()
  {
    await fails(book.connect(carol).depositBid(46, U(10)), 'Book: no such rung')
    await fails(book.connect(carol).depositBid(45, U(1) - 1n), 'Book: below 1 mUSDC')
    await send(book.connect(carol).depositBid(45, U(3000))); depositors.add(carol.address)
    await send(book.connect(dave).depositBid(45, U(1000))); depositors.add(dave.address)
    const l = await lad()
    assert.strictEqual(l.ext[45], U(4000))
    await invariant('deposits'); await same('deposits')
    // Bob sells 2,000 at 0.995: the depositors' 4,000 mUSDC buy first, the fund's cash only after
    const sim = M.bookSell(U(2000), l, []), q = await book.quoteSell(U(2000), [])
    assert.deepStrictEqual([q[0], q[1], q[2]], [sim.cash - sim.fee, sim.tokens, sim.last])
    const fund0 = l.cash[45]
    await send(book.connect(bob).sell(U(2000), sim.cash - sim.fee, [], G))
    const l2 = await lad()
    assert.strictEqual(l2.cash[45], fund0, 'the fund\'s cash on the rung is untouched')
    assert.deepStrictEqual(l2.ext, sim.ladder.ext); assert.strictEqual(await book.retiredTokens(), 0n)
    const [c, d] = await Promise.all([book.bidOf(45, carol.address), book.bidOf(45, dave.address)])
    assert.strictEqual(c[2] + d[2] <= U(2000) && c[2] + d[2] > U(2000) - 10n, true, 'depositors bought all 2,000')
    assert(c[2] > d[2] * 3n - 10n && c[2] < d[2] * 3n + 10n, 'pro rata to their cash, 3:1: ' + f6(c[2]) + ' / ' + f6(d[2]))
    await invariant('depositors filled')
    // collecting, then a withdrawal only after a voting period's notice
    const t0 = await token.balanceOf(carol.address)
    await send(book.connect(carol).claimBidTokens(45))
    assert.strictEqual(await token.balanceOf(carol.address) - t0, c[2])
    await fails(book.connect(carol).withdrawBid(45), 'Book: withdrawal locked')
    await send(book.connect(carol).requestWithdraw(45))
    await fails(book.connect(carol).withdrawBid(45), 'Book: withdrawal locked')
    await w.warpAtLeast(VOTE + 1)
    const u0 = await usdc.balanceOf(carol.address), cash = (await book.bidOf(45, carol.address))[1]
    await send(book.connect(carol).withdrawBid(45, G))
    assert.strictEqual(await usdc.balanceOf(carol.address) - u0, cash)
    assert(cash > U(1500) - 10n && cash < U(1510), 'Carol\'s rest: ' + f6(cash))
    await invariant('withdrawal')
    ok('anyone adds liquidity to any rung: Carol 3,000 and Dave 1,000 mUSDC on the top rung buy a 2,000-token sale before the fund, 3:1; tokens collected at once; cash out only after one voting period\'s notice; preview = contract')
  }

  // ---------- a depositors' round that is used up to dust closes ----------
  await reset()
  {
    await send(book.connect(carol).depositBid(45, U(1000))); depositors.add(carol.address)
    const p = (await lad()).prices[45], q = ((U(1000) - 500000n) * U6) / p // leaves about 0.5 mUSDC of Carol's cash
    await send(book.connect(bob).sell(q, 0, []))
    const l = await lad()
    assert.strictEqual(l.ext[45], 0n, 'the round closed although 0.5 mUSDC was left')
    const c = await book.bidOf(45, carol.address)
    assert.strictEqual(c[0], 0n); assert(c[2] > q - 10n && c[2] <= q, 'Carol keeps the tokens she bought: ' + f6(c[2]))
    // a new depositor starts a fresh round at one share per mUSDC and receives what a later sale buys
    await send(book.connect(dave).depositBid(45, U(2000))); depositors.add(dave.address)
    assert.strictEqual((await book.bidOf(45, dave.address))[0], U(2000))
    await send(book.connect(bob).sell(U(1000), 0, []))
    const d = await book.bidOf(45, dave.address)
    assert(d[2] > U(1000) - 10n && d[2] <= U(1000), 'Dave\'s bid bought the 1,000 tokens: ' + f6(d[2]))
    await invariant('dust round')
    ok('a depositors\' round used up to less than 1 mUSDC closes and the rest joins the fund\'s bid; the next depositor starts at one share per mUSDC and receives the tokens a later sale buys (before the fix they were stuck)')
  }

  // ---------- the fund's outflow limit between two marks ----------
  await reset()
  {
    const l = await lad(), sim = M.bookSell(U(300000), l, []), q = await book.quoteSell(U(300000), [])
    assert.deepStrictEqual([q[0], q[1], q[2]], [sim.cash - sim.fee, sim.tokens, sim.last])
    assert(sim.fundOut <= seed / 4n && sim.fundOut > seed / 4n - U(1), 'the fund pays out its limit of 12,500 mUSDC and no more: ' + f6(sim.fundOut))
    await send(book.connect(bob).sell(U(300000), 0, [], G))
    assert.strictEqual(await book.outflowLeft(), seed / 4n - sim.fundOut, 'what is left of the limit is less than 1 mUSDC')
    await fails(book.connect(bob).sell(U(100), 0, []), 'Book: nothing to sell into')
    // a depositor still trades with sellers while the fund cannot
    await send(book.connect(carol).depositBid(30, U(500))); depositors.add(carol.address)
    const l2 = await lad(), sim2 = M.bookSell(U(200), l2, []), q2 = await book.quoteSell(U(200), [])
    assert.deepStrictEqual([q2[0], q2[1], q2[2]], [sim2.cash - sim2.fee, sim2.tokens, sim2.last])
    await send(book.connect(bob).sell(U(200), 0, [], G))
    // a new mark resets the limit
    await send(fund.markInvestments(0, 'quarterly mark'))
    assert.strictEqual(await book.outflowLeft(), ((await book.inventory())[1] * 2500n) / 10000n)
    await invariant('outflow'); await same('outflow')
    ok('a sale of 300,000 tokens takes only 12,500 mUSDC (25%) of the fund\'s bid cash; then the fund stops bidding but depositors still buy; the next mark resets the limit; preview = contract')
  }

  // ---------- limit orders ----------
  await reset()
  {
    await fails(book.connect(bob).limitSell(U(1) - 1n, U(1), []), 'Book: order below 1 token')
    await fails(book.connect(bob).limitSell(U(10), 0, []), 'Book: bad price')
    await send(book.connect(bob).limitSell(U(5000), 1000500n, [], G))
    await send(book.connect(carol).limitSell(U(3000), 1001500n, [], G))
    await send(book.connect(alice).limitSell(U(2000), 1000500n, [], G))
    const os = await open()
    assert.strictEqual(os.length, 3)
    await fails(book.connect(alice).buy(U(20000), 0, [1n, 0n]), 'Book: orders not sorted')
    await fails(book.connect(alice).buy(U(20000), 0, [0n, 0n]), 'Book: orders not sorted')
    await fails(book.connect(alice).sell(U(100), 0, [0n]), 'Book: order on the wrong side')
    const hints = M.bookHints(true, os, null)
    assert.deepStrictEqual(hints.map((o) => o.id), [0n, 2n, 1n])
    const l = await lad(), sim = M.bookBuy(U(20000), l, hints), q = await book.quoteBuy(U(20000), hints.map((o) => o.id))
    assert.deepStrictEqual([q[0], q[1], q[2]], [sim.tokens, sim.cash + sim.fee, sim.last])
    assert.deepStrictEqual(sim.fills.map((f) => [f.id, f.q]), [[0n, U(5000)], [2n, U(2000)], [1n, U(3000)]])
    const [b0, c0, a0] = await Promise.all([bob, carol, alice].map((a) => usdc.balanceOf(a.address)))
    await send(book.connect(dave).buy(U(20000), sim.tokens, hints.map((o) => o.id)))
    const [b1, c1, a1] = await Promise.all([bob, carol, alice].map((a) => usdc.balanceOf(a.address)))
    assert.strictEqual(b1 - b0, U(5002.5)); assert.strictEqual(a1 - a0, U(2001)); assert.strictEqual(c1 - c0, U(3004.5)); assert(sim.issued > 0n)
    assert.strictEqual((await open()).length, 0)
    await invariant('asks taken')
    // a limit buy between the top bid (0.995) and the issue price rests as the best bid; sellers hit it first
    await send(book.connect(alice).limitBuy(U(8000), 999000n, [], G))
    const os2 = await open(), h2 = M.bookHints(false, os2, null), sim2 = M.bookSell(U(1000), await lad(), h2)
    assert.strictEqual(sim2.last, 999000n)
    await send(book.connect(bob).sell(U(1000), 0, h2.map((o) => o.id)))
    await fails(book.connect(bob).cancel(os2[0].id), 'Book: not your order')
    const u1 = await usdc.balanceOf(alice.address), left = (await book.orders(os2[0].id)).cash
    await send(book.connect(alice).cancel(os2[0].id))
    assert.strictEqual(await usdc.balanceOf(alice.address) - u1, left)
    await fails(book.connect(alice).cancel(os2[0].id), 'Book: order not open')
    await invariant('cancelled'); await same('cancelled')
    ok('limit orders: holders\' offers below the issue price fill first, then new tokens; makers pay no fee; a resting bid above the ladder is hit first; cancel returns the escrow, only to the maker; unsorted ids refused')
  }

  // ---------- surplus pot: buyback at most at NAV, dividend ----------
  await reset()
  {
    await send(book.connect(bob).sell(U(4000), 0, [], G)) // the fund's rungs buy and re-offer below NAV
    const surplus = await fund.surplus()
    assert(surplus > 0n, 'the taker fee is in the pot')
    await fails(fund.connect(carol).buyback(U(1), []), 'Fund: only GP')
    await fails(fund.buyback(U(1), []), 'Fund: above approved surplus')
    const vote = async (kind, amount) => {
      await send(fund.proposeSurplusUse(kind, amount)); const id = await fund.issueProposalId()
      await send(fund.connect(alice).voteIssuance(U(520000))); await send(fund.connect(dave).executeIssuance()); await send(fund.connect(alice).withdrawIssuanceVotes(id))
    }
    await vote(1, surplus / 2n)
    const [ts0, nav0] = await Promise.all([token.totalSupply(), fund.navPerToken()])
    await send(fund.buyback(surplus / 2n, []))
    const [ts1, nav1] = await Promise.all([token.totalSupply(), fund.navPerToken()])
    assert(ts1 < ts0, 'tokens burned'); assert(nav1 >= nav0, 'NAV per token not lowered')
    assert(await fund.marketPrice() <= nav1)
    const s1 = await fund.surplus()
    await vote(2, s1 / 2n)
    const na0 = await fund.netAssets()
    await send(fund.payDividend(s1 / 2n))
    const owed = await fund.dividendOf(bob.address)
    assert(owed > 0n); assert((await fund.netAssets()) < na0)
    const u0 = await usdc.balanceOf(bob.address)
    await send(fund.connect(carol).claimDividend(bob.address))
    assert.strictEqual(await usdc.balanceOf(bob.address) - u0, owed)
    await invariant('pot')
    ok('surplus pot: a buyback needs a holder vote, buys only up to NAV and burns ' + f6(ts0 - ts1) + ' tokens; a dividend needs a vote, is paid per token in a wallet and collected')
  }

  // ---------- trading account with a session key ----------
  await reset()
  {
    const key = accts[7], far = BigInt((await w.provider.getBlock('latest')).timestamp + 3600)
    await send(w.accounts.connect(alice).create(key.address, far, U(50000), 100, 300, { value: E.parseEther('0.01') }))
    const acct = w.at('TradingAccount', await w.accounts.accountOf(alice.address), key)
    const acctAddr = await acct.getAddress()
    await send(usdc.connect(alice).transfer(acctAddr, U(40000)))
    const sim = M.bookBuy(U(5000), await lad(), [])
    await send(acct.buyInBook(0, U(5000), sim.tokens, [], G))
    assert.strictEqual(await token.balanceOf(acctAddr), sim.tokens)
    await fails(acct.limitBuyInBook(0, U(100), 1040000n, []), "Account: price above the session's limit")
    await fails(acct.limitSellInBook(0, U(100), 960000n, []), "Account: price below the session's limit")
    await send(acct.limitBuyInBook(0, U(2000), 999000n, [], G))
    const os = await open()
    await send(book.connect(bob).sell(U(7500), 0, [os[0].id], G))
    assert.strictEqual(await token.balanceOf(acctAddr), sim.tokens + U(2000))
    await fails(acct.connect(bob).cancelInBook(0, 0), 'Account: not allowed')
    await invariant('session')
    ok('session key: market and limit orders through the trading account inside its NAV price limits; a seller hits its resting bid first')
  }

  // ---------- random trading: the dashboard's maths against the contract, and nothing lost ----------
  await reset()
  {
    let s = 20261202
    const rnd = (k) => { s = (s * 1103515245 + 12345) & 0x7fffffff; return s % k }
    const who = [alice, bob, carol, dave]
    let ops = 0, checked = 0, mism = 0
    const total = async () => (await Promise.all([...who, gp, eve].map((a) => usdc.balanceOf(a.address)))).reduce((a, b) => a + b, 0n) + await usdc.balanceOf(bookAddr) + await usdc.balanceOf(fundAddr)
    const before = await total()
    for (let k = 0; k < STEPS; k++) {
      const a = who[rnd(4)], kind = rnd(100), l = await lad(), all = await open(), ref = Number(l.ref) / 1e6
      const os = all.filter((o) => o.maker !== a.address)
      try {
        if (kind < 25) {
          const amt = U(10 + rnd(30000)), hints = M.bookHints(true, os, null), sim = M.bookBuy(amt, l, hints)
          const q = await book.quoteBuy(amt, hints.map((o) => o.id)); checked++
          if (q[0] !== sim.tokens || q[1] !== sim.cash + sim.fee || q[2] !== sim.last) mism++
          if (sim.tokens > 0n) await send(book.connect(a).buy(amt, (sim.tokens * 99n) / 100n, hints.map((o) => o.id)))
        } else if (kind < 55) {
          const bal = await token.balanceOf(a.address); if (bal < U(20)) continue
          const amt = U(10 + rnd(30000)) > bal ? bal / 2n : U(10 + rnd(30000)), hints = M.bookHints(false, os, null), sim = M.bookSell(amt, l, hints)
          const q = await book.quoteSell(amt, hints.map((o) => o.id)); checked++
          if (q[0] !== sim.cash - sim.fee || q[1] !== sim.tokens || q[2] !== sim.last) mism++
          if (sim.tokens > 0n) await send(book.connect(a).sell(amt, ((sim.cash - sim.fee) * 99n) / 100n, hints.map((o) => o.id)))
        } else if (kind < 67) {
          const price = BigInt(Math.round(ref * (0.85 + rnd(300) / 1000) * 1e6)), amt = U(1 + rnd(8000)), hints = M.bookHints(true, os, price)
          await send(book.connect(a).limitBuy(amt, price, hints.map((o) => o.id)))
        } else if (kind < 79) {
          const bal = await token.balanceOf(a.address); if (bal < U(20)) continue
          const price = BigInt(Math.round(ref * (0.85 + rnd(300) / 1000) * 1e6)), amt = U(1 + rnd(8000)) > bal ? bal / 2n : U(1 + rnd(8000)), hints = M.bookHints(false, os, price)
          await send(book.connect(a).limitSell(amt, price, hints.map((o) => o.id)))
        } else if (kind < 87) {
          await send(book.connect(a).depositBid(10 + rnd(36), U(50 + rnd(5000)))); depositors.add(a.address)
        } else if (kind < 92) {
          await send(book.connect(a).claimBidTokens(10 + rnd(36)))
        } else if (kind < 97) {
          const mine = all.filter((o) => o.maker === a.address); if (!mine.length) continue
          await send(book.connect(a).cancel(mine[rnd(mine.length)].id))
        } else {
          const inv = await fund.investedValue()
          if (inv === 0n) await send(fund.deployCapital(eve.address, U(300000), 'deal'))
          else await send(fund.markInvestments((inv * BigInt(85 + rnd(35))) / 100n, 'mark'))
        }
        ops++
      } catch (e) { if (!/nothing to|slippage/.test(why(e))) throw e }
      if (k % 25 === 24 || process.env.EVERY) await invariant('random op ' + k + ' kind ' + kind)
      await same('random op ' + k)
    }
    await invariant('random end')
    assert.strictEqual(mism, 0, 'preview and contract disagree')
    assert.strictEqual(await total(), before, 'mUSDC is only moved, never created or lost')
    ok(STEPS + ' random steps (market, limit, deposits, collecting, cancel, marks): ' + ops + ' executed, ' + checked + ' previews identical to the contract, book holds exactly fund + depositors + escrow')
  }

  // ---------- gas ----------
  await reset()
  {
    const g = async (p) => Number((await send(p)).gasUsed)
    const a = await g(book.connect(alice).buy(U(100), 0, []))
    const b = await g(book.connect(alice).sell(U(4000), 0, []))
    const c = await g(book.connect(carol).depositBid(40, U(1000)))
    const d = await g(book.connect(bob).limitSell(U(100), 1500000n, []))
    ok('gas: small market buy ' + a.toLocaleString() + ', sale into the ladder ' + b.toLocaleString() + ', deposit on a rung ' + c.toLocaleString() + ', resting limit order ' + d.toLocaleString())
  }
  console.log('\nall ' + n + ' passed')
  process.exit(0)
})().catch((e) => { console.error('FAIL', e); process.exit(1) })
