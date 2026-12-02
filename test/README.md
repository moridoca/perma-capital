# Tests

    cd test
    npm install
    npm test

`compile.js` compiles every contract in `contracts/perma` (optimizer on, 200 runs) and
prints the deployed size of each against the 24,576-byte limit. `book.test.js` deploys
them on a local chain and checks the order book with the ladder as the fund's liquidity
pool: 46 rungs and their cash, issuance capped at 10% of eligible supply per vote, the
75/25 re-offer, outside depositors filled before the fund (pro rata, notice before
withdrawal, a round used up to dust closing), the outflow limit between marks, limit
orders, buyback and dividend from the surplus pot, the session-key account, and a run of
random trading in which the book must hold exactly the fund's part, the depositors' part
and the escrow of open orders.

`vault.test.js` checks the leader-run vaults: opening, deposits and the leader's 5%, trading
by the leader only, the two valuations (new shares at the higher of market and NAV, profit
at the lower), agents, share transfers, the lock, the 10% profit share, withdrawal in mUSDC
with the sale of the position part (and in tokens when the book has no bids), dividends,
and closing.

`strategy.test.js` runs the strategy planner of the dashboard and the one of the Python SDK on the
same cases and compares them (needs python3).

The previews of the dashboard are part of the test: the book maths is cut out of
`docs/app.js` and compared with the contract's own quotes, unit for unit.

`v2/` holds the Hardhat tests of the ladder-as-pool contracts and the Uniswap v4 hook
(`cd v2 && npm install && npm test`).

`STEPS=400 npm
test` lengthens the random run.

The local chain prints a notice about a missing native module and falls back to
JavaScript; that is harmless.
