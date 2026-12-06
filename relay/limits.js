// Rate limits for the relay, in two layers.
//
// 1. Memory: exact sliding windows inside one running instance. Always on, costs nothing, answers at once.
// 2. Shared (optional): counters in Redis over Upstash's REST API, so every instance of the relay counts together.
//    On Vercel each instance has its own memory, so without this a client spread over many instances gets the
//    limit once per instance. Turned on by UPSTASH_REDIS_REST_URL + UPSTASH_REDIS_REST_TOKEN (or the names
//    Vercel's Upstash integration sets: KV_REST_API_URL + KV_REST_API_TOKEN).
//
// The shared count is a sliding window estimated from two fixed windows (the current one, plus the previous one
// weighted by how much of it still lies inside the window): one HTTP round trip for all limits of a request,
// two small keys per limit that expire by themselves. Every request is counted, refused ones included.
// If Redis does not answer within `timeoutMs`, the request goes on under the memory limits alone (fail open,
// logged): a slow or broken store must not stop trading.

class LimitError extends Error { constructor (msg) { super(msg); this.status = 429 } }
const span = (win) => (win === 60000 ? ' a minute' : win === 3600000 ? ' an hour' : ' per ' + Math.round(win / 1000) + ' s')

function createLimiter ({ redisUrl = null, redisToken = null, prefix = 'perma:rl:', timeoutMs = 400, fetchFn = (typeof fetch === 'function' ? fetch : null), log = console } = {}) {
  const hits = new Map()
  const memory = (k, [max, win], what) => {
    const t = Date.now(), h = (hits.get(k) || []).filter((x) => t - x < win)
    if (h.length >= max) throw new LimitError('too many requests ' + what + ': at most ' + max + span(win))
    h.push(t); hits.set(k, h)
    if (hits.size > 20000) for (const [kk, v] of hits) if (!v.length || t - v[v.length - 1] > 3600000) hits.delete(kk)
  }

  const url = redisUrl ? String(redisUrl).replace(/\/+$/, '') : null
  const shared = !!(url && redisToken && fetchFn)
  let warned = 0
  const stats = { sharedOk: 0, sharedFail: 0 }
  const pipeline = async (cmds) => {
    const ac = typeof AbortController === 'function' ? new AbortController() : null
    const timer = ac ? setTimeout(() => ac.abort(), timeoutMs) : null
    try {
      const r = await fetchFn(url + '/pipeline', { method: 'POST', headers: { Authorization: 'Bearer ' + redisToken, 'Content-Type': 'application/json' }, body: JSON.stringify(cmds), signal: ac ? ac.signal : undefined })
      if (!r.ok) throw new Error('store answered ' + r.status)
      const out = await r.json()
      if (!Array.isArray(out)) throw new Error('store: unexpected answer')
      return out.map((x) => { if (x && x.error) throw new Error('store: ' + x.error); return x && x.result })
    } finally { if (timer) clearTimeout(timer) }
  }

  // check([[key, [max, windowMs], what], ...]): throws a 429 LimitError if any limit is exceeded.
  async function check (list) {
    const items = list.filter(Boolean)
    for (const [k, l, what] of items) memory(k, l, what)
    if (!shared || !items.length) return
    const t = Date.now(), cmds = []
    for (const [k, [, win]] of items) {
      const w = Math.floor(t / win), cur = prefix + k + ':' + w, prev = prefix + k + ':' + (w - 1)
      cmds.push(['INCR', cur], ['PEXPIRE', cur, String(win * 2)], ['GET', prev])
    }
    let res
    try { res = await pipeline(cmds); stats.sharedOk++ } catch (e) {
      stats.sharedFail++
      if (Date.now() - warned > 60000) { warned = Date.now(); log.error('relay limits: shared store unavailable, using memory limits only:', e && e.message) }
      return
    }
    items.forEach(([, [max, win], what], i) => {
      const cur = Number(res[i * 3]) || 0, prev = Number(res[i * 3 + 2]) || 0
      const count = cur + prev * (1 - (t % win) / win)
      if (count > max) throw new LimitError('too many requests ' + what + ': at most ' + max + span(win))
    })
  }

  return { check, shared, stats, LimitError }
}

// The store's address and token from the environment, under either naming.
function storeFromEnv (env = process.env) {
  const redisUrl = env.UPSTASH_REDIS_REST_URL || env.KV_REST_API_URL || null
  const redisToken = env.UPSTASH_REDIS_REST_TOKEN || env.KV_REST_API_TOKEN || null
  return redisUrl && redisToken ? { redisUrl, redisToken } : {}
}

module.exports = { createLimiter, storeFromEnv, LimitError }
