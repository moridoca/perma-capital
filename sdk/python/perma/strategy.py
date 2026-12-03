"""Vault strategies as rules: "trade this side when the pool is past NAV +/- x%, for this size".

The same rules can be built in the dashboard (Vaults > Strategy builder > Export) and run here:

    from perma.strategy import Runner
    Runner(vault_exchange, json.load(open("strategy.json"))).run()

A pool has no resting orders, so every check trades at once: a rule whose price the pool has reached becomes an
immediate-or-cancel trade with that price as its limit (the pool stops there), and nothing is left open.

`plan` is the same function as planStrategy in docs/app.js; test/strategy.test.js runs both on the same cases.
Amounts in `state` are 6-decimal integers.
"""
import math
import time
from typing import Any, Dict, List

ONE = 10**6
PPM = 10**6
MAX_RULES = 8


def ppm(pct) -> int:
    """1% = 10,000 ppm (rounded half up, as JavaScript's Math.round does)."""
    return math.floor(float(pct) * 10000 + 0.5)


def plan(st: Dict[str, Any], v: Dict[str, Any]) -> Dict[str, List[Any]]:
    """Trades for one check. v: nav, mid, cash, tokens. A trade: isBuy, px (the limit), amount (mUSDC to spend
    for a buy, tokens to sell for a sell)."""
    nav, mid = v["nav"], v["mid"]
    invested = v["tokens"] * nav // ONE
    total = v["cash"] + invested
    cap = total * ppm(st["maxInvestedPct"]) // PPM
    cash_left = min(cap - invested if cap > invested else 0, v["cash"])
    tok_left = v["tokens"]
    trades = []
    for r in (st.get("rules") or [])[:MAX_RULES]:
        buy, w = r["side"] == "buy", ppm(r.get("whenPct") or 0)
        if r["when"] == "marketBelow" and not mid * PPM < nav * (PPM + w):
            continue
        if r["when"] == "marketAbove" and not mid * PPM > nav * (PPM + w):
            continue
        px = nav * (PPM + ppm(r["offsetPct"])) // PPM
        hi, lo = nav * v.get("hiB", 10500) // 10000, nav * v.get("loB", 4500) // 10000  # the vault stops its trades at its band (default NAV +5% / -55%)
        if buy and px > hi:
            px = hi
        if not buy and px < lo:
            px = lo
        if px <= 0:
            continue
        # the pool has to be on the right side of the limit, or nothing would fill
        if buy and mid >= px:
            continue
        if not buy and mid <= px:
            continue
        if buy:
            if r["sizeMode"] == "pctCash":
                amount = v["cash"] * ppm(r["size"]) // PPM
            else:
                amount = math.floor(float(r["size"]) * 1e6 + 0.5) * px // ONE
            amount = min(amount, cash_left)
            if amount < ONE:
                continue
            cash_left -= amount
        else:
            if r["sizeMode"] == "pctPosition":
                amount = v["tokens"] * ppm(r["size"]) // PPM
            else:
                amount = math.floor(float(r["size"]) * 1e6 + 0.5)
            amount = min(amount, tok_left)
            if amount < ONE:
                continue
            tok_left -= amount
        trades.append({"isBuy": buy, "px": px, "amount": amount})
    return {"trades": trades}


class Runner:
    """Runs a strategy for a vault. `exchange` must be in vault mode (leader or agent)."""

    def __init__(self, exchange, strategy: Dict[str, Any], log=print):
        if exchange.mode != "vault":
            raise ValueError("create the Exchange with vault_address=...")
        self.ex, self.st, self.log = exchange, strategy, log
        self.info = exchange.info
        self.fund = self.info.fund(strategy["fund"])

    def state(self) -> Dict[str, Any]:
        f, v = self.fund, self.ex.vault.functions
        return {"nav": f["fundC"].functions.navPerToken().call(), "mid": f["fundC"].functions.marketPrice().call(),
                "cash": v.cashTotal().call(), "tokens": v.tokensTotal(f["index"]).call(), **self._band()}

    def _band(self) -> Dict[str, int]:
        """The vault's price band from its terms (vaults from before configurable vaults: NAV -55% .. +5%)."""
        try:
            c = self.ex.vault.functions.config().call()
            hi = 10**9 if c[3] == 65535 else 10000 + c[3]  # 65535: no band, NAV only a reference
            lo = 0 if c[4] == 65535 else 10000 - c[4]
            return {"hiB": hi, "loB": lo}
        except Exception:
            return {"hiB": 10500, "loB": 4500}

    def step(self) -> Dict[str, Any]:
        """One check: read, plan, trade. Returns the plan with the results."""
        p = plan(self.st, self.state())
        results = []
        for t in p["trades"]:
            results.append(self.ex._send(self.ex._swap_call(self.fund, t["isBuy"], t["amount"], 0, t["px"]), self.ex._fill_parser([self.fund])))
        if p["trades"]:
            self.log(f"{self.st.get('name', 'strategy')}: {len(p['trades'])} trade(s); " + ", ".join(r["status"] for r in results))
        return {"plan": p, "results": results}

    def run(self, rounds: int = 0) -> None:
        """Checks every intervalSec seconds; forever if rounds is 0."""
        n = 0
        while rounds == 0 or n < rounds:
            try:
                self.step()
            except Exception as e:  # a failed read or a refused order must not end the loop
                self.log("strategy error: " + str(e)[:200])
            n += 1
            if rounds == 0 or n < rounds:
                time.sleep(float(self.st.get("intervalSec", 20)))
