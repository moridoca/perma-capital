// The relay over HTTP. Environment:
//   RELAY_PK       private key of the relayer wallet (holds ETH for gas, nothing else)
//   RPC_URL        e.g. https://sepolia-rollup.arbitrum.io/rpc
//   FACTORY        TradingAccountFactory address
//   USDC, FAUCET=1 optional: testnet faucet that mints test mUSDC into trading accounts
//   ALLOW_ORIGIN   CORS origin of the dashboard (default *), PORT (default 8546)
// node relay/server.js
const http = require('http')
const E = (() => { try { return require('ethers').ethers } catch (e) { return require(require.resolve('ethers', { paths: [process.cwd(), __dirname + '/../test'] })).ethers } })()
const { createRelay } = require('./relay')
const { storeFromEnv } = require('./limits')

async function serve ({ wallet, factory, chainId, usdc, faucet, port = 8546, origin = '*' }) {
  const relay = createRelay({ wallet, factory, chainId, usdc, faucet, store: storeFromEnv() })
  const server = http.createServer((req, res) => {
    const head = { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Allow-Private-Network': 'true', 'Access-Control-Max-Age': '7200' }
    if (req.method === 'OPTIONS') { res.writeHead(204, head); res.end(); return }
    let raw = ''
    req.on('data', (c) => { raw += c; if (raw.length > 16384) req.destroy() })
    req.on('end', async () => {
      let body = {}
      try { body = raw ? JSON.parse(raw) : {} } catch (e) { res.writeHead(400, head); res.end(JSON.stringify({ error: 'invalid JSON' })); return }
      const out = await relay.handle(req.method, new URL(req.url, 'http://x').pathname, body, { ip: /^(::1|127\.|::ffff:127\.)/.test(req.socket.remoteAddress || '') ? null : req.socket.remoteAddress })
      res.writeHead(out.status, head); res.end(JSON.stringify(out.body))
    })
  })
  await new Promise((r) => server.listen(port, process.env.HOST || undefined, r))
  return server
}

if (require.main === module) {
  ;(async () => {
    const need = (k) => process.env[k] || (console.error('missing ' + k), process.exit(1))
    const provider = new E.JsonRpcProvider(need('RPC_URL'))
    const chainId = Number((await provider.getNetwork()).chainId)
    const wallet = new E.Wallet(need('RELAY_PK'), provider)
    const port = Number(process.env.PORT || 8546)
    await serve({ wallet, factory: E.getAddress(need('FACTORY')), chainId, usdc: process.env.USDC || null, faucet: process.env.FAUCET === '1', port, origin: process.env.ALLOW_ORIGIN || '*' })
    console.log('PERMA relay ' + wallet.address + ' on chain ' + chainId + ', port ' + port)
  })().catch((e) => { console.error(e); process.exit(1) })
}

module.exports = { serve }
