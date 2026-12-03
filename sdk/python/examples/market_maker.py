"""Rebalancing loop for an agent key on a trading account: the fast path of this SDK.

A pool has no resting orders to quote, so "making a market" here means two things: provide liquidity in a range
(see basic_liquidity.py, from the owner's wallet) and trade back toward NAV when the pool drifts away from it.
This loop does the second: every round it reads NAV and the pool price once and, if the gap is wider than the
band, trades a slice toward NAV with NAV itself as the limit, so it never pushes the price past it. Transactions
go out without waiting for the previous round.

    python3 market_maker.py <agent private key> <trading account address> [rounds]
"""
import sys, time

import example_utils
from eth_account import Account
from perma import Exchange

_, info, base, _ = example_utils.setup()
agent = Exchange(Account.from_key(sys.argv[1]), base.network, account_address=sys.argv[2], info=info, pipelining=True)
rounds = int(sys.argv[3]) if len(sys.argv) > 3 else 20
coin, slice_tokens, band = "pBUY", 25, 0.01  # act when the pool is more than 1% away from NAV

t0, sent = time.time(), 0
for r in range(rounds):
    st = info.fund_state(coin)
    nav, mid = float(st["nav"]), float(st["mid"])
    if mid < nav * (1 - band):
        res = agent.order(coin, True, slice_tokens, round(nav, 6))   # buy, stop at NAV
    elif mid > nav * (1 + band):
        res = agent.order(coin, False, slice_tokens, round(nav, 6))  # sell, stop at NAV
    else:
        res = {"status": "idle"}
    sent += res["status"] != "idle"
    print(f"round {r}: NAV {nav:.6f}, pool {mid:.6f}, {res['status']}")
    for done in agent.flush():  # here we wait for the block; drop this line to run fully ahead of confirmations
        if done["status"] != "ok":
            print("  ", done)
    time.sleep(0.25)
print(f"{sent} trades in {time.time() - t0:.1f} s")
