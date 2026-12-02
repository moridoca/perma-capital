"""Sell a few tokens with a limit, then buy for a fixed mUSDC amount. A pool fills at once or not at all."""
import example_utils

address, info, exchange, _ = example_utils.setup()
coin = "pBUY"
mid = float(info.all_mids()[coin])
print("state:", info.user_state(address))
print("depth:", info.l2_snapshot(coin, [100, 1000, 10000]))
# sell 10 tokens, but not below 2% under the pool price: the pool stops there, unsold tokens stay with you
print(exchange.order(coin, False, 10, round(mid * 0.98, 6)))
# spend 50 mUSDC, at most 1% fewer tokens than quoted right now
print(exchange.market_buy_usdc(coin, 50, slippage=0.01))
