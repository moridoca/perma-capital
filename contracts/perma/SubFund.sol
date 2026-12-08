// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "./FundToken.sol";
import "./GPVesting.sol";
import "./FundOps.sol";
import "../pool/FundPool.sol";

interface IComponentDeployer {
    function deploy(string calldata name, string calldata symbol, address usdc, uint256 yearSeconds, address manager)
        external
        returns (address token, address pool, address vesting);
    function ops() external view returns (FundOps);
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
///             fund has no function to take it out.
///             Anyone else can add liquidity to the same pool. There is no NAV
///             anchor: the pool's price is the market price
///           - new tokens only in the amount holders approved (at most 10% of
///             eligible supply per vote, 20% per year, lapsing after a quarter),
///             offered in the pool just above the market and only while the market
///             is at or above NAV per token: never sold below either
///           - management fee paid in tokens: 2% of initial supply per year,
///             for as long as the fund exists (no end date), paid straight to the
///             GP wallet with no lock-up
///           - a surplus pot (the fees the fund's liquidity earns) that pays only
///             for buybacks, when the GP proposes one and holders approve it. A
///             buyback pays at most NAV per token on average. No dividends: what
///             the fund earns stays in it
///           - the GP is the manager for good: holders cannot replace him; he can
///             move the role to a new wallet of his own in two steps
///           - the code cannot be changed (no proxy, no upgrade function). Holders can
///             change four listed settings by vote, each within fixed bounds, and they
///             can vote to move the whole fund to a new version the GP has deployed:
///             after a waiting period its cash, pool liquidity and records go to the
///             new fund, and holders swap their tokens there 1:1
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

    // --- the Uniswap v4 pool (the values live in FundOps.sol, which seeds the pool) ---
    uint24 public constant POOL_FEE = FUND_POOL_FEE;          // 0.30% per trade, earned by whoever provides liquidity
    int24 public constant TICK_SPACING = FUND_TICK_SPACING;   // about 0.6% between usable price steps
    uint256 public constant SEED_LOW = FUND_SEED_LOW;         // the fund's core range: $0.80 ...
    uint256 public constant SEED_HIGH = FUND_SEED_HIGH;       // ... to $1.25, with 75% of the seed
    uint256 public constant SEED_CORE_BPS = FUND_SEED_CORE_BPS;
    uint256 public constant WIDE_LOW = FUND_WIDE_LOW;         // the rest as a backstop from $0.20 ...
    uint256 public constant WIDE_HIGH = FUND_WIDE_HIGH;       // ... to $5.00, so the pool never runs dry
    int24 public constant ISSUE_WIDTH = FUND_ISSUE_WIDTH; // new tokens are offered over about 6% above the market

    // --- issuance ---
    uint256 public constant MAX_ISSUE_BPS = 1000;     // one approval: at most 10% of eligible supply
    uint256 public constant ANNUAL_ISSUE_BPS = 2000;  // at most 20% of outstanding supply issued per year

    // --- management fee (in tokens, no NAV input needed) ---
    /// @notice Management fee per year in basis points of initial supply: 2% at launch. A
    ///         setting holders can change by vote (SET_FEE), never above 2%.
    uint256 public FEE_BPS_PER_YEAR = 200;

    // --- what a holder vote can be about ---
    uint8 public constant KIND_ISSUANCE = 0; // new tokens, offered in the pool
    uint8 public constant KIND_BUYBACK = 1;  // mUSDC from the surplus for buying back and burning (the fund pays no dividends)
    uint8 public constant KIND_MODULE = 2;   // add a module: a contract the GP may then fund without the veto wait
    uint8 public constant KIND_ACQUISITION = 3; // an add-on acquisition: mUSDC to the seller, booked at cost
    uint8 public constant KIND_SETTING = 4;     // change one of the listed settings, within its bounds
    uint8 public constant KIND_MIGRATION = 5;   // move the fund to a new version (a new SubFund the GP deployed)

