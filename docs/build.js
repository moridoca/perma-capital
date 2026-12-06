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
  const S = { acct: {}, sec: 'build', doc: 'introduction', ref: null, md: {}, copies: [], lab: { mode: 'info', type: 'allMids', hist: [], lat: {}, codeTab: 'curl' }, meta: null, codeTab: 'curl', q: '' }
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
  const KINDS = [['0', 'buy in the pool', 'amount = mUSDC'], ['1', 'sell in the pool', 'amount = tokens'], ['2', 'buy in the primary sale', 'amount = tokens'], ['3', 'withdraw mUSDC to the owner', ''], ['4', 'end this key\'s session', ''], ['5', 'cancel a nonce', 'amount = the nonce']]
  const USDC_INDEX = (2n ** 256n - 1n).toString()
  function labBody () {
    const L = S.lab
    // what was typed for a type is kept (a send re-renders the page)
    if (L.mode === 'info') return (L.infoBodies && L.infoBodies[L.type]) || JSON.stringify(Object.assign({ type: L.type }, INFO_TEMPLATES[L.type] || {}), null, 2)
    return L.body || ''
  }
  const labPath = () => S.lab.mode === 'info' ? '/info' : S.lab.mode === 'order' ? '/exchange' : (S.lab.path || '/info')
  const curBody = () => ($('l-body') ? $('l-body').value : labBody())
  const parse = (s) => { try { return JSON.parse(s) } catch (e) { return null } }
  const fundName = (i) => { if (String(i) === USDC_INDEX) return 'mUSDC'; const m = (S.meta || []).find((x) => String(x.index) === String(i)); return m ? m.name : 'fund #' + i }
  const fmt6 = (x) => { try { return E.formatUnits(BigInt(x), 6).replace(/\.0$/, '') } catch (e) { return String(x) } }
  // base64url of UTF-8 JSON: a read request in a link (#lab/r/…). Never an /exchange body: a signed order in a link could be sent by anyone who has it.
  const b64u = (s) => btoa(String.fromCharCode(...new TextEncoder().encode(s))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
  const unb64u = (s) => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0)))

  // JSON with colours: tokens are escaped one by one, nothing from the answer becomes markup.
  function hl (txt) {
    const re = /("(?:\\u[0-9a-fA-F]{4}|\\[^u]|[^\\"])*")(\s*:)?|\b(true|false|null)\b|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/g
    let out = '', last = 0, m
    while ((m = re.exec(txt))) {
      out += esc(txt.slice(last, m.index))
      const cls = m[1] ? (m[2] ? 'jk' : 'js') : m[3] ? 'jb' : 'jn'
      out += '<span class="' + cls + '">' + esc(m[1] || m[0]) + '</span>' + (m[2] ? esc(m[2]) : '')
      last = re.lastIndex
    }
    return out + esc(txt.slice(last))
  }
  // Server-Timing "check;dur=12, send;dur=30" → chips
  const timingChips = (t) => (t || '').split(',').map((x) => /^\s*([a-z]+);dur=([\d.]+)/i.exec(x)).filter(Boolean).filter((m) => +m[2] > 0).map((m) => '<span class="chip">' + esc(m[1]) + ' <b>' + esc(Math.round(+m[2])) + ' ms</b></span>').join('')
  // Round trips of one request type: min, median, 95th percentile and a sparkline of the last 40.
  function latHtml (key) {
    const xs = (S.lab.lat[key] || []).slice(-40)
    if (xs.length < 2) return ''
    const s = xs.slice().sort((a, b) => a - b), q = (p) => s[Math.min(s.length - 1, Math.floor(p * s.length))]
    const max = Math.max(...xs), w = 140, h = 26
    const pts = xs.map((v, i) => (i * w / (xs.length - 1)).toFixed(1) + ',' + (h - 2 - (v / max) * (h - 4)).toFixed(1)).join(' ')
    return '<div class="lat"><svg viewBox="0 0 ' + w + ' ' + h + '" width="' + w + '" height="' + h + '" aria-hidden="true"><polyline points="' + pts + '" fill="none" stroke="currentColor" stroke-width="1.5"/></svg>' +
      '<span>' + esc(key) + ' · ' + xs.length + ' calls · min <b>' + s[0] + '</b> · median <b>' + q(0.5) + '</b> · p95 <b>' + q(0.95) + '</b> ms</span></div>'
  }

  // What a signed order says, read back from the body: so you see what you are about to send, and whether the
  // signature still matches it (an edited body no longer does: the contract would refuse it).
  function orderCard (bodyStr) {
    const b = parse(bodyStr)
    if (!b || !(b.type === 'order' || b.type === 'orders')) return ''
    const list = b.type === 'order' ? [{ order: b.order, sig: b.sig }] : (Array.isArray(b.orders) ? b.orders : [])
    const now = Math.floor(Date.now() / 1000)
    const rows = list.map((x) => {
      const o = x && x.order
      if (!o) return '<tr><td colspan="5">no order</td></tr>'
      const k = KINDS[+o.kind] || ['?', 'unknown kind']
      let signer = null, okSig = false
      try {
        signer = E.verifyTypedData({ name: 'PERMA TradingAccount', version: '1', chainId: CFG.chainId || 421614, verifyingContract: E.getAddress(b.account) }, ORDER_TYPES, o, x.sig)
        okSig = !S.lab.keyAddr || signer === S.lab.keyAddr
      } catch (e) { signer = null }
      const what = +o.kind === 0 ? 'spend ' + fmt6(o.amount) + ' mUSDC on ' + fundName(o.fundIndex) : +o.kind === 1 ? 'sell ' + fmt6(o.amount) + ' ' + fundName(o.fundIndex) : +o.kind === 2 ? 'buy ' + fmt6(o.amount) + ' ' + fundName(o.fundIndex) + ' at $1.00' :
        +o.kind === 3 ? 'withdraw ' + fmt6(o.amount) + ' ' + fundName(o.fundIndex) + ' to the owner' : +o.kind === 4 ? 'end the session' : +o.kind === 5 ? 'cancel nonce ' + o.amount : k[1]
      const left = Number(o.deadline) - now
      return '<tr><td>' + esc(k[0] + ' · ' + k[1]) + '</td><td>' + esc(what) + (Number(o.limitPrice) > 0 ? ' <small>limit ' + esc(fmt6(o.limitPrice)) + '</small>' : '') + '</td>' +
        '<td class="' + (left > 0 ? '' : 'bad') + '">' + (left > 0 ? 'expires in ' + left + ' s' : 'expired: sign again') + '</td>' +
        '<td class="mono">' + esc(String(o.nonce).slice(-6)) + '</td><td class="' + (signer && okSig ? 'ok' : 'bad') + '">' + (signer ? (okSig ? '✓ ' : '≠ key · ') + esc(short(signer)) : 'invalid') + '</td></tr>'
    }).join('')
    return '<div class="ocard"><small class="note">' + (b.type === 'orders' ? list.length + ' signed orders' : 'Signed order') + ' for account ' + esc(short(b.account || '')) + (b.dryRun ? ' · dry run' : '') + '</small>' +
      '<div class="tblwrap"><table class="xt"><thead><tr><th>Kind</th><th>Does</th><th>Deadline</th><th>Nonce</th><th>Signer</th></tr></thead><tbody>' + rows + '</tbody></table></div></div>'
  }
  // A dry run's answer in words.
  function simText (o, r) {
    if (!r || !r.dryRun) return ''
    const k = +o.kind, f = fundName(o.fundIndex)
    const t = k === 0 ? 'would buy ' + fmt6(r.out) + ' ' + f + ' for ' + fmt6(r.used) + ' mUSDC' + (BigInt(r.out) > 0n ? ' (avg ' + (Number(r.used) / Number(r.out)).toFixed(4) + ')' : '')
      : k === 1 ? 'would sell ' + fmt6(r.used) + ' ' + f + ' for ' + fmt6(r.out) + ' mUSDC' + (BigInt(r.used) > 0n ? ' (avg ' + (Number(r.out) / Number(r.used)).toFixed(4) + ')' : '')
        : k === 2 ? 'would buy ' + fmt6(r.out) + ' ' + f + ' for ' + fmt6(r.used) + ' mUSDC' : k === 3 ? 'would withdraw ' + fmt6(r.out) + ' ' + f : 'would go through'
    return t + ' · gas ' + r.gas
  }

  // The request as code: curl, JavaScript (the client file or plain fetch), Python (the SDK).
  function labCode (tab) {
    const L = S.lab, path = labPath(), body = parse(curBody())
    if (!body) return '# the body is not valid JSON'
    const json = JSON.stringify(body), pretty = JSON.stringify(body, null, 2)
    if (tab === 'curl') return 'curl -s ' + RELAY + path + " -d '" + json.replace(/'/g, "'\\''") + "'"
    const isOrder = path === '/exchange' && (body.type === 'order' || body.type === 'orders')
    if (tab === 'js') {
      if (isOrder && body.type === 'order' && body.order) {
        const o = body.order, k = +o.kind, coin = "'" + fundName(o.fundIndex) + "'", lim = Number(o.limitPrice) > 0 ? ", { limitPx: '" + fmt6(o.limitPrice) + "' }" : ''
        const call = k === 0 ? 'bot.buy(' + coin + ", '" + fmt6(o.amount) + "'" + lim + ')' : k === 1 ? 'bot.sell(' + coin + ", '" + fmt6(o.amount) + "'" + lim + ')' : k === 3 ? "bot.withdraw('" + fmt6(o.amount) + "')" : k === 4 ? 'bot.endSession()' : k === 5 ? 'bot.cancel(' + o.amount + 'n)'
          : "bot.send(await bot.sign({ kind: 2, fundIndex: " + o.fundIndex + ", amount: '" + fmt6(o.amount) + "' }))"
        return "import { PermaAPI } from 'https://moridoca.github.io/perma-capital/build/perma-api.js'\n// ethers v6 on the page; API_KEY from the dashboard (shown once)\nconst bot = new PermaAPI({ ethers }).agent(new ethers.Wallet(API_KEY), '" + body.account + "')\n\n" +
          '// check first, for free (nothing is sent)\nconsole.log(await bot.simulate(await bot.sign({ kind: ' + k + ', fundIndex: ' + (k === 3 ? "'" + USDC_INDEX + "'" : o.fundIndex) + ", amount: '" + (k === 5 ? o.amount : fmt6(o.amount)) + "'" + (Number(o.limitPrice) > 0 ? ", limitPx: '" + fmt6(o.limitPrice) + "'" : '') + (k === 5 ? ', raw: true' : '') + ' })))\n\n// then trade\nconsole.log(await ' + call + ')'
      }
      if (path === '/info') {
        const rest = Object.assign({}, body); delete rest.type
        return "import { PermaAPI } from 'https://moridoca.github.io/perma-capital/build/perma-api.js'\nconst api = new PermaAPI({ ethers })\nconsole.log(await api.info('" + body.type + "'" + (Object.keys(rest).length ? ', ' + JSON.stringify(rest) : '') + '))\n\n' +
          "// or without the client\nconst res = await fetch('" + RELAY + "/info', { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify(" + json + ') })\nconsole.log(await res.json())'
      }
      return "const res = await fetch('" + RELAY + path + "', { method: 'POST', headers: { 'Content-Type': 'text/plain' },\n  body: JSON.stringify(" + pretty + ') })\nconsole.log(await res.json())'
    }
    // Python
    const py = (v) => JSON.stringify(v).replace(/\btrue\b/g, 'True').replace(/\bfalse\b/g, 'False').replace(/\bnull\b/g, 'None')
    const kw = (o) => Object.keys(o).filter((k) => k !== 'type').map((k) => k + '=' + py(o[k])).join(', ')
    if (isOrder && body.type === 'order' && body.order) {
      const o = body.order
      return 'from eth_account import Account\nfrom perma.relay import API, ORDER_TYPES, account_domain, order_message, sign\n\napi = API("' + RELAY + '")\nkey = Account.from_key(API_KEY)          # the key from the dashboard\nACCOUNT = "' + body.account + '"\n' +
        'msg = order_message(kind=' + o.kind + ', fund_index=' + o.fundIndex + ', amount=' + o.amount + ', limit_price=' + o.limitPrice + ')   # 6 decimals\n' +
        'sig = sign(key, account_domain(' + (CFG.chainId || 421614) + ', ACCOUNT), ORDER_TYPES, msg)\n\nprint(api.exchange("order", account=ACCOUNT, order=msg, sig=sig, dryRun=True))   # free check\nprint(api.exchange("order", account=ACCOUNT, order=msg, sig=sig, wait=False))'
    }
    if (path === '/info') return 'from perma.relay import API\n\napi = API("' + RELAY + '")\nprint(api.info("' + body.type + '"' + (kw(body) ? ', ' + kw(body) : '') + '))'
    return 'from perma.relay import API\n\napi = API("' + RELAY + '")\nprint(api.' + (path === '/exchange' ? 'exchange' : 'post') + '(' + (path === '/exchange' ? '"' + body.type + '"' + (kw(body) ? ', ' + kw(body) : '') : '"' + path + '", ' + py(body)) + '))'
  }

  async function renderLab () {
    const R = await loadRef(), meta = await loadMeta(), L = S.lab
    S.copies = []
    const types = R.relay.infoTypes.map((t) => t.type)
    const body = L.mode === 'info' ? labBody() : (L.body || '')
    const res = L.res, resTxt = res ? (typeof res.json === 'string' ? res.json : JSON.stringify(res.json, null, 2)) : ''
    const latKey = res && res.key
    $('main').innerHTML =
      '<section class="hero"><h1>Lab</h1><p>Every API call, live against the relay on ' + esc(R.deployments.network || 'Arbitrum Sepolia') + '. Reads are free. Orders need an API key and act on your trading account for real (test money) — <b>Simulate</b> checks one for free first.</p></section>' +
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
              (L.held ? '<div class="held">' + L.held + '</div>' : '') +
              '<div class="lrow2"><label class="lf"><small>kind</small><select id="l-kind">' + KINDS.map((k) => '<option value="' + k[0] + '"' + (String(L.kind || '0') === k[0] ? ' selected' : '') + '>' + k[0] + ' · ' + esc(k[1] + (k[2] ? ' (' + k[2] + ')' : '')) + '</option>').join('') + '</select></label>' +
              '<label class="lf"><small>fund</small><select id="l-fund">' + (meta || []).map((m) => '<option value="' + m.index + '"' + (String(L.fund || 0) === String(m.index) ? ' selected' : '') + '>' + esc(m.name) + '</option>').join('') + '</select></label></div>' +
              '<div class="lrow2"><label class="lf"><small>amount (decimal)</small><input id="l-amt" inputmode="decimal" value="' + esc(L.amt || '10') + '"></label>' +
              '<label class="lf"><small>limit price (0 = none)</small><input id="l-lim" inputmode="decimal" value="' + esc(L.lim || '0') + '"></label></div>' +
              '<label class="lf"><small><input type="checkbox" id="l-wait"' + (L.wait ? ' checked' : '') + '> wait for the receipt in the relay (else it answers once sent)</small></label>' +
              '<div class="btns"><button class="btn ghost sm" data-lab="sign">Sign → body</button><button class="btn ghost sm" data-lab="add">Sign → add to batch</button>' + (L.batch && L.batch.length ? '<button class="btn ghost sm" data-lab="batch">Send batch of ' + L.batch.length + '</button><button class="btn ghost sm" data-lab="clearb">Clear batch</button>' : '') + '</div>'
            : '<label class="lf"><small>path</small><select id="l-path">' + ['/info', '/exchange'].map((p) => '<option' + (p === (L.path || '/info') ? ' selected' : '') + '>' + p + '</option>').join('') + '</select></label>') +
        '<label class="lf"><small>request body (POST ' + esc(labPath()) + ') · <kbd>Ctrl</kbd>/<kbd>⌘</kbd>+<kbd>Enter</kbd> sends</small><textarea id="l-body" spellcheck="false">' + esc(body) + '</textarea></label>' +
        '<div id="l-ocard">' + (L.mode !== 'info' ? orderCard(body) : '') + '</div>' +
        '<div class="btns"><button class="btn sm" data-lab="send">Send</button>' +
          (L.mode !== 'info' && parse(body) && /^orders?$/.test(parse(body).type) ? '<button class="btn ghost sm" data-lab="sim" title="The relay checks the signed order against the chain and answers what it would do. Nothing is sent; the nonce stays free.">Simulate (free)</button>' : '') +
          '<button class="btn ghost sm" data-lab="fmt">Format</button>' +
          (labPath() === '/info' ? '<button class="btn ghost sm" data-lab="link" title="A link that opens the Lab with this read request">Copy link</button>' : '') + '</div>' +
        (L.mode === 'info' ? '<label class="lf"><small><input type="checkbox" id="l-auto"' + (L.auto ? ' checked' : '') + '> repeat every 2 s (prices and depth come from a 1-second cache in the relay)</small></label>' : '') +
        '<details class="lcode"' + (L.codeOpen ? ' open' : '') + '><summary>This request as code</summary><div class="tabsx">' + [['curl', 'curl'], ['js', 'JavaScript'], ['py', 'Python']].map((t) => '<button data-lcode="' + t[0] + '" aria-pressed="' + (L.codeTab === t[0]) + '">' + t[1] + '</button>').join('') + '</div>' +
          '<div id="l-codebox">' + code(labCode(L.codeTab)) + '</div>' + (L.mode === 'order' ? '<p class="note">The code signs a fresh order with your key; the key never goes into the code you paste here.</p>' : '') + '</details>' +
        (L.hist.length ? '<small class="note">History (this tab only)</small><div class="hist">' + L.hist.map((h, i) => '<button data-lhist="' + i + '">' + esc(h.path + ' ' + h.label + ' · ' + h.status + ' · ' + h.ms + ' ms') + '</button>').join('') + '</div>' : '') +
      '</div><div class="box"><div class="sechead"><h3>Answer</h3>' + (res && resTxt ? copyBtn(resTxt, 'Copy answer') : '') + '</div>' +
        '<div class="lmeta" id="l-meta">' + (res ? '<span>status <b class="' + (res.status < 300 ? 'ok' : 'bad') + '">' + esc(res.status) + '</b></span>' + (res.ms ? '<span>round trip <b>' + res.ms + ' ms</b></span>' : '') + timingChips(res.timing) + (resTxt ? '<span>' + resTxt.length + ' bytes</span>' : '') : '<span>Send a request.</span>') + '</div>' +
        (latKey ? latHtml(latKey) : '') +
        (L.simLine ? '<div class="lsim">' + esc(L.simLine) + '</div>' : '') +
        (L.why ? '<div class="lwhy"><b>' + esc(L.why.message) + '</b> comes from <code>' + esc(L.why.contract) + '</code>' + (L.why.where.length ? ' in <code>' + esc(L.why.where.join(', ')) + '</code>' : '') + (L.why.condition ? ': it requires <code>' + esc(L.why.condition) + '</code>' : '') + '. <a href="#docs/errors">All errors</a></div>' : '') +
        '<pre class="code json" id="l-out" style="min-height:320px;white-space:pre-wrap">' + (res && typeof res.json !== 'string' ? hl(resTxt) : esc(resTxt)) + '</pre></div></section>'
  }
  function labState () {
    const L = S.lab, v = (id) => ($(id) ? $(id).value : undefined)
    if ($('l-body')) { if (L.mode === 'info') { L.infoBodies = L.infoBodies || {}; L.infoBodies[L.type] = v('l-body') } else L.body = v('l-body') }
    if (L.mode === 'order') {
      const k = v('l-key'); if (k && k.trim()) { try { const w = new E.Wallet(k.trim()); labKey = w; L.keyAddr = w.address } catch (e) { throw new Error('API key: not a private key') } }
      L.owner = v('l-owner'); L.acct = v('l-acct'); L.kind = v('l-kind'); L.fund = v('l-fund'); L.amt = v('l-amt'); L.lim = v('l-lim'); L.wait = $('l-wait') && $('l-wait').checked }
    if (L.mode === 'raw') L.path = v('l-path')
  }
  // What the trading account holds, shown above the order form (read with /info userState).
  async function labHeld () {
    const L = S.lab
    if (!E.isAddress(L.acct || '')) { L.held = null; return }
    try {
      const st = (await post('/info', { type: 'userState', user: L.acct })).json
      if (!st || st.error) { L.held = null; return }
      L.held = 'Holds <b>' + esc(st.withdrawable) + '</b> mUSDC' + (st.assetPositions || []).map((p) => ' · <b>' + esc(p.szi) + '</b> ' + esc(p.coin)).join('') + ' · value <b>' + esc(st.accountValue) + '</b>'
    } catch (e) { L.held = null }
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
    const o = { kind, fundIndex: kind === 3 ? USDC_INDEX : String(L.fund || 0), amount: kind === 4 ? '0' : kind === 5 ? String(BigInt(String(L.amt || '0').trim())) : units(L.amt), minOut: '0', limitPrice: kind <= 1 ? units(L.lim) : '0',
      nonce: (BigInt(Date.now()) * 1000n + BigInt(Math.floor(Math.random() * 1000))).toString(), deadline: String(now + 120) }
    const sig = await w.signTypedData({ name: 'PERMA TradingAccount', version: '1', chainId: CFG.chainId || 421614, verifyingContract: E.getAddress(L.acct) }, ORDER_TYPES, o)
    L.body = JSON.stringify({ type: 'order', account: E.getAddress(L.acct), order: Object.assign({}, o, { kind: String(kind) }), sig, wait: !!L.wait }, null, 2)
    L.res = { status: '–', ms: 0, json: 'Signed by ' + w.address + '. Check the order above, Simulate it for free, then Send.', timing: '' }
    L.simLine = null; L.why = null
    if (!L.held) await labHeld()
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
  // Sends a body, records it in the history and the timing statistics.
  async function labPost (path, body, label) {
    const L = S.lab, res = await post(path, body)
    res.key = path + ' ' + label
    L.res = res; L.why = explain(res.json); L.simLine = null
    L.lat[res.key] = (L.lat[res.key] || []).concat([res.ms]).slice(-40)
    L.hist.unshift({ path, label, status: res.status, ms: res.ms, body })
    L.hist = L.hist.slice(0, 20)
    return res
  }
  async function labSend (dryRun) {
    const L = S.lab; labState()
    const path = labPath()
    let body = curBody()
    const b = parse(body)
    if (!b) { L.res = { status: 'bad JSON', ms: 0, json: 'The body is not valid JSON.', timing: '' }; L.why = null; return }
    if (dryRun) { b.dryRun = true; body = JSON.stringify(b) } else if (b.dryRun) { delete b.dryRun; body = JSON.stringify(b, null, 2); if (L.mode !== 'info') L.body = body }
    const res = await labPost(path, body, (b.type || '') + (dryRun ? ' (dry run)' : ''))
    if (dryRun && res.status === 200) {
      const one = b.type === 'order' ? [[b.order, res.json]] : (b.orders || []).map((x, i) => [x.order, res.json.statuses && res.json.statuses[i]])
      L.simLine = one.map(([o, r]) => r && r.dryRun ? simText(o, r) : 'refused: ' + ((r && r.error) || '?')).join(' | ')
    }
    if (!dryRun && L.mode !== 'info' && res.status === 200 && /^orders?$/.test(b.type || '')) await labHeld()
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
    S.sec = ['build', 'lab', 'docs'].includes(sec) ? sec : 'build'
    if (S.sec !== 'lab') forgetKey()
    // #lab/r/<base64url>: a shared read request. Only /info: the body is checked to be an object with a known type.
    if (S.sec === 'lab' && doc === 'r' && anchor) {
      let b = null; try { b = JSON.parse(unb64u(anchor)) } catch (e) { b = null }
      if (b && typeof b === 'object' && !Array.isArray(b) && typeof b.type === 'string' && /^[a-zA-Z][a-zA-Z0-9]{0,31}$/.test(b.type)) {
        const L = S.lab
        L.mode = 'info'; L.type = b.type; L.infoBodies = L.infoBodies || {}; L.infoBodies[b.type] = JSON.stringify(b, null, 2)
        L.res = { status: '–', ms: 0, json: 'Opened from a link: check the request, then Send.', timing: '' }
      }
      history.replaceState(null, '', '#lab')
      return
    }
    S.anchor = anchor || null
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
    const lh = t.closest('[data-lhist]'); if (lh) { labState(); const h = S.lab.hist[+lh.dataset.lhist]; S.lab.mode = 'raw'; S.lab.path = h.path; S.lab.body = h.body; renderLab(); return }
    const lc = t.closest('[data-lcode]'); if (lc) { labState(); S.lab.codeTab = lc.dataset.lcode; S.lab.codeOpen = true; renderLab(); return }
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
            await labPost('/exchange', L2.body, 'orders ×' + L2.batch.length); L2.batch = []; await labHeld()
          }
        } else if (what === 'forget') { labState(); forgetKey(); S.lab.res = { status: '–', ms: 0, json: 'The key is forgotten.', timing: '' } }
        else if (what === 'find') {
          labState()
          if (!E.isAddress(S.lab.owner || '')) throw new Error('Wallet: not an address')
          const t = await post('/info', { type: 'tradingAccount', user: S.lab.owner })
          if (!t.json || !t.json.account) throw new Error('This wallet has no trading account yet: enable fast trading in the app first')
          S.lab.acct = t.json.account; S.lab.res = { status: t.status, ms: t.ms, json: t.json, timing: t.timing }
          await labHeld()
        } else if (what === 'sign') await labSign()
        else if (what === 'send') await labSend(false)
        else if (what === 'sim') await labSend(true)
        else if (what === 'fmt') { labState(); const b = parse(curBody()); if (!b) throw new Error('The body is not valid JSON'); const f = JSON.stringify(b, null, 2); if (S.lab.mode === 'info') S.lab.infoBodies[S.lab.type] = f; else S.lab.body = f }
        else if (what === 'link') {
          labState(); const b = parse(curBody())
          if (!b || typeof b.type !== 'string') throw new Error('The body is not a read request')
          await navigator.clipboard.writeText(location.origin + location.pathname + '#lab/r/' + b64u(JSON.stringify(b)))
          la.textContent = 'Link copied'; la.disabled = false; return
        }
      } catch (e) { S.lab.res = { status: 'error', ms: 0, json: e.message, timing: '' }; S.lab.why = null; S.lab.simLine = null }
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
  // Typing in the body keeps the order card and the code in step with it (without re-rendering the form).
  let typing = null
  document.addEventListener('input', (ev) => {
    if (ev.target.id === 'd-q') { S.q = ev.target.value; renderDocs() }
    if (ev.target.id === 'l-body') {
      const L = S.lab, v = ev.target.value
      if (L.mode === 'info') { L.infoBodies = L.infoBodies || {}; L.infoBodies[L.type] = v } else L.body = v
      clearTimeout(typing)
      typing = setTimeout(() => {
        if ($('l-codebox')) $('l-codebox').innerHTML = code(labCode(L.codeTab))
        if ($('l-ocard') && L.mode !== 'info') $('l-ocard').innerHTML = orderCard(v)
      }, 250)
    }
  })
  // Ctrl/⌘+Enter in the body sends it.
  document.addEventListener('keydown', (ev) => {
    if (ev.target.id === 'l-body' && ev.key === 'Enter' && (ev.ctrlKey || ev.metaKey)) { ev.preventDefault(); const b = document.querySelector('[data-lab="send"]'); if (b && !b.disabled) b.click() }
  })
  document.addEventListener('toggle', (ev) => { if (ev.target.classList && ev.target.classList.contains('lcode')) S.lab.codeOpen = ev.target.open }, true)

  fromHash(); render(); health(); setInterval(health, 30000)
})()
