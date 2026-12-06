# Vaults

A vault is a pot of mUSDC that one **leader** trades for its depositors, in the same pools as everyone else, like a Hyperliquid vault.

| Rule | Value |
|---|---|
| Opening | anyone, with at least 100 mUSDC; the opener is the leader |
| Leader's own stake | at least 5% of the shares |
| What the leader can do | buy and sell in the umbrella's pools and provide liquidity in price ranges; no transfer out, no other contract |
| Lock | a deposit can be withdrawn one day later (120 seconds in the test deployment) |
| Withdrawal | in mUSDC: your fraction of the cash, of every range and of every position, sold in the pool |
| Profit share | 10% of a depositor's profit to the leader, at withdrawal; no management fee |
| Agents | the leader can let other keys trade for the vault, and nothing else |
| Shares | an ERC-20 per vault, with the ERC-4626 views |

**Two prices.** New shares are priced with fund tokens at the *higher* of market price and NAV; value and profit use the *lower*. This stops anyone from pushing the pool price down for one transaction to buy shares cheaply.

**Risk.** The leader decides what is bought. Depositors can lose money, including all of it.
