"""Acting: trades in the funds' Uniswap v4 pools, liquidity, vault deposits and withdrawals, agents.
Every action is a signed transaction.

Three ways to trade, chosen when the Exchange is created (as in the Hyperliquid SDK):

    Exchange(wallet, network)                               the wallet trades for itself
    Exchange(wallet, network, vault_address=vault)          the vault's leader or an agent trades for the vault
    Exchange(agent_key, network, account_address=account)   a session key trades through its owner's trading account

A pool has no resting orders: every order is immediate-or-cancel. A limit price makes the pool stop there
and returns what it did not fill. To wait at a price, provide liquidity in a range (`provide_liquidity`):
a range above the market sells tokens as the price rises through it, one below buys as it falls.

For speed: `pipelining=True` sends transactions without waiting for the one before (nonces are counted
locally; `flush()` collects the results), and in account mode `bulk_orders` goes out as one transaction.

With a relay (the network's "relay", or `relay=` here; `relay=False` turns it off), account mode is gas-less like
Hyperliquid's API: the key signs EIP-712 orders locally and the relay sends them and pays the gas. `approve_agent`
then takes one free signature of the wallet instead of a transaction, and the key needs no ETH.
"""
import secrets
import time
from typing import Any, Dict, List, Optional, Tuple

from eth_account import Account
from eth_account.signers.local import LocalAccount
from web3 import Web3
from web3.logs import DISCARD

from . import relay as R
from .constants import MAX_UINT, ONE
from .info import Info, px, to_units

OrderRequest = Dict[str, Any]  # {"coin", "is_buy", "sz", "limit_px", "order_type": {"limit": {"tif": "Ioc"}}}
IOC = {"limit": {"tif": "Ioc"}}
GTC = IOC  # kept for code written against the order book: a pool fills now or not at all


