/** Dashboard shell: loading, routing, the sidebar and drawing screens. */
import { StrKey } from "@stellar/stellar-sdk";
import { StellarWalletsKit } from "@creit.tech/stellar-wallets-kit/sdk";
import { defaultModules } from "@creit.tech/stellar-wallets-kit/modules/utils";
import { Networks as KitNetworks, SwkAppLightTheme } from "@creit.tech/stellar-wallets-kit/types";
import { PASSPHRASE, client, findSiteWallet, readMandates, scanEvents, tokenName } from "../chain";
import { FIXED_WALLET } from "../config";
import { banner, failure } from "../ui/components";
import { esc, formatAmount, isContractId, setAssetUnit, short, unitFor } from "../ui/format";
import { hydrateIcons, icon } from "../ui/icons";
import { mark } from "../ui/brand";
import { closeReview, wire } from "./actions";
import { labelFoldAll, wireFolds } from "./folds";
import { siteWallet } from "./home";
import { throughWindow } from "../wallet-window";
import { parseRoute, routeEntity } from "./logic";
import { matchCut } from "./motion";
import { readChain, within } from "./reach";
import { receiptLoading, receiptResult } from "./receipt-view";
import { resetWallet, showKeptRules, state } from "./state";
import { guideView, wireGuide } from "./guide";
import { shopView } from "./shop";
import { startTour } from "./tour";
import * as views from "./views";

const modules = defaultModules();
const albedo = modules.find((m) => m.productId === "albedo");
if (albedo) {
  const ask = albedo.getAddress.bind(albedo);
  albedo.getAddress = (params) => throughWindow(() => ask(params));
}
StellarWalletsKit.init({
  modules,
  network: KitNetworks.TESTNET,
  theme: { ...SwkAppLightTheme, primary: "#a06b00", "border-radius": "10px", "font-family": '"Geist Variable", ui-sans-serif, system-ui, sans-serif' },
});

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
    showKeptRules();
    rememberHome();
    say(state.otherNetwork ? OTHER_NETWORK : "", state.otherNetwork);
  } catch (err) {
    if (run !== loads) return;
    state.loadError = (err as Error).message;
    say(`Could not read this wallet: ${state.loadError}`, true);
  }
  state.loading = false;
  render();
}

// ----- Signing in: the browser wallet is the account, and its address leads to its RUA wallet -----

const OTHER_NETWORK = "Your browser wallet is not on Testnet. Switch its network to Testnet before you sign.";
/** Where an account keeps a wallet that was not made on the site, in this browser. */
const homeKey = (account: string) => `rua.wallet.${account}`;
let finds = 0;

/** An owner comes back to the wallet they opened last. */
function rememberHome() {
  const { ownerAddress: account, status, walletId } = state;
  if (!account || !status) return;
  if (status.owner === account && walletId !== siteWallet(account)) localStorage.setItem(homeKey(account), walletId);
  // The site wallet needs no note. A wallet that changed hands is no longer home.
  else if (status.owner === account || localStorage.getItem(homeKey(account)) === walletId) localStorage.removeItem(homeKey(account));
}

/** Closes the open wallet, so the sign in screen shows. */
function leaveWallet() {
  loads++;
  finds++;
  state.loading = false;
  state.finding = "";
  closeReview();
  resetWallet("");
  say("");
}

function openWallet(id: string): Promise<void> {
  leaveWallet();
  resetWallet(id);
  $<HTMLInputElement>("wallet-id").value = id;
  nameWallet();
  return load();
}

/** Finds the signed in account's own wallet and opens it, or offers to make one. */
async function openHome(): Promise<void> {
  const account = state.ownerAddress!;
  const run = ++finds;
  state.finding = "looking";
  render();
  try {
    const known = localStorage.getItem(homeKey(account));
    const id = known && isContractId(known) ? known : await readChain(() => findSiteWallet(account));
    if (run !== finds) return;
    if (id) return await openWallet(id);
    state.finding = "none";
    say(state.otherNetwork ? OTHER_NETWORK : "", state.otherNetwork);
  } catch (err) {
    if (run !== finds) return;
    state.finding = "failed";
    state.loadError = (err as Error).message;
  }
  render();
}

let signingIn = false;

async function signIn(): Promise<void> {
  if (signingIn) return;
  signingIn = true;
  closeDrawer(false);
  closeReview();
  say("");
  try {
    const { address } = await StellarWalletsKit.authModal();
    state.ownerAddress = address;
    state.otherNetwork = await onOtherNetwork();
    walletButton();
    const s = state.status;
    const theirs = s && (address === s.owner || address === s.pending_owner);
    if (state.walletId && (theirs || !s || FIXED_WALLET)) {
      rememberHome();
      render();
      if (state.otherNetwork) say(OTHER_NETWORK, true);
      else if (s && !theirs) say("This account is not the owner, so owner controls stay hidden.");
    } else goHome();
  } catch (err) {
    const message = (err as Error).message ?? "";
    say(/closed the modal/i.test(message) ? "No wallet was connected." : message || "No wallet was connected.", !/closed the modal/i.test(message));
  } finally {
    signingIn = false;
  }
}

/** Only Varial says which network it is on without asking the person anything. */
async function onOtherNetwork(): Promise<boolean> {
  try {
    if (StellarWalletsKit.selectedModule.productId !== "varial") return false;
    const { networkPassphrase } = await within(StellarWalletsKit.getNetwork(), 3000, "slow");
    return Boolean(networkPassphrase) && networkPassphrase !== PASSPHRASE;
  } catch {
    return false;
  }
}

