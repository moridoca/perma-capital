// Build, Lab and Docs: the developer pages. Plain JS, no build step. The reference is generated from the code by
// scripts/docs/generate.js (build/reference.json); the guides are build/docs/*.md, rendered here.
;(function () {
  'use strict'
  const E = window.ethers, CFG = window.PERMA_CONFIG || {}
  const RELAY = String(CFG.relay || 'https://perma-relay.vercel.app').replace(/\/+$/, '')
  const $ = (id) => document.getElementById(id)
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
  // The Lab's API key lives only here: never in the page's HTML, storage or a request. Leaving the Lab forgets it.
  let labKey = null
  const forgetKey = () => { labKey = null; S.lab.keyAddr = null }
  const S = { acct: {}, sec: 'build', doc: 'introduction', ref: null, md: {}, copies: [], lab: { mode: 'info', type: 'allMids', hist: [] }, meta: null, codeTab: 'curl', q: '' }
  const ORDER_TYPES = { Order: [{ name: 'kind', type: 'uint8' }, { name: 'fundIndex', type: 'uint256' }, { name: 'amount', type: 'uint256' }, { name: 'minOut', type: 'uint256' },
    { name: 'limitPrice', type: 'uint256' }, { name: 'nonce', type: 'uint256' }, { name: 'deadline', type: 'uint64' }] }

  // ---------- small helpers ----------
  const copyBtn = (text, label) => { S.copies.push(text); return '<button class="btn ghost sm copy" data-copy="' + (S.copies.length - 1) + '">' + (label || 'Copy') + '</button>' }
  const code = (text) => '<div class="codewrap"><pre class="code">' + esc(text) + '</pre>' + copyBtn(text) + '</div>'
  const post = async (path, body) => {
    const t0 = performance.now()
    const r = await fetch(RELAY + path, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: typeof body === 'string' ? body : JSON.stringify(body) })
    const txt = await r.text(), ms = Math.round(performance.now() - t0)
    let json = null; try { json = JSON.parse(txt) } catch (e) { json = txt }
    return { status: r.status, ms, json, timing: r.headers.get('Server-Timing') || '' }
  }
  const short = (a) => a ? a.slice(0, 6) + '…' + a.slice(-4) : ''
  const units = (x) => E.parseUnits(String(x || '0').replace(',', '.'), 6).toString()

  // ---------- markdown (headings, paragraphs, lists, tables, code, inline) ----------
  function inline (s) {
    return esc(s).replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>').replace(/(^|[^*])\*([^*]+)\*/g, '$1<i>$2</i>')
      .replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>')
  }
  function md (src) {
    const L = src.replace(/\r/g, '').split('\n'), out = []
    for (let i = 0; i < L.length;) {
      const l = L[i]
      if (/^```/.test(l)) { const buf = []; i++; while (i < L.length && !/^```/.test(L[i])) buf.push(L[i++]); i++; out.push(code(buf.join('\n'))); continue }
      if (/^ {4}\S/.test(l)) { const buf = []; while (i < L.length && (/^ {4}/.test(L[i]) || L[i] === '')) buf.push(L[i++].slice(4)); out.push(code(buf.join('\n').replace(/\n+$/, ''))); continue }
      const h = /^(#{1,3})\s+(.*)$/.exec(l)
      if (h) {
        const n = h[1].length, slug = h[2].toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
        out.push(n === 1 ? '<h1>' + inline(h[2]) + '</h1>' : '<h' + n + ' id="' + slug + '">' + inline(h[2]) + ' <a class="anc" href="#docs/' + esc(S.doc) + '/' + slug + '" aria-label="Link to this section">#</a></h' + n + '>'); i++; continue
      }
      if (/^\|/.test(l)) {
        const rows = []; while (i < L.length && /^\|/.test(L[i])) rows.push(L[i++])
        const cells = (r) => r.replace(/^\||\|$/g, '').split('|').map((c) => c.trim())
        const head = cells(rows[0]), body = rows.slice(2).map(cells)
        out.push('<div class="tblwrap"><table class="xt"><thead><tr>' + head.map((c) => '<th>' + inline(c) + '</th>').join('') + '</tr></thead><tbody>' +
          body.map((r) => '<tr>' + r.map((c) => '<td>' + inline(c) + '</td>').join('') + '</tr>').join('') + '</tbody></table></div>'); continue
      }
      if (/^(- |\d+\. )/.test(l)) {
        const ol = /^\d+\./.test(l), items = []
        while (i < L.length && /^(- |\d+\. )/.test(L[i])) items.push(L[i++].replace(/^(- |\d+\. )/, ''))
        out.push((ol ? '<ol>' : '<ul>') + items.map((x) => '<li>' + inline(x) + '</li>').join('') + (ol ? '</ol>' : '</ul>')); continue
      }
      if (!l.trim()) { i++; continue }
      const para = []; while (i < L.length && L[i].trim() && !/^(#|```|\||- |\d+\. | {4}\S)/.test(L[i])) para.push(L[i++])
      out.push('<p>' + inline(para.join(' ')) + '</p>')
    }
    return out.join('')
  }

  // ---------- data ----------
  async function loadRef () {
    if (S.ref) return S.ref
    S.ref = await fetch('build/reference.json?v=' + Date.now()).then((r) => r.json())
    return S.ref
  }
  async function loadMeta () {
    if (S.meta) return S.meta
    try { S.meta = (await post('/info', { type: 'meta' })).json.universe } catch (e) { S.meta = [] }
    return S.meta
  }
  async function health () {
    const el = $('health')
    try {
      const t0 = performance.now(), h = await fetch(RELAY + '/health').then((r) => r.json()), ms = Math.round(performance.now() - t0)
      el.innerHTML = '<i class="' + (h.ok ? 'ok' : 'bad') + '"></i><span>relay ' + (h.ok ? 'up · ' + ms + ' ms · gas ' + Number(E.formatEther(h.balance)).toFixed(4) + ' ETH' : 'down') + '</span>'
    } catch (e) { el.innerHTML = '<i class="bad"></i><span>relay not reachable</span>' }
  }

  // ---------- Build ----------
  function snippets (D) {
    return {
      curl: '# prices\ncurl -s ' + RELAY + '/info -d \'{"type":"allMids"}\'\n\n# depth of pBUY\ncurl -s ' + RELAY + '/info -d \'{"type":"l2Book","coin":"pBUY"}\'\n\n# your API keys and their limits\ncurl -s ' + RELAY + '/info -d \'{"type":"agents","user":"0xYOUR_WALLET"}\'',
      js: "// ethers v6. API_KEY: the key from the dashboard (shown once), ACCOUNT: your trading account\nconst key = new ethers.Wallet(API_KEY)\nconst order = { kind: 0, fundIndex: 0, amount: 50_000000n, minOut: 0n, limitPrice: 1_030000n,\n  nonce: BigInt(Date.now()) * 1000n, deadline: BigInt(Math.floor(Date.now() / 1000) + 120) }\nconst sig = await key.signTypedData(\n  { name: 'PERMA TradingAccount', version: '1', chainId: " + (D.chainId || 421614) + ", verifyingContract: ACCOUNT },\n  { Order: [['kind','uint8'],['fundIndex','uint256'],['amount','uint256'],['minOut','uint256'],\n    ['limitPrice','uint256'],['nonce','uint256'],['deadline','uint64']].map(([name, type]) => ({ name, type })) }, order)\nconst res = await fetch('" + RELAY + "/exchange', { method: 'POST', headers: { 'Content-Type': 'text/plain' },\n  body: JSON.stringify({ type: 'order', account: ACCOUNT, order, sig, wait: false }, (k, v) => typeof v === 'bigint' ? v.toString() : v) })\nconsole.log(await res.json())   // { tx, nonce, ms }",
      py: 'from eth_account import Account\nfrom perma import Exchange, Info, constants\n\nnet = constants.ARBITRUM_SEPOLIA\nprint(Info(net).all_mids())\n\n# trade with an API key (no ETH needed: the relay pays the gas)\nbot = Exchange(Account.from_key(API_KEY), net, account_address=ACCOUNT)\nprint(bot.market_buy_usdc("pBUY", 50))\nprint(bot.bulk_orders([{"coin": "pBUY", "is_buy": False, "sz": 10, "limit_px": 0.99}]))'
    }
  }
  // Your account: trading account, balances and API keys of a wallet, from /info (no wallet connection needed).
  function acctHtml () {
    const A = S.acct
    if (A.busy) return '<p class="note">Reading…</p>'
    if (A.err) return '<p class="note bad">' + esc(A.err) + '</p>'
    if (!A.data) return '<p class="note">Enter the wallet you trade with to see its trading account, what it holds and its API keys.</p>'
    const d = A.data
    if (!d.account) return '<p class="note">This wallet has no trading account yet. Make one in the app: Portfolio → Tools → Fast trading → Enable trading (one free signature).</p>'
    const now = Date.now() / 1000
    return '<div class="grid3"><div><span class="k">Trading account</span><div class="num">' + esc(d.account) + '</div></div>' +
      '<div><span class="k">mUSDC</span><div class="num">' + esc(d.state.withdrawable) + '</div></div>' +
      '<div><span class="k">Account value</span><div class="num">' + esc(d.state.accountValue) + '</div></div></div>' +
      (d.state.assetPositions.length ? '<div class="tblwrap"><table class="xt"><thead><tr><th>Fund</th><th>Tokens</th><th>Price</th><th>Value</th></tr></thead><tbody>' + d.state.assetPositions.map((p) => '<tr><td>' + esc(p.coin) + '</td><td class="mono">' + esc(p.szi) + '</td><td class="mono">' + esc(p.markPx) + '</td><td class="mono">' + esc(p.positionValue) + '</td></tr>').join('') + '</tbody></table></div>' : '') +
      '<div class="tblwrap"><table class="xt"><thead><tr><th>API key</th><th>Name</th><th>State</th><th>Ends</th><th>Volume used</th><th>Price band</th></tr></thead><tbody>' +
        (d.agents.length ? d.agents.map((a) => '<tr><td class="mono">' + esc(short(a.key)) + '</td><td>' + esc(a.name || '–') + '</td><td>' + (a.active ? '<span class="tkst on">active</span>' : '<span class="tkst">ended</span>') + '</td><td>' + (a.active ? esc(Math.round((a.expiry - now) / 3600) + ' h left') : '–') + '</td><td class="mono">' + esc(a.volumeUsed + ' / ' + a.volumeCap) + '</td><td>≤ NAV +' + a.maxPremiumBps / 100 + '% · ≥ NAV −' + a.maxDiscountBps / 100 + '%</td></tr>').join('') : '<tr><td colspan="6">No keys yet.</td></tr>') +
      '</tbody></table></div><p class="note">Revoke a key in the app (Portfolio → Fast trading → API keys) or with <code>revoke_agent</code> in the SDK. Try a key in the <a href="#lab">Lab</a>.</p>'
  }
  async function acctLook () {
    const A = S.acct, w = ($('a-wallet') || {}).value || ''
    A.wallet = w.trim(); A.err = null; A.data = null
    if (!E.isAddress(A.wallet)) { A.err = 'Not an address'; return }
    A.busy = true; renderBuild()
    try {
      const ag = (await post('/info', { type: 'agents', user: A.wallet })).json
      if (!ag || ag.error) throw new Error(ag && ag.error || 'no answer')
      const st = ag.account ? (await post('/info', { type: 'userState', user: ag.account })).json : null
      A.data = { account: ag.account, agents: ag.agents || [], state: st }
    } catch (e) { A.err = 'Could not read: ' + e.message } finally { A.busy = false }
  }
  async function renderBuild () {
    const R = await loadRef(), D = R.deployments, sn = snippets(D)
    const addr = [['Relay (HTTP API)', D.relay], ['Chain ID', D.chainId], ['RPC', D.rpc], ['Umbrella', D.umbrella], ['mUSDC', D.usdc], ['Trading accounts (factory)', D.tradingAccounts],
      ['Vaults (factory)', D.vaults], ['Report registry', D.reports], ['Uniswap PositionManager', D.positionManager], ['Uniswap Universal Router', D.universalRouter]].filter((x) => x[1] != null)
    const link = (a) => /^0x[0-9a-fA-F]{40}$/.test(String(a)) ? '<a href="' + esc(D.explorer) + '/address/' + esc(a) + '" target="_blank" rel="noopener">' + esc(a) + '</a>' : esc(a)
    S.copies = []
    $('main').innerHTML =
      '<section class="hero"><h1>Build on PERMA</h1><p>Trade the funds from code with an API key: orders are signed on your machine and the relay pays the gas, like Hyperliquid\'s API wallets. Reads cost nothing. Everything here runs on Arbitrum Sepolia with play money.</p></section>' +
      '<section class="grid3">' +
        '<div class="box step3"><span class="n">1 · API key</span><h3>Make a key</h3><p>In the app: Portfolio → Fast trading → API keys → <b>API key for a bot</b>. One free signature in your wallet; you set its expiry, volume cap and price band. The key is shown once.</p><a class="btn sm" href="index.html">Open the app</a></div>' +
        '<div class="box step3"><span class="n">2 · Try it</span><h3>Lab</h3><p>Send every <code>/info</code> and <code>/exchange</code> call from this page and see the exact request, answer and timing. Sign an order with your key without writing code.</p><button class="btn sm" data-sec="lab">Open the Lab</button></div>' +
        '<div class="box step3"><span class="n">3 · Ship</span><h3>Code</h3><p>Use the HTTP API from any language, or the Python SDK. Every route, method and contract function is in the Docs, generated from the code.</p><button class="btn sm" data-sec="docs" data-doc="http-api">Read the API docs</button></div>' +
      '</section>' +
      '<section class="box"><div class="sechead"><h3>Quick start</h3><div class="tabsx">' + [['curl', 'curl'], ['js', 'JavaScript'], ['py', 'Python']].map((t) => '<button data-code="' + t[0] + '" aria-pressed="' + (S.codeTab === t[0]) + '">' + t[1] + '</button>').join('') + '</div></div>' + code(sn[S.codeTab]) + '</section>' +
      '<section class="grid2">' +
        '<div class="box"><h3>Endpoints</h3><div class="tblwrap"><table class="xt"><thead><tr><th>Route</th><th>Body</th><th>Does</th></tr></thead><tbody>' +
          R.relay.routes.map((r) => '<tr><td class="mono">' + esc(r.method + ' ' + r.path) + '</td><td class="mono">' + esc(r.body) + '</td><td>' + esc(r.does.replace(/\s*->\s*/, ' → ')) + '</td></tr>').join('') + '</tbody></table></div>' +
          '<p>Limits: 60 orders a minute per account; per IP 120 requests a minute (<code>/info</code> 600), 5 key approvals and 20 faucet calls an hour. A refused order answers 422 with the contract\'s reason and costs nothing.</p></div>' +
        '<div class="box"><h3>Addresses · ' + esc(D.network || 'Arbitrum Sepolia') + '</h3><div class="tblwrap"><table class="xt"><tbody>' + addr.map((a) => '<tr><td>' + esc(a[0]) + '</td><td class="mono">' + link(a[1]) + '</td></tr>').join('') + '</tbody></table></div></div>' +
      '</section>' +
      '<section class="box" id="acctbox"><div class="sechead"><h3>Your account</h3><small>read-only: nothing is signed or sent</small></div>' +
        '<div class="acctq"><input id="a-wallet" autocomplete="off" spellcheck="false" placeholder="0x… your wallet address" value="' + esc(S.acct.wallet || '') + '"><button class="btn sm" data-acct="look">Look up</button></div>' + acctHtml() + '</section>' +
      '<section class="grid2">' +
        '<div class="box"><h3>What an API key can do</h3><p>Trade your trading account in the funds\' pools within its limits, buy in a primary sale, withdraw <b>to you</b>, end its own session. It can never send funds anywhere else, and a revoked key is dead even if someone copied it. Revoke under Portfolio → Fast trading → API keys, or <code>revoke_agent</code> in the SDK.</p></div>' +
        '<div class="box"><h3>Python SDK</h3><p>In the repository under <code>sdk/python</code>: <code>Info</code> reads, <code>Exchange</code> acts, the same shape as Hyperliquid\'s SDK. <code>approve_agent</code> makes a key with one signature; the key then trades gas-less.</p>' + code('pip install web3 eth-account\ngit clone https://github.com/moridoca/perma-capital && cd perma-capital/sdk/python && pip install -e .') +
          '<p>JavaScript: one file on ethers v6, <a href="build/perma-api.js" target="_blank" rel="noopener">build/perma-api.js</a> (<a href="#docs/javascript">guide</a>).</p>' + code("import { PermaAPI } from 'https://moridoca.github.io/perma-capital/build/perma-api.js'\nconst bot = new PermaAPI({ ethers }).agent(new ethers.Wallet(API_KEY), ACCOUNT)\nawait bot.buy('pBUY', '50', { limitPx: '1.03' })") + '</div>' +
      '</section>'
  }

  // ---------- Lab ----------
  const INFO_TEMPLATES = { meta: {}, allMids: {}, l2Book: { coin: 'pBUY' }, quote: { coin: 'pBUY', isBuy: true, amount: '100000000' }, userState: { user: '0x…' }, tradingAccount: { user: '0x…' }, agents: { user: '0x…' }, userFills: { user: '0x…', lookbackBlocks: 50000 } }
  function labBody () {
    const L = S.lab
    // what was typed for a type is kept (a send re-renders the page)
    if (L.mode === 'info') return (L.infoBodies && L.infoBodies[L.type]) || JSON.stringify(Object.assign({ type: L.type }, INFO_TEMPLATES[L.type] || {}), null, 2)
    return L.body || ''
  }
  async function renderLab () {
    const R = await loadRef(), meta = await loadMeta(), L = S.lab
    S.copies = []
    const types = R.relay.infoTypes.map((t) => t.type)
    const kindOpts = [['0', 'buy in the pool (amount = mUSDC)'], ['1', 'sell in the pool (amount = tokens)'], ['2', 'buy in the primary sale (amount = tokens)'], ['3', 'withdraw mUSDC to the owner'], ['4', 'end this key\'s session'], ['5', 'cancel a nonce (amount = the nonce)']]
    $('main').innerHTML =
      '<section class="hero"><h1>Lab</h1><p>Every API call, live against the relay on ' + esc(R.deployments.network || 'Arbitrum Sepolia') + '. Reads are free. Orders need an API key and act on your trading account for real (test money).</p></section>' +
      '<section class="lab"><div class="box">' +
        '<div class="tabsx"><button data-lmode="info" aria-pressed="' + (L.mode === 'info') + '">Read · /info</button><button data-lmode="order" aria-pressed="' + (L.mode === 'order') + '">Sign an order · /exchange</button><button data-lmode="raw" aria-pressed="' + (L.mode === 'raw') + '">Raw</button></div>' +
        (L.mode === 'info'
          ? '<label class="lf"><small>type</small><select id="l-type">' + types.map((t) => '<option' + (t === L.type ? ' selected' : '') + '>' + esc(t) + '</option>').join('') + '</select></label>' +
            '<p class="note">' + esc((R.relay.infoTypes.find((t) => t.type === L.type) || {}).does || '') + '</p>'
          : L.mode === 'order'
            ? '<div class="warnline">The API key stays in this page\'s memory and is never sent: only the signature is. Use a key you made for testing; revoke it when you are done.</div>' +
              (labKey ? '<div class="lkey"><span>API key loaded: <b class="num">' + esc(short(L.keyAddr)) + '</b> (in memory only)</span><button class="btn ghost sm" data-lab="forget">Forget key</button></div>'
                : '<label class="lf"><small>API key (private)</small><input id="l-key" type="password" autocomplete="off" spellcheck="false" placeholder="0x… from the dashboard"></label>') +
              '<label class="lf"><small>Trading account</small><input id="l-acct" autocomplete="off" placeholder="0x…" value="' + esc(L.acct || '') + '"></label>' +
              '<div class="lrow2"><label class="lf"><small>or find it from your wallet address</small><input id="l-owner" autocomplete="off" placeholder="0x… your wallet" value="' + esc(L.owner || '') + '"></label><button class="btn ghost sm" data-lab="find" style="align-self:end">Find account</button></div>' +
              '<div class="lrow2"><label class="lf"><small>kind</small><select id="l-kind">' + kindOpts.map((k) => '<option value="' + k[0] + '"' + (String(L.kind || '0') === k[0] ? ' selected' : '') + '>' + k[0] + ' · ' + esc(k[1]) + '</option>').join('') + '</select></label>' +
              '<label class="lf"><small>fund</small><select id="l-fund">' + (meta || []).map((m) => '<option value="' + m.index + '"' + (String(L.fund || 0) === String(m.index) ? ' selected' : '') + '>' + esc(m.name) + '</option>').join('') + '</select></label></div>' +
              '<div class="lrow2"><label class="lf"><small>amount (decimal)</small><input id="l-amt" inputmode="decimal" value="' + esc(L.amt || '10') + '"></label>' +
              '<label class="lf"><small>limit price (0 = none)</small><input id="l-lim" inputmode="decimal" value="' + esc(L.lim || '0') + '"></label></div>' +
              '<label class="lf"><small><input type="checkbox" id="l-wait"' + (L.wait ? ' checked' : '') + '> wait for the receipt in the relay (else it answers once sent)</small></label>' +
              '<button class="btn ghost sm" data-lab="sign">Sign → body</button>'
            : '<label class="lf"><small>path</small><select id="l-path">' + ['/info', '/exchange'].map((p) => '<option' + (p === (L.path || '/info') ? ' selected' : '') + '>' + p + '</option>').join('') + '</select></label>') +
        '<label class="lf"><small>request body (POST ' + esc(L.mode === 'raw' ? (L.path || '/info') : L.mode === 'info' ? '/info' : '/exchange') + ')</small><textarea id="l-body" spellcheck="false">' + esc(L.mode === 'info' ? labBody() : L.body || '') + '</textarea></label>' +
        '<div class="btns"><button class="btn sm" data-lab="send">Send</button>' + '<button class="btn ghost sm" data-lab="curl">Copy as curl</button></div>' +
        (L.mode === 'order' ? '<div class="btns"><button class="btn ghost sm" data-lab="add">Sign → add to batch</button>' + (L.batch && L.batch.length ? '<button class="btn ghost sm" data-lab="batch">Send batch of ' + L.batch.length + '</button><button class="btn ghost sm" data-lab="clearb">Clear batch</button>' : '') + '</div><p class="note">A batch goes to <code>/exchange</code> as <code>orders</code> (up to 10): each is its own transaction and fills or fails on its own.</p>' : '') +
        (L.mode === 'info' ? '<label class="lf"><small><input type="checkbox" id="l-auto"' + (L.auto ? ' checked' : '') + '> repeat every 2 s (prices and depth come from a 1-second cache in the relay)</small></label>' : '') +
        (L.hist.length ? '<small class="note">History</small><div class="hist">' + L.hist.map((h, i) => '<button data-lhist="' + i + '">' + esc(h.path + ' ' + h.label + ' · ' + h.status + ' · ' + h.ms + ' ms') + '</button>').join('') + '</div>' : '') +
      '</div><div class="box"><h3>Answer</h3><div class="lmeta" id="l-meta">' + (L.res ? '<span>status <b class="' + (L.res.status < 300 ? 'ok' : 'bad') + '">' + L.res.status + '</b></span><span>round trip <b>' + L.res.ms + ' ms</b></span>' + (L.res.timing ? '<span>relay <b>' + esc(L.res.timing) + '</b></span>' : '') : '<span>Send a request.</span>') + '</div>' +
        (L.why ? '<div class="lwhy"><b>' + esc(L.why.message) + '</b> comes from <code>' + esc(L.why.contract) + '</code>' + (L.why.where.length ? ' in <code>' + esc(L.why.where.join(', ')) + '</code>' : '') + (L.why.condition ? ': it requires <code>' + esc(L.why.condition) + '</code>' : '') + '. <a href="#docs/errors">All errors</a></div>' : '') +
        '<pre class="code" id="l-out" style="min-height:320px;white-space:pre-wrap">' + esc(L.res ? (typeof L.res.json === 'string' ? L.res.json : JSON.stringify(L.res.json, null, 2)) : '') + '</pre></div></section>'
  }
  function labState () {
    const L = S.lab, v = (id) => ($(id) ? $(id).value : undefined)
    if ($('l-body')) { if (L.mode === 'info') { L.infoBodies = L.infoBodies || {}; L.infoBodies[L.type] = v('l-body') } else L.body = v('l-body') }
    if (L.mode === 'order') {
      const k = v('l-key'); if (k && k.trim()) { try { const w = new E.Wallet(k.trim()); labKey = w; L.keyAddr = w.address } catch (e) { throw new Error('API key: not a private key') } }
      L.owner = v('l-owner'); L.acct = v('l-acct'); L.kind = v('l-kind'); L.fund = v('l-fund'); L.amt = v('l-amt'); L.lim = v('l-lim'); L.wait = $('l-wait') && $('l-wait').checked }
    if (L.mode === 'raw') L.path = v('l-path')
  }
  async function labSign () {
    const L = S.lab; labState()
    const w = labKey
    if (!w) throw new Error('Paste the API key first')
    if (!E.isAddress(L.acct || '')) throw new Error('Trading account: not an address')
    // the contract checks the deadline against block time, which can differ from this computer's clock
    let now = Math.floor(Date.now() / 1000)
    try { if (CFG.rpcUrls && CFG.rpcUrls[0]) now = (await new E.JsonRpcProvider(CFG.rpcUrls[0], CFG.chainId, { staticNetwork: true }).getBlock('latest')).timestamp } catch (e) { /* keep the local clock */ }
    const kind = Number(L.kind || 0)
    const o = { kind, fundIndex: kind === 3 ? (2n ** 256n - 1n).toString() : String(L.fund || 0), amount: kind === 4 ? '0' : kind === 5 ? String(BigInt(String(L.amt || '0').trim())) : units(L.amt), minOut: '0', limitPrice: kind <= 1 ? units(L.lim) : '0',
      nonce: (BigInt(Date.now()) * 1000n + BigInt(Math.floor(Math.random() * 1000))).toString(), deadline: String(now + 120) }
    const sig = await w.signTypedData({ name: 'PERMA TradingAccount', version: '1', chainId: CFG.chainId || 421614, verifyingContract: E.getAddress(L.acct) }, ORDER_TYPES, o)
    L.body = JSON.stringify({ type: 'order', account: E.getAddress(L.acct), order: Object.assign({}, o, { kind: String(kind) }), sig, wait: !!L.wait }, null, 2)
    L.res = { status: '–', ms: 0, json: 'Signed by ' + w.address + '. Check the body, then Send.', timing: '' }
  }
  // A refused call quotes the contract's message: find where it comes from in the generated errors reference.
  function explain (j) {
    const R = S.ref, msgs = []
    const scan = (x) => { if (x && typeof x === 'object') { if (typeof x.error === 'string') msgs.push(x.error); (Array.isArray(x) ? x : Object.values(x)).forEach(scan) } }
    scan(j)
    for (const m of msgs) {
      const e = R && R.errors && R.errors.find((x) => m.includes(x.message))
      if (e) return e
    }
    return null
  }
  async function labSend () {
    const L = S.lab; labState()
    const path = L.mode === 'info' ? '/info' : L.mode === 'order' ? '/exchange' : (L.path || '/info')
    let body = L.body
    if (L.mode === 'info') { body = $('l-body') ? $('l-body').value : labBody() }
    try { JSON.parse(body) } catch (e) { L.res = { status: 'bad JSON', ms: 0, json: e.message, timing: '' }; return }
    const res = await post(path, body)
    L.res = res
    L.why = explain(res.json)
    let label = ''; try { label = JSON.parse(body).type || '' } catch (e) { }
    L.hist.unshift({ path, label, status: res.status, ms: res.ms, body })
    L.hist = L.hist.slice(0, 12)
  }

  // ---------- Docs ----------
  async function guide (id) {
    const R = await loadRef(), g = R.guides.find((x) => x.id === id)
    if (!g) return '<p>Not found.</p>'
    if (!S.md[g.file]) S.md[g.file] = await fetch('build/docs/' + g.file + '?v=' + R.sourceHash).then((r) => r.text())
    return md(S.md[g.file])
  }
  function refApi (R) {
    return '<h1>Reference · HTTP API</h1><p>From the comments in <code>relay/relay.js</code> and <code>relay/info.js</code>.</p>' +
      '<h2>Routes</h2><div class="tblwrap"><table class="xt"><thead><tr><th>Route</th><th>Body</th><th>Does</th></tr></thead><tbody>' + R.relay.routes.map((r) => '<tr><td class="mono">' + esc(r.method + ' ' + r.path) + '</td><td class="mono">' + esc(r.body) + '</td><td>' + esc(r.does.replace(/\s*->\s*/, ' → ')) + '</td></tr>').join('') + '</tbody></table></div>' +
      '<h2>/info types</h2><div class="tblwrap"><table class="xt"><thead><tr><th>Request</th><th>Answer</th></tr></thead><tbody>' + R.relay.infoTypes.map((t) => '<tr><td class="mono">' + esc(t.body) + '</td><td>' + esc(t.does) + '</td></tr>').join('') + '</tbody></table></div>' +
      '<p>Signing, kinds and examples: the <a href="#docs/http-api">HTTP API guide</a>. Try them in the <a href="#lab">Lab</a>.</p>'
  }
  const hit = (q, ...xs) => !q || xs.join(' ').toLowerCase().includes(q)
  function refSdk (R, q) {
    const by = {}; R.sdk.filter((m) => hit(q, m.cls, m.name, m.doc, m.args)).forEach((m) => (by[m.cls || 'module'] = by[m.cls || 'module'] || []).push(m))
    return '<h1>Reference · Python SDK</h1><p>Public methods and their docstrings from <code>sdk/python/perma</code>.</p>' + Object.keys(by).map((c) =>
      '<details class="refc" open><summary>' + esc(c) + ' <small>' + by[c].length + ' methods · ' + esc(by[c][0].file) + '</small></summary>' +
      by[c].map((m) => '<div class="fn"><code class="sig">' + esc(m.name + '(' + m.args + ')' + (m.returns ? ' -> ' + m.returns : '')) + '</code>' + (m.doc ? '<p>' + esc(m.doc) + '</p>' : '') + '</div>').join('') + '</details>').join('')
  }
  function refContracts (R, q) {
    const D = R.deployments
    return '<h1>Reference · Contracts</h1><p>Every external and public function and event, with its NatSpec, from <code>contracts/perma</code>. ' +
      '<span class="mut read">read</span>free view <span class="mut write">write</span>transaction <span class="mut payable">payable</span>takes ETH</p>' +
      R.contracts.map((c) => {
        const fns = c.functions.filter((f) => hit(q, c.name, f.name, f.doc, f.sig)), evs = c.events.filter((e) => hit(q, c.name, e.name, e.doc, e.sig))
        if (q && !fns.length && !evs.length) return ''
        return '<details class="refc"' + (q ? ' open' : '') + '><summary>' + esc(c.name) + ' <small>' + fns.length + ' functions · ' + evs.length + ' events · ' + esc(c.file) + '</small></summary>' +
          (c.doc ? '<div class="fn"><p>' + esc(c.doc) + '</p></div>' : '') +
          fns.map((f) => '<div class="fn"><code class="sig"><span class="mut ' + f.mut + '">' + f.mut + '</span>' + esc(f.sig) + '</code>' + (f.doc ? '<p>' + esc(f.doc) + '</p>' : '') + '</div>').join('') +
          evs.map((e) => '<div class="fn"><code class="sig"><span class="mut">event</span>' + esc(e.sig.replace(/^event\s+/, '')) + '</code>' + (e.doc ? '<p>' + esc(e.doc) + '</p>' : '') + '</div>').join('') + '</details>'
      }).join('') + '<p class="genline">Addresses: <a href="#docs/addresses">Reference · Addresses</a> · explorer ' + esc(D.explorer) + '</p>'
  }
  function refErrors (R, q) {
    const list = R.errors.filter((e) => hit(q, e.message, e.contract, e.where.join(' '), e.condition))
    const by = {}; list.forEach((e) => (by[e.contract] = by[e.contract] || []).push(e))
    return '<h1>Reference · Errors</h1><p>Every <code>require</code> and <code>revert</code> message in the contracts, with the function it guards and the condition that must hold. A refused order through the relay answers 422 with one of these, and costs nothing.</p>' +
      Object.keys(by).map((c) => '<details class="refc"' + (q ? ' open' : '') + '><summary>' + esc(c) + ' <small>' + by[c].length + ' messages · ' + esc(by[c][0].file) + '</small></summary>' +
        by[c].map((e) => '<div class="fn"><code class="sig">"' + esc(e.message) + '"</code><p>' + (e.where.length ? 'in ' + esc(e.where.join(', ')) : '') + (e.condition ? ' · requires <code>' + esc(e.condition) + '</code>' : '') + '</p></div>').join('') + '</details>').join('')
  }
  function refAddr (R) {
    const D = R.deployments
    return '<h1>Reference · Addresses</h1><p>What the app uses on ' + esc(D.network) + ', from <code>docs/config.js</code>.</p><div class="tblwrap"><table class="xt"><tbody>' +
      Object.keys(D).map((k) => '<tr><td>' + esc(k) + '</td><td class="mono">' + (/^0x[0-9a-fA-F]{40}$/.test(String(D[k])) ? '<a href="' + esc(D.explorer) + '/address/' + esc(D[k]) + '" target="_blank" rel="noopener">' + esc(D[k]) + '</a>' : esc(D[k])) + '</td></tr>').join('') + '</tbody></table></div>'
  }
  async function renderDocs () {
    const R = await loadRef(), id = S.doc, q = S.q.trim().toLowerCase()
    S.copies = []
    const side = '<input id="d-q" placeholder="Search the reference" value="' + esc(S.q) + '"><h4>Guides</h4>' + R.guides.map((g) => '<button data-doc="' + g.id + '"' + (id === g.id ? ' aria-current="page"' : '') + '>' + esc(g.title) + '</button>').join('') +
      '<h4>Reference</h4>' + [['ref-api', 'HTTP API'], ['ref-sdk', 'Python SDK'], ['ref-contracts', 'Contracts'], ['errors', 'Errors'], ['addresses', 'Addresses']].map((x) => '<button data-doc="' + x[0] + '"' + (id === x[0] ? ' aria-current="page"' : '') + '>' + x[1] + '</button>').join('') +
      '<p class="genline" style="margin-top:14px">Reference generated from the code by scripts/docs/generate.js · source ' + esc(R.sourceHash) + '</p>'
    let body
    if (q && (id === 'ref-sdk' || id === 'ref-contracts')) body = id === 'ref-sdk' ? refSdk(R, q) : refContracts(R, q)
    else if (q && id === 'errors') body = refErrors(R, q)
    else if (q) body = refContracts(R, q) + refSdk(R, q) + refErrors(R, q)
    else if (id === 'errors') body = refErrors(R, '')
    else if (id === 'ref-api') body = refApi(R)
    else if (id === 'ref-sdk') body = refSdk(R, '')
    else if (id === 'ref-contracts') body = refContracts(R, '')
    else if (id === 'addresses') body = refAddr(R)
    else {
      body = await guide(id)
      const gi = R.guides.findIndex((g) => g.id === id), prev = R.guides[gi - 1], next = R.guides[gi + 1], g = R.guides[gi]
      if (g) body += '<nav class="pn">' + (prev ? '<button data-doc="' + prev.id + '">← ' + esc(prev.title) + '</button>' : '<span></span>') +
        '<a href="https://github.com/moridoca/perma-capital/blob/main/docs/build/docs/' + encodeURIComponent(g.file) + '" target="_blank" rel="noopener">Edit on GitHub</a>' +
        (next ? '<button data-doc="' + next.id + '">' + esc(next.title) + ' →</button>' : '<span></span>') + '</nav>'
    }
    const focus = document.activeElement && document.activeElement.id === 'd-q'
    $('main').innerHTML = '<section class="docs"><nav class="dside" aria-label="Docs">' + side + '</nav><article class="md ref">' + body + '</article></section>'
    if (focus) { const i = $('d-q'); i.focus(); i.setSelectionRange(i.value.length, i.value.length) }
    if (S.anchor) { const a = document.getElementById(S.anchor); if (a) a.scrollIntoView(); S.anchor = null }
  }

  // ---------- routing and events ----------
  async function render () {
    document.querySelectorAll('.dnav [data-sec]').forEach((b) => { if (b.dataset.sec === S.sec) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current') })
    try {
      if (S.sec === 'lab') await renderLab()
      else if (S.sec === 'docs') await renderDocs()
      else await renderBuild()
    } catch (e) { $('main').innerHTML = '<section class="box"><h3>Could not load</h3><p>' + esc(e.message) + '</p></section>' }
  }
  function fromHash () {
    const [sec, doc, anchor] = location.hash.replace(/^#/, '').split('/')
    S.anchor = anchor || null
    S.sec = ['build', 'lab', 'docs'].includes(sec) ? sec : 'build'
    if (S.sec !== 'lab') forgetKey()
    if (doc) S.doc = doc
  }
  window.addEventListener('pagehide', forgetKey)
  function go (sec, doc) { if (sec !== 'lab') forgetKey(); go2(sec, doc) }
  function go2 (sec, doc) { const h = '#' + sec + (sec === 'docs' && doc ? '/' + doc : ''); if (location.hash !== h) history.pushState(null, '', h); S.sec = sec; if (doc) S.doc = doc; render(); window.scrollTo(0, 0) }
  window.addEventListener('popstate', () => { fromHash(); render() })
  window.addEventListener('hashchange', () => { fromHash(); render() })
  document.addEventListener('click', async (ev) => {
    const t = ev.target
    const c = t.closest('[data-copy]'); if (c) { navigator.clipboard.writeText(S.copies[+c.dataset.copy]).then(() => { c.textContent = 'Copied' }); return }
    const sec = t.closest('[data-sec]'); if (sec) { go(sec.dataset.sec, sec.dataset.doc); return }
    const d = t.closest('[data-doc]'); if (d) { S.q = ''; go('docs', d.dataset.doc); return }
    const ac = t.closest('[data-acct]'); if (ac) { await acctLook(); renderBuild(); return }
    const ct = t.closest('[data-code]'); if (ct) { S.codeTab = ct.dataset.code; renderBuild(); return }
    const lm = t.closest('[data-lmode]'); if (lm) { labState(); S.lab.mode = lm.dataset.lmode; if (S.lab.mode === 'raw' && !S.lab.body) S.lab.body = labBody(); renderLab(); return }
    const lh = t.closest('[data-lhist]'); if (lh) { const h = S.lab.hist[+lh.dataset.lhist]; S.lab.mode = 'raw'; S.lab.path = h.path; S.lab.body = h.body; renderLab(); return }
    const la = t.closest('[data-lab]'); if (la) {
      const what = la.dataset.lab
      la.disabled = true
      try {
        if (what === 'add' || what === 'batch' || what === 'clearb') {
          const L2 = S.lab
          if (what === 'clearb') L2.batch = []
          else if (what === 'add') {
            await labSign()
            const b = JSON.parse(L2.body)
            if (L2.batch && L2.batch.length && L2.batch[0].account !== b.account) L2.batch = []
            L2.batch = (L2.batch || []).concat([{ account: b.account, order: b.order, sig: b.sig }]).slice(-10)
            L2.res = { status: '–', ms: 0, json: L2.batch.length + ' signed order(s) in the batch.', timing: '' }
          } else {
            if (!L2.batch || !L2.batch.length) throw new Error('The batch is empty')
            L2.body = JSON.stringify({ type: 'orders', account: L2.batch[0].account, orders: L2.batch.map((x) => ({ order: x.order, sig: x.sig })), wait: false }, null, 2)
            const res = await post('/exchange', L2.body)
            L2.res = res; L2.why = explain(res.json); L2.hist.unshift({ path: '/exchange', label: 'orders ×' + L2.batch.length, status: res.status, ms: res.ms, body: L2.body }); L2.batch = []
          }
        } else if (what === 'forget') { labState(); forgetKey(); S.lab.res = { status: '–', ms: 0, json: 'The key is forgotten.', timing: '' } }
        else if (what === 'find') {
          labState()
          if (!E.isAddress(S.lab.owner || '')) throw new Error('Wallet: not an address')
          const t = await post('/info', { type: 'tradingAccount', user: S.lab.owner })
          if (!t.json || !t.json.account) throw new Error('This wallet has no trading account yet: enable fast trading in the app first')
          S.lab.acct = t.json.account; S.lab.res = { status: t.status, ms: t.ms, json: t.json, timing: t.timing }
        } else if (what === 'sign') await labSign()
        else if (what === 'send') await labSend()
        else if (what === 'curl') { labState(); const path = S.lab.mode === 'info' ? '/info' : S.lab.mode === 'order' ? '/exchange' : (S.lab.path || '/info'); navigator.clipboard.writeText("curl -s " + RELAY + path + " -d '" + String($('l-body').value).replace(/'/g, "'\\''") + "'"); la.textContent = 'Copied'; la.disabled = false; return }
      } catch (e) { S.lab.res = { status: 'error', ms: 0, json: e.message, timing: '' } }
      renderLab(); return
    }
  })
  let auto = null
  const stopAuto = () => { if (auto) clearInterval(auto); auto = null; S.lab.auto = false }
  document.addEventListener('change', (ev) => {
    if (ev.target.id === 'l-type') { S.lab.type = ev.target.value; renderLab() }
    if (ev.target.id === 'l-auto') {
      if (!ev.target.checked) { stopAuto(); return }
      S.lab.auto = true
      auto = setInterval(async () => { if (S.sec !== 'lab' || S.lab.mode !== 'info') { stopAuto(); return } try { await labSend() } catch (e) { } renderLab() }, 2000)
    }
  })
  document.addEventListener('input', (ev) => { if (ev.target.id === 'd-q') { S.q = ev.target.value; renderDocs() } })

  fromHash(); render(); health(); setInterval(health, 30000)
})()
