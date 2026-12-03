// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {PoolIdLibrary} from "@uniswap/v4-core/src/types/PoolId.sol";
import {Currency} from "@uniswap/v4-core/src/types/Currency.sol";
import {IHooks} from "@uniswap/v4-core/src/interfaces/IHooks.sol";
import {IPoolManager} from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";
import {StateLibrary} from "@uniswap/v4-core/src/libraries/StateLibrary.sol";
import {TickMath} from "@uniswap/v4-core/src/libraries/TickMath.sol";
import {FullMath} from "@uniswap/v4-core/src/libraries/FullMath.sol";
import {SqrtPriceMath} from "@uniswap/v4-core/src/libraries/SqrtPriceMath.sol";
import {LiquidityAmounts} from "@uniswap/v4-periphery/src/libraries/LiquidityAmounts.sol";

/// @dev The sub-fund's FundPool: here only to read which Uniswap v4 pool it is.
interface IFundPoolKey {
    function key() external view returns (address currency0, address currency1, uint24 fee, int24 tickSpacing, address hooks);
    function tokenIs0() external view returns (bool);
    function manager() external view returns (address);
}

/// @dev Uniswap v4 periphery, as deployed by Uniswap (v4-periphery 1.0.x, Universal Router 2.x, Permit2).
interface IPositionManagerV4 {
    function modifyLiquidities(bytes calldata unlockData, uint256 deadline) external payable;
    function nextTokenId() external view returns (uint256);
    function getPoolAndPositionInfo(uint256 tokenId) external view returns (PoolKey memory poolKey, uint256 info);
    function getPositionLiquidity(uint256 tokenId) external view returns (uint128);
}

interface IUniversalRouterV4 {
    function execute(bytes calldata commands, bytes[] calldata inputs, uint256 deadline) external payable;
}

interface IPermit2Allowance {
    function approve(address token, address spender, uint160 amount, uint48 expiration) external;
}

interface IERC20ForUni {
    function balanceOf(address) external view returns (uint256);
    function approve(address spender, uint256 value) external returns (bool);
}

