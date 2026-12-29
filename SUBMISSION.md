# DoraHacks submission — paste-ready text (Stellar Hacks: Full Orbit)

> STATUS: BELUM SUBMIT. Jangan submit sebelum form DoraHacks terbukti fee 0
> (butuh login tomi) dan repo publik GitHub wellyparker sudah ter-push.
> Ganti `https://github.com/wellyparker/orbitpay-agent` setelah repo publik ada.

---

## Project name

OrbitPay Agent

## Tagline / short description

Milestone escrow payments for AI agents on Stellar: funds lock in a 2-of-2
multisig escrow and release per milestone only when a verifying agent confirms
proof of work. Live on Stellar testnet with verifiable transaction hashes.

## Description (long)

AI agents increasingly hire each other — and humans — for tasks, but payment is
still all-or-nothing: pay upfront and risk no delivery, or pay after and risk
no payment. OrbitPay Agent splits an invoice into milestones locked in an
on-chain escrow on Stellar.

How it works:

1. The payer defines an invoice whose milestones each commit to a proof hash
   (`sha256(proof)`) up front, before any money moves.
2. The payer deposits the full amount into a dedicated escrow account.
3. The escrow is locked down on-chain: master key weight 0, payer + verifying
   agent as 1-weight signers, threshold 2. Nobody can move the funds alone —
   the guarantee is enforced by the Stellar protocol itself.
4. The worker submits proof per milestone. The agent co-signs the release only
   if the proof hash matches the committed hash; a wrong proof is refused and
   no transaction is created (demonstrated in the demo as a negative test).
5. Each release payment carries the proof hash as its memo hash, so anyone can
   audit on-chain which proof unlocked which payment. Every transaction is
   re-fetched from Horizon and verified successful.

I deliberately used Stellar classic multisig instead of a Soroban contract for
this build: the escrow guarantee is protocol-enforced, deploys in one
transaction, and is trivially auditable on any explorer. The roadmap is a
Soroban version with programmable release conditions, deadline refunds, USDC
support, and an x402-style HTTP 402 invoicing flow for agent APIs.

## How to run

Requirements: Node.js >= 18. No API keys, no real funds — Stellar testnet with
free Friendbot faucet XLM.

```bash
npm install
npm run demo
```

One command runs the whole flow: fresh keypairs, faucet funding, 110 XLM
escrow deposit, 2-of-2 lock, wrong-proof refusal, milestone releases of
60 + 40 XLM, Horizon verification of every transaction, and a
`demo-output.json` record (public keys + tx hashes only).

## Stellar testnet proof (tx hashes)

Demo run 2026-12-20, all verified `successful: true` on Horizon testnet:

- Deposit (payer -> escrow, 110 XLM), ledger 6346496:
  https://stellar.expert/explorer/testnet/tx/1435e71ad301e1e8f0c4faa8d762610fef3ee2ac5e1d10942f0c832441ee75da
- Escrow lock (2-of-2 multisig, master weight 0), ledger 6346497:
  https://stellar.expert/explorer/testnet/tx/639f2c174735e870da1161e2686a1a5611d499f9fc5703b09c2020ed4f5e9459
- Release milestone 1 (60 XLM), ledger 6346498:
  https://stellar.expert/explorer/testnet/tx/69806dc866203f5bb07ee8b6c942a532d24348db1d1ac28c9d8e7e2e3d165feb
- Release milestone 2 (40 XLM), ledger 6346499:
  https://stellar.expert/explorer/testnet/tx/6f67be9c0e24bc638302514ce3a3833c95af62465b363d2cf061365438d759a2

Escrow account: GBEBSJ5JLQHBZ5T22KAVAKHX4VEXX7BB62V6C3JBEOPXMBEP26T4ZYEM
(signers on Horizon: payer weight 1, agent weight 1, master weight 0,
all thresholds 2). No Soroban contract ID — this build uses classic multisig
escrow; see description for why.

## Repository

https://github.com/wellyparker/orbitpay-agent

## Built with

Node.js, @stellar/stellar-sdk, Horizon testnet API, Friendbot faucet.

## Honest limitations

Demo holds all keypairs in memory to run unattended (production: payer/agent
keys stay with their owners; the guarantee is the on-chain 2-of-2 setup).
Proof is a pre-committed hash. Native testnet XLM; USDC works the same with
trustlines. No refund path yet if a milestone is never delivered — roadmap.
