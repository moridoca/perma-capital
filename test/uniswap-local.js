// Uniswap's v4 periphery on the local chain: Permit2, PositionManager, V4Quoter, StateView and the Universal Router,
// deployed next to the PoolManager the funds already use (built by compile-uni.js). On public chains these are
// Uniswap's own deployments (scripts/perma/uniswap-v4-deployments.json).
const fs = require('fs'), path = require('path'), { ethers: E } = require('ethers')
const UNI = () => JSON.parse(fs.readFileSync(path.join(__dirname, 'artifacts-uni.json'), 'utf8'))
const Z = E.ZeroAddress, Z32 = E.ZeroHash
async function deployUniswap(signer, manager) {
  const A = UNI()
  const dep = async (n, args) => { const c = await new E.ContractFactory(A[n].abi, A[n].bytecode, signer).deploy(...args); await c.waitForDeployment(); return c.getAddress() }
  const permit2 = await dep('Permit2', [])
  // weth9 is only used for native ETH, which PERMA never uses; any address will do here
  const positionManager = await dep('PositionManager', [manager, permit2, 300000, Z, permit2])
  const quoter = await dep('V4Quoter', [manager])
  const stateView = await dep('StateView', [manager])
  const universalRouter = await dep('UniversalRouter', [[permit2, permit2, Z, Z, Z32, Z32, manager, Z, positionManager, Z]])
  return { permit2, positionManager, quoter, stateView, universalRouter }
}
// The Vault calls the external library VaultUniswap; its bytecode carries a placeholder for the library's address.
const linkLib = (bytecode, lib) => bytecode.replace(/__\$[0-9a-f]{34}\$__/g, lib.toLowerCase().replace(/^0x/, ''))
module.exports = { deployUniswap, linkLib }
