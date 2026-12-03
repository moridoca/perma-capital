// Runs scripts/perma/demo.ts (written for the Remix VM) headless on Hardhat's chain (cancun): Remix's
// fileManager is replaced by test/artifacts.json, its web3Provider by Hardhat's provider. Fails if the demo
// reports a failure or an "UNEXPECTED" step. Takes about three minutes: the demo waits for two demo years.
const fs = require('fs'), path = require('path'), { stripTypeScriptTypes } = require('node:module')
const hre = require('hardhat'), { ethers } = require('ethers')
const ART = JSON.parse(fs.readFileSync(path.join(__dirname, 'artifacts.json'), 'utf8'))
let src = fs.readFileSync(path.join(__dirname, '..', 'scripts', 'perma', 'demo.ts'), 'utf8')
src = stripTypeScriptTypes(src).replace("import { ethers } from 'ethers'", '')
const remix = { call: async (mod, fn, file) => {
  const name = path.basename(file, '.json')
  if (!ART[name]) throw new Error('no artifact ' + name)
  return JSON.stringify({ abi: ART[name].abi, data: { bytecode: { object: ART[name].bytecode } } })
} }
const lines = []
const log = (...a) => { const l = a.join(' '); lines.push(l); console.log(l) }
new Function('ethers', 'remix', 'web3Provider', 'console', src)(ethers, remix, hre.network.provider, { log })
const t0 = Date.now()
const timer = setInterval(() => {
  const done = lines.some((l) => l.startsWith('=== Demo finished') || l.startsWith('DEMO FAILED'))
  if (!done && Date.now() - t0 < 600000) return
  clearInterval(timer)
  const bad = lines.filter((l) => l.startsWith('DEMO FAILED') || l.includes('UNEXPECTED'))
  if (!done || bad.length) { console.log('\nFAILED: ' + (bad.join(' / ') || 'timeout')); process.exit(1) }
  console.log('\nok  1 - the Remix demo runs end to end on a v4 PoolManager, every refusal as designed (' + lines.filter((l) => l.includes('blocked as designed')).length + ' checked)')
  process.exit(0)
}, 500)
