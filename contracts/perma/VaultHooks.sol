// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "./Vault.sol";

/// @title BaseVaultHook: every hook call does nothing; a hook overrides what it needs
/// @notice Like Uniswap v4's BaseHook. A hook contract can serve many vaults: the vault calling is
///         msg.sender, so state is kept per vault. The vault reads getHookPermissions() once, at
///         creation, and only makes the calls whose bits are set.
abstract contract BaseVaultHook is IVaultHooks {
    uint16 internal constant BEFORE_DEPOSIT = 1;
    uint16 internal constant AFTER_DEPOSIT = 2;
    uint16 internal constant BEFORE_REDEEM = 4;
    uint16 internal constant AFTER_REDEEM = 8;
    uint16 internal constant BEFORE_TRADE = 16;
    uint16 internal constant AFTER_TRADE = 32;
    uint16 internal constant BEFORE_ADD_LIQUIDITY = 64;
    uint16 internal constant AFTER_ADD_LIQUIDITY = 128;
    uint16 internal constant BEFORE_REMOVE_LIQUIDITY = 256;
    uint16 internal constant AFTER_REMOVE_LIQUIDITY = 512;

    function getHookPermissions() external view virtual returns (uint16);
    function beforeDeposit(address, uint256) external virtual {}
    function afterDeposit(address, uint256, uint256) external virtual {}
    function beforeRedeem(address, uint256) external virtual {}
    function afterRedeem(address, uint256, uint256) external virtual {}
    function beforeTrade(address, uint256, bool, uint256, uint256) external virtual {}
    function afterTrade(address, uint256, bool, uint256, uint256) external virtual {}
    function beforeAddLiquidity(address, uint256, uint256, uint256, uint256, uint256) external virtual {}
    function afterAddLiquidity(address, uint256, uint256, uint256, uint256) external virtual {}
    function beforeRemoveLiquidity(address, uint256, uint128) external virtual {}
    function afterRemoveLiquidity(address, uint256, uint256, uint256) external virtual {}
}

/// @title GuardedVaultHook: an example hook a vault leader can attach
/// @notice Three rules, set when the hook is deployed: each depositor can pay in at most
///         `maxPerDepositor` in total; the vault trades at most once every `tradeCooldown` seconds;
///         and the hook counts the vault's trades and liquidity changes for anyone to read.
contract GuardedVaultHook is BaseVaultHook {
    uint256 public immutable maxPerDepositor; // mUSDC, 0 = no limit
    uint256 public immutable tradeCooldown;   // seconds, 0 = none

    mapping(address => mapping(address => uint256)) public depositedBy; // vault => depositor => mUSDC paid in
    mapping(address => uint256) public lastTrade;                       // vault => time of its last trade
    mapping(address => uint256) public trades;                          // vault => number of trades
    mapping(address => uint256) public liquidityChanges;                // vault => adds and removes

    constructor(uint256 maxPerDepositor_, uint256 tradeCooldown_) {
        maxPerDepositor = maxPerDepositor_;
        tradeCooldown = tradeCooldown_;
    }

    function getHookPermissions() external pure override returns (uint16) {
        return BEFORE_DEPOSIT | BEFORE_TRADE | AFTER_ADD_LIQUIDITY | AFTER_REMOVE_LIQUIDITY;
    }

    function beforeDeposit(address sender, uint256 usdcAmount) external override {
        uint256 total = depositedBy[msg.sender][sender] + usdcAmount;
        require(maxPerDepositor == 0 || total <= maxPerDepositor, "Hook: above the limit per depositor");
        depositedBy[msg.sender][sender] = total;
    }

    function beforeTrade(address, uint256, bool, uint256, uint256) external override {
        require(lastTrade[msg.sender] == 0 || block.timestamp >= lastTrade[msg.sender] + tradeCooldown, "Hook: trade cooldown");
        lastTrade[msg.sender] = block.timestamp;
        trades[msg.sender] += 1;
    }

    function afterAddLiquidity(address, uint256, uint256, uint256, uint256) external override {
        liquidityChanges[msg.sender] += 1;
    }

    function afterRemoveLiquidity(address, uint256, uint256, uint256) external override {
        liquidityChanges[msg.sender] += 1;
    }
}

/// @title RefusingVaultHook: asks for every call and refuses all of them
/// @notice For the tests: it shows that a hook can stop deposits, trades and liquidity changes, but
///         not withdrawals; the vault only tells a hook about a withdrawal and ignores its answer.
contract RefusingVaultHook is BaseVaultHook {
    function getHookPermissions() external pure override returns (uint16) {
        return 1023;
    }

    function beforeDeposit(address, uint256) external pure override {
        revert("Hook: refused");
    }

    function beforeRedeem(address, uint256) external pure override {
        revert("Hook: refused");
    }

    function afterRedeem(address, uint256, uint256) external pure override {
        revert("Hook: refused");
    }

    function beforeTrade(address, uint256, bool, uint256, uint256) external pure override {
        revert("Hook: refused");
    }
}