    // --- settings holders can change by vote (proposeSetting), each within fixed bounds ---
    uint8 public constant SET_DEPLOY_LIMIT = 0;  // MAX_DEPLOY_BPS: 5% to 50% of net assets
    uint8 public constant SET_VOTING_PERIOD = 1; // VOTING_PERIOD: a day to a month (YEAR/365 to YEAR/12)
    uint8 public constant SET_FEE = 2;           // FEE_BPS_PER_YEAR: 0 to 2% of initial supply per year
    uint8 public constant SET_THRESHOLD = 3;     // APPROVAL_THRESHOLD_BPS: more than 50% up to 80% of eligible supply

    // --- governance ---
    /// @notice A holder vote passes with more than this share of eligible supply: 50% at launch (SET_THRESHOLD).
    uint256 public APPROVAL_THRESHOLD_BPS = 5000;
    /// @notice One deployment: at most this share of net assets, after a waiting period holders can veto.
    ///         25% at launch (SET_DEPLOY_LIMIT).
    uint256 public MAX_DEPLOY_BPS = 2500;
    uint256 public constant VETO_THRESHOLD_BPS = 3333; // a third of eligible supply blocks a deployment
    uint256 public constant MAX_MARK_BPS = 2000;      // marks move the portfolio value by at most 20% of net assets per voting period

    string public name;
    IERC20Like public usdc;
    FundToken public token;
    FundPool public pool;
    GPVesting public vesting;
    /// @notice Pool steps the fund runs in its own context (delegatecall); see FundOps.
    FundOps public ops;

    /// @notice Length of one "year" in seconds. 365 days in production;
    ///         the demo deploys with a short value so fee, vesting and
    ///         voting periods can be shown live.
    uint256 public immutable YEAR;

    /// @notice How long a holder vote stays open, how long a deployment waits for a veto and
    ///         how long an approved move to a new version waits (7 days in production). A
    ///         setting holders can change by vote (SET_VOTING_PERIOD).
    uint256 public VOTING_PERIOD;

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
    // the money the GP invests. Only buybacks are paid from it: the fund pays no dividends,
    // what it earns stays invested.
    uint256 public surplus;
    uint256 public buybackApproved;  // mUSDC holders have approved for buybacks

    // issuance state: what holders have approved and is not offered in the pool yet
    uint256 public issuanceApproved;
    uint256 public issuanceExpiry;   // approvals lapse at this time (a quarter of a year after the vote)
    uint256 public issuedInYear;     // new tokens offered since issueYearStart
    uint256 public issueYearStart;
    uint256[] public issuePositions; // the pool positions holding new tokens on offer

    uint256 public issueProposalId;
    uint256 public issueProposed;   // amount asked for in the running vote: tokens, or mUSDC for a buyback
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

    // GP proposes, holders vote: the module or seller and the name of the running vote
    address public issueTarget;
    string public issueName;

    // modules: contracts holders approved; the GP funds them without the veto wait
    address[] public modules;
    mapping(address => bool) public isModule;
    mapping(address => string) public moduleName;

    // add-on acquisitions: approved by holders, closed by the GP within a quarter year
    struct Acquisition { address seller; uint256 amount; uint256 closedAt; string name; }
    Acquisition[] public acquisitions;
    address public acqSeller;
    uint256 public acqAmount;       // 0 = none approved and open
    uint256 public acqExpiry;
    string public acqName;

    // settings: the one proposed in the running or last setting vote
    uint8 public settingId;
    uint256 public settingValue;

    // moving to a new version: approved by holders, carried out by anyone after a waiting period
    address public migrationTarget;  // the new fund holders approved (0 = none)
    uint256 public migrationReadyAt;
    /// @notice The fund this one moved to. Once set, this fund is closed: no fee, no GP action, no votes.
    address public successor;
    /// @notice The fund this one takes over from (set by the GP before any sale; 0 = none).
    address public predecessor;
    /// @notice The predecessor's token, which holders swap here 1:1 (swapLegacy).
    FundToken public legacyToken;