class Exchange:
    def __init__(self, wallet: LocalAccount, network: Dict[str, Any], vault_address: Optional[str] = None,
                 account_address: Optional[str] = None, info: Optional[Info] = None, pipelining: bool = False,
                 pipeline_gas: int = 3_000_000, relay: Any = None):
        if vault_address and account_address:
            raise ValueError("give vault_address or account_address, not both")
        self.wallet = wallet
        self.network = network
        self.info = info or Info(network)
        self.w3 = self.info.w3
        self.vault_address = Web3.to_checksum_address(vault_address) if vault_address else None
        self.account_address = Web3.to_checksum_address(account_address) if account_address else None
        self.mode = "vault" if vault_address else "account" if account_address else "wallet"
        self.vault = self.info.contract("Vault", vault_address) if vault_address else None
        self.account = self.info.contract("TradingAccount", account_address) if account_address else None
        self.pipelining = pipelining
        self.pipeline_gas = pipeline_gas
        self._nonce: Optional[int] = None
        self._pending: List[Tuple[str, Any]] = []
        self._approved = set()
        url = network.get("relay") if relay is None else relay
        self.api = R.API(url) if url else None  # the relay: gas-less orders, approvals and revokes
        self._skew: Optional[Tuple[float, float]] = None

    def _chain_now(self) -> int:
        """The chain's clock: signed deadlines are checked against block time, which can differ from this machine's
        (a local test chain moved forward, a drifting clock). Measured once and again every 30 s."""
        t = time.time()
        if self._skew is None or t - self._skew[1] > 30:
            self._skew = (self.w3.eth.get_block("latest")["timestamp"] - t, t)
        return int(t + self._skew[0])

    @property
    def relayed(self) -> bool:
        """Orders go through the relay (account mode with a relay)."""
        return self.mode == "account" and self.api is not None

    @property
    def address(self) -> str:
        """Whose funds the orders use: the vault, the trading account or the wallet itself."""
        return self.vault_address or self.account_address or self.wallet.address

    # ---- sending ------------------------------------------------------
    def _fees(self) -> Dict[str, int]:
        return {"maxFeePerGas": self.w3.to_wei(self.network.get("max_fee_gwei", 1), "gwei"),
                "maxPriorityFeePerGas": self.w3.to_wei(self.network.get("priority_fee_gwei", 0), "gwei")}

    def _send(self, fn, parse=None, value: int = 0, force_wait: bool = False) -> Dict[str, Any]:
        # Count nonces locally only while pipelined transactions are still on their way; otherwise ask the chain,
        # so that several Exchange objects for one wallet do not get in each other's way.
        if self._nonce is None or not self._pending:
            self._nonce = self.w3.eth.get_transaction_count(self.wallet.address, "pending")
        wait = force_wait or not self.pipelining
        tx = {"from": self.wallet.address, "nonce": self._nonce, "chainId": self.network["chain_id"], "value": value, **self._fees()}
        if not wait:
            tx["gas"] = self.pipeline_gas  # an estimate would not see the transactions still on their way
        try:
            built = fn.build_transaction(tx)
            if wait:
                # headroom over the node's estimate: a swap runs PoolManager -> FundPool -> token transfer,
                # and nodes estimate such nested calls too low (63/64 rule); a reverted trade still costs gas
                built["gas"] = max(int(built["gas"] * 15 // 10), built["gas"] + 250_000)
        except Exception as e:  # the contract refuses: nothing was sent, the nonce is still free
            return {"status": "err", "response": _reason(e)}
        raw = self.wallet.sign_transaction(built)
        h = self.w3.eth.send_raw_transaction(raw.raw_transaction)
        self._nonce += 1
        if not wait:
            self._pending.append((h.hex(), parse))
            return {"status": "pending", "hash": h.hex()}
        return self._result(h, parse)

    def _result(self, h, parse) -> Dict[str, Any]:
        rc = self.w3.eth.wait_for_transaction_receipt(h, timeout=120, poll_latency=0.1)
        hx = h.hex() if hasattr(h, "hex") else h
        if rc["status"] != 1:
            return {"status": "err", "response": "reverted on-chain", "hash": hx}
        return {"status": "ok", "response": parse(rc) if parse else {"type": "default"}, "hash": hx, "block": rc["blockNumber"], "gasUsed": rc["gasUsed"]}

    # ---- through the relay ----------------------------------------------
    def _relay_result(self, res: Dict[str, Any], parse) -> Dict[str, Any]:
        if "error" in res:
            return {"status": "err", "response": str(res["error"]).replace("refused by the contract: ", "")}
        if self.pipelining:
            self._pending.append((res["tx"], parse))
            return {"status": "pending", "hash": res["tx"]}
        out = self._result(res["tx"], parse)
        out["relayed"] = True
        return out

    def _signed(self, kind: int, fund_index: int, amount: int, min_out: int = 0, limit_px: int = 0) -> Dict[str, Any]:
        o = R.order_message(kind, fund_index, amount, min_out, limit_px, now=self._chain_now())
        return {"order": o, "sig": R.sign(self.wallet, R.account_domain(self.network["chain_id"], self.account_address), R.ORDER_TYPES, o)}

    def _relay_order(self, kind: int, fund_index: int, amount: int, min_out: int, limit_px: int, parse) -> Dict[str, Any]:
        try:
            res = self.api.exchange("order", account=self.account_address, wait=False, **self._signed(kind, fund_index, amount, min_out, limit_px))
        except R.APIError as e:
            return {"status": "err", "response": e.message.replace("refused by the contract: ", "")}
        return self._relay_result(res, parse)

    def _trade(self, f, is_buy: bool, amount: int, min_out: int, limit_px: int) -> Dict[str, Any]:
        if self.relayed:
            return self._relay_order(R.BUY_POOL if is_buy else R.SELL_POOL, f["index"], amount, min_out, limit_px, self._fill_parser([f]))
        return self._send(self._swap_call(f, is_buy, amount, min_out, limit_px), self._fill_parser([f]))

    def flush(self) -> List[Dict[str, Any]]:
        """Waits for every transaction sent with pipelining and returns their results in order."""
        out = [self._result(h, parse) for h, parse in self._pending]
        self._pending = []
        return out

    def _approve(self, token, spender: str) -> None:
        """One-time unlimited approval (wallet mode only; vaults and trading accounts approve per trade themselves)."""
        key = (token.address, spender)
        if key in self._approved:
            return
        if token.functions.allowance(self.wallet.address, spender).call() < MAX_UINT // 2:
            r = self._send(token.functions.approve(spender, MAX_UINT), force_wait=True)
            if r["status"] != "ok":
                raise RuntimeError("approval failed: " + str(r))
        self._approved.add(key)

    # ---- trading ------------------------------------------------------
    def _swap_call(self, f, is_buy: bool, amount_in: int, min_out: int, limit_px: int):
        """The trade for this mode: vault, trading account or wallet. amount_in is mUSDC (buy) or tokens (sell)."""
        if self.mode == "vault":
            return (self.vault.functions.buy if is_buy else self.vault.functions.sell)(f["index"], amount_in, min_out, limit_px)
        if self.mode == "account":
            return (self.account.functions.buyInPool if is_buy else self.account.functions.sellInPool)(f["index"], amount_in, min_out, limit_px)
        self._approve(self.info.usdc if is_buy else f["tokenC"], f["pool"])
        return f["poolC"].functions.swap(is_buy, amount_in, min_out, limit_px, self.address)

    def _fill_parser(self, funds):
        me = self.address.lower()

        def parse(rc):
            statuses = []
            if self.mode == "vault":  # vault trades go through Uniswap's router: the vault's Traded event says what filled
                names = {f["index"]: f["name"] for f in funds}
                for e in self.vault.events.Traded().process_receipt(rc, errors=DISCARD):
                    a = e["args"]
                    if a["fundIndex"] in names:
                        statuses.append({"filled": {"coin": names[a["fundIndex"]], "side": "B" if a["buy"] else "A", "totalSz": px(a["tokens"]),
                                                    "avgPx": px(a["usdc"] * ONE // a["tokens"]) if a["tokens"] else "0", "usdc": px(a["usdc"])}})
                return {"type": "order", "data": {"statuses": statuses or [{"error": "nothing filled"}]}}
            for f in funds:
                for e in f["poolC"].events.Swapped().process_receipt(rc, errors=DISCARD):
                    a = e["args"]
                    if a["to"].lower() != me:
                        continue
                    tokens, usdc = (a["amountOut"], a["amountIn"]) if a["buying"] else (a["amountIn"], a["amountOut"])
                    statuses.append({"filled": {"coin": f["name"], "side": "B" if a["buying"] else "A", "totalSz": px(tokens),
                                                "avgPx": px(usdc * ONE // tokens) if tokens else "0", "usdc": px(usdc)}})
            return {"type": "order", "data": {"statuses": statuses or [{"error": "nothing filled"}]}}

        return parse

    def order(self, name: str, is_buy: bool, sz: float, limit_px: float, order_type: Dict[str, Any] = IOC) -> Dict[str, Any]:
        """Immediate-or-cancel order for `sz` tokens with the limit `limit_px`.

        A sell offers `sz` tokens; the pool takes them down to `limit_px` and the rest stays with you.
        A buy pays at most `sz` x `limit_px` mUSDC; the pool sells up to `limit_px`, so you get at least `sz`
        tokens if it fills completely (more when the price was better), and unspent mUSDC stays with you.
        If the market is already past the limit, the pool refuses and nothing is sent.
        In vault mode the trade goes through Uniswap's Universal Router, whose v4 swaps have no price limit: it is
        all or nothing, undone whole if it would leave the price past `limit_px` or the vault's band.
        """
        tif = order_type.get("limit", {}).get("tif", "Ioc")
        if tif not in ("Ioc", "Gtc"):
            raise ValueError("a pool has no resting orders: use Ioc, or provide_liquidity for a range that waits")
        f = self.info.fund(name)
        lim = to_units(limit_px)
        amount = to_units(sz) * lim // ONE if is_buy else to_units(sz)
        return self._trade(f, is_buy, amount, 0, lim)

    def bulk_orders(self, order_requests: List[OrderRequest]) -> Any:
        """Several orders. Through a trading account: one transaction, all or nothing. Through the relay: up to 10 signed
        orders in one request, each its own transaction that fills or fails on its own. Otherwise one transaction each."""
        if self.relayed:
            signed, funds = [], []
            for o in order_requests:
                f = self.info.fund(o["coin"])
                funds.append(f)
                lim = to_units(o["limit_px"])
                amount = to_units(o["sz"]) * lim // ONE if o["is_buy"] else to_units(o["sz"])
                signed.append(self._signed(R.BUY_POOL if o["is_buy"] else R.SELL_POOL, f["index"], amount, 0, lim))
            try:
                res = self.api.exchange("orders", account=self.account_address, orders=signed, wait=False)["statuses"]
            except R.APIError as e:
                return [{"status": "err", "response": e.message} for _ in order_requests]
            return [self._relay_result(x, self._fill_parser([f])) for x, f in zip(res, funds)]
        if self.mode == "account":
            calls, funds = [], []
            for o in order_requests:
                f = self.info.fund(o["coin"])
                funds.append(f)
                lim = to_units(o["limit_px"])
                amount = to_units(o["sz"]) * lim // ONE if o["is_buy"] else to_units(o["sz"])
                calls.append(self._swap_call(f, o["is_buy"], amount, 0, lim)._encode_transaction_data())
            uniq = list({f["name"]: f for f in funds}.values())
            return self._send(self.account.functions.batch(calls), self._fill_parser(uniq))
        return [self.order(o["coin"], o["is_buy"], o["sz"], o["limit_px"], o.get("order_type", IOC)) for o in order_requests]

    def market_open(self, name: str, is_buy: bool, sz: float, px_: Optional[float] = None, slippage: float = 0.05) -> Dict[str, Any]:
        """Buy or sell `sz` tokens now, at no worse than the pool price moved by `slippage`."""
        mid = px_ if px_ is not None else float(self.info.all_mids()[name])
        limit = mid * (1 + slippage) if is_buy else mid * (1 - slippage)
        return self.order(name, is_buy, sz, round(limit, 6), IOC)

    def market_close(self, name: str, sz: Optional[float] = None, slippage: float = 0.05) -> Dict[str, Any]:
        """Sell the position in `name` (all of it if no size is given)."""
        f = self.info.fund(name)
        have = f["tokenC"].functions.balanceOf(self.address).call()
        amount = have if sz is None else min(have, to_units(sz))
        if amount == 0:
            return {"status": "err", "response": "no position in " + name}
        return self.market_open(name, False, amount / ONE, None, slippage)

    def market_buy_usdc(self, name: str, usdc: float, slippage: float = 0.01) -> Dict[str, Any]:
        """Spend `usdc` now; refuses if it buys more than `slippage` fewer tokens than quoted just before."""
        f = self.info.fund(name)
        amount = to_units(usdc)
        floor = int(self.info.quote(name, True, amount) * (1 - slippage))
        return self._trade(f, True, amount, floor, 0)

    def market_sell_tokens(self, name: str, sz: float, slippage: float = 0.01) -> Dict[str, Any]:
        """Sell `sz` tokens now; refuses if it brings more than `slippage` less than quoted just before."""
        f = self.info.fund(name)
        amount = to_units(sz)
        floor = int(self.info.quote(name, False, amount) * (1 - slippage))
        return self._trade(f, False, amount, floor, 0)

    # ---- liquidity: anyone, next to the fund's ---------------------------
    def provide_liquidity(self, name: str, usd: float, tokens: float, px_low: float = 0, px_high: float = 0,
                          full_range: bool = False, fee: int = 0, tick_spacing: int = 0, hooks: str = "0x" + "0" * 40) -> Dict[str, Any]:
        """Add up to `usd` mUSDC and `tokens` tokens between two prices (wallet mode). What the range does not need
        comes back: a range entirely below the market takes only mUSDC (it buys as the price falls through it),
        one above takes only tokens (it sells as the price rises). You earn the pool fee on trades through it.

        Vault mode, like Uniswap: `full_range=True` covers every price; `fee` (in hundredths of a bip, e.g. 500 =
        0.05%) with `tick_spacing` (and `hooks`) picks another v4 pool of the same pair, which must exist
        (create_pool). NAV is only a reference unless the vault was opened with a band."""
        f = self.info.fund(name)
        if self.mode == "vault":
            # the vault as an LP manager, in any allowed v4 pool of the pair (pool policy), full range or between two prices
            v = self.vault
            spec = 0 if not fee else fee | (tick_spacing << 24) | (int(hooks, 16) << 48)
            lo, hi = (0, 2**256 - 1) if full_range else (to_units(px_low), to_units(px_high))
            return self._send(v.functions.addLiquidity(f["index"], spec, to_units(usd), to_units(tokens), lo, hi),
                              lambda rc: {"type": "provide", **{k: (px(a) if k in ("usdc", "tokens", "priceLow", "priceHigh") else a) for k, a in
                                                               v.events.RangeAdded().process_receipt(rc, errors=DISCARD)[0]["args"].items()}}, force_wait=True)
        if self.mode != "wallet":
            raise ValueError("liquidity is provided from a wallet or by a vault's leader")
        self._approve(self.info.usdc, f["pool"])
        self._approve(f["tokenC"], f["pool"])
        c = f["poolC"]

        def parse(rc):
            e = c.events.Provided().process_receipt(rc, errors=DISCARD)[0]["args"]
            return {"type": "provide", "pos": e["pos"], "usdc": px(e["usdcIn"]), "tokens": px(e["tokensIn"])}

        return self._send(c.functions.provide(to_units(usd), to_units(tokens), to_units(px_low), to_units(px_high)), parse, force_wait=True)

    def create_pool(self, name: str, fee: int, tick_spacing: int, start_price: float, hooks: str = "0x" + "0" * 40) -> Dict[str, Any]:
        """Create another Uniswap v4 pool of the fund token / mUSDC pair with a starting price (mUSDC per token),
        through Uniswap's PositionManager.initializePool, like "Create position" > new fee tier on app.uniswap.org."""
        f = self.info.fund(name)
        c0, c1, _, _, _ = f["poolC"].functions.key().call()
        token_is0 = f["poolC"].functions.tokenIs0().call()
        ratio = start_price if token_is0 else 1 / start_price  # currency1 per currency0, both 6 decimals
        sqrt = int((ratio ** 0.5) * 2**96)
        posm = self.w3.eth.contract(address=Web3.to_checksum_address(self.network["uniswap"]["positionManager"]), abi=[{
            "name": "initializePool", "type": "function", "stateMutability": "payable", "outputs": [{"type": "int24", "name": ""}],
            "inputs": [{"name": "key", "type": "tuple", "components": [{"name": "currency0", "type": "address"}, {"name": "currency1", "type": "address"},
                       {"name": "fee", "type": "uint24"}, {"name": "tickSpacing", "type": "int24"}, {"name": "hooks", "type": "address"}]},
                       {"name": "sqrtPriceX96", "type": "uint160"}]}])
        return self._send(posm.functions.initializePool((c0, c1, fee, tick_spacing, Web3.to_checksum_address(hooks)), sqrt), force_wait=True)

    def collect_fees(self, name: str, pos: int) -> Dict[str, Any]:
        """Collect the fees one of your positions has earned (vault mode: all of the vault's ranges and its dividends)."""
        if self.mode == "vault":
            return self._send(self.vault.functions.collectDividends(), force_wait=True)
        c = self.info.fund(name)["poolC"]
        return self._send(c.functions.collect(pos), lambda rc: {"type": "collect", **{k: px(v) for k, v in c.events.Collected().process_receipt(rc, errors=DISCARD)[0]["args"].items() if k in ("usdcOut", "tokensOut")}}, force_wait=True)

    def remove_liquidity(self, name: str, pos: int, fraction: float = 1.0) -> Dict[str, Any]:
        """Take part (or all) of a position out, fees included. No notice period.
        In vault mode `pos` is the vault's range number (Info.vault_details(...)["liquidity"])."""
        if self.mode == "vault":
            rs = self.vault.functions.liquidityRanges().call()
            amount = 2**128 - 1 if fraction >= 1 else int(rs[4][pos] * fraction)
            return self._send(self.vault.functions.removeLiquidity(pos, amount), force_wait=True)
        c = self.info.fund(name)["poolC"]
        liq = c.functions.positionInfo(pos).call()[2]
        amount = liq if fraction >= 1 else int(liq * fraction)
        return self._send(c.functions.remove(pos, amount), lambda rc: {"type": "remove", **{k: px(v) for k, v in c.events.Removed().process_receipt(rc, errors=DISCARD)[0]["args"].items() if k in ("usdcOut", "tokensOut")}}, force_wait=True)

    # ---- vaults -------------------------------------------------------
    def create_vault(self, name: str, description: str, usd: int) -> Dict[str, Any]:
        """Open a vault with `usd` (6-decimal integer, at least 100_000000) of the wallet's own mUSDC. The wallet becomes its leader."""
        fac = self.info.contract("VaultFactory", self.network["vaults"])
        self._approve(self.info.usdc, fac.address)
        return self._send(fac.functions.create(name, description, usd),
                          lambda rc: {"type": "createVault", "vaultAddress": fac.events.VaultCreated().process_receipt(rc, errors=DISCARD)[0]["args"]["vault"]}, force_wait=True)

    def create_vault_with_config(self, name: str, description: str, usd: int, **config: Any) -> Dict[str, Any]:
        """Open a vault with your own terms, fixed for its life (like a Uniswap v4 pool's key). Any of:
        profitShareBps (<= 5000), leaderMinBps (100..5000), lockSeconds (<= 30 days), maxPremiumBps and
        maxDiscountBps (an optional band around NAV, discount <= 10000; 65535 = no band, the default: NAV is only a
        reference), maxRanges (1..8), fundMask (bit i = sub-fund i, 0 = all), depositCap (0 = none),
        minDeposit (>= 1_000000), allowlist (bool), hooks (address of an IVaultHooks contract), poolPolicy (0 = only
        the fund's pool, 1 = any hookless v4 pool of the pair (default), 2 = hooked pools too). The rest stays at
        the factory's defaultConfig()."""
        fac = self.info.contract("VaultFactory", self.network["vaults"])
        keys = ["profitShareBps", "leaderMinBps", "lockSeconds", "maxPremiumBps", "maxDiscountBps", "maxRanges", "fundMask", "depositCap", "minDeposit", "allowlist", "hooks", "poolPolicy"]
        unknown = set(config) - set(keys)
        if unknown:
            raise ValueError("unknown setting(s): " + ", ".join(sorted(unknown)))
        cfg = list(fac.functions.defaultConfig().call())
        for k, v in config.items():
            cfg[keys.index(k)] = Web3.to_checksum_address(v) if k == "hooks" else v
        self._approve(self.info.usdc, fac.address)
        return self._send(fac.functions.createWithConfig(name, description, usd, tuple(cfg)),
                          lambda rc: {"type": "createVault", "vaultAddress": fac.events.VaultCreated().process_receipt(rc, errors=DISCARD)[0]["args"]["vault"]}, force_wait=True)

    def vault_usd_transfer(self, vault_address: str, is_deposit: bool, usd: int) -> Dict[str, Any]:
        """Deposit `usd` (6-decimal integer) into a vault, or withdraw shares worth about `usd`.

        A withdrawal pays mUSDC: your fraction of the vault's cash plus what the sale of your fraction of each
        position in the pool brings (down to NAV -55%; what the pool does not take comes as tokens).
        At most 1% less than simulated just before sending.
        """
        v = self.info.contract("Vault", vault_address)
        if is_deposit:
            self._approve(self.info.usdc, v.address)
            return self._send(v.functions.deposit(usd, v.functions.convertToShares(usd).call() * 99 // 100), force_wait=True)
        mine = v.functions.balanceOf(self.wallet.address).call()
        price = v.functions.sharePrice().call()
        shares = min(mine, usd * ONE // price if price else mine)
        try:
            out = v.functions.redeem(shares, 0).call({"from": self.wallet.address})
        except Exception as e:
            return {"status": "err", "response": _reason(e)}
        return self._send(v.functions.redeem(shares, out * 99 // 100), lambda rc: {"type": "vaultTransfer", "shares": px(shares), "usdcSimulated": px(out)}, force_wait=True)

    # ---- agents -------------------------------------------------------
    def approve_agent(self, expiry_seconds: int = 86400, volume_cap_usd: int = 1_000_000 * ONE, max_premium_bps: int = 1000,
                      max_discount_bps: int = 2000, gas_eth: float = 0.002, name: str = "Python SDK") -> Tuple[Dict[str, Any], str]:
        """Creates a fresh key that can trade and nothing else. Returns (result, private key).

        Vault mode: the leader names the key as an agent of the vault.
        With a relay (wallet mode): ONE free EIP-712 signature of this wallet (EnableTrading); the relay creates the
        trading account if there is none and starts the key's session, and pays the gas. The key needs no ETH:
        trade with Exchange(key, network, account_address=result["accountAddress"]). `name` is shown in the
        dashboard's API keys.
        Otherwise: a session key on the wallet's trading account (created if there is none), limited by expiry,
        volume and prices around NAV; `gas_eth` is sent to the key so it can pay for its transactions.
        """
        key = "0x" + secrets.token_hex(32)
        agent = Account.from_key(key).address
        if self.mode == "vault":
            return self._send(self.vault.functions.setAgent(agent, True), force_wait=True), key
        if self.api is not None and self.mode == "wallet":
            fac = self.info.contract("TradingAccountFactory", self.network["trading_accounts"])
            now = self._chain_now()
            g = {"owner": self.wallet.address, "key": agent, "expiry": now + expiry_seconds, "volumeCap": volume_cap_usd,
                 "maxPremiumBps": max_premium_bps, "maxDiscountBps": max_discount_bps, "label": R.label32(name),
                 "nonce": fac.functions.nonces(self.wallet.address).call(), "deadline": now + 900}
            sig = R.sign(self.wallet, R.factory_domain(self.network["chain_id"], self.network["trading_accounts"]), R.ENABLE_TYPES,
                         dict(g, label=bytes.fromhex(g["label"][2:])))
            try:
                res = self.api.exchange("enable", grant=g, sig=sig)
            except R.APIError as e:
                return {"status": "err", "response": e.message}, key
            return {"status": "ok", "response": {"type": "approveAgent", "agent": agent, "name": name}, "hash": res["tx"], "block": res.get("block"),
                    "accountAddress": res["account"], "relayed": True}, key
        value, expiry = self.w3.to_wei(gas_eth, "ether"), int(time.time()) + expiry_seconds
        acct = self.account_address or self.info.trading_account(self.wallet.address)
        if acct:
            c = self.info.contract("TradingAccount", acct)
            r = self._send(c.functions.startSession(agent, expiry, volume_cap_usd, max_premium_bps, max_discount_bps), value=value, force_wait=True)
        else:
            fac = self.info.contract("TradingAccountFactory", self.network["trading_accounts"])
            r = self._send(fac.functions.create(agent, expiry, volume_cap_usd, max_premium_bps, max_discount_bps), value=value, force_wait=True)
            acct = self.info.trading_account(self.wallet.address)
        r["accountAddress"] = acct
        return r, key

    def revoke_agent(self, agent: str) -> Dict[str, Any]:
        """Ends an API key's session. Wallet mode with a relay: one free signature (RevokeKey), the relay pays.
        Without a relay: a transaction from the wallet. In account mode the key ends its own session."""
        agent = Web3.to_checksum_address(agent)
        if self.relayed:
            return self._relay_order(R.END_SESSION, 0, 0, 0, 0, None)
        if self.api is not None and self.mode == "wallet":
            fac = self.info.contract("TradingAccountFactory", self.network["trading_accounts"])
            msg = {"owner": self.wallet.address, "key": agent, "nonce": fac.functions.nonces(self.wallet.address).call(), "deadline": self._chain_now() + 900}
            sig = R.sign(self.wallet, R.factory_domain(self.network["chain_id"], self.network["trading_accounts"]), R.REVOKE_TYPES, msg)
            try:
                res = self.api.exchange("revoke", sig=sig, **msg)
            except R.APIError as e:
                return {"status": "err", "response": e.message}
            return {"status": "ok", "response": {"type": "revokeAgent", "agent": agent}, "hash": res["tx"], "block": res.get("block"), "relayed": True}
        acct = self.account_address or self.info.trading_account(self.wallet.address)
        return self._send(self.info.contract("TradingAccount", acct).functions.endSession(agent), force_wait=True)

    def withdraw_to_owner(self, amount: int, coin: Optional[str] = None) -> Dict[str, Any]:
        """Account mode: send mUSDC (or `coin`'s tokens) from the trading account to its owner, the only place it can go.
        `amount` in 6-decimal units."""
        if self.mode != "account":
            raise ValueError("withdraw_to_owner works in account mode")
        token = self.info.fund(coin)["token"] if coin else self.network["usdc"]
        if self.relayed:
            return self._relay_order(R.WITHDRAW, self.info.fund(coin)["index"] if coin else R.USDC_INDEX, amount, 0, 0, None)
        return self._send(self.account.functions.withdrawToOwner(Web3.to_checksum_address(token), amount), force_wait=True)

    # ---- the rest -----------------------------------------------------
    def usd_transfer(self, amount: int, destination: str) -> Dict[str, Any]:
        """Send mUSDC from the wallet, for example into its trading account."""
        return self._send(self.info.usdc.functions.transfer(Web3.to_checksum_address(destination), amount), force_wait=True)

    def mint_test_usdc(self, amount: int, to: Optional[str] = None) -> Dict[str, Any]:
        """Test money: MockUSDC lets anyone mint. In account mode with a relay, its faucet mints into the account (no gas)."""
        if self.relayed and to is None:
            try:
                res = self.api.exchange("faucet", account=self.account_address, amount=amount, wait=False)
            except R.APIError as e:
                return {"status": "err", "response": e.message}
            return self._relay_result(res, None)
        return self._send(self.info.usdc.functions.mint(Web3.to_checksum_address(to or self.wallet.address), amount), force_wait=True)

    def claim_dividend(self, name: str, holder: Optional[str] = None) -> Dict[str, Any]:
        return self._send(self.info.fund(name)["fundC"].functions.claimDividend(Web3.to_checksum_address(holder or self.address)), force_wait=True)


def _reason(e: Exception) -> str:
    s = str(e)
    for cut in ("execution reverted: ", "revert "):
        if cut in s:
            s = s.split(cut, 1)[1]
    return s.strip("'\"() ,")[:200]
