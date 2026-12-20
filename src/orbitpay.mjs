#!/usr/bin/env node
/**
 * OrbitPay Agent — milestone escrow for agent-to-agent payments on Stellar.
 *
 * Built for Stellar Hacks: Full Orbit (DoraHacks), Dec 2026.
 * TESTNET ONLY. No real funds. Keys generated here are throwaway testnet keys.
 *
 * How it works (Stellar classic multisig escrow — no mock, real testnet txs):
 *   1. Payer + worker accounts are funded by the free testnet Friendbot faucet.
 *   2. Payer creates a dedicated escrow account and deposits the full invoice
 *      amount into it (createAccount = the deposit transaction).
 *   3. The escrow account is locked down: its master key weight is set to 0
 *      and payer + agent become 1-weight signers with threshold 2. Nobody —
 *      not even the escrow key itself — can move funds alone. Every release
 *      needs BOTH the payer and the verifying agent to sign.
 *   4. The agent verifies a proof-of-work hash for each milestone. Only if
 *      sha256(proof) matches the hash committed in the invoice does the agent
 *      co-sign the release. A wrong proof is refused (demonstrated in demo).
 *   5. Milestone payments escrow -> worker carry the proof hash as memo hash,
 *      so anyone can audit on-chain which proof unlocked which payment.
 *   6. Every transaction is re-fetched from Horizon and checked successful.
 *
 * Usage:
 *   npm run demo              full end-to-end demo on testnet (one command)
 *   npm run verify -- <hash>  verify one tx hash against Horizon testnet
 *   npm run dashboard         render dashboard.html from demo-output.json
 */
