#!/usr/bin/env node
// Solana wallet tracker: prints every buy and sell a wallet makes, live.
// node track.mjs <wallet> [<wallet> ...]
// RPC_URL / WS_URL: your RPC (default: Solana's public mainnet endpoint, fine for a few quiet wallets).
// No dependencies: Node 22+ (built-in WebSocket and fetch).

process.removeAllListeners('warning'); // Node's "WebSocket over HTTP2 is experimental" notice
const RPC_URL = process.env.RPC_URL || 'https://api.mainnet-beta.solana.com';
const WS_URL = process.env.WS_URL || RPC_URL.replace(/^http/, 'ws');
const WSOL = 'So11111111111111111111111111111111111111112';
const PROGRAMS = {
  '6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P': 'pump.fun',
  'pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA': 'PumpSwap',
  'LanMV9sAd7wArD4vJFi2qDdfnVhFxYSUg6eADduJ3uj': 'LaunchLab',
  '675kPX9MHTjS2zt1qfr1NYHuzeLXfQM9H24wFSUt1Mp8': 'Raydium',
  'CPMMoo8L3F4NbTegBCKVNunggL7H1ZpdTHKxQB5qKP1C': 'Raydium CPMM',
  'JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QUnmhvAJ4': 'Jupiter',
  'whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc': 'Orca',
  'LBUZKhRxPF3XUpBCjp4YzTKgLccjZhTSDM9YuVaPwxo': 'Meteora',
};

const ALL = process.argv.includes('--all');
const TX = process.argv.includes('--tx') ? process.argv[process.argv.indexOf('--tx') + 1] : null;
const wallets = process.argv.slice(2).filter((a) => a !== TX && a !== '--all').filter((a) => /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(a));
if (!wallets.length) {
  console.error('usage: node track.mjs <wallet> [<wallet> ...] [--all]   |   node track.mjs --tx <signature> <wallet>');
  process.exit(1);
}

const short = (s) => `${s.slice(0, 4)}…${s.slice(-4)}`;
const fmt = (n, d = 3) => Number(n).toLocaleString('en-US', { maximumFractionDigits: d });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function rpc(method, params, tries = 6) {
  for (let i = 0; i < tries; i++) {
    const res = await fetch(RPC_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    }).catch(() => null);
    if (res?.ok) {
      const j = await res.json();
      if (j.result !== undefined && j.result !== null) return j.result;
    }
    await sleep(500 * 2 ** i); // not indexed yet, or rate limited
  }
  return null;
}

// What the wallet did in one transaction: SOL in/out (wrapped SOL counted as SOL) and token amounts in/out.
function walletMove(tx, wallet) {
  const keys = tx.transaction.message.accountKeys.map((k) => (typeof k === 'string' ? k : k.pubkey));
  const i = keys.indexOf(wallet);
  const fee = i === 0 ? tx.meta.fee : 0;
  let sol = i >= 0 ? (tx.meta.postBalances[i] - tx.meta.preBalances[i] + fee) / 1e9 : 0;
  const tokens = {};
  const add = (b, sign) => {
    if (b.owner !== wallet) return;
    const amt = sign * Number(b.uiTokenAmount.uiAmountString || 0);
    if (b.mint === WSOL) sol += amt;
    else tokens[b.mint] = (tokens[b.mint] || 0) + amt;
  };
  for (const b of tx.meta.preTokenBalances || []) add(b, -1);
  for (const b of tx.meta.postTokenBalances || []) add(b, 1);
  const venue = keys.map((k) => PROGRAMS[k]).find(Boolean) || 'other';
  return { sol, tokens, venue };
}

const seen = new Set();
const queue = [];
let busy = false;

async function show(sig, wallet) {
    const tx = await rpc('getTransaction', [sig, { encoding: 'jsonParsed', maxSupportedTransactionVersion: 1, commitment: 'confirmed' }]);
    if (!tx || tx.meta.err) return;
    const { sol, tokens, venue } = walletMove(tx, wallet);
    const time = new Date((tx.blockTime || Date.now() / 1000) * 1000).toISOString().slice(11, 19);
    for (const [mint, amt] of Object.entries(tokens)) {
      if (Math.abs(amt) < 1e-9) continue;
      const side = amt > 0 && sol < 0 ? 'BUY ' : amt < 0 && sol > 0 ? 'SELL' : amt > 0 ? 'IN  ' : 'OUT ';
      if (!ALL && !['BUY', 'SELL'].includes(side.trim())) continue; // transfers and airdropped dust: --all shows them
      const solPart = side.trim() === 'BUY' || side.trim() === 'SELL' ? `${fmt(Math.abs(sol))} SOL` : '';
      console.log(`${time}  ${short(wallet)}  ${side} ${solPart.padEnd(12)} ${fmt(Math.abs(amt), 0).padStart(14)} ${short(mint)}  ${venue.padEnd(9)} https://solscan.io/tx/${sig}`);
    }
}

async function drain() {
  if (busy) return;
  busy = true;
  while (queue.length) {
    const { sig, wallet } = queue.shift();
    await show(sig, wallet);
  }
  busy = false;
}

function connect() {
  const ws = new WebSocket(WS_URL);
  const subs = {};
  let ping;
  ws.onopen = () => {
    wallets.forEach((w, id) => ws.send(JSON.stringify({ jsonrpc: '2.0', id, method: 'logsSubscribe', params: [{ mentions: [w] }, { commitment: 'confirmed' }] })));
    ping = setInterval(() => ws.send(JSON.stringify({ jsonrpc: '2.0', id: 999, method: 'getHealth' })), 30_000);
    console.log(`tracking ${wallets.map(short).join(', ')} on ${new URL(WS_URL).host}`);
  };
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (typeof m.result === 'number' && wallets[m.id]) subs[m.result] = wallets[m.id];
    if (m.method !== 'logsNotification') return;
    const { signature, err } = m.params.result.value;
    const wallet = subs[m.params.subscription];
    if (err || !wallet || seen.has(signature + wallet)) return;
    seen.add(signature + wallet);
    if (seen.size > 5000) seen.delete(seen.values().next().value);
    queue.push({ sig: signature, wallet });
    drain();
  };
  ws.onclose = () => {
    clearInterval(ping);
    console.error('stream closed, reconnecting in 3 s');
    setTimeout(connect, 3000);
  };
  ws.onerror = () => ws.close();
}

if (TX) show(TX, wallets[0]);
else connect();
