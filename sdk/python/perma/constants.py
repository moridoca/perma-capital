"""Deployments the SDK knows. Amounts on-chain have 6 decimals (mUSDC and every fund token).

ARBITRUM_SEPOLIA below is the deployment of 6 Dec 2026, evening (no dividends, management fee without end date)
(scripts/perma/arbitrum-sepolia-deployment.json). The local chain works too (test/serve.js, test/chain.json)."""

ARBITRUM_SEPOLIA = {
    "name": "arbitrum-sepolia",
    "chain_id": 421614,
    "rpc_url": "https://sepolia-rollup.arbitrum.io/rpc",
    "umbrella": "0x9Eea2cDb0421E8b2a50f5FB2e146EcB65f2e1804",
    "usdc": "0xfE73526704Be07812131eeC152548b0F47e46841",
    "vaults": "0x0dEDEeeC3762f72c749226e0D5615DF8bc2Ba50d",  # free ranges, any fee tier (6 Dec 2026, same vault implementation)
    # TradingAccountFactory with EIP-712 signatures (6 Dec 2026, for these funds) and its relay: the HTTP API for gas-less API keys
    "trading_accounts": "0x1e4E28dEcF8DeE61f47bA1c8D9b7116ba863E962",
    "relay": "https://perma-relay.vercel.app",
    "deploy_block": 335591858,
    # Uniswap's own v4 periphery on Arbitrum Sepolia (scripts/perma/uniswap-v4-deployments.json)
    "uniswap": {"positionManager": "0xAc631556d3d4019C95769033B5E719dD77124BAc", "universalRouter": "0xefd1d4bd4cf1e86da286bb4cb1b8bced9c10ba47",
                "permit2": "0x000000000022D473030F116dDEE9F6B43aC78BA3", "stateView": "0x9d467fa9062b6e9b1a46e26007ad82db116c67cb"},
    # Arbitrum charges the base fee only; the cap just has to stay above it.
    "max_fee_gwei": 0.2,
    "priority_fee_gwei": 0,
    "log_chunk": 50000,
}

DECIMALS = 6
ONE = 10**DECIMALS
MAX_UINT = 2**256 - 1
