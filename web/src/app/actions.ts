/** Owner actions: review with the real fee, then the wallet prompt, then the ledger. */
import { StrKey, type contract, rpc } from "@stellar/stellar-sdk";
import { isUnreachable, pause } from "./lost";
import { type WalletClient, addMoney, client, createWallet, ensureAccount, submit } from "../chain";
import { esc, formatAmount, formatXlm, isContractId, parseAmount, short, when } from "../ui/format";
import { icon } from "../ui/icons";
import { toast } from "../ui/toast";
import { siteWallet } from "./home";
import { keptFor, nowSec, settle, state } from "./state";
import { keepAgent } from "../agent/keep";
import { type PolicyFile, commitmentOf, newSalt } from "../agent/prover";
import { newAgent } from "../agent/run";
import { WalletWindowError, stopWaiting } from "../wallet-window";
import { WEB_SHOP } from "@agent/web-shop-terms";
import { wireShop } from "./shop-actions";
import { txLink } from "./views";

export interface Hooks {
  say(text: string, error?: boolean): void;
  render(): void;
  load(): Promise<void>;
  signIn(): Promise<void>;
  signOut(): void;
  /** Opens a wallet by its contract ID. */
  open(walletId: string): Promise<void>;
  /** Looks again for the account's own wallet. */
  find(): Promise<void>;
}

type Tx = contract.AssembledTransaction<unknown>;
type Build = (c: WalletClient) => Promise<Tx>;

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const value = (id: string) => $<HTMLInputElement>(id).value.trim();
const unix = (id: string) => BigInt(Math.floor(new Date(value(id)).getTime() / 1000));
function hex32(s: string): Buffer {
  if (!/^[0-9a-f]{64}$/i.test(s)) throw new Error("A commitment is 64 hex characters, as zkpay prints it");
  return Uint8Array.from(s.match(/../g)!.map((h) => parseInt(h, 16))) as Buffer;
}
function account(id: string): string {
  const address = value(id);
  if (!StrKey.isValidEd25519PublicKey(address)) throw new Error("A Stellar account address starts with G and has 56 characters.");
  return address;
}
const cancelled = (message: string) => /reject|declin|cancel/i.test(message);

let sequence = 0;

export function closeReview() {
  sequence++;
  $("review").hidden = true;
}

/** A call on the open wallet. */
function act(hooks: Hooks, title: string, detail: string, build: Build, after = hooks.load) {
  const wallet = state.walletId;
  review(hooks, title, detail, wallet, async (signer) => {
    await ensureAccount(signer);
    return build(await client(wallet, signer));
  }, after);
}

/** After money moved: reads the wallet until the new balance is there, since one of testnet's servers can be a moment behind. Then says it. */
const showBalance = (hooks: Hooks) => {
  const wallet = state.walletId;
  const before = state.status!.balance;
  return async () => {
    const run = sequence;
    for (let attempt = 0; attempt < 6; attempt++) {
      await hooks.load();
      if (state.walletId !== wallet || run !== sequence) return;
      if (state.status!.balance !== before) {
        $("review").insertAdjacentHTML("beforeend", `<p role="status">Wallet balance: <strong>${formatAmount(state.status!.balance)}</strong></p>`);
        return;
      }
      await pause(1500);
    }
  };
};

