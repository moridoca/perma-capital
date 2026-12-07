// Compiles PERMA (contracts/perma, contracts/pool) and Uniswap v4's PoolManager and test routers with solc 0.8.26 (cancun).
const solc = require('solc'), fs = require('fs'), path = require('path')
const read = (p) => fs.readFileSync(p, 'utf8')
const sources = {}
for (const f of fs.readdirSync('../contracts/perma').filter((f) => f.endsWith('.sol'))) sources['perma/' + f] = { content: read('../contracts/perma/' + f) }
sources['pool/FundPool.sol'] = { content: read('../contracts/pool/FundPool.sol') }
sources['pool/LocalPoolManager.sol'] = { content: read('../contracts/pool/LocalPoolManager.sol') }
sources['@uniswap/v4-core/src/test/TestERC20.sol'] = { content: read('node_modules/@uniswap/v4-core/src/test/TestERC20.sol') }
sources['@uniswap/v4-core/src/PoolManager.sol'] = { content: read('node_modules/@uniswap/v4-core/src/PoolManager.sol') }
sources['@uniswap/v4-core/src/test/PoolSwapTest.sol'] = { content: read('node_modules/@uniswap/v4-core/src/test/PoolSwapTest.sol') }
sources['@uniswap/v4-core/src/test/PoolModifyLiquidityTest.sol'] = { content: read('node_modules/@uniswap/v4-core/src/test/PoolModifyLiquidityTest.sol') }
const input = { language: 'Solidity', sources, settings: { optimizer: { enabled: true, runs: 200 }, evmVersion: 'cancun', viaIR: false,
  outputSelection: { '*': { '*': ['abi', 'evm.bytecode.object', 'evm.deployedBytecode.object'] } } } }
const find = (p) => { for (const base of ['node_modules', '../contracts']) { const f = path.join(__dirname, base, p.replace(/^perma\/\.\//, 'perma/')); if (fs.existsSync(f)) return { contents: read(f) } } return { error: 'not found ' + p } }
const out = JSON.parse(solc.compile(JSON.stringify(input), { import: find }))
let bad = false
for (const e of out.errors || []) if (e.severity === 'error') { bad = true; console.log(e.formattedMessage.split('\n').slice(0, 6).join('\n')) }
if (bad) process.exit(1)
const art = {}
for (const f of Object.keys(out.contracts)) for (const [n, c] of Object.entries(out.contracts[f])) if (c.evm.bytecode.object) art[n] = { abi: c.abi, bytecode: '0x' + c.evm.bytecode.object, size: c.evm.deployedBytecode.object.length / 2 }
fs.writeFileSync('artifacts.json', JSON.stringify(art))
for (const n of ['PoolManager', 'FundPool', 'ReportRegistry', 'SubFund', 'FundOps', 'ComponentDeployer', 'PoolDeployer', 'SubFundDeployer', 'UmbrellaFactory', 'VaultUniswap', 'Vault', 'VaultFactory', 'TradingAccount', 'TradingAccountFactory']) console.log(n, art[n] && art[n].size)
