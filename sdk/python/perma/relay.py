"""The PERMA HTTP API (the relay): gas-less trading with an API key, and reads shaped like Hyperliquid's /info.

    api = API("https://perma-relay.vercel.app")
    api.info("allMids")                          # {'pBUY': '1.0121'}
    api.info("agents", user="0x...")             # the wallet's trading account and its API keys
    api.exchange("order", account=..., order=..., sig=...)

`Exchange` uses this for you when the network has a relay (constants.ARBITRUM_SEPOLIA does): an API key signs
EIP-712 orders locally, the relay checks them against the contract (refused orders cost nothing) and pays the gas.
The relay cannot change what was signed: the contracts check every signature, nonce, deadline and limit.
"""
import json
import secrets
import time
import urllib.error
import urllib.request
from typing import Any, Dict, Optional

ORDER_TYPES = {"Order": [{"name": "kind", "type": "uint8"}, {"name": "fundIndex", "type": "uint256"}, {"name": "amount", "type": "uint256"},
                         {"name": "minOut", "type": "uint256"}, {"name": "limitPrice", "type": "uint256"}, {"name": "nonce", "type": "uint256"},
                         {"name": "deadline", "type": "uint64"}]}
ENABLE_TYPES = {"EnableTrading": [{"name": "owner", "type": "address"}, {"name": "key", "type": "address"}, {"name": "expiry", "type": "uint64"},
                                  {"name": "volumeCap", "type": "uint128"}, {"name": "maxPremiumBps", "type": "uint16"},
                                  {"name": "maxDiscountBps", "type": "uint16"}, {"name": "label", "type": "bytes32"},
                                  {"name": "nonce", "type": "uint256"}, {"name": "deadline", "type": "uint64"}]}
REVOKE_TYPES = {"RevokeKey": [{"name": "owner", "type": "address"}, {"name": "key", "type": "address"}, {"name": "nonce", "type": "uint256"},
                              {"name": "deadline", "type": "uint64"}]}

# Order kinds (TradingAccount): 0 buy in the pool (amount = mUSDC in), 1 sell in the pool (amount = tokens in),
# 2 buy in the primary sale, 3 withdraw to the owner (fundIndex 2**256-1 = mUSDC), 4 end the key's own session,
# 5 cancel a nonce (amount = the nonce).
BUY_POOL, SELL_POOL, BUY_PRIMARY, WITHDRAW, END_SESSION, CANCEL = range(6)
USDC_INDEX = 2**256 - 1


class APIError(Exception):
    def __init__(self, status: int, message: str):
        super().__init__(f"{status}: {message}")
        self.status = status
        self.message = message


def order_nonce() -> int:
    """Unordered nonces (one per order), like Hyperliquid's: the time in ms plus a random tail."""
    return int(time.time() * 1000) * 1000 + secrets.randbelow(1000)


def label32(name: str) -> str:
    b = (name or "API key").strip().encode()[:31]
    while True:
        try:
            b.decode()
            break
        except UnicodeDecodeError:
            b = b[:-1]
    return "0x" + b.ljust(32, b"\0").hex()


def _ints_as_text(v: Any) -> Any:
    """Integers go as strings: JSON numbers lose precision above 2**53 (amounts, nonces, uint256 indices)."""
    if isinstance(v, bool):
        return v
    if isinstance(v, int):
        return str(v)
    if isinstance(v, dict):
        return {k: _ints_as_text(x) for k, x in v.items()}
    if isinstance(v, (list, tuple)):
        return [_ints_as_text(x) for x in v]
    return v


class API:
    def __init__(self, url: str, timeout: float = 30):
        self.url = url.rstrip("/")
        self.timeout = timeout

    def post(self, path: str, body: Dict[str, Any]) -> Any:
        # text/plain: browsers send it without a CORS preflight; the relay parses it as JSON either way
        data = json.dumps(_ints_as_text(body), default=lambda v: str(v)).encode()
        req = urllib.request.Request(self.url + path, data=data, headers={"Content-Type": "text/plain"}, method="POST")
        try:
            with urllib.request.urlopen(req, timeout=self.timeout) as r:
                return json.loads(r.read() or b"null")
        except urllib.error.HTTPError as e:
            try:
                msg = json.loads(e.read()).get("error", "")
            except Exception:
                msg = e.reason
            raise APIError(e.code, msg) from None

    def health(self) -> Dict[str, Any]:
        with urllib.request.urlopen(self.url + "/health", timeout=self.timeout) as r:
            return json.loads(r.read())

    def info(self, type_: str, **kw: Any) -> Any:
        return self.post("/info", dict(kw, type=type_))

    def exchange(self, type_: str, **kw: Any) -> Any:
        return self.post("/exchange", dict(kw, type=type_))


def order_message(kind: int, fund_index: int, amount: int, min_out: int = 0, limit_price: int = 0,
                  nonce: Optional[int] = None, ttl: int = 120, now: Optional[int] = None) -> Dict[str, int]:
    """`now` is the chain's clock (Exchange passes it); the contract compares the deadline with block time."""
    return {"kind": kind, "fundIndex": fund_index, "amount": int(amount), "minOut": int(min_out), "limitPrice": int(limit_price),
            "nonce": order_nonce() if nonce is None else nonce, "deadline": int(time.time() if now is None else now) + ttl}


def sign(wallet, domain: Dict[str, Any], types: Dict[str, Any], message: Dict[str, Any]) -> str:
    s = wallet.sign_typed_data(domain, types, message)
    return "0x" + bytes(s.signature).hex()


def account_domain(chain_id: int, account: str) -> Dict[str, Any]:
    return {"name": "PERMA TradingAccount", "version": "1", "chainId": chain_id, "verifyingContract": account}


def factory_domain(chain_id: int, factory: str) -> Dict[str, Any]:
    return {"name": "PERMA Trading", "version": "1", "chainId": chain_id, "verifyingContract": factory}
