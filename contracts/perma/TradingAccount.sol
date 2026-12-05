// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

interface IUmbrellaForAccount {
    function usdc() external view returns (address);
    function subFunds(uint256 index) external view returns (address);
}

interface ISubFundForAccount {
    function token() external view returns (address);
    function pool() external view returns (address);
    function navPerToken() external view returns (uint256);
    function buy(uint256 tokenAmount) external;
}

/// @dev The sub-fund's FundPool: its entry into the Uniswap v4 pool.
interface IPoolForAccount {
    function swap(bool buying, uint256 amountIn, uint256 minOut, uint256 limitPrice, address to)
        external
        returns (uint256 amountOut, uint256 amountUsed);
}

interface IERC20ForAccount {
    function approve(address spender, uint256 value) external returns (bool);
    function transfer(address to, uint256 value) external returns (bool);
}

/// @dev EIP-712 signature check shared by the account and the factory: 65-byte (r, s, v),
///      low-s only, so a signature has exactly one valid form.
library Sig712 {
    function recover(bytes32 digest, bytes calldata sig) internal pure returns (address signer) {
        require(sig.length == 65, "Sig: bad length");
        bytes32 r = bytes32(sig[0:32]);
        bytes32 s = bytes32(sig[32:64]);
        uint8 v = uint8(sig[64]);
        if (v < 27) v += 27;
        require(v == 27 || v == 28, "Sig: bad v");
        require(uint256(s) <= 0x7FFFFFFFFFFFFFFFFFFFFFFFFFFFFFFF5D576E7357A4501DDFE92F46681B20A0, "Sig: bad s");
        signer = ecrecover(digest, v, r, s);
        require(signer != address(0), "Sig: invalid signature");
    }

    function domain(string memory name, address verifyingContract) internal view returns (bytes32) {
        return keccak256(
            abi.encode(
                keccak256("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)"),
                keccak256(bytes(name)),
                keccak256(bytes("1")),
                block.chainid,
                verifyingContract
            )
        );
    }

    function digest(bytes32 domainSeparator, bytes32 structHash) internal pure returns (bytes32) {
        return keccak256(abi.encodePacked("\x19\x01", domainSeparator, structHash));
    }
}

