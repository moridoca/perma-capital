"""Deployments the SDK knows. Amounts on-chain have 6 decimals (mUSDC and every fund token).

ARBITRUM_SEPOLIA below is the Uniswap v4 deployment (FundPool) with the audit #1 fixes, 3 Dec 2026
(scripts/perma/arbitrum-sepolia-deployment.json). The local chain works too (test/serve.js, test/chain.json)."""

ARBITRUM_SEPOLIA = {
    "name": "arbitrum-sepolia",
    "chain_id": 421614,
    "rpc_url": "https://sepolia-rollup.arbitrum.io/rpc",
    "umbrella": "0xA08C5db4fE3596E3E6f137Ef5922f81C22B84912",
    "usdc": "0xfE73526704Be07812131eeC152548b0F47e46841",
    "vaults": "0x97aA64650467703aF2b906F2267a298c15Ecc499",
    "trading_accounts": "0xE77dED7Dd196C3dd928cA97eA96eDB79449759fA",
    "deploy_block": 334582326,
    # Arbitrum charges the base fee only; the cap just has to stay above it.
    "max_fee_gwei": 0.2,
    "priority_fee_gwei": 0,
    "log_chunk": 50000,
}

DECIMALS = 6
ONE = 10**DECIMALS
MAX_UINT = 2**256 - 1
