"""The HTTP API without the SDK's Exchange: reads from /info, a signed order to /exchange.
Any language works the same way: sign an EIP-712 Order with the API key, POST it as JSON.

    python3 basic_api.py <API key> <trading account>      (make the key in the dashboard: Portfolio > Fast trading)
"""
import sys

from eth_account import Account
from perma import constants
from perma.relay import API, ORDER_TYPES, BUY_POOL, account_domain, order_message, sign

net = constants.ARBITRUM_SEPOLIA
api = API(net["relay"])
print(api.health())
print(api.info("meta"))
print(api.info("allMids"))
print(api.info("l2Book", coin="pBUY"))

if len(sys.argv) == 3:
    key, account = Account.from_key(sys.argv[1]), sys.argv[2]
    print(api.info("userState", user=account))
    # buy for 50 mUSDC (6 decimals) in fund 0's pool, at most 2% above the mid
    mid = float(api.info("allMids")["pBUY"])
    order = order_message(BUY_POOL, 0, 50_000000, 0, int(mid * 1.02 * 1e6))
    sig = sign(key, account_domain(net["chain_id"], account), ORDER_TYPES, order)
    print(api.exchange("order", account=account, order=order, sig=sig))          # waits for the receipt
    print(api.info("userFills", user=account, lookbackBlocks=20000))
