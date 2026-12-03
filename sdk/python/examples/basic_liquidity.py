"""Provide liquidity next to the fund's: a range below the market waits with mUSDC and buys as the price falls
through it (the pool's version of a resting bid); you earn the 0.30% fee on every trade through it."""
import example_utils

address, info, exchange, _ = example_utils.setup()
coin = "pBUY"
mid = float(info.all_mids()[coin])
r = exchange.provide_liquidity(coin, 100, 0, round(mid * 0.90, 6), round(mid * 0.98, 6))  # 100 mUSDC, no tokens
print(r)
if r["status"] == "ok":
    pos = r["response"]["pos"]
    print(info.positions(coin, address))
    print(exchange.collect_fees(coin, pos))
    print(exchange.remove_liquidity(coin, pos))  # all of it, at once
