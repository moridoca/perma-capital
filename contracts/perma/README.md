# Perma Capital - tokenized permanent-capital fund (prototype)

A private-equity umbrella fund as smart contracts. Each sub-fund is issued once
and never wound up: no capital calls, no redemptions, no distributions.
Profits stay in the fund and raise NAV per token. Investors exit by selling
their tokens in the sub-fund's Uniswap v4 pool, at whatever price the market pays.

Prototype for the Remix VM and testnets. mUSDC is play money.

## Contracts

| File | Role |
|---|---|
| UmbrellaFactory.sol | The umbrella. Launches sub-funds and lists them. One call, overview(i), returns addresses, NAV, market price and premium/discount. |
| SubFund.sol | One sub-fund: primary sale, vault, NAV, fee, surplus pot with buyback (no dividends), holder votes on issuance, the surplus, settings and a move to a new version, new tokens offered in the pool, two-step GP key change. |
| FundOps.sol | The pool steps a sub-fund runs in its own context (delegatecall): open and seed the pool, offer new tokens, buy back, take the fund's ranges out for a move. No storage of its own. Split off to keep SubFund and SubFundDeployer under 24 KB. |
| ../pool/FundPool.sol | The fund's liquidity in a plain Uniswap v4 pool (fund token / mUSDC, 0.30% fee, no hook), controlled by the sub-fund. Also a small router (swap with minimum output and limit price), a quoter, and provide/collect/remove so anyone can add liquidity next to the fund's. |
| ../pool/LocalPoolManager.sol | Uniswap's PoolManager, unchanged, so the Remix VM demo has one; on a testnet Uniswap's own deployment is used. |
| FundToken.sol | The sub-fund's share token. Freely transferable ERC-20; only the sub-fund can mint. |
| GPVesting.sol | Holds the manager's fee tokens until they vest. |
| ReportRegistry.sol | Off-chain financials anchored on-chain: the GP records per sub-fund where a report file is (repo, IPFS, URL), the keccak256 hash of its bytes and the portfolio value it states, next to the on-chain investedValue of that moment. Readers detect any later change to the file. Format: docs/reports/README.md. |
| Vault.sol | Leader-run vaults, as on Hyperliquid: anyone opens one, trades it in the pools, others deposit. Separate from the funds' own liquidity. With VaultFactory. |
| TradingAccount.sol | Trading account with session keys (fast trading without wallet prompts) and batch(): several trades in one transaction. Gas-less like Hyperliquid's agent wallets: the owner enables and revokes a key with an EIP-712 signature, the key signs orders as EIP-712 messages, a relay submits them (see "Gas-less fast trading" below). With TradingAccountFactory. |
| Deployers.sol | Helpers that keep every contract under the 24 KB size limit (EIP-170); PoolDeployer creates the FundPool, ComponentDeployer creates the one FundOps all its sub-funds use. |
| MockUSDC.sol | Test stablecoin with a public faucet. |
| ERC20.sol | Minimal ERC-20 base, 6 decimals. No external imports. |

All amounts use 6 decimals, like USDC: 1 token = 1000000, $1.00 = 1000000.

## The rules the code enforces