/** The dashboard's address without a wallet in it: the person's own wallet, or the sign in screen. */
function goHome() {
  // From the sign in screen the address stays, so going back does not return to it.
  if (location.search) history.pushState({ i: ++position }, "", `${location.pathname}#/`);
  else history.replaceState(history.state, "", `${location.pathname}#/`);
  shown = location.hash;
  const opening = followAddress();
  if (!opening) render();
  void (opening ?? Promise.resolve()).then(() => document.querySelector<HTMLElement>("#view h1")?.focus({ preventScroll: true }));
}

function signOut() {
  void StellarWalletsKit.disconnect();
  state.ownerAddress = null;
  state.otherNetwork = false;
  closeDrawer(false);
  closeReview();
  walletButton();
  goHome();
  say("You are signed out.");
}

/** The account from the last visit. The kit keeps its address and its wallet in this browser. */
async function lastAccount(): Promise<string | null> {
  try {
    if (!StellarWalletsKit.selectedModule) return null;
    const { address } = await StellarWalletsKit.getAddress();
    return StrKey.isValidEd25519PublicKey(address) ? address : null;
  } catch {
    return null;
  }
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
  // Without an open wallet only the sign in screen shows, and no part of the dashboard.
  $("app").classList.toggle("signed-out", !walletId);
  $("wallet-line").hidden = !status;
  // Someone reading a public wallet signs in to open others.
  $("change").hidden = !state.ownerAddress;
  if (status) $("lookup").hidden = !state.ownerAddress || !$("change").dataset.open;
  else $("lookup").hidden = !walletId || !state.ownerAddress;
  const own = $<HTMLAnchorElement>("my-wallet");
  own.href = `${location.pathname}#/`;
  own.hidden = !state.ownerAddress || !status || status.owner === state.ownerAddress || Boolean(FIXED_WALLET);
  $("wallet-shown").textContent = walletId;
  // Overview shows the balance itself, in its first panel.
  $("wallet-balance").hidden = !status || !page;
  $("wallet-balance").innerHTML = status ? `<span class="note">Balance</span><strong>${formatAmount(status.balance)}</strong>` : "";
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
  if (!state.walletId) return views.gateView();
  if (!state.status) return views.pendingView();
  if (page === "agents") return arg ? views.agentView(arg) : views.agentsView();
  if (page === "mandates") return arg === "new" ? views.newMandateView() : arg ? views.mandateView(Number(arg)) : views.mandatesView();
  if (page === "shop") return shopView(arg);
  if (page === "guide") return guideView();
  if (page === "activity") return views.activityView();
  if (page === "analytics") return views.analyticsView();
  if (page === "alerts") return views.alertsView();
  if (page === "security") return views.securityView();
  return views.overviewView();
}

function render() {
  const run = ++draws;
  const { page, arg } = parseRoute(location.hash);
  // A question being typed keeps its caret when the page is drawn again.
  const typing = document.activeElement?.id === "ai-text" ? (document.activeElement as HTMLTextAreaElement).selectionStart : null;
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
  wire({ say, render, load, signIn, signOut, open: openWallet, find: openHome }, page, arg);
  document.getElementById("retry")?.addEventListener("click", () => void load());
  wireTabs();
  labelFoldAll();
  wireGuide(startTour);
  // The link #/guide/tour starts the tour once the wallet is on screen.
  if (page === "guide" && arg === "tour" && state.status) {
    history.replaceState(history.state, "", "#/guide");
    shown = location.hash;
    startTour();
  }
  const box = typing === null ? null : (document.getElementById("ai-text") as HTMLTextAreaElement | null);
  box?.focus();
  box?.setSelectionRange(typing, typing);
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
    const filter = document.getElementById("filter")?.closest("label");
    if (filter) filter.hidden = state.tab === "changes";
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

/** The address names the wallet on screen. Without one, it is the signed in account's own, or the sign in screen. */
function followAddress(): Promise<void> | null {
  const id = new URLSearchParams(location.search).get("wallet") ?? FIXED_WALLET;
  if (id && id === state.walletId) return null;
  leaveWallet();
  if (id) {
    $<HTMLInputElement>("wallet-id").value = id;
    resetWallet(id);
    return load();
  }
  if (state.ownerAddress) return openHome();
  render();
  return null;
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
  button.querySelector(".label")!.textContent = a ? short(a) : "Sign in";
  button.dataset.tip = a ? short(a) : "Sign in";
  button.classList.toggle("ghost", Boolean(a));
  button.setAttribute("aria-label", a ? `${short(a)}, signed in. Change account` : "Sign in");
  $("leave").hidden = !a;
}

/** Settles once the first screen has its figures, or has said why not. */
export async function start(): Promise<void> {
  history.scrollRestoration = "manual";
  position = (history.state?.i as number | undefined) ?? 0;
  history.replaceState({ i: position }, "");
  hydrateIcons();
  wireFolds();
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
    void openWallet(id);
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

  $("connect").addEventListener("click", () => void signIn());
  $("leave").addEventListener("click", signOut);
  state.ownerAddress = await lastAccount();
  walletButton();

  shown = location.hash;
  const reading = followAddress();
  if (!reading) render();
  await reading;
}
