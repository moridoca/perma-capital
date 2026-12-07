// The doc writer: builds the reference part of the PERMA docs (docs/build/reference.json) from the code itself, so it
// cannot drift from what is deployed:
//   - every external/public function and event of the contracts, with its NatSpec (/// @notice …)
//   - the relay's HTTP routes and /info types, from the comments at the top of relay/relay.js and relay/info.js
//   - the Python SDK's public methods with their docstrings (sdk/python/perma/*.py)
//   - the Arbitrum Sepolia addresses from docs/config.js
// The written guides next to it (docs/build/docs/*.md) explain; this file lists. Both are shown on docs/build.html.
//
//   node scripts/docs/generate.js           write docs/build/reference.json
//   node scripts/docs/generate.js --check   fail if it is out of date (run it in tests / before a merge)
const fs = require('fs'), path = require('path'), crypto = require('crypto'), vm = require('vm')
const ROOT = path.resolve(__dirname, '..', '..')
const rd = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8')
const OUT = path.join(ROOT, 'docs', 'build', 'reference.json')

const CONTRACTS = ['UmbrellaFactory', 'SubFund', 'FundOps', 'FundToken', 'TradingAccount', 'Vault', 'VaultUniswap', 'VaultHooks', 'GPVesting', 'ReportRegistry', 'MockUSDC']