| Rule | Value | Where |
|---|---|---|
| Primary sale price | $1.00, fixed | SubFund.buy |
| Sale cap | 9,500,000 tokens | SALE_CAP |
| The market | at the close a plain Uniswap v4 pool (0.30% fee, tick spacing 60, no hook) is created at $1.00. No NAV anchor: the price is what buyers and sellers make it | closeSale, POOL_FEE, TICK_SPACING |
| Fund liquidity | 5% of the sale cash plus new tokens of equal value: 75% between $0.80 and $1.25, 25% as a backstop from $0.20 to $5.00. The fund has no function to take it out. Its tokens there are treasury stock (not outstanding) until buyers take them | closeSale, SEED_LOW/HIGH, WIDE_LOW/HIGH, SEED_CORE_BPS |
| Liquidity from anyone | anyone adds liquidity to the same pool in any range, earns the same fee, collects and removes at any time; through FundPool (provide, collect, remove) or any Uniswap v4 tool | FundPool.provide, collect, remove |
| New issuance | only the amount holders approved by vote (GP proposes, more than 50% of eligible supply says yes), at most 10% of eligible supply per vote and 20% of outstanding supply per year; an approval lapses after a quarter year. The GP offers approved tokens in a range of about 6% that starts just above the pool price, and only while the pool is at or above NAV; buyers take them as they lift the price. The mUSDC raised goes into the vault (GP any time, anyone once sold out); unsold tokens are burned | proposeIssuance, voteIssuance, executeIssuance, issuable, offerNewTokens, harvestNewTokens |
| Pool fee | 0.30% of every trade, to whoever provides the liquidity it went through; the fund's share goes into the surplus pot | POOL_FEE, collectFees |
| Total supply at launch | 9,500,000 sold plus the fund's 5% in the pool | initialSupply |
| Management fee | 2% of initial supply per year at launch, paid in new tokens (190,000); holders can lower it by vote, never raise it above 2% | FEE_BPS_PER_YEAR, mintManagementFee |
| Fee duration | perpetual: one tranche per year for as long as the fund exists. Fixed in tokens, so it shrinks as a share when the fund issues new tokens | mintManagementFee |
| Fee payout | each tranche is minted straight to the GP wallet, no lock-up; the GP may hold or sell it (in the pool or elsewhere) | mintManagementFee |
| Surplus pot | the pool fees the fund's liquidity earns, collected by anyone (mUSDC into the pot, fee tokens burned); part of vault cash and of NAV, but the GP cannot invest it | surplus, collectFees, freeCash |
| Buyback | only from the surplus pot, only the amount holders approved, carried out by the GP in the pool, only while the pool is below NAV, at most NAV per token on average; tokens are burned | proposeSurplusUse, buyback |
| Modules | the GP proposes a module (a contract such as a strategy, vehicle or vault), more than 50% of eligible supply approves; the GP then funds it without the veto wait, still at most 25% of net assets per deployment, and can retire it alone | proposeModule, isModule, retireModule, deployCapital |
| Add-on acquisitions | the GP proposes seller, price and target, more than 50% of eligible supply approves; the GP closes it within a quarter year (price to the seller, booked at cost) or drops it | proposeAcquisition, closeAcquisition, dropAcquisition, acquisitions |
| Running vote | one holder vote at a time; the GP can withdraw his proposal, voters take their tokens back | cancelProposal, withdrawIssuanceVotes |
| Settings by vote | four settings can change, each only inside fixed bounds: the deployment limit (25% at launch, 5% to 50%), the voting period (7 days, a day to a month), the fee (2%, 0 to 2%) and the vote threshold (more than 50%, up to 80%). The GP proposes, holders approve like any vote. Nothing else can change | proposeSetting, settingAllowed, SET_* |
| Code | cannot change: no proxy, no upgrade function | |
| Move to a new version | the GP deploys a new SubFund and points it at the old one before any sale (expectMigration); holders approve the move by vote; it waits one voting period so those who disagree can sell; then anyone runs it (migrate). The old fund takes its ranges out of the pool, burns its tokens there and sends all mUSDC with the records (portfolio value, surplus, fee schedule, settings) to the new fund, which opens its own pool at the old price. The old fund is then closed (no GP action, no fee, no vote). Holders swap old tokens 1:1 (swapLegacy); until they do, the old tokens count in outstanding and eligible supply. The GP can stop an approved move before it runs | proposeMigration, cancelMigration, migrate, expectMigration, receiveMigration, swapLegacy, legacySupply |
| Manager | holders cannot replace the GP (decision of 2 Dec 2026); he can move his role to a new wallet in two steps | proposeGPKey, acceptGPKey |
| Eligible supply | total supply minus unvested fee tokens, the fund's own tokens in the pool and the GP's wallet, plus tokens of an earlier version not swapped yet | eligibleSupply |

## NAV

    NAV per token = (vault cash + the fund's mUSDC in the pool + investedValue) / outstanding supply

- Vault cash and the fund's pool holdings (at today's pool price) are read on-chain.
- investedValue is reported by the GP (deployCapital books at cost,
  markInvestments revalues). This is the one trust assumption of the model.
- Outstanding supply excludes the fund's own tokens in the pool (treasury stock).

Market price and NAV are two separate numbers, and nothing ties them together.
The code only uses NAV as a boundary: new tokens are offered only while the pool is at or
above NAV, and a buyback runs only while it is below NAV, at most at NAV on average.

## The pool