/// @title VaultUniswap: how a vault works with Uniswap's own v4 contracts
/// @notice An external library (the vault delegates to it, so every call below is made as the vault):
///         liquidity positions are Uniswap v4 position NFTs held by the vault in Uniswap's
///         PositionManager (mint, increase, decrease, collect with a zero decrease, burn), and trades go
///         through Uniswap's Universal Router (command V4_SWAP, SWAP_EXACT_IN_SINGLE). Tokens reach both
///         through Permit2, with an allowance for exactly the amount and only for this block.
library VaultUniswap {
    using PoolIdLibrary for PoolKey;

    // PositionManager / V4Router actions (v4-periphery Actions.sol) and the router's V4_SWAP command.
    uint8 private constant INCREASE_LIQUIDITY = 0x00;
    uint8 private constant DECREASE_LIQUIDITY = 0x01;
    uint8 private constant MINT_POSITION = 0x02;
    uint8 private constant BURN_POSITION = 0x03;
    uint8 private constant SWAP_EXACT_IN_SINGLE = 0x06;
    uint8 private constant SETTLE_ALL = 0x0c;
    uint8 private constant SETTLE_PAIR = 0x0d;
    uint8 private constant TAKE_ALL = 0x0f;
    uint8 private constant TAKE_PAIR = 0x11;
    uint8 private constant CLOSE_CURRENCY = 0x12;
    bytes1 private constant V4_SWAP = 0x10;

    struct ExactInputSingleParams {
        PoolKey poolKey;
        bool zeroForOne;
        uint128 amountIn;
        uint128 amountOutMinimum;
        bytes hookData;
    }

    struct MintArgs {
        address fundPool;
        address posm;
        address permit2;
        uint256 pool;      // 0 = the fund's own pool; else fee | tickSpacing << 24 | hooks << 48 (same pair)
        uint256 usdcMax;
        uint256 tokensMax;
        uint256 priceLow;  // 0 with priceHigh = type(uint256).max: full range
        uint256 priceHigh;
    }

    struct Pool {
        PoolKey key;
        IPoolManager manager;
        bool tokenIs0;
        address usdc;
        address token;
    }

    function _pool(address fundPool) private view returns (Pool memory p) {
        (address c0, address c1, uint24 fee, int24 sp, address h) = IFundPoolKey(fundPool).key();
        p.key = PoolKey(Currency.wrap(c0), Currency.wrap(c1), fee, sp, IHooks(h));
        p.manager = IPoolManager(IFundPoolKey(fundPool).manager());
        p.tokenIs0 = IFundPoolKey(fundPool).tokenIs0();
        (p.token, p.usdc) = p.tokenIs0 ? (c0, c1) : (c1, c0);
    }

    /// @dev Another v4 pool of the same pair: same currencies, the given fee, tick spacing and hooks.
    function _withSpec(Pool memory p, uint256 spec) private pure returns (Pool memory) {
        if (spec != 0) {
            p.key.fee = uint24(spec);
            p.key.tickSpacing = int24(uint24(spec >> 24));
            p.key.hooks = IHooks(address(uint160(spec >> 48)));
        }
        return p;
    }

    /// @dev The pool a position NFT is in, as the PositionManager recorded it, with the fund's currencies.
    function _poolOf(address fundPool, address posm, uint256 tokenId) private view returns (Pool memory p) {
        p = _pool(fundPool);
        (PoolKey memory k,) = IPositionManagerV4(posm).getPoolAndPositionInfo(tokenId);
        require(Currency.unwrap(k.currency0) == Currency.unwrap(p.key.currency0) && Currency.unwrap(k.currency1) == Currency.unwrap(p.key.currency1), "Vault: other pair");
        p.key = k;
    }

    function _sqrtPrice(Pool memory p) private view returns (uint160 s) {
        (s,,,) = StateLibrary.getSlot0(p.manager, p.key.toId());
    }

    // Prices in mUSDC per token with 6 decimals, as everywhere in PERMA (both tokens have 6 decimals).
    function _sqrtOf(Pool memory p, uint256 priceUsdc) private pure returns (uint160) {
        uint256 ratioX192 = FullMath.mulDiv(p.tokenIs0 ? priceUsdc : 1e6, 1 << 192, p.tokenIs0 ? 1e6 : priceUsdc);
        uint256 z = (ratioX192 + 1) / 2;
        uint256 y = ratioX192;
        while (z < y) {
            y = z;
            z = (ratioX192 / z + z) / 2;
        }
        return uint160(y);
    }

    function _priceOf(Pool memory p, uint160 s) private pure returns (uint256) {
        if (p.tokenIs0) return FullMath.mulDiv(FullMath.mulDiv(s, s, 1 << 96), 1e6, 1 << 96);
        return FullMath.mulDiv(FullMath.mulDiv(1e6, 1 << 96, s), 1 << 96, s);
    }

    /// @notice The pool's price in mUSDC per token.
    function price(address fundPool) external view returns (uint256) {
        Pool memory p = _pool(fundPool);
        return _priceOf(p, _sqrtPrice(p));
    }

    /// @dev Prices to ticks the way PERMA's FundPool does it: each to its tick, the lower one rounded down
    ///      and the upper one up to the tick spacing.
    function _ticks(Pool memory p, uint256 priceLow, uint256 priceHigh) private pure returns (int24 lo, int24 hi) {
        int24 sp = p.key.tickSpacing;
        if (priceLow == 0 && priceHigh == type(uint256).max) return (TickMath.minUsableTick(sp), TickMath.maxUsableTick(sp)); // full range
        require(priceLow > 0 && priceHigh > priceLow, "Vault: bad range");
        int24 a = TickMath.getTickAtSqrtPrice(_sqrtOf(p, priceLow));
        int24 b = TickMath.getTickAtSqrtPrice(_sqrtOf(p, priceHigh));
        (int24 x, int24 y) = a < b ? (a, b) : (b, a);
        lo = x / sp * sp;
        if (x < 0 && x % sp != 0) lo -= sp;
        hi = y / sp * sp;
        if (y > 0 && y % sp != 0) hi += sp;
        require(lo >= TickMath.minUsableTick(sp) && hi <= TickMath.maxUsableTick(sp) && lo < hi, "Vault: bad range");
    }

    function _ticksOf(address posm, uint256 tokenId) private view returns (int24 lo, int24 hi) {
        (, uint256 info) = IPositionManagerV4(posm).getPoolAndPositionInfo(tokenId);
        lo = int24(uint24(info >> 8));
        hi = int24(uint24(info >> 32));
    }

    function _liquidity(Pool memory p, int24 lo, int24 hi, uint256 usdcAmt, uint256 tokenAmt) private view returns (uint128 liq, uint256 a0, uint256 a1) {
        (a0, a1) = p.tokenIs0 ? (tokenAmt, usdcAmt) : (usdcAmt, tokenAmt);
        liq = LiquidityAmounts.getLiquidityForAmounts(_sqrtPrice(p), TickMath.getSqrtPriceAtTick(lo), TickMath.getSqrtPriceAtTick(hi), a0, a1);
        liq = liq - liq / 10_000; // a hair under, so the pool's rounding up never asks for more than the maximum
        require(liq > 0, "Vault: zero liquidity");
    }

    /// @dev Runs PositionManager actions as the vault. `in0`/`in1`: the most it may take of each currency
    ///      (through Permit2, for this block only). Returns what went in and what came out, as mUSDC and tokens.
    function _posm(Pool memory p, address posm, address permit2, uint256 in0, uint256 in1, bytes memory actions, bytes[] memory params)
        private
        returns (uint256 uIn, uint256 tIn, uint256 uOut, uint256 tOut)
    {
        uint256[2] memory b = [IERC20ForUni(p.usdc).balanceOf(address(this)), IERC20ForUni(p.token).balanceOf(address(this))];
        if (permit2 != address(0)) _allowPair(p, permit2, posm, in0, in1);
        IPositionManagerV4(posm).modifyLiquidities(abi.encode(actions, params), block.timestamp);
        if (permit2 != address(0)) _allowPair(p, permit2, posm, 0, 0);
        (uIn, uOut) = _diff(b[0], IERC20ForUni(p.usdc).balanceOf(address(this)));
        (tIn, tOut) = _diff(b[1], IERC20ForUni(p.token).balanceOf(address(this)));
    }

    function _diff(uint256 before, uint256 afterwards) private pure returns (uint256 spent, uint256 got) {
        return afterwards < before ? (before - afterwards, uint256(0)) : (uint256(0), afterwards - before);
    }

    function _allowPair(Pool memory p, address permit2, address spender, uint256 in0, uint256 in1) private {
        _allow(permit2, Currency.unwrap(p.key.currency0), spender, in0);
        _allow(permit2, Currency.unwrap(p.key.currency1), spender, in1);
    }

    function _allow(address permit2, address token, address spender, uint256 amount) private {
        IERC20ForUni(token).approve(permit2, amount);
        IPermit2Allowance(permit2).approve(token, spender, uint160(amount), uint48(block.timestamp));
    }

    /// @notice Mint a new position NFT, owned by the vault, between two prices (or over the full range), in the
    ///         fund's own pool or in another v4 pool of the same pair. The pool must already exist.
    function mint(MintArgs memory a) external returns (uint256 tokenId, uint256 uIn, uint256 tIn) {
        Pool memory p = _withSpec(_pool(a.fundPool), a.pool);
        require(_sqrtPrice(p) != 0, "Vault: pool not created");
        tokenId = IPositionManagerV4(a.posm).nextTokenId();
        (bytes[] memory params, uint256 a0, uint256 a1) = _mintParams(p, a.usdcMax, a.tokensMax, a.priceLow, a.priceHigh);
        (uIn, tIn,,) = _posm(p, a.posm, a.permit2, a0, a1, abi.encodePacked(MINT_POSITION, SETTLE_PAIR), params);
    }

    function _mintParams(Pool memory p, uint256 usdcMax, uint256 tokensMax, uint256 priceLow, uint256 priceHigh)
        private
        view
        returns (bytes[] memory params, uint256 a0, uint256 a1)
    {
        (int24 lo, int24 hi) = _ticks(p, priceLow, priceHigh);
        uint128 liq;
        (liq, a0, a1) = _liquidity(p, lo, hi, usdcMax, tokensMax);
        params = new bytes[](2);
        params[0] = abi.encode(p.key, lo, hi, uint256(liq), uint128(a0), uint128(a1), address(this), bytes(""));
        params[1] = abi.encode(p.key.currency0, p.key.currency1);
    }

    /// @notice Add to an existing position on its own ticks. Fees it has earned are taken along.
    function increase(address fundPool, address posm, address permit2, uint256 tokenId, uint256 usdcMax, uint256 tokensMax)
        external
        returns (uint256 uIn, uint256 tIn)
    {
        Pool memory p = _poolOf(fundPool, posm, tokenId);
        (bytes[] memory params, uint256 a0, uint256 a1) = _increaseParams(p, posm, tokenId, usdcMax, tokensMax);
        (uIn, tIn,,) = _posm(p, posm, permit2, a0, a1, abi.encodePacked(INCREASE_LIQUIDITY, CLOSE_CURRENCY, CLOSE_CURRENCY), params);
    }

    function _increaseParams(Pool memory p, address posm, uint256 tokenId, uint256 usdcMax, uint256 tokensMax)
        private
        view
        returns (bytes[] memory params, uint256 a0, uint256 a1)
    {
        (int24 lo, int24 hi) = _ticksOf(posm, tokenId);
        uint128 liq;
        (liq, a0, a1) = _liquidity(p, lo, hi, usdcMax, tokensMax);
        params = new bytes[](3);
        params[0] = abi.encode(tokenId, uint256(liq), uint128(a0), uint128(a1), bytes(""));
        params[1] = abi.encode(p.key.currency0);
        params[2] = abi.encode(p.key.currency1);
    }

    /// @notice Take `liquidity` out of a position (0 = only collect its fees), or burn it with everything
    ///         left. What comes out, fees included, goes to the vault.
    function decrease(address fundPool, address posm, uint256 tokenId, uint128 liquidity, bool burn) external returns (uint256 uOut, uint256 tOut) {
        Pool memory p = _poolOf(fundPool, posm, tokenId);
        bytes[] memory params = new bytes[](2);
        params[0] = burn ? abi.encode(tokenId, uint128(0), uint128(0), bytes("")) : abi.encode(tokenId, uint256(liquidity), uint128(0), uint128(0), bytes(""));
        params[1] = abi.encode(p.key.currency0, p.key.currency1, address(this));
        (,, uOut, tOut) = _posm(p, posm, address(0), 0, 0, abi.encodePacked(burn ? BURN_POSITION : DECREASE_LIQUIDITY, TAKE_PAIR), params);
    }

    /// @notice A position as the vault reports it: its prices, liquidity, and the mUSDC and tokens it holds now.
    function position(address fundPool, address posm, uint256 tokenId)
        external
        view
        returns (uint256 priceLow, uint256 priceHigh, uint128 liq, uint256 usdcAmt, uint256 tokenAmt)
    {
        Pool memory p = _poolOf(fundPool, posm, tokenId);
        (int24 lo, int24 hi) = _ticksOf(posm, tokenId);
        liq = IPositionManagerV4(posm).getPositionLiquidity(tokenId);
        (usdcAmt, tokenAmt) = _amounts(p, lo, hi, liq);
        (priceLow, priceHigh) = _prices(p, lo, hi);
    }

    function _amounts(Pool memory p, int24 lo, int24 hi, uint128 liq) private view returns (uint256 usdcAmt, uint256 tokenAmt) {
        uint160 s = _sqrtPrice(p);
        uint160 sa = TickMath.getSqrtPriceAtTick(lo);
        uint160 sb = TickMath.getSqrtPriceAtTick(hi);
        uint256 a0;
        uint256 a1;
        if (s <= sa) a0 = SqrtPriceMath.getAmount0Delta(sa, sb, liq, false);
        else if (s >= sb) a1 = SqrtPriceMath.getAmount1Delta(sa, sb, liq, false);
        else {
            a0 = SqrtPriceMath.getAmount0Delta(s, sb, liq, false);
            a1 = SqrtPriceMath.getAmount1Delta(sa, s, liq, false);
        }
        (usdcAmt, tokenAmt) = p.tokenIs0 ? (a1, a0) : (a0, a1);
    }

    function _prices(Pool memory p, int24 lo, int24 hi) private pure returns (uint256, uint256) {
        uint256 x = _priceOf(p, TickMath.getSqrtPriceAtTick(lo));
        uint256 y = _priceOf(p, TickMath.getSqrtPriceAtTick(hi));
        return x < y ? (x, y) : (y, x);
    }

    /// @notice Swap an exact amount through the Universal Router: mUSDC for tokens (buying) or back.
    ///         The router has no price limit; the vault checks the pool's price afterwards.
    function swap(address fundPool, address router, address permit2, bool buying, uint256 amountIn, uint256 minOut)
        external
        returns (uint256 amountOut, uint256 amountUsed)
    {
        Pool memory p = _pool(fundPool);
        bool zeroForOne = buying != p.tokenIs0; // mUSDC is currency0 exactly when the token is not
        (Currency cin, Currency cout) = zeroForOne ? (p.key.currency0, p.key.currency1) : (p.key.currency1, p.key.currency0);
        bytes[] memory inputs = new bytes[](1);
        inputs[0] = _swapInput(p.key, zeroForOne, cin, cout, amountIn, minOut);
        (amountOut, amountUsed) = _execute(router, permit2, Currency.unwrap(cin), Currency.unwrap(cout), amountIn, inputs);
    }

    function _swapInput(PoolKey memory key, bool zeroForOne, Currency cin, Currency cout, uint256 amountIn, uint256 minOut) private pure returns (bytes memory) {
        bytes[] memory params = new bytes[](3);
        params[0] = abi.encode(ExactInputSingleParams(key, zeroForOne, uint128(amountIn), uint128(minOut), bytes("")));
        params[1] = abi.encode(cin, amountIn);
        params[2] = abi.encode(cout, minOut);
        return abi.encode(abi.encodePacked(SWAP_EXACT_IN_SINGLE, SETTLE_ALL, TAKE_ALL), params);
    }

    function _execute(address router, address permit2, address tin, address tout, uint256 amountIn, bytes[] memory inputs)
        private
        returns (uint256 amountOut, uint256 amountUsed)
    {
        uint256 i0 = IERC20ForUni(tin).balanceOf(address(this));
        uint256 o0 = IERC20ForUni(tout).balanceOf(address(this));
        _allow(permit2, tin, router, amountIn);
        IUniversalRouterV4(router).execute(abi.encodePacked(V4_SWAP), inputs, block.timestamp);
        _allow(permit2, tin, router, 0);
        amountUsed = i0 - IERC20ForUni(tin).balanceOf(address(this));
        amountOut = IERC20ForUni(tout).balanceOf(address(this)) - o0;
    }
}
