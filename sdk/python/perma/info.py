"""Reading: funds, their Uniswap v4 pools, accounts, vaults. No key needed."""
import json
import os
import threading
import time
from typing import Any, Callable, Dict, List, Optional

from web3 import Web3

from .constants import ONE

_ABI = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "abi.json")))
Q96 = 2**96

# Sizes (in tokens) at which l2_snapshot quotes the pool on each side.
DEPTH_SIZES = [100, 1_000, 5_000, 10_000, 25_000, 50_000, 100_000]


def px(x: int) -> str:
    """6-decimal integer -> decimal string, as prices and sizes are returned."""
    neg = x < 0
    x = abs(x)
    s = f"{x / ONE:.6f}".rstrip("0").rstrip(".") if x % ONE else str(x // ONE)
    return "-" + s if neg else s


def to_units(x) -> int:
    """Decimal number or string -> 6-decimal integer."""
    return int(round(float(x) * ONE))


class Info:
    def __init__(self, network: Dict[str, Any], rpc_url: Optional[str] = None):
        self.network = network
        self.w3 = Web3(Web3.HTTPProvider(rpc_url or network["rpc_url"], request_kwargs={"timeout": 20}))
        self.umbrella = self.contract("UmbrellaFactory", network["umbrella"])
        self.usdc = self.contract("MockUSDC", network["usdc"])
        self._funds: List[Dict[str, Any]] = []
        self._subs: Dict[int, threading.Event] = {}
        self._next_sub = 0

    # ---- plumbing -----------------------------------------------------
    def contract(self, name: str, address: str):
        return self.w3.eth.contract(address=Web3.to_checksum_address(address), abi=_ABI[name])

    def funds(self, refresh: bool = False) -> List[Dict[str, Any]]:
        if self._funds and not refresh:
            return self._funds
        out = []
        for i in range(self.umbrella.functions.subFundCount().call()):
            o = self.umbrella.functions.overview(i).call()  # name, fund, token, pool, vesting, nav, price, premium, netAssets
            token, pool = self.contract("FundToken", o[2]), self.contract("FundPool", o[3])
            out.append({"index": i, "name": token.functions.symbol().call(), "fullName": o[0], "fund": o[1], "token": o[2], "pool": o[3],
                        "fundC": self.contract("SubFund", o[1]), "tokenC": token, "poolC": pool,
                        "tokenIs0": pool.functions.tokenIs0().call(), "manager": pool.functions.manager().call()})
        self._funds = out
        return out

    def fund(self, name: str) -> Dict[str, Any]:
        for f in self.funds():
            if f["name"] == name or f["fullName"] == name:
                return f
        raise ValueError(f"unknown fund {name!r}; known: {[f['name'] for f in self.funds()]}")

    def name_to_asset(self, name: str) -> int:
        return self.fund(name)["index"]

    def price_of_sqrt(self, f: Dict[str, Any], sqrt_price_x96: int) -> int:
        """Pool sqrt price -> mUSDC per token, 6 decimals (both currencies have 6 decimals)."""
        if sqrt_price_x96 == 0:
            return 0
        if f["tokenIs0"]:
            return sqrt_price_x96 * sqrt_price_x96 * ONE // (Q96 * Q96)
        return ONE * Q96 * Q96 // (sqrt_price_x96 * sqrt_price_x96)

    # ---- markets ------------------------------------------------------
    def meta(self) -> Dict[str, Any]:
        return {"universe": [{"name": f["name"], "fullName": f["fullName"], "index": f["index"], "szDecimals": 6,
                              "fund": f["fund"], "token": f["token"], "pool": f["pool"]} for f in self.funds()]}

    def all_mids(self) -> Dict[str, str]:
        """Pool price per fund. Funds still in their sale (no pool yet) are left out."""
        out = {}
        for f in self.funds():
            if f["fundC"].functions.saleClosed().call():
                out[f["name"]] = px(f["fundC"].functions.marketPrice().call())
        return out

    def fund_state(self, name: str) -> Dict[str, Any]:
        """NAV, market, treasury, surplus, approvals and the fund's own liquidity of one fund."""
        f = self.fund(name)
        c = f["fundC"].functions
        nav, mkt = c.navPerToken().call(), c.marketPrice().call()
        tokens, cash = c.ownedLiquidity().call()
        return {"coin": name, "saleClosed": c.saleClosed().call(), "nav": px(nav), "mid": px(mkt), "premiumBps": c.premiumBps().call(),
                "netAssets": px(c.netAssets().call()), "vaultCash": px(c.vaultCash().call()), "freeCash": px(c.freeCash().call()),
                "surplus": px(c.surplus().call()), "investedValue": px(c.investedValue().call()), "outstanding": px(c.outstandingSupply().call()),
                "poolTokens": px(tokens), "poolCash": px(cash),
                "issuanceApproved": px(c.issuanceApproved().call()), "issuable": px(c.issuable().call()),
                "buybackApproved": px(c.buybackApproved().call()), "dividendApproved": px(c.dividendApproved().call())}

    def quote(self, name: str, is_buy: bool, amount_in: int) -> int:
        """What a trade would pay out now, pool fee included: tokens for `amount_in` mUSDC (buy), or mUSDC for `amount_in` tokens (sell)."""
        if amount_in <= 0:
            return 0
        return self.fund(name)["poolC"].functions.quote(is_buy, amount_in).call()

    def l2_snapshot(self, name: str, sizes: Optional[List[int]] = None) -> Dict[str, Any]:
        """Depth of the pool, read by quoting it. A pool has no order list: levels[0] says what selling sz tokens
        brings on average (bids), levels[1] what spending sz tokens' worth at the mid buys and at what average
        price (asks), fee included. Sizes the pool cannot fill are left out."""
        f = self.fund(name)
        mid = f["fundC"].functions.marketPrice().call()
        bids, asks = [], []
        for s in sizes or DEPTH_SIZES:
            sz = s * ONE
            try:
                got = self.quote(name, False, sz)
                if got > 0:
                    bids.append({"px": px(got * ONE // sz), "sz": px(sz), "impact": round((got * ONE // sz) / mid - 1, 6) if mid else 0})
            except Exception:
                pass
            try:
                spend = sz * mid // ONE  # what sz tokens cost at the mid; the level shows the tokens it really buys
                got = self.quote(name, True, spend)
                if got > 0:
                    asks.append({"px": px(spend * ONE // got), "sz": px(got), "impact": round((spend * ONE // got) / mid - 1, 6) if mid else 0})
            except Exception:
                pass
        return {"coin": name, "time": int(time.time() * 1000), "block": self.w3.eth.block_number, "mid": px(mid),
                "nav": px(f["fundC"].functions.navPerToken().call()), "levels": [bids, asks]}

    def positions(self, name: str, owner: Optional[str] = None) -> List[Dict[str, Any]]:
        """Liquidity positions held through the fund's FundPool: the fund's own (owner 0x0) and providers'.
        Positions opened with other Uniswap v4 tools live in the same pool but are not listed here."""
        f = self.fund(name)
        c = f["poolC"].functions
        out = []
        for i in range(c.positionCount().call()):
            lo, hi, liq, u, t, own, is_issue = c.positionInfo(i).call()
            if owner is not None and own.lower() != owner.lower():
                continue
            out.append({"coin": name, "pos": i, "owner": own, "fund": int(own, 16) == 0, "issue": is_issue, "pxLow": px(lo), "pxHigh": px(hi),
                        "liquidity": liq, "usdc": px(u), "tokens": px(t), "open": liq > 0})
        return out

    # ---- off-chain financials, anchored on-chain ----------------------
    def reports(self, name: str, fetch: bool = True) -> List[Dict[str, Any]]:
        """Reports the GP recorded for one fund (ReportRegistry): period, where the file is, the keccak256 hash of
        its bytes, the portfolio value it states and the on-chain investedValue when it was published. With
        fetch=True each file is downloaded and checked: verified is True only if its bytes still hash to the record.
        Relative paths are resolved against network["dashboard_url"] (default: the GitHub Pages dashboard)."""
        if not self.network.get("reports"):
            return []
        import urllib.request
        reg = self.contract("ReportRegistry", self.network["reports"])
        f = self.fund(name)
        out = []
        for i in range(reg.functions.count(f["fund"]).call()):
            period, uri, h, rv, iv, at, who = reg.functions.report(f["fund"], i).call()
            row = {"index": i, "period": period, "uri": uri, "hash": "0x" + h.hex().removeprefix("0x"), "reportedValue": px(rv),
                   "investedValueAtPublish": px(iv), "publishedAt": at, "publisher": who}
            if fetch:
                url = uri if uri.startswith("http") else ("https://ipfs.io/ipfs/" + uri[7:] if uri.startswith("ipfs://")
                                                          else self.network.get("dashboard_url", "https://moridoca.github.io/perma-capital/") + uri)
                try:
                    data = urllib.request.urlopen(url, timeout=20).read()
                    row["verified"] = Web3.keccak(data).hex().removeprefix("0x") == row["hash"][2:]
                    try:
                        row["content"] = json.loads(data)
                    except ValueError:
                        row["content"] = None
                except Exception as e:  # the file is off-chain: it can be gone
                    row["verified"], row["error"] = False, str(e)[:200]
            out.append(row)
        return out

    # ---- accounts -----------------------------------------------------
    def user_state(self, address: str) -> Dict[str, Any]:
        """Balances of a wallet, trading account or vault: mUSDC, fund tokens at the market price, dividends to collect."""
        address = Web3.to_checksum_address(address)
        usdc = self.usdc.functions.balanceOf(address).call()
        positions, value = [], usdc
        for f in self.funds():
            sz = f["tokenC"].functions.balanceOf(address).call()
            div = f["fundC"].functions.dividendOf(address).call()
            if sz == 0 and div == 0:
                continue
            mid = f["fundC"].functions.marketPrice().call() or f["fundC"].functions.navPerToken().call()
            value += sz * mid // ONE + div
            positions.append({"coin": f["name"], "szi": px(sz), "positionValue": px(sz * mid // ONE), "markPx": px(mid), "dividend": px(div)})
        return {"address": address, "withdrawable": px(usdc), "accountValue": px(value), "assetPositions": positions,
                "ethForGas": str(self.w3.from_wei(self.w3.eth.get_balance(address), "ether"))}

    def trading_account(self, owner: str) -> Optional[str]:
        """The trading account of a wallet (session keys trade through it), or None."""
        if not self.network.get("trading_accounts"):
            return None
        a = self.contract("TradingAccountFactory", self.network["trading_accounts"]).functions.accountOf(Web3.to_checksum_address(owner)).call()
        return None if int(a, 16) == 0 else a

    # ---- history ------------------------------------------------------
    def _logs(self, event, lookback_blocks: int, argument_filters: Optional[Dict[str, Any]] = None, from_block: Optional[int] = None):
        head = self.w3.eth.block_number
        start = from_block if from_block is not None else max(self.network.get("deploy_block", 0), head - lookback_blocks)
        chunk, out = self.network.get("log_chunk", 50000), []
        while start <= head:
            end = min(head, start + chunk - 1)
            out += event.get_logs(from_block=start, to_block=end, argument_filters=argument_filters or {})
            start = end + 1
        return out

    def _trade_rows(self, f: Dict[str, Any], swaps, mine) -> List[Dict[str, Any]]:
        # who traded: for trades through FundPool its Swapped event names the trader; other routers show as themselves
        by_tx = {}
        for e in mine:
            by_tx.setdefault(e["transactionHash"].hex(), []).append(e["args"])
        out = []
        for ev in swaps:
            a = ev["args"]
            t_delta, u_delta = (a["amount0"], a["amount1"]) if f["tokenIs0"] else (a["amount1"], a["amount0"])
            buy = t_delta > 0  # deltas are the swapper's: tokens came in = a buy
            tokens, usdc = abs(t_delta), abs(u_delta)
            h = ev["transactionHash"].hex()
            user = a["sender"]
            if a["sender"].lower() == f["pool"].lower() and by_tx.get(h):
                user = by_tx[h][0]["trader"]
            out.append({"coin": f["name"], "side": "B" if buy else "A", "sz": px(tokens), "px": px(usdc * ONE // tokens) if tokens else "0",
                        "usdc": px(usdc), "midAfter": px(self.price_of_sqrt(f, a["sqrtPriceX96"])), "user": user, "block": ev["blockNumber"], "hash": h})
        return out

    def trades(self, name: str, lookback_blocks: int = 200000, from_block: Optional[int] = None) -> List[Dict[str, Any]]:
        """Every trade in the fund's pool (through any router), oldest first. px is the average price, pool fee included."""
        f = self.fund(name)
        pm = self.contract("PoolManager", f["manager"])
        pid = f["poolC"].functions.poolId().call()
        swaps = self._logs(pm.events.Swap(), lookback_blocks, {"id": pid}, from_block)
        mine = self._logs(f["poolC"].events.Swapped(), lookback_blocks, None, from_block)
        return self._trade_rows(f, swaps, mine)

    def user_fills(self, address: str, lookback_blocks: int = 200000) -> List[Dict[str, Any]]:
        """Trades this address made through FundPool (directly, or as the `to` of a vault or trading account), in all funds."""
        out = []
        for f in self.funds():
            for flt in ({"trader": Web3.to_checksum_address(address)}, {"to": Web3.to_checksum_address(address)}):
                for ev in self._logs(f["poolC"].events.Swapped(), lookback_blocks, flt):
                    a = ev["args"]
                    tokens, usdc = (a["amountOut"], a["amountIn"]) if a["buying"] else (a["amountIn"], a["amountOut"])
                    row = {"coin": f["name"], "side": "B" if a["buying"] else "A", "sz": px(tokens), "px": px(usdc * ONE // tokens) if tokens else "0",
                           "usdc": px(usdc), "user": a["trader"], "to": a["to"], "block": ev["blockNumber"], "hash": ev["transactionHash"].hex()}
                    if row not in out:
                        out.append(row)
        return sorted(out, key=lambda t: t["block"])

    def candles_snapshot(self, name: str, interval_seconds: int, lookback_blocks: int = 200000) -> List[Dict[str, Any]]:
        """OHLC of the pool price after each trade, bucketed by block time."""
        ts_cache: Dict[int, int] = {}
        candles: Dict[int, Dict[str, Any]] = {}
        for t in self.trades(name, lookback_blocks):
            bn = t["block"]
            if bn not in ts_cache:
                ts_cache[bn] = self.w3.eth.get_block(bn)["timestamp"]
            bucket = ts_cache[bn] // interval_seconds * interval_seconds
            p, v = float(t["midAfter"]), float(t["usdc"])
            c = candles.get(bucket)
            if c is None:
                candles[bucket] = {"t": bucket * 1000, "T": (bucket + interval_seconds) * 1000 - 1, "s": name, "o": p, "h": p, "l": p, "c": p, "v": v, "n": 1}
            else:
                c["h"], c["l"], c["c"], c["v"], c["n"] = max(c["h"], p), min(c["l"], p), p, c["v"] + v, c["n"] + 1
        return [candles[k] for k in sorted(candles)]

    # ---- vaults -------------------------------------------------------
    def vault_addresses(self) -> List[str]:
        if not self.network.get("vaults"):
            return []
        fac = self.contract("VaultFactory", self.network["vaults"])
        return [fac.functions.vaults(i).call() for i in range(fac.functions.count().call())]

    def vault_details(self, vault_address: str, user: Optional[str] = None) -> Dict[str, Any]:
        v = self.contract("Vault", vault_address)
        name, desc, leader, closed, shares, value, price, issue, cash, leader_shares, lock = v.functions.info().call()
        idx, sizes, prices = v.functions.positions().call()
        sym = {f["index"]: f["name"] for f in self.funds()}
        out = {"vaultAddress": v.address, "name": name, "description": desc, "leader": leader, "isClosed": closed, "totalShares": px(shares),
               "accountValue": px(value), "sharePrice": px(price), "issuePrice": px(issue), "cash": px(cash),
               "leaderFraction": (leader_shares / shares) if shares else 0.0, "lockSeconds": lock,
               "positions": [{"coin": sym.get(idx[k], str(idx[k])), "szi": px(sizes[k]), "markPx": px(prices[k])} for k in range(len(idx)) if sizes[k] > 0]}
        try:  # vaults opened before configurable vaults have no config()
            c = v.functions.config().call()
            out["config"] = {"profitShareBps": c[0], "leaderMinBps": c[1], "lockSeconds": c[2], "maxPremiumBps": c[3], "maxDiscountBps": c[4],
                             "maxPositions": c[5], "fundMask": c[6], "depositCap": px(c[7]), "minDeposit": px(c[8]), "allowlist": c[9], "hooks": c[10],
                             "poolPolicy": c[11] if len(c) > 11 else 0, "band": None if c[3] == 65535 else (c[4], c[3]),
                             "hookFlags": v.functions.hookFlags().call()}
        except Exception:
            out["config"] = None
        fi, pos, lo, hi, liq, u, t = v.functions.liquidityRanges().call()
        out["liquidity"] = [{"range": k, "coin": sym.get(fi[k], str(fi[k])), "pos": pos[k], "pxLow": px(lo[k]), "pxHigh": px(hi[k]), "liquidity": liq[k],
                             "usdc": px(u[k]), "tokens": px(t[k])} for k in range(len(fi))]
        if user:
            s, worth, paid, unlock = v.functions.position(Web3.to_checksum_address(user)).call()
            out["followerState"] = {"user": user, "shares": px(s), "vaultEquity": px(worth), "paidIn": px(paid), "pnl": px(worth - paid), "lockupUntil": unlock}
        return out

    def vaults(self) -> List[Dict[str, Any]]:
        return [self.vault_details(a) for a in self.vault_addresses()]

    def user_vault_equities(self, user: str) -> List[Dict[str, Any]]:
        out = []
        for a in self.vault_addresses():
            s, worth, _, unlock = self.contract("Vault", a).functions.position(Web3.to_checksum_address(user)).call()
            if s > 0:
                out.append({"vaultAddress": a, "equity": px(worth), "shares": px(s), "lockedUntilTimestamp": unlock})
        return out

    # ---- subscriptions ------------------------------------------------
    def subscribe(self, subscription: Dict[str, Any], callback: Callable[[Any], None], interval: float = 0.25) -> int:
        """Calls back on every new block in which the subscribed data changed.

        There is no websocket server: this polls the chain. Types: {"type": "allMids"}, {"type": "l2Book", "coin": ...},
        {"type": "trades", "coin": ...}, {"type": "userFills", "user": ...}.
        """
        kind = subscription["type"]
        stop = threading.Event()
        sid = self._next_sub
        self._next_sub += 1
        self._subs[sid] = stop

        def run():
            last_block, last = self.w3.eth.block_number, None
            while not stop.is_set():
                try:
                    head = self.w3.eth.block_number
                    if head == last_block and last is not None:
                        time.sleep(interval)
                        continue
                    if kind == "allMids":
                        data = {"mids": self.all_mids()}
                        changed = data != last
                    elif kind == "l2Book":
                        data = self.l2_snapshot(subscription["coin"], subscription.get("sizes"))
                        changed = last is None or data["levels"] != last["levels"]
                    elif kind == "trades":
                        data = self.trades(subscription["coin"], from_block=last_block + 1) if head > last_block else []
                        changed = bool(data)
                        last = last or True
                    elif kind == "userFills":
                        data = [t for t in self.user_fills(subscription["user"]) if t["block"] > last_block]
                        changed = bool(data)
                        last = last or True
                    else:
                        raise ValueError("unknown subscription type " + kind)
                    last_block = head
                    if changed:
                        if kind in ("allMids", "l2Book"):
                            last = data
                        callback({"channel": kind, "data": data})
                except Exception as e:  # keep the feed alive over a failed request
                    callback({"channel": "error", "data": str(e)})
                    time.sleep(1)
                time.sleep(interval)

        threading.Thread(target=run, daemon=True).start()
        return sid

    def unsubscribe(self, subscription_id: int) -> bool:
        stop = self._subs.pop(subscription_id, None)
        if stop:
            stop.set()
        return stop is not None
