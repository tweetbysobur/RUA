/** Dashboard shell: loading, routing, the sidebar and drawing screens. */
import { StellarWalletsKit } from "@creit.tech/stellar-wallets-kit/sdk";
import { defaultModules } from "@creit.tech/stellar-wallets-kit/modules/utils";
import { Networks as KitNetworks } from "@creit.tech/stellar-wallets-kit/types";
import { client, readMandates, scanEvents, tokenName } from "../chain";
import { DEMO_WALLET } from "../config";
import { banner, failure } from "../ui/components";
import { esc, isContractId, setAssetUnit, short, unitFor } from "../ui/format";
import { hydrateIcons, icon } from "../ui/icons";
import { mark } from "../ui/brand";
import { closeReview, wire } from "./actions";
import { parseRoute, routeEntity } from "./logic";
import { matchCut } from "./motion";
import { readChain } from "./reach";
import { receiptLoading, receiptResult } from "./receipt-view";
import { resetWallet, state } from "./state";
import * as views from "./views";

StellarWalletsKit.init({ modules: defaultModules(), network: KitNetworks.TESTNET });

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const STALE_MS = 5 * 60_000;

function say(text: string, error = false) {
  const el = $("message");
  el.textContent = text;
  el.classList.toggle("error", error);
}

// ----- Data -----

let loads = 0;

async function load(): Promise<void> {
  if (!state.walletId) return render();
  const run = ++loads;
  const id = state.walletId;
  state.loading = true;
  state.loadError = "";
  say("Reading wallet...");
  if (!state.status) render();
  try {
    const again = () => run === loads && say("The first read failed. Trying again...");
    let eventsError = "";
    const [{ status, mandates, token }, events] = await Promise.all([
      readChain(async () => {
        const c = await client(id);
        const status = (await c.status()).result;
        // Without a name the amounts are labelled "units", never guessed.
        const token = await tokenName(status.token).catch(() => "");
        return { status, mandates: await readMandates(c, status.mandates), token };
      }, again),
      readChain(() => scanEvents(id)).catch((e) => ((eventsError = (e as Error).message), null)),
    ]);
    if (run !== loads) return;
    setAssetUnit(unitFor(token));
    Object.assign(state, { status, mandates, events, eventsError, loadedAt: Date.now() });
    say("");
  } catch (err) {
    if (run !== loads) return;
    state.loadError = (err as Error).message;
    say(`Could not read this wallet: ${state.loadError}`, true);
  }
  state.loading = false;
  render();
}

// ----- Drawing -----

let draws = 0;

function chrome() {
  const { status, walletId } = state;
  const route = parseRoute(location.hash);
  const page = route.page === "receipt" ? "activity" : route.page;
  document.querySelectorAll<HTMLAnchorElement>("#sidebar nav a").forEach((a) => {
    const here = parseRoute(a.hash).page === page;
    a.classList.toggle("here", here);
    if (here) a.setAttribute("aria-current", "page");
    else a.removeAttribute("aria-current");
  });
  $("wallet-line").hidden = !status;
  if (status) $("lookup").hidden = !$("change").dataset.open;
  else $("lookup").hidden = false;
  $("wallet-shown").textContent = walletId;
  freshness();
}

function freshness() {
  const box = $("stale");
  if (!state.status) return void (box.innerHTML = "");
  const at = new Date(state.loadedAt).toLocaleTimeString();
  $("read-at").textContent = `Read at ${at}`;
  const failed = state.loadError ? `Could not refresh. These figures were read at ${at}.` : "";
  const old = Date.now() - state.loadedAt > STALE_MS ? `These figures were read at ${at} and may be out of date.` : "";
  const text = failed || old;
  if (box.dataset.text === text) return;
  box.dataset.text = text;
  box.innerHTML = text ? banner(failed ? "stop" : "warn", esc(text)) : "";
}

function screen(): string {
  const { page, arg } = parseRoute(location.hash);
  if (!state.status) return views.pendingView(DEMO_WALLET);
  if (page === "agents") return arg ? views.agentView(arg) : views.agentsView();
  if (page === "mandates") return arg === "new" ? views.newMandateView() : arg ? views.mandateView(Number(arg)) : views.mandatesView();
  if (page === "activity") return views.activityView();
  if (page === "analytics") return views.analyticsView();
  if (page === "alerts") return views.alertsView();
  if (page === "security") return views.securityView();
  return views.overviewView();
}