- One pool per sub-fund in Uniswap v4's PoolManager. FundPool holds the fund's positions
  (salt = position number); the sub-fund is its controller and vault.
- swap(buying, amountIn, minOut, limitPrice, to): exact input; the trade stops at
  limitPrice (0 = none) and what the pool does not take goes back, like an
  immediate-or-cancel order. There are no resting orders.
- quote(buying, amountIn): what swap would pay now, fee included (call it with eth_call).
- holdings(), positionInfo(pos), positionCount(), price(), issueSold(pos) for readers.
- provide(usdcMax, tokensMax, priceLow, priceHigh) for anyone: a range below the price
  holds mUSDC and buys as the price falls; one above holds tokens and sells as it rises.
- Trades through any Uniswap router reach the same pool; the dashboard and SDK read the
  PoolManager's Swap events, so their history includes those trades.

## Vaults

A vault is a pot of mUSDC that one leader trades for its depositors, by any
strategy the leader likes, in the same pools as everyone else.

| Rule | Value | Where |
|---|---|---|
| Opening | anyone, with at least 100 mUSDC of their own; the opener is the leader | VaultFactory.create |
| What the leader can do | buy and sell in the pools of this umbrella's sub-funds, and provide liquidity there in price ranges like a Uniswap LP manager; at most 6 sub-funds and 8 ranges per vault; no transfer out, no other contract | Vault.buy, sell, addLiquidity, removeLiquidity |
| Liquidity ranges | free by default (NAV is a reference), full range allowed, in the fund's pool or any v4 pool of the pair the vault's pool policy allows (fee tier, tick spacing, hook). With an optional band set at creation, the whole range must lie inside it when it is added, so a range can never buy above NAV +5% or sell below NAV -55% at that moment; it earns the 0.30% pool fee; ranges count in the vault's value at today's pool price (fees once collected); anyone collects the fees into the vault, deposits and withdrawals do it first | MAX_RANGES, collectFees, liquidityRanges |
| Price bounds | none by default; an optional band (maxPremiumBps / maxDiscountBps, 65535 = free) stops buys and sells at its edges; the leader can set a tighter limit per trade. A withdrawal never sells below the band, or NAV -55% without one | MAX_PREMIUM_BPS, MAX_DISCOUNT_BPS |
| Leader's own stake | at least 5% of the shares; larger deposits by others and smaller holdings by the leader are refused | LEADER_MIN_BPS |
| Price of new shares | vault value per share with fund tokens at the higher of market price and NAV | issuePrice, deposit |
| Value shown, profit | fund tokens at the lower of market price and NAV | value, sharePrice |
| Lock | a deposit can be withdrawn one day later (120 seconds in the test deployment) | LOCK |
| Withdrawal | in mUSDC: the depositor's fraction of the cash, the same fraction of every liquidity range taken out of the pool, plus what the sale of the same fraction of every token position brings in the pool, down to NAV -55% (the depositor's slippage). What the pool does not take is paid out as tokens | redeem |
| Shares | an ERC-20 token per vault, with the ERC-4626 views asset, totalAssets, convertToShares, convertToAssets; what was paid for shares and their lock travel with them; the leader's shares are not transferable | Vault is ERC20 |
| Agents | the leader can let other addresses trade for the vault; they can do nothing else | setAgent |
| Profit share | 10% of a depositor's profit, moved to the leader in shares at redemption; no management fee | PROFIT_SHARE_BPS |
| Closing | once every range is removed and every position sold: no trading, no deposits, withdrawal without lock | close |

Why two prices. A vault needs a price for the fund tokens it holds, and the
only prices on-chain are the pool price and the GP-reported NAV. The pool price
can be moved for one transaction by selling into the pool and buying back (cost:
the 0.30% fee each way plus the price impact). If shares were issued at that
price, a depositor could push it down, deposit cheaply and take the difference
from the other depositors. Issuing at the higher of the two closes that.
Measuring profit at the lower of the two keeps a leader from buying below NAV
and collecting a profit share on the paper gain. A withdrawal needs no price for
the position part: that part is sold, and the depositor gets what the sale brings.