/// @title Trading account with session keys
/// @notice A smart-contract account that holds an investor's mUSDC and fund tokens.
///         The owner (the investor's normal wallet) can let a session key trade for it,
///         so orders go out without a wallet pop-up, like an agent key on Hyperliquid.
///
///         Hyperliquid-style flow (no gas for the investor or the key):
///           1. enable: the owner signs one EIP-712 message (EnableTrading) in the wallet;
///              anyone, usually the relay, submits it to the factory, which creates the
///              account if needed and starts the session.
///           2. trade: the session key signs each order as an EIP-712 message (Order) in
///              the browser; anyone submits it with executeSigned. Each order carries a
///              nonce (used once) and a deadline, and is checked exactly like a call sent
///              by the key itself.
///           3. revoke: the owner signs RevokeKey (gas-less, through the factory) or calls
///              endSession directly.
///         The relay only pays gas: it cannot change, forge or redirect an order.
///
///         What a session key can do:
///           - buy and sell in the Uniswap v4 pools of this umbrella's sub-funds
///             (with an optional limit price: what does not fill at once comes
///             back) and buy in a primary sale - nothing else, no other contract,
///             no other token
///           - only until its expiry (at most 30 days ahead)
///           - only up to a volume cap in mUSDC (buys at cost, sells at NAV)
///           - only at prices the owner allows: a buy stops at maxPremiumBps above
///             NAV, a sell at maxDiscountBps below NAV. The limit is the pool's
///             price itself, so no single fill is worse (the 0.30% pool fee comes
///             on top)
///           - send funds back to the owner, never to anyone else
///
///         A stolen session key can therefore lose at most what bad trades within
///         these limits lose. It can never withdraw. The owner can revoke it at any time.
contract TradingAccount {
    uint256 private constant ONE = 1e6;
    uint256 public constant MAX_SESSION = 30 days;
    /// @notice A signed order may be valid for at most this long.
    uint256 public constant MAX_ORDER_LIFE = 1 days;

    uint8 public constant BUY_POOL = 0;
    uint8 public constant SELL_POOL = 1;
    uint8 public constant BUY_PRIMARY = 2;
    uint8 public constant WITHDRAW = 3; // fundIndex = type(uint256).max for mUSDC, else that fund's token
    uint8 public constant END_SESSION = 4; // the key ends its own session
    uint8 public constant CANCEL = 5; // amount = a nonce of the same signer that may no longer be used

    bytes32 public constant ORDER_TYPEHASH = keccak256(
        "Order(uint8 kind,uint256 fundIndex,uint256 amount,uint256 minOut,uint256 limitPrice,uint256 nonce,uint64 deadline)"
    );

    struct Order {
        uint8 kind;
        uint256 fundIndex;
        uint256 amount;
        uint256 minOut;
        uint256 limitPrice;
        uint256 nonce;
        uint64 deadline;
    }

    address public immutable owner;
    /// @notice The factory may start and end sessions for the owner from an owner signature.
    address public immutable factory;
    bytes32 private immutable domainSeparator;
    uint256 private immutable domainChain;
    IUmbrellaForAccount public immutable umbrella;
    IERC20ForAccount public immutable usdc;

    struct Session {
        uint64 expiry;
        uint16 maxPremiumBps;
        uint16 maxDiscountBps;
        uint128 volumeCap;
        uint128 volumeUsed;
    }

    mapping(address => Session) public sessions;
    /// @notice Signed-order nonces already used (or cancelled), per signer.
    mapping(address => mapping(uint256 => bool)) public usedNonce;
    bool private locked;

    event SessionStarted(address indexed key, uint64 expiry, uint128 volumeCap, uint16 maxPremiumBps, uint16 maxDiscountBps);
    event SessionEnded(address indexed key, address by);
    event Traded(address indexed by, uint256 indexed fundIndex, bool buy, uint256 usdcAmount, uint256 tokenAmount);
    event Withdrawn(address indexed token, uint256 amount, address by);
    event SignedOrder(address indexed signer, uint256 indexed nonce, uint8 kind, address relayer);
    event NonceCancelled(address indexed signer, uint256 indexed nonce);

    modifier onlyOwner() {
        require(msg.sender == owner, "Account: only owner");
        _;
    }

    modifier onlyFactory() {
        require(msg.sender == factory, "Account: only factory");
        _;
    }

    modifier nonReentrant() {
        require(!locked, "Account: busy");
        locked = true;
        _;
        locked = false;
    }

    /// @dev Deployed by TradingAccountFactory. A first session can be started in the
    ///      same transaction; ETH sent along is passed to the session key for gas.
    constructor(
        address owner_,
        address umbrella_,
        address key,
        uint64 expiry,
        uint128 volumeCap,
        uint16 maxPremiumBps,
        uint16 maxDiscountBps
    ) payable {
        owner = owner_;
        factory = msg.sender;
        domainSeparator = Sig712.domain("PERMA TradingAccount", address(this));
        domainChain = block.chainid;
        umbrella = IUmbrellaForAccount(umbrella_);
        usdc = IERC20ForAccount(IUmbrellaForAccount(umbrella_).usdc());
        if (key != address(0)) _start(key, expiry, volumeCap, maxPremiumBps, maxDiscountBps);
    }

    // ------------------------------------------------------------------
    // Sessions
    // ------------------------------------------------------------------

    /// @notice Let `key` trade until `expiry`. Replaces any earlier session of that key.
    ///         ETH sent along goes to the key for gas.
    function startSession(address key, uint64 expiry, uint128 volumeCap, uint16 maxPremiumBps, uint16 maxDiscountBps)
        external
        payable
        onlyOwner
    {
        _start(key, expiry, volumeCap, maxPremiumBps, maxDiscountBps);
    }

    /// @notice The owner can end any session; a key can end its own.
    function endSession(address key) external {
        require(msg.sender == owner || msg.sender == key, "Account: not allowed");
        _end(key, msg.sender);
    }

    /// @notice Called by the factory after it has checked the owner's EnableTrading signature.
    function startSessionFor(address key, uint64 expiry, uint128 volumeCap, uint16 maxPremiumBps, uint16 maxDiscountBps)
        external
        onlyFactory
    {
        _start(key, expiry, volumeCap, maxPremiumBps, maxDiscountBps);
    }

    /// @notice Called by the factory after it has checked the owner's RevokeKey signature.
    function endSessionFor(address key) external onlyFactory {
        _end(key, owner);
    }

    function _end(address key, address by) private {
        delete sessions[key];
        emit SessionEnded(key, by);
    }

    function _start(address key, uint64 expiry, uint128 volumeCap, uint16 maxPremiumBps, uint16 maxDiscountBps) private {
        require(key != address(0) && key != owner, "Account: bad key");
        require(expiry > block.timestamp && expiry <= block.timestamp + MAX_SESSION, "Account: expiry must be within 30 days");
        require(maxPremiumBps <= 5_000 && maxDiscountBps <= 5_000, "Account: price limit above 50%");
        sessions[key] = Session(expiry, maxPremiumBps, maxDiscountBps, volumeCap, 0);
        emit SessionStarted(key, expiry, volumeCap, maxPremiumBps, maxDiscountBps);
        if (msg.value > 0) {
            (bool ok, ) = key.call{value: msg.value}("");
            require(ok, "Account: gas transfer failed");
        }
    }

    /// @dev Owner: no limits. Session key: active, within its volume cap.
    function _authorize(address caller, uint256 volume) private returns (uint256 maxPremiumBps, uint256 maxDiscountBps) {
        if (caller == owner) return (type(uint16).max, 10_000);
        Session storage s = sessions[caller];
        require(s.expiry > block.timestamp, "Account: no active session for this key");
        require(uint256(s.volumeUsed) + volume <= s.volumeCap, "Account: session volume cap reached");
        s.volumeUsed += uint128(volume);
        return (s.maxPremiumBps, s.maxDiscountBps);
    }

    // ------------------------------------------------------------------
    // Trading: only the pools and primary sales of this umbrella
    // ------------------------------------------------------------------

    /// @notice Buy with up to `usdcIn` mUSDC in the sub-fund's pool. The trade stops at
    ///         `limitPrice` (0 = none) and, for a session key, at NAV + its premium;
    ///         unspent mUSDC stays in the account.
    function buyInPool(uint256 fundIndex, uint256 usdcIn, uint256 minTokenOut, uint256 limitPrice)
        external
        nonReentrant
        returns (uint256 tokenOut, uint256 spent)
    {
        return _buyInPool(msg.sender, fundIndex, usdcIn, minTokenOut, limitPrice);
    }

    /// @notice Sell up to `tokenIn` tokens in the sub-fund's pool. The trade stops at
    ///         `limitPrice` (0 = none) and, for a session key, at NAV - its discount;
    ///         unsold tokens stay in the account.
    function sellInPool(uint256 fundIndex, uint256 tokenIn, uint256 minUSDCOut, uint256 limitPrice)
        external
        nonReentrant
        returns (uint256 usdcOut, uint256 sold)
    {
        return _sellInPool(msg.sender, fundIndex, tokenIn, minUSDCOut, limitPrice);
    }

    /// @notice Primary sale at the fixed $1.00 issue price.
    function buyPrimary(uint256 fundIndex, uint256 tokenAmount) external nonReentrant {
        _buyPrimary(msg.sender, fundIndex, tokenAmount);
    }

    function _buyInPool(address caller, uint256 fundIndex, uint256 usdcIn, uint256 minTokenOut, uint256 limitPrice)
        private
        returns (uint256 tokenOut, uint256 spent)
    {
        ISubFundForAccount fund = ISubFundForAccount(umbrella.subFunds(fundIndex));
        (uint256 maxPremiumBps, ) = _authorize(caller, usdcIn);
        uint256 lim = limitPrice;
        if (caller != owner) {
            uint256 cap = (fund.navPerToken() * (10_000 + maxPremiumBps)) / 10_000;
            if (lim == 0 || lim > cap) lim = cap;
        }
        address pool = fund.pool();
        require(usdc.approve(pool, usdcIn), "Account: approve failed");
        (tokenOut, spent) = IPoolForAccount(pool).swap(true, usdcIn, minTokenOut, lim, address(this));
        require(usdc.approve(pool, 0), "Account: approve failed");
        emit Traded(caller, fundIndex, true, spent, tokenOut);
    }

    function _sellInPool(address caller, uint256 fundIndex, uint256 tokenIn, uint256 minUSDCOut, uint256 limitPrice)
        private
        returns (uint256 usdcOut, uint256 sold)
    {
        ISubFundForAccount fund = ISubFundForAccount(umbrella.subFunds(fundIndex));
        uint256 nav = fund.navPerToken();
        (, uint256 maxDiscountBps) = _authorize(caller, (tokenIn * nav) / ONE);
        uint256 lim = limitPrice;
        if (caller != owner) {
            uint256 floor = (nav * (10_000 - maxDiscountBps)) / 10_000;
            if (lim < floor) lim = floor;
        }
        address pool = fund.pool();
        IERC20ForAccount token = IERC20ForAccount(fund.token());
        require(token.approve(pool, tokenIn), "Account: approve failed");
        (usdcOut, sold) = IPoolForAccount(pool).swap(false, tokenIn, minUSDCOut, lim, address(this));
        require(token.approve(pool, 0), "Account: approve failed");
        emit Traded(caller, fundIndex, false, usdcOut, sold);
    }

    function _buyPrimary(address caller, uint256 fundIndex, uint256 tokenAmount) private {
        ISubFundForAccount fund = ISubFundForAccount(umbrella.subFunds(fundIndex));
        _authorize(caller, tokenAmount);
        require(usdc.approve(address(fund), tokenAmount), "Account: approve failed");
        fund.buy(tokenAmount);
        emit Traded(caller, fundIndex, true, tokenAmount, tokenAmount);
    }

    // ------------------------------------------------------------------
    // Signed orders: the key signs, anyone (the relay) submits and pays the gas
    // ------------------------------------------------------------------

    /// @notice EIP-712 domain of this account ("PERMA TradingAccount", version "1").
    function DOMAIN_SEPARATOR() public view returns (bytes32) {
        return block.chainid == domainChain ? domainSeparator : Sig712.domain("PERMA TradingAccount", address(this));
    }

    /// @notice The EIP-712 digest a signer signs for `o`.
    function orderDigest(Order calldata o) public view returns (bytes32) {
        return Sig712.digest(
            DOMAIN_SEPARATOR(),
            keccak256(abi.encode(ORDER_TYPEHASH, o.kind, o.fundIndex, o.amount, o.minOut, o.limitPrice, o.nonce, o.deadline))
        );
    }

    /// @notice Execute an order signed by a session key (or the owner). The signer is
    ///         checked exactly as if it had sent the call itself: an active session,
    ///         its volume cap and its price limits. Each nonce works once; the order
    ///         is void after its deadline (at most one day ahead). The submitter only
    ///         pays the gas and gets nothing from the account.
    function executeSigned(Order calldata o, bytes calldata sig)
        external
        nonReentrant
        returns (uint256 out, uint256 used)
    {
        require(o.deadline >= block.timestamp, "Account: order expired");
        require(o.deadline <= block.timestamp + MAX_ORDER_LIFE, "Account: deadline too far");
        address signer = Sig712.recover(orderDigest(o), sig);
        require(signer == owner || sessions[signer].expiry > block.timestamp, "Account: no active session for this key");
        require(!usedNonce[signer][o.nonce], "Account: nonce used");
        usedNonce[signer][o.nonce] = true;
        emit SignedOrder(signer, o.nonce, o.kind, msg.sender);

        if (o.kind == BUY_POOL) return _buyInPool(signer, o.fundIndex, o.amount, o.minOut, o.limitPrice);
        if (o.kind == SELL_POOL) return _sellInPool(signer, o.fundIndex, o.amount, o.minOut, o.limitPrice);
        if (o.kind == BUY_PRIMARY) {
            _buyPrimary(signer, o.fundIndex, o.amount);
            return (o.amount, o.amount);
        }
        if (o.kind == WITHDRAW) {
            address t = o.fundIndex == type(uint256).max ? address(usdc) : ISubFundForAccount(umbrella.subFunds(o.fundIndex)).token();
            _withdraw(signer, t, o.amount);
            return (o.amount, 0);
        }
        if (o.kind == END_SESSION) {
            require(signer != owner, "Account: owner has no session");
            _end(signer, signer);
            return (0, 0);
        }
        if (o.kind == CANCEL) {
            usedNonce[signer][o.amount] = true;
            emit NonceCancelled(signer, o.amount);
            return (0, 0);
        }
        revert("Account: unknown order kind");
    }

    /// @notice Cancel signed orders not yet executed: their nonces can no longer be used.
    function cancelNonces(uint256[] calldata nonces) external {
        for (uint256 i = 0; i < nonces.length; i++) {
            usedNonce[msg.sender][nonces[i]] = true;
            emit NonceCancelled(msg.sender, nonces[i]);
        }
    }

    // ------------------------------------------------------------------
    // Batches: several orders or cancels in one transaction
    // ------------------------------------------------------------------

    /// @notice Runs several calls to this account in one transaction, for example
    ///         trades in several sub-funds. Each call is checked
    ///         exactly as if it were sent alone (same caller, same session limits);
    ///         if one fails, the whole batch is undone.
    function batch(bytes[] calldata calls) external returns (bytes[] memory results) {
        results = new bytes[](calls.length);
        for (uint256 i = 0; i < calls.length; i++) {
            (bool ok, bytes memory out) = address(this).delegatecall(calls[i]);
            if (!ok) {
                assembly {
                    revert(add(out, 32), mload(out))
                }
            }
            results[i] = out;
        }
    }

    // ------------------------------------------------------------------
    // Withdrawal: always to the owner
    // ------------------------------------------------------------------

    /// @notice Send `amount` of `token` to the owner. The owner and any active session
    ///         key may call this; the funds can only ever go to the owner.
    function withdrawToOwner(address token, uint256 amount) external nonReentrant {
        _withdraw(msg.sender, token, amount);
    }

    function _withdraw(address caller, address token, uint256 amount) private {
        if (caller != owner) require(sessions[caller].expiry > block.timestamp, "Account: not allowed");
        require(IERC20ForAccount(token).transfer(owner, amount), "Account: transfer failed");
        emit Withdrawn(token, amount, caller);
    }
}

