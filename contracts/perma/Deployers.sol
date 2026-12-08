// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "./SubFund.sol";

// Why these two helpers exist:
// A contract that creates another contract carries the full bytecode of the
// created contract inside its own. One factory creating token + pool contract +
// vesting + sub-fund would be about 50 KB, far above the 24 KB limit per
// contract (EIP-170). Splitting creation across two small deployers keeps
// every contract deployable on a real network, not just in the Remix VM.

/// @dev Creates the GPVesting contract of a sub-fund. Split off so that ComponentDeployer stays
///      under the size limit. Created by ComponentDeployer's constructor, so it needs no
///      deployment step of its own.
contract VestingDeployer {
    function deploy(address token, address fund, uint256 yearSeconds) external returns (address) {
        return address(new GPVesting(token, fund, yearSeconds));
    }
}

/// @dev Creates the fund's FundPool (its liquidity in the Uniswap v4 pool). The sub-fund
///      is both controller and vault: fees and issuance proceeds come back to it.
contract PoolDeployer {
    function deploy(address manager, address token, address usdc, address fund) external returns (address) {
        return address(new FundPool(IPoolManager(manager), token, usdc, fund, fund));
    }
}

/// @title ComponentDeployer - creates token, pool contract and vesting for a sub-fund
/// @notice Called by a SubFund from its own constructor, so msg.sender
///         is the sub-fund and becomes the only minter of the new token.
contract ComponentDeployer {
    VestingDeployer public immutable vestings = new VestingDeployer();
    PoolDeployer public immutable pools = new PoolDeployer();
    /// @notice The pool steps every sub-fund built here runs in its own context (see FundOps).
    FundOps public immutable ops = new FundOps();

    function deploy(string calldata name, string calldata symbol, address usdc, uint256 yearSeconds, address manager)
        external
        returns (address token, address pool, address vesting)
    {
        token = address(new FundToken(name, symbol, msg.sender));
        pool = pools.deploy(manager, token, usdc, msg.sender);
        vesting = vestings.deploy(token, msg.sender, yearSeconds);
    }
}

/// @title SubFundDeployer - creates the SubFund contract itself
contract SubFundDeployer {
    address public immutable components;
    address public immutable manager; // the Uniswap v4 PoolManager of this chain

    constructor(address components_, address manager_) {
        components = components_;
        manager = manager_;
    }

    function deploy(
        string calldata name,
        string calldata symbol,
        address usdc,
        address gp,
        uint256 yearSeconds,
        uint256 votingSeconds
    ) external returns (address) {
        return address(new SubFund(name, symbol, usdc, gp, yearSeconds, votingSeconds, components, manager));
    }
}