What follows Hyperliquid's documentation (Vaults, For vault leaders, For vault
depositors): 100 minimum to open, fixed name and description, 5% leader stake,
10% profit share at withdrawal, one-day lock, deposits and withdrawals in the
quote asset with positions closed when a withdrawal needs it, agents, closing
only with no positions, tokenised shares along ERC-4626. What differs:
Hyperliquid closes 20% of positions at a time until the margin suffices, here
exactly the withdrawing depositor's fraction is sold; there is no creation fee;
ERC-4626's mint and withdraw-by-amount are left out because a withdrawal's
amount depends on the fills.

What this costs: while a fund trades below NAV, a new depositor pays NAV for
tokens the market values lower, so entering a vault that is invested costs the
discount on that part. Hyperliquid has a mark price from an oracle and does
not have this problem; here there is no oracle.

Other limits:

- The leader decides what is bought. Depositors can lose money, including all
  of it. A leader can also trade the vault against liquidity of his own in the
  pool. The price bounds limit how far one such trade can move the price (NAV
  +5% on a buy, NAV -55% on a sell); they do not stop it from being repeated. The 5% stake, the profit
  share and the depositors' right to leave after a day are what stands
  against it. This is the same trust a Hyperliquid vault asks for.
- NAV follows the GP's report; the pool price follows only the traders.
- There is no vault-level governance.
- A range's bounds are checked against NAV when it is added. If NAV moves later, an existing range can sit outside the bounds until the leader moves it.
- VaultFactory is 22,659 of 24,576 bytes (Vault 19,642): there is little room left in Vault.

## Run the demo

1. Solidity compiler tab: compiler 0.8.26 or later, EVM version cancun (Uniswap v4
   uses transient storage), optimization on (200 runs). Compile every .sol file in
   contracts/perma and contracts/pool once: Remix only writes the artifact (ABI) for
   the file you compile, not for the files it imports. Remix fetches the
   @uniswap/v4-core imports itself.
2. Deploy & Run tab: environment Remix VM (Cancun or later).
3. Right-click scripts/perma/demo.ts and choose Run.

The script uses a 60-second "year" and a 90-second voting period so that fee,
vesting and governance can be shown live. It takes about three minutes.

## Deploy by hand

1. Deploy MockUSDC. On the Remix VM also LocalPoolManager(yourAddress); on a testnet
   use Uniswap's PoolManager (addresses in scripts/perma/deploy_*.ts).
2. Deploy ComponentDeployer.
3. Deploy SubFundDeployer(componentDeployer, poolManager).
4. Deploy UmbrellaFactory(usdc, subFundDeployer, yearSeconds, votingSeconds).
   Production: 31536000 and 604800. For clicking through by hand: 300 and 180.
5. createSubFund("Perma Buyout", "pBUY"), then overview(0) for the addresses.
6. Load SubFund, FundToken, FundPool, GPVesting with "At Address".

Investors approve mUSDC to the SubFund before buy, and mUSDC or the token to
the FundPool before trading or providing liquidity. Give swaps a gas limit of
about 1.5 million: nodes estimate the nested PoolManager calls too low.

## Gas-less fast trading (like Hyperliquid's agent wallets)

| Step | Hyperliquid | PERMA |
|---|---|---|
| Enable | `approveAgent`, a signed action, no gas | the owner signs `EnableTrading(owner, key, expiry, volumeCap, maxPremiumBps, maxDiscountBps, label, nonce, deadline)`; anyone submits it to `TradingAccountFactory.enableTradingBySig`, which creates the account if needed and starts the session |
| Trade | the agent key signs actions, sent to Hyperliquid's API | the key signs `Order(kind, fundIndex, amount, minOut, limitPrice, nonce, deadline)`; anyone submits it to `TradingAccount.executeSigned`, checked exactly like a call from the key (active session, volume cap, price limits around NAV) |
| Nonces | the 100 highest per signer, within a time window | unordered: each nonce once per signer (`usedNonce`), the dashboard uses time in ms plus a random tail; each order is void after its `deadline` (at most one day ahead) |
| Cancel | cancel action | a signed `CANCEL` order (kind 5) voids a nonce; `cancelNonces` from the key or owner |
| Revoke | the owner replaces or lets the agent expire | the owner signs `RevokeKey(owner, key, nonce, deadline)` (factory `revokeKeyBySig`) or calls `endSession` |
| Withdraw | an agent cannot withdraw | a key can only send funds to the owner (`WITHDRAW`, kind 3) |
| Key storage | browser (sessionStorage or local) | the dashboard keeps the key in sessionStorage ("this tab only") or encrypted in localStorage (AES-GCM, key derived from a free wallet signature) |
| Gas | none, Hyperliquid's own chain | paid by the relay (relay/), which cannot change, forge or redirect an order; without a relay the key sends its own transactions with a little ETH |