    event Purchased(address indexed investor, uint256 tokens);
    event SaleClosed(uint256 sold, uint256 liquidityTokens, uint256 liquidityUSDC);
    event TokensIssued(uint256 tokens, uint256 stillApproved);
    event IssueOffered(uint256 indexed position, uint256 tokens);
    event IssueHarvested(uint256 indexed position, uint256 usdc, uint256 unsoldBurned);
    event FeesCollected(uint256 usdc, uint256 tokensBurned);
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
    event IssuanceVoted(uint256 indexed id, address indexed voter, uint256 tokens);
    event IssuanceApproved(uint256 indexed id, uint256 tokens, uint256 approvedNow);
    event GPKeyProposed(address indexed current, address indexed next);
    event GPKeyChanged(address indexed oldKey, address indexed newKey);
    event ProposalCancelled(uint256 indexed id);
    event ModuleAdded(address indexed module, string name);
    event ModuleRetired(address indexed module);
    event AcquisitionClosed(uint256 indexed index, address indexed seller, uint256 amount, string name);
    event SettingChanged(uint8 indexed id, uint256 value);
    event MigrationApproved(address indexed to, uint256 readyAt);
    event MigrationCancelled(address indexed to);
    event Migrated(address indexed to, uint256 cash, uint256 investedValue);
    event MigrationReceived(address indexed from, uint256 cash, uint256 investedValue);
    event LegacySwapped(address indexed holder, uint256 tokens);

    modifier onlyGP() {
        _onlyGP();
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
        ops = IComponentDeployer(components).ops();
    }

    // ==================================================================
    // 1. Primary sale
    // ==================================================================

    /// @notice Buy tokens at $1.00 each. Approve mUSDC to this contract first.
    function buy(uint256 tokenAmount) external {
        require(!saleClosed && predecessor == address(0), "Fund: sale closed");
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
        _ops(abi.encodeCall(FundOps.openPool, (pool, token, usdc, IPO_PRICE, liqUSDC, liqTokens)));
        _burnSpare();

        initialSupply = sold;
        lastFeeMint = block.timestamp;
        emit SaleClosed(sold, liqTokens, liqUSDC);
        _emitNAV();
    }

    // ==================================================================
    // 2. Portfolio and NAV
    // ==================================================================

    /// @notice Step 1: the GP announces an investment (off-chain asset). At most
    ///         MAX_DEPLOY_BPS of net assets (25% at launch), one at a time. The cash leaves only after VOTING_PERIOD,
    ///         and holders with more than a third of eligible supply can veto it. The GP
    ///         cannot be replaced, so this delay is the holders' protection (audit H-01).
    function deployCapital(address to, uint256 amount, string calldata memo) external onlyGP {
        require(saleClosed, "Fund: sale open");
        require(deployAmount == 0, "Fund: deployment pending");
        require(to != address(0) && amount > 0 && amount <= freeCash(), "Fund: above free vault cash");
        require(amount * 10_000 <= netAssets() * MAX_DEPLOY_BPS, "Fund: above the deployment limit");
        deployId += 1;
        deployTo = to;
        deployAmount = amount;
        deployReadyAt = isModule[to] ? block.timestamp : block.timestamp + VOTING_PERIOD; // approved modules: no wait
        deployVeto = 0;
        emit DeploymentQueued(deployId, to, amount, deployReadyAt, memo);
    }

    /// @notice Holders lock tokens against the queued deployment until it is settled.
    function vetoDeployment(uint256 tokenAmount) external {
        require(deployAmount > 0 && block.timestamp < deployReadyAt, "Fund: nothing to veto");
        require(msg.sender != gp && tokenAmount > 0, "Fund: invalid veto");
        vetoEscrow[deployId][msg.sender] += tokenAmount;
        _escrowTotal += tokenAmount;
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
        _escrowTotal -= amount;
        require(token.transfer(msg.sender, amount), "Fund: unlock failed");
    }

    /// @notice GP revalues the off-chain portfolio. This is the oracle of the model.
    ///         Marks move the value by at most 20% of net assets per voting period;
    ///         a larger write-down or write-up takes several periods (audit M-01).
    function markInvestments(uint256 newValue, string calldata memo) external onlyGP {
        _limitMark(investedValue, newValue);
        emit InvestmentsMarked(investedValue, newValue, memo);
        investedValue = newValue;
        _emitNAV();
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
        _emitNAV();
    }

    /// @notice Cash held directly by the fund.
    function vaultCash() public view returns (uint256) {
        return usdc.balanceOf(address(this));
    }

