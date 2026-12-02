"""Trade for a vault you lead (or are an agent of): the same calls, with vault_address set."""
import example_utils
from perma import Exchange

address, info, exchange, cfg = example_utils.setup()
vault = cfg["vault_address"]
if not vault:
    result = exchange.create_vault("My vault", "Opened with the Python SDK", 100_000000)  # 100 mUSDC of your own
    print(result)
    vault = result["response"]["vaultAddress"]
vault_exchange = Exchange(exchange.wallet, exchange.network, vault_address=vault, info=info)
coin = "pBUY"
mid = float(info.all_mids()[coin])
# buy 5 tokens for the vault, at most 1% above the pool price (the vault itself never goes past NAV +5%)
print(vault_exchange.order(coin, True, 5, round(mid * 1.01, 6)))
print(info.vault_details(vault, address))
