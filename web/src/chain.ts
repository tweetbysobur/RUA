/**
 * Everything the dashboard reads from or sends to Stellar. Values on screen
 * come from here, from the owner's own local file, or from local settings.
 */
import { Account, Asset, Contract, Keypair, Networks, TransactionBuilder, contract, nativeToScVal, rpc, scValToNative, xdr } from "@stellar/stellar-sdk";
import { StellarWalletsKit } from "@creit.tech/stellar-wallets-kit/sdk";
import { toHex } from "@agent/constants";
import type { PaidEvent, WalletEvent } from "./alerts";
import { SALT, siteWallet } from "./app/home";
import { eventWindows } from "./app/logic";
import { patient, pause, send } from "./app/lost";
import { throughWindow } from "./wallet-window";
import { DEMO_VERIFIER, DEMO_WALLET_WASM } from "./config";

export const RPC_URL = import.meta.env.VITE_RPC_URL ?? "https://soroban-testnet.stellar.org";
export const PASSPHRASE = Networks.TESTNET;
export const EXPLORER = "https://stellar.expert/explorer/testnet";
/** Ledgers per getEvents call. */
const EVENT_WINDOW = 10_000;

// The Stellar SDK asks through the page's own fetch.
globalThis.fetch = patient(globalThis.fetch.bind(globalThis), RPC_URL);
export const server = new rpc.Server(RPC_URL);

export interface Status {
  owner: string;
  pending_owner?: string;
  recovery?: string;
  recovery_delay: bigint;
  recovery_new_owner?: string;
  recovery_eta: bigint;
  token: string;
  verifier: string;
  paused: boolean;
  mandates: number;
  balance: bigint;
}

export interface Mandate {
  id: number;
  agent: string;
  commitment: Uint8Array;
  valid_from: bigint;
  valid_until: bigint;
  status: number;
  spent: bigint;
  nonce: bigint;
}

export const STATUS_NAMES = ["Active", "Paused", "Revoked", "Completed"] as const;

type Tx<T> = contract.AssembledTransaction<T>;
export interface WalletMethods {
  status(): Promise<Tx<Status>>;
  mandate(args: { id: number }): Promise<Tx<contract.Result<Omit<Mandate, "id">>>>;
  pay(args: { mandate_id: number; merchant: string; amount: bigint; reference: Buffer; proof: { a: Buffer; b: Buffer; c: Buffer } }): Promise<Tx<unknown>>;
  set_paused(args: { paused: boolean }): Promise<Tx<null>>;
  withdraw(args: { to: string; amount: bigint }): Promise<Tx<unknown>>;
  create_mandate(args: { agent: string; commitment: Buffer; valid_from: bigint; valid_until: bigint }): Promise<Tx<unknown>>;
  set_mandate_status(args: { id: number; status: number }): Promise<Tx<unknown>>;
  revoke_mandate(args: { id: number }): Promise<Tx<unknown>>;
  complete_mandate(args: { id: number }): Promise<Tx<unknown>>;
  set_mandate_window(args: { id: number; valid_until: bigint }): Promise<Tx<unknown>>;
  replace_mandate_policy(args: { id: number; commitment: Buffer }): Promise<Tx<unknown>>;
  propose_owner(args: { new_owner: string }): Promise<Tx<null>>;
  accept_owner(): Promise<Tx<unknown>>;
  set_recovery(args: { recovery: string | undefined; delay: bigint }): Promise<Tx<unknown>>;
  start_recovery(args: { new_owner: string }): Promise<Tx<unknown>>;
  cancel_recovery(): Promise<Tx<unknown>>;
  finish_recovery(): Promise<Tx<unknown>>;
}

export type WalletClient = contract.Client & WalletMethods;

const connection = { rpcUrl: RPC_URL, networkPassphrase: PASSPHRASE };
/** Signs in the browser wallet of the connected account. */
const signing = (signer: string) => ({
  publicKey: signer,
  signTransaction: async (txXdr: string) => {
    const { signedTxXdr, signerAddress } = await throughWindow(() => StellarWalletsKit.signTransaction(txXdr, { networkPassphrase: PASSPHRASE, address: signer }));
    return { signedTxXdr, signerAddress };
  },
});