/** Shows a transaction and its fee, asks the browser wallet to sign it, and runs `after` once the ledger has it. */
function review(hooks: Hooks, title: string, detail: string, wallet: string, build: (signer: string) => Promise<Tx>, after: () => Promise<void>) {
  if (!state.ownerAddress) return hooks.say("Sign in first.", true);
  const run = ++sequence;
  const signer = state.ownerAddress;
  const box = $("review");
  box.innerHTML = `<h2 tabindex="-1">${esc(title)}</h2><p>${esc(detail)}</p>
    <dl class="doc">
      <div><dt>Network</dt><dd>Stellar testnet</dd></div>
      <div><dt>Wallet</dt><dd class="mono">${esc(wallet)}</dd></div>
      <div><dt>Signing account</dt><dd class="mono">${esc(signer)}</dd></div>
      <div><dt>Network fee, at most</dt><dd id="review-fee">Working it out...</dd></div>
    </dl>
    <p id="review-state" role="status"></p>
    <div class="row"><button id="review-go" type="button" disabled>Confirm in wallet</button><button id="review-cancel" type="button" class="ghost">Cancel</button></div>`;
  box.hidden = false;
  box.scrollIntoView({ block: "nearest" });
  box.querySelector("h2")!.focus({ preventScroll: true });
  const status = $("review-state");
  const go = $<HTMLButtonElement>("review-go");
  const cancel = $<HTMLButtonElement>("review-cancel");
  let signing = false;
  cancel.onclick = () => {
    if (stopWaiting() || !signing) return closeReview();
    status.textContent = "You already signed it, so it cannot be cancelled here.";
  };
  const fail = (err: unknown) => {
    const { message } = err as Error;
    status.className = "attention";
    if (err instanceof WalletWindowError) {
      status.textContent = message;
      return;
    }
    status.textContent = cancelled(message) ? "You cancelled in your wallet. Nothing was sent." : `Failed: ${message}`;
  };

  // The transaction is built (simulated, read only) before the owner is asked to sign it.
  const prepared = (async () => {
    const tx = await build(signer);
    if (tx.simulation && rpc.Api.isSimulationError(tx.simulation)) throw new Error(tx.simulation.error.split("\n")[0]!);
    return tx;
  })();
  prepared.then(
    (tx) => {
      if (run !== sequence) return;
      $("review-fee").textContent = tx.built ? formatXlm(BigInt(tx.built.fee)) : "-";
      go.disabled = false;
    },
    (err) => {
      if (run !== sequence) return;
      $("review-fee").textContent = "-";
      fail(err);
      if (!isUnreachable(err)) return;
      go.textContent = "Try again";
      go.disabled = false;
      go.onclick = () => review(hooks, title, detail, wallet, build, after);
    },
  );

  go.onclick = async () => {
    go.disabled = signing = true;
    status.className = "";
    status.textContent = "Waiting for your wallet. Confirm the transaction there.";
    let sent = "";
    try {
      const hash = await submit(await prepared, (h) => {
        sent = h;
        cancel.disabled = true;
        status.innerHTML = `Sent, waiting for the ledger. ${txLink(h)}`;
      });
      box.innerHTML = `<h2>${esc(title)}</h2><p role="status">Done, confirmed by the ledger. ${txLink(hash)}</p>`;
      toast(`${esc(title)}: confirmed. ${txLink(hash).replace(`>${hash}<`, `>${short(hash)}<`)}`);
      await after();
    } catch (err) {
      signing = false;
      fail(err);
      if (sent) status.innerHTML += ` ${txLink(sent)}`;
      cancel.disabled = false;
      // A sent transaction must not be sent again from here.
      go.disabled = Boolean(sent);
    }
  };
}

function onSubmit(id: string, hooks: Hooks, fn: () => void | Promise<void>) {
  document.getElementById(id)?.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    try {
      await fn();
    } catch (e) {
      hooks.say((e as Error).message, true);
    }
  });
}
const onClick = (id: string, fn: () => void) => document.getElementById(id)?.addEventListener("click", fn);

/** The screens before a wallet is open: sign in, and make or open a wallet. */
function wireGate(hooks: Hooks) {
  onClick("sign-in", () => void hooks.signIn());
  onClick("sign-out", hooks.signOut);
  onClick("still", () => {
    state.still = !state.still;
    $("still").closest(".gate-art")!.classList.toggle("still", state.still);
    $("still").setAttribute("aria-pressed", String(state.still));
    $("still").innerHTML = icon(state.still ? "play" : "pause");
  });
  onClick("find-again", () => void hooks.find());
  onClick("create-wallet", () => {
    const id = siteWallet(state.ownerAddress!);
    review(hooks, "Create your RUA wallet", "A new wallet contract on Stellar testnet. Your account is the owner, and nobody else can change it.", id, createWallet, () => hooks.open(id));
  });
  onSubmit("open-wallet", hooks, () => {
    const id = value("own-wallet-id");
    if (!isContractId(id)) throw new Error("A wallet contract ID starts with C and has 56 characters.");
    void hooks.open(id);
  });
}

