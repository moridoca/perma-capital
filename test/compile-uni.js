// Compiles the parts of Uniswap's v4 periphery the vaults use, for the local chain only: PositionManager,
// V4Quoter and StateView (v4-periphery 1.0.3, solc 0.8.26, via-IR, cancun, as Uniswap builds them) and
// Permit2 (solc 0.8.17). The Universal Router comes compiled in @uniswap/universal-router (2.1.0).
// Public chains have all of these deployed by Uniswap (scripts/perma/uniswap-v4-deployments.json).
const fs = require('fs'), path = require('path')
const P = path.join(__dirname, 'node_modules/@uniswap/v4-periphery')
const MAP = [['@uniswap/v4-core/', P + '/lib/v4-core/'], ['solmate/', P + '/lib/v4-core/lib/solmate/'], ['openzeppelin-contracts/', P + '/lib/v4-core/lib/openzeppelin-contracts/'],
  ['@openzeppelin/contracts/', P + '/lib/v4-core/lib/openzeppelin-contracts/contracts/'], ['permit2/', P + '/lib/permit2/'], ['forge-std/', P + '/lib/v4-core/lib/forge-std/src/']]
const find = (p) => {
  for (const [a, b] of MAP) if (p.startsWith(a)) { const f = b + p.slice(a.length); if (fs.existsSync(f)) return { contents: fs.readFileSync(f, 'utf8') } }
  for (const base of [P, P + '/lib/permit2']) { const f = path.join(base, p); if (fs.existsSync(f)) return { contents: fs.readFileSync(f, 'utf8') } }
  return { error: 'not found ' + p }
}
const build = (solc, files, settings) => {
  const sources = {}
  for (const [k, f] of files) sources[k] = { content: fs.readFileSync(f, 'utf8') }
  const out = JSON.parse(solc.compile(JSON.stringify({ language: 'Solidity', sources, settings: Object.assign({ outputSelection: { '*': { '*': ['abi', 'evm.bytecode.object', 'evm.deployedBytecode.object'] } } }, settings) }), { import: find }))
  const errs = (out.errors || []).filter((e) => e.severity === 'error')
  if (errs.length) { errs.forEach((e) => console.log(e.formattedMessage.split('\n').slice(0, 6).join('\n'))); process.exit(1) }
  return out
}
const art = {}
const take = (out, names) => { for (const f of Object.keys(out.contracts)) for (const [n, c] of Object.entries(out.contracts[f])) if (names.includes(n) && c.evm.bytecode.object) art[n] = { abi: c.abi, bytecode: '0x' + c.evm.bytecode.object, size: c.evm.deployedBytecode.object.length / 2 } }
console.log('Permit2 (solc 0.8.17)…')
take(build(require('solc-0.8.17'), [['src/Permit2.sol', P + '/lib/permit2/src/Permit2.sol']], { optimizer: { enabled: true, runs: 1000000 }, viaIR: true }), ['Permit2'])
console.log('PositionManager, V4Quoter, StateView (solc 0.8.26, via-IR)…')
take(build(require('solc'), [['src/PositionManager.sol', P + '/src/PositionManager.sol'], ['src/lens/V4Quoter.sol', P + '/src/lens/V4Quoter.sol'], ['src/lens/StateView.sol', P + '/src/lens/StateView.sol']],
  { optimizer: { enabled: true, runs: 30000 }, viaIR: true, evmVersion: 'cancun' }), ['PositionManager', 'V4Quoter', 'StateView'])
const ur = JSON.parse(fs.readFileSync(path.join(__dirname, 'node_modules/@uniswap/universal-router/artifacts/contracts/UniversalRouter.sol/UniversalRouter.json'), 'utf8'))
art.UniversalRouter = { abi: ur.abi, bytecode: ur.bytecode, size: ur.deployedBytecode.length / 2 - 1 }
fs.writeFileSync(path.join(__dirname, 'artifacts-uni.json'), JSON.stringify(art))
for (const n of Object.keys(art)) console.log(n, art[n].size)
