// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

interface IERC20Like {
    function balanceOf(address) external view returns (uint256);
    function approve(address spender, uint256 value) external returns (bool);
    function transfer(address to, uint256 value) external returns (bool);
    function transferFrom(address from, address to, uint256 value) external returns (bool);
}

interface INavSource {
    function navPerToken() external view returns (uint256);
    function issue(address to, uint256 tokens) external;
    function issuable() external view returns (uint256);
    function issuePrice() external view returns (uint256);
    function fee(uint256 usdc) external;
    function YEAR() external view returns (uint256);
    function VOTING_PERIOD() external view returns (uint256);
}

/// @title OrderBook - the secondary market of one sub-fund
/// @notice The ladder is the liquidity pool. Four sources of liquidity:
///
///         1. Below the reference price, 46 bid rungs: 40 core rungs in steps of
///            0.5% (NAV -0.5% to -20%) and 6 emergency rungs in steps of 5%
///            (-25% to -50%). The reference price is NAV, lowered by an age gap
///            that grows with the time since the last valuation. A rung that buys
///            puts 75% of the tokens back on offer one step higher; the other 25%
///            stay with the fund as treasury stock.
///
///         2. Outside depositors: anyone can place mUSDC on a rung. At every rung
///            their cash is used before the fund's, and they own what it buys.
///            Withdrawals wait one voting period.
///
///         3. Above NAV, new tokens in the amount holders approved, at the fund's
///            issue price: max(NAV, market average) +0.2%, never below NAV.
///
///         4. Limit orders of holders.
///
///         Between two valuations the fund's own rungs pay out at most 25% of the
///         cash they held at the last valuation: a wrong NAV can cost the fund at
///         most a quarter of its bid cash before the next mark.
///         Whoever takes liquidity pays 0.07% to the fund; resting orders pay nothing.
contract OrderBook {
    uint256 public constant LEVELS = 46;              // bid rungs below the reference price
    uint256 public constant CORE_LEVELS = 40;         // NAV -0.5% ... -20%
    uint256 public constant CORE_STEP_BPS = 50;       // 0.5% per core rung
    uint256 public constant EMERGENCY_STEP_BPS = 500; // 5% per emergency rung, -25% ... -50%
    uint256 public constant REOFFER_BPS = 7500;       // 75% of what the fund buys goes back on offer
    uint256 public constant TAKER_FEE_BPS = 7;        // 0.07%, paid in mUSDC to the fund
    uint256 public constant MIN_ORDER = 1e6;          // smallest resting order: 1 token
    uint256 public constant MAX_OUT_BPS = 2500;       // fund bid cash that may go out between two marks
    uint256 public constant AGE_BPS_PER_MONTH = 50;   // reference price falls 0.5% per month since the mark
    uint256 public constant MAX_AGE_BPS = 500;        // ... by at most 5%

    uint256 private constant ONE = 1e6;
    uint256 private constant BPS = 10_000;
    uint256 private constant RUNGS = LEVELS;
    uint256 private constant EMERGENCY = LEVELS - CORE_LEVELS;
    uint256 private constant NO_CAP = type(uint128).max;
    uint256 private constant ACC = 1e18;

    IERC20Like public immutable token;
    IERC20Like public immutable usdc;
    address public immutable fund;

    /// @dev Rung 0 bids at -50%, rung 45 at -0.5%. Each offers what it bought at the next rung's bid.
    struct Rung {
        uint128 tokens; // the fund's tokens on offer here
        uint128 cash;   // the fund's bid cash here
    }

    /// @dev Outside depositors' cash on a rung, pooled. `acc` grows by the tokens bought per share.
    struct Ext {
        uint128 cash;
        uint128 shares;
    }

    struct Position {
        uint128 shares;
        uint32 round;
        uint64 unlockAt; // 0 = no withdrawal requested
        uint256 accSnap;
    }

    struct Order {
        address maker;
        bool isBuy;
        uint64 price;   // mUSDC per token, 6 decimals
        uint128 tokens; // still open; 0 = filled or cancelled
        uint128 cash;   // buy orders: mUSDC still in escrow
    }

    Rung[RUNGS] private rungs;
    Ext[RUNGS] private ext;
    uint256[RUNGS] private extAcc;
    uint32[RUNGS] private extRound;
    mapping(uint256 => mapping(uint256 => uint256)) private roundEndAcc; // rung => round => acc when it ended
    mapping(uint256 => mapping(address => Position)) private positions;  // rung => depositor => position

    /// @dev Where bids and resale offers meet: rungs below hold cash, rungs above hold tokens.
    uint256 public edge;
    uint128 private fundTokens; // on offer plus retired
    uint128 private fundCash;
    /// @notice The fund's tokens kept out of the market: 25% of everything its rungs bought.
    uint256 public retiredTokens;
    bool public seeded;

    // valuation clock and outflow limit, reset by the fund at every mark
    uint256 public lastMark;
    uint256 public cashAtMark;
    uint256 public outSinceMark;
    uint256 private monthSecs;
    uint256 public withdrawDelay;

    /// @notice Moving average of fill prices (horizon: one voting period). Only ever raises the issue price.
    uint256 public emaPrice;
    uint256 private emaTime;

    Order[] public orders;
    uint256[] private openIds;
    mapping(uint256 => uint256) private openSlot; // 1-based position in openIds

    /// @notice Price of the most recent fill.
    uint256 public lastPrice;

    bool private locked;

    event Seeded(uint256 usdc);
    event Refilled(uint256 usdc);
    event Marked(uint256 cashAtMark);
    event Issued(address indexed buyer, uint256 tokens, uint256 usdc);
    event Trade(address indexed trader, bool usdcForToken, uint256 amountIn, uint256 amountOut, uint256 priceAfter);
    event OrderPlaced(uint256 indexed id, address indexed maker, bool isBuy, uint256 price, uint256 tokens);
    event OrderFilled(uint256 indexed id, address indexed taker, uint256 tokens, uint256 usdc);
    event OrderCancelled(uint256 indexed id);
    event BidDeposited(uint256 indexed rung, address indexed who, uint256 usdc, uint256 shares);
    event BidWithdrawn(uint256 indexed rung, address indexed who, uint256 usdc, uint256 tokens);
    event BidTokensClaimed(uint256 indexed rung, address indexed who, uint256 tokens);

    modifier nonReentrant() {
        require(!locked, "Book: reentrancy");
        locked = true;
        _;
        locked = false;
    }

    modifier onlyFund() {
        require(msg.sender == fund, "Book: only the fund");
        _;
    }

    constructor(address token_, address usdc_, address fund_) {
        token = IERC20Like(token_);
        usdc = IERC20Like(usdc_);
        fund = fund_;
    }

    // ------------------------------------------------------------------
    // The fund's ladder
    // ------------------------------------------------------------------

    uint256 private constant WEIGHT_TOTAL = 1200;

    /// @dev Share of the fund's ladder cash on one rung, in parts of WEIGHT_TOTAL:
    ///      core rungs 24 each (80% in total), emergency rungs 40 each (20%).
    function _weight(uint256 i) private pure returns (uint256) {
        return i < EMERGENCY ? 40 : 24;
    }

    /// @dev Distance of rung i below the reference price, in basis points.
    function _depth(uint256 i) private pure returns (uint256) {
        if (i >= EMERGENCY) return (RUNGS - i) * CORE_STEP_BPS;
        return CORE_LEVELS * CORE_STEP_BPS + (EMERGENCY - i) * EMERGENCY_STEP_BPS;
    }

    /// @notice The fund places its liquidity once, when the sale closes. There is no function to take it out.
    function seed(uint256 usdcAmount) external nonReentrant onlyFund {
        require(!seeded, "Book: already seeded");
        require(usdcAmount >= WEIGHT_TOTAL, "Book: zero amount");
        seeded = true;
        uint256 placed;
        for (uint256 i = 0; i < RUNGS; i++) {
            uint256 c = (usdcAmount * _weight(i)) / WEIGHT_TOTAL;
            rungs[i].cash = uint128(c);
            placed += c;
        }
        rungs[RUNGS - 1].cash += uint128(usdcAmount - placed);
        edge = RUNGS - 1;
        fundCash = uint128(usdcAmount);
        monthSecs = INavSource(fund).YEAR() / 12;
        withdrawDelay = INavSource(fund).VOTING_PERIOD();
        lastMark = block.timestamp;
        cashAtMark = usdcAmount;
        _in(usdc, usdcAmount);
        // read NAV only after the cash has moved, so it is not counted in the vault and in the book at once
        emaPrice = INavSource(fund).navPerToken();
        emaTime = block.timestamp;
        emit Seeded(usdcAmount);
    }

    /// @notice The fund adds cash to its bids, from the market downwards, up to each rung's share of `target`.
    function refill(uint256 usdcAmount, uint256 target, uint256 maxRungs) external nonReentrant onlyFund returns (uint256 used) {
        require(seeded, "Book: market not open");
        for (uint256 i = edge + 1; i > 0 && maxRungs > 0 && used < usdcAmount; i--) {
            maxRungs--;
            uint256 want = (target * _weight(i - 1)) / WEIGHT_TOTAL;
            uint256 have = rungs[i - 1].cash;
            if (have >= want) continue;
            uint256 add = want - have;
            if (add > usdcAmount - used) add = usdcAmount - used;
            rungs[i - 1].cash = uint128(have + add);
            used += add;
        }
        fundCash += uint128(used);
        cashAtMark += used;
        if (used > 0) _in(usdc, used);
        emit Refilled(used);
    }

    /// @notice The fund takes back what its rungs earned above each rung's share of `target`.
    function skim(uint256 target) external nonReentrant onlyFund returns (uint256 taken) {
        for (uint256 i = 0; i < RUNGS; i++) {
            uint256 want = (target * _weight(i)) / WEIGHT_TOTAL;
            if (rungs[i].tokens > 0 || rungs[i].cash <= want) continue;
            taken += rungs[i].cash - want;
            rungs[i].cash = uint128(want);
        }
        fundCash -= uint128(taken);
        if (taken > 0) _out(usdc, fund, taken);
    }

    /// @notice A new valuation: the age gap starts again and the outflow limit is reset.
    function onMark() external onlyFund {
        lastMark = block.timestamp;
        cashAtMark = fundCash;
        outSinceMark = 0;
        emit Marked(fundCash);
    }

    /// @notice What the fund owns in this book: (tokens, mUSDC). Depositors' cash and tokens are not included.
    function inventory() external view returns (uint256 tokens, uint256 cash) {
        return (fundTokens, fundCash);
    }

    /// @notice The fund's tokens on offer right now (bought tokens put back for sale).
    function reofferTokens() public view returns (uint256) {
        return fundTokens - retiredTokens;
    }

    /// @notice How far the reference price sits below NAV because the mark is getting old, in bps.
    function ageBps() public view returns (uint256 a) {
        if (!seeded || monthSecs == 0) return 0;
        a = ((block.timestamp - lastMark) * AGE_BPS_PER_MONTH) / monthSecs;
        if (a > MAX_AGE_BPS) a = MAX_AGE_BPS;
    }

    /// @notice The price the ladder hangs from: NAV minus the age gap.
    function referencePrice() public view returns (uint256) {
        if (!seeded) return 0;
        return (INavSource(fund).navPerToken() * (BPS - ageBps())) / BPS;
    }

    /// @notice Fund bid cash that may still go out before the next mark.
    function outflowLeft() public view returns (uint256) {
        uint256 cap = (cashAtMark * MAX_OUT_BPS) / BPS;
        return outSinceMark >= cap ? 0 : cap - outSinceMark;
    }

    function _price(uint256 ref, uint256 i) private pure returns (uint256) {
        return (ref * (BPS - _depth(i))) / BPS;
    }

    /// @dev What a rung asks for the tokens it bought: the next rung's bid; the top rung asks the reference price.
    function _ask(uint256 ref, uint256 i) private pure returns (uint256) {
        return i + 1 < RUNGS ? _price(ref, i + 1) : ref;
    }

    /// @notice The price at which new tokens are on offer right now.
    function issuePrice() public view returns (uint256) {
        return seeded ? INavSource(fund).issuePrice() : 0;
    }

    /// @notice The ladder as it stands: reference price, per rung the bid, the fund's tokens (offered at
    ///         the next rung's bid; the top rung at the reference price) and cash, depositors' cash;
    ///         `at` is where bids and offers meet.
    function ladder()
        external
        view
        returns (
            uint256 ref,
            uint256[] memory bids,
            uint256[] memory tokens,
            uint256[] memory cash,
            uint256 at,
            uint256[] memory depositorCash
        )
    {
        ref = referencePrice();
        at = edge;
        bids = new uint256[](RUNGS);
        tokens = new uint256[](RUNGS);
        cash = new uint256[](RUNGS);
        depositorCash = new uint256[](RUNGS);
        for (uint256 i = 0; i < RUNGS; i++) {
            bids[i] = _price(ref, i);
            tokens[i] = rungs[i].tokens;
            cash[i] = rungs[i].cash;
            depositorCash[i] = ext[i].cash;
        }
    }

    /// @notice The fund's own price: middle between the best bid (fund or depositors) and the
    ///         fund's best offer (a rung that holds tokens, otherwise approved new tokens).
    function spotPrice() public view returns (uint256) {
        uint256 ref = referencePrice();
        if (ref == 0) return 0;
        uint256 e = edge;
        uint256 ask;
        if (rungs[e].tokens > 0) ask = _ask(ref, e);
        else if (INavSource(fund).issuable() > 0) ask = INavSource(fund).issuePrice();
        uint256 bid;
        for (uint256 i = e + 1; i > 0; i--) {
            uint256 p = _price(ref, i - 1);
            if (_bidSize(rungs[i - 1].cash + ext[i - 1].cash, p) > 0) { bid = p; break; }
        }
        if (bid == 0) return ask;
        if (ask == 0) return bid;
        return (ask + bid) / 2;
    }

    // ------------------------------------------------------------------
    // Outside depositors on the rungs
    // ------------------------------------------------------------------

    /// @notice Place mUSDC as a bid on rung `i` (0 = -50%, 45 = -0.5%). Your cash is used before the
    ///         fund's at that rung; the tokens it buys are yours to claim.
    function depositBid(uint256 i, uint256 amount) external nonReentrant returns (uint256 shares) {
        require(seeded, "Book: market not open");
        require(i < RUNGS, "Book: no such rung");
        require(amount >= ONE, "Book: below 1 mUSDC");
        Position storage p = positions[i][msg.sender];
        _harvest(i, p);
        if (p.round != extRound[i]) {
            p.shares = 0;
            p.round = extRound[i];
        }
        Ext storage x = ext[i];
        shares = x.shares == 0 || x.cash == 0 ? amount : (amount * x.shares) / x.cash;
        x.cash += uint128(amount);
        x.shares += uint128(shares);
        p.shares += uint128(shares);
        p.accSnap = extAcc[i];
        p.unlockAt = 0;
        _in(usdc, amount);
        emit BidDeposited(i, msg.sender, amount, shares);
    }

    /// @notice Start the waiting period for taking a deposit out. Until it ends, the cash keeps bidding.
    function requestWithdraw(uint256 i) external {
        Position storage p = positions[i][msg.sender];
        require(p.shares > 0 && p.round == extRound[i], "Book: no open deposit");
        p.unlockAt = uint64(block.timestamp + withdrawDelay);
    }

    /// @notice Take a deposit out after the waiting period: your share of the rung's cash and your tokens.
    function withdrawBid(uint256 i) external nonReentrant returns (uint256 cashOut, uint256 tokensOut) {
        Position storage p = positions[i][msg.sender];
        tokensOut = _harvest(i, p);
        if (p.round == extRound[i] && p.shares > 0) {
            require(p.unlockAt != 0 && block.timestamp >= p.unlockAt, "Book: withdrawal locked");
            Ext storage x = ext[i];
            cashOut = (uint256(p.shares) * x.cash) / x.shares;
            x.cash -= uint128(cashOut);
            x.shares -= p.shares;
            if (cashOut > 0) _out(usdc, msg.sender, cashOut);
        }
        p.shares = 0;
        p.unlockAt = 0;
        emit BidWithdrawn(i, msg.sender, cashOut, tokensOut);
    }

    /// @notice Collect the tokens your bid has bought so far.
    function claimBidTokens(uint256 i) external nonReentrant returns (uint256 tokensOut) {
        tokensOut = _harvest(i, positions[i][msg.sender]);
    }

    /// @notice A depositor's position: shares, cash still bidding, tokens to collect, when it unlocks.
    function bidOf(uint256 i, address who) external view returns (uint256 shares, uint256 cash, uint256 tokensDue, uint256 unlockAt) {
        Position storage p = positions[i][who];
        tokensDue = _pending(i, p);
        unlockAt = p.unlockAt;
        if (p.round == extRound[i] && ext[i].shares > 0) {
            shares = p.shares;
            cash = (uint256(p.shares) * ext[i].cash) / ext[i].shares;
        }
    }

    function _pending(uint256 i, Position storage p) private view returns (uint256) {
        if (p.shares == 0) return 0;
        uint256 accNow = p.round == extRound[i] ? extAcc[i] : roundEndAcc[i][p.round];
        return (uint256(p.shares) * (accNow - p.accSnap)) / ACC;
    }

    function _harvest(uint256 i, Position storage p) private returns (uint256 t) {
        t = _pending(i, p);
        if (p.round != extRound[i]) p.shares = 0; // the round this deposit was in is spent
        p.accSnap = extAcc[i];
        if (t > 0) {
            _out(token, msg.sender, t);
            emit BidTokensClaimed(i, msg.sender, t);
        }
    }

    // ------------------------------------------------------------------
    // Matching
    // ------------------------------------------------------------------

    struct Match {
        Rung[] rung;    // the fund's rungs this trade read, as they are after it
        Ext[] ext;      // depositors' cash on them
        uint256[] extTok; // tokens bought for depositors on each rung
        bool[] loaded;
        uint256 lo;
        uint256 hi;
        uint256 edge;
        uint256[] fill; // tokens taken from each named order
        uint256 tokens; // tokens traded
        uint256 cash;   // mUSDC traded, before the taker fee
        uint256 last;   // price of the last fill
        uint256 issued;
        uint256 issueCash;
        uint256 retired;  // tokens the fund's rungs bought and keep off the market
        uint256 fundOut;  // fund bid cash this trade used
    }

    struct Cursor {
        uint256 ref;
        uint256 issuePx;
        uint256 i;
        uint256 j;
        uint256 prevPrice;
        uint256 prevId;
        uint256 maxTokens;
        uint256 maxCash;
        uint256 limit;
        uint256 issuable;
        uint256 capLeft; // fund bid cash still allowed out before the next mark
    }

    function _match(bool buying, uint256 maxTokens, uint256 maxCash, uint256 limit, uint256[] memory ids)
        private
        view
        returns (Match memory m)
    {
        require(seeded, "Book: market not open");
        uint256 e = edge;
        Cursor memory c;
        c.ref = referencePrice();
        c.i = buying ? e : e + 1;
        c.maxTokens = maxTokens;
        c.maxCash = maxCash;
        c.limit = limit;
        if (buying) {
            c.issuable = INavSource(fund).issuable();
            if (c.issuable > 0) c.issuePx = INavSource(fund).issuePrice();
        } else {
            c.capLeft = outflowLeft();
        }
        m.rung = new Rung[](RUNGS);
        m.ext = new Ext[](RUNGS);
        m.extTok = new uint256[](RUNGS);
        m.loaded = new bool[](RUNGS);
        m.lo = RUNGS;
        m.fill = new uint256[](ids.length);
        while (m.tokens < maxTokens && _step(buying, m, c, ids)) {}

        uint256 i = buying || m.lo > e ? e : m.lo;
        while (i < RUNGS && m.loaded[i] && m.rung[i].tokens == 0) i++;
        if (i >= RUNGS) i = RUNGS - 1;
        else if (!buying && !m.loaded[i]) i = e;
        m.edge = i;
    }

    function _load(Match memory m, uint256 i) private view {
        if (m.loaded[i]) return;
        m.rung[i] = rungs[i];
        m.ext[i] = ext[i];
        m.loaded[i] = true;
        if (i < m.lo) m.lo = i;
        if (i > m.hi) m.hi = i;
    }

    function _step(bool buying, Match memory m, Cursor memory c, uint256[] memory ids) private view returns (bool) {
        (uint256 rungPrice, uint256 rungAvail) = _nextRung(buying, m, c);
        (uint256 orderPrice, uint256 orderAvail) = _nextOrder(buying, c, ids);
        if (rungAvail == 0 && orderAvail == 0) return false;

        bool useOrder = orderAvail > 0 && (rungAvail == 0 || (buying ? orderPrice <= rungPrice : orderPrice >= rungPrice));
        uint256 p = useOrder ? orderPrice : rungPrice;
        if (buying ? p > c.limit : p < c.limit) return false;

        uint256 q = useOrder ? orderAvail : rungAvail;
        if (q > c.maxTokens - m.tokens) q = c.maxTokens - m.tokens;
        uint256 cash;
        if (buying) {
            uint256 afford = ((c.maxCash - m.cash) * ONE) / p;
            if (q > afford) q = afford;
            if (q == 0) return false;
            cash = (q * p + ONE - 1) / ONE;
        } else {
            cash = (q * p) / ONE;
            if (cash == 0) return false;
        }
        m.tokens += q;
        m.cash += cash;
        m.last = p;

        if (useOrder) {
            m.fill[c.j] = q;
            c.prevPrice = orderPrice;
            c.prevId = ids[c.j];
            c.j++;
        } else if (buying && c.i == RUNGS) {
            m.issued += q;
            m.issueCash += cash;
            c.issuable -= q;
        } else if (buying) {
            m.rung[c.i].tokens -= uint128(q);
            m.rung[c.i].cash += uint128(cash);
        } else {
            _fillBid(m, c, c.i - 1, q, cash);
        }
        return true;
    }

    /// @dev A sale into rung r: depositors' cash first, then the fund's, within the outflow limit.
    function _fillBid(Match memory m, Cursor memory c, uint256 r, uint256 q, uint256 cash) private pure {
        uint256 extUsed = cash < m.ext[r].cash ? cash : m.ext[r].cash;
        uint256 fundUsed = cash - extUsed;
        uint256 extTok = fundUsed == 0 ? q : (q * extUsed) / cash;
        uint256 fundTok = q - extTok;
        m.ext[r].cash -= uint128(extUsed);
        m.extTok[r] += extTok;
        m.rung[r].cash -= uint128(fundUsed);
        uint256 back = (fundTok * REOFFER_BPS) / BPS;
        m.rung[r].tokens += uint128(back);
        m.retired += fundTok - back;
        m.fundOut += fundUsed;
        c.capLeft -= fundUsed;
    }

    function _nextRung(bool buying, Match memory m, Cursor memory c) private view returns (uint256 price, uint256 avail) {
        if (buying) {
            for (; c.i < RUNGS; c.i++) {
                _load(m, c.i);
                if (m.rung[c.i].tokens == 0) continue;
                price = _ask(c.ref, c.i);
                if (price > 0) return (price, m.rung[c.i].tokens);
            }
            if (c.issuePx > 0 && c.issuable > 0) return (c.issuePx, c.issuable);
        } else {
            for (; c.i > 0; c.i--) {
                _load(m, c.i - 1);
                price = _price(c.ref, c.i - 1);
                uint256 fundCash_ = m.rung[c.i - 1].cash;
                if (fundCash_ > c.capLeft) fundCash_ = c.capLeft;
                avail = _bidSize(m.ext[c.i - 1].cash + fundCash_, price);
                if (avail > 0) return (price, avail);
                // the outflow limit stopped the fund here: it does not bid further down in this trade
                if (fundCash_ < m.rung[c.i - 1].cash) c.capLeft = 0;
            }
        }
        return (0, 0);
    }

    function _nextOrder(bool buying, Cursor memory c, uint256[] memory ids) private view returns (uint256 price, uint256 avail) {
        for (; c.j < ids.length; c.j++) {
            uint256 id = ids[c.j];
            Order storage o = orders[id];
            require(o.isBuy != buying, "Book: order on the wrong side");
            price = o.price;
            require(
                c.j == 0 || (buying ? price > c.prevPrice : price < c.prevPrice) || (price == c.prevPrice && id > c.prevId),
                "Book: orders not sorted"
            );
            if (o.tokens > 0 && (buying || (uint256(o.tokens) * price) / ONE > 0)) return (price, o.tokens);
            c.prevPrice = price;
            c.prevId = id;
        }
        return (0, 0);
    }

    function _bidSize(uint256 cash, uint256 price) private pure returns (uint256 size) {
        if (price == 0) return 0;
        size = (cash * ONE) / price;
        if ((size * price) / ONE == 0) return 0;
    }

    function _fee(uint256 cash) private pure returns (uint256) {
        return (cash * TAKER_FEE_BPS + BPS - 1) / BPS;
    }

    function _writeLadder(Match memory m) private {
        uint256 tBefore; uint256 tAfter; uint256 cBefore; uint256 cAfter;
        for (uint256 n = m.lo; n <= m.hi && n < RUNGS; n++) {
            if (!m.loaded[n]) continue;
            Rung storage r = rungs[n];
            if (r.tokens != m.rung[n].tokens || r.cash != m.rung[n].cash) {
                tBefore += r.tokens; cBefore += r.cash;
                tAfter += m.rung[n].tokens; cAfter += m.rung[n].cash;
                rungs[n] = m.rung[n];
            }
            Ext storage x = ext[n];
            if (x.cash != m.ext[n].cash) {
                if (m.extTok[n] > 0) extAcc[n] += (m.extTok[n] * ACC) / x.shares;
                x.cash = m.ext[n].cash;
                if (x.cash < ONE) {
                    // the depositors' cash on this rung is spent: close the round. Less than 1 mUSDC
                    // left over joins the fund's bid here; kept in the round, it would let the next
                    // deposit buy an absurd number of shares and later fills would round to nothing.
                    if (x.cash > 0) {
                        rungs[n].cash += x.cash;
                        cAfter += x.cash;
                        x.cash = 0;
                    }
                    roundEndAcc[n][extRound[n]] = extAcc[n];
                    extRound[n] += 1;
                    x.shares = 0;
                }
            }
        }
        fundTokens = uint128(fundTokens + tAfter + m.retired - tBefore);
        fundCash = uint128(fundCash + cAfter - cBefore);
        retiredTokens += m.retired;
        outSinceMark += m.fundOut;
        if (edge != m.edge) edge = m.edge;
    }

    /// @dev Moving average of fill prices; a long pause gives the next fill full weight.
    function _observe(uint256 p) private {
        if (p == 0) return;
        uint256 h = withdrawDelay == 0 ? 1 : withdrawDelay;
        uint256 dt = block.timestamp - emaTime;
        if (dt >= h) emaPrice = p;
        else if (p > emaPrice) emaPrice += ((p - emaPrice) * dt) / h;
        else emaPrice -= ((emaPrice - p) * dt) / h;
        emaTime = block.timestamp;
    }

    function _settle(bool buying, Match memory m, uint256[] memory ids) private returns (uint256 fee) {
        fee = _fee(m.cash);
        if (buying) {
            _in(usdc, m.cash + fee);
        } else {
            _in(token, m.tokens);
        }

        _writeLadder(m);
        if (m.issued > 0) {
            _out(usdc, fund, m.issueCash);
            INavSource(fund).issue(address(this), m.issued);
            emit Issued(msg.sender, m.issued, m.issueCash);
        }

        for (uint256 k = 0; k < ids.length; k++) {
            uint256 q = m.fill[k];
            if (q == 0) continue;
            Order storage o = orders[ids[k]];
            uint256 paid;
            o.tokens -= uint128(q);
            if (buying) {
                paid = (q * o.price + ONE - 1) / ONE;
                _out(usdc, o.maker, paid);
            } else {
                paid = (q * o.price) / ONE;
                o.cash -= uint128(paid);
                _out(token, o.maker, q);
            }
            emit OrderFilled(ids[k], msg.sender, q, paid);
            if (o.tokens == 0) _close(ids[k], o);
        }

        if (fee > 0) {
            _out(usdc, fund, fee);
            INavSource(fund).fee(fee);
        }
        if (buying) {
            _out(token, msg.sender, m.tokens);
        } else {
            _out(usdc, msg.sender, m.cash - fee);
        }
        lastPrice = m.last;
        _observe(m.last);
        emit Trade(msg.sender, buying, buying ? m.cash + fee : m.tokens, buying ? m.tokens : m.cash - fee, spotPrice());
    }

    // ------------------------------------------------------------------
    // Market orders
    // ------------------------------------------------------------------

    /// @notice Buy tokens for at most `usdcIn` (fee included), at whatever the book offers.
    function buy(uint256 usdcIn, uint256 minTokenOut, uint256[] calldata ids)
        external
        nonReentrant
        returns (uint256 tokenOut, uint256 usdcSpent)
    {
        return _buy(usdcIn, type(uint256).max, minTokenOut, ids);
    }

    /// @notice Buy at no more than `maxPrice` per token: used by the fund's buyback.
    function buyUpTo(uint256 usdcIn, uint256 maxPrice, uint256 minTokenOut, uint256[] calldata ids)
        external
        nonReentrant
        returns (uint256 tokenOut, uint256 usdcSpent)
    {
        return _buy(usdcIn, maxPrice, minTokenOut, ids);
    }

    function _buy(uint256 usdcIn, uint256 maxPrice, uint256 minTokenOut, uint256[] calldata ids)
        private
        returns (uint256, uint256)
    {
        Match memory m = _match(true, NO_CAP, (usdcIn * BPS) / (BPS + TAKER_FEE_BPS), maxPrice, ids);
        require(m.tokens > 0, "Book: nothing to buy");
        require(m.tokens >= minTokenOut, "Book: slippage");
        return (m.tokens, m.cash + _settle(true, m, ids));
    }

    /// @notice Sell up to `tokenIn` tokens at whatever the book bids.
    function sell(uint256 tokenIn, uint256 minUSDCOut, uint256[] calldata ids)
        external
        nonReentrant
        returns (uint256 usdcOut, uint256 tokenSold)
    {
        Match memory m = _match(false, tokenIn, NO_CAP, 0, ids);
        require(m.tokens > 0, "Book: nothing to sell into");
        require(m.cash - _fee(m.cash) >= minUSDCOut, "Book: slippage");
        return (m.cash - _settle(false, m, ids), m.tokens);
    }

    function quoteBuy(uint256 usdcIn, uint256[] calldata ids)
        external
        view
        returns (uint256 tokenOut, uint256 usdcSpent, uint256 priceAtEnd)
    {
        Match memory m = _match(true, NO_CAP, (usdcIn * BPS) / (BPS + TAKER_FEE_BPS), type(uint256).max, ids);
        return (m.tokens, m.cash + _fee(m.cash), m.last);
    }

    function quoteSell(uint256 tokenIn, uint256[] calldata ids)
        external
        view
        returns (uint256 usdcOut, uint256 tokenSold, uint256 priceAtEnd)
    {
        Match memory m = _match(false, tokenIn, NO_CAP, 0, ids);
        return (m.cash - _fee(m.cash), m.tokens, m.last);
    }

    // ------------------------------------------------------------------
    // Limit orders
    // ------------------------------------------------------------------

    function limitBuy(uint256 tokenAmount, uint256 price, uint256[] calldata ids)
        external
        nonReentrant
        returns (uint256 id, uint256 filled)
    {
        _checkOrder(tokenAmount, price);
        Match memory m = _match(true, tokenAmount, NO_CAP, price, ids);
        if (m.tokens > 0) _settle(true, m, ids);
        filled = m.tokens;
        id = type(uint256).max;
        uint256 rest = tokenAmount - filled;
        if (rest >= MIN_ORDER) {
            uint256 escrow = (rest * price + ONE - 1) / ONE;
            _in(usdc, escrow);
            id = _rest(true, price, rest, escrow);
        }
    }

    function limitSell(uint256 tokenAmount, uint256 price, uint256[] calldata ids)
        external
        nonReentrant
        returns (uint256 id, uint256 filled)
    {
        _checkOrder(tokenAmount, price);
        Match memory m = _match(false, tokenAmount, NO_CAP, price, ids);
        if (m.tokens > 0) _settle(false, m, ids);
        filled = m.tokens;
        id = type(uint256).max;
        uint256 rest = tokenAmount - filled;
        if (rest >= MIN_ORDER) {
            _in(token, rest);
            id = _rest(false, price, rest, 0);
        }
    }

    function cancel(uint256 id) external nonReentrant {
        Order storage o = orders[id];
        require(o.maker == msg.sender, "Book: not your order");
        require(o.tokens > 0, "Book: order not open");
        uint256 tokens = o.tokens;
        o.tokens = 0;
        if (!o.isBuy) _out(token, msg.sender, tokens);
        emit OrderCancelled(id);
        _close(id, o);
    }

    function _checkOrder(uint256 tokenAmount, uint256 price) private pure {
        require(tokenAmount >= MIN_ORDER, "Book: order below 1 token");
        require(price > 0 && price <= type(uint64).max, "Book: bad price");
    }

    function _rest(bool isBuy, uint256 price, uint256 tokens, uint256 escrow) private returns (uint256 id) {
        id = orders.length;
        orders.push(Order(msg.sender, isBuy, uint64(price), uint128(tokens), uint128(escrow)));
        openIds.push(id);
        openSlot[id] = openIds.length;
        emit OrderPlaced(id, msg.sender, isBuy, price, tokens);
    }

    function _close(uint256 id, Order storage o) private {
        uint256 left = o.cash;
        if (left > 0) {
            o.cash = 0;
            _out(usdc, o.maker, left);
        }
        uint256 slot = openSlot[id];
        uint256 lastId = openIds[openIds.length - 1];
        openIds[slot - 1] = lastId;
        openSlot[lastId] = slot;
        openIds.pop();
        delete openSlot[id];
    }

    function _in(IERC20Like t, uint256 amount) private {
        require(t.transferFrom(msg.sender, address(this), amount), "Book: transfer in failed");
    }

    function _out(IERC20Like t, address to, uint256 amount) private {
        require(t.transfer(to, amount), "Book: transfer out failed");
    }

    function orderCount() external view returns (uint256) {
        return orders.length;
    }

    function openOrders()
        external
        view
        returns (
            uint256[] memory ids,
            address[] memory makers,
            bool[] memory isBuy,
            uint256[] memory prices,
            uint256[] memory tokens
        )
    {
        uint256 n = openIds.length;
        ids = new uint256[](n);
        makers = new address[](n);
        isBuy = new bool[](n);
        prices = new uint256[](n);
        tokens = new uint256[](n);
        for (uint256 k = 0; k < n; k++) {
            Order storage o = orders[openIds[k]];
            ids[k] = openIds[k];
            makers[k] = o.maker;
            isBuy[k] = o.isBuy;
            prices[k] = o.price;
            tokens[k] = o.tokens;
        }
    }
}
