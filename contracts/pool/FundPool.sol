// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {IPoolManager} from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";
import {IHooks} from "@uniswap/v4-core/src/interfaces/IHooks.sol";
import {IUnlockCallback} from "@uniswap/v4-core/src/interfaces/callback/IUnlockCallback.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {PoolId, PoolIdLibrary} from "@uniswap/v4-core/src/types/PoolId.sol";
import {Currency} from "@uniswap/v4-core/src/types/Currency.sol";
import {BalanceDelta, BalanceDeltaLibrary} from "@uniswap/v4-core/src/types/BalanceDelta.sol";
import {ModifyLiquidityParams, SwapParams} from "@uniswap/v4-core/src/types/PoolOperation.sol";
import {StateLibrary} from "@uniswap/v4-core/src/libraries/StateLibrary.sol";
import {TickMath} from "@uniswap/v4-core/src/libraries/TickMath.sol";
import {FullMath} from "@uniswap/v4-core/src/libraries/FullMath.sol";
import {FixedPoint96} from "@uniswap/v4-core/src/libraries/FixedPoint96.sol";

interface IERC20P {
    function transfer(address to, uint256 value) external returns (bool);
    function transferFrom(address from, address to, uint256 value) external returns (bool);
    function balanceOf(address who) external view returns (uint256);
}

