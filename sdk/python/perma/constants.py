"""Deployments the SDK knows. Amounts on-chain have 6 decimals (mUSDC and every fund token).

ARBITRUM_SEPOLIA below is the Uniswap v4 deployment (FundPool) with the audit #1 fixes, 3 Dec 2026
(scripts/perma/arbitrum-sepolia-deployment.json). The local chain works too (test/serve.js, test/chain.json)."""

ARBITRUM_SEPOLIA = {
    "name": "arbitrum-sepolia",
    "chain_id": 421614,
    "rpc_url": "https://sepolia-rollup.arbitrum.io/rpc",
    "umbrella": "0xA08C5db4fE3596E3E6f137Ef5922f81C22B84912",
    "usdc": "0xfE73526704Be07812131eeC152548b0F47e46841",
    "vaults": "0x5998Ffb5A45e167DadcA052f2523362677a57ec5",  # free ranges, any fee tier (3 Dec 2026)
    "trading_accounts": "0xE77dED7Dd196C3dd928cA97eA96eDB79449759fA",
    "deploy_block": 334582326,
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
