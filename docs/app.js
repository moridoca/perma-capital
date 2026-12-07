// Perma Capital dashboard. Reads everything live from the contracts; sends transactions
// only through the visitor's own wallet. No backend, no build step.
(() => {
  'use strict'

  const CFG = window.PERMA_CONFIG
  const E = window.ethers
  const D = 6 // decimals of mUSDC and of every fund token
  const SALE_CAP = 9500000n * 10n ** 6n
  const $ = (id) => document.getElementById(id)

  // Errors of FundPool and of Uniswap v4's pool maths. They bubble up through vaults and trading accounts, so all three
  // ABIs carry them; otherwise a refusal shows as "unknown custom error".
  const POOL_ERRORS = ['error Slippage()', 'error NotInitialized()', 'error OnlyController()', 'error BadRange()',
    'error PriceLimitAlreadyExceeded(uint160 sqrtPriceCurrentX96, uint160 sqrtPriceLimitX96)', 'error PriceLimitOutOfBounds(uint160 sqrtPriceLimitX96)']
  const ABI = {
    umbrella: [
      'function subFundCount() view returns (uint256)',
      'function overview(uint256 index) view returns (string name, address fund, address token, address pool, address vesting, uint256 navPerToken, uint256 marketPrice, int256 premiumBps, uint256 netAssets)',
      'function YEAR() view returns (uint256)',
      'function VOTING_PERIOD() view returns (uint256)',
      'function sponsor() view returns (address)',
      'function createSubFund(string name, string symbol) returns (address)'
    ],
    fund: [
      'function gp() view returns (address)',
      'function saleClosed() view returns (bool)',
      'function sold() view returns (uint256)',
      'function initialSupply() view returns (uint256)',
      'function investedValue() view returns (uint256)',
      'function feeTranchesMinted() view returns (uint256)', 'function FEE_YEARS_CAP() view returns (uint256)',
      'function lastFeeMint() view returns (uint256)',
      'function surplus() view returns (uint256)',
      'function buybackApproved() view returns (uint256)',
      'function issueKind() view returns (uint8)',
      'function freeCash() view returns (uint256)',
      'function issuanceApproved() view returns (uint256)',
      'function issueProposalId() view returns (uint256)',
      'function issueProposed() view returns (uint256)',
      'function issueDeadline() view returns (uint256)',
      'function issueYes() view returns (uint256)',
      'function issuanceVoteActive() view returns (bool)',
      'function issueEscrow(uint256 id, address voter) view returns (uint256)',
      'function vaultCash() view returns (uint256)',
      'function ownedLiquidity() view returns (uint256 tokens, uint256 cash)',
      'function netAssets() view returns (uint256)',
      'function outstandingSupply() view returns (uint256)',
      'function navPerToken() view returns (uint256)',
      'function marketPrice() view returns (uint256)',
      'function premiumBps() view returns (int256)',
      'function feePerYear() view returns (uint256)',
      'function eligibleSupply() view returns (uint256)',
      'function buy(uint256 tokenAmount)',
      'function closeSale()',
      'function deployCapital(address to, uint256 amount, string memo)',
      'function executeDeployment()',
      'function cancelDeployment()',
      'function vetoDeployment(uint256 tokenAmount)',
      'function withdrawVeto(uint256 id)',
      'function deployId() view returns (uint256)',
      'function deployTo() view returns (address)',
      'function deployAmount() view returns (uint256)',
      'function deployReadyAt() view returns (uint256)',
      'function deployVeto() view returns (uint256)',
      'function vetoEscrow(uint256 id, address holder) view returns (uint256)',
      'function markInvestments(uint256 newValue, string memo)',
      'function returnProceeds(uint256 amount, uint256 newInvestedValue)',
      'function mintManagementFee()',
      'function buyback(uint256 usdcAmount)',
      'function collectFees() returns (uint256 usdcFees, uint256 tokensBurned)',
      'function offerNewTokens(uint256 tokenAmount) returns (uint256 position)',
      'function harvestNewTokens(uint256 position) returns (uint256 raised, uint256 unsold)',
      'function issuePositionCount() view returns (uint256)',
      'function issuePositions(uint256) view returns (uint256)',
      'function proposeSurplusUse(uint8 kind, uint256 usdcAmount)',
      'function proposeIssuance(uint256 tokenAmount)',
      'function voteIssuance(uint256 tokenAmount)',
      'function executeIssuance()',
      'function withdrawIssuanceVotes(uint256 id)',
      'function issueTarget() view returns (address)', 'function issueName() view returns (string)',
      'function acqSeller() view returns (address)', 'function acqAmount() view returns (uint256)', 'function acqExpiry() view returns (uint256)', 'function acqName() view returns (string)',
      'function moduleCount() view returns (uint256)', 'function modules(uint256) view returns (address)', 'function isModule(address) view returns (bool)', 'function moduleName(address) view returns (string)',
      'function acquisitionCount() view returns (uint256)', 'function acquisitions(uint256) view returns (address seller, uint256 amount, uint256 closedAt, string name)',
      'function proposeModule(address module, string label)', 'function proposeAcquisition(address seller, uint256 usdcAmount, string label)',
      'function cancelProposal()', 'function closeAcquisition()', 'function dropAcquisition()', 'function retireModule(address module)',
      'event Purchased(address indexed investor, uint256 tokens)',
      'event SaleClosed(uint256 sold, uint256 liquidityTokens, uint256 liquidityUSDC)',
      'event CapitalDeployed(address indexed to, uint256 amount, string memo)',
      'event ProceedsReturned(address indexed from, uint256 amount, uint256 newInvestedValue)',
      'event InvestmentsMarked(uint256 oldValue, uint256 newValue, string memo)',
      'event NAVUpdated(uint256 navPerToken, uint256 marketPrice, uint256 timestamp)',
      'event ManagementFeeMinted(uint256 tranche, uint256 tokens)',
      'event BuybackExecuted(address indexed caller, uint256 usdcSpent, uint256 tokensBurned, uint256 priceAfter)',
      'event FeesCollected(uint256 usdc, uint256 tokensBurned)',
      'event TokensIssued(uint256 tokens, uint256 stillApproved)',
      'event IssueOffered(uint256 indexed position, uint256 tokens)',
      'event IssueHarvested(uint256 indexed position, uint256 usdc, uint256 unsoldBurned)',
      'event IssuanceProposed(uint256 indexed id, uint256 tokens, uint256 deadline)',
      'event IssuanceVoted(uint256 indexed id, address indexed voter, uint256 tokens)',
      'event IssuanceApproved(uint256 indexed id, uint256 tokens, uint256 approvedNow)',
      'function pendingGP() view returns (address)',
      'function issuable() view returns (uint256)',
      'function proposeGPKey(address next)',
      'function acceptGPKey()',
      'event GPKeyProposed(address indexed current, address indexed next)',
      'event GPKeyChanged(address indexed oldKey, address indexed newKey)'
    ],
    pool: [
      'function tokenIs0() view returns (bool)',
      'function initialized() view returns (bool)',
      'function price() view returns (uint256)',
      'function holdings() view returns (uint256 usdcAmt, uint256 tokenAmt)',
      'function positionCount() view returns (uint256)',
      'function positionInfo(uint256 pos) view returns (uint256 priceLow, uint256 priceHigh, uint128 liquidity, uint256 usdcAmt, uint256 tokenAmt, address owner, bool isIssue)',
      'function issueSold(uint256 pos) view returns (bool)',
      'function quote(bool buying, uint256 amountIn) returns (uint256 amountOut)',
      'function swap(bool buying, uint256 amountIn, uint256 minOut, uint256 limitPrice, address to) returns (uint256 amountOut, uint256 amountUsed)',
      'function provide(uint256 usdcMax, uint256 tokensMax, uint256 priceLow, uint256 priceHigh) returns (uint256 pos)',
      'function collect(uint256 pos) returns (uint256 usdcOut, uint256 tokensOut)',
      'function remove(uint256 pos, uint128 liquidity) returns (uint256 usdcOut, uint256 tokensOut)',
      'function key() view returns (address currency0, address currency1, uint24 fee, int24 tickSpacing, address hooks)',
      'function poolId() view returns (bytes32)',
      'function manager() view returns (address)',
      'function currentTick() view returns (int24)',
      'event Swapped(address indexed trader, address indexed to, bool buying, uint256 amountIn, uint256 amountOut)',
      'event Provided(uint256 indexed pos, address indexed owner, int24 tickLower, int24 tickUpper, uint128 liquidity, uint256 usdcIn, uint256 tokensIn)',
      'event Removed(uint256 indexed pos, address indexed owner, uint128 liquidity, uint256 usdcOut, uint256 tokensOut)',
      'event Collected(uint256 indexed pos, address indexed owner, uint256 usdcOut, uint256 tokensOut)',
      'event Seeded(uint256 indexed pos, int24 tickLower, int24 tickUpper, uint128 liquidity, uint256 usdcIn, uint256 tokensIn)',
      'event Issued(uint256 indexed pos, int24 tickLower, int24 tickUpper, uint128 liquidity, uint256 tokens)',
      'event Harvested(uint256 indexed pos, uint256 usdcToVault, uint256 tokensBack)',
      'event BoughtBack(uint256 usdcIn, uint256 tokensOut)'
    ].concat(POOL_ERRORS),
    vesting: [
      'function trancheCount() view returns (uint256)',
      'function claimable() view returns (uint256)',
      'function unvested() view returns (uint256)',
      'function claim() returns (uint256)',
      'event Claimed(address indexed gp, uint256 amount)'
    ],
    erc20: [
      'function symbol() view returns (string)',
      'function totalSupply() view returns (uint256)',
      'function balanceOf(address) view returns (uint256)',
      'function allowance(address owner, address spender) view returns (uint256)',
      'function approve(address spender, uint256 value) returns (bool)',
      'function mint(address to, uint256 amount)',
      'function faucet()',
      'function transfer(address to, uint256 value) returns (bool)'
    ]
  }
  ABI.account = [
    'function sessions(address) view returns (uint64 expiry, uint16 maxPremiumBps, uint16 maxDiscountBps, uint128 volumeCap, uint128 volumeUsed)',
    'function startSession(address key, uint64 expiry, uint128 volumeCap, uint16 maxPremiumBps, uint16 maxDiscountBps) payable',
    'function endSession(address key)',
    'function buyInPool(uint256 fundIndex, uint256 usdcIn, uint256 minTokenOut, uint256 limitPrice) returns (uint256 tokenOut, uint256 spent)',
    'function sellInPool(uint256 fundIndex, uint256 tokenIn, uint256 minUSDCOut, uint256 limitPrice) returns (uint256 usdcOut, uint256 sold)',
    'function buyPrimary(uint256 fundIndex, uint256 tokenAmount)',
    'function withdrawToOwner(address token, uint256 amount)',
    'function owner() view returns (address)',
    'function executeSigned((uint8 kind,uint256 fundIndex,uint256 amount,uint256 minOut,uint256 limitPrice,uint256 nonce,uint64 deadline) o, bytes sig) returns (uint256, uint256)',
    'event SessionStarted(address indexed key, uint64 expiry, uint128 volumeCap, uint16 maxPremiumBps, uint16 maxDiscountBps)',
    'event SessionEnded(address indexed key, address by)'
  ].concat(POOL_ERRORS)
  ABI.vault = [
    'function info() view returns (string name, string description, address leader, bool closed, uint256 totalShares, uint256 value, uint256 sharePrice, uint256 issuePrice, uint256 cash, uint256 leaderShares, uint256 lock)',
    'function positions() view returns (uint256[] index, uint256[] tokens, uint256[] prices)',
    'function position(address who) view returns (uint256 shares, uint256 worth, uint256 paidIn, uint256 unlock)',
    'function deposit(uint256 usdcAmount, uint256 minShares) returns (uint256)',
    'function redeem(uint256 shareAmount, uint256 minUsdcOut) returns (uint256)',
    'function setAgent(address agent, bool allowed)',
    'function agents(address) view returns (bool)',
    'function cashTotal() view returns (uint256)',
    'function tokensTotal(uint256 fundIndex) view returns (uint256)',
    'function buy(uint256 fundIndex, uint256 usdcIn, uint256 minTokenOut, uint256 limitPrice) returns (uint256, uint256)',
    'function sell(uint256 fundIndex, uint256 tokenIn, uint256 minUSDCOut, uint256 limitPrice) returns (uint256, uint256)',
    'function addLiquidity(uint256 fundIndex, uint256 pool, uint256 usdcMax, uint256 tokensMax, uint256 priceLow, uint256 priceHigh) returns (uint256 pos)',
    'function addLiquidity(uint256 fundIndex, uint256 usdcMax, uint256 tokensMax, uint256 priceLow, uint256 priceHigh) returns (uint256 pos)',
    'function removeLiquidity(uint256 rangeIndex, uint128 liquidity)',
    'function collectFees()',
    'function liquidityRanges() view returns (uint256[] fundIndex, uint256[] pos, uint256[] low, uint256[] high, uint256[] liq, uint256[] usdcAmt, uint256[] tokenAmt)',
    'function close()',
    'function config() view returns ((uint16 profitShareBps, uint16 leaderMinBps, uint32 lockSeconds, uint16 maxPremiumBps, uint16 maxDiscountBps, uint8 maxRanges, uint64 fundMask, uint256 depositCap, uint256 minDeposit, bool allowlist, address hooks, uint8 poolPolicy))',
    'function hookFlags() view returns (uint16)',
    'function posm() view returns (address)',
    'function increaseLiquidity(uint256 rangeIndex, uint256 usdcMax, uint256 tokensMax)',
    'event RangeIncreased(uint256 indexed fundIndex, uint256 pos, uint256 usdc, uint256 tokens)',
    'function allowed(address) view returns (bool)',
    'function setAllowed(address[] who, bool ok)',
    'event AllowedSet(address indexed who, bool allowed)',
    'event Deposited(address indexed who, uint256 usdc, uint256 shares)',
    'event Redeemed(address indexed who, uint256 shares, uint256 feeShares, uint256 usdc)',
    'event Traded(uint256 indexed fundIndex, bool buy, uint256 tokens, uint256 usdc)',
    'event Closed()',
    'event RangeAdded(uint256 indexed fundIndex, uint256 pos, uint256 priceLow, uint256 priceHigh, uint256 usdc, uint256 tokens)',
    'event RangeRemoved(uint256 indexed fundIndex, uint256 pos, uint256 usdc, uint256 tokens)',
    'event FeesCollected(uint256 indexed fundIndex, uint256 pos, uint256 usdc, uint256 tokens)',
    'event AgentSet(address indexed agent, bool allowed)'
  ].concat(POOL_ERRORS)
  ABI.reports = [
    'function count(address fund) view returns (uint256)',
    'function report(address fund, uint256 index) view returns (tuple(string period, string uri, bytes32 contentHash, uint256 reportedValue, uint256 investedValue, uint64 publishedAt, address publisher))',
    'function publish(address fund, string period, string uri, bytes32 contentHash, uint256 reportedValue) returns (uint256)'
  ]
  ABI.vaults = [
    'function count() view returns (uint256)',
    'function vaults(uint256) view returns (address)',
    'function create(string name, string description, uint256 usdcAmount) returns (address)',
    'function createWithConfig(string name, string description, uint256 usdcAmount, (uint16 profitShareBps, uint16 leaderMinBps, uint32 lockSeconds, uint16 maxPremiumBps, uint16 maxDiscountBps, uint8 maxRanges, uint64 fundMask, uint256 depositCap, uint256 minDeposit, bool allowlist, address hooks, uint8 poolPolicy) c) returns (address)',
    'function defaultConfig() view returns ((uint16 profitShareBps, uint16 leaderMinBps, uint32 lockSeconds, uint16 maxPremiumBps, uint16 maxDiscountBps, uint8 maxRanges, uint64 fundMask, uint256 depositCap, uint256 minDeposit, bool allowlist, address hooks, uint8 poolPolicy))',
    'function LOCK() view returns (uint256)'
  ]
  ABI.hook = ['function getHookPermissions() view returns (uint16)']
  // Vaults of the first configurable factory: terms without a pool policy, liquidity only in the fund's pool.
  ABI.vcfgOld = ['function config() view returns ((uint16 profitShareBps, uint16 leaderMinBps, uint32 lockSeconds, uint16 maxPremiumBps, uint16 maxDiscountBps, uint8 maxRanges, uint64 fundMask, uint256 depositCap, uint256 minDeposit, bool allowlist, address hooks))']
  // Uniswap's v4 periphery: the PositionManager that holds vault positions as NFTs, and StateView for reading them.
  ABI.posm = ['function getPoolAndPositionInfo(uint256 tokenId) view returns ((address currency0, address currency1, uint24 fee, int24 tickSpacing, address hooks) poolKey, uint256 info)', 'function ownerOf(uint256) view returns (address)',
    'function initializePool((address currency0, address currency1, uint24 fee, int24 tickSpacing, address hooks) key, uint160 sqrtPriceX96) payable returns (int24)']
  ABI.stateView = ['function getPositionInfo(bytes32 poolId, address owner, int24 tickLower, int24 tickUpper, bytes32 salt) view returns (uint128 liquidity, uint256 feeGrowthInside0LastX128, uint256 feeGrowthInside1LastX128)',
    'function getFeeGrowthInside(bytes32 poolId, int24 tickLower, int24 tickUpper) view returns (uint256 feeGrowthInside0X128, uint256 feeGrowthInside1X128)',
    'function getSlot0(bytes32 poolId) view returns (uint160 sqrtPriceX96, int24 tick, uint24 protocolFee, uint24 lpFee)',
    'function getLiquidity(bytes32 poolId) view returns (uint128)']
  ABI.accounts = [
    'function accountOf(address) view returns (address)',
    'function create(address key, uint64 expiry, uint128 volumeCap, uint16 maxPremiumBps, uint16 maxDiscountBps) payable returns (address)',
    'function nonces(address) view returns (uint256)',
    'event KeyApproved(address indexed owner, address indexed account, address indexed key, bytes32 label, uint64 expiry)'
  ]
  const IFACE = { fund: new E.Interface(ABI.fund), pool: new E.Interface(ABI.pool), vesting: new E.Interface(ABI.vesting), vault: new E.Interface(ABI.vault) }

  const state = {
    rpcIndex: 0, provider: null,
    funds: [], selected: 0, govOnly: (() => { try { return localStorage.getItem('perma.govOnly') !== '0' } catch (e) { return true } })(), detail: null, me: null, sym: {}, vaults: [], vsel: 0, vview: 'list', vfilter: 'all', vmode: 'deposit', vswap: 'buy', vformsKey: '', vslip: 0.5, vrm: null, vrmPct: 100, vprefill: null, pmeta: {}, vlog: {},
    tab: 'trade', sub: 'overview', range: 'All', pane: 'book', ttab: 'balances', side: 'buy', otype: 'market', fsel: false, ff: 'all', fq: '',
    year: 0, voting: 0,
    block: 0, chainTime: 0, fetchedAt: 0,
    scan: {}, live: {}, fee: {},
    account: null, signer: null, walletChainOk: false,
    busy: false, refreshing: false, pending: false, netOk: false, startedAt: 0, gen: 0, shown: -1, actionsKey: ''
  }

  // ---------- formatting ----------
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
  const num = (x) => Number(E.formatUnits(x, D))
  const amt = (x) => {
    const n = num(x)
    return n.toLocaleString('en-US', { maximumFractionDigits: Math.abs(n) >= 1000 || n === 0 ? 0 : 2 })
  }
  const usd = (x) => '$' + num(x).toFixed(4)
  const pct = (bps) => (Number(bps) / 100).toFixed(2) + '%'
  const short = (a) => a.slice(0, 6) + '…' + a.slice(-4)
  const link = (a) => '<a class="mono" target="_blank" rel="noopener" href="' + esc(CFG.explorer) + '/address/' + esc(a) + '">' + esc(short(a)) + '</a>'
  const dur = (s) => {
    s = Math.max(0, Math.ceil(s))
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60
    return (h ? h + 'h ' : '') + (h || m ? m + 'm ' : '') + r + 's'
  }
  const clock = (t, withDate) => {
    const d = new Date(t * 1000)
    const hm = d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
    return withDate ? d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short' }) + ' ' + hm : hm
  }
  const now = () => (state.chainTime ? state.chainTime + (Date.now() - state.fetchedAt) / 1000 : Date.now() / 1000)

  // ---------- read provider with failover ----------
  // Public endpoints can stall or rate-limit. Each request gets a hard timeout and few
  // retries, and a whole read that takes too long moves on to the next endpoint.
  const READ_TIMEOUT_MS = 12000
  const makeProvider = (i) => {
    const req = new E.FetchRequest(CFG.rpcUrls[i])
    req.timeout = 9000
    req.setThrottleParams({ maxAttempts: 2, slotInterval: 400 })
    return new E.JsonRpcProvider(req, CFG.chainId, { staticNetwork: true, batchMaxCount: CFG.batch || 10 })
  }
  const withTimeout = (promise, ms) => new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('The endpoint did not answer in time.')), ms)
    promise.then((x) => { clearTimeout(timer); resolve(x) }, (e) => { clearTimeout(timer); reject(e) })
  })
  // The wallet's provider checks for receipts only every 4 s. Asking our own endpoints
  // every 0.5 s as well saves up to 4 s per step; on a fast chain that is most of the wait.
  async function confirmFast(tx) {
    const slow = tx.wait(); slow.catch(() => {})
    let done = false
    const t0 = Date.now()
    let pushed = 0
    const fast = (async () => {
      while (!done) {
        await new Promise((r) => setTimeout(r, CFG.receiptMs || 500))
        let rc = null
        try { rc = await read((p) => p.getTransactionReceipt(tx.hash)) } catch (e) { rc = null }
        if (rc) { if (rc.status === 0) throw new Error('The transaction was reverted on-chain.'); return rc }
        // A wallet's own node can sit on a signed transaction without passing it on (MetaMask's does when the
        // account has many pending ones). After a few seconds without a trace on our endpoints, the same signed
        // transaction is sent to them directly: same hash, nothing new to sign.
        if (Date.now() - t0 > 6000 * (pushed + 1) && pushed < 3) {
          pushed++
          try {
            const known = await read((p) => p.getTransaction(tx.hash))
            if (!known && tx.signature) {
              const raw = E.Transaction.from({ type: tx.type, chainId: tx.chainId, nonce: tx.nonce, gasLimit: tx.gasLimit, gasPrice: tx.type === 2 ? null : tx.gasPrice, maxFeePerGas: tx.maxFeePerGas, maxPriorityFeePerGas: tx.maxPriorityFeePerGas, to: tx.to, value: tx.value, data: tx.data, accessList: tx.accessList || [], signature: tx.signature }).serialized
              if (E.keccak256(raw) === tx.hash) { await read((p) => p.broadcastTransaction(raw)); log('  the wallet\'s node had not passed it on; sent the signed transaction to the network directly.') }
            }
          } catch (e) { /* the wallet may still get it through */ }
        }
      }
    })()
    fast.catch(() => {})
    try { return await Promise.race([slow, fast]) } finally { done = true }
  }

  async function read(fn) {
    let lastErr
    for (let k = 0; k < CFG.rpcUrls.length; k++) {
      try {
        if (!state.provider) state.provider = makeProvider(state.rpcIndex)
        return await withTimeout(fn(state.provider), READ_TIMEOUT_MS)
      } catch (e) {
        lastErr = e
        state.rpcIndex = (state.rpcIndex + 1) % CFG.rpcUrls.length
        state.provider = null
      }
    }
    throw lastErr
  }


  // ---------- net assets over time ----------
  // Read from the chain at past blocks (needs an endpoint that keeps old state: the code asks each RPC in turn and
  // keeps the first that answers for the oldest block). One JSON-RPC batch per endpoint: netAssets, vaultCash,
  // investedValue, outstandingSupply and the block's time, at ~60 blocks between launch and now.
  const NAH = {}
  const rpcBatch = async (url, calls) => {
    const body = calls.map((c, i) => ({ jsonrpc: '2.0', id: i, method: c[0], params: c[1] }))
    const r = await withTimeout(fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }), 15000)
    const j = await r.json()
    if (!Array.isArray(j)) throw new Error((j && j.error && j.error.message) || 'no batch support')
    const out = []; j.forEach((x) => { out[x.id] = x }); return out
  }
  // Free endpoints limit bursts (the Tenderly gateway refuses after ~10 quick requests), so: one eth_call per point
  // through Multicall3 (the four values and the block time together), about 8 a second, a pause and retry on
  // "rate limit". Where Multicall3 is missing (the local chain) the values come in one JSON-RPC batch instead.
  const MC3 = '0xcA11bde05977b3631167028862bE2a173976CA11'
  const naSleep = (ms) => new Promise((r) => setTimeout(r, ms))
  async function rpcOne(url, method, params, tries) {
    for (let k = 0; k <= (tries || 4); k++) {
      const r = await withTimeout(fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) }), 12000)
      const j = await r.json().catch(() => null)
      const limited = r.status === 429 || (j && j.error && /rate|limit|too many/i.test(j.error.message || ''))
      if (limited && k < (tries || 4)) { await naSleep(900 * (k + 1)); continue }
      if (!j || j.error) throw new Error((j && j.error && j.error.message) || 'HTTP ' + r.status)
      return j.result
    }
  }
  // A value read at a past block never changes, so every point is kept in the browser and read once. The sample
  // blocks sit on a grid (multiples of a power of two) so the next visit asks for the same blocks and finds them.
  const NAP_KEY = (fund) => 'perma.nap.' + CFG.chainId + '.' + fund.toLowerCase()
  const napLoad = (fund) => { try { return JSON.parse(localStorage.getItem(NAP_KEY(fund)) || '{}') || {} } catch (e) { return {} } }
  const napSave = (fund, m) => { try { const ks = Object.keys(m).map(Number).sort((a, b) => b - a); const o = {}; ks.slice(0, 400).forEach((k) => { o[k] = m[k] }); localStorage.setItem(NAP_KEY(fund), JSON.stringify(o)) } catch (e) { } }
  const naGrid = (from, to, n) => {
    const step = Math.max(1, (to - from) / Math.max(1, n - 1)), q = Math.max(1, 2 ** Math.floor(Math.log2(step / 2)))
    const bs = Array.from({ length: n - 1 }, (_, i) => Math.ceil((from + step * i) / q) * q).filter((b) => b >= from && b < to)
    return [...new Set(bs.concat([to]))]
  }
  async function naHistory(fund, from, to, n, onProgress) {
    const key = fund + '|' + from + '|' + to + '|' + n
    if (NAH[key] && Date.now() - NAH[key].at < 120000) return NAH[key].v
    const F = new E.Interface(['function netAssets() view returns (uint256)', 'function vaultCash() view returns (uint256)', 'function investedValue() view returns (uint256)', 'function outstandingSupply() view returns (uint256)', 'function navPerToken() view returns (uint256)', 'function marketPrice() view returns (uint256)'])
    const M = new E.Interface(['function aggregate3((address target, bool allowFailure, bytes callData)[] calls) view returns ((bool success, bytes returnData)[])', 'function getCurrentBlockTimestamp() view returns (uint256)'])
    const fns = ['netAssets', 'vaultCash', 'investedValue', 'outstandingSupply', 'navPerToken', 'marketPrice'], NF = fns.length
    const blocks = naGrid(from, to, n), known = napLoad(fund), head = to
    const point = (b, v, t) => ({ b, t, na: v[0], cash: v[1], inv: v[2], pol: Math.max(0, v[0] - v[1] - v[2]), sup: v[3], nav: v[4], px: v[5] })
    const val = (ok, hex) => (ok && hex && hex !== '0x' ? Number(BigInt(hex)) / 1e6 : null)
    let lastErr = null
    for (const url of CFG.rpcUrls) {
      try {
        const mc = (await rpcOne(url, 'eth_getCode', [MC3, 'latest'], 2)) || '0x'
        const pts = []
        if (mc.length > 2) {
          const data = M.encodeFunctionData('aggregate3', [fns.map((f) => ({ target: fund, allowFailure: true, callData: F.encodeFunctionData(f, []) })).concat([{ target: MC3, allowFailure: true, callData: M.encodeFunctionData('getCurrentBlockTimestamp', []) }])])
          // points read before come from the browser; the newest from the head. The oldest missing point goes
          // first, alone: an endpoint without old state fails there at once and the next one is tried.
          const got = {}, miss = []
          blocks.forEach((b) => { if (b !== head && known[b]) got[b] = known[b]; else miss.push(b) })
          let done = blocks.length - miss.length
          const one = async (b, first) => {
            let res
            try { res = await rpcOne(url, 'eth_call', [{ to: MC3, data }, '0x' + b.toString(16)]) } catch (e) { if (first || /historical|archive|missing trie|state/i.test(e.message)) throw e; return }
            const out = M.decodeFunctionResult('aggregate3', res)[0]
            if (out.slice(0, 4).every((x) => x[0] && x[1] !== '0x')) got[b] = [out.slice(0, NF).map((x) => val(x[0], x[1])), Number(BigInt(out[NF][1]))]
            done++; if (onProgress) onProgress(done, blocks.length)
          }
          if (miss.length) await one(miss[0], !Object.keys(got).length)
          // the rest three at a time: fast, and under the free endpoint's burst limit
          for (let i = 1; i < miss.length; i += 3) { await Promise.all(miss.slice(i, i + 3).map((b) => one(b, false))); if (i + 3 < miss.length) await naSleep(150) }
          blocks.forEach((b) => { if (got[b]) { pts.push(point(b, got[b][0], got[b][1])); if (b !== head) known[b] = got[b] } })
          napSave(fund, known)
        } else {
          const data = fns.map((x) => F.encodeFunctionData(x, []))
          const calls = blocks.flatMap((b) => { const tag = '0x' + b.toString(16); return data.map((d) => ['eth_call', [{ to: fund, data: d }, tag]]).concat([['eth_getBlockByNumber', [tag, false]]]) })
          const res = []
          for (let i = 0; i < calls.length; i += 100) res.push(...await rpcBatch(url, calls.slice(i, i + 100)))
          if (res[0] && res[0].error) throw new Error(res[0].error.message || 'no old state')
          const per = fns.length + 1
          blocks.forEach((b, k) => {
            const r = res.slice(k * per, k * per + per); if (r.slice(0, 4).concat([r[NF]]).some((x) => !x || x.error || !x.result || x.result === '0x')) return
            pts.push(point(b, r.slice(0, NF).map((x) => val(!x.error, x.result)), Number(BigInt(r[NF].result.timestamp))))
          })
        }
        if (pts.length < 2) throw new Error('too few points')
        NAH[key] = { at: Date.now(), v: { pts, url } }
        return NAH[key].v
      } catch (e) { lastErr = e }
    }
    throw lastErr || new Error('no endpoint')
  }
  const NA_EV = { CapitalDeployed: ['Capital deployed', 'd'], ProceedsReturned: ['Proceeds returned', 'p'], InvestmentsMarked: ['Revaluation', 'm'], IssueHarvested: ['New tokens sold', 'i'] }
  async function openNA(range, metric) {
    const f = cur(), d = state.detail; if (!f || !d) return
    state.naRange = range || state.naRange || 'all'
    if (metric) state.naMetric = metric
    const NAVM = state.naMetric === 'nav'
    let box = $('namodal')
    if (!box) { box = document.createElement('div'); box.id = 'namodal'; box.className = 'namodal'; box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true'); box.setAttribute('aria-label', 'Net assets over time'); document.body.appendChild(box) }
    const sc = state.scan[state.selected], evs = (sc && sc.events) || []
    const launch = evs.length ? Math.max(0, evs[0].block - 1) : (CFG.deployBlock || 0), head = state.block
    const now = state.chainTime, ts0 = (sc && sc.ts && evs.length && sc.ts[evs[0].block]) || null
    const rate = ts0 && now > ts0 ? (head - launch) / (now - ts0) : null
    const back = { all: null, '30d': 30 * 86400, '7d': 7 * 86400 }[state.naRange]
    const from = back && rate ? Math.max(launch, Math.round(head - back * rate)) : launch
    const head0 = '<div class="na-in"><div class="na-h"><div><span class="na-k">' + esc(f.symbol) + (NAVM ? ' · NAV per token' : ' · net assets') + '</span><h3>' + (NAVM ? usd(d.navPerToken) + ' <small>per token</small>' : amt(d.netAssets) + ' <small>mUSDC</small>') + '</h3><p id="na-sub">reading the chain…</p></div>' +
      '<div class="seg na-r">' + [['na', 'Net assets'], ['nav', 'NAV per token']].map(([k, l]) => '<button data-nametric="' + k + '" aria-pressed="' + ((NAVM ? 'nav' : 'na') === k) + '">' + l + '</button>').join('') + '</div>' +
      '<div class="seg na-r">' + [['all', 'Since launch'], ['30d', '30 days'], ['7d', '7 days']].map(([k, l]) => '<button data-narange="' + k + '" aria-pressed="' + (state.naRange === k) + '">' + l + '</button>').join('') + '</div>' +
      '<button class="na-x" data-naclose="1" aria-label="Close">✕</button></div>'
    box.innerHTML = '<div class="na-bg" data-naclose="1"></div>' + head0 + '<div class="na-body"><div class="na-load">Reading net assets at past blocks…</div></div></div>'
    document.body.classList.add('na-open')
    let H
    try { H = await naHistory(f.fund, from, head, 40, (k, nn) => { const el = $('na-sub'), ld = document.querySelector('#namodal .na-load'); if (el) el.textContent = 'reading the chain… ' + k + ' of ' + nn + ' points'; if (ld) ld.innerHTML = 'Reading net assets at past blocks… <b>' + k + ' / ' + nn + '</b><span class="na-bar"><i style="width:' + Math.round(k / nn * 100) + '%"></i></span>' }) } catch (e) { H = null }
    if (!$('namodal')) return
    const body = box.querySelector('.na-body'), sub = $('na-sub')
    if (!H) {
      // fallback: NAV per token from the fund's own NAVUpdated events (they carry their time)
      const nv = evs.filter((e) => e.name === 'NAVUpdated' && e.block >= from).map((e) => ({ t: Number(e.args[2]), nav: Number(e.args[0]) / 1e6 }))
      sub.textContent = 'No endpoint here keeps old state, so net assets cannot be read back in time.' + (nv.length > 1 ? ' Shown instead: NAV per token from the fund\'s events.' : '')
      body.innerHTML = nv.length > 1 ? naSvg(nv.map((p) => ({ t: p.t, na: p.nav, cash: 0, inv: 0, pol: 0, sup: 1 })), [], true) : '<p class="note">No history available.</p>'
      return
    }
    if (NAVM) { naNavView(box, body, sub, H, evs); return }
    const P = H.pts, a = P[0], z = P[P.length - 1], ch = a.na ? z.na / a.na - 1 : null
    sub.innerHTML = (ch != null ? '<b class="' + (ch >= 0 ? 'up' : 'dn') + '">' + (ch >= 0 ? '+' : '−') + Math.abs(ch * 100).toFixed(1) + ' %</b> from ' + f0(a.na) + ' on ' : 'since launch on ') + esc(clock(a.t, true)) + ' · ' + P.length + ' points read from the chain'
    const marks = evs.filter((e) => NA_EV[e.name] && e.block >= a.b && e.block <= z.b).map((e) => {
      let k = 1; while (k < P.length - 1 && P[k].b < e.block) k++
      const p0 = P[k - 1], p1 = P[k], t = p0.t + (p1.t - p0.t) * (e.block - p0.b) / ((p1.b - p0.b) || 1)
      const amt0 = e.name === 'InvestmentsMarked' ? Number(e.args[1]) / 1e6 : e.name === 'CapitalDeployed' ? Number(e.args[1]) / 1e6 : e.name === 'ProceedsReturned' ? Number(e.args[1]) / 1e6 : e.name === 'IssueHarvested' ? Number(e.args[1]) / 1e6 : null
      return { t, kind: NA_EV[e.name][1], label: NA_EV[e.name][0], amt: amt0 }
    })
    body.innerHTML = naSvg(P, marks, false) +
      '<p class="note">Net assets = vault cash + the fund\'s cash in its pool positions + investments at the GP\'s valuation, each read from the contract at that block. Read from ' + esc(H.url.replace(/^https?:\/\//, '').split('/')[0]) + '.</p>'
    box._pts = P; box._nav = false; naHideCls(box)
  }
  // Stacked areas (investments, pool cash, vault cash), the net assets line, NAV per token on its own axis, event marks.
  const NAHIDE = new Set(['mk'])
  const naHideCls = (box) => { ['inv', 'pol', 'cash', 'px', 'mk'].forEach((k) => box.classList.toggle('hide-' + k, NAHIDE.has(k))) }
  function naSvg(P, marks, navOnly) {
    const W = 920, H = 320, L0 = 70, R0 = 20, T = 14, B = 34
    const t0 = P[0].t, t1 = P[P.length - 1].t || t0 + 1, x = (t) => L0 + (W - L0 - R0) * (t - t0) / ((t1 - t0) || 1)
    const vmax = Math.max(...P.map((p) => p.na)), vmin = Math.min(...P.map((p) => p.na)), lo = navOnly ? vmin - (vmax - vmin || vmax * 0.02) * 0.5 : 0, mx = navOnly ? vmax + (vmax - vmin || vmax * 0.02) * 0.5 : Math.max(vmax, 1) * 1.08, y = (v) => T + (H - T - B) * (1 - (v - lo) / ((mx - lo) || 1))
    const area = (lo, hi, cls) => '<path class="' + cls + '" d="M' + P.map((p) => x(p.t).toFixed(1) + ',' + y(hi(p)).toFixed(1)).join(' L') + ' L' + P.slice().reverse().map((p) => x(p.t).toFixed(1) + ',' + y(lo(p)).toFixed(1)).join(' L') + 'Z"/>'
    let s = '<div class="na-chart"><svg id="na-svg" viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="none">'
    for (let k = 0; k <= 4; k++) { const v = lo + (mx - lo) * k / 4; s += '<line x1="' + L0 + '" x2="' + (W - R0) + '" y1="' + y(v).toFixed(1) + '" y2="' + y(v).toFixed(1) + '" class="g"/><text x="' + (L0 - 8) + '" y="' + (y(v) + 4).toFixed(1) + '" text-anchor="end" class="ax">' + (navOnly ? '$' + v.toFixed(3) : fM(v)) + '</text>' }
    const days = (t1 - t0) / 86400
    for (let k = 0; k <= 4; k++) { const t = t0 + (t1 - t0) * k / 4; const dt = new Date(t * 1000); s += '<text x="' + x(t).toFixed(1) + '" y="' + (H - 10) + '" text-anchor="middle" class="ax">' + (days > 2 ? dt.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : dt.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })) + '</text>' }
    if (!navOnly) {
      s += area((p) => 0, (p) => p.inv, 'a-inv') + area((p) => p.inv, (p) => p.inv + p.pol, 'a-pol') + area((p) => p.inv + p.pol, (p) => p.na, 'a-cash')
      for (const m of marks) s += '<line x1="' + x(m.t).toFixed(1) + '" x2="' + x(m.t).toFixed(1) + '" y1="' + T + '" y2="' + (H - B) + '" class="mk ' + m.kind + '"/>'
    }
    s += '<polyline class="na" points="' + P.map((p) => x(p.t).toFixed(1) + ',' + y(p.na).toFixed(1)).join(' ') + '"/><line id="na-cur" class="cur" x1="0" x2="0" y1="' + T + '" y2="' + (H - B) + '" visibility="hidden"/><rect class="hit" x="' + L0 + '" y="' + T + '" width="' + (W - L0 - R0) + '" height="' + (H - T - B) + '"/></svg><div class="na-tip" id="na-tip" hidden></div></div>'
    // legend entries switch their layer on and off (kept for the session; events start off)
    const tg = (k, ic, lab) => '<button type="button" data-natog="' + k + '" aria-pressed="' + !NAHIDE.has(k) + '"><i class="' + ic + '"></i>' + lab + '</button>'
    s += '<div class="na-leg">' + (navOnly ? '<span><i class="na"></i>NAV per token</span>' : '<span><i class="na"></i>Net assets</span>' + tg('inv', 'a-inv', 'Investments (GP valuation)') + tg('pol', 'a-pol', 'Cash in the pool') + tg('cash', 'a-cash', 'Vault cash') +
      (marks.length ? tg('mk', 'mk', 'Events') : '')) + '</div>'
    return s
  }
  // NAV per token as its own chart: NAV per token (net assets ÷ tokens outstanding, from the contract) as the main
  // line, the pool's market price beside it, both on one dollar axis; the same event switch as the net assets chart
  function naNavView(box, body, sub, H, evs) {
    const P = H.pts.map((p) => Object.assign({}, p, { nav: p.nav > 0 ? p.nav : (p.sup > 0 ? p.na / p.sup : 0) })).filter((p) => p.nav > 0)
    if (P.length < 2) { body.innerHTML = '<p class="note">Not enough points with tokens outstanding yet.</p>'; return }
    const a = P[0], z = P[P.length - 1], ch = z.nav / a.nav - 1
    sub.innerHTML = '<b class="' + (ch >= 0 ? 'up' : 'dn') + '">' + (ch >= 0 ? '+' : '−') + Math.abs(ch * 100).toFixed(2) + ' %</b> from $' + a.nav.toFixed(4) + ' on ' + esc(clock(a.t, true)) + ' · ' + P.length + ' points read from the chain'
    const marks = evs.filter((e) => NA_EV[e.name] && e.block >= a.b && e.block <= z.b).map((e) => {
      let k = 1; while (k < P.length - 1 && P[k].b < e.block) k++
      const p0 = P[k - 1], p1 = P[k]; return { t: p0.t + (p1.t - p0.t) * (e.block - p0.b) / ((p1.b - p0.b) || 1), kind: NA_EV[e.name][1] }
    })
    const W = 920, Hh = 320, L0 = 70, R0 = 20, T = 14, B = 34
    const t0 = a.t, t1 = z.t || t0 + 1, x = (t) => L0 + (W - L0 - R0) * (t - t0) / ((t1 - t0) || 1)
    const vals = P.map((p) => p.nav).concat(P.map((p) => p.px).filter((v) => v > 0)), lo0 = Math.min(...vals), hi0 = Math.max(...vals), pad = Math.max((hi0 - lo0) * 0.12, hi0 * 0.002)
    const lo = lo0 - pad, hi = hi0 + pad, y = (v) => T + (Hh - T - B) * (1 - (v - lo) / ((hi - lo) || 1))
    let s = '<div class="na-chart"><svg id="na-svg" viewBox="0 0 ' + W + ' ' + Hh + '" preserveAspectRatio="none">'
    for (let k = 0; k <= 4; k++) { const v = lo + (hi - lo) * k / 4; s += '<line x1="' + L0 + '" x2="' + (W - R0) + '" y1="' + y(v).toFixed(1) + '" y2="' + y(v).toFixed(1) + '" class="g"/><text x="' + (L0 - 8) + '" y="' + (y(v) + 4).toFixed(1) + '" text-anchor="end" class="ax">$' + v.toFixed(4) + '</text>' }
    const days = (t1 - t0) / 86400
    for (let k = 0; k <= 4; k++) { const t = t0 + (t1 - t0) * k / 4, dt = new Date(t * 1000); s += '<text x="' + x(t).toFixed(1) + '" y="' + (Hh - 10) + '" text-anchor="middle" class="ax">' + (days > 2 ? dt.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : dt.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })) + '</text>' }
    // the step line: NAV changes at events, so it is held flat between the points read
    const step = (key) => P.filter((p) => p[key] > 0).map((p, i, A) => (i ? 'L' + x(p.t).toFixed(1) + ',' + y(A[i - 1][key]).toFixed(1) + ' L' : 'M') + x(p.t).toFixed(1) + ',' + y(p[key]).toFixed(1)).join(' ')
    s += '<path class="nv-area" d="' + step('nav') + ' L' + x(z.t).toFixed(1) + ',' + (Hh - B) + ' L' + x(a.t).toFixed(1) + ',' + (Hh - B) + 'Z"/>'
    for (const m of marks) s += '<line x1="' + x(m.t).toFixed(1) + '" x2="' + x(m.t).toFixed(1) + '" y1="' + T + '" y2="' + (Hh - B) + '" class="mk ' + m.kind + '"/>'
    s += '<path class="px" d="' + step('px') + '"/><path class="na" d="' + step('nav') + '"/>'
    s += '<line id="na-cur" class="cur" x1="0" x2="0" y1="' + T + '" y2="' + (Hh - B) + '" visibility="hidden"/><rect class="hit" x="' + L0 + '" y="' + T + '" width="' + (W - L0 - R0) + '" height="' + (Hh - T - B) + '"/></svg><div class="na-tip" id="na-tip" hidden></div></div>'
    const tg = (k, ic, lab) => '<button type="button" data-natog="' + k + '" aria-pressed="' + !NAHIDE.has(k) + '"><i class="' + ic + '"></i>' + lab + '</button>'
    s += '<div class="na-leg"><span><i class="na"></i>NAV per token</span>' + tg('px', 'px', 'Market price') + (marks.length ? tg('mk', 'mk', 'Events') : '') + '</div>'
    body.innerHTML = s + '<p class="note">NAV per token = net assets ÷ tokens outstanding, read from the contract at each block; market price = the pool\'s price at that block. Read from ' + esc(H.url.replace(/^https?:\/\//, '').split('/')[0]) + '.</p>'
    box._pts = P; box._nav = true; naHideCls(box)
  }
  function naHover(ev) {
    const box = $('namodal'), svg = $('na-svg'); if (!box || !svg || !box._pts) return
    const P = box._pts, r = svg.getBoundingClientRect(), W = 920, L0 = 70, R0 = 20
    const xv = (ev.clientX - r.left) / r.width * W, t0 = P[0].t, t1 = P[P.length - 1].t, t = t0 + (t1 - t0) * (xv - L0) / (W - L0 - R0)
    let k = 0; P.forEach((p, i) => { if (Math.abs(p.t - t) < Math.abs(P[k].t - t)) k = i }); const p = P[k]
    const cx = L0 + (W - L0 - R0) * (p.t - t0) / ((t1 - t0) || 1), cur = $('na-cur'); cur.setAttribute('x1', cx); cur.setAttribute('x2', cx); cur.setAttribute('visibility', 'visible')
    const tip = $('na-tip'); tip.hidden = false
    const nv0 = p.nav > 0 ? p.nav : (p.sup > 0 ? p.na / p.sup : null)
    if (box._nav) tip.innerHTML = '<b>' + esc(clock(p.t, true)) + ' · block ' + p.b.toLocaleString('en-US') + '</b><div><span>NAV per token</span><em>' + (nv0 ? '$' + nv0.toFixed(4) : '–') + '</em></div><div><span>Market price</span><em>' + (p.px > 0 ? '$' + p.px.toFixed(4) : '–') + '</em></div>' +
      (nv0 && p.px > 0 ? '<div><span>Price vs NAV</span><em class="' + (p.px >= nv0 ? 'up' : 'dn') + '">' + (p.px >= nv0 ? '+' : '−') + Math.abs((p.px / nv0 - 1) * 100).toFixed(2) + ' %</em></div>' : '') +
      '<div><span>Net assets</span><em>' + f0(p.na) + '</em></div><div><span>Tokens outstanding</span><em>' + f0(p.sup) + '</em></div>'
    else tip.innerHTML = '<b>' + esc(clock(p.t, true)) + ' · block ' + p.b.toLocaleString('en-US') + '</b><div><span>Net assets</span><em>' + f0(p.na) + '</em></div><div><span>Investments</span><em>' + f0(p.inv) + '</em></div><div><span>Cash in the pool</span><em>' + f0(p.pol) + '</em></div><div><span>Vault cash</span><em>' + f0(p.cash) + '</em></div>' + (p.sup > 0 ? '<div><span>NAV per token</span><em>$' + (p.na / p.sup).toFixed(4) + '</em></div>' : '')
    const left = (cx / W) * r.width; tip.style.left = Math.min(Math.max(8, left + 14), r.width - tip.offsetWidth - 8) + 'px'
  }
  function closeNA() { const b = $('namodal'); if (b) b.remove(); document.body.classList.remove('na-open') }

  // ---------- loading ----------
  async function loadUmbrella(p) {
    const u = new E.Contract(CFG.umbrella, ABI.umbrella, p)
    if (!state.year) {
      const [y, v, sp] = await Promise.all([u.YEAR(), u.VOTING_PERIOD(), u.sponsor().catch(() => null)])
      state.year = Number(y); state.voting = Number(v); state.sponsor = sp
    }
    const count = Number(await u.subFundCount())
    const rows = await Promise.all(Array.from({ length: count }, (_, i) => u.overview(i)))
    const funds = rows.map((o) => ({
      name: o[0], fund: o[1], token: o[2], pool: o[3], vesting: o[4],
      nav: o[5], price: o[6], premiumBps: o[7], netAssets: o[8]
    }))
    // Per fund: who manages it, whether it trades, and the state of its vote. Token symbols never change.
    const LITE = ['gp', 'saleClosed', 'pendingGP', 'eligibleSupply']
    const lite = await Promise.all(funds.flatMap((f) => {
      const c = new E.Contract(f.fund, ABI.fund, p)
      return [...LITE.map((k) => c[k]()), state.sym[f.token] ? Promise.resolve(state.sym[f.token]) : new E.Contract(f.token, ABI.erc20, p).symbol()]
    }))
    funds.forEach((f, i) => {
      const o = i * (LITE.length + 1)
      LITE.forEach((k, j) => { f[k] = lite[o + j] })
      f.symbol = state.sym[f.token] = lite[o + LITE.length]
    })
    return funds
  }

  // Vaults: pots of mUSDC that their leaders trade in the funds' pools (contracts/perma/Vault.sol).
  // The PoolKey of each fund's pool, as Uniswap identifies a pool (currencies, fee, tick spacing, hooks; the PoolId is its
  // hash), and the PoolManager it lives in. It never changes, so it is read once.
  async function poolMeta(p, f) {
    if (state.pmeta[f.pool]) return state.pmeta[f.pool]
    const c = new E.Contract(f.pool, ABI.pool, p)
    const [k, id, t0, mgr] = await Promise.all([c.key(), c.poolId(), c.tokenIs0(), c.manager()])
    return (state.pmeta[f.pool] = { c0: k[0], c1: k[1], fee: Number(k[2]), spacing: Number(k[3]), hooks: k[4], id, tokenIs0: t0, manager: mgr })
  }
  // Unclaimed fees of a position NFT, the way Uniswap's "calculate fees" guide does it: the fee growth inside the
  // range now, minus what the position last recorded, times its liquidity, all read from StateView.
  async function nftFees(p, pmAddr, tokenId, meta) {
    const pm = new E.Contract(pmAddr, ABI.posm, p), sv = new E.Contract(CFG.uniswap.stateView, ABI.stateView, p)
    const [key, info] = await pm.getPoolAndPositionInfo(tokenId)
    const tl = Number(BigInt.asIntN(24, (info >> 8n) & 0xffffffn)), tu = Number(BigInt.asIntN(24, (info >> 32n) & 0xffffffn))
    const id = E.keccak256(E.AbiCoder.defaultAbiCoder().encode(['address', 'address', 'uint24', 'int24', 'address'], [key[0], key[1], key[2], key[3], key[4]]))
    const [pi, fg] = await Promise.all([sv.getPositionInfo(id, pmAddr, tl, tu, E.zeroPadValue(E.toBeHex(tokenId), 32)), sv.getFeeGrowthInside(id, tl, tu)])
    const M = (1n << 256n) - 1n, Q = 1n << 128n
    const o0 = (((fg[0] - pi[1]) & M) * pi[0]) / Q, o1 = (((fg[1] - pi[2]) & M) * pi[0]) / Q
    return meta && meta.tokenIs0 ? [o1, o0] : [o0, o1] // [mUSDC, tokens]
  }
  // A position NFT's pool as the PositionManager recorded it. `other` when it is not the fund's own pool: then its own
  // fee tier, tick spacing, hook and price (from StateView), since the fund's price is that of its own pool.
  async function nftPool(p, pmAddr, tokenId, meta) {
    const [key] = await new E.Contract(pmAddr, ABI.posm, p).getPoolAndPositionInfo(tokenId)
    const r = { pfee: Number(key[2]), pspacing: Number(key[3]), phooks: key[4] }
    if (!meta || (r.pfee === meta.fee && r.pspacing === meta.spacing && BigInt(r.phooks) === BigInt(meta.hooks))) return r
    const id = poolIdOf(key[0], key[1], r.pfee, r.pspacing, r.phooks), s0 = await new E.Contract(CFG.uniswap.stateView, ABI.stateView, p).getSlot0(id)
    return Object.assign(r, { other: true, px: priceFromSqrt(s0[0], meta.tokenIs0) })
  }
  const poolIdOf = (c0, c1, fee, sp, hooks) => E.keccak256(E.AbiCoder.defaultAbiCoder().encode(['address', 'address', 'uint24', 'int24', 'address'], [c0, c1, fee, sp, hooks]))
  // mUSDC per token (6 decimals both) from a pool's sqrtPriceX96, as a 6-decimal integer.
  const priceFromSqrt = (sq, tokenIs0) => { const S = BigInt(sq); if (S === 0n) return 0n; const Q = 1n << 192n; return tokenIs0 ? (S * S * 1000000n) / Q : (Q * 1000000n) / (S * S) }
  // ... and back: the sqrtPriceX96 of a price in mUSDC per token (for a new pool's starting price).
  const sqrtFromPrice = (px, tokenIs0) => { const r = tokenIs0 ? px : 1 / px; return BigInt(Math.floor(Math.sqrt(r) * 2 ** 48)) * (1n << 48n) }
  async function loadVaults(p, funds) {
    if (!CFG.vaults) return []
    await Promise.all(funds.map((f) => poolMeta(p, f).catch(() => null)))
    const fac = new E.Contract(CFG.vaults, ABI.vaults, p)
    if (state.vfacNew === undefined) {
      // A factory from before configurable vaults has no defaultConfig(): it can only open vaults on the default terms.
      const dc = await fac.defaultConfig().catch(() => null)
      state.vfacNew = !!dc
      state.vdefLock = dc ? Number(dc[2]) : Number(await fac.LOCK().catch(() => 0n))
    }
    const n = Math.min(Number(await fac.count()), 40)
    const addrs = await Promise.all(Array.from({ length: n }, (_, i) => fac.vaults(i)))
    return Promise.all(addrs.map(async (a) => {
      const v = new E.Contract(a, ABI.vault, p)
      const [i, pos, mine, lr, c, hf] = await Promise.all([v.info(), v.positions(), state.account ? v.position(state.account) : null, v.liquidityRanges().catch(() => null),
        v.config().catch(() => new E.Contract(a, ABI.vcfgOld, p).config().catch(() => null)), v.hookFlags().catch(() => 0n)])
      const al = c && c[9] && state.account ? await v.allowed(state.account).catch(() => false) : null
      // Unclaimed fees of each range, the way Uniswap's "calculate fees" guide gets them without a transaction:
      // the pool's collect, simulated as the vault (eth_call from the vault's address), returns what it would pay.
      // Positions are Uniswap position NFTs held in Uniswap's PositionManager (vaults from before that held
      // them in the fund's FundPool: their fees come from simulating the pool's collect as the vault).
      const pmAddr = await v.posm().catch(() => null)
      const fees = !lr ? [] : await Promise.all([...lr[0]].map((x, k) => { const f = funds[Number(x)]; if (!f) return null
        return pmAddr && CFG.uniswap ? nftFees(p, pmAddr, lr[1][k], state.pmeta[f.pool]).catch(() => null) : new E.Contract(f.pool, ABI.pool, p).collect.staticCall(lr[1][k], { from: a }).catch(() => null) }))
      // The pool each position NFT is in: the fund's own pool or another v4 pool of the pair (fee tier, spacing, hook).
      const pools = !lr || !pmAddr || !CFG.uniswap ? [] : await Promise.all([...lr[1]].map((id, k) => nftPool(p, pmAddr, id, state.pmeta[(funds[Number(lr[0][k])] || {}).pool]).catch(() => null)))
      return {
        addr: a, posm: pmAddr, name: i[0], desc: i[1], leader: i[2], closed: i[3], shares: i[4], value: i[5], price: i[6], issue: i[7], cash: i[8], leaderShares: i[9], lock: Number(i[10]),
        pos: [...pos[0]].map((x, k) => ({ fund: Number(x), tokens: pos[1][k], price: pos[2][k] })),
        me: mine ? { shares: mine[0], worth: mine[1], paid: mine[2], unlock: Number(mine[3]), allowed: al } : null,
        cfg: c ? { ps: Number(c[0]), lm: Number(c[1]), lock: Number(c[2]), prem: Number(c[3]), disc: Number(c[4]), mr: Number(c[5]), mask: c[6], cap: c[7], min: c[8], al: c[9], hooks: c[10], flags: Number(hf), pp: c.length > 11 ? Number(c[11]) : 0, v1: c.length <= 11 } : null,
        ranges: lr ? [...lr[0]].map((x, k) => Object.assign({ i: k, fund: Number(x), pos: lr[1][k], low: lr[2][k], high: lr[3][k], liq: lr[4][k], usdc: lr[5][k], tokens: lr[6][k], feeU: fees[k] ? fees[k][0] : null, feeT: fees[k] ? fees[k][1] : null }, pools[k] || {})) : []
      }
    }))
  }

  // tranches minted, with the cap only where the deployed contract still has one
  const trN = (d) => String(d.feeTranchesMinted) + (d.feeCap != null ? ' of ' + d.feeCap + ' (cap of this older deployment)' : ' · no end date')
  const FUND_KEYS = ['gp', 'saleClosed', 'sold', 'initialSupply', 'investedValue', 'feeTranchesMinted', 'lastFeeMint',
    'surplus', 'buybackApproved', 'issueKind', 'freeCash', 'issuanceApproved', 'issueProposalId', 'issueProposed', 'issueDeadline', 'issueYes', 'issuanceVoteActive', 'pendingGP', 'issuable', 'vaultCash', 'netAssets',
    'outstandingSupply', 'navPerToken', 'marketPrice', 'premiumBps', 'feePerYear',
    'eligibleSupply', 'deployId', 'deployTo', 'deployAmount', 'deployReadyAt', 'deployVeto']

  // Contracts deployed before the Uniswap pool answer none of its calls: say so instead of a bare read error.
  const oldDeployment = (e) => {
    if (e && (e.code === 'CALL_EXCEPTION' || e.code === 'BAD_DATA')) throw new Error('This deployment still runs the earlier order-book contracts. Deploy the Uniswap v4 version with scripts/perma and enter the new addresses in docs/config.js.')
    throw e
  }
  // Depth sizes follow the pool: shares of what each side holds, rounded to a readable number (1, 2, 2.5, 5,
  // 7.5 times a power of ten). A pool has no order list, so each size is quoted; a size never empties its side.
  const DEPTH_SHARES = [0.01, 0.05, 0.1, 0.25, 0.5, 0.8]
  const niceUnits = (x) => {
    if (!(x > 0)) return 0n
    const e = 10 ** Math.floor(Math.log10(x)), m = x / e
    const v = (m < 1.5 ? 1 : m < 2.25 ? 2 : m < 3.5 ? 2.5 : m < 6 ? 5 : 7.5) * e
    return E.parseUnits(v.toFixed(6), 6)
  }
  const depthSizes = (sideTokens) => [...new Set(DEPTH_SHARES.map((f) => niceUnits(sideTokens * f)).filter((x) => x > 0n).map(String))].map(BigInt)
  // add-ons (modules and acquisitions holders approved); null on contracts deployed before them
  async function loadAddons(fund) {
    try {
      const [target, name, seller, amount, expiry, aName, nm, na] = await Promise.all([fund.issueTarget(), fund.issueName(), fund.acqSeller(), fund.acqAmount(), fund.acqExpiry(), fund.acqName(), fund.moduleCount(), fund.acquisitionCount()])
      const mods = await Promise.all(Array.from({ length: Math.min(Number(nm), 30) }, async (_, i) => { const a = await fund.modules(i); const [on, l] = await Promise.all([fund.isModule(a), fund.moduleName(a)]); return { addr: a, on, name: l } }))
      const acqs = await Promise.all(Array.from({ length: Math.min(Number(na), 30) }, (_, i) => fund.acquisitions(i).then((x) => ({ seller: x[0], amount: x[1], at: Number(x[2]), name: x[3] }))))
      const seen = new Set()
      return { target, name, seller, amount, expiry: Number(expiry), aName, modules: mods.filter((m) => !seen.has(m.addr) && seen.add(m.addr)), acqs }
    } catch (e) { return null }
  }
  async function loadDetail(p, f) {
    const fund = new E.Contract(f.fund, ABI.fund, p)
    const token = new E.Contract(f.token, ABI.erc20, p)
    const pool = new E.Contract(f.pool, ABI.pool, p)
    const vesting = new E.Contract(f.vesting, ABI.vesting, p)
    const res = await Promise.all([
      ...FUND_KEYS.map((k) => fund[k]()),
      fund.ownedLiquidity(), token.totalSupply(), token.symbol(),
      pool.positionCount().catch(oldDeployment), vesting.unvested(), vesting.claimable(), vesting.trancheCount()
    ])
    const d = {}
    FUND_KEYS.forEach((k, i) => { d[k] = res[i] })
    // contracts deployed before the perpetual fee still stop after FEE_YEARS_CAP tranches; newer ones have no cap
    if (state.feeCap === undefined || state.feeCapFund !== f.fund) { state.feeCap = await fund.FEE_YEARS_CAP().catch(() => null); state.feeCapFund = f.fund }
    d.feeCap = state.feeCap
    d.addons = await loadAddons(fund)
    const n = FUND_KEYS.length
    d.polTokens = res[n][0]; d.polCash = res[n][1]
    d.totalSupply = res[n + 1]; d.symbol = res[n + 2]
    d.unvested = res[n + 4]; d.claimable = res[n + 5]; d.tranches = res[n + 6]
    // liquidity positions held through FundPool: the fund's (owner 0x0) and providers'
    const count = Math.min(Number(res[n + 3]), 80)
    const infos = await Promise.all(Array.from({ length: count }, (_, i) => pool.positionInfo(i)))
    d.positions = infos.map((x, i) => ({ pos: i, low: x[0], high: x[1], liq: x[2], usdc: x[3], tokens: x[4], owner: x[5], isFund: BigInt(x[5]) === 0n, issue: x[6] })).filter((x) => x.liq > 0n)
    d.tick = await pool.currentTick().then(Number, () => null)
    d.myPositions = state.account ? d.positions.filter((x) => x.owner.toLowerCase() === state.account.toLowerCase()) : []
    // sideU: mUSDC waiting below the price (buyers), sideT: tokens waiting above it (sellers), all providers
    const sideU = d.positions.reduce((a, x) => a + x.usdc, 0n), sideT = d.positions.reduce((a, x) => a + x.tokens, 0n)
    d.depth = { bids: [], asks: [], sideU, sideT }
    if (d.saleClosed && d.marketPrice > 0n) {
      const mid = d.marketPrice
      const q = (buying, amt) => pool.quote.staticCall(buying, amt).catch(() => 0n)
      const bidSz = depthSizes(num(sideU) / num(mid)), askSz = depthSizes(num(sideT))
      const [bo, ao] = await Promise.all([Promise.all(bidSz.map((sz) => q(false, sz))), Promise.all(askSz.map((sz) => q(true, (sz * mid) / 10n ** 6n)))])
      // A quote says what comes out, not how much of the input the pool took. A size that would empty its side
      // gets part of its input back, so its average would be wrong: such a row is left out.
      bidSz.forEach((sz, k) => { const got = bo[k]; if (got > 0n && got * 1000n < sideU * 995n) d.depth.bids.push({ sz, usdc: got, px: (got * 10n ** 6n) / sz }) })
      askSz.forEach((sz, k) => { const bought = ao[k], spend = (sz * mid) / 10n ** 6n; if (bought > 0n && bought * 1000n < sideT * 995n) d.depth.asks.push({ sz: bought, usdc: spend, px: (spend * 10n ** 6n) / bought }) })
    }
    return d
  }

  // ---------- off-chain financials, anchored on-chain (contracts/perma/ReportRegistry.sol) ----------
  // The GP records per sub-fund where a report file is and the keccak256 hash of its bytes. The page
  // downloads the file, hashes it and shows whether it is still the file that was recorded.
  async function loadReports(p, f) {
    if (!CFG.reports) return null
    const reg = new E.Contract(CFG.reports, ABI.reports, p)
    const n = Math.min(Number(await reg.count(f.fund)), 40)
    const rows = await Promise.all(Array.from({ length: n }, (_, i) => reg.report(f.fund, i)))
    return rows.map((r, i) => ({ i, period: r[0], uri: r[1], hash: r[2], reportedValue: r[3], investedValue: r[4], at: Number(r[5]), publisher: r[6] }))
  }
  const repUrl = (uri) => (/^ipfs:\/\//.test(uri) ? 'https://ipfs.io/ipfs/' + uri.slice(7) : new URL(uri, location.href).href)
  const REPFILE = {} // hash -> { state: 'loading' | 'ok' | 'mismatch' | 'unreachable', data, got }
  function repFile(r) {
    const k = r.hash + '|' + r.uri
    if (REPFILE[k]) return REPFILE[k]
    REPFILE[k] = { state: 'loading' }
    fetch(repUrl(r.uri), { cache: 'no-store' }).then((res) => { if (!res.ok) throw new Error('HTTP ' + res.status); return res.arrayBuffer() }).then((buf) => {
      const bytes = new Uint8Array(buf), got = E.keccak256(bytes)
      let data = null
      try { data = JSON.parse(new TextDecoder().decode(bytes)) } catch (e) { data = null }
      REPFILE[k] = { state: got === r.hash ? 'ok' : 'mismatch', data, got }
    }).catch((e) => { REPFILE[k] = { state: 'unreachable', err: String(e.message || e) } }).then(() => { if (state.detail) renderReports() })
    return REPFILE[k]
  }

  // ---------- report checks: run before a report is recorded (Publish) and while one is built (Report builder) ----------
  // A recorded report cannot be taken back, only followed by a correction, so mistakes are caught before signing.
  const qOf = (t) => { const x = new Date(t * 1000); return x.getUTCFullYear() + '-Q' + (Math.floor(x.getUTCMonth() / 3) + 1) }
  const prevQ = (q) => { const m = /^(\d{4})-Q([1-4])$/.exec(q || ''); if (!m) return ''; const y = +m[1], k = +m[2]; return k === 1 ? (y - 1) + '-Q4' : y + '-Q' + (k - 1) }
  const nextQ = (q) => { const m = /^(\d{4})-Q([1-4])$/.exec(q || ''); if (!m) return ''; const y = +m[1], k = +m[2]; return k === 4 ? (y + 1) + '-Q1' : y + '-Q' + (k + 1) }
  // The quarter that should have a report by now: the last one that has ended.
  const dueQ = () => prevQ(qOf(now()))
  const isNum = (x) => typeof x === 'number' && isFinite(x)
  function checkReport(j, o) {
    o = o || {}
    const err = [], warn = [], fmt = (x) => Number(x).toLocaleString('en-US', { maximumFractionDigits: 0 })
    if (!j || typeof j !== 'object') return { err: ['The file is not JSON.'], warn }
    if (j.schema !== 'perma-report/1') err.push('schema must be "perma-report/1" (found ' + JSON.stringify(j.schema === undefined ? null : j.schema) + ').')
    if (!j.period) err.push('The file has no period.')
    else if (o.period && j.period !== o.period) err.push('The file is for ' + j.period + ', the form says ' + o.period + '.')
    if (j.period && !/^\d{4}-(Q[1-4]|H[12]|FY)$/.test(j.period)) warn.push('Period "' + j.period + '" is not in the form 2026-Q4, 2026-H2 or 2026-FY.')
    if (o.symbol && j.fund && j.fund !== o.symbol) err.push('The file is for ' + j.fund + ', but the selected sub-fund is ' + o.symbol + '.')
    if (!j.fund) err.push('The file does not name its sub-fund (fund).')
    if (!isNum(j.portfolioValue) || j.portfolioValue < 0) err.push('portfolioValue must be a number of 0 or more.')
    if (!Array.isArray(j.companies)) err.push('companies must be a list.')
    else {
      if (!j.companies.length && isNum(j.portfolioValue) && j.portfolioValue > 0) err.push('A portfolio value of ' + fmt(j.portfolioValue) + ' with no companies listed.')
      const names = new Set()
      j.companies.forEach((c, i) => {
        const tag = 'Company ' + (i + 1) + (c && c.name ? ' (' + c.name + ')' : '')
        if (!c || !c.name) err.push(tag + ': no name.')
        else if (names.has(c.name)) err.push(tag + ': listed twice.'); else names.add(c.name)
        if (!c || !isNum(c.fairValue) || c.fairValue < 0) err.push(tag + ': fairValue must be a number of 0 or more.')
        if (!c || !isNum(c.cost) || c.cost < 0) err.push(tag + ': cost must be a number of 0 or more.')
        if (c && isNum(c.ownershipPct) && (c.ownershipPct <= 0 || c.ownershipPct > 100)) err.push(tag + ': ownershipPct must be above 0 and at most 100.')
        if (c && !c.valuationMethod) warn.push(tag + ': no valuation method stated.')
        if (c && !c.source) warn.push(tag + ': no source for the figures stated.')
        const pl = (c && c.pnl) || {}
        if (isNum(pl.ebitda) && isNum(pl.revenue) && pl.revenue > 0 && pl.ebitda > pl.revenue) err.push(tag + ': EBITDA is larger than revenue.')
      })
      const sum = j.companies.reduce((a, c) => a + (c && isNum(c.fairValue) ? c.fairValue : 0), 0)
      if (isNum(j.portfolioValue) && Math.abs(sum - j.portfolioValue) > 0.5) err.push('The companies\' fair values add up to ' + fmt(sum) + ', portfolioValue says ' + fmt(j.portfolioValue) + '.')
    }
    if (o.invested !== undefined && isNum(j.portfolioValue)) {
      const inv = num(o.invested)
      if (inv > 0 && Math.abs(j.portfolioValue / inv - 1) > 0.2) warn.push('The report values the portfolio at ' + fmt(j.portfolioValue) + ', the on-chain valuation is ' + fmt(inv) + ' (' + pcs(j.portfolioValue / inv - 1) + '). Revalue the portfolio first, or explain the gap in the commentary.')
      if (inv === 0 && j.portfolioValue > 0) warn.push('The on-chain valuation is 0 while the report states ' + fmt(j.portfolioValue) + '.')
    }
    if (j.currency && j.currency !== 'mUSDC') warn.push('Currency is ' + j.currency + '; the fund accounts in mUSDC.')
    if (!j.asOf) warn.push('No asOf date.')
    if (j.example) warn.push('The file is marked as example data.')
    if (o.done && j.period && o.done.includes(j.period)) warn.push('A report for ' + j.period + ' is already recorded: this one will be listed as a correction.')
    return { err, warn }
  }
  const repCtx = (period) => { const f = cur(), d = state.detail, list = f ? (state.reports || {})[f.fund] || [] : []
    return { symbol: f ? f.symbol : '', period: period || '', invested: d ? d.investedValue : undefined, done: list.map((r) => r.period) } }
  // Publish form: the file at the given place, downloaded once per address and checked.
  const PRECHK = {}
  function publishCheck(v) {
    const uri = (v.uri || '').trim()
    if (!uri) return ''
    const c = PRECHK[uri]
    if (!c) {
      PRECHK[uri] = { state: 'loading' }
      fetch(repUrl(uri), { cache: 'no-store' }).then((res) => { if (!res.ok) throw new Error('HTTP ' + res.status); return res.arrayBuffer() }).then((buf) => {
        const bytes = new Uint8Array(buf); let j = null
        try { j = JSON.parse(new TextDecoder().decode(bytes)) } catch (e) { j = null }
        PRECHK[uri] = { state: 'ok', j, hash: E.keccak256(bytes) }
      }).catch((e) => { PRECHK[uri] = { state: 'bad', err: String(e.message || e) } }).then(() => { setTimeout(() => { delete PRECHK[uri] }, 15000); updateActions() })
      return 'Checking the file…'
    }
    if (c.state === 'loading') return 'Checking the file…'
    if (c.state === 'bad') return 'The file could not be downloaded (' + c.err + ').'
    const r = checkReport(c.j, repCtx(v.per))
    if (r.err.length) return '✗ Not ready: ' + r.err.join(' ')
    return '✓ ' + c.j.fund + ' ' + c.j.period + ' · ' + c.j.companies.length + ' compan' + (c.j.companies.length === 1 ? 'y' : 'ies') + ' · portfolio value ' + Number(c.j.portfolioValue).toLocaleString('en-US') + ' · hash ' + c.hash.slice(0, 10) + '…' + (r.warn.length ? ' · Note: ' + r.warn.join(' ') : '')
  }

  // ---------- Report builder: fill in a form (or paste a CSV), get a checked perma-report/1 file ----------
  const RB_COLS = [['name', 'Name', 't'], ['sector', 'Sector', 't'], ['country', 'Country', 't'], ['acquired', 'Acquired (YYYY-MM)', 't'], ['ownershipPct', 'Ownership %', 'n'],
    ['cost', 'Cost', 'n'], ['fairValue', 'Fair value', 'n'], ['valuationMethod', 'Valuation method', 't'], ['source', 'Source of figures', 't'],
    ['revenue', 'Revenue (LTM)', 'n'], ['ebitda', 'EBITDA', 'n'], ['ebit', 'EBIT', 'n'], ['netIncome', 'Net income', 'n'],
    ['totalAssets', 'Total assets', 'n'], ['netDebt', 'Net debt', 'n'], ['equity', 'Equity', 'n'], ['cash', 'Cash', 'n'], ['employees', 'Employees', 'n']]
  const RB_PNL = ['revenue', 'ebitda', 'ebit', 'netIncome'], RB_BS = ['totalAssets', 'netDebt', 'equity', 'cash']
  const rbKey = () => { const f = cur(); return 'perma.rb.' + CFG.chainId + '.' + (f ? f.fund.toLowerCase() : 'none') }
  const rbNum = (x) => { const t = String(x == null ? '' : x).replace(/[,\s_]/g, '').trim(); return t === '' ? null : Number(t) }
  // Flat row (form / CSV) -> company object of the report format, and back.
  function rbCompany(r) {
    const c = {}, n = (k) => { const x = rbNum(r[k]); return x === null || isNaN(x) ? undefined : x }
    for (const [k, , t] of RB_COLS) if (!RB_PNL.includes(k) && !RB_BS.includes(k) && k !== 'employees') { const x = t === 'n' ? n(k) : String(r[k] || '').trim(); if (x !== undefined && x !== '') c[k] = x }
    const pnl = { period: 'LTM' }; RB_PNL.forEach((k) => { if (n(k) !== undefined) pnl[k] = n(k) }); c.pnl = pnl
    const bs = {}; RB_BS.forEach((k) => { if (n(k) !== undefined) bs[k] = n(k) }); c.balanceSheet = bs
    const kp = {}; if (n('employees') !== undefined) kp.employees = n('employees')
    if (isNum(pnl.ebitda) && isNum(pnl.revenue) && pnl.revenue > 0) kp.ebitdaMarginPct = Math.round(pnl.ebitda / pnl.revenue * 1000) / 10
    if (isNum(bs.netDebt) && isNum(pnl.ebitda) && pnl.ebitda > 0) kp.netDebtToEbitda = Math.round(bs.netDebt / pnl.ebitda * 100) / 100
    c.kpis = kp
    return c
  }
  const rbRow = (c) => { const r = {}; for (const [k] of RB_COLS) r[k] = c[k] !== undefined ? c[k] : (c.pnl || {})[k] !== undefined ? c.pnl[k] : (c.balanceSheet || {})[k] !== undefined ? c.balanceSheet[k] : (c.kpis || {})[k] !== undefined ? c.kpis[k] : ''; return r }
  // Imported detail (statements, history, debt, status …) under the form's flat fields: the form wins where both have a value.
  function rbMerge(x, c) {
    if (!x) return c
    const o = JSON.parse(JSON.stringify(x))
    for (const k of Object.keys(c)) { if (['pnl', 'balanceSheet', 'kpis'].includes(k)) o[k] = Object.assign({}, o[k] || {}, c[k]); else o[k] = c[k] }
    return o
  }
  // A report file -> builder draft (rows for the form, everything else kept as detail).
  function rbDraftOf(j) {
    const fl = j.fundLevel || {}, extra = {}
    ;(j.companies || []).forEach((c) => { if (c && c.name) extra[c.name] = c })
    return { period: j.period || '', asOf: j.asOf || '', audited: !!j.audited, example: !!j.example, commentary: fl.commentary || '', highlights: (fl.highlights || []).join('\n'), outlook: fl.outlook || '',
      risks: (fl.risks || []).join('\n'), pipeline: (fl.pipeline || []).join('\n'), rows: (j.companies || []).map(rbRow), extra }
  }
  // Statements CSV: company, period, beforePERMA, is_*, bs_*, cf_*, note, decisions (separated by |).
  const RB_ST = () => [['is_', 'income', CO_IS], ['bs_', 'balance', CO_BS], ['cf_', 'cashflow', CO_CF]]
  const rbStHead = () => ['company', 'period', 'beforePERMA'].concat(...RB_ST().map(([p, , rows]) => rows.map((r) => p + r[1])), ['note', 'decisions'])
  function rbStatements(text, extra, rows) {
    const L = text.split(/\r?\n/).filter((l) => l.trim()); if (L.length < 2) return 0
    const split = (l) => { const o = []; let c0 = '', q = false; for (let i = 0; i < l.length; i++) { const ch = l[i]; if (q) { if (ch === '"' && l[i + 1] === '"') { c0 += '"'; i++ } else if (ch === '"') q = false; else c0 += ch } else if (ch === '"') q = true; else if (ch === ',' || ch === ';' || ch === '\t') { o.push(c0); c0 = '' } else c0 += ch } o.push(c0); return o.map((x) => x.trim()) }
    const head = split(L[0]); let n = 0
    for (const l of L.slice(1)) {
      const v = split(l), r = {}; head.forEach((h, i) => { r[h] = v[i] === undefined ? '' : v[i] })
      const name = r.company, per = (r.period || '').toUpperCase(); if (!name || !/^\d{4}-Q[1-4]$/.test(per)) continue
      const q = { period: per, beforePERMA: /^(1|true|yes|y|x)$/i.test(r.beforePERMA || '') }
      for (const [p, key, list] of RB_ST()) { const o = {}; list.forEach(([, f]) => { const x = rbNum(r[p + f]); if (x !== null && !isNaN(x)) o[f] = x }); if (Object.keys(o).length) q[key] = o }
      if (r.note) q.note = r.note
      if (r.decisions) q.decisions = r.decisions.split('|').map((x) => x.trim()).filter(Boolean)
      const c = extra[name] || (extra[name] = { name })
      const st = c.statements || (c.statements = { note: 'Quarterly statements from management accounts, unaudited', quarters: [] })
      st.quarters = st.quarters.filter((x) => x.period !== per).concat([q]).sort((a, b) => (a.period < b.period ? -1 : 1))
      // quarters before PERMA also feed the company history (the grey columns)
      if (q.beforePERMA && q.income) {
        const h = c.history || (c.history = { note: 'From the seller\'s accounts', quarters: [] }), b = q.balance || {}
        const hq = { period: per, revenue: q.income.revenue, ebitda: q.income.ebitda, ebit: q.income.ebit, netIncome: q.income.netIncome, netDebt: isNum(b.bankDebt) && isNum(b.cash) ? b.bankDebt - b.cash : undefined, cash: b.cash, equity: b.equity, totalAssets: b.totalAssets }
        h.quarters = h.quarters.filter((x) => x.period !== per).concat([JSON.parse(JSON.stringify(hq))]).sort((a, b2) => (a.period < b2.period ? -1 : 1))
      }
      if (!rows.some((x) => String(x.name || '').trim() === name)) rows.push({ name })
      n++
    }
    return n
  }
  async function rbImport(files) {
    const f = cur(); if (!f) return
    const dr = rbRead(), msgs = []; let here = false
    for (const file of files) {
      const text = await file.text()
      if (/\.json$/i.test(file.name) || text.trim().startsWith('{')) {
        let j; try { j = JSON.parse(text) } catch (e) { msgs.push(file.name + ': not valid JSON'); continue }
        if (!j || !Array.isArray(j.companies)) { msgs.push(file.name + ': not a perma-report/1 file'); continue }
        const tgt = state.funds.find((x) => String(x.symbol).toLowerCase() === String(j.fund || '').toLowerCase()) || f
        const draft = rbDraftOf(j)
        try { localStorage.setItem('perma.rb.' + CFG.chainId + '.' + tgt.fund.toLowerCase(), JSON.stringify(draft)) } catch (e) { }
        const chk = checkReport(j, tgt === f ? repCtx(j.period) : undefined)
        msgs.push(file.name + ' → ' + tgt.symbol + ' ' + (j.period || '') + ': ' + j.companies.length + ' companies' + (chk.err.length ? ', ' + chk.err.length + ' problem(s)' : ''))
        if (tgt === f) { here = true; Object.assign(dr, draft) }
      } else {
        const head = (text.split(/\r?\n/)[0] || '').toLowerCase()
        if (head.includes('company') && head.includes('period')) { const n = rbStatements(text, dr.extra, dr.rows); msgs.push(file.name + ': ' + n + ' statement quarter(s) for ' + f.symbol); here = true }
        else { const rows = rbCsv(text); dr.rows = dr.rows.concat(rows); msgs.push(file.name + ': ' + rows.length + ' compan' + (rows.length === 1 ? 'y' : 'ies')); here = true }
      }
    }
    if (here) { try { localStorage.setItem(rbKey(), JSON.stringify(dr)) } catch (e) { } const box = $('rbuild'); if (box) { box.outerHTML = rbHtml(); rbRefresh(false) } }
    log('Import: ' + msgs.join(' · '))
  }
  function rbCompanyHtml(r, i) {
    return '<details class="rbco" open><summary><b data-rbname>' + esc(r.name || 'Company ' + (i + 1)) + '</b><button type="button" class="btn ghost sm" data-rb="del">Remove</button></summary><div class="rbgrid">' +
      RB_COLS.map(([k, l, t]) => '<label class="ufield sm"><span>' + l + '</span><input data-rbf="' + k + '"' + (t === 'n' ? ' inputmode="decimal"' : '') + ' value="' + esc(r[k] === undefined ? '' : String(r[k])) + '" autocomplete="off"></label>').join('') + '</div></details>'
  }
  function rbHtml() {
    const f = cur(); if (!f) return ''
    let dr = null; try { dr = JSON.parse(localStorage.getItem(rbKey()) || 'null') } catch (e) { dr = null }
    const d = dr || { period: nextQ(((state.reports || {})[f.fund] || []).slice(-1).map((r) => r.period)[0]) || dueQ(), asOf: '', audited: false, commentary: '', rows: [] }
    state.rbExtra = d.extra || {}; state.rbExample = !!d.example
    return '<div class="card" id="rbuild"><h3>Report builder</h3><p class="lead">Fill in the companies (or paste a CSV), check the result, download the file. Then put it in docs/reports or on IPFS and record it with Publish a report below. The draft is kept in this browser.</p>' +
      '<div class="uminmax"><label class="ufield sm"><span>Period</span><input data-rbm="period" value="' + esc(d.period || '') + '" placeholder="2026-Q4"></label><label class="ufield sm"><span>As of (YYYY-MM-DD)</span><input data-rbm="asOf" value="' + esc(d.asOf || '') + '" placeholder="2026-12-31"></label></div>' +
      '<label class="rbchk"><input type="checkbox" data-rbm="audited"' + (d.audited ? ' checked' : '') + '> Figures audited (publish the auditor\'s opinion as a file of its own)</label>' +
      '<label class="ufield"><span>Commentary for investors</span><textarea data-rbm="commentary" rows="3" placeholder="What happened in the period, how the companies were valued">' + esc(d.commentary || '') + '</textarea></label>' +
      '<label class="ufield"><span>Highlights, one per line (shown in the investor presentation)</span><textarea data-rbm="highlights" rows="3" placeholder="Closed the acquisition of …&#10;EBITDA up 11% on the quarter">' + esc(d.highlights || '') + '</textarea></label>' +
      '<label class="ufield"><span>Pipeline and deal ideas, one per line</span><textarea data-rbm="pipeline" rows="3" placeholder="HVAC installer near Fulda, EBITDA about 90k (LOI)">' + esc(d.pipeline || '') + '</textarea></label>' +
      '<div class="uminmax"><label class="ufield"><span>Outlook</span><textarea data-rbm="outlook" rows="3" placeholder="Next quarter: …">' + esc(d.outlook || '') + '</textarea></label><label class="ufield"><span>Risks, one per line</span><textarea data-rbm="risks" rows="3" placeholder="Customer concentration at …">' + esc(d.risks || '') + '</textarea></label></div>' +
      '<div class="rbbar"><button type="button" class="btn soft sm" data-rb="add">+ Company</button><button type="button" class="btn soft sm" data-rb="last">Start from the latest report</button><button type="button" class="btn soft sm" data-rb="csv">Paste CSV</button><button type="button" class="btn sm" data-rb="imp">Import files</button><input type="file" id="rbfile" multiple accept=".json,.csv,application/json,text/csv" hidden><button type="button" class="btn ghost sm" data-rb="tpl">CSV template</button><button type="button" class="btn ghost sm" data-rb="tpls">Statements template</button><button type="button" class="btn ghost sm" data-rb="clear">Clear draft</button></div>' +
      '<p class="note">Import files: one or more report files (perma-report/1 JSON, each goes to the draft of its own sub-fund), a company CSV, or a statements CSV (one row per company and quarter: income statement, balance sheet, cash flow, note, decisions). Rich data in the files (statements, history, debt, status) is kept.' + (d.extra && Object.keys(d.extra).length ? ' <b>' + Object.keys(d.extra).length + ' companies carry imported detail.</b>' : '') + '</p>' +
      '<div id="rbcsv" hidden><textarea rows="5" placeholder="' + RB_COLS.map((c) => c[0]).join(',') + '"></textarea><button type="button" class="btn sm" data-rb="csvgo">Import rows</button></div>' +
      '<div id="rbcos">' + (d.rows || []).map(rbCompanyHtml).join('') + '</div><div id="rbout"></div>' +
      '<div class="rbbar"><button type="button" class="btn sm" data-rb="dl">Download JSON</button><button type="button" class="btn soft sm" data-rb="copy">Copy JSON</button><button type="button" class="btn soft sm" data-rb="use">Fill Publish a report</button></div></div>'
  }
  function rbRead() {
    const box = $('rbuild'); if (!box) return null
    const m = (k) => box.querySelector('[data-rbm="' + k + '"]')
    const rows = [...box.querySelectorAll('.rbco')].map((el) => { const r = {}; el.querySelectorAll('[data-rbf]').forEach((x) => { r[x.dataset.rbf] = x.value }); return r })
    return { period: m('period').value.trim(), asOf: m('asOf').value.trim(), audited: m('audited').checked, commentary: m('commentary').value, highlights: m('highlights').value, outlook: m('outlook').value, risks: m('risks').value, pipeline: m('pipeline').value, rows, extra: state.rbExtra || {}, example: !!state.rbExample }
  }
  function rbReport(dr) {
    const f = cur(), cos = dr.rows.filter((r) => Object.values(r).some((x) => String(x).trim() !== '')).map((r) => rbMerge((dr.extra || {})[String(r.name || '').trim()], rbCompany(r)))
    const pv = cos.reduce((a, c) => a + (isNum(c.fairValue) ? c.fairValue : 0), 0)
    return { schema: 'perma-report/1', fund: f ? f.symbol : '', period: dr.period, asOf: dr.asOf, currency: 'mUSDC', preparedBy: 'GP', audited: !!dr.audited, example: !!dr.example,
      portfolioValue: Math.round(pv * 1e6) / 1e6, companies: cos,
      fundLevel: { commentary: dr.commentary, highlights: lines(dr.highlights), outlook: (dr.outlook || '').trim(), risks: lines(dr.risks), pipeline: lines(dr.pipeline) } }
  }
  const lines = (t) => String(t || '').split(/\r?\n/).map((x) => x.trim()).filter(Boolean)
  const rbFile = (j) => JSON.stringify(j, null, 2) + '\n'
  const rbName = (j) => 'reports/' + String(j.fund || 'fund').toLowerCase() + '-' + String(j.period || 'period').toLowerCase() + '.json'
  function rbRefresh(save) {
    const dr = rbRead(); if (!dr) return
    if (save) { try { localStorage.setItem(rbKey(), JSON.stringify(dr)) } catch (e) { } }
    $('rbuild').querySelectorAll('.rbco').forEach((el, i) => { const n = el.querySelector('[data-rbf="name"]').value.trim(), b = el.querySelector('[data-rbname]'); if (b) b.textContent = n || 'Company ' + (i + 1) })
    const j = rbReport(dr), r = checkReport(j, repCtx(dr.period)), f = cur()
    const fmt = (x) => (isNum(x) ? x.toLocaleString('en-US', { maximumFractionDigits: 0 }) : '–')
    // the change against the latest recorded report, company by company
    const list = f ? (state.reports || {})[f.fund] || [] : [], last = list[list.length - 1], lf = last ? repFile(last) : null, prev = lf && lf.data && Array.isArray(lf.data.companies) ? lf.data : null
    let diff = ''
    if (prev) {
      const pm = {}; prev.companies.forEach((c) => { pm[c.name] = c })
      const rowsD = j.companies.map((c) => { const p = pm[c.name]; const dv = p && isNum(p.fairValue) && isNum(c.fairValue) ? c.fairValue - p.fairValue : null
        const e0 = p && p.pnl && isNum(p.pnl.ebitda) ? p.pnl.ebitda : null, e1 = c.pnl && isNum(c.pnl.ebitda) ? c.pnl.ebitda : null
        return '<tr><td class="l">' + esc(c.name || '?') + (p ? '' : ' <small>new</small>') + '</td><td>' + fmt(p ? p.fairValue : null) + '</td><td>' + fmt(c.fairValue) + '</td><td class="' + (dv > 0 ? 'up' : dv < 0 ? 'dn' : '') + '">' + (dv === null ? '–' : (dv >= 0 ? '+' : '−') + fmt(Math.abs(dv))) + '</td><td>' + (e0 !== null && e1 !== null && e0 !== 0 ? pcs(e1 / e0 - 1) : '–') + '</td></tr>' }).join('')
      const gone = prev.companies.filter((c) => !j.companies.some((x) => x.name === c.name)).map((c) => '<tr><td class="l">' + esc(c.name) + ' <small>no longer listed</small></td><td>' + fmt(c.fairValue) + '</td><td>–</td><td>–</td><td>–</td></tr>').join('')
      diff = '<div class="rtab"><table class="rt"><thead><tr><th class="l">Against ' + esc(prev.period || last.period) + '</th><th>Fair value then</th><th>Now</th><th>Change</th><th>EBITDA change</th></tr></thead><tbody>' + rowsD + gone +
        '<tr><td class="l"><b>Portfolio</b></td><td>' + fmt(prev.portfolioValue) + '</td><td>' + fmt(j.portfolioValue) + '</td><td>' + (isNum(prev.portfolioValue) ? (j.portfolioValue >= prev.portfolioValue ? '+' : '−') + fmt(Math.abs(j.portfolioValue - prev.portfolioValue)) : '–') + '</td><td></td></tr></tbody></table></div>'
    }
    const head = '<p class="note">' + j.companies.length + ' compan' + (j.companies.length === 1 ? 'y' : 'ies') + ' · portfolio value ' + fmt(j.portfolioValue) + ' mUSDC (sum of fair values) · file ' + esc(rbName(j)) + '</p>'
    const html = head + (r.err.length ? '<ul class="rbmsg bad">' + r.err.map((x) => '<li>' + esc(x) + '</li>').join('') + '</ul>' : '<p class="rbok">✓ Ready to publish</p>') +
      (r.warn.length ? '<ul class="rbmsg">' + r.warn.map((x) => '<li>' + esc(x) + '</li>').join('') + '</ul>' : '') + diff
    const out = $('rbout'); if (out.__h !== html) { out.innerHTML = html; out.__h = html }
    return { j, r }
  }
  function rbCsv(text) {
    const lines = text.split(/\r?\n/).filter((l) => l.trim()); if (!lines.length) return []
    const split = (l) => { const o = []; let cur0 = '', q = false; for (let i = 0; i < l.length; i++) { const ch = l[i]; if (q) { if (ch === '"' && l[i + 1] === '"') { cur0 += '"'; i++ } else if (ch === '"') q = false; else cur0 += ch } else if (ch === '"') q = true; else if (ch === ',' || ch === ';' || ch === '\t') { o.push(cur0); cur0 = '' } else cur0 += ch } o.push(cur0); return o.map((x) => x.trim()) }
    const keys = RB_COLS.map((c) => c[0]), head = split(lines[0]), hasHead = head.some((h) => keys.includes(h))
    const cols = hasHead ? head : keys, body = hasHead ? lines.slice(1) : lines
    return body.map((l) => { const v = split(l), r = {}; cols.forEach((k, i) => { if (keys.includes(k)) r[k] = v[i] || '' }); return r })
  }
  function rbClick(b) {
    const box = $('rbuild'), cos = $('rbcos'), act = b.dataset.rb
    if (act === 'add') cos.insertAdjacentHTML('beforeend', rbCompanyHtml({}, cos.children.length))
    else if (act === 'del') b.closest('.rbco').remove()
    else if (act === 'csv') $('rbcsv').hidden = !$('rbcsv').hidden
    else if (act === 'csvgo') { const rows = rbCsv($('rbcsv').querySelector('textarea').value); rows.forEach((r) => cos.insertAdjacentHTML('beforeend', rbCompanyHtml(r, cos.children.length))); $('rbcsv').hidden = true; log('Report builder: ' + rows.length + ' compan' + (rows.length === 1 ? 'y' : 'ies') + ' imported.') }
    else if (act === 'last') {
      const f = cur(), list = (state.reports || {})[f.fund] || [], last = list[list.length - 1], lf = last ? repFile(last) : null
      if (!lf || !lf.data || !Array.isArray(lf.data.companies)) { log(last ? 'The latest report is still loading or could not be read.' : 'No report has been recorded for this sub-fund yet.', true); return }
      cos.innerHTML = lf.data.companies.map((c, i) => rbCompanyHtml(rbRow(c), i)).join('')
      state.rbExtra = {}; lf.data.companies.forEach((c) => { if (c && c.name) state.rbExtra[c.name] = c })
      box.querySelector('[data-rbm="period"]').value = nextQ(lf.data.period || last.period) || ''
      const fl0 = lf.data.fundLevel || {}; if (Array.isArray(fl0.risks)) box.querySelector('[data-rbm="risks"]').value = fl0.risks.join('\n'); if (Array.isArray(fl0.pipeline)) box.querySelector('[data-rbm="pipeline"]').value = fl0.pipeline.join('\n')
      log('Report builder: started from ' + (lf.data.period || last.period) + '. Update the figures for the new period.')
    } else if (act === 'clear') { try { localStorage.removeItem(rbKey()) } catch (e) { } state.rbExtra = {}; state.rbExample = false; cos.innerHTML = ''; box.querySelectorAll('[data-rbm]').forEach((x) => { if (x.type === 'checkbox') x.checked = false; else if (x.dataset.rbm !== 'period') x.value = '' }) }
    else if (act === 'imp') { $('rbfile').click(); return }
    else if (act === 'tpls') { const blob = new Blob([rbStHead().join(',') + '\n'], { type: 'text/csv' }), a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'perma-report-statements.csv'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000) }
    else if (act === 'tpl') { const blob = new Blob([RB_COLS.map((c) => c[0]).join(',') + '\n'], { type: 'text/csv' }), a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'perma-report-companies.csv'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000) }
    const res = rbRefresh(true); if (!res) return
    if (act === 'dl' || act === 'copy' || act === 'use') {
      if (res.r.err.length) { log('Report builder: fix the ' + res.r.err.length + ' problem' + (res.r.err.length === 1 ? '' : 's') + ' listed first.', true); return }
      const txt = rbFile(res.j)
      if (act === 'dl') { const blob = new Blob([txt], { type: 'application/json' }), a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = rbName(res.j).slice(8); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); log('Report builder: ' + rbName(res.j).slice(8) + ' downloaded. Add it as docs/' + rbName(res.j) + ' (or put it on IPFS), then publish it.') }
      else if (act === 'copy') navigator.clipboard.writeText(txt).then(() => log('Report builder: JSON copied.'), () => log('Copying was refused by the browser; use Download.', true))
      else { const row = document.querySelector('[data-a="publishreport"]'); if (row) { row.querySelector('[data-k="per"]').value = res.j.period; row.querySelector('[data-k="uri"]').value = rbName(res.j); updateActions(); row.scrollIntoView({ behavior: 'smooth', block: 'center' }) } }
    }
  }

  async function loadMe(p, funds, d, idx) {
    if (!state.account) return null
    const me = state.account
    const res = await Promise.all([new E.Contract(CFG.usdc, ABI.erc20, p).balanceOf(me),
      ...funds.map((f) => new E.Contract(f.token, ABI.erc20, p).balanceOf(me))])
    const by = funds.map((f, i) => ({ token: res[1 + i], escrowed: 0n, isGP: f.gp.toLowerCase() === me.toLowerCase() }))
    const fc = new E.Contract(funds[idx].fund, ABI.fund, p)
    const [issueLocked, vetoLocked] = await Promise.all([d.issueProposalId > 0n ? fc.issueEscrow(d.issueProposalId, me) : 0n, d.deployId > 0n ? fc.vetoEscrow(d.deployId, me) : 0n])
    return { usdc: res[0], token: by[idx].token, escrowed: by[idx].escrowed, issueLocked, vetoLocked, isGP: d.gp.toLowerCase() === me.toLowerCase(), by }
  }

  // Event history of one sub-fund, read in block chunks and kept in memory.
  async function scanLogs(p, idx, f, toBlock) {
    const sc = state.scan[idx] || (state.scan[idx] = { next: CFG.deployBlock, events: [], ts: {}, failed: false })
    const byAddr = {}
    byAddr[f.fund.toLowerCase()] = IFACE.fund
    byAddr[f.pool.toLowerCase()] = IFACE.pool
    byAddr[f.vesting.toLowerCase()] = IFACE.vesting
    let guard = 0
    while (sc.next <= toBlock && guard++ < 60) {
      const end = Math.min(sc.next + CFG.logChunk - 1, toBlock)
      const logs = await p.getLogs({ address: [f.fund, f.pool, f.vesting], fromBlock: sc.next, toBlock: end })
      for (const lg of logs) {
        const iface = byAddr[lg.address.toLowerCase()]
        let parsed = null
        try { parsed = iface && iface.parseLog(lg) } catch (e) { parsed = null }
        if (parsed) sc.events.push({ name: parsed.name, args: parsed.args, block: lg.blockNumber, index: lg.index, tx: lg.transactionHash })
      }
      sc.next = end + 1
    }
    // NAVUpdated carries its own timestamp; other events need the block's.
    for (const ev of sc.events) if (ev.name === 'NAVUpdated') sc.ts[ev.block] = Number(ev.args[2])
    const missing = [...new Set(sc.events.filter((e) => sc.ts[e.block] === undefined).map((e) => e.block))].slice(-40)
    const blocks = await Promise.all(missing.map((b) => p.getBlock(b)))
    blocks.forEach((b, i) => { if (b) sc.ts[missing[i]] = Number(b.timestamp) })
    return sc
  }

  function buildSeries(idx) {
    const sc = state.scan[idx]
    const pts = []
    if (sc) {
      let lastNav = null
      for (const ev of sc.events) {
        const t = sc.ts[ev.block]
        if (t === undefined) continue
        if (ev.name === 'NAVUpdated') {
          lastNav = num(ev.args[0])
          pts.push({ t, nav: lastNav, price: num(ev.args[1]) })
        } else if (ev.name === 'Swapped' && lastNav !== null) {
          // average price of the trade: mUSDC per token
          const [u, tk] = ev.args[2] ? [ev.args[3], ev.args[4]] : [ev.args[4], ev.args[3]]
          if (tk > 0n) pts.push({ t, nav: lastNav, price: num((u * 10n ** 6n) / tk), side: ev.args[2] ? 1 : -1 })
        }
      }
    }
    for (const lp of state.live[idx] || []) pts.push(lp)
    pts.sort((a, b) => a.t - b.t)
    return pts.filter((p) => p.price > 0)
  }

  async function refresh(force) {
    if (!CFG.umbrella) return
    // a switch of sub-fund does not wait for a refresh of the previous one: the newer run wins (gen)
    if (state.refreshing && Date.now() - state.startedAt < 45000 && !(force && state.shown !== state.selected)) { state.pending = state.pending || force; return }
    state.refreshing = true; state.startedAt = Date.now()
    const gen = ++state.gen
    try {
      const bn = await read((p) => p.getBlockNumber())
      if (!force && bn === state.block && state.detail) return
      const funds = await read(loadUmbrella)
      if (!funds.length) throw new Error('The umbrella has no sub-funds yet.')
      if (state.selected >= funds.length) state.selected = 0
      const idx = state.selected
      const f = funds[idx]
      const [d, blk] = await Promise.all([read((p) => loadDetail(p, f)), read((p) => p.getBlock('latest'))])
      const me = await read((p) => loadMe(p, funds, d, idx))
      ;(state.fcache || (state.fcache = {}))[idx] = { detail: d, me, at: Date.now() }
      // show the key figures at once; vaults, reports and history follow
      if (idx === state.selected && gen === state.gen && (state.shown !== idx || !state.detail)) {
        state.funds = funds; state.detail = d; state.me = me; state.shown = idx
        state.block = bn; state.chainTime = Number(blk.timestamp); state.fetchedAt = Date.now()
        setNet(true); $('fatal').hidden = true; render()
      }
      let vaults = state.vaults
      try { vaults = await read((p) => loadVaults(p, funds)) } catch (e) { console.warn('PERMA: vaults not read:', e) }
      await Promise.all(funds.map((ff) => read((p) => loadReports(p, ff)).then((r) => { if (r) (state.reports || (state.reports = {}))[ff.fund] = r }, (e) => { console.warn('PERMA: reports not read:', e) })))
      try { await read((p) => scanLogs(p, idx, f, bn)); state.scan[idx].failed = false } catch (e) {
        if (state.scan[idx]) state.scan[idx].failed = true
      }
      if (idx !== state.selected || gen !== state.gen) return // selection changed or a newer refresh took over
      state.funds = funds; state.detail = d; state.me = me; state.shown = idx
      state.vaults = vaults; if (state.vsel >= vaults.length) state.vsel = 0
      state.block = bn; state.chainTime = Number(blk.timestamp); state.fetchedAt = Date.now()
      if (d.saleClosed) {
        const live = state.live[idx] || (state.live[idx] = [])
        const pts = buildSeries(idx)
        const last = pts[pts.length - 1]
        const cur = { t: state.chainTime, nav: num(d.navPerToken), price: num(d.marketPrice) }
        if (!last || Math.abs(last.nav - cur.nav) > 1e-9 || Math.abs(last.price - cur.price) > 1e-9) live.push(cur)
      }
      setNet(true)
      $('fatal').hidden = true
      render()
    } catch (e) {
      if (gen !== state.gen) return
      console.warn('PERMA: refresh failed:', e)
      setNet(false)
      if (!state.detail) {
        $('fatal').hidden = false
        $('fatal').textContent = 'Could not read from ' + CFG.network + ': ' + reason(e) + ' Retrying…'
      }
    } finally {
      if (gen === state.gen) {
        state.refreshing = false
        if (state.pending || (state.netOk && state.shown !== state.selected)) { state.pending = false; setTimeout(() => refresh(true), 0) }
        else if (state.netOk && state.funds.length) setTimeout(prefetchFunds, 800)
      }
    }
  }
  // Reads the other sub-funds in the background, so switching to them shows figures at once.
  async function prefetchFunds() {
    if (state.prefetching) return
    state.prefetching = true
    try {
      const funds = state.funds, c = state.fcache || (state.fcache = {})
      for (let i = 0; i < funds.length; i++) {
        if (i === state.selected || (c[i] && Date.now() - c[i].at < 60000)) continue
        const d = await read((p) => loadDetail(p, funds[i])), me = await read((p) => loadMe(p, funds, d, i))
        c[i] = { detail: d, me, at: Date.now() }
      }
    } catch (e) { console.warn('PERMA: prefetch failed:', e) } finally { state.prefetching = false }
  }

  function setNet(ok) {
    state.netOk = ok
    const age = state.fetchedAt ? Math.round((Date.now() - state.fetchedAt) / 1000) : 0
    const stale = age > 30
    $('netDot').className = ok && !stale ? 'ok' : 'bad'
    $('netText').textContent = (state.block ? 'block ' + state.block.toLocaleString('en-US') : CFG.network) +
      (!ok ? ' · reconnecting' : stale ? ' · ' + dur(age) + ' old' : '')
  }


  // ---------- derived data ----------
  const cmp = (n) => {
    const a = Math.abs(n)
    return a >= 1e6 ? (n / 1e6).toFixed(2) + 'M' : a >= 1e4 ? (n / 1e3).toFixed(1) + 'k' : n.toLocaleString('en-US', { maximumFractionDigits: a >= 100 ? 0 : 2 })
  }
  const px = (n) => (n == null || !isFinite(n) ? '–' : '$' + n.toFixed(4))
  const pcs = (frac, dp) => (frac == null || !isFinite(frac) ? '–' : (frac < 0 ? '−' : '+') + Math.abs(frac * 100).toFixed(dp == null ? 2 : dp) + '%')
  const gapOf = (price, nav) => Math.trunc((price / nav - 1) * 10000) / 10000 // truncated like premiumBps() in the contract
  const letter = (name) => { const w = String(name).trim().split(/\s+/); return (w[1] || w[0] || '?').charAt(0).toUpperCase() }
  const badge = (i, sm) => '<span class="badge' + (sm ? ' sm' : '') + ' r' + ((i % 3) + 1) + '">' + esc(letter(state.funds[i].name)) + '</span>'
  const cur = () => state.funds[state.selected]

  function swapsOf(idx) {
    const sc = state.scan[idx]
    if (!sc) return []
    const out = []
    for (const e of sc.events) {
      if (e.name !== 'Swapped' || sc.ts[e.block] === undefined) continue
      // Swapped(trader, to, buying, amountIn, amountOut); a vault or trading account trades as itself (to)
      const buy = e.args[2], usdc = num(buy ? e.args[3] : e.args[4]), tok = num(buy ? e.args[4] : e.args[3])
      out.push({ t: sc.ts[e.block], buy, usdc, tok, px: tok ? usdc / tok : 0, who: e.args[0], to: e.args[1], tx: e.tx, block: e.block })
    }
    return out
  }
  function marketStats() {
    const d = state.detail, idx = state.selected, t = now()
    const pts = buildSeries(idx), sw = swapsOf(idx)
    const last = d.saleClosed ? num(d.marketPrice) : null, nav = num(d.navPerToken)
    const ref = pts.filter((p) => p.t <= t - 86400).pop() || pts[0]
    const sc = state.scan[idx]
    let valAt = null
    if (sc) for (const e of sc.events) if ((e.name === 'InvestmentsMarked' || e.name === 'CapitalDeployed' || e.name === 'ProceedsReturned') && sc.ts[e.block] !== undefined) valAt = sc.ts[e.block]
    return {
      last, nav, ch: last && ref && ref.price ? last / ref.price - 1 : null,
      prem: last ? gapOf(last, nav) : null,
      vol: sw.filter((s) => s.t > t - 86400).reduce((a, s) => a + s.usdc, 0),
      mcap: last ? num(d.outstandingSupply) * last : null, valAge: valAt == null ? null : t - valAt
    }
  }

  // Write markup only when it changed: a control that is replaced under the pointer can swallow a click.
  const PUT = (id) => ({ set h(html) { const el = $(id); if (el.__h !== html) { el.innerHTML = html; el.__h = html } } })

  // ---------- top bar ----------
  const TABS = [['trade', 'Trade'], ['funds', 'Funds'], ['vaults', 'Vaults'], ['reports', 'Reports'], ['portfolio', 'Portfolio'], ['govern', 'Govern']]
  const ICON = {
    trade: '<path d="M4 19V9M9 19V5M14 19v-7M19 19V8"/>',
    funds: '<rect x="3" y="4" width="18" height="5" rx="1.5"/><rect x="3" y="11" width="18" height="5" rx="1.5"/><path d="M5 20h14"/>',
    vaults: '<rect x="3.5" y="5" width="17" height="14" rx="2"/><circle cx="12" cy="12" r="3"/><path d="M12 9v-1.5M12 16.5V15M9 12H7.5M16.5 12H15"/>',
    reports: '<path d="M6 3h9l4 4v14H6z"/><path d="M14 3v5h5M9 13h7M9 17h7"/>',
    portfolio: '<circle cx="12" cy="12" r="8.5"/><path d="M12 3.5V12l6 6"/>',
    govern: '<path d="M4 20h16M6 20V10M10 20V10M14 20V10M18 20V10M3 10l9-6 9 6z"/>'
  }
  function renderTop() {
    const tabBtn = (t, icon) => '<button data-tab="' + t[0] + '"' + (state.tab === t[0] ? ' aria-current="page"' : '') + '>' +
      (icon ? '<svg viewBox="0 0 24 24" aria-hidden="true">' + ICON[t[0]] + '</svg>' : '') + t[1] + '</button>'
    // Build, Lab and Docs: the developer pages (build.html)
    const devLinks = '<span class="navsep" aria-hidden="true"></span>' + [['build', 'Build'], ['lab', 'Lab'], ['docs', 'Docs']].map((x) => '<a class="navlink" href="build.html#' + x[0] + '">' + x[1] + '</a>').join('')
    PUT('topnav').h = TABS.map((t) => tabBtn(t, false)).join('') + devLinks
    PUT('tabs').h = TABS.map((t) => tabBtn(t, true)).join('') + '<a class="navlink" href="build.html#build"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 7l-5 5 5 5M16 7l5 5-5 5M14 4l-4 16"/></svg>Build</a>'
    document.querySelectorAll('main > section').forEach((s) => { s.hidden = s.dataset.view !== state.tab })
    $('view').classList.toggle('wide', state.tab === 'trade' || state.tab === 'reports' || state.tab === 'portfolio' || state.tab === 'vaults')
    const f = cur()
    if (f) {
      const live = f.price > 0n
      PUT('fundsel').h = '<button class="fbtn" id="fbtn" aria-haspopup="dialog" aria-expanded="' + state.fsel + '">' + badge(state.selected, true) +
        '<span class="fbt"><b>' + esc(f.symbol) + '</b><small>' + esc(f.name) + '</small></span><span class="fbp num">' +
        (live ? usd(f.price) + ' <em class="' + (Number(f.premiumBps) >= 0 ? 'up' : 'dn') + '">' + pcs(Number(f.premiumBps) / 10000) + '</em>' : 'Sale $1.00') +
        '</span><svg class="car" viewBox="0 0 12 12" aria-hidden="true"><path d="M3 4.5l3 3 3-3"/></svg></button>'
    }
    const fp = $('fpanel')
    fp.hidden = !state.fsel
    // Build the panel once per opening, then only refresh its list: rebuilding would drop the search focus.
    if (!state.fsel) { if (fp.firstChild) fp.innerHTML = '' } else if (!fp.firstChild) { fp.innerHTML = fundPanel(); placePanel() } else PUT('f-list').h = fundList()
  }
  function fundRows() {
    const q = state.fq.trim().toLowerCase(), m = state.me
    return state.funds.map((f, i) => ({ f, i })).filter(({ f, i }) =>
      (!q || (f.name + ' ' + f.symbol).toLowerCase().includes(q)) &&
      (state.ff === 'all' || (state.ff === 'live' && f.saleClosed) || (state.ff === 'ipo' && !f.saleClosed) || (state.ff === 'held' && m && m.by[i] && m.by[i].token > 0n)))
  }
  function fundList() {
    const rows = fundRows()
    if (!rows.length) return '<div class="fempty">No fund matches.</div>'
    return '<table class="ftab"><thead><tr><th class="l">Fund</th><th>Price</th><th>Vs NAV</th><th class="hm">NAV</th><th class="hm">Net assets</th><th>Status</th></tr></thead><tbody>' +
      rows.map(({ f, i }) => '<tr data-fund="' + i + '" class="' + (i === state.selected ? 'on' : '') + '"><td class="l"><span class="fname">' + badge(i, true) + '<span><b>' + esc(f.symbol) +
        '</b><small>' + esc(f.name) + '</small></span></span></td><td>' + (f.price > 0n ? usd(f.price) : '–') + '</td><td class="' + (Number(f.premiumBps) < 0 ? 'dn' : 'up') + '">' +
        (f.price > 0n ? pcs(Number(f.premiumBps) / 10000) : '–') + '</td><td class="hm">' + usd(f.nav) + '</td><td class="hm">' + amt(f.netAssets) + '</td><td><span class="fst ' +
        (f.saleClosed ? 'live">Live' : 'ipo">Sale open') + '</span></td></tr>').join('') + '</tbody></table>'
  }
  function fundPanel() {
    const m = state.me
    const n = (id) => state.funds.filter((f, i) => id === 'all' || (id === 'live' && f.saleClosed) || (id === 'ipo' && !f.saleClosed) || (id === 'held' && m && m.by[i] && m.by[i].token > 0n)).length
    return '<div class="fpanel" role="dialog" aria-label="Choose a fund"><div class="fptop"><label class="fsearch"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/></svg>' +
      '<input id="f-q" autocomplete="off" spellcheck="false" placeholder="Search funds" value="' + esc(state.fq) + '" aria-label="Search funds"></label><div class="fchips" role="group" aria-label="Filter">' +
      [['all', 'All'], ['live', 'Live'], ['ipo', 'Sale open'], ['held', 'Held']].map((c) => '<button aria-pressed="' + (state.ff === c[0]) + '" data-ff="' + c[0] + '">' + c[1] + ' <span>' + n(c[0]) + '</span></button>').join('') +
      '</div></div><div id="f-list" class="flist">' + fundList() + '</div><div class="fpfoot"><span><kbd>Esc</kbd> close</span><span class="grow"></span><span>Each fund is a separate contract with its own token, vault and Uniswap v4 pool.</span></div></div>'
  }
  function placePanel() {
    const el = document.querySelector('.fpanel'), btn = $('fbtn')
    if (!el || !btn) return
    const r = btn.getBoundingClientRect(), w = Math.min(760, window.innerWidth - 24)
    el.style.width = w + 'px'; el.style.right = 'auto'
    el.style.left = Math.max(12, Math.min(r.left, window.innerWidth - w - 12)) + 'px'
    el.style.top = (r.bottom + 8) + 'px'
  }

  // ---------- Trade ----------
  const RANGES = { '5m': 300, '15m': 900, '1H': 3600, '6H': 21600, '1D': 86400, 'All': Infinity }
  let candleData = null
  function candles() {
    const idx = state.selected, pts = buildSeries(idx)
    if (!pts.length) return null
    const t1 = Math.max(now(), pts[pts.length - 1].t)
    let t0 = RANGES[state.range] === Infinity ? pts[0].t : t1 - RANGES[state.range]
    if (t1 - t0 < 120) t0 = t1 - 120
    const N = 40, step = (t1 - t0) / N, sw = swapsOf(idx), out = []
    const prev = pts.filter((p) => p.t < t0).pop() || pts[0]
    let pc = prev.price, pn = prev.nav, j = 0, k = 0
    while (j < pts.length && pts[j].t < t0) j++
    while (k < sw.length && sw[k].t < t0) k++
    for (let i = 0; i < N; i++) {
      const a = t0 + i * step, b = a + step, lastOne = i === N - 1
      let o = pc, h = pc, l = pc, c = pc, nav = pn, v = 0, n = 0
      while (j < pts.length && (pts[j].t < b || lastOne)) { c = pts[j].price; h = Math.max(h, c); l = Math.min(l, c); nav = pts[j].nav; j++; n++ }
      while (k < sw.length && (sw[k].t < b || lastOne)) { v += sw[k].usdc; k++ }
      out.push({ t: a, o, h, l, c, nav, v, n, pre: b <= pts[0].t })
      pc = c; pn = nav
    }
    return { cs: out, t0, t1 }
  }
  function ohlc(c, label) {
    return '<span>' + esc(label) + '</span><span>O <b>' + c.o.toFixed(4) + '</b></span><span>H <b>' + c.h.toFixed(4) + '</b></span><span>L <b>' + c.l.toFixed(4) +
      '</b></span><span>C <b>' + c.c.toFixed(4) + '</b></span><span class="tnavk">NAV <b>' + c.nav.toFixed(4) + '</b></span><span>Vol <b>' + cmp(c.v) + '</b></span>'
  }
  function renderChart() {
    const d = state.detail
    PUT('trng').h = Object.keys(RANGES).map((r) => '<button aria-pressed="' + (state.range === r) + '" data-range="' + r + '">' + r + '</button>').join('')
    const cd = candleData = d.saleClosed ? candles() : null
    if (!cd && !d.saleClosed) {
      const sp = Number((d.sold * 10000n) / SALE_CAP) / 100, pol = d.sold / 20n
      PUT('tohlc').h = ''
      PUT('chartBox').h = '<div class="salebox"><div class="salebig">' + amt(d.sold) + '<small> of 9,500,000 ' + esc(d.symbol) + ' sold · ' + sp.toFixed(1) + '%</small></div>' +
        '<div class="meter"><i class="infoc" style="width:' + Math.min(100, sp) + '%"></i></div><ol class="salesteps">' +
        '<li><b>Primary sale.</b> Investors buy new tokens from the fund at a fixed $1.00. The money goes into the vault.</li>' +
        '<li><b>Close.</b> The GP closes the sale, or it sells out. 5% of the sale cash becomes fund-owned liquidity' +
        (d.sold > 0n ? ': at today\'s level ' + amt(pol) + ' mUSDC of bids below NAV.' : '.') + '</li>' +
        '<li><b>Market.</b> A Uniswap v4 pool opens at $1.00: the fund puts 5% of the sale cash and tokens of equal value in it (75% between $0.80 and $1.25, 25% from $0.20 to $5.00), anyone can add liquidity next to it, and in the amount holders approve the fund offers new tokens just above the price. No NAV anchor: the pool price is the market. Trades and the NAV line appear here.</li></ol></div>'
      return
    }
    if (!cd) { PUT('chartBox').h = '<p class="note">Loading price history…</p>'; return }
    const cs = cd.cs.filter((c) => !c.pre)
    const W = 860, H = 380, padR = 62, top = 14, ph = 280, vh = 56, gap = 12, N = cd.cs.length, iw = W - padR - 8, cw = iw / N
    let lo = Math.min(...cs.map((c) => Math.min(c.l, c.nav))), hi = Math.max(...cs.map((c) => Math.max(c.h, c.nav)))
    if (hi - lo < 0.02) { lo -= 0.02; hi += 0.02 }
    const pad = (hi - lo) * 0.08; lo -= pad; hi += pad
    const Y = (v) => top + (1 - (v - lo) / (hi - lo)) * ph, X = (i) => 4 + i * cw
    const vmax = Math.max(...cs.map((c) => c.v), 1), v0 = top + ph + gap
    let g = ''
    for (let i = 0; i <= 4; i++) {
      const v = lo + ((hi - lo) * i) / 4, y = Y(v)
      g += '<line class="tg" x1="0" x2="' + (W - padR) + '" y1="' + y + '" y2="' + y + '"/><text class="tl" x="' + (W - padR + 6) + '" y="' + (y + 4) + '">' + v.toFixed(3) + '</text>'
    }
    const multi = cd.t1 - cd.t0 > 86400
    for (let i = 0; i <= 3; i++) {
      const t = cd.t0 + ((cd.t1 - cd.t0) * i) / 3
      g += '<text class="tl" x="' + (4 + (iw * i) / 3) + '" y="' + (H - 2) + '" text-anchor="' + (i === 0 ? 'start' : i === 3 ? 'end' : 'middle') + '">' + esc(clock(t, multi)) + '</text>'
    }
    let navPath = '', body = ''
    cd.cs.forEach((c, i) => {
      if (c.pre) return
      const x = X(i), mid = x + cw / 2, up = c.c >= c.o
      const y1 = Y(Math.max(c.o, c.c)), hgt = Math.max(1.2, Math.abs(Y(c.o) - Y(c.c)))
      navPath += (navPath ? ' L' : 'M') + mid + ',' + Y(c.nav)
      body += '<g class="tc ' + (up ? 'up' : 'dn') + '" data-c="' + i + '"><line x1="' + mid + '" x2="' + mid + '" y1="' + Y(c.h) + '" y2="' + Y(c.l) + '"/>' +
        '<rect x="' + (x + cw * 0.18) + '" y="' + y1 + '" width="' + (cw * 0.64) + '" height="' + hgt + '"/>' +
        (c.v > 0 ? '<rect class="vb" x="' + (x + cw * 0.18) + '" y="' + (v0 + vh - (c.v / vmax) * vh) + '" width="' + (cw * 0.64) + '" height="' + ((c.v / vmax) * vh) + '"/>' : '') +
        '<rect class="hit" x="' + x + '" y="' + top + '" width="' + cw + '" height="' + (ph + gap + vh) + '"/></g>'
    })
    const lastC = cs[cs.length - 1], yl = Y(lastC.c), upL = lastC.c >= lastC.nav
    PUT('chartBox').h = '<svg id="chart" class="tsvg" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Market price candles and NAV per token">' + g + body +
      '<path class="tnav" d="' + navPath + '"/><line class="tlast" x1="0" x2="' + (W - padR) + '" y1="' + yl + '" y2="' + yl + '"/>' +
      '<rect class="ttag ' + (upL ? 'up' : 'dn') + '" x="' + (W - padR + 1) + '" y="' + (yl - 8) + '" width="' + (padR - 2) + '" height="16" rx="3"/><text class="ttagt" x="' + (W - padR + 6) + '" y="' + (yl + 4) + '">' + lastC.c.toFixed(4) + '</text></svg>'
    PUT('tohlc').h = ohlc(lastC, 'now')
  }
  function chartHover(e) {
    const g = e.target.closest && e.target.closest('.tc')
    document.querySelectorAll('#chart .tc.hov').forEach((x) => x.classList.remove('hov'))
    if (!candleData) return
    if (!g) { const cs = candleData.cs.filter((c) => !c.pre); PUT('tohlc').h = ohlc(cs[cs.length - 1], 'now'); return }
    g.classList.add('hov')
    const c = candleData.cs[Number(g.dataset.c)]
    PUT('tohlc').h = ohlc(c, clock(c.t, candleData.t1 - candleData.t0 > 86400))
  }

  function renderHead() {
    const d = state.detail, f = cur(), s = marketStats()
    const cell = (k, v, cls) => '<div><span>' + k + '</span><b' + (cls ? ' class="' + cls + '"' : '') + '>' + v + '</b></div>'
    const mkt = '<button class="tmkt" data-open-funds="1" aria-label="Choose a fund">' + badge(state.selected) + '<span><b>' + esc(d.symbol) + '</b><small>' + esc(f.name) +
      '</small></span><svg viewBox="0 0 12 12" aria-hidden="true"><path d="M3 4.5l3 3 3-3"/></svg></button><div class="tstats">'
    if (!d.saleClosed) {
      PUT('thead').h = mkt + cell('Status', 'Primary sale') + cell('Issue price', '$1.0000') + cell('Sold', cmp(num(d.sold))) + cell('Sale cap', '9.50M') +
        cell('NAV per token', px(s.nav)) + cell('Vault cash', '$' + cmp(num(d.vaultCash))) + cell('Market', 'opens when the sale closes') + '</div>'
      return
    }
    PUT('thead').h = mkt +
      cell('Last', px(s.last), s.ch == null || s.ch >= 0 ? 'up' : 'dn') +
      cell('24h change', pcs(s.ch), s.ch == null || s.ch >= 0 ? 'up' : 'dn') +
      cell('NAV per token', px(s.nav)) +
      cell('Vs NAV', pcs(s.prem), s.prem == null || s.prem >= 0 ? 'up' : 'dn') +
      cell('24h volume', '$' + cmp(s.vol)) +
      cell('Market value', s.mcap == null ? '–' : '$' + cmp(s.mcap)) +
      cell('Vault cash', '$' + cmp(num(d.vaultCash))) +
      cell('Last GP valuation', s.valAge == null ? '–' : dur(s.valAge) + ' ago') + '</div>'
  }

  function renderBook() {
    const d = state.detail, me = state.account
    PUT('tpane').h = [['book', 'Pool depth'], ['trades', 'Trades']].map((p) => '<button aria-pressed="' + (state.pane === p[0]) + '" data-pane="' + p[0] + '">' + p[1] + '</button>').join('')
    const body = PUT('tbookBody')
    if (state.pane === 'trades') {
      const t = swapsOf(state.selected).slice(-28).reverse()
      body.h = t.length ? '<div class="bh"><span>Price</span><span>Size (' + esc(d.symbol) + ')</span><span>Time</span></div>' + t.map((x) => '<div class="tr ' + (x.buy ? 'bid' : 'ask') + '"><span class="p">' + x.px.toFixed(4) +
        '</span><span>' + cmp(x.tok) + (me && x.who.toLowerCase() === me.toLowerCase() ? ' <em>you</em>' : '') + '</span><span>' + esc(clock(x.t)) + '</span></div>').join('')
        : '<div class="bempty">No trades yet</div>'
      return
    }
    if (!d.saleClosed) { body.h = '<div class="bempty">The pool opens when the sale closes</div>'; return }
    const nav = num(d.navPerToken), P0 = num(d.marketPrice), dp = d.depth, sym = esc(d.symbol)
    const prem = nav > 0 ? (P0 / nav - 1) * 100 : 0
    // A pool has no order list: depth is read by quoting it at sizes that follow what each side holds (fee included).
    const mx = Math.max(1e-9, ...dp.bids.map((r) => num(r.sz)), ...dp.asks.map((r) => num(r.sz)))
    const row = (r, side) => { const px = num(r.px), q = num(r.sz), imp = P0 ? (px / P0 - 1) * 100 : 0
      return '<div class="pd-dr ' + side + '" title="' + (side === 'ask' ? 'Buy ' : 'Sell ') + esc(amt(r.sz)) + ' ' + sym + ' for ' + esc(amt(r.usdc)) + ' mUSDC, fee included">' +
        '<i style="width:' + Math.max(2, (q / mx) * 100).toFixed(1) + '%"></i><span class="p">' + px.toFixed(4) + '</span><span>' + cmp(q) + '</span><span>' + cmp(num(r.usdc)) + '</span><span class="pd-im">' + (imp >= 0 ? '+' : '') + imp.toFixed(2) + '%</span></div>' }
    const side = (label, v, unit, cls) => '<div class="pd-dside ' + cls + '"><span>' + label + '</span><b>' + cmp(num(v)) + ' ' + unit + '</b></div>'
    const fundPos = d.positions.filter((x) => x.isFund), others = d.positions.filter((x) => !x.isFund)
    body.h = '<div class="pd-dh"><span>Avg price</span><span>' + sym + '</span><span>mUSDC</span><span>vs pool</span></div>' +
      side('Sellers above the price', dp.sideT || 0n, sym, 'ask') +
      '<div class="pd-dasks">' + (dp.asks.length ? dp.asks.slice().reverse().map((r) => row(r, 'ask')).join('') : '<div class="bempty">Nothing to buy: no tokens above the price</div>') + '</div>' +
      '<div class="pd-dmid"><span class="pd-dpx">' + P0.toFixed(4) + '</span><span class="pd-dl">pool</span><span class="pd-dnav">NAV ' + nav.toFixed(4) + '</span><span class="' + (prem >= 0 ? 'up' : 'dn') + '">' + (prem >= 0 ? '+' : '') + prem.toFixed(2) + '%</span></div>' +
      '<div class="pd-dbids">' + (dp.bids.length ? dp.bids.map((r) => row(r, 'bid')).join('') : '<div class="bempty">Nothing to sell into: no mUSDC below the price</div>') + '</div>' +
      side('Buyers below the price', dp.sideU || 0n, 'mUSDC', 'bid') +
      '<p class="bfoot">Uniswap v4 pool, 0.30% fee, no NAV anchor. Each row is the average price of buying or selling that size now, fee included; sizes follow the liquidity on each side. ' +
      'Fund liquidity: ' + amt(d.polCash) + ' mUSDC and ' + amt(d.polTokens) + ' ' + sym + ' in ' + fundPos.length + ' range' + (fundPos.length === 1 ? '' : 's') + ', locked' +
      (others.length ? '; ' + others.length + ' other position' + (others.length === 1 ? '' : 's') : '') + '. Add your own under Trade → Liquidity.</p>'
  }

  function renderBottom() {
    const d = state.detail, m = state.me, f = cur()
    const mineOpen = d.myPositions || []
    const tabs = [['balances', 'Balances'], ['orders', 'Liquidity' + (mineOpen.length ? ' (' + mineOpen.length + ')' : '')], ['mine', 'Trade history'], ['treasury', 'Treasury'], ['markets', 'Markets']]
    PUT('ttabs').h = tabs.map((t) => '<button aria-pressed="' + (state.ttab === t[0]) + '" data-ttab="' + t[0] + '">' + t[1] + '</button>').join('')
    let h = ''
    if (state.ttab === 'balances') {
      if (!m) h = '<p class="note">Connect a wallet to see its balances.</p>'
      else {
        h = '<table class="tt"><thead><tr><th class="l">Asset</th><th>Balance</th><th>Locked in vote</th><th>Price</th><th>Value at market</th><th>NAV</th><th>Value at NAV</th><th></th></tr></thead><tbody>' +
          '<tr><td class="l"><b>mUSDC</b> <small>test money</small></td><td>' + amt(m.usdc) + '</td><td>–</td><td>1.0000</td><td>$' + amt(m.usdc) + '</td><td>–</td><td>–</td><td></td></tr>' +
          state.funds.map((x, i) => { const b = m.by[i]; if (!b || (b.token === 0n && b.escrowed === 0n)) return ''
            const all = num(b.token + b.escrowed), p = num(x.price), nv = num(x.nav)
            return '<tr><td class="l"><b>' + esc(x.symbol) + '</b> <small>' + esc(x.name) + '</small></td><td>' + amt(b.token) + '</td><td>' + (b.escrowed > 0n ? amt(b.escrowed) : '–') + '</td><td>' +
              (p ? p.toFixed(4) : '–') + '</td><td>' + (p ? '$' + cmp(all * p) : '–') + '</td><td>' + nv.toFixed(4) + '</td><td>$' + cmp(all * nv) + '</td><td><button class="tlink" data-go="trade" data-fund="' + i + '">Trade</button></td></tr>' }).join('') + '</tbody></table>'
        if (!m.by.some((b) => b.token > 0n || b.escrowed > 0n)) h += '<p class="note">No fund tokens in this wallet yet.</p>'
      }
    } else if (state.ttab === 'orders') {
      h = mineOpen.length ? '<table class="tt"><thead><tr><th class="l">Position</th><th>Range</th><th>vs pool</th><th>mUSDC now</th><th>' + esc(d.symbol) + ' now</th><th></th></tr></thead><tbody>' +
        mineOpen.map((o) => { const inRange = d.marketPrice >= o.low && d.marketPrice < o.high
          return '<tr><td class="l">#' + o.pos + '</td><td>' + num(o.low).toFixed(4) + ' – ' + num(o.high).toFixed(4) + '</td><td>' + (inRange ? '<span class="pill">in range</span>' : d.marketPrice < o.low ? 'above' : 'below') + '</td><td>' + amt(o.usdc) + '</td><td>' + amt(o.tokens) +
            '</td><td><span data-a="lpcollect"><input type="hidden" data-k="pos" value="' + o.pos + '"><button class="tlink go">Collect fees</button></span> <span data-a="lpremove"><input type="hidden" data-k="pos" value="' + o.pos + '"><button class="tlink go">Remove</button></span></td></tr>' }).join('') +
        '</tbody></table><p class="note">Your ranges in the pool. A range below the price holds mUSDC and buys as the price falls through it; one above holds tokens and sells as it rises. Each earns the 0.30% fee on trades through it. Removing pays out at once, fees included.</p>'
        : '<p class="note">' + (state.account ? 'No liquidity of this wallet in the ' + esc(d.symbol) + ' pool. Trade → Liquidity adds a range; a liquidity vault runs ranges for you. A pool has no resting orders: every trade fills at once or not at all.' : 'Connect a wallet to see its liquidity.') + '</p>'
    } else if (state.ttab === 'mine') {
      const me = state.account, acct = state.tk && state.tk.acct ? state.tk.acct.toLowerCase() : '-'
      const t = me ? swapsOf(state.selected).filter((x) => x.who.toLowerCase() === me.toLowerCase() || x.to.toLowerCase() === me.toLowerCase() || x.to.toLowerCase() === acct).reverse() : []
      h = t.length ? '<table class="tt"><thead><tr><th class="l">Time</th><th class="l">Side</th><th>Price</th><th>Size (' + esc(d.symbol) + ')</th><th>mUSDC</th><th>For</th><th></th></tr></thead><tbody>' +
        t.map((x) => '<tr><td class="l">' + esc(clock(x.t, true)) + '</td><td class="l ' + (x.buy ? 'up' : 'dn') + '">' + (x.buy ? 'Buy' : 'Sell') + '</td><td>' + x.px.toFixed(4) + '</td><td>' + cmp(x.tok) + '</td><td>' + cmp(x.usdc) +
          '</td><td>' + (x.to.toLowerCase() === me.toLowerCase() ? 'wallet' : short(x.to)) + '</td><td><a target="_blank" rel="noopener" href="' + esc(CFG.explorer) + '/tx/' + esc(x.tx) + '">tx</a></td></tr>').join('') + '</tbody></table>'
        : '<p class="note">' + (me ? 'No trades of this wallet in ' + esc(d.symbol) + ' yet. Trades routed through other Uniswap tools are not listed here.' : 'Connect a wallet to see its trades.') + '</p>'
    } else if (state.ttab === 'treasury') {
      const r = (k, v) => '<tr><td class="l">' + k + '</td><td class="l">' + v + '</td></tr>'
      h = '<table class="tt kv"><tbody>' + r('Vault cash', amt(d.vaultCash) + ' mUSDC') + r('Fund-owned liquidity in the pool', amt(d.polTokens) + ' ' + esc(d.symbol) + ' + ' + amt(d.polCash) + ' mUSDC at today\'s price, cannot be withdrawn') +
        r('Invested value', amt(d.investedValue) + ' mUSDC <span class="pill warn">GP-reported</span>') + r('Pool fees held', amt(d.surplus) + ' mUSDC from the pool fees the fund\'s liquidity earns, inside vault cash; pays for buybacks only, the fund pays no dividends') +
        r('Approved issuance', d.issuanceApproved > 0n ? amt(d.issuanceApproved) + ' ' + esc(d.symbol) + ' approved; the GP offers them in the pool just above the price, only while it is at or above NAV' : d.issuanceVoteActive ? 'vote running on ' + esc(voteWhat(d)) : 'none: holders have approved no new tokens') +
        r('Fee tranches minted', trN(d)) + '</tbody></table><p class="note">The rules and the buttons that anyone can press are under Funds › Rules.</p>'
    } else {
      h = '<table class="tt"><thead><tr><th class="l">Fund</th><th>Price</th><th>Vs NAV</th><th>NAV</th><th>Net assets</th><th class="l">Status</th><th></th></tr></thead><tbody>' +
        state.funds.map((x, i) => '<tr><td class="l"><b>' + esc(x.symbol) + '</b> <small>' + esc(x.name) + '</small></td><td>' + (x.price > 0n ? num(x.price).toFixed(4) : '–') + '</td><td class="' + (Number(x.premiumBps) < 0 ? 'dn' : 'up') + '">' +
          (x.price > 0n ? pcs(Number(x.premiumBps) / 10000) : '–') + '</td><td>' + num(x.nav).toFixed(4) + '</td><td>' + amt(x.netAssets) + '</td><td class="l">' + (x.saleClosed ? 'Live' : 'Sale open') +
          '</td><td><button class="tlink" data-go="trade" data-fund="' + i + '">' + (i === state.selected ? 'Selected' : 'Trade') + '</button></td></tr>').join('') + '</tbody></table>'
    }
    PUT('tbody').h = h
  }

  function renderIpo() {
    const d = state.detail, m = state.me
    const p = Number((d.sold * 10000n) / SALE_CAP) / 100
    PUT('ipoStatus').h = '<p class="lead">New tokens from the fund at a fixed $1.00. No capital calls later. When the sale closes, 5% of the sale cash and new tokens of equal value become the fund\'s liquidity in a Uniswap v4 pool. The market opens at $1.00; new tokens need a holder vote.</p>' +
      '<div class="qrow"><span>Price</span><span>$1.0000</span></div><div class="qrow"><span>Sold</span><span>' + amt(d.sold) + ' of 9,500,000 (' + p.toFixed(1) + '%)</span></div><div class="meter"><i class="infoc" style="width:' + Math.min(100, p) + '%"></i></div>'
    const acct2 = m ? '<div class="qrow"><span>mUSDC</span><span>' + amt(m.usdc) + '</span></div><div class="qrow"><span>' + esc(d.symbol) + '</span><span>' + amt(m.token) + '</span></div>'
      : '<div class="qrow"><span>' + (window.ethereum ? 'Connect a wallet to buy' : 'Read-only: no wallet in this browser') + '</span><span></span></div>'
    PUT('oacct2').h = acct2 + signLine()
  }

  // ---------- Funds ----------
  function renderFunds() {
    PUT('funds').h = state.funds.map((f, i) => '<button class="row" data-i="' + i + '"' + (i === state.selected ? ' aria-current="true"' : '') + '>' + badge(i) +
      '<span class="grow"><span class="t">' + esc(f.name) + '</span> ' + (f.saleClosed ? '<span class="pill live">Live</span>' : '<span class="pill ipo">Sale open</span>') +
      (i === state.selected ? ' <span class="pill okp">selected</span>' : '') + '<br><span class="d num">' + esc(f.symbol) + ' · NAV ' + usd(f.nav) + ' · net assets ' + amt(f.netAssets) + ' mUSDC</span></span>' +
      '<span class="r"><span class="t num">' + (f.price > 0n ? usd(f.price) : '$1.0000') + '</span><br><span class="d ' + (f.price > 0n && Number(f.premiumBps) < -300 ? 'down' : 'mut') + '">' +
      (f.price > 0n ? pcs(Number(f.premiumBps) / 10000) + ' vs NAV' : 'issue price') + '</span></span></button>').join('')
    const d = state.detail, f = cur()
    $('fundTitle').textContent = f.name
    PUT('fundIds').h = d ? 'fund ' + link(f.fund) + ' · GP ' + link(d.gp) : ''
    PUT('subSeg').h = [['overview', 'Overview'], ['rules', 'Rules'], ['manager', 'Manager']].map((s) => '<button aria-pressed="' + (state.sub === s[0]) + '" data-sub-tab="' + s[0] + '">' + s[1] + '</button>').join('')
    document.querySelectorAll('[data-sub]').forEach((el) => { el.hidden = el.dataset.sub !== state.sub })
  }
  const cell = (k, v, s) => '<div><div class="k">' + k + '</div><div class="v">' + v + '</div><div class="s">' + (s || '&nbsp;') + '</div></div>'
  function renderKpis() {
    const d = state.detail, s = esc(d.symbol), open = d.saleClosed
    const share = d.netAssets > 0n ? Number((d.investedValue * 10000n) / d.netAssets) / 100 : 0
    PUT('kpis').h =
      cell('NAV per token', usd(d.navPerToken), d.netAssets === 0n ? 'no assets yet: the $1.00 issue price' : 'net assets / outstanding supply') +
      cell('Market price', open ? usd(d.marketPrice) : '–', open ? gapText(Number(d.premiumBps)) + ' vs NAV' : 'market opens when the sale closes') +
      '<div class="clk" data-nachart="1" role="button" tabindex="0" title="Show how net assets developed"><div class="k">Net assets</div><div class="v">' + amt(d.netAssets) + '</div><div class="s">mUSDC · <span class="nalink">history ↗</span></div></div>' +
      cell('Vault cash', amt(d.vaultCash), 'mUSDC, read on-chain') +
      cell('Invested value', amt(d.investedValue), '<span class="pill warn">GP-reported</span> ' + share.toFixed(1) + '% of net assets') +
      cell('Outstanding supply', amt(d.outstandingSupply), s + ', excl. the fund\'s tokens in the pool') +
      cell('Fund liquidity in the pool', open ? amt(d.polTokens) + ' / ' + amt(d.polCash) : '–', open ? s + ' / mUSDC at today\'s price' : 'placed when the sale closes') +
      cell('Fund-owned liquidity', open ? amt(d.polTokens) + ' / ' + amt(d.polCash) : '–', open ? s + ' / mUSDC, cannot be withdrawn' : 'created when the sale closes')
  }
  const gapText = (bps) => (bps < 0 ? 'discount ' : 'premium ') + pct(Math.abs(bps))

  // One entry per rule: [state of the lamp, status html]. 'off' = needs attention or can be acted on now.
  const addonWhy = (d) => !d.addons ? 'This fund runs on an earlier contract without add-ons.' : !d.saleClosed ? 'Possible after the sale closes.' : ''
  // a proposal name is 'company · sector · deal', optionally followed by ' | ' and a description of the company
  const splitName = (s) => { s = s || ''; const i = s.indexOf(' | '); return i < 0 ? [s, ''] : [s.slice(0, i), s.slice(i + 3)] }
  // the description may end with the company's figures in braces: {rev:2100000,ebitda:310000,...}
  const FIN_KEYS = { pct: 'Share acquired', rev: 'Revenue', ebitda: 'EBITDA', ni: 'Net income', debt: 'Net debt', staff: 'Employees', yr: 'Fiscal year' }
  const parseDesc = (s) => { const m = /\s*\{((?:[a-z]+:-?[\d.]+,?)+)\}\s*$/.exec(s || ''); if (!m) return [s || '', null]
    const o = {}; for (const kv of m[1].split(',')) { const [k, v] = kv.split(':'); if (k && FIN_KEYS[k] && isFinite(Number(v))) o[k] = Number(v) } return [(s || '').slice(0, m.index).trim(), o] }
  const finText = (o) => o ? '{' + Object.keys(FIN_KEYS).filter((k) => o[k] != null && o[k] !== '' && isFinite(o[k]) && (k === 'debt' || o[k] > 0)).map((k) => k + ':' + (k === 'pct' ? Math.round(o[k] * 100) / 100 : Math.round(o[k]))).join(',') + '}' : ''
  // key figures and the multiples the price implies (enterprise value = price + net debt)
  function finHtml(o, price) {
    if (!o || !Object.keys(o).length) return ''
    const f = (l, v, hi) => v ? '<div class="pkf' + (hi ? ' hi' : '') + '"><span>' + l + '</span><b>' + v + '</b></div>' : ''
    // the price buys pct% of the shares: the whole company's equity is price / share, enterprise value adds net debt
    const pc = o.pct > 0 && o.pct <= 100 ? o.pct : 100, eq = price ? price / (pc / 100) : 0, ev = eq ? eq + (o.debt || 0) : 0
    return '<div class="pkfs">' + f('Share acquired', o.pct ? pc + '%' + (pc < 50 ? ' · minority' : pc < 100 ? ' · majority' : ' · all') : '', true) + f('Value of 100%', price && pc < 100 ? fM(eq) : '', true) + f('Revenue', o.rev ? fM(o.rev) : '') + f('EBITDA', o.ebitda ? fM(o.ebitda) : '') + f('EBITDA margin', o.rev && o.ebitda ? Math.round((o.ebitda / o.rev) * 100) + '%' : '') +
      f('Net income', o.ni ? fM(o.ni) : '') + f('Net debt', o.debt != null && o.debt !== 0 ? fM(o.debt) : '') + f('EV / EBITDA', ev && o.ebitda ? (ev / o.ebitda).toFixed(1) + '×' : '', true) +
      f('Equity / revenue', eq && o.rev ? (eq / o.rev).toFixed(2) + '×' : '', true) + f('Employees', o.staff ? String(o.staff) : '') + f('Figures for', o.yr ? 'FY ' + o.yr : '') + '</div>'
  }
  const voteWhat = (d) => { const k = Number(d.issueKind), x = d.addons, nm = x && x.name ? splitName(x.name)[0] : ''
    return k === 2 ? 'add the module ' + (nm ? '"' + nm + '" ' : '') + '(' + short(x ? x.target : '') + ')'
      : k === 3 ? 'add-on acquisition ' + (nm ? '"' + nm + '" ' : '') + 'for ' + amt(d.issueProposed) + ' mUSDC to ' + short(x ? x.target : '')
      : amt(d.issueProposed) + (k === 1 ? ' mUSDC from the surplus for a buyback' : ' new ' + d.symbol) }
  const RULES = [
    { k: 'sale', t: 'Primary sale', p: 'Fixed $1.00 per token, hard cap of 9,500,000 tokens. The GP can close the sale at any time once at least 100 tokens are sold; once it is sold out, anyone can close it. Closing opens the market.', act: 'close' },
    { k: 'pol', t: 'The pool: the fund\'s liquidity', p: 'At the close the fund creates a plain Uniswap v4 pool (token/mUSDC, 0.30% fee, no hook) at $1.00 and puts in 5% of the sale cash plus new tokens of equal value: 75% concentrated between $0.80 and $1.25, 25% as a backstop from $0.20 to $5.00. The fund has no function to take it out. Anyone can add liquidity next to it, in any range, and earns the same fee. There is no NAV anchor: the price is what buyers and sellers make it, and the fund\'s liquidity trades with them.', act: 'poolfees' },
    { k: 'buyback', t: 'Surplus: buybacks only, no dividends', p: 'The pool fees the fund\'s liquidity earns go into a surplus pot (anyone can collect them; fee tokens are burned). The GP cannot invest the pot. Its only use is a buyback: the GP proposes one and holders approve it by vote (more than 50% of eligible supply). A buyback runs only while the pool is below NAV, at most NAV per token on average, and the tokens bought are burned, which lifts NAV per token for everyone who holds. The fund pays no dividends: what it earns stays in it and shows in NAV per token.' },
    { k: 'followon', t: 'New issuance', p: 'New tokens only in the amount holders approved by vote (the GP proposes, more than 50% of eligible supply says yes), at most 10% of eligible supply per vote and 20% of outstanding supply per year. The GP offers them in a range of about 6% just above the pool price, and only while the pool is at or above NAV: buyers take them as they lift the price, never below it. The mUSDC raised goes into the vault, unsold tokens are burned. An approval lapses after a quarter year.' },
    { k: 'fee', t: 'Management fee', p: (d) => 'Once per year, one tranche: 2% of the initial supply in new tokens. The first is due one year after the sale closes, each next one a year after the one before; a year that was not minted on time can be minted later, never more than one tranche per year. Anyone can mint a due tranche; it goes straight to the GP wallet, with no vesting and no lock-up. No end date' + (d && d.feeCap != null ? ' in the current contract; this fund runs on an older one that stops after ' + d.feeCap + ' tranches.' : '. The amount is fixed in tokens, so it shrinks as a share when new tokens are issued.'), act: 'fee' },
    { k: 'gov', t: 'Manager and votes', p: 'The GP manages the fund for good; holders cannot replace him (decision of 2 Dec 2026). He can move his role to a new wallet in two steps: propose, then accept from the new wallet. Holders vote by locking tokens until the vote ends; the GP cannot vote. Eligible supply leaves out the GP\'s wallet (his fee tokens included) and the fund\'s own tokens in the pool. One vote runs at a time.' },
    { k: 'deploy', t: 'Capital deployment', p: 'The GP announces each investment first: at most 25% of net assets and no more than the free vault cash, one at a time. The cash leaves after one voting period; holders with more than a third of eligible supply can veto it in that time and get their tokens back afterwards (security audit, issue #1). Exit proceeds and income come back into the vault and stay invested; nothing is paid out automatically.' },
    { k: 'trust', t: 'Trust assumption', p: 'The value of off-chain investments is reported by the GP. It is the one input that is not verified on-chain. Revaluations, and proceeds that do not match the value they replace, move it by at most 20% of net assets per voting period, so a large write-down or write-up shows over several periods (security audit, issue #1). Quarterly report files are anchored by hash, so a later change to a file is visible.' }
  ]
  function ruleStatus(k) {
    const d = state.detail, t = now(), s = esc(d.symbol)
    if (k === 'sale') {
      const p = Number((d.sold * 10000n) / SALE_CAP) / 100
      const bar = '<div class="meter"><i style="width:' + Math.min(100, p) + '%"></i></div>'
      return d.saleClosed ? ['ok', '<span class="pill">closed</span> <span class="num">' + amt(d.sold) + '</span> sold (' + p.toFixed(1) + '% of cap)' + bar]
        : ['off', '<span class="pill ipo">open</span> <span class="num">' + amt(d.sold) + '</span> sold (' + p.toFixed(1) + '% of cap)' + bar]
    }
    if (k === 'pol') {
      if (!d.saleClosed) return ['idle', 'Created when the sale closes']
      const others = (d.positions || []).filter((x) => !x.isFund), oU = others.reduce((a, x) => a + x.usdc, 0n), oT = others.reduce((a, x) => a + x.tokens, 0n)
      return ['ok', 'Fund: <span class="num">' + amt(d.polCash) + '</span> mUSDC and <span class="num">' + amt(d.polTokens) + '</span> ' + s + ' in the pool at today\'s price (' + (d.netAssets > 0n ? (Number((d.polCash * 10000n) / d.netAssets) / 100).toFixed(2) : '0') + '% of net assets in mUSDC)' +
        '<br>Other providers: <span class="num">' + amt(oU) + '</span> mUSDC and <span class="num">' + amt(oT) + '</span> ' + s + ' in ' + others.length + ' position(s) · pool price <span class="num">' + usd(d.marketPrice) + '</span>, ' + gapText(Number(d.premiumBps)) + ' vs NAV']
    }
    if (k === 'buyback') {
      if (!d.saleClosed) return ['idle', 'Opens with the market']
      return ['ok', '<span class="num">' + amt(d.surplus) + '</span> mUSDC in the pot · approved for buybacks: <span class="num">' + amt(d.buybackApproved) + '</span>']
    }
    if (k === 'followon') {
      if (!d.saleClosed) return ['idle', 'Possible after the sale closes']
      const price = d.marketPrice >= d.navPerToken ? ' (the pool is at or above NAV: they can be offered)' : ' (the pool is below NAV: they cannot be offered now)'
      if (d.issuanceVoteActive) return ['off', '<span class="pill live">vote running</span> on ' + esc(voteWhat(d)) + ': ' + (Number((d.issueYes * 10000n) / (d.eligibleSupply || 1n)) / 100).toFixed(1) + '% of eligible supply says yes, ' + dur(Math.max(0, Number(d.issueDeadline) - t)) + ' left']
      const open = (d.positions || []).filter((x) => x.issue)
      const onOffer = open.length ? '<br>On offer in the pool: ' + open.map((x) => '#' + x.pos + ' ' + usd(x.low) + '–' + usd(x.high) + ', <span class="num">' + amt(x.tokens) + '</span> unsold, <span class="num">' + amt(x.usdc) + '</span> mUSDC raised').join(' · ') : ''
      if (d.issuanceApproved === 0n) return ['ok', 'Nothing approved: no new tokens can be offered' + onOffer]
      return d.issuable > 0n ? ['ok', '<span class="pill live">approved</span> <span class="num">' + amt(d.issuable) + '</span> ' + s + ' can be offered' + price + onOffer]
        : ['off', '<span class="num">' + amt(d.issuanceApproved) + '</span> ' + s + ' approved but paused: the approval lapsed or the yearly limit of 20% is used up' + onOffer]
    }
    if (k === 'fee') {
      if (!d.saleClosed) return ['idle', 'Starts when the sale closes']
      const due = Number(d.lastFeeMint) + state.year - t
      const capped = d.feeCap != null && d.feeTranchesMinted >= d.feeCap
      return [!capped && due <= 0 ? 'off' : 'ok', 'Tranches minted: <span class="num">' + trN(d) + '</span> (' + amt(d.feePerYear) + ' ' + s + ' each) · ' +
        (capped ? 'cap of this deployment reached' : due > 0 ? 'next due in ' + dur(due) : '<span class="pill warn">due now</span>') +
        '<br>1 tranche per year, straight to the GP wallet, no vesting · demo year: ' + dur(state.year)]
    }
    if (k === 'gov') {
      return /^0x0+$/.test(d.pendingGP) ? ['ok', 'GP ' + link(d.gp)] : ['off', 'GP ' + link(d.gp) + ' · <span class="pill live">key change</span> to ' + link(d.pendingGP) + ' waits for acceptance from the new wallet']
    }
    if (k === 'deploy') {
      if (d.deployAmount === 0n) return ['ok', 'Nothing queued · limit ' + amt((d.netAssets * 2500n) / 10000n) + ' mUSDC per deployment · waiting period ' + dur(state.voting)]
      const left = Number(d.deployReadyAt) - t, share = d.eligibleSupply > 0n ? Number((d.deployVeto * 10000n) / d.eligibleSupply) / 100 : 0
      return ['off', '<span class="pill live">queued</span> <span class="num">' + amt(d.deployAmount) + '</span> mUSDC to ' + link(d.deployTo) + ' · veto ' + share.toFixed(1) + '% of eligible supply (more than 33.3% blocks) · ' + (left > 0 ? dur(left) + ' left' : 'ready to send')]
    }
    const share = d.netAssets > 0n ? Number((d.investedValue * 10000n) / d.netAssets) / 100 : 0
    return d.investedValue > 0n ? ['off', '<span class="pill warn">GP-reported</span> <span class="num">' + amt(d.investedValue) + '</span> mUSDC = ' + share.toFixed(1) + '% of net assets']
      : ['ok', 'Nothing is invested off-chain: every number on this page is read on-chain']
  }
  function renderRules() {
    if (!state.detail) return
    for (const r of RULES) {
      const row = $('rules').querySelector('[data-rule="' + r.k + '"]')
      if (!row) continue
      const [cls, html] = ruleStatus(r.k)
      if (typeof r.p === 'function') { const dEl = row.querySelector('.d'), txt = r.p(state.detail); if (dEl && dEl.textContent !== txt) dEl.textContent = txt }
      row.className = 'light' + (cls === 'ok' ? '' : ' ' + cls)
      const st = row.querySelector('.st')
      if (st.__h !== html) { st.innerHTML = html; st.__h = html }
    }
  }

  function describe(ev, s) {
    const a = ev.args
    switch (ev.name) {
      case 'Purchased': return 'Primary sale: ' + short(a[0]) + ' bought ' + amt(a[1]) + ' ' + s
      case 'SaleClosed': return 'Sale closed with ' + amt(a[0]) + ' sold; ' + amt(a[1]) + ' ' + s + ' + ' + amt(a[2]) + ' mUSDC locked as fund-owned liquidity'
      case 'CapitalDeployed': return 'GP deployed ' + amt(a[1]) + ' mUSDC: “' + a[2] + '”'
      case 'ProceedsReturned': return 'Proceeds of ' + amt(a[1]) + ' mUSDC returned to the vault; remaining portfolio value ' + amt(a[2])
      case 'InvestmentsMarked': return 'GP revalued the portfolio ' + amt(a[0]) + ' → ' + amt(a[1]) + ': “' + a[2] + '”'
      case 'ManagementFeeMinted': return 'Management fee tranche ' + a[0] + ': ' + amt(a[1]) + ' ' + s + ' minted to the GP wallet'
      case 'BuybackExecuted': return 'Buyback by ' + short(a[0]) + ': ' + amt(a[1]) + ' mUSDC spent, ' + amt(a[2]) + ' ' + s + ' burned, price now ' + usd(a[3])
      case 'FeesCollected': return 'Pool fees collected: ' + amt(a[0]) + ' mUSDC into the surplus pot' + (a[1] > 0n ? ', ' + amt(a[1]) + ' ' + s + ' of fee tokens burned' : '')
      case 'IssueOffered': return amt(a[1]) + ' new ' + s + ' offered in the pool (range #' + a[0] + ')'
      case 'IssueHarvested': return 'Issuance range #' + a[0] + ' collected: ' + amt(a[1]) + ' mUSDC into the vault' + (a[2] > 0n ? ', ' + amt(a[2]) + ' unsold ' + s + ' burned' : '')
      case 'IssuanceProposed': return 'Vote #' + a[0] + ' on new tokens: GP asks holders to approve ' + amt(a[1]) + ' ' + s
      case 'IssuanceVoted': return short(a[1]) + ' locked ' + amt(a[2]) + ' ' + s + ' as yes votes for the issuance'
      case 'IssuanceApproved': return 'Holders approved ' + amt(a[1]) + ' new ' + s + '; ' + amt(a[2]) + ' can now be offered in the pool'
      case 'GPKeyProposed': return 'GP ' + short(a[0]) + ' proposed to move the role to ' + short(a[1])
      case 'GPKeyChanged': return 'GP role moved: ' + short(a[0]) + ' → ' + short(a[1])
      case 'Provided': return short(a[1]) + ' added liquidity: ' + amt(a[5]) + ' mUSDC and ' + amt(a[6]) + ' ' + s + ' (position #' + a[0] + ')'
      case 'Removed': return short(a[1]) + ' removed position #' + a[0] + ': ' + amt(a[3]) + ' mUSDC and ' + amt(a[4]) + ' ' + s
      case 'Swapped': return a[2]
        ? 'Pool: ' + short(a[1]) + ' bought ' + amt(a[4]) + ' ' + s + ' for ' + amt(a[3]) + ' mUSDC'
        : 'Pool: ' + short(a[1]) + ' sold ' + amt(a[3]) + ' ' + s + ' for ' + amt(a[4]) + ' mUSDC'
      case 'Claimed': return 'GP claimed ' + amt(a[1]) + ' vested ' + s
      default: return null
    }
  }

  // ---------- Reports ----------
  // Portfolio companies: the latest report file the GP recorded for this sub-fund, checked against its hash.
  function renderCompanies(f, d, s, brief) {
    const head = '<div class="rsec"><div class="sechead"><h2>' + (brief ? 'Latest report file' : 'Portfolio companies') + '</h2><small>off-chain, GP-reported, anchored on-chain</small></div>' + (CFG.reports ? repStatus() : '')
    if (!CFG.reports) return head + '<p class="note">No report registry on this network yet: the companies\' financials are not on-chain, and no report has been anchored. Deploy ReportRegistry and enter its address as <code>reports</code> in docs/config.js.</p></div>'
    const list = (state.reports || {})[f.fund] || []
    if (!list.length) return head + '<p class="note">The GP has not published a report for this fund yet (Funds › Manager › Publish a report).</p></div>'
    const r = list[list.length - 1], file = repFile(r), data = file.data
    const pill = file.state === 'ok' ? '<span class="pill">hash verified</span>' : file.state === 'mismatch' ? '<span class="pill warn">FILE CHANGED: hash does not match</span>'
      : file.state === 'unreachable' ? '<span class="pill warn">file not reachable</span>' : '<span class="pill">checking…</span>'
    const U6n = 10n ** 6n, money = (x) => (x == null || x === '' ? '–' : Number(x).toLocaleString('en-US', { maximumFractionDigits: 0 }))
    let h = head + '<p class="lead">Report <b>' + esc(r.period) + '</b> · published ' + esc(clock(r.at, true)) + ' by ' + link(r.publisher) + ' · ' + pill +
      ' · <a target="_blank" rel="noopener" href="' + esc(repUrl(r.uri)) + '">file</a> · hash <span class="mono">' + esc(r.hash.slice(0, 10)) + '…</span></p>'
    // reconciliation: what the report says the portfolio is worth vs the GP's on-chain valuation
    const diffNow = r.reportedValue - d.investedValue
    h += '<div class="rtab"><table class="fin"><tbody>' +
      '<tr class="hd"><td colspan="2">Reconciliation</td></tr>' +
      '<tr><td>Portfolio value stated in the report</td><td class="num">' + amt(r.reportedValue) + '</td></tr>' +
      '<tr><td>On-chain investedValue when it was published</td><td class="num">' + amt(r.investedValue) + '</td></tr>' +
      '<tr><td>On-chain investedValue now</td><td class="num">' + amt(d.investedValue) + '</td></tr>' +
      '<tr class="t"><td>Difference to now ' + (diffNow === 0n ? '<small>matches</small>' : '<span class="pill warn">differs</span>') + '</td><td class="num">' + (diffNow < 0n ? '−' + amt(-diffNow) : amt(diffNow)) + '</td></tr></tbody></table></div>'
    if (file.state !== 'ok' && file.state !== 'mismatch') return h + '</div>'
    if (!data || !Array.isArray(data.companies)) return h + '<p class="note">The file is not a PERMA report (JSON with a list of companies); open it with the link above.</p></div>'
    const flags = [data.example ? '<span class="pill warn">example data</span>' : '', data.audited ? '<span class="pill">audited</span>' : '<span class="pill warn">unaudited</span>', '<span class="pill warn">GP-reported</span>'].join(' ')
    h += '<p class="note">' + flags + (data.asOf ? ' · as of ' + esc(data.asOf) : '') + (data.preparedBy ? ' · prepared by ' + esc(data.preparedBy) : '') + (data.note ? ' · ' + esc(data.note) : '') + '</p>'
    if (brief) return h + (list.length > 1 ? '<p class="note">All records: ' + list.map((x) => esc(x.period) + ' (' + esc(clock(x.at, true)) + ', <a target="_blank" rel="noopener" href="' + esc(repUrl(x.uri)) + '">file</a>)').join(' · ') + '</p>' : '') + '</div>'
    const sumFv = data.companies.reduce((a, c) => a + Number(c.fairValue || 0), 0)
    if (Math.abs(sumFv - Number(data.portfolioValue || 0)) > 0.5) h += '<p class="dq">The companies\' fair values add up to ' + money(sumFv) + ', the report states a portfolio value of ' + money(data.portfolioValue) + '.</p>'
    if (BigInt(Math.round(Number(data.portfolioValue || 0))) * U6n !== r.reportedValue) h += '<p class="dq">The file states ' + money(data.portfolioValue) + ', the on-chain record ' + amt(r.reportedValue) + '.</p>'
    const row = (k, vals) => '<tr><td class="l">' + k + '</td>' + vals.map((v) => '<td>' + v + '</td>').join('') + '</tr>'
    const cs = data.companies
    const g = (c, a, b) => (c[a] && c[a][b] != null ? c[a][b] : null)
    h += '<div class="rtab"><table class="tt"><thead><tr><th class="l"></th>' + cs.map((c) => '<th>' + esc(c.name) + '</th>').join('') + '</tr></thead><tbody>' +
      row('Sector / country', cs.map((c) => esc((c.sector || '–') + ' / ' + (c.country || '–')))) +
      row('Acquired / stake', cs.map((c) => esc((c.acquired || '–') + ' / ' + (c.ownershipPct != null ? c.ownershipPct + '%' : '–')))) +
      row('<b>Cost</b>', cs.map((c) => money(c.cost))) + row('<b>Fair value</b>', cs.map((c) => money(c.fairValue))) +
      row('Multiple on cost', cs.map((c) => (c.cost ? (Number(c.fairValue) / Number(c.cost)).toFixed(2) + 'x' : '–'))) +
      row('Valuation method', cs.map((c) => esc(c.valuationMethod || '–'))) +
      row('<b>P&amp;L</b> ' + esc((cs[0].pnl && cs[0].pnl.period) || ''), cs.map(() => '')) +
      row('Revenue', cs.map((c) => money(g(c, 'pnl', 'revenue')))) + row('EBITDA', cs.map((c) => money(g(c, 'pnl', 'ebitda')))) +
      row('EBITDA margin', cs.map((c) => (g(c, 'pnl', 'revenue') ? ((g(c, 'pnl', 'ebitda') / g(c, 'pnl', 'revenue')) * 100).toFixed(1) + '%' : '–'))) +
      row('EBIT', cs.map((c) => money(g(c, 'pnl', 'ebit')))) + row('Net income', cs.map((c) => money(g(c, 'pnl', 'netIncome')))) +
      row('<b>Balance sheet</b>', cs.map(() => '')) +
      row('Total assets', cs.map((c) => money(g(c, 'balanceSheet', 'totalAssets')))) + row('Cash', cs.map((c) => money(g(c, 'balanceSheet', 'cash')))) +
      row('Net debt', cs.map((c) => money(g(c, 'balanceSheet', 'netDebt')))) + row('Equity', cs.map((c) => money(g(c, 'balanceSheet', 'equity')))) +
      row('Net debt / EBITDA', cs.map((c) => (g(c, 'pnl', 'ebitda') ? (g(c, 'balanceSheet', 'netDebt') / g(c, 'pnl', 'ebitda')).toFixed(2) + 'x' : '–'))) +
      row('Source', cs.map((c) => esc(c.source || '–'))) + '</tbody></table></div>'
    if (data.fundLevel && data.fundLevel.commentary) h += '<p class="note">GP commentary: ' + esc(data.fundLevel.commentary) + '</p>'
    if (list.length > 1) h += '<p class="note">Earlier reports: ' + list.slice(0, -1).reverse().map((x) => esc(x.period) + ' (' + esc(clock(x.at, true)) + ', <a target="_blank" rel="noopener" href="' + esc(repUrl(x.uri)) + '">file</a>)').join(' · ') + '</p>'
    return h + '<p class="note">Margins, multiples and leverage are computed here from the figures in the file. Nothing in the file is checked on-chain except that it is the file the GP recorded.</p></div>'
  }

  // ---------- Quarterly investor presentation: slides built from a recorded report and the contracts ----------
  // Report figures (GP-reported, as of the report date) and on-chain figures (live, as of the latest block) are labelled apart.
  function deckHtml() {
    const d = state.detail, f = cur(), sc = state.scan[state.selected], list = ((state.reports || {})[f.fund] || [])
    const bar = (extra) => '<div class="deckbar"><button class="btn ghost sm" data-deck="close">← Back to the report</button>' + (extra || '') + '</div>'
    if (!list.length) return bar() + '<div class="card"><p class="note">No report has been recorded for this sub-fund yet. Build one in Funds › Manager › Report builder and publish it; the presentation is made from it.</p></div>'
    const ix = Math.min(state.deckIx === undefined ? list.length - 1 : state.deckIx, list.length - 1), r = list[ix], prevR = ix > 0 ? list[ix - 1] : null
    const file = repFile(r), pf = prevR ? repFile(prevR) : null
    const sel = '<label class="deckper">Report <select id="deckper">' + list.map((x, i) => '<option value="' + i + '"' + (i === ix ? ' selected' : '') + '>' + esc(x.period) + ' · ' + esc(clock(x.at, true)) + '</option>').join('') + '</select></label><button class="btn sm" data-deck="print">Print / save as PDF</button>'
    if (file.state === 'loading') return bar(sel) + '<div class="card"><p class="note">Loading the report file…</p></div>'
    const j = file.data
    if (!j || !Array.isArray(j.companies)) return bar(sel) + '<div class="card"><p class="note">The report file could not be read (' + esc(file.state) + '). The presentation needs a perma-report/1 file.</p></div>'
    const pj = pf && pf.data && Array.isArray(pf.data.companies) ? pf.data : null, fl = j.fundLevel || {}
    const n0 = (x) => (isNum(x) ? x.toLocaleString('en-US', { maximumFractionDigits: 0 }) : '–')
    const dlt = (a, b) => (isNum(a) && isNum(b) ? (a - b >= 0 ? '+' : '−') + n0(Math.abs(a - b)) : '–')
    const pc = (a, b) => (isNum(a) && isNum(b) && b !== 0 ? pcs(a / b - 1, 1) : '–')
    const verified = file.state === 'ok' ? '<span class="dtag ok">hash verified on-chain</span>' : '<span class="dtag bad">' + (file.state === 'mismatch' ? 'FILE CHANGED since it was recorded' : 'file not verified') + '</span>'
    const flags = verified + (j.audited ? '<span class="dtag">audited</span>' : '<span class="dtag warn">unaudited</span>') + '<span class="dtag warn">GP-reported</span>' + (j.example ? '<span class="dtag bad">example data</span>' : '')
    const total = j.companies.length + 9
    let no = 0
    const slide = (title, body, kicker) => { no++; return '<section class="slide"><header><span class="sk">' + esc(kicker || (f.name + ' · ' + j.period)) + '</span><h2>' + title + '</h2><i class="dp-rule"></i></header><div class="sb">' + body + '</div><footer><span>' + esc(f.symbol) + ' · quarterly investor update ' + esc(j.period) + ' · ' + no + '</span><b class="dp-wm">perma.</b></footer></section>' }
    const tile = (k, v, s0, src) => '<div class="dt"><span class="k">' + k + '</span><span class="v">' + v + '</span><span class="s">' + (s0 || '&nbsp;') + '</span><span class="src">' + src + '</span></div>'
    // events since launch, for the capital account
    const ev = sc ? sc.events : [], sum = (name, i) => ev.reduce((a, e) => (e.name === name ? a + e.args[i] : a), 0n)
    const deployed = sum('CapitalDeployed', 1), returned = sum('ProceedsReturned', 1), primary = sum('Purchased', 1)
    const followOn = ev.reduce((a, e) => (e.name === 'IssueHarvested' ? a + e.args[1] : a), 0n), poolFees = sum('FeesCollected', 0)
    const gain = d.investedValue + returned - deployed
    // value bridge: previous report -> this report
    let bridge = ''
    if (pj) {
      const pm = {}; pj.companies.forEach((c) => { pm[c.name] = c })
      const added = j.companies.filter((c) => !pm[c.name]), kept = j.companies.filter((c) => pm[c.name]), gone = pj.companies.filter((c) => !j.companies.some((x) => x.name === c.name))
      const steps = [['Portfolio value ' + pj.period, pj.portfolioValue, 'base'], ['New investments (at fair value)', added.reduce((a, c) => a + c.fairValue, 0), 'up'],
        ['Revaluation of companies held', kept.reduce((a, c) => a + c.fairValue - pm[c.name].fairValue, 0), 'chg'], ['Exits and write-offs (prior value)', -gone.reduce((a, c) => a + (pm[c.name].fairValue || 0), 0), 'down'], ['Portfolio value ' + j.period, j.portfolioValue, 'base']]
      const mx = Math.max(1, ...steps.map((x) => Math.abs(x[1])), pj.portfolioValue + Math.max(0, steps[1][1]) + Math.max(0, steps[2][1]))
      let run = 0
      bridge = '<div class="bridge">' + steps.map(([l, v, t], i) => {
        let lo, w
        if (t === 'base') { lo = 0; w = v; run = v } else { lo = v >= 0 ? run : run + v; w = Math.abs(v); run += v }
        const cls = t === 'base' ? 'b' : v >= 0 ? 'u' : 'd'
        return '<div class="br"><span class="bl">' + esc(l) + '</span><span class="bt"><i class="' + cls + '" style="left:' + (lo / mx * 100).toFixed(2) + '%;width:' + Math.max(0.4, w / mx * 100).toFixed(2) + '%"></i></span><span class="bv">' + (t === 'base' ? n0(v) : (v >= 0 ? '+' : '−') + n0(Math.abs(v))) + '</span></div>'
      }).join('') + '</div><p class="dn2">mUSDC, from the two recorded report files. ' + (isNum(pj.portfolioValue) && isNum(j.portfolioValue) ? 'Change ' + dlt(j.portfolioValue, pj.portfolioValue) + ' (' + pc(j.portfolioValue, pj.portfolioValue) + ').' : '') + '</p>'
    } else bridge = '<p class="dlead">This is the first recorded report of ' + esc(f.symbol) + ': no earlier period to compare with. From the next quarter this slide shows how the portfolio value moved: new investments, revaluations, exits.</p>'
    const pv = j.portfolioValue || 0
    const coRows = j.companies.map((c) => { const p = pj && pj.companies.find((x) => x.name === c.name)
      return '<tr><td class="l"><b>' + esc(c.name) + '</b><small>' + esc([c.sector, c.country].filter(Boolean).join(' · ')) + '</small></td><td>' + (isNum(c.ownershipPct) ? c.ownershipPct + '%' : '–') + '</td><td>' + n0(c.cost) + '</td><td>' + n0(c.fairValue) + '</td><td>' + (isNum(c.cost) && c.cost > 0 ? (c.fairValue / c.cost).toFixed(2) + 'x' : '–') + '</td><td>' + (p ? pc(c.fairValue, p.fairValue) : '<small>new</small>') + '</td><td class="w"><i style="width:' + (pv > 0 ? (c.fairValue / pv * 100).toFixed(1) : 0) + '%"></i><span>' + (pv > 0 ? (c.fairValue / pv * 100).toFixed(1) + '%' : '–') + '</span></td></tr>' }).join('')
    const costSum = j.companies.reduce((a, c) => a + (isNum(c.cost) ? c.cost : 0), 0)
    const list0 = (arr, empty) => (arr && arr.length ? '<ul class="dl">' + arr.map((x) => '<li>' + esc(x) + '</li>').join('') + '</ul>' : '<p class="dmuted">' + empty + '</p>')
    let h = bar(sel) + '<div class="deck" id="deck">'
    // 1 cover
    no++
    h += '<section class="slide cover"><b class="dp-wm dp-wm-top">perma.</b><i class="glow"></i><div class="cv"><span class="sk">Quarterly investor update · ' + esc(CFG.network) + '</span><h1>' + esc(f.name) + '</h1><i class="dp-rule"></i><p class="cvsub">Quarterly investor update · ' + esc(j.period) + '</p><p class="cvmeta">Figures as of ' + esc(j.asOf || '–') + ' · recorded on-chain ' + esc(clock(r.at, true)) + '</p><div class="dtags">' + flags + '</div></div><footer><span>' + esc(f.symbol) + ' · ' + no + '</span><b class="dp-wm">perma.</b></footer></section>'
    // 2 at a glance
    h += slide('At a glance', '<div class="dtiles">' +
      tile('Portfolio value', n0(j.portfolioValue), pj ? pc(j.portfolioValue, pj.portfolioValue) + ' vs ' + esc(pj.period) : 'first report', 'report, ' + esc(j.asOf || j.period)) +
      tile('Companies', String(j.companies.length), 'MOIC on cost ' + (costSum > 0 ? (pv / costSum).toFixed(2) + 'x' : '–'), 'report') +
      tile('NAV per token', usd(d.navPerToken), 'net assets ' + amt(d.netAssets) + ' mUSDC', 'on-chain, live') +
      tile('Market price', d.saleClosed ? usd(d.marketPrice) : '–', d.saleClosed ? gapText(Number(d.premiumBps)) + ' vs NAV' : 'market not open', 'on-chain, live') +
      tile('Value created since launch', (gain < 0n ? '−' + amt(-gain) : amt(gain)), 'reported value + proceeds − cost', 'on-chain events') +
      tile('Pool fees earned', amt(poolFees), 'by the fund\'s liquidity', 'on-chain events') + '</div>' +
      '<p class="dn2">Report figures are as of the report date; on-chain figures are read live at block ' + state.block.toLocaleString('en-US') + ' (' + esc(clock(state.chainTime, true)) + '), not at quarter end.</p>')
    // 3 highlights
    h += slide('Highlights of the quarter', list0(fl.highlights, 'No highlights given in the report.') + (fl.commentary ? '<blockquote>' + esc(fl.commentary) + '</blockquote>' : ''))
    // 4 portfolio
    h += slide('Portfolio', '<table class="dtab"><thead><tr><th class="l">Company</th><th>Stake</th><th>Cost</th><th>Fair value</th><th>MOIC</th><th>vs ' + (pj ? esc(pj.period) : 'prior') + '</th><th class="w">Weight</th></tr></thead><tbody>' + coRows +
      '<tr class="tot"><td class="l"><b>Total</b></td><td></td><td>' + n0(costSum) + '</td><td>' + n0(pv) + '</td><td>' + (costSum > 0 ? (pv / costSum).toFixed(2) + 'x' : '–') + '</td><td>' + (pj ? pc(pv, pj.portfolioValue) : '–') + '</td><td></td></tr></tbody></table><p class="dn2">mUSDC · GP-reported fair values · MOIC = fair value / cost</p>')
    // 4b portfolio mix: sectors, regions, status, look-through figures
    {
      const cm = j.companies.map((c) => ({ c, m: coM(c) })), by = (fn) => { const o = {}; cm.forEach((x) => { const k = fn(x); o[k] = (o[k] || 0) + (x.c.fairValue || 0) }); return Object.entries(o).sort((a, b) => b[1] - a[1]) }
      const bars = (title, arr) => '<div><h3 class="dh3">' + esc(title) + '</h3>' + arr.map(([k, v]) => '<div class="dbar"><span>' + esc(k) + '</span><span class="dbt"><i style="width:' + (pv ? v / pv * 100 : 0).toFixed(1) + '%"></i></span><span>' + (pv ? (v / pv * 100).toFixed(0) : '–') + ' %</span></div>').join('') + '</div>'
      const rev = cm.reduce((a, x) => a + (x.m.rev || 0), 0), eb = cm.reduce((a, x) => a + (x.m.e || 0), 0), st = { g: 0, a: 0, r: 0 }; cm.forEach((x) => { st[x.m.st]++ })
      h += slide('Portfolio mix', '<div class="dtiles">' + tile('Revenue LTM, all holdings', n0(rev), 'at 100 %', 'report') + tile('EBITDA LTM', n0(eb), rev ? 'margin ' + (eb / rev * 100).toFixed(1) + '%' : '', 'report') +
        tile('Look-through leverage', fX(ltLev(cm)), 'net debt / EBITDA, profitable companies', 'report') + tile('Status', st.g + ' / ' + st.a + ' / ' + st.r, 'green / amber / red', 'computed') + '</div>' +
        '<div class="dcols3">' + bars('By sector', by((x) => x.m.sector)) + bars('By region', by((x) => x.m.region)) + bars('By status', by((x) => ({ g: 'green', a: 'amber', r: 'red' })[x.m.st])) + '</div>' +
        '<p class="dn2">Shares of the portfolio value in the report (' + n0(pv) + ' mUSDC). Status from covenant headroom, leverage or cash runway, computed here.</p>')
    }
    // 5 value bridge
    h += slide('How the portfolio value moved', bridge)
    // 6.. company spotlights
    for (const c of j.companies) {
      const p = pj && pj.companies.find((x) => x.name === c.name), pl = c.pnl || {}, bs = c.balanceSheet || {}, kp = c.kpis || {}, ppl = (p && p.pnl) || {}
      const row = (l, a, b) => '<tr><td class="l">' + l + '</td><td>' + n0(a) + '</td><td>' + (p ? n0(b) : '–') + '</td><td>' + (p ? pc(a, b) : '–') + '</td></tr>'
      h += slide(esc(c.name), '<div class="dcols"><div><table class="dtab"><thead><tr><th class="l">' + esc(pl.period || 'LTM') + '</th><th>' + esc(j.period) + '</th><th>' + (pj ? esc(pj.period) : 'prior') + '</th><th>Change</th></tr></thead><tbody>' +
        row('Revenue', pl.revenue, ppl.revenue) + row('EBITDA', pl.ebitda, ppl.ebitda) + row('EBIT', pl.ebit, ppl.ebit) + row('Net income', pl.netIncome, ppl.netIncome) +
        row('Net debt', bs.netDebt, p && p.balanceSheet ? p.balanceSheet.netDebt : null) + row('Equity', bs.equity, p && p.balanceSheet ? p.balanceSheet.equity : null) + '</tbody></table></div>' +
        '<div class="dside"><div class="dtiles s2">' + tile('Fair value', n0(c.fairValue), p ? pc(c.fairValue, p.fairValue) + ' vs ' + esc(pj.period) : 'new this period', 'report') + tile('MOIC', isNum(c.cost) && c.cost > 0 ? (c.fairValue / c.cost).toFixed(2) + 'x' : '–', 'cost ' + n0(c.cost), 'report') +
        tile('EBITDA margin', isNum(kp.ebitdaMarginPct) ? kp.ebitdaMarginPct + '%' : '–', '', 'report') + tile('Net debt / EBITDA', isNum(kp.netDebtToEbitda) ? kp.netDebtToEbitda + 'x' : '–', '', 'report') + '</div>' +
        '<p class="dn2"><b>Valuation:</b> ' + esc(c.valuationMethod || 'not stated') + '<br><b>Source:</b> ' + esc(c.source || 'not stated') + (c.acquired ? '<br><b>Acquired:</b> ' + esc(c.acquired) : '') + (isNum(c.ownershipPct) ? ' · stake ' + c.ownershipPct + '%' : '') + '</p></div></div>', f.name + ' · ' + j.period + ' · company')
    }
    // capital account
    const ca = (l, v, src) => '<tr><td class="l">' + l + '</td><td>' + v + '</td><td class="l"><small>' + src + '</small></td></tr>'
    h += slide('Capital account since launch', '<table class="dtab"><tbody>' + ca('Raised in the primary sale', amt(primary), 'on-chain events') + ca('Raised by new tokens sold in the pool', amt(followOn), 'on-chain events') +
      ca('Capital deployed into investments', amt(deployed), 'on-chain events') + ca('Proceeds returned from investments', amt(returned), 'on-chain events') + ca('Reported value of investments today', amt(d.investedValue), 'GP valuation, on-chain') +
      ca('Cash held by the fund', amt(d.vaultCash), 'on-chain') + ca('Net assets', amt(d.netAssets), 'on-chain') + '</tbody></table><p class="dn2">mUSDC. ' + (sc && sc.failed ? 'The event history was not fully loaded: totals built from events may be incomplete.' : 'Totals are added up from the contracts\' events.') + '</p>')
    // outlook and risks
    h += slide('Outlook and risks', '<div class="dcols"><div><h3>Outlook</h3>' + (fl.outlook ? '<p class="dlead">' + esc(fl.outlook) + '</p>' : '<p class="dmuted">No outlook given in the report.</p>') + '</div><div><h3>Risks</h3>' + list0(fl.risks, 'No risks listed in the report.') + '</div></div>')
    if (Array.isArray(fl.pipeline) && fl.pipeline.length) h += slide('Pipeline and deal ideas', list0(fl.pipeline, '') + '<p class="dn2">Opportunities the GP is looking at. None is committed; any deployment is announced on-chain first and holders can veto it.</p>')
    // verification
    h += slide('Where the figures come from', '<table class="dtab"><tbody>' + ca('Report file', '<span class="mono">' + esc(r.uri) + '</span>', 'off-chain') + ca('keccak256 of the file', '<span class="mono">' + esc(r.hash.slice(0, 18)) + '…</span>', file.state === 'ok' ? 'matches the file today' : 'does NOT match the file today') +
      ca('Recorded', esc(clock(r.at, true)) + ' by ' + esc(short(r.publisher)), 'ReportRegistry, on-chain') + ca('Portfolio value in the record', amt(r.reportedValue), 'on-chain') + ca('GP valuation when recorded', amt(r.investedValue), 'on-chain') + ca('Audited', j.audited ? 'yes (per the GP)' : 'no', 'report') + '</tbody></table>' +
      '<p class="dn2">Company figures and fair values are statements of the GP and are not checked by the contracts. The hash only proves that the file has not changed since it was recorded. On-chain figures are read live. This presentation is generated from the data above and is not investment advice.' + (j.example ? ' <b>The report is marked as example data.</b>' : '') + '</p>')
    return h + '</div>'
  }
  function printDeck() {
    const src = $('deck'); if (!src) return
    let box = $('deckprint'); if (box) box.remove()
    box = document.createElement('div'); box.id = 'deckprint'; box.innerHTML = src.innerHTML; document.body.appendChild(box)
    document.body.classList.add('pdeck')
    const done = () => { document.body.classList.remove('pdeck'); const b = $('deckprint'); if (b) b.remove(); window.removeEventListener('afterprint', done) }
    window.addEventListener('afterprint', done); setTimeout(() => window.print(), 50)
  }

  // Reporting status across all sub-funds: is the last ended quarter covered, and is each latest file intact?
  function repStatus() {
    const due = dueQ()
    const rows = state.funds.map((ff) => {
      const list = (state.reports || {})[ff.fund], last = list && list[list.length - 1]
      const st = !list ? '<span class="pill">loading…</span>' : !last ? '<span class="pill warn">no report yet</span>' : last.period >= due ? '<span class="pill">up to date</span>' : '<span class="pill warn">' + esc(due) + ' due</span>'
      const fl = last ? repFile(last) : null, fs = !fl ? '–' : fl.state === 'ok' ? 'hash verified' : fl.state === 'mismatch' ? '<span class="dn">file changed</span>' : fl.state === 'unreachable' ? '<span class="dn">not reachable</span>' : 'checking…'
      return '<tr><td class="l">' + esc(ff.symbol) + '</td><td class="l">' + (last ? esc(last.period) : '–') + '</td><td class="l">' + (last ? esc(clock(last.at, true)) : '–') + '</td><td class="l">' + fs + '</td><td class="l">' + (list ? list.length : '–') + '</td><td class="l">' + st + '</td></tr>'
    }).join('')
    return '<div class="rtab rbstatus"><table class="rt"><thead><tr><th class="l">Sub-fund</th><th class="l">Latest period</th><th class="l">Published</th><th class="l">File</th><th class="l">Reports</th><th class="l">Status (due: ' + esc(due) + ')</th></tr></thead><tbody>' + rows + '</tbody></table></div>'
  }
  // ---------- Portfolio, risk and returns views: built from every recorded report of the selected sub-fund ----------
  // Company figures are GP-reported (off-chain, hash-anchored); NAV and cash are read live on-chain. Labels keep them apart.
  const REGION = { DE: 'DACH', AT: 'DACH', CH: 'DACH', NL: 'Benelux', BE: 'Benelux', LU: 'Benelux', ES: 'Iberia', PT: 'Iberia', FR: 'France', IT: 'Italy', GB: 'UK', IE: 'UK and Ireland',
    SE: 'Nordics', NO: 'Nordics', DK: 'Nordics', FI: 'Nordics', PL: 'CEE', CZ: 'CEE', NA: 'Southern Africa', ZA: 'Southern Africa', US: 'North America', CA: 'North America', IL: 'Middle East' }
  const SECTOR_OF = { 'Contract logistics': 'Transport & logistics', 'Facility services': 'Building services', 'Dental laboratory': 'Healthcare', 'HVAC installation': 'Building services',
    'Sheet-metal fabrication': 'Manufacturing', 'Hospitality back-office SaaS': 'Software', 'Fleet charging software': 'Software', 'Commercial battery storage': 'Climate tech',
    'Seaweed-based packaging': 'Climate tech', 'Precision irrigation sensors': 'Climate tech', 'Regenerative olive and almond orchard': 'Farmland & orchards',
    'Pasture-raised beef, holistic grazing': 'Livestock & food', 'Savanna restoration and carbon credits': 'Land restoration' }
  const LIM = { single: 0.25, top3: 0.60, sector: 0.40, region: 0.70, amber: 0.20, refi: 0.25, lev: 4.5, cash: 0.05 }
  const nz = (x) => (isNum(x) ? x : null)
  const fM = (x) => (!isNum(x) ? '–' : (x < 0 ? '−' : '') + (Math.abs(x) >= 1e6 ? (Math.abs(x) / 1e6).toFixed(2) + 'm' : Math.abs(x) >= 1e4 ? Math.round(Math.abs(x) / 1e3) + 'k' : Math.round(Math.abs(x)).toLocaleString('en-US')))
  const f0 = (x) => (!isNum(x) ? '–' : (x < 0 ? '−' : '') + Math.round(Math.abs(x)).toLocaleString('en-US'))
  const fP = (x, dp) => (!isNum(x) ? '–' : (x * 100).toFixed(dp == null ? 1 : dp) + ' %')
  const fX = (x) => (!isNum(x) ? '–' : x.toFixed(2) + '×')
  const fD = (x) => (!isNum(x) ? '–' : (x >= 0 ? '+' : '−') + (Math.abs(x) * 100).toFixed(1) + ' %')
  const SP = { g: ['okp', 'green'], a: ['amb', 'amber'], r: ['red', 'red'] }
  const stPill = (s, why) => '<span class="pill ' + SP[s][0] + '"' + (why ? ' title="' + esc(why) + '"' : '') + '>● ' + SP[s][1] + '</span>'
  const stDots = (n, pre) => '<span class="stdots">' + ['g', 'a', 'r'].map((k) => '<b class="' + k + (n[k] ? ' clk' : '') + '"' + (n[k] ? ' data-rfil="' + esc((pre || 'status') + '|' + k) + '" title="Show the ' + SP[k][1] + ' holdings"' : '') + '>' + n[k] + '</b>').join('·') + '</span>'
  // All recorded reports of a fund, the latest record per period (a later record for the same period is a correction).
  function pfData(f) {
    const list = (state.reports || {})[f.fund] || [], byP = {}
    list.forEach((r) => { byP[r.period] = r })
    const qs = Object.keys(byP).sort().map((p) => { const r = byP[p], fl = repFile(r); return { p, r, fl, j: fl && fl.data && Array.isArray(fl.data.companies) ? fl.data : null } })
    return { list, qs, ok: qs.filter((q) => q.j), loading: qs.some((q) => q.fl.state === 'loading'), corr: list.length - qs.length }
  }
  // What can be said about one company from its report entry; status follows covenant headroom, leverage or cash runway.
  function coM(c) {
    const pl = c.pnl || {}, bs = c.balanceSheet || {}, dt = c.debt || {}
    const rev = nz(pl.revenue), e = nz(pl.ebitda), nd = nz(bs.netDebt), cash = nz(bs.cash)
    const gross = isNum(dt.gross) ? dt.gross : nd != null && cash != null ? Math.max(0, nd + cash) : null
    const lev = nd != null && e != null && e > 0 ? nd / e : null, cov = nz(dt.covenantNetDebtToEbitda)
    const head = lev != null && cov ? 1 - lev / cov : null
    const interest = isNum(dt.interest) ? dt.interest : gross != null && isNum(dt.rate) ? gross * dt.rate / 100 : null
    const icov = interest > 0 && e != null ? e / interest : null
    const runway = e != null && e < 0 && cash != null ? cash / (-e / 12) : null
    let st = null, why = c.statusNote || ''
    if (c.status) st = String(c.status).toLowerCase()[0] === 'r' ? 'r' : String(c.status).toLowerCase()[0] === 'a' ? 'a' : 'g'
    else if (e != null && e <= 0) { st = runway == null ? 'a' : runway >= 18 ? 'g' : runway >= 12 ? 'a' : 'r'; why = runway != null ? 'Loss-making: cash runway ' + Math.round(runway) + ' months (green from 18, amber from 12)' : 'Loss-making, no cash figure' }
    else if (head != null) { st = head >= 0.2 ? 'g' : head >= 0.1 ? 'a' : 'r'; why = 'Covenant headroom ' + fP(head) + ' (green from 20 %, amber from 10 %)' }
    else if (lev != null) { st = lev <= 3.5 ? 'g' : lev <= 5 ? 'a' : 'r'; why = 'Net debt / EBITDA ' + fX(lev) + ' (green up to 3.5×, amber up to 5×)' }
    else { st = 'g'; why = 'No debt reported' }
    if (head != null && head < 0) { st = 'r'; why = 'Covenant breached: net debt / EBITDA ' + fX(lev) + ' above ' + fX(cov) + (c.statusNote ? '. GP: ' + c.statusNote : '') }
    return { rev, e, nd, cash, gross, lev, cov, head, interest, icov, runway, st, why, margin: rev > 0 && e != null ? e / rev : null,
      region: c.region || REGION[c.country] || c.country || '–', sector: SECTOR_OF[c.sector] || c.sector || 'Other', sub: c.subsector || (SECTOR_OF[c.sector] ? c.sector : ''), mats: dt.maturities || null, lender: dt.lender, rate: nz(dt.rate) }
  }
  // Bar chart with an optional line on its own right-hand axis (SVG, no library).
  function rbar(title, cats, bars, line, o) {
    o = o || {}
    const W = 640, H = o.h || 230, L = 52, R = line ? 48 : 12, T = 12, B = 26, iw = W - L - R, ih = H - T - B
    const vals = bars.flatMap((s) => s.v).filter(isNum)
    let mx = Math.max(0, ...vals), mn = Math.min(0, ...vals); if (mx === mn) mx = mn + 1; mx *= 1.08
    const y = (v) => T + ih * (mx - v) / (mx - mn), fm = o.fmt || fM
    let g = ''
    for (let i = 0; i <= 4; i++) { const v = mn + (mx - mn) * i / 4, yy = y(v); g += '<line class="g" x1="' + L + '" x2="' + (W - R) + '" y1="' + yy.toFixed(1) + '" y2="' + yy.toFixed(1) + '"/><text class="lb" x="' + (L - 6) + '" y="' + (yy + 4).toFixed(1) + '" text-anchor="end">' + fm(v) + '</text>' }
    const n = Math.max(1, cats.length), gw = iw / n, bw = Math.min(40, (gw * 0.72) / Math.max(1, bars.length))
    let b = ''
    if (o.pre) b += '<rect class="prez" x="' + L + '" y="' + T + '" width="' + (gw * o.pre).toFixed(1) + '" height="' + ih + '"/><text class="lb" x="' + (L + 6) + '" y="' + (T + 14) + '">' + esc(o.preLabel || 'before PERMA') + '</text>'
    cats.forEach((c, i) => {
      const x0 = L + gw * i + (gw - bw * bars.length) / 2
      bars.forEach((s, k) => { const v = s.v[i]; if (!isNum(v)) return; const y1 = y(Math.max(0, v)), y2 = y(Math.min(0, v))
        b += '<rect x="' + (x0 + k * bw).toFixed(1) + '" y="' + y1.toFixed(1) + '" width="' + (bw - 3).toFixed(1) + '" height="' + Math.max(1, y2 - y1).toFixed(1) + '" rx="2" fill="' + s.c + '"><title>' + esc(s.n + ' · ' + c + ': ' + fm(v)) + '</title></rect>' })
      b += '<text class="lb" x="' + (L + gw * i + gw / 2).toFixed(1) + '" y="' + (H - 8) + '" text-anchor="middle">' + esc(c) + '</text>'
    })
    if (line) {
      const lv = line.v.filter(isNum)
      if (lv.length) {
        const lmx = Math.max(...lv, 0) * 1.2 || 1, lmn = Math.min(0, ...lv), ly = (v) => T + ih * (lmx - v) / (lmx - lmn), lf = line.f || ((v) => v.toFixed(1))
        const pts = line.v.map((v, i) => (isNum(v) ? [L + gw * i + gw / 2, ly(v), v] : null)).filter(Boolean)
        if (pts.length > 1) b += '<polyline fill="none" stroke="' + line.c + '" stroke-width="2" points="' + pts.map((p) => p[0].toFixed(1) + ',' + p[1].toFixed(1)).join(' ') + '"/>'
        b += pts.map((p) => '<circle cx="' + p[0].toFixed(1) + '" cy="' + p[1].toFixed(1) + '" r="4" fill="' + line.c + '"><title>' + esc(line.n + ': ' + lf(p[2])) + '</title></circle>').join('')
        for (let i = 0; i <= 4; i++) { const v = lmn + (lmx - lmn) * i / 4; b += '<text class="lb" x="' + (W - R + 6) + '" y="' + (ly(v) + 4).toFixed(1) + '">' + lf(v) + '</text>' }
      }
    }
    // one hover area per category: the tooltip lists every series at that category
    cats.forEach((c, i) => {
      const rows = bars.map((s) => [s.c, s.n, isNum(s.v[i]) ? (o.tip || f0)(s.v[i]) : '–']).concat(line ? [[line.c, line.n, isNum(line.v[i]) ? (line.f || ((v) => v.toFixed(1)))(line.v[i]) : '–']] : [])
      const tip = esc(JSON.stringify({ t: c, r: rows }))
      b += '<rect class="hit" x="' + (L + gw * i).toFixed(1) + '" y="' + T + '" width="' + gw.toFixed(1) + '" height="' + ih + '" data-ctip="' + tip + '"/>'
    })
    const leg = '<div class="rleg">' + bars.map((s) => '<span><i style="background:' + s.c + '"></i>' + esc(s.n) + '</span>').join('') + (line ? '<span><i class="ln" style="--c:' + line.c + '"></i>' + esc(line.n) + '</span>' : '') + '</div>'
    return '<figure class="rchart"><figcaption>' + esc(title) + '</figcaption>' + leg + '<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' + esc(title) + '">' + g + b + '</svg></figure>'
  }
  const C_ND = '#FF7A45', C_E = '#C5F442', C_LN = '#ECEEE8', C_V = '#9DBEFF'
  const rTiles = (arr) => '<div class="rtiles">' + arr.map((t) => '<div' + (t[3] ? ' class="tiph" data-ctip="' + esc(JSON.stringify(t[3])) + '"' : '') + '><span class="k">' + t[0] + '</span><span class="v">' + t[1] + '</span><span class="s">' + (t[2] || '&nbsp;') + '</span></div>').join('') + '</div>'
  const rSec = (title, small, body) => '<div class="rsec"><div class="sechead"><h2>' + title + '</h2>' + (small ? '<small>' + small + '</small>' : '') + '</div>' + body + '</div>'
  const navF = (d) => Number(d.netAssets) / 1e6
  function pfEmpty(f) {
    if (!CFG.reports) return '<p class="note">No report registry on this network.</p>'
    const P = pfData(f)
    if (!P.list.length) return '<p class="note">No report has been recorded for this sub-fund yet. The GP builds one in Funds › Manager › Report builder and records it with Publish a report; this view is built from those reports.</p>'
    if (!P.ok.length) return '<p class="note">' + (P.loading ? 'Loading the report files…' : 'The recorded report files could not be read as perma-report/1.') + '</p>'
    return ''
  }
  // Quarterly history a company entry may carry (figures before PERMA's investment), as company-shaped entries.
  const histOf = (c) => (c && c.history && Array.isArray(c.history.quarters) ? c.history.quarters : []).map((h) => ({ period: h.period, c: { name: c.name, pnl: { revenue: h.revenue, ebitda: h.ebitda, ebit: h.ebit, netIncome: h.netIncome }, balanceSheet: { netDebt: h.netDebt, cash: h.cash, equity: h.equity, totalAssets: h.totalAssets }, kpis: {} } }))
  // Holdings of the latest report with their metrics and the previous report's entry.
  function pfHold(P) {
    const last = P.ok[P.ok.length - 1], prev = P.ok.length > 1 ? P.ok[P.ok.length - 2] : null
    return { last, prev, cs: last.j.companies.map((c) => ({ c, m: coM(c), p: prev ? prev.j.companies.find((x) => x.name === c.name) || null : null })) }
  }
  const ltLev = (cs) => { const ops = cs.filter((x) => x.m.e > 0 && x.m.nd != null); const e = ops.reduce((a, x) => a + x.m.e, 0); return e > 0 ? ops.reduce((a, x) => a + x.m.nd, 0) / e : null }

  function pfView(f, d) {
    const empty = pfEmpty(f); if (empty) return empty
    const P = pfData(f)
    if (state.rco) return coView(f, d, P, state.rco)
    const { last, prev, cs } = pfHold(P), j = last.j, nav = navF(d)
    const pv = j.portfolioValue || 0, cost = cs.reduce((a, x) => a + (nz(x.c.cost) || 0), 0), n = { g: 0, a: 0, r: 0 }
    cs.forEach((x) => { n[x.m.st]++ })
    const pal = ['#C5F442', '#9DBEFF', '#FF7A45', '#86DC8E', '#F2C94C', '#C9A0FF', '#ECEEE8', '#777D72']
    const pvTip = { t: 'Portfolio value ' + j.period + ' (GP-reported)', r: cs.slice().sort((a, b) => (b.c.fairValue || 0) - (a.c.fairValue || 0)).map((x, i) => [pal[i % pal.length], x.c.name, f0(x.c.fairValue) + ' · ' + fP((x.c.fairValue || 0) / (pv || 1))]).concat([['transparent', 'Total', f0(pv)], ['transparent', 'Cost', f0(cost)]]) }
    const navTip = { t: 'Net assets (on-chain, live)', r: [[C_V, 'Vault cash', f0(Number(d.vaultCash) / 1e6)], ['#86DC8E', 'Cash in the fund\'s pool positions', f0(Number(d.polCash || 0n) / 1e6)], [C_E, 'Investments (GP valuation)', f0(Number(d.investedValue) / 1e6)], ['transparent', 'Net assets', f0(nav)]] }
    let h = rTiles([['NAV', amt(d.netAssets), 'NAV per token ' + usd(d.navPerToken) + ' · on-chain', navTip], ['Portfolio', f0(pv), cs.length + ' holdings · cost ' + fM(cost), pvTip], ['Look-through leverage', fX(ltLev(cs)), 'net debt / EBITDA, profitable companies'],
      ['Status', stDots(n), 'click a number to filter'], ['Latest quarter', esc(j.period), 'recorded ' + esc(clock(last.r.at, true)) + (j.example ? ' · example data' : '')]])
    // look-through debt across quarters
    const qn = P.ok.map((q) => q.p), ndQ = P.ok.map((q) => q.j.companies.reduce((a, c) => a + (nz((c.balanceSheet || {}).netDebt) || 0), 0)), eQ = P.ok.map((q) => q.j.companies.reduce((a, c) => a + (nz((c.pnl || {}).ebitda) || 0), 0))
    const levQ = P.ok.map((q) => ltLev(q.j.companies.map((c) => ({ m: coM(c) }))))
    // pro forma before the first report: today's companies with the history their entries carry
    const HP = {}
    j.companies.forEach((c) => histOf(c).forEach((x) => { if (qn.includes(x.period)) return; (HP[x.period] = HP[x.period] || []).push(x.c) }))
    const hp = Object.keys(HP).sort().filter((p) => p < qn[0])
    const qn2 = hp.concat(qn), nd2 = hp.map((p) => HP[p].reduce((a, c) => a + (nz(c.balanceSheet.netDebt) || 0), 0)).concat(ndQ), e2 = hp.map((p) => HP[p].reduce((a, c) => a + (nz(c.pnl.ebitda) || 0), 0)).concat(eQ)
    const lev2 = hp.map((p) => ltLev(HP[p].map((c) => ({ m: coM(c) })))).concat(levQ)
    h += '<div class="rcols">' + rSec('Look-through debt', hp.length ? 'grey: pro forma, today\'s companies before PERMA' : 'all companies at 100 %, each quarter', rbar('Net debt and EBITDA (LTM) of the portfolio companies', qn2, [{ n: 'Net debt', c: C_ND, v: nd2 }, { n: 'EBITDA LTM', c: C_E, v: e2 }], { n: 'Net debt / EBITDA (profitable)', c: C_LN, v: lev2, f: (v) => v.toFixed(1) + '×' }, { pre: hp.length, preLabel: 'pro forma, before PERMA' }))
    // maturity wall
    const Y = new Date(state.chainTime * 1000).getUTCFullYear(), yrs = [], mat = {}
    cs.forEach((x) => { if (x.m.mats) Object.entries(x.m.mats).forEach(([y, v]) => { if (!isNum(v)) return; const k = +y > Y + 5 ? (Y + 6) + '+' : String(y); mat[k] = mat[k] || {}; mat[k][x.c.name] = (mat[k][x.c.name] || 0) + v; if (!yrs.includes(k)) yrs.push(k) }) })
    yrs.sort()
    if (yrs.length) h += rSec('Maturity wall', 'debt repayments of all companies by year, mUSDC', rbar('Repayments due by year (all companies, 100 %)', yrs, [{ n: 'Repayments', c: C_ND, v: yrs.map((y) => Object.values(mat[y]).reduce((a, v) => a + v, 0)) }]))
    else h += rSec('Maturity wall', '', '<p class="note">The report gives no debt maturities (field <code>debt.maturities</code> per company).</p>')
    h += '</div>'
    if (yrs.length) h += '<div class="rtab"><table class="rt"><thead><tr><th class="l">Company</th>' + yrs.map((y) => '<th>' + y + '</th>').join('') + '<th>Total</th></tr></thead><tbody>' +
      cs.filter((x) => x.m.mats).map((x) => '<tr><td class="l"><b>' + esc(x.c.name) + '</b>' + (x.m.lender ? '<small> · ' + esc(x.m.lender) + (x.m.rate != null ? ', ' + x.m.rate + ' %' : '') + '</small>' : '') + '</td>' + yrs.map((y) => '<td>' + (mat[y][x.c.name] ? fM(mat[y][x.c.name]) : '–') + '</td>').join('') + '<td>' + fM(Object.values(x.m.mats).reduce((a, v) => a + (nz(v) || 0), 0)) + '</td></tr>').join('') +
      '<tr class="tot"><td class="l">All companies</td>' + yrs.map((y) => '<td>' + fM(Object.values(mat[y]).reduce((a, v) => a + v, 0)) + '</td>').join('') + '<td>' + fM(yrs.reduce((a, y) => a + Object.values(mat[y]).reduce((b, v) => b + v, 0), 0)) + '</td></tr></tbody></table></div>'
    // by sector / region
    const grp = state.rgrp === 'region' ? 'region' : 'sector', G = {}
    cs.forEach((x) => { const k = x.m[grp]; G[k] = G[k] || { v: 0, n: 0, nd: 0, e: 0, s: { g: 0, a: 0, r: 0 } }; const o = G[k]; o.v += nz(x.c.fairValue) || 0; o.n++; o.s[x.m.st]++; if (x.m.e > 0 && x.m.nd != null) { o.nd += x.m.nd; o.e += x.m.e } })
    const gs = Object.entries(G).sort((a, b) => b[1].v - a[1].v), gmax = Math.max(...gs.map((x) => x[1].v), 1)
    const fil = state.rfil && (state.rfil.t === 'status' || state.rfil.t === 'sector' || state.rfil.t === 'region') ? state.rfil : null
    h += '<div class="rsec"><div class="sechead"><h2>Portfolio by ' + grp + '</h2><div class="seg rgrp"><button data-rgrp="sector" aria-pressed="' + (grp === 'sector') + '">Sector</button><button data-rgrp="region" aria-pressed="' + (grp === 'region') + '">Region</button></div></div><div class="gcards">' +
      gs.map(([k, o]) => '<div class="gcard clk' + (fil && fil.t === grp && fil.v === k ? ' on' : '') + '" role="button" tabindex="0" data-rfil="' + esc(grp + '|' + k) + '" title="Show only ' + esc(k) + '"><b>' + esc(k) + '</b><span class="num">' + fM(o.v) + ' <small>' + fP(o.v / nav) + ' of NAV</small></span><small>' + o.n + ' holding' + (o.n === 1 ? '' : 's') + (o.e > 0 ? ' · leverage ' + fX(o.nd / o.e) : '') + '</small><span class="gbar"><i style="width:' + (o.v / gmax * 100).toFixed(1) + '%"></i></span>' +
        '<span class="gnames">' + cs.filter((x) => x.m[grp] === k).sort((a, b) => (b.c.fairValue || 0) - (a.c.fairValue || 0)).map((x) => '<a data-rco="' + esc(x.c.name) + '" title="' + esc(x.m.sub || x.m.sector) + '"><i class="d' + x.m.st + '"></i>' + esc(x.c.name) + '</a>').join('') + '</span>' + stDots(o.s) + '</div>').join('') + '</div></div>'
    // all holdings
    const yo = (a, b) => (isNum(a) && isNum(b) && b !== 0 ? fD(a / Math.abs(b) - (b < 0 ? -1 : 1)) : '–')
    const shown = fil ? cs.filter((x) => (fil.t === 'status' ? x.m.st === fil.v : x.m[fil.t] === fil.v)) : cs
    const chip = fil ? '<div class="rfil">Showing ' + shown.length + ' of ' + cs.length + ': <b>' + esc(fil.t === 'status' ? SP[fil.v][1] : fil.v) + '</b> <button class="tlink" data-rfil="">show all</button></div>' : ''
    h += '<div id="rhold"></div>' + rSec('All holdings', 'select one for its report · change against ' + (prev ? esc(prev.p) : 'the previous report'), chip + '<div class="rtab"><table class="rt"><thead><tr><th class="l">Holding</th><th class="l">Sector · region</th><th class="l">Status</th><th>Value</th><th>% NAV</th><th>Revenue</th><th>vs prior</th><th>EBITDA margin</th><th>Net debt / EBITDA</th><th>Covenant</th><th>Headroom</th><th>Interest cover</th><th>Runway</th></tr></thead><tbody>' +
      shown.slice().sort((a, b) => (b.c.fairValue || 0) - (a.c.fairValue || 0)).map((x) => '<tr class="click" tabindex="0" data-rco="' + esc(x.c.name) + '"><td class="l"><b>' + esc(x.c.name) + '</b><br><small>' + (x.c.ownershipPct != null ? x.c.ownershipPct + ' % stake' : '') + (x.c.acquired ? ' · since ' + esc(x.c.acquired) : '') + '</small></td><td class="l"><a class="lk" data-rfil="' + esc('sector|' + x.m.sector) + '">' + esc(x.m.sector) + '</a>' + (x.m.sub ? ' <small>· ' + esc(x.m.sub) + '</small>' : '') + '<br><small><a class="lk" data-rfil="' + esc('region|' + x.m.region) + '">' + esc(x.m.region) + '</a>' + (x.c.country ? ' · ' + esc(x.c.country) : '') + '</small></td><td class="l">' + stPill(x.m.st, x.m.why) + '</td><td>' + fM(x.c.fairValue) + '</td><td>' + fP((x.c.fairValue || 0) / nav) + '</td><td>' + fM(x.m.rev) + '</td><td>' + (x.p ? yo(x.m.rev, ((x.p.pnl || {}).revenue)) : '<small>new</small>') + '</td><td>' + fP(x.m.margin) + '</td><td>' + (x.m.lev != null ? fX(x.m.lev) : x.m.nd != null && x.m.nd <= 0 ? '<small>net cash</small>' : '–') + '</td><td>' + fX(x.m.cov) + '</td><td>' + fP(x.m.head) + '</td><td>' + fX(x.m.icov) + '</td><td>' + (x.m.runway != null ? Math.round(x.m.runway) + ' mo' : '–') + '</td></tr>').join('') + '</tbody></table></div>' +
      '<p class="note">Company figures are GP-reported in the recorded report file (hash-anchored, not checked on-chain); % of NAV uses the live on-chain NAV. Status: covenant headroom (green from 20 %), otherwise net debt / EBITDA (green up to 3.5×), for loss-making companies the cash runway (green from 18 months); the GP can set it in the file with a note.</p>')
    return h
  }

  function coView(f, d, P, name) {
    const qs = P.ok.filter((q) => q.j.companies.some((c) => c.name === name))
    const back = '<div class="deckbar"><button class="btn ghost sm" data-rco="">← All holdings</button></div>'
    if (!qs.length) return back + '<p class="note">' + esc(name) + ' is not in any recorded report.</p>'
    const L = qs[qs.length - 1], c = L.j.companies.find((x) => x.name === name), m = coM(c), P0 = qs.length > 1 ? qs[qs.length - 2].j.companies.find((x) => x.name === name) : null
    const hist = histOf(c).filter((x) => !qs.some((q) => q.p === x.period) && x.period < qs[0].p)
    const all = hist.map((x) => ({ q: { p: x.period }, c: x.c, m: coM(x.c), pre: true })).concat(qs.map((q) => { const cc = q.j.companies.find((x) => x.name === name); return { q, c: cc, m: coM(cc) } }))
    const nav = navF(d), moic = nz(c.cost) ? c.fairValue / c.cost : null, inLast = P.ok[P.ok.length - 1] === L
    let h = back + '<div class="op"><div class="op-h"><div><span class="op-k">' + esc(f.symbol) + ' · ' + esc(m.sector) + (m.sub ? ' · ' + esc(m.sub) : '') + ' · ' + esc(m.region) + (c.country ? ' · ' + esc(c.country) : '') + '</span><h2>' + esc(name) + '</h2><p>' +
      (c.ownershipPct != null ? c.ownershipPct + ' % stake' : 'stake not stated') + (c.acquired ? ' · acquired ' + esc(c.acquired) : '') + ' · ' + stPill(m.st, m.why) + ' <small class="fa">' + esc(m.why) + '</small>' + (inLast ? '' : ' · <span class="pill warn">no longer in the latest report</span>') + '</p></div>' +
      '<div class="op-v"><span>Fair value ' + esc(L.p) + '</span><b>' + f0(c.fairValue) + '</b><small>' + fP(c.fairValue / nav) + ' of NAV · cost ' + f0(c.cost) + '</small></div></div>'
    h += rTiles([['Multiple on cost', fX(moic), P0 ? 'fair value ' + fD(c.fairValue / P0.fairValue - 1) + ' vs ' + esc(qs[qs.length - 2].p) : 'first report'], ['Revenue LTM', fM(m.rev), P0 && isNum((P0.pnl || {}).revenue) && m.rev != null ? fD(m.rev / P0.pnl.revenue - 1) + ' vs prior' : ''], ['EBITDA margin', fP(m.margin), 'EBITDA ' + fM(m.e)],
      ['Net debt / EBITDA', m.lev != null ? fX(m.lev) : m.nd != null && m.nd <= 0 ? 'net cash' : '–', m.cov ? 'covenant ' + fX(m.cov) + ' · headroom ' + fP(m.head) : 'no covenant reported'], ['Interest cover', fX(m.icov), m.rate != null ? 'rate ' + m.rate + ' %' : ''], ['Cash runway', m.runway != null ? Math.round(m.runway) + ' months' : '–', m.runway != null ? 'cash / monthly burn' : 'profitable or no cash figure']])
    const cats = all.map((x) => x.q.p)
    let ov = '<div class="rcols">' + rbar('Revenue and EBITDA (LTM)', cats, [{ n: 'Revenue', c: C_V, v: all.map((x) => x.m.rev) }, { n: 'EBITDA', c: C_E, v: all.map((x) => x.m.e) }], { n: 'EBITDA margin', c: C_LN, v: all.map((x) => (x.m.margin != null ? x.m.margin * 100 : null)), f: (v) => v.toFixed(0) + '%' }, { pre: hist.length }) +
      rbar('Net debt and leverage', cats, [{ n: 'Net debt', c: C_ND, v: all.map((x) => x.m.nd) }, { n: 'Fair value', c: C_E, v: all.map((x) => nz(x.c.fairValue)) }], { n: 'Net debt / EBITDA', c: C_LN, v: all.map((x) => x.m.lev), f: (v) => v.toFixed(1) + '×' }, { pre: hist.length }) + '</div>'
    const row = (k, fn, cls) => '<tr class="' + (cls || '') + '"><td>' + k + '</td>' + all.map((x) => '<td class="num' + (x.pre ? ' pre' : '') + '">' + fn(x) + '</td>').join('') + '</tr>'
    const kpiKeys = [...new Set(all.flatMap((x) => Object.keys(x.c.kpis || {})))].filter((k) => !['ebitdaMarginPct', 'netDebtToEbitda'].includes(k))
    const lab = (k) => k.replace(/([A-Z])/g, ' $1').replace(/Pct$/, ' %').replace(/^./, (s) => s.toUpperCase())
    ov += rSec('Financials by quarter', 'GP-reported, mUSDC' + (hist.length ? ' · grey columns: before PERMA (' + esc((c.history && c.history.note) || 'company history') + ')' : ''), '<div class="rtab"><table class="fin"><thead><tr><th></th>' + all.map((x) => '<th class="' + (x.pre ? 'pre' : '') + '">' + esc(x.q.p) + '</th>').join('') + '</tr></thead><tbody>' +
      '<tr class="hd"><td colspan="' + (cats.length + 1) + '">Profit and loss (LTM)</td></tr>' + row('Revenue', (x) => f0(x.m.rev)) + row('EBITDA', (x) => f0(x.m.e), 's') + row('EBITDA margin', (x) => fP(x.m.margin), 'm') + row('EBIT', (x) => f0(nz((x.c.pnl || {}).ebit))) + row('Net income', (x) => f0(nz((x.c.pnl || {}).netIncome))) +
      '<tr class="hd"><td colspan="' + (cats.length + 1) + '">Balance sheet</td></tr>' + row('Total assets', (x) => f0(nz((x.c.balanceSheet || {}).totalAssets))) + row('Cash', (x) => f0(x.m.cash)) + row('Net debt', (x) => f0(x.m.nd), 's') + row('Equity', (x) => f0(nz((x.c.balanceSheet || {}).equity))) + row('Net debt / EBITDA', (x) => fX(x.m.lev), 'm') +
      '<tr class="hd"><td colspan="' + (cats.length + 1) + '">Valuation</td></tr>' + row('Cost', (x) => f0(nz(x.c.cost))) + row('Fair value', (x) => f0(nz(x.c.fairValue)), 't') + row('Multiple on cost', (x) => fX(nz(x.c.cost) ? x.c.fairValue / x.c.cost : null), 'm') + row('Status', (x) => (x.pre ? '–' : stPill(x.m.st, x.m.why))) +
      (kpiKeys.length ? '<tr class="hd"><td colspan="' + (cats.length + 1) + '">Operating figures</td></tr>' + kpiKeys.map((k) => row(esc(lab(k)), (x) => { const v = (x.c.kpis || {})[k]; return isNum(v) ? v.toLocaleString('en-US') : v == null ? '–' : esc(String(v)) })).join('') : '') + '</tbody></table></div>')
    ov += '<div class="op-g"><section><h3>Valuation</h3><p>' + esc(c.valuationMethod || 'not stated') + '</p><h3>Source of the figures</h3><p>' + esc(c.source || 'not stated') + '</p></section><section><h3>Debt</h3>' +
      (c.debt ? '<dl class="op-dl"><div><dt>Lender</dt><dd>' + esc(m.lender || '–') + '</dd></div><div><dt>Gross debt</dt><dd>' + f0(m.gross) + '</dd></div><div><dt>Interest rate</dt><dd>' + (m.rate != null ? m.rate + ' %' : '–') + '</dd></div><div><dt>Covenant</dt><dd>' + (m.cov ? 'net debt / EBITDA ≤ ' + fX(m.cov) : '–') + '</dd></div><div><dt>Repayments</dt><dd>' + (m.mats ? Object.entries(m.mats).map(([y, v]) => esc(y) + ': ' + fM(v)).join(' · ') : '–') + '</dd></div></dl>'
        : '<p class="fa">' + (m.nd != null && m.nd <= 0 ? 'No debt: net cash of ' + f0(-m.nd) + '.' : 'The report gives no debt details for this company.') + '</p>') + '</section></div>'
    h += coTabs(f, d, c, L, qs, all, hist, m, ov, row, kpiKeys, lab)
    h += '<p class="op-f">From the recorded report' + (qs.length > 1 ? 's ' + qs.map((q) => esc(q.p)).join(', ') : ' ' + esc(L.p)) + (hist.length ? '; the ' + hist.length + ' grey quarters before that come from the company history inside the latest file, not from recorded reports' : '') + ' (file ' + esc(L.r.uri) + ', hash ' + esc(L.r.hash.slice(0, 10)) + '…' + (L.fl.state === 'ok' ? ', verified' : ', NOT verified') + '). Margins, leverage, cover, runway and status are computed here from the figures in the file.' + (L.j.example ? ' Example data.' : '') + '</p></div>'
    return h
  }

  // Company page: the tabs of a holding, as in the PERMA Testnet design. Statements, notes and decisions come from
  // the company's entry in the recorded report file; documents are generated from it and fingerprinted (SHA-256).
  const CO_TABS = [['onepager', 'One-pager'], ['overview', 'Overview'], ['kpis', 'KPIs'], ['balance', 'Balance sheet'], ['income', 'Income statement'], ['cash', 'Cash flow'],
    ['debt', 'Debt and maturities'], ['decisions', 'Decisions'], ['valuation', 'Valuation'], ['notes', 'Notes'], ['docs', 'Documents']]
  const CO_IS = [['Revenue', 'revenue', 's'], ['Cost of sales', 'costOfSales'], ['Gross profit', 'grossProfit', 's'], ['Personnel', 'personnel'], ['Other operating costs', 'otherOpex'], ['EBITDA', 'ebitda', 't'], ['Depreciation', 'depreciation'], ['EBIT', 'ebit', 's'], ['Interest', 'interest'], ['Tax and other', 'taxAndOther'], ['Net income', 'netIncome', 't']]
  const CO_BS = [['Fixed assets', 'fixedAssets'], ['Receivables', 'receivables'], ['Inventory', 'inventory'], ['Cash', 'cash'], ['Total assets', 'totalAssets', 't'], ['Equity', 'equity', 's'], ['Bank debt', 'bankDebt'], ['Payables', 'payables'], ['Other liabilities', 'otherLiabilities'], ['Total liabilities and equity', 'totalLiabilitiesAndEquity', 't']]
  const CO_CF = [['EBITDA (quarter)', 'ebitda'], ['Change in working capital', 'workingCapital'], ['Capex', 'capex'], ['Taxes paid', 'taxes'], ['Interest paid', 'interest'], ['Free cash flow', 'freeCashFlow', 't'], ['Change in bank debt', 'debtChange'], ['Equity raised', 'equityRaised']]
  const coQs = (c) => (c && c.statements && Array.isArray(c.statements.quarters) ? c.statements.quarters.filter((q) => q && q.period) : [])
  const fDE = (x) => (!isNum(x) ? '–' : (x < 0 ? '−' : '') + Math.round(Math.abs(x)).toLocaleString('de-DE'))
  function coStmt(qs, rows, key, sub) {
    const use = qs.filter((q) => q[key]); if (!use.length) return '<p class="note">No ' + esc(sub) + ' in the file. The GP adds them with the statements CSV in the report builder.</p>'
    return '<div class="rtab"><table class="fin"><thead><tr><th></th>' + use.map((q) => '<th class="' + (q.beforePERMA ? 'pre' : '') + '">' + esc(q.period) + (q.beforePERMA ? '<br><small>before</small>' : '') + '</th>').join('') + '</tr></thead><tbody>' +
      rows.map(([k, f, cls]) => '<tr class="' + (cls || '') + '"><td>' + esc(k) + '</td>' + use.map((q) => '<td class="num' + (q.beforePERMA ? ' pre' : '') + '">' + (isNum(q[key][f]) ? f0(q[key][f]) : '–') + '</td>').join('') + '</tr>').join('') + '</tbody></table></div>'
  }
  // implied enterprise value / EBITDA of an entry: stake value grossed up to 100 %, plus net debt
  const coMult = (c) => { const m = coM(c), own = nz(c.ownershipPct); return own > 0 && m.e > 0 && isNum(c.fairValue) && m.nd != null ? (c.fairValue / (own / 100) + m.nd) / m.e : null }
  // value bridge between two report entries: EBITDA growth, multiple change, net debt change, at PERMA's stake
  function coBridge(c0, c1) {
    const m0 = coM(c0), m1 = coM(c1), x0 = coMult(c0), x1 = coMult(c1), s = nz(c1.ownershipPct) / 100
    if (x0 == null || x1 == null || !s) return null
    const e = x0 * (m1.e - m0.e) * s, mu = (x1 - x0) * m1.e * s, dbt = -(m1.nd - m0.nd) * s, tot = c1.fairValue - c0.fairValue
    return { e, mu, dbt, other: tot - e - mu - dbt, tot, x0, x1 }
  }
  // ---- generated documents (English, German, German GAAP layout, one-slide presentation)
  function coDocEN(c, q) {
    const i = q.income || {}, b = q.balance || {}, cf = q.cashflow, li = (rows, o) => rows.map(([k, f, cls]) => '<tr class="' + (cls || '') + '"><td>' + esc(k) + '</td><td class="num">' + (isNum(o[f]) ? f0(o[f]) : '–') + '</td></tr>').join('')
    return '<div class="codoc dpage"><header class="dp-h"><span class="dp-k">Quarterly report · ' + esc(q.period) + (q.beforePERMA ? ' · before PERMA' : '') + '</span><h3>' + esc(c.name) + '</h3><i class="dp-rule"></i></header>' +
      '<p>' + esc(q.note || '') + '</p>' + (q.decisions && q.decisions.length ? '<h4>Decisions</h4><ul>' + q.decisions.map((x) => '<li>' + esc(x) + '</li>').join('') + '</ul>' : '') +
      '<div class="codoc-g"><div><h4>Income statement (LTM)</h4><table class="fin">' + li(CO_IS, i) + '</table></div><div><h4>Balance sheet</h4><table class="fin">' + li(CO_BS, b) + '</table></div>' +
      (cf ? '<div><h4>Cash flow (quarter)</h4><table class="fin">' + li(CO_CF, cf) + '</table></div>' : '') + '</div><footer class="dp-f"><span>Management accounts, unaudited. mUSDC.</span><b class="dp-wm">perma.</b></footer></div>'
  }
  const DE_IS = [['Umsatzerlöse', 'revenue', 's'], ['Umsatzkosten', 'costOfSales'], ['Rohertrag', 'grossProfit', 's'], ['Personalaufwand', 'personnel'], ['Sonstige betriebliche Aufwendungen', 'otherOpex'], ['EBITDA', 'ebitda', 't'], ['Abschreibungen', 'depreciation'], ['EBIT', 'ebit', 's'], ['Zinsaufwand', 'interest'], ['Steuern und Sonstiges', 'taxAndOther'], ['Ergebnis nach Steuern', 'netIncome', 't']]
  const DE_BS = [['Anlagevermögen', 'fixedAssets'], ['Forderungen', 'receivables'], ['Vorräte', 'inventory'], ['Liquide Mittel', 'cash'], ['Bilanzsumme', 'totalAssets', 't'], ['Eigenkapital', 'equity', 's'], ['Bankverbindlichkeiten', 'bankDebt'], ['Verbindlichkeiten aus Lieferungen und Leistungen', 'payables'], ['Sonstige Verbindlichkeiten', 'otherLiabilities'], ['Summe Passiva', 'totalLiabilitiesAndEquity', 't']]
  const DE_CF = [['EBITDA (Quartal)', 'ebitda'], ['Veränderung Working Capital', 'workingCapital'], ['Investitionen', 'capex'], ['Gezahlte Steuern', 'taxes'], ['Gezahlte Zinsen', 'interest'], ['Freier Cashflow', 'freeCashFlow', 't'], ['Veränderung Bankverbindlichkeiten', 'debtChange'], ['Eigenkapitalzuführung', 'equityRaised']]
  function coDocDE(c, q) {
    const i = q.income || {}, b = q.balance || {}, cf = q.cashflow, li = (rows, o) => rows.map(([k, f, cls]) => '<tr class="' + (cls || '') + '"><td>' + esc(k) + '</td><td class="num">' + fDE(o[f]) + '</td></tr>').join('')
    const m = i.revenue > 0 && isNum(i.ebitda) ? (i.ebitda / i.revenue * 100).toFixed(1).replace('.', ',') + ' %' : '–'
    return '<div class="codoc dpage"><header class="dp-h"><span class="dp-k">Quartalsbericht · ' + esc(q.period.replace('-Q', ' Q')) + (q.beforePERMA ? ' · vor Beteiligung PERMA' : '') + '</span><h3>' + esc(c.name) + '</h3><i class="dp-rule"></i></header>' +
      '<p><b>Lage der Gesellschaft.</b> Umsatz der letzten zwölf Monate ' + fDE(i.revenue) + ', EBITDA ' + fDE(i.ebitda) + ' (Marge ' + m + '), Nettofinanzverschuldung ' + fDE(isNum(b.bankDebt) && isNum(b.cash) ? b.bankDebt - b.cash : null) + '.</p>' +
      (q.note ? '<p><b>Bericht der Geschäftsführung (Originalfassung, englisch):</b> ' + esc(q.note) + '</p>' : '') +
      (q.decisions && q.decisions.length ? '<h4>Beschlüsse (englisch)</h4><ul>' + q.decisions.map((x) => '<li>' + esc(x) + '</li>').join('') + '</ul>' : '') +
      '<div class="codoc-g"><div><h4>Gewinn- und Verlustrechnung (LTM)</h4><table class="fin">' + li(DE_IS, i) + '</table></div><div><h4>Bilanz zum Quartalsende</h4><table class="fin">' + li(DE_BS, b) + '</table></div>' +
      (cf ? '<div><h4>Kapitalflussrechnung (Quartal)</h4><table class="fin">' + li(DE_CF, cf) + '</table></div>' : '') + '</div><footer class="dp-f"><span>Managementzahlen, ungeprüft. Beträge in mUSDC. Beispieldaten einer fiktiven Gesellschaft.</span><b class="dp-wm">perma.</b></footer></div>'
  }
  function coDocHGB(c, q) {
    const i = q.income || {}, b = q.balance || {}, n = (x) => fDE(x), neg = (x) => (isNum(x) ? fDE(-Math.abs(x)) : '–')
    const r = (k, v, cls) => '<tr class="' + (cls || '') + '"><td>' + k + '</td><td class="num">' + v + '</td></tr>'
    const uv = (b.receivables || 0) + (b.inventory || 0) + (b.cash || 0), vb = (b.bankDebt || 0) + (b.payables || 0) + (b.otherLiabilities || 0)
    return '<div class="codoc dpage"><header class="dp-h"><span class="dp-k">Zwischenabschluss zum Ende ' + esc(q.period.replace('-Q', ' Q')) + ' · Gliederung nach §§ 266, 275 HGB</span><h3>' + esc(c.name) + '</h3><i class="dp-rule"></i></header>' +
      '<div class="codoc-g"><div><h4>Bilanz – Aktiva</h4><table class="fin">' + r('A. Anlagevermögen', n(b.fixedAssets), 's') + r('B. Umlaufvermögen', n(uv), 's') + r('&nbsp;&nbsp;I. Vorräte', n(b.inventory), 'i') + r('&nbsp;&nbsp;II. Forderungen und sonstige Vermögensgegenstände', n(b.receivables), 'i') + r('&nbsp;&nbsp;IV. Kassenbestand, Guthaben bei Kreditinstituten', n(b.cash), 'i') + r('Summe Aktiva', n(b.totalAssets), 't') + '</table>' +
      '<h4>Bilanz – Passiva</h4><table class="fin">' + r('A. Eigenkapital', n(b.equity), 's') + r('C. Verbindlichkeiten', n(vb), 's') + r('&nbsp;&nbsp;2. gegenüber Kreditinstituten', n(b.bankDebt), 'i') + r('&nbsp;&nbsp;4. aus Lieferungen und Leistungen', n(b.payables), 'i') + r('&nbsp;&nbsp;8. sonstige Verbindlichkeiten', n(b.otherLiabilities), 'i') + r('Summe Passiva', n(b.totalLiabilitiesAndEquity), 't') + '</table></div>' +
      '<div><h4>Gewinn- und Verlustrechnung (Gesamtkostenverfahren, letzte zwölf Monate)</h4><table class="fin">' + r('1. Umsatzerlöse', n(i.revenue), 's') + r('5. Materialaufwand', neg(i.costOfSales)) + r('6. Personalaufwand', neg(i.personnel)) + r('7. Abschreibungen', neg(i.depreciation)) + r('8. sonstige betriebliche Aufwendungen', neg(i.otherOpex)) +
      r('Betriebsergebnis', n(i.ebit), 's') + r('13. Zinsen und ähnliche Aufwendungen', neg(i.interest)) + r('14.–16. Steuern und sonstige Posten', neg(i.taxAndOther)) + r('17. Ergebnis nach Steuern', n(i.netIncome), 't') + '</table></div></div>' +
      '<footer class="dp-f"><span>Verkürzter Zwischenabschluss aus den Managementzahlen, ungeprüft, keine Offenlegung nach § 325 HGB. Postennummern nach § 266 Abs. 2/3 und § 275 Abs. 2 HGB; nicht belegte Posten entfallen. Beträge in mUSDC. Beispieldaten einer fiktiven Gesellschaft.</span><b class="dp-wm">perma.</b></footer></div>'
  }
  // ---- company investor presentation: a ten-slide deck in the PERMA design, as of the chosen quarter
  // Bars (and an optional line on its own scale) as SVG in the deck palette; quarters before PERMA are dimmed.
  function deckChart(cats, bars, line, o) {
    o = o || {}; const W = 1000, H = 330, L0 = 64, R0 = line ? 64 : 16, T = 18, B = 40, n = cats.length || 1
    const vals = bars.flatMap((b) => b.v.filter(isNum)), mx = Math.max(1, ...vals.map((v) => Math.max(0, v))), mn = Math.min(0, ...vals)
    const y = (v) => T + (H - T - B) * (1 - (v - mn) / (mx - mn || 1)), gw = (W - L0 - R0) / n, bw = Math.min(46, gw * 0.7 / bars.length)
    const ticks = [0, 0.25, 0.5, 0.75, 1].map((t) => mn + (mx - mn) * t)
    let s = '<svg class="dchart" viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="none" role="img" aria-label="' + esc(o.label || '') + '">'
    s += ticks.map((t) => '<line x1="' + L0 + '" x2="' + (W - R0) + '" y1="' + y(t).toFixed(1) + '" y2="' + y(t).toFixed(1) + '" class="g"/><text x="' + (L0 - 8) + '" y="' + (y(t) + 4).toFixed(1) + '" class="ax" text-anchor="end">' + esc(fM(t)) + '</text>').join('')
    cats.forEach((cat, i) => {
      const pre = o.pre && o.pre[i], x0 = L0 + gw * i + (gw - bw * bars.length) / 2
      bars.forEach((b, k) => { const v = b.v[i]; if (!isNum(v)) return; const y1 = y(Math.max(0, v)), y2 = y(Math.min(0, v))
        s += '<rect x="' + (x0 + k * bw).toFixed(1) + '" y="' + y1.toFixed(1) + '" width="' + (bw - 3).toFixed(1) + '" height="' + Math.max(1, y2 - y1).toFixed(1) + '" rx="2" class="' + b.cls + (pre ? ' pre' : '') + '"/>' })
      s += '<text x="' + (L0 + gw * i + gw / 2).toFixed(1) + '" y="' + (H - 14) + '" class="ax' + (pre ? ' pre' : '') + '" text-anchor="middle">' + esc(cat.replace('-Q', ' Q')) + '</text>'
    })
    if (line) {
      const lv = line.v.filter(isNum), lmx = Math.max(...lv, 0.0001), lmn = Math.min(...lv, 0), ly = (v) => T + (H - T - B) * (1 - (v - lmn) / (lmx - lmn || 1))
      const pts = line.v.map((v, i) => (isNum(v) ? (L0 + gw * i + gw / 2).toFixed(1) + ',' + ly(v).toFixed(1) : null)).filter(Boolean)
      s += '<polyline points="' + pts.join(' ') + '" class="ln"/>' + line.v.map((v, i) => (isNum(v) ? '<circle cx="' + (L0 + gw * i + gw / 2).toFixed(1) + '" cy="' + ly(v).toFixed(1) + '" r="4" class="lp"/>' : '')).join('')
      s += [lmn, (lmn + lmx) / 2, lmx].map((t) => '<text x="' + (W - R0 + 8) + '" y="' + (ly(t) + 4).toFixed(1) + '" class="ax">' + esc(line.f(t)) + '</text>').join('')
    }
    return s + '</svg><div class="dleg">' + bars.map((b) => '<span><i class="' + b.cls + '"></i>' + esc(b.n) + '</span>').join('') + (line ? '<span><i class="ln"></i>' + esc(line.n) + '</span>' : '') + (o.pre && o.pre.some(Boolean) ? '<span><i class="pre"></i>before PERMA</span>' : '') + '</div>'
  }
  function coDocDeck(c, q, f) {
    const qs = coQs(c).filter((x) => x.period <= q.period), at = qs.length - 1, prev = qs[at - 1] || null, yAgo = qs[at - 4] || null
    const m = coM(c), x = coMult(c), inc = (z) => (z && z.income) || {}, bal = (z) => (z && z.balance) || {}
    const nd = (z) => (isNum(bal(z).bankDebt) && isNum(bal(z).cash) ? bal(z).bankDebt - bal(z).cash : null), mg = (z) => (inc(z).revenue > 0 && isNum(inc(z).ebitda) ? inc(z).ebitda / inc(z).revenue : null)
    const lev = (z) => (inc(z).ebitda > 0 && isNum(nd(z)) ? nd(z) / inc(z).ebitda : null), chg = (a, b) => (isNum(a) && isNum(b) && b !== 0 ? (a - b) / Math.abs(b) : null)
    const i = inc(q), b = bal(q), total = 10
    let no = 0
    const foot = () => '<footer><span>' + esc(c.name) + ' · investor presentation ' + esc(q.period) + ' · ' + no + ' / ' + total + '</span><b class="dp-wm">perma.</b></footer>'
    const slide = (kick, title, body) => { no++; return '<section class="slide"><header><span class="sk">' + esc(kick) + '</span><h2>' + title + '</h2><i class="dp-rule"></i></header><div class="sb">' + body + '</div>' + foot() + '</section>' }
    const tile = (k, v, s0) => '<div class="dt"><span class="k">' + k + '</span><span class="v">' + v + '</span><span class="s">' + (s0 || '&nbsp;') + '</span></div>'
    const kick = f.symbol + ' · ' + m.sector + (m.sub ? ' · ' + m.sub : '')
    const status = { g: 'green', a: 'amber', r: 'red' }[m.st] || '–'
    // 1 cover
    no++
    let h = '<section class="slide cover"><b class="dp-wm dp-wm-top">perma.</b><i class="glow"></i><div class="cv"><span class="sk">Investor presentation · ' + esc(q.period) + (q.beforePERMA ? ' · before PERMA' : '') + '</span><h1>' + esc(c.name) + '</h1><i class="dp-rule"></i>' +
      '<p class="cvsub">' + esc([m.sector, m.sub, c.country].filter(Boolean).join(' · ')) + '</p><p class="cvmeta">' + (c.ownershipPct != null ? c.ownershipPct + ' % held by ' + esc(f.name) : 'stake not stated') + (c.acquired ? ' · acquired ' + esc(c.acquired) : '') + '</p>' +
      '<div class="dtags"><span class="dtag ' + (m.st === 'g' ? 'ok' : m.st === 'a' ? 'warn' : 'bad') + '">status ' + status + '</span><span class="dtag warn">management figures, unaudited</span><span class="dtag">GP-reported</span></div></div>' + foot() + '</section>'
    // 2 at a glance
    h += slide(kick, 'At a glance', '<div class="dtiles">' +
      tile('Revenue LTM', fM(i.revenue), yAgo ? fD(chg(i.revenue, inc(yAgo).revenue)) + ' year on year' : '') + tile('EBITDA LTM', fM(i.ebitda), mg(q) != null ? 'margin ' + fP(mg(q)) : '') +
      tile('Net debt', fM(nd(q)), lev(q) != null ? fX(lev(q)) + ' EBITDA' + (m.cov ? ' · covenant ' + fX(m.cov) : '') : '') + tile('Fair value', f0(c.fairValue), 'cost ' + f0(c.cost) + ' · ' + fX(nz(c.cost) ? c.fairValue / c.cost : null) + ' on cost') +
      tile('Stake', c.ownershipPct != null ? c.ownershipPct + ' %' : '–', c.acquired ? 'since ' + esc(c.acquired) : '') + tile('Status', status, esc(m.why)) + '</div>' +
      (q.note ? '<p class="dlead">' + esc(q.note) + '</p>' : ''))
    // 3 the quarter
    const r3 = (l, a, p, fm) => '<tr><td class="l">' + l + '</td><td>' + fm(a) + '</td><td>' + (prev ? fm(p) : '–') + '</td><td>' + (prev && fm !== fP && fm !== fX ? fD(chg(a, p)) : prev && isNum(a) && isNum(p) ? (fm === fP ? ((a - p) * 100 >= 0 ? '+' : '−') + Math.abs((a - p) * 100).toFixed(1) + ' pt' : ((a - p) >= 0 ? '+' : '−') + Math.abs(a - p).toFixed(2) + '×') : '–') + '</td></tr>'
    h += slide(kick, 'The quarter', '<div class="dcols"><div><h3>What happened</h3>' + (q.note ? '<p class="dlead">' + esc(q.note) + '</p>' : '<p class="dmuted">No management note for this quarter.</p>') +
      '<h3 class="dgap">Decisions</h3>' + (q.decisions && q.decisions.length ? '<ul class="dl">' + q.decisions.map((y) => '<li>' + esc(y) + '</li>').join('') + '</ul>' : '<p class="dmuted">No decisions recorded.</p>') + '</div>' +
      '<div><h3>Against the prior quarter</h3><table class="dtab"><thead><tr><th class="l"></th><th>' + esc(q.period) + '</th><th>' + (prev ? esc(prev.period) : 'prior') + '</th><th>Change</th></tr></thead><tbody>' +
      r3('Revenue LTM', i.revenue, inc(prev).revenue, f0) + r3('EBITDA LTM', i.ebitda, inc(prev).ebitda, f0) + r3('EBITDA margin', mg(q), mg(prev), fP) + r3('Net income LTM', i.netIncome, inc(prev).netIncome, f0) +
      r3('Net debt', nd(q), nd(prev), f0) + r3('Net debt / EBITDA', lev(q), lev(prev), fX) + r3('Cash', b.cash, bal(prev).cash, f0) + r3('Equity', b.equity, bal(prev).equity, f0) + '</tbody></table></div></div>')
    // 4 trend
    const cats = qs.map((z) => z.period), pre = qs.map((z) => !!z.beforePERMA)
    h += slide(kick, 'Revenue and earnings over ' + qs.length + ' quarters', '<div class="dcols e"><div><h3>Revenue, last twelve months</h3>' +
      deckChart(cats, [{ n: 'Revenue LTM', cls: 'b2', v: qs.map((z) => inc(z).revenue) }], null, { pre, label: 'Revenue by quarter' }) + '</div><div><h3>EBITDA and margin</h3>' +
      deckChart(cats, [{ n: 'EBITDA LTM', cls: 'b1', v: qs.map((z) => inc(z).ebitda) }], { n: 'EBITDA margin', v: qs.map((z) => (mg(z) != null ? mg(z) * 100 : null)), f: (v) => v.toFixed(1) + ' %' }, { pre, label: 'EBITDA by quarter' }) + '</div></div>' +
      '<p class="dn2">Last twelve months at each quarter end, mUSDC. ' + (qs.length > 4 && isNum(inc(qs[0]).revenue) ? 'Revenue ' + fD(chg(i.revenue, inc(qs[0]).revenue)) + ' and EBITDA ' + fD(chg(i.ebitda, inc(qs[0]).ebitda)) + ' since ' + esc(qs[0].period) + '. ' : '') + (pre.some(Boolean) ? 'Dimmed quarters come from the seller\'s accounts, before PERMA.' : '') + '</p>')
    // 5 profit and loss
    const r5 = (l, k, cls) => '<tr class="' + (cls || '') + '"><td class="l">' + l + '</td><td>' + f0(i[k]) + '</td><td>' + (prev ? f0(inc(prev)[k]) : '–') + '</td><td>' + (yAgo ? f0(inc(yAgo)[k]) : '–') + '</td><td>' + (yAgo ? fD(i[k] < 0 && inc(yAgo)[k] < 0 ? chg(-i[k], -inc(yAgo)[k]) : chg(i[k], inc(yAgo)[k])) : '–') + '</td></tr>'
    h += slide(kick, 'Profit and loss, last twelve months', '<table class="dtab"><thead><tr><th class="l">mUSDC</th><th>' + esc(q.period) + '</th><th>' + (prev ? esc(prev.period) : 'prior') + '</th><th>' + (yAgo ? esc(yAgo.period) : 'year ago') + '</th><th>Year on year</th></tr></thead><tbody>' +
      CO_IS.map(([l, k, cls]) => r5(esc(l), k, cls === 't' ? 'tot' : cls === 's' ? 'sub' : '')).join('') + '</tbody></table><p class="dn2">mUSDC. For costs the change is in size: +4 % means the cost grew by 4 %.</p>')
    // 6 balance sheet and cash flow
    const cf = q.cashflow || null, li = (rows, o) => rows.map(([l, k, cls]) => '<tr class="' + (cls === 't' ? 'tot' : cls === 's' ? 'sub' : '') + '"><td class="l">' + esc(l) + '</td><td>' + f0(o[k]) + '</td></tr>').join('')
    h += slide(kick, 'Balance sheet and cash flow', '<div class="dcols e"><div><h3>Balance sheet at ' + esc(q.period) + '</h3><table class="dtab"><tbody>' + li(CO_BS, b) + '</tbody></table></div>' +
      '<div><h3>Cash flow in the quarter</h3>' + (cf ? '<table class="dtab"><tbody>' + li(CO_CF, cf) + '</tbody></table>' : '<p class="dmuted">No cash flow statement for this quarter.</p>') + '</div></div>')
    // 7 debt
    const mats = m.mats ? Object.entries(m.mats).sort() : []
    h += slide(kick, 'Debt and covenant', '<div class="dtiles d4">' + tile('Net debt / EBITDA', fX(lev(q)), m.cov ? 'covenant ≤ ' + fX(m.cov) : 'no covenant reported') +
      tile('Headroom', m.cov && lev(q) != null ? fP(1 - lev(q) / m.cov) : '–', 'green from 20 %, amber from 10 %') + tile('Interest rate', m.rate != null ? m.rate + ' %' : '–', esc(m.lender || 'lender not named')) + tile('Interest cover', fX(m.icov), 'EBITDA / interest') + '</div>' +
      '<div class="dcols e dgapt"><div><h3>Repayments due</h3>' + (mats.length ? deckChart(mats.map((z) => z[0]), [{ n: 'Repayment', cls: 'b2', v: mats.map((z) => nz(z[1])) }], null, { label: 'Repayments by year' }) : '<p class="dmuted">No repayment schedule in the file.</p>') + '</div>' +
      '<div><h3>Leverage by quarter</h3>' + deckChart(cats, [{ n: 'Net debt', cls: 'b2', v: qs.map(nd) }], { n: 'Net debt / EBITDA', v: qs.map(lev), f: (v) => v.toFixed(1) + '×' }, { pre, label: 'Net debt by quarter' }) + '</div></div>')
    // 8 valuation
    h += slide(kick, 'Valuation', '<div class="dcols"><div><div class="dtiles s2">' + tile('Fair value', f0(c.fairValue), 'at ' + (c.ownershipPct != null ? c.ownershipPct + ' %' : 'the stake')) + tile('Cost', f0(c.cost), c.acquired ? 'acquired ' + esc(c.acquired) : '') +
      tile('Multiple on cost', fX(nz(c.cost) ? c.fairValue / c.cost : null), 'fair value / cost') + tile('Implied EV / EBITDA', fX(x), 'from fair value, stake and net debt') + '</div></div>' +
      '<div><h3>Method</h3><p class="dlead">' + esc(c.valuationMethod || 'not stated') + '</p><h3 class="dgap">Source of the figures</h3><p>' + esc(c.source || 'not stated') + '</p></div></div>' +
      '<p class="dn2">Valuation as of the latest recorded report; it is the GP\'s statement and is not checked by the contracts.</p>')
    // 9 operating figures
    const kp = Object.entries(c.kpis || {}).filter(([, v]) => v != null && v !== '')
    const kl = (k) => ({ employees: 'Employees', warehouseM2: 'Warehouse space, m²', ebitdaMarginPct: 'EBITDA margin, %', netDebtToEbitda: 'Net debt / EBITDA' })[k] || k.replace(/([A-Z])/g, ' $1').replace(/^./, (y) => y.toUpperCase()).replace(/ Pct$/, ', %').replace(/ M2$/, ', m²')
    h += slide(kick, 'Operating figures', kp.length ? '<div class="dtiles' + (kp.length === 4 ? ' d4' : '') + '">' + kp.slice(0, 8).map(([k, v]) => tile(esc(kl(k)), isNum(v) ? v.toLocaleString('en-US') : esc(String(v)), '')).join('') + '</div>' : '<p class="dmuted">No operating figures in the report.</p>')
    // 10 sources
    h += slide(kick, 'Where the figures come from', '<table class="dtab"><tbody>' +
      '<tr><td class="l">Statements</td><td class="l">' + esc((c.statements && c.statements.note) || 'management accounts') + '</td></tr>' +
      '<tr><td class="l">History before PERMA</td><td class="l">' + esc((c.history && c.history.note) || 'none in the file') + '</td></tr>' +
      '<tr><td class="l">Debt</td><td class="l">' + esc(m.lender || 'lender not named') + (m.rate != null ? ', ' + m.rate + ' %' : '') + (m.cov ? ', covenant net debt / EBITDA ≤ ' + fX(m.cov) : '') + '</td></tr>' +
      '<tr><td class="l">Valuation</td><td class="l">' + esc(c.valuationMethod || 'not stated') + '</td></tr></tbody></table>' +
      '<p class="dn2">Generated from the company\'s entry in the report file whose hash is recorded on-chain. Figures are unaudited management accounts reported by the GP; the contracts record one value for the whole portfolio, not these figures. Example data of a fictitious company.</p>')
    return h
  }
  const CO_DOCS = [['en', 'Quarterly report', coDocEN, { kind: 'report', label: 'Report · EN', format: 'A4', lang: 'English' }],
    ['de', 'Quartalsbericht', coDocDE, { kind: 'report', label: 'Bericht · DE', format: 'A4', lang: 'Deutsch' }],
    ['hgb', 'Zwischenabschluss nach HGB', coDocHGB, { kind: 'stmt', label: 'Abschluss · HGB', format: 'A4', lang: 'Deutsch, §§ 266, 275 HGB' }],
    ['deck', 'Investor presentation', coDocDeck, { kind: 'deck', label: 'Presentation', format: '16:9 · 10 slides', lang: 'English' }]]
  // SHA-256 of each generated document, filled in after rendering
  async function coFingerprints() {
    const els = document.querySelectorAll('[data-fp]'); if (!els.length || !window.crypto || !crypto.subtle) return
    for (const el of els) { const txt = (state.rcdocs || {})[el.dataset.fp]; if (!txt || el.dataset.done) continue
      const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(txt)); el.textContent = [...new Uint8Array(h)].map((x) => x.toString(16).padStart(2, '0')).join('').slice(0, 16) + '…'; el.title = 'SHA-256 of this document as generated from the anchored report file'; el.dataset.done = '1' }
  }
  function coTabs(f, d, c, L, qs, all, hist, m, ov, row, kpiKeys, lab) {
    const sq = coQs(c), tab = CO_TABS.some((t) => t[0] === state.rcot) ? state.rcot : 'overview'
    const sel = sq.find((q) => q.period === state.rcq) || sq[sq.length - 1] || null
    const chips = sq.length ? '<div class="rchips">' + sq.map((q) => '<button class="chip' + (q === sel ? ' on' : '') + (q.beforePERMA ? ' pre' : '') + '" data-rcq="' + esc(q.period) + '">' + esc(q.period.replace('-Q', ' Q')) + '</button>').join('') + '</div>' : ''
    const bar = '<div class="seg cotabs">' + CO_TABS.map((t) => '<button aria-pressed="' + (t[0] === tab) + '" data-rcot="' + t[0] + '">' + t[1] + '</button>').join('') + '</div>'
    let body = ''
    if (tab === 'overview') body = ov
    else if (tab === 'onepager') {
      const lq = sq.filter((q) => !q.beforePERMA), q = sel || lq[lq.length - 1], prev = all.length > 1 ? all[all.length - 2] : null, yAgo = all.length > 4 ? all[all.length - 5] : null
      const kf = (k, fn, fmt) => '<tr><td>' + k + '</td><td class="num">' + fmt(fn(all[all.length - 1])) + '</td><td class="num">' + (prev ? fmt(fn(prev)) : '–') + '</td><td class="num">' + (yAgo ? fmt(fn(yAgo)) : '–') + '</td></tr>'
      body = chips + '<div class="onep"><div><h4>Company</h4><dl class="op-dl"><div><dt>Sector</dt><dd>' + esc(m.sector) + (m.sub ? ' · ' + esc(m.sub) : '') + '</dd></div><div><dt>Country</dt><dd>' + esc(c.country || '–') + ' · ' + esc(m.region) + '</dd></div><div><dt>PERMA stake</dt><dd>' + (c.ownershipPct != null ? c.ownershipPct + ' %' : '–') + (c.acquired ? ' since ' + esc(c.acquired) : '') + '</dd></div><div><dt>Cost / fair value</dt><dd>' + f0(c.cost) + ' / ' + f0(c.fairValue) + ' (' + fX(nz(c.cost) ? c.fairValue / c.cost : null) + ')</dd></div><div><dt>Lender</dt><dd>' + esc(m.lender || (m.nd != null && m.nd <= 0 ? 'none, net cash' : '–')) + '</dd></div><div><dt>Status</dt><dd>' + stPill(m.st, m.why) + ' <small class="fa">' + esc(m.why) + '</small></dd></div></dl>' +
        '<h4>Key figures</h4><div class="rtab"><table class="fin"><thead><tr><th></th><th>' + esc(all[all.length - 1].q.p) + '</th><th>' + (prev ? esc(prev.q.p) : 'prior') + '</th><th>' + (yAgo ? esc(yAgo.q.p) : 'year ago') + '</th></tr></thead><tbody>' +
        kf('Revenue LTM', (x) => x.m.rev, f0) + kf('EBITDA LTM', (x) => x.m.e, f0) + kf('EBITDA margin', (x) => x.m.margin, fP) + kf('Net debt', (x) => x.m.nd, f0) + kf('Net debt / EBITDA', (x) => x.m.lev, fX) + '</tbody></table></div></div>' +
        '<div><h4>' + (q ? 'Quarter ' + esc(q.period) + (q.beforePERMA ? ' (before PERMA)' : '') : 'Latest quarter') + '</h4><p>' + esc((q && q.note) || c.statusNote || 'No management note in the file.') + '</p>' +
        (q && q.decisions && q.decisions.length ? '<h4>Decisions</h4><ul>' + q.decisions.map((x) => '<li>' + esc(x) + '</li>').join('') + '</ul>' : '') +
        '<h4>Valuation</h4><p>' + esc(c.valuationMethod || 'not stated') + '</p>' + (q ? '<p><button class="btn ghost sm" data-rcprint="onep|' + esc(q.period) + '">Print one-pager</button></p>' : '') + '</div></div>'
    } else if (tab === 'kpis') {
      const growth = (x, i) => { const p = all[i - 4]; return p && p.m.rev > 0 && x.m.rev != null ? x.m.rev / p.m.rev - 1 : null }
      body = '<div class="rtab"><table class="fin"><thead><tr><th></th>' + all.map((x) => '<th class="' + (x.pre ? 'pre' : '') + '">' + esc(x.q.p) + '</th>').join('') + '</tr></thead><tbody>' +
        '<tr class="hd"><td colspan="' + (all.length + 1) + '">Profitability and growth</td></tr>' + row('EBITDA margin', (x) => fP(x.m.margin)) + '<tr><td>Revenue growth, year on year</td>' + all.map((x, i) => '<td class="num' + (x.pre ? ' pre' : '') + '">' + fD(growth(x, i)) + '</td>').join('') + '</tr>' +
        '<tr class="hd"><td colspan="' + (all.length + 1) + '">Debt</td></tr>' + row('Net debt / EBITDA', (x) => fX(x.m.lev)) + row('Covenant headroom', (x) => fP(x.m.head)) + row('Interest cover', (x) => fX(x.m.icov)) + row('Cash runway', (x) => (x.m.runway != null ? Math.round(x.m.runway) + ' mo' : '–')) +
        (kpiKeys.length ? '<tr class="hd"><td colspan="' + (all.length + 1) + '">Operating figures</td></tr>' + kpiKeys.map((k) => row(esc(lab(k)), (x) => { const v = (x.c.kpis || {})[k]; return isNum(v) ? v.toLocaleString('en-US') : v == null ? '–' : esc(String(v)) })).join('') : '') + '</tbody></table></div>' +
        '<p class="note">Computed from the figures in the file. Grey columns: before PERMA.</p>'
    } else if (tab === 'balance') body = coStmt(sq, CO_BS, 'balance', 'balance sheets')
    else if (tab === 'income') body = coStmt(sq, CO_IS, 'income', 'income statements')
    else if (tab === 'cash') body = coStmt(sq, CO_CF, 'cashflow', 'cash flow statements')
    else if (tab === 'debt') {
      const mats = m.mats ? Object.entries(m.mats).sort() : []
      body = '<div class="rtiles">' + [['Gross debt', f0(m.gross), m.lender ? esc(m.lender) : 'no lender named'], ['Interest rate', m.rate != null ? m.rate + ' %' : '–', m.interest != null ? 'about ' + f0(m.interest) + ' a year' : ''], ['Covenant', m.cov ? 'ND / EBITDA ≤ ' + fX(m.cov) : '–', m.head != null ? 'headroom ' + fP(m.head) : ''], ['Interest cover', fX(m.icov), 'EBITDA / interest']].map((t) => '<div><span class="k">' + t[0] + '</span><span class="v">' + t[1] + '</span><span class="s">' + (t[2] || '&nbsp;') + '</span></div>').join('') + '</div>' +
        '<div class="rcols">' + (mats.length ? rbar('Repayments due by year', mats.map((x) => x[0]), [{ n: 'Repayment', c: C_ND, v: mats.map((x) => nz(x[1])) }]) : '<p class="note">No repayment schedule in the file.</p>') +
        rbar('Leverage against the covenant', all.map((x) => x.q.p), [{ n: 'Net debt', c: C_ND, v: all.map((x) => x.m.nd) }], { n: 'Net debt / EBITDA', c: C_LN, v: all.map((x) => x.m.lev), f: (v) => v.toFixed(1) + '×' }, { pre: hist.length }) + '</div>' +
        (m.cov ? '<p class="note">Covenant test each quarter: net debt / EBITDA must stay at or below ' + fX(m.cov) + '. Headroom = 1 − leverage / covenant; green from 20 %, amber from 10 %.</p>' : '')
    } else if (tab === 'decisions') { const dq = sq.filter((q) => (q.decisions || []).length); body = dq.length ? '<div class="codec">' + dq.slice().reverse().map((q) => '<div><b>' + esc(q.period) + (q.beforePERMA ? ' <small>before PERMA</small>' : '') + '</b><ul>' + q.decisions.map((x) => '<li>' + esc(x) + '</li>').join('') + '</ul></div>').join('') + '</div>' : '<p class="note">No board decisions reported.</p>' }
    else if (tab === 'valuation') {
      const rec = all.filter((x) => !x.pre), last = rec[rec.length - 1], prv = rec.length > 1 ? rec[rec.length - 2] : null, br = prv ? coBridge(prv.c, last.c) : null
      body = '<div class="rcols">' + rbar('Fair value and cost', rec.map((x) => x.q.p), [{ n: 'Cost', c: C_V, v: rec.map((x) => nz(x.c.cost)) }, { n: 'Fair value', c: C_E, v: rec.map((x) => nz(x.c.fairValue)) }], { n: 'Implied EV / EBITDA', c: C_LN, v: rec.map((x) => coMult(x.c)), f: (v) => v.toFixed(1) + '×' }) +
        '<div class="rconc"><h3>Method</h3><p>' + esc(c.valuationMethod || 'not stated') + '</p><h3>Source of the figures</h3><p>' + esc(c.source || 'not stated') + '</p><h3>Implied multiple</h3><p>' + fX(coMult(c)) + ' EV / EBITDA, from fair value, stake and net debt</p></div></div>' +
        (br ? rSec('Value bridge ' + esc(prv.q.p) + ' → ' + esc(last.q.p), 'at PERMA\'s stake, mUSDC', '<div class="rtab"><table class="fin"><tbody>' +
          '<tr><td>Fair value ' + esc(prv.q.p) + '</td><td class="num">' + f0(prv.c.fairValue) + '</td></tr><tr><td>EBITDA growth <small>at the earlier multiple ' + fX(br.x0) + '</small></td><td class="num">' + f0(br.e) + '</td></tr>' +
          '<tr><td>Change of the multiple <small>' + fX(br.x0) + ' → ' + fX(br.x1) + '</small></td><td class="num">' + f0(br.mu) + '</td></tr><tr><td>Debt reduction <small>lower net debt raises the equity</small></td><td class="num">' + f0(br.dbt) + '</td></tr>' +
          (Math.abs(br.other) >= 1 ? '<tr><td>Other <small>stake or rounding</small></td><td class="num">' + f0(br.other) + '</td></tr>' : '') + '<tr class="t"><td>Fair value ' + esc(last.q.p) + '</td><td class="num">' + f0(last.c.fairValue) + '</td></tr></tbody></table></div>')
          : '<p class="note">' + (prv ? 'No value bridge: it needs positive EBITDA, net debt and a stake in both reports.' : 'The value bridge starts with the second recorded report of this company.') + '</p>')
    } else if (tab === 'notes') {
      const ns = sq.filter((q) => q.note).slice().reverse()
      body = (c.statusNote ? '<p class="dq">GP note on the status: ' + esc(c.statusNote) + '</p>' : '') + (ns.length ? '<div class="codec">' + ns.map((q) => '<div><b>' + esc(q.period) + (q.beforePERMA ? ' <small>before PERMA</small>' : '') + '</b><p>' + esc(q.note) + '</p></div>').join('') + '</div>' : '<p class="note">No quarterly notes in the file.</p>') +
        '<div class="op-g"><section><h3>Source of the figures</h3><p>' + esc(c.source || 'not stated') + '</p></section><section><h3>History</h3><p>' + esc((c.history && c.history.note) || 'No company history before PERMA in the file.') + '</p></section></div>'
    } else {
      // Documents: one group per quarter, a card per document; filter by kind; quarters before PERMA folded away
      state.rcdocs = {}
      const kind = ['all', 'report', 'stmt', 'deck'].includes(state.rcdkind) ? state.rcdkind : 'all'
      const docs = CO_DOCS.filter((x) => kind === 'all' || x[3].kind === kind)
      const qsR = sq.slice().reverse(), live = qsR.filter((q) => !q.beforePERMA), pre = qsR.filter((q) => q.beforePERMA)
      const card = (q, [k, t, fn, meta]) => {
        const key = k + '|' + q.period, html = fn(c, q, f); state.rcdocs[key] = html
        return '<article class="docc' + (state.rcdoc === key ? ' on' : '') + '"><span class="docc-k">' + esc(meta.label) + '</span><h4>' + esc(t) + '</h4>' +
          '<p class="docc-m">' + esc(meta.format) + ' · ' + esc(meta.lang) + '</p><p class="docc-fp" title="SHA-256 of the generated document"><span data-fp="' + esc(key) + '">…</span></p>' +
          '<div class="docc-b"><button class="btn sm" data-rcdoc="' + esc(key) + '">' + (state.rcdoc === key ? 'Shown above' : 'Open') + '</button><button class="btn ghost sm" data-rcprint="' + esc(key) + '">Print</button></div></article>'
      }
      const group = (q, i) => '<section class="docq"><div class="docq-h"><h3>' + esc(q.period.replace('-Q', ' · Q')) + '</h3>' + (i === 0 && !q.beforePERMA ? '<span class="docq-t">latest</span>' : '') + (q.beforePERMA ? '<span class="docq-t pre">before PERMA</span>' : '') +
        '<small>' + docs.length + ' document' + (docs.length === 1 ? '' : 's') + (q.note ? ' · ' + esc(q.note.split(/(?<=\.)\s/)[0].slice(0, 90)) : '') + '</small></div><div class="docg">' + docs.map((d0) => card(q, d0)).join('') + '</div></section>'
      const filt = '<div class="docbar"><div class="seg docf">' + [['all', 'All'], ['report', 'Reports'], ['stmt', 'Financial statements'], ['deck', 'Presentations']].map(([k, l]) => '<button aria-pressed="' + (kind === k) + '" data-rcdkind="' + k + '">' + l + '</button>').join('') + '</div>' +
        '<span class="docbar-n">' + live.length + ' quarter' + (live.length === 1 ? '' : 's') + ' with PERMA' + (pre.length ? ' · ' + pre.length + ' before' : '') + '</span>' +
        (CFG.reports ? '<button class="btn ghost sm" data-deck="open" title="The fund\'s quarterly investor presentation, made from the recorded report">Fund investor presentation →</button>' : '') + '</div>'
      const groups = live.map(group).join('') + (pre.length ? '<div class="docpre"><button class="btn ghost sm" data-rcdpre="1">' + (state.rcdpre ? 'Hide' : 'Show') + ' ' + pre.length + ' quarter' + (pre.length === 1 ? '' : 's') + ' before PERMA</button></div>' + (state.rcdpre ? pre.map((q) => group(q, 1)).join('') : '') : '')
      const viewer = state.rcdoc && state.rcdocs[state.rcdoc] ? (() => { const [k, per] = state.rcdoc.split('|'), d0 = CO_DOCS.find((x) => x[0] === k)
        return '<div class="codocview"><div class="deckbar"><span class="docv-t"><b>' + esc(d0 ? d0[1] : '') + '</b> · ' + esc(per) + '</span><button class="btn ghost sm" data-rcprint="' + esc(state.rcdoc) + '">Print' + (d0 && d0[3].kind === 'deck' ? ' (16:9)' : ' (A4)') + '</button><button class="btn ghost sm" data-rcdoc="">Close</button></div>' + (d0 && d0[3].kind === 'deck' ? '<div class="deck">' + state.rcdocs[state.rcdoc] + '</div>' : '<div class="dpage-wrap">' + state.rcdocs[state.rcdoc] + '</div>') + '</div>' })() : ''
      body = viewer + (sq.length ? filt + groups : '<p class="note">No quarterly statements in the file, so no documents can be generated.</p>') +
        '<p class="note">Generated from the company\'s entry in ' + esc(L.r.uri) + ', whose hash is recorded on-chain (' + esc(L.r.hash.slice(0, 10)) + '…' + (L.fl.state === 'ok' ? ', verified' : ', NOT verified') + '). The fingerprint identifies each generated document; any change to the underlying figures changes it.</p>'
      setTimeout(() => { coFingerprints().catch(() => {}) }, 0)
    }
    return '<div id="cotab">' + bar + body + '</div>'
  }
  function printCoDoc(key) {
    const f = cur(); if (!f || !state.rco) return
    const P = pfData(f), qs = P.ok.filter((q) => q.j.companies.some((c) => c.name === state.rco)); if (!qs.length) return
    const c = qs[qs.length - 1].j.companies.find((x) => x.name === state.rco), [kind, period] = key.split('|'), q = coQs(c).find((x) => x.period === period); if (!q) return
    let html
    if (kind === 'onep') { const sv = state.rcot; state.rcot = 'onepager'; state.rcq = period; renderReports(); const el = document.querySelector('#cotab .onep'); html = '<div class="codoc dpage"><header class="dp-h"><span class="dp-k">One-pager · ' + esc(period) + '</span><h3>' + esc(c.name) + '</h3><i class="dp-rule"></i></header>' + (el ? el.outerHTML : '') + '<footer class="dp-f"><span>Management figures, unaudited. mUSDC.</span><b class="dp-wm">perma.</b></footer></div>'; state.rcot = sv }
    else { const d0 = CO_DOCS.find((x) => x[0] === kind); if (!d0) return; html = d0[2](c, q, f) }
    let box = $('deckprint'); if (box) box.remove()
    box = document.createElement('div'); box.id = 'deckprint'; box.className = kind === 'deck' ? 'coprint' : 'coprint a4'; box.innerHTML = html; document.body.appendChild(box)
    document.body.classList.add('pdeck')
    const done = () => { document.body.classList.remove('pdeck'); const b = $('deckprint'); if (b) b.remove(); window.removeEventListener('afterprint', done) }
    window.addEventListener('afterprint', done); setTimeout(() => window.print(), 50)
  }

  function riskView(f, d) {
    const empty = pfEmpty(f); if (empty) return empty
    const P = pfData(f), { last, cs } = pfHold(P), nav = navF(d), pv = cs.reduce((a, x) => a + (x.c.fairValue || 0), 0) || 1
    const w = cs.map((x) => (x.c.fairValue || 0) / pv).sort((a, b) => b - a), hhi = w.reduce((a, x) => a + x * x, 0)
    const by = (fn) => { const o = {}; cs.forEach((x) => { const k = fn(x); o[k] = (o[k] || 0) + (x.c.fairValue || 0) }); return Object.entries(o).sort((a, b) => b[1] - a[1]) }
    const sect = by((x) => x.m.sector), reg = by((x) => x.m.region), stat = by((x) => SP[x.m.st][1]), holdV = cs.map((x) => [x.c.name, x.c.fairValue || 0]).sort((a, b) => b[1] - a[1])
    const Y = new Date(state.chainTime * 1000).getUTCFullYear()
    const gross = cs.reduce((a, x) => a + (x.m.gross || 0), 0), due = cs.reduce((a, x) => a + (x.m.mats ? Object.entries(x.m.mats).filter(([y]) => +y <= Y + 2).reduce((b, [, v]) => b + (nz(v) || 0), 0) : 0), 0)
    const amber = cs.filter((x) => x.m.st !== 'g').reduce((a, x) => a + (x.c.fairValue || 0), 0), lev = ltLev(cs), cashR = Number(d.vaultCash) / 1e6 / nav
    const rules = [['Largest holding', (w[0] || 0) * pv / nav, LIM.single, holdV[0] ? holdV[0][0] : ''], ['Top 3 holdings', (w.slice(0, 3).reduce((a, x) => a + x, 0)) * pv / nav, LIM.top3, 'of NAV'],
      ['Largest sector', sect[0] ? sect[0][1] / nav : 0, LIM.sector, sect[0] ? sect[0][0] : ''], ['Largest region', reg[0] ? reg[0][1] / nav : 0, LIM.region, reg[0] ? reg[0][0] : ''],
      ['Holdings on amber or red', amber / nav, LIM.amber, 'of NAV'], ['Debt due within two years', gross ? due / gross : 0, LIM.refi, 'of look-through gross debt, by ' + (Y + 2)],
      ['Look-through leverage', lev, LIM.lev, 'net debt / EBITDA, profitable companies', 'x'], ['Cash in the vault', cashR, LIM.cash, 'minimum, of NAV · on-chain', 'min']]
    const light = (r) => (r[4] === 'min' ? (r[1] >= r[2] ? 'g' : r[1] >= r[2] * 0.75 ? 'a' : 'r') : r[1] == null ? 'g' : r[1] <= r[2] * 0.85 ? 'g' : r[1] <= r[2] ? 'a' : 'r')
    const fr = (r, v) => (r[4] === 'x' ? fX(v) : fP(v))
    const nOk = rules.filter((r) => light(r) === 'g').length, nBad = rules.filter((r) => light(r) === 'r').length
    let h = rTiles([['Holdings', String(cs.length), 'effective number ' + (hhi ? (1 / hhi).toFixed(1) : '–')], ['Concentration (HHI)', Math.round(hhi * 1e4).toLocaleString('en-US'), hhi < 0.15 ? 'diversified' : hhi < 0.25 ? 'moderate' : 'concentrated'],
      ['Limits within range', nOk + ' of ' + rules.length, nBad + ' above the limit'], ['Look-through leverage', fX(lev), 'profitable companies'], ['Debt due within 2 years', fM(due), gross ? fP(due / gross) + ' of gross debt' : 'no debt reported']])
    h += rSec('Investment limits', 'green below 85 % of the limit, amber up to the limit, red above', '<div class="rtab"><table class="rt"><thead><tr><th class="l">Rule</th><th>Value</th><th>Limit</th><th class="l">Detail</th><th class="l">Status</th></tr></thead><tbody>' +
      rules.map((r) => '<tr><td class="l">' + esc(r[0]) + '</td><td>' + fr(r, r[1]) + '</td><td>' + (r[4] === 'min' ? '≥ ' : '≤ ') + fr(r, r[2]) + '</td><td class="l">' + esc(r[3]) + '</td><td class="l">' + stPill(light(r)) + '</td></tr>').join('') + '</tbody></table></div>' +
      '<p class="note">Monitoring limits, computed each time from the latest report (' + esc(last.p) + ') and the live NAV. The contract itself enforces at most 25 % of net assets per deployment and 20 % per revaluation period; these limits are guidance for the GP and holders.</p>')
    const bars = (title, arr, lim, kind) => '<div class="rconc"><h3>' + esc(title) + '</h3>' + arr.map(([k, v]) => '<div class="clk" ' + (kind === 'co' ? 'data-rco="' + esc(k) + '"' : 'data-rfil="' + esc(kind + '|' + (kind === 'status' ? ({ green: 'g', amber: 'a', red: 'r' })[k] : k)) + '"') + '><span>' + esc(k) + '</span><span class="gbar"><i style="width:' + Math.min(100, v / nav * 100 / (lim ? lim * 1.25 : 1)).toFixed(1) + '%;' + (lim && v / nav > lim ? 'background:var(--bad)' : '') + '"></i>' + (lim ? '<b style="left:' + (100 / 1.25).toFixed(1) + '%"></b>' : '') + '</span><span class="num">' + fP(v / nav) + '</span></div>').join('') + '</div>'
    h += rSec('Where the money is', 'in % of NAV · the line marks the limit', '<div class="rconcs">' + bars('By holding', holdV, LIM.single, 'co') + bars('By sector', sect, LIM.sector, 'sector') + bars('By region', reg, LIM.region, 'region') + bars('By status', stat, null, 'status') + '</div>')
    h += rSec('Risk by holding', esc(last.p), '<div class="rtab"><table class="rt"><thead><tr><th class="l">Holding</th><th>% NAV</th><th class="l">Status</th><th>Net debt / EBITDA</th><th>Covenant headroom</th><th>Interest cover</th><th>Runway</th><th>Gross debt</th><th>Due by ' + (Y + 2) + '</th></tr></thead><tbody>' +
      cs.map((x) => '<tr class="click" tabindex="0" data-rco="' + esc(x.c.name) + '"><td class="l"><b>' + esc(x.c.name) + '</b></td><td>' + fP((x.c.fairValue || 0) / nav) + '</td><td class="l">' + stPill(x.m.st, x.m.why) + '</td><td>' + fX(x.m.lev) + '</td><td>' + fP(x.m.head) + '</td><td>' + fX(x.m.icov) + '</td><td>' + (x.m.runway != null ? Math.round(x.m.runway) + ' mo' : '–') + '</td><td>' + fM(x.m.gross) + '</td><td>' + fM(x.m.mats ? Object.entries(x.m.mats).filter(([y]) => +y <= Y + 2).reduce((b, [, v]) => b + (nz(v) || 0), 0) : null) + '</td></tr>').join('') + '</tbody></table></div>')
    const risks = (last.j.fundLevel || {}).risks
    if (Array.isArray(risks) && risks.length) h += rSec('Risks named by the GP', esc(last.p), '<ul class="rnotes">' + risks.map((x) => '<li><span class="q">' + esc(last.p) + '</span><span>' + esc(x) + '</span></li>').join('') + '</ul>')
    return h
  }

  function retView(f, d) {
    const empty = pfEmpty(f); if (empty) return empty
    const P = pfData(f), { last, cs } = pfHold(P), j = last.j
    const sc = state.scan[state.selected], ev = sc ? sc.events : [], sum = (name, i) => ev.reduce((a, e) => (e.name === name ? a + e.args[i] : a), 0n)
    const deployed = sum('CapitalDeployed', 1), returned = sum('ProceedsReturned', 1), gain = d.investedValue + returned - deployed
    const cost = cs.reduce((a, x) => a + (nz(x.c.cost) || 0), 0), pv = j.portfolioValue || 0
    const pvT = { t: 'Portfolio value ' + j.period + ' (GP-reported)', r: cs.slice().sort((a, b) => (b.c.fairValue || 0) - (a.c.fairValue || 0)).map((x) => [C_E, x.c.name, f0(x.c.fairValue) + ' (cost ' + f0(x.c.cost) + ')']).concat([['transparent', 'Total', f0(pv)]]) }
    let h = rTiles([['Portfolio value', f0(pv), esc(j.period) + ' · report', pvT], ['Cost of current holdings', f0(cost), cs.length + ' holdings'], ['Multiple on cost', fX(cost ? pv / cost : null), 'unrealised ' + (pv - cost >= 0 ? '+' : '−') + fM(Math.abs(pv - cost))],
      ['Value created since launch', (gain < 0n ? '−' + amt(-gain) : amt(gain)), 'on-chain: value + proceeds − deployed'], ['Proceeds returned', amt(returned), 'from exits, on-chain'], ['Capital deployed', amt(deployed), 'on-chain']])
    const cats = P.ok.map((q) => q.p)
    h += '<div class="rcols">' + rbar('Portfolio value and cost by quarter', cats, [{ n: 'Cost of holdings', c: '#777D72', v: P.ok.map((q) => q.j.companies.reduce((a, c) => a + (nz(c.cost) || 0), 0)) }, { n: 'Portfolio value', c: C_E, v: P.ok.map((q) => q.j.portfolioValue) }], { n: 'Multiple on cost', c: C_LN, v: P.ok.map((q) => { const c0 = q.j.companies.reduce((a, c) => a + (nz(c.cost) || 0), 0); return c0 ? q.j.portfolioValue / c0 : null }), f: (v) => v.toFixed(2) + '×' })
    // value bridge between the last two reports
    if (P.ok.length > 1) {
      const a = P.ok[P.ok.length - 2].j, pm = {}; a.companies.forEach((c) => { pm[c.name] = c })
      const added = j.companies.filter((c) => !pm[c.name]), kept = j.companies.filter((c) => pm[c.name]), gone = a.companies.filter((c) => !j.companies.some((x) => x.name === c.name))
      const rv = kept.reduce((s, c) => s + c.fairValue - pm[c.name].fairValue, 0), nw = added.reduce((s, c) => s + c.fairValue, 0), ex = gone.reduce((s, c) => s + (c.fairValue || 0), 0)
      const li = (k, v, cls) => '<div><span>' + k + '</span><span class="num ' + (cls || '') + '">' + v + '</span></div>'
      h += rSec('Value bridge', esc(a.period) + ' → ' + esc(j.period), '<div class="rbridge">' + li('Portfolio value ' + esc(a.period), f0(a.portfolioValue)) + li('New investments' + (added.length ? ' <small>' + esc(added.map((c) => c.name).join(', ')) + '</small>' : ''), '+' + f0(nw), 'up') +
        kept.map((c) => li('Revaluation ' + esc(c.name), (c.fairValue - pm[c.name].fairValue >= 0 ? '+' : '−') + f0(Math.abs(c.fairValue - pm[c.name].fairValue)), c.fairValue >= pm[c.name].fairValue ? 'up' : 'dn')).join('') +
        li('Exits and write-offs' + (gone.length ? ' <small>' + esc(gone.map((c) => c.name).join(', ')) + ', prior value</small>' : ''), (ex ? '−' : '') + f0(ex), 'dn') + li('Portfolio value ' + esc(j.period), f0(j.portfolioValue)) + '</div>' +
        '<p class="note">Revaluations total ' + (rv >= 0 ? '+' : '−') + f0(Math.abs(rv)) + '. Exit proceeds are booked on-chain when returned to the vault (see Overview › Investments and valuations).</p>')
    } else h += rSec('Value bridge', '', '<p class="note">One report so far: the bridge appears with the second quarter.</p>')
    h += '</div>'
    const mon = (s) => { const m = /^(\d{4})-(\d{2})/.exec(s || ''); if (!m) return null; const t = new Date(state.chainTime * 1000); return (t.getUTCFullYear() - +m[1]) * 12 + t.getUTCMonth() + 1 - +m[2] }
    h += rSec('Returns by holding', esc(j.period), '<div class="rtab"><table class="rt"><thead><tr><th class="l">Holding</th><th>Since</th><th>Months held</th><th>Cost</th><th>Fair value</th><th>Gain</th><th>Multiple on cost</th><th>vs prior quarter</th><th class="l">Valuation</th></tr></thead><tbody>' +
      cs.slice().sort((a, b) => (b.c.fairValue || 0) - (a.c.fairValue || 0)).map((x) => '<tr class="click" tabindex="0" data-rco="' + esc(x.c.name) + '"><td class="l"><b>' + esc(x.c.name) + '</b></td><td>' + esc(x.c.acquired || '–') + '</td><td>' + (mon(x.c.acquired) != null ? mon(x.c.acquired) : '–') + '</td><td>' + f0(x.c.cost) + '</td><td>' + f0(x.c.fairValue) + '</td><td class="' + ((x.c.fairValue || 0) >= (x.c.cost || 0) ? 'up' : 'dn') + '">' + ((x.c.fairValue || 0) - (x.c.cost || 0) >= 0 ? '+' : '−') + f0(Math.abs((x.c.fairValue || 0) - (x.c.cost || 0))) + '</td><td>' + fX(nz(x.c.cost) ? x.c.fairValue / x.c.cost : null) + '</td><td>' + (x.p ? fD(x.c.fairValue / x.p.fairValue - 1) : '<small>new</small>') + '</td><td class="l wrap"><small>' + esc(x.c.valuationMethod || '–') + '</small></td></tr>').join('') + '</tbody></table></div>')
    const pl = (j.fundLevel || {}).pipeline
    if (Array.isArray(pl) && pl.length) h += rSec('Pipeline and deal ideas', 'from the GP, not committed', '<ul class="rnotes">' + pl.map((x) => '<li><span class="q">idea</span><span>' + esc(x) + '</span></li>').join('') + '</ul>')
    return h
  }

  // Fund return figures, all from on-chain events and balances.
  function fundRet(d, ev, sc, primary, followOn, deployed, returned) {
    const N = (x) => Number(x) / 1e6, paid = N(primary + followOn), nav = N(d.netAssets)
    const fr = (k, v, cls, note) => '<tr class="' + (cls || '') + '"><td>' + k + (note ? ' <small>' + note + '</small>' : '') + '</td><td class="num">' + v + '</td></tr>'
    const x = (v) => (paid > 0 ? (v / paid).toFixed(2) + '×' : '–')
    // dated investor cash flows: purchases out, today's net assets as the closing value (the fund pays no dividends)
    const ts = (e) => (sc && sc.ts && sc.ts[e.block] !== undefined ? sc.ts[e.block] : null)
    const cf = ev.filter((e) => (e.name === 'Purchased' || e.name === 'IssueHarvested') && ts(e) != null)
      .map((e) => [ts(e), -N(e.args[1])])
    cf.push([state.chainTime, nav])
    const t0 = cf.length ? Math.min(...cf.map((c) => c[0])) : state.chainTime, yrs = (state.chainTime - t0) / 31557600
    let irr = null
    if (cf.length > 1 && yrs > 0) {
      const npv = (r) => cf.reduce((a, [t, v]) => a + v / Math.pow(1 + r, (t - t0) / 31557600), 0)
      let lo = -0.99, hi = 100; if (npv(lo) * npv(hi) < 0) { for (let i = 0; i < 200; i++) { const m = (lo + hi) / 2; if (npv(lo) * npv(m) <= 0) hi = m; else lo = m } irr = (lo + hi) / 2 }
    }
    const ret = Number(d.navPerToken) / 1e6 - 1, days = Math.round(yrs * 365.25)
    return '<div class="rsec"><div class="sechead"><h2>Fund returns</h2><small>from events and balances, on-chain</small></div><div class="rtab"><table class="fin"><tbody>' +
      fr('Paid-in capital', f0(paid), '', 'primary sale + new tokens sold') + fr('Net assets today', f0(nav), 's') +
      fr('TVPI', x(nav), 't', 'net assets / paid-in; no distributions, the fund pays no dividends') +
      fr('NAV per token since launch', (ret >= 0 ? '+' : '−') + Math.abs(ret * 100).toFixed(2) + ' %', '', 'issued at $1.00, ' + days + ' days ago') +
      fr('IRR', irr == null ? '–' : yrs < 1 ? 'n/m' : (irr * 100).toFixed(1) + ' %', '', yrs < 1 ? 'not meaningful under one year (annualised it would be ' + (irr == null ? '–' : (irr * 100).toFixed(0) + ' %') + ')' : 'annualised, dated cash flows') +
      fr('Capital deployed', paid > 0 ? fP(N(deployed - returned) / paid) : '–', '', 'net of proceeds, of paid-in') + fr('Cash share of NAV', nav ? fP(N(d.vaultCash) / nav) : '–', '', 'vault cash') + '</tbody></table></div></div>'
  }
  // Portfolio at a glance: the latest recorded report, added up across holdings, labelled GP-reported.
  function pfGlance(f, d) {
    const P = pfData(f); if (!P.ok.length) return ''
    const { last, prev, cs } = pfHold(P), nav = navF(d), sum = (a, fn) => a.reduce((t, x) => t + (fn(x) || 0), 0)
    const rev = sum(cs, (x) => x.m.rev), e = sum(cs, (x) => x.m.e), fv = sum(cs, (x) => nz(x.c.fairValue)), cost = sum(cs, (x) => nz(x.c.cost))
    const lfl = cs.filter((x) => x.p), lr0 = sum(lfl, (x) => nz((x.p.pnl || {}).revenue)), lr1 = sum(lfl, (x) => x.m.rev), le0 = sum(lfl, (x) => nz((x.p.pnl || {}).ebitda)), le1 = sum(lfl, (x) => x.m.e)
    const n = { g: 0, a: 0, r: 0 }, v = { g: 0, a: 0, r: 0 }; cs.forEach((x) => { n[x.m.st]++; v[x.m.st] += x.c.fairValue || 0 })
    const near = cs.filter((x) => x.m.head != null && x.m.head < 0.2).length, lev = ltLev(cs)
    let h = rTiles([['Revenue LTM', fM(rev), lfl.length && lr0 ? 'like-for-like ' + fD(lr1 / lr0 - 1) + ' vs ' + esc(prev.p) : 'all holdings, ' + esc(last.p)],
      ['EBITDA LTM', fM(e), (rev ? 'margin ' + fP(e / rev) : '') + (lfl.length && le0 > 0 ? ' · lfl ' + fD(le1 / le0 - 1) : '')],
      ['Multiple on cost', cost ? fX(fv / cost) : '–', 'fair value ' + f0(fv) + ' / cost ' + f0(cost)],
      ['Look-through leverage', fX(lev), near ? near + ' close to a covenant (headroom under 20 %)' : 'no covenant under 20 % headroom'],
      ['Status', n.g + ' / ' + n.a + ' / ' + n.r, 'green / amber / red · ' + (nav ? fP(v.a / nav) + ' amber, ' + fP(v.r / nav) + ' red of NAV' : '')]])
    h += '<div class="rtab"><table class="rt"><thead><tr><th class="l">Holding</th><th class="l">Sector</th><th>Fair value</th><th>of NAV</th><th>Revenue LTM</th><th>EBITDA margin</th><th>Net debt / EBITDA</th><th class="l">Status</th></tr></thead><tbody>' +
      cs.slice().sort((a, b) => (b.c.fairValue || 0) - (a.c.fairValue || 0)).map((x) => '<tr class="click" tabindex="0" data-rco="' + esc(x.c.name) + '"><td class="l"><b>' + esc(x.c.name) + '</b></td><td class="l">' + esc(x.m.sector) + '</td><td>' + f0(x.c.fairValue) + '</td><td>' + (nav ? fP((x.c.fairValue || 0) / nav) : '–') + '</td><td>' + fM(x.m.rev) + '</td><td>' + fP(x.m.margin) + '</td><td>' + (x.m.lev != null ? fX(x.m.lev) : x.m.nd != null && x.m.nd <= 0 ? 'net cash' : '–') + '</td><td class="l">' + stPill(x.m.st, x.m.why) + '</td></tr>').join('') + '</tbody></table></div>'
    return rSec('Portfolio at a glance', '<span class="pill warn">GP-reported</span> from the ' + esc(last.p) + ' report' + (last.j.example ? ' · example data' : '') + ' · click a holding for its page', h)
  }

  // Net assets and NAV per token over time, as two charts in the report (same form as a company's "Net debt and
  // leverage"): 9 dates from launch to now, read from the contract (naHistory). Kept for 10 minutes per fund.
  function navCharts(f) {
    const c = state.navc
    const fresh = c && c.fund === f.fund && c.html && Date.now() - c.at < 600000
    // wait for the fund's event history: it says when the sale closed, where the series starts
    // (or for the launch block remembered from an earlier visit, so a returning visitor does not wait)
    const sc = state.scan[state.selected], ready = naLaunch(f) != null || (sc && (sc.events.some((e) => e.name === 'SaleClosed') || sc.next >= state.block - 100))
    if (ready && !fresh && !(c && c.fund === f.fund && c.loading)) loadNavCharts(f).catch(() => {})
    return (c && c.fund === f.fund && c.html) || '<div class="rcols navcharts"><div class="rsec"><div class="sechead"><h2>Net assets</h2></div><p class="note">Reading net assets at past dates from the chain…</p></div><div class="rsec"><div class="sechead"><h2>NAV per token and market price</h2></div><p class="note">…</p></div></div>'
  }
  const naLaunchKey = (f) => 'perma.launch.' + CFG.chainId + '.' + f.fund.toLowerCase()
  function naLaunch(f) {
    const sc = state.scan[state.selected], e = sc && sc.events.find((x) => x.name === 'SaleClosed')
    if (e) { try { localStorage.setItem(naLaunchKey(f), String(e.block)) } catch (er) { } return e.block }
    try { const v = localStorage.getItem(naLaunchKey(f)); return v ? Number(v) : null } catch (er) { return null }
  }
  async function loadNavCharts(f) {
    const prev = state.navc && state.navc.fund === f.fund ? state.navc.html : null
    state.navc = { fund: f.fund, loading: true, html: prev, at: 0 }
    const sc = state.scan[state.selected], evs = (sc && sc.events) || []
    // from the close of the sale (before it the fund holds no net assets), else from the first event
    const l0 = naLaunch(f), launch = l0 != null ? l0 : evs.length ? evs[0].block : (CFG.deployBlock || 0), head = state.block
    let H = null
    try { H = await naHistory(f.fund, launch, head, 9) } catch (e) { H = null }
    if (!H) { state.navc = { fund: f.fund, html: '<p class="note">Net assets over time need an endpoint that keeps old state; none answered.</p>', at: Date.now() }; return }
    // from the first date with assets; dates labelled short: the day where it changes, otherwise the hour
    const k0 = Math.max(0, H.pts.findIndex((p) => p.na > 0)), P = H.pts.slice(k0).length > 1 ? H.pts.slice(k0) : H.pts, span = P[P.length - 1].t - P[0].t
    let lastDay = ''
    const cats = P.map((p) => { const dt = new Date(p.t * 1000), day = dt.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }), hh = String(dt.getHours()).padStart(2, '0')
      if (span >= 4 * 86400) return day
      const lab = span < 86400 ? hh + ':' + String(dt.getMinutes()).padStart(2, '0') : (day !== lastDay ? day + ' ' : '') + hh + 'h'
      lastDay = day; return lab })
    const usd3 = (v) => '$' + v.toFixed(3), usd4 = (v) => '$' + v.toFixed(4)
    const A = rbar('Net assets', cats, [{ n: 'Net assets', c: C_E, v: P.map((p) => p.na) }, { n: 'Investments (GP valuation)', c: C_V, v: P.map((p) => p.inv) }],
      { n: 'Cash share of net assets', c: C_LN, v: P.map((p) => (p.na > 0 ? (p.cash + p.pol) / p.na * 100 : null)), f: (v) => v.toFixed(0) + ' %' })
    const B = rbar('NAV per token and market price', cats, [{ n: 'NAV per token', c: C_E, v: P.map((p) => (p.na > 0 ? p.nav : null)) }, { n: 'Market price', c: C_ND, v: P.map((p) => (p.px > 0 ? p.px : null)) }],
      { n: 'Market price vs NAV', c: C_LN, v: P.map((p) => (p.nav > 0 && p.px > 0 ? (p.px / p.nav - 1) * 100 : null)), f: (v) => (v >= 0 ? '+' : '−') + Math.abs(v).toFixed(1) + ' %' }, { fmt: usd3, tip: usd4 })
    const z = P[P.length - 1], a = P.find((p) => p.na > 0) || P[0]
    const html = '<div class="rcols navcharts">' + A + B + '</div><p class="note">Read from the contract at ' + P.length + ' dates since launch (' + esc(H.url.replace(/^https?:\/\//, '').split('/')[0]) + '). Net assets ' +
      (a.na > 0 ? (z.na >= a.na ? '+' : '−') + Math.abs((z.na / a.na - 1) * 100).toFixed(1) + ' % since ' + esc(cats[P.indexOf(a)]) : 'since launch') + ', NAV per token ' + (z.nav ? usd4(z.nav) : '–') +
      '. <a class="lk" data-nachart="1" role="button" tabindex="0">Day-by-day detail ↗</a></p>'
    state.navc = { fund: f.fund, html, at: Date.now() }
    if (state.detail) renderReports()
  }
  function renderReports() {
    if (state.deck) { PUT('reports').h = deckHtml(); return }
    const d = state.detail, f = cur(), sc = state.scan[state.selected], s = esc(d.symbol), m = state.me
    const ev = sc ? sc.events : []
    const sum = (name, i) => ev.reduce((a, e) => (e.name === name ? a + e.args[i] : a), 0n)
    const when = (e) => (sc && sc.ts[e.block] !== undefined ? clock(sc.ts[e.block], true) : 'block ' + e.block)
    const txl = (e) => '<a target="_blank" rel="noopener" href="' + esc(CFG.explorer) + '/tx/' + esc(e.tx) + '">tx</a>'
    const primary = sum('Purchased', 1)
    const followOn = ev.reduce((a, e) => (e.name === 'IssueHarvested' ? a + e.args[1] : a), 0n)
    const deployed = sum('CapitalDeployed', 1), returned = sum('ProceedsReturned', 1)
    const bbSpent = sum('BuybackExecuted', 1), bbBurned = sum('BuybackExecuted', 2)
    const feeTok = sum('ManagementFeeMinted', 1), feeClaimed = sum('Claimed', 1)
    const poolFees = sum('FeesCollected', 0), feeTokBurned = sum('FeesCollected', 1)
    const gain = d.investedValue + returned - deployed
    const sg = (x) => (x < 0n ? '−' + amt(-x) : amt(x))
    const neg = (x) => (x === 0n ? '0' : '−' + amt(x))
    const tile = (k, v, sub) => '<div><span class="k">' + k + '</span><span class="v">' + v + '</span><span class="s">' + (sub || '&nbsp;') + '</span></div>'
    const open = d.saleClosed
    let h = '<div class="sec"><div class="crumbs"><button data-tab="funds">Funds</button><i>›</i><span>' + esc(f.name) + '</span><i>›</i><span>Report</span>' + (CFG.reports ? '<span class="uspacer"></span><button class="btn sm" data-deck="open">Quarterly investor presentation</button>' : '') + '</div>' +
      '<h1>' + esc(f.name) + ': fund report</h1><p class="lead">As of block ' + state.block.toLocaleString('en-US') + ', ' + esc(clock(state.chainTime, true)) + '. Every figure is read from the contracts or added up from their events.</p></div>' +
      (sc && sc.failed ? '<p class="dq">The event history could not be fully loaded from the public endpoint. Totals built from events may be incomplete; balances and NAV are unaffected.</p>' : '') +
      '<div class="rtiles">' +
      '<div class="clk" data-nachart="1" role="button" tabindex="0" title="Show how net assets developed"><span class="k">Net assets</span><span class="v">' + amt(d.netAssets) + '</span><span class="s">mUSDC</span></div>' + '<div class="clk" data-nachart="nav" role="button" tabindex="0" title="Show how NAV per token developed"><span class="k">NAV per token</span><span class="v">' + usd(d.navPerToken) + '</span><span class="s">net assets / outstanding supply</span></div>' +
      tile('Market price', open ? usd(d.marketPrice) : '–', open ? gapText(Number(d.premiumBps)) + ' vs NAV' : 'market not open') +
      tile('Invested value', amt(d.investedValue), '<span class="pill warn">GP-reported</span>') +
      tile('Vault cash', amt(d.vaultCash), 'mUSDC, on-chain') + tile('Value created', sg(gain), 'reported value + proceeds − cost') +
      tile('Pool fees', amt(poolFees), 'earned by the fund\'s liquidity') + tile('Fee tokens minted', amt(feeTok), d.feeCap != null ? d.feeTranchesMinted + ' of ' + d.feeCap + ' tranches · older contract with a cap' : d.feeTranchesMinted + ' tranches · no end date') + '</div>'

    const sub = ['overview', 'portfolio', 'risk', 'returns'].includes(state.rsub) ? state.rsub : 'overview'
    if (state.rco && state.rcoFund !== f.fund) state.rco = null
    // one tab per sub-fund: switching keeps the open sub-tab
    if (state.funds.length > 1) h = '<div class="seg rfunds">' + state.funds.map((ff, i) => { const rl = (state.reports || {})[ff.fund]
      return '<button data-rfund="' + i + '" aria-pressed="' + (i === state.selected) + '"><b>' + esc(ff.symbol) + '</b><small>' + esc(ff.name) + (rl && rl.length ? ' · ' + esc(rl[rl.length - 1].period) : '') + '</small></button>' }).join('') + '</div>' + h
    h += '<div class="seg rsecs" id="rsub">' + [['overview', 'Overview'], ['portfolio', 'Portfolio companies'], ['risk', 'Risk and concentration'], ['returns', 'Returns']].map(([k, l]) => '<button data-rsub="' + k + '" aria-pressed="' + (sub === k) + '">' + l + '</button>').join('') + '</div>'
    if (sub !== 'overview') { h += sub === 'portfolio' ? pfView(f, d) + (state.rco ? '' : renderCompanies(f, d, s, true)) : sub === 'risk' ? riskView(f, d) : retView(f, d); PUT('reports').h = h; return }
    h += navCharts(f)
    const fr = (k, v, cls, note) => '<tr class="' + (cls || '') + '"><td>' + k + (note ? ' <small>' + note + '</small>' : '') + '</td><td class="num">' + v + '</td></tr>'
    h += '<div class="rgrid"><div class="rsec"><div class="sechead"><h2>Statement of net assets</h2><small>mUSDC</small></div><div class="rtab"><table class="fin"><tbody>' +
      '<tr class="hd"><td colspan="2">Assets</td></tr>' +
      fr('Vault cash', amt(d.vaultCash), '', 'read on-chain') +
      fr('mUSDC in the fund\'s pool positions', amt(d.polCash), '', 'read on-chain, at today\'s price') +
      fr('Investments', amt(d.investedValue), '', 'reported by the GP') +
      fr('Net assets', amt(d.netAssets), 't') +
      '<tr class="hd"><td colspan="2">Tokens (' + s + ')</td></tr>' +
      fr('Total supply', amt(d.totalSupply)) + fr('Less: the fund\'s tokens in the pool', neg(d.polTokens), '', 'treasury stock') +
      fr('Outstanding supply', amt(d.outstandingSupply), 's') + fr('NAV per token', usd(d.navPerToken), 't') + '</tbody></table></div></div>'

    h += '<div class="rsec"><div class="sechead"><h2>Capital account since launch</h2><small>from events, mUSDC</small></div><div class="rtab"><table class="fin"><tbody>' +
      '<tr class="hd"><td colspan="2">Money in</td></tr>' +
      fr('Primary sale at $1.00', amt(primary)) + fr('New tokens sold in the pool', amt(followOn)) + fr('Exit proceeds returned', amt(returned)) +
      '<tr class="hd"><td colspan="2">Money out</td></tr>' +
      fr('Capital deployed into investments', neg(deployed)) +
      '<tr class="hd"><td colspan="2">Value created on the investments (GP-reported)</td></tr>' +
      fr('Paid for the investments', neg(deployed), '', 'the capital deployed above') + fr('+ Exit proceeds received', amt(returned)) + fr('+ Reported value of what is still held', amt(d.investedValue), '', 'GP valuation') +
      fr('= Value created', sg(gain), 't') + '</tbody></table></div></div></div>'

    h += '<div class="rgrid">' + fundRet(d, ev, sc, primary, followOn, deployed, returned) +
      '<div class="rsec"><div class="sechead"><h2>The fund in its pool</h2><small>read on-chain</small></div><div class="rtab"><table class="fin"><tbody>' +
      fr('Pool price', open ? usd(d.marketPrice) : '–', '', open ? gapText(Number(d.premiumBps)) + ' vs NAV' : 'opens at the close') +
      fr('The fund\'s mUSDC in the pool', amt(d.polCash), '', 'part of net assets') + fr('The fund\'s tokens in the pool', amt(d.polTokens) + ' ' + s, '', 'treasury stock') +
      fr('Ranges of the fund', String((d.positions || []).filter((x) => x.isFund).length), '', 'cannot be withdrawn') +
      fr('Other providers', amt((d.positions || []).filter((x) => !x.isFund).reduce((a, x) => a + x.usdc, 0n)) + ' mUSDC', '', (d.positions || []).filter((x) => !x.isFund).length + ' position(s) through FundPool') +
      fr('Pool fees collected', amt(poolFees), '', 'earned by the fund\'s liquidity, held now: ' + amt(d.surplus) + (feeTokBurned > 0n ? '; ' + amt(feeTokBurned) + ' ' + s + ' of fee tokens burned' : '')) +
      fr('New tokens sold in the pool', amt(followOn), 't', 'mUSDC raised by issuance ranges') + '</tbody></table></div></div></div>'
    if (CFG.reports) h += pfGlance(f, d)

    if (CFG.reports) h += rSec('Portfolio companies', 'off-chain, GP-reported, anchored on-chain', repStatus() + '<p class="note">Holdings, company reports, risk and returns are in the tabs above.</p>')

    const deals = ev.filter((e) => e.name === 'CapitalDeployed' || e.name === 'ProceedsReturned' || e.name === 'InvestmentsMarked')
    h += '<div class="rsec"><div class="sechead"><h2>Investments and valuations</h2><small>what the contract records</small></div>' +
      (deals.length ? '<div class="rtab"><table class="rt"><thead><tr><th class="l">Time</th><th class="l">Event</th><th class="l">Memo</th><th>Amount</th><th>Reported value after</th><th></th></tr></thead><tbody>' +
        (() => { let val = 0n; return deals.map((e) => {
          let kind, memo = '', amount = ''
          if (e.name === 'CapitalDeployed') { val += e.args[1]; kind = 'Capital deployed to ' + short(e.args[0]); memo = e.args[2]; amount = '−' + amt(e.args[1]) }
          else if (e.name === 'ProceedsReturned') { val = e.args[2]; kind = 'Proceeds returned'; amount = '+' + amt(e.args[1]) }
          else { val = e.args[1]; kind = 'Revaluation by the GP'; memo = e.args[2]; amount = sg(e.args[1] - e.args[0]) }
          return '<tr><td class="l">' + esc(when(e)) + '</td><td class="l">' + esc(kind) + '</td><td class="l">' + esc(memo) + '</td><td>' + amount + '</td><td>' + amt(val) + '</td><td>' + txl(e) + '</td></tr>'
        }).join('') })() + '</tbody></table></div>'
        : '<p class="note">No capital has been deployed and no valuation reported yet.</p>') +
      '<p class="dq">The contracts hold one number for the whole portfolio and a memo per transaction. Company-level figures are not on-chain: they come from the GP\'s report files under Portfolio companies, checked against the hash recorded on-chain.</p></div>'

    const share = d.totalSupply > 0n ? Number((feeTok * 10000n) / d.totalSupply) / 100 : 0
    h += '<div class="rgrid"><div class="rsec"><div class="sechead"><h2>Manager fee</h2><small>' + s + '</small></div><div class="rtab"><table class="fin"><tbody>' +
      fr('Tranches minted', trN(d)) + fr('Fee tokens minted', amt(feeTok), '', share.toFixed(2) + '% of total supply') +
      fr('Paid to', 'GP wallet', '', 'once per year, no vesting, no lock-up') + '</tbody></table></div></div>'
    if (m) {
      const all = m.token + m.escrowed
      const own = d.outstandingSupply > 0n ? Number((all * 1000000n) / d.outstandingSupply) / 10000 : 0
      h += '<div class="rsec"><div class="sechead"><h2>Your position</h2><small>' + esc(short(state.account)) + '</small></div><div class="rtab"><table class="fin"><tbody>' +
        fr('Tokens held', amt(m.token)) + fr('Tokens locked in a vote', amt(m.escrowed)) + fr('Share of outstanding supply', own.toFixed(2) + '%') +
        fr('Value at NAV', amt((all * d.navPerToken) / 10n ** 6n)) + fr('Value at market price', open ? amt((all * d.marketPrice) / 10n ** 6n) : '–') + '</tbody></table></div></div>'
    } else h += '<div class="rsec"><div class="sechead"><h2>Your position</h2></div><p class="note">Connect a wallet to see its share of this fund.</p></div>'
    h += '</div>'

    const items = []
    for (let i = ev.length - 1; i >= 0 && items.length < 30; i--) {
      const text = describe(ev[i], d.symbol)
      if (text) items.push('<tr><td class="l">' + esc(when(ev[i])) + '</td><td class="l" style="white-space:normal">' + esc(text) + '</td><td>' + txl(ev[i]) + '</td></tr>')
    }
    h += '<div class="rsec"><div class="sechead"><h2>Event log</h2><small>newest first</small></div>' + (items.length ? '<div class="rtab" id="feed"><table class="rt"><tbody>' + items.join('') + '</tbody></table></div>'
      : '<p class="note" id="feed">' + (sc ? 'No activity in this sub-fund yet.' : 'Loading history…') + '</p>') + '</div>'
    const rows = [['Umbrella', CFG.umbrella], ['mUSDC', CFG.usdc], ['Fund', f.fund], ['Token', f.token], ['Pool contract (FundPool)', f.pool], ['Vesting', f.vesting]]
    h += '<div class="rsec"><div class="sechead"><h2>Contracts</h2><small>' + esc(CFG.network) + '</small></div><div class="card"><dl class="kv" id="addrs">' +
      rows.map((r) => '<dt>' + r[0] + '</dt><dd><a target="_blank" rel="noopener" href="' + esc(CFG.explorer) + '/address/' + esc(r[1]) + '">' + esc(r[1]) + '</a></dd>').join('') + '</dl></div></div>'
    PUT('reports').h = h
  }

  // ---------- Portfolio ----------
  // ---------- Portfolio history: the wallet's transfers of mUSDC and fund tokens, valued at each fund's last traded price ----------
  const T_TRANSFER = E.id('Transfer(address,address,uint256)')
  async function loadPfHist() {
    const acct = state.account; if (!acct || state.pfhBusy) return
    state.pfhBusy = true
    try {
      let h = state.pfh && state.pfh.acct === acct ? state.pfh : { acct, next: CFG.deployBlock, xf: [], ts: {} }
      const funds = state.funds, addrs = [CFG.usdc].concat(funds.map((f) => f.token)), pad = E.zeroPadValue(acct, 32)
      const bn = await read((p) => p.getBlockNumber())
      while (h.next <= bn) {
        const from = h.next, to = Math.min(from + CFG.logChunk - 1, bn)
        const [inn, out] = await Promise.all([read((p) => p.getLogs({ address: addrs, topics: [T_TRANSFER, null, pad], fromBlock: from, toBlock: to })), read((p) => p.getLogs({ address: addrs, topics: [T_TRANSFER, pad], fromBlock: from, toBlock: to }))])
        for (const lg of inn.concat(out)) {
          const a0 = lg.address.toLowerCase(), asset = a0 === CFG.usdc.toLowerCase() ? -1 : funds.findIndex((f) => f.token.toLowerCase() === a0)
          const fromA = E.getAddress('0x' + lg.topics[1].slice(26)), toA = E.getAddress('0x' + lg.topics[2].slice(26)), v = BigInt(lg.data)
          const sign = toA.toLowerCase() === acct.toLowerCase() ? 1n : -1n
          if (fromA.toLowerCase() === toA.toLowerCase()) continue
          h.xf.push({ asset, d: sign * v, from: fromA, to: toA, block: lg.blockNumber, index: lg.index, tx: lg.transactionHash })
        }
        h.next = to + 1
      }
      // block times of the transfers
      const miss = [...new Set(h.xf.filter((x) => h.ts[x.block] === undefined).map((x) => x.block))]
      for (let i = 0; i < miss.length; i += 10) { const bs = await Promise.all(miss.slice(i, i + 10).map((b) => read((p) => p.getBlock(b)))); bs.forEach((b, k) => { if (b) h.ts[miss[i + k]] = Number(b.timestamp) }) }
      h.xf.sort((x, y) => x.block - y.block || x.index - y.index)
      // price history of every fund (the selected one is scanned anyway)
      for (let i = 0; i < funds.length; i++) { try { await read((p) => scanLogs(p, i, funds[i], bn)) } catch (e) { } }
      h.at = Date.now(); state.pfh = h
    } catch (e) { console.warn('PERMA: portfolio history failed:', e); state.pfhErr = String(e.message || e) } finally { state.pfhBusy = false; renderPortfolio() }
  }
  // value and net deposits of the wallet at a series of times
  function pfSeries(t0, t1, n) {
    const h = state.pfh, funds = state.funds; if (!h) return null
    const series = funds.map((f, i) => buildSeries(i)), acct = state.account.toLowerCase()
    // deployments to and proceeds from this wallet are money moving in and out, not profit
    const ext = new Set(), out = new Set()
    funds.forEach((f, i) => { const sc = state.scan[i]; (sc ? sc.events : []).forEach((e) => { if (e.name === 'CapitalDeployed' && String(e.args[0]).toLowerCase() === acct) ext.add(e.tx); if (e.name === 'ProceedsReturned') out.add(e.tx) }) })
    const isDep = (x) => x.asset === -1 && ((x.d > 0n && (x.from === ZERO || ext.has(x.tx))) || (x.d < 0n && (x.to === ZERO || out.has(x.tx))))
    // a trade's average price carries the pool fee (a buy pays above the pool price, a sale gets below it); take
    // the fee out so the history is valued at the pool price, like the last point and the tiles above the chart
    const fee = funds.map((f, i) => ((metaOf(i) || {}).fee || 3000) / 1e6)
    const at = (i, t, key) => { let v = null, sd = 0; for (const pt of series[i]) { if (pt.t > t) break; v = pt[key]; sd = pt.side || 0 } if (v == null) return 1; return key === 'price' && sd ? (sd > 0 ? v * (1 - fee[i]) : v / (1 - fee[i])) : v }
    // cost basis per fund: the mUSDC that left the wallet in the same transaction as tokens came in (average cost on the way out)
    const usdcByTx = {}; h.xf.forEach((x) => { if (x.asset === -1) usdcByTx[x.tx] = (usdcByTx[x.tx] || 0) + num(x.d) })
    const bal = funds.map(() => 0), cost = funds.map(() => 0); let cash = 0, dep = 0, j = 0
    const res = []
    for (let k = 0; k <= n; k++) {
      const t = t0 + (t1 - t0) * k / n
      while (j < h.xf.length && (h.ts[h.xf[j].block] || 0) <= t) {
        const x = h.xf[j], v = num(x.d)
        if (x.asset === -1) { cash += v; if (isDep(x)) dep += v }
        else { const i = x.asset, paid = -(usdcByTx[x.tx] || 0)
          if (v > 0) cost[i] += paid > 0 ? paid : 0
          else if (bal[i] > 0) cost[i] *= Math.max(0, (bal[i] + v) / bal[i])
          bal[i] += v }
        j++
      }
      const last = k === n
      const tm = bal.reduce((a0, b0, i) => a0 + b0 * (last && funds[i].price > 0n ? num(funds[i].price) : at(i, t, 'price')), 0)
      const tn = bal.reduce((a0, b0, i) => a0 + b0 * (last && funds[i].nav > 0n ? num(funds[i].nav) : at(i, t, 'nav')), 0)
      res.push({ t, v: cash + tm, tm, tn, cost: cost.reduce((a0, c) => a0 + c, 0), dep, cash, toks: tm, bal: bal.slice(), costF: cost.slice() })
    }
    return res
  }
  const PF_RANGES = { '7D': 7 * 86400, '30D': 30 * 86400, '90D': 90 * 86400, 'All': Infinity }
  // The account chart, drawn like the PERMA Testnet design: one line, a soft fill, the reading at the top follows the pointer.
  const money2 = (v) => (v < 0 ? '−' : '') + '$' + Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  const dLong = (t) => new Date(t * 1000).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
  function pfChart() {
    const h = state.pfh
    if (!h) return '<div class="pfnone">' + (state.pfhBusy ? 'Reading the wallet\'s history from the chain…' : state.pfhErr ? 'History could not be read: ' + esc(state.pfhErr) : 'Loading…') + '</div>'
    const first = h.xf.length ? h.ts[h.xf[0].block] : null
    if (!first) return '<div class="pfnone">No transfers of mUSDC or fund tokens in this wallet yet.</div>'
    const rg = PF_RANGES[state.pfr] ? state.pfr : '90D', mode = state.pfm === 'profit' ? 'profit' : 'value', t1 = state.chainTime || now()
    const t0 = Math.max(first, rg === 'All' ? first : t1 - PF_RANGES[rg])
    const pts = pfSeries(t0, t1, 160); if (!pts) return ''
    const ys = pts.map((p) => (mode === 'profit' ? p.v - p.dep : p.v))
    const W = 1100, H = 260, L = 4, R = 100, T = 10, B = 30, iw = W - L - R, ih = H - T - B
    let mn = Math.min(...ys), mx = Math.max(...ys); if (mx - mn < 1) { mx += 1; mn -= 1 } const pd = (mx - mn) * 0.08; mn -= pd; mx += pd
    const x = (i) => L + iw * i / (pts.length - 1), y = (v) => T + ih * (mx - v) / (mx - mn)
    const line = ys.map((v, i) => (i ? 'L' : 'M') + x(i).toFixed(1) + ' ' + y(v).toFixed(1)).join(' ')
    const col = '#5DCAA5'
    let g = ''
    // axis labels as precise as the gap between grid lines needs: fM would print 99,993 and 100,001 both as "100k"
    const gap = (mx - mn) / 4, fy = (v) => (gap >= 2000 ? fM(v) : '$' + v.toLocaleString('en-US', { minimumFractionDigits: gap < 10 ? 2 : 0, maximumFractionDigits: gap < 10 ? 2 : 0 }))
    for (let k = 0; k <= 4; k++) { const v = mn + (mx - mn) * k / 4, yy = y(v); g += '<line class="g" x1="' + L + '" x2="' + (W - R) + '" y1="' + yy.toFixed(1) + '" y2="' + yy.toFixed(1) + '"/><text class="lb" x="' + (W - R + 8) + '" y="' + (yy + 4).toFixed(1) + '">' + fy(v) + '</text>' }
    // dates along the bottom; within two days the time of day, else every label would read the same day
    const span = pts[pts.length - 1].t - pts[0].t
    const fmtD = (t) => { const dt = new Date(t * 1000); return span < 2 * 86400 ? dt.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : dt.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) }
    for (let k = 0; k <= 4; k++) { const i = Math.round((pts.length - 1) * k / 4); g += '<text class="lb" x="' + x(i).toFixed(1) + '" y="' + (H - 8) + '" text-anchor="' + (k === 0 ? 'start' : k === 4 ? 'end' : 'middle') + '">' + fmtD(pts[i].t) + '</text>' }
    // the points for the pointer: x in viewBox units, the value and the time
    const r2 = (v) => Math.round(v * 100) / 100
    const data = esc(JSON.stringify({ L, iw, T, ih, W, H, mn, mx, v: ys.map(r2), t: pts.map((p) => p.t), a: pts.map((p) => r2(p.v)), pr: pts.map((p) => r2(p.v - p.dep)), c: pts.map((p) => r2(p.cash)), k: pts.map((p) => r2(p.tm)), dp: pts.map((p) => r2(p.dep)) }))
    const lv = ys[ys.length - 1]
    return '<div class="pfbar"><div class="seg sm">' + [['value', 'Account value'], ['profit', 'Profit']].map(([k, l]) => '<button data-pfm="' + k + '" aria-pressed="' + (mode === k) + '">' + l + '</button>').join('') + '</div>' +
      '<span class="pfread"><b id="pfrv">' + money2(lv) + '</b><small id="pfrd">' + esc(dLong(pts[pts.length - 1].t)) + '</small></span>' +
      '<div class="seg sm">' + Object.keys(PF_RANGES).map((k) => '<button data-pfr="' + k + '" aria-pressed="' + (rg === k) + '">' + k + '</button>').join('') + '</div></div>' +
      '<div class="pfwrap"><div class="pftip" id="pftip" hidden></div><svg class="pfsvg pfmain" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' + (mode === 'profit' ? 'Profit' : 'Account value') + ' over time" data-pfv="' + data + '" data-last="' + esc(money2(lv) + '|' + dLong(pts[pts.length - 1].t)) + '">' + g +
      '<path d="' + line + ' L' + x(pts.length - 1).toFixed(1) + ' ' + (T + ih) + ' L' + L + ' ' + (T + ih) + ' Z" fill="' + col + '" fill-opacity=".10"/><path d="' + line + '" fill="none" stroke="' + col + '" stroke-width="2" stroke-linejoin="round"/>' +
      '<line class="pfx" id="pfxl" x1="0" x2="0" y1="' + T + '" y2="' + (T + ih) + '" visibility="hidden"/><circle id="pfxd" r="4.5" fill="' + col + '" visibility="hidden"/>' +
      '<rect x="' + L + '" y="' + T + '" width="' + iw + '" height="' + ih + '" fill="transparent" class="pfhit"/></svg></div>'
  }
  function pfHover(svg, clientX) {
    let d; try { d = JSON.parse(svg.dataset.pfv) } catch (e) { return }
    const r = svg.getBoundingClientRect(), vx = (clientX - r.left) / r.width * d.W, n = d.v.length
    const i = Math.max(0, Math.min(n - 1, Math.round((vx - d.L) / d.iw * (n - 1))))
    const px = d.L + d.iw * i / (n - 1), py = d.T + d.ih * (d.mx - d.v[i]) / (d.mx - d.mn)
    const l = svg.querySelector('#pfxl'), c = svg.querySelector('#pfxd')
    if (l) { l.setAttribute('x1', px); l.setAttribute('x2', px); l.setAttribute('visibility', 'visible') }
    if (c) { c.setAttribute('cx', px); c.setAttribute('cy', py); c.setAttribute('visibility', 'visible') }
    const rv = $('pfrv'), rd = $('pfrd'); if (rv) rv.textContent = money2(d.v[i]); if (rd) rd.textContent = dLong(d.t[i])
    // the field next to the pointer: what the account held at that moment
    const tip = $('pftip'); if (!tip || !d.a) return
    const sg = (v) => (v >= 0 ? '+' : '−') + money2(Math.abs(v)), row = (k, v, cl) => '<div><span>' + k + '</span><b' + (cl ? ' class="' + cl + '"' : '') + '>' + v + '</b></div>'
    tip.innerHTML = '<div class="pft-h">' + esc(dLong(d.t[i])) + ' · ' + new Date(d.t[i] * 1000).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) + '</div>' +
      row('Account value', money2(d.a[i])) + row('Profit', sg(d.pr[i]), d.pr[i] >= 0 ? 'up' : 'dn') + row('Tokens at market', money2(d.k[i])) + row('Cash', money2(d.c[i])) + row('Deposited', money2(d.dp[i]))
    tip.hidden = false
    const box = tip.parentElement.getBoundingClientRect(), xpx = px / d.W * r.width + (r.left - box.left), ypx = py / d.H * r.height + (r.top - box.top), tw = tip.offsetWidth, th = tip.offsetHeight
    tip.style.left = Math.round(xpx + 14 + tw > box.width ? xpx - 14 - tw : xpx + 14) + 'px'
    tip.style.top = Math.round(Math.max(4, Math.min(box.height - th - 4, ypx - th / 2))) + 'px'
  }
  function pfHoverEnd(svg) {
    ;['#pfxl', '#pfxd'].forEach((q) => { const el = svg.querySelector(q); if (el) el.setAttribute('visibility', 'hidden') })
    const tip = $('pftip'); if (tip) tip.hidden = true
    const [v, t] = String(svg.dataset.last || '|').split('|'), rv = $('pfrv'), rd = $('pfrd'); if (rv) rv.textContent = v; if (rd) rd.textContent = t
  }
  const PF_COL = ['#C5F442', '#9DBEFF', '#FF7A45', '#86DC8E', '#F2C94C', '#C9A0FF']
  function pfDonut(parts) {
    const tot = parts.reduce((a, p) => a + p[1], 0) || 1, R0 = 70, r0 = 52, c = 85; let a0 = -Math.PI / 2, s0 = ''
    for (const [, v, col] of parts) { if (v <= 0) continue; const a1 = a0 + 2 * Math.PI * v / tot - (parts.filter((p) => p[1] > 0).length > 1 ? 0.02 : 0.0001)
      const P = (r, a) => (c + r * Math.cos(a)).toFixed(2) + ' ' + (c + r * Math.sin(a)).toFixed(2), lg = a1 - a0 > Math.PI ? 1 : 0
      s0 += '<path d="M' + P(R0, a0) + ' A' + R0 + ' ' + R0 + ' 0 ' + lg + ' 1 ' + P(R0, a1) + ' L' + P(r0, a1) + ' A' + r0 + ' ' + r0 + ' 0 ' + lg + ' 0 ' + P(r0, a0) + ' Z" fill="' + col + '"/>'; a0 = a1 + (parts.filter((p) => p[1] > 0).length > 1 ? 0.02 : 0) }
    return '<svg class="pfdonut" viewBox="0 0 170 170">' + s0 + '</svg>'
  }
  function renderPortfolio() {
    const m = state.me
    let h = '<section class="pfhead"><div><h1>Portfolio</h1><p class="lead">' + (state.account ? (tkOn() ? 'Trading account ' : 'Wallet ') + link(state.account) + ' · values at the last traded price · ' + esc(clock(state.chainTime || now(), true)) : 'No wallet connected') + '</p></div>' +
      (m ? '<div class="pfact"><button class="btn soft sm" data-tab="trade">Trade</button></div>' : '') + '</section>'
    if (!m) {
      h += '<div class="tp pfnone">' + (window.ethereum ? 'Connect a wallet on ' + esc(CFG.network) + ' to see its holdings.' : 'This browser has no wallet. Reading works without one; holdings need MetaMask.') + '</div>'
      PUT('pf').h = h; return
    }
    if (state.account && !state.pfhBusy && (!state.pfh || state.pfh.acct !== state.account || Date.now() - (state.pfh.at || 0) > 60000)) setTimeout(() => loadPfHist(), 0)
    let vm = 0, vn = 0, held = 0
    const fundV = [], tN = state.chainTime || now(), cur2 = state.pfh ? pfSeries(tN - 86400, tN, 1) : null, nowP = cur2 ? cur2[1] : null
    const rows = state.funds.map((f, i) => { const b = m.by[i]; const all = num(b.token + b.escrowed); if (!all) return ''
      held++; const p = num(f.price) || 1, nv = num(f.nav); vm += all * p; vn += all * nv; fundV.push({ i, f, all, mv: all * p, nav: all * nv })
      return '<tr class="click" data-fund="' + i + '"><td class="l"><b>' + esc(f.symbol) + '</b> <small>' + esc(f.name) + '</small></td><td>' + amt(b.token) + '</td><td>' + (b.escrowed > 0n ? amt(b.escrowed) : '–') + '</td><td>' +
        (f.price > 0n ? num(f.price).toFixed(4) : '1.0000 <small>issue</small>') + '</td><td>$' + cmp(all * p) + '</td><td>' + nv.toFixed(4) + '</td><td>$' + cmp(all * nv) + '</td>' +
        (() => { const c0 = nowP ? nowP.costF[i] : null, rM = c0 > 0 ? all * p / c0 - 1 : null, rN = c0 > 0 ? all * nv / c0 - 1 : null, cl = (r) => (r == null ? '' : r >= 0 ? 'up' : 'dn')
          return '<td>' + (c0 != null ? '$' + cmp(c0) : '…') + '</td><td class="' + cl(rM) + '">' + (rM == null ? '–' : pcs(rM)) + '</td><td class="' + cl(rN) + '">' + (rN == null ? '–' : pcs(rN)) + '</td>' })() +
        '<td>' + (b.isGP ? '<span class="pill warn">GP</span>' : '') + '</td></tr>' }).join('')
    const cash = num(m.usdc), total = cash + vm
    // today and profit from the history, once loaded
    let today = '', prof = '', profSub = ''
    let unr = '', unrSub = '', rea = '', reaSub = ''
    if (cur2) { const [p0, p1] = cur2, d0 = (p1.v - p1.dep) - (p0.v - p0.dep); const base = p0.v > 0 ? p0.v : p1.dep; today = (d0 >= 0 ? '+' : '−') + money2(Math.abs(d0)).replace('−', '') + ' today' + (base > 0 ? ' (' + pcs(d0 / base) + ')' : '')
      const pr = p1.v - p1.dep; prof = (pr >= 0 ? '+' : '−') + money2(Math.abs(pr)); profSub = p1.dep > 0 ? pcs(pr / p1.dep) + ' on ' + money2(p1.dep).replace(/\.\d\d$/, '') + ' deposited' : 'no deposits found'
      const u = p1.tm - p1.cost; unr = (u >= 0 ? '+' : '−') + money2(Math.abs(u)); unrSub = 'value ' + money2(p1.tm).replace(/\.\d\d$/, '') + ' · cost ' + money2(p1.cost).replace(/\.\d\d$/, '')
      // realised: what sales, fees and price impact have already turned into cash (no dividends: the funds pay none)
      const rz = pr - u; rea = (rz >= 0 ? '+' : '−') + money2(Math.abs(rz)); reaSub = 'from sales, fees and price impact' }
    // the page: KPIs, the account chart, allocation next to the holdings
    const kpi = (k, v, sub, cls, scls) => '<div class="pfk"><span>' + k + '</span><b class="num' + (cls ? ' ' + cls : '') + '">' + v + '</b><small class="num' + (scls ? ' ' + scls : '') + '">' + (sub || '&nbsp;') + '</small></div>'
    const sgn = (x) => (x.startsWith('+') ? 'up' : x.startsWith('−') ? 'dn' : '')
    h += '<section class="tp pfkpis">' +
      kpi('Account value', money2(total), today || 'cash plus tokens at market', '', sgn(today)) +
      kpi('Total profit', prof || '…', profSub || 'from the history', sgn(prof)) +
      kpi('Unrealised on tokens', unr || '…', unrSub || 'tokens at market against cost', sgn(unr)) +
      kpi('Tokens at market', money2(vm), vn ? pcs(vm / vn - 1) + ' vs NAV ' + money2(vn).replace(/\.\d\d$/, '') : held + ' funds', '', vm >= vn ? 'up' : 'dn') +
      kpi('Realised', rea || '…', reaSub || 'from the history', sgn(rea)) +
      kpi('Cash (mUSDC)', money2(cash), 'available to trade') + '</section>'
    h += '<section class="tp pfchart">' + pfChart() + '</section>'
    const alloc = fundV.map((x) => [x.f.symbol + ' ' + x.f.name, x.mv, PF_COL[x.i % PF_COL.length]]).concat([['mUSDC Cash', cash, '#5B6254']])
    const at = alloc.reduce((a1, q) => a1 + q[1], 0) || 1
    const allocH = '<div class="tp pfcard"><div class="pfch"><h2>Allocation</h2><small>by fund, at market</small></div><div class="pfalloc">' + pfDonut(alloc) + '<div class="pfleg">' +
      alloc.map(([l, v, c]) => { const [a1, ...r] = l.split(' '); return '<div><i style="background:' + c + '"></i><span><b>' + esc(a1) + '</b>' + esc(r.join(' ')) + '</span><em>' + (v / at * 100).toFixed(1) + ' %</em><em>$' + cmp(v) + '</em></div>' }).join('') + '</div></div></div>'
    // holdings: one row per fund, what a broker shows plus the fund's own value (NAV)
    const hrows = fundV.map((x) => { const c0 = nowP ? nowP.costF[x.i] : null, pl = c0 != null ? x.mv - c0 : null, r = c0 > 0 ? x.mv / c0 - 1 : null, gap = x.nav ? x.mv / x.nav - 1 : null, b = m.by[x.i], f = x.f
      const cl = (v) => (v == null ? '' : v >= 0 ? 'up' : 'dn')
      return '<tr class="click" data-fund="' + x.i + '"><td class="l"><span class="fsym" style="background:' + PF_COL[x.i % PF_COL.length] + '22;color:' + PF_COL[x.i % PF_COL.length] + '">' + esc(f.symbol.replace(/^p/, '').slice(0, 1)) + '</span><b>' + esc(f.symbol) + '</b> <small>' + esc(f.name) + (b.isGP ? ' · GP' : '') + '</small></td>' +
        '<td>' + amt(b.token + b.escrowed) + (b.escrowed > 0n ? '<br><small>' + amt(b.escrowed) + ' locked</small>' : '') + '</td><td>' + (f.price > 0n ? num(f.price).toFixed(4) : '1.0000') + '</td><td><b>$' + cmp(x.mv) + '</b></td>' +
        '<td>' + (c0 != null ? '$' + cmp(c0) : '…') + '</td><td class="' + cl(pl) + '">' + (pl == null ? '–' : (pl >= 0 ? '+' : '−') + '$' + cmp(Math.abs(pl))) + '</td><td class="' + cl(r) + '">' + (r == null ? '–' : pcs(r)) + '</td>' +
        '<td>' + num(f.nav).toFixed(4) + '<br><small class="' + cl(gap) + '">' + (gap == null ? '' : pcs(gap) + ' price vs NAV') + '</small></td></tr>' }).join('')
    const holdH = '<div class="tp pfcard pfhold"><div class="pfch"><h2>Holdings</h2><small>' + held + ' fund' + (held === 1 ? '' : 's') + ' · click a row to trade</small></div>' +
      (held ? '<div class="pftb"><table class="tt"><thead><tr><th class="l">Fund</th><th>Tokens</th><th>Price</th><th>Value</th><th>Cost</th><th>P&amp;L</th><th>Return</th><th>NAV</th></tr></thead><tbody>' + hrows + '</tbody></table></div>'
        : '<p class="note">No fund tokens in this wallet yet. Get test mUSDC below, then buy in a primary sale or in a pool.</p>') + '</div>'
    h += '<section class="pfrow">' + allocH + holdH + '</section>' +
      '<p class="note">Values at the last traded price in each fund\'s pool. Cost: the mUSDC paid for the tokens, from the wallet\'s on-chain transfers. NAV: the fund\'s net assets per token, from the GP\'s valuations.</p>'
    PUT('pf').h = h
  }

  // ---------- Vaults ----------
  // Laid out like Uniswap's pool pages: a list of vaults as a pool table, a vault page as a position page
  // (value, composition, liquidity positions with their range, a Deposit/Withdraw card) and, for the leader,
  // a "New position" flow (pair, price range with presets and a liquidity chart, paired amounts) and a swap card.
  // #vl is redrawn on every refresh and holds no inputs; the forms live in #act-vault and #act-vlead, which are
  // only rebuilt when the view, the vault, the pair or the wallet changes, so typed values survive a refresh.
  const curV = () => state.vaults[state.vsel]
  const isLeader = () => { const v = curV(); return !!v && !!state.account && v.leader.toLowerCase() === state.account.toLowerCase() }
  const symOf = (i) => (state.funds[i] ? state.funds[i].symbol : 'fund ' + i)
  const priceOf = (i) => (state.funds[i] ? state.funds[i].price : 0n)
  const TICK_STEP = 0.006 // the pools' tick spacing of 60 is about 0.6% between usable prices
  const inRange = (r) => { const p = rPx(r); return p > 0n && r.low <= p && p <= r.high }
  // What a vault holds, valued as the page shows it: cash, tokens at the price the vault counts them at, ranges at the pool price.
  // The contract's cashTotal and tokensTotal include what sits in the vault's ranges; free = not in a range.
  const vFree = (v, i) => ({
    cash: v.cash - v.ranges.reduce((a, r) => a + r.usdc, 0n),
    tok: (v.pos.find((p) => p.fund === i) || { tokens: 0n }).tokens - v.ranges.filter((r) => r.fund === i).reduce((a, r) => a + r.tokens, 0n)
  })
  function vaultParts(v) {
    const cash = vFree(v).cash
    const tok = v.pos.reduce((a, p) => a + (vFree(v, p.fund).tok * p.price) / U6, 0n)
    const rng = v.ranges.reduce((a, r) => a + r.usdc + (r.tokens * priceOf(r.fund)) / U6, 0n)
    return { cash, tok, rng, all: cash + tok + rng }
  }
  function compBar(v, legend) {
    const p = vaultParts(v), all = p.all > 0n ? num(p.all) : 0
    const seg = (x, cls) => (all > 0 && x > 0n ? '<i class="' + cls + '" style="width:' + ((num(x) / all) * 100).toFixed(2) + '%"></i>' : '')
    const bar = '<div class="ucomp">' + (all > 0 ? seg(p.cash, 'c') + seg(p.tok, 't') + seg(p.rng, 'r') : '<i class="e" style="width:100%"></i>') + '</div>'
    if (!legend) return bar
    const pc = (x) => (all > 0 ? ((num(x) / all) * 100).toFixed(1) + '%' : '–')
    return bar + '<div class="ulegend"><span><b class="c"></b>mUSDC ' + pc(p.cash) + '</span><span><b class="t"></b>Fund tokens ' + pc(p.tok) + '</span><span><b class="r"></b>Liquidity positions ' + pc(p.rng) + '</span></div>'
  }
  // A position's range drawn like Uniswap's: the range as a bar, the pool price as a marker.
  function rangeBar(r) {
    const p = num(rPx(r)), lo = isFull(r) ? (p || 1) * 0.2 : num(r.low), hi = isFull(r) ? (p || 1) * 5 : num(r.high)
    const a = Math.min(lo, p || lo) * 0.97, b = Math.max(hi, p || hi) * 1.03, x = (y) => (((y - a) / (b - a)) * 100).toFixed(2)
    return '<div class="urbar"><i class="span" style="left:' + x(lo) + '%;width:' + (x(hi) - x(lo)).toFixed(2) + '%"></i>' + (p ? '<i class="now" style="left:' + x(p) + '%"></i>' : '') + '</div>'
  }
  // Ticks, as Uniswap counts prices: price = 1.0001^tick of currency1 in currency0. Both tokens have 6 decimals, so the
  // tick of a price in mUSDC per token is log1.0001(price), negated when mUSDC is currency0.
  const metaOf = (i) => (state.funds[i] ? state.pmeta[state.funds[i].pool] : null)
  const tickAt = (i, price, sp) => { const m = metaOf(i), x = typeof price === 'number' ? price : num(price); if (!m || !(x > 0)) return null; const t = Math.log(x) / Math.log(1.0001), g = sp || m.spacing; return Math.round((m.tokenIs0 ? t : -t) / g) * g }
  // What the pool will make of a typed range (FundPool._range): each price to its tick, rounded down, then the lower
  // tick down and the upper tick up to the tick spacing. Returns the ticks and the prices they stand for.
  function snapRange(i, lo, hi, mm) {
    const m = mm || metaOf(i); if (!m || !(lo > 0) || !(hi > lo) || !isFinite(hi)) return null
    const tk = (x) => Math.floor((m.tokenIs0 ? 1 : -1) * Math.log(x) / Math.log(1.0001))
    const a = tk(lo), b = tk(hi), x = Math.min(a, b), y = Math.max(a, b)
    const t0 = Math.floor(x / m.spacing) * m.spacing, t1 = Math.ceil(y / m.spacing) * m.spacing
    const px = (t) => Math.pow(1.0001, m.tokenIs0 ? t : -t), p0 = px(t0), p1 = px(t1)
    return { t0, t1, lo: Math.min(p0, p1), hi: Math.max(p0, p1) }
  }
  const ticksOf = (r) => { if (isFull(r)) return null; const a = tickAt(r.fund, r.low, r.pspacing), b = tickAt(r.fund, r.high, r.pspacing); return a === null ? null : [Math.min(a, b), Math.max(a, b)] }
  // A position's own pool price (another fee tier has its own), whether it covers every price, and prices as Uniswap writes them.
  const rPx = (r) => (r.other ? r.px : priceOf(r.fund))
  const isFull = (r) => num(r.low) < 1e-5 && num(r.high) > 1e9
  const pxTxt = (x) => { const y = typeof x === 'number' ? x : num(x); return y > 1e9 ? '∞' : y < 1e-5 ? '0' : y.toFixed(4) }
  const tierOf = (r) => (r.other ? (r.pfee / 10000).toFixed(r.pfee % 100 ? 4 : 2) + '%' : feeTier(r.fund))
  const feeTier = (i) => { const m = metaOf(i); return m ? (m.fee / 10000).toFixed(2) + '%' : '0.30%' }
  // Pool figures as Uniswap's pool page shows them: value locked, volume and fees of the last 24 hours, the liquidity
  // active at the current price. Only for the selected fund (its swaps are the ones read from the chain).
  function poolStats() {
    const d = state.detail; if (!d || !d.saleClosed) return null
    const p = d.marketPrice, m = metaOf(state.selected)
    let tvl = 0n, active = 0n
    for (const x of d.positions || []) { tvl += x.usdc + (x.tokens * p) / U6; if (x.low <= p && p <= x.high) active += x.liq }
    // Vault positions held in Uniswap's PositionManager are in the same pool but not in the FundPool's list.
    for (const v of state.vaults) if (v.posm) for (const x of v.ranges) if (x.fund === state.selected) { tvl += x.usdc + (x.tokens * p) / U6; if (x.low <= p && p <= x.high) active += x.liq }
    const vol = marketStats().vol, rate = m ? m.fee / 1e6 : 0.003
    return { tvl, active, vol, fees: vol * rate, rate, m, tick: d.tick }
  }
  // A range's share of the fees: its liquidity over the liquidity active at the price, times the last 24 hours' fees.
  // An estimate: it assumes tomorrow trades like the last 24 hours and the price stays in the range.
  function feeEstimate(r, ps) {
    if (!ps || r.other || r.fund !== state.selected || !inRange(r) || ps.active <= 0n) return null
    const day = ps.fees * (Number(r.liq) / Number(ps.active)), val = num(r.usdc) + num(r.tokens) * num(priceOf(r.fund))
    return { day, apr: val > 0 ? (day * 365) / val : null }
  }
  // What removing part of a range would pay out, fees included: the pool's remove, simulated as the vault.
  const RQ = new Map()
  function removeSim(v, r, liq) {
    const f = state.funds[r.fund]; if (!f || liq <= 0n) return null
    // An NFT position: its share of what it holds now, plus all its unclaimed fees (a decrease collects them).
    if (v.posm) return r.liq > 0n ? [(r.usdc * liq) / r.liq + (r.feeU || 0n), (r.tokens * liq) / r.liq + (r.feeT || 0n)] : null
    const k = v.addr + ':' + r.pos + ':' + liq + ':' + state.block
    if (RQ.has(k)) return RQ.get(k)
    if (RQ.size > 100) RQ.clear()
    RQ.set(k, undefined)
    read((p) => new E.Contract(f.pool, ABI.pool, p).remove.staticCall(r.pos, liq, { from: v.addr })).then((x) => { RQ.set(k, x); renderVaults() }, () => { RQ.set(k, null); renderVaults() })
    return undefined
  }
  function positionCard(v, r, lead, ps) {
    const s = esc(symOf(r.fund)), on = inRange(r), p = rPx(r), tk = ticksOf(r), est = feeEstimate(r, ps)
    let h = '<div class="upos"><div class="uposh"><div class="upair"><span class="utok">' + s.slice(1, 2) + '</span><span class="utok u">$</span><b>' + s + ' / mUSDC</b><span class="pill">' + tierOf(r) + '</span>' + (isFull(r) ? '<span class="pill">Full range</span>' : '') + (r.phooks && BigInt(r.phooks) !== 0n ? '<span class="pill hook">hook</span>' : '') + (v.posm ? '<a class="uid" target="_blank" rel="noopener" href="' + esc(CFG.explorer) + '/token/' + esc(v.posm) + '?a=' + r.pos + '" title="Uniswap v4 position NFT, owned by the vault">NFT #' + r.pos + ' ↗</a>' : '<small class="uid">#' + r.pos + '</small>') + '</div>' +
      '<span class="ustat ' + (on ? 'on' : 'off') + '"><i></i>' + (on ? 'In range' : 'Out of range') + '</span></div>' +
      rangeBar(r) +
      '<div class="uposg"><div><span>Min price</span><b class="num">' + pxTxt(r.low) + '</b>' + (tk ? '<small>tick ' + tk[0] + '</small>' : '') + '</div><div><span>Max price</span><b class="num">' + pxTxt(r.high) + '</b>' + (tk ? '<small>tick ' + tk[1] + '</small>' : '') + '</div>' +
      '<div><span>Pool price</span><b class="num">' + (p > 0n ? num(p).toFixed(4) : '–') + '</b><small>' + s + ' in mUSDC</small></div><div><span>Liquidity</span><b class="num">' + cmp(Number(r.liq) / 1e6) + '</b><small>units of L</small></div>' +
      '<div><span>Holds now</span><b class="num">' + amt(r.usdc) + ' mUSDC</b><small>' + amt(r.tokens) + ' ' + s + '</small></div><div><span>Value</span><b class="num">$' + cmp(num(r.usdc) + num(r.tokens) * num(p)) + '</b><small>at the pool price</small></div>' +
      '<div><span>Unclaimed fees</span><b class="num">' + (r.feeU === null ? '–' : amt(r.feeU) + ' mUSDC') + '</b><small>' + (r.feeU === null ? 'not readable' : amt(r.feeT) + ' ' + s) + '</small></div>' +
      '<div><span>Fee APR <em class="est">estimate</em></span><b class="num">' + (est && est.apr !== null ? (est.apr * 100).toFixed(1) + '%' : '–') + '</b><small>' + (est ? '≈ $' + est.day.toFixed(2) + ' a day, from the last 24 h' : r.fund !== state.selected ? 'select ' + s + ' to estimate' : on ? 'no swaps in 24 h' : 'out of range: earns nothing') + '</small></div></div>' +
      (on ? '' : '<p class="note">' + (p > 0n && p > r.high ? 'The price is above this range: it has sold all its tokens and holds only mUSDC. It earns no fees until the price comes back.' : 'The price is below this range: it has bought with all its mUSDC and holds only tokens. It earns no fees until the price comes back.') + '</p>')
    if (lead) {
      const open = state.vrm === r.pos.toString()
      h += '<div class="uposa"><button class="btn ghost sm" data-vinc="' + r.i + '">Add liquidity</button><button class="btn ghost sm" data-vrmopen="' + r.pos + '">' + (open ? 'Cancel' : 'Remove liquidity') + '</button></div>'
      if (open) {
        const pct = state.vrmPct, liq = pct >= 100 ? r.liq : (r.liq * BigInt(pct)) / 100n, q = removeSim(v, r, liq)
        h += '<div class="urm" data-a="vremovelp"><input type="hidden" data-k="ri" value="' + r.i + '"><input type="hidden" data-k="l" value="' + (pct >= 100 ? ((1n << 128n) - 1n).toString() : liq.toString()) + '">' +
          '<div class="urmh"><span>Amount</span><b class="num">' + pct + '%</b></div><div class="chips">' + [25, 50, 75, 100].map((x) => '<button type="button" class="chip' + (x === pct ? ' on' : '') + '" data-vrmp="' + x + '">' + (x === 100 ? 'Max' : x + '%') + '</button>').join('') + '</div>' +
          '<div class="uquote">' + (v.posm ? '<div><span>Estimate</span><b>its share now, plus all unclaimed fees</b></div>' : '') + '<div><span>Pooled mUSDC + fees</span><b>' + (q === undefined ? '…' : q ? amt(q[0]) : '–') + '</b></div><div><span>Pooled ' + s + ' + fees</span><b>' + (q === undefined ? '…' : q ? amt(q[1]) : '–') + '</b></div>' +
          '<div><span>Goes to</span><b>the vault</b></div><div><span>Afterwards</span><b>' + (pct >= 100 ? (v.posm ? 'the NFT is burned and a slot freed' : 'the position is closed and frees a slot') : (100 - pct) + '% stays in the range') + '</b></div></div>' +
          '<p class="note why"></p><button class="btn sm go">Remove ' + pct + '%</button></div>'
      }
    }
    return h + '</div>'
  }
  // The pool the selected fund trades in: what Uniswap's pool page shows, plus its PoolKey.
  function poolCard(v) {
    const ps = poolStats(), d = state.detail, m = ps && ps.m, sym = esc(d.symbol)
    if (!ps) return ''
    const mine = v ? v.ranges.filter((r) => r.fund === state.selected).map((r) => feeEstimate(r, ps)).filter(Boolean).reduce((a, e) => a + e.day, 0) : 0
    const cur = (a) => (m && a.toLowerCase() === CFG.usdc.toLowerCase() ? 'mUSDC' : sym)
    return '<div class="ucard"><div class="ucardh"><h3>Pool <span class="pill">' + sym + ' / mUSDC</span><span class="pill">' + feeTier(state.selected) + '</span><span class="pill">v4</span></h3>' +
      (state.funds.length > 1 ? '<div class="upairs sm">' + state.funds.map((x, i) => '<button data-vpair="' + i + '" aria-pressed="' + (i === state.selected) + '"' + (x.saleClosed ? '' : ' disabled') + '>' + esc(x.symbol) + '</button>').join('') + '</div>' : '') + '</div>' +
      '<div class="ukv"><div><span>Value locked</span><b class="num">$' + cmp(num(ps.tvl)) + '</b></div><div><span>Volume 24 h</span><b class="num">$' + cmp(ps.vol) + '</b></div>' +
      '<div><span>Fees 24 h</span><b class="num">$' + cmp(ps.fees) + '</b></div><div><span>Pool price</span><b class="num">' + num(d.marketPrice).toFixed(4) + '</b><small>' + (ps.tick !== null ? 'tick ' + ps.tick : '') + '</small></div></div>' +
      (v && v.ranges.some((r) => r.fund === state.selected) ? '<p class="note">This vault\'s ranges in this pool earn about <b>$' + mine.toFixed(2) + ' a day</b> at the last 24 hours\' volume <em class="est">estimate</em>: their share of the liquidity active at the price, times the fees. Out-of-range ranges earn nothing.</p>' : '') +
      (m ? '<details class="ukey2"><summary>PoolKey and contracts</summary><div class="ukv k">' +
        '<div><span>currency0</span><b>' + cur(m.c0) + '</b><small>' + link(m.c0) + '</small></div><div><span>currency1</span><b>' + cur(m.c1) + '</b><small>' + link(m.c1) + '</small></div>' +
        '<div><span>fee</span><b>' + m.fee + '</b><small>hundredths of a bip = ' + (m.fee / 10000).toFixed(2) + '%, static</small></div><div><span>tickSpacing</span><b>' + m.spacing + '</b><small>≈ ' + ((Math.pow(1.0001, m.spacing) - 1) * 100).toFixed(2) + '% between usable prices</small></div>' +
        '<div><span>hooks</span><b>' + (BigInt(m.hooks) === 0n ? 'none' : short(m.hooks)) + '</b><small>' + (BigInt(m.hooks) === 0n ? 'address(0): a plain pool' : link(m.hooks)) + '</small></div><div><span>PoolId</span><b class="mono">' + esc(m.id.slice(0, 10) + '…' + m.id.slice(-6)) + '</b><small>keccak256 of the PoolKey</small></div>' +
        '<div><span>PoolManager</span><b>' + link(m.manager) + '</b><small>singleton holding every v4 pool</small></div><div><span>Entry contract</span><b>' + link(state.funds[state.selected].pool) + '</b><small>FundPool: provide, remove, collect, swap, quote</small></div></div>' +
        '<p class="note">Any Uniswap v4 tool reaches this same pool through the PoolManager. ' + (CFG.uniswap ? 'Vaults hold their positions as NFTs in Uniswap\'s PositionManager and trade through Uniswap\'s Universal Router; each trade is checked against the vault\'s band afterwards and undone if it crosses it.' : 'The vault trades through the fund\'s FundPool entry.') + '</p></details>' : '') + '</div>'
  }
  // ---- Vault terms (VaultConfig), the vault's equivalent of a Uniswap v4 PoolKey: fixed at creation ----
  const ZERO = '0x0000000000000000000000000000000000000000'
  const HOOK_NAMES = ['before deposit', 'after deposit', 'before withdraw (told only)', 'after withdraw (told only)', 'before trade', 'after trade', 'before add liquidity', 'after add liquidity', 'before remove liquidity', 'after remove liquidity']
  const DEF_CFG = { ps: 1000, lm: 500, prem: 500, disc: 5500, mr: 8, mask: 0n, cap: 0n, min: 1000000n, al: false, hooks: ZERO, flags: 0, pp: 0 }
  // 65535 in maxPremiumBps / maxDiscountBps: no band on that side; NAV is then only a reference line.
  const FREE = 65535, HUGE = 1n << 200n
  // Vaults opened before vaults were configurable carry the original fixed terms.
  const cfgOf = (v) => (v && v.cfg) || Object.assign({}, DEF_CFG, { lock: v ? v.lock : 0, legacy: true })
  const bandOf = (v) => { const c = cfgOf(v), fl = c.disc === FREE, fh = c.prem === FREE
    return { lo: fl ? 0 : 1 - c.disc / 10000, hi: fh ? Infinity : 1 + c.prem / 10000, loB: fl ? 0n : BigInt(10000 - c.disc), hiB: fh ? HUGE : BigInt(10000 + c.prem), freeLo: fl, freeHi: fh, free: fl && fh,
      vlo: fl ? 0.5 : 1 - c.disc / 10000, vhi: fh ? 1.5 : 1 + c.prem / 10000 } } // vlo/vhi: a window to draw when a side is free
  const bp = (x) => (x / 100).toFixed(x % 100 ? 1 : 0) + '%'
  const bandTxtC = (c) => c.disc === FREE && c.prem === FREE ? 'no band · NAV as reference' : (c.disc === FREE ? 'any price' : 'NAV −' + bp(c.disc)) + ' … ' + (c.prem === FREE ? 'any price' : '+' + bp(c.prem))
  const bandTxt = (v) => bandTxtC(cfgOf(v))
  const POOL_POLICY = ['only the fund\'s own pool', 'any hookless v4 pool of the pair (every fee tier)', 'any v4 pool of the pair, hooked pools too']
  const fundsTxt = (c) => (!c.mask || c.mask === 0n ? 'all sub-funds' : state.funds.map((f, i) => ((c.mask >> BigInt(i)) & 1n ? esc(f.symbol) : null)).filter(Boolean).join(', ') || 'none')
  const hookList = (flags) => HOOK_NAMES.filter((_, i) => flags & (1 << i))
  function termsRows(c, lockS) {
    return [['Profit share', bp(c.ps) + ' of a depositor\'s profit'], ['Leader keeps', 'at least ' + bp(c.lm) + ' of the vault'], ['Lock', dur(lockS)],
      ['Price band', bandTxtC(c)], ['Pools', POOL_POLICY[c.pp || 0]], ['Positions', 'up to ' + c.mr + ' at a time'], ['Sub-funds', fundsTxt(c)],
      ['Deposits', (c.cap > 0n ? 'cap $' + cmp(num(c.cap)) : 'no cap') + ' · minimum ' + amt(c.min) + ' mUSDC'], ['Who can deposit', c.al ? 'only addresses the leader allows' : 'anyone'],
      ['Hook', !c.hooks || BigInt(c.hooks) === 0n ? 'none' : link(c.hooks) + '<br><small>' + hookList(c.flags).join(' · ') + '</small>']]
  }
  const kvRows = (rows) => '<div class="urows">' + rows.map((r) => '<div><span>' + r[0] + '</span><b>' + r[1] + '</b></div>').join('') + '</div>'
  const vkind = (v) => (v.ranges.length ? 'liq' : v.pos.some((p) => p.tokens > 0n) ? 'trade' : 'cash')
  const VKIND = { liq: 'Liquidity', trade: 'Trading', cash: 'Cash only' }
  const vtag = (v) => { const c = cfgOf(v); return '<span class="pill kind ' + vkind(v) + '">' + VKIND[vkind(v)] + '</span><span class="pill">' + bp(c.ps) + ' share</span><span class="pill">' + bandTxt(v) + '</span>' + (c.al ? '<span class="pill">allowlist</span>' : '') + (BigInt(c.hooks || 0) !== 0n ? '<span class="pill hook">hook</span>' : '') }

  // ---- Views, as in Uniswap's app: Explore, Your vaults, New vault (2 steps), the vault's page, New position (2 steps) ----
  const vView = () => { const v = state.vview; return !CFG.vaults && v !== 'explore' ? 'list' : (v === 'detail' || v === 'newpos' || v === 'swap') && !curV() ? 'list' : (v === 'newpos' || v === 'swap') && !(isLeader() && !curV().closed) ? 'detail' : v }
  const stepper = (steps, at) => '<ol class="ustepper2">' + steps.map((s, i) => '<li class="' + (i + 1 === at ? 'on' : i + 1 < at ? 'done' : '') + '" data-vgo="' + (i + 1) + '"><b>' + (i + 1 < at ? '✓' : i + 1) + '</b><div><span>Step ' + (i + 1) + '</span>' + s + '</div></li>').join('') + '</ol>'
  // ---- Every vault's events in one log scan (all vault addresses per request): activity, volume, share-price history ----
  async function scanAllVaults(p, addrs) {
    let sc = state.vall
    if (!sc || sc.key !== addrs.join()) sc = state.vall = { key: addrs.join(), next: CFG.vaultsBlock || CFG.deployBlock, ev: [], ts: {} }
    let g = 0
    while (sc.next <= state.block && g++ < 40) {
      const end = Math.min(sc.next + CFG.logChunk - 1, state.block)
      const logs = await p.getLogs({ address: addrs, fromBlock: sc.next, toBlock: end })
      for (const lg of logs) { let x = null; try { x = IFACE.vault.parseLog(lg) } catch (e) { x = null } if (x) sc.ev.push({ v: lg.address.toLowerCase(), name: x.name, args: x.args, block: lg.blockNumber, tx: lg.transactionHash }) }
      sc.next = end + 1
    }
    const need = [...new Set(sc.ev.map((e) => e.block))].filter((b) => sc.ts[b] === undefined).slice(-120)
    const bs = await Promise.all(need.map((b) => p.getBlock(b).catch(() => null)))
    bs.forEach((b, i) => { if (b) sc.ts[need[i]] = Number(b.timestamp) })
    return sc
  }
  function vaultEvents() {
    const vs = state.vaults
    if (vs.length && !state.vallBusy && (!state.vall || state.vall.at !== state.block || state.vall.key !== vs.map((v) => v.addr).join())) {
      state.vallBusy = true
      const s0 = state.block
      read((p) => scanAllVaults(p, vs.map((v) => v.addr))).then((x) => { x.at = s0; state.vallBusy = false; renderVaults() }, () => { if (state.vall) state.vall.at = s0; state.vallBusy = false })
    }
    return state.vall || { ev: [], ts: {} }
  }
  // An event's time: its block's timestamp, or, for older blocks not fetched, estimated from the chain's block rate.
  function evTime(sc, e) {
    if (sc.ts[e.block] !== undefined) return sc.ts[e.block]
    const known = Object.keys(sc.ts).map(Number).sort((a, b) => a - b)
    if (!known.length || !state.block) return null
    const b0 = known[0], t0 = sc.ts[b0], rate = state.block > b0 ? (state.chainTime - t0) / (state.block - b0) : 0.25
    return t0 + (e.block - b0) * rate
  }
  // Per vault: trading volume over 1 and 30 days, when it began, and its share price over time (each deposit's
  // price, plus what this page has seen while open).
  function vaultStats(v) {
    const sc = state.vall || { ev: [], ts: {} }, a = v.addr.toLowerCase(), t = now()
    let vol1 = 0, vol30 = 0, start = null
    const hist = []
    for (const e of sc.ev) {
      if (e.v !== a) continue
      const et = evTime(sc, e)
      if (e.name === 'Deposited') { if (start === null || (et !== null && et < start)) start = et; if (e.args[2] > 0n && et !== null) hist.push({ t: et, y: num(e.args[1]) / num(e.args[2]) }) }
      if (e.name === 'Traded' && et !== null) { const u = num(e.args[3]); if (et > t - 86400) vol1 += u; if (et > t - 30 * 86400) vol30 += u }
    }
    const live = (state.vlive || {})[a] || []
    const pts = hist.concat(live).sort((x, y) => x.t - y.t)
    const age = start !== null ? t - start : null, ret = num(v.price) - 1
    return { vol1, vol30, start, age, ret, apr: age !== null && age >= 7 * 86400 ? ret * (365 * 86400 / age) : null, hist: pts }
  }
  function recordLive() {
    const L = state.vlive || (state.vlive = {}), t = now()
    for (const v of state.vaults) {
      const a = v.addr.toLowerCase(), s = L[a] || (L[a] = [])
      if (!s.length || t - s[s.length - 1].t > 15) { s.push({ t, y: num(v.price) }); if (s.length > 500) s.shift() }
    }
  }

  // ---- Charts, drawn in SVG like the pool page charts: a line, bars, liquidity by price, depth ----
  const VRANGES = [['1H', 3600], ['1D', 86400], ['1W', 7 * 86400], ['1M', 30 * 86400], ['All', 0]]
  function svgLine(pts, opt) {
    const W = 640, H = 220, P = 6
    if (pts.length < 2) return '<div class="uchart-empty">' + (opt.empty || 'Not enough history yet.') + '</div>'
    const xs = pts.map((p) => p.t), ys = pts.map((p) => p.y), x0 = Math.min(...xs), x1 = Math.max(...xs)
    let y0 = Math.min(...ys), y1 = Math.max(...ys); if (y1 - y0 < 1e-9) { y0 -= 0.01; y1 += 0.01 } const pad = (y1 - y0) * 0.12; y0 -= pad; y1 += pad
    const X = (t) => P + ((t - x0) / (x1 - x0 || 1)) * (W - 2 * P), Y = (y) => H - P - ((y - y0) / (y1 - y0)) * (H - 2 * P)
    const d = pts.map((p, i) => (i ? 'L' : 'M') + X(p.t).toFixed(1) + ' ' + Y(p.y).toFixed(1)).join(' ')
    const up = pts[pts.length - 1].y >= pts[0].y
    return '<svg class="uline ' + (up ? 'up' : 'dn') + '" viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="none"><path class="area" d="' + d + ' L ' + X(x1) + ' ' + H + ' L ' + X(x0) + ' ' + H + ' Z"/><path class="ln" d="' + d + '"/>' +
      (opt.ref ? '<line class="ref" x1="0" x2="' + W + '" y1="' + Y(opt.ref) + '" y2="' + Y(opt.ref) + '"/>' : '') + '</svg>' +
      '<div class="uaxis"><span>' + clock(x0, true) + '</span><span>' + y0.toFixed(4) + ' – ' + y1.toFixed(4) + '</span><span>' + clock(x1, true) + '</span></div>'
  }
  function svgBars(bars, opt) {
    const W = 640, H = 220, n = bars.length, mx = Math.max(...bars.map((b) => b.y), 0)
    if (!n || mx <= 0) return '<div class="uchart-empty">' + (opt.empty || 'Nothing in this period.') + '</div>'
    const bw = W / n
    return '<svg class="ubars" viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="none">' + bars.map((b, i) => '<rect class="' + (b.cls || '') + '" x="' + (i * bw + bw * 0.12).toFixed(1) + '" y="' + (H - (b.y / mx) * (H - 8)).toFixed(1) + '" width="' + (bw * 0.76).toFixed(1) + '" height="' + ((b.y / mx) * (H - 8)).toFixed(1) + '"><title>' + esc(b.label || '') + '</title></rect>').join('') + '</svg>' +
      '<div class="uaxis"><span>' + esc(bars[0].label || '') + '</span><span>max ' + (opt.fmt || cmp)(mx) + '</span><span>' + esc(bars[n - 1].label || '') + '</span></div>'
  }
  function vaultChart(v) {
    const tab = state.vctab || 'price', rg = state.vrange || 'All', span = (VRANGES.find((r) => r[0] === rg) || VRANGES[4])[1], t = now(), st = vaultStats(v)
    let body = ''
    if (tab === 'price') {
      const pts = st.hist.filter((p) => !span || p.t >= t - span).concat([{ t, y: num(v.price) }])
      body = svgLine(pts, { ref: 1, empty: 'The share price appears here as deposits come in and while this page is open.' })
    } else if (tab === 'volume') {
      const sc = state.vall || { ev: [], ts: {} }, a = v.addr.toLowerCase(), sp = span || Math.max(86400, st.age || 86400), nb = 24, bw = sp / nb
      const bars = Array.from({ length: nb }, (_, i) => ({ y: 0, label: clock(t - sp + i * bw, true) }))
      for (const e of sc.ev) { if (e.v !== a || e.name !== 'Traded') continue; const et = evTime(sc, e); if (et === null || et < t - sp) continue; const i = Math.min(nb - 1, Math.floor((et - (t - sp)) / bw)); bars[i].y += num(e.args[3]) }
      body = svgBars(bars, { empty: 'No trades by this vault in this period.', fmt: (x) => '$' + cmp(x) })
    } else if (tab === 'liquidity') {
      const d = state.detail, pos = d.positions || [], p = num(d.marketPrice), nav = num(d.navPerToken), bd = bandOf(v)
      const a = Math.min(nav * bd.vlo * 0.95, p * 0.8), b = Math.max(nav * bd.vhi * 1.05, p * 1.2), N = 48
      const all = pos.map((x) => ({ low: x.low, high: x.high, liq: x.liq, me: !v.posm && v.ranges.some((r) => r.fund === state.selected && String(r.pos) === String(x.pos)) }))
      for (const w of state.vaults) if (w.posm) for (const r of w.ranges) if (r.fund === state.selected && !r.other) all.push({ low: r.low, high: r.high, liq: r.liq, me: w === v })
      const bars = Array.from({ length: N }, (_, i) => { const c = a + ((i + 0.5) * (b - a)) / N; let L = 0, M = 0; for (const x of all) { if (num(x.low) <= c && c <= num(x.high)) { L += Number(x.liq); if (x.me) M += Number(x.liq) } } return { y: L / 1e12, cls: M > 0 ? 'me' : !bd.free && c >= nav * bd.lo && c <= nav * bd.hi ? 'band' : '', label: c.toFixed(4) + (M > 0 ? ' · this vault' : '') } })
      body = svgBars(bars, { empty: 'No liquidity in this pool.', fmt: (x) => cmp(x) + ' L' }) + '<div class="ukey"><span><b class="me"></b>this vault\'s positions</span>' + (bd.free ? '' : '<span><b class="band"></b>inside its band</span>') + '<span>pool price ' + p.toFixed(4) + ' · NAV ' + nav.toFixed(4) + '</span></div>'
    } else {
      const dp = state.detail.depth || { bids: [], asks: [] }
      const bars = dp.bids.slice().reverse().map((x) => ({ y: num(x.sz), cls: 'bid', label: 'sell ' + amt(x.sz) + ' at avg ' + num(x.px).toFixed(4) })).concat(dp.asks.map((x) => ({ y: num(x.sz), cls: 'ask', label: 'buy ' + amt(x.sz) + ' at avg ' + num(x.px).toFixed(4) })))
      body = svgBars(bars, { empty: 'The pool has no depth to show yet.', fmt: (x) => cmp(x) + ' ' + esc(state.detail.symbol) }) + '<div class="ukey"><span><b class="bid"></b>selling into the pool</span><span><b class="ask"></b>buying from it</span><span>average price per size, from the pool\'s quotes</span></div>'
    }
    const tabs = [['price', 'Share price'], ['volume', 'Volume'], ['liquidity', 'Liquidity'], ['depth', 'Depth']]
    const head = tab === 'price' ? '<b class="ubigv num">' + num(v.price).toFixed(4) + '</b><small class="' + (st.ret >= 0 ? 'up' : 'dn') + '">' + pcs(st.ret) + ' since start</small>'
      : tab === 'volume' ? '<b class="ubigv num">$' + cmp(span === 86400 || !span ? st.vol1 : st.vol30) + '</b><small>' + (span === 86400 ? '24 h' : '30 d') + ' trading volume</small>'
      : '<b class="ubigv num">' + esc(symOf(state.selected)) + ' / mUSDC</b><small>' + (tab === 'liquidity' ? 'liquidity by price in the pool' : 'what each size would fetch') + '</small>'
    return '<div class="ucard uchartcard"><div class="uchead"><div>' + head + '</div><div class="utabs sm">' + tabs.map((x) => '<button data-vctab="' + x[0] + '" aria-pressed="' + (x[0] === tab) + '">' + x[1] + '</button>').join('') + '</div></div>' +
      '<div class="uchart2">' + body + '</div>' + (tab === 'price' || tab === 'volume' ? '<div class="uranges">' + VRANGES.map((r) => '<button data-vrange="' + r[0] + '" aria-pressed="' + (r[0] === rg) + '">' + r[0] + '</button>').join('') + '</div>' : '') +
      (tab === 'price' ? '<p class="note">Share price at each deposit, and every 15 s while this page is open. <em class="est">data</em> Earlier points between deposits are not on chain as events.</p>' : '') + '</div>'
  }

  // ---- Transactions table (all vaults or one), like Uniswap's Transactions list ----
  function txTable(filterAddr, limit) {
    const sc = state.vall || { ev: [], ts: {} }, S = (i) => esc(symOf(Number(i))), byAddr = {}
    state.vaults.forEach((v, i) => { byAddr[v.addr.toLowerCase()] = [v, i] })
    const ev = sc.ev.filter((e) => !filterAddr || e.v === filterAddr.toLowerCase()).slice(-(limit || 50)).reverse()
    const row = (e) => { const a = e.args
      switch (e.name) {
        case 'Deposited': return ['Deposit', '+ $' + amt(a[1]), amt(a[2]) + ' shares', short(a[0]), 'up']
        case 'Redeemed': return ['Withdraw', amt(a[1]) + ' shares', a[2] > 0n ? amt(a[2]) + ' shares to the leader' : '', short(a[0]), 'dn']
        case 'Traded': return [a[1] ? 'Buy ' + S(a[0]) : 'Sell ' + S(a[0]), '$' + amt(a[3]), amt(a[2]) + ' ' + S(a[0]), 'swap', a[1] ? 'up' : 'dn']
        case 'RangeAdded': return ['Add liquidity', '$' + amt(a[4]), amt(a[5]) + ' ' + S(a[0]), S(a[0]) + ' #' + a[1], '']
        case 'RangeIncreased': return ['Add liquidity', '$' + amt(a[2]), amt(a[3]) + ' ' + S(a[0]), S(a[0]) + ' NFT #' + a[1], '']
        case 'RangeRemoved': return ['Remove liquidity', '$' + amt(a[2]), amt(a[3]) + ' ' + S(a[0]), S(a[0]) + ' #' + a[1], '']
        case 'FeesCollected': return ['Collect fees', '$' + amt(a[2]), amt(a[3]) + ' ' + S(a[0]), S(a[0]) + ' #' + a[1], '']
        case 'AgentSet': return [a[1] ? 'Agent set' : 'Agent ended', '', '', short(a[0]), '']
        case 'AllowedSet': return [a[1] ? 'Allowed' : 'Removed from allowlist', '', '', short(a[0]), '']
        case 'Closed': return ['Closed', '', '', '', '']
        default: return [e.name, '', '', '', '']
      } }
    if (!ev.length) return '<p class="note">' + (state.vall ? 'No transactions yet.' : 'Reading the vaults\' history…') + '</p>'
    return '<table class="tt utx"><thead><tr><th class="l">Time</th><th class="l">Type</th>' + (filterAddr ? '' : '<th class="l">Vault</th>') + '<th>Amount</th><th>Also</th><th>Wallet / detail</th><th></th></tr></thead><tbody>' +
      ev.map((e) => { const r = row(e), et = evTime(sc, e), vv = byAddr[e.v]
        return '<tr><td class="l">' + (et !== null ? ago(et) : 'block ' + e.block) + '</td><td class="l"><b class="' + r[4] + '">' + r[0] + '</b></td>' + (filterAddr ? '' : '<td class="l">' + (vv ? '<a class="ulink" data-vault="' + vv[1] + '">' + esc(vv[0].name) + '</a>' : short(e.v)) + '</td>') +
          '<td>' + r[1] + '</td><td>' + r[2] + '</td><td>' + r[3] + '</td><td><a target="_blank" rel="noopener" href="' + esc(CFG.explorer) + '/tx/' + esc(e.tx) + '">↗</a></td></tr>' }).join('') + '</tbody></table>'
  }
  const ago = (t) => { const s = Math.max(0, now() - t); return s < 60 ? Math.round(s) + 's ago' : s < 3600 ? Math.round(s / 60) + 'm ago' : s < 86400 ? Math.round(s / 3600) + 'h ago' : Math.round(s / 86400) + 'd ago' }

  // ---- The vaults table, with Uniswap's pool columns: TVL, 1D vol, 30D vol, 1D vol/TVL, and the vault's return ----
  function vaultTable(list, sortKey) {
    const rows = list.map(([v, i]) => [v, i, vaultStats(v)])
    const key = sortKey || state.vsort || 'tvl'
    const val = (r) => (key === 'vol1' ? r[2].vol1 : key === 'vol30' ? r[2].vol30 : key === 'ret' ? r[2].ret : num(r[0].value))
    rows.sort((a, b) => val(b) - val(a))
    const th = (k, l) => '<th><button class="usort" data-vsort="' + k + '">' + (key === k ? '↓ ' : '') + l + '</button></th>'
    return '<table class="tt utbl2"><thead><tr><th class="l">#</th><th class="l">Vault</th>' + th('tvl', 'TVL') + th('vol1', '1D vol') + th('vol30', '30D vol') + '<th>1D vol/TVL</th>' + th('ret', 'Return') + '<th>Return p.a.</th></tr></thead><tbody>' +
      rows.map(([v, i, s], k) => { const tv = num(v.value)
        return '<tr class="click" data-vault="' + i + '"><td class="l">' + (k + 1) + '</td><td class="l"><div class="upair"><span class="uavatar sm">' + esc(v.name.slice(0, 1).toUpperCase()) + '</span><div><b>' + esc(v.name) + '</b>' + (v.closed ? ' <span class="pill warn">closed</span>' : '') + '<div class="utags">' + vtag(v) + '</div></div></div></td>' +
          '<td>$' + cmp(tv) + '</td><td>$' + cmp(s.vol1) + '</td><td>$' + cmp(s.vol30) + '</td><td>' + (tv > 0 ? (s.vol1 / tv).toFixed(2) : '–') + '</td><td class="' + (s.ret >= 0 ? 'up' : 'dn') + '">' + pcs(s.ret) + '</td><td>' + (s.apr !== null ? pcs(s.apr) : '<small>' + (s.age !== null ? 'under 7 days' : '–') + '</small>') + '</td></tr>' }).join('') + '</tbody></table>'
  }

  function renderVaults() {
    const vs = state.vaults, view = vView()
    recordLive(); vaultEvents()
    let h = ''
    if (view === 'new') {
      h = '<a class="uback" data-vnav="list">← Vaults</a><h1 class="utitle">New vault</h1>' + stepper(['Choose the vault\'s terms', 'Name it and make the first deposit'], state.vstep || 1) +
        '<p class="note">Like a Uniswap v4 pool, whose fee tier, tick spacing and hook are fixed when it is created, a vault\'s terms are fixed at creation and shown to every depositor. ' + (state.vfacNew === false ? '<b>This deployment\'s factory predates configurable vaults: only the default terms can be used here.</b>' : '') + '</p>'
    } else if (view === 'newpos') {
      const v = curV()
      h = '<a class="uback" data-vnav="detail">← ' + esc(v.name) + '</a><h1 class="utitle">New position</h1>' + stepper(['Select pair and fee tier', 'Set price range and deposit amounts'], state.vpstep || 1) +
        '<p class="note">Paid from the vault\'s cash and tokens. ' + (bandOf(v).free ? 'No price band: NAV is shown as a reference only' : 'The range must lie inside this vault\'s band, ' + bandTxt(v)) + '; pools: ' + POOL_POLICY[cfgOf(v).v1 ? 0 : cfgOf(v).pp || 0] + '; ' + v.ranges.length + ' of ' + cfgOf(v).mr + ' positions used.</p>'
    } else if (view === 'swap') {
      const v = curV()
      h = '<div class="ucrumb"><a data-vnav="list">Vaults</a> › <a data-vnav="detail">' + esc(v.name) + '</a> › Swap</div>'
    } else if (view === 'detail') {
      const v = curV(), c = cfgOf(v), lead = isLeader() && !v.closed, ps = poolStats(), pp = vaultParts(v), st = vaultStats(v)
      if (state.vrm && !v.ranges.some((r) => r.pos.toString() === state.vrm)) state.vrm = null
      const unc = v.ranges.reduce((a, r) => a + (r.feeU || 0n) + (r.feeT ? (r.feeT * priceOf(r.fund)) / U6 : 0n), 0n)
      const share = v.shares > 0n ? (Number((v.leaderShares * 10000n) / v.shares) / 100).toFixed(1) + '%' : '–'
      const pc = (x) => (pp.all > 0n ? ((num(x) / num(pp.all)) * 100).toFixed(1) + '%' : '–')
      const feeDay = v.ranges.map((r) => feeEstimate(r, ps)).filter(Boolean).reduce((a, e) => a + e.day, 0), tv = num(v.value)
      h = '<div class="ucrumb"><a data-vnav="list">Vaults</a> › ' + esc(v.name) + '</div>' +
        '<section class="uhead2"><div class="uhl"><div class="uavatar">' + esc(v.name.slice(0, 1).toUpperCase()) + '</div><div><h1>' + esc(v.name) + '</h1><div class="umeta">' +
        (v.closed ? '<span class="pill warn">Closed</span>' : '<span class="ustat on"><i></i>Open</span>') + vtag(v) + '<span class="mono">' + short(v.addr) + '</span></div></div></div>' +
        '<div class="uactions">' + (lead ? '<button class="btn soft sm" data-vnav="swap">⇄ Swap</button><button class="btn soft sm" data-vnav="newpos">+ Add liquidity</button>' : '') +
        (!v.closed ? '<button class="btn soft sm" data-vmode="deposit">Deposit</button>' : '') + '<button class="btn soft sm" data-vmode="withdraw">Withdraw</button></div></section>' +
        (v.desc ? '<p class="lead">' + esc(v.desc) + '</p>' : '') +
        '<div class="upg"><div class="upgl">' + vaultChart(v) +
        '<div class="ucard"><div class="ucardh"><h3>Positions <span class="pill">' + v.ranges.length + ' of ' + c.mr + '</span></h3>' + (lead ? '<button class="btn soft sm" data-vnav="newpos">+ New</button>' : '') + '</div>' +
        (v.ranges.length ? v.ranges.map((r) => positionCard(v, r, lead, ps)).join('') : '<p class="note">No liquidity positions.' + (lead ? ' Open one with Add liquidity.' : '') + '</p>') + '</div>' +
        '<div class="ucard"><h3>Transactions</h3>' + txTable(v.addr, 30) + '</div></div>' +
        '<div class="upgr"><div class="ucard ustatsbox"><h3>Stats</h3>' +
        '<div class="usb"><span class="ulbl">Vault holdings</span><div class="usplit"><span>' + amt(pp.cash) + ' mUSDC</span><span>$' + cmp(num(pp.tok + pp.rng)) + ' in tokens and positions</span></div>' + compBar(v) + '</div>' +
        '<div class="usb"><span class="ulbl">Return since start</span><b class="ubig2 ' + (st.ret >= 0 ? 'up' : 'dn') + '">' + pcs(st.ret) + '</b><small>' + (st.apr !== null ? pcs(st.apr) + ' a year' : 'share ' + num(v.price).toFixed(4)) + '</small></div>' +
        '<div class="usb"><span class="ulbl">TVL</span><b class="ubig2">$' + cmp(tv) + '</b></div>' +
        '<div class="usb"><span class="ulbl">24H volume</span><b class="ubig2">$' + cmp(st.vol1) + '</b></div>' +
        '<div class="usb"><span class="ulbl">Fees earned, not collected</span><b class="ubig2">$' + amt(unc) + '</b>' + (v.ranges.length ? '<span data-a="vfees"><button class="btn soft sm go">Collect</button><span class="note why"></span></span>' : '') + '</div>' +
        '<div class="usb"><span class="ulbl">Fee APR <em class="est">estimate</em></span><b class="ubig2">' + (tv > 0 && feeDay > 0 ? ((feeDay * 365) / tv * 100).toFixed(1) + '%' : '–') + '</b><small>' + (feeDay > 0 ? '≈ $' + feeDay.toFixed(2) + ' a day at the last 24 h volume' : 'from positions in the selected pool') + '</small></div></div>' +
        '<div class="ucard"><div class="ucardh"><h3>Terms</h3><small class="note">fixed at creation</small></div>' + kvRows(termsRows(c, v.lock).concat([['Leader', link(v.leader) + ' · owns ' + share]])) + '</div>' +
        '<div class="ucard"><h3>Holdings</h3><div class="urows"><div><span><i class="dot c"></i>mUSDC</span><b>' + amt(pp.cash) + ' <small>' + pc(pp.cash) + '</small></b></div><div><span><i class="dot t"></i>Fund tokens</span><b>$' + cmp(num(pp.tok)) + ' <small>' + pc(pp.tok) + '</small></b></div><div><span><i class="dot r"></i>In positions</span><b>$' + cmp(num(pp.rng)) + ' <small>' + pc(pp.rng) + '</small></b></div></div>' +
        (v.pos.filter((p) => p.tokens > 0n).length ? '<div class="urows">' + v.pos.filter((p) => p.tokens > 0n).map((p) => { const f = vFree(v, p.fund).tok; return '<div><span>' + esc(symOf(p.fund)) + '</span><b>' + amt(p.tokens) + ' <small>' + amt(f) + ' free</small></b></div>' }).join('') + '</div>' : '') + '</div></div></div>' +
        poolCard(v)
    } else if (view === 'explore') {
      const t = state.vxtab || 'vaults'
      h = '<div class="utabs big"><button data-vxtab="vaults" aria-pressed="' + (t === 'vaults') + '">Vaults</button><button data-vxtab="tx" aria-pressed="' + (t === 'tx') + '">Transactions</button><span class="uspacer"></span><button class="btn sm" data-vnav="new">+ New vault</button></div>' +
        (!CFG.vaults ? '<div class="ucard"><p class="note">Vaults are not deployed on ' + esc(CFG.network) + ' yet.</p></div>'
          : t === 'tx' ? '<div class="ucard utbl">' + txTable(null, 100) + '</div>'
            : vs.length ? (() => { const fl = ['all', 'liq', 'trade'].includes(state.vfilter) ? state.vfilter : 'all', list = vs.map((v, i) => [v, i]).filter(([v]) => fl === 'all' || vkind(v) === fl)
              return '<div class="seg vkinds">' + [['all', 'All'], ['liq', 'Liquidity'], ['trade', 'Trading']].map(([k, l]) => '<button data-vfilter="' + k + '" aria-pressed="' + (fl === k) + '">' + l + ' <span>' + vs.filter((v) => k === 'all' || vkind(v) === k).length + '</span></button>').join('') + '</div>' +
                (fl === 'liq' ? '<p class="note">Liquidity vaults: the leader keeps ranges in the funds\' pools and collects the 0.30% fee; you hold vault shares. When the price moves, a range swaps one side for the other and can be worth less than simply holding both: fees have to make up for it.</p>' : '') +
                (list.length ? '<div class="ucard utbl">' + vaultTable(list) + '</div>' : '<div class="ucard uempty"><p>No vault of this kind yet.</p><button class="btn sm" data-vnav="new">+ New vault</button></div>') })()
            : '<div class="ucard uempty"><p>No vault yet.</p><button class="btn sm" data-vnav="new">+ New vault</button></div>')
    } else {
      // Landing, like Uniswap's Pool page: what to do, your totals, your vaults, the top vaults.
      const me = state.account ? state.account.toLowerCase() : null
      const mine = vs.map((v, i) => [v, i]).filter((x) => (x[0].me && x[0].me.shares > 0n) || (me && x[0].leader.toLowerCase() === me))
      const worth = vs.reduce((a, v) => a + (v.me ? num(v.me.worth) : 0), 0), paid = vs.reduce((a, v) => a + (v.me ? num(v.me.paid) : 0), 0)
      const led = me ? vs.filter((v) => v.leader.toLowerCase() === me && !v.closed) : []
      const unc = led.reduce((a, v) => a + v.ranges.reduce((b, r) => b + num(r.feeU || 0n) + num(r.feeT || 0n) * num(priceOf(r.fund)), 0), 0)
      h = '<section class="uhero"><h1>Lead a vault or join one</h1><p class="lead">Vaults trade and provide liquidity in the funds\' Uniswap v4 pools. Each sets its terms when it is opened, like a pool\'s fee tier and hook.</p>' +
        '<div class="uactions"><button class="btn" data-vnav="new">+ Create vault</button><button class="btn soft" data-vnav="explore">Explore vaults</button><button class="btn soft" data-vnav="explore" data-vfilter="liq">Earn pool fees: liquidity vaults</button></div></section>' +
        (CFG.vaults ? '<div class="ustats"><div><span>Your deposits</span><b class="num">' + (me ? '$' + cmp(worth) : '–') + '</b></div><div><span>Profit</span><b class="num ' + (worth >= paid ? 'up' : 'dn') + '">' + (me ? '$' + cmp(worth - paid) : '–') + '</b><small>' + (paid > 0 ? pcs(worth / paid - 1) : '') + '</small></div>' +
          '<div class="uwithbtn"><span>Fees to collect in your vaults</span><b class="num">' + (me ? '$' + cmp(unc) : '–') + '</b><span data-a="vfeesall"><button class="btn soft sm go">Collect</button><span class="note why"></span></span></div></div>' : '') +
        (!CFG.vaults ? '<div class="ucard"><p class="note">Vaults are not deployed on ' + esc(CFG.network) + ' yet.</p></div>'
          : (!mine.length ? '<div class="ucard uempty uhint"><h3>No vaults</h3><p>' + (me ? 'You have not opened or joined a vault yet. Create one to trade for depositors, or explore the vaults below.' : 'Connect a wallet to see your vaults.') + '</p></div>'
            : '<h2 class="uh2">Your vaults</h2>' + mine.map(([v, i]) => { const m = v.me || { shares: 0n, worth: 0n, paid: 0n }, n = v.ranges.length, on = v.ranges.filter(inRange).length, lead = me && v.leader.toLowerCase() === me
              return '<div class="ucard upcard click" data-vault="' + i + '"><div class="uposh"><div class="upair"><span class="uavatar sm">' + esc(v.name.slice(0, 1).toUpperCase()) + '</span><b>' + esc(v.name) + '</b>' + (lead ? '<span class="pill">you lead</span>' : '') + vtag(v) + '</div>' +
                (v.closed ? '<span class="pill warn">Closed</span>' : n ? '<span class="ustat ' + (on === n ? 'on' : 'off') + '"><i></i>' + on + ' of ' + n + ' in range</span>' : '<span class="ustat"><i></i>No positions</span>') + '</div>' +
                '<div class="ukv"><div><span>Your value</span><b class="num">$' + cmp(num(m.worth)) + '</b></div><div><span>Paid in</span><b class="num">$' + cmp(num(m.paid)) + '</b></div><div><span>Result</span><b class="num ' + (m.worth >= m.paid ? 'up' : 'dn') + '">' + (m.paid > 0n ? pcs(num(m.worth) / num(m.paid) - 1) : '–') + '</b></div><div><span>Vault TVL</span><b class="num">$' + cmp(num(v.value)) + '</b></div></div></div>' }).join('')) +
            '<div class="ucardh"><h2 class="uh2">Top vaults</h2><button class="btn ghost sm" data-vnav="explore">Explore more vaults →</button></div>' +
            (vs.length ? '<div class="ucard utbl">' + vaultTable(vs.map((v, i) => [v, i]).slice(0, 10)) + '</div>' : '<div class="ucard uempty"><p>No vault yet.</p></div>'))
    }
    PUT('vl').h = h
    document.querySelector('[data-view="vaults"]').dataset.vview = view
    $('vstrat').hidden = view !== 'detail'
    buildVaultForms()
    if (ST.forVault !== (view === 'detail' && curV() && isLeader() && !curV().closed ? curV().addr : null)) renderStrat()
  }

  // The forms: rebuilt only when what they belong to changes, so typed values survive a refresh.
  const uIn = (k, label, unit, opt, max) => '<label class="uin"><span class="ul">' + label + '</span><input data-k="' + k + '" inputmode="decimal" autocomplete="off" placeholder="0"' + (opt ? ' data-opt="1"' : '') + '><span class="ut"' + (unit ? '>' + unit : ' data-unit="token">token') + '</span><span class="ub"><small data-bal="' + k + '"></small>' + (max ? '<button type="button" class="umax" data-vmax="' + max + '">Max</button>' : '') + '</span></label>'
  const SLIPS = [0.1, 0.5, 1, 3]
  // Option rows like Uniswap's fee tiers: a title, a line on what it means, a selected state.
  // What each choice means, behind the (i) on its card.
  const TIPS = {
    'ps:0': "You take nothing from depositors' profit and earn only on your own stake. Signals full alignment, or a vault run as a public good.",
    'ps:500': "A light share, attractive to depositors. Suits steady, low-risk strategies such as passive liquidity in the fund's pool.",
    'ps:1000': "The default and the common middle ground. Taken only from profit, when a depositor withdraws: nothing on losses, no management fee.",
    'ps:2000': "Classic hedge-fund carry. Defensible only for an active strategy that clearly beats simply holding the fund tokens.",
    'band:none': "The vault may trade and place ranges at any price; NAV is shown only as a reference. Most freedom for you, no price promise to depositors.",
    'band:tight': "The contract refuses any trade or range more than 10% below or 2% above NAV. Strong protection against buying high or selling cheap, but the vault can sit idle in volatile markets.",
    'band:balanced': "Room to buy into dips, little room to pay a premium over NAV. A good choice when you want a visible, enforceable promise without tying your hands.",
    'band:full': "The band earlier versions applied to every vault. Lets the vault buy deep discounts and still caps premiums at 5%.",
    'band:wide': "Blocks only extreme prices, such as a manipulated pool or a mistyped order. In normal markets this is close to no band.",
    'pp:1': "Liquidity may go into any v4 pool of the pair without a hook, at any fee tier (0.01%, 0.05%, 0.30%, 1% or custom). You can follow the volume, and no outside hook code ever touches the vault's assets.",
    'pp:0': "All liquidity stays in the fund's own pool. The simplest to audit and to value, but you cannot move to a fee tier with more volume.",
    'pp:2': "Pools with a hook are allowed too: code written by someone else that runs on every swap and liquidity change. A faulty or malicious hook can take value, so depositors must fully trust you.",
    'mr:1': "One price range. The most fee income per dollar while the price stays inside it, nothing once it leaves. Needs frequent rebalancing.",
    'mr:2': "Typically a narrow core range for fees plus a wide range as insurance. Keeps earning through price jumps and stays easy to audit.",
    'mr:4': "A ladder of ranges, or one range in each of several pools. Smoother coverage, but more gas per rebalance and a value that is harder to follow.",
    'mr:8': "The most the contract allows. Fine-grained shapes for an active leader; the most gas, the most complexity and the most room for mistakes.",
    'lm:100': "You must keep at least 1% of the vault. Little skin in the game; the vault can grow to 100 times your stake.",
    'lm:500': "The default. You keep at least 5%, so you lose alongside depositors; the vault can grow to 20 times your stake.",
    'lm:1000': "You keep at least 10%: strong alignment that depositors can see. The vault can grow to 10 times your stake.",
    'lm:2500': "You keep at least 25%, for small or invitation-style vaults. The vault can be at most 4 times your stake.",
    'lock:def': "The lock this deployment uses by default, kept short so the flow can be tested quickly.",
    'lock:3600': "Stops deposit-and-withdraw tricks within the same price move, while money stays available almost at once.",
    'lock:86400': "A common lock for vaults: no one can jump in just before a known event and out right after it. A sensible default for real vaults.",
    'lock:604800': "Patient capital for longer strategies. Depositors give up a week of access with each deposit.",
    'al:0': "Every address can deposit and receive shares. The widest reach.",
    'al:1': "Only addresses you add can deposit or receive shares, like Uniswap's permissioned pools. For a known group of investors or testers."
  }
  const tip = (k) => TIPS[k] ? '<span class="uinfo" role="button" tabindex="0" aria-label="What this means">i</span><span class="utip">' + TIPS[k] + '</span>' : ''
  const opts = (key, list) => '<div class="utiers">' + list.map((o) => '<button type="button" class="utier" data-vopt="' + key + ':' + o[0] + '"><b>' + o[1] + '</b><small>' + o[2] + '</small>' + tip(key + ':' + o[0]) + '</button>').join('') + '</div>'
  const sect = (title, text, body, extra) => '<div class="usect"><div class="usecth"><h3>' + title + '</h3>' + (extra || '') + '</div>' + (text ? '<p class="note">' + text + '</p>' : '') + body + '</div>'
  const BANDS = { none: [FREE, FREE], tight: [1000, 200], balanced: [2500, 500], full: [5500, 500], wide: [9000, 10000] }
  function newVaultDefaults() {
    if (state.vnew) return state.vnew
    return (state.vnew = { ps: 1000, band: 'none', disc: FREE, prem: FREE, pp: 1, mask: state.funds.map(() => true), mr: 8, lm: 500, lock: 'def', cap: '', min: '1', al: false, hook: '', bdc: '', bpc: '' })
  }
  function newVaultHtml() {
    const n = newVaultDefaults(), dl = state.vdefLock || 0, step = state.vstep || 1, locks = [['def', dur(dl), 'this deployment\'s default'], ['3600', '1 hour', ''], ['86400', '1 day', 'common for vaults'], ['604800', '7 days', '']]
    const s1 = '<div class="ucard uform unv" data-vstepbox="1"' + (step === 1 ? '' : ' hidden') + '>' +
      sect('Profit share', 'Your share of each depositor\'s profit, taken when they withdraw. Like a fee tier: choose what suits your strategy. No management fee.',
        opts('ps', [['0', '0%', 'no share'], ['500', '5%', ''], ['1000', '10%', 'the default'], ['2000', '20%', 'hedge-fund style']]) + '<label class="ufield sm"><span>Custom, % (up to 50)</span><input data-vc="psc" inputmode="decimal" placeholder="e.g. 15"></label>') +
      sect('Price band', 'Free by default, as on Uniswap: the vault trades and places ranges at any price, NAV is shown only as a reference. A band is an optional promise to depositors: the contract then refuses trades and ranges beyond it.',
        opts('band', [['none', 'No band', 'NAV as reference (default)'], ['tight', '−10% … +2%', 'close to NAV'], ['balanced', '−25% … +5%', ''], ['full', '−55% … +5%', 'the earlier fixed band'], ['wide', '−90% … +100%', 'only extremes']]) +
        '<div class="uminmax"><label class="ufield sm"><span>Custom: below NAV, % (empty = free)</span><input data-vc="bdc" inputmode="decimal" placeholder="free"></label><label class="ufield sm"><span>Custom: above NAV, % (empty = free)</span><input data-vc="bpc" inputmode="decimal" placeholder="free"></label></div>') +
      sect('Pools', 'Where the vault may place liquidity, like choosing among Uniswap\'s fee tiers and hooks. Trades always go through the fund\'s own pool.',
        opts('pp', [['1', 'Any fee tier', '0.01% · 0.05% · 0.30% · 1% · custom, no hook (default)'], ['0', 'Fund\'s pool only', 'the most conservative'], ['2', 'Any pool, hooks too', 'a hook could move value: depositors must trust the leader']])) +
      sect('Sub-funds', 'The pools the vault may trade and provide liquidity in.', '<div class="upairs">' + state.funds.map((f, i) => '<button type="button" data-vfund="' + i + '">' + esc(f.symbol) + ' / mUSDC</button>').join('') + '</div>') +
      sect('Liquidity positions', 'How many positions the vault may hold at a time.', opts('mr', [['1', '1', 'one range'], ['2', '2', 'core and safety range'], ['4', '4', 'a ladder'], ['8', '8', 'the maximum']]) + '<label class="ufield sm"><span>Custom, 1 to 8</span><input data-vc="mrc" inputmode="numeric" placeholder="e.g. 3"></label>') +
      sect('Your stake and the lock', 'The share of the vault you must keep while it is open, and how long a deposit stays locked.',
        opts('lm', [['100', 'Keep 1%', ''], ['500', 'Keep 5%', 'the default'], ['1000', 'Keep 10%', ''], ['2500', 'Keep 25%', '']]) + opts('lock', locks)) +
      sect('Deposits', 'A cap on the vault\'s value, a minimum deposit and, if you want, an allowlist: then only addresses you allow can deposit or receive shares, like Uniswap\'s permissioned pools.',
        '<div class="uminmax"><label class="ufield sm"><span>Cap on vault value, mUSDC (empty = none)</span><input data-vc="cap" inputmode="decimal" placeholder="none"></label><label class="ufield sm"><span>Minimum deposit, mUSDC</span><input data-vc="min" inputmode="decimal" placeholder="1"></label></div>' +
        opts('al', [['0', 'Anyone', 'open to all'], ['1', 'Allowlist', 'only addresses you allow']])) +
      '<details class="usect uhook"' + (n.hook ? ' open' : '') + '><summary><h3>Add a hook <small>advanced</small></h3></summary><p class="note">A contract the vault calls around its actions, like a Uniswap v4 hook: before and after deposits, trades and liquidity changes. A before-hook can refuse the action. It is only told about withdrawals and cannot stop them. Fixed at creation. Example: <a target="_blank" rel="noopener" href="https://github.com/moridoca/perma-capital/blob/main/contracts/perma/VaultHooks.sol">GuardedVaultHook</a> (a limit per depositor, a trade cooldown).</p>' +
        '<label class="ufield sm"><span>Hook address</span><input data-vc="hook" autocomplete="off" spellcheck="false" placeholder="0x…"></label><div id="vnew-hook" class="uhookinfo"></div></details>' +
      '<button type="button" class="btn" data-vnext="2">Continue</button></div>'
    const s2 = '<div class="ucard uform unv" data-a="vcreate"' + (step === 2 ? '' : ' hidden') + '><div class="ucardh"><h3>Name and first deposit</h3><button type="button" class="btn ghost sm" data-vnext="1">Edit terms</button></div>' +
      '<label class="ufield"><span>Name</span><input data-k="n" placeholder="Up to 32 characters" autocomplete="off"></label>' +
      '<label class="ufield"><span>Description</span><input data-k="ds" placeholder="Up to 140 characters: what the vault does" autocomplete="off"></label>' +
      uIn('a', 'First deposit, your own money (at least 100)', 'mUSDC') + '<div class="usect"><h3>Review</h3><div id="vnew-review"></div></div><p class="note pre"></p><p class="note why"></p><button class="btn go">Create vault</button></div>'
    return s1 + s2
  }
  // The terms as the contract takes them (VaultConfig), from the choices on the page.
  function newCfg() {
    const n = newVaultDefaults(), all = n.mask.every(Boolean), dl = state.vdefLock || 0
    let mask = 0n; n.mask.forEach((on, i) => { if (on) mask |= 1n << BigInt(i) })
    const ps = n.psc !== undefined && n.psc !== '' ? Math.round(Number(n.psc) * 100) : n.ps
    const money = (x, dflt) => { const t = String(x || '').replace(/,/g, '').trim(); return t === '' ? dflt : E.parseUnits(Number(t).toFixed(6), D) }
    const cust = (x) => { const t = String(x || '').replace(',', '.').trim(); return t === '' ? null : Math.round(Number(t) * 100) }
    const cd = cust(n.bdc), cp = cust(n.bpc), custom = cd !== null || cp !== null
    const mrt = String(n.mrc || '').trim(), mr = mrt === '' ? n.mr : Number(mrt)
    return { ps, lm: n.lm, lock: n.lock === 'def' ? dl : Number(n.lock), prem: custom ? (cp === null ? FREE : cp) : n.prem, disc: custom ? (cd === null ? FREE : cd) : n.disc, mr, pp: n.pp, mask: all ? 0n : mask, cap: money(n.cap, 0n), min: money(n.min, U6), al: n.al, hooks: /^0x[0-9a-fA-F]{40}$/.test(n.hook || '') ? n.hook : ZERO, flags: n.hookFlags || 0 }
  }
  function newCfgProblem(c) {
    if (!(c.ps >= 0 && c.ps <= 5000)) return 'The profit share must be 0% to 50%.'
    if (!(c.disc === FREE || (c.disc >= 0 && c.disc <= 10000))) return 'Below NAV: 0% to 100%, or empty for no limit.'
    if (!(c.prem === FREE || (c.prem >= 0 && c.prem < FREE))) return 'Above NAV: a percentage, or empty for no limit.'
    if (!(Number.isInteger(c.mr) && c.mr >= 1 && c.mr <= 8)) return 'Liquidity positions: a whole number from 1 to 8.'
    if (!state.vnew.mask.some(Boolean)) return 'Choose at least one sub-fund.'
    if (c.min < U6) return 'The minimum deposit is at least 1 mUSDC.'
    if (state.vnew.hook && c.hooks === ZERO) return 'The hook address is not an address.'
    if (c.hooks !== ZERO && !(state.vhook && state.vhook.addr === c.hooks && state.vhook.flags > 0)) return 'The hook does not answer getHookPermissions() with valid calls.'
    const dflt = c.ps === 1000 && c.lm === 500 && c.lock === (state.vdefLock || 0) && c.prem === FREE && c.disc === FREE && c.pp === 1 && c.mr === 8 && c.mask === 0n && c.cap === 0n && c.min === U6 && !c.al && c.hooks === ZERO
    if (state.vfacNew === false && !dflt) return 'This deployment\'s factory only opens vaults on the default terms (10%, no band, 8 positions, the default lock, no cap, no allowlist, no hook).'
    return ''
  }
  // ---- New position, as on app.uniswap.org: pair, fee tier (any v4 pool of the pair the vault's terms allow, created
  // with a starting price if it does not exist yet), hook, then Full range or a custom range and the amounts. ----
  const TIERS = [[100, 1, 'Best for very stable pairs'], [500, 10, 'Best for stable pairs'], [3000, 60, 'Best for most pairs'], [10000, 200, 'Best for exotic pairs']]
  const lpBase = () => metaOf(state.selected)
  // The pool chosen for the new position: null = the fund's own pool.
  function lpSpec() {
    const m = lpBase(), q = state.vpool
    if (!m || !q) return null
    if (q.fee === m.fee && q.sp === m.spacing && BigInt(q.hooks || 0) === BigInt(m.hooks)) return null
    return q
  }
  const lpMeta = () => { const m = lpBase(), q = lpSpec(); return m && q ? Object.assign({}, m, { fee: q.fee, spacing: q.sp, hooks: q.hooks || ZERO }) : m }
  const lpKeyStr = (q) => q.fee + ':' + q.sp + ':' + String(q.hooks || ZERO).toLowerCase()
  const lpInfo = () => { const q = lpSpec(); return q ? (state.vpools || {})[state.selected + ':' + lpKeyStr(q)] : null }
  const lpPrice = () => { const q = lpSpec(); if (!q) return state.detail ? num(state.detail.marketPrice) : 0; const i = lpInfo(); return i && i.px ? num(i.px) : 0 }
  const lpTier = () => { const m = lpMeta(); return m ? (m.fee / 10000).toFixed(m.fee % 100 ? 4 : 2) + '%' : '0.30%' }
  // pool = 0 for the fund's own pool, else fee | tickSpacing << 24 | hooks << 48, as Vault.addLiquidity takes it.
  const lpPoolArg = () => { const q = lpSpec(); return q ? BigInt(q.fee) | (BigInt(q.sp) << 24n) | (BigInt(q.hooks || ZERO) << 48n) : 0n }
  // Which v4 pools of the pair exist, with their price and active liquidity (StateView), for the fee-tier cards.
  function loadLpPools() {
    const m = lpBase(), f = cur(); if (!m || !f || !CFG.uniswap || !CFG.uniswap.stateView) return
    state.vpools = state.vpools || {}
    const hk = (state.vlp && state.vlp.hk && /^0x[0-9a-fA-F]{40}$/.test(state.vlp.hk)) ? state.vlp.hk : ZERO
    const list = TIERS.map((t) => ({ fee: t[0], sp: t[1], hooks: hk })).concat(state.vpool ? [state.vpool] : [])
    const todo = list.filter((q) => { const k = state.selected + ':' + lpKeyStr(q), x = state.vpools[k]; return !x || x.block !== state.block })
    if (!todo.length) return
    const sel = state.selected
    read((p) => Promise.all(todo.map(async (q) => {
      const sv = new E.Contract(CFG.uniswap.stateView, ABI.stateView, p), id = poolIdOf(m.c0, m.c1, q.fee, q.sp, q.hooks || ZERO)
      const [s0, L] = await Promise.all([sv.getSlot0(id), sv.getLiquidity(id)])
      state.vpools[sel + ':' + lpKeyStr(q)] = { created: s0[0] > 0n, px: priceFromSqrt(s0[0], m.tokenIs0), liq: L, block: state.block }
    }))).then(() => { state.vpoolsV = (state.vpoolsV || 0) + 1; if (vView() === 'newpos') buildVaultForms() }, () => {})
  }
  function newPosHtml(v) {
    const f = cur() || {}, sym = esc(f.symbol || 'token'), step = state.vpstep || 1, c = cfgOf(v), m = lpBase(), ps = poolStats(), bd = bandOf(v)
    const allowed = (i) => !c.mask || c.mask === 0n || ((c.mask >> BigInt(i)) & 1n) === 1n
    const pp = c.v1 || !c.pp ? 0 : c.pp, lp = state.vlp || (state.vlp = { cf: '', cs: '', hk: '', sp: '' })
    const q = state.vpool || (m ? { fee: m.fee, sp: m.spacing, hooks: m.hooks } : null), info = lpInfo(), own = !lpSpec()
    const hk = pp === 2 && /^0x[0-9a-fA-F]{40}$/.test(lp.hk || '') ? lp.hk : ZERO
    const tierBtn = (fee, sp, desc) => {
      const isOwn = m && fee === m.fee && sp === m.spacing && BigInt(hk) === BigInt(m.hooks), x = (state.vpools || {})[state.selected + ':' + fee + ':' + sp + ':' + hk.toLowerCase()]
      const st = isOwn ? 'The fund\'s pool' + (ps ? ' · $' + cmp(num(ps.tvl)) + ' TVL' : '') : !x ? '…' : !x.created ? 'Not created' : 'Created · ' + cmp(Number(x.liq) / 1e6) + ' L active'
      const off = pp === 0 && !isOwn, on = q && q.fee === fee && q.sp === sp && BigInt(q.hooks || 0) === BigInt(hk)
      return '<button type="button" class="utier" data-vtier="' + fee + ':' + sp + '" aria-pressed="' + !!on + '"' + (off ? ' disabled title="This vault\'s terms keep positions in the fund\'s own pool"' : '') + '><b>' + (fee / 10000).toFixed(fee % 100 ? 4 : 2) + '%</b><small>' + desc + '</small><small class="' + (isOwn ? 'up' : x && !x.created ? 'dim' : '') + '">' + st + '</small></button>'
    }
    const std = TIERS.map((t) => tierBtn(t[0], t[1], t[2] + ' · spacing ' + t[1]))
    if (m && !TIERS.some((t) => t[0] === m.fee && t[1] === m.spacing)) std.unshift(tierBtn(m.fee, m.spacing, 'the fund\'s pool · spacing ' + m.spacing))
    const custom = q && !TIERS.some((t) => t[0] === q.fee && t[1] === q.sp) && !(m && q.fee === m.fee && q.sp === m.spacing)
    const needCreate = !own && info && !info.created
    const hookNote = pp === 2
      ? '<p class="note">Optional: the address of a Uniswap v4 hook contract. The pool\'s key then includes it, and every swap and liquidity change in that pool calls it. A hook can take or move value: use only one you have reviewed.</p><label class="ufield sm"><span>Pool hook address (empty = none)</span><input data-vlp="hk" autocomplete="off" spellcheck="false" placeholder="0x… (none)" value="' + esc(lp.hk || '') + '"></label>'
      : '<p class="note">' + (m && BigInt(m.hooks) !== 0n ? 'The fund\'s pool runs hook ' + link(m.hooks) + '. ' : '') + (pp === 1 ? 'This vault\'s terms allow hookless pools of every fee tier; hooked pools need the terms "Any pool, hooks too".' : 'This vault\'s terms keep its positions in the fund\'s own pool.') + '</p>'
    const s1 = '<div class="ucard uform unv"' + (step === 1 ? '' : ' hidden') + '>' +
      sect('Select pair', 'The vault provides liquidity in a pool of a sub-fund\'s token against mUSDC.', '<div class="upairs big">' + state.funds.map((x, i) => '<button data-vpair="' + i + '" aria-pressed="' + (i === state.selected) + '"' + (x.saleClosed && allowed(i) ? '' : ' disabled title="' + (allowed(i) ? 'Its pool opens when the sale closes' : 'Not allowed by this vault\'s terms') + '"') + '><span class="utok">' + esc(x.symbol.slice(1, 2)) + '</span>' + esc(x.symbol) + ' / mUSDC</button>').join('') + '</div>') +
      sect('Fee tier', 'The amount earned providing liquidity. Choose an amount that suits your risk tolerance and strategy. Every tier is its own Uniswap v4 pool of the same pair; trades always go through the fund\'s pool, other pools earn from routers and arbitrage.',
        '<div class="utiers">' + std.join('') + '</div>' +
        '<details class="usect uhook"' + (custom ? ' open' : '') + '><summary><h3>Custom fee tier <small>any fee, any tick spacing</small></h3></summary><div class="uminmax"><label class="ufield sm"><span>Fee, % (0.0001 to 100)</span><input data-vlp="cf" inputmode="decimal" placeholder="e.g. 0.25" value="' + esc(lp.cf || '') + '"></label><label class="ufield sm"><span>Tick spacing (1 to 32767)</span><input data-vlp="cs" inputmode="numeric" placeholder="e.g. 50" value="' + esc(lp.cs || '') + '"></label></div>' +
        '<button type="button" class="btn ghost sm" data-vtier="custom"' + (pp === 0 ? ' disabled' : '') + '>Use this tier</button>' + (custom ? '<p class="note">Chosen: ' + (q.fee / 10000) + '% · tick spacing ' + q.sp + (info ? (info.created ? ' · created' : ' · not created') : '') + '</p>' : '') + '</details>') +
      sect('Hook', '', hookNote) +
      (needCreate ? '<div data-a="vcreatepool">' + sect('Create the pool', 'This ' + lpTier() + ' pool does not exist yet. As on Uniswap you create it with a starting price: anyone can, it is one transaction and takes no tokens. Then add the position.',
        uIn('sp', 'Starting price, mUSDC per ' + sym, 'mUSDC') + '<p class="note">The fund\'s pool trades at ' + (state.detail ? num(state.detail.marketPrice).toFixed(4) : '–') + ', NAV ' + (state.detail ? num(state.detail.navPerToken).toFixed(4) : '–') + '. A starting price far from them invites arbitrage against the first liquidity.</p><p class="note why"></p><button class="btn go">Create pool</button>') + '</div>' : '') +
      '<button type="button" class="btn" data-vpnext="2"' + (needCreate || (!own && !info) ? ' disabled' : '') + '>Continue</button></div>'
    const presets = [['full', 'Full range'], ['narrow', '±2%'], ['common', '±5%'], ['wide', '−20% … +5%']].concat(bd.free ? [] : [['max', 'Whole band']])
    const full = !!state.vfull
    const s2 = '<div class="ucard uform unv unew" data-a="vaddlp"' + (step === 2 ? '' : ' hidden') + '><div class="ucardh"><h3>' + sym + ' / mUSDC <span class="pill">' + lpTier() + '</span>' + (own ? '<span class="pill">fund pool</span>' : '') + (BigInt((lpMeta() || {}).hooks || 0) !== 0n ? '<span class="pill hook">hook</span>' : '') + '</h3><button type="button" class="btn ghost sm" data-vpnext="1">Edit</button></div>' +
      sect('Set price range', full ? 'Full range: liquidity over every price, like a v2 pool. Simple and never out of range, but it earns less per dollar than a concentrated range.' : 'Custom range: liquidity only between two prices. ' + (bd.free ? 'NAV is a reference, not a limit: any range is allowed.' : 'This vault\'s band, ' + bandTxt(v) + ', limits it.'),
        '<div class="useg up" role="group">' + presets.map((x) => '<button data-vpreset="' + x[0] + '" aria-pressed="' + ((x[0] === 'full') === full && (x[0] === 'full' || state.vpre === x[0])) + '">' + x[1] + '</button>').join('') + '</div>' +
        '<div id="vlp-chart" class="uchart"></div><div class="unow" id="vlp-now"></div>' +
        '<div class="uminmax"><div class="ubox"><span>Min price</span><div class="ustepper"><button data-vstep="lo:-1"' + (full ? ' disabled' : '') + '>−</button><input data-k="lo" inputmode="decimal" autocomplete="off" placeholder="0"' + (full ? ' disabled' : '') + '><button data-vstep="lo:1"' + (full ? ' disabled' : '') + '>+</button></div><small>mUSDC per ' + sym + ' · <em id="vlp-lo"></em></small></div>' +
        '<div class="ubox"><span>Max price</span><div class="ustepper"><button data-vstep="hi:-1"' + (full ? ' disabled' : '') + '>−</button><input data-k="hi" inputmode="decimal" autocomplete="off" placeholder="' + (full ? '∞' : '0') + '"' + (full ? ' disabled' : '') + '><button data-vstep="hi:1"' + (full ? ' disabled' : '') + '>+</button></div><small>mUSDC per ' + sym + ' · <em id="vlp-hi"></em></small></div></div>') +
      sect('Deposit amounts', 'From the vault.', uIn('u', 'mUSDC', 'mUSDC', true, 'lpu') + uIn('t', sym, sym, true, 'lpt') + '<div class="uquote" id="vlp-q"></div>') +
      '<p class="note pre"></p><p class="note why"></p><button class="btn go">Add position</button></div>'
    return s1 + s2
  }
  function sidePanelHtml(v) {
    const lead = isLeader() && !v.closed, c = cfgOf(v)
    const tabs = [['deposit', 'Deposit'], ['withdraw', 'Withdraw']].concat(lead ? [['manage', 'Manage']] : [])
    return '<div class="ucard uform umodal"><div class="ucardh"><h3>' + esc(v.name) + '</h3><button type="button" class="uclose" data-vpanel="0" title="Close">×</button></div><div id="vme"></div><div class="useg" role="group">' + tabs.map((t) => '<button data-vmode="' + t[0] + '">' + t[1] + '</button>').join('') + '</div>' +
      '<div data-a="vdeposit" data-vm="deposit">' + uIn('a', 'You deposit', 'mUSDC') + '<div class="chips">' + ACT.vdeposit.chips.map((x, i) => '<button type="button" class="chip" data-chip="' + i + '">' + x.l + '</button>').join('') + '</div><p class="note pre"></p><p class="note why"></p><button class="btn go">Deposit</button></div>' +
      '<div data-a="vredeem" data-vm="withdraw">' + uIn('a', 'Shares to withdraw', 'shares') + '<div class="chips">' + ACT.vredeem.chips.map((x, i) => '<button type="button" class="chip" data-chip="' + i + '">' + x.l + '</button>').join('') + '</div><p class="note pre"></p><p class="note why"></p><button class="btn go">Withdraw</button></div>' +
      (lead ? '<div data-vm="manage">' + manageHtml(v, c) + '</div>' + increaseHtml(v) : '') + '</div>'
  }
  // Add liquidity to one position on its own ticks (Uniswap's INCREASE_LIQUIDITY), from the vault's free cash and tokens.
  function increaseHtml(v) {
    const r = v.ranges.find((x) => String(x.pos) === state.vincR)
    if (!r) return ''
    const sym = esc(symOf(r.fund))
    return '<div data-a="vincrease" data-vm="increase"><h3>Add liquidity · NFT #' + r.pos + '</h3><p class="lead">' + sym + ' / mUSDC ' + tierOf(r) + ', ' + pxTxt(r.low) + ' – ' + pxTxt(r.high) + '. The same position grows on its own ticks; its unclaimed fees are taken along.</p>' +
      '<input type="hidden" data-k="ri" value="' + r.pos + '">' + uIn('u', 'mUSDC', 'mUSDC', true) + uIn('t', sym, sym, true) + '<p class="note pre"></p><p class="note why"></p><button class="btn go">Add liquidity</button></div>'
  }
  function swapPageHtml(v) {
    const f = cur() || {}, sym = esc(f.symbol || 'token'), c = cfgOf(v)
    return '<div class="ucard uform uswapcard"><div class="ucardh"><div class="utabs sm"><button aria-pressed="true">Swap</button></div><small class="note">for ' + esc(v.name) + ' · its band ' + bandTxt(v) + '</small></div>' +
      '<div><div class="ucardh"><span class="pill">' + sym + ' pool</span><div class="upairs sm">' + state.funds.map((x, i) => '<button data-vpair="' + i + '" aria-pressed="' + (i === state.selected) + '"' + (x.saleClosed ? '' : ' disabled') + '>' + esc(x.symbol) + '</button>').join('') + '</div></div>' +
        '<div class="uslip"><span>Max slippage</span>' + SLIPS.map((x) => '<button type="button" data-vslip="' + x + '">' + x + '%</button>').join('') + '</div>' +
        '<div data-a="vbuy" data-vs="buy">' + uIn('a', 'Sell', 'mUSDC', false, 'buy') + '<button class="uflip" data-vswap="sell" title="Switch">↓</button><div class="uin ro"><span class="ul">Buy (estimate)</span><b class="uest" id="vsw-buy">0</b><span class="ut">' + sym + '</span></div><div class="uquote" id="vsw-q-buy"></div>' +
        '<label class="ufield sm"><span>Limit price, optional: undone if crossed</span><input data-k="p" inputmode="decimal" autocomplete="off" placeholder="' + (c.prem === FREE ? 'none: the price may go anywhere' : 'the band: NAV +' + bp(c.prem)) + '"></label><p class="note pre"></p><p class="note why"></p><button class="btn go">Swap</button></div>' +
        '<div data-a="vsell" data-vs="sell">' + uIn('a', 'Sell', sym, false, 'sell') + '<button class="uflip" data-vswap="buy" title="Switch">↓</button><div class="uin ro"><span class="ul">Buy (estimate)</span><b class="uest" id="vsw-sell">0</b><span class="ut">mUSDC</span></div><div class="uquote" id="vsw-q-sell"></div>' +
        '<label class="ufield sm"><span>Limit price, optional: undone if crossed</span><input data-k="p" inputmode="decimal" autocomplete="off" placeholder="' + (c.disc === FREE ? 'none: the price may go anywhere' : 'the band: NAV −' + bp(c.disc)) + '"></label><p class="note pre"></p><p class="note why"></p><button class="btn go">Swap</button></div></div></div>'
  }
  function manageHtml(v, c) {
    return '' +
        (c.al ? '<div data-a="vallow"><h3>Allowlist</h3><p class="lead">Addresses that may deposit and hold shares. Separate several with commas. Taking one off does not touch shares already held.</p><label class="ufield sm"><span>Addresses</span><input data-k="w" autocomplete="off" spellcheck="false" placeholder="0x…, 0x…"></label><div class="chips"><button type="button" class="chip" data-vallow="1">Allow</button><button type="button" class="chip" data-vallow="0">Remove</button></div><input type="hidden" data-k="on" value="1"><p class="note why"></p><button class="btn ghost sm go">Save allowlist</button></div>' : '') +
        '<div data-a="vagent"><h3>Agent</h3><p class="lead">Another address that may trade for the vault and nothing else. 0 in the second field ends it.</p>' +
        '<label class="ufield sm"><span>Agent address</span><input data-k="g" autocomplete="off" spellcheck="false" placeholder="0x…"></label><label class="ufield sm"><span>1 = allow, 0 = end</span><input data-k="on" autocomplete="off" placeholder="1"></label><p class="note why"></p><button class="btn ghost sm go">Set agent</button></div>' +
        '<div data-a="vclose"><h3>Close</h3><p class="lead">Once every position is removed and every token sold. Ends trading and deposits; everyone withdraws without a lock. Cannot be undone.</p><p class="note why"></p><button class="btn ghost sm go">Close the vault</button></div>'
  }
  function buildVaultForms(force) {
    const view = vView(), v = curV()
    const lead = (view === 'detail' || view === 'newpos' || view === 'swap') && isLeader() && !v.closed
    const key = [view, view === 'detail' || view === 'newpos' || view === 'swap' ? v.addr : '', lead, state.selected, state.signer ? state.account : 'none', v ? v.closed : '', state.vstep, state.vpstep, state.funds.length, state.vincR, v ? v.ranges.length : 0, view === 'newpos' ? [JSON.stringify(state.vpool || null), state.vpoolsV || 0, !!state.vfull, state.vpre || ''].join('/') : ''].join('|')
    if (!force && key === state.vformsKey) { applyPrefill(); return }
    state.vformsKey = key
    if (!(lead ? ['deposit', 'withdraw', 'manage', 'increase'] : ['deposit', 'withdraw']).includes(state.vmode)) state.vmode = 'deposit'
    // keep what was typed in the range form across a rebuild (a tier's status arriving, Full range toggled)
    const keep = {}; document.querySelectorAll('#act-vault [data-a="vaddlp"] input[data-k], #act-vault [data-a="vcreatepool"] input[data-k]').forEach((el) => { keep[el.closest('[data-a]').dataset.a + el.dataset.k] = el.value })
    $('act-vault').innerHTML = view === 'new' ? newVaultHtml() : view === 'newpos' ? newPosHtml(v) : view === 'detail' ? sidePanelHtml(v) : view === 'swap' ? swapPageHtml(v) : ''
    if (view === 'newpos') {
      document.querySelectorAll('#act-vault [data-a="vaddlp"] input[data-k], #act-vault [data-a="vcreatepool"] input[data-k]').forEach((el) => { const x = keep[el.closest('[data-a]').dataset.a + el.dataset.k]; if (x !== undefined && !el.disabled) el.value = x })
      const sp = document.querySelector('#act-vault [data-a="vcreatepool"] [data-k="sp"]'); if (sp && !sp.value && state.detail) sp.value = num(state.detail.marketPrice).toFixed(6)
      loadLpPools()
    }
    $('act-vlead').innerHTML = ''
    if (view === 'new') {
      const n = newVaultDefaults(), box = $('act-vault')
      for (const [k, x] of [['psc', n.psc], ['mrc', n.mrc], ['cap', n.cap], ['min', n.min], ['hook', n.hook], ['bdc', n.bdc], ['bpc', n.bpc]]) { const el = box.querySelector('[data-vc="' + k + '"]'); if (el && x !== undefined) el.value = x }
    }
    applyPrefill()
    updateActions()
  }
  // "Add liquidity" on a position: the vault's pool entry has no increase of an existing position, so it opens the
  // New position form with the same range; the result is a second position over the same prices.
  function applyPrefill() {
    const pf = state.vprefill, row = document.querySelector('#act-vault [data-a="vaddlp"]')
    if (!pf || !row || pf.fund !== state.selected) return
    // The position's prices are its ticks' prices rounded down to 6 decimals; one unit inward keeps the pool on the same ticks.
    // The vault checks the prices entered against its band before the pool rounds them out to ticks, so a
    // position whose rounded edge lies past a bound is re-entered at the bound: it still lands on the same ticks.
    const nav = state.detail.navPerToken, bd = bandOf(curV()), fl = (nav * bd.loB) / 10000n, cap = (nav * bd.hiB) / 10000n
    const lo = pf.low + 1n > fl ? pf.low + 1n : fl, hi = pf.high - 1n < cap ? pf.high - 1n : cap
    row.querySelector('[data-k="lo"]').value = E.formatUnits(lo, D)
    row.querySelector('[data-k="hi"]').value = E.formatUnits(hi, D)
    state.vprefill = null
    row.scrollIntoView({ block: 'start', behavior: 'smooth' })
  }

  // Values in the forms that follow the chain or the inputs: balances, the swap estimate, the range chart and the
  // price of each bound relative to the pool. Called from updateActions.
  function updateVaultForms() {
    const d = state.detail, m = state.me, v = curV()
    if (!d || state.tab !== 'vaults') return
    document.querySelectorAll('#act-vault [data-vm]').forEach((el) => { el.hidden = el.dataset.vm !== (state.vmode || 'deposit') })
    document.querySelectorAll('#act-vault [data-vmode]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.vmode === (state.vmode || 'deposit'))))
    document.querySelectorAll('#act-vault [data-vs]').forEach((el) => { el.hidden = el.dataset.vs !== (state.vswap || 'buy') })
    const setBal = (sel, txt) => document.querySelectorAll(sel).forEach((b) => { if (b.textContent !== txt) b.textContent = txt })
    setBal('#act-vault [data-a="vdeposit"] [data-bal="a"]', m ? 'Wallet: ' + amt(m.usdc) + ' mUSDC' : '')
    setBal('#act-vault [data-a="vcreate"] [data-bal="a"]', m ? 'Wallet: ' + amt(m.usdc) + ' mUSDC' : '')
    setBal('#act-vault [data-a="vredeem"] [data-bal="a"]', v && v.me ? 'You hold ' + amt(v.me.shares) + ' shares' : '')
    const setH0 = (el, h) => { if (el && el.__h !== h) { el.innerHTML = h; el.__h = h } }
    // New vault: the chosen terms, the hook's permissions, the review.
    if ($('vnew-review')) {
      const n = newVaultDefaults()
      document.querySelectorAll('#act-vault [data-vopt]').forEach((b) => { const [k, x] = b.dataset.vopt.split(':'); const cur0 = k === 'band' ? n.band : k === 'lock' ? String(n.lock) : k === 'al' ? (n.al ? '1' : '0') : String(n[k]); b.setAttribute('aria-pressed', String(cur0 === x && !(k === 'ps' && n.psc) && !(k === 'mr' && n.mrc) && !(k === 'band' && (n.bdc || n.bpc)))) })
      document.querySelectorAll('#act-vault [data-vfund]').forEach((b) => b.setAttribute('aria-pressed', String(!!n.mask[Number(b.dataset.vfund)])))
      const hk = state.vhook, addr = (n.hook || '').trim()
      setH0($('vnew-hook'), !addr ? '' : !/^0x[0-9a-fA-F]{40}$/.test(addr) ? '<p class="note bad">Not an address.</p>' : !hk || hk.addr !== addr ? '<p class="note">Reading the hook…</p>' : hk.err ? '<p class="note bad">' + esc(hk.err) + '</p>'
        : '<p class="note">The hook asks to be called:</p><div class="utags">' + hookList(hk.flags).map((x) => '<span class="pill' + (x.includes('told only') ? '' : ' hook') + '">' + x + '</span>').join('') + '</div>')
      const c = newCfg(), bad = newCfgProblem(c)
      setH0($('vnew-review'), kvRows(termsRows(c, c.lock)) + (bad ? '<p class="note bad">' + esc(bad) + '</p>' : ''))
    }
    if (v && $('vme')) {
      const me = v.me && v.me.shares > 0n ? v.me : null, left = me ? Math.max(0, me.unlock - now()) : 0
      setH0($('vme'), '<div class="uyou"><span class="ulbl">Your deposit</span><b class="num">' + (me ? '$' + cmp(num(me.worth)) : '$0') + '</b>' +
        (me ? '<small class="' + (me.worth >= me.paid ? 'up' : 'dn') + '">' + pcs(num(me.paid) ? num(me.worth) / num(me.paid) - 1 : null) + ' on $' + cmp(num(me.paid)) + ' paid in · ' + amt(me.shares) + ' shares · ' + (v.closed || left <= 0 ? 'withdrawable now' : 'locked ' + dur(Math.ceil(left))) + '</small>'
          : '<small>' + (!state.account ? 'Connect a wallet.' : cfgOf(v).al && !isLeader() && v.me && v.me.allowed === false ? 'This vault takes deposits only from addresses its leader allows.' : 'No shares in this vault yet.') + '</small>') + '</div>')
    }
    if (!v) return
    const fr = vFree(v, state.selected), tokHeld = fr.tok
    setBal('#act-vault [data-a="vbuy"] [data-bal="a"]', 'Vault: ' + amt(fr.cash) + ' mUSDC')
    setBal('#act-vault [data-a="vsell"] [data-bal="a"]', 'Vault: ' + amt(tokHeld) + ' ' + d.symbol)
    setBal('#act-vault [data-a="vaddlp"] [data-bal="u"]', 'Vault: ' + amt(fr.cash) + ' mUSDC')
    setBal('#act-vault [data-a="vaddlp"] [data-bal="t"]', 'Vault: ' + amt(tokHeld) + ' ' + d.symbol)
    const rd = (row, k) => { const el = row && row.querySelector('[data-k="' + k + '"]'); const x = el ? Number(el.value.replace(',', '.')) : NaN; return isFinite(x) && x > 0 ? x : null }
    document.querySelectorAll('#act-vault [data-vslip]').forEach((b) => b.setAttribute('aria-pressed', String(Number(b.dataset.vslip) === state.vslip)))
    const setH = (el, h) => { if (el && el.__h !== h) { el.innerHTML = h; el.__h = h } }
    const mid = num(d.marketPrice), rate = (metaOf(state.selected) || { fee: 3000 }).fee / 1e6
    for (const [id, out, buying] of [['vbuy', 'vsw-buy', true], ['vsell', 'vsw-sell', false]]) {
      const row = document.querySelector('#act-vault [data-a="' + id + '"]'), el = $(out)
      if (!row || !el) continue
      const a = rd(row, 'a'), p = rd(row, 'p'), amount = a ? E.parseUnits(a.toFixed(6), D) : 0n
      const have = buying ? fr.cash : fr.tok
      if (a && amount > have) { el.textContent = '–'; setH($(buying ? 'vsw-q-buy' : 'vsw-q-sell'), '<p class="note bad">The vault holds only ' + amt(have) + ' ' + esc(buying ? 'mUSDC' : d.symbol) + ' outside its positions.</p>'); continue }
      const q = a ? vaultSim(buying, amount, p ? E.parseUnits(p.toFixed(6), D) : 0n) : null
      const txt = !a ? '0' : q === undefined ? '…' : !q || q.err || q.out <= 0n ? '–' : amt(q.out)
      if (el.textContent !== txt) el.textContent = txt
      let h = ''
      if (q && q.err) h = '<p class="note bad">' + esc(/beyond limit/.test(q.err) ? 'Too large: this trade would take the price past ' + (p ? 'your limit' : 'the vault\'s band') + '. Uniswap\'s router has no price limit, so the vault would undo the whole trade. Try a smaller amount.' : q.err) + '</p>'
      else if (q && q.out > 0n) {
        const used = num(q.used), got = num(q.out), avg = buying ? used / got : got / used, impact = buying ? mid / avg - 1 : avg / mid - 1
        const inSym = buying ? 'mUSDC' : d.symbol, outSym = buying ? d.symbol : 'mUSDC'
        h = '<div><span>Rate</span><b>1 ' + esc(d.symbol) + ' = ' + avg.toFixed(4) + ' mUSDC</b></div>' +
          '<div><span>Price impact</span><b class="' + (impact < -0.03 ? 'dn' : '') + '">' + (impact * 100).toFixed(2) + '%</b></div>' +
          '<div><span>Fee (' + (rate * 100).toFixed(2) + '%)</span><b>' + (used * rate).toFixed(2) + ' ' + esc(inSym) + '</b></div>' +
          '<div><span>Min. received (' + state.vslip + '%)</span><b>' + (got * (1 - state.vslip / 100)).toFixed(2) + ' ' + esc(outSym) + '</b></div>' +
          (q.used < amount ? '<div class="w"><span>Fills</span><b>' + amt(q.used) + ' of ' + amt(amount) + ' ' + esc(inSym) + ': stops at ' + (p ? 'your stop' : buying ? 'NAV +' + bp(cfgOf(v).prem) : 'NAV −' + bp(cfgOf(v).disc)) + ', the rest stays in the vault</b></div>' : '')
      }
      setH($(buying ? 'vsw-q-buy' : 'vsw-q-sell'), h)
    }
    const row = document.querySelector('#act-vault [data-a="vaddlp"]')
    if (!row) return
    const p = lpPrice(), nav = num(d.navPerToken), full = !!state.vfull, mm = lpMeta(), bd = bandOf(v)
    const lo = full ? 0 : rd(row, 'lo'), hi = full ? Infinity : rd(row, 'hi')
    const sn0 = !full && lo && hi ? snapRange(state.selected, lo, hi, mm) : null
    const rel = (x, isLo) => { if (full) return isLo ? 'minUsableTick' : 'maxUsableTick'; if (!x || !p) return ''; const t = sn0 && mm ? (isLo === mm.tokenIs0 ? sn0.t0 : sn0.t1) : null; return pcs(x / p - 1) + ' vs pool' + (t !== null ? ' · tick ' + t : '') }
    const elo = $('vlp-lo'), ehi = $('vlp-hi'); if (elo) elo.textContent = rel(lo, true); if (ehi) ehi.textContent = rel(hi, false)
    const now0 = $('vlp-now'); const nowTxt = (lpSpec() ? lpTier() + ' pool price ' : 'Pool price ') + (p ? p.toFixed(4) : '–') + ' · NAV ' + nav.toFixed(4) + ' (reference)' + (bd.free ? '' : ' · this vault\'s band ' + (bd.freeLo ? '0' : (nav * bd.lo).toFixed(4)) + ' to ' + (bd.freeHi ? '∞' : (nav * bd.hi).toFixed(4)))
    if (now0 && now0.textContent !== nowTxt) now0.textContent = nowTxt
    // Uniswap's rule for one-sided ranges: above the price only tokens go in, below it only mUSDC.
    // One-sided or not is decided by the range the pool will really hold (rounded to ticks), not the prices typed.
    const above = !full && lo && p && (sn0 ? sn0.lo : lo) >= p, below = !full && hi && p && (sn0 ? sn0.hi : hi) <= p
    const iu = row.querySelector('[data-k="u"]'), it = row.querySelector('[data-k="t"]')
    if (iu) { iu.disabled = !!above; iu.closest('.uin').classList.toggle('off', !!above); if (above && iu.value) iu.value = '' }
    if (it) { it.disabled = !!below; it.closest('.uin').classList.toggle('off', !!below); if (below && it.value) it.value = '' }
    drawRangeChart(d, lo, hi)
    // What goes in, as Uniswap shows it before minting: both amounts, their split by value, the price range in ticks.
    const u = rd(row, 'u') || 0, t = rd(row, 't') || 0, vu = u, vt = t * p, tot = vu + vt
    let qh = ''
    if ((full || (lo && hi && hi > lo)) && tot > 0) {
      qh = '<div><span>Pool</span><b>' + esc(d.symbol) + ' / mUSDC · ' + lpTier() + (mm ? ' · spacing ' + mm.spacing : '') + (lpSpec() ? '' : ' · the fund\'s pool') + '</b></div>' +
        '<div><span>Deposit split</span><b>' + ((vu / tot) * 100).toFixed(0) + '% mUSDC · ' + ((vt / tot) * 100).toFixed(0) + '% ' + esc(d.symbol) + '</b></div>' +
        '<div><span>Value</span><b>$' + cmp(tot) + '</b></div>' +
        (full ? '<div><span>Range</span><b>Full range: 0 – ∞ (ticks minUsable … maxUsable)</b></div>' : sn0 ? '<div><span>Ticks (spacing ' + mm.spacing + ')</span><b>' + sn0.t0 + ' to ' + sn0.t1 + '</b></div><div><span>Range after rounding</span><b>' + sn0.lo.toFixed(4) + ' – ' + sn0.hi.toFixed(4) + '</b></div>' : '') +
        '<div><span>Positions</span><b>' + v.ranges.length + ' of ' + cfgOf(v).mr + ' used</b></div>' +
        (u > num(fr.cash) + 1e-6 || t > num(fr.tok) + 1e-6 ? '<div class="w"><span>Balance</span><b>The vault holds only ' + amt(fr.cash) + ' mUSDC and ' + amt(fr.tok) + ' ' + esc(d.symbol) + ' outside its positions</b></div>' : '')
    }
    const qe = $('vlp-q'); if (qe && qe.__h !== qh) { qe.innerHTML = qh; qe.__h = qh }
  }
  // Liquidity by price in the pool, as Uniswap draws it: every listed position adds its liquidity over its range.
  function drawRangeChart(d, lo, hi) {
    const box = $('vlp-chart'); if (!box) return
    // Bars: liquidity of the chosen pool (the fund's pool: every listed position; another tier: the vaults' positions there).
    const q = lpSpec(), p = lpPrice(), nav = num(d.navPerToken)
    const pos = !q ? d.positions || [] : [].concat(...state.vaults.map((w) => w.ranges.filter((r) => r.fund === state.selected && r.other && r.pfee === q.fee && r.pspacing === q.sp)))
    const fin = (x) => isFinite(x) && x > 0
    const a = Math.min(nav * 0.4, (p || nav) * 0.6, fin(lo) ? lo : Infinity), b = Math.max(nav * 1.6, (p || nav) * 1.5, fin(hi) ? hi : 0)
    const N = 60, W = 300, H = 110, bw = W / N, sc = (y) => ((y - a) / (b - a)) * W
    const liq = Array(N).fill(0)
    for (const x of pos) { const L = Number(x.liq) / 1e12, l = num(x.low), h = Math.min(num(x.high), 1e30); for (let i = 0; i < N; i++) { const c = a + ((i + 0.5) * (b - a)) / N; if (c >= l && c <= h) liq[i] += L } }
    const mx = Math.max(...liq, 1e-12)
    const key = [a, b, p, lo, hi, liq.join(',')].join('|')
    if (box.__k === key) return
    box.__k = key
    let s = '<svg viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="none">'
    const bd = bandOf(curV())
    if (!bd.free) { const x0 = Math.max(0, sc(nav * bd.lo)), x1 = Math.min(W, bd.freeHi ? W : sc(nav * bd.hi)); s += '<rect class="allow" x="' + x0 + '" y="0" width="' + Math.max(0, x1 - x0) + '" height="' + H + '"/>' }
    liq.forEach((y, i) => { if (y > 0) { const c = a + ((i + 0.5) * (b - a)) / N, inSel = lo && hi && c >= lo && c <= hi; s += '<rect class="' + (inSel ? 'bar sel' : 'bar') + '" x="' + (i * bw + 0.5) + '" y="' + (H - (y / mx) * (H - 6)) + '" width="' + (bw - 1) + '" height="' + ((y / mx) * (H - 6)) + '"/>' } })
    if ((lo || lo === 0) && hi && hi > lo) { const x0 = Math.max(0, sc(lo)), x1 = Math.min(W, sc(Math.min(hi, b * 10))); s += '<rect class="rng" x="' + x0 + '" y="0" width="' + Math.max(1, x1 - x0) + '" height="' + H + '"/>' + (sc(lo) >= 0 ? '<line class="rb" x1="' + x0 + '" x2="' + x0 + '" y1="0" y2="' + H + '"/>' : '') + (isFinite(hi) && sc(hi) <= W ? '<line class="rb" x1="' + x1 + '" x2="' + x1 + '" y1="0" y2="' + H + '"/>' : '') }
    if (p) s += '<line class="now" x1="' + sc(p) + '" x2="' + sc(p) + '" y1="0" y2="' + H + '"/>'
    s += '<line class="nav" x1="' + sc(nav) + '" x2="' + sc(nav) + '" y1="0" y2="' + H + '"/>'
    s += '</svg><div class="uaxis"><span>' + a.toFixed(2) + '</span><span>' + ((a + b) / 2).toFixed(2) + '</span><span>' + b.toFixed(2) + '</span></div>'
    box.innerHTML = s + '<div class="ukey"><span><b class="now"></b>pool price</span><span><b class="nav"></b>NAV</span>' + (bd.free ? '' : '<span><b class="allow"></b>this vault\'s band</span>') + '<span><b class="sel"></b>your range' + (lo === 0 && !isFinite(hi) ? ' (full: 0 – ∞)' : '') + '</span></div>' + (q && !pos.length ? '<p class="note">No vault liquidity in this ' + lpTier() + ' pool yet.</p>' : '')
  }
  // Presets and steppers of the New position card, as on Uniswap: centred on the pool price, kept inside what the vault may do.
  function vRange(kind) {
    const d = state.detail; let row = document.querySelector('#act-vault [data-a="vaddlp"]')
    if (!d || !row) return
    const p = lpPrice(), nav = num(d.navPerToken), bd = bandOf(curV()), fl = nav * bd.lo, cap = nav * bd.hi
    const W = { narrow: [0.98, 1.02], common: [0.95, 1.05], wide: [0.8, 1.05] }
    state.vpre = kind
    if (kind === 'full') {
      if (!bd.free) { log('This vault has a price band (' + bandTxt(curV()) + '): a full-range position would reach past it, so the contract refuses it.', true); return }
      state.vfull = true; buildVaultForms(); pairAmounts(document.querySelector('#act-vault [data-a="vaddlp"]'), 'u'); updateActions(); return
    }
    if (state.vfull) { state.vfull = false; buildVaultForms() }
    row = document.querySelector('#act-vault [data-a="vaddlp"]')
    let lo, hi
    if (kind === 'max') { lo = bd.freeLo ? p * 0.5 : fl; hi = bd.freeHi ? p * 2 : cap } else { lo = p * W[kind][0]; hi = p * W[kind][1] }
    lo = Math.max(fl, lo); hi = Math.min(cap, hi)
    if (hi <= lo) { lo = Math.max(fl, Math.min(lo, cap * 0.98)); hi = cap }
    const f = fitBand(lo, hi)
    row.querySelector('[data-k="lo"]').value = f[0].toFixed(6); row.querySelector('[data-k="hi"]').value = f[1].toFixed(6)
    pairAmounts(row, 'u')
    updateActions()
  }
  // The pool rounds a range outward to its tick spacing (0.6%), the vault checks the band on the prices entered. A preset
  // picks prices whose rounded range stays inside the vault's band, so what is shown is what the pool will hold.
  function fitBand(lo, hi) {
    const d = state.detail, m = lpMeta(), nav = num(d.navPerToken), bd = bandOf(curV()), fl = nav * bd.lo, cap = nav * bd.hi
    const r6 = (x, up) => (up ? Math.ceil(x * 1e6) : Math.floor(x * 1e6)) / 1e6
    lo = r6(Math.max(lo, fl), true); hi = r6(Math.min(hi, cap), false)
    if (!m) return [lo, hi]
    const step = Math.pow(1.0001, m.spacing)
    for (let k = 0; k < 8; k++) {
      const sn = snapRange(state.selected, lo, hi, m); if (!sn) break
      let moved = false
      if (sn.hi > cap * (1 + 1e-9)) { hi = r6(hi / step, false); moved = true }
      if (sn.lo < fl * (1 - 1e-9)) { lo = r6(lo * step, true); moved = true }
      if (!moved || hi <= lo) break
    }
    return [lo, hi]
  }
  // A hook proposed for a new vault: what getHookPermissions() answers, read as the address is typed.
  function hookCheck(addr) {
    if (!/^0x[0-9a-fA-F]{40}$/.test(addr)) { state.vhook = null; return }
    state.vhook = { addr }
    read((p) => new E.Contract(addr, ABI.hook, p).getHookPermissions()).then((f) => {
      const x = Number(f); state.vhook = x > 0 && x < 1024 ? { addr, flags: x } : { addr, err: 'getHookPermissions() asks for no valid calls (' + x + ').' }; newVaultDefaults().hookFlags = x; updateActions()
    }, () => { state.vhook = { addr, err: 'No vault hook at this address: it does not answer getHookPermissions().' }; updateActions() })
  }
  // Deposit / Withdraw / Manage open over the vault's page, as Uniswap's Add and Remove liquidity do.
  function setPanel(on) {
    const sec = document.querySelector('[data-view="vaults"]')
    if (!sec || (sec.dataset.vpanel === '1') === on) return
    sec.dataset.vpanel = on ? '1' : '0'
    if (on) setTimeout(() => { const el = document.querySelector('#act-vault [data-vm]:not([hidden]) input'); if (el) el.focus() }, 50)
  }
  // Max, as on Uniswap's inputs: everything the vault holds of that asset.
  function vMax(which) {
    const v = curV(), sel = { buy: ['vbuy', 'a'], sell: ['vsell', 'a'], lpu: ['vaddlp', 'u'], lpt: ['vaddlp', 't'] }[which]
    if (!v || !sel) return
    const fr = vFree(v, state.selected), x = which === 'buy' || which === 'lpu' ? fr.cash : fr.tok
    const row = document.querySelector('#act-vault [data-a="' + sel[0] + '"]'), el = row && row.querySelector('[data-k="' + sel[1] + '"]')
    if (!el || el.disabled) return
    el.value = E.formatUnits(x, D)
    if (sel[0] === 'vaddlp') {
      // As on Uniswap: the other amount follows the range; if the vault lacks it, that side becomes the limit.
      pairAmounts(row, sel[1])
      const o = sel[1] === 'u' ? 't' : 'u', oel = row.querySelector('[data-k="' + o + '"]'), have = o === 'u' ? fr.cash : fr.tok
      if (oel.value && !oel.disabled && Number(oel.value) > num(have)) { oel.value = E.formatUnits(have, D); pairAmounts(row, o) }
    }
    updateActions()
  }
  function vStep(k, dir) {
    const row = document.querySelector('#act-vault [data-a="vaddlp"]'), d = state.detail
    if (!row || !d) return
    if (state.vfull) return
    const el = row.querySelector('[data-k="' + k + '"]'), x = Number(el.value.replace(',', '.')) || lpPrice()
    el.value = (x * (1 + dir * TICK_STEP)).toFixed(4)
    pairAmounts(row, 'u')
    updateActions()
  }
  // In a range around the price, both amounts belong together (Uniswap fills in the other one): with the pool
  // price p and the range [a, b], one unit of liquidity holds sqrt(p) - sqrt(a) mUSDC and 1/sqrt(p) - 1/sqrt(b) tokens.
  function pairRange(row, a, b, from) {
    const d = state.detail; if (!d) return
    const g = (k) => { const x = Number((row.querySelector('[data-k="' + k + '"]').value || '').replace(',', '.')); return isFinite(x) ? x : 0 }
    const p = num(d.marketPrice), other = from === 'u' ? 't' : 'u', x = g(from), el = row.querySelector('[data-k="' + other + '"]')
    if (!(p > 0 && a < p && p < b) || !(x > 0)) { if (p > 0 && !(a < p && p < b)) el.value = ''; return }
    const uPerL = Math.sqrt(p) - Math.sqrt(a), tPerL = 1 / Math.sqrt(p) - 1 / Math.sqrt(b)
    el.value = (from === 'u' ? (x / uPerL) * tPerL : (x / tPerL) * uPerL).toFixed(2)
  }
  function pairAmounts(row, from) {
    const d = state.detail; if (!d) return
    const g = (k) => { const x = Number((row.querySelector('[data-k="' + k + '"]').value || '').replace(',', '.')); return isFinite(x) ? x : 0 }
    const full = !!state.vfull, p = lpPrice(), sn = full ? null : snapRange(state.selected, g('lo'), g('hi'), lpMeta()), a = full ? 0 : sn ? sn.lo : g('lo'), b = full ? Infinity : sn ? sn.hi : g('hi')
    if (!(p > 0 && (full || a > 0) && b > a && a < p && p < b)) return
    const uPerL = Math.sqrt(p) - Math.sqrt(a), tPerL = 1 / Math.sqrt(p) - 1 / Math.sqrt(b)
    const other = from === 'u' ? 't' : 'u', x = g(from)
    if (!(x > 0)) return
    const y = from === 'u' ? (x / uPerL) * tPerL : (x / tPerL) * uPerL
    row.querySelector('[data-k="' + other + '"]').value = y.toFixed(2)
  }

  // ---------- Strategy builder for vault leaders ----------
  // A strategy is a list of rules "trade this side when the pool is past NAV +/- x%, for this size".
  // A pool keeps no resting orders, so every check trades at once: planStrategy turns the rules, with the
  // vault's state, into immediate trades whose price is their limit (the pool stops there). The same
  // function exists in sdk/python/perma/strategy.py; test/strategy.test.js runs both on the same cases.
  // >>> strategy maths
  const S_ONE = 1000000n, S_PPM = 1000000n, S_MAX_RULES = 8
  const sPpm = (pct) => BigInt(Math.round(Number(pct) * 10000)) // 1% = 10,000 ppm
  function planStrategy(st, v) {
    const nav = v.nav, mid = v.mid, invested = (v.tokens * nav) / S_ONE, total = v.cash + invested
    const cap = (total * sPpm(st.maxInvestedPct)) / S_PPM
    let cashLeft = cap > invested ? cap - invested : 0n
    if (cashLeft > v.cash) cashLeft = v.cash
    let tokLeft = v.tokens
    const trades = []
    for (const r of (st.rules || []).slice(0, S_MAX_RULES)) {
      const buy = r.side === 'buy', w = sPpm(r.whenPct || 0)
      if (r.when === 'marketBelow' && !(mid * S_PPM < nav * (S_PPM + w))) continue
      if (r.when === 'marketAbove' && !(mid * S_PPM > nav * (S_PPM + w))) continue
      let px = (nav * (S_PPM + sPpm(r.offsetPct))) / S_PPM
      const hi = (nav * (v.hiB || 10500n)) / 10000n, lo = (nav * (v.loB || 4500n)) / 10000n // the vault stops its trades at its band (default NAV +5% / -55%)
      if (buy && px > hi) px = hi
      if (!buy && px < lo) px = lo
      if (px <= 0n) continue
      // the pool has to be on the right side of the limit, or nothing would fill
      if (buy && mid >= px) continue
      if (!buy && mid <= px) continue
      let amount
      if (buy) {
        amount = r.sizeMode === 'pctCash' ? (v.cash * sPpm(r.size)) / S_PPM : (BigInt(Math.round(Number(r.size) * 1e6)) * px) / S_ONE
        if (amount > cashLeft) amount = cashLeft
        if (amount < S_ONE) continue
        cashLeft -= amount
      } else {
        amount = r.sizeMode === 'pctPosition' ? (v.tokens * sPpm(r.size)) / S_PPM : BigInt(Math.round(Number(r.size) * 1e6))
        if (amount > tokLeft) amount = tokLeft
        if (amount < S_ONE) continue
        tokLeft -= amount
      }
      trades.push({ isBuy: buy, px, amount })
    }
    return { trades }
  }
  // <<< strategy maths

  const ST_TEMPLATES = {
    discount: { label: 'Discount buyer', hint: 'Buys a quarter of the cash when the pool is 3% below NAV and another quarter at 6% below; sells everything once the pool is within 0.5% of NAV.', maxInvestedPct: 80, intervalSec: 20, rules: [
      { side: 'buy', offsetPct: -3, sizeMode: 'pctCash', size: 25, when: 'always', whenPct: 0 },
      { side: 'buy', offsetPct: -6, sizeMode: 'pctCash', size: 25, when: 'always', whenPct: 0 },
      { side: 'sell', offsetPct: -0.5, sizeMode: 'pctPosition', size: 100, when: 'always', whenPct: 0 }] },
    anchor: { label: 'NAV anchor', hint: 'Pulls the pool toward NAV: buys 250 tokens while it is more than 1% below, sells 250 while it is more than 1% above. Each trade stops at NAV ±1%.', maxInvestedPct: 50, intervalSec: 10, rules: [
      { side: 'buy', offsetPct: -1, sizeMode: 'tokens', size: 250, when: 'always', whenPct: 0 },
      { side: 'sell', offsetPct: 1, sizeMode: 'tokens', size: 250, when: 'always', whenPct: 0 }] },
    grid: { label: 'Grid', hint: 'Three buy levels below NAV and three sell levels above, 0.5% apart: the further the pool moves, the more trades fire.', maxInvestedPct: 60, intervalSec: 20, rules: [
      { side: 'buy', offsetPct: -0.5, sizeMode: 'tokens', size: 200, when: 'always', whenPct: 0 }, { side: 'buy', offsetPct: -1, sizeMode: 'tokens', size: 200, when: 'always', whenPct: 0 },
      { side: 'buy', offsetPct: -1.5, sizeMode: 'tokens', size: 200, when: 'always', whenPct: 0 }, { side: 'sell', offsetPct: 0.5, sizeMode: 'tokens', size: 200, when: 'always', whenPct: 0 },
      { side: 'sell', offsetPct: 1, sizeMode: 'tokens', size: 200, when: 'always', whenPct: 0 }, { side: 'sell', offsetPct: 1.5, sizeMode: 'tokens', size: 200, when: 'always', whenPct: 0 }] },
    dip: { label: 'Dip only', hint: 'Buys only while the market is 5% or more below NAV; sells when it is back within 1%.', maxInvestedPct: 90, intervalSec: 20, rules: [
      { side: 'buy', offsetPct: -5, sizeMode: 'pctCash', size: 50, when: 'marketBelow', whenPct: -5 },
      { side: 'sell', offsetPct: -1, sizeMode: 'pctPosition', size: 100, when: 'marketAbove', whenPct: -1.5 }] },
    empty: { label: 'Empty', hint: 'Start from nothing.', maxInvestedPct: 50, intervalSec: 20, rules: [] }
  }
  const ST = { key: (v) => 'perma.st.' + CFG.chainId + '.' + v.addr.toLowerCase(), agentKey: (v) => 'perma.va.' + CFG.chainId + '.' + v.addr.toLowerCase(), cur: null, forVault: null, run: null, preview: '', io: '', agent: null, agentEth: null }
  const stClone = (t) => JSON.parse(JSON.stringify(t))
  function stLoad(v) {
    if (ST.forVault === v.addr) return
    ST.forVault = v.addr; ST.preview = ''; ST.io = ''; ST.agentEth = null
    let saved = null
    try { saved = JSON.parse(store.get(ST.key(v)) || 'null') } catch (e) { saved = null }
    ST.cur = saved || Object.assign({ name: 'Discount buyer', template: 'discount', fund: (state.funds[state.selected] || {}).symbol || 'pBUY' }, stClone(ST_TEMPLATES.discount))
    const pk = store.get(ST.agentKey(v))
    ST.agent = pk ? new E.Wallet(pk) : null
  }
  const stExport = () => JSON.stringify({ name: ST.cur.name, fund: ST.cur.fund, intervalSec: Number(ST.cur.intervalSec), maxInvestedPct: Number(ST.cur.maxInvestedPct),
    rules: ST.cur.rules.map((r) => ({ side: r.side, offsetPct: Number(r.offsetPct), sizeMode: r.sizeMode, size: Number(r.size), when: r.when, whenPct: Number(r.whenPct) })) }, null, 2)
  function stCheck(st) {
    const num = (x) => typeof x === 'number' && isFinite(x)
    if (!st || !Array.isArray(st.rules)) throw new Error('No rules found.')
    if (st.rules.length > S_MAX_RULES) throw new Error('At most 8 rules.')
    if (!state.funds.some((f) => f.symbol === st.fund)) throw new Error('Unknown fund ' + st.fund + '.')
    if (!(num(st.maxInvestedPct) && st.maxInvestedPct >= 0 && st.maxInvestedPct <= 100)) throw new Error('Max invested: 0 to 100%.')
    if (!(num(st.intervalSec) && st.intervalSec >= 5)) throw new Error('Interval: at least 5 seconds.')
    st.rules.forEach((r, i) => {
      if (r.side !== 'buy' && r.side !== 'sell') throw new Error('Rule ' + (i + 1) + ': side is buy or sell.')
      if (!(num(r.offsetPct) && r.offsetPct > -100 && r.offsetPct <= 100)) throw new Error('Rule ' + (i + 1) + ': price offset in % of NAV.')
      if (!['tokens', 'pctCash', 'pctPosition'].includes(r.sizeMode) || !(num(r.size) && r.size > 0)) throw new Error('Rule ' + (i + 1) + ': enter a size.')
      if (r.sizeMode === 'pctCash' && r.side !== 'buy') throw new Error('Rule ' + (i + 1) + ': "% of cash" sizes a buy.')
      if (r.sizeMode === 'pctPosition' && r.side !== 'sell') throw new Error('Rule ' + (i + 1) + ': "% of position" sizes a sell.')
      if (r.sizeMode !== 'tokens' && r.size > 100) throw new Error('Rule ' + (i + 1) + ': at most 100%.')
      if (!['always', 'marketBelow', 'marketAbove'].includes(r.when) || !num(r.whenPct)) throw new Error('Rule ' + (i + 1) + ': check the condition.')
    })
    return st
  }
  async function stState(v, st) {
    const idx = state.funds.findIndex((f) => f.symbol === st.fund), f = state.funds[idx]
    return read(async (p) => {
      const fund = new E.Contract(f.fund, ABI.fund, p), vc = new E.Contract(v.addr, ABI.vault, p)
      const [nav, mid, cash, tokens] = await Promise.all([fund.navPerToken(), fund.marketPrice(), vc.cashTotal(), vc.tokensTotal(idx)])
      const bd = bandOf(v)
      return { idx, f, nav, mid, cash, tokens, hiB: bd.hiB, loB: bd.loB }
    })
  }
  const stLine = (t, sym) => t.isBuy ? 'buy for up to ' + amt(t.amount) + ' mUSDC, stop at ' + num(t.px).toFixed(4) : 'sell up to ' + amt(t.amount) + ' ' + sym + ', stop at ' + num(t.px).toFixed(4)
  async function stPreview() {
    const v = curV(), st = stCheck(JSON.parse(stExport())), s = await stState(v, st), plan = planStrategy(st, s)
    const out = ['NAV ' + num(s.nav).toFixed(4) + ' · pool ' + num(s.mid).toFixed(4) + ' · vault: ' + amt(s.cash) + ' mUSDC, ' + amt(s.tokens) + ' ' + st.fund]
    for (const t of plan.trades) out.push('trade now: ' + stLine(t, st.fund))
    if (!plan.trades.length) out.push('Nothing to do right now: the pool has not reached any rule\'s price, or the cash and position limits leave nothing to trade.')
    return out.join('\n')
  }
  async function stAgentSend(label, make) {
    if (!state.provider) state.provider = makeProvider(state.rpcIndex)
    const a = ST.agent.connect(state.provider)
    const n = await read((p) => p.getTransactionCount(ST.agent.address, 'pending'))
    const nonce = ST.run && ST.run.nonce != null ? Math.max(n, ST.run.nonce) : n
    const tx = await make(a, Object.assign(feeOverrides(), { nonce }))
    if (ST.run) ST.run.nonce = nonce + 1
    const rc = await confirmFast(tx)
    log('  ' + label + ': block ' + rc.blockNumber)
  }
  async function stTick() {
    const run = ST.run
    if (!run || run.busy) return
    run.busy = true
    try {
      const v = state.vaults.find((x) => x.addr === run.vault)
      if (!v || v.closed) throw new Error('The vault is closed or gone.')
      const s = await stState(v, run.st), plan = planStrategy(run.st, s)
      run.ticks += 1
      if (plan.trades.length) log('Strategy "' + run.st.name + '" on ' + v.name + ': ' + plan.trades.length + ' trade(s) (NAV ' + num(s.nav).toFixed(4) + ', pool ' + num(s.mid).toFixed(4) + ')')
      for (const t of plan.trades) {
        await stAgentSend(stLine(t, run.st.fund), (a, o) => new E.Contract(v.addr, ABI.vault, a)[t.isBuy ? 'buy' : 'sell'](s.idx, t.amount, 0n, t.px, o))
        run.orders += 1
      }
      run.err = 0
      if (plan.trades.length) refresh(true)
    } catch (e) {
      run.err = (run.err || 0) + 1
      log('Strategy: ' + reason(e), true)
      if (run.err >= 3) { log('Strategy stopped after three failures in a row.', true); stStop() }
    } finally { run.busy = false; renderStrat() }
  }
  function stStop() { if (ST.run) { clearInterval(ST.run.timer); ST.run = null } renderStrat() }
  function renderStrat() {
    const el = $('vstrat'); if (!el) return
    const v = curV()
    if (!v || !isLeader() || v.closed || !state.funds.length) { el.innerHTML = ''; ST.forVault = null; return }
    stLoad(v)
    const st = ST.cur, running = ST.run && ST.run.vault === v.addr
    const opt = (val, label, cur) => '<option value="' + val + '"' + (val === cur ? ' selected' : '') + '>' + label + '</option>'
    const inp = (k, val, w) => '<input data-sk="' + k + '" value="' + esc(String(val)) + '" inputmode="decimal" autocomplete="off" style="width:' + (w || 64) + 'px"' + (running ? ' disabled' : '') + '>'
    const dis = running ? ' disabled' : ''
    let h = '<div class="card stcard"><h3>Strategy builder</h3><p class="lead">Describe when the vault should trade, as rules relative to NAV. A pool keeps no resting orders: at every check, each rule whose price the pool has reached trades at once, with that price as its limit. Preview shows the trades the rules give right now. ' +
      'Running it needs an agent key in this browser: it can only trade for this vault, and it runs only while this tab is open. The same rules run from the Python SDK (Export).</p>' +
      '<div class="strow"><label>Template <select data-sk="template"' + dis + '>' + Object.keys(ST_TEMPLATES).map((k) => opt(k, ST_TEMPLATES[k].label, st.template)).join('') + '</select></label>' +
      '<label>Name ' + '<input data-sk="name" value="' + esc(st.name) + '" style="width:150px"' + dis + '></label>' +
      '<label>Fund <select data-sk="fund"' + dis + '>' + state.funds.map((f) => opt(f.symbol, f.symbol, st.fund)).join('') + '</select></label>' +
      '<label>Max invested ' + inp('maxInvestedPct', st.maxInvestedPct, 48) + ' %</label>' +
      '<label>Check every ' + inp('intervalSec', st.intervalSec, 48) + ' s</label></div>' +
      '<p class="note">' + esc((ST_TEMPLATES[st.template] || {}).hint || '') + '</p>' +
      '<table class="tt sttab"><thead><tr><th class="l">#</th><th class="l">Side</th><th class="l">Price</th><th class="l">Size</th><th class="l">When</th><th></th></tr></thead><tbody>' +
      st.rules.map((r, i) => '<tr><td class="l">' + (i + 1) + '</td><td class="l"><select data-sk="r.' + i + '.side"' + dis + '>' + opt('buy', 'Buy', r.side) + opt('sell', 'Sell', r.side) + '</select></td>' +
        '<td class="l">NAV ' + inp('r.' + i + '.offsetPct', r.offsetPct, 56) + ' %</td>' +
        '<td class="l">' + inp('r.' + i + '.size', r.size, 70) + ' <select data-sk="r.' + i + '.sizeMode"' + dis + '>' + opt('tokens', 'tokens', r.sizeMode) + opt('pctCash', '% of cash', r.sizeMode) + opt('pctPosition', '% of position', r.sizeMode) + '</select></td>' +
        '<td class="l"><select data-sk="r.' + i + '.when"' + dis + '>' + opt('always', 'always', r.when) + opt('marketBelow', 'market below NAV', r.when) + opt('marketAbove', 'market above NAV', r.when) + '</select> ' + inp('r.' + i + '.whenPct', r.whenPct, 48) + ' %</td>' +
        '<td><button class="tlink" data-st="del" data-i="' + i + '"' + dis + '>remove</button></td></tr>').join('') +
      (st.rules.length ? '' : '<tr><td class="l" colspan="6">No rules yet.</td></tr>') + '</tbody></table>' +
      '<div class="stbtns"><button class="btn ghost sm" data-st="add"' + (running || st.rules.length >= S_MAX_RULES ? ' disabled' : '') + '>Add rule</button>' +
      '<button class="btn sm" data-st="preview">Preview</button><button class="btn ghost sm" data-st="save"' + dis + '>Save</button>' +
      '<button class="btn ghost sm" data-st="export">Export</button><button class="btn ghost sm" data-st="import"' + dis + '>Import</button></div>'
    if (ST.preview) h += '<pre class="stpre" id="st-preview">' + esc(ST.preview) + '</pre>'
    if (ST.io !== '') h += '<textarea class="stio" id="st-io" spellcheck="false">' + esc(ST.io) + '</textarea><p class="note">Export: save this as strategy.json and run <code>python3 examples/run_strategy.py strategy.json</code> from sdk/python. Import: paste rules here, then press Import again.</p>'
    h += '<div class="stagent"><b>Agent</b> '
    if (!ST.agent) h += 'none in this browser. <button class="btn ghost sm" data-st="agent"' + ((state.mm || {}).signer ? '' : ' disabled') + '>Create agent key</button><span class="note"> Two MetaMask confirmations: name the key as agent of this vault, send it ' + esc(CFG.tkGas || '0.002') + ' ETH for gas.</span>'
    else h += link(ST.agent.address) + ' · gas ' + (ST.agentEth === null ? '–' : Number(E.formatEther(ST.agentEth)).toFixed(5) + ' ETH') + ' ' +
      (running ? '<span class="pill live">running</span> ' + ST.run.ticks + ' checks, ' + ST.run.orders + ' trade(s) <button class="btn sm" data-st="stop">Stop</button>'
        : '<button class="btn sm" data-st="start">Start</button> <button class="btn ghost sm" data-st="unagent"' + ((state.mm || {}).signer ? '' : ' disabled') + '>Remove agent</button>')
    h += '</div><p class="note">The rules are not stored on-chain and nothing forces the leader to follow them. Stopping leaves nothing open: every trade has already filled or come back.</p></div>'
    el.innerHTML = h
  }
  async function stAction(what, btn) {
    const v = curV(); if (!v) return
    const st = ST.cur
    try {
      if (what === 'add') { st.rules.push({ side: 'buy', offsetPct: -1, sizeMode: 'tokens', size: 100, when: 'always', whenPct: 0 }); st.template = 'empty' }
      else if (what === 'del') { st.rules.splice(Number(btn.dataset.i), 1) }
      else if (what === 'preview') { ST.preview = 'Reading the vault…'; renderStrat(); ST.preview = await stPreview() }
      else if (what === 'save') { stCheck(JSON.parse(stExport())); store.set(ST.key(v), JSON.stringify(Object.assign(JSON.parse(stExport()), { template: st.template }))); log('Strategy "' + st.name + '" saved in this browser.') }
      else if (what === 'export') { ST.io = stExport() }
      else if (what === 'import') {
        const box = $('st-io')
        if (!box || !box.value.trim()) { ST.io = ' ' } else {
          const inSt = stCheck(JSON.parse(box.value))
          ST.cur = Object.assign({ name: inSt.name || 'Imported', template: 'empty' }, inSt); ST.io = ''; ST.preview = ''
          log('Strategy imported: ' + ST.cur.rules.length + ' rule(s).')
        }
      } else if (what === 'agent') {
        const mm = state.mm || {}
        if (!mm.signer) throw new Error('Connect MetaMask on ' + CFG.network + ' first.')
        const w = E.Wallet.createRandom(), vc = new E.Contract(v.addr, ABI.vault, mm.signer)
        await mmSend('Naming ' + short(w.address) + ' as agent of ' + v.name, (s) => vc.connect(s).setAgent(w.address, true, feeOverrides()))
        store.set(ST.agentKey(v), w.privateKey); ST.agent = new E.Wallet(w.privateKey)
        await mmSend('Sending the agent ' + (CFG.tkGas || '0.002') + ' ETH for gas', (s) => s.sendTransaction(Object.assign({ to: w.address, value: E.parseEther(CFG.tkGas || '0.002') }, feeOverrides())))
      } else if (what === 'unagent') {
        const mm = state.mm || {}, vc = new E.Contract(v.addr, ABI.vault, mm.signer)
        await mmSend('Ending the agent ' + short(ST.agent.address), (s) => vc.connect(s).setAgent(ST.agent.address, false, feeOverrides()))
        store.set(ST.agentKey(v), null); ST.agent = null
      } else if (what === 'start') {
        const run = stCheck(JSON.parse(stExport()))
        if (!run.rules.length) throw new Error('Add at least one rule.')
        const ok = await read((p) => new E.Contract(v.addr, ABI.vault, p).agents(ST.agent.address))
        if (!ok) throw new Error('This key is no longer an agent of the vault. Remove it and create a new one.')
        ST.run = { vault: v.addr, st: run, ticks: 0, orders: 0, busy: false, nonce: null, err: 0, timer: setInterval(stTick, run.intervalSec * 1000) }
        log('Strategy "' + run.name + '" started on ' + v.name + ': checks every ' + run.intervalSec + ' s while this tab is open.')
        stTick()
      } else if (what === 'stop') { log('Strategy stopped.'); stStop(); return }
      if (ST.agent) { try { ST.agentEth = await read((p) => p.getBalance(ST.agent.address)) } catch (e) { /* shown as – */ } }
    } catch (e) { log('Strategy builder: ' + reason(e), true); if (what === 'preview') ST.preview = '' }
    renderStrat()
  }
  function stInput(el) {
    const k = el.dataset.sk, st = ST.cur
    if (!st) return
    const numeric = (x) => { const n = Number(String(x).replace(',', '.')); return isFinite(n) ? n : 0 }
    if (k === 'template') { const t = ST_TEMPLATES[el.value]; Object.assign(st, stClone(t), { template: el.value, name: t.label }); ST.preview = ''; renderStrat(); return }
    if (k.startsWith('r.')) {
      const [, i, f] = k.split('.'), r = st.rules[Number(i)]
      r[f] = (f === 'side' || f === 'sizeMode' || f === 'when') ? el.value : numeric(el.value)
      if (f === 'side') { if (r.side === 'buy' && r.sizeMode === 'pctPosition') r.sizeMode = 'pctCash'; if (r.side === 'sell' && r.sizeMode === 'pctCash') r.sizeMode = 'pctPosition'; renderStrat() }
    } else st[k] = (k === 'name' || k === 'fund') ? el.value : numeric(el.value)
  }

  // ---------- Govern ----------
  // what waits for a decision in sub-fund i: a holder vote (known once its figures were read) or a GP key change
  function govStatus(i) {
    const x = state.funds[i] || {}, dd = i === state.selected ? state.detail : (state.fcache && state.fcache[i] && state.fcache[i].detail)
    if (dd && dd.issuanceVoteActive) return ['live', 'vote open']
    if (!/^0x0+$/.test(x.pendingGP || '0x0')) return ['live', 'key change']
    return ['', x.saleClosed ? 'trading · nothing open' : 'sale open']
  }
  // buttons on a decision card: each opens that action's form right under the card
  const HOLDER_ACTS = ['ivote', 'iexecute', 'iwithdraw', 'dveto', 'dvwithdraw']
  // the form of a decision's action opens inside that decision's card; every other form stays under What you can do
  function placeDec() {
    const id = state.govAct, host = $('act-govern'); if (!host) return
    const home = () => $('gforms') || host
    if (state.decForm && !state.decForm.isConnected) { state.decForm.hidden = true; home(state.decForm).appendChild(state.decForm) }
    const all = [...document.querySelectorAll('[data-gform]')]
    all.filter((n) => n.closest('#gov') && host.querySelector('[data-gform="' + n.dataset.gform + '"]')).forEach((n) => n.remove())
    document.querySelectorAll('#gov [data-gform]').forEach((n) => { if (n.dataset.gform !== id || !n.parentElement.matches('[data-decslot="' + id + '"]')) { n.hidden = true; home(n).appendChild(n) } })
    const slot = id && document.querySelector('#gov [data-decslot="' + id + '"]'), fm = id && document.querySelector('[data-gform="' + id + '"]')
    document.querySelectorAll('[data-decact]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.decact === id)))
    if (slot && fm) { if (fm.parentElement !== slot) slot.appendChild(fm); fm.hidden = false; state.decForm = fm } else state.decForm = null
    const row = host.querySelector('[data-gfrow]'); if (row) row.hidden = !id || HOLDER_ACTS.includes(id) || id === 'newfund'
  }
  document.addEventListener('click', (e) => { const b = e.target.closest && e.target.closest('[data-decact]'); if (!b) return
    const id = b.dataset.decact, t = document.querySelector('[data-gact="' + id + '"]')
    if (state.govAct === id && state.decForm) { state.govAct = ''; document.querySelectorAll('[data-gform]').forEach((x) => { x.hidden = true }); placeDec(); return }
    if (t) t.click(); else state.govAct = id
    placeDec() })
  function decActs(xs) { return '<div class="decacts">' + xs.map(([id, l, ic]) => '<button type="button" class="btn sm decact" data-decact="' + id + '"><span class="gi">' + gIcon(ic) + '</span>' + esc(l) + '</button>').join('') + '</div>' + xs.map(([id]) => '<div class="decslot" data-decslot="' + id + '"></div>').join('') }
  function renderGovern() {
    const d = state.detail, f = cur(), t = now()
    // choose the sub-fund to govern: votes, valuations and the buttons below follow the choice
    const pick = ''
    let h = pick + '<section class="sec"><div class="sechead"><h2>Open decisions</h2><small>' + esc(f ? f.name : '') + '</small></div>', n = 0
    if (d && d.issuanceVoteActive) {
      n++
      const share = d.eligibleSupply > 0n ? Number((d.issueYes * 10000n) / d.eligibleSupply) / 100 : 0
      const [vdesc, vfin] = d.addons && Number(d.issueKind) >= 2 ? parseDesc(splitName(d.addons.name)[1]) : ['', null]
      h += '<div class="card hi"><div class="sechead"><h3>' + esc(f.symbol || d.symbol) + ': ' + esc(voteWhat(d)) + '</h3><span class="pill live">vote #' + d.issueProposalId + '</span></div>' + (vdesc ? '<p class="gdesc">' + esc(vdesc) + '</p>' : '') + (vfin ? '<div class="gfin">' + finHtml(vfin, Number(d.issueKind) === 3 ? num(d.issueProposed) : 0) + '</div>' : '') +
        '<dl class="kv"><dt>Yes votes</dt><dd>' + amt(d.issueYes) + ' of ' + amt(d.eligibleSupply) + ' eligible (' + share.toFixed(1) + '%)</dd><dt>Closes in</dt><dd>' + dur(Math.max(0, Number(d.issueDeadline) - t)) + '</dd></dl>' +
        '<div class="meter"><i style="width:' + Math.min(100, share) + '%"></i><b style="left:50%"></b></div><p class="note">The marker is the threshold: more than 50% of eligible supply.</p>' +
        decActs([['ivote', 'Vote yes', 'vote'], ['iexecute', 'Approve the result', 'pass']]) + '</div>'
    }
    const ax = d && d.addons
    if (ax && ax.amount > 0n && ax.expiry >= t) {
      n++
      h += '<div class="card"><div class="sechead"><h3>' + esc(f.symbol || d.symbol) + ': add-on acquisition approved</h3><span class="pill live">to close</span></div><dl class="kv"><dt>Target</dt><dd>' + esc(splitName(ax.aName)[0] || '–') + '</dd>' + (parseDesc(splitName(ax.aName)[1])[0] ? '<dt>What it does</dt><dd>' + esc(parseDesc(splitName(ax.aName)[1])[0]) + '</dd>' : '') + '<dt>Price</dt><dd>' + amt(ax.amount) + ' mUSDC to ' + link(ax.seller) + '</dd><dt>Lapses in</dt><dd>' + dur(ax.expiry - t) + '</dd></dl>' + finHtml(parseDesc(splitName(ax.aName)[1])[1], num(ax.amount)) + '<p class="note">Holders approved it; the GP closes it or drops it below.</p></div>'
    }
    if (d && d.deployAmount > 0n) {
      n++
      const left = Number(d.deployReadyAt) - t
      h += '<div class="card' + (left > 0 ? ' hi' : '') + '"><div class="sechead"><h3>' + esc(f.symbol || d.symbol) + ': deployment queued</h3><span class="pill live">' + (left > 0 ? 'veto open ' + dur(left) : 'ready to send') + '</span></div><dl class="kv"><dt>Amount</dt><dd>' + amt(d.deployAmount) + ' mUSDC</dd><dt>To</dt><dd>' + link(d.deployTo) + '</dd></dl>' +
        (left > 0 ? '<p class="note">If more than a third of eligible supply locks tokens against it, it is dropped.</p>' + decActs([['dveto', 'Veto it', 'shield']]) : '') + '</div>'
    }
    const me = state.me
    if (me && (me.issueLocked > 0n || me.vetoLocked > 0n)) {
      n++
      h += '<div class="card"><div class="sechead"><h3>' + esc(f.symbol || d.symbol) + ': your locked tokens</h3></div><dl class="kv">' + (me.issueLocked > 0n ? '<dt>In the holder vote</dt><dd>' + amt(me.issueLocked) + '</dd>' : '') + (me.vetoLocked > 0n ? '<dt>In the veto</dt><dd>' + amt(me.vetoLocked) + '</dd>' : '') + '</dl>' +
        decActs([me.issueLocked > 0n && ['iwithdraw', 'Take vote tokens back', 'unlock'], me.vetoLocked > 0n && ['dvwithdraw', 'Take veto tokens back', 'unlock']].filter(Boolean)) + '</div>'
    }
    state.funds.forEach((x, i) => {
      if (i !== state.selected || /^0x0+$/.test(x.pendingGP || '0x0')) return
      n++
      h += '<div class="card"><div class="sechead"><h3>' + esc(x.symbol) + ': GP key change</h3><span class="pill live">pending</span></div><p class="note">' + link(x.gp) + ' proposed to move the GP role to ' + link(x.pendingGP) + '. It takes effect when that wallet accepts.</p></div>'
    })
    if (!n) h += '<p class="note">Nothing is waiting in ' + esc(f ? f.symbol : 'this fund') + '. A holder vote appears here when the GP asks for new tokens, a buyback, a module or an add-on acquisition, and a veto when the GP queues a deployment. You vote right on the decision.' +
      (state.funds.some((x, i) => i !== state.selected && govStatus(i)[0]) ? ' Another fund has something open: see the marked tab above.' : '') + '</p>'
    h += '</section>'
    PUT('gov').h = h
    placeDec()

    const sc = state.scan[state.selected]
    const marks = sc ? sc.events.filter((e) => e.name === 'InvestmentsMarked') : []
    const mods = ax ? ax.modules : [], acqs = ax ? ax.acqs : []
    let g = '<section class="sec"><div class="sechead"><h2>Add-ons</h2><small>approved by holders</small></div>' + (!ax ? '<p class="note">This fund runs on an earlier contract without modules or add-on acquisitions.</p>' :
      !mods.length && !acqs.length ? '<p class="note">No module and no add-on acquisition yet. The GP proposes them under What you can do; holders vote.</p>' :
      '<div class="list">' + mods.map((m) => '<div class="row"><span class="gi gaddon">' + gIcon('puzzle') + '</span><span class="grow"><span class="t">' + esc(m.name || 'Module') + '</span><br><span class="d">module · ' + link(m.addr) + '</span></span><span class="r"><span class="pill' + (m.on ? ' ok' : '') + '">' + (m.on ? 'active' : 'retired') + '</span></span></div>').join('') +
        acqs.map((a) => { const [lab, ds0] = splitName(a.name || 'Acquisition'), [ds, fin] = parseDesc(ds0), [nm, ...tg] = lab.split(' · '); return '<div class="row"><span class="gi gaddon">' + gIcon('build') + '</span><span class="grow"><span class="t">' + esc(nm) + tg.map((x) => ' <span class="pill">' + esc(x) + '</span>').join('') + '</span><br>' + (ds ? '<span class="d gdesc2">' + esc(ds) + '</span><br>' : '') + '<span class="d">acquisition · ' + clock(a.at, true) + ' · seller ' + link(a.seller) + '</span>' + (fin ? '<div class="gfin">' + finHtml(fin, num(a.amount)) + '</div>' : '') + '</span><span class="r num">' + amt(a.amount) + ' mUSDC</span></div>' }).join('') + '</div>') + '</section>' +
      '<section class="sec"><div class="sechead"><h2>Valuations</h2><small>' + esc(f.name) + '</small></div>' +
      (marks.length ? '<div class="list">' + marks.slice(-8).reverse().map((e) => '<div class="row"><span class="grow"><span class="t">' + esc(e.args[2] || 'Revaluation') + '</span><br><span class="d num">' + amt(e.args[0]) + ' → ' + amt(e.args[1]) +
        (e.args[0] > 0n ? ' (' + pcs(num(e.args[1]) / num(e.args[0]) - 1) + ')' : '') + '</span><br><span class="d">' + esc(sc.ts[e.block] !== undefined ? clock(sc.ts[e.block], true) : 'block ' + e.block) + ' · reported by the GP</span></span></div>').join('') + '</div>'
        : '<p class="note">The GP has not reported a valuation for this fund yet.</p>') +
      '<p class="dq">In this version a valuation takes effect at once and cannot be disputed, and holders cannot replace the GP. What protects holders is the code: liquidity the fund cannot take out, new tokens only after a vote and only while the pool is at or above NAV, buybacks only below NAV, and a holder vote on everything the GP proposes: new tokens, buybacks, modules and add-on acquisitions. A valuation moves no price: the pool trades where buyers and sellers meet.</p></section>' +
      '<section class="sec"><div class="sechead"><h2>Managers</h2><small>one GP per sub-fund</small></div><div class="list">' +
      state.funds.map((x, i) => '<div class="row' + (i === state.selected ? ' on' : '') + '" data-gfund="' + i + '" role="button" tabindex="0" title="Govern ' + esc(x.symbol) + '">' + badge(i) + '<span class="grow"><span class="t">' + esc(x.name) + '</span><br><span class="d">GP ' + link(x.gp) + '</span></span><span class="r"><span class="d">' +
        (!/^0x0+$/.test(x.pendingGP || '0x0') ? '<span class="pill live">key change</span>' : x.saleClosed ? 'trading' : 'sale open') + '</span></span></div>').join('') + '</div></section>'
    PUT('gov2').h = g
    PUT('gpHint').h = d ? (state.me && state.me.isGP ? '<span class="pill warn">you are the GP</span>' : 'GP is ' + link(d.gp)) : ''
  }

  // ---------- wallet ----------
  const feeOverrides = () => (CFG.fees ? {
    maxPriorityFeePerGas: E.parseUnits(CFG.fees.priorityGwei, 'gwei'), maxFeePerGas: E.parseUnits(CFG.fees.maxGwei, 'gwei')
  } : {})
  // What the wallet itself answered. ethers files a wallet error it does not recognise under
  // e.error ("could not coalesce error") and a rejection under e.info.error.
  const walletErr = (e) => (e && (e.error || (e.info && e.info.error))) || null
  const unauthorised = (e) => { const w = walletErr(e); return !!e && (e.code === 4100 || !!(w && w.code === 4100)) }
  const POOL_ERROR_TEXT = { Slippage: 'Slippage: the pool would pay out less than the minimum (the price moved).', NotInitialized: 'The pool is not open yet.',
    OnlyController: 'Only the fund can do this.', BadRange: 'The price range is not valid.',
    PriceLimitAlreadyExceeded: 'The pool is already past the limit price of this trade (yours, the vault\'s or the session\'s): nothing would fill.',
    PriceLimitOutOfBounds: 'The limit price is outside what the pool can reach.' }
  const reason = (e) => {
    const w = walletErr(e)
    if (unauthorised(e)) return 'MetaMask has not authorised this account on ' + CFG.network + '. Disconnect this site in MetaMask, connect again and retry.'
    const r = (e && ((e.revert && POOL_ERROR_TEXT[e.revert.name]) || e.reason || (e.revert && e.revert.args && e.revert.args[0]) || (e.code === 'UNKNOWN_ERROR' && w && w.message) || e.shortMessage || (w && w.message) || e.message)) || String(e)
    return String(r).replace(/^execution reverted:?\s*/i, '').slice(0, 220)
  }
  async function syncWallet() {
    const eth = window.ethereum
    state.signer = null; state.account = null; state.walletChainOk = false
    if (eth) {
      try {
        const accts = await eth.request({ method: 'eth_accounts' })
        const cid = parseInt(await eth.request({ method: 'eth_chainId' }), 16)
        state.walletChainOk = cid === CFG.chainId
        if (accts && accts[0]) {
          state.account = E.getAddress(accts[0])
          if (state.walletChainOk) state.signer = await new E.BrowserProvider(eth).getSigner(state.account)
        }
      } catch (e) { /* stay read-only */ }
    }
    state.mm = { account: state.account, signer: state.signer, chainOk: state.walletChainOk }
    await tkLoad()
    if (tkOn()) { state.account = state.tk.acct; state.signer = keySigner(); state.walletChainOk = true }
    state.me = null
    renderWallet(); buildActions(true)
    refresh(true)
  }
  async function connect() {
    try { await window.ethereum.request({ method: 'eth_requestAccounts' }) } catch (e) { log('Wallet: ' + reason(e), true) }
    syncWallet()
  }
  async function switchChain() {
    try {
      await window.ethereum.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: '0x' + CFG.chainId.toString(16) }] })
    } catch (e) {
      // 4902: the wallet does not know this network yet, so offer to add it.
      const unknown = e && (e.code === 4902 || (e.data && e.data.originalError && e.data.originalError.code === 4902))
      if (unknown && CFG.addChain) {
        try { await window.ethereum.request({ method: 'wallet_addEthereumChain', params: [Object.assign({ chainId: '0x' + CFG.chainId.toString(16) }, CFG.addChain)] }) } catch (e2) { log('Wallet: ' + reason(e2), true) }
      } else log('Wallet: ' + reason(e), true)
    }
    syncWallet()
  }
  // MetaMask 13.55+ (MetaMask/metamask-extension#47773): a network the site adds while it is
  // already connected is granted without accounts, so every send on it is refused with 4100
  // before any prompt appears. Reconnecting the site repairs the grant.
  async function reauthorise() {
    const eth = window.ethereum, want = (state.mm || {}).account
    log('MetaMask has not authorised this account on ' + CFG.network + ' – reconnect in your wallet…')
    try {
      try { await eth.request({ method: 'wallet_revokePermissions', params: [{ eth_accounts: {} }] }) } catch (e) { /* wallets without it: ask again anyway */ }
      const accts = await eth.request({ method: 'eth_requestAccounts' })
      if (!accts || !accts[0] || (want && E.getAddress(accts[0]) !== want)) throw new Error('A different account was connected: choose ' + (want ? short(want) : 'your account') + ' in MetaMask.')
      if (parseInt(await eth.request({ method: 'eth_chainId' }), 16) !== CFG.chainId) {
        await eth.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: '0x' + CFG.chainId.toString(16) }] })
      }
    } finally { await syncWallet() }
    if (!state.mm.signer) throw new Error('Connect MetaMask on ' + CFG.network + ' and retry.')
  }
  // Sends through MetaMask; on that refusal reconnects once and sends again.
  async function walletSend(send) {
    try { return await send((state.mm || {}).signer) } catch (e) {
      if (!unauthorised(e)) throw e
      await reauthorise()
      log('  reconnected, sending again – confirm in your wallet…')
      return await send(state.mm.signer)
    }
  }
  function renderWallet() {
    const chip = $('walletChip'), m = state.me
    const set = (role, text, disabled) => { chip.dataset.role = role; chip.disabled = !!disabled; chip.querySelector('span').textContent = text }
    if (tkOn()) set('key', '⚡ ' + short(state.tk.acct))
    else if (!window.ethereum) set('none', 'Read-only', true)
    else if (!state.account) set('connect', 'Connect wallet')
    else if (!state.walletChainOk) set('connect', 'Switch network')
    else set(m && m.isGP ? 'gp' : 'investor', short(state.account) + (m && m.isGP ? ' · GP' : ''))
  }

  // ---------- fast trading: trading account + trading key (like Hyperliquid's agent wallets) ----------
  // The investor's funds sit in a TradingAccount contract that only their wallet owns. A trading key created in this
  // browser may trade for it - only in this umbrella's pools and primary sales, until an expiry, up to a volume cap and
  // within price limits around NAV - and may send funds back to the owner, never anywhere else.
  // With a relay (CFG.relay) and a factory that accepts signatures it works like Hyperliquid:
  //   enable = one EIP-712 signature in MetaMask (EnableTrading): no gas; the relay creates the account if needed
  //   orders = EIP-712 messages signed by the key in the browser: no pop-up, no ETH on the key; the relay submits them
  //   revoke = one signature (RevokeKey) or a transaction from the wallet
  // Without a relay the key sends its own transactions and holds a little ETH for gas.
  // Key storage: "tab" keeps the key in sessionStorage only (gone when the tab closes); "device" keeps it in
  // localStorage encrypted (AES-GCM, key derived from a wallet signature: one free signature per new tab to unlock).
  // A plain private key is never written to localStorage; one left there by an older version is offered to be secured.
  const TK = 'perma.tk.' + CFG.chainId
  const store = {
    get: (k) => { try { return localStorage.getItem(k) } catch (e) { return null } },
    set: (k, val) => { try { if (val === null) localStorage.removeItem(k); else localStorage.setItem(k, val) } catch (e) { /* memory only */ } }
  }
  const tabStore = {
    get: (k) => { try { return sessionStorage.getItem(k) } catch (e) { return null } },
    set: (k, val) => { try { if (val === null) sessionStorage.removeItem(k); else sessionStorage.setItem(k, val) } catch (e) { /* memory only */ } }
  }
  state.tk = { wallet: null, on: false, eth: null, nonce: null, del: false, acct: null, owner: null, sess: null, mode: null,
    relay: null, facSig: null, enc: null, legacy: false, aes: null, keys: null, kscan: null, storeSel: null }
  try {
    const t = tabStore.get(TK), legacy = store.get(TK), enc = store.get(TK + '.enc')
    if (t) state.tk.wallet = new E.Wallet(t)
    else if (legacy) { state.tk.wallet = new E.Wallet(legacy); state.tk.legacy = true }
    if (enc) { try { state.tk.enc = JSON.parse(enc) } catch (e) { state.tk.enc = null } }
    state.tk.on = store.get(TK + '.on') === '1'; state.tk.acct = store.get(TK + '.acct'); state.tk.owner = store.get(TK + '.owner')
  } catch (e) { state.tk.wallet = null }
  const TK_LOW = E.parseEther(CFG.tkLow || '0.0002')
  const SESSION_ONLY = { swapbuy: 1, sell: 1, limitbuy: 1, limitsell: 1, buy: 1, faucet: 1, mint: 1 }      // routed through the trading account
  const SESSION_DIRECT = { poolfees: 1, fee: 1, close: 1, execute: 1 }          // need no funds: the key calls the fund itself
  const tkKeyAddr = () => (state.tk.wallet ? state.tk.wallet.address : state.tk.enc ? state.tk.enc.addr : null)
  const sessActive = () => !!(state.tk.sess && Number(state.tk.sess.expiry) > now())
  function tkOn() { return !!(state.tk.on && state.tk.wallet && state.tk.acct && sessActive()) }
  // Signed orders through the relay: the relay answers for our factory and chain, and the factory knows signatures.
  const sigMode = () => !!(state.tk.relay && state.tk.relay.ok && state.tk.facSig)
  function keySigner() { if (!state.provider) state.provider = makeProvider(state.rpcIndex); return state.tk.wallet.connect(state.provider) }
  // Nonce kept locally: public endpoints behind load balancers can lag one block behind.
  async function tkNonce() {
    const n = await read((p) => p.getTransactionCount(state.tk.wallet.address, 'pending'))
    return state.tk.nonce == null ? n : Math.max(n, state.tk.nonce)
  }

  // >>> EIP-712 messages (contracts/perma/TradingAccount.sol)
  const T712 = {
    ENABLE: { EnableTrading: [{ name: 'owner', type: 'address' }, { name: 'key', type: 'address' }, { name: 'expiry', type: 'uint64' }, { name: 'volumeCap', type: 'uint128' },
      { name: 'maxPremiumBps', type: 'uint16' }, { name: 'maxDiscountBps', type: 'uint16' }, { name: 'label', type: 'bytes32' }, { name: 'nonce', type: 'uint256' }, { name: 'deadline', type: 'uint64' }] },
    REVOKE: { RevokeKey: [{ name: 'owner', type: 'address' }, { name: 'key', type: 'address' }, { name: 'nonce', type: 'uint256' }, { name: 'deadline', type: 'uint64' }] },
    ORDER: { Order: [{ name: 'kind', type: 'uint8' }, { name: 'fundIndex', type: 'uint256' }, { name: 'amount', type: 'uint256' }, { name: 'minOut', type: 'uint256' },
      { name: 'limitPrice', type: 'uint256' }, { name: 'nonce', type: 'uint256' }, { name: 'deadline', type: 'uint64' }] }
  }
  const facDomain = () => ({ name: 'PERMA Trading', version: '1', chainId: CFG.chainId, verifyingContract: CFG.tradingAccounts })
  const acctDomain = () => ({ name: 'PERMA TradingAccount', version: '1', chainId: CFG.chainId, verifyingContract: state.tk.acct })
  const KIND = { buyInPool: 0, sellInPool: 1, buyPrimary: 2, withdraw: 3, end: 4 }
  // Unordered nonces (one per order), like Hyperliquid's: the time in ms plus a random tail.
  const orderNonce = () => BigInt(Date.now()) * 1000n + BigInt(Math.floor(Math.random() * 1000))
  // Labels are bytes32: cut to 31 bytes of UTF-8.
  const label32 = (s) => { let t = String(s || '').trim() || 'Trading key'; while (E.toUtf8Bytes(t).length > 31) t = t.slice(0, -1); return E.encodeBytes32String(t) }
  const jsonBig = (o) => JSON.stringify(o, (k, v) => (typeof v === 'bigint' ? v.toString() : v))
  // text/plain keeps the request "simple": the browser sends it at once, without a CORS preflight round trip first.
  async function relayPost(path, body) {
    let r, j
    try { r = await fetch(CFG.relay.replace(/\/+$/, '') + path, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: jsonBig(body) }) } catch (e) { throw new Error('The relay does not answer (' + CFG.relay + '). Use MetaMask meanwhile.') }
    try { j = await r.json() } catch (e) { j = {} }
    if (!r.ok) throw new Error((r.status === 422 ? 'Blocked by the contract: ' : 'Relay: ') + String(j.error || r.status).replace(/^refused by the contract: /, ''))
    return j
  }
  // The relay answers once a transaction is sent ({ wait: false }); the receipt is watched here, on our own endpoints.
  async function relayReceipt(hash, t0) {
    const step = CFG.relayReceiptMs || 100
    for (let i = 0; Date.now() - t0 < 60000; i++) {
      let rc = null
      try { rc = await read((p) => p.getTransactionReceipt(hash)) } catch (e) { rc = null }
      if (rc) { if (rc.status !== 1) throw new Error('The transaction was reverted on-chain (the market moved since it was checked).'); return rc }
      await new Promise((r) => setTimeout(r, step))
    }
    throw new Error('No receipt after 60 s for ' + short(hash) + ': check the Activity tool before trying again.')
  }
  async function tkRelay() {
    if (!CFG.relay || !CFG.tradingAccounts) { state.tk.relay = null; return null }
    if (state.tk.relay && Date.now() - state.tk.relay.at < 60000) return state.tk.relay
    try {
      const j = await (await fetch(CFG.relay.replace(/\/+$/, '') + '/health')).json()
      state.tk.relay = { ok: !!j.ok && String(j.factory).toLowerCase() === CFG.tradingAccounts.toLowerCase() && Number(j.chainId) === CFG.chainId, faucet: !!j.faucet, relayer: j.relayer, at: Date.now() }
    } catch (e) { state.tk.relay = { ok: false, at: Date.now() } }
    if (state.tk.facSig === null) {
      try { await read((p) => new E.Contract(CFG.tradingAccounts, ABI.accounts, p).nonces(E.ZeroAddress)); state.tk.facSig = true } catch (e) { state.tk.facSig = false }
    }
    return state.tk.relay
  }
  // A signed order: the key signs in the browser; the relay asks the contract first (eth_call) and refuses with its
  // reason (no gas spent), else sends it and answers at once; the receipt is watched here.
  async function tkOrder(label, kind, fundIndex, amount, minOut = 0n, limitPrice = 0n) {
    const o = { kind, fundIndex, amount, minOut, limitPrice, nonce: orderNonce(), deadline: BigInt(Math.floor(now() + 120)) }
    const sig = await state.tk.wallet.signTypedData(acctDomain(), T712.ORDER, o)
    log(label + ' – signed by the trading key, sent through the relay…')
    const t0 = Date.now(), j = await relayPost('/order', { account: state.tk.acct, order: o, sig, wait: false })
    const sent = Date.now() - t0
    const rc = j.block ? { blockNumber: j.block } : await relayReceipt(j.tx, t0)
    log('  confirmed in block ' + rc.blockNumber + ' after ' + ((Date.now() - t0) / 1000).toFixed(1) + ' s (sent after ' + (sent / 1000).toFixed(1) + ' s) · gas paid by the relay.')
    return Object.assign({ block: rc.blockNumber }, j)
  }
  // <<< EIP-712 messages

  // >>> key storage
  const UNLOCK_MSG = (owner) => 'PERMA fast trading\n\nUnlock the trading key stored encrypted in this browser.\nThis signature is free and sends nothing.\n\nWallet: ' + owner + '\nNetwork: ' + CFG.network + ' (' + CFG.chainId + ')'
  const storeMode = () => state.tk.storeSel || store.get(TK + '.store') || (sigMode() ? 'tab' : 'device')
  async function tkAes(owner) {
    if (state.tk.aes && state.tk.aes.owner === owner.toLowerCase()) return state.tk.aes.key
    const mm = state.mm || {}
    if (!mm.signer) throw new Error('Connect MetaMask: the stored key is locked with your wallet.')
    if (mm.account.toLowerCase() !== owner.toLowerCase()) throw new Error('The stored key is locked with ' + short(owner) + ': switch MetaMask to that account.')
    log('Key storage – sign the unlock message in your wallet (free, sends nothing)…')
    const sig = await mm.signer.signMessage(UNLOCK_MSG(E.getAddress(owner)))
    const key = await crypto.subtle.importKey('raw', E.getBytes(E.sha256(E.getBytes(sig))), 'AES-GCM', false, ['encrypt', 'decrypt'])
    state.tk.aes = { owner: owner.toLowerCase(), key }
    return key
  }
  // Keep `pk` for this tab, and with mode "device" also encrypted for later tabs.
  async function tkSaveKey(pk, mode, owner) {
    tabStore.set(TK, pk); store.set(TK, null)
    if (mode === 'device') {
      const key = await tkAes(owner), iv = crypto.getRandomValues(new Uint8Array(12))
      const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, E.getBytes(pk)))
      state.tk.enc = { v: 1, owner: E.getAddress(owner), addr: new E.Wallet(pk).address, iv: E.hexlify(iv), ct: E.hexlify(ct) }
      store.set(TK + '.enc', JSON.stringify(state.tk.enc))
    } else { state.tk.enc = null; store.set(TK + '.enc', null) }
    store.set(TK + '.store', mode); state.tk.legacy = false
  }
  async function tkUnlock() {
    const e = state.tk.enc
    if (!e) return
    const key = await tkAes(e.owner)
    let pk
    try { pk = E.hexlify(new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: E.getBytes(e.iv) }, key, E.getBytes(e.ct)))) } catch (x) {
      state.tk.aes = null
      throw new Error('Could not unlock: the wallet signed differently than when the key was stored (some wallets do). Start a new session instead.')
    }
    const w = new E.Wallet(pk)
    if (w.address !== e.addr) throw new Error('The stored key does not match. Start a new session instead.')
    tabStore.set(TK, pk); state.tk.wallet = w
    log('Trading key ' + short(w.address) + ' unlocked for this tab.')
  }
  function tkForget() {
    tabStore.set(TK, null); store.set(TK, null); store.set(TK + '.enc', null)
    state.tk.wallet = null; state.tk.enc = null; state.tk.legacy = false; state.tk.on = false; state.tk.eth = null; state.tk.nonce = null
    store.set(TK + '.on', '0')
  }
  const tkNames = () => { try { return JSON.parse(store.get(TK + '.names') || '{}') } catch (e) { return {} } }
  const tkName = (addr, name) => { const n = tkNames(); n[addr.toLowerCase()] = name; store.set(TK + '.names', JSON.stringify(n)) }
  const defaultKeyName = () => {
    const ua = navigator.userAgent || ''
    const br = /Edg\//.test(ua) ? 'Edge' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'Browser'
    const os = /iPhone|iPad/.test(ua) ? 'iOS' : /Android/.test(ua) ? 'Android' : /Mac OS X/.test(ua) ? 'macOS' : /Windows/.test(ua) ? 'Windows' : /Linux/.test(ua) ? 'Linux' : ''
    return br + (os ? ' · ' + os : '')
  }
  // <<< key storage

  async function tkLoad() {
    const mm = state.mm || {}
    await tkRelay()
    if (CFG.tradingAccounts && mm.account) {
      try {
        const a = await read((p) => new E.Contract(CFG.tradingAccounts, ABI.accounts, p).accountOf(mm.account))
        state.tk.acct = a === E.ZeroAddress ? null : a
        state.tk.owner = mm.account
        store.set(TK + '.acct', state.tk.acct); store.set(TK + '.owner', state.tk.acct ? mm.account : null)
      } catch (e) { /* keep what we had */ }
    }
    const k = tkKeyAddr()
    if (state.tk.acct && k) {
      try { state.tk.sess = await read((p) => new E.Contract(state.tk.acct, ABI.account, p).sessions(k)) } catch (e) { /* keep */ }
    } else state.tk.sess = null
    if (state.tk.acct) tkKeysLoad(false)
  }
  async function tkBalance() {
    if (state.tk.wallet) { try { state.tk.eth = await read((p) => p.getBalance(state.tk.wallet.address)) } catch (e) { /* keep */ } }
    const k = tkKeyAddr()
    if (state.tk.acct && k) { try { state.tk.sess = await read((p) => new E.Contract(state.tk.acct, ABI.account, p).sessions(k)) } catch (e) { /* keep */ } }
    // Session ran out while in use: fall back to MetaMask.
    if (state.tk.on && state.account && state.tk.acct && state.account === state.tk.acct && !tkOn()) { log('The session has ended: signing with MetaMask again.', true); await syncWallet() }
    renderTk()
  }

  // >>> API keys: every key ever approved for the account, from its events (and the factory's names)
  async function tkKeysLoad(force) {
    const acct = state.tk.acct
    if (!acct) { state.tk.keys = null; return }
    let sc = state.tk.kscan
    if (!sc || sc.acct !== acct) sc = state.tk.kscan = { acct, next: CFG.tkBlock || CFG.deployBlock, map: {}, at: 0 }
    if (sc.busy || (!force && Date.now() - sc.at < 30000)) return
    sc.busy = true
    try {
      const ai = new E.Interface(ABI.account), fi = new E.Interface(ABI.accounts)
      const tS = ai.getEvent('SessionStarted').topicHash, tE = ai.getEvent('SessionEnded').topicHash, tK = fi.getEvent('KeyApproved').topicHash
      const bn = await read((p) => p.getBlockNumber())
      const hit = (key, blk) => { const k = key.toLowerCase(), r = sc.map[k] || (sc.map[k] = { key: E.getAddress(key), first: blk, last: blk, label: '' }); r.last = Math.max(r.last, blk); return r }
      while (sc.next <= bn) {
        const from = sc.next, to = Math.min(from + CFG.logChunk - 1, bn)
        const [la, lf] = await Promise.all([
          read((p) => p.getLogs({ address: acct, fromBlock: from, toBlock: to, topics: [[tS, tE]] })),
          read((p) => p.getLogs({ address: CFG.tradingAccounts, fromBlock: from, toBlock: to, topics: [tK, null, E.zeroPadValue(acct, 32)] })).catch(() => [])])
        for (const l of la) { const x = ai.parseLog(l); if (x) hit(x.args.key, l.blockNumber) }
        for (const l of lf) { const x = fi.parseLog(l); if (x) { try { hit(x.args.key, l.blockNumber).label = E.decodeBytes32String(x.args.label) } catch (e) { /* not text */ } } }
        sc.next = to + 1
      }
      const mine = tkKeyAddr()
      if (mine && !sc.map[mine.toLowerCase()] && sessActive()) hit(mine, bn)
      const keys = Object.values(sc.map)
      const ss = await Promise.all(keys.map((k) => read((p) => new E.Contract(acct, ABI.account, p).sessions(k.key)).catch(() => null)))
      keys.forEach((k, i) => { k.s = ss[i] })
      state.tk.keys = keys.sort((a, b) => b.last - a.last)
      sc.at = Date.now()
    } catch (e) { /* keep what we had; next try in 30 s */ } finally { sc.busy = false }
    renderTkKeys()
  }
  function renderTkKeys() {
    const el = $('tk-keys')
    if (!el) return
    const keys = state.tk.keys, mine = (tkKeyAddr() || '').toLowerCase(), names = tkNames(), mm = state.mm || {}
    if (!state.tk.acct) { PUT('tk-keys').h = ''; return }
    let h = '<div class="tkkeys"><div class="tkkh"><b>API keys</b><small>every key approved for this account · names are saved with the approval</small><button class="tlink" data-tk="keys">reload</button></div>'
    if (!keys) h += '<p class="note">Reading the account\'s keys…</p>'
    else if (!keys.length) h += '<p class="note">No key approved yet.</p>'
    else {
      h += '<table class="tktab"><thead><tr><th>Name</th><th>Key</th><th>Status</th><th>Ends</th><th class="r">Volume used</th><th>Limits</th><th></th></tr></thead><tbody>'
      for (const k of keys) {
        const s = k.s, exp = s ? Number(s.expiry) : 0, live = exp > now()
        const st = !s ? '–' : live ? '<span class="tkst on">active</span>' : exp === 0 ? '<span class="tkst">ended</span>' : '<span class="tkst">expired</span>'
        const nm = k.label || names[k.key.toLowerCase()] || '–'
        h += '<tr' + (live ? '' : ' class="off"') + '><td>' + esc(nm) + (k.key.toLowerCase() === mine ? ' <span class="tkme">this browser</span>' : '') + '</td><td>' + link(k.key) + '</td><td>' + st + '</td>' +
          '<td>' + (live ? fmtLeft(exp - now()) : exp ? clock(exp) : '–') + '</td>' +
          '<td class="r num">' + (s && live ? amt(s.volumeUsed) + ' / ' + cmp(num(s.volumeCap)) : '–') + '</td>' +
          '<td>' + (s && live ? '≤ NAV +' + (Number(s.maxPremiumBps) / 100) + '% · ≥ NAV −' + (Number(s.maxDiscountBps) / 100) + '%' : '–') + '</td>' +
          '<td>' + (live ? '<button class="btn ghost sm" data-tkrevoke="' + k.key + '"' + (mm.signer ? '' : ' disabled title="Connect MetaMask"') + '>Revoke</button>' : '') + '</td></tr>'
      }
      h += '</tbody></table>'
    }
    h += '<p class="note">' + (sigMode() ? 'Revoke = one free signature in MetaMask (no gas), submitted by the relay.' : 'Revoke = one MetaMask transaction.') + ' A revoked key can no longer trade or withdraw, even if someone copied it. Revoke keys you no longer use.</p>'
    if (sigMode() && state.tk.relay && state.tk.relay.ok) h += tkBotHtml()
    PUT('tk-keys').h = h + '</div>'
  }
  // An API key for a bot: made here, shown once, never stored. The bot signs orders with it and posts them to the
  // relay (Python SDK or any HTTP client); it trades through this account within its limits and can only ever send
  // funds back to the owner.
  function tkBotHtml() {
    const b = state.tk.bot
    let h = '<div class="tkbot"><div class="tkkh"><b>API key for a bot</b><small>for the Python SDK or any HTTP client · trades through this account within its limits · the relay pays the gas</small></div>'
    if (b) {
      const py = 'from eth_account import Account\nfrom perma import Exchange, constants\n\nbot = Exchange(Account.from_key(API_KEY), constants.ARBITRUM_SEPOLIA,\n               account_address="' + b.account + '")\nprint(bot.market_buy_usdc("pBUY", 100))'
      h += '<div class="tkwarn"><b>Copy the key now.</b> It is shown once and not stored in this browser. Whoever has it can trade this account within the limits below until you revoke it, never withdraw to anyone but you.</div>' +
        '<div class="tkbotrow"><span>API key (private)</span><code>' + esc(b.key) + '</code><button class="btn ghost sm" data-tkcopy="key">Copy</button></div>' +
        '<div class="tkbotrow"><span>Account</span><code>' + esc(b.account) + '</code><button class="btn ghost sm" data-tkcopy="account">Copy</button></div>' +
        '<div class="tkbotrow"><span>Key address</span><code>' + esc(b.address) + '</code></div>' +
        '<div class="tkbotrow"><span>Limits</span><code>' + esc(b.limits) + '</code></div>' +
        '<div class="tkbotrow"><span>Python</span><pre>' + esc(py) + '</pre><button class="btn ghost sm" data-tkcopy="py">Copy</button></div>' +
        '<p class="note">HTTP: sign an EIP-712 <i>Order</i> with the key and POST it to <code>' + esc(CFG.relay) + '/exchange</code>; reads at <code>/info</code> (see relay/README.md).</p>' +
        '<button class="btn sm" data-tk="botdone">Done, I copied it</button>'
      state.tk.botCopy = { key: b.key, account: b.account, py: py.replace('API_KEY', '"' + b.key + '"') }
    } else {
      // the list re-renders every 30 s: keep what was typed
      const cur = (id, d) => esc(($(id) && $(id).value) || d), days = cur('tk-bdays', '7')
      h += '<div class="tkbotform">' +
        '<label class="tkf"><small>Name</small><span class="field"><input id="tk-bname" maxlength="31" autocomplete="off" value="' + cur('tk-bname', 'Bot') + '"></span></label>' +
        '<label class="tkf"><small>Valid for</small><span class="field"><select id="tk-bdays">' + [['1', '1 day'], ['7', '7 days'], ['30', '30 days']].map(([v, t]) => '<option value="' + v + '"' + (v === days ? ' selected' : '') + '>' + t + '</option>').join('') + '</select></span></label>' +
        '<label class="tkf"><small>Volume cap</small><span class="field"><input id="tk-bcap" inputmode="decimal" value="' + cur('tk-bcap', '100000') + '"><i>mUSDC</i></span></label>' +
        '<label class="tkf"><small>Buy at most</small><span class="field"><input id="tk-bprem" inputmode="decimal" value="' + cur('tk-bprem', '10') + '"><i>% above NAV</i></span></label>' +
        '<label class="tkf"><small>Sell at least</small><span class="field"><input id="tk-bdisc" inputmode="decimal" value="' + cur('tk-bdisc', '20') + '"><i>% below NAV</i></span></label>' +
        '</div><button class="btn sm" data-tk="botkey"' + ((state.mm || {}).signer ? '' : ' disabled title="Connect MetaMask"') + '>Create API key (one free signature)</button>'
    }
    return h + '</div>'
  }
  async function tkBotKey() {
    const mm = state.mm || {}
    if (!mm.signer) throw new Error('Connect MetaMask: the key is approved with your wallet.')
    const val = (id) => Number(String($(id).value).replace(',', '.'))
    const days = val('tk-bdays'), cap = val('tk-bcap'), prem = val('tk-bprem'), disc = val('tk-bdisc')
    if (!(days > 0 && days <= 30)) throw new Error('Valid for: 1 to 30 days.')
    if (!(cap > 0)) throw new Error('Enter a volume cap.')
    if (!(prem >= 0 && prem <= 50 && disc >= 0 && disc <= 50)) throw new Error('Price limits: 0 to 50%.')
    const name = String($('tk-bname').value || '').trim() || 'Bot'
    const key = E.Wallet.createRandom()
    const nonce = await read((p) => new E.Contract(CFG.tradingAccounts, ABI.accounts, p).nonces(mm.account))
    const g = { owner: mm.account, key: key.address, expiry: BigInt(Math.floor(now() + days * 86400)), volumeCap: E.parseUnits(String(cap), 6),
      maxPremiumBps: Math.round(prem * 100), maxDiscountBps: Math.round(disc * 100), label: label32(name), nonce, deadline: BigInt(Math.floor(now() + 900)) }
    log('API key "' + name + '" – sign the EnableTrading message in your wallet (free, no gas)…')
    const sig = await mm.signer.signTypedData(facDomain(), T712.ENABLE, g)
    const t0 = Date.now(), j = await relayPost('/enable', { grant: g, sig })
    log('  approved in block ' + j.block + ' after ' + ((Date.now() - t0) / 1000).toFixed(1) + ' s · copy the key now: it is shown once.')
    state.tk.bot = { key: key.privateKey, address: key.address, account: j.account, limits: days + ' days · ' + cap + ' mUSDC · buy ≤ NAV +' + prem + '% · sell ≥ NAV −' + disc + '%' }
  }
  async function tkRevoke(key) {
    const mm = state.mm || {}
    if (!mm.signer) throw new Error('Connect MetaMask: only your wallet can revoke a key.')
    if (sigMode()) {
      const nonce = await read((p) => new E.Contract(CFG.tradingAccounts, ABI.accounts, p).nonces(mm.account))
      const msg = { owner: mm.account, key, nonce, deadline: BigInt(Math.floor(now() + 900)) }
      log('Revoking key ' + short(key) + ' – sign the RevokeKey message in your wallet (free, no gas)…')
      const sig = await mm.signer.signTypedData(facDomain(), T712.REVOKE, msg)
      const t0 = Date.now(), j = await relayPost('/revoke', Object.assign({ sig }, msg))
      log('  revoked in block ' + j.block + ' after ' + ((Date.now() - t0) / 1000).toFixed(1) + ' s.')
    } else {
      await mmSend('Revoking key ' + short(key), (s) => new E.Contract(state.tk.acct, ABI.account, s).endSession(key, feeOverrides()))
    }
    if (key.toLowerCase() === (tkKeyAddr() || '').toLowerCase()) { if (!(state.tk.eth > 0n)) tkForget(); else { state.tk.on = false; store.set(TK + '.on', '0') } }
  }
  // <<< API keys

  function signLine() {
    if (!CFG.tradingAccounts) return ''
    if (tkOn()) return '<div class="qrow"><span>Signing</span><span>⚡ trading key' + (sigMode() ? ' · no gas' : '') + ' · <button class="tlink" data-tk="off">use MetaMask</button></span></div>'
    const ready = state.tk.wallet && state.tk.acct && sessActive()
    return '<div class="qrow"><span>Signing</span><span>MetaMask · <button class="tlink" data-tk="' + (ready ? 'on">use trading key' : 'goto">set up fast trading') + '</button></span></div>'
  }
  const fmtLeft = (s) => s <= 0 ? 'expired' : s < 3600 ? Math.ceil(s / 60) + ' min left' : s < 172800 ? Math.floor(s / 3600) + ' h ' + Math.floor((s % 3600) / 60) + ' min left' : Math.floor(s / 86400) + ' days left'
  function tkForm(btn, act) {
    const f = (id, label, val, unit, pre) => '<label class="tkf"><small>' + label + '</small><span class="field"><input id="' + id + '" inputmode="decimal" autocomplete="off" value="' + val + '"><span class="unit">' + unit + '</span></span>' +
      '<span class="tkpre">' + pre.map(([v, l]) => '<button type="button" data-tkp="' + id + '|' + v + '"' + (String(v) === String(val) ? ' class="on"' : '') + '>' + l + '</button>').join('') + '</span></label>'
    const sm = storeMode(), sig = sigMode()
    return '<div class="tkform">' + f('tk-h', 'Session length', '24', 'hours', [[1, '1h'], [8, '8h'], [24, '24h'], [168, '7d']]) + f('tk-cap', 'Volume cap', '1000000', 'mUSDC', [[10000, '10k'], [100000, '100k'], [1000000, '1M'], [5000000, '5M']]) +
      f('tk-prem', 'Buy at most', '10', '% above NAV', [[2, '2%'], [5, '5%'], [10, '10%'], [25, '25%']]) + f('tk-disc', 'Sell at least', '20', '% below NAV', [[5, '5%'], [10, '10%'], [20, '20%'], [50, '50%']]) +
      '<label class="tkf"><small>Key name</small><span class="field"><input id="tk-name" maxlength="31" autocomplete="off" value="' + esc(defaultKeyName()) + '"></span><span class="tkpre"><i>shown in API keys</i></span></label>' +
      '<label class="tkf"><small>Keep the key</small><span class="tkpre tkstore"><button type="button" data-tkst="tab"' + (sm === 'tab' ? ' class="on"' : '') + '>This tab only</button><button type="button" data-tkst="device"' + (sm === 'device' ? ' class="on"' : '') + '>This device, encrypted</button></span>' +
      '<span class="tkpre"><i>' + (sm === 'tab' ? 'forgotten when the tab closes' + (sig ? ': nothing is lost, a new key costs one free signature' : '') : 'locked with your wallet: one free signature per new tab') + '</i></span></label></div>' +
      '<button class="btn" data-tk="' + act + '"' + ((state.mm || {}).signer ? '' : ' disabled') + '>' + btn + '</button>' +
      '<p class="note">' + (sig ? 'One signature in MetaMask: free, no gas. The key holds no ETH; the relay pays the gas of every order and cannot change one.' + (sm === 'device' ? ' Encrypting the key for this device asks for one more free signature.' : '')
        : 'One MetaMask confirmation. It also sends ' + esc(CFG.tkGas || '0.002') + ' ETH to the trading key for gas.') + '</p>'
  }
  function renderTk() {
    const w = state.tk.wallet, mm = state.mm || {}, acct = state.tk.acct, s = state.tk.sess, sig = sigMode()
    const mode = !CFG.tradingAccounts ? 'none' : !acct ? (mm.account ? 'create' : 'connect') : sessActive() ? (w ? 'active' : 'locked') : 'start'
    const mkey = mode + !!mm.signer + sig + state.tk.legacy + storeMode()
    if (state.tk.mode !== mkey) {
      state.tk.mode = mkey
      let h = '<div class="card tkcard"><h3>Fast trading' + (sig ? ' <span class="tkbadge">gas-less</span>' : '') + '</h3>'
      if (mode === 'none') h += '<p class="lead">Fast trading needs the trading-account contract, which is not deployed on ' + esc(CFG.network) + ' yet.</p>'
      else if (mode === 'connect') h += '<p class="lead">Connect MetaMask: the trading account belongs to your wallet.</p>'
      else if (mode === 'create') h += '<p class="lead">Trade without a wallet pop-up for every order, like an agent wallet on Hyperliquid. Your funds sit in a trading account that only your wallet owns. ' +
        'A trading key in this browser signs the orders within the limits below and can send funds back to you, never anywhere else.</p>' + tkSteps() + tkForm(sig ? 'Enable trading (sign once)' : 'Create trading account and start session', 'create')
      else if (mode === 'start') h += '<p class="lead">No active key in this browser. Approve a new one: it may trade for your account within these limits.</p>' + tkSteps() + tkForm(sig ? 'Enable trading (sign once)' : 'Start session', 'start')
      else if (mode === 'locked') h += '<p class="lead">The trading key of this browser is stored encrypted and locked with your wallet. Unlock it for this tab with one free signature.</p><button class="btn" data-tk="unlock"' + (mm.signer ? '' : ' disabled') + '>Unlock trading key</button>'
      else h += '<p class="lead">' + (sig ? 'Orders are signed by the trading key in this browser and sent through the relay: no pop-ups, no gas.' : 'Orders are signed by the trading key: no pop-ups.') + ' It can only trade within the limits shown and send funds back to your wallet.</p>'
      if (state.tk.legacy && w) h += '<div class="tkwarn"><b>The trading key is stored unencrypted in this browser.</b> Anyone with access to this browser profile could copy it. ' +
        '<button class="btn ghost sm" data-tk="secure-device"' + (mm.signer ? '' : ' disabled') + '>Encrypt it (1 signature)</button><button class="btn ghost sm" data-tk="secure-tab">Keep it for this tab only</button></div>'
      h += '<div id="tk-status"></div><div class="tkbtns" id="tk-btns"></div>'
      if (mode === 'active' || mode === 'start' || mode === 'locked') h += '<div class="tkdep"><label class="tkf"><small>Deposit from your wallet</small><span class="field"><input id="tk-dep" inputmode="decimal" autocomplete="off" placeholder="0"><span class="unit">mUSDC</span></span></label><button class="btn ghost sm" data-tk="deposit">Deposit (MetaMask)</button></div>'
      if (acct) h += '<div id="tk-keys"></div>'
      h += '<p class="note">If this browser is lost or the key is stolen, the worst case is bad trades within these limits until the session ends or you revoke the key. The key can never withdraw to anyone but you. ' +
        'The contract is a prototype and not audited.</p></div>'
      $('tk').innerHTML = h; $('tk').__h = null; $('tk-keys') && ($('tk-keys').__h = null)
    }
    if (mode === 'none' || mode === 'connect') {
      // A key from before may still hold gas or tokens of its own: let it send them home.
      PUT('tk-btns').h = w && state.tk.eth > 0n && (mm.account || state.tk.owner) ? '<button class="btn ghost sm" data-tk="gas">Return the key\'s gas to ' + esc(short(mm.account || state.tk.owner)) + '</button>' : ''
      PUT('tk-status').h = ''
      return
    }
    let st = ''
    if (acct) {
      const k = tkKeyAddr(), nm = k ? (tkNames()[k.toLowerCase()] || ((state.tk.keys || []).find((x) => x.key.toLowerCase() === k.toLowerCase()) || {}).label) : ''
      st = '<dl class="kv"><dt>Trading account</dt><dd>' + link(acct) + '</dd>'
      if (k) st += '<dt>Trading key</dt><dd>' + link(k) + (nm ? ' · ' + esc(nm) : '') + '</dd>'
      if (s && Number(s.expiry) > 0) {
        st += '<dt>Session</dt><dd' + (sessActive() ? '' : ' class="dn"') + '>' + fmtLeft(Number(s.expiry) - now()) + '</dd>' +
          '<dt>Volume used</dt><dd>' + amt(s.volumeUsed) + ' of ' + amt(s.volumeCap) + ' mUSDC</dd>' +
          '<dt>Price limits</dt><dd>buy ≤ NAV +' + (Number(s.maxPremiumBps) / 100) + '% · sell ≥ NAV −' + (Number(s.maxDiscountBps) / 100) + '%</dd>'
      }
      st += '<dt>Orders</dt><dd>' + (sig ? 'EIP-712 messages via the relay · gas paid by the relay' : 'transactions from the key') + '</dd>'
      if (k) st += '<dt>Key storage</dt><dd' + (state.tk.legacy ? ' class="dn"' : '') + '>' + (state.tk.legacy ? 'unencrypted (older version)' : state.tk.enc && state.tk.enc.addr === k ? 'this device, encrypted' + (w ? ' · unlocked' : ' · locked') : 'this tab only') + '</dd>'
      if (w && (!sig || state.tk.eth > 0n)) st += '<dt>Key gas</dt><dd' + (!sig && state.tk.eth !== null && state.tk.eth < TK_LOW ? ' class="dn"' : '') + '>' + (state.tk.eth === null ? '–' : Number(E.formatEther(state.tk.eth)).toFixed(5) + ' ETH') + '</dd>'
      st += '<dt>Signing now</dt><dd>' + (tkOn() ? '⚡ trading key' : 'MetaMask') + '</dd></dl>'
    }
    PUT('tk-status').h = st
    let b = ''
    if (mode === 'active') {
      b += '<button class="btn' + (tkOn() ? ' ghost' : '') + ' sm" data-tk="' + (tkOn() ? 'off">Use MetaMask' : 'on">Use trading key') + '</button>'
      b += '<button class="btn ghost sm" data-tk="withdraw">Send everything to my wallet</button>'
      b += '<button class="btn ghost sm" data-tk="end">' + (sig && !(state.tk.eth > 0n) ? 'End session' : 'End session, return gas') + '</button>'
    } else if (mode === 'start' || mode === 'locked') {
      b += '<button class="btn ghost sm" data-tk="withdraw"' + (mm.signer ? '' : ' disabled') + '>Send everything to my wallet (MetaMask)</button>'
      if (w && state.tk.eth > 0n) b += '<button class="btn ghost sm" data-tk="gas">Return the key\'s gas</button>'
      if (mode === 'locked' || (w && !sessActive() && !(state.tk.eth > 0n))) b += '<button class="btn ghost sm" data-tk="forget">Forget the stored key</button>'
    }
    PUT('tk-btns').h = b
    renderTkKeys()
  }
  // The three steps, as on Hyperliquid: who signs what, and who pays the gas.
  const tkSteps = () => '<ol class="tksteps"><li><b>Enable</b><span>' + (sigMode() ? 'one free signature in MetaMask' : 'one MetaMask transaction') + '</span></li><li><b>Trade</b><span>the key signs in the browser' + (sigMode() ? ', the relay pays the gas' : '') + '</span></li><li><b>Revoke</b><span>any time, under API keys</span></li></ol>'
  async function tkSend(label, make) {
    const s = keySigner(), k = await tkNonce()
    log(label + ' – signed by the trading key…')
    const tx = await make(s, k)
    state.tk.nonce = k + 1
    const t0 = Date.now(), rc = await confirmFast(tx)
    log('  confirmed in block ' + rc.blockNumber + ' after ' + ((Date.now() - t0) / 1000).toFixed(1) + ' s.')
  }
  async function mmSend(label, make) {
    log(label + ' – confirm in your wallet…')
    const tx = await walletSend(make)
    log('  sent, waiting for confirmation…')
    const t0 = Date.now(), rc = await confirmFast(tx)
    log('  confirmed in block ' + rc.blockNumber + ' after ' + ((Date.now() - t0) / 1000).toFixed(1) + ' s.')
  }
  function sessionParams() {
    const val = (id) => Number(String($(id).value).replace(',', '.'))
    const hours = val('tk-h'), cap = val('tk-cap'), prem = val('tk-prem'), disc = val('tk-disc')
    if (!(hours > 0 && hours <= 720)) throw new Error('Session length: 1 to 720 hours.')
    if (!(cap > 0)) throw new Error('Enter a volume cap.')
    if (!(prem >= 0 && prem <= 50 && disc >= 0 && disc <= 50)) throw new Error('Price limits: 0 to 50%.')
    return [BigInt(Math.floor(now() + hours * 3600)), E.parseUnits(String(cap), 6), Math.round(prem * 100), Math.round(disc * 100)]
  }
  // Everything the key holds itself (gas, tokens of a key from before) back to the owner.
  async function returnKeyFunds(to) {
    const addr = state.tk.wallet.address
    for (const [t, sym] of [[CFG.usdc, 'mUSDC'], ...state.funds.map((f) => [f.token, f.symbol || 'tokens'])]) {
      const bal = await read((p) => new E.Contract(t, ABI.erc20, p).balanceOf(addr))
      if (bal > 0n) await tkSend('Returning ' + amt(bal) + ' ' + sym + ' held by the key', (s, nonce) => new E.Contract(t, ABI.erc20, s).transfer(to, bal, Object.assign(feeOverrides(), { nonce })))
    }
    const bal = await read((p) => p.getBalance(addr))
    if (bal === 0n) return
    const blk = await read((p) => p.getBlock('latest'))
    const tip = CFG.fees ? E.parseUnits(CFG.fees.priorityGwei, 'gwei') : 0n
    const maxFee = (blk && blk.baseFeePerGas ? blk.baseFeePerGas * 2n : E.parseUnits('1', 'gwei')) + tip
    const gas = await read((p) => p.estimateGas({ from: addr, to, value: 1n }))
    const value = bal - gas * maxFee
    if (value > 0n) await tkSend('Returning ' + Number(E.formatEther(value)).toFixed(5) + ' ETH of gas', (s, nonce) => s.sendTransaction({ to, value, gasLimit: gas, maxFeePerGas: maxFee, maxPriorityFeePerGas: tip, nonce }))
  }
  // A fresh key for every session, so a key that may have been copied is never re-enabled.
  // Whatever the old key still holds goes back to the owner first. The new key is kept for this tab at once;
  // it is encrypted for the device (if chosen) only after the approval went through.
  async function freshKey(to) {
    if (state.tk.wallet) {
      try { state.tk.eth = await read((p) => p.getBalance(state.tk.wallet.address)) } catch (e) { /* ignore */ }
      if (state.tk.eth > 0n) { try { await returnKeyFunds(to) } catch (e) { log('Could not return the old key\'s gas: ' + reason(e), true) } }
    }
    const w = E.Wallet.createRandom()
    state.tk.wallet = new E.Wallet(w.privateKey); state.tk.nonce = null; state.tk.eth = null; state.tk.sess = null; state.tk.legacy = false
    tabStore.set(TK, w.privateKey); store.set(TK, null)
    return state.tk.wallet
  }
  // A step of an action, when the trading key signs and the relay submits: orders through the account, test mUSDC
  // from the relay's faucet. false = not a relay step (the key sends it as a transaction itself).
  async function tkRelayStep(c, step, i, total) {
    const [label, contract, method, args] = step
    const pre = total > 1 ? 'Step ' + (i + 1) + '/' + total + ': ' : ''
    if (contract === c.acct && KIND[method] !== undefined) {
      if (method === 'buyPrimary') await tkOrder(pre + label, KIND.buyPrimary, BigInt(args[0]), args[1])
      else await tkOrder(pre + label, KIND[method], BigInt(args[0]), args[1], args[2], args[3])
      return true
    }
    if (contract === c.usdc && method === 'mint') {
      if (!(state.tk.relay && state.tk.relay.faucet)) throw new Error('The relay has no faucet here: switch to MetaMask to mint test mUSDC.')
      log(pre + label + ' – from the relay\'s faucet…')
      const t0 = Date.now(), j = await relayPost('/faucet', { account: state.tk.acct, amount: args[1], wait: false })
      const rc = j.block ? { blockNumber: j.block } : await relayReceipt(j.tx, t0)
      log('  confirmed in block ' + rc.blockNumber + ' after ' + ((Date.now() - t0) / 1000).toFixed(1) + ' s.')
      return true
    }
    if (!(state.tk.eth > 0n)) throw new Error('This is not a trade: the trading key would need gas of its own. Switch to MetaMask for this.')
    return false
  }
  async function tkClick(what) {
    if (state.busy) return
    if (what === 'goto') { setTab('portfolio'); setPfTool('tk'); return }
    if (what === 'on' || what === 'off') {
      state.tk.on = what === 'on'; state.tk.nonce = null; store.set(TK + '.on', state.tk.on ? '1' : '0')
      await syncWallet(); renderTk(); return
    }
    if (what === 'keys') { tkKeysLoad(true); return }
    if (what === 'botdone') { state.tk.bot = null; state.tk.botCopy = null; renderTkKeys(); return }
    if (what === 'forget') { tkForget(); state.tk.mode = null; renderTk(); return }
    const mm = state.mm || {}
    state.busy = true; updateActions()
    try {
      if (what === 'create' || what === 'start') {
        if (!mm.signer) throw new Error('Connect MetaMask on ' + CFG.network + ' first.')
        const params = sessionParams(), name = String(($('tk-name') || {}).value || '').trim() || defaultKeyName(), smode = storeMode()
        const key = await freshKey(mm.account)
        if (sigMode()) {
          // Hyperliquid's approveAgent: one typed-data signature, no gas; the relay submits it.
          const nonce = await read((p) => new E.Contract(CFG.tradingAccounts, ABI.accounts, p).nonces(mm.account))
          const g = { owner: mm.account, key: key.address, expiry: params[0], volumeCap: params[1], maxPremiumBps: params[2], maxDiscountBps: params[3], label: label32(name), nonce, deadline: BigInt(Math.floor(now() + 900)) }
          log('Enable fast trading – sign the EnableTrading message in your wallet (free, no gas)…')
          const sig = await mm.signer.signTypedData(facDomain(), T712.ENABLE, g)
          const t0 = Date.now(), j = await relayPost('/enable', { grant: g, sig })
          log('  enabled in block ' + j.block + ' after ' + ((Date.now() - t0) / 1000).toFixed(1) + ' s · trading account ' + short(j.account) + ' · gas paid by the relay.')
        } else {
          const value = E.parseEther(CFG.tkGas || '0.002')
          if (what === 'create') {
            const fac = new E.Contract(CFG.tradingAccounts, ABI.accounts, mm.signer)
            try { await fac.create.staticCall(key.address, ...params, { value }) } catch (e) { throw new Error('Blocked by the contract: ' + reason(e)) }
            await mmSend('Creating the trading account and starting a session', (s) => fac.connect(s).create(key.address, ...params, Object.assign({ value }, feeOverrides())))
          } else {
            const acc = new E.Contract(state.tk.acct, ABI.account, mm.signer)
            try { await acc.startSession.staticCall(key.address, ...params, { value }) } catch (e) { throw new Error('Blocked by the contract: ' + reason(e)) }
            await mmSend('Starting a session', (s) => acc.connect(s).startSession(key.address, ...params, Object.assign({ value }, feeOverrides())))
          }
        }
        tkName(key.address, name)
        try { await tkSaveKey(key.privateKey, smode, mm.account) } catch (e) { tkSaveKey(key.privateKey, 'tab', mm.account); log('The key is kept for this tab only: ' + reason(e), true) }
        state.tk.on = true; store.set(TK + '.on', '1')
        await tkLoad(); await syncWallet(); tkKeysLoad(true)
        log('Fast trading is on. Orders are now signed by the trading key. Mint test mUSDC or deposit from your wallet, then trade.')
      } else if (what === 'botkey') {
        await tkBotKey(); renderTkKeys(); tkKeysLoad(true)
      } else if (what === 'unlock') {
        await tkUnlock(); state.tk.on = true; store.set(TK + '.on', '1')
        await tkLoad(); await syncWallet()
      } else if (what === 'secure-device' || what === 'secure-tab') {
        const owner = mm.account || state.tk.owner
        if (what === 'secure-device' && !mm.signer) throw new Error('Connect MetaMask: the key is locked with your wallet.')
        await tkSaveKey(state.tk.wallet.privateKey, what === 'secure-device' ? 'device' : 'tab', owner)
        log(what === 'secure-device' ? 'The trading key is now stored encrypted; the unencrypted copy is deleted.' : 'The trading key is now kept for this tab only; the stored copy is deleted.')
      } else if (what === 'deposit') {
        const raw = String($('tk-dep').value).replace(/[,\s_]/g, '')
        if (!raw || !(Number(raw) > 0)) throw new Error('Enter an amount to deposit.')
        const a = E.parseUnits(raw, 6)
        await mmSend('Depositing ' + amt(a) + ' mUSDC into the trading account', (s) => new E.Contract(CFG.usdc, ABI.erc20, s).transfer(state.tk.acct, a, feeOverrides()))
        $('tk-dep').value = ''
      } else if (what === 'withdraw') {
        const assets = [[CFG.usdc, 'mUSDC', E.MaxUint256], ...state.funds.map((f, i) => [f.token, f.symbol || 'tokens', BigInt(i)])]
        let moved = 0
        for (const [t, sym, fi] of assets) {
          const bal = await read((p) => new E.Contract(t, ABI.erc20, p).balanceOf(state.tk.acct))
          if (bal === 0n) continue
          const label = 'Sending ' + amt(bal) + ' ' + sym + ' to your wallet'
          if (tkOn() && sigMode()) await tkOrder(label, KIND.withdraw, fi, bal)
          else if (tkOn()) await tkSend(label, (s, nonce) => new E.Contract(state.tk.acct, ABI.account, s).withdrawToOwner(t, bal, Object.assign(feeOverrides(), { nonce })))
          else { if (!mm.signer) throw new Error('Connect MetaMask first.'); await mmSend(label, (s) => new E.Contract(state.tk.acct, ABI.account, s).withdrawToOwner(t, bal, feeOverrides())) }
          moved++
        }
        if (!moved) log('The trading account is empty.')
      } else if (what === 'end' || what === 'gas') {
        const to = mm.account || state.tk.owner
        if (what === 'end' && sessActive()) {
          if (sigMode()) await tkOrder('Ending the session', KIND.end, 0n, 0n)
          else await tkSend('Ending the session', (s, nonce) => new E.Contract(state.tk.acct, ABI.account, s).endSession(state.tk.wallet.address, Object.assign(feeOverrides(), { nonce })))
        }
        if (state.tk.wallet) { try { state.tk.eth = await read((p) => p.getBalance(state.tk.wallet.address)) } catch (e) { /* keep */ } }
        if (state.tk.eth > 0n) {
          if (!to) throw new Error('Connect MetaMask: the gas goes back to your wallet.')
          await returnKeyFunds(to)
        }
        // A key whose session has ended is of no use any more: it is forgotten.
        if (what === 'end') tkForget()
        await tkLoad(); await syncWallet(); tkKeysLoad(true)
      }
    } catch (e) {
      log('Fast trading: ' + (e.message && /^(Blocked|Relay|The relay|Could not|The stored|Connect|This is not)/.test(e.message) ? e.message : reason(e)), true)
    } finally {
      state.busy = false
      await refresh(true); tkBalance(); updateActions()
      if (state.tk.acct) tkKeysLoad(true)
    }
  }

  // ---------- actions ----------
  const need = (cond, msg) => (cond ? '' : msg)
  const F = {
    usdc: (k, ph) => ({ k, ph: ph || '0', type: 'amount', unit: 'mUSDC' }),
    tok: (k, ph) => ({ k, ph: ph || '0', type: 'amount', unit: 'token' }),
    address: (k, ph) => ({ k, ph, type: 'address' }),
    text: (k, ph) => ({ k, ph, type: 'text' })
  }
  const vsNav = (price, nav) => gapText(Number(((price - nav) * 10000n) / nav))
  const U6 = 10n ** 6n

  // >>> pool quotes
  // The dashboard does not simulate the pool's concentrated liquidity: it asks FundPool.quote (an eth_call that runs
  // the swap in the PoolManager and undoes it) and keeps the answer until the next block. Previews show
  // "Quoting the pool…" until it arrives. undefined = asked, not answered yet; -1n = the pool refused.
  const QC = new Map()
  function poolQuote(buying, amount) {
    const f = cur()
    if (!f || !amount || amount <= 0n) return null
    const k = f.pool + ':' + buying + ':' + amount + ':' + state.block
    if (QC.has(k)) return QC.get(k)
    if (QC.size > 300) QC.clear()
    QC.set(k, undefined)
    read((p) => new E.Contract(f.pool, ABI.pool, p).quote.staticCall(buying, amount))
      .then((x) => { QC.set(k, x); updateActions() }, () => { QC.set(k, -1n); updateActions() })
    return undefined
  }
  const QUOTING = [['Quoting the pool…', '']]
  // How much of a market order the pool would really take: the swap simulated from the wallet. null when that is not
  // possible (no wallet, a session key, no approval yet, not enough balance); undefined while asked.
  const SC = new Map()
  function poolUsed(buying, amount) {
    const f = cur(), who = state.account
    if (!f || !who || tkOn() || !amount || amount <= 0n) return null
    const k = f.pool + ':' + who + ':' + buying + ':' + amount + ':' + state.block
    if (SC.has(k)) return SC.get(k)
    if (SC.size > 300) SC.clear()
    SC.set(k, undefined)
    read((p) => new E.Contract(f.pool, ABI.pool, p).swap.staticCall(buying, amount, 0n, 0n, who, { from: who }))
      .then((x) => { SC.set(k, x[1]); updateActions() }, () => { SC.set(k, null); updateActions() })
    return undefined
  }
  // A session key's trades stop at NAV plus its premium (buys) or minus its discount (sells): TradingAccount.buyInPool/sellInPool.
  const sessionStop = (d, buying) => { const s = state.tk.sess; if (!tkOn() || !s) return null; return buying ? (d.navPerToken * (10000n + BigInt(s.maxPremiumBps))) / 10000n : (d.navPerToken * (10000n - BigInt(s.maxDiscountBps))) / 10000n }
  // Rows that say up front why an order would not fill: not enough in the account, or the session's price limit already passed.
  function blockers(d, m, buying, amount) {
    const have = m ? (buying ? m.usdc : m.token) : null, out = []
    if (have !== null && amount > have) out.push(['More than you hold', amt(have) + (buying ? ' mUSDC' : ' ' + d.symbol) + (tkOn() ? ' in the trading account' : '')])
    const stop = sessionStop(d, buying)
    if (stop !== null && (buying ? d.marketPrice >= stop : d.marketPrice <= stop)) out.push(['Session limit', 'the trading key ' + (buying ? 'buys only up to ' : 'sells only down to ') + usd(stop) + ' and the pool is at ' + usd(d.marketPrice) + ': nothing would fill. Use MetaMask, or start a session with wider limits.'])
    else if (stop !== null) out.push(['Session limit', 'the trade stops at ' + usd(stop) + '; what the pool cannot fill before that stays in the account'])
    return out
  }
  // <<< pool quotes

  const myAddr = () => (state.account || '').toLowerCase()
  const POOL_FEE_TEXT = '0.30%'
  const impact = (avg, d) => (d.marketPrice > 0n ? ((num(avg) / num(d.marketPrice) - 1) * 100).toFixed(2) + '% vs the pool price' : '–')
  const marketOpen = (d) => need(d.saleClosed, 'The market opens when the sale closes.')
  const myPos = (d, x) => (d.myPositions || []).find((p) => String(p.pos) === String(x).trim()) || null
  // A limit the pool has already passed would make it refuse the trade: say so before anything is sent.
  const limitWhy = (d, v, buying) => !v || !v.p ? '' : buying ? need(d.marketPrice < v.p, 'The pool is already at or above your limit, so nothing would fill. A pool keeps no resting orders: to wait for a lower price, provide liquidity in a range below the market (Portfolio).')
    : need(d.marketPrice > v.p, 'The pool is already at or below your limit, so nothing would fill. To wait for a higher price, provide liquidity with tokens in a range above the market (Portfolio).')

  const ACTIONS = [
    { id: 'faucet', title: 'Get test mUSDC', btn: 'Get 100,000 test mUSDC', fields: [],
      why: () => '',
      steps: async (c) => [['Getting 100,000 test mUSDC', c.usdc, 'faucet', []]] },
    { id: 'mint', tab: 'pf', title: 'Get test mUSDC', lead: 'Play money for this prototype. Anyone can mint any amount.', btn: 'Mint test mUSDC', ghost: true,
      fields: [F.usdc('a')], chips: [{ l: '100k', v: '100000' }, { l: '1M', v: '1000000' }, { l: '2M', v: '2000000' }],
      why: () => '',
      steps: async (c, v) => [['Minting test mUSDC', c.usdc, 'mint', [c.account, v.a]]] },
    { id: 'buy', title: 'Primary sale', btn: 'Buy at $1.00',
      fields: [F.tok('a')], chips: [{ l: '100k', v: '100000' }, { l: '500k', v: '500000' }, { l: '1M', v: '1000000' }],
      why: (d) => need(!d.saleClosed, 'The primary sale is closed.'),
      pre: (d, m, v) => 'Cost: ' + amt(v.a) + ' mUSDC' + (m ? ' · wallet holds ' + amt(m.usdc) : ''),
      steps: async (c, v) => [await approval(c, c.usdc, c.f.fund, v.a, 'mUSDC'), ['Buying in the primary sale', c.fund, 'buy', [v.a]]] },
    { id: 'swapbuy', title: 'Buy in the pool', btn: 'Buy', term: 'buy', fields: [F.usdc('a')],
      why: marketOpen,
      quote: (d, m, v) => {
        const out = poolQuote(true, v.a), b = blockers(d, m, true, v.a)
        if (out === null) return null
        if (out === undefined) return b.concat(QUOTING)
        if (out <= 0n) return b.concat([['Nothing to buy', 'the pool holds no tokens above the price']])
        const used = poolUsed(true, v.a), paid = used || v.a, avg = (paid * U6) / out
        if (used && used < v.a) b.push(['Pool runs out', 'it sells all it has for ' + amt(used) + ' mUSDC; the other ' + amt(v.a - used) + ' come back'])
        else if (!used && num(avg) > 1.5 * num(d.marketPrice)) b.push(['Check the size', 'the pool may run out of tokens before this amount is used: what it does not take comes back'])
        return b.concat([['You pay', amt(paid) + ' mUSDC'], ['You receive about', amt(out) + ' ' + d.symbol], ['Average price', usd(avg)], ['Price impact', impact(avg, d)],
          ['Average vs NAV', vsNav(avg, d.navPerToken)], ['Pool fee (' + POOL_FEE_TEXT + ')', 'included'], ['Minimum received', amt((out * 99n) / 100n) + ' ' + d.symbol]])
      },
      steps: async (c, v) => {
        const q = await c.pool.quote.staticCall(true, v.a)
        return [await approval(c, c.usdc, c.f.pool, v.a, 'mUSDC'), ['Buying in the pool', c.pool, 'swap', [true, v.a, (q * 99n) / 100n, 0n, c.account]]]
      } },
    { id: 'sell', title: 'Sell in the pool', btn: 'Sell', term: 'sell', fields: [F.tok('a')],
      why: marketOpen,
      quote: (d, m, v) => {
        const out = poolQuote(false, v.a), b = blockers(d, m, false, v.a)
        if (out === null) return null
        if (out === undefined) return b.concat(QUOTING)
        if (out <= 0n) return b.concat([['Nothing to sell into', 'the pool holds no mUSDC below the price']])
        const used = poolUsed(false, v.a), sold = used || v.a, avg = (out * U6) / sold
        if (used && used < v.a) b.push(['Pool runs out', 'it buys only ' + amt(used) + ' ' + d.symbol + '; the other ' + amt(v.a - used) + ' come back'])
        else if (!used && num(avg) < 0.5 * num(d.marketPrice)) b.push(['Check the size', 'the pool may run out of mUSDC before all of it is sold: what it does not take comes back'])
        return b.concat([['You sell', amt(sold) + ' ' + d.symbol], ['You receive about', amt(out) + ' mUSDC'], ['Average price', usd(avg)], ['Price impact', impact(avg, d)],
          ['Average vs NAV', vsNav(avg, d.navPerToken)], ['Pool fee (' + POOL_FEE_TEXT + ')', 'included'], ['Minimum received', amt((out * 99n) / 100n) + ' mUSDC']])
      },
      steps: async (c, v) => {
        const q = await c.pool.quote.staticCall(false, v.a)
        return [await approval(c, c.token, c.f.pool, v.a, c.d.symbol), ['Selling in the pool', c.pool, 'swap', [false, v.a, (q * 99n) / 100n, 0n, c.account]]]
      } },
    { id: 'limitbuy', title: 'Limit buy', btn: 'Buy', term: 'buy', otype: 'limit', fields: [F.usdc('p'), F.tok('a')],
      why: marketOpen,
      quote: (d, m, v) => {
        if (v.p <= 0n) return null
        const spend = (v.a * v.p) / U6, w = limitWhy(d, v, true), b = blockers(d, m, true, spend)
        if (w) return b.concat([['Limit price', usd(v.p)], ['Fills', 'nothing: the pool is already above your limit']])
        return b.concat([['Limit price', usd(v.p)], ['Vs NAV', vsNav(v.p, d.navPerToken)], ['mUSDC at most', amt(spend)],
          ['How it fills', 'now, as far as the pool goes before reaching ' + usd(v.p) + '; unspent mUSDC stays with you. Nothing rests.'], ['Pool fee (' + POOL_FEE_TEXT + ')', 'included']])
      },
      steps: async (c, v) => {
        const spend = (v.a * v.p) / U6, w = limitWhy(c.d, v, true); if (w) throw new Error(w)
        return [await approval(c, c.usdc, c.f.pool, spend, 'mUSDC'), ['Buying up to ' + usd(v.p) + ' in the pool', c.pool, 'swap', [true, spend, 0n, v.p, c.account]]]
      } },
    { id: 'limitsell', title: 'Limit sell', btn: 'Sell', term: 'sell', otype: 'limit', fields: [F.usdc('p'), F.tok('a')],
      why: marketOpen,
      quote: (d, m, v) => {
        if (v.p <= 0n) return null
        const b = blockers(d, m, false, v.a)
        if (limitWhy(d, v, false)) return b.concat([['Limit price', usd(v.p)], ['Fills', 'nothing: the pool is already below your limit']])
        return b.concat([['Limit price', usd(v.p)], ['Vs NAV', vsNav(v.p, d.navPerToken)], ['Tokens at most', amt(v.a) + ' ' + d.symbol],
          ['How it fills', 'now, as far as the pool goes before falling to ' + usd(v.p) + '; unsold tokens stay with you. Nothing rests.'], ['Pool fee (' + POOL_FEE_TEXT + ')', 'included']])
      },
      steps: async (c, v) => {
        const w = limitWhy(c.d, v, false); if (w) throw new Error(w)
        return [await approval(c, c.token, c.f.pool, v.a, c.d.symbol), ['Selling down to ' + usd(v.p) + ' in the pool', c.pool, 'swap', [false, v.a, 0n, v.p, c.account]]]
      } },
    { id: 'close', inline: true, title: 'Close the sale and open the market', btn: 'Close sale, open market', fields: [],
      show: (d) => !d.saleClosed,
      why: (d, m) => d.saleClosed ? 'The sale is already closed.' : d.sold < 100n * U6 ? 'Sell at least 100 tokens first.' : (m && m.isGP) || d.sold === SALE_CAP ? '' : 'Only the GP can close before sell-out.',
      steps: async (c) => [['Closing the sale', c.fund, 'closeSale', []]] },
    { id: 'poolfees', inline: true, title: 'Collect the pool fees of the fund\'s liquidity', btn: 'Collect pool fees', fields: [],
      show: (d) => d.saleClosed,
      why: (d) => (!d.saleClosed ? 'Starts when the sale closes.' : ''),
      steps: async (c) => [['Collecting the fund\'s pool fees into the surplus pot', c.fund, 'collectFees', []]] },
    { id: 'fee', inline: true, title: 'Mint this year\'s management fee', btn: 'Mint fee tranche', fields: [],
      show: (d) => d.saleClosed,
      why: (d) => !d.saleClosed ? 'Starts when the sale closes.' : d.feeCap != null && d.feeTranchesMinted >= d.feeCap ? 'This deployment stops after ' + d.feeCap + ' tranches.' :
        Number(d.lastFeeMint) + state.year > now() ? 'Not due yet: ' + dur(Number(d.lastFeeMint) + state.year - now()) + '.' : '',
      steps: async (c) => [['Minting the management fee', c.fund, 'mintManagementFee', []]] },
    { id: 'deploy', tab: 'gp', gp: true, title: 'Announce a deployment', lead: 'Queue vault cash for an investment: at most 25% of net assets, one at a time. It leaves after one voting period unless holders with more than a third of eligible supply veto it, and is booked at cost.', btn: 'Announce deployment',
      fields: [F.usdc('a'), F.address('to', 'Recipient address (the investment)'), F.text('memo', 'Memo, e.g. Acquisition: PortCo A')],
      why: (d) => !d.saleClosed ? 'Possible after the sale closes.' : d.deployAmount > 0n ? 'A deployment is already queued.' : '',
      pre: (d, m, v) => 'Limit: ' + amt((d.netAssets * 2500n) / 10000n) + ' mUSDC (25% of net assets) · free vault cash ' + amt(d.freeCash) + ' mUSDC · leaves after ' + dur(state.voting),
      steps: async (c, v) => [['Announcing the deployment', c.fund, 'deployCapital', [v.to, v.a, v.memo]]] },
    { id: 'dexec', tab: 'gp', gp: true, title: 'Send the queued deployment', lead: 'After the waiting period the cash goes to the investment, unless the veto passed: then it is dropped.', btn: 'Send', fields: [],
      show: (d) => d.deployAmount > 0n,
      why: (d) => d.deployAmount === 0n ? 'Nothing is queued.' : Number(d.deployReadyAt) > now() ? 'Holders can veto for another ' + dur(Number(d.deployReadyAt) - now()) + '.' : '',
      pre: (d) => amt(d.deployAmount) + ' mUSDC to ' + short(d.deployTo) + ' · veto ' + amt(d.deployVeto) + ' of ' + amt(d.eligibleSupply) + ' eligible' + (d.deployVeto * 10000n > d.eligibleSupply * 3333n ? ' (passed: it will be dropped)' : ''),
      steps: async (c) => [['Sending the deployment', c.fund, 'executeDeployment', []]] },
    { id: 'dcancel', tab: 'gp', gp: true, title: 'Cancel the queued deployment', lead: 'Withdraw the announcement; no cash moves.', btn: 'Cancel', ghost: true, fields: [],
      show: (d) => d.deployAmount > 0n,
      why: (d) => need(d.deployAmount > 0n, 'Nothing is queued.'),
      steps: async (c) => [['Cancelling the deployment', c.fund, 'cancelDeployment', []]] },
    { id: 'mark', tab: 'gp', gp: true, title: 'Revalue the portfolio', lead: 'State what the off-chain investments are worth now. This is the oracle of the model.', btn: 'Report new value',
      fields: [F.usdc('val'), F.text('memo', 'Memo, e.g. Year-end valuation')],
      why: () => '',
      pre: (d, m, v) => d.outstandingSupply === 0n ? '' : 'NAV per token after: about ' + usd(((d.vaultCash + d.polCash + v.val) * U6) / d.outstandingSupply) + ' (now ' + usd(d.navPerToken) + '). It moves no price: the pool trades where buyers and sellers meet.',
      steps: async (c, v) => [['Revaluing the portfolio', c.fund, 'markInvestments', [v.val, v.memo]]] },
    { id: 'followon', tab: 'gp', gp: true, title: 'Propose new tokens', lead: 'Ask holders to approve an amount of new tokens. At most 10% of eligible supply per vote and 20% a year. Approved tokens are offered to everyone in the pool, in a range of about 6% just above the price, and only while the pool is at or above NAV; the GP sets neither price nor buyer. An approval lapses after a quarter year.', btn: 'Start the vote', fields: [F.tok('a')],
      why: (d) => !d.saleClosed ? 'Possible after the sale closes.' : d.issuanceVoteActive ? 'A holder vote is already running.' : '',
      pre: (d) => 'Already approved, not offered yet: ' + amt(d.issuanceApproved) + ' (can be offered now ' + amt(d.issuable) + ') · at most ' + amt(d.eligibleSupply / 10n) + ' per vote',
      steps: async (c, v) => [['Proposing the issue of new tokens', c.fund, 'proposeIssuance', [v.a]]] },
    { id: 'bbpropose', tab: 'gp', gp: true, title: 'Propose a buyback', lead: 'Ask holders to release mUSDC from the surplus pot (the fees the fund\'s liquidity earned) for buying tokens back in the pool. It is the pot\'s only use: the fund pays no dividends.', btn: 'Start the vote',
      fields: [F.usdc('a')],
      why: (d) => !d.saleClosed ? 'Possible after the sale closes.' : d.issuanceVoteActive ? 'A holder vote is already running.' : d.surplus <= d.buybackApproved ? 'The surplus pot has nothing that is not approved yet: collect the pool fees first.' : '',
      pre: (d) => 'Surplus pot: ' + amt(d.surplus) + ' mUSDC · already approved for buybacks: ' + amt(d.buybackApproved),
      steps: async (c, v) => [['Proposing a buyback from the surplus', c.fund, 'proposeSurplusUse', [1, v.a]]] },
    { id: 'bbexec', tab: 'gp', gp: true, title: 'Buy back and burn', lead: 'Spend approved surplus on tokens in the pool and burn them. Only while the pool is below NAV, at most NAV per token on average, so NAV per token rises for every holder.', btn: 'Buy back',
      fields: [F.usdc('a')],
      why: (d) => !d.saleClosed ? 'Opens with the market.' : d.buybackApproved === 0n ? 'Holders have not approved a buyback.' : d.marketPrice >= d.navPerToken ? 'The pool is at or above NAV: a buyback runs only below NAV.' : '',
      pre: (d) => 'Approved: ' + amt(d.buybackApproved) + ' mUSDC · pool ' + usd(d.marketPrice) + ' · NAV ' + usd(d.navPerToken),
      steps: async (c, v) => [['Buying back and burning', c.fund, 'buyback', [v.a]]] },
    { id: 'offer', tab: 'gp', gp: true, title: 'Offer approved new tokens', lead: 'Mints approved tokens into a range of about 6% that starts just above the pool price. Buyers take them only as they lift the price through it. Only while the pool is at or above NAV.', btn: 'Offer in the pool', fields: [F.tok('a')],
      why: (d) => !d.saleClosed ? 'Opens with the market.' : d.issuable === 0n ? 'Nothing can be offered now (nothing approved, the approval lapsed, or the yearly limit is used up).' : d.marketPrice < d.navPerToken ? 'The pool is below NAV: new tokens would sell below what they are worth.' : '',
      pre: (d) => 'Can be offered now: ' + amt(d.issuable) + ' ' + d.symbol + ' · pool ' + usd(d.marketPrice) + ' · NAV ' + usd(d.navPerToken),
      steps: async (c, v) => [['Offering ' + amt(v.a) + ' new ' + c.d.symbol + ' in the pool', c.fund, 'offerNewTokens', [v.a]]] },
    { id: 'harvest', tab: 'gp', title: 'Collect an issuance range', lead: 'Takes an issuance range out of the pool: the mUSDC it raised goes into the vault, unsold tokens are burned. The GP can do it at any time, anyone once the range is sold out.', btn: 'Collect', ghost: true, fields: [F.text('pos', 'Position number')],
      show: (d) => (d.positions || []).some((p) => p.issue),
      why: (d) => need((d.positions || []).some((p) => p.issue), 'No issuance range is open.'),
      pre: (d) => 'Open issuance ranges: ' + d.positions.filter((p) => p.issue).map((p) => '#' + p.pos + ' ' + num(p.low).toFixed(4) + '–' + num(p.high).toFixed(4) + ': ' + amt(p.tokens) + ' unsold, ' + amt(p.usdc) + ' mUSDC raised').join(' · '),
      steps: async (c, v) => [['Collecting issuance range #' + v.pos, c.fund, 'harvestNewTokens', [BigInt(v.pos)]]] },
    { id: 'proceeds', tab: 'gp', gp: true, title: 'Return exit proceeds', lead: 'Cash from an exit goes back into the vault. Nothing is paid out: it compounds.', btn: 'Return proceeds',
      fields: [F.usdc('a'), F.usdc('rest', 'remaining portfolio value')],
      why: () => '',
      steps: async (c, v) => [await approval(c, c.usdc, c.f.fund, v.a, 'mUSDC'), ['Returning proceeds', c.fund, 'returnProceeds', [v.a, v.rest]]] },
    { id: 'newfund', tab: 'gp', title: 'Launch a new sub-fund', lead: 'A new strategy gets its own sub-fund under the PERMA umbrella, like pBUY, pGRO and pAGR: its own token, its own pool, NAV and fees, and its own holder votes. Nothing is shared with the other sub-funds. Its primary sale opens at once: investors buy its tokens with mUSDC at $1.00 each, up to 9.5 million tokens. You become its GP.', btn: 'Launch the sub-fund',
      fields: [F.text('n', 'Fund name, e.g. Perma Private Credit'), F.text('sym', 'Token symbol, e.g. pCRD')],
      why: () => !state.account ? 'Connect a wallet first.' : state.sponsor && state.sponsor.toLowerCase() !== state.account.toLowerCase() ? 'Only the umbrella sponsor (' + short(state.sponsor) + ') can launch a sub-fund.' : '',
      pre: (d, m, v) => { const sym = (v.sym || '').trim(), name = (v.n || '').trim()
        if (!name || !sym) return 'Name the fund and give its token a short symbol.'
        if (!/^[A-Za-z][A-Za-z0-9]{1,7}$/.test(sym)) return 'The symbol has 2 to 8 letters or digits, e.g. pCRD.'
        if (state.funds.some((f) => (f.symbol || '').toLowerCase() === sym.toLowerCase())) return sym + ' is already taken.'
        return 'Launches "' + name + '" with the token ' + sym + '. Its sale opens at $1.00 per token in mUSDC. It then appears in the fund selector, and everything under What you can do works for it.' },
      steps: async (c, v) => { const sym = v.sym.trim(), name = v.n.trim()
        if (!/^[A-Za-z][A-Za-z0-9]{1,7}$/.test(sym)) throw new Error('The symbol has 2 to 8 letters or digits, e.g. pCRD.')
        if (state.funds.some((f) => (f.symbol || '').toLowerCase() === sym.toLowerCase())) throw new Error(sym + ' is already taken.')
        state.newFundSym = sym; return [['Launching ' + name + ' (' + sym + ')', c.umb, 'createSubFund', [name, sym]]] } },
    { id: 'modpropose', picker: 'mod', tab: 'gp', gp: true, title: 'Propose a module', lead: 'Ask holders to add a module: a contract such as a strategy, a vehicle or a new vault. Once more than 50% of eligible supply approves, the GP funds it without the veto wait, still at most 25% of net assets per deployment. The GP can retire it alone at any time.', btn: 'Start the vote',
      fields: [F.address('to', 'Module contract address'), F.text('memo', 'Name, e.g. Credit sleeve')],
      why: (d) => addonWhy(d) || (d.issuanceVoteActive ? 'A holder vote is already running.' : ''),
      pre: (d) => 'Active modules: ' + (d.addons ? d.addons.modules.filter((m) => m.on).length : 0),
      steps: async (c, v) => { if (!v.memo) throw new Error('Give the module a name.'); return [['Proposing the module ' + v.memo, c.fund, 'proposeModule', [v.to, v.memo]]] } },
    { id: 'acqpropose', picker: 'acq', tab: 'gp', gp: true, title: 'Propose an add-on acquisition', lead: 'Ask holders to approve buying a company for the portfolio: the price goes to the seller and is booked at cost. Once more than 50% of eligible supply approves, the GP closes it within a quarter year, or drops it.', btn: 'Start the vote',
      fields: [F.usdc('a'), F.address('to', 'Seller wallet: receives the price at closing'), F.text('memo', 'Company · sector · deal')],
      why: (d) => addonWhy(d) || (d.issuanceVoteActive ? 'A holder vote is already running.' : d.addons.amount > 0n && d.addons.expiry >= now() ? 'An approved acquisition is still open: close or drop it first.' : d.freeCash === 0n ? 'There is no free vault cash.' : ''),
      pre: (d) => 'Free vault cash: ' + amt(d.freeCash) + ' mUSDC · net assets ' + amt(d.netAssets) + ' mUSDC',
      steps: async (c, v) => { if (!v.memo) throw new Error('Name the target.'); return [['Proposing the acquisition of ' + v.memo, c.fund, 'proposeAcquisition', [v.to, v.a, v.memo]]] } },
    { id: 'acqclose', tab: 'gp', gp: true, title: 'Close the approved acquisition', lead: 'Pays the approved price to the seller and books it at cost in the portfolio.', btn: 'Close the deal', fields: [],
      why: (d) => addonWhy(d) || (d.addons.amount === 0n ? 'Holders have not approved an acquisition.' : d.addons.expiry < now() ? 'The approval lapsed.' : d.addons.amount > d.freeCash ? 'Free vault cash is below the price.' : ''),
      pre: (d) => d.addons && d.addons.amount > 0n ? '"' + splitName(d.addons.aName)[0] + '": ' + amt(d.addons.amount) + ' mUSDC to ' + short(d.addons.seller) + ' · approval lapses in ' + dur(Math.max(0, d.addons.expiry - now())) : '',
      steps: async (c) => [['Closing the acquisition', c.fund, 'closeAcquisition', []]] },
    { id: 'acqdrop', tab: 'gp', gp: true, title: 'Drop the approved acquisition', lead: 'The GP walks away; no cash moves.', btn: 'Drop', ghost: true, fields: [],
      why: (d) => addonWhy(d) || need(d.addons.amount > 0n, 'No approved acquisition is open.'),
      steps: async (c) => [['Dropping the acquisition', c.fund, 'dropAcquisition', []]] },
    { id: 'modretire', tab: 'gp', gp: true, title: 'Retire a module', lead: 'Taking a right away needs no vote: the module loses its fast lane at once.', btn: 'Retire', ghost: true,
      fields: [F.address('to', 'Module address')],
      why: (d) => addonWhy(d) || need(d.addons.modules.some((m) => m.on), 'No module is active.'),
      pre: (d) => d.addons ? d.addons.modules.filter((m) => m.on).map((m) => m.name + ' ' + short(m.addr)).join(' · ') : '',
      steps: async (c, v) => [['Retiring the module ' + short(v.to), c.fund, 'retireModule', [v.to]]] },
    { id: 'vcancel', tab: 'gp', gp: true, title: 'Withdraw the running vote', lead: 'The GP takes his proposal back; voters withdraw their tokens.', btn: 'Withdraw the vote', ghost: true, fields: [],
      why: (d) => addonWhy(d) || need(d.issuanceVoteActive, 'No holder vote is running.'),
      steps: async (c) => [['Withdrawing the proposal', c.fund, 'cancelProposal', []]] },
    { id: 'ivote', tab: 'govern', title: 'Holder vote: vote yes', lead: 'Approve what the GP asked for: new tokens, a buyback, a module or an add-on acquisition. Your tokens are locked in the fund until the vote ends.', btn: 'Lock tokens and vote yes',
      fields: [F.tok('a')], chips: [{ l: '50%', pct: 50, of: 'token' }, { l: 'Max', pct: 100, of: 'token' }],
      show: (d) => d.issuanceVoteActive,
      why: (d, m) => !d.issuanceVoteActive ? 'No holder vote is running.' : m && m.isGP ? 'The GP cannot vote on his own proposal.' : '',
      pre: (d) => 'Proposed: ' + voteWhat(d) + ' · yes so far ' + amt(d.issueYes) + ' of ' + amt(d.eligibleSupply) + ' eligible · ' + dur(Math.max(0, Number(d.issueDeadline) - now())) + ' left',
      steps: async (c, v) => [await approval(c, c.token, c.f.fund, v.a, c.d.symbol), ['Voting yes on the proposal', c.fund, 'voteIssuance', [v.a]]] },
    { id: 'iexecute', tab: 'govern', title: 'Holder vote: approve', lead: 'Anyone can execute once more than 50% of eligible supply has voted yes.', btn: 'Approve the proposal', fields: [],
      show: (d) => d.issuanceVoteActive,
      why: (d) => !d.issuanceVoteActive ? 'No holder vote is running.' : d.issueYes * 10000n > d.eligibleSupply * 5000n ? '' : 'Threshold of more than 50% not reached.',
      steps: async (c) => [['Approving the proposal', c.fund, 'executeIssuance', []]] },
    { id: 'iwithdraw', tab: 'govern', title: 'Holder vote: withdraw locked votes', lead: 'Get your tokens back after the vote.', btn: 'Withdraw', ghost: true, fields: [],
      show: (d, m) => !!m && m.issueLocked > 0n,
      why: (d, m) => m && m.issueLocked === 0n ? 'You have no tokens locked.' : d.issuanceVoteActive ? 'The vote is still running.' : '',
      steps: async (c) => [['Withdrawing locked votes', c.fund, 'withdrawIssuanceVotes', [c.d.issueProposalId]]] },
    { id: 'dveto', tab: 'govern', title: 'Veto the queued deployment', lead: 'The GP cannot be replaced; this is the holders\' brake on capital leaving the fund. Lock tokens against it: with more than a third of eligible supply it is dropped. Your tokens come back when it is settled.', btn: 'Lock tokens and veto',
      fields: [F.tok('a')], chips: [{ l: '50%', pct: 50, of: 'token' }, { l: 'Max', pct: 100, of: 'token' }],
      show: (d) => d.deployAmount > 0n && Number(d.deployReadyAt) > now(),
      why: (d, m) => d.deployAmount === 0n ? 'No deployment is queued.' : Number(d.deployReadyAt) <= now() ? 'The waiting period is over.' : m && m.isGP ? 'The GP cannot veto his own deployment.' : '',
      pre: (d) => amt(d.deployAmount) + ' mUSDC to ' + short(d.deployTo) + ' · veto so far ' + amt(d.deployVeto) + ' of ' + amt(d.eligibleSupply) + ' eligible, more than a third blocks · ' + dur(Math.max(0, Number(d.deployReadyAt) - now())) + ' left',
      steps: async (c, v) => [await approval(c, c.token, c.f.fund, v.a, c.d.symbol), ['Vetoing the deployment', c.fund, 'vetoDeployment', [v.a]]] },
    { id: 'dvwithdraw', tab: 'govern', title: 'Withdraw veto tokens', lead: 'Get your tokens back once the deployment is settled or its waiting period is over.', btn: 'Withdraw', ghost: true, fields: [],
      show: (d, m) => !!m && m.vetoLocked > 0n,
      why: (d, m) => m && m.vetoLocked === 0n ? 'You have no tokens locked.' : d.deployAmount > 0n && Number(d.deployReadyAt) > now() ? 'The waiting period is still running.' : '',
      steps: async (c) => [['Withdrawing veto tokens', c.fund, 'withdrawVeto', [c.d.deployId]]] }
  ]
  ACTIONS.push(
    { id: 'lpprovide', term: 'liq', title: 'Provide liquidity in the pool', lead: 'Anyone can add liquidity to the selected fund\'s Uniswap v4 pool, next to the fund\'s own, in a price range of their choice, and earns the 0.30% fee on every trade through it. Below the price a range holds mUSDC and buys as the price falls; above it holds tokens and sells as the price rises. No notice period.', btn: 'Add liquidity',
      fields: [F.usdc('lo', 'From price'), F.usdc('hi', 'To price'), F.usdc('a', 'mUSDC at most'), F.tok('b', 'Tokens at most')],
      why: (d) => marketOpen(d),
      pre: (d, m, v) => {
        if (!v.lo || !v.hi) return 'Choose a range above, or type your own prices. Pool price now ' + usd(d.marketPrice) + ' · NAV ' + usd(d.navPerToken) + '.'
        if (v.hi <= v.lo) return 'The second price must be higher than the first.'
        const side = v.hi <= d.marketPrice ? 'below the price: only mUSDC is used' : v.lo >= d.marketPrice ? 'above the price: only tokens are used' : 'around the price: both are used, in the pool\'s ratio'
        return 'Range ' + usd(v.lo) + '–' + usd(v.hi) + ' (' + vsNav(v.lo, d.navPerToken) + ' to ' + vsNav(v.hi, d.navPerToken) + '), ' + side + '; what it does not need comes back.'
      },
      steps: async (c, v) => {
        if (!v.lo || !v.hi || v.hi <= v.lo) throw new Error('Give a range: from a lower to a higher price.')
        return [v.a > 0n ? await approval(c, c.usdc, c.f.pool, v.a, 'mUSDC') : null, v.b > 0n ? await approval(c, c.token, c.f.pool, v.b, c.d.symbol) : null,
          ['Adding liquidity from ' + usd(v.lo) + ' to ' + usd(v.hi), c.pool, 'provide', [v.a, v.b, v.lo, v.hi]]]
      } },
    { id: 'lpcollect', title: 'Collect fees', btn: 'Collect fees', fields: [F.text('pos')],
      why: (d) => need((d.myPositions || []).length > 0, 'No position of this wallet.'),
      steps: async (c, v) => { const p = myPos(c.d, v.pos); if (!p) throw new Error('Not your position.'); return [['Collecting the fees of position #' + p.pos, c.pool, 'collect', [BigInt(p.pos)]]] } },
    { id: 'lpremove', title: 'Remove liquidity', btn: 'Remove', fields: [F.text('pos')],
      why: (d) => need((d.myPositions || []).length > 0, 'No position of this wallet.'),
      steps: async (c, v) => { const p = myPos(c.d, v.pos); if (!p) throw new Error('Not your position.'); return [['Removing position #' + p.pos + ' (' + amt(p.usdc) + ' mUSDC, ' + amt(p.tokens) + ' ' + c.d.symbol + ' and its fees)', c.pool, 'remove', [BigInt(p.pos), p.liq]]] } },
    { id: 'publishreport', tab: 'gp', gp: true, title: 'Publish a report', lead: 'Put the report file somewhere public (this repo under docs/reports, IPFS or a website), then record it here. The page downloads it, hashes it and records the hash, where it is and the portfolio value it states. Any later change to the file shows as a hash mismatch.', btn: 'Publish',
      fields: [F.text('per', 'Period, e.g. 2026-Q4'), F.text('uri', 'File: reports/... , https://... or ipfs://...')],
      why: () => need(!!CFG.reports, 'No report registry on this network yet.'),
      pre: (d, m, v) => publishCheck(v),
      steps: async (c, v) => {
        if (!v.per || !v.uri) throw new Error('Give a period and the file\'s location.')
        const res = await fetch(repUrl(v.uri), { cache: 'no-store' }); if (!res.ok) throw new Error('The file could not be downloaded (HTTP ' + res.status + ').')
        const bytes = new Uint8Array(await res.arrayBuffer()), hash = E.keccak256(bytes)
        let j = null; try { j = JSON.parse(new TextDecoder().decode(bytes)) } catch (e) { j = null }
        const chk = checkReport(j, repCtx(v.per)); if (chk.err.length) throw new Error('The report is not ready: ' + chk.err.join(' '))
        const value = BigInt(Math.round(Number(j.portfolioValue))) * 10n ** 6n
        return [['Recording report ' + v.per + ' (hash ' + hash.slice(0, 10) + '…, portfolio value ' + amt(value) + ')', new E.Contract(CFG.reports, ABI.reports, c.fund.runner), 'publish', [c.f.fund, v.per, v.uri, hash, value]]]
      } },
    { id: 'gpkey', tab: 'gp', gp: true, title: 'Move the GP role to a new wallet', lead: 'Step 1 of 2. The new wallet then accepts; until then nothing changes.', btn: 'Propose new key', fields: [F.address('to', 'New GP wallet')],
      why: () => '',
      steps: async (c, v) => [['Proposing ' + short(v.to) + ' as the GP wallet', c.fund, 'proposeGPKey', [v.to]]] },
    { id: 'gpaccept', tab: 'gp', title: 'Accept the GP role', lead: 'Step 2 of 2, from the wallet the GP proposed. The old key loses every right at once.', btn: 'Accept', fields: [],
      show: (d) => !/^0x0+$/.test(d.pendingGP || '0x0'),
      why: (d) => need(!!state.account && (d.pendingGP || '').toLowerCase() === myAddr(), 'Only the proposed wallet can accept.'),
      steps: async (c) => [['Accepting the GP role', c.fund, 'acceptGPKey', []]] }
  )
  // Vault actions. The leader trades in the sub-fund chosen in the top bar.
  const SHARES = (k) => ({ k, ph: '0', type: 'amount', unit: 'shares' })
  const vaultOpen = (d) => { const v = curV(); return !v ? 'Choose a vault.' : v.closed ? 'This vault is closed.' : '' }
  const leaderWhy = (d) => vaultOpen(d) || need(isLeader(), 'Only the leader of this vault can trade it.') || marketOpen(d)
  const redeemParts = (v, a) => {
    const me = v.me
    if (!me || me.shares === 0n || a > me.shares || v.shares === 0n) return null
    const worth = (v.value * a) / v.shares, part = (me.paid * a) / me.shares
    const feeShares = !isLeader() && worth > part ? (a * (((worth - part) * 1000n) / 10000n)) / worth : 0n
    const burned = a - feeShares
    return { feeShares, cash: (v.cash * burned) / v.shares, tokens: v.pos.map((p) => [symOf(p.fund), (p.tokens * burned) / v.shares]).filter((t) => t[1] > 0n) }
  }
  ACTIONS.push(
    { id: 'vcreate', title: 'Open a vault', lead: 'You become its leader. The first deposit is your own money, at least 100 mUSDC.', btn: 'Open vault',
      fields: [F.text('n', 'Name, up to 32 characters'), F.text('ds', 'Description, up to 140 characters'), F.usdc('a', 'First deposit')],
      why: () => need(!!CFG.vaults, 'Vaults are not deployed on this network yet.'),
      steps: async (c, v) => {
        if (!v.n || v.n.length > 32) throw new Error('Give the vault a name of 1 to 32 characters.')
        if (v.ds.length > 140) throw new Error('The description can have up to 140 characters.')
        const k = newCfg(), bad = newCfgProblem(k)
        if (bad) throw new Error(bad)
        if (k.cap > 0n && v.a > k.cap) throw new Error('The first deposit is above the cap you set.')
        const call = state.vfacNew === false ? ['create', [v.n, v.ds, v.a]] : ['createWithConfig', [v.n, v.ds, v.a, [k.ps, k.lm, k.lock, k.prem, k.disc, k.mr, k.mask, k.cap, k.min, k.al, k.hooks, k.pp]]]
        return [await approval(c, c.usdc, CFG.vaults, v.a, 'mUSDC'), ['Opening the vault ' + v.n, c.vf, call[0], call[1]]]
      },
      pre: (d, m, v) => v.a < 100n * U6 ? 'At least 100 mUSDC.' : 'You get about ' + amt(v.a) + ' shares at 1.0000 and become the leader.' },
    { id: 'vincrease', title: 'Add liquidity to a position', optional: true, fields: [F.text('ri'), F.usdc('u'), F.tok('t')],
      why: (d) => vaultOpen(d) || need(isLeader(), 'Only the leader or an agent can add liquidity.'),
      pre: (d, m, x) => { const v = curV(), r = v && v.ranges.find((y) => String(y.pos) === state.vincR); if (!r) return ''
        const fr = vFree(v, r.fund); if ((x.u || 0n) > fr.cash || (x.t || 0n) > fr.tok) return 'More than the vault holds outside its positions: ' + amt(fr.cash) + ' mUSDC, ' + amt(fr.tok) + ' ' + symOf(r.fund) + '.'
        const p = d.marketPrice; return p > r.high ? 'The price is above this range: only mUSDC goes in.' : p < r.low ? 'The price is below this range: only tokens go in.' : 'Around the price: both go in, in the ratio the range needs.' },
      steps: async (c, x) => { const v = curV(), i = v.ranges.findIndex((y) => String(y.pos) === x.ri)
        if (i < 0) throw new Error('That position is gone.')
        if (!x.u && !x.t) throw new Error('Enter an amount of mUSDC, tokens or both.')
        const fr = vFree(v, v.ranges[i].fund)
        if ((x.u || 0n) > fr.cash || (x.t || 0n) > fr.tok) throw new Error('The vault holds only ' + amt(fr.cash) + ' mUSDC and ' + amt(fr.tok) + ' ' + symOf(v.ranges[i].fund) + ' outside its positions.')
        return [['Adding liquidity to NFT #' + x.ri + ' of ' + v.name, c.vault, 'increaseLiquidity', [BigInt(i), x.u || 0n, x.t || 0n]]] } },
    { id: 'vfeesall', title: 'Collect the fees of your vaults', btn: 'Collect', fields: [],
      why: () => { const me = state.account && state.account.toLowerCase(); return need(!!me, 'Connect a wallet.') || need(state.vaults.some((v) => v.leader.toLowerCase() === me && !v.closed && v.ranges.length), 'None of your vaults has a liquidity position.') },
      steps: async (c) => { const me = state.account.toLowerCase(); return state.vaults.filter((v) => v.leader.toLowerCase() === me && !v.closed && v.ranges.length).map((v) => ['Collecting the fees of ' + v.name, new E.Contract(v.addr, ABI.vault, c.vault ? c.vault.runner : c.usdc.runner), 'collectFees', []]) } },
    { id: 'vallow', title: 'Leader: allowlist', btn: 'Save allowlist', fields: [F.text('w'), F.text('on')],
      why: (d) => vaultOpen(d) || need(isLeader(), 'Only the leader can change the allowlist.'),
      steps: async (c, x) => {
        const list = x.w.split(/[\s,;]+/).filter(Boolean)
        for (const a of list) if (!E.isAddress(a)) throw new Error(a + ' is not an address.')
        if (!list.length) throw new Error('Enter at least one address.')
        return [[(x.on === '0' ? 'Removing ' : 'Allowing ') + list.length + ' address' + (list.length > 1 ? 'es' : '') + ' for ' + curV().name, c.vault, 'setAllowed', [list.map((a) => E.getAddress(a)), x.on !== '0']]]
      } },
    { id: 'vdeposit', title: 'Deposit into the selected vault', btn: 'Deposit', fields: [F.usdc('a')],
      chips: [{ l: '1k', v: '1000' }, { l: '10k', v: '10000' }, { l: '50k', v: '50000' }],
      show: () => !!curV(),
      why: (d) => { const v = curV(); return vaultOpen(d) || need(!v || !cfgOf(v).al || isLeader() || !v.me || v.me.allowed !== false, 'This vault takes deposits only from addresses its leader allows.') },
      pre: (d, m, x) => {
        const v = curV(); if (!v || v.issue === 0n) return ''
        const sh = (x.a * U6) / v.issue, c = cfgOf(v)
        if (x.a < c.min) return 'Below this vault\'s minimum deposit of ' + amt(c.min) + ' mUSDC.'
        if (c.cap > 0n && v.value + x.a > c.cap) return 'Above this vault\'s cap: at most ' + amt(c.cap > v.value ? c.cap - v.value : 0n) + ' mUSDC more fit.'
        if (!isLeader() && v.leaderShares * 10000n < (v.shares + sh) * BigInt(c.lm)) return 'Too large: the leader would own less than ' + bp(c.lm) + ' of the vault.'
        return 'About ' + amt(sh) + ' shares at ' + num(v.issue).toFixed(4) + ' · redeemable ' + dur(v.lock) + ' after the deposit'
      },
      steps: async (c, x) => { const v = curV(); return [await approval(c, c.usdc, v.addr, x.a, 'mUSDC'), ['Depositing into ' + v.name, c.vault, 'deposit', [x.a, (((x.a * U6) / v.issue) * 99n) / 100n]]] } },
    { id: 'vredeem', title: 'Withdraw', lead: 'Paid in mUSDC: your fraction of the cash, plus what the sale of your fraction of each position brings in the pool (down to NAV −55%; what the pool does not take comes as tokens).', btn: 'Withdraw', fields: [SHARES('a')],
      chips: [25, 50, 75, 100].map((p) => ({ l: p === 100 ? 'Max' : p + '%', get: () => { const v = curV(); return v && v.me ? E.formatUnits((v.me.shares * BigInt(p)) / 100n, D) : '' } })),
      show: () => !!curV(),
      why: () => { const v = curV(); if (!v) return 'Choose a vault above.'
        if (!v.me || v.me.shares === 0n) return 'This wallet has no shares in this vault.'
        return !v.closed && now() < v.me.unlock ? 'Your deposit unlocks in ' + dur(v.me.unlock - now()) + '.' : '' },
      pre: (d, m, x) => {
        const v = curV(), r = v && redeemParts(v, x.a)
        if (!r) return v && v.me && x.a > v.me.shares ? 'More than this wallet holds (' + amt(v.me.shares) + ' shares).' : ''
        return 'You receive ' + amt(r.cash) + ' mUSDC in cash' + r.tokens.map((t) => ' plus the pool sale of ' + amt(t[1]) + ' ' + t[0]).join('') +
          (r.feeShares > 0n ? ' · ' + amt(r.feeShares) + ' shares go to the leader (10% of your profit)' : '') +
          (isLeader() && !v.closed ? ' · you must keep 5% of the vault' : '')
      },
      steps: async (c, x) => {
        const v = curV()
        const out = await c.vault.redeem.staticCall(x.a, 0).catch((e) => { throw new Error('Blocked by the contract: ' + reason(e)) })
        return [['Withdrawing ' + amt(x.a) + ' shares of ' + v.name + ' for about ' + amt(out) + ' mUSDC', c.vault, 'redeem', [x.a, (out * 99n) / 100n]]]
      } },
    { id: 'vagent', title: 'Leader: agent', lead: 'Let another address trade for the vault. It can do nothing else. Send the same address with 0 in the second field to end it.', btn: 'Set agent', fields: [F.address('g', 'Agent address'), F.text('on', '1 = allow, 0 = end')],
      show: isLeader, why: (d) => vaultOpen(d) || need(isLeader(), 'Only the leader can name agents.'),
      steps: async (c, x) => [[(x.on === '0' ? 'Ending' : 'Allowing') + ' agent ' + short(x.g), c.vault, 'setAgent', [x.g, x.on !== '0']]] },
    { id: 'vbuy', title: 'Leader: buy for the vault', btn: 'Buy now', fields: [F.usdc('a'), Object.assign(F.usdc('p', 'Stop at price (optional)'), { opt: true })],
      show: isLeader, why: leaderWhy,
      pre: (d, m, x) => 'Through Uniswap\'s Universal Router. ' + (bandOf(curV()).freeHi ? (x.p > 0n ? 'Undone whole if it would take the price past ' + usd(x.p) + '. ' : 'No limit: this vault has no band, NAV (' + usd(d.navPerToken) + ') is a reference. ') : 'Undone whole if it would take the price past ' + (x.p > 0n ? usd(x.p) + ' or ' : '') + 'the vault\'s band, NAV +' + bp(cfgOf(curV()).prem) + ' (' + usd((d.navPerToken * bandOf(curV()).hiB) / 10000n) + ').'),
      steps: async (c, x) => { const min = await minOut(c, true, x); return [['Buying ' + c.d.symbol + ' for ' + curV().name + ' (at least ' + amt(min) + ')', c.vault, 'buy', [state.selected, x.a, min, x.p || 0n]]] } },
    { id: 'vsell', title: 'Leader: sell for the vault', btn: 'Sell now', fields: [F.tok('a'), Object.assign(F.usdc('p', 'Stop at price (optional)'), { opt: true })],
      show: isLeader, why: leaderWhy,
      pre: (d, m, x) => 'Through Uniswap\'s Universal Router. ' + (bandOf(curV()).freeLo ? (x.p > 0n ? 'Undone whole if it would take the price below ' + usd(x.p) + '. ' : 'No limit: this vault has no band, NAV (' + usd(d.navPerToken) + ') is a reference. ') : 'Undone whole if it would take the price below ' + (x.p > 0n ? usd(x.p) + ' or ' : '') + 'the vault\'s band, NAV −' + bp(cfgOf(curV()).disc) + ' (' + usd((d.navPerToken * bandOf(curV()).loB) / 10000n) + ').'),
      steps: async (c, x) => { const min = await minOut(c, false, x); return [['Selling ' + c.d.symbol + ' for ' + curV().name + ' (at least ' + amt(min) + ' mUSDC)', c.vault, 'sell', [state.selected, x.a, min, x.p || 0n]]] } },
    { id: 'vaddlp', title: 'Leader: provide liquidity for the vault', optional: true, lead: 'Like a Uniswap LP manager: put vault mUSDC and/or tokens into a v4 pool of a sub-fund\'s token against mUSDC, over the full range or between two prices, in the fund\'s own pool or another fee tier the vault\'s terms allow. NAV is a reference unless the vault was opened with a band.', btn: 'Add range',
      fields: [F.usdc('lo', 'Min price'), F.usdc('hi', 'Max price'), F.usdc('u', 'mUSDC at most'), F.tok('t', 'Tokens at most')],
      show: isLeader, why: leaderWhy,
      pre: (d, m, x) => {
        const v = curV(), bd = bandOf(v), lo = (d.navPerToken * bd.loB) / 10000n, hi = (d.navPerToken * bd.hiB) / 10000n, full = !!state.vfull, pa = lpPoolArg()
        const pTxt = lpSpec() ? ' in the ' + lpTier() + ' pool (pool price ' + lpPrice().toFixed(4) + ')' : ' in the fund\'s pool'
        if (pa > 0n && (cfgOf(v).v1 || !cfgOf(v).pp)) return 'This vault\'s terms keep positions in the fund\'s own pool: choose its fee tier.'
        if (pa >> 48n > 0n && cfgOf(v).pp < 2) return 'A pool with a hook needs the terms "Any pool, hooks too".'
        if (full) return bd.free ? 'Full range' + pTxt + ': liquidity at every price (Uniswap minUsableTick … maxUsableTick); both assets go in at the pool price.' : 'This vault\'s band, ' + bandTxt(v) + ', refuses a full-range position.'
        if (!x.lo || !x.hi) return (bd.free ? 'Any range' + pTxt + ' · NAV ' + usd(d.navPerToken) + ' is a reference' : 'Allowed: ' + (bd.freeLo ? '0' : usd(lo)) + ' to ' + (bd.freeHi ? '∞' : usd(hi))) + ' · the vault holds ' + amt(v.cash) + ' mUSDC'
        if (x.hi <= x.lo) return 'The second price must be higher than the first.'
        if (x.lo < lo || x.hi > hi) return 'Outside this vault\'s band, ' + bandTxt(v) + ': the contract refuses it.'
        const px = E.parseUnits(lpPrice().toFixed(6), D), sp = (lpMeta() || { spacing: 60 }).spacing
        return 'Range ' + usd(x.lo) + '–' + usd(x.hi) + pTxt + ' (' + vsNav(x.lo, d.navPerToken) + ' to ' + vsNav(x.hi, d.navPerToken) + ' vs NAV); ' + (x.hi <= px ? 'below the price: only mUSDC goes in, the range buys as the price falls into it' : x.lo >= px ? 'above the price: only tokens go in, the range sells as the price rises into it' : 'around the price: both go in and it earns fees from the next trade') + '. Prices are rounded to the pool\'s tick spacing of ' + sp + ' (' + ((Math.pow(1.0001, sp) - 1) * 100).toFixed(2) + '% steps).'
      },
      steps: async (c, x) => {
        const full = !!state.vfull, v = curV()
        if (!full && (!x.lo || !x.hi || x.hi <= x.lo)) throw new Error('Set a min price below the max price, or choose Full range.')
        if (!x.u && !x.t) throw new Error('Enter an amount of mUSDC, tokens or both.')
        const lo = full ? 0n : x.lo, hi = full ? E.MaxUint256 : x.hi, pa = lpPoolArg(), tag = (full ? 'full-range ' : '') + 'liquidity position' + (lpSpec() ? ' in the ' + lpTier() + ' pool' : '')
        // Vaults of the first configurable factory take the five-argument form (the fund's pool only).
        if (cfgOf(v).v1 || cfgOf(v).legacy) { if (pa > 0n || full) throw new Error('This vault predates free ranges: only bounded ranges in the fund\'s pool.'); return [['Adding a ' + tag + ' for ' + v.name, c.vault, 'addLiquidity(uint256,uint256,uint256,uint256,uint256)', [state.selected, x.u || 0n, x.t || 0n, lo, hi]]] }
        return [['Adding a ' + tag + ' for ' + v.name, c.vault, 'addLiquidity(uint256,uint256,uint256,uint256,uint256,uint256)', [state.selected, pa, x.u || 0n, x.t || 0n, lo, hi]]]
      } },
    // Create another v4 pool of the pair with a starting price, through Uniswap's PositionManager (anyone may).
    { id: 'vcreatepool', title: 'Create a pool', btn: 'Create pool', fields: [F.usdc('sp', 'Starting price')],
      why: () => need(!!(CFG.uniswap && CFG.uniswap.positionManager), 'Uniswap\'s PositionManager is not configured for this network.') || need(!!lpSpec(), 'Choose a fee tier first.'),
      pre: (d, m, x) => x.sp ? 'Creates ' + esc(d.symbol) + ' / mUSDC ' + lpTier() + ' (tick spacing ' + lpMeta().spacing + (BigInt(lpMeta().hooks) !== 0n ? ', hook ' + short(lpMeta().hooks) : ', no hook') + ') at ' + usd(x.sp) + ' (' + vsNav(x.sp, d.navPerToken) + ' vs NAV). No tokens are needed.' : 'Enter the starting price.',
      steps: async (c, x) => {
        const m = lpMeta(), q = lpSpec(); if (!q) throw new Error('Choose a fee tier first.')
        const pm = new E.Contract(CFG.uniswap.positionManager, ABI.posm, c.usdc.runner)
        return [['Creating the ' + lpTier() + ' pool at ' + usd(x.sp), pm, 'initializePool', [[m.c0, m.c1, q.fee, q.sp, q.hooks || ZERO], sqrtFromPrice(num(x.sp), m.tokenIs0)]]]
      } },
    { id: 'vremovelp', title: 'Remove liquidity', btn: 'Remove', fields: [F.text('ri'), F.text('l')],
      why: () => need(isLeader(), 'Only the leader or an agent can remove liquidity.'),
      steps: async (c, x) => { state.vrm = null; return [['Removing ' + (BigInt(x.l) >= (1n << 127n) ? 'all' : 'part') + ' of range #' + x.ri + ' of ' + curV().name + ' (fees included)', c.vault, 'removeLiquidity', [BigInt(x.ri), BigInt(x.l)]]] } },
    { id: 'vfees', title: 'Collect the vault\'s fees', lead: 'Anyone can move the pool fees the vault\'s ranges have earned into the vault. Deposits and withdrawals do it first anyway.', btn: 'Collect', ghost: true, fields: [],
      show: () => !!curV() && curV().ranges.length > 0, why: vaultOpen,
      steps: async (c) => [['Collecting the fees of ' + curV().name, c.vault, 'collectFees', []]] },
    { id: 'vclose', title: 'Leader: close the vault', lead: 'Possible once every range is removed and every position is sold. Ends trading and deposits; everyone, you included, then withdraws without a lock. This cannot be undone.', btn: 'Close the vault', ghost: true, fields: [],
      show: () => isLeader() && !curV().closed, why: (d) => vaultOpen(d) || need(isLeader(), 'Only the leader can close it.') || need(curV().ranges.length === 0, 'Remove all liquidity ranges first.') || need(curV().pos.every((p) => p.tokens < U6), 'Sell all positions first.'),
      steps: async (c) => [['Closing ' + curV().name, c.vault, 'close', []]] }
  )
  const ACT = Object.fromEntries(ACTIONS.map((a) => [a.id, a]))
  // Slippage as in Uniswap's swaps (amountOutMinimum): the trade is simulated through the vault right before sending,
  // with its NAV limits and the stop, and reverts if it would give less than that minus the tolerance.
  async function minOut(c, buying, x) {
    const sim = await c.vault[buying ? 'buy' : 'sell'].staticCall(state.selected, x.a, 0n, x.p || 0n).catch((e) => { throw new Error('Blocked by the contract: ' + reason(e)) })
    if (sim[0] <= 0n) throw new Error('Blocked: nothing would fill at these limits.')
    return (sim[0] * BigInt(10000 - Math.round(state.vslip * 100))) / 10000n
  }
  const VQ = new Map()
  function vaultSim(buying, amount, stop) {
    const v = curV(); if (!v || !state.account || !amount || amount <= 0n) return null
    const k = [v.addr, state.selected, buying, amount, stop || 0n, state.block].join(':')
    if (VQ.has(k)) return VQ.get(k)
    if (VQ.size > 200) VQ.clear()
    VQ.set(k, undefined)
    read((p) => new E.Contract(v.addr, ABI.vault, p)[buying ? 'buy' : 'sell'].staticCall(state.selected, amount, 0n, stop || 0n, { from: state.account }))
      .then((x) => { VQ.set(k, { out: x[0], used: x[1] }); updateActions() }, (e) => { VQ.set(k, { err: reason(e) }); updateActions() })
    return undefined
  }
  // With a session key, trades go through the trading account; the key holds no funds.
  const SESSION_STEPS = {
    // The account stops a key's trade at NAV plus or minus the session's limits, so a market order can fill only in part.
    // A minimum taken from the unlimited quote would then refuse the whole trade (Slippage); the session's limit is the
    // price protection instead, as for a limit order at that price.
    swapbuy: async (c, v) => [['Buying in the pool via the trading account (up to the session\'s limit ' + usd(sessionStop(c.d, true)) + ')', c.acct, 'buyInPool', [state.selected, v.a, 0n, 0n]]],
    sell: async (c, v) => [['Selling in the pool via the trading account (down to the session\'s limit ' + usd(sessionStop(c.d, false)) + ')', c.acct, 'sellInPool', [state.selected, v.a, 0n, 0n]]],
    limitbuy: async (c, v) => { const w = limitWhy(c.d, v, true); if (w) throw new Error(w); return [['Buying up to ' + usd(v.p) + ' via the trading account', c.acct, 'buyInPool', [state.selected, (v.a * v.p) / U6, 0n, v.p]]] },
    limitsell: async (c, v) => { const w = limitWhy(c.d, v, false); if (w) throw new Error(w); return [['Selling down to ' + usd(v.p) + ' via the trading account', c.acct, 'sellInPool', [state.selected, v.a, 0n, v.p]]] },
    buy: async (c, v) => [['Buying in the primary sale via the trading account', c.acct, 'buyPrimary', [state.selected, v.a]]],
    faucet: async (c) => [['Minting 100,000 test mUSDC to the trading account', c.usdc, 'mint', [c.account, 100000n * U6]]],
    mint: async (c, v) => [['Minting test mUSDC to the trading account', c.usdc, 'mint', [c.account, v.a]]]
  }

  async function approval(c, erc20, spender, amount, label) {
    const cur0 = await erc20.allowance(c.account, spender)
    if (cur0 >= amount) return null
    return ['One-time approval for ' + label, erc20, 'approve', [spender, E.MaxUint256]]
  }

  function fieldsHtml(a) {
    return a.fields.map((f) => '<label class="field' + (f.type === 'amount' ? '' : ' txt') + '"><input data-k="' + f.k + '" placeholder="' + esc(f.ph) + '"' +
      (f.type === 'amount' ? ' inputmode="decimal"' : '') + ' autocomplete="off" spellcheck="false">' +
      (f.unit ? '<span class="unit"' + (f.unit === 'token' ? ' data-unit="token">token' : '>' + f.unit) + '</span>' : '') + '</label>').join('')
  }
  // Action cards in the picker style: each field with its label above, the unit inside, known addresses and
  // common memos as a dropdown that fills the field. The inputs keep data-k, so reading them is unchanged.
  const FX_LAB = { val: 'New portfolio value', rest: 'Remaining portfolio value', sp: 'Starting price', u: 'mUSDC', t: 'Tokens', b: 'Tokens', on: 'Allow (1) or end (0)', g: 'Agent wallet', w: 'Wallet', l: 'Label', ri: 'Range', pos: 'Position number', per: 'Period', n: 'Name', ds: 'Description', memo: 'Memo', p: 'Price' }
  const NEW_FUNDS = { 'Perma Private Credit': 'pCRD', 'Perma Real Estate': 'pRE', 'Perma Infrastructure': 'pINF', 'Perma Hospitality': 'pHOS', 'Perma Venture': 'pVEN', 'Perma Secondaries': 'pSEC', 'Perma Energy Transition': 'pNRG' }
  const FX_MEMO = {
    'newfund.n': Object.keys(NEW_FUNDS),
    deploy: ['Acquisition: ', 'Follow-on investment: ', 'Working capital: ', 'Bridge loan: ', 'Capex: '],
    mark: ['Quarterly valuation', 'Year-end valuation', 'Valuation after audit', 'Impairment: ', 'Write-up after a new round']
  }
  const fxLabel = (f) => { const ph = f.ph || ''
    if (FX_LAB[f.k] && (!ph || ph === '0' || /=/.test(ph) || f.k === 'memo')) return FX_LAB[f.k]
    if (ph && ph !== '0') return ph.split(/,? e\.g\.|: | \(/)[0].replace(/^./, (c) => c.toUpperCase())
    return f.k === 'a' ? (f.unit === 'token' ? 'Tokens' : 'Amount') : FX_LAB[f.k] || f.k }
  const fxPh = (f) => { const ph = f.ph || '', m = /e\.g\. (.*)$/.exec(ph)
    return f.type === 'amount' ? '0' : f.type === 'address' ? '0x…' : m ? m[1] : /: /.test(ph) ? ph.split(': ').slice(1).join(': ') : /=/.test(ph) ? ph : '' }
  function fxHtml(a, chips) {
    return '<div class="fxgrid' + (a.fields.length === 1 ? ' one' : '') + '">' + a.fields.map((f) => {
      const wide = f.type !== 'amount' || a.fields.length === 1
      const pick = f.type === 'address' ? '<span class="fxpick">' + '<select data-fxaddr="' + f.k + '"><option value="">Choose a known wallet or contract…</option></select></span>'
        : (f.k === 'memo' && FX_MEMO[a.id]) || FX_MEMO[a.id + '.' + f.k] ? '<span class="fxpick"><select data-fxmemo="' + f.k + '"><option value="">' + (f.k === 'memo' ? 'Choose a common memo…' : a.id === 'newfund' ? 'Choose a strategy…' : 'Choose a type…') + '</option>' + (FX_MEMO[a.id + '.' + f.k] || FX_MEMO[a.id]).map((m) => '<option value="' + esc(m) + '">' + esc(m.replace(/: $/, ' …')) + '</option>').join('') + '</select></span>' : ''
      return '<label class="pk fx' + (wide ? ' wide' : '') + '"><span>' + esc(fxLabel(f)) + '</span>' + pick + '<span class="fxin"><input data-k="' + f.k + '" placeholder="' + esc(fxPh(f)) + '"' +
        (f.type === 'amount' ? ' inputmode="decimal"' : '') + ' autocomplete="off" spellcheck="false">' + (f.unit ? '<em' + (f.unit === 'token' ? ' data-unit="token">token' : '>' + f.unit) + '</em>' : '') + '</span>' + (f.k === 'a' && chips ? chips : '') + '</label>' }).join('') + '</div>'
  }
  // known addresses for the address dropdowns: your wallet, the GP, modules, earlier sellers, the funds and vaults
  function fxAddrOpts() {
    const d = state.detail, ax = d && d.addons, xs = [], add = (a, l, t) => { if (a && /^0x[0-9a-fA-F]{40}$/.test(a) && !/^0x0+$/.test(a) && !xs.some((x) => x[0].toLowerCase() === a.toLowerCase())) xs.push([a, l, t]) }
    if (state.account) add(state.account, 'Your wallet', 'connected')
    if (d && d.gp) add(d.gp, 'GP wallet', 'manager')
    if (ax) { ax.modules.filter((m) => m.on).forEach((m) => add(m.addr, m.name || 'Module', 'module')); ax.acqs.forEach((x) => add(x.seller, splitName(x.name)[0].split(' · ')[0], 'earlier seller')) }
    if (d && d.deployTo) add(d.deployTo, 'Last deployment recipient', 'deployment')
    ;(state.funds || []).forEach((f) => add(f.fund, 'Fund: ' + f.name, 'PERMA fund'))
    ;(state.vaults || []).forEach((v) => add(v.addr, 'Vault: ' + v.name, 'vault'))
    return xs
  }
  function fxRefresh() {
    const xs = fxAddrOpts(), html = '<option value="">' + (xs.length ? 'Choose a known wallet or contract…' : 'No known address: type it below') + '</option>' + xs.map(([a, l, t]) => '<option value="' + a + '" data-s="' + a + '" data-t="' + esc(t) + '">' + esc(l) + '</option>').join('')
    document.querySelectorAll('select[data-fxaddr]').forEach((s) => { if (s.dataset.h !== html) { const v = s.value; s.innerHTML = html; s.dataset.h = html; s.value = xs.some((x) => x[0] === v) ? v : '' } })
  }
  document.addEventListener('change', (e) => { const t = e.target
    if (!t.dataset || !(t.dataset.fxaddr || t.dataset.fxmemo)) return
    const inp = t.closest('label').querySelector('input[data-k]'); if (!inp || !t.value) return
    inp.value = t.value
    if (t.dataset.fxmemo === 'n' && NEW_FUNDS[t.value]) { const sy = t.closest('[data-a]').querySelector('[data-k="sym"]'); if (sy) { sy.value = NEW_FUNDS[t.value]; sy.dispatchEvent(new Event('input', { bubbles: true })) } }
    if (t.dataset.fxmemo) { inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length) }
    updateActions() })
  function actHtml(a, o) {
    o = o || {}
    const chips = a.chips ? '<div class="chips">' + a.chips.map((c, i) => '<button type="button" class="chip" data-chip="' + i + '">' + c.l + '</button>').join('') + '</div>' : ''
    const cls = 'btn go' + (a.ghost || o.ghost ? ' ghost' : '')
    if (a.inline || o.inline) return '<div class="act" data-a="' + a.id + '">' + fieldsHtml(a) + '<button class="' + cls + ' sm">' + a.btn + '</button>' + (a.pre ? '<p class="note pre"></p>' : '') + '<p class="note why"></p></div>'
    return '<div class="card act" data-a="' + a.id + '"><h3>' + a.title + '</h3>' + (a.lead ? '<p class="lead">' + a.lead + '</p>' : '') + (a.picker ? pickHtml(a.picker) + '<div class="pkraw" hidden>' + fieldsHtml(a) + '</div>' : a.fields.length ? fxHtml(a, chips) : '') + (a.fields.some((f) => f.k === 'a') && !a.picker ? '' : chips) +
      '<p class="note pre"></p><p class="note why"></p><button class="' + cls + '">' + a.btn + '</button></div>'
  }
  const ticks = '<input class="orange" type="range" min="0" max="100" step="1" value="0" aria-label="Share of available balance"><div class="oticks">' +
    [0, 25, 50, 75, 100].map((v) => '<button type="button" data-pct="' + v + '">' + v + ' %</button>').join('') + '</div>'
  const ofield = (k, label, unit) => '<label class="ofield"><span>' + label + '</span><input data-k="' + k + '" inputmode="decimal" autocomplete="off" placeholder="0.00"><em' + (unit ? '>' + unit : ' data-unit="token">token') + '</em></label>'
  const orderForm = (id, label, unit, priced) => '<div class="oform" data-a="' + id + '">' + (priced ? ofield('p', 'Limit price', 'mUSDC') : '') + ofield('a', label, unit) + ticks + '<div class="oquote"></div><p class="qwarn why"></p><button class="ogo go ' + (/sell/.test(id) ? 's' : 'b') + '">' + (/sell/.test(id) ? 'Sell' : 'Buy') + ' <span data-unit="token">token</span></button></div>'

  // >>> Govern pickers: choose company, sector, deal, seller and price (acquisitions) or the module (modules)
  // instead of typing. The choices fill the fields below them, which stay editable. The deal pipeline is the GP's
  // own list, kept in this browser; the examples are fictitious and have no seller until one is chosen.
  const SECTORS = ['Hospitality', 'Real estate', 'Agriculture', 'Food & beverage', 'Healthcare', 'Software', 'Industrial', 'Consumer', 'Services', 'Energy', 'Other']
  const DEALS = [['addon', 'Add-on', 'bolted onto a company the fund owns'], ['platform', 'Platform', 'a new stand-alone holding'], ['stake', 'Minority stake', 'a share, not control']]
  const DEAL_INFO = {
    platform: ['The fund buys a company as a new stand-alone holding: the base that later deals build on.',
      'Usually the first and larger deal in a sector or region. It brings management, systems and a brand that add-ons can use.',
      'Holders should look at: the management staying on, the price against earnings (price / EBITDA), and room to grow by add-ons.'],
    addon: ['The fund buys a smaller company and merges it into one it already owns.',
      'Value comes from synergies: shared management, purchasing, booking or IT; often bought at a lower multiple than the platform.',
      'Holders should look at: how it fits the platform, the cost savings named, and the integration effort.'],
    stake: ['The fund buys a share of a company, without control.',
      'Less money at risk and the current owners stay in charge; the fund has limited say and depends on their decisions.',
      'Holders should look at: the share bought, rights agreed (board seat, veto, exit), and how the stake can be sold later.']
  }
  const PIPE_EX = [
    { name: 'Hotel am Markt GmbH', sector: 'Hospitality', city: 'Marburg', ask: 1500000, rev: 2100000, ebitda: 310000, ni: 140000, debt: 600000, staff: 28, yr: 2025, desc: '42-room city hotel on the market square with a small restaurant; owner retiring, no successor.', ex: true },
    { name: 'Landgasthof Lahnblick', sector: 'Hospitality', city: 'Gießen', ask: 900000, rev: 1200000, ebitda: 160000, ni: 70000, debt: 250000, staff: 14, yr: 2025, desc: 'Country inn with 18 rooms and a terrace on the Lahn; strong weekend and event business.', ex: true },
    { name: 'Bio-Hof Ohmtal', sector: 'Agriculture', city: 'Kirchhain', ask: 650000, rev: 820000, ebitda: 120000, ni: 55000, debt: 180000, staff: 9, yr: 2025, desc: 'Organic farm with 60 ha, farm shop and supply contracts with regional grocers.', ex: true },
    { name: 'Pflegezentrum Burgwald', sector: 'Healthcare', city: 'Frankenberg', ask: 2200000, rev: 3400000, ebitda: 420000, ni: 190000, debt: 1100000, staff: 55, yr: 2025, desc: 'Care home with 70 places, fully occupied, waiting list; building owned.', ex: true },
    { name: 'Rechenwerk Software GmbH', sector: 'Software', city: 'Frankfurt', ask: 1200000, rev: 900000, ebitda: 210000, ni: 150000, debt: 0, staff: 11, yr: 2025, desc: 'Billing software for small hotels and restaurants; about 400 subscription customers.', ex: true }
  ]
  const pipeGet = () => { try { return JSON.parse(store.get('perma.pipeline') || '[]') } catch (e) { return [] } }
  const pipeAll = () => pipeGet().concat(PIPE_EX.filter((x) => !pipeGet().some((y) => y.name === x.name)))
  const PK = { acq: { co: '', oname: '', sec: '', deal: '', plat: '', sel: '', px: '', desc: '', descAuto: true, fin: {}, finAuto: true }, mod: { kind: 'vault', item: '' } }
  // a styled dropdown over a native select: the select keeps the value and fires change, the button and list show it
  const ddOnly = (p, opts) => '<div class="dd"><select class="ddnat" data-p="' + p + '" tabindex="-1" aria-hidden="true">' + opts + '</select><button type="button" class="ddbtn" data-dd aria-haspopup="listbox"></button></div>'
  const sel = (p, label, opts, help) => '<div class="pk"><span>' + label + '</span>' + ddOnly(p, opts) + (help ? '<small class="pkhelp">' + help + '</small>' : '') + '</div>'
  const SEC_HUE = { Hospitality: 32, 'Real estate': 210, Agriculture: 105, 'Food & beverage': 12, Healthcare: 350, Software: 265, Industrial: 190, Consumer: 300, Services: 160, Energy: 52, Other: 0 }
  function pickHtml(kind) {
    if (kind === 'acq') return '<div class="pick" data-pick="acq">' +
      '<div class="pkrow">' + sel('co', 'Company', '') + sel('sec', 'Sector', '') + '</div>' +
      '<div class="pkcard" data-pcard hidden></div>' +
      '<label class="pk pkdescw"><span>What the company does <em data-pdesccnt></em></span><textarea data-pdesc rows="3" maxlength="400" placeholder="Business, size, location, why it is for sale and why it fits the fund. Holders read this in the vote."></textarea></label>' +
      '<details class="pkfin" open><summary><span>Financial metrics</span><small>last full year · in mUSDC · 2.1m and 310k work</small></summary><div class="pkrow pk3">' +
        [['rev', 'Revenue'], ['ebitda', 'EBITDA'], ['ni', 'Net income'], ['debt', 'Net debt'], ['staff', 'Employees'], ['yr', 'Fiscal year']].map(([k, l]) => '<label class="pk"><span>' + l + '</span><input data-pfin="' + k + '" inputmode="decimal" placeholder="' + (k === 'yr' ? '2025' : k === 'staff' ? '0' : '0') + '" autocomplete="off"></label>').join('') +
        '</div><div data-pfinout></div><small class="pkhelp">Prefilled from the pipeline. They go into the proposal, so holders see the figures and the multiples the price implies.</small></details>' +
      '<div class="pkrow pkother" hidden><label class="pk"><span>Company name</span><input data-pother placeholder="Name of the company" autocomplete="off" spellcheck="false"></label><div class="pk"><span>&nbsp;</span><small class="pkhelp">To keep it for next time, add it to the pipeline below.</small></div></div>' +
      '<div class="pkrow"><div class="pk"><span>Deal</span><div class="pkseg" role="group">' + DEALS.map(([k, l, t]) => '<button type="button" data-pdeal="' + k + '" title="' + esc(t) + '">' + l + '</button>').join('') + '</div></div>' +
        '<div class="pk pkplat"><span>Bolt onto</span>' + ddOnly('plat', '') + '<small class="pkhelp" data-pplathelp></small></div></div>' +
      '<div class="pkdeal" data-pdealhelp></div>' +
      '<div class="pkrow"><div class="pk"><span>Share in the company</span>' + ddOnly('pct', '') + '<label class="pkamt" data-ppctin hidden><input class="pkin" data-ppct inputmode="decimal" placeholder="e.g. 35" autocomplete="off"><em>%</em></label><small class="pkhelp" data-ppcthelp></small></div><div class="pk"><span>&nbsp;</span><small class="pkhelp">The price buys this share of the company. The figures below show what that implies for the whole company.</small></div></div>' +
      '<div class="pkrow">' + '<div class="pk"><span>Seller wallet</span>' + ddOnly('sel', '') + '<input class="pkin" data-pmirror="to" placeholder="0x… wallet that receives the price" autocomplete="off" spellcheck="false" hidden>' + '<small class="pkhelp">Receives the price when the GP closes the deal. Holders see it in the vote.</small></div>' +
        '<div class="pk"><span>Price</span>' + ddOnly('px', '') + '<label class="pkamt" hidden>' + '<input class="pkin" data-pmirror="a" placeholder="0" autocomplete="off" spellcheck="false" inputmode="decimal">' + '<em>mUSDC</em></label><small class="pkhelp" data-ppxhelp></small></div></div>' +
      '<details class="pknew"><summary>Add a company to the pipeline</summary><div class="pkrow">' +
        '<label class="pk"><span>Name</span><input data-pn="name" placeholder="Company name" autocomplete="off"></label>' + sel('nsec', 'Sector', SECTORS.map((x) => opt(x, x, false, '', '', SEC_HUE[x])).join('')) + '</div><div class="pkrow">' +
        '<label class="pk"><span>City</span><input data-pn="city" placeholder="City" autocomplete="off"></label><label class="pk"><span>Asking price (mUSDC)</span><input data-pn="ask" inputmode="decimal" placeholder="0" autocomplete="off"></label></div>' +
        '<label class="pk"><span>Short description</span><textarea data-pn="desc" rows="2" placeholder="What the company does, why it is for sale…"></textarea></label><div class="pkrow pk3">' +
        '<label class="pk"><span>Revenue / year</span><input data-pn="rev" inputmode="decimal" placeholder="0" autocomplete="off"></label><label class="pk"><span>EBITDA / year</span><input data-pn="ebitda" inputmode="decimal" placeholder="0" autocomplete="off"></label><label class="pk"><span>Employees</span><input data-pn="staff" inputmode="numeric" placeholder="0" autocomplete="off"></label></div>' +
        '<label class="pk"><span>Seller wallet</span><input data-pn="seller" placeholder="0x… (optional)" autocomplete="off" spellcheck="false"></label>' +
        '<div class="pkbtns"><button type="button" class="btn sm" data-pnsave>Save to pipeline</button><button type="button" class="btn sm ghost" data-pndel>Remove the chosen company</button></div></details>' +
      '<div class="pksum" data-psum></div></div>'
    return '<div class="pick" data-pick="mod"><div class="pkrow">' + sel('kind', 'Type', [['vault', 'Vault of this umbrella'], ['fund', 'Another PERMA fund'], ['custom', 'Other contract']].map(([k, l]) => '<option value="' + k + '">' + l + '</option>').join('')) + sel('item', 'Module', '') + '</div>' +
      '<div class="pkrow pkcustom" hidden><label class="pk"><span>Contract address</span>' + '<input class="pkin" data-pmirror="to" placeholder="0x…" autocomplete="off" spellcheck="false">' + '</label><label class="pk"><span>Name</span>' + '<input class="pkin" data-pmirror="memo" placeholder="e.g. Credit sleeve" autocomplete="off" spellcheck="false">' + '</label></div>' +
      '<div class="pksum" data-psum></div></div>'
  }
  const opt = (v, l, on, sub, tag, hue) => '<option value="' + esc(v) + '"' + (on ? ' selected' : '') + (sub ? ' data-s="' + esc(sub) + '"' : '') + (tag ? ' data-t="' + esc(tag) + '"' : '') + (hue != null ? ' data-h="' + hue + '"' : '') + '>' + esc(l) + '</option>'
  const setOpts = (el, html) => { if (el && el.dataset.h !== html) { el.innerHTML = html; el.dataset.h = html } }
  function pickRefresh() {
    const d = state.detail
    document.querySelectorAll('[data-pick="acq"]').forEach((box) => {
      const P = PK.acq, pipe = pipeAll(), ax = d && d.addons
      setOpts(box.querySelector('[data-p="co"]'), opt('', 'Choose a company…', !P.co) + pipe.map((c) => opt(c.name, c.name, P.co === c.name, [c.city, c.sector].filter(Boolean).join(' · '), c.ex ? 'example' : c.ask ? 'asks ' + fM(c.ask) : '', SEC_HUE[c.sector])).join('') +
        opt('__other', 'Another company', P.co === '__other', 'type its name in the field below'))
      setOpts(box.querySelector('[data-p="sec"]'), opt('', 'Choose a sector…', !P.sec) + SECTORS.map((x) => opt(x, x, P.sec === x, '', '', SEC_HUE[x])).join(''))
      box.querySelector('.pkother').hidden = P.co !== '__other'
      pickCard(box, pipe.find((c) => c.name === P.co))
      const ta = box.querySelector('[data-pdesc]'); if (ta !== document.activeElement && ta.value !== P.desc) ta.value = P.desc
      box.querySelectorAll('[data-pfin]').forEach((x) => { const v = P.fin[x.dataset.pfin]; const t = v == null ? '' : String(v); if (x !== document.activeElement && x.value !== t) x.value = t })
      const fo = box.querySelector('[data-pfinout]'), fh = finHtml(P.fin, P.px && P.px !== '__type' ? Number(P.px.split(':')[1]) / 1e6 : Number((box.closest('[data-a]').querySelector('.pkraw [data-k="a"]') || {}).value) || 0)
      if (fo.dataset.h !== fh) { fo.innerHTML = fh; fo.dataset.h = fh }
      box.querySelector('[data-pdesccnt]').textContent = P.desc.length ? P.desc.length + ' / 400' : 'shown to holders'
      const plats = ax ? [...new Set(ax.acqs.map((a) => a.name.split(' · ')[0]))] : []
      // an add-on attaches to a company the fund owns: with none yet, the first deal is a platform
      if (!P.dealSet || (P.deal === 'addon' && !plats.length)) P.deal = plats.length ? 'addon' : 'platform'
      box.querySelectorAll('[data-pdeal]').forEach((b) => { const off = b.dataset.pdeal === 'addon' && !plats.length
        b.setAttribute('aria-pressed', String(b.dataset.pdeal === P.deal)); b.disabled = off; b.title = off ? 'The fund owns no company yet: an add-on needs one to attach to' : DEALS.find((x) => x[0] === b.dataset.pdeal)[2] })
      const di = DEAL_INFO[P.deal] || ['', '', ''], dh = '<b>' + esc(di[0]) + '</b><span>' + esc(di[1]) + '</span><span class="pkchk">' + esc(di[2]) + '</span>'
      const dhel = box.querySelector('[data-pdealhelp]'); if (dhel.dataset.h !== dh) { dhel.innerHTML = dh; dhel.dataset.h = dh }
      const platWrap = box.querySelector('.pkplat'), platEl = box.querySelector('[data-p="plat"]')
      platWrap.classList.toggle('off', P.deal !== 'addon')
      setOpts(platEl, plats.length ? opt('', 'Choose the company it joins…', !P.plat) + plats.map((x) => opt(x, x, P.plat === x, 'owned by the fund')).join('') : opt('', 'No company owned yet', true))
      platEl.disabled = P.deal !== 'addon' || !plats.length
      box.querySelector('[data-pplathelp]').textContent = P.deal === 'addon' ? 'The company this one is merged into.' : plats.length ? 'Only for an add-on.' : 'Add-ons become possible once the fund owns a company.'
      const co = pipe.find((c) => c.name === P.co), sellers = []
      if (co && co.seller) sellers.push([co.seller, 'Seller of ' + co.name, 'from the pipeline'])
      if (ax) for (const a of ax.acqs) if (!sellers.some((x) => x[0].toLowerCase() === a.seller.toLowerCase())) sellers.push([a.seller, a.name.split(' · ')[0], 'earlier seller'])
      if (d && d.gp && !sellers.some((x) => x[0].toLowerCase() === d.gp.toLowerCase())) sellers.push([d.gp, 'Closing account: the GP wallet', 'GP pays the seller off-chain'])
      setOpts(box.querySelector('[data-p="sel"]'), opt('', 'Choose who receives the price…', !P.sel) + sellers.map(([a, l, t]) => opt(a, l, P.sel === a, a, t)).join('') + opt('__type', 'Another wallet', P.sel === '__type', 'type the address in the field below'))
      // price: asking price or a share of the fund's free vault cash, with the amount shown; or typed
      const free = d ? d.freeCash : 0n, px = []
      if (co && co.ask) px.push(['ask', 'Asking price', BigInt(Math.round(co.ask)) * U6])
      for (const pc of [5, 10, 25, 50]) px.push(['p' + pc, pc + '% of free cash', (free * BigInt(pc)) / 100n])
      px.push(['all', 'All free cash', free])
      const tagOf = (v) => free === 0n ? 'no free cash yet' : v > free ? 'above free cash' : ''
      // share bought: all of it for a platform or an add-on by default, a minority for a minority stake
      if (P.fin.pct == null || (!P.pctSet && P.pctDeal !== P.deal)) { P.fin.pct = P.deal === 'stake' ? 25 : 100; P.pctDeal = P.deal }
      const PCTS = [[100, 'All of it', 'full ownership'], [75, '75%', 'majority, can block some decisions alone'], [51, '51%', 'majority: control'], [49, '49%', 'minority'], [33, '33%', 'minority'], [25, '25%', 'minority'], [10, '10%', 'small minority']]
      const pcv = P.fin.pct, known = PCTS.some((x) => x[0] === pcv), pcSel = P.pctOther ? '__type' : known ? String(pcv) : '__type'
      setOpts(box.querySelector('[data-p="pct"]'), PCTS.map(([v, l, sub]) => opt(String(v), l, pcSel === String(v), sub, P.deal === 'stake' && v >= 50 ? 'not a minority' : P.deal !== 'stake' && v < 50 ? 'not control' : '')).join('') + opt('__type', 'Another share', pcSel === '__type', 'type it below'))
      box.querySelector('[data-ppctin]').hidden = pcSel !== '__type'
      const pin = box.querySelector('[data-ppct]'); if (pin !== document.activeElement && pcSel === '__type' && !known && pin.value !== String(pcv || '')) pin.value = pcv || ''
      box.querySelector('[data-ppcthelp]').textContent = P.deal === 'stake' && pcv >= 50 ? 'A minority stake is below 50%: with this share the fund gets control.' : P.deal !== 'stake' && pcv < 50 ? 'Below 50% the fund has no control: choose Minority stake for this.' : pcv >= 100 ? 'The fund owns the whole company.' : pcv >= 50 ? 'The fund controls the company; other owners keep ' + (100 - pcv) + '%.' : 'The fund holds a share; the other owners stay in charge.'
      setOpts(box.querySelector('[data-p="px"]'), opt('', 'Choose a price…', !P.px) + px.map(([k, l, v]) => opt(k + ':' + v, l, P.px.split(':')[0] === k, amt(v) + ' mUSDC', tagOf(v))).join('') +
        opt('__type', 'Another amount', P.px === '__type', 'type it in the field below'))
      const ph = box.querySelector('[data-ppxhelp]'); if (ph) ph.textContent = free === 0n ? 'The fund has no free vault cash yet: it comes with the closed sale.' : 'Free vault cash: ' + amt(free) + ' mUSDC. A vote can ask for at most this.'
    })
    document.querySelectorAll('[data-pick="mod"]').forEach((box) => {
      const P = PK.mod, it = box.querySelector('[data-p="item"]')
      if (!P.touched && P.kind === 'vault' && !(state.vaults || []).length && state.funds.length > 1) P.kind = 'fund'
      const ks = box.querySelector('[data-p="kind"]'); if (ks.value !== P.kind) ks.value = P.kind
      const items = P.kind === 'vault' ? (state.vaults || []).map((v) => [v.addr, 'Vault: ' + v.name]) : P.kind === 'fund' ? state.funds.filter((f, i) => i !== state.selected).map((f) => [f.fund, 'Fund: ' + f.name]) : []
      setOpts(it, items.length ? opt('', 'Choose…', !P.item) + items.map(([a, l]) => opt(a, l, P.item === a, a)).join('') : opt('', P.kind === 'custom' ? 'Type the address and name below' : 'None available', true))
      it.disabled = !items.length
    })
    document.querySelectorAll('[data-pick]').forEach(pickSum)
    ddSync()
  }
  // a short profile of the chosen company: description and key figures from the pipeline
  function pickCard(box, c) {
    const el = box.querySelector('[data-pcard]'); if (!el) return
    if (!c) { el.hidden = true; el.dataset.h = ''; return }
    const f = (l, v) => v ? '<div class="pkf"><span>' + l + '</span><b>' + v + '</b></div>' : ''
    const mult = c.ask && c.ebitda ? (c.ask / c.ebitda).toFixed(1) + '×' : '', margin = c.rev && c.ebitda ? Math.round((c.ebitda / c.rev) * 100) + '%' : ''
    const h = '<div class="pkch"><i class="dddot" style="--h:' + (SEC_HUE[c.sector] != null ? SEC_HUE[c.sector] : 0) + '"></i><b>' + esc(c.name) + '</b><span>' + esc([c.city, c.sector].filter(Boolean).join(' · ')) + '</span>' +
        (c.ex ? '<em class="ddtag">example · fictitious</em>' : '<em class="ddtag">your pipeline</em>') + '</div>' +
      (c.desc ? '<p class="pkdesc">' + esc(c.desc) + '</p>' : '<p class="pkdesc none">No description yet. Add one by saving the company to the pipeline again.</p>') +
      '<div class="pkfs">' + f('Asking price', c.ask ? fM(c.ask) : '') + f('Asking / EBITDA', mult) + f('Seller wallet', c.seller ? short(c.seller) : '') + '</div>'
    if (el.dataset.h !== h) { el.innerHTML = h; el.dataset.h = h }
    el.hidden = false
  }
  // what holders will vote on, built from the choices (the action's own fields hold the values)
  function pickSum(box) {
    const row = box.closest('[data-a]'), raw = (k) => { const el = row.querySelector('.pkraw [data-k="' + k + '"]'); return el ? el.value.trim() : '' }
    const acq = box.dataset.pick === 'acq'
    if (acq) {
      box.querySelector('[data-pmirror="to"]').hidden = PK.acq.sel !== '__type'
      box.querySelector('[data-pmirror="a"]').closest('.pkamt').hidden = PK.acq.px !== '__type'
    } else box.querySelector('.pkcustom').hidden = PK.mod.kind !== 'custom'
    const [name, desc0] = splitName(raw('memo')), [desc, fin] = parseDesc(desc0), to = raw('to'), a = raw('a'), okTo = E.isAddress(to), parts = name.split(' · ')
    const line = (l, v, ok) => '<div class="pksl"><span>' + l + '</span><b class="' + (ok ? '' : 'miss') + '">' + v + '</b></div>'
    const h = '<div class="pksh"><span>Holders vote on</span>' + (acq ? '<em>' + esc(DEALS.find((x) => x[0] === PK.acq.deal) ? DEALS.find((x) => x[0] === PK.acq.deal)[1] : '') + '</em>' : '<em>module</em>') + '</div>' +
      '<div class="pkst">' + (name ? esc(parts[0]) + parts.slice(1).map((x) => ' <span class="pill">' + esc(x) + '</span>').join('') : '<i>' + (acq ? 'Choose or name a company' : 'Choose a module') + '</i>') + '</div>' +
      (acq ? (desc ? '<p class="pksd">' + esc(desc) + '</p>' : '<p class="pksd none">No description: holders see only the name.</p>') + (fin && Object.keys(fin).length ? finHtml(fin, Number(a) || 0) : '<p class="pksd none">No financial metrics.</p>') : '') +
      (acq ? line('Price', a && Number(a) > 0 ? esc(Number(a).toLocaleString('en-US', { maximumFractionDigits: 6 })) + ' mUSDC' : 'not chosen', a && Number(a) > 0) : '') +
      line(acq ? 'Paid to' : 'Contract', okTo ? esc(to.slice(0, 8) + '…' + to.slice(-6)) : to ? 'not a valid address' : 'not chosen', okTo)
    const el = box.querySelector('[data-psum]'); if (el.dataset.h !== h) { el.innerHTML = h; el.dataset.h = h }
  }
  document.addEventListener('input', (e) => { const t = e.target; if (!t.dataset || !t.dataset.pmirror) return
    const box = t.closest('[data-pick]'), raw = box.closest('[data-a]').querySelector('.pkraw [data-k="' + t.dataset.pmirror + '"]'); if (raw) raw.value = t.value
    if (box.dataset.pick === 'mod' && t.dataset.pmirror === 'memo') {}
    pickSum(box); updateActions() })
  // >>> styled dropdowns: docs/dropdowns.js upgrades every select on the page; the pickers call its sync
  const ddSync = () => { if (window.PermaDD) window.PermaDD.sync() }
  // the chosen values fill the action's own fields
  function pickApply(box) {
    const row = box.closest('[data-a]'), put = (k, v) => { const el = row.querySelector('[data-k="' + k + '"]'); if (el && v != null) el.value = v }
    if (box.dataset.pick === 'acq') {
      const P = PK.acq, co = pipeAll().find((c) => c.name === P.co)
      if (co && !P.sec) P.sec = co.sector || ''
      const name = co ? co.name : P.co === '__other' ? P.oname.trim() : ''
      const deal = P.deal === 'addon' ? (P.plat ? 'add-on to ' + P.plat : 'add-on') : P.deal === 'stake' ? 'minority stake' : 'platform'
      const ds = (P.desc || '').replace(/\s+/g, ' ').replace(/ \| /g, ' / ').trim()
      const ft = finText(P.fin), tail = [ds, ft === '{}' ? '' : ft].filter(Boolean).join(' ')
      if (name) put('memo', [name, P.sec, deal].filter(Boolean).join(' · ') + (tail ? ' | ' + tail : ''))
      if (P.sel && P.sel !== '__type') put('to', P.sel)
      if (P.sel === '__type' && P.changed === 'sel') { put('to', ''); const m = box.querySelector('[data-pmirror="to"]'); m.value = ''; setTimeout(() => m.focus(), 0) }
      if (P.px && P.px !== '__type') put('a', E.formatUnits(BigInt(P.px.split(':')[1]), D))
      if (P.px === '__type' && P.changed === 'px') { put('a', ''); const m = box.querySelector('[data-pmirror="a"]'); m.value = ''; setTimeout(() => m.focus(), 0) }
      P.changed = ''
    } else {
      const P = PK.mod, it = (P.kind === 'vault' ? (state.vaults || []).map((v) => [v.addr, 'Vault: ' + v.name]) : state.funds.map((f) => [f.fund, 'Fund: ' + f.name])).find((x) => x[0] === P.item)
      if (it) { put('to', it[0]); put('memo', it[1]) }
    }
    pickRefresh(); updateActions()
  }
  // 2.1m, 310k, 1,200,000 and 1.2 million all read as numbers
  const numIn = (v) => { const t = String(v || '').trim().toLowerCase().replace(/[\s_]/g, '').replace(/,(?=\d{3}(\D|$))/g, '').replace(',', '.'); const m = /^(-?[\d.]+)(k|m|mio|million|mn|bn|b)?$/.exec(t); if (!m) return null
    const x = Number(m[1]) * ({ k: 1e3, m: 1e6, mio: 1e6, million: 1e6, mn: 1e6, b: 1e9, bn: 1e9 }[m[2]] || 1); return isFinite(x) ? x : null }
  document.addEventListener('input', (e) => { const t = e.target; if (!t.dataset || !t.hasAttribute('data-ppct')) return
    const v = Number(String(t.value).replace(',', '.').replace('%', '')); if (isFinite(v) && v > 0 && v <= 100) PK.acq.fin.pct = Math.round(v * 100) / 100
    PK.acq.pctSet = true; pickApply(t.closest('[data-pick]')) })
  document.addEventListener('input', (e) => { const t = e.target; if (!t.dataset || !t.dataset.pfin) return
    const k = t.dataset.pfin, v = numIn(t.value); if (v == null) delete PK.acq.fin[k]; else PK.acq.fin[k] = k === 'yr' || k === 'staff' ? Math.round(v) : v
    PK.acq.finAuto = false; pickApply(t.closest('[data-pick]')) })
  document.addEventListener('input', (e) => { const t = e.target; if (!t.hasAttribute || !t.hasAttribute('data-pdesc')) return
    PK.acq.desc = t.value; PK.acq.descAuto = false; document.querySelectorAll('[data-pdesc]').forEach((x) => { if (x !== t) x.value = t.value }); pickApply(t.closest('[data-pick]')) })
  document.addEventListener('input', (e) => { const t = e.target; if (!t.hasAttribute || !t.hasAttribute('data-pother')) return
    PK.acq.oname = t.value; document.querySelectorAll('[data-pother]').forEach((x) => { if (x !== t) x.value = t.value }); pickApply(t.closest('[data-pick]')) })
  document.addEventListener('change', (e) => {
    const t = e.target, box = t.closest && t.closest('[data-pick]'); if (!box || !t.dataset.p || t.dataset.p === 'nsec') return
    const P = PK[box.dataset.pick]; P[t.dataset.p] = t.value; P.touched = true; P.changed = t.dataset.p
    if (t.dataset.p === 'co') { const co = pipeAll().find((c) => c.name === t.value); P.sec = co ? co.sector || '' : P.sec; P.sel = co && co.seller ? co.seller : ''
      if (P.descAuto || !P.desc) { P.desc = co && co.desc ? co.desc : ''; P.descAuto = true }
      if (P.finAuto || !Object.keys(P.fin).length) { P.fin = { pct: P.fin.pct }; if (co) for (const k of ['rev', 'ebitda', 'ni', 'debt', 'staff', 'yr']) if (co[k] != null && co[k] !== '' && co[k] !== 0) P.fin[k] = co[k]; P.finAuto = true }
      if (/^ask:/.test(P.px)) P.px = co && co.ask ? 'ask:' + BigInt(Math.round(co.ask)) * U6 : ''
      if (t.value === '__other') setTimeout(() => { const i = box.querySelector('[data-pother]'); if (i) i.focus() }, 0) }
    if (t.dataset.p === 'kind') P.item = ''
    if (t.dataset.p === 'pct') { P.pctSet = true; P.pctOther = t.value === '__type'; if (t.value !== '__type') P.fin.pct = Number(t.value); else { box.querySelectorAll('[data-ppct]').forEach((i) => { i.value = '' }); setTimeout(() => { const i = box.querySelector('[data-ppct]'); if (i) i.focus() }, 0) } }
    pickApply(box)
  })
  document.addEventListener('click', (e) => {
    const t = e.target.closest && e.target.closest('[data-pdeal],[data-ppxv],[data-pnsave],[data-pndel]'); if (!t) return
    const box = t.closest('[data-pick]'), row = box.closest('[data-a]')
    if (t.dataset.pdeal) { if (t.disabled) return; PK.acq.deal = t.dataset.pdeal; PK.acq.dealSet = true; return pickApply(box) }
    if (t.dataset.ppxv) { const el = row.querySelector('[data-k="a"]'); el.value = E.formatUnits(BigInt(t.dataset.ppxv), D); updateActions(); return }
    if (t.hasAttribute('data-pndel')) { const n = PK.acq.co; store.set('perma.pipeline', JSON.stringify(pipeGet().filter((c) => c.name !== n))); PK.acq.co = ''; return pickApply(box) }
    const g = (k) => (box.querySelector('[data-pn="' + k + '"]').value || '').trim(), name = g('name'), seller = g('seller'), ask = Number(g('ask').replace(/[,\s_]/g, ''))
    if (!name) return log('Give the company a name.', true)
    if (seller && !E.isAddress(seller)) return log('"' + seller + '" is not a valid address.', true)
    const n = (k) => { const x = Number(g(k).replace(/[,\s_]/g, '')); return isFinite(x) && x > 0 ? x : 0 }
    const c = { name, sector: box.querySelector('[data-p="nsec"]').value, city: g('city'), ask: isFinite(ask) && ask > 0 ? ask : 0, seller: seller ? E.getAddress(seller) : '', desc: g('desc'), rev: n('rev'), ebitda: n('ebitda'), staff: Math.round(n('staff')) }
    store.set('perma.pipeline', JSON.stringify(pipeGet().filter((x) => x.name !== name).concat([c])))
    box.querySelectorAll('[data-pn]').forEach((x) => { x.value = '' }); box.querySelector('.pknew').open = false
    PK.acq.co = name; PK.acq.sec = c.sector; PK.acq.sel = c.seller; pickApply(box)
  })

  // Govern: everything a holder, the GP or anyone can do about a fund, picked from one list
  const GI = {
    vote: '<path d="M4 12.5l5 5L20 6.5"/>',
    pass: '<circle cx="12" cy="12" r="8.5"/><path d="M8.2 12.3l2.6 2.6 5-5.2"/>',
    unlock: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 7.6-1.7"/>',
    shield: '<path d="M12 3l7.5 3v5.5c0 4.6-3.2 8-7.5 9.5-4.3-1.5-7.5-4.9-7.5-9.5V6z"/><path d="M9 12h6"/>',
    plus: '<circle cx="12" cy="12" r="8.5"/><path d="M12 8v8M8 12h8"/>',
    loop: '<path d="M4.5 12a7.5 7.5 0 0 1 12.8-5.3L20 9.4"/><path d="M20 4.5v4.9h-4.9"/><path d="M19.5 12a7.5 7.5 0 0 1-12.8 5.3L4 14.6"/><path d="M4 19.5v-4.9h4.9"/>',
    flame: '<path d="M12 21c-3.9 0-6.5-2.6-6.5-6.1 0-3.4 2.4-5.4 3.6-8.4 1 1.9 2 2.7 3.2 3.3.3-2.4 1.3-4.5 3-6.3.6 3.5 3.2 5.6 3.2 10 0 4.4-2.8 7.5-6.5 7.5z"/>',
    tag: '<path d="M3.5 12.6V4.5h8.1l8.9 8.9-8.1 8.1z"/><circle cx="8" cy="9" r="1.4"/>',
    key: '<circle cx="8" cy="15" r="4"/><path d="M11 12l9-9M16.5 6.5l2.5 2.5M14 9l2 2"/>',
    coins: '<ellipse cx="12" cy="6.5" rx="7" ry="2.8"/><path d="M5 6.5v5c0 1.6 3.1 2.8 7 2.8s7-1.2 7-2.8v-5"/><path d="M5 11.5v5c0 1.6 3.1 2.8 7 2.8s7-1.2 7-2.8v-5"/>',
    cal: '<rect x="4" y="5.5" width="16" height="15" rx="2.5"/><path d="M8 3.5v4M16 3.5v4M4 10.5h16"/>',
    hand: '<path d="M7 11.5V6.8a1.6 1.6 0 0 1 3.2 0V11M10.2 10.5V5.3a1.6 1.6 0 0 1 3.2 0v5.2M13.4 10.7V6.6a1.6 1.6 0 0 1 3.2 0v6.6"/><path d="M16.6 10.5a1.6 1.6 0 0 1 3.2 0V14a7 7 0 0 1-7 7h-.6A6.2 6.2 0 0 1 7 18.4L4.3 14a1.6 1.6 0 0 1 2.7-1.7L7 13"/>',
    people: '<circle cx="9" cy="8.5" r="3.2"/><path d="M3.5 19.5c.7-3.2 2.8-5 5.5-5s4.8 1.8 5.5 5"/><circle cx="16.5" cy="9.5" r="2.6"/><path d="M15.5 14.6c2.3-.2 4.2 1.4 5 4.9"/>',
    crown: '<path d="M4 18.5h16M5 15.5L3.8 7.5l4.7 3.6L12 5l3.5 6.1 4.7-3.6-1.2 8z"/>',
    puzzle: '<path d="M10 4.5a2 2 0 0 1 4 0V7h4v4h-1.5a2 2 0 0 0 0 4H18v4.5H6V15h1.5a2 2 0 0 0 0-4H6V7h4z"/>',
    build: '<path d="M4 20.5h16M6 20.5V8l6-4 6 4v12.5"/><path d="M10 20.5v-5h4v5M9.5 10.5h1M13.5 10.5h1"/>',
    deal: '<path d="M4 20.5h16M6.5 17V9.5M12 17V6M17.5 17v-4"/><path d="M5 9.5l7-6 7 6"/>',
    xcircle: '<circle cx="12" cy="12" r="8.5"/><path d="M9 9l6 6M15 9l-6 6"/>',
    send: '<path d="M4 12l16-8-6 16-2.5-6.5z"/><path d="M11.5 13.5L20 4"/>',
    chart: '<path d="M4 19.5h16"/><path d="M6.5 16l4-5 3.5 3 5-7"/><circle cx="19" cy="7" r="1.2"/>',
    doc: '<path d="M6.5 3.5h7l4 4v13h-11z"/><path d="M13.5 3.5v4h4M9 12h6M9 15.5h6"/>',
    globe: '<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c2.4 2.4 3.6 5.2 3.6 8.5s-1.2 6.1-3.6 8.5c-2.4-2.4-3.6-5.2-3.6-8.5s1.2-6.1 3.6-8.5z"/>'
  }
  const gIcon = (k) => '<svg viewBox="0 0 24 24" aria-hidden="true">' + (GI[k] || '') + '</svg>'
  // Govern = every action on the platform, in the order a fund lives through them. Each row says what it does and
  // whether it is possible now for this wallet and fund; what needs you comes first. [id, label, icon, what it does]
  const GOV_ACTS = [
    ['Vote', 'vote', 'Holders decide what the GP proposes', [['ivote', 'Vote yes', 'vote', 'Lock tokens behind the running proposal'], ['iexecute', 'Approve a passed vote', 'pass', 'Anyone, once more than 50% said yes'],
      ['iwithdraw', 'Take vote tokens back', 'unlock', 'After the vote ends'], ['dveto', 'Veto a deployment', 'shield', 'Lock tokens against queued cash'], ['dvwithdraw', 'Take veto tokens back', 'unlock', 'After the veto window'],
      ['vcancel', 'Withdraw the running vote', 'xcircle', 'GP: take back a proposal']]],
    ['Launch and raise', 'build', 'New funds, the sale, new tokens', [['newfund', 'Launch a new sub-fund', 'build', 'Own token, sale, pool and votes'], ['close', 'Close the sale, open the market', 'pass', 'Creates the Uniswap pool'],
      ['followon', 'Propose new tokens', 'plus', 'Holders vote on raising more'], ['offer', 'Offer approved tokens', 'tag', 'Sells them above the market price'], ['harvest', 'Collect an issuance range', 'coins', 'Moves what it raised into the fund']]],
    ['Put capital to work', 'send', 'Deployments, companies, modules', [['deploy', 'Announce a deployment', 'send', 'Queue up to 25% of net assets'], ['dexec', 'Send the queued deployment', 'pass', 'After the veto window'],
      ['dcancel', 'Cancel the queued deployment', 'xcircle', 'Keep the cash in the fund'], ['acqpropose', 'Propose an acquisition', 'build', 'Holders vote on buying a company'], ['acqclose', 'Close the acquisition', 'deal', 'Pays the seller'],
      ['acqdrop', 'Drop the acquisition', 'xcircle', 'Releases the approved price'], ['modpropose', 'Propose a module', 'puzzle', 'An approved place for capital'], ['modretire', 'Retire a module', 'puzzle', 'No new capital to it']]],
    ['Value and report', 'chart', 'NAV and documents', [['mark', 'Revalue the portfolio', 'chart', 'Sets NAV per token'], ['publishreport', 'Publish a report', 'doc', 'Quarterly report or statement']]],
    ['Return capital', 'loop', 'Exits and buybacks', [['proceeds', 'Return exit proceeds', 'coins', 'Cash from a sale comes back'], ['bbpropose', 'Propose a buyback', 'loop', 'Holders vote on buying tokens back'], ['bbexec', 'Buy back and burn', 'flame', 'Below NAV, after approval']]],
    ['Upkeep', 'globe', 'Any wallet keeps the fund running', [['poolfees', 'Collect pool fees', 'coins', 'The fund\'s own liquidity fees'], ['fee', 'Mint the yearly fee', 'cal', 'The GP\'s management fee tranche'], ['gpkey', 'Move the GP role', 'key', 'GP: to a new wallet'], ['gpaccept', 'Accept the GP role', 'hand', 'The new wallet confirms']]]
  ]
  const GOV_META = Object.fromEntries(GOV_ACTS.flatMap(([g, gi, , xs]) => xs.map(([id, l, ic, ds]) => [id, { g, gi, l, ic, ds }])))
  // the actions that ask for you when they are possible: they go to the top
  const GOV_ATTN = ['iexecute', 'iwithdraw', 'dvwithdraw', 'dexec', 'acqclose', 'gpaccept', 'bbexec', 'offer', 'ivote', 'dveto', 'poolfees', 'fee', 'harvest', 'close']
  const GOV_LINK = { '@trade': ['trade', null], '@liq': ['trade', 'liq'], '@vaults': ['vaults', null], '@mint': ['pf', 'mint'] }
  function govActsHtml() {
    const sel = state.govAct || ''
    // the earlier look: one card per group with its actions as rows; the chosen action's form opens below the cards
    const btn = (id, l, ic, ds) => GOV_LINK[id]
      ? '<button type="button" class="gact glink" data-glink="' + id + '" title="' + esc(ds) + '"><span class="gi">' + gIcon(ic) + '</span><span class="gtx"><b>' + l + '</b><small>' + ds + '</small></span><span class="gchev">↗</span></button>'
      : '<button type="button" class="gact" data-gact="' + id + '" aria-pressed="' + (id === sel) + '"><span class="gi">' + gIcon(ic) + '</span><span class="gtx"><b>' + l + '</b><small data-gst="' + id + '">' + ds + '</small></span><span class="gchev">›</span></button>'
    return '<div class="sechead gahead"><h2>Needs you now</h2><small>possible for this wallet in the chosen fund</small></div><div class="gtodo" id="gtodo"></div>' +
      '<div class="sechead gahead"><h2>What you can do</h2><div class="gatools"><input class="gasearch" data-gsearch placeholder="Search actions…" autocomplete="off" spellcheck="false"><label class="gaonly"><input type="checkbox" data-gonly' + (state.govOnly ? ' checked' : '') + '> only what I can do now</label></div></div>' +
      '<div class="gacts">' + GOV_ACTS.map(([g, gi, sub, xs]) => '<div class="gagrp" data-ggrp="' + esc(g) + '"><div class="gahd"><span class="gaic">' + gIcon(gi) + '</span><span class="gat"><b>' + g + '</b><small>' + sub + '</small></span><span class="gacnt" data-gcnt="' + esc(g) + '"></span></div>' +
        xs.map(([id, l, ic, ds]) => btn(id, l, ic, ds)).join('') + '</div>').join('') + '</div><p class="note gahidden" id="gahidden" hidden></p>' +
      '<div class="gafundrow" data-gfrow' + (sel && !HOLDER_ACTS.includes(sel) && sel !== 'newfund' ? '' : ' hidden') + '><span class="gafq">Which fund?</span><select data-gfundsel aria-label="Fund"></select></div>' +
      '<div id="gforms">' + GOV_ACTS.flatMap(([, , , xs]) => xs).filter(([id]) => !GOV_LINK[id]).map(([id]) => { const m = GOV_META[id]
        return '<div class="gform" data-gform="' + id + '"' + (id === sel ? '' : ' hidden') + '>' + (id === 'publishreport' ? rbHtml() : '') + '<div class="gfhd"><span class="gi">' + gIcon(m.ic) + '</span><span><small>' + m.g + '</small><b>' + m.l + '</b></span><span class="gfst" data-gfst="' + id + '"></span></div>' + actHtml(ACT[id]) + '</div>' }).join('') + '</div>'
  }
  // each choice shows whether it is open now and, if not, why (read from the form's own check)
  // Funds -> Manager: what the GP has done and has open; every action itself lives in Govern
  function mgrRefresh() {
    const box = $('mgrSum'); if (!box) return
    const d = state.detail, f = cur(); if (!d || !f) { box.innerHTML = '<p class="note">Loading…</p>'; return }
    const t = now(), ax = d.addons, sc = state.scan[state.selected], marks = sc ? sc.events.filter((e) => e.name === 'InvestmentsMarked') : []
    const last = marks[marks.length - 1], kv = (l, v) => '<div class="mgk"><span>' + l + '</span><b>' + v + '</b></div>'
    const open = []
    if (d.deployAmount > 0n) open.push(['dexec', 'Deployment queued: ' + amt(d.deployAmount) + ' mUSDC to ' + short(d.deployTo) + (Number(d.deployReadyAt) > t ? ' · veto window ' + dur(Number(d.deployReadyAt) - t) : ' · ready to send')])
    if (d.issuanceVoteActive) open.push(['vcancel', 'Holder vote running: ' + voteWhat(d)])
    if (ax && ax.amount > 0n && ax.expiry >= t) open.push(['acqclose', 'Acquisition approved: ' + splitName(ax.aName)[0] + ' · ' + amt(ax.amount) + ' mUSDC'])
    if (d.buybackApproved > 0n) open.push(['bbexec', 'Buyback approved: ' + amt(d.buybackApproved) + ' mUSDC'])
    if (d.issuable > 0n) open.push(['offer', 'New tokens approved: ' + amt(d.issuable) + ' can be offered'])
    const go = (id, l) => '<button type="button" class="gact mgo" data-gogov="' + id + '"><span class="gi">' + gIcon((GOV_META[id] || {}).ic || 'key') + '</span><span class="gtx"><b>' + esc(l || (GOV_META[id] || {}).l || id) + '</b><small>' + esc((GOV_META[id] || {}).g || '') + '</small></span><span class="gchev">›</span></button>'
    const h = '<div class="mgkv">' + kv('GP', link(d.gp) + (state.me && state.me.isGP ? ' <span class="pill warn">you</span>' : '')) + kv('Portfolio value', amt(d.investedValue) + ' mUSDC') + kv('Free vault cash', amt(d.freeCash) + ' mUSDC') +
        kv('Last valuation', last ? amt(last.args[1]) + ' mUSDC' + (sc.ts[last.block] !== undefined ? ' · ' + clock(sc.ts[last.block], true) : '') : 'none yet') + kv('Holdings', ax ? ax.acqs.length + ' acquisition' + (ax.acqs.length === 1 ? '' : 's') + ' · ' + ax.modules.filter((m) => m.on).length + ' module' + (ax.modules.filter((m) => m.on).length === 1 ? '' : 's') : '–') + '</div>' +
      '<div class="sechead"><h3>Open now</h3></div>' + (open.length ? '<div class="mgopen">' + open.map(([id, l]) => go(id, l)).join('') + '</div>' : '<p class="note">Nothing is waiting for the GP in ' + esc(f.symbol) + '.</p>') +
      '<div class="sechead"><h3>Act in Govern</h3><small>every GP action is in one place</small></div><div class="mggo">' +
        ['newfund', 'deploy', 'mark', 'proceeds', 'publishreport', 'acqpropose', 'modpropose', 'followon', 'bbpropose', 'gpkey'].map((id) => go(id)).join('') + '</div>'
    if (box.dataset.h !== h) { box.innerHTML = h; box.dataset.h = h }
  }
  document.addEventListener('click', (e) => { const b = e.target.closest && e.target.closest('[data-gogov]'); if (!b) return
    const id = b.dataset.gogov; state.govAct = id; setTab('govern')
    setTimeout(() => { const t = document.querySelector('[data-gact="' + id + '"]'); if (t) t.click(); const fm = document.querySelector('[data-gform="' + id + '"]'); if (fm) fm.scrollIntoView({ block: 'start', behavior: 'smooth' }) }, 60) })
  function govActsRefresh() {
    mgrRefresh()
    if (state.newFundSym) { const k = state.funds.findIndex((f) => f.symbol === state.newFundSym)
      if (k >= 0) { state.newFundSym = null; if (k !== state.selected) setTimeout(() => selectFund(k), 0)
        log('The new sub-fund ' + state.funds[k].symbol + ' is live and chosen. Its sale is open.') } }
    // the report builder sits above Publish a report; it needs the fund, which may load after the first build
    const prf = document.querySelector('[data-gform="publishreport"]')
    if (prf && !$('rbuild') && cur()) { const h = rbHtml(); if (h) { prf.insertAdjacentHTML('afterbegin', h); rbRefresh(false) } }
    fxRefresh()
    pickRefresh()
    const box = $('act-govern'); if (!box) return
    const fs = box.querySelector('[data-gfundsel]')
    if (fs) { const html = state.funds.map((ff, i) => { const [cl, tx] = govStatus(i); return '<option value="' + i + '" data-s="' + esc(ff.symbol + ' · ' + tx) + '"' + (cl ? ' data-t="' + esc(tx) + '"' : '') + ' data-h="' + [96, 72, 28, 200, 300][i % 5] + '"' + (i === state.selected ? ' selected' : '') + '>' + esc(ff.name) + '</option>' }).join('')
      if (fs.dataset.h !== html) { fs.innerHTML = html; fs.dataset.h = html } if (fs.value !== String(state.selected)) fs.value = String(state.selected) }
    const open = {}, ready = []
    box.querySelectorAll('.gacts [data-gact]').forEach((b) => {
      const id = b.dataset.gact, row = document.querySelector('[data-gform="' + id + '"] [data-a]'), why = row ? (row.querySelector('.why') || {}).textContent || '' : ''
      const soft = row && row.querySelector('.why.soft'), isOpen = !!row && !why && !!state.signer, g = GOV_META[id].g
      open[g] = (open[g] || 0) + (isOpen ? 1 : 0); if (isOpen) ready.push(id)
      b.classList.toggle('open', isOpen); b.classList.toggle('soft', !!soft)
      const st = b.querySelector('[data-gst]'), t = isOpen ? 'Ready · ' + GOV_META[id].ds : soft ? 'Connect a wallet' : why.replace(/\.$/, '')
      if (st && st.textContent !== t) st.textContent = t
      const fs2 = document.querySelector('[data-gfst="' + id + '"]'); if (fs2) { fs2.className = 'gfst' + (isOpen ? ' on' : ''); fs2.textContent = isOpen ? 'Ready' : 'Not now' }
      b.title = why || 'Possible now'
    })
    box.querySelectorAll('[data-gcnt]').forEach((c) => { const n = open[c.dataset.gcnt]; c.textContent = n === undefined ? '' : n ? n + ' ready' : ''; c.classList.toggle('on', n > 0) })
    // Needs you now: the ready actions that ask for something, plus open decisions above
    const todo = $('gtodo'), f = cur()
    if (todo) { const ids = GOV_ATTN.filter((id) => ready.includes(id))
      const html = ids.length ? ids.map((id) => { const m = GOV_META[id]; return '<button type="button" class="gtodoi" data-gact="' + id + '"><span class="gi">' + gIcon(m.ic) + '</span><span class="gtx"><b>' + m.l + '</b><small>' + esc((f ? f.symbol + ' · ' : '') + m.ds) + '</small></span><span class="gast on">do it ›</span></button>' }).join('')
        : '<p class="note">' + (state.signer ? 'Nothing waits for you in ' + esc(f ? f.symbol : 'this fund') + '. Open decisions appear above; everything else is below.' : 'Connect a wallet to see what you can do.') + '</p>'
      if (todo.__h !== html) { todo.innerHTML = html; todo.__h = html } }
    govFilter(ready)
  }
  // search and "only what I can do now": hide rows, keep the open one and the links
  function govFilter(ready) {
    const box = $('act-govern'); if (!box) return
    const q = ((box.querySelector('[data-gsearch]') || {}).value || '').trim().toLowerCase(), only = !!state.govOnly && !!state.signer
    let hid = 0
    box.querySelectorAll('.gacts [data-gact], .gacts [data-glink]').forEach((it) => { const b = it
      const id = b.dataset.gact || b.dataset.glink, txt = b.textContent.toLowerCase(), isReady = b.classList.contains('open') || !!b.dataset.glink
      const show = (!q || txt.includes(q)) && (!only || q || isReady || id === state.govAct)
      if (!show && !q) hid++
      it.hidden = !show })
    box.querySelectorAll('.gacts .gagrp').forEach((g) => { g.hidden = ![...g.querySelectorAll('[data-gact], [data-glink]')].some((x) => !x.hidden) })
    const h = $('gahidden'); if (h) { h.hidden = !hid; h.innerHTML = hid ? hid + ' actions are not possible right now. <a class="tlink" data-gshowall>Show all, with the reason</a>' : '' }
  }
  document.addEventListener('input', (e) => { if (e.target.dataset && e.target.hasAttribute('data-gsearch')) govFilter() })
  document.addEventListener('change', (e) => { if (e.target.dataset && e.target.hasAttribute('data-gonly')) { state.govOnly = e.target.checked; try { localStorage.setItem('perma.govOnly', state.govOnly ? '1' : '0') } catch (x) { } govFilter() } })
  document.addEventListener('click', (e) => { const a = e.target.closest && e.target.closest('[data-gshowall]'); if (a) { state.govOnly = false; const c = document.querySelector('[data-gonly]'); if (c) c.checked = false; govFilter(); return }
    const l = e.target.closest && e.target.closest('[data-glink]'); if (!l) return
    const [tab, sub] = GOV_LINK[l.dataset.glink]; setTab(tab)
    if (sub === 'liq') { state.side = 'liq'; updateActions() }
    if (sub === 'mint') { const t = document.querySelector('[data-pftool="mint"]'); if (t) t.click() }
    window.scrollTo(0, 0) })
  document.addEventListener('click', (e) => { const b = e.target.closest && e.target.closest('[data-gact]'); if (!b) return
    const id = b.dataset.gact, again = e.isTrusted && state.govAct === id && b.closest('.gacts') && !document.querySelector('[data-gform="' + id + '"]').hidden
    state.govAct = again ? '' : id
    document.querySelectorAll('[data-gact]').forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.gact === state.govAct)))
    document.querySelectorAll('[data-gform]').forEach((x) => { x.hidden = x.dataset.gform !== state.govAct })
    if (state.govAct) b.hidden = false
    placeDec(); if (window.PermaDD) window.PermaDD.sync()
    if (e.isTrusted && state.govAct) { const tgt = state.decForm || document.querySelector('[data-gfrow]:not([hidden])') || document.querySelector('[data-gform="' + state.govAct + '"]'); if (tgt) tgt.scrollIntoView({ block: 'start', behavior: 'smooth' }) } })
  function buildActions(force) {
    const key = state.selected + '|' + (state.signer ? state.account : 'none')
    if (!force && key === state.actionsKey) return updateActions()
    state.actionsKey = key
    $('torder').innerHTML = '<div class="oside" role="group" aria-label="Side"><button class="b" data-side="buy">Buy</button><button class="s" data-side="sell">Sell</button><button class="l" data-side="liq">Liquidity</button></div>' +
      '<div class="otype" role="group" aria-label="Order type"><button data-otype="market">Market</button><button data-otype="limit">Limit</button></div>' +
      '<div class="oav"><span>Available</span><span id="oav">–</span></div>' + orderForm('swapbuy', 'Spend', 'mUSDC') + orderForm('sell', 'Size', '') +
      orderForm('limitbuy', 'Size', '', true) + orderForm('limitsell', 'Size', '', true) + lpFormHtml() +
      '<div class="oacct"><div class="oh">Account</div><div id="oacct"></div><div data-a="faucet"><button class="oclaim go">Get 100,000 test mUSDC</button><p class="qwarn why"></p></div></div>'
    $('ipo').innerHTML = '<div class="oh">Primary sale</div><div id="ipoStatus"></div>' +
      '<div class="oform" data-a="buy">' + fieldsHtml(ACT.buy) + '<div class="chips">' + ACT.buy.chips.map((c, i) => '<button type="button" class="chip" data-chip="' + i + '">' + c.l + '</button>').join('') +
      '</div><p class="note pre"></p><p class="qwarn why"></p><button class="ogo b go">Buy at $1.00</button></div>' +
      '<div class="oacct"><div class="oh">Account</div><div id="oacct2"></div><div data-a="faucet"><button class="oclaim go">Get 100,000 test mUSDC</button><p class="qwarn why"></p></div>' +
      '<div data-a="close"><button class="btn ghost sm go" style="width:100%">Close the sale, open the market</button><p class="qwarn why"></p></div></div>'
    $('act-pf').innerHTML = ACTIONS.filter((x) => x.tab === 'pf').map((a) => actHtml(a)).join('')
    $('act-gp').innerHTML = '<div id="mgrSum"></div>'
    $('act-govern').innerHTML = govActsHtml()
    rbRefresh(false)
    buildVaultForms(true)
    $('rules').innerHTML = RULES.map((r) => '<div class="light" data-rule="' + r.k + '"><span class="lamp"></span><div class="grow"><div class="t">' + r.t + '</div><div class="d">' + (typeof r.p === 'function' ? r.p(state.detail) : r.p) +
      '</div><div class="st"></div>' + (r.act ? actHtml(ACT[r.act], { inline: true }) : '') + '</div></div>').join('')
    updateActions()
  }

  // ---- Provide liquidity, in Trade: ranges as presets, the other amount filled in from the pool price ----
  const LP_PRE = [['p5', 'Price ±5%', 'most fees, leaves its range soonest'], ['p10', 'Price ±10%', 'a balance of fees and time in range'], ['fund', 'Like the fund', '$0.80 to $1.25, next to the fund\'s core'],
    ['wide', 'Wide', '$0.20 to $5.00, almost always in range'], ['buy', 'Buy only', 'below the price: only mUSDC, buys as it falls'], ['sell', 'Sell only', 'above the price: only tokens, sells as it rises']]
  function lpFormHtml() {
    const lab = (k, l, ph, unit) => '<label class="olpf"><span>' + l + '</span><span class="field"><input data-k="' + k + '" placeholder="' + ph + '" inputmode="decimal" autocomplete="off" spellcheck="false"><span class="unit"' + (unit === 'token' ? ' data-unit="token">token' : '>' + unit) + '</span></span></label>'
    return '<div class="oform olp" data-a="lpprovide" hidden><p class="olplead">Earn the 0.30% fee on every trade while the price is inside your range. Prefer someone to run it for you? <a class="tlink" href="#vaults" data-vliq>Join a liquidity vault</a></p>' +
      '<div class="olppre">' + LP_PRE.map(([k, l, t]) => '<button type="button" class="chip" data-lppre="' + k + '" title="' + esc(t) + '">' + l + '</button>').join('') + '</div><p class="olphint" id="lphint"></p>' +
      '<div class="olprow">' + lab('lo', 'From price', '0.95', 'mUSDC') + lab('hi', 'To price', '1.05', 'mUSDC') + '</div><div id="lpstrip" class="lpstrip"></div>' +
      '<div class="olprow">' + lab('a', 'mUSDC', '0', 'mUSDC') + lab('b', 'Tokens', '0', 'token') + '</div>' +
      '<p class="note pre"></p><p class="qwarn why"></p><button class="ogo b go">Add liquidity</button></div>'
  }
  // Amounts for liquidity L in a range [a, b] (square roots of the prices) at the pool price s: tokens L(b − s)/(s·b), mUSDC L(s − a).
  function lpFill(from) {
    const d = state.detail, row = document.querySelector('[data-a="lpprovide"]'); if (!d || !row) return
    const g = (k) => row.querySelector('[data-k="' + k + '"]'), P = num(d.marketPrice), lo = parseFloat(g('lo').value), hi = parseFloat(g('hi').value)
    if (!(P > 0) || !(lo > 0) || !(hi > lo)) return
    const s = Math.sqrt(P), a = Math.sqrt(lo), b = Math.sqrt(hi), fx = (x) => (x > 0 ? String(Math.floor(x * 100) / 100) : '0')
    if (P <= lo) { g('a').value = '0'; return }
    if (P >= hi) { g('b').value = '0'; return }
    const uPer = s - a, tPer = (b - s) / (s * b)
    if ((from || state.lpLast) === 'b') { const t = parseFloat(g('b').value); if (t > 0) g('a').value = fx((t / tPer) * uPer) }
    else { const u = parseFloat(g('a').value); if (u > 0) g('b').value = fx((u / uPer) * tPer) }
  }
  function lpPreset(k) {
    const d = state.detail, row = document.querySelector('[data-a="lpprovide"]'); if (!d || !row) return
    const P = num(d.marketPrice) || 1, r = (x) => String(Math.round(x * 10000) / 10000)
    const rg = { p5: [P * 0.95, P * 1.05], p10: [P * 0.9, P * 1.1], fund: [0.8, 1.25], wide: [0.2, 5], buy: [P * 0.8, P * 0.995], sell: [P * 1.005, P * 1.25] }[k]
    row.querySelector('[data-k="lo"]').value = r(rg[0]); row.querySelector('[data-k="hi"]').value = r(rg[1])
    if (k === 'buy') row.querySelector('[data-k="b"]').value = '0'
    if (k === 'sell') row.querySelector('[data-k="a"]').value = '0'
    state.lpPre = k; row.querySelectorAll('[data-lppre]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.lppre === k)))
    const t = LP_PRE.find((x) => x[0] === k); const h = $('lphint'); if (h) h.textContent = t ? t[1] + ': ' + t[2] + '.' : ''
    lpFill(k === 'sell' ? 'b' : k === 'buy' ? 'a' : null); updateActions()
  }
  // A strip from low to high price: the pool price, NAV, the fund's own core range and the range being chosen.
  function lpStrip() {
    const d = state.detail, el = $('lpstrip'), row = document.querySelector('[data-a="lpprovide"]'); if (!d || !el || !row) return
    const P = num(d.marketPrice), N = num(d.navPerToken), lo = parseFloat(row.querySelector('[data-k="lo"]').value), hi = parseFloat(row.querySelector('[data-k="hi"]').value)
    const ok = lo > 0 && hi > lo, mn = Math.min(ok ? lo : P, 0.8, P || 1) * 0.9, mx = Math.max(ok ? hi : P, 1.25, P || 1) * 1.1
    const x = (v) => ((Math.log(v) - Math.log(mn)) / (Math.log(mx) - Math.log(mn)) * 100).toFixed(2) + '%'
    const w = (a, b) => 'left:' + x(a) + ';width:calc(' + x(b) + ' - ' + x(a) + ')'
    const inR = ok && P >= lo && P < hi
    const h = '<div class="lpbar"><i class="lpcore" style="' + w(0.8, 1.25) + '" title="The fund\'s core range"></i>' + (ok ? '<i class="lpme' + (inR ? ' in' : '') + '" style="' + w(lo, hi) + '"></i>' : '') +
      (P ? '<b class="lpnow" style="left:' + x(P) + '"></b>' : '') + (N ? '<b class="lpnav" style="left:' + x(N) + '"></b>' : '') + '</div>' +
      '<div class="lpleg"><span><b class="lpnow"></b>price ' + (P ? P.toFixed(4) : '–') + '</span><span><b class="lpnav"></b>NAV ' + (N ? N.toFixed(4) : '–') + '</span><span><i class="lpcore"></i>fund core 0.80–1.25</span>' + (ok ? '<span><i class="lpme"></i>yours ' + lo + '–' + hi + (inR ? ' · in range, earning' : ' · out of range, holds one side') + '</span>' : '') + '</div>'
    if (el.__h !== h) { el.innerHTML = h; el.__h = h }
  }
  document.addEventListener('click', (e) => { const b = e.target.closest && e.target.closest('[data-lppre]'); if (b) lpPreset(b.dataset.lppre) })
  document.addEventListener('click', (e) => { if (!(e.target.closest && e.target.closest('[data-vliq]'))) return; e.preventDefault(); state.vview = 'explore'; state.vfilter = 'liq'; setTab('vaults'); try { renderVaults() } catch (x) { } window.scrollTo(0, 0) })
  document.addEventListener('input', (e) => { const t = e.target; if (!t.closest || !t.closest('[data-a="lpprovide"]') || !t.dataset.k) return
    if (t.dataset.k === 'a' || t.dataset.k === 'b') { state.lpLast = t.dataset.k; lpFill(t.dataset.k) } else { state.lpPre = null; t.closest('[data-a="lpprovide"]').querySelectorAll('[data-lppre]').forEach((b) => b.setAttribute('aria-pressed', 'false')); lpFill() } })
  function available() { const m = state.me; return !m ? 0n : state.side === 'buy' ? m.usdc : m.token }
  function updateActions() {
    const d = state.detail, m = state.me
    document.querySelectorAll('#torder .oside button').forEach((b) => b.classList.toggle('on', b.dataset.side === state.side))
    document.querySelectorAll('#torder .otype button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.otype === state.otype)))
    for (const row of document.querySelectorAll('[data-a]')) {
      const a = ACT[row.dataset.a]
      if (!a) continue
      let why = '', soft = false
      if (!d) { why = 'Loading…'; soft = true }
      else if (!state.signer) { why = a.why(d, null); if (!why) { why = 'Connect a wallet on ' + CFG.network + ' to send this.'; soft = true } }
      else why = (tkOn() && !SESSION_ONLY[a.id] && !SESSION_DIRECT[a.id] ? 'The trading key can only trade: switch to MetaMask for this.' : '') ||
        (tkOn() && sigMode() && SESSION_DIRECT[a.id] && !(state.tk.eth > 0n) ? 'The trading key holds no gas for this: switch to MetaMask.' : '') ||
        (tkOn() && sigMode() && (a.id === 'faucet' || a.id === 'mint') && !(state.tk.relay && state.tk.relay.faucet) ? 'The relay has no faucet here: switch to MetaMask to mint.' : '') ||
        (a.gp && m && !m.isGP ? 'Only the GP of this sub-fund can do this.' : '') || a.why(d, m)
      if (a.term) row.hidden = a.term !== state.side || (a.term !== 'liq' && (a.otype || 'market') !== state.otype)
      else if (a.show && (row.classList.contains('card') || row.closest('.light'))) row.hidden = !!d && !a.show(d, m)
      const note = row.querySelector('.why')
      if (note) { if (note.textContent !== why) note.textContent = why; note.classList.toggle('soft', soft) }
      row.querySelector('.go').disabled = !!why || state.busy || !state.signer
      row.querySelectorAll('[data-unit="token"]').forEach((u) => { if (d && u.textContent !== d.symbol) u.textContent = d.symbol })
      let v = null
      if (d && (a.pre || a.quote)) { try { v = readFields(a, row) } catch (e) { v = null } }
      const pre = row.querySelector('.pre')
      if (pre) { const text = v && a.pre ? a.pre(d, m, v) || '' : ''; if (pre.textContent !== text) pre.textContent = text }
      const q = row.querySelector('.oquote')
      if (q) {
        const rows = v && a.quote ? a.quote(d, m, v) : null
        const html = rows ? rows.map((r) => '<div class="qrow"><span>' + r[0] + '</span><span>' + esc(r[1]) + '</span></div>').join('') : '<div class="qrow"><span>Enter a size to see the quote</span><span></span></div>'
        if (q.__h !== html) { q.innerHTML = html; q.__h = html }
      }
    }
    const ot = document.querySelector('#torder .otype'); if (ot) ot.hidden = state.side === 'liq'
    if (d && state.side === 'liq') lpStrip()
    if (d) {
      const av = $('oav'); if (av) av.textContent = m ? (state.side === 'liq' ? amt(m.usdc) + ' mUSDC · ' + amt(m.token) + ' ' + d.symbol : amt(available()) + ' ' + (state.side === 'buy' ? 'mUSDC' : d.symbol)) : '–'
      const ac = $('oacct')
      if (ac) {
        const html = m ? '<div class="qrow"><span>mUSDC</span><span>' + amt(m.usdc) + '</span></div><div class="qrow"><span>' + esc(d.symbol) + '</span><span>' + amt(m.token) + '</span></div><div class="qrow"><span>Value at market price</span><span>$' +
          cmp(num(m.token) * num(d.marketPrice)) + '</span></div><div class="qrow"><span>Value at NAV</span><span>$' + cmp(num(m.token) * num(d.navPerToken)) + '</span></div>'
          : '<div class="qrow"><span>' + (window.ethereum ? 'Connect a wallet to trade' : 'Read-only: no wallet in this browser') + '</span><span></span></div>'
        const full = html + signLine()
        if (ac.__h !== full) { ac.innerHTML = full; ac.__h = full }
      }
      $('torder').hidden = !d.saleClosed
      $('ipo').hidden = d.saleClosed
      updateVaultForms()
    }
    // in Govern every chosen form stays visible; its note says why it is closed
    document.querySelectorAll('[data-gform] > [data-a]').forEach((r) => { r.hidden = false })
    govActsRefresh()
  }

  function readFields(a, row) {
    const v = {}
    for (const f of a.fields) {
      const raw = row.querySelector('[data-k="' + f.k + '"]').value.trim()
      if (f.type === 'amount') {
        if (!raw && (a.optional || f.opt)) { v[f.k] = null; continue }
        const clean = raw.replace(/[,\s_]/g, '')
        if (!/^\d+(\.\d{1,6})?$/.test(clean)) throw new Error('Enter an amount (digits, up to 6 decimals).')
        v[f.k] = E.parseUnits(clean, D)
        if (v[f.k] <= 0n && f.k === 'a') throw new Error('The amount must be greater than zero.')
      } else if (f.type === 'address') {
        if (!E.isAddress(raw)) throw new Error('"' + raw + '" is not a valid address.')
        v[f.k] = E.getAddress(raw)
      } else v[f.k] = raw
    }
    return v
  }

  let toastTimer = null
  function log(msg, bad) {
    const box = $('txlog')
    box.textContent += (box.textContent ? '\n' : '') + msg
    box.scrollTop = box.scrollHeight
    const t = $('toast')
    t.hidden = false
    t.className = 'toast' + (bad ? ' bad' : '')
    t.innerHTML = '<b>' + (bad ? 'Not sent' : 'Transaction') + '</b>' + esc(msg.trim())
    clearTimeout(toastTimer)
    toastTimer = setTimeout(() => { if (!state.busy) t.hidden = true }, bad ? 9000 : 6000)
  }

  async function runAction(a, row) {
    let done = false
    if (state.busy || !state.signer || !state.detail) return
    let v
    try { v = readFields(a, row) } catch (e) { log(a.title + ': ' + e.message, true); return }
    if (tkOn() && !sigMode() && state.tk.eth !== null && state.tk.eth < TK_LOW) { log('The trading key has almost no gas left: start a new session under Portfolio › Tools › Fast trading.', true); return }
    state.busy = true; updateActions()
    const f = cur(), s = tkOn() ? keySigner() : state.signer
    const c = {
      account: state.account, f, d: state.detail,
      fund: new E.Contract(f.fund, ABI.fund, s), token: new E.Contract(f.token, ABI.erc20, s),
      pool: new E.Contract(f.pool, ABI.pool, s), vesting: new E.Contract(f.vesting, ABI.vesting, s),
      usdc: new E.Contract(CFG.usdc, ABI.erc20, s), umb: new E.Contract(CFG.umbrella, ABI.umbrella, s),
      vault: curV() ? new E.Contract(curV().addr, ABI.vault, s) : null, vf: CFG.vaults ? new E.Contract(CFG.vaults, ABI.vaults, s) : null,
      acct: tkOn() ? new E.Contract(state.tk.acct, ABI.account, s) : null
    }
    try {
      const steps = (await (tkOn() && SESSION_STEPS[a.id] ? SESSION_STEPS[a.id] : a.steps)(c, v)).filter(Boolean)
      for (let i = 0; i < steps.length; i++) {
        // gas-less: the trading key signs an order, the relay submits it
        if (tkOn() && sigMode() && await tkRelayStep(c, steps[i], i, steps.length)) continue
        const [label, contract, method, args] = steps[i]
        const fn = contract.getFunction(method)
        try { await fn.staticCall(...args) } catch (e) { throw new Error('Blocked by the contract: ' + reason(e)) }
        log((steps.length > 1 ? 'Step ' + (i + 1) + '/' + steps.length + ': ' : '') + label + (tkOn() ? ' – signed by the trading key…' : ' – confirm in your wallet…'))
        const opts = feeOverrides(), k = tkOn() ? await tkNonce() : null
        if (k !== null) opts.nonce = k
        // headroom over the estimate: a trade runs PoolManager -> FundPool -> token transfer, and nested calls are
        // estimated too low (63/64 rule); +50%, at least +250,000. A revert costs gas too.
        try { const g = await fn.estimateGas(...args), g2 = (g * 15n) / 10n; opts.gasLimit = g2 > g + 250000n ? g2 : g + 250000n } catch (e) { /* let the wallet estimate */ }
        const tx = k !== null ? await fn(...args, opts) : await walletSend((sg) => (sg ? contract.connect(sg) : contract).getFunction(method)(...args, opts))
        if (k !== null) state.tk.nonce = k + 1
        const t0 = Date.now()
        log('  sent, waiting for confirmation…')
        const rc = await confirmFast(tx)
        log('  confirmed in block ' + rc.blockNumber + ' after ' + ((Date.now() - t0) / 1000).toFixed(1) + ' s.')
      }
      row.querySelectorAll('input').forEach((inp) => { inp.value = inp.type === 'range' ? 0 : '' })
      done = true
    } catch (e) {
      log(a.title + ': ' + (e.message && e.message.startsWith('Blocked') ? e.message : reason(e)), true)
    } finally {
      state.busy = false
      await refresh(true)
      // A new vault opens on its own page, like a new Uniswap position.
      if (done && a.id === 'vcreate' && state.vaults.length) { state.vsel = state.vaults.length - 1; state.vview = 'detail'; state.vnew = null; state.vstep = 1; renderVaults() }
      if (done && a.id === 'vaddlp') { state.vview = 'detail'; state.vpstep = 1; state.vfull = false; renderVaults() }
      if (done && a.id === 'vcreatepool') { state.vpools = {}; loadLpPools() }
      updateActions(); tkBalance()
      if (tkOn()) tkKeysLoad(true)
    }
  }

  function render() {
    renderTop(); renderWallet(); renderTk(); buildActions(false)
    renderHead(); renderChart(); renderBook(); renderBottom(); renderIpo()
    renderFunds(); renderKpis(); renderRules(); renderReports(); renderPortfolio(); renderVaults(); renderGovern()
    updateActions()
  }

  // ---------- wiring ----------
  function selectFund(i) {
    state.fsel = false
    if (i === state.selected || !state.funds[i]) { renderTop(); return }
    state.selected = i; state.detail = null; state.me = null; state.vpool = null; state.vfull = false
    // last known figures of this sub-fund at once, fresh ones follow
    const c = state.fcache && state.fcache[i]
    if (c) { state.detail = c.detail; state.me = c.me; state.shown = i }
    renderTop(); renderFunds(); buildActions(true)
    if (c) render()
    refresh(true)
  }
  function setTab(t) { state.tab = t; state.fsel = false; renderTop(); window.scrollTo(0, 0) }
  // The (i) on an option card opens its explanation without choosing the option.
  const tipToggle = (el) => { const card = el.closest('.utier'), on = !card.classList.contains('tipon'); document.querySelectorAll('.utier.tipon').forEach((c) => c.classList.remove('tipon')); if (on) card.classList.add('tipon') }
  document.addEventListener('click', (e) => { const i = e.target.closest && e.target.closest('.uinfo'); if (i) { e.preventDefault(); e.stopPropagation(); tipToggle(i); return } if (!(e.target.closest && e.target.closest('.utip'))) document.querySelectorAll('.utier.tipon').forEach((c) => c.classList.remove('tipon')) }, true)
  document.addEventListener('keydown', (e) => { const i = e.target.closest && e.target.closest('.uinfo'); if (i && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); e.stopPropagation(); tipToggle(i) } else if (e.key === 'Escape') document.querySelectorAll('.utier.tipon').forEach((c) => c.classList.remove('tipon')) }, true)
  document.addEventListener('click', (e) => {
    const t = e.target
    const tkB = t.closest('[data-tk]'); if (tkB) { if (!tkB.disabled) tkClick(tkB.dataset.tk); return }
    const tkC = t.closest('[data-tkcopy]'); if (tkC) { const v = (state.tk.botCopy || {})[tkC.dataset.tkcopy]; if (v) navigator.clipboard.writeText(v).then(() => { tkC.textContent = 'Copied' }, () => log('Copying was refused by the browser: select the text and copy it.', true)); return }
    const tkSt = t.closest('[data-tkst]'); if (tkSt) { state.tk.storeSel = tkSt.dataset.tkst; state.tk.mode = null; const keep = {}; document.querySelectorAll('#tk input').forEach((i) => { keep[i.id] = i.value }); renderTk(); for (const id in keep) { const i = $(id); if (i) i.value = keep[id] } return }
    const tkRv = t.closest('[data-tkrevoke]'); if (tkRv) { if (!tkRv.disabled && !state.busy) { state.busy = true; updateActions(); tkRevoke(tkRv.dataset.tkrevoke).catch((e) => log('Revoke: ' + (/^(Blocked|Relay|The relay|Connect)/.test(e.message || '') ? e.message : reason(e)), true)).finally(async () => { state.busy = false; await tkLoad(); await syncWallet(); tkKeysLoad(true); updateActions() }) } return }
    const tabB = t.closest('[data-tab]'); if (tabB) { setTab(tabB.dataset.tab); return }
    const vRow = t.closest('[data-vault]'); if (vRow && !t.closest('a')) { state.vsel = Number(vRow.dataset.vault); state.vview = 'detail'; renderVaults(); updateActions(); renderStrat(); window.scrollTo(0, 0); return }
    const vCt = t.closest('[data-vctab]'); if (vCt) { state.vctab = vCt.dataset.vctab; renderVaults(); return }
    const vRg = t.closest('[data-vrange]'); if (vRg) { state.vrange = vRg.dataset.vrange; renderVaults(); return }
    const vXt = t.closest('[data-vxtab]'); if (vXt) { state.vxtab = vXt.dataset.vxtab; renderVaults(); return }
    const vSo = t.closest('[data-vsort]'); if (vSo) { state.vsort = vSo.dataset.vsort; renderVaults(); return }
    const vPn0 = t.closest('button[data-vpanel]'); if (vPn0 || t.id === 'act-vault') { if (vPn0 || vView() === 'detail') { setPanel(false); return } }
    const vNav = t.closest('[data-vnav]'); if (vNav) { setPanel(false); state.vview = vNav.dataset.vnav; if (state.vview === 'explore') state.vfilter = vNav.dataset.vfilter || 'all'; if (state.vview === 'new') state.vstep = 1; if (state.vview === 'newpos') { state.vpstep = 1; state.vpool = null; state.vfull = false; state.vpre = '' } renderVaults(); window.scrollTo(0, 0); return }
    const vOpt = t.closest('[data-vopt]'); if (vOpt) { const n = newVaultDefaults(), [k, x] = vOpt.dataset.vopt.split(':')
      if (k === 'band') { n.band = x; n.disc = BANDS[x][0]; n.prem = BANDS[x][1]; n.bdc = n.bpc = ''; document.querySelectorAll('[data-vc="bdc"],[data-vc="bpc"]').forEach((el) => { el.value = '' }) } else if (k === 'lock') n.lock = x === 'def' ? 'def' : x; else if (k === 'al') n.al = x === '1'; else { n[k] = Number(x); if (k === 'ps' || k === 'mr') { const ck = k + 'c'; n[ck] = ''; const el = document.querySelector('[data-vc="' + ck + '"]'); if (el) el.value = '' } }
      updateActions(); return }
    const vFd = t.closest('[data-vfund]'); if (vFd) { const n = newVaultDefaults(), i = Number(vFd.dataset.vfund); n.mask[i] = !n.mask[i]; updateActions(); return }
    const vNx = t.closest('[data-vnext]'); if (vNx) { if (vNx.dataset.vnext === '2') { const bad = newCfgProblem(newCfg()); if (bad) { log(bad, true); return } } state.vstep = Number(vNx.dataset.vnext); renderVaults(); window.scrollTo(0, 0); return }
    const vPn = t.closest('[data-vpnext]'); if (vPn) { state.vpstep = Number(vPn.dataset.vpnext); renderVaults(); return }
    const vGo = t.closest('[data-vgo]'); if (vGo) { const k = Number(vGo.dataset.vgo); if (vView() === 'new' && k < (state.vstep || 1)) { state.vstep = k; renderVaults() } else if (vView() === 'newpos' && k < (state.vpstep || 1)) { state.vpstep = k; renderVaults() } return }
    const vAl = t.closest('[data-vallow]'); if (vAl) { const row = vAl.closest('[data-a]'); row.querySelector('[data-k="on"]').value = vAl.dataset.vallow; row.querySelectorAll('[data-vallow]').forEach((b) => b.classList.toggle('on', b === vAl)); return }
    const vFil = t.closest('[data-vfilter]'); if (vFil && !vFil.dataset.vnav) { state.vfilter = vFil.dataset.vfilter; renderVaults(); return }
    const vMode = t.closest('[data-vmode]'); if (vMode) { state.vmode = vMode.dataset.vmode; setPanel(true); updateActions(); return }
    const vSw = t.closest('[data-vswap]'); if (vSw) { state.vswap = vSw.dataset.vswap; updateActions(); return }
    const vPair = t.closest('[data-vpair]'); if (vPair) { if (!vPair.disabled) selectFund(Number(vPair.dataset.vpair)); return }
    const vPre = t.closest('[data-vpreset]'); if (vPre) { vRange(vPre.dataset.vpreset); return }
    const vTi = t.closest('[data-vtier]'); if (vTi && !vTi.disabled) { const lp = state.vlp || {}, c = cfgOf(curV()), hk = !c.v1 && c.pp === 2 && /^0x[0-9a-fA-F]{40}$/.test(lp.hk || '') ? lp.hk : ZERO
      if (vTi.dataset.vtier === 'custom') { const fee = Math.round(Number(String(lp.cf || '').replace(',', '.')) * 10000), sp = Math.round(Number(lp.cs))
        if (!(fee >= 1 && fee <= 1000000) || !(sp >= 1 && sp <= 32767)) { log('Custom tier: a fee of 0.0001% to 100% and a tick spacing of 1 to 32767.', true); return }
        state.vpool = { fee, sp, hooks: hk } } else { const [fee, sp] = vTi.dataset.vtier.split(':').map(Number); state.vpool = { fee, sp, hooks: hk } }
      state.vfull = false; buildVaultForms(); updateActions(); return }
    const vSl = t.closest('[data-vslip]'); if (vSl) { state.vslip = Number(vSl.dataset.vslip); updateActions(); return }
    const vMx = t.closest('[data-vmax]'); if (vMx) { e.preventDefault(); vMax(vMx.dataset.vmax); return }
    const vInc = t.closest('[data-vinc]'); if (vInc) { const r = curV().ranges[Number(vInc.dataset.vinc)]
      if (curV().posm) { state.vincR = String(r.pos); state.vmode = 'increase'; buildVaultForms(true); setPanel(true); if (r.fund !== state.selected) selectFund(r.fund); return }
      state.vprefill = r; state.vview = 'newpos'; state.vpstep = 2; window.scrollTo(0, 0); if (r.fund !== state.selected) selectFund(r.fund); else renderVaults(); return }
    const vRo = t.closest('[data-vrmopen]'); if (vRo) { state.vrm = state.vrm === vRo.dataset.vrmopen ? null : vRo.dataset.vrmopen; state.vrmPct = 100; renderVaults(); updateActions(); return }
    const vRp = t.closest('[data-vrmp]'); if (vRp) { state.vrmPct = Number(vRp.dataset.vrmp); renderVaults(); updateActions(); return }
    const vSt = t.closest('[data-vstep]'); if (vSt) { const [k, dir] = vSt.dataset.vstep.split(':'); vStep(k, Number(dir)); return }
    const stB = t.closest('[data-st]'); if (stB) { stAction(stB.dataset.st, stB); return }
    if (t.closest('#fbtn') || t.closest('[data-open-funds]')) { state.fsel = !state.fsel; renderTop(); if (state.fsel) { const q = $('f-q'); if (q && window.innerWidth >= 700) q.focus() } return }
    const ff = t.closest('[data-ff]'); if (ff) { state.ff = ff.dataset.ff; $('fpanel').innerHTML = ''; renderTop(); return }
    const fundEl = t.closest('[data-fund]'); if (fundEl) { const i = Number(fundEl.dataset.fund); const go = fundEl.dataset.go; selectFund(i); if (go && state.tab !== go) setTab(go); return }
    if (state.fsel && !t.closest('.fpanel')) { state.fsel = false; renderTop() }
    const fundRow = t.closest('#funds [data-i]'); if (fundRow) { selectFund(Number(fundRow.dataset.i)); return }
    const sub = t.closest('[data-sub-tab]'); if (sub) { state.sub = sub.dataset.subTab; renderFunds(); return }
    const range = t.closest('[data-range]'); if (range) { state.range = range.dataset.range; if (state.detail) renderChart(); return }
    const pane = t.closest('[data-pane]'); if (pane) { state.pane = pane.dataset.pane; if (state.detail) renderBook(); return }
    const tt = t.closest('[data-ttab]'); if (tt) { state.ttab = tt.dataset.ttab; if (state.detail) renderBottom(); return }
    const side = t.closest('[data-side]'); if (side) { state.side = side.dataset.side; updateActions(); return }
    const ot = t.closest('[data-otype]'); if (ot) { state.otype = ot.dataset.otype; prefillLimit(); updateActions(); return }
    const row = t.closest('[data-a]')
    if (!row) return
    const a = ACT[row.dataset.a]
    if (!a) return
    const pctB = t.closest('[data-pct]')
    if (pctB) { setPct(row, Number(pctB.dataset.pct)); return }
    const chip = t.closest('[data-chip]')
    if (chip) {
      const c = a.chips[Number(chip.dataset.chip)], m = state.me
      const input = row.querySelector('[data-k="a"]')
      if (c.get) input.value = c.get()
      else if (c.v) input.value = c.v
      else if (m) input.value = E.formatUnits(((c.of === 'usdc' ? m.usdc : m.token) * BigInt(c.pct)) / 100n, D)
      updateActions()
      return
    }
    if (t.closest('.go')) runAction(a, row)
  })
  // A limit form opens with the market price in its price field, as a starting point.
  function prefillLimit() {
    const d = state.detail
    if (!d || !d.marketPrice) return
    document.querySelectorAll('#torder [data-k="p"]').forEach((inp) => { if (!inp.value) inp.value = num(d.marketPrice).toFixed(4) })
  }
  function setPct(row, p) {
    let av = available()
    if (row.dataset.a === 'limitbuy') {
      // a limit buy is sized in tokens: what the available mUSDC buys at the limit price
      prefillLimit()
      let price = 0n
      try { price = E.parseUnits(row.querySelector('[data-k="p"]').value.trim() || '0', D) } catch (e) { price = 0n }
      av = price > 0n ? (av * U6) / price : 0n
    }
    row.querySelector('[data-k="a"]').value = av > 0n && p > 0 ? E.formatUnits((av * BigInt(p)) / 100n, D) : ''
    const r = row.querySelector('.orange'); if (r) r.value = p
    updateActions()
  }
  document.addEventListener('click', (e) => { const b = e.target.closest && e.target.closest('#rbuild [data-rb]'); if (b) { e.preventDefault(); rbClick(b) } })
  // Portfolio tools: one card, one tool at a time, chosen with the tabs (or the select on narrow screens)
  const setPfTool = (k) => { const box = $('pftools'); if (!box) return; box.dataset.tool = k; try { localStorage.setItem('perma.pftool', k) } catch (e) { }
    box.querySelectorAll('[data-pftool]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.pftool === k))); const sel = box.querySelector('.pftoolsel2'); if (sel) sel.value = k }
  document.addEventListener('click', (e) => { const b = e.target.closest && e.target.closest('[data-pftool]'); if (b) setPfTool(b.dataset.pftool) })
  document.addEventListener('click', (e) => { const b = e.target.closest && e.target.closest('[data-tkp]'); if (!b) return; e.preventDefault()
    const [id, v] = b.dataset.tkp.split('|'), inp = $(id); if (inp) { inp.value = v; inp.dispatchEvent(new Event('input', { bubbles: true })) }
    b.parentNode.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b)) })
  // small status next to each tool: fast trading on or off, how many transactions this browser sent
  const pfToolBadges = () => { const tk = $('pft-tk-st'), lg = $('pft-log-st'); if (tk) { const on = CFG.tradingAccounts && state.tk && state.tk.acct && sessActive(); tk.textContent = on ? 'on' : 'off'; tk.className = 'pftb2 ' + (on ? 'on' : '') }
    if (lg) { const n = ($('txlog') || { children: [] }).children.length; lg.textContent = n ? String(n) : '' } }
  setInterval(() => { try { pfToolBadges() } catch (e) { } }, 2000)
  document.addEventListener('change', (e) => { if (e.target && e.target.classList && e.target.classList.contains('pftoolsel2')) setPfTool(e.target.value) })
  try { const k0 = localStorage.getItem('perma.pftool'); if (k0) setTimeout(() => setPfTool(k0), 0) } catch (e) { }
  document.addEventListener('pointermove', (e) => { const sv = e.target.closest && e.target.closest('svg.pfmain'); if (sv) { pfHover(sv, e.clientX); state.pfHov = sv } else if (state.pfHov) { pfHoverEnd(state.pfHov); state.pfHov = null } })
  document.addEventListener('click', (e) => {
    const t = e.target.closest && e.target.closest('[data-pfr],[data-pfr2],[data-pfm],[data-pfco]'); if (!t) return
    if (t.dataset.pfr) state.pfr = t.dataset.pfr; else if (t.dataset.pfr2) state.pfr2 = t.dataset.pfr2; else if (t.dataset.pfm) state.pfm = t.dataset.pfm
    else { const [i, nm] = t.dataset.pfco.split('|'); state.rco = nm; state.rcot = 'onepager'; state.rsub = 'portfolio'; state.rcoFund = state.funds[+i] ? state.funds[+i].fund : null; if (+i !== state.selected) selectFund(+i); setTab('reports'); renderReports(); return }
    renderPortfolio()
  })
  document.addEventListener('change', (e) => { if (e.target && e.target.id === 'rbfile' && e.target.files && e.target.files.length) { const fs = [...e.target.files]; e.target.value = ''; rbImport(fs).catch((x) => log('Import failed: ' + (x.message || x), true)) } })
  // Net assets history: open from any [data-nachart], switch range, close on ✕ / backdrop / Esc, hover for values
  document.addEventListener('click', (e) => {
    const g = e.target.closest && e.target.closest('[data-natog]')
    if (g) { const k = g.dataset.natog; if (NAHIDE.has(k)) NAHIDE.delete(k); else NAHIDE.add(k); g.setAttribute('aria-pressed', String(!NAHIDE.has(k))); const box = $('namodal'); if (box) naHideCls(box); return }
    const t = e.target.closest && e.target.closest('[data-nachart],[data-narange],[data-naclose],[data-nametric]'); if (!t) return
    if (t.dataset.naclose) { closeNA(); return }
    const mt = t.dataset.nametric || (t.dataset.nachart ? (t.dataset.nachart === 'nav' ? 'nav' : 'na') : null)
    openNA(t.dataset.narange || null, mt).catch(() => {})
  })
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && $('namodal')) { closeNA(); return }
    if ((e.key === 'Enter' || e.key === ' ') && e.target.dataset && e.target.dataset.nachart) { e.preventDefault(); openNA(null, e.target.dataset.nachart === 'nav' ? 'nav' : 'na').catch(() => {}) }
  })
  document.addEventListener('mousemove', (e) => { if (e.target.closest && e.target.closest('#na-svg')) naHover(e); else { const c = $('na-cur'), tp = $('na-tip'); if (c) c.setAttribute('visibility', 'hidden'); if (tp) tp.hidden = true } })
  document.addEventListener('click', (e) => { const b = e.target.closest && e.target.closest('[data-deck]'); if (!b) return
    const k = b.dataset.deck; if (k === 'print') { printDeck(); return } state.deck = k === 'open'; if (state.deck) state.deckIx = undefined; renderReports(); window.scrollTo(0, 0) })
  document.addEventListener('click', (e) => {
    const dk = e.target.closest && e.target.closest('[data-rcdkind],[data-rcdpre]')
    if (dk) { if (dk.dataset.rcdkind) state.rcdkind = dk.dataset.rcdkind; if (dk.dataset.rcdpre) state.rcdpre = !state.rcdpre; renderReports(); return }
    const cq = e.target.closest && e.target.closest('[data-rcq],[data-rcot],[data-rcprint],[data-rcdoc]')
    if (cq) { if (cq.dataset.rcprint) { printCoDoc(cq.dataset.rcprint); return }
      if (cq.dataset.rcdoc !== undefined) { state.rcdoc = cq.dataset.rcdoc || null; renderReports(); const el = $('cotab'); if (el && state.rcdoc) window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 90); return }
      if (cq.dataset.rcq) state.rcq = cq.dataset.rcq; if (cq.dataset.rcot) { state.rcot = cq.dataset.rcot; state.rcdoc = null } renderReports(); return }
    const fl = e.target.closest && e.target.closest('[data-rfil],[data-rco]')
    if (fl && fl.hasAttribute('data-rfil')) {
      const v = fl.getAttribute('data-rfil'), k = v.indexOf('|')
      const nf = v ? { t: v.slice(0, k), v: v.slice(k + 1) } : null
      state.rfil = nf && state.rfil && state.rfil.t === nf.t && state.rfil.v === nf.v ? null : nf
      if (nf && (nf.t === 'sector' || nf.t === 'region')) state.rgrp = nf.t
      state.rsub = 'portfolio'; state.rco = null; renderReports()
      const el = $('rhold'); if (el && state.rfil) window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 90)
      return
    }
    const t = e.target.closest && e.target.closest('[data-rsub],[data-rgrp],[data-rco]'); if (!t) return
    if (t.dataset.rsub) { state.rsub = t.dataset.rsub; state.rco = null } else if (t.dataset.rgrp) state.rgrp = t.dataset.rgrp
    else { state.rco = t.dataset.rco || null; state.rcq = null; state.rcot = null; state.rcdoc = null; state.rcoFund = cur() ? cur().fund : null; if (state.rco) state.rsub = 'portfolio' }
    renderReports(); if (t.dataset.rco !== undefined) { const el = $('rsub'); if (el) window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 90) }
  })
  document.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.matches && e.target.matches('tr[data-rco],[data-rfil]')) e.target.click() })
  document.addEventListener('change', (e) => { if (!e.target.dataset || !e.target.hasAttribute('data-gfundsel')) return; const i = Number(e.target.value); if (i !== state.selected) selectFund(i) })
  document.addEventListener('click', (e) => { const b = e.target.closest && e.target.closest('[data-gfund]'); if (!b) return; const i = Number(b.dataset.gfund); if (i !== state.selected) selectFund(i) })
  document.addEventListener('keydown', (e) => { const b = e.target.closest && e.target.closest('[data-gfund]'); if (b && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); const i = Number(b.dataset.gfund); if (i !== state.selected) selectFund(i) } })
  document.addEventListener('click', (e) => { const b = e.target.closest && e.target.closest('[data-rfund]'); if (!b) return; const i = Number(b.dataset.rfund); if (i !== state.selected) { state.rco = null; state.rfil = null; selectFund(i) } })
  // Chart hover: a floating box with every value at the hovered quarter or year.
  const ctip = document.createElement('div'); ctip.className = 'ctip'; ctip.hidden = true; document.body.appendChild(ctip)
  let ctipOn = null
  const ctipShow = (el, x, y) => {
    let d; try { d = JSON.parse(el.getAttribute('data-ctip')) } catch (e) { return }
    if (ctipOn !== el) {
      if (ctipOn) ctipOn.classList.remove('on'); ctipOn = el; el.classList.add('on')
      ctip.innerHTML = '<b>' + esc(d.t) + '</b>' + d.r.map((r) => '<div><i style="background:' + r[0] + '"></i><span>' + esc(r[1]) + '</span><em>' + esc(r[2]) + '</em></div>').join('')
    }
    ctip.hidden = false
    const w = ctip.offsetWidth, h = ctip.offsetHeight
    ctip.style.left = Math.max(8, Math.min(window.innerWidth - w - 8, x + 14)) + 'px'
    ctip.style.top = Math.max(8, Math.min(window.innerHeight - h - 8, y - h - 12 < 8 ? y + 16 : y - h - 12)) + 'px'
  }
  const ctipHide = () => { ctip.hidden = true; if (ctipOn) ctipOn.classList.remove('on'); ctipOn = null }
  document.addEventListener('pointermove', (e) => { const el = e.target.closest && e.target.closest('[data-ctip]'); if (el) ctipShow(el, e.clientX, e.clientY); else if (ctipOn) ctipHide() })
  document.addEventListener('pointerdown', (e) => { const el = e.target.closest && e.target.closest('[data-ctip]'); if (el) ctipShow(el, e.clientX, e.clientY); else if (ctipOn) ctipHide() })
  window.addEventListener('scroll', () => { if (ctipOn) ctipHide() }, { passive: true })
  document.addEventListener('change', (e) => { if (e.target.id === 'deckper') { state.deckIx = Number(e.target.value); renderReports() } })
  document.addEventListener('input', (e) => {
    if (e.target.closest && e.target.closest('#rbuild') && !e.target.closest('#rbcsv')) { rbRefresh(true); return }
    if (e.target.id === 'f-q') { state.fq = e.target.value; PUT('f-list').h = fundList(); return }
    if (e.target.dataset && e.target.dataset.sk) { stInput(e.target); return }
    if (e.target.classList.contains('orange')) { setPct(e.target.closest('[data-a]'), Number(e.target.value)); return }
    if (e.target.dataset && e.target.dataset.vlp) { state.vlp = state.vlp || {}; state.vlp[e.target.dataset.vlp] = e.target.value
      if (e.target.dataset.vlp === 'hk' && state.vpool) { const ok = /^0x[0-9a-fA-F]{40}$/.test(e.target.value.trim()); state.vpool = Object.assign({}, state.vpool, { hooks: ok ? e.target.value.trim() : ZERO }); state.vpools = {}; loadLpPools() }
      return }
    if (e.target.dataset && e.target.dataset.vc) { const n = newVaultDefaults(); n[e.target.dataset.vc] = e.target.value; if (e.target.dataset.vc === 'hook') hookCheck(e.target.value.trim()); updateActions(); return }
    const inc = e.target.closest('[data-a="vincrease"]'); if (inc && (e.target.dataset.k === 'u' || e.target.dataset.k === 't')) { const v = curV(), r = v && v.ranges.find((y) => String(y.pos) === state.vincR); if (r) pairRange(inc, num(r.low), num(r.high), e.target.dataset.k) }
    const lp = e.target.closest('[data-a="vaddlp"]'); if (lp && e.target.dataset.k) { if (e.target.dataset.k === 'u' || e.target.dataset.k === 't') pairAmounts(lp, e.target.dataset.k); else pairAmounts(lp, 'u') }
    if (e.target.closest('[data-a]')) updateActions()
  })
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { setPanel(false); if (state.fsel) { state.fsel = false; renderTop() } } })
  // Light (as Uniswap's app) or dark; remembered in this browser.
  const applyTheme = (t) => { document.documentElement.dataset.theme = t; const b = $('themeBtn'); if (b) { b.textContent = t === 'light' ? '☾' : '☀'; b.title = t === 'light' ? 'Dark mode' : 'Light mode' } const m = document.querySelector('meta[name="theme-color"]'); if (m) m.content = t === 'light' ? '#FFFFFF' : '#0D0E0C' }
  applyTheme(store.get('perma.theme') || 'light')
  if ($('themeBtn')) $('themeBtn').onclick = () => { const t = document.documentElement.dataset.theme === 'light' ? 'dark' : 'light'; store.set('perma.theme', t); applyTheme(t); render() }
  window.addEventListener('resize', () => { if (state.fsel) placePanel() })
  $('walletChip').onclick = () => { if (!state.account) connect(); else if (!state.walletChainOk) switchChain() }
  $('chartBox').addEventListener('mousemove', chartHover)
  $('chartBox').addEventListener('mouseleave', chartHover)
  if (window.ethereum && window.ethereum.on) {
    window.ethereum.on('accountsChanged', syncWallet)
    window.ethereum.on('chainChanged', syncWallet)
  }
  $('netChip').textContent = CFG.short || CFG.network
  document.querySelectorAll('.cfgnet').forEach((e) => { e.textContent = CFG.network })
  const NETS = window.PERMA_NETWORKS || {}
  const others = Object.keys(NETS).filter((k) => k !== CFG.key)
  if (others.length) $('netChip').insertAdjacentHTML('afterend', others.map((k) => '<a class="net alt" href="?net=' + esc(k) + '" title="Open the ' + esc(NETS[k].network) + ' deployment">' + esc(NETS[k].short) + '</a>').join(''))
  renderTop()
  if (!CFG.umbrella) {
    // Network configured but nothing deployed there yet: say so instead of failing to read.
    $('fatal').hidden = false
    $('fatal').textContent = 'PERMA is not deployed on ' + CFG.network + ' yet. Run scripts/perma/deploy_arbitrum_sepolia.ts in Remix, then enter the addresses in docs/config.js.'
    $('netText').textContent = CFG.network
    syncWallet()
    return
  }
  setInterval(() => { if (state.detail) { renderRules(); renderGovern(); updateActions(); setNet(state.netOk) } }, 1000)
  setInterval(() => refresh(false), CFG.pollMs)
  setInterval(() => tkBalance(), Math.max(CFG.pollMs, 4000))
  syncWallet(); tkBalance()
})()
