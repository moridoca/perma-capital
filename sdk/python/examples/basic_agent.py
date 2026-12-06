"""An API key: it trades through your trading account, within limits, and can never withdraw to anyone but you.

With the relay (constants.ARBITRUM_SEPOLIA has one) this takes ONE free signature of your wallet and no ETH anywhere:
the key signs orders locally and the relay pays the gas. Run the bot part on another machine if you like: it needs
only the key and the account address.
"""
import example_utils
from eth_account import Account
from perma import Exchange

address, info, exchange, _ = example_utils.setup()
result, api_key = exchange.approve_agent(expiry_seconds=7 * 86400, volume_cap_usd=100_000_000000, name="example bot")
print(result)
account = result["accountAddress"]

bot = Exchange(Account.from_key(api_key), exchange.network, account_address=account, info=info)
print(bot.mint_test_usdc(1_000_000000))  # testnet: the relay's faucet mints 1,000 mUSDC into the account
coin = "pBUY"
mid = float(info.all_mids()[coin])
print(bot.market_buy_usdc(coin, 100))
# three orders in one request: each its own transaction through the relay
print(bot.bulk_orders([{"coin": coin, "is_buy": True, "sz": 10, "limit_px": round(mid * (1.01 + 0.001 * k), 6)} for k in range(3)]))
print(info.user_state(account))
print(exchange.revoke_agent(bot.wallet.address))  # one free signature: the key stops working