    /// @notice What the fund's positions in the pool hold at today's price: (tokens, mUSDC).
    function ownedLiquidity() public view returns (uint256 tokens, uint256 cash) {
        (cash, tokens) = pool.holdings();
    }

    /// @notice Vault cash the GP can invest: without the surplus pot.
    function freeCash() public view returns (uint256) {
        return vaultCash() - surplus;
    }

    /// @notice Net assets = vault cash (surplus included) + the fund's mUSDC in the pool
    ///         + reported investments.
    function netAssets() public view returns (uint256) {
        (, uint256 poolCash) = ownedLiquidity();
        return vaultCash() + poolCash + investedValue;
    }

    /// @notice Tokens held by investors and the GP. The fund's own tokens in the
    ///         pool (and any it holds itself) are treasury stock and do not count;
    ///         voting tokens locked in the fund do count. After a move to this fund,
    ///         tokens of the old version not yet swapped count too (legacySupply).
    function outstandingSupply() public view returns (uint256) {
        (uint256 poolTokens, ) = ownedLiquidity();
        return token.totalSupply() - poolTokens + legacySupply();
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

    /// @notice Anyone can trigger the yearly fee mint once it is due, at the fee rate of
    ///         that moment (FEE_BPS_PER_YEAR).
    ///         The tokens go straight to the GP wallet, with no lock-up: the GP
    ///         may hold or sell them. (The vesting contract stays deployed but
    ///         receives nothing.)
    function mintManagementFee() external {
        require(saleClosed, "Fund: sale open");
        require(successor == address(0), "Fund: moved to a new version");
        require(block.timestamp >= lastFeeMint + YEAR, "Fund: fee not due yet");
        lastFeeMint += YEAR;
        feeTranchesMinted += 1;
        uint256 amount = feePerYear();
        token.mint(gp, amount);
        emit ManagementFeeMinted(feeTranchesMinted, amount);
        _emitNAV();
    }

    // ==================================================================
    // 4. Surplus pot: buybacks only, proposed by the GP and approved by
    //    holders. The fund pays no dividends.
    // ==================================================================

    /// @notice Anyone can collect the fees the fund's positions have earned. The mUSDC
    ///         goes into the surplus pot; fees earned in tokens are burned.
    function collectFees() external returns (uint256 usdcFees, uint256 tokensBurned) {
        require(saleClosed, "Fund: sale open");
        (usdcFees, tokensBurned) = pool.collectFees();
        surplus += usdcFees;
        _burnSpare();
        emit FeesCollected(usdcFees, tokensBurned);
        emit SurplusAdded(usdcFees, surplus);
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
        uint256 bought = abi.decode(
            _ops(abi.encodeCall(FundOps.buyback, (pool, token, usdc, usdcAmount, (usdcAmount * ONE) / nav))), (uint256)
        );
        emit BuybackExecuted(msg.sender, usdcAmount, bought, marketPrice());
        _emitNAV();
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
        _propose(KIND_ISSUANCE, tokenAmount, address(0), "");
        emit IssuanceProposed(issueProposalId, tokenAmount, issueDeadline);
    }

    /// @notice The GP asks holders to release mUSDC from the surplus pot for a
    ///         buyback (KIND_BUYBACK, the only use: the fund pays no dividends).
    ///         Same vote as for new tokens; one vote at a time.
    function proposeSurplusUse(uint8 kind, uint256 usdcAmount) external onlyGP {
        require(kind == KIND_BUYBACK, "Fund: unknown kind");
        require(usdcAmount + buybackApproved <= surplus, "Fund: above the surplus");
        _propose(kind, usdcAmount, address(0), "");
    }

    /// @notice The GP asks holders to add a module: a contract (a strategy, a vehicle,
    ///         a new vault) he may then fund without the veto wait, still at most
    ///         MAX_DEPLOY_BPS of net assets per deployment (25% at launch).
    function proposeModule(address module, string calldata label) external onlyGP {
        require(module != address(0) && !isModule[module], "Fund: invalid module");
        _propose(KIND_MODULE, 1, module, label);
    }

    /// @notice The GP asks holders to approve an add-on acquisition: `usdcAmount`
    ///         to `seller`. Once approved he closes it within a quarter year.
    function proposeAcquisition(address seller, uint256 usdcAmount, string calldata label) external onlyGP {
        require(seller != address(0) && usdcAmount <= freeCash(), "Fund: above free vault cash");
        require(acqAmount == 0 || block.timestamp > acqExpiry, "Fund: acquisition open");
        _propose(KIND_ACQUISITION, usdcAmount, seller, label);
    }

    /// @notice The GP asks holders to change one listed setting (SET_*) to `value`. Only
    ///         values inside the setting's bounds can be proposed (settingAllowed).
    function proposeSetting(uint8 id, uint256 value) external onlyGP {
        require(settingAllowed(id, value), "Fund: setting out of bounds");
        settingId = id;
        settingValue = value;
        _propose(KIND_SETTING, 1, address(0), "");
    }

    /// @notice The bounds of the settings holders can change: the deployment limit 5% to
    ///         50% of net assets, the voting period a day to a month, the fee at most 2%
    ///         of initial supply per year, the vote threshold more than 50% up to 80%.
    function settingAllowed(uint8 id, uint256 value) public view returns (bool) {
        if (id == SET_DEPLOY_LIMIT) return value >= 500 && value <= 5000;
        if (id == SET_VOTING_PERIOD) return value > 0 && value >= YEAR / 365 && value <= YEAR / 12;
        if (id == SET_FEE) return value <= 200;
        if (id == SET_THRESHOLD) return value >= 5000 && value <= 8000;
        return false;
    }

    /// @notice The GP asks holders to move the fund to `next`, a new SubFund he deployed
    ///         and pointed at this fund (expectMigration). Once approved, the move waits
    ///         VOTING_PERIOD, so holders who disagree can sell first; then anyone runs it.
    function proposeMigration(address next, string calldata label) external onlyGP {
        require(next != address(0) && next != address(this), "Fund: invalid new version");
        _propose(KIND_MIGRATION, 1, next, label);
    }

    /// @notice The GP withdraws the running vote; voters take their tokens back.
    function cancelProposal() external onlyGP {
        require(issuanceVoteActive(), "Fund: no active vote");
        issueProposed = 0;
        emit ProposalCancelled(issueProposalId);
    }

    function _propose(uint8 kind, uint256 amount, address target, string memory label) private {
        require(saleClosed, "Fund: sale open");
        require(!issuanceVoteActive(), "Fund: vote already running");
        require(amount > 0, "Fund: zero amount");
        issueProposalId += 1;
        issueProposed = amount;
        issueKind = kind;
        issueTarget = target;
        issueName = label;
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

    /// @notice Executes as soon as more than APPROVAL_THRESHOLD_BPS of eligible supply
    ///         (50% at launch) voted yes.
    ///         The amount is added to what may be offered in the pool.
    function executeIssuance() external {
        require(issuanceVoteActive(), "Fund: no active vote");
        require(issueYes * 10_000 > eligibleSupply() * APPROVAL_THRESHOLD_BPS, "Fund: threshold not reached");
        uint256 amount = issueProposed;
        issueProposed = 0;
        emit Approved(issueProposalId, issueKind, amount);
        if (issueKind == KIND_BUYBACK) {
            buybackApproved += amount;
        } else if (issueKind == KIND_MODULE) {
            isModule[issueTarget] = true;
            modules.push(issueTarget);
            moduleName[issueTarget] = issueName;
            emit ModuleAdded(issueTarget, issueName);
        } else if (issueKind == KIND_ACQUISITION) {
            acqSeller = issueTarget;
            acqAmount = amount;
            acqExpiry = block.timestamp + YEAR / 4;
            acqName = issueName;
        } else if (issueKind == KIND_SETTING) {
            uint8 id = settingId;
            uint256 v = settingValue;
            if (id == SET_DEPLOY_LIMIT) MAX_DEPLOY_BPS = v;
            else if (id == SET_VOTING_PERIOD) VOTING_PERIOD = v;
            else if (id == SET_FEE) FEE_BPS_PER_YEAR = v;
            else APPROVAL_THRESHOLD_BPS = v;
            emit SettingChanged(id, v);
        } else if (issueKind == KIND_MIGRATION) {
            migrationTarget = issueTarget;
            migrationReadyAt = block.timestamp + VOTING_PERIOD;
            emit MigrationApproved(issueTarget, migrationReadyAt);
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
        position = abi.decode(_ops(abi.encodeCall(FundOps.offer, (pool, token, tokenAmount))), (uint256));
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
    // 5b. Add-ons: modules and acquisitions holders approved
    // ==================================================================

    /// @notice The GP closes the approved add-on acquisition: the cash goes to the
    ///         seller and is booked at cost in the portfolio.
    function closeAcquisition() external onlyGP {
        uint256 amount = acqAmount;
        require(amount > 0 && block.timestamp <= acqExpiry, "Fund: no open acquisition");
        require(amount <= freeCash(), "Fund: above free vault cash");
        acqAmount = 0;
        investedValue += amount;
        acquisitions.push(Acquisition(acqSeller, amount, block.timestamp, acqName));
        require(usdc.transfer(acqSeller, amount), "Fund: transfer failed");
        emit AcquisitionClosed(acquisitions.length - 1, acqSeller, amount, acqName);
        _emitNAV();
    }

    /// @notice The GP drops an approved acquisition he will not close.
    function dropAcquisition() external onlyGP {
        require(acqAmount > 0, "Fund: no open acquisition");
        acqAmount = 0;
    }

    /// @notice The GP retires a module. Taking a right away needs no vote.
    function retireModule(address module) external onlyGP {
        require(isModule[module], "Fund: not a module");
        isModule[module] = false;
        emit ModuleRetired(module);
    }

    // ==================================================================
    // 5c. Moving to a new version: the code of a fund never changes. A new
    //     version is a new SubFund; holders approve the move by vote.
    // ==================================================================

    /// @notice The GP stops an approved move before it runs (a fault found in the new
    ///         version). Taking a right away needs no vote; moving again needs a new one.
    function cancelMigration() external onlyGP {
        require(migrationTarget != address(0), "Fund: no move approved");
        emit MigrationCancelled(migrationTarget);
        migrationTarget = address(0);
    }

    /// @notice Anyone runs an approved move once its waiting period is over. Everything
    ///         still open ends (a running vote, a queued deployment, approvals not used);
    ///         the fund's ranges come out of the pool and its tokens there are burned; all
    ///         mUSDC goes to the new fund with the records (portfolio value, surplus, fee
    ///         schedule, settings). The new fund puts the pool cash into its own pool at
    ///         today's price. Voting and veto tokens stay here for their owners to take
    ///         back. Liquidity of other providers stays in this pool.
    function migrate() external {
        address next = migrationTarget;
        require(next != address(0) && block.timestamp >= migrationReadyAt && successor == address(0), "Fund: no move ready");
        successor = next;
        issueProposed = 0;
        deployAmount = 0;
        issuanceApproved = 0;
        buybackApproved = 0;
        acqAmount = 0;
        uint256 price = marketPrice();
        (uint256 poolCash, uint256 poolTokens) = abi.decode(_ops(abi.encodeCall(FundOps.drainPool, (pool))), (uint256, uint256));
        _burnSpare();
        uint256 cash = vaultCash();
        uint256 invested = investedValue;
        uint256 pot = surplus;
        investedValue = 0;
        surplus = 0;
        require(usdc.transfer(next, cash), "Fund: transfer failed");
        SubFund(next).receiveMigration(
            [price, poolCash, poolTokens, invested, pot, sold, initialSupply, lastFeeMint, feeTranchesMinted],
            [MAX_DEPLOY_BPS, VOTING_PERIOD, FEE_BPS_PER_YEAR, APPROVAL_THRESHOLD_BPS]
        );
        emit Migrated(next, cash, invested);
    }

    /// @notice New version, step 1, before any sale: the GP names the fund this one will
    ///         take over from. Its own sale is then closed to buyers.
    function expectMigration(address from) external onlyGP {
        require(!saleClosed && sold == 0 && from != address(0), "Fund: sale already started");
        predecessor = from;
    }

    /// @notice New version, step 2: called by the predecessor's migrate(), its mUSDC
    ///         already sent. Takes over the records and opens this fund's pool at the old
    ///         pool's price with the old pool cash and as many new tokens as the old
    ///         ranges held.
    /// @param r price, pool cash, pool tokens, invested value, surplus, sold, initial supply,
    ///        last fee mint, fee tranches minted
    /// @param set MAX_DEPLOY_BPS, VOTING_PERIOD, FEE_BPS_PER_YEAR, APPROVAL_THRESHOLD_BPS
    function receiveMigration(uint256[9] calldata r, uint256[4] calldata set) external {
        require(msg.sender == predecessor && !saleClosed, "Fund: not the predecessor");
        saleClosed = true;
        legacyToken = SubFund(msg.sender).token();
        investedValue = r[3];
        surplus = r[4];
        sold = r[5];
        initialSupply = r[6];
        lastFeeMint = r[7];
        feeTranchesMinted = r[8];
        MAX_DEPLOY_BPS = set[0];
        VOTING_PERIOD = set[1];
        FEE_BPS_PER_YEAR = set[2];
        APPROVAL_THRESHOLD_BPS = set[3];
        _ops(abi.encodeCall(FundOps.openPool, (pool, token, usdc, r[0], r[1], r[2])));
        _burnSpare();
        emit MigrationReceived(msg.sender, vaultCash(), r[3]);
        _emitNAV();
    }

    /// @notice Holders of the old version's token swap it here 1:1 (approve this fund
    ///         first). The old tokens are burned.
    function swapLegacy(uint256 tokenAmount) external {
        require(address(legacyToken) != address(0) && tokenAmount > 0, "Fund: nothing to swap");
        require(legacyToken.transferFrom(msg.sender, address(this), tokenAmount), "Fund: lock failed");
        legacyToken.burn(tokenAmount);
        token.mint(msg.sender, tokenAmount);
        emit LegacySwapped(msg.sender, tokenAmount);
    }

    /// @notice Tokens of earlier versions not swapped yet. They are a claim on this fund
    ///         like its own tokens and count in outstanding and eligible supply.
    function legacySupply() public view returns (uint256) {
        if (address(legacyToken) == address(0)) return 0;
        return legacyToken.totalSupply() + SubFund(predecessor).legacySupply();
    }

    function moduleCount() external view returns (uint256) {
        return modules.length;
    }

    function acquisitionCount() external view returns (uint256) {
        return acquisitions.length;
    }

    // ==================================================================
    // 6. Governance: the GP proposes, holders vote (issuance, buybacks, modules,
    //    add-on acquisitions); deployments pass unless vetoed. The GP is
    //    the fund's manager for good; holders cannot replace him. He can
    //    move his role to a new wallet of his own (lost or compromised key).
    // ==================================================================

    /// @notice Supply that is allowed to vote: everything except unvested
    ///         fee tokens, the fund's own tokens in the pool and the GP's own
    ///         wallet. Other providers' tokens in the pool still count: they can
    ///         take them out and vote. Tokens of an earlier version count too: their
    ///         holders vote once they have swapped them (swapLegacy).
    function eligibleSupply() public view returns (uint256) {
        (uint256 poolTokens, ) = ownedLiquidity();
        return token.totalSupply()
            - token.balanceOf(address(vesting))
            - poolTokens
            - token.balanceOf(gp)
            + legacySupply();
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

    /// @dev Only the GP, and only while the fund has not moved to a new version.
    function _onlyGP() private view {
        require(msg.sender == gp, "Fund: only GP");
        require(successor == address(0), "Fund: moved to a new version");
    }

    /// @dev Runs a FundOps step as this fund (delegatecall) and passes on its revert.
    function _ops(bytes memory data) private returns (bytes memory r) {
        bool ok;
        (ok, r) = address(ops).delegatecall(data);
        if (!ok) {
            assembly {
                revert(add(r, 32), mload(r))
            }
        }
    }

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

    function _emitNAV() private {
        emit NAVUpdated(navPerToken(), marketPrice(), block.timestamp);
    }
}