export async function client(walletId: string, signer?: string): Promise<WalletClient> {
  return (await contract.Client.from<WalletMethods>({ contractId: walletId, ...connection, ...(signer ? signing(signer) : {}) })) as WalletClient;
}

/** Signs with the key of an agent this browser runs. */
export async function agentClient(walletId: string, agent: Keypair): Promise<WalletClient> {
  const signer = { publicKey: agent.publicKey(), ...contract.basicNodeSigner(agent, PASSPHRASE) };
  return (await contract.Client.from<WalletMethods>({ contractId: walletId, ...connection, ...signer })) as WalletClient;
}

/** The wallet `account` made on the site, or null if it has none. */
export async function findSiteWallet(account: string): Promise<string | null> {
  const id = siteWallet(account);
  const { entries } = await server.getLedgerEntries(new Contract(id).getFootprint());
  return entries.length ? id : null;
}

/** A new account does not exist until it holds XLM. Friendbot gives it testnet XLM. */
export async function ensureAccount(account: string) {
  // `server.getAccount` calls every failure "not found", a lost request too. This tells them apart.
  const key = xdr.LedgerKey.account(new xdr.LedgerKeyAccount({ accountId: Keypair.fromPublicKey(account).xdrPublicKey() }));
  if ((await server.getLedgerEntries(key)).entries.length) return;
  const res = await fetch(`https://friendbot.stellar.org/?addr=${encodeURIComponent(account)}`).catch(() => null);
  if (!res?.ok) throw new Error("Friendbot, the testnet faucet, did not give this account any XLM. Try again in a minute.");
}

/** A new wallet owned by `owner`: the published wallet code and verifier, holding testnet XLM. */
export async function createWallet(owner: string): Promise<contract.AssembledTransaction<unknown>> {
  await ensureAccount(owner);
  return contract.Client.deploy(
    { owner, token: Asset.native().contractId(PASSPHRASE), verifier: DEMO_VERIFIER },
    { ...connection, ...signing(owner), wasmHash: DEMO_WALLET_WASM, salt: SALT, simulate: true },
  );
}

/** Moves the wallet's token from the connected account into the wallet. */
export async function addMoney(token: string, from: string, walletId: string, amount: bigint): Promise<contract.AssembledTransaction<unknown>> {
  await ensureAccount(from);
  const tx = await contract.AssembledTransaction.build<unknown>({
    ...connection,
    ...signing(from),
    contractId: token,
    method: "transfer",
    args: [nativeToScVal(from, { type: "address" }), nativeToScVal(walletId, { type: "address" }), nativeToScVal(amount, { type: "i128" })],
    parseResultXdr: () => null,
    simulate: true,
  });
  if (tx.simulation && rpc.Api.isSimulationError(tx.simulation)) throw new Error("The transfer was refused. Check that your account holds that much.");
  return tx;
}

/** What the wallet's token calls itself: "native" for XLM, "CODE:ISSUER" for an issued asset. */
export async function tokenName(token: string): Promise<string> {
  const reader = new Account("GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF", "0");
  const call = new TransactionBuilder(reader, { fee: "100", networkPassphrase: PASSPHRASE }).addOperation(new Contract(token).call("name")).setTimeout(30).build();
  const sim = await server.simulateTransaction(call);
  if (rpc.Api.isSimulationError(sim) || !sim.result) throw new Error("The token did not answer with its name");
  return String(scValToNative(sim.result.retval));
}

export async function readMandates(c: WalletClient, count: number): Promise<Mandate[]> {
  const ids = Array.from({ length: count }, (_, i) => i + 1);
  return Promise.all(ids.map(async (id) => ({ id, ...(await c.mandate({ id })).result.unwrap() })));
}

export interface EventScan {
  paid: PaidEvent[];
  other: WalletEvent[];
  /** Ledger range RPC still keeps, so the page can say what it covers. */
  fromLedger: number;
  toLedger: number;
}

const sym = (s: string) => nativeToScVal(s, { type: "symbol" }).toXDR("base64");
const WATCHED = ["paid", "mandate", "mandate_status", "mandate_window", "mandate_policy", "paused", "recovery_started", "recovery_cancelled", "owner_changed", "withdraw"] as const;