/// @title One trading account per wallet
/// @notice Also the gas-less entry point: the owner signs EnableTrading or RevokeKey
///         (EIP-712, domain "PERMA Trading" version "1") and anyone submits it.
contract TradingAccountFactory {
    address public immutable umbrella;
    mapping(address => address) public accountOf;
    /// @notice Owner-signature nonces: each EnableTrading / RevokeKey uses the next one.
    mapping(address => uint256) public nonces;

    bytes32 public constant ENABLE_TYPEHASH = keccak256(
        "EnableTrading(address owner,address key,uint64 expiry,uint128 volumeCap,uint16 maxPremiumBps,uint16 maxDiscountBps,bytes32 label,uint256 nonce,uint64 deadline)"
    );
    bytes32 public constant REVOKE_TYPEHASH = keccak256("RevokeKey(address owner,address key,uint256 nonce,uint64 deadline)");

    struct EnableTrading {
        address owner;
        address key;
        uint64 expiry;
        uint128 volumeCap;
        uint16 maxPremiumBps;
        uint16 maxDiscountBps;
        bytes32 label;
        uint256 nonce;
        uint64 deadline;
    }

    bytes32 private immutable domainSeparator;
    uint256 private immutable domainChain;

    event AccountCreated(address indexed owner, address account);
    /// @notice A key approved by owner signature, with the name the owner gave it.
    event KeyApproved(address indexed owner, address indexed account, address indexed key, bytes32 label, uint64 expiry);
    event KeyRevoked(address indexed owner, address indexed account, address indexed key);

    constructor(address umbrella_) {
        umbrella = umbrella_;
        domainSeparator = Sig712.domain("PERMA Trading", address(this));
        domainChain = block.chainid;
    }

    function DOMAIN_SEPARATOR() public view returns (bytes32) {
        return block.chainid == domainChain ? domainSeparator : Sig712.domain("PERMA Trading", address(this));
    }

    /// @notice Create the caller's trading account and, if `key` is set, start a first
    ///         session in the same transaction. ETH sent along goes to the key for gas.
    function create(address key, uint64 expiry, uint128 volumeCap, uint16 maxPremiumBps, uint16 maxDiscountBps)
        external
        payable
        returns (address account)
    {
        require(accountOf[msg.sender] == address(0), "Factory: account exists");
        require(key != address(0) || msg.value == 0, "Factory: gas needs a key");
        account = _create(msg.sender, key, expiry, volumeCap, maxPremiumBps, maxDiscountBps, msg.value);
    }

    function _create(address owner, address key, uint64 expiry, uint128 volumeCap, uint16 maxPremiumBps, uint16 maxDiscountBps, uint256 value)
        private
        returns (address account)
    {
        account = address(
            new TradingAccount{value: value}(owner, umbrella, key, expiry, volumeCap, maxPremiumBps, maxDiscountBps)
        );
        accountOf[owner] = account;
        emit AccountCreated(owner, account);
    }

    /// @notice The EIP-712 digest the owner signs to approve a key.
    function enableDigest(EnableTrading calldata g) public view returns (bytes32) {
        return Sig712.digest(
            DOMAIN_SEPARATOR(),
            keccak256(
                abi.encode(
                    ENABLE_TYPEHASH, g.owner, g.key, g.expiry, g.volumeCap, g.maxPremiumBps, g.maxDiscountBps, g.label, g.nonce, g.deadline
                )
            )
        );
    }

    function revokeDigest(address owner, address key, uint256 nonce, uint64 deadline) public view returns (bytes32) {
        return Sig712.digest(DOMAIN_SEPARATOR(), keccak256(abi.encode(REVOKE_TYPEHASH, owner, key, nonce, deadline)));
    }

    /// @notice Gas-less "enable trading": approve `g.key` with the owner's signature.
    ///         Creates the owner's account first if it has none. Anyone may submit.
    function enableTradingBySig(EnableTrading calldata g, bytes calldata sig) external returns (address account) {
        require(g.deadline >= block.timestamp, "Factory: signature expired");
        require(g.nonce == nonces[g.owner], "Factory: bad nonce");
        require(Sig712.recover(enableDigest(g), sig) == g.owner, "Factory: not signed by the owner");
        nonces[g.owner] = g.nonce + 1;
        account = accountOf[g.owner];
        if (account == address(0)) {
            require(g.key != address(0), "Factory: no key");
            account = _create(g.owner, g.key, g.expiry, g.volumeCap, g.maxPremiumBps, g.maxDiscountBps, 0);
        } else {
            TradingAccount(account).startSessionFor(g.key, g.expiry, g.volumeCap, g.maxPremiumBps, g.maxDiscountBps);
        }
        emit KeyApproved(g.owner, account, g.key, g.label, g.expiry);
    }

    /// @notice Gas-less revoke: end `key`'s session with the owner's signature.
    function revokeKeyBySig(address owner, address key, uint256 nonce, uint64 deadline, bytes calldata sig) external {
        require(deadline >= block.timestamp, "Factory: signature expired");
        require(nonce == nonces[owner], "Factory: bad nonce");
        require(Sig712.recover(revokeDigest(owner, key, nonce, deadline), sig) == owner, "Factory: not signed by the owner");
        nonces[owner] = nonce + 1;
        address account = accountOf[owner];
        require(account != address(0), "Factory: no account");
        TradingAccount(account).endSessionFor(key);
        emit KeyRevoked(owner, account, key);
    }
}