import { createHash } from 'node:crypto';
import { writeFileSync, readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import {
  Keypair, Horizon, Networks, TransactionBuilder, Operation, Asset, Memo, BASE_FEE,
} from '@stellar/stellar-sdk';

const HORIZON = 'https://horizon-testnet.stellar.org';
const FRIENDBOT = 'https://friendbot.stellar.org';
const EXPLORER = 'https://stellar.expert/explorer/testnet/tx/';
const server = new Horizon.Server(HORIZON);
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

const sha256 = (s) => createHash('sha256').update(s).digest();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log(...a);

async function fundWithFriendbot(publicKey, label) {
  const res = await fetch(`${FRIENDBOT}/?addr=${encodeURIComponent(publicKey)}`);
  if (!res.ok) throw new Error(`Friendbot failed for ${label}: HTTP ${res.status} ${await res.text()}`);
  log(`  faucet: ${label} funded (${publicKey.slice(0, 8)}…)`);
}

async function loadAccount(publicKey) {
  for (let i = 0; i < 10; i++) {
    try { return await server.loadAccount(publicKey); }
    catch { await sleep(1500); }
  }
  throw new Error(`Account ${publicKey} never appeared on Horizon`);
}

async function submit(tx, label) {
  // Hash is known locally before submission, so a lost response can be
  // reconciled against Horizon instead of blindly resubmitting.
  const localHash = tx.hash().toString('hex');
  let lastErr;
  for (let attempt = 1; attempt <= 5; attempt++) {
    try {
      const res = await server.submitTransaction(tx);
      log(`  tx ${label}: ${res.hash}`);
      log(`     ${EXPLORER}${res.hash}`);
      return res.hash;
    } catch (err) {
      lastErr = err;
      // Did it land despite the error (e.g. response lost in transit)?
      try {
        const onChain = await server.transactions().transaction(localHash).call();
        if (onChain.successful) {
          log(`  tx ${label}: ${localHash} (recovered via Horizon after submit error)`);
          log(`     ${EXPLORER}${localHash}`);
          return localHash;
        }
      } catch { /* not on chain yet — retry */ }
      log(`  submit ${label} attempt ${attempt} failed (${err.message}), retrying…`);
      await sleep(3000 * attempt);
    }
  }
  throw lastErr;
}

/** Re-fetch a tx from Horizon and assert it succeeded. Returns proof record. */
async function verifyTx(hash, label) {
  // Raw Horizon REST (SDK v17 shadows `ledger` with a link function).
  const res = await fetch(`${HORIZON}/transactions/${hash}`);
  if (!res.ok) throw new Error(`Horizon lookup failed for ${hash}: HTTP ${res.status}`);
  const tx = await res.json();
  if (!tx.successful) throw new Error(`Tx ${hash} (${label}) is NOT successful on Horizon`);
  log(`  verified on Horizon: ${label} successful, ledger ${tx.ledger}`);
  return { label, hash, ledger: tx.ledger, successful: true, explorer: EXPLORER + hash };
}

async function balanceOf(publicKey) {
  const acct = await server.loadAccount(publicKey);
  const native = acct.balances.find((b) => b.asset_type === 'native');
  return native ? native.balance : '0';
}

/**
 * Agent gate: the agent only co-signs a release when the submitted proof
 * hashes to the value committed in the invoice. Returns true/false.
 */
function agentVerifyProof(invoice, milestone, submittedProof) {
  const digest = sha256(submittedProof).toString('hex');
  const ok = digest === milestone.proofHash;
  log(`  agent proof check [${milestone.name}]: ${ok ? 'MATCH — co-signing release' : 'MISMATCH — release REFUSED'}`);
  return ok;
}

async function demo() {
  log('OrbitPay Agent — Stellar testnet milestone escrow demo');
  log('Network: Stellar TESTNET (free faucet XLM, no real funds)\n');

  // --- Actors -------------------------------------------------------------
  const payer = Keypair.random();   // client who funds the invoice
  const agent = Keypair.random();   // verifying agent (co-signer, holds no funds)
  const worker = Keypair.random();  // freelancer / worker agent who gets paid
  const escrow = Keypair.random();  // dedicated escrow account per invoice
  log('Actors (fresh testnet keypairs):');
  for (const [name, kp] of [['payer', payer], ['agent', agent], ['worker', worker], ['escrow', escrow]]) {
    log(`  ${name.padEnd(7)} ${kp.publicKey()}`);
  }

  // --- Invoice with committed proof hashes --------------------------------
  const invoice = {
    id: 'INV-ORBIT-001',
    totalXlm: '110', // 60 + 40 milestones + 10 buffer for reserve/fees
    milestones: [
      { name: 'Milestone 1 — prototype delivered', amountXlm: '60',
        proof: 'orbitpay-demo:milestone-1:prototype-v1-delivered' },
      { name: 'Milestone 2 — final delivery', amountXlm: '40',
        proof: 'orbitpay-demo:milestone-2:final-delivery-accepted' },
    ],
  };
  for (const m of invoice.milestones) m.proofHash = sha256(m.proof).toString('hex');
  log(`\nInvoice ${invoice.id}: ${invoice.totalXlm} XLM escrow, ` +
      invoice.milestones.map((m) => `${m.amountXlm} XLM`).join(' + ') + ' milestones');

  const proofs = [];

  // --- 1. Faucet ----------------------------------------------------------
  log('\n[1] Funding payer + worker from Friendbot faucet…');
  await fundWithFriendbot(payer.publicKey(), 'payer');
  await fundWithFriendbot(worker.publicKey(), 'worker');
  const payerAcct = await loadAccount(payer.publicKey());
  await loadAccount(worker.publicKey());
  log(`  payer balance: ${await balanceOf(payer.publicKey())} XLM (testnet)`);

  // --- 2. Deposit: payer creates + funds the escrow account ---------------
  log('\n[2] Payer deposits into escrow (createAccount)…');
  const depositTx = new TransactionBuilder(payerAcct, {
    fee: BASE_FEE, networkPassphrase: Networks.TESTNET,
  })
    .addOperation(Operation.createAccount({
      destination: escrow.publicKey(), startingBalance: invoice.totalXlm,
    }))
    .addMemo(Memo.text(invoice.id))
    .setTimeout(120)
    .build();
  depositTx.sign(payer);
  proofs.push(await verifyTx(await submit(depositTx, 'deposit'), 'deposit'));

  // --- 3. Lock escrow: master weight 0, payer+agent threshold 2 -----------
  log('\n[3] Locking escrow to 2-of-2 multisig (payer + agent), master key disabled…');
  const escrowAcct = await loadAccount(escrow.publicKey());
  const lockTx = new TransactionBuilder(escrowAcct, {
    fee: BASE_FEE, networkPassphrase: Networks.TESTNET,
  })
    .addOperation(Operation.setOptions({
      masterWeight: 0,
      lowThreshold: 2, medThreshold: 2, highThreshold: 2,
      signer: { ed25519PublicKey: payer.publicKey(), weight: 1 },
    }))
    .addOperation(Operation.setOptions({
      signer: { ed25519PublicKey: agent.publicKey(), weight: 1 },
    }))
    .setTimeout(120)
    .build();
  lockTx.sign(escrow); // last time the escrow master key can ever sign
  proofs.push(await verifyTx(await submit(lockTx, 'escrow-lock'), 'escrow-lock'));
  log('  escrow can now only move with payer AND agent signatures together.');

  // --- 4. Negative test: wrong proof must be refused ----------------------
  log('\n[4] Negative test — worker submits a WRONG proof for milestone 1…');
  const refused = !agentVerifyProof(invoice, invoice.milestones[0], 'orbitpay-demo:fake-proof');
  if (!refused) throw new Error('Agent accepted a wrong proof — bug!');
  log('  correctly refused: no transaction was created or signed.');

  // --- 5. Milestone releases ----------------------------------------------
  for (const [i, m] of invoice.milestones.entries()) {
    log(`\n[${5 + i}] ${m.name}: worker submits proof, agent verifies…`);
    if (!agentVerifyProof(invoice, m, m.proof)) throw new Error('Valid proof rejected — bug!');
    const src = await loadAccount(escrow.publicKey());
    const releaseTx = new TransactionBuilder(src, {
      fee: BASE_FEE, networkPassphrase: Networks.TESTNET,
    })
      .addOperation(Operation.payment({
        destination: worker.publicKey(), asset: Asset.native(), amount: m.amountXlm,
      }))
      .addMemo(Memo.hash(sha256(m.proof))) // proof hash anchored on-chain
      .setTimeout(120)
      .build();
    releaseTx.sign(payer, agent); // 2-of-2: neither alone is enough
    proofs.push(await verifyTx(
      await submit(releaseTx, `release-${i + 1}`), `release-${i + 1}`));
    log(`  worker balance now: ${await balanceOf(worker.publicKey())} XLM (testnet)`);
  }

  // --- 6. Final state -------------------------------------------------------
  const finalBalances = {
    payer: await balanceOf(payer.publicKey()),
    escrow: await balanceOf(escrow.publicKey()),
    worker: await balanceOf(worker.publicKey()),
  };
  log('\nFinal balances (testnet XLM):', finalBalances);

  const output = {
    project: 'OrbitPay Agent',
    network: 'stellar-testnet',
    horizon: HORIZON,
    ranAt: new Date().toISOString(),
    invoice: {
      id: invoice.id, totalXlm: invoice.totalXlm,
      milestones: invoice.milestones.map(({ name, amountXlm, proofHash }) =>
        ({ name, amountXlm, proofHash })),
    },
    accounts: {
      payer: payer.publicKey(), agent: agent.publicKey(),
      worker: worker.publicKey(), escrow: escrow.publicKey(),
    },
    transactions: proofs,
    finalBalancesXlm: finalBalances,
    note: 'Testnet only — free faucet XLM, no real funds. Secret keys are NOT stored in this file.',
  };
  writeFileSync(join(ROOT, 'demo-output.json'), JSON.stringify(output, null, 2) + '\n');
  log('\nWrote demo-output.json (public keys + tx hashes only, no secrets).');
  log('Demo complete: deposit, 2-of-2 escrow lock, proof-gated releases — all verified on Horizon.');
}

async function verify(hash) {
  if (!hash) { console.error('Usage: npm run verify -- <tx-hash>'); process.exit(2); }
  const rec = await verifyTx(hash, 'manual-check');
  console.log(JSON.stringify(rec, null, 2));
}

function dashboard() {
  const path = join(ROOT, 'demo-output.json');
  if (!existsSync(path)) { console.error('Run `npm run demo` first.'); process.exit(2); }
  const d = JSON.parse(readFileSync(path, 'utf8'));
  const rows = d.transactions.map((t) =>
    `<tr><td>${t.label}</td><td><a href="${t.explorer}">${t.hash.slice(0, 16)}…</a></td>` +
    `<td>${t.ledger}</td><td>${t.successful ? 'successful' : 'FAILED'}</td></tr>`).join('\n');
  const html = `<!doctype html><meta charset="utf-8"><title>OrbitPay Agent — testnet demo</title>
<style>body{font-family:system-ui;margin:2rem;background:#0b1020;color:#e8ecff}
a{color:#7dd3fc}table{border-collapse:collapse}td,th{border:1px solid #334;padding:.4rem .8rem}</style>
<h1>OrbitPay Agent</h1>
<p>Milestone escrow for agent payments on <b>Stellar testnet</b> (free faucet XLM, no real funds).</p>
<p>Invoice ${d.invoice.id} — ${d.invoice.totalXlm} XLM escrow, milestones ` +
    d.invoice.milestones.map((m) => `${m.amountXlm} XLM`).join(' + ') + `, proof-hash gated, 2-of-2 multisig (payer + agent).</p>
<p>Ran at ${d.ranAt}</p>
<table><tr><th>Step</th><th>Tx hash</th><th>Ledger</th><th>Status</th></tr>${rows}</table>
<p>Final balances (testnet XLM): payer ${d.finalBalancesXlm.payer} · escrow ${d.finalBalancesXlm.escrow} · worker ${d.finalBalancesXlm.worker}</p>`;
  writeFileSync(join(ROOT, 'dashboard.html'), html);
  log('Wrote dashboard.html — open it in any browser.');
}

const cmd = process.argv[2] || 'demo';
if (cmd === 'demo') await demo();
else if (cmd === 'verify') await verify(process.argv[3]);
else if (cmd === 'dashboard') dashboard();
else { console.error(`Unknown command: ${cmd} (demo | verify | dashboard)`); process.exit(2); }
