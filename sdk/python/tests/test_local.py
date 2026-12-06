"""SDK against a local chain. Start it first: `cd test && npm run serve` (see README).

    python3 tests/test_local.py
"""
import json, os, sys, time

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
from eth_account import Account
from perma import Exchange, Info
from perma.constants import ONE

Account.enable_unaudited_hdwallet_features()
NET = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "..", "test", "chain.json")))
key = lambda i: Account.from_mnemonic(NET["mnemonic"], account_path=f"m/44'/60'/0'/0/{i}")
n = 0


def ok(msg):
    global n
    n += 1
    print(f"ok {n:2d} - {msg}")


def good(r):
    assert r["status"] == "ok", r
    return r


def filled(r):
    s = r["response"]["data"]["statuses"]
    assert "filled" in s[0], s
    return s[0]["filled"]


info = Info(NET)
alice, bob, dave, eve = key(1), key(2), key(4), key(5)  # alice and bob hold pBUY; dave and eve hold mUSDC only

# ---- reading
assert [u["name"] for u in info.meta()["universe"]] == ["pBUY", "pGRO"]
mids = info.all_mids()
assert list(mids) == ["pBUY"] and 0.95 < float(mids["pBUY"]) < 1.05, mids  # pGRO is still in its sale: no pool yet
book = info.l2_snapshot("pBUY", [100, 1000, 10000])
assert len(book["levels"][0]) == 3 and len(book["levels"][1]) == 3, book
assert float(book["levels"][0][0]["px"]) < float(mids["pBUY"]) < float(book["levels"][1][0]["px"])  # fee on both sides
assert float(book["levels"][0][2]["px"]) < float(book["levels"][0][0]["px"])  # bigger sales get worse prices
st = info.user_state(alice.address)
assert st["assetPositions"][0]["coin"] == "pBUY" and st["assetPositions"][0]["szi"] == "600000"
fs = info.fund_state("pBUY")
assert fs["issuanceApproved"] == "50000" and float(fs["poolCash"]) > 40000, fs
tr = info.trades("pBUY")
assert [t["side"] for t in tr] == ["B", "A"] and tr[0]["user"] == key(4).address and tr[1]["user"] == key(2).address, tr
ok("Info: meta, all_mids (pool price), l2_snapshot (depth by quoting the pool), user_state, fund_state, trades with the traders behind FundPool")

# ---- a wallet trades for itself
ex = Exchange(alice, NET, info=info)
mid = float(info.all_mids()["pBUY"])
f = filled(good(ex.order("pBUY", False, 1000, round(mid * 0.98, 6))))
assert f["side"] == "A" and f["totalSz"] == "1000" and mid * 0.98 < float(f["avgPx"]) < mid, f
q = info.quote("pBUY", True, 500 * ONE)
f = filled(good(Exchange(dave, NET, info=info).market_buy_usdc("pBUY", 500)))
assert int(float(f["totalSz"]) * ONE) == q, (f, q)  # nothing moved in between: exactly the quote
mid = float(info.all_mids()["pBUY"])
bad = ex.order("pBUY", True, 10, round(mid * 0.9, 6))  # a buy limited below the market: the pool refuses, nothing is sent
assert bad["status"] == "err", bad
f = filled(good(ex.market_open("pBUY", False, 300)))
assert f["totalSz"] == "300"
fills = info.user_fills(alice.address)
assert fills[-1]["side"] == "A" and fills[-1]["sz"] == "300"
ok("wallet mode: limit sell, market buy for mUSDC exactly as quoted, a buy limited below the market refused, market sell, user_fills")

# ---- liquidity: anyone, next to the fund's
lp = Exchange(eve, NET, info=info)
mid = float(info.all_mids()["pBUY"])
r = good(lp.provide_liquidity("pBUY", 20_000, 0, round(mid * 0.90, 6), round(mid * 0.985, 6)))
pos = r["response"]["pos"]
mine = info.positions("pBUY", eve.address)
assert [p["pos"] for p in mine] == [pos] and float(mine[0]["tokens"]) == 0 and float(mine[0]["usdc"]) > 19_000, mine
assert any(p["fund"] for p in info.positions("pBUY"))  # the fund's own ranges are listed too
filled(good(Exchange(bob, NET, info=info).market_sell_tokens("pBUY", 30_000, slippage=0.02)))
now = info.positions("pBUY", eve.address)[0]
assert float(now["tokens"]) > 1_000, now  # Bob's sale went through Eve's range
good(lp.collect_fees("pBUY", pos))
r = good(lp.remove_liquidity("pBUY", pos))
assert float(r["response"]["tokensOut"]) > 1_000 and not info.positions("pBUY", eve.address)[0]["open"]
ok("liquidity: provide below the market (mUSDC only), a sale goes through it, collect_fees, remove_liquidity at once")

# ---- pipelining: transactions go out without waiting for each other
t0 = time.time()
fast = Exchange(alice, NET, info=info, pipelining=True)
fast._approve(info.fund("pBUY")["tokenC"], info.fund("pBUY")["pool"])
sent = [fast.order("pBUY", False, 10, 0.5) for _ in range(8)]
assert all(s["status"] == "pending" for s in sent)
t_send = time.time() - t0
res = fast.flush()
assert len(res) == 8 and all(x["status"] == "ok" and "filled" in x["response"]["data"]["statuses"][0] for x in res), res
ok(f"pipelining: 8 sells sent in {t_send:.2f} s with locally counted nonces; all confirmed")

