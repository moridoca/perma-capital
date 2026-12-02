// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {PoolManager} from "@uniswap/v4-core/src/PoolManager.sol";

/// @title LocalPoolManager - Uniswap v4's PoolManager, unchanged, for the Remix VM demo
/// @notice Remix writes an artifact only for the file it compiles, not for imported files.
///         Compiling this file gives the demo a PoolManager to deploy. On a testnet use
///         Uniswap's own deployment instead (see scripts/perma/deploy_*.ts).
contract LocalPoolManager is PoolManager {
    constructor(address initialOwner) PoolManager(initialOwner) {}
}
