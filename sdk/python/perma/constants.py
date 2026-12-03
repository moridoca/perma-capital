"""Deployments the SDK knows. Amounts on-chain have 6 decimals (mUSDC and every fund token)."""

ARBITRUM_SEPOLIA = {
    "name": "arbitrum-sepolia",
    "chain_id": 421614,
    "rpc_url": "https://sepolia-rollup.arbitrum.io/rpc",
    # ladder-as-pool contracts with the audit fixes, deployed 3 Dec 2026
    "umbrella": "0xba7af44966831cebc39317776d575228957d6fd8",
    "usdc": "0x3AF9887aF2331958bE8513d145cffDA6dE942Cb6",
    "vaults": "0x28392b632373dad181fc87e85790a7c327525224",
    "trading_accounts": "0x99e44ecd432b3b56c0208b00d72477625322eb5c",
    "deploy_block": 334568202,
    # Arbitrum charges the base fee only; the cap just has to stay above it.
    "max_fee_gwei": 0.2,
    "priority_fee_gwei": 0,
    "log_chunk": 50000,
}

DECIMALS = 6
ONE = 10**DECIMALS
MAX_UINT = 2**256 - 1
NO_ORDER = MAX_UINT  # what limitBuy / limitSell return as id when nothing is left to rest
