// Vercel function: every path (/health, /order, …) is rewritten here (vercel.json) and handled by relay.js.
// Environment: RELAY_PK, RPC_URL, FACTORY, CHAIN_ID, optional USDC + FAUCET=1, ALLOW_ORIGIN.
const { ethers: E } = require('ethers')
const { createRelay } = require('../relay')

let relay = null
function get () {
  if (relay) return relay
  for (const k of ['RELAY_PK', 'RPC_URL', 'FACTORY', 'CHAIN_ID']) if (!process.env[k]) throw new Error('missing ' + k)
  const chainId = Number(process.env.CHAIN_ID)
  const provider = new E.JsonRpcProvider(process.env.RPC_URL, chainId, { staticNetwork: true })
  const wallet = new E.Wallet(process.env.RELAY_PK, provider)
  relay = createRelay({ wallet, factory: E.getAddress(process.env.FACTORY), chainId, usdc: process.env.USDC || null, faucet: process.env.FAUCET === '1' })
  return relay
}

module.exports = async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', process.env.ALLOW_ORIGIN || '*')
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type')
  res.setHeader('Cache-Control', 'no-store')
  if (req.method === 'OPTIONS') { res.status(204).end(); return }
  let body = req.body
  if (typeof body === 'string') { try { body = JSON.parse(body) } catch (e) { res.status(400).json({ error: 'invalid JSON' }); return } }
  const path = '/' + String((req.query && req.query.p) || '').replace(/^\/+/, '')
  try {
    const out = await get().handle(req.method, path, body || {})
    res.status(out.status).json(out.body)
  } catch (e) { res.status(500).json({ error: 'relay not configured: ' + e.message }) }
}
