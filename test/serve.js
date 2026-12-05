// A local chain over HTTP (127.0.0.1:8545) with everything deployed and the market open: Uniswap v4's
// PoolManager, the umbrella with two sub-funds, vaults and trading accounts. For the dashboard, the Python
// SDK tests and trying the examples without a testnet: npm run serve, then see sdk/python/README.md.
// Hardhat's chain (cancun, which Uniswap v4 needs); accounts come from Hardhat's default mnemonic.
const { deployUniswap, linkLib } = require('./uniswap-local')
const hre = require('hardhat'), { ethers: E } = require('ethers'), fs = require('fs'), path = require('path')
const { JsonRpcServer } = require('hardhat/internal/hardhat-network/jsonrpc/server')
const ART = JSON.parse(fs.readFileSync(path.join(__dirname, 'artifacts.json'), 'utf8'))
const U = (n) => E.parseUnits(String(n), 6)
const PORT = Number(process.env.PORT || 8545)
;(async () => {
  const server = new JsonRpcServer({ hostname: '127.0.0.1', port: PORT, provider: hre.network.provider })
  await server.listen()
  const provider = new E.BrowserProvider(hre.network.provider, 421614)
  provider.pollingInterval = 50
  const accts = await provider.listAccounts()
  const deploy = async (name, args) => { const c = await new E.ContractFactory(ART[name].abi, ART[name].bytecode, accts[0]).deploy(...args); await c.waitForDeployment(); return c }
  const send = async (p) => (await p).wait()
  const G = { gasLimit: 3000000 }
  const usdc = await deploy('MockUSDC', [])
  const manager = await deploy('PoolManager', [accts[0].address])
  const comp = await deploy('ComponentDeployer', [])
  const fd = await deploy('SubFundDeployer', [await comp.getAddress(), await manager.getAddress()])
  const deployBlock = await provider.getBlockNumber()
  const umbrella = await deploy('UmbrellaFactory', [await usdc.getAddress(), await fd.getAddress(), Number(process.env.YEAR || 31536000), Number(process.env.VOTING || 180)])
  for (const [n, s] of [['Perma Buyout', 'pBUY'], ['Perma Growth', 'pGRO']]) await send(umbrella.createSubFund(n, s))
  const accounts = await deploy('TradingAccountFactory', [await umbrella.getAddress()])
  const uni = await deployUniswap(accts[0], await manager.getAddress())
  const vaultLib = await deploy('VaultUniswap', [])
  const vaultImpl = await new E.ContractFactory(ART.Vault.abi, linkLib(ART.Vault.bytecode, await vaultLib.getAddress()), accts[0]).deploy(); await vaultImpl.waitForDeployment()
  const vaults = await deploy('VaultFactory', [await umbrella.getAddress(), await vaultImpl.getAddress(), Number(process.env.LOCK || 3), [uni.positionManager, uni.universalRouter, uni.permit2]])
  const o = await umbrella.overview(0)
  const fund = new E.Contract(o.fund, ART.SubFund.abi, accts[0]), token = new E.Contract(o.token, ART.FundToken.abi, accts[0])
  // accounts 1-7 get mUSDC; 1-3 buy in the sale; the GP (account 0) closes it and deploys capital
  for (const a of accts.slice(1, 8)) {
    await send(usdc.mint(a.address, U(3000000)))
    for (const s of [o.fund, o.pool]) { await send(usdc.connect(a).approve(s, E.MaxUint256)); await send(token.connect(a).approve(s, E.MaxUint256)) }
  }
  await send(fund.connect(accts[1]).buy(U(600000))); await send(fund.connect(accts[2]).buy(U(300000))); await send(fund.connect(accts[3]).buy(U(100000)))
  await send(fund.closeSale())
  // capital leaves in queued deployments of at most 25% of net assets, each after the voting period (audit #1)
  for (const part of [U(200000), U(200000)]) {
    await send(fund.deployCapital(accts[9].address, part, 'Acquisition: PortCo A'))
    await hre.network.provider.send('evm_increaseTime', [Number(process.env.VOTING || 180) + 1]); await hre.network.provider.send('evm_mine', [])
    await send(fund.executeDeployment())
  }
  // some trading, so the pool has a history and fees
  const pool = new E.Contract(o.pool, ART.FundPool.abi, accts[0])
  await send(pool.connect(accts[4]).swap(true, U(8000), 0, 0, accts[4].address, G))
  await send(pool.connect(accts[2]).swap(false, U(5000), 0, 0, accts[2].address, G))
  // holders approve new tokens (at most 10% of eligible supply per vote); the GP can offer them once market >= NAV
  await send(fund.proposeIssuance(U(50000))); await send(fund.connect(accts[1]).voteIssuance(U(520000))); await send(fund.connect(accts[3]).executeIssuance()); await send(fund.connect(accts[1]).withdrawIssuanceVotes(1))
  // the GP publishes the example quarterly report (off-chain file, hash on-chain)
  const reports = await deploy('ReportRegistry', [])
  const repBytes = fs.readFileSync(path.join(__dirname, '..', 'docs', 'reports', 'pbuy-2026-q4-example.json'))
  await send(reports.publish(o.fund, '2026-Q4', 'reports/pbuy-2026-q4-example.json', E.keccak256(repBytes), U(JSON.parse(repBytes).portfolioValue)))
  fs.writeFileSync(path.join(__dirname, 'chain.json'), JSON.stringify({ name: 'local', chain_id: 421614, rpc_url: 'http://127.0.0.1:' + PORT, umbrella: await umbrella.getAddress(), usdc: await usdc.getAddress(),
    pool_manager: await manager.getAddress(), uniswap: uni, vaults: await vaults.getAddress(), reports: await reports.getAddress(), trading_accounts: await accounts.getAddress(), relay: 'http://127.0.0.1:' + (process.env.RELAY_PORT || 8546), deploy_block: deployBlock, max_fee_gwei: 3, priority_fee_gwei: 0, log_chunk: 5000,
    mnemonic: 'test test test test test test test test test test test junk' }, null, 1))
  // the relay for gas-less fast trading (relay/server.js), with account 8 as the relayer and a test-mUSDC faucet
  const RELAY_PORT = Number(process.env.RELAY_PORT || 8546)
  const relayWallet = new E.Wallet('0xdbda1821b80551c9d65939329250298aa3472ba22feea921c0cf5d620ea67b97', new E.JsonRpcProvider('http://127.0.0.1:' + PORT, 421614, { staticNetwork: true, pollingInterval: 100 }))
  await send(accts[8].sendTransaction({ to: relayWallet.address, value: E.parseEther('100') }))
  await require('../relay/server').serve({ wallet: relayWallet, factory: await accounts.getAddress(), chainId: 421614, usdc: await usdc.getAddress(), faucet: true, port: RELAY_PORT })
  console.log('relay on http://127.0.0.1:' + RELAY_PORT + ' (relayer ' + relayWallet.address + ')')
  console.log('READY on http://127.0.0.1:' + PORT)
})().catch((e) => { console.error(e); process.exit(1) })
