import "./style.css";
import { Networks, contract, nativeToScVal, rpc, scValToNative, xdr } from "@stellar/stellar-sdk";
import { StellarWalletsKit } from "@creit.tech/stellar-wallets-kit/sdk";
import { defaultModules } from "@creit.tech/stellar-wallets-kit/modules/utils";
import { Networks as KitNetworks } from "@creit.tech/stellar-wallets-kit/types";

const RPC_URL = import.meta.env.VITE_RPC_URL ?? "https://soroban-testnet.stellar.org";
const PASSPHRASE = Networks.TESTNET;
const EXPLORER = "https://stellar.expert/explorer/testnet";
const XLM = 10_000_000n;
/** Ledgers per getEvents call. */
const EVENT_WINDOW = 10_000;

interface Status {
  owner: string;
  agent: string;
  token: string;
  commitment: Uint8Array;
  paused: boolean;
  spent_today: bigint;
  nonce: bigint;
  balance: bigint;
}

type Tx<T> = contract.AssembledTransaction<T>;
interface WalletMethods {
  status(): Promise<Tx<Status>>;
  set_paused(args: { paused: boolean }): Promise<Tx<null>>;
  withdraw(args: { to: string; amount: bigint }): Promise<Tx<null>>;
}

const server = new rpc.Server(RPC_URL);
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

let walletId = "";
let status: Status | null = null;
let ownerAddress: string | null = null;

StellarWalletsKit.init({ modules: defaultModules(), network: KitNetworks.TESTNET });

function say(text: string, error = false) {
  const el = $("message");
  el.textContent = text;
  el.classList.toggle("error", error);
}

export function formatXlm(stroops: bigint): string {
  const sign = stroops < 0n ? "-" : "";
  const v = stroops < 0n ? -stroops : stroops;
  const frac = (v % XLM).toString().padStart(7, "0").replace(/0+$/, "");
  return `${sign}${(v / XLM).toLocaleString("en-US")}${frac ? "." + frac : ""} XLM`;
}

export function parseXlm(input: string): bigint {
  const m = input.trim().match(/^(\d+)(?:\.(\d{1,7}))?$/);
  if (!m) throw new Error("Enter an amount like 2 or 2.5");
  const amount = BigInt(m[1]!) * XLM + BigInt((m[2] ?? "").padEnd(7, "0"));
  if (amount <= 0n) throw new Error("Amount must be above zero");
  return amount;
}

async function client(publicKey?: string) {
  return contract.Client.from<WalletMethods>({
    contractId: walletId,
    rpcUrl: RPC_URL,
    networkPassphrase: PASSPHRASE,
    publicKey,
    signTransaction: async (txXdr: string) => {
      const { signedTxXdr, signerAddress } = await StellarWalletsKit.signTransaction(txXdr, {
        networkPassphrase: PASSPHRASE,
        address: publicKey,
      });
      return { signedTxXdr, signerAddress };
    },
  });
}

async function load() {
  say("Reading wallet...");
  const c = await client();
  status = (await c.status()).result;
  $("balance").textContent = formatXlm(status.balance);
  $("spent").textContent = formatXlm(status.spent_today);
  $("count").textContent = status.nonce.toString();
  $("state").innerHTML = status.paused ? '<span class="dot off"></span>Paused by owner' : '<span class="dot on"></span>Active';
  $("agent").textContent = status.agent;
  $("owner").textContent = status.owner;
  $("commitment").textContent = [...status.commitment].map((b) => b.toString(16).padStart(2, "0")).join("");
  $("toggle-pause").textContent = status.paused ? "Resume agent" : "Pause agent";
  $("owner-controls").hidden = ownerAddress !== status.owner;
  $("wallet").hidden = false;
  await loadPayments();
  say("");
}

