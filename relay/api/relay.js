// Vercel function: every path (/health, /order, …) is rewritten here (vercel.json) and handled by relay.js.
// Environment: RELAY_PK, RPC_URL, FACTORY, CHAIN_ID, optional USDC + FAUCET=1, ALLOW_ORIGIN,
// MAX_GWEI (fee cap per gas, default 1), MIN_BALANCE_ETH (reserve below which /enable and /faucet pause, default 0.001).
// FROM_BLOCK: the factory's deploy block, for /info event searches (found by bisection if not given).
// UPSTASH_REDIS_REST_URL + UPSTASH_REDIS_REST_TOKEN (or KV_REST_API_URL + KV_REST_API_TOKEN, as Vercel's Upstash
// integration names them): optional shared store, so the rate limits count across all instances (relay/limits.js).
const { ethers: E } = require('ethers')
const { createRelay } = require('../relay')
const { storeFromEnv } = require('../limits')

let relay = null
function get () {
  if (relay) return relay
  for (const k of ['RELAY_PK', 'RPC_URL', 'FACTORY', 'CHAIN_ID']) if (!process.env[k]) throw new Error('missing ' + k)
  const chainId = Number(process.env.CHAIN_ID)
  const provider = new E.JsonRpcProvider(process.env.RPC_URL, chainId, { staticNetwork: true })
  const wallet = new E.Wallet(process.env.RELAY_PK, provider)
  relay = createRelay({ wallet, factory: E.getAddress(process.env.FACTORY), chainId, usdc: process.env.USDC || null, faucet: process.env.FAUCET === '1',
    maxFeeGwei: process.env.MAX_GWEI || '1', minBalance: E.parseEther(process.env.MIN_BALANCE_ETH || '0.001'),
    fromBlock: process.env.FROM_BLOCK ? Number(process.env.FROM_BLOCK) : null, store: storeFromEnv() })
  return relay
}

module.exports = async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', process.env.ALLOW_ORIGIN || '*')
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type')
  // The dashboard sends text/plain (no preflight); this keeps a preflight of other clients for 2 hours.
  res.setHeader('Access-Control-Max-Age', '7200')
  res.setHeader('Access-Control-Expose-Headers', 'Server-Timing')
  res.setHeader('Cache-Control', 'no-store')
  if (req.method === 'OPTIONS') { res.status(204).end(); return }
  let body = req.body
  if (typeof body === 'string') { try { body = JSON.parse(body) } catch (e) { res.status(400).json({ error: 'invalid JSON' }); return } }
  const path = '/' + String((req.query && req.query.p) || '').replace(/^\/+/, '')
  // Vercel sets x-real-ip to the client's address (a client cannot override it).
  const ip = String(req.headers['x-real-ip'] || req.headers['x-vercel-forwarded-for'] || '').split(',')[0].trim() || null
  let relayNow
  try { relayNow = get() } catch (e) { res.status(500).json({ error: 'relay not configured: ' + e.message }); return }
  const out = await relayNow.handle(req.method, path, body || {}, { ip })
  const ms = out.body && out.body.ms
  if (ms) res.setHeader('Server-Timing', Object.keys(ms).map((k) => k + ';dur=' + ms[k]).join(', '))
  res.status(out.status).json(out.body)
}
