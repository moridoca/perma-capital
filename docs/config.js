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
    // relay/server.js, started by test/serve.js: gas-less enable, signed orders, a test-mUSDC faucet
    relay: 'http://127.0.0.1:8546',
    vaults: '0x0B306BF915C4d645ff596e518fAf3F9669b97016',
    // Uniswap's v4 periphery, deployed by test/serve.js next to the PoolManager (on public chains: Uniswap's own).
    uniswap: { positionManager: '0x8A791620dd6260079BF849Dc5567aDC3F2FdC318', universalRouter: '0xA51c1fc2f0D1a1b8494Ed1FE312d7C3a78Ed91C0', permit2: '0x2279B7A0a67DB372996a5FaB50D91eAA73d2eBe6', stateView: '0xB7f8BC63BbcaD18155201308C8f3540b07f84F5e', quoter: '0x610178dA211FEF7D417bC0e6FeD39F05609AD788', app: null },
    // ReportRegistry: off-chain financials anchored by hash (contracts/perma/ReportRegistry.sol)
    reports: '0x67d269191c92Caf3cD7723F116c85e6E9bf55933',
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
    // Current contracts (settings by holder vote, moves to a new version), deployed 7 Dec 2026 with docs/deploy-funds.html;
    // mUSDC and the report registry are those of 3 Dec 2026. Record: scripts/perma/arbitrum-sepolia-deployment.json.
    // Earlier funds stay on chain: umbrella 0x36d96A1830D3d68D6d58A34c5b64Ded518bb0fAc (6 Dec evening, add-ons), 0x9Eea2cDb0421E8b2a50f5FB2e146EcB65f2e1804 (6 Dec, without add-ons), 0x9Bd6afF5B8C87EFE17A732A373cDE0535d4ab2C8 (6 Dec, with dividends) and
    // 0xA08C5db4fE3596E3E6f137Ef5922f81C22B84912 (3 Dec, fee capped at 10 tranches).
    umbrella: '0xfA434652c53e115B264Df3BF73485E085532AF99',
    usdc: '0xfE73526704Be07812131eeC152548b0F47e46841',
    deployBlock: 335859115,
    logChunk: 50000,
    batch: 10,
    pollMs: 2000,
    receiptMs: 250,
    // Arbitrum ignores the tip and charges only the base fee (0.02 gwei on 21 Nov 2026).
    // The cap only has to stay above it; a lower cap means less gas has to sit in the trading key.
    fees: { priorityGwei: '0', maxGwei: '0.2' },
    // TradingAccountFactory with EIP-712 signatures, tied to the current umbrella (deploy-funds.html); factories of the
    // earlier funds: 0x8C7b02E7F7d9F9540eD90aBa70B5cDFd65729FF5, 0x1e4E28dEcF8DeE61f47bA1c8D9b7116ba863E962, 0xE788831Bd1062Ef8318D06Eb0189Bb51d71A3824, 0x452671B65FE835fdbD748C27B7Ee86C263Fe78E5
    tradingAccounts: '0x7ecd6910678aE079466f95d406a994BBA4b8A89b',
    tkBlock: 335859258,
    // Relay for gas-less fast trading: relay/api/relay.js on Vercel (project perma-relay), which pays the gas from its own wallet.
    // Empty = none, the trading key then sends its own transactions and needs a little ETH.
    relay: 'https://perma-relay.vercel.app',
    // VaultFactory; deposits lock for 120 seconds here.
    // Vaults on Uniswap's periphery (positions as NFTs in the PositionManager, trades through the Universal Router),
    // configurable (VaultConfig + hooks), EIP-1167 clones, free ranges (NAV as reference), any fee tier / pool policy;
    // deployed 3 Dec 2026 with docs/deploy-vaults.html. Earlier factories stay on chain with their vaults:
    // 0x6299c44FC473720012e3281FfDC8C5B6B5642793 (Uniswap periphery, fixed band), 0xD6B65D90e4Cda79C9dEa8e0B76227AD0A430f181
    // (configurable, FundPool positions) and 0x97aA64650467703aF2b906F2267a298c15Ecc499 (fixed terms).
    // VaultFactory for the current funds, with its own vault implementation (no dividend collection); earlier factories:
    // 0xc296edF6eD836C9D76Df9d51BdA6449Ddef5775a (6 Dec evening), 0x0dEDEeeC3762f72c749226e0D5615DF8bc2Ba50d (6 Dec, before add-ons), 0x12fA79d4eabB60D1AD16eef98C4ed1C19bdFa873 (6 Dec), 0x5998Ffb5A45e167DadcA052f2523362677a57ec5 (3 Dec)
    vaults: '0x82FDF7c8b33F5Bb66e828975e6C45786a2546E48',
    vaultsBlock: 335859321, // the factory's deploy block: vault events are read from here
    // Uniswap's own v4 deployment on Arbitrum Sepolia (scripts/perma/uniswap-v4-deployments.json, checked on-chain).
    uniswap: { positionManager: '0xAc631556d3d4019C95769033B5E719dD77124BAc', universalRouter: '0xefd1d4bd4cf1e86da286bb4cb1b8bced9c10ba47', permit2: '0x000000000022D473030F116dDEE9F6B43aC78BA3', stateView: '0x9d467fa9062b6e9b1a46e26007ad82db116c67cb', quoter: '0x421A00F1d80D41a8904Ba6079A92A848696f331E', app: null },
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