// ---- Solidity: functions and events with their /// comments ----
function cleanDoc (lines) {
  return lines.map((l) => l.replace(/^\s*\/\/\/\s?/, '').replace(/^@(notice|dev)\s*/, (m, t) => (t === 'dev' ? 'Dev: ' : '')).replace(/^@title\s+(.*)$/, '$1.').trim())
    .filter((l) => !/^@(param|return|author|custom)\b/.test(l)).join(' ').replace(/\s+/g, ' ').replace(/\.\.\s/g, '. ').trim()
}
function solidity (file) {
  const src = rd(file).split('\n'), out = []
  let doc = [], cur = null
  for (let i = 0; i < src.length; i++) {
    const line = src[i]
    if (/^\s*\/\/\//.test(line)) { doc.push(line); continue }
    const c = /^\s*(?:abstract\s+)?(contract|library|interface)\s+(\w+)/.exec(line)
    if (c) { cur = { name: c[2], kind: c[1], file, doc: cleanDoc(doc), functions: [], events: [] }; out.push(cur); doc = []; continue }
    const f = /^\s*(function|event)\s+(\w+)\s*\(/.exec(line)
    if (f && cur) {
      let sig = line.trim(), j = i
      while (!/[{;]/.test(sig) && j < i + 12) sig += ' ' + src[++j].trim()
      sig = sig.replace(/\s*[{;].*$/, '').replace(/\s+/g, ' ').replace(/\(\s+/g, '(').replace(/\s+\)/g, ')')
      if (f[1] === 'event') cur.events.push({ name: f[2], sig, doc: cleanDoc(doc) })
      else if (/\b(external|public)\b/.test(sig)) {
        const mut = /\b(view|pure)\b/.test(sig) ? 'read' : /\bpayable\b/.test(sig) ? 'payable' : 'write'
        cur.functions.push({ name: f[2], sig: sig.replace(/^function\s+/, ''), mut, doc: cleanDoc(doc) })
      }
      i = j; doc = []; continue
    }
    if (line.trim() !== '') doc = []
  }
  return out
}

// ---- errors: every require/revert message, with the function it guards (what a 422 from the relay quotes) ----
function errors (file) {
  const src = rd(file), out = [], seen = new Set()
  let contract = '', fn = ''
  const re = /(?:^\s*(?:abstract\s+)?(?:contract|library)\s+(\w+))|(?:\bfunction\s+(\w+)\s*\()|(?:\bmodifier\s+(\w+))|(?:\b(require|revert)\s*\(([\s\S]*?)"((?:[^"\\]|\\.)*)"\s*\))/gm
  let m
  while ((m = re.exec(src))) {
    if (m[1]) { contract = m[1]; fn = '' } else if (m[2]) fn = m[2]; else if (m[3]) fn = 'modifier ' + m[3]
    else {
      const message = m[6], cond = m[4] === 'require' ? m[5].replace(/,\s*$/, '').replace(/\s+/g, ' ').trim() : ''
      const k = contract + '|' + message
      if (seen.has(k)) { out.find((e) => e.contract === contract && e.message === message).where.push(fn); continue }
      seen.add(k); out.push({ contract, file, message, where: [fn], condition: cond.length > 140 ? cond.slice(0, 137) + '…' : cond })
    }
  }
  out.forEach((e) => { e.where = [...new Set(e.where.filter(Boolean))] })
  return out
}

// ---- the relay: route and type tables from its header comments ----
function headerLines (file, re) {
  return rd(file).split('\n').filter((l) => re.test(l)).map((l) => l.replace(/^\/\/\s*/, '').trim())
}
function relay () {
  const routes = headerLines('relay/relay.js', /^\/\/\s+(GET|POST)\s+\//).map((l) => {
    const m = /^(GET|POST)\s+(\/\w+)\s*(\{[^}]*\})?\s*(.*)$/.exec(l)
    return m ? { method: m[1], path: m[2], body: (m[3] || '').trim(), does: m[4].trim() } : { method: '', path: l, body: '', does: '' }
  })
  const infoTypes = headerLines('relay/info.js', /^\/\/\s+\{ "type"/).map((l) => {
    const m = /^(\{[^}]*\})\s*(.*)$/.exec(l)
    const t = /"type":\s*"(\w+)"/.exec(l)
    return { type: t ? t[1] : '', body: m ? m[1] : l, does: m ? m[2].trim() : '' }
  })
  return { routes, infoTypes }
}

// ---- the Python SDK: public methods and their docstrings ----
function python (file) {
  const src = rd(file), out = []
  const classRe = /^class (\w+)[^\n]*:\n((?:\s*"""[\s\S]*?"""\n)?)/gm
  const classes = []
  let m
  while ((m = classRe.exec(src))) classes.push({ name: m[1], at: m.index })
  const defRe = /^ {4}def (\w+)\(self,?\s*([\s\S]*?)\)(?:\s*->\s*([^:]+))?:\n(?:\s*"""([\s\S]*?)""")?/gm
  while ((m = defRe.exec(src))) {
    if (m[1].startsWith('_')) continue
    const cls = classes.filter((c) => c.at < m.index).pop()
    const doc = (m[4] || '').trim().split(/\n\s*\n/)[0].replace(/\s+/g, ' ')
    out.push({ cls: cls ? cls.name : '', name: m[1], args: m[2].replace(/\s+/g, ' ').trim(), returns: (m[3] || '').trim(), doc })
  }
  const fnRe = /^def (\w+)\(([\s\S]*?)\)(?:\s*->\s*([^:]+))?:\n(?:\s*"""([\s\S]*?)""")?/gm
  while ((m = fnRe.exec(src))) {
    if (m[1].startsWith('_')) continue
    out.push({ cls: '', name: m[1], args: m[2].replace(/\s+/g, ' ').trim(), returns: (m[3] || '').trim(), doc: (m[4] || '').trim().split(/\n\s*\n/)[0].replace(/\s+/g, ' ') })
  }
  return out
}

// ---- addresses: what the dashboard uses on Arbitrum Sepolia ----
function deployments () {
  const sandbox = { window: {}, location: { search: '' }, URLSearchParams }
  vm.runInNewContext(rd('docs/config.js'), sandbox)
  const n = sandbox.window.PERMA_NETWORKS.arbitrum
  const pick = { chainId: n.chainId, network: n.network, explorer: n.explorer, rpc: n.rpcUrls && n.rpcUrls[0], umbrella: n.umbrella, usdc: n.usdc,
    tradingAccounts: n.tradingAccounts, vaults: n.vaults, reports: n.reports, relay: n.relay }
  if (n.uniswap) Object.assign(pick, { positionManager: n.uniswap.positionManager, universalRouter: n.uniswap.universalRouter, permit2: n.uniswap.permit2 })
  return pick
}

function build () {
  const sources = ['relay/relay.js', 'relay/info.js', 'docs/config.js', 'sdk/python/perma/exchange.py', 'sdk/python/perma/info.py', 'sdk/python/perma/relay.py']
  const files = CONTRACTS.map((c) => 'contracts/perma/' + c + '.sol').filter((f) => fs.existsSync(path.join(ROOT, f)))
  const contracts = [].concat(...files.map(solidity)).filter((c) => c.kind !== 'interface' && (c.functions.length || c.events.length))
  const errFiles = files.concat(['contracts/pool/FundPool.sol'].filter((f) => fs.existsSync(path.join(ROOT, f))))
  const errs = [].concat(...errFiles.map(errors)).filter((e) => e.contract)
  const sdk = [].concat(...['exchange.py', 'info.py', 'relay.py'].map((f) => python('sdk/python/perma/' + f).map((x) => Object.assign({ file: 'sdk/python/perma/' + f }, x))))
  const hash = crypto.createHash('sha256')
  for (const f of files.concat(sources, ['contracts/pool/FundPool.sol'].filter((x) => fs.existsSync(path.join(ROOT, x))))) hash.update(f + '\0' + rd(f))
  // the written guides, in file order, with the title from their first heading
  const gdir = path.join(ROOT, 'docs', 'build', 'docs')
  const guides = fs.readdirSync(gdir).filter((f) => f.endsWith('.md')).sort().map((f) => {
    const t = /^#\s+(.+)$/m.exec(fs.readFileSync(path.join(gdir, f), 'utf8'))
    return { file: f, id: f.replace(/^\d+-/, '').replace(/\.md$/, ''), title: t ? t[1].trim() : f }
  })
  return { note: 'Generated by scripts/docs/generate.js from the code. Do not edit by hand.', sourceHash: hash.digest('hex').slice(0, 16),
    guides, deployments: deployments(), relay: relay(), sdk, contracts, errors: errs }
}

const json = JSON.stringify(build(), null, 1) + '\n'
if (process.argv.includes('--check')) {
  const have = fs.existsSync(OUT) ? fs.readFileSync(OUT, 'utf8') : ''
  if (have !== json) { console.error('docs/build/reference.json is out of date: run node scripts/docs/generate.js'); process.exit(1) }
  console.log('docs reference up to date')
} else {
  fs.writeFileSync(OUT, json)
  const r = JSON.parse(json)
  console.log('wrote ' + path.relative(ROOT, OUT) + ': ' + r.contracts.length + ' contracts, ' + r.contracts.reduce((a, c) => a + c.functions.length, 0) + ' functions, ' +
    r.relay.routes.length + ' routes, ' + r.relay.infoTypes.length + ' /info types, ' + r.sdk.length + ' SDK methods, ' + r.errors.length + ' error messages')
}
