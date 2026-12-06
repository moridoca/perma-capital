# Funds and tokens

## Life of a sub-fund

1. **Primary sale.** Tokens are sold at a fixed **$1.00**, up to 9,500,000 tokens.
2. **Close.** The sale closes and a plain Uniswap v4 pool opens at $1.00. The fund seeds it with 5% of the sale cash plus new tokens of equal value. The fund has no function to take that liquidity out again.
3. **Forever after.** The GP invests the cash in companies and reports their value. Investors trade in the pool. The fund is never wound up.

## NAV and the market price

    NAV per token = (vault cash − declared dividends + the fund's mUSDC in the pool + investedValue) / outstanding supply

- Vault cash and the fund's pool holdings are read on-chain.
- `investedValue` is reported by the GP. This is the one trust assumption of the model; quarterly report files are anchored by hash in `ReportRegistry`, so a later change to a file is visible, but the chain cannot prove its figures are right.
- The **market price** is whatever buyers and sellers make it in the pool. Nothing ties it to NAV. The code uses NAV only as a boundary: new tokens are offered only while the pool is at or above NAV, and a buyback only runs while it is below.

## Fees and supply

| Rule | Value |
|---|---|
| Management fee | 2% of the initial supply per year, paid in new tokens, perpetual, straight to the GP wallet |
| Pool fee | 0.30% of every trade, to whoever provides the liquidity it went through |
| New issuance | only what holders approved by vote: at most 10% of eligible supply per vote and 20% per year |

## Governance

The GP proposes; holders vote with their tokens (more than 50% of eligible supply). Eligible supply leaves out unvested fee tokens, the fund's own tokens in the pool and the GP's wallet. Holders cannot replace the GP in this version.

Details and every function: see **Reference → Contracts** (`SubFund`, `UmbrellaFactory`).