/// @title FundPool - a sub-fund's market as a plain Uniswap v4 pool, with no NAV anchor
/// @notice The market price is whatever the pool says. The fund is one liquidity provider
///         among many: anyone can add liquidity to the same pool through any Uniswap tool.
///
///         What the fund does with its own liquidity, each step decided by holders and carried
///         out by the controller (the sub-fund acting on a holder vote, or the Governor):
///         - seed:   at the close of the sale, part of the sale cash plus new tokens of equal value
///                   as a concentrated position around the sale price ("like v4")
///         - issue:  approved new tokens as a single-sided range just above the market. They are
///                   sold only as buyers lift the price through it, so issuance is always at or
///                   above the market price, never below
///         - harvest: take an issuance range out; the mUSDC it raised goes to the vault, unsold
///                   tokens back to the controller
///         - buyback: spend approved surplus mUSDC in the pool; the tokens go to the controller to burn
///         - collect: anyone sends the fees the fund's positions earned to the vault
///         - withdraw: take fund liquidity out, only by the controller (that is, only after a vote)
///
///         No hook: the pool is an ordinary Uniswap v4 pool that routers and aggregators find.
contract FundPool is IUnlockCallback {
    using PoolIdLibrary for PoolKey;
    using StateLibrary for IPoolManager;
    using BalanceDeltaLibrary for BalanceDelta;

    IPoolManager public immutable manager;
    address public immutable token;
    address public immutable usdc;
    /// @notice The only address that moves the fund's liquidity: the sub-fund on a holder vote, or its Governor.
    address public immutable controller;
    /// @notice Where mUSDC raised by issuance and the fund's fees go.
    address public immutable vault;
    bool public immutable tokenIs0;

    PoolKey public key;
    bool public initialized;

    struct Position {
        int24 tickLower;
        int24 tickUpper;
        uint128 liquidity;
        bool issue; // an issuance range: harvest sends its mUSDC to the vault
    }
    /// @dev position id = the salt of the position in the PoolManager
    Position[] public positions;

    event PoolCreated(PoolId indexed id, uint24 fee, int24 tickSpacing, uint160 sqrtPriceX96);
    event Seeded(uint256 indexed pos, int24 tickLower, int24 tickUpper, uint128 liquidity, uint256 usdcIn, uint256 tokensIn);
    event Issued(uint256 indexed pos, int24 tickLower, int24 tickUpper, uint128 liquidity, uint256 tokens);
    event Harvested(uint256 indexed pos, uint256 usdcToVault, uint256 tokensBack);
    event Withdrawn(uint256 indexed pos, uint128 liquidity, uint256 usdcOut, uint256 tokensOut);
    event FeesCollected(uint256 usdc, uint256 tokens);
    event BoughtBack(uint256 usdcIn, uint256 tokensOut);

    error OnlyController();
    error OnlyManager();
    error NotInitialized();
    error BadRange();
    error Slippage();

    modifier onlyController() {
        if (msg.sender != controller) revert OnlyController();
        _;
    }

    constructor(IPoolManager manager_, address token_, address usdc_, address controller_, address vault_) {
        manager = manager_;
        token = token_;
        usdc = usdc_;
        controller = controller_;
        vault = vault_;
        tokenIs0 = uint160(token_) < uint160(usdc_);
    }

    // ------------------------------------------------------------------
    // Reading
    // ------------------------------------------------------------------

    function poolId() public view returns (PoolId) {
        return key.toId();
    }

    function positionCount() external view returns (uint256) {
        return positions.length;
    }

    /// @notice Market price in mUSDC per token, 6 decimals, from the pool's current sqrt price.
    function price() public view returns (uint256) {
        (uint160 s,,,) = manager.getSlot0(key.toId());
        return _price(s);
    }

    function currentTick() public view returns (int24 tick) {
        (, tick,,) = manager.getSlot0(key.toId());
    }

    // ------------------------------------------------------------------
    // Controller: create the pool and seed it
    // ------------------------------------------------------------------

    /// @notice Create the token/mUSDC pool at `priceUsdc` (6 decimals per token), e.g. 1e6 for $1.
    /// @param fee pool fee in hundredths of a bip (3000 = 0.30%); it goes to whoever provides liquidity
    function createPool(uint24 fee, int24 tickSpacing, uint256 priceUsdc) external onlyController {
        require(!initialized, "Pool: exists");
        (Currency c0, Currency c1) = tokenIs0
            ? (Currency.wrap(token), Currency.wrap(usdc))
            : (Currency.wrap(usdc), Currency.wrap(token));
        key = PoolKey(c0, c1, fee, tickSpacing, IHooks(address(0)));
        uint160 s = _sqrtPriceOf(priceUsdc);
        manager.initialize(key, s);
        initialized = true;
        emit PoolCreated(key.toId(), fee, tickSpacing, s);
    }

    /// @notice Add the fund's liquidity between two prices (6 decimals per token), at most the given
    ///         amounts. Price inside the range: both are used in the pool's ratio; the rest returns.
    function seed(uint256 usdcMax, uint256 tokensMax, uint256 priceLow, uint256 priceHigh) external onlyController returns (uint256 pos) {
        if (!initialized) revert NotInitialized();
        (int24 lo, int24 hi) = _range(priceLow, priceHigh);
        _pull(usdcMax, tokensMax);
        uint128 liq = _liquidityFor(lo, hi, usdcMax, tokensMax);
        pos = _open(lo, hi, liq, false);
        (uint256 uIn, uint256 tIn) = _modify(pos, int256(uint256(liq)), address(0));
        _refund(usdcMax - uIn, tokensMax - tIn);
        emit Seeded(pos, lo, hi, liq, uIn, tIn);
    }

    /// @notice Put approved new tokens on offer as a range starting `gapTicks` above the market,
    ///         `widthTicks` wide. Nothing is sold below the market price of the moment.
    function issue(uint256 tokens, int24 gapTicks, int24 widthTicks) external onlyController returns (uint256 pos) {
        if (!initialized) revert NotInitialized();
        if (gapTicks < 0 || widthTicks <= 0) revert BadRange();
        int24 sp = key.tickSpacing;
        int24 t = currentTick();
        int24 lo;
        int24 hi;
        if (tokenIs0) {
            // the token's price rises with the tick: a token-only range lies above the current tick
            lo = _floorTick(t, sp) + sp + _floorTick(gapTicks, sp);
            hi = lo + _ceilTick(widthTicks, sp);
        } else {
            // the token's price rises as the tick falls: a token-only range lies below it
            hi = _floorTick(t, sp) - _floorTick(gapTicks, sp);
            lo = hi - _ceilTick(widthTicks, sp);
        }
        if (lo < TickMath.minUsableTick(sp) || hi > TickMath.maxUsableTick(sp)) revert BadRange();
        _pull(0, tokens);
        uint128 liq = _liquidityFor(lo, hi, 0, tokens);
        pos = _open(lo, hi, liq, true);
        (, uint256 tIn) = _modify(pos, int256(uint256(liq)), address(0));
        _refund(0, tokens - tIn);
        emit Issued(pos, lo, hi, liq, tIn);
    }

    /// @notice Take an issuance range out: its mUSDC (price of sold tokens plus fees) to the vault,
    ///         unsold tokens back to the controller.
    function harvest(uint256 pos) external onlyController returns (uint256 usdcOut, uint256 tokensOut) {
        Position storage p = positions[pos];
        require(p.issue && p.liquidity > 0, "Pool: nothing to harvest");
        uint128 liq = p.liquidity;
        p.liquidity = 0;
        (usdcOut, tokensOut) = _modifyOut(pos, -int256(uint256(liq)));
        _send(usdc, vault, usdcOut);
        _send(token, controller, tokensOut);
        emit Harvested(pos, usdcOut, tokensOut);
    }

    /// @notice Take fund liquidity out (part or all). Only the controller, so only after a holder vote.
    function withdraw(uint256 pos, uint128 liquidity) external onlyController returns (uint256 usdcOut, uint256 tokensOut) {
        Position storage p = positions[pos];
        require(liquidity > 0 && liquidity <= p.liquidity, "Pool: too much");
        p.liquidity -= liquidity;
        (usdcOut, tokensOut) = _modifyOut(pos, -int256(uint256(liquidity)));
        _send(usdc, controller, usdcOut);
        _send(token, controller, tokensOut);
        emit Withdrawn(pos, liquidity, usdcOut, tokensOut);
    }

    /// @notice Buy tokens in the pool with mUSDC from the controller (an approved buyback); the tokens
    ///         go to the controller, which burns them.
    function buyback(uint256 usdcIn, uint256 minTokensOut) external onlyController returns (uint256 tokensOut) {
        _pull(usdcIn, 0);
        bytes memory r = manager.unlock(abi.encode(uint8(2), uint256(0), int256(usdcIn), address(0)));
        tokensOut = abi.decode(r, (uint256));
        if (tokensOut < minTokensOut) revert Slippage();
        emit BoughtBack(usdcIn, tokensOut);
    }

    // ------------------------------------------------------------------
    // Anyone: send the fees of the fund's positions to the vault
    // ------------------------------------------------------------------

    /// @notice A zero change of each open position pays out its fees (Uniswap v4 behaviour).
    ///         mUSDC fees go to the vault; fees earned in tokens go to the controller.
    function collectFees() external returns (uint256 usdcFees, uint256 tokenFees) {
        for (uint256 i; i < positions.length; i++) {
            if (positions[i].liquidity == 0) continue;
            (uint256 u, uint256 t) = _modifyOut(i, 0);
            usdcFees += u;
            tokenFees += t;
        }
        _send(usdc, vault, usdcFees);
        _send(token, controller, tokenFees);
        emit FeesCollected(usdcFees, tokenFees);
    }

    // ------------------------------------------------------------------
    // Uniswap v4 plumbing
    // ------------------------------------------------------------------

    /// @dev kind 0: modify liquidity of position `pos` by `amount`; kind 2: buy tokens with `amount` mUSDC.
    function unlockCallback(bytes calldata data) external returns (bytes memory) {
        if (msg.sender != address(manager)) revert OnlyManager();
        (uint8 kind, uint256 pos, int256 amount,) = abi.decode(data, (uint8, uint256, int256, address));
        if (kind == 0) {
            Position memory p = positions[pos];
            (BalanceDelta d,) = manager.modifyLiquidity(key, ModifyLiquidityParams(p.tickLower, p.tickUpper, amount, bytes32(pos)), "");
            (uint256 uIn, uint256 tIn, uint256 uOut, uint256 tOut) = _clear(d);
            return abi.encode(uIn, tIn, uOut, tOut);
        }
        // buyback: exact input of mUSDC, no price limit beyond the pool's own
        bool zeroForOne = !tokenIs0; // paying in mUSDC: usdc is currency0 when the token is currency1
        SwapParams memory sp = SwapParams(zeroForOne, -amount, zeroForOne ? TickMath.MIN_SQRT_PRICE + 1 : TickMath.MAX_SQRT_PRICE - 1);
        BalanceDelta d = manager.swap(key, sp, "");
        (, , uint256 tokOut) = _clearSwap(d);
        return abi.encode(tokOut);
    }

    /// @dev Pays what this contract owes the PoolManager and takes what it is owed, to itself.
    ///      Returns (usdc paid in, tokens paid in, usdc received, tokens received).
    function _clear(BalanceDelta d) private returns (uint256 uIn, uint256 tIn, uint256 uOut, uint256 tOut) {
        (int128 a0, int128 a1) = (d.amount0(), d.amount1());
        (int128 du, int128 dt) = tokenIs0 ? (a1, a0) : (a0, a1);
        if (du < 0) { uIn = uint256(uint128(-du)); _pay(usdc, uIn); } else if (du > 0) { uOut = uint256(uint128(du)); manager.take(Currency.wrap(usdc), address(this), uOut); }
        if (dt < 0) { tIn = uint256(uint128(-dt)); _pay(token, tIn); } else if (dt > 0) { tOut = uint256(uint128(dt)); manager.take(Currency.wrap(token), address(this), tOut); }
    }

    function _clearSwap(BalanceDelta d) private returns (uint256 uIn, uint256 tIn, uint256 tOut) {
        uint256 uOut;
        (uIn, tIn, uOut, tOut) = _clear(d);
        require(uOut == 0 && tIn == 0, "Pool: wrong direction");
        _send(token, controller, tOut);
    }

    function _pay(address c, uint256 amount) private {
        manager.sync(Currency.wrap(c));
        require(IERC20P(c).transfer(address(manager), amount), "Pool: pay failed");
        manager.settle();
    }

    function _modify(uint256 pos, int256 delta, address) private returns (uint256 uIn, uint256 tIn) {
        bytes memory r = manager.unlock(abi.encode(uint8(0), pos, delta, address(0)));
        (uIn, tIn,,) = abi.decode(r, (uint256, uint256, uint256, uint256));
    }

    function _modifyOut(uint256 pos, int256 delta) private returns (uint256 uOut, uint256 tOut) {
        bytes memory r = manager.unlock(abi.encode(uint8(0), pos, delta, address(0)));
        (,, uOut, tOut) = abi.decode(r, (uint256, uint256, uint256, uint256));
    }

    function _open(int24 lo, int24 hi, uint128 liq, bool isIssue) private returns (uint256 pos) {
        require(liq > 0, "Pool: zero liquidity");
        pos = positions.length;
        positions.push(Position(lo, hi, liq, isIssue));
    }

    function _pull(uint256 u, uint256 t) private {
        if (u > 0) require(IERC20P(usdc).transferFrom(msg.sender, address(this), u), "Pool: usdc");
        if (t > 0) require(IERC20P(token).transferFrom(msg.sender, address(this), t), "Pool: token");
    }

    function _refund(uint256 u, uint256 t) private {
        _send(usdc, controller, u);
        _send(token, controller, t);
    }

    function _send(address c, address to, uint256 amount) private {
        if (amount > 0) require(IERC20P(c).transfer(to, amount), "Pool: send failed");
    }

    // ------------------------------------------------------------------
    // Price and liquidity maths
    // ------------------------------------------------------------------

    /// @dev Both tokens have 6 decimals, so the raw price equals the price per token.
    ///      Pool price = currency1 per currency0.
    function _sqrtPriceOf(uint256 priceUsdc) private view returns (uint160) {
        // ratio = currency1/currency0 in raw units, as a Q192 number
        uint256 num = tokenIs0 ? priceUsdc : 1e6;
        uint256 den = tokenIs0 ? 1e6 : priceUsdc;
        uint256 ratioX192 = FullMath.mulDiv(num, 1 << 192, den);
        return uint160(_sqrt(ratioX192));
    }

    function _price(uint160 s) private view returns (uint256) {
        uint256 ratioX192 = uint256(s) * uint256(s);
        // currency1 per currency0, scaled to 6 decimals
        uint256 p10 = FullMath.mulDiv(ratioX192, 1e6, 1 << 192);
        return tokenIs0 ? p10 : (p10 == 0 ? 0 : 1e12 / p10);
    }

    function _range(uint256 priceLow, uint256 priceHigh) private view returns (int24 lo, int24 hi) {
        if (priceLow == 0 || priceHigh <= priceLow) revert BadRange();
        int24 a = TickMath.getTickAtSqrtPrice(_sqrtPriceOf(priceLow));
        int24 b = TickMath.getTickAtSqrtPrice(_sqrtPriceOf(priceHigh));
        (int24 x, int24 y) = a < b ? (a, b) : (b, a);
        int24 sp = key.tickSpacing;
        lo = _floorTick(x, sp);
        hi = _ceilTick(y, sp);
        if (lo < TickMath.minUsableTick(sp) || hi > TickMath.maxUsableTick(sp) || lo >= hi) revert BadRange();
    }

    /// @dev Largest liquidity the given amounts can fund in [lo, hi] at the current price.
    function _liquidityFor(int24 lo, int24 hi, uint256 usdcAmt, uint256 tokenAmt) private view returns (uint128) {
        (uint160 s,,,) = manager.getSlot0(key.toId());
        uint160 sa = TickMath.getSqrtPriceAtTick(lo);
        uint160 sb = TickMath.getSqrtPriceAtTick(hi);
        (uint256 a0, uint256 a1) = tokenIs0 ? (tokenAmt, usdcAmt) : (usdcAmt, tokenAmt);
        uint256 l;
        if (s <= sa) l = _liq0(sa, sb, a0);
        else if (s < sb) { uint256 l0 = _liq0(s, sb, a0); uint256 l1 = _liq1(sa, s, a1); l = l0 < l1 ? l0 : l1; }
        else l = _liq1(sa, sb, a1);
        require(l <= type(uint128).max, "Pool: liquidity overflow");
        return uint128(l);
    }

    function _liq0(uint160 sa, uint160 sb, uint256 amount0) private pure returns (uint256) {
        uint256 inter = FullMath.mulDiv(sa, sb, FixedPoint96.Q96);
        return FullMath.mulDiv(amount0, inter, sb - sa);
    }

    function _liq1(uint160 sa, uint160 sb, uint256 amount1) private pure returns (uint256) {
        return FullMath.mulDiv(amount1, FixedPoint96.Q96, sb - sa);
    }

    function _floorTick(int24 t, int24 sp) private pure returns (int24) {
        int24 c = t / sp;
        if (t < 0 && t % sp != 0) c--;
        return c * sp;
    }

    function _ceilTick(int24 t, int24 sp) private pure returns (int24) {
        int24 f = _floorTick(t, sp);
        return f == t ? t : f + sp;
    }

    function _sqrt(uint256 x) private pure returns (uint256 z) {
        if (x == 0) return 0;
        z = x;
        uint256 y = x / 2 + 1;
        while (y < z) { z = y; y = (x / y + y) / 2; }
    }
}
