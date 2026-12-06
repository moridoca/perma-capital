# Risks and limits

- **Testnet prototype.** mUSDC is play money; tokens have no value; the contracts are not audited.
- **NAV is reported by the GP.** The chain proves which report file was published and when, not that its figures are right.
- **No NAV anchor.** The pool can trade far below or above NAV for a long time.
- **Vault leaders** decide what their vaults buy; depositors can lose everything in a vault.
- **API keys** can trade your trading account within their limits until they expire or you revoke them. Keep them like passwords; revoke what you no longer use.
- **The relay** pays gas from a small wallet and has rate limits; it can be down. Trading with MetaMask always works.
- **Public RPC endpoints** keep no old state and can be slow; for a bot in a tight loop, use your own endpoint.
