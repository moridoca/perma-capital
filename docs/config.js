// Deployments the dashboard can read from. Choose one with ?net=arbitrum (default),
// ?net=sepolia or ?net=local (test/serve.js); the chip next to the logo switches. Deployment records:
// scripts/perma/sepolia-deployment.json and scripts/perma/arbitrum-sepolia-deployment.json.
window.PERMA_NETWORKS = {
  // The local Hardhat chain of test/serve.js (npm run serve in test/), with Uniswap v4's PoolManager.
  // Its addresses are the same on every start (Hardhat's default accounts, fixed deploy order).
  local: {
    network: 'Local Hardhat chain',
    short: 'Local',
    chainId: 421614,
    rpcUrls: ['http://127.0.0.1:8545'],
    explorer: 'http://127.0.0.1:8545',
    umbrella: '0xDc64a140Aa3E981100a9becA4E685f962f0cF6C9',
    usdc: '0x5FbDB2315678afecb367f032d93F642f64180aa3',
    deployBlock: 0,
    logChunk: 5000,
    batch: 10,
    pollMs: 1000,
    receiptMs: 200,
    fees: { priorityGwei: '0', maxGwei: '3' },
    tradingAccounts: '0xa513E6E4b8f2a923D98304ec87F64353C4D5C853',
    vaults: '0x8A791620dd6260079BF849Dc5567aDC3F2FdC318',
    // ReportRegistry: off-chain financials anchored by hash (contracts/perma/ReportRegistry.sol)
    reports: '0x322813Fd9A801c5507c9de605d63CEA4f2CE6c44',
    tkGas: '0.05',
    addChain: null
  },
  sepolia: {
    network: 'Sepolia testnet',
    short: 'Sepolia',
    chainId: 11155111,
    // Public read-only endpoints, tried in this order. No API key, no wallet needed for reading.
    rpcUrls: [
      'https://ethereum-sepolia-rpc.publicnode.com',
      'https://sepolia.gateway.tenderly.co',
      'https://1rpc.io/sepolia'
    ],
    explorer: 'https://sepolia.etherscan.io',
    umbrella: '0x15690c82c8aabda3F5689157ebF637A4F5c8e672',
    usdc: '0x232dA8232534064007557E29A9186240c567B64D',
    // Block shortly before the first sub-fund was created; event history is read from here.
    deployBlock: 12182250,
    logChunk: 9000,
    // Calls per HTTP request. One public endpoint rejects batches of 40, all accept 10.
    batch: 10,
    pollMs: 6000,
    // Fees suggested to the wallet. Sepolia's base fee is close to zero, so the tip is the
    // whole price; MetaMask's default tip of 1.5 gwei is 30 times this.
    fees: { priorityGwei: '0.05', maxGwei: '0.1' },
    // Fast trading: TradingAccountFactory (empty = not deployed here yet) and the gas
    // sent to each new session key.
    // TradingAccountFactory, deployed 22 Nov 2026 (block 12,185,219).
    tradingAccounts: '0x8Da83E34460378F94f158C38697c7C93B75E51D4',
    // Vaults: VaultFactory (empty = not deployed here yet).
    vaults: '',
    // A trade costs well under 0.00003 ETH at these fees, so 0.0005 lasts a demo.
    tkGas: '0.0005',
    tkLow: '0.00005',
    addChain: null
  },
  arbitrum: {
    network: 'Arbitrum Sepolia testnet',
    short: 'Arbitrum Sepolia',
    chainId: 421614,
    // Blocks every ~0.3 s. All three accept getLogs over 50,000 blocks (checked 21 Nov 2026).
    rpcUrls: [
      'https://arbitrum-sepolia-rpc.publicnode.com',
      'https://sepolia-rollup.arbitrum.io/rpc',
      'https://arbitrum-sepolia.gateway.tenderly.co'
    ],
    explorer: 'https://sepolia.arbiscan.io',
    // Uniswap v4 version (PR #11) with the audit #1 fixes, deployed 3 Dec 2026 with deploy_arbitrum_sepolia.ts.
    // Record: scripts/perma/arbitrum-sepolia-deployment.json
    umbrella: '0xA08C5db4fE3596E3E6f137Ef5922f81C22B84912',
    usdc: '0xfE73526704Be07812131eeC152548b0F47e46841',
    deployBlock: 334582326,
    logChunk: 50000,
    batch: 10,
    pollMs: 2000,
    receiptMs: 250,
    // Arbitrum ignores the tip and charges only the base fee (0.02 gwei on 21 Nov 2026).
    // The cap only has to stay above it; a lower cap means less gas has to sit in the trading key.
    fees: { priorityGwei: '0', maxGwei: '0.2' },
    tradingAccounts: '0xE77dED7Dd196C3dd928cA97eA96eDB79449759fA',
    // VaultFactory; deposits lock for 120 seconds here.
    // Configurable vaults (VaultConfig + hooks, EIP-1167 clones), deployed 3 Dec 2026 with docs/deploy-vaults.html.
    // The earlier factory 0x97aA64650467703aF2b906F2267a298c15Ecc499 (fixed terms) stays on chain with its vaults.
    vaults: '0xD6B65D90e4Cda79C9dEa8e0B76227AD0A430f181',
    vaultsBlock: 334764545, // the factory's deploy block: vault events are read from here
    // ReportRegistry: off-chain financials anchored by hash
    reports: '0x3a26278e43dE52C124Ad4a15B991054a1C9Bb3f1',
    tkGas: '0.002',
    // Lets MetaMask add the network if it does not know it yet.
    addChain: {
      chainName: 'Arbitrum Sepolia',
      nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
      rpcUrls: ['https://sepolia-rollup.arbitrum.io/rpc'],
      blockExplorerUrls: ['https://sepolia.arbiscan.io']
    }
  }
}
;(function () {
  var key = new URLSearchParams(location.search).get('net')
  // ?net=local reads test/serve.js.
  if (!window.PERMA_NETWORKS[key]) key = 'arbitrum'
  window.PERMA_CONFIG = Object.assign({ key: key }, window.PERMA_NETWORKS[key])
})()
