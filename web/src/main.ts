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

/** After this long, say the download is slow and offer a reload. */
const SLOW_MS = 12_000;

const $ = (id: string) => document.getElementById(id)!;
const hasWallet = () => Boolean(new URLSearchParams(location.search).get("wallet") ?? import.meta.env.VITE_WALLET_ID);

let app: Promise<typeof import("./app/app")> | null = null;
let landing: Promise<typeof import("./landing/landing")> | null = null;
let started = false;
let turns = 0;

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
}

/** Waits for a part of the site. Returns null if it failed or the person has moved on. */
async function open<T>(part: Promise<T>, name: string, forget: () => void): Promise<T | null> {
  const turn = ++turns;
  const slow = setTimeout(() => turn === turns && boot(`Still loading ${name}`, "The connection is slow. You can wait or reload.", true), SLOW_MS);
  try {
    const loaded = await part;
    return turn === turns ? loaded : null;
  } catch (err) {
    console.error(err);
    forget();
    if (turn === turns) boot(`${name[0]!.toUpperCase()}${name.slice(1)} did not load`, "Check your connection, then reload.", true);
    return null;
  } finally {
    clearTimeout(slow);
  }
}

async function show() {
  if (isLanding(location.hash, hasWallet())) {
    landing ??= twice(() => import("./landing/landing"));
    const page = await open(landing, "the page", () => (landing = null));
    if (!page) return;
    reveal("landing");
    page.show();
    return;
  }
  document.title = "RUA wallet";
  if (!started) boot("Loading the dashboard", "", false);
  app ??= twice(() => import("./app/app"));
  const dashboard = await open(app, "the dashboard", () => (app = null));
  if (!dashboard) return;
  reveal("app");
  if (started) return dashboard.route();
  started = true;
  dashboard.start();
}

$("boot-reload").addEventListener("click", () => location.reload());
window.addEventListener("hashchange", () => void show());
void show();