# ---- agent key on a trading account; batches (on-chain: the key pays its own gas)
owner = Exchange(dave, NET, info=info, relay=False)
r, agent_key = owner.approve_agent(gas_eth=0.05, max_premium_bps=300, max_discount_bps=1000)
good(r)
acct = r["accountAddress"]
assert acct and info.trading_account(dave.address) == acct
good(owner.usd_transfer(50_000 * ONE, acct))
agent = Exchange(Account.from_key(agent_key), NET, account_address=acct, info=info, relay=False)
filled(good(agent.market_buy_usdc("pBUY", 2000)))
mid = float(info.all_mids()["pBUY"])
r = good(agent.bulk_orders([{"coin": "pBUY", "is_buy": True, "sz": 100, "limit_px": round(mid * 1.01, 6)} for _ in range(3)]
                           + [{"coin": "pBUY", "is_buy": False, "sz": 100, "limit_px": round(mid * 0.98, 6)} for _ in range(2)]))
st = r["response"]["data"]["statuses"]
assert len(st) == 5 and all("filled" in s for s in st), st
gas_bulk = r["gasUsed"]
nav = float(info.fund_state("pBUY")["nav"])
good(agent.order("pBUY", True, 500, 50))  # a limit of $50: the session's NAV +3% stops it first
assert float(info.all_mids()["pBUY"]) <= nav * 1.0301, (info.all_mids(), nav)
ok(f"account mode: agent key from approve_agent trades through the trading account; 5 orders in one transaction ({gas_bulk:,} gas); "
   "a buy with a far limit stops at the session's NAV +3%")
# bring the price back to the area of NAV for the vault part
Exchange(alice, NET, info=info).order("pBUY", False, 200_000, round(nav, 6))

# ---- vaults
leader = Exchange(eve, NET, info=info)
r = good(leader.create_vault("SDK vault", "Opened from Python", 10_000 * ONE))
vault = r["response"]["vaultAddress"]
good(Exchange(dave, NET, info=info).vault_usd_transfer(vault, True, 5_000 * ONE))
vex = Exchange(eve, NET, vault_address=vault, info=info)
mid = float(info.all_mids()["pBUY"])
# vault trades go through Uniswap's Universal Router: no price limit there, so an order that would cross its limit
# (or the vault's band) is undone whole instead of filling in part
assert vex.order("pBUY", True, 50_000, round(mid * 1.01, 6))["status"] == "err"
filled(good(vex.order("pBUY", True, 2000, round(mid * 1.04, 6))))
d = info.vault_details(vault, dave.address)
assert d["name"] == "SDK vault" and d["positions"][0]["coin"] == "pBUY" and float(d["followerState"]["shares"]) > 4900
assert abs(d["leaderFraction"] - 2 / 3) < 0.01
r, vault_agent = vex.approve_agent()
good(r)
aex = Exchange(Account.from_key(vault_agent), NET, vault_address=vault, info=info)
# a vault agent pays its own gas: the leader sends it some ETH
tx = {"to": aex.wallet.address, "value": info.w3.to_wei(0.05, "ether"), "nonce": info.w3.eth.get_transaction_count(eve.address), "gas": 21000,
      "chainId": NET["chain_id"], "maxFeePerGas": info.w3.to_wei(3, "gwei"), "maxPriorityFeePerGas": 0}
info.w3.eth.wait_for_transaction_receipt(info.w3.eth.send_raw_transaction(eve.sign_transaction(tx).raw_transaction))
filled(good(aex.order("pBUY", False, 100, round(mid * 0.95, 6))))
# the vault as an LP manager: a mUSDC range below the price, then out again
nav = float(info.fund_state("pBUY")["nav"])
r = good(vex.provide_liquidity("pBUY", 2_000, 0, round(nav * 0.90, 6), round(min(nav * 0.99, float(info.all_mids()["pBUY"]) * 0.99), 6)))
lq = info.vault_details(vault)["liquidity"]
assert len(lq) == 1 and float(lq[0]["usdc"]) > 1_900 and float(lq[0]["tokens"]) == 0, lq
# NAV is only a reference: a full-range position (like Uniswap's "Full range") next to it
good(vex.provide_liquidity("pBUY", 200, 100, full_range=True))
lq = info.vault_details(vault)["liquidity"]
assert len(lq) == 2 and float(lq[1]["pxLow"]) < 0.001 and float(lq[1]["pxHigh"]) > 1000, lq
assert info.vault_details(vault)["config"]["band"] is None and info.vault_details(vault)["config"]["poolPolicy"] == 1
good(vex.collect_fees("pBUY", 0))
good(vex.remove_liquidity("pBUY", 1))
good(vex.remove_liquidity("pBUY", 0))
assert info.vault_details(vault)["liquidity"] == []
assert Exchange(dave, NET, vault_address=vault, info=info).order("pBUY", True, 10, round(mid * 1.01, 6))["status"] == "err"  # not leader, not agent