/** All of the wallet's events RPC still keeps, oldest first. */
export async function scanEvents(walletId: string): Promise<EventScan> {
  const health = await server.getHealth();
  // RPC takes at most 5 topic patterns per filter; "**" matches any further topics.
  const filters: rpc.Api.EventFilter[] = [WATCHED.slice(0, 5), WATCHED.slice(5)].map((names) => ({
    type: "contract",
    contractIds: [walletId],
    topics: names.map((t) => [sym(t), "**"]),
  }));
  const windows = eventWindows(health.oldestLedger, health.latestLedger, EVENT_WINDOW);
  const pages = await Promise.all(
    windows.map((from) => server.getEvents({ startLedger: from, endLedger: Math.min(from + EVENT_WINDOW, health.latestLedger + 1), filters, limit: 1000 })),
  );
  const paid: PaidEvent[] = [];
  const other: WalletEvent[] = [];
  for (const e of pages.flatMap((p) => p.events)) {
    const topics = e.topic.map((t) => scValToNative(t as xdr.ScVal));
    const name = String(topics[0]);
    const data = scValToNative(e.value) as Record<string, unknown>;
    const at = Math.floor(new Date(e.ledgerClosedAt).getTime() / 1000);
    if (name === "paid") {
      const reference = data.reference instanceof Uint8Array ? toHex(data.reference) : undefined;
      paid.push({
        kind: "paid",
        at,
        tx: e.txHash,
        merchant: String(topics[1]),
        mandate: Number(topics[2]),
        amount: BigInt(data.amount as bigint),
        spent: BigInt(data.spent as bigint),
        ...(reference ? { reference } : {}),
      });
      continue;
    }
    const mandate = topics[1] !== undefined && /^mandate/.test(name) ? Number(topics[1]) : undefined;
    other.push({ kind: name as WalletEvent["kind"], at, tx: e.txHash, ...(mandate ? { mandate } : {}), detail: describe(name, mandate, data) });
  }
  return { paid, other, fromLedger: windows[0]!, toLedger: health.latestLedger };
}

function describe(name: string, mandate: number | undefined, d: Record<string, unknown>): string {
  switch (name) {
    case "mandate":
      return `Mandate ${mandate} issued to ${d.agent}`;
    case "mandate_status":
      return `Mandate ${mandate} is now ${STATUS_NAMES[Number(d.status)] ?? "changed"}`;
    case "mandate_window":
      return `Mandate ${mandate} now ends ${new Date(Number(d.valid_until) * 1000).toLocaleString()}`;
    case "mandate_policy":
      return `Mandate ${mandate} got a new policy`;
    case "paused":
      return d.paused ? "All agent payments paused" : "Agent payments resumed";
    case "recovery_started":
      return `New owner proposed: ${d.new_owner}. It can finish after ${new Date(Number(d.eta) * 1000).toLocaleString()}.`;
    case "recovery_cancelled":
      return "Recovery cancelled by the owner";
    case "owner_changed":
      return `Owner is now ${d.owner}`;
    default:
      return name;
  }
}

/** Network fee charged for a confirmed transaction, or null if RPC no longer keeps it. */
export async function feeCharged(hash: string): Promise<bigint | null> {
  const tx = await server.getTransaction(hash);
  if (tx.status === rpc.Api.GetTransactionStatus.NOT_FOUND) return null;
  return BigInt(tx.resultXdr.feeCharged.toString());
}

/**
 * Sign and send, then wait for the ledger. `onSent` runs once the network may
 * have the transaction. Returns the hash only after the ledger reports success.
 */
export async function submit(tx: contract.AssembledTransaction<unknown>, onSent?: (hash: string) => void): Promise<string> {
  await tx.sign();
  const hash = toHex(tx.signed!.hash());
  await send(() => server.sendTransaction(tx.signed!));
  onSent?.(hash);
  const until = Date.now() + 90_000;
  while (Date.now() < until) {
    const got = await server.getTransaction(hash).catch(() => null);
    if (got?.status === rpc.Api.GetTransactionStatus.SUCCESS) return hash;
    if (got?.status === rpc.Api.GetTransactionStatus.FAILED) throw new Error("The ledger refused the transaction. No money moved.");
    await pause(1500);
  }
  throw new Error("Testnet has not confirmed it yet. Open the transaction to see what happened before you try again.");
}
