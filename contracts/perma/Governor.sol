// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

interface IGovFund {
    function gp() external view returns (address);
    function token() external view returns (address);
    function book() external view returns (address);
    function eligibleSupply() external view returns (uint256);
    function VOTING_PERIOD() external view returns (uint256);
    function RESERVE_BPS() external view returns (uint256);
    function MARK_BOND_BPS() external view returns (uint256);
    function MIN_MARK_BOND() external view returns (uint256);
    function setParam(bytes32 key, uint256 value) external;
}

interface IGovToken {
    function transfer(address to, uint256 value) external returns (bool);
    function transferFrom(address from, address to, uint256 value) external returns (bool);
}

/// @title Governor - holders decide every number of one sub-fund (design/GOVERNANCE.md, phase 1)
/// @notice     GP proposes  ->  holders vote  ->  timelock  ->  anyone executes
///
///         - Only the GP proposes, and names the document behind the proposal by its hash
///           (discussion in Discord, expert opinion). Holders approve or reject.
///         - Holders vote by locking tokens until the vote ends, as in the fund's other votes.
///           The GP cannot vote from his own wallet.
///         - Two classes. Parameter: the value of a number, within its bounds and by at most
///           its step per vote. Constitutional: the bounds and steps themselves, and the
///           quorum, majority and timelock of both classes.
///         - An approved change waits in the timelock. Holders who disagree can sell into
///           the ladder in that time. The timelock has a floor no vote can go below.
///         - Anyone executes once the timelock has run, so the GP cannot sit on a decision.
///
///         The two exceptions to "only the GP proposes" stay in the SubFund: any holder can
///         start the vote to remove the GP, and any holder can dispute a valuation.
contract Governor {
    uint8 public constant PARAMETER = 0;
    uint8 public constant CONSTITUTIONAL = 1;
    uint8 public constant SET_VALUE = 0;   // action: give a parameter a new value
    uint8 public constant SET_BOUNDS = 1;  // action: change min, max and step of a parameter
    uint256 public constant MAX_ACTIONS = 8;

    uint8 private constant ON_FUND = 0;
    uint8 private constant ON_BOOK = 1;
    uint8 private constant ON_SELF = 2;

    struct Param {
        uint8 target;    // fund, book or this Governor
        uint8 class;     // class of a change of its value
        bool exists;
        uint256 value;
        uint256 min;
        uint256 max;
        uint256 maxStep; // largest change of the value in one vote
    }

    struct Action {
        bytes32 key;
        uint8 kind;      // SET_VALUE or SET_BOUNDS
        uint256 a;       // new value, or new min
        uint256 b;       // new max
        uint256 c;       // new step
    }

    struct Proposal {
        bytes32 docHash;   // the document behind it
        uint8 class;
        uint8 state;       // 1 voting, 2 queued, 3 executed, 4 defeated
        uint256 deadline;  // end of the vote
        uint256 eta;       // earliest execution
        uint256 eligible;  // eligible supply when it was proposed
        uint256 quorumBps; // rules in force when it was proposed
        uint256 majorityBps;
        uint256 forVotes;
        uint256 againstVotes;
    }

    IGovFund public immutable fund;
    IGovToken public immutable token;
    address public immutable book;
    /// @notice No vote can set a timelock below this. 2 days in production, short in the demo.
    uint256 public immutable MIN_DELAY;
    uint256 public immutable VOTING_PERIOD;

    bytes32[] public keys;
    mapping(bytes32 => Param) public params;

    Proposal[] public proposals;
    mapping(uint256 => Action[]) private actionsOf;
    mapping(uint256 => mapping(address => uint256)) public lockedFor;
    mapping(uint256 => mapping(address => uint256)) public lockedAgainst;

    event ParamRegistered(bytes32 indexed key, uint8 target, uint8 class, uint256 value, uint256 min, uint256 max, uint256 maxStep);
    event Proposed(uint256 indexed id, uint8 class, bytes32 docHash, uint256 deadline, string memo);
    event Voted(uint256 indexed id, address indexed voter, bool support, uint256 tokens);
    event Queued(uint256 indexed id, uint256 eta);
    event Defeated(uint256 indexed id, uint256 forVotes, uint256 againstVotes, uint256 eligible);
    event Executed(uint256 indexed id);
    event ValueChanged(bytes32 indexed key, uint256 oldValue, uint256 newValue);
    event BoundsChanged(bytes32 indexed key, uint256 min, uint256 max, uint256 maxStep);
    event Withdrawn(uint256 indexed id, address indexed voter, uint256 tokens);

    /// @param paramDelay timelock of a parameter change (7 days in production)
    /// @param constDelay timelock of a constitutional change (14 days in production)
    /// @param minDelay   floor for both (2 days in production)
    constructor(address fund_, uint256 paramDelay, uint256 constDelay, uint256 minDelay) {
        require(minDelay > 0 && paramDelay >= minDelay && constDelay >= paramDelay, "Gov: bad delays");
        fund = IGovFund(fund_);
        token = IGovToken(IGovFund(fund_).token());
        book = IGovFund(fund_).book();
        MIN_DELAY = minDelay;
        VOTING_PERIOD = IGovFund(fund_).VOTING_PERIOD();

        // Today's values, bounds from design/GOVERNANCE.md section 6.
        _register("RESERVE_BPS", ON_FUND, PARAMETER, IGovFund(fund_).RESERVE_BPS(), 200, 2000, 200);
        _register("MARK_BOND_BPS", ON_FUND, PARAMETER, IGovFund(fund_).MARK_BOND_BPS(), 25, 500, 100);
        _register("MIN_MARK_BOND", ON_FUND, PARAMETER, IGovFund(fund_).MIN_MARK_BOND(), 1e6, 1_000e6, 100e6);
        _register("TAKER_FEE_BPS", ON_BOOK, PARAMETER, 7, 0, 50, 10);
        _register("RESALE_MARKUP_BPS", ON_BOOK, PARAMETER, 10, 2, 100, 20);
        _register("ISSUE_PREMIUM_BPS", ON_BOOK, PARAMETER, 20, 0, 200, 50);
        _register("MIN_ORDER", ON_BOOK, PARAMETER, 1e6, 1e4, 1_000e6, 100e6);
        // The rules of voting itself are constitutional.
        _register("PARAM_QUORUM_BPS", ON_SELF, CONSTITUTIONAL, 2000, 500, 5000, 1000);
        _register("PARAM_MAJORITY_BPS", ON_SELF, CONSTITUTIONAL, 5000, 5000, 7500, 1000);
        _register("CONST_QUORUM_BPS", ON_SELF, CONSTITUTIONAL, 3300, 1000, 6000, 1000);
        _register("CONST_MAJORITY_BPS", ON_SELF, CONSTITUTIONAL, 6667, 5000, 9000, 1000);
        _register("PARAM_DELAY", ON_SELF, CONSTITUTIONAL, paramDelay, minDelay, paramDelay * 5, paramDelay);
        _register("CONST_DELAY", ON_SELF, CONSTITUTIONAL, constDelay, minDelay, constDelay * 5, constDelay);
    }

    // ------------------------------------------------------------------
    // Reading
    // ------------------------------------------------------------------

    function keyCount() external view returns (uint256) {
        return keys.length;
    }

    function proposalCount() external view returns (uint256) {
        return proposals.length;
    }

    function value(bytes32 key) public view returns (uint256) {
        require(params[key].exists, "Gov: unknown key");
        return params[key].value;
    }

    function actions(uint256 id) external view returns (Action[] memory) {
        return actionsOf[id];
    }

    /// @notice Whether a proposal has, right now, the quorum and the majority it needs.
    function passing(uint256 id) public view returns (bool) {
        Proposal storage p = proposals[id];
        uint256 cast = p.forVotes + p.againstVotes;
        if (cast == 0 || cast * 10_000 < p.eligible * p.quorumBps) return false;
        // parameter: more than the majority; constitutional: at least the majority (2/3)
        return p.class == PARAMETER
            ? p.forVotes * 10_000 > cast * p.majorityBps
            : p.forVotes * 10_000 >= cast * p.majorityBps;
    }

    // ------------------------------------------------------------------
    // GP proposes
    // ------------------------------------------------------------------

    /// @notice Propose up to eight changes, all decided together. Their class is the highest
    ///         class among them. Every change is checked now and again at execution.
    function propose(Action[] calldata acts, bytes32 docHash, string calldata memo) external returns (uint256 id) {
        require(msg.sender == fund.gp(), "Gov: only GP proposes");
        require(acts.length > 0 && acts.length <= MAX_ACTIONS, "Gov: 1 to 8 actions");
        require(docHash != bytes32(0), "Gov: document hash missing");
        uint256 eligible = fund.eligibleSupply();
        require(eligible > 0, "Gov: nobody can vote");

        uint8 cls = PARAMETER;
        for (uint256 i; i < acts.length; i++) {
            _check(acts[i]);
            if (_classOf(acts[i]) == CONSTITUTIONAL) cls = CONSTITUTIONAL;
        }

        id = proposals.length;
        proposals.push();
        Proposal storage p = proposals[id];
        p.docHash = docHash;
        p.class = cls;
        p.state = 1;
        p.deadline = block.timestamp + VOTING_PERIOD;
        p.eligible = eligible;
        p.quorumBps = value(cls == PARAMETER ? bytes32("PARAM_QUORUM_BPS") : bytes32("CONST_QUORUM_BPS"));
        p.majorityBps = value(cls == PARAMETER ? bytes32("PARAM_MAJORITY_BPS") : bytes32("CONST_MAJORITY_BPS"));
        for (uint256 i; i < acts.length; i++) actionsOf[id].push(acts[i]);
        emit Proposed(id, cls, docHash, p.deadline, memo);
    }

    // ------------------------------------------------------------------
    // Holders vote
    // ------------------------------------------------------------------

    /// @notice Vote by locking tokens (approve this Governor first). They come back with
    ///         withdraw() once the vote has ended. More tokens can be added; sides can't be switched.
    function vote(uint256 id, bool support, uint256 tokens) external {
        Proposal storage p = proposals[id];
        require(p.state == 1 && block.timestamp <= p.deadline, "Gov: vote closed");
        require(msg.sender != fund.gp(), "Gov: GP cannot vote");
        require(tokens > 0, "Gov: zero amount");
        if (support) {
            require(lockedAgainst[id][msg.sender] == 0, "Gov: already voted against");
            lockedFor[id][msg.sender] += tokens;
            p.forVotes += tokens;
        } else {
            require(lockedFor[id][msg.sender] == 0, "Gov: already voted for");
            lockedAgainst[id][msg.sender] += tokens;
            p.againstVotes += tokens;
        }
        require(token.transferFrom(msg.sender, address(this), tokens), "Gov: lock failed");
        emit Voted(id, msg.sender, support, tokens);
    }

    function withdraw(uint256 id) external {
        require(block.timestamp > proposals[id].deadline, "Gov: vote running");
        uint256 t = lockedFor[id][msg.sender] + lockedAgainst[id][msg.sender];
        require(t > 0, "Gov: nothing locked");
        lockedFor[id][msg.sender] = 0;
        lockedAgainst[id][msg.sender] = 0;
        require(token.transfer(msg.sender, t), "Gov: transfer failed");
        emit Withdrawn(id, msg.sender, t);
    }

    // ------------------------------------------------------------------
    // Timelock, then anyone executes
    // ------------------------------------------------------------------

    /// @notice After the vote: into the timelock if it passed, otherwise defeated. Anyone.
    function queue(uint256 id) external {
        Proposal storage p = proposals[id];
        require(p.state == 1, "Gov: not voting");
        require(block.timestamp > p.deadline, "Gov: vote running");
        if (!passing(id)) {
            p.state = 4;
            emit Defeated(id, p.forVotes, p.againstVotes, p.eligible);
            return;
        }
        p.state = 2;
        p.eta = block.timestamp + value(p.class == PARAMETER ? bytes32("PARAM_DELAY") : bytes32("CONST_DELAY"));
        emit Queued(id, p.eta);
    }

    function execute(uint256 id) external {
        Proposal storage p = proposals[id];
        require(p.state == 2, "Gov: not queued");
        require(block.timestamp >= p.eta, "Gov: timelock running");
        p.state = 3;
        Action[] storage acts = actionsOf[id];
        for (uint256 i; i < acts.length; i++) {
            Action memory a = acts[i];
            _check(a); // other proposals may have moved the value or the bounds since
            Param storage q = params[a.key];
            if (a.kind == SET_BOUNDS) {
                (q.min, q.max, q.maxStep) = (a.a, a.b, a.c);
                emit BoundsChanged(a.key, a.a, a.b, a.c);
                continue;
            }
            emit ValueChanged(a.key, q.value, a.a);
            q.value = a.a;
            if (q.target == ON_FUND) fund.setParam(a.key, a.a);
            else if (q.target == ON_BOOK) IGovFund(book).setParam(a.key, a.a);
        }
        emit Executed(id);
    }

    // ------------------------------------------------------------------
    // Internals
    // ------------------------------------------------------------------

    function _register(bytes32 key, uint8 target, uint8 cls, uint256 v, uint256 lo, uint256 hi, uint256 step) private {
        require(lo <= v && v <= hi, "Gov: default out of bounds");
        params[key] = Param(target, cls, true, v, lo, hi, step);
        keys.push(key);
        emit ParamRegistered(key, target, cls, v, lo, hi, step);
    }

    function _classOf(Action calldata a) private view returns (uint8) {
        return a.kind == SET_BOUNDS ? CONSTITUTIONAL : params[a.key].class;
    }

    function _check(Action memory a) private view {
        Param storage q = params[a.key];
        require(q.exists, "Gov: unknown key");
        if (a.kind == SET_VALUE) {
            require(a.a >= q.min && a.a <= q.max, "Gov: outside bounds");
            uint256 d = a.a > q.value ? a.a - q.value : q.value - a.a;
            require(d <= q.maxStep, "Gov: step too large");
        } else {
            require(a.kind == SET_BOUNDS, "Gov: unknown action");
            require(a.a <= q.value && q.value <= a.b && a.c > 0, "Gov: bounds must hold the value");
            if (a.key == "PARAM_DELAY" || a.key == "CONST_DELAY") require(a.a >= MIN_DELAY, "Gov: below the floor");
        }
    }
}
