# Python SDK

Shaped after the Hyperliquid Python SDK: `Info` reads, `Exchange` acts. In the repository under `sdk/python`.

    pip install web3 eth-account        # then, in sdk/python: pip install -e .

## Read

```python
from perma import Info, constants
info = Info(constants.ARBITRUM_SEPOLIA)
info.all_mids()               # {'pBUY': '1.0144', ...}
info.l2_snapshot("pBUY")      # depth by quoting the pool
info.user_state("0x…")        # balances
```

## Trade with an API key (gas-less)

```python
from eth_account import Account
from perma import Exchange, constants

me = Exchange(Account.from_key(TEST_WALLET_KEY), constants.ARBITRUM_SEPOLIA)
result, api_key = me.approve_agent(expiry_seconds=7 * 86400, name="my bot")   # one free signature

bot = Exchange(Account.from_key(api_key), constants.ARBITRUM_SEPOLIA, account_address=result["accountAddress"])
bot.mint_test_usdc(1_000_000000)        # testnet faucet into the account
bot.market_buy_usdc("pBUY", 100)        # signed locally, sent and paid by the relay
bot.bulk_orders([...])                  # up to 10 at once
bot.withdraw_to_owner(500_000000)       # back to your wallet, the only place it can go
me.revoke_agent(bot.wallet.address)     # the key stops working
```

Use a **test wallet** only. `relay=False` makes the key send its own transactions (it then needs a little ETH). Every method with its docstring: **Reference → Python SDK**.
