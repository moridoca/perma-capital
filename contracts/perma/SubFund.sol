// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "./FundToken.sol";
import "./GPVesting.sol";
import "../pool/FundPool.sol";

interface IERC20Like {
    function balanceOf(address) external view returns (uint256);
    function approve(address spender, uint256 value) external returns (bool);
    function transfer(address to, uint256 value) external returns (bool);
    function transferFrom(address from, address to, uint256 value) external returns (bool);
}

interface IComponentDeployer {
    function deploy(string calldata name, string calldata symbol, address usdc, uint256 yearSeconds, address manager)
        external
        returns (address token, address pool, address vesting);
}

/// @title SubFund - one permanent-capital sub-fund under the umbrella
/// @notice Issued once, never wound up. There are no capital calls, no
///         redemptions and no distributions: profits stay in the fund and
///         raise NAV per token. Holders exit by selling in the fund's
///         Uniswap v4 pool, at whatever price the market pays.
///
///         What the code enforces (no manager discretion):
///           - primary sale at a fixed $1.00, hard-capped
///           - at the close, 5% of the sale cash plus new tokens of equal value
///             as the fund's liquidity in a plain Uniswap v4 pool: 75% concentrated
///             between $0.80 and $1.25, 25% as a backstop from $0.20 to $5.00; the
///             fund has no function to take it out of the pool.
///             Anyone else can add liquidity to the same pool. There is no NAV
///             anchor: the pool's price is the market price
///           - at every revaluation the core range is recentered in the same
///             transaction: the fund's tokens only on offer at or above max(market,
///             NAV), its mUSDC only bidding at or below min(market, NAV). The fund
///             never sells below NAV nor buys above it, so a known NAV jump cannot be
///             arbitraged against its own liquidity
///           - fees of the fund's liquidity: first they top its liquidity up to 10% of
///             net assets (5% mUSDC + 5% tokens, the shape at launch); only what is
///             above that goes into the surplus pot
///           - new tokens only in the amount holders approved (at most 10% of
///             eligible supply per vote, 20% per year, lapsing after a quarter),
///             offered in the pool just above the market and only while the market
///             is at or above NAV per token: never sold below either
///           - management fee paid in tokens: 2% of initial supply per year,
///             10-year lifetime cap, each tranche locked for one year
///           - a surplus pot (fees above the liquidity target) that pays for
///             buybacks and dividends; both only when the GP proposes them and
///             holders approve. A buyback pays at most NAV per token on average
///           - the GP is the manager for good: holders cannot replace him; he can
///             move the role to a new wallet of his own in two steps
///
///         What stays a trust assumption: the value of off-chain investments is
///         reported by the GP (investedValue). NAV is a reported number; it
///         moves no price.
contract SubFund {
    uint256 private constant ONE = 1e6; // 1 token and $1.00, both 6 decimals

    // --- primary sale ---
    uint256 public constant IPO_PRICE = 1e6;          // $1.00 per token
    uint256 public constant SALE_CAP = 9_500_000e6;   // tokens sold to investors
    uint256 public constant RESERVE_BPS = 500;        // fund liquidity in the pool: 5% of the sale cash (plus tokens of equal value)
    uint256 public constant LIQUIDITY_TARGET_BPS = 1000; // fees top the fund's liquidity up to 10% of net assets (5% + 5%)

    // --- the Uniswap v4 pool ---
    uint24 public constant POOL_FEE = 3000;           // 0.30% per trade, earned by whoever provides liquidity
    int24 public constant TICK_SPACING = 60;          // about 0.6% between usable price steps
    uint256 public constant SEED_LOW = 800_000;       // the fund's core range: $0.80 ...
    uint256 public constant SEED_HIGH = 1_250_000;    // ... to $1.25, with 75% of the seed
    uint256 public constant SEED_CORE_BPS = 7500;
    uint256 public constant WIDE_LOW = 200_000;       // the rest as a backstop from $0.20 ...
    uint256 public constant WIDE_HIGH = 5_000_000;    // ... to $5.00, so the pool never runs dry
    int24 public constant ISSUE_WIDTH = 600;          // new tokens are offered over about 6% above the market

    // --- issuance ---
    uint256 public constant MAX_ISSUE_BPS = 1000;     // one approval: at most 10% of eligible supply
    uint256 public constant ANNUAL_ISSUE_BPS = 2000;  // at most 20% of outstanding supply issued per year

    // --- management fee (in tokens, no NAV input needed) ---
    uint256 public constant FEE_BPS_PER_YEAR = 200;   // 2% of initial supply per year
    uint256 public constant FEE_YEARS_CAP = 10;       // fee minting stops for good after 10 tranches

    // --- what a holder vote can be about ---
    uint8 public constant KIND_ISSUANCE = 0; // new tokens, offered in the pool
    uint8 public constant KIND_BUYBACK = 1;  // mUSDC from the surplus for buying back and burning
    uint8 public constant KIND_DIVIDEND = 2; // mUSDC from the surplus paid to holders

    // --- governance ---
    uint256 public constant APPROVAL_THRESHOLD_BPS = 5000; // a holder vote passes with more than 50% of eligible supply
    uint256 public constant MAX_DEPLOY_BPS = 2500;    // one deployment: at most 25% of net assets, after a waiting period holders can veto
    uint256 public constant VETO_THRESHOLD_BPS = 3333; // a third of eligible supply blocks a deployment
    uint256 public constant MAX_MARK_BPS = 2000;      // marks move the portfolio value by at most 20% of net assets per voting period

    string public name;
    IERC20Like public immutable usdc;
    FundToken public immutable token;
    FundPool public immutable pool;
    GPVesting public immutable vesting;

    /// @notice Length of one "year" in seconds. 365 days in production;
    ///         the demo deploys with a short value so fee, vesting and
    ///         voting periods can be shown live.
    uint256 public immutable YEAR;

    /// @notice How long a GP-removal vote stays open (7 days in production).
    uint256 public immutable VOTING_PERIOD;

    address public gp;
    /// @notice A new wallet the GP has named for himself; it becomes the GP when it accepts.
    address public pendingGP;

    // sale state
    bool public saleClosed;
    uint256 public sold;
    uint256 public initialSupply;

    // portfolio state
    uint256 public investedValue; // GP-reported value of off-chain investments (mUSDC, 6 decimals)

    // fee state
    uint256 public feeTranchesMinted;
    uint256 public lastFeeMint;

    // surplus: the fees the fund's liquidity earns, part of vault cash, kept apart from
    // the money the GP invests. Buybacks and dividends are paid from it only.
    uint256 public surplus;
    uint256 public buybackApproved;  // mUSDC holders have approved for buybacks
    uint256 public dividendApproved; // mUSDC holders have approved for dividends

    // dividends: cumulative mUSDC per token (scaled by 1e18) and each holder's position in it
    uint256 public dividendPerToken;
    uint256 public dividendsUnclaimed; // declared and not yet collected; no longer part of net assets
    mapping(address => uint256) private dividendSeen;
    mapping(address => uint256) private dividendOwed;

    // issuance state: what holders have approved and is not offered in the pool yet
    uint256 public issuanceApproved;
    uint256 public issuanceExpiry;   // approvals lapse at this time (a quarter of a year after the vote)
    uint256 public issuedInYear;     // new tokens offered since issueYearStart
    uint256 public issueYearStart;
    uint256[] public issuePositions; // the pool positions holding new tokens on offer

    uint256 public issueProposalId;
    uint256 public issueProposed;   // amount asked for in the running vote: tokens, or mUSDC for buyback and dividend
    uint8 public issueKind;         // what the running or last vote is about
    uint256 public issueDeadline;
    uint256 public issueYes;
    mapping(uint256 => mapping(address => uint256)) public issueEscrow;

    // capital deployment: queued, executable after VOTING_PERIOD unless holders veto (audit H-01)
    uint256 public deployId;
    address public deployTo;
    uint256 public deployAmount;    // 0 = nothing queued
    uint256 public deployReadyAt;
    uint256 public deployVeto;
    mapping(uint256 => mapping(address => uint256)) public vetoEscrow;

    // mark limit: how far marks moved the portfolio value in the current window (audit M-01)
    uint256 public markWindowStart;
    uint256 public markBase;        // net assets when the window opened
    uint256 public markUsed;
    uint256 private _escrowTotal; // voting tokens the fund holds for their owners


    event Purchased(address indexed investor, uint256 tokens);
    event SaleClosed(uint256 sold, uint256 liquidityTokens, uint256 liquidityUSDC);
    event TokensIssued(uint256 tokens, uint256 stillApproved);
    event IssueOffered(uint256 indexed position, uint256 tokens);
    event IssueHarvested(uint256 indexed position, uint256 usdc, uint256 unsoldBurned);
    event FeesCollected(uint256 usdc, uint256 tokensBurned);
    event LiquidityToppedUp(uint256 usdc, uint256 liquidityValue, uint256 target);
    event CapitalDeployed(address indexed to, uint256 amount, string memo);
    event DeploymentQueued(uint256 indexed id, address indexed to, uint256 amount, uint256 readyAt, string memo);
    event DeploymentVetoed(uint256 indexed id, address indexed holder, uint256 tokens);
    event DeploymentDropped(uint256 indexed id, bool vetoed);
    event ProceedsReturned(address indexed from, uint256 amount, uint256 newInvestedValue);
    event InvestmentsMarked(uint256 oldValue, uint256 newValue, string memo);
    event NAVUpdated(uint256 navPerToken, uint256 marketPrice, uint256 timestamp);
    event ManagementFeeMinted(uint256 tranche, uint256 tokens);
    event BuybackExecuted(address indexed caller, uint256 usdcSpent, uint256 tokensBurned, uint256 priceAfter);
    event IssuanceProposed(uint256 indexed id, uint256 tokens, uint256 deadline);
    event Proposed(uint256 indexed id, uint8 kind, uint256 amount, uint256 deadline);
    event Approved(uint256 indexed id, uint8 kind, uint256 amount);
    event SurplusAdded(uint256 usdc, uint256 surplus);
    event DividendPaid(uint256 usdc, uint256 perTokenE18);
    event DividendClaimed(address indexed holder, uint256 usdc);
    event IssuanceVoted(uint256 indexed id, address indexed voter, uint256 tokens);
    event IssuanceApproved(uint256 indexed id, uint256 tokens, uint256 approvedNow);
    event GPKeyProposed(address indexed current, address indexed next);
    event GPKeyChanged(address indexed oldKey, address indexed newKey);

    modifier onlyGP() {
        require(msg.sender == gp, "Fund: only GP");
        _;
    }


    /// @param components Helper that deploys token, pool contract and vesting for this
    ///        fund. Keeping that bytecode out of this contract is what keeps
    ///        every contract below the 24 KB size limit (EIP-170).
    constructor(
        string memory name_,
        string memory symbol_,
        address usdc_,
        address gp_,
        uint256 yearSeconds,
        uint256 votingSeconds,
        address components,
        address manager
    ) {
        require(yearSeconds >= 52 && votingSeconds > 0, "Fund: bad periods");
        name = name_;
        usdc = IERC20Like(usdc_);
        gp = gp_;
        YEAR = yearSeconds;
        VOTING_PERIOD = votingSeconds;
        (address t, address p, address v) =
            IComponentDeployer(components).deploy(name_, symbol_, usdc_, yearSeconds, manager);
        token = FundToken(t);
        pool = FundPool(p);
        vesting = GPVesting(v);
    }

    // ==================================================================
    // 1. Primary sale
    // ==================================================================

    /// @notice Buy tokens at $1.00 each. Approve mUSDC to this contract first.
    function buy(uint256 tokenAmount) external {
        require(!saleClosed, "Fund: sale closed");
        require(tokenAmount > 0, "Fund: zero amount");
        require(sold + tokenAmount <= SALE_CAP, "Fund: exceeds sale cap");
        sold += tokenAmount;
        require(usdc.transferFrom(msg.sender, address(this), (tokenAmount * IPO_PRICE) / ONE), "Fund: payment failed");
        token.mint(msg.sender, tokenAmount);
        emit Purchased(msg.sender, tokenAmount);
    }

    /// @notice Close the sale and open the market: create the Uniswap v4 pool at the
    ///         IPO price and put the fund's liquidity in it. The GP can close any time;
    ///         anyone can close once sold out.
    function closeSale() external {
        require(!saleClosed, "Fund: sale closed");
        require(sold >= 100 * ONE, "Fund: nothing sold");
        require(msg.sender == gp || sold == SALE_CAP, "Fund: only GP before sell-out");
        saleClosed = true;

        // Permanent fund liquidity: 5% of the sale cash and new tokens of equal value,
        // 75% concentrated between $0.80 and $1.25 and 25% as a wide backstop from $0.20
        // to $5.00 (without it, a seller who takes the core range out would find no
        // buyer at all). The fund has no function to take any of it out again.
        // The tokens are the fund's own until buyers take them above $1.00; they do
        // not count as outstanding while they sit in the pool.
        uint256 liqUSDC = (((sold * RESERVE_BPS) / 10_000) * IPO_PRICE) / ONE;
        uint256 liqTokens = (liqUSDC * ONE) / IPO_PRICE;
        token.mint(address(this), liqTokens);
        pool.createPool(POOL_FEE, TICK_SPACING, IPO_PRICE);
        uint256 coreU = (liqUSDC * SEED_CORE_BPS) / 10_000;
        uint256 coreT = (liqTokens * SEED_CORE_BPS) / 10_000;
        usdc.approve(address(pool), liqUSDC);
        token.approve(address(pool), liqTokens);
        pool.track(pool.seed(coreU, coreT, SEED_LOW, SEED_HIGH));
        pool.seed(liqUSDC - coreU, liqTokens - coreT, WIDE_LOW, WIDE_HIGH);
        _burnSpare();

        initialSupply = sold;
        lastFeeMint = block.timestamp;
        emit SaleClosed(sold, liqTokens, liqUSDC);
        _emitNAV();
    }

    // ==================================================================
    // 2. Portfolio and NAV
    // ==================================================================

    /// @notice Step 1: the GP announces an investment (off-chain asset). At most 25%
    ///         of net assets, one at a time. The cash leaves only after VOTING_PERIOD,
    ///         and holders with more than a third of eligible supply can veto it. The GP
    ///         cannot be replaced, so this delay is the holders' protection (audit H-01).
    function deployCapital(address to, uint256 amount, string calldata memo) external onlyGP {
        require(saleClosed, "Fund: sale open");
        require(deployAmount == 0, "Fund: deployment pending");
        require(to != address(0) && amount > 0 && amount <= freeCash(), "Fund: above free vault cash");
        require(amount * 10_000 <= netAssets() * MAX_DEPLOY_BPS, "Fund: above 25% of net assets");
        deployId += 1;
        deployTo = to;
        deployAmount = amount;
        deployReadyAt = block.timestamp + VOTING_PERIOD;
        deployVeto = 0;
        emit DeploymentQueued(deployId, to, amount, deployReadyAt, memo);
    }

    /// @notice Holders lock tokens against the queued deployment until it is settled.
    function vetoDeployment(uint256 tokenAmount) external {
        require(deployAmount > 0 && block.timestamp < deployReadyAt, "Fund: nothing to veto");
        require(msg.sender != gp && tokenAmount > 0, "Fund: invalid veto");
        vetoEscrow[deployId][msg.sender] += tokenAmount;
        deployVeto += tokenAmount;
        require(token.transferFrom(msg.sender, address(this), tokenAmount), "Fund: lock failed");
        emit DeploymentVetoed(deployId, msg.sender, tokenAmount);
    }

    /// @notice Step 2: after the waiting period the GP sends the cash, booked at
    ///         cost, unless the veto passed; a vetoed deployment is dropped.
    function executeDeployment() external onlyGP {
        uint256 amount = deployAmount;
        require(amount > 0 && block.timestamp >= deployReadyAt, "Fund: not ready");
        deployAmount = 0;
        if (deployVeto * 10_000 > eligibleSupply() * VETO_THRESHOLD_BPS) {
            emit DeploymentDropped(deployId, true);
            return;
        }
        require(amount <= freeCash(), "Fund: above free vault cash");
        investedValue += amount;
        require(usdc.transfer(deployTo, amount), "Fund: transfer failed");
        emit CapitalDeployed(deployTo, amount, "");
        _emitNAV();
    }

    /// @notice The GP withdraws a queued deployment.
    function cancelDeployment() external onlyGP {
        require(deployAmount > 0, "Fund: nothing queued");
        deployAmount = 0;
        emit DeploymentDropped(deployId, false);
    }

    /// @notice Veto tokens come back once the deployment is settled or its waiting period is over.
    function withdrawVeto(uint256 id) external {
        require(id < deployId || deployAmount == 0 || block.timestamp >= deployReadyAt, "Fund: veto still running");
        uint256 amount = vetoEscrow[id][msg.sender];
        require(amount > 0, "Fund: nothing locked");
        vetoEscrow[id][msg.sender] = 0;
        require(token.transfer(msg.sender, amount), "Fund: unlock failed");
    }

    /// @notice GP revalues the off-chain portfolio. This is the oracle of the model.
    ///         Marks move the value by at most 20% of net assets per voting period;
    ///         a larger write-down or write-up takes several periods (audit M-01).
    function markInvestments(uint256 newValue, string calldata memo) external onlyGP {
        _limitMark(investedValue, newValue);
        emit InvestmentsMarked(investedValue, newValue, memo);
        investedValue = newValue;
        _recenter();
    }

    /// @notice Exit or income comes back into the vault. The GP states the
    ///         remaining portfolio value in the same transaction, so cash is
    ///         never counted twice. Nothing is paid out: it compounds. Expected:
    ///         the old value minus the proceeds; any other value counts as a mark.
    function returnProceeds(uint256 amount, uint256 newInvestedValue) external onlyGP {
        _limitMark(investedValue > amount ? investedValue - amount : 0, newInvestedValue);
        require(usdc.transferFrom(msg.sender, address(this), amount), "Fund: payment failed");
        investedValue = newInvestedValue;
        emit ProceedsReturned(msg.sender, amount, newInvestedValue);
        _recenter();
    }

    /// @notice Cash held directly by the fund.
    function vaultCash() public view returns (uint256) {
        return usdc.balanceOf(address(this));
    }

    /// @notice What the fund's positions in the pool hold at today's price: (tokens, mUSDC).
    function ownedLiquidity() public view returns (uint256 tokens, uint256 cash) {
        (cash, tokens) = pool.holdings();
    }

    /// @notice Vault cash the GP can invest: without the surplus pot and without
    ///         dividends that are declared and not collected yet.
    function freeCash() public view returns (uint256) {
        return vaultCash() - surplus - dividendsUnclaimed;
    }

    /// @notice Net assets = vault cash (surplus included, declared dividends not)
    ///         + the fund's mUSDC in the pool + reported investments.
    function netAssets() public view returns (uint256) {
        (, uint256 poolCash) = ownedLiquidity();
        return vaultCash() - dividendsUnclaimed + poolCash + investedValue;
    }

    /// @notice Tokens held by investors and the GP. The fund's own tokens in the
    ///         pool (and any it holds itself) are treasury stock and do not count;
    ///         voting tokens locked in the fund do count.
    function outstandingSupply() public view returns (uint256) {
        (uint256 poolTokens, ) = ownedLiquidity();
        return token.totalSupply() - poolTokens;
    }

    /// @notice NAV per token in mUSDC, 6 decimals (1_000000 = $1.00).
    function navPerToken() public view returns (uint256) {
        uint256 supply = outstandingSupply();
        if (supply == 0) return IPO_PRICE;
        return (netAssets() * ONE) / supply;
    }

    /// @notice The pool's price in mUSDC per token, 6 decimals (0 before the sale closes).
    function marketPrice() public view returns (uint256) {
        return saleClosed ? pool.price() : 0;
    }

    /// @notice Market price relative to NAV in basis points.
    ///         Negative = discount, positive = premium.
    function premiumBps() public view returns (int256) {
        uint256 nav = navPerToken();
        uint256 price = marketPrice();
        if (nav == 0 || price == 0) return 0;
        return (int256(price) - int256(nav)) * 10_000 / int256(nav);
    }

    // ==================================================================
    // 3. Management fee: 2% of initial supply per year, paid in tokens
    // ==================================================================

    function feePerYear() public view returns (uint256) {
        return (initialSupply * FEE_BPS_PER_YEAR) / 10_000;
    }

    /// @notice Anyone can trigger the yearly fee mint once it is due.
    ///         Tokens go to the vesting contract, not to the GP wallet.
    function mintManagementFee() external {
        require(saleClosed, "Fund: sale open");
        require(feeTranchesMinted < FEE_YEARS_CAP, "Fund: lifetime fee cap reached");
        require(block.timestamp >= lastFeeMint + YEAR, "Fund: fee not due yet");
        lastFeeMint += YEAR;
        feeTranchesMinted += 1;
        uint256 amount = feePerYear();
        token.mint(address(vesting), amount);
        vesting.notifyTranche(amount);
        emit ManagementFeeMinted(feeTranchesMinted, amount);
        _emitNAV();
    }

    // ==================================================================
    // 4. Surplus pot: buyback and dividend, both proposed by the GP and
    //    approved by holders
    // ==================================================================

    /// @notice Anyone can collect the fees the fund's positions have earned. The mUSDC first
    ///         tops the fund's liquidity up to LIQUIDITY_TARGET_BPS of net assets (as a bid at or
    ///         below min(market, NAV)); only the rest goes into the surplus pot. Fees earned in
    ///         tokens are burned.
    function collectFees() external returns (uint256 usdcFees, uint256 tokensBurned) {
        require(saleClosed, "Fund: sale open");
        (usdcFees, tokensBurned) = pool.collectFees();
        uint256 nav = navPerToken();
        uint256 have = pool.liquidityValue(nav);
        uint256 target = (netAssets() * LIQUIDITY_TARGET_BPS) / 10_000;
        uint256 topUp = target > have ? target - have : 0;
        if (topUp > usdcFees) topUp = usdcFees;
        if (topUp > 0) {
            usdc.approve(address(pool), topUp);
            pool.support(topUp, nav);
            emit LiquidityToppedUp(topUp, have, target);
        }
        surplus += usdcFees - topUp;
        _burnSpare();
        emit FeesCollected(usdcFees, tokensBurned);
        emit SurplusAdded(usdcFees - topUp, surplus);
    }

    /// @notice The GP buys tokens in the pool with surplus money and burns them, up to
    ///         what holders approved. Only while the market is below NAV, and at most
    ///         NAV per token on average, so a buyback never lowers NAV per token.
    function buyback(uint256 usdcAmount) external onlyGP {
        require(usdcAmount > 0 && usdcAmount <= buybackApproved && usdcAmount <= surplus, "Fund: above approved surplus");
        uint256 nav = navPerToken();
        require(marketPrice() < nav, "Fund: market not below NAV");
        buybackApproved -= usdcAmount;
        surplus -= usdcAmount;
        usdc.approve(address(pool), usdcAmount);
        uint256 bought = pool.buyback(usdcAmount, (usdcAmount * ONE) / nav);
        token.burn(bought);
        emit BuybackExecuted(msg.sender, usdcAmount, bought, marketPrice());
        _emitNAV();
    }

    /// @notice The GP pays an approved dividend out of the surplus: mUSDC per token
    ///         to every token in a wallet at this moment. Tokens in the pool (the fund's
    ///         and other liquidity providers'), tokens locked in a vote and unvested fee
    ///         tokens get nothing, so holders should take their tokens back first.
    function payDividend(uint256 usdcAmount) external onlyGP {
        require(usdcAmount > 0 && usdcAmount <= dividendApproved && usdcAmount <= surplus, "Fund: above approved surplus");
        uint256 entitled = token.totalSupply() - token.balanceOf(address(pool.manager())) - token.balanceOf(address(this))
            - token.balanceOf(address(vesting)) - token.balanceOf(address(pool));
        require(entitled > 0, "Fund: no entitled tokens");
        uint256 per = (usdcAmount * 1e18) / entitled;
        uint256 paid = (per * entitled) / 1e18;
        dividendPerToken += per;
        dividendApproved -= usdcAmount;
        surplus -= paid;
        dividendsUnclaimed += paid;
        emit DividendPaid(paid, per);
        _emitNAV();
    }

    function _entitled(address who) private view returns (bool) {
        return who != address(0) && who != address(pool.manager()) && who != address(pool) && who != address(this) && who != address(vesting);
    }

    function _accrue(address who) private {
        if (_entitled(who)) dividendOwed[who] += (token.balanceOf(who) * (dividendPerToken - dividendSeen[who])) / 1e18;
        dividendSeen[who] = dividendPerToken;
    }

    /// @notice Called by the token before a balance changes, so that dividends
    ///         stay with whoever held the tokens when they were paid.
    function settle(address from, address to) external {
        require(msg.sender == address(token), "Fund: only the token");
        _accrue(from);
        _accrue(to);
    }

    /// @notice Dividends a holder can collect.
    function dividendOf(address who) public view returns (uint256) {
        if (!_entitled(who)) return dividendOwed[who];
        return dividendOwed[who] + (token.balanceOf(who) * (dividendPerToken - dividendSeen[who])) / 1e18;
    }

    /// @notice Sends a holder's dividends to that holder. Anyone can trigger it,
    ///         so contracts that hold tokens (vaults, trading accounts) get theirs too.
    function claimDividend(address who) external returns (uint256 amount) {
        _accrue(who);
        amount = dividendOwed[who];
        require(amount > 0, "Fund: nothing to collect");
        dividendOwed[who] = 0;
        dividendsUnclaimed -= amount;
        require(usdc.transfer(who, amount), "Fund: payment failed");
        emit DividendClaimed(who, amount);
    }

    // ==================================================================
    // 5. Issuance: only what holders approved, only in the pool, never
    //    below the market price
    // ==================================================================

    function issuanceVoteActive() public view returns (bool) {
        return issueProposed > 0 && block.timestamp <= issueDeadline;
    }

    /// @notice The GP asks holders to approve the issue of up to `tokenAmount`
    ///         new tokens. He does not set a price and names no buyer: approved
    ///         tokens are offered to everyone in the pool, just above the market.
    function proposeIssuance(uint256 tokenAmount) external onlyGP {
        require(tokenAmount * 10_000 <= eligibleSupply() * MAX_ISSUE_BPS, "Fund: above 10% of eligible supply");
        _propose(KIND_ISSUANCE, tokenAmount);
        emit IssuanceProposed(issueProposalId, tokenAmount, issueDeadline);
    }

    /// @notice The GP asks holders to release mUSDC from the surplus pot for a
    ///         buyback (KIND_BUYBACK) or a dividend (KIND_DIVIDEND). Same vote as
    ///         for new tokens; one vote at a time.
    function proposeSurplusUse(uint8 kind, uint256 usdcAmount) external onlyGP {
        require(kind == KIND_BUYBACK || kind == KIND_DIVIDEND, "Fund: unknown kind");
        require(usdcAmount + buybackApproved + dividendApproved <= surplus, "Fund: above the surplus");
        _propose(kind, usdcAmount);
    }

    function _propose(uint8 kind, uint256 amount) private {
        require(saleClosed, "Fund: sale open");
        require(!issuanceVoteActive(), "Fund: vote already running");
        require(amount > 0, "Fund: zero amount");
        issueProposalId += 1;
        issueProposed = amount;
        issueKind = kind;
        issueDeadline = block.timestamp + VOTING_PERIOD;
        issueYes = 0;
        emit Proposed(issueProposalId, kind, amount, issueDeadline);
    }

    /// @notice Vote yes by locking tokens in the fund until the vote ends.
    function voteIssuance(uint256 tokenAmount) external {
        require(issuanceVoteActive(), "Fund: no active vote");
        require(msg.sender != gp, "Fund: GP cannot vote");
        require(tokenAmount > 0, "Fund: zero amount");
        issueEscrow[issueProposalId][msg.sender] += tokenAmount;
        _escrowTotal += tokenAmount;
        issueYes += tokenAmount;
        require(token.transferFrom(msg.sender, address(this), tokenAmount), "Fund: lock failed");
        emit IssuanceVoted(issueProposalId, msg.sender, tokenAmount);
    }

    /// @notice Executes as soon as more than 50% of eligible supply voted yes.
    ///         The amount is added to what may be offered in the pool.
    function executeIssuance() external {
        require(issuanceVoteActive(), "Fund: no active vote");
        require(issueYes * 10_000 > eligibleSupply() * APPROVAL_THRESHOLD_BPS, "Fund: threshold not reached");
        uint256 amount = issueProposed;
        issueProposed = 0;
        emit Approved(issueProposalId, issueKind, amount);
        if (issueKind == KIND_BUYBACK) {
            buybackApproved += amount;
        } else if (issueKind == KIND_DIVIDEND) {
            dividendApproved += amount;
        } else {
            issuanceApproved += amount;
            issuanceExpiry = block.timestamp + YEAR / 4;
            emit IssuanceApproved(issueProposalId, amount, issuanceApproved);
        }
    }

    /// @notice Get locked voting tokens back once the vote is over.
    function withdrawIssuanceVotes(uint256 id) external {
        require(id < issueProposalId || !issuanceVoteActive(), "Fund: vote still running");
        uint256 amount = issueEscrow[id][msg.sender];
        require(amount > 0, "Fund: nothing locked");
        issueEscrow[id][msg.sender] = 0;
        _escrowTotal -= amount;
        require(token.transfer(msg.sender, amount), "Fund: unlock failed");
    }

    /// @notice How many new tokens can be offered right now: the approved amount, unless
    ///         the approval has lapsed or the yearly limit of 20% is used up.
    function issuable() public view returns (uint256) {
        if (issuanceApproved == 0 || block.timestamp > issuanceExpiry) return 0;
        uint256 used = block.timestamp >= issueYearStart + YEAR ? 0 : issuedInYear;
        uint256 cap = (outstandingSupply() * ANNUAL_ISSUE_BPS) / 10_000;
        if (used >= cap) return 0;
        return issuanceApproved < cap - used ? issuanceApproved : cap - used;
    }

    /// @notice The GP puts approved new tokens on offer: minted into a range of about 6%
    ///         that starts just above the pool's price. They are sold only as buyers lift
    ///         the price through it, so never below the market of this moment. Only while
    ///         the market is at or above NAV per token: new tokens below NAV would hand
    ///         existing holders' value to the buyers (the mirror image of the buyback rule).
    function offerNewTokens(uint256 tokenAmount) external onlyGP returns (uint256 position) {
        require(tokenAmount > 0 && tokenAmount <= issuable(), "Fund: above what may be issued now");
        require(marketPrice() >= navPerToken(), "Fund: market below NAV");
        if (block.timestamp >= issueYearStart + YEAR) {
            issueYearStart = block.timestamp;
            issuedInYear = 0;
        }
        issuedInYear += tokenAmount;
        issuanceApproved -= tokenAmount;
        token.mint(address(this), tokenAmount);
        token.approve(address(pool), tokenAmount);
        position = pool.issue(tokenAmount, 0, ISSUE_WIDTH);
        _burnSpare();
        issuePositions.push(position);
        emit TokensIssued(tokenAmount, issuanceApproved);
        emit IssueOffered(position, tokenAmount);
        _emitNAV();
    }

    /// @notice Take an issuance range out of the pool: the mUSDC it raised goes into the
    ///         vault, unsold tokens are burned. The GP can do it at any time; anyone can
    ///         once the range is sold out.
    function harvestNewTokens(uint256 position) external returns (uint256 raised, uint256 unsold) {
        require(msg.sender == gp || pool.issueSold(position), "Fund: not sold out");
        (raised, unsold) = pool.harvest(position);
        _burnSpare();
        emit IssueHarvested(position, raised, unsold);
        _emitNAV();
    }

    function issuePositionCount() external view returns (uint256) {
        return issuePositions.length;
    }

    // ==================================================================
    // 6. Governance: holders vote on issuance and the surplus. The GP is
    //    the fund's manager for good; holders cannot replace him. He can
    //    move his role to a new wallet of his own (lost or compromised key).
    // ==================================================================

    /// @notice Supply that is allowed to vote: everything except unvested
    ///         fee tokens, the fund's own tokens in the pool and the GP's own
    ///         wallet. Other providers' tokens in the pool still count: they can
    ///         take them out and vote.
    function eligibleSupply() public view returns (uint256) {
        (uint256 poolTokens, ) = ownedLiquidity();
        return token.totalSupply()
            - token.balanceOf(address(vesting))
            - poolTokens
            - token.balanceOf(gp);
    }

    /// @notice Step 1 of a key change: the GP names a new wallet of his own.
    function proposeGPKey(address next) external onlyGP {
        require(next != address(0) && next != gp, "Fund: invalid key");
        pendingGP = next;
        emit GPKeyProposed(gp, next);
    }

    /// @notice Step 2: the new wallet accepts and becomes the GP. Two steps, so a
    ///         typo in the address cannot lock the fund.
    function acceptGPKey() external {
        require(msg.sender == pendingGP && pendingGP != address(0), "Fund: not the proposed key");
        emit GPKeyChanged(gp, msg.sender);
        gp = msg.sender;
        pendingGP = address(0);
    }

    // ==================================================================
    // internals
    // ==================================================================

    /// @dev Tokens the fund holds that are neither voting escrow nor anything else it owes:
    ///      what the pool returned (unused seed, unsold new tokens, fee tokens). Burned.
    function _burnSpare() private {
        uint256 bal = token.balanceOf(address(this));
        if (bal > _escrowTotal) token.burn(bal - _escrowTotal);
    }

    /// @dev Rolling limit on how far marks move the portfolio value: the sum of all
    ///      changes in one voting period stays within 20% of net assets at its start.
    function _limitMark(uint256 expected, uint256 newValue) private {
        if (block.timestamp >= markWindowStart + VOTING_PERIOD) {
            markWindowStart = block.timestamp;
            markBase = netAssets();
            markUsed = 0;
        }
        markUsed += newValue > expected ? newValue - expected : expected - newValue;
        require(markUsed * 10_000 <= markBase * MAX_MARK_BPS, "Fund: mark above 20% per period");
    }

    /// @dev After a revaluation: move the fund's core liquidity to the new NAV in the same
    ///      transaction, before anyone can trade on the new number.
    function _recenter() private {
        if (saleClosed) {
            pool.recenter(navPerToken());
            _burnSpare();
        }
        _emitNAV();
    }

    function _emitNAV() private {
        emit NAVUpdated(navPerToken(), marketPrice(), block.timestamp);
    }
}
