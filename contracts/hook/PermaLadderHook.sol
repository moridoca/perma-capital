// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {IHooks} from "@uniswap/v4-core/src/interfaces/IHooks.sol";
import {IPoolManager} from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";
import {Hooks} from "@uniswap/v4-core/src/libraries/Hooks.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {ModifyLiquidityParams, SwapParams} from "@uniswap/v4-core/src/types/PoolOperation.sol";
import {BeforeSwapDelta, toBeforeSwapDelta} from "@uniswap/v4-core/src/types/BeforeSwapDelta.sol";
import {BalanceDelta} from "@uniswap/v4-core/src/types/BalanceDelta.sol";
import {Currency, CurrencyLibrary} from "@uniswap/v4-core/src/types/Currency.sol";
import {IUnlockCallback} from "@uniswap/v4-core/src/interfaces/callback/IUnlockCallback.sol";

interface IERC20Hook {
    function approve(address spender, uint256 value) external returns (bool);
    function transfer(address to, uint256 value) external returns (bool);
    function transferFrom(address from, address to, uint256 value) external returns (bool);
}

interface IPermaBook {
    function token() external view returns (address);
    function usdc() external view returns (address);
    function fund() external view returns (address);
    function buy(uint256 usdcIn, uint256 minTokenOut, uint256[] calldata ids) external returns (uint256 tokenOut, uint256 usdcSpent);
    function sell(uint256 tokenIn, uint256 minUSDCOut, uint256[] calldata ids) external returns (uint256 usdcOut, uint256 tokenSold);
}

