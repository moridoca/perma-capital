// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

interface IERC20P {
    function transfer(address to, uint256 value) external returns (bool);
    function transferFrom(address from, address to, uint256 value) external returns (bool);
    function approve(address spender, uint256 value) external returns (bool);
}

interface IFundForPlacement {
    function gp() external view returns (address);
    function issuable() external view returns (uint256);
    function mint(uint256 usdcIn, uint256 minTokensOut) external returns (uint256 tokensOut, uint256 usdcSpent);
    function token() external view returns (address);
    function usdc() external view returns (address);
}

/// @title Placement - raise new money for a sub-fund in one round
/// @notice The GP opens a subscription window once holders have approved new
///         tokens. Anyone subscribes mUSDC during the window. At the close the
///         whole amount buys new tokens from the fund in one go, at the fund's
///         price at that moment (max(NAV, market average) +0.2%, never below NAV).
///         If more money came in than tokens may be issued, every subscriber gets
///         the same share of tokens and the rest of their money back.
///         The placement holds no special rights: it is an ordinary buyer of fund.mint().
contract Placement {
    IFundForPlacement public immutable fund;
    IERC20P public immutable usdc;
    IERC20P public immutable token;

    uint256 public round;
    uint256 public closesAt;
    bool public isOpen;

    struct Result {
        uint256 subscribed; // mUSDC that came in
        uint256 spent;      // mUSDC used for new tokens
        uint256 tokens;     // new tokens bought
        bool closed;
    }

    mapping(uint256 => Result) public results;
    mapping(uint256 => mapping(address => uint256)) public subscribedBy;

    event Opened(uint256 indexed round, uint256 closesAt);
    event Subscribed(uint256 indexed round, address indexed who, uint256 usdc);
    event Closed(uint256 indexed round, uint256 subscribed, uint256 spent, uint256 tokens);
    event Claimed(uint256 indexed round, address indexed who, uint256 tokens, uint256 refund);

    constructor(address fund_) {
        fund = IFundForPlacement(fund_);
        usdc = IERC20P(IFundForPlacement(fund_).usdc());
        token = IERC20P(IFundForPlacement(fund_).token());
    }

    /// @notice The GP opens a window of `duration` seconds. Holders must have approved new tokens.
    function open(uint256 duration) external {
        require(msg.sender == fund.gp(), "Placement: only GP");
        require(!isOpen, "Placement: already open");
        require(duration > 0, "Placement: zero duration");
        require(fund.issuable() > 0, "Placement: nothing may be issued");
        round += 1;
        closesAt = block.timestamp + duration;
        isOpen = true;
        emit Opened(round, closesAt);
    }

    function subscribe(uint256 amount) external {
        require(isOpen && block.timestamp <= closesAt, "Placement: not open");
        require(amount > 0, "Placement: zero amount");
        subscribedBy[round][msg.sender] += amount;
        results[round].subscribed += amount;
        require(usdc.transferFrom(msg.sender, address(this), amount), "Placement: payment failed");
        emit Subscribed(round, msg.sender, amount);
    }

    /// @notice Anyone closes the window once it has run out. If the fund cannot sell new
    ///         tokens at that moment, everybody simply gets their money back.
    function close() external {
        require(isOpen && block.timestamp > closesAt, "Placement: still running");
        isOpen = false;
        Result storage r = results[round];
        r.closed = true;
        if (r.subscribed > 0) {
            usdc.approve(address(fund), r.subscribed);
            try fund.mint(r.subscribed, 1) returns (uint256 t, uint256 s) {
                r.tokens = t;
                r.spent = s;
            } catch {}
            usdc.approve(address(fund), 0);
        }
        emit Closed(round, r.subscribed, r.spent, r.tokens);
    }

    /// @notice Collect your tokens and your unused money from a closed round.
    function claim(uint256 id) external returns (uint256 tokens, uint256 refund) {
        Result storage r = results[id];
        require(r.closed, "Placement: round not closed");
        uint256 mine = subscribedBy[id][msg.sender];
        require(mine > 0, "Placement: nothing to claim");
        subscribedBy[id][msg.sender] = 0;
        tokens = (r.tokens * mine) / r.subscribed;
        refund = mine - (r.spent * mine + r.subscribed - 1) / r.subscribed;
        if (tokens > 0) require(token.transfer(msg.sender, tokens), "Placement: token transfer failed");
        if (refund > 0) require(usdc.transfer(msg.sender, refund), "Placement: refund failed");
        emit Claimed(id, msg.sender, tokens, refund);
    }
}