export function wire(hooks: Hooks, page: string, arg?: string) {
  wireGate(hooks);
  const s = state.status;
  if (!s) return;
  onClick("toggle-pause", () =>
    act(hooks, s.paused ? "Resume agent payments" : "Pause all agent payments", s.paused ? "Mandates can be used again." : "No agent can pay under any mandate until you resume.", (c) =>
      c.set_paused({ paused: !s.paused }),
    ),
  );
  onClick("cancel-recovery", () => act(hooks, "Cancel recovery", "Ownership stays with you. Payments stay paused until you resume them.", (c) => c.cancel_recovery()));
  onSubmit("start-recovery", hooks, () => {
    const next = account("recovery-owner");
    act(hooks, "Start recovery", `Agent payments stop now. After the delay, ${next} can become the owner. The owner can still cancel.`, (c) => c.start_recovery({ new_owner: next }));
  });
  onClick("finish-recovery", () => act(hooks, "Finish recovery", `${state.status!.recovery_new_owner} becomes the owner. Agent payments stay paused until they resume them.`, (c) => c.finish_recovery()));
  onClick("accept-owner", () => act(hooks, "Accept ownership", `You become the owner of ${state.walletId}.`, (c) => c.accept_owner()));
  onSubmit("add-money", hooks, () => {
    const amount = parseAmount(value("add-amount"));
    const wallet = state.walletId;
    review(hooks, `Add ${formatAmount(amount)}`, "Moves from your account into this wallet. You can withdraw it again at any time.", wallet, (from) => addMoney(s.token, from, wallet, amount), showBalance(hooks));
  });
  onSubmit("withdraw", hooks, () => {
    const amount = parseAmount(value("withdraw-amount"));
    const to = state.ownerAddress!;
    act(hooks, `Withdraw ${formatAmount(amount)}`, `Sent to ${to}. Not limited by any mandate.`, (c) => c.withdraw({ to, amount }), showBalance(hooks));
  });
  onSubmit("propose", hooks, () => {
    const next = account("propose-owner");
    act(hooks, "Propose a new owner", `${next} becomes owner once they accept from their own wallet.`, (c) => c.propose_owner({ new_owner: next }));
  });
  onSubmit("recovery", hooks, () => {
    const address = value("recovery-address") && account("recovery-address");
    const minutes = BigInt(value("recovery-minutes") || "0");
    if (address && minutes < 10n) throw new Error("The delay must be at least 10 minutes on this testnet build");
    act(
      hooks,
      address ? "Set recovery" : "Remove recovery",
      address ? `${address} can start taking over after you lose your key. You can cancel within ${minutes} minutes.` : "Nobody can recover this wallet if you lose your key.",
      (c) => c.set_recovery({ recovery: address || undefined, delay: minutes * 60n }),
    );
  });

  if (page === "mandates" && arg && arg !== "new") {
    const id = Number(arg);
    onClick("m-pause", () => act(hooks, `Pause mandate #${id}`, "The agent cannot pay under it until you resume.", (c) => c.set_mandate_status({ id, status: 1 })));
    onClick("m-resume", () => act(hooks, `Resume mandate #${id}`, "The agent can pay under it again.", (c) => c.set_mandate_status({ id, status: 0 })));
    onClick("m-complete", () => act(hooks, `Mark mandate #${id} complete`, "This cannot be undone. Proofs made for it stop working.", (c) => c.complete_mandate({ id })));
    onClick("m-revoke", () => act(hooks, `Revoke mandate #${id}`, "This cannot be undone. Proofs made for it stop working.", (c) => c.revoke_mandate({ id })));
    onSubmit("m-window", hooks, () => {
      const until = unix("m-until");
      act(hooks, `Change the end of mandate #${id}`, `It will end ${when(until)}.`, (c) => c.set_mandate_window({ id, valid_until: until }));
    });
    onSubmit("m-policy", hooks, () => {
      const commitment = hex32(value("m-commitment"));
      act(hooks, `Replace the policy of mandate #${id}`, "Every proof made under the old policy stops working. Give the new policy file to your prover first.", (c) =>
        c.replace_mandate_policy({ id, commitment }),
      );
    });
    const file = document.getElementById("policy-file") as HTMLInputElement | null;
    file?.addEventListener("change", async () => {
      try {
        const p = JSON.parse(await file.files![0]!.text()) as { budget: string; per_payment_limit: string; merchants: string[]; task: string };
        if (!Array.isArray(p.merchants)) throw new Error("no merchants");
        state.policies[id] = { budget: BigInt(p.budget), limit: BigInt(p.per_payment_limit), merchants: p.merchants, task: p.task };
        hooks.render();
      } catch {
        hooks.say("That file is not a zkpay policy file.", true);
      }
    });
  }
  if (page === "mandates" && arg) wireRules(Number(arg));
  if (page === "shop") wireShop(hooks, arg);
  onSubmit("start", hooks, async () => {
    const limit = parseAmount(value("s-limit"));
    const budget = parseAmount(value("s-budget"));
    if (limit > budget) throw new Error("The most it may pay at once cannot be above the total.");
    const days = Number(value("s-days"));
    if (!Number.isInteger(days) || days < 1 || days > 7) throw new Error("Choose 1 to 7 days.");
    const policy: PolicyFile = { merchants: [WEB_SHOP.payTo], per_payment_limit: limit.toString(), budget: budget.toString(), task: value("s-task"), salt: newSalt() };
    const wallet = state.walletId;
    const button = document.querySelector<HTMLButtonElement>("#start button")!;
    button.disabled = true;
    try {
      const commitment = await commitmentOf(policy);
      if (state.walletId !== wallet) return;
      const agent = newAgent();
      // Saved before you sign, so a mandate never points at a key that is gone.
      keepAgent(wallet, { ...agent, policy, commitment });
      // Its own XLM for network fees. If the faucet is slow, the first purchase asks again.
      void ensureAccount(agent.address).catch(() => {});
      // A little in the past, because the ledger's clock can be behind this computer's.
      const from = BigInt(nowSec() - 300);
      const until = BigInt(nowSec() + days * 86_400);
      review(
        hooks,
        "Start my agent",
        `It may pay ${formatAmount(limit)} at once and ${formatAmount(budget)} in total, until ${when(until)}. Only a code made from these rules goes on the ledger.`,
        wallet,
        async (signer) => (await client(wallet, signer)).create_mandate({ agent: agent.address, commitment: hex32(commitment), valid_from: from, valid_until: until }),
        async () => {
          await hooks.load();
          const made = state.walletId === wallet && state.mandates.find((m) => m.agent === agent.address);
          if (made) location.hash = `#/shop/${made.id}`;
        },
      );
    } finally {
      button.disabled = false;
    }
  });
  onSubmit("create", hooks, () => {
    const agent = value("c-agent");
    const commitment = hex32(value("c-commitment"));
    const from = unix("c-from");
    const until = unix("c-until");
    if (until <= from) throw new Error("The end must be after the start");
    act(hooks, "Create mandate", `Agent ${agent} may pay from ${when(from)} until ${when(until)}, within the policy behind this commitment.`, (c) =>
      c.create_mandate({ agent, commitment, valid_from: from, valid_until: until }),
    );
  });
  onSubmit("prover", hooks, async () => {
    const res = await fetch(new URL("/admin/events", value("prover-url")), { headers: { authorization: `Bearer ${value("admin-token")}` } });
    if (!res.ok) throw new Error(res.status === 401 ? "The prover did not accept that admin token." : `Prover answered ${res.status}`);
    state.proverEvents = ((await res.json()) as { events: typeof state.proverEvents }).events;
    hooks.render();
    hooks.say(`Read ${state.proverEvents.length} prover events.`);
  });
  document.querySelectorAll<HTMLButtonElement>("[data-settle]").forEach((b) => {
    b.onclick = () => {
      settle(b.dataset.settle!);
      hooks.render();
      document.querySelector<HTMLElement>("#view h1")?.focus({ preventScroll: true });
    };
  });
  onSubmit("thresholds", hooks, () => {
    const large = value("t-large");
    const t = { burstCount: Number(value("t-count")), burstMinutes: Number(value("t-minutes")), largePayment: (large === "0" ? 0n : parseAmount(large)).toString() };
    if (!(t.burstCount >= 2 && t.burstMinutes >= 1)) throw new Error("A burst needs at least 2 payments and 1 minute");
    localStorage.setItem("rua.thresholds", JSON.stringify(t));
    hooks.render();
    hooks.say("Saved in this browser.");
  });
}

/** The Buy buttons of an agent that runs in this browser. */
function wireRules(id: number) {
  const mandate = state.mandates.find((m) => m.id === id);
  const agent = mandate && keptFor(mandate);
  if (!agent) return;
  onClick("save-rules", () => {
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([JSON.stringify(agent.policy, null, 2)], { type: "application/json" }));
    link.download = `rua-rules-mandate-${id}.json`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  });
}