# ---- a strategy from the dashboard's builder, run by the SDK
from perma.strategy import Runner, plan

rules = {"name": "test", "fund": "pBUY", "maxInvestedPct": 80, "intervalSec": 1, "rules": [
    {"side": "buy", "offsetPct": 4, "sizeMode": "pctCash", "size": 10, "when": "always", "whenPct": 0},
    {"side": "sell", "offsetPct": -40, "sizeMode": "pctPosition", "size": 50, "when": "always", "whenPct": 0},
    {"side": "buy", "offsetPct": -30, "sizeMode": "pctCash", "size": 10, "when": "always", "whenPct": 0}]}
runner = Runner(vex, rules, log=lambda m: None)
s0 = runner.state()
first = runner.step()
assert [t["isBuy"] for t in first["plan"]["trades"]] == [True, False], first["plan"]  # the bid at NAV -30% is below the pool: nothing to do
assert all(x["status"] == "ok" for x in first["results"]), first
assert plan(rules, dict(s0, mid=s0["nav"] * 2)) == {"trades": [{"isBuy": False, "px": s0["nav"] * 60 // 100, "amount": s0["tokens"] // 2}]}
ok("strategy runner: rules the pool has reached trade at once with their price as limit; a rule it has not reached waits")

time.sleep(4)  # the local chain's deposit lock is 3 seconds
before = info.usdc.functions.balanceOf(dave.address).call()
r = good(Exchange(dave, NET, info=info).vault_usd_transfer(vault, False, 2_000 * ONE))
got = info.usdc.functions.balanceOf(dave.address).call() - before
assert 1_800 * ONE < got < 2_100 * ONE, got
assert [e["vaultAddress"] for e in info.user_vault_equities(dave.address)] == [vault]
ok(f"vault mode: create_vault, deposit, the leader and an agent trade with vault_address, a stranger cannot, the leader adds and removes a liquidity range; withdrawal of about 2,000 paid {got / ONE:,.2f} mUSDC")

# ---- the HTTP API: an API key trades gas-less through the relay
from perma.relay import API
frank = key(6)
api = API(NET["relay"])
r, api_key = Exchange(frank, NET, info=info).approve_agent(expiry_seconds=3600, volume_cap_usd=100_000 * ONE, name="SDK bot")
good(r)
assert r["relayed"] and r["accountAddress"] == info.trading_account(frank.address), r
bot = Exchange(Account.from_key(api_key), NET, account_address=r["accountAddress"], info=info)
assert bot.relayed and info.w3.eth.get_balance(bot.wallet.address) == 0
good(bot.mint_test_usdc(10_000 * ONE))
f = filled(good(bot.market_buy_usdc("pBUY", 1000)))
assert f["side"] == "B" and float(f["usdc"]) == 1000, f
mid = float(info.all_mids()["pBUY"])
f = filled(good(bot.order("pBUY", False, 100, round(mid * 0.97, 6))))
assert f["side"] == "A" and f["totalSz"] == "100", f
res = bot.bulk_orders([{"coin": "pBUY", "is_buy": True, "sz": 10, "limit_px": round(mid * 1.02, 6)} for _ in range(3)])
assert len(res) == 3 and all(x["status"] == "ok" and "filled" in x["response"]["data"]["statuses"][0] for x in res), res
assert info.w3.eth.get_balance(bot.wallet.address) == 0  # the relay paid every transaction
before = info.usdc.functions.balanceOf(frank.address).call()
good(bot.withdraw_to_owner(500 * ONE))
assert info.usdc.functions.balanceOf(frank.address).call() == before + 500 * ONE
ag = api.info("agents", user=frank.address)
assert ag["account"] == r["accountAddress"] and ag["agents"][0]["name"] == "SDK bot" and ag["agents"][0]["active"], ag
assert float(api.info("allMids")["pBUY"]) > 0 and api.info("userState", user=r["accountAddress"])["assetPositions"][0]["coin"] == "pBUY"
good(Exchange(frank, NET, info=info).revoke_agent(bot.wallet.address))
gone = bot.order("pBUY", True, 10, round(mid * 1.02, 6))
assert gone["status"] == "err" and "no active session" in gone["response"], gone
assert not api.info("agents", user=frank.address)["agents"][0]["active"]
ok("HTTP API: approve_agent with one signature (relay), the key holds no ETH: faucet, market buy, sell, 3 orders in one request, "
   "withdraw to the owner, /info agents/allMids/userState, revoke by signature stops the key")

# ---- feed
seen = []
sid = info.subscribe({"type": "trades", "coin": "pBUY"}, seen.append, interval=0.1)
time.sleep(0.5)
filled(good(ex.market_open("pBUY", False, 50)))
time.sleep(1.5)
assert info.unsubscribe(sid)
got = [t for m in seen if m["channel"] == "trades" for t in m["data"]]
assert any(t["sz"] == "50" and t["user"] == alice.address for t in got), seen
ok("subscribe: the trades feed reports a sale after the block that brought it")
print(f"\nall {n} passed")
