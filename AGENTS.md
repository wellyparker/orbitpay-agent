# AGENTS.md — OrbitPay Agent

Instructions for AI agents (and humans) running or extending this project.

## Run (one command)

```bash
npm install && npm run demo
```

Requirements: Node.js ≥ 18, internet access to `horizon-testnet.stellar.org`
and `friendbot.stellar.org`. No API keys, no real funds — Stellar **testnet**
only, free Friendbot faucet XLM.

## What the demo does

`src/orbitpay.mjs demo` runs the full flow and prints every tx hash:
fresh keypairs → Friendbot funding → escrow deposit (110 XLM) → 2-of-2
multisig lock (master weight 0) → wrong-proof negative test (refused) →
milestone releases 60 + 40 XLM gated by proof-hash checks → Horizon
verification of each tx → writes `demo-output.json` (public data only).

Other commands: `npm run verify -- <tx-hash>`, `npm run dashboard`.

## Rules

- **Testnet only.** Never point this at mainnet (`Networks.PUBLIC`) or fund
  these keypairs with real XLM. Keys are throwaway, generated per run,
  held in memory, never written to disk.
- Never commit secret keys. `demo-output.json` contains public keys and tx
  hashes only — keep it that way.
- A release must never be signed unless `sha256(proof)` matches the hash
  committed in the invoice. The negative test in the demo guards this.
- If a submit response is lost, reconcile via the locally computed tx hash
  on Horizon before resubmitting (already implemented in `submit()`).

## Layout

- `src/orbitpay.mjs` — entire app (CLI: demo / verify / dashboard)
- `demo-output.json` — record of the latest demo run (public keys, tx hashes)
- `dashboard.html` — generated static summary (`npm run dashboard`)
- `README.md` — project description + live testnet tx proof
- `SUBMISSION.md` — DoraHacks submission text (paste-ready)
