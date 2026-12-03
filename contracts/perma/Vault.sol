// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "./ERC20.sol";
import {VaultUniswap} from "./VaultUniswap.sol";

interface IUmbrellaForVault {
    function usdc() external view returns (address);
    function subFunds(uint256 index) external view returns (address);
}

interface ISubFundForVault {
    function token() external view returns (address);
    function pool() external view returns (address);
    function navPerToken() external view returns (uint256);
    function marketPrice() external view returns (uint256);
    function dividendOf(address who) external view returns (uint256);
    function claimDividend(address who) external returns (uint256);
}

/// @notice What a vault's creator chooses at creation, like a Uniswap v4 pool's PoolKey (fee, tick
///         spacing, hooks): fixed for the vault's life. Every field is bounded by the protocol's limits
///         (see Vault.LIMIT_*); a creator can be stricter than the defaults, never looser where the
///         limit protects the funds (the NAV band).
struct VaultConfig {
    uint16 profitShareBps; // leader's share of a depositor's profit, up to 50% (default 10%)
    uint16 leaderMinBps;   // share of the vault the leader must keep, 1% to 50% (default 5%)
    uint32 lockSeconds;    // a deposit can be withdrawn after this, up to 30 days
    uint16 maxPremiumBps;  // optional band: buys and ranges reach at most NAV + this; 65535 = no band (NAV is only a reference)
    uint16 maxDiscountBps; // optional band: sells and ranges reach at least NAV - this (at most 100%); 65535 = no band
    uint8 maxRanges;       // liquidity positions at a time, 1 to 8
    uint64 fundMask;       // sub-funds the vault may trade: bit i = sub-fund i; 0 = all
    uint256 depositCap;    // vault value after a deposit at most this (mUSDC); 0 = no cap
    uint256 minDeposit;    // smallest deposit, at least 1 mUSDC
    bool allowlist;        // only addresses the leader allows can deposit or receive shares
    address hooks;         // a contract called around the vault's actions; 0 = none
    uint8 poolPolicy;      // where positions may go: 0 = the fund's own pool, 1 = any v4 pool of the pair without a
                           // hook (any fee tier / tick spacing), 2 = any v4 pool of the pair, hooked ones included
}

/// @notice Hooks for a vault, after Uniswap v4's hooks: an external contract the vault calls before
///         and after its actions. getHookPermissions() says which calls it wants (the HOOK_* bits);
///         it is read once, at creation. A before-hook reverts to refuse the action. Exception, to
///         protect depositors: redeem hooks are only told, with limited gas, and cannot stop a
///         withdrawal.
interface IVaultHooks {
    function getHookPermissions() external view returns (uint16);
    function beforeDeposit(address sender, uint256 usdcAmount) external;
    function afterDeposit(address sender, uint256 usdcAmount, uint256 shares) external;
    function beforeRedeem(address sender, uint256 shares) external;
    function afterRedeem(address sender, uint256 shares, uint256 usdcOut) external;
    function beforeTrade(address sender, uint256 fundIndex, bool buying, uint256 amountIn, uint256 limitPrice) external;
    function afterTrade(address sender, uint256 fundIndex, bool buying, uint256 amountOut, uint256 amountUsed) external;
    function beforeAddLiquidity(address sender, uint256 fundIndex, uint256 usdcMax, uint256 tokensMax, uint256 priceLow, uint256 priceHigh) external;
    function afterAddLiquidity(address sender, uint256 fundIndex, uint256 pos, uint256 usdcIn, uint256 tokensIn) external;
    function beforeRemoveLiquidity(address sender, uint256 rangeIndex, uint128 liquidity) external;
    function afterRemoveLiquidity(address sender, uint256 rangeIndex, uint256 usdcOut, uint256 tokensOut) external;
}

/// @dev Where a vault finds Uniswap's v4 periphery: its factory.
interface IVaultFactoryUniswap {
    function uniswap() external view returns (address positionManager, address universalRouter, address permit2);
}

interface IERC20ForVault {
    function balanceOf(address) external view returns (uint256);
    function approve(address spender, uint256 value) external returns (bool);
    function transfer(address to, uint256 value) external returns (bool);
    function transferFrom(address from, address to, uint256 value) external returns (bool);
}