EIP-712 domains: `PERMA Trading` version `1` (factory: EnableTrading, RevokeKey) and `PERMA TradingAccount` version `1` (each account: Order). Kinds: 0 buy in the pool, 1 sell in the pool, 2 buy in the primary sale, 3 withdraw to the owner (fundIndex `type(uint256).max` = mUSDC), 4 end the key's own session, 5 cancel a nonce. Order matching stays in the Uniswap v4 pool: there is no off-chain order book and no operator.

## Sizes (solc 0.8.26, cancun, optimizer 200 runs)

FundPool 18,959 · SubFund 21,845 · FundOps 2,923 · PoolDeployer 20,152 · SubFundDeployer 24,206 ·
VaultFactory 22,659 · Vault 19,642 · TradingAccountFactory 18,396 · TradingAccount 11,564 ·
ComponentDeployer 4,070 · UmbrellaFactory 3,142 bytes; all below 24,576. SubFundDeployer carries
SubFund's creation code and has about 370 bytes left: new SubFund code goes into FundOps where it
can (steps that only call the pool and the token).

## Known limits

- A move to a new version is only as safe as the new code: the new SubFund receives all the
  fund's mUSDC and mints its tokens. Holders should read its verified source before they vote;
  the waiting period lets those who disagree sell first. The list of modules and the record of
  past acquisitions stay on the old fund and are not carried over (approve modules again).
  Liquidity other providers put in the old pool stays there, and the old token keeps trading
  in it until holders swap. Old tokens not swapped count in eligible supply, so a vote in the
  new fund needs swapped holders to reach the threshold.
- GP-reported investment value is not verified on-chain. Company financials live in off-chain report files; the chain only proves which file the GP published and when (ReportRegistry), not that its figures are right.
- There is no NAV anchor. The pool can trade far below NAV (a discount that
  persists, as with listed closed-end funds and investment trusts) or far above it.
  In the tests a sale of 110,000 tokens (11% of supply) took the pool from $1.11
  to $0.21: the fund's 5% is thin, and outside liquidity is what makes it deeper.
- The fund's own liquidity trades with the market in both directions. After a
  crash it holds tokens bought cheaply; when buyers return it sells them back,
  below NAV if the pool is below NAV. That moves NAV per token a little either way
  (seen in the tests as -1% to +1%).
- Above $5.00 and below $0.20 the fund provides no liquidity. A buyer can lift
  the price there for little money if nobody else provides liquidity; NAV is
  unaffected (the fund holds no tokens there), the shown market price is not.
- A valuation that is too high blocks new tokens and enables buybacks (bounded by
  the approved amount and the surplus pot, at most NAV on average); one that is
  too low allows new tokens to be offered at a price below their worth, bounded
  by 10% per vote, 20% per year and the lapse of an approval after a quarter year.
- Holders cannot replace the GP, so the two GP powers over money are limited in
  code (security audit, issue #1). deployCapital only queues a deployment: at most
  25% of net assets, one at a time; executeDeployment sends it after one voting
  period unless holders with more than a third of eligible supply lock tokens
  against it (vetoDeployment, withdrawVeto afterwards); the GP can cancel it.
  markInvestments and returnProceeds share a rolling limit: marks move the
  portfolio value by at most 20% of net assets per voting period (returnProceeds
  lowering the value by exactly the cash returned is not a mark). GPVesting.forfeit
  was removed: without GP removal nothing called it.
- The issuance vote needs more than 50% of eligible supply, as the surplus votes
  do. With widely spread holders that is a high bar for a routine decision.
- Buybacks and the offering of new tokens are visible transactions; a trader
  can front-run them (MEV). The approved amounts and the NAV bounds limit the damage.
- No dividends: the surplus pot only pays for buybacks, everything else the fund earns
  stays in it. Token transfers carry no hook into the fund.
- The GP cannot vote from his own wallet, but nothing stops him from moving
  vested tokens to another wallet first.
- No whitelist and no identity checks. That is deliberate for a prototype that
  studies the economics; a fund sold to real investors needs both.
- Not audited.