function render() {
  const run = ++draws;
  const { page, arg } = parseRoute(location.hash);
  const view = $("view");
  chrome();
  if (page === "receipt" && arg && state.status) {
    view.innerHTML = `<a href="#/activity">Payments</a>${views.paymentCard(arg, state.events?.paid.find((p) => p.tx === arg))}<div id="receipt-body">${receiptLoading()}</div>`;
    readChain(() => receiptResult(arg)).then(
      ({ html, receipt }) => {
        if (run !== draws) return;
        $("receipt-body").innerHTML = html;
        document.getElementById("show-json")?.addEventListener("click", () => {
          const dialog = $<HTMLDialogElement>("dialog");
          dialog.querySelector("pre")!.textContent = JSON.stringify(receipt, null, 2);
          dialog.showModal();
        });
        document.getElementById("retry")?.addEventListener("click", () => void load());
      },
      (e) => {
        if (run !== draws) return;
        $("receipt-body").innerHTML = failure("Could not check this payment", (e as Error).message, "retry");
        $("retry").addEventListener("click", render);
      },
    );
  } else view.innerHTML = screen();
  wire({ say, render, load }, page, arg);
  document.getElementById("retry")?.addEventListener("click", () => void load());
  wireTabs();
}

function wireTabs() {
  const tabs = Array.from(document.querySelectorAll<HTMLButtonElement>(`[role="tab"]`));
  const select = (tab: HTMLButtonElement, focus: boolean) => {
    state.tab = tab.id === "tab-changes" ? "changes" : "payments";
    for (const t of tabs) {
      const on = t === tab;
      t.setAttribute("aria-selected", String(on));
      t.tabIndex = on ? 0 : -1;
      $(t.getAttribute("aria-controls")!).hidden = !on;
    }
    if (focus) tab.focus();
  };
  tabs.forEach((tab, i) => {
    tab.addEventListener("click", () => select(tab, false));
    tab.addEventListener("keydown", (e) => {
      const step = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
      if (step) select(tabs[(i + step + tabs.length) % tabs.length]!, true);
    });
  });
  document.getElementById("filter")?.addEventListener("change", (e) => {
    state.paymentFilter = (e.target as HTMLSelectElement).value;
    render();
    $("filter").focus();
  });
}

// ----- Routing: scroll and focus follow the person, forward and back -----

const scrolls = new Map<string, number>();
let shown = "";
let position = 0;

/** The address names the wallet on screen. Opens another one if it changed, and fills it in if it is missing. */
function followAddress(): Promise<void> | null {
  const id = new URLSearchParams(location.search).get("wallet") ?? import.meta.env.VITE_WALLET_ID;
  if (!id && state.walletId) nameWallet();
  if (!id || id === state.walletId) return null;
  $<HTMLInputElement>("wallet-id").value = id;
  resetWallet(id);
  return load();
}
const nameWallet = () => history.replaceState(history.state, "", `?wallet=${encodeURIComponent(state.walletId)}${location.hash}`);

/** Draws the page in the address. Settles once its wallet is read. `arriving` is true from the landing page. */
export async function route(arriving = false): Promise<void> {
  const from = shown;
  const to = location.hash;
  let back = false;
  if (typeof history.state?.i === "number") {
    back = history.state.i < position;
    position = history.state.i;
  } else history.replaceState({ i: ++position }, "");
  const reading = followAddress();
  if (from === to) return reading ?? undefined;
  if (!arriving) scrolls.set(from, window.scrollY);
  shown = to;
  closeDrawer(false);
  closeReview();
  if (!reading) say(state.loadError ? `Could not read this wallet: ${state.loadError}` : "");
  matchCut(arriving ? [] : [routeEntity(parseRoute(to)), routeEntity(parseRoute(from))], () => {
    render();
    // From the landing page, main.ts puts the scroll and the focus in place once this is on screen.
    if (arriving) return;
    window.scrollTo(0, back ? (scrolls.get(to) ?? 0) : 0);
    const link = back ? document.querySelector<HTMLElement>(`#view a[href="${CSS.escape(from)}"]`) : null;
    (link ?? document.querySelector<HTMLElement>("#view h1"))?.focus({ preventScroll: true });
  });
  await reading;
}

