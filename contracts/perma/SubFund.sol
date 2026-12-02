// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "./FundToken.sol";
import "./OrderBook.sol";
import "./GPVesting.sol";

interface IComponentDeployer {
    function deploy(string calldata name, string calldata symbol, address usdc, uint256 yearSeconds)
        external
        returns (address token, address book, address vesting);
}

/// @title SubFund - one permanent-capital sub-fund under the umbrella
/// @notice Issued once, never wound up. There are no capital calls, no
///         redemptions and no distributions: profits stay in the fund and
///         raise NAV per token. Holders exit by selling in the order book.
///
///         What the code enforces (no manager discretion):
///           - primary sale at a fixed $1.00, hard-capped
///           - 5% of the sale cash as permanent, fund-owned liquidity: 46 bid
///             rungs below the reference price (40 core rungs in 0.5% steps to
///             -20%, 6 emergency rungs in 5% steps to -50%); 75% of what a rung
///             buys goes back on offer one step higher, 25% stays with the fund;
///             at most 25% of the bid cash goes out between two valuations;
///             refills from the vault count bid cash only, at most 2% of net
///             assets per voting period; earnings stay on the ladder up to 10%
///           - new tokens only in the amount holders approved (at most 10% of
///             eligible supply per vote, 20% per year, lapsing after a quarter),
///             never below NAV: at max(NAV, market average) +0.2%, in the book or
///             directly via mint(); off for a day after each valuation and while
///             the fund still offers cheaper tokens it bought back
///           - management fee paid in tokens: 2% of initial supply per year,
///             10-year lifetime cap, each tranche locked for one year
///           - a surplus pot (trading fees and what the ladder earns) that pays
///             for buybacks and dividends; both only when the GP proposes
///             them and holders approve
///           - the GP is the manager for good: holders cannot replace him; he can
///             move the role to a new wallet of his own in two steps
///
///         What stays a trust assumption: the value of off-chain
///         investments is reported by the GP (investedValue).
///         Cash and the fund's liquidity in the book are read on-chain and
///         cannot be misstated. Because the ladder is quoted around NAV, a
///         wrong valuation moves the fund's own bids and asks: the most it
///         can cost is the liquidity in the book, 5% of the fund.
contract SubFund {
    uint256 private constant ONE = 1e6; // 1 token and $1.00, both 6 decimals

    // --- primary sale ---
    uint256 public constant IPO_PRICE = 1e6;          // $1.00 per token
    uint256 public constant SALE_CAP = 9_500_000e6;   // tokens sold to investors
    uint256 public constant RESERVE_BPS = 500;        // fund-owned liquidity in the book: 5% of the sale cash, later 5% of net assets
    uint256 public constant RESERVE_CAP_BPS = 1000;   // the ladder may grow from its own earnings up to 10% of net assets
    uint256 public constant REFILL_BPS_PER_PERIOD = 200; // vault cash into the ladder: at most 2% of net assets per voting period

    // --- issuance ---
    uint256 public constant ISSUE_PREMIUM_BPS = 20;   // new tokens: max(NAV, market average) +0.2%, never below NAV
    uint256 public constant MAX_ISSUE_BPS = 1000;     // one approval: at most 10% of eligible supply
    uint256 public constant ANNUAL_ISSUE_BPS = 2000;  // at most 20% of outstanding supply issued per year

    // --- management fee (in tokens, no NAV input needed) ---
    uint256 public constant FEE_BPS_PER_YEAR = 200;   // 2% of initial supply per year
    uint256 public constant FEE_YEARS_CAP = 10;       // fee minting stops for good after 10 tranches

    // --- what a holder vote can be about ---
    uint8 public constant KIND_ISSUANCE = 0; // new tokens for the order book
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
    OrderBook public immutable book;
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

    // surplus: trading fees and ladder profit, part of vault cash, kept apart from
    // the money the GP invests. Buybacks and dividends are paid from it only.
    uint256 public surplus;
    uint256 public buybackApproved;  // mUSDC holders have approved for buybacks
    uint256 public dividendApproved; // mUSDC holders have approved for dividends

    // dividends: cumulative mUSDC per token (scaled by 1e18) and each holder's position in it
    uint256 public dividendPerToken;
    uint256 public dividendsUnclaimed; // declared and not yet collected; no longer part of net assets
    mapping(address => uint256) private dividendSeen;
    mapping(address => uint256) private dividendOwed;

    // issuance state: what holders have approved and the book has not sold yet
    uint256 public issuanceApproved;
    uint256 public issuanceExpiry;   // approvals lapse at this time (a quarter of a year after the vote)
    uint256 public lastMarkTime;     // last change of investedValue by the GP
    uint256 public issuedInYear;     // new tokens issued since issueYearStart
    uint256 public issueYearStart;

    // reserve refill limit
    uint256 public refilledInPeriod;
    uint256 public refillPeriodStart;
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


    event Purchased(address indexed investor, uint256 tokens);
    event SaleClosed(uint256 sold, uint256 liquidityTokens, uint256 liquidityUSDC);
    event TokensIssued(uint256 tokens, uint256 stillApproved);
    event Minted(address indexed buyer, uint256 tokens, uint256 usdc, uint256 price);
    event ReserveToppedUp(uint256 usdc, uint256 target);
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


    /// @param components Helper that deploys token, order book and vesting for this
    ///        fund. Keeping that bytecode out of this contract is what keeps
    ///        every contract below the 24 KB size limit (EIP-170).
    constructor(
        string memory name_,
        string memory symbol_,
        address usdc_,
        address gp_,
        uint256 yearSeconds,
        uint256 votingSeconds,
        address components
    ) {
        require(yearSeconds >= 52 && votingSeconds > 0, "Fund: bad periods");
        name = name_;
        usdc = IERC20Like(usdc_);
        gp = gp_;
        YEAR = yearSeconds;
        VOTING_PERIOD = votingSeconds;
        (address t, address b, address v) =
            IComponentDeployer(components).deploy(name_, symbol_, usdc_, yearSeconds);
        token = FundToken(t);
        book = OrderBook(b);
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

    /// @notice Close the sale and open the secondary market at the IPO price.
    ///         The GP can close any time; anyone can close once sold out.
    function closeSale() external {
        require(!saleClosed, "Fund: sale closed");
        require(sold >= 100 * ONE, "Fund: nothing sold");
        require(msg.sender == gp || sold == SALE_CAP, "Fund: only GP before sell-out");
        saleClosed = true;

        // Permanent fund-owned liquidity: cash on the book's bid ladder below
        // NAV. The fund has no function to withdraw it again. No tokens are
        // set aside: above NAV the book issues new ones.
        uint256 liqUSDC = (((sold * RESERVE_BPS) / 10_000) * IPO_PRICE) / ONE;
        usdc.approve(address(book), liqUSDC);
        book.seed(liqUSDC);

        initialSupply = sold;
        lastFeeMint = block.timestamp;
        emit SaleClosed(sold, 0, liqUSDC);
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
        _marked();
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
        _marked();
        _emitNAV();
    }

    /// @notice Cash held directly by the fund.
    function vaultCash() public view returns (uint256) {
        return usdc.balanceOf(address(this));
    }

    /// @notice What the fund owns on the book's ladder: (tokens, mUSDC).
    function ownedLiquidity() public view returns (uint256 tokens, uint256 cash) {
        return book.inventory();
    }

    /// @notice Vault cash the GP can invest: without the surplus pot and without
    ///         dividends that are declared and not collected yet.
    function freeCash() public view returns (uint256) {
        return vaultCash() - surplus - dividendsUnclaimed;
    }

    /// @notice Net assets = vault cash (surplus included, declared dividends not)
    ///         + the fund's cash in the book + reported investments.
    function netAssets() public view returns (uint256) {
        (, uint256 bookCash) = ownedLiquidity();
        return vaultCash() - dividendsUnclaimed + bookCash + investedValue;
    }

    /// @notice Tokens held by investors and the GP. The fund's own tokens on
    ///         the ladder are treasury stock and do not count.
    function outstandingSupply() public view returns (uint256) {
        (uint256 bookTokens, ) = ownedLiquidity();
        return token.totalSupply() - bookTokens;
    }

    /// @notice NAV per token in mUSDC, 6 decimals (1_000000 = $1.00).
    function navPerToken() public view returns (uint256) {
        uint256 supply = outstandingSupply();
        if (supply == 0) return IPO_PRICE;
        return (netAssets() * ONE) / supply;
    }

    /// @notice The ladder's price in mUSDC per token, 6 decimals: the middle
    ///         between its best bid and best ask.
    function marketPrice() public view returns (uint256) {
        return book.spotPrice();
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

    /// @notice The book reports the taker fee it has just paid into the vault.
    function fee(uint256 usdcAmount) external {
        require(msg.sender == address(book), "Fund: only the book");
        surplus += usdcAmount;
        emit SurplusAdded(usdcAmount, surplus);
    }

    /// @notice Anyone can move what the ladder has earned into the surplus pot:
    ///         cash on a rung above its share of 10% of net assets. Below that cap the
    ///         ladder keeps what it earns and grows from its own profit.
    function sweepLadder() external returns (uint256 taken) {
        require(saleClosed, "Fund: sale open");
        taken = book.skim((netAssets() * RESERVE_CAP_BPS) / 10_000);
        surplus += taken;
        emit SurplusAdded(taken, surplus);
    }

    /// @notice The GP buys tokens in the book with surplus money and burns them,
    ///         up to what holders approved. Only while the market is below NAV,
    ///         so a buyback never lowers NAV per token.
    /// @param ids Resting sell orders to buy from, cheapest first (may be empty).
    function buyback(uint256 usdcAmount, uint256[] calldata ids) external onlyGP {
        require(usdcAmount > 0 && usdcAmount <= buybackApproved && usdcAmount <= surplus, "Fund: above approved surplus");
        uint256 navBefore = navPerToken();
        require(marketPrice() < navBefore, "Fund: market not below NAV");

        usdc.approve(address(book), usdcAmount);
        (uint256 bought, uint256 spent) = book.buyUpTo(usdcAmount, navBefore, 1, ids);
        usdc.approve(address(book), 0);
        // the fee on this purchase came back into the surplus through fee()
        buybackApproved -= spent;
        surplus -= spent;
        token.burn(bought);

        require(marketPrice() <= navBefore, "Fund: would push price above NAV");
        emit BuybackExecuted(msg.sender, spent, bought, marketPrice());
        _emitNAV();
    }

    /// @notice The GP pays an approved dividend out of the surplus: mUSDC per token
    ///         to every token in a wallet at this moment. Tokens in the order book,
    ///         tokens locked in a vote and unvested fee tokens get nothing, so
    ///         holders should take their tokens back first.
    function payDividend(uint256 usdcAmount) external onlyGP {
        require(usdcAmount > 0 && usdcAmount <= dividendApproved && usdcAmount <= surplus, "Fund: above approved surplus");
        uint256 entitled = token.totalSupply() - token.balanceOf(address(book)) - token.balanceOf(address(this))
            - token.balanceOf(address(vesting));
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
        return who != address(0) && who != address(book) && who != address(this) && who != address(vesting);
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

    /// @notice Anyone can make the fund bring its bid cash in the book back to
    ///         5% of net assets with vault cash. Only cash counts: tokens the ladder
    ///         bought are not bids. At most 2% of net assets per voting period, so a
    ///         sell-off cannot pull the vault into the ladder again and again.
    function topUpReserve() external returns (uint256 used) {
        require(saleClosed, "Fund: sale open");
        uint256 na = netAssets();
        uint256 target = (na * RESERVE_BPS) / 10_000;
        (, uint256 bookCash) = ownedLiquidity();
        require(bookCash < target, "Fund: reserve at target");
        if (block.timestamp >= refillPeriodStart + VOTING_PERIOD) {
            refillPeriodStart = block.timestamp;
            refilledInPeriod = 0;
        }
        uint256 room = (na * REFILL_BPS_PER_PERIOD) / 10_000;
        require(refilledInPeriod < room, "Fund: refill limit reached");
        uint256 amount = target - bookCash;
        if (amount > room - refilledInPeriod) amount = room - refilledInPeriod;
        if (amount > freeCash()) amount = freeCash();
        usdc.approve(address(book), amount);
        used = book.refill(amount, target, 46);
        usdc.approve(address(book), 0);
        refilledInPeriod += used;
        emit ReserveToppedUp(used, target);
    }

    // ==================================================================
    // 5. Issuance: only what holders approved, only in the open market,
    //    only above NAV
    // ==================================================================

    function issuanceVoteActive() public view returns (bool) {
        return issueProposed > 0 && block.timestamp <= issueDeadline;
    }

    /// @notice The GP asks holders to approve the issue of up to `tokenAmount`
    ///         new tokens. He does not set a price and names no buyer: approved
    ///         tokens are offered to everyone in the order book at NAV +0.2%.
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
        issueYes += tokenAmount;
        require(token.transferFrom(msg.sender, address(this), tokenAmount), "Fund: lock failed");
        emit IssuanceVoted(issueProposalId, msg.sender, tokenAmount);
    }

    /// @notice Executes as soon as more than 50% of eligible supply voted yes.
    ///         The amount is added to what the book may issue.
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
        require(token.transfer(msg.sender, amount), "Fund: unlock failed");
    }

    /// @notice New tokens for a buyer in the order book, at the book's issue
    ///         price above NAV, out of what holders approved. Only the book
    ///         can call this; it has already sent the payment to this vault.
    function issue(address to, uint256 tokenAmount) external {
        require(msg.sender == address(book), "Fund: only the book");
        _issue(to, tokenAmount);
    }

    /// @notice New tokens bought directly from the fund at a fixed price of
    ///         max(NAV, market average) +0.2%, never below NAV. The switch: the mint is
    ///         off while the fund still offers tokens it bought back cheaper in the book,
    ///         and off while the approval has lapsed, in the cooldown after a mark, or
    ///         above the yearly limit.
    /// @return tokensOut New tokens received.
    /// @return usdcSpent mUSDC paid; the rest of `usdcIn` stays with the caller.
    function mint(uint256 usdcIn, uint256 minTokensOut) external returns (uint256 tokensOut, uint256 usdcSpent) {
        require(saleClosed, "Fund: sale open");
        require(book.reofferTokens() == 0, "Fund: cheaper tokens in the book");
        uint256 price = issuePrice();
        tokensOut = (usdcIn * ONE) / price;
        uint256 room = issuable();
        if (tokensOut > room) tokensOut = room;
        require(tokensOut > 0 && tokensOut >= minTokensOut, "Fund: nothing to mint");
        usdcSpent = (tokensOut * price + ONE - 1) / ONE;
        require(usdc.transferFrom(msg.sender, address(this), usdcSpent), "Fund: payment failed");
        emit Minted(msg.sender, tokensOut, usdcSpent, price);
        _issue(msg.sender, tokensOut);
    }

    /// @notice The price of new tokens: the higher of NAV and the book's moving
    ///         average of fill prices, plus 0.2%. By construction never below NAV.
    function issuePrice() public view returns (uint256) {
        uint256 nav = navPerToken();
        uint256 avg = book.emaPrice();
        return ((avg > nav ? avg : nav) * (10_000 + ISSUE_PREMIUM_BPS)) / 10_000;
    }

    /// @notice How many new tokens can be sold right now: the approved amount, unless
    ///         the approval has lapsed, a mark was made less than a day ago (a seventh
    ///         of a voting period), or the yearly limit of 20% is used up.
    function issuable() public view returns (uint256) {
        if (issuanceApproved == 0 || block.timestamp > issuanceExpiry) return 0;
        if (lastMarkTime != 0 && block.timestamp < lastMarkTime + VOTING_PERIOD / 7) return 0;
        uint256 used = block.timestamp >= issueYearStart + YEAR ? 0 : issuedInYear;
        uint256 cap = (outstandingSupply() * ANNUAL_ISSUE_BPS) / 10_000;
        if (used >= cap) return 0;
        return issuanceApproved < cap - used ? issuanceApproved : cap - used;
    }

    function _issue(address to, uint256 tokenAmount) private {
        require(tokenAmount <= issuable(), "Fund: above what may be issued now");
        if (block.timestamp >= issueYearStart + YEAR) {
            issueYearStart = block.timestamp;
            issuedInYear = 0;
        }
        issuedInYear += tokenAmount;
        issuanceApproved -= tokenAmount;
        token.mint(to, tokenAmount);
        emit TokensIssued(tokenAmount, issuanceApproved);
        _emitNAV();
    }

    // ==================================================================
    // 6. Governance: holders vote on issuance and the surplus. The GP is
    //    the fund's manager for good; holders cannot replace him. He can
    //    move his role to a new wallet of his own (lost or compromised key).
    // ==================================================================

    /// @notice Supply that is allowed to vote: everything except unvested
    ///         fee tokens, the fund's own tokens on the ladder and the GP's
    ///         own wallet. Holders' tokens in open sell orders still count:
    ///         they can be taken out of the book and voted.
    function eligibleSupply() public view returns (uint256) {
        (uint256 bookTokens, ) = ownedLiquidity();
        return token.totalSupply()
            - token.balanceOf(address(vesting))
            - bookTokens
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

    function _marked() private {
        lastMarkTime = block.timestamp;
        book.onMark();
    }

    function _emitNAV() private {
        emit NAVUpdated(navPerToken(), marketPrice(), block.timestamp);
    }
}
