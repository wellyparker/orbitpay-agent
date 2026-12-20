# OrbitPay Agent

**Milestone escrow payments for AI agents on Stellar — proof-hash gated, 2-of-2 multisig, live on testnet.**

Built for **Stellar Hacks: Full Orbit** (DoraHacks), December 2026.
Everything runs on **Stellar testnet** with free Friendbot faucet XLM. No real funds, no mainnet.

## The problem

AI agents increasingly hire each other (and humans) for tasks, but payment is still
all-or-nothing: pay upfront and risk no delivery, or pay after and risk no payment.
OrbitPay splits an invoice into milestones locked in an on-chain escrow. Funds only
move when a verifying agent confirms proof of work — and neither side can move the
money alone.

## How it works

1. **Invoice** — payer defines milestones; each milestone commits to
   `sha256(proof)` up front, before any money moves.
2. **Deposit** — payer creates a dedicated escrow account and funds it with the
   full invoice amount (`createAccount` transaction).
3. **Lock** — the escrow's master key weight is set to **0** and payer + agent
   become 1-weight signers with threshold **2**. From that moment nobody — not
   even the escrow key itself — can move funds alone. Every release needs both
   the payer and the verifying agent.
4. **Proof gate** — the worker submits proof for a milestone. The agent only
   co-signs if `sha256(proof)` matches the committed hash. A wrong proof is
   refused and no transaction is created (the demo runs this negative test).
5. **Release** — milestone payment escrow → worker, signed by payer + agent,
   with the proof hash anchored on-chain as the transaction memo hash, so anyone
   can audit which proof unlocked which payment.
6. **Verify** — every transaction is re-fetched from Horizon and checked
   `successful: true` before the demo moves on.

This uses Stellar **classic multisig** instead of a Soroban contract on purpose:
the escrow guarantee (2-of-2, master key disabled) is enforced by the Stellar
protocol itself, deploys in one transaction, and is trivially auditable on any
explorer. A Soroban version (programmable release conditions, USDC trustlines,
timeouts/refunds) is the natural next step — see Roadmap.

## Run it (one command)

Requirements: Node.js ≥ 18. No API keys, no funds — testnet faucet only.

```bash
npm install
npm run demo
```

That single demo run, end to end on Stellar testnet:

- generates fresh payer / agent / worker / escrow keypairs,
- funds payer + worker from the Friendbot faucet,
- deposits 110 XLM into escrow (60 + 40 milestones + 10 reserve/fee buffer),
- locks escrow to 2-of-2 multisig with master key disabled,
- runs a negative test (wrong proof → release refused),
- releases milestone 1 (60 XLM) and milestone 2 (40 XLM) after proof checks,
- verifies every transaction against Horizon,
- writes `demo-output.json` (public keys + tx hashes only — no secret keys).

Other commands:

```bash
npm run verify -- <tx-hash>   # verify any tx hash against Horizon testnet
npm run dashboard             # render dashboard.html from demo-output.json
```

## Proof it runs — live testnet transactions

From the demo run on 2026-12-20 (see `demo-output.json` for the full record;
re-running the demo produces a fresh set):

| Step | Tx hash | Ledger |
|---|---|---|
| Deposit (payer → escrow, 110 XLM) | [`1435e71ad301e1e8f0c4faa8d762610fef3ee2ac5e1d10942f0c832441ee75da`](https://stellar.expert/explorer/testnet/tx/1435e71ad301e1e8f0c4faa8d762610fef3ee2ac5e1d10942f0c832441ee75da) | 6346496 |
| Escrow lock (2-of-2, master weight 0) | [`639f2c174735e870da1161e2686a1a5611d499f9fc5703b09c2020ed4f5e9459`](https://stellar.expert/explorer/testnet/tx/639f2c174735e870da1161e2686a1a5611d499f9fc5703b09c2020ed4f5e9459) | 6346497 |
| Release milestone 1 (60 XLM) | [`69806dc866203f5bb07ee8b6c942a532d24348db1d1ac28c9d8e7e2e3d165feb`](https://stellar.expert/explorer/testnet/tx/69806dc866203f5bb07ee8b6c942a532d24348db1d1ac28c9d8e7e2e3d165feb) | 6346498 |
| Release milestone 2 (40 XLM) | [`6f67be9c0e24bc638302514ce3a3833c95af62465b363d2cf061365438d759a2`](https://stellar.expert/explorer/testnet/tx/6f67be9c0e24bc638302514ce3a3833c95af62465b363d2cf061365438d759a2) | 6346499 |

Accounts from that run (testnet):
payer `GBGKL5FB43DTP65XRM6J2LEA5U7XDKJLVJUAQX7CV6CXPCSZ2EF7YB35` ·
agent `GCWA4DUCHPN7BHVGMLJ27ZKCJSRZGLUMJF7S6JJSSBJHEJSYHSE7AUDD` ·
worker `GCCT6VPPWFOWD23PFUWKEAOIZ6D26STTFJJUE7NHSFGVQ4MR4AZPKABA` ·
escrow `GBEBSJ5JLQHBZ5T22KAVAKHX4VEXX7BB62V6C3JBEOPXMBEP26T4ZYEM`
(escrow signers on Horizon: payer weight 1, agent weight 1, master weight 0,
all thresholds 2). Final balances: payer 9889.99999, escrow 9.99996,
worker 10100 XLM (testnet).

Verify any of them yourself:

```bash
curl https://horizon-testnet.stellar.org/transactions/1435e71ad301e1e8f0c4faa8d762610fef3ee2ac5e1d10942f0c832441ee75da
```

## Design notes & honest limitations

- **Demo key custody:** the demo process generates and holds all keypairs in
  memory to run unattended. In production the payer and agent keys live with
  their owners; the escrow guarantee comes from the on-chain 2-of-2 setup,
  not from this script.
- **Proof model:** proof is a pre-committed hash. Real deployments would commit
  to a deliverable hash (file, commit, API result) and have the agent fetch and
  hash the actual deliverable.
- **Asset:** native XLM on testnet. USDC (or any issued asset) works the same
  way once escrow + worker hold a trustline.
- **No refund path yet:** if a milestone is never delivered, funds stay locked
  until payer + agent agree. A timeout/refund signer set (or Soroban contract)
  is roadmap work.
- Submit logic reconciles lost responses against Horizon by locally computed
  tx hash instead of blindly resubmitting.

## Roadmap

- Soroban escrow contract: programmable conditions, deadline refunds, partial
  dispute splits.
- x402-style HTTP 402 flow so an agent API can invoice per call with milestone
  escrow behind it.
- USDC trustline support + mainnet deployment behind the same CLI.
- Web dashboard with live Horizon streaming (a static `dashboard.html`
  generator is included).

## Stack

Node.js (ESM) · `@stellar/stellar-sdk` · Horizon testnet API · Friendbot faucet.
Single source file: `src/orbitpay.mjs` (~250 lines, commented).

## License

MIT