// ----- Sidebar: collapsible on wide screens, a drawer on small ones -----

function closeDrawer(refocus = true) {
  if (!$("app").classList.contains("drawer-open")) return;
  $("app").classList.remove("drawer-open");
  $("main-col").inert = false;
  $("menu").setAttribute("aria-expanded", "false");
  if (refocus) $("menu").focus();
}

function setCollapsed(on: boolean) {
  $("app").classList.toggle("collapsed", on);
  const button = $("collapse");
  button.innerHTML = icon(on ? "expand" : "collapse");
  button.setAttribute("aria-label", on ? "Expand sidebar" : "Collapse sidebar");
  button.setAttribute("aria-expanded", String(!on));
  localStorage.setItem("rua.sidebar", on ? "collapsed" : "open");
}

function walletButton() {
  const a = state.ownerAddress;
  const button = $("connect");
  button.querySelector(".label")!.textContent = a ? short(a) : "Connect owner wallet";
  button.classList.toggle("ghost", Boolean(a));
  button.setAttribute("aria-label", a ? `Connected account ${a}. Change wallet` : "Connect owner wallet");
}

/** Settles once the first screen has its figures, or has said why not. */
export async function start(): Promise<void> {
  history.scrollRestoration = "manual";
  position = (history.state?.i as number | undefined) ?? 0;
  history.replaceState({ i: position }, "");
  hydrateIcons();
  document.querySelectorAll("[data-mark]").forEach((el) => (el.innerHTML = mark()));
  setCollapsed(localStorage.getItem("rua.sidebar") === "collapsed");
  $("collapse").addEventListener("click", () => setCollapsed(!$("app").classList.contains("collapsed")));
  $("menu").addEventListener("click", () => {
    $("app").classList.add("drawer-open");
    $("main-col").inert = true;
    $("menu").setAttribute("aria-expanded", "true");
    document.querySelector<HTMLElement>("#sidebar nav a")!.focus();
  });
  $("drawer-close").addEventListener("click", () => closeDrawer());
  $("scrim").addEventListener("click", () => closeDrawer());
  document.addEventListener("keydown", (e) => e.key === "Escape" && closeDrawer());
  window.matchMedia("(min-width: 961px)").addEventListener("change", () => closeDrawer(false));
  // Current page tapped again: the hash does not change, so close the drawer here.
  $("sidebar").addEventListener("click", (e) => (e.target as Element).closest("a") && closeDrawer(false));
  document.querySelector(".skip")!.addEventListener("click", (e) => {
    e.preventDefault();
    $("main").focus();
  });

  $("lookup").addEventListener("submit", (ev) => {
    ev.preventDefault();
    const id = $<HTMLInputElement>("wallet-id").value.trim();
    if (!isContractId(id)) return say("A wallet contract ID starts with C and has 56 characters.", true);
    delete $("change").dataset.open;
    closeReview();
    resetWallet(id);
    nameWallet();
    void load();
  });
  $("change").addEventListener("click", () => {
    const open = !$("change").dataset.open;
    if (open) $("change").dataset.open = "1";
    else delete $("change").dataset.open;
    $("lookup").hidden = !open;
    $("change").setAttribute("aria-expanded", String(open));
    if (open) $("wallet-id").focus();
  });
  $("refresh").innerHTML = icon("refresh");
  $("refresh").addEventListener("click", () => void load());
  setInterval(freshness, 30_000);

  $("connect").addEventListener("click", async () => {
    closeDrawer(false);
    try {
      const { address } = await StellarWalletsKit.authModal();
      state.ownerAddress = address;
      walletButton();
      render();
      const s = state.status;
      if (s && address !== s.owner && address !== s.pending_owner) say("This account is not the owner, so owner controls stay hidden.");
    } catch (err) {
      say((err as Error).message || "No wallet was connected.", true);
    }
  });
  walletButton();

  shown = location.hash;
  const reading = followAddress();
  if (!reading) render();
  await reading;
}