/// @title Vault: mUSDC that one leader trades for its depositors
/// @notice Built after the user vaults of Hyperliquid (docs: Vaults, For vault
///         leaders, For vault depositors): anyone can open a vault and trade it
///         in the sub-funds' Uniswap v4 pools by any strategy; anyone can
///         deposit and share in the result.
///
///         Configurable like a Uniswap v4 pool: the creator fixes a VaultConfig at
///         creation (profit share, leader's minimum share, lock, a NAV band no wider
///         than -55% .. +5%, positions, sub-funds, deposit cap and minimum, an
///         allowlist, and a hook contract called around its actions). create() uses
///         Hyperliquid's terms; the defaults are shown in brackets below.
///
///         As on Hyperliquid:
///           - opened by anyone with at least 100 mUSDC of their own; name,
///             description and configuration are fixed at creation
///           - the leader must own at least leaderMinBps of the vault (5%)
///           - the leader gets profitShareBps of a depositor's profit (10%),
///             taken when the depositor withdraws; no management fee
///           - a deposit can be withdrawn after lockSeconds (one day in production)
///           - deposits and withdrawals are in mUSDC. A withdrawal takes the
///             depositor's fraction of the cash, and the same fraction of
///             every position is sold in the pool. The slippage of that sale
///             is the withdrawing depositor's
///           - the leader can let agents trade for the vault
///           - the vault can be closed once all positions are sold
///           - shares are a token (ERC-20), with the ERC-4626 views asset,
///             totalAssets, convertToShares and convertToAssets
///
///         Different, because there is no oracle price here:
///           - new shares are priced with fund tokens at the higher of market
///             price and NAV; value and profit use the lower of the two
///           - what the pool does not take in a withdrawal is paid out as tokens
///           - trades stop at NAV + maxPremiumBps (buys) and NAV - maxDiscountBps
///             (sells), at most +5% and -55%: the leader can set a tighter limit,
///             never a looser one. There are no
///             resting orders: a limit trade fills what it can now and returns
///             the rest
contract Vault is ERC20 {
    uint256 private constant ONE = 1e6;
    // The protocol's limits on a vault's configuration.
    uint256 public constant MAX_FUNDS = 6;                 // sub-funds one vault can hold
    uint256 public constant MAX_RANGES = 8;                // liquidity ranges one vault can hold at a time

    // Hook permissions, as bits of IVaultHooks.getHookPermissions().
    uint16 internal constant HOOK_BEFORE_DEPOSIT = 1;
    uint16 internal constant HOOK_AFTER_DEPOSIT = 2;
    uint16 internal constant HOOK_BEFORE_REDEEM = 4;
    uint16 internal constant HOOK_AFTER_REDEEM = 8;
    uint16 internal constant HOOK_BEFORE_TRADE = 16;
    uint16 internal constant HOOK_AFTER_TRADE = 32;
    uint16 internal constant HOOK_BEFORE_ADD_LIQUIDITY = 64;
    uint16 internal constant HOOK_AFTER_ADD_LIQUIDITY = 128;
    uint16 internal constant HOOK_BEFORE_REMOVE_LIQUIDITY = 256;
    uint16 internal constant HOOK_AFTER_REMOVE_LIQUIDITY = 512;

    // Every vault is a minimal proxy (EIP-1167) of one implementation, so these live in storage.
    address public factory;
    IUmbrellaForVault public umbrella;
    IERC20ForVault public usdc;
    address public leader;
    uint256 public LOCK;
    string public description;
    /// @notice Uniswap's PositionManager (holds the vault's positions as NFTs), Universal Router and Permit2.
    address public posm;
    address public router;
    address public permit2;
    VaultConfig private cfg;
    /// @notice The calls the hook contract asked for (HOOK_* bits), read once at creation.
    uint16 public hookFlags;
    /// @notice With an allowlist: who may deposit or receive shares (the leader always may).
    mapping(address => bool) public allowed;

    bool public closed;
    /// @notice Addresses the leader lets trade for the vault. They cannot do anything else.
    mapping(address => bool) public agents;
    /// @notice Value a depositor paid in for the shares still held (mUSDC); profit is measured against it.
    mapping(address => uint256) public basis;
    mapping(address => uint256) public unlockAt;

    uint256[] private funds; // indices of the sub-funds this vault has traded

    /// @dev A liquidity range the vault holds in a sub-fund's pool (position number in that fund's FundPool).
    struct Range {
        uint64 fund;
        uint192 pos;
    }
    Range[] private ranges;
    mapping(uint256 => bool) private hasFund;

    bool private locked;

    event Deposited(address indexed who, uint256 usdc, uint256 shares);
    event Redeemed(address indexed who, uint256 shares, uint256 feeShares, uint256 usdc);
    event Traded(uint256 indexed fundIndex, bool buy, uint256 tokens, uint256 usdc);
    event Closed();
    event RangeAdded(uint256 indexed fundIndex, uint256 pos, uint256 priceLow, uint256 priceHigh, uint256 usdc, uint256 tokens);
    event RangeRemoved(uint256 indexed fundIndex, uint256 pos, uint256 usdc, uint256 tokens);
    event RangeIncreased(uint256 indexed fundIndex, uint256 pos, uint256 usdc, uint256 tokens);
    event FeesCollected(uint256 indexed fundIndex, uint256 pos, uint256 usdc, uint256 tokens);
    event AgentSet(address indexed agent, bool allowed);
    event AllowedSet(address indexed who, bool allowed);

    modifier nonReentrant() {
        require(!locked, "Vault: reentrant");
        locked = true;
        _;
        locked = false;
    }

    modifier onlyLeader() {
        require(msg.sender == leader, "Vault: only the leader");
        require(!closed, "Vault: closed");
        _;
    }

    modifier onlyTrader() {
        require(msg.sender == leader || agents[msg.sender], "Vault: only the leader or an agent");
        require(!closed, "Vault: closed");
        _;
    }

    /// @dev The implementation itself can never be initialized.
    constructor() ERC20("", "") {
        factory = address(1);
    }

    /// @notice Called once by the factory on a new clone.
    function initialize(address umbrella_, address leader_, string calldata name_, string calldata description_, VaultConfig calldata c) external {
        // The factory checks the configuration against the LIMIT_* bounds before this call.
        require(factory == address(0), "Vault: already initialized");
        factory = msg.sender;
        (posm, router, permit2) = IVaultFactoryUniswap(msg.sender).uniswap();
        name = name_;
        symbol = "VLT";
        description = description_;
        umbrella = IUmbrellaForVault(umbrella_);
        usdc = IERC20ForVault(IUmbrellaForVault(umbrella_).usdc());
        leader = leader_;
        LOCK = c.lockSeconds;
        cfg = c;
        if (c.hooks != address(0)) {
            hookFlags = IVaultHooks(c.hooks).getHookPermissions();
            require(hookFlags != 0 && hookFlags < 1024, "Vault: bad hook permissions");
        }
    }

    /// @notice The vault's configuration, fixed at creation.
    function config() external view returns (VaultConfig memory) {
        return cfg;
    }

    function _leaderShare() private view {
        require(balanceOf[leader] * 10_000 >= totalSupply * cfg.leaderMinBps, "Vault: leader below min share");
    }

    function _hook(uint16 flag) private view returns (bool) {
        return hookFlags & flag != 0;
    }

    // ------------------------------------------------------------------
    // Value
    // ------------------------------------------------------------------

    /// @notice Price at which a fund token counts: the higher of market price and
    ///         NAV when shares are issued, the lower of the two everywhere else.
    function tokenPrice(uint256 fundIndex, bool forIssue) public view returns (uint256) {
        ISubFundForVault f = ISubFundForVault(umbrella.subFunds(fundIndex));
        uint256 m = f.marketPrice();
        uint256 n = f.navPerToken();
        return (m > n) == forIssue ? m : n;
    }

    /// @notice mUSDC the vault owns: free, in its liquidity ranges (at today's pool price), and
    ///         dividends it has not collected yet. Pool fees not collected yet are not counted.
    function cashTotal() public view returns (uint256 c) {
        c = usdc.balanceOf(address(this));
        for (uint256 k = 0; k < funds.length; k++) c += _fund(funds[k]).dividendOf(address(this));
        for (uint256 k = 0; k < ranges.length; k++) {
            (, , , uint256 u, ) = VaultUniswap.position(_fp(ranges[k].fund), posm, ranges[k].pos);
            c += u;
        }
    }

    /// @notice Collects the dividends of the fund tokens the vault holds and the pool fees its
    ///         ranges have earned. Anyone can call it; deposits and withdrawals call it first.
    function collectDividends() public {
        for (uint256 k = 0; k < funds.length; k++) {
            ISubFundForVault f = _fund(funds[k]);
            if (f.dividendOf(address(this)) > 0) f.claimDividend(address(this));
        }
        for (uint256 k = 0; k < ranges.length; k++) {
            (uint256 u, uint256 t) = VaultUniswap.decrease(_fp(ranges[k].fund), posm, ranges[k].pos, 0, false);
            if (u > 0 || t > 0) emit FeesCollected(ranges[k].fund, ranges[k].pos, u, t);
        }
    }

    /// @notice Tokens of one sub-fund the vault owns: free and in its liquidity ranges.
    function tokensTotal(uint256 fundIndex) public view returns (uint256 t) {
        t = _token(fundIndex).balanceOf(address(this));
        for (uint256 k = 0; k < ranges.length; k++) {
            if (ranges[k].fund != fundIndex) continue;
            (, , , , uint256 a) = VaultUniswap.position(_fp(fundIndex), posm, ranges[k].pos);
            t += a;
        }
    }

    function _value(bool forIssue) private view returns (uint256 v) {
        v = cashTotal();
        for (uint256 k = 0; k < funds.length; k++) {
            v += (tokensTotal(funds[k]) * tokenPrice(funds[k], forIssue)) / ONE;
        }
    }

    /// @notice Everything the vault owns, in mUSDC, tokens at the lower of market and NAV.
    function value() public view returns (uint256) {
        return _value(false);
    }

    /// @notice Value of one share in mUSDC (1.000000 before the first deposit).
    function sharePrice() public view returns (uint256) {
        return totalSupply == 0 ? ONE : (_value(false) * ONE) / totalSupply;
    }

    /// @notice What a new share costs: tokens at the higher of market and NAV.
    function issuePrice() public view returns (uint256) {
        return totalSupply == 0 ? ONE : (_value(true) * ONE + totalSupply - 1) / totalSupply;
    }

    // ERC-4626 views
    function asset() external view returns (address) {
        return address(usdc);
    }

    function totalAssets() external view returns (uint256) {
        return _value(false);
    }

    function convertToShares(uint256 assets) external view returns (uint256) {
        return (assets * ONE) / issuePrice();
    }

    function convertToAssets(uint256 shareAmount) external view returns (uint256) {
        return (shareAmount * sharePrice()) / ONE;
    }

    // ------------------------------------------------------------------
    // Deposits and redemptions
    // ------------------------------------------------------------------

    /// @dev The factory moves the leader's first deposit in before calling this.
    function init(uint256 usdcAmount) external {
        require(msg.sender == factory && totalSupply == 0, "Vault: only the factory, once");
        require(cfg.depositCap == 0 || usdcAmount <= cfg.depositCap, "Vault: above the deposit cap");
        _issue(leader, usdcAmount, usdcAmount);
    }

    /// @notice Pay mUSDC in and get shares at issuePrice().
    function deposit(uint256 usdcAmount, uint256 minShares) external nonReentrant returns (uint256 minted) {
        require(!closed, "Vault: closed");
        require(usdcAmount >= cfg.minDeposit, "Vault: below the minimum deposit");
        require(!cfg.allowlist || msg.sender == leader || allowed[msg.sender], "Vault: not on the allowlist");
        if (_hook(HOOK_BEFORE_DEPOSIT)) IVaultHooks(cfg.hooks).beforeDeposit(msg.sender, usdcAmount);
        collectDividends();
        uint256 v = _value(true);
        require(v > 0 && totalSupply > 0, "Vault: no value");
        require(cfg.depositCap == 0 || _value(false) + usdcAmount <= cfg.depositCap, "Vault: above the deposit cap");
        minted = (usdcAmount * totalSupply) / v;
        require(minted > 0 && minted >= minShares, "Vault: too few shares");
        require(usdc.transferFrom(msg.sender, address(this), usdcAmount), "Vault: transfer failed");
        _issue(msg.sender, minted, usdcAmount);
        _leaderShare();
        if (_hook(HOOK_AFTER_DEPOSIT)) IVaultHooks(cfg.hooks).afterDeposit(msg.sender, usdcAmount, minted);
    }

    function _issue(address to, uint256 amount, uint256 paid) private {
        _mint(to, amount);
        basis[to] += paid;
        unlockAt[to] = block.timestamp + LOCK;
        emit Deposited(to, paid, amount);
    }

    /// @dev Shares can be passed on. What was paid for them and their lock go with
    ///      them; the leader's shares stay with the leader while the vault is open.
    function _beforeMove(address from, address to, uint256 amount) internal override {
        if (from == address(0) || to == address(0) || from == to) return;
        require(from != leader || closed, "Vault: leader shares locked");
        require(!cfg.allowlist || to == leader || allowed[to], "Vault: receiver not allowed");
        uint256 part = (basis[from] * amount) / balanceOf[from];
        basis[from] -= part;
        basis[to] += part;
        if (unlockAt[from] > unlockAt[to]) unlockAt[to] = unlockAt[from];
    }

    /// @notice Withdraw: give shares back and receive mUSDC. You get your fraction of
    ///         the vault's cash, and the same fraction of every position is sold in
    ///         the pool for you, down to NAV -55% at most. What the pool does not take
    ///         comes as tokens. A depositor's profit is shared with the leader first
    ///         (10%, in shares).
    function redeem(uint256 shareAmount, uint256 minUsdcOut)
        external
        nonReentrant
        returns (uint256 usdcOut)
    {
        require(shareAmount > 0 && shareAmount <= balanceOf[msg.sender], "Vault: not your shares");
        require(closed || block.timestamp >= unlockAt[msg.sender], "Vault: deposit still locked");
        // Redeem hooks are told, never asked: a hook cannot keep depositors' money in the vault.
        if (_hook(HOOK_BEFORE_REDEEM)) try IVaultHooks(cfg.hooks).beforeRedeem{gas: 200_000}(msg.sender, shareAmount) {} catch {}
        collectDividends();

        uint256 supply = totalSupply;
        uint256 burned = shareAmount;
        {
            uint256 part = (basis[msg.sender] * shareAmount) / balanceOf[msg.sender];
            uint256 feeShares = 0;
            if (msg.sender != leader) {
                uint256 worth = (_value(false) * shareAmount) / supply;
                if (worth > part) {
                    uint256 fee = ((worth - part) * cfg.profitShareBps) / 10_000;
                    feeShares = (shareAmount * fee) / worth;
                    basis[leader] += fee;
                }
            }
            basis[msg.sender] -= part;
            burned = shareAmount - feeShares;
            if (feeShares > 0) {
                balanceOf[msg.sender] -= feeShares;
                balanceOf[leader] += feeShares;
                emit Transfer(msg.sender, leader, feeShares);
            }
            emit Redeemed(msg.sender, shareAmount, feeShares, 0);
        }

        // The fraction burned / supply of every asset: free balances, then the same fraction of
        // every liquidity range taken out of the pool (fees were collected above, so a range
        // returns only its own mUSDC and tokens).
        uint256 n = funds.length;
        uint256[] memory owed = new uint256[](n);
        usdcOut = (usdc.balanceOf(address(this)) * burned) / supply;
        for (uint256 k = 0; k < n; k++) owed[k] = (_token(funds[k]).balanceOf(address(this)) * burned) / supply;
        for (uint256 r = 0; r < ranges.length; r++) {
            address fp = _fp(ranges[r].fund);
            (, , uint128 liq, , ) = VaultUniswap.position(fp, posm, ranges[r].pos);
            uint128 part = uint128((uint256(liq) * burned) / supply);
            if (part == 0) continue;
            (uint256 u, uint256 t) = VaultUniswap.decrease(fp, posm, ranges[r].pos, part, false);
            usdcOut += u;
            for (uint256 k = 0; k < n; k++) if (funds[k] == ranges[r].fund) owed[k] += t;
        }
        _burn(msg.sender, burned);
        if (msg.sender == leader && !closed) {
            _leaderShare();
        }

        // Sell the positions' part in the pool; what is not taken goes out as tokens.
        for (uint256 k = 0; k < n; k++) {
            if (owed[k] == 0) continue;
            // Sold through Uniswap's router in one go; if that would take the price below the vault's
            // band, the sale is undone and the tokens go out as they are.
            try this.sellOwed(funds[k], owed[k]) returns (uint256 got) {
                usdcOut += got;
            } catch {
                require(_token(funds[k]).transfer(msg.sender, owed[k]), "Vault: transfer failed");
            }
        }
        require(usdcOut >= minUsdcOut, "Vault: below minUsdcOut");
        if (usdcOut > 0) require(usdc.transfer(msg.sender, usdcOut), "Vault: transfer failed");
        if (_hook(HOOK_AFTER_REDEEM)) try IVaultHooks(cfg.hooks).afterRedeem{gas: 200_000}(msg.sender, shareAmount, usdcOut) {} catch {}
    }

    /// @dev Part of a withdrawal: the vault sells a depositor's share of its tokens. Only the vault calls it.
    function sellOwed(uint256 fundIndex, uint256 amount) external returns (uint256 got) {
        require(msg.sender == address(this), "Vault: only the vault");
        address fp = _fp(fundIndex);
        (got, ) = VaultUniswap.swap(fp, router, permit2, false, amount, 0);
        // a withdrawal never sells below the band, or below NAV -55% when the vault has none: past that the
        // depositor gets the tokens instead of a fire sale
        require(VaultUniswap.price(fp) >= _sellFloor(fundIndex), "Vault: price beyond band");
    }

    /// @notice With an allowlist: the leader allows addresses to deposit and hold shares, or takes that back.
    ///         Shares already held stay withdrawable.
    function setAllowed(address[] calldata who, bool ok) external onlyLeader {
        for (uint256 k = 0; k < who.length; k++) {
            allowed[who[k]] = ok;
            emit AllowedSet(who[k], ok);
        }
    }

    /// @notice The leader lets another address trade for the vault, or ends that.
    function setAgent(address agent, bool allowed) external onlyLeader {
        agents[agent] = allowed;
        emit AgentSet(agent, allowed);
    }

    // ------------------------------------------------------------------
    // Trading: the leader, in this umbrella's pools only
    // ------------------------------------------------------------------

    function _fund(uint256 fundIndex) private view returns (ISubFundForVault) {
        return ISubFundForVault(umbrella.subFunds(fundIndex));
    }

    function _token(uint256 fundIndex) private view returns (IERC20ForVault) {
        return IERC20ForVault(_fund(fundIndex).token());
    }

    function _cap(uint256 fundIndex) private view returns (uint256) {
        if (cfg.maxPremiumBps == type(uint16).max) return type(uint256).max;
        return (_fund(fundIndex).navPerToken() * (10_000 + cfg.maxPremiumBps)) / 10_000;
    }

    function _floor(uint256 fundIndex) private view returns (uint256) {
        return cfg.maxDiscountBps == type(uint16).max ? 0 : _sellFloor(fundIndex);
    }

    /// @dev The band's floor; for a withdrawal without a band, NAV -55%.
    function _sellFloor(uint256 fundIndex) private view returns (uint256) {
        uint256 d = cfg.maxDiscountBps == type(uint16).max ? 5500 : cfg.maxDiscountBps;
        return (_fund(fundIndex).navPerToken() * (10_000 - d)) / 10_000;
    }

    function _track(uint256 fundIndex) private {
        if (hasFund[fundIndex]) return;
        require(cfg.fundMask == 0 || (fundIndex < 64 && (cfg.fundMask >> fundIndex) & 1 == 1), "Vault: sub-fund not allowed");
        require(funds.length < MAX_FUNDS, "Vault: too many sub-funds");
        hasFund[fundIndex] = true;
        funds.push(fundIndex);
    }

    /// @notice Buy tokens of one sub-fund through Uniswap's Universal Router. Uniswap's swaps have no
    ///         price limit, so the whole trade is undone if it leaves the pool's price above `limitPrice`
    ///         (0 = none) or above the vault's band (NAV + maxPremiumBps). `minTokenOut` as on Uniswap.
    function buy(uint256 fundIndex, uint256 usdcIn, uint256 minTokenOut, uint256 limitPrice)
        external
        onlyTrader
        nonReentrant
        returns (uint256 tokenOut, uint256 spent)
    {
        _track(fundIndex);
        if (_hook(HOOK_BEFORE_TRADE)) IVaultHooks(cfg.hooks).beforeTrade(msg.sender, fundIndex, true, usdcIn, limitPrice);
        address fp = _fp(fundIndex);
        (tokenOut, spent) = VaultUniswap.swap(fp, router, permit2, true, usdcIn, minTokenOut);
        uint256 px = VaultUniswap.price(fp);
        require(px <= _cap(fundIndex) && (limitPrice == 0 || px <= limitPrice), "Vault: price beyond limit");
        emit Traded(fundIndex, true, tokenOut, spent);
        if (_hook(HOOK_AFTER_TRADE)) IVaultHooks(cfg.hooks).afterTrade(msg.sender, fundIndex, true, tokenOut, spent);
    }

    /// @notice Sell tokens of one sub-fund through Uniswap's Universal Router; undone if it leaves the
    ///         pool's price below `limitPrice` (0 = none) or below the vault's band (NAV - maxDiscountBps).
    function sell(uint256 fundIndex, uint256 tokenIn, uint256 minUSDCOut, uint256 limitPrice)
        external
        onlyTrader
        nonReentrant
        returns (uint256 usdcOut, uint256 sold)
    {
        _track(fundIndex);
        if (_hook(HOOK_BEFORE_TRADE)) IVaultHooks(cfg.hooks).beforeTrade(msg.sender, fundIndex, false, tokenIn, limitPrice);
        address fp = _fp(fundIndex);
        (usdcOut, sold) = VaultUniswap.swap(fp, router, permit2, false, tokenIn, minUSDCOut);
        uint256 px = VaultUniswap.price(fp);
        require(px >= _floor(fundIndex) && px >= limitPrice, "Vault: price beyond limit");
        emit Traded(fundIndex, false, sold, usdcOut);
        if (_hook(HOOK_AFTER_TRADE)) IVaultHooks(cfg.hooks).afterTrade(msg.sender, fundIndex, false, usdcOut, sold);
    }

    // ------------------------------------------------------------------
    // Liquidity: the leader provides ranges in the pools, like an LP manager
    // ------------------------------------------------------------------

    function _fp(uint256 fundIndex) private view returns (address) {
        return _fund(fundIndex).pool();
    }

    /// @notice Put vault mUSDC and/or tokens into a price range of a sub-fund's Uniswap v4 pool, as a
    ///         position NFT in Uniswap's PositionManager owned by the vault. It earns the pool's fee. A range below the price holds mUSDC and
    ///         buys as the price falls; above it holds tokens and sells as it rises. The whole
    ///         range must lie between NAV -55% and NAV +5%, the same bounds as the vault's trades:
    ///         a range can never buy above NAV +5% or sell below NAV -55%. What the range does not
    ///         need stays in the vault. At most 8 ranges at a time.
    /// @param pool 0 = the fund's own pool; else another v4 pool of the same pair: fee | tickSpacing << 24 | hooks << 48.
    ///        priceLow 0 and priceHigh type(uint256).max: full range.
    function addLiquidity(uint256 fundIndex, uint256 pool, uint256 usdcMax, uint256 tokensMax, uint256 priceLow, uint256 priceHigh)
        external
        onlyTrader
        nonReentrant
        returns (uint256 pos)
    {
        require(priceLow >= _floor(fundIndex) && priceHigh <= _cap(fundIndex), "Vault: outside band");
        require(pool == 0 || (cfg.poolPolicy > 0 && (pool >> 48 == 0 || cfg.poolPolicy > 1)), "Vault: pool not allowed");
        require(ranges.length < cfg.maxRanges, "Vault: too many ranges");
        _track(fundIndex);
        if (_hook(HOOK_BEFORE_ADD_LIQUIDITY)) IVaultHooks(cfg.hooks).beforeAddLiquidity(msg.sender, fundIndex, usdcMax, tokensMax, priceLow, priceHigh);
        uint256 uIn;
        uint256 tIn;
        (pos, uIn, tIn) = VaultUniswap.mint(VaultUniswap.MintArgs(_fp(fundIndex), posm, permit2, pool, usdcMax, tokensMax, priceLow, priceHigh));
        ranges.push(Range(uint64(fundIndex), uint192(pos)));
        emit RangeAdded(fundIndex, pos, priceLow, priceHigh, uIn, tIn);
        if (_hook(HOOK_AFTER_ADD_LIQUIDITY)) IVaultHooks(cfg.hooks).afterAddLiquidity(msg.sender, fundIndex, pos, uIn, tIn);
    }

    /// @notice Take liquidity out of one of the vault's ranges (fees included): `liquidity` of
    ///         it, or all of it with type(uint128).max. A range emptied completely is dropped.
    function removeLiquidity(uint256 rangeIndex, uint128 liquidity) external onlyTrader nonReentrant {
        Range memory r = ranges[rangeIndex];
        if (_hook(HOOK_BEFORE_REMOVE_LIQUIDITY)) IVaultHooks(cfg.hooks).beforeRemoveLiquidity(msg.sender, rangeIndex, liquidity);
        address fp = _fp(r.fund);
        (, , uint128 liq, , ) = VaultUniswap.position(fp, posm, r.pos);
        if (liquidity > liq) liquidity = liq;
        // All of it: the position NFT is burned, as Uniswap's BURN_POSITION does.
        (uint256 u, uint256 t) = VaultUniswap.decrease(fp, posm, r.pos, liquidity, liquidity == liq);
        emit RangeRemoved(r.fund, r.pos, u, t);
        if (liquidity == liq) {
            ranges[rangeIndex] = ranges[ranges.length - 1];
            ranges.pop();
        }
        if (_hook(HOOK_AFTER_REMOVE_LIQUIDITY)) IVaultHooks(cfg.hooks).afterRemoveLiquidity(msg.sender, rangeIndex, u, t);
    }

    /// @notice Add to one of the vault's positions on its own ticks (Uniswap's INCREASE_LIQUIDITY).
    function increaseLiquidity(uint256 rangeIndex, uint256 usdcMax, uint256 tokensMax) external onlyTrader nonReentrant {
        Range memory r = ranges[rangeIndex];
        if (_hook(HOOK_BEFORE_ADD_LIQUIDITY)) IVaultHooks(cfg.hooks).beforeAddLiquidity(msg.sender, r.fund, usdcMax, tokensMax, 0, 0);
        (uint256 u, uint256 t) = VaultUniswap.increase(_fp(r.fund), posm, permit2, r.pos, usdcMax, tokensMax);
        emit RangeIncreased(r.fund, r.pos, u, t);
        if (_hook(HOOK_AFTER_ADD_LIQUIDITY)) IVaultHooks(cfg.hooks).afterAddLiquidity(msg.sender, r.fund, r.pos, u, t);
    }

    /// @notice The leader ends the vault once every position is sold and every range is out:
    ///         trading and deposits stop, everyone withdraws their share of the cash without a lock.
    function close() external onlyLeader nonReentrant {
        require(ranges.length == 0, "Vault: liquidity open");
        for (uint256 k = 0; k < funds.length; k++) require(tokensTotal(funds[k]) < ONE, "Vault: tokens held");
        closed = true;
        emit Closed();
    }

    // ------------------------------------------------------------------
    // Views for the dashboard
    // ------------------------------------------------------------------

    function info()
        external
        view
        returns (
            string memory name_,
            string memory description_,
            address leader_,
            bool closed_,
            uint256 totalShares_,
            uint256 value_,
            uint256 sharePrice_,
            uint256 issuePrice_,
            uint256 cash_,
            uint256 leaderShares_,
            uint256 lock_
        )
    {
        return (name, description, leader, closed, totalSupply, value(), sharePrice(), issuePrice(), cashTotal(), balanceOf[leader], LOCK);
    }

    /// @notice Sub-funds the vault is in: index, tokens owned, price they count at.
    function positions() external view returns (uint256[] memory index, uint256[] memory tokens, uint256[] memory prices) {
        uint256 n = funds.length;
        index = new uint256[](n);
        tokens = new uint256[](n);
        prices = new uint256[](n);
        for (uint256 k = 0; k < n; k++) {
            index[k] = funds[k];
            tokens[k] = tokensTotal(funds[k]);
            prices[k] = tokenPrice(funds[k], false);
        }
    }

    /// @notice The vault's liquidity ranges: sub-fund, position number, price range, liquidity,
    ///         and the mUSDC and tokens each holds at today's price.
    function liquidityRanges()
        external
        view
        returns (uint256[] memory fundIndex, uint256[] memory pos, uint256[] memory low, uint256[] memory high, uint256[] memory liq, uint256[] memory usdcAmt, uint256[] memory tokenAmt)
    {
        uint256 n = ranges.length;
        fundIndex = new uint256[](n);
        pos = new uint256[](n);
        low = new uint256[](n);
        high = new uint256[](n);
        liq = new uint256[](n);
        usdcAmt = new uint256[](n);
        tokenAmt = new uint256[](n);
        for (uint256 k = 0; k < n; k++) {
            fundIndex[k] = ranges[k].fund;
            pos[k] = ranges[k].pos;
            uint128 l;
            (low[k], high[k], l, usdcAmt[k], tokenAmt[k]) = VaultUniswap.position(_fp(ranges[k].fund), posm, ranges[k].pos);
            liq[k] = l;
        }
    }

    /// @notice One depositor: shares, what they are worth, what was paid in, when they unlock.
    function position(address who) external view returns (uint256 shares_, uint256 worth, uint256 paidIn, uint256 unlock) {
        shares_ = balanceOf[who];
        worth = totalSupply == 0 ? 0 : (value() * shares_) / totalSupply;
        return (shares_, worth, basis[who], unlockAt[who]);
    }
}