async function loadPayments() {
  // RPC scans a limited ledger range per call, so walk the range it still
  // keeps in fixed windows, from the oldest ledger to the latest.
  const health = await server.getHealth();
  const topic = nativeToScVal("paid", { type: "symbol" }).toXDR("base64");
  const filters: rpc.Api.EventFilter[] = [{ type: "contract", contractIds: [walletId], topics: [[topic, "*"]] }];
  const windows: number[] = [];
  for (let from = health.oldestLedger; from <= health.latestLedger; from += EVENT_WINDOW) windows.push(from);
  const pages = await Promise.all(
    windows.map((from) =>
      server.getEvents({ startLedger: from, endLedger: Math.min(from + EVENT_WINDOW, health.latestLedger + 1), filters, limit: 1000 }),
    ),
  );
  const events = pages.flatMap((p) => p.events);
  const rows = events.reverse().map((e) => {
    const merchant = scValToNative(e.topic[1] as xdr.ScVal) as string;
    const data = scValToNative(e.value) as { amount: bigint; spent_today: bigint };
    const tr = document.createElement("tr");
    const cells = [
      new Date(e.ledgerClosedAt).toLocaleString(),
      merchant,
      formatXlm(data.amount),
      formatXlm(data.spent_today),
    ];
    cells.forEach((text, i) => {
      const td = document.createElement("td");
      td.textContent = text;
      if (i === 1) td.className = "mono";
      if (i >= 2) td.className = "num";
      tr.append(td);
    });
    const link = document.createElement("td");
    const a = document.createElement("a");
    a.href = `${EXPLORER}/tx/${e.txHash}`;
    a.target = "_blank";
    a.rel = "noreferrer";
    a.textContent = `${e.txHash.slice(0, 8)}...`;
    link.append(a);
    tr.append(link);
    return tr;
  });
  $("payments").replaceChildren(...rows);
  $("no-payments").hidden = rows.length > 0;
}

async function ownerCall(run: (c: Awaited<ReturnType<typeof client>>) => Promise<Tx<null>>, done: string) {
  if (!ownerAddress) return;
  const buttons = document.querySelectorAll("button");
  buttons.forEach((b) => (b.disabled = true));
  try {
    say("Confirm in your wallet...");
    const tx = await run(await client(ownerAddress));
    await tx.signAndSend();
    await load();
    say(done);
  } catch (err) {
    say((err as Error).message, true);
  } finally {
    buttons.forEach((b) => (b.disabled = false));
  }
}

$("lookup").addEventListener("submit", (ev) => {
  ev.preventDefault();
  walletId = ($("wallet-id") as HTMLInputElement).value.trim();
  history.replaceState(null, "", `?wallet=${walletId}`);
  load().catch((err) => say(`Could not read this wallet: ${(err as Error).message}`, true));
});

$("connect").addEventListener("click", async () => {
  try {
    const { address } = await StellarWalletsKit.authModal();
    ownerAddress = address;
    $("connect").textContent = `${address.slice(0, 4)}...${address.slice(-4)}`;
    if (status) $("owner-controls").hidden = address !== status.owner;
    if (status && address !== status.owner) say("This wallet is not the owner, so owner controls stay hidden.");
  } catch (err) {
    say((err as Error).message, true);
  }
});

$("toggle-pause").addEventListener("click", () => {
  const paused = !status?.paused;
  ownerCall((c) => c.set_paused({ paused }), paused ? "Agent payments paused." : "Agent payments resumed.");
});

$("withdraw").addEventListener("submit", (ev) => {
  ev.preventDefault();
  let amount: bigint;
  try {
    amount = parseXlm(($("withdraw-amount") as HTMLInputElement).value);
  } catch (err) {
    return say((err as Error).message, true);
  }
  ownerCall((c) => c.withdraw({ to: ownerAddress!, amount }), `Withdrew ${formatXlm(amount)}.`);
});

const preset = new URLSearchParams(location.search).get("wallet") ?? import.meta.env.VITE_WALLET_ID;
if (preset) {
  ($("wallet-id") as HTMLInputElement).value = preset;
  walletId = preset;
  load().catch((err) => say(`Could not read this wallet: ${(err as Error).message}`, true));
}
