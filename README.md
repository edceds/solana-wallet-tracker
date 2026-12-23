# Solana wallet tracker

[![Kabal bots, every round](https://91-90-81-119.sslip.io/api/bots/badge.svg)](https://kabal.markets/bots?from=gh)
[Atom feed of every closed round](https://91-90-81-119.sslip.io/api/bots/feed.xml)

Prints every buy and sell a Solana wallet makes, live: pump.fun, PumpSwap, LaunchLab (bonk.fun), Raydium, Jupiter,
Orca, Meteora. One file, no dependencies, no API key.

```
$ node track.mjs FmNe...1M1F pv46...k8iv
tracking FmNe…1M1F, pv46…k8iv on api.mainnet-beta.solana.com
09:14:54  pv46…k8iv  BUY  0.003 SOL             3,187 4k9N…pump  PumpSwap  https://solscan.io/tx/5HXD…
09:14:54  FmNe…1M1F  SELL 1.585 SOL           545,611 7Pyg…MYGn  PumpSwap  https://solscan.io/tx/2u3y…
```

## Run it

Node 22 or newer.

```
git clone https://github.com/edceds/solana-wallet-tracker
cd solana-wallet-tracker
node track.mjs <wallet> [<wallet> ...]
```

- `--all` also prints token transfers in and out (off by default: most wallets get airdropped dust all day).
- `--tx <signature> <wallet>` decodes one transaction: what that wallet bought or sold in it.
- `RPC_URL=https://... WS_URL=wss://...` uses your own RPC. The public endpoint is fine for a few quiet wallets; it
  rate limits busy ones.

## How it works

1. `logsSubscribe` with `mentions: [wallet]` on the RPC websocket: one notification per transaction that touches the
   wallet, at `confirmed`.
2. `getTransaction` (jsonParsed, `maxSupportedTransactionVersion: 1`: Solana has version 1 transactions now, and a
   client that asks for version 0 gets error -32015 on them and silently misses those trades).
3. The wallet's SOL change (fee added back, wrapped SOL counted as SOL) against its token balance changes from
   `preTokenBalances` / `postTokenBalances`: token up and SOL down is a buy, token down and SOL up is a sell. The venue
   is the first known program in the account keys.

## Don't want to run a script?

[@kabalmarketsbot](https://t.me/kabalmarketsbot?start=gh) does this in Telegram: paste any Solana wallet and every buy,
sell and new coin it makes lands in the chat, live. 20 wallets free. It also follows ~1,000 wallets that move the
memecoin markets and pings when they buy big. Web: [kabal.markets](https://www.kabal.markets).

## License

MIT
