// The strategy planner exists twice: planStrategy in docs/app.js (dashboard) and plan in
// sdk/python/perma/strategy.py (SDK). This runs both on the same cases, fixed and random, and compares.
// A pool keeps no resting orders: the plan is a list of immediate trades with their price as limit.
const fs = require('fs'), path = require('path'), { execFileSync } = require('child_process'), assert = require('assert')
const src = fs.readFileSync(path.join(__dirname, '..', 'docs', 'app.js'), 'utf8')
const block = src.slice(src.indexOf('// >>> strategy maths'), src.indexOf('// <<< strategy maths'))
const planStrategy = new Function(block + '\nreturn planStrategy')()
let seed = 7
const rnd = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % n }
const pick = (a) => a[rnd(a.length)]
const cases = []
const U = (x) => BigInt(Math.round(x * 1e6))
// fixed: the discount template on a vault with cash only, then with a position
const discount = { maxInvestedPct: 80, rules: [
  { side: 'buy', offsetPct: -3, sizeMode: 'pctCash', size: 25, when: 'always', whenPct: 0 }, { side: 'buy', offsetPct: -6, sizeMode: 'pctCash', size: 25, when: 'always', whenPct: 0 },
  { side: 'sell', offsetPct: -0.5, sizeMode: 'pctPosition', size: 100, when: 'always', whenPct: 0 }] }
cases.push([discount, { nav: U(1), mid: U(0.95), cash: U(10000), tokens: 0n }])          // pool 5% below NAV: the -3% bid fires, -6% not yet
cases.push([discount, { nav: U(1.2), mid: U(1.1), cash: U(4000), tokens: U(5000) }])      // pool -8.3%: both bids fire, capped by the invested limit; no sale
cases.push([discount, { nav: U(1), mid: U(1.01), cash: U(4000), tokens: U(5000) }])       // pool above NAV -0.5%: sell everything, stop at 0.995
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
let traded = 0
mine.forEach((m, i) => { assert.strictEqual(ser(m), JSON.stringify(theirs[i]), 'case ' + i + ': ' + ser(cases[i])); traded += m.trades.length })
// the fixed cases, spelled out
assert.strictEqual(ser(mine[0]), ser({ trades: [{ isBuy: true, px: U(0.97), amount: U(2500) }] }))
// NAV 1.20, 5,000 tokens = 6,000 invested of 10,000, cap 80%: 2,000 may still be invested; each bid wants 1,000 (25% of 4,000)
assert.strictEqual(ser(mine[1]), ser({ trades: [{ isBuy: true, px: U(1.164), amount: U(1000) }, { isBuy: true, px: U(1.128), amount: U(1000) }] }))
assert.strictEqual(ser(mine[2]), ser({ trades: [{ isBuy: false, px: U(0.995), amount: U(5000) }] }))
console.log('ok  1 - dashboard and SDK plan the same trades in ' + cases.length + ' cases (' + traded + ' trades)')
console.log('ok  2 - discount template: a bid fires only once the pool is below its price, two bids are capped by the invested limit, a sale fires once the pool is above its price')
console.log('\nall 2 passed')