/// @title PermaLadderHook - a Uniswap v4 pool whose only liquidity is PERMA's ladder
/// @notice The pool holds no money. Adding liquidity is blocked; every swap is passed
///         into the sub-fund's OrderBook: sales hit the bid rungs (depositors first,
///         then the fund within its outflow limit), purchases take re-offers and then
///         approved new tokens at the fund's issue price. Uniswap routers and
///         aggregators see an ordinary pool and route to the ladder.
/// @dev Flash accounting: inside a swap the router has not paid in yet, so the hook
///      borrows the input from the PoolManager's balance for the length of the swap and
///      the router's payment restores it. On a live network the PoolManager holds mUSDC/USDC
///      from many pools; for the fund token it holds nothing, so the hook keeps a float:
///      fund tokens (and, where needed, USDC) parked in the PoolManager as ERC-6909 claims
///      of the hook. The float is never traded or spent; it only bounds the largest
///      single swap. Only the owner (the fund's GP or a multisig) adds or removes it.
///      Exact-input swaps only. Pool fee 0: the book charges its 0.07% taker fee,
///      which goes to the fund. The hook keeps nothing between transactions; mUSDC
///      dust a purchase leaves (rounding of the book's fee) goes to the fund's vault.
///      Mirrors the pattern of Uniswap's BaseTokenWrapperHook and the v4-core
///      CustomCurveHook: the hook takes the input from the PoolManager, trades it
///      elsewhere, settles the output, and returns -amountSpecified as the specified
///      delta so the pool's own curve does nothing.
contract PermaLadderHook is IHooks, IUnlockCallback {
    using CurrencyLibrary for Currency;

    IPoolManager public immutable manager;
    address public immutable owner;
    IPermaBook public immutable book;
    address public immutable token;
    address public immutable usdc;
    address public immutable fund;

    error OnlyPoolManager();
    error WrongPool();
    error LiquidityIsTheLadder();
    error ExactOutputNotSupported();
    error BookCannotFill(uint256 wanted, uint256 filled);
    error NotUsed();
    error OnlyOwner();

    modifier onlyManager() {
        if (msg.sender != address(manager)) revert OnlyPoolManager();
        _;
    }

    constructor(IPoolManager manager_, IPermaBook book_, address owner_) {
        manager = manager_;
        owner = owner_;
        book = book_;
        token = book_.token();
        usdc = book_.usdc();
        fund = book_.fund();
        Hooks.validateHookPermissions(
            IHooks(address(this)),
            Hooks.Permissions({
                beforeInitialize: true,
                afterInitialize: false,
                beforeAddLiquidity: true,
                afterAddLiquidity: false,
                beforeRemoveLiquidity: false,
                afterRemoveLiquidity: false,
                beforeSwap: true,
                afterSwap: false,
                beforeDonate: false,
                afterDonate: false,
                beforeSwapReturnDelta: true,
                afterSwapReturnDelta: false,
                afterAddLiquidityReturnDelta: false,
                afterRemoveLiquidityReturnDelta: false
            })
        );
    }

    /// @notice Only one pool: this fund's token against mUSDC, fee 0.
    function beforeInitialize(address, PoolKey calldata key, uint160) external view onlyManager returns (bytes4) {
        address c0 = Currency.unwrap(key.currency0);
        address c1 = Currency.unwrap(key.currency1);
        bool pair = (c0 == token && c1 == usdc) || (c0 == usdc && c1 == token);
        if (!pair || key.fee != 0 || address(key.hooks) != address(this)) revert WrongPool();
        return IHooks.beforeInitialize.selector;
    }

    /// @notice The ladder is the pool: nobody adds liquidity here.
    function beforeAddLiquidity(address, PoolKey calldata, ModifyLiquidityParams calldata, bytes calldata)
        external
        view
        onlyManager
        returns (bytes4)
    {
        revert LiquidityIsTheLadder();
    }

    function beforeSwap(address, PoolKey calldata key, SwapParams calldata params, bytes calldata)
        external
        onlyManager
        returns (bytes4, BeforeSwapDelta, uint24)
    {
        if (params.amountSpecified >= 0) revert ExactOutputNotSupported();
        uint256 amountIn = uint256(-params.amountSpecified);
        Currency input = params.zeroForOne ? key.currency0 : key.currency1;
        Currency output = params.zeroForOne ? key.currency1 : key.currency0;
        uint256[] memory none = new uint256[](0);

        manager.take(input, address(this), amountIn);
        uint256 out;
        if (Currency.unwrap(input) == token) {
            IERC20Hook(token).approve(address(book), amountIn);
            (uint256 usdcOut, uint256 sold) = book.sell(amountIn, 0, none);
            if (sold != amountIn) revert BookCannotFill(amountIn, sold);
            out = usdcOut;
        } else {
            IERC20Hook(usdc).approve(address(book), amountIn);
            (uint256 tokenOut, uint256 spent) = book.buy(amountIn, 0, none);
            // the book keeps back what its 0.07% fee rounding leaves; more than 0.1% unused means it ran dry
            if (spent * 1000 < amountIn * 999) revert BookCannotFill(amountIn, spent);
            if (amountIn > spent) IERC20Hook(usdc).transfer(fund, amountIn - spent);
            out = tokenOut;
        }
        IERC20Hook(Currency.unwrap(input)).approve(address(book), 0);

        manager.sync(output);
        IERC20Hook(Currency.unwrap(output)).transfer(address(manager), out);
        manager.settle();

        // the hook consumed the whole input and supplies the whole output: the pool's curve does nothing
        BeforeSwapDelta delta = toBeforeSwapDelta(int128(-params.amountSpecified), -int128(int256(out)));
        return (IHooks.beforeSwap.selector, delta, 0);
    }

    // --- the float: claims in the PoolManager the hook borrows against during a swap ---

    /// @notice Park `amount` of `currency` (fund token or mUSDC) in the PoolManager as the hook's float.
    function addFloat(Currency currency, uint256 amount) external {
        if (msg.sender != owner) revert OnlyOwner();
        IERC20Hook(Currency.unwrap(currency)).transferFrom(msg.sender, address(this), amount);
        manager.unlock(abi.encode(true, currency, amount));
    }

    /// @notice Take float back out to the owner.
    function removeFloat(Currency currency, uint256 amount) external {
        if (msg.sender != owner) revert OnlyOwner();
        manager.unlock(abi.encode(false, currency, amount));
    }

    /// @notice Float the hook holds in the PoolManager for `currency`.
    function floatOf(Currency currency) external view returns (uint256) {
        return manager.balanceOf(address(this), currency.toId());
    }

    function unlockCallback(bytes calldata data) external onlyManager returns (bytes memory) {
        (bool add, Currency currency, uint256 amount) = abi.decode(data, (bool, Currency, uint256));
        if (add) {
            manager.sync(currency);
            IERC20Hook(Currency.unwrap(currency)).transfer(address(manager), amount);
            manager.settle();
            manager.mint(address(this), currency.toId(), amount);
        } else {
            manager.burn(address(this), currency.toId(), amount);
            manager.take(currency, owner, amount);
        }
        return "";
    }

    // --- everything else is switched off by the address flags ---

    function afterInitialize(address, PoolKey calldata, uint160, int24) external pure returns (bytes4) {
        revert NotUsed();
    }

    function afterAddLiquidity(address, PoolKey calldata, ModifyLiquidityParams calldata, BalanceDelta, BalanceDelta, bytes calldata)
        external
        pure
        returns (bytes4, BalanceDelta)
    {
        revert NotUsed();
    }

    function beforeRemoveLiquidity(address, PoolKey calldata, ModifyLiquidityParams calldata, bytes calldata)
        external
        pure
        returns (bytes4)
    {
        revert NotUsed();
    }

    function afterRemoveLiquidity(address, PoolKey calldata, ModifyLiquidityParams calldata, BalanceDelta, BalanceDelta, bytes calldata)
        external
        pure
        returns (bytes4, BalanceDelta)
    {
        revert NotUsed();
    }

    function afterSwap(address, PoolKey calldata, SwapParams calldata, BalanceDelta, bytes calldata)
        external
        pure
        returns (bytes4, int128)
    {
        revert NotUsed();
    }

    function beforeDonate(address, PoolKey calldata, uint256, uint256, bytes calldata) external pure returns (bytes4) {
        revert NotUsed();
    }

    function afterDonate(address, PoolKey calldata, uint256, uint256, bytes calldata) external pure returns (bytes4) {
        revert NotUsed();
    }
}

/// @title HookDeployer - deploys the hook at an address whose low bits carry its permissions
/// @dev Uniswap v4 reads a hook's permissions from its address. Search a salt off-chain
///      (see the test script) so that the CREATE2 address ends in the right flag bits.
contract HookDeployer {
    event Deployed(address hook);

    function deploy(bytes32 salt, IPoolManager manager, IPermaBook book, address owner) external returns (address hook) {
        hook = address(new PermaLadderHook{salt: salt}(manager, book, owner));
        emit Deployed(hook);
    }
}
