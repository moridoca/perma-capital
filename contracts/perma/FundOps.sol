// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "./FundToken.sol";
import "../pool/FundPool.sol";

interface IERC20Like {
    function balanceOf(address) external view returns (uint256);
    function approve(address spender, uint256 value) external returns (bool);
    function transfer(address to, uint256 value) external returns (bool);
    function transferFrom(address from, address to, uint256 value) external returns (bool);
}

// The fund's liquidity layout in its Uniswap v4 pool (SubFund shows the same values as public constants).
uint24 constant FUND_POOL_FEE = 3000;          // 0.30% per trade
int24 constant FUND_TICK_SPACING = 60;
uint256 constant FUND_SEED_LOW = 800_000;      // core range $0.80 ...
uint256 constant FUND_SEED_HIGH = 1_250_000;   // ... to $1.25, with 75% of the liquidity
uint256 constant FUND_SEED_CORE_BPS = 7500;
uint256 constant FUND_WIDE_LOW = 200_000;      // backstop $0.20 ...
uint256 constant FUND_WIDE_HIGH = 5_000_000;   // ... to $5.00
int24 constant FUND_ISSUE_WIDTH = 600;         // new tokens are offered over about 6% above the market

/// @title FundOps - pool steps a SubFund runs in its own context
/// @notice A SubFund runs these functions with DELEGATECALL: they execute as the
///         sub-fund (its address, its balances, its role as the pool's controller and
///         the token's minter). FundOps keeps no storage and reads none, so it cannot
///         touch the sub-fund's state; it only makes the external calls written here.
///         Called directly, every call fails: FundOps is neither minter nor controller.
/// @dev Split off so that SubFund and SubFundDeployer stay under the 24 KB size limit
///      (EIP-170). Created once by ComponentDeployer; every sub-fund it builds uses it.
contract FundOps {
    /// @notice Create the pool at `price` and put `cash` mUSDC and `tokens` new tokens in
    ///         it: 75% between $0.80 and $1.25, 25% from $0.20 to $5.00. What a range does
    ///         not take at this price comes back to the fund (the fund burns spare tokens).
    function openPool(FundPool pool, FundToken token, IERC20Like usdc, uint256 price, uint256 cash, uint256 tokens)
        external
    {
        token.mint(address(this), tokens);
        pool.createPool(FUND_POOL_FEE, FUND_TICK_SPACING, price);
        uint256 coreU = (cash * FUND_SEED_CORE_BPS) / 10_000;
        uint256 coreT = (tokens * FUND_SEED_CORE_BPS) / 10_000;
        usdc.approve(address(pool), cash);
        token.approve(address(pool), tokens);
        pool.seed(coreU, coreT, FUND_SEED_LOW, FUND_SEED_HIGH);
        pool.seed(cash - coreU, tokens - coreT, FUND_WIDE_LOW, FUND_WIDE_HIGH);
    }

    /// @notice Mint `tokens` approved new tokens and offer them in a range just above the market.
    function offer(FundPool pool, FundToken token, uint256 tokens) external returns (uint256 position) {
        token.mint(address(this), tokens);
        token.approve(address(pool), tokens);
        position = pool.issue(tokens, 0, FUND_ISSUE_WIDTH);
    }

    /// @notice Buy tokens in the pool with `cash` mUSDC (at least `minTokens`) and burn them.
    function buyback(FundPool pool, FundToken token, IERC20Like usdc, uint256 cash, uint256 minTokens)
        external
        returns (uint256 bought)
    {
        usdc.approve(address(pool), cash);
        bought = pool.buyback(cash, minTokens);
        token.burn(bought);
    }

    /// @notice Take every position of the fund out of the pool: issuance ranges are
    ///         harvested (mUSDC to the fund, unsold tokens back), liquidity ranges are
    ///         withdrawn. Returns what the liquidity ranges gave back. Liquidity of other
    ///         providers stays where it is.
    function drainPool(FundPool pool) external returns (uint256 cash, uint256 tokens) {
        uint256 n = pool.positionCount();
        for (uint256 i; i < n; i++) {
            (,, uint128 liq, bool issue, address owner) = pool.positions(i);
            if (liq == 0 || owner != address(0)) continue;
            if (issue) {
                pool.harvest(i);
            } else {
                (uint256 u, uint256 t) = pool.withdraw(i, liq);
                cash += u;
                tokens += t;
            }
        }
    }
}
