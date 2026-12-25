/**
 * Picks the landing page or the dashboard. The dashboard (and the Stellar SDK)
 * loads only when it is opened. Styles load up front, so a retried download
 * never opens a screen without them.
 */
import "./styles/tokens.css";
import "./styles/base.css";
import "./styles/components.css";
import "./styles/app.css";
import "./styles/landing.css";
import { isLanding } from "./app/logic";
import { twice } from "./app/reach";
import type { Gate } from "./landing/gate";

/** Tells the script in index.html that this file arrived. Without it, the page says that it did not load. */
document.documentElement.dataset.started = "";

/** After this long, say the download is slow and offer a reload. */
const SLOW_MS = 12_000;
/** The gate waits this long for the wallet's figures, then opens without them. */
const FIGURES_MS = 900;

const $ = (id: string) => document.getElementById(id)!;
const hasWallet = () => Boolean(new URLSearchParams(location.search).get("wallet") ?? import.meta.env.VITE_WALLET_ID);

let app: Promise<typeof import("./app/app")> | null = null;
let landing: Promise<typeof import("./landing/landing")> | null = null;
let started = false;
let turns = 0;
/** The address on screen. */
let address = "";
/** Shut doors over the page, while something loads behind them. */
let gate: Gate | null = null;

function openGate() {
  gate?.open();
  gate = null;
}

/** Shows one of the page, the dashboard or the loading panel. */
function reveal(id: "landing" | "app" | "boot") {
  for (const each of ["landing", "app", "boot"]) $(each).hidden = each !== id;
}

function boot(title: string, body: string, reload: boolean) {
  $("boot-title").textContent = title;
  $("boot-body").textContent = body;
  $("boot-reload").hidden = !reload;
  $("boot").classList.toggle("quiet", !reload);
  reveal("boot");
  if (reload) openGate();
}

/** Waits for a part of the site. Returns null if it failed or the person has moved on. */
async function open<T>(part: Promise<T>, name: string, turn: number, forget: () => void): Promise<T | null> {
  const slow = setTimeout(() => turn === turns && boot(`Still loading ${name}`, "The connection is slow. You can wait or reload.", true), SLOW_MS);
  try {
    const loaded = await part;
    return turn === turns ? loaded : null;
  } catch (err) {
    console.error(err);
    forget();
    // The page stays as it is while the camera moves over it.
    await gate?.shut;
    if (turn === turns) boot(`${name[0]!.toUpperCase()}${name.slice(1)} did not load`, "Check your connection, then reload.", true);
    return null;
  } finally {
    clearTimeout(slow);
  }
}

async function show() {
  const turn = ++turns;
  address = location.href;
  if (isLanding(location.hash, hasWallet())) {
    landing ??= twice(() => import("./landing/landing"));
    const page = await open(landing, "the page", turn, () => (landing = null));
    if (!page) return;
    reveal("landing");
    page.show();
    openGate();
    return;
  }
  const arriving = !$("landing").hidden;
  document.title = "RUA wallet";
  if (!started && !gate) boot("Loading the dashboard", "", false);
  app ??= twice(() => import("./app/app"));
  const dashboard = await open(app, "the dashboard", turn, () => (app = null));
  if (!dashboard) return;
  // The wallet is read while the doors close. An error here must not leave them shut.
  const figures = started ? dashboard.route(arriving) : dashboard.start();
  started = true;
  if (gate) {
    await gate.shut;
    await Promise.race([figures.catch(console.error), new Promise((r) => setTimeout(r, FIGURES_MS))]);
    if (turn !== turns) return;
  }
  reveal("app");
  if (arriving) window.scrollTo(0, 0);
  openGate();
  if (arriving) $("main").focus({ preventScroll: true });
}

/** A plain click on a way into the dashboard goes through the gate. Everything else is left to the browser. */
async function enter(ev: MouseEvent) {
  const link = (ev.target as Element).closest("a");
  if (!link || ev.button || ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey) return;
  const to = new URL(link.href);
  if (to.origin !== location.origin || to.pathname !== location.pathname || isLanding(to.hash, to.searchParams.has("wallet"))) return;
  const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (!still) ev.preventDefault();
  if (gate) return;
  // Back returns to this place on the page.
  history.replaceState({ left: window.scrollY }, "");
  if (still) return;
  gate = (await landing!).shut($("landing"));
  history.pushState(null, "", to.href);
  await show();
}

const moved = () => void (location.href !== address && show());

$("landing").addEventListener("click", (ev) => void enter(ev));
window.addEventListener("hashchange", moved);
// Going back over the gate also changes the wallet in the address, and a browser does not call that a hash change.
window.addEventListener("popstate", moved);
void show();