/// @title VaultFactory: anyone opens a vault for this umbrella, with its own configuration
contract VaultFactory {
    uint256 public constant MIN_FIRST_DEPOSIT = 100e6; // the leader's own money, 100 mUSDC

    address public immutable umbrella;
    /// @notice The Vault every new vault is a clone of.
    address public immutable implementation;
    uint256 public immutable LOCK; // default lock: 86_400 (one day) in production, short in the demo
    Vault[] public vaults;

    event VaultCreated(address indexed vault, address indexed leader, string name);

    address public immutable positionManager;
    address public immutable universalRouter;
    address public immutable permit2;

    /// @param uniswap_ Uniswap's v4 PositionManager, Universal Router and Permit2 on this chain.
    constructor(address umbrella_, address implementation_, uint256 lockSeconds, address[3] memory uniswap_) {
        umbrella = umbrella_;
        implementation = implementation_;
        (positionManager, universalRouter, permit2) = (uniswap_[0], uniswap_[1], uniswap_[2]);
        LOCK = lockSeconds;
    }

    /// @notice The configuration of a vault opened with create(): Hyperliquid's terms.
    function defaultConfig() public view returns (VaultConfig memory) {
        return VaultConfig(1000, 500, uint32(LOCK), type(uint16).max, type(uint16).max, 8, 0, 0, 1e6, false, address(0), 1);
    }

    /// @notice Open a vault with the default configuration and become its leader.
    function create(string calldata name, string calldata description, uint256 usdcAmount) external returns (Vault) {
        return _create(name, description, usdcAmount, defaultConfig());
    }

    /// @notice Open a vault with your own configuration (see VaultConfig) and become its leader.
    function createWithConfig(string calldata name, string calldata description, uint256 usdcAmount, VaultConfig calldata c)
        external
        returns (Vault)
    {
        return _create(name, description, usdcAmount, c);
    }

    function _create(string calldata name, string calldata description, uint256 usdcAmount, VaultConfig memory c)
        private
        returns (Vault vault)
    {
        require(bytes(name).length > 0 && bytes(name).length <= 32, "Vaults: name 1 to 32 characters");
        require(bytes(description).length <= 140, "Vaults: description up to 140 characters");
        require(usdcAmount >= MIN_FIRST_DEPOSIT, "Vaults: first deposit below 100 mUSDC");
        require(c.profitShareBps <= 5000, "Vaults: profit share above 50%");
        require(c.leaderMinBps >= 100 && c.leaderMinBps <= 5000, "Vaults: leader share 1% to 50%");
        require(c.lockSeconds <= 30 days, "Vaults: lock above 30 days");
        require(c.maxDiscountBps <= 10_000 || c.maxDiscountBps == type(uint16).max, "Vaults: discount above 100%");
        require(c.poolPolicy <= 2, "Vaults: pool policy 0 to 2");
        require(c.maxRanges >= 1 && c.maxRanges <= 8, "Vaults: 1 to 8 positions");
        require(c.minDeposit >= 1e6, "Vaults: minimum deposit below 1");
        vault = Vault(_clone(implementation));
        vault.initialize(umbrella, msg.sender, name, description, c);
        require(
            IERC20ForVault(IUmbrellaForVault(umbrella).usdc()).transferFrom(msg.sender, address(vault), usdcAmount),
            "Vaults: usdc transfer failed"
        );
        vault.init(usdcAmount);
        vaults.push(vault);
        emit VaultCreated(address(vault), msg.sender, name);
    }

    function count() external view returns (uint256) {
        return vaults.length;
    }

    function uniswap() external view returns (address, address, address) {
        return (positionManager, universalRouter, permit2);
    }

    /// @dev EIP-1167 minimal proxy: a 45-byte contract that delegates every call to `impl`.
    function _clone(address impl) private returns (address inst) {
        assembly {
            let ptr := mload(0x40)
            mstore(ptr, 0x3d602d80600a3d3981f3363d3d373d3d3d363d73000000000000000000000000)
            mstore(add(ptr, 0x14), shl(0x60, impl))
            mstore(add(ptr, 0x28), 0x5af43d82803e903d91602b57fd5bf30000000000000000000000000000000000)
            inst := create(0, ptr, 0x37)
        }
        require(inst != address(0), "Vaults: clone failed");
    }
}
