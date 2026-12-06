"""Python SDK for the PERMA prototype: read the funds, trade in their Uniswap v4 pools, provide liquidity, run and use vaults.

Shaped after the Hyperliquid Python SDK (Info for reading, Exchange for acting, vault_address and
agents). Reads are contract calls; acting is a transaction, or, with an API key through the relay
(the HTTP API, `perma.relay.API`), a signed message the relay sends and pays for.
"""
from .info import Info
from .exchange import Exchange
from .relay import API
from . import constants

__all__ = ["Info", "Exchange", "API", "constants"]
