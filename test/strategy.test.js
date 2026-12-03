// The strategy planner exists twice: planStrategy in docs/app.js (dashboard) and plan in
// sdk/python/perma/strategy.py (SDK). This runs both on the same cases, fixed and random, and compares.
// A pool has no resting orders: the planner returns trades for this check, each with its price as the limit.
const fs = require('fs'), path = require('path'), { execFileSync } = require('child_process'), assert = require('assert')
const src = fs.readFileSync(path.join(__dirname, '..', 'docs', 'app.js'), 'utf8')
const block = src.slice(src.indexOf('// >>> strategy maths'), src.indexOf('// <<< strategy maths'))
const planStrategy = new Function(block + '\nreturn planStrategy')()
let seed = 7
const rnd = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % n }
const pick = (a) => a[Math.floor(rnd(1000 * a.length) / 1000)] // high bits: the low bits of this generator alternate
const cases = []
const U = (x) => BigInt(Math.round(x * 1e6))
// fixed: the discount template on a vault with cash only, then with a position
const discount = { maxInvestedPct: 80, rules: [
  { side: 'buy', offsetPct: -3, sizeMode: 'pctCash', size: 25, when: 'always', whenPct: 0 }, { side: 'buy', offsetPct: -6, sizeMode: 'pctCash', size: 25, when: 'always', whenPct: 0 },
  { side: 'sell', offsetPct: -0.5, sizeMode: 'pctPosition', size: 100, when: 'always', whenPct: 0 }] }
cases.push([discount, { nav: U(1), mid: U(0.92), cash: U(10000), tokens: 0n }])
cases.push([discount, { nav: U(1.2), mid: U(1.1), cash: U(4000), tokens: U(5000) }])
cases.push([discount, { nav: U(1), mid: U(0.999), cash: U(4000), tokens: U(5000) }])
// a buy above NAV +5% and a sell below NAV -55% are cut to the vault's own limits
const wide = { maxInvestedPct: 100, rules: [{ side: 'buy', offsetPct: 20, sizeMode: 'tokens', size: 100, when: 'always', whenPct: 0 }, { side: 'sell', offsetPct: -80, sizeMode: 'tokens', size: 100, when: 'always', whenPct: 0 }] }
cases.push([wide, { nav: U(1), mid: U(1.06), cash: U(1000), tokens: U(1000) }])
cases.push([wide, { nav: U(1), mid: U(0.5), cash: U(1000), tokens: U(1000) }])
for (let k = 0; k < 400; k++) {
  const nav = U(0.5 + rnd(1500) / 1000), n = rnd(9)
  const st = { maxInvestedPct: pick([0, 25, 50, 80, 100]), rules: Array.from({ length: n }, () => {
    const side = pick(['buy', 'sell']), sizeMode = pick(['tokens', side === 'buy' ? 'pctCash' : 'pctPosition'])
    return { side, offsetPct: (rnd(1600) - 800) / 100, sizeMode, size: sizeMode === 'tokens' ? rnd(500000) / 100 : pick([5, 12.5, 33.33, 50, 100]), when: pick(['always', 'always', 'marketBelow', 'marketAbove']), whenPct: (rnd(1000) - 700) / 100 }
  }) }
  cases.push([st, { nav, mid: (nav * BigInt(850000 + rnd(300000))) / 1000000n, cash: U(rnd(2000000) / 100), tokens: U(rnd(2000000) / 100) }])
}
const ser = (x) => JSON.stringify(x, (k, v) => (typeof v === 'bigint' ? v.toString() : v))
const mine = cases.map(([st, v]) => planStrategy(st, v))
const py = `
import json, sys
sys.path.insert(0, ${JSON.stringify(path.join(__dirname, '..', 'sdk', 'python'))})
from perma.strategy import plan
out = []
for st, v in json.load(sys.stdin):
    v = {k: int(x) for k, x in v.items()}
    p = plan(st, v)
    out.append({"trades": [{"isBuy": t["isBuy"], "px": str(t["px"]), "amount": str(t["amount"])} for t in p["trades"]]})
print(json.dumps(out))`
const theirs = JSON.parse(execFileSync('python3', ['-c', py], { input: ser(cases), maxBuffer: 1 << 26 }).toString())
let n = 0, buys = 0
mine.forEach((m, i) => { assert.strictEqual(ser(m), JSON.stringify(theirs[i]), 'case ' + i + ': ' + ser(cases[i])); n += m.trades.length; buys += m.trades.filter((t) => t.isBuy).length })
console.log('ok  1 - dashboard and SDK plan the same trades in ' + cases.length + ' cases (' + n + ' trades, ' + buys + ' buys)')
// pool at 0.92: both bids are reached; a quarter of the cash each, limits NAV -3% and -6%; nothing to sell
assert.strictEqual(ser(mine[0]), ser({ trades: [{ isBuy: true, px: U(0.97), amount: U(2500) }, { isBuy: true, px: U(0.94), amount: U(2500) }] }))
// NAV 1.20, pool 1.10 (-8.3%): 6,000 of 10,000 invested, cap 80% leaves 2,000 to buy; the first bid takes 1,000, the second 1,000
assert.strictEqual(ser(mine[1]), ser({ trades: [{ isBuy: true, px: U(1.164), amount: U(1000) }, { isBuy: true, px: U(1.128), amount: U(1000) }] }))
// pool 0.999, back within 0.5% of NAV: no bid is reached, the whole position is sold with NAV -0.5% as its floor
assert.strictEqual(ser(mine[2]), ser({ trades: [{ isBuy: false, px: U(0.995), amount: U(5000) }] }))
console.log('ok  2 - discount template: bids only once the pool is below their price, sized from the cash and the invested cap; the sell only once the pool is above its floor')
assert.strictEqual(ser(mine[3]), ser({ trades: [{ isBuy: false, px: U(0.45), amount: U(100) }] })) // pool at 1.06 is past the buy's cap of 1.05: no buy
assert.strictEqual(ser(mine[4]), ser({ trades: [{ isBuy: true, px: U(1.05), amount: U(105) }, { isBuy: false, px: U(0.45), amount: U(100) }] }))
console.log('ok  3 - a buy limit above NAV +5% and a sell limit below NAV -55% are cut to the vault\'s own limits; a rule the pool has not reached waits')
console.log('\nall 3 passed')
