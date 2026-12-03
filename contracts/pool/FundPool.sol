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
import {SqrtPriceMath} from "@uniswap/v4-core/src/libraries/SqrtPriceMath.sol";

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
///         - recenter: at every revaluation, the fund's movable liquidity (the core range and its
///                   top-ups) is taken out and put back in the same transaction: its tokens only
///                   at or above max(market, NAV), its mUSDC only at or below min(market, NAV).
///                   The fund never sells below NAV nor buys above it, so a known NAV jump cannot
///                   be arbitraged against the fund's own liquidity. Nothing leaves the pool.
///         - support: fee mUSDC that tops up the fund's liquidity, as a bid at or below
///                   min(market, NAV)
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
        bool issue;    // an issuance range: harvest sends its mUSDC to the vault
        address owner; // 0 = the fund; anyone else = a liquidity provider who added through provide()
    }
    /// @dev position id = the salt of the position in the PoolManager
    Position[] public positions;

    /// @notice The fund's positions that recenter() moves: the core range and fee top-ups.
    ///         The wide backstop and issuance ranges are never moved.
    uint256[] public movable;

    /// @notice Width of the ranges recenter() and support() place: tokens from the start price up
    ///         to +25%, mUSDC from the end price down to -20% (the shape of the core range at launch).
    uint256 public constant BAND_UP_BPS = 12_500;
    uint256 public constant BAND_DOWN_BPS = 8_000;

    event PoolCreated(PoolId indexed id, uint24 fee, int24 tickSpacing, uint160 sqrtPriceX96);
    event Seeded(uint256 indexed pos, int24 tickLower, int24 tickUpper, uint128 liquidity, uint256 usdcIn, uint256 tokensIn);
    event Issued(uint256 indexed pos, int24 tickLower, int24 tickUpper, uint128 liquidity, uint256 tokens);
    event Harvested(uint256 indexed pos, uint256 usdcToVault, uint256 tokensBack);
    event Withdrawn(uint256 indexed pos, uint128 liquidity, uint256 usdcOut, uint256 tokensOut);
    event FeesCollected(uint256 usdc, uint256 tokens);
    event BoughtBack(uint256 usdcIn, uint256 tokensOut);
    event Provided(uint256 indexed pos, address indexed owner, int24 tickLower, int24 tickUpper, uint128 liquidity, uint256 usdcIn, uint256 tokensIn);
    event Removed(uint256 indexed pos, address indexed owner, uint128 liquidity, uint256 usdcOut, uint256 tokensOut);
    event Collected(uint256 indexed pos, address indexed owner, uint256 usdcOut, uint256 tokensOut);
    event Swapped(address indexed trader, address indexed to, bool buying, uint256 amountIn, uint256 amountOut);
    event Recentered(uint256 nav, uint256 marketPrice, uint256 tokensFrom, uint256 usdcTo, uint256 tokens, uint256 usdcAmt);
    event Supported(uint256 usdcIn, uint256 priceTo);

    error OnlyController();
    error OnlyManager();
    error NotInitialized();
    error BadRange();
    error Slippage();
    error QuoteResult(uint256 amountOut);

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
        require(p.issue && p.owner == address(0) && p.liquidity > 0, "Pool: nothing to harvest");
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
        require(p.owner == address(0) && liquidity > 0 && liquidity <= p.liquidity, "Pool: too much");
        p.liquidity -= liquidity;
        (usdcOut, tokensOut) = _modifyOut(pos, -int256(uint256(liquidity)));
        _send(usdc, controller, usdcOut);
        _send(token, controller, tokensOut);
        emit Withdrawn(pos, liquidity, usdcOut, tokensOut);
    }

    /// @notice Make a fund position movable by recenter() (the sub-fund does this for its core range).
    function track(uint256 pos) external onlyController {
        require(positions[pos].owner == address(0) && !positions[pos].issue, "Pool: not a fund range");
        movable.push(pos);
    }

    function movableCount() external view returns (uint256) {
        return movable.length;
    }

    /// @notice Take all movable fund liquidity out and put it back at once: tokens as a sell range
    ///         from max(market, nav) up, mUSDC as a bid range from min(market, nav) down. Amounts a
    ///         range cannot take (rounding, dust) go back to the controller.
    function recenter(uint256 nav) external onlyController {
        if (!initialized) revert NotInitialized();
        require(nav > 0, "Pool: no NAV");
        uint256 u;
        uint256 t;
        for (uint256 i; i < movable.length; i++) {
            Position storage p = positions[movable[i]];
            uint128 liq = p.liquidity;
            if (liq == 0) continue;
            p.liquidity = 0;
            (uint256 a, uint256 b) = _modifyOut(movable[i], -int256(uint256(liq)));
            u += a;
            t += b;
        }
        delete movable;
        uint256 m = price();
        uint256 from = m > nav ? m : nav;
        uint256 to = m < nav ? m : nav;
        (uint256 uIn, uint256 tIn) = (0, 0);
        if (t > 0) tIn = _place(false, t, from);
        if (u > 0) uIn = _place(true, u, to);
        _refund(u - uIn, t - tIn);
        emit Recentered(nav, m, from, to, tIn, uIn);
    }

    /// @notice Add mUSDC from the controller to the fund's liquidity as a bid at or below
    ///         min(market, nav); the position is movable.
    function support(uint256 usdcAmt, uint256 nav) external onlyController {
        if (!initialized) revert NotInitialized();
        _pull(usdcAmt, 0);
        uint256 m = price();
        uint256 to = m < nav ? m : nav;
        uint256 uIn = _place(true, usdcAmt, to);
        _refund(usdcAmt - uIn, 0);
        emit Supported(uIn, to);
    }

    /// @notice What the fund's non-issuance liquidity is worth: its mUSDC plus its tokens at
    ///         min(market, nav). The sub-fund tops it up from fees to a target.
    function liquidityValue(uint256 nav) external view returns (uint256 v) {
        if (!initialized) return 0;
        (uint160 s,,,) = manager.getSlot0(key.toId());
        uint256 m = _price(s);
        uint256 px = m < nav ? m : nav;
        for (uint256 i; i < positions.length; i++) {
            Position memory p = positions[i];
            if (p.liquidity == 0 || p.owner != address(0) || p.issue) continue;
            (uint256 a0, uint256 a1) = _amounts(s, p.tickLower, p.tickUpper, p.liquidity);
            (uint256 cu, uint256 ct) = tokenIs0 ? (a1, a0) : (a0, a1);
            v += cu + (ct * px) / 1e6;
        }
    }

    /// @dev Put `amount` of one currency into a new movable fund range on its own side of the market:
    ///      mUSDC (`isUsdc`) from `edge` down to edge x 0.80, tokens from `edge` up to edge x 1.25,
    ///      clipped so it never reaches across the current tick. Returns what the range took.
    function _place(bool isUsdc, uint256 amount, uint256 edge) private returns (uint256 used) {
        uint256 other = isUsdc ? (edge * BAND_DOWN_BPS) / 10_000 : (edge * BAND_UP_BPS) / 10_000;
        if (other == 0) return 0;
        (int24 lo, int24 hi) = isUsdc ? _range(other, edge) : _range(edge, other);
        int24 sp = key.tickSpacing;
        int24 f = _floorTick(currentTick(), sp);
        int24 e = TickMath.getTickAtSqrtPrice(_sqrtPriceOf(edge));
        // The token is currency0: its price rises with the tick, so tokens sit above the tick and
        // mUSDC below it; the other way round when the token is currency1. The edge is rounded
        // inward (never a tick past it) and the range never reaches across the current tick.
        if (isUsdc == tokenIs0) {
            // below the tick; the edge is the upper tick
            int24 h = _floorTick(e, sp);
            if (h < hi) hi = h;
            if (f < hi) hi = f;
            if (lo >= hi) lo = hi - sp;
        } else {
            // above the tick; the edge is the lower tick
            int24 l = _ceilTick(e + 1, sp);
            if (l > lo) lo = l;
            if (f + sp > lo) lo = f + sp;
            if (hi <= lo) hi = lo + sp;
        }
        if (lo < TickMath.minUsableTick(sp) || hi > TickMath.maxUsableTick(sp)) return 0;
        uint128 liq = _liquidityFor(lo, hi, isUsdc ? amount : 0, isUsdc ? 0 : amount);
        if (liq == 0) return 0;
        uint256 pos = _open(lo, hi, liq, false);
        movable.push(pos);
        (uint256 uIn, uint256 tIn) = _modify(pos, int256(uint256(liq)), address(0));
        used = isUsdc ? uIn : tIn;
    }

    /// @notice Buy tokens in the pool with mUSDC from the controller (an approved buyback); the tokens
    ///         go to the controller, which burns them.
    function buyback(uint256 usdcIn, uint256 minTokensOut) external onlyController returns (uint256 tokensOut) {
        _pull(usdcIn, 0);
        bytes memory r = manager.unlock(abi.encode(uint8(2), uint256(0), int256(usdcIn), address(0)));
        uint256 used;
        (tokensOut, used) = abi.decode(r, (uint256, uint256));
        if (tokensOut < minTokensOut) revert Slippage();
        _send(usdc, controller, usdcIn - used); // the pool ran out of tokens before the end
        emit BoughtBack(used, tokensOut);
    }

    // ------------------------------------------------------------------
    // Anyone: send the fees of the fund's positions to the vault
    // ------------------------------------------------------------------

    /// @notice A zero change of each open position pays out its fees (Uniswap v4 behaviour).
    ///         mUSDC fees go to the vault; fees earned in tokens go to the controller. The
    ///         controller calls this (the sub-fund books the mUSDC as surplus and burns the tokens).
    function collectFees() external onlyController returns (uint256 usdcFees, uint256 tokenFees) {
        for (uint256 i; i < positions.length; i++) {
            if (positions[i].liquidity == 0 || positions[i].owner != address(0)) continue;
            (uint256 u, uint256 t) = _modifyOut(i, 0);
            usdcFees += u;
            tokenFees += t;
        }
        _send(usdc, vault, usdcFees);
        _send(token, controller, tokenFees);
        emit FeesCollected(usdcFees, tokenFees);
    }

    // ------------------------------------------------------------------
    // What the fund holds in the pool, at today's price (fees not counted)
    // ------------------------------------------------------------------

    /// @notice mUSDC and tokens in the fund's open positions at the current price.
    function holdings() public view returns (uint256 usdcAmt, uint256 tokenAmt) {
        if (!initialized) return (0, 0);
        (uint160 s,,,) = manager.getSlot0(key.toId());
        for (uint256 i; i < positions.length; i++) {
            Position memory p = positions[i];
            if (p.liquidity == 0 || p.owner != address(0)) continue;
            (uint256 a0, uint256 a1) = _amounts(s, p.tickLower, p.tickUpper, p.liquidity);
            if (tokenIs0) { tokenAmt += a0; usdcAmt += a1; } else { usdcAmt += a0; tokenAmt += a1; }
        }
    }

    /// @notice Whether an issuance range has been bought through completely (holds only mUSDC).
    function issueSold(uint256 pos) public view returns (bool) {
        Position memory p = positions[pos];
        int24 t = currentTick();
        return tokenIs0 ? t >= p.tickUpper : t < p.tickLower;
    }

    // ------------------------------------------------------------------
    // Anyone: provide liquidity next to the fund's (same pool, same fees)
    // ------------------------------------------------------------------

    /// @notice Add liquidity between two prices (mUSDC per token, 6 decimals). Takes at most
    ///         `usdcMax` and `tokensMax` from the caller (approve this contract) and returns what the
    ///         range does not need: below the market only mUSDC is used, above it only tokens.
    ///         Any Uniswap v4 tool reaches the same pool; this entry needs no separate position manager.
    function provide(uint256 usdcMax, uint256 tokensMax, uint256 priceLow, uint256 priceHigh) external returns (uint256 pos) {
        if (!initialized) revert NotInitialized();
        (int24 lo, int24 hi) = _range(priceLow, priceHigh);
        _pull(usdcMax, tokensMax);
        uint128 liq = _liquidityFor(lo, hi, usdcMax, tokensMax);
        _owner = msg.sender;
        pos = _open(lo, hi, liq, false);
        _owner = address(0);
        (uint256 uIn, uint256 tIn) = _modify(pos, int256(uint256(liq)), address(0));
        _send(usdc, msg.sender, usdcMax - uIn);
        _send(token, msg.sender, tokensMax - tIn);
        emit Provided(pos, msg.sender, lo, hi, liq, uIn, tIn);
    }

    /// @notice The owner of a position collects its fees.
    function collect(uint256 pos) external returns (uint256 usdcOut, uint256 tokensOut) {
        Position memory p = positions[pos];
        require(p.owner == msg.sender && msg.sender != address(0) && p.liquidity > 0, "Pool: not your position");
        (usdcOut, tokensOut) = _modifyOut(pos, 0);
        _send(usdc, msg.sender, usdcOut);
        _send(token, msg.sender, tokensOut);
        emit Collected(pos, msg.sender, usdcOut, tokensOut);
    }

    /// @notice The owner takes liquidity out (part or all), fees included. No notice period.
    function remove(uint256 pos, uint128 liquidity) external returns (uint256 usdcOut, uint256 tokensOut) {
        Position storage p = positions[pos];
        require(p.owner == msg.sender && msg.sender != address(0), "Pool: not your position");
        require(liquidity > 0 && liquidity <= p.liquidity, "Pool: too much");
        p.liquidity -= liquidity;
        (usdcOut, tokensOut) = _modifyOut(pos, -int256(uint256(liquidity)));
        _send(usdc, msg.sender, usdcOut);
        _send(token, msg.sender, tokensOut);
        emit Removed(pos, msg.sender, liquidity, usdcOut, tokensOut);
    }

    /// @notice One position: range in prices (low, high), liquidity, what it holds now, owner (0 = the fund).
    function positionInfo(uint256 pos)
        external
        view
        returns (uint256 priceLow, uint256 priceHigh, uint128 liquidity, uint256 usdcAmt, uint256 tokenAmt, address owner, bool isIssue)
    {
        Position memory p = positions[pos];
        (uint160 s,,,) = manager.getSlot0(key.toId());
        (uint256 a0, uint256 a1) = _amounts(s, p.tickLower, p.tickUpper, p.liquidity);
        (usdcAmt, tokenAmt) = tokenIs0 ? (a1, a0) : (a0, a1);
        uint256 x = _price(TickMath.getSqrtPriceAtTick(p.tickLower));
        uint256 y = _price(TickMath.getSqrtPriceAtTick(p.tickUpper));
        (priceLow, priceHigh) = x < y ? (x, y) : (y, x);
        return (priceLow, priceHigh, p.liquidity, usdcAmt, tokenAmt, p.owner, p.issue);
    }

    // ------------------------------------------------------------------
    // Anyone: trade in the pool (a minimal router) and quote a trade
    // ------------------------------------------------------------------

    /// @notice Buy tokens with mUSDC (buying) or sell tokens for mUSDC, exact input. The input is
    ///         taken from the caller (approve this contract), the output goes to `to`. This is the
    ///         same pool every Uniswap router reaches; vaults, trading accounts and the dashboard use
    ///         this entry because it needs no separate router contract.
    /// @param limitPrice 0 for none; otherwise the trade stops at this price (mUSDC per token,
    ///        6 decimals): a buy goes no higher, a sell no lower. Input the pool does not take
    ///        at or inside the limit goes back to the caller, like an immediate-or-cancel order.
    /// @return amountOut what `to` received
    /// @return amountUsed the part of amountIn the pool took
    function swap(bool buying, uint256 amountIn, uint256 minOut, uint256 limitPrice, address to)
        external
        returns (uint256 amountOut, uint256 amountUsed)
    {
        if (!initialized) revert NotInitialized();
        require(amountIn > 0 && amountIn <= uint256(type(int256).max), "Pool: zero amount");
        _pull(buying ? amountIn : 0, buying ? 0 : amountIn);
        uint256 lim = limitPrice == 0 ? 0 : uint256(_sqrtPriceOf(limitPrice));
        bytes memory r = manager.unlock(abi.encode(uint8(buying ? 3 : 4), lim, int256(amountIn), to));
        (amountOut, amountUsed) = abi.decode(r, (uint256, uint256));
        if (amountOut < minOut) revert Slippage();
        if (amountIn > amountUsed) _send(buying ? usdc : token, msg.sender, amountIn - amountUsed);
        emit Swapped(msg.sender, to, buying, amountUsed, amountOut);
    }

    /// @notice What swap() would pay out right now, fees included. Not a view (it runs the swap
    ///         inside the PoolManager and undoes it), so call it with eth_call off-chain; contracts
    ///         can call it too, since it changes nothing.
    function quote(bool buying, uint256 amountIn) external returns (uint256 amountOut) {
        if (!initialized) revert NotInitialized();
        try manager.unlock(abi.encode(uint8(5), uint256(buying ? 1 : 0), int256(amountIn), address(0))) {
            revert("Pool: quote did not revert");
        } catch (bytes memory reason) {
            if (reason.length != 36 || bytes4(reason) != QuoteResult.selector) {
                assembly { revert(add(reason, 32), mload(reason)) }
            }
            assembly { amountOut := mload(add(reason, 36)) }
        }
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
        (, , , address to) = abi.decode(data, (uint8, uint256, int256, address));
        if (kind == 5) {
            // quote: run the swap, then revert with its output so nothing stays changed
            BalanceDelta dq = _swapExact(pos == 1, amount, 0);
            (int128 q0, int128 q1) = (dq.amount0(), dq.amount1());
            int128 outQ = (pos == 1) == tokenIs0 ? q0 : q1; // buying: out = token
            revert QuoteResult(uint256(uint128(outQ)));
        }
        bool buying = kind == 2 || kind == 3;
        BalanceDelta d = _swapExact(buying, amount, kind == 2 ? 0 : uint160(pos));
        (uint256 uIn, uint256 tIn, uint256 uOut, uint256 tOut) = _clear(d);
        if (buying) {
            require(uOut == 0 && tIn == 0, "Pool: wrong direction");
            _send(token, kind == 2 ? controller : to, tOut);
            return abi.encode(tOut, uIn);
        }
        require(tOut == 0 && uIn == 0, "Pool: wrong direction");
        _send(usdc, to, uOut);
        return abi.encode(uOut, tIn);
    }

    /// @dev Pays what this contract owes the PoolManager and takes what it is owed, to itself.
    ///      Returns (usdc paid in, tokens paid in, usdc received, tokens received).
    function _clear(BalanceDelta d) private returns (uint256 uIn, uint256 tIn, uint256 uOut, uint256 tOut) {
        (int128 a0, int128 a1) = (d.amount0(), d.amount1());
        (int128 du, int128 dt) = tokenIs0 ? (a1, a0) : (a0, a1);
        if (du < 0) { uIn = uint256(uint128(-du)); _pay(usdc, uIn); } else if (du > 0) { uOut = uint256(uint128(du)); manager.take(Currency.wrap(usdc), address(this), uOut); }
        if (dt < 0) { tIn = uint256(uint128(-dt)); _pay(token, tIn); } else if (dt > 0) { tOut = uint256(uint128(dt)); manager.take(Currency.wrap(token), address(this), tOut); }
    }

    /// @dev Exact-input swap in the pool: buying pays mUSDC for tokens, selling pays tokens for mUSDC.
    function _swapExact(bool buying, int256 amountIn, uint160 limit) private returns (BalanceDelta) {
        // the input currency is currency0 when (buying and usdc is currency0) or (selling and the token is)
        bool zeroForOne = buying ? !tokenIs0 : tokenIs0;
        if (limit == 0) limit = zeroForOne ? TickMath.MIN_SQRT_PRICE + 1 : TickMath.MAX_SQRT_PRICE - 1;
        SwapParams memory sp = SwapParams(zeroForOne, -amountIn, limit);
        return manager.swap(key, sp, "");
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
        positions.push(Position(lo, hi, liq, isIssue, isIssue ? address(0) : _owner));
    }

    /// @dev who a position opened by _open belongs to (set by provide(), otherwise the fund)
    address private _owner;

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
        // currency1 per currency0 = (s / 2^96)^2, in two steps so nothing overflows at any tick
        if (tokenIs0) return FullMath.mulDiv(FullMath.mulDiv(s, s, 1 << 96), 1e6, 1 << 96);
        // the token is currency1: mUSDC per token is the inverse
        return FullMath.mulDiv(FullMath.mulDiv(1e6, 1 << 96, s), 1 << 96, s);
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

    /// @dev Token amounts of `liquidity` in [lo, hi] at sqrt price s (rounded down).
    function _amounts(uint160 s, int24 lo, int24 hi, uint128 liquidity) private pure returns (uint256 a0, uint256 a1) {
        uint160 sa = TickMath.getSqrtPriceAtTick(lo);
        uint160 sb = TickMath.getSqrtPriceAtTick(hi);
        if (s <= sa) a0 = SqrtPriceMath.getAmount0Delta(sa, sb, liquidity, false);
        else if (s < sb) { a0 = SqrtPriceMath.getAmount0Delta(s, sb, liquidity, false); a1 = SqrtPriceMath.getAmount1Delta(sa, s, liquidity, false); }
        else a1 = SqrtPriceMath.getAmount1Delta(sa, sb, liquidity, false);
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
